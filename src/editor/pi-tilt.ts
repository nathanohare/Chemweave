// A flat molecule seen a little from above once it is given π orbitals. Lobes stand at right angles to the plane the
// molecule is drawn in, straight at the reader, so on a flat drawing no direction on the page is quite true to them.

import type { Doc } from '../model';
import { spaceOf } from '../chem/atom-place';
import { inPerspective } from '../chem/atom-frame';
import { clearTurn } from '../chem/pi-orbitals';
import { times, turnX, turnZ } from '../chem/perspective';
import { pushAll } from '../io/min-max';
import { sheetTurn } from './perspective';

/** Settings ▸ Structure Drawing: tilt a flat molecule as it is given π orbitals. */
export const piTiltPrefs = { on: true };

/** How far it leans back, in degrees: enough for the lobes to be read as standing on it, with the drawing still easy to read. */
export const PI_TILT = 30;

/**
 * Tilt the structures that these π systems (the atoms of each) are in, inside an edit: each rotated on the page only as far
 * as its π atoms need to stand clear of each other's lobes, then leaned back. One that is in perspective already keeps
 * the view it was given, and one that is all on a line (ethylene, an alkyne) has no plane to lean. Returns how many were tilted.
 */
export function tiltForPi(doc: Doc, systems: readonly (readonly number[])[]): number {
  const under = new Map<number, { all: Set<number>; own: number[] }>();
  for (const ids of systems) {
    const all = doc.fragmentOf(ids[0]), key = Math.min(...all), s = under.get(key);
    if (s) pushAll(s.own, ids); else under.set(key, { all, own: [...ids] });
  }
  let n = 0;
  for (const { all, own } of under.values()) {
    if ([...all].some((id) => inPerspective(doc, id)) || own.every((id) => onLine(doc, id))) continue;
    const at = own.map((id) => { const [x, y] = spaceOf(doc.atoms.get(id)!); return { x, y }; });
    const z = clearTurn([at], 0.5 * doc.style.bondLength, 0.002);
    sheetTurn(doc, all).apply(doc, times(turnX((-PI_TILT * Math.PI) / 180), turnZ((z * Math.PI) / 180)), true);
    n++;
  }
  return n;
}

/** Whether an atom's bonds all lie along one line, so that they show no plane. */
function onLine(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id)!, [first, ...rest] = doc.neighbors(id).map((n) => ({ x: n.x - a.x, y: n.y - a.y }));
  return rest.every((d) => Math.abs(first.x * d.y - first.y * d.x) <= 0.1 * Math.hypot(first.x, first.y) * Math.hypot(d.x, d.y));
}
