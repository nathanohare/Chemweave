// A molfile with atoms off the page's plane (a conformer from a modeling program) holds its
// stereochemistry in the 3-D geometry, not in wedges. A drawing keeps only x and y, so such a
// structure is laid out flat again by the chemistry engine, which reads each centre's and double
// bond's configuration from the geometry and writes wedges for it. The command line
// (src/cli/ops.ts) and the app (opening a molfile or SD file, pasting one, Batch Convert, a
// molfile typed into a structure cell) do the same.

import { joinV3000, v2000Counts, v2000Lines } from '../chem/engine-guard';

/** The z values of each molecule of a molfile (the atoms joined by bonds), and whether its bonds carry wedges. */
function shape(mol: string): { header3D: boolean; parts: { zs: number[]; wedged: boolean }[] } {
  const lines = mol.split(/\r\n?|\n/);
  // (the header's second line: columns 21-22 are the dimensional code, "2D" or "3D"; CTfile Formats, header block)
  const header3D = (lines[1] ?? '').slice(20, 22) === '3D';
  const zs: number[] = [], numbers = new Map<string, number>(), bonds: { a: number; b: number; wedge: boolean }[] = [];
  if (/V3000/.test(lines[3] ?? '')) {
    let part = '';
    // (a V3000 line ending in "-" goes on in the next "M  V30" line; the atoms end at M  END)
    for (const l of joinV3000(lines.slice(4))) {
      if (l.startsWith('M  END')) break;
      const f = l.trim().split(/\s+/);
      if (f[0] !== 'M' || f[1] !== 'V30') continue;
      if (f[2] === 'BEGIN' || f[2] === 'END') { part = f[2] === 'BEGIN' ? f[3] : ''; continue; }
      if (part === 'ATOM' && /^\d+$/.test(f[2]) && f.length > 6) { numbers.set(f[2], zs.length); zs.push(Number(f[6])); }
      // (CFG=1 and 3 are wedges; CFG=2 is a wavy single bond, but on a double bond the crossed "either"
      // bond, V2000's stereo 3, which says nothing about the atoms' depth)
      if (part === 'BOND') bonds.push({ a: numbers.get(f[4]) ?? -1, b: numbers.get(f[5]) ?? -1, wedge: /\bCFG=[13]\b/.test(l) || (/\bCFG=2\b/.test(l) && f[3] === '1') });
    }
  } else {
    // (require a whole decimal atom count and read only the atom and bond lines the file has)
    const whole = /^\s*\d+\s*$/.test(lines[3]?.slice(0, 3) ?? '');
    const table = (whole ? v2000Lines(lines) : null) ?? { atoms: [], bonds: [] };
    for (const l of table.atoms) zs.push(Number(l.slice(20, 30)));
    for (const l of table.bonds) bonds.push({ a: Number(l.slice(0, 3)) - 1, b: Number(l.slice(3, 6)) - 1, wedge: /^[146]$/.test(l.slice(9, 12).trim()) });
  }
  // (each atom goes with the first of its molecule, found through the ones before it)
  const first = zs.map((_, i) => i);
  const root = (i: number): number => {
    let r = i;
    while (first[r] !== r) r = first[r];
    while (first[i] !== r) { const up = first[i]; first[i] = r; i = up; }
    return r;
  };
  const held = bonds.filter(({ a, b }) => a in zs && b in zs);
  for (const { a, b } of held) first[root(a)] = root(b);
  const parts = new Map<number, { zs: number[]; wedged: boolean }>();
  zs.forEach((z, i) => {
    const r = root(i), p = parts.get(r) ?? { zs: [], wedged: false };
    parts.set(r, p);
    if (Number.isFinite(z)) p.zs.push(z);
  });
  for (const { a, wedge } of held) if (wedge) parts.get(root(a))!.wedged = true;
  return { header3D, parts: [...parts.values()] };
}

/** How far apart in z the atoms of a structure said to be 3-D are at the most when it is flat all the same. */
export const FLAT_Z = 1e-4;

/**
 * Whether a molfile is a 3-D structure, whose configuration is in its geometry: its header says
 * 3D and its atoms are off the plane, or its atoms spread at least 0.3 in z (a stereocentre with
 * its hydrogen left out spreads about a third of a bond). A drawing with wedges stays as drawn
 * unless its atoms spread a bond or more, so a 2-D drawing with a little noise in z keeps them.
 * Of several molecules, one is enough: another's wedges say nothing of its geometry.
 */
export function is3D(mol: string): boolean {
  return depth(mol).solid;
}

/** Whether any molecule of a molfile is 3-D (is3D), and whether another beside it is drawn flat with wedges. */
function depth(mol: string): { solid: boolean; mixed: boolean } {
  const { header3D, parts } = shape(mol);
  let solid = false, drawn = false, low = Infinity, high = -Infinity;
  for (const { zs, wedged } of parts) {
    let lo = Infinity, hi = -Infinity;
    for (const z of zs) { if (z < lo) lo = z; if (z > hi) hi = z; }
    if (wedged && !(hi - lo >= 1)) { drawn = true; continue; }
    low = Math.min(low, lo);
    high = Math.max(high, hi);
    if (hi - lo > FLAT_Z && (header3D || hi - lo >= 0.3)) solid = true;
  }
  // (flat molecules one above another are in space too)
  if (high - low > FLAT_Z && (header3D || high - low >= 0.3)) solid = true;
  return { solid, mixed: solid && drawn };
}

/** The engine's step (the command line's engine, or the app's chemistry worker). */
export interface FlattenEngine {
  /** The molfile laid out flat with its stereochemistry kept, or null when the engine can't read it. */
  flatten3D(molblock: string, keepHs?: boolean): Promise<string | null>;
}

/** Whether an SD record's text after M  END holds any data field ("> <NAME>" and its value). */
export function hasDataFields(fields: string): boolean {
  return fields.split(/\r?\n/).some((l) => l.startsWith('>') && l.includes('<'));
}

/** The atom count of a molfile (its counts line), or 0. */
export function molfileAtomCount(mol: string): number {
  const lines = mol.replace(/\r\n?/g, '\n').split('\n');
  if (/V3000/.test(lines[3] ?? '')) {
    const m = /^M {2}V30 +COUNTS +(\d+)/m.exec(mol);
    return m ? Number(m[1]) : 0;
  }
  return v2000Counts(lines[3] ?? '')?.atoms ?? 0;
}

/** What flattening did: the molfile to read, and whether it was 3-D but couldn't be laid out (so its stereochemistry may be lost). */
export interface Flattened { molblock: string; flattened: boolean; failed: boolean }

/**
 * A 3-D molfile laid out flat with its stereochemistry kept. A flat molfile is returned as it is;
 * so is one with parts the engine would not keep (S-groups, R groups, attachment points, atom
 * lists), and one the engine can't read (`failed`). With `keepHs` the hydrogen atoms stay, so the
 * atoms keep their numbers (for an SD record's data fields that are numbered by atom). Any SD data
 * fields after M  END are kept.
 */
export async function flatten3D(molblock: string, engine: FlattenEngine, keepHs = false): Promise<Flattened> {
  // (old Mac line ends, CR alone, as every other line end: the engine reads only LF and CR LF)
  if (/\r(?!\n)/.test(molblock)) molblock = molblock.replace(/\r\n?/g, '\n');
  if (!is3D(molblock)) return { molblock, flattened: false, failed: false };
  const end = recordEnd(molblock);
  const head = end < 0 ? molblock : molblock.slice(0, end);
  const tail = end < 0 ? '' : molblock.slice(end);
  // (superatoms, data and polymer brackets; R groups, attachment points, atom lists)
  if (/^M {2}(STY|RGP|APO|ALS)|^M {2}V30 +BEGIN (SGROUP|RGROUP)|^M {2}V30 .*(RGROUPS=|ATTCHPT=|\[)/m.test(head)) return { molblock, flattened: false, failed: true };
  // (nor would it keep the wedges of a molecule drawn flat beside one in space: it reads a whole file one way or the other)
  if (depth(head).mixed) return { molblock, flattened: false, failed: true };
  try {
    const flat = await engine.flatten3D(head, keepHs);
    return flat ? { molblock: tail ? `${flat.trimEnd()}\n${tail}` : flat, flattened: true, failed: false } : { molblock, flattened: false, failed: true };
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
  const ends = /^\$\$\$\$[ \t]*(\r\n?|\n|$)/gm;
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
  // (old Mac line ends, CR alone, and Windows ones read as any other)
  text = text.replace(/\r\n?/g, '\n');
  const one = async (record: string) => {
    const end = recordEnd(record);
    if (end < 0) return record;
    const head = record.slice(0, end), tail = record.slice(end);
    const flat = await flatten(head);
    if (flat.failed) failed++;
    if (!flat.flattened) return record;
    flattened++;
    return `${flat.molblock.trimEnd()}\n${tail}`;
  };
  if (fmt === 'mol') return { text: await one(text), flattened, failed };
  const out: string[] = [];
  for (const r of sdRecords(text)) out.push(await one(r));
  return { text: out.join(''), flattened, failed };
}

/**
 * Each molfile laid out flat where it is 3-D, one at a time (as in flattenFile), with
 * `progress(done, total)` after each 3-D one. A flat molfile makes no trip to the engine, nor does
 * one that `wanted` turns away (a record already found unreadable).
 */
export async function flattenEach(molblocks: string[], flatten: (molblock: string) => Promise<Flattened>, progress?: (done: number, total: number) => void, wanted?: (i: number) => boolean): Promise<Flattened[]> {
  // (a record not `wanted`, one already turned away, is passed through as it is and not counted)
  const threeD = molblocks.map((mb, i) => (!wanted || wanted(i)) && is3D(mb));
  const total = threeD.filter(Boolean).length;
  const out: Flattened[] = [];
  let done = 0;
  for (let i = 0; i < molblocks.length; i++) {
    if (!threeD[i]) { out.push({ molblock: molblocks[i], flattened: false, failed: false }); continue; }
    out.push(await flatten(molblocks[i]));
    progress?.(++done, total);
  }
  return out;
}

/**
 * flattenNote for the records the engine couldn't lay out flat, counting only those that were then
 * read (`read(i)`): a record that couldn't be read at all is said once, as unreadable.
 */
export function flattenNoteFor(results: Flattened[], read: (i: number) => boolean): string {
  return flattenNote(results.filter((f, i) => f.failed && read(i)).length);
}

/** What to show while a big file's 3-D structures are laid out (every 25 of them, from 50 up), or null. */
export function flattenProgressNote(done: number, total: number): string | null {
  if (total < 50 || (done % 25 && done !== total)) return null;
  return done === total ? `Read ${total} 3-D structures.` : `Laying out 3-D structures: ${done} of ${total}…`;
}

/** What to say when 3-D structures couldn't be laid out flat (their stereochemistry is read as drawn), or ''. */
export function flattenPart(failed: number): string {
  return failed ? `${failed === 1 ? 'one structure' : `${failed} structures`} given in 3-D couldn't be laid out flat by the chemistry engine, so ${failed === 1 ? 'its' : 'their'} stereochemistry may be lost` : '';
}

/** What is said when the engine couldn't lay 3-D structures out flat, as a sentence of its own. */
export function flattenNote(failed: number): string {
  return failed ? `${failed === 1 ? 'A 3-D structure' : `${failed} 3-D structures`} couldn't be laid out flat by the chemistry engine, so ${failed === 1 ? 'its' : 'their'} stereochemistry may be lost.` : '';
}
