// What a function is given: single values, and blocks of cells (A1:C9) or arrays worked out by
// another function (LINEST, TEXTSPLIT…). Shared by the formula engine and its function tables.
import { MAX_COLS, MAX_ROWS } from './refs';
import { CellError, ERR, isError, toBool, toNumber, toText, maxOf } from './values';
export const isBlock = (a) => typeof a === 'object' && a !== null && 'block' in a;
/**
 * A LAMBDA: its parameters' names, the calculation, and the names it can see where it was
 * written. Carried as an error value, so a LAMBDA that ends up in a cell without being called
 * shows #CALC!, as in Excel, and anything that isn't expecting one passes it on as an error.
 */
export class LambdaValue extends CellError {
    params;
    body;
    host;
    constructor(params, body, host) {
        super('#CALC!', 'A LAMBDA needs calling with its values, as in LAMBDA(x, x*2)(5)');
        this.params = params;
        this.body = body;
        this.host = host;
    }
}
/** More than one value: a block of cells, or an array. */
export const isMulti = (a) => isBlock(a) && (a.h > 1 || a.w > 1);
/** The size a block is worked over at: a whole column (or row) stops at the cells in use. */
export function extent(b) {
    return {
        h: b.h >= MAX_ROWS ? Math.max(1, b.block.length) : b.h,
        w: b.w >= MAX_COLS ? maxOf(b.block.map((r) => r.length), 1) : b.w,
    };
}
/** The dimensions rowsOf will materialize, without allocating the rows. */
export function rowSize(a) {
    if (!isBlock(a))
        return { h: 1, w: 1 };
    let { h, w } = extent(a);
    // an explicit range far bigger than any array can be (A1:XFC100000) is read only where the sheet has cells
    if (h * w > MAX_ARRAY) {
        h = Math.max(1, a.block.length);
        w = maxOf(a.block.map((r) => r.length), 1);
    }
    return { h, w };
}
/** Every row of a block, filled out to its full size (empty past the cells it holds). */
export function rowsOf(a) {
    if (!isBlock(a))
        return [[a]];
    const { h, w } = rowSize(a);
    const out = [];
    for (let i = 0; i < h; i++) {
        const src = a.block[i];
        const row = new Array(w);
        for (let j = 0; j < w; j++)
            row[j] = src?.[j] ?? null;
        out.push(row);
    }
    return out;
}
/** The most values an array worked out in a formula may hold. */
export const MAX_ARRAY = 4_000_000;
/**
 * Work `f` out for each value of the arrays among `args`, as Excel does when an array is given
 * where one value is wanted (=A1:A5*2, =LEN(B2:B9)): an array of one row or column stretches
 * to fit the others, and past the end of a smaller one the answer is #N/A.
 */
export function lift(args, f) {
    const ext = args.map((a) => (isBlock(a) ? extent(a) : null));
    let H = 1, W = 1;
    ext.forEach((e) => { if (e) {
        H = Math.max(H, e.h);
        W = Math.max(W, e.w);
    } });
    if (H * W > MAX_ARRAY)
        return ERR.num('The array would be too large');
    const rows = [];
    const vals = new Array(args.length);
    for (let i = 0; i < H; i++) {
        const row = new Array(W);
        for (let j = 0; j < W; j++) {
            for (let k = 0; k < args.length; k++) {
                const a = args[k], e = ext[k];
                if (!e) {
                    vals[k] = a;
                    continue;
                }
                const ii = e.h === 1 ? 0 : i, jj = e.w === 1 ? 0 : j;
                vals[k] = ii < e.h && jj < e.w ? at(a, ii, jj) : ERR.na('Outside the smaller array');
            }
            row[j] = f(vals);
        }
        rows.push(row);
    }
    return array(rows);
}
/** An array worked out by a function, from its rows. */
export const array = (rows) => ({ block: rows, h: rows.length, w: rows[0]?.length ?? 0, array: true });
/** A value as a 1×1 block. */
export const asBlock = (a) => (isBlock(a) ? a : { block: [[a]], h: 1, w: 1 });
/** The value at row i, column j of a block (empty past the cells it holds). */
export const at = (b, i, j) => b.block[i]?.[j] ?? null;
/** A block used where one value is wanted: a single cell gives its value, a worked-out array its first, a larger block of cells #VALUE!. */
export function scalar(a) {
    if (!isBlock(a))
        return a;
    if ((a.h === 1 && a.w === 1) || a.array)
        return at(a, 0, 0);
    return ERR.value('Expected a single value, not a cell range');
}
export function vector(a) {
    const b = asBlock(a);
    if (b.h === 1)
        return { n: b.w, held: Math.min(b.w, b.block[0]?.length ?? 0), get: (i) => at(b, 0, i) };
    if (b.w === 1)
        return { n: b.h, held: Math.min(b.h, b.block.length), get: (i) => at(b, i, 0) };
    return null;
}
/**
 * Two arguments' values side by side, cell for cell in reading order over each one's full size
 * (empty past the cells a block holds, so a range cut to the rows in use still lines up with one
 * that isn't), as SLOPE, CORREL and paired T.TEST read them: `each` is called with each pair
 * (returning false stops). False when the two hold a different number of cells. Only the stretch
 * where either holds a cell is gone through.
 */
export function pairedValues(a, b, each) {
    const size = (x) => (isBlock(x) ? x.h * x.w : 1);
    if (size(a) !== size(b))
        return false;
    const nth = (x, k) => (isBlock(x) ? at(x, Math.floor(k / x.w), k % x.w) : k === 0 ? x : null);
    // the cells either holds: the same shape (the usual case) goes row by row over the rows and
    // columns held, so a wide range with two columns in use doesn't walk every empty column
    if (isBlock(a) && isBlock(b) && a.h === b.h && a.w === b.w) {
        const rows = Math.min(a.h, Math.max(a.block.length, b.block.length));
        const cols = Math.min(a.w, Math.max(maxOf(a.block.map((r) => r.length), 0), maxOf(b.block.map((r) => r.length), 0)));
        for (let i = 0; i < rows; i++)
            for (let j = 0; j < cols; j++)
                if (each(at(a, i, j), at(b, i, j)) === false)
                    return true;
        return true;
    }
    const held = (x) => (isBlock(x) ? Math.min(x.h, x.block.length) * x.w : 1);
    const n = Math.min(size(a), Math.max(held(a), held(b)));
    for (let k = 0; k < n; k++)
        if (each(nth(a, k), nth(b, k)) === false)
            return true;
    return true;
}
/** Every value of an argument, row by row (only the cells a block holds). */
export function flat(a) {
    return isBlock(a) ? a.block.flat() : [a];
}
/** The numbers among the arguments, as SUM sees them: in blocks only numbers count; typed arguments are read as numbers. */
export function numbers(args, skipErrors = false) {
    const out = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (isBlock(a)) {
            for (const row of a.block)
                for (const v of row) {
                    if (typeof v === 'number')
                        out.push(v);
                    else if (isError(v) && !skipErrors)
                        return v;
                }
        }
        else {
            if (a === null)
                continue;
            if (omitted(args, i)) {
                out.push(0);
                continue;
            }
            const x = toNumber(a);
            if (isError(x)) {
                if (!skipErrors)
                    return x;
                continue;
            }
            out.push(x);
        }
    }
    return out;
}
/** The empty slots (as in ROUND(A1,)) of the arguments a function is given, by position. */
const EMPTY_SLOTS = new WeakMap();
/** Mark which of a function's arguments are empty slots, so that omitted() tells them from a written "". */
export function markEmptySlots(args, slots) {
    if (slots.size)
        EMPTY_SLOTS.set(args, slots);
    return args;
}
/** Whether optional argument i was left out (missing, or an empty slot as in ROUND(A1,)); a written "" is not left out. */
export const omitted = (args, i) => i >= args.length || (EMPTY_SLOTS.get(args)?.has(i) ?? false);
/** The arguments from position k on, with their empty slots kept marked (NPV(0.1,100,,200) reads its third as 0). */
export function argsFrom(args, k) {
    const slots = EMPTY_SLOTS.get(args);
    const rest = args.slice(k);
    return slots ? markEmptySlots(rest, new Set([...slots].filter((i) => i >= k).map((i) => i - k))) : rest;
}
/** New arguments in the places of `args` (one for one), with the same empty slots marked. */
export function argsLike(args, next) {
    const slots = EMPTY_SLOTS.get(args);
    return slots ? markEmptySlots(next, slots) : next;
}
/** Optional number argument i, `dflt` when left out. */
export function optNumber(args, i, dflt) {
    if (omitted(args, i))
        return dflt;
    // a written "" (or a "" from a cell) is text, not a number: #VALUE! as in Excel, so MATCH(x, r, "")
    // is neither the default (sorted) match nor read as 0 (exact)
    const v = scalar(args[i]);
    return v === '' ? ERR.value('"" is not a number') : toNumber(v);
}
/** Optional TRUE/FALSE argument i: `dflt` when missing; an empty slot is FALSE, as Excel reads VLOOKUP(x,A:B,2,). */
export function optBool(args, i, dflt) {
    if (i >= args.length)
        return dflt;
    if (omitted(args, i))
        return false;
    // a blank cell is FALSE; a written "" is text, not TRUE or FALSE (#VALUE!), as in Excel
    const v = scalar(args[i]);
    return v === null ? false : toBool(v);
}
/** Argument i as a number. */
export const numArg = (args, i) => (omitted(args, i) ? 0 : toNumber(scalar(args[i])));
/** Argument i as text. */
export const textArg = (args, i) => toText(scalar(args[i]));
/** The first error among some worked-out values, if any. */
export function firstError(...vs) {
    for (const v of vs)
        if (isError(v))
            return v;
    return null;
}
