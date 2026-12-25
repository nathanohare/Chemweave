// A structure put into a cell that an array formula has spilled into would block the whole array
// (#SPILL!). Every command that puts structures into cells asks here first, and says why it doesn't.

import { cellName, colOf, inRange, rowOf, type Range } from './refs';
import type { CellBlock, Sheet } from './workbook';

type Has = (row: number, col: number) => boolean;
/** A cell a structure would go into, and the formula's cell whose array is there. */
export interface SpillHit { row: number; col: number; from: { row: number; col: number } }

/** What is said of one. */
export const spillText = (h: SpillHit): string =>
  `${cellName(h.row, h.col)} holds part of an array from ${cellName(h.from.row, h.from.col)}: change the formula there, or put the structure in another cell.`;

/**
 * The first cell of `area` holding part of a spilled array that a structure would go into (`puts`), or
 * null. An array whose own formula is replaced or moved away by the same command (`gone`) counts for nothing.
 */
export function structureOnSpill(s: Sheet, area: Range, puts: Has, gone: Has): SpillHit | null {
  for (const [key, R] of s.spills) {
    const from = { row: rowOf(key), col: colOf(key) };
    if (gone(from.row, from.col)) continue;
    for (let row = Math.max(R.r1, area.r1); row <= Math.min(R.r2, area.r2); row++) for (let col = Math.max(R.c1, area.c1); col <= Math.min(R.c2, area.c2); col++) {
      if ((row !== from.row || col !== from.col) && puts(row, col)) return { row, col, from };
    }
  }
  return null;
}

/** Does a copied block hold a structure? */
export const blockHasStructure = (b: CellBlock): boolean => b.cells.some((line) => line?.some((c) => !!c?.structure));

/** As structureOnSpill, for a fill from `src` over `dst` (Sheet.fill): a line's structures go into the cells filled along it. */
export function fillOnSpill(s: Sheet, src: Range, dst: Range): SpillHit | null {
  if (!s.spills.size) return null;
  const down = dst.c1 === src.c1 && dst.c2 === src.c2;
  const has = new Map<number, boolean>();
  const lineHas = (n: number): boolean => {
    let got = has.get(n);
    if (got === undefined) {
      const line = down ? { ...src, c1: n, c2: n } : { ...src, r1: n, r2: n };
      has.set(n, got = s.keysIn(line).some((k) => !!s.cell(rowOf(k), colOf(k))?.structure));
    }
    return got;
  };
  const filled: Has = (r, c) => inRange(dst, r, c) && !inRange(src, r, c);
  return structureOnSpill(s, dst, (r, c) => filled(r, c) && lineHas(down ? c : r), filled);
}

/** As fillOnSpill, for fills done one after another in one step (Fill Down with several blocks selected, or Fill Right): one whose first cells an earlier one fills hands on what that one put there. */
export function fillsOnSpill(s: Sheet, fills: readonly { src: Range; dst: Range }[], down: boolean): (SpillHit | null)[] {
  if (!s.spills.size) return [];
  const part = (r: Range, by: Range): Range | null => {
    const a = down ? Math.max(r.c1, by.c1) : Math.max(r.r1, by.r1), b = down ? Math.min(r.c2, by.c2) : Math.min(r.r2, by.r2);
    return a > b ? null : down ? { ...r, c1: a, c2: b } : { ...r, r1: a, r2: b };
  };
  const meet = (a: Range, b: Range) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
  const from: Range[][] = [], hits: (SpillHit | null)[] = [];
  fills.forEach(({ src, dst }, i) => {
    from.push([src]);
    for (let j = 0; j < i; j++) if (meet(fills[j].dst, src)) for (const r of from[j]) { const p = part(r, src); if (p && !from[i].some((q) => q.r1 === p.r1 && q.c1 === p.c1 && q.r2 === p.r2 && q.c2 === p.c2)) from[i].push(p); }
    for (const r of from[i]) hits.push(fillOnSpill(s, r, part(dst, r)!));
  });
  return hits;
}
