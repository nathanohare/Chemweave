// Solver, as Excel's Data tab has it: change some cells (the variables) to make one cell (the
// objective) as large or as small as it can be, or equal to a value, while other cells keep to
// limits (constraints: ≤, =, ≥, whole numbers, 0 or 1, all different). Three engines, as Excel
// has: Simplex LP for linear models (exact, with branch and bound for whole numbers), GRG
// Nonlinear for smooth models (here an augmented Lagrangian over a bounded quasi-Newton search),
// and Evolutionary (differential evolution) for anything else.
//
// The model is kept as Excel keeps it, in hidden names on the sheet (solver_opt, solver_adj,
// solver_lhs1…), so a model set up in either program opens in the other.

import { limitSizes, settle, slopesAt, type At } from './solver-settle';
import type { DefinedName } from './names';
import type { Sheet } from './workbook';
import { quoteSheet, splitAreas } from './refs';

export type SolverRel = '<=' | '=' | '>=' | 'int' | 'bin' | 'dif';
export type SolverEngine = 'grg' | 'simplex' | 'evolutionary';

export interface SolverConstraint {
  /** The cells held to the limit ("=$B$4" or "=$B$4:$B$6"). */
  lhs: string;
  rel: SolverRel;
  /** The limit: a number, a cell or block the same size, or a formula ("=10", "=$C$4:$C$6"); unset for int, bin and dif. */
  rhs?: string;
}

export interface SolverModel {
  objective: string;
  goal: 'max' | 'min' | 'value';
  value?: number;
  /** The variable cells ("=$B$1:$B$3", or several blocks with commas). */
  vars: string;
  constraints: SolverConstraint[];
  /** Make Unconstrained Variables Non-Negative (on in Excel's window). */
  nonNegative: boolean;
  engine: SolverEngine;
  /** Constraint Precision (0.000001). */
  precision?: number;
  /** Integer Optimality, as a fraction (Excel's 1% is 0.01). */
  intTolerance?: number;
  /** Convergence for GRG and Evolutionary (0.0001). */
  convergence?: number;
  /** Limits: seconds and iterations (or subproblems). */
  maxTime?: number;
  maxIterations?: number;
  /** Evolutionary population size and random seed (0: a new one each time). */
  population?: number;
  seed?: number;
  /** Ignore Integer Constraints (solve the relaxed model). */
  ignoreInt?: boolean;
}

export const defaultModel = (): SolverModel => ({ objective: '', goal: 'max', vars: '', constraints: [], nonNegative: true, engine: 'grg' });

// ---------------------------------------------------------------- kept as Excel keeps it

const REL_CODE: Record<SolverRel, number> = { '<=': 1, '=': 2, '>=': 3, int: 4, bin: 5, dif: 6 };
const CODE_REL: Record<number, SolverRel> = { 1: '<=', 2: '=', 3: '>=', 4: 'int', 5: 'bin', 6: 'dif' };
const ENGINE_CODE: Record<SolverEngine, number> = { grg: 1, simplex: 2, evolutionary: 3 };

/** The hidden names Excel's Solver keeps its model in, for one sheet. */
/** One area of cells ($B$1 or $B$1:$C$4), with no sheet named. */
const AREA = /^\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?$/;

/** References with their sheet's name, as Excel's Solver writes them (Model!$B$1); anything else as it is. */
function withSheet(formula: string, sheet: string): string {
  const body = formula.replace(/^=/, '');
  const areas = body.split(',');
  if (!areas.every((a) => AREA.test(a.trim()))) return formula;
  return '=' + areas.map((a) => `${quoteSheet(sheet)}!${a.trim()}`).join(',');
}

/** References on the model's own sheet without its name (as the Solver window shows them). */
function ownSheet(formula: string, sheet: string): string {
  const prefix = `${quoteSheet(sheet)}!`.toLowerCase();
  const body = formula.replace(/^=/, '');
  const areas = splitAreas(body);
  if (!areas.every((a) => a.trim().toLowerCase().startsWith(prefix) && AREA.test(a.trim().slice(prefix.length)))) return formula;
  return '=' + areas.map((a) => a.trim().slice(prefix.length)).join(',');
}

export function modelNames(m: SolverModel, sheet: Sheet): DefinedName[] {
  const name = (n: string, formula: string): DefinedName => {
    const f = formula.startsWith('=') ? formula : `=${formula}`;
    return { name: n, formula: /^solver_(adj|opt|lhs\d+|rhs\d+)$/.test(n) ? withSheet(f, sheet.name) : f, sheet, hidden: true };
  };
  const num = (x: number) => String(x);
  // an objective or variable cells left empty write no name ('=' alone is no formula); reading
  // the model back takes a missing one as empty
  const blank = (t: string) => !t.replace(/^=/, '').trim();
  const out: DefinedName[] = [
    ...(blank(m.vars) ? [] : [name('solver_adj', m.vars)]),
    name('solver_cvg', num(m.convergence ?? 0.0001)),
    name('solver_drv', '1'),
    name('solver_eng', num(ENGINE_CODE[m.engine])),
    name('solver_est', '1'),
    name('solver_itr', num(m.maxIterations ?? 2147483647)),
    name('solver_lin', m.engine === 'simplex' ? '1' : '2'),
    name('solver_mip', '2147483647'),
    name('solver_mni', '30'),
    name('solver_mrt', '0.075'),
    name('solver_msl', '2'),
    name('solver_neg', m.nonNegative ? '1' : '2'),
    name('solver_nod', '2147483647'),
    name('solver_num', num(m.constraints.length)),
    name('solver_nwt', '1'),
    ...(blank(m.objective) ? [] : [name('solver_opt', m.objective)]),
    name('solver_pre', num(m.precision ?? 0.000001)),
    name('solver_rbv', '1'),
    name('solver_rlx', m.ignoreInt ? '1' : '2'),
    name('solver_rsd', num(m.seed ?? 0)),
    name('solver_scl', '1'),
    name('solver_sho', '2'),
    name('solver_ssz', num(m.population ?? 100)),
    name('solver_tim', num(m.maxTime ?? 2147483647)),
    name('solver_tol', num(m.intTolerance ?? 0.01)),
    name('solver_typ', num(m.goal === 'max' ? 1 : m.goal === 'min' ? 2 : 3)),
    name('solver_val', num(m.value ?? 0)),
    name('solver_ver', '3'),
  ];
  m.constraints.forEach((c, i) => {
    out.push(name(`solver_lhs${i + 1}`, c.lhs));
    out.push(name(`solver_rel${i + 1}`, num(REL_CODE[c.rel])));
    // whole-number, binary and all-different constraints name their kind as Excel writes it
    out.push(name(`solver_rhs${i + 1}`, c.rel === 'int' ? '"integer"' : c.rel === 'bin' ? '"binary"' : c.rel === 'dif' ? '"AllDifferent"' : c.rhs ?? '0'));
  });
  return out;
}

/** Is a name one of Solver's own? */
export const isSolverName = (n: string): boolean => /^solver_/i.test(n);

/** The model kept in a sheet's hidden names (null when there is none). */
export function modelFromNames(names: readonly DefinedName[], sheet: Sheet): SolverModel | null {
  const own = new Map<string, string>();
  for (const x of names) if (x.sheet === sheet && isSolverName(x.name) && !own.has(x.name.toLowerCase())) own.set(x.name.toLowerCase(), x.formula);
  const get = (n: string) => {
    const f = own.get(n);
    return f === undefined ? f : ownSheet(f, sheet.name);
  };
  const numOf = (n: string, dflt: number) => {
    const f = get(n);
    const v = f === undefined ? NaN : Number(f.replace(/^=/, ''));
    return Number.isFinite(v) ? v : dflt;
  };
  const opt = get('solver_opt'), adj = get('solver_adj');
  if (opt === undefined && adj === undefined) return null;
  const typ = numOf('solver_typ', 1);
  const eng = numOf('solver_eng', numOf('solver_lin', 2) === 1 ? 2 : 1);
  const constraints: SolverConstraint[] = [];
  // (those there are names for, as some numbers can be missing: the count is the file's own, and may say anything)
  const count = numOf('solver_num', 0);
  const numbers = [...own.keys()].flatMap((n) => { const m = /^solver_lhs([1-9]\d{0,8})$/.exec(n); return m && Number(m[1]) <= count ? [Number(m[1])] : []; }).sort((a, b) => a - b);
  for (const i of numbers) {
    const lhs = get(`solver_lhs${i}`);
    const rel = CODE_REL[numOf(`solver_rel${i}`, 1)];
    if (!lhs || !rel) continue;
    const rhs = get(`solver_rhs${i}`);
    constraints.push(rel === 'int' || rel === 'bin' || rel === 'dif' ? { lhs, rel } : { lhs, rel, rhs: rhs ?? '=0' });
  }
  return {
    objective: opt ?? '', goal: typ === 2 ? 'min' : typ === 3 ? 'value' : 'max', value: numOf('solver_val', 0), vars: adj ?? '',
    constraints, nonNegative: numOf('solver_neg', 1) === 1, engine: eng === 2 ? 'simplex' : eng === 3 ? 'evolutionary' : 'grg',
    precision: numOf('solver_pre', 0.000001), intTolerance: numOf('solver_tol', 0.01), convergence: numOf('solver_cvg', 0.0001),
    maxTime: numOf('solver_tim', 2147483647), maxIterations: numOf('solver_itr', 2147483647), population: numOf('solver_ssz', 100),
    seed: numOf('solver_rsd', 0), ignoreInt: numOf('solver_rlx', 2) === 1,
  };
}

// ---------------------------------------------------------------- the problem, as numbers

/** One limit on the model, as numbers: g(x) rel 0, where g is the left side less the right. */
export interface Limit {
  rel: '<=' | '=' | '>=';
}

/** What the engines solve: minimise f(x) subject to limits g_i(x) (≤ 0, = 0 or ≥ 0) and bounds. */
export interface Problem {
  n: number;
  x0: number[];
  lower: number[];
  upper: number[];
  integer: boolean[];
  /** Groups of variables that must all differ (and be 1…k). */
  allDifferent: number[][];
  limits: Limit[];
  /** The objective (to minimise) and each limit's g (left less right), at x; NaN for an error. */
  evaluate(x: number[]): { f: number; g: number[] };
  precision: number;
  intTolerance: number;
  convergence: number;
  /** Stops after this many milliseconds, or evaluations. */
  deadline: number;
  maxEvaluations: number;
  population: number;
  seed: number;
}

export type SolveStatus =
  | 'optimal' // found a solution: all constraints and optimality conditions satisfied
  | 'converged' // converged to the current solution (GRG / Evolutionary)
  | 'infeasible' // could not find a feasible solution
  | 'unbounded' // the objective does not converge
  | 'notLinear' // the linearity conditions for Simplex LP are not satisfied
  | 'limit' // stopped at the time or iteration limit
  | 'error'; // an error value in the objective or a constraint

export interface SolveResult {
  status: SolveStatus;
  x: number[];
  f: number;
  g: number[];
  evaluations: number;
  message?: string;
  /** Stopped at a limit with values that still break a constraint. */
  broken?: true;
}

/** Excel's words for each outcome, as the Solver Results window shows them. */
export const STATUS_TEXT: Record<SolveStatus, string> = {
  optimal: 'Solver found a solution. All Constraints and optimality conditions are satisfied.',
  converged: 'Solver has converged to the current solution. All Constraints are satisfied.',
  infeasible: 'Solver could not find a feasible solution.',
  unbounded: 'The Objective Cell values do not converge.',
  notLinear: 'The linearity conditions required by this LP Solver are not satisfied.',
  limit: 'Solver stopped at the limit you set (time or iterations), with the best solution it had found.',
  error: 'Solver encountered an error value in the Objective Cell or a Constraint cell.',
};

/** What is said instead of `optimal` and `converged` for a smooth model: a search from one start can't show that no other answer is better. */
export const GRG_FOUND = 'Solver found a solution that meets all constraints. It is the best one found from these starting values. Other starting values may give a better one.';
export const GRG_MET = 'Solver found a solution. The objective has the value you set, and all constraints are met.';

/** How far x breaks the limits and bounds (0 when it keeps them all). */
export function violation(p: Problem, x: number[], g: number[]): number {
  let v = 0;
  p.limits.forEach((l, i) => {
    const gi = g[i];
    if (!Number.isFinite(gi)) { v = Infinity; return; }
    if (l.rel === '<=') v = Math.max(v, gi);
    else if (l.rel === '>=') v = Math.max(v, -gi);
    else v = Math.max(v, Math.abs(gi));
  });
  for (let j = 0; j < p.n; j++) {
    if (!Number.isFinite(x[j])) return Infinity;
    v = Math.max(v, p.lower[j] - x[j], x[j] - p.upper[j]);
  }
  // an all-different group holds 1 to k, each once (Excel's AllDifferent): each value a whole
  // number from 1 to k (how far it is from one counts), and none twice (counts 1)
  for (const grp of p.allDifferent) {
    const cells = distinctCells(grp);
    const k = cells.length;
    const stamp = nextStamp(k);
    for (const j of cells) {
      const xv = x[j], r = Math.round(xv);
      v = Math.max(v, 1 - xv, xv - k, Math.abs(xv - r));
      if (r < 1 || r > k) continue;
      if (seenAt[r] === stamp) v = Math.max(v, 1);
      else seenAt[r] = stamp;
    }
  }
  return Math.max(0, v);
}

/** An all-different group's cells, each once (a cell named twice, or two areas that overlap), worked out once per group. */
const distinctOf = new WeakMap<number[], number[]>();
function distinctCells(grp: number[]): number[] {
  let d = distinctOf.get(grp);
  if (!d) { d = [...new Set(grp)]; distinctOf.set(grp, d); }
  return d;
}

/** The values 1 to k seen in the group being checked (violation): marked with the check's stamp, so nothing is cleared or made each time. */
let seenAt = new Int32Array(16);
let stampNow = 0;
function nextStamp(k: number): number {
  if (seenAt.length <= k) seenAt = new Int32Array(Math.max(k + 1, seenAt.length * 2));
  if (++stampNow >= 0x7fffffff) { seenAt.fill(0); stampNow = 1; }
  return stampNow;
}

class Counter {
  evaluations = 0;
  start = Date.now();
  /** Whether the model is a straight one, once that has been asked. */
  straight: boolean | null = null;
  /** Shown each point tried and what it gives, while a search wants to know. */
  watch: ((x: number[], at: At) => void) | null = null;
  constructor(readonly p: Problem) {}
  eval(x: number[]) {
    this.evaluations++;
    const at = this.p.evaluate(x);
    this.watch?.(x, at);
    return at;
  }
  get out(): boolean { return this.evaluations >= this.p.maxEvaluations || Date.now() > this.p.deadline; }
}

export function solve(p: Problem, engine: SolverEngine): SolveResult {
  const ctr = new Counter(p);
  if (p.allDifferent.length && engine !== 'evolutionary') {
    return { status: 'error', x: p.x0, f: NaN, g: [], evaluations: 0, message: 'An all-different (dif) constraint needs the Evolutionary engine.' };
  }
  const first = ctr.eval(p.x0);
  if (!Number.isFinite(first.f)) return { status: 'error', x: p.x0, f: first.f, g: first.g, evaluations: 1 };
  if (engine === 'simplex') return simplexEngine(p, ctr, first);
  if (engine === 'evolutionary') return evolutionary(p, ctr);
  const anyInt = p.integer.some(Boolean);
  return anyInt ? branchAndBound(p, ctr, (lo, hi, start) => grg({ ...p, lower: lo, upper: hi, x0: start }, ctr), true) : grg(p, ctr);
}

// ---------------------------------------------------------------- Simplex LP

function simplexEngine(p: Problem, ctr: Counter, base: { f: number; g: number[] }): SolveResult {
  const n = p.n, m = p.limits.length;
  // a limit that is an error at the start has no slope to read (and NaN passes every comparison below)
  if (!base.g.every(Number.isFinite)) return { status: 'error', x: p.x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
  // the slopes, by a unit step in each variable from the start
  const x0 = p.x0;
  const c: number[] = [], A: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) {
    const x = [...x0];
    x[j] += 1;
    const e = ctr.eval(x);
    if (!Number.isFinite(e.f) || e.g.some((v) => !Number.isFinite(v))) return { status: 'error', x: x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
    c.push(e.f - base.f);
    for (let i = 0; i < m; i++) A[i][j] = e.g[i] - base.g[i];
  }
  // the model must be linear: check at another point
  const scale = (v: number) => Math.max(1, Math.abs(v));
  const probe = x0.map((v, j) => v + (j % 3 === 0 ? 1.7 : j % 3 === 1 ? -0.6 : 2.3));
  const e = ctr.eval(probe);
  // an error or a number out of range at the probe tells nothing about linearity (NaN passes every comparison)
  if (!Number.isFinite(e.f) || e.g.some((v) => !Number.isFinite(v))) return { status: 'error', x: x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
  const lin = (val: number, b0: number, row: number[]) => b0 + row.reduce((s, a, j) => s + a * (probe[j] - x0[j]), 0) - val;
  if (Math.abs(lin(e.f, base.f, c)) > 1e-6 * scale(e.f) || A.some((row, i) => Math.abs(lin(e.g[i], base.g[i], row)) > 1e-6 * scale(e.g[i]))) {
    return { status: 'notLinear', x: x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
  }
  // g(x) = g0 + A (x − x0): limits A x rel A x0 − g0
  const b = A.map((row, i) => row.reduce((s, a, j) => s + a * x0[j], 0) - base.g[i]);
  const f0 = base.f - c.reduce((s, cj, j) => s + cj * x0[j], 0);
  const relax = (lo: number[], hi: number[]): SolveResult => {
    const r = lp(c, A, b, p.limits.map((l) => l.rel), lo, hi);
    if (r.status !== 'optimal') return { status: r.status, x: x0, f: NaN, g: [], evaluations: ctr.evaluations };
    return { status: 'optimal', x: r.x, f: f0 + r.value, g: [], evaluations: ctr.evaluations };
  };
  const res = p.integer.some(Boolean) ? branchAndBound(p, ctr, (lo, hi) => relax(lo, hi), true) : relax(p.lower, p.upper);
  if (res.status !== 'optimal' && res.status !== 'limit') return { ...res, x: x0, f: base.f, g: base.g };
  // (stopped before any whole-number answer: that is what is said, not that there is none)
  if (!Number.isFinite(res.f)) return { ...res, x: x0, f: NaN, g: [] };
  // the answer worked out on the sheet itself (and snapped to whole numbers where it should be)
  const x = res.x.map((v, j) => (p.integer[j] ? Math.round(v) : Math.min(p.upper[j], Math.max(p.lower[j], Math.abs(v) < 1e-12 ? 0 : v))));
  const fin = ctr.eval(x);
  if (!Number.isFinite(fin.f) || !fin.g.every(Number.isFinite)) return { status: 'error', x: x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
  // whole numbers snapped from the relaxation must still keep every limit
  if (p.integer.some(Boolean) && !(Number.isFinite(fin.f) && violation(p, x, fin.g) <= Math.max(p.precision * 10, 1e-6))) {
    return { status: 'infeasible', x: x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
  }
  // and so must any answer, worked out on the sheet: what a limit is missed by is rounding only when tiny beside that limit's own numbers
  const missed = fin.g.map((v, i) => (Math.abs(v) <= 1e-7 * A[i].reduce((s, a, j) => s + Math.abs(a * x[j]), Math.abs(b[i])) ? 0 : v));
  if (Number.isFinite(fin.f) && violation(p, x, missed) > Math.max(p.precision * 10, 1e-6)) {
    return { status: 'infeasible', x: x0, f: base.f, g: base.g, evaluations: ctr.evaluations };
  }
  return { status: res.status, x, f: fin.f, g: fin.g, evaluations: ctr.evaluations, ...(res.message ? { message: res.message } : {}) };
}

/**
 * A linear programme: minimise c·x with each row of A x (≤, =, ≥) b and lo ≤ x ≤ hi, by the
 * two-phase simplex method on a dense tableau (Bland's rule, so it can't cycle). Variables
 * without a lower bound are split into two.
 */
export function lp(c: number[], A: number[][], b: number[], rel: ('<=' | '=' | '>=')[], lo: number[], hi: number[]): { status: 'optimal' | 'infeasible' | 'unbounded'; x: number[]; value: number } {
  const n = c.length;
  // x_j = lo_j + y_j (y ≥ 0), or y⁺ − y⁻ when there is no lower bound
  const cols: { j: number; sign: number }[] = [];
  const shift = lo.map((l) => (Number.isFinite(l) ? l : 0));
  for (let j = 0; j < n; j++) {
    cols.push({ j, sign: 1 });
    if (!Number.isFinite(lo[j])) cols.push({ j, sign: -1 });
  }
  const rows: { a: number[]; rel: '<=' | '=' | '>='; b: number }[] = [];
  A.forEach((row, i) => {
    const rhs = b[i] - row.reduce((s, a, j) => s + a * shift[j], 0);
    rows.push({ a: cols.map((k) => row[k.j] * k.sign), rel: rel[i], b: rhs });
  });
  // upper bounds become rows
  for (let j = 0; j < n; j++) {
    if (!Number.isFinite(hi[j])) continue;
    if (hi[j] < lo[j]) return { status: 'infeasible', x: [], value: NaN };
    rows.push({ a: cols.map((k) => (k.j === j ? k.sign : 0)), rel: '<=', b: hi[j] - shift[j] });
  }
  // right-hand sides made non-negative
  for (const r of rows) if (r.b < 0) { r.a = r.a.map((v) => -v); r.b = -r.b; r.rel = r.rel === '<=' ? '>=' : r.rel === '>=' ? '<=' : '='; }
  const nv = cols.length, m = rows.length;
  // columns: variables, slacks / surpluses, artificials
  const nSlack = rows.filter((r) => r.rel !== '=').length;
  const nArt = rows.filter((r) => r.rel !== '<=').length;
  const W = nv + nSlack + nArt;
  const T: number[][] = [];
  const basis: number[] = [];
  /** Each artificial's own row. */
  const artRow: number[] = [];
  let si = nv, ai = nv + nSlack;
  for (const r of rows) {
    if (r.rel !== '<=') artRow.push(T.length);
    const row = new Array<number>(W + 1).fill(0);
    r.a.forEach((v, j) => (row[j] = v));
    if (r.rel === '<=') { row[si] = 1; basis.push(si++); }
    else if (r.rel === '>=') { row[si++] = -1; row[ai] = 1; basis.push(ai++); }
    else { row[ai] = 1; basis.push(ai++); }
    row[W] = r.b;
    T.push(row);
  }
  const pivot = (pr: number, pc: number) => {
    const pv = T[pr][pc];
    for (let k = 0; k <= W; k++) T[pr][k] /= pv;
    for (let i = 0; i < m; i++) {
      if (i === pr || T[i][pc] === 0) continue;
      const f = T[i][pc];
      for (let k = 0; k <= W; k++) T[i][k] -= f * T[pr][k];
    }
    basis[pr] = pc;
  };
  const EPS = 1e-9;
  /** Simplex iterations for the objective `obj` (costs by column); false when unbounded. */
  const run = (obj: number[], allowed: (k: number) => boolean): boolean => {
    for (let iter = 0; iter < 50000; iter++) {
      // reduced costs: a column enters when its reduced cost is below zero by more than rounding could account for,
      // which is judged by the sizes of the numbers that made it (a fixed limit would stop a model with costs near
      // 1e-10 at its start, and a limit set by the biggest cost anywhere would stop one with costs of 1e9 and 0.5)
      let enter = -1;
      for (let k = 0; k < W; k++) {
        if (!allowed(k) || basis.includes(k)) continue;
        let rc = obj[k], size = Math.abs(obj[k]);
        for (let i = 0; i < m; i++) { const t = obj[basis[i]] * T[i][k]; rc -= t; size += Math.abs(t); }
        if (rc < -EPS * size) { enter = k; break; }
      }
      if (enter < 0) return true;
      // the row that leaves: the least ratio; a number counts as positive when it is more than rounding of its column's own size
      let colMax = 0;
      for (let i = 0; i < m; i++) colMax = Math.max(colMax, Math.abs(T[i][enter]));
      let leave = -1, best = Infinity;
      for (let i = 0; i < m; i++) {
        if (T[i][enter] > EPS * colMax) {
          const ratio = T[i][W] / T[i][enter];
          const tie = Number.isFinite(best) && Math.abs(ratio - best) <= EPS * Math.max(Math.abs(ratio), Math.abs(best));
          if (leave < 0 || (!tie && ratio < best) || (tie && basis[i] < basis[leave])) { best = ratio; leave = i; }
        }
      }
      if (leave < 0) return false;
      pivot(leave, enter);
    }
    return true;
  };
  // phase 1: drive the artificials out
  if (nArt) {
    const obj1 = new Array<number>(W).fill(0);
    for (let k = nv + nSlack; k < W; k++) obj1[k] = 1;
    run(obj1, () => true);
    // what a limit is still short by is rounding only when it is tiny beside that limit's own numbers
    // (beside the largest limit of the model, a limit of 1e9 would hide one of 5 that is missed by 2)
    const y = new Array<number>(W).fill(0);
    for (let i = 0; i < m; i++) y[basis[i]] = T[i][W];
    // (nor one that is rounding of the whole model's numbers: a limit of 0 on cells that come out 0 has no size of its own)
    const big = 1e-12 * Math.max(...y.map(Math.abs), ...rows.map((q) => Math.abs(q.b)));
    for (let k = nv + nSlack; k < W; k++) {
      const r = rows[artRow[k - nv - nSlack]];
      const size = r.a.reduce((s, a, j) => s + Math.abs(a * y[j]), Math.abs(r.b));
      if (y[k] > Math.max(1e-7 * size, big * Math.max(...r.a.map(Math.abs)))) return { status: 'infeasible', x: [], value: NaN };
    }
    // artificials left in the basis at zero: pivot them out where a real column can take their place
    for (let i = 0; i < m; i++) {
      if (basis[i] < nv + nSlack) continue;
      let k = 0, rowMax = 0;
      for (let j = 0; j < nv + nSlack; j++) rowMax = Math.max(rowMax, Math.abs(T[i][j]));
      while (k < nv + nSlack && Math.abs(T[i][k]) <= EPS * rowMax) k++;
      if (k < nv + nSlack) pivot(i, k);
    }
  }
  const obj2 = new Array<number>(W).fill(0);
  cols.forEach((k, idx) => (obj2[idx] = c[k.j] * k.sign));
  if (!run(obj2, (k) => k < nv + nSlack)) return { status: 'unbounded', x: [], value: NaN };
  const y = new Array<number>(W).fill(0);
  for (let i = 0; i < m; i++) y[basis[i]] = T[i][W];
  const x = shift.slice();
  cols.forEach((k, idx) => (x[k.j] += k.sign * y[idx]));
  const value = c.reduce((s, cj, j) => s + cj * x[j], 0);
  return { status: 'optimal', x, value };
}

// ---------------------------------------------------------------- whole numbers: branch and bound

/**
 * `recheck`: work out the objective and limits again at each rounded whole-number answer (GRG's
 * relaxed answers are only near whole numbers; Simplex LP works its final answer out itself).
 */
function branchAndBound(p: Problem, ctr: Counter, relaxed: (lo: number[], hi: number[], start: number[]) => SolveResult, recheck = false): SolveResult {
  const ints = p.integer.map((v, j) => (v ? j : -1)).filter((j) => j >= 0);
  let best: SolveResult | null = null;
  let hitLimit = false, unsettled = false;
  const stack: { lo: number[]; hi: number[]; start: number[] }[] = [{ lo: p.lower.slice(), hi: p.upper.slice(), start: p.x0.slice() }];
  let nodes = 0;
  while (stack.length) {
    if (ctr.out || nodes > 5000) { hitLimit = true; break; }
    nodes++;
    const node = stack.pop()!;
    const r = relaxed(node.lo, node.hi, node.start);
    if (r.status === 'limit') {
      // a branch whose search never settled: what it found can still lead to an answer, but none
      // found is then known to be the best
      if (ctr.out) hitLimit = true; else unsettled = true;
      if (!Number.isFinite(r.f) || violation(p, r.x, r.g) > p.precision) continue;
    } else if (r.status !== 'optimal' && r.status !== 'converged') {
      if (r.status === 'unbounded' && !best) return r;
      continue;
    }
    // no better than the best whole-number answer so far (within Integer Optimality)
    if (best && r.f >= best.f - p.intTolerance * Math.abs(best.f) - 1e-12) continue;
    let branch = -1, far = 0;
    for (const j of ints) {
      const d = Math.abs(r.x[j] - Math.round(r.x[j]));
      if (d > 1e-6 && d > far) { far = d; branch = j; }
    }
    if (branch < 0) {
      // the whole-number answer's own objective and limits, worked out again for the rounded x
      const x = r.x.map((v, j) => (p.integer[j] ? Math.round(v) : v));
      if (!recheck) { best = { ...r, x }; continue; }
      const at = ctr.eval(x);
      if (Number.isFinite(at.f) && violation(p, x, at.g) <= p.precision) {
        // (worked out again for the rounded values, it can be worse than the best so far)
        if (!best || at.f < best.f) best = { ...r, x, f: at.f, g: at.g };
        continue;
      }
      // rounding broke a limit (or gave an error): branch on the variable that was rounded instead, if any
      // was (not one only rounding noise away from a whole number, which a branch cannot tell apart)
      far = 1e-9;
      for (const j of ints) {
        const d = Math.abs(r.x[j] - Math.round(r.x[j]));
        if (d > far) { far = d; branch = j; }
      }
      if (branch < 0) {
        // every variable is on a whole number that together break a limit: take one still free to
        // move, and try it held there (the others may give way), below it and above it
        const j = ints.find((i) => node.lo[i] < node.hi[i]);
        if (j === undefined) continue;
        const at = x[j];
        const part = (lo: number, hi: number) => {
          if (lo > hi) return;
          const q = { lo: node.lo.slice(), hi: node.hi.slice(), start: r.x.slice() };
          q.lo[j] = lo; q.hi[j] = hi;
          stack.push(q);
        };
        part(at + 1, node.hi[j]);
        part(node.lo[j], at - 1);
        part(at, at);
        continue;
      }
    }
    const v = r.x[branch];
    const down = { lo: node.lo.slice(), hi: node.hi.slice(), start: r.x.slice() };
    down.hi[branch] = Math.floor(v);
    const up = { lo: node.lo.slice(), hi: node.hi.slice(), start: r.x.slice() };
    up.lo[branch] = Math.ceil(v);
    // the nearer side first
    if (v - Math.floor(v) < 0.5) stack.push(up, down); else stack.push(down, up);
  }
  if (!best) return hitLimit || unsettled ? { status: 'limit', x: p.x0, f: NaN, g: [], evaluations: ctr.evaluations, message: NO_WHOLE } : { status: 'infeasible', x: p.x0, f: NaN, g: [], evaluations: ctr.evaluations };
  if (!hitLimit && !unsettled) return { ...best, evaluations: ctr.evaluations };
  return { ...best, status: 'limit', evaluations: ctr.evaluations, message: hitLimit ? undefined : UNCONVERGED };
}

// ---------------------------------------------------------------- GRG Nonlinear

/** An objective below this many times its starting size (at least 1) has no least value. */
const UNBOUNDED = 1e30;
/** The rounds of multipliers GRG tries before it gives up on converging. */
const GRG_ROUNDS = 30;

/** Whole-number models only: nothing to keep. */
const NO_WHOLE = 'Solver stopped before it found a solution with whole numbers. The variable cells keep the values they had.';

const UNCONVERGED = 'Solver stopped before it converged, with the best solution it had found. Keep it and solve again to go on from there.';

/**
 * Smooth models. Where the objective or a limit is a product of the variables (the sides of a box, the radius and height
 * of a can), every slope is 0 with all of them at 0: a search that starts there stays there, and one whose first steps
 * are far too long ends there. So an answer that keeps no limits, that is worse than a point the search has passed, or that
 * has a variable on its bound with nothing pushing it there, is searched for again with careful steps (bfgs), from a start
 * off the bounds and the limits it stands on. A straight model has no such false stops, and is not searched again.
 *
 * The best point that kept the limits is remembered through all of it, and no worse answer is ever given: the search goes
 * on from that point, and where even that ends no better, the point itself is the answer, as one not known to be the best.
 */
function grg(p: Problem, ctr: Counter): SolveResult {
  let start = NaN;
  const seen: { x: number[]; at: At } = { x: p.x0, at: { f: Infinity, g: [] } };
  ctr.watch = (x, at) => {
    if (Number.isNaN(start)) start = at.f;
    // (fully kept: what any tolerance lets through can be far off where the numbers are small)
    if (at.f < seen.at.f && Number.isFinite(at.f) && violation(p, x, at.g) === 0) { seen.x = x.slice(); seen.at = at; }
  };
  try {
    const first = search(p, ctr);
    const settled = (r: SolveResult) => r.status === 'optimal' || r.status === 'converged';
    const kept = (r: SolveResult) => (settled(r) || r.status === 'limit') && !r.broken;
    // (next to how far the search has come: a large constant in the objective would hide any gain. A search that has hardly
    // moved has nothing to be measured by but rounding)
    const worse = (f: number, than: number) => {
      const size = Math.max(Math.abs(f), Math.abs(than)), come = Math.max(Math.abs(f - start), Math.abs(than - start));
      return f - than > Math.max(1e-4 * Math.min(size, come), 1e-12 * size, 1e-15 * come, come < 1e-8 * size ? come : 0);
    };
    const passed = (r: SolveResult) => Number.isFinite(seen.at.f) && (!kept(r) || worse(r.f, seen.at.f));
    const near = (): SolveResult => ({ status: 'limit', x: seen.x, f: seen.at.f, g: seen.at.g, evaluations: ctr.evaluations, ...(ctr.out ? {} : { message: UNCONVERGED }) });
    const broken = (r: SolveResult) => violation(p, r.x, r.g) > p.precision;
    // a variable the objective is flat along that stands on its bound, or on a limit
    // (not asked once the time is up: on a slow sheet the slopes take long)
    let still: boolean | null = null;
    const idle = () => still ??= !ctr.out && standing();
    const standing = () => {
      const s = slopesAt(p, first.x, first, ctr);
      return !!s && first.x.some((v, j) => s.df[j] === 0 && p.upper[j] > p.lower[j]
        && (v === p.lower[j] || v === p.upper[j] || p.limits.some((l, i) => l.rel !== '=' && s.dg[i][j] !== 0 && Math.abs(first.g[i]) <= p.precision)));
    };
    const suspect = first.status === 'infeasible' || (kept(first) && (passed(first) || !settled(first) || broken(first) || idle()));
    if (!suspect) return first;
    // (the whole model is asked about, not this branch: with two sides of a box fixed its volume is straight)
    const open = first.status === 'infeasible' ? !Number.isFinite(seen.at.f) : !passed(first) && !broken(first);
    if (open && (ctr.straight ??= isStraight(ctr.p, ctr))) return first;
    if (ctr.out) return passed(first) ? near() : kept(first) ? { ...first, status: 'limit' } : first;
    // which way is off the limits the start stands on
    const at0 = ctr.eval(p.x0), s0 = slopesAt(p, p.x0, at0, ctr);
    const way = p.x0.map((_, j) => (s0 ? p.limits.reduce((t, l, i) => {
      const g = l.rel === '<=' ? -at0.g[i] : at0.g[i];
      return l.rel === '=' || Math.abs(g) > p.precision ? t : t + Math.sign(l.rel === '<=' ? -s0.dg[i][j] : s0.dg[i][j]);
    }, 0) : 0));
    // (and off a place where nothing at all changes)
    const flat = (j: number) => !!s0 && s0.df[j] === 0 && s0.dg.every((d) => d[j] === 0);
    // (as far off the bounds as the formulas still give numbers)
    let off = p.x0;
    for (let room = 1; room > 1e-7; room /= 8) {
      const y = p.x0.map((v, j) => {
        const by = Math.min(room, (p.upper[j] - p.lower[j]) / 2);
        return v <= p.lower[j] ? p.lower[j] + by : v >= p.upper[j] ? p.upper[j] - by : v + (way[j] < 0 ? -Math.min(by, (v - p.lower[j]) / 2) : way[j] > 0 || flat(j) ? Math.min(by, (p.upper[j] - v) / 2) : 0);
      });
      const at = ctr.eval(y);
      if (Number.isFinite(at.f) && at.g.every(Number.isFinite)) { off = y; break; }
    }
    const better = (a: SolveResult, b: SolveResult) => (kept(b) && (!kept(a) || (broken(a) && !broken(b)) || worse(a.f, b.f) || (!settled(a) && settled(b) && !worse(b.f, a.f))) && !(broken(b) && kept(a) && !broken(a)) ? b : a);
    let best = first;
    for (let round = 0, from = off; round < MORE_SEARCHES && !ctr.out; round++) {
      const careful = search({ ...p, x0: from }, ctr, true);
      if (careful.status === 'unbounded') return careful;
      // (on from there with steps of any length, which reach a bound that the careful ones only come near)
      const on = ctr.out ? careful : search({ ...p, x0: careful.x }, ctr);
      best = better(best, better(on, careful));
      // (fallen away from a better point: on from that one, where everything is sized as it is there)
      if (!passed(best) || from === seen.x) break;
      from = seen.x;
    }
    if (passed(best)) return near();
    // (stopped while it was still being looked for: not known to be the best)
    const unsure = best === first && ctr.out && kept(first) && (!settled(first) || first.f - seen.at.f > p.precision || idle());
    return { ...best, ...(unsure ? { status: 'limit' as const } : {}), evaluations: ctr.evaluations };
  } finally { ctr.watch = null; }
}

/**
 * Whether the objective and the limits are straight: their slopes are the same at a few places all over the model. (One with a
 * bend that none of them shows is taken for straight, and keeps the answer of its first search.)
 */
function isStraight(p: Problem, ctr: Counter): boolean {
  const rnd = rng(1);
  let first: number[][] | null = null;
  for (let k = 0; k < 6; k++) {
    const x = p.x0.map((v, j) => {
      const reach = 10 * (1 + Math.abs(v)), lo = Math.max(p.lower[j], Math.min(v, p.upper[j]) - reach), hi = Math.min(p.upper[j], Math.max(v, p.lower[j]) + reach);
      return lo + (hi - lo) * rnd();
    });
    const s = slopesAt(p, x, ctr.eval(x), ctr);
    if (!s || ctr.out) return false;
    const rows = [s.df, ...s.dg];
    if (!first) { first = rows; continue; }
    const same = first.every((row, i) => {
      const most = row.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      // (each slope by itself, down to the noise of slopes taken by differences)
      return row.every((v, j) => Math.abs(v - rows[i][j]) <= Math.max(1e-4 * Math.abs(v), 1e-6 * most));
    });
    if (!same) return false;
  }
  return true;
}

/** How often a search that fell away from a better point goes on from it. */
const MORE_SEARCHES = 6;

/**
 * One search of a smooth model: an augmented Lagrangian (limits folded into the objective with multipliers
 * that are improved each round), each round minimised by a quasi-Newton (BFGS) search kept
 * inside the variables' bounds, with gradients from small steps (central differences). What it ends
 * on is then checked by itself, and taken on along the limits where it is no answer yet
 * (solver-settle.ts): only an answer whose slopes balance there is called optimal.
 */
function search(p: Problem, ctr: Counter, careful = false): SolveResult {
  const clamp = (x: number[]) => x.map((v, j) => Math.min(p.upper[j], Math.max(p.lower[j], v)));
  let x = clamp(p.x0);
  const lambda = new Array<number>(p.limits.length).fill(0);
  let rho = careful ? 1e4 : 10;
  let cur = ctr.eval(x);
  if (!Number.isFinite(cur.f) || !cur.g.every(Number.isFinite)) return { status: 'error', x, f: cur.f, g: cur.g, evaluations: ctr.evaluations };
  const sizesAt = (x: number[], at: At): number[] => {
    const s = p.limits.length ? slopesAt(p, x, at, ctr) : null;
    return s?.dg.every((d) => d.every(Number.isFinite)) ? limitSizes(x, at.g, s.dg) : p.limits.map(() => 1);
  };
  // (careful: first to where the limits hold, so that everything is sized as it is near the answer)
  if (careful && violation(p, x, cur.g) > p.precision) {
    const kept = bfgs(x, cur, keeping(p, sizesAt(x, cur)), p, ctr, true);
    if (kept.end !== 'error' && violation(p, kept.x, kept.at.g) < violation(p, x, cur.g)) { x = kept.x; cur = kept.at; }
  }
  // the objective's size sets the penalty's scale
  const fScale = Math.max(1, Math.abs(cur.f));
  const endless = (f: number) => f < -UNBOUNDED * fScale;
  // (each limit in its own size too: one of 1e8 beside an objective scaled to 1 would drown it, one of 1e-5 be lost beside it)
  const sizes = sizesAt(x, cur);
  // how hard each limit pushes at g (in its size): the multiplier the next round would take (signed as g's slope is)
  const push = (i: number, g: number) => {
    const rel = p.limits[i].rel;
    if (rel === '=') return lambda[i] + rho * g;
    return rel === '<=' ? Math.max(0, lambda[i] + rho * g) : -Math.max(0, lambda[i] - rho * g);
  };
  const merit: Merit = {
    value: (e) => {
      let L = e.f / fScale;
      for (let i = 0; i < p.limits.length; i++) {
        const g = e.g[i] / sizes[i];
        if (!Number.isFinite(g)) return Infinity;
        if (p.limits[i].rel === '=') L += lambda[i] * g + (rho / 2) * g * g;
        else {
          const t = push(i, g);
          L += (t * t - lambda[i] * lambda[i]) / (2 * rho);
        }
      }
      return L;
    },
    // the slope put together from the objective's and each limit's own: a small step across the
    // point where a limit starts to push would blur a slope read from the sum
    slope: (e, df, dg) => dg.reduce((s, d, i) => s + (push(i, e.g[i] / sizes[i]) * d) / sizes[i], df / fScale),
    endless: (e) => endless(e.f),
  };
  const done = (status: SolveStatus, message?: string): SolveResult => ({ status, x, f: cur.f, g: cur.g, evaluations: ctr.evaluations, ...(message ? { message } : {}) });
  // broken by more than rounding, each limit judged in its own size: a far larger one beside it says nothing about it
  const loose = p.precision;
  const breaks = (x: number[], g: number[]) => violation({ ...p, limits: [] }, x, []) > loose
    || p.limits.some((l, i) => !((l.rel === '=' ? Math.abs(g[i]) : l.rel === '<=' ? g[i] : -g[i]) <= Math.max(loose, 1e-12 * sizes[i])));
  let lastMiss = Infinity, lastF = NaN;
  for (let round = 0; round < GRG_ROUNDS; round++) {
    const inner = bfgs(x, cur, merit, p, ctr, careful);
    // (the objective ran past any size: on from the last answer that kept the limits, along them)
    if (inner.end === 'endless' && breaks(inner.x, inner.at.g)) break;
    x = inner.x;
    cur = inner.at;
    if (inner.end === 'endless') break;
    if (inner.end === 'error') return done('error');
    // how far the limits are from settled: broken, or still pushing on an answer that keeps clear of them
    let miss = 0;
    p.limits.forEach((l, i) => {
      const g = cur.g[i] / sizes[i];
      miss = Math.max(miss, l.rel === '=' ? Math.abs(g) : l.rel === '<=' ? g : -g);
      if (l.rel !== '=' && lambda[i] > 0) miss = Math.max(miss, Math.min(Math.abs(g), lambda[i] / rho));
      lambda[i] = Math.abs(push(i, g)) * (l.rel === '=' ? Math.sign(push(i, g)) : 1);
    });
    if (ctr.out) break;
    if (inner.end === 'converged' && miss <= 1e-9) break;
    // (the limits hold and more rounds no longer change the objective)
    if (violation(p, x, cur.g) <= p.precision && Math.abs(cur.f - lastF) <= 1e-9 * Math.max(Math.abs(cur.f), Math.abs(lastF))) break;
    lastF = cur.f;
    if (miss > 0.25 * lastMiss) rho = Math.min(rho * 10, 1e12);
    lastMiss = miss;
  }
  // an answer that breaks a limit: the nearest that keeps them all, the objective left aside
  if (violation(p, x, cur.g) > p.precision && !ctr.out) {
    const kept = bfgs(x, cur, keeping(p, sizes), p, ctr, careful);
    if (Number.isFinite(kept.at.f) && violation(p, kept.x, kept.at.g) <= violation(p, x, cur.g)) { x = kept.x; cur = kept.at; }
  }
  if (breaks(x, cur.g)) return ctr.out ? { ...done('limit'), broken: true } : done('infeasible');
  if (ctr.out) return done('limit');
  const last = settle(p, x, cur, fScale, ctr);
  x = last.x;
  cur = last.at;
  if (last.end === 'limit' && !ctr.out) return done('limit', UNCONVERGED);
  return done(last.end);
}

/** What the inner search makes as small as it can. */
interface Merit {
  value(e: At): number;
  /** Its slope along one variable, from the objective's and each limit's there. */
  slope(e: At, df: number, dg: number[]): number;
  /** The objective has run away past any real answer. */
  endless(e: At): boolean;
}

/** How far the limits are from being kept, each in its own size (the objective left aside). */
function keeping(p: Problem, sizes: number[]): Merit {
  const over = (g: number, i: number) => (p.limits[i].rel === '=' ? g : p.limits[i].rel === '<=' ? Math.max(0, g) : Math.min(0, g)) / sizes[i];
  return {
    value: (e) => e.g.reduce((t, g, i) => t + over(g, i) ** 2, 0),
    slope: (e, _df, dg) => dg.reduce((t, d, i) => t + (2 * over(e.g[i], i) * d) / sizes[i], 0),
    endless: () => false,
  };
}

/** The steps slopes are read with, tried in turn when the search is stuck: a slope lost in rounding with one shows with another. */
const SLOPE_STEPS: readonly ((v: number) => number)[] = [
  (v) => 1e-6 * Math.max(1, Math.abs(v)),
  (v) => (v === 0 ? 1e-9 : 1e-5 * Math.abs(v)),
  (v) => 1e-4 * Math.max(1, Math.abs(v)),
  (v) => 1e-2 * Math.max(1, Math.abs(v)),
];

/** How long, next to the variables, the first step downhill is at least, with each of those. */
const FIRST_STEPS: readonly number[] = [1e-4, 1e-4, 1e-2, 1];

/**
 * Minimise a merit inside bounds: BFGS steps, projected back inside. The line search shortens a
 * step that doesn't improve, and lengthens one for as long as the merit falls about as fast as its slope says
 * (a straight line, or a first step far too short for the model's size). The search has converged
 * only when it can't improve downhill from there with slopes read at any of the step sizes.
 * A `careful` one takes no variable more than half the way to its bound in one step, nor further than its own size (at least 1).
 */
function bfgs(x0: number[], at0: At, m: Merit, p: Problem, ctr: Counter, careful = false): { x: number[]; at: At; end: 'converged' | 'limit' | 'error' | 'endless' } {
  const n = x0.length;
  const clamp = (x: number[]) => x.map((v, j) => Math.min(p.upper[j], Math.max(p.lower[j], v)));
  const finite = (e: At) => Number.isFinite(e.f) && e.g.every(Number.isFinite);
  let x = x0, at = at0, fx = m.value(at0);
  const from = fx;
  if (!Number.isFinite(fx)) return { x, at, end: 'error' };
  // the slope step in use, and how many in a row have found nothing better
  let stepAt = 0, stuck = 0;
  const grad = (x: number[], at: At) => x.map((v, j) => {
    const h = SLOPE_STEPS[stepAt](v);
    const up = Math.min(p.upper[j], v + h), dn = Math.max(p.lower[j], v - h);
    if (up - dn <= 0) return 0;
    const try1 = (w: number): At | null => {
      if (w === v) return at;
      const y = [...x];
      y[j] = w;
      const e = ctr.eval(y);
      return finite(e) ? e : null;
    };
    // (one side only where the other is an error)
    let a = try1(dn), b = try1(up), run = up - dn;
    if (!a) { a = at; run = up - v; } else if (!b) { b = at; run = v - dn; }
    if (!a || !b || run <= 0) return NaN;
    const hi = b, lo = a;
    return m.slope(at, (hi.f - lo.f) / run, hi.g.map((g, i) => (g - lo.g[i]) / run));
  });
  const unit = (): number[][] => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  let g = grad(x, at);
  if (!g.every(Number.isFinite)) return { x, at, end: 'error' };
  let H = unit(), fresh = true;
  for (let iter = 0; iter < 500; iter++) {
    if (ctr.out) return { x, at, end: 'limit' };
    // variables held at a bound with the slope pushing them out stay put
    const free = x.map((v, j) => !((v <= p.lower[j] && g[j] > 0) || (v >= p.upper[j] && g[j] < 0)));
    const along = (d: number[]) => d.reduce((s, v, j) => s + v * g[j], 0);
    let d = H.map((row, j) => (free[j] ? -row.reduce((s, h, k) => s + (free[k] ? h * g[k] : 0), 0) : 0));
    if (!(along(d) < 0)) {
      // not downhill: start the curvature again from steepest descent
      H = unit(); fresh = true;
      d = g.map((v, j) => (free[j] ? -v : 0));
    }
    if (fresh) {
      // a first step long enough to change the merit at all (the line search shortens it where that is too far)
      const size = Math.sqrt(d.reduce((s, v) => s + v * v, 0));
      const least = FIRST_STEPS[stepAt] * Math.max(1, Math.sqrt(x.reduce((s, v) => s + v * v, 0)));
      if (size > 0 && size < least) d = d.map((v) => (v * least) / size);
    }
    const slope = along(d);
    let xn = x, an = at, fn = fx;
    if (slope < 0) {
      const within = (v: number, step: number, j: number) => {
        if (!careful) return v + step;
        const room = step < 0 ? v - p.lower[j] : p.upper[j] - v, most = Math.min(room / 2, Math.max(1, Math.abs(v)));
        return v + Math.max(-most, Math.min(most, step));
      };
      const go = (t: number) => {
        const y = clamp(x.map((v, j) => within(v, t * d[j], j)));
        if (y.every((v, j) => v === x[j]) || !y.every(Number.isFinite)) return null;
        const e = ctr.eval(y);
        return { y, e, f: finite(e) ? m.value(e) : NaN };
      };
      let t = 1, got: ReturnType<typeof go> = null;
      for (let ls = 0; ls < 60; ls++) {
        got = go(t);
        if (!got || got.f <= fx + 1e-4 * t * slope) break;
        t /= 2;
      }
      if (got && got.f < fx) {
        if (t === 1 && fx - got.f > -0.9 * slope) {
          // (doubling reaches the largest number there is in about 1,100 steps, from the smallest in twice that)
          for (let ls = 0; ls < 2200 && !m.endless(got.e) && !ctr.out; ls++) {
            t *= 2;
            const far = go(t);
            if (!far || !(far.f < got.f)) break;
            // (one that only comes ever nearer to a value has no more to give)
            const gain = got.f - far.f, all = fx - far.f;
            got = far;
            if (gain <= 1e-9 * all) break;
          }
        }
        xn = got.y; an = got.e; fn = got.f;
      }
    }
    if (m.endless(an)) return { x: xn, at: an, end: 'endless' };
    if (!(fn < fx)) {
      // stuck: try again straight downhill, then with slopes read over other steps
      if (!fresh) { H = unit(); fresh = true; continue; }
      if (++stuck >= SLOPE_STEPS.length) return { x, at, end: 'converged' };
      stepAt = (stepAt + 1) % SLOPE_STEPS.length;
      g = grad(x, at);
      if (!g.every(Number.isFinite)) return { x, at, end: 'error' };
      continue;
    }
    // (progress too small to matter counts as stuck, so it is checked with the other steps too)
    // (so does a variable that runs off while the merit only comes ever nearer to a value, as 1/x to 0)
    const tiny = fx - fn <= 1e-15 * Math.abs(fx) || (fx - fn <= 1e-12 * (from - fn) && Math.max(...xn.map(Math.abs)) > 1e6 * Math.max(1, ...x0.map(Math.abs)));
    if (!tiny) stuck = 0;
    const gn = grad(xn, an);
    if (!gn.every(Number.isFinite)) return { x: xn, at: an, end: 'error' };
    const s = xn.map((v, j) => v - x[j]), y = gn.map((v, j) => v - g[j]);
    const dot = (a: number[], b: number[]) => a.reduce((t, v, j) => t + v * b[j], 0);
    const sy = dot(s, y), yy = dot(y, y);
    x = xn; fx = fn; g = gn; at = an;
    if (tiny && ++stuck >= SLOPE_STEPS.length) return { x, at, end: 'converged' };
    // the curvature, wherever it shows at all next to the sizes of the step and of the change in slope
    if (sy > 1e-10 * Math.sqrt(dot(s, s)) * Math.sqrt(yy)) {
      // (the first one sets the scale of the whole matrix)
      if (fresh) { H = unit().map((row) => row.map((h) => (h * sy) / yy)); fresh = false; }
      const Hy = H.map((row) => dot(row, y));
      const yHy = dot(y, Hy);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        H[i][j] += ((sy + yHy) * s[i] * s[j]) / (sy * sy) - (Hy[i] * s[j] + s[i] * Hy[j]) / sy;
      }
    }
    if (tiny) { stepAt = (stepAt + 1) % SLOPE_STEPS.length; H = unit(); fresh = true; g = grad(x, at); if (!g.every(Number.isFinite)) return { x, at, end: 'error' }; }
  }
  return { x, at, end: 'limit' };
}

// ---------------------------------------------------------------- Evolutionary

/** A random source with a seed. */
function rng(seed: number): () => number {
  let a = (seed || Math.floor(Math.random() * 2 ** 32)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Differential evolution (rand/1/bin), the limits as penalties, whole numbers rounded, all-different groups repaired. */
function evolutionary(p: Problem, ctr: Counter): SolveResult {
  const n = p.n;
  if (p.lower.some((v) => !Number.isFinite(v)) || p.upper.some((v) => !Number.isFinite(v))) {
    return { status: 'error', x: p.x0, f: NaN, g: [], evaluations: 0, message: 'The Evolutionary engine needs bounds on every variable cell (constraints such as $B$2 <= 100 and $B$2 >= 0).' };
  }
  const rand = rng(p.seed);
  // each group once, each cell once in its group (a block named twice, or two areas that overlap)
  const seenGroups = new Set<string>();
  const groups = p.allDifferent.map((g) => [...new Set(g)].sort((a, b) => a - b)).filter((g) => {
    const key = g.join(',');
    if (seenGroups.has(key)) return false;
    seenGroups.add(key);
    return true;
  });
  const tidy = (x: number[]) => {
    const y = x.map((v, j) => {
      const c = Math.min(p.upper[j], Math.max(p.lower[j], v));
      return p.integer[j] ? Math.round(c) : c;
    });
    // all-different groups: put the values in the order the vector ranks them; groups that share
    // cells are repaired again until they all agree (or a few rounds pass: violation() then says the
    // answer breaks one, so it is never reported as keeping them), or Max Time runs out: many large
    // groups sharing cells take long to agree
    for (let round = 0; round <= groups.length; round++) {
      if (round && Date.now() > p.deadline) break;
      let changed = false;
      for (const grp of groups) {
        const order = grp.map((j) => ({ j, v: y[j] })).sort((a, b) => a.v - b.v);
        order.forEach((o, k) => { if (y[o.j] !== k + 1) { y[o.j] = k + 1; changed = true; } });
      }
      if (!changed || groups.length < 2) break;
    }
    return y;
  };
  const score = (x: number[]) => {
    const e = ctr.eval(x);
    const v = violation(p, x, e.g);
    return { x, f: e.f, g: e.g, v, s: Number.isFinite(e.f) ? e.f : Infinity };
  };
  // feasible beats infeasible; then the objective, or the smaller violation
  const better = (a: ReturnType<typeof score>, b: ReturnType<typeof score>) =>
    (a.v <= p.precision) !== (b.v <= p.precision) ? a.v <= p.precision : a.v > p.precision ? a.v < b.v : a.s < b.s;
  const size = Math.max(10, Math.min(200, p.population));
  let pop = [score(tidy(p.x0))];
  // (the time and evaluation limits hold while the start population is made, too)
  let status: SolveStatus = 'converged';
  while (pop.length < size) {
    if (ctr.out) { status = 'limit'; break; }
    pop.push(score(tidy(p.lower.map((lo, j) => lo + rand() * (p.upper[j] - lo)))));
  }
  let best = pop.reduce((a, b) => (better(b, a) ? b : a));
  let still = 0;
  // (a population cut short by a limit never breeds: the first generation stops at the same limit)
  for (let gen = 0; gen < 2000; gen++) {
    if (ctr.out) { status = 'limit'; break; }
    const was = best.s, wasV = best.v;
    pop = pop.map((cur, i) => {
      let a = i, b = i, c = i;
      while (a === i) a = Math.floor(rand() * size);
      while (b === i || b === a) b = Math.floor(rand() * size);
      while (c === i || c === a || c === b) c = Math.floor(rand() * size);
      const F = 0.5 + 0.3 * rand(), CR = 0.9;
      const jr = Math.floor(rand() * n);
      const trial = cur.x.map((v, j) => (j === jr || rand() < CR ? pop[a].x[j] + F * (pop[b].x[j] - pop[c].x[j]) : v));
      const t = score(tidy(trial));
      return better(t, cur) ? t : cur;
    });
    best = pop.reduce((x, y) => (better(y, x) ? y : x));
    const improved = best.v < wasV - 1e-12 || (best.s < was - p.convergence * Math.max(1, Math.abs(was)));
    still = improved ? 0 : still + 1;
    if (still >= 50) break;
  }
  // (the best try has a constraint without a number, or keeps them all with an objective that has none: that is what is wrong, not the limits or the time)
  if (!best.g.every(Number.isFinite) || (best.v <= p.precision && !Number.isFinite(best.f))) return { status: 'error', x: p.x0, f: best.f, g: best.g, evaluations: ctr.evaluations };
  if (best.v > p.precision) return { ...(status === 'limit' ? { status, broken: true } : { status: 'infeasible' }), x: best.x, f: best.f, g: best.g, evaluations: ctr.evaluations };
  return { status, x: best.x, f: best.f, g: best.g, evaluations: ctr.evaluations };
}
