// Two versions of one table put together: what an open table editor has, and what its file has now,
// after another program, person or window changed it (project.ts, saveTableEdits). What was done
// there is done again in the editor's table with the commands' own functions (tables.ts), so the
// header rows, the columns' widths and alignment, and merged cells go with their rows and columns.
// Which row or column is which: by their IDs when the file still has its own, else by what they say.

import { copyFloats, cloneJson, dumpPyJson, isFloat, markFloat } from './pyjson';
import { IDS_KEY, idsIn, type FiledIds } from './ids';
import { cellTexts, freshId } from './table-ids';
import { columnsOf, isEmptyCell, isSameName, namesIn, rowsOf as rowsThere } from './merge/tables';
import { FORMAT_KEY, colCount, deleteColumn, deleteRow, insertColumn, insertRow, isJsonObject, ownerOf, rowsOf, spans, split, squareUp, tableIds, type Span } from './tables';
import { NONE as COVERED } from './merge/registers';
import type { Json } from './project';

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
const quoted = (v: unknown): string => { const t = String(partsOf(v)?.text ?? partsOf(v)?.value ?? '').trim().replace(/\s+/g, ' '); return t ? `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”` : 'an empty cell'; };
const isJoined = (s: Span): boolean => s.rows > 1 || s.cols > 1;

/** Which row and column of `from` each of `to` is (null: a new one), and the IDs of `to` when they are of the same kind. */
function linesOf(from: Json, to: Json): { rows: (number | null)[]; cols: (number | null)[]; ids: { rows: string[]; cols: string[] } | null } {
  const n = colCount(from), m = colCount(to), a = idsIn(from, rowsOf(from).length, n), b = idsIn(to, rowsOf(to).length, m);
  // (those numbered by place are of the table that was numbered)
  if (a && b && (from[IDS_KEY] as FiledIds).from === (to[IDS_KEY] as FiledIds).from) {
    const at = (had: string[], has: string[]): (number | null)[] => { const m2 = new Map(had.map((id, i) => [id, i])); return has.map((id) => m2.get(id) ?? null); };
    return { rows: at(a.rows, b.rows), cols: at(a.cols, b.cols), ids: b };
  }
  const x = cellTexts(rowsOf(from), n), y = cellTexts(rowsOf(to), m), h: [number, number] = [heads(from), heads(to)];
  const cols = columnsOf(x, y, n, m, h), rows = rowsThere(x, y, cols, h);
  // (rows changed where they were, as many as there were: the same ones when their name was only put right or added to, or without names, when half of what they say is the same)
  const names = namesIn(x, h[0]).filter((c) => cols.includes(c)), left = new Set(x.keys());
  for (const i of rows) if (i !== null) left.delete(i);
  const isOne = (i: number, j: number): boolean => {
    const at = (c: number): string => y[j][cols.indexOf(c)];
    // (a cell covered by one that is merged now says nothing about its row)
    const told = names.filter((c) => at(c) !== COVERED);
    if (told.some((c) => /\p{L}/u.test(quoted(rowsOf(from)[i][c])))) return told.every((c) => isSameName(x[i][c], at(c)));
    const says = cols.flatMap((c) => (c !== null && !isEmptyCell(x[i][c]) && at(c) !== COVERED ? [c] : []));
    if (!says.length) return y[j].includes(COVERED);
    return 2 * says.filter((c) => x[i][c] === at(c)).length >= says.length;
  };
  for (let j = 0; j < rows.length; j++) if (rows[j] === null) {
    let end = j;
    while (end < rows.length && rows[end] === null) end++;
    const start = j ? rows[j - 1]! + 1 : 0, stop = end < rows.length ? rows[end]! : x.length;
    if (stop - start === end - j) for (let k = 0; k < end - j; k++) if (left.has(start + k) && isOne(start + k, j + k)) rows[j + k] = start + k;
    j = end;
  }
  return { rows, cols, ids: null };
}

/**
 * `mine` and `theirs`, both made from `base` (all squared up): the table with what either changed.
 * Where both changed one thing `mine` stays, and `replaced` says what `theirs` has there, in words
 * for a message ("“85”", "a deleted row"). A file whose table says nothing at all (damaged, or
 * emptied by mistake) takes nothing out: `mine` stays as it is.
 */
export function mergeTables(base: Json, mine: Json, theirs: Json): { table: Json; replaced: string[] } {
  const t: Json = {};
  for (const k of GRID_KEYS) if (Object.hasOwn(mine, k)) t[k] = cloneJson(mine[k] as Json);
  copyFloats(mine, t);
  const replaced: string[] = [], B = rowsOf(base), M = rowsOf(mine), T = rowsOf(theirs);
  if (T.every((r) => r.every(isEmpty)) && !B.every((r) => r.every(isEmpty))) return { table: t, replaced };
  squareUp(t);
  if (!tableIds(t)) { delete t[IDS_KEY]; tableIds(t); }
  const own = linesOf(base, mine), its = linesOf(base, theirs);
  const placed = (l: (number | null)[]): Map<number, number> => new Map(l.flatMap((i, j) => (i === null ? [] : [[i, j] as const])));
  const rowThere = placed(its.rows), colThere = placed(its.cols), rowMine = placed(own.rows), colMine = placed(own.cols);
  let rows: Line[] = own.rows.map((was, i) => ({ was, mine: i, there: was === null ? null : rowThere.get(was) ?? null }));
  const cols: Line[] = own.cols.map((was, i) => ({ was, mine: i, there: was === null ? null : colThere.get(was) ?? null }));
  const at = (l: unknown[][], r: number | null, c: number | null): unknown => (r === null || c === null ? undefined : l[r][c]);
  /** (The table's own lists, which its commands keep.) */
  const ids = tableIds(t)!;
  /** Whether the editor has changed a cell since, or typed in a new one. */
  const isMine = (r: Line, c: Line): boolean => {
    const m = at(M, r.mine, c.mine);
    if (r.mine === null || c.mine === null) return false;
    return r.was === null || c.was === null ? !isEmpty(m) : !isSame(partsOf(m), partsOf(B[r.was][c.was]));
  };

  // taken out there, unless something was typed in it here
  let hasJoins = spans(t).some(isJoined);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].was === null || rows[i].there !== null || rows.length < 2) continue;
    if (cols.some((c) => isMine(rows[i], c))) { replaced.push('a deleted row'); continue; }
    if (hasJoins) deleteRow(t, i); else { ids.rows.splice(i, 1); rowsOf(t).splice(i, 1); }
    rows.splice(i, 1);
  }
  for (let i = cols.length - 1; i >= 0; i--) {
    if (cols[i].was === null || cols[i].there !== null || cols.length < 2) continue;
    if (rows.some((r) => isMine(r, cols[i]))) { replaced.push('a deleted column'); continue; }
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
  if (!isInOrder(rows.map((r) => r.there)) && isInOrder(own.rows)) {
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

  // added there, each after the one it is after
  const used = new Set([...ids.rows, ...ids.cols]);
  const idFor = (id: string | undefined): string => { const x = id !== undefined && !used.has(id) ? id : freshId(); used.add(x); return x; };
  hasJoins = spans(t).some((s) => s.rows > 1);
  let next = 0;
  const placeOf = new Map<Line | number, number>();
  const places = (l: Line[]): void => { placeOf.clear(); l.forEach((x, i) => { if (x.there !== null) placeOf.set(x.there, i); }); };
  const addTo = (l: Line[], from: (number | null)[], add: (i: number, there: number) => void): void => {
    places(l);
    // (how many were put in so far, before a place: only those after one another are, so each place is looked up as it was and moved on by them)
    const out: { at: number; there: number }[] = [];
    next = 0;
    from.forEach((was, j) => { const i = placeOf.get(j); if (i !== undefined) next = i + 1; else if (was === null) out.push({ at: next, there: j }); });
    out.map((x, k) => ({ ...x, k })).sort((a, b) => b.at - a.at || b.k - a.k).forEach((x) => { add(x.at, x.there); l.splice(x.at, 0, { was: null, mine: null, there: x.there }); });
  };
  addTo(cols, its.cols, (i, j) => { insertColumn(t, i); ids.cols[i] = idFor(its.ids?.cols[j]); });
  addTo(rows, its.rows, (i, j) => {
    if (hasJoins) insertRow(t, i); else { ids.rows.splice(i, 0, ''); rowsOf(t).splice(i, 0, cols.map(() => ({ text: '' }))); }
    ids.rows[i] = idFor(its.ids?.rows[j]);
  });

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
  for (const [k, s] of wereThere) if (k && !areThere.has(k)) {
    const r = rows.findIndex((x) => x.was !== null && x.was >= s.r && x.was < s.r + s.rows), c = cols.findIndex((x) => x.was !== null && x.was >= s.c && x.was < s.c + s.cols);
    const keyHere = joinKey(s, null, null, isHere);
    if (r >= 0 && c >= 0 && keyHere && wereHere.has(keyHere) && areHere.has(keyHere)) split(t, r, c);
  }
  for (const [k, s] of areThere) if (!wereThere.has(k)) {
    const within = (l: Line[], from: number, n: number): number[] => l.flatMap((x, i) => (x.there !== null && x.there >= from && x.there < from + n ? [i] : []));
    const a = within(rows, s.r, s.rows), b = within(cols, s.c, s.cols);
    if (a.length * b.length < 2) { if (rows[a[0]]?.there !== s.r || cols[b[0]]?.there !== s.c) skip.add(`${s.r} ${s.c}`); continue; }
    const [r0, c0] = [Math.min(...a), Math.min(...b)], [r1, c1] = [a.reduce((x, y) => Math.max(x, y)), b.reduce((x, y) => Math.max(x, y))];
    const isIn = (r: number, c: number): boolean => r >= r0 && r <= r1 && c >= c0 && c <= c1;
    const isFirst = rows[r0].there === s.r && cols[c0].there === s.c && grid[r0][c0] !== null;
    let isFree = isFirst && !isMine(rows[r0], cols[c0]);
    // (as one that was made here too)
    const had = isFirst && ownerOf(t, r0, c0);
    if (had && had.r === r0 && had.c === c0 && r0 + had.rows - 1 === r1 && c0 + had.cols - 1 === c1) continue;
    for (let r = r0; isFree && r <= r1; r++) for (let c = c0; isFree && c <= c1; c++) if ((r !== r0 || c !== c0) && (isMine(rows[r], cols[c]) || (rows[r].there === null && !isEmpty(grid[r][c])) || (cols[c].there === null && !isEmpty(grid[r][c])))) isFree = false;
    if (isFree) isFree = spans(t).every((x) => !isJoined(x) || isIn(x.r, x.c) === isIn(x.r + x.rows - 1, x.c + x.cols - 1) && (isIn(x.r, x.c) || x.r > r1 || x.c > c1 || x.r + x.rows - 1 < r0 || x.c + x.cols - 1 < c0));
    if (!isFree) { skip.add(`${s.r} ${s.c}`); replaced.push(quoted(T[s.r][s.c]), 'merged cells'); continue; }
    const first = (grid[r0][c0] = cloneJson(partsOf(grid[r0][c0])!)) as Json;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (r !== r0 || c !== c0) grid[r][c] = null;
    if (r1 > r0) first.rowspan = r1 - r0 + 1;
    if (c1 > c0) first.colspan = c1 - c0 + 1;
  }

  // what the cells say, and how they look
  rows.forEach((r, i) => { if (r.there !== null) cols.forEach((c, j) => {
    if (c.there === null || skip.has(`${r.there} ${c.there}`)) return;
    const h = T[r.there!][c.there], x = partsOf(h);
    if (!x) return;
    const isNew = r.was === null || c.was === null, b = isNew ? { text: '' } : partsOf(B[r.was!][c.was!]);
    if (isSame(x, b)) return;
    if (grid[i][j] === null) {
      if (isEmpty(h)) return;
      // (under cells merged here: a new one is not hidden, one that was merged here with the others is said)
      if (!isNew) { replaced.push(quoted(h)); return; }
      const o = ownerOf(t, i, j);
      if (!o) return;
      split(t, o.r, o.c); replaced.push('merged cells');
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
    return r.there === null ? m : r.was === null ? h : m !== r.was < hb ? m : h;
  };
  let n = rows.findIndex((r) => !isHead(r));
  if (n < 0) n = rows.length;
  if (Object.hasOwn(mine, 'header_rows')) t.header_rows = mine.header_rows; else delete t.header_rows;
  if (heads(t) !== n) t.header_rows = n;
  return { table: t, replaced };
}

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
