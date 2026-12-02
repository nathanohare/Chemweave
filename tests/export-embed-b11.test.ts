// @vitest-environment jsdom
//
// Pictures exported from the Canvas keep the drawing inside (src/io/picture-drawing.ts):
// 1. only what the picture shows goes inside (nothing hidden by the Selection Pane or Layers panel,
//    only the selection for a picture of a selection);
// 2. the drawing and the picture are taken before the Save As window opens, so a tab brought to
//    the front while it is open can't change what is saved;
// 3. pasting a picture with a drawing inside offers Insert as Picture.
// (main.ts runs the app when imported, so its functions are checked from their source, and
// offerInsertAsPicture is run from its source with the rest of the app stubbed.)
// The molecule is ethanol (CCO) and the notes are made-up words, not lab data.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { writeCdxml } from '../src/io/cdxml-write';
import { drawingInSvg, svgWithDrawing } from '../src/io/picture-drawing';
import { writeBatchItem } from '../src/io/batch-convert';
import { readPasteEvent } from '../src/io/clipboard';
import { embedDrawingOf } from '../src/io/picture-embed';

const L = ACS_1996.bondLength;
const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The source of one top-level function of main.ts. */
const fnSource = (head: string) => { const at = main.indexOf(head); expect(at).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };

/** Ethanol with a visible note, a hidden note and a hidden rectangle. */
function drawing(): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.bulk(() => {
    const a = d.addAtom(0, 0), b = d.addAtom(L, 0), c = d.addAtom(2 * L, 0, 8);
    d.addBond(a.id, b.id); d.addBond(b.id, c.id);
    d.addCaption({ x: 0, y: 60, runs: [{ text: 'shown note', size: 10 }] });
    d.addCaption({ x: 0, y: 90, runs: [{ text: 'hidden note', size: 10 }], hidden: true });
    d.addShape({ kind: 'rect', x1: 0, y1: 120, x2: 30, y2: 150, name: 'hidden box', hidden: true } as never);
    d.addShape({ kind: 'rect', x1: 40, y1: 120, x2: 70, y2: 150, name: 'shown box' } as never);
  });
  return d;
}

describe('only what the picture shows goes inside it', () => {
  it('leaves hidden notes and shapes out of the drawing kept for a picture, and keeps the rest', () => {
    const d = drawing();
    const part = embedDrawingOf(d);
    expect(part.atoms.size).toBe(3);
    expect(part.captions.size).toBe(1);
    expect([...part.captions.values()][0].runs[0].text).toBe('shown note');
    expect([...part.shapes.values()].map((s) => s.name)).toEqual(['shown box']);
    // (the drawing itself is untouched)
    expect(d.captions.size).toBe(2);
    expect(d.shapes.size).toBe(2);
  });

  it('keeps only the selection for a picture of a selection', () => {
    const d = drawing();
    const shown = [...d.captions.values()].find((c) => !c.hidden)!;
    const part = embedDrawingOf(d, { atoms: new Set(), bonds: new Set(), captions: new Set([shown.id]), arrows: new Set(), shapes: new Set() });
    expect(part.atoms.size).toBe(0);
    expect(part.captions.size).toBe(1);
    expect(part.shapes.size).toBe(0);
  });

  it('a Batch Convert SVG keeps no hidden note in the drawing inside it', async () => {
    const svg = await writeBatchItem({ name: 'Ethanol', doc: drawing() } as never, 'svg', 300, true) as string;
    const inside = drawingInSvg(svg);
    expect(inside).not.toBeNull();
    expect(inside).not.toContain('hidden note');
    expect(inside).toContain('shown note');
    // (and the hidden note isn't in the picture either)
    expect(svg).not.toContain('hidden note');
  });

  it('Export Picture, Export PDF and Copy as SVG all take the drawing from picture-embed.ts', () => {
    for (const head of ['async function exportPicture(', 'async function exportPdf(', 'async function copySvgOfSelection(']) {
      const src = fnSource(head);
      expect(src, head).toContain('embedDrawingOf(');
      expect(src, head).not.toMatch(/writeCdxml\(\s*(doc|extractDrawing)/);
    }
  });
});

describe('the drawing and the picture are taken before the Save As window opens', () => {
  const dialogAt = (src: string) => src.indexOf('await saveFileDialog(');
  it('Export Picture writes the drawing and the bitmap first, and uses no live drawing after the window', () => {
    const src = fnSource('async function exportPicture(');
    const at = dialogAt(src);
    expect(at).toBeGreaterThan(-1);
    expect(src.indexOf('embedDrawingOf(')).toBeGreaterThan(-1);
    expect(src.indexOf('embedDrawingOf(')).toBeLessThan(at);
    expect(src.indexOf('png(k)')).toBeLessThan(at);
    expect(src.slice(at)).not.toMatch(/\bdoc\b/);
  });
  it('Export PDF writes the attached drawing first', () => {
    const src = fnSource('async function exportPdf(');
    const at = dialogAt(src);
    expect(at).toBeGreaterThan(-1);
    expect(src.indexOf('embedDrawingOf(')).toBeGreaterThan(-1);
    expect(src.indexOf('embedDrawingOf(')).toBeLessThan(at);
    // (the attachment is a value made before the window, not worked out again after it)
    expect(src.slice(at)).not.toContain('attach()');
    expect(src.slice(at)).not.toMatch(/\bdoc\b/);
  });
  it('Copy as SVG writes the drawing from the one it started with, not the tab in front after the wait', () => {
    const src = fnSource('async function copySvgOfSelection(');
    const at = src.indexOf('await drawingSvgToShare(');
    expect(at).toBeGreaterThan(-1);
    expect(src.slice(at)).not.toMatch(/\bdoc\b/);
  });
});

describe('pasting a picture with a drawing inside', () => {
  const inside = writeCdxml(drawing(), { name: 'Ethanol.cdxml', own: true });
  const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', inside);
  const bytes = new TextEncoder().encode(svg);
  const event = () => ({ clipboardData: { getData: () => '', types: ['Files'], files: [{ type: 'image/svg+xml', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }] } }) as unknown as ClipboardEvent;

  it('gives the drawing, with the picture kept for Insert as Picture', async () => {
    const got = await readPasteEvent(event());
    expect(got.kind).toBe('drawing');
    if (got.kind !== 'drawing') return;
    expect(got.doc.atoms.size).toBe(3);
    expect(got.picture?.mime).toBe('image/svg+xml');
    expect(new TextDecoder().decode(got.picture!.bytes)).toBe(svg);
  });

  /** offerInsertAsPicture run against a made-up history (each step an object; undo() takes the last off). */
  function setUp() {
    const steps: object[] = [{}];
    const doc = { get topStep() { return steps[steps.length - 1]; }, contentsKey: {}, canUndo: () => steps.length > 0 };
    const state = { placed: [] as unknown[][], toast: null as null | { label: string; run: () => void }, front: 'drawing' };
    const deps = {
      doc,
      flash: (_m: string, _ms?: number, action?: { label: string; run: () => void }) => { if (action) state.toast = action; },
      undo: () => { steps.pop(); },
      placePicture: (...a: unknown[]) => { state.placed.push(a); },
      deckNow: () => null,
      siActive: () => state.front === 'si',
      sheetActive: () => state.front === 'sheet',
      docActive: () => state.front === 'document',
    };
    const js = ts.transpileModule(fnSource('function offerInsertAsPicture('), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const offer = new Function(...Object.keys(deps), `${js}; return offerInsertAsPicture;`)(...Object.values(deps)) as (p: unknown, at: null, before: unknown) => void;
    const before = steps[0];
    steps.push({});
    offer({ mime: 'image/png', bytes: new Uint8Array([1]) }, null, before);
    return { steps, state };
  }

  it('offers Insert as Picture, which takes the paste back in one step and places the picture', () => {
    const { steps, state } = setUp();
    expect(state.toast?.label).toBe('Insert as Picture');
    state.toast!.run();
    expect(steps).toHaveLength(1);
    expect(state.placed).toHaveLength(1);
    expect(state.placed[0][1]).toBe('image/png');
  });
  it('does nothing when something else has been done since the paste', () => {
    const { steps, state } = setUp();
    steps.push({});
    state.toast!.run();
    expect(steps).toHaveLength(3);
    expect(state.placed).toHaveLength(0);
  });
  it('pasteFrom makes the offer after a picture\'s drawing is pasted', () => {
    const src = fnSource('async function pasteFrom(');
    expect(src).toMatch(/if \(got\.picture && doc\.topStep !== before\) offerInsertAsPicture\(got\.picture/);
  });
});
