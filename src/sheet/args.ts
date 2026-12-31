// What a function is given: single values, and blocks of cells (A1:C9) or arrays worked out by
// another function (LINEST, TEXTSPLIT…). Shared by the formula engine and its function tables.

import type { EvalHost } from './evaluate';
import type { Node } from './formula';
import { MAX_COLS, MAX_ROWS } from './refs';
import { CellError, ERR, Value, isError, toBool, toNumber, toText, maxOf } from './values';

/**
 * A block of cells given to a function (SUM(A1:A9)), or an array a function worked out. `h`
 * and `w` are its full size; `block` may stop short of that (whole columns are cut to the rows
 * in use), and the cells past its end are empty.
 */
export interface Block {
  block: Value[][];
  h: number;
  w: number;
  /** Worked out by a function rather than read from cells: where one value is wanted, its first is taken. */
  array?: boolean;
  /** Read from cells by A1#: an array though it is one cell. */
  spilled?: true;
  /** Read from cells: the row and column of its top left cell (for @, which picks the cell in the formula's own row or column). */
  at?: { r: number; c: number };
  /** Read from cells on another sheet: its name (unset: the formula's own sheet). */
  sheet?: string;
  /** ROW's numbers: every value is a number (never an error, which would show through a 0 it is multiplied by). */
  counts?: true;
  /** Worked out from whole columns or rows: the value of a cell past the ones `block` holds (unset: empty). */
  beyond?: (i: number, j: number) => Value;
  /** With `beyond`: whole columns or rows only turned about (TRANSPOSE(1:1)), so all cells past the ones held are empty. Shown and joined as far as the ones held, as the columns themselves are. */
  empties?: true;
}
export type Arg = Value | Block;

export type Fn = (args: Arg[], host: EvalHost) => Arg;

export interface FnDef {
  min: number;
  max: number;
  fn: Fn;
}

export const isBlock = (a: Arg): a is Block => typeof a === 'object' && a !== null && 'block' in a;

/**
 * A LAMBDA: its parameters' names, the calculation, and the names it can see where it was
 * written. Carried as an error value, so a LAMBDA that ends up in a cell without being called
 * shows #CALC!, as in Excel, and anything that isn't expecting one passes it on as an error.
 */
export class LambdaValue extends CellError {
  constructor(public params: string[], public body: Node, public host: EvalHost) {
    super('#CALC!', 'A LAMBDA needs calling with its values, as in LAMBDA(x, x*2)(5)');
  }
}

/** More than one value: a block of cells, or an array. */
export const isMulti = (a: Arg): a is Block => isBlock(a) && (a.h > 1 || a.w > 1);

/** The size of the cells a block holds. */
const heldOf = (b: Block): { h: number; w: number } => ({ h: Math.max(1, b.block.length), w: maxOf(b.block.map((r) => r.length), 1) });

/** The size a block is worked over at: a whole column (or row) stops at the cells in use. */
export function extent(b: Block): { h: number; w: number } {
  if (b.empties) return heldOf(b);
  return {
    h: b.h >= MAX_ROWS ? Math.max(1, b.block.length) : b.h,
    w: b.w >= MAX_COLS ? maxOf(b.block.map((r) => r.length), 1) : b.w,
  };
}

/** The dimensions rowsOf will materialize, without allocating the rows. */
export function rowSize(a: Arg): { h: number; w: number } {
  if (!isBlock(a)) return { h: 1, w: 1 };
  let { h, w } = extent(a);
  // an explicit range far bigger than any array can be (A1:XFC100000) is read only where the sheet has cells
  if (h * w > MAX_ARRAY) { h = Math.max(1, a.block.length); w = maxOf(a.block.map((r) => r.length), 1); }
  return { h, w };
}

/** Every row of a block, filled out to its full size (empty past the cells it holds). */
export function rowsOf(a: Arg): Value[][] {
  if (!isBlock(a)) return [[a]];
  const { h, w } = rowSize(a);
  const out: Value[][] = [], held = a.block.length, wide = a.beyond ? maxOf(a.block.map((r) => r.length), 0) : 0;
  // (past the cells an array of whole columns or rows holds, one value stands for the rest of its column or row: pastHeld)
  const below: Value[] = [];
  if (a.beyond && h > held) for (let j = 0; j < w; j++) below.push(j > wide ? below[j - 1] : at(a, held, j));
  for (let i = 0; i < h; i++) {
    const src = a.block[i];
    const row: Value[] = new Array<Value>(w);
    if (!src && a.beyond) for (let j = 0; j < w; j++) row[j] = below[j];
    else {
      const rest = a.beyond && src && src.length < w ? at(a, i, src.length) : null;
      for (let j = 0; j < w; j++) row[j] = src && j < src.length ? src[j] ?? null : rest;
    }
    out.push(row);
  }
  return out;
}

/** The most values an array worked out in a formula may hold. */
export const MAX_ARRAY = 4_000_000;

/** The most cells of a sheet read into a block at once: 28 whole columns filled to the foot of the sheet. */
export const MAX_BLOCK = 30_000_000;

/** The most cells, empty ones too, of a range that a formula works over. */
export const MAX_RANGE = 100_000_000;

/** Thrown where a formula reads a range past that: the whole formula is an error then, as part of it can't tell a wrong 0 from a right one. */
export class TooManyCells extends Error {}

/**
 * Work `f` out for each value of the arrays among `args`, as Excel does when an array is given
 * where one value is wanted (=A1:A5*2, =LEN(B2:B9)): an array of one row or column stretches
 * to fit the others, and past the end of a smaller one the answer is #N/A.
 *
 * Whole columns (or rows) are worked out over the rows in use, but the answer keeps their full
 * size, so A:A="Pd" still matches B:B in SUMPRODUCT and XLOOKUP; a value past those rows is
 * worked out only when it is asked for (beside a longer column of another sheet, say).
 */
export function lift(args: Arg[], f: (vals: Value[], i: number, j: number) => Value): Arg {
  const ext = args.map((a) => (isBlock(a) ? (a.beyond ? heldOf(a) : extent(a)) : null));
  let H = 1, W = 1;
  ext.forEach((e) => { if (e) { H = Math.max(H, e.h); W = Math.max(W, e.w); } });
  if (H * W > MAX_ARRAY) return ERR.num('The array would be too large');
  // each block's own full size
  const full = args.map((a) => (isBlock(a) ? { h: a.h, w: a.w } : null));
  // (whole columns or rows, or an array worked out from them: not an array that is only as large, SEQUENCE(1, 20000))
  const whole = args.map((a) => isBlock(a) && (!a.array || !!a.beyond));
  const rows: Value[][] = [];
  const vals = new Array<Value>(args.length);
  const one = (i: number, j: number): Value => {
    for (let k = 0; k < args.length; k++) {
      const a = args[k], e = full[k];
      if (!e) { vals[k] = a as Value; continue; }
      const ii = e.h === 1 ? 0 : i, jj = e.w === 1 ? 0 : j;
      vals[k] = ii < e.h && jj < e.w ? at(a as Block, ii, jj) : ERR.na('Outside the smaller array');
    }
    return f(vals, i, j);
  };
  for (let i = 0; i < H; i++) {
    const row: Value[] = new Array<Value>(W);
    for (let j = 0; j < W; j++) row[j] = one(i, j);
    rows.push(row);
  }
  // (its full size: that of the whole columns or rows, or of what they were turned into, 16,384 rows for TRANSPOSE(1:1*2))
  let h = H, w = W;
  full.forEach((e, k) => { if (e && whole[k] && e.h > ext[k]!.h) h = Math.max(h, e.h); if (e && whole[k] && e.w > ext[k]!.w) w = Math.max(w, e.w); });
  if (h === H && w === W) return array(rows);
  // (each kept once worked out: one array built on another twice over, again and again, would ask twice as often at every step)
  const known = new Map<number, Value>(), across = full.reduce((n, e) => Math.max(n, e?.w ?? 0), Math.max(MAX_COLS, W));
  const beyond = (i: number, j: number): Value => {
    const k = i * across + j;
    let v = known.get(k);
    if (v === undefined) {
      v = one(i, j);
      if (known.size >= 4096) known.clear();
      known.set(k, v);
    }
    return v;
  };
  return { block: rows, h, w, array: true, beyond };
}

/** An array worked out by a function, from its rows. */
export const array = (rows: Value[][]): Block => ({ block: rows, h: rows.length, w: rows[0]?.length ?? 0, array: true });

/** A value as a 1×1 block. */
export const asBlock = (a: Arg): Block => (isBlock(a) ? a : { block: [[a]], h: 1, w: 1 });

/** The value at row i, column j of a block (empty past the cells it holds). */
export function at(b: Block, i: number, j: number): Value {
  const row = b.block[i];
  if (b.beyond && (!row || j >= row.length)) return b.beyond(i, j);
  return row?.[j] ?? null;
}

/**
 * The values past the ones a block holds, with how many of each, for an array worked out from whole
 * columns or rows (--(A:A="") is 1 for every empty row to the foot of the sheet): down each column
 * (and along each row) they are all worked out from empty cells, so one stands for the rest.
 * `rows` and `cols`: from there on (the block's own held size when not given).
 */
export function pastHeld(b: Block, rows = b.block.length, cols = maxOf(b.block.map((r) => r.length), 0)): { i: number; j: number; n: number }[] {
  if (!b.beyond) return [];
  const down = b.h - rows, across = b.w - cols, out: { i: number; j: number; n: number }[] = [];
  if (down > 0) for (let j = 0; j < cols; j++) out.push({ i: rows, j, n: down });
  if (across > 0) for (let i = 0; i < rows; i++) out.push({ i, j: cols, n: across });
  if (down > 0 && across > 0) out.push({ i: rows, j: cols, n: down * across });
  return out;
}

/** A block used where one value is wanted: a single cell gives its value, a worked-out array its first, a larger block of cells #VALUE!. */
export function scalar(a: Arg): Value {
  if (!isBlock(a)) return a;
  if ((a.h === 1 && a.w === 1) || a.array) return at(a, 0, 0);
  return ERR.value('Expected a single value, not a cell range');
}

/** One row or column of values: its length, how many of them are held, and each value. Null for a block of more than one row and column. */
export interface Vec {
  n: number;
  held: number;
  /** Past the ones held, the one value they all have: empty for a range cut to the cells in use, or what an array of whole columns works out from empty cells. */
  rest?: Value;
  get: (i: number) => Value;
  /** The rows it is read from, and which column (or row) of them it is. */
  from: { block: Value[][]; line: number; byRow: boolean };
}
/** Row `i` (`byRow`) or column `i` of a block. */
export const lineOf = (b: Block, line: number, byRow: boolean): Vec => {
  const n = byRow ? b.w : b.h;
  const held = byRow ? Math.min(b.w, b.block[line]?.length ?? 0) : Math.min(b.h, b.block.length);
  const get = byRow ? (j: number) => at(b, line, j) : (i: number) => at(b, i, line);
  return { n, held, get, from: { block: b.block, line, byRow }, ...(held < n ? { rest: get(held) } : {}) };
};
export function vector(a: Arg): Vec | null {
  const b = asBlock(a);
  if (b.h === 1) return lineOf(b, 0, true);
  if (b.w === 1) return lineOf(b, 0, false);
  return null;
}

/**
 * Two arguments' values side by side, cell for cell in reading order over each one's full size
 * (empty past the cells a block holds, so a range cut to the rows in use still lines up with one
 * that isn't), as SLOPE, CORREL and paired T.TEST read them: `each` is called with each pair
 * and how many cells hold it (returning false stops). False when the two hold a different number of cells. Only the stretch
 * where either holds a cell is gone through.
 */
export function pairedValues(a: Arg, b: Arg, each: (x: Value, y: Value, n: number) => boolean): boolean {
  const size = (x: Arg) => (isBlock(x) ? x.h * x.w : 1);
  if (size(a) !== size(b)) return false;
  const nth = (x: Arg, k: number): Value => (isBlock(x) ? at(x, Math.floor(k / x.w), k % x.w) : k === 0 ? x : null);
  // the cells either holds: the same shape (the usual case) goes row by row over the rows and
  // columns held, so a wide range with two columns in use doesn't walk every empty column
  if (isBlock(a) && isBlock(b) && a.h === b.h && a.w === b.w) {
    const rows = Math.min(a.h, Math.max(a.block.length, b.block.length));
    const cols = Math.min(a.w, Math.max(maxOf(a.block.map((r) => r.length), 0), maxOf(b.block.map((r) => r.length), 0)));
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) if (each(at(a, i, j), at(b, i, j), 1) === false) return true;
    // (past them, where one is worked out from whole columns)
    for (const { i, j, n } of pastHeld(a.beyond ? a : b, rows, cols)) {
      if (each(at(a, i, j), at(b, i, j), n) === false) return true;
    }
    return true;
  }
  const held = (x: Arg) => (isBlock(x) ? Math.min(x.h, x.block.length) * x.w : 1);
  const n = Math.min(size(a), Math.max(held(a), held(b)));
  for (let k = 0; k < n; k++) if (each(nth(a, k), nth(b, k), 1) === false) return true;
  return true;
}

/** Matching pairs of numbers from two blocks the same size, skipping pairs where either isn't a number, as Excel does. */
export interface Pairs {
  xs: number[];
  ys: number[];
  /** How many cells hold each pair (1, but for the empty rows an array of whole columns works out alike). */
  ns: number[];
  /** All of them. */
  n: number;
}
export function pairs(a: Arg, b: Arg, apart = 'The two ranges are different sizes'): Pairs | CellError {
  // (by each range's full size, not the part of it in use, #382)
  const out: Pairs = { xs: [], ys: [], ns: [], n: 0 };
  let bad: CellError | null = null;
  const same = pairedValues(a, b, (x, y, n) => {
    if (isError(x) || isError(y)) { bad = (isError(x) ? x : y) as CellError; return false; }
    if (typeof x === 'number' && typeof y === 'number') { out.xs.push(x); out.ys.push(y); out.ns.push(n); out.n += n; }
    return true;
  });
  if (!same) return ERR.na(apart);
  return bad ?? out;
}

/** The mean of numbers, `ns` of each. */
export function meanOf(xs: number[], ns: number[]): number {
  let s = 0, n = 0;
  for (let i = 0; i < xs.length; i++) { s += xs[i] * ns[i]; n += ns[i]; }
  return s / n;
}

/**
 * How far each number is from the mean of them all (`ns` of each), and that mean, both taken from the first number on: the mean of
 * numbers near 1E15 can fall between those that can be held, but their differences are exact. `past`: how far any number is from it.
 */
export function offMean(xs: number[], ns: number[]): { mean: number; off: number[]; past: (x: number) => number } {
  if (!xs.length) return { mean: NaN, off: [], past: () => NaN };
  const first = xs[0], from = xs.map((x) => x - first), m = meanOf(from, ns);
  // (from -1E308 to 1E308, a difference is past the largest number where the mean isn't)
  if (!Number.isFinite(m) || !from.every(Number.isFinite)) { const mean = meanOf(xs, ns); return { mean, off: xs.map((x) => x - mean), past: (x) => x - mean }; }
  return { mean: first + m, off: from.map((d) => d - m), past: (x) => x - first - m };
}

/** Every value of an argument, row by row (only the cells a block holds). */
export function flat(a: Arg): Value[] {
  return isBlock(a) ? a.block.flat() : [a];
}

/** The most numbers listed one by one: more than five whole columns hold (A:E), and few enough to be put in order in a few seconds. */
const MOST_NUMBERS = 16_000_000;

/** The numbers among the arguments, as SUM sees them: in blocks only numbers count; typed arguments are read as numbers. */
export function numbers(args: Arg[], skipErrors = false): number[] | CellError {
  const out: number[] = [];
  let over = false;
  const bad = eachNumber(args, (x, n) => {
    if (out.length + n > (n > 1 ? MAX_ARRAY : MOST_NUMBERS)) { over = true; return true; }
    for (let k = 0; k < n; k++) out.push(x);
    return false;
  }, skipErrors);
  return bad ?? (over ? ERR.num('The array would be too large') : out);
}

/**
 * The same numbers one after another, each with how many times it comes there: once, but for what the
 * empty rows of a whole column worked out give, a million of them at a time (SUM needn't list them).
 * `each` says true to have no more of them.
 */
export function eachNumber(args: Arg[], each: (x: number, n: number) => boolean | void, skipErrors = false): CellError | null {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (isBlock(a)) {
      for (const row of a.block) for (const v of row) {
        if (typeof v === 'number') { if (each(v, 1)) return null; }
        else if (isError(v) && !skipErrors) return v;
      }
      for (const { i: r, j, n } of pastHeld(a)) {
        const v = at(a, r, j);
        if (isError(v) && !skipErrors) return v;
        if (typeof v === 'number' && each(v, n)) return null;
      }
    } else {
      if (a === null) continue;
      if (omitted(args, i)) { each(0, 1); continue; }
      const x = toNumber(a);
      if (isError(x)) { if (!skipErrors) return x; continue; }
      each(x, 1);
    }
  }
  return null;
}

/** The empty slots (as in ROUND(A1,)) of the arguments a function is given, by position. */
const EMPTY_SLOTS = new WeakMap<Arg[], ReadonlySet<number>>();

/** Mark which of a function's arguments are empty slots, so that omitted() tells them from a written "". */
export function markEmptySlots(args: Arg[], slots: ReadonlySet<number>): Arg[] {
  if (slots.size) EMPTY_SLOTS.set(args, slots);
  return args;
}

/** Whether optional argument i was left out (missing, or an empty slot as in ROUND(A1,)); a written "" is not left out. */
export const omitted = (args: Arg[], i: number): boolean => i >= args.length || (EMPTY_SLOTS.get(args)?.has(i) ?? false);

/** The arguments from position k on, with their empty slots kept marked (NPV(0.1,100,,200) reads its third as 0). */
export function argsFrom(args: Arg[], k: number): Arg[] {
  const slots = EMPTY_SLOTS.get(args);
  const rest = args.slice(k);
  return slots ? markEmptySlots(rest, new Set([...slots].filter((i) => i >= k).map((i) => i - k))) : rest;
}

/** New arguments in the places of `args` (one for one), with the same empty slots marked. */
export function argsLike(args: Arg[], next: Arg[]): Arg[] {
  const slots = EMPTY_SLOTS.get(args);
  return slots ? markEmptySlots(next, slots) : next;
}

/** Optional number argument i, `dflt` when left out. */
export function optNumber(args: Arg[], i: number, dflt: number): number | CellError {
  if (omitted(args, i)) return dflt;
  // a written "" (or a "" from a cell) is text, not a number: #VALUE! as in Excel, so MATCH(x, r, "")
  // is neither the default (sorted) match nor read as 0 (exact)
  const v = scalar(args[i]);
  return v === '' ? ERR.value('"" is not a number') : toNumber(v);
}

/** Optional TRUE/FALSE argument i: `dflt` when missing; an empty slot is FALSE, as Excel reads VLOOKUP(x,A:B,2,). */
export function optBool(args: Arg[], i: number, dflt: boolean): boolean | CellError {
  if (i >= args.length) return dflt;
  if (omitted(args, i)) return false;
  // a blank cell is FALSE; a written "" is text, not TRUE or FALSE (#VALUE!), as in Excel
  const v = scalar(args[i]);
  return v === null ? false : toBool(v);
}

/** Argument i as a number. */
export const numArg = (args: Arg[], i: number): number | CellError => (omitted(args, i) ? 0 : toNumber(scalar(args[i])));

/** Argument i as text. */
export const textArg = (args: Arg[], i: number): string | CellError => toText(scalar(args[i]));

/** The first error among some worked-out values, if any. */
export function firstError(...vs: unknown[]): CellError | null {
  for (const v of vs) if (isError(v)) return v;
  return null;
}
