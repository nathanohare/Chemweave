// @vitest-environment jsdom
//
// File ▸ Print and cropped pictures: the picture is cut down to the part shown, as Export to PDF
// cuts it, so the cropped-away part can't be taken back out of a PDF printed from the app.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { cropPagesForSvg, cropPicturesForSvg, itemsToSvg } from '../src/render/svg';
import { Workbook } from '../src/sheet/workbook';
import { cropSheetPictures, objectsPrinted, printSheet } from '../src/ui/sheet-print';
import { unzlibSync } from 'fflate';
import type { SheetObject } from '../src/sheet/sheet-objects';
import type { Item } from '../src/render/vector';

// (main.ts is the app's shell and can't be loaded in a test: the print code is checked in its source)
const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
const body = (head: string) => { const at = main.indexOf(head); expect(at).toBeGreaterThan(0); return main.slice(at, main.indexOf('\n}\n', at)); };

describe('File ▸ Print with a cropped picture', () => {
  it('cuts the picture down before any page is made, for documents, slides and drawings', () => {
    const p = body('function printSource(');
    expect(p).toContain('cropPagesForSvg(');
    // (no page is drawn from a picture recorded with its crop still on it)
    expect(p).not.toMatch(/itemsToSvg\(pic\.items/);
    expect(p).not.toMatch(/itemsToSvg\(recordSlide\(/);
    // a document's pages are cut before their SVGs are made
    const doc = p.slice(p.indexOf('if (docFile) {'));
    expect(doc.indexOf('cropPagesForSvg(')).toBeGreaterThan(0);
    expect(doc.indexOf('cropPagesForSvg(')).toBeLessThan(doc.indexOf('pageSvgOf(p)'));
  });

  it('a page\'s cropped picture is sent as the part shown only, and each picture is read once', async () => {
    const w = 40, rgba = new Uint8Array(w * w * 4).fill(255);
    const pic = (x: number): Item => ({ kind: 'image', x, y: 0, w: 20, h: 40, src: 'data:image/png;base64,AAAA', crop: { l: 0.5, t: 0, r: 0, b: 0 } } as Item);
    const pages = [{ items: [pic(0)] }, { items: [pic(50)] }];
    let reads = 0;
    const missed = await cropPagesForSvg(pages, async () => { reads++; return { w, h: w, rgba }; });
    expect(missed).toBe(0);
    expect(reads).toBe(1);
    for (const p of pages) {
      const svg = itemsToSvg(p.items, { x1: 0, y1: 0, x2: 100, y2: 40 });
      expect(svg).not.toContain('clip-path');
      expect(svg).not.toContain('data:image/png;base64,AAAA');
    }
    // one that can't be read is left out, not sent whole
    const lost = [{ items: [pic(0)] }];
    expect(await cropPagesForSvg(lost, async () => null)).toBe(1);
    expect(lost[0].items).toHaveLength(0);
  });
});

describe('File ▸ Print with a cropped picture too big to cut', () => {
  it('leaves that picture out and counts it, and the rest of the printout is still made', async () => {
    // (pixels whose copy can't be made: as a picture past what the browser can hold fails when cut)
    const huge = { w: 40, h: 40, get rgba(): Uint8Array { throw new RangeError('Array buffer allocation failed'); } };
    const pic = (x: number): Item => ({ kind: 'image', x, y: 0, w: 20, h: 40, src: 'data:image/png;base64,AAAA', crop: { l: 0.5, t: 0, r: 0, b: 0 } } as Item);
    const line: Item = { kind: 'path', segs: [{ k: 'M', x: 0, y: 0 }, { k: 'L', x: 10, y: 10 }], stroke: '#000000', width: 1 } as Item;
    const pages = [{ items: [pic(0), line] }];
    expect(await cropPagesForSvg(pages, async () => huge)).toBe(1);
    expect(pages[0].items).toEqual([line]);
    const cut = await cropPicturesForSvg([pic(0)], async () => huge);
    expect(cut).toEqual({ items: [], missed: 1, missedAt: [{ src: 'data:image/png;base64,AAAA', x: 0, y: 0, w: 20, h: 40 }] });
  });
});

describe('File ▸ Print of a sheet with a cropped picture', () => {
  const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const picture = (crop: SheetObject['crop']): SheetObject => ({ id: 1, kind: 'picture', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 80, h: 40, src: SRC, crop });

  it('sends the picture cut down to the part shown, not the whole picture under a clip', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, 'x'));
    wb.sheet.objects = [picture({ l: 0.5, t: 0, r: 0, b: 0 })];
    let reads = 0;
    const cut = await cropSheetPictures(wb.sheet.objects, async () => { reads++; return { w: W, h: W, rgba }; });
    expect(cut.missed).toBe(0);
    expect(reads).toBe(1);
    expect(cut.objects[0].crop).toBeUndefined();
    expect(cut.objects[0].src).not.toBe(SRC);
    // (the sheet's own picture is left as it is)
    expect(wb.sheet.objects[0].crop).toEqual({ l: 0.5, t: 0, r: 0, b: 0 });
    const printed = printSheet(wb, wb.sheet, { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 }, { file: 'test.xlsx', cut });
    const page = printed!.pages.join('');
    expect(page).not.toContain(SRC);
    expect(page).not.toContain('overflow="hidden"');
    expect(page).toContain(cut.objects[0].src);
  });

  it('keeps a side inset (a negative crop) as an inset of the cut picture, and leaves out one that can\'t be read', async () => {
    // half cut off on the left, inset a quarter of the whole picture on the right: the picture is
    // 80 / (1 - 0.5 + 0.25) wide and the kept half of it is inset 0.25 / 0.5 of that half
    const cut = await cropSheetPictures([picture({ l: 0.5, t: 0, r: -0.25, b: 0 })], async () => ({ w: W, h: W, rgba }));
    expect(cut.objects[0].crop).toEqual({ l: 0, t: 0, r: -0.5, b: 0 });
    const lost = await cropSheetPictures([picture({ l: 0.5, t: 0, r: 0, b: 0 })], async () => null);
    expect(lost).toEqual({ sheet: null, objects: [], missed: 1 });
    // an uncropped picture, or one only inset, is passed on as it is, unread
    const plain = [picture(undefined), picture({ l: -0.1, t: 0, r: 0, b: 0 })];
    expect((await cropSheetPictures(plain, async () => { throw new Error('read'); })).objects).toEqual(plain);
  });

  it('File ▸ Print cuts a sheet\'s pictures before its pages are made', () => {
    const p = body('function printSource(');
    const sheet = p.slice(p.indexOf('if (sheetActive()) {'), p.indexOf('const docFile'));
    expect(sheet.indexOf('printedObjects(')).toBeGreaterThan(0);
    expect(sheet.indexOf('printedObjects(')).toBeLessThan(sheet.indexOf('printedSheet('));
    expect(sheet.slice(sheet.indexOf('printedSheet(')).includes('cut: objects })')).toBe(true);
  });
});

/** The RGBA pixels of a PNG as rgbaToPng writes it (8-bit RGBA, no filter on any row). */
function pngRgba(src: string): { w: number; h: number; rgba: Uint8Array } {
  const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
  const dv = new DataView(bytes.buffer);
  const w = dv.getUint32(16), h = dv.getUint32(20);
  const parts: Uint8Array[] = [];
  for (let at = 8; at < bytes.length;) {
    const n = dv.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + n));
    at += 12 + n;
  }
  const raw = unzlibSync(Uint8Array.from(parts.flatMap((p) => [...p])));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) rgba.set(raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)), y * w * 4);
  return { w, h, rgba };
}

describe('File ▸ Print of a sheet: pictures cut to a shape, copies, other sheets and print areas', () => {
  const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const picture = (o: Partial<SheetObject> = {}): SheetObject => ({ id: 1, kind: 'picture', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 40, h: 40, src: SRC, ...o });
  const deps = { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 };

  it('a picture cut to an oval has its corners made clear, not only hidden under a clip', async () => {
    const cut = await cropSheetPictures([picture({ clip: 'ellipse' })], async () => ({ w: W, h: W, rgba }));
    expect(cut.missed).toBe(0);
    expect(cut.objects[0].src).not.toBe(SRC);
    const px = pngRgba(cut.objects[0].src!);
    const alpha = (x: number, y: number) => px.rgba[(y * px.w + x) * 4 + 3];
    // (the corner of the box is outside the oval, its middle inside)
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(px.w - 1, px.h - 1)).toBe(0);
    expect(alpha(px.w >> 1, px.h >> 1)).toBe(255);
    // also when the picture is cropped too: the corner of the part shown is outside the oval
    const both = await cropSheetPictures([picture({ clip: 'ellipse', crop: { l: 0.5, t: 0, r: 0, b: 0 } })], async () => ({ w: W, h: W, rgba }));
    const q = pngRgba(both.objects[0].src!);
    expect(q.rgba[3]).toBe(0);
    expect(q.rgba[((q.h >> 1) * q.w + (q.w >> 1)) * 4 + 3]).toBe(255);
  });

  it('reads a picture once for all its cropped copies', async () => {
    let reads = 0;
    const crop = { l: 0.5, t: 0, r: 0, b: 0 };
    const cut = await cropSheetPictures([picture({ crop }), picture({ id: 2, crop }), picture({ id: 3, crop })], async () => { reads++; return { w: W, h: W, rgba }; });
    expect(cut.objects).toHaveLength(3);
    expect(reads).toBe(1);
  });

  it('prints a picture whose inset, made relative to the part kept, is past what a picture may have on one side, where it shows', async () => {
    // (60 picture widths inset on the left, half cut off on the right: 120 of the part kept, past 100;
    // the part kept is drawn where it shows in the box rather than left out)
    const cut = await cropSheetPictures([picture({ crop: { l: -60, t: -0.1, r: 0.5, b: 0 } })], async () => ({ w: W, h: W, rgba }));
    expect(cut.missed).toBe(0);
    expect(cut.objects).toHaveLength(1);
  });

  it('prints a sheet\'s cut pictures only with that sheet', async () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    const [one, two] = wb.sheets;
    wb.build(() => { one.setInput(0, 0, 'x'); two.setInput(0, 0, 'y'); });
    one.objects = [picture({ crop: { l: 0.5, t: 0, r: 0, b: 0 } })];
    const cut = await cropSheetPictures(one.objects, async () => ({ w: W, h: W, rgba }), one);
    expect(printSheet(wb, two, deps, { file: 'test.xlsx', cut })).toBeNull();
    expect(printSheet(wb, one, deps, { file: 'test.xlsx', cut })).not.toBeNull();
  });

  it('cuts only the pictures on the pages printed (the print area)', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, 'x'); s.setInput(40, 10, 'y'); });
    s.objects = [picture(), picture({ id: 2, at: { row: 30, col: 8, dx: 0, dy: 0 } })];
    expect(objectsPrinted(s, deps, { file: 'test.xlsx', selection: { r1: 0, c1: 0, r2: 3, c2: 3 } }).map((o) => o.id)).toEqual([1]);
    expect(objectsPrinted(s, deps, { file: 'test.xlsx' }).map((o) => o.id)).toEqual([1, 2]);
  });

  it('File ▸ Print prints nothing when another sheet was gone to while the pictures were cut', () => {
    const p = body('function printSource(');
    const sheet = p.slice(p.indexOf('if (sheetActive()) {'), p.indexOf('const docFile'));
    expect(sheet).toMatch(/if \(sheetMode\.view\.sheet !== objects\.sheet\) return \{ error/);
    // (Entire Workbook has its own check, before each sheet's cells are made)
    const [book, one] = [sheet.slice(0, sheet.indexOf('const how = ')), sheet.slice(sheet.indexOf('const how = '))];
    expect(book.indexOf('wb.sheets[i] !== objects.sheet')).toBeGreaterThan(0);
    expect(book.indexOf('wb.sheets[i] !== objects.sheet')).toBeLessThan(book.indexOf('printedSheet('));
    expect(one.indexOf('sheetMode.view.sheet !== objects.sheet')).toBeLessThan(one.indexOf('printedSheet('));
    // and the other modes print nothing for a tab left while their pictures were cut
    const now = body('async function printNow(');
    const print = now.slice(now.indexOf('print: (what, device)'), now.indexOf('printPages(what, device)'));
    expect(print).toContain('if (focusTab() !== tab) return;');
  });
});
