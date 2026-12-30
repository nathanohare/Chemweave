// Working out a formula: arithmetic, comparisons, joining text, and the functions, following
// Excel's rules (empty cells count as 0 in sums, text in a block is skipped by SUM, errors
// pass through, and so on). The chemistry functions (MW, FORMULA, HRMS…) ask the sheet for the
// properties of a structure cell, or of SMILES text.

import { minOf } from '../io/min-max';
import { tokenize, type Node, type RefToken } from './formula';
import { MAX_COLS, MAX_ROWS, cellName, colOf, keyOf, rowOf, type Range } from './refs';
import { CellError, ERR, Value, compareValues, isError, maxOf, sigFigs15, toBool, toNumber, toText } from './values';
import { Arg, Block, FnDef, MAX_ARRAY, TooManyCells, Fn, LambdaValue, argsFrom, argsLike, array, at, eachNumber, firstError, isBlock, isMulti, lift, markEmptySlots, numArg, numbers, omitted, optNumber, offMean, pairs, pastHeld, rowSize, rowsOf, scalar } from './args';
import { ARRAY_FUNCTIONS, partOf } from './fn-array';
import { DATE_FUNCTIONS, DATE_LIFTED } from './fn-date';
import { CRITERIA_FUNCTIONS, WildcardTooLong } from './fn-criteria';
import { LOOKUP_FUNCTIONS, chooseIndex, indexPlace, xlookupPlace } from './fn-lookup';
import { TEXT_FUNCTIONS } from './fn-text';
import { STATS_FUNCTIONS } from './fn-stats';
import { ANALYSIS_FUNCTIONS } from './fn-analysis';
import { CHEM_FUNCTIONS } from './fn-chem';
import { differentIsomers } from '../chem/left-out-stereo';
import { MolProps, PROPERTIES, identityParts, molIdentity, propertyValue } from './properties';
import { hammettValue, hammettWhat, orthoAsPara } from './hammett-fn';
import type { HammettResult } from '../chem/hammett-match';
import { ISOTOPE_FUNCTIONS, isotopeValue, noAtoms, readsAsFormula, type IsotopeSource } from './isotopes';

/** Where a formula reads its cells and structures from. */
export interface EvalHost {
  /** The value of one cell (sheet undefined: the formula's own sheet). */
  value(sheet: string | undefined, row: number, col: number): Value;
  /** The values of a block of cells, row by row. Whole columns are cut to the rows in use. */
  block(sheet: string | undefined, r: Range): Value[][];
  /** False when a formula names a sheet that isn't there. */
  hasSheet(name: string): boolean;
  /** Whether a reference's sheet part names several sheets of the workbook, the first and last of them (Jan:Mar). */
  spansSheets?(name: string): boolean;
  /** Do two sheet names (undefined: the formula's own sheet) name the same sheet? */
  sameSheet?(a: string | undefined, b: string | undefined): boolean;
  /**
   * The properties of the molecule in a cell (a drawn structure, or SMILES typed in it), or of
   * SMILES given as text. Errors: #BUSY! while the chemistry engine is working them out,
   * #VALUE! when the structure can't be read. Null for an empty cell.
   */
  molecule(src: { sheet: string | undefined; row: number; col: number } | { smiles: string }): MolProps | CellError | null;
  /**
   * Which molecule each cell of a block holds (its InChIKey, or SMILES when it has none), row by
   * row, for finding the same structure twice: null for a cell with none, #BUSY! while being
   * worked out. Whole columns are cut to the rows in use.
   */
  identities?(sheet: string | undefined, r: Range): (string | CellError | null)[][];
  /** A name defined in the workbook (Formulas > Name Manager), worked out; undefined when there is no such name. */
  name?(name: string): Arg | undefined;
  /** The reference a defined name stands for, when it is one (for OFFSET, ROW and the like). */
  nameRef?(name: string): RefToken | undefined;
  /** The block an array spills into from its formula's cell (A1#); #REF! when that cell's formula doesn't spill. */
  spill?(sheet: string | undefined, row: number, col: number): Range | CellError;
  /** The formula's own sheet, by name. */
  readonly sheetName?: string;
  /** The cell the formula is in (for ROW(), COLUMN() and @). */
  home?: { row: number; col: number };
  /** The sheet's own host, where this is one of its with more names known: `home` is kept there, so the names it works out see it too. */
  base?: EvalHost;
  /** Names given by LET, and a LAMBDA's parameters, upper case. */
  vars?: Map<string, Arg>;
  /** The cells a LET name, or a LAMBDA's parameter, was given as a reference to (LET(amt, B1, …)), by name; undefined for one given anything else. */
  varRefs?: Map<string, Given>;
  /**
   * Is a cell left out of SUBTOTAL: one holding SUBTOTAL or AGGREGATE itself (so subtotals
   * aren't counted twice), a row a filter hides, or with `hidden` any hidden row (109 and so on)?
   */
  subtotalSkip?(sheet: string | undefined, row: number, col: number, hidden: boolean): boolean;
  /** A field of the compound card in a cell (Data > Data Types > Compound): undefined for a cell with no card, null for a field it doesn't have. */
  field?(sheet: string | undefined, row: number, col: number, name: string): Value | null | undefined;
  /** The Hammett groups on the ring of the molecule in a cell (or SMILES), counted from the reference; #BUSY! while being worked out. */
  hammett?(src: { sheet: string | undefined; row: number; col: number } | { smiles: string }, ref: string): HammettResult | CellError;
  /** Does a cell hold a drawn structure (its value is then the structure's SMILES, never a typed formula)? */
  hasStructure?(sheet: string | undefined, row: number, col: number): boolean;
  /** Told each block of cells INDIRECT or OFFSET points at whose values are read while a formula is worked out (not one only its place is used of, as in ROW(INDIRECT(…)) or OFFSET(INDIRECT(…),…)). */
  madeRef?(r: RefToken): void;
  /** Told the sum range SUMIF or AVERAGEIF reads when it is another size than the one given (oneCondition, fn-criteria.ts), so it may be nowhere in the formula's text. */
  sizedRef?(sheet: string | undefined, r: Range): void;
  /** SUM of one column, rows r1 to r2, from a running total down it; undefined when there is none to use. */
  sumColumn?(sheet: string | undefined, col: number, r1: number, r2: number): number | CellError | undefined;
}

/** Thrown where a formula reads a range over several sheets (Jan:Mar!B1), which isn't worked out here: the whole formula is an error then. */
export class SeveralSheets extends Error {
  constructor(name: string) { super(`Formulas over several sheets (${name}) can't be calculated here`); }
}

/**
 * The error of a reference whose sheet isn't there. One over several sheets that are there stops the formula instead: COUNT,
 * IFERROR or IF would take an error for an answer and give a wrong one, in place of the value Excel worked out.
 */
function noSheet(name: string, host: EvalHost): CellError {
  if (host.spansSheets?.(name)) throw new SeveralSheets(name);
  return ERR.ref(`There is no sheet called "${name}"`);
}

/** A number as a cell holds it: −0 is 0, infinities and NaN are #NUM!. */
export const tidyValue = (v: Value): Value => (typeof v === 'number' ? (Number.isFinite(v) ? (v === 0 ? 0 : v) : ERR.num()) : v);

/** Work out a formula's tree, to one value. */
export function evaluate(n: Node, host: EvalHost): Value {
  return tidyValue(scalar(withinReach(n, host)));
}

/** A formula's tree worked out, or the error that it reads a range of more cells than can be gone through. */
function withinReach(n: Node, host: EvalHost): Arg {
  const was = adding;
  adding = false;
  try { return evalNode(n, host); }
  catch (e) { if (e instanceof TooManyCells) return plain(ERR.num('The formula reads a range with too many cells to calculate with')); throw e; }
  finally { adding = was; }
}

/** Work out a formula's tree, keeping an array (or block of cells) whole, to spill. */
export function evaluateArg(n: Node, host: EvalHost): Arg {
  const a = withinReach(n, host);
  return isBlock(a) ? a : tidyValue(a);
}

/** The same for a part of a formula, a defined name: a range too large to read ends the whole formula, which could take an error in its place for a value (COUNT, IFERROR). */
export function evaluatePart(n: Node, host: EvalHost): Arg {
  // (a name's answer is kept for wherever else the formula uses it)
  const was = adding;
  adding = false;
  try { const a = evalNode(n, host); return isBlock(a) ? a : tidyValue(a); } finally { adding = was; }
}

export function refRange(r: RefToken): Range {
  const b = r.b ?? r.a;
  return { r1: Math.min(r.a.row, b.row), c1: Math.min(r.a.col, b.col), r2: Math.max(r.a.row, b.row), c2: Math.max(r.a.col, b.col) };
}

function resolvedRange(r: RefToken, host: EvalHost): Range | CellError {
  if (r.sheet !== undefined && !host.hasSheet(r.sheet)) return noSheet(r.sheet, host);
  if (r.spill) {
    return host.spill ? host.spill(r.sheet, r.a.row, r.a.col) : ERR.ref();
  }
  return refRange(r);
}

/** The cells an answer is a reference to: known, or worked out when asked for (the cell XLOOKUP found); undefined for a plain value, and 'array' for the value of an array of one (FILTER(…)*2 with one match), whose cell A1# is a range of one. */
export type Given = Cells | 'array' | undefined | (() => Cells | undefined);
/** `asValue`: from IFERROR or IFNA, which aren't among the functions Excel says give back a reference: used where a place is needed, but SUM reads what they give as a value. */
type Cells = RefToken & { asValue?: true };

/**
 * What the part of a formula worked out last is a reference to: evalNode leaves it beside each answer, since a value doesn't tell which
 * cell it came from, and in Excel A1, INDEX(A1:A9,1), IF(TRUE,A1) and a name for any of them all are that cell (ROW, OFFSET, ROWS and
 * SUMIF want the place, not the value). Read it (givenRef) right after the evalNode it belongs to.
 */
let given: Given;
/** Told where a formula asks for the place of a cell a LET name or a LAMBDA's parameter stands for (ROW(x), OFFSET(x,1,0)), not only its value. */
let placeAsked: ((r: RefToken, axis: Axis) => void) | null = null;
/** What is asked of a reference: only its row or its column (ROW, COLUMN), or both. */
type Axis = 'row' | 'col' | 'both';

/** What the formula or part of one just worked out is a reference to. */
export const givenRef = (): Given => given;
/** Say what an answer kept from before is a reference to. */
export const giveRef = (r: Given): void => { given = r; };
/** What an answer worked out on another sheet is a reference to, with that sheet named where none was. */
export function refOnSheet(r: Given, sheet: string): Given {
  if (r === undefined || r === 'array') return r;
  const named = (c: Cells): Cells => (c.sheet === undefined ? { ...c, sheet } : c);
  if (typeof r !== 'function') return named(r);
  return () => { const c = r(); return c && named(c); };
}

/** A value as another sheet's formula reads it: a block of cells of the formula's own sheet named as that sheet's (`sheet`). */
export const blockOnSheet = (a: Arg, sheet: string): Arg => (isBlock(a) && a.at && !a.array && a.sheet === undefined ? { ...a, sheet } : a);

const known = (g: Given): Cells | undefined => (typeof g === 'function' ? g() : g === 'array' ? undefined : g);
/** A reference to one cell, or undefined. */
const oneCell = (g: Given): Cells | undefined => { const r = known(g); return r?.kind === 'cell' && !r.broken && !r.spill ? r : undefined; };
/** The cell a range of only one, B1:B1, is of. */
const cellOfRange = (r: Cells | undefined): Cells | undefined => (r?.kind === 'range' && !r.broken && r.a.row === r.b?.row && r.a.col === r.b.col ? { ...r, kind: 'cell', b: undefined } : undefined);
/** Was the part just worked out (`a`) an array of one value? */
export const oneOfArray = (a: Arg): boolean => given === 'array' || (isBlock(a) && (!!a.array || !!a.spilled) && !isMulti(a));
/** A plain value worked out from others, one of an array when any of them was. */
function valueFrom<T extends Arg>(a: T, ofArray: boolean): T { given = ofArray && !isMulti(a) ? 'array' : undefined; return a; }

/** The answer IF, IFS, SWITCH or CHOOSE picked: one of an array when what it was picked by was. */
function picked(a: Arg, ofArray: boolean): Arg {
  if (!ofArray || isMulti(a)) return a;
  // (a cell stays one, written B1 or B1:B1, for ROW and SUMIF)
  const one = cellOfRange(known(given));
  if (one) given = one;
  if (oneCell(given)) return { block: [[scalar(a)]], h: 1, w: 1, spilled: true } as Block;
  return valueFrom(scalar(a), true);
}

/** What IFERROR and IFNA give. */
function asValue<T extends Arg>(a: T): T {
  const g = given;
  if (g && g !== 'array') given = () => { const r = known(g); return r && { ...r, asValue: true }; };
  return a;
}
/** An answer that is a plain value, whatever was worked out on the way to it. */
function plain<T extends Arg>(a: T): T { given = undefined; return a; }

/** Work out part of a formula, and leave in `given` the cells it is a reference to. */
function evalNode(n: Node, host: EvalHost): Arg {
  switch (n.t) {
    // (a number written too large, 1E500, is #NUM!)
    case 'num': return plain(tidyValue(n.v));
    case 'str': return plain(n.v);
    case 'bool': return plain(n.v);
    case 'err': return plain(new CellError(n.v));
    case 'name': return nameValue(n.v, host);
    case 'ref': {
      const r = n.v;
      if (r.broken) return plain(ERR.ref());
      if (r.sheet !== undefined && !host.hasSheet(r.sheet)) return plain(noSheet(r.sheet, host));
      if (r.spill) {
        const sp = host.spill ? host.spill(r.sheet, r.a.row, r.a.col) : ERR.ref();
        if (isError(sp)) return plain(sp);
        const cells: Block = { ...blockOf(host, r.sheet, sp), spilled: true };
        given = rangeRef(r.sheet, sp);
        return cells;
      }
      const v = r.kind === 'cell' ? host.value(r.sheet, r.a.row, r.a.col) : blockOf(host, r.sheet, refRange(r));
      given = r;
      return v;
    }
    case 'neg': { const a = evalNode(n.x, host), one = oneOfArray(a); return valueFrom(unary(a, (x) => -x), one); }
    case 'pct': { const a = evalNode(n.x, host), one = oneOfArray(a); return valueFrom(unary(a, (x) => x / 100), one); }
    // (one value of an array is a value, no array of one)
    case 'at': { const a = intersect(evalNode(n.x, host), host); if (given === 'array') given = undefined; return a; }
    case 'arr': return plain(array(n.rows.map((r) => r.map((x) => scalar(evalNode(x, host))))));
    case 'bin': {
      const l = evalNode(n.l, host), one = oneOfArray(l), r = evalNode(n.r, host), either = oneOfArray(r) || one;
      if (isMulti(l) || isMulti(r)) return plain(lift(n.op === '*' && adding ? timesZeroCut(l, r) : [l, r], ([a, b]) => binary(n.op, a, b)));
      return valueFrom(binary(n.op, scalar(l), scalar(r)), either);
    }
    case 'fn': return call(n.name, n.args, host);
    case 'call': {
      const was = adding;
      adding = false;
      try {
        const f = evalNode(n.f, host);
        if (!(f instanceof LambdaValue)) return plain(isError(f) ? f : ERR.value('Only a LAMBDA can be called like this'));
        return callLambda(f, n.args, host);
      } finally { adding = was; }
    }
  }
}

/** The cells of a block, as a function is given them. */
function blockOf(host: EvalHost, sheet: string | undefined, range: Range): Block {
  return { block: host.block(sheet, range), h: range.r2 - range.r1 + 1, w: range.c2 - range.c1 + 1, at: { r: range.r1, c: range.c1 }, ...(sheet !== undefined ? { sheet } : {}) };
}

/** A leading minus or a trailing %, for each value of an array too. */
function unary(a: Arg, f: (x: number) => number): Arg {
  const one = (v: Value): Value => {
    const x = toNumber(v);
    return isError(x) ? x : tidyValue(f(x));
  };
  return isMulti(a) ? lift([a], ([v]) => one(v)) : one(scalar(a));
}

/**
 * @x: one value. A worked-out array gives its first; a block of cells gives the cell in the
 * formula's own row (a column) or column (a row), as Excel did before arrays spilled.
 */
function intersect(a: Arg, host: EvalHost): Arg {
  // (one value, no longer an array of one)
  if (given === 'array') given = undefined;
  if (!isBlock(a)) return a;
  if (a.h === 1 && a.w === 1) { const g = given; given = cellIn(a, 0, 0) ?? g; return at(a, 0, 0); }
  if (a.array || !a.at) return plain(at(a, 0, 0));
  const home = host.home;
  const cell = (i: number, j: number): Arg => { given = cellIn(a, i, j); return at(a, i, j); };
  if (home && a.w === 1 && home.row >= a.at.r && home.row < a.at.r + a.h) return cell(home.row - a.at.r, 0);
  if (home && a.h === 1 && home.col >= a.at.c && home.col < a.at.c + a.w) return cell(0, home.col - a.at.c);
  return plain(ERR.value('@ found no cell of the block in this formula\'s row or column'));
}

/** A name in a formula: one given by LET or LAMBDA, or one defined in the workbook. */
function nameValue(name: string, host: EvalHost): Arg {
  const key = name.toUpperCase(), local = host.vars?.get(key);
  if (local !== undefined) { given = host.varRefs?.get(key); return local; }
  // (what a defined name is a reference to is left in `given` by its own formula)
  given = undefined;
  const defined = host.name?.(name);
  if (defined !== undefined) return defined;
  return plain(ERR.name(`"${name}" is not a name, function or cell Chemweave knows (Formulas ▸ Name Manager lists the names)`));
}

/** A host that also knows some names (LET's, or a LAMBDA's parameters). */
function withVars(host: EvalHost, add: Map<string, Arg>, refs?: Given[]): EvalHost {
  const child = Object.create(host) as EvalHost;
  child.base = host.base ?? host;
  child.vars = new Map([...(host.vars ?? []), ...add]);
  // (a name given again hides the cell an outer one stood for)
  child.varRefs = new Map([...(host.varRefs ?? []), ...[...add.keys()].map((k, i) => [k, refs?.[i]] as const)]);
  return child;
}

/** The reference an argument is, or its name stands for: a LET or LAMBDA name's first, which hides a defined name of the same spelling. */
function refNamed(n: Node, host: EvalHost): RefToken | undefined {
  if (n.t === 'ref') return n.v;
  if (n.t !== 'name') return undefined;
  const key = n.v.toUpperCase();
  return host.vars?.has(key) ? known(host.varRefs?.get(key)) : host.nameRef?.(n.v);
}

/** The cell of a block that was read from cells, i rows down and j columns across in it. */
const cellIn = (b: Arg, i: number, j: number): RefToken | undefined =>
  (isBlock(b) && b.at && !b.array && i < b.h && j < b.w ? { sheet: b.sheet, kind: 'cell', a: { row: b.at.r + i, col: b.at.c + j, absRow: true, absCol: true } } : undefined);

let lambdaDepth = 0;

/** The most times LAMBDAs may call themselves for one answer (the 28th Fibonacci number, worked out the longest way, takes 830,000). */
const RECURSIONS = 1_500_000;
/** The least of those left to a LAMBDA that has already gone past them in other formulas: each time leaves it a tenth, so a column of formulas that never end ends too. */
const RECURSIONS_LEFT = 1000;
/** How often each LAMBDA is being called now (by its calculation), and how many calls inside themselves the answer has taken so far. */
const lambdasIn = new Map<Node, number>();
let recursions = 0;
/** How often each LAMBDA has gone past RECURSIONS since the sheets were last worked out. */
let ranOn = new Map<Node, number>();
/** The sheets are worked out again: their formulas may call as often as before. */
export function resetLambdaCalls(): void { ranOn = new Map(); }
/** Thrown where a LAMBDA goes past RECURSIONS, to end the whole call (IFERROR inside it would take an error for an answer, and give a wrong one). */
class RanOn extends Error {}

/** Call a LAMBDA with the arguments written in a formula. */
function callLambda(f: LambdaValue, argNodes: Node[], host: EvalHost): Arg {
  const refs: Given[] = [];
  const args = argNodes.map((a, i) => { const v = evalNode(a, host); refs[i] = given; return v; });
  return applyLambda(f, args, refs, host);
}

/**
 * Call a LAMBDA with its values (`refs`: the cells some of them come from) from a formula of `caller`. One of another sheet's own
 * names reads that sheet's cells, but those it is given, and the cell it is worked out for, are the caller's.
 */
function applyLambda(f: LambdaValue, args: Arg[], refs: Given[] | undefined, caller: EvalHost): Arg {
  if (args.length !== f.params.length) return plain(ERR.value(`This LAMBDA takes ${f.params.length} value${f.params.length === 1 ? '' : 's'}, not ${args.length}`));
  if (lambdaDepth > 300) return plain(ERR.num('Too many LAMBDA calls inside each other (one that calls itself without stopping?)'));
  // (one that calls itself twice at each step would go on for years within the 300 above)
  const inside1 = lambdasIn.get(f.body) ?? 0;
  if (!lambdaDepth) recursions = 0;
  if (inside1) {
    const times = ranOn.get(f.body) ?? 0;
    if (++recursions > (times ? Math.max(RECURSIONS_LEFT, RECURSIONS / 10 ** times) : RECURSIONS)) { ranOn.set(f.body, times + 1); throw new RanOn(); }
  }
  const here = caller.sheetName, there = f.host.sheetName, across = here !== undefined && there !== undefined && here !== there;
  if (across) { args = args.map((a) => blockOnSheet(a, here)); refs = refs?.map((r) => refOnSheet(r, here)); }
  const inside = withVars(f.host, new Map(f.params.map((p, i) => [p, args[i]])), refs);
  // (kept on the sheet's own host, for the names and the LAMBDAs in its formula)
  const base = f.host.base ?? f.host, was = base.home;
  if (across) base.home = caller.home;
  lambdaDepth++;
  lambdasIn.set(f.body, inside1 + 1);
  try {
    const v = evalNode(f.body, inside);
    if (!across) return v;
    given = refOnSheet(given, there);
    return blockOnSheet(v, there);
  } catch (e) {
    if (e instanceof RanOn && lambdaDepth === 1) return plain(ERR.num('Too many LAMBDA calls (one that calls itself more than once at each step?)'));
    throw e;
  } finally {
    base.home = was;
    lambdaDepth--;
    if (inside1) lambdasIn.set(f.body, inside1); else lambdasIn.delete(f.body);
  }
}

/** A LAMBDA's answer where one value is wanted (MAP, BYROW…): an array there is #CALC!, as in Excel. */
function lambdaValue(f: LambdaValue, args: Arg[], refs: Given[] | undefined, caller: EvalHost): Value {
  const r = applyLambda(f, args, refs, caller);
  if (isMulti(r)) return ERR.calc('The LAMBDA must give one value here, not an array');
  return scalar(r);
}

function binary(op: string, a: Value, b: Value): Value {
  if (isError(a)) return a;
  if (isError(b)) return b;
  if (op === '&') {
    const x = toText(a), y = toText(b);
    return isError(x) ? x : isError(y) ? y : x + y;
  }
  if (op === '=' || op === '<>' || op === '<' || op === '>' || op === '<=' || op === '>=') {
    const c = compareValues(a, b);
    switch (op) {
      case '=': return c === 0;
      case '<>': return c !== 0;
      case '<': return c < 0;
      case '>': return c > 0;
      case '<=': return c <= 0;
      default: return c >= 0;
    }
  }
  const x = toNumber(a), y = toNumber(b);
  if (isError(x)) return x;
  if (isError(y)) return y;
  switch (op) {
    case '+': return tidyValue(x + y);
    case '-': return tidyValue(x - y);
    case '*': return tidyValue(x * y);
    case '/': return y === 0 ? ERR.div0() : tidyValue(x / y);
    case '^': {
      if (x === 0 && y === 0) return ERR.num('0 to the power 0');
      if (x === 0 && y < 0) return ERR.div0('0 to a negative power');
      return tidyValue(Math.pow(x, y));
    }
  }
  return ERR.value();
}

// ---------------------------------------------------------------- functions

const agg = (f: (xs: number[]) => Value): Fn => (args) => {
  const xs = numbers(args);
  return isError(xs) ? xs : f(xs);
};

/** SUM and the others that needn't have the numbers in a list: `f` takes each into what is made so far (null at the start) with how many times it comes, `end` gives the answer. */
const tally = (f: (so: number, x: number, n: number) => number, start: number, end: (so: number, count: number) => Value): Fn => (args) => {
  let so = start, count = 0;
  const bad = eachNumber(args, (x, n) => { so = f(so, x, n); count += n; });
  return bad ?? end(so, count);
};

const num1 = (f: (x: number) => Value): Fn => (args) => {
  const x = numArg(args, 0);
  return isError(x) ? x : tidyValue(f(x));
};

/** CEILING and FLOOR: a number taken to a multiple of the significance (0.3 to a multiple of 0.1 is 0.3, not 0.30000000000000004). */
const toMultiple = (round: (q: number) => number): Fn => (args) => {
  const x = numArg(args, 0), s = numArg(args, 1);
  if (isError(x)) return x;
  if (isError(s)) return s;
  if (x === 0 || (s === 0 && round === Math.ceil)) return 0;
  if (s === 0) return ERR.div0('The significance is 0');
  if (x > 0 && s < 0) return ERR.num('A positive number needs a positive significance');
  const q = sigFigs15(x / s);
  return sigFigs15(round(q) * s);
};

/** Round half away from zero to `digits` places, without binary fractions getting in the way (2.675 → 2.68, as Excel gives). */
export function roundTo(x: number, digits: number, mode: 'near' | 'up' | 'down' = 'near'): number {
  if (x === 0 || !Number.isFinite(x)) return x === 0 ? 0 : x;
  const d = Math.trunc(digits);
  const e = Math.floor(Math.log10(Math.abs(x)));
  // past the 15-17 significant digits a double holds, x is already rounded to that place
  if (d > 324 || d >= 17 - e) return x;
  if (d < -308) return mode === 'up' ? Math.sign(x) * Infinity : 0;
  if (Math.abs(d) > 300) {
    const d1 = Math.trunc(d / 2), d2 = d - d1;
    const k1 = Math.pow(10, d1), k2 = Math.pow(10, d2);
    const s = Number(((Math.abs(x) * k1) * k2).toPrecision(15));
    const r = mode === 'near' ? Math.round(s) : mode === 'up' ? Math.ceil(s) : Math.floor(s);
    const out = ((Math.sign(x) * r) / k1) / k2;
    return out === 0 ? 0 : Number(out.toPrecision(15));
  }
  const k = Math.pow(10, d);
  const s = Number((Math.abs(x) * k).toPrecision(15));
  const r = mode === 'near' ? Math.round(s) : mode === 'up' ? Math.ceil(s) : Math.floor(s);
  const out = (Math.sign(x) * r) / k;
  return out === 0 ? 0 : Number(out.toPrecision(15));
}

const roundFn = (mode: 'near' | 'up' | 'down'): Fn => (args) => {
  const x = numArg(args, 0);
  const d = optNumber(args, 1, 0);
  if (isError(x)) return x;
  if (isError(d)) return d;
  return tidyValue(roundTo(x, d, mode));
};

const median = (xs: number[]): Value => {
  if (!xs.length) return ERR.num('No numbers');
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const text1 = (f: (s: string) => Value): Fn => (args) => {
  const s = toText(scalar(args[0]));
  return isError(s) ? s : f(s);
};

const is = (test: (v: Value) => boolean): Fn => (args) => test(scalar(args[0]));

/** Straight-line statistics of known y's against known x's (SLOPE, INTERCEPT, RSQ, CORREL, STEYX, FORECAST). */
/** Numbers as whole ones times one power of two, with none of their digits lost. */
function wholes(vs: number[]): { m: bigint[]; e: number } {
  const view = new DataView(new ArrayBuffer(8));
  const parts = vs.map((v) => {
    view.setFloat64(0, v);
    const bits = view.getBigUint64(0), e = Number((bits >> 52n) & 0x7ffn), low = bits & 0xfffffffffffffn, m = e ? low | 0x10000000000000n : low;
    return { m: v < 0 ? -m : m, e: Math.max(e, 1) - 1075 };
  });
  const e = minOf(parts.filter((p) => p.m).map((p) => p.e));
  return { m: parts.map((p) => (p.m ? p.m << BigInt(p.e - e) : 0n)), e };
}

/** The least squares line's value at x in whole numbers, for one lost beside far larger known ones; null for too many points, or a value past the largest number. */
function exactLine(xs: number[], ys: number[], ns: number[], x: number): number | null {
  if (xs.length > 2000 || !Number.isFinite(x) || !ns.every(Number.isInteger)) return null;
  const { m: X } = wholes([...xs, x]), { m: Y, e } = wholes(ys), at = X[xs.length];
  let n = 0n, sx = 0n, sy = 0n, xx = 0n, xy = 0n;
  ns.forEach((k, i) => { const w = BigInt(k); n += w; sx += w * X[i]; sy += w * Y[i]; xx += w * X[i] * X[i]; xy += w * X[i] * Y[i]; });
  const across = n * xx - sx * sx, top = sy * across + (n * xy - sx * sy) * (n * at - sx), under = n * across;
  if (!under || !top) return under ? 0 : null;
  // (70 digits in base two and more of the quotient, and then the power of two)
  const size = (v: bigint) => (v < 0n ? -v : v).toString(16).length * 4, up = Math.max(0, 70 - size(top) + size(under));
  let v = Number((top << BigInt(up)) / under);
  for (let left = e - up; left; ) { const step = Math.max(-1000, Math.min(1000, left)); v *= 2 ** step; left -= step; } // bounded: by the exponents, a few thousand
  return Number.isFinite(v) ? v : null;
}

const lineStat = (f: (p: { n: number; slope: number; intercept: number; sxx: number; syy: number; sxy: number; past: (x: number) => number; my: number; exact: (x: number) => number | null }) => Value, yArg = 0, xArg = 1): Fn => (args) => {
  const p = pairs(args[yArg], args[xArg]);
  if (isError(p)) return p;
  const { xs: ys, ys: xs, ns, n } = p;
  if (n < 2) return ERR.div0('Needs at least two pairs of numbers');
  const { mean: mx, off: X, past } = offMean(xs, ns), { mean: my, off: Y } = offMean(ys, ns);
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < ns.length; i++) {
    const k = ns[i], x = X[i], y = Y[i];
    sxx += k * x ** 2; syy += k * y ** 2; sxy += k * x * y;
  }
  if (sxx === 0) return ERR.div0('The x values are all the same');
  // (values near 1E200: their squares are past the largest number, and 0 would pass for a slope)
  if (!Number.isFinite(sxx) || !Number.isFinite(sxy)) return ERR.num();
  const slope = sxy / sxx;
  return f({ n, slope, intercept: my - slope * mx, sxx, syy, sxy, past, my, exact: (x) => exactLine(xs, ys, ns, x) });
};

/** AND (any = false) or OR (any = true) over the arguments: an error if any value is one, else whether none (AND) or some (OR) of them is as asked. */
function allOrAny(args: Arg[], any: boolean): Value {
  let seen = 0, hit = false;
  for (const [i, a] of args.entries()) {
    // an empty slot, AND(TRUE,), is FALSE: no Microsoft page covers an empty argument to AND or OR,
    // so this follows the engine's existing rule for empty slots, an omitted argument read as 0 or
    // FALSE (as optBool reads one). A written "" is not TRUE or FALSE (#VALUE!), as toBool says.
    const vals = omitted(args, i) ? [false] : isBlock(a) ? [...a.block.flat(), ...pastHeld(a).map((p) => at(a, p.i, p.j))].filter((x) => typeof x === 'boolean' || typeof x === 'number' || isError(x)) : [a];
    for (const v of vals) {
      const b = toBool(v);
      if (isError(b)) return b;
      seen++;
      if (any ? b : !b) hit = true;
    }
  }
  if (!seen) return ERR.value('AND and OR need at least one TRUE or FALSE value');
  return any ? hit : !hit;
}

const FUNCTIONS: Record<string, FnDef> = {
  SLOPE: { min: 2, max: 2, fn: lineStat((p) => p.slope) },
  INTERCEPT: { min: 2, max: 2, fn: lineStat((p) => p.intercept) },
  RSQ: { min: 2, max: 2, fn: lineStat((p) => (p.syy === 0 ? ERR.div0() : (p.sxy * p.sxy) / (p.sxx * p.syy))) },
  CORREL: { min: 2, max: 2, fn: lineStat((p) => (p.syy === 0 ? ERR.div0() : !Number.isFinite(p.syy) ? ERR.num() : !Number.isFinite(p.sxx * p.syy) ? p.sxy / Math.sqrt(p.sxx) / Math.sqrt(p.syy) : p.sxy / Math.sqrt(p.sxx * p.syy))) },
  STEYX: { min: 2, max: 2, fn: lineStat((p) => (p.n < 3 ? ERR.div0() : Math.sqrt(Math.max(0, p.syy - (p.sxy * p.sxy) / p.sxx) / (p.n - 2)))) },
  // FORECAST(x, known y's, known x's): the line's value at x
  FORECAST: {
    min: 3, max: 3,
    fn: (args, host) => {
      const x = numArg(args, 0);
      if (isError(x)) return x;
      return lineStat((p) => { const v = p.my + p.slope * p.past(x); return Math.abs(v) < 1e-9 * Math.abs(p.my) ? p.exact(x) ?? v : v; })([args[1], args[2]], host);
    },
  },
  SUM: { min: 1, max: 255, fn: tally((s, x, n) => s + x * n, 0, (s) => s) },
  PRODUCT: { min: 1, max: 255, fn: tally((s, x, n) => s === 0 || x === 0 ? 0 : s * (n === 1 ? x : x ** n), 1, (s, count) => (count ? s : 0)) },
  AVERAGE: { min: 1, max: 255, fn: tally((s, x, n) => s + x * n, 0, (s, count) => (count ? s / count : ERR.div0())) },
  MIN: { min: 1, max: 255, fn: tally((a, x) => (x < a ? x : a), Infinity, (a, count) => (count ? a : 0)) },
  MAX: { min: 1, max: 255, fn: tally((a, x) => (x > a ? x : a), -Infinity, (a, count) => (count ? a : 0)) },
  MEDIAN: { min: 1, max: 255, fn: agg(median) },
  STDEV: STATS_FUNCTIONS['STDEV.S'],
  COUNT: {
    min: 1, max: 255,
    fn: (args) => {
      let n = 0;
      for (const a of args) {
        if (isBlock(a)) { for (const row of a.block) for (const v of row) if (typeof v === 'number') n++; for (const p of pastHeld(a)) if (typeof at(a, p.i, p.j) === 'number') n += p.n; }
        else if (typeof a === 'number' || typeof a === 'boolean' || (typeof a === 'string' && !isError(toNumber(a)) && a.trim() !== '')) n++;
      }
      return n;
    },
  },
  COUNTA: {
    min: 1, max: 255,
    fn: (args) => {
      let n = 0;
      for (const a of args) {
        // (a formula's "" counts, as in Excel: the cell isn't empty)
        if (isBlock(a)) { for (const row of a.block) for (const v of row) if (v !== null) n++; for (const p of pastHeld(a)) if (at(a, p.i, p.j) !== null) n += p.n; }
        else if (a !== null) n++;
      }
      return n;
    },
  },
  COUNTBLANK: {
    min: 1, max: 1,
    fn: (args) => {
      const a = args[0];
      if (!isBlock(a)) return a === null || a === '' ? 1 : 0;
      // every cell of the range, those past the part in use too, less the ones with something in (#382)
      let filled = 0;
      for (let i = 0; i < Math.min(a.h, a.block.length); i++) {
        const row = a.block[i];
        for (let j = 0; j < Math.min(a.w, row.length); j++) if (row[j] !== null && row[j] !== '') filled++;
      }
      for (const { i, j, n } of pastHeld(a)) { const v = at(a, i, j); if (v !== null && v !== '') filled += n; }
      return a.h * a.w - filled;
    },
  },
  // Excel's SUBTOTAL (as a table's totals row writes it): 1 average, 2 count, 3 count filled, 4 max, 5 min, 6 product, 7 and 8 standard deviation, 9 sum, 10 and 11 variance (101… the same)
  SUBTOTAL: {
    min: 2, max: 255,
    fn: (args, host) => {
      const k = numArg(args, 0);
      if (isError(k)) return k;
      const name = ({ 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 8: 'STDEVP', 9: 'SUM', 10: 'VAR', 11: 'VARP' } as Record<number, string>)[Math.trunc(k) > 100 ? Math.trunc(k) - 100 : Math.trunc(k)];
      if (!name || Math.trunc(k) > 111) return ERR.value('SUBTOTAL calculates 1 to 11 (101 to 111)');
      // other subtotals in the block, and rows filtered out (any hidden row, for 101 to 111), are left out
      const hidden = Math.trunc(k) > 100;
      const skip = host.subtotalSkip;
      const rest = argsFrom(args, 1);
      const cells = skip ? argsLike(rest, rest.map((a) => (isBlock(a) && a.at ? { ...a, block: a.block.map((row, i) => row.map((v, j) => (skip(a.sheet, a.at!.r + i, a.at!.c + j, hidden) ? null : v))) } : a))) : rest;
      return scalar(FUNCTIONS[name].fn(cells, host));
    },
  },
  ROUND: { min: 1, max: 2, fn: roundFn('near') },
  ROUNDUP: { min: 1, max: 2, fn: roundFn('up') },
  ROUNDDOWN: { min: 1, max: 2, fn: roundFn('down') },
  INT: { min: 1, max: 1, fn: num1((x) => Math.floor(x)) },
  ABS: { min: 1, max: 1, fn: num1((x) => Math.abs(x)) },
  SQRT: { min: 1, max: 1, fn: num1((x) => (x < 0 ? ERR.num('Square root of a negative number') : Math.sqrt(x))) },
  EXP: { min: 1, max: 1, fn: num1((x) => Math.exp(x)) },
  LN: { min: 1, max: 1, fn: num1((x) => (x <= 0 ? ERR.num('Logarithm of zero or a negative number') : Math.log(x))) },
  LOG10: { min: 1, max: 1, fn: num1((x) => (x <= 0 ? ERR.num('Logarithm of zero or a negative number') : Math.log10(x))) },
  LOG: {
    min: 1, max: 2,
    fn: (args) => {
      const x = numArg(args, 0);
      const b = optNumber(args, 1, 10);
      if (isError(x)) return x;
      if (isError(b)) return b;
      if (x <= 0 || b <= 0 || b === 1) return ERR.num();
      // base 10 exactly, as LOG10 (Math.log(1000) / Math.log(10) is 2.9999999999999996)
      return b === 10 ? Math.log10(x) : Math.log(x) / Math.log(b);
    },
  },
  // (an argument left empty is 0, POWER(2,) = 1; a written "" is #VALUE! as for ^)
  POWER: { min: 2, max: 2, fn: (args) => binary('^', omitted(args, 0) ? 0 : scalar(args[0]), omitted(args, 1) ? 0 : scalar(args[1])) },
  MOD: {
    min: 2, max: 2,
    fn: (args) => {
      const x = numArg(args, 0), d = numArg(args, 1);
      if (isError(x)) return x;
      if (isError(d)) return d;
      if (d === 0) return ERR.div0();
      return x - d * Math.floor(x / d);
    },
  },
  // CEILING and FLOOR (Excel 2010's): to a multiple of the significance; a positive number with a negative significance is #NUM!
  CEILING: { min: 2, max: 2, fn: toMultiple(Math.ceil) },
  FLOOR: { min: 2, max: 2, fn: toMultiple(Math.floor) },
  FACT: {
    min: 1, max: 1,
    fn: num1((x) => {
      const n = Math.trunc(x);
      if (n < 0 || n > 170) return ERR.num('FACT accepts 0 to 170');
      let f = 1;
      for (let i = 2; i <= n; i++) f *= i;
      return f;
    }),
  },
  COMBIN: {
    min: 2, max: 2,
    fn: (args) => {
      const a = numArg(args, 0), b = numArg(args, 1);
      if (isError(a)) return a;
      if (isError(b)) return b;
      const n = Math.trunc(a), k = Math.trunc(b);
      if (n < 0 || k < 0 || k > n) return ERR.num('COMBIN needs 0 ≤ number_chosen ≤ number');
      let c = 1;
      for (let i = 1; i <= Math.min(k, n - k); i++) {
        c = (c * (n - Math.min(k, n - k) + i)) / i;
        // each step only makes it bigger: once it is too big to hold there is no point going on (COMBIN(1E15, 5E14) would run 5E14 times)
        if (!Number.isFinite(c)) break;
      }
      if (!Number.isFinite(c)) return ERR.num();
      return c < 2 ** 53 ? Math.round(c) : c;
    },
  },
  // PMT(rate, nper, pv, [fv], [type]): the payment each period of a loan or saving (type 1: at the start of each period)
  PMT: {
    min: 3, max: 5,
    fn: (args) => {
      const r = numArg(args, 0), n = numArg(args, 1), pv = numArg(args, 2), fv = optNumber(args, 3, 0), type = optNumber(args, 4, 0);
      const bad = firstError(r, n, pv, fv, type);
      if (bad) return bad;
      const [rate, nper, p, f, t] = [r, n, pv, fv, type] as number[];
      if (nper === 0) return ERR.num('PMT needs a number of periods');
      if (rate === 0) return -(p + f) / nper;
      const g = Math.pow(1 + rate, nper);
      return (-rate * (f + p * g)) / ((1 + rate * (t ? 1 : 0)) * (g - 1));
    },
  },
  // NPV(rate, value1, …): the values (at the end of periods 1, 2, …) worth today
  NPV: {
    min: 2, max: 255,
    fn: (args) => {
      const r = numArg(args, 0);
      if (isError(r)) return r;
      if (r === -1) return ERR.div0();
      const xs = numbers(argsFrom(args, 1));
      if (isError(xs)) return xs;
      return xs.reduce((s, x, i) => s + x / Math.pow(1 + r, i + 1), 0);
    },
  },
  PI: { min: 0, max: 0, fn: () => Math.PI },
  // (every value is looked at, so an error anywhere gives the error, as in Excel; AND(FALSE, 1/0) is #DIV/0!. With no
  // logical value at all, in cells or typed in, there is nothing to decide and the answer is #VALUE!.)
  AND: {
    min: 1, max: 255,
    fn: (args) => allOrAny(args, false),
  },
  OR: {
    min: 1, max: 255,
    fn: (args) => allOrAny(args, true),
  },
  NOT: { min: 1, max: 1, fn: (args) => { const b = toBool(scalar(args[0])); return isError(b) ? b : !b; } },
  CONCATENATE: {
    min: 1, max: 255,
    fn: (args) => {
      let s = '';
      for (const a of args) {
        const t = toText(scalar(a));
        if (isError(t)) return t;
        s += t;
      }
      return s;
    },
  },
  LEN: { min: 1, max: 1, fn: text1((s) => s.length) },
  UPPER: { min: 1, max: 1, fn: text1((s) => s.toUpperCase()) },
  LOWER: { min: 1, max: 1, fn: text1((s) => s.toLowerCase()) },
  TRIM: { min: 1, max: 1, fn: text1((s) => s.trim().replace(/ {2,}/g, ' ')) },
  ISBLANK: { min: 1, max: 1, fn: is((v) => v === null) },
  ISNUMBER: { min: 1, max: 1, fn: is((v) => typeof v === 'number') },
  ISTEXT: { min: 1, max: 1, fn: is((v) => typeof v === 'string') },
  ISERROR: { min: 1, max: 1, fn: is((v) => isError(v)) },
  ISNA: { min: 1, max: 1, fn: is((v) => isError(v) && v.code === '#N/A') },
  NA: { min: 0, max: 0, fn: () => ERR.na() },
  ...CRITERIA_FUNCTIONS,
  ...LOOKUP_FUNCTIONS,
  ...TEXT_FUNCTIONS,
  ...CHEM_FUNCTIONS,
  ...STATS_FUNCTIONS,
  ...ANALYSIS_FUNCTIONS,
  ...DATE_FUNCTIONS,
  ...ARRAY_FUNCTIONS,
  // LAMBDA helpers: the LAMBDA comes last
  // MAP(array1, …, LAMBDA): the LAMBDA worked out for each value (of each array together)
  MAP: {
    min: 2, max: 254,
    fn: (args, host) => {
      const f = args[args.length - 1];
      if (!(f instanceof LambdaValue)) return needLambda('MAP', f);
      // (a few whole columns, or rows, each worked out on its own, empty ones too: what is asked of one can be which it is)
      const from = args.slice(0, -1).map((a): Arg => {
        if (!isBlock(a) || (a.h <= MAX_ARRAY / 100 && a.w <= MAX_ARRAY / 100 && a.h * a.w <= MAX_ARRAY)) return a;
        const rows = a.h <= 100 ? a.h : a.block.length, cols = a.w <= 100 ? a.w : maxOf(a.block.map((r) => r.length), 0);
        return rows * cols > MAX_ARRAY ? a : { ...a, block: Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_x, j) => at(a, i, j))) };
      });
      // (each value knows its cell, as in Excel: MAP(A5:A9, LAMBDA(c, ROW(c))))
      // (over a whole column or row, one answer stands for all the empty cells past the ones in use, unless the LAMBDA asks
      // where one of those is)
      let whole = false;
      const place = (vals: Value[], i: number, j: number) => {
        const outer = placeAsked, cells = from.map((a) => (isBlock(a) ? cellIn(a, a.h === 1 ? 0 : i, a.w === 1 ? 0 : j) : undefined));
        // (the place of another cell, or only the row of one past the columns in use, is the same for all of them)
        placeAsked = (r, axis) => {
          outer?.(r, axis);
          if (r.kind === 'cell') from.forEach((a, k) => {
            const c = cells[k];
            if (!isBlock(a) || !c || c.a.row !== r.a.row || c.a.col !== r.a.col || !(host.sameSheet?.(c.sheet, r.sheet) ?? true)) return;
            if ((axis !== 'col' && a.h > 1 && i >= a.block.length) || (axis !== 'row' && a.w > 1 && j >= (a.block[0]?.length ?? 0))) whole = true;
          });
        };
        try { return lambdaValue(f, [...vals], cells, host); } finally { placeAsked = outer; }
      };
      const h = maxOf(from.map((a) => (isBlock(a) ? a.h : 1)), 1), w = maxOf(from.map((a) => (isBlock(a) ? a.w : 1)), 1);
      const got = lift(from, place);
      if (!isBlock(got) || !got.beyond) return got;
      // (one of those in each column, or row, past the ones in use)
      if (h >= MAX_ROWS && h > got.block.length) for (let j = 0; j < got.block[0].length; j++) at(got, got.block.length, j);
      if (w >= MAX_COLS && w > got.block[0].length) for (let i = 0; i < got.block.length; i++) at(got, i, got.block[0].length);
      if (!whole) return got;
      if (h * w > MAX_ARRAY) return ERR.num('Too many cells for a LAMBDA that uses the place of each');
      return array(Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_x, j) => place(from.map((a) => {
        if (!isBlock(a)) return a as Value;
        const ii = a.h === 1 ? 0 : i, jj = a.w === 1 ? 0 : j;
        return ii < a.h && jj < a.w ? at(a, ii, jj) : ERR.na('Outside the smaller array');
      }), i, j))));
    },
  },
  // REDUCE(start, array, LAMBDA(total, value)): one total carried through every value
  REDUCE: { min: 3, max: 3, fn: (args, host) => scan(args, false, host) },
  // SCAN(start, array, LAMBDA(total, value)): the running totals
  SCAN: { min: 3, max: 3, fn: (args, host) => scan(args, true, host) },
  // BYROW(array, LAMBDA(row)) and BYCOL(array, LAMBDA(column)): one answer per row (column)
  BYROW: { min: 2, max: 2, fn: (args, host) => byLine(args, true, host) },
  BYCOL: { min: 2, max: 2, fn: (args, host) => byLine(args, false, host) },
  // MAKEARRAY(rows, columns, LAMBDA(row, column))
  MAKEARRAY: {
    min: 3, max: 3,
    fn: (args, host) => {
      const r = numArg(args, 0), c = numArg(args, 1);
      if (isError(r)) return r;
      if (isError(c)) return c;
      const f = args[2];
      if (!(f instanceof LambdaValue)) return needLambda('MAKEARRAY', f);
      const R = Math.trunc(r), C = Math.trunc(c);
      if (R < 1 || C < 1) return ERR.value('Rows and columns must be 1 or more');
      if (R * C > 1_000_000) return ERR.num('The array would be too large');
      return array(Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => lambdaValue(f, [i + 1, j + 1], undefined, host))));
    },
  },
};

const needLambda = (name: string, got: Arg): CellError => (isError(got) && !(got instanceof LambdaValue) && !isBlock(got) ? got : ERR.value(`${name}'s last argument is a LAMBDA, such as LAMBDA(x, x*2)`));

/** An empty argument slot, as in ROUND(A1,): not the same as a written "". */
const isEmptySlot = (n: Node | undefined): boolean => n?.t === 'str' && n.missing === true;

/** An argument that gives a value back as it is (IF's answers, CHOOSE's choices, IFERROR's fallback…): left empty it is 0, as in Excel (=CHOOSE(1,,5)+1 is 1), not empty text. */
const slotValue = (n: Node, host: EvalHost): Arg => (isEmptySlot(n) ? plain(0) : evalNode(n, host));

/** REDUCE and SCAN. */
function scan(args: Arg[], keepAll: boolean, host: EvalHost): Arg {
  const f = args[2];
  if (!(f instanceof LambdaValue)) return needLambda(keepAll ? 'SCAN' : 'REDUCE', f);
  // a left-out start is 0, as in REDUCE(, A1:A3, …); a written "" stays text, as in REDUCE("", A1:A3, LAMBDA(t, v, t&v))
  let acc: Arg = omitted(args, 0) ? 0 : args[0];
  let from: Given;
  if (isBlock(acc) && acc.at && !acc.array) {
    from = rangeRef(acc.sheet, { r1: acc.at.r, c1: acc.at.c, r2: acc.at.r + acc.h - 1, c2: acc.at.c + acc.w - 1 });
    if (!isMulti(acc)) acc = at(acc, 0, 0);
  }
  const rows = rowsOf(args[1]);
  const out: Value[][] = [];
  for (let i = 0; i < rows.length; i++) {
    const line: Value[] = [];
    for (let j = 0; j < rows[i].length; j++) {
      acc = applyLambda(f, [acc, rows[i][j]], [from, cellIn(args[1], i, j)], host);
      from = given;
      if (keepAll) line.push(isMulti(acc) ? ERR.calc('The LAMBDA must give one value here, not an array') : scalar(acc));
    }
    out.push(line);
  }
  return keepAll ? array(out) : acc;
}

/** BYROW and BYCOL. */
function byLine(args: Arg[], byRow: boolean, host: EvalHost): Arg {
  const f = args[1];
  if (!(f instanceof LambdaValue)) return needLambda(byRow ? 'BYROW' : 'BYCOL', f);
  const rows = rowsOf(args[0]);
  const from = args[0];
  // (a column of whole columns is a whole one, its empty cells too, though only those in use are held: COUNTBLANK, ROWS; and so is a row of whole rows)
  const long = isBlock(from) && (!from.array || !!from.beyond) ? (byRow ? (from.w >= MAX_COLS ? from.w : 0) : from.h >= MAX_ROWS ? from.h : 0) : 0;
  /** One row or column: still cells where it came from cells, so SUBTOTAL and ROW can tell which. */
  const part = (cells: Value[][], i: number, j: number): Value => {
    const h = byRow ? cells.length : Math.max(cells.length, long), wide = byRow ? Math.max(cells[0]?.length ?? 0, long) : cells[0]?.length ?? 0;
    if (!isBlock(from) || !from.at || from.array) return lambdaValue(f, [long && isBlock(from) ? { block: cells, h, w: wide, array: true, beyond: (y, x) => at(from, i + y, j + x) } : array(cells)], undefined, host);
    const r = from.at.r + i, c = from.at.c + j;
    const b: Block = { block: cells, h, w: wide, at: { r, c }, ...(from.sheet !== undefined ? { sheet: from.sheet } : {}) };
    return lambdaValue(f, [b], [rangeRef(from.sheet, { r1: r, c1: c, r2: r + h - 1, c2: c + wide - 1 })], host);
  };
  const w = rows[0]?.length ?? 0;
  const got = byRow ? array(rows.map((r, i) => [part([r], i, 0)])) : array([Array.from({ length: w }, (_, j) => part(rows.map((r) => [r[j]]), 0, j))]);
  // (whole columns, or rows, are gone over as far as the cells in use: the lines after those are worked out when they are asked for)
  const whole = isBlock(from) && (!from.array || !!from.beyond) && (byRow ? from.h >= MAX_ROWS && from.h > got.h : from.w >= MAX_COLS && from.w > got.w);
  if (!whole) return got;
  const known = new Map<number, Value>();
  const line = (k: number): Value => {
    let v = known.get(k);
    if (v === undefined) {
      v = byRow ? part([Array.from({ length: w }, (_, j) => at(from, k, j))], k, 0) : part(rows.map((_, i) => [at(from, i, k)]), 0, k);
      if (known.size >= 4096) known.clear();
      known.set(k, v);
    }
    return v;
  };
  // (one of those stands for all of them, unless the LAMBDA asks where it is)
  const outer = placeAsked, held = byRow ? got.h : got.w;
  let placed = false;
  placeAsked = (r, axis) => {
    outer?.(r, axis);
    if (axis !== (byRow ? 'col' : 'row') && from.at && (byRow ? r.a.row === from.at.r + held : r.a.col === from.at.c + held)) placed = true;
  };
  try { line(held); } finally { placeAsked = outer; }
  // (where it does, each would have to be worked out, a million of them, wide ones and one in another too: only those as far as the cells in use are, for the last row in use and the like)
  if (placed) return got;
  return { ...got, ...(byRow ? { h: from.h } : { w: from.w }), beyond: (i, j) => line(byRow ? i : j) };
}

/** Does argument k (from 0) of a function take one value (rather than a block of cells)? */
export function takesOneValue(name: string, k: number): boolean {
  // (DUPLICATE's second is the cells to look in)
  if (name === 'DUPLICATE') return k === 0;
  // (the chemistry functions: a compound, then what to give of it)
  if (Object.hasOwn(PROPERTIES, name) || Object.hasOwn(ISOTOPE_FUNCTIONS, name) || name === 'HAMMETT') return true;
  const which = Object.hasOwn(LIFTED, name) ? LIFTED[name] : 0;
  return typeof which === 'number' ? k < which : which(k);
}

/** The second argument only: a condition, a rank, an index into the numbers of the first. */
const second = (k: number): boolean => k === 1;
/** Every other argument from the one numbered `from` on: the conditions of the *IFS functions. */
const everyOther = (from: number) => (k: number): boolean => k >= from && (k - from) % 2 === 0;

/**
 * Functions that take one value in some of their arguments: given an array there, they are
 * worked out for each of its values and give an array (=LEN(A2:A9), =YEAR(B2:B20),
 * =LARGE(A2:A9,{1,2,3})), as in Excel. The number says how many leading arguments; a function
 * says which ones, by their place from 0.
 */
const LIFTED: Record<string, number | ((k: number) => boolean)> = {
  ROUND: 2, ROUNDUP: 2, ROUNDDOWN: 2, INT: 1, ABS: 1, SQRT: 1, EXP: 1, LN: 1, LOG10: 1, LOG: 2, POWER: 2, MOD: 2, NOT: 1,
  LEN: 1, UPPER: 1, LOWER: 1, TRIM: 1, LEFT: 2, RIGHT: 2, MID: 3, FIND: 3, SEARCH: 3, SUBSTITUTE: 4, REPLACE: 4, TEXT: 2, VALUE: 1,
  CONCATENATE: 255, ISBLANK: 1, ISNUMBER: 1, ISTEXT: 1, ISERROR: 1, ISNA: 1,
  VLOOKUP: (k) => k === 0 || k === 2, HLOOKUP: (k) => k === 0 || k === 2, INDEX: (k) => k === 1 || k === 2, LOOKUP: 1, MATCH: 1, XMATCH: 1, XLOOKUP: 1,
  CEILING: 2, FLOOR: 2, FACT: 1, COMBIN: 2,
  COUNTIF: second, SUMIF: second, AVERAGEIF: second,
  COUNTIFS: everyOther(1), SUMIFS: everyOther(2), AVERAGEIFS: everyOther(2), MAXIFS: everyOther(2), MINIFS: everyOther(2),
  LARGE: second, SMALL: second, PERCENTILE: second, 'PERCENTILE.INC': second, 'PERCENTILE.EXC': second,
  QUARTILE: second, 'QUARTILE.INC': second, 'QUARTILE.EXC': second,
  RANK: 1, 'RANK.EQ': 1, 'RANK.AVG': 1, PERCENTRANK: second, 'PERCENTRANK.INC': second, 'PERCENTRANK.EXC': second, FORECAST: 1,
  // the numbers of the distributions, and a loan's
  'NORM.DIST': 4, NORMDIST: 4, 'NORM.S.DIST': 2, NORMSDIST: 1, 'NORM.INV': 3, NORMINV: 3, 'NORM.S.INV': 1, NORMSINV: 1,
  'T.DIST': 3, 'T.DIST.2T': 2, 'T.DIST.RT': 2, TDIST: 3, 'T.INV': 2, 'T.INV.2T': 2, TINV: 2,
  'F.DIST': 4, 'F.DIST.RT': 3, FDIST: 3, 'F.INV': 3, 'F.INV.RT': 3, FINV: 3,
  'CHISQ.DIST': 3, 'CHISQ.DIST.RT': 2, CHIDIST: 2, 'CHISQ.INV': 2, 'CHISQ.INV.RT': 2, CHIINV: 2,
  CONFIDENCE: 3, 'CONFIDENCE.NORM': 3, 'CONFIDENCE.T': 3, PMT: 5, SIGMA: 2,
  ...DATE_LIFTED,
};

/** Functions that only work out the arguments they need, or need a reference rather than the values in it. */
const LAZY: Record<string, (argNodes: Node[], host: EvalHost) => Arg> = {
  FIELDVALUE: (argNodes, host) => fieldValue(argNodes, host),
  IF: (argNodes, host) => {
    if (argNodes.length < 2 || argNodes.length > 3) return plain(ERR.value('IF needs 2 or 3 arguments: IF(test, if true, if false)'));
    const test = evalNode(argNodes[0], host), one = oneOfArray(test);
    // an answer left empty (IF(A1,,1)) is 0, as in Excel, not empty text (which arithmetic turns away)
    const answer = (i: number): Arg => slotValue(argNodes[i], host);
    if (isMulti(test)) {
      // a test for each value of an array: both answers are needed
      const t = answer(1), f = argNodes.length > 2 ? answer(2) : false;
      return plain(lift([test, ...(adding ? unusedCut(test, [t, f]) : [t, f])], ([c, x, y]) => { const b = toBool(c); return isError(b) ? b : b ? x : y; }));
    }
    const c = toBool(scalar(test));
    if (isError(c)) return plain(c);
    return picked(c ? answer(1) : argNodes.length > 2 ? answer(2) : plain(false), one);
  },
  IFERROR: (argNodes, host) => {
    if (argNodes.length !== 2) return plain(ERR.value('IFERROR needs 2 arguments'));
    const a = evalNode(argNodes[0], host), one = oneOfArray(a);
    if (isMulti(a)) return plain(lift([a, slotValue(argNodes[1], host)], ([x, y]) => {
      const tx = tidyValue(x);
      return isError(tx) && tx.code !== '#BUSY!' ? y : tx;
    }));
    const v = tidyValue(scalar(a));
    if (one) { const y = isError(v) && v.code !== '#BUSY!' ? slotValue(argNodes[1], host) : v; return isMulti(y) ? y : valueFrom(scalar(y), true); }
    return isError(v) && v.code !== '#BUSY!' ? asValue(slotValue(argNodes[1], host)) : asValue(v);
  },
  IFNA: (argNodes, host) => {
    if (argNodes.length !== 2) return plain(ERR.value('IFNA needs 2 arguments'));
    const a = evalNode(argNodes[0], host), one = oneOfArray(a);
    if (isMulti(a)) return plain(lift([a, slotValue(argNodes[1], host)], ([x, y]) => (isError(x) && x.code === '#N/A' ? y : x)));
    const v = scalar(a);
    if (one) { const y = isError(v) && v.code === '#N/A' ? slotValue(argNodes[1], host) : v; return isMulti(y) ? y : valueFrom(scalar(y), true); }
    return isError(v) && v.code === '#N/A' ? asValue(slotValue(argNodes[1], host)) : asValue(v);
  },
  // LET(name1, value1, …, calculation): names for values, used in the calculation
  LET: (argNodes, host) => {
    if (argNodes.length < 3 || argNodes.length % 2 === 0) return plain(ERR.value('LET needs names and values in pairs, then the calculation: LET(x, A1*2, x+1)'));
    let h = host;
    for (let i = 0; i + 1 < argNodes.length; i += 2) {
      const nm = argNodes[i];
      if (nm.t !== 'name') return plain(ERR.value('LET\'s names are plain names such as x or total (not cell addresses or numbers)'));
      // (a name for cells remembers which, so ROW(x) numbers them, and SUMIF(A1:A3,1,amt) sizes its sum range from amt as from B1)
      const value = slotValue(argNodes[i + 1], h);
      h = withVars(h, new Map([[nm.v.toUpperCase(), value]]), [given]);
    }
    return evalNode(argNodes[argNodes.length - 1], h);
  },
  // LAMBDA(parameter1, …, calculation): a function of your own, called with its values
  LAMBDA: (argNodes, host) => {
    if (!argNodes.length || argNodes.length > 254) return ERR.value('LAMBDA needs its parameters, then the calculation: LAMBDA(x, x*2)');
    const names: string[] = [];
    for (const p of argNodes.slice(0, -1)) {
      if (p.t !== 'name') return ERR.value('A LAMBDA\'s parameters are plain names such as x or rate, and the calculation comes last');
      names.push(p.v.toUpperCase());
    }
    if (new Set(names).size !== names.length) return ERR.value('A LAMBDA\'s parameters need different names');
    return new LambdaValue(names, argNodes[argNodes.length - 1], host);
  },
  // ROW([reference]) and COLUMN([reference]): row and column numbers (of the formula's own cell when left out)
  ROW: (argNodes, host) => rowCol(argNodes, host, true),
  COLUMN: (argNodes, host) => rowCol(argNodes, host, false),
  // ROWS(block) and COLUMNS(block): how many rows and columns it has
  ROWS: (argNodes, host) => sizeOf(argNodes, host, true),
  COLUMNS: (argNodes, host) => sizeOf(argNodes, host, false),
  // IFS(test1, value1, test2, value2, …): the value of the first test that is TRUE
  IFS: (argNodes, host) => {
    if (argNodes.length < 2 || argNodes.length % 2) return plain(ERR.value('IFS needs pairs: IFS(test1, value1, test2, value2, …)'));
    const pick = (vals: readonly Value[]): Value => {
      for (let i = 0; i < vals.length; i += 2) {
        const c = toBool(vals[i]);
        if (isError(c)) return plain(c);
        if (c) return vals[i + 1];
      }
      return plain(ERR.na('None of the tests is TRUE'));
    };
    let one = false;
    for (let i = 0; i < argNodes.length; i += 2) {
      const test = evalNode(argNodes[i], host);
      one ||= oneOfArray(test);
      // a test for each value of an array: every answer from here on may be needed
      if (isMulti(test)) return plain(lift([test, ...argNodes.slice(i + 1).map((a, k) => (k % 2 ? evalNode(a, host) : slotValue(a, host)))], pick));
      const c = toBool(scalar(test));
      if (isError(c)) return plain(c);
      if (c) return picked(slotValue(argNodes[i + 1], host), one);
    }
    return plain(ERR.na('None of the tests is TRUE'));
  },
  // SWITCH(value, match1, result1, …, [otherwise])
  SWITCH: (argNodes, host) => {
    if (argNodes.length < 3) return plain(ERR.value('SWITCH needs a value, then pairs of match and result: SWITCH(A1, 1, "one", 2, "two", "other")'));
    const none = () => ERR.na('No match, and no value for otherwise');
    const hit = (m: Value, v: Value) => typeof m === typeof v && compareValues(m, v) === 0;
    /** The answer for one value, from the value, then the matches with their results, and what to give otherwise. */
    const pick = ([v, ...rest]: readonly Value[]): Value => {
      if (isError(v)) return plain(v);
      let i = 0;
      for (; i + 1 < rest.length; i += 2) {
        if (isError(rest[i])) return rest[i];
        if (hit(rest[i], v)) return rest[i + 1];
      }
      return i < rest.length ? rest[i] : plain(none());
    };
    const given = evalNode(argNodes[0], host);
    let one = oneOfArray(given);
    /** The arguments from i on, for a value or a match that is an array (every one may be needed). */
    const from = (i: number): Arg[] => argNodes.slice(i).map((a, k) => (k % 2 === 0 && i + k + 1 < argNodes.length ? evalNode(a, host) : slotValue(a, host)));
    if (isMulti(given)) return plain(lift([given, ...from(1)], pick));
    const v = scalar(given);
    if (isError(v)) return plain(v);
    let i = 1;
    for (; i + 1 < argNodes.length; i += 2) {
      const match = evalNode(argNodes[i], host);
      one ||= oneOfArray(match);
      if (isMulti(match)) return plain(lift([v, match, slotValue(argNodes[i + 1], host), ...from(i + 2)], pick));
      const m = scalar(match);
      if (isError(m)) return plain(m);
      if (hit(m, v)) return picked(slotValue(argNodes[i + 1], host), one);
    }
    return i < argNodes.length ? picked(slotValue(argNodes[i], host), one) : plain(none());
  },
  CHOOSE: (argNodes, host) => {
    if (argNodes.length < 2) return plain(ERR.value('CHOOSE needs a number and the values to choose from'));
    const index = evalNode(argNodes[0], host), one = oneOfArray(index);
    if (isMulti(index)) {
      // a choice for each index of an array: CHOOSE({1,2},B2:B9,A2:A9) puts two columns side by side
      return plain(lift([index, ...argNodes.slice(1).map((a) => slotValue(a, host))], ([x, ...choices]) => {
        const i = chooseIndex(x, choices.length);
        return isError(i) ? i : choices[i - 1];
      }));
    }
    const i = chooseIndex(scalar(index), argNodes.length - 1);
    return isError(i) ? plain(i) : picked(slotValue(argNodes[i], host), one);
  },
  OFFSET: (argNodes, host) => {
    const r = offsetRef(argNodes, host);
    if (isError(r)) return plain(r);
    host.madeRef?.(r);
    return evalNode({ t: 'ref', v: r }, host);
  },
  INDIRECT: (argNodes, host) => {
    const r = indirectRef(argNodes, host);
    if (isError(r)) return plain(r);
    host.madeRef?.(r);
    return evalNode({ t: 'ref', v: r }, host);
  },
};

/** The functions of LAZY that hand back what one of their arguments, or the cells they point at, is a reference to: they leave it in `given`. */
export const HAND_BACK = new Set(['IF', 'IFS', 'IFERROR', 'IFNA', 'SWITCH', 'CHOOSE', 'LET', 'OFFSET', 'INDIRECT']);

/**
 * FIELDVALUE(A2,"Molecular weight"): a field of the compound card in A2, or of each cell of a
 * block (an array). #FIELD! for a cell that isn't a compound, or a field its card doesn't have.
 */
function fieldValue(argNodes: Node[], host: EvalHost): Arg {
  if (argNodes.length !== 2) return ERR.value('FIELDVALUE needs a compound cell and a field: FIELDVALUE(A2,"Molecular weight")');
  const name = scalar(evalNode(argNodes[1], host));
  if (isError(name)) return name;
  const r = refOf(argNodes[0], host);
  if (isError(r)) return ERR.field('FIELDVALUE needs a cell holding a compound (Data ▸ Data Types ▸ Compound)');
  if (r.sheet !== undefined && !host.hasSheet(r.sheet)) return noSheet(r.sheet, host);
  const one = (row: number, col: number): Value => {
    const v = host.field?.(r.sheet, row, col, String(name ?? ''));
    if (v === undefined) return ERR.field('The cell isn\'t a compound (Data ▸ Data Types ▸ Compound)');
    if (v === null) return ERR.field(`The compound has no field "${String(name ?? '')}"`);
    return v;
  };
  const R = resolvedRange(r, host);
  if (isError(R)) return R;
  if (argNodes[0].t === 'fn') host.madeRef?.(r);
  if (R.r1 === R.r2 && R.c1 === R.c2) return one(R.r1, R.c1);
  if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) > 100000) return ERR.value('FIELDVALUE takes a block of up to 100,000 cells');
  return array(Array.from({ length: R.r2 - R.r1 + 1 }, (_, i) => Array.from({ length: R.c2 - R.c1 + 1 }, (_, j) => one(R.r1 + i, R.c1 + j))));
}

/** The numbers of a run of rows as ROW gives them: a million for a whole column, made once for all the formulas worked out together. */
let rowsMade: { r1: number; r2: number; of: WeakRef<Block> } | null = null;
function rowNumbers(r1: number, r2: number): Block {
  const had = rowsMade?.r1 === r1 && rowsMade.r2 === r2 ? rowsMade.of.deref() : undefined;
  if (had) return had;
  const made: Block = { ...array(Array.from({ length: r2 - r1 + 1 }, (_, i) => [r1 + i + 1])), counts: true };
  if (r2 - r1 >= 10_000) rowsMade = { r1, r2, of: new WeakRef(made) };
  return made;
}

/** The functions that give the same whether the rows past those in use are held or only counted (FILTER, TAKE, UNIQUE and a spill go by the rows held). */
const ADDS_UP = new Set(['MAX', 'MIN', 'SUM', 'COUNT', 'AVERAGE', 'SUMPRODUCT']);
/** Is what is worked out now only for one of those, or for an IF in one? */
let adding = false;

/** An array as tall as the sheet cut to its first `n` rows, where what it holds past them isn't used. */
const cutTo = (a: Arg, n: number): Arg => (isBlock(a) && a.h >= MAX_ROWS && a.block.length > n ? { block: a.block.slice(0, n), h: a.h, w: a.w, array: true, beyond: () => null } : a);

/** What a test (or a factor) down whole columns gives past the rows in use, one value for each column, and how many rows those are; null when it isn't one. */
function pastUsed(b: Arg): { n: number; rest: Value[] } | null {
  if (!isBlock(b) || b.h < MAX_ROWS || b.w > 100 || (b.array && !b.beyond)) return null;
  const n = Math.max(1, b.block.length);
  return n < b.h ? { n, rest: Array.from({ length: b.w }, (_, j) => at(b, n, j)) } : null;
}

/** IF's two answers for a test down whole columns, without the rows of one that no row past those in use takes: IF(A:A<>"",ROW(A:A)) is worked out for the rows in use. */
function unusedCut(test: Arg, [yes, no]: [Arg, Arg]): [Arg, Arg] {
  const past = pastUsed(test);
  if (!past) return [yes, no];
  const said = past.rest.map((v) => toBool(v));
  return [said.some((b) => b === true) ? yes : cutTo(yes, past.n), said.some((b) => b === false) ? no : cutTo(no, past.n)];
}

/** Two factors, the same way: (A:A<>"")*ROW(A:A) is 0 past the rows in use whatever the row's number. */
function timesZeroCut(l: Arg, r: Arg): [Arg, Arg] {
  const cut = (by: Arg, a: Arg): Arg => {
    if (!isBlock(a) || !a.counts) return a;
    const past = pastUsed(by);
    return past && past.rest.every((v) => v === false || v === 0 || v === null) ? cutTo(a, past.n) : a;
  };
  return [cut(r, l), cut(l, r)];
}

/** ROW and COLUMN. */
function rowCol(argNodes: Node[], host: EvalHost, row: boolean): Arg {
  if (argNodes.length > 1) return ERR.value(`${row ? 'ROW' : 'COLUMN'} takes one reference, or none for its own cell`);
  if (!argNodes.length || isEmptySlot(argNodes[0])) {
    const h = host.home;
    return h ? (row ? h.row : h.col) + 1 : ERR.value('No cell to number');
  }
  const r = refOf(argNodes[0], host, row ? 'row' : 'col');
  if (isError(r)) return r;
  const R = resolvedRange(r, host);
  if (isError(R)) return R;
  if (row) {
    if (R.r1 === R.r2) return R.r1 + 1;
    return rowNumbers(R.r1, R.r2);
  }
  if (R.c1 === R.c2) return R.c1 + 1;
  return array([Array.from({ length: R.c2 - R.c1 + 1 }, (_, j) => R.c1 + j + 1)]);
}

/** ROWS and COLUMNS: an error gives that error, but one cell that holds an error is still one row and one column. */
function sizeOf(argNodes: Node[], host: EvalHost, rows: boolean): Value {
  if (argNodes.length !== 1) return ERR.value(`${rows ? 'ROWS' : 'COLUMNS'} needs 1 argument`);
  const a = evalNode(argNodes[0], host);
  if (isBlock(a)) return rows ? a.h : a.w;
  return isError(a) && !oneCell(given) ? a : 1;
}

/** Functions whose cells can't be known from the formula's text, or whose answers change by themselves, so they are worked out again after the others and after every change. */
export const VOLATILE_FUNCTIONS = ['OFFSET', 'INDIRECT', 'TODAY', 'NOW'];

/** Every function name, for the formula bar's suggestions. */
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(LAZY), ...Object.keys(PROPERTIES), ...Object.keys(ISOTOPE_FUNCTIONS), 'HAMMETT'].sort();

/** A reference worked out in a formula: as written, or made by INDIRECT or OFFSET. */
function refOf(n: Node, host: EvalHost, axis: Axis = 'both'): RefToken | CellError {
  if (n.t === 'ref') return n.v.broken ? ERR.ref() : n.v;
  if (n.t === 'fn' && n.name === 'INDIRECT') return indirectRef(n.args, host);
  if (n.t === 'fn' && n.name === 'OFFSET') return offsetRef(n.args, host);
  // a LET or LAMBDA name comes first: it hides a defined name of the same spelling, as it does when the formula is worked out
  const named = refNamed(n, host);
  if (named) { if (n.t === 'name' && host.vars?.has(n.v.toUpperCase())) placeAsked?.(named, axis); return named.broken ? ERR.ref() : named; }
  // anything else may hand back a reference: INDEX(A1:A9,3), IF(TRUE,A1), a name for either of them
  const v = evalNode(n, host), r = known(given);
  if (r) { placeAsked?.(r, axis); return r; }
  return isError(v) ? v : ERR.value('A cell reference is needed here');
}

/** The reference to a block of cells that is there. */
function rangeRef(sheet: string | undefined, R: Range): RefToken | undefined {
  const r = blockRef(sheet, R.r1, R.c1, R.r2, R.c2);
  return isError(r) ? undefined : r;
}

/** A reference to the block r1:c1 to r2:c2 of a sheet; #REF! when it runs off the sheet. */
function blockRef(sheet: string | undefined, r1: number, c1: number, r2: number, c2: number): RefToken | CellError {
  if (r1 < 0 || c1 < 0 || r2 >= MAX_ROWS || c2 >= MAX_COLS || r2 < r1 || c2 < c1) return ERR.ref('The reference runs off the sheet');
  const a = { row: r1, col: c1, absRow: true, absCol: true };
  if (r1 === r2 && c1 === c2) return { sheet, kind: 'cell', a };
  return { sheet, kind: 'range', a, b: { row: r2, col: c2, absRow: true, absCol: true } };
}

/** OFFSET(reference, rows, columns, [height], [width]): the block moved, and sized. */
function offsetRef(argNodes: Node[], host: EvalHost): RefToken | CellError {
  if (argNodes.length < 3 || argNodes.length > 5) return ERR.value('OFFSET needs a reference, rows and columns, then optionally height and width');
  const base = refOf(argNodes[0], host);
  if (isError(base)) return base;
  const r = resolvedRange(base, host);
  if (isError(r)) return r;
  const num = (i: number, dflt: number): number | CellError => {
    if (i >= argNodes.length || isEmptySlot(argNodes[i])) return dflt;
    // a written "" is text, not a number (#VALUE!, as in Excel), as for optNumber
    const v = scalar(evalNode(argNodes[i], host));
    return v === '' ? ERR.value('"" is not a number') : toNumber(v);
  };
  const dr = num(1, 0), dc = num(2, 0), h = num(3, r.r2 - r.r1 + 1), w = num(4, r.c2 - r.c1 + 1);
  for (const x of [dr, dc, h, w]) if (isError(x)) return x;
  const [DR, DC, H, W] = [dr, dc, h, w].map((x) => Math.trunc(x as number));
  if (H < 1 || W < 1) return ERR.ref('Height and width must be 1 or more');
  return blockRef(base.sheet, r.r1 + DR, r.c1 + DC, r.r1 + DR + H - 1, r.c1 + DC + W - 1);
}

/** INDIRECT("B2"), INDIRECT("Sheet2!A1:C5"), or with FALSE as the second argument "R2C3" (R1C1 style, rows and columns from 1). */
function indirectRef(argNodes: Node[], host: EvalHost): RefToken | CellError {
  if (argNodes.length < 1 || argNodes.length > 2) return ERR.value('INDIRECT needs the reference as text, and optionally FALSE for R1C1 style');
  const t = scalar(evalNode(argNodes[0], host));
  if (isError(t)) return t;
  if (typeof t !== 'string' || !t.trim()) return ERR.ref('INDIRECT needs a reference written as text');
  let a1: boolean | CellError = true;
  if (argNodes.length > 1) {
    const v = scalar(evalNode(argNodes[1], host));
    // an empty slot or a blank cell is FALSE (R1C1); a written "" is not a TRUE or FALSE, so #VALUE! as in Excel
    a1 = isEmptySlot(argNodes[1]) || v === null ? false : toBool(v);
    if (isError(a1)) return a1;
  }
  const text = t.trim();
  const bad = () => ERR.ref(`"${text}" is not a reference`);
  if (a1) {
    let toks;
    try { toks = tokenize(text).filter((x) => x.t !== 'ws'); } catch { return bad(); }
    // the text of a defined name stands for the cells it names (a dependent list's =INDIRECT(A2));
    // a name for a constant or a formula is not a reference
    if (toks.length === 1 && toks[0].t === 'name') return host.nameRef?.(toks[0].v) ?? bad();
    if (toks.length !== 1 || toks[0].t !== 'ref') return bad();
    const ref = toks[0].v;
    // a single address written with a sheet but checked here, so a missing sheet is #REF!
    if (ref.sheet !== undefined && !host.hasSheet(ref.sheet)) return ERR.ref(`There is no sheet called "${ref.sheet}"`);
    return ref;
  }
  const bang = text.lastIndexOf('!');
  let sheet: string | undefined;
  if (bang >= 0) {
    sheet = text.slice(0, bang).replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
    if (!host.hasSheet(sheet)) return ERR.ref(`There is no sheet called "${sheet}"`);
  }
  const m = /^R(\d+)C(\d+)(?::R(\d+)C(\d+))?$/i.exec(text.slice(bang + 1));
  if (!m) return bad();
  const r1 = Number(m[1]) - 1, c1 = Number(m[2]) - 1, r2 = m[3] ? Number(m[3]) - 1 : r1, c2 = m[4] ? Number(m[4]) - 1 : c1;
  return blockRef(sheet, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2));
}

/** The functions that leave out text and empty cells in what they are pointed at: they add up, average, rank or spread numbers, or join tests (AND, OR). */
const BY_REFERENCE = new Set(['AND', 'OR', 'SUM', 'PRODUCT', 'NPV', 'AVERAGE', 'MIN', 'MAX', 'MEDIAN', 'SKEW', 'KURT', 'MODE', 'STDEV', 'STDEVP', 'VAR', 'VARP', 'STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'COUNT']);

/** The functions that give a LAMBDA the cells of their arguments one by one, or by the row or column. */
const GOES_OVER = new Set(['MAP', 'REDUCE', 'SCAN', 'BYROW', 'BYCOL']);

/** The functions whose first argument is a range even when it is one cell: COUNTIF(A1,"Pd"). */
const RANGE_FIRST = new Set(['COUNTIF', 'SUMIF', 'AVERAGEIF']);
const RANGES_AND_CONDITIONS = new Set(['SUMIFS', 'AVERAGEIFS', 'MAXIFS', 'MINIFS']);
/** Is argument i of these functions a range of cells, not a condition? One cell there is a range of one, even when it holds an error. */
const rangeSlot = (name: string, i: number): boolean => (RANGE_FIRST.has(name) ? i === 0 || i === 2 : name === 'COUNTIFS' ? i % 2 === 0 : RANGES_AND_CONDITIONS.has(name) && (i === 0 || i % 2 === 1));

/**
 * SUMIF and AVERAGEIF read their sum range from its top-left cell, as large as the range tested,
 * as Excel does: SUMIF(A1:A10,">0",B1) adds B1:B10. Null when either reference can't be sized.
 */
export function sumRangeSized(range: RefToken, sum: RefToken): RefToken | null {
  if (range.broken || sum.broken || range.spill || sum.spill) return null;
  const R = refRange(range), T = refRange(sum);
  if (T.r2 - T.r1 === R.r2 - R.r1 && T.c2 - T.c1 === R.c2 - R.c1) return null;
  const sized = blockRef(sum.sheet, T.r1, T.c1, Math.min(MAX_ROWS - 1, T.r1 + R.r2 - R.r1), Math.min(MAX_COLS - 1, T.c1 + R.c2 - R.c1));
  return isError(sized) ? null : sized;
}

/** The cells of `r` INDEX gives with these arguments: the row, column or cell it picks; undefined when it can't be told. */
function pickedRef(args: Arg[], r: RefToken): RefToken | undefined {
  if (r.broken || r.spill || args.some((a, i) => i > 0 && isMulti(a))) return undefined;
  const place = indexPlace(args);
  if (isError(place)) return undefined;
  const R = refRange(r), row = R.r1 + place.r - 1, col = R.c1 + place.c - 1;
  return rangeRef(r.sheet, { r1: place.r ? row : R.r1, c1: place.c ? col : R.c1, r2: place.r ? row : R.r2, c2: place.c ? col : R.c2 });
}

/** The cells TAKE or DROP gives of the block `r` with these arguments. */
function partRef(take: boolean, args: Arg[], r: RefToken): RefToken | undefined {
  if (r.broken || r.spill || args.some((a, i) => i > 0 && isMulti(a))) return undefined;
  // (of whole columns, only as far down as the sheet is used, as the values given are)
  const R = refRange(r), size = rowSize(args[0]), of = partOf(take, args, size.h, size.w);
  return isError(of) ? undefined : rangeRef(r.sheet, { r1: R.r1 + of.r1, c1: R.c1 + of.c1, r2: R.r1 + of.r2 - 1, c2: R.c1 + of.c2 - 1 });
}

/** The cells of the range it returns from that XLOOKUP gives with these arguments, or what its "if not found" is a reference to. */
function lookedUpRef(args: Arg[], refs: Given[]): RefToken | undefined {
  // (looking for several values gives an array)
  if (args.some((a, i) => (i === 0 || i > 3) && isMulti(a))) return undefined;
  let place: ReturnType<typeof xlookupPlace>;
  // (a pattern with too many * to match picks nothing: the function's own answer says so)
  try { place = xlookupPlace(args); } catch (e) { if (e instanceof WildcardTooLong) return undefined; throw e; }
  if (isError(place)) return undefined;
  if (place.i < 0) return omitted(args, 3) ? undefined : known(refs[3]);
  const r = known(refs[2]);
  if (!r || r.broken || r.spill) return undefined;
  const R = refRange(r);
  return rangeRef(r.sheet, place.byCol ? { ...R, r1: R.r1 + place.i, r2: R.r1 + place.i } : { ...R, c1: R.c1 + place.i, c2: R.c1 + place.i });
}

/** A function's answer: a wildcard pattern with too many * to match is its error, which IFERROR and ISERROR can test. */
function worked(def: FnDef, args: Arg[], host: EvalHost): Arg {
  try { return def.fn(args, host); }
  catch (e) { if (e instanceof WildcardTooLong) return ERR.value(e.message); throw e; }
}

function call(name: string, argNodes: Node[], host: EvalHost): Arg {
  const was = adding;
  adding = ADDS_UP.has(name) || (was && name === 'IF');
  try { return callNamed(name, argNodes, host); } finally { adding = was; }
}

function callNamed(name: string, argNodes: Node[], host: EvalHost): Arg {
  // a LAMBDA named by LET
  const local = host.vars?.get(name.toUpperCase());
  if (local instanceof LambdaValue) return callLambda(local, argNodes, host);
  const lazy = LAZY[name];
  if (lazy) { const v = lazy(argNodes, host); return HAND_BACK.has(name) ? v : plain(v); }
  if (name === 'DUPLICATE') return plain(duplicate(argNodes, host));
  if (name === 'HAMMETT' || ISOTOPE_FUNCTIONS[name] || PROPERTIES[name]) {
    // (of an array of one compound, an array of one answer)
    const single = { of: false }, v = plain(name === 'HAMMETT' ? hammett(argNodes, host, single) : ISOTOPE_FUNCTIONS[name] ? isotope(name, argNodes, host, single) : chemistry(name, argNodes, host, single));
    if (single.of && !isMulti(v)) given = 'array';
    return v;
  }
  const def = FUNCTIONS[name];
  if (!def) {
    // a LAMBDA given a name in the Name Manager
    const named = host.name?.(name);
    if (named instanceof LambdaValue) return callLambda(named, argNodes, host);
    return plain(ERR.name(`${name} is not a function Chemweave knows`));
  }
  // INDEX, XLOOKUP, TAKE and DROP give back a reference to the cells they pick (found only if something asks for it)
  const part = name === 'TAKE' || name === 'DROP';
  const kept: Kept | undefined = part || name === 'INDEX' || name === 'XLOOKUP' ? { args: [], refs: [] } : undefined;
  const single = { of: false }, v = plain(callEager(name, def, argNodes, host, single, kept));
  if (single.of && !isMulti(v)) given = 'array';
  else if (part && kept?.args.length) given = () => { const r = known(kept.refs[0]); return r && partRef(name === 'TAKE', kept.args, r); };
  else if (kept?.args.length) given = name === 'INDEX' ? () => { const r = known(kept.refs[0]); return r && pickedRef(kept.args, r); } : () => lookedUpRef(kept.args, kept.refs);
  return v;
}

/** A function's arguments, and what each is a reference to. */
interface Kept { args: Arg[]; refs: Given[] }

/** A function given its arguments worked out. */
function callEager(name: string, def: FnDef, argNodes: Node[], host: EvalHost, single: { of: boolean }, kept?: Kept): Arg {
  if (argNodes.length < def.min || argNodes.length > def.max) {
    return ERR.value(def.min === def.max ? `${name} needs ${def.min} argument${def.min === 1 ? '' : 's'}` : `${name} needs ${def.min} to ${def.max} arguments`);
  }
  // SUM down part of one column: from a running total, so that SUM(A$1:An) in every row stays quick
  if (name === 'SUM' && host.sumColumn && argNodes.length === 1) {
    const a = refNamed(argNodes[0], host);
    if (a && !a.broken && !a.spill && a.kind !== 'cell' && (a.sheet === undefined || host.hasSheet(a.sheet))) {
      const R = refRange(a);
      if (R.c1 === R.c2) {
        const got = host.sumColumn(a.sheet, R.c1, R.r1, R.r2);
        if (got !== undefined) return tidyValue(got);
      }
    }
  }
  // INDEX over cells INDIRECT or OFFSET points at reads only the one it picks: the others are not what the formula waits for
  const made: RefToken[] | null = name === 'INDEX' && host.madeRef && argNodes[0].t === 'fn' && (argNodes[0].name === 'INDIRECT' || argNodes[0].name === 'OFFSET') ? [] : null;
  const quiet = made ? Object.create(host, { madeRef: { value: (r: RefToken) => { made.push(r); } } }) as EvalHost : host;
  let noCells = false;
  const args = argNodes.map((a, i) => {
    const got = evalNode(a, i === 0 ? quiet : host), g = given;
    if (kept) kept.refs[i] = g;
    // (ROUND(SEQUENCE(1),0): worked out for each value of an array, though there is only one)
    if (oneOfArray(got) && takesOneValue(name, i)) single.of = true;
    // (one cell INDEX gives as a row or column of one, INDEX(B1,,1), is the cell)
    if (isBlock(got) && (got.h > 1 || got.w > 1 || got.array || got.at || !oneCell(g))) return got;
    const v = scalar(got);
    // text in a single cell that is pointed at is left out of a sum, as in a range (only typed text is read as a number)
    // (and text in an array of one, as in any array)
    if (BY_REFERENCE.has(name) && !isError(v) && (g === 'array' || (isBlock(got) && got.spilled) || (oneCell(g) && !known(g)!.asValue))) return { block: [[v]], h: 1, w: 1 } as Block;
    // the range (and SUMIF's sum range) of the criteria functions, as the cell it is
    // (also when that cell holds an error: SUMIF(A1:A3,">0",B1) still adds B1:B3, an error counting only where it is added; an error
    // of the reference itself, as of a sheet that isn't there, stays one)
    // and SUBTOTAL's cell references, so hidden-row/nested-subtotal skipping and text-skipping apply to one cell too
    // (and the cell MAP and the others like it go over, for its place)
    const ref = rangeSlot(name, i) || (i >= 1 && name === 'SUBTOTAL') || GOES_OVER.has(name) ? oneCell(g) : undefined;
    if (ref) return { block: [[v]], h: 1, w: 1, at: { r: ref.a.row, c: ref.a.col }, ...(ref.sheet !== undefined ? { sheet: ref.sheet } : {}) } as Block;
    // (COUNTBLANK counts cells whatever they hold, so an error in place of a range would pass for one cell)
    if (name === 'COUNTBLANK' && isError(v) && !oneCell(g)) noCells = true;
    return v;
  });
  if (noCells) return args[0];
  if (kept) kept.args = args;
  // empty slots (as in ROUND(A1,)) are left out; a written "" is text
  const slots = new Set<number>();
  argNodes.forEach((a, i) => { if (isEmptySlot(a)) slots.add(i); });
  markEmptySlots(args, slots);
  if (made?.length) {
    // (the last is INDEX's own; any before it were read for the address)
    const whole = made.pop()!;
    for (const r of made) host.madeRef!(r);
    host.madeRef!(pickedRef(args, whole) ?? whole);
  }
  if (args.some((a, i) => isMulti(a) && takesOneValue(name, i))) {
    const places = args.flatMap((_, i) => (takesOneValue(name, i) ? [i] : []));
    return lift(places.map((i) => args[i]), (vals) => {
      const one = [...args];
      places.forEach((i, j) => { one[i] = vals[j]; });
      const r = worked(def, markEmptySlots(one, slots), host);
      return isMulti(r) ? ERR.calc('Expected a single value, not an array') : tidyValue(scalar(r));
    });
  }
  const res = worked(def, args, host);
  return isBlock(res) ? res : tidyValue(res);
}

/** MW(B2), FORMULA("CCO"), HRMS(B2,"[M+Na]+")…: the first argument is a structure cell or SMILES. */
function chemistry(name: string, argNodes: Node[], host: EvalHost, single: { of: boolean }): Arg {
  const def = PROPERTIES[name];
  if (argNodes.length < 1 || argNodes.length > 1 + def.extra) {
    return ERR.value(def.extra ? `${name} needs a structure and up to ${def.extra} more argument${def.extra === 1 ? '' : 's'}` : `${name} needs one structure: ${name}(B2)`);
  }
  return eachCompound(argNodes, host, single, (from, extra) => {
    const src = moleculeOf(name, from);
    if (typeof src === 'string' || isError(src)) return src;
    const mol = host.molecule(src);
    if (mol === null) return '';
    if (isError(mol)) return mol;
    for (const x of extra) if (isError(x)) return x;
    return propertyValue(name, mol, extra);
  });
}

/** What a chemistry function's first argument gives: a cell (its drawn structure, or the SMILES or formula in it), or a value. */
type CompoundSource = { sheet: string | undefined; row: number; col: number } | { value: Value };

/**
 * A chemistry function worked out for its compound, or, given several (A2:A9, a spilled range A2#, an array), for each
 * of them, one answer per cell; so with several values for its other arguments (HRMS(A2:A9,C2:C9)). `single` is told of an
 * array of one value.
 */
function eachCompound(argNodes: Node[], host: EvalHost, single: { of: boolean }, one: (from: CompoundSource, extra: Value[]) => Value): Arg {
  const first = argNodes[0];
  let from: CompoundSource | Block;
  if (first.t === 'ref' && first.v.kind === 'cell' && !first.v.broken && !first.v.spill) {
    if (first.v.sheet !== undefined && !host.hasSheet(first.v.sheet)) return noSheet(first.v.sheet, host);
    from = { sheet: first.v.sheet, row: first.v.a.row, col: first.v.a.col };
  } else {
    const v = evalNode(first, host);
    if (oneOfArray(v)) single.of = true;
    const cells = known(given), cell = isMulti(v) ? undefined : oneCell(cells) ?? cellOfRange(cells);
    if (isError(v)) return v;
    // (a cell INDEX, IF or a name of MAP's hands on is read as the cell it is: it may hold a drawn structure)
    from = isMulti(v) ? placed(v, cells) : cell ? { sheet: cell.sheet, row: cell.a.row, col: cell.a.col } : { value: scalar(v) };
  }
  const extra = argNodes.slice(1).map((a) => { const v = evalNode(a, host); if (oneOfArray(v)) single.of = true; return isMulti(v) ? v : scalar(v); });
  if (!('block' in from) && !extra.some(isMulti)) return one(from, extra as Value[]);
  // (cells are given by their places, as a drawn structure is read from its cell)
  const block = 'block' in from ? from : null, at = block && !block.array ? block.at : undefined;
  const places: Arg = !block ? null : at ? { ...block, block: block.block.map((row, i) => row.map((_, j) => keyOf(at.r + i, at.c + j))) } : block;
  return lift([places, ...extra], ([p, ...xs]) => tidyValue(one(
    !block ? from as CompoundSource : at && typeof p === 'number' ? { sheet: block.sheet, row: rowOf(p), col: colOf(p) } : { value: p }, xs)));
}

/** A block with the places of its cells, where a function handed on a block of cells as its values (TAKE(B1:B9,3)). */
function placed(b: Block, r: RefToken | undefined): Block {
  if (!r || r.broken || r.spill || (b.at && !b.array)) return b;
  const R = refRange(r);
  return R.r2 - R.r1 + 1 === b.h && R.c2 - R.c1 + 1 === b.w ? { ...b, array: false, at: { r: R.r1, c: R.c1 }, sheet: r.sheet } : b;
}

/** Where the engine finds the molecule a chemistry function (`name`) is given; '' for nothing there, or an error. */
function moleculeOf(name: string, from: CompoundSource): { sheet: string | undefined; row: number; col: number } | { smiles: string } | '' | CellError {
  if (!('value' in from)) return from;
  const v = from.value;
  if (isError(v)) return v;
  if (v === null || v === '') return '';
  if (typeof v !== 'string') return ERR.value(`${name} needs a structure or SMILES, not ${typeof v === 'boolean' ? 'TRUE or FALSE' : 'a number'}`);
  return { smiles: v };
}

/**
 * HAMMETT(B2,"sigma","wavy",["ortho=sp"]): a Hammett constant of the groups on a structure's
 * benzene ring, counted from its reference position (see src/sheet/hammett-fn.ts).
 */
function hammett(argNodes: Node[], host: EvalHost, single: { of: boolean }): Arg {
  const usage = 'HAMMETT needs a structure, what to give ("sigma", "sm", "sp", "sp+", "sp-", "F", "R" or "group") and the reference position, an attachment point ("wavy", "star", "bead" or a diamond\'s number): HAMMETT(B2,"sigma","wavy")';
  if (argNodes.length < 3 || argNodes.length > 4) return ERR.value(usage);
  return eachCompound(argNodes, host, single, (from, [w, r, o]) => {
    const src = moleculeOf('HAMMETT', from);
    if (typeof src === 'string' || isError(src)) return src;
    for (const x of [w, r, o]) if (isError(x)) return x;
    const what = hammettWhat(String(w ?? ''));
    if (!what) return ERR.value(`HAMMETT gives "sigma", "sm", "sp", "sp+", "sp-", "F", "R" or "group", not "${String(w ?? '')}"`);
    const ref = String(r ?? '').trim();
    if (!ref) return ERR.value(usage);
    // an empty cell gives nothing, and one that isn't a structure says why (as MW does)
    const mol = host.molecule(src);
    if (mol === null) return '';
    if (isError(mol)) return mol;
    if (!host.hammett) return ERR.na('Hammett constants need the chemistry engine');
    return hammettValue(host.hammett(src, ref), what, o !== undefined && o !== null && orthoAsPara(String(o)));
  });
}

/**
 * ISOMZ(B2,"[M+H]+",2) and ISOABUND(B2,"[M+H]+",2): a peak of the isotope pattern of an ion, and ISOION(B2,"[M+H]+"), that ion. B2
 * can hold a structure, SMILES or a formula (C10H12N2O); text can be given in place of B2.
 */
function isotope(name: string, argNodes: Node[], host: EvalHost, single: { of: boolean }): Arg {
  if (name === 'ISOION' && (argNodes.length < 1 || argNodes.length > 2)) return ERR.value('ISOION needs a structure, then the ion: ISOION(B2,"[M+H]+")');
  if (argNodes.length < 1 || argNodes.length > 3) return ERR.value(`${name} needs a structure, then the ion and the peak: ${name}(B2,"[M+H]+",2)`);
  return eachCompound(argNodes, host, single, (from, extra) => isotopeOf(name, from, extra, host));
}

/** A peak of one compound's ion. */
function isotopeOf(name: string, from: CompoundSource, extra: Value[], host: EvalHost): Value {
  const cellRef = 'value' in from ? null : from;
  const v = 'value' in from ? from.value : host.value(from.sheet, from.row, from.col);
  if (isError(v)) return v;
  if (v === null || v === '') return '';
  let src: IsotopeSource;
  // (a drawn structure's value is its SMILES, which can look like a formula, C1NO1: the structure is what counts, #373)
  const drawn = !!cellRef && !!host.hasStructure?.(cellRef.sheet, cellRef.row, cellRef.col);
  if (!drawn && typeof v === 'string' && noAtoms(v)) return ERR.value(`"${v.trim()}" has no atoms`);
  if (!drawn && typeof v === 'string' && readsAsFormula(v)) src = { formula: v };
  else {
    let mol: MolProps | CellError | null;
    if (cellRef) mol = host.molecule(cellRef);
    else if (typeof v === 'string') mol = host.molecule({ smiles: v });
    else return ERR.value(`${name} needs a structure, SMILES or formula, not ${typeof v === 'boolean' ? 'TRUE or FALSE' : 'a number'}`);
    if (mol === null) return '';
    if (isError(mol)) return mol;
    src = { mol };
  }
  const [ion = '', k = 0] = extra;
  if (isError(ion)) return ion;
  if (isError(k)) return k;
  const n = k === null || k === '' ? 0 : toNumber(k);
  if (isError(n)) return n;
  return isotopeValue(name, src, ion === null ? '' : String(ion), n);
}

/**
 * DUPLICATE(B2, B:B): the first other cell of the block holding the same molecule as B2 (the
 * same InChIKey, so the same compound however it was drawn; a racemate and its enantiomer are not
 * the same: molIdentity; nor are cisplatin and transplatin where both are drawn), or "" when there is none.
 */
function duplicate(argNodes: Node[], host: EvalHost): Value {
  const usage = 'DUPLICATE needs a structure cell and the cells to look in: DUPLICATE(B2,B:B)';
  if (argNodes.length !== 2) return ERR.value(usage);
  const b = argNodes[1], given1 = argNodes[0], sole = given1.t === 'ref' ? cellOfRange(given1.v) : undefined;
  // (a range of one cell, B2:B2, is the cell)
  const a: Node = sole ? { t: 'ref', v: sole } : given1;
  if (a.t !== 'ref' || a.v.kind !== 'cell' || a.v.broken || b.t !== 'ref' || b.v.broken) return ERR.value(usage);
  for (const r of [a.v, b.v]) if (r.sheet !== undefined && !host.hasSheet(r.sheet)) return noSheet(r.sheet, host);
  if (a.v.spill) {
    // (with nothing spilling from it, #REF! as elsewhere; a spilled block is not one structure cell)
    const sp = resolvedRange(a.v, host);
    return isError(sp) ? sp : ERR.value(usage);
  }
  const mol = host.molecule({ sheet: a.v.sheet, row: a.v.a.row, col: a.v.a.col });
  if (mol === null) return '';
  if (isError(mol)) return mol;
  if (!host.identities) return '';
  const me = identityParts(molIdentity(mol));
  const range = resolvedRange(b.v, host);
  if (isError(range)) return range;
  const ids = host.identities(b.v.sheet, range);
  // the formula's own sheet named or not (DUPLICATE(B2,Sheet1!B:B) on Sheet1) is the same sheet
  const sameSheet = host.sameSheet ? host.sameSheet(a.v.sheet, b.v.sheet) : (a.v.sheet ?? '').toLowerCase() === (b.v.sheet ?? '').toLowerCase();
  const index = identityIndex(ids);
  // (the first of the cells that aren't surely another isomer: SMILES text, or a drawing that doesn't show it, is any of them)
  let first: [number, number] | null = null;
  for (const { isomer, at } of index.first.get(me.id) ?? []) {
    if (differentIsomers(me.isomer, isomer)) continue;
    const other = at.find(([i, j]) => !(sameSheet && range.r1 + i === a.v.a.row && range.c1 + j === a.v.a.col));
    if (other && (!first || other[0] < first[0] || (other[0] === first[0] && other[1] < first[1]))) first = other;
  }
  if (first) return (b.v.sheet !== undefined && !sameSheet ? `${b.v.sheet}!` : '') + cellName(range.r1 + first[0], range.c1 + first[1]);
  return index.busy ? ERR.busy() : '';
}

/** Where each molecule of an identities block first appears (its first two cells, for each isomer told apart), worked out once per block. */
interface IdentityIndex { first: Map<string, { isomer: string; at: [number, number][] }[]>; busy: boolean }
const identityIndexes = new WeakMap<object, IdentityIndex>();
function identityIndex(ids: (string | CellError | null)[][]): IdentityIndex {
  let got = identityIndexes.get(ids);
  if (got) return got;
  const first: IdentityIndex['first'] = new Map(), at = new Map<string, [number, number][]>();
  let busy = false;
  for (let i = 0; i < ids.length; i++) {
    for (let j = 0; j < ids[i].length; j++) {
      const id = ids[i][j];
      if (typeof id === 'string') {
        const cells = at.get(id);
        if (cells) { if (cells.length < 2) cells.push([i, j]); continue; }
        const one: [number, number][] = [[i, j]], parts = identityParts(id), same = first.get(parts.id);
        at.set(id, one);
        if (same) same.push({ isomer: parts.isomer, at: one }); else first.set(parts.id, [{ isomer: parts.isomer, at: one }]);
      } else if (isError(id) && id.code === '#BUSY!') busy = true;
    }
  }
  got = { first, busy };
  identityIndexes.set(ids, got);
  return got;
}
