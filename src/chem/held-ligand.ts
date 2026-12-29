// A phosphine, sulfoxide or the like taken without the metal it is on: which way the metal stands is how its wedge is read.

import type { Vec } from '../geom';
import { Doc, isMetalAtom, type Bond } from '../model';
import { atomLabelGraph } from './labels';
import { sideBonds } from './molfile';
import { contactBond, PYRAMIDAL } from './stereo';

/**
 * Which way from a phosphorus or sulfur the metal its lone pair goes to is drawn, for each one taken without it (its atom id): all that is
 * kept of the metal, which is then no part of the drawing the ligand is written from.
 */
export type Held = ReadonlyMap<number, Vec>;

/** Whether a bond is a lone pair's to an acceptor, for the atom `id` that has the pair: a dative one, or a plain one to a metal, which is the same drawn otherwise (not an ionic or a hydrogen bond, which takes no pair). */
export function holdsLonePair(doc: Doc, id: number, b: Bond): boolean {
  const isToMetal = isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1));
  return b.display === 'dative' ? b.a1 === id || isToMetal : b.order === 1 && !contactBond(b) && isToMetal && !isMetalAtom(doc.atoms.get(id));
}

/** Whether an atom is a phosphorus, a sulfur or another that keeps a lone pair's place, or a label with one. */
function isPyramidal(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id)!;
  // (a PMe read from a file can be on a drawn carbon)
  return PYRAMIDAL.has(a.z) || !!a.label && !!atomLabelGraph(a, doc.degree(id))?.atoms.some((g) => PYRAMIDAL.has(g.z));
}

/** The atoms that `ids` are taken without, each on the lone pair of a phosphorus or a sulfur of theirs or a contact beside it, and where those they are read by stand. Null for none. */
function acceptorsOf(doc: Doc, ids: ReadonlySet<number>, leftOut?: ReadonlySet<number>): { outside: Set<number>; held: Map<number, Vec> } | null {
  const outside = new Set<number>(), held = new Map<number, Vec>();
  for (const id of ids) {
    const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !leftOut?.has(b.id)), far = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);
    const away = bonds.filter((b) => !ids.has(far(b)) && (contactBond(b) || holdsLonePair(doc, id, b)));
    if (!away.length || !isPyramidal(doc, id)) continue;
    for (const b of away) outside.add(far(b));
    const pairs = bonds.filter((b) => holdsLonePair(doc, id, b)), others = bonds.filter((b) => !contactBond(b) && b !== pairs[0]);
    // (one metal, and three other groups that are taken: no other is read by it (marksWithoutAcceptor in molfile.ts). A label has one of them itself: with two in it, nothing drawn says which is where)
    const a = doc.atoms.get(id)!, to = pairs.length === 1 && !ids.has(far(pairs[0])) ? doc.atoms.get(far(pairs[0]))! : null;
    if (!to || others.some((b) => !ids.has(far(b))) || (others.length !== 3 && !(a.label && others.length === 2))) continue;
    // (a metal on another atom of the label, the O of S(O), says nothing of the P's or S's own lone pair)
    if (a.label && (!PYRAMIDAL.has(atomLabelGraph(a, others.length)?.atoms[0]?.z ?? 0) || !sideBonds(doc, id).includes(pairs[0].id))) continue;
    held.set(id, { x: to.x - a.x, y: to.y - a.y });
  }
  return outside.size ? { outside, held } : null;
}

/** Where the metals of the atoms `ids` of a drawing stand, for a copy of those atoms alone. `leftOut`: bonds taken out of the selection, which count as not there. */
export function heldFrom(doc: Doc, ids: ReadonlySet<number>, leftOut?: ReadonlySet<number>): Held | undefined {
  const held = acceptorsOf(doc, ids, leftOut)?.held;
  return held?.size ? held : undefined;
}

/**
 * The drawing without the metals that the atoms `ids` are taken without, and where they stood; null where there are none. A ligand is written from this,
 * as a copy of it is, so that a label is read (S(NH) from its S or its N) and a repeat group drawn out as in the ligand alone.
 */
export function withoutAcceptors(doc: Doc, ids: ReadonlySet<number>): { doc: Doc; held: Held } | null {
  const found = acceptorsOf(doc, ids);
  if (!found) return null;
  const out = new Doc();
  out.loadFrom(doc);
  out.bulk(() => { for (const id of found.outside) out.removeAtom(id); });
  return { doc: out, held: found.held };
}
