// @vitest-environment jsdom
//
// File ▸ Print and cropped pictures: the picture is cut down to the part shown, as Export to PDF
// cuts it, so the cropped-away part can't be taken back out of a PDF printed from the app.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { cropPagesForSvg, cropPicturesForSvg, itemsToSvg } from '../src/render/svg';
import { Workbook } from '../src/sheet/workbook';
import { cropSheetPictures, printSheet } from '../src/ui/sheet-print';
import type { SheetObject } from '../src/sheet/sheet-objects';
import type { Item } from '../src/render/vector';

// (main.ts is the app's shell and can't be loaded in a test: the print code is checked in its source)
const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
const body = (head: string) => { const at = main.indexOf(head); expect(at).toBeGreaterThan(0); return main.slice(at, main.indexOf('\n}\n', at)); };

describe('File ▸ Print with a cropped picture', () => {
  it('cuts the picture down before any page is made, for documents, slides and drawings', () => {
    const p = body('async function printNow(');
    expect(p).toContain('cropPagesForSvg(');
    // (no page is drawn from a picture recorded with its crop still on it)
    expect(p).not.toMatch(/itemsToSvg\(pic\.items/);
    expect(p).not.toMatch(/itemsToSvg\(recordSlide\(/);
    // a document's pages are cut before their SVGs are made
    const doc = p.slice(p.indexOf('if (docFile) {'));
    expect(doc.indexOf('cropPagesForSvg(')).toBeGreaterThan(0);
    expect(doc.indexOf('cropPagesForSvg(')).toBeLessThan(doc.indexOf('pages.map(pageSvgOf)'));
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
    expect(cut).toEqual({ items: [], missed: 1 });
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
    const printed = printSheet(wb, wb.sheet, { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 }, { file: 'test.xlsx', objects: cut.objects });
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
    expect(lost).toEqual({ objects: [], missed: 1 });
    // an uncropped picture, or one only inset, is passed on as it is, unread
    const plain = [picture(undefined), picture({ l: -0.1, t: 0, r: 0, b: 0 })];
    expect((await cropSheetPictures(plain, async () => { throw new Error('read'); })).objects).toEqual(plain);
  });

  it('File ▸ Print cuts a sheet\'s pictures before its pages are made', () => {
    const p = body('async function printNow(');
    const sheet = p.slice(p.indexOf('if (sheetActive()) {', p.indexOf('fxPicturesReady')));
    expect(sheet.indexOf('printedObjects(')).toBeGreaterThan(0);
    expect(sheet.indexOf('printedObjects(')).toBeLessThan(sheet.indexOf('printedSheet('));
    expect(sheet.slice(sheet.indexOf('printedSheet('), sheet.indexOf('printPages(')).includes('objects: cut.objects')).toBe(true);
  });
});
