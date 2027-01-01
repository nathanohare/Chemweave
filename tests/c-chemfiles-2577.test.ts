// Crystal structures, SD files, hydrogens, xTB geometries and values read from text (coordinators issue 2577).
// Sources: the CIF core dictionary (IUCr: _atom_site_label's leading letters are the element when no
// _atom_site_type_symbol is given); GHS hazard statements H300, H310 and their combined form
// H300+H310 (UN GHS Rev. 9, Annex 3); BIOVIA CTfile Formats 2020 (V3000 SUP S-groups); covalent
// Cu-O bonds of about 1.95 Å (International Tables for Crystallography C, 9.6).

import { describe, it, expect } from 'vitest';
import { readCif } from '../src/chem/cif';
import { grow, structureFromCif } from '../src/chem/crystal';
import { readHazards } from '../src/chem/pubchem';
import { refineWithXtb, type XtbRunner } from '../src/chem/xtb';
import type { Model3d } from '../src/chem/model3d-build';
import { writeSdfFile } from '../src/io/chem-formats';
import { Doc } from '../src/model';
import { removableHydrogens } from '../src/chem/hydrogens';

const cif = (atoms: string[], more = '', ops = ['x,y,z'], cell = 10) => `data_x
_cell_length_a ${cell}\n_cell_length_b ${cell}\n_cell_length_c ${cell}\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90
${more}\nloop_\n_symmetry_equiv_pos_as_xyz\n${ops.map((o) => `'${o}'`).join('\n')}
loop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n${atoms.join('\n')}\n`;
const read = (text: string) => grow(structureFromCif(readCif(text)[0]));

describe('CIF files', () => {
  it('with no type symbols read Cu1, Co1 and Ca1 as those metals, bonds and all', () => {
    for (const m of ['Cu', 'Co', 'Ca']) {
      const g = read(cif([`${m}1 0.5 0.5 0.5`, 'O1 0.695 0.5 0.5'], `_chemical_formula_sum '${m} O'`));
      expect([g.atoms.map((a) => a.element), g.bonds.length]).toEqual([[m, 'O'], 1]);
    }
    // (with no number, the formula having it; a hydrogen on oxygen, with no formula)
    expect(['Cu', 'Cu(1)', 'Pb'].map((l) => read(cif([`${l} 0.5 0.5 0.5`], `_chemical_formula_sum 'C2 ${l.slice(0, 2)}'`)).atoms[0].element)).toEqual(['Cu', 'Cu', 'Pb']);
    expect(read(cif(['Ho1 0.5 0.5 0.5'])).atoms[0].element).toBe('H');
    // (in capitals, or where the formula has no such element, the carbon it was)
    expect(read(cif(['CA1 0.5 0.5 0.5'])).atoms[0].element).toBe('C');
    expect(read(cif(['Ca1 0.5 0.5 0.5'], "_chemical_formula_sum 'C12 H10 O'")).atoms[0].element).toBe('C');
  });
  it('of many atoms and symmetry operations are grown in a moment', () => {
    let s = 5;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const ops = Array.from({ length: 192 }, (_, k) => `x+${k % 8}/8,y+${(k >> 3) % 8}/8,z+${k >> 6}/3`);
    const text = cif(Array.from({ length: 1500 }, (_, k) => `C${k} ${next().toFixed(5)} ${next().toFixed(5)} ${next().toFixed(5)}`), '', ops, 90);
    const t = performance.now();
    expect(read(text).atoms.length).toBeGreaterThan(1500);
    // (about 1 s; it was 14 s)
    expect(performance.now() - t).toBeLessThan(7000);
  }, 60000);
});

describe('values read from text', () => {
  it('combined hazard statements written with spaces keep every code', () => {
    const view = { Record: { Section: [{ Information: [{ Name: 'GHS Hazard Statements', Value: { StringWithMarkup: [
      { String: 'H300 (100%): Fatal if swallowed [Danger Acute toxicity, oral]' },
      { String: 'H300  +  H310 (90%): Fatal if swallowed or in contact with skin [Danger Acute toxicity, oral; acute toxicity, dermal]' }] } }] }] } };
    expect(readHazards(view).statements).toEqual([{ code: 'H300', text: 'Fatal if swallowed' }, { code: 'H300+H310', text: 'Fatal if swallowed or in contact with skin' }]);
  });
});

describe('an xTB geometry', () => {
  const water: Model3d = {
    atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
    bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
    conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 10 }],
  };
  const run = (symbols: string[]): XtbRunner => async () => ({ energy: -5, xyz: `3\nx\n${symbols.map((s, i) => `${s} ${i} 0 0`).join('\n')}\n` });
  it('with its atoms in another order is refused', async () => {
    const opts = { exe: 'xtb', solvent: '', opt: true, count: 1 };
    await expect(refineWithXtb(water, opts, run(['H', 'O', 'H']))).rejects.toThrow(/different atoms/);
    expect((await refineWithXtb(water, opts, run(['o', 'H', 'h']))).conformers).toHaveLength(1);
  });
});


describe('SD files', () => {
  it('in V3000 name a label once', () => {
    const doc = new Doc();
    doc.bulk(() => { const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14.4, 0, 6, { label: 'Ar' }); doc.addBond(a.id, b.id, 1); });
    expect(writeSdfFile(doc, { v3000: true }).text.match(/ SUP /g)).toHaveLength(1);
  });
});

describe('Show/Hide Explicit Hydrogens', () => {
  it('keeps a hydrogen with an atom number', () => {
    const doc = new Doc();
    let numbered = 0, plain = 0;
    doc.bulk(() => {
      const c = doc.addAtom(0, 0, 6);
      numbered = doc.addAtom(14.4, 0, 1, { atomNumber: '7', showNumber: true }).id;
      plain = doc.addAtom(-14.4, 0, 1).id;
      for (const h of [numbered, plain]) doc.addBond(c.id, h, 1);
    });
    expect(removableHydrogens(doc, [...doc.atoms.keys()])).toEqual([plain]);
  });
});
