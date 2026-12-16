// Coordinators batch #1219 (NMR, properties and analysis, low): Check NMR Data's multiplicity and
// count reading, SI couplings with an underscore label, the SI frequency warning's key, and where a
// 3-D model puts a salt's extra ion. Peak lists, reports and molecules are made up here in code.
import { describe, expect, it } from 'vitest';
import { Molecule } from 'openchemlib';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peakCount } from '../src/chem/nmr/peak-details';
import { couplings } from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { putBackIons } from '../src/chem/model3d-build';
import { openProject } from './review-batch06-helpers';

describe('Check NMR Data: a name or a note before the multiplicity', () => {
  it('reads "t‑Bu" with a non-breaking hyphen as a name and "D2O exchangeable" as a note, not as t and d', () => {
    for (const h of ['-', '‐', '‑']) {
      const [list] = parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 1.32 (9H, t${h}Bu, s).`);
      expect(list.peaks[0].mult, h).toBe('s');
    }
    const [l2] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 5.10 (1H, D2O exchangeable, br s).');
    expect(l2.peaks[0].mult).toBe('br s');
    // still read: a compact multiplicity with its count after a name, and none in a name alone
    const [l3] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 3.70 (OMe, s3H).');
    expect(l3.peaks[0].mult).toBe('s');
    const [l4] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 1.32 (t‑Bu, 9H).');
    expect(l4.peaks[0].mult ?? null).toBeNull();
  });
});

describe('Check NMR Data: the hydrogen count after a J labeled with its nuclei and a space', () => {
  it('reads 2H in "dt, J 1H–19F = 47.4 Hz, 2H", not 1 from the 1H', () => {
    expect(peakCount('dt, J 1H–19F = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J 13C–19F = 245 Hz', 'C')).toBeNull();
    expect(peakCount('d, J 7Hz, 2H', 'H')).toBe(2);
  });
});

describe('SI couplings: a J labeled J_1H-19F', () => {
  it('reads it, as JH-F and J1H-19F are read', () => {
    expect(couplings('δ 4.45 (dt, J_1H-19F = 47.4 Hz, 2H)').map((c) => c.value)).toEqual([47.4]);
    expect(couplings('δ 4.45 (dt, J_{1H-19F} = 47.4 Hz, 2H)').map((c) => c.value)).toEqual([47.4]);
  });
});

describe('SI Project: the NMR frequency warning of two reports with no id', () => {
  it('gives each its own key, so dismissing one leaves the other', async () => {
    // 13C at 101 MHz goes with 1H at 400 MHz (the ratio of their gyromagnetic ratios, about 0.2515:
    // IUPAC Recommendations 2001, Pure Appl. Chem. 73, 1795, Table 1); 150 MHz and 125 MHz don't
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    c.data.values = { nmr: [
      { id: '', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' },
      { id: '', nucleus: '13C', text: '13C NMR (150 MHz, CDCl3) δ 128.4' },
      { id: '', nucleus: '13C', text: '13C NMR (125 MHz, CDCl3) δ 77.2' },
    ] };
    const keys = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'frequency').map((w) => w.key);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
  });
});

describe('3-D Model: a salt with more ions than atoms in the rest', () => {
  it('puts the extra ion by the oppositely charged atom nearest the middle, not the first one', () => {
    // C⁻ at x = 0, C at 4, C⁻ at 5, C at 6 (middle 3.75) with five Na⁺ (made-up places: what is
    // checked is which atom the fifth ion goes beside)
    const mol = new Molecule(9, 0);
    for (const q of [-1, 0, -1, 0]) mol.setAtomCharge(mol.addAtom(6), q);
    for (let k = 0; k < 5; k++) mol.setAtomCharge(mol.addAtom(11), 1);
    const core = new Molecule(4, 0);
    [0, 4, 5, 6].forEach((x, k) => { const a = core.addAtom(6); core.setAtomX(a, x); if (k === 0 || k === 2) core.setAtomCharge(a, -1); });
    const out = putBackIons(core, mol, [4, 5, 6, 7, 8]);
    const from = (i: number, x: number) => Math.hypot(out.getAtomX(i) - x, out.getAtomY(i), out.getAtomZ(i));
    expect(from(8, 5)).toBeCloseTo(3, 6);
  });
});
