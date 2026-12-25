// @vitest-environment jsdom
//
// A whole molecule typed as one label with its acid, ester, aldehyde, amide or acyl halide written first (HO2CPh) is that
// molecule, not a peroxide or an alcohol. Formulas and SMILES are PubChem's,
// by the CID beside each; where a line has none, the SMILES is the compound's name written out.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { formulaFromJson } from '../src/chem/formula';
import { graphSmiles } from '../src/chem/group-smiles';
import { labelAtomAt, labelGraph, labelOverValent } from '../src/chem/labels';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** The canonical SMILES and formula of a label typed on its own, as its molfile has it. */
function typed(label: string): [string, string] {
  const doc = new Doc();
  const id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id);
  const mol = RDKit.get_mol(toMolfile(doc, [id]).molblock);
  try { return [mol.get_smiles(), formulaFromJson(mol.get_json()).formula]; } finally { mol.delete(); }
}

describe('a molecule typed with its acid or aldehyde first', () => {
  it.each([
    [['HO2CPh', 'HOOCPh', 'HO2CC6H5'], 'O=C(O)c1ccccc1', 'C7H6O2'], // benzoic acid, CID 243
    [['HOOCCH3', 'HO2CCH3'], 'CC(=O)O', 'C2H4O2'], // acetic acid, CID 176
    [['HO2CCF3'], 'O=C(O)C(F)(F)F', 'C2HF3O2'], // trifluoroacetic acid, CID 6422
    [['HO2CCH2Ph'], 'O=C(O)Cc1ccccc1', 'C8H8O2'], // phenylacetic acid, CID 999
    [['MeO2CPh', 'MeOOCPh', 'H3CO2CPh', 'CH3O2CPh'], 'COC(=O)c1ccccc1', 'C8H8O2'], // methyl benzoate, CID 7150
    [['EtO2CPh', 'CH3CH2O2CPh', 'C2H5OOCPh'], 'CCOC(=O)c1ccccc1', 'C9H10O2'], // ethyl benzoate, CID 7165
    [['MeO2CCH3'], 'COC(C)=O', 'C3H6O2'], // methyl acetate, CID 6584
    [['PhO2CMe'], 'CC(=O)Oc1ccccc1', 'C8H8O2'], // phenyl acetate, CID 31229
    [['OHCPh', 'OHCC6H5'], 'O=Cc1ccccc1', 'C7H6O'], // benzaldehyde, CID 240
    [['H2NOCPh'], 'NC(=O)c1ccccc1', 'C7H7NO'], // benzamide, CID 2331
    [['ClOCPh'], 'O=C(Cl)c1ccccc1', 'C7H5ClO'], // benzoyl chloride, CID 7412
    [['HO2CCO2H', 'HOOCCOOH'], 'O=C(O)C(=O)O', 'C2H2O4'], // oxalic acid, CID 971
    [['HO2C(CH2)4CO2H'], 'O=C(O)CCCCC(=O)O', 'C6H10O4'], // adipic acid, CID 196
    [['HO2CtBu', 'HOOCCMe3'], 'CC(C)(C)C(=O)O', 'C5H10O2'], // pivalic acid, CID 6417
    [['HO2CnPr'], 'CCCC(=O)O', 'C4H8O2'], // butanoic acid, CID 264, not copernicium
    [['HO2CH', 'HOOCH'], 'O=CO', 'CH2O2'], // formic acid, CID 284
    [['MeO2CH'], 'COC=O', 'C2H4O2'], // methyl formate, CID 7865
    [['H2NOCH'], 'NC=O', 'CH3NO'], // formamide, CID 713
    [['CH2=CHO2CCH3'], 'C=COC(C)=O', 'C4H6O2'], // vinyl acetate, CID 7904
    [['MeO2COMe'], 'COC(=O)OC', 'C3H6O3'], // dimethyl carbonate, CID 12021
    [['HO2CCH2CO2Na'], 'O=C([O-])CC(=O)O.[Na+]', 'C3H3NaO4'], // no source needed: malonic acid with one H replaced by Na, as its ions
  ])('%j is %s, %s', (labels, smiles, formula) => {
    for (const label of labels) expect(typed(label), label).toEqual([smiles, formula]);
  });
  it('is read so in a text box too, and as a salt', () => {
    expect(graphSmiles(readSpecies('HO2CPh')!.graph)).toBe(graphSmiles(labelGraph('HO2CPh', 0)!));
    // sodium benzoate, CID 517055, and silver trifluoroacetate, CID 76299: a cation and the carboxylate
    expect(typed('NaO2CPh')).toEqual([expect.stringMatching(/^O=C\(\[O-\]\)c1ccccc1\.\[Na\+\]$/), 'C7H5NaO2']);
    expect(typed('AgO2CCF3')).toEqual([expect.stringMatching(/^O=C\(\[O-\]\)C\(F\)\(F\)F\.\[Ag\+\]$/), 'C2AgF3O2']);
  });
  it('gives its proton up to a charge beside it, and has no other room for one', () => {
    const over = (label: string, charge: number): number => labelOverValent(label, 0, charge).length;
    expect([over('HO2CPh', -1), over('H2NOCPh', -1), over('MeO2CPh', -1), over('HO2CPh', 1)]).toEqual([0, 0, 1, 1]);
  });
  it('tells which atom a character of it stands for', () => {
    // (no source needed: the C of HO2C is the atom of the acid that its text names)
    expect(labelGraph('HO2CPh', 0)!.atoms[labelAtomAt('HO2CPh', 0, 3)!].z).toBe(6);
    expect(labelGraph('H2NOCPh', 0)!.atoms[labelAtomAt('H2NOCPh', 0, 2, 0)!].z).toBe(7);
  });
  it('is not taken from a peroxide, an alcohol or an alkoxyamine', () => {
    // the C has all its bonds, or its hydrogens written: tert-butyl hydroperoxide (CID 6410), cumene hydroperoxide (CID 6629),
    // methanol (CID 887), triphenylmethanol (CID 6457), methoxyamine (CID 4113)
    for (const [label, formula] of [['HOOCMe3', 'C4H10O2'], ['HOOC(CH3)3', 'C4H10O2'], ['HOOCMe2Ph', 'C9H12O2'], ['OHCH3', 'CH4O'], ['OHCPh3', 'C19H16O'], ['H2NOCH3', 'CH5NO']]) expect(typed(label)[1], label).toBe(formula);
  });
  it('is not taken from a peroxide or a perester whose C is a carbonyl already', () => {
    for (const [label, smiles] of [
      ['PhCOOOCOPh', 'O=C(OOC(=O)c1ccccc1)c1ccccc1'], // benzoyl peroxide, CID 7187
      ['tBuOOCOPh', 'CC(C)(C)OOC(=O)c1ccccc1'], // tert-butyl peroxybenzoate
      ['HOOCOCH3', 'CC(=O)OO'], // peracetic acid, CID 6585
      ['OHCOCH3', 'CC(=O)O'], // acetic acid, CID 176
    ]) expect(typed(label)[0], label).toBe(smiles);
  });
  it('is not made with a halogen or a sulfur that has too many bonds', () => {
    // no source needed: the text gives the C its three groups
    expect(typed('HO2CMe2Br')[0]).toBe('CC(C)(Br)OO');
    expect(typed('OHCMe2SH')[0]).toBe('CC(C)(O)S');
  });
  it('has the same atoms in its tooltip as on the canvas', () => {
    // benzaldehyde (CID 240), butanoic acid (CID 264), silver trifluoroacetate (CID 76299), formic acid (CID 284)
    for (const [label, formula] of [['OHCPh', 'C7H6O'], ['HO2CnPr', 'C4H8O2'], ['AgO2CCF3', 'C2AgF3O2'], ['HO2CH', 'CH2O2']]) {
      const doc = new Doc();
      const id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id), tip = labelTip(label, labelTipBonds(doc, doc.atoms.get(id)!));
      expect([tip?.formula, tip?.smiles.includes('*')], label).toEqual([formula, false]);
    }
  });
  it('keeps the hydrogen of formic acid and its ester whatever the charge', () => {
    // formate, CID 283
    const doc = new Doc();
    const id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label: 'HO2CH', charge: -1 }).id), mol = RDKit.get_mol(toMolfile(doc, [id]).molblock);
    try { expect(mol.get_smiles()).toBe('O=C[O-]'); } finally { mol.delete(); }
    expect([labelOverValent('HO2CH', 0, -1).length, labelOverValent('HO2CH', 0, 1).length, labelOverValent('MeO2CH', 0, -1).length]).toEqual([0, 1, 1]);
  });
  it('is not made by adding or dropping atoms of a group that is short of hydrogens', () => {
    // no source needed: read from the left as before, the acetate and the carbonate the text spells
    expect(typed('MeCO2CPh')[0]).toBe('CC(=O)OCc1ccccc1');
    expect(typed('MeOCO2CPh')[0]).toBe('COC(=O)OCc1ccccc1');
    // no source needed: an iodide is no carbene ligand, and S and Se have two bonds
    expect(typed('OHCMeI')[0]).toBe('CC(O)I');
    expect(typed('OHCMeSH')[0]).toBe('CC(O)S');
    expect(typed('HO2CMe2SeH')[0]).toBe('CC(C)([SeH])OO');
  });
  it('takes a cyclohexyl written cHx, and its O by a click', () => {
    expect(typed('HO2CcHx')).toEqual(['O=C(O)C1CCCCC1', 'C7H12O2']); // cyclohexanecarboxylic acid, CID 7413
    expect(labelGraph('HO2CPh', 0)!.atoms[labelAtomAt('HO2CPh', 0, 1)!].z).toBe(8);
  });
});
