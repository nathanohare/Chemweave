// Solver's GRG Nonlinear engine and Goal Seek: an answer is only called found
// when it is one, whatever the size of the numbers. Every expected value is worked out by hand in
// the comment beside it.

import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { solve, type Problem, type SolverModel } from '../src/sheet/solver';
import { runSolver } from '../src/sheet/solver-sheet';
import { goalSeek } from '../src/sheet/what-if';

function solveOn(cells: Record<string, string>, over: Partial<SolverModel>) {
  const wb = new Workbook();
  const s = wb.sheets[0];
  wb.edit('set', () => {
    for (const [ref, v] of Object.entries(cells)) {
      const m = /^([A-Z])(\d+)$/.exec(ref)!;
      s.setInput(Number(m[2]) - 1, m[1].charCodeAt(0) - 65, v);
    }
  });
  const run = runSolver(wb, s, { objective: '=$C$1', goal: 'min', vars: '=$A$1', constraints: [], nonNegative: true, engine: 'grg', ...over });
  if (typeof run === 'string') throw new Error(run);
  return run;
}

const problem = (f: (x: number[]) => number, x0: number[], over: Partial<Problem> = {}): Problem => ({
  n: x0.length, x0, lower: x0.map(() => -Infinity), upper: x0.map(() => Infinity), integer: x0.map(() => false), allDifferent: [], limits: [],
  evaluate: (x) => ({ f: f(x), g: [] }), precision: 1e-6, intTolerance: 0.01, convergence: 1e-4, deadline: Infinity, maxEvaluations: 200000, population: 100, seed: 1, ...over,
});

describe('GRG Nonlinear reaches the answer whatever the size of the model', () => {
  it('a squared distance from an empty cell', () => {
    // (A1 − 5000)² is least, 0, at 5000
    for (const at of [5000, 5e6, 5e9]) {
      const run = solveOn({ C1: `=(A1-${at})^2` }, {});
      expect(run.result.status).toBe('optimal');
      expect(run.result.x[0] / at).toBeCloseTo(1, 6);
    }
  });

  it('a linear objective goes all the way to its limit', () => {
    // 4·20000 = 80000, by a bound on the cell and by a limit on a formula; 2·50000 = 100000
    const bound = solveOn({ A1: '100', C1: '=4*A1' }, { goal: 'max', constraints: [{ lhs: '=$A$1', rel: '<=', rhs: '20000' }] });
    expect(bound.result.x[0]).toBeCloseTo(20000, 3);
    const row = solveOn({ A1: '100', B1: '=2*A1', C1: '=A1' }, { goal: 'max', constraints: [{ lhs: '=$B$1', rel: '<=', rhs: '100000' }] });
    expect(row.result.x[0]).toBeCloseTo(50000, 3);
    // 30x + 50y with x + 2y ≤ 14000, x − y ≤ 2000: the two limits meet at x = 6000, y = 4000
    const two = solveOn({ B1: '=A1+2*A2', B2: '=A1-A2', C1: '=30*A1+50*A2' }, {
      goal: 'max', vars: '=$A$1:$A$2', constraints: [{ lhs: '=$B$1', rel: '<=', rhs: '14000' }, { lhs: '=$B$2', rel: '<=', rhs: '2000' }],
    });
    expect(two.result.status).toBe('optimal');
    expect(two.result.x[0]).toBeCloseTo(6000, 2);
    expect(two.result.x[1]).toBeCloseTo(4000, 2);
  });

  it('a least-squares slope and intercept of large numbers', () => {
    // y = 20800·x + 50000 exactly, x = 1 … 5
    const cells: Record<string, string> = {};
    for (let i = 1; i <= 5; i++) { cells[`D${i}`] = String(i); cells[`E${i}`] = String(20800 * i + 50000); cells[`F${i}`] = `=(E${i}-$A$1*D${i}-$A$2)^2`; }
    const run = solveOn({ ...cells, C1: '=SUM(F1:F5)' }, { vars: '=$A$1:$A$2' });
    expect(run.result.status).toBe('optimal');
    expect(run.result.x[0]).toBeCloseTo(20800, 2);
    expect(run.result.x[1]).toBeCloseTo(50000, 2);
  });

  it('a small rate constant', () => {
    // decay with k = 0.00003, from a start of 0
    const ts = [0, 1e3, 1e4, 1e5];
    const r = solve(problem(([k]) => ts.reduce((t, x) => t + (Math.exp(-3e-5 * x) - Math.exp(-k * x)) ** 2, 0), [0]), 'grg');
    expect(r.status).toBe('optimal');
    expect(r.x[0] / 3e-5).toBeCloseTo(1, 5);
  });

  it('limits that do not hold the answer back leave it alone, and equal ones hold', () => {
    const free = solveOn({ B1: '=2*A1', C1: '=(A1-5)^2' }, { constraints: [{ lhs: '=$B$1', rel: '<=', rhs: '100000' }] });
    expect(free.result.x[0]).toBeCloseTo(5, 5);
    // x² + 2y² with x + y = 3000: 2x = 4y, so x = 2000, y = 1000
    const eq = solveOn({ A1: '100', A2: '100', B1: '=A1+A2', C1: '=A1^2+2*A2^2' }, { vars: '=$A$1:$A$2', constraints: [{ lhs: '=$B$1', rel: '=', rhs: '3000' }] });
    expect(eq.result.x[0]).toBeCloseTo(2000, 2);
    expect(eq.result.x[1]).toBeCloseTo(1000, 2);
    // x³ grows faster than any penalty, but 2x ≤ 20 still holds it at 10
    const cube = solveOn({ A1: '1', B1: '=2*A1', C1: '=A1^3' }, { goal: 'max', constraints: [{ lhs: '=$B$1', rel: '<=', rhs: '20' }] });
    expect(cube.result.x[0]).toBeCloseTo(10, 4);
  });
});

describe('GRG Nonlinear says when it has not converged', () => {
  // a valley that falls without end but ever more slowly: there is no least value to converge to
  const creep = ([x, y]: number[]) => 1 / (1 + Math.log(1 + Math.exp(Math.min(700, x)))) + 1e3 * (y - x * x) ** 2;

  it('a search cut short by its limit is never called converged', () => {
    const r = solve(problem(creep, [0, 0], { maxEvaluations: 60 }), 'grg');
    expect(r.status).toBe('limit');
    expect(r.x.every(Number.isFinite)).toBe(true);
  });

  it('a whole-number branch cut short makes the whole answer a limit, not the best', () => {
    const r = solve(problem(([x, y]) => (1 - x) ** 2 + 100 * (y - x * x) ** 2 + 0.5 * (x - 2.5) ** 2, [-1.2, 1], { integer: [true, true], maxEvaluations: 150 }), 'grg');
    expect(r.status).toBe('limit');
  });
});

describe('an answer along a limit', () => {
  // the point of the line x + y = s nearest to (a, b) is x = (s + a − b)/2, y = (s − a + b)/2
  it('is found on an equal limit of any size, from off it or on it', () => {
    for (const k of [1e-13, 1, 1e4]) for (const start of [{}, { A1: String(5e7 * k), A2: String(5e7 * k) }]) {
      const run = solveOn({ ...start, B1: '=A1+A2', C1: `=(A1-${2e7 * k})^2+(A2-${1e7 * k})^2` }, { vars: '=$A$1:$A$2', constraints: [{ lhs: '=$B$1', rel: '=', rhs: String(1e8 * k) }] });
      expect(run.result.status).toBe('optimal');
      expect(run.result.x[0] / (5.5e7 * k)).toBeCloseTo(1, 5);
      expect(run.result.x[1] / (4.5e7 * k)).toBeCloseTo(1, 5);
    }
  });

  it('is not called found where the objective runs on for ever along it', () => {
    // A1 = A2 with A1 as large as can be; −A1 as small as can be beside A2 = 5; −ln A1
    const equal = solveOn({ B1: '=A1-A2', C1: '=A1' }, { goal: 'max', vars: '=$A$1:$A$2', constraints: [{ lhs: '=$B$1', rel: '=', rhs: '0' }] });
    expect(equal.result.status).toBe('unbounded');
    const beside = solveOn({ C1: '=-A1', B1: '=A2' }, { vars: '=$A$1:$A$2', constraints: [{ lhs: '=$B$1', rel: '=', rhs: '5' }] });
    expect(beside.result.status).toBe('unbounded');
    expect(solveOn({ A1: '1', C1: '=-LN(A1)' }, {}).result.status).toBe('unbounded');
  });

  it('is reached by an objective that grows faster than any limit pushes', () => {
    // B1 = 2·A1 ≤ 20, ≤ 12, ≤ 200000: A1 = 10, 6, 100000
    for (const [f, most, x] of [['=EXP(A1)', 20, 10], ['=10^A1', 12, 6], ['=A1^4', 200000, 100000]] as const) {
      const run = solveOn({ A1: '1', B1: '=2*A1', C1: f }, { goal: 'max', constraints: [{ lhs: '=$B$1', rel: '<=', rhs: String(most) }] });
      expect(run.result.status).toBe('optimal');
      expect(run.result.x[0] / x).toBeCloseTo(1, 6);
    }
  });

  it('is found where a curved limit and an equal one meet', () => {
    // Hock and Schittkowski, Test Examples for Nonlinear Programming Codes (Springer, 1981), problem 71:
    // f = 17.0140173 at (1, 4.7429994, 3.8211503, 1.3794082)
    const p = problem((x) => x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2], [1, 5, 5, 1], { lower: [1, 1, 1, 1], upper: [5, 5, 5, 5], limits: [{ rel: '>=' }, { rel: '=' }] });
    const f = p.evaluate;
    const got = solve({ ...p, evaluate: (x) => ({ f: f(x).f, g: [x[0] * x[1] * x[2] * x[3] - 25, x.reduce((t, v) => t + v * v, 0) - 40] }) }, 'grg');
    expect(got.status).toBe('optimal');
    expect(got.f).toBeCloseTo(17.0140173, 5);
    expect(got.x[1]).toBeCloseTo(4.7429994, 3);
  });

  it('does not run off to a number past any use where the objective only levels off', () => {
    const run = solveOn({ A1: '1', C1: '=1/(1+A1^2)' }, {});
    expect(run.result.x[0]).toBeLessThan(1e30);
  });
});

describe('an objective with no limit', () => {
  it('is said not to converge, not to hold an error', () => {
    for (const [f, vars] of [['=2*A1+3*A2', '=$A$1:$A$2'], ['=A1+10', '=$A$1'], ['=A1^2+A1', '=$A$1'], ['=EXP(A1)', '=$A$1']]) {
      const run = solveOn({ C1: f }, { goal: 'max', vars });
      expect(run.result.status).toBe('unbounded');
      expect(run.message).toBe('The Objective Cell values do not converge.');
    }
    const down = solveOn({ C1: '=A1' }, { nonNegative: false });
    expect(down.result.status).toBe('unbounded');
  });

  it('an error in the objective at the start is still an error', () => {
    expect(solveOn({ C1: '=1/A1' }, {}).result.status).toBe('error');
  });
});

describe('Goal Seek with small numbers', () => {
  it('does not call the start a solution for a target of 0.0002', () => {
    // n = 0.0002 mol from m = 0.0002 · 180.16 g = 0.036032 g (aspirin, C9H8O4: 180.16 g/mol, PubChem CID 2244)
    const r = goalSeek((m) => m / 180.16, 0.0002, 0);
    expect(r.found).toBe(true);
    expect(r.x / 0.036032).toBeCloseTo(1, 2);
    // a target of 0 is judged by the size the formula starts at
    const z = goalSeek((x) => 1e-5 * (x - 4), 0, 1);
    expect(z.found).toBe(true);
    expect(z.x).toBeCloseTo(4, 2);
  });

  it('calls a start that is 0 but for rounding an answer, and one step of a rounded formula', () => {
    // 0.1·3·1 − 0.3 is 0; a balance reading in steps of 0.0016 comes to 0.4992 at the nearest to 0.5
    expect(goalSeek((x) => (x + x + x) * 0.1 - 0.3, 0, 1)).toMatchObject({ x: 1, found: true });
    expect(goalSeek((x) => 0.0016 * Math.round(x / 0.0016), 0.5, 0).found).toBe(true);
  });

  it('keeps to 0.001 for ordinary targets, and reaches very large ones', () => {
    const r = goalSeek((x) => x * x, 2, 1);
    expect(r.found).toBe(true);
    expect(Math.abs(r.y - 2)).toBeLessThanOrEqual(0.001);
    expect(goalSeek((x) => 3 * x, 6e17, 1).found).toBe(true);
    expect(goalSeek((x) => x * x + 1, 0, 1).found).toBe(false);
  });
});
