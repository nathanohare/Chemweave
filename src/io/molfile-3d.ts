// A molfile with atoms off the page's plane (a conformer from a modeling program) holds its
// stereochemistry in the 3-D geometry, not in wedges. A drawing keeps only x and y, so such a
// structure is laid out flat again by the chemistry engine, which reads each centre's and double
// bond's configuration from the geometry and writes wedges for it. The command line
// (src/cli/ops.ts) and the app (opening a molfile or SD file, pasting one, Batch Convert, a
// molfile typed into a structure cell) do the same.

/** The atoms' z values and whether the bonds carry wedges, as a molfile gives them. */
function shape(mol: string): { header3D: boolean; zs: number[]; wedged: boolean } {
  const lines = mol.replace(/\r\n?/g, '\n').split('\n');
  // (the header's second line: columns 21-22 are the dimensional code, "2D" or "3D"; CTfile Formats, header block)
  const header3D = (lines[1] ?? '').slice(20, 22) === '3D';
  const zs: number[] = [];
  let wedged = false;
  if (/V3000/.test(lines[3] ?? '')) {
    let part = '';
    // (a V3000 line ending in "-" goes on in the next "M  V30" line: CTfile Formats, V3000 general syntax)
    const joined: string[] = [];
    let carry = '';
    for (const l of lines) {
      const body = carry ? carry + l.replace(/^M {2}V30 ?/, '') : l;
      if (/^M {2}V30 .*-[ \t]*$/.test(l)) { carry = body.replace(/-[ \t]*$/, ''); continue; }
      joined.push(body);
      carry = '';
    }
    if (carry) joined.push(carry);
    for (const l of joined) {
      const f = l.trim().split(/\s+/);
      if (f[0] !== 'M' || f[1] !== 'V30') continue;
      if (f[2] === 'BEGIN' || f[2] === 'END') { part = f[2] === 'BEGIN' ? f[3] : ''; continue; }
      if (part === 'ATOM' && /^\d+$/.test(f[2]) && f.length > 6) zs.push(Number(f[6]));
      // (CFG=1 and 3 are wedges; CFG=2 is a wavy single bond, but on a double bond the crossed "either"
      // bond, V2000's stereo 3, which says nothing about the atoms' depth)
      if (part === 'BOND' && (/\bCFG=[13]\b/.test(l) || (/\bCFG=2\b/.test(l) && f[3] === '1'))) wedged = true;
    }
  } else {
    // (the counts are whole numbers in three columns, and there can't be more rows than lines)
    const count = (t: string | undefined) => (/^ *\d+$/.test(t ?? '') ? Number(t) : 0);
    const na = Math.min(count(lines[3]?.slice(0, 3)), lines.length), nb = Math.min(count(lines[3]?.slice(3, 6)), lines.length);
    for (let i = 0; i < na; i++) zs.push(Number(lines[4 + i]?.slice(20, 30)));
    for (let i = 0; i < nb; i++) if (/^[146]$/.test((lines[4 + na + i] ?? '').slice(9, 12).trim())) wedged = true;
  }
  return { header3D, zs: zs.filter(Number.isFinite), wedged };
}

/**
 * Whether a molfile is a 3-D structure, whose configuration is in its geometry: its header says
 * 3D and its atoms are off the plane, or its atoms spread at least 0.3 in z (a stereocentre with
 * its hydrogen left out spreads about a third of a bond). A drawing with wedges stays as drawn
 * unless its atoms spread a bond or more, so a 2-D drawing with a little noise in z keeps them.
 */
export function is3D(mol: string): boolean {
  const { header3D, zs, wedged } = shape(mol);
  if (zs.length < 2) return false;
  let lo = Infinity, hi = -Infinity;
  for (const z of zs) { if (z < lo) lo = z; if (z > hi) hi = z; }
  const range = hi - lo;
  if (wedged && range < 1) return false;
  return header3D ? range > 1e-4 : range >= 0.3;
}

/** The engine's step (the command line's engine, or the app's chemistry worker). */
export interface FlattenEngine {
  /** The molfile laid out flat with its stereochemistry kept, or null when the engine can't read it. */
  flatten3D(molblock: string): Promise<string | null>;
}

/** What flattening did: the molfile to read, and whether it was 3-D but couldn't be laid out (so its stereochemistry may be lost). */
export interface Flattened { molblock: string; flattened: boolean; failed: boolean }

/**
 * A 3-D molfile laid out flat with its stereochemistry kept. A flat molfile is returned as it is;
 * so is one with parts the engine would not keep (S-groups, R groups, attachment points, atom
 * lists), and one the engine can't read (`failed`).
 */
export async function flatten3D(molblock: string, engine: FlattenEngine): Promise<Flattened> {
  if (!is3D(molblock)) return { molblock, flattened: false, failed: false };
  // (superatoms, data and polymer brackets; R groups, attachment points, atom lists)
  if (/^M {2}(STY|RGP|APO|ALS)|^M {2}V30 BEGIN (SGROUP|RGROUP)|^M {2}V30 .*(RGROUPS=|ATTCHPT=|\[)/m.test(molblock)) return { molblock, flattened: false, failed: true };
  try {
    const flat = await engine.flatten3D(molblock);
    return flat ? { molblock: flat, flattened: true, failed: false } : { molblock, flattened: false, failed: true };
  } catch {
    return { molblock, flattened: false, failed: true };
  }
}

/** Where a record's "M  END" line ends, passing over the three header lines (so the words in a title don't end it); -1 when there is none. */
function recordEnd(record: string): number {
  let at = 0;
  for (let i = 0; i < 3 && at >= 0; i++) { const nl = record.indexOf('\n', at); at = nl < 0 ? -1 : nl + 1; }
  if (at < 0) return -1;
  const m = /^M {2}END[ \t]*\r?$/m.exec(record.slice(at));
  if (!m) return -1;
  const end = at + m.index + m[0].length;
  return record[end] === '\n' ? end + 1 : end;
}

/** An SD file's records, each up to and including its $$$$ line (a last record with no $$$$ is a record too). */
export function sdRecords(text: string): string[] {
  const records: string[] = [];
  const ends = /^\$\$\$\$[ \t]*(\r?\n|$)/gm;
  let from = 0;
  for (let m = ends.exec(text); m; m = ends.exec(text)) {
    records.push(text.slice(from, m.index + m[0].length));
    from = m.index + m[0].length;
    if (!m[0].length) ends.lastIndex++;
  }
  if (text.slice(from).trim()) records.push(text.slice(from));
  return records;
}

/**
 * A molfile, or each record of an SD file, laid out flat where it is 3-D (each record's data fields
 * after M  END kept). The records go to the engine one at a time, so a big file doesn't queue
 * thousands of requests ahead of everything else. `flattened` and `failed`: how many records.
 */
export async function flattenFile(text: string, fmt: 'mol' | 'sdf', flatten: (molblock: string) => Promise<Flattened>): Promise<{ text: string; flattened: number; failed: number }> {
  let flattened = 0, failed = 0;
  // (a file with old Mac line ends, CR alone, is read like any other)
  if (!text.includes('\n')) text = text.replace(/\r/g, '\n');
  const one = async (record: string) => {
    const end = recordEnd(record);
    if (end < 0) return record;
    const head = record.slice(0, end), tail = record.slice(end);
    const flat = await flatten(head);
    if (flat.failed) failed++;
    if (!flat.flattened) return record;
    flattened++;
    return flat.molblock.replace(/\s*$/, '\n') + tail;
  };
  if (fmt === 'mol') return { text: await one(text), flattened, failed };
  const out: string[] = [];
  for (const r of sdRecords(text)) out.push(await one(r));
  return { text: out.join(''), flattened, failed };
}

/** What to say when 3-D structures couldn't be laid out flat (their stereochemistry is read as drawn), or ''. */
export function flattenNote(failed: number): string {
  return failed ? `${failed === 1 ? 'A 3-D structure' : `${failed} 3-D structures`} couldn't be laid out flat by the chemistry engine, so ${failed === 1 ? 'its' : 'their'} stereochemistry may be lost.` : '';
}
