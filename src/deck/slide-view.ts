// Drawing whole slides: the slide's background, logo, number and footer from the master, then
// its drawing. The same code draws the slide being edited (under the drawing), the slide list,
// the slide show and PDF pages, so they all look the same.

import { cssFamily, ASCENT } from '../text/layout';
import { Doc, type Caption, type Contents } from '../model';
import { Renderer, withMeasure, pictureMeasure, pictureCharWidth } from '../render/renderer';
import { imageFor } from '../render/images';
import { VectorContext, VecPath, Item } from '../render/vector';
import type { LeftOutPicture } from '../render/left-out';
import { Master, SlideSize, LayoutId, type ArtLayer, decorFrames, showsNumber, showsFooter, footerText, showsDate, dateText, slideDate, type SlideHF, slideColours, slideBackground, decorShapes, layoutFrames, placeRefs, type DecorShape, layoutDef, textStyles, refsBoxRect } from './deck';
import { lineGap, type RefBlock } from './slide-refs';
import { backgroundColour, paintBackground, type Background } from './background';
import type { Rect } from '../geom';
import { shownRect, slidePlace, type CanvasData } from './canvas';
import { canvasBackgroundPicture, drawCanvasBackground, hasLook } from './canvas-look';

/** Where a slide's texts are, measured as they are drawn: for a slide not on the screen. */
export function captionBoxesOn(doc: Doc): (c: Caption) => Rect {
  const r = new Renderer(noCanvas, noCanvas);
  r.useStyle(doc);
  return (c) => r.captionBox(c);
}

/** Grey around the slide while editing, as in PowerPoint. */
export const SURROUND = '#d5d8de';

/**
 * What a slide's page needs from its deck: with the slide's own background, and whether the
 * master's shapes and logo are hidden on it. A canvas slide's page has the part of the canvas
 * shown (`view`, one of its keyframes) instead of the slide's own place.
 */
export interface SlidePage { size: SlideSize; master: Master; layout: LayoutId; index: number; /** The number the first slide has (DeckSettings.firstNumber). */ firstNumber?: number; own?: Background; hideGraphics?: boolean; hf?: SlideHF; view?: Rect; canvas?: CanvasData; title?: string; /** Its reference lines, or the References slide's list. */ refs?: RefBlock; /** Its layout items are its own (unlocked), on its drawing. */ ownItems?: boolean }

// Drawing whole slides never draws on screen through the renderer's own canvases.
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;

/**
 * The slide's background, logo, slide number and footer, in slide points. With `surround`,
 * everything outside the slide is filled with that colour (the grey around the slide).
 */
export function drawSlidePage(ctx: CanvasRenderingContext2D, p: SlidePage, surround: string | null = null): void {
  const { size, master: m } = p;
  if (p.view) { drawCanvasPage(ctx, p, !!surround); return; }
  if (surround) {
    const far = 1e5;
    ctx.fillStyle = surround;
    ctx.fillRect(-far, -far, 2 * far, far); // above
    ctx.fillRect(-far, size.h, 2 * far, far); // below
    ctx.fillRect(-far, 0, far, size.h); // left
    ctx.fillRect(size.w, 0, far, size.h); // right
  }
  paintBackground(ctx, slideBackground(m, p.layout, p.own), size.w, size.h);
  drawScreen(ctx, p);
  // on the screen being edited, an empty References placeholder shows where the lines will go
  if (surround && !p.refs) drawRefsPrompt(ctx, p);
}

/** The prompt PowerPoint-style placeholders show while empty, for the layout's References placeholder. */
export const REFS_PROMPT = 'Click to add references';

function drawRefsPrompt(ctx: CanvasRenderingContext2D, p: SlidePage): void {
  const box = refsBoxRect(p.master, p.layout, p.size);
  if (!box) return;
  const ink = slideColours(p.master, p.layout).footerColor;
  const lw = Math.max(0.5, p.size.w / 1200);
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = lw;
  ctx.setLineDash([4 * lw, 3 * lw]);
  ctx.strokeRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
  ctx.setLineDash([]);
  ctx.fillStyle = ink;
  const size = Math.min(12, (box.y2 - box.y1) * 0.6);
  ctx.font = `${size}px ${cssFamily(p.master.bodyFont)}, Arial, sans-serif`;
  ctx.fillText(REFS_PROMPT, box.x1 + 4, box.y1 + ASCENT * size + 2);
  ctx.restore();
}

/**
 * The master's shapes, logo, slide number, footer and date, in slide points: over a slide's
 * background, or fixed to the screen over a canvas slide's (its screen layer).
 */
export function drawScreen(ctx: CanvasRenderingContext2D, p: SlidePage): void {
  const { size, master: m } = p;
  const colours = slideColours(m, p.layout);
  if (!p.hideGraphics) drawArt(ctx, p);
  if (!p.hideGraphics) drawItems(ctx, p);
  if (!p.hideGraphics) for (const sh of decorShapes(size, m, p.layout)) drawDecor(ctx, sh);
  const d = decorFrames(size, m);
  if (m.logo && d.logo && !p.hideGraphics) {
    const box = { x1: d.logo.x1, y1: d.logo.y1, x2: d.logo.x2, y2: d.logo.y2 };
    if ('picture' in ctx) (ctx as unknown as { picture(s: object): void }).picture({ src: m.logo.src, px: m.logo.px, ...box });
    else {
      const img = imageFor(m.logo.src);
      if (img) ctx.drawImage(img, box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
    }
  }
  const text = (s: string, r: { x1: number; y1: number; x2: number; y2: number }, align: 'right' | 'center' | 'left') => {
    ctx.font = `${m.footerSize}px ${cssFamily(m.bodyFont)}, Arial, sans-serif`;
    ctx.fillStyle = colours.footerColor;
    const w = ctx.measureText(s).width;
    const x = align === 'right' ? r.x2 - w : align === 'left' ? r.x1 : (r.x1 + r.x2 - w) / 2;
    ctx.fillText(s, x, (r.y1 + r.y2) / 2 + 0.35 * m.footerSize);
  };
  if (showsNumber(m, p.layout, p.hf)) text(String(p.index + (p.firstNumber ?? 1)), d.number, 'right');
  if (showsFooter(m, p.layout, p.hf)) text(footerText(m, p.hf), d.footer, 'center');
  if (showsDate(m, p.layout, p.hf)) text(dateText(slideDate(m, p.hf)), d.date, 'left');
  if (p.refs) drawRefs(ctx, p, p.refs.list ? colours.textColor : colours.footerColor);
}

/** The slide's reference lines (or the References slide's list), in the body font, with the style's italics and bold. */
function drawRefs(ctx: CanvasRenderingContext2D, p: SlidePage, ink: string): void {
  const family = `${cssFamily(p.master.bodyFont)}, Arial, sans-serif`;
  const font = (size: number, italic: boolean, bold: boolean) => `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${family}`;
  const placed = placeRefs(p, (t, size, italic, bold) => { ctx.font = font(size, italic, bold); return ctx.measureText(t).width; });
  if (!placed) return;
  ctx.save();
  ctx.fillStyle = placed.color ?? ink;
  placed.lines.forEach((l, k) => {
    const x0 = placed.align === 'right' ? placed.x + placed.w - l.width : placed.align === 'center' ? placed.x + (placed.w - l.width) / 2 : placed.x;
    const y = placed.top + ASCENT * placed.size + k * lineGap(placed.size);
    for (const piece of l.pieces) {
      ctx.font = font(placed.size, !!piece.italic, !!piece.bold);
      ctx.fillText(piece.text, x0 + piece.x, y);
    }
  });
  ctx.restore();
}

/**
 * A canvas slide's page: its background, with no edge (`endless`, while editing) or over the part
 * of the canvas shown, and the master's shapes, logo, number and footer and the keyframe's title
 * fixed in the keyframe's place, as the screen shows them there.
 */
function drawCanvasPage(ctx: CanvasRenderingContext2D, p: SlidePage, endless: boolean): void {
  const v = p.view!;
  drawCanvasUnder(ctx, p, v, endless);
  ctx.save();
  ctx.translate(v.x1, v.y1);
  const k = (v.x2 - v.x1) / p.size.w;
  ctx.scale(k, k);
  drawScreen(ctx, p);
  if (p.title) drawKeyTitle(ctx, p, p.title);
  ctx.restore();
}

/** The colour of a slide's background (its own, its layout's or its master's). */
export const pageBase = (p: Pick<SlidePage, 'master' | 'layout' | 'own'>): string => backgroundColour(slideBackground(p.master, p.layout, p.own));

/**
 * A canvas slide's background for the view `v` (in canvas points): everywhere when `endless`, else
 * over the view only. A PDF page gets it as a picture.
 */
export function drawCanvasUnder(ctx: CanvasRenderingContext2D, p: SlidePage, v: Rect, endless = false): void {
  const base = pageBase(p);
  const ink = slideColours(p.master, p.layout).textColor;
  const c = p.canvas;
  if ('picture' in ctx) {
    ctx.fillStyle = base;
    ctx.fillRect(v.x1, v.y1, v.x2 - v.x1, v.y2 - v.y1);
    const pic = c && hasLook(c) ? canvasBackgroundPicture(c, p.size, v, base, ink) : null;
    if (pic) (ctx as unknown as { picture(s: object): void }).picture({ src: pic.src, px: pic.px, x1: v.x1, y1: v.y1, x2: v.x2, y2: v.y2 });
    return;
  }
  ctx.save();
  if (!endless) {
    ctx.beginPath();
    ctx.rect(v.x1, v.y1, v.x2 - v.x1, v.y2 - v.y1);
    ctx.clip();
  }
  if (c) drawCanvasBackground(ctx, c, p.size, { x: (v.x1 + v.x2) / 2, y: (v.y1 + v.y2) / 2 }, base, ink);
  else {
    ctx.fillStyle = base;
    ctx.fillRect(-1e7, -1e7, 2e7, 2e7);
  }
  ctx.restore();
}

/**
 * A keyframe's title, fixed to the screen, in slide points: where a Title Only slide has its title,
 * in the master's title font and colour, made smaller to fit on one line. `alpha`: how much of it
 * shows (titles cross-fade as the show moves between keyframes).
 */
export function drawKeyTitle(ctx: CanvasRenderingContext2D, p: Pick<SlidePage, 'size' | 'master' | 'layout'>, title: string, alpha = 1): void {
  const m = p.master;
  const f = layoutFrames('title-only', p.size, m).find((x) => x.ph === 'title') ?? { x: 0.05 * p.size.w, y: 0.05 * p.size.h, w: 0.9 * p.size.w, h: 0.14 * p.size.h, justify: 'left' as const };
  const font = (size: number) => `${m.titleBold ? 'bold ' : ''}${size}px ${cssFamily(m.titleFont)}, Arial, sans-serif`;
  let size = m.titleSize;
  ctx.save();
  ctx.font = font(size);
  const w0 = ctx.measureText(title).width;
  if (w0 > f.w) {
    size = Math.max(m.titleSize * 0.5, (m.titleSize * f.w) / w0);
    ctx.font = font(size);
  }
  const w = Math.min(f.w, ctx.measureText(title).width);
  const x = f.justify === 'center' ? f.x + (f.w - w) / 2 : f.justify === 'right' ? f.x + f.w - w : f.x;
  ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = slideColours(m, p.layout).titleColor;
  // the first line's baseline one ascent below the top, as a title placeholder's
  ctx.fillText(title, x, f.y + ASCENT * size, f.w);
  ctx.restore();
}

/** Each artwork layer as a drawing, made once. */
const artDocs = new WeakMap<ArtLayer, Doc>();

/**
 * A PowerPoint template's artwork behind the slide: its master's (unless the layout hides it),
 * then its layout's, scaled when the deck's slide size has changed since.
 */
function drawArt(ctx: CanvasRenderingContext2D, p: SlidePage): void {
  const art = p.master.art;
  if (!art) return;
  const layer = art.layouts?.[p.layout];
  const kx = p.size.w / (art.size?.w || p.size.w), ky = p.size.h / (art.size?.h || p.size.h);
  for (const l of [layer?.hideMaster ? undefined : art.master, layer]) {
    if (!l?.xml.length) continue;
    let doc = artDocs.get(l);
    if (!doc) {
      doc = new Doc();
      doc.restoreContents(l.contents);
      artDocs.set(l, doc);
    }
    const r = new Renderer(noCanvas, noCanvas);
    r.showWarnings = false;
    if ('picture' in ctx) r.makePath = () => new VecPath() as unknown as Path2D;
    ctx.save();
    if (Math.abs(kx - 1) > 1e-6 || Math.abs(ky - 1) > 1e-6) ctx.scale(kx, ky);
    r.drawDocument(ctx, layerDoc ? layerDoc(doc) : doc);
    ctx.restore();
  }
}

/** The drawing of each set of items for each layout it is drawn under (the master's items are every layout's), and the master whose styles it is set to. */
const itemDocs = new WeakMap<Contents, Map<string, { doc: Doc; master: unknown }>>();

/** What is drawn on the master and on the slide's layout (Slide Master view), behind the slide's own things. */
function drawItems(ctx: CanvasRenderingContext2D, p: SlidePage): void {
  if (p.ownItems) return;
  const layer = layoutDef(p.master, p.layout).items;
  for (const c of [p.master.items, layer]) {
    if (!c) continue;
    let byLayout = itemDocs.get(c);
    if (!byLayout) itemDocs.set(c, (byLayout = new Map()));
    let held = byLayout.get(p.layout);
    if (!held) {
      held = { doc: new Doc(), master: null };
      held.doc.restoreContents(c);
      byLayout.set(p.layout, held);
    }
    // in the master's style and its layout's text styles as they are now (a change of the master keeps the items themselves; one drawing for each layout, so slides of different layouts do not set each other's text out again)
    if (held.master !== p.master) {
      held.doc.style = { ...p.master.drawing };
      held.doc.textStyles = textStyles(p.master, p.layout);
      held.doc.allDirty = true;
      held.doc.version++;
      held.master = p.master;
    }
    const doc = layerDoc ? layerDoc(held.doc) : held.doc;
    const r = new Renderer(noCanvas, noCanvas);
    r.showWarnings = false;
    if ('picture' in ctx) r.makePath = () => new VecPath() as unknown as Path2D;
    r.drawDocument(ctx, doc);
  }
}

/** One of a design template's shapes behind the slide. */
function drawDecor(ctx: CanvasRenderingContext2D, sh: DecorShape): void {
  ctx.beginPath();
  if (sh.kind === 'rect') {
    ctx.fillStyle = sh.color;
    ctx.rect(sh.x1, sh.y1, sh.x2 - sh.x1, sh.y2 - sh.y1);
    ctx.fill();
  } else if (sh.kind === 'tri') {
    ctx.fillStyle = sh.color;
    sh.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  } else if (sh.kind === 'poly') {
    ctx.strokeStyle = sh.color;
    ctx.lineWidth = sh.width;
    ctx.lineJoin = 'miter';
    ctx.setLineDash([]);
    sh.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
  } else {
    ctx.strokeStyle = sh.color;
    ctx.lineWidth = sh.width;
    ctx.setLineDash([]);
    if (sh.kind === 'line') { ctx.moveTo(sh.x1, sh.y1); ctx.lineTo(sh.x2, sh.y2); } else ctx.rect(sh.x1, sh.y1, sh.x2 - sh.x1, sh.y2 - sh.y1);
    ctx.stroke();
  }
}

/** A whole slide (page and drawing) drawn on `ctx`, which is already scaled to slide points. */
export function drawSlide(ctx: CanvasRenderingContext2D, p: SlidePage, doc: Doc): void {
  drawSlidePage(ctx, p);
  drawDrawing(ctx, doc);
}

const banded = new WeakMap<Doc, Renderer>();

/**
 * Just the slide's drawing, without its page (for animated objects, drawn on their own). With `band`
 * (a text box's paragraphs one after another, each cut to its own band): only the lines of text whose
 * ink can reach it are drawn, and the text is laid out once for all the calls with that `doc`.
 */
export function drawDrawing(ctx: CanvasRenderingContext2D, doc: Doc, band?: { y1: number; y2: number }): void {
  let r = band && banded.get(doc);
  if (!r) {
    r = new Renderer(noCanvas, noCanvas);
    r.showWarnings = false;
    if (band) banded.set(doc, r);
  }
  r.lineBand = band ?? null;
  r.drawDocument(ctx, doc);
}

/**
 * While a slide is recorded (recordSlide's `layers`): the drawing to record for each of the
 * master's, layout's and template artwork's drawings behind it, in place of the drawing itself.
 */
let layerDoc: ((doc: Doc) => Doc) | null = null;

/**
 * A whole slide recorded as shapes and text (for PDF pages), in slide points. Text is laid out
 * with the same widths as the pictures for PowerPoint (pictureMeasure). `layers`, when given, is
 * the drawing to record for each drawing behind the slide (the master's and layout's things and a
 * template's artwork), such as a copy without some pictures for an SVG to give away.
 * `missed`, when given, is told of pictures left out because the settings that hide part of them couldn't be worked in:
 * how many, and which, for a count over several slides that share a layout's picture (LeftOutPictures).
 */
export function recordSlide(p: SlidePage, doc: Doc, layers?: (doc: Doc) => Doc, missed?: (n: number, which: LeftOutPicture[]) => void): Item[] {
  const ctx = new VectorContext(pictureCharWidth);
  const r = new Renderer(noCanvas, noCanvas);
  r.showWarnings = false;
  r.makePath = () => new VecPath() as unknown as Path2D;
  const c = ctx as unknown as CanvasRenderingContext2D;
  const was = layerDoc;
  layerDoc = layers ?? null;
  try {
    withMeasure(pictureMeasure, () => {
      drawSlidePage(c, p);
      r.drawDocument(c, doc);
    });
  } finally {
    layerDoc = was;
  }
  if (ctx.missed) missed?.(ctx.missed, ctx.missedAt);
  return ctx.items;
}

/**
 * Paint a slide on a canvas `w` × `h` CSS pixels big, centred with `fill` around it (black
 * for a slide show). Returns where the slide went, in CSS pixels. Without `pageToo`, only the
 * drawing is painted, on a clear canvas.
 */
export function paintSlide(canvas: HTMLCanvasElement, w: number, h: number, dpr: number, p: SlidePage, doc: Doc, fill: string | null = null, pageToo = true): { x: number; y: number; k: number } {
  const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, pw, ph);
  } else ctx.clearRect(0, 0, pw, ph);
  const at = slidePlace(w, h, p);
  ctx.setTransform(at.k * dpr, 0, 0, at.k * dpr, at.x * dpr, at.y * dpr);
  // nothing spills outside the slide
  const r = shownRect(p);
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1);
  ctx.clip();
  if (pageToo) drawSlide(ctx, p, doc);
  else drawDrawing(ctx, doc);
  ctx.restore();
  return at;
}
