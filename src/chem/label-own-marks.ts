// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD) and Expand Label both ask this, so a
// saved file and an expanded label agree.
//
// A label typed hydrogen first with one heavy atom (HC, H2C, HN) gives its atom the element H too
// (editor.ts, labelByRule), though a carbon was labeled: a mark that can't be a hydrogen's is then its
// heavy atom's. A mass number above 3 is no hydrogen's (tritium, ³H, is its heaviest natural isotope:
// IUPAC Red Book 2005, IR-3.3.2), nor is an unpaired electron on an atom with a label of its own.

import { elementNumber } from './elements';

/** The heavy atom's element of a label typed hydrogen first with one heavy atom, "HC", "H2C", "HN+" (its atom's element is H), or undefined. */
export function hFirstElement(z: number | undefined, label: string | null | undefined): number | undefined {
  if (z !== 1 || !label) return undefined;
  const heavy = /^H[\d₀-₉]{0,2}([A-Z][a-z]?)[+\-−•·.]{0,3}$/.exec(label)?.[1];
  const el = heavy ? elementNumber(heavy) : undefined;
  return el === 1 ? undefined : el;
}

/**
 * Whether a label's own isotope or radical (`mark`) goes on the label's first atom, of element `firstZ`, for a drawn atom
 * of element `z`: when that is the same element, or the heavy atom of a hydrogen-first `label` and the mark is not a
 * hydrogen's (a mass number, `mark`, above 3, or a radical, 'radical').
 */
export function labelMarksGoTo(z: number | undefined, firstZ: number | undefined, label?: string | null, mark?: number | 'radical'): boolean {
  if (firstZ === undefined) return false;
  if (firstZ === z) return true;
  return hFirstElement(z, label) === firstZ && (mark === 'radical' || (typeof mark === 'number' && mark > 3));
}
