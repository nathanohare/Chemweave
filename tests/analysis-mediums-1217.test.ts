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
import { CLUSTER_CAP, predictSpectrum, sampleSpectrum } from '../src/chem/nmr/spectrum';

describe('a density in a unit the readers do not take', () => {
  it('is never read as g/mL', () => {
    for (const t of ['1.2 (g/L)', '1.2/L', '1.2, mg/mL', '0.98 (lb/gal)', '1.2 (g L−1)', '1.2 (g·L-1)', '1.2 (g per L)', '1.2 (g/100 mL)', '1.2 (g/dL)']) expect(readDensity([t]), t).toBeNull();
    for (const t of ['1.2 (g/L)', '1.2/L', '1.2, mg/mL', '1.2 g/dL', '1.2 (g L−1)', '1.2 (g·L-1)', '1.2 (g per L)', '1.2 (g/100 mL)']) expect(densityCell(t)?.value ?? null, t).toBeNull();
    // (the units they take, and a bare number with its temperatures, are still read)
    expect(readDensity(['1.05 g/mL'])).toBe(1.05);
    expect(readDensity(['0.98 at 20 °C/4 °C'])).toBe(0.98);
    expect(densityCell('1.05 g/mL')?.value).toBe(1.05);
  });
  it('reads a bare number whose unit is g/mL or equal to it, and kg/m³ as a thousandth', () => {
    // 1 g/mL = 1 g/cm³ = 1 g/cc = 1 kg/L = 1 kg/dm³ = 1000 kg/m³ (SI: 1 L = 1 dm³ = 1000 cm³,
    // BIPM, The International System of Units, 9th ed., 2019, table 8)
    const same: [string, number][] = [['1.2 (g/mL)', 1.2], ['0.79 (g/cm³)', 0.79], ['1.05 (g/cc)', 1.05], ['1.05, g/mL', 1.05], ['1.2 (kg/L)', 1.2], ['1.2 (kg/dm³)', 1.2], ['1.2 (g cm−3)', 1.2], ['1050 (kg/m3)', 1.05]];
    for (const [t, v] of same) {
      expect(readDensity([t]), t).toBeCloseTo(v, 9);
      expect(densityCell(t)?.value, t).toBeCloseTo(v, 9);
    }
    // (another value's unit elsewhere in the text is not this number's)
    for (const t of ['0.79 at 20 °C, 6.59 lb/gal', '0.79 at 20 °C, solubility 5 g/L in water', '0.79 at 20 °C (solubility 1.2 g/100 mL)', '0.79 at 20 °C (MW 46.07 g/mol)']) {
      expect(readDensity([t]), t).toBe(0.79);
      expect(densityCell(t)?.value, t).toBe(0.79);
    }
  });
});

describe('a density\'s unit written after its temperature, or on the next line', () => {
  it('is still the number\'s unit, so g/L, kg/m³ and lb/gal are not read as g/mL', () => {
    // (1.2 kg/m³ is 0.0012 g/mL, a gas's density, outside the 0.05 to 25 g/mL the readers take:
    // 1 kg/m³ = 0.001 g/mL, BIPM, The International System of Units, 9th ed., 2019, table 8)
    for (const t of ['1.2 at 20 °C (g/L)', '1.2 @ 20 °C, g/L', '1.2 (20 °C, g/L)', '1.2 at 20 °C (kg/m3)', '1.2 at 20 deg C (kg/m3)', '1.2 at 20 °C (lb/gal)', '1.2 (units: g/L)']) {
      expect(readDensity([t]), t).toBeNull();
      expect(densityCell(t)?.value ?? null, t).toBeNull();
    }
    for (const t of ['1.2 (g/L)\nat 20 °C', '1.2 (g/L)\r\nfoo', '1.2\n(g/L)']) expect(readDensity([t]), JSON.stringify(t)).toBeNull();
    for (const t of ['1.2 [g/L]', '1.2 – g/L']) expect(densityCell(t)?.value ?? null, t).toBeNull();
  });
  it('reads one whose unit after the temperature is g/mL, or written as words, and leaves another value\'s unit alone', () => {
    // (1 g/cm³ = 1 g/mL = 1 g/cc; 1050 kg/m³ = 1.05 g/mL: BIPM, SI Brochure, 9th ed., 2019, table 8)
    for (const t of ['1.2 at 20 °C (g/mL)', '1.2 (g/cu.cm)', '1.2 (g/c.c.)', '1.2 (grams per cubic centimeter)']) {
      expect(readDensity([t]), t).toBeCloseTo(1.2, 9);
      expect(densityCell(t)?.value, t).toBeCloseTo(1.2, 9);
    }
    expect(densityCell('Density: 1.2 at 20 °C (g/mL)')?.value).toBeCloseTo(1.2, 9);
    expect(readDensity(['1050 at 20 °C (kg/m3)'])).toBeCloseTo(1.05, 9);
    expect(densityCell('1050 at 20 °C (kg/m3)')?.value).toBeCloseTo(1.05, 9);
    expect(readDensity(['0.79 at 20 °C, 6.59 lb/gal\n'])).toBe(0.79);
    expect(densityCell('0.79 @ 20 °C, 6.59 lb/gal')?.value).toBe(0.79);
  });
});

describe('a density written in kg/m^3', () => {
  it('is read by the Analysis panel as a thousandth, as kg/m3 is', () => {
    // (1050 kg/m³ = 1.05 g/mL: 1 kg/m³ = 0.001 g/mL, BIPM, SI Brochure, 9th ed., 2019, table 8)
    expect(readDensity(['1050 kg/m^3'])).toBeCloseTo(1.05, 9);
    expect(readDensity(['1,050 kg/m ^ 3 at 20 °C'])).toBeCloseTo(1.05, 9);
  });
});

describe('a density\'s unit in brackets, then more', () => {
  // (1 kg/m³ = 0.001 g/mL; 1 g/cm³ = 1 g/mL: BIPM, The International System of Units, 9th ed., 2019, table 8)
  it('leaves a vapor\'s density tagged after its bracketed unit alone', () => {
    for (const t of ['105 (kg/m³) (vapor)', '105 (kg/m3) (gas)']) {
      expect(readDensity([t]), t).toBeNull();
      expect(densityCell(t)?.value ?? null, t).toBeNull();
    }
    // (the liquid's is still read, and another value's tag after a comma is not this one's)
    expect(readDensity(['1050 (kg/m3) (liquid)'])).toBeCloseTo(1.05, 9);
  });
  it('reads a low density written in g/mL as such', () => {
    expect(readDensity(['0.125 (g/mL)'])).toBeCloseTo(0.125, 9);
    expect(readDensity(['0.125 g/mL'])).toBeCloseTo(0.125, 9);
    // (a number with no unit at all still needs to be above 0.3)
    expect(readDensity(['0.125'])).toBeNull();
  });
  it('reads cm^-3 as cm³', () => {
    for (const t of ['1.2 (mg cm^-3)', '1.2 (mg cm^−3)']) {
      expect(readDensity([t]), t).toBeNull();
      expect(densityCell(t)?.value ?? null, t).toBeNull();
    }
    expect(readDensity(['1.2 (g cm^-3)'])).toBeCloseTo(1.2, 9);
    expect(densityCell('1.2 (g cm^-3)')?.value).toBeCloseTo(1.2, 9);
  });
  it('sees the unit past a line break later in the text', () => {
    expect(readDensity(['1.2 (g/L)\nmeasured in water'])).toBeNull();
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
  it('adds no other job\'s thermal corrections to a composite energy, which holds its own zero-point energy', () => {
    // (a G4 (0 K) energy is E + ZPE; the frequency job's G − E holds its own ZPE too, so adding it
    // would count the zero-point energy twice: Ochterski, "Thermochemistry in Gaussian", 2000)
    const g4 = job('#p g4 geom=check guess=read', [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles', ' G4(0 K)=              -76.380000 G4 Energy=              -76.377000']);
    const r = readQmOutput([freq, g4].join('\n'), 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-76.38, 9);
    expect(r.free).toBeNull();
    expect(r.enthalpy).toBeNull();
    expect(r.note).toMatch(/zero-point energy/);
    expect(r.note).not.toMatch(/add job/);
  });
  it('says so when the frequency job\'s own energy is missing and its values are taken as they are', () => {
    const noE = job('#p freq b3lyp/6-31g(d)', [' Sum of electronic and thermal Enthalpies=           -76.385000', ' Sum of electronic and thermal Free Energies=        -76.408000'], true);
    const r = readQmOutput([noE, job('#p ccsd(t)/cc-pvtz geom=check guess=read', [' SCF Done:  E(RHF) =  -76.0570000     A.U. after    9 cycles', ' CCSD(T)= -0.76332141577D+02'])].join('\n'), 'h2o.log')!;
    expect(r.free).toBeCloseTo(-76.408, 9);
    expect(r.note).toMatch(/not corrected/);
    expect(r.note).not.toMatch(/add job/);
  });
  it('says so at the same level too', () => {
    const noE = job('#p freq b3lyp/6-31g(d)', [' Sum of electronic and thermal Enthalpies=           -76.385000', ' Sum of electronic and thermal Free Energies=        -76.408000'], true);
    const same = readQmOutput([noE, job('#p b3lyp/6-31g(d) geom=check guess=read', [' SCF Done:  E(RB3LYP) =  -76.4100000     A.U. after    9 cycles'])].join('\n'), 'h2o.log')!;
    expect(same.free).toBeCloseTo(-76.408, 9);
    expect(same.note).toMatch(/job 1's electronic energy was not found/);
  });
  it('pairs no frequency job on another charge or spin state with the energy', () => {
    // (a neutral water's thermal corrections with its radical cation's energy: two species)
    const cation = job('#p ccsd(t)/cc-pvtz', [' Charge =  1 Multiplicity = 2', ' SCF Done:  E(UHF) =  -75.6500000     A.U. after    9 cycles', ' CCSD(T)= -0.75880000000D+02']);
    const neutral = freq.replace(' SCF Done', ' Charge =  0 Multiplicity = 1\n SCF Done');
    const r = readQmOutput([neutral, cation].join('\n'), 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-75.88, 9);
    expect(r.free).toBeNull();
    expect(r.enthalpy).toBeNull();
    expect(r.note).toMatch(/another charge or spin state/);
    // (the same state on both: paired as before)
    const same = readQmOutput([neutral, cation.replace('Charge =  1 Multiplicity = 2', 'Charge =  0 Multiplicity = 1')].join('\n'), 'h2o.log')!;
    expect(same.free).toBeCloseTo(-75.88 + (-76.408 - -76.4089533), 9);
    // ORCA: each job's * xyz charge multiplicity line
    const orca = (first: string, second: string) => [' O   R   C   A', '|  1> ! B3LYP def2-SVP Opt Freq', `|  2> * xyz ${first}`, '|  3> O 0 0 0', '|  4> *', '|  5> $new_job', '|  6> ! DLPNO-CCSD(T) def2-TZVP def2-TZVP/C', `|  7> * xyz ${second}`, '|  8> O 0 0 0', '|  9> *',
      '                         JOB NUMBER  1', 'FINAL SINGLE POINT ENERGY       -76.400000000', 'Total Enthalpy                    ...    -76.380000 Eh', 'Final Gibbs free energy         ...    -76.402000 Eh',
      '                         JOB NUMBER  2', 'FINAL SINGLE POINT ENERGY       -75.900000000', '                             ****ORCA TERMINATED NORMALLY****'].join('\n');
    expect(readQmOutput(orca('0 1', '1 2'), 'h2o.out')!.free).toBeNull();
    expect(readQmOutput(orca('0 1', '0 1'), 'h2o.out')!.free).toBeCloseTo(-75.9 + (-76.402 - -76.4), 9);
  });
  it('adds no thermal corrections to the SCF energy of a job whose correlated energy is missing', () => {
    const r = readQmOutput([freq, job('#p ccsd(t)/cc-pvtz geom=check guess=read', [' SCF Done:  E(RHF) =  -76.0570000     A.U. after    9 cycles'])].join('\n'), 'h2o.log')!;
    expect(r.missing).toBe('CCSD(T)');
    expect(r.scf).toBeCloseTo(-76.057, 9);
    expect(r.free).toBeNull();
    expect(r.enthalpy).toBeNull();
    expect(r.note).toMatch(/CCSD\(T\) energy was not found/);
  });
  it('takes an earlier frequency job\'s corrections past a composite job that is not the energy\'s', () => {
    const g4 = job('#p g4 geom=check guess=read', [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles', ' G4(0 K)=              -76.380000 G4 Energy=              -76.377000',
      ' G4 Enthalpy=           -76.376000 G4 Free Energy=        -76.398000']) + '\n Link1:  Proceeding to internal job step number  2.';
    const r = readQmOutput([freq, g4, job('#p ccsd(t)/cc-pvtz geom=check guess=read', [' SCF Done:  E(RHF) =  -76.0570000     A.U. after    9 cycles', ' CCSD(T)= -0.76332141577D+02'])].join('\n'), 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-76.332141577, 9);
    expect(r.free).toBeCloseTo(-76.332141577 + (-76.408 - -76.4089533), 9);
    expect(r.theory).toBe('CCSD(T)/cc-pVTZ//B3LYP/6-31G(d)');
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
  it('a CF2= carbon and an imine N–H keep the 20 Hz they had (vinyl fluoride\'s values are for one F on a C=C)', () => {
    // (1,1-difluoroethene's own cis and trans couplings were not confirmed from a source here)
    const g: JGraph = { atoms: [A('C', 2), A('C', 0), A('F', 0), A('F', 0)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }, { u: 1, v: 3, o: 1 }] };
    for (const f of [2, 3]) expect(predictCouplings(g).filter((c) => c.a === 0 && c.b === f).map((c) => [c.j, c.kind, c.hk])).toEqual([[20, 'HF-vic-sp2', undefined]]);
    // HN=CH–F (an imine): no alkene cis/trans
    const im: JGraph = { atoms: [A('N', 1), A('C', 1), A('F', 0)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }] };
    expect(hf(im, 0).map((c) => [c.j, c.kind])).toEqual([[20, 'HF-vic-sp2']]);
  });
  it('an H across from one F takes its side from the bond\'s E/Z label', () => {
    // CH3–CH=CH–F: in (Z)-1-fluoropropene the F is on the CH3's side, so trans to the H on C2;
    // in the E isomer cis to it
    const prop = (ez: 'E' | 'Z'): JGraph => ({ atoms: [A('C', 3), A('C', 1), A('C', 1), A('F', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 2, ez }, { u: 2, v: 3, o: 1 }] });
    expect(hf(prop('Z'), 1).map((c) => [c.j, c.kind])).toEqual([[TRANS, 'HF-trans']]);
    expect(hf(prop('E'), 1).map((c) => [c.j, c.kind])).toEqual([[CIS, 'HF-cis']]);
    // CH3–CH=C(F)Cl: the Cl outranks the F, so Z puts the F on the H's side
    const clf = (ez: 'E' | 'Z'): JGraph => ({ atoms: [A('C', 3), A('C', 1), A('C', 0), A('F', 0), A('Cl', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 2, ez }, { u: 2, v: 3, o: 1 }, { u: 2, v: 4, o: 1 }] });
    expect(hf(clf('Z'), 1).map((c) => c.j)).toEqual([CIS]);
    expect(hf(clf('E'), 1).map((c) => c.j)).toEqual([TRANS]);
  });
  it('gives each end of an (E,Z) diene its own coupling in the NMR table', () => {
    // F–CH=CH–CH2–CH2–CH=CH–F, the first double bond E (its CH cis to the F), the second Z (trans)
    const atoms = [A('F', 0), A('C', 1), A('C', 1), A('C', 2), A('C', 2), A('C', 1), A('C', 1), A('F', 0)];
    const g: JGraph = { atoms, bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 2, ez: 'E' }, { u: 2, v: 3, o: 1 }, { u: 3, v: 4, o: 1 }, { u: 4, v: 5, o: 1 }, { u: 5, v: 6, o: 2, ez: 'Z' }, { u: 6, v: 7, o: 1 }] };
    const codes = ['f', 'a', 'b', 'c', 'c', 'b', 'a', 'f'];
    const groups = protonGroups(g, [NaN, 6.5, 5.2, 2.2, 2.2, 5.2, 6.5, NaN], codes);
    const at = (i: number) => groups.find((gr) => gr.atoms.includes(i))!;
    expect(at(2)).not.toBe(at(5));
    expect(at(2).j.some((j) => Math.abs(j - CIS) < 0.5)).toBe(true);
    expect(at(5).j.some((j) => Math.abs(j - TRANS) < 0.5)).toBe(true);
    // (an (E,E) diene's ends stay one group)
    const ee: JGraph = { atoms, bonds: g.bonds.map((b) => (b.ez ? { ...b, ez: 'E' as const } : b)) };
    expect(protonGroups(ee, [NaN, 6.5, 5.2, 2.2, 2.2, 5.2, 6.5, NaN], codes).find((gr) => gr.atoms.includes(2))!.atoms).toEqual([2, 5]);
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

  /** Summed difference between two line shapes, each scaled to area 1 (0: the same; 2: no overlap). */
  const l1 = (a: Float64Array, b: Float64Array) => {
    const sa = a.reduce((t, v) => t + v, 0), sb = b.reduce((t, v) => t + v, 0);
    let d = 0;
    for (let i = 0; i < a.length; i++) d += Math.abs(a[i] / sa - b[i] / sb);
    return d;
  };
  /** A molecule from [element, H count, shift] atoms and single bonds; codes by element and shift. */
  const mol = (spec: [string, number, number][], bonds: [number, number][]) => ({
    g: { atoms: spec.map(([el, h]) => A(el, h)), bonds: bonds.map(([u, v]) => ({ u, v, o: 1 })) } as JGraph,
    h1: spec.map(([, h, x]) => (h ? x : NaN)), codes: spec.map(([el, h, x]) => `${el}${h}${x}`),
  });
  /** `arms` copies of a chain of CH2/CH3 at `shifts` on atom 0 (the centre), after the centre's own `more` atoms. */
  const arms = (centre: string, n: number, shifts: number[], more: [string, number, number][] = [], moreBonds: [number, number][] = []) => {
    const spec: [string, number, number][] = [[centre, 0, 0], ...more], bonds: [number, number][] = [...moreBonds];
    for (let k = 0; k < n; k++) shifts.forEach((x, i) => { spec.push(['C', i === shifts.length - 1 ? 3 : 2, x]); bonds.push([i ? spec.length - 2 : 0, spec.length - 1]); });
    return mol(spec, bonds);
  };
  // The exact simulation: Accurate with no size limit, so every coupled set of protons is one
  // cluster (here the copies, which do not couple to each other, are each one small cluster)
  const exact = (m: ReturnType<typeof mol>, sf: number) => {
    const was = CLUSTER_CAP.accurate;
    CLUSTER_CAP.accurate = 16;
    try { return predictSpectrum(m.g, m.h1, m.codes, sf, 'accurate'); } finally { CLUSTER_CAP.accurate = was; }
  };
  // (the shifts are illustrative round numbers, not chemistry checked here: each case compares the
  // program with its own exact simulation, so no outside value is asserted)
  const COPIES: [string, ReturnType<typeof mol>, number][] = [
    ['CH3O–SiEt3, 400 MHz', arms('Si', 3, [0.58, 0.96], [['O', 0, 0], ['C', 3, 3.45]], [[0, 1], [1, 2]]), 400],
    ['NEt3, 60 MHz', arms('N', 3, [2.53, 1.03]), 60],
    ['Bu2O, 400 MHz', arms('O', 2, [3.4, 1.55, 1.37, 0.92]), 400],
  ];
  for (const [name, m, sf] of COPIES) {
    it(`copies that do not couple to each other are each simulated exactly: ${name}`, () => {
      // (the tie rule once joined all the copies into one cluster too big for any quality, so
      // Balanced and Accurate fell to first order: 8 lines for CH3O–SiEt3 against the exact 32)
      const ex = exact(m, sf);
      for (const q of ['balanced', 'accurate'] as const) {
        const s = predictSpectrum(m.g, m.h1, m.codes, sf, q);
        expect(s.lines.hz.length, q).toBe(ex.lines.hz.length);
        expect(l1(sampleSpectrum(s, 4, -0.2, 8000).y, sampleSpectrum(ex, 4, -0.2, 8000).y), q).toBeLessThan(0.001);
      }
    }, 30000);
  }
  it('a symmetric twelve-carbon chain and a ring of eight CH2 are still simulated beyond first order', () => {
    // CH3(CH2)10CH3 with shifts symmetric about the middle, and a ring of eight CH2 at 1.6 and 1.4
    // ppm in turn. Neither fits one cluster. Reference numbers from the exact simulation of the
    // parent commit (before the tie rule; counted with this file's settings): Accurate gave 11676
    // lines for the chain and 9753 for the ring, Balanced 2860 for the ring; with all of each tie
    // group left to first order the chain gave 3034 lines on Accurate and the ring 10 on both
    // (first order is 10). With no size limit the ring's exact simulation has 74997 lines and
    // differs from first order by 0.60, from the parent's Balanced by 0.18.
    const sh = [0.88, 1.27, 1.29, 1.3, 1.31, 1.32, 1.32, 1.31, 1.3, 1.29, 1.27, 0.88];
    const chainMol = mol(sh.map((x, i): [string, number, number] => ['C', i === 0 || i === 11 ? 3 : 2, x]), sh.slice(1).map((_, i): [number, number] => [i, i + 1]));
    expect(predictSpectrum(chainMol.g, chainMol.h1, chainMol.codes, 400, 'accurate').lines.hz.length).toBeGreaterThan(10000);
    const r = [1.6, 1.4, 1.6, 1.4, 1.6, 1.4, 1.6, 1.4];
    const ring = mol(r.map((x): [string, number, number] => ['C', 2, x]), r.map((_, i): [number, number] => [i, (i + 1) % 8]));
    expect(predictSpectrum(ring.g, ring.h1, ring.codes, 400, 'accurate').lines.hz.length).toBeGreaterThan(5000);
    expect(predictSpectrum(ring.g, ring.h1, ring.codes, 400, 'balanced').lines.hz.length).toBeGreaterThan(1000);
  }, 60000);
});
const DIFF = 0.05;
