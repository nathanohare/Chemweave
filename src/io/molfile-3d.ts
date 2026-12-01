// A molfile with atoms off the page's plane (a conformer from a modeling program) holds its
// stereochemistry in the 3-D geometry, not in wedges. A drawing keeps only x and y, so such a
// file is laid out flat again with its stereochemistry kept, by the chemistry engine: the
// command line (src/cli/ops.ts) and the app (opening or pasting a molfile) do the same.

/** Whether a molfile has atoms off the page's plane: a 3-D structure, which holds its configuration in the geometry (z), not in wedges. */
export function is3D(mol: string): boolean {
  const lines = mol.split(/\r?\n/);
  if (/V3000/.test(lines[3] ?? '')) {
    return lines.some((l) => { const f = l.trim().split(/\s+/); return /^M$/.test(f[0]) && f[1] === 'V30' && f.length > 6 && /^\d+$/.test(f[2]) && Math.abs(Number(f[6])) > 1e-4; });
  }
  const n = Number(lines[3]?.slice(0, 3));
  for (let i = 0; i < n; i++) if (Math.abs(Number(lines[4 + i]?.slice(20, 30))) > 1e-4) return true;
  return false;
}

/** The engine's two conversions flattening needs (the command line's engine, or the app's chemistry worker). */
export interface FlattenEngine {
  molToSmiles(molblock: string): Promise<string | null>;
  smilesToMol(smiles: string): Promise<string | null>;
}

/**
 * A 3-D molfile's structure laid out flat with its stereochemistry kept: the engine reads the
 * configuration from the geometry, and the structure is laid out again from its SMILES. A molfile
 * that is flat, has no stereochemistry, or that the engine can't read is returned as it is; so is
 * one with labels a SMILES can't carry (R groups, superatoms, attachment points), which would
 * otherwise be lost.
 */
export async function flatten3D(molblock: string, engine: FlattenEngine): Promise<{ molblock: string; flattened: boolean }> {
  const same = { molblock, flattened: false };
  // (any S-group: superatoms, data and polymer brackets; R groups, attachment points, atom lists)
  if (!is3D(molblock) || /^M {2}(STY|RGP|APO|ALS)|^M {2}V30 BEGIN (SGROUP|RGROUP)/m.test(molblock)) return same;
  try {
    const smiles = await engine.molToSmiles(molblock);
    if (!smiles || !/[@/\\]/.test(smiles)) return same;
    const flat = await engine.smilesToMol(smiles);
    return flat ? { molblock: flat, flattened: true } : same;
  } catch {
    return same;
  }
}

/**
 * A molfile, or each record of an SD file, whose stereochemistry is given only by 3-D coordinates,
 * laid out flat with it kept by `flatten` (each record's data fields after M  END are kept).
 * `flattened`: every structure was, so the whole file now reads as the engine's.
 */
export async function flattenFile(text: string, fmt: 'mol' | 'sdf', flatten: (molblock: string) => Promise<{ molblock: string; flattened: boolean }>): Promise<{ text: string; flattened: boolean }> {
  const one = async (record: string) => {
    const end = record.search(/^M {2}END\s*$/m);
    if (end < 0) return { text: record, flattened: false };
    const cut = record.indexOf('\n', end);
    const head = cut < 0 ? record : record.slice(0, cut + 1), tail = cut < 0 ? '' : record.slice(cut + 1);
    const flat = await flatten(head);
    if (!flat.flattened) return { text: record, flattened: false };
    return { text: flat.molblock.replace(/\s*$/, '\n') + tail, flattened: true };
  };
  if (fmt === 'mol') return one(text);
  // (each record ends at its $$$$ line; a last record with no $$$$ is a record too)
  const records: string[] = [];
  const ends = /^\$\$\$\$[ \t]*(\r?\n|$)/gm;
  let from = 0;
  for (let m = ends.exec(text); m; m = ends.exec(text)) {
    records.push(text.slice(from, m.index + m[0].length));
    from = m.index + m[0].length;
    if (!m[0].length) ends.lastIndex++;
  }
  if (text.slice(from).trim()) records.push(text.slice(from));
  const out = await Promise.all(records.map(one));
  return { text: out.map((x) => x.text).join(''), flattened: out.length > 0 && out.every((x) => x.flattened) };
}
