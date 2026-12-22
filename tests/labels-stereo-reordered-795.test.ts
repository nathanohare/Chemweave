// @vitest-environment jsdom
//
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
import { addNicknames, isocyanideLabel, labelAtomAt, labelDonates, labelGraph, removeNickname, type MiniGraph } from '../src/chem/labels';
import { expandSmiles, expandWithMolblock, miniSmiles, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { groupStereoLoss, selectedGroup } from '../src/chem/group-smiles';
import { countElectrons } from '../src/chem/electrons';
import { labelTipBonds } from '../src/chem/label-tip';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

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
  const sym: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 15: 'P', 16: 'S', 17: 'Cl' };
  return (j.molecules[0].bonds as { atoms: number[] }[]).filter((b) => b.atoms.includes(pt)).map((b) => sym[z(b.atoms[0] === pt ? b.atoms[1] : b.atoms[0])] ?? '?').sort();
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
    // (exact mass from the IUPAC atomic masses at the top of this file)
    expect(engine(doc).mass).toBeCloseTo(225.9832, 3);
  });

  // what gives a lone pair as written still does: ammonia, water, triethylamine written Et3N
  it('still reads NH3, H2O and Et3N on a metal as lone pairs given', () => {
    for (const label of ['NH3', 'H2O', 'Et3N', 'H2NCH2CH2NH2']) expect(labelDonates(label, 0)).toBe(true);
  });
});

describe('review fixes: E/Z of a group inside a label', () => {
  // (Z)-styryl, (Z)-phenylazo and (Z)-2-(2-furyl)vinyl, and (E)-styryl: an aryl on a double bond's end
  // carries the bond's / or \ (OpenSMILES 3.9.4), so ClCH2 and the aryl are cis in the Z ones
  const nicks: Record<string, string> = { Xzs: '/C=C\\c1ccccc1', Xes: '/C=C/c1ccccc1', Xaz: '/N=N\\c1ccccc1', Xfu: '/C=C\\c1ccco1', Xd: 'C/C=C/C=C\\C', Xcd: '/C=C\\C=C/C', Xcc: '/C(/C=C/C)=C/C', Xri: 'C/C=C1/CCC/C1=C/C' };
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const n of Object.keys(nicks)) removeNickname(n); });

  for (const [label, wanted] of [['CH2Xzs', 'ClC/C=C\\c1ccccc1'], ['CH2Xes', 'ClC/C=C/c1ccccc1'], ['CH2Xaz', 'ClC/N=N\\c1ccccc1'], ['CH2Xfu', 'ClC/C=C\\c1ccco1']] as const) {
    it(`draws ${label} on Cl out as ${wanted}`, () => {
      const { doc, lab } = onCl(label);
      expand(doc, lab);
      expect(engine(doc).smiles).toBe(canon(wanted));
    });
  }

  // The label's atoms in any order, and written from any of them (as oneBondSmiles writes a label
  // joined at a later atom), give the same E and Z: each written SMILES compared, by the engine, with
  // the group written by hand. A fixed seed, so a failure can be run again.
  it('writes the same E/Z however the label\'s atoms are numbered and wherever its SMILES starts', () => {
    let seed = 795;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const shuffled = (g: MiniGraph, keepFirst: boolean): MiniGraph => {
      const perm = g.atoms.map((_, i) => i).slice(keepFirst ? 1 : 0);
      for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      const order = keepFirst ? [0, ...perm] : perm;
      const at = new Map(order.map((old, i) => [old, i]));
      return { atoms: order.map((i) => g.atoms[i]), bonds: g.bonds.map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) };
    };
    // (the CH2 the label joins by written as [CH2] when the SMILES starts elsewhere: no bond to the Cl)
    for (const [label, joined, alone] of [
      ['CH2Xd', 'ClCC/C=C/C=C\\C', '[CH2]C/C=C/C=C\\C'], ['CH2Xcd', 'ClC/C=C\\C=C/C', '[CH2]/C=C\\C=C/C'],
      ['CH2Xcc', 'ClC/C(/C=C/C)=C/C', '[CH2]/C(/C=C/C)=C/C'], ['CH2Xri', 'ClCC/C=C1/CCC/C1=C/C', '[CH2]C/C=C1/CCC/C1=C/C'],
      ['CH2Xzs', 'ClC/C=C\\c1ccccc1', '[CH2]/C=C\\c1ccccc1'],
    ] as const) {
      const g = labelGraph(label, 1)!;
      const bad: string[] = [];
      for (let t = 0; t < 200; t++) {
        const first = miniSmiles(shuffled(g, true));
        if (canon('Cl' + first) !== canon(joined)) bad.push(first);
        const any = miniSmiles(shuffled(g, false));
        if (canon(any) !== canon(alone)) bad.push(any);
      }
      expect([label, bad.slice(0, 3)]).toEqual([label, []]);
    }
  });
});

describe('review fixes: Contract Label and Define Abbreviation refuse a label whose group has stereo', () => {
  const nicks: Record<string, string> = { Xpa: '[C@@H](C)c1ccccc1', Xvb: '/C=C\\C' };
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const n of Object.keys(nicks)) removeNickname(n); });

  // Cl–C–(label): the drawn C and the label selected, the group the two commands would fold into
  // one label
  const group = (label: string) => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      const cl = doc.addAtom(0, 0, 17), c = doc.addAtom(20, 0, 6), l = doc.addAtom(40, 0, 6, { label });
      doc.addBond(cl.id, c.id, 1, 'solid');
      doc.addBond(c.id, l.id, 1, 'solid');
      ids = [c.id, l.id];
    });
    return { doc, ids };
  };
  it('refuses a group holding CH2Xpa, OXpa or Xvb, and still contracts CH2Ph', () => {
    // (#1375: these were refused, as the new group's SMILES dropped the label's R/S and E/Z; it has
    // them now, so nothing is lost: each the abbreviation's own SMILES after the ClCH2 it hangs from)
    for (const [label, whole] of [['CH2Xpa', 'ClCC[C@@H](C)c1ccccc1'], ['OXpa', 'ClCO[C@@H](C)c1ccccc1'], ['Xvb', 'ClC/C=C\\C']]) {
      const { doc, ids } = group(label);
      const got = selectedGroup(doc, ids);
      expect([label, 'smiles' in got && canon('Cl' + got.smiles), groupStereoLoss(doc, ids)]).toEqual([label, canon(whole), null]);
    }
    // (a contracted label whose own group has stereo, from a file: the same)
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      const cl = doc.addAtom(0, 0, 17), c = doc.addAtom(20, 0, 6), l = doc.addAtom(40, 0, 6, { label: 'Y', group: '[C@H](C)c1ccccc1' });
      doc.addBond(cl.id, c.id, 1, 'solid'); doc.addBond(c.id, l.id, 1, 'solid');
      ids = [c.id, l.id];
    });
    const own = selectedGroup(doc, ids);
    // (no source needed: the abbreviations' own SMILES, with the atoms drawn beside them written on by hand)
    expect(['smiles' in own && canon('Cl' + own.smiles), groupStereoLoss(doc, ids)]).toEqual([canon('ClC[C@H](C)c1ccccc1'), null]);
    const plain = group('CH2Ph');
    expect(groupStereoLoss(plain.doc, plain.ids)).toBeNull();
  });
});

describe('review fixes: labels on a metal written with the joining atom last', () => {
  /** A Pt with a label joined by one line per attach character (undefined: no character given). */
  const onPt = (label: string, attach: (number | undefined)[]) => {
    const doc = new Doc();
    let pt = 0, lab = 0;
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label });
      for (const at of attach) doc.addBond(p.id, l.id, 1, 'solid', at !== undefined ? { endAttach: at } : {});
      pt = p.id; lab = l.id;
    });
    return { doc, pt, lab };
  };

  // The rule: a single line to a heteroatom that is full with the label's own bonds and hydrogens
  // (the N of H2NCH2CH2, the Cl of ClCH2CH2, the S of MeSCH2) joins the label at the carbon it is read
  // from, so 2-aminoethyl, 2-chloroethyl and (methylthio)methyl are σ-alkyls: one X ligand, Pt(I),
  // 11 electrons by either count (Crabtree, The Organometallic Chemistry of the Transition Metals,
  // 6th ed., section 2.4, covalent and ionic counting). Exact masses from the IUPAC atomic masses
  // (C 12, H 1.007825, N 14.003074, O 15.994915, S 31.972071, Cl 34.968853, Pt 194.964792):
  // C2H6NPt 239.0148, CH3OPt 225.9832, CH3SPt 241.9603, C2H4ClPt 257.9649, C2H5SPt 255.9760.
  it('counts a single line to H2NCH2CH2, HOCH2, H3CO, H3CS, ClCH2CH2, MeSCH2 or H2N(CH2)2 as one X', () => {
    for (const [label, at, partner, mass] of [
      ['H2NCH2CH2', undefined, 'C', 239.0148], ['H2NCH2CH2', 2, 'C', 239.0148], ['H2N(CH2)2', undefined, 'C', 239.0148],
      ['HOCH2', undefined, 'C', 225.9832], ['H3CO', undefined, 'O', 225.9832], ['H3CS', undefined, 'S', 241.9603],
      ['ClCH2CH2', undefined, 'C', 257.9649], ['ClCH2CH2', 1, 'C', 257.9649], ['MeSCH2', 2, 'C', 255.9760],
    ] as const) {
      const { doc, pt, lab } = onPt(label, [at]);
      const c = countElectrons(doc, pt)[0];
      expect([label, at, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, at, 1, 11, 0, 1]);
      expect([label, ptPartners(doc)]).toEqual([label, [partner]]);
      expect(engine(doc).mass).toBeCloseTo(mass, 3);
      expect(labelTipBonds(doc, doc.atoms.get(lab)!)).toEqual([1]);
    }
  });

  // Chelates: the CH2's own bond (X) and the donor's lone pair (L), Pt(I), 13 electrons (Crabtree,
  // 6th ed., sections 2.4 and 4.2: amines, phosphines and thioethers are L donors). Masses as above
  // with P 30.973762: C2H6NPt 239.0148, C14H14PPt 408.0481, C13H12PPt 394.0325, C3H7SPt 269.9916;
  // with a hydrogen on the P or S they would be 409.0559 and 270.9995.
  it('counts and writes a chelating H2NCH2CH2, H2N(CH2)2, Ph2PCH2CH2, CH2PPh2 or MeSCH2CH2 as X and L', () => {
    for (const [label, cAt, dAt, donor, mass] of [
      ['H2NCH2CH2', 7, 2, 'N', 239.0148], ['H2N(CH2)2', 8, 2, 'N', 239.0148], ['Ph2PCH2CH2', 7, 3, 'P', 408.0481],
      ['CH2PPh2', 0, 3, 'P', 394.0325], ['MeSCH2CH2', 6, 2, 'S', 269.9916],
    ] as const) {
      // (attach 0 is read as no character given, the label's first atom: so for CH2PPh2 the C line has none)
      const { doc, pt, lab } = onPt(label, [cAt || undefined, dAt]);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 1, 13, 1, 1]);
      expect([label, ptPartners(doc)]).toEqual([label, ['C', donor].sort()]);
      expect(engine(doc).mass).toBeCloseTo(mass, 3);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [1, 0]]);
    }
  });

  // benzyloxy written PhCH2O, a line drawn at its C: read from its O, the CH2's hydrogens are not on
  // the atom that character shows, so the line stays on the O (C7H7OPt, 302.0145), never a
  // 1-phenylethanol skeleton
  it('keeps a line at the C of PhCH2O on its O', () => {
    expect(labelAtomAt('PhCH2O', 1, 2, 1)).toBeNull();
    const { doc } = onPt('PhCH2O', [2]);
    const m = RDKit.get_mol(writeMolFile(doc).text);
    const r = { smiles: m.get_smiles(), mass: JSON.parse(m.get_descriptors()).exactmw };
    m.delete();
    // (exact mass from the IUPAC atomic masses at the top of this file; benzyloxy: Clayden, Organic
    // Chemistry, 2nd ed.)
    expect(r.smiles).toBe(canon('[Pt]OCc1ccccc1'));
    expect(r.mass).toBeCloseTo(302.0145, 3);
  });

  // isocyanides, R–N≡C, however written, are L ligands by their terminal C (Crabtree, 6th ed.,
  // section 4.1); an isocyanomethyl or cyanomethyl group (CH2NC, NCCH2) and cyanide are X
  it('reads every isocyanide label as giving a lone pair', () => {
    for (const label of ['CH3NC', 'H3CNC', 'MeNC', 'C2H5NC', 'EtNC', 'Me3SiNC', 'PhNC', 'tBuNC', 'CyNC', 'CNMe', 'CNCH3', 'CNPh', 'CNtBu']) expect([label, labelDonates(label, 0)]).toEqual([label, true]);
    for (const label of ['CH2NC', 'NCCH2', 'CN', 'NC']) expect([label, labelDonates(label, 0)]).toEqual([label, false]);
  });
});

describe('review fixes: edge cases of the stereo kept in a label', () => {
  const nicks: Record<string, string> = { Xva: '/C=C/C', Xq: '[C@@H](C)c1ccccc1' };
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const n of Object.keys(nicks)) removeNickname(n); });

  // a label with no bond: the / on the bond it would join by has nothing to stand on and is taken off
  it('takes the mark on the joining bond off a label with no bond', () => {
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => { lab = doc.addAtom(0, 0, 6, { label: 'Xva' }).id; });
    const smi = expandSmiles(doc, lab, oneBondSmiles(doc, doc.atoms.get(lab)!)!);
    expect(smi.startsWith('/')).toBe(false);
    // (propene, PubChem CID 8252: the group with no E/Z)
    expect(canon(smi)).toBe(canon('C=CC'));
  });

  // a contracted label from a file whose group has stereo: the note says what is kept (Expand Label
  // draws it) and what isn't (saved files while it stays a label), and Expand Label draws it
  it('notes a file\'s abbreviation with stereo as drawn out by Expand Label', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const cl = doc.addAtom(0, 0, 17), l = doc.addAtom(20, 0, 6, { label: 'Xq', group: '[C@@H](C)c1ccccc1' });
      doc.addBond(cl.id, l.id, 1, 'solid');
    });
    const back = readCdxml(writeCdxml(doc));
    const note = (back.stats.notes ?? []).find((n) => n.includes('Xq'));
    expect(note).toMatch(/Expand Label draws it out with its R\/S and E\/Z/);
    // (CDXML keeps the group's marks in its group tag; the other formats leave them out)
    expect(note).toMatch(/CDXML files keep it/);
    const lab = [...back.doc.atoms.values()].find((a) => a.label === 'Xq')!.id;
    expand(back.doc, lab);
    // (no source needed: the file's group SMILES, Xq, with the Cl it hangs from written before it)
    expect(engine(back.doc).smiles).toBe(canon('Cl[C@@H](C)c1ccccc1'));
  });
});

describe('second review fixes: isocyanides, labels read backwards, a donor line on a metal', () => {
  /** A Pt with a label joined by one line (attach: the character it meets, or none). */
  const onPt = (label: string, attach?: number) => {
    const doc = new Doc();
    let pt = 0, lab = 0;
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label });
      doc.addBond(p.id, l.id, 1, 'solid', attach !== undefined ? { endAttach: attach } : {});
      pt = p.id; lab = l.id;
    });
    return { doc, pt, lab };
  };
  /** The saved file and the engine's molfile, each as canonical SMILES with its average mass. */
  const read = (molblock: string): { smiles: string; amw: number } => {
    const m = RDKit.get_mol(molblock);
    expect(m).toBeTruthy();
    const r = { smiles: m.get_smiles(), amw: JSON.parse(m.get_descriptors()).amw };
    m.delete();
    return r;
  };

  // An isocyanide R–N≡C is an L ligand by its terminal C, R–N⁺≡C⁻→M (Crabtree, The Organometallic
  // Chemistry of the Transition Metals, 6th ed., section 4.1): on one Pt, Pt(0), 12 electrons. The
  // saved file, the engine's molfile, the count and the label tip all read it so, as the Ligand
  // Library's tBuNC. Masses from the IUPAC standard atomic weights (CIAAW 2021, Pure Appl. Chem. 2022,
  // 94, 573: H 1.008, C 12.011, N 14.007, Si 28.085, Pt 195.084): C2H3NPt 236.137, C3H5NPt 250.164,
  // C7H5NPt 298.208, C4H9NSiPt 294.292, C8H7NPt 312.235 (read as a C–N–C chain, MeNC would be
  // C2H6NPt, 239.161).
  it('writes an isocyanide label on a metal as R–N⁺≡C⁻→M, as it counts it', () => {
    for (const [label, r, amw] of [
      ['MeNC', 'C', 236.137], ['H3CNC', 'C', 236.137], ['CNMe', 'C', 236.137], ['CH3NC', 'C', 236.137],
      ['EtNC', 'CC', 250.164], ['C2H5NC', 'CC', 250.164], ['PhNC', 'c1ccccc1', 298.208], ['CNPh', 'c1ccccc1', 298.208],
      ['Me3SiNC', '[Si](C)(C)C', 294.292], ['p-TolNC', 'c1ccc(C)cc1', 312.235], ['BnNC', 'Cc1ccccc1', 312.235],
    ] as const) {
      const { doc, pt, lab } = onPt(label);
      const want = canon(`[Pt]<-[C-]#[N+]${r}`);
      const file = read(writeMolFile(doc).text), eng = read(toMolfile(doc, [...doc.atoms.keys()]).molblock);
      expect([label, file.smiles, eng.smiles]).toEqual([label, want, want]);
      expect(file.amw).toBeCloseTo(amw, 1);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 0, 12, 1, 0]);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [0]]);
    }
  });

  // N with two or three groups and a C (Me2NC, Et3NC: a dimethylaminomethyl group read backwards and
  // the like) is no isocyanide, nor is NC–N≡C written CNCN; only one alkyl, aryl or silyl R on the N
  it('does not read Me2NC, Et3NC or CNCN as isocyanides', () => {
    for (const label of ['Me2NC', 'Et2NC', 'Ph2NC', 'Me3NC', 'Et3NC', 'Cp2NC', 'CNCN', 'CNMe2']) expect([label, isocyanideLabel(label)]).toEqual([label, false]);
    for (const label of ['p-TolNC', 'BnNC', 'iPrNC', 'TolNC']) expect([label, isocyanideLabel(label)]).toEqual([label, true]);
    // (Me2NC on Pt: a σ-alkyl, Me2N–CH2–Pt, one X; Pt(I), 11 electrons, Crabtree 6th ed., section 2.4)
    const { doc, pt } = onPt('Me2NC');
    const c = countElectrons(doc, pt)[0];
    expect([c.oxidation, c.electrons, c.l, c.x]).toEqual([1, 11, 0, 1]);
  });

  // A label read backwards keeps each CH2's hydrogens on its own C, written after it: PhCH2O is
  // benzyloxy, Ph–CH2–O–, an X ligand, not an O with two hydrogens that gives a lone pair;
  // HOCH2CH2O is 2-hydroxyethoxy, not an aldehyde (Pt(I), 11 electrons, Crabtree 6th ed., section
  // 2.4). Masses as above with O 15.999: C7H7OPt 302.216, C2H5O2Pt 256.144 (the aldehyde, C2H3O2Pt,
  // 254.128).
  it('reads PhCH2O, HOCH2CH2O and H2NCH2Ph with each CH2\'s hydrogens on that C', () => {
    // (masses from the IUPAC standard atomic weights, as above)
    for (const [label, want, amw] of [['PhCH2O', '[Pt]OCc1ccccc1', 302.216], ['HOCH2CH2O', '[Pt]OCCO', 256.144]] as const) {
      const { doc, pt } = onPt(label);
      const file = read(writeMolFile(doc).text), eng = read(toMolfile(doc, [...doc.atoms.keys()]).molblock);
      expect([label, file.smiles, eng.smiles]).toEqual([label, canon(want), canon(want)]);
      expect(file.amw).toBeCloseTo(amw, 1);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 1, 11, 0, 1]);
      expect(labelDonates(label)).toBe(false);
    }
    // H2NCH2Ph read from its Ph: the CH2 (atom 6) has its two hydrogens, so a character of it is that
    // C, and it has no room for a line of its own (only a dative one); the N, atom 7, is the NH2
    const g = labelGraph('H2NCH2Ph', 1)!;
    expect([g.atoms[6].z, g.atoms[6].hCount, g.atoms[7].z, g.atoms[7].hCount]).toEqual([6, 2, 7, 2]);
    expect(labelAtomAt('H2NCH2Ph', 1, 3, 0)).toBe(6);
    expect(labelAtomAt('H2NCH2Ph', 1, 5, 0)).toBe(6);
    expect(labelAtomAt('H2NCH2Ph', 1, 3, 1)).toBeNull();
    // HOCH2CH2O read from its last O: the HO is atom 3, its CH2s atoms 2 and 1
    expect([0, 1, 2, 5].map((at) => labelAtomAt('HOCH2CH2O', 1, at, 0))).toEqual([3, 3, 2, 1]);
  });

  // A single line from a metal to the O of CH2OH or the N of CH2NH2 is that atom's lone pair (Miessler,
  // Inorganic Chemistry, 5th ed., ch. 9): the label tip, the saved file and the count all say L,
  // Pt(0), 12 electrons. Masses as above: CH4OPt 227.126, CH5NPt 226.142.
  it('counts a line to the O of CH2OH or the N of CH2NH2 as the L the tip and the file show', () => {
    for (const [label, want, amw] of [['CH2OH', 'C[OH]->[Pt]', 227.126], ['CH2NH2', 'C[NH2]->[Pt]', 226.142]] as const) {
      const { doc, pt, lab } = onPt(label, 3);
      const file = read(writeMolFile(doc).text);
      expect([label, file.smiles]).toEqual([label, canon(want)]);
      expect(file.amw).toBeCloseTo(amw, 1);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [0]]);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 0, 12, 1, 0]);
    }
  });
});

describe('third review fixes: copies of a group, a ring-closure mark, a line to a later O', () => {
  // (E)-prop-1-enyl, (1E,3E,5E)- and (1E,3Z,5E)-hepta-1,3,5-trienyl, and an (E)-cyclodec-1-enyl
  // written with its mark on the ring-closure bond, read by the OpenSMILES rules (OpenSMILES
  // specification 3.9.4)
  const nicks: Record<string, string> = { Xva: '/C=C/C', Xtr: '/C=C/C=C/C=C/C', Xtz: '/C=C/C=C\\C=C/C', Xrc: 'C1=C/CCCCCCCC/1' };
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const n of Object.keys(nicks)) removeNickname(n); });

  // Each label written from 200 random atom orders (its first atom kept first, as the label joins by
  // it) and compared, by the engine, with the molecule written by hand: two copies of one group
  // (XvaXva, Xva2) keep each copy's E; the CH=CH between two of them, with no E/Z of its own, gets
  // none; a triene keeps all three E whichever double bond is met first; a mark on a ring-closure
  // bond is read. A fixed seed, so a failure can be run again.
  it('writes the E/Z of each copy of a group, of a triene and of a ring-closure mark', () => {
    let seed = 1221;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const shuffled = (g: MiniGraph): MiniGraph => {
      const perm = g.atoms.map((_, i) => i).slice(1);
      for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      const order = [0, ...perm];
      const at = new Map(order.map((old, i) => [old, i]));
      return { atoms: order.map((i) => g.atoms[i]), bonds: g.bonds.map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) };
    };
    for (const [label, joined] of [
      ['XvaXva', 'Cl/C(=C/C)/C=C/C'], ['Xva2', 'Cl/C(=C/C)/C=C/C'], ['XvaCH=CHXva', 'Cl/C(=C/C)C=C/C=C/C'],
      ['CH2Xtr', 'ClC/C=C/C=C/C=C/C'], ['CH2Xtz', 'ClC/C=C/C=C\\C=C/C'], ['CH2Xrc', 'ClCC1=C/CCCCCCCC/1'],
    ] as const) {
      const g = labelGraph(label, 1)!;
      const bad: string[] = [];
      for (let t = 0; t < 200; t++) {
        const s = miniSmiles(shuffled(g));
        if (canon('Cl' + s) !== canon(joined)) bad.push(s);
      }
      expect([label, bad.slice(0, 3)]).toEqual([label, []]);
    }
  });

  it('draws CH2Xrc out with its E, and Contract Label refuses a group holding it', () => {
    const { doc, lab } = onCl('CH2Xrc');
    expand(doc, lab);
    // (no source needed: the abbreviation's own SMILES, Xrc, with the ClCH2 it hangs from written before it)
    expect(engine(doc).smiles).toBe(canon('ClCC1=C/CCCCCCCC/1'));
    const d2 = new Doc();
    let ids: number[] = [];
    d2.edit('d', () => {
      const cl = d2.addAtom(0, 0, 17), c = d2.addAtom(20, 0, 6), l = d2.addAtom(40, 0, 6, { label: 'Xrc' });
      d2.addBond(cl.id, c.id, 1, 'solid'); d2.addBond(c.id, l.id, 1, 'solid');
      ids = [c.id, l.id];
    });
    // (#1375: refused before, now kept in the new group's SMILES)
    const got = selectedGroup(d2, ids);
    // (no source needed: the abbreviations' own SMILES, with the atoms drawn beside them written on by hand)
    expect(['smiles' in got && canon('Cl' + got.smiles), groupStereoLoss(d2, ids)]).toEqual([canon('ClCC1=C/CCCCCCCC/1'), null]);
  });

  /** A Pt with a label joined by one line at a character, the label's first atom on a Cl. */
  const onClPt = (label: string, at: number) => {
    const doc = new Doc();
    let pt = 0, lab = 0;
    doc.edit('d', () => {
      const cl = doc.addAtom(0, 0, 17), l = doc.addAtom(20, 0, 6, { label }), p = doc.addAtom(40, 0, 78);
      doc.addBond(cl.id, l.id, 1, 'solid');
      doc.addBond(p.id, l.id, 1, 'solid', { endAttach: at });
      pt = p.id; lab = l.id;
    });
    return { doc, pt, lab };
  };
  const read = (molblock: string): { smiles: string; amw: number } => {
    const m = RDKit.get_mol(molblock);
    expect(m).toBeTruthy();
    const r = { smiles: m.get_smiles(), amw: JSON.parse(m.get_descriptors()).amw };
    m.delete();
    return r;
  };

  // Cl–CH2CH(Me)O with a Pt line drawn at its O: 1-chloropropan-2-olate on Pt, the O's own bond, an
  // X ligand (Pt(I), 11 electrons, Crabtree, The Organometallic Chemistry of the Transition Metals,
  // 6th ed., section 2.4), never an alcohol's O giving its lone pair. Mass from the IUPAC standard
  // atomic weights (CIAAW 2021, Pure Appl. Chem. 2022, 94, 573: H 1.008, C 12.011, O 15.999,
  // Cl 35.45, Pt 195.084): C3H6ClOPt 288.614 (with an H on the O, 289.622).
  it('joins a Pt line at the O of CH2CH(Me)O as the O\'s own bond, in the file, the count and the tip', () => {
    const { doc, pt, lab } = onClPt('CH2CH(Me)O', 9);
    const file = read(writeMolFile(doc).text);
    expect(file.smiles).toBe(canon('ClCC(C)O[Pt]'));
    expect(file.amw).toBeCloseTo(288.614, 1);
    const c = countElectrons(doc, pt).find((x) => x.metal === pt)!;
    expect([c.oxidation, c.electrons, c.l, c.x]).toEqual([1, 11, 0, 1]);
    expect(labelTipBonds(doc, doc.atoms.get(lab)!)).toEqual([1, 1]);
  });

  // 2-methoxyethoxide, MeO(CH2)2O, on one line to Pt: its terminal O shares an electron, X, Pt(I),
  // 11 electrons (Crabtree, 6th ed., section 2.4), not the ether O's lone pair
  it('counts MeO(CH2)2O on a metal as one X', () => {
    expect(labelDonates('MeO(CH2)2O')).toBe(false);
    const doc = new Doc();
    let pt = 0;
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label: 'MeO(CH2)2O' });
      doc.addBond(p.id, l.id, 1, 'solid');
      pt = p.id;
    });
    const c = countElectrons(doc, pt)[0];
    expect([c.oxidation, c.electrons, c.l, c.x]).toEqual([1, 11, 0, 1]);
    // (no source needed: the label's atoms as written, MeO–CH2–CH2–O, on the Pt)
    expect(read(writeMolFile(doc).text).smiles).toBe(canon('COCCO[Pt]'));
  });
});
