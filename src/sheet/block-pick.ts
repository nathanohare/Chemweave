// The cells of a copied block that are wanted, when not every row and column of its range is:
// the rows and columns shown (rows hidden by a filter, or by hand, stay out of a copy, as in
// Excel), or the blocks of a selection made of several (side by side, or one above the other).

import type { CellBlock } from './workbook';
import type { Range } from './refs';

/**
 * `block` is the copy of `R`; the result holds only the given rows and columns (absolute, in
 * order), joined up. Each cell remembers where it came from (`rowFrom` and `colFrom`), so a
 * formula moves by the distance of its own cell. Formatting kept for whole rows or columns is
 * taken along; blocks of formatting for the empty cells past the rows read are left behind.
 */
export function pickBlock(block: CellBlock, R: Range, rows: number[], cols: number[]): CellBlock {
  const rs = rows.map((r) => r - R.r1), cs = cols.map((c) => c - R.c1);
  const read = rs.filter((i) => i < block.cells.length);
  const grid = <T>(from: (T | undefined)[][] | undefined): (T | undefined)[][] | undefined => from && read.map((i) => cs.map((j) => from[i]?.[j]));
  const out: CellBlock = {
    rows: rows.length,
    cols: cols.length,
    cells: grid(block.cells)!,
    origin: block.origin,
    rowFrom: rs,
    colFrom: cs,
  };
  const shown = grid(block.shown), notes = grid(block.notes);
  if (shown) out.shown = shown;
  if (notes) out.notes = notes;
  if (block.colStyles) out.colStyles = cs.map((j) => block.colStyles![j]);
  if (block.rowStyles) out.rowStyles = rs.map((i) => block.rowStyles![i]);
  // (where the block was copied from, which is not enumerable and so not copied with the rest: a picture in a cell
  // goes along only within its own workbook)
  if (block.from) Object.defineProperty(out, 'from', { value: block.from, enumerable: false });
  return out;
}
