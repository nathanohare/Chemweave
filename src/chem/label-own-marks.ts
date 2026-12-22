// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD), the CDXML writer (the inner atom's
// Isotope and Radical) and Expand Label all ask this, so a saved file and an expanded label agree.

import { implicitHydrogens, negativeChargeSite } from './elements';
import { labelCharge } from '../label-charge';

/** Whether a label's own isotope and radical go on the label's first atom, of element `firstZ`, for a drawn atom of element `z`. */
export function labelMarksGoTo(z: number | undefined, firstZ: number | undefined): boolean {
  return firstZ !== undefined && firstZ === z;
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
 * Which atom of a label (elements `zs`, in the label's own order) has the drawn atom's isotope: the
 * first when it is that element (labelMarksGoTo), else, in a label typed hydrogen first and read
 * from its other end (the Sn of H3SnCH2, whose first atom is the CH2), the only one of that element. -1 for none.
 */
export function labelIsotopeAtom(label: string, z: number, zs: readonly number[]): number {
  if (labelMarksGoTo(z, zs[0])) return 0;
  if (z === 1 || !/^[HDT]\d*[A-Z(]/.test(label.trim())) return -1;
  const k = zs.indexOf(z);
  return k >= 0 && zs.indexOf(z, k + 1) < 0 ? k : -1;
}
