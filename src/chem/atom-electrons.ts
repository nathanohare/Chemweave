// The electrons round an atom as it is drawn: what curved arrows (mechanism.ts, push-electrons.ts,
// arrow-ends.ts) have to work with. Formal charge = valence electrons − non-bonding electrons − bonds.

import type { Doc } from '../model';
import { isMetalAtom, outsideValence } from '../model';
import { groupNumber, hasImplicitH, implicitHydrogens, LONE_PAIR_DONORS, valenceOfBonds } from './elements';

/** Valence electrons of a main-group element (null for the rest). */
export function valenceElectrons(z: number): number | null {
  if (z === 1) return 1;
  const g = groupNumber(z);
  if (g === null) return null;
  return g <= 2 ? g : g >= 13 ? g - 10 : null;
}

/** B, C, N, O and F: atoms that can't go past an octet. */
export const OCTET = new Set([5, 6, 7, 8, 9]);

export interface Electrons { v: number; h: number; bonds: number; nb: number }

/**
 * An atom's electrons as drawn: valence electrons, hydrogens, bonds and non-bonding electrons
 * (lone pairs and unpaired ones). Null where they can't be told simply: a label, a metal or an
 * atom bonded to one, a ring's middle, a point of attachment.
 * `apart`: a hydrogen or ionic bond takes none of them and an arrow bond's pair is its first atom's, given to the
 * bond (for how many lone pairs are left to draw); without it, an atom with such a bond gives null.
 */
export function electronsOf(doc: Doc, id: number, apart = false): Electrons | null {
  const a = doc.atoms.get(id);
  if (!a || a.label || a.multi || a.attach || isMetalAtom(a)) return null;
  const v = valenceElectrons(a.z);
  if (v === null) return null;
  const orders: number[] = [];
  let given = 0;
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (apart && (b.display === 'hydrogen' || b.display === 'ionic')) continue;
    if (apart && b.display === 'dative') { if (b.a1 === id) given += 2; continue; }
    if (outsideValence(b) || isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1))) return null;
    orders.push(b.order);
  }
  let bonds = valenceOfBonds(orders, a.z);
  const h = hasImplicitH(a.z) ? implicitHydrogens(a.z, doc.valenceSum(id), a.charge) : 0;
  // Pair the remaining electrons, apart from a radical's one. The default already includes
  // a double bond for non-donors, so the alternative for those atoms is one fewer bond.
  const unpaired = a.radical === 'doublet' ? 1 : 0;
  if (orders.includes(1.5) && Math.abs(v - a.charge - bonds - h - unpaired) % 2 === 1) {
    bonds += LONE_PAIR_DONORS.has(a.z) ? 1 : -1;
  }
  return { v, h, bonds, nb: v - a.charge - bonds - h - given };
}
