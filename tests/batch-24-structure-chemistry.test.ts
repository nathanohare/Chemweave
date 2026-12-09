// Structure chemistry fixes from coordinators batch #798, part 2.
//
// Sources of the chemistry:
// - Bis(ethylenediamine) complexes, M(en)2, each ethylenediamine (H2NCH2CH2NH2) bonded to the metal
//   through both of its N atoms as a chelate: Housecroft and Sharpe, Inorganic Chemistry, 5th ed.,
//   ch. 7 (chelating ligands). Two en ligands are two separate molecules on the metal, not a chain.
// - Axial chirality of an alkylidenecyclohexane: only when the ring's two ways round from the
//   double bond to C4 are the same, as in (4-methylcyclohexylidene)chloromethane; with an O in one
//   side (an oxan-3-ylidene) the double bond is E or Z and C4 a
//   stereocentre instead. A single bond between two sp2 carbons is an axis only when its rotation is
//   hindered; a wedge on a tetrahedral neighbour (CH(OH)CH3 on a diene) is that atom's own
//   stereocentre. IUPAC 2013 recommendations, P-93.5.7 (axial chirality) and P-93.4.2.1.1 (E/Z);
//   Eliel and Wilen, Stereochemistry of Organic Compounds (1994), ch. 14.
// - Formulas: 4-methylanisole (4-MeC6H4OMe) is C8H10O and 4-methyldiphenyl ether
//   (4-MeC6H4OPh) is C13H12O (CRC Handbook of Chemistry and Physics, 97th ed., physical constants
//   of organic compounds), as are 4,N,N-trimethylaniline (C9H13N) and butyl 4-methylphenyl sulfide
//   (C11H16S).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import * as rgroup from '../src/chem/rgroup';
import { formulaFromJson } from '../src/chem/formula';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { repeatGroups, expandNumbered } from '../src/chem/polymer';
import { axialTags } from '../src/chem/axial';

type A = [string, number, number];
type B = [number, number, number, number?];
function mol(atoms: A[], bonds: B[]): string {
  const f = (v: number) => v.toFixed(4).padStart(10);
  const i3 = (v: number) => String(v).padStart(3);
  return ['t', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([e, x, y]) => `${f(x)}${f(y)}${f(0)} ${e.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o, st]) => `${i3(a)}${i3(b)}${i3(o)}${i3(st ?? 0)}`), 'M  END', ''].join('\n');
}

describe('repeat groups', () => {
  it('draws out a chelating ligand in brackets as copies each bonded to the metal, not as a chain', () => {
    const doc = new Doc();
    const { pd } = doc.edit('d', () => {
      const pd = doc.addAtom(290, 96, 46);
      const n1 = doc.addAtom(325, 86, 7), c1 = doc.addAtom(337, 86), c2 = doc.addAtom(337, 106), n2 = doc.addAtom(325, 106, 7);
      doc.addBond(n1.id, c1.id, 1);
      doc.addBond(c1.id, c2.id, 1);
      doc.addBond(c2.id, n2.id, 1);
      doc.addBond(pd.id, n1.id, 1);
      doc.addBond(pd.id, n2.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 76, x2: 343, y2: 116 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '2' });
      return { pd: pd.id };
    });
    const groups = repeatGroups(doc);
    expect(groups).toHaveLength(1);
    expect(groups[0].crossing).toHaveLength(2);
    const x = expandNumbered(doc, doc.atoms.keys(), groups)!;
    expect(x.ids).toHaveLength(9);
    // four N–Pd bonds, and no bond from one ligand's N to the other's
    expect(x.doc.adj.get(pd)!.length).toBe(4);
    const nn = [...x.doc.bonds.values()].filter((b) => x.doc.atoms.get(b.a1)!.z === 7 && x.doc.atoms.get(b.a2)!.z === 7);
    expect(nn).toEqual([]);
  });

  it('still draws out a bracketed (CH2)n closed through one carbon as a bigger ring, not as rings sharing it', () => {
    const doc = new Doc();
    const { c0 } = doc.edit('d', () => {
      const c0 = doc.addAtom(290, 96);
      const c1 = doc.addAtom(325, 86), c2 = doc.addAtom(325, 106);
      doc.addBond(c1.id, c2.id, 1);
      doc.addBond(c0.id, c1.id, 1);
      doc.addBond(c0.id, c2.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 76, x2: 343, y2: 116 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '3' });
      return { c0: c0.id };
    });
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    // cycloheptane: seven carbons, each bonded to two others
    expect(x.ids).toHaveLength(7);
    expect(x.doc.adj.get(c0)!.length).toBe(2);
    expect(x.ids.every((id) => x.doc.adj.get(id)!.length === 2)).toBe(true);
  });
});

describe('axial chirality', () => {
  // a cyclohexane ring (atoms 1-6, atom 1 at the double bond, 4 across from it), =CHCl on atom 1
  // and a wedged methyl on atom 4; `o3` puts an O at atom 3
  const ylidene = (o3: boolean) => mol(
    [['C', 1, 0], ['C', 0.5, 0.866], [o3 ? 'O' : 'C', -0.5, 0.866], ['C', -1, 0], ['C', -0.5, -0.866], ['C', 0.5, -0.866], ['C', 2, 0], ['Cl', 2.5, 0.866], ['C', -1.5, 0.866]],
    [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1], [6, 1, 1], [1, 7, 2], [7, 8, 1], [4, 9, 1, 1]]);

  it('labels an alkylidenecyclohexane only when the ring is the same both ways round', () => {
    expect(axialTags(ylidene(false)).bonds).toHaveLength(1);
    expect(axialTags(ylidene(true)).bonds).toEqual([]);
  });

  it('gives no Ra/Sa to a single bond between two sp2 carbons for a wedge on a tetrahedral neighbour', () => {
    // CH2=C(CH3)–C(=CH2)–CH(OH)CH3, the OH wedged from its CH
    const m = mol(
      [['C', 0, 0], ['C', 1, 0], ['C', -0.5, 0.866], ['C', -0.5, -0.866], ['C', 1.5, 0.866], ['C', 1.5, -0.866], ['O', 2.5, -0.866], ['C', 1, -1.732]],
      [[1, 2, 1], [1, 3, 2], [1, 4, 1], [2, 5, 2], [2, 6, 1], [6, 7, 1, 1], [6, 8, 1]]);
    expect(axialTags(m).bonds).toEqual([]);
  });
});

describe('R-Group Table', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const formulaOf = (molblock: string) => {
    const m = RDKit.get_mol(molblock);
    try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
  };
  /** Toluene with an OR or OAr label para to the methyl. */
  function core(label: string): { doc: Doc; ids: number[] } {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('core', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * 14, Math.sin((i * Math.PI) / 3) * 14));
      ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 1 : 2));
      const me = doc.addAtom(42, 0);
      const o = doc.addAtom(-28, 0, 8, { label });
      doc.addBond(ring[0].id, me.id);
      doc.addBond(ring[3].id, o.id);
      ids.push(...ring.map((a) => a.id), me.id, o.id);
    });
    return { doc, ids };
  }

  it('fills in a generic group written inside a label (the R of OR, the Ar of OAr)', () => {
    const or = core('OR');
    expect(rgroup.rGroupsOf(or.doc, or.ids, true).map((g) => g.label)).toEqual(['R']);
    expect(formulaOf(rgroup.substituted(or.doc, or.ids, { R: 'Me' }).molblock)).toBe('C8H10O');
    const oar = core('OAr');
    expect(rgroup.rGroupsOf(oar.doc, oar.ids, true).map((g) => g.label)).toEqual(['Ar']);
    expect(formulaOf(rgroup.substituted(oar.doc, oar.ids, { Ar: 'Ph' }).molblock)).toBe('C13H12O');
  });

  it('counts the R of NR2 twice, and keeps a typed group from reading as an element (S with nBu is not tin)', () => {
    const nr2 = core('NR2');
    expect(rgroup.rGroupsOf(nr2.doc, nr2.ids, true).map((g) => g.label)).toEqual(['R']);
    expect(formulaOf(rgroup.substituted(nr2.doc, nr2.ids, { R: 'Me' }).molblock)).toBe('C9H13N');
    const sr = core('SR');
    expect(formulaOf(rgroup.substituted(sr.doc, sr.ids, { R: 'nBu' }).molblock)).toBe('C11H16S');
  });

  it('leaves labels alone where only a one-letter generic is in a name (LDA), and Expand Generic Structure reads whole labels', () => {
    const lda = core('LDA');
    expect(rgroup.rGroupsOf(lda.doc, lda.ids, true)).toEqual([]);
    const or = core('OR');
    expect(rgroup.rGroupsOf(or.doc, or.ids)).toEqual([]);
  });
});
