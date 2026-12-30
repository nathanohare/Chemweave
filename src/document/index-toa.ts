// An index and a table of authorities, as in Word (References > Mark Entry and Insert Index,
// Mark Citation and Insert Table of Authorities). Words and phrases are marked where they come
// up: each mark is kept on its paragraph (ParaStyle.xe and .ta, Word's XE and TA fields), so it
// moves with the text. The index lists the marked entries A to Z, with subentries under them
// and the pages they are on; the table of authorities lists the marked citations (cases,
// statutes, rules…) by category, each with its pages. Like the contents, both are worked out
// again whenever the text changes, with page numbers from laying the document out.

import type { InnerPlace } from './inner-objects';
import type { AuthorityMark, IndexMark, ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { withStack, layoutText, type Glyphs, type LaidLine, type Measure } from '../text/layout';
import { fitParas, paraCount } from '../text/paragraphs';
import type { DocText, NamedStyle } from './document';
import { parseRev } from './revisions';
import { notAfter } from '../regex-behind';
import { pushAll } from '../io/min-max';

/** Word's categories of authorities, numbered from 1 as in its Mark Citation window (Word's own 8 to 16 have no names). */
export const TOA_CATEGORIES = ['Cases', 'Statutes', 'Other Authorities', 'Rules', 'Treatises', 'Regulations', 'Constitutional Provisions'];

/** A category's name (its number, from 8 up). */
export const categoryName = (cat: number): string => TOA_CATEGORIES[cat - 1] ?? String(cat);

/** One page of an entry: its number as printed, in bold or italic when marked so. */
export interface PageRef { label: string; bold?: boolean; italic?: boolean }

/** A line of an index or table of authorities before it is laid out. */
export interface ListItem {
  /** 0: a heading (a letter, a category); 1: an entry; 2: a subentry. */
  level: number;
  text: string;
  pages: PageRef[];
  /** A cross-reference in place of (or after) the pages: "See Enolates". */
  see?: string;
  /** The paragraphs it is marked in (for going to it, and for working out its pages again). */
  paras: number[];
}

/** The text an index or table of authorities reads its marks from: the body, and the tables in it when its objects are given. */
export type MarkedText = Pick<DocText, 'runs' | 'paras'> & { objects?: DocText['objects'] };

/** Whether a run is left out of what is read (deleted text in a markup view that hides it: revisions.ts goneInView). */
export type Gone = (r: TextRun) => boolean;
/** A page's number as printed: that of a paragraph, or, with `end`, of the endnote that object is (its paragraph's where it isn't laid out), or, with `at`, of the row or text box in the paragraph. */
export interface PageOf {
  (para: number, end?: number, at?: InnerPlace): string;
  /** As in inner-objects.ts, for a place that is in no endnote. */
  sheet?(para: number, at?: InnerPlace): number | undefined;
}

/** Where a mark is: the body's paragraph it is on (itself, or the one holding the table, text box or note it is in), the endnote it is in, if any, and the outermost table's cell or text box. */
export interface MarkedAt { para: number; end?: number; at?: InnerPlace }
/** A paragraph with marks. */
interface MarkPlace extends MarkedAt { ps: ParaStyle; /** The document with this paragraph's style changed. */ put(ps: ParaStyle): DocText }

/**
 * The paragraphs `gone` text takes away whole, with their marks: those strictly inside one deletion. Its first and last are joined into
 * one that keeps the marks of both, but where only whole paragraphs go its first goes too, as accepting it does (revisions.ts joinCutParas).
 */
function goneParas(runs: TextRun[], gone: Gone | undefined): Set<number> {
  const out = new Set<number>();
  if (!gone) return out;
  // (the deletion being read, runs side by side as one: the paragraph it starts in, and whether at its start)
  let p = 0, from = -1, whole = false, ended = true;
  const close = () => {
    if (from >= 0) for (let q = whole && ended ? from : from + 1; q < p; q++) out.add(q);
    from = -1;
  };
  for (const r of runs) {
    if (!r.text) continue;
    if (!gone(r)) close();
    else if (from < 0) { from = p; whole = ended; }
    if (r.obj === undefined) for (const ch of r.text) if (ch === '\n') p++;
    ended = r.obj === undefined && r.text.endsWith('\n');
  }
  close();
  return out;
}

/**
 * The paragraphs with marks, in the order an index and a table of authorities read them: each body paragraph, then those of the table
 * cells, text boxes and notes in it (also inside each other: a table in a text box), as Word's INDEX and TOA read an XE or TA field there.
 * What `gone` leaves out is not read. Stops when `see` gives true.
 */
function eachMarked(t: MarkedText, gone: Gone | undefined, see: (m: MarkPlace) => boolean | void): void {
  const doc = t as DocText;
  const objects = t.objects ?? {};
  const has = (ps: ParaStyle | undefined): ps is ParaStyle => !!ps && !!(ps.xe?.length || ps.ta?.length);
  const swap = (paras: ParaStyle[] | undefined, i: number, ps: ParaStyle) => (paras ?? []).map((x, j) => (j === i ? ps : x));
  const own = (text: { runs: TextRun[]; paras?: ParaStyle[] }, at: MarkedAt, put: (paras: ParaStyle[]) => DocText): boolean => {
    if (!text.paras?.some(has)) return false;
    const out = goneParas(text.runs, gone);
    return text.paras.some((ps, i) => has(ps) && !out.has(i) && !!see({ ...at, ps, put: (next) => put(swap(text.paras, i, next)) }));
  };
  // (each object once, however deep, and no deeper than the objects go: a damaged file's table that holds itself is met once)
  const seen = new Set<number>();
  const inside = (id: number, at: MarkedAt): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    const o = objects[id];
    if (o?.kind !== 'table' && o?.kind !== 'textbox' && o?.kind !== 'note') return false;
    const set = (next: DocText['objects'][number]): DocText => ({ ...doc, objects: { ...doc.objects, [id]: next } });
    const here: MarkedAt = o.kind === 'note' ? (o.end ? { para: at.para, end: id } : at) : at.at || at.end !== undefined ? at : { ...at, at: { id, para: 0 } };
    const cellAt = (r: number, c: number): MarkedAt => (here.at?.id === id ? { ...here, at: { id, cell: { r, c }, para: 0 } } : here);
    if (o.kind === 'table') {
      if (o.table.rows.some((row, r) => row.some((cell, c) => own(cell, cellAt(r, c), (paras) => set({ ...o, table: { ...o.table, rows: o.table.rows.map((x, ri) => (ri === r ? x.map((y, ci) => (ci === c ? { ...y, paras } : y)) : x)) } }))))) return true;
    } else if (own(o, here, (paras) => set({ ...o, paras }))) return true;
    const within = (x: { runs: TextRun[] }, place: MarkedAt): boolean => x.runs.some((r) => r.obj !== undefined && !gone?.(r) && inside(r.obj, place));
    return o.kind === 'table' ? o.table.rows.some((row, r) => row.some((cell, c) => within(cell, cellAt(r, c)))) : within(o, here);
  };
  const out = goneParas(t.runs, gone);
  const body = (p: number): boolean => { const ps = t.paras[p]; return has(ps) && !out.has(p) && !!see({ para: p, ps, put: (next) => ({ ...doc, paras: swap(t.paras, p, next) }) }); };
  let p = 0;
  if (body(0)) return;
  for (const r of t.runs) {
    if (r.obj !== undefined) { if (!gone?.(r) && inside(r.obj, { para: p })) return; }
    else for (const ch of r.text) if (ch === '\n' && body(++p)) return;
  }
}

/** The places an index or table of authorities lists the pages of. */
export function markedPlaces(t: MarkedText, gone?: Gone): MarkedAt[] {
  const out: MarkedAt[] = [];
  eachMarked(t, gone, ({ para, end, at }) => { out.push({ para, end, at }); });
  return out;
}

const key = (s: string) => s.trim().toLocaleLowerCase();
const collate = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Where a mark is, and how its page is printed. */
interface Mark extends MarkedAt { bold?: boolean; italic?: boolean }

/** Pages in the order of the document, each once (a bold or italic mark makes its page so): by the page a mark is laid out on where all are known (a text box can be on a later one than its paragraph), else in the order of the text; endnotes, set after the text, last. */
function pagesFor(marks: Mark[], pageOf: PageOf): PageRef[] {
  const out = new Map<string, PageRef>();
  // (a table's rows in their order: its cells are read before the tables inside them)
  const objects = new Map<number, number>();
  for (const { at } of marks) if (at && !objects.has(at.id)) objects.set(at.id, objects.size);
  const object = ({ at }: Mark) => (at ? objects.get(at.id)! : -1), row = ({ at }: Mark) => at?.cell?.r ?? 0;
  const sheets = new Map(marks.map((m) => [m, m.end === undefined ? pageOf.sheet?.(m.para, m.at) : 0]));
  const known = marks.every((m) => sheets.get(m) !== undefined), sheet = (m: Mark) => (known ? sheets.get(m)! : 0);
  for (const m of [...marks].sort((a, b) => Number(a.end !== undefined) - Number(b.end !== undefined) || sheet(a) - sheet(b) || a.para - b.para || object(a) - object(b) || row(a) - row(b))) {
    const label = pageOf(m.para, m.end, m.at);
    if (!label) continue;
    const got = out.get(label) ?? { label };
    if (m.bold) got.bold = true;
    if (m.italic) got.italic = true;
    out.set(label, got);
  }
  return [...out.values()];
}

/** The letter an entry is filed under (its first letter, or # for numbers and signs). */
export function indexLetter(text: string): string {
  const ch = text.trim().charAt(0).toLocaleUpperCase();
  return /\p{L}/u.test(ch) ? ch.normalize('NFD').charAt(0) : '#';
}

/**
 * The index's lines: each entry A to Z (as the language sorts, ignoring case and accents), its
 * pages, and under it its subentries with theirs; a letter heading over each letter's entries
 * when `letters`.
 */
export function indexItems(t: MarkedText, pageOf: PageOf, letters = false, gone?: Gone): ListItem[] {
  type Main = { text: string; marks: Mark[]; see?: string; subs: Map<string, Main> };
  const mains = new Map<string, Main>();
  eachMarked(t, gone, ({ para, end, at, ps }) => {
    for (const m of ps.xe ?? []) {
      if (!m.main.trim()) continue;
      let e = mains.get(key(m.main));
      if (!e) { e = { text: m.main.trim(), marks: [], subs: new Map() }; mains.set(key(m.main), e); }
      if (m.sub?.trim()) {
        let s = e.subs.get(key(m.sub));
        if (!s) { s = { text: m.sub.trim(), marks: [], subs: new Map() }; e.subs.set(key(m.sub), s); }
        e = s;
      }
      if (m.see?.trim()) e.see ??= m.see.trim();
      else e.marks.push({ para, end, at, bold: m.bold, italic: m.italic });
    }
  });
  const sorted = (m: Map<string, Main>) => [...m.values()].sort((a, b) => collate.compare(a.text, b.text));
  const out: ListItem[] = [];
  let letter = '';
  for (const e of sorted(mains)) {
    const l = indexLetter(e.text);
    if (letters && l !== letter) { out.push({ level: 0, text: l === '#' ? 'Symbols' : l, pages: [], paras: [] }); letter = l; }
    out.push({ level: 1, text: e.text, pages: pagesFor(e.marks, pageOf), see: e.see, paras: e.marks.map((x) => x.para) });
    for (const s of sorted(e.subs)) out.push({ level: 2, text: s.text, pages: pagesFor(s.marks, pageOf), see: s.see, paras: s.marks.map((x) => x.para) });
  }
  return out;
}

/** The citations marked for a table of authorities, each once: its long form (from the mark that gives one) and category, and where it is marked. */
export interface Authority { short: string; long: string; cat: number; paras: number[]; /** For each of `paras`, the endnote it is in, if any. */ ends: (number | undefined)[]; /** And the cell or text box. */ places?: (InnerPlace | undefined)[] }

export function authorities(t: MarkedText, gone?: Gone): Authority[] {
  const got = new Map<string, Authority>();
  eachMarked(t, gone, ({ para, end, at, ps }) => {
    for (const m of ps.ta ?? []) {
      const short = m.short.trim() || m.long?.trim() || '';
      if (!short) continue;
      let a = got.get(key(short));
      if (!a) { a = { short, long: '', cat: 0, paras: [], ends: [] }; got.set(key(short), a); }
      if (m.long?.trim() && !a.long) a.long = m.long.trim();
      if (m.cat && !a.cat) a.cat = m.cat;
      a.paras.push(para);
      a.ends.push(end);
      // (left out when none is in one)
      if (at) (a.places ??= [])[a.paras.length - 1] = at;
    }
  });
  for (const a of got.values()) { if (!a.long) a.long = a.short; if (!a.cat) a.cat = 1; }
  return [...got.values()];
}

/** How many pages make "passim" (Word's: five or more). */
export const PASSIM = 5;

/** The table of authorities' lines: each category asked for (all when 0) under its heading, its citations A to Z with their pages. */
export function toaItems(t: MarkedText, cat: number, pageOf: PageOf, passim = false, gone?: Gone): ListItem[] {
  const all = authorities(t, gone);
  const cats = cat ? [cat] : [...new Set(all.map((a) => a.cat))].sort((a, b) => a - b);
  const out: ListItem[] = [];
  for (const c of cats) {
    const mine = all.filter((a) => a.cat === c).sort((a, b) => collate.compare(a.long, b.long));
    if (!mine.length && !cat) continue;
    out.push({ level: 0, text: categoryName(c), pages: [], paras: [] });
    for (const a of mine) {
      const pages = pagesFor(a.paras.map((para, i) => ({ para, end: a.ends[i], at: a.places?.[i] })), pageOf);
      out.push({ level: 1, text: a.long, pages: passim && pages.length >= PASSIM ? [{ label: 'passim', italic: true }] : pages, paras: a.paras });
    }
  }
  return out;
}

/** What an index shows when nothing is marked yet (on screen and in the PDF only). */
export const EMPTY_INDEX = 'Index: no entries marked yet. Select a word and choose References ▸ Mark Entry (Alt+Shift+X), and it appears here with its page numbers.';
export function emptyToa(cat: number): string {
  return `Table of authorities: no ${cat ? `${categoryName(cat).toLowerCase()} ` : ''}citations marked yet. Select one and choose References ▸ Mark Citation (Alt+Shift+I), and it appears here with its pages.`;
}

/** How far each level is indented, and how far an entry's lines after its first hang in (as Word's Index 1 and 2). */
export const INDEX_INDENT = 14;

/**
 * The lines laid out `wrap` wide: headings in bold with space above, entries and subentries
 * indented by level with their later lines hanging in. The pages follow each entry after a
 * comma ("Aldol reaction, 3, 7"), or, with `right` (the table of authorities always), at the
 * right after a line of dots.
 */
export function listLines(items: ListItem[], st: NamedStyle, line: number | undefined, wrap: number, measure: Measure, empty: string, right: boolean, defaultTab?: number, sep = ', ', between = ', '): LaidLine[] {
  const base = { font: st.font, size: st.size };
  const family = withStack(st.font);
  if (!items.length) {
    return layoutText({ runs: [{ ...base, italic: true, color: '#8a8f98', text: empty }], paras: [{ line }], justify: 'left', wrap, boxes: true }, st.size, measure).lines;
  }
  // a cross-reference's See is in italics
  const seeRuns = (see: string): TextRun[] => { const first = see.split(/\s+/)[0]; return [{ ...base, italic: true, text: first }, { ...base, text: see.slice(first.length) }]; };
  const pageRuns = (it: ListItem): TextRun[] => it.pages.flatMap((p, i) => [...(i && between ? [{ ...base, text: between }] : []), { ...base, text: p.label, ...(p.bold ? { bold: true } : {}), ...(p.italic ? { italic: true } : {}) }]);
  // what stands at the right of an entry, in pieces of one look each: its pages, each as it was marked, and its cross-reference
  type Piece = { text: string; style: string; w: number };
  const labels = items.map((it): Piece[] => {
    if (!right || !it.level) return [];
    const pages = pageRuns(it), see = it.see ? seeRuns(it.see) : [];
    return rt.normalizeRuns([...pages, ...(pages.length && see.length ? [{ ...base, text: '; ' }] : []), ...see].filter((r) => r.text)).map((r) => {
      // (as the layout writes a run's style for measuring)
      const style = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}`;
      return { text: r.text, style, w: measure(r.text, st.size, family, style) };
    });
  });
  const widthOf = (label: Piece[]) => label.reduce((w, p) => w + p.w, 0);
  const numW = labels.reduce((w, l) => Math.max(w, widthOf(l)), 0);
  const keep = right ? numW + 2 * st.size : 0;
  const runs: TextRun[] = [];
  const paras: ParaStyle[] = [];
  items.forEach((it, i) => {
    if (i) runs.push({ ...base, text: '\n' });
    if (it.level === 0) {
      runs.push({ ...base, bold: true, text: it.text });
      paras.push({ line, spaceBefore: i ? st.size : 0, spaceAfter: 0.25 * st.size, keepNext: true });
      return;
    }
    runs.push({ ...base, text: it.text });
    if (!right) {
      if (it.pages.length) { runs.push({ ...base, text: sep }); pushAll(runs, pageRuns(it)); }
      if (it.see) { runs.push({ ...base, text: '. ' }); pushAll(runs, seeRuns(it.see)); }
    }
    const indent = (it.level - 1) * INDEX_INDENT + INDEX_INDENT;
    paras.push({ line, indent, firstLine: -INDEX_INDENT, indentRight: keep || undefined });
  });
  const lay = layoutText({ runs, paras, justify: 'left', wrap, boxes: true, ...(defaultTab ? { defaultTab } : {}) }, st.size, measure);
  if (!right) return lay.lines;
  const unit = '. ';
  const unitW = measure(unit, st.size, family, '');
  const lines = lay.lines.map((l) => ({ ...l, pieces: [...l.pieces] }));
  for (const l of lines) {
    if (!l.last || !items[l.para]?.level) continue;
    const label = labels[l.para] ?? [];
    const numX = wrap - widthOf(label);
    const from = l.x + l.width + 0.4 * st.size;
    const to = numX - 0.3 * st.size;
    const n = unitW > 0 ? Math.floor((to - from) / unitW) : 0;
    const piece = (text: string, x: number, pw: number, style = ''): Glyphs => ({ text, start: l.end, x, w: pw, dy: 0, size: st.size, family, style, decor: true });
    if (n > 0) {
      const dots = unit.repeat(n).trimEnd();
      const dw = measure(dots, st.size, family, '');
      l.pieces.push(piece(dots, to - dw, dw));
    }
    let x = numX;
    for (const p of label) { l.pieces.push(piece(p.text, x, p.w, p.style)); x += p.w; }
    l.width = wrap - l.x;
  }
  return lines;
}

/** The lines as plain text ("Aldol reaction, 3, 7"), for finding text and the Word file's field. */
export function itemText(it: ListItem): string {
  return [it.text, ...it.pages.map((p) => p.label)].join(', ') + (it.see ? `. ${it.see}` : '');
}

// ---------------------------------------------------------------- marking

/**
 * Mark an entry in one paragraph, or (Mark All) in every paragraph where its text comes up as a
 * whole word, once each (as Word does); a paragraph already marked with the same entry isn't
 * marked again. Gives the text and how many paragraphs were marked.
 */
export function markIndex(t: DocText, para: number, m: IndexMark, all = false, find = m.main): { t: DocText; count: number } {
  const n = paraCount(rt.plainText(t.runs));
  const paras = fitParas(t.paras, n);
  const same = (x: IndexMark) => key(x.main) === key(m.main) && key(x.sub ?? '') === key(m.sub ?? '') && key(x.see ?? '') === key(m.see ?? '');
  const targets = all ? paragraphsWith(t, find) : [para];
  let count = 0;
  for (const p of targets) {
    const have = paras[p].xe ?? [];
    if (have.some(same)) continue;
    paras[p] = { ...paras[p], xe: [...have, clean(m)] };
    count++;
  }
  return { t: { ...t, paras }, count };
}

/** Mark a citation for the table of authorities (Mark All: in the paragraph given, whose full citation may not hold the short form, and wherever the short form comes up). */
export function markAuthority(t: DocText, para: number, m: AuthorityMark, all = false, find = m.short): { t: DocText; count: number } {
  const n = paraCount(rt.plainText(t.runs));
  const paras = fitParas(t.paras, n);
  // (one marked only in deleted text is as good as not marked: its long form goes with that text)
  const first = !authorities(t, deleted).some((a) => key(a.short) === key(m.short));
  const targets = all ? paragraphsWith(t, find) : [para];
  if (!targets.includes(para)) targets.unshift(para);
  let count = 0;
  for (const p of targets) {
    const have = paras[p].ta ?? [];
    if (have.some((x) => key(x.short) === key(m.short))) continue;
    // the long form and category go on the first mark; the rest just name the short form, as Word does
    const mark: AuthorityMark = count === 0 && first ? { short: m.short.trim(), ...(m.long?.trim() ? { long: m.long.trim() } : {}), cat: m.cat ?? 1 } : { short: m.short.trim() };
    paras[p] = { ...paras[p], ta: [...have, mark] };
    count++;
  }
  return { t: { ...t, paras }, count };
}

/** Text a tracked change deletes. */
const deleted: Gone = (r) => parseRev(r.rev)?.kind === 'del';

/**
 * A citation's long form and category changed. They live on its first mark, the first the table of authorities reads (eachMarked: it can be
 * in a table cell, a text box or a note); where that one is in deleted text, on the first that isn't too, so they stay when it goes.
 */
export function setAuthority(t: DocText, short: string, patch: { long?: string; cat?: number }): DocText {
  const k = key(short);
  const first = (d: DocText, gone?: Gone): DocText => {
    let got = d;
    eachMarked(d, gone, ({ ps, put }) => {
      if (!ps.ta?.some((x) => key(x.short) === k)) return false;
      got = put({ ...ps, ta: ps.ta.map((x) => (key(x.short) === k ? { ...x, ...patch } : x)) });
      return true;
    });
    return got;
  };
  return first(first(t), deleted);
}

/** Take an index entry (by its text and subentry) or a citation (by its short form) off a paragraph, or off every paragraph when `para` is -1. */
export function unmark(t: DocText, para: number, what: { xe?: IndexMark; ta?: string }): DocText {
  const paras = t.paras.map((p, i) => {
    if (!p || (para >= 0 && i !== para)) return p;
    const out: ParaStyle = { ...p };
    if (what.xe && p.xe) { const xe = p.xe.filter((x) => !(key(x.main) === key(what.xe!.main) && key(x.sub ?? '') === key(what.xe!.sub ?? ''))); if (xe.length) out.xe = xe; else delete out.xe; }
    if (what.ta && p.ta) { const ta = p.ta.filter((x) => key(x.short) !== key(what.ta!)); if (ta.length) out.ta = ta; else delete out.ta; }
    return out;
  });
  return { ...t, paras };
}

function clean(m: IndexMark): IndexMark {
  return { main: m.main.trim(), ...(m.sub?.trim() ? { sub: m.sub.trim() } : {}), ...(m.see?.trim() ? { see: m.see.trim() } : {}), ...(m.bold ? { bold: true } : {}), ...(m.italic ? { italic: true } : {}) };
}

/** The paragraphs whose text has `find` as a whole word or phrase (ignoring case), in order. An accent typed as its own character is part of its word, and a hyphen or joiner that doesn't show doesn't end one, as for Find. */
export function paragraphsWith(t: Pick<DocText, 'runs'>, find: string): number[] {
  const f = find.trim();
  if (!f) return [];
  const unseen = '\\u00ad\\u061c\\u200c-\\u200f\\u2060-\\u2064\\ufeff', edge = `(?:[\\ufe00-\\ufe0f]|[^\\p{L}\\p{N}\\p{Mn}\\p{Mc}${unseen}])`;
  const esc = f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const re = new RegExp(`(?:^|${edge})[${unseen}]*${esc}(?=[${unseen}]*(?:$|${edge}))`, 'iu');
  return rt.plainText(t.runs).split('\n').flatMap((p, i) => (re.test(p) ? [i] : []));
}

// ---------------------------------------------------------------- Word's fields

/** Text in a field's quotes: quotes and backslashes escaped (and, in an entry, colons, which split levels). */
const quoted = (s: string, colons = false) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/:/g, colons ? '\\:' : ':')}"`;

/** The paragraphs of a table's first cell with the index entries and marked citations of the table's own paragraph, which Word and RTF files have no paragraph for. */
export function withTableMarks(paras: ParaStyle[], of: Pick<ParaStyle, 'xe' | 'ta'> | undefined): ParaStyle[] {
  if (!paras.length || (!of?.xe?.length && !of?.ta?.length)) return paras;
  const first = { ...paras[0] };
  if (of.xe?.length) first.xe = [...of.xe, ...(first.xe ?? [])];
  if (of.ta?.length) first.ta = [...of.ta, ...(first.ta ?? [])];
  return [first, ...paras.slice(1)];
}

/** Keep the change the entries and citations of a table's own paragraph are in: its table's (`cut`), not the one of the cell they are written in. Those of a table round this one, which come to it with its first cell, have theirs. Gives what forgets them again, for once they are written: a table moved with Track Changes on has its entries in its second copy too. */
export function noteTableEntries(kept: Map<object, string | undefined>, of: Pick<ParaStyle, 'xe' | 'ta'> | undefined, cut: string | undefined): () => void {
  const added = [...(of?.xe ?? []), ...(of?.ta ?? [])].filter((m) => !kept.has(m));
  for (const m of added) kept.set(m, cut);
  return () => { for (const m of added) kept.delete(m); };
}

/** An index entry as Word's XE field instruction. */
export function xeInstr(m: IndexMark): string {
  const entry = m.main.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/:/g, '\\:') + (m.sub ? ':' + m.sub.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/:/g, '\\:') : '');
  return ` XE "${entry}"${m.see ? ` \\t ${quoted(m.see)}` : ''}${m.bold ? ' \\b' : ''}${m.italic ? ' \\i' : ''} `;
}

/** A citation as Word's TA field instruction. */
export function taInstr(m: AuthorityMark): string {
  return ` TA${m.long ? ` \\l ${quoted(m.long)}` : ''} \\s ${quoted(m.short)}${m.cat ? ` \\c ${m.cat}` : ''} `;
}

/** An index as Word's INDEX field instruction (\c columns, \h letter headings, \e what comes before the page numbers: a tab, or a separator of its own, \l what comes between them). */
export function indexInstr(o: { cols?: number; right?: boolean; letters?: boolean; sep?: string; between?: string }): string {
  return ` INDEX${o.letters ? ' \\h "A"' : ''}${o.right ? ' \\e "\t"' : o.sep !== undefined ? ` \\e ${quoted(indexSep(o))}` : ''}${o.between !== undefined ? ` \\l ${quoted(pageSep(o))}` : ''} \\c "${Math.max(1, Math.min(4, o.cols ?? 1))}" \\z "1033" `;
}

/** A table of authorities of one category as Word's TOA field instruction (\h its heading, \p passim). */
export function toaInstr(cat: number, passim = false): string {
  return ` TOA \\h \\c "${cat}"${passim ? ' \\p' : ''} `;
}

/** A field instruction's words: its name, then each argument (quoted text with its escapes undone) and switch. */
export function fieldWords(instr: string): { text: string; quoted: boolean }[] {
  const out: { text: string; quoted: boolean }[] = [];
  let i = 0;
  const s = instr;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === '"') {
      let text = '';
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length) { text += s[i] === '\\' && s[i + 1] === ':' ? '\\:' : s[i + 1]; i += 2; continue; }
        text += s[i++];
      }
      i++;
      out.push({ text, quoted: true });
    } else {
      let text = '';
      // (an argument can stand right after its switch: \e" - ")
      while (i < s.length && !/\s/.test(s[i]) && !(s[i] === '"' && /^\\[a-z*#@]$/i.test(text))) text += s[i++]; // bounded: one step for each character of the field code
      out.push({ text, quoted: false });
    }
  }
  return out;
}

/** A field code without what is in its quotes: where its switches are, and not such letters in an argument. */
export function outsideQuotes(instr: string): string {
  // (an argument can stand right after its switch, \e" ", and the next switch right after that, so the quotes are followed one by one)
  let outside = '', quotes = false, ended = -1;
  for (let i = 0; i < instr.length; i++) { // bounded: one step for each character of the field code
    // (one right after a letter, \c Figure", only ends a word, as tocSwitches has it, but for a switch's own)
    if (instr[i] === '"') { if (quotes || i === 0 || ended === i - 1 || /\s/.test(instr[i - 1]) || (instr[i - 2] === '\\' && instr[i - 3] !== '\\')) { quotes = !quotes; if (!quotes) ended = i; } outside += ' '; } else if (!quotes) outside += instr[i]; else if (instr[i] === '\\') i++;
  }
  return outside;
}

/** A switch's argument (\c "2"), or true for a switch with none, or undefined when it isn't there. */
function switchArg(words: { text: string; quoted: boolean }[], name: string): string | true | undefined {
  const i = words.findIndex((w) => !w.quoted && w.text.toLowerCase() === `\\${name}`);
  if (i < 0) return undefined;
  const next = words[i + 1];
  return next && (next.quoted || !next.text.startsWith('\\')) ? next.text : true;
}

/** An XE field's entry, or null when it isn't one. Levels past the second join the subentry. */
export function parseXe(instr: string): IndexMark | null {
  const w = fieldWords(instr);
  if (w[0]?.text.toUpperCase() !== 'XE' || !w[1]) return null;
  const see = switchArg(w, 't');
  return indexMark(w[1].text, { ...(typeof see === 'string' && see ? { see } : {}), ...(switchArg(w, 'b') ? { bold: true } : {}), ...(switchArg(w, 'i') ? { italic: true } : {}) });
}

/** An index entry from its text as Word has it ("main:sub"), or null for an empty one. */
export function indexMark(text: string, more: Omit<IndexMark, 'main' | 'sub'> = {}): IndexMark | null {
  // levels are split at colons not escaped (\:)
  const levels = text.split(notAfter(/:/, /\\/)).map((x) => x.replace(/\\:/g, ':').trim());
  if (!levels[0]) return null;
  return {
    main: levels[0],
    ...(levels.length > 1 && levels.slice(1).join(', ') ? { sub: levels.slice(1).join(', ') } : {}),
    ...more,
  };
}

/** A TA field's citation, or null. */
export function parseTa(instr: string): AuthorityMark | null {
  const w = fieldWords(instr);
  if (w[0]?.text.toUpperCase() !== 'TA') return null;
  const long = switchArg(w, 'l'), short = switchArg(w, 's'), cat = switchArg(w, 'c');
  const s = typeof short === 'string' ? short : typeof long === 'string' ? long : '';
  if (!s.trim()) return null;
  const c = typeof cat === 'string' ? Number(cat) : NaN;
  return { short: s.trim(), ...(typeof long === 'string' && long.trim() ? { long: long.trim() } : {}), ...(Number.isInteger(c) && c > 0 ? { cat: c } : {}) };
}

/** The longest separator kept of an INDEX field's: Word's are a few characters. */
const MAX_SEP = 15;
const oneLine = (sep: string | undefined): string => (sep === undefined ? ', ' : [...sep.slice(0, 4 * MAX_SEP)].slice(0, MAX_SEP).join('').replace(/[\p{Cc}\u2028\u2029]/gu, ' '));
/** What stands between an index's entries and their page numbers: a comma, or a separator of its own (or none), on one line. */
export const indexSep = (o: { sep?: string }): string => oneLine(o.sep);
/** What stands between two page numbers of an index: a comma, or a separator of its own, on one line. */
export const pageSep = (o: { between?: string }): string => oneLine(o.between);

/** An INDEX field's settings, or null. */
export function parseIndex(instr: string): { cols?: number; right?: boolean; letters?: boolean; sep?: string; between?: string } | null {
  const w = fieldWords(instr);
  if (w[0]?.text.toUpperCase() !== 'INDEX') return null;
  const c = switchArg(w, 'c'), e = switchArg(w, 'e'), l = switchArg(w, 'l'), h = switchArg(w, 'h');
  const cols = typeof c === 'string' ? Math.max(1, Math.min(4, Math.round(Number(c)) || 1)) : 1;
  return { ...(cols > 1 ? { cols } : {}), ...(typeof e === 'string' && e.includes('\t') ? { right: true } : typeof e === 'string' && e !== ', ' ? { sep: indexSep({ sep: e }) } : {}), ...(typeof l === 'string' && l !== ', ' ? { between: pageSep({ between: l }) } : {}), ...(h !== undefined ? { letters: true } : {}) };
}

/** Whether an INDEX or TOA field lists only some entries or part of the text (INDEX \\b, \\f and \\p, TOA \\b): a switch, not such letters in a quoted argument. */
export function listsPart(instr: string): boolean {
  return (/^\s*INDEX\b/i.test(instr) ? /\\[bfp]\b/i : /\\b\b/i).test(outsideQuotes(instr));
}

/** A TOA field's category and passim switch, or null. */
export function parseToa(instr: string): { cat: number; passim?: boolean } | null {
  const w = fieldWords(instr);
  if (w[0]?.text.toUpperCase() !== 'TOA') return null;
  const c = switchArg(w, 'c');
  const cat = typeof c === 'string' ? Math.max(1, Math.round(Number(c)) || 1) : 1;
  return { cat, ...(switchArg(w, 'p') ? { passim: true } : {}) };
}

/** Is this run an index or a table of authorities? */
export const isIndexLike = (t: Pick<DocText, 'objects'>, r: { obj?: number }): boolean => r.obj !== undefined && (t.objects[r.obj]?.kind === 'index' || t.objects[r.obj]?.kind === 'toa');
