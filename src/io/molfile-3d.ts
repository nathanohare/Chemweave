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
    for (const l of lines) {
      const f = l.trim().split(/\s+/);
      if (f[0] !== 'M' || f[1] !== 'V30') continue;
      if (f[2] === 'BEGIN' || f[2] === 'END') { part = f[2] === 'BEGIN' ? f[3] : ''; continue; }
      if (part === 'ATOM' && /^\d+$/.test(f[2]) && f.length > 6) zs.push(Number(f[6]));
      if (part === 'BOND' && /\bCFG=[123]\b/.test(l)) wedged = true;
    }
  } else {
    const na = Number(lines[3]?.slice(0, 3)), nb = Number(lines[3]?.slice(3, 6));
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
  flatten3D(molblock: string, keepHs?: boolean): Promise<string | null>;
}

/** A data field of a value for each atom: where its value lines are in the fields' lines, and how they are listed. */
interface AtomList { from: number; count: boolean; form: 'rows' | 'numbers'; indexed: boolean }

/**
 * The data fields (the text after M  END) that hold a value for each atom, which the atom
 * numbering must then keep: a field whose value has one line per atom, or a count line followed by
 * one line per atom (the way PubChem lists MMFF94 partial charges), or one line of as many numbers
 * as there are atoms. A line may start with its atom's number (1, 2, 3...). Any other field is not
 * one (a field of some other number of lines).
 */
function atomLists(lines: string[], atomCount: number): AtomList[] {
  const out: AtomList[] = [];
  if (atomCount < 2) return out;
  // (read line by line: a field is its "> <NAME>" line and the lines after it up to a blank one)
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('>') || !lines[i].includes('<')) continue;
    let end = i + 1;
    while (end < lines.length && lines[end].trim()) end++;
    const n = end - i - 1;
    const first = i + 1;
    const count = n === atomCount + 1 && lines[first].trim() === String(atomCount);
    if (n === atomCount || count) {
      const rows = lines.slice(first + (count ? 1 : 0), end);
      out.push({ from: first, count, form: 'rows', indexed: rows.every((r, k) => /^\S+\s+\S/.test(r.trim()) && r.trim().split(/\s+/)[0] === String(k + 1)) });
    } else if (n === 1) {
      const t = lines[first].trim().split(/\s+/);
      if (t.length === atomCount && t.every((x) => Number.isFinite(Number(x)))) out.push({ from: first, count: false, form: 'numbers', indexed: false });
    }
    i = end;
  }
  return out;
}

const fieldLines = (fields: string) => fields.replace(/\r\n?/g, '\n').split('\n');

/** Whether an SD record's data fields hold a value for each atom (see atomLists). */
export function hasPerAtomFields(fields: string, atomCount: number): boolean {
  return atomLists(fieldLines(fields), atomCount).length > 0;
}

/**
 * The data fields with each per-atom list put in the order of a molfile written afresh:
 * `order[k]` is the 0-based number, in the molfile the fields came with, of the atom now at place k
 * (a line that starts with its atom's number gets the new one). Fields that are not per-atom lists stay as they are.
 */
export function renumberPerAtomFields(fields: string, atomCount: number, order: number[]): string {
  if (order.length !== atomCount) return fields;
  const lines = fieldLines(fields);
  for (const l of atomLists(lines, atomCount)) {
    if (l.form === 'numbers') {
      const t = lines[l.from].trim().split(/\s+/);
      lines[l.from] = order.map((o) => t[o]).join(' ');
      continue;
    }
    const at = l.from + (l.count ? 1 : 0);
    const rows = lines.slice(at, at + atomCount);
    order.forEach((o, k) => { lines[at + k] = l.indexed ? rows[o].trim().replace(/^\S+/, String(k + 1)) : rows[o]; });
  }
  return lines.join('\n');
}

/** The atom count of a molfile (its counts line), or 0. */
export function molfileAtomCount(mol: string): number {
  const lines = mol.replace(/\r\n?/g, '\n').split('\n');
  if (/V3000/.test(lines[3] ?? '')) {
    const m = /^M {2}V30 COUNTS (\d+)/m.exec(mol);
    return m ? Number(m[1]) : 0;
  }
  return Number(lines[3]?.slice(0, 3)) || 0;
}

/** What flattening did: the molfile to read, and whether it was 3-D but couldn't be laid out (so its stereochemistry may be lost). */
export interface Flattened { molblock: string; flattened: boolean; failed: boolean }

/**
 * A 3-D molfile laid out flat with its stereochemistry kept. A flat molfile is returned as it is;
 * so is one with parts the engine would not keep (S-groups, R groups, attachment points, atom
 * lists), and one the engine can't read (`failed`). With `keepHs` the hydrogen atoms stay, so the
 * atoms keep their numbers (for data fields that give a value to each atom).
 */
export async function flatten3D(molblock: string, engine: FlattenEngine, keepHs = false): Promise<Flattened> {
  if (!is3D(molblock)) return { molblock, flattened: false, failed: false };
  // (superatoms, data and polymer brackets; R groups, attachment points, atom lists)
  if (/^M {2}(STY|RGP|APO|ALS)|^M {2}V30 BEGIN (SGROUP|RGROUP)|^M {2}V30 .*(RGROUPS=|ATTCHPT=|\[)/m.test(molblock)) return { molblock, flattened: false, failed: true };
  try {
    const flat = await engine.flatten3D(molblock, keepHs);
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
