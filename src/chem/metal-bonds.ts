// A metal atom's element, bonds and the lone pairs an aluminum or the like is still to be given, by its label and its drawn bonds.
import { GROUP_13, isMetal, leadingMetal } from './elements';
import { NICKNAMES, atomLabelGraph } from './labels';
import { notCovalent } from './stereo';
import type { Atom, Doc } from '../model';

/**
 * An atom's element, a labelled metal's by the metal its label starts with (LnTi, AlMe2) or, for a
 * label written with the metal last (Me2Al), by the metal it is bonded by, as isMetalAtom reads it.
 */
export const metalZ = (a: { z: number; label?: string | null; group?: string }): number => {
  if (!a.label) return a.z;
  const bondedBy = () => { const head = atomLabelGraph(a, 1)?.atoms[0]; return head && !head.dummy && isMetal(head.z) ? head.z : null; };
  // (a contracted group's or an abbreviation's by the atom it is bonded by first, whatever its name)
  const named = !!a.group || !!NICKNAMES[a.label];
  return (named ? bondedBy() : null) ?? leadingMetal(a.label) ?? (named ? null : bondedBy()) ?? a.z;
};

/**
 * The bonds a metal has: those drawn to it, and those in its label (the two methyls of AlMe2, the
 * hydrogens of AlH2). A contact or a partial bond (notCovalent) is no bond of its own, so drawing
 * one on an aluminum does not make an ate complex of it.
 */
export function bondsAt(doc: Doc, m: Atom): number {
  const drawn = (doc.adj.get(m.id) ?? []).filter((bid) => { const b = doc.bonds.get(bid); return !!b && !notCovalent(b); }).length;
  return drawn + labelBondsAt(m);
}

/** The bonds a metal's label holds at its first atom: the two methyls of AlMe2, the hydrogens of AlH2. */
export function labelBondsAt(m: Atom): number {
  const g = atomLabelGraph(m, 1);
  return g ? g.bonds.filter((x) => x.a === 0 || x.b === 0).length + (g.atoms[0]?.hCount ?? 0) : 0;
}

/**
 * How many lone pairs an aluminum, gallium, indium or thallium with four bonds or more still has to be given, one for
 * each bond past its three that neither its drawn charge (AlMe2−) nor a pair in `took` stands for. Null for any other
 * atom and for one with fewer bonds.
 */
export function pairsWanted(doc: Doc, m: Atom, took?: ReadonlyMap<number, number>): number | null {
  if (!GROUP_13.has(metalZ(m))) return null;
  const bonds = bondsAt(doc, m);
  return bonds < 4 ? null : Math.max(0, bonds - 3 + Math.min(0, m.charge) - (took?.get(m.id) ?? 0));
}
