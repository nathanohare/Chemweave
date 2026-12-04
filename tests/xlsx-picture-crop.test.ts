// @vitest-environment jsdom
//
// A picture cropped in Excel (Picture Format > Crop, saved as a:srcRect in the picture's
// blipFill) shows only the part kept, on the sheet and when printed, and is saved back cropped:
// the cropped-away part is not shown again or stretched over the box.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, XlsxPictures } from '../src/io/xlsx';
import { SheetObject, newObjectId, objectSvg, pictureCrop } from '../src/sheet/sheet-objects';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const u8copy = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const pic = (o: Partial<SheetObject> = {}): SheetObject => ({ id: newObjectId(), kind: 'picture', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 120, h: 80, src: PNG, ...o });

/** An .xlsx with one picture, its blipFill given a srcRect as Excel writes one (ECMA-376 §20.1.8.55). */
async function excelCropped(srcRect: string): Promise<Uint8Array> {
  const wb = new Workbook();
  wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic()]); });
  const files: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, pictures)))) files[k] = u8copy(v);
  const dr = strFromU8(files['xl/drawings/drawing1.xml']);
  expect(dr).toContain('<a:stretch>');
  files['xl/drawings/drawing1.xml'] = u8copy(strToU8(dr.replace(/(<a:blip [^>]*\/>)(<a:stretch>)/, `$1${srcRect}$2`)));
  expect(strFromU8(files['xl/drawings/drawing1.xml'])).toContain(srcRect);
  return zipSync(files);
}

describe('pictures cropped in Excel', () => {
  it('are read with their crop and saved back with it', async () => {
    // l, t, r, b in 1000ths of a percent of the picture (ECMA-376 §20.1.10.40 ST_Percentage)
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="10000" t="5000" r="20000" b="25000"/>'));
    const o = book.sheet.objects[0];
    expect(o.kind).toBe('picture');
    expect(o.crop).toEqual({ l: 0.1, t: 0.05, r: 0.2, b: 0.25 });
    const dr = strFromU8(unzipSync(await writeXlsx(book, pictures))['xl/drawings/drawing1.xml']);
    expect(dr).toContain('<a:srcRect l="10000" t="5000" r="20000" b="25000"/>');
  });

  it('opens, prints and saves a crop that leaves half a percent of the width', async () => {
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="99500" b="99000"/>'));
    const o = book.sheet.objects[0];
    expect(o.crop).toEqual({ l: 0.995, t: 0, r: 0, b: 0.99 });
    const svg = new DOMParser().parseFromString(objectSvg(o), 'image/svg+xml');
    const img = svg.getElementsByTagName('image')[0];
    expect(img.parentElement?.getAttribute('overflow')).toBe('hidden');
    expect(Number(img.getAttribute('width'))).toBeCloseTo(o.w * 200, 2);
    expect(Number(img.getAttribute('height'))).toBeCloseTo(o.h * 100, 2);
    const dr = strFromU8(unzipSync(await writeXlsx(book, pictures))['xl/drawings/drawing1.xml']);
    expect(dr).toContain('<a:srcRect l="99500" t="0" r="0" b="99000"/>');
  });

  it('keeps a crop that leaves a tenth of a percent, and drops one that leaves less', async () => {
    const { book: kept } = await readXlsx(await excelCropped('<a:srcRect l="99900"/>'));
    expect(pictureCrop(kept.sheet.objects[0])).toEqual({ l: 0.999, t: 0, r: 0, b: 0 });
    // (l="99999" keeps a thousandth of a percent: drawn, it would be the picture 100,000 times its size)
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="99999"/>'));
    const o = book.sheet.objects[0];
    expect(pictureCrop(o)).toBeNull();
    const img = new DOMParser().parseFromString(objectSvg(o), 'image/svg+xml').getElementsByTagName('image')[0];
    expect(Number(img.getAttribute('width'))).toBeCloseTo(o.w, 2);
  });

  it('keep the valid sides of a crop whose other side is not a finite number', async () => {
    // 1e309 is past the largest double, so Number() gives Infinity
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="1e309" t="10000"/>'));
    const crop = book.sheet.objects[0].crop!;
    expect(crop).toEqual({ l: 0, t: 0.1, r: 0, b: 0 });
    for (const v of Object.values(crop)) expect(Number.isFinite(v)).toBe(true);
    const dr = strFromU8(unzipSync(await writeXlsx(book, pictures))['xl/drawings/drawing1.xml']);
    expect(dr).toContain('<a:srcRect l="0" t="10000" r="0" b="0"/>');
  });

  it('save a crop set in the model, keep the whole picture in the file and read it back the same', async () => {
    const wb = new Workbook();
    const crop = { l: 0.1, t: 0.2, r: 0.3, b: 0.05 };
    wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic({ crop })]); });
    const bytes = await writeXlsx(wb, pictures);
    const files = unzipSync(bytes);
    expect(strFromU8(files['xl/drawings/drawing1.xml'])).toContain('<a:srcRect l="10000" t="20000" r="30000" b="5000"/>');
    // the cropped-away part is kept in the file, so the crop can be undone in Excel
    expect(files['xl/media/image1.png']).toBeDefined();
    const back = await readXlsx(bytes);
    expect(back.book.sheet.objects[0].crop).toEqual(crop);
    expect(back.warnings.join(' ')).not.toMatch(/picture/i);
  });

  it('have no crop when it cuts nothing or leaves nothing across', () => {
    expect(pictureCrop(pic({ crop: { l: 0, t: 0, r: 0, b: 0 } }))).toBeNull();
    expect(pictureCrop(pic({ crop: { l: 0.5, t: 0, r: 0.5, b: 0 } }))).toBeNull();
  });

  it('leave out a crop that cuts nothing off or leaves nothing to show', async () => {
    const none = await readXlsx(await excelCropped('<a:srcRect/>'));
    expect(none.book.sheet.objects[0].crop).toBeUndefined();
    const all = await readXlsx(await excelCropped('<a:srcRect l="60000" r="50000"/>'));
    expect(all.book.sheet.objects[0].crop).toBeUndefined();
    // an uncropped picture is saved with no srcRect
    const dr = strFromU8(unzipSync(await writeXlsx(none.book, pictures))['xl/drawings/drawing1.xml']);
    expect(dr).not.toContain('srcRect');
  });

  it('print only the part kept, stretched over the box', () => {
    const o = pic({ w: 120, h: 80, crop: { l: 0.25, t: 0, r: 0.25, b: 0.5 } });
    expect(pictureCrop(o)).toEqual({ l: 0.25, t: 0, r: 0.25, b: 0.5 });
    const doc = new DOMParser().parseFromString(objectSvg(o), 'image/svg+xml');
    const img = doc.getElementsByTagName('image')[0];
    // half the width kept across 120 px: the whole picture is 240 px wide, moved 60 px left;
    // half the height kept across 80 px: 160 px high, not moved
    expect(img.getAttribute('width')).toBe('240');
    expect(img.getAttribute('height')).toBe('160');
    expect(img.getAttribute('x')).toBe('-60');
    expect(img.getAttribute('y')).toBe('0');
    // inside a box of the object's size that cuts off the rest
    const box = img.parentElement!;
    expect(box.localName).toBe('svg');
    expect(box.getAttribute('width')).toBe('120');
    expect(box.getAttribute('height')).toBe('80');
    expect(box.getAttribute('overflow')).toBe('hidden');
  });

  // A negative srcRect side is an inset: the picture sits that far inside its box, the space
  // between left empty (ECMA-376 Part 1, 20.1.8.55 srcRect; its a:ST_Percentage values,
  // 20.1.10.40, may be negative).
  it('are read with an inset (a negative side), printed inset and saved back with it', async () => {
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="-10000" r="-10000"/>'));
    const o = book.sheet.objects[0];
    expect(o.crop).toEqual({ l: -0.1, t: 0, r: -0.1, b: 0 });
    // 120% of the picture across the box: the picture is 1/1.2 of the box wide, a tenth of that in
    const img = new DOMParser().parseFromString(objectSvg(o), 'image/svg+xml').getElementsByTagName('image')[0];
    expect(Number(img.getAttribute('width'))).toBeCloseTo(o.w / 1.2, 1);
    expect(Number(img.getAttribute('x'))).toBeCloseTo(o.w / 12, 1);
    const dr = strFromU8(unzipSync(await writeXlsx(book, pictures))['xl/drawings/drawing1.xml']);
    expect(dr).toContain('<a:srcRect l="-10000" t="0" r="-10000" b="0"/>');
  });

  it('drop the crop across an axis with a side past the whole picture, so it is never moved out of sight', async () => {
    // l = 50 cuts fifty pictures' widths; with r = -49.5 half a width is kept, fifty widths off the box
    expect(pictureCrop(pic({ crop: { l: 50, t: 0.1, r: -49.5, b: 0 } }))).toEqual({ l: 0, t: 0.1, r: 0, b: 0 });
    expect(pictureCrop(pic({ crop: { l: 50, t: 0, r: -49.5, b: 0 } }))).toBeNull();
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="5000000" r="-4950000"/>'));
    const o = book.sheet.objects[0];
    expect(o.crop).toBeUndefined();
    const img = new DOMParser().parseFromString(objectSvg(o), 'image/svg+xml').getElementsByTagName('image')[0];
    expect(img.getAttribute('x')).toBe('0');
    expect(Number(img.getAttribute('width'))).toBe(o.w);
  });

  it('are read with a crop written with percent signs', async () => {
    // a:ST_Percentage may also be written as "10%" (ECMA-376 Part 1, 20.1.10.40; Strict files)
    const { book } = await readXlsx(await excelCropped('<a:srcRect l="10%" b="25%"/>'));
    expect(book.sheet.objects[0].crop).toEqual({ l: 0.1, t: 0, r: 0, b: 0.25 });
  });

  describe('on the sheet', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('draw only the part kept, stretched over the box', () => {
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      // a 400 x 200 picture, loaded (jsdom loads no images)
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(400);
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(200);
      const quiet = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => quiet as never);
      const host = new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost;
      const root = document.createElement('div');
      document.body.append(root);
      const view = new SheetView(root, host);
      const calls: unknown[][] = [];
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'drawImage' ? (...a: unknown[]) => calls.push(a.slice(1)) : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
      // a quarter cut from the left and right, a tenth from the top and four tenths from the bottom
      view.paintObject(ctx, pic({ w: 120, h: 80, crop: { l: 0.25, t: 0.1, r: 0.25, b: 0.4 } }), 1);
      expect(calls).toHaveLength(1);
      const [sx, sy, sw, sh, dx, dy, dw, dh] = calls[0] as number[];
      expect([sx, sy, sw, sh].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([100, 20, 200, 100]);
      expect([dx, dy, dw, dh]).toEqual([0, 0, 120, 80]);
      // an uncropped picture is drawn whole over the box
      calls.length = 0;
      view.paintObject(ctx, pic({ w: 120, h: 80 }), 2);
      expect(calls).toEqual([[0, 0, 240, 160]]);
      root.remove();
      vi.unstubAllGlobals();
    });

    it('draw a picture inset where a side is negative, leaving that part of the box empty', () => {
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(400);
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(200);
      const quiet = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => quiet as never);
      const host = new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost;
      const root = document.createElement('div');
      document.body.append(root);
      const view = new SheetView(root, host);
      const calls: unknown[][] = [];
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'drawImage' ? (...a: unknown[]) => calls.push(a.slice(1)) : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
      // inset a tenth on the left, a quarter cut from the right: 85% of the picture across the box,
      // so the three quarters kept fill 0.75/0.85 of the 120 px, starting 0.1/0.85 of it in
      view.paintObject(ctx, pic({ w: 120, h: 80, crop: { l: -0.1, t: 0, r: 0.25, b: 0 } }), 1);
      expect(calls).toHaveLength(1);
      const got = (calls[0] as number[]).map((v) => Math.round(v * 1000) / 1000);
      expect(got).toEqual([0, 0, 300, 200, Math.round((0.1 / 0.85) * 120 * 1000) / 1000, 0, Math.round((0.75 / 0.85) * 120 * 1000) / 1000, 80]);
      root.remove();
      vi.unstubAllGlobals();
    });
  });
});
