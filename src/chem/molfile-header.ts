// The header line every molfile written here carries (kept apart so 3-D and quantum-chemistry
// molfiles can use it without the whole molfile writer).

/** The program line (line 2) of a molfile written here: the program name, then the dimension code in columns 21–22. */
export function molProgramLine(dim: '2D' | '3D' = '2D'): string {
  // BIOVIA CTfile Formats (2020), header block line 2: IIPPPPPPPPMMDDYYHHmmddSS…, user's initials (2),
  // program name (8), date and time (10), dimensional code (2). The program name field holds eight
  // characters, so "Chemweave" is written as "Chemweav": every field stays in its own columns (a
  // reader that parses the date strictly finds blanks there, not a letter).
  return `  Chemweav          ${dim}`;
}

/**
 * A coordinate as a molfile writes it, four decimals: one that is not a number (NaN, Infinity) is
 * written as 0, since no reader takes those words. Every molfile writer here goes through this.
 */
export function molCoord(v: number): string {
  return (Number.isFinite(v) && Math.abs(v) >= 5e-5 ? v : 0).toFixed(4);
}

/**
 * Whether a coordinate fits V2000's ten columns (BIOVIA CTfile Formats, 2020, V2000 atom block:
 * xxxxx.xxxx): past 99999.9999, or -9999.9999, it would run into the next field, so the molfile is
 * written as V3000.
 */
export function fitsV2000(v: number): boolean {
  const t = molCoord(v);
  return t.length <= 10 && !t.includes('e');
}
