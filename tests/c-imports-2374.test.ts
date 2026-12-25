// @vitest-environment jsdom
//
// Issue #2374, what was left of #2127: headings of imported shift columns, vapor pressures, solvent pairs and
// mechanism arrows from typed ions. One describe for each line of changes/c-imports-2374.md, in its order; each
// has a test that fails on the code before the fix.

import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { startAt } from '../src/chem/arrow-ends';
import { readPressureAt } from '../src/chem/bench';
import { readVaporPressure } from '../src/chem/source-values';
import { explainPieces } from '../src/kb/glossary';
import { parseUserTable } from '../src/kb/tables';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const shiftOf = (h: string) => parseUserTable(`Name\t${h}\nx\t1.5`, 'Mine', 'mine')!.columns[1].shift ?? null;
const all = (headings: string[], want: string | null) => { for (const h of headings) expect(shiftOf(h), h).toBe(want); };

describe('an imported shift column of a kind of carbon', () => {
  it('is carbon\'s for a quaternary, carbonyl, ipso or axial carbon', () => {
    all(['δCq', 'δCO', 'δ CO (ppm)', 'δCipso', 'δC3ax', 'δC5eq (ppm)', 'δCquat', 'δCq (1H-13C HMBC)', 'δC (1H-13C HMBC)'], '13C');
  });
  it('is still a proton\'s for a group or a solvent', () => {
    all(['δ CO2Me', 'δCOOH', 'δCH3', 'δ CDCl3', 'δ CD3OD', 'δH3ax'], '1H');
  });
});

describe('an imported column of energies', () => {
  it('is no shift column', () => {
    all(['ΔH (kJ/mol)', 'ΔH°', 'ΔG‡ (kcal/mol)', 'ΔΔG‡', 'ΔS (J/mol K)', 'ΔS (J K−1 mol−1)', 'ΔCp', 'ΔTm (°C)', 'ΔpKa', 'ΔfH°', 'TΔS° (kJ/mol)', '−ΔH (kJ/mol)', 'Calc. ΔG (kcal/mol)', 'Δmp (°C)', 'Δee (%)', 'Δm (mg)', 'Δt (min)', 'Δλmax (nm)', 'Δν (cm−1)', 'Δε', 'Δ (mDa)', 'Δ (%)'], null);
  });
  it('is none beside a solvent or a letter for the solid state, where the unit is one of energy', () => {
    all(['ΔH° (s, kJ/mol)', 'ΔH (kJ/mol, DMSO)', 'ΔH (kcal mol−1, CDCl3)', 'ΔH (J/mol, m)', 'ΔH (J)', 'ΔH (M)', 'ΔH (T)', 'ΔcH° (kJ/mol)', 'ΔvapH', 'ΔH298 (kJ/mol)'], null);
    all(['ΔHf° (s)', 'ΔHf° (DMSO)', 'ΔCp (s)', 'ΔH298 (DMSO)', 'ΔH298 (s)', 'ΔH (J, DMSO)', 'ΔH (DMSO)'], null);
    // (a D or D3 is a density functional's dispersion correction, not deuterium)
    all(['ΔH (ωB97X-D)', 'ΔH (DFT-D, 298 K)', 'ΔH (B3LYP/D3-BJ)', 'ΔH (B3LYP-D3)', 'ΔH (b3lyp-d3)'], null);
    all(['ΔH (dt, 2H)', 'ΔH (br s)', 'ΔH (d6-acetone)', 'ΔH (TFA-d)', 'ΔH (CDCl3, J/Hz)', 'ΔH (d, J / Hz)', 'ΔH (ddd)', 'ΔH (CDCl3, apical)', 'ΔH (acetone-d6)', 'ΔH (DMSO-D6)', 'ΔH (nitrobenzene-d5)'], '1H');
  });
  it('stays one where the heading says shift, ppm or what else belongs to a spectrum', () => {
    all(['ΔH (ppm)', 'ΔH, mult (J in Hz)', 'ΔH (CDCl3)', 'ΔH (DMSO-d6)', 'ΔH (CD3OD, 25 °C)', 'ΔH (m, J)', 'ΔH, m', 'ΔH (s)', 'ΔH (d, J)', 'ΔH1', 'ΔHa', 'Δδ', 'Δδ (ppm)', 'Δ (ppm)'], '1H');
    all(['ΔC (ppm)', 'Δ 13C', 'ΔC (DMSO-d6)', 'ΔCq'], '13C');
  });
});

describe('an imported shift column of another nucleus with its two-dimensional experiment', () => {
  it('is the nucleus named first', () => {
    all(['δ 15N (1H-15N HMBC)', 'δ 31P (1H-31P HMBC)', 'δ 19F (1H-19F HOESY)', '15N (1H-15N HMBC), ppm', 'δ15N, 1H-15N HMBC', 'δP (1H-31P HMBC)', 'δN (1H-15N HMBC)', '15N δ (1H-15N HMBC)', 'Chemical shift 31P (1H-31P HMBC)'], null);
    all(['δ 1H (1H-15N HSQC)', '1H (1H-15N HSQC), ppm'], '1H');
    all(['δ 13C (1H-13C HMBC)'], '13C');
  });
});

describe('a vapor pressure with its temperature before "ca."', () => {
  it('keeps the temperature', () => {
    for (const t of ['Vapor pressure, (20 °C) ca. 12 hPa', 'Vapor pressure (20 °C) ca 12 hPa', 'Vapor pressure: (20 °C) approx. 12 hPa', '(20 °C) circa 12 hPa', '(20 °C) roughly 12 hPa', '(20 °C) ca. 12 hPa (50 °C) ca. 40 hPa']) {
      expect(readVaporPressure(t), t).toMatchObject({ v: 12, unit: 'hPa', q: '~', atC: 20 });
      expect(readPressureAt([t]), t).toMatchObject({ at: 20, q: '~' });
    }
  });
});

describe('the tooltips of a solvent pair or a reagent in solution', () => {
  const told = (t: string) => explainPieces(t).filter((p) => p.tip).map((p) => p.text);
  it('are there for the second name after a solvent with a prefix or a reagent', () => {
    for (const t of ['n-heptane-EtOAc', 'c-hexane-EtOAc', 'n-hexane-EtOAc', 'cyclohexane-EtOAc']) expect(told(t), t).toEqual(['EtOAc']);
    for (const t of ['n-BuLi-THF', 's-BuLi-THF', 't-BuOH-THF', 'BH3-THF']) expect(told(t), t).toEqual(['THF']);
    expect(told('TBAF-THF')).toEqual(['TBAF', 'THF']);
    expect(told('LiHMDS-THF')).toEqual(['LiHMDS', 'THF']);
  });
  it('are still not there inside a name', () => {
    for (const t of ['2-methyl-THF-ol', 'N-DMF', 'phenyl-THF']) expect(told(t), t).toEqual([]);
  });
});

describe('a mechanism arrow from an ion typed with a raised plus or a space before it', () => {
  // Formal charge = valence electrons − non-bonding electrons − bonds, so N with four bonds and a plus has no pair and
  // O with three bonds and a plus has one: P. H. Scudder, Electron Flow in Organic Chemistry, 2nd ed., 2013, chapter 1.
  const starts = (label: string, z: number) => {
    const d = new Doc(), id = d.edit('a', () => d.addAtom(0, 0, z, { label }).id);
    return startAt(d, { kind: 'atom', id }, 2) !== null;
  };
  it('starts only where there are electrons', () => {
    for (const l of ['NH4+', 'NH4⁺', 'NH4 +']) expect(starts(l, 7), l).toBe(false);
    for (const l of ['MeNH3⁺', 'MeNH3 +']) expect(starts(l, 6), l).toBe(false);
    for (const l of ['Na⁺', 'Na +']) expect(starts(l, 11), l).toBe(false);
    for (const l of ['Ca2+', 'Ca²⁺', 'Ca 2+']) expect(starts(l, 20), l).toBe(false);
    for (const l of ['H3O⁺', 'H3O+']) expect(starts(l, 8), l).toBe(true);
  });
});
