// Review fixes to the NMR simulation, the pKa estimate and Joback's method: H-F couplings that do
// not fit a cluster's budget are kept (to first order) instead of dropped, on every quality and
// whatever the atom order; first-order multiplets with many equal couplings stay small; the near
// neighbours of a cluster are ranked by each proton's own shift; F atoms are never observed and
// 18F does not couple; N-alkoxy hydrazines and N-nitroso guanidines; Joback's critical temperature
// just past its bracket's peak, its melting point, and formic anhydride.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { joback } from '../src/chem/analysis';
import { estimatePka } from '../src/chem/pka';
import { predictCouplings, type JAtom, type JGraph } from '../src/chem/nmr/coupling';
import { multipletHalfWidth, predictSpectrum } from '../src/chem/nmr/spectrum';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const jsonOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const A = (el: string, h: number): JAtom => ({ el, arom: false, h });
type Spec = ReturnType<typeof predictSpectrum>;

/** A chain (or ring) of carbons, each 'CF3', 'CH2', 'CH3' or 'CHF', with its F atoms after it. */
function chain(segs: string[], shifts: number[], ring = false) {
  const atoms: JAtom[] = [], bonds: JGraph['bonds'] = [], h1: number[] = [], heavy: number[] = [];
  segs.forEach((s, k) => {
    const i = atoms.length;
    atoms.push(A('C', { CF3: 0, CH2: 2, CH3: 3, CHF: 1 }[s]!)); h1.push(s === 'CF3' ? NaN : shifts[k]); heavy.push(i);
    if (k) bonds.push({ u: heavy[k - 1], v: i, o: 1 });
    for (let f = 0; f < ({ CF3: 3, CHF: 1 }[s] ?? 0); f++) { atoms.push(A('F', 0)); h1.push(NaN); bonds.push({ u: i, v: atoms.length - 1, o: 1 }); }
  });
  if (ring) bonds.push({ u: heavy[heavy.length - 1], v: heavy[0], o: 1 });
  return { g: { atoms, bonds } as JGraph, h1, codes: atoms.map((_, i) => `a${h1[i]}${atoms[i].el}`) };
}
/** The same structure with its atoms numbered the other way round. */
function reversed(c: ReturnType<typeof chain>) {
  const n = c.g.atoms.length, r = (i: number) => n - 1 - i;
  return { g: { atoms: [...c.g.atoms].reverse(), bonds: c.g.bonds.map((b) => ({ ...b, u: r(b.u), v: r(b.v) })).reverse() }, h1: [...c.h1].reverse(), codes: [...c.codes].reverse() };
}
/** Width (Hz) of the multiplet around ppm, lines above `min` intensity within `reach` ppm. */
const span = (s: Spec, ppm: number, reach = 0.09, min = 0.002) => {
  const f = [...s.lines.hz].filter((x, k) => Math.abs(x / s.sf - ppm) < reach && s.lines.intensity[k] > min);
  return Math.max(...f) - Math.min(...f);
};

describe('H-F couplings that do not fit a cluster are kept', () => {
  // 3J(H,F) across CF3-CH2: 8.4-10.8 Hz (CF3CH2OH 8.9, CF3CH2Cl 8.4, CF3CH2CH2Br 9.8: Emsley,
  // Phillips and Wray, Prog. Nucl. Magn. Reson. Spectrosc. 1976, 10, 83, Table A.1.a), so each
  // CF3-CH2 multiplet is a quartet at least 3 x 8.4 Hz wide, at both ends of the chain
  const both = (segs: string[], shifts: number[], q: 'balanced' | 'accurate') => {
    const c = chain(segs, shifts);
    const s = predictSpectrum(c.g, c.h1, c.codes, 400, q);
    const a = span(s, 2.1), b = span(s, 2.3);
    expect(a).toBeGreaterThan(3 * 8.4);
    expect(Math.abs(a - b)).toBeLessThan(1);
    // and the atom order makes no difference
    const r = reversed(c), s2 = predictSpectrum(r.g, r.h1, r.codes, 400, q);
    expect(span(s2, 2.1)).toBeCloseTo(a, 1);
    expect(span(s2, 2.3)).toBeCloseTo(b, 1);
  };
  it('CF3(CH2)5CF3 on Balanced: both CF3-CH2 are quartets', () => {
    both(['CF3', 'CH2', 'CH2', 'CH2', 'CH2', 'CH2', 'CF3'], [0, 2.1, 1.6, 1.4, 1.65, 2.3, 0], 'balanced');
  }, 30000);
  it('CF3(CH2)6CF3 on Accurate: both CF3-CH2 are quartets', () => {
    both(['CF3', 'CH2', 'CH2', 'CH2', 'CH2', 'CH2', 'CH2', 'CF3'], [0, 2.1, 1.6, 1.4, 1.45, 1.65, 2.3, 0], 'accurate');
  }, 30000);
  it('a ring of eight CHF keeps every geminal H-F coupling', () => {
    // 2J(H,F) of a fluoroalkane is about 45-50 Hz (46.4 Hz in CH3F: Pretsch, Bühlmann and
    // Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer 2009, p. 196),
    // so every CHF multiplet is wider than 45 Hz, and as wide as the first-order one (Fast)
    const c = chain(Array(8).fill('CHF'), [4.3, 4.7, 4.3, 4.7, 4.3, 4.7, 4.3, 4.7], true);
    const fast = predictSpectrum(c.g, c.h1, c.codes, 400, 'fast');
    for (const q of ['balanced', 'accurate'] as const) {
      const s = predictSpectrum(c.g, c.h1, c.codes, 400, q);
      for (const p of [4.3, 4.7]) {
        expect(span(s, p, 0.2, 0.0005)).toBeGreaterThan(45);
        expect(Math.abs(span(s, p, 0.2, 0.0005) - span(fast, p, 0.2, 0.0005))).toBeLessThan(1.5);
      }
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(8, 3);
    }
  }, 30000);
});

describe('first-order multiplets with many equal couplings', () => {
  it('a CH3 on an atom drawn with 30 F gives 31 lines, not 2^30', () => {
    const atoms = [A('C', 3), A('*', 0), ...Array.from({ length: 30 }, () => A('F', 0))];
    const g: JGraph = { atoms, bonds: [{ u: 0, v: 1, o: 1 }, ...atoms.slice(2).map((_, k) => ({ u: 1, v: k + 2, o: 1 }))] };
    const t = performance.now();
    const s = predictSpectrum(g, atoms.map((_, i) => (i ? NaN : 1)), atoms.map((_, i) => `a${i}`), 400, 'fast');
    expect(performance.now() - t).toBeLessThan(2000);
    expect(s.lines.hz.length).toBeLessThanOrEqual(31);
    expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(3, 3);
  });
});

describe('neighbouring clusters ranked by each proton\'s own shift', () => {
  it('a CH2 with a predicted gap keeps its couplings to neighbours at the ring\'s mean shift', () => {
    // six CH2 at 1.44 ppm (cyclohexane), one of them split 0.4 ppm (80 Hz at 400 MHz): its protons
    // are far from their neighbours' (80 Hz against a vicinal J of a few Hz), so the four vicinal
    // couplings split them on top of the geminal one (12.5 Hz), each by at least a few Hz
    const C2 = A('C', 2);
    const ring: JGraph = { atoms: Array(6).fill(C2), bonds: [0, 1, 2, 3, 4, 5].map((i) => ({ u: i, v: (i + 1) % 6, o: 1 })) };
    const s = predictSpectrum(ring, Array(6).fill(1.44), ['a', 'a', 'a', 'a', 'a', 'b'], 400, 'balanced', 0.9, [], { 5: 0.4 });
    expect(span(s, 1.64, 0.1, 0.01)).toBeGreaterThan(12.5 + 4 * 3);
    expect(span(s, 1.24, 0.1, 0.01)).toBeGreaterThan(12.5 + 4 * 3);
  });
});

describe('fluorine in the simulation', () => {
  // CH3F: 2J(H,F) 46.4 Hz, a doublet (Pretsch et al., p. 196)
  it('an F atom is never plotted as a proton, whatever shift it is given', () => {
    const g: JGraph = { atoms: [A('C', 3), A('F', 1)], bonds: [{ u: 0, v: 1, o: 1 }] };
    for (const q of ['fast', 'balanced', 'accurate'] as const) {
      const s = predictSpectrum(g, [4.27, 5], ['a', 'f'], 400, q);
      for (const x of s.lines.hz) expect(Math.abs(x / 400 - 4.27)).toBeLessThan(0.1);
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(3, 3);
    }
  });
  it('18F does not split the protons (only 19F is taken as spin 1/2 F)', () => {
    const f18 = { el: 'F', arom: false, h: 0, iso: 18 } as JAtom;
    const g: JGraph = { atoms: [A('C', 3), f18], bonds: [{ u: 0, v: 1, o: 1 }] };
    expect(predictCouplings(g).length).toBe(0);
    const s = predictSpectrum(g, [4.27, NaN], ['a', 'f'], 400, 'balanced');
    expect(s.lines.hz.length).toBe(1);
    // 19F, drawn as such, still does
    const f19 = { el: 'F', arom: false, h: 0, iso: 19 } as JAtom;
    expect(predictCouplings({ atoms: [A('C', 3), f19], bonds: [{ u: 0, v: 1, o: 1 }] }).length).toBe(1);
  });
  it('the CF3 and CF2 vicinal values are for sp3 C-H only, not an aldehyde H', () => {
    // CF3-CHO: the cited 3J(H,F) (8.4-17.8 Hz, Emsley et al., Table A.1.a) are all for H on sp3
    // carbon; the aldehyde H keeps the small default rather than the CF3-CH2 value
    const g: JGraph = { atoms: [A('C', 0), A('F', 0), A('F', 0), A('F', 0), A('C', 1), A('O', 0)],
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 0, v: 2, o: 1 }, { u: 0, v: 3, o: 1 }, { u: 0, v: 4, o: 1 }, { u: 4, v: 5, o: 2 }] };
    const js = predictCouplings(g).filter((c) => c.a === 4 || c.b === 4).map((c) => c.j);
    expect(js.length).toBe(3);
    for (const j of js) expect(j).toBeLessThan(8.4);
  });
});

describe('how far a multiplet reaches', () => {
  it('counts each J once per partner, so a quartet\'s outer lines are inside', () => {
    // CF3CH2OH's CH2: a quartet, 3J(H,F) 8.9 Hz (Emsley et al.); its outer lines are 1.5 J from the
    // shift
    const gr = { atoms: [0], shift: 3.93, n: 2, mult: 'q', j: [8.9] };
    expect(multipletHalfWidth(gr, 400) * 400).toBeGreaterThanOrEqual(1.5 * 8.9);
    const qt = { atoms: [0], shift: 2.1, n: 2, mult: 'qt', j: [9.5, 7.2] };
    expect(multipletHalfWidth(qt, 400) * 400).toBeGreaterThanOrEqual(1.5 * 9.5 + 7.2);
  });
});

describe('pKa: hydrazines and guanidines next to N-O', () => {
  const sites = (smiles: string) => estimatePka(jsonOf(smiles));
  it('an N-alkoxy hydrazine keeps its hydrazine N', () => {
    // R-O-NH-NH2: the NH2 is a hydrazine N; only N=O (nitroso, nitro) on the other N takes it away
    expect(sites('CONN').some((s) => s.group === 'hydrazine N')).toBe(true);
    expect(sites('NNOC').some((s) => s.group === 'hydrazine N')).toBe(true);
  });
  it('an N-nitroso guanidine is not a strong base', () => {
    // like nitroguanidines, protonated only in strong acid (Bonner and Lockhart, J. Chem. Soc.
    // 1958, 3858, for the nitro ones): N=O draws the lone pair away as NO2 does
    expect(sites('CN(N=O)C(=N)N').some((s) => s.group === 'guanidine N')).toBe(false);
    expect(sites('CN(N=O)C(=N)N').some((s) => s.kind === 'base' && s.pka > 3)).toBe(false);
  });
});

describe('Joback', () => {
  it('keeps the critical temperature just past the bracket\'s peak while Tc/Tb stays at most 1.25', () => {
    // Tc/Tb = 1 / (0.584 + 0.965 S - S^2) (Joback and Reid, Chem. Eng. Commun. 1987, 57, 233);
    // n-heptacosane is just past the peak, at Tc/Tb about 1.23. Real Tc rises with chain length.
    const c26 = joback(jsonOf('C'.repeat(26))), c27 = joback(jsonOf('C'.repeat(27)));
    expect(c27.tc).not.toBeNull();
    expect(c27.tc!).toBeGreaterThan(c26.tc!);
    expect(c27.tc! / c27.tb!).toBeLessThanOrEqual(1.25);
    // far past it there is none
    expect(joback(jsonOf('C'.repeat(40))).tc).toBeNull();
  });
  it('gives no melting point below 0 K', () => {
    const r = joback(jsonOf('F' + 'C(F)=C(F)'.repeat(20) + 'F'));
    expect(r.tm === null || r.tm > 0).toBe(true);
    // and says nothing about an -N= group it does not have
    expect(r.missing).toBeUndefined();
  });
  it('reads formic anhydride as one ester and one aldehyde', () => {
    // H-C(=O)-O-C(=O)-H: an anhydride, as acetic formic anhydride is an ester plus an aldehyde
    expect(joback(jsonOf('O=COC=O')).groups).toEqual({ '-COO- (ester)': 1, 'O=CH- (aldehyde)': 1 });
  });
});
