// The stand-in picture the writers (Word, PowerPoint) put where a drawing's picture could not be made, so the drawing
// stays in the file at its place and size, with its editable chemistry (see picture-note.ts for the note they give).

import { zlibSync } from 'fflate';
import { inflateCapped } from './inflate-capped';
import { crc32 } from '../render/emf-read';
import type { Contents } from '../model';

/** The room kept round a drawing's atoms, and the least size of a stand-in, in points. */
const PAD = 8, LEAST = 24, MOST = 14400, FAR = 1e9;

/** The box, in the drawing's points, that its atoms, text, arrows and shapes take (with a little room); null when it has none. */
export function placeholderBox(contents: Contents): { x1: number; y1: number; x2: number; y2: number } | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < x1) x1 = x;
    if (x > x2) x2 = x;
    if (y < y1) y1 = y;
    if (y > y2) y2 = y;
  };
  for (const a of contents.atoms) add(a.x, a.y);
  for (const c of contents.captions) add(c.x, c.y);
  for (const a of contents.arrows) { add(a.tail.x, a.tail.y); add(a.head.x, a.head.y); }
  for (const s of contents.shapes) { add(s.x1, s.y1); add(s.x2, s.y2); }
  if (x1 > x2) return null;
  // (coordinates near the limit of a number give a span that is not one: the size is kept within what a page holds, and the middle is halved before it is added)
  const size = (span: number) => (Number.isFinite(span) ? Math.min(MOST, Math.max(LEAST, span + 2 * PAD)) : MOST);
  const w = size(x2 - x1), h = size(y2 - y1);
  const mid = (a: number, b: number) => (Number.isFinite(a / 2 + b / 2) ? a / 2 + b / 2 : 0);
  // (a middle far out is brought in: past about 1e16 adding half a size to it changes nothing, and the box would have no size)
  const near = (v: number) => Math.max(-FAR, Math.min(FAR, v));
  const cx = near(mid(x1, x2)), cy = near(mid(y1, y2));
  return { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 };
}

/**
 * The size, in points, of the stand-in for a drawing whose picture could not be made: its figure's
 * area when it has one, else the box its parts take.
 */
export function placeholderSize(contents: Contents, frame?: { w: number; h: number }): { w: number; h: number } {
  // (a figure's area read from a damaged file may be no number or past what a page holds)
  // (within what a page holds, and never so small that the picture has no size)
  if (frame && Number.isFinite(frame.w) && Number.isFinite(frame.h) && frame.w > 0 && frame.h > 0) return { w: Math.min(MOST, Math.max(LEAST, frame.w)), h: Math.min(MOST, Math.max(LEAST, frame.h)) };
  const b = placeholderBox(contents);
  return b ? { w: b.x2 - b.x1, h: b.y2 - b.y1 } : { w: LEAST, h: LEAST };
}

/** A drawing's scale for a writer to multiply its size by: its own within a range a page holds, else 1 (a damaged file's). */
export { pictureScale } from '../document/picture-scale';

/** A light gray SVG of the box, the stand-in where PowerPoint shows an SVG with a PNG beside it. */
export function placeholderSvg(w: number, h: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#eeeeee"/></svg>`;
}

let placeholderBytes: Uint8Array | null = null;

/** A one-pixel light gray PNG, shown stretched to the drawing's size where its picture could not be made. */
export function placeholderPng(): Uint8Array {
  // (a copy each time: what a writer does with the bytes can't change the next one's)
  return (placeholderBytes ??= makePng()).slice();
}

/**
 * Whether a PNG is the stand-in: one light gray pixel (#eeeeee, opaque), however it is encoded, so a stand-in that
 * another program wrote again (PowerPoint's Compress Pictures, as gray, palette or RGBA) is still known for one.
 * Read from the file's own chunks (PNG, ISO/IEC 15948, 11.2: IHDR, PLTE, IDAT, tRNS); anything else is not the stand-in.
 */
export function isPlaceholderPng(png: Uint8Array): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.length < 33 || png.length > 4096 || sig.some((b, i) => png[i] !== b)) return false;
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let ihdr: Uint8Array | null = null, plte: Uint8Array | null = null, trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  // bounded: each chunk moves on by at least its 12 bytes of length, type and check, in a file of at most 4,096 bytes
  for (let at = 8; at + 12 <= png.length;) {
    const len = v.getUint32(at);
    if (at + 12 + len > png.length) return false;
    const type = String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]);
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') ihdr = data;
    else if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  if (!ihdr || ihdr.length < 13 || !idat.length) return false;
  const h = new DataView(ihdr.buffer, ihdr.byteOffset, 13);
  // (one pixel, not interlaced, at a bit depth its colour type allows: ISO/IEC 15948, 11.2.2, Table 11.1)
  const depth = ihdr[8], kind = ihdr[9];
  const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (h.getUint32(0) !== 1 || h.getUint32(4) !== 1 || ihdr[12] !== 0 || !depths[kind]?.includes(depth)) return false;
  const all = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  let k = 0;
  for (const d of idat) { all.set(d, k); k += d.length; }
  // (one pixel unpacks to at most 9 bytes: a filter byte and 8 for 16-bit RGBA)
  const raw = inflateCapped(all, { most: 64 });
  if (!raw) return false;
  // (one row of one pixel: its filter byte, then the pixel; with nothing left of it or above it, every filter leaves the pixel as it is)
  const px = raw.subarray(1);
  const samples = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[kind];
  if (px.length < Math.ceil((samples * depth) / 8)) return false;
  // (a sample: below 8 bits, the first byte's top bits; 16 bits, two bytes, the high one first: 7.1, 7.2)
  const sample = (i: number) => (depth < 8 ? (px[0] >> (8 - depth)) & ((1 << depth) - 1) : depth === 16 ? (px[2 * i] << 8) | px[2 * i + 1] : px[i]);
  const top = depth === 16 ? 0xffff : 255;
  const max = (1 << depth) - 1;
  // (a sample is #ee, or opaque, at its own bit depth: 0xee scaled to it, 13.12; #ee is 14 of 15 at 4 bits, 0xeeee at 16)
  const isEe = (v: number, of = max) => v * 255 === 0xee * of;
  const word = (b: Uint8Array, i: number) => (b[2 * i] << 8) | b[2 * i + 1];
  switch (kind) {
    case 0: return isEe(sample(0)) && !(trns && trns.length >= 2 && word(trns, 0) === sample(0));
    case 2: return [0, 1, 2].every((i) => isEe(sample(i))) && !(trns && trns.length >= 6 && [0, 1, 2].every((i) => word(trns, i) === sample(i)));
    case 3: {
      const i = sample(0);
      return !!plte && plte.length >= 3 * i + 3 && [0, 1, 2].every((c) => isEe(plte[3 * i + c], 255)) && (!trns || i >= trns.length || trns[i] === 255);
    }
    case 4: return isEe(sample(0)) && sample(1) === top;
    case 6: return [0, 1, 2].every((i) => isEe(sample(i))) && sample(3) === top;
    default: return false;
  }
}

function makePng(): Uint8Array {
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const h = new DataView(ihdr.buffer);
  h.setUint32(0, 1); h.setUint32(4, 1);
  ihdr[8] = 8; ihdr[9] = 2; // 8 bits a channel, RGB
  const raw = new Uint8Array([0, 0xee, 0xee, 0xee]); // filter 0, one light gray pixel
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { png.set(p, at); at += p.length; }
  return png;
}

/** What stands in for a drawing's picture where it could not be made: a light gray picture at the drawing's size. */
export function placeholderPicture(contents: Contents, frame?: { w: number; h: number }): { png: Uint8Array; w: number; h: number } {
  return { png: placeholderPng(), ...placeholderSize(contents, frame) };
}
