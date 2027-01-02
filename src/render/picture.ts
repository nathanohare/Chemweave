// Pictures of a drawing for other programs: the renderer draws into a recording context, and
// the recording becomes an EMF (Word, PowerPoint), an SVG, or a PNG.

import { Doc } from '../model';
import { Renderer, withMeasure, pictureMeasure, pictureCharWidth, type TextMeasure } from './renderer';
import { VectorContext, VecPath, Item, itemBounds, mitersInside } from './vector';
import { itemsToEmf, itemsToEmfWithPictures, EmfBox } from './emf';
import { imagePixels } from './images';
import { cropPicturesForSvg, itemsToSvg } from './svg';
import { fxCanvas, hidesPart, showsFx } from './picture-fx';

export interface Picture {
  items: Item[];
  /** The area the picture shows, in points (the drawing plus a small margin). */
  box: EmfBox;
  /** Pictures left out: their effects hide part of them and couldn't be worked in (not decoded in time, or no browser). */
  missed?: number;
}

// The recording renderer never draws on screen, so it gets stand-in canvases.
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;

/**
 * Record a drawing as shapes and text. Null when there is nothing to show. `measure`: how wide text is
 * (the command line's PNG pictures measure it in the fonts they are drawn in, as the browser would).
 */
export function recordPicture(doc: Doc, margin = 2, /** Change the renderer first (a settings preview that shows warning marks). */ setup?: (r: Renderer) => void, measure: TextMeasure = pictureMeasure): Picture | null {
  const r = new Renderer(noCanvas, noCanvas);
  r.showWarnings = false;
  setup?.(r);
  r.makePath = () => new VecPath() as unknown as Path2D;
  const ctx = new VectorContext(measure === pictureMeasure ? pictureCharWidth : (ch, size, family, bold, italic) => measure(ch, size, family, `${italic ? 'italic ' : ''}${bold ? 'bold' : ''}`.trim()));
  // text in Arial is laid out with Arial's published widths, other fonts with their own (pictureMeasure)
  withMeasure(measure, () => r.drawDocument(ctx as unknown as CanvasRenderingContext2D, doc));
  const b = itemBounds(ctx.items);
  if (!b) return null;
  const box = mitersInside(ctx.items, { x1: b.x1 - margin, y1: b.y1 - margin, x2: b.x2 + margin, y2: b.y2 + margin });
  return { items: ctx.items, box, ...(ctx.missed ? { missed: ctx.missed } : {}) };
}

/** The picture as an EMF without the pictures (photos) in it: for where its pixels can't be read (no browser, or no time to wait). */
export function pictureEmf(p: Picture): Uint8Array {
  return itemsToEmf(p.items, p.box);
}

/** The picture as an EMF, photos and other pictures in it too (their pixels read through the browser). */
export function pictureEmfWithPictures(p: Picture): Promise<Uint8Array> {
  return p.items.some((it) => it.kind === 'image') ? itemsToEmfWithPictures(p.items, p.box, imagePixels) : Promise.resolve(itemsToEmf(p.items, p.box));
}

/** `left`, where the caller keeps it: counts the pictures left out because no viewer shows them (a Windows metafile with no copy). */
export function pictureSvg(p: Picture, left?: { count: number }): string {
  return itemsToSvg(p.items, p.box, false, left);
}

/**
 * Whether a drawing holds a cropped picture. The drawing kept inside an exported picture (to open
 * again as the drawing) keeps each picture whole with its crop, so it is left out of a picture of
 * such a drawing given to someone: the cropped-away part would be in the file.
 */
export function holdsCroppedPicture(doc: Doc): boolean {
  for (const s of doc.shapes.values()) {
    const c = s.crop;
    if (c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0)) return true;
    // (a picture cut to a shape, or with its background removed or a color made see-through, hides part of itself the
    // same way: the drawing keeps the picture whole)
    if (s.kind === 'picture' && hidesPart(s.fx)) return true;
  }
  return false;
}

/**
 * The pictures (ids) cut to a shape or with their background removed whose effects picture isn't
 * there, their image not decoded in time or not decodable: recorded now, each would be the whole
 * original. Asked after fxPicturesReady.
 */
export function unreadFxPictures(doc: Doc): number[] {
  // (a hidden one isn't drawn, so it isn't one left out: as the renderer's sortedShapes)
  return [...doc.shapes.values()].filter((s) => s.kind === 'picture' && !s.hidden && !s.ole?.hidden && showsFx(s) && hidesPart(s.fx) && !fxCanvas(s)).map((s) => s.id);
}

/**
 * `doc` (a copy, the caller's) without the pictures unreadFxPictures gives, so an SVG to give away
 * leaves them out instead of holding the whole original; how many were taken out (to be said with
 * the ones that couldn't be read).
 */
export function dropUnreadFx(doc: Doc): number {
  const ids = unreadFxPictures(doc);
  if (ids.length) doc.bulk(() => { for (const id of ids) doc.removeShape(id); });
  return ids.length;
}

/**
 * An SVG file of the picture to give someone, its cropped pictures cut down to the part shown
 * (cropPicturesForSvg); `empty`: nothing was left to draw in it.
 */
export async function pictureSvgToShare(p: Picture): Promise<{ svg: string; missed: number; empty: boolean }> {
  const cut = await cropPicturesForSvg(p.items, imagePixels);
  // (a Windows metafile with no copy of its own is left out of the file as well: counted, and, where
  // it was all there was, the picture is nothing to give)
  const left = { count: 0 };
  const svg = itemsToSvg(cut.items, p.box, false, left);
  return { svg, missed: cut.missed + (p.missed ?? 0) + left.count, empty: !cut.items.length || left.count >= cut.items.length };
}

// Bitmaps are kept below these sizes so a huge drawing does not run the computer out of memory.
const MAX_SIDE = 8000;
const MAX_PIXELS = 12e6;
/** Export Picture allows bigger bitmaps (posters at print resolution), within what browsers can draw. */
export const EXPORT_MAX_SIDE = 16000;
export const EXPORT_MAX_PIXELS = 64e6;

/**
 * Pixels per point for a bitmap of an area `pw` × `ph` points at `dpi`, turned down when the
 * bitmap would be too big (very large pages at very high dpi).
 */
export function bitmapScale(pw: number, ph: number, dpi: number, maxSide = MAX_SIDE, maxPixels = MAX_PIXELS): number {
  return Math.min(dpi / 72, maxSide / pw, maxSide / ph, Math.sqrt(maxPixels / (pw * ph)));
}

/**
 * The drawing painted on a canvas at `dpi` dots per inch, or fewer for very large drawings
 * (the resolution used is returned with it). Browser only.
 */
export function pictureCanvas(doc: Doc, p: Picture, dpi = 300, /** Change the renderer first, as for recordPicture. */ setup?: (r: Renderer) => void,
  /** The largest bitmap allowed (Export Picture's: EXPORT_MAX_SIDE and EXPORT_MAX_PIXELS), and a color to paint under the drawing. */ opts?: { maxSide?: number; maxPixels?: number; background?: string }): { canvas: HTMLCanvasElement; dpi: number } {
  const pw = p.box.x2 - p.box.x1, ph = p.box.y2 - p.box.y1;
  const k = bitmapScale(pw, ph, dpi, opts?.maxSide, opts?.maxPixels);
  const w = Math.max(1, Math.ceil(pw * k)), h = Math.max(1, Math.ceil(ph * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // (on the same canvas: a second one of a large export's size would double the memory it takes)
  if (opts?.background) { ctx.fillStyle = opts.background; ctx.fillRect(0, 0, w, h); }
  ctx.setTransform(k, 0, 0, k, -p.box.x1 * k, -p.box.y1 * k);
  const r = new Renderer(noCanvas, noCanvas);
  r.showWarnings = false;
  setup?.(r);
  withMeasure(pictureMeasure, () => r.drawDocument(ctx, doc));
  return { canvas, dpi: k * 72 };
}

/**
 * A PNG of a picture canvas, with a transparent background, or on `background` (ChemDraw shows
 * a pasted PNG's see-through parts as black, so a copy for other programs goes on white).
 */
export function canvasPng(canvas: HTMLCanvasElement, background?: string): Promise<Blob> {
  let c = canvas;
  if (background) {
    c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(canvas, 0, 0);
  }
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the picture'))), 'image/png'));
}

/** A Windows bitmap (DIB) of a picture canvas on white, for programs that cannot take EMF or PNG. */
export function canvasDib(canvas: HTMLCanvasElement, dpi: number): Uint8Array {
  const { width: w, height: h } = canvas;
  return rgbaToDib(canvas.getContext('2d')!.getImageData(0, 0, w, h).data, w, h, dpi);
}

/**
 * Pixels (red, green, blue, alpha; top row first) as a 24-bit DIB: a BITMAPINFOHEADER and
 * the rows bottom first, blue-green-red, each padded to four bytes (the published BMP
 * layout). Transparent pixels become white.
 */
export function rgbaToDib(px: ArrayLike<number>, w: number, h: number, dpi: number): Uint8Array {
  const row = (w * 3 + 3) & ~3;
  const out = new Uint8Array(40 + row * h);
  const v = new DataView(out.buffer);
  const ppm = Math.round(dpi / 0.0254);
  v.setUint32(0, 40, true); // header size
  v.setInt32(4, w, true);
  v.setInt32(8, h, true); // positive: bottom row first
  v.setUint16(12, 1, true); // planes
  v.setUint16(14, 24, true); // bits per pixel
  v.setUint32(16, 0, true); // BI_RGB, not compressed
  v.setUint32(20, row * h, true);
  v.setInt32(24, ppm, true);
  v.setInt32(28, ppm, true);
  for (let y = 0; y < h; y++) {
    let o = 40 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a = px[i + 3] / 255;
      const mix = (c: number) => Math.round(c * a + 255 * (1 - a));
      out[o++] = mix(px[i + 2]);
      out[o++] = mix(px[i + 1]);
      out[o++] = mix(px[i]);
    }
  }
  return out;
}
