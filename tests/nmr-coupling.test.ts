import { describe, expect, it } from 'vitest';
import { multiplet, predictCouplings, protonGroups, type JGraph } from '../src/chem/nmr/coupling';

const C = (h: number, arom = false) => ({ el: 'C', arom, h });

describe('coupling constants and first-order multiplets', () => {
  it('ethyl acetate: CH2 quartet, CH3 triplet, acetyl singlet', () => {
    // C0H3-C1H2-O2-C3(=O4)-C5H3
    const g: JGraph = { atoms: [C(3), C(2), { el: 'O', arom: false, h: 0 }, C(0), { el: 'O', arom: false, h: 0 }, C(3)],
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 2, v: 3, o: 1 }, { u: 3, v: 4, o: 2 }, { u: 3, v: 5, o: 1 }] };
    const gs = protonGroups(g, [1.26, 4.12, NaN, NaN, NaN, 2.05], ['a', 'b', 'c', 'd', 'e', 'f']);
    const by = (a: number) => gs.find((x) => x.atoms.includes(a))!;
    expect(by(1).mult).toBe('q');
    expect(by(0).mult).toBe('t');
    expect(by(1).j[0]).toBeGreaterThan(6);
    expect(by(1).j[0]).toBeLessThan(8);
    expect(by(5).mult).toBe('s');
  });

  it('para-disubstituted benzene: AA\'XX\' protons read as doublets near 8 Hz', () => {
    // ring C0..C5, substituents on C0 (Cl) and C3 (CH3)
    const g: JGraph = { atoms: [C(0, true), C(1, true), C(1, true), C(0, true), C(1, true), C(1, true), { el: 'Cl', arom: false, h: 0 }, C(3)],
      bonds: [0, 1, 2, 3, 4, 5].map((i) => ({ u: i, v: (i + 1) % 6, o: i % 2 ? 1 : 2 })).concat([{ u: 0, v: 6, o: 1 }, { u: 3, v: 7, o: 1 }]) };
    const gs = protonGroups(g, [NaN, 7.25, 7.1, NaN, 7.1, 7.25, NaN, 2.3], ['r0', 'o', 'm', 'r3', 'm', 'o', 'cl', 'me']);
    const o = gs.find((x) => x.atoms.includes(1))!;
    expect(o.mult).toBe('d');
    expect(o.j[0]).toBeCloseTo(7.9, 0);
  });

  it('merges near-equal couplings and drops unresolved ones', () => {
    expect(multiplet([[7.0, 2], [7.4, 1]]).mult).toBe('q');
    expect(multiplet([[8.0, 1], [0.5, 1]]).mult).toBe('d');
    expect(multiplet([[10.5, 1], [17.0, 1]]).mult).toBe('dd');
  });
  it('pyridine: 2,3 ~5 Hz, 3,4 ~8 Hz, 2,4 1.8 Hz, 3,5 1.4 Hz, nothing across the N; pyridinium 2,3 ~6.3 Hz', () => {
    // N0 C1 C2 C3 C4 C5 (ring), all CH
    const ring = (q: number): JGraph => ({ atoms: [{ el: 'N', arom: true, h: q ? 1 : 0, q }, C(1, true), C(1, true), C(1, true), C(1, true), C(1, true)],
      bonds: [0, 1, 2, 3, 4, 5].map((i) => ({ u: i, v: (i + 1) % 6, o: i % 2 ? 1 : 2 })) });
    const J = (g: JGraph, a: number, b: number) => predictCouplings(g).find((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a))?.j;
    const py = ring(0);
    expect(J(py, 1, 2)).toBeCloseTo(5.0, 1);
    expect(J(py, 2, 3)).toBeCloseTo(7.9, 1);
    expect(J(py, 1, 3)).toBeCloseTo(1.8, 1);
    expect(J(py, 2, 4)).toBeCloseTo(1.4, 1);
    expect(J(py, 1, 5)).toBeUndefined();
    expect(J(ring(1), 1, 2)).toBeCloseTo(6.3, 1);
  });
});

describe('alkene couplings', () => {
  const O = { el: 'O', arom: false, h: 0 }, Cl = { el: 'Cl', arom: false, h: 0 };
  const cisJ = (g: JGraph) => predictCouplings(g).find((c) => c.kind === 'cis')!.j;
  /** X-CH=CH-Y with the double bond drawn Z (atoms 0 and 1). */
  const z = (x: { el: string; arom: boolean; h: number }[], y: { el: string; arom: boolean; h: number }[], extra: JGraph['bonds'] = []): JGraph => ({
    atoms: [C(1), C(1), ...x, ...y],
    bonds: [{ u: 0, v: 1, o: 2, ez: 'Z' }, { u: 0, v: 2, o: 1 }, { u: 1, v: 2 + x.length, o: 1 }, ...extra],
  });

  it('keeps cis near 10.8 Hz with alkyl groups and raises it with conjugation', () => {
    expect(cisJ(z([C(3)], [C(3)]))).toBeCloseTo(10.8, 1); // cis-2-butene
    // Z-methyl crotonate: CH3-CH=CH-C(=O)OCH3
    expect(cisJ(z([C(3)], [C(0), O, O, C(3)], [{ u: 3, v: 4, o: 2 }, { u: 3, v: 5, o: 1 }, { u: 5, v: 6, o: 1 }]))).toBeCloseTo(11.5, 1);
  });

  it('lowers cis with a heteroatom on the double bond', () => {
    expect(cisJ(z([Cl], [C(3)]))).toBeGreaterThan(6.5); // Z-1-chloropropene, about 7.0
    expect(cisJ(z([Cl], [C(3)]))).toBeLessThan(7.5);
    expect(cisJ(z([O, C(3)], [C(3)], [{ u: 2, v: 3, o: 1 }]))).toBeCloseTo(6.2, 1); // Z-1-methoxypropene
  });
});

describe('the couplings of a terminal vinyl group', () => {
  /** CH2=CH–X by the element of X: [X, cis, trans] in Hz. Pretsch, Bühlmann and Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer 2009, pp. 166-167. */
  const PRETSCH: Record<string, [string, number, number][]> = {
    H: [['H', 11.6, 19.1]],
    C: [['CH3', 10, 16.8], ['CH2CH=CH2', 10.3, 16.9], ['CH2Ph', 10, 17], ['cPr', 10.4, 17.1], ['cHex', 10.5, 17.6], ['CF3', 11.1, 17.5], ['allenyl', 10.1, 17.2], ['propynyl', 11.1, 17], ['Ph', 11.1, 17.9], ['2-py', 11.3, 18.5], ['4-py', 10.8, 17.6], ['CN', 11.8, 17.9], ['CHO', 10, 17.4], ['COMe', 10.7, 18.7], ['COPh', 9.9, 17.7], ['COOH', 10.5, 17.2], ['COOMe', 10.6, 17.4], ['CONH2', 7.9, 17.3], ['CONMe2', 9.8, 17], ['COF', 10.7, 17.3], ['COCl', 10.6, 17.4]],
    F: [['F', 4.7, 12.8]],
    Cl: [['Cl', 7.5, 14.5]],
    Br: [['Br', 7.1, 14.9]],
    I: [['I', 7.8, 15.9]],
    O: [['OH', 6.4, 14.2], ['OMe', 7, 14.1], ['OVinyl', 6.4, 14], ['OPh', 6.1, 13.7], ['OCHO', 6.4, 13.9], ['OAc', 6.3, 14.1], ['OBz', 6.3, 13.8]],
    N: [['NMe3+', 8.2, 15.1], ['NO2', 7, 14.6], ['NC', 8.6, 15.6], ['NCO', 7.6, 15.2]],
    S: [['SMe', 10.3, 16.4], ['SPh', 9.6, 16.7], ['S(O)Me', 9.8, 16.7], ['SO2Me', 10, 16.5], ['SO3H', 10.2, 16.8], ['SO2NH2', 10, 16.3]],
    P: [['PMe2', 11.8, 18.3], ['PPh2', 12.5, 18.2]],
    Si: [['SiMe3', 14.6, 20.2]],
  };
  const vinyl = (el: string): { cis: number; trans: number } => {
    const g: JGraph = { atoms: [C(2), C(el === 'H' ? 2 : 1), ...(el === 'H' ? [] : [{ el, arom: false, h: 0 }])], bonds: [{ u: 0, v: 1, o: 2 }, ...(el === 'H' ? [] : [{ u: 1, v: 2, o: 1 }])] };
    const j = (kind: string): number => predictCouplings(g).find((c) => c.kind === kind)!.j;
    return { cis: j('cis'), trans: j('trans') };
  };

  it('are the mean of what was measured for the element', () => {
    for (const [el, l] of Object.entries(PRETSCH)) {
      const got = vinyl(el), mean = (k: 1 | 2): number => l.reduce((t, x) => t + x[k], 0) / l.length;
      expect(Math.abs(got.cis - mean(1)), `${el} cis`).toBeLessThan(0.06);
      expect(Math.abs(got.trans - mean(2)), `${el} trans`).toBeLessThan(0.06);
    }
  });

  it('are as measured for 46 compounds: within 0.7 Hz (cis) and 0.5 Hz (trans) as a root mean square, and one far off', () => {
    const off = Object.entries(PRETSCH).flatMap(([el, l]) => { const got = vinyl(el); return l.map(([x, cis, trans]) => ({ x, cis: got.cis - cis, trans: got.trans - trans })); });
    const rms = (k: 'cis' | 'trans'): number => Math.sqrt(off.reduce((t, o) => t + o[k] ** 2, 0) / off.length);
    expect(off).toHaveLength(46);
    expect(rms('cis')).toBeLessThan(0.7);
    expect(rms('trans')).toBeLessThan(0.5);
    // (acrylamide's cis coupling, 7.9 Hz, is far below every other carbonyl's)
    expect(off.filter((o) => Math.abs(o.cis) > 1.5 || Math.abs(o.trans) > 1.5).map((o) => o.x)).toEqual(['CONH2']);
  });

  it('are as in another set of measurements, that none of the values came from', () => {
    // J. Am. Chem. Soc. 1969, 91, 5287, as listed in H. J. Reich's NMR notes, section 5-HMR-5.13 (organicchemistrydata.org)
    for (const [el, cis, trans] of [['H', 11.6, 19.1], ['C', 10.4, 17.2], ['O', 7.0, 14.3], ['F', 4.7, 12.7], ['Si', 14.8, 20.4]] as const) {
      const got = vinyl(el);
      expect(Math.abs(got.cis - cis), el).toBeLessThan(0.7);
      expect(Math.abs(got.trans - trans), el).toBeLessThan(0.7);
    }
  });

  it('follow the electronegativity of an element none was measured for', () => {
    // no source needed: the order only. Boron and tin are less electronegative than carbon, so both couplings are larger than propene's.
    for (const el of ['B', 'Sn']) { expect(vinyl(el).cis).toBeGreaterThan(vinyl('C').cis); expect(vinyl(el).trans).toBeGreaterThan(vinyl('C').trans); }
  });
});

describe('a vinyl H next to CF3', () => {
  it('has the coupling to the three F measured in (E)-CF3CH=CHR, apart from its cis coupling', () => {
    // CF3–CH= is a dq with 6.6 Hz (R phenyl), 6.4 (cyclohexyl), 6.3 (isopropyl) and 6.2 (tert-butyl): supporting information of
    // P. V. Ramachandran and B. Otoo, Chem. Commun. 2015, C5CC03230J
    const F = { el: 'F', arom: false, h: 0 };
    const g: JGraph = { atoms: [C(2), C(1), C(0), F, F, F], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }, ...[3, 4, 5].map((v) => ({ u: 2, v, o: 1 }))] };
    for (const c of predictCouplings(g).filter((x) => x.a === 1 && x.b >= 3)) expect(Math.abs(c.j - 6.4)).toBeLessThan(0.3);
    expect(protonGroups(g, [5.9, 6.1, NaN, NaN, NaN, NaN], ['a', 'b', 'c', 'd', 'e', 'f']).find((x) => x.atoms.includes(1))!.mult).toBe('ddq');
  });
});
