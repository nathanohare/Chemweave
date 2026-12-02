// A picture's average hash (src/io/png-hash.ts): PNG files (ISO/IEC 15948) built here, of every
// colour type the format has, and the same picture compressed again or another of its shape.

import { describe, it, expect } from 'vitest';
import { zlibSync } from 'fflate';
import { hashDistance, pngAverageHash } from '../src/io/png-hash';
import { rgbaToPng } from '../src/render/emf-read';

/** A PNG of `type` (0 grey, 2 RGB, 3 palette, 4 grey + alpha, 6 RGBA) at 8 bits, one row filter for all rows. */
function png(w: number, h: number, type: 0 | 2 | 3 | 4 | 6, grey: (x: number, y: number) => number, filter = 0): Uint8Array {
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const rows: Uint8Array[] = [];
  for (let y = 0; y < h; y++) {
    const r = new Uint8Array(w * ch);
    for (let x = 0; x < w; x++) {
      const g = grey(x / w, y / h);
      const v = type === 3 ? (g < 128 ? 0 : 1) : g;
      r.set(type === 0 || type === 3 ? [v] : type === 4 ? [v, 255] : type === 2 ? [v, v, v] : [v, v, v, 255], x * ch);
    }
    rows.push(r);
  }
  const raw = new Uint8Array((w * ch + 1) * h);
  rows.forEach((r, y) => {
    raw[y * (w * ch + 1)] = filter;
    for (let x = 0; x < r.length; x++) {
      const a = x >= ch ? r[x - ch] : 0, b = y ? rows[y - 1][x] : 0;
      raw[y * (w * ch + 1) + 1 + x] = (r[x] - (filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : 0)) & 255;
    }
  });
  const chunk = (name: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    out.set([...name].map((c) => c.charCodeAt(0)), 4);
    out.set(data, 8);
    return out; // (no CRC: the reader doesn't check it)
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([8, type, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...(type === 3 ? [chunk('PLTE', new Uint8Array([0, 0, 0, 255, 255, 255]))] : []), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const BAR = (x: number, y: number) => (x > 0.1 && x < 0.45 && y > 0.4 && y < 0.6 ? 0 : 255);
const RING = (x: number, y: number) => (x > 0.6 && x < 0.9 && y > 0.15 && y < 0.85 && !(x > 0.65 && x < 0.85 && y > 0.25 && y < 0.75) ? 0 : 255);

describe('a PNG picture\'s average hash', () => {
  it('is the same for one picture in every colour type and row filter', () => {
    const want = pngAverageHash(png(64, 32, 6, BAR));
    expect(want).toMatch(/^[0-9a-f]{16}$/);
    for (const type of [0, 2, 3, 4, 6] as const) for (const f of [0, 1, 2, 3]) expect(pngAverageHash(png(64, 32, type, BAR, f)), `type ${type} filter ${f}`).toBe(want);
  });

  it('changes little for the picture made smaller, and much for another of the same shape', () => {
    const a = pngAverageHash(png(160, 80, 2, BAR))!;
    expect(hashDistance(a, pngAverageHash(png(53, 27, 2, BAR))!)).toBeLessThanOrEqual(2);
    expect(hashDistance(a, pngAverageHash(png(160, 80, 2, RING))!)).toBeGreaterThan(12);
  });

  it('takes see-through parts as white', () => {
    const clear = new Uint8Array(32 * 16 * 4); // every pixel black and fully see-through
    const white = new Uint8Array(32 * 16 * 4).fill(255);
    expect(pngAverageHash(rgbaToPng(clear, 32, 16))).toBe(pngAverageHash(rgbaToPng(white, 32, 16)));
  });

  it('is null for a file it can\'t read', () => {
    expect(pngAverageHash(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(pngAverageHash(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 9, 0, 0, 0, 9, 8, 6, 0, 0, 0]))).toBeNull();
    expect(hashDistance('zz', '0000000000000000')).toBe(64);
  });
});
