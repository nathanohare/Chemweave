// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD) and Expand Label both ask this, so a
// saved file and an expanded label agree.

/** Whether a label's own isotope and radical go on the label's first atom, of element `firstZ`, for a drawn atom of element `z`. */
export function labelMarksGoTo(z: number | undefined, firstZ: number | undefined): boolean {
  return firstZ !== undefined && firstZ === z;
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
