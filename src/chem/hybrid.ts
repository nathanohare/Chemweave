// A drawn resonance hybrid. Its atoms and bonds are those of the best resonance structure, orders, charges
// and unpaired electrons, so everything that reads the chemistry (formula, SMILES, files, commands) reads the
// compound it is of. Only how it is drawn differs: Bond.hybrid says which lines a bond is drawn with, and
// Atom.hybrid that the atom's charge and unpaired electron are shown for the whole ion, not on the atom.
// What draws bonds goes through `asDrawn`; nothing else needs to know.

import type { Atom, Bond, Doc } from '../model';

/** A bond as its lines are drawn: a hybrid's with the order it is drawn with (1.5 a dashed second line, 3 a dashed third line), any other as it is. */
export function asDrawn(b: Bond): Bond {
  return b.hybrid ? { ...b, order: b.hybrid, hybrid: undefined, circle: undefined, plain: undefined, line2: b.hybrid === 3 ? 'dash' : undefined } : b;
}

/** Take a hybrid's look off a drawing's atoms and bonds: the resonance structure it keeps, with its charges shown. */
export function hybridsPlain(d: Doc): void {
  for (const b of [...d.bonds.values()]) if (b.hybrid) d.updateBond(b.id, { hybrid: undefined, dpos: 'auto' });
  for (const a of [...d.atoms.values()]) if (a.hybrid) d.updateAtom(a.id, { hybrid: undefined, hideCharge: undefined });
}

/** A text that is only a charge: +, −, 2−. */
const CHARGE = /^\s*\d?\s*[+\-\u2212]\s*$/;

/**
 * Show on their atoms the charges of hybrids among these atoms that have lost the text their charge was
 * written in, as when only the atoms and bonds of one were copied.
 */
export function showLostCharges(d: Doc, ids: Iterable<number>): void {
  const seen = new Set<number>(), L = d.style.bondLength;
  const texts = [...d.captions.values()].filter((c) => CHARGE.test(c.runs.map((r) => r.text).join('')));
  for (const id of ids) {
    if (seen.has(id) || !d.atoms.get(id)?.hybrid) continue;
    const all = [...d.fragmentOf(id)].map((x) => d.atoms.get(x)!), own = all.filter((a) => a.hybrid && a.charge);
    for (const a of all) seen.add(a.id);
    // (a part that is neutral as a whole, a nitro group's, has no charge written)
    if (!own.reduce((t, a) => t + a.charge, 0)) continue;
    const x1 = Math.min(...all.map((a) => a.x)) - 3 * L, x2 = Math.max(...all.map((a) => a.x)) + 3 * L, y1 = Math.min(...all.map((a) => a.y)) - 3 * L, y2 = Math.max(...all.map((a) => a.y)) + 3 * L;
    if (texts.some((c) => c.x > x1 && c.x < x2 && c.y > y1 && c.y < y2)) continue;
    for (const a of own) d.updateAtom(a.id, { hybrid: undefined, hideCharge: undefined });
  }
}

/** The kept structure of a hybrid's bond as the text of a file's tag, with the order it is drawn with: one changed in another program is read as it is then. */
export const hybridBondTag = (b: Bond): string => JSON.stringify({ order: b.order, drawn: b.hybrid });
export function readHybridBond(text: string | null | undefined, drawn: number): Pick<Bond, 'order' | 'hybrid'> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { order?: unknown; drawn?: unknown } | null;
    return v && v.drawn === drawn && (drawn === 1.5 || drawn === 2 || drawn === 3) && (v.order === 1 || v.order === 2 || v.order === 3) ? { order: v.order, hybrid: drawn } : null;
  } catch { return null; }
}
/** The charge a hybrid's atom has in the file itself: none on a bare carbon, which ChemDraw would draw it beside. */
export const hybridFileCharge = (a: Atom): number => (a.z === 6 && a.label === null ? 0 : a.charge);
/** The same for an atom: its charge and unpaired electron, and the charge and element beside the tag (a label's element isn't always read back as it was). */
export const hybridAtomTag = (a: Atom): string => JSON.stringify({ charge: a.charge, ...(a.radical === 'doublet' ? { radical: a.radical } : {}), file: hybridFileCharge(a), ...(a.label === null ? { z: a.z } : {}) });
export function readHybridAtom(text: string | null | undefined, z: number, fileCharge: number): Pick<Atom, 'charge' | 'radical' | 'hybrid' | 'hideCharge'> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { charge?: unknown; radical?: unknown; file?: unknown; z?: unknown } | null, q = v?.charge;
    if (typeof q !== 'number' || !Number.isInteger(q) || Math.abs(q) > 9 || v!.file !== fileCharge || (v!.z !== undefined && v!.z !== z)) return null;
    return { charge: q, hybrid: true, ...(q ? { hideCharge: true } : {}), ...(v!.radical === 'doublet' ? { radical: 'doublet' } : {}) };
  } catch { return null; }
}
