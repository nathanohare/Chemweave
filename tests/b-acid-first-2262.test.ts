// @vitest-environment jsdom
//
// A whole molecule typed as one label with its acid, ester, aldehyde, amide or acyl halide written first (HO2CPh) is that
// molecule, not a peroxide or an alcohol. Formulas are from PubChem, by the CID beside each.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { formulaFromJson } from '../src/chem/formula';
import { graphSmiles } from '../src/chem/group-smiles';
import { labelGraph } from '../src/chem/labels';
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
    [['HO2CPh', 'HOOCPh', 'HO2CC6H5'], 'PhCO2H', 'C7H6O2'], // benzoic acid, CID 243
    [['HOOCCH3', 'HO2CCH3'], 'CH3CO2H', 'C2H4O2'], // acetic acid, CID 176
    [['HO2CCF3'], 'CF3CO2H', 'C2HF3O2'], // trifluoroacetic acid, CID 6422
    [['HO2CCH2Ph'], 'PhCH2CO2H', 'C8H8O2'], // phenylacetic acid, CID 999
    [['MeO2CPh', 'MeOOCPh', 'H3CO2CPh', 'CH3O2CPh'], 'PhCO2Me', 'C8H8O2'], // methyl benzoate, CID 7150
    [['EtO2CPh'], 'PhCO2Et', 'C9H10O2'], // ethyl benzoate, CID 7165
    [['MeO2CCH3'], 'CH3CO2Me', 'C3H6O2'], // methyl acetate, CID 6584
    [['PhO2CMe'], 'MeCO2Ph', 'C8H8O2'], // phenyl acetate, CID 31229
    [['OHCPh'], 'PhCHO', 'C7H6O'], // benzaldehyde, CID 240
    [['H2NOCPh'], 'PhCONH2', 'C7H7NO'], // benzamide, CID 2331
    [['ClOCPh'], 'PhCOCl', 'C7H5ClO'], // benzoyl chloride, CID 7412
    [['HO2CCO2H', 'HOOCCOOH'], '(CO2H)2', 'C2H2O4'], // oxalic acid, CID 971
    [['HO2C(CH2)4CO2H'], 'HOOC(CH2)4COOH', 'C6H10O4'], // adipic acid, CID 196
  ])('%j is %s, %s', (labels, forwards, formula) => {
    const [smiles] = typed(forwards);
    for (const label of labels) expect(typed(label), label).toEqual([smiles, formula]);
  });
  it('is read so in a text box too, and as a salt', () => {
    expect(graphSmiles(readSpecies('HO2CPh')!.graph)).toBe(graphSmiles(labelGraph('HO2CPh', 0)!));
// sodium benzoate, CID 517055: the salt, two ions
    expect(typed('NaO2CPh')).toEqual([expect.stringMatching(/^(?=.*\[Na\+\]).*\..*$/), 'C7H5NaO2']);
  });
  it('is not taken from a peroxide, an alcohol or an alkoxyamine', () => {
    // the C has all its bonds, or its hydrogens written: tert-butyl hydroperoxide (CID 6410), cumene hydroperoxide (CID 6629),
    // methanol (CID 887), triphenylmethanol (CID 6457), methoxyamine (CID 4113)
    for (const [label, formula] of [['HOOCMe3', 'C4H10O2'], ['HOOC(CH3)3', 'C4H10O2'], ['HOOCMe2Ph', 'C9H12O2'], ['OHCH3', 'CH4O'], ['OHCPh3', 'C19H16O'], ['H2NOCH3', 'CH5NO']]) expect(typed(label)[1], label).toBe(formula);
  });
});
