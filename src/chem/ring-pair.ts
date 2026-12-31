// Whether the N or P of a ring drawn with aromatic bonds shares an electron with its metal, as a pyrrolide's does, or gives a lone pair, as pyridine's.
import { isMetalAtom, outsideValence, type Doc } from '../model';
import { ionCharge } from './species';

/**
 * Whether a neutral ring N or P on a metal, drawn with two aromatic bonds, shares an electron with it, X, as pyrrolide's and
 * indolide's do, not gives pyridine's lone pair: its aromatic system has an odd number of atoms with room for a double
 * bond, so one goes without, and that is the first such N or P on a metal (an imidazolide between two is X on one, L on the other).
 */
export function givesRingPair(doc: Doc, id: number): boolean {
  const { room, first } = ringRoom(doc, id);
  return room % 2 === 1 && first === id;
}

/** The atoms of the aromatic system `id` is in, drawn with aromatic bonds, that have room for a double bond, and the first N or P among them on a metal, by where it is drawn. */
export function ringRoom(doc: Doc, id: number): { room: number; first?: number } {
  const queue = [id], seen = new Set(queue), at = (k: number) => doc.atoms.get(k)!;
  let room = 0, first: number | undefined;
  for (const k of queue) {
    const a = at(k), isDonor = a.z === 7 || a.z === 15;
    // (a charged ring says itself which atoms have a pair)
    if (a.charge || a.radical || (a.label && ionCharge(a, doc))) return { room: 0 };
    // (bonds and groups it has besides: N-methylimidazole's NMe and pyrrole's NH have no room, nor has a C=O, nor the N two rings share)
    let outside = isDonor && a.label && !/^[NP]$/.test(a.label.trim()) ? 1 : 0, onMetal = false, inRing = 0;
    for (const bid of doc.adj.get(k) ?? []) {
      const b = doc.bonds.get(bid)!, n = b.a1 === k ? b.a2 : b.a1;
      if (b.order === 1.5 && !outsideValence(b)) { inRing++; if (!seen.has(n)) { seen.add(n); queue.push(n); } continue; }
      if (outsideValence(b)) continue;
      if (isMetalAtom(at(n))) onMetal = true; else outside += b.order;
    }
    if (a.z === 6 ? outside >= 2 : !isDonor || outside || inRing > 2) continue;
    room++;
    if (isDonor && onMetal && (first === undefined || a.x < at(first).x || (a.x === at(first).x && (a.y < at(first).y || (a.y === at(first).y && k < first))))) first = k;
  }
  return { room, first };
}
