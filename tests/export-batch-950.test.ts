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
