// File ▸ Print and cropped pictures: the picture is cut down to the part shown, as Export to PDF
// cuts it, so the cropped-away part can't be taken back out of a PDF printed from the app.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { cropPagesForSvg, itemsToSvg } from '../src/render/svg';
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
