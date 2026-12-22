// What an SI table's rows and columns are called, in the table itself ("chemweave_ids"), so that
// two people's copies can be put together (merge/): whatever is typed in a row, and wherever it is
// moved, it is the same one. A table that says nothing of it has them numbered by place. The
// commands that add or take out rows and columns keep them (tables.ts); someone who changes the
// table with another program doesn't, and then they are told by what they say (merge/tables.ts).

import { IDS_KEY, idsIn, newId, type TableIds } from './ids';
import { columnsOf, isEmptyCell, rowsOf } from './merge/tables';
import { hashText, oneText } from './merge/registers';

/** The IDs a table has, to be kept as it is changed: numbered now if it has none (null: they don't fit it, as another program changed it). */
export function keepIds(t: Record<string, unknown>, rows: number, cols: number): TableIds | null {
  if (!Object.hasOwn(t, IDS_KEY)) t[IDS_KEY] = { rows: Array.from({ length: rows }, (_, i) => String(i)), cols: Array.from({ length: cols }, (_, i) => String(i)) };
  return idsIn(t, rows, cols);
}
export const freshId = (): string => newId('n').replace('-', '');

/** A table's cells as texts (merge/tables.ts), `n` in each row. */
export const cellTexts = (rows: readonly unknown[][], n: number): string[][] => rows.map((r) => Array.from({ length: n }, (_, i) => (i < r.length ? oneText(r, i) : '-')));

/**
 * After cells were pasted over rows `at.r` to `end.r` and columns `at.c` to `end.c` (`from`, `to`:
 * the cells before and now): what is pasted may be other rows and columns, or the same ones in
 * another order. One that is certain to be one there was is that one, another is a new one.
 */
export function idsAfterPaste(name: string, had: TableIds, from: string[][], to: string[][], at: { r: number; c: number }, end: { r: number; c: number }, heads: number): TableIds {
  const n = had.cols.length, m = to[0]?.length ?? 0;
  const give = (kind: string, there: readonly string[], count: number, isPasted: (i: number) => boolean, was: (i: number) => number | null, says: (i: number) => unknown): string[] => {
    const out = Array.from({ length: count }, (_, i) => (isPasted(i) || i >= there.length ? '' : there[i])), used = new Set(out);
    for (let i = 0; i < count; i++) if (!out[i]) { const k = was(i); if (k !== null && !used.has(there[k])) used.add((out[i] = there[k])); }
    // (two people who paste the same have the same new rows)
    for (let i = 0; i < count; i++) if (!out[i]) { let id = ''; for (let salt = 0; !id || used.has(id) || there.includes(id); salt++) id = `p${hashText(JSON.stringify([name, kind, says(i), salt]))}`; used.add((out[i] = id)); }
    return out;
  };
  const headed = at.r < heads, cols = headed ? columnsOf(from, to, n, m, [heads, heads]) : Array.from({ length: m }, (_, j) => (j < n ? j : null));
  const isIn = (x: number, a: number, b: number): boolean => x >= a && x <= b;
  const colIds = give('c', had.cols, m, (j) => headed && isIn(j, at.c, end.c), (j) => cols[j], (j) => to.map((r) => r[j]));
  // (values pasted into rows that say more than that: they are the same rows. Only whole rows can be others)
  const isWhole = [from, to].every((l) => l.slice(at.r, end.r + 1).every((r) => r.every((t, j) => isIn(j, at.c, end.c) || isEmptyCell(t))));
  const rows = isWhole ? rowsOf(from, to, colIds.map((id) => { const i = had.cols.indexOf(id); return i < 0 ? null : i; }), [heads, heads]) : [];
  return { cols: colIds, rows: give('r', had.rows, to.length, (i) => isWhole && i >= heads && isIn(i, at.r, end.r), (i) => rows[i] ?? null, (i) => to[i]) };
}
