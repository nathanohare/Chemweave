// A picture's look in 64 bits (an "average hash"): the picture shrunk to 8 by 8 cells of grey, each
// cell a 1 where it is lighter than the picture's average. A picture saved again smaller, or
// compressed again, keeps nearly all its bits; another picture of the same shape doesn't. Used to
// tell a structure's own picture that Word compressed from another put in its place.

import { unzlibSync } from 'fflate';

const SIDE = 8;

/**
 * The average hash of a PNG file (ISO/IEC 15948: every colour type and bit depth, not interlaced),
 * as 16 hex digits, see-through parts taken as on white; null when it can't be read.
 */
export function pngAverageHash(png: Uint8Array): string | null {
  try {
    return hashOf(png);
  } catch {
    return null;
  }
}

/** How many of two hashes' 64 bits differ (64 when either can't be compared). */
export function hashDistance(a: string, b: string): number {
  if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) return 64;
  let n = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    for (; x; x &= x - 1) n++;
  }
  return n;
}

function hashOf(b: Uint8Array): string | null {
  if (b.length < 33 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 8, w = 0, h = 0, depth = 0, type = 0;
  let palette: Uint8Array | null = null, trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (at + 8 <= b.length) {
    const len = dv.getUint32(at), name = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
    const body = b.subarray(at + 8, Math.min(b.length, at + 8 + len));
    if (name === 'IHDR') {
      if (body.length < 13) return null;
      w = dv.getUint32(at + 8); h = dv.getUint32(at + 12); depth = body[8]; type = body[9];
      if (body[12] !== 0) return null;
    } else if (name === 'PLTE') palette = body;
    else if (name === 'tRNS') trns = body;
    else if (name === 'IDAT') idat.push(body);
    else if (name === 'IEND') break;
    at += 12 + len;
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (!channels || !w || !h || !idat.length || ![1, 2, 4, 8, 16].includes(depth) || w * h > 64e6) return null;
  if (type === 3 && !palette) return null;
  const all = new Uint8Array(idat.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of idat) { all.set(x, o); o += x.length; }
  const raw = unzlibSync(all);
  const bpp = Math.max(1, (channels * depth) >> 3);
  const stride = Math.ceil((w * channels * depth) / 8);
  if (raw.length < h * (stride + 1)) return null;
  const sums = new Float64Array(SIDE * SIDE), counts = new Float64Array(SIDE * SIDE);
  let prev = new Uint8Array(stride), row = new Uint8Array(stride);
  const max = (1 << Math.min(depth, 8)) - 1;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0, up = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      row[x] = v & 255;
    }
    // each sample of the row, 0 to 1
    const sample = (i: number): number => {
      if (depth === 16) return row[2 * i] / 255;
      if (depth === 8) return row[i] / 255;
      const bit = i * depth;
      return ((row[bit >> 3] >> (8 - depth - (bit & 7))) & max) / max;
    };
    const rawSample = (i: number): number => (depth === 16 ? (row[2 * i] << 8) | row[2 * i + 1] : depth === 8 ? row[i] : (row[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & max);
    const cy = Math.min(SIDE - 1, Math.floor((y * SIDE) / h));
    for (let x = 0; x < w; x++) {
      let r: number, g: number, bl: number, alpha = 1;
      if (type === 3) {
        const k = rawSample(x);
        r = (palette![3 * k] ?? 0) / 255; g = (palette![3 * k + 1] ?? 0) / 255; bl = (palette![3 * k + 2] ?? 0) / 255;
        if (trns && k < trns.length) alpha = trns[k] / 255;
      } else if (type === 0 || type === 4) {
        r = g = bl = sample(x * channels);
        if (type === 4) alpha = sample(x * 2 + 1);
      } else {
        r = sample(x * channels); g = sample(x * channels + 1); bl = sample(x * channels + 2);
        if (type === 6) alpha = sample(x * 4 + 3);
      }
      // (on white, as Word shows it on the page)
      const grey = (0.299 * r + 0.587 * g + 0.114 * bl) * alpha + (1 - alpha);
      const cell = cy * SIDE + Math.min(SIDE - 1, Math.floor((x * SIDE) / w));
      sums[cell] += grey;
      counts[cell]++;
    }
    [prev, row] = [row, prev];
  }
  const greys = Array.from(sums, (s, i) => (counts[i] ? s / counts[i] : 1));
  const mean = greys.reduce((s, v) => s + v, 0) / greys.length;
  let hex = '';
  for (let i = 0; i < SIDE * SIDE; i += 4) {
    let nib = 0;
    for (let k = 0; k < 4; k++) nib = (nib << 1) | (greys[i + k] > mean ? 1 : 0);
    hex += nib.toString(16);
  }
  return hex;
}
