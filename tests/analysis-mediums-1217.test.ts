// NMR, properties and analysis mediums (batch 1217): densities in units the readers don't take,
// a single point paired with another level's frequencies, H–F couplings across a double bond,
// and which atoms join an NMR cluster when their couplings tie. Each test fails on the code
// before the fix. Where a value is chemistry its source is named beside it; the rest (sums of
// the numbers a test log gives) is arithmetic worked out by hand.

import { describe, expect, it } from 'vitest';
import { readDensity } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';
import { readQmOutput } from '../src/chem/qm-output';
import { predictCouplings, protonGroups, type JAtom, type JGraph } from '../src/chem/nmr/coupling';
import { predictSpectrum, sampleSpectrum } from '../src/chem/nmr/spectrum';

describe('a density in a unit the readers do not take', () => {
  it('is never read as g/mL', () => {
    for (const t of ['1.2 (g/L)', '1.2/L', '1.2, mg/mL', '1.2 (kg/dm³)', '0.98 (lb/gal)']) expect(readDensity([t]), t).toBeNull();
    for (const t of ['1.2 (g/L)', '1.2/L', '1.2, mg/mL', '1.2 g/dL']) expect(densityCell(t)?.value ?? null, t).toBeNull();
    // (the units they take, and a bare number with its temperatures, are still read)
    expect(readDensity(['1.05 g/mL'])).toBe(1.05);
    expect(readDensity(['0.98 at 20 °C/4 °C'])).toBe(0.98);
    expect(densityCell('1.05 g/mL')?.value).toBe(1.05);
  });
});

describe('a single point paired with another level\'s frequencies', () => {
  const job = (route: string, body: string[], first = false) => [
    ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
    ' ----------------------------------------------------------------------', ` ${route}`,
    ' ----------------------------------------------------------------------', ...body,
    ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
  const freq = job('#p opt freq b3lyp/6-31g(d)', [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles',
    ' Sum of electronic and thermal Enthalpies=           -76.385000', ' Sum of electronic and thermal Free Energies=        -76.408000'], true);
  it('adds the frequency job\'s thermal corrections to the higher level\'s energy', () => {
    // G = E_high + (G_low − E_low), H = E_high + (H_low − E_low): the thermal corrections as
    // Ochterski, "Thermochemistry in Gaussian" (Gaussian, Inc., 2000) defines them
    const r = readQmOutput([freq, job('#p ccsd(t)/cc-pvtz geom=check guess=read', [' SCF Done:  E(RHF) =  -76.0570000     A.U. after    9 cycles', ' CCSD(T)= -0.76332141577D+02'])].join('\n'), 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-76.332141577, 9);
    expect(r.free).toBeCloseTo(-76.332141577 + (-76.408 - -76.4089533), 9);
    expect(r.enthalpy).toBeCloseTo(-76.332141577 + (-76.385 - -76.4089533), 9);
    expect(r.theory).toBe('CCSD(T)/cc-pVTZ//B3LYP/6-31G(d)');
    expect(r.note).toMatch(/thermal corrections/);
  });
  it('takes no free energy from a composite job\'s own for a later job\'s energy', () => {
    // (a composite's (0 K) energy holds its zero-point energy: G − E there is no thermal correction)
    const g4 = job('#p g4', [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles', ' G4(0 K)=              -76.380000 G4 Energy=              -76.377000',
      ' G4 Enthalpy=           -76.376000 G4 Free Energy=        -76.398000'], true) + '\n Link1:  Proceeding to internal job step number  2.';
    const r = readQmOutput([g4, job('#p ccsd(t)/cc-pvtz geom=check guess=read', [' SCF Done:  E(RHF) =  -76.0570000     A.U. after    9 cycles', ' CCSD(T)= -0.76332141577D+02'])].join('\n'), 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-76.332141577, 9);
    expect(r.free).toBeNull();
    expect(r.enthalpy).toBeNull();
    expect(r.note).toMatch(/composite method/);
  });
});

const A = (el: string, h: number): JAtom => ({ el, arom: false, h });
const hf = (g: JGraph, h: number) => predictCouplings(g).filter((c) => (c.a === h || c.b === h) && g.atoms[c.a === h ? c.b : c.a].el === 'F');

describe('H–F couplings across a double bond, cis and trans', () => {
  // Vinyl fluoride: 3J(H,F) cis 20.1 Hz, trans 52.4 Hz (Emsley, Phillips and Wray, Prog. Nucl.
  // Magn. Reson. Spectrosc. 1976, 10, 83, section 4.3.2)
  const CIS = 20.1, TRANS = 52.4;
  it('vinyl fluoride: one =CH2 proton cis to the F, the other trans', () => {
    const g: JGraph = { atoms: [A('C', 2), A('C', 1), A('F', 0)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }] };
    expect(hf(g, 0).map((c) => c.j).sort((x, y) => x - y)).toEqual([CIS, TRANS]);
    // the =CH2 proton trans to the F is split by 52.4 Hz among its couplings, so its multiplet is
    // wider than that (with 20 Hz to both protons, neither is)
    for (const q of ['fast', 'balanced', 'accurate'] as const) {
      const s = predictSpectrum(g, [4.2, 6.2, NaN], ['a', 'b', 'f'], 400, q);
      const near = [...s.lines.hz].filter((x, k) => Math.abs(x / 400 - 4.2) < 0.3 && s.lines.intensity[k] > 0.01);
      expect(Math.max(...near) - Math.min(...near), q).toBeGreaterThan(TRANS);
    }
    // (and the table gives the =CH2 one row of two unlike protons, as for any terminal alkene)
    expect(protonGroups(g, [4.2, 6.2, NaN], ['a', 'b', 'f']).find((gr) => gr.atoms.includes(0))!.mult).toBe('m');
  });
  it('1,1-difluoroethene: each proton cis to one F and trans to the other, so not a triplet', () => {
    const g: JGraph = { atoms: [A('C', 2), A('C', 0), A('F', 0), A('F', 0)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }, { u: 1, v: 3, o: 1 }] };
    for (const f of [2, 3]) expect(predictCouplings(g).filter((c) => c.a === 0 && c.b === f).map((c) => c.j).sort((x, y) => x - y)).toEqual([CIS, TRANS]);
    const s = predictSpectrum(g, [4.2, NaN, NaN, NaN], ['a', 'b', 'f', 'f'], 400, 'fast');
    // a triplet has three lines; each proton here is a doublet of doublets
    expect(new Set([...s.lines.hz].map((x) => Math.round(x * 10))).size).toBeGreaterThan(3);
  });
  it('an H across from one F takes its side from the bond\'s E/Z label', () => {
    // CH3–CH=CH–F: in (Z)-1-fluoropropene the F is on the CH3's side, so trans to the H on C2;
    // in the E isomer cis to it
    const prop = (ez: 'E' | 'Z'): JGraph => ({ atoms: [A('C', 3), A('C', 1), A('C', 1), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 2, ez }, { u: 2, v: 3, o: 1 }] });
    expect(hf(prop('Z'), 1).map((c) => c.j)).toEqual([TRANS]);
    expect(hf(prop('E'), 1).map((c) => c.j)).toEqual([CIS]);
    // CH3–CH=C(F)Cl: the Cl outranks the F, so Z puts the F on the H's side
    const clf = (ez: 'E' | 'Z'): JGraph => ({ atoms: [A('C', 3), A('C', 1), A('C', 0), A('F', 0), A('Cl', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 2, ez }, { u: 2, v: 3, o: 1 }, { u: 2, v: 4, o: 1 }] });
    expect(hf(clf('Z'), 1).map((c) => c.j)).toEqual([CIS]);
    expect(hf(clf('E'), 1).map((c) => c.j)).toEqual([TRANS]);
  });
});

describe('which atoms join an NMR cluster when their couplings tie', () => {
  /** A chain of carbons, each 'CF3' or 'CH2', with its F atoms after it; `rev`: its bonds listed backwards. */
  function chain(segs: string[], shifts: number[], rev: boolean) {
    const atoms: JAtom[] = [], bonds: JGraph['bonds'] = [], h1: number[] = [], heavy: number[] = [];
    segs.forEach((s, k) => {
      const i = atoms.length;
      atoms.push(A('C', s === 'CF3' ? 0 : 2)); h1.push(s === 'CF3' ? NaN : shifts[k]); heavy.push(i);
      if (k) bonds.push({ u: heavy[k - 1], v: i, o: 1 });
      if (s === 'CF3') for (let f = 0; f < 3; f++) { atoms.push(A('F', 0)); h1.push(NaN); bonds.push({ u: i, v: atoms.length - 1, o: 1 }); }
    });
    if (rev) bonds.reverse();
    return { g: { atoms, bonds } as JGraph, h1, codes: atoms.map((_, i) => `a${h1[i]}${atoms[i].el}`) };
  }
  it('both ends of CF3(CH2)6CF3 are simulated alike on Balanced, as Accurate simulates them', () => {
    // (a consistency check of the program with itself: the CF3–CH2 ends are 0.45 ppm from their
    // neighbours, near first order, so Balanced and Accurate agree there when both ends are alike)
    const segs = ['CF3', 'CH2', 'CH2', 'CH2', 'CH2', 'CH2', 'CH2', 'CF3'], sh = [0, 2.05, 1.6, 1.4, 1.4, 1.6, 2.05, 0];
    for (const rev of [false, true]) {
      const c = chain(segs, sh, rev);
      const [b, a] = (['balanced', 'accurate'] as const).map((q) => sampleSpectrum(predictSpectrum(c.g, c.h1, c.codes, 400, q), 2.25, 1.85, 4000).y);
      const sa = a.reduce((t, v) => t + v, 0), sb = b.reduce((t, v) => t + v, 0);
      let d = 0;
      for (let i = 0; i < a.length; i++) d += Math.abs(a[i] / sa - b[i] / sb);
      expect(d, `bonds ${rev ? 'backwards' : 'forwards'}`).toBeLessThan(DIFF);
    }
  }, 30000);
});
const DIFF = 0.05;
