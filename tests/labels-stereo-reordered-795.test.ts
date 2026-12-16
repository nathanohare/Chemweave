// Labels drawn out keep the stereo of the groups in them, and labels read in another order than
// written join a bond where its character says. Coordinators #795 (from #190 and #1233).
// Drawings are made up here in code. SMILES stereo is read by the OpenSMILES rules (OpenSMILES
// specification 3.9: a centre's @ or @@ by the order its neighbours are written; / and \ round a
// double bond for its E or Z), and the molecules compared by the chemistry engine (RDKit), not by
// the code under test. Exact masses from the IUPAC atomic masses (C 12, H 1.007825, N 14.003074,
// O 15.994915, Cl 34.968853, Pt 194.964791).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addNicknames, labelAtomAt, labelDonates, removeNickname } from '../src/chem/labels';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canon = (smi: string): string => {
  const m = RDKit.get_mol(smi);
  expect(m).toBeTruthy();
  const s = m.get_smiles();
  m.delete();
  return s;
};
const engine = (doc: Doc): { smiles: string; mass: number } => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
  expect(m).toBeTruthy();
  const r = { smiles: m.get_smiles(), mass: JSON.parse(m.get_descriptors()).exactmw };
  m.delete();
  return r;
};
/** Expand Label as the app runs it: the SMILES the engine is asked for, its molfile, the label drawn out. */
const expand = (doc: Doc, lab: number): void => {
  const smiles = oneBondSmiles(doc, doc.atoms.get(lab)!);
  expect(smiles).not.toBeNull();
  const m = RDKit.get_mol(expandSmiles(doc, lab, smiles!));
  expect(m).toBeTruthy();
  const mb = m.get_molblock();
  m.delete();
  doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
};
/** A chlorine atom with a label on it, by one plain bond. */
const onCl = (label: string): { doc: Doc; lab: number } => {
  const doc = new Doc();
  let lab = 0;
  doc.edit('d', () => {
    const cl = doc.addAtom(0, 0, 17), l = doc.addAtom(20, 0, 6, { label });
    doc.addBond(cl.id, l.id, 1, 'solid');
    lab = l.id;
  });
  return { doc, lab };
};

describe('Expand Label keeps the stereo of an abbreviation inside a longer label', () => {
  // A nickname's SMILES starts at the atom it joins by, so the group on a CH2 is CH2 written before it.
  const nicks: Record<string, string> = {
    // the two 1-phenylethyl groups, (R) and (S)
    Xpa: '[C@@H](C)c1ccccc1', Xpb: '[C@H](C)c1ccccc1',
    // (E)- and (Z)-but-2-enyl, and (E)- and (Z)-prop-1-enyl, whose mark is on the bond it joins by
    Xba: 'C/C=C/C', Xbb: 'C/C=C\\C', Xva: '/C=C/C', Xvb: '/C=C\\C',
    // a ring with two centres: a (5-methyltetrahydrofuran-2-yl)methyl group
    Xr: 'C[C@H]1CC[C@@H](C)O1',
    // a diene with one E and one Z double bond
    Xd: 'C/C=C/C=C\\C',
  };
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const n of Object.keys(nicks)) removeNickname(n); });

  for (const [label, wanted] of [
    ['CH2Xpa', 'ClC[C@@H](C)c1ccccc1'], ['CH2Xpb', 'ClC[C@H](C)c1ccccc1'],
    ['OXpa', 'ClO[C@@H](C)c1ccccc1'], ['OXpb', 'ClO[C@H](C)c1ccccc1'],
    ['CH2Xba', 'ClCC/C=C/C'], ['CH2Xbb', 'ClCC/C=C\\C'],
    ['CH2Xva', 'ClC/C=C/C'], ['CH2Xvb', 'ClC/C=C\\C'],
    ['CH2Xr', 'ClCC[C@H]1CC[C@@H](C)O1'], ['CH2Xd', 'ClCC/C=C/C=C\\C'],
  ] as const) {
    it(`draws ${label} on Cl out as ${wanted}`, () => {
      const { doc, lab } = onCl(label);
      expand(doc, lab);
      expect(engine(doc).smiles).toBe(canon(wanted));
    });
  }

  it('keeps the stereo of a whole label that is the abbreviation (as before)', () => {
    for (const [label, wanted] of [['Xpa', 'Cl[C@@H](C)c1ccccc1'], ['Xpb', 'Cl[C@H](C)c1ccccc1'], ['Xva', 'Cl/C=C/C'], ['Xvb', 'Cl/C=C\\C']] as const) {
      const { doc, lab } = onCl(label);
      expand(doc, lab);
      expect(engine(doc).smiles).toBe(canon(wanted));
    }
  });
});

/** The partners of Pt in the molfile the writer saves, sorted. */
function ptPartners(doc: Doc): string[] {
  const m = RDKit.get_mol(writeMolFile(doc).text);
  expect(m).toBeTruthy();
  const j = JSON.parse(m.get_json());
  m.delete();
  const atoms: { z?: number }[] = j.molecules[0].atoms.map((a: { z?: number }) => a);
  const z = (i: number) => atoms[i].z ?? 6;
  const pt = atoms.findIndex((a) => a.z === 78);
  return (j.molecules[0].bonds as { atoms: number[] }[]).filter((b) => b.atoms.includes(pt)).map((b) => (z(b.atoms[0] === pt ? b.atoms[1] : b.atoms[0]) === 6 ? 'C' : z(b.atoms[0] === pt ? b.atoms[1] : b.atoms[0]) === 7 ? 'N' : 'O')).sort();
}

describe('a label read from its last atom (H2NCH2CH2, HOCH2, MeOCH2CH2) joins a bond where its character says', () => {
  it('finds the atom of a character of a reordered label', () => {
    // HOCH2 is read C(H2)–O(H): its O (character 1) is atom 1; a dative bond takes no room
    expect(labelAtomAt('HOCH2', 1, 1, 0)).toBe(1);
    // H2NCH2CH2 is read CH2–CH2–NH2 from its far CH2: the N (character 2) is atom 2
    expect(labelAtomAt('H2NCH2CH2', 1, 2, 0)).toBe(2);
    // MeOCH2CH2: its O (character 2) is atom 2 of CH2–CH2–O–Me
    expect(labelAtomAt('MeOCH2CH2', 1, 2, 0)).toBe(2);
    // the N has no room for a bond of its own, so a single bond stays on the CH2 the label is read from
    expect(labelAtomAt('H2NCH2CH2', 1, 2, 1)).toBeNull();
    // nor MeSCH2's S: joined there, its CH2 would need a hydrogen the label doesn't write
    expect(labelAtomAt('MeSCH2', 1, 2, 1)).toBeNull();
  });

  // 2-aminoethyl, 2-methoxyethyl and 2-hydroxyethyl as chelates on Pt (Crabtree, The Organometallic
  // Chemistry of the Transition Metals, 6th ed., ch. 2 and 4: the carbon's own bond and the N's or
  // O's lone pair): one plain line to the far CH2, one to the N or O. C2H6NPt 239.0148, C3H8OPt
  // 254.0145, C2H5OPt 239.9988.
  it('writes a chelating H2NCH2CH2, MeOCH2CH2 or HOCH2CH2 on Pt as a Pt–C bond and the N or O lone pair', () => {
    for (const [label, cAt, dAt, donor, mass] of [['H2NCH2CH2', 7, 2, 'N', 239.0148], ['MeOCH2CH2', 7, 2, 'O', 254.0145], ['HOCH2CH2', 6, 1, 'O', 239.9988]] as const) {
      const doc = new Doc();
      doc.edit('d', () => {
        const pt = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label });
        doc.addBond(pt.id, l.id, 1, 'solid', { endAttach: cAt });
        doc.addBond(pt.id, l.id, 1, 'solid', { endAttach: dAt });
      });
      expect(ptPartners(doc)).toEqual(['C', donor].sort());
      expect(engine(doc).mass).toBeCloseTo(mass, 3);
    }
  });

  // A single plain line from Pt drawn to the N of H2NCH2CH2 or the O of HOCH2: the label's CH2 is
  // where it joins (the N and O are full), so the writer and Expand Label both draw the carbon's bond,
  // 2-aminoethyl (C2H6NPt, 239.0148) and hydroxymethyl (CH3OPt, 225.9832), never ethylamine or
  // methanol with a hydrogen the label doesn't write
  it('writes and draws out H2NCH2CH2 and HOCH2 on Pt by their carbon, wherever the line meets them', () => {
    for (const [label, at, mass] of [['H2NCH2CH2', 2, 239.0148], ['H2NCH2CH2', undefined, 239.0148], ['HOCH2', 1, 225.9832], ['HOCH2', undefined, 225.9832], ['HOCH2CH2', 1, 239.9988]] as const) {
      const doc = new Doc();
      let lab = 0, pt = 0;
      doc.edit('d', () => {
        const p = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label });
        doc.addBond(p.id, l.id, 1, 'solid', at !== undefined ? { endAttach: at } : {});
        lab = l.id; pt = p.id;
      });
      expect(ptPartners(doc)).toEqual(['C']);
      expect(engine(doc).mass).toBeCloseTo(mass, 3);
      expand(doc, lab);
      expect(doc.neighbors(pt).map((n) => n.z)).toEqual([6]);
      expect(engine(doc).mass).toBeCloseTo(mass, 3);
    }
  });

  // methoxide written H3CO (as on the left of a metal) is Pt–OCH3, CH3OPt 225.9832, not a C donor
  it('reads H3CO on a metal as a methoxide, joined at its O', () => {
    expect(labelDonates('H3CO', 0)).toBe(false);
    const doc = new Doc();
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0, 78), l = doc.addAtom(-20, 0, 6, { label: 'H3CO' });
      doc.addBond(p.id, l.id, 1, 'solid');
    });
    expect(ptPartners(doc)).toEqual(['O']);
    expect(engine(doc).mass).toBeCloseTo(225.9832, 3);
  });

  // what gives a lone pair as written still does: ammonia, water, triethylamine written Et3N
  it('still reads NH3, H2O and Et3N on a metal as lone pairs given', () => {
    for (const label of ['NH3', 'H2O', 'Et3N', 'H2NCH2CH2NH2']) expect(labelDonates(label, 0)).toBe(true);
  });
});
