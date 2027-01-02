// Solver on a sheet: the model's cells read from its references, its limits worked out by
// trying values in the variable cells (Workbook.whatIf), the answer written back, and Excel's
// Answer Report.

import type { Sheet, Workbook } from './workbook';
import { Range, keyOf, rowOf, colOf, cellName, colName, quoteSheet, splitAreas } from './refs';
import { nameTarget } from './names';
import { formatValue } from './numfmt';
import { ERR, isError, type Value } from './values';
import { isBlock, rowSize, type Arg } from './args';
import { Problem, SolveResult, SolverModel, SolverRel, solve, STATUS_TEXT, GRG_FOUND, GRG_MET } from './solver';

/** The blocks a reference list names, on the sheet ("=$B$1:$B$3,$D$2"). */
export function refBlocks(text: string, s: Sheet): Range[] | string {
  const parts = splitAreas(text.replace(/^=/, '')).map((t) => t.trim()).filter(Boolean);
  if (!parts.length) return 'Give the cells.';
  const out: Range[] = [];
  for (const p of parts) {
    const t = nameTarget(p);
    if (!t) return `"${p}" isn't a cell or block of cells.`;
    if (t.sheet && t.sheet.toLowerCase() !== s.name.toLowerCase()) return 'Solver works on the cells of one sheet: the variable cells and constraints must be on the sheet the objective is on.';
    out.push(t.range);
  }
  return out;
}

const cellsOf = (blocks: Range[]): number[] => {
  const keys: number[] = [];
  for (const R of blocks) for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) keys.push(keyOf(r, c));
  return keys;
};

/** The most cells one side of a constraint may cover. */
const MAX_SIDE_CELLS = 10000;

/** The cells of the blocks (one per cell, as written), or null when there are more than `max` (counted from the sizes of the blocks, so none are listed). */
const cellsCapped = (blocks: Range[], max: number): number[] | null =>
  blocks.reduce((n, R) => n + (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1), 0) > max ? null : cellsOf(blocks);

/** The distinct cells of the blocks, or null as soon as there are more than `max` (a huge block is never walked whole). */
const cellsUpTo = (blocks: Range[], max: number): number[] | null => {
  const keys = new Set<number>();
  for (const R of blocks) for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) {
    keys.add(keyOf(r, c));
    if (keys.size > max) return null;
  }
  return [...keys];
};

/** A plain number written as a limit (=10, 0.5), else null. */
const constantOf = (t: string | undefined): number | null => {
  if (t === undefined) return null;
  const x = t.trim().replace(/^=/, '');
  return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(x) ? Number(x) : null;
};

/** One constraint, cell by cell: its left cell and how to read its right side. */
interface Row {
  lhs: number;
  rel: '<=' | '=' | '>=';
  /**
   * A constant, a cell, or a formula worked out at the left cell. A formula that gives a block (cells
   * of another sheet, a name for a block, B1:B3*2) is worked out once, at the constraint's first
   * cell (`home`), and each left cell held to its own value of the block, the `i`th.
   */
  rhs: { k: 'num'; v: number } | { k: 'cell'; key: number } | { k: 'formula'; f: string } | { k: 'block'; f: string; home: number; i: number };
  /** For the report: the constraint as written. */
  text: string;
}

export interface Built {
  problem: Problem;
  vars: number[];
  objective: number;
  rows: Row[];
  /** Which of the constraints became bounds on the variables (they are reported too). */
  bounds: Row[];
  sign: number;
}

/** A constraint's right side as it is now (`blocks`: those worked out already, so a block is worked out once for all its cells). */
function rightSide(wb: Workbook, s: Sheet, r: Row, blocks: Map<string, Arg>): Value | undefined {
  const at = (key: number, f: string) => wb.formulaArg(s, f, rowOf(key), colOf(key));
  switch (r.rhs.k) {
    case 'num': return r.rhs.v;
    case 'cell': return s.values.get(r.rhs.key);
    case 'formula': {
      const a = at(r.lhs, r.rhs.f);
      return isBlock(a) ? a.block[0]?.[0] ?? null : a;
    }
    case 'block': {
      const id = `${r.rhs.home}:${r.rhs.f}`;
      let a = blocks.get(id);
      if (a === undefined) { a = at(r.rhs.home, r.rhs.f); blocks.set(id, a); }
      if (!isBlock(a)) return a;
      const { h, w } = rowSize(a);
      // (a block that came out smaller this time has no limit for this cell)
      return r.rhs.i < h * w ? a.block[Math.floor(r.rhs.i / w)]?.[r.rhs.i % w] ?? null : ERR.na();
    }
  }
}

/** Turn a model on a sheet into numbers for the engines (or say what's wrong with it). */
export function buildProblem(wb: Workbook, s: Sheet, m: SolverModel): Built | string {
  const obj = refBlocks(m.objective, s);
  if (typeof obj === 'string') return `Objective: ${obj}`;
  if (obj.length !== 1 || obj[0].r1 !== obj[0].r2 || obj[0].c1 !== obj[0].c2) return 'The objective must be one cell.';
  const objective = keyOf(obj[0].r1, obj[0].c1);
  if (!s.formulas.has(objective)) return 'The objective cell must hold a formula (one that depends on the variable cells).';
  const vb = refBlocks(m.vars, s);
  if (typeof vb === 'string') return `Variable cells: ${vb}`;
  const vars = cellsUpTo(vb, 200);
  if (!vars) return 'Solver takes at most 200 variable cells.';
  for (const k of vars) {
    if (s.formulas.has(k)) return `Variable cell ${cellName(rowOf(k), colOf(k))} holds a formula: variable cells must hold numbers (or be empty).`;
    if (s.spillOwner.has(k)) return `Variable cell ${cellName(rowOf(k), colOf(k))} is part of a spilled array: variable cells must hold numbers (or be empty).`;
    if (s.dataTableAt(rowOf(k), colOf(k))) return `Variable cell ${cellName(rowOf(k), colOf(k))} is a result of a data table: variable cells must hold numbers (or be empty).`;
    if (s.cells.get(k)?.structure) return `Variable cell ${cellName(rowOf(k), colOf(k))} holds a structure: variable cells must hold numbers (or be empty).`;
    if (s.cells.get(k)?.compound) return `Variable cell ${cellName(rowOf(k), colOf(k))} holds a compound: variable cells must hold numbers (or be empty).`;
    const v = s.values.get(k);
    if (v !== undefined && v !== null && typeof v !== 'number') return `Variable cell ${cellName(rowOf(k), colOf(k))} ${typeof v === 'string' ? 'holds text' : "holds a value that isn't a number"}: variable cells must hold numbers (or be empty).`;
  }
  const n = vars.length;
  const varIndex = new Map(vars.map((k, i) => [k, i]));
  const lower = new Array<number>(n).fill(-Infinity), upper = new Array<number>(n).fill(Infinity);
  const integer = new Array<boolean>(n).fill(false);
  const allDifferent: number[][] = [];
  const rows: Row[] = [];
  const bounds: Row[] = [];
  for (const c of m.constraints) {
    const lb = refBlocks(c.lhs, s);
    if (typeof lb === 'string') return `Constraint ${c.lhs}: ${lb}`;
    const lk = cellsCapped(lb, MAX_SIDE_CELLS);
    if (!lk) return `Constraint ${c.lhs}: a constraint can cover at most ${MAX_SIDE_CELLS.toLocaleString('en-US')} cells.`;
    if (c.rel === 'int' || c.rel === 'bin' || c.rel === 'dif') {
      // (each cell once: areas that overlap name some twice, and an all-different group of k cells holds 1 to k)
      const idx = [...new Set(lk)].map((k) => varIndex.get(k));
      if (idx.some((i) => i === undefined)) return `${c.lhs}: whole-number, binary and all-different constraints can only be on variable cells.`;
      for (const i of idx as number[]) {
        integer[i] = true;
        if (c.rel === 'bin') { lower[i] = Math.max(lower[i], 0); upper[i] = Math.min(upper[i], 1); }
        if (c.rel === 'dif') { lower[i] = Math.max(lower[i], 1); upper[i] = Math.min(upper[i], idx.length); }
      }
      if (c.rel === 'dif') allDifferent.push(idx as number[]);
      continue;
    }
    const rel = c.rel as '<=' | '=' | '>=';
    const num = constantOf(c.rhs);
    let rhsCells: number[] | null = null;
    // the right side as a formula, and whether it gives a block with a value for each cell
    const f = `=${(c.rhs ?? '').trim().replace(/^=/, '')}`;
    let block = false;
    if (num === null) {
      const rb = refBlocks(c.rhs ?? '', s);
      if (typeof rb !== 'string') {
        const rk = cellsCapped(rb, MAX_SIDE_CELLS);
        if (!rk) return `Constraint ${c.lhs} ${c.rel} ${c.rhs}: a constraint can cover at most ${MAX_SIDE_CELLS.toLocaleString('en-US')} cells.`;
        if (rk.length === lk.length) rhsCells = rk;
        else if (rk.length === 1) rhsCells = lk.map(() => rk[0]);
        else return `Constraint ${c.lhs} ${c.rel} ${c.rhs}: the two sides must be the same size (or the right one cell).`;
      } else if (!c.rhs?.trim()) return `Constraint ${c.lhs}: give its limit.`;
      else {
        const a = wb.formulaArg(s, f, rowOf(lk[0]), colOf(lk[0]));
        const { h, w } = rowSize(a);
        block = h * w > 1;
        if (block && h * w !== lk.length) return `Constraint ${c.lhs} ${c.rel} ${c.rhs}: the two sides must be the same size (or the right one cell).`;
      }
    }
    const text = `${c.lhs.replace(/^=/, '')} ${c.rel} ${(c.rhs ?? '').replace(/^=/, '')}`;
    lk.forEach((k, i) => {
      const row: Row = { lhs: k, rel, text, rhs: num !== null ? { k: 'num', v: num } : rhsCells ? { k: 'cell', key: rhsCells[i] } : block ? { k: 'block', f, home: lk[0], i } : { k: 'formula', f } };
      // a variable held to a number is a bound on it
      const vi = varIndex.get(k);
      if (vi !== undefined && num !== null) {
        if (rel !== '<=') lower[vi] = Math.max(lower[vi], num);
        if (rel !== '>=') upper[vi] = Math.min(upper[vi], num);
        bounds.push(row);
      } else rows.push(row);
    });
  }
  if (m.nonNegative) for (let i = 0; i < n; i++) if (lower[i] === -Infinity) lower[i] = 0;
  const sign = m.goal === 'max' ? -1 : 1;
  const limits = rows.map((r) => ({ rel: r.rel }));
  const valueLimit = m.goal === 'value';
  if (valueLimit) limits.push({ rel: '=' });
  const inputsFor = (x: number[]) => vars.map((key, i) => ({ s, key, value: x[i] as Value }));
  const num = (v: Value | undefined): number => (typeof v === 'number' ? v : v === null || v === undefined ? 0 : typeof v === 'boolean' ? (v ? 1 : 0) : NaN);
  const evaluate = (x: number[]) => wb.whatIf(inputsFor(x), () => {
    const fv = num(s.values.get(objective));
    const blocks = new Map<string, Arg>();
    const g = rows.map((r) => num(s.values.get(r.lhs)) - num(rightSide(wb, s, r, blocks)));
    if (valueLimit) g.push(fv - (m.value ?? 0));
    return { f: valueLimit ? (Number.isFinite(fv) ? 0 : NaN) : sign * fv, g };
  });
  const x0 = vars.map((k) => {
    const v = s.values.get(k);
    return typeof v === 'number' ? v : 0;
  }).map((v, i) => Math.min(upper[i], Math.max(lower[i], v)));
  const now = Date.now();
  const maxTime = m.maxTime && m.maxTime < 1e6 ? m.maxTime : 30;
  const problem: Problem = {
    n, x0, lower, upper, integer: m.ignoreInt ? integer.map(() => false) : integer, allDifferent: m.ignoreInt ? [] : allDifferent, limits, evaluate,
    precision: m.precision ?? 1e-6, intTolerance: m.intTolerance ?? 0.01, convergence: m.convergence ?? 1e-4,
    deadline: now + maxTime * 1000, maxEvaluations: m.maxIterations && m.maxIterations < 1e7 ? Math.max(1000, m.maxIterations * 50) : 200000,
    population: m.population ?? 100, seed: m.seed ?? 0,
  };
  return { problem, vars, objective, rows, bounds, sign };
}

export interface SolverRun {
  built: Built;
  result: SolveResult;
  /** The values the variable cells and objective had before. */
  before: { x: number[]; objective: Value };
  message: string;
  /** Whether the answer is worth keeping (Excel offers Keep Solver Solution either way). */
  ok: boolean;
  /** How long the solve took, in milliseconds (the Answer Report's Solution Time). */
  ms?: number;
}

/** Solve a model on a sheet. Nothing on the sheet changes: the caller writes the answer in (see keepAnswer). */
export function runSolver(wb: Workbook, s: Sheet, m: SolverModel): SolverRun | string {
  const built = buildProblem(wb, s, m);
  if (typeof built === 'string') return built;
  const before = { x: built.vars.map((k) => { const v = s.values.get(k); return typeof v === 'number' ? v : 0; }), objective: s.values.get(built.objective) ?? null };
  const started = Date.now();
  const result = solve(built.problem, m.engine);
  const ms = Date.now() - started;
  // (stopped by a limit, the best values so far may still break a constraint: no answer to keep)
  const broken = result.status === 'limit' && Number.isFinite(result.f) && !!result.broken;
  const ok = result.status === 'optimal' || result.status === 'converged' || (result.status === 'limit' && Number.isFinite(result.f) && !broken);
  const found = m.engine === 'grg' && (result.status === 'optimal' || result.status === 'converged');
  const message = result.message ?? (found ? (m.goal === 'value' ? GRG_MET : GRG_FOUND) : STATUS_TEXT[result.status]);
  return { built, result, before, ok, message: broken ? `${message} These values don't meet every constraint.` : message, ms };
}

/** Write the answer into the variable cells (inside an edit). */
export function keepAnswer(s: Sheet, run: SolverRun): void {
  run.built.vars.forEach((k, i) => {
    const v = run.result.x[i];
    const c = s.cells.get(k);
    s.setCell(rowOf(k), colOf(k), { ...c, input: String(+v.toPrecision(15)) });
  });
}

/** A block limit's own cell, for the report (Limits!$B$2 of Limits!$B$1:$B$3); a name or a calculation as it is written. */
function blockCell(f: string, i: number): string {
  const t = nameTarget(f);
  if (!t) return f.replace(/^=/, '');
  const w = t.range.c2 - t.range.c1 + 1;
  return `${t.sheet !== null ? `${quoteSheet(t.sheet)}!` : ''}$${colName(t.range.c1 + (i % w))}$${t.range.r1 + Math.floor(i / w) + 1}`;
}

/**
 * Excel's Answer Report, as rows of cells: the objective's original and final values, each
 * variable's, and each constraint with its value, formula, status (Binding or Not Binding) and
 * slack. Read after the answer is kept, so the final values are the sheet's.
 */
export function answerReport(s: Sheet, m: SolverModel, run: SolverRun, when: Date): (Value)[][] {
  const out: Value[][] = [];
  const name = (k: number) => {
    // the label to the left of the cell, as Excel names cells in its reports
    const r = rowOf(k), c = colOf(k);
    for (let cc = c - 1; cc >= 0; cc--) { const v = s.values.get(keyOf(r, cc)); if (typeof v === 'string' && v) return v; }
    for (let rr = r - 1; rr >= 0; rr--) { const v = s.values.get(keyOf(rr, c)); if (typeof v === 'string' && v) return v; }
    return '';
  };
  const addr = (k: number) => `$${colName(colOf(k))}$${rowOf(k) + 1}`;
  const show = (v: Value | undefined) => (v === undefined ? null : v);
  out.push(['Answer Report']);
  out.push([`Worksheet: [${s.name}]`]);
  out.push([`Report Created: ${when.toLocaleString()}`]);
  out.push([`Result: ${run.message}`]);
  out.push([`Solver Engine: ${m.engine === 'simplex' ? 'Simplex LP' : m.engine === 'evolutionary' ? 'Evolutionary' : 'GRG Nonlinear'}`]);
  out.push([`Solution Time: ${((run.ms ?? 0) / 1000).toFixed(3)} Seconds. Evaluations: ${run.result.evaluations}`]);
  out.push([]);
  out.push([`Objective Cell (${m.goal === 'max' ? 'Max' : m.goal === 'min' ? 'Min' : `Value Of ${m.value ?? 0}`})`]);
  out.push([null, 'Cell', 'Name', 'Original Value', 'Final Value']);
  out.push([null, addr(run.built.objective), name(run.built.objective), show(run.before.objective), show(s.values.get(run.built.objective))]);
  out.push([]);
  out.push(['Variable Cells']);
  out.push([null, 'Cell', 'Name', 'Original Value', 'Final Value', 'Integer']);
  run.built.vars.forEach((k, i) => out.push([null, addr(k), name(k), run.before.x[i], show(s.values.get(k)), run.built.problem.integer[i] ? 'Integer' : 'Contin']));
  out.push([]);
  out.push(['Constraints']);
  out.push([null, 'Cell', 'Name', 'Cell Value', 'Formula', 'Status', 'Slack']);
  const blocks = new Map<string, Arg>();
  for (const r of [...run.built.rows, ...run.built.bounds]) {
    const left = s.values.get(r.lhs);
    // a formula on the right is worked out for the report, as the solve worked it out
    const right = rightSide(s.wb, s, r, blocks);
    const slack = typeof left === 'number' && typeof right === 'number' ? Math.abs(left - right) : null;
    const binding = slack !== null && slack <= Math.max(1e-6, (run.built.problem.precision) * Math.max(1, Math.abs(typeof right === 'number' ? right : 0)));
    const formula = `${addr(r.lhs)}${r.rel}${r.rhs.k === 'num' ? r.rhs.v : r.rhs.k === 'cell' ? addr(r.rhs.key) : r.rhs.k === 'block' ? blockCell(r.rhs.f, r.rhs.i) : r.rhs.f.replace(/^=/, '')}`;
    out.push([null, addr(r.lhs), name(r.lhs), show(left), formula, binding ? 'Binding' : 'Not Binding', slack]);
  }
  for (const c of m.constraints) if (c.rel === 'int' || c.rel === 'bin' || c.rel === 'dif') out.push([null, `${c.lhs.replace(/^=/, '')}=${c.rel === 'int' ? 'Integer' : c.rel === 'bin' ? 'Binary' : 'AllDifferent'}`]);
  return out;
}

/** How a value reads in a message (the objective's final value). */
export const valueText = (v: Value | undefined): string => (v === undefined || v === null ? '' : isError(v) ? v.code : formatValue(v).text);

/** The relation's text in the window's list ("<=", "int"…). */
export const REL_TEXT: Record<SolverRel, string> = { '<=': '<=', '=': '=', '>=': '>=', int: 'int', bin: 'bin', dif: 'dif' };

/** A model's constraints as the Solver window lists them ("$B$4 <= 10"). */
export const constraintText = (c: SolverModel['constraints'][number]): string =>
  `${c.lhs.replace(/^=/, '')} ${REL_TEXT[c.rel]} ${c.rel === 'int' ? 'integer' : c.rel === 'bin' ? 'binary' : c.rel === 'dif' ? 'AllDifferent' : (c.rhs ?? '').replace(/^=/, '')}`;
