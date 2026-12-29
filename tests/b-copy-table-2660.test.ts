// @vitest-environment jsdom
//
// An empty table copied and pasted back in a browser (coordinators issue 2660), and what Paste from a menu in a sheet reads
// when the browser doesn't give the text it names (issue 2625).

import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../src/render/picture', async (orig) => ({ ...(await orig<typeof import('../src/render/picture')>()), pictureCanvas: () => ({ canvas: { width: 1, height: 1 }, dpi: 96 }), canvasPng: async () => new Blob([new Uint8Array(1)], { type: 'image/png' }) }));

// (jsdom measures no text)
vi.hoisted(() => { (globalThis as Record<string, unknown>).OffscreenCanvas = class { getContext() { return { measureText: (s: string) => ({ width: 50 * s.length }) }; } }; });

import { Doc } from '../src/model';
import { emptyTable } from '../src/table';
import { copyDrawing, readPasteEvent, readWebClipboard, type MenuClipboard } from '../src/io/clipboard';
import { tableHtml, tableTsv } from '../src/io/table-clip';

const table = (rows: number, cols: number): Doc => {
  const doc = new Doc();
  doc.bulk(() => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 60 * cols, y2: 20 * rows, table: emptyTable(rows, cols, 10) } as never); });
  return doc;
};
const event = (data: Record<string, string>) => ({ clipboardData: { getData: (k: string) => data[k] ?? '', types: Object.keys(data), files: [] } }) as unknown as ClipboardEvent;

it('pastes back as the table that was copied, by Ctrl+V and from the menu', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => {}, writeText: async () => {} } });
  vi.stubGlobal('ClipboardItem', class { constructor(public parts: unknown) {} });
  for (const [rows, cols] of [[2, 2], [3, 2]]) {
    const doc = table(rows, cols), t = [...doc.shapes.values()][0].table!;
    await copyDrawing(doc, null);
    const text = tableTsv(t), html = tableHtml(t);
    expect((await readPasteEvent(event({ 'text/plain': text, 'text/html': html }))).kind, `${rows} by ${cols}`).toBe('drawing');
    const items = [{ types: ['text/plain', 'text/html'], getType: async (k: string) => ({ text: async () => (k === 'text/html' ? html : text) }) }] as unknown as ClipboardItems;
    const menu: MenuClipboard = { text, html: async () => html, items };
    expect((await readWebClipboard(false, undefined, menu)).kind, `${rows} by ${cols}, menu`).toBe('drawing');
  }
});

it('of one empty column is not taken for an empty column copied from another program', async () => {
  await copyDrawing(table(3, 1), null);
  const text = tableTsv([...table(3, 1).shapes.values()][0].table!), html = '<table><tr><td></td></tr><tr><td></td></tr><tr><td></td></tr></table>';
  expect((await readPasteEvent(event({ 'text/plain': text, 'text/html': html }))).kind).not.toBe('drawing');
});

it('a sheet’s Paste from the menu looks for a drawing also when there is no text', () => {
  const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('async function readCells('), body = main.slice(at, main.indexOf('\n}\n', at));
  expect(body).toContain('!text || mayHoldOwnDrawing(text) ? await readWebClipboard(true, undefined, menu!)');
});
