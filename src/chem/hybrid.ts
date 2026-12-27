// A drawn resonance hybrid. Its atoms and bonds are those of the best resonance structure, orders, charges
// and unpaired electrons, so everything that reads the chemistry (formula, SMILES, files, commands) reads the
// compound it is of. Only how it is drawn differs: Bond.hybrid says which lines a bond is drawn with, and
// Atom.hybrid that the atom's charge and unpaired electron are shown for the whole ion, not on the atom.
// What draws bonds goes through `asDrawn`; nothing else needs to know.

import type { Atom, Bond, Doc } from '../model';

/**
 * Can a hybrid be put on the page? Not yet: the card shows it as a picture only, Draw leaves it out, and files
 * and the clipboard are read without its look. (The tests of hybrids on the page turn it on.)
 */
export const hybridsOnPage = { allowed: false };

/** A bond as its lines are drawn: as asHybrid has it, and without the line of a π bond that an orbital shows (Bond.sigma). */
export function asDrawn(b: Bond): Bond {
  b = asHybrid(b);
  if (!b.sigma || b.order <= 1) return b;
  // (a double bond's crossed lines and second line go with its π bond)
  return { ...b, sigma: undefined, order: b.order === 3 ? 2 : 1, dpos: b.order === 3 ? 'center' : 'auto', circle: undefined, plain: undefined, line2: undefined, fileOrder: undefined, ...(b.display === 'wavy' ? { display: 'solid' } : {}) };
}

/** A bond as a file for other programs has it: a hybrid's with the order it is drawn with (1.5 a dashed second line, 3 a dashed third line; a double bond that may be cis or trans is not crossed), any other as it is. */
export function asHybrid(b: Bond): Bond {
  return b.hybrid ? { ...b, order: b.hybrid, hybrid: undefined, circle: undefined, plain: undefined, line2: b.hybrid === 3 ? 'dash' : undefined, ...(b.display === 'wavy' ? { display: 'solid' } : {}) } : b;
}

/** An atom or bond stored in a file, not in a drawing yet, without a hybrid's look and what goes with it (as hybridsPlain leaves it): itself when it has none. */
export function withoutHybrid(o: Record<string, unknown>): Record<string, unknown> {
  if (o.hybrid === undefined) return o;
  const { hybrid: _, hideCharge: _h, ...rest } = o;
  return 'a1' in o ? { ...rest, dpos: 'auto' } : rest;
}

/** Take a hybrid's look off a drawing's atoms and bonds: the resonance structure it keeps, with its charges shown. */
export function hybridsPlain(d: Doc): void {
  for (const b of [...d.bonds.values()]) if (b.hybrid) d.updateBond(b.id, { hybrid: undefined, dpos: 'auto' });
  for (const a of [...d.atoms.values()]) if (a.hybrid) d.updateAtom(a.id, { hybrid: undefined, hideCharge: undefined });
}

/** The kept structure of a hybrid's bond as the text of a file's tag, with the order it is drawn with: one changed in another program is read as it is then. */
export const hybridBondTag = (b: Bond): string => JSON.stringify({ order: b.order, drawn: b.hybrid, ...(b.display === 'wavy' ? { either: true } : {}) });
export function readHybridBond(text: string | null | undefined, drawn: number): Pick<Bond, 'order' | 'hybrid'> & { either?: boolean } | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { order?: unknown; drawn?: unknown; either?: unknown } | null;
    return v && v.drawn === drawn && (drawn === 1.5 || drawn === 2 || drawn === 3) && (v.order === 1 || v.order === 2 || v.order === 3) ? { order: v.order, hybrid: drawn, ...(v.either === true ? { either: true } : {}) } : null;
  } catch { return null; }
}
/** The charge a hybrid's atom has in the file itself: none on a bare carbon, which ChemDraw would draw it beside. */
export const hybridFileCharge = (a: Atom): number => (a.z === 6 && a.label === null ? 0 : a.charge);
/** The same for an atom: its charge and unpaired electron, and the charge and element beside the tag (a label's element isn't always read back as it was). */
export const hybridAtomTag = (a: Atom): string => JSON.stringify({ charge: a.charge, ...(a.radical === 'doublet' ? { radical: a.radical } : {}), ...(a.hybrid === 'charge' ? { dot: true } : {}), file: hybridFileCharge(a), ...(a.label === null ? { z: a.z } : {}) });
export function readHybridAtom(text: string | null | undefined, z: number, fileCharge: number): Pick<Atom, 'charge' | 'radical' | 'hybrid' | 'hideCharge'> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { charge?: unknown; radical?: unknown; dot?: unknown; file?: unknown; z?: unknown } | null, q = v?.charge;
    if (typeof q !== 'number' || !Number.isInteger(q) || Math.abs(q) > 9 || v!.file !== fileCharge || (v!.z !== undefined && v!.z !== z)) return null;
    return { charge: q, hybrid: v!.dot === true ? 'charge' : true, ...(q ? { hideCharge: true } : {}), ...(v!.radical === 'doublet' ? { radical: 'doublet' } : {}) };
  } catch { return null; }
}
