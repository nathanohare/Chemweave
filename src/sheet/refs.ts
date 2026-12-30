// Cell addresses as Excel writes them: columns A, B … Z, AA …, rows from 1, "$" for a part that
// stays put when a formula is copied. Inside the program rows and columns count from 0.
import { trimChars } from '../text/space-runs';

/** Excel's limits: 16,384 columns (A to XFD) and 1,048,576 rows. */
export const MAX_COLS = 16384;
export const MAX_ROWS = 1048576;

/** One number for a cell, for maps keyed by cell. */
export const keyOf = (row: number, col: number): number => row * MAX_COLS + col;
export const rowOf = (key: number): number => Math.floor(key / MAX_COLS);
export const colOf = (key: number): number => key % MAX_COLS;

/** Column 0 → "A", 26 → "AA". */
export function colName(col: number): string {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** "A" → 0, "aa" → 26; −1 when not a column name. */
export function colIndex(name: string): number {
  if (!/^[A-Za-z]{1,3}$/.test(name)) return -1;
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1 < MAX_COLS ? n - 1 : -1;
}

/** "B3" for row 2, column 1. */
export const cellName = (row: number, col: number): string => `${colName(col)}${row + 1}`;

/** A cell in a formula: where it is, and which parts are fixed with "$". */
export interface CellRef {
  row: number;
  col: number;
  absRow: boolean;
  absCol: boolean;
}

/** A block of cells, corners included (r1 ≤ r2, c1 ≤ c2). */
export interface Range {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

/** "$B$3" → a reference; null when not a cell address. */
export function parseCellRef(s: string): CellRef | null {
  const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})$/.exec(s);
  if (!m) return null;
  const col = colIndex(m[2]);
  const row = Number(m[4]) - 1;
  if (col < 0 || row < 0 || row >= MAX_ROWS) return null;
  return { row, col, absCol: m[1] === '$', absRow: m[3] === '$' };
}

export function formatCellRef(r: CellRef): string {
  return `${r.absCol ? '$' : ''}${colName(r.col)}${r.absRow ? '$' : ''}${r.row + 1}`;
}

/** "A1:C5" (or one cell, "B2") → a range, corners in order; null when not one. */
export function parseRange(s: string): Range | null {
  const [a, b = a] = s.split(':');
  const p = parseCellRef(a.replace(/\$/g, '')), q = parseCellRef(b.replace(/\$/g, ''));
  if (!p || !q) return null;
  return normRange({ r1: p.row, c1: p.col, r2: q.row, c2: q.col });
}

/** A block typed in a window: "A1:C5", "B2", whole columns "B:D" or whole rows "3:5" ($ signs and lower case too); null when it isn't one. */
export function typedRange(s: string): Range | null {
  // (a $ goes before a column's letters or a row's number: "A$:B", "A$B:C" and "1$2:3" are no blocks)
  if (/\$(?![A-Z\d])|[A-Z]\$[A-Z]|\d\$/i.test(s)) return null;
  const t = s.trim().replace(/\$/g, '').toUpperCase(), m = /^(?:([A-Z]{1,3}):([A-Z]{1,3})|(\d{1,7}):(\d{1,7}))$/.exec(t);
  if (!m) return parseRange(t);
  const r = m[1] ? parseRange(`${m[1]}1:${m[2]}${MAX_ROWS}`) : parseRange(`A${m[3]}:${colName(MAX_COLS - 1)}${m[4]}`);
  return r && fitsOnSheet(r) ? r : null;
}

export function normRange(r: Range): Range {
  return { r1: Math.min(r.r1, r.r2), c1: Math.min(r.c1, r.c2), r2: Math.max(r.r1, r.r2), c2: Math.max(r.c1, r.c2) };
}

/** "A1:C5", or "B2" for a single cell. */
export function rangeName(r: Range): string {
  const a = cellName(r.r1, r.c1), b = cellName(r.r2, r.c2);
  return a === b ? a : `${a}:${b}`;
}

export const inRange = (r: Range, row: number, col: number): boolean => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2;

/** Whether a range lies inside the sheet's bounds (0..MAX_ROWS-1, 0..MAX_COLS-1). */
export const fitsOnSheet = (r: Range): boolean => r.r1 >= 0 && r.c1 >= 0 && r.r2 < MAX_ROWS && r.c2 < MAX_COLS;

/** Is a range wholly in another? */
export const within = (a: Range, b: Range): boolean => a.r1 >= b.r1 && a.r2 <= b.r2 && a.c1 >= b.c1 && a.c2 <= b.c2;

export const rangesOverlap = (a: Range, b: Range): boolean => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;

/** The parts of a block outside another (up to four: above, below, left and right of it). */
export function rangeMinus(a: Range, b: Range): Range[] {
  if (!rangesOverlap(a, b)) return [a];
  const out: Range[] = [];
  if (a.r1 < b.r1) out.push({ r1: a.r1, c1: a.c1, r2: b.r1 - 1, c2: a.c2 });
  if (a.r2 > b.r2) out.push({ r1: b.r2 + 1, c1: a.c1, r2: a.r2, c2: a.c2 });
  const r1 = Math.max(a.r1, b.r1), r2 = Math.min(a.r2, b.r2);
  if (a.c1 < b.c1) out.push({ r1, c1: a.c1, r2, c2: b.c1 - 1 });
  if (a.c2 > b.c2) out.push({ r1, c1: b.c2 + 1, r2, c2: a.c2 });
  return out;
}

export const sameRange = (a: Range, b: Range): boolean => a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;

/** Number of cells in a range. */
export const rangeSize = (r: Range): number => (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);

/**
 * Why Excel would refuse a sheet name, or null when it takes it: 1 to 31 characters, none of
 * \ / ? * [ ] :, no apostrophe at the start or end, not "History" (Excel keeps it), and not the
 * name of another sheet in `others`, capitals or not.
 */
export function sheetNameProblem(name: string, others: readonly string[] = []): string | null {
  if (!name) return 'A sheet needs a name.';
  if (name.length > 31) return 'A sheet name can be at most 31 characters long.';
  if (/[\\/?*[\]:]/.test(name)) return 'A sheet name can\'t hold any of \\ / ? * [ ] :';
  if (/^'|'$/.test(name)) return 'A sheet name can\'t start or end with an apostrophe.';
  if (name.toLowerCase() === 'history') return 'Excel keeps the sheet name "History" for itself.';
  if (others.some((o) => o.toLowerCase() === name.toLowerCase())) return `There is already a sheet called "${name}".`;
  return null;
}

/** A sheet name Excel takes, made from any text (see sheetNameProblem): "Name (2)" when `others` has it already. */
export function fixSheetName(name: string, others: readonly string[] = []): string {
  return sheetNamer(others)(name);
}

/** The names of a file's sheets, in order, each as fixSheetName makes it with those before it as the others. */
export function fixSheetNames(list: readonly string[]): string[] {
  return list.map(sheetNamer([]));
}

/** Makes sheet names one after another, each unlike `others` and those made before it. */
function sheetNamer(others: readonly string[]): (name: string) => string {
  const taken = new Set(others.map((o) => o.toLowerCase()));
  // (the next number to try for the start of a name and the number's length, so many sheets of one name are not counted
  // through again for each of them)
  const next = new Map<string, number>();
  const cut = (t: string, room = 31) => trimChars(t.slice(0, room), "'");
  const numbered = (b: string): string => {
    for (let digits = 1; ; digits++) {
      const start = cut(b, 31 - digits - 3), key = `${digits} ${start.toLowerCase()}`, end = 10 ** digits;
      let n = next.get(key) ?? Math.max(2, end / 10);
      while (n < end && taken.has(`${start} (${n})`.toLowerCase())) n++;
      next.set(key, n);
      if (n < end) return `${start} (${n})`;
    }
  };
  return (name) => {
    let b = cut(name.replace(/[\\/?*[\]:]/g, '_')) || 'Sheet1';
    if (b.toLowerCase() === 'history') b += '_';
    if (taken.has(b.toLowerCase())) b = numbered(b);
    taken.add(b.toLowerCase());
    return b;
  };
}

/** A list of references split at its commas, those inside a quoted sheet name ('Run 1, 2'!A1) left alone. */
export function splitAreas(text: string): string[] {
  const out: string[] = [];
  let from = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    // (a ' in the name is written twice, so it closes and opens again)
    if (text[i] === "'") quoted = !quoted;
    else if (text[i] === ',' && !quoted) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out;
}

/** A sheet name as a formula writes it: quoted when it has spaces or other characters. */
export function quoteSheet(name: string): string {
  // (a name Excel could read as a cell (S1, Q1, FY2024), as row and column (R1C1) or as TRUE or FALSE is quoted too)
  const bare = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !parseCellRef(name) && !/^R(\d+)?C(\d+)?$|^[RC]$/i.test(name) && !/^(true|false)$/i.test(name);
  return bare ? name : `'${name.replace(/'/g, "''")}'`;
}

/** The sheet part of a 3-D reference from sheet a through sheet b, as Excel writes it: Sheet1:Sheet3, or 'My data:Other'
 * quoted as a whole when either name needs quotes (Excel can't read 'My data':'Other'). */
export function quoteSheets(a: string, b: string): string {
  if (a === b) return quoteSheet(a);
  const qa = quoteSheet(a), qb = quoteSheet(b);
  return qa === a && qb === b ? `${a}:${b}` : `'${`${a}:${b}`.replace(/'/g, "''")}'`;
}

/** What a command that inserts rows or columns says when it would push cells with something in them off the sheet (Excel's own refusal, in plain words). */
export const SHIFT_OFF_SHEET = 'To prevent possible loss of data, Chemweave cannot shift nonblank cells off of the worksheet. Clear or move the cells and sparklines at the end of the sheet first.';

/** Whether a cell is in any of these ranges. Many small ones (Select All Found makes one of each cell) are looked up by row or column, not one after another, and those of one row or column by where they start. */
export function insideAny(areas: readonly Range[]): (r: number, c: number) => boolean {
  const MOST = 50, rows = new Map<number, [number, number][]>(), cols = new Map<number, [number, number][]>(), rest: Range[] = [];
  const add = (m: Map<number, [number, number][]>, k: number, from: number, to: number) => { const l = m.get(k); if (l) l.push([from, to]); else m.set(k, [[from, to]]); };
  for (const R of areas) {
    if (R.r2 - R.r1 < MOST) for (let r = R.r1; r <= R.r2; r++) add(rows, r, R.c1, R.c2);
    else if (R.c2 - R.c1 < MOST) for (let c = R.c1; c <= R.c2; c++) add(cols, c, R.r1, R.r2);
    else rest.push(R);
  }
  // each line's pieces in order, those that meet joined: a cell can only be in the last one that starts at or before it
  for (const m of [rows, cols]) for (const [k, list] of m) {
    const joined: [number, number][] = [];
    for (const [from, to] of list.sort((a, b) => a[0] - b[0])) { const last = joined[joined.length - 1]; if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to); else joined.push([from, to]); }
    m.set(k, joined);
  }
  const on = (list: readonly [number, number][] | undefined, i: number): boolean => {
    if (!list) return false;
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][0] <= i) lo = mid + 1; else hi = mid; } // bounded: halves each time
    return lo > 0 && list[lo - 1][1] >= i;
  };
  return (r, c) => on(rows.get(r), c) || on(cols.get(c), r) || rest.some((R) => inRange(R, r, c));
}
