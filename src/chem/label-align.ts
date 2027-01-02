// An atom label's alignment, as one choice (Style panel ▸ Label alignment, and the text Align
// commands with labels selected): Auto, Left, Center or Right. ChemDraw's Above and Below are the
// one Center choice here: the label stacked on the atom, toward its open side.

import type { Atom, Doc } from '../model';
import type { Measure } from '../editor/arrange';
import { passParam, rectContains, rectsOverlap, type Rect, inPolygon } from '../geom';
import { ringsAmong } from './aromatic';
import { turnsEnds } from './label-ends';
import { subscriptFormula } from './lab-calc';
import { tokenize } from './labels';
import { plainMeasure } from './reaction';

export type LabelAlign = 'auto' | 'left' | 'center' | 'right';

/** How the label lines up now. Left is a label that runs to the right of the atom (OMe). */
export function labelAlignment(a: Atom): LabelAlign {
  if (a.stacked || a.centred) return 'center';
  return a.just === 'right' ? 'left' : a.just === 'left' ? 'right' : 'auto';
}

/**
 * Roughly where the lines of a label stacked below (or above) its atom go: lined up on the atom
 * symbol's left edge, one line per piece after the symbol (the H3 of NH3, the Me of NMe).
 */
function stackedBox(doc: Doc, a: Atom, side: 'up' | 'down'): Rect {
  const size = doc.style.labelSize * (a.s ?? 1);
  const tail = tokenize(a.label ?? '').slice(1);
  const lines = Math.max(1, tail.length);
  const wide = Math.max(1, ...tail.map((t) => t.text.length + (t.count > 1 ? String(t.count).length : 0)));
  const x1 = a.x - size * 0.35, x2 = x1 + wide * size * 0.65;
  return side === 'down' ? { x1, y1: a.y + size * 0.5, x2, y2: a.y + size * (lines + 0.5) } : { x1, y1: a.y - size * (lines + 0.5), x2, y2: a.y - size * 0.5 };
}

/**
 * How many things a label stacked on this side of its atom would run into: other atoms and their
 * labels, bonds, text boxes, and the inside of a ring.
 */
function conflicts(doc: Doc, a: Atom, m: Measure, side: 'up' | 'down'): number {
  const box = stackedBox(doc, a, side);
  const near = 3 * doc.style.bondLength;
  const close = (p: { x: number; y: number }) => Math.abs(p.x - a.x) < near && Math.abs(p.y - a.y) < near;
  let n = 0;
  for (const o of doc.atoms.values()) {
    if (o.id === a.id || !close(o)) continue;
    if (rectContains(box, o) || ((o.label || o.z !== 6) && m.atomBoxes(o).some((r) => rectsOverlap(r, box)))) n++;
  }
  const nearBonds: number[] = [];
  for (const b of doc.bonds.values()) {
    const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    if (!p || !q || (!close(p) && !close(q))) continue;
    nearBonds.push(b.id);
    if (b.a1 !== a.id && b.a2 !== a.id && passParam(p, q, box) > 0) n++;
  }
  for (const c of doc.captions.values()) if (close(c) && rectsOverlap(m.captionBox(c), box)) n++;
  const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  if (nearBonds.length && ringsAmong(doc, nearBonds).some((ring) => {
    const pts = ring.map((id) => doc.atoms.get(id)).filter((p): p is Atom => !!p);
    return pts.length === ring.length && inPolygon(mid, pts);
  })) n++;
  return n;
}

/** Line labels up, inside the step. Returns what to tell the person, if any can't be without the bonds at its ends changing places. */
export function alignLabels(doc: Doc, atoms: readonly Atom[], v: LabelAlign): string | null {
  const stay = atoms.filter((a) => { const to = labelAlignPatch(doc, a, v); doc.updateAtom(a.id, to); return !Object.keys(to).length || (v === 'auto' && to.just !== 'auto' && !a.centred && !a.stacked); });
  if (!stay.length) return null;
  return stay.length === 1 ? `${subscriptFormula(stay[0].label!)} keeps its alignment: the other way round, its two bonds would trade ends and make another molecule.`
    : `${stay.length} labels keep their alignment: the other way round, their two bonds would trade ends and make another molecule.`;
}

/**
 * The change to an atom that lines its label up this way. Labels and text boxes are measured the
 * same way wherever it is asked for (Style panel ▸ Label alignment, Home ▸ Center).
 */
export function labelAlignPatch(doc: Doc, a: Atom, v: LabelAlign, m: Measure = plainMeasure(doc)): Partial<Atom> {
  const plain = { centred: undefined, stacked: undefined };
  // (a label between two bonds keeps which end each is at, so CONH there is not lined up as HNOC, another molecule)
  if (v === 'auto') return { just: turnsEnds(doc, a, { just: 'auto', ...plain }) ? a.just : 'auto', ...plain };
  if (v !== 'center') { const to = { just: v === 'left' ? 'right' as const : 'left' as const, ...plain }; return turnsEnds(doc, a, to) ? {} : to; }
  // stacked away from the bonds: below an atom whose bonds go up (an N at a ring's foot), above
  // one whose bonds go down; with no bond going up or down (a lone atom, the NH2 of methylamine
  // drawn level) below, unless something is in the way there (another bond, a label, the inside
  // of a ring) and less is in the way above
  let dy = 0;
  for (const n of doc.neighbors(a.id)) dy += n.y - a.y;
  let stacked: 'up' | 'down' = dy < -1e-6 ? 'down' : 'up';
  if (Math.abs(dy) <= 1e-6) {
    const below = conflicts(doc, a, m, 'down');
    stacked = below > 0 && conflicts(doc, a, m, 'up') < below ? 'up' : 'down';
  }
  return { just: 'auto', centred: true, stacked };
}
