// Windows Enhanced Metafiles (EMF) turned into SVG, so pictures pasted from MestReNova, Excel,
// Origin or Office (spectra, charts) stay sharp at any zoom. Written from Microsoft's published
// [MS-EMF] specification: the records are played in order, keeping the drawing state Windows
// keeps (pens, brushes, fonts, the mapping from the picture's units to the page, clipping),
// and each line, shape, piece of text and bitmap becomes SVG.
//
// Skipped: palettes and colour management (they only matter on old screens and printers). EMF+
// records sit in comments, and "dual" files, which is what Windows programs write, repeat
// everything as ordinary records; the EMF+ is played (emf-plus.ts) only when those draw nothing.

import { xmlChars } from '../io/xml';
import { cssFamily } from './css-string';
import { zlibSync } from 'fflate';
import { playEmfPlus } from './emf-plus';
import { crc32, rasterSize } from './image-header';
export { crc32 };
import { combineAt, noBitmap, rasterOp, shownPixels, type Ground } from './raster-op';
import { hasRtl, visualText } from '../text/bidi';
import { pushAll } from '../io/min-max';

export interface EmfSvg {
  svg: string;
  /** The picture's size in points (from the file's frame). */
  w: number;
  h: number;
  /** The area it shows, in its own device pixels (what an EMF+ drawing of it counts its source rectangle in). */
  frame: { x: number; y: number; w: number; h: number };
  /** How many lines, shapes and pieces of text it has (0: only bitmaps, a photo rather than a chart). */
  vectors: number;
}

// ---------------------------------------------------------------- small helpers

/** An affine map: x' = a·x + c·y + e, y' = b·x + d·y + f (SVG's order). */
type M = [number, number, number, number, number, number];
const IDENTITY: M = [1, 0, 0, 1, 0, 0];
/** Apply p, then q. */
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[1] * q[2], p[0] * q[1] + p[1] * q[3],
  p[2] * q[0] + p[3] * q[2], p[2] * q[1] + p[3] * q[3],
  p[4] * q[0] + p[5] * q[2] + q[4], p[4] * q[1] + p[5] * q[3] + q[5],
];

const num = (v: number): string => String(Math.round(v * 100) / 100);
/** A value in a unit square (a crop of a picture), to a millionth: two places would move a crop by up to half a percent. */
const fine = (v: number): string => String(Math.round(v * 1e6) / 1e6);
// (a character XML can't hold becomes a space, as a text here may give a place for each of its characters)
const esc = (t: string): string => xmlChars(t, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colorRef = (v: number): string => '#' + [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff].map((c) => c.toString(16).padStart(2, '0')).join('');

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------------------------------------------------------------- bitmaps

/**
 * A PNG file marked with its resolution (dots per inch), so journals' and Word's checks read it
 * at the size it was made for. The mark goes just after the header, replacing any there.
 */
export function pngWithDpi(png: Uint8Array, dpi: number, down = dpi): Uint8Array {
  if (png.length < 33 || png[1] !== 0x50) return png;
  const dv0 = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const parts: Uint8Array[] = [png.subarray(0, 33)];
  // keep every chunk after IHDR except an old pHYs
  for (let i = 33; i + 12 <= png.length;) {
    const len = dv0.getUint32(i);
    const type = String.fromCharCode(...png.subarray(i + 4, i + 8));
    if (type !== 'pHYs') parts.push(png.subarray(i, i + 12 + len));
    i += 12 + len;
  }
  const phys = new Uint8Array(21);
  const dv = new DataView(phys.buffer);
  dv.setUint32(0, 9);
  phys.set([0x70, 0x48, 0x59, 0x73], 4);
  dv.setUint32(8, Math.round(dpi / 0.0254));
  dv.setUint32(12, Math.round(down / 0.0254));
  phys[16] = 1; // metres
  dv.setUint32(17, crc32(phys.subarray(4, 17)));
  parts.splice(1, 0, phys);
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** RGBA pixels as a PNG file. */
export function rgbaToPng(rgba: Uint8Array, w: number, h: number): Uint8Array {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

type Bitmap = { kind: 'rgba'; w: number; h: number; rgba: Uint8Array; /** Its rows were stored top first (a negative height). */ topDown?: boolean } | { kind: 'file'; mime: string; bytes: Uint8Array };

/** A one-bit mask inside a record: where it starts counting from, where its header and bits are, and what is done where it is 0 (a raster operation's index; 0xAA leaves what is there). */
interface BlitMask { back: number; x: number; y: number; bmiOff: number; bmiSize: number; bitsOff: number; bitsSize: number }
/** What some bitmap records have beside a plain one: a mask, a color left out (a ColorRef), the parallelogram it fills. */
interface BlitMore { mask?: BlitMask; clear?: number; to?: M; whole?: readonly number[]; /** The size is negative: the part is counted back from its corner. */ back?: boolean }
/** `n` counted round and round a side `of` long. */
const wrap = (n: number, of: number): number => ((n % of) + of) % of;

/** Whether a part of a picture `w` × `h` (from sx, sy, with its width and height; 0 for one not said) lies wholly outside it. */
const outside = (sx: number, sw: number, w: number, sy: number, sh: number, h: number): boolean =>
  (sw > 0 && (sx >= w || sx + sw <= 0)) || (sh > 0 && (sy >= h || sy + sh <= 0));

/**
 * How many pixels a device-independent bitmap holds: what its header says, or, for a JPEG or PNG
 * inside it (BI_JPEG, BI_PNG), what that picture's own header says, which is what is decoded when it
 * is drawn (a damaged or hostile file can give a small bitmap header to a huge picture). Null for a
 * JPEG or PNG that isn't one (the browser decodes it by its own bytes, whatever the header names)
 * or whose size can't be read: it isn't drawn, as EMF+ bitmaps of no readable size aren't (emf-plus.ts).
 */
export function dibPixels(bmi: Uint8Array, bits: Uint8Array): number | null {
  if (bmi.length < 12) return 0;
  const dv = new DataView(bmi.buffer, bmi.byteOffset, bmi.byteLength);
  if (dv.getUint32(0, true) === 12) return dv.getUint16(4, true) * Math.abs(dv.getInt16(6, true));
  const said = bmi.length < 16 ? 0 : Math.abs(dv.getInt32(4, true) * dv.getInt32(8, true));
  const comp = bmi.length >= 20 ? dv.getUint32(16, true) : 0;
  if (comp !== 4 && comp !== 5) return said;
  // (the file's own first bytes: a PNG's signature, PNG specification 5.2; a JPEG's SOI marker and the
  // next marker's FF, ITU T.81 B.1.1.2 and B.2.1)
  const is = comp === 5
    ? bits.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bits[i] === v)
    : bits.length >= 3 && bits[0] === 0xff && bits[1] === 0xd8 && bits[2] === 0xff;
  const size = is ? rasterSize(bits, comp === 4 ? 'image/jpeg' : 'image/png') : null;
  return size ? Math.max(said, size.w * size.h) : null;
}

/** The bits of a 16- or 32-bit bitmap's pixel that hold its red, green and blue: its own masks (BI_BITFIELDS), or those every such bitmap without them has. */
function colorMasks(bmi: Uint8Array): number[] {
  const dv = new DataView(bmi.buffer, bmi.byteOffset, bmi.byteLength), size = dv.getUint32(0, true);
  const at = size >= 52 ? 40 : size;
  if (size >= 40 && bmi.length >= 40 && dv.getUint32(16, true) === 3 && at + 12 <= bmi.length) return [0, 4, 8].map((k) => dv.getUint32(at + k, true));
  return dv.getUint16(size === 12 ? 10 : 14, true) === 16 ? [0x7c00, 0x03e0, 0x001f] : [0xff0000, 0xff00, 0xff];
}
/** The bits of a color (0xbbggrr) a bitmap can hold: the first five or six of each part in a 16-bit one, all of them otherwise. */
function heldBits(bmi: Uint8Array): number {
  const dv = new DataView(bmi.buffer, bmi.byteOffset, bmi.byteLength);
  if (bmi.length < 40 || dv.getUint32(0, true) < 40 || dv.getUint16(14, true) !== 16) return 0xffffff;
  const first = (m: number) => { let n = 0; for (let v = m; v; v &= v - 1) n++; return n < 8 ? (0xff << (8 - n)) & 0xff : 0xff; };
  const [r, g, b] = colorMasks(bmi).map(first);
  return r | (g << 8) | (b << 16);
}

/**
 * A device-independent bitmap (header, colours, pixels) as RGBA pixels, top row first. With
 * `alpha`, a 32-bit bitmap's fourth byte is its alpha, its colours premultiplied by it (an
 * EMR_ALPHABLEND with AC_SRC_ALPHA, [MS-EMF] 2.3.1.1); otherwise every pixel is opaque.
 */
export function decodeDib(bmi: Uint8Array, bits: Uint8Array, alpha = false): Bitmap | null {
  if (bmi.length < 12) return null;
  const dv = new DataView(bmi.buffer, bmi.byteOffset, bmi.byteLength);
  const size = dv.getUint32(0, true);
  let w: number, h: number, bpp: number, comp = 0, used = 0;
  if (size === 12) {
    w = dv.getUint16(4, true); h = dv.getInt16(6, true); bpp = dv.getUint16(10, true);
  } else {
    if (bmi.length < 40) return null;
    w = dv.getInt32(4, true); h = dv.getInt32(8, true); bpp = dv.getUint16(14, true);
    comp = dv.getUint32(16, true); used = dv.getUint32(32, true);
  }
  if (comp === 4) return { kind: 'file', mime: 'image/jpeg', bytes: bits };
  if (comp === 5) return { kind: 'file', mime: 'image/png', bytes: bits };
  // (only the bit depths a DIB has, [MS-WMF] 2.1.1.3: a damaged 0 makes every row 0 bytes long,
  // so the size check passes on no pixel data and a huge picture is made of nothing)
  if (![1, 4, 8, 16, 24, 32].includes(bpp)) return null;
  if (w <= 0 || h === 0 || w * Math.abs(h) > 64e6 || (comp !== 0 && comp !== 3)) return null;
  const topDown = h < 0;
  h = Math.abs(h);
  // colours (for 1, 4 and 8 bits per pixel) or the bit masks (BI_BITFIELDS)
  const tableAt = size;
  const palette: number[][] = [];
  if (bpp <= 8) {
    // (no more colors than its pixels can name: a header can say millions, [MS-WMF] 2.2.2.3 ColorUsed)
    const n = Math.min(used || 1 << bpp, 1 << bpp);
    const step = size === 12 ? 3 : 4;
    for (let i = 0; i < n && tableAt + i * step + 2 < bmi.length; i++) {
      const o = tableAt + i * step;
      palette.push([bmi[o + 2], bmi[o + 1], bmi[o]]);
    }
  }
  const masks = colorMasks(bmi);
  const shift = (m: number) => { let s = 0; while (m && !((m >>> s) & 1)) s++; return s; };
  const scale = (m: number) => { const top = m >>> shift(m); return top ? 255 / top : 0; };
  const ms = masks.map(shift), mk = masks.map(scale);
  const stride = ((w * bpp + 31) >>> 5) * 4;
  if (bits.length < stride * (h - 1) + Math.ceil((w * bpp) / 8)) return null;
  const bdv = new DataView(bits.buffer, bits.byteOffset, bits.byteLength);
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = (topDown ? y : h - 1 - y) * stride;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let r = 0, g = 0, b = 0;
      if (bpp <= 8) {
        const bit = x * bpp;
        const byte = bits[row + (bit >>> 3)];
        const idx = (byte >>> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
        [r, g, b] = palette[idx] ?? [idx ? 255 : 0, idx ? 255 : 0, idx ? 255 : 0];
      } else if (bpp === 24) {
        const p = row + x * 3;
        b = bits[p]; g = bits[p + 1]; r = bits[p + 2];
      } else if (bpp === 16 || bpp === 32) {
        const v = bpp === 16 ? bdv.getUint16(row + x * 2, true) : bdv.getUint32(row + x * 4, true);
        r = Math.round(((v & masks[0]) >>> ms[0]) * mk[0]);
        g = Math.round(((v & masks[1]) >>> ms[1]) * mk[1]);
        b = Math.round(((v & masks[2]) >>> ms[2]) * mk[2]);
        if (alpha && bpp === 32) {
          const a = v >>> 24;
          rgba[o + 3] = a;
          // (back from premultiplied)
          if (a > 0 && a < 255) { r = Math.min(255, Math.round((r * 255) / a)); g = Math.min(255, Math.round((g * 255) / a)); b = Math.min(255, Math.round((b * 255) / a)); }
          rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b;
          continue;
        }
      } else return null;
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
    }
  }
  return { kind: 'rgba', w, h, rgba, ...(topDown ? { topDown } : {}) };
}

// ---------------------------------------------------------------- drawing state

interface Pen { style: number; width: number; color: string; cosmetic: boolean; dashes: number[] }
interface Brush { color: string | null; opacity: number }
interface Font { height: number; weight: number; italic: boolean; underline: boolean; strike: boolean; escapement: number; face: string }
type Obj = { kind: 'pen'; pen: Pen } | { kind: 'brush'; brush: Brush } | { kind: 'font'; font: Font };

interface State {
  pen: Pen; brush: Brush; font: Font;
  textColor: string; bkColor: string; bkOpaque: boolean; fillRule: 'evenodd' | 'nonzero'; textAlign: number;
  mapMode: number; wOrg: [number, number]; wExt: [number, number]; vOrg: [number, number]; vExt: [number, number];
  world: M; clip: string | null; metaClip: string | null; arcClockwise: boolean; miter: number;
}

const BLACK_PEN: Pen = { style: 0, width: 0, color: '#000000', cosmetic: true, dashes: [] };
const NULL_PEN: Pen = { style: 5, width: 0, color: '#000000', cosmetic: true, dashes: [] };
const STOCK: Record<number, Obj> = {
  0: { kind: 'brush', brush: { color: '#ffffff', opacity: 1 } },
  1: { kind: 'brush', brush: { color: '#c0c0c0', opacity: 1 } },
  2: { kind: 'brush', brush: { color: '#808080', opacity: 1 } },
  3: { kind: 'brush', brush: { color: '#404040', opacity: 1 } },
  4: { kind: 'brush', brush: { color: '#000000', opacity: 1 } },
  5: { kind: 'brush', brush: { color: null, opacity: 1 } },
  6: { kind: 'pen', pen: { ...BLACK_PEN, color: '#ffffff' } },
  7: { kind: 'pen', pen: BLACK_PEN },
  8: { kind: 'pen', pen: NULL_PEN },
  18: { kind: 'brush', brush: { color: '#ffffff', opacity: 1 } },
  19: { kind: 'pen', pen: BLACK_PEN },
};
const SYSTEM_FONT: Font = { height: -16, weight: 700, italic: false, underline: false, strike: false, escapement: 0, face: 'Arial' };

// Symbol font letters (Windows puts them at U+F020–U+F0FF) as the Unicode characters they show.
const SYMBOL_LETTERS = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ';
const symbolChar = (c: number): string => {
  const k = c >= 0xf000 ? c - 0xf000 : c;
  if (k >= 0x41 && k <= 0x5a) return SYMBOL_LETTERS[k - 0x41];
  if (k >= 0x61 && k <= 0x7a) return 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'[k - 0x61];
  const more: Record<number, string> = { 0xb0: '°', 0xb1: '±', 0xb4: '×', 0xb8: '÷', 0xae: '→', 0xac: '←', 0xad: '↑', 0xaf: '↓', 0xab: '↔', 0xa3: '≤', 0xb3: '≥', 0xb9: '≠', 0xbb: '≈', 0xa5: '∞', 0xb6: '∂', 0xd6: '√', 0xe5: '∑' };
  return more[k] ?? String.fromCharCode(k);
};

// ---------------------------------------------------------------- the player

/** An EMF file as an SVG picture, or null when it isn't one or holds nothing that can be drawn. */
export function emfToSvg(bytes: Uint8Array): EmfSvg | null {
  return playEmf(bytes, 0);
}

/**
 * How deep metafiles inside a metafile's EMF+ records are drawn (a program puts one in, as Word for Mac does):
 * each level is written inside the next as base64, a third longer, so a small damaged file nested tens deep
 * would grow to hundreds of megabytes.
 */
const MOST_DEEP = 3;

function playEmf(bytes: Uint8Array, depth: number): EmfSvg | null {
  // a damaged picture (a record shorter than its contents) is no picture, rather than a failed paste or open
  try {
    return readEmf(bytes, depth);
  } catch {
    return null;
  }
}

function readEmf(bytes: Uint8Array, depth: number): EmfSvg | null {
  if (bytes.length < 88) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 1 || dv.getUint32(40, true) !== 0x464d4520) return null;
  const i32 = (o: number) => dv.getInt32(o, true);
  const u32 = (o: number) => dv.getUint32(o, true);
  // (the record's size counts the description and pixel format kept after the header's own fields, so the fields end where
  // the first of those begins: [MS-EMF] 2.3.4.2, how a reader tells which of the three headers it has)
  let headerSize = u32(4);
  // (wherever an offset points inside the record, even one with nothing said to be there or a length that is too long)
  const recordSize = headerSize, offDescription = u32(64);
  if (offDescription >= 88 && offDescription < recordSize) headerSize = offDescription;
  if (headerSize >= 100 && bytes.length >= 100) {
    const offFormat = u32(92);
    if (offFormat >= 100 && offFormat < recordSize) headerSize = Math.min(headerSize, offFormat);
  }

  // the reference device: pixels per millimetre, from its size (in micrometres when given)
  let pxmmX = i32(72) / Math.max(1, i32(80)), pxmmY = i32(76) / Math.max(1, i32(84));
  if (headerSize >= 108 && u32(100) > 0 && u32(104) > 0) { pxmmX = i32(72) / (u32(100) / 1000); pxmmY = i32(76) / (u32(104) / 1000); }
  if (!(pxmmX > 0) || !(pxmmY > 0)) { pxmmX = pxmmY = 96 / 25.4; }
  // the picture's area: its frame (hundredths of a millimetre), or else its bounds (pixels)
  let fx = (i32(24) * pxmmX) / 100, fy = (i32(28) * pxmmY) / 100;
  let fw = ((i32(32) - i32(24)) * pxmmX) / 100, fh = ((i32(36) - i32(28)) * pxmmY) / 100;
  if (!(fw > 0 && fh > 0)) { fx = i32(8); fy = i32(12); fw = i32(16) - i32(8) + 1; fh = i32(20) - i32(12) + 1; }
  if (!(fw > 0 && fh > 0)) return null;
  const pxPerPt = ((pxmmX + pxmmY) / 2) * (25.4 / 72);
  const hairline = Math.max(1, 0.5 * pxPerPt);

  let s: State = {
    pen: BLACK_PEN, brush: { color: '#ffffff', opacity: 1 }, font: SYSTEM_FONT,
    textColor: '#000000', bkColor: '#ffffff', bkOpaque: true, fillRule: 'evenodd', textAlign: 0,
    mapMode: 1, wOrg: [0, 0], wExt: [1, 1], vOrg: [0, 0], vExt: [1, 1], world: IDENTITY, clip: null, metaClip: null,
    arcClockwise: false, miter: 10,
  };
  const saved: State[] = [];
  const objects = new Map<number, Obj>();
  const defs: string[] = [];
  const body: string[] = [];
  let clipIds = 0;
  let drawn = 0, images = 0;
  // of `drawn`, the backgrounds of texts (ETO_OPAQUE): alone they don't say the ordinary records hold the drawing
  let backs = 0;
  let openClip: string | null = null;

  // logical units → page → device
  let T: M = IDENTITY;
  const update = () => {
    let sx = 1, sy = 1;
    const fixed: Record<number, number> = { 2: 0.1, 3: 0.01, 4: 0.254, 5: 0.0254, 6: 25.4 / 1440 };
    if (fixed[s.mapMode]) { sx = fixed[s.mapMode] * pxmmX; sy = -fixed[s.mapMode] * pxmmY; }
    else if (s.mapMode === 7 || s.mapMode === 8) {
      sx = s.vExt[0] / (s.wExt[0] || 1); sy = s.vExt[1] / (s.wExt[1] || 1);
      if (s.mapMode === 7) { const k = Math.min(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx) * k; sy = Math.sign(sy) * k; }
    }
    const page: M = [sx, 0, 0, sy, s.vOrg[0] - s.wOrg[0] * sx, s.vOrg[1] - s.wOrg[1] * sy];
    T = mul(s.world, page);
  };
  update();
  const X = (x: number, y: number) => T[0] * x + T[2] * y + T[4];
  const Y = (x: number, y: number) => T[1] * x + T[3] * y + T[5];
  const P = (x: number, y: number) => `${num(X(x, y))} ${num(Y(x, y))}`;
  const scaleOf = () => Math.sqrt(Math.abs(T[0] * T[3] - T[1] * T[2])) || 1;

  // ---- output, grouped by clipping; strokes in the same style are joined into one path
  let pending: { attrs: string; clip: string | null; d: string[] } | null = null;
  const flush = () => {
    if (!pending) return;
    const p = pending;
    pending = null;
    put(`<path d="${p.d.join('')}" ${p.attrs}/>`, p.clip);
  };
  const put = (el: string, clip = s.clip) => {
    if (pending) flush();
    if (clip !== openClip) {
      if (openClip) body.push('</g>');
      if (clip) body.push(`<g clip-path="url(#${clip})">`);
      openClip = clip;
    }
    body.push(el);
    drawn++;
  };

  const strokeAttrs = (pen: Pen): string | null => {
    // (PS_NULL in the style's low bits: an ExtCreatePen keeps PS_GEOMETRIC and its cap and join bits beside it)
    if ((pen.style & 0x0f) === 5) return null;
    // thin (cosmetic) pens draw as hairlines; others as wide as asked, but never vanishing
    const width = pen.cosmetic ? hairline : Math.max(0.25 * pxPerPt, pen.width * scaleOf());
    const cap = pen.style & 0x0f00, join = pen.style & 0xf000, kind = pen.style & 0x0f;
    let dash = '';
    // Windows' dashes: in pixels for thin (cosmetic) pens, in pen widths for wide ones
    const pattern: Record<number, number[]> = pen.cosmetic
      ? { 1: [18, 6], 2: [3, 3], 3: [9, 6, 3, 6], 4: [9, 3, 3, 3, 3, 3] }
      : { 1: [3, 1], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1] };
    if (kind === 7 && pen.dashes.length) dash = pen.dashes.map((v) => num(Math.max(0.5, v * (pen.cosmetic ? hairline : scaleOf())))).join(' ');
    else if (pattern[kind]) dash = pattern[kind].map((v) => num(v * width)).join(' ');
    return `fill="none" stroke="${pen.color}" stroke-width="${num(width)}"` +
      ` stroke-linecap="${cap === 0x100 ? 'square' : cap === 0x200 ? 'butt' : 'round'}"` +
      ` stroke-linejoin="${join === 0x1000 ? 'bevel' : join === 0x2000 ? 'miter' : 'round'}"` +
      (join === 0x2000 ? ` stroke-miterlimit="${num(Math.max(1, s.miter))}"` : '') + (dash ? ` stroke-dasharray="${dash}"` : '');
  };
  const stroke = (d: string) => {
    const attrs = strokeAttrs(s.pen);
    if (!attrs || !d) return;
    if (pending && pending.attrs === attrs && pending.clip === s.clip && pending.d.length < 4000) { pending.d.push(d); return; }
    flush();
    pending = { attrs, clip: s.clip, d: [d] };
  };
  const fill = (d: string, brush = s.brush) => {
    if (!brush.color || !d) return;
    put(`<path d="${d}" fill="${brush.color}"${brush.opacity < 1 ? ` fill-opacity="${brush.opacity}"` : ''} fill-rule="${s.fillRule}"/>`);
  };
  const fillStroke = (d: string) => { fill(d); stroke(d); };

  // ---- clipping: each new clip is the old one narrowed (an SVG clipPath clipped by the last)
  /** ETO_CLIPPED's clips made so far, by the clip they are within and their rectangle. */
  const textClips = new Map<string, string>();
  const addClip = (d: string, rule: 'nonzero' | 'evenodd' = 'nonzero', from = s.clip): string => {
    const id = `emfclip${++clipIds}`;
    defs.push(`<clipPath id="${id}"${from ? ` clip-path="url(#${from})"` : ''}><path d="${d}" clip-rule="${rule}"/></clipPath>`);
    return id;
  };
  /**
   * The clip with a region or path combined in by its RegionMode ([MS-EMF] 2.1.29): RGN_AND 1,
   * RGN_OR 2, RGN_XOR 3, RGN_DIFF 4, RGN_COPY 5. A clipPath is the union of its children, each
   * child cut by its own clip-path (SVG 1.1 §14.3.5), which gives OR; DIFF is the old clip with
   * the region cut out of a rectangle far bigger than the picture (even-odd). XOR keeps the old
   * clip less the region (the part of the region outside the old clip can't be said this way).
   */
  const combineClip = (d: string, rule: 'nonzero' | 'evenodd', mode: number): string | null => {
    if (mode === 5) return addClip(d, rule, s.metaClip);
    if (mode === 2) {
      if (!s.clip) return null;
      const id = `emfclip${++clipIds}`;
      defs.push(`<clipPath id="${id}"${s.metaClip ? ` clip-path="url(#${s.metaClip})"` : ''}><path d="${everywhere()}" clip-path="url(#${s.clip})"/><path d="${d}" clip-rule="${rule}"/></clipPath>`);
      return id;
    }
    if (mode === 3 || mode === 4) return addClip(everywhere() + d, 'evenodd', s.clip ?? s.metaClip);
    if (mode === 1) return addClip(d, rule);
    return s.clip; // (no such mode: the clip as it was)
  };
  /** A clip that shows nothing: a clipPath with no children (SVG 1.1 §14.3.5, the union of none). */
  const emptyClip = (): string => {
    const id = `emfclip${++clipIds}`;
    defs.push(`<clipPath id="${id}"/>`);
    return id;
  };
  const rectPath = (l: number, t: number, r: number, b: number) => `M${P(l, t)}L${P(r, t)}L${P(r, b)}L${P(l, b)}Z`;
  const deviceRect = (l: number, t: number, r: number, b: number) => `M${num(l)} ${num(t)}L${num(r)} ${num(t)}L${num(r)} ${num(b)}L${num(l)} ${num(b)}Z`;
  /** A rectangle far bigger than the picture, in device pixels. */
  const everywhere = () => deviceRect(fx - 1e5, fy - 1e5, fx + fw + 1e5, fy + fh + 1e5);

  // ---- the path being built between BeginPath and EndPath, and the current position
  let inPath = false;
  let path: string[] = [];
  // text drawn inside a path bracket: its letters' outlines belong to the path (GDI's BeginPath
  // takes ExtTextOut), drawn by the FillPath or StrokePath that ends it, with that paint in PAINT's place
  let pathTexts: { el: string; clip: string | null; color: string }[] = [];
  const PAINT = '\u0000';
  /** The held letters drawn with `paint` (null: not drawn), each cut by the clip it was written under. */
  const pathText = (paint: string | null) => {
    const held = pathTexts;
    pathTexts = [];
    if (paint) for (const t of held) put(t.el.replace(PAINT, paint), t.clip);
  };
  let cp: [number, number] = [0, 0];
  const lineFrom = (pts: [number, number][], start: [number, number] | null): string => {
    if (!pts.length) return '';
    let d = start ? `M${P(start[0], start[1])}` : '';
    pts.forEach(([x, y], i) => { d += (i === 0 && !start ? 'M' : 'L') + P(x, y); });
    return d;
  };
  const bezierFrom = (pts: [number, number][], start: [number, number]): string => {
    let d = `M${P(start[0], start[1])}`;
    for (let i = 0; i + 2 < pts.length; i += 3) d += `C${P(...pts[i])} ${P(...pts[i + 1])} ${P(...pts[i + 2])}`;
    return d;
  };
  /** Draw (or add to the path) an open figure. */
  const openFigure = (d: string) => { if (inPath) path.push(d); else stroke(d); };
  /** Draw (or add to the path) a closed, filled figure. */
  const closedFigure = (d: string) => { if (inPath) path.push(d + 'Z'); else fillStroke(d + 'Z'); };
  /** Continue the figure from the current position (LineTo, PolylineTo, PolyBezierTo). */
  const continueFigure = (d: string) => {
    if (inPath) {
      // the path already stands at the current position unless this starts it
      const last = path[path.length - 1];
      path.push(last === undefined || /Z$/.test(last) ? d : d.replace(/^M[^LC]*/, ''));
    } else stroke(d);
  };

  /** Where the record being played ends: a list of points never reads on into the records after it. */
  let recEnd = bytes.length;
  const points = (o: number, n: number, short: boolean): [number, number][] => {
    const out: [number, number][] = [];
    const step = short ? 4 : 8;
    for (let i = 0; i < n && o + i * step + step <= recEnd; i++) {
      const p = o + i * step;
      out.push(short ? [dv.getInt16(p, true), dv.getInt16(p + 2, true)] : [i32(p), i32(p + 4)]);
    }
    return out;
  };

  // ellipses and arcs, as curves in the picture's own units (so any transform keeps them exact)
  const K = 0.5522847498;
  const ellipse = (l: number, t: number, r: number, b: number): string => {
    const cx = (l + r) / 2, cy = (t + b) / 2, rx = (r - l) / 2, ry = (b - t) / 2;
    return `M${P(cx + rx, cy)}` +
      `C${P(cx + rx, cy + K * ry)} ${P(cx + K * rx, cy + ry)} ${P(cx, cy + ry)}` +
      `C${P(cx - K * rx, cy + ry)} ${P(cx - rx, cy + K * ry)} ${P(cx - rx, cy)}` +
      `C${P(cx - rx, cy - K * ry)} ${P(cx - K * rx, cy - ry)} ${P(cx, cy - ry)}` +
      `C${P(cx + K * rx, cy - ry)} ${P(cx + rx, cy - K * ry)} ${P(cx + rx, cy)}Z`;
  };
  /** Points along an arc of the ellipse in box l,t,r,b from the ray through (x1,y1) to the ray through (x2,y2). */
  const arcPoints = (l: number, t: number, r: number, b: number, x1: number, y1: number, x2: number, y2: number): [number, number][] => {
    const cx = (l + r) / 2, cy = (t + b) / 2, rx = Math.abs(r - l) / 2, ry = Math.abs(b - t) / 2;
    const a1 = Math.atan2((y1 - cy) / (ry || 1), (x1 - cx) / (rx || 1));
    let a2 = Math.atan2((y2 - cy) / (ry || 1), (x2 - cx) / (rx || 1));
    // counter-clockwise as seen on the page: decreasing angle when y runs down the page
    const flipped = T[0] * T[3] - T[1] * T[2] < 0;
    const down = s.arcClockwise !== flipped;
    if (down) { while (a2 <= a1) a2 += 2 * Math.PI; } else { while (a2 >= a1) a2 -= 2 * Math.PI; }
    const n = Math.max(4, Math.ceil((Math.abs(a2 - a1) / (2 * Math.PI)) * 72));
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = a1 + ((a2 - a1) * i) / n;
      out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return out;
  };

  // ---- pictures
  const SRCCOPY = 0xcc0020;
  // a bitmap is read only from its own record, and a picture decodes at most 50 million pixels in all
  let pixels = 0;
  /** Whether there is room for `n` more pixels, which are counted then (one refused takes no room from the bitmaps after it). */
  const room = (n: number): boolean => { if (!(pixels + n <= 50e6)) return false; pixels += n; return true; };
  // `fromTop`: the source rectangle is measured from the bitmap's upper left corner, as BitBlt, StretchBlt and AlphaBlend
  // measure it (their source is a device context); StretchDIBits and SetDIBitsToDevice count a bottom-up bitmap's rows from its bottom
  /** What bitmap records have made of one place, the last thing drawn: another there works on it (raster-op.ts). `at`: how long the picture was then. */
  let ground: (Ground & { place: string; w: number; h: number; clip: string | null; at: number }) | null = null;
  /** What operations that take no bitmap have made of one place of the white page, before anything is drawn: a bitmap put there next is drawn on it. */
  let page: (Ground & { place: string; clip: string | null }) | null = null;
  /** The brush's color, for an operation that takes it (a hatched one's as light as fill() shows it on white); null when there is none. */
  const brushColor = (): number[] | null => {
    if (s.brush.color === null) return null;
    const c = parseInt(s.brush.color.slice(1), 16);
    return [c >> 16, (c >> 8) & 255, c & 255].map((v) => Math.round(255 - (255 - v) * s.brush.opacity));
  };
  /** An operation that takes no bitmap but works on what is there (what is under it turned over, DSTINVERT; the brush XORed on, PATINVERT): on what the records before it made in the same place. On the white page nothing is drawn, but a bitmap put there next is drawn on what it left; over a drawing, which isn't known here, nothing. */
  const onWhatIsThere = (place: M, op: number): void => {
    if (pending) flush();
    const key = mul(place, T).map(num).join(' ');
    const under = ground && ground.at === body.length && ground.place === key && ground.clip === s.clip ? ground : null;
    const r = rasterOp(op, brushColor());
    if (r.idle || (!under && drawn)) return;
    if (!under) {
      if (page?.place !== key || page.clip !== s.clip) page = { rgba: new Uint8Array(4), blank: true, place: key, clip: s.clip };
      combineAt(page, 0, r, page.rgba);
      return;
    }
    if (!room(under.w * under.h)) return;
    for (let i = 0; i < under.rgba.length; i += 4) combineAt(under, i, r, under.rgba);
    body[body.length - 1] = `<image width="1" height="1" preserveAspectRatio="none" transform="matrix(${key})" href="data:image/png;base64,${base64(rgbaToPng(shownPixels(under), under.w, under.h))}"/>`;
  };
  /** Draw the bitmap `rgba` on `on` as a record with a mask does: its own operation where the mask is 1, the mask's where it is 0. False when the mask can't be read: then nothing is drawn, not all of it. */
  const masked = (on: Ground, rgba: Uint8Array, w: number, h: number, op: number, m: BlitMask, off: number, size: number): boolean => {
    const bits = maskBits(off, size, m);
    if (!bits) return false;
    const brush = brushColor(), front = rasterOp(op, brush), back = rasterOp(m.back, brush);
    for (let y = 0; y < h; y++) {
      const row = wrap(m.y + y, bits.h) * bits.w;
      for (let x = 0; x < w; x++) combineAt(on, (y * w + x) * 4, bits.rgba[(row + wrap(m.x + x, bits.w)) * 4] ? front : back, rgba);
    }
    return true;
  };
  /** A record's mask: one bit a pixel, over and over where it is the smaller. Null when it can't be read. */
  const maskBits = (off: number, size: number, m: BlitMask): { w: number; h: number; rgba: Uint8Array } | null => {
    if (!m.bmiSize || m.bmiOff + m.bmiSize > size || m.bitsOff + m.bitsSize > size) return null;
    const bmi = bytes.subarray(off + m.bmiOff, off + m.bmiOff + m.bmiSize), bits = bytes.subarray(off + m.bitsOff, off + m.bitsOff + m.bitsSize);
    if (bmi.length < 16) return null;
    const head = u32(off + m.bmiOff), bpp = dv.getUint16(off + m.bmiOff + (head === 12 ? 10 : 14), true);
    const n = bpp === 1 ? dibPixels(bmi, bits) : null;
    if (n === null || !room(n)) return null;
    // (without its color table: the bits count, not the colors they stand for)
    const dib = decodeDib(bmi.subarray(0, Math.max(12, head)), bits);
    return dib?.kind === 'file' ? null : dib;
  };
  const bitmap = (off: number, size: number, bmiOff: number, bmiSize: number, bitsOff: number, bitsSize: number, rop: number,
    dest: [number, number, number, number], src: [number, number, number, number], blend?: { constant: number; perPixel: boolean }, fromTop = false, more: BlitMore = {}) => {
    const [dx, dy, dw, dh] = dest;
    // (the unit square mapped onto the destination: a rectangle, or PlgBlt's parallelogram)
    let place: M = more.to ?? [dw, 0, 0, dh, dx, dy];
    const mask = more.mask, op = (rop >>> 16) & 255;
    // (black, white or the brush, in all of it: no pixel of a bitmap the record has all the same is drawn)
    if (noBitmap(op) && (!mask || noBitmap(mask.back))) bmiSize = 0;
    if (!bmiSize && mask) {
      // (the brush, its opposite, black or white through a mask: a picture of it, a pixel for each unit; an operation that needs a bitmap does nothing)
      const own = (o: number) => ([0x00, 0xff, 0xf0, 0x0f].includes(o) ? o : 0xaa);
      const w = Math.max(1, Math.abs(dw)), h = Math.max(1, Math.abs(dh));
      if ((own(op) === 0xaa && own(mask.back) === 0xaa) || !room(w * h)) return;
      const rgba = new Uint8Array(w * h * 4);
      if (!masked({ rgba, blank: false }, rgba, w, h, own(op), { ...mask, back: own(mask.back) }, off, size)) return;
      put(`<image width="1" height="1" preserveAspectRatio="none" transform="matrix(${mul(place, T).map(num).join(' ')})" href="data:image/png;base64,${base64(rgbaToPng(rgba, w, h))}"/>`);
      images++;
      return;
    }
    if (!bmiSize) {
      // no bitmap: fill the area with the brush, its opposite (NOTPATCOPY), black or white
      const [a, b, c, d, e, f] = place;
      const area = more.to ? `M${P(e, f)}L${P(e + a, f + b)}L${P(e + a + c, f + b + d)}L${P(e + c, f + d)}Z` : rectPath(dx, dy, dx + dw, dy + dh);
      if (op === 0x00) fill(area, { color: '#000000', opacity: 1 });
      else if (op === 0xff) fill(area, { color: '#ffffff', opacity: 1 });
      else if (op === 0xf0) fill(area);
      else if (op === 0x0f) { const c = brushColor(); if (c) fill(area, { color: `#${c.map((v) => (255 - v).toString(16).padStart(2, '0')).join('')}`, opacity: 1 }); }
      else if (op !== 0xaa && noBitmap(op)) onWhatIsThere(place, op);
      return;
    }
    if (bmiOff + bmiSize > size || bitsOff + bitsSize > size) return;
    const bmi = bytes.subarray(off + bmiOff, off + bmiOff + bmiSize), bits = bytes.subarray(off + bitsOff, off + bitsOff + bitsSize);
    const n = dibPixels(bmi, bits);
    if (n === null || !room(n)) return;
    const dib = decodeDib(bmi, bits, !!blend?.perPixel);
    if (!dib) return;
    // (a part of the bitmap counted left or up from its corner is mirrored; with the destination counted that way too, it isn't.
    // AlphaBlend and TransparentBlt take no such part (`whole`: the record's own), and draw nothing)
    let [sx, sy, sw, sh] = src;
    if (more.whole && (more.whole[2] < 0 || more.whole[3] < 0)) return;
    if (sw < 0) { sx += sw; sw = -sw; place = [-place[0], -place[1], place[2], place[3], place[4] + place[0], place[5] + place[1]]; }
    if (sh < 0) { sy += sh; sh = -sh; place = [place[0], place[1], -place[2], -place[3], place[4] + place[2], place[5] + place[3]]; }
    let href: string;
    if (dib.kind === 'file') {
      // (a mask can't be put on a picture kept as its file)
      if (mask) return;
      href = `data:${dib.mime};base64,${base64(dib.bytes)}`;
      // (a JPEG or PNG of which only a part is drawn: the whole picture placed so that part fills the
      // destination, cut to it; rows counted from its top, as the picture file has them. Only a part
      // that lies inside the picture: BitBlt gives the destination's size as the source's, and a
      // record's size can disagree with the picture's own, and those draw the whole picture as before)
      const whole = rasterSize(dib.bytes, dib.mime);
      // (and nothing for a part that lies wholly outside it, as for a bitmap below)
      if (whole && !more.back && outside(sx, sw, whole.w, sy, sh, whole.h)) return;
      const inside = !!whole && sw > 0 && sh > 0 && sx >= 0 && sy >= 0 && sx + sw <= whole.w && sy + sh <= whole.h;
      if (whole && inside && (sx || sy || sw !== whole.w || sh !== whole.h)) {
        const m = mul(place, T);
        const id = `emfclip${++clipIds}`;
        defs.push(`<clipPath id="${id}"><rect width="1" height="1"/></clipPath>`);
        const opacity = blend && blend.constant < 255 ? ` opacity="${num(blend.constant / 255)}"` : '';
        put(`<g transform="matrix(${m.map(num).join(' ')})"${opacity}><g clip-path="url(#${id})"><image x="${fine(-sx / sw)}" y="${fine(-sy / sh)}" width="${fine(whole.w / sw)}" height="${fine(whole.h / sh)}" preserveAspectRatio="none" href="${href}"/></g></g>`);
        images++;
        return;
      }
    } else {
      // the part of the bitmap that is drawn (rows counted from the bottom, as Windows does, unless the record counts
      // them from the top or the bitmap is stored top row first); nothing when it lies wholly outside the bitmap
      let { w, h, rgba } = dib;
      // (but for a BitBlt or MaskBlt with a negative size, whose part is counted back from its corner: the bitmap is shown)
      if (!more.back && outside(sx, sw, w, sy, sh, h)) return;
      const x0 = Math.max(0, Math.min(w, sx));
      const y0 = Math.max(0, Math.min(h, fromTop || dib.topDown ? sy : h - sy - (sh || h)));
      if (w - x0 <= 0 || h - y0 <= 0) return;
      const w2 = Math.max(1, Math.min(w - x0, sw || w)), h2 = Math.max(1, Math.min(h - y0, sh || h));
      if (x0 || y0 || w2 !== w || h2 !== h) {
        const part = new Uint8Array(w2 * h2 * 4);
        for (let y = 0; y < h2; y++) part.set(rgba.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + w2) * 4), y * w2 * 4);
        rgba = part; w = w2; h = h2;
      }
      // TransparentBlt's color is left clear
      const clear = more.clear;
      // (compared as the bitmap would hold it: a 16-bit one has five or six bits a color)
      const held = heldBits(bmi);
      if (clear !== undefined) for (let i = 0; i < rgba.length; i += 4) if (((rgba[i] | (rgba[i + 1] << 8) | (rgba[i + 2] << 16)) & held) === (clear & held)) rgba[i + 3] = 0;
      if (blend || clear !== undefined) href = `data:image/png;base64,${base64(rgbaToPng(rgba, w, h))}`;
      else {
        if (pending) flush();
        // (drawn on what the bitmap record before it made in the same place, pixel on pixel: a picture is often
        // put down in two or three steps, one to clear its outline and one to fill it. Otherwise on what is under it)
        const key = mul(place, T).map(num).join(' ');
        const under = ground && ground.at === body.length && ground.place === key && ground.w === w && ground.h === h && ground.clip === s.clip ? ground : null;
        const on = under ?? { rgba: new Uint8Array(rgba.length), blank: !drawn, place: key, w, h, clip: s.clip, at: 0 };
        if (!under && !drawn && page?.place === key && page.clip === s.clip) for (let i = 0; i < on.rgba.length; i += 4) on.rgba.set(page.rgba, i);
        // (its operation told by its own byte: a flag such as CAPTUREBLT may stand beside it)
        if (mask) { if (!masked(on, rgba, w, h, op, mask, off, size)) return; }
        // (copied over whatever is there: the bitmap itself)
        else if (op === SRCCOPY >>> 16) on.rgba = rgba;
        else { const r = rasterOp(op, brushColor()); for (let i = 0; i < rgba.length; i += 4) combineAt(on, i, r, rgba); }
        const el = `<image width="1" height="1" preserveAspectRatio="none" transform="matrix(${key})" href="data:image/png;base64,${base64(rgbaToPng(shownPixels(on), w, h))}"/>`;
        if (under) body[body.length - 1] = el;
        else { put(el); images++; }
        on.at = body.length;
        ground = on;
        return;
      }
    }
    const m = mul(place, T);
    const opacity = blend && blend.constant < 255 ? ` opacity="${num(blend.constant / 255)}"` : '';
    put(`<image width="1" height="1" preserveAspectRatio="none" transform="matrix(${m.map(num).join(' ')})"${opacity} href="${href}"/>`);
    images++;
  };

  // ---- text
  /** `n` characters from `p` on, of one or two bytes, as far as the record goes. */
  const codesAt = (p: number, n: number, wide: boolean): number[] => {
    const codes: number[] = [];
    const step = wide ? 2 : 1, most = Math.min(n, Math.floor((recEnd - p) / step));
    for (let i = 0; i < most; i++) codes.push(wide ? dv.getUint16(p + i * step, true) : bytes[p + i]);
    return codes;
  };
  /** The text an EmrText object at `at` describes ([MS-EMF] 2.2.5), its string and advances counted from the start of the record at `o`. How many characters it read. */
  const text = (o: number, wide: boolean, at = o + 36): number => {
    if (at + 40 > recEnd) return 0;
    const n = u32(at + 8), options = u32(at + 16), offDx = u32(at + 36);
    const codes = options & 0x10 ? [] : codesAt(o + u32(at + 12), n, wide); // (glyph numbers, not characters: the font file would be needed)
    const pdy = (options & 0x2000) !== 0;
    const dx: number[] = [], up: number[] = [];
    if (offDx) for (let i = 0; i < codes.length; i++) {
      const p = o + offDx + i * (pdy ? 8 : 4);
      if (p + 4 > recEnd) break;
      dx.push(i32(p));
      if (pdy && p + 8 <= recEnd) up.push(i32(p + 4));
    }
    letters([i32(at), i32(at + 4)], codes, wide, options, [i32(at + 20), i32(at + 24), i32(at + 28), i32(at + 32)], dx, up);
    return codes.length;
  };
  /** EMR_SMALLTEXTOUT ([MS-EMF] 2.3.5.37): text with no advances; its rectangle is there unless ETO_NO_RECT, its characters one byte each with ETO_SMALL_CHARS: the low bytes of UTF-16, the high ones 0 (2.1.11), so not Windows-1252 (0x80 is U+0080, no euro sign). */
  const smallText = (o: number) => {
    if (o + 36 > recEnd) return;
    const n = u32(o + 16), options = u32(o + 20), bare = (options & 0x100) !== 0, small = (options & 0x200) !== 0;
    const p = o + (bare ? 36 : 52);
    if (p > recEnd) return;
    // (glyph numbers aren't characters, as in text())
    letters([i32(o + 8), i32(o + 12)], options & 0x10 ? [] : codesAt(p, n, !small), true, options, bare ? [0, 0, 0, 0] : [i32(o + 36), i32(o + 40), i32(o + 44), i32(o + 48)], []);
  };
  /** EMR_POLYTEXTOUTA and EMR_POLYTEXTOUTW ([MS-EMF] 2.3.5.32 and 2.3.5.33): several texts, one EmrText object after another. */
  const polyText = (o: number, wide: boolean) => {
    if (o + 40 > recEnd) return;
    const n = u32(o + 36);
    // (never more characters than the record has room for: a damaged one could have thousands of texts all naming one long string)
    let left = recEnd - o;
    for (let i = 0; i < n && left > 0 && o + 40 + (i + 1) * 40 <= recEnd; i++) left -= text(o, wide, o + 40 + i * 40);
  };
  /** Draw characters at `ref`, by the state's font, color and alignment; `r` and `options`: the record's rectangle and ETO_ flags; `up`: how far up each one moves the next (ETO_PDY; up is positive, as ExtTextOut takes it in Wine). */
  const letters = (ref: [number, number], codes: number[], wide: boolean, options: number, r: [number, number, number, number], dx: number[], up: number[] = []) => {
    // ETO_OPAQUE: the rectangle filled with the background color first, text or not (programs fill a plain rectangle by drawing no text)
    const rectOk = r[2] > r[0] && r[3] > r[1];
    if (options & 0x2 && rectOk) { fill(rectPath(r[0], r[1], r[2], r[3]), { color: s.bkColor, opacity: 1 }); backs++; }
    const f = s.font;
    const symbol = /^symbol$/i.test(f.face);
    // characters (joining surrogate pairs), each with its advance
    const chars: string[] = [], adv: number[] = [], rise: number[] = [];
    for (let i = 0; i < codes.length; i++) {
      let c = codes[i];
      if (c === 0) continue;
      let d = dx[i] ?? 0, u = up[i] ?? 0;
      if (wide && c >= 0xd800 && c < 0xe000) {
        // (half a pair without its other half, in a damaged file, is a replacement character)
        const low = c < 0xdc00 ? codes[i + 1] : undefined;
        if (low !== undefined && low >= 0xdc00 && low < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (low - 0xdc00); d += dx[i + 1] ?? 0; u += up[i + 1] ?? 0; i++; } else c = 0xfffd;
      }
      const ch = symbol ? symbolChar(c) : wide ? String.fromCodePoint(c) : c >= 0x80 && c < 0xa0 ? String.fromCharCode(WIN1252[c - 0x80] ?? c) : String.fromCharCode(c);
      chars.push(ch < ' ' ? ' ' : ch);
      adv.push(d);
      rise.push(u);
    }
    if (!chars.length) return;
    // right-to-left letters (Hebrew, Arabic) are given in the order they are written, each with its own advance, and
    // Windows puts them in the order they are seen (ExtTextOut's language processing, by the Unicode Bidirectional
    // Algorithm; ETO_RTLREADING 0x80, or TA_RTLREADING 0x100 in the text alignment, makes the piece run right to left),
    // unless told not to (ETO_IGNORELANGUAGE 0x1000). Placed one by one here, so put in that order first, Arabic joined (without advances, the SVG's reader orders them)
    const rtlReading = (options & 0x80) !== 0 || (s.textAlign & 0x100) !== 0;
    const reorder = (options & 0x1000) === 0 && (rtlReading || hasRtl(chars.join('')));
    if (reorder && dx.length) {
      const seen = visualText(chars.join(''), adv, rtlReading);
      // (by index, not spread: a long piece would be too many arguments)
      const letters = [...seen.text];
      letters.forEach((c, i) => { chars[i] = c; });
      seen.widths.forEach((w, i) => { adv[i] = w; });
      chars.length = letters.length; adv.length = seen.widths.length;
    }
    const em = (f.height < 0 ? -f.height : f.height > 0 ? f.height * 0.9 : 12);
    const sxLen = Math.hypot(T[0], T[1]) || 1, syLen = Math.hypot(T[2], T[3]) || 1;
    const size = em * syLen;
    const at: [number, number] = s.textAlign & 1 ? cp : ref;
    const px = X(at[0], at[1]), py = Y(at[0], at[1]);
    const angle = Math.atan2(T[1], T[0]) * (180 / Math.PI) - f.escapement / 10;
    const hasDx = dx.length > 0, climbs = hasDx && !reorder && rise.some((u) => u !== 0);
    const total = hasDx ? adv.reduce((a, b) => a + b, 0) * sxLen : chars.length * size * 0.55;
    const h = s.textAlign & 6;
    const start = h === 6 ? -total / 2 : h === 2 ? -total : 0;
    const v = s.textAlign & 24;
    const base = v === 24 ? 0 : v === 8 ? -0.212 * size : 0.905 * size;
    const tf = `translate(${num(px)} ${num(py)})${Math.abs(angle) > 0.01 ? ` rotate(${num(angle)})` : ''}`;
    // ETO_CLIPPED (0x4): the text, and the background behind it, cut to the record's rectangle as well as the clip
    // (one clip for each rectangle within one clip: an Office table's cells clip every text to its cell)
    let clip = s.clip;
    if (options & 0x4 && rectOk) {
      const d = rectPath(r[0], r[1], r[2], r[3]), key = `${s.clip ?? ''}\u0000${d}`;
      clip = textClips.get(key) ?? addClip(d);
      textClips.set(key, clip);
    }
    if (!(options & 0x2) && s.bkOpaque) {
      put(`<rect transform="${tf}" x="${num(start)}" y="${num(base - 0.905 * size)}" width="${num(total)}" height="${num(1.117 * size)}" fill="${s.bkColor}"/>`, clip);
    }
    let xs = '', ys = num(base);
    if (hasDx) {
      let x = start;
      xs = chars.map((_, i) => { const v = num(x); x += adv[i] * sxLen; return v; }).join(' ');
      // (each character's own step up as well; not known for letters put in another order)
      if (climbs) { let y = base; ys = chars.map((_, i) => { const v = num(y); y -= rise[i] * syLen; return v; }).join(' '); }
    }
    // (a piece that runs right to left with no advances, ordered by the SVG's reader: direction="rtl" makes its spaces,
    // punctuation and numbers fall as Windows puts them, and its anchor is turned round with it, so the reference point
    // is still its left edge for TA_LEFT and its right edge for TA_RIGHT: SVG 1.1, 10.9.1 text-anchor, start and end
    // follow the direction)
    const rtlBare = rtlReading && (options & 0x1000) === 0 && !hasDx;
    const anchor = hasDx ? '' : rtlBare ? ` text-anchor="${h === 6 ? 'middle' : h === 2 ? 'start' : 'end'}" direction="rtl"` : h === 0 ? '' : ` text-anchor="${h === 6 ? 'middle' : 'end'}"`;
    const deco = [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].filter(Boolean).join(' ');
    // (the face's name quoted: a name with an apostrophe or a comma stays one name)
    const family = [...new Set([symbol ? 'Arial' : f.face || 'Arial', 'Arial', 'Helvetica'])].map(cssFamily).concat('sans-serif').join(', ');
    // (no advances: the anchor places it, so the estimated offset isn't taken off as well)
    const putText = (el: string, clip: string | null, held: boolean) => { if (held) pathTexts.push({ el, clip, color: s.textColor }); else put(el, clip); };
    putText(`<text transform="${tf}" x="${hasDx ? xs : anchor ? '0' : num(start)}" y="${ys}" font-family="${esc(family)}"` +
      ` font-size="${num(size)}"${f.weight >= 600 ? ' font-weight="bold"' : ''}${f.italic ? ' font-style="italic"' : ''}` +
      `${deco ? ` text-decoration="${deco}"` : ''}${anchor}${reorder && hasDx ? ' direction="ltr" unicode-bidi="bidi-override"' : ''} ${inPath ? PAINT : `fill="${s.textColor}"`} xml:space="preserve">${esc(chars.join(''))}</text>`, clip, inPath);
    if (s.textAlign & 1) cp = [cp[0] + (hasDx ? adv.reduce((a, b) => a + b, 0) : 0), cp[1] - (climbs ? rise.reduce((a, b) => a + b, 0) * (T[3] < 0 ? -1 : 1) : 0)];
  };

  /**
   * Where a BitBlt or MaskBlt record at `o` draws, and what of its bitmap, which it takes at the destination's size. With a
   * negative width or height both go left or up from their corner, so the picture isn't mirrored: each is counted from its other corner.
   */
  const sameSize = (o: number): { dest: [number, number, number, number]; src: [number, number, number, number]; by: [number, number] } => {
    const w = i32(o + 32), h = i32(o + 36), bx = Math.min(0, w), by = Math.min(0, h);
    return { dest: [i32(o + 24) + bx, i32(o + 28) + by, Math.abs(w), Math.abs(h)], src: [i32(o + 44) + bx, i32(o + 48) + by, Math.abs(w), Math.abs(h)], by: [bx, by] };
  };

  /**
   * The part of the bitmap a record names (`src`), in the bitmap's own pixels: its corner and size are in the units of the
   * device context it was copied from, whose transform the record keeps at `at` (XformSrc, [MS-EMF] 2.3.1). One that is
   * damaged, or turns or slants the bitmap, is passed over.
   */
  const inSource = (at: number, src: [number, number, number, number]): [number, number, number, number] => {
    if (at + 24 > recEnd) return src;
    const [a, b, c, d, e, f] = [0, 4, 8, 12, 16, 20].map((k) => dv.getFloat32(at + k, true));
    if (![a, d, e, f].every((v) => Number.isFinite(v) && Math.abs(v) < 1e6) || !a || !d || b || c) return src;
    const x = Math.round(src[0] * a + e), y = Math.round(src[1] * d + f);
    // (a part under half a pixel is one pixel: 0 stands for the rest of the bitmap)
    const long = (n: number, end: number, by: number) => end || Math.sign(n * by);
    return [x, y, long(src[2], Math.round((src[0] + src[2]) * a + e) - x, a), long(src[3], Math.round((src[1] + src[3]) * d + f) - y, d)];
  };

  /** The mask of a MaskBlt or PlgBlt record, whose fields start at `at`; none when it has no bitmap. */
  const maskAt = (at: number, back = 0xaa): BlitMask | undefined => (!u32(at + 16) ? undefined : { back, x: i32(at), y: i32(at + 4), bmiOff: u32(at + 12), bmiSize: u32(at + 16), bitsOff: u32(at + 20), bitsSize: u32(at + 24) });

  const regionRects = (o: number, len: number): string => {
    if (len < 32) return '';
    const count = u32(o + 8);
    let d = '';
    for (let i = 0; i < count && o + 32 + i * 16 + 16 <= recEnd; i++) {
      const p = o + 32 + i * 16;
      d += deviceRect(i32(p), i32(p + 4), i32(p + 8), i32(p + 12));
    }
    return d;
  };

  // ---- play the records (and keep the EMF+ in the comments, for files with nothing else)
  const plus: Uint8Array[] = [];
  let off = 0;
  for (let count = 0; off + 8 <= bytes.length && count < 2_000_000; count++) {
    const type = u32(off), size = u32(off + 4);
    if (size < 8 || off + size > bytes.length) break;
    const o = off;
    off += size;
    recEnd = o + size;
    switch (type) {
      case 14: off = bytes.length; break; // EOF
      // ---- lines and shapes
      case 2: case 85: { // PolyBezier
        const pts = points(o + 28, u32(o + 24), type === 85);
        if (pts.length) openFigure(bezierFrom(pts.slice(1), pts[0]));
        break;
      }
      case 3: case 86: { // Polygon
        const pts = points(o + 28, u32(o + 24), type === 86);
        if (pts.length > 1) closedFigure(lineFrom(pts, null));
        break;
      }
      case 4: case 87: { // Polyline
        const pts = points(o + 28, u32(o + 24), type === 87);
        if (pts.length > 1) openFigure(lineFrom(pts, null));
        break;
      }
      case 5: case 88: { // PolyBezierTo
        const pts = points(o + 28, u32(o + 24), type === 88);
        if (pts.length >= 3) { continueFigure(bezierFrom(pts, cp)); cp = pts[Math.floor(pts.length / 3) * 3 - 1]; }
        break;
      }
      case 6: case 89: { // PolylineTo
        const pts = points(o + 28, u32(o + 24), type === 89);
        if (pts.length) { continueFigure(lineFrom(pts, cp)); cp = pts[pts.length - 1]; }
        break;
      }
      case 7: case 8: case 90: case 91: { // PolyPolyline, PolyPolygon
        const short = type >= 90, closed = type === 8 || type === 91;
        // (the counts of points held by a damaged record can be more than the record has room for)
        const polys = Math.min(u32(o + 24), Math.max(0, (size - 32) >> 2)), total = u32(o + 28);
        const all = points(o + 32 + polys * 4, total, short);
        let at = 0, d = '';
        for (let i = 0; i < polys; i++) {
          const n = u32(o + 32 + i * 4);
          const pts = all.slice(at, at + n);
          at += n;
          if (pts.length < 2) continue;
          if (closed) d += lineFrom(pts, null) + 'Z';
          else openFigure(lineFrom(pts, null));
        }
        if (closed && d) { if (inPath) path.push(d); else fillStroke(d); }
        break;
      }
      case 56: case 92: { // PolyDraw: points, each with how to reach it
        const short = type === 92, n = u32(o + 24);
        const pts = points(o + 28, n, short);
        const kinds = o + 28 + n * (short ? 4 : 8);
        let d = '';
        for (let i = 0; i < pts.length; i++) {
          const kindAt = (j: number) => (kinds + j < recEnd ? bytes[kinds + j] : 2);
          const k = kindAt(i);
          // (a Bézier's close flag is on its end point, the third of its points)
          let closes = !!(k & 1);
          if ((k & 6) === 6) d += `M${P(...pts[i])}`;
          else if ((k & 6) === 4 && i + 2 < pts.length) { d += `${d ? '' : `M${P(...cp)}`}C${P(...pts[i])} ${P(...pts[i + 1])} ${P(...pts[i + 2])}`; i += 2; closes = !!(kindAt(i) & 1); }
          else d += (d ? 'L' : `M${P(...cp)}L`) + P(...pts[i]);
          if (closes) d += 'Z';
          cp = pts[i];
        }
        if (d) openFigure(d);
        break;
      }
      case 27: // MoveToEx
        cp = [i32(o + 8), i32(o + 12)];
        if (inPath) path.push(`M${P(...cp)}`);
        break;
      case 54: { // LineTo
        const to: [number, number] = [i32(o + 8), i32(o + 12)];
        continueFigure(`M${P(...cp)}L${P(...to)}`);
        cp = to;
        break;
      }
      case 15: { // SetPixelV
        const x = i32(o + 8), y = i32(o + 12);
        put(`<rect x="${num(X(x, y))}" y="${num(Y(x, y))}" width="1" height="1" fill="${colorRef(u32(o + 16))}"/>`);
        break;
      }
      case 42: closedFigure(ellipse(i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 20)).slice(0, -1)); break;
      case 43: { // Rectangle
        const [l, t, r, b] = [i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 20)];
        closedFigure(`M${P(l, t)}L${P(r, t)}L${P(r, b)}L${P(l, b)}`);
        break;
      }
      case 44: { // RoundRect
        // (a box given right to left or bottom to top is the same box: put in order, or the corners cross)
        const [x1, y1, x2, y2] = [i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 20)];
        const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), b = Math.max(y1, y2);
        const rx = Math.min((r - l) / 2, Math.abs(i32(o + 24)) / 2), ry = Math.min((b - t) / 2, Math.abs(i32(o + 28)) / 2);
        const kx = K * rx, ky = K * ry;
        closedFigure(`M${P(l + rx, t)}L${P(r - rx, t)}C${P(r - rx + kx, t)} ${P(r, t + ry - ky)} ${P(r, t + ry)}` +
          `L${P(r, b - ry)}C${P(r, b - ry + ky)} ${P(r - rx + kx, b)} ${P(r - rx, b)}` +
          `L${P(l + rx, b)}C${P(l + rx - kx, b)} ${P(l, b - ry + ky)} ${P(l, b - ry)}` +
          `L${P(l, t + ry)}C${P(l, t + ry - ky)} ${P(l + rx - kx, t)} ${P(l + rx, t)}`);
        break;
      }
      case 45: case 46: case 47: case 55: { // Arc, Chord, Pie, ArcTo
        const box = [i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 20)] as const;
        const pts = arcPoints(...box, i32(o + 24), i32(o + 28), i32(o + 32), i32(o + 36));
        if (type === 45) openFigure(lineFrom(pts, null));
        else if (type === 55) { continueFigure(lineFrom(pts, cp)); cp = pts[pts.length - 1]; }
        else if (type === 46) closedFigure(lineFrom(pts, null));
        else closedFigure(lineFrom(pts, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]));
        break;
      }
      case 41: { // AngleArc
        const cx = i32(o + 8), cy = i32(o + 12), r = u32(o + 16), a0 = dv.getFloat32(o + 20, true), sweep0 = dv.getFloat32(o + 24, true);
        // (a sweep that is not a number, or is many turns, is no arc to draw point by point: one turn at most)
        if (!Number.isFinite(a0) || !Number.isFinite(sweep0)) break;
        const sweep = Math.max(-360, Math.min(360, sweep0));
        const pts: [number, number][] = [];
        const n = Math.max(4, Math.ceil(Math.abs(sweep) / 5));
        for (let i = 0; i <= n; i++) { const a = ((a0 + (sweep * i) / n) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy - r * Math.sin(a)]); }
        continueFigure(lineFrom(pts, cp));
        cp = pts[pts.length - 1];
        break;
      }
      // ---- paths
      case 59: inPath = true; path = []; pathTexts = []; break; // BeginPath
      case 60: inPath = false; break; // EndPath
      case 68: inPath = false; path = []; pathTexts = []; break; // AbortPath
      case 61: if (path.length) path.push('Z'); break; // CloseFigure
      case 62: fill(path.join('')); path = []; pathText(s.brush.color ? `fill="${s.brush.color}"` : null); break; // FillPath
      case 63: { // StrokeAndFillPath
        fillStroke(path.join('')); path = [];
        const line = strokeAttrs(s.pen);
        pathText(s.brush.color || line ? `${s.brush.color ? `fill="${s.brush.color}"` : 'fill="none"'}${line ? line.replace('fill="none"', '') : ''}` : null);
        break;
      }
      case 64: stroke(path.join('')); path = []; pathText(strokeAttrs(s.pen)); break; // StrokePath
      case 67: { // SelectClipPath
        const d = path.join('');
        if (d) s.clip = combineClip(d, s.fillRule, u32(o + 8));
        // letters as the clip (picture- or gradient-filled text): their outlines can't be a clip
        // here, so the letters are drawn in their text colour rather than lost
        const held = pathTexts;
        pathTexts = [];
        for (const t of held) put(t.el.replace(PAINT, `fill="${t.color}"`), t.clip);
        path = [];
        break;
      }
      // ---- regions
      case 71: case 74: { // FillRgn, PaintRgn
        const len = u32(o + 24);
        const brushObj = type === 71 ? objects.get(u32(o + 28)) : undefined;
        const d = regionRects(o + (type === 71 ? 32 : 28), len);
        if (d) fill(d, brushObj?.kind === 'brush' ? brushObj.brush : s.brush);
        break;
      }
      // ---- clipping
      case 30: s.clip = addClip(rectPath(i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 20))); break; // IntersectClipRect
      case 29: s.clip = addClip(everywhere() + rectPath(i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 20)), 'evenodd'); break;
      case 28: s.metaClip = s.clip; break; // SetMetaRgn
      case 75: { // ExtSelectClipRgn
        const len = u32(o + 8), mode = u32(o + 12);
        const d = regionRects(o + 16, len);
        // (RGN_COPY with no region data: the default clip, [MS-EMF] 2.3.2.2 and ExtSelectClipRgn;
        // a region that is there but holds no rectangles is empty: ANDed or copied, nothing shows)
        if (mode === 5 && len === 0) s.clip = s.metaClip;
        else if (d) s.clip = combineClip(d, 'nonzero', mode);
        else if (len >= 32 && (mode === 1 || mode === 5)) s.clip = emptyClip();
        break;
      }
      // ---- the coordinate mapping
      case 17: s.mapMode = u32(o + 8); update(); break;
      case 9: s.wExt = [i32(o + 8), i32(o + 12)]; update(); break;
      case 10: s.wOrg = [i32(o + 8), i32(o + 12)]; update(); break;
      case 11: s.vExt = [i32(o + 8), i32(o + 12)]; update(); break;
      case 12: s.vOrg = [i32(o + 8), i32(o + 12)]; update(); break;
      case 31: case 32: { // ScaleViewportExtEx, ScaleWindowExtEx
        const k: [number, number] = [i32(o + 8) / (i32(o + 12) || 1), i32(o + 16) / (i32(o + 20) || 1)];
        if (type === 31) s.vExt = [s.vExt[0] * k[0], s.vExt[1] * k[1]]; else s.wExt = [s.wExt[0] * k[0], s.wExt[1] * k[1]];
        update();
        break;
      }
      case 35: case 36: { // SetWorldTransform, ModifyWorldTransform
        const x: M = [0, 4, 8, 12, 16, 20].map((k) => dv.getFloat32(o + 8 + k, true)) as M;
        const mode = type === 35 ? 4 : u32(o + 32);
        s.world = mode === 1 ? IDENTITY : mode === 2 ? mul(x, s.world) : mode === 3 ? mul(s.world, x) : x;
        update();
        break;
      }
      case 33: saved.push({ ...s }); break; // SaveDC
      case 34: { // RestoreDC
        const k = i32(o + 8);
        const at = k < 0 ? saved.length + k : k - 1;
        if (at >= 0 && at < saved.length) { s = saved[at]; saved.length = at; update(); }
        break;
      }
      // ---- settings
      case 18: s.bkOpaque = u32(o + 8) === 2; break;
      case 19: s.fillRule = u32(o + 8) === 2 ? 'nonzero' : 'evenodd'; break;
      case 22: s.textAlign = u32(o + 8); break;
      case 24: s.textColor = colorRef(u32(o + 8)); break;
      case 25: s.bkColor = colorRef(u32(o + 8)); break;
      case 57: s.arcClockwise = u32(o + 8) === 2; break;
      case 58: { const v = u32(o + 8); s.miter = v > 0 && v < 1000 ? v : dv.getFloat32(o + 8, true) || 10; break; }
      // ---- pens, brushes and fonts
      case 38: { // CreatePen
        const style = u32(o + 12), width = i32(o + 16);
        objects.set(u32(o + 8), { kind: 'pen', pen: { style, width, color: colorRef(u32(o + 24)), cosmetic: width === 0, dashes: [] } });
        break;
      }
      case 95: { // ExtCreatePen
        const style = u32(o + 28), width = u32(o + 32), brushStyle = u32(o + 36), nDash = u32(o + 48);
        const dashes: number[] = [];
        for (let i = 0; i < nDash && o + 52 + i * 4 + 4 <= o + size; i++) dashes.push(u32(o + 52 + i * 4));
        const geometric = (style & 0xf0000) === 0x10000;
        objects.set(u32(o + 8), { kind: 'pen', pen: { style: brushStyle === 1 ? 5 : style, width, color: colorRef(u32(o + 40)), cosmetic: !geometric, dashes } });
        break;
      }
      case 39: { // CreateBrushIndirect
        const style = u32(o + 12);
        objects.set(u32(o + 8), { kind: 'brush', brush: { color: style === 1 ? null : colorRef(u32(o + 16)), opacity: style === 2 ? 0.35 : 1 } });
        break;
      }
      case 93: case 94: { // CreateMonoBrush, CreateDIBPatternBrushPt: the pattern's average colour
        const inside = u32(o + 16) + u32(o + 20) <= size && u32(o + 24) + u32(o + 28) <= size;
        const bmi = inside ? bytes.subarray(o + u32(o + 16), o + u32(o + 16) + u32(o + 20)) : null, bits = inside ? bytes.subarray(o + u32(o + 24), o + u32(o + 24) + u32(o + 28)) : null;
        // (a pattern's pixels count toward the most a picture decodes, as its bitmaps' do)
        const n = bmi && bits ? dibPixels(bmi, bits) : null;
        const dib = bmi && bits && n !== null && room(n) ? decodeDib(bmi, bits) : null;
        let color = '#808080';
        if (dib?.kind === 'rgba') {
          const sum = [0, 0, 0];
          for (let i = 0; i < dib.rgba.length; i += 4) { sum[0] += dib.rgba[i]; sum[1] += dib.rgba[i + 1]; sum[2] += dib.rgba[i + 2]; }
          const n = dib.rgba.length / 4 || 1;
          color = '#' + sum.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('');
        }
        objects.set(u32(o + 8), { kind: 'brush', brush: { color, opacity: 1 } });
        break;
      }
      case 82: { // ExtCreateFontIndirectW
        let face = '';
        for (let i = 0; i < 32; i++) {
          const c = dv.getUint16(o + 40 + i * 2, true);
          if (!c) break;
          face += String.fromCharCode(c);
        }
        objects.set(u32(o + 8), {
          kind: 'font',
          font: { height: i32(o + 12), escapement: i32(o + 20), weight: i32(o + 28), italic: bytes[o + 32] !== 0, underline: bytes[o + 33] !== 0, strike: bytes[o + 34] !== 0, face },
        });
        break;
      }
      case 37: { // SelectObject
        const h = u32(o + 8);
        const obj = h & 0x80000000 ? (h & 0x7fffffff) >= 10 && (h & 0x7fffffff) <= 17 ? { kind: 'font' as const, font: SYSTEM_FONT } : STOCK[h & 0x7fffffff] : objects.get(h);
        if (obj?.kind === 'pen') s.pen = obj.pen;
        else if (obj?.kind === 'brush') s.brush = obj.brush;
        else if (obj?.kind === 'font') s.font = obj.font;
        break;
      }
      case 40: objects.delete(u32(o + 8)); break; // DeleteObject
      // ---- text
      case 83: text(o, false); break;
      case 84: text(o, true); break;
      case 96: polyText(o, false); break;
      case 97: polyText(o, true); break;
      case 108: smallText(o); break;
      // ---- bitmaps
      case 76: case 77: case 114: { // BitBlt, StretchBlt, AlphaBlend
        const rop = type === 114 ? SRCCOPY : u32(o + 40);
        const { dest, src, by } = type === 76 ? sameSize(o) : { by: [0, 0], dest: [i32(o + 24), i32(o + 28), i32(o + 32), i32(o + 36)] as [number, number, number, number], src: [i32(o + 44), i32(o + 48), i32(o + 100), i32(o + 104)] as [number, number, number, number] };
        // AlphaBlend's BLENDFUNCTION ([MS-EMF] 2.3.1.1): SrcConstantAlpha at byte 42, AlphaFormat (1: AC_SRC_ALPHA) at 43
        const blend = type === 114 ? { constant: bytes[o + 42], perPixel: bytes[o + 43] === 1 } : undefined;
        bitmap(o, size, u32(o + 84), u32(o + 88), u32(o + 92), u32(o + 96), rop, dest, inSource(o + 52, src), blend, true, blend ? { whole: src } : { back: by[0] < 0 || by[1] < 0 });
        break;
      }
      case 78: { // MaskBlt ([MS-EMF] EMR_MASKBLT)
        if (size < 128) break;
        // (two operations: the low three bytes where the mask is 1, the high one where it is 0, as Windows' own MAKEROP4 packs
        // them, wingdi.h; without a mask the first is for all of it. The bitmap is taken at the destination's size)
        const mask = maskAt(o + 100, bytes[o + 43]);
        if (bytes[o + 42] === 0xaa && (!mask || mask.back === 0xaa)) break;
        const { dest, src, by } = sameSize(o);
        if (mask) { mask.x += by[0]; mask.y += by[1]; }
        bitmap(o, size, u32(o + 84), u32(o + 88), u32(o + 92), u32(o + 96), u32(o + 40) & 0xffffff, dest, inSource(o + 52, src), undefined, true, { mask, back: by[0] < 0 || by[1] < 0 });
        break;
      }
      case 79: { // PlgBlt: three corners of a parallelogram, the picture's upper left, upper right and lower left ([MS-EMF] EMR_PLGBLT)
        if (size < 140) break;
        const [ax, ay, bx, by, cx, cy] = [24, 28, 32, 36, 40, 44].map((at) => i32(o + at));
        const src: [number, number, number, number] = [i32(o + 48), i32(o + 52), i32(o + 56), i32(o + 60)];
        bitmap(o, size, u32(o + 96), u32(o + 100), u32(o + 104), u32(o + 108), SRCCOPY, [ax, ay, bx - ax, cy - ay], inSource(o + 64, src), undefined, true,
          { mask: maskAt(o + 112), to: [bx - ax, by - ay, cx - ax, cy - ay, ax, ay] });
        break;
      }
      case 116: { // TransparentBlt: the pixels of one color left out ([MS-EMF] EMR_TRANSPARENTBLT)
        if (size < 108) break;
        const src: [number, number, number, number] = [i32(o + 44), i32(o + 48), i32(o + 100), i32(o + 104)];
        bitmap(o, size, u32(o + 84), u32(o + 88), u32(o + 92), u32(o + 96), SRCCOPY, [i32(o + 24), i32(o + 28), i32(o + 32), i32(o + 36)],
          inSource(o + 52, src), undefined, true, { whole: src, clear: u32(o + 40) & 0xffffff });
        break;
      }
      case 80: { // SetDIBitsToDevice
        const dest: [number, number, number, number] = [i32(o + 24), i32(o + 28), i32(o + 40), i32(o + 44)];
        bitmap(o, size, u32(o + 48), u32(o + 52), u32(o + 56), u32(o + 60), SRCCOPY, dest, [i32(o + 32), i32(o + 36), i32(o + 40), i32(o + 44)]);
        break;
      }
      case 81: { // StretchDIBits
        const dest: [number, number, number, number] = [i32(o + 24), i32(o + 28), i32(o + 72), i32(o + 76)];
        bitmap(o, size, u32(o + 48), u32(o + 52), u32(o + 56), u32(o + 60), u32(o + 68), dest, [i32(o + 32), i32(o + 36), i32(o + 40), i32(o + 44)]);
        break;
      }
      case 70: // Comment: EMF+ records after the "EMF+" identifier
        if (size >= 16 && u32(o + 8) >= 4 && u32(o + 12) === 0x2b464d45) plus.push(bytes.subarray(o + 16, o + 12 + Math.min(u32(o + 8), size - 12)));
        break;
      default: break; // palettes, colour management
    }
  }
  flush();
  if (openClip) body.push('</g>');
  // (a background fills its rectangle even where the letters over it can't be drawn, being glyph numbers: then the EMF+
  // has the drawing, over what the backgrounds filled)
  if (drawn === backs && plus.length) {
    const metafile = (b: Uint8Array) => (depth < MOST_DEEP ? playEmf(b, depth + 1) : null);
    const got = playEmfPlus(plus, [fx, fy, fw, fh], { png: rgbaToPng, base64, metafile }, clipIds);
    pushAll(defs, got.defs);
    pushAll(body, got.body);
    drawn += got.images;
    images += got.images;
    // (and the picture is what the EMF+ drew, not its background: a photo is still a photo)
    if (got.images) images += backs;
  }
  if (!drawn) return null;
  const W = fw / pxPerPt, H = fh / pxPerPt;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(W)}pt" height="${num(H)}pt" viewBox="${num(fx)} ${num(fy)} ${num(fw)} ${num(fh)}">` +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') + body.join('') + '</svg>';
  return { svg, w: W, h: H, frame: { x: fx, y: fy, w: fw, h: fh }, vectors: drawn - images };
}

/** The size of an EMF picture in points, from its frame. */
export function emfSize(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length < 40) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = ((dv.getInt32(32, true) - dv.getInt32(24, true)) / 2540) * 72, h = ((dv.getInt32(36, true) - dv.getInt32(28, true)) / 2540) * 72;
  return w > 0 && h > 0 ? { w, h } : null;
}

// Windows-1252 characters 0x80–0x9F (EXTTEXTOUTA text)
const WIN1252 = [0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178];
