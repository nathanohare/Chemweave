// A test helper: a ChemDraw file written by this version, as a version from before torsional energy
// charts were named wrote it (without the mark in a chart's shape tag that says its name was chosen:
// TORSION_NAMED in src/io/cdxml.ts).

/** `cdxml` (written by writeCdxml) without the torsional chart name mark, as an older version wrote it. */
export function asOlderTorsionFile(cdxml: string): string {
  return cdxml.split(',&quot;torsionNamed&quot;:true').join('');
}
