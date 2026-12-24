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
    // no source needed: each ring is L₂X and gives 5 electrons, as Cp does (Green, J. Organomet. Chem. 1995, 500, 127):
    // iron(II) d⁶ with two, 6 + 12; zirconium(IV) and titanium(IV) d⁰ with two and two chlorides, 12 + 4; rhodium(III) 6 + 6 + 4
    for (const text of ['Fe(C5H4Me)2', 'Fe(C5(CH3)5)2', 'Fe(C5(CH3)4H)2', 'Fe(C5H4PPh2)2', 'Fe(C5H3(SiMe3)2)2', 'Fe(C5H3tBu2)2', 'Fe(C5Me4Et)2', 'Fe(C5H4NMe2)2', 'Fe(MeC5H4)2', 'FeC5Me5(CO)2Cl']) expect(count(text), text).toEqual([[2, 6, 18]]);
    for (const text of ['Zr(C5H4tBu)2Cl2', 'Ti(C5HMe4)2Cl2', 'Ti(C5Me4H)2Cl2', 'Ti(C9H7)2Cl2']) expect(count(text), text).toEqual([[4, 0, 16]]);
    // (NiC5H5NO is read as NiCpNO is, not as a pyridine and an oxygen: 18 electrons, nickel's 10, 5 from Cp and 3 from a linear NO,
    // each as Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., 2014, chapter 13, counts it; NO is LX, so nickel(II) d⁸)
    for (const text of ['NiC5H5NO', 'NiCpNO', 'Ni(C5H5)(NO)']) expect(count(text), text).toEqual([[2, 8, 18]]);
    expect(count('Rh(C5Me5)Cl2')).toEqual([[3, 6, 16]]);
    // (cymantrene's methyl derivative, manganese(I), 18 electrons)
    for (const text of ['Mn(C5H4Me)(CO)3', 'MnC5H4Me(CO)3']) expect(count(text), text).toEqual([[1, 6, 18]]);
  });
  it('on a drawn metal too', () => {
    for (const text of ['C5H4Me', 'C5Me5', 'C5Me4H']) {
      const d = new Doc(); let id = 0;
      d.edit('p', () => { id = d.addAtom(0, 0, 26).id; for (const y of [-14, 14]) d.addBond(id, d.addAtom(0, y, 6, { label: text }).id); });
      // no source needed: a ferrocene, 18 electrons, as above
      expect(countElectrons(d, id).map((c) => [c.oxidation, c.electrons]), text).toEqual([[2, 18]]);
    }
  });
  it('but not a pyridyl', () => {
    // no source needed: nickel(II) d⁸ with two X ligands, 8 + 4, and palladium(II) with a bromide and two phosphines, 8 + 8
    expect(count('Ni(C5H4N)Cl')).toEqual([[2, 8, 12]]);
    expect(count('Pd(C5H3BrN)Br(PPh3)2')).toEqual([[2, 8, 16]]);
  });
});

describe('C5Me5 in a label', () => {
  it('is read as Cp* is', async () => {
    for (const [text, star] of [['Fe(C5Me5)2', 'Fe(Cp*)2'], ['Rh(C5Me5)Cl2', 'Rh(Cp*)Cl2'], ['(C5Me5)2ZrCl2', '(Cp*)2ZrCl2'], ['C5Me5', 'Cp*'], ['C5Me5RhCl2', 'Cp*RhCl2'], ['FeC5Me5(CO)2Cl', 'FeCp*(CO)2Cl']] as const) {
      const want = await smiles(star);
      expect(want, star).toBeTruthy();
      expect(await smiles(text), text).toBe(want);
    }
  });
});

describe('NC5Me5 in a label', () => {
  it('is not read as Cp* on nitrogen, wherever it is', async () => {
    // no source needed: a pyridine has no N–Cp* bond, and a wrong formula (C11H20N+ for the N-methylpyridinium) must not be given
    for (const text of ['NC5Me5', 'C5Me5N', 'MeNC5Me5+', 'Pd(NC5Me5)2Cl2']) expect(await smiles(text) || null, text).toBeNull();
    // (an amine on Cp* still is one)
    expect(await smiles('C5Me5NMe2')).toBe(await smiles('Cp*NMe2'));
  });
});

describe('a pyridine written as a formula', () => {
  it('is counted as a neutral ligand', () => {
    // no source needed: each gives 2 electrons and no charge: palladium(II) d⁸ 8 + 8, ruthenium(II) d⁶ 6 + 12, tungsten(0) d⁶ 6 + 12
    for (const text of ['Pd(NC5H5)2Cl2', 'Pd(C5H5N)2Cl2', 'Pd(NC5H4Me)2Cl2', 'Pd(NC5H4-4-Me)2Cl2', 'Pd(4-MeC5H4N)2Cl2', 'Pd(NC5H4(tBu))2Cl2']) expect(count(text), text).toEqual([[2, 8, 16]]);
    // (more methyl groups, a hyphen in the group, and a formula of 14 characters with no brackets of its own)
    for (const text of ['Pd(NC5Me5)2Cl2', 'Pd(NC5Me4H)2Cl2', 'Pd(4-t-BuC5H4N)2Cl2']) expect(count(text), text).toEqual([[2, 8, 16]]);
    expect(count('PdNC5H3(CO2Me)2Cl2')).toEqual([[2, 8, 14]]);
    // no source needed: one acetate or hydroxide beside a pyridine is one X: palladium(I) and platinum(I) d⁹, 9 + 1 + 2
    for (const text of ['PdC5H5NOAc', 'PtC5H5NOH']) expect(count(text), text).toEqual(count(text.replace('C5H5N', '(py)')));
    // (three iodides on six pyridines, as [Co(py)6]I3 is read)
    for (const text of ['[Co(NC5H5)6]I3', '[Co(C5H5N)6]I3']) expect(count(text), text).toEqual(count('[Co(py)6]I3'));
    expect(count('[Ru(NC5H5)6]2+')).toEqual([[2, 6, 18]]);
    for (const text of ['W(CO)5(NC5H5)', 'W(CO)5C5H5N']) expect(count(text), text).toEqual([[0, 6, 18]]);
  });
  it('but not one with a − or another donor on it', () => {
    // no source needed: two picolinates, or three 2-phenylpyridines, each with one − make copper(II), zinc(II) and iridium(III)
    for (const [text, n] of [['Cu(NC5H4CO2)2', 2], ['Zn(NC5H4CO2)2', 2], ['Pd(NC5H4S)2', 2], ['Ir(NC5H4C6H4)3', 3]] as const) expect(count(text)[0][0], text).toBe(n);
  });
});
