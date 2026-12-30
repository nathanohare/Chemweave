// Tables in drawings and on slides: a grid of text cells, with a title above and footnotes
// below, drawn in the ACS style unless chosen otherwise (a rule above and below the heading
// rows and one under the last row, no vertical lines; ACS Style Guide, 3rd ed., ch. 15). Every
// cell is laid out by the same text engine as captions, so it wraps, takes subscripts and
// lists, and is typed into the same way.
//
// Positions in a layout are in points from the table's top left corner (the top of its title,
// or of its first rule when it has no title).

import type { Justify, RowHeight, TableCell, TableData, TextRun } from './model';
import { layoutText, type Measure, type TextLayout } from './text/layout';
import { drawLayout } from './text/draw';
import type { Rect, Vec } from './geom';
import * as rt from './richtext';
import { maxOf } from './io/min-max';
import { slideCellLook, styledRuns, type CellLine, type Side } from './deck/table-styles';

/** Some text of the table and where its origin (the left end of the first baseline) is. */
export interface PlacedText { lay: TextLayout; x: number; y: number }

export interface TableLayout {
  /** Text size for runs that don't give one. */
  size: number;
  /** Room left and right of the text in a cell, and above and below it. */
  padX: number;
  padY: number;
  /** Left edge of each column, and the right edge of the last one. */
  xs: number[];
  /** Top of each row, and the bottom of the last one. */
  ys: number[];
  /** Each cell's text (null for the cells a spanning cell covers). */
  cells: (PlacedText | null)[][];
  /** The room kept for structures in cells, centred across each cell above its text. */
  figs: { r: number; c: number; box: Rect }[];
  title: PlacedText | null;
  notes: PlacedText | null;
  width: number;
  height: number;
}

/** Which part of a table: a cell, the title or the footnotes. */
export type TablePart = { r: number; c: number } | 'title' | 'notes';

/** Room round the text of a cell, as fractions of the text size. */
/**
 * The most columns Word's tables have: a table from another program's file is held to it, as every
 * row is filled out to the widest and one damaged row could otherwise make every row huge. A table
 * made here opens again as wide as its file says it was made, up to OWN_MAX_COLS.
 */
export const WORD_MAX_COLS = 63;
/** Said when a table from another program's file was cut to Word's 63 columns. */
export const WIDE_TABLE_NOTE = 'Tables wider than 63 columns were cut to their first 63 columns.';
/**
 * The most columns a table from a file saved here opens with: a file that only says it was saved
 * here (its own part or generator mark, which anyone can write) can't make a table of any width.
 */
export const OWN_MAX_COLS = 1024;
/** Said when a table from a file saved here was cut to OWN_MAX_COLS columns. */
export const OWN_WIDE_TABLE_NOTE = 'Tables wider than 1024 columns were cut to their first 1024 columns.';
/** The most cells a wide table from a file saved here opens with; rows past it are left out. */
export const MAX_TABLE_CELLS = 1_000_000;
/** The most cells the tables of one opened file are given that it doesn't hold: those that fill out short rows and stand under wide cells, and copies of a repeated one. */
export const MAX_FILLED_CELLS = 1_000_000;
/** How many cells a table may have for each one its file holds before they count toward MAX_FILLED_CELLS, so ordinary merged cells and short rows never do. */
const FREE_CELLS = 5;
/** Said when a table's rows past MAX_TABLE_CELLS were left out. */
export const LONG_TABLE_NOTE = 'Tables with more than a million cells were cut to their first rows.';
/** Said when a table was cut because of MAX_FILLED_CELLS. */
export const FILLED_CELLS_NOTE = 'The tables in this file have more than a million empty or repeated cells to fill in. Some of their last rows and columns were left out.';

/**
 * How wide a table read from a file may be: Word's 63 columns, or for a file saved here as wide as
 * it says it was made (`made`, the columns its file sets out), but never past OWN_MAX_COLS.
 */
export function tableColumnLimit(own: boolean, made: number): number {
  return own ? Math.max(WORD_MAX_COLS, Math.min(OWN_MAX_COLS, Number.isSafeInteger(made) ? made : 0)) : WORD_MAX_COLS;
}

/** The note for a table cut to `most` columns. */
export const wideTableNote = (most: number): string => (most > WORD_MAX_COLS ? OWN_WIDE_TABLE_NOTE : WIDE_TABLE_NOTE);

/** How many rows a table `width` columns wide may have within MAX_TABLE_CELLS. */
export const rowsWithin = (width: number): number => Math.max(1, Math.floor(MAX_TABLE_CELLS / Math.max(1, width)));

/**
 * The cells the tables of a file being read may still be given that it doesn't hold. The cells it
 * does hold, and a few round each, take none of it, so a document's own tables stay whole however many they are.
 */
export class CellRoom {
  left = MAX_FILLED_CELLS;
  /** The tables taken so far (takes): the file holds each one's cells once. */
  private taken = new WeakSet<object>();
  /** What each table asked about holds, looked through once however many places show it. */
  private sizes = new WeakMap<object, { real: number; cells: number } | null>();
  constructor(readonly warnings: Set<string>) {}

  /**
   * Whether a table a file saved here keeps whole may be used as it is: no wider and no larger than
   * a table read from a file, and with room for the cells the file doesn't hold (all of them, when
   * it was used before). It takes that room.
   */
  takes(t: TableData): boolean {
    if (!t || typeof t !== 'object') return false;
    let size = this.sizes.get(t);
    if (size === undefined) this.sizes.set(t, size = this.sizeOf(t));
    if (!size) return false;
    const { real, cells } = size;
    const filled = Math.max(0, cells - (this.taken.has(t) ? 0 : FREE_CELLS * real));
    if (cells > MAX_TABLE_CELLS || filled > this.left) return false;
    this.left -= filled;
    this.taken.add(t);
    return true;
  }

  /** How many cells a table holds, and how many with every row filled out; null for one wider or larger than any table, or damaged. */
  private sizeOf(t: TableData): { real: number; cells: number } | null {
    const { cols, rows } = t;
    if (!Array.isArray(cols) || !Array.isArray(rows) || cols.length > OWN_MAX_COLS || rows.length > MAX_TABLE_CELLS || !rows.every(Array.isArray)) return null;
    // (its lists for each column, row and cell can be longer than the table, from before some were deleted, but not than any table's)
    const edges = Array.isArray(t.edges) ? t.edges : [];
    if ((t.align?.length ?? 0) > OWN_MAX_COLS || (t.rowH?.length ?? 0) > MAX_TABLE_CELLS || edges.length > MAX_TABLE_CELLS || edges.reduce((n, r) => n + (r?.length ?? 0), 0) > MAX_TABLE_CELLS) return null;
    let real = 0, cells = 0;
    for (const row of rows) {
      // (a damaged file's: a cell without text that can be read)
      if (!row.every((c) => Array.isArray(c?.runs) && c.runs.every((r) => typeof r?.text === 'string'))) return null;
      real += row.length; cells += Math.max(cols.length, row.length);
    }
    return { real, cells };
  }
}

/**
 * How much of one table being read is kept, told row by row: its first rows, up to MAX_TABLE_CELLS
 * cells with every row filled out to the widest of them, and as many filled in as the file has room for.
 */
export class TableFit {
  /** The rows kept so far. */
  rows = 0;
  /** Its first row alone was kept, without the empty places in it: there was no room for them. */
  tight = false;
  private width = 1;
  /** The cells it may have that take no room. */
  private free = 0;
  private filled = 0;
  private closed = false;
  constructor(private room: CellRoom) {}

  /** Whether a row was left out: every one after it is too. */
  get full(): boolean { return this.closed; }

  /** The next row, `wide` columns across with `real` cells the file holds: whether it is kept. No row is after one that isn't. */
  add(wide: number, real: number): boolean {
    return this.repeat(wide, real, 1) === 1;
  }

  /** The next row, `times` over: how many of them are kept. */
  repeat(wide: number, real: number, times: number): number {
    if (this.closed) return 0;
    const width = Math.max(this.width, wide), free = this.free + FREE_CELLS * real;
    const byTable = rowsWithin(width) - this.rows;
    const byRoom = Math.floor((this.room.left + this.filled + free) / width) - this.rows;
    const kept = Math.max(0, Math.min(times, byTable, byRoom));
    if (kept < times) {
      this.closed = true;
      this.room.warnings.add(byTable <= byRoom ? LONG_TABLE_NOTE : FILLED_CELLS_NOTE);
    }
    if (kept) this.settle(width, this.rows + kept, free);
    else if (!this.rows) {
      // (a table's first row always is, so the text round the table stays in its place)
      this.tight = true;
      this.settle(Math.max(1, Math.min(wide, real)), 1, free);
      return 1;
    }
    return kept;
  }

  /** The table's width once its rows are read: `least` columns (those the file sets out) where there is room for them. */
  end(least = 1): number {
    if (this.tight || !this.rows || least <= this.width) return this.rows ? this.width : Math.max(this.width, least);
    const width = Math.max(this.width, Math.min(least, Math.floor(MAX_TABLE_CELLS / this.rows), Math.floor((this.room.left + this.filled + this.free) / this.rows)));
    if (width < least) this.room.warnings.add(FILLED_CELLS_NOTE);
    this.settle(width, this.rows, this.free);
    return width;
  }

  private settle(width: number, rows: number, free: number): void {
    const filled = Math.max(0, width * rows - free);
    this.room.left = Math.max(0, this.room.left - (filled - this.filled));
    this.width = width;
    this.rows = rows;
    this.free = free;
    this.filled = filled;
  }
}

export const PAD_X = 0.4;
export const PAD_Y = 0.25;
/** Space between the title or the footnotes and the rules. */
const GAP = 0.35;
/** Footnotes are set a little smaller than the table, as journals print them. */
export const NOTE_SCALE = 0.8;

export const tableSize = (t: TableData, defaultSize: number): number => t.size ?? defaultSize;

/** How a cell lines up: its own choice, its column's, or left for the first column and centred for the rest. */
export function cellAlign(t: TableData, r: number, c: number): Justify {
  return t.rows[r]?.[c]?.align ?? t.align?.[c] ?? (c === 0 ? 'left' : 'center');
}

/**
 * Which cell shows at each place of the table: itself, or the cell covering it (one spanning
 * columns to its left in its row, or, in documents, one merged down from a row above). Worked
 * out once for each table (a table is never changed in place).
 */
function owners(t: TableData): { r: number; c: number }[][] {
  const got = OWNERS.get(t.rows);
  const n = t.cols.length;
  if (got && got.n === n) return got.grid;
  const grid: { r: number; c: number }[][] = t.rows.map(() => Array.from({ length: n }, () => null as unknown as { r: number; c: number }));
  t.rows.forEach((row, r) => {
    for (let c = 0; c < n;) {
      if (grid[r][c]) { c++; continue; }
      // a cell spans to its right up to the last column, or up to a place merged down into
      let s = Math.max(1, Math.min(Math.floor(row[c]?.span ?? 1), n - c));
      for (let k = 1; k < s; k++) if (grid[r][c + k]) { s = k; break; }
      const down = Math.max(1, Math.min(Math.floor(row[c]?.rowSpan ?? 1), t.rows.length - r));
      const me = { r, c };
      for (let rr = r; rr < r + down; rr++) {
        for (let k = 0; k < s; k++) {
          if (rr > r && grid[rr][c + k]) continue;
          grid[rr][c + k] = me;
        }
      }
      c += s;
    }
  });
  OWNERS.set(t.rows, { n, grid });
  return grid;
}
const OWNERS = new WeakMap<TableCell[][], { n: number; grid: { r: number; c: number }[][] }>();

/** For each column of a row, the column of the cell that shows there (a spanning cell covers the ones to its right). */
export function rowOwners(t: TableData, r: number): number[] {
  return owners(t)[r]?.map((o) => o.c) ?? [];
}

/** How many columns a cell covers (never past the last column; 1 for a covered cell). */
export function spanOf(t: TableData, r: number, c: number): number {
  const g = owners(t)[r];
  const me = g?.[c];
  if (!me || me.r !== r || me.c !== c) return 1;
  let n = SPANS.get(me);
  if (n === undefined) {
    let k = c + 1;
    while (k < g.length && g[k] === me) k++;
    n = k - c;
    if (n > 1) SPANS.set(me, n);
  }
  return n;
}
// (counted once for each merged cell: every edge of a tall one asks)
const SPANS = new WeakMap<object, number>(), ROW_SPANS = new WeakMap<object, number>();

/** How many rows a cell covers, merged down into the rows under it (documents; 1 for a covered cell). */
export function rowSpanOf(t: TableData, r: number, c: number): number {
  const g = owners(t);
  const me = g[r]?.[c];
  if (!me || me.r !== r || me.c !== c) return 1;
  let n = ROW_SPANS.get(me);
  if (n === undefined) {
    let k = r + 1;
    while (k < g.length && g[k][c] === me) k++;
    n = k - r;
    if (n > 1) ROW_SPANS.set(me, n);
  }
  return n;
}

/** The cell that shows at a place: itself, or the spanning cell that covers it. */
export function coveringCell(t: TableData, r: number, c: number): { r: number; c: number } {
  return owners(t)[r]?.[c] ?? { r, c };
}

/** Is this cell hidden under a spanning cell (to its left, or merged down from above)? */
export function isCovered(t: TableData, r: number, c: number): boolean {
  const o = coveringCell(t, r, c);
  return o.r !== r || o.c !== c;
}

export function layoutTable(t: TableData, defaultSize: number, measure: Measure): TableLayout {
  const size = tableSize(t, defaultSize);
  const padX = PAD_X * size, padY = PAD_Y * size;
  const xs = [0];
  for (const w of t.cols) xs.push(xs[xs.length - 1] + w);
  const width = xs[xs.length - 1];
  const gap = GAP * size;

  let y = 0;
  let title: PlacedText | null = null;
  if (t.title?.some((r) => r.text)) {
    const lay = layoutText({ runs: t.title, justify: 'left', wrap: width }, size, measure);
    title = { lay, x: 0, y: -lay.box.y1 };
    y = lay.box.y2 - lay.box.y1 + gap;
  }
  const ys = [y];
  const cells: (PlacedText | null)[][] = [];
  const figs: TableLayout['figs'] = [];
  // cells merged down over several rows: the height they need, by their last row (rows grow to fit them below)
  const tall = new Map<number, { r: number; need: number }[]>();
  // (an empty cell is laid out once for each width: a table of hundreds of thousands of them would take seconds)
  const blank = new Map<string, TextLayout>();
  t.rows.forEach((row, r) => {
    const out: (PlacedText | null)[] = [];
    const above: number[] = [];
    let h = 1.05 * size;
    for (let c = 0; c < t.cols.length; c++) {
      if (isCovered(t, r, c)) { out.push(null); above.push(0); continue; }
      const cell = row[c] ?? { runs: [] };
      const span = spanOf(t, r, c), down = rowSpanOf(t, r, c);
      const wrap = Math.max(1, xs[c + span] - xs[c] - 2 * padX);
      // a table style colours (and bolds) the text of its header, total row and marked columns
      const runs = styledRuns(cell.runs, slideCellLook(t, r, c));
      const key = runs.length || cell.paras?.length ? null : `${wrap}/${cellAlign(t, r, c)}`;
      let lay = key === null ? undefined : blank.get(key);
      if (!lay) {
        lay = layoutText({ runs, paras: cell.paras, justify: cellAlign(t, r, c), wrap }, size, measure);
        if (key !== null) blank.set(key, lay);
      }
      out.push({ lay, x: xs[c] + padX, y: 0 });
      // a structure in the cell sits at its top, with any text under it
      const fig = cell.fig;
      const hasText = cell.runs.some((x) => x.text);
      const top = fig ? fig.h + (hasText ? padY : 0) : 0;
      above.push(top);
      if (fig) figs.push({ r, c, box: { x1: (xs[c] + xs[c + span]) / 2 - fig.w / 2, y1: y + padY, x2: (xs[c] + xs[c + span]) / 2 + fig.w / 2, y2: y + padY + fig.h } });
      const need = top + (hasText || !fig ? lay.box.y2 - lay.box.y1 : 0);
      if (down > 1) {
        const last = r + down - 1, ending = tall.get(last), cell = { r, need: need + 2 * padY };
        if (ending) ending.push(cell); else tall.set(last, [cell]);
      }
      else h = Math.max(h, need);
    }
    // every cell's first line starts at the top of its row (under its structure, if it has one)
    out.forEach((p, c) => { if (p) p.y = y + padY + above[c] - p.lay.box.y1; });
    cells.push(out);
    // a row given its own height (Word's row height; a ChemDraw table's row as the file had it) is
    // at least that tall, or exactly that tall
    const own = t.rowH?.[r];
    y += own ? (own.exact ? own.h : Math.max(own.h, h + 2 * padY)) : h + 2 * padY;
    // the last row a merged cell covers grows if the rows together are too short for it
    for (const m of tall.get(r) ?? []) if (y - ys[m.r] < m.need) y = ys[m.r] + m.need;
    ys.push(y);
  });
  let notes: PlacedText | null = null;
  if (t.notes?.some((r) => r.text)) {
    const lay = layoutText({ runs: t.notes, justify: 'left', wrap: width }, size * NOTE_SCALE, measure);
    y += gap;
    notes = { lay, x: 0, y: y - lay.box.y1 };
    y += lay.box.y2 - lay.box.y1;
  }
  return { size, padX, padY, xs, ys, cells, figs, title, notes, width, height: y };
}

/** The rules of a table, as lines from (x1, y) to (x2, y) or (x, y1) to (x, y2), in layout points. */
export function tableRules(t: TableData, lay: TableLayout): { x1: number; y1: number; x2: number; y2: number }[] {
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const { xs, ys } = lay;
  const left = 0, right = lay.width;
  const n = t.rows.length;
  const h = (y: number, x1 = left, x2 = right) => out.push({ x1, y1: y, x2, y2: y });
  if (t.lines === 'none' || !n) return out;
  if (t.lines === 'grid') {
    const m = t.cols.length;
    const same = (a: { r: number; c: number }, b: { r: number; c: number }) => a.r === b.r && a.c === b.c;
    // no line runs through a joined cell, across or down
    for (let r = 0; r <= n; r++) {
      if (r === 0 || r === n) { h(ys[r]); continue; }
      // a full rule, or pieces of it either side of cells merged down across it
      let from: number | null = null;
      for (let c = 0; c <= m; c++) {
        const open = c < m && !same(coveringCell(t, r - 1, c), coveringCell(t, r, c));
        if (open && from === null) from = c;
        if (!open && from !== null) { h(ys[r], xs[from], xs[c]); from = null; }
      }
    }
    for (let r = 0; r < n; r++) {
      for (let c = 0; c <= m; c++) {
        if (c > 0 && c < m && same(coveringCell(t, r, c - 1), coveringCell(t, r, c))) continue;
        out.push({ x1: xs[c], y1: ys[r], x2: xs[c], y2: ys[r + 1] });
      }
    }
    return out;
  }
  // ACS: above the headings, below them, and under the last row
  h(ys[0]);
  const head = Math.max(0, Math.min(t.head, n));
  if (head > 0 && head < n) {
    // (not through a cell merged down across it)
    let from: number | null = null;
    for (let c = 0; c <= t.cols.length; c++) {
      const a = c < t.cols.length ? coveringCell(t, head - 1, c) : null, b = c < t.cols.length ? coveringCell(t, head, c) : null;
      const open = !!a && !!b && !(a.r === b.r && a.c === b.c);
      if (open && from === null) from = c;
      if (!open && from !== null) { h(ys[head], xs[from], xs[c]); from = null; }
    }
  }
  h(ys[n]);
  // a heading that spans several columns gets a short rule under it (a straddle rule)
  for (let r = 0; r < head; r++) {
    for (let c = 0; c < t.cols.length; c++) {
      const span = spanOf(t, r, c);
      if (span < 2 || isCovered(t, r, c)) continue;
      // under the cell's last row (a heading merged down covers several), unless that is the rule under the headings
      const bottom = r + rowSpanOf(t, r, c);
      if (bottom >= head) continue;
      h(ys[bottom], xs[c] + lay.padX, xs[c + span] - lay.padX);
    }
  }
  return out;
}

/**
 * Draw a table with its top left corner at (ox, oy). `hide` leaves out the part being typed
 * into (the text editor draws it); `lw` is the drawing's line width.
 */
export function drawTable(ctx: CanvasRenderingContext2D, t: TableData, lay: TableLayout, ox: number, oy: number, lw: number, color: string | undefined, hide?: TablePart | null): void {
  ctx.save();
  // cell colours: the table style's, and any cell's own over it
  const styled = !!slideCellLook(t, 0, 0);
  t.rows.forEach((row, r) => row.forEach((cell, c) => {
    if (isCovered(t, r, c)) return;
    const fill = cell.fill ?? (cell.noFill ? undefined : slideCellLook(t, r, c)?.fill);
    if (!fill) return;
    const b = cellRect(t, lay, r, c);
    ctx.fillStyle = fill;
    ctx.fillRect(ox + b.x1, oy + b.y1, b.x2 - b.x1, b.y2 - b.y1);
  }));
  ctx.lineCap = 'butt';
  ctx.setLineDash([]);
  if (styled) {
    for (const l of styleRules(t, lay)) {
      // (the table's own line color, Style panel ▸ Line color, over the style's)
      ctx.strokeStyle = color ?? l.color;
      ctx.lineWidth = l.w;
      ctx.beginPath();
      ctx.moveTo(ox + l.x1, oy + l.y1);
      ctx.lineTo(ox + l.x2, oy + l.y2);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = color ?? '#000';
    ctx.lineWidth = t.lineW ?? lw;
    ctx.beginPath();
    for (const l of tableRules(t, lay)) {
      ctx.moveTo(ox + l.x1, oy + l.y1);
      ctx.lineTo(ox + l.x2, oy + l.y2);
    }
    ctx.stroke();
  }
  ctx.restore();
  const same = (p: TablePart) => hide && (typeof hide === 'string' ? hide === p : typeof p !== 'string' && hide.r === p.r && hide.c === p.c);
  if (lay.title && !same('title')) drawLayout(ctx, lay.title.lay, ox + lay.title.x, oy + lay.title.y);
  lay.cells.forEach((row, r) => row.forEach((p, c) => {
    if (p && !same({ r, c })) drawLayout(ctx, p.lay, ox + p.x, oy + p.y);
  }));
  if (lay.notes && !same('notes')) drawLayout(ctx, lay.notes.lay, ox + lay.notes.x, oy + lay.notes.y);
}

/**
 * The lines a table style draws, as lines in layout points with their widths and colours: each
 * cell's own sides, the heavier (later) of two cells' lines where they meet.
 */
export function styleRules(t: TableData, lay: TableLayout): (CellLine & { x1: number; y1: number; x2: number; y2: number })[] {
  const out = new Map<string, CellLine & { x1: number; y1: number; x2: number; y2: number }>();
  t.rows.forEach((row, r) => row.forEach((_, c) => {
    if (isCovered(t, r, c)) return;
    const look = slideCellLook(t, r, c);
    if (!look) return;
    const b = cellRect(t, lay, r, c);
    const ends: Record<Side, [number, number, number, number]> = {
      top: [b.x1, b.y1, b.x2, b.y1], bottom: [b.x1, b.y2, b.x2, b.y2], left: [b.x1, b.y1, b.x1, b.y2], right: [b.x2, b.y1, b.x2, b.y2],
    };
    for (const side of Object.keys(look.lines) as Side[]) {
      const l = look.lines[side]!;
      const [x1, y1, x2, y2] = ends[side];
      const key = [x1, y1, x2, y2].map((v) => v.toFixed(2)).join(',');
      const was = out.get(key);
      if (!was || l.w >= was.w) out.set(key, { ...l, x1, y1, x2, y2 });
    }
  }));
  return [...out.values()];
}

/** Which part of the table a point (in layout points) is on, if any. */
export function partAt(t: TableData, lay: TableLayout, p: Vec): TablePart | null {
  if (p.x < 0 || p.x > lay.width || p.y < 0 || p.y > lay.height) return null;
  const { xs, ys } = lay;
  if (p.y < ys[0]) return lay.title ? 'title' : t.rows.length ? { r: 0, c: colAt(xs, p.x) } : null;
  if (p.y >= ys[ys.length - 1]) return lay.notes ? 'notes' : t.rows.length ? { r: t.rows.length - 1, c: colAt(xs, p.x) } : null;
  let r = 0;
  while (r < t.rows.length - 1 && p.y >= ys[r + 1]) r++;
  return coveringCell(t, r, colAt(xs, p.x));
}

function colAt(xs: number[], x: number): number {
  let c = 0;
  while (c < xs.length - 2 && x >= xs[c + 1]) c++;
  return c;
}

/** The area of a cell (with any columns it spans), in layout points. */
export function cellRect(t: TableData, lay: TableLayout, r: number, c: number): Rect {
  return { x1: lay.xs[c], y1: lay.ys[r], x2: lay.xs[c + spanOf(t, r, c)], y2: lay.ys[r + rowSpanOf(t, r, c)] };
}

/** The runs of a part of the table. */
export function partRuns(t: TableData, part: TablePart): { runs: TextRun[]; paras?: TableCell['paras'] } {
  if (part === 'title') return { runs: t.title ?? [] };
  if (part === 'notes') return { runs: t.notes ?? [] };
  const cell = t.rows[part.r]?.[part.c];
  return { runs: cell?.runs ?? [], paras: cell?.paras };
}

// ------------------------------------------------------------------ making and changing tables

const emptyCell = (): TableCell => ({ runs: [] });
const cleanRuns = (runs: TextRun[]): TextRun[] => runs.filter((r) => r.text);

/** A table of plain text, with the first row as its headings; columns fit their text. */
export function tableFromText(rows: string[][], measure: Measure, size: number, opts: { head?: number } = {}): TableData {
  const n = maxOf([1, ...rows.map((r) => r.length)]);
  const cells = rows.map((r) => Array.from({ length: n }, (_, c): TableCell => ({ runs: r[c] ? [{ text: r[c] }] : [] })));
  return fitColumns({ cols: Array(n).fill(size * 4), rows: cells, head: opts.head ?? (rows.length > 1 ? 1 : 0), lines: 'acs' }, measure, size);
}

/** A table of rich-text cells (as pasted), with the first row as its headings. */
export function tableFromCells(rows: { runs: TextRun[]; paras?: TableCell['paras']; span?: number; rowSpan?: number }[][], measure: Measure, size: number, opts: { head?: number } = {}): TableData {
  const n = maxOf([1, ...rows.map((r) => r.length)]);
  // (merges across and down kept, held to the table's edges)
  const cells = rows.map((r, i) => Array.from({ length: n }, (_, c): TableCell => {
    const x = r[c];
    const span = Math.min(x?.span ?? 1, n - c), down = Math.min(x?.rowSpan ?? 1, rows.length - i);
    return { runs: cleanRuns(x?.runs ?? []), ...(x?.paras ? { paras: x.paras } : {}), ...(span > 1 ? { span } : {}), ...(down > 1 ? { rowSpan: down } : {}) };
  }));
  return fitColumns({ cols: Array(n).fill(size * 4), rows: cells, head: opts.head ?? (rows.length > 1 ? 1 : 0), lines: 'acs' }, measure, size);
}

/** An empty table of a number of rows and columns, with one heading row. */
export function emptyTable(rows: number, cols: number, size: number): TableData {
  return {
    cols: Array(cols).fill(Math.round(size * 6)),
    rows: Array.from({ length: rows }, () => Array.from({ length: cols }, emptyCell)),
    head: rows > 1 ? 1 : 0,
    lines: 'acs',
  };
}

/** Column widths made wider for the merged cells of a table whose text (`natural`: a cell's width on one line) they don't hold, all the columns of one alike, by `room` in all at most (a longer text wraps). */
export function widenForMerged(t: TableData, cols: number[], natural: (r: number, c: number) => number, room: number): void {
  // (those over the fewest columns first: what they need is part of what a wider one has)
  const merged = t.rows.flatMap((row, r) => row.flatMap((_c, c) => { const n = isCovered(t, r, c) ? 1 : Math.min(spanOf(t, r, c), cols.length - c); return n > 1 ? [{ r, c, n }] : []; })).sort((a, b) => a.n - b.n);
  let left = Math.max(0, room);
  for (const { r, c, n } of merged) {
    const has = cols.slice(c, c + n).reduce((a, b) => a + b, 0), more = Math.min(left, natural(r, c) - has);
    if (more <= 0) continue;
    left -= more;
    for (let k = c; k < c + n; k++) cols[k] += more / n;
  }
}

/** Columns as wide as their longest line (a long text is held to a sensible width and wraps). */
export function fitColumns(t: TableData, measure: Measure, defaultSize: number, maxWidth = 40 * tableSize(t, defaultSize)): TableData {
  const size = tableSize(t, defaultSize);
  const pad = 2 * PAD_X * size;
  const cols = t.cols.map((_, c) => {
    let w = size * 2;
    t.rows.forEach((row, r) => {
      const cell = row[c];
      if (!cell || isCovered(t, r, c) || spanOf(t, r, c) > 1) return;
      const lay = layoutText({ runs: cell.runs, paras: cell.paras, justify: 'left' }, size, measure);
      w = Math.max(w, lay.boxWidth);
    });
    return Math.ceil(Math.min(w, maxWidth) + pad);
  });
  widenForMerged(t, cols, (r, c) => { const cell = t.rows[r][c]; return Math.ceil(Math.min(layoutText({ runs: cell.runs, paras: cell.paras, justify: 'left' }, size, measure).boxWidth, maxWidth) + pad); }, Infinity);
  return { ...t, cols };
}

export function setPart(t: TableData, part: TablePart, text: { runs: TextRun[]; paras?: TableCell['paras'] }): TableData {
  const runs = cleanRuns(text.runs);
  if (part === 'title') return { ...t, title: runs.length ? runs : undefined };
  if (part === 'notes') return { ...t, notes: runs.length ? runs : undefined };
  const rows = t.rows.map((row, r) => r !== part.r ? row : row.map((cell, c) => {
    if (c !== part.c) return cell;
    const out: TableCell = { ...cell, runs };
    if (text.paras?.some((p) => Object.keys(p).length)) out.paras = text.paras; else delete out.paras;
    return out;
  }));
  return { ...t, rows };
}

/** A document table's row heights changed as its rows are (`edit` changes the list in place), as a part of the table. */
export function rowHeights(t: TableData, edit: (h: (RowHeight | null)[]) => void): Pick<TableData, 'rowH'> {
  if (!t.rowH) return {};
  const h = t.rows.map((_, r) => t.rowH?.[r] ?? null);
  edit(h);
  return { rowH: h };
}

/**
 * How a table's rows or columns were renumbered by the commands that made it (a row or column put in or taken out, one
 * or several in a row), kept beside the new table so what holds places by row and column (the structures in cells) can
 * follow the cells. `keep` is, for a taken-out row or column, where a cell joined across it survives (it moves to the next one).
 */
interface IndexShift { axis: 'row' | 'col'; at: number; delta: 1 | -1; keep?: Set<number> }
const shifts = new WeakMap<TableData, IndexShift[]>();
function shifted(next: TableData, from: TableData, step: IndexShift): TableData {
  shifts.set(next, [...(shifts.get(from) ?? []), step]);
  return next;
}

/**
 * Lets go of how table `t` was renumbered, once what follows the cells has followed them (as the change that made `t`
 * finishes): a later change that keeps the same table, such as Bring to Front or an atom drawn elsewhere, must not take
 * those old commands for new ones (a row put in and another taken out leave the table its old size, and were played
 * again over cells that had already moved, taking a structure out with a cell; coordinators #876).
 */
export function forgetShifts(t: TableData): void { shifts.delete(t); }

/**
 * Where the cell at `r,c` of table `from` is in table `to` when `to` was made from it by putting in or taking out rows or
 * columns; null when that cell was taken out. The same place when `to` wasn't made that way (or isn't known to be).
 * A place joined into another cell in `to` is that cell's.
 * (`to` is the very table the commands made, which the document keeps as it is; `from` is a copy of the old one, so it
 * is told by its size.)
 */
export function cellMovedTo(from: TableData, to: TableData, r: number, c: number): { r: number; c: number } | null {
  const at = renumbered(from, to, r, c);
  return at && coveringCell(to, at.r, at.c);
}

function renumbered(from: TableData, to: TableData, r: number, c: number): { r: number; c: number } | null {
  const steps = shifts.get(to);
  // (the same table: nothing was renumbered between them)
  if (!steps || from === to) return { r, c };
  // (the table the commands started from may itself have come from earlier commands: the fewest last steps that make up the difference in size)
  let use: IndexShift[] | null = null;
  for (let k = 1; k <= steps.length && !use; k++) {
    let dr = 0, dc = 0;
    for (const sh of steps.slice(-k)) { if (sh.axis === 'row') dr += sh.delta; else dc += sh.delta; }
    if (to.rows.length === from.rows.length + dr && to.cols.length === from.cols.length + dc) use = steps.slice(-k);
  }
  if (!use) return { r, c };
  let at: { r: number; c: number } = { r, c };
  for (const sh of use) {
    const i = sh.axis === 'row' ? at.r : at.c, other = sh.axis === 'row' ? at.c : at.r;
    let j = i;
    if (sh.delta > 0) { if (i >= sh.at) j = i + 1; }
    else if (i === sh.at) { if (!sh.keep?.has(other)) return null; } else if (i > sh.at) j = i - 1;
    at = sh.axis === 'row' ? { r: j, c: at.c } : { r: at.r, c: j };
  }
  return at;
}

export function insertRow(given: TableData, at: number): TableData {
  const t = settled(given);
  const rows = [...t.rows];
  const row = t.cols.map(emptyCell);
  // a row put in among the rows a merged cell covers is covered by it too
  if (at > 0 && at < t.rows.length) {
    for (let c = 0; c < t.cols.length; c++) {
      const o = coveringCell(t, at, c);
      if (o.r < at && o.c === c) rows[o.r] = rows[o.r].map((x, k) => (k === c ? { ...x, rowSpan: rowSpanOf(t, o.r, c) + 1 } : x));
    }
  }
  rows.splice(at, 0, row);
  // a row put in among the headings is a heading too; it is as tall as its text
  return shifted({ ...t, rows, head: at < t.head ? t.head + 1 : t.head, ...rowHeights(t, (h) => h.splice(at, 0, null)) }, given, { axis: 'row', at, delta: 1 });
}

export function deleteRow(given: TableData, r: number): TableData {
  if (given.rows.length <= 1) return given;
  const t = settled(given);
  const rows = [...t.rows];
  for (let c = 0; c < t.cols.length; c++) {
    const o = coveringCell(t, r, c);
    if (o.c !== c) continue;
    const down = rowSpanOf(t, o.r, c);
    if (down < 2) continue;
    // a merged cell loses the row; one merged down from the row deleted moves to the next row, with its text
    if (o.r < r) rows[o.r] = rows[o.r].map((x, k) => (k === c ? tidySpan({ ...x, rowSpan: down - 1 }) : x));
    else if (rows[r + 1]) rows[r + 1] = rows[r + 1].map((x, k) => (k === c ? tidySpan({ ...t.rows[r][c], rowSpan: down - 1 }) : x));
  }
  rows.splice(r, 1);
  return shifted({ ...t, rows, head: r < t.head ? t.head - 1 : t.head, ...rowHeights(t, (h) => h.splice(r, 1)) }, given, { axis: 'row', at: r, delta: -1, keep: new Set(t.cols.map((_, c) => c).filter((c) => { const o = coveringCell(t, r, c); return o.r === r && o.c === c && rowSpanOf(t, r, c) > 1; })) });
}

/**
 * Each column's alignment as drawn: the table's own, else the first column left and the others `rest`
 * (centred in a drawing's table; a Document's table is left, as its cells show it: docCellAlign).
 */
function defaultAligns(t: TableData, rest: Justify = 'center'): Justify[] {
  return t.cols.map((_, k) => t.align?.[k] ?? (k === 0 ? 'left' : rest));
}

export function insertColumn(given: TableData, at: number, width = given.cols[Math.max(0, Math.min(at, given.cols.length - 1))] ?? 60, rest: Justify = 'center'): TableData {
  const t = settled(given);
  const cols = [...t.cols];
  cols.splice(at, 0, width);
  const rows = t.rows.map((row) => {
    const out = [...row];
    // a spanning cell the new column falls inside stretches over it
    for (let c = 0; c < at && c < out.length; c++) {
      const s = out[c].span ?? 1;
      if (s > 1 && c + s > at) out[c] = { ...out[c], span: s + 1 };
    }
    out.splice(at, 0, emptyCell());
    return out;
  });
  // (column alignments not set yet are the defaults, the first column left and the rest centred: written out
  // first, or the old first column would move to the second place and change from left to centred)
  const align = defaultAligns(t, rest);
  align.splice(at, 0, rest);
  return shifted({ ...t, cols, rows, align }, given, { axis: 'col', at, delta: 1 });
}

/**
 * The columns of a table that got more of them, from its columns before (`was`) and the room it has:
 * as they are while they fit, or else all narrower together, so the table is as wide as it was.
 */
export function keepWidth(cols: number[], was: number[], room: number): number[] {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const now = sum(cols), old = sum(was);
  // (a hair over is the rounding of widths read from a file)
  return now <= room + 0.5 || !(now > 0) ? cols : cols.map((w) => (w * old) / now);
}

export function deleteColumn(given: TableData, c: number, rest: Justify = 'center'): TableData {
  if (given.cols.length <= 1) return given;
  const t = settled(given);
  const rows = t.rows.map((row) => {
    const out = [...row];
    for (let k = 0; k < c && k < out.length; k++) {
      const s = out[k].span ?? 1;
      if (s > 1 && k + s > c) out[k] = { ...out[k], span: s - 1 > 1 ? s - 1 : undefined };
    }
    // a spanning cell that is deleted hands its text to the next one
    const gone = out[c];
    if (gone?.span && gone.span > 1 && out[c + 1]) out[c + 1] = { ...gone, span: gone.span - 1 > 1 ? gone.span - 1 : undefined };
    out.splice(c, 1);
    return out.map((cell) => (cell.span === undefined && cell.rowSpan === undefined ? cell : tidySpan(cell)));
  });
  const align = defaultAligns(t, rest).filter((_, k) => k !== c);
  return shifted({ ...t, cols: t.cols.filter((_, k) => k !== c), rows, align }, given, { axis: 'col', at: c, delta: -1, keep: new Set(t.rows.map((_, r) => r).filter((r) => (t.rows[r][c]?.span ?? 1) > 1 && !isCovered(t, r, c))) });
}

function tidySpan(cell: TableCell): TableCell {
  let out = cell;
  if (out.span !== undefined && !(out.span > 1)) { const { span: _, ...rest } = out; out = rest; }
  if (out.rowSpan !== undefined && !(out.rowSpan > 1)) { const { rowSpan: _, ...rest } = out; out = rest; }
  return out;
}

/**
 * A table whose cells say they cover what they do. One can say more, where another merged cell is in its way: once that
 * one is split or taken out, it would spread over cells with text of their own, which would then be neither drawn nor saved.
 */
function settled(t: TableData): TableData {
  let changed = false;
  const rows = t.rows.map((row, r) => row.map((cell, c) => {
    if (cell.span === undefined && cell.rowSpan === undefined) return cell;
    const span = spanOf(t, r, c), down = rowSpanOf(t, r, c);
    if ((cell.span ?? 1) === span && (cell.rowSpan ?? 1) === down) return cell;
    changed = true;
    return tidySpan({ ...cell, span, rowSpan: down });
  }));
  return changed ? { ...t, rows } : t;
}

/** Join a cell with the next ones to its right (or split it again with span 1). */
export function setSpan(t: TableData, r: number, c: number, span: number): TableData {
  t = settled(t);
  const s = Math.max(1, Math.min(Math.floor(span), t.cols.length - c));
  const rows = t.rows.map((row, k) => k !== r ? row : row.map((cell, j) => j === c ? tidySpan({ ...cell, span: s }) : cell));
  return settled(takeCovered(t, { ...t, rows }, r, c));
}

/** Merge a cell down into the rows under it (documents), or split it again with 1. */
export function setRowSpan(t: TableData, r: number, c: number, down: number): TableData {
  t = settled(t);
  const s = Math.max(1, Math.min(Math.floor(down), t.rows.length - r));
  const rows = t.rows.map((row, k) => k !== r ? row : row.map((cell, j) => j === c ? tidySpan({ ...cell, rowSpan: s }) : cell));
  return settled(takeCovered(t, { ...t, rows }, r, c));
}

/** Do any of these runs say anything? */
const hasText = (x: TableCell): boolean => x.runs.some((y) => y.text);

/** The text of `next` after the text of `cell`: as a new paragraph, or after a space on the same line. */
function joinText(cell: TableCell, next: TableCell, how: 'paragraph' | 'space'): Pick<TableCell, 'runs' | 'paras'> {
  if (!hasText(next)) return { runs: cell.runs, paras: cell.paras };
  if (!hasText(cell)) return { runs: next.runs, paras: next.paras };
  // (the separator has the look of the text before it, not that text's link, comment or tracked change)
  const runs = [...cell.runs, { ...rt.lookOnly(rt.styleOf(cell.runs[cell.runs.length - 1])), text: how === 'space' ? ' ' : '\n' }, ...next.runs];
  if (!cell.paras && !next.paras) return { runs };
  const lines = (x: TableCell) => x.runs.reduce((a, y) => a + (y.text.match(/\n/g)?.length ?? 0), 0) + 1;
  const own = (x: TableCell) => Array.from({ length: lines(x) }, (_, i) => x.paras?.[i] ?? {});
  // (on the same line, the first of the next cell's paragraphs is the last of this one's)
  return { runs, paras: [...own(cell), ...(how === 'space' ? own(next).slice(1) : own(next))] };
}

/**
 * The text of the cells the one at `r, c` covers in `joined` and didn't in `was` goes into it, as Merge Right
 * and Merge Down put it (after a space along a row, as a new paragraph from a row below): a covered cell isn't
 * drawn or saved, so text left in it would be lost.
 */
function takeCovered(was: TableData, joined: TableData, r: number, c: number): TableData {
  let into = joined.rows[r]?.[c], row = r;
  if (!into) return joined;
  const hidden = new Set<TableCell>();
  joined.rows.forEach((cells, rr) => cells.forEach((cell, cc) => {
    const o = coveringCell(joined, rr, cc);
    if (o.r !== r || o.c !== c || (rr === r && cc === c) || isCovered(was, rr, cc)) return;
    hidden.add(cell);
    if (!hasText(cell)) return;
    const { paras: _, ...rest } = into!, { runs, paras } = joinText(into!, cell, rr === row ? 'space' : 'paragraph');
    into = { ...rest, runs, ...(paras ? { paras } : {}) };
    row = rr;
  }));
  if (!hidden.size) return joined;
  const cleared = ({ paras: _p, span: _s, rowSpan: _r, fig: _f, ...cell }: TableCell): TableCell => ({ ...cell, runs: [] });
  return { ...joined, rows: joined.rows.map((cells, rr) => cells.map((cell, cc) => (rr === r && cc === c ? into! : hidden.has(cell) ? cleared(cell) : cell))) };
}

/** Split a merged cell back into single cells (across and down), its text staying in the first. */
export function splitCell(t: TableData, r: number, c: number): TableData {
  return setRowSpan(setSpan(t, r, c, 1), r, c, 1);
}

/** Can a cell be merged with the one to its right, or the one below (the two lining up)? */
export function canMerge(t: TableData, r: number, c: number, dir: 'right' | 'down'): boolean {
  if (isCovered(t, r, c)) return false;
  const span = spanOf(t, r, c), down = rowSpanOf(t, r, c);
  if (dir === 'right') {
    const k = c + span;
    return k < t.cols.length && !isCovered(t, r, k) && rowSpanOf(t, r, k) === down;
  }
  const k = r + down;
  return k < t.rows.length && !isCovered(t, k, c) && spanOf(t, k, c) === span;
}

/** A cell with other text in it. */
function withText(x: TableCell, text: Pick<TableCell, 'runs' | 'paras'>): TableCell {
  const out: TableCell = { ...x, runs: text.runs };
  if (text.paras) out.paras = text.paras; else delete out.paras;
  return out;
}

/** Join a cell with the one below it (documents): its text goes after the first's, as a new paragraph. */
export function mergeDown(t: TableData, r: number, c: number): TableData {
  if (!canMerge(t, r, c, 'down')) return t;
  const down = rowSpanOf(t, r, c);
  const k = r + down;
  const cell = t.rows[r][c], next = t.rows[k][c];
  const text = joinText(cell, next, 'paragraph');
  const joined = setRowSpan(t, r, c, down + rowSpanOf(t, k, c));
  return {
    ...joined,
    rows: joined.rows.map((row, rr) => row.map((x, cc) => {
      if (rr === r && cc === c) return withText(x, text);
      return rr === k && cc === c ? { runs: [] } : x;
    })),
  };
}

/** The side of a cell (from x1, y1 to x2, y2) nearest a point: the edge Border Painter paints. */
export function nearestSide(x: number, y: number, x1: number, y1: number, x2: number, y2: number): 'top' | 'bottom' | 'left' | 'right' {
  const sides: ['top' | 'bottom' | 'left' | 'right', number][] = [['top', y - y1], ['bottom', y2 - y], ['left', x - x1], ['right', x2 - x]];
  sides.sort((a, b) => a[1] - b[1]);
  return sides[0][0];
}

/** A table with each cell changed by a function. */
export function mapCells(t: TableData, f: (cell: TableCell, r: number, c: number) => TableCell): TableData {
  return { ...t, rows: t.rows.map((row, r) => row.map((cell, c) => f(cell, r, c))) };
}

/** The cells `chosen` shaded with a colour, or (none) their shading taken off. */
export function shadeCells(t: TableData, chosen: (r: number, c: number) => boolean, fill: string | undefined): TableData {
  return mapCells(t, (cell, r, c) => {
    if (!chosen(r, c)) return cell;
    const out = { ...cell, fill };
    delete out.noFill;
    if (!fill) delete out.fill;
    return out;
  });
}

/** The text of the cells `chosen` at the top, in the middle or at the bottom of their rows. */
export function valignCells(t: TableData, chosen: (r: number, c: number) => boolean, v: 'top' | 'center' | 'bottom'): TableData {
  return mapCells(t, (cell, r, c) => {
    if (!chosen(r, c)) return cell;
    const out: TableCell = { ...cell, valign: v === 'top' ? undefined : v };
    if (!out.valign) delete out.valign;
    return out;
  });
}

/** Every column the same width, the table as wide as it was but no wider than the text (Distribute Columns). */
export function evenColumns(cols: number[], textW: number): number[] {
  const total = cols.reduce((a, b) => a + b, 0);
  return cols.map(() => Math.floor((Math.min(textW, total) / cols.length) * 100) / 100);
}

/** The columns stretched (or shrunk) together to the width of the text (AutoFit to Window). */
export function fillColumns(cols: number[], textW: number): number[] {
  const total = cols.reduce((a, b) => a + b, 0);
  return total > 0 ? cols.map((w) => (w * textW) / total) : cols.map(() => textW / cols.length);
}

export function setColumnWidth(t: TableData, c: number, w: number): TableData {
  const cols = [...t.cols];
  cols[c] = Math.max(4, w);
  return { ...t, cols };
}

export function setColumnAlign(t: TableData, c: number, a: Justify, rest: Justify = 'center'): TableData {
  const align = defaultAligns(t, rest);
  align[c] = a;
  // the cells of the column take it too
  const rows = t.rows.map((row) => row.map((cell, k) => {
    if (k !== c || (!cell.align && !cell.paras?.some((p) => p.align))) return cell;
    const { align: _, ...rest } = cell;
    // (and its paragraphs, which hold the alignment in a table read from RTF, OpenDocument or an old Word file)
    if (rest.paras) rest.paras = rest.paras.map(({ align: _a, ...p }) => p);
    return rest;
  }));
  return { ...t, align, rows };
}

/** The table's text as rows of plain text (for copying as tab-separated text). */
export function tableText(t: TableData): string[][] {
  return t.rows.map((row) => row.map((cell) => cell.runs.map((r) => r.text).join('')));
}

/** The next cell after (or before) one, row by row, skipping covered cells; null past either end. */
export function nextCell(t: TableData, r: number, c: number, back = false): { r: number; c: number } | null {
  const n = t.cols.length;
  let i = r * n + c;
  for (;;) {
    i += back ? -1 : 1;
    if (i < 0 || i >= t.rows.length * n) return null;
    const rr = Math.floor(i / n), cc = i % n;
    if (!isCovered(t, rr, cc)) return { r: rr, c: cc };
  }
}

/** Join a cell with the one to its right (its text added after a space). */
export function mergeRight(t: TableData, r: number, c: number): TableData {
  if (!canMerge(t, r, c, 'right')) return t;
  const span = spanOf(t, r, c);
  const next = t.rows[r]?.[c + span];
  if (!next) return t;
  const nextSpan = spanOf(t, r, c + span);
  const cell = t.rows[r][c];
  const text = joinText(cell, next, 'space');
  const joined = setSpan(t, r, c, span + nextSpan);
  return { ...joined, rows: joined.rows.map((row, rr) => row.map((x, cc) => (rr === r && cc === c ? withText(x, text) : rr === r && cc === c + span ? { runs: [] } : x))) };
}

/** A table with its columns, row heights, line widths and drawn structures scaled by k (the size of its text is kept). */
export function scaleTableGeometry(t: TableData, k: number): TableData {
  return {
    ...t,
    cols: t.cols.map((w) => w * k),
    rows: t.rows.map((row) => row.map((c) => (c.fig ? { ...c, fig: { w: c.fig.w * k, h: c.fig.h * k } } : c))),
    ...(t.rowH ? { rowH: t.rowH.map((r) => (r ? { ...r, h: r.h * k } : r)) } : {}),
    ...(t.lineW !== undefined ? { lineW: t.lineW * k } : {}),
    ...(t.edges ? { edges: t.edges.map((row) => row.map((e) => ({ left: e.left * k, top: e.top * k, bottom: e.bottom * k, right: e.right * k }))) } : {}),
  };
}

/**
 * The same for a table made bigger or smaller by hand, on its own or in a group: when it grows, its rows grow
 * with it too (`lay`: as it was laid out), so it fills its place; when it shrinks, a row stays as tall as its text.
 */
export function scaleTableByHand(t: TableData, k: number, lay: TableLayout): TableData {
  const out = scaleTableGeometry(t, k);
  if (k <= 1) return out;
  return { ...out, rowH: t.rows.map((_, r) => out.rowH?.[r] ?? { h: (lay.ys[r + 1] - lay.ys[r]) * k }) };
}
