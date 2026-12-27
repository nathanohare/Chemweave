// @vitest-environment jsdom
//
// Export, metafile and clipboard lows (coordinators #1857). Pictures and files are built here.

import { unzlibSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyDrawing, copyPictureItems, lastCopyStamp, readWebClipboard } from '../src/io/clipboard';
import { Doc, type Shape } from '../src/model';
import { PageInk, type InkPens, type PageInkHost } from '../src/ui/page-ink';
import { SiRichBox } from '../src/ui/si-rich';
import { paintedBox, shapeBox } from '../src/objects';
import { emfToSvg } from '../src/render/emf-read';
import { ownPixels, type EmfPixels } from '../src/render/emf';
import { rasterSize } from '../src/render/image-header';
import { pictureDataUrl } from '../src/render/images';
import { rgbaToPng } from '../src/render/emf-read';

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
  const maskBlt = (rop: number, mask = true, at = [0, 0], size = [2, 2]) => {
    const src = 128, bits = src + SOURCE.head.length, m = bits + SOURCE.bits.length, mb = m + MASK.head.length;
    return emf(78, join(ints(0, 0, 1, 1, 10, 20, ...size, rop, 0, 0, ...XFORM, 0, 0, src, SOURCE.head.length, bits, SOURCE.bits.length, ...at, 0,
      ...(mask ? [m, MASK.head.length, mb, MASK.bits.length] : [0, 0, 0, 0])), SOURCE.head, SOURCE.bits, ...(mask ? [MASK.head, MASK.bits] : [])));
  };
  it('MaskBlt draws where its mask is 1', () => {
    // (MAKEROP4(what is done where the mask is 1, where it is 0), wingdi.h: ((0 << 8) & 0xff000000) | 1; 0x00AA0029 leaves what is there)
    const CLEAR = [0, 0, 0, 0], shown = (rop: number, ...more: [boolean?, number[]?]) => pixelsIn(emfToSvg(maskBlt(rop | 0, ...more))!.svg).map((p) => (p[3] ? p.slice(0, 3) : CLEAR));
    expect(emfToSvg(maskBlt(0xaacc0020 | 0))!.svg).toContain('matrix(2 0 0 2 10 20)');
    expect(shown(0xaacc0020)).toEqual([RED, CLEAR, CLEAR, WHITE]);
    expect(shown(0xccaa0029)).toEqual([CLEAR, GREEN, BLUE, CLEAR]);
    expect(shown(0xcccc0020)).toEqual([RED, GREEN, BLUE, WHITE]);
    // (black, and the bitmap inverted, where the mask is 0)
    expect(shown(0x00cc0020)).toEqual([RED, [0, 0, 0], [0, 0, 0], WHITE]);
    expect(shown(0x33cc0020)).toEqual([RED, [255, 0, 255], [255, 255, 0], WHITE]);
    // (a mask that starts one pixel on goes round)
    expect(shown(0xaacc0020, true, [1, 0])).toEqual([CLEAR, GREEN, BLUE, CLEAR]);
    expect(shown(0xaacc0020, true, [-1, -2])).toEqual([CLEAR, GREEN, BLUE, CLEAR]);
    expect(shown(0xaacc0020, false)).toEqual([RED, GREEN, BLUE, WHITE]);
    // (nothing drawn where both leave what is there)
    expect(emfToSvg(maskBlt(0xaaaa0029 | 0))).toBeNull();
    expect(emfToSvg(maskBlt(0xaaaa0029 | 0, false))).toBeNull();
  });
  it('MaskBlt without a bitmap paints through its mask, and one whose mask is damaged paints nothing', () => {
    // (PATCOPY, 0x00F00021, with the white brush a metafile starts with; BLACKNESS, 0x00000042)
    const plain = (rop: number, maskSize = MASK.head.length) => emf(78, join(ints(0, 0, 1, 1, 10, 20, 2, 2, rop, 0, 0, ...XFORM, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      128, maskSize, 128 + MASK.head.length, MASK.bits.length), MASK.head, MASK.bits));
    expect(pixelsIn(emfToSvg(plain(0xaaf00021 | 0))!.svg)).toEqual([[255, 255, 255, 255], [255, 255, 255, 0], [255, 255, 255, 0], [255, 255, 255, 255]].map((p) => (p[3] ? p : [0, 0, 0, 0])));
    expect(pixelsIn(emfToSvg(plain(0xaa000042 | 0))!.svg).map((p) => p[3])).toEqual([255, 0, 0, 255]);
    expect(emfToSvg(plain(0xaacc0020 | 0))).toBeNull();
    expect(emfToSvg(plain(0xaaf00021 | 0, 5000))).toBeNull();
  });
  /** A BitBlt record's body, with the bitmap whatever its operation. */
  const bitBlt = (rop: number, size = [2, 2]) => {
    const src = 100, bits = src + SOURCE.head.length;
    return emf(76, join(ints(0, 0, 1, 1, 10, 20, ...size, rop, 0, 0, ...XFORM, 0, 0, src, SOURCE.head.length, bits, SOURCE.bits.length), SOURCE.head, SOURCE.bits));
  };
  it('BitBlt and MaskBlt with an operation that takes no bitmap draw none, also when the record has one', () => {
    // (BLACKNESS, WHITENESS and PATCOPY, wingdi.h; the brush a metafile starts with is white)
    for (const [rop, color] of [[0x42, '#000000'], [0xff0062, '#ffffff'], [0xf00021, '#ffffff']] as const) for (const got of [emfToSvg(bitBlt(rop)), emfToSvg(maskBlt(rop, false))]) {
      expect(got!.svg).not.toContain('<image');
      expect(got!.svg.toLowerCase()).toContain(`fill="${color}"`);
    }
    // (through its mask: black where it is 1, the bitmap where it is 0)
    expect(pixelsIn(emfToSvg(maskBlt(0xcc000042 | 0))!.svg).map((p) => p.slice(0, 3))).toEqual([[0, 0, 0], GREEN, BLUE, [0, 0, 0]]);
  });
  it('an operation on the bitmap is the same with a flag beside it', () => {
    // (SRCAND, SRCPAINT, SRCINVERT, NOTSRCCOPY and MERGEPAINT, with CAPTUREBLT and with NOMIRRORBITMAP, wingdi.h)
    for (const rop of [0x8800c6, 0xee0086, 0x660046, 0x330008, 0xbb0226]) for (const flag of [0x40000000, 0x80000000]) {
      expect(pixelsIn(emfToSvg(bitBlt((rop | flag) | 0))!.svg)).toEqual(pixelsIn(emfToSvg(bitBlt(rop))!.svg));
    }
  });
  it('the inverted bitmap ORed or ANDed with what is there is drawn inverted, and nothing where that leaves it as it is', () => {
    // (over a line drawn before: over the white page alone, white ORed with anything is white, tests/b-metafiles.test.ts)
    // (MERGEPAINT, wingdi.h, and DSna, 0x00220326, of the ternary raster operations in the Windows GDI reference: red, green and blue are inverted)
    const inverted = [[0, 255, 255, 255], [255, 0, 255, 255], [255, 255, 0, 255]];
    const line = join(ints(27, 16, 0, 0), ints(54, 16, 9, 9)), over = (file: Uint8Array) => join(file.subarray(0, 108), line, file.subarray(108));
    expect(pixelsIn(emfToSvg(over(bitBlt(0xbb0226)))!.svg)).toEqual([...inverted, [0, 0, 0, 0]]);
    expect(pixelsIn(emfToSvg(over(bitBlt(0x220326)))!.svg)).toEqual([...inverted, [0, 0, 0, 255]]);
    expect(pixelsIn(emfToSvg(bitBlt(0x220326))!.svg)).toEqual([...inverted, [0, 0, 0, 255]]);
  });
  it('BitBlt and MaskBlt with a negative size go left and up from their corner, and are not mirrored', () => {
    for (const got of [emfToSvg(bitBlt(0xcc0020, [-2, -2])), emfToSvg(maskBlt(0xaacc0020 | 0, false, [0, 0], [-2, -2]))]) {
      expect(got!.svg).toContain('matrix(2 0 0 2 8 18)');
      expect(pixelsIn(got!.svg).map((p) => p.slice(0, 3))).toEqual([RED, GREEN, BLUE, WHITE]);
    }
  });
  it('operations that take no bitmap and can\u2019t be shown draw nothing; the bits beside an operation don\u2019t change it', () => {
    // (DSTINVERT and PATINVERT, wingdi.h)
    for (const rop of [0x550009, 0x5a0049]) expect(emfToSvg(bitBlt(rop))).toBeNull();
    // (BLACKNESS with NOMIRRORBITMAP, wingdi.h)
    const got = emfToSvg(bitBlt(0x80000042 | 0))!;
    expect(got.svg).toContain('fill="#000000"');
    expect(got.svg).not.toContain('<image');
  });
  it('StretchBlt and StretchDIBits from the right and lower corner show the whole bitmap, mirrored when only one side is counted so', () => {
    const head = SOURCE.head, bits = SOURCE.bits, src = 108;
    const stretch = (dest: number[], from: number[]) => emf(77, join(ints(0, 0, 1, 1, ...dest, 0xcc0020, from[0], from[1], ...XFORM, 0, 0, src, head.length, src + head.length, bits.length, from[2], from[3]), head, bits));
    const dib = (dest: number[], from: number[]) => emf(81, join(ints(0, 0, 1, 1, dest[0], dest[1], ...from, 80, head.length, 80 + head.length, bits.length, 0, 0xcc0020, dest[2], dest[3]), head, bits));
    for (const make of [stretch, dib]) {
      const place = (dest: number[], from: number[]) => {
        const { svg } = emfToSvg(make(dest, from))!;
        expect(pixelsIn(svg).map((p) => p.slice(0, 3))).toEqual([RED, GREEN, BLUE, WHITE]);
        return /matrix\(([^)]*)\)/.exec(svg)![1];
      };
      expect(place([10, 20, 40, 40], [0, 0, 2, 2])).toBe('40 0 0 40 10 20');
      expect(place([50, 60, -40, -40], [2, 2, -2, -2])).toBe('40 0 0 40 10 20');
      expect(place([10, 20, 40, 40], [2, 0, -2, 2])).toBe('-40 0 0 40 50 20');
      expect(place([10, 20, 40, 40], [0, 2, 2, -2])).toBe('40 0 0 -40 10 60');
    }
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
  it('TransparentBlt finds its color in a 16-bit bitmap, which holds it in five bits', () => {
    // (one row of two pixels, 5 bits each of red, green and blue: 0x7C1F, and white; the color given is 0xFF00F9, held there as 0x7C1F)
    const head = ints(40, 2, -1, 1 | (16 << 16), 0, 0, 0, 0, 0, 0), bits = new Uint8Array([0x1f, 0x7c, 0xff, 0x7f]), src = 108;
    const got = emfToSvg(emf(116, join(ints(0, 0, 1, 1, 10, 20, 40, 40, 0xff00f9, 0, 0, ...XFORM, 0, 0, src, head.length, src + head.length, bits.length, 2, 1), head, bits)))!;
    expect(pixelsIn(got.svg).map((p) => p[3])).toEqual([0, 255]);
  });
  it('and in one with six bits of green, which tell two greens apart', () => {
    // (BI_BITFIELDS, 5-6-5: 0xF81F, and 0xF83F, whose green has its last bit set)
    const head = join(ints(40, 2, -1, 1 | (16 << 16), 3, 0, 0, 0, 0, 0), ints(0xf800, 0x07e0, 0x001f)), bits = new Uint8Array([0x1f, 0xf8, 0x3f, 0xf8]), src = 108;
    const got = emfToSvg(emf(116, join(ints(0, 0, 1, 1, 10, 20, 40, 40, 0xff00ff, 0, 0, ...XFORM, 0, 0, src, head.length, src + head.length, bits.length, 2, 1), head, bits)))!;
    expect(pixelsIn(got.svg).map((p) => p[3])).toEqual([0, 255]);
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

it('a bitmap array file shows its first picture', () => {
  // (OS/2's BITMAPARRAYFILEHEADER: "BA", its size, the next one's place, the screen's size; 14 bytes, then a BMP file whose pixels' place counts from the array's start)
  const bmp = new Uint8Array(54 + 4), dv = new DataView(bmp.buffer);
  bmp.set([0x42, 0x4d]); dv.setUint32(10, 14 + 54, true); dv.setUint32(14, 40, true); dv.setInt32(18, 1, true); dv.setInt32(22, 1, true); dv.setUint16(28, 24, true);
  const array = join(new Uint8Array([0x42, 0x41, 14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), bmp);
  expect(rasterSize(array, 'image/bmp')).toEqual({ w: 1, h: 1 });
  const shown = Uint8Array.from(atob(pictureDataUrl(array, 'image/bmp', undefined).split(',')[1]), (c) => c.charCodeAt(0));
  expect(String.fromCharCode(shown[0], shown[1])).toBe('BM');
  expect(new DataView(shown.buffer).getUint32(10, true)).toBe(54);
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
  it('a copy whose own listener stops the event stays: a figure\u2019s line in SI Project, and ink on a page', async () => {
    const press = (on: Element) => {
      const kept: Record<string, string> = {};
      const e = Object.assign(new Event('copy', { bubbles: true, cancelable: true }), { clipboardData: { types: [], setData: (t: string, v: string) => { kept[t] = v; }, getData: () => '' } });
      on.dispatchEvent(e);
      return kept;
    };
    // the ink
    const page = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
    const host = { el: page, ready: () => true, lines: () => [{ id: 1, pts: [{ x: 0, y: 0 }, { x: 9, y: 9 }] }], lookOf: () => ({ pen: 'pen', look: { color: '#000000', width: 1 } }), page: () => page, begin: () => {}, remove: () => {}, scale: () => 1, add: () => [] };
    const ink = new PageInk(host as unknown as PageInkHost, { tool: () => null, changed: () => {}, clip: null } as unknown as InkPens);
    ink.selected.add(1);
    vi.spyOn(ink as unknown as { update(): void }, 'update').mockImplementation(() => {});
    const copy = start();
    expect(press(page)['text/html']).toBeTruthy();
    expect(await finish(copy)).toMatch(/something else was copied/);
    // the figure's line
    done = [];
    const line = document.createElement('div');
    line.textContent = 'Figure 1';
    const was = document.execCommand;
    let put: Record<string, string> = {};
    document.execCommand = (() => { put = press(document.body); return true; }) as typeof document.execCommand;
    try {
      const other = start();
      (SiRichBox.prototype as unknown as { copyLine(l: HTMLElement): void }).copyLine.call({ host: {}, markFigures: () => {} }, line);
      expect(put['text/plain']).toBe('Figure 1');
      expect(await finish(other)).toMatch(/something else was copied/);
    } finally { document.execCommand = was; }
  });
  it('is not what Paste gives after that either', async () => {
    const copy = start();
    await navigator.clipboard.writeText('CCO');
    await finish(copy);
    Object.assign(navigator.clipboard, { read: async () => [], readText: async () => '' });
    expect((await readWebClipboard()).kind).not.toBe('drawing');
    // (but the copy after it is kept, also when it is of the same drawing)
    done = [];
    const first = start(), at = lastCopyStamp(), second = start();
    expect(lastCopyStamp()).toBe(at + 1);
    expect(await finish(first)).toMatch(/something else was copied/);
    await finish(second);
    expect((await readWebClipboard()).kind).toBe('drawing');
  });
  it('leaves the size of a chart copied after it alone', async () => {
    const copy = start(), canvas = document.createElement('canvas');
    const chart = copyPictureItems([], { x1: 0, y1: 0, x2: 33, y2: 17 }, canvas, 96, null);
    expect(await finish(copy)).toMatch(/something else was copied/);
    for (const f of done) f();
    expect(await chart).toBe('Copied as a picture.');
    const png = rgbaToPng(new Uint8Array(canvas.width * canvas.height * 4), canvas.width, canvas.height);
    vi.stubGlobal('createImageBitmap', async () => ({ close: () => {} }));
    Object.assign(navigator.clipboard, { read: async () => [{ types: ['image/png'], getType: async () => ({ type: 'image/png', arrayBuffer: async () => png.slice().buffer }) }], readText: async () => '' });
    expect(await readWebClipboard()).toMatchObject({ kind: 'picture', size: { w: 33, h: 17 } });
  });
  it('goes on when a later copy has nothing to copy', async () => {
    const copy = start();
    expect(await copyDrawing(new Doc(), null)).toMatch(/nothing/i);
    expect(await finish(copy)).toMatch(/^Copied/);
  });
  it('goes on when a later copy has only hidden things or draws nothing', async () => {
    const copy = start(), d = new Doc();
    d.edit('add', () => d.addShape({ kind: 'line', x1: 0, y1: 0, x2: 40, y2: 20, hidden: true } as never));
    expect(await copyDrawing(d, null)).toMatch(/nothing/i);
    const empty = new Doc();
    empty.edit('add', () => empty.addCaption({ x: 0, y: 0, runs: [{ text: '' }] } as never));
    expect(await copyDrawing(empty, null)).toMatch(/nothing/i);
    expect(await finish(copy)).toMatch(/^Copied/);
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
  it('a chart or 3-D view being made as a picture gives way to it too', async () => {
    const chart = () => copyPictureItems([], { x1: 0, y1: 0, x2: 10, y2: 10 }, document.createElement('canvas'), 96, null);
    expect(await finish(chart())).toBe('Copied as a picture.');
    done = [];
    const copy = chart();
    await navigator.clipboard.writeText('CCO');
    expect(await finish(copy)).toMatch(/something else was copied/);
    expect(held).toBe('CCO');
  });
  it('so does text the app itself puts there, but a copy of nothing changes nothing', async () => {
    const box = document.body.appendChild(document.createElement('textarea'));
    // (as a document's own copy: always taken over, and with nothing selected nothing is put there)
    let text = '';
    box.addEventListener('copy', (e) => { e.preventDefault(); if (text) (e as unknown as { clipboardData: { types: string[] } }).clipboardData.types.push('text/plain'); });
    const press = () => box.dispatchEvent(Object.assign(new Event('copy', { bubbles: true, cancelable: true }), { clipboardData: { types: [] } }));
    const none = start();
    press();
    expect(await finish(none)).toMatch(/^Copied/);
    done = [];
    const copy = start();
    text = 'ethanol';
    press();
    expect(await finish(copy)).toMatch(/something else was copied/);
  });
});
