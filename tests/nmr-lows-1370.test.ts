// NMR, properties and analysis lows (batch issue 1370). Each describe is one fix; each has a test
// that fails on the code before it. Structures and rows are made up here in code. No chemistry
// value is taken from the program's own output: an expected value is either what was typed in, or
// a comparison of two results of the same program that must agree (an isotope label that does
// not couple is the same as no atom there; two spellings of one adduct are one ion).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { ionCounts, isotopePattern, joback, labeledIon } from '../src/chem/analysis';
import { parseAdduct } from '../src/chem/hrms';
import { readDensity, readPressure, readTemperature } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';
import type { JGraph } from '../src/chem/nmr/coupling';
import { isotopeValue } from '../src/sheet/isotopes';
import { propertyValue, type MolProps } from '../src/sheet/properties';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { saltFragment } from '../src/chem/species';
import { checkKey, checkRows, isExchangeableH } from '../src/ui/nmr-panel';
import { ionInfo } from '../src/ui/analysis-panel';
import * as si from '../src/si/chem';
import type { FragmentResult } from '../src/worker/chem-worker';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

// Masses (u) from AME2020 (M. Wang et al., Chin. Phys. C 2021, 45, 030003): 1H 1.00782503223, 2H
// 2.01410177812, 3H 3.0160492779; the electron 5.48579909065e-4 u (CODATA 2018, E. Tiesinga et al.,
// Rev. Mod. Phys. 2021, 93, 025010); 12C is 12 u by definition.
const H1 = 1.00782503223, D2 = 2.01410177812, T3 = 3.0160492779, ELECTRON = 5.48579909065e-4;

const isError = (v: unknown): boolean => typeof v === 'object' && v !== null && 'code' in v;
const molProps = (formula: string, smiles: string, exact: number): MolProps => ({ formula, mw: exact, exact, charge: 0, smiles, inchikey: '', clogp: null, tpsa: 0, hbd: 0, hba: 0, rotb: 0 });

describe('Knowledge Base ▸ a molar mass is not a density', () => {
  it('does not read "1.2 g mol-1" as a density of 1.2', () => {
    expect(densityCell('1.2 g mol-1')?.value ?? null).toBeNull();
  });
  it('does not read a molar mass in the spellings of a unit, with a number in the density range', () => {
    // 12.0 g/mol: carbon's molar mass is 12.011 g/mol (IUPAC), in the 0.05 to 25 range of a density
    for (const u of ['g·mol−1', 'g mol-1', 'g.mol-1', 'g*mol-1', 'g (mol-1)', 'gmol-1', 'g/mole', 'g per mole', 'g moles-1', 'mg mmol-1', 'g mols-1', 'kg kmol-1']) {
      expect(densityCell(`12.0 ${u}`)?.value ?? null, u).toBeNull();
      expect(readDensity([`12.0 ${u}`]), u).toBeNull();
    }
  });
  it('still reads real densities', () => {
    expect(densityCell('1.2 g/mL')?.value).toBe(1.2);
    expect(readDensity(['1.2 g/mL'])).toBe(1.2);
  });
});

describe('Knowledge Base ▸ a density with a decimal comma', () => {
  it('does not read "1,25 g/mL" as 1', () => {
    expect(densityCell('1,25 g/mL')?.value ?? null).toBeNull();
    expect(densityCell('0,9 g/cm3')?.value ?? null).toBeNull();
  });
  it('still reads kg/m3 and a plain list', () => {
    expect(densityCell('1.25 g/mL')?.value).toBe(1.25);
    expect(densityCell('1050 kg/m3')?.value).toBe(1.05);
  });
});

describe('Predicted NMR ▸ a pasted report stays whichever atom of a grouped salt is picked', () => {
  it('builds the same atoms, molfile map and Check Data key from the cation or from its grouped counterion', () => {
    // a bromide drawn first (the lowest id), grouped with a two-atom cation
    const doc = new Doc();
    let br = 0, c = 0, n = 0;
    doc.edit('p', () => {
      br = doc.addAtom(0, 0, 35, { charge: -1, grp: 1 } as never).id;
      c = doc.addAtom(60, 0, 6, { grp: 1 } as never).id;
      n = doc.addAtom(90, 0, 7, { charge: 1, grp: 1 } as never).id;
    });
    doc.edit('b', () => { doc.addBond(c, n, 1); });
    const keyOf = (id: number) => { const ex = toMolfile(doc, saltFragment(doc, id), ''); return { map: ex.map, key: checkKey(ex.molblock, ex.map) }; };
    expect([...saltFragment(doc, n)]).toEqual([br, c, n]);
    expect([...saltFragment(doc, br)]).toEqual([br, c, n]);
    expect(keyOf(br)).toEqual(keyOf(n));
    expect(keyOf(c)).toEqual(keyOf(n));
  });
});

describe('Check Data ▸ which hydrogens count as exchangeable', () => {
  const els = ['O', 'N', 'S', 'Se', 'Te', 'Si', 'P', 'B', 'C'];
  const graph: JGraph = { atoms: els.map((el) => ({ el, arom: false, h: 1 })), bonds: [] };
  it('treats an H on O, N, S, Se or Te as exchanging and Si-H, P-H, B-H, C-H as not', () => {
    expect(els.map((_, i) => isExchangeableH(graph, i))).toEqual([true, true, true, true, true, false, false, false, false]);
  });
  it('marks the rows it builds for the pasted list the same way', () => {
    const rows = els.map((el, i) => ({ atoms: [i], numbers: [i + 1], label: `${el}H`, hCount: 1, h1: { value: 2, spread: 1 }, mult: 's', j: [] }));
    const got = checkRows({ rows: rows as never, graph }, '1H').rows;
    expect(got.map((r) => r.exchangeable)).toEqual([true, true, true, true, true, false, false, false, false]);
  });
});

describe('Lab Calculator ▸ density, temperature and pressure written with a leading point', () => {
  it('reads ".9 g/mL" as 0.9 after any other character, not 9', () => {
    for (const t of ['.9 g/mL', 'Density: .9 g/mL', '~.9 g/mL', '≈.9 g/mL', '[.9 g/mL', 'Density,.9 g/mL', '(.9 g/mL)', 'd=.9 g/mL']) {
      expect(readDensity([t]), t).toBe(0.9);
    }
    // a minus sign stays one: -0.9 is no density
    expect(readDensity(['Value -.9 g/mL'])).toBe(readDensity(['Value -0.9 g/mL']));
    expect(readDensity(['Value -.9 g/mL'])).not.toBe(9);
  });
  it('reads a temperature and a pressure written with a leading point', () => {
    expect(readTemperature(['mp .5 °C'])).toBe(0.5);
    expect(readTemperature(['mp ~.5 °C'])).toBe(0.5);
    expect(readPressure(['Vapor pressure: .5 kPa'])).toBeCloseTo(0.5, 8);
  });
  it('keeps the point of an abbreviation', () => {
    expect(readTemperature(['b.p.78 °C'])).toBe(78);
    expect(readTemperature(['bp.78 °C'])).toBe(78);
  });
});

describe('Lab Calculator ▸ a relative density with a decimal comma', () => {
  it('does not read "1,25" as 1 or "0,9" as 0', () => {
    expect(readDensity(['Relative density (water = 1): 1,25'])).toBeNull();
    expect(readDensity(['Specific gravity: 0,9'])).toBeNull();
    expect(readDensity(['Relative density (water = 1): 12,5'])).toBeNull();
  });
  it('still reads one with a point, with a comma and a space after it, and holds it to the density range', () => {
    expect(readDensity(['Relative density (water = 1): 1.25'])).toBe(1.25);
    expect(readDensity(['Specific gravity: 0.9, 20 °C'])).toBe(0.9);
    expect(readDensity(['0.98, 20 °C'])).toBe(0.98);
    expect(readDensity(['Specific gravity: 0.001'])).toBeNull();
    expect(readDensity(['Specific gravity: 99'])).toBeNull();
  });
  it('does not read "1,25 g/mL" as 1', () => {
    expect(readDensity(['1,25 g/mL'])).toBeNull();
    expect(readDensity(['1.25 g/mL'])).toBe(1.25);
  });
});

describe('Analysis ▸ an adduct that takes H and D, or adds D and takes H', () => {
  const ion = (mol: Record<string, number>, a: string) => { const r = ionCounts(new Map(Object.entries(mol)), parseAdduct(a)); return r && Object.fromEntries(r); };
  it('gives the same ion for [M-H-D]2- and [M-D-H]2- of a molecule with D and T', () => {
    const mol = { C: 1, O: 1, D: 1, '[3H]': 1 };
    expect(ion(mol, '[M-H-D]2-')).not.toBeNull();
    expect(ion(mol, '[M-H-D]2-')).toEqual(ion(mol, '[M-D-H]2-'));
  });
  it('takes the H of CT4 from a T and keeps the D the adduct brings, in either spelling', () => {
    // CT4 loses H (none, so a T) and gains D: CT3D
    const want = { C: 1, '[3H]': 3, D: 1 };
    expect(ion({ C: 1, '[3H]': 4 }, '[M-H+D]-')).toEqual(want);
    expect(ion({ C: 1, '[3H]': 4 }, '[M+D-H]-')).toEqual(want);
  });
  it('is the same in the SI Project: [M-H-D]2- and [M-D-H]2- of CO with D and T, and CT4', () => {
    const info = si.infoFromCounts(new Map([['C', 1], ['O', 1], ['2H', 1], ['3H', 1]]));
    const a = si.ionMz(info, '[M-H-D]2-'), b = si.ionMz(info, '[M-D-H]2-');
    expect(a.mz).toBeCloseTo(b.mz, 10);
    expect(a.formula).toBe(b.formula);
    // CT3D, 12 + 3 T + D, one electron more
    const ct4 = si.infoFromCounts(new Map([['C', 1], ['3H', 4]]));
    const want = 12 + 3 * T3 + D2 + ELECTRON;
    expect(si.ionMz(ct4, '[M-H+D]-').mz).toBeCloseTo(want, 6);
    expect(si.ionMz(ct4, '[M+D-H]-').mz).toBeCloseTo(want, 6);
  });
});

describe('Analysis ▸ an ion with no atoms left has no m/z or pattern', () => {
  it('is no ion in the ion counts and the labeled ion', () => {
    expect(ionCounts(new Map([['H', 2], ['O', 1]]), parseAdduct('[M-H2O]+'))).toBeNull();
    expect(ionCounts(new Map([['H', 1]]), parseAdduct('[M-H]+'))).toBeNull();
    expect(labeledIon(new Map([['H', 2], ['O', 1]]), parseAdduct('[M-H2O]+'), 'O')).toBeNull();
    // (an ion that keeps an atom is one)
    expect(ionCounts(new Map([['H', 2]]), parseAdduct('[M-H]+'))).not.toBeNull();
  });
  it('gives the Analysis panel no ion for [M-H2O]+ of water, [M-H]+ of H2 gets one', () => {
    const r = (counts: Record<string, number>, smiles: string, exact: number) => ({ smiles, charge: 0, exact, props: { counts } }) as unknown as FragmentResult;
    expect(ionInfo(r({ H: 2, O: 1 }, 'O', 2 * H1 + 15.99491461957), '[M-H2O]+')).toBeNull();
    expect(ionInfo(r({ H: 1 }, '[H]', H1), '[M-H]+')).toBeNull();
    expect(ionInfo(r({ H: 2 }, '[H][H]', 2 * H1), '[M-H]+')).not.toBeNull();
  });
  it('gives the sheet\'s HRMS and isotope functions an error', () => {
    expect(isError(propertyValue('HRMS', molProps('H2O', 'O', 2 * H1 + 15.99491461957), ['[M-H2O]+']))).toBe(true);
    expect(isError(propertyValue('HRMS', molProps('H', '[H]', H1), ['[M-H]+']))).toBe(true);
    expect(isError(isotopeValue('ISOMZ', { formula: 'H2O' }, '[M-H2O]+', 0))).toBe(true);
    expect(isotopePattern(new Map(), 1, 0)).toBeNull();
  });
  it('gives the SI Project an error for the m/z and the pattern', () => {
    const water = si.infoFromCounts(new Map([['H', 2], ['O', 1]]));
    expect(() => si.ionMz(water, '[M-H2O]+')).toThrow(/every atom/);
    expect(() => si.isotopePattern(water, '[M-H2O]+')).toThrow(/every atom/);
    expect(si.ionMz(water, '[M+H]+').mz).toBeGreaterThan(18);
  });
});

describe('Joback estimates ▸ a protonated nitrile', () => {
  it('is turned down as a charged atom, while a neutral nitrile is still estimated', () => {
    const neutral = joback(jsonOf('CC#N'));
    expect(neutral.tb).not.toBeNull();
    const cation = joback(jsonOf('CC#[NH+]'));
    expect(cation.tb).toBeNull();
    expect(cation.missing).toMatch(/charged/);
  });
});

describe('Analysis ▸ the mass of an ion that loses D with a radionuclide label that cannot be placed', () => {
  it('weighs the lost D as D, not as H', () => {
    // a fully deuterated carbon with a 14C label the isotope table cannot place: no H is left, so
    // the H the adduct takes is a D, 2H - 1H heavier (AME2020, M. Wang et al., Chin. Phys. C 2021,
    // 45, 030003: 2.01410177812 and 1.00782503223 u)
    const base = new Map<string, number>([['C', 1], ['D', 4]]);
    const lab = labeledIon(base, parseAdduct('[M-H]-'), '[14C]([2H])([2H])([2H])[2H]');
    expect(lab).not.toBeNull();
    expect(lab!.loss).toBeCloseTo(D2 - H1, 8);
  });
});
