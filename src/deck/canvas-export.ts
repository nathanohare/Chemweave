// A canvas slide as ordinary slides, one for each keyframe, for PowerPoint and PDF: what is in the
// keyframe's window, moved (and for a zoomed keyframe scaled) to fill the slide. The moves become
// transitions (Morph glides like a pan; a fly-over goes through a zoomed-out slide that moves on
// by itself), each slide carries the animations played while the show is at its keyframe, and its
// background is the canvas's, cut to the window.
//
// Saved, the slides carry what puts the canvas back together when the file is opened here again:
// the first one the whole canvas, every one which canvas and keyframe it is and a print of what it
// held, so slides changed in PowerPoint since can be told apart (Reader: collapseCanvases).

import { Doc, putInBox, type Contents, type TextRun } from '../model';
import { plainText } from '../richtext';
import { charOfNumber } from '../text/char-number';
import type { Selection } from '../editor/editor';
import { moveUnit, units, type Unit } from '../editor/arrange';
import { plainMeasure } from '../chem/reaction';
import type { Rect } from '../geom';
import { minOf } from '../io/min-max';
import { scaleOwnLabels, scaleOwnWidths } from '../style';
import { scaleFigure } from '../design/figure-scale';
import { frameFields, layoutFrames, slideBackground, slideColours, textStyles, hasLayout, type LayoutId, type Master, type SlideSize } from './deck';
import { backgroundColour, type Background } from './background';
import {
  buildSteps, captionParas, expandParas, keepsShowing, mainAnims, moved, partOf, partStates, scalePath, slideParts, splitParas, wholeOnParas,
  type Anim, type Part, type PartState, type Transition,
} from './animation';
import { drawHeld, heldAfter, playedFirst, type Held } from './held-emphasis';
import { scaleArrow, scaleCaption, scaleShape } from './scale-drawing';
import { compoundId, isCamera, keyRect, timedCamera, viewBetween, type CanvasData } from './canvas';

export { compoundId };
import { canvasBackgroundPicture, hasLook } from './canvas-look';
import type { NotesLook } from './notes-look';
import { nudgeOver } from '../chem/atom-place';

/** One slide of a deck being saved (DeckData's), as far as a canvas slide's split needs it. */
export interface SplitSlide {
  id?: number;
  layout: LayoutId;
  doc: Doc;
  notes: string;
  /** Its notes as the file read had them (left off the slides after the first, which have no notes). */
  notesKept?: unknown;
  /** Its notes' formatting. */
  notesLook?: NotesLook;
  transition?: Transition;
  anims?: Anim[];
  comments?: unknown[];
  background?: Background;
  hideGraphics?: boolean;
  hidden?: boolean;
  hf?: unknown;
  canvas?: CanvasData;
  /** A keyframe's slide from a canvas slide (see CanvasPart). */
  part?: CanvasPart;
}

/**
 * Which canvas slide and keyframe a slide was made from: `uid` names the canvas within the file,
 * `index` counts its slides from 0 (of `count`), `via` marks the slide a fly-over passes through.
 * The first carries `keep`, the canvas slide itself, so it comes back whole.
 */
export interface CanvasPart {
  uid: string; index: number; count: number; via?: boolean; keep?: CanvasKeep;
  /** The keyframe's window on the canvas, which this slide is that window scaled to the slide. */
  view?: Rect;
  /** Whether any part is drawn where its animations left it (moved along a path, or grown, turned or faded), so a place on the slide is not that part's place on the canvas. A part not shown yet is simply not there, which moves nothing. */
  moved?: boolean;
  /** Which keyframe of the canvas this page shows; the pages of a canvas slide hold more than its keyframes (a fly-over, a return stop). */
  key?: number;
  /** Where the keyframe's title sits on the page, when it was given one: a box made for this page, with nothing of its own on the canvas. */
  titleBox?: Rect;
}

/** A canvas slide as kept in its first slide's tag: everything that isn't saved as the slide itself. */
export interface CanvasKeep {
  layout: LayoutId;
  contents: Contents;
  notes: string;
  /** The notes' formatting (kept here: a file's notes come back without the spaces and line breaks they end in). */
  notesLook?: NotesLook;
  anims?: Anim[];
  transition?: Transition;
  background?: Background;
  hideGraphics?: boolean;
  hidden?: boolean;
  canvas: CanvasData;
}

const intersects = (a: Rect, b: Rect) => a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;

/**
 * What a slide made from a keyframe holds: the canvas's drawing without `drop` (parts not showing
 * at that keyframe), without what lies wholly outside the window `view`, moved and scaled so the
 * window fills a slide of `size` (structures, arrows, shapes and text alike). Parts in `keep` (those a
 * motion path at this keyframe moves) stay though they lie outside the window: the path brings them in.
 * `held`: what emphasis played at earlier keyframes has left things looking like.
 */
export function keyframeDoc(src: Doc, view: Rect, size: SlideSize, drop: Part[] = [], shifts: Shift[] = [], keep: Part[] = [], held: Held[] = []): Doc {
  const d = new Doc();
  d.style = { ...src.style };
  d.textStyles = src.textStyles;
  d.background = src.background;
  d.restoreContents(src.contents());
  d.bulk(() => cutToView(d, view, size, drop, shifts, keep, held));
  return d;
}

/** A part moved along its motion paths (by `dx`, `dy` canvas points) by the time the show gets to a keyframe. */
export interface Shift { part: Part; dx: number; dy: number }

/**
 * Where motion paths played before stop j of a canvas slide have left their parts: each part that
 * moved, by how far (a path moves something from where it is and leaves it there, so on a later
 * keyframe's slide it is drawn there, not back at its start). `segs` are the stops' animations.
 */
export function shiftsAt(parts: Part[], segs: Anim[][], j: number, size: SlideSize): Shift[] {
  // (a path on one paragraph of a text box moves that paragraph, which a slide cannot show apart from its text
  // box, so the text box stays: only paths on the whole box or on another kind of part count)
  const before = segs.slice(0, j).flat().filter((a) => !(a.effect === 'path' && a.target.kind === 'caption' && a.target.para !== undefined));
  if (!before.some((a) => a.effect === 'path')) return [];
  const states = partStates(parts, before, buildSteps(mainAnims(before)).length, -1, undefined, size);
  const out: Shift[] = [];
  for (const [part, st] of states) {
    const m = moved(st.emph, size);
    if ((m.x || m.y) && Number.isFinite(m.x) && Number.isFinite(m.y) && part.kind !== 'highlight' && part.para === undefined) out.push({ part, dx: m.x, dy: m.y });
  }
  return out;
}

/** A text box's words with those of some paragraphs (counted from 0) not painted. */
function unseenParagraphs(runs: TextRun[], paras: ReadonlySet<number>): TextRun[] {
  let k = 0;
  return runs.flatMap((r) => r.text.split(/(\n)/).flatMap((text): TextRun[] => {
    if (!text) return [];
    if (text === '\n') { k++; return [{ ...r, text }]; }
    if (!paras.has(k)) return [{ ...r, text }];
    const { underline: _u, strike: _s, dstrike: _d, highlight: _h, outline: _o, outlineW: _w, shadow: _sh, link: _l, pfx: _p, wfx: _x, wrx: _r, ...rest } = r;
    return [{ ...rest, text, noFill: true }];
  }));
}

/** keyframeDoc's changes, inside one bulk change of the copy. */
function cutToView(d: Doc, view: Rect, size: SlideSize, drop: Part[], shifts: Shift[], keep: Part[], held: Held[]): void {
  // (the paragraphs of a text box that others still show: their words, unseen, keep the room they take)
  const unseen = new Map<number, Set<number>>();
  for (const p of drop) if (p.para !== undefined && p.kind !== 'highlight') for (const id of p.sel.captions) { const l = unseen.get(id); if (l) l.add(p.para); else unseen.set(id, new Set([p.para])); }
  for (const [id, paras] of unseen) { const c = d.captions.get(id); if (c) d.updateCaption(id, { runs: unseenParagraphs(c.runs, paras) }); }
  // parts not showing at this keyframe: highlights come off their structures, the rest goes
  for (const p of drop) {
    if (p.kind === 'highlight') {
      for (const id of p.sel.atoms) if (d.atoms.has(id)) d.updateAtom(id, { highlight: undefined, hl: undefined });
      for (const id of p.sel.bonds) if (d.bonds.has(id)) d.updateBond(id, { highlight: undefined, hl: undefined });
      continue;
    }
    if (p.para !== undefined) continue;
    for (const id of p.sel.shapes) if (d.shapes.has(id)) d.removeShape(id);
    for (const id of p.sel.arrows) if (d.arrows.has(id)) d.removeArrow(id);
    for (const id of p.sel.captions) if (d.captions.has(id)) d.removeCaption(id);
    for (const id of p.sel.atoms) if (d.atoms.has(id)) d.removeAtom(id);
  }
  // parts grown, turned, recolored or faded before this keyframe: as they were left (each about its own middle, then moved)
  drawHeld(d, held);
  // parts moved along motion paths before this keyframe: where the paths left them
  for (const { part, dx, dy } of shifts) {
    const only = (ids: Set<number>, has: (id: number) => boolean) => [...ids].filter(has);
    const u: Unit = {
      atoms: only(part.sel.atoms, (id) => d.atoms.has(id)), captions: only(part.sel.captions, (id) => d.captions.has(id)),
      arrows: only(part.sel.arrows, (id) => d.arrows.has(id)), shapes: only(part.sel.shapes, (id) => d.shapes.has(id)),
      box: { x1: 0, y1: 0, x2: 0, y2: 0 },
    };
    moveUnit(d, u, { x: dx, y: dy });
  }
  // what lies wholly outside the window (a structure partly in it stays whole)
  const all: Selection = { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set(d.captions.keys()), arrows: new Set(d.arrows.keys()), shapes: new Set(d.shapes.keys()) };
  const kept = (u: Unit) => keep.some((p) => u.atoms.some((id) => p.sel.atoms.has(id)) || u.captions.some((id) => p.sel.captions.has(id)) || u.arrows.some((id) => p.sel.arrows.has(id)) || u.shapes.some((id) => p.sel.shapes.has(id)));
  for (const u of units(d, all, plainMeasure(d))) {
    if (intersects(u.box, view) || kept(u)) continue;
    for (const id of u.shapes) if (d.shapes.has(id)) d.removeShape(id);
    for (const id of u.arrows) if (d.arrows.has(id)) d.removeArrow(id);
    for (const id of u.captions) if (d.captions.has(id)) d.removeCaption(id);
    for (const id of u.atoms) if (d.atoms.has(id)) d.removeAtom(id);
  }
  // the window to the slide: moved, and scaled about its corner
  scaleToSlide(d, size.w / Math.max(1e-6, view.x2 - view.x1), { x: view.x1, y: view.y1 });
}

/** A drawing scaled by k about `from`, which goes to the slide's corner: its style, text and all its sizes. Inside a change. */
function scaleToSlide(d: Doc, k: number, from: { x: number; y: number }): void {
  const at = (x: number, y: number) => ({ x: (x - from.x) * k, y: (y - from.y) * k });
  const scaled = Math.abs(k - 1) > 1e-9;
  // text in shapes without a size of its own is set in the master's body size (else the caption size)
  const shapeText = d.textStyles?.body?.size ?? d.style.captionSize;
  const was = d.style;
  if (scaled) {
    const s = was;
    d.style = { ...s, bondLength: s.bondLength * k, lineWidth: s.lineWidth * k, boldWidth: s.boldWidth * k, marginWidth: s.marginWidth * k, hashSpacing: s.hashSpacing * k, labelSize: s.labelSize * k, captionSize: s.captionSize * k };
  }
  // (a structure's own widths, read from a file or set by hand, go with the window as the style's do)
  // (and a 3-D place kept with an atom, and its depth, as Scale and a move take them)
  for (const a of [...d.atoms.values()]) {
    const q = a.xyz && at(a.xyz[0], a.xyz[1]);
    d.updateAtom(a.id, {
      ...at(a.x, a.y), ...(scaled && a.marginWidth !== undefined ? { marginWidth: a.marginWidth * k } : {}),
      ...(a.xyz && q ? { xyz: [q.x, q.y, a.xyz[2] * k] as [number, number, number] } : {}), ...(scaled && a.depth !== undefined ? { depth: a.depth * k } : {}), ...nudgeOver(a, (p) => at(p.x, p.y)),
      ...(scaled ? scaleOwnLabels(a, k) : {}),
    });
  }
  if (scaled) for (const b of [...d.bonds.values()]) { const own = { ...scaleOwnWidths(b, k), ...scaleOwnLabels(b, k) }; if (Object.keys(own).length) d.updateBond(b.id, own); }
  for (const c of [...d.captions.values()]) {
    // text as big as the window shows it, with its line and paragraph spacing (text without a size of its own follows the style's)
    d.updateCaption(c.id, { ...at(c.x, c.y), ...(scaled ? scaleCaption(c, k, c.ph ? d.textStyles?.[c.ph]?.size : undefined) : {}) });
  }
  for (const r of [...d.arrows.values()]) {
    d.updateArrow(r.id, { tail: at(r.tail.x, r.tail.y), head: at(r.head.x, r.head.y), ...(scaled ? scaleArrow(r, k) : {}) });
  }
  // (a structure an energy diagram drew for a species, kept as it is on the diagram)
  const drawn = (c: Contents): Contents => {
    const t = new Doc();
    t.style = { ...was };
    t.textStyles = d.textStyles;
    t.restoreContents(c);
    t.bulk(() => scaleToSlide(t, k, { x: 0, y: 0 }));
    return t.contents();
  };
  for (const s of [...d.shapes.values()]) {
    const p1 = at(s.x1, s.y1), p2 = at(s.x2, s.y2);
    d.updateShape(s.id, {
      x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
      ...(s.poly ? { poly: s.poly.map((q) => at(q.x, q.y)) } : {}),
      ...(scaled ? scaleShape(s, k, shapeText) : {}),
      // (the sizes a diagram, plate or chart is drawn again from)
      ...(scaled ? scaleFigure(s, k, drawn, true) : {}),
    });
  }
}

/** A stop of the show on a canvas slide: at keyframe `key`, got to by `move` (none for the first), playing `anims` there. */
export interface Stop { key: number; move?: Anim; anims: Anim[] }

/**
 * A canvas slide's animations cut at its keyframe moves: a stop for the start and one for each
 * move (a keyframe is stopped at twice when the show comes back to it from a detour), each with
 * the animations played there and the move there timed as the show plays it.
 */
export function animStops(anims: Anim[], c: CanvasData, size: SlideSize): Stop[] {
  const stops: Stop[] = [{ key: 0, anims: [] }];
  for (const a of timedCamera(anims, c.keys, size)) {
    if (!isCamera(a)) { stops[stops.length - 1].anims.push(a); continue; }
    const j = c.keys.findIndex((k) => k.id === a.target.id);
    if (j >= 0) stops.push({ key: j, move: a, anims: [] });
  }
  return stops;
}

/** The first stop at keyframe `key` (by its place among the keyframes), of the show's stops as animStops gives them; for one it never stops at, the last. */
export function stopAtKey(anims: Anim[], c: CanvasData, size: SlideSize, key: number): number {
  const stops = animStops(anims, c, size), at = stops.findIndex((s) => s.key === key);
  return at < 0 ? stops.length - 1 : at;
}

/**
 * Where each compound ID on a canvas is first shown: the first of `views` (in the show's order)
 * with a text of that ID in it.
 */
export function compoundHomes(doc: Doc, views: Rect[]): Map<string, number> {
  const out = new Map<string, number>();
  const ids = [...doc.captions.values()].map((c) => ({ c, id: compoundId(plainText(c.runs)) })).filter((x) => x.id);
  views.forEach((v, j) => {
    for (const { c, id } of ids) if (!out.has(id!) && c.x >= v.x1 && c.x <= v.x2 && c.y >= v.y1 && c.y <= v.y2) out.set(id!, j);
  });
  return out;
}

/** Each animation's part, by the list of parts it was looked up in (see hiddenAt). */
const ownerMemo = new WeakMap<Part[], Map<Anim, Part | undefined>>();
/** How the parts stand after the animations of the stops before stop j (kept for each list of stops: stop j is asked for again, by the fly-over's slide). */
const statesMemo = new WeakMap<Anim[][], { parts: Part[]; by: Map<number, Map<Part, PartState>> }>();

/**
 * The parts not to put on keyframe j's slide: those not showing when the show gets there that
 * its own animations don't bring in (those not in yet, and those gone). `between`: on the way
 * there (a fly-over's slide), where nothing plays, so what its animations bring in isn't in yet.
 */
export function hiddenAt(parts: Part[], segs: Anim[][], j: number, between = false): Part[] {
  // each animation's part, found once (finding it scans the parts) and kept for the next keyframe
  let owners = ownerMemo.get(parts);
  if (!owners) ownerMemo.set(parts, (owners = new Map()));
  const ownerOf = (a: Anim): Part | undefined => {
    if (!owners!.has(a)) owners!.set(a, partOf(parts, a.target));
    return owners!.get(a);
  };
  const before = segs.slice(0, j).flat();
  const played = new Set(before.map(ownerOf).filter((p): p is Part => !!p));
  const mine = new Set((between ? [] : segs[j]).map(ownerOf).filter((p): p is Part => !!p));
  let kept = statesMemo.get(segs);
  if (kept?.parts !== parts) statesMemo.set(segs, (kept = { parts, by: new Map() }));
  let states = kept.by.get(j);
  if (!states) kept.by.set(j, (states = partStates(parts, before, buildSteps(mainAnims(before)).length, -1)));
  // when each part first comes in or does anything, from here on
  const firstLater = new Map<Part, Anim>();
  for (const a of segs.slice(j).flat()) {
    const p = ownerOf(a);
    if (p && !firstLater.has(p)) firstLater.set(p, a);
  }
  return parts.filter((p) => {
    if (mine.has(p)) return false;
    const st = states.get(p);
    // played before: showing or not as it was left
    if (played.has(p)) return !(st?.visible ?? true);
    // first animated later: not in yet when that is an entrance
    const f = firstLater.get(p);
    return !!f && !keepsShowing(f.effect) && !f.exit;
  });
}

/**
 * Where a keyframe's title is written on its own page: a box of the Title Only layout, holding text
 * that is the keyframe's name and no part of the canvas, so nothing on the canvas lies behind it.
 */
function keyframeTitleBox(title: string | undefined, master: Master, size: SlideSize): Rect | undefined {
  if (!title || !hasLayout(master, 'title-only')) return undefined;
  const f = layoutFrames('title-only', size, master).find((x) => x.ph === 'title');
  return f ? { x1: f.x, y1: f.y, x2: f.x + f.w, y2: f.y + f.h } : undefined;
}

/**
 * hiddenAt for a slide's text played a paragraph at a time too: a text box goes only when none of its paragraphs
 * shows; else each paragraph not showing is a part of its own (`para`). `whole` are the slide's parts.
 */
function hiddenOnSlides(doc: Doc, whole: Part[], segs: Anim[][]): (j: number, between?: boolean) => Part[] {
  const read = new Map<number, string[] | null>();
  const paras = (id: number) => { let got = read.get(id); if (got === undefined) read.set(id, (got = captionParas(doc, id))); return got; };
  const each = segs.map((seg) => expandParas(seg, paras));
  const parts = splitParas(whole, each.flat(), (id) => paras(id)?.length ?? 1);
  const played = each.map((seg) => wholeOnParas(seg, parts)), one = new Set(parts);
  return (j, between) => {
    const gone = new Set(hiddenAt(parts, played, j, between));
    // (a text box split into its paragraphs has the same `sel` in each of them; one with no words never shows)
    const showing = new Set(parts.filter((p) => p.para !== undefined && !gone.has(p) && paras(minOf(p.sel.captions))?.[p.para]?.trim()).map((p) => p.sel));
    return [...whole.filter((p) => gone.has(p) || (p.kind === 'text' && !one.has(p) && !showing.has(p.sel))), ...[...gone].filter((p) => p.para !== undefined && showing.has(p.sel))];
  };
}

/** A keyframe's slide: its layout (Title Only when it has a title) and its drawing, with the title in the title's place. */
function keyframeSlide(src: Doc, view: Rect, title: string | undefined, master: Master, size: SlideSize, drop: Part[], shifts: Shift[] = [], keep: Part[] = [], held: Held[] = []): { layout: LayoutId; doc: Doc } {
  const doc = keyframeDoc(src, view, size, drop, shifts, keep, held);
  if (!title || !hasLayout(master, 'title-only')) return { layout: 'blank', doc };
  const styles = textStyles(master, 'title-only');
  doc.textStyles = styles;
  const f = layoutFrames('title-only', size, master).find((x) => x.ph === 'title');
  if (f) doc.bulk(() => doc.addCaption(putInBox({ ...frameFields(f, styles), runs: [{ text: title }] }, styles.title, styles.title.size ?? 18)));
  return { layout: 'title-only', doc };
}

/** The background of a keyframe's slide: the canvas's, cut to its window, as a picture (or the slide's own when it is plain). */
function keyBackground(s: SplitSlide, c: CanvasData, view: Rect, master: Master, size: SlideSize): Background | undefined {
  if (!hasLook(c)) return s.background;
  const base = backgroundColour(slideBackground(master, s.layout, s.background));
  const pic = canvasBackgroundPicture(c, size, view, base, slideColours(master, s.layout).textColor);
  return pic ? { kind: 'picture', src: pic.src, px: pic.px, fit: 'stretch' } : s.background;
}

let uids = 0;

/** Moving on by itself at once (as near as a slide's timing goes: none at all reads as not moving on by itself). */
const AT_ONCE = 0.01;

/**
 * A canvas slide as a slide for each keyframe (and one for each fly-over to pass through), as
 * PowerPoint and PDF pages show it; any other slide as it is.
 */
export function splitCanvas<S extends SplitSlide>(s: S, master: Master, size: SlideSize, n = 0): S[] {
  const c = s.canvas;
  if (!c?.keys.length) return [s];
  const uidNo = ++uids;
  const uid = `${s.id ?? n}.${Date.now().toString(36)}${uidNo.toString(36)}`;
  const parts = slideParts(s.doc);
  const stops = animStops(s.anims ?? [], c, size);
  const segs = stops.map((x) => x.anims);
  const hiddenOn = hiddenOnSlides(s.doc, parts, segs);
  // compound numbers link back to the slide where the compound was first shown
  const homes = c.show?.noLinks ? new Map<string, number>() : compoundHomes(s.doc, stops.map((x) => keyRect(c.keys[x.key], size)));
  const out: S[] = [];
  const at: number[] = [];
  const { advanceAfter: _, ...enter } = s.transition ?? { kind: 'none' as const, dur: 0 };
  const base = (view: Rect, drop: Part[], title: string | undefined, shifts: Shift[], held: Held[], keep: Part[] = []): Pick<SplitSlide, 'layout' | 'doc' | 'background'> => ({
    ...keyframeSlide(s.doc, view, title, master, size, drop, shifts, keep, held),
    background: keyBackground(s, c, view, master, size),
  });
  stops.forEach((stop, j) => {
    const k = c.keys[stop.key];
    const drop = hiddenOn(j);
    // (where the motion paths played so far have left things: the fly-over's slide shows the same)
    const shifts = shiftsAt(parts, segs, j, size);
    // (and the emphasis played so far: drawn, or played as the slide comes in where a drawing can't show it)
    const held = heldAfter(parts, segs.slice(0, j).flat(), size);
    const first = playedFirst(s.doc, parts, held, segs[j]);
    // (what this stop's own motion paths move: kept on its slide though it lies off it, so the path can bring it in)
    const moving = segs[j].filter((a) => a.effect === 'path').map((a) => partOf(parts, a.target)).filter((p): p is Part => !!p);
    const move = stop.move;
    const prev = j ? c.keys[stops[j - 1].key] : undefined;
    // a move that starts by itself: the slide before it moves on by itself (before a fly-over's slide goes in between)
    if (move && move.start !== 'click' && out.length) {
      const last = out[out.length - 1];
      last.transition = { ...(last.transition ?? { kind: 'none', dur: 0 }), advanceAfter: Math.max(AT_ONCE, move.delay) };
    }
    // a fly-over: through a zoomed-out slide that moves on by itself
    if (move && prev && move.move === 'fly') {
      const view = viewBetween(prev, k, 0.5, 'fly', size);
      const way = playedFirst(s.doc, parts, held, []);
      out.push({
        ...s, id: undefined, notes: '', notesKept: undefined, anims: way.anims, comments: undefined, canvas: undefined,
        ...base(view, hiddenOn(j, true), prev.title === k.title ? k.title : undefined, shifts, way.held),
        transition: { kind: 'morph', dur: Math.max(0.1, move.dur / 2), advanceAfter: AT_ONCE },
        part: { uid, index: 0, count: 0, via: true },
      });
    }
    const trans: Transition | undefined = !move ? (enter.kind !== 'none' ? enter : undefined)
      : move.move === 'cut' ? undefined
        : move.move === 'fade' ? { kind: 'fade', dur: Math.max(0.1, move.dur) }
          : { kind: 'morph', dur: Math.max(0.1, move.move === 'fly' ? move.dur / 2 : move.dur) };
    at.push(out.length);
    out.push({
      ...s,
      ...(j ? { id: undefined, notes: '', notesKept: undefined, comments: undefined } : {}),
      ...base(keyRect(k, size), drop, k.title, shifts, first.held, moving),
      // (a motion path is in fractions of the slide, and this slide shows `zoom` times the canvas a zoom-1 slide does:
      // scaled down by it, the path goes as far on the canvas as the show's does, playback.ts, and as far as the
      // later slides' shifts above say it did)
      anims: [...first.anims, ...stop.anims].map((a) => (a.effect === 'path' && a.path && k.zoom !== 1 ? { ...a, path: scalePath(a.path, 1 / k.zoom) } : a)),
      transition: trans,
      canvas: undefined,
      // (`moving`, this keyframe's own motion paths, has not played yet: those parts are drawn where
      // they are on the canvas, and are kept whole only so the window doesn't cut them; they move nothing)
      part: { uid, index: 0, count: 0, key: stop.key, view: keyRect(k, size), moved: !!(shifts.length || first.held.length), ...(() => { const t = keyframeTitleBox(k.title, master, size); return t ? { titleBox: t } : {}; })() },
    });
  });
  // the canvas slide's own timing moves on from its last keyframe
  if (s.transition?.advanceAfter !== undefined) {
    const last = out[out.length - 1];
    last.transition = { ...(last.transition ?? { kind: 'none', dur: 0 }), advanceAfter: s.transition.advanceAfter };
  }
  out.forEach((x, i) => { x.part = { ...x.part!, index: i, count: out.length }; });
  // links to the stops' slides: by the canvas slide's id for the first, by ids of their own for the rest
  const idOf = (j: number) => (j === 0 && s.id !== undefined ? s.id : PART_IDS + uidNo * 1000 + j);
  if (homes.size) {
    stops.forEach((_, j) => {
      const x = out[at[j]];
      if (j || s.id === undefined) x.id = idOf(j);
      x.doc.bulk(() => {
        for (const cap of [...x.doc.captions.values()]) {
          const id = compoundId(plainText(cap.runs));
          const home = id ? homes.get(id) : undefined;
          if (home !== undefined && home < j) x.doc.updateCaption(cap.id, { runs: cap.runs.map((r) => ({ ...r, link: `#slide=${idOf(home)}` })) });
        }
      });
    });
  }
  // the first carries the canvas slide itself, to come back whole
  out[0].part!.keep = {
    layout: s.layout, contents: s.doc.contents(), notes: s.notes, canvas: c, ...(s.notesLook && s.notesLook.text === s.notes ? { notesLook: s.notesLook } : {}),
    ...(s.anims?.length ? { anims: s.anims } : {}), ...(s.transition ? { transition: s.transition } : {}), ...(s.background ? { background: s.background } : {}),
    ...(s.hideGraphics ? { hideGraphics: true } : {}), ...(s.hidden ? { hidden: true } : {}),
  };
  return out;
}

/** Ids given to a canvas slide's later slides in a file, for links to them (far past any slide's own). */
const PART_IDS = 900_000_000;

/** A deck's slides with each canvas slide split into a slide for each keyframe. */
export function splitCanvases<S extends SplitSlide>(slides: S[], master: Master, size: SlideSize): S[] {
  return slides.some((s) => s.canvas) ? slides.flatMap((s, i) => splitCanvas(s, master, size, i)) : slides;
}

// ---------------------------------------------------------------- telling PowerPoint's changes apart

const COLORS = new Set(['srgbClr', 'schemeClr', 'prstClr', 'sysClr', 'scrgbClr', 'hslClr']);
const RUN_LOOKS = new Set(['rPr', 'defRPr']);
/** Where a shape's or a table cell's fill and line are. */
const SHAPE_LOOKS = new Set(['spPr', 'tcPr']);

/**
 * The look bits of the print (what a change in PowerPoint's Format pane, Font or Paragraph group
 * makes), for an element named `local` inside the elements `up` (outermost first). Only what
 * PowerPoint keeps as it was when it saves a slide nobody changed: colors and their changes, no
 * fill, line widths, dashes and arrowheads, shape types, turns and flips, paragraph alignment, and
 * bold, italic, underline, strikethrough, raised or lowered text, size and font.
 */
function lookBit(local: string, get: (name: string) => string | null, up: readonly string[]): string | null {
  const parent = up[up.length - 1] ?? '';
  const shape = up.some((n) => SHAPE_LOOKS.has(n)), run = up.some((n) => RUN_LOOKS.has(n));
  if (local === 'xfrm') {
    const turn = `${get('rot') ?? ''}${get('flipH') === '1' || get('flipH') === 'true' ? 'h' : ''}${get('flipV') === '1' || get('flipV') === 'true' ? 'v' : ''}`;
    return turn && turn !== '0' ? `T${turn}` : null;
  }
  if (local === 'prstGeom') return `g${get('prst') ?? ''}`;
  if (local === 'pPr') { const a = get('algn'); return a && a !== 'l' ? `a${a}` : null; }
  if (!shape && !run && !RUN_LOOKS.has(local)) return null;
  const where = up.includes('ln') || /^ln[LRTB]|^lnTlToBr|^lnBlToTr/.test(parent) ? 'l' : run ? 'r' : 'f';
  if (COLORS.has(local)) return `c${where}${local}${get('val') ?? get('lastClr') ?? ''}`;
  if (COLORS.has(parent)) return `m${local}${get('val') ?? ''}`;
  if (local === 'noFill') return `x${where}`;
  if ((local === 'ln' || /^ln[LRTB]$/.test(local)) && shape) return `w${local}${get('w') ?? ''}`;
  if (local === 'prstDash') return `d${get('val') ?? ''}`;
  if (local === 'headEnd' || local === 'tailEnd') return `e${local}${get('type') ?? ''}`;
  if (RUN_LOOKS.has(local)) {
    const on = (k: string, off: string) => { const v = get(k); return v !== null && v !== '0' && v !== 'false' && v !== off; };
    const base = Number(get('baseline') ?? 0);
    const look = `${on('b', '0') ? 'b' : ''}${on('i', '0') ? 'i' : ''}${on('u', 'none') ? 'u' : ''}${on('strike', 'noStrike') ? 's' : ''}${base > 0 ? '^' : base < 0 ? '_' : ''}${get('sz') ?? ''}`;
    // (a run with no look of its own adds nothing: PowerPoint may add one that only names the language)
    return look ? `r${look}` : null;
  }
  if (local === 'latin' && run) return `F${get('typeface') ?? ''}`;
  return null;
}

/**
 * A print of what a slide holds: each shape's name, place and size and its text, in order, from
 * its shape tree, and (prints starting "v2.") its fills, lines and text looks. PowerPoint keeps all
 * of these as they were when it saves a slide nobody changed. `old`: the print as files saved
 * before the looks counted have it, to compare with theirs.
 */
export function slidePrint(tree: Element, old = false): string {
  const bits: string[] = [];
  const up: string[] = [];
  const walk = (el: Element) => {
    const n = el.localName;
    if (n === 'cNvPr') bits.push(`n${el.getAttribute('name') ?? ''}`);
    else if ((n === 'off' || n === 'ext') && el.parentElement?.localName === 'xfrm') bits.push(`${n}${el.getAttribute('x') ?? el.getAttribute('cx')},${el.getAttribute('y') ?? el.getAttribute('cy')}`);
    else if (n === 't' && el.namespaceURI?.includes('drawingml')) bits.push(`t${el.textContent ?? ''}`);
    else if (!old) { const b = lookBit(n, (k) => el.getAttribute(k), up); if (b) bits.push(b); }
    up.push(n);
    for (const k of Array.from(el.children)) walk(k);
    up.pop();
  };
  walk(tree);
  return old ? printOf(bits) : `v2.${printOf(bits)}`;
}

/** Whose pictures a slide shows: for each name in the Selection Pane, the prints of the pictures under it (an SVG's and its bitmap's). */
export type PicturePrints = Record<string, string[]>;

/**
 * The pictures of a shape tree as written here, by the name of what shows each, so that one put in another's
 * place in PowerPoint (Change Picture, which leaves its name, place and size) is seen: slidePrint doesn't tell it.
 * `print` gives the picture of a relationship id, or undefined for one it doesn't know: a name with one of
 * those is left out.
 */
export function picturePrintsXml(xml: string, print: (id: string) => string | undefined): PicturePrints {
  const out = new Map<string, Set<string>>(), unsure = new Set<string>();
  let name = '';
  // (not what stands in for something in older programs, mc:Fallback, whose pictures PowerPoint makes again)
  for (const m of xml.replace(/<mc:Fallback>.*?<\/mc:Fallback>/gs, '').matchAll(/<[\w.-]+:cNvPr\s(?:[^>"]|"[^"]*")*>|<[\w.-]+:(?:blip|svgBlip)\s(?:[^>"]|"[^"]*")*>/g)) {
    if (/^<[\w.-]+:cNvPr\s/.test(m[0])) { name = unescape(/\sname="([^"]*)"/.exec(m[0])?.[1] ?? ''); continue; }
    const id = /\sr:embed="([^"]*)"/.exec(m[0])?.[1];
    if (!id) continue;
    const p = print(id);
    if (p === undefined) unsure.add(name);
    else out.set(name, (out.get(name) ?? new Set()).add(p));
  }
  return Object.fromEntries([...out].filter(([n]) => !unsure.has(n)).map(([n, p]) => [n, [...p]]));
}

/** Whether a slide's shape tree shows a picture that was not there under its name when the slide was saved (`was`: picturePrintsXml). */
export function pictureReplaced(tree: Element, was: unknown, print: (id: string) => string | null): boolean {
  if (!was || typeof was !== 'object') return false;
  const known = new Map(Object.entries(was).filter((e): e is [string, string[]] => Array.isArray(e[1])));
  if (!known.size) return false;
  let name = '';
  const walk = (el: Element): boolean => {
    if (el.localName === 'Fallback') return false;
    if (el.localName === 'cNvPr') name = el.getAttribute('name') ?? '';
    return (el.localName === 'blip' && other(el)) || Array.from(el.children).some(walk);
  };
  const other = (el: Element): boolean => {
    const prints = known.get(name);
    if (!prints) return false;
    // (one picture: its SVG, or the bitmap beside it, which PowerPoint may have made again)
    const ids = [el, ...Array.from(el.getElementsByTagNameNS('*', 'svgBlip'))].map((e) => Array.from(e.attributes).find((a) => a.localName === 'embed')?.value).filter((x): x is string => !!x);
    return ids.length > 0 && !ids.some((id) => { const p = print(id); return p !== null && prints.includes(p); });
  };
  return walk(tree);
}

/** The print's bits as a short text: how many, and an FNV-1a hash of them in hex. */
function printOf(bits: string[]): string {
  let h = 0x811c9dc5;
  const s = bits.join('\u0001');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${bits.length}.${h.toString(16)}`;
}

// (a number with no character, past U+10FFFF, NUL or a surrogate half, is left as written)
const unescape = (t: string) => t.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m: string, hex: string, dec: string, name: string) => {
  if (!hex && !dec) return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()];
  return charOfNumber(hex ? parseInt(hex, 16) : Number(dec)) ?? m;
});

/**
 * slidePrint (the "v2." one) of a shape tree as written here (well-formed, without a DOCTYPE), read straight from
 * its text: the same print, without parsing it into a document.
 */
export function slidePrintXml(xml: string): string {
  const bits: string[] = [];
  // each open element: its name, its namespaces, and its text so far
  const stack: { name: string; ns: Map<string, string>; text: string }[] = [];
  // (the open elements' names, outermost first, for the look bits)
  const names: string[] = [];
  // (one pattern for each attribute name asked for, made once: the names are this file's own)
  const finders = new Map<string, RegExp>();
  const attr = (attrs: string, name: string): string | null => {
    let re = finders.get(name);
    if (!re) finders.set(name, (re = new RegExp(`(?:^|\\s)${name.replace(':', '\\:')}\\s*=\\s*("([^"]*)"|'([^']*)')`)));
    const m = re.exec(attrs);
    return m ? unescape(m[2] ?? m[3]) : null;
  };
  const tag = /<(\/?)([\w.-]+(?::[\w.-]+)?)((?:(?:[^>"'\w.-]|"[^"]*"|'[^']*')(?:[^>"']|"[^"]*"|'[^']*')*?)??)(\/?)>|<\?[^>]*\?>|<!--[\s\S]*?-->|([^<]+)/g;
  // (up to the last ">": no tag ends after it, and each "<" there would be searched to the end)
  for (const m of xml.slice(0, xml.lastIndexOf('>') + 1).matchAll(tag)) {
    const [, close, qname, attrs = '', empty, text] = m;
    if (text !== undefined) { if (stack.length) stack[stack.length - 1].text += unescape(text); continue; }
    if (!qname) continue;
    const top = stack[stack.length - 1];
    if (close) {
      const el = stack.pop();
      names.pop();
      if (el?.name === 't' && el.ns.get(qname.includes(':') ? qname.split(':')[0] : '')?.includes('drawingml')) bits.push(`t${el.text}`);
      continue;
    }
    const ns = new Map(top?.ns ?? []);
    for (const d of attrs.matchAll(/xmlns(?::([\w.-]+))?\s*=\s*("([^"]*)"|'([^']*)')/g)) ns.set(d[1] ?? '', unescape(d[3] ?? d[4]));
    const [prefix, local] = qname.includes(':') ? qname.split(':') : ['', qname];
    if (local === 'cNvPr') bits.push(`n${attr(attrs, 'name') ?? ''}`);
    else if ((local === 'off' || local === 'ext') && top?.name === 'xfrm') bits.push(`${local}${attr(attrs, 'x') ?? attr(attrs, 'cx')},${attr(attrs, 'y') ?? attr(attrs, 'cy')}`);
    else if (local !== 't') { const b = lookBit(local, (k) => attr(attrs, k), names); if (b) bits.push(b); }
    const el = { name: local, ns, text: '' };
    if (empty) { if (local === 't' && ns.get(prefix)?.includes('drawingml')) bits.push('t'); }
    else { stack.push(el); names.push(local); }
  }
  return `v2.${printOf(bits)}`;
}
