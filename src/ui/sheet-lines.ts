// How far a command on rows, columns or a block of cells reaches. A selection that runs to the end
// of the sheet (a whole column, a whole row, Select All) stops at the cells in use, since the
// million rows beyond hold nothing to change; a selection that ends sooner is used as it is, even
// where it lies below or right of the data.

import { MAX_COLS, MAX_ROWS, type Range } from '../sheet/refs';
import { openShownGroups } from '../sheet/outline';
import type { Sheet } from '../sheet/workbook';

/** The most rows or columns one command sets a size on, hides or shows. */
export const MAX_LINES = 10000;

/** The most cells one command fills, links or types into before it stops and says so. */
export const MAX_CELLS = 500000;

const reaches = (r: Range, kind: 'row' | 'col') => (kind === 'row' ? r.r2 >= MAX_ROWS - 1 : r.c2 >= MAX_COLS - 1);

/**
 * The last row (or column) a command on whole rows or columns acts on: the end of the selection,
 * or, for one that runs to the end of the sheet, one past the last row (column) in use. A selection
 * far longer than that is cut at MAX_LINES lines, but never above the rows (columns) in use.
 */
export function lastLine(r: Range, kind: 'row' | 'col', used: number): number {
  const lo = kind === 'row' ? r.r1 : r.c1, hi = kind === 'row' ? r.r2 : r.c2;
  const end = reaches(r, kind) ? Math.min(hi, Math.max(used, lo) + 1) : hi;
  return Math.min(end, Math.max(used + 1, lo + MAX_LINES - 1));
}

/** Does a command on these rows (columns) stop short of the end of what is selected, short of the sheet's end? */
export function cutShort(r: Range, kind: 'row' | 'col', used: number): boolean {
  const hi = kind === 'row' ? r.r2 : r.c2;
  return !reaches(r, kind) && lastLine(r, kind, used) < hi;
}

/** How many rows (columns) Delete Rows (Delete Columns) takes out: all that are selected, or, for a selection that runs to the end of the sheet, those up to the last in use. */
export function deleteCount(r: Range, kind: 'row' | 'col', used: number): number {
  const lo = kind === 'row' ? r.r1 : r.c1, hi = kind === 'row' ? r.r2 : r.c2;
  return (reaches(r, kind) ? Math.min(hi, Math.max(lo, used)) : hi) - lo + 1;
}

/**
 * The blocks an Insert or Delete of rows (columns) goes by. A whole column selected with Ctrl beside a whole row has every
 * row in it: going by it, Delete Sheet Rows would empty the sheet, so it is left out (and so for rows beside columns).
 */
export function lineAreas(areas: readonly Range[], kind: 'row' | 'col'): readonly Range[] {
  const column = (r: Range) => r.r1 === 0 && reaches(r, 'row'), row = (r: Range) => r.c1 === 0 && reaches(r, 'col');
  const across = (r: Range) => (kind === 'row' ? column(r) && !row(r) : row(r) && !column(r));
  const kept = areas.filter((r) => !across(r));
  return kept.length ? kept : areas;
}

/**
 * The rows (columns) of every block selected with Ctrl, for Insert, Delete and Group: where each run begins and how many it has
 * (as `count` takes of a block), last first, so that changing one doesn't move those still to do. Blocks over the same rows (columns) count once.
 */
export function selectedLines(areas: readonly Range[], kind: 'row' | 'col', count: (r: Range) => number): { at: number; n: number }[] {
  const out: { at: number; n: number }[] = [];
  for (const { at, n } of areas.map((r) => ({ at: kind === 'row' ? r.r1 : r.c1, n: count(r) })).sort((a, b) => a.at - b.at)) {
    const last = out[out.length - 1];
    if (last && at < last.at + last.n) last.n = Math.max(last.n, at + n - last.at); else out.push({ at, n });
  }
  return out.reverse();
}

/**
 * How many rows (columns) Group groups: as deleteCount, but at most MAX_LINES past the cells in use,
 * as each keeps an outline level of its own (a million of them would take minutes to draw and save).
 */
export function groupCount(r: Range, kind: 'row' | 'col', used: number): number {
  const lo = kind === 'row' ? r.r1 : r.c1, hi = kind === 'row' ? r.r2 : r.c2;
  // (a selection that starts past the cells in use and runs to the end of the sheet: as many as there may be, not only its first)
  if (reaches(r, kind) && lo > used) return Math.min(hi - lo + 1, MAX_LINES);
  return Math.min(deleteCount(r, kind, used), Math.max(used - (kind === 'row' ? r.r1 : r.c1) + 1, MAX_LINES));
}

/** A block as far as its cells go: a side that runs to the end of the sheet stops at the cells in use. */
export function usedPart(r: Range, lastRow: number, lastCol: number): Range {
  return {
    r1: r.r1, c1: r.c1,
    r2: r.r2 >= MAX_ROWS - 1 ? Math.min(r.r2, Math.max(lastRow, r.r1)) : r.r2,
    c2: r.c2 >= MAX_COLS - 1 ? Math.min(r.c2, Math.max(lastCol, r.c1)) : r.c2,
  };
}

/**
 * Give whole columns or rows ([first, last] of each block) a size, as in Excel: 0 hides them, and they
 * have the size they had when they are shown; any other size shows hidden ones, but not rows a filter leaves out.
 */
export function sizeLines(s: Sheet, kind: 'col' | 'row', lines: [number, number][], px: number): void {
  const shut = Math.round(px) === 0, out = kind === 'row' && !shut ? s.filteredOut() : null;
  for (const [from, to] of lines) for (let i = from; i <= to; i++) {
    if (kind === 'col') {
      if (!shut) s.setColWidth(i, px);
      if (s.hiddenCols.has(i) !== shut) s.setColHidden(i, shut);
    } else {
      if (!shut) s.setRowHeight(i, px);
      if (s.hiddenRows.has(i) !== shut && !out?.(i)) s.setRowHidden(i, shut);
    }
  }
  // (a folded group whose rows show now isn't folded any more)
  if (!shut) openShownGroups(s, kind);
}
