// Review findings on the claimed-issue fixes (batch 3). Each expected structure is a textbook
// compound with its source named beside it, never the program's own answer.

import { describe, expect, it } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import { circleRing, kekulize, ringBonds } from '../src/chem/aromatic';

/** A ring of n atoms (elements as given) with bond orders as given, round (cx, cy). */
function ring(doc: Doc, zs: number[], orders: number[], cx = 0, cy = 0): number[] {
  const n = zs.length, r = 14.4 / (2 * Math.sin(Math.PI / n));
  const ids = zs.map((z, i) => doc.addAtom(cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n), z).id);
  ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % n], orders[i]));
  return ids;
}
const orders = (doc: Doc, ids: number[]) => ringBonds(doc, ids).map((b) => doc.bonds.get(b)!.order);

describe('Remove Aromatic Circles on a ring bonded to a metal or boron', () => {
  it('takes the circle off a pyridine whose N is bonded to a metal or gives a pair to boron', () => {
    // Pyridine as a ligand gives its N lone pair to the metal (or to BF3 in pyridine–BF3) and keeps
    // its alternating double bonds: Crabtree, The Organometallic Chemistry of the Transition Metals,
    // ch. 4 (pyridine as an L ligand); Clayden, Organic Chemistry, 2nd ed., ch. 29 (pyridine N lone
    // pair in the ring plane, not part of the sextet).
    const cases: [number, BondDisplay][] = [[46, 'solid'], [46, 'dative'], [29, 'solid'], [3, 'solid'], [30, 'solid'], [5, 'dative']];
    for (const [z, display] of cases) {
      const doc = new Doc();
      const ids = doc.edit('r', () => {
        const py = ring(doc, [7, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]);
        const m = doc.addAtom(-30, 0, z).id;
        doc.addBond(m, py[0], 1, display);
        return py;
      });
      doc.edit('c', () => circleRing(doc, ids));
      expect(doc.edit('k', () => kekulize(doc, [])), `z ${z} ${display}`).toBe(1);
      expect(orders(doc, ids).filter((o) => o === 2), `z ${z} ${display}`).toHaveLength(3);
    }
  });

  it('does not give a ring atom labelled O a third bond', () => {
    // A neutral O is divalent (IUPAC Gold Book, "valence"); the six-membered aromatic ring with an
    // O is pyrylium, O⁺ (Clayden, Organic Chemistry, 2nd ed., ch. 29). A label "O" on the ring
    // atom says the same as the element.
    const doc = new Doc();
    const ids = doc.edit('r', () => ring(doc, [8, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
    doc.edit('l', () => doc.updateAtom(ids[0], { label: 'O' }));
    doc.edit('c', () => circleRing(doc, ids));
    expect(doc.edit('k', () => kekulize(doc, []))).toBe(-1);
    // a furan with its O labelled still comes back with two double bonds
    const fur = new Doc();
    const f = fur.edit('r', () => ring(fur, [8, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5]));
    fur.edit('l', () => fur.updateAtom(f[0], { label: 'O' }));
    fur.edit('c', () => circleRing(fur, f));
    expect(fur.edit('k', () => kekulize(fur, []))).toBe(1);
    expect(orders(fur, f).filter((o) => o === 2)).toHaveLength(2);
  });
});
