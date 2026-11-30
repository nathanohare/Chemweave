// @vitest-environment jsdom
//
// Claimed fixes for aromatic rings, stereo labels, ring geometry and Canvas tools.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { circleRing, circleRings, kekulize, ringBonds } from '../src/chem/aromatic';

/** A ring of n atoms (elements as given) with bond orders as given, round (cx, cy). */
function ring(doc: Doc, zs: number[], orders: number[], cx = 0, cy = 0): number[] {
  const n = zs.length, r = 14.4 / (2 * Math.sin(Math.PI / n));
  const ids = zs.map((z, i) => doc.addAtom(cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n), z).id);
  ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % n], orders[i]));
  return ids;
}
const orders = (doc: Doc, ids: number[]) => ringBonds(doc, ids).map((b) => doc.bonds.get(b)!.order);
const bondSum = (doc: Doc, id: number) => [...doc.adj.get(id)!].reduce((s, b) => s + doc.bonds.get(b)!.order, 0);

describe('aromatic test and Kekulé structures respect valence', () => {
  it('does not give a neutral ring O a double bond when taking a circle off', () => {
    // A six-membered ring of O and five carbons, circled, with no charge on the O: the only way to
    // give each carbon a double bond makes the O trivalent and neutral, which O can't be (neutral O
    // is divalent: IUPAC Gold Book, "valence"; the aromatic ion is pyrylium, O⁺, Clayden, Organic
    // Chemistry, 2nd ed., ch. 29). No Kekulé structure is offered.
    const doc = new Doc();
    const ids = doc.edit('r', () => ring(doc, [8, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
    doc.edit('c', () => circleRing(doc, ids));
    expect(doc.edit('k', () => kekulize(doc, []))).toBe(-1);
    expect(bondSum(doc, ids[0])).toBeLessThanOrEqual(3);
  });

  it('still puts pyrylium (O⁺) and furan back with double bonds', () => {
    // pyrylium: O⁺ takes one double bond (trivalent oxonium); furan's O keeps two single bonds
    // (Clayden, Organic Chemistry, 2nd ed., ch. 29)
    const doc = new Doc();
    const pyr = doc.edit('r', () => ring(doc, [8, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
    doc.edit('q', () => doc.updateAtom(pyr[0], { charge: 1 }));
    const fur = doc.edit('f', () => ring(doc, [8, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5], 100, 0));
    doc.edit('c', () => { circleRing(doc, pyr); circleRing(doc, fur); });
    expect(doc.edit('k', () => kekulize(doc, []))).toBe(2);
    expect(orders(doc, pyr).filter((o) => o === 2)).toHaveLength(3);
    expect(bondSum(doc, fur[0])).toBe(2);
    expect(orders(doc, fur).filter((o) => o === 2)).toHaveLength(2);
  });

  it('does not circle a five-membered ring whose heteroatom has no lone pair to give', () => {
    // 1,1-dimethylpyrrolium (N⁺ with two methyls) and thiophene 1,1-dioxide are not aromatic: the
    // N⁺ or SO₂ has no lone pair for the ring's sextet (Joule and Mills, Heterocyclic Chemistry,
    // 5th ed., ch. 18 on thiophene S,S-dioxides as dienes; Clayden, 2nd ed., ch. 29 on pyrrole's
    // lone pair). Pyrrole and thiophene themselves are.
    const doc = new Doc();
    const nr2 = doc.edit('a', () => {
      const ids = ring(doc, [7, 6, 6, 6, 6], [1, 2, 1, 2, 1]);
      doc.updateAtom(ids[0], { charge: 1 });
      for (const dy of [-14, 14]) doc.addBond(ids[0], doc.addAtom(-20, dy).id, 1);
      return ids;
    });
    const so2 = doc.edit('b', () => {
      const ids = ring(doc, [16, 6, 6, 6, 6], [1, 2, 1, 2, 1], 100, 0);
      for (const dy of [-14, 14]) doc.addBond(ids[0], doc.addAtom(80, dy, 8).id, 2);
      return ids;
    });
    const pyrrole = doc.edit('c', () => ring(doc, [7, 6, 6, 6, 6], [1, 2, 1, 2, 1], 200, 0));
    const thiophene = doc.edit('d', () => ring(doc, [16, 6, 6, 6, 6], [1, 2, 1, 2, 1], 300, 0));
    expect(doc.edit('e', () => circleRings(doc, []))).toBe(2);
    expect(orders(doc, nr2)).toEqual([1, 2, 1, 2, 1]);
    expect(orders(doc, so2)).toEqual([1, 2, 1, 2, 1]);
    expect(orders(doc, pyrrole).every((o) => o === 1.5)).toBe(true);
    expect(orders(doc, thiophene).every((o) => o === 1.5)).toBe(true);
  });
});
