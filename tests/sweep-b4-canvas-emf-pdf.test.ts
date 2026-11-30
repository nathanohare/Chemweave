// @vitest-environment jsdom
//
// EMF+ records cut short at the end of the data leave out that record, not the whole picture.
import { describe, it, expect } from 'vitest';
import { playEmfPlus } from '../src/render/emf-plus';
import { emfToSvg } from '../src/render/emf-read';

/** One EMF+ record: type, flags, size, data size, data. */
function record(type: number, flags: number, data: number[]): number[] {
  const size = 12 + data.length;
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  return [type & 255, type >> 8, flags & 255, flags >> 8, ...u32(size), ...u32(data.length), ...data];
}
const help = { png: () => new Uint8Array(), base64: () => '', metafile: () => null };

describe('an EMF+ stream with a record cut short', () => {
  const red = record(0x4009, 0, [0, 0, 255, 255]); // Clear: opaque red (ARGB, little endian)
  it('still draws what came before', () => {
    // a Translate record with no data at the end (its two numbers are not there)
    const stream = new Uint8Array([...red, ...record(0x402d, 0, [])]);
    const got = playEmfPlus([stream], [0, 0, 10, 10], help);
    expect(got.body.join('')).toContain('fill="#ff0000"');
  });
  it('still draws what comes after one in the middle', () => {
    const stream = new Uint8Array([...record(0x402d, 0, []), ...red]);
    expect(playEmfPlus([stream], [0, 0, 10, 10], help).body.join('')).toContain('fill="#ff0000"');
  });
});

describe('an EMF AngleArc record', () => {
  const f32 = (v: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); return b.getInt32(0, true); };
  /** An EMF of 1000 x 500 pixels with one record (type, then its 32-bit fields), and an end record. */
  function emf(type: number, ...ints: number[]): Uint8Array {
    const header = new DataView(new ArrayBuffer(108));
    const h = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    h.forEach((v, i) => header.setInt32(i * 4, v | 0, true));
    const words = [type, 8 + ints.length * 4, ...ints, 14, 20, 0, 16, 20];
    const out = new Uint8Array(108 + words.length * 4);
    out.set(new Uint8Array(header.buffer));
    const dv = new DataView(out.buffer);
    words.forEach((v, i) => dv.setInt32(108 + i * 4, v | 0, true));
    return out;
  }
  it('with a sweep of millions of degrees draws at most one turn', () => {
    const svg = emfToSvg(emf(41, 500, 250, 100, f32(0), f32(1e7)))?.svg ?? '';
    expect(svg.length).toBeLessThan(20000);
  });
  it('with a sweep that is not a number draws nothing and does not fail', () => {
    expect(() => emfToSvg(emf(41, 500, 250, 100, f32(0), f32(NaN)))).not.toThrow();
  });
});

describe('pdfPagesKept', () => {
  it('draws a PDF again after a try that gave nothing (a one-page PDF whose page failed), not keeping the nothing', async () => {
    const { pdfPagesKept } = await import('../src/render/pdf-page');
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 11]);
    let tries = 0;
    const page = { src: 'data:image/png;base64,AA==', w: 10, h: 10, px: 10, of: 1 };
    const draw = async () => (++tries === 1 ? null : [page]);
    expect(await pdfPagesKept(bytes, 1, draw)).toBeNull();
    await Promise.resolve();
    expect(await pdfPagesKept(bytes, 1, draw)).toEqual([page]);
    expect(tries).toBe(2);
    // and a drawn one is kept
    expect(await pdfPagesKept(bytes, 1, draw)).toEqual([page]);
    expect(tries).toBe(2);
  });
});
