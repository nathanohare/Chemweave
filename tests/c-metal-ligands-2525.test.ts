// @vitest-environment jsdom
//
// Coordinators #2525: phosphine sulfides, phosphine oxides and dinitrogen in brackets on a metal. The chemistry engine
// (RDKit) compares each label with a SMILES written out by hand from its formula.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { molfileToSave } from '../src/io/chem-formats';
import { atomWarnings } from '../src/chem/warnings';
import { readSpecies } from '../src/chem/species';
import { countElectrons } from '../src/chem/electrons';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string => { const m = RDKit.get_mol(s); try { return m.get_smiles(); } finally { m.delete(); } };
/** The structure a label is saved as, alone or with `bonds` to carbon, and its warnings. */
function read(text: string, bonds = 0) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text }).id;
    for (let i = 0; i < bonds; i++) doc.addBond(id, doc.addAtom(i ? -30 : 30, 0, 6).id, 1);
  });
  return { smiles: canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock), warnings: atomWarnings(doc, doc.atoms.get(id)!), state: countElectrons(doc, id).map((c) => c.oxidation) };
}
const same = (text: string, smiles: string, bonds = 0) => {
  const { smiles: got, warnings } = read(text, bonds);
  expect({ smiles: got, warnings }, text).toEqual({ smiles: canon(smiles), warnings: [] });
};

// (phosphine sulfides, selenides and oxides give a metal the lone pair of their S, Se or O: Greenwood and Earnshaw, Chemistry of the
// Elements, 2nd ed., ch. 12. Source: IUPAC Red Book 2005, IR-7, for a neutral ligand in a formula and the oxidation state it leaves)
describe('A phosphine sulfide or its like in brackets on a metal', () => {
  it('is a whole ligand that gives its lone pair', () => {
    same('AuCl(SPPh3)', 'Cl[Au]<-S=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    same('PdCl2(SePPh3)2', 'Cl[Pd](Cl)(<-[Se]=P(c1ccccc1)(c1ccccc1)c1ccccc1)<-[Se]=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    same('PdCl2(Ph3PS)', 'Cl[Pd](Cl)<-S=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    same('AuCl(SPMe3)', 'Cl[Au]<-S=P(C)(C)C');
    same('PdCl2(OP(OMe)3)2', 'Cl[Pd](Cl)(<-O=P(OC)(OC)OC)<-O=P(OC)(OC)OC');
    same('TiCl4(OPCl3)2', 'Cl[Ti](Cl)(Cl)(Cl)(<-O=P(Cl)(Cl)Cl)<-O=P(Cl)(Cl)Cl');
    same('UO2Cl2(OAsPh3)', 'O=[U](=O)(Cl)(Cl)<-O=[As](c1ccccc1)(c1ccccc1)c1ccccc1');
    same('[Au(SPMe3)2]+', 'CP(C)(C)=S->[Au+]<-S=P(C)(C)C');
    same('AuCl(SPMe3)', 'C[Au](Cl)<-S=P(C)(C)C', 1);
  });
  it('leaves the metal its oxidation state', () => {
    // (as the phosphine complexes AuCl(PPh3) and PdCl2(PPh3)2 have)
    expect(['AuCl(SPPh3)', 'PdCl2(SPPh3)2', '[Au(SPPh3)2]+'].map((x) => read(x).state)).toEqual([[1], [2], [1]]);
  });
  it('and an anion with one bond to make is not', () => {
    // (no source needed: each S and O has two bonds)
    same('Pd(SPPh2)Cl', 'Cl[Pd]SP(c1ccccc1)c1ccccc1');
    same('Pd(OP(O)Me2)Cl', 'Cl[Pd]OP(C)(C)=O');
    same('Pd(OSiMe3)Cl', 'Cl[Pd]O[Si](C)(C)C');
  });
});

// (dinitrogen, N≡N, bound by one end: [Ru(NH3)5(N2)]2+, Allen and Senoff, Chem. Commun. 1965, 621; Mo(N2)2(dppe)2, Greenwood and
// Earnshaw, the same, ch. 11. Source: those)
describe('Dinitrogen in brackets on a metal', () => {
  it('is N≡N with its lone pair on the metal', () => {
    same('PdCl2(N2)', 'Cl[Pd](Cl)<-N#N');
    same('[Ru(NH3)5(N2)]2+', '[NH3]->[Ru+2](<-[NH3])(<-[NH3])(<-[NH3])(<-[NH3])<-N#N');
    // (nor does the iron of a ferrocenyl phosphine count as a second metal)
    expect(read('Mo(dppf)(N2)(CO)3', 0, false).smiles).toMatch(/N#\[?N/);
    same('Ni(N2)4', 'N#N->[Ni](<-N#N)(<-N#N)<-N#N');
    same('W(CO)5(N2)', '[O+]#[C-]->[W](<-[C-]#[O+])(<-[C-]#[O+])(<-[C-]#[O+])(<-[C-]#[O+])<-N#N');
  });
  it('and a diazenido group, a diazo carbon and the N2 between two metals are read as before', () => {
    // (no source needed: the text has a group on its second N, or no metal, or two)
    same('PdCl(N2Ph)', 'Cl[Pd]NNc1ccccc1');
    same('CH2(N2)', 'C=[N+]=[N-]');
    expect(read('Cp2Ti(N2)TiCp2').smiles).not.toContain('N#');
  });
});

describe('These ligands written before their metal', () => {
  it('are read as when written after it', () => {
    for (const [before, after] of [['(OPPh3)2PdCl2', 'PdCl2(OPPh3)2'], ['(Ph3PO)2PdCl2', 'PdCl2(OPPh3)2'], ['(SPPh3)AuCl', 'AuCl(SPPh3)'], ['(Ph3PS)AuCl', 'AuCl(SPPh3)'], ['(N2)W(CO)5', 'W(CO)5(N2)'], ['(N2)2Mo(PMe3)4', 'Mo(PMe3)4(N2)2']]) {
      const { warnings, smiles, state } = read(before);
      expect({ smiles, warnings, state }, before).toEqual({ ...read(after), warnings: [] });
      expect(state, before).toHaveLength(1);
    }
    same('(SPMe3)AuCl', 'Cl[Au]<-S=P(C)(C)C');
    same('(Me3PO)2PdCl2', 'Cl[Pd](Cl)(<-O=P(C)(C)C)<-O=P(C)(C)C');
    same('PdCl2(Et3PO)', 'Cl[Pd](Cl)<-O=P(CC)(CC)CC');
    // (the oxygens and halides of MoO2Cl2 and VOCl2 each on the metal)
    same('(OPMe3)2MoO2Cl2', 'O=[Mo](=O)(Cl)(Cl)(<-O=P(C)(C)C)<-O=P(C)(C)C');
    same('(OPMe3)2UO2(NO3)2', 'O=[U](=O)(O[N+](=O)[O-])(O[N+](=O)[O-])(<-O=P(C)(C)C)<-O=P(C)(C)C');
    same('(OPMe3)2VOCl2', 'O=[V](Cl)(Cl)(<-O=P(C)(C)C)<-O=P(C)(C)C');
  });
  it('and in a text box', () => {
    for (const text of ['AuCl(SPPh3)', 'AuCl(Ph3PS)', '(Ph3PS)AuCl', '(Me3PSe)AuCl', 'W(CO)5(N2)']) expect(readSpecies(text), text).not.toBeNull();
  });
});
