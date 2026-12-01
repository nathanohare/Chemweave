// @vitest-environment jsdom
//
// A one-cell table copied here whose word could be SMILES ("CCO", ethanol: OpenSMILES), and SVG
// markup text, pasted into a sheet or document from the Paste menu of a browser.
import { afterEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { svgWithDrawing } from '../src/io/picture-drawing';
import { emptyTable } from '../src/table';
import { copyDrawing, forgetCopy, mayHoldOwnDrawing, readPasteEvent, readWebClipboard } from '../src/io/clipboard';

const pasteEvent = (data: Record<string, string>) => ({ clipboardData: { getData: (t: string) => data[t] ?? '', files: [], types: Object.keys(data) } }) as unknown as ClipboardEvent;

describe('a one-cell table copied here', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown };
  const realItem = g.ClipboardItem;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  const realCtx = proto.getContext;
  const gp = globalThis as unknown as { Path2D?: unknown };
  const realPath = gp.Path2D;
  afterEach(() => {
    forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem;
    proto.getContext = realCtx;
    gp.Path2D = realPath;
  });

  async function copyOneCell(word: string): Promise<void> {
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => {} } });
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    gp.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    const table = emptyTable(1, 1, 10);
    table.rows[0][0].runs = [{ text: word }];
    d.edit('Table', () => { d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 60, y2: 20, table } as never); });
    await copyDrawing(d, null);
  }

  it('is its text, not a drawing, in a sheet or document (and the canvas still takes the table back)', async () => {
    await copyOneCell('CCO');
    const e = pasteEvent({ 'text/plain': 'CCO' });
    expect((await readPasteEvent(e)).kind).toBe('drawing');
    const cells = await readPasteEvent(e, true);
    expect(cells.kind).not.toBe('drawing');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'CCO', read: async () => [] } });
    expect((await readWebClipboard()).kind).toBe('drawing');
    expect((await readWebClipboard(true)).kind).not.toBe('drawing');
    // (the word is pasted as the text it is; a sheet's own setting for drawing pasted SMILES then applies, as to any text)
    expect(cells).toEqual({ kind: 'text', text: 'CCO' });
  });
});

describe('SVG markup text from the Paste menu', () => {
  afterEach(() => { forgetCopy(); });

  it('a sheet or document paste finds the drawing inside it', async () => {
    const d = new Doc();
    d.bulk(() => {
      const c1 = d.addAtom(100, 100), c2 = d.addAtom(112.5, 92.8), o = d.addAtom(125, 100, 8);
      d.addBond(c1.id, c2.id);
      d.addBond(c2.id, o.id);
    });
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>', writeCdxml(d, { name: 'Picture.cdxml', own: true }));
    // main.ts asks for the clipboard's other formats (readWebClipboard) only when this says so
    expect(mayHoldOwnDrawing(svg)).toBe(true);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => svg, read: async () => [] } });
    const got = await readWebClipboard(true);
    expect(got.kind).toBe('drawing');
    expect((got as { doc: Doc }).doc.atoms.size).toBe(3);
  });

  it('is looked at for a drawing inside it (a sheet and a document ask the browser)', () => {
    expect(mayHoldOwnDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>')).toBe(true);
    expect(mayHoldOwnDrawing('<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"></svg>')).toBe(true);
    expect(mayHoldOwnDrawing('<b>bold</b> and svg')).toBe(false);
  });
});
