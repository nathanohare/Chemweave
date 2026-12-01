// The dots of a radical that no symbol on the drawing shows. A radical read from a molfile, SMILES,
// CML or a ChemDraw file without its dot has nothing drawn for it, so the renderer draws its dots
// itself: one for a doublet, a pair for a carbene (singlet or triplet), on the open side of the
// atom, past its label. A dot, radical-ion sign or lone pair drawn by hand (or read from the file)
// beside the atom shows it instead, so the dots aren't drawn twice: drawing a dot by hand moves the
// radical's dot where the person wants it.

import type { Atom, Doc, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import { openDirection } from '../chem/orbitals';

/** Symbols that show an atom's unpaired or nonbonding electrons. */
const SHOWS_RADICAL = new Set(['Electron', 'RadicalCation', 'RadicalAnion', 'LonePair']);

/** The symbols beside an atom that show its radical: stuck to it, or (stuck to none) within most of a bond length. */
export function radicalSigns(doc: Doc, a: Atom): Shape[] {
  const L = doc.style.bondLength;
  const out: Shape[] = [];
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'symbol' || !SHOWS_RADICAL.has(s.symbol ?? '')) continue;
    if (s.pin ? s.pin.on === 'atom' && s.pin.ref[0] === a.id : Math.hypot((s.x1 + s.x2) / 2 - a.x, (s.y1 + s.y2) / 2 - a.y) < 0.8 * L) out.push(s);
  }
  return out;
}

/** The radius of a radical's dot, as an Electron symbol is drawn. */
export const RADICAL_DOT = 0.6;

/**
 * Where to draw an atom's radical dots (none when it has no radical, or a symbol shows it):
 * `boxes` are its label's boxes relative to the atom (none for an unlabelled atom), `size` its label size.
 */
export function radicalDotSpots(doc: Doc, a: Atom, boxes: readonly Rect[], size: number): Vec[] {
  if (!a.radical || a.multi || a.attach) return [];
  if (radicalSigns(doc, a).length) return [];
  const dirs: Vec[] = doc.neighbors(a.id).map((n) => ({ x: n.x - a.x, y: n.y - a.y }));
  // the label's run away from the atom counts as taken too (OH runs right, HO left)
  let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
  for (const b of boxes) { x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2); }
  const half = 0.4 * size;
  if (x2 > half * 1.5) dirs.push({ x: 1, y: 0 });
  if (x1 < -half * 1.5) dirs.push({ x: -1, y: 0 });
  const d = openDirection(dirs);
  // out past the label's edge along d (or past a bare atom's point), with a gap
  const exit = (lo: number, hi: number, v: number) => (v > 1e-9 ? hi / v : v < -1e-9 ? lo / v : Infinity);
  const t = boxes.length ? Math.max(0, Math.min(exit(x1, x2, d.x), exit(y1, y2, d.y))) : 0;
  const r = t + 0.25 * size + RADICAL_DOT;
  const c = { x: a.x + d.x * r, y: a.y + d.y * r };
  if (a.radical === 'doublet') return [c];
  // a carbene's two electrons side by side, across the way out
  const g = 1.6 * RADICAL_DOT * (a.s ?? 1);
  return [{ x: c.x - d.y * g, y: c.y + d.x * g }, { x: c.x + d.y * g, y: c.y - d.x * g }];
}
