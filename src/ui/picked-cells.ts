// What is selected, for the commands that treat one cell differently from a block. Clicking a
// merged cell selects its whole merge, which is still one cell to the person who clicked it.

import type { Sheet } from '../sheet/workbook';
import { sameRange, type Range } from '../sheet/refs';

/** The cells selected; a merged cell selected on its own is its first cell. */
export function pickedCells(s: Sheet, R: Range): Range {
  const one = R.r1 === R.r2 && R.c1 === R.c2;
  return !one && s.merges.some((m) => sameRange(m, R)) ? { r1: R.r1, c1: R.c1, r2: R.r1, c2: R.c1 } : R;
}
