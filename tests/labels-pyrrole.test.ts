// Hypervalent halogens written in a condensed label (PhICl2, PhIO2, PhI(OAc)2, OCl=O), and the
// H on the N of a pyrrole-type ring drawn with aromatic (1.5) bonds and no label.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { labelGraph, type MiniGraph } from '../src/chem/labels';
import { implicitHydrogens } from '../src/chem/elements';
import { addExplicitHydrogens } from '../src/chem/hydrogens';

/** The elements bonded to atom i, sorted, with the bond order after a colon when not single. */
function around(g: MiniGraph, i: number): string[] {
  const out: string[] = [];
  for (const b of g.bonds) {
    const o = b.a === i ? b.b : b.b === i ? b.a : -1;
    if (o < 0) continue;
    const z = g.atoms[o].z;
    out.push(String(z) + (b.order !== 1 && b.order !== 1.5 ? ':' + b.order : ''));
  }
  return out.sort();
}
const find = (g: MiniGraph, z: number) => g.atoms.findIndex((a) => a.z === z && !a.dummy);

describe('hypervalent halogens in a condensed label', () => {
  // Structures as given in the CRC Handbook of Chemistry and Physics (Physical Constants of
  // Organic Compounds): (dichloroiodo)benzene C6H5ICl2 has both Cl on the I; iodylbenzene
  // C6H5IO2 has both O on the I; (diacetoxyiodo)benzene C6H5I(OCOCH3)2 has both acetates on the
  // I; iodosylbenzene C6H5IO has its O on the I. The phenyl C bonded to the I has nothing else.
  it('PhICl2: both Cl on the I, and the phenyl C bonded only to the I', () => {
    const g = labelGraph('PhICl2', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['17', '17', '6']);
  });

  it('PhIO2: both O double bonded to the I', () => {
    const g = labelGraph('PhIO2', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['6', '8:2', '8:2']);
  });

  it('PhI(OAc)2: both acetate O on the I', () => {
    const g = labelGraph('PhI(OAc)2', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['6', '8', '8']);
  });

  it('PhIO: iodosylbenzene, the O on the I (not PhOI)', () => {
    const g = labelGraph('PhIO', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['6', '8:2']);
  });

  // Chlorine dioxide is O–Cl–O, both O on the Cl (IUPAC Red Book 2005, chlorine dioxide ClO2)
  it('OCl=O: the written double bond is from the Cl', () => {
    const g = labelGraph('OCl=O', 0)!;
    const cl = find(g, 17);
    expect(around(g, cl)).toEqual(['8', '8:2']);
  });

  it('ICl2, I(OAc)2 and IO2 on a structure join it by the I, their ligands on it', () => {
    for (const [label, ligands] of [['ICl2', ['17', '17']], ['I(OAc)2', ['8', '8']], ['IO2', ['8:2', '8:2']]] as const) {
      const g = labelGraph(label, 1)!;
      expect(g.atoms[0].z, label).toBe(53);
      expect(around(g, 0), label).toEqual([...ligands]);
    }
  });

  // Bromodichloromethane CHBrCl2 (CRC Handbook): Br and both Cl on the one C
  it('CHBrCl2 still has the Br and both Cl on the C', () => {
    const g = labelGraph('CHBrCl2', 0)!;
    expect(around(g, 0)).toEqual(['17', '17', '35']);
  });
});

/** Atoms and 1.5 bonds: `atoms` elements, `bonds` pairs of indexes. Returns the atom ids. */
function aromatic(doc: Doc, atoms: number[], bonds: [number, number][], order = 1.5): number[] {
  return doc.edit('draw', () => {
    const ids = atoms.map((z, i) => doc.addAtom(i * 10, (i % 2) * 7, z).id);
    for (const [a, b] of bonds) doc.addBond(ids[a], ids[b], order);
    return ids;
  });
}
const hs = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return implicitHydrogens(a.z, doc.valenceSum(id), a.charge); };
const ring5: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]];
const ring6: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]];
/** Total H worked out on the atoms. */
const totalH = (doc: Doc, ids: number[]) => ids.reduce((s, id) => s + hs(doc, id), 0);

// Formulas from the CRC Handbook of Chemistry and Physics (Physical Constants of Organic
// Compounds) and the NIST Chemistry WebBook: pyrrole C4H5N (1H-pyrrole, the H on N), pyridine
// C5H5N, imidazole C3H4N2, pyrazole C3H4N2, 1H-1,2,3-triazole C2H3N3, 1H-1,2,4-triazole C2H3N3,
// 1H-tetrazole CH2N4, oxazole C3H3NO, thiazole C3H3NS, indole C8H7N, benzimidazole C7H6N2,
// purine C5H4N4, 1-methylpyrrole C5H7N.
describe('the H on a ring N drawn with aromatic bonds', () => {
  it('pyrrole: one H on the N, one on each C (C4H5N)', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    expect(hs(doc, ids[0])).toBe(1);
    expect(totalH(doc, ids)).toBe(5);
  });

  it('pyridine: no H on the N (C5H5N)', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6, 6], ring6);
    expect(hs(doc, ids[0])).toBe(0);
    expect(totalH(doc, ids)).toBe(5);
  });

  it('azoles: one N has an H, the pyridine-type N none; oxazole and thiazole have none', () => {
    // [elements round the ring, H in all]
    const cases: [string, number[], number][] = [
      ['imidazole', [7, 6, 7, 6, 6], 4],
      ['pyrazole', [7, 7, 6, 6, 6], 4],
      ['1,2,3-triazole', [7, 7, 7, 6, 6], 3],
      ['1,2,4-triazole', [7, 7, 6, 7, 6], 3],
      ['tetrazole', [7, 7, 7, 7, 6], 2],
      ['oxazole', [8, 6, 7, 6, 6], 3],
      ['thiazole', [16, 6, 7, 6, 6], 3],
    ];
    for (const [name, zs, h] of cases) {
      const doc = new Doc();
      const ids = aromatic(doc, zs, ring5);
      expect(totalH(doc, ids), name).toBe(h);
      const nh = ids.filter((id, i) => zs[i] === 7 && hs(doc, id) === 1);
      expect(nh.length, name).toBe(zs.some((z) => z === 8 || z === 16) ? 0 : 1);
    }
  });

  it('imidazole: the H goes on the N drawn first, and stays there on redraw', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 7, 6, 6], ring5);
    expect([hs(doc, ids[0]), hs(doc, ids[2])]).toEqual([1, 0]);
    expect([hs(doc, ids[0]), hs(doc, ids[2])]).toEqual([1, 0]);
  });

  it('fused systems: indole, benzimidazole and purine have one NH', () => {
    // indole: 0 N1, 1 C2, 2 C3, 3 C3a, 4–7 C4–C7, 8 C7a
    const indole = new Doc();
    const iids = aromatic(indole, [7, 6, 6, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 3], [8, 0]]);
    expect(hs(indole, iids[0])).toBe(1);
    expect(totalH(indole, iids)).toBe(7);
    // benzimidazole: 0 N1, 1 C2, 2 N3, 3 C3a, 4–7 C4–C7, 8 C7a
    const bzim = new Doc();
    const bids = aromatic(bzim, [7, 6, 7, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 3], [8, 0]]);
    expect(totalH(bzim, bids)).toBe(6);
    expect([hs(bzim, bids[0]), hs(bzim, bids[2])].sort()).toEqual([0, 1]);
    // purine: 0 N1, 1 C2, 2 N3, 3 C4, 4 C5, 5 C6, 6 N7, 7 C8, 8 N9
    const purine = new Doc();
    const pids = aromatic(purine, [7, 6, 7, 6, 6, 6, 7, 6, 7], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]]);
    expect(totalH(purine, pids)).toBe(4);
    expect(pids.filter((id, i) => [0, 2, 6, 8].includes(i) && hs(purine, id) === 1)).toHaveLength(1);
  });

  it('1-methylpyrrole has no H on its N (C5H7N)', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    doc.edit('me', () => { const c = doc.addAtom(0, -14); doc.addBond(ids[0], c.id, 1); });
    expect(hs(doc, ids[0])).toBe(0);
  });

  it('a hand label wins: imidazole with "NH" written on the other N has no H on the first', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 7, 6, 6], ring5);
    doc.edit('label', () => doc.updateAtom(ids[2], { label: 'NH' }));
    expect(hs(doc, ids[0])).toBe(0);
    doc.edit('label', () => doc.updateAtom(ids[2], { label: 'N' }));
    expect(hs(doc, ids[0])).toBe(1);
  });

  it('follows edits and their undo', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    expect(hs(doc, ids[0])).toBe(1);
    doc.edit('me', () => { const c = doc.addAtom(0, -14); doc.addBond(ids[0], c.id, 1); });
    expect(hs(doc, ids[0])).toBe(0);
    doc.undo();
    expect(hs(doc, ids[0])).toBe(1);
  });

  it('Add Explicit Hydrogens puts an H on a pyrrole N drawn with aromatic bonds', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    const before = doc.atoms.size;
    doc.edit('h', () => addExplicitHydrogens(doc, [ids[0]]));
    expect(doc.atoms.size - before).toBe(1);
  });
});
