// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD) and Expand Label both ask this, so a
// saved file and an expanded label agree.
//
// A label typed hydrogen first (HC, H2C, HN, HOCH2) gives its atom the element H too (editor.ts,
// labelByRule), though a carbon was labeled: a mark that can't be a hydrogen's is then its heavy
// atom's, and with more than one heavy atom the one the label is joined through (its first atom: the C
// of HCO and HOCH2, the O of H3CO). A mass number above 3 is no hydrogen's (tritium, ³H,
// is its heaviest natural isotope: IUPAC Red Book 2005, IR-3.3.2), nor is an unpaired electron on an
// atom with a label of its own.

import { elementNumber } from './elements';

/** The masses set on the atoms of a label with several heavy atoms, by element: the natural isotopes (IUPAC, Isotopic
 *  compositions of the elements 2009, Pure Appl. Chem. 2011, 83, 397) and the usual tracers ¹¹C, ¹⁴C, ¹⁸F, ³²P, ³³P, ³⁵S, ¹²³I to ¹²⁵I and ¹³¹I. */
const MASSES: Record<number, readonly number[]> = {
  5: [10, 11], 6: [11, 12, 13, 14], 7: [14, 15], 8: [16, 17, 18], 9: [18, 19], 14: [28, 29, 30], 15: [31, 32, 33],
  16: [32, 33, 34, 35, 36], 17: [35, 37], 34: [74, 76, 77, 78, 80, 82], 35: [79, 81], 53: [123, 124, 125, 127, 131],
};

/** The heavy atoms a label typed hydrogen first names, in order ("HOCH2": O, C), each its element and whether it is one atom alone, not
 *  the O of "HNO2"; none for any other label ("Hg", "Ph"). */
function heavyOf(label: string): { z: number; one: boolean }[] {
  if (!/^H[\d₀-₉]{0,2}[A-Z(]/.test(label)) return [];
  return [...label.slice(0, 200).matchAll(/([A-Z][a-z]?)([\d₀-₉]?)/g)].map((m) => ({ z: elementNumber(m[1]) ?? 0, one: !m[2] })).filter((h) => h.z !== 1);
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
  if (heavy.length === 1) return heavy[0].z === firstZ;
  if (!heavy.some((h) => h.z === firstZ && h.one)) return false;
  if (mark === 'radical') return true;
  return !!MASSES[firstZ]?.includes(mark) && !heavy.some((h) => h.z !== firstZ && (h.z === 0 || MASSES[h.z]?.includes(mark)));
}
