// Where each value is in a block of cells, so that finding one among thousands (VLOOKUP, MATCH,
// XLOOKUP, COUNTIF, SUMIFS…) doesn't go through every cell for every formula. An index belongs to
// the rows it was made from: the block a formula is given is never changed, and is read afresh
// when a cell in it does (block-cache.ts). It is made the second time a block is searched, since
// making it costs more than one search.

import { MAX_COLS } from './refs';
import { Value, isError, sigFigs15 } from './values';

/** What a value is found by: numbers at 15 significant figures, text by a form that is the same whatever its capitals. */
export type IndexKey = number | string | boolean | null;

/** Fewer cells than this are gone through one by one. */
const SMALL = 32;

/** Runs `make` the second time it is asked for the same thing; undefined the first time. */
function secondTime<K, T>(seen: Map<K, T | null>, key: K, make: () => T): T | undefined {
  const got = seen.get(key);
  if (got) return got;
  if (got === undefined) { seen.set(key, null); return undefined; }
  const made = make();
  seen.set(key, made);
  return made;
}

interface Ends { first: Map<IndexKey, number>; last: Map<IndexKey, number> }
const lines = new WeakMap<Value[][], Map<number, Ends | null>>();

/** A value's key for an exact match in a lookup (compareValues finds equal keys equal, and only those); undefined for an error. */
export function lookupKey(v: Value): IndexKey | undefined {
  if (typeof v === 'number') return sigFigs15(v);
  if (typeof v === 'string') return v.toLowerCase();
  return isError(v) ? undefined : v;
}

/** The first (or last) place of a value among the first `held` cells of a row or column of a block; −1 when it isn't there, undefined when there is no index to ask. */
export function placeInLine(from: { block: Value[][]; line: number; byRow: boolean }, held: number, x: Value, last: boolean): number | undefined {
  const { block, line, byRow } = from;
  const n = byRow ? block[line]?.length ?? 0 : block.length;
  const key = lookupKey(x);
  if (n < SMALL || held !== n || key === undefined) return undefined;
  let made = lines.get(block);
  if (!made) lines.set(block, (made = new Map()));
  const ends = secondTime(made, byRow ? -1 - line : line, () => {
    const e: Ends = { first: new Map(), last: new Map() };
    for (let i = 0; i < n; i++) {
      const k = lookupKey((byRow ? block[line][i] : block[i][line]) ?? null);
      if (k === undefined) continue;
      if (!e.first.has(k)) e.first.set(k, i);
      e.last.set(k, i);
    }
    return e;
  });
  return ends && ((last ? ends.last : ends.first).get(key) ?? -1);
}

const cellsOf = new WeakMap<Value[][], Map<0, Map<IndexKey, number[]> | null>>();

/** The cells of a block (row × 16,384 + column, in reading order) that hold a value, by the keys `keysOf` gives each cell; undefined when there is no index to ask. */
export function cellsHolding(block: Value[][], key: IndexKey, keysOf: (v: Value) => IndexKey[]): readonly number[] | undefined {
  if (block.length * (block[0]?.length ?? 0) < SMALL) return undefined;
  // (empty cells past the end of a row that stops short are in no index)
  if (keysOf(null).includes(key) && block.some((row) => row.length !== block[0].length)) return undefined;
  let made = cellsOf.get(block);
  if (!made) cellsOf.set(block, (made = new Map()));
  const index = secondTime(made, 0, () => {
    const m = new Map<IndexKey, number[]>();
    block.forEach((row, i) => row.forEach((v, j) => {
      for (const k of keysOf(v)) { const list = m.get(k); if (list) list.push(i * MAX_COLS + j); else m.set(k, [i * MAX_COLS + j]); }
    }));
    return m;
  });
  return index && (index.get(key) ?? []);
}
