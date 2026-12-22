// The speed check (scripts/bench-gate.mjs) after one change makes a quarter of the measures faster: six of
// them save or open CDXML, and with their typical times left as they were, the machine reads as faster than
// it is and later pull requests fail for measures nobody touched. The pull request that makes the speed-up
// is asked for the new typical times; real slowdowns still fail.
import { describe, expect, it } from 'vitest';
// @ts-expect-error (a plain JavaScript module of the scripts)
import * as gate from '../scripts/bench-gate.mjs';

type Times = Record<string, number>;
const { ALLOWANCES, INSTANT_MS, budgetsFor, machineFactor, overBudget, slowerThanBase } = gate;
const TYPICAL = gate.TYPICAL_MS as Times;
const stale = (base: Times, head: Times, typical = TYPICAL): { k: string; typical: number }[] => gate.staleTypical(base, head, typical);

const big = Object.keys(TYPICAL).filter((k) => TYPICAL[k] >= INSTANT_MS);
const cdxml = big.filter((k) => k.includes('CDXML'));
const others = big.filter((k) => !cdxml.includes(k));
const scaled = (by: number, only: string[] = Object.keys(TYPICAL), rest = by): Times =>
  Object.fromEntries(Object.entries(TYPICAL).map(([k, t]) => [k, t * (only.includes(k) ? by : rest)]));
const failing = (base: Times, head: Times, typical = TYPICAL): string[] =>
  [...overBudget(head, budgetsFor(machineFactor(base, typical).factor, typical)).map((o: { k: string }) => o.k), ...Object.keys(head).filter((k) => slowerThanBase(k, base[k], head[k]))];
const withNew = (list: { k: string; typical: number }[]): Times => ({ ...TYPICAL, ...Object.fromEntries(list.map((x) => [x.k, x.typical])) });

describe('six speed measures made twice as fast', () => {
  it('has six CDXML measures of the 19 the machine factor is read from', () => {
    expect([cdxml.length, big.length]).toEqual([6, 19]);
  });

  it('asks that pull request for their new typical times, on a machine of any speed', () => {
    for (const m of [0.67, 1, 1.3]) {
      const got = stale(scaled(m), scaled(m / 2, cdxml, m));
      expect(got.map((x) => x.k), String(m)).toEqual(cdxml);
      for (const { k, typical } of got) expect(typical / TYPICAL[k], k).toBeCloseTo(0.5, 2);
    }
  });

  it('reads the machine by its measured speed, past the range the budgets follow', () => {
    for (const m of [0.4, 2]) {
      const got = stale(scaled(m), scaled(m / 2, cdxml, m));
      for (const { k, typical } of got) expect(typical / TYPICAL[k], `${m} ${k}`).toBeCloseTo(0.5, 2);
      expect(got.map((x) => x.k), String(m)).toEqual(cdxml);
    }
  });

  it('then fails no measure of that pull request or of later ones, on a machine of any speed', () => {
    for (const m of [0.67, 1, 1.3]) {
      const before = scaled(m), after = scaled(m / 2, cdxml, m);
      const typical = withNew(stale(before, after));
      expect(failing(before, after, typical), String(m)).toEqual([]);
      expect(stale(before, after, typical), String(m)).toEqual([]);
      // a later pull request that touches nothing, its measures 20% slower by chance
      expect(machineFactor(after, typical).factor).toBeCloseTo(m, 1);
      expect(failing(after, Object.fromEntries(Object.entries(after).map(([k, t]) => [k, t * 1.2])), typical), String(m)).toEqual([]);
    }
  });

  it('still fails a slowdown in any one measure after that, the faster ones held to their new times', () => {
    const after = scaled(0.5, cdxml, 1), typical = withNew(stale(scaled(1), after));
    for (const k of big.filter((x) => !(x in ALLOWANCES))) {
      // (one that crept up on the base branch over several pull requests, so no single step shows it)
      const crept = { ...after, [k]: after[k] * 1.4 + 20 };
      expect(failing(crept, crept, typical), k).toEqual([k]);
    }
  });
});

describe('what must go on failing', () => {
  it('a slowdown of every measure in one pull request', () => {
    expect(failing(scaled(1), scaled(1.5)).length).toBeGreaterThanOrEqual(big.length - 1);
  });

  it('a slowdown of one measure, also in a pull request that makes six others faster', () => {
    const k = 'big drawing (2,000 structures, 14,000 atoms) / Clean Up checks every structure (2,000 structures)';
    expect(failing(scaled(1), { ...scaled(1), [k]: TYPICAL[k] * 1.5 })).toContain(k);
    const mixed = { ...scaled(0.5, cdxml, 1), [k]: TYPICAL[k] * 1.5 };
    expect(failing(scaled(1), mixed)).toContain(k);
    expect(stale(scaled(1), mixed).map((x) => x.k)).toEqual(cdxml);
  });

  it('a slowdown that crept into every measure but those six: seen from the base branch alone it looks the same as the six made faster', () => {
    const crept = scaled(2, others, 1);
    expect(machineFactor(crept).factor).toBeCloseTo(1);
    // (all but the two-speed .pptx save, the Gaussian log and the others with more room)
    expect(failing(crept, crept).sort()).toEqual(others.filter((k) => !((ALLOWANCES as Times)[k] > 2)).sort());
  });
});

describe('a real speed-up with the measures spread over their typical times', () => {
  const spread = Object.fromEntries(Object.entries(TYPICAL).map(([k, t], i) => [k, t * (1 + 0.35 * ((i * 7) % 19) / 18)]));
  const faster = (drift: number, only: string[]) => Object.fromEntries(Object.entries(spread).map(([k, t]) => [k, t * drift * (only.includes(k) ? 0.5 : 1)]));

  it('is still asked for, also when the machine ran the pull request faster', () => {
    for (const drift of [1, 0.9, 0.8]) {
      const got = stale(spread, faster(drift, cdxml));
      expect(got.map((x) => x.k), String(drift)).toEqual(cdxml);
      // (the time on the base branch's machine: the drift isn't counted as faster code)
      for (const { k, typical } of got) expect(typical, k).toBeCloseTo(spread[k] * 0.5 / machineFactor(spread).factor, 0);
    }
  });

  it('is asked for when more than half of the measures got faster', () => {
    const most = big.slice(0, 12);
    expect(stale(scaled(1), scaled(0.5, most, 1)).map((x) => x.k)).toEqual(most);
  });
});

describe('the new typical times are not asked for', () => {
  it('when nothing changed, a few measures got faster, or some jitter', () => {
    expect(stale(scaled(1), scaled(1))).toEqual([]);
    expect(stale(scaled(1), scaled(0.5, cdxml.slice(0, 4), 1))).toEqual([]);
    // (jitter of up to 15% either way, different for each measure)
    const jitter = Object.fromEntries(Object.entries(TYPICAL).map(([k, t], i) => [k, t * [0.86, 1.1, 0.95, 1.14, 1][i % 5]]));
    expect(stale(scaled(1), jitter)).toEqual([]);
  });

  it('when everything got faster alike, which fails nothing later', () => {
    expect(stale(scaled(1), scaled(0.75))).toEqual([]);
    expect(failing(scaled(0.75), scaled(0.75 * 1.2))).toEqual([]);
  });

  it('when the machine ran the pull request evenly faster than the base branch, whatever the measures\' spread over their typical times', () => {
    // (each measure 1.0 to 1.35 times its typical time on the base branch, as they are once the typical times are some weeks old)
    const spread = Object.fromEntries(Object.entries(TYPICAL).map(([k, t], i) => [k, t * (1 + 0.35 * ((i * 7) % 19) / 18)]));
    for (const m of [0.67, 1, 1.3]) for (const drift of [0.84, 0.8, 0.75, 0.6]) {
      const base = Object.fromEntries(Object.entries(spread).map(([k, t]) => [k, t * m]));
      // (exactly even, and with jitter of up to 5% either way)
      for (const jitter of [[1], [0.96, 1.05, 1, 0.95, 1.03]]) {
        const head = Object.fromEntries(Object.entries(base).map(([k, t], i) => [k, t * drift * jitter[i % jitter.length]]));
        expect(stale(base, head), `${m} ${drift}`).toEqual([]);
      }
    }
  });

  it('when a side has too few measures to tell', () => {
    const one = { [big[0]]: TYPICAL[big[0]] };
    expect(stale({}, {})).toEqual([]);
    expect(stale(scaled(1), one)).toEqual([]);
    expect(stale(one, scaled(0.5, cdxml, 1))).toEqual([]);
  });
});
