// @vitest-environment jsdom
//
// Outside review, batch G (clipboard): a browser paste of a drawing copied in another window
// reads the whole drawing before the SMILES beside it; a picture or SMILES from somewhere else is
// not taken for the drawing copied here; the ChemDraw objects kept with a drawing go with a copy,
// and Cut leaves what it can't copy; and the whole-drawing check takes ChemDraw's large ids and an
// energy diagram's empty columns.

import { describe, it, expect } from 'vitest';
import { Doc, type Shape } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { copyDrawing, extractDrawing, forgetCopy, insertDrawing, nativeDrawing, nativeDrawingText, notCopied, readPasteEvent, readWebClipboard, rememberCopiedPicture, setSmilesMaker, WEB_NATIVE_FORMAT } from '../src/io/clipboard';
import { soundContents } from '../src/io/clip-check';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { ENERGY_DEFAULTS, ENERGY_PRESETS } from '../src/design/energy';

const cdxml = (body: string) => readCdxml(`<?xml version="1.0" encoding="UTF-8" ?><CDXML><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable><page id="1">${body}</page></CDXML>`).doc;

/** Ethanol (C–C–O) with a caption, as a drawing of its own. */
function ethanol(): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    const c1 = doc.addAtom(100, 100), c2 = doc.addAtom(112.5, 92.8), o = doc.addAtom(125, 100, 8);
    doc.addBond(c1.id, c2.id);
    doc.addBond(c2.id, o.id);
    doc.addCaption({ x: 100, y: 130, runs: [{ text: 'ethanol' }], justify: 'left' });
  });
  return doc;
}

/** What each copy put on the browser's clipboard. */
const written: Record<string, unknown>[] = [];

/** Stand-ins for what jsdom lacks (a canvas that measures text, Path2D, ClipboardItem), undone by the function returned. */
function browserStandIns(supports = false): () => void {
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  const real = proto.getContext;
  const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
  proto.getContext = () => ctx;
  const gp = globalThis as unknown as { Path2D?: unknown; ClipboardItem?: unknown };
  const realPath = gp.Path2D, realItem = gp.ClipboardItem;
  gp.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  gp.ClipboardItem = class { static supports() { return supports; } constructor(public items: Record<string, unknown>) { written.push(items); } };
  const realClip = (navigator as unknown as { clipboard?: unknown }).clipboard;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => {} } });
  return () => {
    proto.getContext = real;
    gp.Path2D = realPath;
    gp.ClipboardItem = realItem;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    forgetCopy();
  };
}

const pngFile = { type: 'image/png', arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer } as unknown as File;
const pasteEvent = (text: string, files: File[] = []) => ({
  clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : ''), files, types: ['text/plain', ...(files.length ? ['Files'] : [])] },
}) as unknown as ClipboardEvent;
const item = (types: Record<string, string>) => ({ types: Object.keys(types), getType: async (t: string) => ({ text: async () => types[t] }) });

describe('#207: a browser paste of a drawing copied in another window', () => {
  it('Paste reads the whole drawing before the SMILES beside it, and the SMILES when the drawing can\'t be read', async () => {
    const undo = browserStandIns(true);
    try {
      const json = nativeDrawingText(ethanol());
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => 'CCO',
        read: async () => [item({ [WEB_NATIVE_FORMAT]: json, 'image/png': '' })],
      } });
      const got = await readWebClipboard();
      expect(got.kind).toBe('drawing');
      expect((got as { doc: Doc }).doc.captions.size).toBe(1);
      // damaged: the SMILES text instead
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => 'CCO',
        read: async () => [item({ [WEB_NATIVE_FORMAT]: json.slice(0, -3) })],
      } });
      expect(await readWebClipboard()).toEqual({ kind: 'text', text: 'CCO' });
    } finally {
      undo();
    }
  });

  it('Ctrl+V with a CXSMILES whose extras follow a tab, and a picture, reads the whole drawing too (outside reviews of #922)', async () => {
    const undo = browserStandIns(true);
    try {
      const json = nativeDrawingText(ethanol());
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [item({ [WEB_NATIVE_FORMAT]: json })] } });
      expect((await readPasteEvent(pasteEvent('CCO\t|$;;tag$|', [pngFile]))).kind).toBe('drawing');
    } finally {
      undo();
    }
  });

  it('Ctrl+V with a structure\'s text and a picture reads the whole drawing too', async () => {
    const undo = browserStandIns(true);
    try {
      const json = nativeDrawingText(ethanol());
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [item({ [WEB_NATIVE_FORMAT]: json })] } });
      const got = await readPasteEvent(pasteEvent('CCO', [pngFile]));
      expect(got.kind).toBe('drawing');
      expect((got as { doc: Doc }).doc.captions.size).toBe(1);
      // the text alone (typed SMILES copied from a text editor) stays text
      expect(await readPasteEvent(pasteEvent('CCO'))).toEqual({ kind: 'text', text: 'CCO' });
    } finally {
      undo();
    }
  });
});

describe('Paste in a browser that keeps no formats of the page\'s own (Safari, Firefox)', () => {
  it('pastes a structure\'s text copied elsewhere without asking for the rest of the clipboard', async () => {
    const undo = browserStandIns(false);
    try {
      let reads = 0;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => 'CCO',
        read: async () => { reads++; return [item({ 'text/plain': 'CCO' })]; },
      } });
      expect(await readWebClipboard()).toEqual({ kind: 'text', text: 'CCO' });
      expect(reads).toBe(0);
    } finally {
      undo();
    }
  });

  it('still reads the rest of the clipboard for text that may be the drawing copied here', async () => {
    const undo = browserStandIns(false);
    setSmilesMaker(async () => 'CCO');
    try {
      await copyDrawing(ethanol(), null).catch(() => '');
      await written.at(-1)?.['text/plain'];
      let reads = 0;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => 'CCO',
        read: async () => { reads++; return [item({ 'text/plain': 'CCO', 'image/png': '' })]; },
      } });
      expect((await readWebClipboard()).kind).toBe('drawing');
      expect(reads).toBe(1);
    } finally {
      setSmilesMaker(null);
      undo();
    }
  });

  it('a paste event that shows no types or files at all takes our own SMILES as the drawing, as before', async () => {
    const undo = browserStandIns();
    setSmilesMaker(async () => 'CCO');
    try {
      await copyDrawing(ethanol(), null).catch(() => '');
      await written.at(-1)?.['text/plain'];
      const bare = { clipboardData: { getData: (t: string) => (t === 'text/plain' ? 'CCO' : ''), files: [], types: [] } } as unknown as ClipboardEvent;
      expect((await readPasteEvent(bare)).kind).toBe('drawing');
    } finally {
      setSmilesMaker(null);
      undo();
    }
  });
});

describe('#208: a picture or SMILES from somewhere else is not the drawing copied here', () => {
  it('the same SMILES copied as text elsewhere, with no picture, pastes as that text', async () => {
    const undo = browserStandIns();
    setSmilesMaker(async () => 'CCO');
    try {
      await copyDrawing(ethanol(), null).catch(() => '');
      // (the SMILES is worked out while the clipboard waits)
      await written.at(-1)?.['text/plain'];
      expect(await readPasteEvent(pasteEvent('CCO'))).toEqual({ kind: 'text', text: 'CCO' });
      // our own copy (its picture beside the text) is still the drawing
      expect((await readPasteEvent(pasteEvent('CCO', [pngFile]))).kind).toBe('drawing');
    } finally {
      setSmilesMaker(null);
      undo();
    }
  });

  it('a picture of the same size as the one copied, but not the same picture, pastes as a picture', async () => {
    const undo = browserStandIns();
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
    const g = globalThis as unknown as { createImageBitmap?: unknown };
    const realBitmap = g.createImageBitmap;
    try {
      await copyDrawing(ethanol(), null).catch(() => '');
      // a canvas whose sample is the shade of what was drawn on it last (a stand-in for pixels)
      const realCtx = proto.getContext;
      let shade = 0;
      proto.getContext = () => ({ fillRect() {}, drawImage(src: { shade?: number }) { shade = src.shade ?? 3; }, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(shade * 10) }) });
      const copied = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
      rememberCopiedPicture(copied);
      let pastedShade = 3;
      g.createImageBitmap = async () => ({ shade: pastedShade, close() {} });
      // a PNG's signature and IHDR, 40 × 20 pixels (PNG specification, 11.2.2 IHDR)
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 20, 8, 6, 0, 0, 0]);
      const file = { type: 'image/png', arrayBuffer: async () => png.buffer } as unknown as File;
      pastedShade = 9;
      expect((await readPasteEvent(pasteEvent('', [file]))).kind).toBe('picture');
      pastedShade = 3;
      expect((await readPasteEvent(pasteEvent('', [file]))).kind).toBe('drawing');
      proto.getContext = realCtx;
    } finally {
      g.createImageBitmap = realBitmap;
      undo();
    }
  });
});

describe('#209: what a copy carries and what Cut leaves', () => {
  // ChemDraw's bracketed group naming two atoms (kept, not shown), and an embedded object with no picture this program can show
  const file = () => cdxml('<fragment id="2"><n id="10" p="0 0"/><n id="11" p="30 0"/><b id="20" B="10" E="11"/></fragment><bracketedgroup id="40" BracketedObjectIDs="10 11"/><embeddedobject id="60" BoundingBox="50 50 130 90"/>');

  it('a copy keeps the ChemDraw objects kept with the drawing, named at the copied things', () => {
    const doc = file();
    expect(doc.kept).toHaveLength(1);
    const part = extractDrawing(doc, null);
    expect(part.kept).toHaveLength(1);
    expect(writeCdxml(part, { name: 'Clipboard.cdxml' })).toContain('bracketedgroup');
    // in the whole-drawing format too
    expect(nativeDrawing(nativeDrawingText(part))!.kept).toEqual(part.kept);
    // pasted, it names the pasted atoms
    const into = new Doc();
    const sel = insertDrawing(into, part, { x: 200, y: 200 });
    expect(into.kept).toHaveLength(1);
    expect(Object.values(into.kept[0].refs).sort()).toEqual([...sel.atoms].map((id) => `a${id}`).sort());
    // a paste naming nothing pasted leaves the object out
    const other = extractDrawing(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as Selection);
    other.bulk(() => other.addCaption({ x: 0, y: 0, runs: [{ text: 'x' }], justify: 'left' }));
    const into2 = new Doc();
    insertDrawing(into2, other, { x: 0, y: 0 });
    expect(into2.kept).toHaveLength(0);
  });

  it('a paste\'s kept ChemDraw objects are taken back with it by one Undo, and put back by Redo', () => {
    const part = extractDrawing(file(), null);
    const into = new Doc();
    insertDrawing(into, part, { x: 200, y: 200 });
    expect(into.kept).toHaveLength(1);
    into.undo();
    expect(into.atoms.size).toBe(0);
    expect(into.kept).toHaveLength(0);
    into.redo();
    expect(into.kept).toHaveLength(1);
  });

  it('a copy of part of the drawing carries only the kept objects naming something copied', () => {
    const doc = cdxml('<fragment id="2"><n id="10" p="0 0"/><n id="11" p="30 0"/><b id="20" B="10" E="11"/></fragment>'
      + '<fragment id="3"><n id="12" p="0 60"/><n id="13" p="30 60"/><b id="21" B="12" E="13"/></fragment>'
      + '<bracketedgroup id="40" BracketedObjectIDs="10 11"/><bracketedgroup id="41" BracketedObjectIDs="12 13"/>');
    expect(doc.kept).toHaveLength(2);
    const first = [...doc.atoms.values()].filter((a) => a.y < 30).map((a) => a.id);
    const part = extractDrawing(doc, { atoms: new Set(first), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as Selection);
    expect(part.kept).toHaveLength(1);
    expect(Object.values(part.kept[0].refs).every((k) => first.includes(Number(k.replace(/^(frag:)?a/, ''))))).toBe(true);
    // the whole drawing carries both
    expect(extractDrawing(doc, null).kept).toHaveLength(2);
  });

  it('a stand-in for a ChemDraw picture is named as not copied, so Cut leaves it', () => {
    const doc = file();
    const placeholder = [...doc.shapes.values()].find((s: Shape) => s.picture)!;
    expect(placeholder).toBeDefined();
    const sel: Selection = { atoms: new Set([10, 11]), bonds: new Set([20]), captions: new Set(), arrows: new Set(), shapes: new Set([placeholder.id]) };
    expect(notCopied(doc, sel)).toEqual([placeholder.id]);
    expect(extractDrawing(doc, sel).shapes.size).toBe(0);
  });
});

describe('#210: the whole-drawing check', () => {
  it('takes a drawing whose ChemDraw ids are past a million (CDX objects have 32-bit ids)', () => {
    // (CDX format, CambridgeSoft/Revvity "CDX File Format" documentation: every object's ID is a 4-byte integer)
    const doc = cdxml('<fragment id="3000000"><n id="3000001" p="0 0"/><n id="3000002" p="30 0"/><b id="3000003" B="3000001" E="3000002"/></fragment>');
    expect(doc.atoms.has(3000001)).toBe(true);
    const back = nativeDrawing(nativeDrawingText(doc));
    expect(back).not.toBeNull();
    expect(back!.bonds.size).toBe(1);
    // a place that far off is still refused, and an id that isn't a whole number
    const c = JSON.parse(nativeDrawingText(doc)).contents;
    expect(soundContents({ ...c, atoms: c.atoms.map((a: { x: number }, i: number) => (i ? a : { ...a, x: 3e6 })) })).toBeNull();
    expect(soundContents({ ...c, atoms: c.atoms.map((a: { id: number }, i: number) => (i ? a : { ...a, id: 3000001.5 })) })).toBeNull();
  });

  it('takes ChemDraw ids past a million in every field naming an object: a reaction step\'s atom pairs, shifts and slides, a text\'s object', () => {
    const doc = cdxml('<fragment id="3000000"><n id="3000001" p="0 0"/><n id="3000002" p="30 0"/><n id="3000004" p="60 0"/><b id="3000003" B="3000001" E="3000002"/></fragment>');
    const c = JSON.parse(nativeDrawingText(doc)).contents;
    expect(soundContents(c)).not.toBeNull();
    const morph = { pairs: [[3000001, 3000002]], shifts: [[3000001, 3000002, 3000004]], slides: [[[3000001, 3000002], [3000002, 3000004]]] };
    const arrow = { id: 3000010, tail: { x: 0, y: 50 }, head: { x: 60, y: 50 }, morph };
    expect(soundContents({ ...c, arrows: [arrow] })).not.toBeNull();
    expect(soundContents({ ...c, atoms: c.atoms.map((a: object, i: number) => (i ? a : { ...a, turnMorph: morph })) })).not.toBeNull();
    const caption = { id: 3000011, x: 0, y: 80, justify: 'left', runs: [{ text: '\ufffc', obj: 3000012 }] };
    expect(soundContents({ ...c, captions: [caption] })).not.toBeNull();
    // (a place that far off is still refused there)
    expect(soundContents({ ...c, arrows: [{ ...arrow, tail: { x: 3e6, y: 0 } }] })).toBeNull();
  });

  it('takes an energy diagram with an empty column (a species whose energy is null), and refuses one with no species', () => {
    const preset = ENERGY_PRESETS.find((p) => p.data.paths?.some((path) => path.points.some((q) => q.g === null)))!;
    expect(preset).toBeDefined();
    const shape = { id: 1, kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 120, energy: { ...ENERGY_DEFAULTS, ...preset.data } };
    expect(soundContents({ shapes: [shape] })).not.toBeNull();
    expect(soundContents({ shapes: [{ ...shape, energy: { ...shape.energy, paths: [{ name: '', color: '#000000' }] } }] })).toBeNull();
  });
});
