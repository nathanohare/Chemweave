// The room that the lobes of orbitals take round an atom, so that its charge can be written beside them: a lobe stays
// where it belongs, and the charge moves.

import type { Doc, Shape } from '../model';
import type { Rect } from '../geom';

/** How far from its atom a charge is written at most, in label sizes. */
export const LOBE_REACH = 2.5;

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

/** The lobes near an atom, as boxes from it: those of the orbitals on it, and those of other atoms that reach it as the drawing is seen now. */
export interface LobeRoom { own: Rect[]; near: Rect[] }

/** The room that these lobes take round an atom. */
export function roomOf(doc: Doc, atom: { id: number; x: number; y: number }, lobes: readonly (Lobe & { on?: number })[]): LobeRoom {
  const out: LobeRoom = { own: [], near: [] }, reach = LOBE_REACH * doc.style.labelSize;
  for (const s of lobes) {
    if (s.on === atom.id) { for (const r of lobeRects(s, atom)) out.own.push(r); continue; }
    const from = s.on === undefined ? undefined : doc.atoms.get(s.on), half = Math.max(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1)) / 2 + reach;
    if (!from || Math.abs((s.x1 + s.x2) / 2 - atom.x) > half || Math.abs((s.y1 + s.y2) / 2 - atom.y) > half) continue;
    const dx = from.x - atom.x, dy = from.y - atom.y;
    for (const r of lobeRects(s, from)) {
      const b = { x1: r.x1 + dx, y1: r.y1 + dy, x2: r.x2 + dx, y2: r.y2 + dy };
      if (b.x1 < reach && b.x2 > -reach && b.y1 < reach && b.y2 > -reach) out.near.push(b);
    }
  }
  return out;
}

const kept = new WeakMap<Doc, { stamp: string; lobes: (Shape & { on: number })[] }>();

/** The room that the lobes to see in the drawing take round an atom. */
export function lobesOn(doc: Doc, atom: { id: number; x: number; y: number }): LobeRoom {
  let got = kept.get(doc);
  if (got?.stamp !== doc.stamp) {
    got = { stamp: doc.stamp, lobes: [] };
    for (const s of doc.shapes.values()) {
      if (!s.orb || s.kind !== 'geo' || s.pin?.on !== 'atom' || s.hidden || s.orb.pi?.mark || s.orb.pi?.sheet !== undefined || (s.lineWidth === 0 && !s.filled)) continue;
      got.lobes.push({ ...s, on: s.pin.ref[0] });
    }
    kept.set(doc, got);
  }
  return roomOf(doc, atom, got.lobes);
}
