// Frames (Chemistry > Labels and Numbers > Add Frame): a box round a structure, a scheme or anything else, with a gap
// you choose. A frame that follows its contents is refitted at the end of every change, inside
// the same undo step, so it grows when a structure grows and moves when its contents move.

import { type Arrow, type Atom, type Caption, type Doc, type Entity, type Frame, type Shape, isDataFrame } from '../model';
import type { Rect, Vec } from '../geom';
import { selectionBox, POINTS, rememberingMeasure, pieces, type Measure, type Selection, carriesContents } from './arrange';
import { shapeBox } from '../objects';

/** The default gap round a frame's contents: half a bond length, as boxes round schemes are usually drawn. */
export function defaultPad(doc: Doc): number {
  return Math.round(doc.style.bondLength * 0.5 * 10) / 10;
}

/** What a frame surrounds, as it is now: whole structures for its atoms, and the things still there. */
export function frameMembers(doc: Doc, f: Frame): Selection {
  const atoms = new Set<number>();
  for (const id of f.atoms) if (doc.atoms.has(id) && !atoms.has(id)) for (const a of doc.fragmentOf(id)) atoms.add(a);
  const bonds = new Set<number>();
  for (const id of atoms) for (const b of doc.adj.get(id) ?? []) bonds.add(b);
  return {
    atoms, bonds,
    captions: new Set(f.captions.filter((id) => doc.captions.has(id))),
    arrows: new Set(f.arrows.filter((id) => doc.arrows.has(id))),
    shapes: new Set(f.shapes.filter((id) => doc.shapes.has(id))),
  };
}

/** The frame's box round its contents: their box with the gap added. Null when they are all gone. */
export function frameBox(doc: Doc, f: Frame, m: Measure): Rect | null {
  const b = selectionBox(doc, frameMembers(doc, f), m);
  return b && { x1: b.x1 - f.padX, y1: b.y1 - f.padY, x2: b.x2 + f.padX, y2: b.y2 + f.padY };
}

/** Does a frame drawn by hand hold nothing any more (all it held was deleted)? Fit Now then takes what lies in it. */
export function holdsNothing(doc: Doc, s: Shape): boolean {
  if (!s.frame || isDataFrame(s)) return false;
  const mem = frameMembers(doc, s.frame);
  return !(mem.atoms.size + mem.captions.size + mem.arrows.size + mem.shapes.size);
}

/** A new frame shape round the selection (frames already in it are left out of what it surrounds). */
export function frameAround(doc: Doc, sel: Selection, m: Measure, pad = defaultPad(doc)): Omit<Shape, 'id'> | null {
  const f: Frame = {
    atoms: [...sel.atoms], captions: [...sel.captions], arrows: [...sel.arrows],
    shapes: [...sel.shapes].filter((id) => !doc.shapes.get(id)?.frame), padX: pad, padY: pad, fit: true,
  };
  const b = frameBox(doc, f, m);
  if (!b) return null;
  return { kind: 'rect', ...b, frame: f, color: '#000000' };
}

/**
 * A frame shape moved to the box it now fits. A plate drawn in it (an MO diagram, a TLC plate) or an energy diagram's plot keeps its own
 * place: its margins, which say where it sits in the box, are worked out again, so the next redraw puts it
 * where it is and the diagram does not shift when the frame shrinks (an erased text or arrow) or grows; a frame that
 * only moved, as every member moved by the same vector, takes the plate along.
 */
function refitTo(doc: Doc, s: Shape, b: Rect): void {
  const p = s.plate ?? s.energy, g = p?.margins;
  if (!p || !g || !s.frame) { doc.updateShape(s.id, b); return; }
  const o = shapeBox(s);
  // (the box only moved, the same size: the contents were moved together, the plate's drawing with them, so its margins
  // stay as they are; a box that grew or shrank has the plate stay where it is)
  if (Math.abs(b.x2 - b.x1 - (o.x2 - o.x1)) < 1e-3 && Math.abs(b.y2 - b.y1 - (o.y2 - o.y1)) < 1e-3) { doc.updateShape(s.id, b); return; }
  const ox = o.x1 + g.l, oy = o.y1 + g.t;
  const r = (v: number) => Math.round(v * 100) / 100;
  const margins = { l: r(ox - b.x1), t: r(oy - b.y1), r: r(b.x2 - ox - p.w), b: r(b.y2 - oy - p.h) };
  doc.updateShape(s.id, { ...b, ...(s.plate ? { plate: { ...s.plate, margins } } : { energy: { ...s.energy!, margins } }) });
}

const same = (a: Rect, b: Rect) => Math.abs(a.x1 - b.x1) + Math.abs(a.y1 - b.y1) + Math.abs(a.x2 - b.x2) + Math.abs(a.y2 - b.y2) < 1e-6;

/**
 * At the end of a change (`before` holds how the changed things were): refit every frame that
 * follows its contents. A frame moved or resized on its own, with nothing inside it changing,
 * has been placed by hand, so it stops following.
 */
export function refitFrames(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure): void {
  for (const s of [...doc.shapes.values()]) {
    const f = s.frame;
    // (a diagram that says it doesn't follow its contents still takes them along: see below)
    if (!f || !carriesContents(s)) continue;
    const mem = frameMembers(doc, f);
    const touched = (k: string, ids: Iterable<number>) => { for (const id of ids) if (before.has(k + id)) return true; return false; };
    // a removed atom of the structure no longer shows up in its fragment, so check the list as well
    const inside = touched('a', mem.atoms) || touched('a', f.atoms) || touched('b', mem.bonds) || touched('c', f.captions) || touched('r', f.arrows) || touched('s', f.shapes);
    const old = before.get('s' + s.id) as Shape | null | undefined;
    if (!f.fit) {
      // turned with its contents, it goes round them again if they now reach out of it
      const now = old && inside && old.frame ? selectionBox(doc, mem, m) : null, o = shapeBox(s);
      if (now && (now.x1 < o.x1 || now.y1 < o.y1 || now.x2 > o.x2 || now.y2 > o.y2)) refitTo(doc, s, frameBox(doc, f, m)!);
      continue;
    }
    // a new gap, or fitting switched on, refits it too
    // (as does Fit Now on an emptied frame, which gives it other contents)
    const lists = (x: Frame | undefined) => JSON.stringify([x?.atoms, x?.captions, x?.arrows, x?.shapes]);
    const settings = !!old && (old.frame?.padX !== f.padX || old.frame?.padY !== f.padY || !old.frame?.fit || (!isDataFrame(s) && lists(old.frame) !== lists(f)));
    if (!inside && !settings) {
      if (old && !same(shapeBox(old), shapeBox(s))) doc.updateShape(s.id, { frame: { ...f, fit: false } });
      continue;
    }
    // (thousands of labels aren't measured again when all of it only moved)
    const by = !settings && mem.atoms.size > MANY ? movedBy(doc, before, mem) : null, was = by && shapeBox((old ?? s) as Shape);
    const b = by && was ? { x1: was.x1 + by.x, y1: was.y1 + by.y, x2: was.x2 + by.x, y2: was.y2 + by.y } : frameBox(doc, f, m);
    if (b && !same(b, shapeBox(s))) refitTo(doc, s, b);
  }
}

/** A frame with more atoms than this moves with its contents, when they only moved, without measuring them. */
const MANY = 1000;

/** How far a change moved structures and text that it did nothing else to, all by the same distance (null when it did, or there is an arrow or shape among them). */
function movedBy(doc: Doc, before: ReadonlyMap<string, Entity | null>, mem: Selection): Vec | null {
  if (mem.arrows.size || mem.shapes.size) return null;
  for (const id of mem.bonds) if (before.has('b' + id)) return null;
  let by: Vec | null = null;
  const moved = (was: Entity | null | undefined, now: Atom | Caption): boolean => {
    if (!was) return false;
    const w = was as Atom | Caption, d = { x: now.x - w.x, y: now.y - w.y };
    by ??= d;
    if (Math.abs(d.x - by.x) > 1e-6 || Math.abs(d.y - by.y) > 1e-6) return false;
    const a = w as unknown as Record<string, unknown>, b = now as unknown as Record<string, unknown>, keys = Object.keys(b);
    return keys.length === Object.keys(a).length && keys.every((k) => k === 'x' || k === 'y' || a[k] === b[k]);
  };
  for (const id of mem.atoms) if (!moved(before.get('a' + id), doc.atoms.get(id)!)) return null;
  for (const id of mem.captions) if (!moved(before.get('c' + id), doc.captions.get(id)!)) return null;
  return by;
}

/**
 * After what lists atoms and things the change took away has let go of them (forgetGoneAtoms), the
 * frames it gave other contents to, such as a piece of a Smart Scheme's structure kept in the scheme,
 * are fitted to what they hold now: refitFrames ran before and did not see it.
 */
export function refitChangedFrames(doc: Doc, changed: ReadonlySet<number>, m: Measure): void {
  for (const id of changed) {
    const s = doc.shapes.get(id), f = s?.frame;
    if (!s || !f?.fit) continue;
    const b = frameBox(doc, f, m);
    if (b && !same(b, shapeBox(s))) refitTo(doc, s, b);
  }
}

/** The structures, text, arrows and shapes lying wholly inside a box (a frame's contents when it is read from a file or made from a box). */
export function thingsInside(doc: Doc, r: Rect, m: Measure, skip?: number): Pick<Frame, 'atoms' | 'captions' | 'arrows' | 'shapes'> {
  const all: Selection = {
    atoms: new Set(doc.atoms.keys()), bonds: new Set(), captions: new Set(doc.captions.keys()),
    arrows: new Set(doc.arrows.keys()), shapes: new Set([...doc.shapes.keys()].filter((id) => id !== skip)),
  };
  const out = { atoms: [] as number[], captions: [] as number[], arrows: [] as number[], shapes: [] as number[] };
  const tol = 0.5;
  for (const u of pieces(doc, all, m)) {
    const b = u.box;
    if (b.x1 < r.x1 - tol || b.y1 < r.y1 - tol || b.x2 > r.x2 + tol || b.y2 > r.y2 + tol) continue;
    // a frame inside a frame stays a thing of its own
    if (u.shapes.length && doc.shapes.get(u.shapes[0])?.frame) continue;
    // every atom, so any that is left keeps the structure in the frame
    out.atoms.push(...u.atoms);
    out.captions.push(...u.captions);
    out.arrows.push(...u.arrows);
    out.shapes.push(...u.shapes);
  }
  return out;
}

/** Frames read from a file know only their gap and whether they follow: they take what lies inside them. */
export function fillFrameMembers(doc: Doc, m: Measure = POINTS): void {
  // (each label and text measured once for all the frames, not again for each one: only shapes change here.
  // What lies inside is still worked out afresh for each frame, as a frame filled first is one object
  // with what it holds for the next)
  m = rememberingMeasure(m);
  for (const s of [...doc.shapes.values()]) {
    if (!s.frame || s.frame.empty || s.frame.atoms.length + s.frame.captions.length + s.frame.arrows.length + s.frame.shapes.length) continue;
    doc.updateShape(s.id, { frame: { ...s.frame, ...thingsInside(doc, shapeBox(s), m, s.id) } });
  }
}

/** A frame's settings as saved in a file (what it surrounds is worked out again on opening). */
export function frameTag(f: Frame): string {
  return JSON.stringify({ padX: f.padX, padY: f.padY, fit: f.fit, ...(f.empty ? { empty: true } : {}) });
}

export function frameFromTag(text: string | null): Frame | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as Partial<Frame>;
    const n = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : d);
    return { atoms: [], captions: [], arrows: [], shapes: [], padX: n(v.padX, 7), padY: n(v.padY, 7), fit: v.fit !== false, ...(v.empty === true ? { empty: true } : {}) };
  } catch {
    return undefined;
  }
}

/** Text, arrows and structures (atoms: whole structures, frameMembers) of figures, by id. */
export interface FigureParts { captions: Set<number>; arrows: Set<number>; atoms: Set<number> }

/** A figure drawn from data whose parts have no row of their own in the Layers panel: an energy diagram, a Newman projection or a torsional energy chart. */
export const isFigureFrame = (s: Shape): boolean => !!s.frame && !!(s.energy || s.newman || s.torsion);

/**
 * The text, arrows and drawn structures of figures (isFigureFrame) that go with a hidden or locked figure: they have
 * no Hide or Lock of their own, so a figure hidden in the Layers panel or the Selection Pane hides
 * them too, and a locked one lets clicks pass through them. `locked` holds the hidden ones as well.
 * An arrow hidden on its own (Arrow.hidden) is among the arrows of both.
 * Worked out from the frames each time, so a figure drawn again keeps them hidden or locked.
 */
export function figureHeld(doc: Doc): { hidden: FigureParts; locked: FigureParts } {
  // (worked out once for each change to the drawing: it is asked on every repaint and pointer move)
  const got = heldMemo.get(doc);
  if (got && got.version === doc.version && got.restores === doc.restores) return got.held;
  const held = figureHeldNow(doc);
  heldMemo.set(doc, { version: doc.version, restores: doc.restores, held });
  return held;
}
/** Every atom of the drawing but a hidden figure's or a hidden PowerPoint object's, which isn't drawn: the structures a command with nothing picked works on (Copy As, Copy SMILES, Export). */
export function drawnAtomIds(doc: Doc): number[] {
  // (nor a ChemDraw object hidden in PowerPoint, which isn't drawn either)
  const held = figureHeld(doc).hidden.atoms;
  return [...doc.atoms.values()].filter((a) => !held.has(a.id) && !a.ole?.hidden).map((a) => a.id);
}

/**
 * Can this atom be picked, hovered, stepped to or given a ring or bond: it is not part of a hidden
 * PowerPoint object (OleMark.hidden) nor of a hidden or locked figure (figureHeld). The editor's
 * pick, hover and ring sites ask it (Editor.pickableAtom adds its Lock Structures switch).
 */
export function atomPickable(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  return !!a && !a.ole?.hidden && !figureHeld(doc).locked.atoms.has(id);
}

/**
 * Is this atom drawn: not part of a hidden figure nor of a ChemDraw object hidden in PowerPoint? (A locked figure's
 * is, though it can't be picked: atomPickable.) What a new drawing makes room for, or is refused over, is what is drawn.
 */
export function atomDrawn(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  return !!a && !a.ole?.hidden && !figureHeld(doc).hidden.atoms.has(id);
}

/** Is this arrow drawn: not part of a hidden figure nor of a ChemDraw object hidden in PowerPoint? */
export function arrowDrawn(doc: Doc, r: Arrow): boolean {
  return !r.ole?.hidden && !figureHeld(doc).hidden.arrows.has(r.id);
}

// (by version and Doc.restores: a version put back by restoreVersion can come round again for another drawing)
const heldMemo = new WeakMap<Doc, { version: number; restores: number; held: { hidden: FigureParts; locked: FigureParts } }>();

function figureHeldNow(doc: Doc): { hidden: FigureParts; locked: FigureParts } {
  const hidden: FigureParts = { captions: new Set(), arrows: new Set(), atoms: new Set() };
  const locked: FigureParts = { captions: new Set(), arrows: new Set(), atoms: new Set() };
  for (const s of doc.shapes.values()) {
    if (!isFigureFrame(s)) continue;
    const hide = !!s.hidden || !!s.ole?.hidden;
    if (!hide && !s.locked) continue;
    // (the structures drawn in it, an energy diagram's or a Newman projection's, whole: frameMembers)
    const atoms = s.frame!.atoms.length ? frameMembers(doc, s.frame!).atoms : null;
    for (const to of hide ? [hidden, locked] : [locked]) {
      for (const id of s.frame!.captions) to.captions.add(id);
      for (const id of s.frame!.arrows) to.arrows.add(id);
      if (atoms) for (const id of atoms) to.atoms.add(id);
    }
  }
  // (an arrow hidden on its own isn't drawn, picked or read either)
  for (const r of doc.arrows.values()) if (r.hidden) { hidden.arrows.add(r.id); locked.arrows.add(r.id); }
  return hidden.captions.size + hidden.arrows.size + hidden.atoms.size + locked.captions.size + locked.arrows.size + locked.atoms.size ? { hidden, locked } : NONE_HELD;
}

const NONE_HELD: { hidden: FigureParts; locked: FigureParts } = { hidden: { captions: new Set(), arrows: new Set(), atoms: new Set() }, locked: { captions: new Set(), arrows: new Set(), atoms: new Set() } };

/**
 * A figure (isFigureFrame) drawn again keeps its Hide and Lock on the shapes it draws (its lines,
 * which the Layers panel hides and locks with it), as the ones it drew before had them.
 */
export function keepHideLock(doc: Doc, old: Shape | undefined, shapes: number[]): void {
  if (!old?.hidden && !old?.locked) return;
  const patch: Partial<Shape> = { ...(old.hidden ? { hidden: true } : {}), ...(old.locked ? { locked: true } : {}) };
  for (const id of shapes) if (doc.shapes.has(id)) doc.updateShape(id, patch);
}
