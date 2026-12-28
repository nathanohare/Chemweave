// @vitest-environment jsdom
//
// The same fixes as tests/export-embed-b11.test.ts, written against modules and exports that were already
// there before the fixes (batch-convert, clipboard, picture-drawing, cdxml-write, and main.ts read as text),
// so they load on the commit before the fixes and fail there:
// 1. a picture file keeps the drawing inside only as far as the picture shows it;
// 2. the drawing, picture and name are taken before the Save As window opens;
// 3. Export PDF leaves the drawing out when it holds a cropped picture, as the other pictures do;
// 4. pasting a picture with a drawing inside keeps the picture, so Insert as Picture can be offered.
// The molecule is ethanol (CCO) and the notes are made-up words, not lab data.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { writeCdxml } from '../src/io/cdxml-write';
import { drawingInSvg, svgWithDrawing } from '../src/io/picture-drawing';
import { writeBatchItem } from '../src/io/batch-convert';
import { readPasteEvent } from '../src/io/clipboard';

const L = ACS_1996.bondLength;
const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fnSource = (head: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };

/** Ethanol with a shown note, a hidden note and a hidden rectangle. */
function drawing(): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.bulk(() => {
    const a = d.addAtom(0, 0), b = d.addAtom(L, 0), c = d.addAtom(2 * L, 0, 8);
    d.addBond(a.id, b.id); d.addBond(b.id, c.id);
    d.addCaption({ x: 0, y: 60, runs: [{ text: 'shown note', size: 10 }] });
    d.addCaption({ x: 0, y: 90, runs: [{ text: 'hidden note', size: 10 }], hidden: true });
    d.addShape({ kind: 'rect', x1: 0, y1: 120, x2: 30, y2: 150, name: 'hidden box', hidden: true } as never);
  });
  return d;
}

describe('a picture file keeps only what the picture shows', () => {
  it('a Batch Convert SVG has no hidden note or shape in the drawing inside it', async () => {
    const svg = await writeBatchItem({ name: 'Ethanol', doc: drawing() } as never, 'svg', 300, true) as string;
    const inside = drawingInSvg(svg)!;
    expect(inside).toContain('shown note');
    expect(inside).not.toContain('hidden note');
    expect(inside).not.toContain('hidden box');
  });
  it('a Batch Convert SVG keeps no hidden label a diagram frame remembers in its own data', async () => {
    const d = drawing();
    const hid = [...d.captions.values()].find((c) => c.hidden)!;
    d.bulk(() => {
      d.addShape({ kind: 'rect', x1: -10, y1: 40, x2: 100, y2: 110, energy: { levels: [] }, madeLabels: [{ text: 'hidden note', runs: [{ text: 'hidden note' }] }], frame: { atoms: [], captions: [hid.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
    });
    const svg = await writeBatchItem({ name: 'Ethanol', doc: d } as never, 'svg', 300, true) as string;
    expect(drawingInSvg(svg)).not.toContain('hidden note');
  });
});

describe('the drawing is taken before the Save As window opens', () => {
  it('Export Picture records its picture and writes its drawing before the window, and paints the bitmap after it', () => {
    const src = fnSource('async function exportPicture(');
    const at = src.indexOf('await saveCopy(');
    expect(at).toBeGreaterThan(-1);
    // (read before the window: the drawing's own object is swapped into by whichever tab comes to the front)
    expect(src.slice(0, at)).toMatch(/snapshot|takeForExport|clone/i);
    expect(src.slice(at)).not.toMatch(/\bdoc\b/);
    expect(src.slice(at)).not.toMatch(/\btab\.name\b/);
  });
  it('Export PDF writes its attached drawing before the window and does not read the live drawing after it', () => {
    const src = fnSource('async function exportPdf(');
    const at = src.indexOf('await saveCopy(');
    expect(at).toBeGreaterThan(-1);
    expect(src.slice(at)).not.toContain('attach()');
    expect(src.slice(at)).not.toMatch(/\bdoc\b/);
    expect(src.slice(at)).not.toMatch(/\btab\.name\b/);
  });
  it('Copy as SVG takes the drawing before it waits for the picture, and writes it after', () => {
    const src = fnSource('async function copySvgOfSelection(');
    const wait = src.indexOf('await drawingSvgToShare(');
    expect(wait).toBeGreaterThan(-1);
    // (the drawing itself is taken before the wait: another tab can come to the front meanwhile)
    expect(src.indexOf('embedDrawingOf(')).toBeLessThan(wait);
    // (written afterward, with the stereo labels the picture shows carried onto it: the picture and
    // the drawing inside it must never say different things, #2619)
    expect(src.indexOf('carryStereo(')).toBeGreaterThan(wait);
    expect(src.indexOf('writeCdxml(')).toBeGreaterThan(src.indexOf('carryStereo('));
  });
});

describe('Export PDF and a cropped picture', () => {
  it('leaves the drawing out of the PDF when it holds a cropped picture, as Export Picture and Batch Convert do', () => {
    // (the PDF's page is written by the app's own window code, which can't run here: its source is read)
    const src = fnSource('async function exportPdf(');
    expect(src).toMatch(/[Cc]ropped/);
  });
});

describe('pasting a picture with a drawing inside', () => {
  it('keeps the picture beside the drawing, so Insert as Picture can be offered', async () => {
    const inside = writeCdxml(drawing(), { name: 'Ethanol.cdxml', own: true });
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', inside);
    const bytes = new TextEncoder().encode(svg);
    const e = { clipboardData: { getData: () => '', types: ['Files'], files: [{ type: 'image/svg+xml', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }] } } as unknown as ClipboardEvent;
    const got = await readPasteEvent(e);
    expect(got.kind).toBe('drawing');
    expect((got as { picture?: { mime: string; bytes: Uint8Array } }).picture?.mime).toBe('image/svg+xml');
  });
});
