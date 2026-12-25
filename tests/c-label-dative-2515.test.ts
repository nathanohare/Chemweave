// @vitest-environment jsdom
//
// Labels whose lone pair is given by an atom that is not written first (coordinators #2515). Drawings are made here.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, joinValence } from '../src/model';
import { takesBonds } from '../src/chem/aromatic';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { molfileToSave } from '../src/io/chem-formats';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
const L = new Doc().style.bondLength;

describe('a dative bond drawn at no letter of a label', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
  const canon = (text: string): string | null => { const m = RDKit.get_mol(text); if (!m) return null; const s = m.get_smiles(); m.delete(); return s; };
  const draw = (label: string, z: number, display: 'dative' | 'solid' = 'dative') => {
    const doc = new Doc();
    const a = doc.edit('b', () => { const l = doc.addAtom(0, 0, 6, { label }), m = doc.addAtom(L, 0, z); doc.addBond(l.id, m.id, 1, display, {}); return l; });
    return { tip: canon(labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a))!.smiles.replaceAll('*', z === 78 ? 'Pt' : 'B')), mol: canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock) };
  };
  const both = (smiles: string) => ({ tip: canon(smiles), mol: canon(smiles) });

  // (sulfoxides and sulfones, the latter by an O: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 15; the N
  // of a nitro group is N+ with no lone pair)
  it.each([['O2NC6H4SO2Me', 'B<-O=S(C)(=O)c1ccc([N+](=O)[O-])cc1'], ['O2NC6H4N=NPh', 'B<-N(=Nc1ccccc1)c1ccc([N+](=O)[O-])cc1'], ['O2NCH2CH2SSMe', 'B<-S(CC[N+](=O)[O-])SC'], ['CH3SO2CH3', 'B<-O=S(C)(C)=O'], ['MeSO2Me', 'B<-O=S(C)(C)=O']])('is from an atom with a pair, never the N of a nitro group or the S of a sulfone: %s', (label, want) => {
    expect(draw(label, 5)).toEqual(both(want));
    expect(draw(label, 78).mol).toBe(canon(want.replace(/^B<-/, '[Pt]<-')));
  });

  // (boron takes the pair of an amine or an alcohol: H. C. Brown, Organic Syntheses via Boranes, 1975; a metal takes the
  // C=C itself: Miessler, Inorganic Chemistry, 5th ed., ch. 13)
  it.each([['CH2=CHCH2NH2', 'B<-NCC=C'], ['HC#CCH2NH2', 'B<-NCC#C'], ['CH2=CHCH2OH', 'B<-OCC=C']])('to boron is from the N or O of an allyl or propargyl group, not its carbon: %s', (label, want) => {
    expect(draw(label, 5)).toEqual(both(want));
    // (a metal's line may be to the π bond, and stays)
    expect(draw(label, 78).mol).toMatch(/\[CH2?\]->\[Pt\]/);
  });

  // (Lewis acids and metals on the C=O oxygen of esters and amides, whose other atom shares its pair with the C=O: Clayden,
  // Greeves and Warren, Organic Chemistry, 2nd ed., ch. 10; so in N,N-dimethylformamide complexes)
  it.each([['MeOC(=O)Me', 'B<-O=C(C)OC'], ['MeNHC(=O)Me', 'B<-O=C(C)NC'], ['Me2NC(=O)H', 'B<-O=CN(C)C'], ['MeSC(=O)Me', 'B<-O=C(C)SC']])('is from the C=O of an ester or amide written from its other end: %s', (label, want) => {
    expect(draw(label, 5)).toEqual(both(want));
    for (const d of ['dative', 'solid'] as const) expect(draw(label, 78, d).mol).toBe(canon(want.replace(/^B<-/, '[Pt]<-')));
  });

  it.each([['MeONO2', 'B<-O=[N+]([O-])OC'], ['Me2NNO2', 'B<-O=[N+]([O-])N(C)C']])('is from the N=O of a nitrate ester or a nitramine: %s', (label, want) => {
    expect(draw(label, 5)).toEqual(both(want));
  });

  it('is as before from an amine, an ether with two oxygens and an amino alcohol', () => {
    expect(draw('H2NCH2CH2OH', 5)).toEqual(both('B<-NCCO'));
    expect(draw('MeNH2', 5)).toEqual(both('B<-NC'));
    expect(draw('CH3OCH2CH2OCH3', 5).mol).toBe(canon('B<-COCCOC'));
  });
});

// (carbon makes four bonds)
describe('the room of a later atom of a label', () => {
  it('is for all the bonds drawn to it together', () => {
    const doc = new Doc();
    const [a, two] = doc.edit('b', () => {
      const l = doc.addAtom(0, 0, 6, { label: 'SCH' }), x = doc.addAtom(L, 0, 6), y = doc.addAtom(0, L, 6), w = doc.addAtom(-L, 0, 6);
      doc.addBond(l.id, x.id, 1, 'solid', { beginAttach: 2 });
      const q = doc.addBond(l.id, y.id, 1, 'solid', { beginAttach: 2 })!;
      doc.addBond(l.id, w.id, 1);
      return [l, q] as const;
    });
    expect(takesBonds(a, 3, doc)).toBe(true);
    // (its H, the S and two bonds: a double one would be a fifth)
    expect(takesBonds(a, 4, doc, (b) => (b.id === two.id ? 2 : joinValence(b)))).toBe(false);
  });
});
