// A phosphine, sulfoxide or the like taken without the metal it is on: which way the metal stands is how its wedge is read.

import { isMetalAtom, type Atom, type Bond, type Doc } from '../model';
import { atomLabelGraph } from './labels';
import { sideBonds } from './molfile';
import { PYRAMIDAL } from './stereo';

/** Whether a bond is a lone pair's to an acceptor, for the atom `id` that has the pair: a dative one, or a plain one to a metal, which is the same drawn otherwise (not an ionic or a hydrogen bond, which takes no pair). */
export function holdsLonePair(doc: Doc, id: number, b: Bond): boolean {
  const isToMetal = isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1));
  return b.display === 'dative' ? b.a1 === id || isToMetal : b.order === 1 && b.display !== 'ionic' && b.display !== 'hydrogen' && isToMetal && !isMetalAtom(doc.atoms.get(id));
}

/**
 * What the lone pair of the atom `id` goes to, and the bond, where that is not among the atoms `has` says are taken: only for one
 * with three other groups (marksWithoutAcceptor in molfile.ts reads no other), so that nothing else is read otherwise for it.
 */
export function acceptorLeft(doc: Doc, id: number, has: (id: number) => boolean): { atom: Atom; bond: Bond } | null {
  const a = doc.atoms.get(id);
  // (a PMe read from a file can be on a drawn carbon)
  if (!a || !PYRAMIDAL.has((a.label ? atomLabelGraph(a, doc.degree(id))?.atoms[0]?.z : 0) || a.z)) return null;
  let held: { atom: Atom; bond: Bond } | null = null, groups = 0;
  for (const bid of doc.adj.get(id) ?? []) {
    const bond = doc.bonds.get(bid)!, to = bond.a1 === id ? bond.a2 : bond.a1;
    if (has(to)) { groups++; continue; }
    // (one on another atom of its label, the O of S(O), says nothing of the P's or S's own lone pair)
    if (held || !holdsLonePair(doc, id, bond) || (a.label && !sideBonds(doc, id).includes(bid))) return null;
    held = { atom: doc.atoms.get(to)!, bond };
  }
  return groups === 3 || (groups < 3 && a.label) ? held : null;
}
