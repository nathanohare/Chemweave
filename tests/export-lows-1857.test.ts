// @vitest-environment jsdom
//
// Export, metafile and clipboard lows (coordinators #1857). Pictures and files are built here.

import { unzlibSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyDrawing } from '../src/io/clipboard';
import { Doc, type Shape } from '../src/model';
import { paintedBox, shapeBox } from '../src/objects';
import { emfToSvg } from '../src/render/emf-read';
import { ownPixels, type EmfPixels } from '../src/render/emf';
import { rasterSize } from '../src/render/image-header';
import { mitersInside, type Item } from '../src/render/vector';

/** An EMF of one record, on a picture 1000 by 500 pixels (as tests/emf-read.test.ts builds one). */
function emf(type: number, body: Uint8Array): Uint8Array {
  const header = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
  const out = new Uint8Array(108 + 8 + body.length + 20), dv = new DataView(out.buffer);
  header.forEach((v, i) => dv.setInt32(i * 4, v, true));
  dv.setInt32(108, type, true); dv.setInt32(112, 8 + body.length, true);
  out.set(body, 116);
  [14, 20, 0, 16, 20].forEach((v, i) => dv.setInt32(116 + body.length + i * 4, v, true));
  return out;
}
const ints = (...v: number[]) => new Uint8Array(new Int32Array(v).buffer);
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
/** A 2 by 2 bitmap, top row first: red, green; blue, white (24 bits, each row padded to 8 bytes). */
const SOURCE = { head: ints(40, 2, -2, 1 | (24 << 16), 0, 0, 0, 0, 0, 0), bits: new Uint8Array([0, 0, 255, 0, 255, 0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0]) };
/** A mask 2 by 2, top row first: 1 0, 0 1. Its colors, white for 0, are not what counts. */
const MASK = { head: join(ints(40, 2, -2, 1 | (1 << 16), 0, 0, 0, 0, 0, 0), new Uint8Array([255, 255, 255, 0, 0, 0, 0, 0])), bits: new Uint8Array([0x80, 0, 0, 0, 0x40, 0, 0, 0]) };
const XFORM = [0x3f800000, 0, 0, 0x3f800000, 0, 0];
/** The pixels of the PNG in an SVG: [r, g, b, a] each, left to right and down. */
function pixelsIn(svg: string): number[][] {
  const png = Uint8Array.from(atob(/base64,([^"]+)"/.exec(svg)![1]), (c) => c.charCodeAt(0)), dv = new DataView(png.buffer);
  const w = dv.getUint32(16), h = dv.getUint32(20), data: number[] = [];
  for (let at = 8; at < png.length; at += 12 + dv.getUint32(at)) if (String.fromCharCode(...png.subarray(at + 4, at + 8)) === 'IDAT') data.push(...png.subarray(at + 8, at + 8 + dv.getUint32(at)));
  const raw = unzlibSync(new Uint8Array(data)), out: number[][] = [];
  for (let y = 0; y < h; y++) { expect(raw[y * (w * 4 + 1)]).toBe(0); for (let x = 0; x < w; x++) out.push([...raw.subarray(y * (w * 4 + 1) + 1 + x * 4, y * (w * 4 + 1) + 5 + x * 4)]); }
  return out;
}

describe('bitmap records of a metafile ([MS-EMF] 2.3.1)', () => {
  const RED = [255, 0, 0], GREEN = [0, 255, 0], BLUE = [0, 0, 255], WHITE = [255, 255, 255];
  /** A MaskBlt record's body; offsets count from the record's start, 8 bytes before it. */
  const maskBlt = (rop: number, mask = true, at = [0, 0]) => {
    const src = 128, bits = src + SOURCE.head.length, m = bits + SOURCE.bits.length, mb = m + MASK.head.length;
    return emf(78, join(ints(0, 0, 1, 1, 10, 20, 2, 2, rop, 0, 0, ...XFORM, 0, 0, src, SOURCE.head.length, bits, SOURCE.bits.length, ...at, 0,
      ...(mask ? [m, MASK.head.length, mb, MASK.bits.length] : [0, 0, 0, 0])), SOURCE.head, SOURCE.bits, ...(mask ? [MASK.head, MASK.bits] : [])));
  };
  it('MaskBlt draws where its mask is 1', () => {
    // (MAKEROP4(SRCCOPY, 0x00AA0029), wingdi.h: copied where the mask is 1, left as it is where it is 0)
    const got = emfToSvg(maskBlt(0xaacc0020 | 0))!;
    expect(got.svg).toContain('matrix(2 0 0 2 10 20)');
    expect(pixelsIn(got.svg)).toEqual([[...RED, 255], [...GREEN, 0], [...BLUE, 0], [...WHITE, 255]]);
    // (the two operations the other way about, as the record is described)
    expect(pixelsIn(emfToSvg(maskBlt(0xccaa0000 | 0))!.svg).map((p) => p[3])).toEqual([255, 0, 0, 255]);
    // (a mask that starts one pixel on goes round)
    expect(pixelsIn(emfToSvg(maskBlt(0xaacc0020 | 0, true, [1, 0]))!.svg).map((p) => p[3])).toEqual([0, 255, 255, 0]);
    expect(pixelsIn(emfToSvg(maskBlt(0xaacc0020 | 0, true, [-1, -2]))!.svg).map((p) => p[3])).toEqual([0, 255, 255, 0]);
    expect(pixelsIn(emfToSvg(maskBlt(0xaacc0020 | 0, false))!.svg).map((p) => p[3])).toEqual([255, 255, 255, 255]);
    // (nothing drawn where both leave what is there)
    expect(emfToSvg(maskBlt(0xaaaa0029 | 0))).toBeNull();
  });
  it('PlgBlt fills its parallelogram', () => {
    const src = 140, bits = src + SOURCE.head.length;
    const got = emfToSvg(emf(79, join(ints(0, 0, 1, 1, 10, 20, 50, 30, 5, 60, 0, 0, 2, 2, ...XFORM, 0, 0, src, SOURCE.head.length, bits, SOURCE.bits.length, 0, 0, 0, 0, 0, 0, 0), SOURCE.head, SOURCE.bits)))!;
    // (upper left at 10, 20; upper right at 50, 30; lower left at 5, 60)
    expect(got.svg).toContain('matrix(40 10 -5 40 10 20)');
    expect(pixelsIn(got.svg).map((p) => p.slice(0, 3))).toEqual([RED, GREEN, BLUE, WHITE]);
  });
  it('TransparentBlt leaves its color out', () => {
    const src = 108, bits = src + SOURCE.head.length;
    const got = emfToSvg(emf(116, join(ints(0, 0, 1, 1, 10, 20, 40, 40, 0x00ff00, 0, 0, ...XFORM, 0, 0, src, SOURCE.head.length, bits, SOURCE.bits.length, 2, 2), SOURCE.head, SOURCE.bits)))!;
    expect(pixelsIn(got.svg).map((p) => p[3])).toEqual([255, 0, 255, 255]);
  });
  it('one cut short is passed over', () => {
    for (const type of [78, 79, 116]) expect(emfToSvg(emf(type, ints(0, 0, 1, 1, 10, 20, 2, 2, 0xaacc0020 | 0)))).toBeNull();
  });
});

it('a large photo cropped at one side, with room added at another, is read again at its own resolution', async () => {
  const small: EmfPixels = { w: 10, h: 10, rgba: new Uint8Array(400), reduced: true }, own: EmfPixels = { w: 50, h: 100, rgba: new Uint8Array(20000), part: true };
  const read = vi.fn(async () => own);
  const it = { kind: 'image', src: 'x', x: 0, y: 0, w: 10, h: 10, crop: { l: 0.5, t: -0.1, r: -0.25, b: 0 } } as never;
  const got = await ownPixels(it, small, read);
  expect(read).toHaveBeenCalledWith('x', { l: 0.5, t: 0, r: 0, b: 0 });
  expect(got.px).toBe(own);
  // (a quarter of the photo's width is half of the part's)
  expect(got.it.crop).toEqual({ l: 0, t: -0.1, r: -0.5, b: 0 });
  // (room only: there is no part to read)
  const room = { ...(it as object), crop: { l: -0.1, t: 0, r: 0, b: 0 } } as never;
  expect((await ownPixels(room, small, read)).px).toBe(small);
});

describe('what a turned picture with a shadow paints', () => {
  const pic = (rot: number) => ({ id: 1, kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'x', look: { line: 2, shadow: 'hard' }, rot }) as unknown as Shape;
  it('has its shadow below and to the right of the page', () => {
    // (hard: 3 points down and right, from the picture's own edge; the frame's line reaches 1 past it)
    const flat = { x1: -1, y1: -1, x2: 43, y2: 23 };
    expect(shapeBox(pic(0))).toEqual(flat);
    for (const box of [shapeBox(pic(180)), paintedBox(pic(180), 0.6)]) for (const k of ['x1', 'y1', 'x2', 'y2'] as const) expect(box[k]).toBeCloseTo(flat[k], 6);
  });
});

it('the corners of a slanted line with square ends are inside its exported picture', () => {
  const d = Math.SQRT1_2, line = (cap: string) => [{ kind: 'path', segs: [{ k: 'M', x: 0, y: 0 }, { k: 'L', x: 30, y: 30 }], stroke: { color: '#000000', width: 10, cap, join: 'round' } }] as unknown as Item[];
  const box = { x1: -5, y1: -5, x2: 35, y2: 35 };
  const got = mitersInside(line('square'), box);
  // (5 along and 5 to the side of 45 degrees: 10 sin 45 straight up, down or across)
  expect(got.x1).toBeCloseTo(-10 * d, 6);
  expect(got.y1).toBeCloseTo(-10 * d, 6);
  expect(got.x2).toBeCloseTo(30 + 10 * d, 6);
  expect(got.y2).toBeCloseTo(30 + 10 * d, 6);
  expect(mitersInside(line('butt'), box)).toBe(box);
  const closed = line('square');
  (closed[0] as unknown as { segs: object[] }).segs.push({ k: 'L', x: 30, y: 0 }, { k: 'Z' });
  expect(mitersInside(closed, box)).toBe(box);
});

it('a bitmap array file has the size of its first picture', () => {
  // (OS/2's BITMAPARRAYFILEHEADER: "BA", its size, the next one's place, the screen's size; 14 bytes, then a BMP file)
  const bmp = new Uint8Array(54), dv = new DataView(bmp.buffer);
  bmp.set([0x42, 0x4d]); dv.setUint32(14, 40, true); dv.setInt32(18, 32, true); dv.setInt32(22, 16, true);
  const array = join(new Uint8Array([0x42, 0x41, 14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), bmp);
  expect(rasterSize(array, 'image/bmp')).toEqual({ w: 32, h: 16 });
  expect(rasterSize(array.subarray(0, 14), 'image/bmp')).toBeNull();
});

describe('a drawing copied in a browser, and something else right after', () => {
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const was = { getContext: proto.getContext, toBlob: proto.toBlob };
  let done: (() => void)[] = [], held = '';
  beforeEach(() => {
    done = []; held = '';
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    // (the browser makes a large picture in its own time)
    proto.toBlob = (cb: BlobCallback) => { done.push(() => cb(new Blob(['png'], { type: 'image/png' }))); };
    vi.stubGlobal('ClipboardItem', class { constructor(public formats: Record<string, Promise<Blob>>) {} });
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: {
      write: async ([item]: { formats: Record<string, Promise<Blob>> }[]) => { await Promise.all(Object.values(item.formats)); held = 'drawing'; },
      writeText: async (t: string) => { held = t; },
    } }));
  });
  afterEach(() => { Object.assign(proto, was); vi.unstubAllGlobals(); document.body.replaceChildren(); });
  const start = () => {
    const d = new Doc();
    d.edit('add', () => d.addShape({ kind: 'line', x1: 0, y1: 0, x2: 40, y2: 20 } as never));
    return copyDrawing(d, null);
  };
  const finish = async (copy: Promise<string>) => { await vi.waitFor(() => expect(done.length).toBeGreaterThan(0)); for (const f of done) f(); return copy; };
  it('is put on the clipboard when nothing else is', async () => {
    expect(await finish(start())).toMatch(/^Copied/);
    expect(held).toBe('drawing');
  });
  it('another command’s copy stays', async () => {
    const copy = start();
    await navigator.clipboard.writeText('CCO');
    expect(await finish(copy)).toMatch(/something else was copied/);
    expect(held).toBe('CCO');
  });
  it('text copied with the keyboard stays', async () => {
    const copy = start();
    const box = document.body.appendChild(document.createElement('textarea'));
    box.value = 'ethanol';
    box.select();
    box.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }));
    expect(await finish(copy)).toMatch(/something else was copied/);
    expect(held).toBe('');
  });
  it('so does text the app itself puts there, but a copy of nothing changes nothing', async () => {
    const box = document.body.appendChild(document.createElement('textarea'));
    const none = start();
    box.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 5));
    expect(await finish(none)).toMatch(/^Copied/);
    done = [];
    const copy = start();
    box.addEventListener('copy', (e) => e.preventDefault());
    box.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 5));
    expect(await finish(copy)).toMatch(/something else was copied/);
  });
});
