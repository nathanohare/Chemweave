// Playing slides as in a slide show: transitions between slides, and the animations of each
// slide's objects, click by click. The slide show (F5) and the previews in the Transitions and
// Animations tabs both use this.
//
// Each slide is painted once: its page with everything that doesn't move, and each part that has
// an animation on a layer of its own. A frame of the show is then those pictures put together
// (faded, wiped or moved as the animations say), so even big slides play smoothly.

import { Doc, applyBase, captionBase, flipsFreely, frozenStereo, pictureRadius, type Arrow, type Caption, type Media, type Shape } from '../model';
import { shapeDef } from '../render/picture-fx';
import { flatten, insideOutline, moveSteps } from '../design/geo';
import { playableUrl, playWindow, volumeAt } from './media';
import { layoutText, PPT_SINGLE } from '../text/layout';
import { measureText } from '../render/renderer';
import { linkAtPoint } from '../links';
import { keptHash } from '../long-hash';
import { turnAbout } from '../geom';
import type { Deck } from './deck';
import { paintSlide, drawDrawing, drawCanvasUnder, drawScreen, drawKeyTitle, pageBase, type SlidePage } from './slide-view';
import { docsBehind } from './behind';
import { drawVeil } from './canvas-look';
import { cameraAt, compoundId, distanceDur, isCamera, keyRect, keysBounds, shownRect, slidePlace, slideShaped, timedCamera, unionRect, viewBetween, type CameraAt, type CanvasData, type Keyframe } from './canvas';
import { selectionBox } from '../editor/arrange';
import { stackItems } from '../editor/stacking';
import { figureHeld } from '../editor/frames';
import { clipConvex } from '../render/fills';
import { isHidden } from '../live/visible';
import { paintedBox, shapeBox, shapeHit, shapeMid, shapeTurn } from '../objects';
import { plainMeasure } from '../chem/reaction';
import type { Rect, Vec } from '../geom';
import type { Selection } from '../editor/editor';
import { plainText } from '../richtext';
import { fitParas, lineGroups } from '../text/paragraphs';
import { Turner } from './turn-render';
import { isSameView } from './turn3d';
import {
  buildSteps, partStates, slideParts, partOf, hostOf, mainAnims, triggerSeqs, captionParas, splitParas, expandParas, moved, wholeOnParas,
  type Anim, type Emph, type Part, type PartState, type Step, type Transition, type Side,
} from './animation';
import { filledAsOutline, openCurve } from './held-emphasis';

export { captionParas };

const ease = (p: number) => 1 - (1 - p) ** 3;
/** The longest a click on a canvas slide takes to play backwards (seconds): longer ones are sped up. */
const BACK_MAX = 2;

/** A part lifted off the slide to move on its own: its picture, where it goes, and (Turn in 3-D) what draws it turned. */
interface Layer {
  part: Part; canvas: HTMLCanvasElement; box: Rect; x: number; y: number;
  turner?: Turner;
  turned?: { canvas: HTMLCanvasElement; key: string };
  /** `turned` in the colours of its Colour Changes, each with the `key` it was made from. */
  turnedTints?: Map<string, { canvas: HTMLCanvasElement; key: string }>;
  /** It moves (a motion path, Fly In...): painted whole, off the slide too, since it can come on (draw() cuts to the slide). */
  roams?: boolean;
}

/**
 * A copy of the slide's drawing with only some of its objects (kept with their ids), with the
 * highlights on the atoms and bonds in `strip` taken off.
 */
function subDoc(doc: Doc, keep: (kind: 'atom' | 'caption' | 'arrow' | 'shape', id: number) => boolean, strip?: Selection): Doc {
  const c = doc.contents();
  const d = new Doc();
  d.style = doc.style;
  d.background = doc.background;
  d.textStyles = doc.textStyles;
  const atoms = c.atoms.filter((a) => keep('atom', a.id)).map((a) => (strip?.atoms.has(a.id) ? { ...a, highlight: undefined, hl: undefined } : a));
  const ids = new Set(atoms.map((a) => a.id)), bonds = c.bonds.filter((b) => ids.has(b.a1) && ids.has(b.a2));
  // (of its own atoms and bonds only: a slide has a copy for each part that moves)
  d.stereo = frozenStereo(doc.stereo, ids, bonds.map((b) => b.id), true);
  d.restoreContents({
    atoms, bonds: bonds.map((b) => (strip?.bonds.has(b.id) ? { ...b, highlight: undefined, hl: undefined } : b)),
    captions: c.captions.filter((x) => keep('caption', x.id)), arrows: c.arrows.filter((x) => keep('arrow', x.id)), shapes: c.shapes.filter((x) => keep('shape', x.id)),
  });
  return d;
}

/** A highlight on its own: its atoms and bonds (and its bonds' atoms), drawing nothing but the highlight. */
export function highlightDoc(doc: Doc, h: Selection): Doc {
  const atoms = new Set(h.atoms);
  for (const id of h.bonds) { const b = doc.bonds.get(id); if (b) { atoms.add(b.a1); atoms.add(b.a2); } }
  const others: Selection = { atoms: new Set([...atoms].filter((id) => !h.atoms.has(id))), bonds: new Set([...doc.bonds.keys()].filter((id) => !h.bonds.has(id))), captions: new Set(), arrows: new Set(), shapes: new Set() };
  const d = subDoc(doc, (kind, id) => kind === 'atom' && atoms.has(id), others);
  d.onlyHighlights = true;
  return d;
}

const inPart = (part: Part, kind: 'atom' | 'caption' | 'arrow' | 'shape', id: number) =>
  part.kind !== 'highlight' && (kind === 'atom' ? part.sel.atoms : kind === 'caption' ? part.sel.captions : kind === 'arrow' ? part.sel.arrows : part.sel.shapes).has(id);

/** A text box's paragraphs as the lines each has: more than one where it has line breaks, as a PowerPoint file has them. */
export function captionGroups(doc: Doc, id: number): number[][] | null {
  const c = doc.captions.get(id);
  return c ? lineGroups(fitParas(c.paras, plainText(c.runs).split('\n').length)) : null;
}

/** The band of the slide (points) each paragraph of a text box takes, top to bottom. */
export function paraBands(doc: Doc, id: number): Rect[] {
  const c = doc.captions.get(id);
  if (!c) return [];
  const base = c.ph ? doc.textStyles?.[c.ph] : captionBase(doc.style);
  const lay = layoutText({ ...(base ? { ...c, runs: applyBase(c.runs, base) } : c), single: PPT_SINGLE }, base?.size ?? doc.style.captionSize, (t, s, family, style) => measureText(t, s, family, style));
  const x1 = c.x + lay.box.x1, x2 = c.x + lay.box.x2;
  const n = plainText(c.runs).split('\n').length;
  const out: Rect[] = [];
  const byPara: (typeof lay.lines)[] = Array.from({ length: n }, () => []);
  for (const l of lay.lines) byPara[l.para]?.push(l);
  for (const lines of byPara) {
    if (!lines.length) { out.push({ x1: 0, y1: 0, x2: 0, y2: 0 }); continue; }
    const y1 = c.y + Math.min(...lines.map((l) => l.y - l.ascent)), y2 = c.y + Math.max(...lines.map((l) => l.y + l.descent));
    out.push({ x1, y1, x2, y2 });
  }
  return out;
}

/** A video or sound on the slide in the show: its picture's place on the canvas, in CSS pixels. */
/** Where a video or sound goes in the show, in CSS pixels on the canvas: its box, and `rot`, the degrees it is turned about the box's middle. */
export interface MediaSpot {
  id: number; media: Media; x: number; y: number; w: number; h: number; rot?: number;
  /** How solid its animations have it so far (Transparency, a Fade), when not fully: 0 to 1. */
  alpha?: number;
  /** Its corners as a Wipe shows it so far, from its own top left corner, as parts of its width and height before it is turned. */
  wipe?: Vec[];
  /** On its way over an edge of the slide (Fly In, Fly Out): cut at the slide's edge. */
  flying?: boolean;
}

/** Whether a point (CSS pixels on the canvas) is on a video or sound where it shows, turned as it is. */
export function onSpot(s: { x: number; y: number; w: number; h: number; rot?: number }, px: number, py: number): boolean {
  const q = s.rot ? turnAbout({ x: px, y: py }, { x: s.x + s.w / 2, y: s.y + s.h / 2 }, -s.rot) : { x: px, y: py };
  return q.x >= s.x && q.x <= s.x + s.w && q.y >= s.y && q.y <= s.y + s.h;
}

/**
 * Where each part stands in the slide's drawing order, as the renderer draws it (the usual layers,
 * or Format > Order, across structures, text, arrows and shapes alike): the front-most place any
 * of its things has.
 */
function frontRanks(doc: Doc, parts: Part[]): Map<Part, number> {
  const at = new Map<string, number>();
  stackItems(doc).forEach((it, i) => { for (const id of it.ids) at.set(`${it.kind === 'structure' ? 'atom' : it.kind}${id}`, i); });
  const out = new Map<Part, number>();
  for (const p of parts) {
    let r = -1;
    for (const [kind, ids] of [['atom', p.sel.atoms], ['caption', p.sel.captions], ['arrow', p.sel.arrows], ['shape', p.sel.shapes]] as const) {
      for (const id of ids) r = Math.max(r, at.get(`${kind}${id}`) ?? -1);
    }
    out.set(p, r);
  }
  return out;
}

const overlap = (a: Rect, b: Rect) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
/** Everywhere: for an effect that takes a part away from its box (it flies, travels a path, grows or spins). */
const ANYWHERE: Rect = { x1: -1e6, y1: -1e6, x2: 1e6, y2: 1e6 };
/** Effects that keep a part within its own box. */
/** The most pixels a moving part's own canvas may have (Safari's canvas area limit is about 16.7 million). */
const MAX_LAYER_PIXELS = 16e6;
const STAYS_PUT = new Set<string>(['appear', 'fade', 'wipe', 'transparency', 'colour']);

/**
 * Whether a shape hides what is behind it from a click at p: a picture, a table or a filled shape
 * that is not wholly see-through, where its own outline takes in p (not its box: an oval's corners
 * or a turned shape's box leave what is behind them clickable).
 */
const covers = (s: Shape, p: Vec): boolean => {
  const solid = (t: number | undefined) => (t ?? 0) < 1;
  // (a picture's own Transparency, Format Picture's slider, is its effects' alpha: the shape's
  // transparency is not drawn on a picture, so it doesn't make one see-through to a click either)
  // (a chart or an equation is drawn from its data, whatever its alpha says)
  const block = s.kind === 'picture' ? solid(s.fx?.alpha) || !!s.chart || !!s.math : s.kind === 'table' ? solid(s.transparency) : (!!s.filled && solid(s.transparency)) || (!!s.picFill && solid(s.picFill.transparency));
  if (!block || !shapeHit(s.filled ? s : { ...s, filled: true }, p, 0)) return false;
  return s.kind !== 'picture' || insidePicture(s, p);
};

/**
 * Whether p (a point on the slide inside a picture's box) is inside the picture as drawn: a
 * picture cut to a shape or with rounded corners leaves its box's corners clear, as the renderer
 * cuts them (drawPicture).
 */
function insidePicture(s: Shape, p: Vec): boolean {
  const mid = shapeMid(s), rot = shapeTurn(s);
  let q = rot ? turnAbout(p, mid, -rot) : p;
  // (a flipped picture is mirrored about its middle inside its turn, as the renderer draws it)
  if ((s.flipH || s.flipV) && flipsFreely(s)) q = { x: s.flipH ? 2 * mid.x - q.x : q.x, y: s.flipV ? 2 * mid.y - q.y : q.y };
  const x1 = Math.min(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
  const cut = shapeDef(s.fx?.shape);
  // (a chart or an equation is drawn from its data, never cut to a shape: its whole box is it)
  if (cut) return s.chart || s.math ? true : insideOutline(flatten(moveSteps(cut.draw(w, h).body, x1, y1)), q);
  const r = pictureRadius(s.look, w, h);
  if (r <= 0) return true;
  // (outside the corner squares the box is the picture; inside one, within the corner's circle)
  const cx = Math.max(x1 + r, Math.min(x1 + w - r, q.x)), cy = Math.max(y1 + r, Math.min(y1 + h - r, q.y));
  return Math.hypot(q.x - cx, q.y - cy) <= r;
}

/** A slide's drawing without the icons of sounds set to Hide During Show (they still play), which no picture of the show has in it, and those sounds. */
function withoutHiddenSounds(doc: Doc): { doc: Doc; hidden: Shape[] } {
  const hidden = [...doc.shapes.values()].filter((x) => x.video?.audio && x.video.hide && !x.hidden);
  if (!hidden.length) return { doc, hidden };
  const ids = new Set(hidden.map((x) => x.id));
  return { doc: subDoc(doc, (kind, id) => !(kind === 'shape' && ids.has(id))), hidden };
}

/**
 * A slide's parts as its animations play them (text played a paragraph at a time: an animation for each
 * paragraph, and a part for each), with the animations that have something to play. `whole`: the parts
 * before that, none worked out (nor any part) for a slide with no animations.
 */
function playedParts(doc: Doc, anims: Anim[]): { whole?: Part[]; parts: Part[]; live: Anim[] } {
  const all = expandParas(anims, (id) => captionParas(doc, id), undefined, (id) => captionGroups(doc, id));
  if (!all.length) return { parts: [], live: [] };
  // (the slide's parts are worked out once: telling them apart is slow on a slide with a lot on it)
  const whole = slideParts(doc);
  const parts = splitParas(whole, all, (id) => captionParas(doc, id)?.length ?? 1);
  // a keyframe move moves no part, but it is a step of the show all the same
  // (an effect on the whole of a text box played a paragraph at a time goes on each of its paragraphs)
  const live = wholeOnParas(all, parts).filter((a) => isCamera(a) || (partOf(parts, a.target) && (!a.trigger || partOf(whole, a.trigger))));
  return { whole, parts, live };
}

/** Whether a part is one shape and nothing else. */
const onlyThis = (sel: Part['sel']): boolean => sel.shapes.size === 1 && !sel.atoms.size && !sel.captions.size && !sel.arrows.size;

/** One slide, painted ready to play at one size. */
export class SlideFrames {
  readonly steps: Step[];
  /** Which videos (by their picture's id) play over the slide now, with a frame of their own showing: set by the show. */
  playing: ((id: number) => boolean) | null = null;
  private base = document.createElement('canvas');
  /** Each moving part painted on its own, cut to its box; `x`, `y`: where its canvas goes (device pixels). */
  private layers: Layer[] = [];
  private parts: Part[] = [];
  /** Where the slide sits on the canvas: its corner and scale (CSS pixels per point). */
  private at = { x: 0, y: 0, k: 1 };

  constructor(private page: SlidePage, private doc: Doc, private anims: Anim[], w: number, h: number, private dpr: number, fill: string | null) {
    // a sound's icon hidden during the show isn't painted (it still plays)
    const heard = withoutHiddenSounds(doc);
    this.hiddenMedia = heard.hidden;
    doc = this.doc = heard.doc;
    const { whole, parts, live } = playedParts(doc, anims);
    this.parts = parts;
    this.anims = live;
    this.steps = buildSteps(mainAnims(live));
    for (const [key, g] of triggerSeqs(live)) {
      const part = partOf(whole ?? slideParts(doc), g.trigger);
      if (part) this.triggers.set(key, { part, steps: buildSteps(g.anims.map((a, k) => (k ? a : { ...a, start: 'click' as const }))) });
    }
    const moving = new Set(live.map((a) => partOf(this.parts, a.target)).filter((x): x is Part => !!x));
    // a highlight that moves on its own is drawn under its structure, so the structure comes
    // off the page too (drawn over the highlight, without it)
    const lifted = new Set(moving);
    const strip: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    for (const p of moving) {
      if (p.kind !== 'highlight') continue;
      const host = hostOf(this.parts, p);
      if (host) lifted.add(host);
      for (const id of p.sel.atoms) strip.atoms.add(id);
      for (const id of p.sel.bonds) strip.bonds.add(id);
    }
    // a text box played a paragraph at a time: all its paragraphs come off the page
    for (const p of this.parts) if (p.para !== undefined) lifted.add(p);
    // where a part is on the page (its pictures' and shapes' glow, shadow and reflection too; a paragraph, its own band)
    const boxMemo = new Map<Part, Rect>();
    // (a text box is laid out once for all its paragraphs, and kept as one drawing to paint each of them from)
    const bands = new Map<number, Rect[]>();
    const bandsOf = (id: number): Rect[] => { let b = bands.get(id); if (!b) bands.set(id, (b = paraBands(doc, id))); return b; };
    const boxes = new Map<number, Doc>();
    const boxDrawing = (id: number): Doc => {
      let b = boxes.get(id);
      if (!b) boxes.set(id, (b = subDoc(doc, (kind, x) => kind === 'caption' && x === id)));
      return b;
    };
    // the parts an effect takes away from their boxes, and the ones turned in 3-D
    const roamers = new Set(live.filter((a) => !STAYS_PUT.has(a.effect)).map((a) => partOf(this.parts, a.target)));
    const turned = new Set(live.filter((a) => a.effect === 'turn3d').map((a) => partOf(this.parts, a.target)));
    const boxOfPart = (part: Part): Rect => {
      let r = boxMemo.get(part);
      if (r) return r;
      if (part.para !== undefined) {
        const id = Math.min(...part.sel.captions);
        const band = bandsOf(id)[part.para] ?? { x1: 0, y1: 0, x2: 0, y2: 0 };
        // (room for the paragraph's side bearings)
        r = { x1: band.x1 - 8, y1: band.y1 - 2, x2: band.x2 + 8, y2: band.y2 + 2 };
      } else {
        // (text measured as it is laid out, so a caption's picture holds all of its text)
        let b = selectionBox(doc, part.sel, plainMeasure(doc)) ?? { x1: 0, y1: 0, x2: page.size.w, y2: page.size.h };
        for (const id of part.sel.shapes) { const s = doc.shapes.get(id); if (s) b = unionRect(b, paintedBox(s, doc.style.lineWidth)); }
        // room for frames, shadows, glows and arrowheads
        const pad = part.kind === 'highlight' ? doc.style.bondLength : 8;
        r = { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad };
      }
      boxMemo.set(part, r);
      return r;
    };
    // what lies in front of an animated part stays in front of it, where it goes: such parts are painted over it as layers, in the
    // renderer's drawing order (a part that does not overlap it, or lies behind it, stays on the page; a highlight is part of its
    // structure's picture, and is not painted a second time)
    const rank = frontRanks(doc, this.parts);
    const inOrder = this.parts.map((_, i) => i).sort((a, b) => (rank.get(this.parts[a])! - rank.get(this.parts[b])!) || a - b).map((i) => this.parts[i]);
    // (empty text boxes, as placeholders not typed into, draw nothing and stay where they are)
    const blank = (p: Part) => p.kind === 'text' && [...p.sel.captions].every((id) => !doc.captions.get(id)?.runs.some((r) => r.text.trim()));
    const reach: Rect[] = [];
    for (const p of inOrder) {
      if (lifted.has(p)) {
        reach.push(moving.has(p) && roamers.has(p) ? ANYWHERE : boxOfPart(p));
      } else if (reach.length && p.kind !== 'highlight' && !blank(p)) {
        const b = boxOfPart(p);
        if (reach.some((r) => overlap(r, b))) { lifted.add(p); reach.push(b); }
      }
    }
    const out = [...lifted];
    const still = lifted.size ? subDoc(doc, (kind, id) => !out.some((p) => inPart(p, kind, id)), strip) : doc;
    // (a canvas slide's frames are its drawing alone, on a clear canvas: the show draws its
    // background and screen layer under it for wherever the view is)
    this.at = paintSlide(this.base, w, h, dpr, page, still, page.view ? null : fill, !page.view);
    // (in drawing order, back to front)
    for (const part of inOrder.filter((p) => lifted.has(p))) {
      let box: Rect = boxOfPart(part), one: Doc, turner: Turner | undefined;
      if (part.para !== undefined) {
        // the text box painted in the band of its paragraph, so the paragraph can move on its own
        one = boxDrawing(Math.min(...part.sel.captions));
      } else {
        one = part.kind === 'highlight' ? highlightDoc(doc, part.sel) : subDoc(doc, (kind, id) => inPart(part, kind, id), strip);
        // turned in 3-D: room for it at any angle
        if (part.kind === 'drawing' && turned.has(part)) {
          turner = new Turner(one);
          const r = turner.reach + doc.style.bondLength;
          const c = turner.centre;
          box = { x1: Math.min(box.x1, c.x - r), y1: Math.min(box.y1, c.y - r), x2: Math.max(box.x2, c.x + r), y2: Math.max(box.y2, c.y + r) };
        }
      }
      // a canvas only the size of the part's box, not of the whole screen (a part that moves may
      // start off the slide and come on: its whole box, wherever it is, unless that is too big for
      // a canvas, when up to a screen beyond each edge of the slide is kept)
      const { x: ox, y: oy, k } = this.at;
      const W = this.base.width, H = this.base.height;
      const px = { x1: Math.floor((ox + box.x1 * k) * dpr), y1: Math.floor((oy + box.y1 * k) * dpr), x2: Math.ceil((ox + box.x2 * k) * dpr), y2: Math.ceil((oy + box.y2 * k) * dpr) };
      const roams = roamers.has(part);
      const whole = roams && (px.x2 - px.x1) * (px.y2 - px.y1) <= MAX_LAYER_PIXELS;
      const lo = (n: number) => (whole ? -Infinity : roams ? -n : 0), hi = (n: number) => (whole ? Infinity : roams ? 2 * n : n);
      const x = Math.max(lo(W), Math.min(hi(W), px.x1)), y = Math.max(lo(H), Math.min(hi(H), px.y1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.min(hi(W), px.x2) - x);
      canvas.height = Math.max(1, Math.min(hi(H), px.y2) - y);
      const L: Layer = { part, canvas, box, x, y, ...(turner && !turner.empty ? { turner } : {}), ...(roams ? { roams } : {}) };
      this.paintLayer(L, one, part.para !== undefined);
      this.layers.push(L);
    }
  }

  /** A layer's part turned to `view` (Turn in 3-D), painted on a canvas of its own. */
  private turnedLayer(L: Layer, view: number[]): HTMLCanvasElement {
    const key = view.map((v) => v.toFixed(5)).join(',');
    if (L.turned?.key === key) return L.turned.canvas;
    const canvas = L.turned?.canvas ?? document.createElement('canvas');
    canvas.width = L.canvas.width;
    canvas.height = L.canvas.height;
    this.paintLayer({ canvas, box: L.box, x: L.x, y: L.y, roams: L.roams }, L.turner!.at(view));
    L.turned = { canvas, key };
    return canvas;
  }

  /** Paint a part (`one`: a drawing of it alone, or `inBand`, of the text box it is a paragraph of) on its layer's canvas, in its place on the slide. */
  private paintLayer(L: { canvas: HTMLCanvasElement; box: Rect; x: number; y: number; roams?: boolean }, one: Doc, inBand = false): void {
    const ctx = L.canvas.getContext('2d');
    if (!ctx) return;
    const { x, y, k } = this.at, d = this.dpr, shown = L.roams ? ANYWHERE : shownRect(this.page);
    ctx.setTransform(k * d, 0, 0, k * d, x * d - L.x, y * d - L.y);
    // nothing spills outside the slide (draw() cuts a part that moves to it where it is), or outside the part's box
    const r = { x1: Math.max(shown.x1, L.box.x1), y1: Math.max(shown.y1, L.box.y1), x2: Math.min(shown.x2, L.box.x2), y2: Math.min(shown.y2, L.box.y2) };
    ctx.beginPath();
    ctx.rect(r.x1, r.y1, Math.max(0, r.x2 - r.x1), Math.max(0, r.y2 - r.y1));
    ctx.clip();
    drawDrawing(ctx, one, inBand ? L.box : undefined);
  }

  /** How the parts stand with `done` steps played and nothing running (for the pointer, which asks on every move). */
  private idleMemo: { key: string; states: Map<Part, PartState> } | null = null;
  /** (`fired`: the clicks of the triggers' sequences played so far, which bring in what they are set to) */
  private statesAt(done: number, fired?: Map<string, { done: number; t: number }>): Map<Part, PartState> | null {
    if (!this.layers.length) return null;
    const key = `${done}|${fired ? [...fired].map(([k, f]) => `${k}:${f.done}`).join(',') : ''}`;
    if (this.idleMemo?.key !== key) this.idleMemo = { key, states: partStates(this.parts, this.anims, done, -1, fired, this.page.size) };
    return this.idleMemo.states;
  }

  /**
   * Is the shape or text on the slide showing with `done` steps played? (One not yet come in, or gone out, can't be clicked.)
   * Text that comes in a paragraph at a time is showing where `para` is in (`para`: the paragraph at the point, when it is known).
   */
  private showing(done: number, kind: 'shapes' | 'captions', id: number, fired?: Map<string, { done: number; t: number }>, para?: number): boolean {
    const states = this.statesAt(done, fired);
    if (!states) return true;
    const mine = this.layers.filter((l) => l.part.sel[kind].has(id));
    if (!mine.length) return true;
    const by = para !== undefined ? mine.find((l) => l.part.para === para) : undefined;
    if (by) return states.get(by.part)?.visible ?? true;
    // (no paragraph known, or the text is not played by paragraphs: showing when any of its parts is)
    return mine.some((l) => states.get(l.part)?.visible ?? true);
  }

  private sharing = new Map<Part, Layer[]>();
  private triggerBoxes = new Map<Part, Rect | null>();

  /** Is a part of the slide showing with `done` steps played (any of its pieces that are animated)? */
  private partShowing(done: number, part: Part, fired?: Map<string, { done: number; t: number }>): boolean {
    const states = this.statesAt(done, fired);
    if (!states) return true;
    // (the layers a part shares things with are found once: this is asked at every pointer move over a trigger)
    let mine = this.sharing.get(part);
    if (!mine) {
      const kinds = ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const;
      this.sharing.set(part, (mine = this.layers.filter((l) => kinds.some((k) => [...part.sel[k]].some((id) => l.part.sel[k].has(id))))));
    }
    return !mine.length || mine.some((l) => states.get(l.part)?.visible ?? true);
  }

  /**
   * `hit` asked of a point on a text box where it is on the text as drawn (turned back with the box,
   * and as `at` not turned back), for each of the box's
   * parts in turn (a part for each paragraph, when played a paragraph at a time, takes only the
   * point in its own paragraph): the first answer, when the text there is showing.
   */
  private onParas<T>(c: Caption, lay: ReturnType<typeof layoutText>, p: Vec, done: number, fired: Map<string, { done: number; t: number }> | undefined, hit: (q: Vec, at: Vec) => T | null): T | null {
    for (const { q: at, para } of this.unmovedParas(c.id, p, done, fired)) {
      const q = c.rot ? turnAbout(at, c, -c.rot) : at;
      const here = this.paraAt(lay, q.y - c.y);
      if (para !== undefined && here !== undefined && here !== para) continue;
      if (!this.showing(done, 'captions', c.id, fired, here)) continue;
      const r = hit(q, at);
      if (r) return r;
    }
    return null;
  }

  /** The paragraph of a text box that its point `y` (from the box's own origin) is in. */
  private paraAt(lay: ReturnType<typeof layoutText>, y: number): number | undefined {
    return lay.lines?.find((l) => y >= l.y - l.ascent && y <= l.y + l.descent)?.para;
  }

  /** A text box laid out as it is drawn, kept (the slide's text does not change while it is shown). */
  private layouts = new Map<number, { c: Caption; lay: ReturnType<typeof layoutText> }>();
  private layoutOf(c: Caption): ReturnType<typeof layoutText> {
    const hit = this.layouts.get(c.id);
    if (hit && hit.c === c) return hit.lay;
    const doc = this.doc;
    const base = c.ph ? doc.textStyles?.[c.ph] : captionBase(doc.style);
    const lay = layoutText({ ...(base ? { ...c, runs: applyBase(c.runs, base) } : c), single: PPT_SINGLE }, base?.size ?? doc.style.captionSize, (t, s, family, style) => measureText(t, s, family, style));
    this.layouts.set(c.id, { c, lay });
    return lay;
  }

  /** The slide's triggers: the part a click sets each sequence off on, and the sequence's clicks. */
  readonly triggers = new Map<string, { part: Part; steps: Step[] }>();

  private partHidden(part: Part): boolean {
    if (part.sel.atoms.size) return false;
    const arrows = [...part.sel.arrows].map((id) => this.doc.arrows.get(id)).filter((r): r is Arrow => !!r);
    const caps = [...part.sel.captions].map((id) => this.doc.captions.get(id)).filter((c): c is Caption => !!c);
    const shapes = [...part.sel.shapes].map((id) => this.doc.shapes.get(id)).filter((s): s is Shape => !!s);
    return caps.length + shapes.length + arrows.length > 0 && caps.every((c) => !!c.hidden) && shapes.every((s) => !!s.hidden) && arrows.every(isHidden);
  }

  /** The trigger at a point on the canvas (CSS pixels): its key, when it has clicks still to play (`fired` says how many have). */
  triggerAt(px: number, py: number, fired: Map<string, { done: number }>, done = 0, idle?: Map<string, { done: number; t: number }>): string | null {
    const { x, y, k } = this.at;
    const p = { x: (px - x) / k, y: (py - y) / k };
    // (the one drawn in front, of several there; none where a picture, table or filled shape is drawn over it)
    const over = this.covering(p, done, idle);
    let top: { key: string; rank: number } | null = null;
    const hit = (key: string, part: Part) => {
      const rank = this.partRank(part);
      if (over && over.rank > rank && !part.sel.shapes.has(over.id)) return;
      if (!top || rank > top.rank) top = { key, rank };
    };
    for (const [key, t] of this.triggers) {
      if ((fired.get(key)?.done ?? 0) >= t.steps.length) continue;
      // (a trigger hidden in Layers/Selection Pane, not yet in, or gone out, can't be clicked)
      if (this.partHidden(t.part) || !this.partShowing(done, t.part, idle)) continue;
      let b = this.triggerBoxes.get(t.part);
      if (b === undefined) this.triggerBoxes.set(t.part, (b = selectionBox(this.doc, t.part.sel, plainMeasure(this.doc))));
      // (the trigger where it is drawn: moved, grown or turned by its own animations so far)
      if (!b) continue;
      const inside = (q: Vec) => q.x >= b!.x1 - 2 && q.x <= b!.x2 + 2 && q.y >= b!.y1 - 2 && q.y <= b!.y2 + 2;
      // (a text box played a paragraph at a time: each paragraph where its own animations put it)
      const cap = t.part.kind === 'text' && t.part.sel.captions.size === 1 && !t.part.sel.shapes.size ? this.doc.captions.get([...t.part.sel.captions][0]) : undefined;
      if (cap && this.layers.some((l) => l.part.para !== undefined && l.part.sel.captions.has(cap.id))) {
        if (this.onParas(cap, this.layoutOf(cap), p, done, idle, (_q, at) => inside(at) || null)) hit(key, t.part);
        continue;
      }
      const q = this.unmovedIn((part) => part === t.part || !!this.sharing.get(t.part)?.some((l) => l.part === part), p, done, idle);
      if (inside(q)) hit(key, t.part);
    }
    return (top as { key: string } | null)?.key ?? null;
  }

  /** The picture, table or filled shape in front at a point on the slide, and its place in the drawing order, if there is one. */
  private covering(p: Vec, done: number, fired?: Map<string, { done: number; t: number }>): { id: number; rank: number } | null {
    const over = this.shapesAt(p, done, fired).filter(({ s, q }) => this.blocks(s, q, done, fired));
    if (!over.length) return null;
    const rank = this.stackRank();
    return over.map(({ s }) => ({ id: s.id, rank: rank.get(`shape:${s.id}`) ?? 0 })).reduce((a, b) => (b.rank > a.rank ? b : a));
  }

  /** Whether a shape hides what is behind it at a point (`q`: where that is on the shape): not one its Transparency animation has made wholly see-through by now. */
  private blocks(s: Shape, q: Vec, done: number, fired?: Map<string, { done: number; t: number }>): boolean {
    if (!covers(s, q)) return false;
    const states = this.statesAt(done, fired), L = states && this.layers.find((l) => l.part.sel.shapes.has(s.id));
    return !L || (states.get(L.part)?.emph?.alpha ?? 1) > 0;
  }

  /** A part's place in the drawing order: its frontmost object's. */
  private partRank(part: Part): number {
    const rank = this.stackRank(), { shapes, captions, atoms, arrows } = part.sel;
    return Math.max(0, ...[...shapes].map((id) => rank.get(`shape:${id}`) ?? 0), ...[...captions].map((id) => rank.get(`caption:${id}`) ?? 0),
      ...[...atoms].map((id) => rank.get(`atom:${id}`) ?? 0), ...[...arrows].map((id) => rank.get(`arrow:${id}`) ?? 0));
  }

  /**
   * Videos and sounds on the slide, showing with `done` steps played: where they go, in CSS
   * pixels on the canvas (a hidden sound's icon still has its place, to be clicked). `t`: seconds
   * into the next step, while it plays (`fired`: as far as the triggers' sequences are, as draw() takes it).
   */
  videoSpots(done: number, fired?: Map<string, { done: number; t: number }>, t = -1): MediaSpot[] {
    const running = t >= 0 || [...(fired?.values() ?? [])].some((f) => f.t >= 0);
    const states = !running ? this.statesAt(done, fired) : this.layers.length ? partStates(this.parts, this.anims, done, t, fired, this.page.size) : null;
    const { x, y, k } = this.at;
    const out: MediaSpot[] = [];
    for (const sh of this.doc.shapes.values()) {
      // hidden in the Layers panel or Selection Pane: not drawn, so not played either
      if (sh.kind !== 'picture' || !sh.video || sh.hidden) continue;
      const L = states && this.layers.find((l) => l.part.sel.shapes.has(sh.id));
      const st = L ? states!.get(L.part) : undefined;
      if (!(st?.visible ?? true)) continue;
      // (a turned one is turned about its middle, where the still picture under it is drawn; moved, grown
      // and turned by its own animations so far as draw() shows it: its middle taken there, its size grown
      // and the animation's turn added to its own. A video is never mirrored, flipsFreely, nor its still picture)
      const w = Math.abs(sh.x2 - sh.x1), h = Math.abs(sh.y2 - sh.y1);
      let mid = { x: Math.min(sh.x1, sh.x2) + w / 2, y: Math.min(sh.y1, sh.y2) + h / 2 }, g = 1, rot = shapeTurn(sh);
      // (what its own Fade, Wipe or Fly has done to it so far, as draw() shows the picture under it)
      const run = st?.running, a = run?.anim, p = run ? (a!.exit ? 1 - run.p : run.p) : 1;
      const alpha = Math.max(0, Math.min(1, (st?.emph?.alpha ?? 1) * (a?.effect === 'fade' ? p : 1)));
      const own = { x: Math.min(sh.x1, sh.x2), y: Math.min(sh.y1, sh.y2) };
      let wipe: Vec[] | undefined;
      if (L && a?.effect === 'wipe' && w > 0 && h > 0) {
        const r = wipeRect(L.box, a.from ?? 'bottom', p);
        wipe = [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y1 }, { x: r.x2, y: r.y2 }, { x: r.x1, y: r.y2 }]
          .map((q) => turnAbout(q, mid, -rot)).map((q) => ({ x: (q.x - own.x) / w, y: (q.y - own.y) / h }));
      }
      const flying = !!L && a?.effect === 'fly';
      if (flying) {
        const off = flyOffset(L.box, a.from ?? 'bottom', this.page.size), f = a.exit ? ease(run!.p) : 1 - ease(run!.p);
        mid = { x: mid.x + off.x * f, y: mid.y + off.y * f };
      }
      const mv = this.motionIn((part) => part.sel.shapes.has(sh.id), done, fired, states);
      if (mv) {
        const q = turnAbout({ x: mv.c.x + (mid.x - mv.c.x) * mv.k, y: mv.c.y + (mid.y - mv.c.y) * mv.k }, mv.c, mv.rot);
        mid = { x: q.x + mv.m.x, y: q.y + mv.m.y };
        g = mv.k;
        rot += mv.rot;
      }
      out.push({
        id: sh.id, media: sh.video,
        x: x + (mid.x - (w * g) / 2) * k, y: y + (mid.y - (h * g) / 2) * k, w: w * g * k, h: h * g * k,
        ...(rot ? { rot } : {}), ...(alpha < 1 ? { alpha } : {}), ...(wipe ? { wipe } : {}), ...(flying ? { flying } : {}),
      });
    }
    return out;
  }

  /**
   * The video or sound a click at a point on the canvas (CSS pixels) is on, of those `has` takes: a
   * video first, which plays over everything on the slide, else the sound's icon in front, when no
   * picture, table or filled shape is drawn over it there.
   */
  mediaSpotAt(px: number, py: number, done: number, fired?: Map<string, { done: number; t: number }>, has: (s: MediaSpot) => boolean = () => true): MediaSpot | null {
    // (one its Transparency animation has made wholly see-through takes no click, as a shape made so)
    const on = this.videoSpots(done, fired).filter((s) => s.alpha !== 0 && onSpot(s, px, py) && has(s));
    const videos = on.filter((s) => !s.media.audio);
    if (videos.length || !on.length) return videos[videos.length - 1] ?? null;
    const { x, y, k } = this.at, rank = this.stackRank();
    const over = this.covering({ x: (px - x) / k, y: (py - y) / k }, done, fired)?.rank ?? -1;
    const of = (s: MediaSpot) => rank.get(`shape:${s.id}`) ?? 0;
    const top = on.reduce((a, b) => (of(b) >= of(a) ? b : a));
    return of(top) >= over ? top : null;
  }

  /** Sounds whose icons are hidden in the show (they play all the same). */
  private hiddenMedia: Shape[];

  /** Media on the slide whose pictures aren't painted (hidden sounds), so they still play. */
  get hiddenSpots(): MediaSpot[] {
    const { x, y, k } = this.at;
    return this.hiddenMedia.map((sh) => ({ id: sh.id, media: sh.video!, x: x + Math.min(sh.x1, sh.x2) * k, y: y + Math.min(sh.y1, sh.y2) * k, w: 0, h: 0 }));
  }

  /** Number of animation steps (an automatic first one included). */
  get stepCount(): number { return this.steps.length; }

  /** Where the slide sits on the canvas: its corner and scale (CSS pixels per point). */
  get place(): { x: number; y: number; k: number } { return { ...this.at }; }

  /**
   * What a click at a point on the canvas (CSS pixels) does: a shape's or zoom's action (the top
   * one there), and the box of what was clicked, in CSS pixels.
   */
  shapeActionAt(px: number, py: number, done = 0, fired?: Map<string, { done: number; t: number }>): { link: string; zoom?: Shape['zoom']; id: number; rect: Rect } | null {
    const { x, y, k } = this.at;
    const p = { x: (px - x) / k, y: (py - y) / k };
    // (an oval's box has corners the oval isn't in: a click there is not on it)
    // (a picture, table or filled shape in front of a shape with an action covers it there: the click is the one in front's, as in PowerPoint)
    const hits = this.shapesAt(p, done, fired).filter(({ s, q }) => (s.link && (s.kind !== 'oval' || shapeHit({ ...s, filled: true }, q, 0))) || this.blocks(s, q, done, fired)).map(({ s }) => s);
    if (!hits.some((s) => s.link)) return null;
    const rank = hits.length > 1 ? this.stackRank() : new Map<string, number>();
    const top = hits.sort((a, b) => (rank.get(`shape:${a.id}`) ?? 0) - (rank.get(`shape:${b.id}`) ?? 0)).pop();
    if (!top?.link) return null;
    // (a link in text drawn in front of the shape is what a click there opens)
    const text = this.textLinkAt(px, py, done, fired);
    if (text && text.rank > (this.stackRank().get(`shape:${top.id}`) ?? 0)) return null;
    return { link: top.link!, ...(top.zoom ? { zoom: top.zoom } : {}), id: top.id, rect: this.boxShown(top, done, fired) };
  }

  /** The box a shape shows in, in CSS pixels: a turned shape's turned one, moved, grown or turned by its animations, which a zoom grows from and shrinks into. */
  boxShown(s: Shape, done: number, fired?: Map<string, { done: number; t: number }>): Rect {
    // (its own corners turned, then moved and turned: not the upright box around the turned shape)
    const { x, y, k } = this.at, mv = this.motionIn((part) => part.sel.shapes.has(s.id), done, fired);
    const b = mv ? boundsBy(mv, { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) }, shapeTurn(s)) : shapeBox(s);
    return { x1: x + b.x1 * k, y1: y + b.y1 * k, x2: x + b.x2 * k, y2: y + b.y2 * k };
  }

  /**
   * The shapes showing whose box takes in a point (in points on the slide), turned with the shape
   * when it is turned, each with `q`: the point where it is on the shape as drawn, after what its
   * animations have done to it so far (a motion path, Grow/Shrink, Spin) is taken back.
   */
  private shapesAt(p: Vec, done: number, fired?: Map<string, { done: number; t: number }>): { s: Shape; q: Vec }[] {
    const inBox = (s: Shape, q: Vec) => {
      const rot = shapeTurn(s), r = rot ? turnAbout(q, shapeMid(s), -rot) : q;
      return r.x >= Math.min(s.x1, s.x2) && r.x <= Math.max(s.x1, s.x2) && r.y >= Math.min(s.y1, s.y2) && r.y <= Math.max(s.y1, s.y2);
    };
    const out: { s: Shape; q: Vec }[] = [];
    for (const s of this.doc.shapes.values()) {
      if (isHidden(s) || !this.showing(done, 'shapes', s.id, fired)) continue;
      const q = this.unmoved('shapes', s.id, p, done, fired);
      if (inBox(s, q)) out.push({ s, q });
    }
    return out;
  }

  /** A point on the slide taken back through what the animations played so far did to the shape's part, as draw() does it: moved along its paths, then grown and turned about the part's middle. */
  private unmoved(kind: 'shapes' | 'captions', id: number, p: Vec, done: number, fired?: Map<string, { done: number; t: number }>): Vec {
    return this.unmovedIn((part) => part.sel[kind].has(id), p, done, fired);
  }

  /** unmoved() for the first part `mine` takes that the animations have moved, grown or turned. */
  private unmovedIn(mine: (part: Part) => boolean, p: Vec, done: number, fired?: Map<string, { done: number; t: number }>): Vec {
    const mv = this.motionIn(mine, done, fired);
    if (!mv) return p;
    const { m, c, rot, k } = mv;
    const back = turnAbout({ x: p.x - m.x, y: p.y - m.y }, c, -rot);
    return { x: c.x + (back.x - c.x) / k, y: c.y + (back.y - c.y) / k };
  }

  /**
   * A text box's point taken back through each of its parts in turn (one for each paragraph, when
   * it is played a paragraph at a time, each moved about its own box as draw() does it), with the
   * paragraph the part is (none: the whole box). The point as it is when no part is moved.
   */
  private unmovedParas(id: number, p: Vec, done: number, fired?: Map<string, { done: number; t: number }>): { q: Vec; para?: number }[] {
    const states = this.statesAt(done, fired);
    const out: { q: Vec; para?: number }[] = [];
    if (states) {
      for (const L of this.layers) {
        if (!L.part.sel.captions.has(id)) continue;
        const at = this.placed(L, states.get(L.part)?.emph);
        if (!at) { out.push({ q: p, para: L.part.para }); continue; }
        const { m, c, rot, k } = at;
        const back = turnAbout({ x: p.x - m.x, y: p.y - m.y }, c, -rot);
        out.push({ q: { x: c.x + (back.x - c.x) / k, y: c.y + (back.y - c.y) / k }, para: L.part.para });
      }
    }
    return out.length ? out : [{ q: p }];
  }

  /** What the animations played so far did to the first part `mine` takes that they moved, grown or turned: moved by `m`, grown by `k` and turned by `rot` about `c`. */
  private motionIn(mine: (part: Part) => boolean, done: number, fired?: Map<string, { done: number; t: number }>, states = this.statesAt(done, fired)): Placed | null {
    if (!states) return null;
    for (const L of this.layers) {
      if (!mine(L.part)) continue;
      const at = this.placed(L, states.get(L.part)?.emph);
      if (at) return at;
    }
    return null;
  }

  /**
   * Where emphasis has put a layer: grown by `k` and turned by `rot` about its own middle `c`, then moved
   * by `m` (its motion paths, and for a paragraph of a text box grown or turned as a whole, Emph.whole,
   * what that moves the paragraph's middle by). Null: where it was. The one place for draw() and every hit test.
   */
  private placed(L: { part: Part; box: Rect }, e: Emph | undefined): Placed | null {
    return placedBy(e, L.box, this.page.size, () => {
      // (the whole box: all its paragraphs, worked out once for each text box: this is asked for every paragraph at every frame and pointer move)
      const id = Math.min(...L.part.sel.captions);
      let b = this.wholeBoxes.get(id);
      if (!b) this.wholeBoxes.set(id, (b = this.layers.filter((o) => o.part.para !== undefined && o.part.sel.captions.has(id)).reduce((r, o) => unionRect(r, o.box), L.box)));
      return b;
    });
  }

  /** The box around each text box played a paragraph at a time, by its id, once asked for. */
  private readonly wholeBoxes = new Map<number, Rect>();

  /** Each shape's and text box's place in the drawing order, back (0) to front, keyed `shape:<id>` and `caption:<id>`, with each atom's and arrow's, `atom:<id>` and `arrow:<id>` (worked out once for each version of the slide). */
  private stackRank(): Map<string, number> {
    if (this.ranks?.version === this.doc.stamp) return this.ranks.rank;
    const out = new Map<string, number>();
    stackItems(this.doc).forEach((it, i) => { for (const id of it.ids) out.set(`${it.kind === 'structure' ? 'atom' : it.kind}:${id}`, i); });
    this.ranks = { version: this.doc.stamp, rank: out };
    return out;
  }
  private ranks?: { version: string; rank: Map<string, number> };

  /** The link in the slide's text at a point on the canvas (CSS pixels), if any. */
  linkAt(px: number, py: number, done = 0, fired?: Map<string, { done: number; t: number }>): string | null {
    return this.textLinkAt(px, py, done, fired)?.link ?? null;
  }

  /** linkAt(), with its text box's place in the drawing order: the one in front, of several there. */
  private textLinkAt(px: number, py: number, done: number, fired?: Map<string, { done: number; t: number }>): { link: string; rank: number } | null {
    const { x, y, k } = this.at;
    const p = { x: (px - x) / k, y: (py - y) / k };
    const doc = this.doc;
    let top: { link: string; rank: number } | null = null;
    const held = figureHeld(doc).hidden.captions;
    for (const c of doc.captions.values()) {
      if (c.hidden || held.has(c.id) || !c.runs.some((r) => r.link) || !this.showing(done, 'captions', c.id, fired)) continue;
      const lay = this.layoutOf(c);
      // (where the point is on the text as drawn: moved, grown or turned by its animations so far,
      // each paragraph by its own when it is played a paragraph at a time)
      const span = this.onParas(c, lay, p, done, fired, (q) => linkAtPoint(lay, c.runs, q.x - c.x, q.y - c.y));
      if (!span) continue;
      const rank = this.stackRank().get(`caption:${c.id}`) ?? 0;
      // (not when a picture, table or filled shape is drawn over the text there)
      if ((this.covering(p, done, fired)?.rank ?? -1) > rank || (top && top.rank >= rank)) continue;
      top = { link: span.link, rank };
    }
    return top;
  }

  /** The text at a point on the canvas (CSS pixels from its corner) that `want`s, the last one if several. */
  textAt(px: number, py: number, want: (c: Caption) => boolean, done = 0, fired?: Map<string, { done: number; t: number }>): Caption | null {
    const { x, y, k } = this.at;
    const p = { x: (px - x) / k, y: (py - y) / k };
    const doc = this.doc;
    let top: Caption | null = null, best = -1;
    const held = figureHeld(doc).hidden.captions;
    for (const c of doc.captions.values()) {
      if (c.hidden || held.has(c.id) || !want(c) || !this.showing(done, 'captions', c.id, fired)) continue;
      const lay = this.layoutOf(c);
      // (where the point is on the text as drawn: moved, grown or turned by its animations so far,
      // each paragraph by its own when it is played a paragraph at a time)
      const b = lay.box, m = 2;
      if (this.onParas(c, lay, p, done, fired, (q) => q.x - c.x >= b.x1 - m && q.x - c.x <= b.x2 + m && q.y - c.y >= b.y1 - m && q.y - c.y <= b.y2 + m || null)) {
        // (the one in front, and not where a picture, table or filled shape is drawn over it)
        const rank = this.stackRank().get(`caption:${c.id}`) ?? 0;
        if (rank < best || (this.covering(p, done, fired)?.rank ?? -1) > rank) continue;
        top = c;
        best = rank;
      }
    }
    return top;
  }

  /**
   * Draw the slide with `done` steps played and `t` seconds into the next (t < 0: not started),
   * and its triggers' sequences as far as `fired` says.
   */
  draw(ctx: CanvasRenderingContext2D, done: number, t = -1, fired?: Map<string, { done: number; t: number }>, m?: { k: number; x: number; y: number }): void {
    // `m`: drawn scaled by k and moved by (x, y) device pixels (drawAt)
    ctx.setTransform(m?.k ?? 1, 0, 0, m?.k ?? 1, m?.x ?? 0, m?.y ?? 0);
    ctx.drawImage(this.base, 0, 0);
    if (!this.layers.length) return;
    const states = partStates(this.parts, this.anims, done, t, fired, this.page.size);
    const { x, y, k } = this.at, s = this.dpr * k, size = this.page.size, shown = shownRect(this.page);
    const px = (v: number, o: number) => (o + v * k) * this.dpr;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px(shown.x1, x), px(shown.y1, y), (shown.x2 - shown.x1) * s, (shown.y2 - shown.y1) * s);
    ctx.clip();
    for (const L of this.layers) {
      const st = states.get(L.part) ?? { visible: true };
      if (!st.visible) continue;
      const run = st.running;
      const e = st.emph;
      ctx.save();
      const at = this.placed(L, e);
      if (at) {
        // along its motion paths so far, grown and turned about the middle of the part (with the whole text box, for an effect on all of it)
        const cx = px(at.c.x, x), cy = px(at.c.y, y);
        ctx.translate(at.m.x * s + cx, at.m.y * s + cy);
        if (at.rot) ctx.rotate((at.rot * Math.PI) / 180);
        if (at.k !== 1) ctx.scale(at.k, at.k);
        ctx.translate(-cx, -cy);
      }
      if (e) ctx.globalAlpha *= Math.max(0, Math.min(1, e.alpha));
      const paint = () => {
        // (a see-through video that plays over its picture: the picture isn't drawn there too, or the video's first frame would
        // show through it. What it has round it, its frame and shadow, stays; one grouped with other things is left as it is: they may lie over it)
        const under = this.playing && ctx.globalAlpha < 1 && onlyThis(L.part.sel) ? [...L.part.sel.shapes].flatMap((id) => { const q = this.doc.shapes.get(id); return q?.video && !q.video.audio && this.playing!(id) ? [q] : []; }) : [];
        ctx.save();
        if (under.length) {
          for (const q of under) {
            const mid = { x: (q.x1 + q.x2) / 2, y: (q.y1 + q.y2) / 2 }, rot = shapeTurn(q);
            const c = [{ x: q.x1, y: q.y1 }, { x: q.x2, y: q.y1 }, { x: q.x2, y: q.y2 }, { x: q.x1, y: q.y2 }].map((v) => turnAbout(v, mid, rot));
            ctx.beginPath();
            // (all the layer but the video's place: its box, wide of any glow, with the place cut out)
            ctx.rect(L.x, L.y, L.canvas.width, L.canvas.height);
            c.forEach((v, i) => (i ? ctx.lineTo(px(v.x, x), px(v.y, y)) : ctx.moveTo(px(v.x, x), px(v.y, y))));
            ctx.closePath();
            ctx.clip('evenodd');
          }
        }
        drawLayer();
        ctx.restore();
      };
      const drawLayer = () => {
        // turned in 3-D: drawn turned (again only when the view has changed)
        const view = L.turner && e?.view && !isSameView(e.view) ? e.view : null;
        const own = view ? this.turnedLayer(L, view) : L.canvas;
        if (!e?.color || (e.mix <= 0 && !e.was)) { ctx.drawImage(own, L.x, L.y); return; }
        // changing colour: the colour it had (or its own), the new one over it
        const tint = (colour: string) => (view ? this.turnedTint(L, colour) : this.tinted(L, colour));
        // (as see-through together as it is meant to be: the old color fades as the new one comes over it, and is gone at the end)
        const a0 = ctx.globalAlpha, over = a0 * Math.min(1, e.mix);
        if (e.mix < 1) {
          ctx.globalAlpha = over < 1 ? (a0 - over) / (1 - over) : 1;
          ctx.drawImage(e.was ? tint(e.was) : own, L.x, L.y);
        }
        if (e.mix > 0) {
          ctx.globalAlpha = over;
          ctx.drawImage(tint(e.color), L.x, L.y);
        }
        ctx.globalAlpha = a0;
      };
      if (!run) { paint(); ctx.restore(); continue; }
      const a = run.anim, p = a.exit ? 1 - run.p : run.p;
      ctx.save();
      if (a.effect === 'appear') { if (a.exit) { ctx.restore(); ctx.restore(); continue; } }
      // (the part's own see-through, from Transparency, and the mini-map's, stay: the fade is over them)
      else if (a.effect === 'fade') ctx.globalAlpha *= p;
      else if (a.effect === 'wipe') {
        const r = wipeRect(L.box, a.from ?? 'bottom', p);
        ctx.beginPath();
        ctx.rect(px(r.x1, x), px(r.y1, y), (r.x2 - r.x1) * s, (r.y2 - r.y1) * s);
        ctx.clip();
      } else if (a.effect === 'fly') {
        const off = flyOffset(L.box, a.from ?? 'bottom', size);
        // coming in: from off the slide to its place; going out: from its place off the slide
        const f = a.exit ? ease(run.p) : 1 - ease(run.p);
        ctx.translate(off.x * f * s, off.y * f * s);
      }
      paint();
      ctx.restore();
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Draw the slide as draw() does, but with the part of it shown at `at` on `ctx` (its screen place
   * of (0, 0) and CSS pixels per point), cut to the part shown: the frames of a canvas slide's
   * keyframe, or of a sweep over several, drawn where the view is during a keyframe move.
   */
  drawAt(ctx: CanvasRenderingContext2D, at: { x: number; y: number; k: number }, done: number, t = -1, fired?: Map<string, { done: number; t: number }>): void {
    const own = this.at, d = this.dpr, K = at.k / own.k, r = shownRect(this.page);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect((at.x + r.x1 * at.k) * d, (at.y + r.y1 * at.k) * d, (r.x2 - r.x1) * at.k * d, (r.y2 - r.y1) * at.k * d);
    ctx.clip();
    this.draw(ctx, done, t, fired, { k: K, x: (at.x - own.x * K) * d, y: (at.y - own.y * K) * d });
    ctx.restore();
  }

  private tints = new Map<string, HTMLCanvasElement>();
  private tintedText = new Map<string, Doc>();

  /**
   * A part in another colour (Colour Change): a shape's fill, text's colour, and anything else
   * (structures, pictures) coloured all over, as a stamp.
   */
  private tinted(L: { part: Part; canvas: HTMLCanvasElement; box: Rect; x: number; y: number }, colour: string): HTMLCanvasElement {
    const key = `${this.layers.indexOf(L as never)}|${colour}`;
    let c = this.tints.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = L.canvas.width;
    c.height = L.canvas.height;
    const part = L.part;
    if (part.para !== undefined) {
      // (a text box's paragraphs all from one drawing of it in this color)
      const of = `${Math.min(...part.sel.captions)}|${colour}`;
      let one = this.tintedText.get(of);
      if (!one) this.tintedText.set(of, (one = recoloured(this.doc, part, colour)));
      this.paintLayer({ ...L, canvas: c }, one, true);
      this.tints.set(key, c);
      return c;
    }
    const own = part.kind === 'shape' || part.kind === 'text' ? recoloured(this.doc, part, colour) : null;
    if (own) this.paintLayer({ ...L, canvas: c }, own);
    else stamp(c, L.canvas, colour);
    this.tints.set(key, c);
    return c;
  }

  /** A structure turned in 3-D (as turnedLayer last painted it) in another colour: stamped again only when it has turned. */
  private turnedTint(L: Layer, colour: string): HTMLCanvasElement {
    const turned = L.turned!, had = (L.turnedTints ??= new Map()).get(colour);
    if (had?.key === turned.key) return had.canvas;
    const canvas = had?.canvas ?? document.createElement('canvas');
    canvas.width = turned.canvas.width;
    canvas.height = turned.canvas.height;
    stamp(canvas, turned.canvas, colour);
    L.turnedTints.set(colour, { canvas, key: turned.key });
    return canvas;
  }
}

/** `from`'s picture on `to` (an empty canvas its size), all in one colour. */
function stamp(to: HTMLCanvasElement, from: HTMLCanvasElement, colour: string): void {
  const g = to.getContext('2d');
  if (!g) return;
  g.drawImage(from, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = colour;
  g.fillRect(0, 0, to.width, to.height);
}

/** A shape's fill (a line's own colour), or a text box's text, in another colour: the part on its own, ready to paint. */
function recoloured(doc: Doc, part: Part, colour: string): Doc {
  const d = subDoc(doc, (kind, id) => inPart(part, kind, id));
  d.bulk(() => {
    if (part.kind === 'shape') {
      for (const sh of [...d.shapes.values()]) {
        if (sh.kind === 'picture' || sh.kind === 'table') continue;
        // (a line, a bracket, a sign or an open curve is drawn in its line's colour, and has nothing to fill)
        if (sh.kind === 'line' || sh.kind === 'bracket' || sh.kind === 'symbol' || openCurve(sh)) { d.updateShape(sh.id, { color: colour }); continue; }
        // (a picture fill is drawn in preference to any colour, so it goes; one filled in its outline's color gets no outline by it)
        d.updateShape(sh.id, { filled: true, fillColor: colour, fill: undefined, picFill: undefined, ...(filledAsOutline(sh) ? { color: colour } : {}) });
      }
    } else {
      for (const c of [...d.captions.values()]) d.updateCaption(c.id, { runs: c.runs.map((r) => ({ ...r, color: colour })) });
    }
  });
  return d;
}

/** The part of a box shown `p` of the way through a wipe that starts at `side`. */
export function wipeRect(b: Rect, side: Side, p: number): Rect {
  const w = b.x2 - b.x1, h = b.y2 - b.y1;
  switch (side) {
    case 'bottom': return { ...b, y1: b.y2 - h * p };
    case 'top': return { ...b, y2: b.y1 + h * p };
    case 'left': return { ...b, x2: b.x1 + w * p };
    case 'right': return { ...b, x1: b.x2 - w * p };
  }
}

/** How far a part moves to be just off the slide at `side`. */
export function flyOffset(b: Rect, side: Side, size: { w: number; h: number }): { x: number; y: number } {
  switch (side) {
    case 'bottom': return { x: 0, y: size.h - b.y1 };
    case 'top': return { x: 0, y: -b.y2 };
    case 'left': return { x: -b.x2, y: 0 };
    case 'right': return { x: size.w - b.x1, y: 0 };
  }
}

/** Where emphasis has put something: grown `k` times and turned `rot` degrees about `c`, then moved by `m`. */
interface Placed { m: Vec; c: Vec; rot: number; k: number }

/** Where emphasis `e` has put what is in `box` on a slide of this size (null: where it was); `whole`: the box of the whole text box, for a paragraph of one. */
function placedBy(e: Emph | undefined, box: Rect, size: { w: number; h: number }, whole: () => Rect): Placed | null {
  if (!e || (!e.dx && !e.dy && !e.rot && e.scale === 1 && !e.whole)) return null;
  const m = moved(e, size), c = middleOf(box);
  if (!e.whole) return { m, c, rot: e.rot, k: e.scale || 1 };
  const g = e.whole.scale || 1, w = middleOf(whole());
  const to = turnAbout({ x: w.x + (c.x - w.x) * g, y: w.y + (c.y - w.y) * g }, w, e.whole.rot);
  return { m: { x: m.x + to.x - c.x, y: m.y + to.y - c.y }, c, rot: e.rot + e.whole.rot, k: (e.scale || 1) * g };
}

const middleOf = (b: Rect): Vec => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });

/** A point where a placement puts it. */
const putBy = (at: Placed, q: Vec): Vec => {
  const t = turnAbout({ x: at.c.x + (q.x - at.c.x) * at.k, y: at.c.y + (q.y - at.c.y) * at.k }, at.c, at.rot);
  return { x: t.x + at.m.x, y: t.y + at.m.y };
};

/** The upright box around a box (turned `rot` degrees about its middle) where a placement puts it. */
function boundsBy(at: Placed, b: Rect, rot = 0): Rect {
  const pts = [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }].map((q) => putBy(at, rot ? turnAbout(q, middleOf(b), rot) : q));
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

// ---------------------------------------------------------------- Morph

/**
 * A part painted on its own, cut to its box: where it is (points) and its pixels; turned `rot` degrees about the
 * box's middle and see-through (`alpha`) as its animations left it. `look`: what makes its picture unlike the same
 * thing's elsewhere (only some of its paragraphs in, its color changed), when they cross-fade. `drawn`: the turn and
 * the see-through its picture already has in it (its own, set on the slide). `size`: how big it is before that turn.
 */
interface Piece { part: Part; key: string; role: string; look: string; kind: string; box: Rect; rot: number; alpha: number; drawn: { rot: number; alpha: number }; size: { w: number; h: number }; canvas: HTMLCanvasElement }

/** The turn and see-through a part has on its slide, and its box before it is turned (null for one not turned, or more than one thing). */
function ownLook(doc: Doc, part: Part): { rot: number; alpha: number; flat: Rect | null } {
  const { atoms, bonds, arrows, captions, shapes } = part.sel;
  const none = { rot: 0, alpha: 1, flat: null };
  if (atoms.size || bonds.size || arrows.size || captions.size + shapes.size !== 1) return none;
  for (const id of captions) {
    const c = doc.captions.get(id);
    return c?.rot ? { rot: c.rot, alpha: 1, flat: plainMeasure(doc).captionBox({ ...c, rot: undefined }) } : none;
  }
  for (const id of shapes) {
    const s = doc.shapes.get(id);
    if (!s) return none;
    const rot = shapeTurn(s);
    return { rot, alpha: 1 - Math.max(0, Math.min(1, s.transparency ?? 0)), flat: rot ? paintedBox({ ...s, rot: undefined }, doc.style.lineWidth) : null };
  }
  return none;
}

/** What a part is, to find the same thing on the next slide: its kind and what it holds. */
export function morphKey(doc: Doc, part: Part): { kind: string; key: string; role: string } {
  const s = part.sel;
  switch (part.kind) {
    case 'text': {
      const c = doc.captions.get(Math.min(...s.captions));
      return { kind: 'text', key: c ? plainText(c.runs).trim() : '', role: c?.ph ?? '' };
    }
    case 'picture': {
      const sh = doc.shapes.get(Math.min(...s.shapes));
      return { kind: 'picture', key: sh?.src ? keptHash(sh, 'src', sh.src) : '', role: '' };
    }
    case 'shape': {
      const sh = doc.shapes.get(Math.min(...s.shapes));
      return { kind: `shape ${sh?.kind}${sh?.geo ? ` ${sh.geo.slice(0, 24)}` : ''}`, key: sh?.text ? plainText(sh.text.runs).trim() : '', role: '' };
    }
    case 'drawing': {
      // a structure: its atoms (by element, label and isotope) and bonds
      const zs = [...s.atoms].map((id) => { const a = doc.atoms.get(id); return a ? `${a.z}${a.label ?? ''}${a.isotope ? `@${a.isotope}` : ''}${a.charge ? `^${a.charge}` : ''}${a.radical ? `.${a.radical}` : ''}` : ''; }).sort();
      return { kind: 'drawing', key: `${zs.join(',')}|${s.bonds.size}|${s.arrows.size}|${s.captions.size}`, role: '' };
    }
    default: return { kind: part.kind, key: '', role: '' };
  }
}

/**
 * Pairs of the same thing on two slides, for Morph: the same text, picture, structure or shape
 * (the same placeholder for titles and text), else the nearest of the same kind for shapes and
 * pictures. Returns [index on the first slide, index on the second] pairs.
 */
export function morphPairs(a: { kind: string; key: string; role: string; box: Rect }[], b: { kind: string; key: string; role: string; box: Rect }[]): [number, number][] {
  const used = new Set<number>();
  const out: [number, number][] = [];
  const centre = (r: Rect) => ({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 });
  const dist = (p: Rect, q: Rect) => { const u = centre(p), v = centre(q); return Math.hypot(u.x - v.x, u.y - v.y); };
  const pass = (ok: (x: typeof a[0], y: typeof b[0]) => boolean) => {
    b.forEach((y, j) => {
      if (out.some((pr) => pr[1] === j)) return;
      let best = -1, bd = Infinity;
      a.forEach((x, i) => {
        if (used.has(i) || x.kind !== y.kind || !ok(x, y)) return;
        const d = dist(x.box, y.box);
        if (d < bd) { bd = d; best = i; }
      });
      if (best >= 0) { used.add(best); out.push([best, j]); }
    });
  };
  pass((x, y) => x.key === y.key && x.role === y.role);
  pass((x, y) => x.key === y.key);
  pass((x, y) => !!x.role && x.role === y.role);
  pass((x) => x.kind.startsWith('shape') || x.kind === 'picture' || x.kind === 'table' || x.kind === 'connector');
  return out;
}

/**
 * What of a slide shows with `done` of its steps played (and its triggers' clicks as `fired` says), for a
 * morph from it or to it: its parts; the paragraphs in of a text box only some of which are; the
 * atoms and bonds whose highlights aren't in; and what emphasis and motion paths have done to its parts
 * (`emph`), and to the paragraphs of a text box played a paragraph at a time (`paraEmph`).
 */
export interface MorphLook { parts: Part[]; paras: Map<Part, number[]>; strip: Selection; emph: Map<Part, Emph>; paraEmph: Map<Part, Map<number, Emph>> }

export function morphLook(doc: Doc, anims: Anim[], done: number, fired?: Map<string, { done: number; t: number }>, size?: { w: number; h: number }): MorphLook {
  // (as SlideFrames plays them: text by paragraph in a part for each of them)
  const { whole = slideParts(doc), parts, live } = playedParts(doc, anims);
  const out: MorphLook = { parts: [], paras: new Map(), strip: { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }, emph: new Map(), paraEmph: new Map() };
  const states = partStates(parts, live, done, -1, fired, size);
  const shows = (p: Part) => states.get(p)?.visible ?? true;
  // (a text box split into its paragraphs has the same `sel` object in each of them)
  const bySel = new Map<Selection, Part[]>();
  for (const q of parts) if (q.para !== undefined) { const l = bySel.get(q.sel); if (l) l.push(q); else bySel.set(q.sel, [q]); }
  for (const p of whole) {
    const split = bySel.get(p.sel) ?? [];
    if (split.length) {
      const shown = split.filter(shows).map((q) => q.para!);
      if (!shown.length) continue;
      if (shown.length < split.length) out.paras.set(p, shown);
      out.parts.push(p);
      const done = split.flatMap((q) => { const e = states.get(q)?.emph; return e && shown.includes(q.para!) ? [[q.para!, e] as const] : []; });
      if (!done.length) continue;
      // (all of them alike, by effects on the whole box: the box as one)
      const [, e] = done[0], { whole: all, ...rest } = e;
      if (done.length === shown.length && e.scale === 1 && !e.rot && done.every(([, x]) => JSON.stringify(x) === JSON.stringify(e))) out.emph.set(p, { ...rest, scale: all?.scale ?? 1, rot: all?.rot ?? 0 });
      else out.paraEmph.set(p, new Map(done));
    } else if (shows(p)) {
      out.parts.push(p);
      const e = states.get(p)?.emph;
      if (e) out.emph.set(p, e);
    }
    else if (p.kind === 'highlight') {
      for (const id of p.sel.atoms) out.strip.atoms.add(id);
      for (const id of p.sel.bonds) out.strip.bonds.add(id);
    }
  }
  return out;
}

/** A matched pair (its place in the pairs), or a part of only the first or only the second slide (its place there). */
type MorphItem = { pair: number } | { from: number } | { to: number };

/**
 * What a morph draws, back to front: as the first slide has its parts (`first`) or as the second has them. The
 * other slide's own parts go just behind the matched part that comes after them there, so when the matched parts are in one
 * order on both slides the two are the same, and at each end every part is in front of and behind what it is on that slide.
 * `from` and `to`: each slide's parts by their place there, back to front.
 */
export function morphOrder(from: readonly number[], to: readonly number[], pairs: readonly (readonly [number, number])[], first: boolean): MorphItem[] {
  /** One slide's parts split at its matched ones: those before each, those after the last, and the pairs in that slide's order. */
  const split = (parts: readonly number[], side: 0 | 1) => {
    const pairAt = new Map(pairs.map((q, i) => [q[side], i]));
    const before = new Map<number, number[]>(), after = new Map<number, number[]>(), order: number[] = [];
    let run: number[] = [];
    const start = run;
    for (const i of parts) {
      const pair = pairAt.get(i);
      if (pair === undefined) { run.push(i); continue; }
      before.set(pair, run);
      order.push(pair);
      after.set(pair, (run = []));
    }
    return { before, after, order, start, end: run };
  };
  const a = split(from, 0), b = split(to, 1);
  const lone = (l: readonly number[] | undefined, side: 'from' | 'to'): MorphItem[] => (l ?? []).map((i) => (side === 'from' ? { from: i } : { to: i }));
  // (the first slide's own parts just in front of the matched part before them, the second's just behind the one after them)
  const out: MorphItem[][] = [lone(a.start, 'from')];
  for (const pair of (first ? a : b).order) out.push(lone(b.before.get(pair), 'to'), [{ pair }], lone(a.after.get(pair), 'from'));
  return [...out, lone(b.end, 'to')].flat();
}

/** Two slides ready to morph from one to the other at one size. */
export class MorphFrames {
  private base0 = document.createElement('canvas');
  private base1 = document.createElement('canvas');
  private from: Piece[];
  private to: Piece[];
  private pairs: [number, number][];
  /** What is drawn, back to front, in the first half and in the second (morphOrder). */
  private early: MorphItem[];
  private late: MorphItem[];
  private at = { x: 0, y: 0, k: 1 };
  /** The part of the slide shown (the pieces are cut to it). */
  private shown: Rect = { x1: 0, y1: 0, x2: 0, y2: 0 };

  /**
   * `shown`: the parts of the first slide still on it at its end (not those its animations took off).
   * `coming`: those of the second on it as it comes in (not those its animations are still to bring in); all of them when not given.
   */
  constructor(page0: SlidePage, doc0: Doc, shown: Part[] | MorphLook, page1: SlidePage, doc1: Doc, w: number, h: number, private dpr: number, fill: string | null, coming?: MorphLook) {
    const empty = (d: Doc) => subDoc(d, () => false);
    paintSlide(this.base0, w, h, dpr, page0, empty(doc0), fill);
    this.at = paintSlide(this.base1, w, h, dpr, page1, empty(doc1), fill);
    this.shown = shownRect(page1);
    const pieces = (page: SlidePage, doc: Doc, look: Part[] | MorphLook): Piece[] => {
      const { parts, paras, strip, emph, paraEmph } = Array.isArray(look) ? { parts: look, paras: undefined, strip: undefined, emph: undefined, paraEmph: undefined } : look;
      // (a sound's icon hidden during the show is in no picture of it)
      const unseen = new Set(withoutHiddenSounds(doc).hidden.map((x) => x.id));
      return parts.filter((p) => p.kind !== 'highlight' && !(p.kind === 'picture' && [...p.sel.shapes].every((id) => unseen.has(id)))).map((part) => {
        let one = subDoc(doc, (kind, id) => inPart(part, kind, id), strip);
        const at = slidePlace(w, h, page);
        let b0 = selectionBox(doc, part.sel, plainMeasure(doc)) ?? { x1: 0, y1: 0, x2: page.size.w, y2: page.size.h };
        for (const id of part.sel.shapes) { const s = doc.shapes.get(id); if (s) b0 = unionRect(b0, paintedBox(s, doc.style.lineWidth)); }
        const pad = 8, own = { x1: b0.x1 - pad, y1: b0.y1 - pad, x2: b0.x2 + pad, y2: b0.y2 + pad };
        const e = emph?.get(part), some = paras?.get(part), each = paraEmph?.get(part);
        // a structure turned in 3-D, as it was left: with room for it at any angle, as SlideFrames gives it
        let box = own;
        const view = part.kind === 'drawing' && e?.view && !isSameView(e.view) ? e.view : null;
        const turner = view ? new Turner(one) : null;
        if (view && turner && !turner.empty) {
          const c = turner.centre, r = turner.reach + doc.style.bondLength;
          one = turner.at(view);
          box = unionRect(box, { x1: c.x - r, y1: c.y - r, x2: c.x + r, y2: c.y + r });
        }
        // the bands of a text box's paragraphs, with the room SlideFrames gives each
        const bands = some || each ? paraBands(doc, Math.min(...part.sel.captions)).map((r) => ({ x1: r.x1 - 8, y1: r.y1 - 2, x2: r.x2 + 8, y2: r.y2 + 2 })) : [];
        const whole = () => bands.reduce(unionRect);
        // paragraphs moved, grown or colored one by one: each painted where it was left, on a canvas that holds them all
        const parasAt = each && (some ?? bands.map((_, n) => n)).filter((n) => bands[n]).map((n) => ({ band: bands[n], e: each.get(n), at: placedBy(each.get(n), bands[n], page.size, whole) }));
        if (parasAt?.length) box = parasAt.map((q) => (q.at ? boundsBy(q.at, q.band) : q.band)).reduce(unionRect);
        /** Painted straight onto a canvas the size of box `b`, not on a whole screen to be cut from (every part would cost a screen). */
        const paint = (b: Rect, draw: (ctx: CanvasRenderingContext2D) => void): { canvas: HTMLCanvasElement; x: number; y: number; q: number } => {
          const canvas = document.createElement('canvas');
          const x = Math.floor((at.x + b.x1 * at.k) * dpr), y = Math.floor((at.y + b.y1 * at.k) * dpr);
          const W = Math.max(1, Math.ceil((b.x2 - b.x1) * at.k * dpr)), H = Math.max(1, Math.ceil((b.y2 - b.y1) * at.k * dpr));
          // (one too big for a canvas, such as paragraphs flown far apart, is painted coarser)
          const q = Math.min(1, Math.sqrt(MAX_LAYER_PIXELS / (W * H)));
          canvas.width = Math.max(1, Math.floor(W * q));
          canvas.height = Math.max(1, Math.floor(H * q));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            // (its whole box, off the slide too: a piece may morph onto the slide from off it; draw() cuts to the slide)
            ctx.setTransform(at.k * dpr * q, 0, 0, at.k * dpr * q, (at.x * dpr - x) * q, (at.y * dpr - y) * q);
            draw(ctx);
          }
          return { canvas, x, y, q };
        };
        /** All of it in box `b`, in the color its animations left it (`colour`), cut to `cut`. */
        const picture = (b: Rect, colour: string | undefined, cut: Rect[]) => {
          const redrawn = colour && (part.kind === 'shape' || part.kind === 'text') ? recoloured(doc, part, colour) : null;
          const p = paint(b, (ctx) => {
            ctx.beginPath();
            for (const r of cut) ctx.rect(r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1);
            ctx.clip();
            drawDrawing(ctx, redrawn ?? one);
          });
          if (!colour || redrawn) return p;
          const canvas = document.createElement('canvas');
          canvas.width = p.canvas.width;
          canvas.height = p.canvas.height;
          stamp(canvas, p.canvas, colour);
          return { ...p, canvas };
        };
        const colourOf = (x: Emph | undefined) => (x?.color && x.mix > 0 ? x.color : undefined);
        let canvas: HTMLCanvasElement;
        if (parasAt?.length) {
          // (the text box is painted once in each color it has now, and the paragraphs taken from it)
          const inColour = new Map<string | undefined, ReturnType<typeof picture>>();
          canvas = paint(box, (ctx) => {
            for (const q of parasAt) {
              const colour = colourOf(q.e);
              let p = inColour.get(colour);
              if (!p) inColour.set(colour, (p = picture(own, colour, bands)));
              ctx.save();
              if (q.at) {
                ctx.translate(q.at.m.x + q.at.c.x, q.at.m.y + q.at.c.y);
                ctx.rotate((q.at.rot * Math.PI) / 180);
                ctx.scale(q.at.k, q.at.k);
                ctx.translate(-q.at.c.x, -q.at.c.y);
              }
              ctx.beginPath();
              ctx.rect(q.band.x1, q.band.y1, q.band.x2 - q.band.x1, q.band.y2 - q.band.y1);
              ctx.clip();
              ctx.globalAlpha = Math.max(0, Math.min(1, q.e?.alpha ?? 1));
              const d = at.k * dpr;
              ctx.drawImage(p.canvas, (p.x - at.x * dpr) / d, (p.y - at.y * dpr) / d, p.canvas.width / (d * p.q), p.canvas.height / (d * p.q));
              ctx.restore();
            }
          }).canvas;
        } else canvas = picture(box, colourOf(e), some ? some.map((n) => bands[n]).filter(Boolean) : [box]).canvas;
        // where its animations left it: moved, grown and turned about its middle, as the show drew it
        const put = placedBy(e, own, page.size, () => own);
        // (its own turn and see-through are in its picture; a box round paragraphs moved one by one is as it is)
        const { flat, ...has } = ownLook(doc, part), inside = parasAt?.length ? { rot: 0, alpha: has.alpha } : has;
        const flatBox = flat && inside.rot ? { x1: flat.x1 - pad, y1: flat.y1 - pad, x2: flat.x2 + pad, y2: flat.y2 + pad } : box;
        const size = { w: (flatBox.x2 - flatBox.x1) * (put?.k ?? 1), h: (flatBox.y2 - flatBox.y1) * (put?.k ?? 1) };
        let rot = 0;
        if (put) {
          const c = putBy(put, middleOf(box)), hw = ((box.x2 - box.x1) / 2) * put.k, hh = ((box.y2 - box.y1) / 2) * put.k;
          box = { x1: c.x - hw, y1: c.y - hh, x2: c.x + hw, y2: c.y + hh };
          // (whole turns are where it started: the morph doesn't take them back)
          rot = put.rot - 360 * Math.round(put.rot / 360);
        }
        const k = morphKey(doc, part);
        // (what is not the same picture as the thing on the other slide cross-fades with it)
        const look = JSON.stringify([some ?? null, colourOf(e) ?? null, view, each ? [...each] : null]);
        return { part, key: k.key, role: k.role, look, kind: k.kind, box, rot, alpha: Math.max(0, Math.min(1, e?.alpha ?? 1)), drawn: inside, size, canvas };
      });
    };
    this.from = pieces(page0, doc0, shown);
    this.to = pieces(page1, doc1, coming ?? slideParts(doc1));
    this.pairs = morphPairs(this.from, this.to);
    // (the pieces are listed kind by kind: the order they are drawn in is the slide's)
    const order = (doc: Doc, l: Piece[]) => { const at = frontRanks(doc, l.map((q) => q.part)); return l.map((_, i) => i).sort((a, b) => at.get(l[a].part)! - at.get(l[b].part)! || a - b); };
    const o0 = order(doc0, this.from), o1 = order(doc1, this.to);
    this.early = morphOrder(o0, o1, this.pairs, true);
    this.late = morphOrder(o0, o1, this.pairs, false);
  }

  /** One frame, `p` of the way from the first slide to the second. */
  draw(ctx: CanvasRenderingContext2D, p: number): void {
    const e = ease(p) * 0.5 + p * 0.5;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.base0, 0, 0);
    ctx.globalAlpha = e;
    ctx.drawImage(this.base1, 0, 0);
    const { x, y, k } = this.at, d = this.dpr, sr = this.shown;
    ctx.save();
    ctx.beginPath();
    ctx.rect((x + sr.x1 * k) * d, (y + sr.y1 * k) * d, (sr.x2 - sr.x1) * k * d, (sr.y2 - sr.y1) * k * d);
    ctx.clip();
    /** A piece with its middle at `c`, `size` big before it is turned, turned `rot` and see-through `alpha` in all: what its picture has of these already is left out. */
    const put = (pc: Piece, c: Vec, size: Piece['size'], rot: number, alpha: number, share: number, whole = pc.alpha) => {
      // (a fill set all the way see-through says nothing of the outline and text, which show: only what animations did counts)
      const a = share * (hollow(pc) ? whole : Math.min(1, alpha / pc.drawn.alpha));
      if (a <= 0) return;
      ctx.globalAlpha = Math.min(1, a);
      const X = (x + c.x * k) * d, Y = (y + c.y * k) * d;
      const sx = size.w / pc.size.w, sy = size.h / pc.size.h;
      const W = Math.max(1e-3, (pc.box.x2 - pc.box.x1) * k * d), H = Math.max(1e-3, (pc.box.y2 - pc.box.y1) * k * d);
      const by = rot - pc.drawn.rot;
      if (Math.abs(by) < 1e-9 && (!pc.drawn.rot || Math.abs(sx - sy) < 1e-9)) { ctx.drawImage(pc.canvas, X - (W * sx) / 2, Y - (H * sy) / 2, W * sx, H * sy); return; }
      ctx.save();
      ctx.translate(X, Y);
      if (pc.drawn.rot && Math.abs(sx - sy) >= 1e-9) {
        // (made wider or taller along its own sides, not the slide's)
        ctx.rotate((rot * Math.PI) / 180);
        ctx.scale(sx, sy);
        ctx.rotate((-pc.drawn.rot * Math.PI) / 180);
        ctx.drawImage(pc.canvas, -W / 2, -H / 2, W, H);
      } else {
        ctx.rotate((by * Math.PI) / 180);
        ctx.drawImage(pc.canvas, (-W * sx) / 2, (-H * sy) / 2, W * sx, H * sy);
      }
      ctx.restore();
    };
    const hollow = (pc: Piece) => pc.drawn.alpha < 1e-3;
    const turnOf = (pc: Piece) => pc.drawn.rot + pc.rot, solid = (pc: Piece) => pc.drawn.alpha * pc.alpha;
    const alone = (pc: Piece, share: number) => put(pc, middleOf(pc.box), pc.size, turnOf(pc), solid(pc), share);
    const mix = (a: number, b: number) => a + (b - a) * e;
    for (const item of e < 0.5 ? this.early : this.late) {
      if ('from' in item) { alone(this.from[item.from], 1 - e); continue; }
      if ('to' in item) { alone(this.to[item.to], e); continue; }
      const [i, j] = this.pairs[item.pair];
      const A = this.from[i], B = this.to[j], a = middleOf(A.box), b = middleOf(B.box);
      const c = { x: mix(a.x, b.x), y: mix(a.y, b.y) }, size = { w: mix(A.size.w, B.size.w), h: mix(A.size.h, B.size.h) };
      // (turned the shorter way round)
      const by = turnOf(B) - turnOf(A), rot = turnOf(A) + (by - 360 * Math.round(by / 360)) * e, alpha = mix(solid(A), solid(B));
      // (one see-through on its slide, the other by its animation: only the fill is on the slide, so they cross-fade)
      if (A.key === B.key && A.role === B.role && A.look === B.look && A.drawn.alpha === B.drawn.alpha) put(e < 0.5 ? A : B, c, size, rot, alpha, 1, mix(A.alpha, B.alpha));
      // (to or from one with no fill to see: each as its animations have it, or the outline would go as the fill does)
      else if (hollow(A) || hollow(B)) { const seen = mix(A.alpha, B.alpha); put(A, c, size, rot, A.drawn.alpha * seen, 1 - e, seen); put(B, c, size, rot, B.drawn.alpha * seen, e, seen); }
      else { put(A, c, size, rot, alpha, 1 - e); put(B, c, size, rot, alpha, e); }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

/**
 * One frame of a zoom, `p` of the way: in, the old slide grows about the box (CSS pixels × dpr)
 * until the new slide, drawn in the box as it grows, fills the screen; out, the reverse.
 */
export function drawZoom(ctx: CanvasRenderingContext2D, from: CanvasImageSource, to: CanvasImageSource, box: Rect, p: number, out: boolean, W: number, H: number): void {
  const e = ease(out ? 1 - p : p);
  const lerp = (a: number, b: number) => a + (b - a) * e;
  // the box now: from the zoom's box to the whole screen
  const r = { x1: lerp(box.x1, 0), y1: lerp(box.y1, 0), x2: lerp(box.x2, W), y2: lerp(box.y2, H) };
  const k = (r.x2 - r.x1) / Math.max(1, box.x2 - box.x1);
  // the slide the zoom is on, moved and grown with its box, then the zoomed slide in the box
  const outer = out ? to : from, inner = out ? from : to;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.setTransform(k, 0, 0, k, r.x1 - box.x1 * k, r.y1 - box.y1 * k);
  ctx.drawImage(outer, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(inner, r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1);
}

const DIR_VEC = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] } as const;

/** One frame of a transition, `p` of the way from the old slide to the new (whole canvases). */
export function drawTransition(ctx: CanvasRenderingContext2D, from: CanvasImageSource | null, to: CanvasImageSource, t: Transition, p: number, W: number, H: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const old = () => { if (from) ctx.drawImage(from, 0, 0); else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); } };
  const [dx, dy] = DIR_VEC[t.dir ?? 'left'];
  const e = ease(p);
  switch (t.kind) {
    case 'none': ctx.drawImage(to, 0, 0); return;
    // Morph without a slide before it (the first slide of the show) fades in
    case 'morph':
    case 'fade':
      old();
      ctx.globalAlpha = p;
      ctx.drawImage(to, 0, 0);
      ctx.globalAlpha = 1;
      return;
    case 'push':
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      if (from) ctx.drawImage(from, dx * e * W, dy * e * H);
      ctx.drawImage(to, dx * (e - 1) * W, dy * (e - 1) * H);
      return;
    case 'cover':
      old();
      ctx.drawImage(to, dx * (e - 1) * W, dy * (e - 1) * H);
      return;
    case 'wipe': {
      old();
      ctx.save();
      ctx.beginPath();
      // the new slide is uncovered from the side it comes from
      if (dx < 0) ctx.rect(W * (1 - p), 0, W * p, H);
      else if (dx > 0) ctx.rect(0, 0, W * p, H);
      else if (dy < 0) ctx.rect(0, H * (1 - p), W, H * p);
      else ctx.rect(0, 0, W, H * p);
      ctx.clip();
      ctx.drawImage(to, 0, 0);
      ctx.restore();
    }
  }
}

/** The animations a slide has played: its steps, and the clicks of each of its triggers (by the trigger's key). */
export interface Played { done: number; fired?: [string, number][] }

/**
 * Plays a deck on a canvas: a click plays the slide's next animations, or goes on to the next
 * slide with its transition. A click while something is moving finishes it at once.
 */
export class Player {
  i = 0;
  /** Steps of the slide's animations played so far. */
  done = 0;
  /**
   * The slide painted ready to play, by keyframe on a canvas slide (and the sweeps over two
   * keyframes that moves between them are drawn from): the few used last are kept.
   */
  private framesBy = new Map<string, SlideFrames>();
  /** A canvas the size of the show's, to fade a keyframe in on. */
  private scratch: HTMLCanvasElement | null = null;
  private moving: { kind: 'transition'; from: HTMLCanvasElement | null; to?: HTMLCanvasElement; t: Transition; t0: number; morph?: MorphFrames | null; was?: number; zoom?: { rect: Rect; out: boolean } } | { kind: 'step'; t0: number } | { kind: 'trigger'; key: string; t0: number } | { kind: 'fly'; from: number; to: number; t0: number; dur: number } | { kind: 'back'; t0: number; len: number; dur: number } | null = null;
  /** Clicks played so far of each of the slide's triggers (by the trigger's key). */
  private fired = new Map<string, { done: number }>();
  /** The slides the show plays, in order (a custom show, or a range of slides); every slide not hidden when null. */
  order: number[] | null = null;
  /** Where in `order` the slide showing stands: a slide the order has twice is told apart by it. */
  private at = 0;
  /**
   * On a canvas slide, a look at another keyframe (a compound number clicked, or a keyframe picked
   * in Presenter View's map): the keyframe the view is at until the next click flies it back.
   */
  private away: number | null = null;
  /** The presenter's own screen (Presenter View): a mini-map set to show there only shows. */
  presenter = false;
  /** The mini-map's drawing, painted once for the slide. */
  private mini: { id: string; frames: SlideFrames } | null = null;
  /** Show without animation (Set Up Show): every slide comes in with everything on it. */
  noAnimation = false;
  /** Go on by itself after each slide's time (Set Up Show: Using timings); off, only clicks go on. */
  useTimings = true;
  /** Recorded narrations are left silent (Set Up Show: Show without narration). */
  noNarration = false;
  private raf = 0;
  private loops = 0;
  private timer = 0;
  private timeUp = false;
  private w = 1;
  private h = 1;
  private dpr = 1;
  /** Steps played on the slide before a change of slide (what a morph starts from). */
  private wasDone = 0;
  /** The triggers' clicks played on it before then (as idleFired gives them). */
  private wasFired: Map<string, { done: number; t: number }> | undefined;
  /** Called when a click goes past the last slide. */
  onPastEnd: () => void = () => {};
  /** Called after each change of slide or step (to update a counter, say). */
  onChange: () => void = () => {};
  /**
   * The show went on by itself (a slide's time is up), to this place: the presenter's window tells the
   * audience's, which keeps no time of its own, where the show now is (not "one click on", which an
   * audience still in the middle of an animation would take as the end of that motion).
   */
  onAuto: (i: number, done: number) => void = () => {};
  /** Held (the presenter's Black Screen): a slide's time may run out, but the show waits to go on by itself until it is let go. */
  private held = false;
  hold(on: boolean): void {
    this.held = on;
    if (!on && this.timeUp && !this.moving) this.idle();
  }
  /** Called when everything has stopped moving. */
  onIdle: () => void = () => {};

  /** Something is moving (a transition or animations). */
  get busy(): boolean { return this.moving !== null; }
  /** Steps shown, a step still playing counted (where a window opened now should start). */
  get reached(): number { return this.done + (this.moving?.kind === 'step' ? 1 : 0); }
  /** Where the show is in its order (a custom show can show a slide twice); -1 with no order. */
  get showPos(): number { return this.order ? this.at : -1; }
  /** Steps of animations the slide has. */
  get stepCount(): number { return this.current.stepCount; }
  /** Where the slide showing sits on the canvas (CSS pixels; k is pixels per point). */
  get slidePlace(): { x: number; y: number; k: number } {
    // (looked round by hand: where the hand has put the view)
    if (this.free) return this.placeOf(this.free.view);
    return this.framePlace;
  }
  /** Where the slide sits in the frames painted ready to play (`current`): on a canvas slide, seen from the keyframe the show is at. */
  private get framePlace(): { x: number; y: number; k: number } {
    const f = this.framesBy.get(String(this.keyNow));
    if (f) return f.place;
    // worked out as paintSlide does, without painting the slide's pictures to find it
    return slidePlace(this.w, this.h, this.deck.page(this.i, this.keyNow));
  }

  /**
   * A point on the screen (CSS pixels) as `current` has it, which is asked what is there: the same
   * point, or, while a canvas slide is looked round by hand, where the keyframe's frames show what the
   * moved view shows there.
   */
  private toFrame(px: number, py: number): Vec {
    if (!this.free) return { x: px, y: py };
    void this.current;
    const at = this.slidePlace, f = this.framePlace;
    return { x: f.x + ((px - at.x) / at.k) * f.k, y: f.y + ((py - at.y) / at.k) * f.k };
  }

  /** The other way: a box that `current` gives, as it is on the screen. */
  private fromFrame<T extends { x: number; y: number; w: number; h: number }>(b: T): T {
    if (!this.free) return b;
    const at = this.slidePlace, f = this.framePlace, k = at.k / f.k;
    return { ...b, x: at.x + (b.x - f.x) * k, y: at.y + (b.y - f.y) * k, w: b.w * k, h: b.h * k };
  }

  /** Where the slide's videos and sounds are on the screen. */
  private spots(): MediaSpot[] {
    return this.current.videoSpots(this.done, this.idleFired()).map((s) => this.fromFrame(s));
  }

  /** Is a point on the slide's own place, not in the bars beside it, where a canvas looked around in shows nothing? */
  private onSlide(px: number, py: number): boolean {
    const size = this.deck.size, b = slidePlace(this.w, this.h, { size });
    return px >= b.x && py >= b.y && px <= b.x + size.w * b.k && py <= b.y + size.h * b.k;
  }

  /** The link at a point on the canvas (CSS pixels from its corner), if any. */
  linkAt(px: number, py: number): string | null {
    if (this.moving || !this.onSlide(px, py)) return null;
    const p = this.toFrame(px, py);
    return this.current.linkAt(p.x, p.y, this.done, this.idleFired());
  }

  /** What a click at a point does: a shape's action or zoom (with its box), else a link in the text. */
  actionAt(px: number, py: number): { link: string; zoom?: Shape['zoom']; id?: number; rect?: Rect } | null {
    if (this.moving || !this.onSlide(px, py)) return null;
    const p = this.toFrame(px, py);
    const sh = this.current.shapeActionAt(p.x, p.y, this.done, this.idleFired());
    if (sh) {
      const r = this.fromFrame({ x: sh.rect.x1, y: sh.rect.y1, w: sh.rect.x2 - sh.rect.x1, h: sh.rect.y2 - sh.rect.y1 });
      return { ...sh, rect: { x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h } };
    }
    const link = this.current.linkAt(p.x, p.y, this.done, this.idleFired());
    return link ? { link } : null;
  }

  /**
   * Called when a click would go on to the next slide: true when the show has dealt with it
   * (coming back from a zoom).
   */
  beforeNextSlide: () => boolean = () => false;

  /**
   * Zoom into slide i from a box on the canvas (CSS pixels), or (`out`) back out of the slide
   * showing to slide i, shrinking into its box there: where the zoom (shape `id`) is on the slide as it
   * comes back, at its keyframe and with the animations it had played (`played`; all but the triggers', where not given), as PowerPoint
   * comes back, not where it was when clicked (a canvas looked around in, a zoom moved since).
   */
  zoom(i: number, rect: Rect, out = false, id?: number, played: Played = { done: Infinity }): void {
    this.halt(true);
    const from = document.createElement('canvas');
    from.width = this.canvas.width;
    from.height = this.canvas.height;
    this.snapshot(from);
    this.started = true;
    this.wasDone = this.done;
    this.wasFired = this.idleFired();
    this.i = i;
    this.framesBy.clear();
    this.keyNow = 0;
    this.away = null;
    this.fired = new Map(out ? played.fired?.map(([k, done]) => [k, { done }]) : []);
    this.done = out ? Math.min(played.done, this.current.stepCount) : 0;
    this.timeUp = false;
    const back = out && id !== undefined ? this.deck.docOf(i).shapes.get(id) : undefined;
    // (one a trigger had moved: where the trigger left it, as the slide is drawn)
    if (back) rect = this.current.boxShown(back, this.done, this.idleFired());
    const d = this.dpr;
    this.moving = { kind: 'transition', from, t: { kind: 'fade', dur: 1 }, t0: performance.now(), zoom: { rect: { x1: rect.x1 * d, y1: rect.y1 * d, x2: rect.x2 * d, y2: rect.y2 * d }, out } };
    this.paint();
    this.loop();
    this.onChange();
  }

  /** The slide showing, copied onto `to` for a transition to go from: the slide itself while the screen is black or white (B or W) over it. */
  private snapshot(to: HTMLCanvasElement): void {
    const ctx = to.getContext('2d');
    if (!ctx) return;
    // (its pictures made again when they were let go meanwhile: the window's size changed, or a font or picture arrived)
    if (this.coverWith && this.started) this.drawNow(ctx, -1, this.firedAt(performance.now()));
    // (and with the picture of a see-through video, cut out while that played, now that the video is gone)
    else if (this.cutOut && this.started && !this.moving) this.drawNow(ctx, -1, this.firedAt(performance.now()));
    else ctx.drawImage(this.canvas, 0, 0);
  }

  constructor(private canvas: HTMLCanvasElement, readonly deck: Deck, private fill = '#000') {}

  resize(w: number, h: number, dpr: number): void {
    // the same size again (a resize event as the show starts): the slide's pictures still do
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    if (this.free) { this.free.frames = null; this.free.sharp = null; }
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.framesBy.clear();
    // before the first slide is shown there is nothing to paint (show() paints it)
    if (this.started) this.paint();
  }

  /** A slide has been shown (show or zoom), so a change of size paints it again. */
  private started = false;

  /** Paint the slide again from scratch (a picture or font has loaded). */
  refresh(): void {
    this.forget();
    this.paint();
  }

  /** Let the slide's pictures go, to be made again when next painted (fonts or pictures arrived), without painting now (the screen is blacked out). */
  forget(): void {
    this.framesBy.clear();
    this.mini = null;
    if (this.free) { this.free.frames = null; this.free.sharp = null; }
  }

  /** The labels of the slide showing (labelsNow) when its pictures were made. */
  private labels = '';
  /** Which labels the slide showing has now: its drawing's, and those of what the master and its layout draw behind it. */
  private labelsNow(): string {
    const s = this.deck.slides[this.i];
    return [this.deck.docOf(this.i), ...(s ? docsBehind(this.deck.master, s.layout).map(([, d]) => d) : [])].map((d) => d.stereo?.version ?? 0).join();
  }
  /** R/S and E/Z labels are known that weren't: the slide showing is made again if they are its own, what is moving going on from where it is. */
  labelsCame(): void {
    if (!this.started || !this.framesBy.size || this.labels === this.labelsNow()) return;
    this.forget();
    const m = this.moving;
    // (a transition's pictures are painted before it starts: painted over, not made anew, which would start it again)
    if (m?.kind === 'transition') {
      const to = m.to?.getContext('2d');
      if (to) this.drawNow(to, -1, this.firedAt(performance.now()));
      if (m.morph && m.was !== undefined) m.morph = this.morphFrom(m.was);
    }
    this.paint();
  }

  private mediaHidden = false;
  /** Videos hidden while the screen is blacked or whited out (B or W): they play on behind it, as the slide does. */
  hideMedia(on: boolean): void {
    this.mediaHidden = on;
    this.seeMedia();
  }

  /** The view is on its way from one part of a canvas slide to another. */
  private veiled = false;
  /** Videos hidden while a canvas slide's view moves (they play on, and are back in their places when it stops). */
  private veil(on: boolean): void {
    if (on === this.veiled) return;
    this.veiled = on;
    this.seeMedia();
  }

  private seeMedia(): void {
    for (const v of this.vids.values()) if (!v.media.audio) v.el.style.visibility = this.mediaHidden || this.veiled ? 'hidden' : '';
  }

  private coverWith: (() => void) | null = null;
  /**
   * A black or white screen (B or W) over the show: whatever paints the slide (an animation, a
   * transition, a picture arriving) paints this instead, and videos hide under it. The show goes on
   * behind it.
   */
  get cover(): (() => void) | null { return this.coverWith; }
  set cover(f: (() => void) | null) {
    this.coverWith = f;
    this.hideMedia(!!f);
    if (!f) this.dropBehind();
  }

  /** The show stops: everything moving, and every sound, stops with it. */
  stop(): void {
    this.halt(false);
    this.dropBehind();
    for (const v of this.carried) this.drop(v);
    this.carried = [];
    // (the files' blob: URLs, kept while the show ran, are let go now)
    for (const u of this.urls.values()) u.done();
    this.urls.clear();
  }

  /**
   * Each video or sound's file as a URL to play it from: a file kept in the drawing as a data: URL
   * plays from a blob: URL (see playableUrl), made once while it plays, which a sound playing across
   * slides goes on using; each is let go when nothing plays it any more (see videos), and all when
   * the show stops.
   */
  private urls = new Map<string, { url: string; done: () => void }>();
  private playable(src: string): string {
    let u = this.urls.get(src);
    if (!u) { u = playableUrl(src); this.urls.set(src, u); }
    return u.url;
  }

  /**
   * What is moving stops, ready for the next slide. A sound playing across slides (Play Across
   * Slides) goes on when the slide is changing (`changing`), instead of stopping with it.
   */
  private halt(changing: boolean): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.dropFree();
    this.moving = null;
    this.videos(false, changing);
  }

  private vids = new Map<number, { el: HTMLMediaElement; media: Media; tick: number }>();
  /** Sounds playing on from slides before (Play Across Slides). */
  private carried: { el: HTMLMediaElement; media: Media; tick: number }[] = [];
  private hush = false;
  /**
   * Media on the slides play without sound (presenter view: the audience's window has it). Set
   * after the show has started (the audience's window opens later), it mutes what already plays.
   */
  get quiet(): boolean { return this.hush; }
  set quiet(on: boolean) {
    if (on === this.hush) return;
    this.hush = on;
    for (const v of [...this.vids.values(), ...this.carried]) {
      // (its volume and fade set first: play() leaves them while it is muted)
      if (!on && !v.media.mute) v.el.volume = volumeAt(v.media, v.el.currentTime, Number.isFinite(v.el.duration) ? v.el.duration : v.media.length);
      v.el.muted = on || !!v.media.mute;
    }
  }

  /**
   * Videos play over the canvas, each in its picture's place (or the whole screen when it plays
   * full screen), and sounds unseen, while the slide is shown (not during a transition). They let
   * clicks through to the show; a click on one starts or pauses it (clickMedia). Each plays the
   * part of its file between its trims, at its volume, faded in and out, round and round unless
   * it plays once.
   */
  private videos(on: boolean, carry = false): void {
    this.veil(false);
    const host = this.canvas.parentElement;
    const spots = on && host ? [...this.spots(), ...this.current.hiddenSpots].filter((x) => !(this.noNarration && x.media.narration)) : [];
    const keep = new Set(spots.map((s) => s.id));
    for (const [id, v] of this.vids) {
      if (keep.has(id)) continue;
      this.vids.delete(id);
      // a sound playing across slides goes on when the slide changes (not when the show stops, see stop)
      if ((on || carry) && v.media.audio && v.media.across && !v.el.paused) { this.carried.push(v); continue; }
      this.drop(v);
    }
    // a sound carried over that has finished is let go
    this.carried = this.carried.filter((v) => { if (!v.el.paused) return true; this.drop(v); return false; });
    // and the blob: URLs of files nothing plays now, nor will on this slide (a big video's copy is
    // not kept for the whole show: shown again, it is made again)
    const using = new Set([...this.vids.values(), ...this.carried].map((v) => v.media.src).concat(spots.map((x) => x.media.src)));
    for (const [src, u] of this.urls) if (!using.has(src)) { u.done(); this.urls.delete(src); }
    if (!host || !spots.length) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    for (const s of spots) {
      let v = this.vids.get(s.id);
      // a sound carried over from this very slide (back to it, or a custom show that returns to it) goes on as the one sound it is
      if (!v) {
        const k = this.carried.findIndex((c) => c.media === s.media || (c.media.audio && s.media.audio && c.media.src === s.media.src));
        if (k >= 0) { v = this.carried.splice(k, 1)[0]; this.vids.set(s.id, v); }
      }
      if (!v) {
        const m = s.media;
        const el = document.createElement(m.audio ? 'audio' : 'video');
        if (el instanceof HTMLVideoElement) el.playsInline = true;
        el.muted = this.quiet || !!m.mute;
        el.preload = 'auto';
        // (a file kept in the drawing as a data: URL plays from a blob: URL: see playable)
        el.src = this.playable(m.src);
        el.style.position = 'absolute';
        el.style.pointerEvents = 'none';
        el.style.objectFit = 'fill';
        if (m.audio) el.style.display = 'none';
        else if (this.mediaHidden) el.style.visibility = 'hidden';
        // (a see-through one's picture on the slide goes once it has a frame of its own)
        if (!m.audio) el.addEventListener('loadeddata', () => { this.loaded.add(el); if (el.isConnected && this.started && el.style.opacity && !this.moving) this.paint(); }, { once: true });
        host.append(el);
        const win = () => playWindow(m, Number.isFinite(el.duration) ? el.duration : m.length);
        el.addEventListener('loadedmetadata', () => { if (el.currentTime < win().start) el.currentTime = win().start; });
        // trims, fades and looping, checked often while it plays
        const tick = window.setInterval(() => {
          if (el.paused) return;
          const w = win();
          if (el.currentTime < w.start - 0.05) el.currentTime = w.start;
          if (el.currentTime >= w.end - 0.03 || el.ended) {
            if (!m.once) { el.currentTime = w.start; void el.play().catch(() => {}); }
            else { el.pause(); if (m.rewind) el.currentTime = w.start; this.fullScreen(v!, false); }
          }
          if (!el.muted) el.volume = volumeAt(m, el.currentTime, Number.isFinite(el.duration) ? el.duration : m.length);
        }, 40);
        // (the file's own end pauses it before the check above sees it: one that loops starts again here)
        el.addEventListener('ended', () => {
          // (not one let go as the slide changed, nor one with nothing left between its trims to play)
          if (!el.isConnected) return;
          if (!m.once) { const w = win(); if (w.end - w.start > 0.1) { el.currentTime = w.start; void el.play().catch(() => {}); } return; }
          if (m.rewind) el.currentTime = win().start;
          this.fullScreen(v!, false);
        });
        v = { el, media: m, tick };
        this.vids.set(s.id, v);
        // (a sound with its icon hidden has nothing to click: it starts by itself, as Playback says)
        if (m.start !== 'click' || (m.audio && m.hide)) this.play(v);
      }
      if (!v.media.audio) this.place(v.el, s);
    }
  }

  /** The videos already playing go along with their own animations while a step or a trigger's plays, `t` seconds into the step (where the view has them, as a canvas is looked round). */
  private followVideos(t: number, fired: Map<string, { done: number; t: number }>): void {
    if (![...this.vids.values()].some((v) => !v.media.audio)) return;
    const gone = new Set(this.vids.keys());
    for (const s of this.current.videoSpots(this.done, fired, t).map((x) => this.fromFrame(x))) {
      const v = this.vids.get(s.id);
      gone.delete(s.id);
      if (v && !v.media.audio) this.place(v.el, s);
    }
    // (one gone out before the rest of its step has played is not left as its last frame had it)
    for (const id of gone) { const v = this.vids.get(id)!; if (!v.media.audio) v.el.style.opacity = '0'; }
  }

  private place(el: HTMLMediaElement, s: Omit<MediaSpot, 'id' | 'media'>): void {
    const full = el.dataset.full === '1';
    // (turned as the picture under it is, about its middle; full screen, not turned)
    el.style.transform = s.rot && !full ? `rotate(${s.rot}deg)` : '';
    el.style.left = `${this.canvas.offsetLeft + (full ? 0 : s.x)}px`;
    el.style.top = `${this.canvas.offsetTop + (full ? 0 : s.y)}px`;
    el.style.width = `${full ? this.w : s.w}px`;
    el.style.height = `${full ? this.h : s.h}px`;
    el.style.objectFit = full ? 'contain' : 'fill';
    el.style.background = full ? '#000' : '';
    el.style.opacity = s.alpha !== undefined && !full ? String(s.alpha) : '';
    const edge = full ? null : this.cutToSlide(s), wiped = full || !s.wipe ? null : s.wipe.map((q) => ({ x: q.x * s.w, y: q.y * s.h }));
    const cut = wiped && edge ? clipConvex(wiped, edge) : wiped ?? edge;
    // (none of it left: a cut with no area)
    el.style.clipPath = cut ? `polygon(${(cut.length ? cut : [{ x: 0, y: 0 }]).map((q) => `${q.x.toFixed(1)}px ${q.y.toFixed(1)}px`).join(', ')})` : '';
  }

  /**
   * On a canvas slide, where a view can have part of a video past the slide's own place on the screen, and for one flying in or out:
   * the cut that keeps it inside, as the drawing is, in the video's own coordinates (it is turned after
   * it is cut). None when all of it is inside.
   */
  private cutToSlide(s: { x: number; y: number; w: number; h: number; rot?: number; flying?: boolean }): Vec[] | null {
    if (!s.flying && !this.deck.slides[this.i]?.canvas) return null;
    const size = this.deck.size, at = slidePlace(this.w, this.h, { size });
    const box = { x1: at.x, y1: at.y, x2: at.x + size.w * at.k, y2: at.y + size.h * at.k };
    const mid = { x: s.x + s.w / 2, y: s.y + s.h / 2 }, rot = s.rot ?? 0;
    const corners = (x1: number, y1: number, x2: number, y2: number): Vec[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
    if (corners(s.x, s.y, s.x + s.w, s.y + s.h).map((q) => turnAbout(q, mid, rot)).every((q) => q.x >= box.x1 - 0.5 && q.x <= box.x2 + 0.5 && q.y >= box.y1 - 0.5 && q.y <= box.y2 + 0.5)) return null;
    return corners(box.x1, box.y1, box.x2, box.y2).map((q) => turnAbout(q, mid, -rot)).map((q) => ({ x: q.x - s.x, y: q.y - s.y }));
  }

  private play(v: { el: HTMLMediaElement; media: Media }): void {
    const el = v.el;
    if (!el.muted) el.volume = volumeAt(v.media, Math.max(el.currentTime, playWindow(v.media).start));
    this.fullScreen(v, true);
    void el.play().catch(() => {
      // sound may not play without a click in this window: play it silently instead
      if (el.muted) return;
      el.muted = true;
      void el.play().catch(() => { /* the still picture under it shows instead */ });
    });
  }

  /** A video that plays full screen fills the show while it plays. */
  private fullScreen(v: { el: HTMLMediaElement; media: Media }, on: boolean): void {
    if (v.media.audio || !v.media.full) return;
    v.el.dataset.full = on ? '1' : '';
    const s = this.spots().find((x) => this.vids.get(x.id) === v);
    if (s) this.place(v.el, s);
  }

  private drop(v: { el: HTMLMediaElement; tick: number }): void {
    clearInterval(v.tick);
    v.el.pause();
    v.el.remove();
  }

  /** A click in the show on a video or a sound's icon starts or pauses it; false when there is none there. */
  clickMedia(px: number, py: number): boolean {
    if (this.moving) return false;
    const p = this.toFrame(px, py);
    const s = this.current.mediaSpotAt(p.x, p.y, this.done, this.idleFired(), (x) => this.vids.has(x.id));
    const v = s && this.vids.get(s.id);
    if (!v) return false;
    if (v.el.paused) {
      const w = playWindow(v.media, Number.isFinite(v.el.duration) ? v.el.duration : v.media.length);
      if (v.el.currentTime >= w.end - 0.05) v.el.currentTime = w.start;
      this.play(v);
    } else { v.el.pause(); this.fullScreen(v, false); }
    return true;
  }

  /** Whether there is a video or sound to click at a point (for the pointer). */
  mediaAt(px: number, py: number): boolean {
    if (this.moving) return false;
    const p = this.toFrame(px, py);
    return !!this.current.mediaSpotAt(p.x, p.y, this.done, this.idleFired());
  }

  /** A morph from slide `was` (as it was left) to the slide now showing. */
  private morphFrom(was: number): MorphFrames | undefined {
    const s = this.deck.slides[was];
    if (!s) return undefined;
    // (the animations as the show played them: none without animation, when everything was showing)
    const doc0 = this.deck.docOf(was), doc1 = this.deck.docOf(this.i);
    try {
      return new MorphFrames(this.deck.page(was), doc0, morphLook(doc0, this.animsOf(was), this.wasDone, this.wasFired, this.deck.size), this.deck.page(this.i), doc1, this.w, this.h, this.dpr, this.fill,
        morphLook(doc1, this.animsOf(this.i), this.done, undefined, this.deck.size));
    } catch {
      return undefined;
    }
  }

  /**
   * Slide i's animations as the show plays them: none without animation (Set Up Show), though a
   * canvas slide still moves from keyframe to keyframe; keyframe moves timed (canvas.ts).
   */
  private animsOf(i: number): Anim[] {
    const s = this.deck.slides[i];
    let anims = s?.anims ?? [];
    if (this.noAnimation) anims = anims.filter(isCamera);
    return s?.canvas ? timedCamera(anims, s.canvas.keys, this.deck.size) : anims;
  }

  /** The slide painted ready to play: keyframe `key`'s part of it on a canvas slide. */
  private framesFor(i: number, key = 0): SlideFrames {
    return this.keep(String(key), () => new SlideFrames(this.deck.page(i, key), this.deck.docOf(i), this.animsOf(i), this.w, this.h, this.dpr, this.fill));
  }

  /** The videos' elements that have a frame to show (loaded far enough). */
  private readonly loaded = new WeakSet<HTMLMediaElement>();
  /** Whether a video plays over its picture, with a frame of its own showing there. */
  private readonly showsFrame = (id: number): boolean => { const v = this.vids.get(id), on = !!v && !v.media.audio && this.loaded.has(v.el) && v.el.style.visibility !== 'hidden'; if (on) this.cutOut = true; return on; };
  /** The slide as last drawn has a see-through video's picture cut out of it. */
  private cutOut = false;

  /** Frames made once and kept, a few at a time (each is the size of the screen, or bigger). */
  private keep(id: string, make: () => SlideFrames): SlideFrames {
    let f = this.framesBy.get(id);
    if (!this.framesBy.size) this.labels = this.labelsNow();
    if (f) this.framesBy.delete(id);
    else { f = make(); f.playing = this.showsFrame; }
    this.framesBy.set(id, f);
    for (const old of this.framesBy.keys()) {
      if (this.framesBy.size <= 4) break;
      this.framesBy.delete(old);
    }
    return f;
  }

  /** Where a canvas slide's view is after `done` steps and `t` seconds into the next ({ at: 0 } on any other slide). */
  private camera(done = this.done, t = -1): CameraAt {
    const keys = this.deck.slides[this.i]?.canvas?.keys;
    return keys?.length ? cameraAt(this.current.steps, keys, done, t) : { at: 0 };
  }

  /** On a canvas slide, the keyframe showing (the one the view last got to). */
  get key(): number {
    void this.current;
    return this.keyNow;
  }

  /** On a canvas slide, the keyframe showing after `done` steps. */
  keyAfter(done: number): number {
    const c = this.camera(done);
    return 'at' in c ? c.at : c.from;
  }

  /** Where a part of the canvas shown on the screen goes (CSS pixels; k is pixels per point), and where the slide's own place is. */
  private placeOf(view: Rect): { x: number; y: number; k: number } {
    return slidePlace(this.w, this.h, { size: this.deck.size, view });
  }

  /**
   * Under a canvas slide's drawing: the fill round the slide's place, the canvas's background
   * as the view `view` sees it, and the screen layer (the master's shapes and footer, and the
   * keyframes' titles go over the drawing: drawOver). Leaves `ctx` cut to the slide's place.
   */
  private drawUnder(ctx: CanvasRenderingContext2D, view: Rect): void {
    const d = this.dpr, size = this.deck.size;
    const page = this.deck.page(this.i, this.keyNow);
    const box = slidePlace(this.w, this.h, { size });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.fill;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.beginPath();
    ctx.rect(box.x * d, box.y * d, size.w * box.k * d, size.h * box.k * d);
    ctx.clip();
    const at = this.placeOf(view);
    ctx.setTransform(at.k * d, 0, 0, at.k * d, at.x * d, at.y * d);
    drawCanvasUnder(ctx, page, view, true);
    ctx.setTransform(box.k * d, 0, 0, box.k * d, box.x * d, box.y * d);
    drawScreen(ctx, page);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /**
   * Over a canvas slide's drawing: the veils that dim what is outside keyframes' spotlights (or,
   * with Dim Outside, outside the keyframes), each keyframe with how much of its veil shows; the
   * keyframes' titles, each with how much of it shows; and the mini-map.
   */
  private drawOver(ctx: CanvasRenderingContext2D, view: Rect, veils: [Keyframe, number][], titles: [string | undefined, number][]): void {
    const d = this.dpr, size = this.deck.size, c = this.deck.slides[this.i].canvas!;
    const page = this.deck.page(this.i, this.keyNow), base = pageBase(page);
    const at = this.placeOf(view);
    ctx.setTransform(at.k * d, 0, 0, at.k * d, at.x * d, at.y * d);
    for (const [k, a] of veils) {
      const focus = k.spot ?? (c.show?.dim ? keyRect(k, size) : null);
      if (focus) drawVeil(ctx, focus, base, a);
    }
    const box = slidePlace(this.w, this.h, { size });
    ctx.setTransform(box.k * d, 0, 0, box.k * d, box.x * d, box.y * d);
    for (const [title, a] of titles) if (title && a > 0) drawKeyTitle(ctx, page, title, a);
    if (this.minimapShown(c)) this.drawMinimap(ctx, c, view, base);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  private minimapShown(c: CanvasData): boolean {
    return this.mapOn || this.free !== null || c.show?.minimap === 'show' || (c.show?.minimap === 'presenter' && this.presenter);
  }

  /**
   * Where the mini-map goes: its box on the screen (CSS pixels), in the slide's bottom right
   * corner, the part of the canvas it shows (all the keyframes) and its scale (pixels per point).
   */
  private minimapPlace(c: CanvasData): { box: Rect; area: Rect; k: number } {
    const size = this.deck.size, slide = slidePlace(this.w, this.h, { size });
    const b = keysBounds(c, size), m = 0.04 * Math.max(b.x2 - b.x1, b.y2 - b.y1);
    const area = { x1: b.x1 - m, y1: b.y1 - m, x2: b.x2 + m, y2: b.y2 + m };
    const sw = size.w * slide.k, sh = size.h * slide.k;
    const k = Math.min((0.2 * sw) / (area.x2 - area.x1), (0.28 * sh) / (area.y2 - area.y1));
    const w = (area.x2 - area.x1) * k, h = (area.y2 - area.y1) * k, gap = Math.max(6, 0.015 * sw);
    const x2 = slide.x + sw - gap, y2 = slide.y + sh - gap;
    return { box: { x1: x2 - w, y1: y2 - h, x2, y2 }, area, k };
  }

  /** A small map of the whole canvas in the corner, with the keyframes' outlines and where the view is. */
  private drawMinimap(ctx: CanvasRenderingContext2D, c: CanvasData, view: Rect, base: string): void {
    const d = this.dpr, size = this.deck.size;
    const { box, area, k } = this.minimapPlace(c);
    const w = box.x2 - box.x1, h = box.y2 - box.y1;
    const id = `${this.i} ${Math.round(w)}x${Math.round(h)}`;
    if (this.mini?.id !== id) this.mini = { id, frames: new SlideFrames({ ...this.deck.page(this.i), view: area }, this.deck.docOf(this.i), this.animsOf(this.i), w, h, d, null) };
    ctx.save();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.shadowColor = 'rgba(0,0,0,0.25)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = base;
    ctx.fillRect(box.x1, box.y1, w, h);
    ctx.shadowColor = 'transparent';
    ctx.globalAlpha = 0.85;
    this.mini.frames.drawAt(ctx, { x: box.x1 - area.x1 * k, y: box.y1 - area.y1 * k, k }, this.done, -1, this.firedAt(performance.now()));
    ctx.globalAlpha = 1;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const toBox = (r: Rect) => [box.x1 + (r.x1 - area.x1) * k, box.y1 + (r.y1 - area.y1) * k, (r.x2 - r.x1) * k, (r.y2 - r.y1) * k] as const;
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = 'rgba(110,110,120,0.55)';
    for (const key of c.keys) ctx.strokeRect(...toBox(keyRect(key, size)));
    ctx.fillStyle = 'rgba(43,123,214,0.14)';
    ctx.strokeStyle = '#2b7bd6';
    ctx.lineWidth = 1.5;
    ctx.fillRect(...toBox(view));
    ctx.strokeRect(...toBox(view));
    ctx.strokeStyle = 'rgba(110,110,120,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(box.x1, box.y1, w, h);
    ctx.restore();
  }

  /** The canvas point under a point (CSS pixels) on the mini-map, if it shows: null off it. */
  minimapPointAt(px: number, py: number): Vec | null {
    const c = this.deck.slides[this.i]?.canvas;
    if (!c?.keys.length || !this.minimapShown(c)) return null;
    const { box, area, k } = this.minimapPlace(c);
    if (px < box.x1 || px > box.x2 || py < box.y1 || py > box.y2) return null;
    return { x: area.x1 + (px - box.x1) / k, y: area.y1 + (py - box.y1) / k };
  }

  /** The keyframe under a point (CSS pixels) on the mini-map, if it shows: -1 off it. */
  minimapKeyAt(px: number, py: number): number {
    const c = this.deck.slides[this.i]?.canvas;
    if (!c?.keys.length || !this.minimapShown(c) || this.moving) return -1;
    const { box, area, k } = this.minimapPlace(c);
    if (px < box.x1 || px > box.x2 || py < box.y1 || py > box.y2) return -1;
    const q = { x: area.x1 + (px - box.x1) / k, y: area.y1 + (py - box.y1) / k };
    const size = this.deck.size;
    // the smallest keyframe there, else the nearest
    let best = -1, score = Infinity;
    c.keys.forEach((key, i) => {
      const r = keyRect(key, size);
      const inside = q.x >= r.x1 && q.x <= r.x2 && q.y >= r.y1 && q.y <= r.y2;
      const sc = inside ? key.zoom - 1e6 : Math.hypot(q.x - (r.x1 + r.x2) / 2, q.y - (r.y1 + r.y2) / 2);
      if (sc < score) { score = sc; best = i; }
    });
    return best;
  }

  /**
   * On a canvas slide, the keyframe a compound number at a point (CSS pixels) takes the show to:
   * the first keyframe that has that compound in it. -1 when there is no compound number there,
   * the canvas's compound links are off, or the compound is from the keyframe showing.
   */
  compoundAt(px: number, py: number): number {
    if (this.moving) return -1;
    const c = this.deck.slides[this.i]?.canvas;
    if (!c?.keys.length || c.show?.noLinks) return -1;
    const p = this.toFrame(px, py);
    const hit = this.current.textAt(p.x, p.y, (t) => !!compoundId(plainText(t.runs)), this.done, this.idleFired());
    if (!hit) return -1;
    const id = compoundId(plainText(hit.runs)), size = this.deck.size;
    const same = [...this.deck.docOf(this.i).captions.values()].filter((t) => !t.hidden && compoundId(plainText(t.runs)) === id);
    const home = c.keys.findIndex((k) => {
      const r = keyRect(k, size);
      return same.some((t) => t.x >= r.x1 && t.x <= r.x2 && t.y >= r.y1 && t.y <= r.y2);
    });
    return home >= 0 && home !== this.key ? home : -1;
  }

  /**
   * Fly to keyframe `key` of the canvas slide showing. A look (`go` false): the next click flies
   * back to where the show was. A jump (`go`): the show goes on from that keyframe.
   */
  flyTo(key: number, go = false): void {
    const keys = this.deck.slides[this.i]?.canvas?.keys;
    if (!keys?.[key]) return;
    // (without going on to the next slide, though this one's time may be up)
    if (this.moving) this.finish(false);
    // (and that time starts again, or the show would leave the slide as soon as the view gets there)
    this.startClock();
    const from = this.away ?? this.keyAfter(this.done);
    if (go) {
      // the first time the show gets to that keyframe
      let d = 0;
      while (d < this.current.stepCount && this.keyAfter(d) !== key) d++;
      if (this.keyAfter(d) === key) { this.done = d; this.away = null; } else this.away = key;
    } else this.away = key === this.keyAfter(this.done) ? null : key;
    this.fly(from, key);
  }

  /** Back from a look at another keyframe to where the show was. */
  private flyBack(): void {
    const from = this.away!;
    this.away = null;
    this.fly(from, this.keyAfter(this.done));
  }

  private fly(from: number, to: number): void {
    const keys = this.deck.slides[this.i].canvas!.keys;
    // looked round by hand: the view goes there from where the hand has put it
    if (this.free) { this.glideBack(); this.onChange(); return; }
    if (from !== to) {
      this.moving = { kind: 'fly', from, to, t0: performance.now(), dur: Math.min(1.8, distanceDur(keys[from], keys[to], this.deck.size) * 1.2) };
      this.loop();
      this.onChange();
      return;
    }
    this.paint();
    this.onChange();
    this.idle();
  }

  /** Where the show is looking away to (a compound's keyframe), or null. */
  get lookingAway(): number | null { return this.away; }

  // ---------------------------------------------------------------- free navigation

  /**
   * On a canvas slide, a look round the canvas by hand (drag to pan, scroll to zoom): the part in
   * view, the part painted once to glide over (`sweep`, `f` times the screen's size), a sharp
   * painting of the view once it stops moving, and the glide back to where the show was.
   */
  private free: { view: Rect; sweep: Rect; f: number; frames: SlideFrames | null; sharp: { id: string; frames: SlideFrames } | null; settled: boolean; back?: { from: Rect; to: Rect; t0: number } } | null = null;
  private freeTimer = 0;
  private freeRaf = 0;
  /** The mini-map shows whatever the canvas says (the show's Map button). */
  mapOn = false;

  /** The slide showing is a canvas slide, so it can be looked round freely. */
  get canLookRound(): boolean {
    return !!this.deck.slides[this.i]?.canvas?.keys.length && this.moving?.kind !== 'transition';
  }

  /** Looking round by hand, away from where the show was. */
  get lookingRound(): boolean { return this.free !== null && !this.free.back; }

  /** The part of the canvas in view while looking round (canvas points), or null. */
  get freeView(): Rect | null { return this.free?.view ?? null; }

  /** Where the show's own view is now on a canvas slide. */
  private showView(): Rect {
    const keys = this.deck.slides[this.i].canvas!.keys, size = this.deck.size;
    return keyRect(keys[this.away ?? this.keyAfter(this.done)] ?? keys[0], size);
  }

  /** Start looking round from where the show is (false: not a canvas slide). */
  private lookRound(): boolean {
    if (!this.canLookRound) return false;
    if (this.free?.back) { cancelAnimationFrame(this.freeRaf); this.free.back = undefined; }
    if (this.free) return true;
    // (without going on to the next slide, though this one's time may be up: it does when the look round is over)
    if (this.moving) this.finish(false);
    const size = this.deck.size, c = this.deck.slides[this.i].canvas!;
    const view = this.showView();
    const b = this.deck.docOf(this.i).bounds();
    const all = unionRect(keysBounds(c, size), b);
    const m = 0.08 * Math.max(all.x2 - all.x1, all.y2 - all.y1);
    const sweep = slideShaped({ x1: all.x1 - m, y1: all.y1 - m, x2: all.x2 + m, y2: all.y2 + m }, size);
    const W = this.canvas.width, H = this.canvas.height;
    const f = Math.max(1, Math.min((sweep.x2 - sweep.x1) / (view.x2 - view.x1), 3, Math.sqrt(36e6 / Math.max(1, W * H))));
    this.free = { view, sweep, f, frames: null, sharp: null, settled: false };
    return true;
  }

  /** Keep a view inside the canvas, no bigger than all of it and no smaller than a twelfth of a slide. */
  private clampView(v: Rect): Rect {
    const fr = this.free!, size = this.deck.size;
    let w = v.x2 - v.x1;
    w = Math.max(size.w / 12, Math.min(w, (fr.sweep.x2 - fr.sweep.x1) * 1.1));
    const h = (w * size.h) / size.w;
    let cx = (v.x1 + v.x2) / 2, cy = (v.y1 + v.y2) / 2;
    cx = Math.max(fr.sweep.x1, Math.min(fr.sweep.x2, cx));
    cy = Math.max(fr.sweep.y1, Math.min(fr.sweep.y2, cy));
    return { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 };
  }

  private setFreeView(v: Rect): void {
    const fr = this.free!;
    fr.view = this.clampView(v);
    fr.settled = false;
    this.paint();
    clearTimeout(this.freeTimer);
    // once it stops moving, the view is painted sharp at the size it is seen
    this.freeTimer = window.setTimeout(() => { if (this.free === fr && !fr.back) { fr.settled = true; this.paint(); } }, 180);
    this.onChange();
  }

  /** Start looking round by hand from where the show is (a right-click, L, an action button). False: not a canvas slide. */
  startLookRound(): boolean {
    if (!this.lookRound()) return false;
    this.paint();
    this.onChange();
    return true;
  }

  /** While looking round, move the view so canvas point `q` is in the middle (a click on the mini-map). */
  centreOn(q: Vec): boolean {
    if (!this.lookingRound) return false;
    const v = this.free!.view, w = v.x2 - v.x1, h = v.y2 - v.y1;
    this.setFreeView({ x1: q.x - w / 2, y1: q.y - h / 2, x2: q.x + w / 2, y2: q.y + h / 2 });
    return true;
  }

  /** Drag the canvas by (dx, dy) CSS pixels. */
  panBy(dx: number, dy: number): boolean {
    if (!this.lookRound()) return false;
    const v = this.free!.view, k = this.placeOf(v).k;
    this.setFreeView({ x1: v.x1 - dx / k, y1: v.y1 - dy / k, x2: v.x2 - dx / k, y2: v.y2 - dy / k });
    return true;
  }

  /** Zoom by `factor` (over 1: in) keeping the point (px, py) (CSS pixels) where it is; the middle of the slide when not given. */
  zoomAt(factor: number, px?: number, py?: number): boolean {
    if (!Number.isFinite(factor) || factor <= 0) return false;
    if (!this.lookRound()) return false;
    // (the view's place already counts where the view starts: a canvas point is (screen - at) / k)
    const v = this.free!.view, at = this.placeOf(v);
    const sx = px ?? at.x + ((v.x1 + v.x2) / 2) * at.k, sy = py ?? at.y + ((v.y1 + v.y2) / 2) * at.k;
    const q = { x: (sx - at.x) / at.k, y: (sy - at.y) / at.k };
    const z = 1 / factor;
    const next = { x1: q.x + (v.x1 - q.x) * z, y1: q.y + (v.y1 - q.y) * z, x2: q.x + (v.x2 - q.x) * z, y2: q.y + (v.y2 - q.y) * z };
    // (at the nearest or furthest zoom, turning further doesn't move the view towards the pointer)
    if (Math.abs((this.clampView(next).x2 - this.clampView(next).x1) - (v.x2 - v.x1)) < 1e-9 * (v.x2 - v.x1)) return true;
    this.setFreeView(next);
    return true;
  }

  /** Show the view another window is looking round at (presenter view's to the audience's), or, for null, glide back to the show. */
  lookAt(view: Rect | null): void {
    if (!view) this.lookBack();
    else if ([view.x1, view.y1, view.x2, view.y2].every(Number.isFinite) && view.x2 > view.x1 && this.lookRound()) this.setFreeView(view);
  }

  /** Glide back from looking round to where the show was. False when not looking round. */
  lookBack(): boolean {
    if (!this.free || this.free.back) return false;
    this.glideBack();
    return true;
  }

  /** The glide from the view the hand has made to the show's own, then on by itself if the slide's time is up. */
  private glideBack(): void {
    const fr = this.free!;
    clearTimeout(this.freeTimer);
    cancelAnimationFrame(this.freeRaf);
    fr.back = { from: fr.view, to: this.showView(), t0: performance.now() };
    fr.settled = false;
    const tick = () => {
      if (this.free !== fr || !fr.back) return;
      const p = Math.min(1, (performance.now() - fr.back.t0) / 450);
      const e = ease(p), a = fr.back.from, b = fr.back.to;
      fr.view = { x1: a.x1 + (b.x1 - a.x1) * e, y1: a.y1 + (b.y1 - a.y1) * e, x2: a.x2 + (b.x2 - a.x2) * e, y2: a.y2 + (b.y2 - a.y2) * e };
      // (each time, so the ink drawn on the canvas moves with it)
      if (p >= 1) { this.free = null; this.paint(); this.onChange(); this.idle(); return; }
      this.paint();
      this.onChange();
      this.freeRaf = requestAnimationFrame(tick);
    };
    this.freeRaf = requestAnimationFrame(tick);
  }

  /** Stop looking round at once (a new slide). */
  private dropFree(): void {
    cancelAnimationFrame(this.freeRaf);
    clearTimeout(this.freeTimer);
    this.free = null;
  }

  /** The canvas slide seen where the hand has put the view. */
  private drawFree(ctx: CanvasRenderingContext2D, t: number, fired: Map<string, { done: number; t: number }>): void {
    const fr = this.free!, view = fr.view;
    fr.frames ??= new SlideFrames({ ...this.deck.page(this.i), view: fr.sweep }, this.deck.docOf(this.i), this.animsOf(this.i), this.w * fr.f, this.h * fr.f, this.dpr, this.fill);
    fr.frames.playing = this.showsFrame;
    ctx.save();
    this.drawUnder(ctx, view);
    fr.frames.drawAt(ctx, this.placeOf(view), this.done, t, fired);
    if (fr.settled) {
      const id = [view.x1, view.y1, view.x2, view.y2].map((v) => v.toFixed(2)).join(' ');
      if (fr.sharp?.id !== id) fr.sharp = { id, frames: new SlideFrames({ ...this.deck.page(this.i, this.keyNow), view }, this.deck.docOf(this.i), this.animsOf(this.i), this.w, this.h, this.dpr, this.fill) };
      fr.sharp.frames.playing = this.showsFrame;
      fr.sharp.frames.draw(ctx, this.done, t, fired);
    }
    this.drawOver(ctx, view, [], []);
    ctx.restore();
  }

  /** A canvas slide at keyframe `key`: its background, screen layer and drawing. */
  private drawKey(ctx: CanvasRenderingContext2D, key: number, t: number, fired: Map<string, { done: number; t: number }>): void {
    const k = this.deck.slides[this.i].canvas!.keys[key];
    const view = keyRect(k, this.deck.size);
    ctx.save();
    this.drawUnder(ctx, view);
    this.framesFor(this.i, key).draw(ctx, this.done, t, fired);
    this.drawOver(ctx, view, [[k, 1]], [[k.title, 1]]);
    ctx.restore();
  }

  /**
   * A canvas slide's view on its way from one keyframe to another: a glide over a sweep of the
   * drawing painted once for the whole move (sharper the less it has to take in), with the two
   * keyframes' own sharp frames over it near the ends, the background drawn for each moment and
   * the titles cross-fading; or one keyframe fading in over the other.
   */
  private drawMove(ctx: CanvasRenderingContext2D, c: Extract<CameraAt, { from: number }>, t: number, fired: Map<string, { done: number; t: number }>): void {
    const keys = this.deck.slides[this.i].canvas!.keys, size = this.deck.size;
    const A = keys[c.from], B = keys[c.to];
    if (c.move === 'fade' || c.move === 'cut') {
      this.drawKey(ctx, c.from, t, fired);
      const W = this.canvas.width, H = this.canvas.height;
      const sc = (this.scratch ??= document.createElement('canvas'));
      if (sc.width !== W) sc.width = W;
      if (sc.height !== H) sc.height = H;
      this.drawKey(sc.getContext('2d')!, c.to, t, fired);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = c.move === 'cut' ? 1 : ease(c.p);
      ctx.drawImage(sc, 0, 0);
      ctx.restore();
      return;
    }
    const fa = this.framesFor(this.i, c.from), fb = this.framesFor(this.i, c.to);
    // the sweep: a slide-shaped part of the canvas the view stays inside all the way
    let r = unionRect(keyRect(A, size), keyRect(B, size));
    for (let k = 1; k < 16; k++) r = unionRect(r, viewBetween(A, B, k / 16, c.move, size));
    const sweep = slideShaped(r, size);
    // painted as many times bigger than the screen as it is wider than the nearer keyframe, within reason
    const W = this.canvas.width, H = this.canvas.height;
    const zoomOut = (sweep.x2 - sweep.x1) / size.w / Math.min(A.zoom, B.zoom);
    const f = Math.max(1, Math.min(zoomOut, 3, Math.sqrt(36e6 / Math.max(1, W * H))));
    const fs = this.keep(`${c.from}>${c.to} ${c.move}`, () => new SlideFrames({ ...this.deck.page(this.i), view: sweep }, this.deck.docOf(this.i), this.animsOf(this.i), this.w * f, this.h * f, this.dpr, this.fill));
    const view = viewBetween(A, B, c.p, c.move, size);
    const at = this.placeOf(view);
    ctx.save();
    // a title the two keyframes share stays still; another cross-fades
    const e = ease(c.p);
    this.drawUnder(ctx, view);
    fs.drawAt(ctx, at, this.done, t, fired);
    // the keyframes' own sharp frames over the sweep near the ends of the move
    const ends: [SlideFrames, number][] = [[fa, 1 - c.p / 0.25], [fb, (c.p - 0.75) / 0.25]];
    for (const [fr, a] of ends) {
      if (a <= 0) continue;
      ctx.globalAlpha = Math.min(1, a);
      fr.drawAt(ctx, at, this.done, t, fired);
    }
    ctx.globalAlpha = 1;
    this.drawOver(ctx, view, [[A, 1 - e], [B, e]], A.title === B.title ? [[A.title, 1]] : [[A.title, 1 - e], [B.title, e]]);
    ctx.restore();
  }

  /** Draw the slide showing, `t` seconds into the step being played (t < 0: none is). */
  private drawNow(ctx: CanvasRenderingContext2D, t: number, fired: Map<string, { done: number; t: number }>): void {
    this.cutOut = false;
    if (!this.deck.slides[this.i]?.canvas) { this.current.draw(ctx, this.done, t, fired); return; }
    if (this.free) { this.drawFree(ctx, t, fired); return; }
    const m = this.moving;
    if (m?.kind === 'fly') {
      this.drawMove(ctx, { from: m.from, to: m.to, p: Math.min(1, (performance.now() - m.t0) / 1000 / m.dur), move: 'fly' }, t, fired);
      return;
    }
    if (this.away !== null) { this.drawKey(ctx, this.away, t, fired); return; }
    const c = this.camera(this.done, t);
    if ('from' in c) this.drawMove(ctx, c, t, fired);
    else this.drawKey(ctx, c.at, t, fired);
  }

  /** Where in the show's order the slide showing stands (a custom show may play a slide more than once), or -1 when it has no order or the slide is not in it. */
  get position(): number {
    return this.order ? (this.order[this.at] === this.i ? this.at : this.order.indexOf(this.i)) : -1;
  }

  /** The place in the show's order of slide i: the one the show is at when it is slide i, else its first. */
  private orderPlace(i: number): number {
    return this.order && i === this.i && this.order[this.at] === i ? this.at : this.order?.indexOf(i) ?? -1;
  }

  /** The place in the show's order after (1) or before (-1) slide i's, or -1 at either end. */
  private neighbour(i: number, d: 1 | -1): number {
    const order = this.order!;
    const k = this.orderPlace(i);
    if (k >= 0) return order[k + d] === undefined ? -1 : k + d;
    // a slide that is not in the order: the next one that is, in slide order
    const at = d > 0 ? order.findIndex((j) => j > i) : order.map((j, n) => ({ j, n })).reverse().find((x) => x.j < i)?.n ?? -1;
    return at;
  }

  /** The slide the show plays after slide i (in its order), or -1 at the end. */
  after(i: number): number {
    if (!this.order) return this.deck.shownAfter(i);
    return this.order[this.neighbour(i, 1)] ?? -1;
  }

  /** The slide the show played before slide i, or -1 at the start. */
  before(i: number): number {
    if (!this.order) return this.deck.shownBefore(i);
    const k = this.orderPlace(i);
    // (at the first place there is nothing before it)
    if (k === 0) return -1;
    return this.order[this.neighbour(i, -1)] ?? -1;
  }

  /** The first slide of the show. */
  get first(): number { return this.order ? this.order[0] ?? 0 : this.deck.firstShown(); }
  /** The last place in a custom show's order (End goes there), or undefined with no order. */
  get lastPos(): number | undefined { return this.order?.length ? this.order.length - 1 : undefined; }
  /** The last slide of the show. */
  get last(): number { return this.order ? this.order[this.order.length - 1] ?? 0 : Math.max(0, this.deck.shownBefore(this.deck.slides.length)); }

  /** Whether a click at a point (CSS pixels) would set off a trigger. */
  triggerAt(px: number, py: number): boolean {
    if (this.moving) return false;
    const p = this.toFrame(px, py);
    return !!this.current.triggerAt(p.x, p.y, this.fired, this.done, this.idleFired());
  }

  /** Play the next click of the trigger at a point (CSS pixels): false when there is none there. */
  fireTrigger(px: number, py: number): boolean {
    if (this.moving) return false;
    const p = this.toFrame(px, py);
    const key = this.current.triggerAt(p.x, p.y, this.fired, this.done, this.idleFired());
    if (!key) return false;
    this.moving = { kind: 'trigger', key, t0: performance.now() };
    this.loop();
    return true;
  }

  /** The animations played on the slide showing, one still playing counted: what coming back to it from a zoom gives zoom(). */
  get played(): Played {
    const fired = new Map([...this.fired].map(([k, f]) => [k, f.done])), m = this.moving;
    if (m?.kind === 'trigger') fired.set(m.key, (fired.get(m.key) ?? 0) + 1);
    return { done: this.reached, ...(fired.size ? { fired: [...fired] } : {}) };
  }

  /** The triggers' clicks played so far, for asking what is showing with nothing moving. */
  private idleFired(): Map<string, { done: number; t: number }> | undefined {
    return this.fired.size ? new Map([...this.fired].map(([k, f]) => [k, { done: f.done, t: -1 }])) : undefined;
  }

  /** How far each trigger's sequence has played at a time (for drawing). */
  private firedAt(now: number): Map<string, { done: number; t: number }> {
    const out = new Map<string, { done: number; t: number }>();
    for (const [k, f] of this.fired) out.set(k, { done: f.done, t: -1 });
    const m = this.moving;
    if (m?.kind === 'trigger') out.set(m.key, { done: this.fired.get(m.key)?.done ?? 0, t: (now - m.t0) / 1000 });
    return out;
  }

  /** The keyframe the frames of `current` are painted at. */
  private keyNow = 0;

  /** The slide showing, painted ready to play (at the keyframe the view is at, on a canvas slide). */
  private get current(): SlideFrames {
    // any keyframe's frames give the slide's steps: they are the same at every keyframe
    const any = this.framesBy.get(String(this.keyNow)) ?? this.framesFor(this.i, this.keyNow);
    const keys = this.deck.slides[this.i]?.canvas?.keys;
    const c = keys?.length ? cameraAt(any.steps, keys, this.done, -1) : { at: 0 };
    const k = this.away ?? ('at' in c ? c.at : c.from);
    if (k === this.keyNow) return any;
    this.keyNow = k;
    return this.framesFor(this.i, k);
  }

  /** Show slide `i`: with its transition (from what is on screen now), or straight away; at its start or with everything played. */
  show(i: number, how: { transition?: boolean; atEnd?: boolean; pos?: number; done?: number } = {}): void {
    this.halt(true);
    let from: HTMLCanvasElement | null = null;
    const t = this.deck.slides[i].transition;
    if (how.transition && t && t.kind !== 'none') {
      from = document.createElement('canvas');
      from.width = this.canvas.width;
      from.height = this.canvas.height;
      this.snapshot(from);
    }
    this.started = true;
    const was = this.framesBy.size && this.i !== i ? this.i : undefined;
    // a morph pairs things by where they are on two slides: not into or out of a canvas, where places are on the canvas
    const morph = t?.kind === 'morph' && was !== undefined && !this.deck.slides[was]?.canvas && !this.deck.slides[i].canvas;
    this.wasDone = this.done;
    this.wasFired = this.idleFired();
    // (the place in the order is worked out before the slide changes)
    const pos = how.pos ?? (this.order ? this.order.indexOf(i) : -1);
    this.i = i;
    if (pos >= 0) this.at = pos;
    this.framesBy.clear();
    this.keyNow = 0;
    this.away = null;
    this.fired = new Map();
    this.done = how.done !== undefined ? Math.max(0, Math.min(this.current.stepCount, how.done)) : how.atEnd ? this.current.stepCount : 0;
    this.timeUp = false;
    if (from && t) this.moving = { kind: 'transition', from, t: t.kind === 'morph' && !morph ? { ...t, kind: 'fade' } : t, t0: performance.now(), ...(morph ? { was, morph: null } : {}) };
    else this.arrived();
    this.paint();
    if (this.moving) this.loop();
    this.onChange();
  }

  /** The slide is fully in: start its automatic animations and its timer. */
  private arrived(): void {
    const st = this.current.steps[this.done];
    if (st?.auto && this.done === 0) this.moving = { kind: 'step', t0: performance.now() };
    this.startClock();
  }

  /** Start the slide's time (After) from now. */
  private startClock(): void {
    clearTimeout(this.timer);
    this.timeUp = false;
    const adv = this.useTimings ? this.deck.slides[this.i].transition?.advanceAfter : undefined;
    if (adv !== undefined) {
      const i = this.i;
      this.timer = window.setTimeout(() => { if (this.i === i) { this.timeUp = true; this.idle(); } }, adv * 1000);
    }
  }

  /** Nothing moving: go on by itself if the slide's time is up and its animations have played. */
  private idle(): void {
    if (this.moving) return;
    this.onIdle();
    if (!this.timeUp || this.held) return;
    if (this.done < this.current.stepCount) { this.playStep(); this.onAuto(this.i, this.done + 1); }
    else { this.next(); this.onAuto(this.i, this.done); }
  }

  private playStep(): void {
    this.moving = { kind: 'step', t0: performance.now() };
    this.loop();
  }

  /** Go to where the presenter's show has got to (slide `i`, `done` steps played), whatever this one was in the middle of. */
  follow(i: number, done: number, transition = false, pos?: number): void {
    // (a step being played counts as reached: an audience idle at the step before plays it, one still playing the step before is brought up to it)
    if (this.i === i && (pos === undefined || this.position === pos)) for (let k = 0; k < 8 && this.done + (this.moving?.kind === 'step' ? 1 : 0) < done; k++) this.next();
    else this.show(i, { transition, done, pos });
  }

  /**
   * Finish what is moving: a transition, then the animations it starts by itself. A window opened now is
   * shown the slide with them played (`reached`), so the next click does the same in both.
   */
  settle(): void {
    for (let k = 0; k < 4 && this.moving; k++) this.finish();
  }

  /** A click: finish what is moving, else play the next animations, else go on to the next slide that isn't hidden. */
  next(): void {
    if (this.moving) { this.finish(); return; }
    if (this.lookBack()) return;
    if (this.away !== null) { this.flyBack(); return; }
    if (this.done < this.current.stepCount) { this.playStep(); return; }
    if (this.beforeNextSlide()) return;
    // hidden slides (Hide Slide) are skipped, and slides not in the show's order
    const j = this.after(this.i);
    if (j >= 0) this.show(j, { transition: true, ...(this.order ? { pos: this.neighbour(this.i, 1) } : {}) });
    else {
      // (the slide's time is spent: past the last slide, letting go of a hold must not go on again
      // by itself, or the end of the show and the hold would call each other for ever)
      this.timeUp = false;
      this.onPastEnd();
    }
  }

  /** Back: undo the last animations, else the previous slide with everything played. */
  prev(): void {
    // (back from this slide, though its time may be up: not on to the next one first)
    if (this.moving) this.finish(false);
    if (this.lookBack()) return;
    if (this.away !== null) { this.flyBack(); return; }
    if (this.done > 0 && !(this.done === 1 && this.current.steps[0]?.auto)) {
      const st = this.current.steps[this.done - 1];
      this.done--;
      // (a time already up starts again: the click undone is there to be seen, and the show still goes on by itself)
      if (this.timeUp) this.startClock();
      // on a canvas slide the click's animations play backwards (the view glides back to where it
      // was), quicker when the click took long; a normal slide goes back at once, as in PowerPoint
      if (this.deck.slides[this.i]?.canvas && !this.noAnimation && st && st.length > 0) {
        this.moving = { kind: 'back', t0: performance.now(), len: st.length, dur: Math.min(st.length, BACK_MAX) };
        this.loop();
      } else this.paint();
      this.onChange();
      return;
    }
    const j = this.before(this.i);
    if (j >= 0) this.show(j, { atEnd: true, ...(this.order ? { pos: this.neighbour(this.i, -1) } : {}) });
  }

  /** What is moving ends at once; then, unless not `goOn`, the show goes on by itself if the slide's time is up. */
  private finish(goOn = true): void {
    const m = this.moving;
    this.moving = null;
    // (going back: the click is already undone, so it ends where it was going)
    if (m?.kind === 'back') { this.paint(); this.onChange(); return; }
    if (m?.kind === 'step') this.done = Math.min(this.current.stepCount, this.done + 1);
    else if (m?.kind === 'trigger') this.fired.set(m.key, { done: (this.fired.get(m.key)?.done ?? 0) + 1 });
    // the slide is in: its automatic animations still play
    else if (m?.kind === 'transition') this.arrived();
    if (this.moving) { this.loop(); return; }
    this.paint();
    this.onChange();
    if (goOn) this.idle();
  }

  private loop(): void {
    cancelAnimationFrame(this.raf);
    // one loop at a time: a paint that starts the next animation starts a new loop, and this one stops
    const gen = ++this.loops;
    const tick = () => {
      if (gen !== this.loops) return;
      this.paint();
      if (this.moving && gen === this.loops) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Where the slide is painted while a black or white screen covers the show (it goes on behind it). */
  private behind: HTMLCanvasElement | null = null;

  /** Lets the canvas painted behind the screen go (its memory too) once nothing moves under it. */
  private dropBehind(): void {
    if (!this.behind) return;
    this.behind.width = 0;
    this.behind.height = 0;
    this.behind = null;
  }

  paint(): void {
    const cover = this.coverWith;
    if (cover) {
      // the show goes on behind the screen: a transition or animation under way is played into a
      // canvas of its own, so it ends (and the loop stops) as it would, and then the screen is painted
      if (!this.moving) { this.dropBehind(); cover(); return; }
      const b = (this.behind ??= document.createElement('canvas'));
      if (b.width !== this.canvas.width || b.height !== this.canvas.height) { b.width = this.canvas.width; b.height = this.canvas.height; }
      const bctx = b.getContext('2d');
      if (bctx) this.paintOn(bctx);
      // (the move ended there: its canvas goes)
      if (!this.moving) this.dropBehind();
      cover();
      return;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    this.paintOn(ctx);
  }

  private paintOn(ctx: CanvasRenderingContext2D): void {
    const now = performance.now();
    const m = this.moving;
    if (m?.kind === 'transition') {
      this.videos(false);
      let built = false;
      if (!m.to) {
        m.to = document.createElement('canvas');
        m.to.width = this.canvas.width;
        m.to.height = this.canvas.height;
        this.drawNow(m.to.getContext('2d')!, -1, this.firedAt(now));
        built = true;
      }
      if (m.morph === null && m.was !== undefined) { m.morph = this.morphFrom(m.was); built = true; }
      // the clock starts once the pictures are made, so a slow first frame doesn't use up the transition
      if (built) m.t0 = performance.now();
      const p = Math.min(1, (performance.now() - m.t0) / 1000 / Math.max(0.01, m.t.dur));
      if (m.zoom) drawZoom(ctx, m.from!, m.to, m.zoom.rect, p, m.zoom.out, this.canvas.width, this.canvas.height);
      else if (m.morph) m.morph.draw(ctx, p);
      else drawTransition(ctx, m.from, m.to, m.t, p, this.canvas.width, this.canvas.height);
      if (p >= 1) {
        this.moving = null;
        this.arrived();
        this.videos(true);
        if (this.moving) this.loop();
        else this.idle();
      }
      return;
    }
    if (m?.kind === 'fly') {
      if ((now - m.t0) / 1000 >= m.dur) {
        this.moving = null;
        // (its videos seen again first: a see-through one's picture isn't drawn under it)
        this.veil(false);
        this.drawNow(ctx, -1, this.firedAt(now));
        this.videos(true);
        this.onChange();
        // (a slide whose time ran out during the move goes on now)
        this.idle();
        return;
      }
      this.veil(true);
      this.drawNow(ctx, -1, this.firedAt(now));
      return;
    }
    if (m?.kind === 'trigger') {
      const f = this.fired.get(m.key)?.done ?? 0;
      const st = this.current.triggers.get(m.key)?.steps[f];
      if (!st || (now - m.t0) / 1000 >= st.length) {
        this.moving = null;
        this.fired.set(m.key, { done: f + 1 });
        this.drawNow(ctx, -1, this.firedAt(now));
        this.videos(true);
        this.onChange();
        this.idle();
        return;
      }
      this.drawNow(ctx, -1, this.firedAt(now));
      this.followVideos(-1, this.firedAt(now));
      return;
    }
    if (m?.kind === 'back') {
      // the click undone, played from its end to its start (sped up to last at most BACK_MAX)
      const f = Math.min(1, (now - m.t0) / 1000 / Math.max(0.01, m.dur));
      if (f >= 1) {
        this.moving = null;
        // (its videos seen again first: a see-through one's picture isn't drawn under it)
        this.veil(false);
        this.drawNow(ctx, -1, this.firedAt(now));
        this.videos(true);
        this.onChange();
        // (a slide whose time ran out during the move goes on now)
        this.idle();
        return;
      }
      this.veil(true);
      // (the view's glide eases in and out the same both ways, so time simply runs backwards)
      this.drawNow(ctx, m.len * (1 - f), this.firedAt(now));
      return;
    }
    if (m?.kind === 'step') {
      const st = this.current.steps[this.done];
      const t = (now - m.t0) / 1000;
      if (!st || t >= st.length) {
        this.moving = null;
        this.done = Math.min(this.current.stepCount, this.done + 1);
        // (its videos seen again first: a see-through one's picture isn't drawn under it)
        this.veil(false);
        this.drawNow(ctx, -1, this.firedAt(now));
        this.videos(true);
        this.onChange();
        this.idle();
        return;
      }
      // (a click that moves a canvas slide's view: its videos hide from when it leaves the keyframe till the click has played)
      const c = this.free ? null : this.camera(this.done, t);
      this.veil(!!c && ('from' in c || c.at !== this.keyNow));
      this.drawNow(ctx, t, this.firedAt(now));
      this.followVideos(t, this.firedAt(now));
      return;
    }
    this.drawNow(ctx, -1, this.firedAt(now));
    this.videos(true);
  }
}
