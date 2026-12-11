// @vitest-environment jsdom
//
// Export batch (950): a picture cropped away never leaves the app in a table-cell picture of an SI
// project; a chart edited another way than in its dialog is written with a picture drawn from its
// data now, not the old one kept with it; a stacked chart on a log axis shows a first piece that is
// a power of ten. The numbers are made-up data for the drawing, not chemistry.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { readFileSync } from 'node:fs';
import { SiPictures, type SiPictureHost } from '../src/ui/si-picture';
import { Doc } from '../src/model';
import { newChartBox } from '../src/sheet/chart-box';
import { writeCdxml } from '../src/io/cdxml-write';
import { writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { writeDocx } from '../src/io/docx';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { defaultMaster } from '../src/deck/deck';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { drawChart } from '../src/render/chart-draw';
import { chartPictureNow, pngDataUrlPixels } from '../src/render/chart-box-paint';
import { VectorContext, type Item } from '../src/render/vector';

afterEach(() => vi.restoreAllMocks());

describe('a table-cell picture in an SI project', () => {
  it('waits for the host, which cuts a cropped picture down before it is kept', async () => {
    const kept: { name: string; bytes: Uint8Array; extra?: unknown }[] = [];
    const host = {
      project: { addSectionPicture: async (_s: unknown, name: string, bytes: Uint8Array, extra: unknown) => { kept.push({ name, bytes, extra }); return `images/${name}`; } },
      section: {},
      flash: () => {},
      drawingFiles: async () => ({ svg: '<svg>trimmed</svg>', cdxml: '<CDXML>whole</CDXML>' }),
    } as unknown as SiPictureHost;
    const rel = await new SiPictures(host).fromDrawing(new Doc());
    expect(rel).not.toBeNull();
    expect(new TextDecoder().decode(kept[0].bytes)).toBe('<svg>trimmed</svg>');
  });

  it('is made from the picture cut to what is shown, the CDXML beside it keeping the whole drawing', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('drawingFiles: (d, style) => {');
    const body = src.slice(at, src.indexOf('contentsOfCdxml:', at));
    expect(body).toContain('drawingSvgToShare(');
    expect(body).toContain('holdsCroppedPicture(');
    expect(body).toContain('writeCdxml(drawing');
  });
});

// ---- a chart whose kept picture is old
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1];
const STALE = new Uint8Array([...HEAD, 0x53, 0x54, 0x41, 0x4c, 0x45, 0x21]);
const FRESH = new Uint8Array([...HEAD, 0x46, 0x52, 0x45, 0x53, 0x48, 0x21]);
const staleUrl = `data:image/png;base64,${b64(STALE)}`;
const hasBytes = (hay: Uint8Array, needle: Uint8Array) => {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return true; }
  return false;
};
/** A canvas that draws nothing and whose picture is FRESH. */
function freshCanvas() {
  const ctx: Record<string | symbol, unknown> = new Proxy({}, { get: (t: Record<string | symbol, unknown>, k) => (k in t ? t[k] : (t[k] = () => ({ width: 0 }))), set: (t, k, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => `data:image/png;base64,${b64(FRESH)}`);
}
function chartDoc(kind: 'column' | 'histogram' = 'column'): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  return {
    ...d,
    runs: [{ ...n, obj: 1, text: '￼' }],
    paras: [paraFromStyle(d.styles.Normal, {})],
    objects: { 1: { kind: 'picture', src: staleUrl, w: 300, h: 200, px: { w: 300, h: 200 }, chart: newChartBox(kind, 300, 200) } },
  };
}
const allBytes = (files: Record<string, Uint8Array>) => Object.entries(files).filter(([n]) => /\.(png|jpg|bin)$|media|Pictures/i.test(n)).map(([, b]) => b);

describe('a chart changed outside its dialog is written with a picture drawn now', () => {
  it('in RTF', async () => {
    freshCanvas();
    const rtf = new TextDecoder().decode(await writeRtf(chartDoc(), { svgToPng: async () => FRESH }));
    const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    expect(rtf).toContain(hex(FRESH));
    expect(rtf).not.toContain(hex(STALE));
  });

  it('in OpenDocument text', async () => {
    freshCanvas();
    const files = unzipSync(await writeOdt(chartDoc()));
    const pics = allBytes(files);
    expect(pics.some((b) => hasBytes(b, FRESH))).toBe(true);
    expect(pics.some((b) => hasBytes(b, STALE))).toBe(false);
  });

  it('in the picture beside a Word 2016 chart', async () => {
    freshCanvas();
    const files = unzipSync(await writeDocx(chartDoc('histogram'), { async picture() { return null; }, async svgToPng() { return FRESH; } }));
    const pics = allBytes(files);
    expect(pics.some((b) => hasBytes(b, FRESH))).toBe(true);
    expect(pics.some((b) => hasBytes(b, STALE))).toBe(false);
  });

  it('in the picture beside a PowerPoint 2016 chart', async () => {
    freshCanvas();
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    doc.edit('make', () => { doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 460, y2: 316, src: staleUrl, px: { w: 360, h: 216 }, chart: newChartBox('histogram', 360, 216) }); });
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return FRESH; } };
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts));
    const pics = allBytes(files);
    expect(pics.some((b) => hasBytes(b, FRESH))).toBe(true);
    expect(pics.some((b) => hasBytes(b, STALE))).toBe(false);
  });

  it('in a ChemDraw file', () => {
    freshCanvas();
    const doc = new Doc();
    doc.edit('make', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 200, src: staleUrl, px: { w: 300, h: 200 }, chart: newChartBox('column', 300, 200) }); });
    const text = writeCdxml(doc, { name: 'chart.cdxml' });
    const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
    expect(text).toContain(hex(FRESH));
    expect(text).not.toContain(hex(STALE));
  });
});

describe('stacked charts on a log axis', () => {
  const paths = (items: Item[]) => items.filter((i): i is Extract<Item, { kind: 'path' }> => i.kind === 'path');
  for (const [first, second] of [[10, 90], [100, 900]]) {
    it(`gives a first piece of ${first} a height`, () => {
      const wb = new Workbook();
      const rows = [['', 'A', 'B'], ['x', first, second]];
      wb.edit('fill', () => rows.forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 2 }, 'column');
      c.stacked = true;
      c.legend = 'none';
      c.y = { ...(c.y ?? {}), log: true };
      const data = chartData(wb, wb.sheet, c);
      const v = new VectorContext();
      drawChart(v, c, data, 360, 240);
      const bar = paths(v.items).find((p) => p.fill === data[0].color)!;
      const ys = bar.segs.flatMap((s) => (s.k === 'M' || s.k === 'L' ? [s.y] : []));
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1);
    });
  }
});

describe('clustered charts on a log axis', () => {
  const paths = (items: Item[]) => items.filter((i): i is Extract<Item, { kind: 'path' }> => i.kind === 'path');
  const barHeight = (first: number, min?: number) => {
    const wb = new Workbook();
    const rows = [['', 'A', 'B'], ['x', first, first * 9]];
    wb.edit('fill', () => rows.forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 2 }, 'column');
    c.legend = 'none';
    c.y = { ...(c.y ?? {}), log: true, ...(min ? { min } : {}) };
    const data = chartData(wb, wb.sheet, c);
    const v = new VectorContext();
    drawChart(v, c, data, 360, 240);
    const bar = paths(v.items).find((p) => p.fill === data[0].color);
    if (!bar) return 0;
    const ys = bar.segs.flatMap((s) => (s.k === 'M' || s.k === 'L' ? [s.y] : []));
    return Math.max(...ys) - Math.min(...ys);
  };
  it('gives a smallest bar of 10 a height', () => { expect(barHeight(10)).toBeGreaterThan(1); });
  it('gives a smallest bar of 1000 a height', () => { expect(barHeight(1000)).toBeGreaterThan(1); });
  it('leaves an axis minimum set by hand as it is set', () => { expect(barHeight(10, 10)).toBeLessThan(1); });
});

describe('the picture of a chart written to a file', () => {
  it('falls back to the stored picture when the chart cannot be drawn', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => ({ width: 0 }) }) as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => { throw new Error('tainted'); });
    expect(chartPictureNow(newChartBox('column', 300, 200), 300, 200, staleUrl)).toBe(staleUrl);
  });

  it('keeps no stored picture it fell back to: the next ask draws the chart, and another picture gets its own stored one', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const box = newChartBox('column', 300, 200);
    const other = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
    // (drawing fails for a moment)
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => ({ width: 0 }) }) as unknown as CanvasRenderingContext2D);
    const url = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => { throw new Error('tainted'); });
    expect(chartPictureNow(box, 300, 200, staleUrl)).toBe(staleUrl);
    // a second picture sharing the chart, with its own stored picture
    expect(chartPictureNow(box, 300, 200, other)).toBe(other);
    ctx.mockRestore();
    url.mockRestore();
    // drawing works again: the chart is drawn, not the stored picture kept from before
    freshCanvas();
    expect(chartPictureNow(box, 300, 200, staleUrl)).toBe(`data:image/png;base64,${b64(FRESH)}`);
  });

  it('reads the size of a PNG data URL', () => {
    expect(pngDataUrlPixels(staleUrl)).toEqual({ w: 2, h: 1 });
  });

  it('is sized in RTF as the new picture is, not as the old one was', async () => {
    freshCanvas();
    const rtf = new TextDecoder().decode(await writeRtf(chartDoc(), { svgToPng: async () => FRESH }));
    expect(rtf).toMatch(/\\picw2\\pich1/);
  });

  it('is drawn at the size it is placed at when scaled (RTF and OpenDocument)', () => {
    const src = readFileSync('src/io/rtf.ts', 'utf8') + readFileSync('src/io/odt.ts', 'utf8');
    expect(src).not.toMatch(/chartPictureNow\(o\.chart, o\.w, o\.h/);
  });

  it('is not drawn for a PowerPoint chart that is not the 2016 kind', async () => {
    freshCanvas();
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL');
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    doc.edit('make', () => { doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 460, y2: 316, src: staleUrl, px: { w: 360, h: 216 }, chart: newChartBox('column', 360, 216) }); });
    await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return FRESH; } });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('pictures that stay in step with their chart', () => {
  it('a rotated chart on a Document page, a rounded one in a vector picture and a lone copied chart use the picture drawn now', () => {
    expect(readFileSync('src/document/doc-paint.ts', 'utf8')).toMatch(/chartPictureNow\(obj\.chart/);
    expect(readFileSync('src/render/renderer.ts', 'utf8')).toMatch(/chartPictureNow\(s\.chart/);
    expect(readFileSync('src/ui/doc-mode.ts', 'utf8')).toMatch(/chartPictureNow\(lone\.chart/);
  });
});

describe('a drawing given away with a picture cut to a shape', () => {
  it('waits for the effects pictures before it is drawn', () => {
    const src = readFileSync('src/io/clipboard.ts', 'utf8');
    const at = src.indexOf('export async function drawingSvgToShare');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(body.indexOf('fxPicturesReady(')).toBeGreaterThan(-1);
    expect(body.indexOf('fxPicturesReady(')).toBeLessThan(body.indexOf('recordPicture('));
  });

  it('says so when a cropped picture could not be read, and a scheme card shows the quick drawing', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const at = main.indexOf('drawingFiles: (d, style) => {');
    expect(main.slice(at, main.indexOf('contentsOfCdxml:', at))).toContain('got?.missed');
    expect(readFileSync('src/ui/si-mode.ts', 'utf8')).toContain('this.host.drawingSvgNow(c)');
  });
});
