// @vitest-environment jsdom
//
// Labels that were saved as another structure with no warning: rings with three groups, ethylene on a metal, a − typed after an acid's OH.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canonical = (smiles: string): string => RDKit.get_mol(smiles).get_smiles();
/** A label alone, on a carbon (z 6) or on a metal: the structure it is saved as, and what it is flagged with. */
function read(label: string, z = 0, order = 1): { smiles: string; flags: string } {
  const doc = new Doc();
  doc.edit('x', () => { const a = doc.addAtom(0, 0, 6, { label }).id; if (z) doc.addBond(a, doc.addAtom(20, 3, z).id, order); });
  const mol = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
  return { smiles: mol ? mol.get_smiles() : 'refused', flags: [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join() };
}
const expectRead = (label: string, smiles: string, z = 0) => expect([label, read(label, z)]).toEqual([label, { smiles: canonical(smiles), flags: '' }]);

// no source needed: each SMILES in this file is what the label's text writes out
describe('labels saved as another structure', () => {
  it('a ring with three groups is never a chain of six carbons', () => {
    for (const label of ['NaOC6H3(Me)', 'NaOC6H3Me2', 'NaO2CC6H3(Me)', 'KO2CC6H3Cl2', 'C6H3Me2', 'C6H2Me3', 'NaOC6H(Me)4', 'NaOC6(Me)5', 'NaOC6HCl4', 'NaOC6Cl5', 'NaOC6I5', 'NaOC6Et5', 'NaOC6F4Me']) for (const z of [0, 6, 46]) {
      const { smiles, flags } = read(label, z);
      expect([label, z, smiles.includes('CCCC'), flags !== '']).toEqual([label, z, false, true]);
    }
    // (other chains and rings of six as before)
    expectRead('C6H13', 'CCCCCCC', 6);
    expectRead('C6H4OMe', 'COc1ccc(C)cc1', 6);
  });
  it('ethylene in brackets on a metal is a ligand of its own', () => {
    // no source needed: Zeise's salt and other complexes, with their ethylene written out beside them
    for (const [label, smiles] of [['KPtCl3(C2H4)', '[K+].Cl[Pt-](Cl)Cl.C=C'], ['Pt(C2H4)Cl2', 'Cl[Pt]Cl.C=C'], ['Pt(CH2=CH2)Cl2', 'Cl[Pt]Cl.C=C'], ['RhCl(C2H4)2', 'Cl[Rh].C=C.C=C'], ['Ni(C2H4)3', '[Ni].C=C.C=C.C=C'],
      ['(PPh3)2Pt(C2H4)', '[Pt].C=C.c1ccccc1P(c1ccccc1)c1ccccc1.c1ccccc1P(c1ccccc1)c1ccccc1'],
      ['(C2H4)PtCl2', 'Cl[Pt]Cl.C=C'], ['(C2H4)2RhCl', 'Cl[Rh].C=C.C=C'], ['Pt(H2C=CH2)Cl2', 'Cl[Pt]Cl.C=C']]) expectRead(label, smiles);
    // (inside a dimer's brackets and on a lanthanide too, never as a chain; on a main-group metal it is not read)
    for (const label of ['(PtCl2(C2H4))2', '(RhCl(C2H4)2)2', '(Ni(C2H4))', 'Cp*2Yb(C2H4)', 'K(PtCl3(C2H4))']) expect([label, read(label, 0).smiles.split('.').includes('C=C')]).toEqual([label, true]);
    expect(read('Al(C2H4)', 0).flags).not.toBe('');
  });
  it('C2H4 in brackets between two atoms is a link of two CH2', () => {
    // no source needed: ethylenediamine, dppe and glycol ethers written out
    expectRead('PtCl2(NH2(C2H4)NH2)', 'Cl[Pt]Cl.NCCN');
    expectRead('RuCl2(PPh2(C2H4)PPh2)', 'Cl[Ru]Cl.c1ccccc1P(c1ccccc1)CCP(c1ccccc1)c1ccccc1');
    // (IUPAC 2013, P-29.3.2.2: ethane-1,2-diyl)
    expectRead('O(C2H4)OMe', 'COCCOC', 6);
    expectRead('(OC2H4)2OH', 'COCCOCCO', 6);
  });
  it('a − typed after an acid\'s OH is on that oxygen', () => {
    // no source needed: the label written out, one OH of the acid without its hydrogen
    for (const [label, smiles] of [['PO(OH)2-', 'CP(=O)([O-])O'], ['OPO(OH)2-', 'COP(=O)([O-])O'], ['PhP(=O)(OH)-', 'CP(=O)([O-])c1ccccc1'], ['C(O)(OH)-', 'CC(=O)[O-]'], ['S(O)(OH)-', 'CS(=O)[O-]'], ['SO2(OH)-', 'CS(=O)(=O)[O-]'], ['PO(OH)(OMe)-', 'CP(=O)([O-])OC'], ['PO(OMe)(OH)-', 'CP(=O)([O-])OC']]) expectRead(label, smiles, 6);
    // (a borate's stays on its B)
    expectRead('B(OH)3-', 'C[B-](O)(O)O', 6);
    expect(read('PO(OH)2-', 6, 2).flags).not.toBe('');
    // (a hydrogen the text leaves out is still said)
    for (const z of [0, 6]) expect(read('CHPO(OH)2-', z).flags).not.toBe('');
    expect(read('CHP(O)(OH)-', 6, 2).flags).not.toBe('');
    // (both methoxy groups on the S)
    expectRead('((MeO)2S(O)(OH))-', 'COS(C)(=O)([O-])OC', 6);
    expect(read('MeP(O)(OH)2-', 0).flags).toBe('');
  });
  it('a cyanide or sulfinate with its alkali metal written last', () => {
    expectRead('CNCu', '[Cu]C#N');
    // no source needed: lithium cyanide and sodium hydrogensulfinate, their ions written out
    for (const [label, smiles] of [['CNLi', '[Li+].[C-]#N'], ['CNNa', '[Na+].[C-]#N'], ['HSO2Na', '[Na+].O=[SH][O-]'], ['SO2HNa', '[Na+].O=[SH][O-]']]) expectRead(label, smiles);
    for (const label of ['CNLi', 'HSO2Na', 'SO2HNa', 'NaHSO2']) for (const z of [6, 46]) expect([label, z, read(label, z).flags]).not.toEqual([label, z, '']);
  });
  it('a salt with its anion in brackets is its ions', () => {
    // no source needed: K2PtCl4, K3Fe(CN)6 and Na2SO4, the same salts with the anion in brackets
    for (const [label, bare] of [['K2(PtCl4)', 'K2PtCl4'], ['Na2(PdCl4)', 'Na2PdCl4'], ['K3(Fe(CN)6)', 'K3Fe(CN)6'], ['Na2(SO4)', 'Na2SO4']]) {
      expect([label, read(label, 0)]).toEqual([label, read(bare, 0)]);
      expect([label, read(label, 0).smiles.includes('H')]).toEqual([label, false]);
    }
    // (one not read so is said)
    expect(read('Na2(PO3F)', 0).flags).not.toBe('');
    // (an abbreviation in brackets as before)
    expect(read('Li2(BINOL)', 0).flags).toBe('');
  });
  it('a vinylidene written from its far end is joined to a metal by its last carbon', () => {
    // no source needed: palladium vinylidenes, written out
    expect(read('PhCH=C', 46, 2)).toEqual({ smiles: canonical('[Pd]=C=Cc1ccccc1'), flags: '' });
    expect(read('Me2C=C', 46, 2)).toEqual({ smiles: canonical('[Pd]=C=C(C)C'), flags: '' });
  });
  it('a group in brackets at the start stays bonded to the carbon after it', () => {
    // no source needed: methyldiphenylphosphine oxide, acetaldehyde dimethyl acetal and methoxytrimethylsilane, written out
    for (const [label, smiles] of [['(Ph2PO)CH3', 'CP(=O)(c1ccccc1)c1ccccc1'], ['((MeO)2CH)CH3', 'COC(C)OC'], ['(Me3SiO)CH3', 'CO[Si](C)(C)C']]) expectRead(label, smiles);
    // (and a thiophosphate before its sodium is its salt)
    expectRead('((EtO)2POS)Na', 'CCOP(=O)([S-])OCC.[Na+]');
  });
  it('two methoxy groups read as one chain are said', () => {
    for (const label of ['((MeO)2S)2O', '((MeO)2CO)2Mg']) expect([label, read(label).flags]).not.toEqual([label, '']);
    for (const label of ['MeOMe', 'CMe2O', 'P(OMe)3', '(MeO)2SO', 'Me2SO']) expect([label, read(label).flags]).toEqual([label, '']);
  });
});
