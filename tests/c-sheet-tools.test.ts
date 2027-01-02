// @vitest-environment jsdom
//
// Solver, Goal Seek and Flash Fill on textbook problems whose answers are known in closed form.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { defaultModel, solve, type Problem, type SolverRel } from '../src/sheet/solver';
import { runSolver } from '../src/sheet/solver-sheet';
import { goalSeek } from '../src/sheet/what-if';
import { flashFill } from '../src/sheet/flash-fill';
import { rig, stubBrowser } from './review-batch12-harness';

interface Model { x0: number[]; rel?: SolverRel[]; f: (x: number[]) => number; g?: (x: number[]) => number[]; upper?: number; lower?: number; whole?: boolean; within?: number }

const run = ({ x0, rel = [], f, g = () => [], upper = Infinity, lower = 0, whole = false, within = 0 }: Model) => {
  const each = <T,>(v: T) => x0.map(() => v);
  const p: Problem = {
    n: x0.length, x0, lower: each(lower), upper: each(upper), integer: each(whole), allDifferent: [],
    limits: rel.map((r) => ({ rel: r as '<=' | '=' | '>=' })),
    evaluate: (x) => ({ f: f(x), g: g(x) }),
    precision: 1e-6, intTolerance: within, convergence: 1e-4, deadline: Date.now() + 30000, maxEvaluations: 200000, population: 100, seed: 1,
  };
  return solve(p, 'grg');
};
const product = (x: number[]) => x[0] * x[1] * x[2];
const faces = (x: number[]) => 2 * (x[0] * x[1] + x[1] * x[2] + x[0] * x[2]);

describe('Solver (GRG Nonlinear) where the objective or a limit is a product of the variables', () => {
  const starts = [[10, 10, 10], [1, 1, 1], [20, 10, 10], [2, 3, 4], [30, 1, 1], [18, 18, 18]];

  // Hock and Schittkowski, Test Examples for Nonlinear Programming Codes (1981), problem 37: −3456 at (24, 12, 12)
  it.each(starts)('finds the largest parcel, from %d × %d × %d', (...x0) => {
    const r = run({ x0, upper: 42, rel: ['<='], f: (x) => -product(x), g: (x) => [x[0] + 2 * x[1] + 2 * x[2] - 72] });
    expect(r.status).toBe('optimal');
    expect(r.f).toBeCloseTo(-3456, 1);
    expect(r.x[0]).toBeCloseTo(24, 1);
  });

  // (no source needed: of all boxes with a given surface the cube holds most, 6 · 10² = 600 and 10³ = 1000)
  it.each(starts)('finds the cube for a surface of 600 and for a volume of 1000, from %d × %d × %d', (...x0) => {
    const most = run({ x0, rel: ['<='], f: (x) => -product(x), g: (x) => [faces(x) - 600] });
    expect([most.status, Math.round(-most.f * 100) / 100]).toEqual(['optimal', 1000]);
    const least = run({ x0, rel: ['='], f: faces, g: (x) => [product(x) - 1000] });
    expect([least.status, Math.round(least.f * 100) / 100]).toEqual(['optimal', 600]);
  });

  // (no source needed: a can of least surface is as high as it is wide, V = 2πr³)
  it.each([[1, 1], [3, 10], [10, 1]])('finds the can of least surface, from %d and %d', (...x0) => {
    const r = run({ x0, rel: ['='], f: (x) => 2 * Math.PI * x[0] * (x[0] + x[1]), g: (x) => [Math.PI * x[0] ** 2 * x[1] - 355] });
    expect(r.status).toBe('optimal');
    expect(r.x[0]).toBeCloseTo(Math.cbrt(355 / (2 * Math.PI)), 2);
    expect(r.x[1]).toBeCloseTo(2 * r.x[0], 2);
  });

  it('finds the largest box with whole-number sides', () => {
    const best = { v: 0 };
    for (let a = 0; a <= 50; a++) for (let b = 0; b <= 50; b++) for (let c = 0; c <= 50; c++) if (3 * a + 4 * b + 5 * c <= 90) best.v = Math.max(best.v, a * b * c);
    const r = run({ x0: [1, 1, 1], upper: 50, whole: true, rel: ['<='], f: (x) => -product(x), g: (x) => [3 * x[0] + 4 * x[1] + 5 * x[2] - 90] });
    expect([r.status, -r.f]).toEqual(['optimal', best.v]);
  });

  it.each([[0, 0, 0], [1, 0, 0]])('finds the largest parcel from empty cells, %d, %d and %d', (...x0) => {
    const r = run({ x0, upper: 42, rel: ['<='], f: (x) => -product(x), g: (x) => [x[0] + 2 * x[1] + 2 * x[2] - 72] });
    expect([r.status, Math.round(r.f)]).toEqual(['optimal', -3456]);
  });

  // (no source needed: (150/3)³ / (2 · 4.4 · 6.7) = 2120 is the most without whole numbers)
  it('finds a large whole-number box where only a branch falls to 0', () => {
    const r = run({ x0: [52.9, 30.8, 27.3], upper: 50, whole: true, rel: ['<='], f: (x) => -product(x), g: (x) => [2 * x[0] + 4.4 * x[1] + 6.7 * x[2] - 150] });
    expect(r.status).toBe('optimal');
    expect(-r.f).toBeGreaterThan(2000);
    expect(-r.f).toBeLessThanOrEqual(2120);
  });

  it('keeps a right answer of very small numbers, and sees a small slope beside a large one', () => {
    // (no source needed: the root of x² + 1e-8 x − 2.5e-11, then 50000 · 2 + 15 · 15)
    const acid = run({ x0: [0], rel: ['='], f: (x) => x[0], g: (x) => [x[0] ** 2 - 1e-8 * (0.0025 - x[0])] });
    expect([acid.status, acid.x[0].toPrecision(4)]).toEqual(['optimal', ((-1e-8 + Math.sqrt(1e-16 + 1e-10)) / 2).toPrecision(4)]);
    const both = run({ x0: [0, 0, 0], rel: ['<=', '<='], f: (x) => -(50000 * x[2] + x[0] * x[1]), g: (x) => [x[0] + x[1] - 30, x[2] - 2] });
    expect([both.status, Math.round(-both.f)]).toEqual(['optimal', 100225]);
  });

  it('takes no zeros for a small product, and leaves limits that are set as constraints', () => {
    // (no source needed: a product of 5e-6 is not 0; the largest parcel again)
    for (const lower of [0, -Infinity]) {
      const small = run({ x0: [0, 0], lower, rel: ['='], f: () => 0, g: (x) => [x[0] * x[1] - 5e-6] });
      expect(small.status).toBe('optimal');
      expect(Math.abs(small.x[0] * small.x[1] - 5e-6)).toBeLessThanOrEqual(1e-6);
    }
    for (const x0 of [[0, 0, 0], [1, 1, 1], [0, 1, 0]]) {
      const r = run({ x0, lower: -Infinity, rel: ['<=', '>=', '>=', '>='], f: (x) => -product(x), g: (x) => [x[0] + 2 * x[1] + 2 * x[2] - 72, ...x] });
      expect([r.status, Math.round(r.f)]).toEqual(['optimal', -3456]);
      const large = run({ x0, rel: ['<='], f: (x) => 1e9 - product(x), g: (x) => [x[0] + 2 * x[1] + 2 * x[2] - 72] });
      expect([large.status, Math.round(1e9 - large.f)]).toEqual(['optimal', 3456]);
    }
  });

  it('does not search a straight whole-number model twice, which would take it to its limit', () => {
    // (no source needed: every whole number from 0 to 3 is tried)
    const dot = (a: number[], x: number[]) => a.reduce((t, v, j) => t + v * x[j], 0);
    const gain = [24, 2, 30, 19, 28, 1, 11], use = [[20, 9, 13, 12, 13, 17, 11], [20, 10, 4, 16, 11, 20, 1], [5, 4, 18, 17, 8, 14, 16]], have = [103, 69, 55];
    let best = 0;
    for (let k = 0; k < 4 ** 7; k++) {
      const x = gain.map((_, j) => Math.floor(k / 4 ** j) % 4);
      if (use.every((u, i) => dot(u, x) <= have[i])) best = Math.max(best, dot(gain, x));
    }
    const r = run({ x0: gain.map(() => 0), upper: 3, whole: true, rel: ['<=', '<=', '<='], f: (x) => -dot(gain, x), g: (x) => use.map((u, i) => dot(u, x) - have[i]) });
    expect([r.status, Math.round(-r.f * 1e6) / 1e6]).toEqual(['optimal', best]);
  });

  it('claims no more than a search from one start can know, and keeps a small limit', () => {
    // (no source needed: two equal numbers of product 5e-6 have the least sum)
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('data', () => { s.setInput(0, 2, '=A1+B1'); s.setInput(0, 3, '=A1*B1'); });
    const r = runSolver(wb, s, { ...defaultModel(), objective: 'C1', goal: 'min', vars: 'A1:B1', constraints: [{ lhs: 'D1', rel: '>=', rhs: '0.000005' }] });
    if (typeof r === 'string') throw new Error(r);
    expect(r.result.x[0] * r.result.x[1]).toBeGreaterThanOrEqual(4e-6 - 1e-12);
    expect(r.message).toMatch(/best one found from these starting values/);
    expect(r.message).not.toMatch(/optimality/);
  });

  it('keeps a whole-number answer where a limit is in the millions', () => {
    // (no source needed: 3 · 544945 + 2 · 7747388, which meets the limit to the last figure)
    const r = run({ x0: [0, 0, 0], whole: true, within: 0.01, rel: ['=', '<='], f: (x) => -(3 * x[0] + 2 * x[1]), g: (x) => [1.52 * x[0] + 1.3 * x[1] + 1.65 * x[2] - 10900000, x[0] - 545000] });
    expect(r.status).toBe('optimal');
    expect(-r.f).toBeGreaterThanOrEqual(3 * 544945 + 2 * 7747388);
  });

  it('searches a branch of a whole-number model again too', () => {
    // (no source needed: every whole number from 0 to 15 is tried)
    const sums = (x: number[]) => [7 * x[0] + 9 * x[1] + 6 * x[2] - 49, 3 * x[0] + 4 * x[1] + x[2] - 57];
    let best = 0;
    for (let a = 0; a <= 15; a++) for (let b = 0; b <= 15; b++) for (let c = 0; c <= 15; c++) if (sums([a, b, c]).every((v) => v <= 0)) best = Math.max(best, a * b * c);
    const r = run({ x0: [3, 3, 3], upper: 15, whole: true, rel: ['<=', '<='], f: (x) => -product(x), g: sums });
    expect([r.status, -r.f]).toEqual(['optimal', best]);
  });

  it.each([[0, 0, 0], [1, 1, 1], [0, 1, 0], [100, 1, 1]])('finds large boxes, and with bounds far off, from %d, %d and %d', (...x0) => {
    // (no source needed: the cube of surface 5400 has sides of 30)
    const big = run({ x0, rel: ['<='], f: (x) => -product(x), g: (x) => [faces(x) - 5400] });
    expect([big.status, Math.round(big.f / 10)]).toEqual(['optimal', -2700]);
    for (const upper of [200, 1000, 1e5]) {
      const r = run({ x0, upper, rel: ['<='], f: (x) => -product(x), g: (x) => [x[0] + 2 * x[1] + 2 * x[2] - 72] });
      expect([r.status, Math.round(r.f)], String(upper)).toEqual(['optimal', -3456]);
    }
  });

  it('finds it with a large constant in the objective, and where the formula gives an error a short way off the start', () => {
    for (const c of [1e6, 1e9]) {
      const r = run({ x0: [0, 0, 0], upper: 42, rel: ['<='], f: (x) => c - product(x), g: (x) => [x[0] + 2 * x[1] + 2 * x[2] - 72] });
      expect(Math.round(r.f - c)).toBe(-3456);
    }
    // (no source needed: x·y·√(a − x − y) is largest at x = y = 2a/5)
    const r = run({ x0: [0, 0], f: (x) => -x[0] * x[1] * Math.sqrt(0.1 - x[0] - x[1]) });
    expect(r.status).toBe('optimal');
    expect(r.x[0]).toBeCloseTo(0.04, 3);
  });

  it('finds the best whole numbers of a knapsack as before', () => {
    const v = [10, 13, 7, 8, 9, 4], w = [5, 7, 4, 3, 5, 2];
    const sum = (a: number[], x: number[]) => a.reduce((t, c, j) => t + c * x[j], 0);
    let best = 0;
    for (let k = 0; k < 64; k++) { const x = v.map((_, j) => (k >> j) & 1); if (sum(w, x) <= 9) best = Math.max(best, sum(v, x)); }
    const r = run({ x0: v.map(() => 0), upper: 1, whole: true, rel: ['<='], f: (x) => -sum(v, x), g: (x) => [sum(w, x) - 9] });
    expect([r.status, Math.round(-r.f)]).toEqual(['optimal', best]);
  });

  it('still says so when no values keep the limits', () => {
    expect(run({ x0: [1, 1, 1], rel: ['<=', '>='], f: product, g: (x) => [x[0] + x[1] + x[2] - 5, x[0] + x[1] + x[2] - 9] }).status).toBe('infeasible');
  });
});

describe('Goal Seek on formulas that give no number below 0', () => {
  // (no source needed: pH = −log₁₀[H⁺], the definition)
  it.each([0.1, 1, 0.01, 1e-7])('finds the H⁺ concentration of pH 4.5, from %d', (x0) => {
    const r = goalSeek((x) => -Math.log10(x), 4.5, x0);
    expect(r.found).toBe(true);
    expect(Math.abs(r.x / 10 ** -4.5 - 1)).toBeLessThan(0.01);
  });

  it('finds a square root\'s number, a Henderson–Hasselbalch ratio and a rate constant from a half-life', () => {
    expect(goalSeek((x) => Math.sqrt(x), 0.05, 1)).toMatchObject({ found: true, x: expect.closeTo(0.0025, 4) });
    // (acetic acid: pKa 4.76, CRC Handbook of Chemistry and Physics)
    expect(goalSeek((x) => 4.76 + Math.log10(x), 5.2, 10)).toMatchObject({ found: true, x: expect.closeTo(10 ** 0.44, 1) });
    expect(goalSeek((x) => Math.log(2) / x, 30, 1)).toMatchObject({ found: true, x: expect.closeTo(Math.log(2) / 30, 4) });
  });

  it('still finds what long steps found', () => {
    const f = (x: number) => x ** 3 - 6 * x * x + 4 * x;
    const r = goalSeek(f, 1, 1);
    expect(r.found).toBe(true);
    expect(f(r.x)).toBeCloseTo(1, 2);
  });

  it('gives the nearest it came where it finds nothing', () => {
    const f = (x: number) => Math.log(2) / x, tried: number[] = [];
    const r = goalSeek((x) => { const y = f(x); tried.push(Math.abs(y - 1e9)); return y; }, 1e9, 10);
    expect(r.found).toBe(false);
    expect(Math.abs(r.y - 1e9)).toBe(Math.min(...tried));
  });

  it('works from the sheet: =-LOG10(A1) to 4.5', () => {
    const wb = new Workbook(), s = wb.sheets[0];
    wb.edit('set', () => { s.setInput(0, 0, '0.1'); s.setInput(0, 1, '=-LOG10(A1)'); });
    const r = goalSeek((x) => { const [v] = wb.whatIf([{ s, key: 0, value: x }], () => [s.value(0, 1)]); return typeof v === 'number' ? v : NaN; }, 4.5, 0.1);
    expect(r.found).toBe(true);
  });
});

describe('Flash Fill from one example', () => {
  const fill = (row: string[], out: string, rows: string[][]) => flashFill([{ row, out }], rows)?.values ?? null;

  it('takes what is in brackets, whatever number of words comes before', () => {
    // CAS numbers: PubChem CID 241, 1140 and 176
    expect(fill(['Benzene (71-43-2)'], '71-43-2', [['Toluene (108-88-3)'], ['Acetic acid (64-19-7)']])).toEqual(['108-88-3', '64-19-7']);
    expect(fill(['Smith, J. (2020)'], '2020', [['Roe, B. (2022).']])).toEqual(['2022']);
    expect(fill(['Yield: (85%)'], '85%', [['Yield: 72%']])).toEqual(['72%']);
    // (all that stands in the brackets, or nothing)
    expect(fill(['HCl (1 M)'], '1 M', [['Acetic acid (2 M)'], ['Nitric acid (about 2 M)']])).toEqual(['2 M', null]);
    expect(fill(['Benzene (71-43-2)'], '71-43-2', [['Acetic acid (2 M)'], ['Acetic acid (64-19-7)']])).toEqual([null, '64-19-7']);
    // (a name with no number has none to give)
    expect(fill(['Benzene (71-43-2)'], '71-43-2', [['Sodium chloride'], ['Acetic acid (64-19-7)']])).toEqual([null, '64-19-7']);
  });

  it('leaves a sign, a decimal point, a charge and an inner bracket where they are', () => {
    expect(fill(['lot (3.5)'], '3.5', [['my lot (-12.5)'], ['lot (.75)']])).toEqual(['-12.5', '.75']);
    expect(fill(['ion (Na)'], 'Na', [['the ion (Cl-)']])).toEqual(['Cl-']);
    expect(fill(['water (H2O)'], 'H2O', [['slaked lime (Ca(OH)2)'], ['rust (Fe(III))'], ['a salt (K3[Fe(CN)6]),']])).toEqual(['Ca(OH)2', 'Fe(III)', 'K3[Fe(CN)6]']);
    expect(fill(['use (S)-BINAP, 1 g'], '(S)-BINAP', [['use (R)-BINAP, 2 g']])).toEqual(['(R)-BINAP']);
  });

  it('puts no number together from the first figure of another', () => {
    expect(fill(['5551234567'], '(555) 123-4567', [['4449876543']])).toBeNull();
    expect(fill(['1234567890'], '(123) 456-7890', [['9876543210']])).toBeNull();
    expect(fill(['555 1234567'], '(555) 123-4567', [['444 9876543']])).toBeNull();
    expect(fill(['555 1234567'], '(555) 123-4567', [['44 12']])).toBeNull();
    expect(fill(['5551234'], '555-1234', [['5559876']])).toBeNull();
    const same = { row: ['1234567890'], out: '(123) 456-7890' };
    expect(flashFill([same, { ...same }], [['9876543210']])).toBeNull();
  });

  it('never cuts a number: its sign, decimal point and thousands commas are part of it', () => {
    expect(fill(['A (5.0)'], '5', [['B (-3.5)'], ['C (0.8)']])).toBeNull();
    expect(fill(['A (5.0)'], '5.0', [['B (-3.5)'], ['C (0.8)']])).toEqual(['-3.5', '0.8']);
    expect(fill(['T (25°C)'], '25', [['T (-78°C)'], ['T (30°C)']])?.[0]).not.toBe('78');
    expect(fill(['Run 1: 12,500'], '12,500', [['Run 2: 9,800']])).toEqual(['9,800']);
    expect(fill(['Room 512'], 'Floor 5', [['Room 768']])).toBeNull();
    expect(fill(['181.531-Bravo'], '181BRAVO', [['hotel.alpha-Oscar']])).toBeNull();
    // (a figure typed beside a number that it happens to share figures with is fixed text)
    expect(fill(['Sample 2031'], '20-2031', [['Sample 2045']])).toEqual(['20-2045']);
  });

  it('takes the parts between dots and hyphens, and keeps typed letters as typed', () => {
    expect(fill(['12.05.2024'], '2024', [['03.11.2025']])).toEqual(['2025']);
    expect(fill(['v1.2.3'], '12', [['v4.5.6']])).toEqual(['45']);
    expect(fill(['Eve Ito'], 'eve@example.com', [['Ivan Sato']])).toEqual(['ivan@example.com']);
  });

  describe('in the sheet', () => {
    beforeEach(stubBrowser);
    afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });
    it('keeps a code as text where the examples are text, though it could be a date', () => {
      const t = rig(), s = t.wb.sheet;
      t.wb.edit('data', () => { ['Red (71-43-2)', 'Blue (2031-04-5)'].forEach((x, r) => s.setInput(r, 0, x)); s.setInput(0, 1, '71-43-2'); });
      t.mode.view.select({ r1: 1, c1: 1, r2: 1, c2: 1 }, { r: 1, c: 1 });
      (t.priv.data as { flashFill(): void }).flashFill();
      expect(s.value(1, 1)).toBe('2031-04-5');
    });
  });
});
