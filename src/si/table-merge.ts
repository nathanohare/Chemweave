// Two versions of one table put together: what an open table editor has, and what its file has now,
// after another program, person or window changed it (project.ts, saveTableEdits). What was done
// there is done again in the editor's table with the commands' own functions (tables.ts), so the
// header rows, the columns' widths and alignment, and merged cells go with their rows and columns.
// Which row or column is which: by their IDs when the file still has its own. A program that knows
// nothing of them can have put anything anywhere, and nothing in a table says for certain which row
// is which (a label, a name, a picture, the row above it): then the table has both versions, whole.
// Every rule that matched rows by what they say, or by place, gave a value to another compound or
// lost a row in some table.

import { copyFloats, cloneJson, dumpPyJson, isFloat, markFloat } from './pyjson';
import { IDS_KEY, idsIn, type FiledIds } from './ids';
import { freshId } from './table-ids';
import { FORMAT_KEY, MAX_EDITED_CELLS, colCount, deleteColumn, deleteRows, insertColumn, padColumns, insertRows, isJsonObject, rowsOf, spans, split, squareUp, tableIds, type Span } from './tables';
import { pushAll } from '../io/min-max';
import { CAPTION_KEY } from './object-captions';
import type { Json } from './project';

/**
 * In words for a message ("“85”", "a deleted row"), `replaced`: what gave way to what the editor
 * has; `kept`: what the file has instead of the editor's. `isBoth`: the whole table is, the file's
 * below the editor's; `below`: what of it, when that is not all, or its columns are in another order, or not under the editor's (`shifted`: a column was added or deleted there), or are more or fewer than there were and only a part of the rows is below (`count`).
 */
export interface Told { replaced: string[]; kept?: string[]; isBoth: boolean; below?: ('part' | 'columns' | 'shifted' | 'count')[] }
export interface Merged extends Told { table: Json }

/** Two versions that together would be more cells than a table may have (rows added in one, columns in the other): said before they are made. */
export class TooManyCells extends Error {
  constructor(rows: number, cols: number) { super(`${rows} rows of ${cols} cells`); }
}
const checkCells = (rows: number, cols: number, most = MAX_EDITED_CELLS): void => { if (rows * cols > most) throw new TooManyCells(rows, cols); };

/** What two versions of a table are put together by; everything else in it is one value. */
export const GRID_KEYS = ['rows', 'columns', 'widths', 'header_rows', IDS_KEY] as const;

/** A row or column of the table made: where it was in the one both began with, is in the editor's, and is in the file's (null: not there). */
interface Line { was: number | null; mine: number | null; there: number | null }

const heads = (t: Json): number => Math.max(0, Math.min(rowsOf(t).length, Math.floor(Number(t.header_rows ?? 1)) || 0));
const JOINS = ['rowspan', 'colspan'];
/** A cell as an object, without what joins it to others (null: covered by one that is joined). */
function partsOf(v: unknown): Json | null {
  if (v === null) return null;
  if (!isJsonObject(v)) return v === undefined || v === '' ? { text: '' } : typeof v === 'string' ? { text: v } : { value: v };
  if (!JOINS.some((k) => k in v)) return v;
  const out: Json = {};
  for (const k of Object.keys(v)) if (!JOINS.includes(k)) out[k] = v[k];
  copyFloats(v, out);
  return out;
}
const isSame = (a: unknown, b: unknown): boolean => a === b || dumpPyJson(a ?? null) === dumpPyJson(b ?? null);
const isEmpty = (v: unknown): boolean => { const x = partsOf(v); return !x || Object.keys(x).every((k) => x[k] === '' || x[k] === null); };
const quoted = (v: unknown): string => {
  const x = partsOf(v), t = String(x?.text ?? x?.value ?? '').trim().replace(/\s+/g, ' ');
  return t ? `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”` : x?.image ? 'a picture' : 'an empty cell';
};
const isJoined = (s: Span): boolean => s.rows > 1 || s.cols > 1;

/** Which row and column of one table each of another is (null: a new one), and their IDs when it has its own. */
interface Lines { rows: (number | null)[]; cols: (number | null)[]; ids: { rows: string[]; cols: string[] } | null }

/** By the IDs `to` has, when they are of the same kind; or as they were, when it says the same. Null when neither says. */
function linesOf(from: Json, to: Json): Lines | null {
  const n = colCount(from), m = colCount(to), a = idsIn(from, rowsOf(from).length, n), b = idsIn(to, rowsOf(to).length, m);
  // (those numbered by place are of the table that was numbered)
  if (a && b && (from[IDS_KEY] as FiledIds).from === (to[IDS_KEY] as FiledIds).from) {
    const at = (had: string[], has: string[]): (number | null)[] => { const m2 = new Map(had.map((id, i) => [id, i])); return has.map((id) => m2.get(id) ?? null); };
    return { rows: at(a.rows, b.rows), cols: at(a.cols, b.cols), ids: b };
  }
  return isSame(saidIn(from), saidIn(to)) ? { rows: rowsOf(to).map((_, i) => i), cols: Array.from({ length: m }, (_, i) => i), ids: null } : null;
}

/** What a cell says, to the letter, however it looks ('': nothing). */
function contentOf(v: unknown): string {
  const x = partsOf(v) ?? {};
  const said = Object.keys(x).filter((k) => k !== FORMAT_KEY && k !== 'align' && k !== 'image_width').map((k) => [k, typeof x[k] === 'string' || typeof x[k] === 'number' ? String(x[k]).trim().replace(/\s+/g, ' ') : x[k]] as const).filter(([, t]) => t !== '' && t !== null && t !== undefined);
  return said.length ? JSON.stringify(said.sort(([a], [b]) => (a < b ? -1 : 1))) : '';
}
/** All a table says, and which of its cells are merged. */
const saidIn = (t: Json): unknown => [rowsOf(t).map((r) => r.map(contentOf)), spans(t).filter(isJoined).map((s) => [s.r, s.c, s.rows, s.cols])];
/** What a table's headings say, one for each column ('': nothing), by its first `count` rows. */
const headingsOf = (t: Json, count: number): string[] => Array.from({ length: colCount(t) }, (_, c) => { const x = rowsOf(t).slice(0, count).map((r) => contentOf(r[c])); return x.some((v) => v) ? JSON.stringify(x) : ''; });
/** Whether no heading says which column is which, and rows of `from` are in `to` with their cells in another order, and none as it was. */
function isTurned(from: Json, to: Json): boolean {
  if (colCount(from) !== colCount(to) || headingsOf(to, heads(to)).some((x) => x)) return false;
  const said = rowsOf(from).map((r) => r.map(contentOf)).filter((r) => new Set(r).size > 1), had = new Set(said.map((r) => JSON.stringify(r))), mixed = new Set(said.map((r) => JSON.stringify([...r].sort())));
  const now = rowsOf(to).map((r) => r.map(contentOf));
  return !now.some((r) => had.has(JSON.stringify(r))) && now.some((r) => mixed.has(JSON.stringify([...r].sort())));
}
/** Whether the columns are where they were, as far as headings and rows say. */
const isInPlace = (from: Json, to: Json): boolean => colCount(from) === colCount(to) && isSame(headingsOf(from, heads(from)), headingsOf(to, heads(from))) && !isTurned(from, to);

/**
 * The file's rows that were not in the table before (all of a cell counts), with its headings, the
 * rows that are under the same name, written once, and all of each merged cell; in words, what else
 * was done to its rows.
 */
function changedRows(base: Json, theirs: Json, most: number): { rows: number[]; other: string[] } {
  const T = rowsOf(theirs), n = Math.max(colCount(base), colCount(theirs)), all = (r: unknown[]): string => dumpPyJson(Array.from({ length: n }, (_, c) => (r[c] === null ? null : partsOf(r[c]))));
  // (and the merged cells that start in each row: one merged another way is changed)
  const joinsOf = (t: Json): number[][][] => { const out: number[][][] = rowsOf(t).map(() => []); for (const s of spans(t)) if (isJoined(s)) out[s.r].push([s.c, s.rows, s.cols]); return out; };
  const joinsWere = joinsOf(base), joinsAre = joinsOf(theirs);
  const left = new Map<string, number[]>(), take = new Set<number>(), was: number[] = [];
  rowsOf(base).forEach((r, i) => { const k = all(r), l = left.get(k); if (l) l.push(i); else left.set(k, [i]); });
  for (const l of left.values()) l.reverse();
  let added = 0;
  T.forEach((r, i) => { const k = left.get(all(r))?.pop(); if (k === undefined) added++; else was.push(k); if (k === undefined || !isSame(joinsWere[k], joinsAre[i])) take.add(i); });
  const other = [...(was.length < rowsOf(base).length && added < rowsOf(base).length - was.length ? ['deleted rows'] : []), ...(was.some((k, i) => i > 0 && k < was[i - 1]) ? ['another order of the rows'] : [])];
  if (!take.size) return { rows: [], other };
  // (each with the name above it and the rows that are under the same one, where there is room for them)
  // (by the row its group starts at, with the name)
  const isNameless = T.map((r) => isEmpty(r[0])), groups = new Set<number>(), startOf: number[] = [];
  T.forEach((_, i) => startOf.push(i > 0 && isNameless[i] ? startOf[i - 1] : i));
  for (const i of take) groups.add(startOf[i]);
  const named = startOf.flatMap((k, i) => (groups.has(k) ? [i] : []));
  if (named.length <= most) for (const i of named) take.add(i);
  for (let i = heads(theirs) - 1; i >= 0; i--) take.add(i);
  // (from the top on, and again until none is cut)
  const joined = spans(theirs).filter((x) => x.rows > 1);
  for (let size = -1; size !== take.size;) {
    size = take.size;
    for (const x of joined) { const l = Array.from({ length: x.rows }, (_, k) => x.r + k); if (l.some((k) => take.has(k))) for (const k of l) take.add(k); }
    // (with no room for all of a group its name alone, so that no value is under another's)
    const names = new Set([...take].map((i) => startOf[i]).filter((i) => !take.has(i)));
    // (with the rows merged with each, which come with it)
    for (const x of joined) { const l = Array.from({ length: x.rows }, (_, k) => x.r + k); if (l.some((k) => names.has(k))) for (const k of l) if (!take.has(k)) names.add(k); }
    if (take.size + names.size <= most + heads(theirs)) for (const i of names) take.add(i);
  }
  return { rows: [...take].sort((a, b) => a - b), other };
}
/** The editor's table with the file's below it, whole, its headings too: nothing in either is another's. (There is one look of the columns for both.) Where that would be more than `room` cells, only the file's rows that were changed there are below, with its headings. */
function bothOf(base: Json, mine: Json, theirs: Json, room: number): Merged {
  const t: Json = {}, replaced: string[] = [], below: Told['below'] = [];
  for (const k of GRID_KEYS) if (Object.hasOwn(mine, k)) t[k] = cloneJson(mine[k] as Json);
  copyFloats(mine, t);
  squareUp(t);
  tableIds(t);
  const n = colCount(theirs), isPlaced = isInPlace(base, theirs);
  let more = cloneJson(theirs.rows as unknown as Json) as unknown as unknown[][];
  // (far too wide for even one row of it: said before its rows are compared at that width)
  if (more.length) checkCells(rowsOf(t).length + 1, Math.max(n, colCount(t)), 2 * MAX_EDITED_CELLS);
  if ((rowsOf(t).length + more.length) * Math.max(n, colCount(t)) > room) {
    const { rows, other } = changedRows(base, theirs, Math.floor(room / Math.max(1, n, colCount(t))) - rowsOf(t).length - heads(theirs));
    if (rows.length < more.length) { more = rows.map((i) => more[i]); pushAll(replaced, other); if (rows.length) below.push('part'); if (n !== colCount(base) && n !== colCount(mine)) below.push('count'); }
  }
  if (more.length) {
    // (one below the other is up to twice what each may be; rows of one as wide as the other's can be far more)
    checkCells(rowsOf(t).length + more.length, Math.max(n, colCount(t)), 2 * MAX_EDITED_CELLS);
    padColumns(t, n);
    const own = heads(theirs) ? null : linesOf(base, mine);
    // (a column that was only put in or taken out leaves the others in their order)
    const kept = own ? own.cols.filter((c): c is number => c !== null) : [];
    if (isTurned(base, theirs) || kept.some((c, i) => i > 0 && c < kept[i - 1])) below.push('columns');
    // (where the file had the same done to its columns, they are under each other)
    else if (own && (isPlaced || n !== colCount(mine)) && own.cols.some((c, i) => c !== i && i < colCount(base))) below.push('shifted');
    // (only the file got or lost a column, and no heading says which)
    if (!heads(theirs) && !below.length && n !== colCount(base) && n !== colCount(mine)) below.push('count');
    for (const r of more) while (r.length < colCount(t)) r.push({ text: '' });
    const at = rowsOf(t).length;
    insertRows(t, more.map(() => at));
    more.forEach((r, i) => { rowsOf(t)[at + i] = r; });
  }
  if (isPlaced && n === colCount(mine)) takeLooks(t, base, mine, theirs, replaced, ['columns', 'widths']);
  else if (['columns', 'widths'].some((k) => !isSame(looksOf(theirs, k, n), looksOf(t, k, n)) && !isSame(looksOf(theirs, k, n), looksOf(base, k, n)))) replaced.push('formatting');
  if (heads(theirs) !== heads(base) && heads(theirs) !== heads(mine)) replaced.push(HEADS);
  return { table: t, replaced, isBoth: more.length > 0, ...(below.length ? { below } : {}) };
}

const putKey = (t: Json, from: Json, k: string): void => { if (Object.hasOwn(from, k)) { t[k] = cloneJson(from[k] as Json); if (isFloat(from, k)) markFloat(t, k); } else delete t[k]; };
/** How the first `n` columns look, by one key: null where nothing is said. */
const looksOf = (t: Json, k: string, n: number): unknown[] => Array.from({ length: n }, (_, c) => (Array.isArray(t[k]) ? (t[k] as unknown[])[c] : null) ?? null);
const HEADS = 'another number of header rows';
/** How the columns look and how many rows are headings, into `t` (the editor's): the file's where only that changed it. */
function takeLooks(t: Json, base: Json, mine: Json, theirs: Json, replaced: string[], keys = ['columns', 'widths', 'header_rows']): void {
  for (const k of keys) {
    if (isSame(mine[k], base[k])) putKey(t, theirs, k);
    else if (!isSame(theirs[k], base[k]) && !isSame(theirs[k], mine[k])) replaced.push(k === 'header_rows' ? HEADS : 'formatting');
  }
}
/** The same where the file has other rows or columns than there were, and no IDs, into `t` (the file's): what was changed here goes with its column, where they are as they were, or the one of the same heading, one only, before and now; and the number of header rows with the same first rows. What has no such place is left out (`kept`). */
function takeLooksBy(t: Json, base: Json, mine: Json, theirs: Json, replaced: string[], kept: string[]): void {
  const n = colCount(base), m = colCount(theirs), hb = heads(base), hm = heads(mine), B = rowsOf(base), T = rowsOf(theirs);
  const once = (l: string[]): Map<string, number> => { const x = new Map<string, number>(), twice = new Set<string>(); l.forEach((v, c) => { if (x.has(v)) twice.add(v); else x.set(v, c); }); for (const v of ['', ...twice]) x.delete(v); return x; };
  const from = once(headingsOf(base, hb)), at = once(headingsOf(theirs, hb));
  const now = new Map(isInPlace(base, theirs) ? Array.from({ length: n }, (_, c) => [c, c] as const) : [...from].flatMap(([x, c]) => { const j = at.get(x); return j === undefined ? [] : [[c, j] as const]; }));
  for (const [k, none] of [['columns', 'center'], ['widths', null]] as const) {
    const [b, my, h] = [looksOf(base, k, n), looksOf(mine, k, n), looksOf(theirs, k, m)].map((l) => l.map((x) => x ?? none));
    for (let c = 0; c < n; c++) if (!isSame(my[c], b[c])) {
      const j = now.get(c);
      if (j === undefined || (Object.hasOwn(theirs, k) && !Array.isArray(theirs[k]))) { kept.push('formatting'); continue; }
      if (isSame(my[c], h[j])) continue;
      if (!isSame(h[j], b[c])) replaced.push('formatting');
      if (!Array.isArray(t[k])) t[k] = [];
      const l = t[k] as unknown[];
      while (l.length < m) l.push(none);
      l[j] = cloneJson(my[c] as Json);
      if (Array.isArray(mine[k]) && isFloat(mine[k], c)) markFloat(l, j);
    }
  }
  if (isSame(mine.header_rows, base.header_rows)) return;
  // (the rows that are headings now or were are the ones there, in the columns that are still there)
  const most = Math.max(hb, hm);
  if (!now.size || T.length < most || !B.slice(0, most).every((r, i) => [...now].every(([c, j]) => contentOf(r[c]) === contentOf(T[i][j])))) { if (heads(theirs) !== hm) kept.push('number of header rows'); return; }
  if (!isSame(theirs.header_rows, base.header_rows) && !isSame(theirs.header_rows, mine.header_rows)) replaced.push(HEADS);
  putKey(t, mine, 'header_rows');
}

/**
 * `mine` and `theirs`, both made from `base` (all squared up): the table with what either changed.
 * Where both changed one thing `mine` stays, and `replaced` says what `theirs` has there, in words
 * for a message. A file whose table says nothing at all (damaged, or emptied by mistake) takes
 * nothing out: `mine` stays as it is. One without IDs, whose cells say another thing than they did
 * when `mine`'s do too, goes below `mine`, whole (`isBoth`), where the two are at most `room` cells.
 */
export function mergeTables(base: Json, mine: Json, theirs: Json, room = MAX_EDITED_CELLS): Merged {
  const t: Json = {};
  for (const k of GRID_KEYS) if (Object.hasOwn(mine, k)) t[k] = cloneJson(mine[k] as Json);
  copyFloats(mine, t);
  const replaced: string[] = [], B = rowsOf(base), M = rowsOf(mine), T = rowsOf(theirs);
  if (T.every((r) => r.every(isEmpty)) && !B.every((r) => r.every(isEmpty))) return { table: t, replaced: ['an empty table'], isBoth: false };
  squareUp(t);
  if (!tableIds(t)) { delete t[IDS_KEY]; tableIds(t); }
  const own = linesOf(base, mine), its = own && linesOf(base, theirs);
  // (nothing in the file's cells was touched: what was typed here has its place, however the columns look there)
  if (!own && isSame(theirs.rows, base.rows) && colCount(mine) === colCount(base)) {
    takeLooks(t, base, mine, theirs, replaced);
    return { table: t, replaced, isBoth: false };
  }
  if (!own || !its) {
    // (the same was done here and there)
    if (isSame(saidIn(mine), saidIn(theirs))) {
      if (!isSame(M.map((r) => r.map(partsOf)), T.map((r) => r.map(partsOf)))) replaced.push('formatting');
      takeLooks(t, base, mine, theirs, replaced);
      return { table: t, replaced, isBoth: false };
    }
    const cells = (x: Json): unknown => [saidIn(x), rowsOf(x).map((r) => r.map(partsOf))];
    if (!isSame(cells(mine), cells(base))) return bothOf(base, mine, theirs, room);
    // (no cell was touched here, only how its columns look or how many rows are headings)
    const kept: string[] = [];
    for (const k of GRID_KEYS) putKey(t, theirs, k);
    takeLooksBy(t, base, mine, theirs, replaced, kept);
    if (!tableIds(t)) { delete t[IDS_KEY]; tableIds(t); }
    return { table: t, replaced, isBoth: false, ...(kept.length ? { kept } : {}) };
  }
  const placed = (l: (number | null)[]): Map<number, number> => new Map(l.flatMap((i, j) => (i === null ? [] : [[i, j] as const])));
  const rowThere = placed(its.rows), colThere = placed(its.cols), rowMine = placed(own.rows), colMine = placed(own.cols);
  /** What a line added here or there says, by the lines it crosses, whatever their order: those both have, or new ones by their IDs. */
  const saidAlong = (t: unknown[][], i: number, k: 'rows' | 'cols', across: (number | null)[], ids: readonly string[]): string => JSON.stringify(across.flatMap((was, j) => { const x = contentOf(k === 'rows' ? t[i][j] : t[j][i]); return x ? [`${was ?? `new ${ids[j]}`}: ${x}`] : []; }).sort());
  /** (A new line here and there with one ID is one while both say the same: the same was pasted in both, idsAfterPaste. Once one was typed over they are two, or what was typed there would give way to what was only pasted here.) */
  const linesIn = (from: (number | null)[], to: (number | null)[], there: Map<number, number>, k: 'rows' | 'cols'): Line[] => {
    const added = new Map(own.ids && its.ids ? its.ids[k].flatMap((id, j) => (to[j] === null ? [[id, j] as const] : [])) : []);
    const across = k === 'rows' ? 'cols' : 'rows';
    const twin = (i: number): number | null => { const j = added.get(own.ids?.[k][i] ?? ''); return j !== undefined && saidAlong(M, i, k, own[across], own.ids![across]) === saidAlong(T, j, k, its[across], its.ids![across]) ? j : null; };
    return from.map((was, i) => ({ was, mine: i, there: was === null ? twin(i) : there.get(was) ?? null }));
  };
  let rows = linesIn(own.rows, its.rows, rowThere, 'rows'), cols = linesIn(own.cols, its.cols, colThere, 'cols');
  const at = (l: unknown[][], r: number | null, c: number | null): unknown => (r === null || c === null ? undefined : l[r][c]);
  /** (The table's own lists, which its commands keep.) */
  const ids = tableIds(t)!;
  /** Whether the editor has changed a cell since, or typed in a new one. */
  const isMine = (r: Line, c: Line): boolean => {
    const m = at(M, r.mine, c.mine);
    if (r.mine === null || c.mine === null) return false;
    return r.was === null || c.was === null ? !isEmpty(m) && !isSame(partsOf(m), partsOf(at(T, r.there, c.there))) : !isSame(partsOf(m), partsOf(B[r.was][c.was]));
  };

  // taken out there, unless something was typed in it here
  const gone = new Set<number>();
  let lastRow: Line | null = null, lastCol: Line | null = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].was === null || rows[i].there !== null) continue;
    // (the last one of a table goes once the ones put in there are in it)
    if (cols.some((c) => isMine(rows[i], c))) replaced.push('a deleted row'); else if (rows.length - gone.size < 2) lastRow = rows[i]; else gone.add(i);
  }
  deleteRows(t, gone);
  rows = rows.filter((_, i) => !gone.has(i));
  for (let i = cols.length - 1; i >= 0; i--) {
    if (cols[i].was === null || cols[i].there !== null) continue;
    if (rows.some((r) => isMine(r, cols[i]))) { replaced.push('a deleted column'); continue; }
    if (cols.length < 2) { lastCol = cols[i]; continue; }
    deleteColumn(t, i); cols.splice(i, 1);
  }
  // taken out here, and changed there
  const isTheirs = (r: number, c: number): boolean => { const [i, j] = [its.rows[r], its.cols[c]]; return i === null || j === null ? !isEmpty(T[r][c]) : T[r][c] !== null && !isSame(partsOf(T[r][c]), partsOf(B[i][j])); };
  T.forEach((row, r) => row.forEach((v, c) => {
    const [i, j] = [its.rows[r], its.cols[c]];
    if (((i !== null && !rowMine.has(i)) || (j !== null && !colMine.has(j))) && isTheirs(r, c) && !isEmpty(v)) replaced.push(quoted(v));
  }));

  // put in another order there, and not here (across merged cells they stay where they are)
  const isInOrder = (l: (number | null)[]): boolean => { const x = l.filter((i) => i !== null); return x.every((i, k) => !k || i > x[k - 1]); };
  const isMoved = (l: Line[]): boolean => !isInOrder(l.map((x) => (x.was === null ? null : x.there)));
  if (isMoved(rows) && isInOrder(own.rows)) {
    if (spans(t).some((s) => s.rows > 1)) replaced.push('another order of the rows');
    else {
      // (each with the rows after it that are only here)
      const parts: { key: number; at: number[] }[] = [{ key: -1, at: [] }];
      rows.forEach((r, i) => { if (r.there !== null) parts.push({ key: r.there, at: [i] }); else parts.at(-1)!.at.push(i); });
      const order = parts.sort((a, b) => a.key - b.key).flatMap((p) => p.at), l = rowsOf(t), was = [...l], x = ids, named = [...x.rows], lines = rows;
      order.forEach((i, k) => { l[k] = was[i]; x.rows[k] = named[i]; });
      rows = order.map((i) => lines[i]);
    }
  }

  if (isMoved(cols) && isInOrder(own.cols)) replaced.push('another order of the columns');

  // added there, each after the one it is after
  const used = new Set([...ids.rows, ...ids.cols]);
  const idFor = (id: string | undefined): string => { const x = id !== undefined && !used.has(id) ? id : freshId(); used.add(x); return x; };
  let next = 0;
  const placeOf = new Map<Line | number, number>();
  const places = (l: Line[]): void => { placeOf.clear(); l.forEach((x, i) => { if (x.there !== null) placeOf.set(x.there, i); }); };
  const addTo = (l: Line[], from: (number | null)[], add: (at: number[]) => void): Line[] => {
    places(l);
    const out: Line[][] = Array.from({ length: l.length + 1 }, () => []);
    next = 0;
    from.forEach((was, j) => { const i = placeOf.get(j); if (i !== undefined) { next = i + 1; return; } if (was === null) out[next].push({ was: null, mine: null, there: j }); });
    add(out.flatMap((x, i) => x.map(() => i)));
    return out.flatMap((x, i) => (i < l.length ? [...x, l[i]] : x));
  };
  // (each side can be small, and the two together far more than a table may have)
  const all = (l: Line[], from: (number | null)[], last: Line | null): number => { const met = new Set(l.map((x) => x.there)), n = l.length + from.filter((was, j) => was === null && !met.has(j)).length; return last && n > 1 ? n - 1 : n; };
  checkCells(all(rows, its.rows, lastRow), all(cols, its.cols, lastCol));
  const isNewLine = (x: Line): boolean => x.was === null && x.mine === null;
  // (from the last on, so each goes where it does in the table as it was)
  cols = addTo(cols, its.cols, (at) => { for (const i of at.reverse()) insertColumn(t, i); });
  cols.forEach((x, i) => { if (isNewLine(x)) ids.cols[i] = idFor(its.ids?.cols[x.there!]); });
  rows = addTo(rows, its.rows, (at) => insertRows(t, at));
  rows.forEach((x, i) => { if (isNewLine(x)) ids.rows[i] = idFor(its.ids?.rows[x.there!]); });

  if (lastRow && rows.length > 1) { const i = rows.indexOf(lastRow); deleteRows(t, new Set([i])); rows.splice(i, 1); }
  if (lastCol && cols.length > 1) { const i = cols.indexOf(lastCol); deleteColumn(t, i); cols.splice(i, 1); }

  // merged and split there
  const grid = rowsOf(t), skip = new Set<string>();
  /** A merged cell by the rows and columns there were that are still there in both ('' when it is one cell of them). */
  const joinKey = (s: Span, r: (number | null)[] | null, c: (number | null)[] | null, isKept: (i: number, j: 'r' | 'c') => boolean): string => {
    const list = (from: number, n: number, l: (number | null)[] | null, k: 'r' | 'c'): number[] => Array.from({ length: n }, (_, i) => (l ? l[from + i] : from + i)).filter((i): i is number => i !== null && isKept(i, k));
    const a = list(s.r, s.rows, r, 'r'), b = list(s.c, s.cols, c, 'c');
    return a.length * b.length > 1 ? JSON.stringify([a, b]) : '';
  };
  const joinsIn = (v: Json, l: typeof own | null, isKept: (i: number, j: 'r' | 'c') => boolean): Map<string, Span> => new Map(spans(v).filter(isJoined).map((s) => [joinKey(s, l && l.rows, l && l.cols, isKept) || (l ? `new ${s.r} ${s.c}` : ''), s]));
  const isThere = (i: number, k: 'r' | 'c'): boolean => (k === 'r' ? rowThere : colThere).has(i), isHere = (i: number, k: 'r' | 'c'): boolean => (k === 'r' ? rowMine : colMine).has(i);
  const wereThere = joinsIn(base, null, isThere), wereHere = joinsIn(base, null, isHere), areThere = joinsIn(theirs, its, isThere), areHere = joinsIn(mine, own, isHere);
  /** The cell each place shows (as ownerOf gives it, kept as cells are joined and split here). */
  const cover: Span[][] = rows.map(() => []);
  const put = (s: Span): void => { for (let r = s.r; r < s.r + s.rows; r++) for (let c = s.c; c < s.c + s.cols; c++) cover[r][c] = s; };
  spans(t).forEach(put);
  const splitAt = (r: number, c: number): void => {
    const s = cover[r][c];
    if (!s) return;
    split(t, r, c, s);
    for (let i = s.r; i < s.r + s.rows; i++) for (let j = s.c; j < s.c + s.cols; j++) cover[i][j] = { r: i, c: j, rows: 1, cols: 1 };
  };
  // (one that only got larger there is not split first: it stays as it was when the larger one can't be had)
  const larger = [...areThere].flatMap(([k, s]) => (wereThere.has(k) ? [] : [s])), largerAt = new Map(larger.flatMap((s) => Array.from({ length: s.rows * s.cols }, (_, i) => [`${s.r + Math.floor(i / s.cols)} ${s.c + (i % s.cols)}`, s] as const)));
  const isWithin = (s: Span): boolean => {
    const a = Array.from({ length: s.rows }, (_, i) => rowThere.get(s.r + i)).filter((i) => i !== undefined), b = Array.from({ length: s.cols }, (_, i) => colThere.get(s.c + i)).filter((i) => i !== undefined);
    const x = largerAt.get(`${a[0]} ${b[0]}`);
    return !!x && a.every((i) => i >= x.r && i < x.r + x.rows) && b.every((i) => i >= x.c && i < x.c + x.cols);
  };
  // (where each row and column of the two is, so that very many merged cells are each found at once)
  const placesOf = (l: Line[], k: 'was' | 'there'): Map<number, number> => new Map(l.flatMap((x, i) => { const n = x[k]; return n === null ? [] : [[n, i] as const]; }));
  const [rowsWas, colsWas, rowsThere, colsThere] = [placesOf(rows, 'was'), placesOf(cols, 'was'), placesOf(rows, 'there'), placesOf(cols, 'there')];
  const placesIn = (at: Map<number, number>, from: number, n: number): number[] => Array.from({ length: n }, (_, i) => at.get(from + i)).filter((i): i is number => i !== undefined).sort((x, y) => x - y);
  for (const [k, s] of wereThere) if (k && !areThere.has(k) && !isWithin(s)) {
    const r = placesIn(rowsWas, s.r, s.rows)[0] ?? -1, c = placesIn(colsWas, s.c, s.cols)[0] ?? -1;
    const keyHere = joinKey(s, null, null, isHere);
    if (r >= 0 && c >= 0 && keyHere && wereHere.has(keyHere) && areHere.has(keyHere)) splitAt(r, c);
  }
  for (const [k, s] of areThere) if (!wereThere.has(k)) {
    const a = placesIn(rowsThere, s.r, s.rows), b = placesIn(colsThere, s.c, s.cols);
    if (a.length * b.length < 2) { if (rows[a[0]]?.there !== s.r || cols[b[0]]?.there !== s.c) skip.add(`${s.r} ${s.c}`); continue; }
    const [r0, c0] = [Math.min(...a), Math.min(...b)], [r1, c1] = [a.reduce((x, y) => Math.max(x, y)), b.reduce((x, y) => Math.max(x, y))];
    const isIn = (r: number, c: number): boolean => r >= r0 && r <= r1 && c >= c0 && c <= c1;
    const isFirst = rows[r0].there === s.r && cols[c0].there === s.c && grid[r0][c0] !== null;
    let isFree = isFirst && !isMine(rows[r0], cols[c0]);
    // (in another order here, there can be a row or column between them that is no part of it)
    const isOther = (x: Line, from: number, n: number): boolean => x.there !== null && (x.there < from || x.there >= from + n);
    if (rows.slice(r0, r1 + 1).some((x) => isOther(x, s.r, s.rows)) || cols.slice(c0, c1 + 1).some((x) => isOther(x, s.c, s.cols))) isFree = false;
    // (as one that was made here too)
    const had = isFirst && cover[r0][c0];
    if (had && had.r === r0 && had.c === c0 && r0 + had.rows - 1 === r1 && c0 + had.cols - 1 === c1) continue;
    for (let r = r0; isFree && r <= r1; r++) for (let c = c0; isFree && c <= c1; c++) if ((r !== r0 || c !== c0) && (isMine(rows[r], cols[c]) || (rows[r].there === null && !isEmpty(grid[r][c])) || (cols[c].there === null && !isEmpty(grid[r][c])))) isFree = false;
    // (one that is partly in it would be cut)
    for (let r = r0; isFree && r <= r1; r++) for (let c = c0; isFree && c <= c1; c++) { const x = cover[r][c]; isFree = !!x && isIn(x.r, x.c) && isIn(x.r + x.rows - 1, x.c + x.cols - 1); }
    if (!isFree) { skip.add(`${s.r} ${s.c}`); replaced.push(quoted(T[s.r][s.c]), 'merged cells'); continue; }
    const first = (grid[r0][c0] = cloneJson(partsOf(grid[r0][c0])!)) as Json;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (r !== r0 || c !== c0) grid[r][c] = null;
    if (r1 > r0) first.rowspan = r1 - r0 + 1;
    if (c1 > c0) first.colspan = c1 - c0 + 1;
    put({ r: r0, c: c0, rows: r1 - r0 + 1, cols: c1 - c0 + 1 });
  }

  // what the cells say, and how they look
  rows.forEach((r, i) => { if (r.there !== null) cols.forEach((c, j) => {
    if (c.there === null || skip.has(`${r.there} ${c.there}`)) return;
    const h = T[r.there!][c.there], x = partsOf(h);
    if (!x) return;
    const isAdded = r.was === null || c.was === null, isNew = isAdded && (r.mine === null || c.mine === null), b = isAdded ? { text: '' } : partsOf(B[r.was!][c.was!]);
    if (isSame(x, b)) return;
    if (grid[i][j] === null) {
      if (isEmpty(h)) return;
      // (under cells merged here: a new one is not hidden, one that was merged here with the others is said)
      if (!isNew) { replaced.push(quoted(h)); return; }
      if (!cover[i][j]) return;
      splitAt(i, j); replaced.push('merged cells');
    }
    const m = isNew ? b : partsOf(M[r.mine!][c.mine!]), now = grid[i][j];
    if (!m || isSame(m, b)) {
      const joins = isJsonObject(now) ? JOINS.filter((k) => Object.hasOwn(now, k)) : [];
      if (!isJsonObject(h) && !joins.length) { grid[i][j] = h; if (isFloat(T[r.there!], c.there)) markFloat(grid[i], j); return; }
      const made = cloneJson(x);
      for (const k of joins) made[k] = (now as Json)[k];
      grid[i][j] = made;
    } else if (!isSame(m, x)) {
      if (typeof now === 'string') grid[i][j] = { text: now };
      if (isJsonObject(grid[i][j])) mergeParts(b ?? {}, m, x, grid[i][j] as Json, replaced, h); else replaced.push(quoted(h));
    }
  }); });

  // each column's alignment and width, and which rows are headings
  const listOf = (v: Json, k: string): unknown[] => (Array.isArray(v[k]) ? v[k] : []);
  for (const [k, none] of [['columns', 'center'], ['widths', null]] as const) {
    if (k === 'widths' && (theirs.widths !== undefined && !Array.isArray(theirs.widths))) continue;
    const [b, m, h] = [base, mine, theirs].map((v) => listOf(v, k)), one = (l: unknown[], i: number | null): unknown => (i === null ? none : l[i] ?? none);
    cols.forEach((c, i) => {
      if (c.there === null || isSame(one(h, c.there), one(b, c.was)) && c.was !== null) return;
      // (a column both added: nothing was chosen for it there)
      if (c.was === null && c.mine !== null && isSame(one(h, c.there), none)) return;
      if (c.mine !== null && !isSame(one(m, c.mine), one(b, c.was))) { if (!isSame(one(m, c.mine), one(h, c.there))) replaced.push('formatting'); return; }
      if (!Array.isArray(t[k])) { if (one(h, c.there) === none) return; t[k] = []; }
      const l = t[k] as unknown[];
      while (l.length < cols.length) l.push(none);
      l[i] = cloneJson(one(h, c.there));
      if (isFloat(h, c.there)) markFloat(l, i);
    });
  }
  const [hb, hm, ht] = [base, mine, theirs].map(heads);
  const isHead = (r: Line): boolean => {
    const m = r.mine !== null && r.mine < hm, h = r.there !== null && r.there < ht;
    return r.there === null ? m : r.was === null ? h || m : m !== r.was < hb ? m : h;
  };
  let n = rows.findIndex((r) => !isHead(r));
  if (n < 0) n = rows.length;
  /** How many of the rows that are in all three are headings in one of them. */
  const inAll = rows.filter((r) => r.was !== null && r.mine !== null && r.there !== null);
  const [were, now, there] = [inAll.filter((r) => r.was! < hb), inAll.filter((r) => r.mine! < hm), inAll.filter((r) => r.there! < ht)].map((l) => l.length);
  // (another number for the rows there were, here and there: the one entered here stays, with the rows put in above its last heading. When rows
  // were moved among the headings, as many as keep the most rows what they are here, heading or not: none only if that keeps more)
  if (now !== were && there !== were && now !== there) {
    n = 0;
    let wrong = 0, fewest = Infinity;
    for (const [i, r] of rows.entries()) {
      if (r.mine === null) continue;
      if (r.mine >= hm) wrong++;
      else if (--wrong < fewest) { fewest = wrong; n = i + 1; }
    }
    if (fewest > 0) n = 0;
    replaced.push(HEADS);
  }
  // (headings are the first rows: one after a row that is none here can't be one)
  else if (rows.slice(n).some(isHead)) replaced.push(HEADS);
  if (Object.hasOwn(mine, 'header_rows')) t.header_rows = mine.header_rows; else delete t.header_rows;
  if (heads(t) !== n) t.header_rows = n;
  return { table: t, replaced, isBoth: false };
}

/**
 * The same for all there is in a table: what goes with its rows and columns is put together only
 * when both changed it, and each other thing (its label, footnotes, look) is the file's unless it
 * was changed in `mine` (`replaced` says so when both changed it). The caption is left as `mine` has it.
 */
export function mergeWhole(base: Json, mine: Json, theirs: Json, room = MAX_EDITED_CELLS): Merged {
  const changed = (a: Json, b: Json, k: string): boolean => JSON.stringify(a[k]) !== JSON.stringify(b[k]);
  const inGrid = (a: Json, b: Json): boolean => GRID_KEYS.some((k) => k !== IDS_KEY && changed(a, b, k));
  const table = cloneJson(mine), take = (from: Json, k: string): void => putKey(table, from, k);
  let told: Told = { replaced: [], isBoth: false };
  if (inGrid(mine, base) && inGrid(theirs, base) && inGrid(theirs, mine)) {
    const got = mergeTables(base, mine, theirs, room);
    told = got;
    for (const k of GRID_KEYS) take(got.table, k);
  } else if (!inGrid(mine, base)) {
    const isSameRows = !changed(theirs, base, 'rows');
    for (const k of GRID_KEYS) if (k !== IDS_KEY || Object.hasOwn(theirs, k) || !isSameRows) take(theirs, k);
    // (none in the file, of other rows than there were: numbered as they are there)
    if (!Object.hasOwn(theirs, IDS_KEY) && !isSameRows) tableIds(table);
  }
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) if (!isGridKey(k) && k !== 'id' && k !== CAPTION_KEY) {
    if (!changed(mine, base, k)) take(theirs, k);
    else if (isOneOfTwo(base, mine, theirs, k)) told.replaced.push(k === 'footnotes' ? 'other footnotes' : k === 'label' ? 'another label' : 'formatting');
  }
  return { ...told, table };
}
/** Whether both changed one thing of a table's that isn't in its rows and columns, each to another. */
export const isOneOfTwo = (base: Json, mine: Json, theirs: Json, k: string): boolean => !isGridKey(k) && k !== 'id' && k !== CAPTION_KEY && !isSame(mine[k], base[k]) && !isSame(theirs[k], base[k]) && !isSame(mine[k], theirs[k]);
const isGridKey = (k: string): boolean => (GRID_KEYS as readonly string[]).includes(k);

/** The parts of one cell that both changed, into `out` (the editor's): each that only the file has another of is the file's. */
function mergeParts(b: Json, m: Json, h: Json, out: Json, replaced: string[], cell: unknown, isLook = false): void {
  const isPictureMine = !isLook && !isSame(m.image, b.image);
  for (const k of new Set([...Object.keys(h), ...Object.keys(b)])) {
    if (k === '__proto__' || isSame(h[k], b[k]) || isSame(h[k], m[k])) continue;
    if (isSame(m[k], b[k]) && !(k === 'image_width' && isPictureMine)) {
      if (!Object.hasOwn(h, k)) { delete out[k]; continue; }
      out[k] = cloneJson(h[k] as Json);
      if (isFloat(h, k)) markFloat(out, k);
    } else if ((isLook || k === FORMAT_KEY) && isJsonObject(h[k]) && isJsonObject(m[k]) && isJsonObject(out[k])) mergeParts(isJsonObject(b[k]) ? b[k] : {}, m[k], h[k], out[k], replaced, cell, true);
    else replaced.push(isLook ? 'formatting' : k === 'text' ? quoted(cell) : k.startsWith('image') ? 'a picture' : 'formatting');
  }
}
