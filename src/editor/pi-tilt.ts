// A flat molecule seen a little from above once it is given π orbitals. Lobes stand at right angles to the plane the
// molecule is drawn in, straight at the reader, so on a flat drawing no direction on the page is quite true to them.

import type { Doc } from '../model';
import { spaceOf } from '../chem/atom-place';
import { inPerspective } from '../chem/atom-frame';
import { clearTurn } from '../chem/pi-orbitals';
import { haworthFaces } from '../chem/haworth';
import { structuresCopy } from '../chem/ring-views';
import { possibleStereocentres } from '../chem/stereo';
import { sameConfigurations } from '../chem/shown-molecule';
import { times, turnX, turnZ, type M3 } from '../chem/perspective';
import { pushAll } from '../io/min-max';
import { sheetTurn } from './perspective';

/** Settings ▸ Structure Drawing: tilt a flat molecule as it is given π orbitals. */
export const piTiltPrefs = { on: true };

/** How far it leans back, in degrees: enough for the lobes to be read as standing on it, with the drawing still easy to read. */
export const PI_TILT = 30;

/**
 * Tilt the structures that these π systems (the atoms of each) are in, inside an edit: each rotated on the page only as far
 * as its π atoms need to stand clear of each other's lobes, then leaned back. One that is in perspective already keeps
 * the view it was given, as a Haworth, Fischer or Newman projection does, and one that is all on a line (ethylene, an alkyne) has no plane to lean.
 * Returns how many had to stay flat: leaned back, they would no longer show each stereocenter and double bond as drawn.
 */
export function tiltForPi(doc: Doc, systems: readonly (readonly number[])[]): number {
  const under = new Map<number, { all: Set<number>; own: number[] }>();
  for (const ids of systems) {
    const all = doc.fragmentOf(ids[0]), key = Math.min(...all), s = under.get(key);
    if (s) pushAll(s.own, ids); else under.set(key, { all, own: [...ids] });
  }
  let left = 0;
  for (const { all, own } of under.values()) {
    if ([...all].some((id) => inPerspective(doc, id)) || own.every((id) => onLine(doc, id)) || isProjection(doc, all)) continue;
    const at = own.map((id) => { const [x, y] = spaceOf(doc.atoms.get(id)!); return { x, y }; });
    const z = clearTurn([at], 0.5 * doc.style.bondLength, 0.002);
    const R = times(turnX((-PI_TILT * Math.PI) / 180), turnZ((z * Math.PI) / 180));
    if (turnKeepsStereo(doc, all, R)) sheetTurn(doc, all).apply(doc, R, true); else left++;
  }
  return left;
}

/** Whether this structure, turned so, would still show each stereocenter and double bond as it does now: tried on a copy. */
export function turnKeepsStereo(doc: Doc, atoms: Iterable<number>, R: M3): boolean {
  const copy = structuresCopy(doc, atoms), ids = [...copy.atoms.keys()];
  let unshown = 0;
  copy.edit('Turn', () => { unshown = sheetTurn(copy, ids).apply(copy, R, true); });
  return !unshown && sameConfigurations(doc, copy, ids);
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
