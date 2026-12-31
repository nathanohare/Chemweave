// A whole group resized by the handles on its box, as in PowerPoint: every member keeps its place in
// the group and grows or shrinks with it, while text keeps its size and lines their width. A group
// with something that only makes sense in proportion (a structure, an orbital, a diagram) keeps its
// proportions and is sized as Scale sizes it (Editor.scaleSelection).

import { isDataFrame, type Arrow, type Caption, type Doc, type Shape } from '../model';
import { isOrbitalPart } from '../chem/orbitals';
import { add, dot, sub, turnAbout, type Rect, type Vec } from '../geom';
import { bezFrom } from '../arrow-path';
import { bezPoints, type Handle, type HandleId } from '../objects';
import type { Selection } from './arrange';

/** How a group may be sized: by its corners only, always in proportion; with a corner in proportion; or freely. */
export type GroupSizing = 'rigid' | 'even' | 'free';

export function groupSizing(doc: Doc, sel: Selection): GroupSizing {
  if (sel.atoms.size) return 'rigid';
  let even = false;
  for (const id of sel.shapes) {
    const s = doc.shapes.get(id);
    if (!s) continue;
    if (s.kind === 'symbol' || s.kind === 'table' || s.kind === 'ring' || s.poly || s.picture || s.cdObject || isOrbitalPart(s) || isDataFrame(s)) return 'rigid';
    // (a picture's corner keeps its proportions on its own too)
    if (s.kind === 'picture') even = true;
  }
  return even ? 'even' : 'free';
}

/** The handles on a group's box: its corners, and the middles of its edges when it can be stretched. */
export function groupHandles(grp: number, b: Rect, sizing: GroupSizing): Handle[] {
  const h = (which: HandleId, x: number, y: number): Handle => ({ kind: 'group', id: grp, which, at: { x, y } });
  const mx = (b.x1 + b.x2) / 2, my = (b.y1 + b.y2) / 2;
  const corners = [h('nw', b.x1, b.y1), h('ne', b.x2, b.y1), h('se', b.x2, b.y2), h('sw', b.x1, b.y2)];
  return sizing === 'rigid' ? corners : [...corners, h('n', mx, b.y1), h('e', b.x2, my), h('s', mx, b.y2), h('w', b.x1, my)];
}

/** The least a side of a group shrinks to, in points. */
const LEAST = 6;

/**
 * How much a handle pulled by `pull` sizes a group's box, and the point that stays where it is: the
 * side or corner across from the handle, or the middle (`centre`). `keep`: a corner keeps the proportions.
 */
export function groupPull(b: Rect, which: HandleId, pull: Vec, keep: boolean, centre: boolean): { fx: number; fy: number; about: Vec } {
  const w = which.includes('w'), e = which.includes('e'), n = which.includes('n'), s = which.includes('s');
  const mid = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
  const about = { x: centre || !(w || e) ? mid.x : w ? b.x2 : b.x1, y: centre || !(n || s) ? mid.y : n ? b.y2 : b.y1 };
  const from = sub({ x: w ? b.x1 : e ? b.x2 : mid.x, y: n ? b.y1 : s ? b.y2 : mid.y }, about);
  const to = add(from, pull);
  // (never turned inside out, and never so small that it can't be picked again)
  const least = (len: number) => Math.min(1, LEAST / Math.max(len, 1e-9));
  const lx = least(b.x2 - b.x1), ly = least(b.y2 - b.y1);
  const fx = Math.abs(from.x) > 1e-6 ? Math.max(lx, to.x / from.x) : 1, fy = Math.abs(from.y) > 1e-6 ? Math.max(ly, to.y / from.y) : 1;
  if (!keep || !(w || e) || !(n || s)) return { fx, fy, about };
  // (along the diagonal, so the corner stays as near the pointer as it can)
  const f = Math.max(Math.min(lx, ly), dot(to, from) / Math.max(dot(from, from), 1e-9));
  return { fx: f, fy: f, about };
}

/** Turned about a quarter turn: what is across on the page is up and down on the thing itself (as PowerPoint sizes it). */
const onSide = (rot: number | undefined): boolean => { const q = ((rot ?? 0) % 180 + 180) % 180; return q >= 45 && q < 135; };

/** Stretch a group's arrows and shapes, inside an edit (its text: placeGroupText). */
export function stretchGroup(doc: Doc, sel: Selection, fx: number, fy: number, about: Vec): void {
  const at = (p: Vec): Vec => ({ x: about.x + (p.x - about.x) * fx, y: about.y + (p.y - about.y) * fy });
  // (arrows first: an end stuck to a shape's connection point then goes with the shape)
  for (const id of sel.arrows) {
    const r = doc.arrows.get(id);
    if (!r) continue;
    const patch: Partial<Arrow> = { tail: at(r.tail), head: at(r.head) }, bez = bezPoints(r);
    // (an end on a shape that isn't in the group comes loose from it, as when the group is moved)
    if (r.from && !sel.shapes.has(r.from.shape)) patch.from = undefined;
    if (r.to && !sel.shapes.has(r.to.shape)) patch.to = undefined;
    if (bez) patch.bez = bezFrom(patch.tail!, patch.head!, bez.map(at));
    doc.updateArrow(id, patch);
  }
  for (const id of sel.shapes) {
    const s = doc.shapes.get(id);
    if (!s) continue;
    if (s.kind === 'line' || s.kind === 'bracket') {
      const p = at({ x: s.x1, y: s.y1 }), q = at({ x: s.x2, y: s.y2 });
      doc.updateShape(id, { x1: p.x, y1: p.y, x2: q.x, y2: q.y });
      continue;
    }
    const mid = at({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }), side = onSide(s.rot);
    const w = (s.x2 - s.x1) * (side ? fy : fx), h = (s.y2 - s.y1) * (side ? fx : fy);
    const patch: Partial<Shape> = { x1: mid.x - w / 2, y1: mid.y - h / 2, x2: mid.x + w / 2, y2: mid.y + h / 2 };
    // (a rounded box's corners keep their part of its shorter side)
    const short = Math.min(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1));
    if ((s.radius !== undefined || s.rounded) && short > 0) patch.radius = (s.radius ?? 6 * doc.style.lineWidth) * Math.min(Math.abs(w), Math.abs(h)) / short;
    doc.updateShape(id, patch);
  }
}

/** A text box of a group as it was when the drag began, and its frame (before it is turned). */
export interface GroupText { c: Caption; frame: Rect }

const middle = (c: Pick<Caption, 'x' | 'y' | 'rot'>, f: Rect): Vec => turnAbout({ x: (f.x1 + f.x2) / 2, y: (f.y1 + f.y2) / 2 }, c, c.rot ?? 0);

/**
 * Put a group's text where it goes, inside an edit: the middle of each box moves with the group, a
 * box that wraps its text (or has a height of its own) grows and shrinks with it, and the letters keep their size.
 */
export function placeGroupText(doc: Doc, texts: GroupText[], fx: number, fy: number, about: Vec, frameOf: (c: Caption) => Rect): void {
  for (const { c, frame } of texts) {
    const side = onSide(c.rot), m = middle(c, frame);
    const patch: Partial<Caption> = { x: c.x, y: c.y };
    // (the margins of a box from PowerPoint keep their size: its whole width goes with the group)
    const room = c.inBox ? c.inBox.l + c.inBox.r : 0;
    if (c.wrap !== undefined) patch.wrap = Math.max(12, (c.wrap + room) * (side ? fy : fx) - room);
    if (c.boxH !== undefined) patch.boxH = Math.max(6, c.boxH * (side ? fx : fy));
    doc.updateCaption(c.id, patch);
    // (from where it is now: text in the middle or at the bottom of its box went with the new height)
    const now = doc.captions.get(c.id)!, got = middle(now, frameOf(now));
    doc.updateCaption(c.id, { x: now.x + about.x + (m.x - about.x) * fx - got.x, y: now.y + about.y + (m.y - about.y) * fy - got.y });
  }
}
