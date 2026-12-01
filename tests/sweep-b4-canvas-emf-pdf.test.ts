// @vitest-environment jsdom
//
// EMF+ records cut short at the end of the data leave out that record, not the whole picture.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

/** What the stand-in PDF reader does: how many pages it has, which fail to draw, and whether the file opens at all. */
const pdf = { pages: 1, broken: new Set<number>(), loadFails: false, loads: 0 };
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: 'stand-in' },
  getDocument: () => {
    pdf.loads++;
    return {
      promise: pdf.loadFails ? Promise.reject(new Error('damaged')) : Promise.resolve({
        numPages: pdf.pages,
        getPage: async (n: number) => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 100 * scale }),
          render: () => ({ promise: pdf.broken.has(n) ? Promise.reject(new Error('bad')) : Promise.resolve() }),
          cleanup: () => undefined,
        }),
      }),
      destroy: async () => undefined,
    };
  },
}));

describe('pdfPagesKept', () => {
  beforeEach(() => {
    pdf.pages = 1; pdf.broken = new Set(); pdf.loadFails = false; pdf.loads = 0;
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = create(tag);
      if (tag === 'canvas') {
        const c = el as HTMLCanvasElement;
        c.getContext = (() => ({ fillRect: () => undefined, fillStyle: '' })) as never;
        c.toDataURL = () => 'data:image/png;base64,AAAA';
      }
      return el;
    }) as typeof document.createElement);
  });
  afterEach(() => { vi.restoreAllMocks(); });
  const later = () => new Promise((ok) => setTimeout(ok, 0));

  it('draws a PDF again when it opened but every page failed this time (a one-page PDF whose canvas failed)', async () => {
    const { pdfPagesKept } = await import('../src/render/pdf-page');
    const bytes = new Uint8Array([5, 5, 5, 1]);
    pdf.broken = new Set([1]);
    expect(await pdfPagesKept(bytes, 1)).toBeNull();
    await later();
    pdf.broken = new Set();
    expect((await pdfPagesKept(bytes, 1))?.length).toBe(1);
    expect(pdf.loads).toBe(2);
  });

  it('keeps the answer for a PDF that will not open at all, so the preview does not read it at every compile', async () => {
    const { pdfPagesKept } = await import('../src/render/pdf-page');
    const bytes = new Uint8Array([5, 5, 5, 2]);
    pdf.loadFails = true;
    expect(await pdfPagesKept(bytes, 1)).toBeNull();
    await later();
    expect(await pdfPagesKept(bytes, 1)).toBeNull();
    expect(await pdfPagesKept(bytes, 1)).toBeNull();
    expect(pdf.loads).toBe(1);
  });
});
