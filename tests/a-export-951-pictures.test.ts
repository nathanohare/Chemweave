// @vitest-environment jsdom
//
// Pictures in exported files: what a crop, a shape, or a color change leaves of them. jsdom has no
// canvas, so a stand-in notes what each one is drawn from and saved as. Each test fails without its fix.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Item } from '../src/render/vector';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

// (the app's modules are loaded afresh for each test, which takes a while on a busy computer)
vi.setConfig({ testTimeout: 30_000 });

const real = { ctx: HTMLCanvasElement.prototype.getContext, blob: HTMLCanvasElement.prototype.toBlob, url: HTMLCanvasElement.prototype.toDataURL };
/** The canvases saved (with their size and kind) and the parts of images drawn. */
let saved: { w: number; h: number; mime: string }[] = [];
let drawn: number[][] = [];
let img = { w: 400, h: 200 };
beforeEach(() => {
  saved = []; drawn = []; img = { w: 400, h: 200 };
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const block = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) });
    return new Proxy({}, {
      get: (_t, k) => (k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => block(w, h)
        : k === 'createImageData' ? block
          : k === 'drawImage' ? (_i: unknown, ...a: number[]) => { drawn.push(a); }
            : () => undefined),
      set: () => true,
    });
  } as never;
  HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, mime = 'image/png') {
    saved.push({ w: this.width, h: this.height, mime });
    cb({ arrayBuffer: async () => new Uint8Array(mime === 'image/jpeg' ? [0xff, 0xd8, 0xff, 0xab] : [0x89, 0x50, 0x4e, 0x47]).buffer } as unknown as Blob);
  } as never;
  HTMLCanvasElement.prototype.toDataURL = function (this: HTMLCanvasElement, mime = 'image/png') {
    saved.push({ w: this.width, h: this.height, mime });
    return `data:${mime};base64,AAAA`;
  } as never;
  vi.resetModules();
  // (a picture loads at once, at the size set in `img`)
  vi.stubGlobal('Image', class {
    onload?: () => void; naturalWidth = img.w; naturalHeight = img.h; width = img.w; height = img.h; complete = true;
    decode = async () => undefined;
    addEventListener(k: string, f: () => void) { if (k === 'load') setTimeout(f, 0); }
    set src(_v: string) { setTimeout(() => this.onload?.(), 0); }
  });
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = real.ctx; HTMLCanvasElement.prototype.toBlob = real.blob; HTMLCanvasElement.prototype.toDataURL = real.url;
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('Crop to Shape', () => {
  it('to a shape that is the whole box leaves the picture as it is', async () => {
    const fx = await import('../src/render/picture-fx');
    for (const shape of ['flowChartProcess', 'actionButtonBlank']) {
      expect(fx.knownShape(shape)).toBe(true);
      expect(fx.hasFx({ shape })).toBe(false);
      expect(fx.hidesPart({ shape })).toBe(false);
      expect(await fx.fxPng({ src: PNG, fx: { shape } })).toBeNull();
      // (the shape itself is kept, to be saved again)
      expect(fx.tidyFx({ shape })).toEqual({ shape });
    }
    for (const shape of ['ellipse', 'flowChartDecision', 'roundRect', 'flowChartTerminator']) expect(fx.hidesPart({ shape })).toBe(true);
  });
  it('lists the shape an opened file cut the picture to', async () => {
    const { pictureShapesWith, PICTURE_SHAPES } = await import('../src/render/picture-fx');
    expect(pictureShapesWith('flowChartProcess').at(-1)).toEqual({ prst: 'flowChartProcess', name: 'Flowchart: Process' });
    expect(pictureShapesWith(PICTURE_SHAPES[0].prst)).toBe(PICTURE_SHAPES);
    expect(pictureShapesWith('noSuchShape')).toBe(PICTURE_SHAPES);
    // (as Office names it: not "Action Button: Blank Action Button")
    expect(pictureShapesWith('actionButtonBlank').at(-1)!.name).toBe('Action Button: Blank');
  });
});

describe('Picture Format changes worked in for a file', () => {
  it('keep a photo a JPEG when only its colors change, and make a PNG when a part is cut away', async () => {
    const { fxPng } = await import('../src/render/picture-fx');
    await fxPng({ src: JPG, fx: { bright: 0.2 } }, undefined, { large: true });
    await fxPng({ src: JPG, fx: { shape: 'ellipse' } }, undefined, { large: true });
    await fxPng({ src: PNG, fx: { bright: 0.2 } }, undefined, { large: true });
    expect(saved.map((s) => s.mime)).toEqual(['image/jpeg', 'image/png', 'image/png']);
  });
  it('are worked at 3000 pixels for an SVG picture, not at its small size on the page', async () => {
    const { fxPng } = await import('../src/render/picture-fx');
    img = { w: 40, h: 20 };
    await fxPng({ src: 'data:image/svg+xml;base64,PHN2Zy8+', fx: { bright: 0.2 }, px: { w: 80, h: 40 } });
    expect(saved[0]).toMatchObject({ w: 3000, h: 1500 });
    // (shown an inch wide, 600 dots to the inch are plenty; saved larger than 3000, it keeps that)
    await fxPng({ src: 'data:image/svg+xml;base64,PHN2Zy8+', fx: { bright: 0.2 }, w: 72, h: 36 });
    expect(saved[1]).toMatchObject({ w: 600, h: 300 });
    await fxPng({ src: 'data:image/svg+xml;base64,PHN2Zy8+', fx: { bright: 0.2 }, px: { w: 4000, h: 2000 } });
    expect(saved[2]).toMatchObject({ w: 4000, h: 2000 });
  });
});

describe('a cropped picture in an SVG file', () => {
  const pic = (src: string, crop: { l: number; t: number; r: number; b: number }): Item => ({ kind: 'image', src, x: 0, y: 0, w: 100, h: 50, crop } as never);
  const cut = { l: 0.5, t: 0.5, r: 0, b: 0 };
  it('is a JPEG again when it was one', async () => {
    const { cropPicturesForSvg } = await import('../src/render/svg');
    const pixels = async () => ({ w: 40, h: 20, rgba: new Uint8ClampedArray(40 * 20 * 4).fill(255) });
    const src = async (s: string) => ((await cropPicturesForSvg([pic(s, cut)], pixels)).items[0] as Extract<Item, { kind: 'image' }>).src;
    expect(await src(JPG)).toMatch(/^data:image\/jpeg/);
    expect(await src(PNG)).toMatch(/^data:image\/png/);
  });
  it('keeps the resolution of a photo too large to read whole: only the part shown is read', async () => {
    const { imagePixels } = await import('../src/render/images');
    img = { w: 8000, h: 4000 };
    const whole = await imagePixels(PNG);
    expect(whole!.reduced).toBe(true);
    const part = await imagePixels(PNG, cut);
    expect(part).toMatchObject({ w: 4000, h: 2000 });
    expect(part!.reduced).toBeUndefined();
    const { cropPicturesForSvg } = await import('../src/render/svg');
    drawn = [];
    await cropPicturesForSvg([pic(PNG, { l: 0.99, t: 0.99, r: 0, b: 0 })], imagePixels);
    // (from the photo's own pixels at its lower right corner, one to one)
    expect(drawn.at(-1)).toEqual([7920, 3960, 80, 40, 0, 0, 80, 40]);
    // (an SVG picture has no pixels of its own to take a part of: read whole)
    expect((await imagePixels('data:image/svg+xml;base64,PHN2Zy8+', cut))!.part).toBeUndefined();
  });
  it('has that part read by the reader given, once for the same crop on many pages', async () => {
    const { cropPagesForSvg } = await import('../src/render/svg');
    const crop = { l: 0.99, t: 0.99, r: 0, b: 0 }, asked: unknown[] = [];
    const read = async (_s: string, part?: unknown) => { asked.push(part); return { w: 8, h: 4, rgba: new Uint8ClampedArray(8 * 4 * 4).fill(255), ...(part ? { part: true } : { reduced: true }) }; };
    expect(await cropPagesForSvg([1, 2, 3].map(() => ({ items: [pic(PNG, crop)] })), read)).toBe(0);
    expect(asked).toEqual([undefined, crop]);
  });
});

describe('a cropped picture of a chart', () => {
  it('is drawn whole on a document\'s page when turned, and not cropped a second time', async () => {
    const { newChartBox } = await import('../src/sheet/chart-box');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const { DocLayouter } = await import('../src/document/doc-layout');
    const { recordPages } = await import('../src/document/doc-paint');
    const { documentMeasure } = await import('../src/text/font-measure');
    const d = newDocument();
    const obj = { kind: 'picture', src: PNG, w: 300, h: 200, px: { w: 1, h: 1 }, crop: { l: 0.5, t: 0, r: 0, b: 0 }, rot: 90, chart: newChartBox('column', 300, 200) };
    const t = { ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: obj } } as never;
    const measure = documentMeasure((s: string, size: number) => s.length * size * 0.5);
    const pages = recordPages(t, new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t), () => null);
    const [image] = pages.flatMap((p) => p.items).filter((i) => i.kind === 'image');
    expect(image).toBeDefined();
    // (the chart is drawn whole into its box, as an unturned one is: its crop isn't cut out of that)
    expect((image as { crop?: unknown }).crop).toBeUndefined();
  }, 30_000);
  it('is drawn whole whatever Picture Format settings are on it, as the page draws it', async () => {
    const { newChartBox } = await import('../src/sheet/chart-box');
    const { showsFx } = await import('../src/render/picture-fx');
    const { recordPicture, dropUnreadFx } = await import('../src/render/picture');
    const { Doc } = await import('../src/model');
    const chart = newChartBox('column', 300, 200), crop = { l: 0.5, t: 0, r: 0, b: 0 }, fx = { shape: 'ellipse' };
    expect(showsFx({ fx })).toBe(true);
    expect(showsFx({ fx, chart })).toBe(false);
    // (corners so round that its text can't be cut: the one place a drawing's chart is still a picture)
    const d = new Doc();
    d.edit('Insert', () => { d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 200, src: PNG, px: { w: 1, h: 1 }, look: { round: 0.5 }, chart, crop, fx: { bright: 0.2 } } as never); });
    const [image] = recordPicture(d)!.items.filter((i) => i.kind === 'image');
    expect(image).toBeDefined();
    expect((image as { crop?: unknown }).crop).toBeUndefined();
    d.edit('Shape', () => { for (const s of d.shapes.values()) d.updateShape(s.id, { fx }); });
    expect(dropUnreadFx(d)).toBe(0);
  }, 30_000);
});

describe('a document picture saved to RTF', () => {
  const saveRtf = async (over: object, deps: object) => {
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const { writeRtf } = await import('../src/io/rtf');
    const d = newDocument();
    const t = { ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'picture', src: PNG, w: 72, h: 72, px: { w: 1, h: 1 }, ...over } } } as never;
    return new TextDecoder().decode(await writeRtf(t, deps));
  };
  it('goes in as the JPEG its color change was worked in as', async () => {
    const out = await saveRtf({ src: JPG, fx: { bright: 0.2 } }, { effectsPicture: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xab, 0xcd]) });
    expect(out).toContain('\\jpegblip');
    expect(out).not.toContain('\\pngblip');
  });
  it('is a chart drawn whole, with no crop or settings worked in', async () => {
    const { newChartBox } = await import('../src/sheet/chart-box');
    const { writeOdt } = await import('../src/io/odt');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const over = { src: PNG, w: 300, h: 200, crop: { l: 0.5, t: 0, r: 0, b: 0 }, fx: { shape: 'ellipse' }, chart: newChartBox('column', 300, 200) };
    const effectsPicture = vi.fn(async () => null), cropPicture = vi.fn(async () => null);
    expect(await saveRtf(over, { effectsPicture, cropPicture })).toContain('\\pict');
    const d = newDocument();
    await writeOdt({ ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'picture', px: { w: 1, h: 1 }, ...over } } } as never, { effectsPicture, cropPicture });
    expect(effectsPicture).not.toHaveBeenCalled();
    expect(cropPicture).not.toHaveBeenCalled();
  });
  it('has its crop passed along with its shape, so the shape is cut to the part shown', async () => {
    const asked: { crop?: unknown; fx?: unknown }[] = [];
    const crop = { l: 0.5, t: 0, r: 0, b: 0 };
    await saveRtf({ crop, fx: { shape: 'ellipse' } }, { effectsPicture: async (p: { crop?: unknown; fx?: unknown }) => { asked.push(p); return null; } });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ crop, fx: { shape: 'ellipse' } });
  });
  it('goes in without a color change that can\'t be worked in, and says so', async () => {
    const { EFFECTS_LOST_NOTE } = await import('../src/io/rtf');
    const notes: string[] = [];
    expect(await saveRtf({ fx: { bright: 0.2 } }, { effectsPicture: async () => null, warn: (n: string) => notes.push(n) })).toContain('\\pict');
    expect(notes).toContain(EFFECTS_LOST_NOTE);
  });
});

describe('Animate Reaction when no picture of the first frame can be made', () => {
  let made = 0;
  const run = async (what: 'video' | 'putOnSlide') => {
    made = 0;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(null); } as never;
    vi.doMock('../src/morph/mp4', () => ({ mp4Codec: async () => 'avc1', encodeMp4: async () => { made++; return new Uint8Array([1, 2]); } }));
    const { AnimateDialog } = await import('../src/ui/animate-dialog');
    const said: string[] = [], put = vi.fn();
    const fake = {
      clip: { box: { x1: 0, x2: 100 }, size: () => ({ w: 100, h: 50 }), rate: 30, length: 2, draw: () => undefined },
      timing: { width: 100 }, pause: () => undefined, say: (t: string) => said.push(t), close: () => undefined, hooks: { slide: () => 1, putOnSlide: put, flash: () => undefined },
      video: (...how: unknown[]) => (AnimateDialog.prototype as unknown as { video(...how: unknown[]): Promise<unknown> }).video.apply(fake, how),
    };
    const got = await (AnimateDialog.prototype as unknown as Record<string, () => Promise<unknown>>)[what].call(fake);
    vi.doUnmock('../src/morph/mp4');
    return { got, said, put };
  };
  it('still makes the video to save', async () => {
    expect((await run('video')).got).toMatchObject({ mp4: new Uint8Array([1, 2]), still: null });
  });
  it('says so for Insert on Slide, and puts nothing there', async () => {
    const { said, put } = await run('putOnSlide');
    expect(put).not.toHaveBeenCalled();
    expect(said.at(-1)).toContain('no picture of its first frame could be made');
    // (found out before the whole video is made, not after)
    expect(made).toBe(0);
  });
});
