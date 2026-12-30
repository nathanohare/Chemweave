// Text too long for its cell runs on over the empty cells beside it, as in Excel: to its right, or to its left or
// both ways when it is set to the right or centered. The grid draws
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

/**
 * Which way a cell's text runs on where the cells beside it are empty: 'left' (set to the left, so over those to its right),
 * 'right' (over those to its left) or 'center' (both ways), as in Excel. Null for what stays in its cell: a number, wrapped,
 * turned or merged text, a structure.
 */
export function runsAs(s: Sheet, r: number, c: number): 'left' | 'center' | 'right' | null {
  const v = s.values.get(keyOf(r, c));
  if (typeof v !== 'string' || !v || s.cell(r, c)?.structure || s.mergeAt(r, c)) return null;
  const st = s.shownStyleAt(r, c), align = st?.align ?? formatValue(v, st?.numFmt).align;
  if (st?.wrap || st?.rotate || (align !== 'left' && align !== 'center' && align !== 'right')) return null;
  return s.condLook(r, c)?.hideValue ? null : align;
}

/** Is it text set to the left that would run on over the next cells if they are empty? */
export const canRunOn = (s: Sheet, r: number, c: number): boolean => runsAs(s, r, c) === 'left';

/**
 * The columns a cell's text reaches over: its own when it fits or stays in its cell. `after`: the last column taken by another
 * text already, which this one doesn't run over. A hidden column has none of it: it is reached only on the way to one that shows.
 */
export function textSpan(s: Sheet, r: number, c: number, colW: (c: number) => number, textWidth: TextWidth, after = -1): { c1: number; c2: number } {
  const out = { c1: c, c2: c };
  const right = c + 1 < MAX_COLS && freeForText(s, r, c + 1), left = c - 1 > after && freeForText(s, r, c - 1);
  if (!right && !left) return out;
  const as = runsAs(s, r, c);
  if (!as || (as === 'left' && !right) || (as === 'right' && !left)) return out;
  // (what doesn't fit: on the one side, or half of it on each)
  const over = (textWidth(r, c) - colW(c)) / (as === 'center' ? 2 : 1);
  if (as !== 'right') for (let k = c + 1, have = 0; have < over && k < MAX_COLS && k <= c + MOST && freeForText(s, r, k); k++) if (colW(k) > 0) { have += colW(k); out.c2 = k; }
  if (as !== 'left') for (let k = c - 1, have = 0; have < over && k > after && k >= Math.max(0, c - MOST) && freeForText(s, r, k); k--) if (colW(k) > 0) { have += colW(k); out.c1 = k; }
  return out;
}

/** The last column a cell's text reaches (its own when it fits, or can't run on). */
export const textRun = (s: Sheet, r: number, c: number, colW: (c: number) => number, textWidth: TextWidth): number => textSpan(s, r, c, colW, textWidth).c2;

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
  if (!out) return out;
  // (a merged block is chosen whole, though only its first cell is in use)
  // (and an empty one that this takes a part of: again while the cells grow. bounded: 50 rounds, blocks past that one after another are cut)
  for (let round = 0, grew = true; grew && round < 50; round++) {
    const { r2: down, c2: over } = out;
    for (const m of s.merges) if (m.r1 <= down && m.r2 >= out.r1 && m.c1 <= over && m.c2 >= out.c1) { out.r2 = Math.min(R.r2, Math.max(out.r2, m.r2)); out.c2 = Math.min(R.c2, Math.max(out.c2, m.c2)); }
    grew = out.r2 > down || out.c2 > over;
  }
  if (out.c2 >= R.c2) return out;
  const colW = (c: number) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W);
  let c2 = out.c2;
  for (const [r, c] of lastTexts(s)) if (r >= out.r1 && r <= out.r2 && c >= R.c1 && c <= R.c2 && !s.hiddenRows.has(r)) c2 = Math.max(c2, textRun(s, r, c, colW, textWidth));
  return { ...out, c2: Math.min(c2, R.c2) };
}
