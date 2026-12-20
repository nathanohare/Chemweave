// How a kept ChemDraw object (Doc.kept) names a structure, a CDXML fragment: by all its atoms.

/**
 * The atoms a kept ChemDraw object's reference to a structure (a CDXML fragment) names, "frag:a12,a13,a14"
 * (every atom of the fragment, which can be several ions; a file read before named its first atom only,
 * "frag:a12"); null for a reference to anything else.
 */
export function fragAtoms(ref: string): number[] | null {
  if (!ref.startsWith('frag:')) return null;
  return ref.slice(5).split(',').filter((k) => k[0] === 'a').map((k) => Number(k.slice(1))).filter((n) => Number.isInteger(n));
}

/** The reference to a structure (a CDXML fragment) by its atoms: see fragAtoms. */
export const fragRef = (atoms: readonly number[]): string => `frag:${atoms.map((a) => `a${a}`).join(',')}`;
