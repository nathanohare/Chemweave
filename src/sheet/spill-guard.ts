// A structure put into a cell that an array formula has spilled into would block the whole array
// (#SPILL!). Every command that puts structures into cells asks here first, and says why it doesn't.

import { cellName, colOf, inRange, insideAny, keyOf, rowOf, type Range } from './refs';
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
  // (a few cells among thousands of arrays: only the arrays those cells are in)
  const few = (area.r2 - area.r1 + 1) * (area.c2 - area.c1 + 1) < s.spills.size;
  const arrays = new Map<number, Range>();
  if (few) for (let row = area.r1; row <= area.r2; row++) for (let col = area.c1; col <= area.c2; col++) {
    const key = s.spillOwner.get(keyOf(row, col)), R = key === undefined ? undefined : s.spills.get(key);
    if (R) arrays.set(key!, R);
  }
  for (const [key, R] of few ? arrays : s.spills) {
    if (R.r1 > area.r2 || R.r2 < area.r1 || R.c1 > area.c2 || R.c2 < area.c1) continue;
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

/**
 * As fillOnSpill, for fills done one after another in one step (Fill Down with several blocks selected, or Fill Right): each finds
 * what the ones before it left there, a structure they put in its first cells or one they took out, and an array whose formula they filled over is gone.
 */
export function fillsOnSpill(s: Sheet, fills: readonly { src: Range; dst: Range }[], down: boolean): (SpillHit | null)[] {
  if (!s.spills.size) return [];
  // (a row a filter hides is passed over, as Sheet.fill does)
  const hidden = s.filteredOut();
  // (what no fill reaches is told at once: thousands of blocks can be filled in one step)
  const reached = insideAny(fills.flatMap(({ src, dst }) => (down
    ? [{ ...dst, r2: Math.min(dst.r2, src.r1 - 1) }, { ...dst, r1: Math.max(dst.r1, src.r2 + 1) }]
    : [{ ...dst, c2: Math.min(dst.c2, src.c1 - 1) }, { ...dst, c1: Math.max(dst.c1, src.c2 + 1) }]).filter((R) => R.r1 <= R.r2 && R.c1 <= R.c2)));
  const filled = (i: number, r: number, c: number): boolean => inRange(fills[i].dst, r, c) && !inRange(fills[i].src, r, c) && !hidden(r);
  // the fills by the lines (columns filled down, rows filled across) they are on: a fill stays on its own. Those of many lines are asked about anywhere
  const onLine = new Map<number, number[]>(), wide: number[] = [];
  fills.forEach(({ dst }, j) => {
    const a = down ? dst.c1 : dst.r1, b = down ? dst.c2 : dst.r2;
    if (b - a >= 100) { wide.push(j); return; }
    for (let n = a; n <= b; n++) { const l = onLine.get(n); if (l) l.push(j); else onLine.set(n, [j]); }
  });
  const lines = new Map<number, readonly number[]>();
  /** The fills that can reach a cell, in order. */
  const reach = (r: number, c: number): readonly number[] => {
    const n = down ? c : r, l = onLine.get(n) ?? [];
    if (!wide.length) return l;
    let all = l.length ? lines.get(n) : wide;
    if (!all) lines.set(n, (all = [...l, ...wide].sort((a, b) => a - b)));
    return all;
  };
  /** The cell whose content a cell has once the fills before the `i`th are done: a cell as it was, copied there by the last of them that reached it from what that one found. */
  const held = (i: number, r: number, c: number) => {
    if (!reached(r, c)) return { r, c };
    const l = reach(r, c);
    for (let k = l.length - 1; k >= 0; k--) { // bounded: once for each fill on its line
      const j = l[k];
      if (j >= i || !filled(j, r, c)) continue;
      const { src } = fills[j], high = src.r2 - src.r1 + 1, wide = src.c2 - src.c1 + 1;
      if (down) r = src.r1 + (((r - src.r1) % high) + high) % high; else c = src.c1 + (((c - src.c1) % wide) + wide) % wide;
    }
    return { r, c };
  };
  /** By an array's formula's cell, the first fill that puts something else there than a formula, whose array could take the same cells (none: past the last). */
  const goneFrom = new Map<number, number>();
  const goneBy = (r: number, c: number): number => {
    const key = keyOf(r, c);
    let at = goneFrom.get(key);
    if (at === undefined && !reached(r, c)) at = fills.length;
    if (at === undefined) {
      const by = reach(r, c).filter((j) => filled(j, r, c));
      at = by.some((j) => { const at = held(j + 1, r, c); return s.effectiveInput(at.r, at.c)?.startsWith('='); }) ? fills.length : by[0] ?? fills.length;
      goneFrom.set(key, at);
    }
    return at;
  };
  return fills.map(({ src, dst }, i) => {
    const has = new Map<number, boolean>();
    const lineHas = (n: number): boolean => {
      let got = has.get(n);
      if (got === undefined) {
        got = false;
        for (let k = down ? src.r1 : src.c1; !got && k <= (down ? src.r2 : src.c2); k++) { const at = down ? held(i, k, n) : held(i, n, k); got = !!s.cell(at.r, at.c)?.structure; }
        has.set(n, got);
      }
      return got;
    };
    return structureOnSpill(s, dst, (r, c) => filled(i, r, c) && lineHas(down ? c : r), (r, c) => filled(i, r, c) || goneBy(r, c) < i);
  });
}
