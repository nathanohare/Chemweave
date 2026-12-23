// Sizes in the grid, in pixels at 100% zoom (96 to the inch, as Excel counts them), and where a
// structure sits in its cell. Shared by the grid on screen and by Excel files, so a structure
// fills the same space in both.

import type { Chart } from './chart';
import type { Sheet } from './workbook';

/** The widest column and highest row read from a file, in pixels: more is from a damaged one. */
export const MAX_LINE_PX = 10_000;
export const DEFAULT_COL_W = 64;
/**
 * A row's height when nothing sets it: 22 px (16.5 pt), a little taller than Excel's 20 px so
 * subscripts (K₂CO₃, Pd(PPh₃)₄) aren't cut off at the bottom of the cell (maintainer, 2026-11-21).
 * Saved to Excel as the sheet's default row height, so the rows are the same height there.
 */
export const DEFAULT_ROW_H = 22;
/** Pixels per point for structures in cells at 100% zoom. */
export const STRUCTURE_SCALE = 1;
/** Space between a structure and its cell's edges. */
export const STRUCTURE_PAD = 4;
/** Rows never grow taller than this to fit a structure (a taller row can still be set by hand). */
export const MAX_AUTO_ROW = 260;

/** The height a row needs for a structure (its size in points) in a column `colW` pixels wide. */
export function structureHeight(box: { w: number; h: number }, colW: number): number {
  const k = Math.min(1, (colW - 2 * STRUCTURE_PAD) / Math.max(1, box.w * STRUCTURE_SCALE));
  return box.h * STRUCTURE_SCALE * k + 2 * STRUCTURE_PAD;
}

/**
 * Where a structure (its size in points) is drawn in a cell: shrunk to fit if it must, never
 * enlarged, placed by the cell's alignment (centred both ways unless set). `k` is pixels per point.
 */
export function structurePlace(
  box: { w: number; h: number },
  cell: { x: number; y: number; w: number; h: number },
  align?: 'left' | 'center' | 'right',
  valign?: 'top' | 'middle' | 'bottom',
  zoom = 1,
): { x: number; y: number; w: number; h: number; k: number } {
  const pad = STRUCTURE_PAD * zoom;
  const natW = box.w * STRUCTURE_SCALE * zoom, natH = box.h * STRUCTURE_SCALE * zoom;
  const fit = Math.max(0, Math.min(1, (cell.w - 2 * pad) / Math.max(1, natW), (cell.h - 2 * pad) / Math.max(1, natH)));
  const w = natW * fit, h = natH * fit;
  const x = align === 'left' ? cell.x + pad : align === 'right' ? cell.x + cell.w - pad - w : cell.x + (cell.w - w) / 2;
  const y = valign === 'top' ? cell.y + pad : valign === 'bottom' ? cell.y + cell.h - pad - h : cell.y + (cell.h - h) / 2;
  return { x, y, w, h, k: STRUCTURE_SCALE * zoom * fit };
}

/** Where rows or columns start along a sheet, from the sizes that differ from the standard one (0 for a hidden one). */
class SheetLine {
  private keys: number[];
  constructor(private def: number, private sizes: Map<number, number>) {
    this.keys = [...sizes.keys()].sort((a, b) => a - b);
  }
  pos(i: number): number {
    let p = i * this.def;
    for (const k of this.keys) { if (k >= i) break; p += this.sizes.get(k)! - this.def; }
    return p;
  }
  /** The row or column a position falls in. */
  at(p: number): number {
    let start = 0, i = 0;
    for (const k of this.keys) {
      // (the standard ones before this one)
      const run = k - i;
      if (p < start + run * this.def) return i + Math.floor((p - start) / this.def);
      start += run * this.def;
      const s = this.sizes.get(k)!;
      if (p < start + s) return k;
      start += s;
      i = k + 1;
    }
    return i + Math.floor((p - start) / this.def);
  }
}

/**
 * A new chart moved down below any chart of `sheet` it would cover, placed by that sheet's own
 * column widths and row heights (`autoRows`: the heights rows take to fit their structures and
 * text), at 100%: for a sheet that isn't the one showing, or with `widths`, the column widths the
 * same command is about to set (an Isotope Pattern table's), so the chart is placed by those.
 */
export function clearOfChartsOn(c: Chart, sheet: Pick<Sheet, 'charts' | 'colWidths' | 'rowHeights' | 'hiddenRows' | 'hiddenCols' | 'fittedRows'>, autoRows: Map<number, number> = new Map(), widths?: Map<number, number>): Chart {
  const cw = new Map([...sheet.colWidths, ...(widths ?? [])]);
  for (const k of sheet.hiddenCols.keys()) cw.set(k, 0);
  const rh = new Map<number, number>([...sheet.fittedRows, ...autoRows, ...sheet.rowHeights]);
  for (const k of sheet.hiddenRows.keys()) rh.set(k, 0);
  const cols = new SheetLine(DEFAULT_COL_W, cw), rows = new SheetLine(DEFAULT_ROW_H, rh);
  const box = (o: Pick<Chart, 'at' | 'w' | 'h'>) => ({ x: cols.pos(o.at.col) + o.at.dx, y: rows.pos(o.at.row) + o.at.dy, w: o.w, h: o.h });
  const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  let cur = c;
  for (let k = 0; k < 50; k++) {
    const b = box(cur);
    const hit = sheet.charts.find((o) => o.id !== cur.id && overlap(b, box(o)));
    if (!hit) break;
    const ob = box(hit);
    const y = ob.y + ob.h + 12, row = rows.at(y);
    cur = { ...cur, at: { ...cur.at, row, dy: Math.max(0, y - rows.pos(row)) } };
  }
  return cur;
}
