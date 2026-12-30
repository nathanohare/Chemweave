// Pictures, shapes and text boxes floating over a sheet's cells (Excel's Insert > Pictures,
// Shapes and Text Box). Each sits at a cell corner plus an offset, like a chart, and is saved in
// .xlsx as Excel's own drawing objects.

import { idAfter } from './file-ids';
import type { Chart } from './chart';
import { safeColor } from '../render/css-string';
import { cropFraction, cropKeeps } from '../render/crop';
import { fromDataUrl, showableSrc } from '../render/images';
import { pictureInBitmap } from '../render/image-header';
import { asPictureFile, brokenBitmap, picturePart, pictureTypeOf, dibAsBmp } from '../io/picture-parts';
import { isSheetInk, sheetInkLine, sheetInkPath } from './sheet-ink';
import { xmlChars } from '../io/xml';
import { shapeDef } from '../render/picture-fx';

export type ShapeKind = 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'rightArrow' | 'leftArrow' | 'upArrow' | 'downArrow' | 'diamond' | 'pentagon' | 'hexagon' | 'star5' | 'line' | 'arrow';

export const SHAPE_NAMES: Record<ShapeKind, string> = {
  rect: 'Rectangle', roundRect: 'Rounded rectangle', ellipse: 'Oval', triangle: 'Triangle', diamond: 'Diamond', pentagon: 'Pentagon', hexagon: 'Hexagon', star5: 'Star',
  rightArrow: 'Right arrow', leftArrow: 'Left arrow', upArrow: 'Up arrow', downArrow: 'Down arrow', line: 'Line', arrow: 'Line arrow',
};

/** How an object moves when the cells under it change size (Excel's Format > Properties). */
export type Placement = 'twoCell' | 'oneCell' | 'absolute';

export interface SheetObject {
  id: number;
  kind: 'picture' | 'shape' | 'text';
  /** Its top-left corner: a cell and an offset into it, in pixels at 100%. */
  at: Chart['at'];
  w: number;
  h: number;
  /** Turned clockwise, in degrees. */
  rot?: number;
  /** Lines: from the bottom-left to the top-right (unset: top-left to bottom-right). */
  flipV?: boolean;
  flipH?: boolean;
  /** Shapes (a text box is a rectangle). */
  shape?: ShapeKind;
  /** A line of ink: the id holding its points (sheet-ink.ts), its color in `line`. */
  geo?: string;
  /** Ink's transparency, 0 to 1. */
  clear?: number;
  /** The pen ink was drawn with, where its transparency doesn't say it (design/ink.ts, pagePenOf). */
  pen?: 'pen' | 'highlighter';
  /** Pictures: a data: URL (PNG, JPEG, GIF or BMP). */
  src?: string;
  /**
   * Pictures: how much is cut off each side, as fractions of the whole picture (Excel's Picture
   * Format > Crop, a:srcRect); the rest is stretched over the object's box. A side may be
   * negative: the picture is then inset from that side of the box (see pictureCrop).
   */
  crop?: { l: number; t: number; r: number; b: number };
  /** Pictures: cut to an Office preset shape (Excel's Picture Format ▸ Crop to Shape, a:prstGeom). */
  clip?: string;
  /** Pictures: the clip shape's adjust values (a rounded corner's size, a star's depth: prstGeom's avLst) as the file wrote them for that preset, written back while the picture is still cut to it. Not drawn. */
  clipAdj?: { prst: string; gd: string };
  name?: string;
  /** Alt text. */
  descr?: string;
  /** Colours ('none' for none); unset: the default look of its kind. */
  fill?: string;
  line?: string;
  /** Line width in points. */
  lineW?: number;
  text?: string;
  font?: string;
  /** Points. */
  size?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  placement?: Placement;
}

let nextId = 1;
export function newObjectId(): number { return nextId++; }
export function seenObjectId(id: number): void { nextId = idAfter(nextId, id); }

/** Office's default look for new shapes (blue with a darker outline) and text boxes (white, thin black). */
export function objectLook(o: SheetObject): { fill: string; line: string; lineW: number; color: string } {
  if (isSheetInk(o)) return { fill: 'none', line: o.line ?? '#000000', lineW: sheetInkLine(o).width, color: '#000000' };
  const lineish = o.shape === 'line' || o.shape === 'arrow';
  if (o.kind === 'text') return { fill: o.fill ?? '#ffffff', line: o.line ?? '#000000', lineW: o.lineW ?? 0.75, color: o.color ?? '#000000' };
  if (o.kind === 'picture') return { fill: o.fill ?? 'none', line: o.line ?? 'none', lineW: o.lineW ?? 0.75, color: o.color ?? '#000000' };
  return { fill: lineish ? 'none' : o.fill ?? '#4472c4', line: o.line ?? (lineish ? '#4472c4' : '#2f528f'), lineW: o.lineW ?? (lineish ? 1.5 : 1), color: o.color ?? '#ffffff' };
}

/**
 * A crop side may be from MOST_INSET (an inset of 100 times the picture) to 1 (the whole picture
 * cut off). An axis with a side outside that is read as uncropped across that axis, so a hand-made
 * pair such as l = 50, r = -49.5 (which keeps half the picture's width, but fifty widths to the
 * left of the box) can't move the picture out of sight.
 */
const MOST_INSET = -100;

/**
 * A picture's crop when it cuts anything off and leaves something to show (less than the whole
 * picture across and down); null otherwise. A side may be negative: the picture is then inset
 * from that side of its box, with empty space between (srcRect, ECMA-376 Part 1 20.1.8.55, whose
 * values are a:ST_Percentage, 20.1.10.40, which may be negative; Excel keeps them). Spreadsheet
 * pictures draw an inset; Documents still read a negative side as 0 (docx-read) and Slides keep
 * insets in a model of their own.
 */
export function pictureCrop(o: SheetObject): { l: number; t: number; r: number; b: number } | null {
  const c = o.kind === 'picture' ? o.crop : undefined;
  if (!c) return null;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= MOST_INSET && v <= 1;
  const across = ok(c.l) && ok(c.r), down = ok(c.t) && ok(c.b);
  const k = { l: across ? c.l : 0, t: down ? c.t : 0, r: across ? c.r : 0, b: down ? c.b : 0 };
  if (!(k.l || k.t || k.r || k.b) || !cropKeeps(k.l, k.r) || !cropKeeps(k.t, k.b)) return null;
  return k;
}

/** The Office preset shape a picture is cut to (Excel's Crop to Shape, a:prstGeom), or null for a rectangle. */
export function pictureClip(o: SheetObject): string | null {
  return o.kind === 'picture' && typeof o.clip === 'string' && shapeDef(o.clip) ? o.clip : null;
}

/**
 * Where a cropped picture (`iw` × `ih` pixels) is drawn in a `w` × `h` box: the part of the
 * picture taken (sx, sy, sw, sh) and where it goes (dx, dy, dw, dh). A cut side takes less of the
 * picture; an inset (negative) side leaves part of the box empty instead.
 */
export function cropDrawRect(c: { l: number; t: number; r: number; b: number }, iw: number, ih: number, w: number, h: number):
  { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } {
  const across = cropFraction(c.l, c.r), down = cropFraction(c.t, c.b);
  const sl = Math.max(0, c.l), st = Math.max(0, c.t), sw = cropFraction(sl, Math.max(0, c.r)), sh = cropFraction(st, Math.max(0, c.b));
  return {
    sx: sl * iw, sy: st * ih, sw: sw * iw, sh: sh * ih,
    dx: ((sl - c.l) / across) * w, dy: ((st - c.t) / down) * h, dw: (sw / across) * w, dh: (sh / down) * h,
  };
}

export function isLine(o: SheetObject): boolean {
  return o.kind === 'shape' && (o.shape === 'line' || o.shape === 'arrow');
}

const n = (v: number) => Math.round(v * 100) / 100;

/** The outline of a shape `w` × `h` as an SVG path (also drawn on the canvas with Path2D). */
export function shapePath(kind: ShapeKind, w: number, h: number, flipV = false): string {
  const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${n(x * w)} ${n(y * h)}`).join('L')}Z`;
  switch (kind) {
    case 'ellipse': {
      const rx = w / 2, ry = h / 2;
      return `M0 ${n(ry)}A${n(rx)} ${n(ry)} 0 1 0 ${n(w)} ${n(ry)}A${n(rx)} ${n(ry)} 0 1 0 0 ${n(ry)}Z`;
    }
    case 'roundRect': {
      // Office's default corner: a sixth of the shorter side
      const r = Math.min(w, h) / 6;
      return `M${n(r)} 0H${n(w - r)}Q${n(w)} 0 ${n(w)} ${n(r)}V${n(h - r)}Q${n(w)} ${n(h)} ${n(w - r)} ${n(h)}H${n(r)}Q0 ${n(h)} 0 ${n(h - r)}V${n(r)}Q0 0 ${n(r)} 0Z`;
    }
    case 'triangle': return poly([[0.5, 0], [1, 1], [0, 1]]);
    case 'diamond': return poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
    case 'pentagon': return poly([[0.5, 0], [1, 0.382], [0.809, 1], [0.191, 1], [0, 0.382]]);
    case 'hexagon': return poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]);
    case 'star5': {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.38 : 1;
        pts.push([0.5 + 0.5 * r * Math.cos(a), 0.53 + 0.5 * r * Math.sin(a)]);
      }
      return poly(pts);
    }
    case 'rightArrow': return poly([[0, 0.25], [0.6, 0.25], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.75], [0, 0.75]]);
    case 'leftArrow': return poly([[1, 0.25], [0.4, 0.25], [0.4, 0], [0, 0.5], [0.4, 1], [0.4, 0.75], [1, 0.75]]);
    case 'upArrow': return poly([[0.25, 1], [0.25, 0.4], [0, 0.4], [0.5, 0], [1, 0.4], [0.75, 0.4], [0.75, 1]]);
    case 'downArrow': return poly([[0.25, 0], [0.25, 0.6], [0, 0.6], [0.5, 1], [1, 0.6], [0.75, 0.6], [0.75, 0]]);
    case 'line': case 'arrow':
      return flipV ? `M0 ${n(h)}L${n(w)} 0` : `M0 0L${n(w)} ${n(h)}`;
    default: return `M0 0H${n(w)}V${n(h)}H0Z`;
  }
}

/** A line arrow's head at its end, as a filled path. */
export function arrowHead(o: SheetObject, w: number, h: number, lineW: number): string | null {
  if (o.shape !== 'arrow') return null;
  const [x1, y1, x2, y2] = lineEnds(o, w, h);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const L = Math.max(6, lineW * 4), W = Math.max(3, lineW * 2.2);
  const bx = x2 - ux * L, by = y2 - uy * L;
  return `M${n(x2)} ${n(y2)}L${n(bx - uy * W)} ${n(by + ux * W)}L${n(bx + uy * W)} ${n(by - ux * W)}Z`;
}

/** Where a line starts and ends in its box (the arrow head is at the end). */
export function lineEnds(o: SheetObject, w: number, h: number): [number, number, number, number] {
  let [x1, y1, x2, y2] = o.flipV ? [0, h, w, 0] : [0, 0, w, h];
  if (o.flipH) [x1, x2] = [x2, x1];
  return [x1, y1, x2, y2];
}

/**
 * A short name for a picture's clip path: from the picture's own id and its outline, so a picture's SVG is the same each time
 * it is made, and two pictures on one page never share a name (their outlines may match, or the hash of two may).
 */
function clipId(id: number, path: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 0x01000193);
  return `sh-clip-${id}-${(h >>> 0).toString(36)}`;
}

/** The outline of a picture's clip shape (`prst`, an Office preset) at `w` × `h` as an SVG path; null for a rectangle. */
export function pictureClipPath(prst: string | null | undefined, w: number, h: number): string | null {
  const def = shapeDef(prst ?? undefined);
  if (!def) return null;
  return def.draw(w, h).body.map((s) => (s[0] === 'Z' ? 'Z' : s[0] === 'C' ? `C${n(s[1])} ${n(s[2])} ${n(s[3])} ${n(s[4])} ${n(s[5])} ${n(s[6])}` : `${s[0]}${n(s[1])} ${n(s[2])}`)).join('');
}

/** Picture types a page shows itself (an EMF goes through its SVG: render/images.ts showableSrc). */
const PAGE_SHOWS = /^data:image\/(png|jpeg|gif|svg\+xml|bmp|webp|avif|x-icon|vnd\.microsoft\.icon)[;,]/i;

/**
 * What a page can show for a sheet's picture (`src` kept as it is, for saving): itself, an EMF as SVG,
 * or null for a kind no page shows (TIFF, WMF, HEIC, HD Photo, unknown bytes: shown as a gray box,
 * as the sheet draws a picture it can't, not as a broken picture).
 */
export function pictureShown(src: string): string | null {
  if (src.startsWith('data:image/x-emf')) return showableSrc(src);
  return !src.startsWith('data:') || PAGE_SHOWS.test(src) ? src : null;
}

/** The gray of a picture that can't be shown (the sheet's, sheet-view.ts paintObject). */
export const NO_PICTURE = '#f0f1f4';

/** A shape (with its text) or picture as SVG, at its own size (for printing and pictures). */
export function objectSvg(o: SheetObject): string {
  const look = objectLook(o);
  const esc = (t: string) => xmlChars(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const parts: string[] = [];
  // (a file's colors only when they are colors, so none ends the attribute)
  const fill = safeColor(look.fill) ?? 'none', line = safeColor(look.line) ?? 'none';
  const lw = (Number(look.lineW) * 4) / 3;
  const clip = o.kind === 'picture' ? pictureClipPath(pictureClip(o), o.w, o.h) : null;
  let defs = '';
  const shown = o.kind === 'picture' && o.src ? pictureShown(o.src) : null;
  if (o.kind === 'picture' && o.src && !shown) {
    const box = `<rect x="0" y="0" width="${o.w}" height="${o.h}" fill="${NO_PICTURE}"/>`;
    if (clip) {
      const cid = clipId(o.id, clip);
      defs = `<defs><clipPath id="${cid}"><path d="${clip}"/></clipPath></defs>`;
      parts.push(`<g clip-path="url(#${cid})">${box}</g>`);
    } else parts.push(box);
  } else if (o.kind === 'picture' && shown) {
    const c = pictureCrop(o);
    let img: string;
    if (!c) img = `<image href="${esc(shown)}" x="0" y="0" width="${o.w}" height="${o.h}" preserveAspectRatio="none"/>`;
    else {
      // the whole picture drawn larger and moved, so only the part kept shows in the box
      const W = o.w / cropFraction(c.l, c.r), H = o.h / cropFraction(c.t, c.b);
      img = `<svg x="0" y="0" width="${o.w}" height="${o.h}" overflow="hidden"><image href="${esc(shown)}" x="${n(-c.l * W)}" y="${n(-c.t * H)}" width="${n(W)}" height="${n(H)}" preserveAspectRatio="none"/></svg>`;
    }
    if (clip) {
      const cid = clipId(o.id, clip);
      defs = `<defs><clipPath id="${cid}"><path d="${clip}"/></clipPath></defs>`;
      parts.push(`<g clip-path="url(#${cid})">${img}</g>`);
    } else parts.push(img);
  }
  const shape = o.kind === 'picture' ? 'rect' : o.shape ?? 'rect';
  // mirrored about the center of the box (a:xfrm flipH and flipV, ECMA-376 Part 1 §20.1.7.6), then turned: a picture whole,
  // its clip shape too; a shape its outline, not its text (drawn over this); a line's ends, and ink's points, are the flipped ones already (lineEnds, sheetInkLine)
  const flip = !isLine(o) && !isSheetInk(o) && (o.flipH || o.flipV) ? ` transform="translate(${o.flipH ? o.w : 0} ${o.flipV ? o.h : 0}) scale(${o.flipH ? -1 : 1} ${o.flipV ? -1 : 1})"` : '';
  if (isSheetInk(o)) {
    parts.push(`<path d="${sheetInkPath(o)}" fill="none" stroke="${line}" stroke-width="${n(lw)}" stroke-linecap="round" stroke-linejoin="round"${o.clear ? ` stroke-opacity="${n(1 - o.clear)}"` : ''}/>`);
  } else if (o.kind !== 'picture' || look.line !== 'none') {
    const d = clip ?? shapePath(shape, o.w, o.h);
    const lineish = isLine(o);
    parts.push(`<path d="${lineish ? lineD(o) : d}" fill="${lineish || o.kind === 'picture' ? 'none' : fill}" stroke="${line}" stroke-width="${n(lw)}"${lineish ? ' data-ink="1"' : ''}/>`);
    const head = arrowHead(o, o.w, o.h, lw);
    if (head) parts.push(`<path d="${head}" fill="${line}" data-ink="1"/>`);
  }
  const rot = o.rot ? ` transform="rotate(${o.rot} ${o.w / 2} ${o.h / 2})"` : '';
  const body = flip ? `<g${flip}>${parts.join('')}</g>` : parts.join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${o.w}" height="${o.h}" viewBox="0 0 ${o.w} ${o.h}" overflow="visible">${defs}<g${rot}>${body}</g></svg>`;
}

function lineD(o: SheetObject): string {
  const [x1, y1, x2, y2] = lineEnds(o, o.w, o.h);
  return `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`;
}

/** Bytes and type of a data: URL (pictures saved to .xlsx). */
export function dataUrlBytes(src: string): { bytes: Uint8Array; ext: string; mime: string; byDefault: boolean } | null {
  // read as every other writer reads them: parameters such as ;charset=utf-8, and data that is not base64
  let got: { mime: string; bytes: Uint8Array; ext?: string };
  try { got = fromDataUrl(src); } catch { return null; }
  const { mime, bytes } = got;
  if (!/^image\/[a-z0-9+.-]+$/.test(mime)) return null;
  // data that is not base64 is read as text (UTF-8): right for SVG, but a picture of raw bytes
  // written that way (data:image/gif,GIF89a…) would come out as different, broken bytes, so it is
  // left out, as it was before
  const comma = src.indexOf(',');
  if (mime !== 'image/svg+xml' && !/;\s*base64\s*$/i.test(src.slice(0, comma))) return null;
  // (each kind with its own extension, so the file's content types stay true: a WebP or EMF picture
  // saved as .png gave every PNG in the file its type; and by the one table the reader and
  // PowerPoint's writer use, picture-parts.ts, its usual type: image/x-png can't retype every PNG,
  // and an unusual kind is typed by an override of its own, coordinators #701)
  const place = picturePart(mime, got.ext, bytes);
  if (!place || brokenBitmap(mime, bytes)) return null;
  return { bytes: asPictureFile(mime, bytes), ext: place.ext, mime: place.type, byDefault: place.byDefault };
}

/**
 * A picture file's bytes as a data: URL, its type by its name's extension (as the writer names
 * them: picture-parts.ts), else as the file's content types give it (`declared`), else by its first
 * bytes; null for what is no picture. A packed DIB (no file header) gets one, as a page shows no other.
 */
export function bytesDataUrl(bytes: Uint8Array, name: string, declared?: string | null): string | null {
  const mime = pictureTypeOf(name, bytes, declared);
  if (!mime) return null;
  const own = mime === 'image/bmp' ? pictureInBitmap(bytes) : null;
  if (own) return bytesDataUrl(own.bytes, '', own.mime);
  const file = mime === 'image/bmp' && !(bytes[0] === 0x42 && bytes[1] === 0x4d) ? dibAsBmp(bytes) ?? bytes : bytes;
  let bin = '';
  for (let i = 0; i < file.length; i += 0x8000) bin += String.fromCharCode(...file.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}
