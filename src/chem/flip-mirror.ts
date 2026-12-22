// Whether a plain Flip made the other enantiomer: the structures it turned over, read by the
// chemistry engine before and after. A meso compound (meso-tartaric acid, cis-decalin) or any
// structure whose mirror image is itself is the same molecule flipped, so Flip says nothing of a
// mirror image for it (the maintainer's choice); a chiral one is the enantiomer, and Flip says so.

import type { Doc } from '../model';
import { drawnOutMolfile } from './molfile';
import { axialTags, axisSenses, readMol } from './axial';

/** The atoms of every structure that the selected atoms and bonds are part of, the structures a flip turns over. */
export function flipStructureAtoms(doc: Doc, atoms: Iterable<number>, bonds: Iterable<number>): number[] {
  const out = new Set<number>();
  const take = (id: number) => { if (!out.has(id) && doc.atoms.has(id)) for (const x of doc.fragmentOf(id)) out.add(x); };
  for (const id of atoms) take(id);
  for (const bid of bonds) { const b = doc.bonds.get(bid); if (b) { take(b.a1); take(b.a2); } }
  return [...out];
}

/**
 * The structures' molfile as the chemistry engine reads it (the one read before and after a flip):
 * each numbered repeat group drawn out, and each generic label (R1, R2, Ar) written as a numbered
 * "*", so R1–CH(OH)–CH(OH)–R2 is not read as a meso compound with two equal ends.
 */
export function flipMolfile(doc: Doc, ids: readonly number[]): string {
  return drawnOutMolfile(doc, ids, { genericKeys: new Map() }).molblock;
}

/** Whether isomeric SMILES show a configuration: a stereocentre (@) or a double bond's (/ or \\). */
const showsStereo = (smi: string): boolean => /[@/\\]/.test(smi);

/**
 * True when the structures flipped are another molecule than before: their canonical isomeric
 * SMILES differ. Also true when the engine can't read either (`smiles` gives null or fails), so
 * the warning is given as before, never lost, and when the engine reads no configuration at all
 * before the flip: the chirality is then one it can't read (an allene drawn with a wedge, a biaryl
 * whose ortho group is wedged), so their equal SMILES say nothing of the mirror image. (Not when each
 * wedge is on one axis whose groups are alike, a plain biphenyl's: that has no mirror image.) An axis
 * whose Ra or Sa is worked out here (axial.ts) is compared instead, beside any the engine reads:
 * 'axis' when only such an axis changed (with stereocentres kept, a diastereomer).
 */
export async function flipMadeOtherMolecule(before: string, after: string, smiles: (molblock: string) => Promise<string | null>): Promise<boolean | 'axis'> {
  const [a, b] = await read(before, after, smiles);
  if (!a || !b || a !== b) return true;
  // (one ring of a biaryl flipped on its own, the ring with the wedge, leaves the axis as it was)
  const was = axesOf(before);
  if (was === '') return !showsStereo(a) && !onlyAlikeAxis(before);
  const now = axesOf(after);
  return was === null || now === null || (was !== now && 'axis');
}

/** The axes of chirality the engine can't read (an allene's or a biaryl's, drawn with a wedge) and their labels, as one text: empty for none, null when they can't be read. */
function axesOf(molblock: string): string | null {
  try { const t = axialTags(molblock, [], true); return [...t.atoms, ...t.bonds].map((x) => x.join(' ')).join(';'); } catch { return null; }
}

/** Whether every wedge and hash is there to show one and the same axis, whose groups are alike (biphenyl's), so it shows no configuration. */
function onlyAlikeAxis(molblock: string): boolean {
  const m = readMol(molblock);
  if (!m) return false;
  const axes = axisSenses(m);
  // (two such axes in one molecule can tell each other's groups apart)
  return axes.length === 1 && !axes[0].ranked && m.bonds.every((b, i) => (b.stereo !== 1 && b.stereo !== 6) || axes[0].shownBy.includes(i));
}

/**
 * True when Flip, Preserve Stereochemistry changed the molecule the engine reads (their canonical
 * isomeric SMILES differ), or the engine can't read it before or after: the flip is then done
 * again as for any ring (main.ts, flipSelection).
 */
export async function flipChangedMolecule(before: string, after: string, smiles: (molblock: string) => Promise<string | null>): Promise<boolean> {
  const [a, b] = await read(before, after, smiles);
  return !a || !b || a !== b;
}

function read(before: string, after: string, smiles: (molblock: string) => Promise<string | null>): Promise<[string | null, string | null]> {
  return Promise.all([smiles(before).catch(() => null), smiles(after).catch(() => null)]);
}
