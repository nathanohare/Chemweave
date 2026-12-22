// Looking values up in a table: VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH and XMATCH, matching as
// Excel does (text ignoring case, wildcards in exact matches, sorted data searched by halving).
// CHOOSE, OFFSET and INDIRECT need the formula itself, so they live with the formula engine.
import { asBlock, at, isBlock, numArg, omitted, optBool, optNumber, scalar, vector } from './args';
import { hasWildcards, wildcardRegex } from './fn-criteria';
import { ERR, compareValues, isError, toNumber } from './values';
/** Values of one kind compare: numbers with numbers, text with text, TRUE/FALSE with TRUE/FALSE. */
const kind = (v) => (v === null ? 'empty' : isError(v) ? 'error' : typeof v);
/** A test for an exact match of x (text ignores case; with `wild`, text may use * ? ~). */
function exactTest(x, wild) {
    if (typeof x === 'string' && wild && hasWildcards(x)) {
        const re = wildcardRegex(x);
        return (v) => typeof v === 'string' && re.test(v);
    }
    const k = kind(x);
    return (v) => kind(v) === k && compareValues(v, x) === 0;
}
/** The first (or, from the end, the last) position holding x; −1 when none. */
function exactIndex(v, x, wild, fromEnd = false) {
    const test = exactTest(x, wild);
    if (fromEnd) {
        for (let i = v.held - 1; i >= 0; i--)
            if (test(v.get(i)))
                return i;
    }
    else
        for (let i = 0; i < v.held; i++)
            if (test(v.get(i)))
                return i;
    return -1;
}
/**
 * Bisect directly on `v` (0 .. v.held − 1), skipping values of other kinds without allocating an
 * index array. Every matching-kind element below the split satisfies `goRight`; every one at or
 * above does not. Returns the last matching-kind index satisfying `goRight` (when `wantLast`) or
 * the first not satisfying it (when `!wantLast`), or −1.
 */
function binarySearch(v, x, goRight, wantLast) {
    const k = kind(x);
    let lo = 0, hi = v.held, lastLeft = -1, firstRight = -1;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        let r = mid;
        while (r < hi && kind(v.get(r)) !== k)
            r++;
        if (r === hi) {
            hi = mid;
            continue;
        }
        if (goRight(compareValues(v.get(r), x))) {
            lastLeft = r;
            lo = r + 1;
        }
        else {
            firstRight = r;
            hi = mid;
        }
    }
    return wantLast ? lastLeft : firstRight;
}
/**
 * Searching data sorted ascending (or descending) by halving, as Excel does for an approximate
 * match: the last position whose value is at or below x (at or above, descending). Only values
 * of x's kind take part. −1 when none.
 */
function sortedIndex(v, x, descending) {
    return binarySearch(v, x, (c) => (descending ? c >= 0 : c <= 0), true);
}
/** The first position, in sorted data, whose value is at or above x (at or below, descending). */
function sortedIndexAbove(v, x, descending) {
    return binarySearch(v, x, (c) => (descending ? c > 0 : c < 0), false);
}
/**
 * XMATCH's search. mode: 0 exact, −1 exact or next smaller, 1 exact or next larger, 2 wildcard.
 * search: 1 first to last, −1 last to first, 2 halving through ascending data, −2 descending.
 */
function xmatch(v, x, mode, search) {
    if (search === 2 || search === -2) {
        const desc = search === -2;
        if (mode === 2)
            return exactIndex(v, x, true);
        if (mode === 0) {
            const i = desc ? sortedIndexAbove(v, x, true) : sortedIndex(v, x, false);
            return i >= 0 && compareValues(v.get(i), x) === 0 ? i : -1;
        }
        if (mode === -1)
            return desc ? sortedIndexAbove(v, x, true) : sortedIndex(v, x, false);
        if (mode === 1)
            return desc ? sortedIndex(v, x, true) : sortedIndexAbove(v, x, false);
        return -1;
    }
    const fromEnd = search === -1;
    if (mode === 0 || mode === 2)
        return exactIndex(v, x, mode === 2, fromEnd);
    const k = kind(x);
    let best = -1;
    for (let s = 0; s < v.held; s++) {
        const i = fromEnd ? v.held - 1 - s : s;
        const val = v.get(i);
        if (kind(val) !== k)
            continue;
        const c = compareValues(val, x);
        if (c === 0)
            return i;
        if (mode === -1 ? c > 0 : c < 0)
            continue;
        if (best < 0 || (mode === -1 ? compareValues(val, v.get(best)) > 0 : compareValues(val, v.get(best)) < 0))
            best = i;
    }
    return best;
}
/** Whole numbers from an argument, as Excel cuts them (2.9 → 2). */
const whole = (x) => Math.trunc(x);
/** Row (or column) i of a block, as an array. */
function line(b, i, byRow) {
    if (byRow)
        return { block: [b.block[i] ? [...b.block[i]] : []], h: 1, w: b.w, array: b.array };
    return { block: b.block.map((r) => [r[i] ?? null]), h: b.h, w: 1, array: b.array };
}
/** VLOOKUP and HLOOKUP. */
const tableLookup = (byRow) => ({
    min: 3, max: 4,
    fn: (args) => {
        const x = scalar(args[0]);
        if (isError(x))
            return x;
        const t = asBlock(args[1]);
        const k = numArg(args, 2);
        if (isError(k))
            return k;
        const approx = optBool(args, 3, true);
        if (isError(approx))
            return approx;
        const n = whole(k);
        if (n < 1)
            return ERR.value(`The ${byRow ? 'row' : 'column'} number must be 1 or more`);
        if (n > (byRow ? t.h : t.w))
            return ERR.ref(`The table has only ${byRow ? t.h : t.w} ${byRow ? 'rows' : 'columns'}`);
        const first = byRow
            ? { n: t.w, held: Math.min(t.w, t.block[0]?.length ?? 0), get: (j) => at(t, 0, j) }
            : { n: t.h, held: Math.min(t.h, t.block.length), get: (i) => at(t, i, 0) };
        const i = approx ? sortedIndex(first, x, false) : exactIndex(first, x, true);
        if (i < 0)
            return ERR.na(`${typeof x === 'string' ? `"${x}"` : String(x)} was not found`);
        return byRow ? at(t, n - 1, i) : at(t, i, n - 1);
    },
});
export const LOOKUP_FUNCTIONS = {
    VLOOKUP: tableLookup(false),
    HLOOKUP: tableLookup(true),
    // LOOKUP(x, look in, [result]): the largest value at or below x in sorted data, and what is in the
    // same place of the result row or column; without one, a block wider than tall is looked up in
    // its first row and gives its last row, any other in its first column and gives its last column
    LOOKUP: {
        min: 2, max: 3,
        fn: (args) => {
            const x = scalar(args[0]);
            if (isError(x))
                return x;
            const b = asBlock(args[1]);
            const byRow = b.w > b.h;
            const look = args.length > 2 ? vector(args[1]) : byRow
                ? { n: b.w, held: Math.min(b.w, b.block[0]?.length ?? 0), get: (j) => at(b, 0, j) }
                : { n: b.h, held: Math.min(b.h, b.block.length), get: (i) => at(b, i, 0) };
            if (!look)
                return ERR.na('LOOKUP looks in one row or one column');
            const i = sortedIndex(look, x, false);
            if (i < 0)
                return ERR.na(`${typeof x === 'string' ? `"${x}"` : String(x)} was not found`);
            if (args.length < 3)
                return byRow ? at(b, b.h - 1, i) : at(b, i, b.w - 1);
            const res = vector(args[2]);
            if (!res)
                return ERR.na('The result range of LOOKUP is one row or one column');
            return i < res.n ? res.get(i) : ERR.na('The result range is shorter than the range looked in');
        },
    },
    // MATCH(x, row or column, [1 sorted ascending | 0 exact | −1 sorted descending]): the position found
    MATCH: {
        min: 2, max: 3,
        fn: (args) => {
            const x = scalar(args[0]);
            if (isError(x))
                return x;
            const v = vector(args[1]);
            if (!v)
                return ERR.na('MATCH looks in one row or one column');
            const t = optNumber(args, 2, 1);
            if (isError(t))
                return t;
            const type = Math.sign(whole(t));
            const i = type === 0 ? exactIndex(v, x, true) : sortedIndex(v, x, type < 0);
            return i < 0 ? ERR.na('Not found') : i + 1;
        },
    },
    XMATCH: {
        min: 2, max: 4,
        fn: (args) => {
            const x = scalar(args[0]);
            if (isError(x))
                return x;
            const v = vector(args[1]);
            if (!v)
                return ERR.value('XMATCH looks in one row or one column');
            const mode = optNumber(args, 2, 0), search = optNumber(args, 3, 1);
            if (isError(mode))
                return mode;
            if (isError(search))
                return search;
            if (![0, -1, 1, 2].includes(whole(mode)) || ![1, -1, 2, -2].includes(whole(search)))
                return ERR.value('Match mode is 0, −1, 1 or 2; search mode 1, −1, 2 or −2');
            const i = xmatch(v, x, whole(mode), whole(search));
            return i < 0 ? ERR.na('Not found') : i + 1;
        },
    },
    // XLOOKUP(x, look in, return from, [if not found], [match mode], [search mode])
    XLOOKUP: {
        min: 3, max: 6,
        fn: (args) => {
            const x = scalar(args[0]);
            if (isError(x))
                return x;
            const v = vector(args[1]);
            if (!v)
                return ERR.value('XLOOKUP looks in one row or one column');
            const ret = asBlock(args[2]);
            // (one cell to look in is read as a column when what is returned from is one row, as Excel does)
            const look = asBlock(args[1]);
            const byCol = look.w === 1 && (look.h > 1 || ret.h === 1);
            if ((byCol ? ret.h : ret.w) !== v.n)
                return ERR.value('The range to return from must be as long as the range looked in');
            const mode = optNumber(args, 4, 0), search = optNumber(args, 5, 1);
            if (isError(mode))
                return mode;
            if (isError(search))
                return search;
            if (![0, -1, 1, 2].includes(whole(mode)) || ![1, -1, 2, -2].includes(whole(search)))
                return ERR.value('Match mode is 0, −1, 1 or 2; search mode 1, −1, 2 or −2');
            const i = xmatch(v, x, whole(mode), whole(search));
            if (i < 0)
                return omitted(args, 3) ? ERR.na('Not found') : args[3];
            // a single row or column to return from gives one value; a wider block gives the whole row (or column)
            if (byCol)
                return ret.w === 1 ? at(ret, i, 0) : line(ret, i, true);
            return ret.h === 1 ? at(ret, 0, i) : line(ret, i, false);
        },
    },
    // INDEX(block, row, [column]): one value, or with 0 a whole column (or row)
    INDEX: {
        min: 2, max: 3,
        fn: (args) => {
            const b = asBlock(args[0]);
            const r0 = numArg(args, 1);
            if (isError(r0))
                return r0;
            const c0 = optNumber(args, 2, NaN);
            if (isError(c0))
                return c0;
            let r = whole(r0), c = Number.isNaN(c0) ? NaN : whole(c0);
            // one index into a single row picks the column
            if (Number.isNaN(c)) {
                if (b.h === 1 && b.w > 1) {
                    c = r;
                    r = 1;
                }
                else
                    c = b.w === 1 ? 1 : 0;
            }
            if (r < 0 || c < 0)
                return ERR.value('INDEX needs row and column numbers of 0 or more');
            if (r > b.h || c > b.w)
                return ERR.ref('Outside the block');
            if (r === 0 && c === 0)
                return b;
            if (r === 0)
                return b.w === 1 ? b : line(b, c - 1, false);
            if (c === 0)
                return b.h === 1 ? b : line(b, r - 1, true);
            return at(b, r - 1, c - 1);
        },
    },
    ROWS: { min: 1, max: 1, fn: (args) => (isBlock(args[0]) ? args[0].h : 1) },
    COLUMNS: { min: 1, max: 1, fn: (args) => (isBlock(args[0]) ? args[0].w : 1) },
};
/** CHOOSE's index: a whole number from 1 to the number of choices. */
export function chooseIndex(v, count) {
    const n = toNumber(v);
    if (isError(n))
        return n;
    const i = whole(n);
    return i < 1 || i > count ? ERR.value(`CHOOSE takes a number from 1 to ${count}`) : i;
}
