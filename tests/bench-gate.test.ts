// The speed check on pull requests (scripts/bench-gate.mjs): besides the 40% step against the base
// branch, each measure has a budget (standing rule R6), set from its time on a typical Checks machine
// (TYPICAL_MS) and scaled to how fast the machine ran the base branch.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
// @ts-expect-error (a plain JavaScript module of the scripts)
import { ALLOWANCE, ALLOWANCES, BENCH_FILE_HASH, BUDGET_FLOOR_MS, FACTOR_RANGE, INSTANT_MS, STEP_LIMITS, TYPICAL_MS, budgetsFor, machineFactor, measures, overBudget, slowerThanBase } from '../scripts/bench-gate.mjs';

const TYPICAL = TYPICAL_MS as Record<string, number>;
const scaled = (by: number) => Object.fromEntries(Object.entries(TYPICAL).map(([k, t]) => [k, t * by]));

describe('speed reports', () => {
  it('reads the same measures from Vitest 5 and from Vitest 4, which the branch merged into may still have', () => {
    const four = { files: [{ groups: [{ fullName: 'bench/core.bench.ts > a group', benchmarks: [{ name: 'save', min: 2, mean: 3 }] }] }] };
    const five = { testResults: [{ assertionResults: [{ title: 'a group', benchmarks: [{ name: 'a group > a group', tasks: [{ name: 'save', latency: { min: 2, mean: 3 } }] }] }, { title: 'no benchmarks' }] }] };
    for (const report of [four, five]) expect(measures(report)).toEqual([{ group: 'a group', name: 'save', min: 2, mean: 3 }]);
  });
});

describe('speed budgets', () => {
  it('fails a measure over its budget, and one whose measure is gone', () => {
    const budgets = budgetsFor(1);
    const k = Object.keys(TYPICAL).find((m) => TYPICAL[m] >= 100)!;
    const head = scaled(1);
    expect(overBudget(head, budgets)).toEqual([]);
    const over = budgets[k] + BUDGET_FLOOR_MS + 1;
    expect(overBudget({ ...head, [k]: over }, budgets)).toEqual([{ k, now: over, budget: budgets[k] }]);
    // (over by less than the floor is jitter)
    expect(overBudget({ ...head, [k]: budgets[k] + BUDGET_FLOOR_MS - 1 }, budgets)).toEqual([]);
    const { [k]: _, ...gone } = head;
    expect(overBudget(gone, budgets)).toEqual([{ k, now: undefined, budget: budgets[k] }]);
    // (a measure that came out as no number fails rather than passing)
    expect(overBudget({ ...head, [k]: NaN }, budgets).map((o: { k: string }) => o.k)).toEqual([k]);
  });

  it('sets each budget from the typical time, 40% over, never under the instant floor', () => {
    const b = budgetsFor(1);
    for (const [k, t] of Object.entries(TYPICAL)) expect(b[k]).toBeCloseTo(Math.max(INSTANT_MS, t * ((ALLOWANCES as Record<string, number>)[k] ?? ALLOWANCE)));
    expect(ALLOWANCE).toBe(1.4);
    // (a machine 1.3 times slower gets budgets 1.3 times longer, except the instant floor)
    const slow = budgetsFor(1.3);
    for (const [k, t] of Object.entries(TYPICAL)) if (t * ALLOWANCE >= INSTANT_MS) expect(slow[k]).toBeCloseTo(b[k] * 1.3);
  });

  it('reads how fast the machine is from the base branch, so a slow machine does not fail the budgets', () => {
    expect(machineFactor(scaled(1)).factor).toBeCloseTo(1);
    // (the slowest Checks machines ran about 1.3 times as long as a typical one: the base branch as slow as the pull request)
    const m = machineFactor(scaled(1.3));
    expect(m.factor).toBeCloseTo(1.3);
    expect(overBudget(scaled(1.3 * 1.2), budgetsFor(m.factor))).toEqual([]);
    // (the fastest ran about 0.67 times as long, and there a 50% creep fails)
    const fast = machineFactor(scaled(0.67)).factor, k = 'big drawing (2,000 structures, 14,000 atoms) / Clean Up checks every structure (2,000 structures)';
    expect(overBudget({ ...scaled(0.67), [k]: TYPICAL[k] * 0.67 * 1.5 }, budgetsFor(fast)).map((o: { k: string }) => o.k)).toEqual([k]);
  });

  it('keeps a slowdown shared by half the measures from passing as a slower machine', () => {
    const big = Object.keys(TYPICAL).filter((k) => TYPICAL[k] >= INSTANT_MS);
    // (measures with more room in ALLOWANCES slow down too, but within their room)
    const half = big.slice(0, Math.ceil(big.length / 2)), caught = half.filter((k) => !(k in ALLOWANCES));
    const base = { ...scaled(1), ...Object.fromEntries(half.map((k) => [k, TYPICAL[k] * 1.6])) };
    const m = machineFactor(base);
    expect(m.factor).toBeCloseTo(1);
    expect(overBudget(base, budgetsFor(m.factor)).map((o: { k: string }) => o.k).sort()).toEqual([...caught].sort());
    expect(caught.length).toBeGreaterThan(half.length / 2);
  });

  it('has typical times for the benchmarks as they are (a changed workload needs a look at its typical time)', () => {
    const hash = createHash('sha256').update(readFileSync('bench/core.bench.ts', 'utf8').replace(/\r\n/g, '\n')).digest('hex');
    expect(hash, 'bench/core.bench.ts changed: check TYPICAL_MS for each measure whose work changed (the "typical" column of the speed job), then set BENCH_FILE_HASH in scripts/bench-gate.mjs to this hash').toBe(BENCH_FILE_HASH);
  });

  it('gives the instant floor no extra jitter allowance', () => {
    const k = Object.keys(TYPICAL).find((m) => TYPICAL[m] < 5)!;
    const b = budgetsFor(1);
    expect(b[k]).toBe(INSTANT_MS);
    expect(overBudget({ ...scaled(1), [k]: INSTANT_MS + 1 }, b).map((o: { k: string }) => o.k)).toEqual([k]);
  });

  it('keeps a measure that crept up on the base branch from stretching its own budget', () => {
    // (the middle measure is taken: two measures twice as slow hardly move it)
    const big = Object.keys(TYPICAL).filter((k) => TYPICAL[k] >= INSTANT_MS);
    const base = { ...scaled(1), [big[0]]: TYPICAL[big[0]] * 2, [big[1]]: TYPICAL[big[1]] * 2 };
    const m = machineFactor(base);
    expect(m.factor).toBeLessThan(1.05);
    expect(overBudget(base, budgetsFor(m.factor)).map((o: { k: string }) => o.k).sort()).toEqual([big[0], big[1]].sort());
  });

  it('counts only measures of INSTANT_MS or more towards the machine factor', () => {
    const tiny = Object.keys(TYPICAL).filter((k) => TYPICAL[k] < INSTANT_MS);
    expect(tiny.length).toBeGreaterThan(0);
    // (tiny measures 10 times slower: jitter of a few ms on a 2 ms measure)
    expect(machineFactor({ ...scaled(1), ...Object.fromEntries(tiny.map((k) => [k, TYPICAL[k] * 10])) }).factor).toBeCloseTo(1);
  });

  it('keeps the factor inside the range the Checks machines have shown', () => {
    expect(machineFactor(scaled(3))).toMatchObject({ factor: FACTOR_RANGE[1], raw: expect.closeTo(3) });
    expect(machineFactor(scaled(0.2)).factor).toBe(FACTOR_RANGE[0]);
    // (a base branch that got 3 times slower everywhere still fails: the budgets stop following)
    expect(overBudget(scaled(3), budgetsFor(machineFactor(scaled(3)).factor)).length).toBeGreaterThan(5);
  });

  it('does not scale the budgets when the base branch gave too few measures', () => {
    const [a, b] = Object.keys(TYPICAL).filter((k) => TYPICAL[k] >= INSTANT_MS);
    expect(machineFactor({ [a]: TYPICAL[a] * 1.3, [b]: TYPICAL[b] * 1.3 }).factor).toBe(1);
    expect(machineFactor({}).factor).toBe(1);
    // (measures that came out as no number, zero or less are left out, not counted as fast)
    expect(machineFactor({ ...scaled(1.2), [a]: NaN, [b]: 0 }).factor).toBeCloseTo(1.2);
  });

  it('names only measures that bench/core.bench.ts has', () => {
    const src = readFileSync('bench/core.bench.ts', 'utf8');
    const missing = Object.keys(TYPICAL).filter((k) => {
      const [group, name] = k.split(' / ');
      return !src.includes(`group('${group}'`) || !src.includes(`bench('${name}'`);
    });
    expect(missing, 'typical times in scripts/bench-gate.mjs TYPICAL_MS with no measure of that name').toEqual([]);
  });

  it('gives every measure of bench/core.bench.ts a typical time', () => {
    // (a measure without one could double over a few pull requests, each under the 40% step)
    const measures: string[] = [];
    let group = '';
    for (const line of readFileSync('bench/core.bench.ts', 'utf8').split('\n')) {
      const d = line.match(/^group\('([^']+)'/);
      if (d) group = d[1];
      const b = line.match(/^\s*bench\('([^']+)'/);
      if (b) measures.push(`${group} / ${b[1]}`);
    }
    // (every bench( call was read: one written another way, such as bench("…") or bench.skip(, would be missed above)
    const calls = readFileSync('bench/core.bench.ts', 'utf8').match(/\bbench(\.\w+)?\(/g) ?? [];
    expect(measures.length).toBe(calls.length);
    expect(measures.filter((k) => !(k in TYPICAL)), 'add these to TYPICAL_MS in scripts/bench-gate.mjs (the "typical" column of the speed job)').toEqual([]);
  });
});

describe('the step between the base branch and a pull request', () => {
  it('fails a measure more than 40% slower, ignoring under 10 ms', () => {
    expect(slowerThanBase('drawing (1,000 rings, 6,000 atoms) / open CDXML', 300, 430)).toBe(true);
    expect(slowerThanBase('drawing (1,000 rings, 6,000 atoms) / open CDXML', 300, 410)).toBe(false);
    expect(slowerThanBase('x', 2, 5)).toBe(false);
  });

  it('gives the two-speed .pptx save a higher step, and only that measure', () => {
    const k = 'slides (100 slides) / save .pptx';
    expect(Object.keys(STEP_LIMITS)).toEqual([k]);
    expect(slowerThanBase(k, 320, 640)).toBe(false); // the usual flip between its two speeds
    expect(slowerThanBase(k, 320, 900)).toBe(true);
    expect(k in TYPICAL).toBe(true); // a real slowdown still meets the budget
  });
});
