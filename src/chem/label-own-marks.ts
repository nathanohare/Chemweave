// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD), the CDXML writer (the inner atom's
// Isotope and Radical) and Expand Label all ask this, so a saved file and an expanded label agree.

/** Whether a label's own isotope and radical go on the label's first atom, of element `firstZ`, for a drawn atom of element `z`. */
export function labelMarksGoTo(z: number | undefined, firstZ: number | undefined): boolean {
  return firstZ !== undefined && firstZ === z;
}
