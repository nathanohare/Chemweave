// Turning text into a table and a table back into text (Word's Convert Text to Table and
// Convert to Text), splitting a table in two (Split Table), and merging a block of cells. Each
// gives a new document (or table); the caller makes it one undo step.

import type { Justify, ParaStyle, TableCell, TableData, TextRun } from '../model';
import * as rt from '../richtext';
import { cmtIds, cmtString } from './comments';
import { ListCounter, cleanPara, onceEach, fitParas, lineGroups, listInfo, paraCount, paraRange, paragraphMarks, splitParagraphs } from '../text/paragraphs';
import { coveringCell, isCovered, rowHeights, rowSpanOf, spanOf } from '../table';
import { nextObjectId, objectOffsets, objectRun, ownParagraph, paraFromStyle, PARA_KEYS, styleOf, type DocObject, type DocText, type NamedStyle } from './document';
import type { CellBlock } from './table-styles';
import { parseRev, revText } from './revisions';
import { asLinked, linkedHf, sectionsOf } from './sections';
import { pushAll } from '../io/min-max';
import { charStarts, separatorPlaces } from '../text/clusters';

/** What separates the cells in the text: tabs, commas, semicolons, each paragraph its own cell, or another character. */
export type Separator = 'tab' | 'comma' | 'semicolon' | 'para' | { other: string };

export const SEPARATOR_NAMES: [string, string][] = [['tab', 'Tabs'], ['comma', 'Commas'], ['semicolon', 'Semicolons'], ['para', 'Paragraphs'], ['other', 'Other']];

/** The first character typed as another separator, whole as people see it: with its accents, or an emoji of several characters. */
export const otherChar = (typed: string): string => typed.slice(0, charStarts(typed)?.[1] ?? (charStarts(typed) ? typed.length : 1));
const sepChar = (s: Separator): string => (s === 'tab' ? '\t' : s === 'comma' ? ',' : s === 'semicolon' ? ';' : s === 'para' ? '\n' : otherChar(s.other) || '\t');

function allParas(t: Pick<DocText, 'runs' | 'paras'>): ParaStyle[] {
  return fitParas(t.paras, paraCount(rt.plainText(t.runs)));
}

/** The separator the paragraphs most likely use: tabs if any, else commas, else semicolons, else each paragraph a cell. */
export function guessSeparator(lines: string[]): Separator {
  if (lines.some((l) => l.includes('\t'))) return 'tab';
  if (lines.length && lines.every((l) => l.includes(','))) return 'comma';
  if (lines.length && lines.every((l) => l.includes(';'))) return 'semicolon';
  return 'para';
}

/** The most columns a table made from text has (Word's Convert Text to Table takes up to 63). */
export const MAX_COLUMNS = 63;

/** A paragraph's runs cut at each separator character (the separators left out), into `most` cells at most: the last one keeps the rest of the text, separators and all. */
function cutRuns(runs: TextRun[], ch: string, most: number): TextRun[][] {
  const text = rt.plainText(runs), out: TextRun[][] = [];
  let from = 0;
  for (const [start, end] of separatorPlaces(text, ch, most - 1)) { out.push(rt.sliceRuns(runs, from, start)); from = end; }
  out.push(rt.sliceRuns(runs, from, text.length));
  return out.map((cell) => rt.normalizeRuns(cell).filter((r) => r.text));
}

export interface TextToTableOptions {
  sep: Separator;
  /** How many columns (the most cells in a paragraph when left out; for 'para', the cells per row). */
  cols?: number;
  /** The width the columns share. */
  width: number;
  lines?: TableData['lines'];
  style?: string;
}

/** Paragraphs `first` to `last`, each as its lines (Shift+Enter); a table or a list in the text is one of its own. */
function linesTogether(t: DocText, paras: ParaStyle[], first: number, last: number): number[][] {
  const own = ownParagraph(t);
  return lineGroups(paras.slice(first, last + 1), (p) => own(p + first)).map((g) => g.map((p) => p + first));
}

/** The text of each paragraph from `first` to `last`, its lines together: what textToTable makes a row of. */
export function rowTexts(t: DocText, first: number, last: number): string[] {
  const lines = rt.plainText(t.runs).split('\n'), paras = allParas(t);
  return linesTogether(t, paras, first, Math.min(last, paras.length - 1)).map((g) => g.map((p) => lines[p] ?? '').join('\n'));
}

/**
 * Paragraphs `first` to `last` as a table: each paragraph a row, cut into cells at the
 * separator (or, with 'para', each paragraph a cell, `cols` to a row). A line after a line break
 * (Shift+Enter) goes on in its paragraph's row, in the cell the line before it ends in, as in Word. The table takes their
 * place as a paragraph of its own; its id is given back.
 */
export function textToTable(t: DocText, first: number, last: number, opts: TextToTableOptions): { t: DocText; id: number } {
  const text = rt.plainText(t.runs);
  const paras = allParas(t);
  last = Math.min(last, paras.length - 1);
  const parts = splitParagraphs(t.runs);
  const ch = sepChar(opts.sep);
  // (`more`: the paragraph settings of a cell's lines after its first)
  type Cut = { runs: TextRun[]; ps: ParaStyle; more: ParaStyle[] };
  let rows: Cut[][] = [];
  // the paragraphs, each as its lines, and the number of each one's first line
  const whole = linesTogether(t, paras, first, last);
  const line = (p: number): ParaStyle => ({ soft: true, xe: paras[p].xe, ta: paras[p].ta });
  const cut = (r: TextRun[]) => rt.normalizeRuns(r).filter((x) => x.text);
  // (the line breaks kept in a cell keep their tracked change: rejecting one put in takes it out again)
  const breaks = paragraphMarks(t.runs).flatMap((r): TextRun[] => (r ? [{ ...r, text: '\n' }] : []));
  if (ch === '\n') {
    const cells = whole.map((ps): Cut => ({ runs: cut(ps.flatMap((p, i) => [...(i ? [breaks[p - 1]] : []), ...parts[p]])), ps: paras[ps[0]], more: ps.slice(1).map(line) }));
    const n = Math.max(1, Math.min(MAX_COLUMNS, Math.floor(opts.cols ?? 1) || 1));
    for (let i = 0; i < cells.length; i += n) rows.push(cells.slice(i, i + n));
  } else {
    // (a paragraph's index entries and citations go with its first cell)
    rows = whole.map((ps) => {
      const cells: Cut[] = [];
      for (const p of ps) {
        const [head, ...rest] = cutRuns(parts[p], ch, MAX_COLUMNS - Math.max(0, cells.length - 1));
        const at = cells[cells.length - 1];
        if (at) { at.runs.push(breaks[p - 1]); for (const r of head) at.runs.push(r); at.more.push(line(p)); } else cells.push({ runs: head, ps: paras[p], more: [] });
        for (const runs of rest) cells.push({ runs, ps: { ...paras[ps[0]], xe: undefined, ta: undefined }, more: [] });
      }
      for (const c of cells) if (c.more.length) c.runs = cut(c.runs);
      return cells;
    });
  }
  const n = rows.reduce((most, r) => Math.max(most, r.length), Math.max(1, Math.min(MAX_COLUMNS, Math.floor(opts.cols ?? 0) || 0)));
  const width = Math.max(18 * n, opts.width);
  const Normal = styleOf(t, {});
  const w = Math.floor((width / n) * 100) / 100;
  // each paragraph's number as it shows, for a cell to go on showing it
  const shownAt = listInfo(paras.slice(0, last + 1)).map((x) => x.n ?? 0), numbers = whole.map(([p]) => shownAt[p]);
  const table: TableData = {
    cols: Array(n).fill(w),
    rows: rows.map((row, r) => Array.from({ length: n }, (_, c): TableCell => {
      const x = row[c];
      if (!x) return { runs: [] };
      const cell: TableCell = { runs: x.runs };
      // (left is said too where Normal isn't, so the text is still left when it is made text again)
      if ((x.ps.align ?? 'left') !== 'left' || Normal.align !== 'left') cell.align = x.ps.align ?? 'left';
      // (its paragraph's index entries and citations stay with its text: an index lists a cell's on the table's page)
      const own = cleanPara({ ...cellSettings(x.ps, Normal, ch === '\n' ? numbers[r * n + c] : c === 0 ? numbers[r] : undefined), ...withMarks({}, x.ps) });
      // (its other lines look as its first, with index entries of their own)
      const more = x.more.map((l) => cleanPara({ ...own, ...l, cont: own.list ? true : undefined, startAt: undefined, restart: undefined }));
      if (Object.keys(own).length || more.length) cell.paras = [own, ...more];
      return cell;
    })),
    head: 0,
    lines: opts.lines ?? 'grid',
    align: Array(n).fill('left'),
  };
  if (opts.style) { table.style = opts.style; table.head = 1; }
  if (!table.rows.length) table.rows.push(Array.from({ length: n }, () => ({ runs: [] })));
  const id = nextObjectId(t);
  const start = paraRange(text, first).start, end = paraRange(text, last).end;
  const from = rt.sliceRuns(t.runs, start, Math.max(start + 1, end)), first0 = rt.styleOf(from[0] ?? { text: '' });
  // (put in or taken out with changes tracked only when all of its text is: the first word's own change is in its cell, and Reject All would take the rest of the text with it)
  const style = from.every((r) => r.rev === first0.rev) ? first0 : { ...first0, rev: undefined };
  const atEnd = end >= text.length;
  // (the comments on any of its text go on the table, as a comment on part of a cell does when a file is read: docx-read.ts cmtOnObject)
  // (one only on the last paragraph's end mark too, unless it goes on into the text after it)
  const idsIn = (a: number, b: number) => rt.sliceRuns(t.runs, a, b).flatMap((r) => cmtIds(r.cmt));
  const beyond = new Set(atEnd ? [] : idsIn(end + 1, end + 2));
  const moved = new Set([...idsIn(start, end), ...(atEnd ? [] : idsIn(end, end + 1)).filter((c) => !beyond.has(c))]);
  const cmt = cmtString(moved);
  const mark = atEnd ? [] : rt.sliceRuns(t.runs, end, end + 1).map((r) => (r.cmt ? { ...r, cmt: cmtString(cmtIds(r.cmt).filter((c) => !moved.has(c) || beyond.has(c))) || undefined } : r));
  const runs = rt.normalizeRuns([
    ...rt.sliceRuns(t.runs, 0, start),
    { ...objectRun(id, cleanStyle(style)), ...(cmt ? { cmt } : {}) },
    ...(atEnd ? [{ ...cleanStyle(style), cmt: undefined, text: '\n' }] : []),
    ...mark,
    ...rt.sliceRuns(t.runs, atEnd ? end : end + 1, text.length),
  ]);
  // a table's paragraph has no spacing or indent of its own (as in Word)
  // (the bookmarks of the paragraphs it replaces go with it: links to them still find the table)
  const marks = [...new Set(paras.slice(first, last + 1).flatMap((p) => p.marks ?? []))];
  // (its index entries and citations, its lines and shading went into the cells with its text; a page break before the
  // first paragraph stays, as a section or column break there does: the table starts the page)
  const tp = cleanPara({ ...paras[first], ...(marks.length ? { marks } : {}), xe: undefined, ta: undefined, spaceBefore: 0, spaceAfter: 0, firstLine: 0, indent: undefined, list: undefined, level: undefined, style: undefined, align: undefined, line: undefined, linePt: undefined, lineRule: undefined, indentRight: undefined, tabs: undefined, border: undefined, shade: undefined });
  const N = paraFromStyle(styleOf(t, {}), {});
  const out = [...paras.slice(0, first), tp, ...(atEnd ? [N] : []), ...paras.slice(last + 1)];
  // a section break inside the text taken in moves to the paragraph after the table, so the text
  // after it keeps that section's page setup, and its own headers and footers when it has none
  // (at the end of the document it goes on the empty paragraph under the table as a Continuous break: the
  // section is kept, with no page of its own there unless its paper is another size)
  const inside = paras.slice(first + 1, last + 1).map((p) => p.section).filter((x) => !!x);
  if (inside.length) {
    const at = first + 1;
    // (what those sections had from the breaks before them goes with it too: the page setup the
    // last of them had, and the headers and footers it showed with its own Different First Page;
    // not an earlier break's page numbers starting again, which a section has only of its own: the
    // last break's own, kept with it, says whether they start again or carry on)
    const secs = sectionsOf(t);
    const was = secs.find((x) => x.first <= last && last < x.end) ?? secs[secs.length - 1];
    const ownHf = [...inside].reverse().find((x) => x.hf)?.hf;
    const next = out[at]?.section;
    if (!next) {
      const br = inside[inside.length - 1];
      out[at] = { ...(out[at] ?? N), section: { ...br, ...(atEnd ? { kind: 'continuous' as const } : {}), page: was.page, ...(!br.hf && ownHf ? { hf: linkedHf(ownHf, br.titlePg, br.firstNumber), titlePg: undefined, firstNumber: undefined } : {}) } };
    } else out[at] = { ...out[at], section: { ...next, page: next.page ?? was.page, ...(!next.hf && ownHf ? { hf: linkedHf(ownHf, next.titlePg, next.firstNumber), titlePg: undefined, firstNumber: undefined } : {}) } };
    // (sections linked on through it showed the header and footer that went into the table: each shows
    // what it did, still linked where its own Different First Page can say so, else with that header
    // and footer as its own, which the ones after it link to)
    if (ownHf && !next?.hf) {
      let owner = out[at].section!.hf!;
      for (const s of secs) {
        if (s.first <= last + 1) continue;
        if (!s.linked) break;
        const p = s.first - last + first;
        const { titlePg: own, firstNumber: num, ...br } = out[p].section!;
        const as = asLinked(owner, s.hf, own, num);
        if (!as) { out[p] = { ...out[p], section: { ...br, hf: s.hf } }; owner = s.hf; }
        else out[p] = { ...out[p], section: { ...br, ...as } };
      }
    }
  }
  return { t: { ...t, runs, paras: out, objects: { ...t.objects, [id]: { kind: 'table', table } } }, id };
}

const cleanStyle = (s: rt.RunStyle): rt.RunStyle => {
  const { obj: _, ...rest } = s as rt.RunStyle & { obj?: number };
  return rest;
};

/** A paragraph's index entries and marked citations (References ▸ Mark Entry, Mark Citation), which go with its text. */
type Marks = Pick<ParaStyle, 'xe' | 'ta'>;

/** `b`'s marks added to `a`'s; one that says the same as one there is not put in again, as the index lists them once. */
function withMarks(a: Marks, b: Marks | undefined): Marks {
  if (!b?.xe?.length && !b?.ta?.length) return a;
  return { ...(a.xe || b.xe?.length ? { xe: onceEach(a.xe, b.xe) } : {}), ...(a.ta || b.ta?.length ? { ta: onceEach(a.ta, b.ta) } : {}) };
}

/**
 * What a paragraph made a cell's text keeps of its settings (its style, list, indents, spacing,
 * tabs, borders…): what it has as Normal does stays the cell's own, tight (a table's text has no
 * space round it, as Word's table styles have it). Not what belongs to its place: breaks and
 * bookmarks. `n` is the number a numbered one shows, undefined for a cell that isn't its first (it had no bullet or number).
 */
function cellSettings(p: ParaStyle, Normal: NamedStyle, n: number | undefined): ParaStyle {
  const { align: _al, pageBreak: _pb, colBreak: _cb, section: _s, marks: _m, soft: _so, clear: _c, frame: _f, cc: _cc, xe: _xe, ta: _ta, ...own } = p;
  let q: ParaStyle = own;
  if (q.list) {
    q.wpx = undefined;
    if (n === undefined) q = { ...q, list: undefined, indent: undefined, firstLine: undefined };
    // (a cell counts its own list: it starts at the number the paragraph showed)
    else if (q.list === 'number' && !q.cont && n !== listInfo([q])[0].n) q = { ...q, startAt: n, restart: true };
  }
  if (!q.style) {
    for (const k of PARA_KEYS) if (k !== 'align' && k !== 'rtl' && q[k] === Normal[k]) q = { ...q, [k]: undefined };
    if (JSON.stringify(q.border) === JSON.stringify(Normal.border)) q = { ...q, border: undefined };
    if (q.shade === Normal.shade) q = { ...q, shade: undefined };
  }
  return cleanPara(q);
}

/** A cell's paragraph as one in the text: its own settings, with Normal's (`N`) for those it has none of, or its style's. */
function textSettings(p: ParaStyle | undefined, N: ParaStyle): ParaStyle {
  const { pageBreak: _pb, colBreak: _cb, section: _s, xe: _xe, ta: _ta, ...own } = p ?? {};
  return cleanPara(own.style ? own : { ...N, ...own });
}

/** A piece of a table's text: its runs, and the settings of each paragraph in them. */
interface TextPiece { runs: TextRun[]; paras: ParaStyle[]; /** The tracked change of the end of paragraph before it: between the rows of a table put in or taken out inside a cell. */ rev?: string }

/**
 * Text of a table put in or taken out with changes tracked (`rev`): tracked as the table was, so Reject All takes it away or
 * keeps it with the rest. What was deleted in a table only put in is in neither the text before nor the one after; what
 * someone put in a table then taken out goes either way.
 */
function trackedAs(r: TextRun, rev: string): TextRun {
  const change = parseRev(rev), own = parseRev(r.rev);
  if (!change || !own) return { ...r, rev };
  // (what someone else had taken out before is theirs, as in a Word file: docx-write.ts trackedTable)
  // (in a table that was itself put in first, that goes with it: Reject All takes the text away with the table)
  if (change.kind === 'del' && own.kind === 'del') return change.over && !own.over ? { ...r, rev: revText({ ...own, over: change.over }) } : r;
  if (change.kind === 'ins') return own.kind === 'ins' ? r : r.text.includes('\n') ? { ...r, rev } : { ...r, text: '' };
  const over = { author: own.author, date: own.date };
  return { ...r, rev: change.over ? rev : revText({ kind: 'del', author: change.author, date: change.date, over }) };
}

/**
 * A cell's paragraphs, with their settings. In a table put in with changes tracked (`put`), those whose mark was deleted are
 * one with the next, as they are once the deletion is accepted: what was deleted in it is in neither the text before nor the one after (trackedAs).
 */
function paragraphsLeft(cell: TableCell, put: boolean, isTable: (para: TextRun[]) => boolean): { runs: TextRun[]; ps: ParaStyle | undefined; marks: Marks }[] {
  const out: { runs: TextRun[]; ps: ParaStyle | undefined; marks: Marks }[] = [], breaks = put ? paragraphMarks(cell.runs) : [];
  const gone = (r: TextRun | undefined): boolean => parseRev(r?.rev)?.kind === 'del';
  let joins = false, kept = false;
  // (what a joined paragraph's parts have of these, put together once at the end: there can be thousands)
  let parts: { xe: NonNullable<ParaStyle['xe']>; ta: NonNullable<ParaStyle['ta']>; names: string[] } | null = null;
  const settle = () => {
    const last = out[out.length - 1];
    if (!parts || !last) return;
    last.marks = withMarks({}, parts);
    if (parts.names.length) last.ps = { ...last.ps, marks: parts.names };
    parts = null;
  };
  splitParagraphs(cell.runs).forEach((runs, k) => {
    const ps = cell.paras?.[k], marks = withMarks({}, ps), last = out[out.length - 1];
    if (joins && last && !isTable(runs) && !isTable(last.runs)) {
      // (what is left of one of them alone keeps its settings; the first's place, a line's start or a paragraph's, is that of both, and their bookmarks are)
      const soft = last.ps?.soft, { marks: _m, soft: _s, ...own } = (kept && runs.every(gone) ? last.ps : ps) ?? {};
      parts ??= { xe: [...(last.marks.xe ?? [])], ta: [...(last.marks.ta ?? [])], names: [...(last.ps?.marks ?? [])] };
      pushAll(parts.xe, marks.xe ?? []);
      pushAll(parts.ta, marks.ta ?? []);
      pushAll(parts.names, ps?.marks ?? []);
      for (const r of runs) last.runs.push(r);
      last.ps = { ...own, ...(soft ? { soft } : {}) };
      kept ||= !runs.every(gone);
    } else if (joins && last && !kept && isTable(runs)) {
      // (nothing is left of the paragraph before a table: no empty line, and what it marked is the table's)
      settle();
      const names = [...(last.ps?.marks ?? []), ...(ps?.marks ?? [])];
      out[out.length - 1] = { runs: [...runs], ps: names.length ? { ...ps, marks: names } : ps, marks: withMarks(last.marks, marks) };
      kept = !runs.every(gone);
    } else {
      settle();
      out.push({ runs: [...runs], ps, marks });
      kept = !runs.every(gone);
    }
    joins = gone(breaks[k]);
  });
  settle();
  return out;
}

/** A cell's text as paragraphs of runs (a table in it as its own text, each row a paragraph), each with the settings and marks its paragraph had. */
function cellParas(t: DocText, cell: TableCell, sep: Separator, N: ParaStyle, column?: Justify, put = false): (TextPiece & { marks: Marks })[] {
  const out: (TextPiece & { marks: Marks })[] = [];
  const tableIn = (para: TextRun[]) => { const o = para.length === 1 && para[0].obj !== undefined ? t.objects[para[0].obj] : undefined; return o?.kind === 'table' ? o : undefined; };
  for (const { runs: para, ps: own0, marks: own } of paragraphsLeft(cell, put, (para) => !!tableIn(para))) {
    const inner = tableIn(para);
    if (inner) {
      const rev = para[0].rev;
      // (one deleted in a table only put in is in neither the text before nor the one after: trackedAs)
      if (put && parseRev(rev)?.kind === 'del' && !own.xe && !own.ta) continue;
      if (put && parseRev(rev)?.kind === 'del') { out.push({ runs: [], paras: [N], marks: own }); continue; }
      const lines = tableParas(t, inner.table, sep, N, put || parseRev(rev)?.kind === 'ins'), names = own0?.marks ?? [];
      // (the bookmarks of its paragraph go on its first line)
      if (names.length && lines.length) lines[0] = { ...lines[0], paras: lines[0].paras.map((p, i) => (i ? p : { ...p, marks: [...new Set([...names, ...(p.marks ?? [])])] })) };
      lines.forEach((l, i) => out.push({ runs: rev ? l.runs.map((r) => trackedAs(r, rev)) : l.runs, paras: l.paras, marks: i === 0 ? withMarks(own, l.marks) : l.marks ?? {}, ...(rev && i ? { rev } : l.rev ? { rev: l.rev } : {}) }));
      if (!lines.length && (own.xe || own.ta || names.length)) out.push({ runs: [], paras: [names.length ? { ...N, marks: names } : N], marks: own });
    } else {
      // (a cell's alignment, or its column's, is its paragraphs', where they have none of their own)
      const ps = textSettings(own0, N), align = cell.align ?? column;
      out.push({ runs: para, paras: [align && !own0?.align ? cleanPara({ ...ps, align: align === 'left' ? undefined : align }) : ps], marks: own });
    }
  }
  return out.length ? out : [{ runs: [], paras: [N], marks: {} }];
}

/** A table's text, each row a paragraph (or, with 'para', each cell's paragraphs), cells joined by the separator. */
function tableParas(t: DocText, tab: TableData, sep: Separator, N: ParaStyle, /** Whether the table is one put in with changes tracked. */ put = false): (TextPiece & { marks?: Marks })[] {
  const ch = sepChar(sep);
  const out: (TextPiece & { marks?: Marks })[] = [];
  tab.rows.forEach((row, r) => {
    const line: TextRun[] = [];
    // (the row's first paragraph has the first cell's settings)
    const lineParas: ParaStyle[] = [];
    // (a row's text is one paragraph: the marks of all its cells' paragraphs go on it, on the same page, as the index lists them)
    let marks: Marks = {};
    let first = true;
    for (let c = 0; c < tab.cols.length; c++) {
      const o = coveringCell(tab, r, c);
      if (o.c !== c) continue;
      // a cell merged down from above stays empty, so the columns still line up
      const cell = o.r === r ? row[c] ?? { runs: [] } : { runs: [] };
      const ps = cellParas(t, cell, sep, N, tab.align?.[c], put);
      if (ch === '\n') {
        if (o.r !== r) continue;
        pushAll(out, ps);
        continue;
      }
      // (a separator added between cells: the look of the text before it, not its marks)
      const lead = first;
      if (!first) line.push({ ...(line.length ? rt.lookOnly(rt.styleOf(line[line.length - 1])) : {}), text: ch });
      first = false;
      ps.forEach((p, i) => {
        if (i > 0) line.push({ text: '\n', ...(p.rev ? { rev: p.rev } : {}) });
        pushAll(line, p.runs);
        // (a cell after the first goes on in the paragraph of the one before: its first paragraph's bookmarks go there)
        const [head, ...more] = p.paras;
        const last = lineParas[lineParas.length - 1];
        // (a line after a line break goes on in the row's paragraph, so it looks as that does: its list, alignment, indents; one of the first cell has its own look, as that paragraph is that cell's)
        if (i > 0 && last && head?.soft && !lead) {
          lineParas.push(cleanPara({ ...last, soft: true, cont: last.list ? true : undefined, startAt: undefined, restart: undefined, marks: head.marks }));
          pushAll(lineParas, more);
        } else if (i > 0 || !last) pushAll(lineParas, p.paras);
        else {
          if (head?.marks) lineParas[lineParas.length - 1] = { ...last, marks: [...new Set([...(last.marks ?? []), ...head.marks])] };
          pushAll(lineParas, more);
        }
        marks = withMarks(marks, p.marks);
      });
    }
    if (ch !== '\n') out.push({ runs: line, paras: lineParas, marks });
  });
  return out;
}

/** A table as text (Word's Convert to Text): its rows become paragraphs where it was. */
export function tableToText(t: DocText, id: number, sep: Separator): { t: DocText; start: number; end: number } | null {
  const o = t.objects[id];
  const at = objectOffsets(t.runs).get(id);
  if (o?.kind !== 'table' || at === undefined) return null;
  const text = rt.plainText(t.runs);
  const paras = allParas(t);
  const p = paraCount(text.slice(0, at)) - 1;
  const N = paraFromStyle(styleOf(t, {}), {});
  const rev = rt.sliceRuns(t.runs, at, at + 1)[0]?.rev;
  const lines = tableParas(t, o.table, sep, N, parseRev(rev)?.kind === 'ins');
  let runs: TextRun[] = [];
  const ps: ParaStyle[] = [];
  lines.forEach((l, i) => {
    if (i > 0) runs.push({ text: '\n', ...(l.rev ? { rev: l.rev } : {}) });
    const clean = l.runs.map((r) => ({ ...r, text: r.text }));
    pushAll(runs, clean);
    // a paragraph break inside a cell's text makes more paragraphs
    const n = paraCount(rt.plainText(clean));
    // (a cell's index entries and citations go with its text, on the first paragraph it makes)
    for (let k = 0; k < n; k++) ps.push({ ...(l.paras[k] ?? N), ...(k === 0 ? withMarks({}, l.marks) : {}) });
  });
  // (before its comments: what was taken out of a table only put in is gone, and can hold none)
  if (rev) runs = runs.map((r) => trackedAs(r, rev)).filter((r) => r.text);
  // (a comment on the table that is on none of its text, as one read from a file is, goes on all of it)
  const onText = new Set(runs.flatMap((r) => cmtIds(r.cmt)));
  const cmts = cmtIds(rt.sliceRuns(t.runs, at, at + 1)[0]?.cmt).filter((c) => !onText.has(c));
  // (runs with the same comments of their own get one list between them: it is long where the table has thousands)
  const together = new Map<string | undefined, string | undefined>();
  if (cmts.length) runs.forEach((r, i) => {
    if (!together.has(r.cmt)) together.set(r.cmt, cmtString([...cmtIds(r.cmt), ...cmts]));
    runs[i] = { ...r, cmt: together.get(r.cmt) };
  });
  // what belongs to the place, not the table (a section or page starting there, bookmarks) stays with its first line
  const own = paras[p] ?? {};
  const marks = [...new Set([...(own.marks ?? []), ...(ps[0]?.marks ?? [])])];
  // (and its own index entries and citations, with the first line's)
  if (ps.length) ps[0] = cleanPara({ ...ps[0], ...withMarks(withMarks({}, own), ps[0]), pageBreak: own.pageBreak, colBreak: own.colBreak, section: own.section, marks });
  // (a numbered paragraph that counts on to the number its cell started at needs no start of its own)
  const count = new ListCounter();
  for (const q of paras.slice(0, p)) count.step(q);
  ps.forEach((q, i) => {
    if (q.list === 'number' && q.restart && q.startAt !== undefined) {
      const on = { ...q, startAt: undefined, restart: undefined };
      if (count.clone().step(on).n === q.startAt) ps[i] = cleanPara(on);
    }
    count.step(ps[i]);
  });
  let before = rt.sliceRuns(t.runs, 0, at), after = rt.sliceRuns(t.runs, at + 1, text.length);
  let more = 0;
  // (with no text to go on, as an empty table's of one cell: on the paragraph break the table's place ends with, or at the end the one before it)
  if (cmts.length && !runs.length) {
    const on = (r: TextRun): TextRun => ({ ...r, cmt: cmtString(new Set([...cmtIds(r.cmt), ...cmts])) });
    if (text[at + 1] === '\n') after = [...rt.sliceRuns(after, 0, 1).map(on), ...rt.sliceRuns(after, 1, text.length)];
    // (nor one before it: the table was all there is, and an empty paragraph after it holds the comment)
    else if (!before.length && !after.length) { after = [on({ text: '\n' })]; more = 1; }
    else if (text[at - 1] === '\n') before = [...rt.sliceRuns(before, 0, at - 1), ...rt.sliceRuns(before, at - 1, at).map(on)];
  }
  const body = rt.normalizeRuns([...before, ...runs, ...after]);
  const objects: Record<number, DocObject> = { ...t.objects };
  delete objects[id];
  const length = rt.plainText(runs).length;
  return { t: { ...t, runs: body, paras: [...paras.slice(0, p), ...ps, ...paras.slice(p + 1), ...(more ? [{}] : [])], objects }, start: at, end: at + length };
}

/**
 * Split a table in the text above row `r` (Word's Split Table): the rows from `r` on become a
 * table of their own after it, with an empty paragraph between. A cell merged down across the
 * split is split there. Null for a first row, or a table that isn't in the text.
 */
export function splitTable(t: DocText, id: number, r: number): { t: DocText; id: number } | null {
  const o = t.objects[id];
  const at = objectOffsets(t.runs).get(id);
  if (o?.kind !== 'table' || at === undefined || r <= 0 || r >= o.table.rows.length) return null;
  const tab = o.table;
  const top = tab.rows.slice(0, r).map((row) => [...row]);
  const bottom = tab.rows.slice(r).map((row) => [...row]);
  for (let c = 0; c < tab.cols.length; c++) {
    const own = coveringCell(tab, r, c);
    if (own.c !== c) continue;
    const down = rowSpanOf(tab, own.r, own.c);
    if (own.r >= r || own.r + down <= r) continue;
    // the merged cell ends at the split; under it, an empty cell merged over the rest
    const cell = { ...top[own.r][c] };
    if (r - own.r > 1) cell.rowSpan = r - own.r; else delete cell.rowSpan;
    top[own.r][c] = cell;
    const rest = own.r + down - r;
    const under: TableCell = { runs: [] };
    const span = spanOf(tab, own.r, own.c);
    if (span > 1) under.span = span;
    if (rest > 1) under.rowSpan = rest;
    if (cell.fill) under.fill = cell.fill;
    if (cell.borders) under.borders = cell.borders;
    bottom[0][c] = under;
  }
  const head = Math.min(tab.head, r);
  const a: TableData = { ...tab, rows: top, head, ...rowHeights(tab, (h) => h.splice(r)) };
  // (the new table sits in its line under the first, even when the first floats)
  const b: TableData = { ...tab, rows: bottom, head: 0, title: undefined, notes: undefined, float: undefined, ...rowHeights(tab, (h) => h.splice(0, r)) };
  const nid = nextObjectId(t);
  const style = rt.styleOf(rt.sliceRuns(t.runs, at, at + 1)[0] ?? { text: '' });
  const text = rt.plainText(t.runs);
  const paras = allParas(t);
  const p = paraCount(text.slice(0, at)) - 1;
  const nl = { ...cleanStyle(style), text: '\n' };
  // (a comment on the table's text is in its cells: each half keeps those of its own cells, and one in no cell is on both)
  const inCells = (rows: TableCell[][]): Set<number> => new Set(rows.flatMap((row) => row.flatMap((c) => c.runs.flatMap((x) => cmtIds(x.cmt)))));
  const inTop = inCells(top), inBottom = inCells(bottom), ids = cmtIds(style.cmt);
  const forTop = cmtString(ids.filter((c) => inTop.has(c) || !inBottom.has(c))), forBottom = cmtString(ids.filter((c) => inBottom.has(c) || !inTop.has(c)));
  const between = { ...nl, cmt: cmtString(ids.filter((c) => inTop.has(c) === inBottom.has(c))) };
  const first = rt.sliceRuns(t.runs, at, at + 1).map((x) => ({ ...x, cmt: forTop }));
  const runs = rt.normalizeRuns([...rt.sliceRuns(t.runs, 0, at), ...first, between, between, { ...objectRun(nid, cleanStyle(style)), cmt: forBottom }, ...rt.sliceRuns(t.runs, at + 1, text.length)]);
  const N = paraFromStyle(styleOf(t, {}), {});
  // the new table's paragraph as the first's, but not what belongs to that place (a page or
  // section starting there, its bookmarks and index entries)
  const { pageBreak: _pb, colBreak: _cb, section: _s, marks: _m, xe: _x, ta: _ta, ...under } = paras[p] ?? {};
  return {
    t: { ...t, runs, paras: [...paras.slice(0, p + 1), N, under, ...paras.slice(p + 1)], objects: { ...t.objects, [id]: { ...o, table: a }, [nid]: { kind: 'table', table: b } } },
    id: nid,
  };
}

/** Can a block of cells be merged into one: more than one cell, and no merged cell reaching out of it. */
export function canMergeBlock(t: TableData, b: CellBlock): boolean {
  if (b.r0 === b.r1 && b.c0 === b.c1) return false;
  for (let r = b.r0; r <= b.r1; r++) {
    for (let c = b.c0; c <= b.c1; c++) {
      const o = coveringCell(t, r, c);
      if (o.r < b.r0 || o.c < b.c0) return false;
      if (o.r === r && o.c === c && (r + rowSpanOf(t, r, c) - 1 > b.r1 || c + spanOf(t, r, c) - 1 > b.c1)) return false;
    }
  }
  return coveringCell(t, b.r0, b.c0).r === b.r0 && coveringCell(t, b.r0, b.c0).c === b.c0 && !isCovered(t, b.r0, b.c0);
}

/** Merge a block of cells into its top left one, the others' text after its own as paragraphs (Word's Merge Cells). */
export function mergeBlock(t: TableData, b: CellBlock): TableData {
  if (!canMergeBlock(t, b)) return t;
  const runs: TextRun[] = [];
  const paras: ParaStyle[] = [];
  let any = false;
  // (the bookmarks, index entries and citations of a cell with no text, for the next paragraph with some, or the last)
  // (gathered, and made one list of each once: thousands of cells can have some)
  let left: ParaStyle[] = [];
  const withLeft = (p: ParaStyle): ParaStyle => {
    if (!left.length) return p;
    const all = [...left, p], marks = new Set(all.flatMap((q) => q.marks ?? []));
    return { ...p, ...withMarks({}, { xe: all.flatMap((q) => q.xe ?? []), ta: all.flatMap((q) => q.ta ?? []) }), ...(marks.size ? { marks: [...marks] } : {}) };
  };
  for (let r = b.r0; r <= b.r1; r++) {
    for (let c = b.c0; c <= b.c1; c++) {
      if (isCovered(t, r, c)) continue;
      const cell = t.rows[r][c];
      // (empty cells add nothing, the top left one too: no empty paragraph above the text)
      if (!cell.runs.some((x) => x.text)) {
        for (const p of cell.paras ?? []) if (p && (p.xe?.length || p.ta?.length || p.marks?.length)) left.push(p);
        continue;
      }
      if (any) runs.push({ ...(runs.length ? rt.lookOnly(rt.styleOf(runs[runs.length - 1])) : {}), text: '\n' });
      any = true;
      pushAll(runs, cell.runs);
      const n = paraCount(rt.plainText(cell.runs));
      for (let i = 0; i < n; i++) paras.push(cell.paras?.[i] ?? {});
      paras[paras.length - n] = withLeft(paras[paras.length - n]);
      left = [];
    }
  }
  if (left.length) paras[Math.max(0, paras.length - 1)] = withLeft(paras[paras.length - 1] ?? {});
  const first = t.rows[b.r0][b.c0];
  const merged: TableCell = { ...first, runs: rt.normalizeRuns(runs).filter((x) => x.text) };
  if (paras.some((p) => Object.keys(p).length)) merged.paras = paras; else delete merged.paras;
  if (b.c1 > b.c0) merged.span = b.c1 - b.c0 + 1; else delete merged.span;
  if (b.r1 > b.r0) merged.rowSpan = b.r1 - b.r0 + 1; else delete merged.rowSpan;
  return {
    ...t,
    rows: t.rows.map((row, r) => row.map((cell, c) => {
      if (r === b.r0 && c === b.c0) return merged;
      if (r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1) return { runs: [] };
      return cell;
    })),
  };
}

/** The block two cells make (dragged from one to the other), grown to take in any merged cell it cuts. */
export function blockOf(t: TableData, a: { r: number; c: number }, b: { r: number; c: number }): CellBlock {
  let r0 = Math.min(a.r, b.r), r1 = Math.max(a.r, b.r), c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c);
  for (let grew = true; grew;) {
    grew = false;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const o = coveringCell(t, r, c);
        const er = o.r + rowSpanOf(t, o.r, o.c) - 1, ec = o.c + spanOf(t, o.r, o.c) - 1;
        if (o.r < r0) { r0 = o.r; grew = true; }
        if (o.c < c0) { c0 = o.c; grew = true; }
        if (er > r1) { r1 = er; grew = true; }
        if (ec > c1) { c1 = ec; grew = true; }
      }
    }
  }
  return { r0, c0, r1, c1 };
}
