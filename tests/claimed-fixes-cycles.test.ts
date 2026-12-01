// @vitest-environment jsdom
//
// Claimed catalytic-cycle fixes (workstream W3): reading the loops of a scheme whose steps branch
// and join many times (without loops) ends quickly; a step apart from the loops is not read as a
// branch of them.

import { describe, expect, it } from 'vitest';
import { readNet, type NetLink } from '../src/chem/cycle-net';
import { CYCLE_PRESETS } from '../src/chem/cycles';

const ring = (ids: number[]): NetLink[] => ids.map((a, k) => ({ from: a, to: ids[(k + 1) % ids.length] }));

describe('cycle presets', () => {
  const spec = (id: string) => CYCLE_PRESETS.find((p) => p.id === id)!.spec;
  // Heck: in the migratory insertion the aryl goes to the alkene's unsubstituted CH2 and Pd to the
  // carbon bearing R, so β-hydride elimination gives the linear ArCH=CHR (Hartwig, Organotransition
  // Metal Chemistry, 2010, ch. 19; Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 40)
  it('Heck: the alkyl after insertion has the aryl on CH2 and Pd on the carbon bearing R', () => {
    const lp = spec('heck').loops![0];
    expect(lp.stations[3]).toBe('ArCH_2CH(R)Pd^{II}XL');
    expect(lp.steps[3].out).toBe('ArCH=CHR');
  });
  // Wacker: Pd + 2 CuCl2 + 2 Cl⁻ → PdCl4²⁻ + 2 CuCl, and 2 CuCl + ½ O2 + 2 HCl → 2 CuCl2 + H2O
  // (Hartwig, Organotransition Metal Chemistry, 2010, ch. 16, the Wacker process; Crabtree, The
  // Organometallic Chemistry of the Transition Metals, 6th ed., 2014, ch. 9)
  it('Wacker: the chlorides balance round the palladium loop with copper\'s two', () => {
    const cl = (s: string) => s.split(',').reduce((n, part) => {
      const t = part.trim();
      const k = Number(/^(\d+)\s/.exec(t)?.[1] ?? 1);
      return n + k * [...t.matchAll(/Cl(?:_(\d+))?/g)].reduce((x, m) => x + Number(m[1] ?? 1), 0);
    }, 0);
    const [pd, cu] = spec('wacker').loops!;
    // copper gives palladium what it loses going from CuCl2 to CuCl
    const fromCu = cl(cu.stations[0]) - cl(cu.stations[1]);
    expect(fromCu).toBe(2);
    pd.steps.forEach((s, k) => {
      const here = cl(pd.stations[k]), next = cl(pd.stations[(k + 1) % pd.stations.length]);
      const extra = k === pd.steps.length - 1 ? fromCu : 0;
      expect(here + cl(s.inn) - cl(s.out) + extra, `step ${k} (${s.name})`).toBe(next);
    });
  });
});

describe('reading loops from steps', () => {
  it('a scheme of 30 layers, each species leading to both of the next layer\'s, is read at once (no loops: null)', () => {
    // 2^30 paths from the first layer to the last
    const links: NetLink[] = [];
    for (let k = 0; k < 29; k++) for (const a of [0, 1]) for (const b of [0, 1]) links.push({ from: 2 * k + a, to: 2 * (k + 1) + b });
    const t0 = performance.now();
    expect(readNet(60, links)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1500);
  });
  it('a step on its own beside a loop is not a branch of the loop', () => {
    expect(readNet(5, [...ring([0, 1, 2]), { from: 3, to: 4 }])).toBeNull();
    // a real branch still is
    expect(readNet(4, [...ring([0, 1, 2]), { from: 2, to: 3 }])!.tails).toEqual([{ at: 2, nodes: [3], links: [3] }]);
  });
});
