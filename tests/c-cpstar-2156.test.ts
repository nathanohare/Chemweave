// @vitest-environment jsdom

// Cyclopentadienyl rings and pyridines written as formulas in a metal's label (coordinators #2156), read by the real
// chemistry engine. One describe for each line of changes/c-cpstar-2156.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';

const typed = (text: string) => { const d = new Doc(); let id = 0; d.edit('label', () => { id = d.addAtom(0, 0, 6, { label: text }).id; }); return { d, id }; };
const smiles = async (text: string) => (await structures(typed(text).d) as unknown as { smiles: string }[]).map((s) => s.smiles).join('.');
/** The oxidation state, d electrons and electron count of a label's metal. */
const count = (text: string) => { const { d, id } = typed(text); return countElectrons(d, id).map((c) => [c.oxidation, c.dn, c.electrons]); };

describe('a cyclopentadienyl ring written as a formula', () => {
  it('is counted as Cp is', () => {
    // Decamethylferrocene has 18 electrons and its cation 17: Robbins, Edelstein, Spencer and Smart, J. Am. Chem. Soc. 1982, 104, 1882
    expect(count('Fe(C5Me5)2')).toEqual([[2, 6, 18]]);
    expect(count('[Fe(C5Me5)2]PF6')).toEqual([[3, 5, 17]]);
    // no source needed: each ring is L₂X as Cp is (Green, J. Organomet. Chem. 1995, 500, 127), so each label counts as it does with Cp
    for (const [text, cp] of [['Fe(C5H4Me)2', 'Fe(Cp)2'], ['Fe(C5(CH3)5)2', 'Fe(Cp)2'], ['Fe(C5H4PPh2)2', 'Fe(Cp)2'], ['Fe(C5H3(SiMe3)2)2', 'Fe(Cp)2'], ['Zr(C5H4tBu)2Cl2', 'Zr(Cp)2Cl2'],
      ['Ti(C5HMe4)2Cl2', 'Ti(Cp)2Cl2'], ['Ti(C5Me4H)2Cl2', 'Ti(Cp)2Cl2'], ['Ti(C9H7)2Cl2', 'Ti(Cp)2Cl2'], ['Rh(C5Me5)Cl2', 'Rh(Cp)Cl2'], ['FeC5Me5(CO)2Cl', 'FeCp(CO)2Cl']] as const) expect(count(text), text).toEqual(count(cp));
  });
  it('but not a pyridyl', () => {
    expect(count('Ni(C5H4N)Cl')).toEqual(count('Ni(Ph)Cl'));
  });
});

describe('C5Me5 in a label', () => {
  it('is read as Cp* is', async () => {
    for (const [text, star] of [['Fe(C5Me5)2', 'Fe(Cp*)2'], ['Rh(C5Me5)Cl2', 'Rh(Cp*)Cl2'], ['(C5Me5)2ZrCl2', '(Cp*)2ZrCl2'], ['C5Me5', 'Cp*']] as const) {
      const want = await smiles(star);
      expect(want, star).toBeTruthy();
      expect(await smiles(text), text).toBe(want);
    }
  });
});

describe('a pyridine written as a formula', () => {
  it('is counted as a neutral ligand', () => {
    // no source needed: the same complexes with py
    for (const text of ['Pd(NC5H5)2Cl2', 'Pd(C5H5N)2Cl2', 'Pd(NC5H4Me)2Cl2']) expect(count(text), text).toEqual(count('Pd(py)2Cl2'));
    expect(count('[Ru(NC5H5)6]2+')).toEqual(count('[Ru(py)6]2+'));
  });
});
