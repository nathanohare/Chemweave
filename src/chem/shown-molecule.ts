// Whether a structure stays the same molecule when its depths are taken away (Flatten): the configurations the
// chemistry engine is shown, before and after. A drawing turned in perspective and seen nearly edge-on is shown to the
// engine opened out (molfile.ts), so its own picture doesn't tell what it is read as.

import type { Doc } from '../model';
import { readMolfile, type FMol } from '../io/chem-formats';
import { toMolfile } from './molfile';
import { det3, type V3 } from './perspective';
import { possibleStereocentres } from './stereo';
import { drawnCisRing } from './stereo-ring';

/** The least of a center's volume, or of the sine of the angle at a double bond, that shows which way round it is. */
const CLEAR = 0.05;
/** What it takes for the engine to be sure to read it too: it reads nothing where the bonds are nearly in a line. */
const SURE = 0.12;
/** A bond this much shorter than the longest, one seen end on, has no direction the engine goes by. */
const SHORT = 0.05;

/** Which way round a center or a double bond is (1 or −1), whether the engine is sure to read it, and where its atoms are written. */
interface Shown { way: number; sure: boolean; picture: string }

/** The atoms of a molfile told apart by what is on them, each round by their neighbors' (as possibleStereocentres does): two like groups have one class. */
function likeAtoms(mol: FMol): number[] {
  const near: [number, number][][] = mol.atoms.map(() => []);
  const unsaturated = new Set(mol.bonds.flatMap((b) => (b.order > 1 ? [b.a, b.b] : [])));
  // (a hydrogen written out is like one that isn't, and a bond of a conjugated system may be single or double in another form)
  const drawn = (i: number) => mol.atoms[i].sym !== 'H' || !!mol.atoms[i].iso;
  for (const b of mol.bonds) if (drawn(b.a) && drawn(b.b)) {
    const order = unsaturated.has(b.a) && unsaturated.has(b.b) ? 0 : b.order;
    near[b.a].push([b.b, order]);
    near[b.b].push([b.a, order]);
  }
  const number = (keys: string[]) => { const m = new Map<string, number>(); return keys.map((k) => { if (!m.has(k)) m.set(k, m.size); return m.get(k)!; }); };
  let cls = number(mol.atoms.map((a, i) => `${a.sym}|${a.charge ?? 0}|${a.iso ?? 0}|${a.rad ?? 0}|${near[i].length}`));
  // (each round but the last tells more of them apart)
  for (let round = 0, count = new Set(cls).size; round < mol.atoms.length; round++) {
    cls = number(cls.map((c, i) => `${c}|${near[i].map(([j, o]) => `${o}:${cls[j]}`).sort().join(';')}`));
    const now = new Set(cls).size;
    if (now === count) break;
    count = now;
  }
  return cls;
}

/**
 * The configurations these atoms have as the chemistry engine is shown them: for each stereocenter its handedness, and
 * for each double bond whether its two first neighbors are on one side (1) or across (−1). What the picture can't say
 * is left out, and so is a double bond in a small ring or a porphyrin's, or with two like groups on one end.
 */
function configurations(doc: Doc, atoms: readonly number[]): Map<string, Shown> {
  const out = new Map<string, Shown>(), { molblock, map } = toMolfile(doc, atoms), mol = readMolfile(molblock);
  if (!mol) return out;
  const centers = possibleStereocentres(doc, atoms, true), within = new Set(atoms);
  const near: { to: number; order: number; up: number }[][] = mol.atoms.map(() => []);
  let longest = 0;
  for (const b of mol.bonds) {
    const up = b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? -1 : 0, p = mol.atoms[b.a], q = mol.atoms[b.b];
    near[b.a].push({ to: b.b, order: b.order, up });
    near[b.b].push({ to: b.a, order: b.order, up: 0 });
    longest = Math.max(longest, Math.hypot(p.x - q.x, p.y - q.y));
  }
  for (const l of near) l.sort((p, q) => p.to - q.to);
  const from = (i: number, j: number) => { const p = mol.atoms[i], q = mol.atoms[j], x = q.x - p.x, y = q.y - p.y, l = Math.hypot(x, y); return { x: x / (l || 1), y: y / (l || 1), short: l < SHORT * longest, at: `${x.toFixed(3)},${y.toFixed(3)}` }; };
  near.forEach((l, i) => {
    if (!centers.has(map[i]) || l.length < 3 || l.length > 4 || !l.some((n) => n.up)) return;
    const to = l.map((n) => from(i, n.to)), v = to.map((d, k): V3 => [d.x, d.y, l[k].up]);
    const less = (p: V3): V3 => [p[0] - v[0][0], p[1] - v[0][1], p[2] - v[0][2]];
    const volume = v.length === 3 ? det3(v[0], v[1], v[2]) : det3(less(v[1]), less(v[2]), less(v[3])), size = Math.abs(volume);
    // (four bonds span twice the volume of three)
    if (size >= CLEAR) out.set(`${map[i]}`, { way: Math.sign(volume), sure: size >= SURE * (v.length - 2) && !to.some((d) => d.short), picture: to.map((d, k) => `${d.at},${l[k].up}`).join(' ') });
  });
  let like: number[] | null = null;
  for (const b of mol.bonds) {
    const p = map[b.a], q = map[b.b], drawn = (doc.adj.get(p) ?? []).find((id) => { const d = doc.bonds.get(id)!; return d.a1 === q || d.a2 === q; });
    if (b.order !== 2 || b.stereo === 'wavy' || p < 0 || q < 0 || drawn === undefined || drawnCisRing(doc, doc.bonds.get(drawn)!, within)) continue;
    const ends = [[b.a, b.b], [b.b, b.a]].map(([end, far]) => near[end].filter((n) => n.to !== far));
    if (ends.some((l) => !l.length || l.length > 2 || l.some((n) => n.order !== 1))) continue;
    const along = from(b.a, b.b), arms = ends.map((l, k) => l.map((n) => from(k ? b.b : b.a, n.to)));
    const sines = arms.map((l) => l.map((d) => along.x * d.y - along.y * d.x)), least = Math.min(...sines.flat().map(Math.abs));
    if (least < CLEAR || inMacrocycle(doc, drawn)) continue;
    const cls = (like ??= likeAtoms(mol));
    if (ends.some((l) => l.length === 2 && cls[l[0].to] === cls[l[1].to])) continue;
    out.set(`${Math.min(p, q)}=${Math.max(p, q)}`, { way: Math.sign(sines[0][0] * sines[1][0]), sure: least >= SURE && ![along, ...arms.flat()].some((d) => d.short), picture: [along, ...arms.flat()].map((d) => d.at).join(' ') });
  }
  return out;
}

/** Whether a double bond is in a large ring that is conjugated all round, a porphyrin's: aromatic, with no E or Z. */
function inMacrocycle(doc: Doc, bond: number): boolean {
  const flat = (id: number) => (doc.adj.get(id) ?? []).some((b) => doc.bonds.get(b)!.order > 1) || [7, 8, 16].includes(doc.atoms.get(id)!.z);
  return (doc.ringThroughBond(bond, 24, (b) => flat(b.a1) && flat(b.a2))?.length ?? 0) > 12;
}

/**
 * Take a structure's depths away (`flat`), unless a stereocenter or a double bond would read the other way round, or
 * perhaps as none, without them: a chair rotated by more than about a quarter turn looks as its mirror image does
 * (coordinators #1815), and a drawing seen edge-on shows nothing (#2098). False: it keeps them. Call inside an edit.
 */
export function flatUnlessChanged(doc: Doc, atoms: readonly number[], flat: () => void): boolean {
  const depths = atoms.map((id) => { const a = doc.atoms.get(id); return { id, depth: a?.depth, xyz: a?.xyz }; });
  if (depths.every((d) => d.depth === undefined && !d.xyz)) { flat(); return true; }
  const was = configurations(doc, atoms);
  flat();
  const now = configurations(doc, atoms);
  // (one written just as it was reads as it did, however unclear)
  if ([...was].every(([key, a]) => { const b = now.get(key); return b?.way === a.way && (b.sure || b.picture === a.picture); })) return true;
  for (const { id, depth, xyz } of depths) if (doc.atoms.has(id)) doc.updateAtom(id, { depth, xyz });
  return false;
}
