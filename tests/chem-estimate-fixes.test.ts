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

  it('gives a mixed formic anhydride the same groups whichever atom comes first', () => {
    const a = joback(jsonOf('CC(=O)OC=O')).groups, b = joback(jsonOf('O=COC(C)=O')).groups;
    expect(a).toEqual(b);
    expect(a).toEqual({ '-CH3': 1, '-COO- (ester)': 1, 'O=CH- (aldehyde)': 1 });
  });

  it('puts the formates boiling points near the measured ones', () => {
    // Normal boiling points: methyl formate 31.7 °C, ethyl formate 54.4 °C (CRC Handbook of
    // Chemistry and Physics, Physical Constants of Organic Compounds). The old aldehyde + ether
    // split put both about 11-12 K too high.
    expect(Math.abs(joback(jsonOf('COC=O')).tb! - (31.7 + 273.15))).toBeLessThan(5);
    expect(Math.abs(joback(jsonOf('CCOC=O')).tb! - (54.4 + 273.15))).toBeLessThan(5);
  });
});

describe('Joback critical point for very large molecules', () => {
  it('gives no critical temperature past the equation\'s pole', () => {
    // Tc = Tb / (0.584 + 0.965 S - S^2) (Joback and Reid, Chem. Eng. Commun. 1987, 57, 233): the
    // denominator is 0 at S = 1.386; a C120 alkane (S = 2.26) is past it
    const big = joback(jsonOf('C'.repeat(120)));
    expect(big.tb).not.toBeNull();
    expect(big.tc).toBeNull();
    // and past the bracket's peak (S = 0.4825), where Tc/Tb would grow without bound: C40 (S =
    // 0.75) gets none, C20 (S = 0.37) keeps one
    expect(joback(jsonOf('C'.repeat(40))).tc).toBeNull();
    expect(joback(jsonOf('C'.repeat(20))).tc).not.toBeNull();
  });
  it('gives no critical pressure where its bracket nears zero', () => {
    // Pc = (0.113 + 0.0032 nA - S)^-2: decahydroxybiphenyl's bracket is close to 0 (Pc about
    // 2100 bar, far above any real organic compound; water is 221 bar, CRC Handbook)
    expect(joback(jsonOf('Oc1c(O)c(O)c(-c2c(O)c(O)c(O)c(O)c2O)c(O)c1O')).pc).toBeNull();
    // benzene keeps it: measured 48.9 bar (CRC Handbook)
    expect(Math.abs(joback(jsonOf('c1ccccc1')).pc! - 48.9)).toBeLessThan(4);
    // an ordinary molecule keeps it: benzene, measured Tc 562 K (CRC Handbook)
    expect(Math.abs(joback(jsonOf('c1ccccc1')).tc! - 562)).toBeLessThan(20);
  });
});

describe('Joback enthalpies', () => {
  it('leaves out a heat of vaporization or fusion that would come out zero or negative', () => {
    // perfluoro-C30: each CF2 adds a little less than nothing to the sum, so it goes negative
    const pf = joback(jsonOf('F' + 'C(F)(F)'.repeat(30) + 'F'));
    expect(pf.hvap).toBeNull();
    // ethylene: the sum of ΔHfus is negative
    expect(joback(jsonOf('C=C')).hfus).toBeNull();
    // ethanol keeps both
    const e = joback(jsonOf('CCO'));
    expect(e.hvap).toBeGreaterThan(0);
    expect(e.hfus).toBeGreaterThan(0);
  });
});

describe('ESOL solubility past its range', () => {
  it('leaves out a solubility beyond any real one, and the Henry constant with it', async () => {
    const { esolLogS } = await import('../src/chem/analysis');
    const { panelProps } = await import('../src/chem/props');
    // a C33 polyol: the linear equation gives logS about +9 (10^9 mol/L), while pure water is
    // 55 mol/L (logS 1.74)
    const m = RDKit.get_mol('OC' + 'C(O)'.repeat(31) + 'CO');
    const p = panelProps(RDKit, m);
    m.delete();
    expect(p.logS).toBeNull();
    // the Henry constant goes with it, even where a vapor pressure is estimated (a C7 polyamine)
    const pa = RDKit.get_mol('NC' + 'C(N)'.repeat(5) + 'CN');
    const q7 = panelProps(RDKit, pa);
    pa.delete();
    expect(q7.vp).not.toBeNull();
    expect(q7.logS).toBeNull();
    expect(q7.henry).toBeNull();
    // and the sheet's LOGS gives #N/A
    const { molProps } = await import('../src/chem/props');
    const { propertyValue } = await import('../src/sheet/properties');
    const { CellError } = await import('../src/sheet/values');
    const mp = molProps(RDKit, 'OC' + 'C(O)'.repeat(31) + 'CO');
    expect('error' in mp).toBe(false);
    expect(propertyValue('LOGS', mp as never)).toBeInstanceOf(CellError);
    // ordinary very soluble compounds keep an estimate: glycerol (miscible) and glucose (909 g/L)
    // (CRC Handbook of Chemistry and Physics, Physical Constants of Organic Compounds)
    for (const smi of ['OCC(O)CO', 'OC[C@H]1O[C@H](O)[C@H](O)[C@@H](O)[C@@H]1O']) {
      const q = RDKit.get_mol(smi);
      expect(panelProps(RDKit, q).logS).not.toBeNull();
      q.delete();
    }
    // the equation itself is unchanged below the limit (benzene: Delaney 2004's own form), and the
    // limit is the molarity of water, 1000 / 18.015 = 55.5 mol/L
    expect(esolLogS(1.6866, 78.114, 0, 1)).toBeCloseTo(0.16 - 0.63 * 1.6866 - 0.0062 * 78.114 - 0.74, 6);
    const at = (s: number) => esolLogS((0.16 - s) / 0.63, 0, 0, 0);
    expect(at(1.74)).toBeCloseTo(1.74, 6);
    expect(at(1.75)).toBeNull();
  });
  it('writes a mass solubility past 1000 mg/mL as "> 1000 mg/mL"', async () => {
    const { solubility } = await import('../src/ui/analysis-panel');
    // 10 mol/L of a 342 g/mol sugar would be 3420 mg/mL: more solute than water in the solution
    expect(solubility(1, 342)).toBe('> 1000 mg/mL');
    expect(solubility(Math.log10(5), 100)).toBe('500 mg/mL');
  });
  it('shows a dash in the Analysis panel instead of the absurd value', async () => {
    const { analysisHtml } = await import('../src/ui/analysis-panel');
    const { panelProps } = await import('../src/chem/props');
    const smi = 'OC' + 'C(O)'.repeat(31) + 'CO';
    const m = RDKit.get_mol(smi);
    const p = panelProps(RDKit, m);
    m.delete();
    const html = analysisHtml({ formula: 'C33H68O33', exact: 1016.38, mw: 1017.0, charge: 0, smiles: smi, props: p }, 0, '[M+H]+', {});
    const row = html.slice(html.indexOf('logS (est.)'), html.indexOf('</tr>', html.indexOf('logS (est.)')));
    expect(row).toContain('—');
    expect(row).not.toMatch(/mg\/mL/);
  });
});

describe('Joback messages', () => {
  it('names ammonia, not a ring N, when an N has no group', () => {
    expect(joback(jsonOf('N')).missing).toMatch(/ammonia/);
    expect(joback(jsonOf('CN1CCCCC1')).missing).toMatch(/ring N with three bonds/);
  });
});

describe('vapor pressure outside the method\'s range', () => {
  it('gives no estimate once T is below the constant c2 (Tb above about 1664 K at 25 °C)', () => {
    // c2 = -18 + 0.19 Tb (Lyman, Handbook of Chemical Property Estimation Methods, ch. 14): at
    // 298.15 K, T - c2 reaches zero at Tb = 316.15 / 0.19 = 1664 K and changes sign beyond
    expect(vapourPressure(1700)).toBeNull();
    expect(vapourPressure(2500, 1.3, 600)).toBeNull();
    // just below the limit the pressure falls under 1e-30 Pa or underflows to 0: no estimate
    // rather than "0 Pa" or "1e-300 Pa"
    expect(vapourPressure(1600)).toBeNull();
    expect(vapourPressure(1400)).toBeNull();
    const high = vapourPressure(800);
    expect(high).not.toBeNull();
    expect(high!).toBeGreaterThan(1e-30);
    expect(high!).toBeLessThan(1e-3);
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
    // DBU, an amidine base (Schwesinger et al., Liebigs Ann. 1996, 1055)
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
    expect(hf(tfa, 0).length).toBe(3);
    for (const j of hf(tfa, 0)) expect(j).toBeCloseTo(12.8, 0);
    // CH3CF2CH3
    const dfp: JGraph = { atoms: [A('C', 3), A('C', 0), A('C', 3), A('F', 0), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 1, v: 3, o: 1 }, { u: 1, v: 4, o: 1 }] };
    expect(hf(dfp, 0).length).toBe(2);
    for (const j of hf(dfp, 0)) { expect(j).toBeGreaterThanOrEqual(15); expect(j).toBeLessThanOrEqual(17.8); }
  });
  it('keeps the old small value through atoms other than carbon and to N-H or O-H', () => {
    // CH3-SiF2-CH3 and CF3-NH-CH3: the cited values are for H-C-C-F only
    const si: JGraph = { atoms: [A('C', 3), A('Si', 0), A('C', 3), A('F', 0), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 1, v: 3, o: 1 }, { u: 1, v: 4, o: 1 }] };
    expect(hf(si, 0).length).toBe(2);
    for (const j of hf(si, 0)) expect(j).toBeLessThan(1.7);
    const nh: JGraph = { atoms: [A('C', 0), A('F', 0), A('F', 0), A('F', 0), A('N', 1), A('C', 3)],
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 0, v: 2, o: 1 }, { u: 0, v: 3, o: 1 }, { u: 0, v: 4, o: 1 }, { u: 4, v: 5, o: 1 }] };
    expect(hf(nh, 4).length).toBe(3);
    for (const j of hf(nh, 4)) expect(j).toBeLessThan(1.7);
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
  it('keeps all three F of a CF3 next to a crowded cluster', () => {
    // CF3-(CH2)5-CH3: on Balanced and Accurate the chain fills a cluster's budget; the CF3CH2
    // signal must still be split by all three F, as on Fast (a quartet of triplets)
    const g: JGraph = { atoms: [A('C', 0), A('F', 0), A('F', 0), A('F', 0), A('C', 2), A('C', 2), A('C', 2), A('C', 2), A('C', 2), A('C', 3)],
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 0, v: 2, o: 1 }, { u: 0, v: 3, o: 1 }, { u: 0, v: 4, o: 1 }, { u: 4, v: 5, o: 1 }, { u: 5, v: 6, o: 1 }, { u: 6, v: 7, o: 1 }, { u: 7, v: 8, o: 1 }, { u: 8, v: 9, o: 1 }] };
    const h1 = [NaN, NaN, NaN, NaN, 2.05, 1.55, 1.35, 1.31, 1.29, 0.9];
    const codes = ['a', 'f', 'f', 'f', 'b', 'c', 'd', 'e', 'g', 'h'];
    const span = (q: 'fast' | 'balanced' | 'accurate') => {
      const s = predictSpectrum(g, h1, codes, 400, q);
      const f = [...s.lines.hz].filter((x, k) => Math.abs(x / 400 - 2.05) < 0.1 && s.lines.intensity[k] > 0.005);
      return Math.max(...f) - Math.min(...f);
    };
    const fast = span('fast');
    expect(span('balanced')).toBeCloseTo(fast, 0);
    expect(span('accurate')).toBeCloseTo(fast, 0);
  }, 30_000); // the Accurate simulation of a ten-spin chain takes seconds when the suite runs in parallel
});

describe('terminal =CH2 in the simulated spectrum', () => {
  // vinyl chloride: C0H2=C1H-Cl2. The CH couples to one =CH2 proton trans and the other cis, so on
  // every quality it is a doublet of doublets. Measured: CH 6.26, =CH2 5.39 and 5.48 ppm, 3J cis
  // 7.5, 3J trans 14.5 Hz (Pretsch, Bühlmann and Badertscher, Structure Determination of Organic
  // Compounds, 4th ed., Springer 2009, p. 166, monosubstituted ethylenes)
  const vc: JGraph = { atoms: [A('C', 2), A('C', 1), A('Cl', 0)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }] };
  const cis = 7.5, trans = 14.5;
  for (const q of ['fast', 'balanced', 'accurate'] as const) {
    it(`keeps both the cis and trans coupling (${q})`, () => {
      const s = predictSpectrum(vc, [5.43, 6.26, NaN], ['a', 'b', 'c'], 400, q);
      // the two =CH2 protons share one predicted shift, so the exact simulation adds a weak
      // (about 3%) second-order line in the middle: count the dd's four main lines
      const p = positions(s, 6.26, 0.1);
      expect(p.length).toBe(4);
      expect(Math.abs(p[3] - p[0] - (cis + trans))).toBeLessThan(1);
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(3, 3);
    });
  }
  it('with a predicted gap, the downfield =CH2 proton has the larger (trans) coupling', () => {
    // styrene: =CH2 at 5.74 (d, J 17.6, trans to the CH) and 5.23 (d, J 10.9, cis) (Pretsch et
    // al., p. 166); here the gap puts proton 0 downfield
    const s = predictSpectrum(vc, [5.43, 6.26, NaN], ['a', 'b', 'c'], 400, 'balanced', 0.9, [], { 0: 0.4 });
    // its multiplet spans the trans coupling plus the small geminal one (about 1.5 Hz)
    const p = positions(s, 5.43 + 0.2, 0.05).filter((x) => x / 400 > 5.5);
    expect(p[p.length - 1] - p[0]).toBeGreaterThan(trans - 1);
    expect(p[p.length - 1] - p[0]).toBeLessThan(trans + 3);
  });
});
