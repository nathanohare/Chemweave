// @vitest-environment jsdom
//
// A table object copied here and pasted into a Sheet or Document is its cells (tab-separated
// text), not one drawing cell; and the Paste menu in a browser asks for the clipboard's other
// formats (which Firefox and Safari ask the person about) only when its text could have a
// drawing of ours beside it. A made-up table; SMILES from OpenSMILES (ethanol "CCO").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { emptyTable } from '../src/table';
import { copyDrawing, forgetCopy, mayHoldOwnDrawing, readPasteEvent, readWebClipboard } from '../src/io/clipboard';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

const pasteEvent = (data: Record<string, string>) => ({ clipboardData: { getData: (t: string) => data[t] ?? '', files: [], types: Object.keys(data) } }) as unknown as ClipboardEvent;

describe('a table copied here and pasted into cells', () => {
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

  async function copyTable(): Promise<string> {
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => {} } });
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    gp.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    const table = emptyTable(2, 2, 10);
    ['Entry', 'Yield', 'One', '95'].forEach((t, i) => { table.rows[i >> 1][i & 1].runs = [{ text: t }]; });
    d.edit('Table', () => { d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 100, y2: 40, table } as never); });
    await copyDrawing(d, null).catch(() => '');
    return 'Entry\tYield\nOne\t95';
  }

  it('the canvas takes it back as a drawing; a sheet or document takes its cells', async () => {
    const tsv = await copyTable();
    const e = pasteEvent({ 'text/plain': tsv });
    expect((await readPasteEvent(e)).kind).toBe('drawing');
    const cells = await readPasteEvent(e, true);
    expect(cells.kind).toBe('table');
    expect((cells as { rows: unknown[] }).rows).toHaveLength(2);
  });

  it('the same from the Paste menu in a browser', async () => {
    const tsv = await copyTable();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => tsv, read: async () => [] } });
    expect((await readWebClipboard()).kind).toBe('drawing');
    expect((await readWebClipboard(true)).kind).toBe('table');
  });
});

describe('the Paste menu asks the browser for the other formats only when a drawing may be there', () => {
  it('plain text, numbers and cells need no second read; structure text does', () => {
    for (const t of ['Entry\tYield\nOne\t95', 'Yield', '95', 'a note with spaces']) expect(mayHoldOwnDrawing(t), t).toBe(false);
    for (const t of ['CCO', 'c1ccccc1O']) expect(mayHoldOwnDrawing(t), t).toBe(true);
  });

  it('a sheet and a document paste use it and ask for cells', () => {
    for (const head of ['async function readCells(', 'async function readDocPaste(']) {
      const b = fn(head);
      const web = b.slice(b.indexOf('const text = e ?'));
      expect(web, head).toContain('readPasteEvent(e, true)');
      expect(web, head).toMatch(/mayHoldOwnDrawing\(text\) \? await readWebClipboard\(true, undefined, menu!?\)/);
    }
  });
});
