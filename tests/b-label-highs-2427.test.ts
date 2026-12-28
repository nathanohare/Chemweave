// @vitest-environment jsdom
//
// Labels that were saved as another structure with no warning.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { toMolfile } from '../src/chem/molfile';
import { labelGraph } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canonical = (smiles: string): string => RDKit.get_mol(smiles).get_smiles();
/** A label alone, on a carbon (z 6) or on a metal: the structure it is saved as, and what it is flagged with. */
function read(label: string, z = 0, charge = 0): { smiles: string; flags: string } {
  const doc = new Doc();
  doc.edit('x', () => { const a = doc.addAtom(0, 0, 6, { label, charge }).id; if (z) doc.addBond(a, doc.addAtom(20, 3, z).id, 1); });
  const mol = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
  return { smiles: mol ? mol.get_smiles() : 'refused', flags: [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join() };
}
const expectRead = (label: string, smiles: string, z = 0, charge = 0) => expect([label, read(label, z, charge)]).toEqual([label, { smiles: canonical(smiles), flags: '' }]);

// no source needed: each SMILES in this file is what the label's text writes out
describe('labels saved as another structure', () => {
  it('a group that ends in NC is an isocyanide', () => {
    // no source needed: the label written out (R–N≡C, IUPAC 2013, P-66.5.1.3)
    for (const [label, smiles] of [['CH2CH2NC', 'CCC[N+]#[C-]'], ['C6H4NC', 'Cc1ccc([N+]#[C-])cc1'], ['CH(CO2Me)NC', 'CC(C(=O)OC)[N+]#[C-]'], ['(CH2)6NC', 'CCCCCCC[N+]#[C-]'], ['CMe2NC', 'CC(C)(C)[N+]#[C-]'], ['OCH2CH2NC', 'COCC[N+]#[C-]']]) expectRead(label, smiles, 6);
    // (an amine with two methyl groups, and an amide's or amidine's N, are none)
    for (const label of ['Me2NC', 'CONC', 'PhCONC', 'C(=NMe)NC']) expect([label, read(label, 6).smiles.includes('[C-]#[N+]'), read(label, 6).flags !== '']).toEqual([label, false, true]);
  });
  it('an NC in brackets after its atom is an isocyanide too', () => {
    // no source needed: the label written out
    for (const [label, smiles] of [['CH(NC)Me', 'CC(C)[N+]#[C-]'], ['CH2CH(NC)CO2Me', 'CCC([N+]#[C-])C(=O)OC'], ['CH(NC)2', 'CC([N+]#[C-])[N+]#[C-]'], ['C6H4(NC)', 'Cc1ccc([N+]#[C-])cc1'], ['(NC)2CH', 'CC(C#N)C#N'], ['CH2CN', 'CCC#N'],
      // (each of the two by itself, however the cyano group is written; and one on the atom after it)
      ['CH(NC)CN', 'CC(C#N)[N+]#[C-]'], ['CH(NC)C#N', 'CC(C#N)[N+]#[C-]'], ['CH(CN)(NC)', 'CC(C#N)[N+]#[C-]'], ['CH(C#N)NC', 'CC(C#N)[N+]#[C-]'], ['MeCH(NC)', 'CC(C)[N+]#[C-]'], ['CMe2(NC)', 'CC(C)(C)[N+]#[C-]'],
      ['CH2CH(NC)CO2Na', 'CCC([N+]#[C-])C(=O)O[Na]'], ['Me(NC)CH', 'CC(C)C#N'], ['Ph(NC)CH', 'CC(C#N)c1ccccc1'],
      ['CHF(NC)', 'CC(F)[N+]#[C-]'], ['CF2(NC)', 'CC(F)(F)[N+]#[C-]'], ['CCl2(NC)', 'CC(Cl)(Cl)[N+]#[C-]'], ['CH2CF2(NC)', 'CCC(F)(F)[N+]#[C-]'], ['(CH2)2(NC)', 'CCC[N+]#[C-]'], ['Ac(NC)CH', 'CC(C#N)C(C)=O'],
      ['H3C(NC)CH', 'CC(C)C#N'], ['Me3C(NC)CH', 'CC(C#N)C(C)(C)C'], ['(Me)3C(NC)CH', 'CC(C#N)C(C)(C)C'], ['Me2CH(NC)CH', 'CC(C#N)C(C)C'], ['(CH2)2CH(NC)Me', 'CCCC(C)[N+]#[C-]'], ['F3C(NC)CH', 'CC(C#N)C(F)(F)F']]) expectRead(label, smiles, 6);
    // no source needed: the label written out (one that starts and ends with (NC) is written outward both ways, a dinitrile)
    expectRead('(NC)CH(NC)', 'CC(C#N)C#N', 6);
    for (const [label, smiles] of [['CF3(NC)', 'FC(F)(F)[N+]#[C-]'], ['(CH2=CH)(NC)', 'C=C[N+]#[C-]'], ['C2H5(NC)', 'CC[N+]#[C-]'], ['CMe3(NC)', 'CC(C)(C)[N+]#[C-]'], ['CPh3(NC)', '[C-]#[N+]C(c1ccccc1)(c1ccccc1)c1ccccc1']]) expectRead(label, smiles);
    // (nor do brackets that don't pair up stop the program)
    for (const label of ['C))(NC)', ')(NC)', 'C()(NC)', '((NC)']) for (const z of [0, 6]) expect([label, z, read(label, z).flags]).not.toEqual([label, z, '']);
    // (not read where the text doesn't tell which of the two it is)
    for (const label of ['Ts(NC)', 'Ac(NC)', 'Bpin(NC)', 'MeC(=O)(NC)', 'C(=NMe)(NC)', 'CO(NC)', 'O(NC)', '(CH2O)(NC)', '(CO2)(NC)', '(CH2NH)(NC)', '(CH2S)(NC)']) for (const z of [0, 6]) expect([label, z, read(label, z).flags]).not.toEqual([label, z, '']);
    for (const [label, smiles] of [['Ph(NC)', 'c1ccccc1[N+]#[C-]'], ['CNC(CH2C#N)(NC)NC', 'C(CC#N)([N+]#[C-])([N+]#[C-])[N+]#[C-]'], ['Pd(NC)2', 'N#C[Pd]C#N']]) expectRead(label, smiles);
    // (nor saved as a nitrile where the C before the NC is short of a bond)
    for (const label of ['CH2=CNC', 'PhCH=CNC']) expect([label, read(label, 6).smiles.includes('C#N'), read(label, 6).flags !== '']).toEqual([label, false, true]);
    // (a hydrogen written before the N makes it an amine)
    expect(read('CH2HNC', 6).flags).not.toBe('');
    // (a formula of an R says no double bond)
    for (const label of ['CNC2H4', 'C4H6NC']) expect([label, read(label).flags]).not.toEqual([label, '']);
  });
  it('a vinyl isocyanide is read whole, and gives a metal its carbon', () => {
    // no source needed: the label written out
    for (const [label, smiles] of [['CH2=CHNC', 'C=C[N+]#[C-]'], ['CNCH=CH2', 'C=C[N+]#[C-]'], ['PhCH=CHNC', 'c1ccccc1C=C[N+]#[C-]'], ['CH2=CHCH2NC', 'C=CC[N+]#[C-]']]) {
      expectRead(label, smiles);
      expect(read(label, 46)).toEqual({ smiles: expect.stringMatching(/\[C-\]->\[Pd\]|\[Pd\]<-\[C-\]/), flags: '' });
    }
  });
  it('an amine with two groups, or a hydrogen, before its N is no isocyanide', () => {
    for (const label of ['PhMeNC', 'MeEtNC', 'Ph(Me)NC', 'Me3SiHNC', 'Ph3SiHNC']) for (const z of [0, 46]) expect([label, z, read(label, z).flags]).not.toEqual([label, z, '']);
    // no source needed: 1-phenylethyl isocyanide and 1,2-diisocyanoethane, written out
    for (const [label, smiles] of [['PhMeCHNC', 'CC(c1ccccc1)[N+]#[C-]'], ['CN(CH2)2(NC)', '[C-]#[N+]CC[N+]#[C-]']]) expectRead(label, smiles);
  });
  it('an iodide after a metal with its aryl or alkyl group first is no oxidation number', () => {
    for (const label of ['PhPd(I)(PPh3)2', 'MePd(I)(PMe3)2', 'ArPd(I)(PPh3)2']) expect([label, read(label).flags]).toEqual([label, '']);
    for (const label of ['(PPh3)2Pd(I)Cl', 'LPd(I)', 'Pd(I)(PPh3)2']) expect([label, read(label).flags]).not.toEqual([label, '']);
  });
  it('a silylamide on a metal with its groups first', () => {
    const N = 'N([Si](C)(C)C)[Si](C)(C)C', C = 'C([Si](C)(C)C)[Si](C)(C)C';
    // no source needed: the label written out
    for (const [label, smiles] of [['((Me3Si)2N)2Mg', `[Mg](${N})${N}`], ['Zn((Me3Si)2N)2', `[Zn](${N})${N}`], ['((Me3Si)2N)3P', `P(${N})(${N})${N}`], ['((Me3Si)2CH)2Sn', `[Sn](${C})${C}`], ['((Me3Si)2N)Li', `[Li]${N}`], ['((iPr2N)2P)2O', 'O(P(N(C(C)C)C(C)C)N(C(C)C)C(C)C)P(N(C(C)C)C(C)C)N(C(C)C)C(C)C']]) expectRead(label, smiles);
    // no source needed: magnesium and zinc silanolates and a calcium phosphate, written out
    for (const [label, smiles] of [['((Me3Si)O)2Mg', '[Mg](O[Si](C)(C)C)O[Si](C)(C)C'], ['((Me3Si)O)2Zn', '[Zn](O[Si](C)(C)C)O[Si](C)(C)C'], ['((EtO)2PO2)2Ca', '[Ca](OP(=O)(OCC)OCC)OP(=O)(OCC)OCC'], ['(iPr2N)Li', '[Li]N(C(C)C)C(C)C'], ['(PhMeN)Li', '[Li]N(C)c1ccccc1'], ['(iPr2N)MgCl', 'CC(C)N(C(C)C)[Mg]Cl'], ['(H2N)Li', '[Li]N'], ['(MeCO2)MgCl', 'CC(=O)O[Mg]Cl'], ['(ONO2)K', 'O=[N+]([O-])[O-].[K+]'], ['((Me3Si)O)Li', 'C[Si](C)(C)[O-].[Li+]'], ['(SCN)K', 'N#C[S-].[K+]']]) expectRead(label, smiles);
    // (a nitrile in brackets, or an N with one group, is no amide)
    for (const label of ['(PhN)Li', '(MeN)Li']) expect([label, read(label).flags]).not.toEqual([label, '']);
    expect(read('(CH3CH2CN)Li').flags).not.toBe('');
    expect(read('(CN)Li').smiles).toBe(canonical('[Li]C#N'));
  });
  it('brackets nested deep are read without a long wait', () => {
    for (const label of [`C${'(NC)'.repeat(400)}`, `CH2CH${'(NC)'.repeat(1200)}`, `${'('.repeat(14)}Me3Si)2N${')C'.repeat(12)})2Mg`, `${'('.repeat(16)}H2${')C'.repeat(16)}H`]) {
      const start = performance.now();
      labelGraph(label, 1);
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });
  it('acid anions have their charge on an oxygen', () => {
    // hydrogensulfite, hydrogenphosphonate, hydridodioxidosulfate and hydrogentellurite: IUPAC Red Book 2005, tables IR-8.1 and IX
    for (const [label, smiles] of [['HSO3', 'OS(=O)[O-]'], ['H2PO3', 'O[PH](=O)[O-]'], ['SO2H', 'O=[SH][O-]'], ['HSO2', 'O=[SH][O-]'], ['TeO3H', 'O[Te](=O)[O-]']]) {
      expectRead(`${label}-`, smiles);
      expectRead(label, smiles, 0, -1);
    }
    for (const label of ['NaSO2H', 'Na(HSO2)']) expectRead(label, '[Na+].O=[SH][O-]');
    expectRead('O2SH-', 'O=[SH][O-]');
    // (on a metal by its O)
    expect(read('H2PO3-', 46).smiles).toBe(canonical('O[PH](=O)[O-]->[Pd]'));
    expect(read('HSO3-', 6).flags).not.toBe('');
  });
  it('hydrogens a label doesn\'t show are said with no bond to it, and on a metal, too', () => {
    for (const label of ['(Me3Si)2NCO', 'MeOCONC', 'CH(ICl)Me', 'CH3CH2C(O)NC']) for (const z of [0, 46]) expect([label, z, read(label, z).flags]).not.toEqual([label, z, '']);
    // (not where only the group's own bond is missing, or a whole molecule)
    for (const label of ['CH2CH2CN', 'CHPh', 'NEt3', 'MeO2C', 'PPh2', 'EtOH', 'CMe2OH', 'C(O)Me', 'CH2CO2Me', 'CH2CO2', 'Br2', 'NC-', 'DCC']) expect([label, read(label).flags]).toEqual([label, '']);
    expect(read('OC', 46).flags).toBe('');
  });
  it('phosphates, phosphinates and dithiophosphates in brackets are joined to a metal by an oxygen or sulfur', () => {
    // no source needed: the salts of diethyl phosphate, diphenylphosphinic acid, phosphoric and phosphonic acid and of O,O-diethyl dithiophosphate, written out
    for (const [label, smiles] of [['((Me2N)2PO2)2Ca', '[Ca](OP(=O)(N(C)C)N(C)C)OP(=O)(N(C)C)N(C)C'], ['((EtO)2PO2)Na', 'CCOP(=O)([O-])OCC.[Na+]'], ['(Ph2PO2)2Ca', '[Ca](OP(=O)(c1ccccc1)c1ccccc1)OP(=O)(c1ccccc1)c1ccccc1'],
      ['Zn(O2PMe2)2', 'CP(C)(=O)O[Zn]OP(C)(C)=O'], ['((MeO)(EtO)PO2)2Ca', 'CCOP(=O)(OC)O[Ca]OP(=O)(OC)OCC'], ['(H2PO3)2Ca', 'O[PH](=O)O[Ca]O[PH](=O)O'],
      ['(H2PO4)2Ca', 'OP(O)(=O)O[Ca]OP(O)(O)=O'], ['((EtO)2PO2)MgBr', 'CCOP(=O)(OCC)O[Mg]Br'], ...['((EtO)2PS2)2Zn', 'Zn((EtO)2PS2)2', 'Zn(S2P(OEt)2)2'].map((x) => [x, 'CCOP(=S)(OCC)S[Zn]SP(=S)(OCC)OCC'])]) expectRead(label, smiles);
    // (and to an alkali metal as its ions)
    for (const label of ['K(S2P(OEt)2)', '(S2P(OEt)2)K', 'KS2P(OEt)2']) expectRead(label, 'CCOP(=S)([S-])OCC.[K+]');
    expectRead('K(S2PPh2)', 'S=P([S-])(c1ccccc1)c1ccccc1.[K+]');
  });
  it('phosphine oxides with their groups first are joined by the phosphorus', () => {
    // no source needed: dppm dioxide, its imide, tetramethyl methylenebisphosphonate and pyrophosphoryl chloride, written out
    for (const [label, smiles] of [['(Ph2PO)2CH2', 'O=P(CP(=O)(c1ccccc1)c1ccccc1)(c1ccccc1)c1ccccc1'], ['(Ph2PO)2NH', 'O=P(NP(=O)(c1ccccc1)c1ccccc1)(c1ccccc1)c1ccccc1'],
      ['((MeO)2PO)2CH2', 'COP(=O)(OC)CP(=O)(OC)OC'], ['(Cl2PO)2O', 'ClP(Cl)(=O)OP(Cl)(Cl)=O'], ['(Ph2PS)2NH', 'S=P(NP(=S)(c1ccccc1)c1ccccc1)(c1ccccc1)c1ccccc1'], ['(Ph2PO)2S', 'O=P(SP(=O)(c1ccccc1)c1ccccc1)(c1ccccc1)c1ccccc1']]) expectRead(label, smiles);
  });
  it('a salt written as NaO2Me is flagged on a bond', () => {
    for (const label of ['NaO2Me', 'KO2Et', 'LiO2Me']) for (const z of [6, 46]) expect([label, z, read(label, z).flags]).not.toEqual([label, z, '']);
  });
});
