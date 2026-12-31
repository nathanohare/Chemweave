// A flat molecule seen a little from above once it is given π orbitals. Lobes stand at right angles to the plane the
// molecule is drawn in, straight at the reader, so on a flat drawing no direction on the page is quite true to them.

import type { Doc } from '../model';
import { spaceOf } from '../chem/atom-place';
import { inPerspective } from '../chem/atom-frame';
import { toMolfile } from '../chem/molfile';
import { clearTurn } from '../chem/pi-orbitals';
import { haworthFaces } from '../chem/haworth';
import { structuresCopy } from '../chem/ring-views';
import { contactBond, endsAllene, possibleStereocentres, stereoAnchor } from '../chem/stereo';
import { sameConfigurations } from '../chem/shown-molecule';
import { times, turnX, turnZ, type M3 } from '../chem/perspective';
import { pushAll } from '../io/min-max';
import { sameCompound, sheetTurn, type PerspectiveHost } from './perspective';

/** Settings ▸ Structure Drawing: tilt a flat molecule as it is given π orbitals. */
export const piTiltPrefs = { on: true };

/** How far it leans back, in degrees: enough for the lobes to be read as standing on it, with the drawing still easy to read. */
export const PI_TILT = 30;

/** Whether a structure can be turned: it stays the same compound, or it would not, or nobody can tell, as the chemistry engine can't read it (or isn't running). */
export type TurnCheck = 'same' | 'changed' | 'unread';

/** Structures to tilt, and how far each turns; `checks`: what was found of each that could be, those that stay flat too. */
export interface PiTilt { turns: { ids: Set<number>; R: M3 }[]; checks: TurnCheck[] }

/**
 * How the structures that these π systems (the atoms of each) are in are to be tilted (applyTilt): each rotated on the page only as far
 * as its π atoms need to stand clear of each other's lobes, then leaned back. One that is in perspective already keeps
 * the view it was given, as a Haworth, Fischer or Newman projection does, and one that is all on a line (ethylene, an alkyne) has no plane to lean.
 */
export async function tiltForPi(doc: Doc, systems: readonly (readonly number[])[], smiles: Smiles): Promise<PiTilt> {
  const under = new Map<number, { all: Set<number>; own: number[] }>();
  for (const ids of systems) {
    const all = doc.fragmentOf(ids[0]), key = Math.min(...all), s = under.get(key);
    if (s) pushAll(s.own, ids); else under.set(key, { all, own: [...ids] });
  }
  const turns: PiTilt['turns'] = [];
  for (const { all, own } of under.values()) {
    if ([...all].some((id) => inPerspective(doc, id)) || own.every((id) => onLine(doc, id)) || isProjection(doc, all)) continue;
    const at = own.map((id) => { const [x, y] = spaceOf(doc.atoms.get(id)!); return { x, y }; });
    const z = clearTurn([at], 0.5 * doc.style.bondLength, 0.002);
    turns.push({ ids: all, R: times(turnX((-PI_TILT * Math.PI) / 180), turnZ((z * Math.PI) / 180)) });
  }
  const checks = await Promise.all(turns.map(({ ids, R }) => turnKeepsStereo(doc, ids, R, smiles)));
  return { turns: turns.filter((_, i) => checks[i] === 'same'), checks };
}

/** Tilt them, inside an edit. */
export function applyTilt(doc: Doc, tilt: PiTilt): void {
  for (const { ids, R } of tilt.turns) sheetTurn(doc, ids).apply(doc, R, true);
}

type Smiles = PerspectiveHost['smiles'];

/** The cosine of 14°: two bonds nearer than that to a straight line are too near for a stereocenter's or a double bond's sides to be clear. A bond at 165°, a step of the bond tool's, is clear. */
const STRAIGHT = Math.cos((14 * Math.PI) / 180);

/**
 * Whether a drawing's configurations are clear enough to tilt it at all. What the saved file and the R/S and E/Z labels say of
 * one that isn't can differ before a tilt and after it, so a structure stays as it is drawn with a stereo bond on a label
 * (CHMe) or on the end of an allene, or two bonds nearly in a straight line at a stereocenter with three drawn (with four, which
 * way round they go doesn't hang on it) or at a double bond with sides.
 */
export function clearlyDrawn(doc: Doc, atoms: Iterable<number>): boolean {
  for (const id of atoms) {
    const a = doc.atoms.get(id)!, bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !contactBond(b));
    const cumulated = bonds.filter((b) => b.order === 2).length > 1, stereo = bonds.some((b) => stereoAnchor(doc, b) === id);
    if (stereo && (a.label || endsAllene(doc, id))) return false;
    const center = bonds.length === 3 && (stereo || !!a.hDot);
    const ways = bonds.map((b) => {
      const far = b.a1 === id ? b.a2 : b.a1, n = doc.atoms.get(far)!, x = n.x - a.x, y = n.y - a.y, l = Math.hypot(x, y) || 1;
      // (a double bond with something on its other end too, and no allene's)
      return { x: x / l, y: y / l, sides: b.order === 2 && !cumulated && !endsAllene(doc, id) && (doc.adj.get(far) ?? []).length > 1 };
    });
    if (ways.some((p, i) => ways.some((q, j) => j < i && (center || p.sides || q.sides) && p.x * q.x + p.y * q.y < -STRAIGHT))) return false;
  }
  return true;
}

/**
 * Whether this structure, turned so, would still be the same compound, tried on a copy: the chemistry engine, which R and S,
 * E and Z, names and saved files go by, reads both drawings, so that no configuration changes, goes or appears. One that it
 * still reads but that is no longer drawn clearly doesn't count as kept (sameConfigurations), nor does any where one is unclear to begin with (clearlyDrawn).
 */
export async function turnKeepsStereo(doc: Doc, atoms: readonly number[] | ReadonlySet<number>, R: M3, smiles: Smiles): Promise<TurnCheck> {
  if (!clearlyDrawn(doc, atoms)) return 'changed';
  const was = structuresCopy(doc, atoms), copy = structuresCopy(doc, atoms), ids = [...copy.atoms.keys()];
  let unshown = 0;
  copy.edit('Turn', () => { unshown = sheetTurn(copy, ids).apply(copy, R, true); });
  if (unshown || !sameConfigurations(was, copy, ids)) return 'changed';
  // (with the hydrogens the turn drew to carry a wedge)
  const read = (d: Doc) => smiles(toMolfile(d, [...d.atoms.keys()]).molblock).catch(() => null);
  const [before, after] = await Promise.all([read(was), read(copy)]);
  if (!before || !after) return 'unread';
  return await sameCompound(before, after, smiles) ? 'same' : 'changed';
}

/** Why some molecules were not tilted, to tell the person, or null when all were. */
export function notTilted(checks: readonly TurnCheck[]): string | null {
  const flat = checks.filter((c) => c !== 'same');
  if (!flat.length) return null;
  const why = !flat.includes('unread') ? "a stereocenter or double bond might not read the same once tilted"
    : !flat.includes('changed') ? "the chemistry engine can't read the drawing, to check that it stays the same compound"
      : "they may not stay the same compounds";
  return `${checks.length === 1 ? 'The molecule was' : `${flat.length} of ${checks.length} molecules were`} not tilted: ${why}.`;
}

/** Whether a structure is drawn as a projection, which means what it does only as it lies on the page: a Haworth, Fischer or Newman projection. */
export function isProjection(doc: Doc, atoms: ReadonlySet<number>): boolean {
  if (haworthFaces(doc, atoms).length) return true;
  const L = doc.style.bondLength;
  // (a Newman projection's back carbon is a circle around its front one)
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'oval' || s.orb) continue;
    const x = (s.x1 + s.x2) / 2, y = (s.y1 + s.y2) / 2;
    for (const id of atoms) { const a = doc.atoms.get(id)!; if (Math.hypot(a.x - x, a.y - y) < 0.2 * L) return true; }
  }
  // (a Fischer projection's stereocenter is a cross of four plain bonds, along the page and up it)
  const crosses = [...atoms].filter((id) => {
    const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
    if (bonds.length !== 4 || bonds.some((b) => b.order !== 1 || b.display !== 'solid')) return false;
    const a = doc.atoms.get(id)!, ways = doc.neighbors(id).map((n) => Math.atan2(n.y - a.y, n.x - a.x) / (Math.PI / 2));
    return ways.every((w) => Math.abs(w - Math.round(w)) < 0.05) && new Set(ways.map((w) => (Math.round(w) + 4) % 4)).size === 4;
  });
  if (!crosses.length) return false;
  const centers = possibleStereocentres(doc, atoms);
  return crosses.some((id) => centers.has(id));
}

/** Whether an atom's bonds all lie along one line, so that they show no plane. */
function onLine(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id)!, [first, ...rest] = doc.neighbors(id).map((n) => ({ x: n.x - a.x, y: n.y - a.y }));
  return rest.every((d) => Math.abs(first.x * d.y - first.y * d.x) <= 0.1 * Math.hypot(first.x, first.y) * Math.hypot(d.x, d.y));
}
