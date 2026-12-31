// A table of contents (References > Table of Contents, as in Word): the headings of the document
// (paragraphs in the Heading 1, 2 or 3 style, down to the level chosen), each with its page
// number at the right after a line of dots. It sits in the text as one character, like the
// bibliography, and is worked out again whenever the text changes, so it never needs updating
// by hand. Its page numbers come from laying the document out: see DocLayouter.layout.

import type { InnerPlace } from './inner-objects';
import type { ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { withStack, layoutText, type Glyphs, type LaidLine, type Measure } from '../text/layout';
import { continuesLine, fitParas, lineGroups, listInfo, paraCount, splitParagraphs } from '../text/paragraphs';
import { COMPOUND, fieldTexts, ownParagraph, styleOf, type DocObject, type DocText, type NamedStyle, type TocLook } from './document';
import { SEQ_HIDDEN_TEXT } from './seq-hidden';
import { outsideQuotes } from './index-toa';
import { mathParts } from './math';
import { allTexts, parseRev } from './revisions';
import { pushAll } from '../io/min-max';

export interface TocEntry {
  /** 1 for Heading 1, and so on. */
  level: number;
  text: string;
  /** The heading's paragraph. */
  para: number;
  /** Its number, when the heading is numbered (A., 2.1): shown before its text, as Word's contents do. */
  num?: string;
  /** A heading on pages left out of this document (ParaStyle.leftOut): how many pages into them, and whether they come after `para` rather than before it. */
  left?: { at: number; pages: number; after: boolean };
  /** Its text with the subscripts and superscripts of the heading, as Word's contents keep them (10 to the 5, a formula); left out when it has none. */
  runs?: EntryRun[];
  /** Of a caption in a table, the cell it is in (of the outermost table): its row can be on a later page than the paragraph the table is in. */
  at?: InnerPlace;
  /** The paragraph of that cell it is, for one right in it and not in a table inside. */
  line?: number;
}
/** A piece of an entry's text on its line, or below or above it. */
export type EntryRun = { text: string; sub?: true; sup?: true };

/** An entry's line as runs in a look: its number and a tab, then its text. */
export const entryRuns = <L extends object>(e: Pick<TocEntry, 'text' | 'num' | 'runs'>, look: L): (L & EntryRun)[] =>
  [...(e.num ? [{ ...look, text: `${e.num}\t` }] : []), ...(e.runs ?? [{ text: e.text }]).map((r) => ({ ...look, ...r }))];

/** Pieces of text as one line's: a space for each stretch of white space, none at its ends, and pieces with the same place joined. `shown`: what a run shows; an equation in `objects` shows its text, its subscripts and superscripts too. */
function lineRuns(runs: TextRun[], objects: DocText['objects'], shown: (r: TextRun) => string): { text: string; runs?: EntryRun[] } {
  const out: EntryRun[] = [];
  let space = true;
  const add = (s: string, at: 'sub' | 'sup' | null) => {
    let text = s.replace(/\s+/g, ' ');
    if (space && text.startsWith(' ')) text = text.slice(1);
    if (!text) return;
    space = text.endsWith(' ');
    const last = out[out.length - 1];
    if (last && !!last.sub === (at === 'sub') && !!last.sup === (at === 'sup')) last.text += text;
    else out.push({ text, ...(at ? { [at]: true } : {}) });
  };
  const partsOf = rt.formulaReader(runs);
  for (const [k, r] of runs.entries()) {
    const o = r.obj === undefined ? undefined : objects[r.obj];
    if (o?.kind === 'math') for (const p of mathParts(o.tex)) add(p.text, p.pos ?? (r.sub ? 'sub' : r.sup ? 'sup' : null));
    else if (r.obj === undefined && r.formula && !r.sub && !r.sup) for (const p of partsOf(k)) add(p.text, p.pos === 'base' ? null : p.pos);
    else add(shown(r), r.sub ? 'sub' : r.sup ? 'sup' : null);
  }
  const last = out[out.length - 1];
  if (last?.text.endsWith(' ')) { last.text = last.text.slice(0, -1); if (!last.text) out.pop(); }
  const text = out.map((r) => r.text).join('');
  // (a space on its own up there is a space)
  return { text, ...(out.some((r) => (r.sub || r.sup) && r.text.trim()) ? { runs: out } : {}) };
}
/** Two parts of one entry's text, a space between. */
const joined = (a: TocEntry, b: { text: string; runs?: EntryRun[] }): void => {
  if (a.runs || b.runs) a.runs = [...(a.runs ?? [{ text: a.text }]), { text: ' ' }, ...(b.runs ?? [{ text: b.text }])];
  a.text = `${a.text} ${b.text}`;
};

/** What the contents show when there are no headings yet (on screen and in the PDF only). */
export const EMPTY_TOC = 'Table of contents: no headings yet. Give paragraphs the Heading 1, 2 or 3 style and they appear here.';

/** Is there anything to see in this text? Not when it is only spaces and format characters (zero width spaces and joiners, a word joiner, a soft hyphen, direction marks). */
const anythingShown = (s: string): boolean => s.replace(/[\p{Cf}\s]/gu, '') !== '';

/** What the fields in a line of the contents show: figures, and the marks of its notes and raised citations (which would read as part of the words), are left out, an equation is its text, and a hidden caption number is nothing. */
export const fieldsShown = (t: DocText, r: TextRun, shown: Map<number, string>): string => {
  const o = t.objects[r.obj!];
  if (o?.kind === 'math') return mathParts(o.tex).map((p) => p.text).join('');
  return (o?.kind === 'note' || (r.sup && o?.kind === 'cite') ? '' : (shown.get(r.obj!) ?? '').split(SEQ_HIDDEN_TEXT).join('').repeat(r.text.length));
};

/**
 * The document, and with it the document with nothing in its equations' places, if it has any: a contents or a table of figures saved without
 * the equations of its lines (by this program before it listed them, or as Word equations, which a reader takes no text from) is told by that one.
 */
export function withAndWithoutEquations(t: DocText): DocText[] {
  if (!Object.values(t.objects).some((o) => o.kind === 'math')) return [t];
  return [t, { ...t, objects: Object.fromEntries(Object.entries(t.objects).map(([id, o]) => [id, o.kind === 'math' ? { ...o, tex: '' } : o])) }];
}

/** The headings down to `levels` (1 to 3) deep, in order, as plain text. `shown`: what each field shows, worked out here when a heading has one and it isn't given. */
export function tocEntries(t: DocText, levels = 3, shown?: Map<number, string>): TocEntry[] {
  const runs = splitParagraphs(t.runs);
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  const out: TocEntry[] = [];
  let lists: ReturnType<typeof listInfo> | null = null;
  // each paragraph's first line: a heading's line after a line break (Shift+Enter, `soft`) is one
  // paragraph with it, as Word has it, so it goes in that heading's entry, which links to its first line
  const head: number[] = [], own = ownParagraph(t);
  paras.forEach((ps, p) => {
    head[p] = p > 0 && !own(p) && !own(p - 1) && continuesLine(paras[p - 1], ps) ? head[p - 1] : p;
    const level = styleOf(t, ps).outline;
    if (!level || level > levels) return;
    // fields in a heading (a compound's number) show what they show in the text; figures, note
    // marks and raised citations are left out, and so is text marked deleted (the heading as it will read, as Word's
    // update has it); a line break is a space
    const line = lineRuns((runs[p] ?? []).filter((r) => parseRev(r.rev)?.kind !== 'del'), t.objects, (r) => (r.obj === undefined ? r.text : fieldsShown(t, r, shown ??= fieldTexts(t))));
    if (!anythingShown(line.text)) return;
    const last = out[out.length - 1];
    if (head[p] !== p && last?.para === head[p]) { joined(last, line); return; }
    // a numbered heading's number comes too (its first line's: an empty first line still has it)
    const first = head[p];
    const num = paras[first]?.list === 'number' ? (lists ??= listInfo(paras))[first]?.marker : null;
    out.push({ level, ...line, para: first, ...(num ? { num } : {}) });
  });
  return out;
}

/** What a table of contents lists: tocEntries, with the headings of pages left out of the document (ParaStyle.leftOut) in their places. */
export function tocWithLeftOut(t: DocText, levels = 3, shown?: Map<number, string>): TocEntry[] {
  const own = tocEntries(t, levels, shown);
  const left = t.paras.flatMap((ps, para) => (ps.leftOut?.heads ?? []).filter((h) => h.level <= levels)
    .map((h): TocEntry => ({ level: h.level, text: h.text, para, left: { at: h.at, pages: ps.leftOut!.pages, after: !!ps.leftOut!.after } })));
  if (!left.length) return own;
  // (stable: a heading before its paragraph's own entry, or after it)
  const place = (e: TocEntry): number => e.para + (e.left ? (e.left.after ? 0.5 : -0.5) : 0);
  return [...own, ...left].sort((a, b) => place(a) - place(b));
}

/**
 * The hidden bookmark a contents line links to on its heading, as Word names its own (_Toc and a
 * number): made from the heading's paragraph, so the same document always gets the same names.
 * Word files get it as a bookmark round the heading; links and PDF files go to the heading.
 */
export const tocMark = (para: number): string => `_Toc${100000000 + para}`;
/** The heading paragraph a link to a heading by its place (#heading:N, as the link window picks one) goes to, or -1. */
export function headingLinkPara(link: string | undefined): number {
  const m = link ? /^#heading:(\d+)$/.exec(link) : null;
  return m ? Number(m[1]) : -1;
}

/** The heading paragraph a contents bookmark made by tocMark names, or -1. */
export function tocMarkPara(name: string): number {
  const m = /^_Toc(1\d{8})$/i.exec(name);
  return m ? Number(m[1]) - 100000000 : -1;
}

/** The bookmark an entry's line links to: its paragraph's, or for a caption in a table's cell one of its own there, so that each of a table's captions is gone to. */
export function entryMark(e: TocEntry): string {
  if (!e.at?.cell || e.line === undefined) return tocMark(e.para);
  // (digits alone after _Toc, as Word's own names have, and no longer than the 40 characters it takes)
  const parts = [[e.para, 8], [e.at.id, 7], [e.at.cell.r, 5], [e.at.cell.c, 5], [e.line, 5]].map(([n, wide]) => String(n).padStart(wide, '0'));
  return `_Toc2${parts.join('')}`;
}
/** The paragraph and the place in a table's cell that a bookmark made by entryMark names, or null. */
export function entryMarkPlace(name: string): { para: number; inner: InnerPlace } | null {
  const m = /^_Toc2(\d{8})(\d{7})(\d{5})(\d{5})(\d{5})$/i.exec(name);
  return m ? { para: Number(m[1]), inner: { id: Number(m[2]), cell: { r: Number(m[3]), c: Number(m[4]) }, para: Number(m[5]) } } : null;
}
/** A document just read without those bookmarks that nothing but a table of figures links to: it makes them again from where the captions are when it is saved. */
export function withoutEntryMarks(t: DocText): void {
  const ours = (p: ParaStyle | undefined) => !!p?.marks?.some((m) => entryMarkPlace(m));
  if (!Object.values(t.objects).some((o) => o?.kind === 'table' && o.table.rows.some((row) => row.some((c) => c.paras?.some(ours))))) return;
  const used = new Set<string>();
  for (const { runs } of allTexts(t)) for (const r of runs) if (r.link?.startsWith('#')) used.add(r.link.slice(1).toLowerCase());
  for (const o of Object.values(t.objects)) if (o?.kind === 'field' && o.target) used.add(o.target.toLowerCase());
  const bare = (p: ParaStyle): ParaStyle => {
    if (!ours(p)) return p;
    const { marks, ...rest } = p, left = marks!.filter((m) => !entryMarkPlace(m) || used.has(m.toLowerCase()));
    return left.length ? { ...rest, marks: left } : rest;
  };
  for (const [id, o] of Object.entries(t.objects)) if (o?.kind === 'table') t.objects[Number(id)] = { ...o, table: { ...o.table, rows: o.table.rows.map((row) => row.map((c) => (c.paras?.some(ours) ? { ...c, paras: c.paras.map(bare) } : c))) } };
}
/** The document with those bookmarks in the cells of the tables whose captions `entries` lists, for a file. */
export function withEntryMarks(t: DocText, entries: TocEntry[]): DocText {
  const at = new Map<number, Map<string, Map<number, string>>>();
  for (const e of entries) {
    if (!e.at?.cell || e.line === undefined) continue;
    let cells = at.get(e.at.id);
    if (!cells) at.set(e.at.id, (cells = new Map()));
    const key = `${e.at.cell.r} ${e.at.cell.c}`, lines = cells.get(key);
    if (lines) lines.set(e.line, entryMark(e)); else cells.set(key, new Map([[e.line, entryMark(e)]]));
  }
  if (!at.size) return t;
  const objects = { ...t.objects };
  for (const [id, cells] of at) {
    const o = objects[id];
    if (o?.kind !== 'table') continue;
    objects[id] = { ...o, table: { ...o.table, rows: o.table.rows.map((row, r) => row.map((cell, c) => {
      const lines = cells.get(`${r} ${c}`);
      if (!lines) return cell;
      const paras = fitParas(cell.paras, splitParagraphs(cell.runs).length).map((p, i) => { const mark = lines.get(i); return mark && !p.marks?.includes(mark) ? { ...p, marks: [...(p.marks ?? []), mark] } : p; });
      return { ...cell, paras };
    })) } };
  }
  return { ...t, objects };
}

/** How far each level of the contents is indented (Word's 0.15 in a level). */
export const TOC_INDENT = 11;

/**
 * The contents' lines, laid out `wrap` wide from the origin: each heading's text (wrapping short
 * of the page numbers), then dots and its page number at the right of its last line.
 */
export function tocLines(entries: TocEntry[], pageOf: (para: number, e: TocEntry) => string, st: NamedStyle, line: number | undefined, wrap: number, measure: Measure, empty = EMPTY_TOC, spaced = true, levelStyle?: (level: number) => NamedStyle | undefined, links = true, defaultTab?: number): LaidLine[] {
  const base = { font: st.font, size: st.size };
  if (!entries.length) {
    return layoutText({ runs: [{ ...base, italic: true, color: '#8a8f98', text: empty }], paras: [{ line }], justify: 'left', wrap, boxes: true }, st.size, measure).lines;
  }
  // each level in the document's own style for it (Word's "toc 1" to "toc 9"), when it has one
  type Look = { font: string; size: number; bold?: boolean; italic?: boolean; color?: string; own: NamedStyle | null };
  const looks = entries.map((e): Look => {
    const ls = levelStyle?.(e.level);
    return ls ? { font: ls.font, size: ls.size, ...(ls.bold ? { bold: true } : {}), ...(ls.italic ? { italic: true } : {}), ...(ls.color ? { color: ls.color } : {}), own: ls } : { ...base, own: null };
  });
  // (as the layout writes a run's style for measuring)
  const styleKey = (i: number) => `${looks[i]?.italic ? 'italic ' : ''}${looks[i]?.bold ? 'bold ' : ''}`;
  const labels = entries.map((e) => pageOf(e.para, e));
  const numW = Math.max(0, ...labels.map((l, i) => measure(l, looks[i].size, withStack(looks[i].font), styleKey(i))));
  // room kept at the right for the dots and the number
  const keep = numW + 2 * st.size;
  const runs: TextRun[] = [];
  entries.forEach((e, i) => {
    const { own: _own, ...look } = looks[i];
    if (i) runs.push({ ...look, text: '\n' });
    pushAll(runs, entryRuns(e, look));
  });
  const paras: ParaStyle[] = entries.map((e, i) => {
    const own = looks[i].own;
    const before = own ? own.spaceBefore : spaced && e.level === 1 && entries.length > 1 ? 0.25 * st.size : 0;
    return { indent: (own ? own.indent : (e.level - 1) * TOC_INDENT), indentRight: keep, line, spaceBefore: i === 0 && own ? 0 : before };
  });
  // (a number's tab, as the document's other tabs, goes to the next default tab stop)
  const lay = layoutText({ runs, paras, justify: 'left', wrap, boxes: true, ...(defaultTab ? { defaultTab } : {}) }, st.size, measure);
  // (close dots, as Word's dot leader draws them)
  const unit = '.';
  const lines = lay.lines.map((l) => ({ ...l, pieces: [...l.pieces] }));
  for (const l of lines) {
    if (!l.last) continue;
    const look: Look = looks[l.para] ?? { ...base, own: null };
    const size = look.size, family = withStack(look.font), style = styleKey(l.para);
    const unitW = measure(unit, size, family, style);
    const label = labels[l.para] ?? '';
    const w = measure(label, size, family, style);
    const numX = wrap - w;
    const from = l.x + l.width + 0.4 * size;
    const to = numX - 0.3 * size;
    const n = unitW > 0 ? Math.floor((to - from) / unitW) : 0;
    const piece = (text: string, x: number, pw: number): Glyphs => ({ text, start: l.end, x, w: pw, dy: 0, size, family, style, decor: true, ...(look.color ? { color: look.color } : {}) });
    if (n > 0) {
      const dots = unit.repeat(n).trimEnd();
      const dw = measure(dots, size, family, style);
      l.pieces.push(piece(dots, to - dw, dw));
    }
    l.pieces.push(piece(label, numX, w));
    l.width = wrap - l.x;
  }
  // each line goes to its heading (Ctrl+click, and links in PDF and Word files)
  for (const l of links ? lines : []) {
    const e = entries[l.para];
    if (!e || e.left) continue;
    const link = `#${entryMark(e)}`;
    l.pieces = l.pieces.map((g) => ({ ...g, link }));
  }
  return lines;
}

/** The contents as plain text, a line each ("Synthesis\t4"): for Word files and finding text. */
export function tocText(entries: TocEntry[], pageOf: (para: number) => string): string {
  return entries.map((e) => `${e.num ? `${e.num}\t` : ''}${e.text}\t${pageOf(e.para)}`).join('\n');
}

/** Is this run the contents? */
export const isToc = (t: Pick<DocText, 'objects'>, r: { obj?: number }): boolean => r.obj !== undefined && t.objects[r.obj]?.kind === 'toc';


// ---------------------------------------------------------------- table of figures

/** What a table of figures shows when there are no captions of its kind yet (on screen and in the PDF only). */
export function emptyTof(name: string): string {
  return `Table of figures: no ${name ? `${name} ` : ''}captions yet. Add them with References ▸ Insert Caption and they appear here with their page numbers.`;
}

/** The labels a table of figures can list, as References > Insert Table of Figures offers them ('' is every caption). */
/** A caption label as a field switch's quoted text (TOC \\c "..."): without quotes or backslashes, which would end the text or escape its closing quote. */
export const captionSwitch = (name: string): string => name.replace(/["\\\u201c\u201d]/g, '');

/**
 * The label a Word TOC field lists the captions of, from its switches (\c "Figure"): '' when \c is
 * there with only spaces after it (two or more), or with quotes that hold nothing or only spaces, null
 * when it names none.
 */
export function captionLabelOf(switches: string): string | null {
  for (const m of switches.matchAll(/\\c(?:\s|(?="))([^"\\]*)(?:"([^"\\]*)("[\s"]*)?)?(?=\\|$)/gi)) {
    const [, bare, quoted, closed] = m;
    // "Figure" (the closing quote may be missing)
    if (quoted !== undefined && !bare.trim() && (quoted || closed !== undefined)) return quoted.trim();
    // Figure (or Figure", its opening quote missing)
    if (bare && !quoted?.trim() && closed === undefined) return bare.trim();
  }
  return null;
}

/**
 * A TOC field code without what its quotes hold where that has a backslash (but a label's, \c): letters there are no switch. The style names \t lists
 * are left out too, whatever they hold, but with `styles`. A quote right after a letter (\c Figure") only ends a word.
 */
export const tocSwitches = (instr: string, styles = false): string => instr.replace(/\\([ct])\s*"(?:[^"\\]|\\.)*"|(^|\s|\\[a-z*#@])"(?:[^"\\]|\\.)*"/gis, (m, sw?: string, before?: string) =>
  (sw ? (sw.toLowerCase() === 'c' || styles ? m : '\\t ""') : m.slice(before!.length).includes('\\') ? `${before}""` : m));

/**
 * Word's TOC field code as this program's object: a table of figures (the captions of one label, \\c "Figure", or those in
 * the Caption style), else a table of contents of its heading levels (\\o "1-3"; without \\h its lines are no links). Null for any other field.
 */
export function parseToc(instr: string): { kind: 'toc'; levels: number; noLinks?: boolean } | { kind: 'tof'; name: string } | null {
  const toc = /^\s*TOC\b(.*)$/is.exec(instr)?.[1];
  if (toc === undefined) return null;
  const plain = tocSwitches(toc), fig = captionLabelOf(plain);
  // (the Caption style on its own, as this program and Word write it: "Caption Title,1" is another style's)
  // (with headings too, \o or \u, it is a table of contents)
  if (fig !== null || (!/\\[ou]\b/i.test(outsideQuotes(toc)) && /\\t\s+"?caption(?:\s*[,;]\s*1)?\s*(?:"|\\|$)/i.test(tocSwitches(toc, true)))) return { kind: 'tof', name: fig ?? '' };
  const depth = /\\o[\s"]*\d+\s*-\s*(\d+)/i.exec(plain);
  return { kind: 'toc', levels: Math.max(1, Math.min(3, depth ? Number(depth[1]) : 3)), ...(/\\h\b/i.test(outsideQuotes(toc)) ? {} : { noLinks: true }) };
}

/**
 * Whether a contents' or figures' field code lists only some of what a live list here would, or lists it another way: headings from a level past
 * the first (\o "2-3"), those of some styles only (\t with no \o or \u), one part of the text (\b), captions without their
 * numbers (\a), lines without page numbers (\n). Its lines are kept as they are: live, the list would grow.
 */
export function tocIsPart(instr: string): boolean {
  // (a switch, not such letters in a quoted argument, as in a style's name)
  const outside = outsideQuotes(instr);
  if (/\\[abn]\b/i.test(outside)) return true;
  const from = /\\o\b/i.test(outside) ? /\\o[\s"]*(\d+)\s*-/i.exec(tocSwitches(instr)) : null;
  return from ? Number(from[1]) > 1 : /\\t\b/i.test(outside) && !/\\u\b/i.test(outside) && parseToc(instr)?.kind === 'toc';
}

/** A page number as a list's line ends with one (12, iv, S3, 4-2, passim). */
const PAGE_LABEL = /^(?:(?:[a-z]{0,3}\d{1,6}|[ivxlcdm]{1,10})(?:[-\u2013][a-z]{0,3}\d{1,6})?|passim)$/i;
/** One, or a range of Roman ones (iv-vi, IV-VI). */
export const isPageLabel = (s: string): boolean => PAGE_LABEL.test(s) || /^(?:[ivxl]{1,10}[-\u2013][ivxl]{1,10}|[IVXL]{1,10}[-\u2013][IVXL]{1,10})$/.test(s);
/** A heading's number typed before it (2, 2.1). */
const HEAD_NUMBER = /^\d[\d.]{0,20}[.)]?(?=\s|$)/;
/** A line's letters and digits, as lines are compared; a sign on its own in brackets, as (+)- and (−)-menthol have, tells two apart. */
const lettersOf = (s: string): string => s.toLowerCase().replace(/\(([+\u00b1\u2212\u2013-])\)/g, (_m, c: string) => (c === '+' ? 'plus' : c === '\u00b1' ? 'plusminus' : 'minus')).replace(/[^\p{L}\p{N}]+/gu, '');

/** What a list here would show, as listsAll compares it: made once for all the lists of a file that show the same. */
export function listItems(items: string[]): ReadonlySet<string> {
  const have = new Set(items.map(lettersOf));
  have.delete('');
  return have;
}

/**
 * Whether every line a file's contents, index or other list shows is one of `items` (listItems), what this program would list (a heading's, caption's or
 * entry's text, with its number or without): only then can a live list take the lines' place with nothing in them lost. Page numbers, a heading's
 * number, spaces and signs don't count.
 */
export function listsAll(lines: string[], have: ReadonlySet<string>): boolean {
  return lines.every((line) => {
    if (!line.trim()) return true;
    const parts = line.split(/[\t,]|\. /).map((x) => x.trim()).filter(Boolean);
    // (its last numbers may be pages or its own text: "Results, 2020, 4")
    const tries = [parts, parts.filter((x, i) => !i || !isPageLabel(x))];
    for (let n = parts.length - 1; n > 0 && n >= parts.length - 3 && isPageLabel(parts[n]); n--) tries.push(parts.slice(0, n));
    return tries.some((p) => {
      const text = p.join(' ');
      return have.has(lettersOf(text)) || have.has(lettersOf(text.replace(HEAD_NUMBER, '')));
    });
  });
}

export const TOF_NAMES = ['Figure', 'Scheme', 'Table', 'Chart', ''] as const;

/**
 * A table of figures' entries (References > Insert Table of Figures, as in Word): each caption
 * of the label `name` (every caption when '') in the order they come, as its whole caption
 * paragraph ("Figure 2. Synthesis of 3."), with the paragraph it is in for its page number.
 * One in a table's cell is listed too, on the page of its row (as the index lists a cell's entries). One in a text box is not:
 * Word's list reads the text itself, not the drawing layer its text boxes are in (Microsoft Knowledge Base article 157531, of
 * Word 97; later versions not checked). Compound numbers are left out.
 */
export function tofEntries(t: DocText, name: string, shown?: Map<number, string>): TocEntry[] {
  const out: TocEntry[] = [];
  const caption = (o: DocObject | undefined): boolean => o?.kind === 'seq' && o.name !== COMPOUND && (!name || o.name === name);
  if (!Object.values(t.objects).some(caption)) return out;
  const texts = shown ?? fieldTexts(t);
  // (each table once: a damaged file's table may hold itself)
  const seen = new Set<number>();
  // the captions in a text: the document's own, or a table cell's (`at`: the document's paragraph the table is in, and the cell)
  const walk = (text: TextRun[], paras: ParaStyle[] | undefined, at?: { para: number; inner: InnerPlace; deep?: boolean }): void => {
    if (at && !text.some((r) => r.obj !== undefined)) return;
    const runs = splitParagraphs(text);
    // (a caption's line after a line break, Shift+Enter, is one paragraph with it, as in the contents: one entry, a space between)
    for (const lines of lineGroups(fitParas(paras, runs.length), ownParagraph({ runs: text, objects: t.objects }))) {
      // (text marked deleted left out, as for the contents: the caption as it will read)
      const pr = lines.flatMap((k, i): TextRun[] => (i ? [{ text: ' ' }, ...runs[k]] : runs[k])).filter((r) => parseRev(r.rev)?.kind !== 'del');
      if (pr.some((r) => r.obj !== undefined && caption(t.objects[r.obj]))) {
        // fields show what they show in the text; figures in the paragraph are left out
        const line = lineRuns(pr, t.objects, (r) => (r.obj === undefined ? r.text : (texts.get(r.obj) ?? '').repeat(r.text.length)).split(SEQ_HIDDEN_TEXT).join(''));
        // (a paragraph of nothing but zero width characters, as a hidden caption number leaves, is empty, spaces between them too)
        if (anythingShown(line.text)) out.push({ level: 1, ...line, para: at?.para ?? lines[0], ...(at ? { at: at.inner, ...(at.deep || at.inner.id > 9_999_999 || lines[0] > 99_999 ? {} : { line: lines[0] }) } : {}) });
      }
      // the tables in this paragraph, a table inside a cell too
      for (const [i, k] of lines.entries()) for (const r of runs[k]) {
        const id = r.obj ?? -1, o = parseRev(r.rev)?.kind === 'del' ? undefined : t.objects[id];
        if (o?.kind !== 'table' || seen.has(id)) continue;
        seen.add(id);
        o.table.rows.forEach((row, r) => row.forEach((cell, c) => walk(cell.runs, cell.paras, at ? { ...at, deep: true } : { para: lines[i], inner: { id, cell: { r, c }, para: 0 } })));
      }
    }
  };
  walk(t.runs, t.paras);
  return out;
}

/** Is this run a table of figures? */
export const isTof = (t: Pick<DocText, 'objects'>, r: { obj?: number }): boolean => r.obj !== undefined && t.objects[r.obj]?.kind === 'tof';

/**
 * The look of one level of the contents: the document's TOC style for it ("toc 1"...), with the
 * look Word gave the entries over it when the table came from a Word file and keeps it.
 */
export function tocLevelStyle(t: Pick<DocText, 'styles'>, o: { look?: (TocLook | null)[] }, level: number): NamedStyle | undefined {
  const own = t.styles[`TOC${level}`];
  const look = o.look?.[level - 1];
  if (!look) return own;
  if (own) return { ...own, ...look };
  // (no TOC style: the usual indent and spacing of the level)
  const n = t.styles.Normal;
  return n ? { ...n, ...look, indent: (level - 1) * TOC_INDENT, spaceBefore: level === 1 ? 0.25 * n.size : 0 } : undefined;
}

