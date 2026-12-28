// What an SI table's rows and columns are called, in the table itself ("chemweave_ids"), so that
// two people's copies can be put together (merge/): whatever is typed in a row, and wherever it is
// moved, it is the same one. A table that says nothing of it has them numbered by place. The
// commands that add or take out rows and columns keep them (tables.ts).
//
// Another program that changes the table doesn't, and what it leaves there may well look right and
// be another row's. So they are written with a mark of the table they are of (`of`): in one that
// says anything else they count for nothing, and its rows are told by what they say
// (merge/tables.ts). Numbers by place come with a mark of the table that was numbered (`from`): only
// if the history knows that very table are they its rows (merge/record.ts). Whoever records a save
// writes the files from what everyone's changes give then: that has the history's own IDs.

import { IDS_KEY, idsIn, newId, type FiledIds, type TableIds } from './ids';
import { parsePyJson, dumpPyJson } from './pyjson';
import { columnsOf, isEmptyCell, namesIn, rowsOf } from './merge/tables';
import { hashText, isObj, oneText } from './merge/registers';

/** What a cell holds, however it is written and joined to others. */
function heldIn(text: string): unknown {
  if (isEmptyCell(text)) return '';
  const x = (parsePyJson(text) as unknown[])[0];
  if (!isObj(x)) return x;
  const { colspan: _c, rowspan: _r, ...rest } = x, { text: said = '', ...more } = rest;
  return Object.keys(more).length ? dumpPyJson(rest) : said;
}
/** The mark of a table (its cells as texts), and of what its rows and columns are called. */
export const markOf = (cells: readonly (readonly string[])[], ids?: TableIds): string => hashText(JSON.stringify([ids?.rows, ids?.cols, cells.map((r) => { const l = r.map(heldIn); while (l.length && l.at(-1) === '') l.pop(); return l; })]));

/** A table's cells as texts (merge/tables.ts), `n` in each row. */
export const cellTexts = (rows: readonly unknown[][], n: number): string[][] => rows.map((r) => Array.from({ length: n }, (_, i) => (i < r.length ? oneText(r, i) : '-')));
function cellsOf(t: Record<string, unknown>): { cells: string[][]; n: number } {
  const rows = (Array.isArray(t.rows) ? t.rows : []).map((r: unknown): unknown[] => (Array.isArray(r) ? r : [])), n = rows.reduce((m, r) => Math.max(m, r.length), Array.isArray(t.columns) ? t.columns.length : 0);
  // (each row as long as it is: a mark says the same of the empty cells that would fill it out, which can be far more than the table holds)
  return { cells: rows.map((r) => cellTexts([r], r.length)[0]), n };
}

/** The IDs a table has, to be kept as it is changed: numbered now if it has none (null: they don't fit it). */
export function keepIds(t: Record<string, unknown>, rows: number, cols: number): TableIds | null {
  if (!Object.hasOwn(t, IDS_KEY)) t[IDS_KEY] = { rows: Array.from({ length: rows }, (_, i) => String(i)), cols: Array.from({ length: cols }, (_, i) => String(i)), from: markOf(cellsOf(t).cells) };
  return idsIn(t, rows, cols);
}
/** A table as it is read: IDs that aren't of it, as another program changed it since they were written, are left out. */
export function withOwnIds<T extends Record<string, unknown>>(t: T): T {
  if (!Object.hasOwn(t, IDS_KEY)) return t;
  const { cells, n } = cellsOf(t), ids = idsIn(t, cells.length, n);
  if (!ids || (t[IDS_KEY] as FiledIds).of !== markOf(cells, ids)) delete (t as Record<string, unknown>)[IDS_KEY];
  return t;
}
/** A table to be written: its IDs with the mark that they are of it as it is now. */
export function markIds<T extends Record<string, unknown>>(t: T): T {
  if (!Object.hasOwn(t, IDS_KEY)) return t;
  const { cells, n } = cellsOf(t), ids = idsIn(t, cells.length, n), { from } = Object(t[IDS_KEY]) as FiledIds;
  if (ids) (t as Record<string, unknown>)[IDS_KEY] = { ...ids, ...(typeof from === 'string' ? { from } : {}), of: markOf(cells, ids) };
  else delete (t as Record<string, unknown>)[IDS_KEY];
  return t;
}
export const freshId = (): string => newId('n').replace('-', '');

/**
 * After cells were pasted over rows `at.r` to `end.r` and columns `at.c` to `end.c` (`from`, `to`:
 * the cells before and now): what is pasted may be other rows and columns, or the same ones in
 * another order. One that is certain to be one there was is that one, another is a new one.
 * Two people who paste the same have the same new ones, unless nothing says what one is.
 */
export function idsAfterPaste(name: string, had: TableIds, from: string[][], to: string[][], at: { r: number; c: number }, end: { r: number; c: number }, heads: number): TableIds {
  const n = had.cols.length, m = to[0]?.length ?? 0;
  const give = (kind: string, there: readonly string[], count: number, isPasted: (i: number) => boolean, was: (i: number) => number | null, says: (i: number) => unknown, isNamed: (i: number) => boolean): string[] => {
    const out = Array.from({ length: count }, (_, i) => (isPasted(i) || i >= there.length ? '' : there[i])), used = new Set(out);
    for (let i = 0; i < count; i++) if (!out[i]) { const k = was(i); if (k !== null && !used.has(there[k])) used.add((out[i] = there[k])); }
    // (lines that say the same go on from the last one's salt: from 0 again, thousands of them would take minutes)
    const next = new Map<string, number>(), taken = new Set(there);
    for (let i = 0; i < count; i++) if (!out[i]) {
      let id = isNamed(i) ? '' : freshId();
      if (!id || used.has(id) || taken.has(id)) {
        const said = says(i), key = JSON.stringify(said);
        let salt = next.get(key) ?? 0;
        do id = `p${hashText(JSON.stringify([name, kind, said, salt++]))}`; while (used.has(id) || taken.has(id));
        next.set(key, salt);
      }
      used.add((out[i] = id));
    }
    return out;
  };
  const headed = at.r < heads, cols = headed ? columnsOf(from, to, n, m, [heads, heads]) : Array.from({ length: m }, (_, j) => (j < n ? j : null));
  const isIn = (x: number, a: number, b: number): boolean => x >= a && x <= b;
  const colIds = give('c', had.cols, m, (j) => headed && isIn(j, at.c, end.c), (j) => cols[j], (j) => to.map((r) => r[j]), (j) => to.slice(0, heads).some((r) => !isEmptyCell(r[j])));
  // (values pasted into rows that say more than that: they are the same rows. Only whole rows can be others)
  const isWhole = [from, to].every((l) => l.slice(at.r, end.r + 1).every((r) => r.every((t, j) => isIn(j, at.c, end.c) || isEmptyCell(t))));
  const names = isWhole ? namesIn(to, heads) : [], rows = isWhole ? rowsOf(from, to, colIds.map((id) => { const i = had.cols.indexOf(id); return i < 0 ? null : i; }), [heads, heads]) : [];
  return { cols: colIds, rows: give('r', had.rows, to.length, (i) => isWhole && i >= heads && isIn(i, at.r, end.r), (i) => rows[i] ?? null, (i) => to[i], (i) => names.some((c) => !isEmptyCell(to[i][c]))) };
}
