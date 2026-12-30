// Excel's dynamic array functions: FILTER, SORT, SORTBY, UNIQUE and SEQUENCE, and the ones
// that reshape arrays (TRANSPOSE, VSTACK, HSTACK, TAKE, DROP, CHOOSEROWS, CHOOSECOLS, TOCOL,
// TOROW). Their answers are arrays, which spill from the formula's cell into the cells below
// and to the right (see Workbook.recalc).

import { Arg, Block, FnDef, array, asBlock, at, isBlock, numArg, omitted, optBool, optNumber, rowsOf, rowSize, MAX_ARRAY, pastHeld } from './args';
import { CellError, ERR, Value, compareValues, isError, maxOf, toBool, toNumber } from './values';
import { MAX_COLS, MAX_ROWS } from './refs';
import { textKey } from './cell-match';

/** A key for telling values apart as Excel's UNIQUE does: numbers to 15 figures (text: textKey). */
function valueKey(v: Exclude<Value, string>): string {
  if (v === null) return 'e';
  if (typeof v === 'number') return 'n' + Number(v.toPrecision(15));
  if (typeof v === 'boolean') return 'b' + v;
  return 'x' + v.code;
}

const transpose = (rows: Value[][]): Value[][] => (rows[0] ?? []).map((_, j) => rows.map((r) => r[j]));

/** An argument as a whole number. */
function wholeArg(args: Arg[], i: number, dflt: number): number | CellError {
  const x = optNumber(args, i, dflt);
  return isError(x) ? x : Math.trunc(x);
}

/** Sort order for SORT and SORTBY: numbers, then text, then TRUE/FALSE, then errors, with empty cells last. */
function sortCompare(a: Value, b: Value): number {
  const rank = (v: Value) => (v === null ? 4 : isError(v) ? 3 : typeof v === 'boolean' ? 2 : typeof v === 'string' ? 1 : 0);
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra >= 3) return 0;
  return compareValues(a, b);
}

/** sortCompare in an order (1 smallest first, −1 largest first): empty cells go last either way, as in Excel. */
function sortCompareIn(a: Value, b: Value, o: number): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return o * sortCompare(a, b);
}

/** The numbers of an index argument that may be one number or an array of them ({1,2}). */
function indexList(a: Arg): number[] | CellError {
  const out: number[] = [];
  for (const row of rowsOf(a)) for (const v of row) {
    const x = toNumber(v);
    if (isError(x)) return x;
    out.push(Math.trunc(x));
  }
  return out;
}

/**
 * CHOOSEROWS's and CHOOSECOLS's picks: 1 is the first, −1 the last of the `n` in use. Counted from the first, whole columns
 * (or rows) go on to the foot (or side) of the sheet, `full`.
 */
function picks(args: Arg[], from: number, n: number, full: number): number[] | CellError {
  const out: number[] = [];
  for (const a of args.slice(from)) {
    const list = indexList(a);
    if (isError(list)) return list;
    for (const k of list) {
      if (k === 0 || k > Math.max(n, full) || -k > n) return ERR.value(`There are only ${k > 0 ? Math.max(n, full) : n} to choose from`);
      out.push(k > 0 ? k - 1 : n + k);
    }
  }
  return out;
}

/** VSTACK and HSTACK: arrays one after another, short ones padded with #N/A. */
const stack = (down: boolean): FnDef => ({
  min: 1, max: 254,
  fn: (args) => {
    let h = 0, w = 0;
    for (const a of args) {
      const size = rowSize(a);
      h += down ? size.h : size.w;
      w = Math.max(w, down ? size.w : size.h);
      if (h * w > MAX_ARRAY) return ERR.num('The array would be too large');
    }
    const parts = args.map((a) => (down ? rowsOf(a) : transpose(rowsOf(a))));
    // (an error given as an argument is stacked as a value, as Excel does, not the answer)
    const rows: Value[][] = [];
    for (const p of parts) for (const r of p) rows.push(r.length < w ? [...r, ...new Array<Value>(w - r.length).fill(ERR.na())] : r);
    return array(down ? rows : transpose(rows));
  },
});

/** The part of a block of `h` rows and `w` columns that TAKE or DROP gives with these arguments: its first row and column, and the ones after its last. */
export function partOf(take: boolean, args: Arg[], h: number, w: number): { r1: number; r2: number; c1: number; c2: number } | CellError {
  const r = omitted(args, 1) ? null : wholeArg(args, 1, 0), c = omitted(args, 2) ? null : wholeArg(args, 2, 0);
  if (isError(r)) return r;
  if (isError(c)) return c;
  const span = (k: number | null, n: number): [number, number] => {
    if (k === null) return [0, n];
    if (take) return k >= 0 ? [0, Math.min(k, n)] : [Math.max(0, n + k), n];
    return k >= 0 ? [Math.min(k, n), n] : [0, Math.max(0, n + k)];
  };
  const [r1, r2] = span(r, h), [c1, c2] = span(c, w);
  return r2 <= r1 || c2 <= c1 ? ERR.calc('Nothing is left') : { r1, r2, c1, c2 };
}

/**
 * The rows and columns TAKE gives of an array worked out from whole columns or rows (A:A*2), where they go past the cells
 * in use: those are values too, unlike a range's empty cells. A negative count is from the last cell in use. Null where there
 * is no such array, or none are asked for.
 */
function takenPast(args: Arg[]): Arg | null {
  const a = args[0];
  if (!isBlock(a) || !a.beyond || a.empties) return null;
  const r = omitted(args, 1) ? null : wholeArg(args, 1, 0), c = omitted(args, 2) ? null : wholeArg(args, 2, 0), size = rowSize(a);
  if (isError(r) || isError(c) || r === 0 || c === 0) return null;
  /** Along one side: from where, how many are worked out here, and how many there are. */
  const side = (n: number | null, held: number, full: number) => {
    if (n !== null && n < 0) { const k = Math.min(-n, held); return { from: held - k, n: k, all: k }; }
    const k = n !== null && n < full ? n : null;
    return { from: 0, n: k ?? held, all: k ?? full };
  };
  const down = side(r, size.h, a.h), across = side(c, size.w, a.w);
  if (down.from + down.all <= size.h && across.from + across.all <= size.w) return null;
  if (down.n * across.n > MAX_ARRAY) return ERR.num('The array would be too large');
  const get = (i: number, j: number) => at(a, down.from + i, across.from + j);
  const block = Array.from({ length: down.n }, (_, i) => Array.from({ length: across.n }, (__, j) => get(i, j)));
  // (a side not said is all of it: TAKE(A:C*2, , 2) goes on down)
  return { block, h: down.all, w: across.all, array: true, beyond: get };
}

/** TAKE and DROP: the first (or, counted negative, last) rows and columns, or all but those. */
const takeDrop = (take: boolean): FnDef => ({
  min: 2, max: 3,
  fn: (args) => {
    const rows = rowsOf(args[0]), of = partOf(take, args, rows.length, rows[0]?.length ?? 0);
    const more = take ? takenPast(args) : null;
    if (more) return more;
    return isError(of) ? of : array(rows.slice(of.r1, of.r2).map((row) => row.slice(of.c1, of.c2)));
  },
});

/**
 * The rows of two arguments that go together line by line. Whole columns (or rows) are held only as far as their own sheet
 * is in use, so where the two are as tall (or as wide) as each other the shorter is read on to the end of the longer, or to `h` rows (`w` columns).
 */
function alikeRows(a: Arg, b: Arg, h = 0, w = 0): [Value[][], Value[][]] {
  const x = asBlock(a), y = asBlock(b), rx = rowsOf(a), ry = rowsOf(b);
  const tall = x.h === y.h ? Math.max(rx.length, ry.length, h) : 0, wide = x.w === y.w ? Math.max(rx[0]?.length ?? 0, ry[0]?.length ?? 0, w) : 0;
  const upTo = (rows: Value[][], from: Block): Value[][] => {
    const n = Math.max(rows.length, tall), m = Math.max(rows[0]?.length ?? 0, wide);
    // (one value far down one sheet, and a hundred columns of the other: more than an array can hold, and so not alike)
    if ((n === rows.length && m === (rows[0]?.length ?? 0)) || n * m > MAX_ARRAY) return rows;
    return Array.from({ length: n }, (_, i) => Array.from({ length: m }, (__, j) => (i < rows.length && j < rows[i].length ? rows[i][j] : at(from, i, j))));
  };
  return [upTo(rx, x), upTo(ry, y)];
}

/** An array of these rows, which goes on as `beyond` says to `h` rows and `w` columns where the block it is made from (A:A*2) has values past the cells in use. */
const past = (from: Block, rows: Value[][], h: number, w: number, beyond: (i: number, j: number) => Value): Block =>
  (from.beyond ? { block: rows, h, w, array: true, beyond, ...(from.empties ? { empties: true } : {}) } : array(rows));

export const ARRAY_FUNCTIONS: Record<string, FnDef> = {
  // FILTER(array, include, [if empty]): the rows (or columns) whose include value is TRUE
  FILTER: {
    min: 2, max: 3,
    fn: (args) => {
      const [rows, inc] = alikeRows(args[0], args[1]);
      const h = rows.length, w = rows[0]?.length ?? 0;
      const ih = inc.length, iw = inc[0]?.length ?? 0;
      let byRow: boolean;
      const test = (v: Value): boolean | CellError => {
        if (isError(v)) return v;
        if (v === null) return false;
        if (typeof v === 'string') return ERR.value('FILTER\'s include needs TRUE/FALSE or numbers, not text');
        return toBool(v);
      };
      if (iw === 1 && ih === h) byRow = true;
      else if (ih === 1 && iw === w) byRow = false;
      else return ERR.value('The include argument must be one column as tall as the array (or one row as wide)');
      const keep: boolean[] = [];
      for (let k = 0; k < (byRow ? h : w); k++) {
        const b = test(byRow ? inc[k][0] : inc[0][k]);
        if (isError(b)) return b;
        keep.push(b);
      }
      const out = byRow ? rows.filter((_, i) => keep[i]) : rows.map((r) => r.filter((_, j) => keep[j]));
      if (!out.length || !out[0].length) return omitted(args, 2) ? ERR.calc('Nothing passes the filter') : args[2];
      return array(out);
    },
  },
  // SORT(array, [index], [order 1 up / −1 down], [by column]): sorted by a column (or row)
  SORT: {
    min: 1, max: 4,
    fn: (args) => {
      let rows = rowsOf(args[0]);
      const byCol = optBool(args, 3, false);
      if (isError(byCol)) return byCol;
      if (byCol) rows = transpose(rows);
      const idx = omitted(args, 1) ? [1] : indexList(args[1]);
      if (isError(idx)) return idx;
      const ord = omitted(args, 2) ? [1] : indexList(args[2]);
      if (isError(ord)) return ord;
      const w = rows[0]?.length ?? 0;
      for (const k of idx) if (k < 1 || k > w) return ERR.value(`The sort index is 1 to ${w}`);
      for (const o of ord) if (o !== 1 && o !== -1) return ERR.value('The sort order is 1 (smallest first) or −1 (largest first)');
      const keys = idx.map((k, n) => ({ k: k - 1, o: ord[Math.min(n, ord.length - 1)] }));
      const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => {
        for (const { k, o } of keys) { const c = sortCompareIn(a.r[k], b.r[k], o); if (c) return c; }
        return a.i - b.i;
      }).map((x) => x.r);
      return array(byCol ? transpose(sorted) : sorted);
    },
  },
  // SORTBY(array, by array 1, [order 1], …): sorted by other rows or columns of the same length
  SORTBY: {
    min: 2, max: 255,
    fn: (args) => {
      // (whole columns of sheets in use to different rows: as far as the longest. Only sizes here: a copy for each key took minutes with a value at the foot of a sheet)
      const x = asBlock(args[0]);
      let { h, w } = rowSize(args[0]);
      for (let i = 1; i < args.length; i += 2) {
        const y = asBlock(args[i]), k = rowSize(args[i]);
        const n = x.h === y.h ? Math.max(h, k.h) : h, m = x.w === y.w ? Math.max(w, k.w) : w;
        if (n * m <= MAX_ARRAY) { h = n; w = m; }
      }
      const keys: { v: (i: number) => Value; o: number }[] = [];
      // the rows (or columns) before the ones where every key is past the cells it holds, all alike there
      let ends = 0;
      let byRow: boolean | null = null;
      for (let i = 1; i < args.length; i += 2) {
        const y = asBlock(args[i]), k = rowSize(args[i]), kh = x.h === y.h ? Math.max(k.h, h) : k.h, kw = x.w === y.w ? Math.max(k.w, w) : k.w;
        const rowWise = kw === 1 && kh === h;
        const colWise = !rowWise && kh === 1 && kw === w;
        if (!rowWise && !colWise) return ERR.value('Each "by" array is one column as tall as the array to sort (or one row as wide)');
        if (byRow !== null && byRow !== rowWise) return ERR.value('The "by" arrays must all be rows or all columns');
        byRow = rowWise;
        const o = i + 1 < args.length && !omitted(args, i + 1) ? numArg(args, i + 1) : 1;
        if (isError(o)) return o;
        if (Math.trunc(o) !== 1 && Math.trunc(o) !== -1) return ERR.value('The sort order is 1 (smallest first) or −1 (largest first)');
        const held = Math.min(rowWise ? y.block.length : y.block[0]?.length ?? 0, rowWise ? h : w);
        ends = Math.max(ends, held);
        keys.push({ v: rowWise ? (j) => at(y, j, 0) : (j) => at(y, 0, j), o: Math.trunc(o) });
      }
      const n = byRow ? h : w;
      // (those after are sorted as one, and stay in their order)
      // (rows with no key at all come last in their order: not compared with each other, by every key, a million times)
      const first: number[] = [], bare: number[] = [];
      for (let i = 0; i < Math.min(n, ends + 1); i++) (keys.some((k) => k.v(i) !== null) ? first : bare).push(i);
      first.sort((a, b) => {
        for (const k of keys) { const c = sortCompareIn(k.v(a), k.v(b), k.o); if (c) return c; }
        return a - b;
      });
      const order: number[] = [];
      for (const list of [first, bare]) for (const i of list) { order.push(i); if (i === ends) for (let j = ends + 1; j < n; j++) order.push(j); }
      const cell = (i: number, j: number): Value => at(x, i, j);
      return array(byRow ? order.map((i) => Array.from({ length: w }, (_, j) => cell(i, j))) : Array.from({ length: h }, (_, i) => order.map((j) => cell(i, j))));
    },
  },
  // UNIQUE(array, [by column], [exactly once]): the rows (or columns) without repeats
  UNIQUE: {
    min: 1, max: 3,
    fn: (args) => {
      let rows = rowsOf(args[0]);
      const byCol = optBool(args, 1, false), once = optBool(args, 2, false);
      if (isError(byCol)) return byCol;
      if (isError(once)) return once;
      if (byCol) rows = transpose(rows);
      const count = new Map<string, number>();
      // (a column of SMILES by its own spelling: c1ccccc1 is benzene and C1CCCCC1 cyclohexane)
      // (columns compared with each other are read as one)
      const texts: string[][] = [];
      for (const r of rows) r.forEach((v, j) => { if (typeof v === 'string') (texts[byCol ? 0 : j] ??= []).push(v); });
      const keys = Array.from(texts, (l) => textKey(l ?? []));
      const keyOf = (r: Value[]) => r.map((v, j) => (typeof v === 'string' ? 's' + keys[byCol ? 0 : j](v) : valueKey(v))).join('\u0000');
      const rowKeys = rows.map(keyOf);
      for (const k of rowKeys) count.set(k, (count.get(k) ?? 0) + 1);
      const seen = new Set<string>();
      const out: Value[][] = [];
      for (const [i, r] of rows.entries()) {
        const k = rowKeys[i];
        if (seen.has(k) || (once && count.get(k)! > 1)) continue;
        seen.add(k);
        out.push(r);
      }
      if (!out.length) return ERR.calc('No value appears exactly once');
      return array(byCol ? transpose(out) : out);
    },
  },
  // SEQUENCE(rows, [columns], [start], [step]): numbers counting on across, then down
  SEQUENCE: {
    min: 1, max: 4,
    fn: (args) => {
      const r = wholeArg(args, 0, 1), c = wholeArg(args, 1, 1);
      if (isError(r)) return r;
      if (isError(c)) return c;
      const start = optNumber(args, 2, 1), step = optNumber(args, 3, 1);
      if (isError(start)) return start;
      if (isError(step)) return step;
      if (r < 1 || c < 1) return r === 0 || c === 0 ? ERR.calc('SEQUENCE of no rows or columns') : ERR.value('Rows and columns must be 1 or more');
      if (r * c > MAX_ARRAY) return ERR.num('The array would be too large');
      return array(Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => start + (i * c + j) * step)));
    },
  },
  TRANSPOSE: {
    min: 1, max: 1,
    fn: (args) => {
      const a = args[0];
      if (!isBlock(a)) return a;
      const turned = transpose(rowsOf(a));
      // (whole columns and rows keep their full size, so they go with an array worked out from others: TRANSPOSE(1:1)="b" with TRANSPOSE(2:2*1))
      if (!a.array && (a.h >= MAX_ROWS || a.w >= MAX_COLS)) return { block: turned, h: a.w, w: a.h, array: true, beyond: () => null, empties: true };
      return past(a, turned, a.w, a.h, (i, j) => at(a, j, i));
    },
  },
  VSTACK: stack(true),
  HSTACK: stack(false),
  TAKE: takeDrop(true),
  DROP: takeDrop(false),
  CHOOSEROWS: {
    min: 2, max: 255,
    fn: (args) => {
      const a = asBlock(args[0]), rows = rowsOf(a), w = rows[0]?.length ?? 0;
      const p = picks(args, 1, rows.length, a.h);
      if (isError(p)) return p;
      if (p.length * w > MAX_ARRAY) return ERR.num('The array would be too large');
      return past(a, p.map((i) => rows[i] ?? Array.from({ length: w }, (_, j) => at(a, i, j))), p.length, a.w, (i, j) => at(a, p[i], j));
    },
  },
  CHOOSECOLS: {
    min: 2, max: 255,
    fn: (args) => {
      const a = asBlock(args[0]), rows = rowsOf(a), w = rows[0]?.length ?? 0;
      const p = picks(args, 1, w, a.w);
      if (isError(p)) return p;
      if (p.length * rows.length > MAX_ARRAY) return ERR.num('The array would be too large');
      return past(a, rows.map((r, i) => p.map((j) => (j < w ? r[j] : at(a, i, j)))), a.h, p.length, (i, j) => at(a, i, p[j]));
    },
  },
  // TOCOL and TOROW(array, [ignore: 0 nothing, 1 blanks, 2 errors, 3 both], [by column])
  TOCOL: { min: 1, max: 3, fn: (args) => toLine(args, true) },
  TOROW: { min: 1, max: 3, fn: (args) => toLine(args, false) },
  // SUMPRODUCT(array1, array2, …): the products of matching values, added up (anything not a number counts as 0)
  SUMPRODUCT: {
    min: 1, max: 255,
    fn: (args) => {
      // sized by each range's full size, not the part in use, so whole columns on sheets in use to
      // different rows still match (#382); past every held cell the products are all 0
      const all = args.map(asBlock);
      const h = all[0].h, w = all[0].w;
      if (all.some((b) => b.h !== h || b.w !== w)) return ERR.value('The arrays must be the same size');
      const rows = Math.min(h, maxOf(all.map((b) => b.block.length), 0));
      const cols = Math.min(w, maxOf(all.map((b) => maxOf(b.block.map((r) => r.length), 0)), 0));
      const product = (i: number, j: number): number | CellError => {
        let p = 1;
        for (const b of all) {
          const v = at(b, i, j);
          if (isError(v)) return v;
          p *= typeof v === 'number' ? v : 0;
        }
        return p;
      };
      let sum = 0;
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        const p = product(i, j);
        if (isError(p)) return p;
        sum += p;
      }
      // (unless they are worked out from whole columns: --(A:A="") is 1 for each empty row)
      const tall = all.find((b) => b.beyond);
      for (const { i, j, n } of tall ? pastHeld(tall, rows, cols) : []) {
        const p = product(i, j);
        if (isError(p)) return p;
        sum += p * n;
      }
      return sum;
    },
  },
};

function toLine(args: Arg[], down: boolean): Arg {
  let rows = rowsOf(args[0]);
  const ig = wholeArg(args, 1, 0);
  if (isError(ig)) return ig;
  const byCol = optBool(args, 2, false);
  if (isError(byCol)) return byCol;
  if (byCol) rows = transpose(rows);
  const vals = rows.flat().filter((v) => !((ig === 1 || ig === 3) && v === null) && !((ig === 2 || ig === 3) && isError(v)));
  if (!vals.length) return ERR.calc('Nothing is left');
  return array(down ? vals.map((v) => [v]) : [vals]);
}
