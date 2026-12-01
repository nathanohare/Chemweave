// What an atom is, for pairing atoms across a reaction step (Map Atoms, and the animation's own
// pairing): its element and isotope, or, for a label that stands for a group (R, Ar, Ph, Boc, Ts),
// the label itself. Such a label is stored as a carbon, so by element alone a phenyl would pair
// with a Boc group or with any carbon of the skeleton; and an ¹⁸O would pair with a plain oxygen.

import type { Atom } from '../model';
import { tokenize, labelGraph, isGenericLabel } from '../chem/labels';
import { SYMBOLS, elementNumber } from '../chem/elements';

/** Labels that stand for any group (R, R1, R', Ar, X, Het, Alk, Nu…), not for an atom. */
const GENERIC = /^(?:R|Ar|X|Het|Alk|Hal|Nu|E|G|Q|L|M|Y|Z)\d*'*$/;

/** The element (and mass) a label's bonds meet, when that atom is the atom itself; null for a group. */
function labelAtom(label: string): { z: number; iso: number } | null {
  let out: { z: number; iso: number } | null = null;
  const g = isGenericLabel(label) ? null : labelGraph(label);
  const at = g?.atoms[0];
  if (g && at && !at.dummy && at.z > 0) {
    // the atom the bonds meet is the atom itself when the label is that one atom (Me, D, Cl) or
    // writes it as an element (OMe, MeO, CO2Et, NHBoc, CF3); not when it is an abbreviation (Ph, Boc, Ac)
    const heavy = g.atoms.filter((a) => !a.dummy && a.z !== 1);
    const written = tokenize(label).some((t) => t.kind === 'el' && (t.text === 'D' || t.text === 'T' ? 1 : elementNumber(t.text)) === at.z);
    if (heavy.length <= 1 || written) out = { z: at.z, iso: at.iso ?? 0 };
  } else if (!g) {
    // (a label that can't be read as a formula: by its first element, when it starts with one)
    const head = tokenize(label)[0];
    const z = head?.kind === 'el' ? elementNumber(head.text) : undefined;
    if (z !== undefined && !isGenericLabel(label)) out = { z, iso: head.text === 'D' ? 2 : head.text === 'T' ? 3 : 0 };
  }
  return out;
}

/**
 * A key that is the same for two atoms only when one can become the other in a reaction: "8" for
 * oxygen, "8^18" for ¹⁸O, "1^2" for deuterium (as D or as hydrogen with mass 2), "6" for a Me label
 * (one carbon), and "label:Ph" for a phenyl label. A label that writes the atom its bonds meet as
 * an element (OMe, CO2Et, NHBoc, CF3) is that element: the O of an OMe is the O of the alcohol it
 * came from.
 */
export function atomKind(a: Pick<Atom, 'z' | 'label' | 'isotope'>): string {
  let z = a.z, iso = a.isotope || 0;
  const label = a.label?.trim();
  if (label && !(GENERIC.test(label) && label === SYMBOLS[a.z])) {
    const at = isGenericLabel(label) || GENERIC.test(label) ? null : labelAtom(label);
    if (!at) return `label:${label}`;
    z = at.z;
    iso = iso || at.iso;
  }
  return iso ? `${z}^${iso}` : String(z);
}
