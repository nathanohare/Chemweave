// A bond drawn to a later character of a label (ChemDraw's BeginAttach or EndAttach) joins that
// atom: coordinators #1203 items 8 and 9. Chemistry: carbon is tetravalent and an amine N gives its
// lone pair to a metal as a σ-donor (Clayden, Organic Chemistry, 2nd ed., ch. 4; Miessler,
// Inorganic Chemistry, 5th ed., ch. 9). Drawings are made up here in code.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { labelAtomAt } from '../src/chem/labels';
import { groupGraph } from '../src/chem/group-smiles';
import { expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { writeMolFile } from '../src/io/chem-formats';

describe('labelAtomAt reads bracketed and repeated labels as written', () => {
  it('finds the N of (CH2)2NH2 for a dative bond and the last CH2 of (CH2)2CH2, and no one copy of a repeat', () => {
    expect(labelAtomAt('(CH2)2NH2', 1, 6, 0)).toBe(2);
    expect(labelAtomAt('(CH2)2CH2', 1, 6)).toBe(2);
    expect(labelAtomAt('C(O)CH2', 1, 4)).toBe(2);
    // (which CH2 of (CH2)3, or which O of a carboxylate's O2, can't be told)
    expect(labelAtomAt('CH3(CH2)3', 1, 4)).toBeNull();
    expect(labelAtomAt('CH(CH3)2', 1, 3)).toBeNull();
    expect(labelAtomAt('CH2CO2', 1, 4)).toBeNull();
    expect(labelAtomAt('CH2C6H5', 1, 3)).toBeNull();
  });

  it('gives no atom without room for the bond: the N of (CH2)2NH2 for a single bond', () => {
    expect(labelAtomAt('(CH2)2NH2', 1, 6, 1)).toBeNull();
  });

  it('stops at once on a label too big to read', () => {
    expect(labelAtomAt('C5000000H3', 1, 0)).toBeNull();
    expect(labelAtomAt('(CH2)99999999NH2', 1, 9)).toBeNull();
  });
});

function ptPartners(doc: Doc): string[] {
  const mb = writeMolFile(doc).text;
  expect(mb).toBeTruthy();
  const lines = mb.split('\n');
  const counts = lines.findIndex((x) => /V2000|V3000/.test(x));
  const v3 = /V3000/.test(lines[counts]);
  const syms: string[] = [];
  const pairs: [number, number][] = [];
  if (v3) {
    for (const x of lines) {
      const am = /^M {2}V30 (\d+) (\S+) /.exec(x);
      if (am && lines.indexOf(x) < lines.findIndex((y) => /BEGIN BOND/.test(y))) syms[+am[1] - 1] = am[2];
      const bm = /^M {2}V30 \d+ \d+ (\d+) (\d+)/.exec(x);
      if (bm && lines.indexOf(x) > lines.findIndex((y) => /BEGIN BOND/.test(y))) pairs.push([+bm[1] - 1, +bm[2] - 1]);
    }
  } else {
    const na = +lines[counts].slice(0, 3), nb = +lines[counts].slice(3, 6);
    for (let i = 0; i < na; i++) syms.push(lines[counts + 1 + i].slice(31, 34).trim());
    for (let i = 0; i < nb; i++) { const l = lines[counts + 1 + na + i]; pairs.push([+l.slice(0, 3) - 1, +l.slice(3, 6) - 1]); }
  }
  const ptAt = syms.indexOf('Pt');
  return pairs.filter(([p, q]) => p === ptAt || q === ptAt).map(([p, q]) => syms[p === ptAt ? q : p]);
}

describe('the molfile writer joins a dative bond at the N of a bracketed label', () => {
  // 2-chloroethylamine, Cl(CH2)2NH2, on Pt through its N (an amine is a σ-donor through N)
  it('bonds Pt to the N of (CH2)2NH2', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const cl = doc.addAtom(-14, 0, 17), l = doc.addAtom(14, 0, 6, { label: '(CH2)2NH2' }), pt = doc.addAtom(50, 0, 78);
      doc.addBond(cl.id, l.id);
      doc.addBond(l.id, pt.id, 1, 'dative', { beginAttach: 6 });
    });
    expect(ptPartners(doc)).toEqual(['N']);
  });

  // 2-chloroethylamine again, drawn with a plain line from Pt to the N: a line to a metal takes
  // none of the N's valence (the N keeps its lone pair to give), so it still joins the N
  it('bonds Pt to the N of (CH2)2NH2 drawn with a plain line, and of CH2NH2', () => {
    for (const [label, at] of [['(CH2)2NH2', 6], ['CH2NH2', 3]] as const) {
      const doc = new Doc();
      doc.edit('d', () => {
        const cl = doc.addAtom(-14, 0, 17), l = doc.addAtom(14, 0, 6, { label }), pt = doc.addAtom(50, 0, 78);
        doc.addBond(cl.id, l.id);
        doc.addBond(l.id, pt.id, 1, 'solid', { beginAttach: at });
      });
      expect(ptPartners(doc)).toEqual(['N']);
    }
  });
});

describe('a group that starts at a bracketed label refuses a join on a later atom of it', () => {
  // Cl(CH2)2NH2, 2-chloroethylamine, bonded to Pt through its N: written from the label's first
  // carbon, the donor bond would move to the carbon
  it('refuses the group rather than moving the dative bond to the carbon', () => {
    const doc = new Doc();
    const ids = new Set<number>();
    let lab = 0;
    doc.edit('d', () => {
      const cl = doc.addAtom(-14, 0, 17), l = doc.addAtom(14, 0, 6, { label: '(CH2)2NH2' }), pt = doc.addAtom(50, 0, 78);
      doc.addBond(cl.id, l.id);
      doc.addBond(l.id, pt.id, 1, 'dative', { beginAttach: 6 });
      ids.add(l.id); ids.add(cl.id);
      lab = l.id;
    });
    expect(groupGraph(doc, ids, lab)).toBeNull();
  });
});

describe('Expand Label on a label with one bond joins the atom its bond meets', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  // HO–CH3CH2 with the bond meeting the CH2 (character 3): ethanol, CH3CH2OH, so the O's carbon is
  // the CH2, bonded to the CH3; joined at the CH3 it would be a carbon with five bonds
  it('draws ethanol from HO–CH3CH2 joined at its CH2', () => {
    const doc = new Doc();
    let o = 0, lab = 0;
    doc.edit('d', () => {
      const oa = doc.addAtom(0, 0, 8), l = doc.addAtom(20, 0, 6, { label: 'CH3CH2' });
      doc.addBond(oa.id, l.id, 1, 'solid', { endAttach: 3 });
      o = oa.id; lab = l.id;
    });
    const smiles = oneBondSmiles(doc, doc.atoms.get(lab)!);
    expect(smiles).not.toBeNull();
    const mol = RDKit.get_mol(smiles);
    const molblock = mol.get_molblock();
    mol.delete();
    doc.edit('e', () => { expandWithMolblock(doc, lab, molblock); });
    const c = doc.neighbors(o).filter((n) => n.z === 6);
    expect(c).toHaveLength(1);
    expect(doc.neighbors(c[0].id).filter((n) => n.z === 6)).toHaveLength(1);
  });

  it('leaves a label with its own kept group, joined at a later atom, unexpanded', () => {
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const oa = doc.addAtom(0, 0, 8), l = doc.addAtom(20, 0, 6, { label: 'CH3CH2', group: '[CH3][CH2]' });
      doc.addBond(oa.id, l.id, 1, 'solid', { endAttach: 3 });
      lab = l.id;
    });
    expect(oneBondSmiles(doc, doc.atoms.get(lab)!)).toBeNull();
  });

  // ethylamine, CH3CH2NH2, here as an ethylamine ligand CH2CH2NH2 on Pt through its N: a line to a
  // metal takes none of the N's valence (an amine is a σ-donor), so Expand Label keeps the bond on
  // that N, as the writer does
  it('joins a plain line from Pt at the later N it meets', () => {
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const pt = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label: 'CH2CH2NH2' });
      doc.addBond(pt.id, l.id, 1, 'solid', { endAttach: 6 });
      lab = l.id;
    });
    const smiles = oneBondSmiles(doc, doc.atoms.get(lab)!);
    expect(smiles).not.toBeNull();
    // the first atom (the one the bond joins) is an N
    const mol = RDKit.get_mol(smiles);
    const mb: string = mol.get_molblock();
    mol.delete();
    const first = mb.split('\n')[4].slice(31, 34).trim();
    expect(first).toBe('N');
    expect(ptPartners(doc)).toEqual(['N']);
  });

  // formaldehyde, CH2O, on a metal through its O (a carbonyl O is a σ-donor): written CH2=O,
  // never as a methoxy group
  it('draws formaldehyde, not methoxy, for CH2O on a dative bond at its O', () => {
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const pt = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label: 'CH2O' });
      doc.addBond(pt.id, l.id, 1, 'dative', { endAttach: 3 });
      lab = l.id;
    });
    const smiles = oneBondSmiles(doc, doc.atoms.get(lab)!);
    expect(smiles).not.toBeNull();
    const mol = RDKit.get_mol(smiles);
    const donors = JSON.parse(mol.get_descriptors()).NumHBD;
    const canon: string = mol.get_smiles();
    mol.delete();
    expect(donors).toBe(0);
    expect(canon).toBe('C=O');
  });

  // a label with its own charge, joined by a dative bond at its later N, isn't drawn out from the
  // N: the writer keeps the charge on the label's first atom, so drawn from the N it would move
  it('leaves a charged label joined at a later atom unexpanded', () => {
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const pt = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label: 'CH2NH2', charge: 1 });
      doc.addBond(pt.id, l.id, 1, 'dative', { endAttach: 3 });
      lab = l.id;
    });
    expect(oneBondSmiles(doc, doc.atoms.get(lab)!)).toBeNull();
  });
});
