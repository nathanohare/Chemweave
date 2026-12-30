// Enter and Tab in a selected block: the next cell that shows, past hidden rows and columns and the
// inside of merged cells. A whole hidden row or column, or a merge a million rows tall, is one step.

import type { Range } from '../sheet/refs';

/** What of a sheet shows. */
export interface Shown {
  rowShut(row: number): boolean;
  colShut(col: number): boolean;
  mergeAt(row: number, col: number): Range | undefined;
}

/** How a block's cells are gone through: along its rows (`down` false) or down its columns, each place a number from 0. */
export interface Way { box: Range; down: boolean }
/** How many cells one line of it has, and how many cells there are. */
export const wayLine = ({ box, down }: Way): number => (down ? box.r2 - box.r1 : box.c2 - box.c1) + 1;
export const waySize = (w: Way): number => wayLine(w) * ((w.down ? w.box.c2 - w.box.c1 : w.box.r2 - w.box.r1) + 1);
export const wayPlace = (w: Way, r: number, c: number): number => (w.down ? (c - w.box.c1) * wayLine(w) + r - w.box.r1 : (r - w.box.r1) * wayLine(w) + c - w.box.c1);
export function wayCell(w: Way, i: number): { r: number; c: number } {
  const n = wayLine(w), line = Math.floor(i / n), a = i % n;
  return w.down ? { r: w.box.r1 + a, c: w.box.c1 + line } : { r: w.box.r1 + line, c: w.box.c1 + a };
}

/** The first place that shows from `i` on (`dir` 1) or back (-1); -1 or the number of cells when none does. */
export function nextShown(s: Shown, w: Way, i: number, dir: 1 | -1): number {
  const { box, down } = w, n = wayLine(w), size = waySize(w), none = dir > 0 ? size : -1;
  const lineShut = (k: number) => (down ? s.colShut(box.c1 + k) : s.rowShut(box.r1 + k));
  const alongShut = (a: number) => (down ? s.rowShut(box.r1 + a) : s.colShut(box.c1 + a));
  let open: boolean | undefined;
  while (i >= 0 && i < size) { // bounded: i goes one way only
    const line = Math.floor(i / n), a = i % n;
    if (lineShut(line)) { i = dir > 0 ? (line + 1) * n : line * n - 1; continue; }
    if (alongShut(a)) {
      // (nothing shows along any line: the whole block is hidden)
      if (open === undefined) { open = false; for (let k = 0; k < n && !open; k++) open = !alongShut(k); }
      if (!open) return none;
      i += dir;
      continue;
    }
    const { r, c } = wayCell(w, i), m = s.mergeAt(r, c);
    if (!m || (m.r1 === r && m.c1 === c)) return i;
    const from = (down ? m.r1 - box.r1 : m.c1 - box.c1), to = (down ? m.r2 - box.r1 : m.c2 - box.c1);
    if (dir > 0) i = line * n + Math.min(n - 1, to) + 1;
    // (going back, the merge's own first cell shows)
    else if (from >= 0 && (down ? m.c1 === c : m.r1 === r)) i = line * n + from;
    else i = line * n + Math.max(0, from) - 1;
  }
  return none;
}
