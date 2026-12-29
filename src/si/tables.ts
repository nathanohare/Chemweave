// A table in an SI project's text (SPEC §13k.5): `tables/t-….json` in its owner's folder (a
// Custom section's), with its columns' alignment, rows of cells ({text, colspan, rowspan, align,
// image, image_width}, null for a cell a merged one covers), header-row count, footnotes and
// label. Changed here the way SI Assistant's table editor changes it: rows and columns added
// and removed around merged cells, merging keeps the first picture, splitting leaves it in the
// top-left cell. Whatever else a cell or table holds is kept as it is. Nothing here is user
// interface, so it is tested directly (tests/si-tables.test.ts).

import type { SiFolder } from './folder';
import { safeFilename } from './ids';
import { maxOf } from '../io/min-max';
import { parsePyJson } from './pyjson';
import type { Json } from './project';
import type { Paragraph, Run } from './markup';
import { writeMarkup } from './markup';
import { IDS_KEY, type FiledIds, type TableIds } from './ids';
import { onOneLine } from '../text/one-line';
import { cellTexts, freshId, idsAfterPaste, keepIds } from './table-ids';

export type Align = 'left' | 'center' | 'right';
/** A cell's and a table's look of Chemweave's own (borders, shading…: table-format.ts). */
export const FORMAT_KEY = 'chemweave_format';
type Side = 'top' | 'bottom' | 'left' | 'right';

/** A cell's look (`FORMAT_KEY`) with only the borders on `sides` (a part of a merged cell keeps the lines of the edges it is on). */
function formatOn(cell: Json, sides: Side[]): Json | null {
  const f = dict(cell[FORMAT_KEY]);
  if (!Object.keys(f).length) return null;
  const out: Json = { ...f };
  const b = dict(f.borders);
  const kept: Json = {};
  for (const s of sides) if (b[s] !== undefined) kept[s] = b[s];
  if (Object.keys(kept).length) out.borders = kept; else delete out.borders;
  return Object.keys(out).length ? out : null;
}
/** A cell's span: where it starts, and how many rows and columns it covers. */
export interface Span { r: number; c: number; rows: number; cols: number }

/** Is a value read from a file an object (not a list)? */
export const isJsonObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const dict = (v: unknown): Json => (isJsonObject(v) ? v : {});
/** What `o` itself holds under an id from a text (undefined for "__proto__" or "constructor", which every object has). */
export const ownValue = (o: Json, id: string): unknown => (Object.hasOwn(o, id) ? o[id] : undefined);
const num = (v: unknown, d: number): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 ? n : d; };

/** Where a new table's file goes, from the project folder (an owner's tables/<id>.json, its name one every system can make). */
const tablePath = (ownerFolder: string, id: string): string => [ownerFolder, 'tables', `${safeFilename(id)}.json`].filter(Boolean).join('/');

/** The most files looked at for one table's, among those whose IDs give one name. */
const MOST_ALIKE = 50;

/**
 * Where a table's file is: every reader and writer of one asks here. An ID typed by hand that is
 * no file name (CON, "t.") is kept under a changed one (con_.json), which can be another table's
 * too ("con_"): a file that says it is another's, by an ID kept under that same name, is passed
 * over for the next name (con_~2.json), so no table is read as another or written over it. Its own
 * file is looked for under every such name before a free one is given: the one before it may have
 * been deleted since. One made elsewhere, or by an earlier version, may be under the ID itself:
 * that file is the table's own.
 */
export async function tableFile(folder: Pick<SiFolder, 'exists' | 'readText' | 'entries'>, ownerFolder: string, id: string): Promise<string> {
  const path = tablePath(ownerFolder, id);
  const raw = [ownerFolder, 'tables', `${id}.json`].filter(Boolean).join('/');
  /** Whose a file there is: this table's, another's, one that can't be read, or no table's yet (it isn't there). */
  const whose = async (at: string): Promise<'own' | 'other' | 'unread' | 'free'> => {
    let of: unknown;
    try {
      const text = await folder.readText(at);
      if (text === null) return 'free';
      of = dict(parsePyJson(text)).id;
    } catch { return 'unread'; /* (locked or damaged: whose it is can't be told) */ }
    if (of === id) return 'own';
    // (under its own ID a table is this one whatever ID the file says, as in one copied by hand,
    // unless that ID is the one that is kept under this name)
    // (only there, not under the next names, which are given to one that says it is this table's)
    return at === path && raw === path && !(typeof of === 'string' && tablePath(ownerFolder, of) === path) ? 'own' : 'other';
  };
  const first = await whose(path);
  if (first === 'own') return path;
  // (not one whose ID has a slash that leaves nothing between: "/t" would find the file of "t")
  if (raw !== path && !id.split(/[\\/]/).slice(0, -1).some((x) => /^\.{0,2}$/.test(x.trim())) && (await folder.exists(raw).catch(() => false))) return raw;
  const stem = path.slice(0, -'.json'.length);
  const there = new Set((await folder.entries(path.slice(0, path.lastIndexOf('/')))).map((e) => e.name.toLowerCase()));
  // (a file that can't be read may be this table's: when none says it is, its reader says it can't be read, and nothing is made beside it)
  let unread = first === 'unread' ? path : '', free = first === 'free' ? path : '';
  for (let n = 2; n < MOST_ALIKE; n++) {
    const at = `${stem}~${n}.json`;
    const is = there.has(at.slice(at.lastIndexOf('/') + 1).toLowerCase()) ? await whose(at) : 'free';
    if (is === 'own') return at;
    if (is === 'unread') unread ||= at;
    if (is === 'free') free ||= at;
  }
  if (unread || free) return unread || free;
  throw new Error(`The table “${id.slice(0, 40)}” could not be given a file of its own: too many tables have IDs alike. Give it another ID.`);
}

/** The same, from the owner's folder, as a message names it ("tables/con_.json"). */
export async function tableFileName(folder: Pick<SiFolder, 'exists' | 'readText' | 'entries'>, ownerFolder: string, id: string): Promise<string> {
  const path = await tableFile(folder, ownerFolder, id);
  return ownerFolder ? path.slice(ownerFolder.length + 1) : path;
}

/** A new table: `rows` × `cols` empty cells, the first row its header, every column centred. */
export function newTable(id: string, rows = 3, cols = 3): Json {
  return {
    id,
    label: '',
    header_rows: 1,
    columns: Array.from({ length: cols }, () => 'center'),
    rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ text: '' }))),
    footnotes: [],
  };
}

/** The table's rows (made a list of lists when it isn't one). */
export function rowsOf(t: Json): unknown[][] {
  if (!Array.isArray(t.rows)) t.rows = [];
  const rows = t.rows as unknown[];
  // (the same list each time, so a caller holding it sees the rows added)
  rows.forEach((r, i) => { if (!Array.isArray(r)) rows[i] = []; });
  return rows as unknown[][];
}

export function colCount(t: Json): number {
  return Math.max(0, maxOf(rowsOf(t).map((r) => r.length)), Array.isArray(t.columns) ? t.columns.length : 0);
}

/** The IDs of its rows and columns, to be kept as it is changed (null: they don't fit it). */
export const tableIds = (t: Json): TableIds | null => keepIds(t, rowsOf(t).length, colCount(t));

/** Every row as long as the widest (empty cells added), and a column alignment for each column. */
export function squareUp(t: Json): void {
  const n = colCount(t);
  for (const r of rowsOf(t)) while (r.length < n) r.push({ text: '' });
  const cols = Array.isArray(t.columns) ? (t.columns as unknown[]) : (t.columns = []);
  while (cols.length < n) cols.push('center');
  if (cols.length > n) cols.length = n;
}

/** The most cells the tables open on one page together may have, the empty ones that fill out short rows counted: each is a text box. (Larger ones still print.) */
export const MAX_EDITED_CELLS = 20_000;
/** The same for the tables of a compiled SI, one shown twice counted twice. */
export const MAX_PRINTED_CELLS = 500_000;

/** How many cells a table has once its short rows are filled out (a row or column with none counts too). */
export const tableSize = (t: Json): number => Math.max(1, rowsOf(t).length) * Math.max(1, colCount(t));

/** A cell as an object (a plain string becomes {text}); null for a covered cell. */
export function cellAt(t: Json, r: number, c: number): Json | null {
  // (looked up on its own: this is asked for each cell in turn, and rowsOf goes through every row)
  const row = Array.isArray(t.rows) ? (t.rows as unknown[])[r] : null;
  if (!Array.isArray(row)) return null;
  const v = row[c];
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') { row[c] = { text: v }; return row[c] as Json; }
  return dict(v);
}

/** Every cell that is not covered, with the rows and columns it spans (clipped to the table). */
export function spans(t: Json): Span[] {
  const rows = rowsOf(t), n = colCount(t);
  const out: Span[] = [];
  rows.forEach((row, r) => {
    for (let c = 0; c < n; c++) {
      const v = row[c];
      if (v === null) continue;
      const d = v === undefined || typeof v === 'string' ? {} : dict(v);
      out.push({ r, c, rows: Math.min(num(d.rowspan, 1), rows.length - r), cols: Math.min(num(d.colspan, 1), n - c) });
    }
  });
  return out;
}

/** The cell that shows at (r, c): itself, or the merged cell covering it. */
export function ownerOf(t: Json, r: number, c: number): Span | null {
  return spans(t).find((s) => r >= s.r && r < s.r + s.rows && c >= s.c && c < s.c + s.cols) ?? null;
}

const setSpan = (cell: Json, key: 'rowspan' | 'colspan', n: number): void => { if (n > 1) cell[key] = n; else delete cell[key]; };

/** A new row at `at` (0 = the top). A merged cell it passes through grows to cover it. */
export function insertRow(t: Json, at: number): void {
  insertRows(t, [at]);
}
/** The same for several at once, each where it goes in the table as it is now (one place more than once: that many rows there). */
export function insertRows(t: Json, places: readonly number[]): void {
  squareUp(t);
  const rows = rowsOf(t), n = colCount(t), ids = tableIds(t), at = places.map((i) => Math.max(0, Math.min(rows.length, i))).sort((a, b) => a - b);
  const added: unknown[][] = at.map(() => Array.from({ length: n }, () => ({ text: '' })));
  /** Of the new rows, the first that goes at or after each place. */
  const from: number[] = [];
  for (let i = 0, k = 0; i <= rows.length; i++) { while (k < at.length && at[k] < i) k++; from.push(k); }
  for (const s of spans(t)) {
    if (s.rows < 2) continue;
    const a = from[s.r + 1], b = from[s.r + s.rows];
    if (a === b) continue;
    setSpan(cellAt(t, s.r, s.c)!, 'rowspan', s.rows + b - a);
    for (let k = a; k < b; k++) added[k].fill(null, s.c, s.c + s.cols);
  }
  const put = <T>(l: T[], make: (k: number) => T): void => { const was = l.splice(0); let k = 0; for (let i = 0; i <= was.length; i++) { while (k < at.length && at[k] === i) l.push(make(k++)); if (i < was.length) l.push(was[i]); } };
  put(rows, (k) => added[k]);
  if (ids) put(ids.rows, freshId);
  const head = Number(t.header_rows ?? 1), more = at.filter((i) => i < head).length;
  if (more) t.header_rows = num(t.header_rows, 1) + more;
}

/** Remove row `r`. A merged cell starting there moves down a row; one passing through it gets shorter. */
export function deleteRow(t: Json, r: number): void {
  deleteRows(t, new Set([r]));
}
/** The same for several at once (none when no row would be left). */
export function deleteRows(t: Json, gone: ReadonlySet<number>): void {
  squareUp(t);
  const rows = rowsOf(t), kept = rows.flatMap((_, r) => (gone.has(r) ? [] : [r]));
  if (!kept.length || kept.length === rows.length) return;
  for (const s of spans(t)) {
    if (s.rows < 2) continue;
    let first = -1, n = 0;
    for (let r = s.r; r < s.r + s.rows; r++) if (!gone.has(r)) { if (!n++) first = r; }
    if (!n || n === s.rows) continue;
    const cell = cellAt(t, s.r, s.c)!;
    setSpan(cell, 'rowspan', n);
    // (a merged cell starting on a row taken out goes on in the first one left under it)
    rows[first][s.c] = cell;
  }
  const ids = tableIds(t), keep = <T>(l: T[]): void => { kept.forEach((r, i) => { l[i] = l[r]; }); l.length = kept.length; };
  if (ids) keep(ids.rows);
  const head = Number(t.header_rows ?? 1), less = rows.filter((_, r) => gone.has(r) && r < head).length;
  keep(rows);
  if (less) t.header_rows = Math.max(0, head - less);
}

/** A new column at `at` (0 = the left). A merged cell it passes through grows to cover it. */
export function insertColumn(t: Json, at: number, align: Align = 'center'): void {
  squareUp(t);
  const rows = rowsOf(t), n = colCount(t), ids = tableIds(t);
  at = Math.max(0, Math.min(n, at));
  const covered = new Set<number>();
  for (const s of spans(t)) {
    if (s.c < at && s.c + s.cols > at) {
      setSpan(cellAt(t, s.r, s.c)!, 'colspan', s.cols + 1);
      for (let k = 0; k < s.rows; k++) covered.add(s.r + k);
    }
  }
  rows.forEach((row, r) => row.splice(at, 0, covered.has(r) ? null : { text: '' }));
  (t.columns as unknown[]).splice(at, 0, align);
  ids?.cols.splice(at, 0, freshId());
  // (a column's typed width, SI Assistant's "widths", stays with its column; the new one fits its text)
  if (Array.isArray(t.widths)) { while (t.widths.length < n) t.widths.push(null); t.widths.splice(at, 0, null); }
}

/** Add empty columns after the last until there are `n`, in one pass: one at a time takes minutes for a very wide table. */
export function padColumns(t: Json, n: number): void {
  squareUp(t);
  const had = colCount(t), ids = tableIds(t);
  if (n <= had) return;
  for (const row of rowsOf(t)) while (row.length < n) row.push({ text: '' });
  const cols = t.columns as unknown[];
  while (cols.length < n) cols.push('center');
  if (ids) for (let c = had; c < n; c++) ids.cols.push(freshId());
  // (SI Assistant's "widths": a new column's fits its text)
  if (Array.isArray(t.widths)) {
    // (none left over from columns that went)
    if (t.widths.length > had) t.widths.length = had;
    while (t.widths.length < n) t.widths.push(null);
  }
}

/** Remove column `c`. A merged cell starting there moves right a column; one passing through it gets narrower. */
export function deleteColumn(t: Json, c: number): void {
  squareUp(t);
  const rows = rowsOf(t), n = colCount(t);
  if (n <= 1 || c < 0 || c >= n) return;
  for (const s of spans(t)) {
    if (s.cols < 2 || c < s.c || c >= s.c + s.cols) continue;
    const cell = cellAt(t, s.r, s.c)!;
    setSpan(cell, 'colspan', s.cols - 1);
    if (s.c === c) rows[s.r][c + 1] = cell;
  }
  tableIds(t)?.cols.splice(c, 1);
  for (const row of rows) row.splice(c, 1);
  (t.columns as unknown[]).splice(c, 1);
  if (Array.isArray(t.widths)) t.widths.splice(c, 1);
}

/** The smallest block holding (r0, c0)–(r1, c1) that cuts no merged cell in two. */
export function blockAround(t: Json, r0: number, c0: number, r1: number, c1: number): Span {
  let top = Math.min(r0, r1), bottom = Math.max(r0, r1), left = Math.min(c0, c1), right = Math.max(c0, c1);
  for (let changed = true; changed;) {
    changed = false;
    for (const s of spans(t)) {
      const inside = s.r <= bottom && s.r + s.rows - 1 >= top && s.c <= right && s.c + s.cols - 1 >= left;
      if (!inside) continue;
      if (s.r < top) { top = s.r; changed = true; }
      if (s.c < left) { left = s.c; changed = true; }
      if (s.r + s.rows - 1 > bottom) { bottom = s.r + s.rows - 1; changed = true; }
      if (s.c + s.cols - 1 > right) { right = s.c + s.cols - 1; changed = true; }
    }
  }
  return { r: top, c: left, rows: bottom - top + 1, cols: right - left + 1 };
}

/** Merge a block into its top-left cell: their texts joined with spaces, the first picture kept. */
export function merge(t: Json, b: Span): void {
  squareUp(t);
  b = blockAround(t, b.r, b.c, b.r + b.rows - 1, b.c + b.cols - 1);
  if (b.rows * b.cols < 2) return;
  const rows = rowsOf(t);
  const texts: string[] = [];
  let picture: Json | null = null;
  for (let r = b.r; r < b.r + b.rows; r++) for (let c = b.c; c < b.c + b.cols; c++) {
    const cell = cellAt(t, r, c);
    if (!cell) continue;
    if (typeof cell.text === 'string' && cell.text.trim()) texts.push(cell.text.trim());
    if (!picture && typeof cell.image === 'string' && cell.image) picture = cell;
  }
  const first = cellAt(t, b.r, b.c) ?? {};
  // (its look is the first cell's, with the lines of the block's bottom and right edges from the cells there)
  // (a cell there a merged one covers: that merged one's, whose edge it is)
  const showing = (r: number, c: number): Json | null => { const o = ownerOf(t, r, c); return o ? cellAt(t, o.r, o.c) : null; };
  const bottom = showing(b.r + b.rows - 1, b.c), right = showing(b.r, b.c + b.cols - 1);
  const look = formatOn(first, ['top', 'left']) ?? {};
  const edges: Json = { ...dict(look.borders) };
  for (const [side, from] of [['bottom', b.rows > 1 ? bottom : first], ['right', b.cols > 1 ? right : first]] as const) {
    const x = from ? dict(dict(from[FORMAT_KEY]).borders)[side] : undefined;
    if (x !== undefined) edges[side] = x;
  }
  if (Object.keys(edges).length) look.borders = edges; else delete look.borders;
  if (Object.keys(look).length) first[FORMAT_KEY] = look; else delete first[FORMAT_KEY];
  first.text = texts.join(' ');
  if (picture && picture !== first) {
    first.image = picture.image;
    if (picture.image_width !== undefined) first.image_width = picture.image_width; else delete first.image_width;
  }
  setSpan(first, 'rowspan', b.rows);
  setSpan(first, 'colspan', b.cols);
  for (let r = b.r; r < b.r + b.rows; r++) for (let c = b.c; c < b.c + b.cols; c++) rows[r][c] = r === b.r && c === b.c ? first : null;
}

/** Split a merged cell back into single cells (its text and picture stay in the top-left one). `s`: which one it is, when that is known. */
export function split(t: Json, r: number, c: number, s: Span | null = ownerOf(t, r, c)): void {
  if (!s || (s.rows < 2 && s.cols < 2)) return;
  const rows = rowsOf(t);
  const cell = cellAt(t, s.r, s.c)!;
  delete cell.rowspan;
  delete cell.colspan;
  // (each new cell takes the merged cell's alignment, text size and look, and the lines of the edges it is on)
  const edgesOf = (i: number, k: number): Side[] => [
    ...(i === s.r ? ['top' as const] : []), ...(i === s.r + s.rows - 1 ? ['bottom' as const] : []),
    ...(k === s.c ? ['left' as const] : []), ...(k === s.c + s.cols - 1 ? ['right' as const] : []),
  ];
  const whole = { ...cell };
  for (let i = s.r; i < s.r + s.rows; i++) for (let k = s.c; k < s.c + s.cols; k++) {
    const look = formatOn(whole, edgesOf(i, k));
    const part: Json = i === s.r && k === s.c ? cell : { text: '' };
    if (part !== cell) {
      if (whole.align !== undefined) part.align = whole.align;
      if (whole.size !== undefined) part.size = whole.size;
    }
    if (look) part[FORMAT_KEY] = look; else delete part[FORMAT_KEY];
    rows[i][k] = part;
  }
}

/** A cell's picture: its file (from the owner's folder) and a typed width in cm (0 = its own size). */
export function setPicture(t: Json, r: number, c: number, image: string, widthCm = 0): void {
  const s = ownerOf(t, r, c);
  if (!s) return;
  const cell = cellAt(t, s.r, s.c)!;
  if (image) cell.image = image; else { delete cell.image; delete cell.image_width; return; }
  if (widthCm > 0) cell.image_width = Math.round(widthCm * 100) / 100; else delete cell.image_width;
}

/** The text of a footnote list, one footnote a line; and back. */
export function footnotesOf(t: Json): string[] {
  return Array.isArray(t.footnotes) ? (t.footnotes as unknown[]).map((x) => (typeof x === 'string' ? x : '')) : [];
}

/** A paragraph without the spaces at its start and end. */
function trimmed(p: Paragraph): Paragraph {
  const runs = p.runs.map((r) => ({ ...r }));
  while (runs.length && !(runs[0].text = runs[0].text.trimStart())) runs.shift();
  while (runs.length && !(runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd())) runs.pop();
  return { ...p, runs };
}

/**
 * Pasted cells (from Excel, Word or a sheet) as SI cells: their bold, italics, sub- and
 * superscripts kept, and their merges across and down (a cell a merge covers is null).
 */
export function pastedCells(rows: { runs: { text: string; bold?: boolean; italic?: boolean; underline?: boolean; sub?: boolean; sup?: boolean }[]; span?: number; rowSpan?: number; covered?: true }[][]): Json[][] {
  return rows.map((row) => {
    const out: Json[] = [];
    for (let i = 0; i < row.length; i++) {
      const cell = row[i];
      if (cell.covered) { out.push(null as unknown as Json); continue; }
      const runs: Run[] = cell.runs.map((x) => ({ text: onOneLine(x.text), ...(x.bold ? { bold: true } : {}), ...(x.italic ? { italic: true } : {}), ...(x.underline ? { underline: true } : {}), ...(x.sub ? { valign: 'sub' as const } : x.sup ? { valign: 'super' as const } : {}) }));
      const p: Paragraph = { runs };
      // (its spaces at either end go before it is written: "  ## x" is text, which writeMarkup escapes only where a heading would start)
      const text = writeMarkup([trimmed(p)]).trim();
      const span = Math.max(1, Math.round(cell.span ?? 1)), down = Math.max(1, Math.round(cell.rowSpan ?? 1));
      out.push({ text, ...(span > 1 ? { colspan: span } : {}), ...(down > 1 ? { rowspan: down } : {}) });
      // (the cells a span covers: marked covered where the paste gave them, else made here)
      for (let k = 1; k < span; k++) {
        if (row[i + 1]?.covered) i++;
        out.push(null as unknown as Json);
      }
    }
    return out;
  });
}

/** Put pasted cells into the table from (r, c), adding the rows and columns they need. */
export function pasteCells(t: Json, r: number, c: number, cells: Json[][]): void {
  squareUp(t);
  const rows = rowsOf(t);
  const width = Math.max(0, maxOf(cells.map((x) => x.length)));
  if (!cells.length || !width) return;   // (nothing pasted: no merged cell is split)
  const had = tableIds(t), ids = had && { rows: [...had.rows], cols: [...had.cols] }, before = ids && cellTexts(rows, ids.cols.length);
  padColumns(t, c + width);
  // (rows at the bottom: no merged cell passes through there, so they are plain rows made at once, not one insertRow, which looks over the whole table, for each)
  const n = colCount(t);
  while (rows.length < r + cells.length) rows.push(Array.from({ length: n }, () => ({ text: '' })));
  // (merged cells the paste lands on are split first, so nothing is left half covered)
  // (found in one pass over the table, not once for each cell pasted: a large paste stays quick)
  const last = { r: r + cells.length - 1, c: c + width - 1 };
  for (const s of spans(t)) {
    if ((s.rows > 1 || s.cols > 1) && s.r <= last.r && s.r + s.rows - 1 >= r && s.c <= last.c && s.c + s.cols - 1 >= c) split(t, s.r, s.c);
  }
  cells.forEach((row, i) => {
    for (let k = 0; k < width; k++) {
      const v = row[k];
      if (v === undefined) continue;
      if (v === null) { rows[r + i][c + k] = null; continue; }
      // (the row held, not found again for each cell, which would go over every row: cells times rows)
      const was = rows[r + i][c + k];
      const old = was === null || was === undefined ? null : typeof was === 'string' ? { text: was } : dict(was);
      // (a cell's picture stays: only its text is pasted over)
      rows[r + i][c + k] = { ...(old ?? {}), ...v };
    }
  });
  if (ids && before) t[IDS_KEY] = { ...(t[IDS_KEY] as FiledIds), ...idsAfterPaste(String(t.id), ids, before, cellTexts(rows, n), { r, c }, last, Math.max(0, Math.floor(Number(t.header_rows ?? 1)) || 0)) };
}
