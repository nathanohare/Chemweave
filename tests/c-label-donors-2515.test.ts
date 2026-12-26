// @vitest-environment jsdom
//
// Labels whose lone pair is given by an atom that is not written first (coordinators #2515). Drawings are made here.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { molfileToSave } from '../src/io/chem-formats';
import { atomWarnings } from '../src/chem/warnings';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
const L = new Doc().style.bondLength;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const canon = (text: string): string | null => { const m = RDKit.get_mol(text); if (!m) return null; const s = m.get_smiles(); m.delete(); return s; };
const draw = (label: string, z: number, display: 'dative' | 'solid' = 'dative') => {
  const doc = new Doc();
  const a = doc.edit('b', () => { const l = doc.addAtom(0, 0, 6, { label }), m = doc.addAtom(L, 0, z); doc.addBond(l.id, m.id, 1, display, {}); return l; });
  return { tip: canon(labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a))!.smiles.replaceAll('*', z === 78 ? '[Pt]' : 'B')), mol: canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock), warnings: atomWarnings(doc, a) };
};
const is = (label: string, smiles: string, metals = true) => {
  const want = canon(smiles);
  expect(want, smiles).not.toBeNull();
  expect(draw(label, 5), label).toEqual({ tip: want, mol: want, warnings: [] });
  if (metals) expect(draw(label, 78).mol, label).toBe(canon(smiles.replace(/^B<-/, '[Pt]<-')));
};

describe('A dative bond drawn at no letter of a label', () => {
  it('is not from the N of a nitro group or the carbon or sulfur of a sulfone', () => {
    // (the N of a nitro group is N+ with no lone pair, and a sulfone's S has none left: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 11 and 15)
    is('O2NC6H4SO2Me', 'B<-O=S(C)(=O)c1ccc([N+](=O)[O-])cc1');
    is('O2NC6H4N=NPh', 'B<-N(=Nc1ccccc1)c1ccc([N+](=O)[O-])cc1');
    is('CH3SO2CH3', 'B<-O=S(C)(C)=O');
    is('MeSO2Me', 'B<-O=S(C)(C)=O');
    is('CH3OCH2CH2OCH3', 'B<-O(C)CCOC');
  });
  it('to boron is from the N, O or P of an allyl or propargyl group', () => {
    // (boron takes the pair of an amine or an alcohol: H. C. Brown, Organic Syntheses via Boranes, 1975)
    is('CH2=CHCH2NH2', 'B<-NCC=C', false);
    is('HC#CCH2NH2', 'B<-NCC#C', false);
    is('CH2=CHCH2OH', 'B<-OCC=C', false);
    is('H2C=CHCH2PPh2', 'B<-P(CC=C)(c1ccccc1)c1ccccc1', false);
    // (a metal's line may be to the π bond, and stays: Miessler, Inorganic Chemistry, 5th ed., ch. 13)
    expect(draw('CH2=CHCH2NH2', 78).mol).toMatch(/\[CH2?\]->\[Pt\]/);
  });
  it('is from the C=O of an ester or amide written from its other end', () => {
    // (Lewis acids bind the C=O oxygen of esters and amides: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 10)
    is('MeOC(=O)Me', 'B<-O=C(C)OC');
    is('EtOAc', 'B<-O=C(C)OCC');
    is('MeNHC(=O)Me', 'B<-O=C(C)NC');
    is('Me2NC(=O)H', 'B<-O=CN(C)C');
    is('MeSC(=O)Me', 'B<-O=C(C)SC');
  });
  it('is as before from an amine, an amino alcohol, an acid and a sulfonamide drawn by its N', () => {
    // (no source needed: each is joined by the atom written first)
    is('H2NCH2CH2OH', 'B<-NCCO');
    is('HOCH2CH2NH2', 'B<-OCCN');
    is('AcOH', 'B<-OC(C)=O');
    is('H2NSO2Me', 'B<-NS(C)(=O)=O');
    is('Ph2PC(=O)Me', 'B<-P(C(C)=O)(c1ccccc1)c1ccccc1');
  });
  it('from a label with different atoms that could give it, none of them first, is flagged', () => {
    for (const label of ['O2NC6H4S(O)Me', 'O2NCH2CH2SSMe', 'PhCH2SCH2CH2NH2']) for (const z of [5, 78]) expect(draw(label, z).warnings, label).toEqual([`“${label}” may be read wrongly: the dative bond is from an atom that has no bond or lone pair to give. Check its structure, or draw it.`]);
  });
  it('and a plain line, from CO2 or SO3 to a metal stay at the C or S', () => {
    // (Miessler, Inorganic Chemistry, 5th ed., ch. 14)
    for (const display of ['dative', 'solid'] as const) expect(['CO2', 'SO3'].map((x) => draw(x, 78, display).mol)).toEqual(['O=[C](=O)->[Pt]', 'O=[S](=O)(=O)->[Pt]'].map(canon));
  });
});
