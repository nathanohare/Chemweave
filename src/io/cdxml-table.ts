// Tables in ChemDraw files. ChemDraw keeps a table as a grid of pages, one per cell, stored row
// by row; each page holds whatever is in the cell (text, or even a structure) and its four
// borders, each with its own line width (0 for none), as ChemDraw 25 saves them (see the CDX
// documentation's Table and Border objects). Because every cell has its own borders, the ACS
// style (rules only above and below the headings and under the last row) shows in ChemDraw
// as drawn here.
//
// ChemDraw has no heading rows, column alignment or joined cells, so those go in a tag on the
// table, and its title and footnotes are captions grouped with it, each tagged with its part.

import type { Justify, TableCell, TableData, TextRun } from '../model';
import { lastStart } from '../text/paragraphs';
import { coveringCell, rowSpanOf } from '../table';
import { chemDrawSafeText } from '../richtext';
import { runMarks, textPrint, withMarks } from './cdxml-more';
import { placesOf } from './far-places';
import { kids } from './xml';
import { safeColor } from '../render/css-string';

export const TABLE_TAG = 'Chem Illustrator table';
export const TABLE_PART_TAG = 'Chem Illustrator table part';

/** What the tag on a table keeps. */
export interface TableTag {
  v: 1;
  head: number;
  lines: TableData['lines'];
  align?: Justify[];
  size?: number;
  /** Joined cells: row, column and how many columns. */
  spans?: [number, number, number][];
  /** Cells with their own alignment: row, column and alignment. */
  cellAlign?: [number, number, string][];
  /** Room kept for structures in cells: row, column, width and height. */
  figs?: [number, number, number, number][];
  /** Cells joined down: row, column and how many rows. */
  rowSpans?: [number, number, number][];
  /** Cells shaded: row, column and colour. */
  fills?: [number, number, string][];
  /** Cells with no fill where the table style gives one: row and column. */
  noFills?: [number, number][];
  /** The table style (PowerPoint's, used on drawings too) and which parts it picks out. */
  style?: string;
  /** The style's color, when not Office's own (TableData.styleColor). */
  styleColor?: string;
  look?: TableData['look'];
  /** The width of its lines, when not the drawing's (TableData.lineW). */
  lineW?: number;
  /** The table's own line color (Shape.color), over its style's. */
  color?: string;
  /** Its alt text (Shape.alt). */
  alt?: string;
  /**
   * The highlights and languages of its text (runMarks): each cell (row, column) or the title or
   * notes, the print of its text, used only while the text is still the same, and its marks.
   */
  marks?: ['title' | 'notes' | [number, number], string, unknown[]][];
}

export interface Borders { left: number; top: number; bottom: number; right: number }

/** Are the cells at `r - 1` and `r` in column `c` one joined cell? */
function sameCell(t: TableData, above: number, below: number, c: number): boolean {
  const a = coveringCell(t, above, c), b = coveringCell(t, below, c);
  return a.r === b.r && a.c === b.c;
}

/** The width of each border of each cell (0 for none) for a table's lines. */
export function tableBorders(t: TableData, lw: number): Borders[][] {
  const n = t.rows.length, m = t.cols.length;
  const out: Borders[][] = t.rows.map(() => Array.from({ length: m }, () => ({ left: 0, top: 0, bottom: 0, right: 0 })));
  if (t.lines === 'none' || !n || !m) return out;
  // which column shows at each place (a joined cell covers the ones to its right)
  const owner = (r: number, c: number) => {
    let k = 0;
    for (;;) {
      const s = Math.max(1, Math.min(Math.floor(t.rows[r][k]?.span ?? 1), m - k));
      if (c < k + s) return k;
      k += s;
    }
  };
  if (t.lines === 'grid') {
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < m; c++) {
        const b = out[r][c];
        // no line runs through a joined cell, across or down (a cell merged into the rows under it)
        const me = coveringCell(t, r, c), other = (rr: number, cc: number) => { const o = coveringCell(t, rr, cc); return o.r !== me.r || o.c !== me.c; };
        b.top = r === 0 || other(r - 1, c) ? lw : 0;
        b.bottom = r === n - 1 || other(r + 1, c) ? lw : 0;
        b.left = c === 0 || other(r, c - 1) ? lw : 0;
        b.right = c === m - 1 || other(r, c + 1) ? lw : 0;
      }
    }
    return out;
  }
  const head = Math.max(0, Math.min(t.head, n));
  for (let c = 0; c < m; c++) {
    out[0][c].top = lw;
    // (no rule runs through a cell merged down across the line under the headings)
    if (head > 0 && head < n && !sameCell(t, head - 1, head, c)) out[head - 1][c].bottom = lw;
    out[n - 1][c].bottom = lw;
  }
  // a heading joined over several columns has a rule under it (ChemDraw's runs the cells' full width)
  for (let r = 0; r < head - 1; r++) {
    for (let c = 0; c < m; c++) {
      const s = Math.max(1, Math.floor(t.rows[r][c]?.span ?? 1));
      if (s < 2 || owner(r, c) !== c) continue;
      // under the cell's last row (a heading joined down covers several), unless that is the rule under the headings
      const last = r + rowSpanOf(t, r, c) - 1;
      if (last + 1 >= head) continue;
      for (let k = c; k < Math.min(m, c + s); k++) out[last][k].bottom = lw;
    }
  }
  return out;
}

/**
 * The borders to save a table with: the cells' own as read (`edges`), while the table still has
 * their rows and columns and its lines are the kind they make; else its lines at its width.
 */
export function savedBorders(t: TableData, lw: number): Borders[][] {
  const e = t.edges;
  if (e && t.edgesKey === tableShapeKey(t) && e.length === t.rows.length && e.every((row) => Array.isArray(row) && row.length === t.cols.length)) {
    // (each side a width of 0 or more, whatever a pasted table holds)
    const w = (v: unknown) => Math.max(0, Number(v) || 0);
    return e.map((row) => row.map((b) => ({ left: w(b?.left), top: w(b?.top), bottom: w(b?.bottom), right: w(b?.right) })));
  }
  return tableBorders(t, t.lineW ?? lw);
}

/**
 * What a table's cells' own borders depend on: its rows and columns, joined cells, lines, heading
 * rows and style. Cells joined or split, lines or a style picked here: the borders as read no longer fit.
 */
export function tableShapeKey(t: TableData): string {
  return JSON.stringify([t.rows.length, t.cols.length, t.lines, t.head, t.style ?? null, t.rows.map((row) => row.map((c) => [c.span ?? 1, c.rowSpan ?? 1]))]);
}

/**
 * A table's borders with each line two cells share given to both, at the heavier of the two (as
 * PowerPoint and this program write them), to compare two sets of borders by the lines they draw.
 */
export function sharedBorders(b: Borders[][]): Borders[][] {
  const out = b.map((row) => row.map((x) => ({ ...x })));
  for (let r = 0; r < out.length; r++) for (let c = 0; c < out[r].length; c++) {
    const x = out[r][c], right = out[r][c + 1], below = out[r + 1]?.[c];
    if (right) { const w = Math.max(x.right, right.left); x.right = right.left = w; }
    if (below) { const w = Math.max(x.bottom, below.top); x.bottom = below.top = w; }
  }
  return out;
}

/** The width most of a table's cell borders have (to a thousandth of a point), or undefined when it has none. */
export function commonBorderWidth(b: Borders[][]): number | undefined {
  const count = new Map<number, number>();
  for (const row of b) for (const x of row) for (const w of [x.left, x.top, x.bottom, x.right]) if (w > 0) { const k = Math.round(w * 1000) / 1000; count.set(k, (count.get(k) ?? 0) + 1); }
  return [...count].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0]?.[0];
}

/**
 * The lines of a table from its cells' borders: none, every cell boxed, or the ACS style with
 * the heading rows ending at the first rule inside the table.
 */
export function linesFromBorders(b: Borders[][]): { lines: TableData['lines']; head: number } {
  const n = b.length, m = b[0]?.length ?? 0;
  let any = false, inner = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < m; c++) {
    const x = b[r][c];
    if (x.left || x.top || x.bottom || x.right) any = true;
    if ((c > 0 && x.left) || (c < m - 1 && x.right)) inner++;
  }
  if (!any) return { lines: 'none', head: n > 1 ? 1 : 0 };
  if (inner >= Math.max(1, (n * (m - 1)) / 2)) return { lines: 'grid', head: n > 1 ? 1 : 0 };
  // one column has no lines inside it across, so it is boxed when each cell has its sides and a
  // rule runs between every two rows (review F539)
  if (m === 1 && b.every((row) => row[0].left && row[0].right) && b.every((row, r) => r === n - 1 || row[0].bottom || b[r + 1][0].top)) return { lines: 'grid', head: n > 1 ? 1 : 0 };
  // the first row most of whose cells have a rule under them (or over the next row); a heading
  // joined over most of the columns has a rule of its own under it, above the headings' end, so
  // from there on down while the rows below are ruled the same way, to the first rule under every
  // cell (review F102)
  const ruled = (r: number) => { let k = 0; for (let c = 0; c < m; c++) if (b[r][c].bottom || b[r + 1][c].top) k++; return k; };
  let r = 0;
  while (r < n - 1 && ruled(r) <= m / 2) r++;
  if (r >= n - 1) return { lines: 'acs', head: 0 };
  while (ruled(r) < m && r + 1 < n - 1 && ruled(r + 1) > m / 2) r++;
  return { lines: 'acs', head: r + 1 };
}

/** Is there a rule under every cell of row r (or over every cell of the row below)? */
function ruledUnder(b: Borders[][], r: number, skip?: Set<number>): boolean {
  const row = b[r], next = b[r + 1];
  return !!row && !!next && row.every((x, c) => skip?.has(c) || x.bottom || next[c]?.top);
}

/** The columns where a cell joined down runs through the line under row `r` (as the tag says), so no rule is there. */
function joinedAcross(tag: TableTag, r: number, cols: number): Set<number> {
  const out = new Set<number>();
  for (const [r0, c0, n] of Array.isArray(tag.rowSpans) ? tag.rowSpans : []) {
    if (typeof n !== 'number' || !(r0 <= r && r < r0 + n - 1)) continue;
    const across = (tag.spans ?? []).find(([a, b]) => a === r0 && b === c0)?.[2] ?? 1;
    for (let c = c0; c < Math.min(cols, c0 + Math.max(1, across)); c++) out.add(c);
  }
  return out;
}

/**
 * Put what a tag kept back into a table read from a file (where it still fits the table). `borders`,
 * the cells' borders as read, lets the tag's heading rows count wherever a rule runs under them.
 */
export function applyTableTag(t: TableData, tag: TableTag | null, fromBorders: { lines: TableData['lines']; head: number }, borders?: Borders[][]): TableData {
  const out: TableData = { ...t, lines: fromBorders.lines, head: fromBorders.head };
  if (!tag || tag.v !== 1) return out;
  // the tag's heading rows count when the borders still show them (ChemDraw may have changed the
  // lines): a rule across the table under the last of them (a heading joined across the whole
  // table has one of its own above it; review F102)
  const shown = tag.head === fromBorders.head || (fromBorders.head === 0 && tag.head >= t.rows.length) || (!!borders && tag.head > 0 && ruledUnder(borders, tag.head - 1, joinedAcross(tag, tag.head - 1, t.cols.length)));
  if (tag.lines === fromBorders.lines && (tag.lines !== 'acs' || shown)) out.head = Math.min(tag.head, t.rows.length);
  // (only alignments and colors: a tag is text anyone can write into a file; coordinators #808, from #742)
  const ALIGNS: unknown[] = ['left', 'center', 'right', 'justify'];
  if (Array.isArray(tag.align) && tag.align.length === t.cols.length && tag.align.every((a) => ALIGNS.includes(a))) out.align = tag.align;
  if (typeof tag.lineW === 'number' && tag.lineW > 0 && tag.lineW < 20) out.lineW = tag.lineW;
  if (typeof tag.size === 'number' && Number.isFinite(tag.size) && tag.size > 0) out.size = tag.size;
  const rows = out.rows.map((row) => [...row]);
  for (const [r, c, s] of tag.spans ?? []) {
    if (rows[r]?.[c] && typeof s === 'number' && Number.isInteger(s) && s > 1 && c + s <= t.cols.length) rows[r][c] = { ...rows[r][c], span: s };
  }
  for (const [r, c, a] of tag.cellAlign ?? []) {
    if (rows[r]?.[c] && (a === 'left' || a === 'center' || a === 'right' || a === 'justify')) rows[r][c] = { ...rows[r][c], align: a };
  }
  for (const [r, c, w, h] of tag.figs ?? []) {
    if (rows[r]?.[c] && w > 0 && h > 0) rows[r][c] = { ...rows[r][c], fig: { w, h } };
  }
  for (const [r, c, n] of Array.isArray(tag.rowSpans) ? tag.rowSpans : []) {
    if (rows[r]?.[c] && typeof n === 'number' && n > 1 && r + n <= t.rows.length) rows[r][c] = { ...rows[r][c], rowSpan: Math.round(n) };
  }
  for (const [r, c, f] of Array.isArray(tag.fills) ? tag.fills : []) {
    const fill = typeof f === 'string' ? safeColor(f) : null;
    if (rows[r]?.[c] && fill) rows[r][c] = { ...rows[r][c], fill };
  }
  for (const [r, c] of Array.isArray(tag.noFills) ? tag.noFills : []) {
    if (rows[r]?.[c]) rows[r][c] = { ...rows[r][c], noFill: true };
  }
  if (typeof tag.style === 'string' && tag.style) out.style = tag.style;
  if (tag.styleColor) out.styleColor = tag.styleColor;
  if (tag.look && typeof tag.look === 'object') {
    const look: NonNullable<TableData['look']> = {};
    for (const [k, v] of Object.entries(tag.look)) if (typeof v === 'boolean') (look as Record<string, boolean>)[k] = v;
    if (Object.keys(look).length) out.look = look;
  }
  out.rows = rows;
  return out;
}

const seen = (runs: readonly TextRun[]) => textPrint(runs.map((r) => r.text).join('').replace(/\r\n?/g, '\n'));

/** A table's highlights and languages, for its tag. */
export function tableMarks(t: TableData): TableTag['marks'] {
  const of = (key: NonNullable<TableTag['marks']>[number][0], shown: readonly TextRun[] | undefined): NonNullable<TableTag['marks']> => {
    // (of the text as it is saved, \u2103 as \u00b0C: runsForChemDraw)
    const runs = shown?.map((r) => ({ ...r, text: chemDrawSafeText(r.text) }));
    const m = runs ? runMarks(runs) : [];
    return m.length ? [[key, seen(runs!), m]] : [];
  };
  const all = [...of('title', t.title), ...of('notes', t.notes), ...t.rows.flatMap((row, r) => row.flatMap((cell, c) => of([r, c], cell.runs)))];
  return all.length ? all : undefined;
}

/** The table with its text's highlights and languages put back, on text that is still what they were on. */
export function withTableMarks(t: TableData, marks: TableTag['marks']): TableData {
  const out: TableData = { ...t, rows: t.rows.map((row) => [...row]) };
  for (const [key, print, list] of marks ?? []) {
    const put = (runs: TextRun[] | undefined) => (runs?.length && seen(runs) === print ? withMarks(runs, list) : runs);
    if (key === 'title') out.title = put(out.title);
    else if (key === 'notes') out.notes = put(out.notes);
    else { const [r, c] = key, cell = out.rows[r]?.[c]; if (cell) out.rows[r][c] = { ...cell, runs: put(cell.runs) ?? [] }; }
  }
  return out;
}

/** The most rows, columns or cells joined a tag may name (far more than any table has). */
const MAX_INDEX = 100_000;
/** A whole number from `lo` to MAX_INDEX, as a tag's row, column or span must be. */
const whole = (v: unknown, lo: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= MAX_INDEX;
/** A finite number above 0 and at most `hi`, as a size, a width or a height must be. */
const size = (v: unknown, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= hi;
const JUSTIFY: readonly string[] = ['left', 'center', 'right', 'justify'];
const LOOK_KEYS: readonly (keyof NonNullable<TableData['look']>)[] = ['header', 'total', 'bandRows', 'firstCol', 'lastCol', 'bandCols'];

/**
 * A tag as it can be applied: each field of the type it must be, the lists with only their sound
 * entries (rows and columns whole numbers, never a name such as "constructor"; spans whole numbers
 * of 2 or more; sizes finite and bounded; alignments and colors text), and a field that is none of
 * these left out (a hand-damaged tag, whose entries would stop the table being read or drawn).
 */
function soundTag(v: TableTag): TableTag {
  const o = v as unknown as Record<string, unknown>;
  const out: TableTag = { v: 1, head: whole(o.head, 0) ? o.head : 0, lines: v.lines };
  const list = (k: string, ok: (e: unknown[]) => boolean) => (Array.isArray(o[k]) ? (o[k] as unknown[]).filter((e): e is unknown[] => Array.isArray(e) && ok(e)) : undefined);
  const at = (e: unknown[]) => whole(e[0], 0) && whole(e[1], 0);
  const spans = list('spans', (e) => at(e) && whole(e[2], 2));
  if (spans) out.spans = spans as [number, number, number][];
  const rowSpans = list('rowSpans', (e) => at(e) && whole(e[2], 2));
  if (rowSpans) out.rowSpans = rowSpans as [number, number, number][];
  const cellAlign = list('cellAlign', (e) => at(e) && typeof e[2] === 'string' && JUSTIFY.includes(e[2]));
  if (cellAlign) out.cellAlign = cellAlign as [number, number, string][];
  const figs = list('figs', (e) => at(e) && size(e[2], 10_000) && size(e[3], 10_000));
  if (figs) out.figs = figs as [number, number, number, number][];
  const fills = list('fills', (e) => at(e) && typeof e[2] === 'string' && e[2].length > 0 && e[2].length <= 64);
  if (fills) out.fills = fills as [number, number, string][];
  const noFills = list('noFills', at);
  if (noFills) out.noFills = noFills as [number, number][];
  if (Array.isArray(o.align) && o.align.every((a) => typeof a === 'string' && JUSTIFY.includes(a))) out.align = o.align as Justify[];
  const marks = list('marks', (e) => (e[0] === 'title' || e[0] === 'notes' || (Array.isArray(e[0]) && at(e[0]))) && typeof e[1] === 'string' && Array.isArray(e[2]));
  if (marks) out.marks = marks as NonNullable<TableTag['marks']>;
  if (size(o.size, 1000)) out.size = o.size;
  if (size(o.lineW, 20)) out.lineW = o.lineW;
  const color = typeof o.color === 'string' ? safeColor(o.color) : null;
  if (color) out.color = color;
  if (typeof o.alt === 'string' && o.alt) out.alt = o.alt;
  if (typeof o.style === 'string' && o.style.length <= 200) out.style = o.style;
  if (typeof o.styleColor === 'string' && /^#[0-9a-f]{6}$/i.test(o.styleColor)) out.styleColor = o.styleColor;
  if (o.look && typeof o.look === 'object' && !Array.isArray(o.look)) {
    // (only the look's own names, read with hasOwn: never a name the file chose put on an object)
    const look: NonNullable<TableData['look']> = {};
    for (const k of LOOK_KEYS) { const x = Object.hasOwn(o.look, k) ? (o.look as Record<string, unknown>)[k] : undefined; if (typeof x === 'boolean') look[k] = x; }
    out.look = look;
  }
  return out;
}

export function parseTableTag(value: string | null): TableTag | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value) as TableTag;
    return v && v.v === 1 && typeof v.head === 'number' && ['acs', 'grid', 'none'].includes(v.lines) ? soundTag(v) : null;
  } catch {
    return null;
  }
}

/**
 * A ChemDraw table cell page's box, x1 y1 x2 y2 with the corners in order: its BoundingBox, or its
 * BoundsInParent where that is missing or damaged (a number that isn't one). Null with neither.
 * (One reading for the reader and the writer, so a cell is the same cell to both.)
 */
export function cellPageBox(pg: Element): [number, number, number, number] | null {
  const box = (name: string) => {
    const b = placesOf(pg.getAttribute(name));
    return b.length >= 4 ? b : null;
  };
  const bb = box('BoundingBox') ?? box('BoundsInParent');
  return bb ? [Math.min(bb[0], bb[2]), Math.min(bb[1], bb[3]), Math.max(bb[0], bb[2]), Math.max(bb[1], bb[3])] : null;
}

/** One cell of a table read from a file, before it goes in the grid. */
export interface ReadCell { x1: number; y1: number; x2: number; y2: number; cell: TableCell; borders: Borders }

/** The most places (rows times columns) a table read from a file may have. */
const MAX_TABLE_SLOTS = 250_000;

/** Cells read from the pages of a ChemDraw table, put in their rows and columns by their places. */
export function gridOf(cells: ReadCell[]): { rows: ReadCell[][]; cols: number[] } | null {
  if (!cells.length) return null;
  // Rows and columns: the cells' tops and lefts, sorted, each place starting a new one half a point
  // past the last one's start. Found again by binary search, so a tall table (100,000 rows of one
  // column) is read in n log n, not n².
  const starts = (vs: number[]) => {
    const out: number[] = [];
    for (const v of vs.sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] >= 0.5) out.push(v);
    return out;
  };
  const xs = starts(cells.map((c) => c.x1)), ys = starts(cells.map((c) => c.y1));
  // (cells that don't make a grid, each in a row and column of its own, would make one of every
  // row and column pair: millions from a few thousand cells; such a table isn't read)
  if (xs.length * ys.length > MAX_TABLE_SLOTS) return null;
  const rows: (ReadCell | null)[][] = ys.map(() => xs.map(() => null));
  for (const c of cells) {
    const r = lastStart(ys, c.y1), k = lastStart(xs, c.x1);
    if (!rows[r][k]) rows[r][k] = c;
  }
  const cols = xs.map((x, k) => {
    const w = rows.map((row) => row[k]).find(Boolean);
    return w ? w.x2 - w.x1 : (xs[k + 1] ?? x + 40) - x;
  });
  const empty = (k: number, r: number): ReadCell => ({ x1: xs[k], y1: ys[r], x2: xs[k] + cols[k], y2: ys[r] + 10, cell: { runs: [] }, borders: { left: 0, top: 0, bottom: 0, right: 0 } });
  return { rows: rows.map((row, r) => row.map((c, k) => c ?? empty(k, r))), cols };
}


/** The parts of a table saved with its title, footnotes and joined cells' text: each caption tagged with its part. */
export interface TableParts { title?: Element; notes?: Element; cells?: [string, Element][] }

/** A group made of a table and its tagged title, footnotes and joined cells' text (and nothing else). */
export function tableGroupOf(g: Element): ({ table: Element } & TableParts) | null {
  let table: Element | null = null;
  const parts: TableParts = {};
  for (const ch of kids(g)) {
    if (ch.nodeName === 'table' && !table) { table = ch; continue; }
    const part = ch.nodeName === 't' ? kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === TABLE_PART_TAG)?.getAttribute('Value') : null;
    if (part === 'title' || part === 'notes') { parts[part] = ch; continue; }
    const cell = part ? /^cell (\d+) (\d+)$/.exec(part) : null;
    if (cell) { (parts.cells ??= []).push([`${cell[1]} ${cell[2]}`, ch]); continue; }
    if (ch.nodeName !== 'objecttag') return null;
  }
  return table ? { table, ...parts } : null;
}

/** Is this group a table's own (the table and its parts), not a group of the drawing that has a table in it? */
export function isTableGroup(g: Element): boolean {
  return tableGroupOf(g) !== null;
}

/** The charge of a label's node: its own, or that of the atoms in its inner fragment where only one of them has it (BF4− as some versions save it). */
export function labelNodeCharge(n: Element): number {
  const own = (e: Element) => { const v = Number(e.getAttribute('Charge') ?? 0); return Number.isFinite(v) ? v : 0; };
  const inner = n.hasAttribute('Charge') ? undefined : kids(n).find((k) => k.nodeName === 'fragment');
  return inner ? kids(inner).reduce((q, k) => q + (k.nodeName === 'n' ? own(k) : 0), 0) : own(n);
}

/**
 * The text of a label ChemDraw made from a cell's text: a fragment of one labelled node that
 * stands for a group (Pd(OAc)2, THF: NodeType Fragment, Nickname and the like); or null for a
 * structure in the cell. A lone atom of an element (no NodeType, or Element), such as the Na+ of a
 * salt, and a charged group (a counter-ion such as BF4-, written with its charge) are structures,
 * kept as such: ChemDraw's labels made from text carry no charge. The reader and the writer (which
 * keeps a table's XML only while it holds no structure) both go by this. (coordinators #932)
 */
export function cellLabelText(frag: Element): Element | null {
  const nodes = kids(frag).filter((k) => k.nodeName === 'n');
  if (nodes.length !== 1 || kids(frag).some((k) => k.nodeName === 'b')) return null;
  const n = nodes[0];
  const type = n.getAttribute('NodeType');
  if (type === null || type === 'Element') return null;
  if (labelNodeCharge(n) !== 0) return null;
  return kids(n).find((k) => k.nodeName === 't') ?? null;
}
