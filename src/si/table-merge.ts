// Two versions of one table put together: what an open table editor has, and what its file has now,
// after another program, person or window changed it (project.ts, saveTableEdits). What was done
// there is done again in the editor's table with the commands' own functions (tables.ts), so the
// header rows, the columns' widths and alignment, and merged cells go with their rows and columns.
// Which row or column is which: by their IDs when the file still has its own, else by what they say.

import { copyFloats, cloneJson, dumpPyJson, isFloat, markFloat } from './pyjson';
import { IDS_KEY, idsIn, type FiledIds } from './ids';
import { cellTexts, freshId } from './table-ids';
import { pushAll } from '../io/min-max';
import { columnsOf, rowsOf as rowsThere } from './merge/tables';
import { FORMAT_KEY, colCount, deleteColumn, deleteRows, insertColumn, insertRows, isJsonObject, rowsOf, spans, split, squareUp, tableIds, type Span } from './tables';
import { CAPTION_KEY } from './object-captions';
import type { Json } from './project';

/** `replaced`: what gave way to what the editor has, and `twice`: the rows and columns that are in the table as each has them, in words for a message ("“85”", "a deleted row"). */
export interface Told { replaced: string[]; twice: string[] }
export interface Merged extends Told { table: Json }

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
  // (the others by their place, as many as there were)
  const left = new Set(x.keys());
  for (const i of rows) if (i !== null) left.delete(i);
  for (let j = 0; j < rows.length; j++) if (rows[j] === null) {
    let end = j;
    while (end < rows.length && rows[end] === null) end++;
    const start = j ? rows[j - 1]! + 1 : 0, stop = end < rows.length ? rows[end]! : x.length;
    if (stop - start === end - j) for (let k = 0; k < end - j; k++) if (left.has(start + k)) rows[j + k] = start + k;
    j = end;
  }
  return { rows, cols, ids: null };
}

/** What a cell says, to the letter, however it looks ('': nothing); null: it is covered by another. */
function contentOf(v: unknown): string | null {
  const x = partsOf(v);
  if (!x) return null;
  const out = Object.keys(x).filter((k) => k !== FORMAT_KEY && k !== 'image_width').map((k) => [k, typeof x[k] === 'string' || typeof x[k] === 'number' ? String(x[k]).trim().replace(/\s+/g, ' ') : x[k]] as const);
  const said = out.filter(([, t]) => t !== '' && t !== null && t !== undefined);
  return said.length ? JSON.stringify(said.sort(([a], [b]) => (a < b ? -1 : 1))) : '';
}

/**
 * `its` (told by what the table says, with no IDs) without the rows and columns that may be other
 * ones now. Nothing in a table says which cells tell what a row is about: a label, a name, a
 * picture, a number. So a row changed both here and there is one row only when neither changed
 * anything it said: what was filled in goes together. Any other is kept twice, as it is here and as
 * it is there, so nothing typed for one compound is ever given to another, by either side. So too
 * a column that was typed in here and has another heading there.
 */
function onlySure(its: ReturnType<typeof linesOf>, own: ReturnType<typeof linesOf>, base: Json, mine: Json, theirs: Json): { rows: (number | null)[]; cols: (number | null)[]; twice: string[]; reworded: string[]; both: Record<'rows' | 'cols', Map<number, number>> } {
  const [B, M, T] = [base, mine, theirs].map((t) => rowsOf(t).map((r) => r.map(contentOf))), [hb, ht] = [heads(base), heads(theirs)];
  const placed = (l: (number | null)[]): Map<number, number> => new Map(l.flatMap((i, j) => (i === null ? [] : [[i, j] as const])));
  const rowMine = placed(own.rows), colMine = placed(own.cols), rows = [...its.rows], cols = [...its.cols];
  const twice: string[] = [], reworded: string[] = [], both = { rows: new Map<number, number>(), cols: new Map<number, number>() };

  const rowThere = placed(rows);
  cols.forEach((c, j) => {
    const k = c === null ? undefined : colMine.get(c);
    if (c === null || k === undefined) return;
    let isOther = false, was = -1;
    for (let r = 0; r < hb; r++) { const t = rowThere.get(r), b = B[r][c], h = t === undefined || t >= ht ? null : T[t][j], m = rowMine.get(r); if (b && h !== null && h !== b && (m === undefined || M[m][k] !== h)) isOther = true; else if (b && h === b && m !== undefined && M[m][k] !== b) was = r; }
    // (reworded here: it says what it was, when anything was typed under it there)
    if (was >= 0 && !isOther && rows.some((r, i) => i >= ht && !!T[i][j] && (r === null || T[i][j] !== B[r][c]))) reworded.push(quoted(rowsOf(base)[was][c]));
    if (isOther && own.rows.some((r, i) => (r === null || r >= hb) && !!M[i][k] && (r === null || M[i][k] !== B[r][c]))) { cols[j] = null; both.cols.set(c, j); twice.push(quoted(rowsOf(mine).find((_, i) => own.rows[i] !== null && !!M[i][k])?.[k])); }
  });

  // (each column there was that is there still: where it is here and there)
  const at = cols.flatMap((c, j) => (c === null ? [] : [{ c, j, k: colMine.get(c) ?? null }])), newMine = own.cols.flatMap((c, k) => (c === null ? [k] : [])), newThere = cols.flatMap((c, j) => (c === null ? [j] : []));
  const isChangedHere = (i: number, k: number): boolean => at.some((x) => x.k !== null && M[k][x.k] !== B[i][x.c]) || newMine.some((c) => !!M[k][c]);
  // (one that says just what it said is that one, wherever it is now)
  const says = (l: (string | null)[], of: 'c' | 'j'): string => JSON.stringify(at.map((x) => l[x[of]]));
  const once = (l: string[]): Map<string, number> => { const m = new Map<string, number>(); l.forEach((t, i) => m.set(t, m.has(t) ? -1 : i)); return m; };
  const were = B.map((l) => says(l, 'c')), wereAt = once(were), are = T.map((l) => says(l, 'j')), areAt = once(are);
  const now = placed(rows);
  were.forEach((t, i) => {
    const j = areAt.get(t), k = rowMine.get(i);
    if (j === undefined || j < 0 || wereAt.get(t) !== i || rows[j] === i || k === undefined || !isChangedHere(i, k) || i < hb !== j < ht) return;
    const from = now.get(i);
    if (from !== undefined) rows[from] = null;
    if (rows[j] !== null) now.delete(rows[j]);
    rows[j] = i; now.set(i, j);
  });
  const joined = new Map<string, Span>(), wholes = new Map<string, boolean>();
  for (const x of spans(theirs)) if (isJoined(x)) for (let r = x.r; r < x.r + x.rows; r++) for (let c = x.c; c < x.c + x.cols; c++) joined.set(`${r} ${c}`, x);
  /** Whether a cell is in the one there was, merged with others there: that says what all of them said. */
  const isMerged = (i: number, c: number, r: number, j: number): boolean => {
    const x = joined.get(`${r} ${j}`), textOf = (v: unknown): string => String(partsOf(v)?.text ?? '').trim();
    if (!x) return false;
    const i0 = i - (r - x.r), c0 = c - (j - x.c), key = `${x.r} ${x.c} ${i0} ${c0}`;
    let is = wholes.get(key);
    if (is === undefined) {
      const old = i0 < 0 || c0 < 0 ? [] : rowsOf(base).slice(i0, i0 + x.rows).flatMap((l) => l.slice(c0, c0 + x.cols).map(textOf)).filter((t) => t);
      wholes.set(key, (is = old.length > 0 && old.join(' ') === textOf(rowsOf(theirs)[x.r][x.c])));
    }
    return is;
  };
  rows.forEach((i, r) => {
    const k = i === null ? undefined : rowMine.get(i);
    if (i === null || k === undefined || (i < hb && r < ht) || !isChangedHere(i, k)) return;
    let isThere = newThere.some((j) => !!T[r][j]), isSure = false, isOther = false;
    for (const x of at) {
      const b = B[i][x.c], h = T[r][x.j], m = (x.k === null ? null : M[k][x.k]) ?? b;
      if (isMerged(i, x.c, r, x.j)) { isSure ||= !!b && m === b; continue; }
      if (h !== b) isThere = true;
      if (h === m) isSure ||= !!h; else if (b || (h && m)) isOther = true;
    }
    if (isThere && (isOther || !isSure)) { rows[r] = null; both.rows.set(i, r); twice.push(quoted(rowsOf(mine)[k].find((_, c) => !!M[k][c]))); }
  });
  return { rows, cols, twice, reworded, both };
}

/**
 * `mine` and `theirs`, both made from `base` (all squared up): the table with what either changed.
 * Where both changed one thing `mine` stays, and `replaced` says what `theirs` has there, in words
 * for a message. A file whose table says nothing at all (damaged, or
 * emptied by mistake) takes nothing out: `mine` stays as it is.
 */
export function mergeTables(base: Json, mine: Json, theirs: Json): Merged {
  const t: Json = {};
  for (const k of GRID_KEYS) if (Object.hasOwn(mine, k)) t[k] = cloneJson(mine[k] as Json);
  copyFloats(mine, t);
  const replaced: string[] = [], B = rowsOf(base), M = rowsOf(mine), T = rowsOf(theirs);
  if (T.every((r) => r.every(isEmpty)) && !B.every((r) => r.every(isEmpty))) return { table: t, replaced: ['an empty table'], twice: [] };
  squareUp(t);
  if (!tableIds(t)) { delete t[IDS_KEY]; tableIds(t); }
  let twice: string[] = [], both = { rows: new Map<number, number>(), cols: new Map<number, number>() };
  const own = linesOf(base, mine), its = linesOf(base, theirs);
  if (!its.ids) { const sure = onlySure(its, own, base, mine, theirs); its.rows = sure.rows; its.cols = sure.cols; ({ twice, both } = sure); pushAll(replaced, sure.reworded); }
  const placed = (l: (number | null)[]): Map<number, number> => new Map(l.flatMap((i, j) => (i === null ? [] : [[i, j] as const])));
  const rowThere = placed(its.rows), colThere = placed(its.cols), rowMine = placed(own.rows), colMine = placed(own.cols);
  let rows: Line[] = own.rows.map((was, i) => ({ was, mine: i, there: was === null ? null : rowThere.get(was) ?? null }));
  let cols: Line[] = own.cols.map((was, i) => ({ was, mine: i, there: was === null ? null : colThere.get(was) ?? null }));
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
  const gone = new Set<number>();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].was === null || rows[i].there !== null || rows.length - gone.size < 2) continue;
    if (both.rows.has(rows[i].was!)) continue;
    if (cols.some((c) => isMine(rows[i], c))) replaced.push('a deleted row'); else gone.add(i);
  }
  deleteRows(t, gone);
  rows = rows.filter((_, i) => !gone.has(i));
  for (let i = cols.length - 1; i >= 0; i--) {
    if (cols[i].was === null || cols[i].there !== null || cols.length < 2 || both.cols.has(cols[i].was!)) continue;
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

  if (!isInOrder(cols.map((c) => c.there)) && isInOrder(own.cols)) replaced.push('another order of the columns');

  // added there, each after the one it is after
  const used = new Set([...ids.rows, ...ids.cols]);
  const idFor = (id: string | undefined): string => { const x = id !== undefined && !used.has(id) ? id : freshId(); used.add(x); return x; };
  let next = 0;
  const placeOf = new Map<Line | number, number>();
  const places = (l: Line[]): void => { placeOf.clear(); l.forEach((x, i) => { if (x.there !== null) placeOf.set(x.there, i); }); };
  const addTo = (l: Line[], from: (number | null)[], twins: ReadonlyMap<number, number>, add: (at: number[]) => void): Line[] => {
    places(l);
    // (one that is here twice, before the editor's own)
    const mineAt = new Map<number, number>();
    l.forEach((x, i) => { const j = x.was === null ? undefined : twins.get(x.was); if (j !== undefined) mineAt.set(j, i); });
    const out: Line[][] = Array.from({ length: l.length + 1 }, () => []);
    next = 0;
    from.forEach((was, j) => { const i = placeOf.get(j); if (i !== undefined) { next = i + 1; return; } if (was !== null) return; const k = mineAt.get(j); out[k ?? next].push({ was: null, mine: null, there: j }); if (k !== undefined) next = k + 1; });
    add(out.flatMap((x, i) => x.map(() => i)));
    return out.flatMap((x, i) => (i < l.length ? [...x, l[i]] : x));
  };
  const isNewLine = (x: Line): boolean => x.was === null && x.mine === null;
  // (from the last on, so each goes where it does in the table as it was)
  cols = addTo(cols, its.cols, both.cols, (at) => { for (const i of at.reverse()) insertColumn(t, i); });
  cols.forEach((x, i) => { if (isNewLine(x)) ids.cols[i] = idFor(its.ids?.cols[x.there!]); });
  rows = addTo(rows, its.rows, both.rows, (at) => insertRows(t, at));
  rows.forEach((x, i) => { if (isNewLine(x)) ids.rows[i] = idFor(its.ids?.rows[x.there!]); });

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
  for (const [k, s] of wereThere) if (k && !areThere.has(k) && !isWithin(s)) {
    const r = rows.findIndex((x) => x.was !== null && x.was >= s.r && x.was < s.r + s.rows), c = cols.findIndex((x) => x.was !== null && x.was >= s.c && x.was < s.c + s.cols);
    const keyHere = joinKey(s, null, null, isHere);
    if (r >= 0 && c >= 0 && keyHere && wereHere.has(keyHere) && areHere.has(keyHere)) splitAt(r, c);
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
    const isNew = r.was === null || c.was === null, b = isNew ? { text: '' } : partsOf(B[r.was!][c.was!]);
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
  return { table: t, replaced, twice };
}

/**
 * The same for all there is in a table: what goes with its rows and columns is put together only
 * when both changed it, and each other thing (its label, footnotes, look) is the file's unless it
 * was changed in `mine`. The caption is left as `mine` has it.
 */
export function mergeWhole(base: Json, mine: Json, theirs: Json): Merged {
  const changed = (a: Json, b: Json, k: string): boolean => JSON.stringify(a[k]) !== JSON.stringify(b[k]);
  const inGrid = (a: Json, b: Json): boolean => GRID_KEYS.some((k) => k !== IDS_KEY && changed(a, b, k));
  const table = cloneJson(mine), take = (from: Json, k: string): void => { if (Object.hasOwn(from, k)) { table[k] = cloneJson(from[k] as Json); if (isFloat(from, k)) markFloat(table, k); } else delete table[k]; };
  let replaced: string[] = [], twice: string[] = [];
  if (inGrid(mine, base) && inGrid(theirs, base) && inGrid(theirs, mine)) {
    const got = mergeTables(base, mine, theirs);
    ({ replaced, twice } = got);
    for (const k of GRID_KEYS) take(got.table, k);
  } else if (!inGrid(mine, base)) {
    const isSameRows = !changed(theirs, base, 'rows');
    for (const k of GRID_KEYS) if (k !== IDS_KEY || Object.hasOwn(theirs, k) || !isSameRows) take(theirs, k);
    // (none in the file, of other rows than there were: numbered as they are there)
    if (!Object.hasOwn(theirs, IDS_KEY) && !isSameRows) tableIds(table);
  }
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) if (!isGridKey(k) && k !== 'id' && k !== CAPTION_KEY && !changed(mine, base, k)) take(theirs, k);
  return { table, replaced, twice };
}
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
