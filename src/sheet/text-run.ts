// Text too long for its cell runs on over the empty cells to its right, as in Excel. The grid draws
// it that way (ui/sheet-view.ts drawText); here is which cells do and how far, for printing.

import type { Sheet } from './workbook';
import { MAX_COLS, colOf, keyOf, rowOf, type Range } from './refs';
import { DEFAULT_COL_W } from './layout';
import { formatValue } from './numfmt';

/** How wide a cell's text is on one line, with the space at its sides, in pixels at 100%. */
export type TextWidth = (row: number, col: number) => number;

/** The most columns text runs over (as the grid draws it). */
const MOST = 60;

/** Is a cell empty, so text beside it may run over it? (One with a formula isn't, even where it gives "", as in Excel.) */
export function freeForText(s: Sheet, r: number, c: number): boolean {
  const v = s.values.get(keyOf(r, c));
  return (v === undefined || v === null || v === '') && !s.cell(r, c)?.structure && !s.mergeAt(r, c) && !s.effectiveInput(r, c) && !s.spillOwner.has(keyOf(r, c));
}

/** Is it text that would run on over the next cells if they are empty: not a number, wrapped, turned, merged, centered or set to the right? */
export function canRunOn(s: Sheet, r: number, c: number): boolean {
  const v = s.values.get(keyOf(r, c));
  if (typeof v !== 'string' || !v || s.cell(r, c)?.structure || s.mergeAt(r, c)) return false;
  const st = s.shownStyleAt(r, c);
  if (st?.wrap || st?.rotate || (st?.align ?? formatValue(v, st?.numFmt).align) !== 'left') return false;
  return !s.condLook(r, c)?.hideValue;
}

/** The last column a cell's text reaches (its own when it fits, or can't run on). */
export function textRun(s: Sheet, r: number, c: number, colW: (c: number) => number, textWidth: TextWidth): number {
  if (c + 1 >= MAX_COLS || !freeForText(s, r, c + 1) || !canRunOn(s, r, c)) return c;
  const want = textWidth(r, c);
  let have = colW(c), last = c;
  for (let k = c + 1; have < want && k < MAX_COLS && k <= c + MOST && freeForText(s, r, k); k++) { have += colW(k); last = k; }
  return last;
}

/** Each row's last filled cell, where it holds text: row and column. */
export function lastTexts(s: Sheet): [number, number][] {
  const last = new Map<number, number>();
  for (const [k, v] of s.values) {
    if (v === null || v === '') continue;
    const r = rowOf(k), c = colOf(k);
    if (c > (last.get(r) ?? -1)) last.set(r, c);
  }
  return [...last].filter(([r, c]) => typeof s.values.get(keyOf(r, c)) === 'string');
}

/** The part of some chosen cells that prints: as far as the sheet is in use, and on over the chosen cells its text runs over. Null when nothing is. */
export function chosenCells(s: Sheet, R: Range, textWidth: TextWidth): Range | null {
  const out = s.clip(R);
  if (!out || out.c2 >= R.c2) return out;
  const colW = (c: number) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W);
  let c2 = out.c2;
  for (const [r, c] of lastTexts(s)) if (r >= out.r1 && r <= out.r2 && c >= R.c1 && c <= R.c2 && !s.hiddenRows.has(r)) c2 = Math.max(c2, textRun(s, r, c, colW, textWidth));
  return { ...out, c2: Math.min(c2, R.c2) };
}
