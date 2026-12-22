// An SI table's look (Table Design and Table Layout on the SI tab): cell borders, shading, where
// the text sits up and down in a cell, cell margins and how the table's width is set. The keys
// SI projects already have are used where they fit: a column's width typed by hand is its
// "widths" entry (cm, null = fits its text), and "fit_width" shrinks a table wider than the text.
// Everything else is kept with the table, under a key of Chemweave's own:
//
//   table: "chemweave_format": {"pad": {"top", "bottom", "left", "right"} (pt, every cell's margins),
//                               "fit": "window" (as wide as the text: AutoFit to Window)}
//   cell:  "chemweave_format": {"borders": {"top": {"style", "w", "color"}, ...} (its own lines, over
//                               the ACS rules; style "none" takes a rule away),
//                               "fill": "#rrggbb", "valign": "center" | "bottom", "pad": {...}}
//
// Kept on the cell, so it moves with the cell when rows and columns are added, deleted or merged
// (a key inside it this version doesn't know is kept as it is). A table without it prints with the
// ACS rules alone, as before. The commands work on the table as Document mode's tables are
// (src/table.ts, document/table-styles.ts): `siTableData` makes one from the stored table and
// `storeTableData` keeps what a command changed. Nothing here is user interface (tested in
// tests/si-table-format.test.ts).

import type { BorderLine, CellBorders, CellMargins, Justify, TableCell, TableData } from '../model';
import type { Json } from './project';
import { FORMAT_KEY, cellAt, colCount, isJsonObject, rowsOf, spans } from './tables';
import { coveringCell, evenColumns, fillColumns, spanOf } from '../table';

export { FORMAT_KEY };

/** A cell's own look (each part only when set). */
export interface SiCellFormat {
  borders?: CellBorders;
  fill?: string;
  valign?: 'center' | 'bottom';
  pad?: Partial<CellMargins>;
}

/** A table's own look. */
export interface SiTableFormat {
  pad?: CellMargins;
  fit?: 'window';
}

/** Points in a centimeter. */
export const PT_PER_CM = 72 / 2.54;
/** The narrowest width kept for a column typed by hand, in cm. */
const MIN_CM = 0.1;
const SIDES = ['top', 'bottom', 'left', 'right'] as const;
const STYLES: BorderLine['style'][] = ['none', 'single', 'double', 'dotted', 'dashed'];
const COLOR = /^#[0-9a-f]{6}$/i;
const len = (v: unknown): number | null => { const n = Number(v); return typeof v === 'number' && Number.isFinite(n) && n >= 0 && n <= 72 ? n : null; };

function line(v: unknown): BorderLine | null {
  if (!isJsonObject(v) || !STYLES.includes(v.style as BorderLine['style'])) return null;
  const w = Number(v.w);
  return { style: v.style as BorderLine['style'], w: Number.isFinite(w) ? Math.max(0, Math.min(12, w)) : 0.5, color: typeof v.color === 'string' && COLOR.test(v.color) ? v.color.toLowerCase() : '#000000' };
}

function margins(v: unknown): Partial<CellMargins> {
  const out: Partial<CellMargins> = {};
  if (!isJsonObject(v)) return out;
  for (const s of SIDES) { const n = len(v[s]); if (n !== null) out[s] = n; }
  return out;
}

/** A cell's own look as stored (a hand-edited value that can't be read is left out). */
export function cellFormat(cell: unknown): SiCellFormat {
  const f = isJsonObject(cell) ? cell[FORMAT_KEY] : undefined;
  if (!isJsonObject(f)) return {};
  const out: SiCellFormat = {};
  if (isJsonObject(f.borders)) {
    const b: CellBorders = {};
    for (const s of SIDES) { const x = line(f.borders[s]); if (x) b[s] = x; }
    if (Object.keys(b).length) out.borders = b;
  }
  if (typeof f.fill === 'string' && COLOR.test(f.fill)) out.fill = f.fill.toLowerCase();
  if (f.valign === 'center' || f.valign === 'bottom') out.valign = f.valign;
  const pad = margins(f.pad);
  if (Object.keys(pad).length) out.pad = pad;
  return out;
}

/** The table's own look as stored. */
export function tableFormat(t: Json): SiTableFormat {
  const f = t[FORMAT_KEY];
  if (!isJsonObject(f)) return {};
  const out: SiTableFormat = {};
  const pad = margins(f.pad);
  if (SIDES.every((s) => pad[s] !== undefined)) out.pad = pad as CellMargins;
  if (f.fit === 'window') out.fit = 'window';
  return out;
}

const putFormat = (o: Json, f: object): void => { if (Object.keys(f).length) o[FORMAT_KEY] = f; else delete o[FORMAT_KEY]; };

/** Each column's width typed by hand, in cm (null: it fits its text), as SI Assistant keeps them. */
export function columnWidthsCm(t: Json, n: number): (number | null)[] {
  const w = Array.isArray(t.widths) ? t.widths : [];
  return Array.from({ length: n }, (_, k) => { const v = Number(w[k]); return w[k] !== null && Number.isFinite(v) && v > 0 && v < 1000 ? Math.round(v * 100) / 100 : null; });
}

function storeWidths(t: Json, cm: (number | null)[]): void {
  if (cm.some((w) => w !== null)) t.widths = cm.map((w) => (w === null ? null : Math.max(MIN_CM, Math.round(w * 100) / 100)));
  else delete t.widths;
}

/**
 * The columns' widths in points and how Word sizes the table, `textW` being the text's width:
 * as wide as the text (AutoFit to Window); every column typed (those widths, fixed); or Word
 * fitting the columns to their text (AutoFit to Contents), a typed column starting at its width
 * and each other one at a share of what is left of the text. Unless AutoFit to Window, a table
 * whose columns come to more than the text's width is shrunk to it, every column alike, when it
 * has "fit_width" (typed or not).
 */
export function siColumns(t: Json, n: number, textW: number): Pick<TableData, 'cols' | 'width' | 'autofit'> {
  const cm = columnWidthsCm(t, n);
  const typed = cm.map((w) => (w === null ? null : w * PT_PER_CM));
  const sum = typed.reduce<number>((a, w) => a + (w ?? 0), 0);
  const loose = typed.filter((w) => w === null).length;
  const share = loose ? Math.max(18, (textW - sum) / loose) : 0;
  const round = (w: number) => Math.round(w * 100) / 100;
  const cols = typed.map((w) => w ?? share);
  if (tableFormat(t).fit === 'window') return { cols: fillColumns(cols, textW).map(round), width: { pct: 100 }, autofit: false };
  // (SI Assistant's fit_width: a table wider than the text shrunk to it, typed columns and all)
  const total = cols.reduce((a, b) => a + b, 0);
  const k = t.fit_width === true && total > textW ? textW / total : 1;
  if (!loose && n) return { cols: cols.map((w) => round(w * k)), autofit: false };
  return { cols: cols.map((w) => round(w * k)), width: 'auto', autofit: true };
}

/**
 * How wide a cell can be: `max` its text on one line, `min` its widest word or picture (the
 * narrowest it goes without breaking a word), in points with its margins; `span`, a cell
 * spanning that many columns from its own.
 */
export interface CellWidthRange { min: number; max: number; span?: number }

/** The narrowest a column fitting its text is made, in points, while there is room (as a column typed: Word's own floor is about this). */
const FIT_MIN = 18;

/** Up to the next hundredth of a point: a column never a hair narrower than its text (which would wrap it). */
const up = (w: number): number => Math.ceil(w * 100 - 1e-6) / 100;

/**
 * AutoFit to Contents, as Word and web browsers fit a table's columns: each column of `ranges`
 * (cell by cell; null for a covered cell) as wide as its widest cell on one line when they all
 * fit in `avail` (the text's width); else every column keeps its widest word and the room left
 * goes to the columns in proportion to how much more they want, so a long name gets the room and
 * short columns (an entry number, a ratio) stay narrow; when even the words don't fit, the
 * columns shrink alike to the width (a word then breaks). A cell spanning columns widens them
 * (in proportion) when they are narrower than it wants and there is room. A column with a width
 * typed (`typed`, points; null fits) keeps it, the others share what is left.
 */
export function fitColumnWidths(ranges: readonly (readonly (CellWidthRange | null)[])[], n: number, avail: number, typed: readonly (number | null)[] = []): number[] {
  const lo = Array.from({ length: n }, () => FIT_MIN), hi = Array.from({ length: n }, () => FIT_MIN);
  const spanned: { c: number; span: number; min: number; max: number }[] = [];
  const num = (v: number): number => (Number.isFinite(v) ? Math.max(0, v) : 0);
  for (const row of ranges) row.slice(0, n).forEach((x, k) => {
    if (!x) return;
    const a = num(x.min), b = Math.max(a, num(x.max));
    if ((x.span ?? 1) > 1) { spanned.push({ c: k, span: Math.min(x.span!, n - k), min: a, max: b }); return; }
    lo[k] = Math.max(lo[k], a);
    hi[k] = Math.max(hi[k], b);
  });
  const isTyped = (k: number): boolean => typed[k] !== null && typed[k] !== undefined;
  const loose = Array.from({ length: n }, (_, k) => k).filter((k) => !isTyped(k));
  // (typed widths that fill the text, or leave less than the narrowest columns need, leave the others the narrowest column, not nothing)
  const left = avail - typed.slice(0, n).reduce<number>((a, w) => a + (w ?? 0), 0);
  const room = Math.max(left, Math.min(avail, loose.length * FIT_MIN));
  const share = (want: (k: number) => number, extra: number, ks: number[]): void => {
    const total = ks.reduce((a, k) => a + want(k), 0);
    for (const k of ks) out[k] += total > 0 ? (extra * want(k)) / total : extra / ks.length;
  };
  const out = Array.from({ length: n }, (_, k) => (isTyped(k) ? typed[k]! : 0));
  const sumLo = loose.reduce((a, k) => a + lo[k], 0), sumHi = loose.reduce((a, k) => a + hi[k], 0);
  for (const k of loose) {
    if (sumHi <= room) out[k] = hi[k];
    // (not even the words fit: all shrink alike, below the floor too, so the table stays in the width)
    else if (sumLo >= room) out[k] = sumLo > 0 ? (lo[k] * room) / sumLo : room / loose.length;
    else out[k] = lo[k] + ((hi[k] - lo[k]) * (room - sumLo)) / (sumHi - sumLo);
  }
  // a cell across columns: those of them that fit their text widened (by how much they hold) up to what it wants, while there is room
  for (const x of spanned) {
    const ks = loose.filter((k) => k >= x.c && k < x.c + x.span);
    if (!ks.length) continue;
    const have = out.slice(x.c, x.c + x.span).reduce((a, b) => a + b, 0);
    const left = avail - out.reduce((a, b) => a + b, 0);
    const extra = Math.min(x.max - have, left);
    if (extra > 0) share((k) => out[k], extra, ks);
    // its widest piece (a picture) still wider than the columns it spans: the columns outside it that are wider than their own words give up room
    const need = x.min - have - Math.max(0, extra);
    const others = loose.filter((k) => !ks.includes(k) && out[k] > lo[k]);
    const slack = others.reduce((a, k) => a + out[k] - lo[k], 0);
    const take = Math.min(need, slack);
    if (take > 0) {
      for (const k of others) out[k] -= (take * (out[k] - lo[k])) / slack;
      share((k) => out[k], take, ks);
    }
  }
  return out.map((w, k) => (isTyped(k) ? Math.round(w * 100) / 100 : up(w)));
}

/**
 * Whether a column border (`k`, 1 to the number of columns: the right edge of column k - 1) is
 * inside a cell spanning columns in this row, where no line is drawn. A cell merged down from a
 * row above counts too (the row it covers has no cell of its own to ask).
 */
export function borderInsideSpan(td: TableData, row: number, k: number): boolean {
  for (let c = 0; c < k; c++) {
    const o = coveringCell(td, row, c);
    if (o.c < k && o.c + spanOf(td, o.r, o.c) > k) return true;
  }
  return false;
}

/**
 * Where a column border dragged in the Live Preview may go (points on the page): an inside border
 * between its two columns, each keeping `min`, the right edge no wider than the text unless the
 * table already is. `xs` are the columns' edges from the table's left (`left`). Two columns
 * already narrower than twice `min` leave the border where it is (never bounds that cross).
 * A `centered` table grows and shrinks on both sides up to the text's width (rightEdge), so its right edge goes half as far.
 */
export function borderDragRange(xs: readonly number[], k: number, left: number, textW: number, min = 18, centered = false): { lo: number; hi: number } {
  const n = xs.length - 1;
  const at = left + xs[k];
  if (centered && k === n) {
    const to = (w: number): number => at + rightEdge(w, textW) - rightEdge(xs[n], textW);
    return { lo: Math.min(to(xs[n - 1] + min), at), hi: Math.max(to(Math.max(textW, xs[n])), at) };
  }
  const lo = left + xs[k - 1] + min;
  const hi = k < n ? left + xs[k + 1] - min : Math.max(lo, left + Math.max(textW, xs[n]));
  return { lo: Math.min(lo, at), hi: Math.max(hi, at) };
}

/** Where the right edge of a centered table `w` wide is, from the left of a text `textW` wide: past the text's width the table
 *  starts at the text's left (doc-layout.ts), so it grows to the right only. */
const rightEdge = (w: number, textW: number): number => (w > textW ? w : (textW + w) / 2);

/** How much wider the column left of border `k` gets when the border moves by `moved`: at the right edge of a `centered` table,
 *  whose left edge moves out as far, twice that, except for what is past the text's width. */
export function borderWidthChange(moved: number, k: number, xs: readonly number[], textW: number, centered: boolean): number {
  const n = xs.length - 1;
  if (!centered || k !== n) return moved;
  const edge = rightEdge(xs[n], textW) + moved;
  return (edge > textW ? edge : 2 * edge - textW) - xs[n];
}

/**
 * A column's width typed (cm), or (null) back to fitting its text. On a table AutoFit to Window
 * the table stays as wide as the text, as in Word: the other columns share what is left, keeping
 * their shares (each at least 18 pt), and from then on every width is typed.
 */
export function setColumnWidthCm(t: Json, c: number, cm: number | null, textW: number): void {
  const n = colCount(t);
  if (c < 0 || c >= n) return;
  const typed = cm !== null && cm > 0 ? Math.max(MIN_CM, Math.min(999, cm)) : null;
  if (tableFormat(t).fit === 'window' && typed !== null) {
    const cols = siColumns(t, n, textW).cols;
    const mine = typed * PT_PER_CM;
    const others = cols.reduce((a, w, k) => a + (k === c ? 0 : w), 0);
    const room = Math.max(0, textW - mine);
    const w = cols.map((x, k) => (k === c ? mine : Math.max(18, others > 0 ? (x * room) / others : room / Math.max(1, n - 1))) / PT_PER_CM);
    storeWidths(t, w);
    unfit(t);
    return;
  }
  const w = columnWidthsCm(t, n);
  w[c] = typed;
  storeWidths(t, w);
  // (clearing a width keeps the table as wide as the text)
  if (typed !== null) unfit(t);
}

/**
 * Every column's width typed at once (cm), as a column border dragged in the Live Preview leaves
 * them, as Word does: the columns keep these widths from then on (no longer AutoFit). One fewer
 * or more than the table's columns: nothing changes.
 */
export function setColumnWidthsCm(t: Json, cm: readonly number[]): void {
  if (cm.length !== colCount(t) || cm.some((w) => !Number.isFinite(w) || w <= 0)) return;
  storeWidths(t, cm.map((w) => Math.min(999, w)));
  unfit(t);
}

/**
 * A column border dragged in the Live Preview, applied to the table as it is stored now: column
 * `col` grows by `by` points and the column to its right (if any) shrinks by the same, the
 * others keeping the widths they had. `shown` is each column's width in the Preview when the drag
 * began (points), `textW` the text's width. When the stored widths would show as `shown` (a table
 * AutoFit to Window, or shrunk to the text, shows widths that are not the ones typed), the shown
 * widths are written, as the border was seen; when they would not (a second drag made before the
 * Preview was drawn again from the first), the stored typed widths are kept, so the first drag's
 * widths stay. The move is held to what leaves every column at least 18 points wide, never dropped.
 */
export function moveColumnBorder(t: Json, shown: readonly number[], col: number, by: number, textW?: number): void {
  const n = colCount(t);
  if (shown.length !== n || col < 0 || col >= n || !Number.isFinite(by)) return;
  const typed = columnWidthsCm(t, n);
  // (the table as drawn from what is stored, apart from the columns fitting their text, which are measured)
  const drawn = textW === undefined ? null : siColumns(t, n, textW).cols;
  const asShown = drawn !== null && typed.every((w, k) => w === null || Math.abs(drawn[k] - shown[k]) < 1);
  const pt = typed.map((w, k) => (w === null || asShown ? shown[k] : w * PT_PER_CM));
  const next = col + 1 < n ? col + 1 : -1;
  const lo = -Math.max(0, pt[col] - FIT_MIN), hi = next >= 0 ? Math.max(0, pt[next] - FIT_MIN) : Infinity;
  const move = Math.max(lo, Math.min(hi, by));
  pt[col] += move;
  if (next >= 0) pt[next] -= move;
  setColumnWidthsCm(t, pt.map((w) => w / PT_PER_CM));
}

function unfit(t: Json): void {
  const f = isJsonObject(t[FORMAT_KEY]) ? { ...(t[FORMAT_KEY] as Json) } : {};
  delete f.fit;
  putFormat(t, f);
}

/** AutoFit to Contents: no column has a typed width, so Word fits each to its text. */
export function autoFitContents(t: Json): void {
  delete t.widths;
  unfit(t);
}

/** AutoFit to Window: the table as wide as the text, its columns keeping their shares. */
export function autoFitWindow(t: Json): void {
  const f = isJsonObject(t[FORMAT_KEY]) ? { ...(t[FORMAT_KEY] as Json) } : {};
  f.fit = 'window';
  putFormat(t, f);
}

/** Distribute Columns: every column typed the same width, the table as wide as it is now (no wider than the text). */
export function distributeColumns(t: Json, textW: number): void {
  const n = colCount(t);
  if (!n) return;
  const even = evenColumns(siColumns(t, n, textW).cols, textW);
  storeWidths(t, even.map((w) => Math.floor((w / PT_PER_CM) * 100) / 100));
  unfit(t);
}

/**
 * The table as a document's table, for the commands and for drawing its lines: each cell's spans,
 * alignment and own look (no text), the header rows, the ACS rules, the columns' widths.
 */
export function siTableData(t: Json, textW: number): TableData {
  const rows = rowsOf(t), n = colCount(t);
  const cols = Array.isArray(t.columns) ? t.columns.map(String) : [];
  const out: TableCell[][] = rows.map(() => Array.from({ length: n }, (): TableCell => ({ runs: [] })));
  for (const s of spans(t)) {
    const cell = cellAt(t, s.r, s.c) ?? {};
    const c: TableCell = { runs: [], ...cellFormat(cell) };
    if (s.cols > 1) c.span = s.cols;
    if (s.rows > 1) c.rowSpan = s.rows;
    const a = String(cell.align ?? '');
    if (a === 'left' || a === 'center' || a === 'right') c.align = a;
    out[s.r][s.c] = c;
  }
  const head = Math.max(0, Math.min(rows.length, Math.round(Number(t.header_rows ?? 1)) || 0));
  const pad = tableFormat(t).pad;
  return {
    ...siColumns(t, n, textW),
    rows: out, head, lines: 'acs',
    align: Array.from({ length: n }, (_, k) => (['left', 'center', 'right'].includes(cols[k]) ? cols[k] : 'center') as Justify),
    ...(pad ? { pad } : {}),
  };
}

/** The width of the text tables are set in, in points: the page's less its margins, across a page turned on its side for a landscape section. */
export function textWidthOf(page: { w: number; h: number; left: number; right: number }, landscape: boolean): number {
  return Math.max(144, (landscape ? page.h : page.w) - page.left - page.right);
}

/** Keep the cells' looks and the table's cell margins of a document's table made by `siTableData` (and changed by a command). */
export function storeTableData(t: Json, td: TableData): void {
  for (const s of spans(t)) {
    const cell = cellAt(t, s.r, s.c);
    const x = td.rows[s.r]?.[s.c];
    if (!cell || !x) continue;
    // (into what the cell has: a key of a later version is kept)
    const f: Json = isJsonObject(cell[FORMAT_KEY]) ? { ...(cell[FORMAT_KEY] as Json) } : {};
    const put = (k: keyof SiCellFormat, v: unknown, has: boolean) => { if (has) f[k] = v; else delete f[k]; };
    put('borders', x.borders, !!x.borders && Object.keys(x.borders).length > 0);
    put('fill', x.fill, !!x.fill);
    put('valign', x.valign, !!x.valign);
    put('pad', x.pad, !!x.pad && Object.keys(x.pad).length > 0);
    putFormat(cell, f);
  }
  const f = isJsonObject(t[FORMAT_KEY]) ? { ...(t[FORMAT_KEY] as Json) } : {};
  if (td.pad) f.pad = { ...td.pad }; else delete f.pad;
  putFormat(t, f);
}
