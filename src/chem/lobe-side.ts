// Which side of its structure a part of an orbital is on. A file of its own that loads nothing
// else, so that the drawing order (editor/stacking.ts) and the orbitals (chem/pi-orbitals.ts) ask
// the question in one place and can never answer it differently.

import type { Doc, OrbitalTag } from '../model';

/** A structure's place in the stack: the highest of its atoms', or none where none of them has one. */
export const topStack = (atoms: Iterable<number>, doc: Doc): number | undefined => {
  let top: number | undefined;
  for (const id of atoms) { const v = doc.atoms.get(id)?.stack; if (v !== undefined && (top === undefined || v > top)) top = v; }
  return top;
};

/**
 * Whether a part drawn on a structure is in front of it: by the places in the stack where the part
 * and the structure both have one (`stack` and `top`), and otherwise by what the part is, a lobe
 * toward the reader being in front and anything that is not a part of an orbital as well.
 */
export const inFrontOf = (stack: number | undefined, top: number | undefined, orb: OrbitalTag | undefined): boolean =>
  (stack === undefined || top === undefined ? !orb || !!orb.front : stack > top);
