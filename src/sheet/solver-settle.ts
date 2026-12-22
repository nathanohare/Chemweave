// Solver's GRG Nonlinear engine: whether an answer is one. The search that comes before (solver.ts)
// can stand still for want of digits as well as because nothing is better, so what it ends on is
// checked here by itself: the slopes of the objective and of the limits that hold the answer have to
// balance (the Karush-Kuhn-Tucker conditions; Nocedal and Wright, Numerical Optimization, 2nd ed.,
// section 12.3). Where they don't, the answer goes on along the limits, downhill, until they do.

import type { Problem } from './solver';

/** The sheet's results at a point: the objective and each limit's g. */
export interface At { f: number; g: number[] }

export interface Evals { eval(x: number[]): At; readonly out: boolean }

interface Slopes { df: number[]; dg: number[][] }

/** What holds at a point: how unbalanced its slopes are (0 is an answer), and the way downhill along the limits. */
interface Balance { off: number; d: number[]; held: number[]; push: number[] }

const finite = (e: At) => Number.isFinite(e.f) && e.g.every(Number.isFinite);

/** Each variable's own size, for steps and slopes: its value, or a small part of the largest one's. */
function sizesOf(x: number[]): number[] {
  const most = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return x.map((v) => Math.max(Math.abs(v), 1e-3 * most));
}

/** The slopes at a point, by small steps to both sides (one where the other is an error or past a bound); null where there are none. */
export function slopesAt(p: Problem, x: number[], at: At, ctr: Evals): Slopes | null {
  const size = sizesOf(x), df: number[] = [], dg: number[][] = p.limits.map(() => []);
  for (let j = 0; j < p.n; j++) {
    const h = 1e-6 * size[j];
    const side = (w: number): At => {
      if (w === x[j]) return at;
      const y = x.slice();
      y[j] = w;
      return ctr.eval(y);
    };
    let hi = Math.min(p.upper[j], x[j] + h), lo = Math.max(p.lower[j], x[j] - h);
    let b = side(hi), a = side(lo);
    if (!finite(b)) { b = at; hi = x[j]; }
    if (!finite(a)) { a = at; lo = x[j]; }
    if (!(hi > lo)) {
      if (p.upper[j] > p.lower[j]) return null;
      df.push(0);
      dg.forEach((r) => r.push(0));
      continue;
    }
    df.push((b.f - a.f) / (hi - lo));
    dg.forEach((r, i) => r.push((b.g[i] - a.g[i]) / (hi - lo)));
  }
  return { df, dg };
}

/** How large the numbers in each limit are: what it is away from holding, or what its variables make of it. */
export function limitSizes(x: number[], g: number[], dg: number[][]): number[] {
  return dg.map((r, i) => Math.max(Math.abs(g[i]), r.reduce((s, v, j) => s + Math.abs(v * x[j]), 0)) || 1);
}

/** Solves the symmetric A·y = b, leaving out (0) what the others already say. */
function solveSymmetric(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]), most = A.map((r, i) => Math.abs(r[i]));
  const used = new Array<boolean>(n).fill(false), order: number[] = [];
  for (let step = 0; step < n; step++) {
    let k = -1;
    for (let i = 0; i < n; i++) if (!used[i] && Math.abs(M[i][i]) > 1e-12 * most[i] && (k < 0 || Math.abs(M[i][i]) / most[i] > Math.abs(M[k][k]) / most[k])) k = i;
    if (k < 0) break;
    used[k] = true;
    order.push(k);
    for (let i = 0; i < n; i++) {
      if (i === k || !M[i][k]) continue;
      const m = M[i][k] / M[k][k];
      for (let j = 0; j <= n; j++) M[i][j] -= m * M[k][j];
    }
  }
  const y = new Array<number>(n).fill(0);
  for (const k of order) y[k] = M[k][n] / M[k][k];
  return y;
}

/** A·D²·Aᵀ for the rows given, over the variables free to move. */
const gram = (rows: number[][], d2: number[]) => rows.map((a) => rows.map((b) => a.reduce((s, v, j) => s + v * b[j] * d2[j], 0)));

/** 1 for a limit that keeps g at most 0, −1 for one that keeps it at least 0. */
const signOf = (rel: string) => (rel === '>=' ? -1 : 1);

function balance(p: Problem, x: number[], at: At, s: Slopes, size: number[]): Balance {
  const vs = sizesOf(x);
  const dn = x.map((v, j) => v <= p.lower[j]), up = x.map((v, j) => v >= p.upper[j]);
  const fixed = s.df.map((v, j) => (dn[j] && v > 0) || (up[j] && v < 0) || !(p.upper[j] > p.lower[j]));
  let held = p.limits.map((_, i) => i).filter((i) => p.limits[i].rel === '=' || signOf(p.limits[i].rel) * at.g[i] >= -1e-7 * size[i]);
  let mu: number[] = [], r = s.df;
  for (let k = 0; k < 4 * (p.n + p.limits.length) + 4; k++) {
    const d2 = vs.map((v, j) => (fixed[j] ? 0 : v * v)), rows = held.map((i) => s.dg[i]);
    mu = solveSymmetric(gram(rows, d2), rows.map((a) => -a.reduce((t, v, j) => t + v * s.df[j] * d2[j], 0)));
    r = s.df.map((v, j) => v + held.reduce((t, i, q) => t + mu[q] * s.dg[i][j], 0));
    // a limit that would have to pull, not push, doesn't hold the answer
    let worst = -1, by = 0;
    held.forEach((i, q) => {
      const pull = -signOf(p.limits[i].rel) * mu[q] * size[i];
      if (p.limits[i].rel !== '=' && pull > by) { by = pull; worst = q; }
    });
    if (worst >= 0) { held = held.filter((_, q) => q !== worst); continue; }
    // a variable at a bound: kept there only while the slope pushes it on to the bound
    const flip = r.findIndex((v, j) => p.upper[j] > p.lower[j] && (fixed[j] ? (dn[j] ? v < 0 : v > 0) : (dn[j] && v > 0) || (up[j] && v < 0)));
    if (flip < 0) break;
    fixed[flip] = !fixed[flip];
  }
  const d = r.map((v, j) => (fixed[j] ? 0 : -v * vs[j] * vs[j]));
  return { off: r.reduce((m, v, j) => (fixed[j] ? m : Math.max(m, Math.abs(v) * vs[j])), 0), d, held, push: held.map((_, q) => mu[q]) };
}

/** How far over its limit g may be: Constraint Precision, no finer than the numbers' own digits. */
const slack = (p: Problem, size: number) => Math.max(p.precision, 1e-13 * size);

/** Back on to the limits by the shortest way (each variable by its own size), with the slopes already known; null where that doesn't get there. */
function restore(p: Problem, x: number[], at: At, s: Slopes, size: number[], held: number[], ctr: Evals): { x: number[]; at: At } | null {
  for (let k = 0; ; k++) { // bounded: returns once k is 6
    if (!finite(at)) return null;
    const over = p.limits.map((l, i) => (l.rel === '=' ? at.g[i] : Math.max(0, signOf(l.rel) * at.g[i]) * signOf(l.rel)));
    const worst = over.reduce((m, v, i) => Math.max(m, Math.abs(v) / Math.min(slack(p, size[i]), 1e-9 * size[i])), 0);
    if (worst <= 1) return { x, at };
    const holds = over.every((v, i) => Math.abs(v) <= slack(p, size[i]));
    if (k >= 6 || ctr.out) return holds ? { x, at } : null;
    const use = p.limits.map((_, i) => i).filter((i) => over[i] !== 0 || held.includes(i));
    const vs = sizesOf(x), d2 = vs.map((v, j) => (p.upper[j] > p.lower[j] ? v * v : 0)), rows = use.map((i) => s.dg[i]);
    const mu = solveSymmetric(gram(rows, d2), use.map((i) => -(over[i] || at.g[i])));
    const y = x.map((v, j) => Math.min(p.upper[j], Math.max(p.lower[j], v + d2[j] * use.reduce((t, i, q) => t + mu[q] * s.dg[i][j], 0))));
    if (!y.every(Number.isFinite) || y.every((v, j) => v === x[j])) return holds ? { x, at } : null;
    x = y;
    at = ctr.eval(x);
  }
}

export type Settled = { x: number[]; at: At; end: 'optimal' | 'converged' | 'unbounded' | 'limit' | 'error' };

/** The steps taken at most, each as long as pays. */
const ROUNDS = 80;

/**
 * An answer that keeps the limits, taken on along them until nothing nearby is better. `far`: the
 * objective's size at the start, which says how small a difference still counts.
 */
export function settle(p: Problem, x: number[], at: At, far: number, ctr: Evals): Settled {
  let was: number[] | null = null, wasHeld = '', wasOff = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const s = slopesAt(p, x, at, ctr);
    if (!s || !s.df.every(Number.isFinite) || !s.dg.every((r) => r.every(Number.isFinite))) return { x, at, end: 'error' };
    const size = limitSizes(x, at.g, s.dg), b = balance(p, x, at, s, size), vs = sizesOf(x);
    const near = Math.max(Math.abs(at.f), 1e-8 * far);
    if (b.off <= 1e-6 * near) return { x, at, end: 'optimal' };
    if (ctr.out) return { x, at, end: 'limit' };
    // downhill, turned by the way it came while the same limits hold (conjugate directions)
    const key = b.held.join();
    const norm = b.d.reduce((t, v, j) => t + (v / vs[j]) ** 2, 0);
    let d = b.d;
    if (was && key === wasHeld && round % (p.n + 1)) {
      const turned = b.d.map((v, j) => v + (norm / wasOff) * was![j]);
      if (turned.reduce((t, v, j) => t + v * s.df[j], 0) < 0) d = turned;
    }
    let got: { x: number[]; at: At } | null = null, t = 0;
    const len = Math.max(...d.map((v, j) => Math.abs(v) / vs[j]));
    const go = (k: number) => {
      const y = x.map((v, j) => Math.min(p.upper[j], Math.max(p.lower[j], v + (k / len) * d[j])));
      if (!y.every(Number.isFinite)) return 'past' as const;
      if (y.every((v, j) => v === x[j])) return null;
      const e = ctr.eval(y);
      return e.f === -Infinity ? 'past' as const : restore(p, y, e, s, size, b.held, ctr);
    };
    const least = 1e-14 * near;
    const best = () => (got ? got.at.f : at.f - least);
    // the first length that pays, from a hundredth of the variables' sizes down (a kink, or rounding, where none does)
    for (t = 1e-2; t > 1e-11 && !ctr.out; t /= 8) {
      const y = go(t);
      if (y && y !== 'past' && y.at.f < best()) { got = y; break; }
    }
    // (one past any size, with nothing holding it but an error in the cells)
    if (!got && at.f < -1e30 * far) return { x, at, end: 'unbounded' };
    if (!got) return { x, at, end: b.off <= 1e-3 * Math.max(near, 1e-4 * far) ? 'optimal' : 'converged' };
    // longer for as long as that pays, ever faster (a straight line, or one with no end)
    let more = 2, end = NaN;
    for (let k = 0; k < 400 && !ctr.out; k++) {
      const y = go(t * more);
      if (y === 'past') return { x: got.x, at: got.at, end: 'unbounded' };
      if (!y || !(y.at.f < got.at.f)) { end = t * more; break; }
      // (one that only comes ever nearer to a value has no more to give)
      const gain = got.at.f - y.at.f, all = at.f - y.at.f;
      t *= more; got = y;
      if (gain <= 1e-9 * all) break;
      if (k > 20) more = Math.min(more * 2, 1e8);
      // (as far as a bound, or a limit, lets it)
      if (y.x.every((v, j) => (d[j] < 0 ? v === p.lower[j] : d[j] > 0 ? v === p.upper[j] : true))) break;
    }
    // then between the last length that paid and the first that didn't
    for (let k = 0, lo = t / more, hi = end; k < 24 && Number.isFinite(hi) && !ctr.out && hi - lo > 1e-6 * hi; k++) {
      const right = hi - t > t - lo, m = right ? t + 0.382 * (hi - t) : t - 0.382 * (t - lo);
      const y = go(m);
      if (y && y !== 'past' && y.at.f < got.at.f) { if (right) lo = t; else hi = t; t = m; got = y; } else if (right) hi = m; else lo = m;
    }
    was = d; wasHeld = key; wasOff = norm;
    x = got.x; at = got.at;
  }
  return { x, at, end: 'limit' };
}
