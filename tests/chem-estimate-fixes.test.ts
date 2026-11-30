// Fixes to the chemistry estimates: Joback groups for formates, vapor pressure outside the method's
// range, carbodiimides in the pKa estimate, vicinal H-F couplings through CF2 and CF3, H-F
// couplings in the plotted 1H spectrum, and both couplings of a terminal =CH2 in the simulation.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { joback, vapourPressure } from '../src/chem/analysis';
import { estimatePka } from '../src/chem/pka';
import { predictCouplings, protonGroups, type JGraph, type JAtom } from '../src/chem/nmr/coupling';
import { predictSpectrum } from '../src/chem/nmr/spectrum';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const jsonOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

describe('Joback groups for formic acid and formates', () => {
  it('counts H-C(=O)-O as -COOH or -COO-, not an aldehyde plus an O', () => {
    expect(joback(jsonOf('OC=O')).groups).toEqual({ '-COOH': 1 });
    expect(joback(jsonOf('COC=O')).groups).toEqual({ '-CH3': 1, '-COO- (ester)': 1 });
    expect(joback(jsonOf('CCOC=O')).groups).toEqual({ '-CH3': 1, '-CH2-': 1, '-COO- (ester)': 1 });
    // acetaldehyde is still an aldehyde
    expect(joback(jsonOf('CC=O')).groups).toEqual({ '-CH3': 1, 'O=CH- (aldehyde)': 1 });
  });

  it('puts the formates boiling points near the measured ones', () => {
    // Normal boiling points: methyl formate 31.7 °C, ethyl formate 54.4 °C (CRC Handbook of
    // Chemistry and Physics, Physical Constants of Organic Compounds). The old aldehyde + ether
    // split put both about 11-12 K too high.
    expect(Math.abs(joback(jsonOf('COC=O')).tb! - (31.7 + 273.15))).toBeLessThan(5);
    expect(Math.abs(joback(jsonOf('CCOC=O')).tb! - (54.4 + 273.15))).toBeLessThan(5);
  });
});

describe('vapor pressure outside the method\'s range', () => {
  it('gives no estimate once T is below the constant c2 (Tb above about 1664 K at 25 °C)', () => {
    // c2 = -18 + 0.19 Tb (Lyman, Handbook of Chemical Property Estimation Methods, ch. 14): at
    // 298.15 K, T - c2 reaches zero at Tb = 316.15 / 0.19 = 1664 K and changes sign beyond
    expect(vapourPressure(1700)).toBeNull();
    expect(vapourPressure(2500, 1.3, 600)).toBeNull();
    const below = vapourPressure(1600);
    expect(below).not.toBeNull();
    expect(below!).toBeGreaterThanOrEqual(0);
    expect(below!).toBeLessThan(1e-6);
    // ordinary boiling points are unchanged: benzene 80.1 °C, about 12.7 kPa at 25 °C (CRC Handbook)
    expect(Math.abs(vapourPressure(353.2, 1)! / 1000 - 12.7)).toBeLessThan(1);
  });
});

describe('carbodiimides in the pKa estimate', () => {
  const sites = (smiles: string) => estimatePka(jsonOf(smiles));
  it('does not read R-N=C=N-R as an amidine', () => {
    // DCC: a carbodiimide, not a strong base like an amidine (pKaH 12-13)
    expect(sites('C1CCC(CC1)N=C=NC1CCCCC1').some((s) => /amidine|guanidine/.test(s.group))).toBe(false);
    expect(sites('CCN=C=NCC').some((s) => s.kind === 'base' && s.pka > 9)).toBe(false);
  });
  it('still finds amidines', () => {
    // DBU, an amidine: pKaH 12-13.5 in water (Kaljurand et al., J. Org. Chem. 2005, 70, 1019 and
    // the values collected there)
    expect(sites('C1CCC2=NCCCN2CC1').some((s) => s.group === 'amidine N')).toBe(true);
  });
});

const A = (el: string, h: number): JAtom => ({ el, arom: false, h });

describe('vicinal H-F coupling through CF2 and CF3', () => {
  // 3J(H,F): CH3CF3 12.8; CF3CH2OH 8.9, CF3CH2Cl 8.4, CF3CH2CH2Br 9.8-10.1; CH3CF2CH3 17.6-17.8,
  // CF2ClCH3 15.0; CH2ClCF2SiCl3 14.3, CH3CH2CF2C(O)CH3 16 Hz (Emsley, Phillips and Wray, Prog.
  // Nucl. Magn. Reson. Spectrosc. 1976, 10, 83, Table A.1.a)
  const hf = (g: JGraph, h: number) => predictCouplings(g).filter((c) => c.kind === 'HF-vic' && (c.a === h || c.b === h)).map((c) => c.j);
  // CF3CH2OH: C0 F1 F2 F3, C4H2, O5H
  const tfe: JGraph = { atoms: [A('C', 0), A('F', 0), A('F', 0), A('F', 0), A('C', 2), A('O', 1)],
    bonds: [{ u: 0, v: 1, o: 1 }, { u: 0, v: 2, o: 1 }, { u: 0, v: 3, o: 1 }, { u: 0, v: 4, o: 1 }, { u: 4, v: 5, o: 1 }] };
  it('CF3-CH2: about 9 Hz to each F, a quartet', () => {
    const js = hf(tfe, 4);
    expect(js.length).toBe(3);
    for (const j of js) { expect(j).toBeGreaterThanOrEqual(8.4); expect(j).toBeLessThanOrEqual(10.8); }
    const ch2 = protonGroups(tfe, [NaN, NaN, NaN, NaN, 3.93, NaN], ['a', 'f', 'f', 'f', 'b', 'c']).find((g) => g.atoms.includes(4))!;
    expect(ch2.mult).toBe('q');
  });
  it('CF3-CH3 and CF2-CH3', () => {
    // CH3CF3
    const tfa: JGraph = { atoms: [A('C', 3), A('C', 0), A('F', 0), A('F', 0), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 1, v: 3, o: 1 }, { u: 1, v: 4, o: 1 }] };
    for (const j of hf(tfa, 0)) expect(j).toBeCloseTo(12.8, 0);
    // CH3CF2CH3
    const dfp: JGraph = { atoms: [A('C', 3), A('C', 0), A('C', 3), A('F', 0), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 1, v: 3, o: 1 }, { u: 1, v: 4, o: 1 }] };
    for (const j of hf(dfp, 0)) { expect(j).toBeGreaterThanOrEqual(15); expect(j).toBeLessThanOrEqual(17.8); }
  });
});

/** Line positions (Hz) near `ppm` with at least `min` intensity, lines within 1 Hz taken as one. */
const positions = (s: ReturnType<typeof predictSpectrum>, ppm: number, min = 0.02) => {
  const f = [...s.lines.hz].map((x, k) => [x, s.lines.intensity[k]]).filter(([x, i]) => Math.abs(x / s.sf - ppm) < 0.2 && i > min).map(([x]) => x).sort((a, b) => a - b);
  return f.filter((x, k) => k === 0 || x - f[k - 1] > 1);
};

describe('H-F couplings in the plotted 1H spectrum', () => {
  // CH3F: 2J(H,F) 46.4 Hz, a doublet (Pretsch, Bühlmann and Badertscher, Structure Determination of
  // Organic Compounds, 4th ed., Springer 2009, 1H NMR of fluoro compounds)
  const mef: JGraph = { atoms: [A('C', 3), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }] };
  for (const q of ['fast', 'balanced', 'accurate'] as const) {
    it(`CH3F is a doublet (${q})`, () => {
      const s = predictSpectrum(mef, [4.27, NaN], ['a', 'f'], 400, q);
      const p = positions(s, 4.27);
      expect(p.length).toBe(2);
      expect(p[1] - p[0]).toBeCloseTo(46.4, 0);
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(3, 3);
    });
  }
  it('CF3CH2OH: the CH2 is a quartet on Balanced and Accurate', () => {
    const tfe: JGraph = { atoms: [A('C', 0), A('F', 0), A('F', 0), A('F', 0), A('C', 2), A('O', 1)],
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 0, v: 2, o: 1 }, { u: 0, v: 3, o: 1 }, { u: 0, v: 4, o: 1 }, { u: 4, v: 5, o: 1 }] };
    for (const q of ['balanced', 'accurate'] as const) {
      const s = predictSpectrum(tfe, [NaN, NaN, NaN, NaN, 3.93, NaN], ['a', 'f', 'f', 'f', 'b', 'c'], 400, q);
      expect(positions(s, 3.93).length).toBe(4);
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(2, 3);
    }
  });
});

describe('terminal =CH2 in the simulated spectrum', () => {
  // vinyl chloride: C0H2=C1H-Cl2. The CH couples to one =CH2 proton trans and the other cis, so on
  // every quality it is a doublet of doublets with the two couplings the table lists.
  const vc: JGraph = { atoms: [A('C', 2), A('C', 1), A('Cl', 0)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }] };
  const cs = predictCouplings(vc);
  const cis = cs.find((c) => c.kind === 'cis')!.j, trans = cs.find((c) => c.kind === 'trans')!.j;
  for (const q of ['fast', 'balanced', 'accurate'] as const) {
    it(`keeps both the cis and trans coupling (${q})`, () => {
      const s = predictSpectrum(vc, [5.45, 6.26, NaN], ['a', 'b', 'c'], 400, q);
      // the two =CH2 protons share one predicted shift, so the exact simulation adds a weak
      // (about 3%) second-order line in the middle: count the dd's four main lines
      const p = positions(s, 6.26, 0.1);
      expect(p.length).toBe(4);
      expect(p[3] - p[0]).toBeCloseTo(cis + trans, 0);
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(3, 3);
    });
  }
});
