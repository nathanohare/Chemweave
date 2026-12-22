// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD), the CDXML writer (the inner atom's
// Isotope and Radical) and Expand Label all ask this, so a saved file and an expanded label agree.
//
// A label typed hydrogen first (HC, H2C, HN, HOCH2) gives its atom the element H too (editor.ts,
// labelByRule), though a carbon was labeled: a mark that can't be a hydrogen's is then its heavy
// atom's, and with more than one heavy atom the one the label is joined through (its first atom: the C
// of HCO and HOCH2, the O of H3CO). A mass number above 3 is no hydrogen's (tritium, ³H,
// is its heaviest natural isotope: IUPAC Red Book 2005, IR-3.3.2), nor is an unpaired electron on an
// atom with a label of its own.

import { elementNumber, implicitHydrogens, negativeChargeSite } from './elements';
import { labelCharge } from '../label-charge';

/** The masses set on the atoms of a label with several heavy atoms, by element: the natural isotopes (IUPAC, Isotopic
 *  compositions of the elements 2009, Pure Appl. Chem. 2011, 83, 397) and the usual tracers ¹¹C, ¹⁴C, ¹⁸F, ³²P, ³³P, ³⁵S, ¹²³I to ¹²⁵I and ¹³¹I. */
const MASSES: Record<number, readonly number[]> = {
  5: [10, 11], 6: [11, 12, 13, 14], 7: [14, 15], 8: [16, 17, 18], 9: [18, 19], 14: [28, 29, 30], 15: [31, 32, 33],
  16: [32, 33, 34, 35, 36], 17: [35, 37], 34: [74, 76, 77, 78, 80, 82], 35: [79, 81], 53: [123, 124, 125, 127, 131],
};

/** The heavy atoms a label typed hydrogen first names, in order ("HOCH2": O, C), each its element and whether it is one atom alone, not
 *  the O of "HNO2" or the C of "H(CH2)2OH"; none for any other label ("Hg", "Ph"). */
function heavyOf(label: string): { z: number; one: boolean }[] {
  if (!/^H[\d₀-₉]{0,2}[A-Z(]/.test(label)) return [];
  const text = label.slice(0, 200), out: { z: number; one: boolean }[] = [], open: number[] = [];
  for (const [, el, n, bracket, times] of text.matchAll(/([A-Z][a-z]?)([\d₀-₉]?)|([()])([\d₀-₉]?)/g)) {
    if (bracket === '(') open.push(out.length);
    else if (bracket) { const from = open.pop() ?? out.length; if (times) for (let i = from; i < out.length; i++) out[i].one = false; }
    else if (el !== 'H') out.push({ z: elementNumber(el) ?? 0, one: !n });
  }
  return out;
}

/**
 * Whether a label's own isotope or radical (`mark`) goes on the label's first atom, of element `firstZ`, for a drawn atom
 * of element `z`: when that is the same element, or the label was typed hydrogen first and the mark is not a hydrogen's (a
 * mass number, `mark`, above 3, or a radical, 'radical'). With several heavy atoms the mass must be one of the first atom's
 * element and of no other in the label: a 13 on H3CO, joined through its O, is not the oxygen's, and is left out. So is any
 * mark where the first atom is one of several written together, the O of HNO2 (read as joined through an O): which is not said.
 */
export function labelMarksGoTo(z: number | undefined, firstZ: number | undefined, label?: string | null, mark?: number | 'radical'): boolean {
  if (firstZ === undefined) return false;
  if (firstZ === z) return true;
  if (z !== 1 || !label) return false;
  const heavy = heavyOf(label);
  if (!heavy.length || firstZ === 1) return false;
  if (mark !== 'radical' && !(typeof mark === 'number' && mark > 3)) return false;
  if (heavy.length === 1) return heavy[0].z === firstZ && heavy[0].one;
  if (!heavy.some((h) => h.z === firstZ && h.one)) return false;
  if (mark === 'radical') return true;
  return !!MASSES[firstZ]?.includes(mark) && !heavy.some((h) => h.z !== firstZ && (h.z === 0 || MASSES[h.z]?.includes(mark)));
}

/**
 * Puts a label's own charge (kept apart from its text: NH3 with a +) on the atom of its graph that takes it: the
 * first, or for a negative one the atom the molfile writer gives it (CO2 − is the carboxylate's O⁻), in the place of
 * one of that atom's hydrogens. None when the label writes its charge too (NMe3+): its atoms carry it already.
 * `used` is each atom's bond total, the first's with the label's bond to the rest. `to`: the atom, where the caller knows it.
 * Returns that atom, or -1.
 */
export function placeLabelCharge(label: string, atoms: { z: number; charge: number; hCount?: number }[], used: readonly number[], charge: number, to?: number): number {
  if (!charge || labelCharge(label)) return -1;
  const hs = (i: number) => atoms[i].hCount ?? implicitHydrogens(atoms[i].z, Math.ceil(used[i] - 1e-6), atoms[i].charge);
  const at = to ?? negativeChargeSite(atoms, used, 0, charge, (i) => hs(i) > 0);
  const m = atoms[at];
  if (at !== 0 && m.hCount) m.hCount -= 1;
  m.charge += charge;
  return at;
}

/**
 * Which atom of a label (elements `zs`, in the label's own order) has the drawn atom's isotope (`iso`): the
 * first when it is that element (labelMarksGoTo), else, in a label typed hydrogen first and read
 * from its other end (the Sn of H3SnCH2, whose first atom is the CH2), the only one of that element. -1 for none.
 */
export function labelIsotopeAtom(label: string, z: number, zs: readonly number[], iso?: number): number {
  if (labelMarksGoTo(z, zs[0], label, iso)) return 0;
  if (z === 1 || !/^[HDT]\d*[A-Z(]/.test(label.trim())) return -1;
  const k = zs.indexOf(z);
  return k >= 0 && zs.indexOf(z, k + 1) < 0 ? k : -1;
}
