// Empty cells with only a format, read from an Excel file. Excel writes one for each cell of a
// block that was formatted, however large; a sheet with many of them keeps the large blocks they
// make as formatted blocks (RangeStyle), not a cell each, so a block of a million formatted empty
// cells opens without a million cells.

import { SMALL_BLOCK, type CellStyle, type RangeStyle, type Sheet } from '../sheet/workbook';
import type { Range } from '../sheet/refs';

/** Blocks at least this large are kept as blocks (smaller ones are cells, as for a sheet with few). */
const MIN_BLOCK = 1000;
/** The plain look (no format of its own, in a formatted column), the same for every such cell. */
const PLAIN: CellStyle = {};

export class BlankBlocks {
  private count = 0;
  private ids = new Map<CellStyle, number>();
  /** Blocks still growing down, by their columns and format. */
  private open = new Map<string, RangeStyle>();
  private done: RangeStyle[] = [];
  /** The cells side by side in the row being read. */
  private run: { r: number; c1: number; c2: number; style: CellStyle } | null = null;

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
    if (o) this.done.push(o);
    this.open.set(key, { range: { r1: run.r, c1: run.c1, r2: run.r, c2: run.c2 }, style: run.style });
  }

  /** Put them in the sheet: as cells, or (when there are more than SMALL_BLOCK) large blocks as formatted blocks. */
  finish(s: Sheet): void {
    this.flush();
    const many = this.count > SMALL_BLOCK;
    const kept: RangeStyle[] = [];
    const area = (R: Range) => (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);
    for (const b of [...this.done, ...this.open.values()]) {
      if (many && area(b.range) >= MIN_BLOCK) { kept.push(b); continue; }
      for (let r = b.range.r1; r <= b.range.r2; r++) for (let c = b.range.c1; c <= b.range.c2; c++) s.setCell(r, c, { style: b.style });
    }
    if (kept.length) s.setRangeStyles([...s.rangeStyles, ...kept]);
    this.done = [];
    this.open.clear();
    this.count = 0;
  }
}
