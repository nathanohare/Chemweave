// Whether a structure stays the same molecule when its depths are taken away (Flatten): the configurations the
// chemistry engine is shown, before and after. A drawing turned in perspective and seen nearly edge-on is shown to the
// engine opened out (molfile.ts), so its own picture doesn't tell what it is read as.

import type { Doc } from '../model';
import { readMolfile } from '../io/chem-formats';
import { toMolfile } from './molfile';
import { atomClasses } from './ring-views';
import { possibleStereocentres } from './stereo';
import { drawnCisRing } from './stereo-ring';

/**
 * The least of a center's volume, or of the sine of the angle at a double bond, that shows which way round it is: in the
 * drawing as it was, and more in the flat one, as the engine reads nothing where the bonds are
 * nearly in a line. SHORT: a bond this much shorter than the longest, one seen end on, has no direction there either.
 */
const CLEAR = 0.05, CLEAR_FLAT = 0.12, SHORT = 0.05;

/**
 * The configurations these atoms have as the chemistry engine is shown them: for each stereocenter its handedness, 1 or
 * −1, and for each double bond whether its two first neighbors are on one side (1) or across (−1). What the picture
 * can't say is left out, and so is a double bond in a small ring or with two like groups on one end.
 */
function configurations(doc: Doc, atoms: readonly number[], clear: number): Map<string, number> {
  const out = new Map<string, number>(), { molblock, map } = toMolfile(doc, atoms), mol = readMolfile(molblock);
  if (!mol) return out;
  const centers = possibleStereocentres(doc, atoms), classes = atomClasses(doc, atoms), within = new Set(atoms);
  const near: { to: number; order: number; up: number }[][] = mol.atoms.map(() => []);
  for (const b of mol.bonds) {
    const up = b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? -1 : 0;
    near[b.a]?.push({ to: b.b, order: b.order, up });
    near[b.b]?.push({ to: b.a, order: b.order, up: 0 });
  }
  for (const l of near) l.sort((p, q) => p.to - q.to);
  const longest = mol.bonds.reduce((m, b) => Math.max(m, Math.hypot(mol.atoms[b.a].x - mol.atoms[b.b].x, mol.atoms[b.a].y - mol.atoms[b.b].y)), 0), least = clear > CLEAR ? SHORT * longest : 0;
  const from = (i: number, j: number): [number, number] => { const p = mol.atoms[i], q = mol.atoms[j], x = q.x - p.x, y = q.y - p.y, l = Math.hypot(x, y); return l > least ? [x / l, y / l] : [0, 0]; };
  near.forEach((l, i) => {
    if (!centers.has(map[i]) || l.length < 3 || l.length > 4 || !l.some((n) => n.up)) return;
    const v = l.map((n) => [...from(i, n.to), n.up]), [a, b, c] = l.length === 3 ? v : v.slice(1).map((p) => p.map((t, k) => t - v[0][k]));
    if (v.some((p) => !p[0] && !p[1])) return;
    const volume = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    // (in the flat one, four bonds need twice the volume of three)
    if (Math.abs(volume) >= clear * (l.length === 4 && least ? 2 : 1)) out.set(`${map[i]}`, Math.sign(volume));
  });
  for (const b of mol.bonds) {
    const p = map[b.a], q = map[b.b], drawn = (doc.adj.get(p) ?? []).find((id) => { const d = doc.bonds.get(id)!; return d.a1 === q || d.a2 === q; });
    if (b.order !== 2 || b.stereo === 'wavy' || p < 0 || q < 0 || drawn === undefined || drawnCisRing(doc, doc.bonds.get(drawn)!, within)) continue;
    const along = from(b.a, b.b), side = (end: number, far: number): number => {
      const l = near[end].filter((n) => n.to !== far);
      if (!l.length || l.length > 2 || l.some((n) => n.order !== 1)) return 0;
      if (l.length === 2 && map[l[0].to] >= 0 && classes.get(map[l[0].to]) === classes.get(map[l[1].to])) return 0;
      const s = l.map((n) => { const v = from(end, n.to); return along[0] * v[1] - along[1] * v[0]; });
      return s.every((t) => Math.abs(t) >= clear) ? Math.sign(s[0]) : 0;
    };
    const way = side(b.a, b.b) * side(b.b, b.a);
    if (way) out.set(`${Math.min(p, q)}=${Math.max(p, q)}`, way);
  }
  return out;
}

/**
 * Take a structure's depths away (`flat`), unless a stereocenter or a double bond would read the other way round, or as
 * none, without them: a chair rotated by more than about a quarter turn looks as its mirror image does (coordinators
 * #1815), and a drawing seen edge-on shows nothing (#2098). False: it keeps them. Call inside an edit.
 */
export function flatUnlessChanged(doc: Doc, atoms: readonly number[], flat: () => void): boolean {
  const depths = atoms.map((id) => { const a = doc.atoms.get(id); return { id, depth: a?.depth, xyz: a?.xyz }; });
  if (depths.every((d) => d.depth === undefined && !d.xyz)) { flat(); return true; }
  const was = configurations(doc, atoms, CLEAR);
  flat();
  const now = configurations(doc, atoms, CLEAR_FLAT);
  if (![...was].some(([key, way]) => now.get(key) !== way)) return true;
  for (const { id, depth, xyz } of depths) if (doc.atoms.has(id)) doc.updateAtom(id, { depth, xyz });
  return false;
}
