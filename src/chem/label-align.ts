// An atom label's alignment, as one choice (Style panel ▸ Label alignment, and the text Align
// commands with labels selected): Auto, Left, Center or Right. ChemDraw's Above and Below are the
// one Center choice here: the label stacked on the atom, toward its open side.

import type { Atom, Doc } from '../model';
import type { Measure } from '../editor/arrange';
import { passParam, rectContains, rectsOverlap, type Rect } from '../geom';
import { ringsAmong } from './aromatic';
import { tokenize } from './labels';

export type LabelAlign = 'auto' | 'left' | 'center' | 'right';

/** How the label lines up now. Left is a label that runs to the right of the atom (OMe). */
export function labelAlignment(a: Atom): LabelAlign {
  if (a.stacked || a.centred) return 'center';
  return a.just === 'right' ? 'left' : a.just === 'left' ? 'right' : 'auto';
}

/**
 * Roughly where the lines of a label stacked below its atom go: lined up on the atom symbol's
 * left edge, one line per piece after the symbol (the H3 of NH3, the Me of NMe).
 */
function stackedBelowBox(doc: Doc, a: Atom): Rect {
  const size = doc.style.labelSize;
  const tail = tokenize(a.label ?? '').slice(1);
  const lines = Math.max(1, tail.length);
  const wide = Math.max(1, ...tail.map((t) => t.text.length + (t.count > 1 ? String(t.count).length : 0)));
  const x1 = a.x - size * 0.35;
  return { x1, y1: a.y + size * 0.5, x2: x1 + wide * size * 0.65, y2: a.y + size * (lines + 0.5) };
}

/** Whether a point is inside a polygon (even-odd rule). */
function insidePolygon(p: { x: number; y: number }, pts: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Whether a label stacked below this atom would run into something: another atom or its label,
 * a bond, a text box, or the inside of a ring.
 */
function belowIsBlocked(doc: Doc, a: Atom, m?: Measure): boolean {
  const box = stackedBelowBox(doc, a);
  const near = 3 * doc.style.bondLength;
  const close = (p: { x: number; y: number }) => Math.abs(p.x - a.x) < near && Math.abs(p.y - a.y) < near;
  for (const o of doc.atoms.values()) {
    if (o.id === a.id || !close(o)) continue;
    if (rectContains(box, o)) return true;
    if (m && (o.label || o.z !== 6) && m.atomBoxes(o).some((r) => rectsOverlap(r, box))) return true;
  }
  const nearBonds: number[] = [];
  for (const b of doc.bonds.values()) {
    const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    if (!p || !q || (!close(p) && !close(q))) continue;
    nearBonds.push(b.id);
    if (b.a1 === a.id || b.a2 === a.id) continue;
    if (passParam(p, q, box) > 0) return true;
  }
  for (const c of doc.captions.values()) {
    if (!close(c)) continue;
    if (m ? rectsOverlap(m.captionBox(c), box) : rectContains(box, c)) return true;
  }
  const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  if (!nearBonds.length) return false;
  for (const ring of ringsAmong(doc, nearBonds)) {
    const pts = ring.map((id) => doc.atoms.get(id)).filter((p): p is Atom => !!p);
    if (pts.length === ring.length && insidePolygon(mid, pts)) return true;
  }
  return false;
}

/** The change to an atom that lines its label up this way. */
export function labelAlignPatch(doc: Doc, a: Atom, v: LabelAlign, m?: Measure): Partial<Atom> {
  const plain = { centred: undefined, stacked: undefined };
  if (v === 'auto') return { just: 'auto', ...plain };
  if (v === 'left') return { just: 'right', ...plain };
  if (v === 'right') return { just: 'left', ...plain };
  // stacked away from the bonds: below an atom whose bonds go up (an N at a ring's foot), above
  // one whose bonds go down; with no bond going up or down (a lone atom, the NH2 of methylamine
  // drawn level) below, unless something is in the way there (another bond, a label, the inside
  // of a ring)
  let dy = 0;
  for (const n of doc.neighbors(a.id)) dy += n.y - a.y;
  const stacked = dy < -1e-6 ? 'down' : dy > 1e-6 ? 'up' : belowIsBlocked(doc, a, m) ? 'up' : 'down';
  return { just: 'auto', centred: true, stacked };
}
