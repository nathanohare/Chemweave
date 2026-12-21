// @vitest-environment jsdom
//
// Cropped pictures in drawings saved for Word, PowerPoint, RTF and OpenDocument: each cut down on its own, no
// sharper than print where it is placed, once, and only for a file that holds the cut picture (an SVG).
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Doc } from '../src/model';
import { docxDepsWith, pptxOptionsWith, CROP_KEPT_NOTE, CROP_MISSED_NOTE } from '../src/io/office-options';
import { writeDocx } from '../src/io/docx-write';
import { writeOdt } from '../src/io/odt';
import { writeRtf } from '../src/io/rtf';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';

// (a page's own image loading, which jsdom does not do, is all a ChemDraw object's EMF needs here)
vi.mock('../src/render/picture', async (orig) => ({ ...await orig<typeof import('../src/render/picture')>(), pictureEmfWithPictures: async () => new Uint8Array(8) }));

type Px = { w: number; h: number; rgba: Uint8Array };
type Crop = { l: number; t: number; r: number; b: number };
const A = 'data:image/jpeg;base64,AAAA', B = 'data:image/jpeg;base64,BBBB', TIFF = 'data:image/tiff;base64,CCCC';
const CROP: Crop = { l: 0.25, t: 0, r: 0.25, b: 0 };
const gray = (w: number, h: number): Px => ({ w, h, rgba: new Uint8Array(w * h * 4).fill(200) });
/** A drawing of pictures side by side, each `w` × `h` points. */
const drawing = (pics: { src: string; crop?: Crop }[], w = 72, h = 36) => {
  const d = new Doc();
  d.edit('pics', () => pics.forEach((p, i) => d.addShape({ kind: 'picture', x1: i * (w + 10), y1: 0, x2: i * (w + 10) + w, y2: h, px: { w: 4, h: 1 }, ...p } as never)));
  return d;
};
const deps = (pixels: (src: string) => Promise<Px | null>, chemdraw = false) => ({
  png: async () => new Uint8Array([1]), svgToPng: async () => new Uint8Array([1]), chemdraw: () => chemdraw, pixels,
});
/** The width and height in pixels of each PNG in an SVG (PNG 3rd edition, 11.2.1: IHDR's first two numbers). */
const pngSizes = (svg: string) => [...svg.matchAll(/data:image\/png;base64,([^"]+)/g)].map((m) => {
  const v = new DataView(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)).buffer);
  return [v.getUint32(16), v.getUint32(20)];
});
const inDocument = (d: Doc, objects: Record<number, object> = { 1: {} }): DocText => {
  const base = newDocument(), n = runStyleOf(base.styles.Normal);
  const ids = Object.keys(objects).map(Number);
  return { ...base, drawingStyle: { ...d.style }, runs: ids.map((i) => objectRun(i, n)), paras: [{}], objects: Object.fromEntries(ids.map((i) => [i, { kind: 'drawing', contents: d.contents(), ...objects[i] }])) as never };
};
const svgsIn = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).filter(([k]) => /^word\/media\/.*\.svg$/.test(k)).map(([, v]) => strFromU8(v));

describe('a cropped picture that cannot be read', () => {
  for (const kind of ['Word', 'PowerPoint'] as const) {
    it(`leaves the drawing's other cropped pictures cut down in a ${kind} file`, async () => {
      const read = async (src: string) => (src === TIFF ? null : gray(8, 2));
      const d = drawing([{ src: A, crop: CROP }, { src: TIFF, crop: CROP }, { src: B, crop: CROP }, { src: A }]);
      const got = kind === 'Word' ? await docxDepsWith(deps(read)).picture(d.contents(), d.style) : await pptxOptionsWith(deps(read)).picture(d);
      const hrefs = [...got!.svg!.matchAll(/href="([^",]*),([^"]*)"/g)].map((m) => `${m[1]},${m[2]}`.replace(/^data:image\/png.*/, 'cut'));
      // (each in its place; the one with no crop as it is, the one not read whole under its clip)
      expect(hrefs).toEqual(['cut', TIFF, 'cut', A]);
      expect(got!.svg!.match(/<image clip-path/g)).toHaveLength(1);
      expect(got!.note).toBe(CROP_MISSED_NOTE);
    });
  }
});

describe('the resolution a cropped picture is cut to', () => {
  it('is no more than 300 dots to the inch where it is placed, and its own when that is less', async () => {
    // 72 × 36 points is 1 × 0.5 inch: 300 × 150 dots at 300 to the inch. The crop leaves half of the width.
    for (const [px, want] of [[gray(4000, 1000), [300, 150]], [gray(200, 50), [100, 50]]] as const) {
      const d = drawing([{ src: A, crop: CROP }]);
      for (const got of [await docxDepsWith(deps(async () => px)).picture(d.contents(), d.style), await pptxOptionsWith(deps(async () => px)).picture(d)]) {
        expect(pngSizes(got!.svg!)).toEqual([want]);
        expect(got!.note).toBe(CROP_KEPT_NOTE);
      }
    }
  });

  it('is print resolution at the size an enlarged figure is shown in Word', async () => {
    const d = drawing([{ src: A, crop: CROP }]);
    const big = gray(4000, 1000);
    const file = await writeDocx(inDocument(d, { 1: { scale: 3 }, 2: { scale: 0.5 }, 3: {} }), docxDepsWith(deps(async () => big)));
    // (made smaller, it keeps what its own size takes, for when it is made larger again in Word)
    expect(svgsIn(file).map((s) => pngSizes(s)[0]).sort((a, b) => a[0] - b[0])).toEqual([[300, 150], [900, 450]]);
  }, 60_000);
});

describe('work on cropped pictures at each save', () => {
  it('is done once while the picture and its crop stay the same, and again when either changes', async () => {
    // (no two pixels alike, so another part cut out is another picture)
    const pixels = vi.fn(async (src: string): Promise<Px> => ({ w: 8, h: 4, rgba: Uint8Array.from({ length: 128 }, (_, i) => (i % 4 === 3 ? 255 : i + (src === B ? 90 : 0))) }));
    const save = async (d: Doc) => svgsIn(await writeDocx(inDocument(d), docxDepsWith(deps(pixels))))[0];
    const first = await save(drawing([{ src: A, crop: CROP }]));
    expect(await save(drawing([{ src: A, crop: CROP }]))).toBe(first);
    expect(pixels).toHaveBeenCalledTimes(1);
    // (a slide of the same picture at the same size: the same cut)
    await pptxOptionsWith(deps(pixels)).picture(drawing([{ src: A, crop: CROP }]));
    expect(pixels).toHaveBeenCalledTimes(1);
    const crops: Crop[] = [{ l: 0.5, t: 0, r: 0, b: 0 }, { l: 0, t: 0.5, r: 0, b: 0 }];
    const seen = new Set([first]);
    for (const p of [...crops.map((crop) => ({ src: A, crop })), { src: B, crop: CROP }]) seen.add(await save(drawing([p])));
    expect(pixels).toHaveBeenCalledTimes(4);
    expect(seen.size).toBe(4);
    // another size on the page is cut for that size
    await save(drawing([{ src: A, crop: CROP }], 144, 72));
    expect(pixels).toHaveBeenCalledTimes(5);
  }, 60_000);

  it('asks again for one that could not be read', async () => {
    let ok = false;
    const pixels = vi.fn(async () => (ok ? gray(8, 2) : null));
    const d = drawing([{ src: A, crop: CROP }]);
    expect((await docxDepsWith(deps(pixels)).picture(d.contents(), d.style))!.note).toBe(CROP_MISSED_NOTE);
    ok = true;
    expect((await docxDepsWith(deps(pixels)).picture(d.contents(), d.style))!.note).toBe(CROP_KEPT_NOTE);
  });

  it('is not done for RTF and OpenDocument files, nor for a ChemDraw object, which hold no such picture', async () => {
    const d = drawing([{ src: A, crop: CROP }]);
    d.edit('atoms', () => d.addAtom(0, 60));
    const pixels = vi.fn(async () => gray(8, 2));
    const said: string[] = [];
    const with_ = (chemdraw: boolean) => ({ ...docxDepsWith(deps(pixels, chemdraw)), warn: (n: string) => { said.push(n); } });
    await writeRtf(inDocument(d), with_(false));
    await writeOdt(inDocument(d), with_(false));
    expect(pixels).not.toHaveBeenCalled();
    const file = await writeDocx(inDocument(d), with_(true));
    expect(Object.keys(unzipSync(file)).some((k) => /oleObject/.test(k))).toBe(true);
    expect(pixels).not.toHaveBeenCalled();
    expect(said).toContain(CROP_KEPT_NOTE);
  }, 60_000);

  it('lets the cut pictures go some minutes after the last save that used them, so a closed document leaves nothing', async () => {
    const pixels = vi.fn(async () => gray(8, 2));
    const d = drawing([{ src: A, crop: CROP }]);
    const save = () => docxDepsWith(deps(pixels)).picture(d.contents(), d.style);
    vi.useFakeTimers();
    try {
      await save();
      // (AutoSave's next saves, each a minute after the last)
      for (let i = 0; i < 12; i++) { vi.advanceTimersByTime(60_000); await save(); }
      expect(pixels).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(10 * 60_000);
      expect(vi.getTimerCount()).toBe(0);
      await save();
      expect(pixels).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it('keeps a bounded number and size of cut pictures, the last used', async () => {
    const { CutPictures } = await import('../src/render/svg');
    const c = new CutPictures(3, 100);
    for (const k of ['a', 'b', 'c']) c.put(k, 'src', k);
    expect(c.get('a', 'src')).toBe('a');
    c.put('d', 'src', 'd');
    expect(['a', 'b', 'c', 'd'].map((k) => c.get(k, 'src'))).toEqual(['a', null, 'c', 'd']);
    expect(c.get('a', 'other')).toBeNull();
    c.put('big', 'src', 'x'.repeat(96));
    expect([c.get('a', 'src'), c.get('big', 'src')?.length]).toEqual([null, 96]);
    c.put('huge', 'src', 'x'.repeat(98));
    expect([c.get('huge', 'src'), c.get('big', 'src')?.length]).toEqual([null, 96]);
  });
});
