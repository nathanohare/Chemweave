// @vitest-environment jsdom
//
// Save Chart as Picture for a chart whose bitmap would be larger than a browser can draw. No chemistry values.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import type { Chart } from '../src/sheet/chart';

const got = vi.hoisted(() => ({ scale: 0, data: undefined as unknown }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async () => ({ format: 'png', dpi: '1200' }) }));
vi.mock('../src/io/save-copy', async (orig) => ({ ...(await orig<object>()), saveCopy: async (name: string, _type: unknown, write: (where: { ref: unknown; name: string }) => Promise<void>) => write({ ref: null, name }) }));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<object>()), writeFile: async (_ref: unknown, _name: string, data: unknown) => { got.data = data; } }));
vi.mock('../src/render/chart-draw', async (orig) => ({ ...(await orig<object>()), chartCanvas: (_c: unknown, _d: unknown, scale: number) => { got.scale = scale; return {}; } }));
/** A PNG's signature, header and end, as canvasPng gives a bitmap: PNG (Third Edition), 5.2 and 11.2.2. */
const PNG = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0, 73, 69, 78, 68, 0xae, 0x42, 0x60, 0x82];
vi.mock('../src/render/picture', async (orig) => ({ ...(await orig<object>()), canvasPng: async () => ({ arrayBuffer: async () => new Uint8Array(PNG).buffer }) }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('a very large chart is saved at the most dots per inch that can be drawn, which the picture and the message say', async () => {
  const { wb, mode } = rig(), sheet = wb.sheets[0], said: string[] = [];
  const chart = { id: 7, kind: 'column', x: {}, y: {}, series: [{ values: '=Sheet1!$A$1:$A$2' }], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart;
  wb.edit('chart', () => { [['1', '2'], ['3', '5']].forEach((row, r) => row.forEach((v, c) => sheet.setInput(r, c, v))); sheet.setCharts([chart]); });
  mode.view.pickChart(7);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const charts = (mode as any).charts;
  charts.host.flash = (m: string) => said.push(m);
  const save = async (w: number, h: number): Promise<{ dpi: number; written: number }> => {
    wb.edit('size', () => sheet.setCharts([{ ...sheet.charts[0], w, h }]));
    await charts.savePicture();
    const bytes = got.data as Uint8Array, at = bytes.findIndex((_, i) => String.fromCharCode(...bytes.slice(i, i + 4)) === 'pHYs');
    // (its pixels per meter: PNG 11.3.4.3)
    return { dpi: got.scale * 96, written: at < 0 ? 0 : Math.round(new DataView(bytes.buffer, bytes.byteOffset + at + 4).getUint32(0) * 0.0254) };
  };
  expect(await save(400, 300)).toEqual({ dpi: 1200, written: 1200 });
  expect(said.pop()).toBe('Saved Chart.png.');
  const big = await save(4000, 3000);
  expect(4000 * 3000 * (big.dpi / 96) ** 2).toBeLessThanOrEqual(64e6 * 1.001);
  expect(big.written).toBe(Math.round(big.dpi));
  expect(said.pop()).toMatch(/^Saved Chart\.png at \d+ dpi \(the most for a chart this big\)\.$/);
});
