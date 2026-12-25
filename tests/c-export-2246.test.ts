// @vitest-environment jsdom
// Turned pictures and pictures made smaller (coordinators #2246).
import { crc32 as zlibCrc } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { Doc } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject } from '../src/document/document';
import { writeOdt } from '../src/io/odt';
import { writeRtf } from '../src/io/rtf';
import { placed } from '../src/render/emf';
import { pngChunk, pngTurns, rasterSize, withoutTurn } from '../src/render/image-header';
import { imageSize } from '../src/render/images';
import { srcTurn, turnedSvgImage, uprightPicture } from '../src/render/upright';

const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
/** A PNG chunk (PNG, third edition, 5.3): length, name, data, and the checksum of the name and data. */
const chunk = (name: string, data: number[]) => {
  const body = [...name].map((c) => c.charCodeAt(0)).concat(data);
  return [...word(data.length), ...body, ...word(zlibCrc(new Uint8Array(body)))];
};
/** Exif data that says only an orientation (Exif 2.32, 4.6.4, tag 0x0112, one SHORT), its numbers high byte first or low byte first. */
const exif = (turn: number, little = false) => little
  ? [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, turn, 0, 0, 0, 0, 0, 0, 0]
  : [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0];
const START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...word(40), ...word(30), 8, 2, 0, 0, 0])];
const pixels = [...chunk('IDAT', [0x78, 0x9c, 3, 0, 0, 0, 0, 1]), ...chunk('IEND', [])];
/** A PNG 40 pixels across and 30 down that says how it is turned (11.3.4.5, eXIf). */
const png = (turn: number, little = false) => new Uint8Array([...START, ...chunk('gAMA', word(45455)), ...chunk('eXIf', exif(turn, little)), ...pixels]);
const jpeg = (turn: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, ...exif(turn),
  0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9]);
const url = (b: Uint8Array, mime: string) => `data:${mime};base64,${btoa(String.fromCharCode(...b))}`;

describe('A PNG that says how it is turned', () => {
  it('has the size it is shown at', () => {
    for (const little of [false, true]) {
      expect(imageSize(png(6, little), 'image/png')).toEqual({ w: 30, h: 40 });
      expect(imageSize(png(3, little), 'image/png')).toEqual({ w: 40, h: 30 });
    }
    expect(rasterSize(png(6), 'image/png')).toEqual({ w: 40, h: 30 });
  });
  it('is turned in an SVG, its own tag taken off', () => {
    const src = url(png(6), 'image/png');
    expect(srcTurn(src)).toBe(6);
    // (Exif 2.32, 4.6.4 A: 6 shows the first row at the right and the first column at the top)
    const svg = turnedSvgImage(src, 0, 0, 30, 40)!;
    expect(svg).toContain('matrix(0 40 -30 0 30 0)');
    expect(srcTurn(/href="([^"]+)"/.exec(svg)![1])).toBe(1);
  });
  it('is made upright for an Office file, still a PNG', async () => {
    const made: [number, number][] = [];
    const up = await uprightPicture({ mime: 'image/png', bytes: png(8) }, async (_svg, w, h) => { made.push([w, h]); return new Uint8Array([1, 2]); });
    expect(made).toEqual([[30, 40]]);
    expect(up).toEqual({ mime: 'image/png', bytes: new Uint8Array([1, 2]) });
  });
  it('keeps a right checksum when its tag is taken off', () => {
    const out = withoutTurn(png(6)), at = START.length + 16;
    expect([...out.subarray(at + 4, at + 8)]).toEqual([0x65, 0x58, 0x49, 0x66]);
    expect(srcTurn(url(out, 'image/png'))).toBe(1);
    expect(new DataView(out.buffer).getUint32(at + 8 + 26)).toBe(zlibCrc(out.subarray(at + 4, at + 8 + 26)));
  });
  it('is shown as stored where the tag comes after the pixels, is cut off or is no orientation, as browsers do', () => {
    const late = new Uint8Array([...START, ...pixels.slice(0, 20), ...chunk('eXIf', exif(6)), ...pixels.slice(20)]);
    const cut = png(6).slice(0, START.length + 16 + 20);
    for (const b of [late, cut, new Uint8Array([...START, ...chunk('eXIf', [0x4d, 0x4d, 0, 42]), ...pixels])]) {
      expect(imageSize(b, 'image/png')).toEqual({ w: 40, h: 30 });
      expect(srcTurn(url(b, 'image/png'))).toBe(1);
      expect(withoutTurn(b)).toEqual(b);
    }
    for (const turn of [0, 1, 9]) expect(srcTurn(url(png(turn), 'image/png'))).toBe(1);
  });
});

describe('A PNG with more before its turn, or a turn that is not to be trusted', () => {
  it('is turned however much is written before that', () => {
    const b = new Uint8Array([...START, ...chunk('tEXt', Array.from({ length: 200000 }, () => 65)), ...chunk('eXIf', exif(6)), ...pixels]);
    const src = `data:image/png;base64,${Buffer.from(b).toString('base64')}`;
    expect(imageSize(b, 'image/png')).toEqual({ w: 30, h: 40 });
    expect(srcTurn(src)).toBe(6);
  });
  it('is shown as stored where the checksum is wrong, as browsers do', () => {
    const b = png(6);
    b[START.length + 16 + 8 + 26] ^= 1;
    expect(imageSize(b, 'image/png')).toEqual({ w: 40, h: 30 });
  });
  it('is shown as stored everywhere where the browser does not turn it', () => {
    pngTurns.on = false;
    try {
      expect(imageSize(png(6), 'image/png')).toEqual({ w: 40, h: 30 });
      expect(srcTurn(url(png(6), 'image/png'))).toBe(1);
      expect(imageSize(jpeg(6), 'image/jpeg')).toEqual({ w: 30, h: 40 });
    } finally { pngTurns.on = true; }
  });
  it('keeps its resolution when it is made upright', async () => {
    const phys = (b: Uint8Array) => { const c = pngChunk(b, 'pHYs'); return c ? new DataView(b.buffer).getUint32(c.at + 8) : null; };
    const b = new Uint8Array([...START, ...chunk('pHYs', [...word(23622), ...word(23622), 1]), ...chunk('eXIf', exif(6)), ...pixels]);
    // (600 dots per inch are 23,622 a meter: 600 / 0.0254)
    expect(phys((await uprightPicture({ mime: 'image/png', bytes: b }, async () => png(1))).bytes)).toBe(23622);
    expect(phys((await uprightPicture({ mime: 'image/png', bytes: png(5) }, async () => png(1))).bytes)).toBeNull();
  });
});

describe('OpenDocument and RTF ▸ a PNG that says how it is turned', () => {
  // (what the picture is drawn as upright: a PNG 30 across and 40 down)
  const UPRIGHT = new Uint8Array([...START.slice(0, 16), ...chunk('IHDR', [...word(30), ...word(40), 8, 2, 0, 0, 0]).slice(8), ...pixels]);
  const d = newDocument();
  const doc = (b: Uint8Array) => ({ ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'picture', src: url(b, 'image/png'), w: 30, h: 40 } as DocObject } });
  const deps = { svgToPng: async () => UPRIGHT };
  it('goes into an OpenDocument text upright, and one not turned as it is', async () => {
    const saved = async (b: Uint8Array) => { const files = unzipSync(await writeOdt(doc(b), deps)); return Object.keys(files).filter((n) => /^Pictures\//.test(n)).map((n) => [n.split('.').pop(), files[n]]); };
    expect(await saved(png(6))).toEqual([['png', UPRIGHT]]);
    expect(await saved(png(1))).toEqual([['png', png(1)]]);
  });
  it('goes into an RTF file upright, and one not turned as it is', async () => {
    const hex = (b: Uint8Array) => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
    const saved = async (b: Uint8Array) => String.fromCharCode(...await writeRtf(doc(b), deps)).replace(/\s/g, '').toLowerCase();
    const turned = await saved(png(6));
    expect(turned).toContain(hex(UPRIGHT));
    expect(turned).not.toContain(hex(png(6)));
    expect(await saved(png(1))).toContain(hex(png(1)));
  });
});

describe('PowerPoint ▸ a turned photo', () => {
  // (what the picture is drawn as upright: a PNG 30 across and 40 down)
  const UPRIGHT = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...word(30), ...word(40), 8, 2, 0, 0, 0]), ...pixels]);
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return UPRIGHT; } };
  const saved = async (more: object) => {
    const doc = new Doc();
    doc.edit('Picture', () => { doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 160, y2: 180, src: url(jpeg(6), 'image/jpeg'), px: { w: 30, h: 40 }, ...more } as never); });
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts));
    return Object.keys(files).filter((n) => /^ppt\/media\/image/.test(n)).map((n) => [n.split('.').pop(), imageSize(files[n], n.endsWith('png') ? 'image/png' : 'image/jpeg'), files[n].length === UPRIGHT.length]);
  };
  it('goes in upright as the picture of a video', async () => {
    expect(await saved({ video: { src: `data:video/mp4;base64,${btoa('film')}`, start: 'click' } })).toEqual([['png', { w: 30, h: 40 }, true]]);
  });
  it('goes in upright as the picture of an object', async () => {
    expect(await saved({ embed: { prog: 'Excel.Sheet.12', part: 'package', ext: 'xlsx', data: `data:application/octet-stream;base64,${btoa('PK\x03\x04')}` } })).toEqual([['png', { w: 30, h: 40 }, true]]);
  });
});

describe('EMF ▸ a fine pattern made a few times smaller', () => {
  /** The lightest less the darkest gray of a picture of black and white lines a pixel wide, `size` pixels drawn on 200, but for the first and last few. */
  const stripes = (size: number, more: object = {}, down = false) => {
    const w = down ? 16 : size, h = down ? size : 16, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set((down ? Math.floor(i / w) : i % w) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], i * 4);
    // (48 points at 300 pixels to the inch are 200 pixels)
    const got = placed({ kind: 'image', x: 0, y: 0, w: down ? 0.96 : 48, h: down ? 48 : 0.96, src: '', ...more } as never, { w, h, rgba } as never)!.pixels;
    const reds: number[] = [];
    for (let y = 0; y < got.h; y++) for (let x = 0; x < got.w; x++) if (Math.max(got.w, got.h) === 200 && (got.w > got.h ? x > 1 && x < 198 : y > 1 && y < 198)) reds.push(got.rgba[(y * got.w + x) * 4]);
    expect(reds.length).toBeGreaterThan(190);
    return Math.max(...reds) - Math.min(...reds);
  };
  it('shows no stripes, whatever the sizes are', () => {
    for (const size of [400, 410, 440, 480, 500, 600, 700, 900, 1100, 1300]) expect(stripes(size), String(size)).toBeLessThan(20);
  });
  it('shows none flipped, turned a quarter or half, or down the page', () => {
    for (const more of [{ flipH: true }, { rot: 180 }, { rot: 90 }, { rot: -90 }, { rot: 270, flipV: true }]) expect(stripes(480, more), JSON.stringify(more)).toBeLessThan(20);
    expect(stripes(480, {}, true)).toBeLessThan(20);
    expect(stripes(480, { rot: 90 }, true)).toBeLessThan(20);
  });
  it('stays sharp where it is only cropped, not made smaller', () => {
    const w = 1000, rgba = new Uint8ClampedArray(w * 4 * 4);
    for (let i = 0; i < w * 4; i++) rgba.set(i % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], i * 4);
    for (const crop of [{ l: 0.1237, r: 0 }, { l: 0.023, r: 0.0101 }, { l: 0, r: 0.18 }, { l: 0.0537, r: 0.1 }]) {
      const got = placed({ kind: 'image', x: 0, y: 0, w: 1000 * (1 - crop.l - crop.r), h: 4, src: '', crop: { ...crop, t: 0, b: 0 } } as never, { w, h: 4, rgba } as never, Infinity)!.pixels;
      const reds = new Set(Array.from({ length: got.w * got.h }, (_, i) => got.rgba[i * 4]));
      expect([JSON.stringify(crop), ...[...reds].sort()]).toEqual([JSON.stringify(crop), 0, 255]);
    }
  });
});
