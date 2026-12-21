// @vitest-environment jsdom
//
// Batch 828, outside review round: Copy as SVG strips an old Chemweave drawing quickly, under a
// prefixed metadata element too, and from a Document's SVG picture; an EMF's cropped PNG keeps its
// crop exact; Batch Convert holds a name for one folder however its path is spelled; a TIFF named
// .png has no PNG size. Every file here is built in the test. Chemistry is textbook: ethanol C2H6O
// (PubChem CID 702).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { svgWithDrawing } from '../src/io/picture-drawing';
import { writeCdxml } from '../src/io/cdxml-write';
import { documentPictureSvgToShare } from '../src/io/clipboard';
import { dataUrl, imageSize } from '../src/render/images';
import { emfToSvg, rgbaToPng } from '../src/render/emf-read';
import { freeBatchName, releaseBatchName } from '../src/io/batch-convert';

/** Ethanol (C–C–O). */
function ethanol(): Doc {
  const d = new Doc();
  d.bulk(() => {
    const c1 = d.addAtom(100, 100), c2 = d.addAtom(112.5, 92.8), o = d.addAtom(125, 100, 8);
    d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
  });
  return d;
}

const count = (s: string, part: string) => s.split(part).length - 1;

/** Builds an EMF a record at a time, with a header for a 1000 × 500 pixel picture on a 100 px/mm device (as tests/emf-read.test.ts). */
class Emf {
  private recs: number[][] = [];
  raw(type: number, body: Uint8Array): this {
    const padded = new Uint8Array(Math.ceil(body.length / 4) * 4);
    padded.set(body);
    const words = new Int32Array(padded.buffer);
    this.recs.push([type, 8 + padded.length, ...words]);
    return this;
  }
  bytes(): Uint8Array {
    const header = new DataView(new ArrayBuffer(108));
    const h = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    h.forEach((v, i) => header.setInt32(i * 4, v | 0, true));
    const words = [...this.recs, [14, 20, 0, 16, 20]].flat();
    const out = new Uint8Array(108 + words.length * 4);
    out.set(new Uint8Array(header.buffer));
    const dv = new DataView(out.buffer);
    words.forEach((v, i) => dv.setInt32(108 + i * 4, v | 0, true));
    return out;
  }
}

describe('outside review round: Copy as SVG', () => {
  it('an SVG with many unclosed metadata openings has its old drawing taken out quickly', () => {
    const old = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', writeCdxml(ethanol()));
    // (a comment full of <metadata openings that never close, after the drawing: each read to the
    // end of the text took seconds in all)
    const hostile = old.replace('<rect', `<!--${'<metadata '.repeat(20000)}--><rect`);
    const t0 = performance.now();
    const again = svgWithDrawing(hostile, writeCdxml(ethanol()));
    const ms = performance.now() - t0;
    expect(count(again, 'chemweave-drawing')).toBe(1);
    expect(ms).toBeLessThan(1000);
  });

  it('a drawing in a namespace-prefixed metadata element is taken out too', () => {
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', writeCdxml(ethanol()))
      .replace('<metadata>', '<svg:metadata xmlns:svg="http://www.w3.org/2000/svg">').replace('</metadata>', '</svg:metadata>');
    expect(svg).toContain('<svg:metadata');
    const again = svgWithDrawing(svg, writeCdxml(ethanol()));
    expect(count(again, 'chemweave-drawing')).toBe(1);
    expect(again).not.toContain('svg:metadata');
  });

  it('a Document\'s SVG picture is given without the drawing it held from before', async () => {
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', writeCdxml(ethanol()));
    expect(svg).toContain('chemweave-drawing');
    const got = await documentPictureSvgToShare({ kind: 'picture', src: dataUrl(new TextEncoder().encode(svg), 'image/svg+xml'), w: 10, h: 10 });
    expect(got?.svg).toContain('<rect');
    expect(got?.svg).not.toContain('chemweave-drawing');
  });
});

describe('outside review round: EMF pictures', () => {
  it('a PNG cropped by 4 of its 1004 pixels keeps that crop, not rounded away', () => {
    const png = rgbaToPng(new Uint8Array(1004 * 1 * 4).fill(255), 1004, 1);
    const bmi = new Uint8Array(40);
    const b = new DataView(bmi.buffer);
    b.setUint32(0, 40, true); b.setInt32(4, 1004, true); b.setInt32(8, 1, true); b.setUint16(12, 1, true); b.setUint32(16, 5, true); b.setUint32(20, png.length, true);
    // StretchDIBits ([MS-EMF] 2.3.1.7): bounds, dest x y, src x y w h, bmi offset and size, bits offset and size, usage, rop, dest w h
    const head = new Uint8Array(72);
    const h = new DataView(head.buffer);
    const ints = [0, 0, 100, 50, 10, 20, 4, 0, 1000, 1, 80, 40, 120, png.length, 0, 0xcc0020, 100, 50];
    ints.forEach((n, i) => h.setInt32(i * 4, n, true));
    const body = new Uint8Array(72 + 40 + png.length);
    body.set(head); body.set(bmi, 72); body.set(png, 112);
    const r = emfToSvg(new Emf().raw(81, body).bytes())!;
    // (4 / 1000 of the destination's width cut off on the left; 1004 / 1000 of it wide)
    expect(r.svg).toMatch(/<image x="-0\.004" y="0" width="1\.004" height="1" preserveAspectRatio="none"/);
  });
});

describe('outside review round: Batch Convert', () => {
  it('two conversions into one folder spelled two ways never pick the same name', async () => {
    const taken = async () => { await new Promise((r) => setTimeout(r, 5)); return false; };
    const [a, b] = await Promise.all([freeBatchName('ethanol', 'png', new Set(), taken, 'C:\\Out'), freeBatchName('ethanol', 'png', new Set(), taken, 'c:/out/')]);
    expect(a).not.toBe(b);
    releaseBatchName('C:\\Out', a); releaseBatchName('c:/out/', b);
    expect(await freeBatchName('ethanol', 'png', new Set(), async () => false, 'C:/OUT')).toBe('ethanol.png');
    releaseBatchName('C:/OUT', 'ethanol.png');
  });
});

describe('outside review round: pictures', () => {
  it('a TIFF named .png has no PNG size', () => {
    // a little-endian TIFF's header (TIFF 6.0, section 2: "II", 42, the first IFD's offset), nonzero bytes after it
    const tiff = new Uint8Array(64);
    tiff.set([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
    for (let i = 8; i < 64; i++) tiff[i] = 0x10;
    expect(imageSize(tiff, 'image/png')).toBeNull();
  });
});
