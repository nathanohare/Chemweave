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
  return z === 2 ? 2 : g <= 2 ? g : g >= 13 ? g - 10 : null;
}

/** B, C, N, O and F: atoms that can't go past an octet. */
export const OCTET = new Set([5, 6, 7, 8, 9]);

export interface Electrons { v: number; h: number; bonds: number; nb: number; /** Those of its arrow bonds, given or taken: in its shell, but not its own to give. */ dative: number }

/**
 * The orders of the bonds an atom shares electrons in, and the electrons it has given to arrow bonds and taken from them. Null with a bond
 * that can't be counted: to a metal, or unless `apart`, a hydrogen, ionic or arrow bond.
 */
export function sharedOrders(doc: Doc, id: number, apart: boolean): { orders: number[]; given: number; taken: number } | null {
  const orders: number[] = [];
  let given = 0, taken = 0;
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (apart && (b.display === 'hydrogen' || b.display === 'ionic')) continue;
    if (apart && b.display === 'dative') { if (b.a1 === id) given += 2; else taken += 2; continue; }
    if (outsideValence(b) || isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1))) return null;
    orders.push(b.order);
  }
  return { orders, given, taken };
}

/**
 * What to add to an atom's bonds in a ring drawn with a circle so that its `left` electrons pair up. valenceOfBonds
 * already gives an atom that is no donor a double bond, so the other choice for it is one bond fewer.
 */
export const circledShift = (z: number, orders: readonly number[], left: number): number =>
  !orders.includes(1.5) || Math.abs(left) % 2 !== 1 ? 0 : LONE_PAIR_DONORS.has(z) ? 1 : -1;

/**
 * An atom's electrons as drawn: valence electrons, hydrogens, bonds and non-bonding electrons
 * (lone pairs and unpaired ones). Null where they can't be told simply: a label, a metal or an
 * atom bonded to one, a ring's middle, a point of attachment.
 * `apart`: a hydrogen or ionic bond takes none of them and an arrow bond's pair is its first atom's, given to the
 * bond; without it, an atom with such a bond gives null.
 */
export function electronsOf(doc: Doc, id: number, apart = false): Electrons | null {
  const a = doc.atoms.get(id);
  if (!a || a.label || a.multi || a.attach || isMetalAtom(a)) return null;
  const v = valenceElectrons(a.z);
  if (v === null) return null;
  const held = sharedOrders(doc, id, apart);
  if (!held) return null;
  const { orders, given, taken } = held;
  let bonds = valenceOfBonds(orders, a.z);
  const h = hasImplicitH(a.z) ? implicitHydrogens(a.z, doc.valenceSum(id), a.charge) : 0;
  bonds += circledShift(a.z, orders, v - a.charge - bonds - h - (a.radical === 'doublet' ? 1 : 0));
  return { v, h, bonds, nb: v - a.charge - bonds - h - given, dative: given + taken };
}
