// The room that the lobes of orbitals take round an atom, so that its charge can be written beside them: a lobe stays
// where it belongs, and the charge moves.

import type { Doc, Shape } from '../model';
import type { Rect } from '../geom';

type Lobe = Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2' | 'rot'>;

/** A lobe as boxes from its point, the end nearer its atom, to its round end; from the atom. */
export function lobeRects(s: Lobe, atom: { x: number; y: number }): Rect[] {
  const x = (s.x1 + s.x2) / 2 - atom.x, y = (s.y1 + s.y2) / 2 - atom.y, a = Math.abs(s.x2 - s.x1) / 2, b = Math.abs(s.y2 - s.y1) / 2, r = ((s.rot ?? 0) * Math.PI) / 180;
  const ax = -Math.sin(r) * b, ay = Math.cos(r) * b, out = ax * x + ay * y < 0 ? -1 : 1;
  // (as wide as it gets two thirds of the way out: design/geo.ts ORBITAL_LOBE)
  return [0.1, 0.3, 0.5, 0.65, 0.8, 0.95].map((t) => {
    const u = out * (2 * t - 1), mx = x + ax * u, my = y + ay * u, half = t < 0.65 ? (a * t) / 0.65 : a * Math.sqrt(1 - ((t - 0.65) / 0.4) ** 2);
    return { x1: mx - half, y1: my - half, x2: mx + half, y2: my + half };
  });
}

const kept = new WeakMap<Doc, { stamp: string; on: Map<number, Shape[]> }>();

/** The lobes to see on an atom, from it. */
export function lobesOn(doc: Doc, atom: { id: number; x: number; y: number }): Rect[] {
  let got = kept.get(doc);
  if (got?.stamp !== doc.stamp) {
    got = { stamp: doc.stamp, on: new Map() };
    for (const s of doc.shapes.values()) {
      if (!s.orb || s.kind !== 'geo' || s.pin?.on !== 'atom' || s.hidden || s.orb.pi?.mark || s.orb.pi?.sheet !== undefined || (s.lineWidth === 0 && !s.filled)) continue;
      const l = got.on.get(s.pin.ref[0]);
      if (l) l.push(s); else got.on.set(s.pin.ref[0], [s]);
    }
    kept.set(doc, got);
  }
  return (got.on.get(atom.id) ?? []).flatMap((s) => lobeRects(s, atom));
}
