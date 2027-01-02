// Canvas renderer in ChemDraw's ACS 1996 style.
//
// Two stacked canvases: the scene (the document) and an overlay (hover, selection, the
// bond or ring being drawn). Hovering and drawing only repaint the overlay, so they stay
// fast however big the document is. Label layouts and bond geometry are cached per atom
// and bond and only recomputed near what changed.

import { radicalDotSpots, RADICAL_DOT } from './radical-dots';
import { Doc, Atom, Bond, Arrow, PARTIAL, Caption, Shape, flipsFreely, PICTURE_SHADOWS, isWedge, pictureRadius, applyBase, captionBase, enhancedText, CHIRAL_FLAGS, flagTextSize, inBoxDy, type TextBase, type HighlightStyle } from '../model';
import { centredSpots, fullStyle, highlightPieces, highlightSizes, movePieces, tracePieces, type Piece } from './highlight';
import { highlightFx, layerPaints, needsFx, patternMarks, regionOf, rgba, unionOf, type FxLayer, type FxPaint, type FxStep, type HighlightFx, type Region, shapeShadow } from './highlight-fx';
import { circledRingsThroughBond, ellipseArc, ringCircle, ringsThroughBond, type RingCircle } from '../chem/aromatic';
import { chainArc, piLooksOf } from '../chem/hapto';
import { crossingGapsCached, type FrontLine } from '../chem/crossing';
import { turnAbout, dist, Vec, Rect, sub, add, mul, norm, perp, len, dot, passParam, boxInk, angleOf, arcCenter, fromAngle, turnedCorners, normAngle, DEG, keepSome } from '../geom';
import { atomMargin, bondEndHalf, bondEndPrefs, bondWidths, docMapLook, doubleBondGap, labelBold, wedgeWidth } from '../style';
import { depthFractions, depthShadePrefs, shadeLook, shadeStep } from './depth-shade';
import { joinWideEnds, lineMitres, endTip, meetBeside, LINE_MITRE_LIMIT, type WideEnd, type EndJoin, type LineEnd } from './bond-joins';
import { chainSide } from '../chem/double-bond-side';
import { asDrawn } from '../chem/hybrid';
import { CAP, CHARGE_ROOM, chargeInk, chargePrefs, labelBonds, labelSpec, layoutLabel, LabelLayout, labelLook } from '../chem/labels';
import type { StructureChecks } from '../chem/warnings';
import { isGenericLabel } from '../chem/labels';
import { carbonCharge } from './carbon-charge';
export { carbonCharge };
import { besidePath, pathPoints } from '../arrow-path';
import { bracketPath, drawnLines, isCurved, shaftOffset, waveRoom, shapeOrder, elbowRoute, isElbow, boxOf, boxShadow, paintedBox, shapeMid, shapeTurn, bezPoints, bezHeadBack, bezPathAt, bezSlice, sampleBez, polylineLength, polylineAt, turnsIn, type PathStep } from '../objects';
import { atomStereoText, bondStereoText, axialStyle, stereoText, StereoPlacer, PlacedLabel } from '../chem/stereo';
import { stereoLook } from '../chem/stereo-look';
import { arialWidth } from '../text-metrics';
import { inkCut, labelInk, ownInk, placeInk, roundInk, type Ink } from '../chem/label-ink';
import { attachBeadSize, attachDiamondSize, attachStarSize, attachWaveSize, hasAttachDiamond, hDotOver, isMapNumber, mapBox, traceHDot } from './atom-marks';
import { paintMapBox } from './map-box';
import { layoutText, FONT_STACK, withStack, cssFamily, PPT_SINGLE, type TextLayout } from '../text/layout';
import { drawLayout } from '../text/draw';
import { geoDef, moveSteps, shapeOutline, shapeTextArea, traceSteps, type GeoStep } from '../design/geo';
import { inkLine, inkSteps, plainInk } from '../design/ink';
import { cutCorners, fillInk, fillShade, flatInk, shadeStops, lineClear, patternClear, patternInk, ringShadowGroups, ringShadowSize, shadowLook, shadowPieces, insetPolygon, dotCentres, gradientBands, hatchLines, linearSpan, radialSpan, type GradientBox, isDotPattern, patternAngles, patternSpacing, radialBands, shadedPieces, shapePolygons, signedArea } from './fills';
import { placeholderRect, isEmptyText } from '../deck/deck';
import { promptCovered, promptInk, PROMPT_INK } from '../deck/prompt';
import { imageFor } from './images';
import { hasShapeFx, shapeFx, type ShapeFxPaints } from './shape-fx';
import { fxCanvas, fxSideFor, fxSrcToShare, hidesPart, picFillFx, shapeDef, traceShape, type FxPicture } from './picture-fx';
import type { LeftOutPicture } from './left-out';
import { layoutTable, drawTable, type TableLayout, type TablePart } from '../table';
import type { StereoLabel, TableData, TextRun } from '../model';
import { repeatLabelPlace } from '../chem/polymer';
import { isOrbitalPart } from '../chem/orbitals';
import { paintChartBox, chartPictureAs } from './chart-box-paint';
import { paintShapeMath, shapeMathPicture } from '../deck/equation';
import { wholeSize } from './crop';
import { stackItems, usesStacking } from '../editor/stacking';
import { figureHeld, atomDrawn } from '../editor/frames';
import { pushAll } from '../io/min-max';
import { staleStereoLabels } from '../io/stale-stereo';

/** A run of objects of one kind in the drawing order (see editor/stacking.ts). */
type StackRun = { kind: 'shape'; shapes: Shape[] } | { kind: 'arrow'; arrows: Arrow[] } | { kind: 'caption'; captions: Caption[] } | { kind: 'structure'; atoms: Set<number> };

export { FONT_STACK };

/** Colour of the stereo labels previewed with "Show R/S" (not part of the drawing). */
const PREVIEW_COLOR = '#b4232a';


/** Something drawn under the drawing in document coordinates, such as a slide and its master. */
export interface PageDecor {
  draw(ctx: CanvasRenderingContext2D): void;
  /** The filled shapes it draws, back to front, for text that has to stand out from them. */
  fills?(): readonly Shape[];
  /** The colors its background runs between, when that is a gradient. */
  ground?(): readonly string[] | undefined;
}

/** Words shown in an empty placeholder on screen. */
const PROMPTS = { title: 'Click to add title', subtitle: 'Click to add subtitle', body: 'Click to add text' };
/** What a Smart Scheme's dashed species box says on screen. */
const HOLDER_HINT: { runs: TextRun[] } = { runs: [{ text: 'Draw the structure here, or select the box and paste', color: '#8a909b' }] };

/** Something that can record a picture instead of drawing it (the vector recorder). */
interface PictureSink { picture(s: Shape, radius?: number): void; missed?: number; missedAt?: LeftOutPicture[]; items: unknown[]; cutRound(from: number): boolean }

export interface View {
  /** Screen pixels per point. */
  scale: number;
  /** Screen position (CSS px) of document point (0,0). */
  ox: number;
  oy: number;
}

/** The gap a bond keeps from the label at one of its ends: the atom's own setting, else the bond's own, else the drawing's. */
const labelMargin = (info: AtomCache, a: Atom, b: Bond | undefined): number => (a.marginWidth === undefined && b?.marginWidth !== undefined ? b.marginWidth : info.margin);

interface AtomCache {
  layout: LabelLayout | null;
  /** Knock-out boxes in document coordinates, already grown by the margin. */
  boxes: Rect[];
  /** The letters on the atom, in document coordinates: where bonds stop, `margin` short of them. */
  ink: Ink[];
  /** All the label's letters (without the charge), for a bond that starts from a letter further along. */
  allInk: Ink[];
  margin: number;
  /** The charge shown by the label: which of `boxes` it is (−1 for one typed in the label's text, which isn't picked up on its own), where a bond touches it, and where a bond touching it stops; and for a wide end the sign itself, with the room it keeps to each side and past its end. */
  charge?: { index: number; hit: Rect[]; cut: Rect[]; ink: Ink[]; near: number; gap: number };
  /** The font list the label is set in: the drawing's, or the atom's own. */
  stack: string;
}

/** Where a bond stops at a charge (AtomCache.charge; the animation has only the boxes). */
type ChargeRoom = Pick<NonNullable<AtomCache['charge']>, 'hit' | 'cut'> & Partial<NonNullable<AtomCache['charge']>>;

/** How far along p→q a bond from p starts so as to clear p's charge: 0 unless it would touch the sign. `extra` is how much further to each side it reaches there than a plain line (a wedge's wide end). */
export function chargeCut(p: Vec, q: Vec, c: ChargeRoom | undefined, extra = 0): number {
  if (!c) return 0;
  const plain = c.hit.every((r) => passParam(p, q, r) <= 0) ? 0 : Math.max(...c.cut.map((r) => passParam(p, q, r)));
  // (a wide end is square across the bond: measured along it, not by a box grown to each side, which would cut a wedge at 30° to a stub)
  return extra > 0 && c.ink ? Math.max(plain, inkCut(p, q, c.ink, c.gap ?? 0, (c.near ?? 0) + extra)) : plain;
}

interface BondCache {
  /** Side for the second line of a double bond: +1 / −1 along the left normal, 0 = centred. */
  side: number;
  /** Interior angles at each end on the double-bond side (for trimming the inner line). */
  trim1: number;
  trim2: number;
  /** An aromatic bond drawn with a circle: the circles of the rings it is in. */
  circles?: RingCircle[];
  /**
   * A bond of a π-system bonded to a metal as one (η³ and up), drawn delocalized: one line, and
   * its stretch of the ring's circle or the allyl's arc.
   */
  pi?: { circle?: RingCircle; arc?: { from: Vec; ctrl: Vec; to: Vec } }[];
}

let mctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();

export type TextMeasure = (text: string, size: number, font: string, style: string) => number;

/** Width with the fonts on this computer (measured once at 100 px for precision). */
const screenMeasure: TextMeasure = (text, size, font, style) => {
  const key = style + '|' + font + '|' + text;
  let w = widthCache.get(key);
  if (w === undefined) {
    mctx ??= (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d') : document.createElement('canvas').getContext('2d'))!;
    // (quoted: a name such as Source Sans 3 is no CSS without it, and the font set before would be measured)
    mctx.font = `${style} 100px ${cssFamily(font)}`;
    w = mctx.measureText(text).width / 100;
    // (kept to a size: typing measures every slice of a line, and these build up over a session)
    if (widthCache.size > 50000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w * size;
};
let measureImpl = screenMeasure;

/** Forget measured text widths (a font has just loaded, so text measured with a stand-in is wrong). */
export function forgetTextWidths(): void {
  widthCache.clear();
  textGeneration++;
}
/** Goes up each time measured widths are forgotten, so laid-out text is laid out again. */
let textGeneration = 0;

/** Width in points of `text` at `size` points. */
export function measureText(text: string, size: number, font = FONT_STACK, style = ''): number {
  return measureImpl(text, size, font, style);
}

/** The first family named in a CSS font list, unquoted and in lower case. */
function firstFamily(font: string): string {
  return (font.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();
}

/**
 * Widths for pictures (PNG, TIFF, SVG, EMF, EPS, PDF, the clipboard): text in Arial or the
 * default font uses Arial's published widths, so the layout is the same on every computer.
 * Text in another font (Times New Roman, Courier...) is drawn in that font, so it is measured
 * in that font: Arial's wider letters would leave gaps between its bold, plain and
 * superscript runs (issue #648).
 */
export const pictureMeasure: TextMeasure = (text, size, font, style) => {
  const f = firstFamily(font);
  if (!f || /^(arial|helvetica|liberation sans|arimo|sans-serif)\b/.test(f)) return arialWidth(text, size, /bold/.test(style));
  try {
    return screenMeasure(text, size, font, style);
  } catch {
    return arialWidth(text, size, /bold/.test(style));
  }
};

/** One letter's width for a recorded picture (VectorContext), measured as `pictureMeasure` does. */
export const pictureCharWidth = (ch: string, size: number, family: string, bold: boolean, italic: boolean): number =>
  pictureMeasure(ch, size, family, `${italic ? 'italic ' : ''}${bold ? 'bold' : ''}`.trim());

/** Run `fn` with another way of measuring text (pictures use `pictureMeasure`). */
export function withMeasure<T>(m: TextMeasure, fn: () => T): T {
  const old = measureImpl;
  measureImpl = m;
  try { return fn(); } finally { measureImpl = old; }
}

/** A patterned shape's dots or hatching, kept with the shape (a changed shape is a new object). */
/** Blurred shadows worked out as areas, by the shape (or fused rings) casting them (see paintShadow). */
const shadowAreas = new WeakMap<object, { sig: string; paints: FxPaint[] }>();
const patternPaths = new WeakMap<Shape, { kind: unknown; sig: string; path: Path2D }>();
/** Design shapes' effects, worked out once for each shape as it is. */
const geoFx = new WeakMap<Shape, { width: number; fx: ShapeFxPaints }>();

/** A canvas's own gradient for a fill that shades from one colour to another, over the shape's box (`ink`: each colour as it is to be painted). */
function shadeGradient(ctx: CanvasRenderingContext2D, shade: NonNullable<ReturnType<typeof fillShade>>, ink: (c: string) => string, box: GradientBox): CanvasGradient {
  const { shaded, radial, angle, light } = shade;
  let g: CanvasGradient;
  if (radial) { const r = radialSpan(box, shaded, light); g = ctx.createRadialGradient(r.fx, r.fy, 0, r.cx, r.cy, r.r); }
  else { const l = linearSpan(box, angle); g = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1); }
  for (const s of shadeStops(shade)) g.addColorStop(s.at, ink(s.color));
  return g;
}

/** The width a design shape's outline is drawn at (0: none). */
const geoLineWidth = (s: Shape, lw: number): number => s.lineWidth ?? (s.bold ? lw * 2.5 : lw);

/** Tell a recording (vector.ts) whether what follows are the pieces of one gradient or soft edge. */
function markBands(ctx: CanvasRenderingContext2D, on: boolean, /** The gradient's two colors. */ shades: string | null = null): void {
  if ('band' in ctx) Object.assign(ctx, { band: on, shades });
}

/** Tell a recording (vector.ts) whether what follows is an orbital's own fill, and get how it was. */
function markEdge(ctx: CanvasRenderingContext2D, on: boolean): boolean {
  if (!('edge' in ctx)) return false;
  const c = ctx as { edge: boolean }, was = c.edge;
  c.edge = on;
  return was;
}

/** Tell a recording (vector.ts) whether what follows is ink, not a background, and get how it was; a real canvas has no use for it. */
function markInk(ctx: CanvasRenderingContext2D, on: boolean): boolean {
  if (!('ink' in ctx)) return false;
  const c = ctx as { ink: boolean }, was = c.ink;
  c.ink = on;
  return was;
}

/** The most table cells whose layouts are kept (about 1 KB each). */
const KEPT_CELLS = 100_000;

export class Renderer {
  view: View = { scale: 2, ox: 40, oy: 40 };
  dpr = 1;
  width = 0;
  height = 0;
  showWarnings = true;
  /** How a warning is marked on the drawing (Settings ▸ Preferences). */
  warnLook: WarnLook = 'box';
  /** The drawing's chemistry warnings, drawn as red boxes when `showWarnings` is on. */
  checks: StructureChecks | null = null;
  /**
   * On screen only: text boxes read as chemistry get a faint dotted underline ('chem'), and those
   * with a problem (BF4 without its charge) a red box when warnings are shown ('warn').
   */
  chemMarks: ((c: Caption) => 'chem' | 'warn' | null) | null = null;
  /** Makes the paths bonds are collected in (pictures record them instead of drawing). */
  makePath: () => Path2D = () => new Path2D();
  /** Last scene paint time in ms (for the speed readout). */
  lastSceneMs = 0;
  /** Drawing on screen for editing: empty placeholders show their prompts. */
  screen = false;
  /** The drawing window: a Smart Scheme's dashed species boxes say how to fill them (never in pictures or print). */
  holderHints = false;
  /** Drawn under everything (a slide and its master). */
  page: PageDecor | null = null;
  /** Placeholder text formatting of the document being drawn. */
  private textStyles: Doc['textStyles'] = null;

  private sctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  /** Show every R/S and E/Z label the chemistry engine found, in red (a preview; not printed). */
  previewStereo = false;
  private placer: StereoPlacer | null = null;
  private placerDoc: Doc | null = null;
  private placerKey = '';
  private atomCache = new Map<number, AtomCache>();
  private capBoxes = new WeakMap<Caption, Rect>();
  private capTurned = new WeakMap<Caption, Rect>();
  private capLayouts = new WeakMap<Caption, TextLayout>();
  private textGen = 0;
  /** Text size for caption runs that don't give one (the document's caption size). */
  private captionSize = 10;
  /** The drawing's caption font as a base for its captions, and the CSS font for atom labels. */
  private capBase: TextBase | undefined;
  private labelFont = 'Arial';
  private labelStack = FONT_STACK;
  /** A caption being typed into: the text box shows it, so the page doesn't. */
  hiddenCaption: number | null = null;
  /** An atom whose label is being typed (the typing box shows it instead). */
  hiddenLabel: number | null = null;
  /** Structures not painted because something is shown in their place (Editor.showInPlace). */
  hiddenParts: { atoms: ReadonlySet<number>; shapes: ReadonlySet<number> } | null = null;
  /**
   * Lines of multiple bonds coloured on their own (Animate Reaction's Whole Scheme): for each bond,
   * how many of its extra lines (its π bonds, counted from the outermost) and their colour. The
   * bond's first line (its σ bond) keeps the bond's own colour.
   */
  piColors: Map<number, { n: number; color: string }> | null = null;
  /** A table being typed into: drawn as this draft (so rows grow as the text does), without the part the text editor shows. */
  tableEdit: { id: number; table: TableData; part: TablePart } | null = null;
  /** Each table's layout, the one asked for last at the end: undo holds every version of a table, so a layout is let go once it is old (KEPT_CELLS). */
  private tableLayouts = new Map<TableData, TableLayout>();
  private tiles = new Map<string, Tile>();
  private stale: { tiles: Map<string, Tile>; scale: number } | null = null;
  /** When the scale last changed (a zoom step). */
  private scaledAt = 0;
  private tileScale = 0;
  private tileDpr = 0;
  private tileBg = '';
  private freeCanvases: (OffscreenCanvas | HTMLCanvasElement)[] = [];
  private shapeList: Shape[] | null = null;
  private shapeVersion = '';
  private shapeDoc: Doc | null = null;
  /** True when some tiles still need painting (the caller should ask for another frame). */
  incomplete = false;
  private bondCache = new Map<number, BondCache>();

  constructor(public scene: HTMLCanvasElement, public overlay: HTMLCanvasElement) {
    this.sctx = scene.getContext('2d', { alpha: false })!;
    this.octx = overlay.getContext('2d')!;
  }

  /** Size the canvases (false when they already had this size: resizing would only blank them). */
  resize(w: number, h: number, dpr: number): boolean {
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (w === this.width && h === this.height && dpr === this.dpr && this.scene.width === pw && this.scene.height === ph) return false;
    this.width = w; this.height = h; this.dpr = dpr;
    for (const c of [this.scene, this.overlay]) {
      c.width = pw;
      c.height = ph;
      c.style.width = w + 'px';
      c.style.height = h + 'px';
    }
    return true;
  }

  toDoc(sx: number, sy: number): Vec {
    return { x: (sx - this.view.ox) / this.view.scale, y: (sy - this.view.oy) / this.view.scale };
  }

  toScreen(p: Vec): Vec {
    return { x: p.x * this.view.scale + this.view.ox, y: p.y * this.view.scale + this.view.oy };
  }

  visibleRect(pad = 20): Rect {
    const a = this.toDoc(0, 0), b = this.toDoc(this.width, this.height);
    return { x1: a.x - pad, y1: a.y - pad, x2: b.x + pad, y2: b.y + pad };
  }

  // ------------------------------------------------------------------ caches

  /**
   * Drop cached layout and painted tiles near anything that changed since the last paint. Also
   * called before measuring between paints (an undo and a new layout in one go), so label sizes
   * are never those of where atoms used to be.
   */
  invalidate(doc: Doc): void {
    const warned = this.checks?.update();
    if (warned?.length && this.showWarnings && !doc.allDirty) {
      // warnings that came or went (including on atoms the edit itself didn't touch)
      for (const id of warned) {
        const a = doc.atoms.get(id);
        if (!a) continue;
        doc.dirtyRects.push({ x1: a.x, y1: a.y, x2: a.x, y2: a.y });
        for (const n of doc.neighbors(id)) doc.dirtyRects.push({ x1: Math.min(a.x, n.x), y1: Math.min(a.y, n.y), x2: Math.max(a.x, n.x), y2: Math.max(a.y, n.y) });
      }
    }
    // (a bracket's mark comes and goes with the one facing it, which may be far away)
    if (this.showWarnings && !doc.allDirty) for (const id of this.checks?.bracketsChanged ?? []) { const s = doc.shapes.get(id); if (s) doc.dirtyRects.push(paintedBox(s, doc.style.lineWidth)); }
    if (doc.allDirty || doc.dirtyRects.length > 20000) {
      this.atomCache.clear();
      this.bondCache.clear();
      this.dropAllTiles();
      doc.allDirty = false;
      doc.dirtyAtoms.clear();
      doc.dirtyBonds.clear();
      doc.dirtyRects.length = 0;
      doc.dirtyCaptions.length = 0;
      return;
    }
    const rects: Rect[] = doc.dirtyRects.splice(0);
    for (const c of doc.dirtyCaptions.splice(0)) rects.push(this.captionBox(c));
    if (doc.dirtyAtoms.size || doc.dirtyBonds.size) {
      // Labels depend on neighbours; double-bond sides depend on rings up to 8 atoms,
      // so clear everything within 4 bonds of a change.
      let frontier = [...doc.dirtyAtoms];
      const seen = new Set(frontier);
      for (let d = 0; d < 4 && frontier.length; d++) {
        const next: number[] = [];
        for (const id of frontier) {
          // a multicentre point changed (bonded to a metal, or switched to Kekulé form): its ring's bonds are drawn again
          for (const m of doc.atoms.get(id)?.multi ?? []) if (!seen.has(m)) { seen.add(m); next.push(m); }
          for (const bid of doc.adj.get(id) ?? []) {
            this.bondCache.delete(bid);
            const b = doc.bonds.get(bid);
            if (!b) continue;
            const o = b.a1 === id ? b.a2 : b.a1;
            if (!seen.has(o)) { seen.add(o); next.push(o); }
          }
        }
        frontier = next;
      }
      // An inferred NH depends on the whole aromatic system. Follow 1½ bonds even after
      // a break makes them acyclic, so the label and its painted tiles are refreshed.
      for (const id of seen) {
        for (const bid of doc.adj.get(id) ?? []) {
          const b = doc.bonds.get(bid)!;
          this.bondCache.delete(bid);
          if (b.order === 1.5 || b.hybrid) seen.add(b.a1 === id ? b.a2 : b.a1);
        }
        this.atomCache.delete(id);
        const a = doc.atoms.get(id);
        if (a) rects.push({ x1: a.x, y1: a.y, x2: a.x, y2: a.y });
      }
      for (const id of doc.dirtyBonds) this.bondCache.delete(id);
      // a highlight with effects (a gradient, a glow, soft edges) is painted whole: a change to part
      // of it changes how all of it looks, so every tile it covers is painted again, not only those near the change
      for (const id of doc.dirtyBonds) { const b = doc.bonds.get(id); if (b) { seen.add(b.a1); seen.add(b.a2); } }
      this.wholeFxRects(doc, seen, rects);
      doc.dirtyAtoms.clear();
      doc.dirtyBonds.clear();
    }
    // (an empty placeholder's words go, or change color, with what is put on them: painted again whole)
    if (rects.length && this.screen) {
      for (const c of doc.captions.values()) {
        if (!c.ph || !isEmptyText(c)) continue;
        const b = this.captionBox(c), was = this.prompts.get(c);
        if (was !== undefined && rects.some((r) => r.x1 <= b.x2 && r.x2 >= b.x1 && r.y1 <= b.y2 && r.y2 >= b.y1) && this.promptNow(doc, c).ink !== was) rects.push(b);
      }
    }
    if (rects.length) this.dropTiles(doc, rects);
  }

  /**
   * The boxes of the highlights with effects that reach any of these atoms (see invalidate), added to `rects`:
   * as they are now and as they were last painted, so a highlight that lost the atom (switched off on
   * it, or moved to another color) still has the rest of its old area painted again. The old and new
   * box of one highlight go in as one. A change that reaches no such highlight looks at no highlight.
   */
  private wholeFxRects(doc: Doc, touched: ReadonlySet<number>, rects: Rect[]): void {
    const fx = (hl: HighlightStyle | undefined) => needsFx(fullStyle(hl));
    const was = this.paintedFx.get(doc);
    let hitOld = false;
    if (was?.ids.size) for (const id of touched) if (was.ids.has(id)) { hitOld = true; break; }
    let any = false;
    for (const id of touched) {
      const a = doc.atoms.get(id);
      if (a?.highlight && fx(a.hl)) { any = true; break; }
      for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid); if (b?.highlight && fx(b.hl)) { any = true; break; } }
      if (any) break;
    }
    if (!any && !hitOld) return;
    const boxes = new Map<string, Rect>();
    if (hitOld && was) {
      const gone = this.fxBoxes(was.groups, touched, boxes);
      // (their tiles are painted again, which puts them back as they are then)
      for (const k of gone) was.groups.delete(k);
      was.ids = new Set([...was.groups.values()].flatMap((g) => groupIds(g.group)));
    }
    if (any) this.fxBoxes(new Map([...this.wholeHighlights(doc)].map(([k, g]) => [k, { key: k, group: g }])), touched, boxes);
    pushAll(rects, boxes.values());
  }

  /**
   * The boxes of these highlights with effects that reach any of `touched`, merged into `boxes` by the
   * highlight's own key (its color, look and size); returns the keys in `groups` of those reached.
   */
  private fxBoxes(groups: ReadonlyMap<string, { key: string; group: HighlightGroup }>, touched: ReadonlySet<number>, boxes: Map<string, Rect>): string[] {
    const hit: string[] = [];
    for (const [k, { key, group: g }] of groups) {
      if (!needsFx(g.style)) continue;
      if (!g.atoms.some((a) => touched.has(a.id)) && !g.lit.some((b) => touched.has(b.a1) || touched.has(b.a2))) continue;
      hit.push(k);
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      const take = (p: Vec) => { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); };
      for (const a of g.atoms) take(a);
      for (const [p, q] of g.bonds) { take(p); take(q); }
      if (x1 > x2) continue;
      const o = boxes.get(key);
      boxes.set(key, o ? { x1: Math.min(o.x1, x1), y1: Math.min(o.y1, y1), x2: Math.max(o.x2, x2), y2: Math.max(o.y2, y2) } : { x1, y1, x2, y2 });
    }
    return hit;
  }

  /**
   * The highlights with effects as they were last painted, by layer and key, with the ids of the atoms
   * they cover (and the ends of their bonds), so that a change to one of those atoms finds them (see
   * wholeFxRects) and a change to any other atom looks at none.
   */
  private paintedFx = new WeakMap<Doc, { groups: Map<string, { key: string; group: HighlightGroup }>; ids: Set<number> }>();
  /** A number for each layer whose highlights were painted on their own (see paintedFx). */
  private layerTags = new WeakMap<ReadonlySet<number>, number>();

  /** Note a highlight with effects as painted (see paintedFx). */
  private notePainted(doc: Doc, key: string, g: HighlightGroup, layer?: ReadonlySet<number>): void {
    let rec = this.paintedFx.get(doc);
    if (!rec) this.paintedFx.set(doc, (rec = { groups: new Map(), ids: new Set() }));
    let tag = 0;
    if (layer) { tag = this.layerTags.get(layer) ?? 0; if (!tag) this.layerTags.set(layer, (tag = ++this.layerCount)); }
    const k = tag + '|' + key;
    if (rec.groups.get(k)?.group === g) return;
    // (a drawing put in order makes new layers at each edit, so the same highlight comes back under a
    // new tag: a record it covers, same look on only atoms it has too, goes, or the records grow with
    // every edit. One with an atom it lacks stays, as tiles painted from it may still show that atom;
    // an edit that takes the atom out of it reaches it and drops it: see wholeFxRects)
    const ids = new Set(groupIds(g));
    let dropped = false;
    for (const [ok, o] of rec.groups) {
      if (ok !== k && o.key === key && groupIds(o.group).every((id) => ids.has(id))) { rec.groups.delete(ok); dropped = true; }
    }
    rec.groups.set(k, { key, group: g });
    if (dropped) rec.ids = new Set([...rec.groups.values()].flatMap((o) => groupIds(o.group)));
    else for (const id of ids) rec.ids.add(id);
  }
  private layerCount = 0;

  /** The font list atom labels are set in (after useStyle). */
  labelFontStack(): string {
    return this.labelStack;
  }

  /** The font list an atom's label is set in: its own font, else the drawing's. */
  stackOf(a: Atom): string {
    if (!a.font?.trim()) return this.labelStack;
    let s = this.stacks.get(a.font);
    if (s === undefined) this.stacks.set(a.font, (s = /^arial$/i.test(a.font.trim()) ? FONT_STACK : withStack(a.font)));
    return s;
  }
  private stacks = new Map<string, string>();

  /** Width of label text at a size, measured as labels are. */
  measure(text: string, size: number): number {
    return measureText(text, size, this.labelStack);
  }

  atomInfo(doc: Doc, a: Atom): AtomCache {
    let c = this.atomCache.get(a.id);
    if (c) return c;
    c = this.atomLayout(doc, a);
    this.atomCache.set(a.id, c);
    return c;
  }

  /** An atom's label laid out as atomInfo lays it out, not kept (for an atom changed on the way, such as a charge shown on its label). */
  atomLayout(doc: Doc, a: Atom): AtomCache {
    const deg = doc.degree(a.id);
    const bos = doc.valenceSum(a.id);
    const spec = a.attach || a.multi || (a.bare && !a.label && doc.degree(a.id) === 0) ? null : labelSpec(a.z, a.label, a.charge, a.isotope, bos, deg, !a.hideCharge, !!a.showCarbon);
    let layout: LabelLayout | null = null;
    const boxes: Rect[] = [];
    const ink: Ink[] = [], allInk: Ink[] = [];
    const margin = atomMargin(doc.style, a);
    const k = a.s ?? 1;
    const size = doc.style.labelSize * k;
    const stack = this.stackOf(a);
    if (spec) {
      Object.assign(spec, labelLook(a));
      const weight = labelBold(doc.style, a) ? 'bold' : '';
      // (a piece bold or italic by hand is measured so: a bold Boc doesn't run into the HN after it)
      layout = layoutLabel(spec, labelBonds(doc, a), size, (t, s, l) => measureText(t, s, stack, [l?.italic && 'italic', (weight || l?.bold) && 'bold'].filter(Boolean).join(' ')), a.just);
      if (weight) layout.bold = true;
      const m = margin;
      const sign = layout.charge ?? layout.typedCharge;
      const inks = labelInk(layout);
      inks.forEach((r, i) => { if (r && i !== sign) allInk.push(placeInk(r, a)); });
      for (const r of ownInk(layout, m, inks)) ink.push(placeInk(r, a));
      for (const b of layout.boxes) boxes.push({ x1: a.x + b.x1 - m, y1: a.y + b.y1 - m, x2: a.x + b.x2 + m, y2: a.y + b.y2 + m });
    }
    // a star point of attachment: the bond stops short of its asterisk, as at a label
    if (a.attach === 'Star') {
      const h = attachStarSize(size) + margin;
      const star = placeInk(roundInk(attachStarSize(size)), a);
      ink.push(star);
      allInk.push(star);
      boxes.push({ x1: a.x - h, y1: a.y - h, x2: a.x + h, y2: a.y + h });
    }
    const c: AtomCache = { layout, boxes, ink, allInk, margin, stack };
    const shown = layout?.charge ?? layout?.typedCharge;
    if (layout && shown !== undefined) {
      // a bond is cut short at the charge only where it would touch the sign itself
      const r = layout.runs[shown];
      const ink = chargeInk(r.text, a.x + r.dx, a.y + r.dy, r.size, (t, s) => measureText(t, s, stack, layout!.bold ? 'bold' : ''));
      const grow = (m: number): Rect[] => ink.map((b) => ({ x1: b.x1 - m, y1: b.y1 - m, x2: b.x2 + m, y2: b.y2 + m }));
      // (the signs are small, so three quarters of the label margin keeps the same look of space)
      const near = doc.style.lineWidth * k / 2 + CHARGE_ROOM * size;
      const gap = Math.max(near, atomMargin(doc.style, a) * 0.75);
      c.charge = { index: layout.charge ?? -1, hit: grow(near), cut: grow(gap), ink: ink.map(boxInk), near, gap };
    }
    return c;
  }

  /** Which side a double bond's second line is drawn on: +1 to the right of a1→a2 on screen, −1 the left, 0 centred. */
  doubleSide(doc: Doc, b: Bond): number {
    return this.bondInfo(doc, b).side;
  }

  /** The lines a bond draws, for the gap it leaves in a bond behind it. */
  private frontLines(doc: Doc, o: Bond): FrontLine[] {
    // (a ligand's lines to each of its atoms are drawn in place of the one to its middle: bondOrSpokes)
    if (o.spokes && (doc.atoms.get(o.a1)!.multi || doc.atoms.get(o.a2)!.multi)) return [];
    o = asDrawn(o);
    const ds = doc.style, w = bondWidths(ds, o);
    const p = doc.atoms.get(o.a1)!, q = doc.atoms.get(o.a2)!;
    const extra = o.display === 'bold' || o.display === 'hash' ? (w.boldWidth - w.lineWidth) / 2 : 0;
    if (o.order === 2 || (o.order === 1.5 && !o.circle)) {
      const info = this.bondInfo(doc, o);
      if (!info.pi) {
        const n = perp(norm(sub(q, p))), gap = doubleBondGap({ ...ds, bondLength: w.bondLength, bondSpacing: w.bondSpacing }) + extra;
        const shifted = (by: number): FrontLine => ({ a: add(p, mul(n, by)), b: add(q, mul(n, by)), extra });
        return info.side ? [shifted(0), shifted(info.side * gap)] : [shifted(gap / 2), shifted(-gap / 2)];
      }
    }
    return [{ a: p, b: q, extra }];
  }

  /** The smallest ring through a bond on each side of it (right, left of a1→a2 on screen); null when it is in none. */
  private ringsBeside(doc: Doc, b: Bond, p: Atom, nrm: Vec): [RingBeside | null, RingBeside | null] | null {
    let right: RingBeside | null = null, left: RingBeside | null = null;
    for (const ring of ringsThroughBond(doc, b.id)) {
      let cx = 0, cy = 0, doubles = 0;
      ring.forEach((id, i) => {
        const a = doc.atoms.get(id)!, next = ring[(i + 1) % ring.length];
        cx += a.x;
        cy += a.y;
        const edge = (doc.adj.get(id) ?? []).map((e) => asDrawn(doc.bonds.get(e)!)).find((e) => e.a1 === next || e.a2 === next);
        if (edge && (edge.order === 2 || edge.order === 1.5)) doubles++;
      });
      const it = { size: ring.length, doubles };
      const better = (was: RingBeside | null) => !was || it.size < was.size || (it.size === was.size && it.doubles > was.doubles);
      if (dot(sub({ x: cx / ring.length, y: cy / ring.length }, p), nrm) >= 0) { if (better(right)) right = it; } else if (better(left)) left = it;
    }
    return right || left ? [right, left] : null;
  }

  private bondInfo(doc: Doc, b: Bond): BondCache {
    let c = this.bondCache.get(b.id);
    if (c) return c;
    c = { side: 0, trim1: 0, trim2: 0 };
    b = asDrawn(b);
    // a ring or allyl bonded to a metal as one, drawn delocalized (the bonds stay as they are)
    if ((b.order === 1 || b.order === 2 || (b.order === 1.5 && !b.circle)) && (b.display ?? 'solid') === 'solid') {
      const looks = piLooksOf(doc, b);
      if (looks.length) {
        const gap = doubleBondGap({ ...doc.style, ...bondWidths(doc.style, b) });
        c.pi = looks.flatMap((lk) => {
          if (lk.kind === 'ring') return [{ circle: ringCircle(doc, lk.ring) }];
          const pieces = chainArc(lk.chain.map((id) => doc.atoms.get(id)!), gap);
          if (!pieces) return [{}];
          // this bond's stretch of the curve
          const k = lk.chain.findIndex((id, i) => i + 1 < lk.chain.length && ((id === b.a1 && lk.chain[i + 1] === b.a2) || (id === b.a2 && lk.chain[i + 1] === b.a1)));
          return k < 0 ? [{}] : pieces[k].map((arc) => ({ arc }));
        });
        this.bondCache.set(b.id, c);
        return c;
      }
    }
    if (b.order === 1.5 && b.circle) {
      c.circles = circledRingsThroughBond(doc, b.id).map((r) => ringCircle(doc, r));
    } else if (b.order === 2 || b.order === 1.5) {
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      const dir = norm(sub(q, p));
      const nrm = perp(dir);
      let side = 0;
      // perp() points to the right of a1→a2 on screen (y runs down)
      if (b.dpos === 'right') side = 1;
      else if (b.dpos === 'left') side = -1;
      else if (b.dpos === 'center') side = 0;
      else {
        const rings = this.ringsBeside(doc, b, p, nrm);
        if (rings) {
          // as ChemDraw 25 chooses, measured from its drawings: inside the ring, and between two
          // rings the one with more double bonds, then the smaller, then the left
          const [right, left] = rings;
          if (!right || !left) side = right ? 1 : -1;
          else side = right.doubles !== left.doubles ? (right.doubles > left.doubles ? 1 : -1) : right.size !== left.size ? (right.size < left.size ? 1 : -1) : -1;
        } else {
          side = chainSide(doc, p, q);
        }
      }
      c.side = side;
      if (side !== 0) {
        c.trim1 = this.dashJoin(doc, b, p, q, side) ?? this.trimAt(doc, p, q, side);
        c.trim2 = this.dashJoin(doc, b, q, p, -side) ?? this.trimAt(doc, q, p, -side);
      }
    }
    this.bondCache.set(b.id, c);
    return c;
  }

  /**
   * How far to pull back a partial double bond's dashed line (or, where it is negative, carry it on) at bare
   * atom `at` to run into the dashed line of the next such bond, on the same side, with a mitred corner;
   * null where there is none, or its side is not set.
   */
  private dashJoin(doc: Doc, b: Bond, at: Atom, other: Atom, side: number): number | null {
    if (b.order !== 1.5 || b.dpos === 'auto' || this.atomInfo(doc, at).boxes.length) return null;
    const way = angleOf(sub(other, at));
    let next: Bond | null = null, turn = Infinity;
    for (const id of doc.adj.get(at.id) ?? []) {
      const o = asDrawn(doc.bonds.get(id)!);
      if (o.id === b.id) continue;
      const t = normAngle(side * (angleOf(sub(doc.atoms.get(o.a1 === at.id ? o.a2 : o.a1)!, at)) - way));
      if (t < turn) { turn = t; next = o; }
    }
    if (!next || next.order !== 1.5 || next.circle || next.plain || (next.dpos !== 'left' && next.dpos !== 'right')) return null;
    if ((next.dpos === 'right') !== ((next.a1 === at.id ? -side : side) > 0)) return null;
    if (turn < 30 * DEG || turn > 330 * DEG) return null;
    const w = bondWidths(doc.style, b), notch = w.lineWidth / 2 / doubleBondGap({ ...doc.style, ...w });
    return (1 - Math.sign(Math.PI - turn) * notch) / Math.tan(turn / 2);
  }

  /** How far to pull back the inner line of a double bond at atom `at` (fraction of the gap). */
  private trimAt(doc: Doc, at: Atom, other: Atom, side: number): number {
    const dir = norm(sub(other, at));
    const nrm = mul(perp(dir), side);
    let best = 0;
    for (const n of doc.neighbors(at.id)) {
      if (n.id === other.id) continue;
      const d = norm(sub(n, at));
      if (dot(d, nrm) <= 0) continue;
      // interior angle between the bond and this neighbour
      const ang = Math.acos(Math.max(-1, Math.min(1, dot(d, dir))));
      const t = 1 / Math.tan(ang / 2);
      if (t > best) best = t;
    }
    return best;
  }

  /**
   * Where one line of a centred double bond, running through `pt` along `u` (away from `at`),
   * meets the nearest bond beside it on its own side at the bare atom `at`, carried back from `pt`;
   * null when `at` has a label or no bond on that side for it to meet.
   */
  private meetNeighbour(doc: Doc, at: Atom, other: Atom, pt: Vec, u: Vec): Vec | null {
    if (this.atomInfo(doc, at).boxes.length) return null;
    const beside: Vec[] = [];
    for (const bid of doc.adj.get(at.id) ?? []) {
      const nb = doc.bonds.get(bid);
      if (!nb || nb.spokes) continue;
      const n = doc.atoms.get(nb.a1 === at.id ? nb.a2 : nb.a1);
      if (n && n.id !== other.id) beside.push(n);
    }
    return meetBeside(at, pt, u, beside);
  }

  /**
   * The lines that end exactly on atom `a` (a bare atom): each bond's line through it and its
   * half width. Square-ended lines that meet there are mitred into each other.
   */
  private joinsAt(doc: Doc, a: Atom): LineEnd[] {
    const out: LineEnd[] = [];
    if (this.atomInfo(doc, a).boxes.length) return out;
    for (const bid of doc.adj.get(a.id) ?? []) {
      const raw = doc.bonds.get(bid), b = raw && asDrawn(raw);
      if (!b || b.spokes || b.order === 4) continue;
      const o = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
      if (!o) continue;
      const ds = doc.style, w = bondWidths(ds, b);
      let h = w.lineWidth / 2;
      if (b.order === 1 || b.order === PARTIAL || b.display === 'dative' || (b.order === 1.5 && (b.circle ? circledLook(b) : b.plain)) || this.bondInfo(doc, b).pi) {
        // (a dashed bond starts and ends with a dash, so it meets other lines as a plain one does)
        if (b.display === 'dative' || b.display === 'hash' || b.display === 'hashWedge' || b.display === 'wavy' || b.display === 'wavyWedge' || b.display === 'hydrogen') continue;
        if (b.display === 'bold') h = w.boldWidth / 2;
        else if (b.display === 'wedge' && b.a2 === a.id) h = wedgeWidth({ ...ds, boldWidth: w.boldWidth }) / 2;
      } else if (b.order === 2 || (b.order === 1.5 && !b.circle && !b.plain)) {
        if (this.bondInfo(doc, b).side === 0 || b.display === 'dash' || (b.order === 2 && b.display === 'wavy')) continue;
        if (b.display === 'bold') h = w.boldWidth / 2;
      }
      const [s, e] = this.bondEnds(doc, b.a1 === a.id ? a : o, b.a1 === a.id ? o : a);
      const end = b.a1 === a.id ? s : e;
      if (end.x !== a.x || end.y !== a.y) continue;
      const d = sub(o, a), l = len(d);
      if (l < 1e-9) continue;
      out.push({ id: bid, u: mul(d, 1 / l), h });
    }
    return out;
  }

  /** The turns where square-ended lines meet at atom `a` that need a mitre, by the bond that owns each. */
  private lineMitres(doc: Doc, a: Atom): Map<number, [Vec, Vec][]> {
    return lineMitres(this.joinsAt(doc, a));
  }

  // ------------------------------------------------------------------ scene

  /**
   * Paint the document. The page is cut into tiles that are painted once and then reused
   * while scrolling; an edit repaints only the tiles it touches. After a zoom, the old tiles
   * are shown stretched until new ones are ready, painting as many per frame as fit in
   * `budgetMs` (the rest follow on the next frames; `incomplete` says so). While zoom steps keep
   * coming, only the stretched tiles show: new ones wait until the zoom rests, so a fast wheel
   * or pinch isn't held up painting tiles the next step throws away.
   */
  renderScene(doc: Doc, budgetMs = Infinity): void {
    const t0 = performance.now();
    this.useStyle(doc);
    this.invalidate(doc);
    const ctx = this.sctx;
    const { scale } = this.view;
    const dpr = this.dpr;
    // Keep tiles on whole device pixels so they line up without blurring.
    this.view.ox = Math.round(this.view.ox * dpr) / dpr;
    this.view.oy = Math.round(this.view.oy * dpr) / dpr;
    const { ox, oy } = this.view;
    if (scale !== this.tileScale || dpr !== this.tileDpr || doc.background !== this.tileBg) {
      if ((this.tiles.size || this.stale) && dpr === this.tileDpr && doc.background === this.tileBg) {
        // keep the old tiles as stretched placeholders while new ones are painted
        // (not tiles waiting to have an edit painted in: they show the drawing as it was;
        // with none painted since the last step, the placeholders already there stay)
        if (!this.stale || this.tiles.size >= this.stale.tiles.size / 2) this.stale = { tiles: new Map([...this.tiles].filter(([, t]) => !t.patch)), scale: this.tileScale };
      } else this.stale = null;
      this.tiles = new Map();
      this.paintedPad = 0;
      this.scaledAt = t0;
      this.tileScale = scale;
      this.tileDpr = dpr;
      this.tileBg = doc.background;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = doc.background;
    ctx.fillRect(0, 0, this.width, this.height);
    const T = tileSide(dpr);
    const tx0 = Math.floor(-ox / T), tx1 = Math.floor((this.width - ox) / T);
    const ty0 = Math.floor(-oy / T), ty1 = Math.floor((this.height - oy) / T);
    // stale placeholders first
    let missing = false;
    const need: [number, number][] = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) if (!this.tiles.has(tx + ',' + ty)) need.push([tx, ty]);
    if (need.length && this.stale && budgetMs !== Infinity) {
      const k = scale / this.stale.scale;
      ctx.imageSmoothingEnabled = true;
      for (const t of this.stale.tiles.values()) {
        const x = t.tx * T * k + ox, y = t.ty * T * k + oy, w = T * k;
        if (x + w < 0 || y + w < 0 || x > this.width || y > this.height) continue;
        ctx.drawImage(t.canvas, x, y, w, w);
      }
    }
    // paint missing tiles, nearest the middle first
    const cx = (tx0 + tx1) / 2, cy = (ty0 + ty1) / 2;
    need.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    const resting = !this.stale || budgetMs === Infinity || t0 - this.scaledAt >= ZOOM_REST_MS;
    for (const [tx, ty] of need) {
      if (!resting || performance.now() - t0 > budgetMs) { missing = true; break; }
      this.tiles.set(tx + ',' + ty, this.paintTile(doc, tx, ty));
    }
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = this.tiles.get(tx + ',' + ty);
        if (t?.patch) this.patchTile(doc, t);
        if (t) ctx.drawImage(t.canvas, tx * T + ox, ty * T + oy, T, T);
      }
    }
    if (!missing) this.stale = null;
    this.incomplete = missing;
    this.pruneTiles(tx0, tx1, ty0, ty1);
    this.lastSceneMs = performance.now() - t0;
  }

  private paintTile(doc: Doc, tx: number, ty: number): Tile {
    const dpr = this.dpr, scale = this.view.scale;
    const T = tileSide(dpr), px = Math.round(T * dpr);
    const canvas = this.freeCanvases.pop() ?? (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(px, px) : Object.assign(document.createElement('canvas'), { width: px, height: px }));
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    this.startTile(ctx);
    ctx.fillStyle = doc.background;
    ctx.fillRect(0, 0, px, px);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, -tx * T * dpr, -ty * T * dpr);
    const x1 = (tx * T) / scale, y1 = (ty * T) / scale;
    const pad = this.pad(doc);
    this.paintedPad = Math.max(this.paintedPad, pad);
    this.page?.draw(ctx);
    this.drawContent(ctx, doc, { x1: x1 - pad, y1: y1 - pad, x2: x1 + T / scale + pad, y2: y1 + T / scale + pad });
    return { canvas, tx, ty, patch: null };
  }

  /** A canvas used before keeps its settings: start each paint as a new canvas would. */
  private startTile(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 10;
    ctx.lineCap = 'butt';
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  /**
   * Paint again only the part of a tile an edit touched (a small structure dragged in a big
   * drawing, where a tile holds thousands of atoms): cleared, then everything that reaches into
   * it drawn again, in the usual order, so it comes out as a whole repaint would.
   */
  private patchTile(doc: Doc, t: Tile): void {
    const r = t.patch!;
    t.patch = null;
    const dpr = this.dpr, scale = this.tileScale;
    const T = tileSide(dpr), px = Math.round(T * dpr);
    // the area in the tile's pixels, out to whole pixels
    const k = scale * dpr;
    const ix0 = Math.max(0, Math.floor(r.x1 * k - t.tx * T * dpr)), iy0 = Math.max(0, Math.floor(r.y1 * k - t.ty * T * dpr));
    const ix1 = Math.min(px, Math.ceil(r.x2 * k - t.tx * T * dpr)), iy1 = Math.min(px, Math.ceil(r.y2 * k - t.ty * T * dpr));
    if (ix1 <= ix0 || iy1 <= iy0) return;
    const ctx = t.canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    ctx.save();
    this.startTile(ctx);
    ctx.beginPath();
    ctx.rect(ix0, iy0, ix1 - ix0, iy1 - iy0);
    ctx.clip();
    ctx.fillStyle = doc.background;
    ctx.fillRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
    ctx.setTransform(k, 0, 0, k, -t.tx * T * dpr, -t.ty * T * dpr);
    const pad = this.pad(doc);
    this.paintedPad = Math.max(this.paintedPad, pad);
    const x1 = (t.tx * T + ix0 / dpr) / scale, y1 = (t.ty * T + iy0 / dpr) / scale;
    const x2 = (t.tx * T + ix1 / dpr) / scale, y2 = (t.ty * T + iy1 / dpr) / scale;
    this.page?.draw(ctx);
    this.drawContent(ctx, doc, { x1: x1 - pad, y1: y1 - pad, x2: x2 + pad, y2: y2 + pad });
    ctx.restore();
  }

  /** The largest pad the tiles kept were painted with (see dropTiles). */
  private paintedPad = 0;

  /** How far outside a tile an object can sit and still reach into it. */
  private pad(doc: Doc): number {
    const st = doc.style;
    return Math.max(doc.maxBondLength, 2 * st.bondLength, 8 * st.labelSize, this.labelReach(doc)) + 4;
  }

  /**
   * About how far the longest atom label reaches from its atom (a long condensed label, or a
   * label on a structure scaled up), or a stereo label or atom number with a place and size of its own from its
   * atom or bond, so a tile draws the atoms whose labels reach into it.
   * Counted from the labels' lengths, generously, once for each change to the drawing.
   */
  private labelReach(doc: Doc): number {
    const got = this.reachOf;
    if (got && got.doc === doc && got.version === doc.stamp && got.size === doc.style.labelSize) return got.reach;
    let most = 0, stereo = 0;
    const own = (l: StereoLabel | undefined) => { if (l) stereo = Math.max(stereo, Math.hypot(l.dx, l.dy) + Math.max(3, l.text.length) * l.size); };
    for (const b of doc.bonds.values()) own(b.stereoLabel);
    for (const a of doc.atoms.values()) {
      own(a.stereoLabel);
      if (a.showNumber && a.numberLabel && a.atomNumber) own({ ...a.numberLabel, text: a.atomNumber });
      if (a.z === 6 && !a.label && !a.showCarbon && !a.isotope) continue;
      // (an element's own label: its symbol, hydrogens and charge)
      const chars = (a.label?.length ?? 4) + (a.charge || a.isotope ? 3 : 0);
      const reach = chars * (a.s ?? 1);
      if (reach > most) most = reach;
    }
    const reach = Math.max(most * 0.75 * doc.style.labelSize, stereo);
    this.reachOf = { doc, version: doc.stamp, size: doc.style.labelSize, reach };
    return reach;
  }
  private reachOf: { doc: Doc; version: string; size: number; reach: number } | null = null;

  private dropTiles(doc: Doc, rects: Rect[]): void {
    this.stale = null;
    if (!this.tiles.size) return;
    const T = tileSide(this.tileDpr), s = this.tileScale;
    // as far out as anything drawn in the tiles reached when they were painted: a long label
    // shortened or deleted leaves its far end in tiles further off than the drawing reaches now
    const pad = Math.max(this.pad(doc), this.paintedPad);
    // what each tile needs painted again, in drawing units
    const hit = new Map<Tile, Rect>();
    for (const r of rects) {
      const x1 = r.x1 - pad, y1 = r.y1 - pad, x2 = r.x2 + pad, y2 = r.y2 + pad;
      const tx0 = Math.floor((x1 * s) / T), tx1 = Math.floor((x2 * s) / T);
      const ty0 = Math.floor((y1 * s) / T), ty1 = Math.floor((y2 * s) / T);
      const mark = (t: Tile) => {
        const u = hit.get(t) ?? t.patch;
        hit.set(t, u ? { x1: Math.min(u.x1, x1), y1: Math.min(u.y1, y1), x2: Math.max(u.x2, x2), y2: Math.max(u.y2, y2) } : { x1, y1, x2, y2 });
      };
      // (a huge rectangle, an object reaching far over a drawing zoomed in, would be millions of look-ups for the few tiles kept)
      if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > this.tiles.size) {
        for (const t of this.tiles.values()) if (t.tx >= tx0 && t.tx <= tx1 && t.ty >= ty0 && t.ty <= ty1) mark(t);
        continue;
      }
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const t = this.tiles.get(tx + ',' + ty);
          if (t) mark(t);
        }
      }
    }
    const side = T / s;
    for (const [t, u] of hit) {
      // most of the tile: paint it whole; a small part: paint just that when it is next shown
      const w = Math.min(u.x2, (t.tx + 1) * side) - Math.max(u.x1, t.tx * side), h = Math.min(u.y2, (t.ty + 1) * side) - Math.max(u.y1, t.ty * side);
      if (w * h > 0.4 * side * side) { this.freeCanvases.push(t.canvas); this.tiles.delete(t.tx + ',' + t.ty); }
      else t.patch = u;
    }
  }

  private dropAllTiles(): void {
    for (const t of this.tiles.values()) this.freeCanvases.push(t.canvas);
    this.tiles.clear();
    this.paintedPad = 0;
    this.stale = null;
    if (this.freeCanvases.length > 64) this.freeCanvases.length = 64;
  }

  /** Keep the tile cache to a sensible size by forgetting tiles far off screen. */
  private pruneTiles(tx0: number, tx1: number, ty0: number, ty1: number): void {
    // a tile holds (256 × screen scale)² pixels: on a high-resolution screen, fewer of them fit the budget
    const px = Math.round(tileSide(this.dpr) * this.dpr);
    if (this.tiles.size <= Math.min(MAX_TILES, Math.floor(TILE_BYTES / (px * px * 4)))) return;
    const m = 4;
    for (const [key, t] of this.tiles) {
      if (t.tx < tx0 - m || t.tx > tx1 + m || t.ty < ty0 - m || t.ty > ty1 + m) {
        this.tiles.delete(key);
        if (this.freeCanvases.length < 64) this.freeCanvases.push(t.canvas);
      }
    }
  }

  /** Forget all painted tiles (after changing how things are drawn, e.g. warnings on/off). */
  repaintAll(): void {
    this.dropAllTiles();
  }

  /**
   * R/S labels beside atoms and E/Z labels by double bonds: those that are part of the drawing
   * (shown in black, saved and printed), and with `previewStereo` on, every other one in red
   * (on screen only).
   */
  private drawStereoLabels(ctx: CanvasRenderingContext2D, doc: Doc, atoms: Atom[], bonds: Set<Bond>, curFont: string): string {
    const info = doc.stereo;
    // (a picture leaves out what a file of it does: a label the engine failed on after an edit, which may now be wrong)
    const stale = info?.gaveUp ? staleStereoLabels(doc) : null;
    const place = this.stereoPlacer(doc);
    const draw = (text: string, p: PlacedLabel, color: string) => {
      const f = `${p.italic ? 'italic ' : ''}${p.size}px ${FONT_STACK}`;
      if (f !== curFont) { ctx.font = f; curFont = f; }
      ctx.fillStyle = color;
      ctx.fillText(text, p.x, p.y);
    };
    for (const a of atoms) {
      if (a.attach || a.multi) continue;
      const text = stale?.has(`a${a.id}`) ? null : atomStereoText(a, info);
      if (text) draw(text, place.atom(a, text), '#000');
      else if (this.previewStereo && !a.showStereo && !a.stereoLabel) {
        const d = info?.atom(a.id);
        if (d) { const t = stereoText(d); draw(t, place.atom(a, t), PREVIEW_COLOR); }
      }
      if (a.enhStereo) { const t = enhancedText(a.enhStereo); draw(t, place.enhanced(a, t), a.color ?? '#000'); }
    }
    for (const b of bonds) {
      // double bonds (E/Z), and single bonds that are a chiral axis (Ra/Sa)
      if (b.hybrid || (b.order !== 2 && !b.stereoLabel && !info?.bond(b.id))) continue;
      const text = stale?.has(`b${b.id}`) ? null : bondStereoText(b, info);
      if (text) draw(text, place.bond(b, text), '#000');
      else if (this.previewStereo && !b.showStereo && !b.stereoLabel) {
        const d = info?.bond(b.id);
        if (d) { const t = stereoText(d); draw(t, place.bond(b, t), PREVIEW_COLOR); }
      }
    }
    return curFont;
  }

  /** The atom number shown with the ' key, on the open side of the atom or its label. */
  private drawAtomNumber(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom, curFont: string): string {
    const p = this.stereoPlacer(doc).number(a);
    const own = a.numberLabel;
    let f = `${own?.face && own.face & 2 ? 'italic ' : ''}${own?.face && own.face & 1 ? 'bold ' : ''}${p.size}px ${FONT_STACK}`;
    let ink = own?.color ?? a.color ?? '#000';
    if (isMapNumber(a)) {
      // an atom-map number: in a small box (Chemistry ▸ Map Atoms), in the drawing's look
      const mapLook = docMapLook(doc.style);
      // (the box is measured at the weight the number is drawn in: the number's own bold face, or the bold of your own box format)
      const bold = !!(own?.face && own.face & 1) || (mapLook.look === 'custom' && mapLook.custom.bold);
      // (its box is a background, for the number on it)
      const inkWas = markInk(ctx, false);
      const look = paintMapBox(ctx, mapBox(p, measureText(a.atomNumber!, p.size, FONT_STACK, bold ? 'bold' : '')), a.mapNo!, doc.style.lineWidth, mapLook.look, mapLook.custom);
      markInk(ctx, inkWas);
      ink = look.ink;
      // (not twice: a font with the weight written twice is no font, and the canvas keeps the one before)
      if (look.bold && !(own?.face && own.face & 1)) f = `bold ${f}`;
    }
    if (f !== curFont) { ctx.font = f; curFont = f; }
    ctx.fillStyle = ink;
    ctx.fillText(a.atomNumber!, p.x, p.y);
    return curFont;
  }

  /** A star point of attachment: an asterisk of three lines crossing where the bond ends. */
  private drawAttachStar(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom): void {
    const k = a.s ?? 1;
    const r = attachStarSize(doc.style.labelSize * k);
    ctx.save();
    ctx.strokeStyle = a.color ?? '#000';
    ctx.lineWidth = doc.style.lineWidth * k;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const t = (90 + 60 * i) * DEG, dx = Math.cos(t) * r, dy = Math.sin(t) * r;
      ctx.moveTo(a.x - dx, a.y - dy);
      ctx.lineTo(a.x + dx, a.y + dy);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** A polymer bead point of attachment: a shaded ball at the end of the bond. */
  private drawAttachBead(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom): void {
    const k = a.s ?? 1, r = attachBeadSize(doc.style.labelSize * k);
    const ball: Shape = { id: -1, kind: 'oval', x1: a.x - r, y1: a.y - r, x2: a.x + r, y2: a.y + r, filled: true, fill: 'shaded', ...(a.color ? { color: a.color } : {}) };
    ctx.save();
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
    this.paintFill(ctx, ball, ball.x1, ball.y1, 2 * r, 2 * r);
    ctx.strokeStyle = a.color ?? '#000';
    ctx.lineWidth = 0.6 * doc.style.lineWidth * k;
    ctx.stroke();
    ctx.restore();
  }

  /** A point of attachment drawn as a black diamond, its number (when it has one) in white. */
  private drawAttachDiamond(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom, curFont: string): string {
    const L = doc.style.labelSize * (a.s ?? 1);
    const h = attachDiamondSize(L);
    ctx.fillStyle = a.color ?? '#000';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y - h);
    ctx.lineTo(a.x + h, a.y);
    ctx.lineTo(a.x, a.y + h);
    ctx.lineTo(a.x - h, a.y);
    ctx.closePath();
    ctx.fill();
    if (a.attachNum === undefined) { ctx.fillStyle = '#000'; return curFont; }
    const text = String(a.attachNum);
    const size = 0.75 * L;
    const f = `${size}px ${FONT_STACK}`;
    if (f !== curFont) { ctx.font = f; curFont = f; }
    ctx.fillStyle = '#fff';
    ctx.fillText(text, a.x - measureText(text, size) / 2, a.y + 0.716 * size / 2);
    ctx.fillStyle = '#000';
    return curFont;
  }

  /**
   * Spots for stereo labels, kept until the drawing or its labels change. They are worked out
   * with Arial's published widths, as when saving, so a label sits in the file where it was seen.
   */
  private stereoPlacer(doc: Doc): StereoPlacer {
    const key = `${doc.stamp}|${doc.stereo?.version ?? 0}|${this.previewStereo}|${axialStyle.helicity}|${stereoLook.parens}|${stereoLook.size}|${chargePrefs.clear}|${chargePrefs.outside}`;
    if (!this.placer || this.placerDoc !== doc || this.placerKey !== key) {
      this.placer = new StereoPlacer(doc, arialWidth, { preview: this.previewStereo });
      this.placerDoc = doc;
      this.placerKey = key;
    }
    return this.placer;
  }

  private sortedShapes(doc: Doc): Shape[] {
    // (a version number alone can match another drawing's: an animation's copies of a scheme)
    if (this.shapeVersion !== doc.stamp || this.shapeDoc !== doc || !this.shapeList) {
      this.shapeList = shapeOrder([...doc.shapes.values()].filter((s) => !s.hidden && !s.ole?.hidden));
      this.shapeVersion = doc.stamp;
      this.shapeDoc = doc;
      this.ringShadows = ringShadowGroups(this.shapeList, doc.style.bondLength);
    }
    return this.shapeList;
  }

  /** Draw the whole drawing into another context (for pictures), in document coordinates. */
  drawDocument(ctx: CanvasRenderingContext2D, doc: Doc): void {
    const b = doc.bounds();
    if (!b) return;
    const pad = this.pad(doc);
    this.drawContent(ctx, doc, { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad });
  }

  /** Draw everything that falls inside `vis` (document coordinates) with the current transform. */
  private drawContent(ctx: CanvasRenderingContext2D, doc: Doc, vis: Rect): void {
    this.useStyle(doc);
    this.ringDoc = doc;
    this.shadowsCast.clear();
    const shapes = doc.onlyHighlights ? [] : this.sortedShapes(doc);
    const warns: Rect[] = [];
    const checks = this.showWarnings ? this.checks : null;
    const runs = doc.onlyHighlights ? null : this.stackRuns(doc);
    // (the structures drawn in a hidden figure go with it: figureHeld)
    const gone = this.hiddenParts, held = figureHeld(doc).hidden.atoms, heldAtoms = gone ? { has: (id: number) => held.has(id) || gone.atoms.has(id) } : held;
    if (!runs) {
      // the usual layers: shapes behind the structures (filled boxes first), then arrows and text
      this.drawShapeList(ctx, doc, shapes, vis, warns, checks);
      if (!this.drawStructures(ctx, doc, vis, doc.atomsIn(vis).filter((a) => !a.ole?.hidden && !heldAtoms.has(a.id)), warns, checks)) return;
      this.drawArrowList(ctx, doc, doc.arrows.values(), vis);
      this.drawCaptionList(ctx, doc, doc.captions.values(), vis, warns, checks);
    } else {
      // objects put in order with Format > Order, back to front (issue #406)
      for (const run of runs) {
        if (run.kind === 'shape') this.drawShapeList(ctx, doc, run.shapes, vis, warns, checks);
        else if (run.kind === 'arrow') this.drawArrowList(ctx, doc, run.arrows, vis);
        else if (run.kind === 'caption') this.drawCaptionList(ctx, doc, run.captions, vis, warns, checks);
        else this.drawStructures(ctx, doc, vis, doc.atomsIn(vis).filter((a) => run.atoms.has(a.id) && !a.ole?.hidden && !heldAtoms.has(a.id)), warns, checks, run.atoms);
      }
    }
    if (warns.length) this.drawWarnMarks(ctx, warns);
  }

  private stackCache: { version: string; runs: StackRun[] | null } | null = null;

  /** The drawing's objects as runs of one kind, back to front, when they have been put in order (else null). */
  private stackRuns(doc: Doc): StackRun[] | null {
    if (this.stackCache?.version === doc.stamp && this.stackDoc === doc) return this.stackCache.runs;
    let runs: StackRun[] | null = null;
    if (usesStacking(doc)) {
      runs = [];
      const shown = new Set(this.sortedShapes(doc));
      for (const it of stackItems(doc)) {
        let last = runs[runs.length - 1];
        if (!last || last.kind !== it.kind) {
          last = it.kind === 'shape' ? { kind: 'shape', shapes: [] } : it.kind === 'arrow' ? { kind: 'arrow', arrows: [] } : it.kind === 'caption' ? { kind: 'caption', captions: [] } : { kind: 'structure', atoms: new Set() };
          runs.push(last);
        }
        if (last.kind === 'shape') { const s = doc.shapes.get(it.ids[0]); if (s && shown.has(s)) last.shapes.push(s); }
        else if (last.kind === 'arrow') { const r = doc.arrows.get(it.ids[0]); if (r) last.arrows.push(r); }
        else if (last.kind === 'caption') { const c = doc.captions.get(it.ids[0]); if (c) last.captions.push(c); }
        else for (const id of it.ids) last.atoms.add(id);
      }
    }
    this.stackCache = { version: doc.stamp, runs };
    this.stackDoc = doc;
    return runs;
  }
  private stackDoc: Doc | null = null;

  private drawShapeList(ctx: CanvasRenderingContext2D, doc: Doc, list: Iterable<Shape>, vis: Rect, warns: Rect[] = [], checks: Renderer['checks'] | null = null): void {
    const st = doc.style, gone = this.hiddenParts?.shapes;
    for (const s of list) {
      if (gone?.has(s.id)) continue;
      // (all it paints: a tall shape's reflection reaches tiles far below its box)
      const b = s.kind === 'table' ? this.tableBox(s) : paintedBox(s, st.lineWidth);
      if (b.x2 < vis.x1 || b.x1 > vis.x2 || b.y2 < vis.y1 || b.y1 > vis.y2) continue;
      // (lines and brackets are strokes, but white ones on a colored shape are looked after too)
      const ink = s.kind === 'symbol' || s.kind === 'line' || s.kind === 'bracket';
      if (ink) markInk(ctx, true);
      markEdge(ctx, isOrbitalPart(s));
      this.drawShape(ctx, s, st.lineWidth, st.labelSize);
      markEdge(ctx, false);
      if (ink) markInk(ctx, false);
      if (s.kind === 'bracket' && checks?.forShape(s)) warns.push(b);
    }
  }

  /**
   * Structures (the given atoms and their bonds): highlights, bonds, labels. False when only
   * highlights are drawn. `layer`: the atoms of the structures in this layer, when objects are
   * put in order (Format > Order), so highlights with effects are only theirs.
   */
  private drawStructures(ctx: CanvasRenderingContext2D, doc: Doc, vis: Rect, atoms: Atom[], warns: Rect[], checks: Renderer['checks'] | null, layer?: ReadonlySet<number>): boolean {
    const st = doc.style;
    // Only atoms near this area, and their bonds (found through the spatial index).
    const bondSet = new Set<Bond>();
    for (const a of atoms) for (const bid of doc.adj.get(a.id) ?? []) bondSet.add(doc.bonds.get(bid)!);

    // Highlights behind the structures: broad bands under bonds and discs under atoms
    this.drawHighlights(ctx, doc, atoms, bondSet, layer);
    if (doc.onlyHighlights) return false;
    markInk(ctx, true);

    // Bonds, batched by how they are stroked (and by size, for resized structures).
    const batches = new Map<number, BondBatch>();
    const colored: Bond[] = [];
    // depth shading: structures in 3-D fade from the near colour to the far one, by steps
    const back = depthShadePrefs.on ? depthFractions(doc) : null;
    const shaded = new Map<string, { bb: BondBatch; k: number; step: number; bold: number }>();
    for (const b of bondSet) {
      const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
      if (!p || !q) continue;
      if ((p.x < vis.x1 && q.x < vis.x1) || (p.x > vis.x2 && q.x > vis.x2) || (p.y < vis.y1 && q.y < vis.y1) || (p.y > vis.y2 && q.y > vis.y2)) continue;
      const bp = back?.get(p.id), bq = back?.get(q.id);
      // (a bond with its own bold width is stroked on its own, as colored ones are, unless it fades with its depth)
      if (b.color || this.piColors?.has(b.id) || (b.boldWidth !== undefined && (bp === undefined || bq === undefined))) { colored.push(b); continue; }
      if (bp !== undefined && bq !== undefined) {
        const k = b.s ?? 1, step = shadeStep((bp + bq) / 2), bold = b.boldWidth !== undefined ? b.boldWidth / k : st.boldWidth, key = `${step}/${k}/${bold}`;
        let sb = shaded.get(key);
        if (!sb) shaded.set(key, (sb = { bb: newBatch(this.makePath), k, step, bold }));
        this.bondOrSpokes(doc, b, p, q, sb.bb);
        continue;
      }
      const k = b.s ?? 1;
      let bb = batches.get(k);
      if (!bb) { bb = newBatch(this.makePath); batches.set(k, bb); }
      this.bondOrSpokes(doc, b, p, q, bb);
    }
    for (const [k, bb] of batches) this.strokeBatch(ctx, bb, k, st.lineWidth, st.boldWidth, '#000');
    // furthest first, so nearer lines lie over them
    for (const sb of [...shaded.values()].sort((x, y) => y.step - x.step)) {
      const look = shadeLook(sb.step);
      this.strokeBatch(ctx, sb.bb, sb.k * look.width, st.lineWidth, sb.bold, look.color);
    }
    for (const b of colored) {
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      const bb = newBatch(this.makePath);
      const pc = this.piColors?.get(b.id);
      const pb = pc && b.order >= 2 && b.order <= 3 ? newBatch(this.makePath) : undefined;
      this.bondOrSpokes(doc, b, p, q, bb, pb && { bb: pb, n: pc!.n });
      const k = b.s ?? 1;
      this.strokeBatch(ctx, bb, k, st.lineWidth, b.boldWidth !== undefined ? b.boldWidth / k : st.boldWidth, b.color ?? '#000');
      if (pb) this.strokeBatch(ctx, pb, k, st.lineWidth, b.boldWidth !== undefined ? b.boldWidth / k : st.boldWidth, pc!.color);
    }
    ctx.strokeStyle = ctx.fillStyle = '#000';

    // Atom labels and warnings.
    if (checks) {
      for (const b of bondSet) {
        if (!checks.forBond(b)) continue;
        const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
        const m = 2;
        warns.push({ x1: Math.min(p.x, q.x) - m, y1: Math.min(p.y, q.y) - m, x2: Math.max(p.x, q.x) + m, y2: Math.max(p.y, q.y) + m });
      }
    }
    let curFont = '';
    ctx.textBaseline = 'alphabetic';
    for (const a of atoms) {
      const info = this.atomInfo(doc, a);
      if (info.layout && a.id !== this.hiddenLabel) {
        const ab = a.color ? undefined : back?.get(a.id);
        ctx.fillStyle = a.color ?? (ab !== undefined ? shadeLook(shadeStep(ab)).color : '#000');
        for (const r of info.layout.runs) {
          const f = `${r.italic ? 'italic ' : ''}${info.layout.bold || r.bold ? 'bold ' : ''}${r.size}px ${info.stack}`;
          if (f !== curFont) { ctx.font = f; curFont = f; }
          ctx.fillText(r.text, a.x + r.dx, a.y + r.dy);
          // underlined by hand (Ctrl+U on part of the label)
          if (r.underline) ctx.fillRect(a.x + r.dx, a.y + r.dy + r.size * 0.12, ctx.measureText(r.text).width, Math.max(0.5, r.size * 0.06));
        }
      } else if (!info.layout && a.charge && a.z === 6 && !a.hideCharge && a.id !== this.hiddenLabel) {
        // (a carbon whose label is being typed, bare or labelled, shows no charge of its own beside the box)
        curFont = this.drawCarbonCharge(ctx, doc, a);
      }
      // (nor its H dot, radical dots, atom number or attachment mark, which sit beside the label and so under or by the box)
      const typing = a.id === this.hiddenLabel;
      // (not while the carbon shows its own H, which stands where the mark would be drawn: the mark is kept and shows again once it is hidden)
      if (a.hDot && !a.showCarbon && !info.layout && !typing) this.drawHDot(ctx, doc, a);
      if (a.radical && a.hybrid !== true && !typing) this.drawRadicalDots(ctx, doc, a, info);
      if (a.showNumber && a.atomNumber && !typing) curFont = this.drawAtomNumber(ctx, doc, a, curFont);
      if (hasAttachDiamond(a) && !typing) curFont = this.drawAttachDiamond(ctx, doc, a, curFont);
      if (a.attach === 'Star' && !typing) this.drawAttachStar(ctx, doc, a);
      if (a.attach === 'PolymerBead' && !typing) this.drawAttachBead(ctx, doc, a);
      if (checks?.forAtom(a)) warns.push(this.warningBox(doc, a, info));
    }
    curFont = this.drawStereoLabels(ctx, doc, atoms, bondSet, curFont);
    ctx.fillStyle = '#000';
    markInk(ctx, false);

    return true;
  }

  private drawArrowList(ctx: CanvasRenderingContext2D, doc: Doc, list: Iterable<Arrow>, vis: Rect): void {
    const st = doc.style;
    // (an arrow of a hidden energy diagram, Newman projection or torsional energy chart goes with it)
    const held = figureHeld(doc).hidden.arrows;
    markInk(ctx, true);
    for (const r of list) {
      if (r.ole?.hidden || held.has(r.id)) continue;
      const lo = Math.min(r.tail.x, r.head.x), hi = Math.max(r.tail.x, r.head.x);
      const top = Math.min(r.tail.y, r.head.y), bot = Math.max(r.tail.y, r.head.y);
      if (r.sweep && !bezPoints(r) && Math.abs(r.sweep) > Math.PI) {
        // more than half a turn bulges out past the chord by more than its length: the arc's circle
        const { center, radius } = arcCenter(r.tail, r.head, r.sweep);
        const reach = radius + 10 + r.headLength + (r.shaftSpacing ?? 0);
        if (center.x + reach < vis.x1 || center.x - reach > vis.x2 || center.y + reach < vis.y1 || center.y - reach > vis.y2) continue;
      } else if (r.bez?.length && bezPoints(r)) {
        // a curve lies inside its control points (the convex hull of a Bézier curve), which can
        // reach far past a short chord: a loop whose head comes back near its tail (#797, from #720)
        // (only a well-formed curve: one drawn by its sweep instead is culled as below; #797 review)
        const m = 10 + r.headLength + (r.shaftSpacing ?? 0);
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of bezPoints(r)!) { x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); }
        if (x2 + m < vis.x1 || x1 - m > vis.x2 || y2 + m < vis.y1 || y1 - m > vis.y2) continue;
      } else {
        // (an elbow's legs reach 12 past its ends; #797 review)
        const pad = r.sweep ? Math.hypot(hi - lo, bot - top) : isElbow(r) ? 12 + r.headLength : 10;
        if (hi + pad < vis.x1 || lo - pad > vis.x2 || bot + pad < vis.y1 || top - pad > vis.y2) continue;
      }
      this.drawArrow(ctx, r, r.lineWidth ?? st.lineWidth, doc);
    }
    markInk(ctx, false);
  }

  private drawCaptionList(ctx: CanvasRenderingContext2D, doc: Doc, list: Iterable<Caption>, vis: Rect, warns: Rect[], checks: Renderer['checks'] | null): void {
    // (the text of a hidden energy diagram, Newman projection or torsional energy chart goes with it)
    const held = figureHeld(doc).hidden.captions;
    for (const c of list) {
      if (c.id === this.hiddenCaption || c.hidden || c.ole?.hidden || held.has(c.id)) continue;
      const r = this.captionBox(c);
      if (r.x1 > vis.x2 || r.x2 < vis.x1 || r.y1 > vis.y2 || r.y2 < vis.y1) continue;
      if (c.ph && isEmptyText(c)) { if (this.screen) this.drawPrompt(ctx, doc, c); continue; }
      this.drawCaption(ctx, c);
      if ((c.ph || c.refsBox) && this.screen && this.outlinePlaceholders) this.drawPhBox(ctx, c);
      const mark = this.chemMarks?.(c);
      if (mark === 'warn' && checks) warns.push(r);
      else if (mark) this.drawChemMark(ctx, r);
    }

  }

  /**
   * Mark what has a warning, in the look chosen in Settings ▸ Preferences: the thin red box (the
   * default), a soft red disc, a circle, a dashed circle or corner marks. Round looks go round an
   * atom and make a rounded band along a bond or text.
   */
  private drawWarnMarks(ctx: CanvasRenderingContext2D, warns: Rect[]): void {
    const look = this.warnLook;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = WARN_COLOR;
    if (look === 'box') {
      ctx.lineWidth = 0.5;
      for (const w of warns) ctx.strokeRect(w.x1, w.y1, w.x2 - w.x1, w.y2 - w.y1);
      ctx.restore();
      return;
    }
    if (look === 'corners') {
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const w of warns) {
        const p = 1, x1 = w.x1 - p, y1 = w.y1 - p, x2 = w.x2 + p, y2 = w.y2 + p;
        const k = Math.min(x2 - x1, y2 - y1) * 0.35;
        ctx.moveTo(x1, y1 + k); ctx.lineTo(x1, y1); ctx.lineTo(x1 + k, y1);
        ctx.moveTo(x2 - k, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + k);
        ctx.moveTo(x2, y2 - k); ctx.lineTo(x2, y2); ctx.lineTo(x2 - k, y2);
        ctx.moveTo(x1 + k, y2); ctx.lineTo(x1, y2); ctx.lineTo(x1, y2 - k);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }
    // round: a circle round a square (an atom), a band with round ends round anything longer
    const round = (w: Rect, pad: number) => {
      const x1 = w.x1 - pad, y1 = w.y1 - pad, x2 = w.x2 + pad, y2 = w.y2 + pad;
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, ww = x2 - x1, hh = y2 - y1;
      if (Math.abs(ww - hh) < Math.min(ww, hh) * 0.3) { ctx.moveTo(cx + Math.max(ww, hh) * 0.62, cy); ctx.arc(cx, cy, Math.max(ww, hh) * 0.62, 0, Math.PI * 2); return; }
      const r = Math.min(ww, hh) / 2;
      ctx.moveTo(x1 + r, y1);
      ctx.arcTo(x2, y1, x2, y2, r); ctx.arcTo(x2, y2, x1, y2, r); ctx.arcTo(x1, y2, x1, y1, r); ctx.arcTo(x1, y1, x2, y1, r);
      ctx.closePath();
    };
    ctx.beginPath();
    for (const w of warns) round(w, look === 'soft' ? 1.2 : 0.8);
    if (look === 'soft') {
      ctx.globalAlpha = 0.22;
      ctx.fill();
    } else {
      ctx.lineWidth = 0.75;
      if (look === 'dashed') ctx.setLineDash([2, 1.6]);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The red box around an atom with a warning: around its whole label, or a small square on a bare carbon. */
  warningBox(doc: Doc, a: Atom, info = this.atomInfo(doc, a)): Rect {
    if (!info.boxes.length) {
      const h = doc.style.labelSize * (a.s ?? 1) * 0.45;
      return { x1: a.x - h, y1: a.y - h, x2: a.x + h, y2: a.y + h };
    }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const b of info.boxes) { x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2); }
    return { x1, y1, x2, y2 };
  }

  private strokeBatch(ctx: CanvasRenderingContext2D, bb: BondBatch, k: number, lw: number, bw: number, color: string): void {
    ctx.strokeStyle = ctx.fillStyle = color;
    // square or part-round ends: the lines are cut square and their ends and joins are filled in
    const round = bondEndPrefs.round >= 1;
    ctx.lineJoin = round ? 'round' : 'miter';
    ctx.lineCap = round ? 'round' : 'butt';
    ctx.miterLimit = LINE_MITRE_LIMIT;
    ctx.lineWidth = lw * k;
    ctx.stroke(bb.thin);
    if (!round && bondEndPrefs.round > 0) {
      ctx.lineCap = 'round';
      ctx.lineWidth = bondEndPrefs.round * lw * k;
      ctx.stroke(bb.tips);
    }
    ctx.fill(bb.fills);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.lineWidth = bw * k;
    ctx.stroke(bb.bold);
    ctx.lineWidth = lw * k;
    ctx.setLineDash([lw * k * 2.2, lw * k * 2.2]);
    ctx.stroke(bb.dashed);
    ctx.setLineDash([]);
  }

  /**
   * Bond end points after stopping at atom labels. A bond that runs under the charge beside a
   * label (N⁺ with a ring bond going up and right) starts past the charge, as in ChemDraw.
   */
  bondEnds(doc: Doc, p: Atom, q: Atom): [Vec, Vec] {
    const ip = this.atomInfo(doc, p), iq = this.atomInfo(doc, q);
    // a bond the file says meets another character of a label (ChemDraw's BeginAttach) aims at it
    const b = ip.ink.length || iq.ink.length || ip.layout || iq.layout ? doc.bondBetween(p.id, q.id) : undefined;
    const ps = b ? this.attachPoint(doc, p, p.id === b.a1 ? b.beginAttach : b.endAttach) : p;
    const qs = b ? this.attachPoint(doc, q, q.id === b.a1 ? b.beginAttach : b.endAttach) : q;
    // (the corners of a bold bond's or a wedge's wide end clear the letters too)
    const wide = (a: Atom) => (b ? bondEndHalf(doc.style, b, a.id) : doc.style.lineWidth / 2);
    // (from a letter off the atom it may cross the rest of the label on its way out)
    const mp = labelMargin(ip, p, b), mq = labelMargin(iq, q, b);
    const c1 = Math.max(inkCut(ps, qs, ps === p ? ip.ink : ip.allInk, mp, Math.max(mp, wide(p))), chargeCut(ps, qs, ip.charge, wide(p) - doc.style.lineWidth * (p.s ?? 1) / 2));
    const c2 = Math.max(inkCut(qs, ps, qs === q ? iq.ink : iq.allInk, mq, Math.max(mq, wide(q))), chargeCut(qs, ps, iq.charge, wide(q) - doc.style.lineWidth * (q.s ?? 1) / 2));
    const [t1, t2] = keepSome(c1, c2), d = sub(qs, ps);
    return [add(ps, mul(d, t1)), sub(qs, mul(d, t2))];
  }

  /** The middle of character i of a typed label, or the atom itself (i 0, missing or not in the label). */
  attachPoint(doc: Doc, a: Atom, i: number | undefined): Vec {
    const lay = i && a.label && i < a.label.length ? this.atomInfo(doc, a).layout : null;
    const r = lay?.runs.find((r, k) => k !== lay.charge && r.at !== undefined && i! >= r.at && i! < r.at + r.text.length);
    if (!lay || !r) return a;
    const m = (t: string) => measureText(t, r.size, this.stackOf(a), lay.bold ? 'bold' : '');
    const k = i! - r.at!;
    return { x: a.x + r.dx + m(r.text.slice(0, k)) + m(r.text[k]) / 2, y: a.y + r.dy - (CAP * r.size) / 2 };
  }

  /** One line of a multiple bond, from a to c, pulled back out of the charges by its two atoms. */
  private clearCharges(doc: Doc, p: Atom, q: Atom, a: Vec, c: Vec, extra = 0): [Vec, Vec] {
    const cp = this.atomInfo(doc, p).charge, cq = this.atomInfo(doc, q).charge;
    if (!cp && !cq) return [a, c];
    const [t1, t2] = keepSome(chargeCut(a, c, cp, extra), chargeCut(c, a, cq, extra));
    const d = sub(c, a);
    return [add(a, mul(d, t1)), sub(c, mul(d, t2))];
  }

  /** A bond, or a hapto bond drawn as a line from the metal to each of its point's atoms. */
  private bondOrSpokes(doc: Doc, b: Bond, p: Atom, q: Atom, bb: BondBatch, pi?: PiLines): void {
    const c = b.spokes ? (q.multi ? q : p.multi ? p : null) : null;
    if (!c) { this.bondPaths(doc, b, p, q, bb, pi); return; }
    const metal = c === q ? p : q;
    c.multi!.forEach((id, k) => {
      const m = doc.atoms.get(id);
      // (each line is a bond of its own for the gaps where other bonds cross it)
      if (!m) return;
      // (a wedge's narrow end is its first atom's: the metal's, or the ligand's where the bond was drawn from there)
      const [from, to] = isWedge(b.display) && c === p ? [m, metal] : [metal, m];
      this.bondPaths(doc, { ...b, id: -(b.id * 64 + k + 1), a1: from.id, a2: to.id, order: 1 }, from, to, bb);
    });
  }

  /**
   * A bond drawn as a filled band (a bold bond, a bold double bond's main line, or a wedge):
   * its ends and its half width at each end. Null for other bonds, and for a bold bond with gaps
   * where other bonds cross it (that one is stroked, piece by piece).
   */
  private band(doc: Doc, b: Bond, p: Atom, q: Atom): { s: Vec; e: Vec; hs: number; he: number } | null {
    // (a hapto bond's own band is none: each of its lines, whose ids are below 0, is a wedge)
    if ((b.spokes && !(b.id < 0 && b.display === 'wedge')) || b.display === 'dative') return null;
    b = asDrawn(b);
    const single = b.order === 1 || b.order === PARTIAL;
    const ds = doc.style, w = bondWidths(ds, b);
    let hs: number, he: number;
    // (a wedge on a ring's aromatic or double bond too: ChemDraw's perspective Cp and arene rings)
    if (b.display === 'wedge' && (single || b.order === 1.5 || b.order === 2)) {
      hs = w.lineWidth / 2;
      he = (wedgeWidth({ ...ds, boldWidth: w.boldWidth })) / 2;
    } else if (b.display === 'bold' && (single || (b.order === 2 && this.bondInfo(doc, b).side !== 0))) {
      hs = he = w.boldWidth / 2;
      if (crossingGapsCached(doc, b, w.marginWidth + w.lineWidth / 2, (o) => this.frontLines(doc, o), (o) => atomDrawn(doc, o.a1)).length) return null;
    } else return null;
    const [s, e] = this.bondEnds(doc, p, q);
    return len(sub(e, s)) < 0.01 ? null : { s, e, hs, he };
  }

  /**
   * How a band's end at an atom meets the other bands there (bold bonds and wedges' wide ends),
   * or null when it meets none and keeps its square end.
   */
  private bandJoin(doc: Doc, atom: Atom, bondId: number): EndJoin | null {
    const ends: WideEnd[] = [];
    for (const bid of doc.adj.get(atom.id) ?? []) {
      const b = doc.bonds.get(bid);
      if (!b) continue;
      const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
      if (!p || !q) continue;
      const band = this.band(doc, b, p, q);
      if (!band) continue;
      const here = atom.id === b.a1;
      // a wedge's narrow end, or an end stopped short by a label, joins nothing
      if (b.display === 'wedge' && here) continue;
      const at = here ? band.s : band.e, far = here ? band.e : band.s;
      const h = here ? band.hs : band.he, hf = here ? band.he : band.hs;
      if (Math.abs(at.x - atom.x) > 1e-6 || Math.abs(at.y - atom.y) > 1e-6) continue;
      const u = norm(sub(far, at)), n = perp(u);
      ends.push({ id: bid, at, u, h, farPlus: add(far, mul(n, hf)), farMinus: sub(far, mul(n, hf)) });
    }
    if (!ends.some((x) => x.id === bondId)) return null;
    // the plain and dashed lines ending here, so the band is mitred into them too
    for (const le of this.joinsAt(doc, atom)) {
      if (ends.some((x) => x.id === le.id)) continue;
      const b = doc.bonds.get(le.id), o = b && doc.atoms.get(b.a1 === atom.id ? b.a2 : b.a1);
      // (a wedge's narrow end, or a hollow wedge's outline, is no straight line to mitre into)
      if (!b || !o || b.display === 'wedge' || b.display === 'hollowWedge') continue;
      const n = perp(le.u), far = { x: o.x, y: o.y };
      ends.push({ id: le.id, at: { x: atom.x, y: atom.y }, u: le.u, h: le.h, farPlus: add(far, mul(n, le.h)), farMinus: sub(far, mul(n, le.h)), line: true });
    }
    if (ends.length < 2) return null;
    return joinWideEnds(ends).get(bondId) ?? null;
  }

  /** A band's outline, its ends mitred into the bands they meet, into the batch's fills. */
  private fillBand(doc: Doc, b: Bond, p: Atom, q: Atom, fills: Path2D, gaps: [number, number][] = []): boolean {
    const band = this.band(doc, b, p, q);
    if (!band) return false;
    const { s, e, hs, he } = band;
    const nrm = perp(norm(sub(e, s)));
    // at s, "plus" is the +nrm side; at e (looking back along the bond) it is the -nrm side
    const js = this.bandJoin(doc, p, b.id), je = this.bandJoin(doc, q, b.id);
    const fillPoly = (poly: Vec[]) => {
      // all one way round, so where bands overlap at a join (non-zero fill) they don't cancel
      const ring = signedArea(poly) < 0 ? [...poly].reverse() : poly;
      fills.moveTo(ring[0].x, ring[0].y);
      for (const v of ring.slice(1)) fills.lineTo(v.x, v.y);
      fills.closePath();
    };
    if (gaps.length) {
      // behind a bond that crosses it: the band in pieces, with a gap where the other passes in front
      const d = sub(e, s), dd = dot(d, d) || 1, pq = sub(q, p);
      const tOf = (g: number) => dot(sub(add(p, mul(pq, g)), s), d) / dd;
      let from = 0;
      const piece = (t0: number, t1: number) => {
        if (t1 - t0 < 1e-3) return;
        const at = (t: number, side: number) => add(add(s, mul(d, t)), mul(nrm, side * (hs + (he - hs) * t)));
        // the pieces that reach the bond's ends keep their joins there
        const j0 = t0 <= 0 ? js : null, j1 = t1 >= 1 ? je : null;
        fillPoly([j0?.plus ?? at(t0, 1), j1?.minus ?? at(t1, 1), ...(j1 ? [e] : []), j1?.plus ?? at(t1, -1), j0?.minus ?? at(t0, -1), ...(j0 ? [s] : [])]);
        for (const poly of [...(j0?.fill ?? []), ...(j1?.fill ?? [])]) fillPoly(poly);
      };
      for (const [g0, g1] of gaps.map(([a, c]) => [tOf(a), tOf(c)].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0])) {
        if (g1 <= from || g0 >= 1) continue;
        if (g0 > from) piece(from, Math.min(1, g0));
        from = Math.max(from, g1);
      }
      if (from < 1) piece(Math.max(0, from), 1);
      return true;
    }
    // a joined end also takes in the atom, so where three bands meet none leaves a hole between them
    const pts = [
      js?.plus ?? add(s, mul(nrm, hs)),
      je?.minus ?? add(e, mul(nrm, he)),
      ...(je ? [e] : []),
      je?.plus ?? sub(e, mul(nrm, he)),
      js?.minus ?? sub(s, mul(nrm, hs)),
      ...(js ? [s] : []),
    ];
    for (const poly of [pts, ...(js?.fill ?? []), ...(je?.fill ?? [])]) fillPoly(poly);
    return true;
  }

  /** `pi`: the extra lines of a double or triple bond (its π bonds) go to a batch of their own (see piColors). */
  private bondPaths(doc: Doc, b: Bond, p: Atom, q: Atom, bb: BondBatch, piLines?: PiLines): void {
    b = asDrawn(b);
    const { thin, bold, dashed, fills, tips } = bb;
    const k = b.s ?? 1;
    const ds = doc.style;
    const w = bondWidths(ds, b);
    const st = { ...ds, lineWidth: w.lineWidth, boldWidth: w.boldWidth, hashSpacing: w.hashSpacing, bondLength: w.bondLength, bondSpacing: w.bondSpacing };
    const [s, e] = this.bondEnds(doc, p, q);
    const d = sub(e, s);
    const l = len(d);
    if (l < 0.01) return;
    const dir = mul(d, 1 / l);
    const nrm = perp(dir);
    const gap = doubleBondGap(st);
    // a bond behind a bond that crosses it has a gap there
    const gaps = crossingGapsCached(doc, b, w.marginWidth + w.lineWidth / 2, (o) => this.frontLines(doc, o), (o) => atomDrawn(doc, o.a1) || atomDrawn(doc, o.a2));
    const pq = sub(q, p), pq2 = dot(pq, pq) || 1;
    const along = (x: Vec) => dot(sub(x, p), pq) / pq2;
    // Square or part-round ends (a setting): thin lines are cut square, each free end gets its
    // rounded tip as a fill, and the ends that meet other lines at an atom are mitred instead.
    const round = bondEndPrefs.round >= 1;
    const tipR = Math.max(0, bondEndPrefs.round) * st.lineWidth / 2;
    const seg = (path: Path2D, u: Vec, v: Vec, capU = true, capV = true) => {
      path.moveTo(u.x, u.y); path.lineTo(v.x, v.y);
      const own = !!piLines && path === piLines.bb.thin;
      if (round || (path !== thin && !own)) return;
      const dv = sub(v, u), l2 = len(dv);
      if (l2 < 1e-9) return;
      const o = mul(dv, 1 / l2);
      const tp = own ? piLines!.bb.tips : tips;
      if (capU) endTip(tp, u, mul(o, -1), st.lineWidth / 2, tipR);
      if (capV) endTip(tp, v, o, st.lineWidth / 2, tipR);
    };
    // (an end exactly on an atom where other lines meet it is joined, not capped)
    const joinP = !round && this.joinsAt(doc, p).length > 1, joinQ = !round && this.joinsAt(doc, q).length > 1;
    const capOf = (x: Vec) => !((joinP && x.x === p.x && x.y === p.y) || (joinQ && x.x === q.x && x.y === q.y));
    const line = (path: Path2D, a: Vec, c: Vec, capA = capOf(a), capC = capOf(c)) => {
      if (!gaps.length) { seg(path, a, c, capA, capC); return; }
      const fa = along(a), fc = along(c);
      if (Math.abs(fc - fa) < 1e-6) {
        // across the bond (a hash): left out if it falls in a gap
        if (!gaps.some(([g0, g1]) => fa > g0 && fa < g1)) seg(path, a, c, capA, capC);
        return;
      }
      let from = 0;
      const at = (t: number) => add(a, mul(sub(c, a), t));
      // a scrap left between a gap and the bond's end (or between two gaps) would show as a dot
      const scrap = (2 * st.lineWidth) / (len(sub(c, a)) || 1);
      const piece = (t0: number, t1: number) => { if (t1 - t0 < scrap) return; seg(path, at(t0), at(t1), t0 > 0 || capA, t1 < 1 || capC); };
      // (in order of where each starts from a to c: for a line drawn backwards by where it ended, one gap inside another too)
      for (const [t0, t1] of gaps.map(([g0, g1]) => [(g0 - fa) / (fc - fa), (g1 - fa) / (fc - fa)].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0])) {
        if (t1 <= from || t0 >= 1) continue;
        if (t0 > from) piece(from, t0);
        from = Math.max(from, t1);
      }
      if (from < 1) piece(from, 1);
    };
    /** Is this point of the bond (a dot, the middle of a wave) in a gap where another bond crosses in front? */
    const inGap = (x: Vec) => gaps.length > 0 && ((g) => gaps.some(([g0, g1]) => g > g0 && g < g1))(along(x));
    // a wave from x to y about the bond, swinging to n: left out in a gap, and started again after it
    let pen: Vec | null = null;
    const wave = (x: Vec, m: Vec, y: Vec) => {
      if (inGap(mul(add(x, y), 0.5))) { pen = null; return; }
      if (pen !== x) thin.moveTo(x.x, x.y);
      thin.quadraticCurveTo(m.x, m.y, y.x, y.y);
      pen = y;
    };
    // the outline of a hollow wedge from a to c, in pieces where a bond crosses in front
    const hollow = (a: Vec, c: Vec, na: number, nc: number) => {
      const [a1, c1, c2, a2] = [add(a, mul(nrm, na)), add(c, mul(nrm, nc)), sub(c, mul(nrm, nc)), sub(a, mul(nrm, na))];
      if (gaps.length) { line(thin, a1, c1, true, true); line(thin, c1, c2, true, true); line(thin, c2, a2, true, true); line(thin, a2, a1, true, true); return; }
      thin.moveTo(a1.x, a1.y);
      for (const x of [c1, c2, a2]) thin.lineTo(x.x, x.y);
      thin.closePath();
    };
    // a line of a double or triple bond set off to one side can still run under a charge
    const offLine = (path: Path2D, a: Vec, c: Vec, capA = true, capC = true, extra = 0) => { const [u, v] = this.clearCharges(doc, p, q, a, c, extra); line(path, u, v, capA, capC); };
    // the mitres at this bond's joined ends that fall to it to fill
    // (a tiny bend through the atom, whose stroked mitre join fills the notch outside the turn)
    const bend = (at: Vec, [u1, u2]: [Vec, Vec]) => {
      const d = st.lineWidth * 0.05, a = add(at, mul(u1, d)), c = add(at, mul(u2, d));
      thin.moveTo(a.x, a.y); thin.lineTo(at.x, at.y); thin.lineTo(c.x, c.y);
    };
    if (joinP) for (const t of this.lineMitres(doc, p).get(b.id) ?? []) bend(p, t);
    if (joinQ) for (const t of this.lineMitres(doc, q).get(b.id) ?? []) bend(q, t);
    // a point of attachment: a wavy line across the end of the bond
    if (p.attach === 'Wavy') attachWave(thin, p, nrm, ds.labelSize * k, st.boldWidth);
    if (q.attach === 'Wavy') attachWave(thin, q, nrm, ds.labelSize * k, st.boldWidth);

    // a ring or allyl bonded to a metal as one: a plain line, and its stretch of the circle or arc
    const pi = this.bondInfo(doc, b).pi;
    if (pi) {
      line(thin, s, e);
      for (const x of pi) {
        if (x.arc) {
          thin.moveTo(x.arc.from.x, x.arc.from.y);
          thin.quadraticCurveTo(x.arc.ctrl.x, x.arc.ctrl.y, x.arc.to.x, x.arc.to.y);
          continue;
        }
        if (!x.circle) continue;
        const { center, radius, ellipse } = x.circle;
        if (ellipse) {
          ellipseArc(center, ellipse, p, q).forEach((pt, k) => (k ? thin.lineTo(pt.x, pt.y) : thin.moveTo(pt.x, pt.y)));
          continue;
        }
        const a1 = angleOf(sub(p, center)), a2 = angleOf(sub(q, center));
        let da = a2 - a1;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        thin.moveTo(center.x + Math.cos(a1) * radius, center.y + Math.sin(a1) * radius);
        thin.arc(center.x, center.y, radius, a1, a1 + da, da < 0);
      }
      return;
    }

    // ChemDraw's aromatic bond drawn as one line (no ring circle): drawn as the single bond would be
    if (b.order === 1.5 && b.plain && !b.circle) { this.bondPaths(doc, { ...b, order: 1, plain: undefined }, p, q, bb); return; }

    // an aromatic ring drawn with a circle: a plain line (or the bond's own look, a wedge or dashes,
    // as a single bond has it), and the stretch of each ring's circle that faces this bond
    if (b.order === 1.5 && b.circle) {
      if (circledLook(b)) this.bondPaths(doc, { ...b, order: 1, circle: undefined, plain: undefined }, p, q, bb);
      else line(b.display === 'bold' ? bold : thin, s, e);
      for (const { center, radius, ellipse } of this.bondInfo(doc, b).circles ?? []) {
        if (ellipse) {
          // a ring seen at an angle: its circle is an ellipse
          ellipseArc(center, ellipse, p, q).forEach((pt, k) => (k ? thin.lineTo(pt.x, pt.y) : thin.moveTo(pt.x, pt.y)));
          continue;
        }
        const a1 = angleOf(sub(p, center)), a2 = angleOf(sub(q, center));
        let da = a2 - a1;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const from = add(center, { x: Math.cos(a1) * radius, y: Math.sin(a1) * radius });
        thin.moveTo(from.x, from.y);
        thin.arc(center.x, center.y, radius, a1, a1 + da, da < 0);
      }
      return;
    }

    if (b.order === 4 && b.display !== 'dative') {
      // four lines, evenly spaced about the bond
      for (const k of [-1.5, -0.5, 0.5, 1.5]) offLine(thin, add(s, mul(nrm, gap * k)), add(e, mul(nrm, gap * k)));
      return;
    }

    if (b.order === 1 || b.order === PARTIAL || b.display === 'dative') {
      switch (b.display) {
        case 'solid': line(thin, s, e); break;
        case 'dative': {
          // a line with a filled head at the acceptor (a2)
          const hl = Math.min(l * 0.45, st.lineWidth * 8), hw = st.lineWidth * 2.2;
          const base = sub(e, mul(dir, hl));
          line(thin, s, add(base, mul(dir, hl * 0.3)));
          fills.moveTo(e.x, e.y);
          fills.lineTo(base.x + nrm.x * hw, base.y + nrm.y * hw);
          fills.lineTo(base.x - nrm.x * hw, base.y - nrm.y * hw);
          fills.closePath();
          break;
        }
        // a band (narrow at a1 and wide at a2 for a wedge), mitred into bold bands it meets
        case 'bold': if (!this.fillBand(doc, b, p, q, fills, gaps)) line(bold, s, e); break;
        case 'dash': {
          // as ChemDraw 25 draws a dashed bond: floor(length / 2.5 hash spacings) + 1 dashes, the
          // bond cut into equal dashes and gaps, starting and ending with a dash
          const n = Math.min(MAX_HASHES, Math.floor(l / (2.5 * st.hashSpacing)) + 1);
          if (n < 2) { line(thin, s, e); break; }
          const part = 1 / (2 * n - 1);
          for (let i = 0; i < n; i++) line(thin, add(s, mul(d, 2 * i * part)), add(s, mul(d, (2 * i + 1) * part)));
          break;
        }
        case 'wedge': this.fillBand(doc, b, p, q, fills, gaps); break;
        case 'hashWedge': {
          const w = wedgeWidth(st) / 2;
          // as ChemDraw 25 draws them: hashes a line width thick, the first at the narrow end and
          // the last at the wide end, as many as fit at the hash spacing, spread evenly between
          // An end at an atom with other bonds (and no label to stop at) stops a hash spacing short.
          const lw = st.lineWidth;
          const short = (at: Atom, end: Vec) => doc.degree(at.id) > 1 && len(sub(end, at)) < 1e-6 ? st.hashSpacing : 0;
          const h0 = Math.min(short(p, s), l / 3), h1 = Math.min(short(q, e), l / 3);
          const hl = l - h0 - h1, run = Math.max(0, hl - lw);
          const n = Math.min(MAX_HASHES, Math.max(2, Math.floor(run / st.hashSpacing) + 1));
          for (let i = 0; i < n; i++) {
            const t = (h0 + lw / 2 + (run * i) / (n - 1)) / l;
            const c = add(s, mul(d, t));
            if (gaps.length) { const g = along(c); if (gaps.some(([g0, g1]) => g > g0 && g < g1)) continue; }
            const hw = lw / 2 + (w - lw / 2) * t;
            line(thin, add(c, mul(nrm, hw)), sub(c, mul(nrm, hw)));
          }
          break;
        }
        case 'hash': {
          // as ChemDraw 25 draws it: like a hashed wedge's hashes (line-width thick, end to end,
          // a hash spacing short at an atom with other bonds), all a bold width across
          const w = st.boldWidth / 2, lw = st.lineWidth;
          const short = (at: Atom, end: Vec) => doc.degree(at.id) > 1 && len(sub(end, at)) < 1e-6 ? st.hashSpacing : 0;
          const h0 = Math.min(short(p, s), l / 3), h1 = Math.min(short(q, e), l / 3);
          const run = Math.max(0, l - h0 - h1 - lw);
          const n = Math.min(MAX_HASHES, Math.max(2, Math.floor(run / st.hashSpacing) + 1));
          for (let i = 0; i < n; i++) {
            const c = add(s, mul(d, (h0 + lw / 2 + (run * i) / (n - 1)) / l));
            if (gaps.length) { const g = along(c); if (gaps.some(([g0, g1]) => g > g0 && g < g1)) continue; }
            line(thin, add(c, mul(nrm, w)), sub(c, mul(nrm, w)));
          }
          break;
        }
        case 'ionic': {
          // dashed, as a dashed bond is (at least two dashes, so a short one never reads as a plain bond)
          const n = Math.min(MAX_HASHES, Math.max(2, Math.floor(l / (2.5 * st.hashSpacing)) + 1));
          const part = 1 / (2 * n - 1);
          for (let i = 0; i < n; i++) line(thin, add(s, mul(d, 2 * i * part)), add(s, mul(d, (2 * i + 1) * part)));
          break;
        }
        case 'hydrogen': {
          // round dots, a little over a line width across, spread evenly end to end
          const r = st.lineWidth * 0.7, step = st.lineWidth * 3;
          const n = Math.min(MAX_HASHES, Math.max(2, Math.floor(l / step) + 1));
          for (let i = 0; i < n; i++) {
            const c = add(s, mul(d, i / (n - 1)));
            if (inGap(c)) continue;
            fills.moveTo(c.x + r, c.y);
            fills.arc(c.x, c.y, r, 0, Math.PI * 2);
          }
          break;
        }
        case 'hollowWedge': {
          // the outline of a wedge, as ChemDraw 25 strokes it: a line width across at a1, a wedge's width at a2
          hollow(s, e, st.lineWidth / 2, wedgeWidth(st) / 2);
          break;
        }
        case 'wavyWedge': {
          // a wave that widens from nothing at a1 to a wedge's width at a2, kept clear of a2's label
          const he = wedgeWidth(st) / 2;
          const end = this.atomInfo(doc, q).boxes.length ? sub(e, mul(dir, Math.min(he + st.lineWidth, l * 0.3))) : e;
          const lw = len(sub(end, s));
          const waves = Math.min(MAX_HASHES, Math.max(3, Math.round(lw / (st.bondLength * 0.075))));
          const step = lw / waves;
          let at: Vec = s;
          for (let i = 0; i < waves; i++) {
            const c = add(s, mul(dir, step * (i + 1)));
            const amp = he * 2 * (i + 1) / waves;
            const m = add(add(s, mul(dir, step * (i + 0.5))), mul(nrm, (i % 2 ? -1 : 1) * amp));
            wave(at, m, c);
            at = c;
          }
          break;
        }
        case 'wavy': {
          const waves = Math.min(MAX_HASHES, Math.max(2, Math.round(l / (st.bondLength * 0.11))));
          const step = l / waves;
          const amp = st.bondLength * 0.07;
          let a: Vec = s;
          for (let i = 0; i < waves; i++) {
            const c = add(s, mul(dir, step * (i + 1)));
            const m = add(add(a, mul(dir, step / 2)), mul(nrm, (i % 2 ? -1 : 1) * amp * 2));
            wave(a, m, c);
            a = c;
          }
          break;
        }
      }
      return;
    }

    if (b.order === 3) {
      // (Triple ▸ Bold: the middle line is the bold one, as the main line of a bold double bond is)
      line(b.display === 'bold' ? bold : thin, s, e);
      // (a dashed third line is on the left of a1→a2 unless set to the right)
      const dash = b.line2 === 'dash' ? (b.dpos === 'right' ? 1 : -1) : 0;
      const third = (n: number, sg: number) => { const to = piLines && piLines.n >= n ? piLines.bb : bb; return dash === sg ? to.dashed : to.thin; };
      offLine(third(2, 1), add(s, mul(nrm, gap)), add(e, mul(nrm, gap)));
      offLine(third(1, -1), sub(s, mul(nrm, gap)), sub(e, mul(nrm, gap)));
      return;
    }

    // double or aromatic
    const info = this.bondInfo(doc, b);
    const two = b.order === 2 ? b.line2 : undefined;
    // (a π line coloured on its own is drawn into its own batch)
    const sb = piLines && piLines.n >= 1 && b.order === 2 ? piLines.bb : bb;
    const second = b.order === 1.5 || two === 'dash' ? sb.dashed : two === 'bold' ? sb.bold : sb.thin;
    const main = b.display === 'bold' ? bold : b.display === 'dash' ? dashed : thin;
    // the second line, or a hashed second line (ChemDraw's Display2 Hash): short strokes across it
    const secondLine = (a: Vec, c: Vec, capA = true, capC = true) => {
      const extra = two === 'bold' || two === 'hash' ? Math.max(0, (st.boldWidth - st.lineWidth) / 2) : 0;
      if (two !== 'hash') { offLine(second, a, c, capA, capC, extra); return; }
      const [u, v] = this.clearCharges(doc, p, q, a, c, extra);
      const run = len(sub(v, u)), w = st.boldWidth / 2;
      if (run < 1e-6) return;
      const n = Math.min(MAX_HASHES, Math.max(2, Math.floor(run / st.hashSpacing) + 1));
      for (let i = 0; i < n; i++) {
        const m = add(u, mul(sub(v, u), (st.lineWidth / 2 + (run - st.lineWidth) * i / (n - 1)) / run));
        line(sb.thin, add(m, mul(nrm, w)), sub(m, mul(nrm, w)), true, true);
      }
    };
    if (b.order === 2 && b.display === 'wavy') {
      // a wavy double bond is ChemDraw's either (crossed) double bond: two lines, each from one
      // atom's side to the other atom's other side, stopped at labels, and carried in to meet the
      // bonds beside them at a bare atom so they join with no gap
      const h = gap / 2;
      for (const sg of [1, -1]) {
        const [a, c] = this.cutAtLabels(doc, p, q, add(s, mul(nrm, h * sg)), sub(e, mul(nrm, h * sg)));
        const u = norm(sub(c, a));
        const a2 = this.meetNeighbour(doc, p, q, a, u), c2 = this.meetNeighbour(doc, q, p, c, mul(u, -1));
        offLine(thin, a2 ?? a, c2 ?? c, !a2, !c2);
      }
      return;
    }
    // One line of a centered wedged or hashed double or aromatic bond (a perspective ring's bond), from
    // a (at a1) to c, drawn as the single bond would be: a wedge (filled or hollow) narrow at a1,
    // hashes widening toward a2, or even hashes; in pieces where a bond crosses in front, and the hashes a hash
    // spacing short at an atom with other bonds and no label, as a single bond's are. False when
    // the bond is neither (or its hash spacing is no length: two plain lines then).
    const centredStereoLine = (a: Vec, c: Vec): boolean => {
      const dv = sub(c, a), lv = len(dv);
      if (lv < 1e-6 || (b.display !== 'wedge' && b.display !== 'hashWedge' && b.display !== 'hash' && b.display !== 'hollowWedge' && b.display !== 'wavyWedge')) return false;
      const lw = st.lineWidth, wide = wedgeWidth(st) / 2;
      if (b.display === 'wavyWedge') {
        // (a wave that widens from nothing at a1 to a wedge's width at a2, as the single bond's is: kept clear of
        // a2's label as that one is, and narrow enough that its swings stay off the plain line a gap away, a
        // quadratic curve reaching half its control point's offset)
        const dirv = mul(dv, 1 / lv);
        const run = this.atomInfo(doc, q).boxes.length ? lv - Math.min(wide + lw, lv * 0.3) : lv;
        const most = Math.min(wide * 2, Math.max(lw, 2 * (gap - lw * 1.5)));
        const waves = Math.min(MAX_HASHES, Math.max(3, Math.round(run / (st.bondLength * 0.075))));
        const step = run / waves;
        let at = a;
        for (let i = 0; i < waves; i++) {
          const to = add(a, mul(dirv, step * (i + 1)));
          const amp = most * (i + 1) / waves;
          const m = add(add(a, mul(dirv, step * (i + 0.5))), mul(nrm, (i % 2 ? -1 : 1) * amp));
          wave(at, m, to);
          at = to;
        }
        return true;
      }
      if (b.display === 'hollowWedge') {
        // (its outline, as the single bond's is stroked)
        hollow(a, c, lw / 2, wide);
        return true;
      }
      if (b.display === 'wedge') {
        // (the stretches of the line clear of the bonds crossing in front of it, as line() cuts them)
        const fa = along(a), fc = along(c);
        const spans: [number, number][] = [];
        let from = 0;
        if (Math.abs(fc - fa) > 1e-9) {
          for (const [g0, g1] of gaps.map(([x, y]) => [(x - fa) / (fc - fa), (y - fa) / (fc - fa)].sort((u, v) => u - v)).sort((u, v) => u[0] - v[0])) {
            if (g1 <= from || g0 >= 1) continue;
            if (g0 > from) spans.push([from, g0]);
            from = Math.max(from, g1);
          }
        }
        if (from < 1) spans.push([from, 1]);
        const at = (t: number, side: number) => add(add(a, mul(dv, t)), mul(nrm, side * (lw / 2 + (wide - lw / 2) * t)));
        for (const [t0, t1] of spans) {
          if (t1 - t0 < 1e-3) continue;
          const u = at(t0, 1), v = at(t1, 1), w2 = at(t1, -1), x = at(t0, -1);
          fills.moveTo(u.x, u.y); fills.lineTo(v.x, v.y); fills.lineTo(w2.x, w2.y); fills.lineTo(x.x, x.y); fills.closePath();
        }
        return true;
      }
      if (!(st.hashSpacing > 0)) return false;
      const short = (at: Atom, end: Vec) => doc.degree(at.id) > 1 && len(sub(end, at)) < 1e-6 ? st.hashSpacing : 0;
      const h0 = Math.min(short(p, s), lv / 3), h1 = Math.min(short(q, e), lv / 3);
      const run = Math.max(0, lv - h0 - h1 - lw);
      const n = Math.min(MAX_HASHES, Math.max(2, Math.floor(run / st.hashSpacing) + 1));
      for (let i = 0; i < n; i++) {
        const t = (h0 + lw / 2 + (run * i) / (n - 1)) / lv;
        const m = add(a, mul(dv, t));
        const hw = b.display === 'hash' ? st.boldWidth / 2 : lw / 2 + (wide - lw / 2) * t;
        // (a hash across the line: line() leaves it out where a bond crosses in front)
        line(thin, add(m, mul(nrm, hw)), sub(m, mul(nrm, hw)));
      }
      return true;
    };
    if (info.side === 0) {
      // Each line is carried in to meet the bond beside it at a bare atom (an exocyclic C=O on a
      // ring), so it joins that bond with no gap; that end is then covered by the bond, not capped.
      const h = gap / 2;
      for (const sg of [1, -1]) {
        const a = add(s, mul(nrm, h * sg)), c = add(e, mul(nrm, h * sg));
        const a2 = this.meetNeighbour(doc, p, q, a, dir), c2 = this.meetNeighbour(doc, q, p, c, mul(dir, -1));
        // (a wedged or hashed bond keeps its perspective cue when centered too: the first line drawn so)
        if (sg > 0 && centredStereoLine(a2 ?? a, c2 ?? c)) continue;
        if (sg > 0) offLine(main, a2 ?? a, c2 ?? c, !a2, !c2);
        else secondLine(a2 ?? a, c2 ?? c, !a2, !c2);
      }
      return;
    }
    // The main line runs atom to atom; the second line is inset on the chosen side.
    const off = mul(nrm, gap * info.side);
    const pLabelled = this.atomInfo(doc, p).boxes.length > 0;
    const qLabelled = this.atomInfo(doc, q).boxes.length > 0;
    // (as ChemDraw 25 draws it: back only as far as the bond beside it on that side, so a free end is full length)
    const t1 = pLabelled ? 0 : Math.min(gap * info.trim1, l * 0.3);
    const t2 = qLabelled ? 0 : Math.min(gap * info.trim2, l * 0.3);
    // a wedged or hashed main line (a perspective ring) is drawn as the single bond would be
    if (b.display === 'wedge') { if (!this.fillBand(doc, b, p, q, fills, gaps)) line(thin, s, e); }
    else if (b.display === 'hashWedge' || b.display === 'hash' || b.display === 'hollowWedge' || b.display === 'wavyWedge') this.bondPaths(doc, { ...b, order: 1 }, p, q, bb);
    else if (main !== bold || !this.fillBand(doc, b, p, q, fills)) line(main, s, e);
    secondLine(add(add(s, off), mul(dir, t1)), sub(add(e, off), mul(dir, t2)));
  }

  /** The line from a to c (one of a multiple bond's lines, off the atoms' centres) stopped where it meets p's and q's labels. */
  private cutAtLabels(doc: Doc, p: Atom, q: Atom, a: Vec, c: Vec): [Vec, Vec] {
    const ip = this.atomInfo(doc, p), iq = this.atomInfo(doc, q);
    // (bondEnds has cleared the letters beside the bond's middle; here only what this line itself would touch)
    const b = doc.bondBetween(p.id, q.id), half = doc.style.lineWidth * (b?.s ?? 1) / 2;
    const [t1, t2] = keepSome(inkCut(a, c, ip.allInk, labelMargin(ip, p, b), half), inkCut(c, a, iq.allInk, labelMargin(iq, q, b), half));
    const d = sub(c, a);
    return [add(a, mul(d, t1)), sub(c, mul(d, t2))];
  }

  /**
   * A ring-fusion H drawn on its carbon, as ChemDraw 25 draws its H-Dot and H-Dash (they follow the
   * line width, not the bold width): a filled dot on the atom, or two short bars under it, a line's
   * width off centre, and over it only when a bond runs straight down.
   */
  private drawHDot(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom): void {
    const lw = bondWidths(doc.style, { s: a.s } as Bond).lineWidth;
    ctx.save();
    ctx.fillStyle = a.color ?? '#000';
    ctx.beginPath();
    traceHDot(ctx, a.hDot === 'dot' ? 'dot' : 'dash', a, lw, hDotOver(doc, a));
    ctx.fill();
    ctx.restore();
  }

  /** A radical's dots that no symbol on the drawing shows (one read from a molfile or SMILES). */
  private drawRadicalDots(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom, info: AtomCache): void {
    const spots = radicalDotSpots(doc, a, info.layout?.boxes ?? [], doc.style.labelSize * (a.s ?? 1));
    if (!spots.length) return;
    ctx.save();
    ctx.fillStyle = a.color ?? '#000';
    ctx.beginPath();
    for (const p of spots) { ctx.moveTo(p.x + RADICAL_DOT, p.y); ctx.arc(p.x, p.y, RADICAL_DOT, 0, Math.PI * 2); }
    ctx.fill();
    ctx.restore();
  }

  /** A charge beside a carbon drawn without a label. Returns the font it leaves set. */
  private drawCarbonCharge(ctx: CanvasRenderingContext2D, doc: Doc, a: Atom): string {
    const { text: t, size, at } = carbonCharge(doc, a);
    const font = `${size}px ${FONT_STACK}`;
    ctx.font = font;
    ctx.fillStyle = a.color ?? '#000';
    const w = measureText(t, size);
    ctx.fillText(t, at.x - w / 2, at.y + size * 0.35);
    return font;
  }

  /**
   * The box of the charge sign an atom shows (beside a carbon, or in its label), so that it can
   * be picked up and moved; null when it shows none (no charge, or one drawn as a symbol).
   */
  chargeBox(doc: Doc, a: Atom): Rect | null {
    if (!a.charge || a.hideCharge) return null;
    const info = this.atomInfo(doc, a);
    // as drawStructures draws it: beside a carbon with no label shown, else in the label (a lone
    // CH3+, a carbon with an isotope or Show Carbon has one, with the charge laid out in it)
    if (!info.layout && a.z === 6) {
      const { size, at } = carbonCharge(doc, a);
      const h = size * 0.45;
      return { x1: at.x - h, y1: at.y - h, x2: at.x + h, y2: at.y + h };
    }
    return info.charge ? info.boxes[info.charge.index] ?? null : null;
  }

  private drawShape(ctx: CanvasRenderingContext2D, s: Shape, lw: number, labelSize = 10): void {
    const rot = shapeTurn(s);
    // (a design shape's outline is flipped where it is worked out: its text and shadow are not mirrored)
    const flip = s.kind === 'picture' && (s.flipH || s.flipV) && flipsFreely(s);
    if (!rot && !flip) { this.drawFlatShape(ctx, s, lw, labelSize); if (s.dotted) ctx.lineCap = 'butt'; return; }
    // a turned shape (Slides and Design): drawn level, turned about its middle; a flipped picture
    // mirrored about its middle before it is turned, as PowerPoint flips it
    ctx.save();
    const mid = shapeMid(s);
    if (rot) turnAt(ctx, mid, rot);
    if (flip) {
      ctx.translate(mid.x, mid.y);
      ctx.scale(s.flipH ? -1 : 1, s.flipV ? -1 : 1);
      ctx.translate(-mid.x, -mid.y);
    }
    this.drawFlatShape(ctx, s, lw, labelSize);
    ctx.restore();
  }

  private drawFlatShape(ctx: CanvasRenderingContext2D, s: Shape, lw: number, labelSize = 10): void {
    // corners as on a fresh tile, whatever was drawn before (Format > Order can put a shape after bonds)
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 10;
    const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2);
    const w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
    // (a design shape's outline, and any other's own width: a graphic's from a ChemDraw file, an outline's from a PowerPoint file, or one kept when the drawing style changed)
    const own = s.kind === 'geo' ? geoLineWidth(s, lw) : s.kind !== 'table' && s.kind !== 'ring' && s.kind !== 'picture' ? s.lineWidth : undefined;
    ctx.lineWidth = own ?? (s.bold ? lw * 2.5 : lw);
    const seeLine = s.kind === 'geo' || s.kind === 'rect' || s.kind === 'oval' || s.kind === 'line' ? lineClear(s) : 0;
    ctx.strokeStyle = seeLine ? withAlpha(s.color ?? '#000000', 1 - seeLine) : s.color ?? '#000';
    ctx.fillStyle = s.color ?? '#000';
    const dw = own ?? lw;
    // (dots are as wide as the line drawn, bold or not, or they would run together)
    ctx.setLineDash(s.dotted ? [0.01, ctx.lineWidth * 2.6] : s.dashed ? (s.hashSpacing ? hashDash(s.hashSpacing) : [dw * 3, dw * 3]) : []);
    if (s.dotted) ctx.lineCap = 'round';
    ctx.beginPath();
    switch (s.kind) {
      case 'picture': this.drawPicture(ctx, s, x, y, w, h); break;
      case 'table': {
        const ed = this.tableEdit?.id === s.id ? this.tableEdit : null;
        const t = ed?.table ?? s.table;
        if (t) drawTable(ctx, t, this.tableLayout(t), s.x1, s.y1, lw, s.color, ed?.part);
        break;
      }
      case 'line': ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); break;
      case 'geo': this.drawGeo(ctx, s, x, y, w, h, lw); break;
      case 'rect': {
        // ChemDraw's defaults: corners of six line widths, a light grey shadow of four
        // (never negative, whatever a file said: a canvas throws on a negative corner radius)
        const r = s.rounded ? Math.max(0, Math.min(s.radius ?? 6 * lw, w / 2, h / 2)) : 0;
        if (s.shadow) {
          // the shadow shows only where it sticks out, so anything under the box stays visible
          const d = boxShadow(s, lw);
          ctx.save();
          ctx.fillStyle = '#c0c0c0';
          ctx.beginPath();
          shadowBand(ctx, x, y, w, h, r, d);
          ctx.fill();
          ctx.restore();
          ctx.beginPath();
        }
        ctx.roundRect(x, y, w, h, r);
        this.fillAndOutline(ctx, r ? { ...s, radius: r } : s, x, y, w, h, s);
        if (s.picture) {
          ctx.fillStyle = '#eef1f5';
          ctx.fillRect(x, y, w, h);
          ctx.fillStyle = '#7d8794';
          ctx.font = `${Math.min(10, h * 0.3)}px ${FONT_STACK}`;
          ctx.fillText('picture', x + 2, y + Math.min(10, h * 0.3) + 1);
        }
        break;
      }
      case 'oval':
        if (s.shadow) {
          // as a box's: the oval moved down and to the right, showing only where it sticks out
          ctx.save();
          const edge = markEdge(ctx, false);
          ctx.fillStyle = '#c0c0c0';
          ctx.beginPath();
          ovalShadow(ctx, x + w / 2, y + h / 2, w / 2, h / 2, boxShadow(s, lw));
          ctx.fill();
          markEdge(ctx, edge);
          ctx.restore();
          ctx.beginPath();
        }
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        this.fillAndOutline(ctx, s, x, y, w, h);
        break;
      case 'ring': {
        // a ring's fill sits on its atoms, wherever they are now
        const pts = this.ringPoints(s);
        if (pts.length < 3) break;
        const L = this.ringDoc?.style.bondLength ?? 14.4;
        if (s.shadow) {
          // down and to the right unless set, as a highlight's shadow, showing only where it sticks out;
          // fused rings cast one round their outer edge, before any of their fills
          const group = this.ringShadows.get(s.id);
          if (!group) this.paintShadow(ctx, [pts], shadowLook(s, ringShadowSize(s, L)), true, s);
          else if (!this.shadowsCast.has(group)) {
            this.shadowsCast.add(group);
            this.paintShadow(ctx, group.map((r) => this.ringPoints(r)), shadowLook(s, ringShadowSize(s, L)), true, group);
          }
          ctx.beginPath();
        }
        ctx.moveTo(pts[0].x, pts[0].y);
        for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
        ctx.closePath();
        this.paintFill(ctx, { ...s, pattern: undefined }, x, y, w, h, [pts]);
        // the lines or dots run under the double bonds' inner lines (the bonds are drawn over
        // them), or keep clear of the bonds, the inner lines and the atom labels when asked
        if (s.pattern) {
          const doc = this.ringDoc;
          const labelled = pts.map((_, i) => { const a = doc?.atoms.get(s.ring?.[i] ?? -1); return !!a && !!doc && this.hasLabel(doc, a); });
          const area = s.patternClear ? insetPolygon(pts, L * 0.26) : cutCorners(insetPolygon(pts, L * 0.03), labelled, 0.4);
          this.paintFill(ctx, { ...s, filled: false }, x, y, w, h, [area], s);
        }
        break;
      }
      case 'symbol': {
        const cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2;
        const flag = s.symbol ? CHIRAL_FLAGS[s.symbol] : undefined;
        if (flag) {
          // a chiral flag: the word in a rounded box
          ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.2);
          ctx.stroke();
          const size = flagTextSize(s);
          ctx.font = `${size}px ${FONT_STACK}`;
          ctx.fillText(flag, cx - measureText(flag, size) / 2, cy + size * 0.32);
        } else if (s.symbol === 'CirclePlus' || s.symbol === 'CircleMinus') {
          // sized as ChemDraw 25 draws a sign this wide, in lines 0.8 of the line width
          const d = Math.min(w, h), lw = ctx.lineWidth, a = ((4 * d) / 9 + lw) / 2;
          ctx.lineWidth = 0.8 * lw;
          ctx.arc(cx, cy, (4 * d) / 9 + 0.4 * lw, 0, Math.PI * 2);
          ctx.moveTo(cx - a, cy); ctx.lineTo(cx + a, cy);
          if (s.symbol === 'CirclePlus') { ctx.moveTo(cx, cy - a); ctx.lineTo(cx, cy + a); }
          ctx.stroke();
          ctx.lineWidth = lw;
        } else if (s.symbol === 'Plus' || s.symbol === 'Minus') {
          const d = Math.min(w, h), lw = ctx.lineWidth, a = ((4 * d) / 9 + lw) / 2;
          ctx.lineWidth = 0.8 * lw;
          ctx.moveTo(cx - a, cy); ctx.lineTo(cx + a, cy);
          if (s.symbol === 'Plus') { ctx.moveTo(cx, cy - a); ctx.lineTo(cx, cy + a); }
          ctx.stroke();
          ctx.lineWidth = lw;
        } else if (s.symbol === 'LonePair') {
          // the two dots sit at the two ends, as big as ChemDraw 25 draws them for that distance
          const dot = (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * 2) / 9;
          ctx.arc(s.x1, s.y1, dot, 0, Math.PI * 2); ctx.moveTo(s.x2 + dot, s.y2); ctx.arc(s.x2, s.y2, dot, 0, Math.PI * 2); ctx.fill();
        } else if (s.symbol === 'Electron') {
          ctx.arc(s.x1, s.y1, 0.6, 0, Math.PI * 2); ctx.fill();
        } else if (s.symbol === 'RadicalCation' || s.symbol === 'RadicalAnion') {
          // the radical's dot at the first point, the charge's sign about the second (ChemDraw 25's sizes)
          const d = Math.hypot(s.x2 - s.x1, s.y2 - s.y1), lw = ctx.lineWidth, a = ((8 * d) / 9 + lw) / 2;
          ctx.lineWidth = 0.8 * lw;
          ctx.moveTo(s.x2 - a, s.y2); ctx.lineTo(s.x2 + a, s.y2);
          if (s.symbol === 'RadicalCation') { ctx.moveTo(s.x2, s.y2 - a); ctx.lineTo(s.x2, s.y2 + a); }
          ctx.stroke();
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.arc(s.x1, s.y1, (d * 2) / 9, 0, Math.PI * 2); ctx.fill();
        } else if (s.symbol === 'Dagger' || s.symbol === 'DoubleDagger') {
          // a stem and one or two bars, as ChemDraw 25 draws them for a sign this wide
          const d = Math.abs(s.x2 - s.x1), lw = ctx.lineWidth, up = (0.8 * d + lw) / 2, across = (0.4 * d + lw) / 2;
          ctx.lineWidth = 0.8 * lw;
          ctx.moveTo(cx, cy - up); ctx.lineTo(cx, cy + up);
          for (const k of s.symbol === 'Dagger' ? [-0.2] : [-0.2, 0.2]) { ctx.moveTo(cx - across, cy + k * d); ctx.lineTo(cx + across, cy + k * d); }
          ctx.stroke();
          ctx.lineWidth = lw;
        } else if (s.symbol === 'LonePairBar') {
          // a bar across a lone pair's two ends and a little past them, as ChemDraw 25 draws it
          const lw = ctx.lineWidth, k = 13 / 18;
          ctx.lineWidth = 0.8 * lw;
          ctx.moveTo(cx - (s.x2 - s.x1) * k, cy - (s.y2 - s.y1) * k); ctx.lineTo(cx + (s.x2 - s.x1) * k, cy + (s.y2 - s.y1) * k); ctx.stroke();
          ctx.lineWidth = lw;
        } else {
          ctx.arc(cx, cy, 0.6, 0, Math.PI * 2); ctx.fill();
        }
        break;
      }
      case 'bracket': {
        // A bracket runs from (x1,y1) to (x2,y2) and opens to the right of that direction.
        const p = { x: s.x1, y: s.y1 }, q = { x: s.x2, y: s.y2 };
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        if (l < 0.1) break;
        const trace = (steps: PathStep[]) => {
          for (const st of steps) {
            if (st[0] === 'M') ctx.moveTo(st[1].x, st[1].y);
            else if (st[0] === 'L') ctx.lineTo(st[1].x, st[1].y);
            else if (st[0] === 'Q') ctx.quadraticCurveTo(st[1].x, st[1].y, st[2].x, st[2].y);
            else ctx.arc(st[1].x, st[1].y, st[2], st[3], st[4], st[5]);
          }
        };
        trace(bracketPath(p, q, s.bracket));
        if (s.pair) {
          // the other half mirrors this one, a short distance away
          const n = perp(norm(sub(q, p)));
          const gap = l * 0.6;
          trace(bracketPath(add(q, mul(n, gap)), add(p, mul(n, gap)), s.bracket));
        }
        ctx.stroke();
        if (s.repeat) {
          // a repeat group's label (n, 3…) by the lower end, as ChemDraw puts it
          const look = s.repeatLook;
          const size = look?.size || 0.75 * labelSize;
          const pos = repeatLabelPlace(s, size, measureText(s.repeat, size));
          const face = look?.face ?? (/^\d+$/.test(s.repeat) ? 0 : 2);
          ctx.font = `${face & 2 ? 'italic ' : ''}${face & 1 ? 'bold ' : ''}${size}px ${FONT_STACK}`;
          if (look?.color) ctx.fillStyle = look.color;
          ctx.fillText(s.repeat, pos.x, pos.y);
        }
        break;
      }
    }
    ctx.setLineDash([]);
  }

  /** A picture, cropped as set, with its frame, corners and shadow; a grey box until its image has loaded. */
  private drawPicture(ctx: CanvasRenderingContext2D, s: Shape, x: number, y: number, w: number, h: number): void {
    const look = s.look;
    // a picture cut to a shape (Picture Format) has that shape's outline in place of rounded corners
    const cut = s.fx?.shape && shapeDef(s.fx.shape) ? s.fx.shape : null;
    const r = cut ? 0 : pictureRadius(look, w, h);
    const outline = (dx = 0, dy = 0) => {
      ctx.beginPath();
      if (!cut || !traceShape(ctx, cut, x + dx, y + dy, w, h)) ctx.roundRect(x + dx, y + dy, w, h, r);
    };
    const edge = () => {
      if (!look?.line) return;
      ctx.setLineDash([]);
      ctx.lineWidth = look.line;
      ctx.strokeStyle = look.lineColor ?? '#000000';
      outline();
      ctx.stroke();
    };
    if ('picture' in ctx) {
      // a vector picture has no blur: the shadow is a grey box, lighter when soft
      if (look?.shadow) {
        // (it falls down and to the right of the page however the picture is turned or flipped, as on screen: the turn and flip drawShape set are undone for the offset)
        const d = PICTURE_SHADOWS[look.shadow].off, a = -shapeTurn(s) * DEG, free = flipsFreely(s);
        const dx = (Math.cos(a) - Math.sin(a)) * d, dy = (Math.sin(a) + Math.cos(a)) * d;
        ctx.fillStyle = look.shadow === 'soft' ? '#c9c9c9' : '#8c8c8c';
        outline(free && s.flipH ? -dx : dx, free && s.flipV ? -dy : dy);
        ctx.fill();
      }
      // a chart or an equation drawn from its data at the size it has now, not its saved picture
      // stretched (that one is only made again when it is edited in its dialog: coordinators #874)
      const sink = ctx as unknown as PictureSink;
      // (not a cropped equation: a crop can't cut its text, so it keeps its picture, cropped)
      const own = !!(s.chart || (s.math && !s.crop)), from = sink.items.length;
      if (own && look?.shadow) {
        // as on screen: a white box over the shadow, so it doesn't show through
        ctx.fillStyle = '#ffffff';
        outline();
        ctx.fill();
      }
      if (s.chart) paintChartBox(ctx, s.chart, x, y, w, h);
      else if (own && s.math) paintShapeMath(ctx, s.math, x, y, w, h, measureText);
      // (rounded corners cut its shapes and lines; one with text or a picture past them, which can't be cut, goes in as its picture, cut round)
      let live = own;
      if (own && r) { outline(); live = sink.cutRound(from); }
      if (!live) {
        // (a picture whose effects hide part of it and can't be worked in now is left out, and counted, never given whole)
        const fresh = s.chart && s.src ? chartPictureAs(s.chart, Math.abs(w), Math.abs(h), s.src) : null;
        // (an equation in the shape its box has now, whole: its saved picture would be stretched to it; picture effects don't show on one, as on screen)
        const whole = s.math ? wholeSize(s) : null;
        const src = fresh ? fresh.src : whole ? shapeMathPicture(s.math!, measureText, whole) : fxSrcToShare(s);
        if (!src && s.src) {
          sink.missed = (sink.missed ?? 0) + 1;
          sink.missedAt?.push({ src: s.src, x, y, w, h });
        }
        sink.picture({ ...s, ...fresh, src, ...(whole ? { px: { w: Math.max(1, Math.round(whole.w)), h: Math.max(1, Math.round(whole.h)) } } : {}) }, r);
      }
      edge();
      return;
    }
    // (a picture with effects worked out at about the pixels it is drawn at here: screen, zoom, export)
    const tm = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    // (one whose effects hide part of it is never drawn whole: a gray box while its copy with them can't be made, as the vector path leaves it out)
    const img = s.src && !s.chart && !s.math ? fxCanvas(s, tm ? fxSideFor(w, h, Math.hypot(tm.a, tm.b), s.crop) : undefined) ?? (hidesPart(s.fx) ? null : imageFor(s.src)) : null;
    ctx.save();
    if (look?.shadow) {
      // canvas shadows ignore the zoom, so they are scaled by it here
      const sh = PICTURE_SHADOWS[look.shadow], m = ctx.getTransform(), k = Math.hypot(m.a, m.b) || 1;
      ctx.shadowColor = `rgba(0,0,0,${sh.alpha})`;
      ctx.shadowBlur = sh.blur * k;
      ctx.shadowOffsetX = ctx.shadowOffsetY = sh.off * k;
      if (r || !img) {
        // rounded corners clip the picture, which would clip its shadow too: the shadow is the box's
        ctx.fillStyle = '#ffffff';
        outline();
        ctx.fill();
        ctx.shadowColor = 'transparent';
      }
    }
    if (r) {
      outline();
      ctx.clip();
    }
    if (s.chart) {
      // a chart is drawn from its data, sharp at any zoom
      paintChartBox(ctx, s.chart, x, y, w, h);
    } else if (s.math) {
      // so is an equation, from its LaTeX
      // (a cropped one at its whole size, cut to the box)
      const c = s.crop ?? { l: 0, t: 0, r: 0, b: 0 }, fw = w / Math.max(1e-3, 1 - c.l - c.r), fh = h / Math.max(1e-3, 1 - c.t - c.b);
      if (s.crop) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); }
      paintShapeMath(ctx, s.math, x - c.l * fw, y - c.t * fh, fw, fh, measureText);
    } else if (!img) {
      ctx.fillStyle = '#eef1f5';
      outline();
      ctx.fill();
    } else {
      const c = s.crop ?? { l: 0, t: 0, r: 0, b: 0 };
      const iw = (img as HTMLImageElement).naturalWidth || img.width || s.px?.w || w, ih = (img as HTMLImageElement).naturalHeight || img.height || s.px?.h || h;
      const sx = c.l * iw, sy = c.t * ih, sw = Math.max(1e-3, (1 - c.l - c.r) * iw), sh = Math.max(1e-3, (1 - c.t - c.b) * ih);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    }
    ctx.restore();
    edge();
  }

  drawArrow(ctx: CanvasRenderingContext2D, r: Arrow, lw: number, doc?: Doc): void {
    ctx.strokeStyle = ctx.fillStyle = r.color ?? '#000';
    ctx.lineWidth = r.line === 'bold' ? r.boldWidth ?? lw * 2.5 : lw;
    ctx.lineCap = 'butt';
    // (set here, not left from whatever was drawn before: bonds leave it round, so an open head's
    // point would be sharp in one tile and round in the next)
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 10;
    const shaft = (tail: Vec, head: Vec, headStyle: Arrow['headStyle'], tailStyle: Arrow['headStyle']) => {
      const d = sub(head, tail);
      const l = len(d);
      if (l < 0.1) return;
      const bz = bezPoints(r);
      if (bz) { this.bezArrow(ctx, r, bz); return; }
      if (r.sweep) { this.arcArrow(ctx, r, tail, head); return; }
      const dir = mul(d, 1 / l);
      const hl = Math.min(r.headLength, l * 0.6);
      const into = (style: Arrow['headStyle']) => style === 'none' ? 0 : shaftInto(hl, r.headType, ctx.lineWidth, isHalf(style) ? r.headWidth : undefined, r.headCenter);
      const back = into(headStyle);
      const tback = into(tailStyle);
      ctx.setLineDash(shaftDash(r, lw));
      ctx.beginPath();
      const s = add(tail, mul(dir, tback)), e = sub(head, mul(dir, back));
      if (r.line === 'wavy') traceWave(ctx, [s, e], lw, waveRoom(r, lw));
      else { ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y); }
      ctx.stroke();
      ctx.setLineDash([]);
      // (a short arrow's heads are shortened as its shaft is, so they don't reach back past its tail)
      this.arrowHead(ctx, head, dir, headStyle, r, hl);
      this.arrowHead(ctx, tail, mul(dir, -1), tailStyle, r, hl);
    };
    if (isElbow(r)) {
      this.elbowArrow(ctx, r, lw, doc);
    } else if ((r.equilibrium || r.shaftSpacing) && isCurved(r)) {
      // bent: the two shafts run side by side along the curve
      if (len(sub(r.head, r.tail)) >= 0.1) {
        const path = pathPoints(r);
        if (r.equilibrium) {
          const half: Arrow = { ...r, headStyle: 'halfLeft', tailStyle: 'none', ellipse: undefined };
          this.bezArrow(ctx, half, besidePath(path, -shaftOffset(r)));
          this.bezArrow(ctx, half, besidePath(path, shaftOffset(r)).reverse());
        } else this.bentRetroArrow(ctx, r, lw, path);
      }
    } else if (r.equilibrium) {
      const d = norm(sub(r.head, r.tail));
      const off = mul(perp(d), -shaftOffset(r));
      shaft(add(r.tail, off), add(r.head, off), 'halfLeft', 'none');
      shaft(sub(r.head, off), sub(r.tail, off), 'halfLeft', 'none');
    } else if (r.shaftSpacing) {
      this.retroArrow(ctx, r, lw);
    } else {
      shaft(r.tail, r.head, r.headStyle, r.tailStyle);
    }
    const d = sub(r.head, r.tail);
    // the line as drawn: an elbow connector's legs, or a Bézier arrow's curve as short straight pieces
    // (so a cross or a dipole's stroke sits on the line, not on the straight chord from tail to head)
    // (only for an arrow with a cross or a dipole stroke: it is worked out on every paint)
    const marks = r.noGo || r.dipole;
    const elbowed = isElbow(r);
    const bz = marks && !elbowed && r.bez?.length ? bezPoints(r) : null;
    const route = !marks ? null : elbowed ? elbowRoute(r, doc && turnsIn(doc.shapes)) : bz ? sampleBez(bz) : null;
    const L = route ? polylineLength(route) : len(d);
    if (marks && L > 0.1) {
      // a point part way along (on the arc of a curved arrow) and the way the arrow runs there
      const arc = r.sweep && !route ? arcCenter(r.tail, r.head, r.sweep) : null;
      let u = mul(d, 1 / Math.max(len(d), 1e-9)), n = perp(u);
      const at = (t: number) => {
        if (route) { const q = polylineAt(route, t); u = q.dir; n = perp(u); return q.at; }
        if (!arc) return add(r.tail, mul(d, t));
        const ang = angleOf(sub(r.tail, arc.center)) + r.sweep * t;
        u = mul(fromAngle(ang + Math.PI / 2, 1), Math.sign(r.sweep)); n = perp(u);
        return add(arc.center, fromAngle(ang, arc.radius));
      };
      ctx.lineWidth = lw;
      ctx.setLineDash([]);
      ctx.beginPath();
      if (r.noGo) {
        // sized by the head's width, as ChemDraw 25 draws them
        const m = at(0.5);
        const k = r.headWidth * 2;
        if (r.noGoKind === 'hash') {
          // two parallel strokes slanted across the shaft
          const s = sub(mul(u, k / 2), mul(n, k));
          for (const o of [-k / 2, k / 2]) {
            const c = add(m, mul(u, o));
            ctx.moveTo(c.x - s.x, c.y - s.y); ctx.lineTo(c.x + s.x, c.y + s.y);
          }
        } else {
          const a = mul(add(u, n), k), b = mul(sub(u, n), k);
          ctx.moveTo(m.x - a.x, m.y - a.y); ctx.lineTo(m.x + a.x, m.y + a.y);
          ctx.moveTo(m.x - b.x, m.y - b.y); ctx.lineTo(m.x + b.x, m.y + b.y);
        }
      }
      if (r.dipole) {
        // the plus end: a stroke across the shaft, a head's half width in from the tail and as long as the head is wide (ChemDraw 25)
        const c = at(Math.min(0.5, r.headWidth / L));
        const h = r.headWidth;
        ctx.moveTo(c.x - n.x * h, c.y - n.y * h); ctx.lineTo(c.x + n.x * h, c.y + n.y * h);
      }
      ctx.stroke();
    }
  }

  /** An elbow connector: square bends, with its heads along its first and last legs. */
  private elbowArrow(ctx: CanvasRenderingContext2D, r: Arrow, lw: number, doc?: Doc): void {
    const pts = elbowRoute(r, doc && turnsIn(doc.shapes));
    if (pts.length < 2) return;
    const n = pts.length;
    const dirEnd = norm(sub(pts[n - 1], pts[n - 2])), dirStart = norm(sub(pts[0], pts[1]));
    const hl = r.headLength;
    const lastLen = len(sub(pts[n - 1], pts[n - 2])), firstLen = len(sub(pts[1], pts[0]));
    const e = r.headStyle === 'none' ? pts[n - 1] : sub(pts[n - 1], mul(dirEnd, Math.min(hl * 0.7, lastLen * 0.6)));
    const s0 = r.tailStyle === 'none' ? pts[0] : sub(pts[0], mul(dirStart, Math.min(hl * 0.7, firstLen * 0.6)));
    ctx.setLineDash(shaftDash(r, lw));
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    // (each leg its own waves, so the corners stay where they are)
    const legs = [s0, ...pts.slice(1, n - 1), e];
    if (r.line === 'wavy') for (let i = 1; i < legs.length; i++) traceWave(ctx, [legs[i - 1], legs[i]], lw);
    else legs.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    this.arrowHead(ctx, pts[n - 1], dirEnd, r.headStyle, r);
    this.arrowHead(ctx, pts[0], dirStart, r.tailStyle, r);
  }

  /** Two shafts ending in an open head (⇒), as used for retrosynthetic steps. */
  private retroArrow(ctx: CanvasRenderingContext2D, r: Arrow, lw: number): void {
    const d = sub(r.head, r.tail);
    const l = len(d);
    if (l < 0.1) return;
    const dir = mul(d, 1 / l);
    const n = perp(dir);
    const h = shaftOffset(r);
    const hl = Math.min(r.headLength, l * 0.6);
    // the head's arms reach past the shafts by the head width
    const hw = h + r.headWidth;
    const stop = sub(r.head, mul(dir, (hl * h) / hw));
    const base = sub(r.head, mul(dir, hl));
    ctx.setLineDash(shaftDash(r, lw));
    ctx.beginPath();
    for (const k of [h, -h]) {
      const from = add(r.tail, mul(n, k)), to = add(stop, mul(n, k));
      if (r.line === 'wavy') traceWave(ctx, [from, to], lw);
      else { ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(base.x + n.x * hw, base.y + n.y * hw);
    ctx.lineTo(r.head.x, r.head.y);
    ctx.lineTo(base.x - n.x * hw, base.y - n.y * hw);
    ctx.stroke();
  }

  /** A retrosynthetic arrow bent along `path`: its two shafts beside the curve, each to where it meets the open head. */
  private bentRetroArrow(ctx: CanvasRenderingContext2D, r: Arrow, lw: number, path: Vec[]): void {
    const h = shaftOffset(r), hw = h + r.headWidth;
    // the head points from where its base meets the curve to its tip, as on any curved arrow
    const t = bezHeadBack(path, r.headLength, false);
    const back = sub(r.head, bezPathAt(path, t));
    const dir = norm(back), hl = Math.min(r.headLength, len(back)), n = perp(dir);
    ctx.setLineDash(shaftDash(r, lw));
    ctx.beginPath();
    for (const k of [h, -h]) {
      const side = besidePath(path, k), m = (side.length - 1) / 3;
      // (more than 0 behind the head's arms, less past them)
      const behind = (u: number) => { const q = sub(r.head, bezPathAt(side, u)); return dot(q, dir) - (hl * Math.abs(dot(q, n))) / hw; };
      let lo = m, hi = m;
      while (lo > 0 && behind(lo) < 0) { hi = lo; lo = Math.max(0, lo - 0.25); }
      for (let i = 0; i < 20 && lo < hi; i++) { const mid = (lo + hi) / 2; if (behind(mid) < 0) hi = mid; else lo = mid; }
      const part = bezSlice(side, 0, lo);
      if (!part.length) continue;
      if (r.line === 'wavy') { traceWave(ctx, sampleBez(part, 24), lw); continue; }
      ctx.moveTo(part[0].x, part[0].y);
      for (let i = 1; i + 2 < part.length; i += 3) ctx.bezierCurveTo(part[i].x, part[i].y, part[i + 1].x, part[i + 1].y, part[i + 2].x, part[i + 2].y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    const base = sub(r.head, mul(dir, hl));
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(base.x + n.x * hw, base.y + n.y * hw);
    ctx.lineTo(r.head.x, r.head.y);
    ctx.lineTo(base.x - n.x * hw, base.y - n.y * hw);
    ctx.stroke();
  }

  private arcArrow(ctx: CanvasRenderingContext2D, r: Arrow, tail: Vec, head: Vec): void {
    // Circle through tail and head with the given sweep.
    const sweep = r.sweep;
    const { center, radius } = arcCenter(tail, head, sweep);
    const a0 = angleOf(sub(tail, center));
    const a1 = angleOf(sub(head, center));
    const s = Math.sign(sweep);
    // a head points from where its base meets the arc to its tip, so on a tight curl it sits
    // across the curve instead of sticking out along the last bit of it
    const back = arcHeadBack(r.headLength, radius, sweep, r.headCenter);
    const aim = (tip: Vec, a: number) => norm(sub(tip, add(center, fromAngle(a, radius))));
    const hDir = aim(head, a1 - s * back), tDir = aim(tail, a0 + s * back);
    // the line follows the arc to where the head starts, then runs straight along the head's
    // middle into it, so it can't show beside or past the head's point
    const into = (style: Arrow['headStyle']) => shaftInto(r.headLength, r.headType, ctx.lineWidth, isHalf(style) ? r.headWidth : undefined, r.headCenter);
    const hasHead = r.headStyle !== 'none', hasTail = r.tailStyle !== 'none';
    const start = hasTail ? sub(tail, mul(tDir, into(r.tailStyle))) : tail;
    const end = hasHead ? sub(head, mul(hDir, into(r.headStyle))) : head;
    ctx.lineJoin = 'round';
    ctx.setLineDash(shaftDash(r, ctx.lineWidth));
    ctx.beginPath();
    const from = a0 + (hasTail ? s * back : 0), to = a1 - (hasHead ? s * back : 0);
    // (along the sweep itself: the two angles can lie either side of the turn from 180° to −180°)
    const run = sweep - s * back * (+hasTail + +hasHead);
    if (r.line === 'wavy') traceWave(ctx, [start, ...Array.from({ length: 49 }, (_, i) => add(center, fromAngle(from + (run * i) / 48, radius))), end], ctx.lineWidth);
    else {
      ctx.moveTo(start.x, start.y);
      ctx.arc(center.x, center.y, radius, from, to, sweep < 0);
      ctx.lineTo(end.x, end.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    this.roundTail(ctx, r, hasTail, tail);
    this.arrowHead(ctx, head, hDir, r.headStyle, r);
    this.arrowHead(ctx, tail, tDir, r.tailStyle, r);
  }

  /**
   * An S-shaped arrow (Bézier curves). As on an arc, each head points from where its base meets
   * the curve to its tip, and the line runs along the curve to there and then straight into the
   * head, so it can't show past its point. `pts` is its path on the page (its own, or one of an
   * equilibrium arrow's two shafts).
   */
  private bezArrow(ctx: CanvasRenderingContext2D, r: Arrow, pts: Vec[]): void {
    const tail = pts[0], head = pts[pts.length - 1];
    const n = (pts.length - 1) / 3;
    const hasHead = r.headStyle !== 'none', hasTail = r.tailStyle !== 'none';
    // (a head with ChemDraw's notch points from the curve where its notch sits, as ChemDraw draws it)
    const reach = r.headLength * (r.headCenter ?? 0.8);
    const tH = hasHead ? bezHeadBack(pts, reach, false) : n;
    const tT = hasTail ? bezHeadBack(pts, reach, true) : 0;
    const hDir = norm(sub(head, bezPathAt(pts, tH))), tDir = norm(sub(tail, bezPathAt(pts, tT)));
    const into = (style: Arrow['headStyle']) => shaftInto(r.headLength, r.headType, ctx.lineWidth, isHalf(style) ? r.headWidth : undefined, r.headCenter);
    const start = hasTail ? sub(tail, mul(tDir, into(r.tailStyle))) : tail;
    const end = hasHead ? sub(head, mul(hDir, into(r.headStyle))) : head;
    const path = bezSlice(pts, tT, tH);
    ctx.lineJoin = 'round';
    ctx.setLineDash(shaftDash(r, ctx.lineWidth));
    ctx.beginPath();
    if (r.line === 'wavy') traceWave(ctx, [start, ...(path.length ? sampleBez(path, 24) : []), end], ctx.lineWidth, waveRoom(r, ctx.lineWidth));
    else {
      ctx.moveTo(start.x, start.y);
      if (path.length) {
        ctx.lineTo(path[0].x, path[0].y);
        for (let i = 1; i + 2 < path.length; i += 3) ctx.bezierCurveTo(path[i].x, path[i].y, path[i + 1].x, path[i + 1].y, path[i + 2].x, path[i + 2].y);
      }
      ctx.lineTo(end.x, end.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (r.ellipse) this.roundTail(ctx, r, hasTail, tail);
    this.arrowHead(ctx, head, hDir, r.headStyle, r);
    this.arrowHead(ctx, tail, tDir, r.tailStyle, r);
  }

  /** ChemDraw rounds the end of an arc arrow's line where it has no head (its tail, usually). */
  private roundTail(ctx: CanvasRenderingContext2D, r: Arrow, hasTail: boolean, at: Vec): void {
    if (hasTail || r.line === 'dashed') return;
    ctx.beginPath();
    ctx.arc(at.x, at.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  private arrowHead(ctx: CanvasRenderingContext2D, tip: Vec, dir: Vec, style: Arrow['headStyle'], r: Arrow, length = r.headLength): void {
    if (style === 'none') return;
    const hl = Math.min(r.headLength, length), hw = r.headWidth;
    const n = perp(dir);
    const base = sub(tip, mul(dir, hl));
    const c = r.headCenter ?? 0.75;
    const inner = sub(tip, mul(dir, hl * c));
    // ChemDraw's notched sides: curves from each barb, leaving it straight back and coming into the notch across the line
    const toNotch = (barb: Vec, side: number) => {
      if (r.headCenter === undefined) { ctx.lineTo(inner.x, inner.y); return; }
      const c2 = add(inner, mul(n, side * hw * c / 2));
      ctx.bezierCurveTo(barb.x, barb.y, c2.x, c2.y, inner.x, inner.y);
    };
    const fromNotch = (barb: Vec, side: number) => {
      if (r.headCenter === undefined) { ctx.lineTo(barb.x, barb.y); return; }
      const c1 = add(inner, mul(n, side * hw * c / 2));
      ctx.bezierCurveTo(c1.x, c1.y, barb.x, barb.y, barb.x, barb.y);
    };
    const left = add(base, mul(n, -hw)), right = add(base, mul(n, hw));
    const toLeft = style === 'full' || style === 'halfLeft', toRight = style === 'full' || style === 'halfRight';
    const half = toLeft !== toRight;
    ctx.beginPath();
    if (r.headType === 'angle') {
      // an open head: just the barbs. A half head is filled as one outline with the end of the
      // line, so the barb turns into the line with a sharp point and no notch.
      if (half) {
        const w = ctx.lineWidth / 2;
        const off = mul(n, toLeft ? w : -w), barb = toLeft ? left : right;
        const point = add(tip, off), back = mul(dir, Math.min(openHalfNotch(hl, hw, ctx.lineWidth) + ctx.lineWidth, hl));
        // the barb's outer edge runs to the point; its inner edge stops at the line's edge
        let bn = perp(norm(sub(point, barb)));
        if (dot(bn, off) > 0) bn = mul(bn, -1);
        const bo = add(barb, mul(bn, w)), bi = sub(barb, mul(bn, w)), along = sub(point, bo);
        const edge = sub(tip, off);
        const den = along.x * dir.y - along.y * dir.x;
        const t = Math.abs(den) > 1e-9 ? ((edge.x - bi.x) * dir.y - (edge.y - bi.y) * dir.x) / den : 1;
        const notch = add(bi, mul(along, t));
        [sub(point, back), point, bo, bi, notch, sub(edge, back)].forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        ctx.closePath();
        ctx.fill();
        return;
      }
      if (toLeft) { ctx.moveTo(left.x, left.y); ctx.lineTo(tip.x, tip.y); } else ctx.moveTo(tip.x, tip.y);
      if (toRight) ctx.lineTo(right.x, right.y);
      ctx.stroke();
      return;
    }
    if (half) {
      // a half head's straight side carries on the line's edge on the side without a barb, so
      // the line runs into it with no step
      const off = mul(n, ((toLeft ? 1 : -1) * ctx.lineWidth) / 2);
      const t = add(tip, off), i = add(inner, off), barb = toLeft ? left : right;
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(barb.x, barb.y);
      toNotch(barb, toLeft ? -1 : 1);
      ctx.lineTo(i.x, i.y);
      ctx.closePath();
      if (r.headType === 'hollow') ctx.stroke(); else ctx.fill();
      return;
    }
    ctx.moveTo(tip.x, tip.y);
    if (toLeft) { ctx.lineTo(left.x, left.y); toNotch(left, -1); } else ctx.lineTo(inner.x, inner.y);
    if (toRight) fromNotch(right, 1);
    ctx.closePath();
    if (r.headType === 'hollow') ctx.stroke(); else ctx.fill();
  }

  /** The faint dotted line under a text box read as chemistry (never printed or saved). */
  private drawChemMark(ctx: CanvasRenderingContext2D, r: Rect): void {
    ctx.save();
    ctx.strokeStyle = CHEM_MARK_COLOR;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 0.6;
    ctx.setLineDash([0.8, 1.6]);
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y2 - 0.4);
    ctx.lineTo(r.x2, r.y2 - 0.4);
    ctx.stroke();
    ctx.restore();
  }

  /** Only the lines of text whose ink can reach here are drawn (text not turned): for one paragraph of a long text box. */
  lineBand: { y1: number; y2: number } | null = null;

  drawCaption(ctx: CanvasRenderingContext2D, c: Caption): void {
    const band = this.lineBand;
    if (band && !c.rot) {
      const lay = this.captionLayout(c);
      // (a line's own height of room each way, for accents, shadows and glows)
      const lines = lay.lines.filter((l) => {
        const y = c.y + l.y, up = Math.max(l.ascent, l.above ?? 0), down = Math.max(l.descent, l.below ?? 0), room = up + down;
        return y - up - room <= band.y2 && y + down + room >= band.y1;
      });
      drawLayout(ctx, { ...lay, lines }, c.x, c.y);
      return;
    }
    if (!c.rot) { drawLayout(ctx, this.captionLayout(c), c.x, c.y); return; }
    ctx.save();
    turnAt(ctx, c, c.rot);
    drawLayout(ctx, this.captionLayout(c), c.x, c.y);
    ctx.restore();
  }

  /** Where every piece of a caption's text goes (cached per caption version). */
  captionLayout(c: Caption): TextLayout {
    let lay = this.capLayouts.get(c);
    if (!lay) {
      const base = this.baseOf(c);
      // (on a slide, lines spaced as PowerPoint spaces them)
      lay = layoutText({ ...(base ? { ...c, runs: applyBase(c.runs, base) } : c), ...this.slideLines() }, base?.size ?? this.captionSize, (t, s, family, style) => measureText(t, s, family, style));
      this.capLayouts.set(c, lay);
    }
    return lay;
  }

  /**
   * Highlighted atoms and bonds: broad bands under bonds and discs under atoms, or one smooth
   * band (see highlightPieces), in their colour, behind everything in the structure; with a
   * shadow, soft edges, a gradient, a texture, an outline or a glow when asked (highlight-fx.ts).
   * Each colour and look is filled at once, so overlaps don't show darker.
   */
  private drawHighlights(ctx: CanvasRenderingContext2D, doc: Doc, atoms: Iterable<Atom>, bonds: Iterable<Bond>, layer?: ReadonlySet<number>): void {
    const near = this.highlightGroups(doc, atoms, bonds);
    if (!near.size) return;
    const L = doc.style.bondLength;
    // a highlight with effects is worked out whole (its outline is the whole highlight's)
    let whole: Map<string, HighlightGroup> | null = null;
    const groups = [...near].map(([k, g]) => {
      if (!needsFx(g.style)) return g;
      whole ??= this.wholeHighlights(doc, layer);
      const got = whole.get(k) ?? g;
      // (kept as painted, for the repaint when part of it changes: see wholeFxRects)
      this.notePainted(doc, k, got, layer);
      return got;
    });
    const fill = (ps: Piece[], colour: string) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      tracePieces(ctx, ps);
      ctx.fill();
    };
    // the screen has a spare canvas to build effects on; pictures and copies get plain areas
    const screen = typeof ctx.createLinearGradient === 'function' && !!ctx.canvas;
    const fxs = groups.map((g) => (needsFx(g.style) ? this.highlightFx(doc, g) : null));
    ctx.save();
    ctx.setLineDash([]);
    // shadows first, so no highlight's shadow falls on another highlight
    groups.forEach((g, i) => {
      const fx = fxs[i];
      if (fx?.fx.shadow) this.paintFxLayer(ctx, doc, g, fx, fx.fx.shadow, screen);
      else if (!fx && g.style.shadow) {
        const a = (g.style.shadowAngle * Math.PI) / 180, d = g.style.shadowDistance * L * g.scale * g.style.size;
        fill(movePieces(this.highlightPieces(doc, g, 1, 0), Math.cos(a) * d, Math.sin(a) * d), withAlpha(g.style.shadowColour, g.style.shadowOpacity));
      }
    });
    groups.forEach((g, i) => {
      const fx = fxs[i];
      if (!fx) {
        const clear = g.style.transparency;
        fill(this.highlightPieces(doc, g, 1, 0), clear > 0 ? withAlpha(g.colour, 1 - clear) : g.colour);
        return;
      }
      if (fx.fx.body) this.paintFxLayer(ctx, doc, g, fx, fx.fx.body, screen);
      const pat = fx.fx.pattern;
      if (pat) {
        // the lines or dots line up on the page, so neighbouring highlights' textures match;
        // on screen they are cut to the highlight by clipping, elsewhere worked out inside it
        const region = screen ? null : regionOf(this.fxUnion(doc, g, fx));
        let marks: { lines: [Vec, Vec][] } | { dots: Vec[] };
        if (region) marks = patternMarks(pat, region);
        else {
          const b = piecesBox(fx.base);
          marks = patternMarks(pat, [[{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }]]);
          ctx.save();
          ctx.beginPath();
          tracePieces(ctx, fx.base);
          ctx.clip();
        }
        ctx.beginPath();
        if ('dots' in marks && pat.kind === 'dots') {
          for (const d of marks.dots) { ctx.moveTo(d.x + pat.r, d.y); ctx.arc(d.x, d.y, pat.r, 0, Math.PI * 2); ctx.closePath(); }
          ctx.fillStyle = pat.colour;
          ctx.fill();
        } else if ('lines' in marks && pat.kind === 'lines') {
          for (const [p, q] of marks.lines) { ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); }
          ctx.strokeStyle = pat.colour;
          ctx.lineWidth = pat.width;
          ctx.lineCap = 'butt';
          ctx.stroke();
        }
        if (!region) ctx.restore();
      }
      const o = fx.fx.outline;
      if (o) {
        ctx.strokeStyle = o.colour;
        ctx.lineWidth = o.width;
        ctx.lineCap = o.round ? 'round' : 'butt';
        ctx.lineJoin = 'round';
        ctx.setLineDash(o.dash);
        ctx.beginPath();
        traceRegion(ctx, regionOf(this.fxUnion(doc, g, fx)));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    ctx.restore();
  }

  /**
   * Paint one layer of a highlight's effects (its shadow, or its glow and fill). On screen each
   * step is drawn on a spare canvas over the last, after clearing what it covers, and the
   * result put on the page; elsewhere each step's ring is worked out as an area.
   */
  private paintFxLayer(ctx: CanvasRenderingContext2D, doc: Doc, g: HighlightGroup, fx: FxEntry, layer: FxLayer, screen: boolean): void {
    if (!screen) {
      const key = layer === fx.fx.shadow ? 'shadow' : 'body';
      const paints = (fx[key] ??= layerPaints(layer, (t, grow) => this.fxLevel(doc, g, fx, t, grow), regionOf(this.fxUnion(doc, g, fx))));
      markBands(ctx, true);
      for (const p of paints) {
        ctx.fillStyle = p.colour;
        ctx.beginPath();
        traceRegion(ctx, p.region);
        ctx.fill();
      }
      markBands(ctx, false);
      return;
    }
    const mv = layer.move ?? { x: 0, y: 0 };
    const steps = (fx.steps ??= new Map());
    const piecesAt = (t: number, grow: number) => {
      if (t === 1 && !grow) return fx.base;
      const k = `${t}|${grow}`;
      let ps = steps.get(k);
      if (!ps) steps.set(k, (ps = this.highlightPieces(doc, g, t, grow)));
      return ps;
    };
    const at = (st: FxStep) => { const ps = piecesAt(st.t, st.grow); return mv.x || mv.y ? movePieces(ps, mv.x, mv.y) : ps; };
    // only the part of the page the layer covers is cleared and copied
    const m = ctx.getTransform();
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const outer = at(layer.steps[0]), ob = piecesBox(outer);
    const corners = [[ob.x1, ob.y1], [ob.x2, ob.y1], [ob.x1, ob.y2], [ob.x2, ob.y2]].map(([x, y]) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }));
    const bx = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))) - 2), by = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))) - 2);
    const bx2 = Math.min(W, Math.ceil(Math.max(...corners.map((c) => c.x))) + 2), by2 = Math.min(H, Math.ceil(Math.max(...corners.map((c) => c.y))) + 2);
    if (bx2 <= bx || by2 <= by) return;
    const sc = this.fxScratch(W, H);
    if (!sc) return;
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.globalCompositeOperation = 'source-over';
    sc.clearRect(bx, by, bx2 - bx, by2 - by);
    sc.setTransform(m);
    const erase = () => {
      sc.globalCompositeOperation = 'destination-out';
      sc.fillStyle = '#000';
      sc.fill();
      sc.globalCompositeOperation = 'source-over';
    };
    for (const st of layer.steps) {
      sc.beginPath();
      tracePieces(sc, st === layer.steps[0] ? outer : at(st));
      if (st !== layer.steps[0]) erase();
      if (st.alpha <= 0.002) continue;
      if (typeof st.colour === 'string') sc.fillStyle = rgba(st.colour, st.alpha);
      else {
        // across the whole highlight at the gradient's angle, edge to edge
        const a = (st.colour.angle * Math.PI) / 180, d = { x: Math.cos(a), y: Math.sin(a) };
        const fb = piecesBox(fx.base);
        const c = { x: (fb.x1 + fb.x2) / 2 + mv.x, y: (fb.y1 + fb.y2) / 2 + mv.y };
        const half = (Math.abs(d.x) * (fb.x2 - fb.x1) + Math.abs(d.y) * (fb.y2 - fb.y1)) / 2;
        const grad = sc.createLinearGradient(c.x - d.x * half, c.y - d.y * half, c.x + d.x * half, c.y + d.y * half);
        grad.addColorStop(0, rgba(st.colour.from, st.alpha));
        grad.addColorStop(1, rgba(st.colour.to, st.alpha));
        sc.fillStyle = grad;
      }
      sc.fill();
    }
    if (layer.cut) {
      sc.beginPath();
      tracePieces(sc, fx.base);
      erase();
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sc.canvas, bx, by, bx2 - bx, by2 - by, bx, by, bx2 - bx, by2 - by);
    ctx.restore();
  }

  /** A spare canvas at least this big, for building highlight effects on. */
  private fxScratch(w: number, h: number): CanvasRenderingContext2D | null {
    if (!this.scratch || this.scratch.canvas.width < w || this.scratch.canvas.height < h) {
      const W = Math.max(w, this.scratch?.canvas.width ?? 0), H = Math.max(h, this.scratch?.canvas.height ?? 0);
      const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
      this.scratch = c.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    }
    return this.scratch;
  }
  private scratch: CanvasRenderingContext2D | null = null;

  /** The highlights on these atoms and bonds, by colour, look and size. */
  private highlightGroups(doc: Doc, atoms: Iterable<Atom>, bonds: Iterable<Bond>): Map<string, HighlightGroup> {
    const groups = new Map<string, HighlightGroup>();
    const of = (colour: string, hl: HighlightStyle | undefined, k: number) => {
      const style = fullStyle(hl);
      const key = colour + JSON.stringify(style) + k;
      let g = groups.get(key);
      if (!g) { g = { colour, style, scale: k, atoms: [], bonds: [], lit: [] }; groups.set(key, g); }
      return g;
    };
    for (const b of bonds) {
      if (!b.highlight) continue;
      const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
      if (!p || !q) continue;
      const g = of(b.highlight, b.hl, b.s ?? 1);
      // (a hapto bond drawn as a line to each atom: along those lines)
      pushAll(g.bonds, drawnLines(doc, b, p, q));
      g.lit.push(b);
    }
    // (nothing is drawn at the middle of a hapto ligand)
    for (const a of atoms) if (a.highlight && !a.multi) of(a.highlight, a.hl, a.s ?? 1).atoms.push(a);
    for (const g of groups.values()) if (g.style.centre) g.at = this.centredSpots(doc, g.lit, g.scale);
    return groups;
  }

  /**
   * Every highlight in the drawing, or only those on the structures of one layer (`layer`, when
   * objects are put in order: another layer's are painted with it), worked out once for each
   * change to the drawing.
   */
  private wholeHighlights(doc: Doc, layer?: ReadonlySet<number>): Map<string, HighlightGroup> {
    const got = layer ? this.layerCache.get(layer) : this.wholeCache.get(doc);
    if (got && got.version === doc.stamp && got.doc === doc) return got.groups;
    // (not the structures of a hidden figure or of a ChemDraw object hidden in PowerPoint, which aren't drawn)
    const shown = (id: number) => (!layer || layer.has(id)) && atomDrawn(doc, id);
    const all = !layer && ![...doc.atoms.keys()].some((id) => !shown(id));
    const groups = all ? this.highlightGroups(doc, doc.atoms.values(), doc.bonds.values())
      : this.highlightGroups(doc, [...(layer ?? doc.atoms.keys())].flatMap((id) => (shown(id) ? doc.atoms.get(id)! : [])), [...doc.bonds.values()].filter((b) => shown(b.a1) && shown(b.a2)));
    const e = { doc, version: doc.stamp, groups };
    if (layer) this.layerCache.set(layer, e);
    else this.wholeCache.set(doc, e);
    return groups;
  }
  private wholeCache = new WeakMap<Doc, { doc: Doc; version: string; groups: Map<string, HighlightGroup> }>();
  private layerCache = new WeakMap<ReadonlySet<number>, { doc: Doc; version: string; groups: Map<string, HighlightGroup> }>();

  /** A highlight's pieces at `t` times their size, widened by `grow`. */
  private highlightPieces(doc: Doc, g: HighlightGroup, t: number, grow: number): Piece[] {
    const L = doc.style.bondLength;
    const spot = (a: Atom): Vec => g.at?.get(a) ?? a;
    const atoms = g.atoms.map((a) => {
      let label: Rect | null = null;
      if (g.style.fit) {
        const bx = this.atomInfo(doc, a).boxes;
        if (bx.length) label = { x1: Math.min(...bx.map((b) => b.x1)), y1: Math.min(...bx.map((b) => b.y1)), x2: Math.max(...bx.map((b) => b.x2)), y2: Math.max(...bx.map((b) => b.y2)) };
      }
      return { at: spot(a), label };
    });
    const sz = highlightSizes(L * g.scale, g.style.size);
    return highlightPieces(g.at ? g.bonds.map(([p, q]) => [spot(p), spot(q)]) : g.bonds, atoms, { disc: sz.disc * t, band: sz.band * t }, g.style, 0.04 * L * g.style.size * t, grow);
  }

  /** A highlight's effects, worked out again only when it or its look changes. */
  private highlightFx(doc: Doc, g: HighlightGroup): FxEntry {
    // the whole drawing's highlights are worked out once for each change to it: the same group
    // again (another tile, another paint) has the same effects, with nothing to measure
    const mine = this.fxOfGroup.get(g);
    if (mine && mine.style === doc.style) return mine.e;
    const e = this.highlightFxFor(doc, g);
    this.fxOfGroup.set(g, { style: doc.style, e });
    return e;
  }
  private fxOfGroup = new WeakMap<HighlightGroup, { style: Doc['style']; e: FxEntry }>();

  private highlightFxFor(doc: Doc, g: HighlightGroup): FxEntry {
    const base = this.highlightPieces(doc, g, 1, 0);
    const key = g.colour + JSON.stringify(g.style) + g.scale + JSON.stringify(base);
    let e = this.fxCache.get(key);
    if (e) {
      // (most recently used last, so the oldest go first)
      this.fxCache.delete(key);
      this.fxCache.set(key, e);
      return e;
    }
    e = { base, fx: highlightFx(g.style, g.colour, doc.style.bondLength * g.scale * g.style.size), levels: new Map() };
    this.fxCache.set(key, e);
    if (this.fxCache.size > 64) this.fxCache.delete(this.fxCache.keys().next().value!);
    return e;
  }
  private fxCache = new Map<string, FxEntry>();

  /** A highlight's pieces at this size joined into one area (worked out once). */
  private fxLevel(doc: Doc, g: HighlightGroup, e: FxEntry, t: number, grow: number): ReturnType<typeof unionOf> {
    const k = `${t}|${grow}`;
    let mp = e.levels.get(k);
    if (!mp) e.levels.set(k, (mp = unionOf(t === 1 && !grow ? e.base : this.highlightPieces(doc, g, t, grow))));
    return mp;
  }
  private fxUnion(doc: Doc, g: HighlightGroup, e: FxEntry): ReturnType<typeof unionOf> { return this.fxLevel(doc, g, e, 1, 0); }


  /**
   * Where a highlight on these bonds runs when centred between double bonds' lines (see
   * centredSpots). A double bond's band moves half the gap toward its second line. A ring drawn
   * with its double bonds inside, all of it lit, has every bond's band moved half the gap in
   * (a bond shared by two such rings stays put). Other bonds stay on their own lines.
   */
  private centredSpots(doc: Doc, lit: Bond[], scale: number): Map<Vec, Vec> {
    const st = doc.style;
    const d = doubleBondGap({ ...st, bondLength: st.bondLength * scale }) / 2;
    const isLit = new Set(lit.map((b) => b.id));
    const bondBetween = (a: number, c: number) => (doc.adj.get(a) ?? []).find((id) => { const b = doc.bonds.get(id)!; return b.a1 === c || b.a2 === c; });
    const rings = new Map<string, number[]>();
    const shift = new Map<Bond, Vec>();
    for (const b of lit) {
      const { side } = this.bondInfo(doc, b);
      if (!side) continue;
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      const n = mul(perp(norm(sub(q, p))), side);
      shift.set(b, mul(n, d));
      const ring = doc.ringThroughBond(b.id);
      if (!ring || !ring.every((id, i) => { const x = bondBetween(id, ring[(i + 1) % ring.length]); return x !== undefined && isLit.has(x); })) continue;
      const c = mul(ring.map((id) => doc.atoms.get(id)!).reduce((s, a) => add(s, a), { x: 0, y: 0 }), 1 / ring.length);
      // the second line inside the ring
      if (dot(sub(c, p), n) > 0) rings.set([...ring].sort((x, y) => x - y).join(','), ring);
    }
    // the other bonds of those rings move in toward each ring's middle (not between two rings)
    const inner = new Map<Bond, Vec[]>();
    for (const ring of rings.values()) {
      const atoms = ring.map((id) => doc.atoms.get(id)!);
      const c = mul(atoms.reduce((s, a) => add(s, a), { x: 0, y: 0 }), 1 / atoms.length);
      ring.forEach((id, i) => {
        const b = doc.bonds.get(bondBetween(id, ring[(i + 1) % ring.length])!)!;
        if (shift.has(b)) return;
        const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
        let n = perp(norm(sub(q, p)));
        if (dot(sub(c, p), n) < 0) n = mul(n, -1);
        (inner.get(b) ?? inner.set(b, []).get(b)!).push(mul(n, d));
      });
    }
    for (const [b, vs] of inner) if (vs.length === 1) shift.set(b, vs[0]);
    return centredSpots(lit.map((b) => ({ p: doc.atoms.get(b.a1)!, q: doc.atoms.get(b.a2)!, shift: shift.get(b) ?? { x: 0, y: 0 } })));
  }

  /** Where a ring fill's corners are: on its atoms as they are now (as saved, when they are not in this drawing). */
  ringPoints(s: Shape): Vec[] {
    const doc = this.ringDoc;
    if (doc && s.ring?.every((id) => doc.atoms.has(id))) return s.ring.map((id) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; });
    return s.poly ?? [];
  }

  /** The drawing being drawn (ring fills sit on its atoms). */
  private ringDoc: Doc | null = null;
  /** Fused ring fills that cast one shadow (see ringShadowGroups), and those cast so far this drawing. */
  private ringShadows = new Map<number, Shape[]>();
  private shadowsCast = new Set<Shape[]>();

  /**
   * Fill the path just traced for a filled box or oval, and draw its outline: a fill colour of
   * its own gets the outline drawn round it in the line colour, and a pattern with no fill
   * keeps the outline.
   */
  private fillAndOutline(ctx: CanvasRenderingContext2D, s: Shape, x: number, y: number, w: number, h: number, key: Shape = s): void {
    if (!s.filled && !s.pattern) { ctx.stroke(); return; }
    this.paintFill(ctx, s, x, y, w, h, undefined, key);
    if (!s.filled || (s.fillColor && s.fillColor.toLowerCase() !== (s.color ?? '#000000').toLowerCase())) ctx.stroke();
  }

  /**
   * Fill the path just traced (it stays traced, for an outline after): evenly, with a light
   * tint (faded), shaded light to dark, or a gradient; then its pattern of lines or dots.
   */
  /** `key` is the shape as it is in the drawing (`s` may be a copy with a setting changed for drawing), which its pattern is kept by. */
  private paintFill(ctx: CanvasRenderingContext2D, s: Shape, x: number, y: number, w: number, h: number, polys?: Vec[][], key: Shape = s): void {
    const outline = () => (polys ??= shapePolygons(s));
    if (s.filled) {
      const clear = Math.max(0, Math.min(1, s.transparency ?? 0));
      const alpha = (col: string) => (clear ? withAlpha(col, 1 - clear) : col);
      const shade = fillShade(s);
      if (shade) {
        const { shaded, from, to, radial, angle, via, light, steps } = shade;
        // (where it runs, the same for the screen's gradient and for the bands that stand in for it)
        const box: GradientBox = { x, y, w, h };
        if (typeof ctx.createLinearGradient === 'function') {
          ctx.fillStyle = shadeGradient(ctx, shade, alpha, box);
          ctx.fill();
        } else {
          // pictures and copies: bands of colour, which every format can hold
          // (a translucent radial fill is drawn as separate rings, so the bands don't pile up at the middle)
          const bands: { poly: Vec[]; color: string; step: number; hole?: Vec[] }[] = radial ? radialBands(outline(), from, to, steps ?? 32, clear > 0, radialSpan(box, shaded, light), via) : gradientBands(outline(), angle, from, to, steps ?? 48, box);
          // (a band's pieces are filled together: an icon's holes run the other way round and stay clear)
          markBands(ctx, true, `${from};${to}`);
          for (let i = 0; i < bands.length;) {
            const { step, color } = bands[i], p = this.makePath();
            // (a band's pieces of every outline of the shape in one fill, so a hollow shape's hole stays empty)
            for (; i < bands.length && bands[i].step === step; i++) for (const part of bands[i].hole ? [bands[i].poly, bands[i].hole!] : [bands[i].poly]) {
              p.moveTo(part[0].x, part[0].y);
              for (const v of part.slice(1)) p.lineTo(v.x, v.y);
              p.closePath();
            }
            ctx.fillStyle = alpha(color);
            ctx.fill(p);
          }
          markBands(ctx, false);
        }
      } else {
        ctx.fillStyle = alpha(flatInk(s));
        ctx.fill();
      }
    }
    if (s.pattern) {
      const gap = patternSpacing(s);
      const clear = patternClear(s);
      const pc = clear ? withAlpha(patternInk(s), 1 - clear) : patternInk(s);
      // the dots or lines are worked out once for the shape as it is, not again for every tile it crosses
      // kept by the shape in the drawing, and worked out again when where it is drawn changes (a
      // ring's fill follows its atoms) or for another kind of path (a picture's, not the screen's)
      const sig = `${x},${y},${w},${h},${s.radius ?? ''}|${polys ? polys.map((q) => q.map((v) => `${v.x},${v.y}`).join(' ')).join('|') : ''}`;
      const path0 = this.makePath(), kind = (path0 as object).constructor;
      let cached = patternPaths.get(key);
      const fresh = !cached || cached.kind !== kind || cached.sig !== sig;
      if (fresh) patternPaths.set(key, (cached = { kind, sig, path: path0 }));
      const p = cached!.path;
      if (isDotPattern(s.pattern)) {
        const r = Math.max(0.25, gap * (s.pattern === 'dense-dots' ? 0.24 : 0.18));
        if (fresh) for (const d of dotCentres(outline(), gap)) { p.moveTo(d.x + r, d.y); p.arc(d.x, d.y, r, 0, Math.PI * 2); }
        ctx.save();
        ctx.fillStyle = pc;
        ctx.fill(p);
        ctx.restore();
      } else {
        if (fresh) for (const ang of patternAngles(s.pattern)) for (const [a, b] of hatchLines(outline(), ang, gap)) { p.moveTo(a.x, a.y); p.lineTo(b.x, b.y); }
        ctx.save();
        ctx.strokeStyle = pc;
        ctx.lineWidth = Math.max(0.25, Math.min(gap * 0.12, 0.5));
        ctx.setLineDash([]);
        ctx.lineCap = 'butt';
        ctx.stroke(p);
        ctx.restore();
      }
    }
  }

  /** Filled areas, each in its own colour. */
  private paintRegions(ctx: CanvasRenderingContext2D, paints: FxPaint[]): void {
    ctx.save();
    for (const p of paints) {
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      traceRegion(ctx, p.region);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Parts of a design shape's fill that shades from one colour to another, each at its share of the fill's own
   * strength (the rings of a soft edge, the strips of a reflection).
   */
  private paintShares(ctx: CanvasRenderingContext2D, s: Shape, shade: NonNullable<ReturnType<typeof fillShade>>, paints: FxPaint[], x: number, y: number, w: number, h: number): void {
    const solid = 1 - Math.max(0, Math.min(1, s.transparency ?? 0));
    const screen = typeof ctx.createLinearGradient === 'function', box: GradientBox = { x, y, w, h };
    ctx.save();
    if (screen) ctx.fillStyle = shadeGradient(ctx, shade, (c) => c, box);
    const a0 = ctx.globalAlpha;
    for (const p of paints) {
      const a = solid * (p.share ?? 1);
      if (screen) {
        ctx.globalAlpha = a0 * a;
        ctx.beginPath();
        traceRegion(ctx, p.region);
        ctx.fill();
      } else this.paintRegions(ctx, shadedPieces(p.region, box, shade, a >= 1).map((b) => ({ region: b.region, colour: a < 1 ? withAlpha(b.color, a) : b.color })));
    }
    ctx.restore();
  }

  /** Parts of a design shape's picture fill, each at its share (on screen only: a picture or copy has no clipping to an outline). */
  private paintPicShares(ctx: CanvasRenderingContext2D, s: Shape, paints: FxPaint[], body: GeoStep[], x: number, y: number, w: number, h: number): void {
    for (const p of paints) {
      ctx.save();
      ctx.beginPath();
      traceRegion(ctx, p.region);
      ctx.clip();
      ctx.globalAlpha *= p.share ?? 1;
      this.paintPicFill(ctx, s, body, x, y, w, h);
      ctx.restore();
    }
  }

  /**
   * A design shape filled with a picture, stretched to its box. On screen the picture is cut to
   * the outline; in pictures and copies it is cut to PowerPoint's shape of that name (a box for
   * a shape PowerPoint has no name for).
   */
  private paintPicFill(ctx: CanvasRenderingContext2D, s: Shape, body: GeoStep[], x: number, y: number, w: number, h: number): void {
    const f = s.picFill!;
    const clear = Math.max(0, Math.min(1, f.transparency ?? 0));
    const vector = 'picture' in ctx;
    const fx = vector ? picFillFx(s.geo, clear) : clear ? { alpha: clear } : undefined;
    const pic: Shape & FxPicture = { id: s.id, kind: 'picture', src: f.src, px: f.px, x1: x, y1: y, x2: x + w, y2: y + h, ...(fx ? { fx } : {}), ...(fx?.shape && (s.flipH || s.flipV) ? { cutFlip: { h: s.flipH, v: s.flipV } } : {}) };
    ctx.save();
    if (!vector) {
      ctx.beginPath();
      traceSteps(ctx, body);
      ctx.clip();
    }
    ctx.beginPath();
    this.drawPicture(ctx, pic, x, y, w, h);
    ctx.restore();
  }

  /** A ring fill's or design shape's shadow, worked out as areas (see shapeShadow). */
  /**
   * `owner` keeps the areas worked out (a dozen polygon clippings) for the next tile and paint:
   * kept by the look, and by the outline when it is given as points (a ring's follows its atoms);
   * an outline given as a function is the owner's own (one shape's, with its holes), which is
   * replaced when it changes.
   */
  private paintShadow(ctx: CanvasRenderingContext2D, polys: Vec[][] | (() => Vec[][]), look: ReturnType<typeof shadowLook>, cut: boolean, owner?: object): void {
    let paints: FxPaint[];
    const sig = `${JSON.stringify(look)}|${cut}|${typeof polys === 'function' ? '' : polys.map((q) => q.map((v) => `${v.x},${v.y}`).join(' ')).join('|')}`;
    const kept = owner ? shadowAreas.get(owner) : undefined;
    if (kept && kept.sig === sig) paints = kept.paints;
    else {
      paints = typeof polys === 'function' ? shapeShadow(polys(), look, cut) : shapeShadow(polys, look, cut, true);
      if (owner) shadowAreas.set(owner, { sig, paints });
    }
    ctx.save();
    for (const p of paints) {
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      traceRegion(ctx, p.region);
      ctx.fill();
    }
    ctx.restore();
  }

  /** A design shape: its shadow, fill and outline, its details, then its text. */
  private drawGeo(ctx: CanvasRenderingContext2D, s: Shape, x: number, y: number, w: number, h: number, lw: number): void {
    if (plainInk(s)) {
      const line = inkLine(s)!, clear = Math.max(0, Math.min(1, s.transparency ?? 0)), c = fillInk(s);
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.lineWidth = line.width;
      ctx.strokeStyle = clear ? withAlpha(c, 1 - clear) : c;
      ctx.beginPath();
      traceSteps(ctx, inkSteps(line.pts));
      ctx.stroke();
      ctx.restore();
      return;
    }
    const def = geoDef(s.geo);
    const out = shapeOutline(s, w, h);
    const body = moveSteps(out.body, x, y);
    const width = geoLineWidth(s, lw);
    // (an orbital's shadow and effects are not its phase)
    const edge = markEdge(ctx, false);
    if (s.shadow) {
      const d = s.shadowSize ?? Math.max(2, 0.04 * Math.min(w, h));
      const look = shadowLook(s, d);
      // a plain shadow is the outline moved; a blurred one, or one under a see-through fill, is worked out as areas
      if (!look.blur && (s.filled && !(s.transparency ?? 0))) {
        const a = (look.angle * Math.PI) / 180;
        ctx.save();
        ctx.fillStyle = withAlpha(look.colour, look.opacity);
        ctx.beginPath();
        traceSteps(ctx, moveSteps(body, Math.cos(a) * d, Math.sin(a) * d));
        ctx.fill();
        ctx.restore();
      } else this.paintShadow(ctx, () => shapePolygons(s), look, !s.filled || (s.transparency ?? 0) > 0, s);
      ctx.beginPath();
    }
    // Shape Effects: the reflection and glow under the shape, a soft-edged fill, a bevel over it
    let fx: ShapeFxPaints | null = null;
    if (hasShapeFx(s)) {
      const kept = geoFx.get(s);
      fx = kept?.width === width ? kept.fx : shapeFx(s, shapePolygons(s), flatInk(s), width);
      if (fx !== kept?.fx) geoFx.set(s, { width, fx });
      if (fx.mirror) {
        // the reflection of a gradient or a picture: the fill itself, upside down
        const { y: turn, paints } = fx.mirror, shade = fillShade(s);
        if (s.picFill && 'picture' in ctx) this.paintRegions(ctx, paints.map((p) => ({ region: p.region.map((r) => r.map((v) => ({ x: v.x, y: turn - v.y }))), colour: p.colour })));
        else {
          ctx.save();
          ctx.translate(0, turn);
          ctx.scale(1, -1);
          if (s.picFill) this.paintPicShares(ctx, s, paints, body, x, y, w, h);
          else if (shade) this.paintShares(ctx, s, shade, paints, x, y, w, h);
          ctx.restore();
        }
      }
      this.paintRegions(ctx, fx.under);
      ctx.beginPath();
    }
    if (!fx?.fill) markEdge(ctx, edge);
    traceSteps(ctx, body);
    if (s.picFill) {
      if (fx?.fill && !('picture' in ctx)) {
        // soft edges fade a picture fill too: the picture drawn in each ring of the fade, as see-through as the ring
        this.paintPicShares(ctx, s, fx.fill, body, x, y, w, h);
      } else this.paintPicFill(ctx, s, body, x, y, w, h);
      ctx.beginPath();
      traceSteps(ctx, body);
    } else if (fx?.fill) {
      // (each ring of a fill that shades from one colour to another has its own part of the shading)
      const shade = fillShade(s);
      if (shade) this.paintShares(ctx, s, shade, fx.fill, x, y, w, h);
      else this.paintRegions(ctx, fx.fill);
      ctx.beginPath();
      traceSteps(ctx, body);
    } else if (s.filled) {
      const c = fillInk(s);
      const clear = Math.max(0, Math.min(1, s.transparency ?? 0));
      if (s.fill) this.paintFill(ctx, { ...s, pattern: undefined }, x, y, w, h);
      else { ctx.fillStyle = clear ? withAlpha(c, 1 - clear) : c; ctx.fill(); }
    }
    if (s.pattern) this.paintFill(ctx, { ...s, filled: false }, x, y, w, h, undefined, s);
    markEdge(ctx, false);
    if (fx?.over.length) {
      this.paintRegions(ctx, fx.over);
      ctx.beginPath();
      traceSteps(ctx, body);
    }
    ctx.lineWidth = width;
    // glassware is drawn with round joins and ends (as PowerPoint gets it), so thick lines stay neat at the lips and tips
    const glass = def.group === 'Lab equipment', join = ctx.lineJoin, cap = ctx.lineCap;
    if (glass) { ctx.lineJoin = 'round'; ctx.lineCap = 'round'; }
    // soft edges soften the outline away too, where they fade a fill (a shape with no fill keeps its outline)
    // (in pictures and copies a picture fill isn't faded: its outline stays)
    const faded = !!s.softEdge && !!fx?.fill && !(s.picFill && 'picture' in ctx);
    if (width > 0 && !faded) ctx.stroke();
    if (out.lines && width > 0) {
      ctx.beginPath();
      traceSteps(ctx, moveSteps(out.lines, x, y));
      ctx.stroke();
    }
    if (glass) { ctx.lineJoin = join; ctx.lineCap = cap; }
    if (s.text && this.geoEdit !== s.id) {
      if (s.flipV) {
        // PowerPoint turns a vertically flipped shape's text upside down (a vertical flip is a
        // half turn and a horizontal flip, and text follows turns but not flips): lay it out as
        // for the half-turned shape and turn it about the shape's middle
        const g = this.geoText({ ...s, flipH: !s.flipH, flipV: false });
        if (g) {
          const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
          ctx.save();
          ctx.translate(mx, my); ctx.rotate(Math.PI); ctx.translate(-mx, -my);
          drawLayout(ctx, g.lay, g.x, g.y);
          ctx.restore();
        }
      } else {
        const g = this.geoText(s);
        if (g) drawLayout(ctx, g.lay, g.x, g.y);
      }
    } else if (s.holder && (this.screen || this.holderHints)) {
      // a Smart Scheme species waiting for its structure says how, on screen only, small
      const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
      const lay = layoutText({ runs: HOLDER_HINT.runs, justify: 'center', wrap: Math.max(4, x2 - x1 - 4) }, 0.62 * this.captionSize, (t, sz, family, style) => measureText(t, sz, family, style));
      const th = lay.box.y2 - lay.box.y1;
      if (th < y2 - y1) drawLayout(ctx, lay, x1 + 2, (y1 + y2) / 2 - th / 2 - lay.box.y1);
    }
  }

  /** The shape being typed into (its text is shown by the text editor, not here). */
  geoEdit: number | null = null;
  private geoLayouts = new WeakMap<object, { w: number; size: number; justify: string; lay: TextLayout }>();

  /** Where a design shape's text goes: the text laid out in the shape's text area, and its first baseline's start. */
  geoText(s: Shape, text = s.text): { lay: TextLayout; x: number; y: number; area: Rect } | null {
    if (!text) return null;
    const area = shapeTextArea(s, Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2));
    const w = Math.max(4, area.x2 - area.x1);
    const size = this.geoTextSize();
    const justify = s.textAlign ?? 'center';
    let c = this.geoLayouts.get(text);
    if (!c || c.w !== w || c.size !== size || c.justify !== justify) {
      const lay = layoutText({ runs: text.runs, paras: text.paras, justify, wrap: w, ...this.slideLines() }, size, (t, sz, family, style) => measureText(t, sz, family, style));
      c = { w, size, justify, lay };
      this.geoLayouts.set(text, c);
    }
    const th = c.lay.box.y2 - c.lay.box.y1;
    const v = s.textValign ?? 'middle';
    const top = v === 'top' ? area.y1 : v === 'bottom' ? area.y2 - th : (area.y1 + area.y2) / 2 - th / 2;
    return { lay: c.lay, x: area.x1, y: top - c.lay.box.y1, area };
  }

  /** Size of text in design shapes: the master's body text on slides and designs, else the caption size. */
  geoTextSize(): number {
    return this.textStyles?.body?.size ?? this.captionSize;
  }

  /** The area a table covers as it is drawn now (while it is typed into, its rows grow with the text). */
  tableBox(s: Shape): Rect {
    const t = this.tableEdit?.id === s.id ? this.tableEdit.table : s.table;
    if (!t) return { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 };
    const lay = this.tableLayout(t);
    return { x1: s.x1, y1: s.y1, x2: s.x1 + lay.width, y2: s.y1 + lay.height };
  }

  /** Where everything in a table goes (cached per table version). */
  tableLayout(t: TableData): TableLayout {
    let lay = this.tableLayouts.get(t);
    if (lay) this.tableLayouts.delete(t);
    else {
      lay = layoutTable(t, this.captionSize, (text, size, family, style) => measureText(text, size, family, style));
      let cells = t.rows.length * t.cols.length;
      for (const k of this.tableLayouts.keys()) cells += k.rows.length * k.cols.length || 1;
      for (const k of this.tableLayouts.keys()) {
        if (cells <= KEPT_CELLS) break;
        cells -= k.rows.length * k.cols.length;
        this.tableLayouts.delete(k);
      }
    }
    this.tableLayouts.set(t, lay);
    return lay;
  }

  /** Text on slides and designs (documents with a slide master's text styles) has its lines spaced as PowerPoint spaces them. */
  slideLines(): { single?: number } {
    return this.textStyles ? { single: PPT_SINGLE } : {};
  }

  /** The master formatting a placeholder's text takes. */
  baseOf(c: Caption): TextBase | undefined {
    return c.ph ? this.textStyles?.[c.ph] : this.capBase;
  }

  /** The drawing the labels and bonds kept are of. */
  private laidOut: Doc | null = null;

  /** Take the caption size and placeholder formatting from the document being drawn. */
  useStyle(doc: Doc): void {
    // (labels are kept by their atoms' numbers, which another drawing, or a copy made after an edit, has too)
    if (doc !== this.laidOut) {
      this.atomCache.clear(); this.bondCache.clear();
      this.laidOut = doc;
    }
    if (doc.style.labelFont !== this.labelFont) {
      this.labelFont = doc.style.labelFont;
      this.labelStack = /^arial$/i.test(this.labelFont.trim()) || !this.labelFont.trim() ? FONT_STACK : withStack(this.labelFont);
      this.atomCache.clear();
      this.dropAllTiles();
    }
    const capFont = captionBase(doc.style)?.font;
    if (doc.style.captionSize !== this.captionSize || capFont !== this.capBase?.font || doc.textStyles !== this.textStyles || this.textGen !== textGeneration) {
      this.captionSize = doc.style.captionSize;
      this.capBase = captionBase(doc.style);
      this.textStyles = doc.textStyles;
      this.textGen = textGeneration;
      this.capBoxes = new WeakMap();
      this.capTurned = new WeakMap();
      this.capLayouts = new WeakMap();
      this.tableLayouts = new Map();
      this.geoLayouts = new WeakMap();
    }
  }

  /**
   * Bounding box of a caption in document coordinates (a placeholder's whole box, at least).
   * Turned text: the box round it as it is turned.
   */
  captionBox(c: Caption): Rect {
    if (!c.rot) return this.captionFrame(c);
    let r = this.capTurned.get(c);
    if (!r) this.capTurned.set(c, (r = boxOf(turnedCorners(this.captionFrame(c), c, c.rot))));
    return r;
  }

  /** A caption's box before it is turned (the same as captionBox for text that isn't turned). */
  captionFrame(c: Caption): Rect {
    let r = this.capBoxes.get(c);
    if (r) return r;
    const b = this.captionLayout(c).box;
    r = { x1: c.x + b.x1, y1: c.y + b.y1, x2: c.x + b.x2, y2: c.y + b.y2 };
    if (c.ph && c.boxH) {
      const f = placeholderRect(c, this.baseOf(c));
      r = { x1: Math.min(r.x1, f.x1), y1: Math.min(r.y1, f.y1), x2: Math.max(r.x2, f.x2), y2: Math.max(r.y2, f.y2) };
    } else if (c.fit && c.boxH) {
      // a text box that doesn't grow with its text keeps its height
      const top = this.captionTop(c);
      r = { ...r, y1: Math.min(r.y1, top), y2: Math.max(r.y2, top + c.boxH) };
    }
    this.capBoxes.set(c, r);
    return r;
  }

  /** The top of a text box that keeps its height (not a placeholder), before it is turned. */
  captionTop(c: Caption): number {
    if (c.inBox) return c.y - c.inBox.dy;
    // (one from PowerPoint: where PowerPoint has the top of its text)
    if (c.pbox) return c.y - inBoxDy(c, { l: 0, t: 0, r: 0, b: 0 }, this.baseOf(c), this.captionSize);
    return c.y + this.captionLayout(c).box.y1;
  }

  /** Slide Master view: every placeholder's box is outlined on screen, as in PowerPoint. */
  outlinePlaceholders = false;

  private drawPhBox(ctx: CanvasRenderingContext2D, c: Caption): void {
    const f = c.refsBox ? this.captionFrame(c) : placeholderRect(c, this.baseOf(c));
    const lw = 1 / this.view.scale;
    ctx.save();
    if (c.rot) turnAt(ctx, c, c.rot);
    ctx.strokeStyle = '#a3a9b3';
    ctx.lineWidth = lw;
    ctx.setLineDash([4 * lw, 3 * lw]);
    ctx.strokeRect(f.x1, f.y1, f.x2 - f.x1, f.y2 - f.y1);
    ctx.restore();
  }

  /** An empty placeholder on screen: a dashed box with a prompt in grey. */
  private drawPrompt(ctx: CanvasRenderingContext2D, doc: Doc, c: Caption): void {
    const base = this.baseOf(c);
    const f = placeholderRect(c, base);
    const lw = 1 / this.view.scale;
    ctx.save();
    if (c.rot) turnAt(ctx, c, c.rot);
    ctx.strokeStyle = '#a3a9b3';
    ctx.lineWidth = lw;
    ctx.setLineDash([4 * lw, 3 * lw]);
    ctx.strokeRect(f.x1, f.y1, f.x2 - f.x1, f.y2 - f.y1);
    ctx.setLineDash([]);
    const { ink, words } = this.promptNow(doc, c);
    this.prompts.set(c, ink);
    if (ink) drawLayout(ctx, words(ink), c.x, c.y);
    ctx.restore();
  }

  /** The color each empty placeholder's words were last painted in ('' for none), so a change under them that changes it paints them again. */
  private prompts = new WeakMap<Caption, string>();

  /** An empty placeholder's words, and the color they show in now ('' when something put there covers them). */
  private promptNow(doc: Doc, c: Caption): { ink: string; words: (color: string) => ReturnType<typeof layoutText> } {
    const base = this.baseOf(c), text = PROMPTS[c.ph!];
    const words = (color: string) => layoutText({ runs: applyBase([{ text, color, bold: false }], base), justify: c.justify, wrap: c.wrap, paras: c.paras, ph: c.ph, dir: c.dir, ...this.slideLines() }, base?.size ?? this.captionSize, (t, s, family, style) => measureText(t, s, family, style));
    // (where the words are, a turned one's turned with it)
    const { x1, y1, x2, y2 } = words(PROMPT_INK).box;
    const at = [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }].map((p) => turnAbout({ x: c.x + p.x, y: c.y + p.y }, c, c.rot ?? 0));
    const box = { x1: Math.min(...at.map((p) => p.x)), y1: Math.min(...at.map((p) => p.y)), x2: Math.max(...at.map((p) => p.x)), y2: Math.max(...at.map((p) => p.y)) };
    return { ink: promptCovered(doc, box) ? '' : promptInk(doc, box, this.page?.fills?.() ?? [], this.page?.ground?.()), words };
  }

  // ------------------------------------------------------------------ overlay

  clearOverlay(): CanvasRenderingContext2D {
    const ctx = this.octx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const { scale, ox, oy } = this.view;
    ctx.setTransform(this.dpr * scale, 0, 0, this.dpr * scale, this.dpr * ox, this.dpr * oy);
    return ctx;
  }

  get overlayCtx(): CanvasRenderingContext2D { return this.octx; }
  get sceneCtx(): CanvasRenderingContext2D { return this.sctx; }

  /** Is this atom shown with a text label? */
  hasLabel(doc: Doc, a: Atom): boolean {
    return this.atomInfo(doc, a).boxes.length > 0;
  }

  isGeneric(a: Atom): boolean {
    return a.label !== null && isGenericLabel(a.label);
  }

}

/** Tile size in CSS pixels. */
const TILE = 256;
/**
 * A tile's side in CSS pixels: the nearest to TILE that is a whole number of the screen's pixels
 * (281 at 110%, not 281.6), so every tile starts and ends on a whole screen pixel, and is drawn
 * pixel for pixel, sharp and meeting its neighbours, at any browser zoom.
 */
const tileSide = (dpr: number) => Math.round(TILE * dpr) / dpr;
/** How long after a zoom step new tiles wait for another step (the stretched old ones show meanwhile). */
const ZOOM_REST_MS = 120;
const MAX_TILES = 600;
/** Memory the tiles may take, in bytes (600 tiles at standard resolution). */
const TILE_BYTES = 160 * 1024 * 1024;
/** Most hashes or waves drawn on one bond (a hash spacing near 0 would otherwise draw for ever). */
const MAX_HASHES = 400;
/**
 * A shape's or arrow's dash from its hash spacing, never under 0.1 pt (as a CDXML file's is read):
 * a damaged 1e-13 from a native file, the clipboard or a .pptx would dash a line into billions of
 * pieces on screen (coordinators #805).
 */
const hashDash = (g: number): number[] => { const d = Math.max(0.1, g); return [d, d]; };

interface Tile {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  tx: number;
  ty: number;
  /** Part changed since it was painted (drawing units), painted again before it is next shown. */
  patch: Rect | null;
}

/** One colour and look of highlight: its atoms and bonds (with where each atom's highlight runs, when centred on double bonds). */
/** A highlight's effects as worked out: its pieces as drawn, what it draws, and (made when first needed) its joined areas and plain-area paints. */
type FxEntry = { base: Piece[]; fx: HighlightFx; levels: Map<string, ReturnType<typeof unionOf>>; shadow?: FxPaint[]; body?: FxPaint[]; /** The pieces of each step of a glow or shadow, by size and widening (worked out once). */ steps?: Map<string, Piece[]> };

/** The box round some pieces. */
function piecesBox(ps: Piece[]): Rect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const take = (x: number, y: number, r = 0) => { x1 = Math.min(x1, x - r); y1 = Math.min(y1, y - r); x2 = Math.max(x2, x + r); y2 = Math.max(y2, y + r); };
  for (const p of ps) {
    if (p.kind === 'disc') take(p.c.x, p.c.y, p.r);
    else if (p.kind === 'band') { take(p.p.x, p.p.y, p.r); take(p.q.x, p.q.y, p.r); } else for (const v of p.pts) take(v.x, v.y);
  }
  return { x1, y1, x2, y2 };
}

/** Trace an area's outlines into a path. */
function traceRegion(ctx: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void }, r: Region): void {
  for (const ring of r) {
    if (ring.length < 3) continue;
    ctx.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
    ctx.closePath();
  }
}

type HighlightGroup = { colour: string; style: Required<HighlightStyle>; scale: number; atoms: Atom[]; bonds: [Atom, Atom][]; lit: Bond[]; at?: Map<Vec, Vec> };

/** The atoms a highlight covers, and the ends of its bonds. */
function groupIds(g: HighlightGroup): number[] {
  return [...g.atoms.map((a) => a.id), ...g.lit.flatMap((b) => [b.a1, b.a2]), ...g.bonds.flatMap(([p, q]) => [p.id, q.id])];
}

/**
 * The part of an oval's shadow that sticks out below and to the right: the oval (centre cx, cy,
 * half-axes rx, ry) shifted by `d`, minus the oval itself.
 */
function ovalShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, d: number): void {
  if (rx <= 0 || ry <= 0 || d <= 0) return;
  // worked out on the unit circle, where the shift is v; the angles carry over to the oval
  const v = { x: d / rx, y: d / ry }, lv = Math.hypot(v.x, v.y);
  if (lv >= 2) { ctx.ellipse(cx + d, cy + d, rx, ry, 0, 0, Math.PI * 2); return; }
  const a = Math.atan2(v.y, v.x), h = Math.sqrt(1 - (lv * lv) / 4);
  // where the two outlines cross, seen from the moved oval's middle (b) and the oval's own (g)
  const b = Math.atan2(h, -lv / 2), g = Math.atan2(h, lv / 2);
  ctx.moveTo(cx + d + rx * Math.cos(a + b), cy + d + ry * Math.sin(a + b));
  ctx.ellipse(cx + d, cy + d, rx, ry, 0, a + b, a - b, true);
  ctx.ellipse(cx, cy, rx, ry, 0, a - g, a + g, false);
  ctx.closePath();
}

/**
 * The part of a box's shadow that sticks out below and to the right: the box shifted by `d`,
 * minus the box itself (corners of radius `r`).
 */
function shadowBand(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, d: number): void {
  if (d <= 0) return;
  // (a shadow as far off as the box is wide or high: the moved box doesn't meet the box, and shows whole)
  if (d >= Math.min(w, h)) { ctx.roundRect(x + d, y + d, w, h, r); return; }
  // (nearly so: the moved box's far corner is past where the box's round corners begin, so the outline
  // below would cross itself; drawn in pieces instead)
  if (d + r > Math.min(w, h)) {
    traceRegion(ctx, shadowPieces(shapePolygons({ id: 0, kind: 'rect', x1: x, y1: y, x2: x + w, y2: y + h, rounded: true, radius: r })[0], d, d));
    return;
  }
  const R = x + w, B = y + h;
  if (r >= d && r > 0) {
    // the two rounded outlines cross near the top-right and bottom-left corners
    const t = Math.sqrt(r * r - (d * d) / 2) / Math.SQRT2;
    const c1 = { x: R - r, y: y + r }, c3 = { x: x + r, y: B - r };
    const i1 = { x: c1.x + d / 2 + t, y: c1.y + d / 2 - t }, i2 = { x: c3.x + d / 2 - t, y: c3.y + d / 2 + t };
    const ang = (p: Vec, c: Vec) => Math.atan2(p.y - c.y, p.x - c.x);
    ctx.moveTo(i1.x, i1.y);
    ctx.arc(c1.x + d, c1.y + d, r, ang(i1, { x: c1.x + d, y: c1.y + d }), 0);
    ctx.lineTo(R + d, B - r + d);
    ctx.arc(R - r + d, B - r + d, r, 0, Math.PI / 2);
    ctx.lineTo(c3.x + d, B + d);
    ctx.arc(c3.x + d, c3.y + d, r, Math.PI / 2, ang(i2, { x: c3.x + d, y: c3.y + d }));
    ctx.arc(c3.x, c3.y, r, ang(i2, c3), Math.PI / 2, true);
    ctx.lineTo(R - r, B);
    ctx.arc(R - r, B - r, r, Math.PI / 2, 0, true);
    ctx.lineTo(R, y + r);
    ctx.arc(c1.x, c1.y, r, 0, ang(i1, c1), true);
  } else {
    ctx.moveTo(R, y + d);
    ctx.lineTo(R + d - r, y + d);
    ctx.arc(R + d - r, y + d + r, r, -Math.PI / 2, 0);
    ctx.lineTo(R + d, B + d - r);
    ctx.arc(R + d - r, B + d - r, r, 0, Math.PI / 2);
    ctx.lineTo(x + d + r, B + d);
    ctx.arc(x + d + r, B + d - r, r, Math.PI / 2, Math.PI);
    ctx.lineTo(x + d, B);
    ctx.lineTo(R - r, B);
    ctx.arc(R - r, B - r, r, Math.PI / 2, 0, true);
  }
  ctx.closePath();
}

/** Whether an aromatic bond of a ring drawn with a circle has a look of its own (a wedge, hashes, dashes), not a plain or bold line. */
const circledLook = (b: Bond): boolean => !!b.display && b.display !== 'solid' && b.display !== 'bold';

/** `tips`: the part-round tips of square-ended thin lines (see endTip). */
interface BondBatch { thin: Path2D; bold: Path2D; dashed: Path2D; fills: Path2D; tips: Path2D }
/** A multiple bond's π lines drawn into a batch of their own: how many (from the outermost). */
interface PiLines { bb: BondBatch; n: number }

function newBatch(mk: () => Path2D): BondBatch {
  return { thin: mk(), bold: mk(), dashed: mk(), fills: mk(), tips: mk() };
}

/** The wavy line marking a point of attachment, centred on `at` and running along `across`. */
export function attachWave(path: Path2D, at: Vec, across: Vec, labelSize: number, boldWidth: number): void {
  // (measured from ChemDraw 25's pictures: the waves are a quarter of the bold width high and
  // half of it long, and the line runs about 1.5 label sizes plus 3 points)
  const amp = boldWidth / 4, pitch = boldWidth / 2;
  const { waves, half } = attachWaveSize(labelSize, boldWidth), step = pitch;
  const dir = { x: -across.y, y: across.x };
  const s = { x: at.x - across.x * half, y: at.y - across.y * half };
  path.moveTo(s.x, s.y);
  for (let i = 0; i < waves; i++) {
    const c = { x: s.x + across.x * step * (i + 1), y: s.y + across.y * step * (i + 1) };
    const sgn = i % 2 ? -1 : 1;
    const m = { x: s.x + across.x * step * (i + 0.5) + dir.x * amp * 2 * sgn, y: s.y + across.y * step * (i + 0.5) + dir.y * amp * 2 * sgn };
    path.quadraticCurveTo(m.x, m.y, c.x, c.y);
  }
}

const WARN_COLOR = '#e0141e';

/** The looks a warning's mark can take (Settings ▸ Preferences). */
export const WARN_LOOKS = ['box', 'soft', 'circle', 'dashed', 'corners'] as const;
export type WarnLook = (typeof WARN_LOOKS)[number];
const CHEM_MARK_COLOR = '#1f8a7a';


interface RingBeside { size: number; doubles: number }

/** A colour with some see-through: "#rrggbb" and opacity 0–1 as rgba(). */
function withAlpha(c: string, a: number): string {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : c);
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${+a.toFixed(3)})` : c;
}


/** Turn what is drawn next `deg` degrees clockwise about a point (between save and restore). */
export function turnAt(ctx: CanvasRenderingContext2D, at: Vec, deg: number): void {
  ctx.translate(at.x, at.y);
  ctx.rotate(deg * DEG);
  ctx.translate(-at.x, -at.y);
}


/**
 * A wavy arrow's shaft added to the current path: waves along the line through `pts`, in proportion to the
 * line's width `lw` as a wavy bond's are, starting and ending on the line so the head sits on its end. `crest`: the
 * highest a wave may reach (waveRoom).
 */
function traceWave(ctx: Pick<CanvasRenderingContext2D, 'moveTo' | 'quadraticCurveTo'>, pts: Vec[], lw: number, crest = Infinity): void {
  const total = polylineLength(pts);
  if (total < 1e-6) return;
  const waves = Math.min(MAX_HASHES, Math.max(2, Math.round(total / (lw * 3.5)))), half = total / waves / 2;
  // (lower on a line too short for whole waves)
  const high = Math.min(lw * 4, half * 2.5, crest * 2);
  // (walked once along the line: every other stop is a wave's middle)
  let i = 1, gone = 0;
  const next = (want: number): { at: Vec; n: Vec } => {
    while (i < pts.length - 1 && want > gone + dist(pts[i - 1], pts[i])) { gone += dist(pts[i - 1], pts[i]); i++; } // bounded: by the points of the line
    const l = dist(pts[i - 1], pts[i]), dir = l > 1e-9 ? mul(sub(pts[i], pts[i - 1]), 1 / l) : { x: 0, y: 0 };
    return { at: add(pts[i - 1], mul(dir, Math.min(l, want - gone))), n: perp(dir) };
  };
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let w = 0; w < waves; w++) { // bounded: at most MAX_HASHES waves
    const mid = next((2 * w + 1) * half), end = next((2 * w + 2) * half);
    const c = add(mid.at, mul(mid.n, (w % 2 ? -1 : 1) * high));
    ctx.quadraticCurveTo(c.x, c.y, end.at.x, end.at.y);
  }
}

/** An arrow's dashes, the same on a straight, bent, curved or double shaft: its own spacing, else by the width of its line. */
const shaftDash = (r: Pick<Arrow, 'line' | 'hashSpacing'>, lw: number): number[] => (r.line !== 'dashed' ? [] : r.hashSpacing ? hashDash(r.hashSpacing) : [lw * 4, lw * 3]);

const isHalf = (style: Arrow['headStyle']): boolean => style === 'halfLeft' || style === 'halfRight';

/**
 * How far before a head's point its arrow's line stops: inside a filled or outlined head (so the
 * line's square end can't show past the point), and just short of the point for an open head,
 * whose two barbs meet there.
 */
export function shaftInto(headLength: number, headType: Arrow['headType'], lineWidth: number, halfWidth?: number, center = 0.75): number {
  // into a solid head, up to just short of its notch
  if (headType !== 'angle') return headLength * Math.min(0.7, center * 0.95);
  // an open half head: the line stops where the barb's inner edge meets it (openHalfNotch)
  if (halfWidth) return openHalfNotch(headLength, halfWidth, lineWidth);
  return Math.min(lineWidth, headLength * 0.5);
}

/**
 * How far back from its point an open half head's barb (a band as wide as the line, its outer
 * edge running to the point) meets the line's far edge: lw / tan(θ/2), θ the barb's angle.
 */
export function openHalfNotch(headLength: number, headWidth: number, lineWidth: number): number {
  const half = Math.atan2(headWidth, headLength) / 2;
  return Math.min(lineWidth / Math.max(Math.tan(half), 1e-3), headLength * 0.9);
}

/**
 * How far round a curved arrow's arc (radians) its head's base sits from the point. With
 * ChemDraw's notch (center, a part of the head's length) it is where the notch meets the arc, as
 * ChemDraw draws it (measured from its pictures: the notch is on the arc, that far from the point).
 */
export function arcHeadBack(headLength: number, radius: number, sweep: number, center?: number): number {
  const r = Math.max(radius, 1e-6);
  if (center !== undefined) return Math.min(Math.abs(sweep) / 2, 2 * Math.asin(Math.min(1, (headLength * center) / (2 * r))));
  return Math.min(Math.abs(sweep) / 2, (headLength * 0.8) / r);
}
