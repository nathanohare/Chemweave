// @vitest-environment jsdom
//
// Photos with an Exif orientation (as phones write them): measured as they are shown, and the right
// way up in PDF, EPS, SVG and Office files. The photo is made here, byte by byte.

import { describe, it, expect, beforeAll } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Resvg } from '@resvg/resvg-wasm';
import { svgPng } from '../src/cli/png';
import { Deck } from '../src/deck/deck';
import { newDocument, type DocText } from '../src/document/document';
import { Doc } from '../src/model';
import { documentPictureSvgToShare } from '../src/io/clipboard';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { writeOdt } from '../src/io/odt';
import { jpegInfo, writePdf } from '../src/io/pdf';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { writeRtf } from '../src/io/rtf';
import { itemsToEps } from '../src/render/eps';
import { dataUrl, fromDataUrl, imageSize } from '../src/render/images';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';

const u16 = (v: number, le: boolean) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
const u32 = (v: number, le: boolean) => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
const segment = (marker: number, body: number[]) => [0xff, marker, ...u16(body.length + 2, false), ...body];
/** An Exif segment with an Orientation tag (Exif 2.32, 4.6.4: 0x0112, SHORT, one value). */
function exif(turn: number, le = false, change: (body: number[]) => number[] = (b) => b): number[] {
  const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42, le), ...u32(8, le), ...u16(1, le), ...u16(0x112, le), ...u16(3, le), ...u32(1, le), ...u16(turn, le), 0, 0, ...u32(0, le)];
  return segment(0xe1, change([0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]));
}
/** A gray JPEG of 16 by 8 pixels (ITU T.81, baseline): its left half white, its right half black. */
const JPEG = (app1: number[] = []): Uint8Array => new Uint8Array([
  0xff, 0xd8, ...app1,
  ...segment(0xdb, [0, ...Array(64).fill(8)]),
  ...segment(0xc0, [8, 0, 8, 0, 16, 1, 1, 0x11, 0]),
  ...segment(0xc4, [0x00, 0, 2, ...Array(14).fill(0), 7, 8]),
  ...segment(0xc4, [0x10, 1, ...Array(15).fill(0), 0]),
  ...segment(0xda, [1, 1, 0, 0, 63, 0]),
  0x3f, 0x90, 0x07, 0xff, 0xd9,
]);
/** Which side of the picture as shown its white half is on, for each orientation (from the tag's definition: where the first column goes). */
const WHITE: Record<number, 'left' | 'right' | 'top' | 'bottom'> = { 1: 'left', 2: 'right', 3: 'right', 4: 'left', 5: 'top', 6: 'top', 7: 'bottom', 8: 'bottom' };
const TURNS = [1, 2, 3, 4, 5, 6, 7, 8];
const shownSize = (turn: number) => (turn >= 5 ? { w: 8, h: 16 } : { w: 16, h: 8 });
const src = (turn: number) => dataUrl(JPEG(exif(turn)), 'image/jpeg');

/** The white side of a drawn picture, by the gray a tenth in from each side. */
function whiteSide(p: { width: number; height: number; data: Uint8Array }, box = { x: 0, y: 0, w: p.width, h: p.height }): string {
  const at = (fx: number, fy: number) => p.data[(Math.floor(box.y + fy * box.h) * p.width + Math.floor(box.x + fx * box.w)) * 4] > 128;
  const [l, r, t, b] = [at(0.1, 0.5), at(0.9, 0.5), at(0.5, 0.1), at(0.5, 0.9)];
  return l && !r ? 'left' : r && !l ? 'right' : t && !b ? 'top' : b && !t ? 'bottom' : 'none';
}
const svgToPng = (svg: string, w: number, h: number) => svgPng(svg, w, h);
// (the first picture drawn starts resvg)
beforeAll(async () => { await svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', 1, 1); });
const drawn = (svg: string, w = 200) => { const r = new Resvg(svg, { fitTo: { mode: 'width', value: w } }).render(); return { width: r.width, height: r.height, data: new Uint8Array(r.pixels) }; };
const PICTURES = { async picture() { return null; }, svgToPng } as never;

describe('a photo\'s size', () => {
  it.each(TURNS)('is the size it is shown at, orientation %i, in either byte order', (turn) => {
    for (const le of [false, true]) expect(imageSize(JPEG(exif(turn, le)), 'image/jpeg')).toEqual(shownSize(turn));
  });
  it('is as stored when the Exif data is missing, damaged or cut short', () => {
    const bad: number[][] = [
      [], exif(0), exif(9), exif(65535),
      exif(6, false, (b) => b.slice(0, 20)), exif(6, false, (b) => b.slice(0, 7)),
      exif(6, false, (b) => { b[6] = 0x58; return b; }), exif(6, false, (b) => { b[9] = 43; return b; }),
      exif(6, false, (b) => { b.splice(10, 4, 0xff, 0xff, 0xff, 0xff); return b; }), exif(6, false, (b) => { b.splice(10, 4, 0, 0, 0, 0); return b; }),
      exif(6, false, (b) => { b[19] = 4; return b; }), exif(6, false, (b) => { b[23] = 2; return b; }),
      [0xff, 0xe1, 0xff, 0xff],
    ];
    for (const app1 of bad) expect([null, 16]).toContain(imageSize(JPEG(app1), 'image/jpeg')?.w ?? null);
    // (a directory said to be longer than its segment stops at the segment's end)
    const long = exif(1, false, (b) => { b[14] = 0xff; b[15] = 0xff; b[17] = 0; return b; });
    expect(imageSize(JPEG(long), 'image/jpeg')).toEqual({ w: 16, h: 8 });
    const whole = JPEG(exif(6));
    for (let n = 0; n < whole.length; n++) expect(() => imageSize(whole.slice(0, n), 'image/jpeg')).not.toThrow();
  });
  it('is read alike by the size and the writers, however far into the file the tag is', () => {
    for (const [segments, size] of [[2, { w: 8, h: 16 }], [4, { w: 16, h: 8 }]] as const) {
      const far = Array.from({ length: segments }, () => segment(0xe2, Array(60000).fill(0))).flat();
      const bytes = JPEG([...far, ...exif(6)]), uri = dataUrl(bytes, 'image/jpeg');
      expect(imageSize(bytes, 'image/jpeg')).toEqual(size);
      expect(itemsToSvg([{ kind: 'image', src: uri, x: 0, y: 0, w: 40, h: 40 } as Item], BOX).includes('matrix(')).toBe(size.w === 8);
    }
  });
  it('is not taken from a later Exif segment, or one after the picture starts', () => {
    expect(imageSize(JPEG([...exif(1), ...exif(6)]), 'image/jpeg')).toEqual({ w: 16, h: 8 });
    const late = JPEG(); const at = late.length - 2;
    expect(imageSize(new Uint8Array([...late.slice(0, at), ...exif(6), ...late.slice(at)]), 'image/jpeg')).toEqual({ w: 16, h: 8 });
  });
});

const item = (turn: number, more = {}): Item => ({ kind: 'image', src: src(turn), x: 10, y: 20, w: 40, h: 40, ...more }) as Item;
const BOX = { x1: 0, y1: 0, x2: 60, y2: 80 };

describe('a turned photo in a PDF', () => {
  /** What the drawing operators do with the photo's own first column (its white side), worked out from the matrices in the page's text. */
  const sideInPdf = async (turn: number) => {
    const pdf = await writePdf([{ w: 60, h: 80, items: [item(turn)] }], { title: 'x', image: async (s) => { const { bytes } = fromDataUrl(s); return { kind: 'jpeg', bytes, ...jpegInfo(bytes)! }; }, compress: false } as never);
    const { unzlibSync } = await import('fflate');
    const raw = Buffer.from(pdf).toString('latin1');
    let page = '';
    for (let i = raw.indexOf('stream\n'); i >= 0; i = raw.indexOf('stream\n', i + 7)) {
      const end = raw.indexOf('endstream', i);
      const body = Buffer.from(raw.slice(i + 7, end), 'latin1');
      let text = body.toString('latin1');
      try { text = strFromU8(unzlibSync(new Uint8Array(body))); } catch { /* not packed */ }
      if (/\/I\d+ Do/.test(text)) page = text;
    }
    expect(page).toMatch(/Do/);
    let m = [1, 0, 0, 1, 0, 0];
    for (const c of page.slice(0, page.indexOf(' Do')).matchAll(/([-\d. ]+?) cm/g)) {
      const [a, b, x, d, e, f] = c[1].trim().split(/\s+/).slice(-6).map(Number);
      m = [a * m[0] + b * m[2], a * m[1] + b * m[3], x * m[0] + d * m[2], x * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]];
    }
    // (the middle of the photo's white half, in the unit square: a quarter across, half up; the page's y goes up)
    const x = 0.25 * m[0] + 0.5 * m[2] + m[4], y = 80 - (0.25 * m[1] + 0.5 * m[3] + m[5]);
    return Math.abs(x - 20) < 0.01 ? 'left' : Math.abs(x - 40) < 0.01 ? 'right' : Math.abs(y - 30) < 0.01 ? 'top' : Math.abs(y - 50) < 0.01 ? 'bottom' : `${x},${y}`;
  };
  it.each(TURNS)('is the right way up, orientation %i', async (turn) => { expect(await sideInPdf(turn)).toBe(WHITE[turn]); });
});

describe('a turned photo in an EPS picture', () => {
  it.each(TURNS)('is the right way up, orientation %i', async (turn) => {
    const { bytes } = fromDataUrl(src(turn));
    const got = await itemsToEps([item(turn)], BOX, async () => ({ kind: 'jpeg', bytes, ...jpegInfo(bytes)! }));
    const eps = typeof got === 'string' ? got : new TextDecoder('latin1').decode(got as never);
    const m = /40 40 scale(?: \[([-\d. ]+)\] concat)? \/DeviceGray/.exec(eps)!;
    const [a, b, c, d, e, f] = (m[1] ?? '1 0 0 1 0 0').split(' ').map(Number);
    // (y down, as the page is set up for the picture)
    const x = 0.25 * a + 0.5 * c + e, y = 0.25 * b + 0.5 * d + f;
    expect(x < 0.4 ? 'left' : x > 0.6 ? 'right' : y < 0.4 ? 'top' : 'bottom').toBe(WHITE[turn]);
  });
});

describe('a turned photo in an SVG file', () => {
  it.each(TURNS)('is the right way up in a program that does not look at the tag, orientation %i', (turn) => {
    const p = drawn(itemsToSvg([item(turn)], BOX), 240);
    expect(whiteSide(p, { x: 40, y: 80, w: 160, h: 160 })).toBe(WHITE[turn]);
    // (nor turned twice in one that does)
    if (turn > 1) expect(itemsToSvg([item(turn)], BOX)).not.toContain(src(turn));
  });
  it.each(TURNS)('is the right way up in Copy as SVG of a Document\'s picture, orientation %i', async (turn) => {
    const { svg } = (await documentPictureSvgToShare({ kind: 'picture', src: src(turn), w: 40, h: 40 }))!;
    expect(whiteSide(drawn(svg))).toBe(WHITE[turn]);
    if (turn > 1) expect(svg).not.toContain(src(turn));
  });
  it('is cropped as it is shown', () => {
    // orientation 6: white above, black below; the top half cut away leaves black
    const p = drawn(itemsToSvg([item(6, { crop: { l: 0, t: 0.5, r: 0, b: 0 } })], BOX), 240);
    const at = (x: number, y: number) => p.data[(y * 240 + x) * 4 + 3] ? p.data[(y * 240 + x) * 4] : -1;
    expect([at(60, 100), at(180, 220)].every((v) => v >= 0 && v < 40)).toBe(true);
    expect(at(20, 100)).toBe(-1);
  });
});

describe('a turned photo in Office files', () => {
  const doc = (turn: number, more = {}): DocText => ({ ...newDocument(), runs: [{ text: '\ufffc', obj: 1 }], objects: { 1: { kind: 'picture', src: src(turn), w: 80, h: 80, px: shownSize(turn), ...more } } }) as unknown as DocText;
  /** The picture's own pixels: a program that looks at no tag shows these. */
  const side = (bytes: Uint8Array) => { const size = imageSize(bytes, 'image/png')!; const p = drawn(`<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}"><image width="${size.w}" height="${size.h}" href="${dataUrl(bytes, 'image/png')}"/></svg>`); return { size, white: whiteSide(p) }; };
  const media = (zip: Uint8Array, dir: RegExp) => { const z = unzipSync(zip); return z[Object.keys(z).find((k) => dir.test(k))!]; };
  it.each(TURNS.slice(1))('is upright in Word, OpenDocument, RTF and PowerPoint, orientation %i', async (turn) => {
    const want = { size: shownSize(turn), white: WHITE[turn] };
    expect(side(media(await writeDocx(doc(turn), PICTURES), /^word\/media\//))).toEqual(want);
    expect(side(media(await writeOdt(doc(turn), PICTURES), /^(?:Pictures|media)\//))).toEqual(want);
    const rtf = new TextDecoder().decode(await writeRtf(doc(turn), PICTURES));
    expect(rtf).toContain('\\pngblip');
    expect(side(new Uint8Array(Buffer.from(/\\pngblip[^\n]*\n([0-9a-f\n]+)\}/i.exec(rtf)![1].replace(/\n/g, ''), 'hex')))).toEqual(want);
    const deck = new Deck(new Doc()), slide = new Doc();
    slide.edit('Picture', () => {
      slide.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 90, y2: 90, src: src(turn), px: shownSize(turn) });
      slide.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 10, x2: 180, y2: 90, picFill: { src: src(turn), px: shownSize(turn) } } as never);
    });
    const background = { kind: 'picture', src: src(turn), px: shownSize(turn), fit: 'stretch' };
    const pptx = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '', background }] } as never, PICTURES));
    const pics = Object.keys(pptx).filter((k) => k.startsWith('ppt/media/'));
    expect(pics.length).toBeGreaterThan(0);
    for (const k of pics) expect(side(pptx[k]), k).toEqual(want);
    const rels = strFromU8(pptx['ppt/slides/_rels/slide1.xml.rels']);
    expect(rels.split('../media/').length - 1).toBeGreaterThanOrEqual(1);
  });
  it('is made upright once, not again at every save', async () => {
    let made = 0;
    const count = { async picture() { return null; }, svgToPng: (svg: string, w: number, h: number) => { made++; return svgToPng(svg, w, h); } } as never;
    // (a photo of its own, by the bytes after its end: none of the others' copies fit it)
    const once = (n: number) => { const d = doc(6); (d.objects[1] as { src: string }).src = dataUrl(new Uint8Array([...JPEG(exif(6)), n]), 'image/jpeg'); return d; };
    const first = await writeDocx(once(1), count);
    const again = await writeDocx(once(1), count);
    expect(made).toBe(1);
    expect(media(again, /^word\/media\//)).toEqual(media(first, /^word\/media\//));
    await writeDocx(once(2), count);
    expect(made).toBe(2);
  });
  it('is saved as it is when it is not turned', async () => {
    expect(media(await writeDocx(doc(1), PICTURES), /^word\/media\//)).toEqual(JPEG(exif(1)));
  });
  it('is not turned twice when the file turns the picture itself as the tag says', async () => {
    const z = unzipSync(await writeDocx(doc(1, { rot: 90 }), PICTURES));
    const name = Object.keys(z).find((k) => k.startsWith('word/media/'))!;
    z[name] = JPEG(exif(6));
    // (as another program's file, with nothing kept beside it)
    for (const k of Object.keys(z)) if (k.startsWith('customXml/')) z[k] = strToU8('<x/>');
    const o = Object.values((await readDocx(zipSync(z))).doc.objects)[0] as { src: string; rot?: number; px?: unknown };
    expect(o.rot).toBe(90);
    expect(imageSize(fromDataUrl(o.src).bytes, 'image/jpeg')).toEqual({ w: 16, h: 8 });
    expect(o.px).toEqual({ w: 16, h: 8 });
  });
  it('is not turned twice on a slide that turns it itself', async () => {
    const deck = new Deck(new Doc()), slide = new Doc();
    slide.edit('Picture', () => { slide.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 90, y2: 50, rot: 90, src: src(1), px: shownSize(1) }); });
    const z = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, PICTURES));
    z[Object.keys(z).find((k) => k.startsWith('ppt/media/'))!] = JPEG(exif(6));
    const s = readPptx(zipSync(z)).slides[0].contents.shapes.find((x) => x.kind === 'picture')!;
    expect([s.rot, s.px]).toEqual([90, { w: 16, h: 8 }]);
    expect(imageSize(fromDataUrl(s.src!).bytes, 'image/jpeg')).toEqual({ w: 16, h: 8 });
  });
});

describe('a drawing saved with a turned photo', () => {
  it('keeps the photo\'s box and the photo, and knows its size upright', () => {
    const d = new Doc();
    // (as earlier versions placed it: a landscape box, from the size as stored)
    d.edit('Picture', () => { d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 160, y2: 80, src: src(6), px: { w: 16, h: 8 } }); });
    const back = readCdxml(writeCdxml(d, { name: 'x.cdxml', textMeasure: (t: string, s: number) => t.length * s * 0.5 })).doc;
    const s = [...back.shapes.values()][0];
    expect([s.x2 - s.x1, s.y2 - s.y1].map(Math.round)).toEqual([160, 80]);
    expect(s.src).toBe(src(6));
    expect(s.px).toEqual({ w: 8, h: 16 });
  });
});
