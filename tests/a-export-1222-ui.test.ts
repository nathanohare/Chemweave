// @vitest-environment jsdom
//
// Coordinators batch 1222 (exported pictures, PDFs and printing), the parts that need a page: every
// test fails on the code before its fix. The browser's picture loading is stood in for, so a test
// says when a picture has loaded; pictures and files are made here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { makeFxCanvas } from '../src/render/picture-fx';
import { fxDrawingLoading, fxDrawingReady } from '../src/render/fx-ready';
import { copyDrawing, drawingSvgToShare } from '../src/io/clipboard';
import { Doc, type Shape } from '../src/model';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
let n = 0;
/** A picture's data, different each time so nothing loaded by another test is found again. */
const png = () => `data:image/png;base64,${Buffer.from(`picture ${n++}`).toString('base64')}`;

/** The pictures asked for, loaded when a test says so. */
let asked: { src: string; onload?: () => void; onerror?: () => void; naturalWidth: number; naturalHeight: number; width: number; height: number }[] = [];
const loaded = (src: string) => asked.filter((i) => i.src === src).forEach((i) => i.onload?.());
const failed = (src: string) => asked.filter((i) => i.src === src).forEach((i) => i.onerror?.());
const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
const was = { getContext: proto.getContext, toBlob: proto.toBlob, toDataURL: proto.toDataURL };

beforeEach(() => {
  asked = [];
  vi.stubGlobal('Image', class { src = ''; naturalWidth = 4; naturalHeight = 2; width = 4; height = 2; constructor() { asked.push(this as never); } });
  const ctx: unknown = new Proxy({}, {
    get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => ctx),
    set: () => true,
  });
  proto.getContext = () => ctx;
  proto.toBlob = (cb: BlobCallback) => cb(new Blob(['png'], { type: 'image/png' }));
  proto.toDataURL = () => 'data:image/png;base64,AAAA';
  vi.stubGlobal('Path2D', class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
});
afterEach(() => { vi.unstubAllGlobals(); Object.assign(proto, was); document.body.replaceChildren(); });

const drawing = (o: Partial<Shape>) => {
  const d = new Doc();
  d.edit('add', () => d.addShape({ x1: 0, y1: 0, x2: 40, y2: 20, ...o } as never));
  return d;
};

describe('the Spectra page of a compound with several files', () => {
  const C2A = 'sections/s-972b3c47_synthesis-and-charac/compounds/c-26c39a99_1-phenylethan';
  it('shows the first file’s pages while the next is still being read', async () => {
    const root = join(__dirname, 'fixtures', 'si-example');
    const f = new MemoryFolder('si-example');
    const walk = (d: string): void => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
      }
    };
    walk(root);
    const c0 = JSON.parse(new TextDecoder().decode(f.files.get(`${C2A}/compound.json`))) as Json;
    const files = ((c0.values as Json).spectra as Json[]).map((s) => String(s.file ?? '')).filter(Boolean);
    expect(files.length).toBeGreaterThan(1);
    for (const x of files) f.files.set(`${C2A}/${x.includes('/') ? x : `spectra/${x}`}`, new Uint8Array([37, 80, 68, 70, n++]));
    const project = await SiProject.open(f);
    const compound = project.compounds.find((x) => x.id === 'c-26c39a99')!;
    let reads = 0;
    const page = new SiSpectraPage({
      project, compound, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      // (the second file is never read to its end)
      pdfPages: () => (reads++ ? new Promise(() => {}) : Promise.resolve([{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }])), contentBox: async () => null, inkMap: async () => null,
      act: async (g: () => Promise<void>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.append(page.el);
    for (let i = 0; i < 50 && reads < 2; i++) await tick(10);
    await tick(20);
    expect(reads).toBe(2);
    expect(page.el.querySelectorAll('.si-spectra-list button')).toHaveLength(1);
    expect(page.el.textContent).toContain('Reading more spectra…');
    // (its place is changed only once all are there)
    expect((page as unknown as { state: { down: boolean } }).state?.down ?? false).toBe(false);
  });
});

describe('a stretched picture cut to a shape', () => {
  it('is cut to the shape at the proportions it is shown at, so round corners stay round', () => {
    // every point traced, where it falls on the canvas
    const pts: { x: number; y: number }[] = [];
    let m = { x: 0, y: 0, sx: 1, sy: 1 };
    const kept: typeof m[] = [];
    const put = (x: number, y: number) => { pts.push({ x: m.x + x * m.sx, y: m.y + y * m.sy }); };
    const acts: Record<string, (...a: number[]) => unknown> = {
      save: () => { kept.push({ ...m }); }, restore: () => { m = kept.pop()!; },
      translate: (x, y) => { m = { ...m, x: m.x + x * m.sx, y: m.y + y * m.sy }; }, scale: (x, y) => { m = { ...m, sx: m.sx * x, sy: m.sy * y }; },
      moveTo: put, lineTo: put, bezierCurveTo: (_a, _b, _c, _d, x, y) => put(x, y), quadraticCurveTo: (_a, _b, x, y) => put(x, y),
      arc: (x, y, r, a, b) => { put(x + r * Math.cos(a), y + r * Math.sin(a)); put(x + r * Math.cos(b), y + r * Math.sin(b)); },
      ellipse: (x, y, rx, ry, _t, a, b) => { put(x + rx * Math.cos(a), y + ry * Math.sin(a)); put(x + rx * Math.cos(b), y + ry * Math.sin(b)); },
    };
    proto.getContext = () => new Proxy({}, { get: (_t, k) => acts[k as string] ?? (() => undefined), set: () => true });
    // 100 × 100 pixels, shown twice as wide as high
    makeFxCanvas({ width: 100, height: 100, naturalWidth: 100, naturalHeight: 100 } as never, { src: png(), px: { w: 100, h: 100 }, x1: 0, y1: 0, x2: 200, y2: 100 }, { shape: 'roundRect' });
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    // how far in from the corner the straight edges start, on the page
    const across = 2 * Math.min(...pts.filter((p) => near(p.y, 0)).map((p) => p.x)), down = Math.min(...pts.filter((p) => near(p.x, 0)).map((p) => p.y));
    expect(down).toBeGreaterThan(1);
    expect(across).toBeCloseTo(down, 2);
    // (and it still fills the picture)
    expect(Math.max(...pts.map((p) => p.x))).toBeCloseTo(100, 5);
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(100, 5);
  });
});

describe('a shape filled with a picture', () => {
  it('is waited for before a drawing is copied or exported', async () => {
    const src = png(), d = drawing({ kind: 'rect', picFill: { src } } as never);
    expect(fxDrawingLoading(d)).toBe(true);
    let ready = false;
    const wait = fxDrawingReady(d).then(() => { ready = true; });
    await tick(5);
    expect(ready).toBe(false);
    loaded(src);
    await wait;
    expect(fxDrawingLoading(d)).toBe(false);
  });
  it('is said to be left out of Copy as SVG when it can’t be read', async () => {
    const src = png(), d = drawing({ kind: 'geo', geo: 'ellipse', picFill: { src } } as never);
    const got = drawingSvgToShare(d, null);
    failed(src);
    expect((await got)?.missed).toBe(1);
  });
});

describe('Copy in a browser while a picture with effects is still loading', () => {
  it('asks the clipboard at once, and gives it the picture once that has loaded', async () => {
    const src = png(), d = drawing({ kind: 'picture', src, px: { w: 4, h: 2 }, fx: { recolor: { kind: 'grey' } } } as never);
    const written: Record<string, Promise<Blob> | Blob>[] = [];
    class Item { static supports() { return false; } constructor(public items: Record<string, Promise<Blob> | Blob>) { written.push(items); } }
    vi.stubGlobal('ClipboardItem', Item);
    let gave = false;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (list: Item[]) => { await list[0].items['image/png']; gave = true; } } });
    const copy = copyDrawing(d, null);
    await tick(10);
    expect(written.length).toBeGreaterThan(0);
    expect(gave).toBe(false);
    loaded(src);
    await copy;
    await tick(5);
    expect(gave).toBe(true);
  });
});

describe('a picture whose data is not in the file', () => {
  it('is left out, on screen and in an SVG', () => {
    const item = (src: string) => ({ kind: 'image', src, x: 0, y: 0, w: 10, h: 10, px: { w: 1, h: 1 } }) as unknown as Item;
    const box = { x1: 0, y1: 0, x2: 10, y2: 10 };
    expect(itemsToSvg([item('picture.png')], box)).not.toContain('<image');
    expect(itemsToSvg([item('data:image/png;base64,AAAA')], box)).toContain('<image');
    expect(fxDrawingLoading(drawing({ kind: 'rect', picFill: { src: 'picture.png' } } as never))).toBe(false);
    expect(asked.map((i) => i.src)).not.toContain('picture.png');
  });
});
