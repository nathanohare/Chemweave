// Lining things up: align and distribute the selected objects, and flip or rotate the
// selection. Each structure, caption, arrow and shape counts as one object; only the selected
// part of a structure moves.

import { arialWidth } from '../text-metrics';
import { Doc, Atom, Caption, Bond, Arrow, Shape, flipsFreely, turnsFreely } from '../model';
import { Vec, Rect, add, sub, normDegrees } from '../geom';
import { isOrbitalPart } from '../chem/orbitals';
import { maxOf, minOf } from '../io/min-max';
import { movedByHand, putThere } from '../chem/pi-labels';
import { mapArrowPins, mapCurve, mapPin, pointShape, shapeAxis, shiftArrowPins, shiftPin } from '../chem/pins';
import { arrowPoints, boxOf, shapeBox, unionRect, turnsIn } from '../objects';
import { frameMembers } from './frames';
import { keepLabelEnds } from '../chem/label-ends';
import { atomStereoText, bondStereoText, placedStereoText } from '../chem/stereo';
import { alignPoint, focalDefault, focalPoint, type AlignBy } from '../chem/focal';
// (design/diagrams imports this file too: only its functions are used here, when called, so the
// cycle is harmless)
import { diagramContents } from '../design/diagrams';
import { addStructureParts } from './compound-parts';
import type { Ink } from '../chem/label-ink';
import { dropChairDepths, giveChairDepths, shapedChairs, type ShapedChairs } from '../chem/ring-views';
import { joinedByBrackets, repeatBracketsOf } from '../chem/move-structure';
import { nudgeOver } from '../chem/atom-place';

export interface Selection {
  atoms: Set<number>;
  bonds: Set<number>;
  captions: Set<number>;
  arrows: Set<number>;
  shapes: Set<number>;
}

/** How big things are on the page: label boxes round atoms, and caption boxes. */
export interface Measure {
  atomBoxes(a: Atom): Rect[];
  /** The outlines of an atom's label's letters as drawn, in the order of its boxes (without them, they are taken to fill the boxes). */
  atomInk?(a: Atom): Ink[];
  /** Which side a double bond's second line is drawn on (+1 right of a1→a2 on screen, −1 left, 0 centred), as drawn. */
  bondSide?(b: Bond): number;
  captionBox(c: Caption): Rect;
}

/**
 * `m`, remembering each atom's label boxes and each caption's box (by the atom or caption as it is
 * now), for one pass over a drawing that measures the same things many times (reading a file: every
 * frame and every tied caption looks at every structure). Only while atoms, bonds and captions are
 * not changed: a changed atom or caption is a new object and is measured again, but an atom's label
 * also depends on its bonds.
 */
export function rememberingMeasure(m: Measure): Measure {
  const atoms = new WeakMap<Atom, Rect[]>();
  const caps = new WeakMap<Caption, Rect>();
  return {
    atomBoxes(a) {
      let got = atoms.get(a);
      if (!got) atoms.set(a, (got = m.atomBoxes(a)));
      return got;
    },
    ...(m.atomInk ? { atomInk: (a: Atom) => m.atomInk!(a) } : {}),
    ...(m.bondSide ? { bondSide: (b: Bond) => m.bondSide!(b) } : {}),
    captionBox(c) {
      let got = caps.get(c);
      if (!got) caps.set(c, (got = m.captionBox(c)));
      return got;
    },
  };
}

/** Positions only (labels and text ignored); good enough for tests and very large selections. */
export const POINTS: Measure = {
  atomBoxes: () => [],
  captionBox: (c) => ({ x1: c.x, y1: c.y, x2: c.x, y2: c.y }),
};

export interface Unit {
  atoms: number[];
  captions: number[];
  arrows: number[];
  shapes: number[];
  box: Rect;
  /**
   * Where a structure lines up with others when centering: its focal point (chem/focal.ts), when it
   * has one of its own (or the Largest ring preference gives it one). The middle of `box` otherwise.
   */
  focus?: Vec;
  /**
   * The structure (or one in the group or frame) has a focal point marked on its atoms by hand, not
   * only one the Largest ring preference gives it. Distribute on Automatic goes by this.
   */
  own?: boolean;
}

/** The point of a unit that centers: its focal point, or the middle of its box. */
export const focusOf = (u: Unit): Vec => u.focus ?? { x: (u.box.x1 + u.box.x2) / 2, y: (u.box.y1 + u.box.y2) / 2 };

/** A structure's unit: its atoms, box and focal point. */
function atomUnit(doc: Doc, atoms: number[], box: Rect): Unit {
  const f = alignPoint(doc, atoms, { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }, focalDefault());
  return { atoms, captions: [], arrows: [], shapes: [], box, ...(f ? { focus: f } : {}), ...(focalPoint(doc, atoms) ? { own: true } : {}) };
}

/**
 * A frame's focal point: the one marked by hand on the structures it holds, so Distribute on
 * Automatic spaces the frame by it (not by the frame's box). A frame with none marked keeps
 * lining up by its box, as before.
 */
function frameFocus(doc: Doc, atoms: number[], box: Rect): Pick<Unit, 'focus' | 'own'> {
  if (!focalPoint(doc, atoms)) return {};
  const f = alignPoint(doc, atoms, { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }, focalDefault());
  return f ? { focus: f, own: true } : { own: true };
}

/**
 * The focal point of two units joined into one (a group, or frames nested by hand): a hand-set one
 * beats one the Largest ring preference gives, so the joined unit is spaced by the point that
 * made it count as marked.
 */
function ownFocus(a: Pick<Unit, 'focus' | 'own'>, b: Pick<Unit, 'focus' | 'own'>): Pick<Unit, 'focus' | 'own'> {
  const pick = a.own || !b.own ? (a.focus ? a : b) : b;
  // (a hand-set unit is never given another's ring-only point)
  const focus = (a.own || b.own) && !pick.own ? undefined : pick.focus;
  return { ...(focus ? { focus } : {}), ...(a.own || b.own ? { own: true } : {}) };
}

export type Align = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** The selection as separate objects: one per structure, caption, arrow and shape. */
export function pieces(doc: Doc, sel: Selection, m: Measure): Unit[] {
  const out: Unit[] = [];
  const seen = new Set<number>();
  // a frame that follows its contents is one object with them (as when dragged)
  const carried = { atoms: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
  const keys = ['atoms', 'captions', 'arrows', 'shapes'] as const;
  let framed: Unit[] = [];
  for (const id of sel.shapes) {
    const s = doc.shapes.get(id);
    if (!s || !carriesContents(s) || carried.shapes.has(id)) continue;
    const mem = heldBy(doc, s);
    let u: Unit = { atoms: [...mem.atoms], captions: [...mem.captions], arrows: [...mem.arrows], shapes: [id, ...mem.shapes], box: shapeBox(s), ...frameFocus(doc, [...mem.atoms], shapeBox(s)) };
    // a frame round some of another's contents (one nested in another by hand) is one object with
    // it, so what they share moves once
    const shares = (v: Unit) => keys.some((k) => { const mine = new Set(u[k]); return v[k].some((x) => mine.has(x)); });
    for (const v of framed.filter(shares)) {
      const has = { atoms: new Set(u.atoms), captions: new Set(u.captions), arrows: new Set(u.arrows), shapes: new Set(u.shapes) };
      u = {
        atoms: [...u.atoms, ...v.atoms.filter((x) => !has.atoms.has(x))], captions: [...u.captions, ...v.captions.filter((x) => !has.captions.has(x))],
        arrows: [...u.arrows, ...v.arrows.filter((x) => !has.arrows.has(x))], shapes: [...u.shapes, ...v.shapes.filter((x) => !has.shapes.has(x))],
        box: unionRect(u.box, v.box),
        ...ownFocus(u, v),
      };
      framed = framed.filter((x) => x !== v);
    }
    framed.push(u);
    for (const k of keys) for (const x of u[k]) carried[k].add(x);
  }
  out.push(...framed);
  for (const id of carried.atoms) seen.add(id);
  for (const id of sel.atoms) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    // the selected atoms of this structure
    const atoms: number[] = [];
    const stack = [id];
    seen.add(id);
    // the point at a hapto ligand's middle, left out of the selection, still joins the ligand to
    // its metal when its ring's atoms and the metal are selected (the point itself stays put)
    const bridge = (c: number) => {
      const pt = doc.atoms.get(c);
      if (!pt?.multi?.length || !pt.multi.every((x) => sel.atoms.has(x))) return;
      const metals = doc.neighbors(c).filter((n) => !pt.multi!.includes(n.id));
      if (!metals.length || !metals.every((n) => sel.atoms.has(n.id))) return;
      for (const x of [...pt.multi, ...metals.map((n) => n.id)]) if (!seen.has(x) && doc.atoms.has(x)) { seen.add(x); stack.push(x); }
    };
    while (stack.length) {
      const a = stack.pop()!;
      atoms.push(a);
      for (const n of doc.neighbors(a)) {
        if (sel.atoms.has(n.id)) { if (!seen.has(n.id)) { seen.add(n.id); stack.push(n.id); } } else if (n.multi?.length) bridge(n.id);
      }
      // a hapto (η) ligand is joined to its metal through the point at its middle, which holds its
      // atoms only by name, not by a bond: the point and its ring's atoms stay one structure
      for (const n of [...(doc.atoms.get(a)?.multi ?? []), ...(doc.centresOf.get(a) ?? [])]) {
        if (sel.atoms.has(n)) { if (!seen.has(n) && doc.atoms.has(n)) { seen.add(n); stack.push(n); } } else bridge(n);
      }
    }
    out.push(atomUnit(doc, atoms, atomsBox(doc, atoms, m)));
  }
  for (const id of sel.captions) { const c = doc.captions.get(id); if (c && !carried.captions.has(id)) out.push({ atoms: [], captions: [id], arrows: [], shapes: [], box: m.captionBox(c) }); }
  for (const id of sel.arrows) { const r = doc.arrows.get(id); if (r && !carried.arrows.has(id)) out.push({ atoms: [], captions: [], arrows: [id], shapes: [], box: boxOf(arrowPoints(r, 24, turnsIn(doc.shapes))) }); }
  for (const id of sel.shapes) { const s = doc.shapes.get(id); if (s && !carried.shapes.has(id)) out.push({ atoms: [], captions: [], arrows: [], shapes: [id], box: shapeBox(s) }); }
  return out;
}

/**
 * The things to line up, space out, wrap or keep clear of each other: as pieces, with each structure's
 * repeat brackets one object with it, picked or not. Moved on their own, or left where they were, they
 * would enclose other atoms, and the structure would be another compound (chem/move-structure.ts). Structures
 * in one pair of brackets (a salt's two ions) are one thing with it.
 */
export function units(doc: Doc, sel: Selection, m: Measure): Unit[] {
  let us = pieces(doc, sel, m);
  const to = joinedByBrackets(doc, us.map((u) => u.atoms));
  if (to.some((k, i) => k !== i)) {
    us.forEach((u, i) => { if (to[i] !== i) joinUnit(us[to[i]], u); });
    us = us.filter((_, i) => to[i] === i);
  }
  const bracketsOf = repeatBracketsOf(doc);
  const own = new Set<number>();
  for (const u of us) for (const id of u.atoms.length ? bracketsOf(new Set(u.atoms)) : []) {
    // (empty brackets that were there before a structure just pasted inside them stay where they are, and a pair just
    // pasted round a structure that was there isn't that structure's)
    const added = doc.addedNow('s', id);
    if (u.shapes.includes(id) || own.has(id) || (added ? !u.atoms.some((a) => doc.addedNow('a', a)) : u.atoms.every((a) => doc.addedNow('a', a)))) continue;
    own.add(id);
    u.shapes.push(id);
    // (a frame round its contents keeps its own box)
    if (!doc.shapes.get(u.shapes[0])?.frame) u.box = unionRect(u.box, shapeBox(doc.shapes.get(id)!));
  }
  return own.size ? us.filter((u) => u.atoms.length || u.captions.length || u.arrows.length || u.shapes.length !== 1 || !own.has(u.shapes[0])) : us;
}

/** Join unit `other` to `into`. */
function joinUnit(into: Unit, other: Unit): void {
  into.atoms.push(...other.atoms); into.captions.push(...other.captions); into.arrows.push(...other.arrows); into.shapes.push(...other.shapes);
  into.box = unionRect(into.box, other.box)!;
  const f = ownFocus(into, other);
  if (f.focus) into.focus = f.focus; else delete into.focus;
  if (f.own) into.own = true;
}

/**
 * The units with grouped things (Format > Group) joined into one, so a group lines up and spaces
 * out as a single object, as in PowerPoint (issue #405).
 */
export function joinGroups(doc: Doc, us: Unit[]): Unit[] {
  const grpOf = (u: Unit): number[] => {
    const g = new Set<number>();
    for (const id of u.atoms) { const x = doc.atoms.get(id)?.grp; if (x !== undefined) g.add(x); }
    for (const id of u.captions) { const x = doc.captions.get(id)?.grp; if (x !== undefined) g.add(x); }
    for (const id of u.arrows) { const x = doc.arrows.get(id)?.grp; if (x !== undefined) g.add(x); }
    for (const id of u.shapes) { const x = doc.shapes.get(id)?.grp; if (x !== undefined) g.add(x); }
    return [...g];
  };
  const out: Unit[] = [];
  const byGrp = new Map<number, Unit>();
  for (const u of us) {
    const gs = grpOf(u);
    // the joined units this one shares a group with (it can bridge two)
    const hits = [...new Set(gs.map((g) => byGrp.get(g)).filter((x): x is Unit => !!x))];
    if (!hits.length) {
      const copy: Unit = { atoms: [...u.atoms], captions: [...u.captions], arrows: [...u.arrows], shapes: [...u.shapes], box: { ...u.box }, ...(u.focus ? { focus: u.focus } : {}), ...(u.own ? { own: true } : {}) };
      out.push(copy);
      for (const g of gs) byGrp.set(g, copy);
      continue;
    }
    const into = hits[0];
    for (const other of [u, ...hits.slice(1)]) {
      joinUnit(into, other);
      if (other !== u) { out.splice(out.indexOf(other), 1); for (const [g, v] of byGrp) if (v === other) byGrp.set(g, into); }
    }
    for (const g of gs) byGrp.set(g, into);
  }
  return out;
}

/**
 * The units with each piece of text tied to a structure (its ID label, caption or descriptors) joined
 * to that structure's unit when both are there: they line up, space out and are counted as one object, as
 * the text follows its structure anyway. Text tied to a structure that isn't there stays an object.
 */
export function joinTied(doc: Doc, us: Unit[]): Unit[] {
  const tied = us.filter((u) => !u.atoms.length && !u.arrows.length && !u.shapes.length && u.captions.length === 1 && doc.captions.get(u.captions[0])?.attach);
  if (!tied.length) return us;
  const unitOf = new Map<number, Unit>();
  for (const u of us) for (const a of u.atoms) unitOf.set(a, u);
  const into = new Map<Unit, Unit[]>(), folded = new Set<Unit>();
  for (const t of tied) {
    // (its structure cut in two: the piece holding most of its atoms)
    const has = new Map<Unit, number>();
    for (const a of doc.captions.get(t.captions[0])!.attach!.atoms) { const u = unitOf.get(a); if (u) has.set(u, (has.get(u) ?? 0) + 1); }
    let to: Unit | undefined;
    for (const [u, n] of has) if (!to || n > has.get(to)!) to = u;
    if (!to) continue;
    folded.add(t);
    const l = into.get(to);
    if (l) l.push(t); else into.set(to, [t]);
  }
  return us.filter((u) => !folded.has(u)).map((u) => {
    const more = into.get(u);
    return more ? { ...u, captions: [...u.captions, ...more.flatMap((t) => t.captions)], box: more.reduce((r, t) => unionRect(r, t.box), u.box) } : u;
  });
}

export function atomsBox(doc: Doc, atoms: Iterable<number>, m: Measure): Rect {
  let r: Rect | null = null;
  for (const id of atoms) {
    const a = doc.atoms.get(id);
    if (!a) continue;
    r = unionRect(r, { x1: a.x, y1: a.y, x2: a.x, y2: a.y });
    for (const b of m.atomBoxes(a)) r = unionRect(r, b);
  }
  return r ?? { x1: 0, y1: 0, x2: 0, y2: 0 };
}

/** Box round everything selected. */
export function selectionBox(doc: Doc, sel: Selection, m: Measure): Rect | null {
  let r: Rect | null = null;
  for (const u of pieces(doc, sel, m)) r = unionRect(r, u.box);
  return r;
}

/**
 * How far to move each object so their edges or centers line up. Centers are focal points (the
 * middle of the box for anything without one); when any has a focal point of its own they line up
 * halfway between the outermost two, so focal points already in line stay where they are. `by`
 * 'box' lines up box centers on the middle of everything (as in Office) even when there are focal
 * points; 'focal' lines up focal points (box centers for things with none) halfway between the
 * outermost two even when there are none.
 */
export function alignOffsets(us: Unit[], how: Align, by: AlignBy = 'auto'): Vec[] {
  if (us.length < 2) return us.map(() => ({ x: 0, y: 0 }));
  let all: Rect | null = null;
  for (const u of us) all = unionRect(all, u.box);
  const a = all!;
  const fs = us.map((u) => (by === 'box' ? { x: (u.box.x1 + u.box.x2) / 2, y: (u.box.y1 + u.box.y2) / 2 } : focusOf(u)));
  // (with no focal points, centers line up on the middle of everything, as in Office)
  const own = by === 'focal' || (by === 'auto' && us.some((u) => u.focus));
  const fx = own ? (Math.min(...fs.map((f) => f.x)) + Math.max(...fs.map((f) => f.x))) / 2 : (a.x1 + a.x2) / 2;
  const fy = own ? (Math.min(...fs.map((f) => f.y)) + Math.max(...fs.map((f) => f.y))) / 2 : (a.y1 + a.y2) / 2;
  return us.map(({ box: b }, i) => {
    switch (how) {
      case 'left': return { x: a.x1 - b.x1, y: 0 };
      case 'right': return { x: a.x2 - b.x2, y: 0 };
      case 'hcenter': return { x: fx - fs[i].x, y: 0 };
      case 'top': return { x: 0, y: a.y1 - b.y1 };
      case 'bottom': return { x: 0, y: a.y2 - b.y2 };
      case 'vcenter': return { x: 0, y: fy - fs[i].y };
    }
  });
}

/**
 * How far to move each object so the gaps between neighbours are equal ('gaps', as in Office), or
 * so their focal points are evenly spaced ('focal'); 'auto' spaces the focal points when any of
 * the objects has one marked by hand (distributeBy; not one the Largest ring preference only gives
 * it) and the gaps when none does, keeping an object drawn round the rest where it is. The outermost two
 * stay where they are; objects are taken in order of their centers.
 */
export function distributeOffsets(us: Unit[], axis: 'h' | 'v', how: 'gaps' | 'focal' | 'auto' = 'gaps'): Vec[] {
  const out = us.map(() => ({ x: 0, y: 0 }));
  if (us.length < 3) return out;
  const lo = (r: Rect) => (axis === 'h' ? r.x1 : r.y1), hi = (r: Rect) => (axis === 'h' ? r.x2 : r.y2);
  const put = (i: number, d: number) => { out[i] = axis === 'h' ? { x: d, y: 0 } : { x: 0, y: d }; };
  const by = how === 'auto' ? distributeBy(us) : how;
  if (how === 'auto' && by === 'focal') {
    // a box, line or other shape reaching furthest out both ways along the axis (one with no
    // structure of its own: drawn round or under the rest) stays where it is, as with equal gaps,
    // and the rest are spaced among themselves; a wide structure is still spaced like any other
    const spans = (r: Rect, o: Rect) => lo(o) >= lo(r) && hi(o) <= hi(r);
    const outer = us.findIndex((u, i) => !u.atoms.length && us.every((v, j) => j === i || spans(u.box, v.box)));
    if (outer >= 0) {
      const rest = us.map((_u, i) => i).filter((i) => i !== outer);
      const inner = distributeOffsets(rest.map((i) => us[i]), axis, 'auto');
      rest.forEach((i, k) => { out[i] = inner[k]; });
      return out;
    }
  }
  if (by === 'focal') {
    const at = (i: number) => (axis === 'h' ? focusOf(us[i]).x : focusOf(us[i]).y);
    const order = us.map((_u, i) => i).sort((i, j) => at(i) - at(j));
    const first = at(order[0]), step = (at(order[order.length - 1]) - first) / (order.length - 1);
    order.forEach((i, k) => put(i, first + k * step - at(i)));
    return out;
  }
  let order = us.map((_u, i) => i).sort((i, j) => lo(us[i].box) + hi(us[i].box) - lo(us[j].box) - hi(us[j].box));
  // the ones reaching furthest out each way stay where they are (as in Office), the rest in order of their centers between
  let iLo = order[0], iHi = order[order.length - 1];
  for (const i of order) { if (lo(us[i].box) < lo(us[iLo].box)) iLo = i; if (hi(us[i].box) > hi(us[iHi].box)) iHi = i; }
  if (iLo === iHi) {
    // one object reaching furthest out both ways (a box round the rest): it stays, and the rest are spaced among themselves
    const rest = order.filter((i) => i !== iLo);
    const inner = distributeOffsets(rest.map((i) => us[i]), axis, by);
    rest.forEach((i, k) => { out[i] = inner[k]; });
    return out;
  }
  order = [iLo, ...order.filter((i) => i !== iLo && i !== iHi), iHi];
  const first = us[order[0]].box, last = us[order[order.length - 1]].box;
  let sizes = 0;
  for (const i of order) sizes += hi(us[i].box) - lo(us[i].box);
  const gap = (hi(last) - lo(first) - sizes) / (order.length - 1);
  let at = lo(first);
  for (const i of order) {
    put(i, at - lo(us[i].box));
    at += hi(us[i].box) - lo(us[i].box) + gap;
  }
  return out;
}

/** What Distribute on Automatic spaces: focal points when any object has one marked by hand, else the gaps. */
export function distributeBy(us: readonly Unit[]): 'gaps' | 'focal' {
  return us.some((u) => u.own) ? 'focal' : 'gaps';
}

/** Move one object. Call inside an edit. */
/**
 * Units for wrapping a paste onto rows: each arrow, + sign or other text box on its own joins the
 * structure (or shape) before it in reading order, the nearest one to its left (else the nearest
 * one), so a reaction wraps with its arrows and + signs beside its structures instead of each
 * arrow and + wrapped on its own (review F020).
 */
export function joinLoose(us: Unit[]): Unit[] {
  const anchors = us.filter((u) => u.atoms.length || u.shapes.length).map((u) => ({ ...u, atoms: [...u.atoms], captions: [...u.captions], arrows: [...u.arrows], shapes: [...u.shapes], box: { ...u.box } }));
  if (!anchors.length) return us;
  const mid = (b: Rect) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
  for (const u of us) {
    if (u.atoms.length || u.shapes.length) continue;
    const c = mid(u.box);
    const left = anchors.filter((a) => a.box.x1 <= c.x);
    const pool = left.length ? left : anchors;
    // the nearest by its middle, rows counting more than columns (a scheme is read row by row)
    const far = (a: Unit) => { const m = mid(a.box); return Math.abs(m.x - c.x) + 3 * Math.max(0, Math.abs(m.y - c.y) - (a.box.y2 - a.box.y1) / 2); };
    const to = pool.reduce((p, q) => (far(q) < far(p) ? q : p));
    to.captions.push(...u.captions);
    to.arrows.push(...u.arrows);
    to.box = { x1: Math.min(to.box.x1, u.box.x1), y1: Math.min(to.box.y1, u.box.y1), x2: Math.max(to.box.x2, u.box.x2), y2: Math.max(to.box.y2, u.box.y2) };
  }
  return anchors;
}

export function moveUnit(doc: Doc, u: Unit, d: Vec): void {
  if (!d.x && !d.y) return;
  doc.moveAtoms(u.atoms, d.x, d.y);
  // (what is stuck to the unit's atoms and moves with them keeps where it was put in step: see shiftPin)
  const moved = new Set(u.atoms);
  for (const id of u.captions) { const c = doc.captions.get(id)!; doc.updateCaption(id, { x: c.x + d.x, y: c.y + d.y }); }
  for (const id of u.arrows) { const r = doc.arrows.get(id)!; doc.updateArrow(id, { tail: add(r.tail, d), head: add(r.head, d), ...(r.pin ? { pin: shiftArrowPins(r.pin, d, moved) } : {}) }); }
  for (const id of u.shapes) { const s = doc.shapes.get(id)!; doc.updateShape(id, { x1: s.x1 + d.x, y1: s.y1 + d.y, x2: s.x2 + d.x, y2: s.y2 + d.y, ...(s.poly ? { poly: s.poly.map((p) => add(p, d)) } : {}), ...(s.pin ? { pin: shiftPin(s.pin, d, moved) } : {}) }); }
}

// ------------------------------------------------------------------ flip and rotate

/** Where everything selected is now, so a rotation can be worked out from the start each time. */
export interface Snapshot {
  atoms: Atom[];
  bonds: Bond[];
  captions: { c: Caption; box: Rect; mirroredBox?: Rect }[];
  arrows: Arrow[];
  shapes: Shape[];
}

/**
 * Whether a frame takes what it holds along when it is moved, turned or lined up: one that follows its
 * contents, and any diagram, whose boxes and structures are its drawing even in a file that says it does
 * not follow them.
 */
export const carriesContents = (s: Shape): boolean => !!s.frame && (s.frame.fit || !!s.diagram);

/**
 * What a frame holds: its members, and for a diagram the structures sitting in its items too,
 * found by where they are (a frame read from a file may not list them), as Move, Copy, Cut and
 * Delete take them (withCompoundParts).
 */
export function heldBy(doc: Doc, s: Shape, stay?: ReadonlySet<number>): Selection {
  const mem = frameMembers(doc, s.frame!);
  if (s.diagram) {
    for (const a of diagramContents(doc, s)) {
      // (`stay`: atoms drawn before the diagram was put over them, which are not its own)
      if (mem.atoms.has(a) || stay?.has(a)) continue;
      for (const x of doc.fragmentOf(a)) { mem.atoms.add(x); for (const b of doc.adj.get(x) ?? []) mem.bonds.add(b); }
    }
    // (with the text linked to its structures and the marks and arrows stuck to them, as Cut and Copy take them)
    addStructureParts(doc, mem);
  }
  return mem;
}

/**
 * The selection with what its auto-fit frames hold, so a flip, rotation or scaling takes a
 * frame's contents with it (and the frame fits round them again after, still following them).
 */
export function withFrameContents(doc: Doc, sel: Selection, stay?: ReadonlySet<number>): Selection {
  const fits = [...sel.shapes].map((id) => doc.shapes.get(id)).filter((s): s is Shape => !!s && carriesContents(s));
  if (!fits.length) return sel;
  const all: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
  for (const f of fits) {
    const mem = heldBy(doc, f, stay);
    for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of mem[k]) all[k].add(id);
  }
  return all;
}

/** What a selection moves, as it is now. `bracketsOf`: the drawing's repeat brackets as already read (repeatBracketsOf), for a command that takes many snapshots of it. */
export function snapshot(doc: Doc, sel: Selection, m: Measure, bracketsOf = repeatBracketsOf(doc)): Snapshot {
  sel = withFrameContents(doc, sel);
  // (a structure turned, turned over or resized takes its repeat brackets with it, picked or not)
  const brackets = bracketsOf(sel.atoms);
  if (brackets.length) sel = { ...sel, shapes: new Set([...sel.shapes, ...brackets]) };
  const pick = <T>(ids: Set<number>, map: Map<number, T>) => [...ids].map((id) => map.get(id)).filter((x): x is T => !!x);
  // bonds turned over with a flip: those inside the selection
  const bonds = [...doc.bonds.values()].filter((b) => sel.atoms.has(b.a1) && sel.atoms.has(b.a2));
  return {
    atoms: pick(sel.atoms, doc.atoms).map((a) => ({ ...a })),
    bonds: bonds.map((b) => ({ ...b })),
    captions: pick(sel.captions, doc.captions).map((c) => ({
      c: { ...c },
      box: m.captionBox(c),
      ...(c.rot && Math.abs(Math.abs(c.rot) - 90) >= 1e-6 ? { mirroredBox: m.captionBox({ ...c, rot: -c.rot }) } : {}),
    })),
    arrows: pick(sel.arrows, doc.arrows).map((r) => ({ ...r })),
    shapes: pick(sel.shapes, doc.shapes).map((s) => ({ ...s })),
  };
}

/** The chairs of a snapshot whose configuration only their shape on the page shows (shapedChairs), found at its first turn. */
const chairsOf = new WeakMap<Snapshot, ShapedChairs[]>();

/** The texts that the stereo labels of a snapshot are placed by ("a" or "b" and the id), as they are before its first turn. */
const labelsOf = new WeakMap<Snapshot, Map<string, string>>();

/** A stereo label or atom number with a place of its own (its text's start, from its atom or the middle of its bond, `at`) where a turn or a mirror `f` takes its middle: the text stays upright, on the same side of the structure. */
function labelOver<L extends { dx: number; dy: number; size: number }>(l: L, text: string, at: Vec, f: (p: Vec) => Vec): L {
  // (its middle: half its width along, and half a capital's height above its baseline)
  const w = arialWidth(text, l.size) / 2, h = 0.358 * l.size;
  const d = sub(f({ x: at.x + l.dx + w, y: at.y + l.dy - h }), f(at));
  return { ...l, dx: d.x - w, dy: d.y + h };
}

/**
 * Put everything in a snapshot through a rotation or a mirror. Text stays upright: captions
 * and boxes move with their centres. Things that point a way turn with it: a lone pair's two
 * dots, and an orbital's lobes. A mirror turns the drawing over, so double bonds keep
 * their second line on the same side, curved arrows bend the other way and brackets keep
 * facing in. Call inside an edit.
 */
export function transform(doc: Doc, snap: Snapshot, f: (p: Vec) => Vec, mirror: boolean, turn?: TurnText): void {
  // (a chair read from its shape alone, as it is before its first turn: a drag turns the same snapshot again and again)
  // (turned over, they keep the depths they are given: the caller turns those over too where it keeps the configuration)
  let chairs = chairsOf.get(snap);
  if (!chairs) chairsOf.set(snap, (chairs = shapedChairs(doc, new Set(snap.atoms.map((a) => a.id)))));
  giveChairDepths(doc, chairs);
  // (a label with a size of its own keeps no text: the worked-out one shown is what is centered there)
  let labels = labelsOf.get(snap);
  if (!labels) {
    labelsOf.set(snap, (labels = new Map()));
    for (const a of snap.atoms) if (a.stereoLabel) labels.set(`a${a.id}`, placedStereoText(a.stereoLabel, atomStereoText(a, doc.stereo)));
    for (const b of snap.bonds) if (b.stereoLabel) labels.set(`b${b.id}`, placedStereoText(b.stereoLabel, bondStereoText(b, doc.stereo)));
  }
  for (const a of snap.atoms) {
    const p = f(a);
    // a 3-D place kept from a file or a 3-D turn is turned (or mirrored) in the page's plane with
    // it, its depth kept, so it doesn't stay where the atom was
    const q = a.xyz && f({ x: a.xyz[0], y: a.xyz[1] });
    doc.updateAtom(a.id, { x: p.x, y: p.y, ...(a.xyz && q ? { xyz: [q.x, q.y, a.xyz[2]] as [number, number, number] } : {}), ...nudgeOver(a, f),
      ...(a.stereoLabel ? { stereoLabel: labelOver(a.stereoLabel, labels.get(`a${a.id}`) ?? '', a, f) } : {}), ...(a.numberLabel ? { numberLabel: labelOver(a.numberLabel, a.atomNumber ?? '', a, f) } : {}) });
  }
  if (!mirror) dropChairDepths(doc, chairs);
  // (an edit does this as it ends)
  if (doc.inBulk) keepLabelEnds(doc, new Map(snap.atoms.map((a) => [`a${a.id}`, a])));
  const at = new Map(snap.atoms.map((a) => [a.id, a]));
  for (const b of snap.bonds) {
    const p = at.get(b.a1), q = at.get(b.a2);
    if (b.stereoLabel && p && q) doc.updateBond(b.id, { stereoLabel: labelOver(b.stereoLabel, labels.get(`b${b.id}`) ?? '', { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, f) });
  }
  if (mirror) {
    const side: Record<Bond['dpos'], Bond['dpos']> = { auto: 'auto', center: 'center', left: 'right', right: 'left' };
    // (the dashed line of a triple bond is on the left unless it says otherwise)
    for (const b of snap.bonds) if (b.dpos === 'left' || b.dpos === 'right') doc.updateBond(b.id, { dpos: side[b.dpos] }); else if (b.order === 3 && b.line2) doc.updateBond(b.id, { dpos: 'right' });
  }
  for (const { c, box, mirroredBox } of snap.captions) {
    // text that turns with the selection turns about its own start, which goes where it is taken
    if (turn && turn.which(c)) {
      const p = f(c);
      const rot = normDegrees((c.rot ?? 0) + turn.deg);
      doc.updateCaption(c.id, { x: p.x, y: p.y, rot: Math.abs(rot) < 1e-9 ? undefined : rot });
      continue;
    }
    const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    const isVertical = !!c.rot && Math.abs(Math.abs(c.rot) - 90) < 1e-6;
    if (mirror && c.rot && !isVertical) {
      // obliquely tilted text leans the other way while keeping its mirrored box centered at f(mid)
      const mMid = mirroredBox ? { x: (mirroredBox.x1 + mirroredBox.x2) / 2, y: (mirroredBox.y1 + mirroredBox.y2) / 2 } : mid;
      const dMir = sub(f(mid), mMid);
      doc.updateCaption(c.id, { x: c.x + dMir.x, y: c.y + dMir.y, rot: -c.rot });
      continue;
    }
    // vertical axis titles (±90°) keep reading bottom-to-top and keep their box centered at f(mid)
    const d = sub(f(mid), mid);
    doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y });
  }
  const half = (h: Arrow['headStyle']): Arrow['headStyle'] => (h === 'halfLeft' ? 'halfRight' : h === 'halfRight' ? 'halfLeft' : h);
  const moved = new Set(snap.atoms.map((a) => a.id));
  for (const r of snap.arrows) {
    const patch: Partial<Arrow> = { tail: f(r.tail), head: f(r.head) };
    if (mirror) {
      patch.sweep = -r.sweep || 0;
      Object.assign(patch, mapCurve(r, (q) => ({ x: q.x, y: -q.y })));
      if (!r.equilibrium) { patch.headStyle = half(r.headStyle); patch.tailStyle = half(r.tailStyle); }
    }
    // an end stuck to atoms turned, turned over or resized with it goes with them where it was put
    // too, so it stays stuck however far off it is, and the arrow's bend, mirrored here already,
    // isn't mirrored a second time as the pins are put back (an end on the mirror line stays put,
    // and its atoms' turning over would read as a flip)
    if (r.pin) patch.pin = mapArrowPins(r.pin, f, moved);
    doc.updateArrow(r.id, patch);
  }
  // an orbital's lobes (and the ring round a dz²'s middle, grouped with them) point a way
  const orbitals = new Set(snap.shapes.filter((s) => s.grp !== undefined && isOrbitalPart(s)).map((s) => s.grp));
  const orbital = (s: Shape) => isOrbitalPart(s) || (s.kind === 'oval' && s.grp !== undefined && orbitals.has(s.grp));
  // (what is stuck to atoms that went with it goes where it was put too: see mapPin)
  const pinned = (s: Shape): Partial<Shape> => {
    if (!s.pin) return {};
    const pin = mapPin(s.pin, f, moved);
    // (a coefficient that is where it was put still is)
    return { pin, ...(s.orb?.pi?.mark && !movedByHand(s) ? { orb: putThere(s.orb, pin) } : {}) };
  };
  for (const s of snap.shapes) {
    // a lone pair's two dots (a bar, a radical ion's dot and sign) go where they are taken, each
    if (s.kind === 'symbol' && shapeAxis(s)) {
      const p = f({ x: s.x1, y: s.y1 }), q = f({ x: s.x2, y: s.y2 });
      doc.updateShape(s.id, { x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...pinned(s) });
      continue;
    }
    if (orbital(s)) {
      // turned or turned over about its middle, so it still points from its atom
      const mid = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, axis = shapeAxis(s)!;
      const m = f(mid), d = sub(f(add(mid, axis)), m);
      doc.updateShape(s.id, { x1: s.x1 + m.x - mid.x, y1: s.y1 + m.y - mid.y, x2: s.x2 + m.x - mid.x, y2: s.y2 + m.y - mid.y, ...pointShape(s, d), ...pinned(s) });
      continue;
    }
    if (s.kind === 'line' || s.kind === 'bracket') {
      let p = f({ x: s.x1, y: s.y1 }), q = f({ x: s.x2, y: s.y2 });
      // a bracket's lips are on the right of its direction, so a mirror image runs the other way
      if (mirror && s.kind === 'bracket') [p, q] = [q, p];
      doc.updateShape(s.id, { x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...pinned(s) });
    } else if (s.poly?.length) {
      // a ring fill keeps its own outline (one left off its ring): the outline is turned or
      // mirrored with the drawing, and its box is round it again
      const poly = s.poly.map(f);
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      doc.updateShape(s.id, { poly, x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys), ...pinned(s) });
    } else {
      const mid = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
      const d = sub(f(mid), mid);
      const patch: Partial<Shape> = { x1: s.x1 + d.x, y1: s.y1 + d.y, x2: s.x2 + d.x, y2: s.y2 + d.y, ...pinned(s) };
      // in Slides and Design pictures and shapes turn with the selection, as in PowerPoint
      if (turn?.shapes && turnsFreely(s)) {
        const rot = normDegrees((s.rot ?? 0) + turn.deg);
        patch.rot = Math.abs(rot) < 1e-9 ? undefined : rot;
      } else if (mirror && s.rot) patch.rot = -s.rot;
      // a design shape or picture is mirrored too (Flip Horizontal or Vertical), as in PowerPoint
      if (mirror && flipsFreely(s)) {
        const across = sub(f(add(mid, { x: 1, y: 0 })), f(mid)).x < 0;
        if (across) patch.flipH = !s.flipH || undefined; else patch.flipV = !s.flipV || undefined;
      }
      doc.updateShape(s.id, patch);
    }
  }
}

/** A turn of the selection that turns text too: by how much (degrees clockwise), and which text. */
export interface TurnText {
  deg: number;
  which: (c: Caption) => boolean;
  /** Pictures, boxes and design shapes turn too (Slides and Design), instead of only moving. */
  shapes?: boolean;
}

export const rotation = (c: Vec, ang: number) => (p: Vec): Vec => {
  const cos = Math.cos(ang), sin = Math.sin(ang);
  const x = p.x - c.x, y = p.y - c.y;
  return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
};

export const mirrorX = (cx: number) => (p: Vec): Vec => ({ x: 2 * cx - p.x, y: p.y });
export const mirrorY = (cy: number) => (p: Vec): Vec => ({ x: p.x, y: 2 * cy - p.y });

/** Where things put down have to stay: a slide of this size, or a box (open sides at infinity). */
export type Room = { w: number; h: number } | Rect;
/** A room as a box. */
export const roomBox = (r: Room): Rect => ('w' in r ? { x1: 0, y1: 0, x2: r.w, y2: r.h } : r);
const insideRoom = (r: Rect, x1: number, y1: number, x2: number, y2: number) => x1 >= r.x1 && y1 >= r.y1 && x2 <= r.x2 && y2 <= r.y2;

/**
 * How far to move a box `b` (something just pasted) so that it overlaps none of `others`,
 * moving it as little as possible: the shifts tried line it up a `gap` beside one of the boxes
 * near it (or, when it is past an edge of `page`, just inside that edge). Inside `page` when one is given. (0, 0) when it is clear already, or when nothing
 * near enough is clear.
 */
export function clearOffset(b: Rect, others: readonly Rect[], gap: number, page?: Room): Vec {
  const w = b.x2 - b.x1, h = b.y2 - b.y1;
  const hits = (t: Vec, o: Rect) => b.x1 + t.x < o.x2 + gap / 2 && o.x1 < b.x2 + t.x + gap / 2 && b.y1 + t.y < o.y2 + gap / 2 && o.y1 < b.y2 + t.y + gap / 2;
  const room = page && roomBox(page);
  const onPage = (t: Vec) => !room || insideRoom(room, b.x1 + t.x, b.y1 + t.y, b.x2 + t.x, b.y2 + t.y);
  const zero = { x: 0, y: 0 };
  if (!others.some((o) => hits(zero, o))) return zero;
  // only the boxes it could land among (nearest first), so huge drawings stay quick
  const reach = 6 * Math.max(w, h, gap);
  const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
  const dist = (o: Rect) => Math.hypot(Math.max(o.x1 - cx, 0, cx - o.x2), Math.max(o.y1 - cy, 0, cy - o.y2));
  const near = others.filter((o) => dist(o) < reach).sort((p, q) => dist(p) - dist(q)).slice(0, 80);
  const xs = [0], ys = [0];
  if (room) {
    if (b.x1 < room.x1) xs.push(room.x1 - b.x1); else if (b.x2 > room.x2) xs.push(room.x2 - b.x2);
    if (b.y1 < room.y1) ys.push(room.y1 - b.y1); else if (b.y2 > room.y2) ys.push(room.y2 - b.y2);
  }
  for (const o of near) {
    xs.push(o.x2 + gap - b.x1, o.x1 - gap - b.x2);
    ys.push(o.y2 + gap - b.y1, o.y1 - gap - b.y2);
  }
  const tries: Vec[] = [];
  for (const x of xs) for (const y of ys) if (Math.hypot(x, y) <= reach) tries.push({ x, y });
  // nearest first; on a tie, to the right, then below (the way a scheme reads)
  tries.sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y) || q.x - p.x || q.y - p.y);
  for (const t of tries) if (onPage(t) && !near.some((o) => hits(t, o)) && !others.some((o) => hits(t, o))) return t;
  return zero;
}

/**
 * How far to move a box so that it doesn't lie exactly over another of its size (a copy of the same
 * thing pasted before, with no clear spot left): `step` down and to the right for each copy in the
 * way, turning back up and to the left where the page ends. (0, 0) when none is under it.
 */
export function clearOfCopies(b: Rect, others: readonly Rect[], step: number, page?: Room): Vec {
  const w = b.x2 - b.x1, h = b.y2 - b.y1, room = page && roomBox(page), near = step / 2;
  const over = (d: number) => others.some((o) => Math.abs(o.x1 - b.x1 - d) < near && Math.abs(o.y1 - b.y1 - d) < near && Math.abs(o.x2 - o.x1 - w) < 1 && Math.abs(o.y2 - o.y1 - h) < 1);
  const onPage = (d: number) => !room || insideRoom(room, b.x1 + d, b.y1 + d, b.x2 + d, b.y2 + d);
  if (!over(0)) return { x: 0, y: 0 };
  for (const way of [1, -1]) for (let k = 1; k <= 200; k++) {
    const d = way * k * step;
    if (!onPage(d)) break;
    if (!over(d)) return { x: d, y: d };
  }
  return { x: step, y: step };
}

/**
 * Where something w × h goes beside box `b` (a structure's drawn box, labels and all): its
 * top-left corner. To the right of the box, else below it, where it is clear of `others` (by half
 * a gap, as clearOffset) and on the page; failing both, the nearest clear spot to either
 * (clearOffset, with `b` among what to keep clear of); failing that too, to the right, kept on the
 * page as far as the page allows.
 */
export function spotBeside(b: Rect, w: number, h: number, others: readonly Rect[], gap: number, page?: Room): Vec {
  const box = (p: Vec): Rect => ({ x1: p.x, y1: p.y, x2: p.x + w, y2: p.y + h });
  const all = [b, ...others];
  const clear = (p: Vec) => !all.some((o) => p.x < o.x2 + gap / 2 && o.x1 < p.x + w + gap / 2 && p.y < o.y2 + gap / 2 && o.y1 < p.y + h + gap / 2);
  const room = page && roomBox(page);
  const onPage = (p: Vec) => !room || insideRoom(room, p.x, p.y, p.x + w, p.y + h);
  const tries: Vec[] = [{ x: b.x2 + gap, y: b.y1 }, { x: b.x1, y: b.y2 + gap }];
  for (const p of tries) if (onPage(p) && clear(p)) return p;
  for (const p of tries) {
    const t = clearOffset(box(p), all, gap, page);
    const q = { x: p.x + t.x, y: p.y + t.y };
    if (onPage(q) && clear(q)) return q;
  }
  const p = { ...tries[0] };
  if (room) {
    p.x = Math.max(room.x1, Math.min(p.x, room.x2 - w));
    p.y = Math.max(room.y1, Math.min(p.y, room.y2 - h));
  }
  return p;
}
