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
  const both = (smiles: string) => { const s = canon(smiles); expect(s, smiles).not.toBeNull(); return { tip: s, mol: s }; };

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

  // (each other atom of them with a pair shares it with the N=O: Clayden, the same, ch. 7)
  it.each([['MeONO2', 'B<-O=[N+]([O-])OC'], ['Me2NNO2', 'B<-O=[N+]([O-])N(C)C']])('is from the N=O of a nitrate ester or a nitramine: %s', (label, want) => {
    expect(draw(label, 5)).toEqual(both(want));
  });

  it('is as before from an amine and an amino alcohol', () => {
    expect(draw('H2NCH2CH2OH', 5)).toEqual(both('B<-NCCO'));
    expect(draw('MeNH2', 5)).toEqual(both('B<-NC'));
  });

  // (an amine, a phosphine or a sulfide before an oxygen, whose pairs are held more tightly; hard acceptors take N before S:
  // Miessler, Inorganic Chemistry, 5th ed., ch. 6; amino acids give metals their N: ch. 9. Phosphines keep their pair beside a C=O)
  it.each([['HOCH2CH2NH2', 'B<-NCCO'], ['H2NCH2CO2H', 'B<-NCC(=O)O'], ['(MeO)3SiCH2CH2CH2NH2', 'B<-NCCC[Si](OC)(OC)OC'], ['O2NC6H4OCH2CH2NH2', 'B<-NCCOc1ccc([N+](=O)[O-])cc1'],
    ['MeSO2CH2CH2NH2', 'B<-NCCS(C)(=O)=O'], ['Ph2PC(=O)Me', 'B<-P(C(C)=O)(c1ccccc1)c1ccccc1'], ['Ph2P(O)CH2PPh2', 'B<-P(CP(=O)(c1ccccc1)c1ccccc1)(c1ccccc1)c1ccccc1']])('is from the best donor of a label with several: %s', (label, want) => {
    expect(draw(label, 5)).toEqual(both(want));
    for (const d of ['dative', 'solid'] as const) expect(draw(label, 78, d).mol).toBe(canon(want.replace(/^B<-/, '[Pt]<-')));
  });

  it('is from the N before an S to boron, and from an O of a diether, never a carbon', () => {
    expect(draw('PhCH2SCH2CH2NH2', 5)).toEqual(both('B<-NCCSCc1ccccc1'));
    expect(draw('CH3OCH2CH2OCH3', 5)).toEqual(both('B<-O(C)CCOC'));
  });

  // (dimethyl sulfoxide by its O on boron and other hard acceptors, by its S or O on platinum, as written; hard acceptors take O before S: the same, ch. 6 and 9)
  it('is from the O of a sulfoxide written first, and from an O before an S to boron', () => {
    for (const label of ['OSMe2', 'O=SMe2']) expect([draw(label, 5).mol, draw(label, 78).mol], label).toEqual([canon('B<-O=S(C)C'), canon('[Pt]<-O=S(C)C')]);
    // (but from a better donor it has beside its sulfoxide)
    expect(draw('OS(Me)CH2CH2NH2', 78).mol).toBe(canon('[Pt]<-NCCS(C)=O'));
    expect(draw('OS(Me)CH2CH2PPh2', 78).mol).toBe(canon('[Pt]<-P(CCS(C)=O)(c1ccccc1)c1ccccc1'));
    expect(draw('Me2SO', 5)).toEqual(both('B<-O=S(C)C'));
    expect(draw('HOCH2CH2SMe', 5)).toEqual(both('B<-OCCSC'));
    expect(draw('HOCH2CH2SMe', 78).mol).toBe(canon('[Pt]<-S(C)CCO'));
  });

  // (aluminum, zinc and magnesium halides are hard or borderline acids, mercury(II) and platinum(II) soft: the same book, ch. 6)
  it('to a metal typed with its halides is as to that metal', () => {
    const to = (label: string, metal: string): string | undefined => {
      const doc = new Doc();
      doc.edit('b', () => { const l = doc.addAtom(0, 0, 6, { label }), m = doc.addAtom(L, 0, 6, { label: metal }); doc.addBond(l.id, m.id, 1, 'dative', {}); });
      const block = molfileToSave(doc, [...doc.atoms.keys()]).molblock, names = new Map([...block.matchAll(/^M {2}V30 (\d+) ([A-Z][a-z]?) -?\d/gm)].map((m) => [m[1], m[2]]));
      // (the coordination bond in the file, from its donor: CTfile Formats, bond type 9)
      return names.get(/^M {2}V30 \d+ 9 (\d+) \d+/m.exec(block)?.[1] ?? '');
    };
    for (const metal of ['AlCl3', 'ZnCl2', 'MgBr2']) expect([to('HOCH2CH2SMe', metal), to('CH2=CHCH2NH2', metal)], metal).toEqual(['O', 'N']);
    for (const metal of ['HgCl2', 'PtCl2']) expect(to('HOCH2CH2SMe', metal), metal).toBe('S');
  });

  it('is from the O of a silanol on a plain line too, never its Si', () => {
    expect(draw('Ph3SiOH', 78, 'solid').mol).toBe(canon('[Pt]<-O[Si](c1ccccc1)(c1ccccc1)c1ccccc1'));
  });

  // (magnesium has no d electrons for the π bond of an alkene: the same book, ch. 13; CO2 on a metal is bound by its C or its C=O: ch. 14)
  it('to magnesium is from the N of allylamine, and a plain line from CO2 to a metal stays at its C', () => {
    expect(draw('CH2=CHCH2NH2', 12).mol).toContain('[NH2]->[Mg');
    expect(draw('CO2', 78, 'solid').mol).toBe(canon('O=[C](=O)->[Pt]'));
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
