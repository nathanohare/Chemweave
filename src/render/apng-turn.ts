// An animated PNG (PNG, third edition, W3C 2025) whose Orientation tag says it is shown turned, made upright: every frame's
// pixels are put where they are shown, as they are stored (no color is worked out, so nothing in them changes).

import { unzlibSync, zlibSync } from 'fflate';
import { crc32, pictureTurn, pngChunk, TURNED, withoutTurn } from './image-header';

/** The most bytes the frames of one picture may unpack to, all together. */
const MOST_RAW = 256e6;

/** Rows of pixels as a PNG stores them, each after the byte of its filter, unpacked and with the filters taken off (9.2). */
function unfiltered(data: Uint8Array, h: number, stride: number, step: number): Uint8Array | null {
  const raw = unzlibSync(data, { out: new Uint8Array(h * (stride + 1)) });
  if (raw.length < h * (stride + 1)) return null;
  const out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], from = y * (stride + 1) + 1, to = y * stride;
    if (f > 4) return null;
    for (let x = 0; x < stride; x++) {
      const a = x >= step ? out[to + x - step] : 0, up = y ? out[to + x - stride] : 0, c = y && x >= step ? out[to + x - stride - step] : 0;
      let v = raw[from + x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      out[to + x] = v & 255;
    }
  }
  return out;
}

/** An animated PNG made upright, with all its frames; null for any other picture, and for one that can't be read or is interlaced. */
export function uprightApng(b: Uint8Array): Uint8Array | null {
  const m = TURNED[pictureTurn(b)];
  if (!m || !pngChunk(b, 'acTL')) return null;
  try { return turned(withoutTurn(b), m); } catch { return null; }
}

function turned(b: Uint8Array, m: readonly number[]): Uint8Array | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), W = dv.getUint32(16), H = dv.getUint32(20), depth = b[24], type = b[25];
  const channels = [1, 0, 3, 1, 2, 0, 4][type], bits = channels * depth, quarter = !m[0];
  if (!bits || b[28] || !W || !H) return null;
  /** Where a part of a side is shown: `at`, `long` of `side`, the other way round when it is turned over. */
  const over = (at: number, long: number, side: number, back: boolean) => (back ? side - at - long : at);
  const backX = (quarter ? m[1] : m[0]) < 0, backY = (quarter ? m[2] : m[3]) < 0;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  const put = (name: string, data: Uint8Array) => {
    const c = new Uint8Array(12 + data.length), v = new DataView(c.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) c[4 + i] = name.charCodeAt(i);
    c.set(data, 8);
    v.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length)));
    parts.push(c);
  };
  let room = MOST_RAW, order = 0;
  /** The pixels of a frame `w` across and `h` down where they are shown, packed as they were. */
  const frame = (data: Uint8Array[], w: number, h: number): Uint8Array | null => {
    const stride = Math.ceil((w * bits) / 8), w2 = quarter ? h : w, h2 = quarter ? w : h, stride2 = Math.ceil((w2 * bits) / 8), step = Math.max(1, bits >> 3);
    if ((room -= h * (stride + 1) + h2 * (stride2 + 1)) < 0) return null;
    const all = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
    let k = 0;
    for (const d of data) { all.set(d, k); k += d.length; }
    const px = unfiltered(all, h, stride, step);
    if (!px) return null;
    const out = new Uint8Array(h2 * (stride2 + 1));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = backX ? w - 1 - x : x, v = backY ? h - 1 - y : y, x2 = quarter ? v : u, row = (quarter ? u : v) * (stride2 + 1) + 1;
      if (bits >= 8) for (let i = 0; i < step; i++) out[row + x2 * step + i] = px[y * stride + x * step + i];
      else {
        const one = (px[y * stride + ((x * bits) >> 3)] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
        out[row + ((x2 * bits) >> 3)] |= one << (8 - bits - ((x2 * bits) & 7));
      }
    }
    // (each row told by its differences from one pixel to the next, which pack smaller: filter 1, Sub, 9.2)
    if (bits >= 8) for (let r = 0; r < h2; r++) {
      const at = r * (stride2 + 1);
      out[at] = 1;
      for (let x = stride2; x > step; x--) out[at + x] = (out[at + x] - out[at + x - step]) & 255;
    }
    return zlibSync(out);
  };
  /** The frame being read: its size, and whether it is the picture's own data (IDAT) or a later one's (fdAT). */
  let w = W, h = H, first = true, data: Uint8Array[] = [];
  const endFrame = (): boolean => {
    if (!data.length) return true;
    const got = frame(data, w, h);
    data = [];
    if (!got) return false;
    if (first) { put('IDAT', got); return true; }
    const numbered = new Uint8Array(4 + got.length);
    new DataView(numbered.buffer).setUint32(0, order++);
    numbered.set(got, 4);
    put('fdAT', numbered);
    return true;
  };
  // bounded: every pass moves on by a chunk, at least its 12 bytes of length, name and checksum
  for (let at = 8; at + 12 <= b.length;) {
    const len = dv.getUint32(at), name = String.fromCharCode(...b.subarray(at + 4, at + 8)), body = b.subarray(at + 8, at + 8 + len);
    if (at + 12 + len > b.length) return null;
    at += 12 + len;
    if (name === 'IDAT' || name === 'fdAT') {
      const own = name === 'IDAT';
      if (own !== first && !endFrame()) return null;
      first = own;
      data.push(own ? body : body.subarray(4));
      continue;
    }
    if (!endFrame()) return null;
    // (one with a wrong checksum is not used, so it doesn't get a right one here)
    if (name === 'pHYs' && dv.getUint32(at - 4) !== crc32(b.subarray(at - 8 - len, at - 4))) continue;
    const c = body.slice(), v = new DataView(c.buffer);
    if (name === 'IHDR' && quarter) { v.setUint32(0, H); v.setUint32(4, W); }
    // (pixels a meter across and down, 11.3.4.3)
    if (name === 'pHYs' && quarter && len >= 9) { const x = v.getUint32(0); v.setUint32(0, v.getUint32(4)); v.setUint32(4, x); }
    // (the frame's size and place, 11.3.6.2)
    if (name === 'fcTL') {
      if (len < 26) return null;
      w = v.getUint32(4); h = v.getUint32(8);
      const x = v.getUint32(12), y = v.getUint32(16);
      if (!w || !h || x + w > W || y + h > H) return null;
      const u = over(x, w, W, backX), t = over(y, h, H, backY);
      v.setUint32(0, order++);
      [quarter ? h : w, quarter ? w : h, quarter ? t : u, quarter ? u : t].forEach((n, i) => v.setUint32(4 + i * 4, n));
    }
    put(name, c);
    if (name === 'IEND') break;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let k = 0;
  for (const p of parts) { out.set(p, k); k += p.length; }
  return out;
}
