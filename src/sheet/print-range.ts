// What of a sheet prints and how it is cut into pages: the print area, or everything in use
// (cells, and the charts and objects floating over them), cut by the sheet's page setup.

import type { Sheet } from './workbook';
import { colOf, rowOf, type Range } from './refs';
import { cellHoldsContent } from './cell-holds';
import { lastTexts, textRun, type TextWidth } from './text-run';
import { paginate, Pagination, PaperName, SheetSizes } from './page-setup';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from './layout';

/** Column widths and row heights in pixels at 100%, hidden ones 0 (`autoRow`: rows grown to fit their structures). */
export function sheetSizes(s: Sheet, autoRow?: (r: number) => number | undefined): SheetSizes {
  return {
    colW: (c) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W),
    rowH: (r) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? autoRow?.(r) ?? DEFAULT_ROW_H),
  };
}

/** The cell an x (or y) position in pixels falls in. */
function indexAt(px: number, size: (i: number) => number): number {
  let i = 0, at = 0;
  while (i < 100000 && at + size(i) <= px) { at += size(i); i++; }
  return i;
}

/**
 * The cells that print: down to the last row and across to the last column with something to see
 * in it, as Excel prints. An empty cell counts when it shows a fill or a border; one with only a
 * font, a size or a number format of its own does not.
 */
export function printedCells(s: Sheet): Range | null {
  let r2 = -1, c2 = -1;
  const reach = (row: number, col: number) => { if (row > r2) r2 = row; if (col > c2) c2 = col; };
  for (const k of s.values.keys()) reach(rowOf(k), colOf(k));
  for (const [k, c] of s.cells) {
    const row = rowOf(k), col = colOf(k);
    if (row <= r2 && col <= c2) continue;
    if (cellHoldsContent(c)) { reach(row, col); continue; }
    const st = s.shownStyleAt(row, col);
    if (st?.fill || Object.values(st?.borders ?? {}).some(Boolean)) reach(row, col);
  }
  // (a merged block with something in it to its far edge, and a cell with a sparkline)
  for (const m of s.merges) if (cellHoldsContent(s.cell(m.r1, m.c1))) reach(m.r2, m.c2);
  for (const g of s.sparklines) for (const it of g.items) reach(it.row, it.col);
  return r2 < 0 ? null : { r1: 0, c1: 0, r2, c2 };
}

/**
 * Everything in use: the cells, stretched to take in the charts and objects and, with `textWidth`,
 * the empty columns that text too long for the last filled column runs over (Excel prints those
 * too). Null for an empty sheet.
 */
export function printedRange(s: Sheet, sizes: SheetSizes, textWidth?: TextWidth): Range | null {
  let R: Range | null = printedCells(s);
  const floats = [...s.charts, ...s.objects];
  for (const f of floats) {
    let x = f.at.dx, y = f.at.dy;
    for (let c = 0; c < f.at.col; c++) x += sizes.colW(c);
    for (let r = 0; r < f.at.row; r++) y += sizes.rowH(r);
    // (a rotated one reaches as far as its corners do)
    const a = ((('rot' in f && f.rot) || 0) * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
    const w = f.w * cos + f.h * sin, h = f.w * sin + f.h * cos;
    const c2 = indexAt(Math.max(0, x + (f.w + w) / 2 - 1), sizes.colW), r2 = indexAt(Math.max(0, y + (f.h + h) / 2 - 1), sizes.rowH);
    R = R ? { r1: 0, c1: 0, r2: Math.max(R.r2, r2), c2: Math.max(R.c2, c2) } : { r1: 0, c1: 0, r2, c2 };
  }
  if (R && textWidth) {
    let c2 = R.c2;
    // (only a row's last filled cell can run on past the others)
    for (const [r, c] of lastTexts(s)) if (sizes.rowH(r) > 0 && sizes.colW(c) > 0) c2 = Math.max(c2, textRun(s, r, c, sizes.colW, textWidth));
    if (c2 > R.c2) R = { ...R, c2 };
  }
  return R;
}

/** The sheet's pages as it would print. */
export function sheetPages(s: Sheet, sizes: SheetSizes, paper: PaperName = 'letter', textWidth?: TextWidth): Pagination {
  return paginate(s.pageSetup, sizes, printedRange(s, sizes, textWidth), paper);
}
