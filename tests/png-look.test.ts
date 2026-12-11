// @vitest-environment jsdom
//
// A picture's look (src/io/png-hash.ts) as Word files keep it: unpacked into no more room than its
// pixels need, not worked out for a huge picture, worked out once a save for a picture used again,
// and fine enough (16 by 16) to tell two line drawings of the same size apart. PNG files built here
// (ISO/IEC 15948); the structures drawn as lines, benzene with its three inner double-bond lines and
// cyclohexane without (skeletal formulas as IUPAC, "Graphical representation standards for
// chemical structure diagrams", Pure Appl. Chem. 2008, 80, 277, draws them).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fflate from 'fflate';
import { hashDistance, pngLookHash, pngAverageHash } from '../src/io/png-hash';
import { rgbaToPng } from '../src/render/emf-read';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { Contents } from '../src/model';

vi.mock('fflate', async (importOriginal) => {
  const m = await importOriginal<typeof import('fflate')>();
  return { ...m, unzlibSync: vi.fn(m.unzlibSync) };
});
const unzlib = vi.mocked(fflate.unzlibSync);
beforeEach(() => { unzlib.mockClear(); });

/** A PNG (RGBA, 8 bits) whose header says w x h and whose pixel data is `data`, deflated. */
function pngOf(w: number, h: number, data: Uint8Array): Uint8Array {
  const chunk = (name: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    new DataView(out.buffer).setUint32(0, body.length);
    out.set([...name].map((c) => c.charCodeAt(0)), 4);
    out.set(body, 8);
    return out; // (no CRC: the reader doesn't check it)
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', fflate.zlibSync(data)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

type Seg = [number, number, number, number];
const hexagon = (): [number, number][] => Array.from({ length: 6 }, (_, i) => { const t = (Math.PI / 3) * i + Math.PI / 6; return [0.5 + 0.4 * Math.cos(t), 0.5 + 0.4 * Math.sin(t)]; });
const ring = (pts: [number, number][]): Seg[] => pts.map((p, i) => [p[0], p[1], pts[(i + 1) % 6][0], pts[(i + 1) % 6][1]]);
const H = hexagon();
const CYCLOHEXANE = ring(H);
// (the three inner lines of benzene's double bonds, inside alternate ring bonds)
const BENZENE = [...CYCLOHEXANE, ...[0, 2, 4].map((i): Seg => { const a = H[i], b = H[(i + 1) % 6], s = 0.78; return [0.5 + (a[0] - 0.5) * s, 0.5 + (a[1] - 0.5) * s, 0.5 + (b[0] - 0.5) * s, 0.5 + (b[1] - 0.5) * s]; })];
/** Lines drawn black on white, `w` x `h` pixels; `noise` a little of the change compressing again makes. */
function lines(w: number, h: number, segs: Seg[], noise = 0, width = 0.012): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const ink = segs.some(([x1, y1, x2, y2]) => {
      const dx = x2 - x1, dy = y2 - y1;
      const t = Math.max(0, Math.min(1, ((u - x1) * dx + (v - y1) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(u - x1 - t * dx, v - y1 - t * dy) < width;
    });
    const n = noise ? ((x * 7 + y * 13) % 5) - 2 : 0;
    const val = ink ? 0 : 255;
    px.set([Math.min(255, Math.max(0, val + n * noise)), Math.min(255, Math.max(0, val - n * noise)), Math.min(255, Math.max(0, val + n * noise)), 255], (y * w + x) * 4);
  }
  return rgbaToPng(px, w, h);
}

describe('a picture\'s look', () => {
  it('unpacks no more than the pixels its header gives, whatever the data unpacks to', () => {
    // 10 x 10 RGBA: 10 rows of a filter byte and 40 bytes; the data unpacks to 8 MB
    const bomb = pngOf(10, 10, new Uint8Array(8 * 1024 * 1024));
    pngLookHash(bomb);
    expect(unzlib).toHaveBeenCalledTimes(1);
    expect((unzlib.mock.results[0].value as Uint8Array).length).toBeLessThanOrEqual(10 * 41);
  });

  it('is not worked out for a picture of more than 16 million pixels (its size tells it apart)', () => {
    const huge = pngOf(5000, 4000, new Uint8Array(100));
    expect(pngLookHash(huge)).toBeNull();
    expect(pngAverageHash(huge)).toBeNull();
    expect(unzlib).not.toHaveBeenCalled();
  });

  it('tells benzene from cyclohexane drawn the same size, and knows each made smaller and compressed again', () => {
    const benzene = pngLookHash(lines(240, 240, BENZENE))!, cyclohexane = pngLookHash(lines(240, 240, CYCLOHEXANE))!;
    expect(benzene).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDistance(benzene, cyclohexane)).toBeGreaterThan(12);
    expect(hashDistance(benzene, pngLookHash(lines(96, 96, BENZENE, 3, 0.016))!)).toBeLessThanOrEqual(12);
    expect(hashDistance(cyclohexane, pngLookHash(lines(150, 150, CYCLOHEXANE, 3, 0.014))!)).toBeLessThanOrEqual(12);
  });
});

describe('a structure\'s picture in a Word file', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const drawing: Contents = { atoms: [], bonds: [], captions: [{ id: 1, x: 0, y: 0, runs: [{ text: 'benzene' }], justify: 'left' }], arrows: [], shapes: [] };
  const benzenePng = lines(240, 240, BENZENE);
  const deps: DocxDeps = { async picture() { return { png: benzenePng, w: 120, h: 120 }; }, async svgToPng() { return PNG; } };
  const docOf = (n: number): DocText => {
    const d = newDocument();
    const st = runStyleOf(d.styles.Normal);
    const objects: DocText['objects'] = {};
    for (let i = 1; i <= n; i++) objects[i] = { kind: 'drawing', contents: drawing, alt: 'Benzene' };
    return { ...d, runs: Array.from({ length: n }, (_, i) => objectRun(i + 1, st)), paras: [paraFromStyle(d.styles.Normal, {})], objects };
  };

  it('has its look worked out once a save, however many times the picture is used', async () => {
    await writeDocx(docOf(3), deps);
    expect(unzlib).toHaveBeenCalledTimes(1);
  });

  it('comes in as a picture when Word put cyclohexane of the same size in its place', async () => {
    const p = fflate.unzipSync(await writeDocx(docOf(1), deps));
    const rid = /<a:blip r:embed="([^"]+)"/.exec(fflate.strFromU8(p['word/document.xml']))![1];
    const rels = fflate.strFromU8(p['word/_rels/document.xml.rels']);
    const target = new DOMParser().parseFromString(rels, 'application/xml').querySelector(`Relationship[Id="${rid}"]`)!.getAttribute('Target')!;
    const kinds = async (png: Uint8Array) => Object.values((await readDocx(fflate.zipSync({ ...p, ['word/' + target]: png }))).doc.objects).map((o) => o.kind);
    expect(await kinds(lines(240, 240, CYCLOHEXANE))).toEqual(['picture']);
    // (and as the structure when Word compressed the picture: smaller, a little changed)
    expect(await kinds(lines(150, 150, BENZENE, 3, 0.014))).toEqual(['drawing']);
  });

  it('tells by its look when the SVG beside it was left out by a program that saved the file again (#757)', async () => {
    const svgDeps: DocxDeps = { ...deps, async picture() { return { png: benzenePng, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"/>', w: 120, h: 120 }; } };
    const p = fflate.unzipSync(await writeDocx(docOf(1), svgDeps));
    const body = fflate.strFromU8(p['word/document.xml']);
    expect(body).toContain('svgBlip');
    const rid = /<a:blip r:embed="([^"]+)"/.exec(body)![1];
    const rels = fflate.strFromU8(p['word/_rels/document.xml.rels']);
    const target = new DOMParser().parseFromString(rels, 'application/xml').querySelector(`Relationship[Id="${rid}"]`)!.getAttribute('Target')!;
    // the SVG gone, and the PNG compressed again (smaller, a little changed)
    const noSvg = fflate.strToU8(body.replace(/<a:extLst>.*?<\/a:extLst>/, ''));
    const kinds = async (png: Uint8Array) => Object.values((await readDocx(fflate.zipSync({ ...p, 'word/document.xml': noSvg, ['word/' + target]: png }))).doc.objects).map((o) => o.kind);
    expect(await kinds(lines(150, 150, BENZENE, 3, 0.014))).toEqual(['drawing']);
    // another picture in its place is still Word's picture
    expect(await kinds(lines(240, 240, CYCLOHEXANE))).toEqual(['picture']);
  });

  it('comes in as a picture when a JPEG of the same shape was put in its place, the SVG gone and the name and alt text kept', async () => {
    const svgDeps: DocxDeps = { ...deps, async picture() { return { png: benzenePng, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"/>', w: 120, h: 120 }; } };
    const p = fflate.unzipSync(await writeDocx(docOf(1), svgDeps));
    const body = fflate.strFromU8(p['word/document.xml']);
    const rid = /<a:blip r:embed="([^"]+)"/.exec(body)![1];
    const rels = fflate.strFromU8(p['word/_rels/document.xml.rels']);
    const target = new DOMParser().parseFromString(rels, 'application/xml').querySelector(`Relationship[Id="${rid}"]`)!.getAttribute('Target')!;
    // a JPEG (ITU-T T.81: SOI, a baseline frame header giving 240 x 240, EOI), square as the
    // structure's picture is, whose look can't be worked out here
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 240, 0, 240, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
    const noSvg = fflate.strToU8(body.replace(/<a:extLst>.*?<\/a:extLst>/, ''));
    expect(fflate.strFromU8(noSvg)).toContain('descr="Benzene"');
    const got = await readDocx(fflate.zipSync({ ...p, 'word/document.xml': noSvg, ['word/' + target]: jpeg }));
    expect(Object.values(got.doc.objects).map((o) => o.kind)).toEqual(['picture']);
  });
});
