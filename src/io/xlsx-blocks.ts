// Empty cells with only a format, read from an Excel file. Excel writes one for each cell of a
// block that was formatted; a sheet with many of them keeps the large blocks they
// make as formatted blocks (RangeStyle), not a cell each, so a block of a million formatted empty
// cells opens without a million cells.

import { SMALL_BLOCK, type CellStyle, type RangeStyle, type Sheet } from '../sheet/workbook';
import { keyOf, MAX_COLS, type Range } from '../sheet/refs';

/** Blocks at least this large are kept as blocks (smaller ones are cells, as for a sheet with few). */
const MIN_BLOCK = 1000;
/** Formatted empty cells this near the sheet's last column are kept as blocks, up to so many of them (each is looked through for a cell's format). */
const NEAR_LAST = 100, MAX_EDGES = 1000;
/** The plain look (no format of its own, in a formatted column), the same for every such cell. */
const PLAIN: CellStyle = {};

/** What is left of the separate runs of cells, and of the cells, that may be kept (one count for all of a workbook's sheets). */
export interface BlankRoom { pieces: number; cells: number }

export class BlankBlocks {
  private count = 0;
  /** Cells whose format there was no room for. */
  private left = 0;
  private ids = new Map<CellStyle, number>();
  /** Blocks still growing down, by their columns and format. */
  private open = new Map<string, RangeStyle>();
  private done: RangeStyle[] = [];
  /** The cells side by side in the row being read. */
  private run: { r: number; c1: number; c2: number; style: CellStyle } | null = null;

  constructor(private room: BlankRoom = { pieces: Infinity, cells: Infinity }) {}

  /** An empty cell with this format (the same object for the same format), in the file's order: by rows, then columns. */
  add(r: number, c: number, cellStyle: CellStyle): void {
    this.count++;
    const style = Object.keys(cellStyle).length ? cellStyle : PLAIN;
    const run = this.run;
    if (run && run.r === r && run.c2 === c - 1 && run.style === style) { run.c2 = c; return; }
    this.flush();
    this.run = { r, c1: c, c2: c, style };
  }

  private flush(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    let id = this.ids.get(run.style);
    if (id === undefined) this.ids.set(run.style, (id = this.ids.size));
    const key = `${run.c1},${run.c2},${id}`;
    const o = this.open.get(key);
    if (o && o.range.r2 === run.r - 1) { o.range.r2 = run.r; return; }
    if (this.room.pieces <= 0) { this.left += run.c2 - run.c1 + 1; return; }
    this.room.pieces--;
    if (o) this.done.push(o);
    this.open.set(key, { range: { r1: run.r, c1: run.c1, r2: run.r, c2: run.c2 }, style: run.style });
  }

  /** Put them in the sheet: as cells, or (when there are more than SMALL_BLOCK) large blocks as formatted blocks. Gives how many cells' formats there was no room for. */
  finish(s: Sheet): number {
    this.flush();
    const many = this.count > SMALL_BLOCK;
    const kept: RangeStyle[] = [];
    const area = (R: Range) => (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);
    const pieces = [...this.done, ...this.open.values()];
    // (with only so much room, the first ones in the sheet are kept)
    if (this.room.cells !== Infinity) pieces.sort((a, b) => a.range.r1 - b.range.r1 || a.range.c1 - b.range.c1);
    for (const b of pieces) {
      // (and those at the sheet's far right, as the right edge of a border round all of it: as cells they would make the sheet in use that far)
      if ((many && area(b.range) >= MIN_BLOCK) || (b.range.c2 >= MAX_COLS - NEAR_LAST && kept.length < MAX_EDGES)) { kept.push(b); continue; }
      if (area(b.range) > this.room.cells) { this.left += area(b.range); continue; }
      this.room.cells -= area(b.range);
      for (let r = b.range.r1; r <= b.range.r2; r++) for (let c = b.range.c1; c <= b.range.c2; c++) {
        // (a cell a damaged file has twice, once with a value: the value stays)
        if (s.cells.get(keyOf(r, c))?.input === undefined) s.setCell(r, c, { style: b.style });
      }
    }
    if (kept.length) s.setRangeStyles([...s.rangeStyles, ...kept]);
    this.done = [];
    this.open.clear();
    this.count = 0;
    const left = this.left;
    this.left = 0;
    return left;
  }
}

/**
 * How a sheet's formatted blocks go into an Excel file. Excel keeps a format for an empty cell
 * three ways: on the cell (c with s, ECMA-376 part 1, 18.3.1.4), on its row (row s with
 * customFormat, 18.3.1.73) or on its column (col style, 18.3.1.13), the row's showing over the
 * column's. A block across most of the sheet's columns goes on its rows, one down most of its rows
 * on its columns, and a cell is written only where what Excel would show from its row and column
 * isn't what the cell shows here: so a block from B2 to the end of the sheet is a style on columns
 * B to XFD and the cells of row 1 beside it, not a cell for each of its 17 billion cells.
 */
export interface BlockPlan {
  /** Each column's style (the format's number), where it has one. */
  cols: Map<number, number>;
  /** Rows given a style for a block across them (sorted, not overlapping): over their own formatting. */
  rowBands: { r1: number; r2: number; xf: number }[];
  /** The empty cells written with a format, by row: [first column, last column, format number], in column order. */
  cells: Map<number, [number, number, number][]>;
}

/**
 * For each start (in increasing order), the last of `items` (the one on top) over it, from r1 to
 * r2; undefined where none is. In one pass with a heap, not a look through every item for each start.
 */
function topsAt<T extends { r1: number; r2: number }>(items: T[], starts: number[]): (T | undefined)[] {
  const byStart = items.map((_, i) => i).sort((x, y) => items[x].r1 - items[y].r1);
  // (a heap of the items begun, the one latest in `items` first)
  const heap: number[] = [];
  const push = (i: number) => {
    let k = heap.push(i) - 1;
    while (k > 0) { const up = (k - 1) >> 1; if (heap[up] >= heap[k]) break; [heap[up], heap[k]] = [heap[k], heap[up]]; k = up; }
  };
  const pop = () => {
    const last = heap.pop()!;
    if (!heap.length) return;
    heap[0] = last;
    for (let k = 0; ;) {
      const l = 2 * k + 1, r = l + 1;
      let big = k;
      if (l < heap.length && heap[l] > heap[big]) big = l;
      if (r < heap.length && heap[r] > heap[big]) big = r;
      if (big === k) break;
      [heap[big], heap[k]] = [heap[k], heap[big]];
      k = big;
    }
  };
  const out: (T | undefined)[] = [];
  let p = 0;
  for (const at of starts) {
    while (p < byStart.length && items[byStart[p]].r1 <= at) push(byStart[p++]);
    // (one ended above this start no longer covers it, nor any start after it)
    while (heap.length && items[heap[0]].r2 < at) pop();
    out.push(heap.length ? items[heap[0]] : undefined);
  }
  return out;
}

/** The plan for a sheet's blocks, over its rows' and columns' own formatting; `xf` gives a format's number. */
export function planBlocks(
  blocks: RangeStyle[], rowStyles: Map<number, CellStyle>, colStyles: Map<number, CellStyle>,
  xf: (st: CellStyle) => number, maxRows: number, maxCols: number,
): BlockPlan {
  const list = blocks.map((b) => ({ r1: b.range.r1, c1: b.range.c1, r2: Math.min(b.range.r2, maxRows - 1), c2: Math.min(b.range.c2, maxCols - 1), style: b.style }))
    .filter((b) => b.r1 <= b.r2 && b.c1 <= b.c2);
  const cols = new Map<number, number>();
  const cells = new Map<number, [number, number, number][]>();
  // (each format's number looked up once: blocks are looked at once for each band of columns)
  const xfs = new Map<CellStyle, number>();
  const xfOf = (st: CellStyle | undefined) => {
    if (!st) return 0;
    let n = xfs.get(st);
    if (n === undefined) xfs.set(st, (n = xf(st)));
    return n;
  };

  // rows: a block goes on its rows when that writes fewer cells than on its columns, or cell by cell
  const wide = list.filter((b) => {
    const h = b.r2 - b.r1 + 1, w = b.c2 - b.c1 + 1;
    const rowCost = h * (1 + maxCols - w);
    return rowCost < h * w && rowCost < (maxRows - h) * w;
  });
  const rowBands: BlockPlan['rowBands'] = [];
  if (wide.length) {
    const cuts = [...new Set(wide.flatMap((b) => [b.r1, b.r2 + 1]))].sort((a, b) => a - b);
    const tops = topsAt(wide, cuts.slice(0, -1));
    for (let i = 0; i + 1 < cuts.length; i++) {
      const ra = cuts[i], rb = cuts[i + 1] - 1;
      const top = tops[i];
      if (!top) continue;
      const n = xfOf(top.style), last = rowBands[rowBands.length - 1];
      if (last && last.r2 === ra - 1 && last.xf === n) last.r2 = rb;
      else rowBands.push({ r1: ra, r2: rb, xf: n });
    }
  }
  const styledRows = [...rowStyles.keys()].filter((r) => r >= 0 && r < maxRows).sort((a, b) => a - b);
  /** The rows with their own formatting from ra to rb. */
  const styledIn = (ra: number, rb: number) => {
    let lo = 0, hi = styledRows.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (styledRows[m] < ra) lo = m + 1; else hi = m; }
    const out: number[] = [];
    for (let i = lo; i < styledRows.length && styledRows[i] <= rb; i++) out.push(styledRows[i]);
    return out;
  };
  const put = (r: number, ca: number, cb: number, n: number) => {
    const row = cells.get(r);
    const last = row?.[row.length - 1];
    if (last && last[1] === ca - 1 && last[2] === n) last[1] = cb;
    else if (row) row.push([ca, cb, n]);
    else cells.set(r, [[ca, cb, n]]);
  };
  /** Cells in rows ra..rb but those in `skip` (sorted), over columns ca..cb. */
  const putRows = (ra: number, rb: number, skip: number[], ca: number, cb: number, n: number) => {
    let r = ra;
    for (const s of [...skip, rb + 1]) { for (; r < s; r++) put(r, ca, cb, n); r = s + 1; }
  };

  // columns: in bands the same blocks cover, with the same column formatting
  const colCuts = new Set<number>([0, maxCols]);
  for (const b of list) { colCuts.add(b.c1); colCuts.add(b.c2 + 1); }
  for (const c of colStyles.keys()) if (c >= 0 && c < maxCols) { colCuts.add(c); colCuts.add(c + 1); }
  const cutList = [...colCuts].sort((a, b) => a - b);
  // (the blocks over each band, kept as the bands are gone through left to right, in their order)
  const byC1 = list.map((_, k) => k).sort((x, y) => list[x].c1 - list[y].c1);
  let nextBlock = 0;
  let active: number[] = [];
  for (let i = 0; i + 1 < cutList.length; i++) {
    const ca = cutList[i], cb = cutList[i + 1] - 1;
    let changed = false;
    const kept = active.filter((k) => list[k].c2 >= ca);
    if (kept.length !== active.length) { active = kept; changed = true; }
    while (nextBlock < byC1.length && list[byC1[nextBlock]].c1 <= ca) { const k = byC1[nextBlock++]; if (list[k].c2 >= ca) { active.push(k); changed = true; } }
    if (changed) active.sort((x, y) => x - y);
    const over = active.map((k) => list[k]);
    const colOwn = xfOf(colStyles.get(ca));
    if (!over.length && !rowBands.length) { if (colOwn) for (let c = ca; c <= cb; c++) cols.set(c, colOwn); continue; }
    // the rows in pieces with the same block on top (or none), in the same band of rows (or none)
    const rowCuts = new Set<number>([0, maxRows]);
    for (const b of over) { rowCuts.add(b.r1); rowCuts.add(b.r2 + 1); }
    for (const b of rowBands) { rowCuts.add(b.r1); rowCuts.add(b.r2 + 1); }
    const rc = [...rowCuts].sort((a, b) => a - b);
    const pieces: { ra: number; rb: number; top?: number; band?: number }[] = [];
    const tops = topsAt(over, rc.slice(0, -1));
    let bi = 0;
    for (let j = 0; j + 1 < rc.length; j++) {
      const ra = rc[j], rb = rc[j + 1] - 1;
      const topBlock = tops[j];
      const top = topBlock ? xfOf(topBlock.style) : undefined;
      while (bi < rowBands.length && rowBands[bi].r2 < ra) bi++;
      const band = bi < rowBands.length && rowBands[bi].r1 <= ra ? rowBands[bi].xf : undefined;
      pieces.push({ ra, rb, top, band });
    }
    // the columns' style: what most of their rows outside the bands show
    const tally = new Map<number, number>([[colOwn, 0]]);
    for (const p of pieces) if (p.band === undefined) { const n = p.top ?? colOwn; tally.set(n, (tally.get(n) ?? 0) + p.rb - p.ra + 1); }
    let colOut = colOwn;
    for (const [n, count] of tally) if (count > tally.get(colOut)!) colOut = n;
    if (colOut) for (let c = ca; c <= cb; c++) cols.set(c, colOut);
    // and the cells where what Excel shows from the row and column isn't what shows here
    for (const p of pieces) {
      const styled = styledIn(p.ra, p.rb);
      if (p.band !== undefined) {
        // (Excel shows the band's style; here the block on top, else the row's or column's own)
        if (p.top !== undefined) { if (p.top !== p.band) putRows(p.ra, p.rb, [], ca, cb, p.top); continue; }
        if (colOwn !== p.band) putRows(p.ra, p.rb, styled, ca, cb, colOwn);
        for (const r of styled) { const n = xfOf(rowStyles.get(r)); if (n !== p.band) put(r, ca, cb, n); }
        continue;
      }
      // (a row with its own formatting shows it in Excel; here a block over it shows)
      if (p.top !== undefined) for (const r of styled) if (xfOf(rowStyles.get(r)) !== p.top) put(r, ca, cb, p.top);
      const shown = p.top ?? colOwn;
      if (shown !== colOut) putRows(p.ra, p.rb, styled, ca, cb, shown);
    }
  }
  // (each row's cells in column order)
  for (const row of cells.values()) row.sort((a, b) => a[0] - b[0]);
  return { cols, rowBands, cells };
}
