// Formulas as Excel saves them, now that arrays spill. A formula from before spilling (one an
// .xlsx file doesn't mark as a dynamic array formula) took one value wherever a block of cells
// stood in for a value: =A1:A9*2 gave the cell in the formula's own row. Excel shows such
// formulas with @ (=@A1:A9*2) to keep their answers, and so does opening one here. Saving, a
// formula that spills or works on arrays is marked as a dynamic array formula; Excel's own
// spellings are used for A1# (ANCHORARRAY), @ (SINGLE) and LET's and LAMBDA's names (_xlpm.).

import { nameParts, parseFormula, tokenize, untokenize, type Node, type Token } from './formula';
import { takesOneValue, FUNCTION_NAMES, HAND_BACK } from './evaluate';
import { maskParts } from './formula-parts';

/** Functions that only work in Excel with dynamic arrays. */
const DYNAMIC_FUNCTIONS = new Set(['FILTER', 'SORT', 'SORTBY', 'UNIQUE', 'SEQUENCE', 'RANDARRAY', 'LET', 'LAMBDA', 'MAP', 'REDUCE', 'SCAN',
  'BYROW', 'BYCOL', 'MAKEARRAY', 'VSTACK', 'HSTACK', 'TAKE', 'DROP', 'CHOOSEROWS', 'CHOOSECOLS', 'TOCOL', 'TOROW', 'TEXTSPLIT', 'EXPAND',
  'WRAPROWS', 'WRAPCOLS']);

/** Functions told by a number, or a text made from one, which cell to take. */
const PLACES = new Set(['INDEX', 'INDIRECT', 'OFFSET', 'ADDRESS']);

/** Other functions whose answer can be a block of values. */
const GIVES_BLOCK = new Set(['INDEX', 'XLOOKUP', 'LINEST', 'LOGEST', 'TREND', 'GROWTH', 'FREQUENCY', 'MMULT', 'MINVERSE', 'MUNIT', 'MODE.MULT', ...HAND_BACK]);

const PAIRED = ['SUMPRODUCT', 'SLOPE', 'INTERCEPT', 'RSQ', 'CORREL', 'STEYX', 'COVAR', 'COVARIANCE.P', 'COVARIANCE.S', 'SUMXMY2', 'SUMX2MY2', 'SUMX2PY2', 'F.TEST', 'FTEST', 'CHISQ.TEST', 'CHITEST', 'MODE', 'LINEST', 'LOGEST'];
/**
 * Does Excel work out argument k (from 0) of a function as an array, however the formula was
 * entered? So =SUMPRODUCT((A2:A9="x")*B2:B9), =SUMPRODUCT(1/COUNTIF(A2:A9,A2:A9)) and
 * =LOOKUP(2,1/(A2:A9="x"),B2:B9) never needed Ctrl+Shift+Enter, and Excel shows them without an @.
 */
function takesArray(name: string, k: number): boolean {
  if (PAIRED.includes(name)) return true;
  if (name === 'LOOKUP' || name === 'FORECAST') return k > 0;
  if (name === 'T.TEST' || name === 'TTEST') return k < 2;
  return name === 'INDEX' && k === 0;
}

/** Whether what stands in an argument is worked out as an array; 'unless ref': but for what is in a function there that gives cells (OFFSET). */
type InArray = boolean | 'unless ref';
/** The functions of Calc that give cells, not values. */
const GIVES_CELLS = new Set(['OFFSET', 'INDIRECT', 'XLOOKUP']);
const firstTwo = { 0: true, 1: true } as const;
/**
 * The arguments (from 0) LibreOffice Calc works out as arrays in a formula that is no array formula, and with them all that is inside, an IF
 * too: more than Excel did, =SUM(FILTER(A1:A5,A1:A5>2)), =XMATCH(1,(A1:A5=2)*(B1:B5="x")). The facts are those of the classes of its
 * functions' parameters (ForceArray and ReferenceOrForceArray, formula/paramclass.hxx), checked with LibreOffice 26.8.
 */
const CALC_ARRAYS: Record<string, Record<number, InArray>> = {
  // duplicate-ok: LibreOffice's own list of functions, not Excel's (PAIRED): each follows its program
  ...Object.fromEntries(['SLOPE', 'INTERCEPT', 'RSQ', 'CORREL', 'PEARSON', 'STEYX', 'COVAR', 'COVARIANCE.P', 'COVARIANCE.S', 'SUMXMY2', 'SUMX2MY2', 'SUMX2PY2', 'F.TEST', 'FTEST',
    'CHISQ.TEST', 'CHITEST', 'T.TEST', 'TTEST', 'LINEST', 'LOGEST', 'MMULT', 'PROB'].map((name) => [name, firstTwo])),
  FORECAST: { 1: true, 2: true }, 'FORECAST.LINEAR': { 1: true, 2: true }, LARGE: { 1: true }, SMALL: { 1: true }, MDETERM: { 0: true }, MINVERSE: { 0: true }, TRANSPOSE: { 0: true },
  FILTER: { 1: true }, SORT: { 1: true, 2: true }, MAP: { 0: true }, REDUCE: { 1: true }, SCAN: { 1: true }, BYROW: { 0: true }, BYCOL: { 0: true },
  FREQUENCY: { 0: 'unless ref', 1: 'unless ref' }, LOOKUP: { 1: 'unless ref', 2: 'unless ref' }, XLOOKUP: { 1: 'unless ref', 2: 'unless ref' },
  VLOOKUP: { 1: 'unless ref' }, HLOOKUP: { 1: 'unless ref' }, MATCH: { 1: 'unless ref' }, XMATCH: { 1: 'unless ref' },
};
function calcArray(name: string, k: number): InArray {
  if (name === 'SUMPRODUCT' || name === 'MODE' || name === 'MODE.SNGL' || name === 'MODE.MULT') return true;
  if (name === 'AGGREGATE') return k > 1 && 'unless ref';
  return (Object.hasOwn(CALC_ARRAYS, name) && CALC_ARRAYS[name][k]) || false;
}

/**
 * Where blocks of cells stand in for one value (as token numbers, spaces not counted). In an
 * old-style formula (`old`) not those inside an argument Excel works out as an array.
 */
function valueBlocks(n: Node, value: boolean, out: number[], old: false | 'excel' | 'calc' = false, inArray: InArray = false, /** Is it a place in a table or sheet that is asked for, one number? */ place = false, /** Is it in an argument that takes a block, as SUM's do? */ among = false, /** The names that stand for blocks, in capitals. */ names?: ReadonlySet<string>, /** In a formula as it is here: is it in an argument the old way works out as an array, where it would put no @ of its own? */ asArray = false): void {
  const isBlockName = (x: Node): boolean => x.t === 'name' && !!names?.has(nameParts(x.v).name.toUpperCase());
  // (a name that gives an array worked out, =SORT(A1:A3) or =SEQUENCE(3), is a block to TRANSPOSE,
  // which the old way gave an error for. Not to ROW and COLUMN: they take cells, not an array, and a
  // name for cells found by INDEX gave one number in an older file, which stays. Anywhere else it keeps
  // the @ it is written with, since BlockNames.arrays holds names for one cell too, =INDEX(A1:A3,2))
  const isArrayName = (x: Node): boolean => isBlockName(x) || (x.t === 'name' && names instanceof BlockNames && names.arrays.has(nameParts(x.v).name.toUpperCase()));
  switch (n.t) {
    case 'name': if (value && !inArray && isBlockName(n)) out.push(n.i ?? 0); return;
    case 'ref':
      if (value && !inArray && (n.v.kind !== 'cell' || n.v.spill) && n.i !== undefined) out.push(n.i);
      return;
    // (@ on a block takes one cell of it, as the old way did; what else it stands before is worked out as anywhere: =@SUM(A1:A5*B1:B5))
    // (in an argument that takes a block, the old way would take all of it: =SUM(@A1:A3))
    // (nor would it take one of the answers of a function that can give a block: =@IFERROR(A1:A3,0) is the first of them, where the old way gave the function one cell)
    case 'at':
      if (!old && (!value || asArray || (n.x.t !== 'ref' && !isBlockName(n.x))) && canGiveBlock(n.x, names)) out.push(0);
      if (!old) valueBlocks(n.x, false, out, old, inArray, place, among, names, asArray);
      return;
    case 'neg': case 'pct': valueBlocks(n.x, true, out, old, inArray, place, among, names, asArray); return;
    case 'bin': valueBlocks(n.l, true, out, old, inArray, place, among, names, asArray); valueBlocks(n.r, true, out, old, inArray, place, among, names, asArray); return;
    case 'call': valueBlocks(n.f, false, out, old, false, false, false, names); n.args.forEach((a) => valueBlocks(a, false, out, old, false, false, false, names)); return;
    case 'fn': {
      const name = n.name;
      const round = inArray === 'unless ref' && GIVES_CELLS.has(name) ? false : inArray;
      n.args.forEach((a, k) => {
        // a test takes one value; IF's answers are the formula's own
        let v: boolean;
        const passes = name === 'IFERROR' || name === 'IFNA' || ((name === 'IF' || name === 'CHOOSE') && k > 0) || (name === 'IFS' && k % 2 === 1) || (name === 'SWITCH' && k > 0);
        if (name === 'IF' || name === 'CHOOSE' || name === 'SWITCH') v = k === 0 || value;
        else if (name === 'IFERROR' || name === 'IFNA') v = value;
        else if (name === 'IFS') v = k % 2 === 0 || value;
        else v = takesOneValue(name, k);
        // (the old way gave one row number for ROW(A1:A5) and an error for TRANSPOSE inside another function: =SUM(ROW(A1:A5)))
        if (!old && !inArray && k === 0 && a.t === 'ref' && a.i !== undefined && (name === 'TRANSPOSE' || ((name === 'ROW' || name === 'COLUMN') && a.v.kind !== 'cell'))) out.push(a.i);
        if (!old && !inArray && k === 0 && (name === 'TRANSPOSE' ? isArrayName(a) : (name === 'ROW' || name === 'COLUMN') && isBlockName(a))) out.push(0);
        // (=SUM(ROW(INDIRECT("1:5"))*1) as well; where the one row number is what is asked for, as in INDEX(A:A,ROW(OFFSET(…))), it is as good, but not for
        // the cells that a sum of them goes over: =SUM(INDEX(A1:A10,ROW(INDIRECT("1:5")))); a TRANSPOSE gave an error there)
        if (!old && (!place || name === 'TRANSPOSE') && k === 0 && a.t === 'fn' && (a.name === 'INDIRECT' || a.name === 'OFFSET') && ['ROW', 'COLUMN', 'TRANSPOSE'].includes(name)) out.push(0);
        // (IF took one value for its test even there: =SUMPRODUCT(IF(…)) did need Ctrl+Shift+Enter)
        // (not in Calc, where all that is in such an argument is an array)
        const array = old === 'calc' ? round || calcArray(name, k) : old === 'excel' && name !== 'IF' && (inArray || takesArray(name, k));
        valueBlocks(a, v, out, old, array, v && (place || (PLACES.has(name) && !(among && name === 'INDEX'))), among || (!v && !passes), names, !old && name !== 'IF' && (asArray || takesArray(name, k)));
      });
      return;
    }
    default: return;
  }
}

/**
 * Can this give a block of values, as far as is written? A function can when it is one of those that do, or when an argument of which
 * it takes one value (a rank, a number to round) can: LARGE(A1:A3,{1,2}), ROW(IF(TRUE,A1:A3)). Said of too many rather than too few:
 * an @ not needed does no harm in the file, and one left out changes the answer.
 */
function canGiveBlock(n: Node, names?: ReadonlySet<string>): boolean {
  switch (n.t) {
    case 'arr': case 'call': return true;
    case 'ref': return n.v.kind !== 'cell' || !!n.v.spill;
    case 'name': { const name = nameParts(n.v).name.toUpperCase(); return !!names?.has(name) || (names instanceof BlockNames && names.arrays.has(name)); }
    case 'neg': case 'pct': return canGiveBlock(n.x, names);
    case 'bin': return canGiveBlock(n.l, names) || canGiveBlock(n.r, names);
    case 'fn':
      // (those that hand back one of what they are given)
      if (['IF', 'IFS', 'IFERROR', 'IFNA', 'SWITCH', 'CHOOSE'].includes(n.name)) return n.args.some((a) => canGiveBlock(a, names));
      // (a call to a name's LAMBDA, or to a function not known here, can as well)
      if (GIVES_BLOCK.has(n.name) || DYNAMIC_FUNCTIONS.has(n.name) || !BUILT_IN.has(n.name)) return true;
      return n.args.some((a, k) => (['TRANSPOSE', 'ROW', 'COLUMN'].includes(n.name) || takesOneValue(n.name, k)) && canGiveBlock(a, names));
    default: return false;
  }
}

/** Tokens without spaces, and where each is in the full list. */
function tokens(text: string): { all: Token[]; at: number[] } | null {
  try {
    const all = tokenize(text.startsWith('=') ? text.slice(1) : text);
    const at: number[] = [];
    all.forEach((t, i) => { if (t.t !== 'ws') at.push(i); });
    return { all, at };
  } catch {
    return null;
  }
}

function tree(text: string): Node | null {
  try { return parseFormula(text); } catch { return null; }
}

/** A formula from a file that doesn't mark it as a dynamic array formula, with @ where Excel would show one. `names`: those that stand for blocks (namesOfBlocks). `by`: the program whose rules say which arguments are worked out as arrays. */
export function legacyFormula(text: string, names?: ReadonlySet<string>, by: 'excel' | 'calc' = 'excel'): string {
  // only a block (A1:B9, A:A, 1:3), a spill (A1#) or a name for one can take an @, and the first two are written with : or #
  if (!text.includes(':') && !text.includes('#') && !(names?.size && tokens(text)?.all.some((t) => t.t === 'name' && names.has(nameParts(t.v).name.toUpperCase())))) return text;
  const t = tree(text);
  if (!t) return text;
  const marks: number[] = [];
  valueBlocks(t, true, marks, by, false, false, false, names);
  if (!marks.length) return text;
  const toks = tokens(text);
  if (!toks) return text;
  const before = new Set(marks.map((i) => toks.at[i]));
  return '=' + toks.all.map((tok, i) => (before.has(i) ? '@' : '') + (tok.t === 'ref' ? untokenize([tok]) : tok.s)).join('');
}

/**
 * Does a formula need saving as a dynamic array formula (Excel would otherwise work it out the
 * old way)? Formulas that spilled always do; others when they use blocks as values (=SUM(A1:A9*B1:B9))
 * or functions that only exist with dynamic arrays.
 */
export function needsDynamic(text: string): boolean { return isDynamicWith(text, undefined); }

/** needsDynamic, in a workbook with these names that stand for blocks, in capitals (=SUM(ROW(data))). */
export function isDynamicWith(text: string, names: ReadonlySet<string> | undefined): boolean {
  const toks = tokens(text);
  // (one that can't be split: also one before a function of its own, =@TRANSPOSE(Table1[Qty]))
  if (!toks) return hasSingleInCall(text) || /^=?\s*@\s*[A-Z][A-Z.]*\(/i.test(text);
  if (toks.all.some((t) => (t.t === 'fn' && DYNAMIC_FUNCTIONS.has(t.v)) || (t.t === 'ref' && t.v.spill))) return true;
  const t = tree(text);
  // (one this program can't take apart, a union in brackets say, may have its @ on a block)
  if (!t) return toks.all.some((k, i, all) => k.t === 'op' && k.v === '@' && signAt(all, i, 0, all.length));
  const marks: number[] = [];
  valueBlocks(t, true, marks, false, false, false, false, names);
  return marks.length > 0;
}

/** Whether a text made in a formula is the address of a block, as far as its written parts say: "A1:A3", or "A1:A"&B1. */
function writesBlock(text: Node): boolean {
  // (a list, not a call for each part: a file's name can join a hundred thousand of them)
  const todo: Node[] = [text];
  // bounded: each part of the formula is taken once
  while (todo.length) {
    const n = todo.pop()!;
    if (n.t === 'str' && n.v.includes(':')) return true;
    if (n.t === 'bin' && n.op === '&') todo.push(n.l, n.r);
  }
  return false;
}

/** Names in capitals: the ones that stand for blocks of cells, and beside them those that give an array worked out. */
export class BlockNames extends Set<string> { readonly arrays = new Set<string>(); }

/** The names that stand for more than one cell, in capitals: a block, OFFSET with a height or width or from a block, INDIRECT with a : in its text ("A1:A"&B1), or another such name. */
export function namesOfBlocks(names: readonly { name: string; formula: string }[]): BlockNames {
  const out = new BlockNames(), users = new Map<string, string[]>(), todo: string[] = [];
  for (const { name, formula } of names) {
    const low = name.toUpperCase();
    let n = tree(formula);
    // (moved by rows and columns alone, it is as large as what it is moved from)
    while (n?.t === 'fn' && n.name === 'OFFSET' && n.args.length < 4) n = n.args[0] ?? null; // bounded: one step for each OFFSET in the formula
    if (n?.t === 'ref' && (n.v.kind !== 'cell' || n.v.spill)) todo.push(low);
    else if (n?.t === 'fn' && n.name === 'OFFSET') todo.push(low);
    else if (n?.t === 'fn' && n.name === 'INDIRECT' && n.args[0] && writesBlock(n.args[0])) todo.push(low);
    else if (n?.t === 'name') { const of = nameParts(n.v).name.toUpperCase(), list = users.get(of); if (list) list.push(low); else users.set(of, [low]); }
  }
  for (let k = 0; k < todo.length; k++) if (!out.has(todo[k])) { out.add(todo[k]); for (const user of users.get(todo[k]) ?? []) if (!out.has(user)) todo.push(user); } // bounded: each name is added once by the name it stands for
  // (then those that give arrays: {1,2}, A1:A3*2, SEQUENCE(3), or what such a name gives)
  let left = names.flatMap(({ name, formula }) => { const n = out.has(name.toUpperCase()) ? null : tree(formula); return n ? [{ low: name.toUpperCase(), n }] : []; });
  for (let more = true, k = 0; more && k < 20; k++) { // bounded: names of names of names, twenty deep
    const was = left.length;
    left = left.filter((x) => { const is = canGiveBlock(x.n, out); if (is) out.arrays.add(x.low); return !is; });
    more = left.length < was;
  }
  return out;
}

/** Does a formula call a defined name like a function (a LAMBDA one)? Excel saves those as dynamic array formulas. `names` in capitals. */
export function callsName(text: string, names: ReadonlySet<string>): boolean {
  return !!names.size && !!tokens(text)?.all.some((t) => t.t === 'fn' && names.has(nameParts(t.v).name.toUpperCase()));
}

export const BUILT_IN = new Set(FUNCTION_NAMES);

/**
 * The tokens (by place in `all`) that are names LET and LAMBDA give, where they are given and
 * where they are used: only inside their own LET or LAMBDA (a LET's name from the argument after
 * it on). A function call by such a name is one only when the name holds a LAMBDA there, or no
 * built-in function (`builtIn`, in capitals) has that name. So in LET(sum, SUM(A1:A5), sum*2) the
 * SUM call and in LET(x, 1, x) + x the last x are left alone.
 */
function boundTokens(all: Token[], builtIn: (name: string) => boolean): Set<number> {
  const out = new Set<number>();
  // each ( with its ) and the commas between them at its own level
  const close = new Map<number, number>(), commas = new Map<number, number[]>();
  // (an array written out, {1,2}, has commas of its own: -1 stands for its brace)
  const open: number[] = [];
  all.forEach((t, i) => {
    if (t.t === '(') { open.push(i); commas.set(i, []); } else if (t.t === ')') { const o = open.pop(); if (o !== undefined && o >= 0) close.set(o, i); } else if (t.t === '{') open.push(-1);
    else if (t.t === '}') open.pop();
    else if (t.t === ',' && open.length && open[open.length - 1] >= 0) commas.get(open[open.length - 1])!.push(i);
  });
  const next = (i: number) => { let j = i; while (all[j]?.t === 'ws') j++; return j; };
  /** The one name an argument is, if it is just a name. */
  const nameIn = (lo: number, hi: number): number | null => {
    const at = [];
    for (let k = lo; k < hi; k++) if (all[k].t !== 'ws') at.push(k);
    return at.length === 1 && all[at[0]].t === 'name' ? at[0] : null;
  };
  const nameOf = (i: number) => (all[i] as { v: string }).v.toUpperCase();
  /** Whether these tokens are a LAMBDA not called there, a name of one, or IF, IFS, CHOOSE, SWITCH or IFNA picking from such: IF(A1, LAMBDA(x, x), f); or a LET that gives one. */
  const isLambda = (from: number, to: number, bound: ReadonlyMap<string, boolean>): boolean => {
    let lo = next(from), hi = to;
    const shrink = () => { while (hi > lo && all[hi - 1].t === 'ws') hi--; }; // bounded: one token less each time
    shrink();
    while (all[lo]?.t === '(' && close.get(lo) === hi - 1) { lo = next(lo + 1); hi--; shrink(); } // bounded: one pair of brackets less each time
    const t = all[lo];
    if (t?.t === 'name') return hi === lo + 1 && bound.get(t.v.toUpperCase()) === true;
    if (t?.t !== 'fn') return false;
    const name = t.v.toUpperCase(), o = next(lo + 1);
    if (close.get(o) !== hi - 1) return false;
    if (name === 'LAMBDA') return true;
    if (name === 'LET') {
      const cuts = [o, ...commas.get(o)!, hi - 1], scope = new Map(bound), arg = (k: number) => [cuts[k] + 1, cuts[k + 1]] as const;
      for (let k = 0; k + 2 < cuts.length - 1; k += 2) { const n = nameIn(...arg(k)); if (n !== null) scope.set(nameOf(n), isLambda(...arg(k + 1), scope)); }
      return cuts.length > 3 && isLambda(...arg(cuts.length - 2), scope);
    }
    const either = name === 'IFNA';
    if (!either && name !== 'IF' && name !== 'IFS' && name !== 'CHOOSE' && name !== 'SWITCH') return false;
    // (the first argument of the others is a condition or an index)
    const cuts = [...(either ? [o] : []), ...commas.get(o)!, hi - 1];
    return cuts.slice(1).some((e, k) => isLambda(cuts[k] + 1, e, bound));
  };
  /** `bound`: the names given here, and whether each holds a LAMBDA. */
  const walk = (lo: number, hi: number, bound: ReadonlyMap<string, boolean>): void => {
    for (let i = lo; i < hi; i++) {
      const tok = all[i];
      const fn = tok.t === 'fn' ? tok.v.toUpperCase() : '';
      if (fn === 'LET' || fn === 'LAMBDA') {
        const o = next(i + 1);
        const c = close.get(o);
        if (all[o]?.t === '(' && c !== undefined) {
          const cuts = [o, ...commas.get(o)!, c];
          const args = cuts.slice(1).map((e, k) => [cuts[k] + 1, e] as const);
          const scope = new Map(bound);
          args.forEach(([a, b], k) => {
            const last = k === args.length - 1;
            const nm = !last && (fn === 'LAMBDA' || k % 2 === 0) ? nameIn(a, b) : null;
            if (nm !== null) { out.add(nm); if (fn === 'LAMBDA') scope.set(nameOf(nm), false); return; }
            walk(a, b, scope);
            // (a LET's name counts from the argument after its value)
            if (fn === 'LET' && k % 2 === 1) {
              const n = nameIn(...args[k - 1]);
              if (n !== null) scope.set(nameOf(n), isLambda(a, b, scope));
            }
          });
          i = c;
          continue;
        }
      }
      if (tok.t === 'name' && bound.has(tok.v.toUpperCase())) out.add(i);
      else if (fn && bound.has(fn) && (bound.get(fn) || !builtIn(fn))) out.add(i);
    }
  };
  walk(0, all.length, new Map());
  return out;
}

/** The tokens (by place in `all`) that are names bound by LET or LAMBDA in this formula. */
/** `held`: a call is of such a name only where the name holds a LAMBDA, as it is worked out: Scale(2) in LET(Scale, 3, Scale(2)) is the workbook's Scale. */
export function boundNameTokens(all: Token[], held = false): Set<number> {
  return boundTokens(all, (n) => held || BUILT_IN.has(n));
}

/**
 * A formula (without its =) as Excel saves it: A1# as _xlfn.ANCHORARRAY(A1), LET's and LAMBDA's
 * names with _xlpm., and @ as _xlfn.SINGLE(…) in a dynamic array formula (in an old-style one @
 * is how Excel works it out anyway, so it is left out). Newer functions' _xlfn. prefixes are
 * added by the caller.
 */
export function fileFormula(text: string, dynamic: boolean, /** Excel's own functions this program doesn't have (capitals). */ excelOnly?: ReadonlySet<string>): string {
  const toks = tokens(text);
  const asTyped = () => {
    // a formula that can't even be split into its parts: written as it is, with
    // @ as Excel spells it (SINGLE in a dynamic array formula, left out in an old-style one),
    // outside text in quotes, quoted sheet names and a table's brackets ([@Column])
    return singlesTyped(text.startsWith('=') ? text.slice(1) : text, dynamic);
  };
  if (!toks) return asTyped();
  // (one this program can split but not take apart, a union in brackets say, is written from its parts all the same)
  const all = toks.all;
  // (the names LET and LAMBDA give, where they hold; none for a formula nested too deep to follow, which Excel's limit of 64 levels never reaches)
  let bound: Set<number>;
  try { bound = boundTokens(all, (n) => BUILT_IN.has(n) || !!excelOnly?.has(n)); } catch { bound = new Set(); }
  // (nor is one with brackets nested too deep to write)
  try { return written(all, 0, all.length, dynamic, bound, closings(all)); } catch { return asTyped(); }
}

/** Whether the character at i of a formula that can't be split is an @ of its own: one right after a name, as in an email address, is not. */
const isSingleAt = (raw: string, i: number): boolean => raw[i] === '@' && !(i > 0 && /[\p{L}\p{N}_.)\]]/u.test(raw[i - 1]));

/** Where each text in quotes, table's bracket, list in braces and ( that is closed ends, by its start, in a formula that can't be split. */
function closedEnds(raw: string): Map<number, number> {
  const n = raw.length;
  const ends = new Map<number, number>(), round: number[] = [];
  for (let i = 0; i < n;) {
    const c = raw[i];
    let e = i + 1;
    if (c === '"' || c === "'") {
      for (;;) { const q = raw.indexOf(c, e); if (q < 0) { e = n; break; } e = q + 1; if (raw[e] !== c) break; e++; } // bounded: e goes up to n
      ends.set(i, e);
    } else if (c === '[') {
      // (in it, ' says the next character is one of a column's name)
      for (let d = 1; e < n && d; e++) { if (raw[e] === "'") e++; else if (raw[e] === '[') d++; else if (raw[e] === ']') d--; }
      ends.set(i, e = Math.min(e, n));
    } else if (c === '{') { while (e < n && raw[e] !== '}') { if (raw[e] === '"') { const q = raw.indexOf('"', e + 1); if (q < 0) { e = n; break; } e = q; } e++; }
      ends.set(i, e = Math.min(e + 1, n));
    } else if (c === '(') round.push(i);
    else if (c === ')') { const from = round.pop(); if (from !== undefined) ends.set(from, e); }
    i = e;
  }
  return ends;
}

/** Whether a formula that can't be split has an @ in brackets, as in SUM(@Table1[Qty]): the old way it would go over the whole column there, not take one value. */
function hasSingleInCall(raw: string): boolean {
  if (!raw.includes('@')) return false;
  const ends = closedEnds(raw);
  let deep = 0;
  for (let i = 0; i < raw.length;) {
    const c = raw[i];
    if (c === '"' || c === "'" || c === '[' || c === '{') { i = Math.max(i + 1, ends.get(i) ?? raw.length); continue; }
    if (c === '(') deep++; else if (c === ')') deep--; else if (deep > 0 && isSingleAt(raw, i)) return true;
    i++;
  }
  return false;
}

/** The text of a formula that can't be split into its parts, with each @ before a bracket, a function, a cell or a table's column written as Excel spells it. */
function singlesTyped(raw: string, dynamic: boolean): string {
  const n = raw.length, NAME = /[\p{L}\p{N}_.$!:#\\]/u, ends = closedEnds(raw);
  const write = (lo: number, hi: number, depth: number): string => {
    let out = '';
    for (let i = lo; i < hi;) {
      const c = raw[i];
      if (c === '"' || c === "'" || c === '[' || c === '{') { const e = Math.min(ends.get(i) ?? hi, hi); out += raw.slice(i, e); i = e; continue; }
      if (!isSingleAt(raw, i)) { out += c; i++; continue; }
      let j = i + 1;
      while (j < hi && /\s/.test(raw[j])) j++;
      // (@@A1 is @A1)
      if (j < hi && raw[j] === '@') { i = j; continue; }
      if (raw[j] === '(') { out += dynamic ? '_xlfn.SINGLE(' : '('; i = j + 1; continue; }
      // what it is of: a name, a cell or a range, with its sheet, and a function's or a table's brackets
      // (signs before it too, @-A1)
      let from = j, open = false;
      while (from < hi && /[-+\s]/.test(raw[from])) from++;
      let e = from;
      while (e < hi && !open) {
        if (NAME.test(raw[e])) e++;
        else if (raw[e] === '(' || raw[e] === '[' || (raw[e] === "'" && (e === from || raw[e - 1] === ':')) || (e === from && (raw[e] === '"' || raw[e] === '{'))) { const to = ends.get(e); if (to === undefined || to > hi) open = true; else e = to; } else if (e > from && /^\s+\(/.test(raw.slice(e, e + 20))) e = raw.indexOf('(', e); else break;
      }
      if ((!dynamic && (open || e > from)) || depth >= DEEPEST) { i = j; continue; }
      if (open || e === from) { out += c; i++; continue; }
      out += `_xlfn.SINGLE(${write(j, e, depth + 1)})`;
      i = e;
    }
    return out;
  };
  return write(0, n, 0);
}

/** Each ( and { with the place of its ) or }. */
function closings(all: Token[]): Map<number, number> {
  const out = new Map<number, number>(), round: number[] = [], curly: number[] = [];
  all.forEach((k, i) => {
    if (k.t === '(') round.push(i); else if (k.t === '{') curly.push(i);
    else if (k.t === ')' || k.t === '}') { const from = (k.t === ')' ? round : curly).pop(); if (from !== undefined) out.set(from, i); }
  });
  return out;
}

/** The most @ one inside another that are written: far more than Excel's 64 levels. */
const DEEPEST = 256;

/** End index (inclusive) of the operand of @ starting at token j, and whether it is one bare (...) group. A % after it is of @'s one value (@A1:A3% is SINGLE(A1:A3)%), unless a sign comes first (@-A1%). */
function operandEnd(all: Token[], j: number, hi: number, closing: ReadonlyMap<number, number>): { end: number; grouped: boolean } {
  const skipWs = (k: number) => { while (k < hi && all[k].t === 'ws') k++; return k; };
  const isOp = (tok: Token | undefined, ops: string): boolean => tok?.t === 'op' && ops.includes(tok.v);
  const match = (k: number): number => { const p = closing.get(k); return p !== undefined && p < hi ? p : k; };
  let cur = skipWs(j);
  let signed = false;
  while (cur < hi && isOp(all[cur], '-+@')) {
    if (!isOp(all[cur], '@')) signed = true;
    cur = skipWs(cur + 1);
  }
  if (cur >= hi) return { end: j, grouped: false };
  const nx = all[cur];
  let end = cur;
  if (nx.t === 'fn') {
    const lp = skipWs(cur + 1);
    if (lp < hi && all[lp].t === '(') end = match(lp);
  } else if (nx.t === '(') {
    end = match(cur);
  } else if (nx.t === '{') {
    end = match(cur);
  }
  let grouped = cur === j && nx.t === '(' && end > j;
  for (;;) {
    const next = skipWs(end + 1);
    if (next < hi && all[next].t === '(' && (nx.t === 'fn' || nx.t === '(')) { end = match(next); grouped = false; continue; }
    if (signed && next < hi && isOp(all[next], '%')) { end = next; grouped = false; continue; }
    break;
  }
  return { end, grouped };
}

/** Whether the @ at i is a sign before a value: right after no other value ("user@example.com"), and with one after it. */
function signAt(all: Token[], i: number, lo: number, hi: number): boolean {
  let n = i + 1;
  while (n < hi && all[n].t === 'ws') n++;
  if (n >= hi) return false;
  const before = i > lo ? all[i - 1] : undefined, after = all[n];
  if (before && (before.t === 'op' ? before.v === '%' : !['ws', '(', '{', ',', ';'].includes(before.t))) return false;
  return after.t === 'op' ? '-+@'.includes(after.v) : ![')', '}', ',', ';'].includes(after.t);
}

/** Tokens lo to hi of a formula as Excel saves them (fileFormula); `bound`: LET's and LAMBDA's names among them. */
function written(all: Token[], lo: number, hi: number, dynamic: boolean, bound: ReadonlySet<number>, closing: ReadonlyMap<number, number>, deep = 0): string {
  if (deep > DEEPEST) throw new Error('nested too deep');
  const out: string[] = [];
  for (let i = lo; i < hi; i++) {
    const tok = all[i];
    // (an @ between two things, as in an email address, or with nothing after it is no operator: kept as typed)
    if (tok.t === 'op' && tok.v === '@' && signAt(all, i, lo, hi)) {
      if (!dynamic) continue;
      // @ applies to the full unary operand that follows (a reference, name, array constant,
      // bracketed expression, unary +/-/@, or function call with any postfix call), not to a % after it
      let j = i + 1;
      while (j < hi && all[j]?.t === 'ws') j++;
      const { end, grouped } = operandEnd(all, j, hi, closing);
      // (@ on brackets, as SINGLE(x) is read back as @(x): SINGLE's own brackets are enough, so a
      // save doesn't add a pair each time; not round a union, A1,B1, which they would make two arguments)
      const group = grouped ? all.slice(j + 1, end) : null;
      const union = !!group && topLevelComma(group);
      out.push('_xlfn.SINGLE(' + (group && !union ? written(all, j + 1, end, dynamic, bound, closing, deep + 1) : written(all, j, end + 1, dynamic, bound, closing, deep + 1)) + ')');
      i = end;
      continue;
    }
    if (tok.t === 'ref' && tok.v.spill) { out.push(`_xlfn.ANCHORARRAY(${untokenize([{ ...tok, v: { ...tok.v, spill: false } }])})`); continue; }
    if (bound.has(i)) { out.push('_xlpm.' + tok.s); continue; }
    // (a ; between arguments, as some countries' Excel shows them, is a , in every file)
    out.push(tok.t === 'ref' ? untokenize([tok]) : tok.t === ',' ? ',' : tok.s);
  }
  return out.join('');
}

/** Tokens hold a comma outside any brackets of their own (a union, or arguments). */
function topLevelComma(toks: { t: string; v?: unknown }[]): boolean {
  let depth = 0;
  for (const k of toks) {
    if (k.t === '(') depth++;
    else if (k.t === ')') depth--;
    else if (depth === 0 && (k.t === ',' || (k.t === 'op' && k.v === ','))) return true;
  }
  return false;
}

/**
 * A formula (without its =) from a file, in this program's spelling: prefixes taken off,
 * ANCHORARRAY(A1) as A1#, SINGLE(x) as @x. Text in quotes, quoted sheet names and table
 * references are left as they are.
 */
export function readFileFormula(text: string): string {
  const { masked, unmask } = maskParts(text);
  // (only as Excel writes them, with _xlfn.: a LAMBDA of the workbook's own can be named SINGLE or ANCHORARRAY)
  // (what the brackets hold, then whether it is a cell, so no character is tried in two places)
  let f = masked.replace(/_xlfn\.ANCHORARRAY\(([^()]*)\)/gi, (all, inside: string) => (/^(?:\u0001\d+\u0002!?|[\p{L}\p{M}\p{Nd}_.]+!)?\$?[A-Za-z]{1,3}\$?\d+$/u.test(inside.trim()) ? `${inside.trim()}#` : all));
  f = f.replace(/_xlfn\.SINGLE\(/gi, '@(').replace(/_xlfn\.|_xlws\.|_xlpm\./g, '');
  return '=' + unmask(f);
}
