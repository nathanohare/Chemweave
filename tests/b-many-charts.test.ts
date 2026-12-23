// @vitest-environment jsdom
//
// Charts with a great deal of data, one shown in many places or many in one file, and large pictures shown
// again and again in an RTF file. The files are made here, and the numbers in them are made up.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { apart, boxData, newChartBox, noteShared, sameBoxData, type ChartBox } from '../src/sheet/chart-box';
import { chartItems } from '../src/render/chart-draw';
import { chartPictureNow, paintChartBox } from '../src/render/chart-box-paint';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeRtf, type RtfDeps } from '../src/io/rtf';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, type DocText } from '../src/document/document';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const docx: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const LEFT_OUT = /more data than can be kept/;
const rows = (n: number, y: (i: number) => string): string[][] => [['Time', 'Signal'], ...Array.from({ length: n }, (_, i) => [`t${i + 1}`, y(i)])];

/** A deck with the charts on one blank slide. */
function deckOf(charts: ChartBox[]): Promise<Uint8Array> {
  const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
  doc.edit('chart', () => charts.forEach((chart, i) => doc.addShape({ kind: 'picture', x1: 40 + 20 * i, y1: 80, x2: 400 + 20 * i, y2: 296, src: 'data:image/png;base64,AA==', chart })));
  return writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
}
const chartsIn = (r: ReturnType<typeof readPptx>): ChartBox[] => r.slides[0].contents.shapes.flatMap((s: Shape) => (s.chart ? [s.chart] : []));
/** The file with its chart parts changed. */
function withCharts(bytes: Uint8Array, change: (x: string) => string): Uint8Array {
  const f = unzipSync(bytes);
  for (const k of Object.keys(f)) if (/\/charts\/chart\d+\.xml$/.test(k)) f[k] = strToU8(change(strFromU8(f[k])));
  return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)])));
}

/** The line of the first series of a drawn chart. */
function lineOf(b: ChartBox): { x: number; y: number }[] {
  const color = boxData(b)[0].color;
  return chartItems(b.chart, boxData(b)).flatMap((it) => (it.kind === 'path' && it.stroke?.color === color ? [it.segs.flatMap((s) => (s.k === 'Z' ? [] : [{ x: s.x, y: s.y }]))] : [])).sort((a, c) => c.length - a.length)[0];
}

describe('a line of a great many points', () => {
  const wave = (n: number) => newChartBox('line', 360, 216, rows(n, (i) => (i === 31234 ? '99' : i === 12345 ? '-40' : (Math.sin(i / 500) * 10 + (i % 7)).toFixed(2))));

  it('is drawn with no more points than show, and keeps its highest and lowest', () => {
    const pts = lineOf(wave(40000)), ys = pts.map((p) => p.y);
    expect(pts.length).toBeLessThan(25000);
    // (99 and -40, one point each, are where the axis puts them, 139 apart)
    const few = lineOf(newChartBox('line', 360, 216, rows(3, (i) => ['99', '-40', '0'][i]))).map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(Math.min(...few), 3);
    expect(Math.max(...ys)).toBeCloseTo(Math.max(...few), 3);
  });

  it('is drawn point by point when it is short', () => {
    expect(lineOf(wave(3000)).length).toBe(3000);
  });

  it('keeps its gaps', () => {
    const b = newChartBox('line', 360, 216, rows(40000, (i) => (i > 10000 && i < 30000 ? '' : '5'))), xs = lineOf(b).map((p) => p.x).sort((a, c) => a - c);
    const widest = xs.slice(1).reduce((m, x, i) => Math.max(m, x - xs[i]), 0);
    expect(widest / (xs[xs.length - 1] - xs[0])).toBeCloseTo(0.5, 1);
  });
});

describe('a large chart painted again and again', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  /** A canvas that only counts: how many lines were stroked on all of them, and the pictures put on this one with the place they went to. */
  function counting() {
    let strokes = 0;
    class Ctx {
      images: number[][] = [];
      m = [1, 0, 0, 1, 0, 0];
      saved: number[][] = [];
      font = ''; fillStyle = ''; strokeStyle = ''; lineWidth = 1; lineCap = ''; lineJoin = ''; textAlign = ''; globalAlpha = 1;
      save() { this.saved.push([...this.m]); }
      restore() { this.m = this.saved.pop() ?? this.m; }
      getTransform() { const [a, b, c, d, e, f] = this.m; return { a, b, c, d, e, f }; }
      setTransform(...m: number[]) { this.m = m; }
      translate(x: number, y: number) { const [a, b, c, d, e, f] = this.m; this.m = [a, b, c, d, a * x + c * y + e, b * x + d * y + f]; }
      scale(x: number, y: number) { const [a, b, c, d, e, f] = this.m; this.m = [a * x, b * x, c * y, d * y, e, f]; }
      rotate() {} setLineDash() {} beginPath() {} closePath() {} moveTo() {} lineTo() {} arc() {} rect() {} fill() {} fillRect() {} strokeRect() {} fillText() {} strokeText() {} clip() {}
      stroke() { strokes++; }
      measureText(t: string) { return { width: t.length * 6 }; }
      drawImage() { this.images.push(this.m); }
    }
    vi.stubGlobal('CanvasRenderingContext2D', Ctx);
    let made = 0;
    const make = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => new Ctx(), toDataURL: () => `data:image/png;base64,${++made}` } : make(tag))) as typeof document.createElement);
    const page = (scale = 1) => { const c = new Ctx(); c.m = [scale, 0, 0, scale, 0, 0]; return c; };
    return { page, strokes: () => strokes, made: () => made };
  }
  const paint = (c: unknown, b: ChartBox, x: number, w = 360) => paintChartBox(c as CanvasRenderingContext2D, b, x, 20.3, w, 216);
  const large = () => newChartBox('line', 360, 216, rows(6000, (i) => String(i % 50)));

  it('is drawn once for each size it is shown at', () => {
    const t = counting(), c = t.page(), b = large();
    paint(c, b, 10);
    const once = t.strokes();
    expect(once).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) paint(c, b, 10.4 + i);
    expect(t.strokes()).toBe(once);
    expect(c.images).toHaveLength(21);
    // (on whole pixels, where its text stays sharp)
    expect(c.images.every((m) => Number.isInteger(m[4]) && Number.isInteger(m[5]))).toBe(true);
    paint(c, b, 10, 300);
    expect(t.strokes()).toBeGreaterThan(once);
    // (and again when zoomed in, at the pixels it has there)
    const two = t.strokes();
    paint(t.page(2), b, 10);
    expect(t.strokes()).toBeGreaterThan(two);
  });

  it('is drawn afresh once it is changed, and a small one always', () => {
    const t = counting(), c = t.page(), b = large();
    paint(c, b, 10);
    const once = t.strokes();
    paint(c, { ...b, chart: { ...b.chart, title: 'Signal' } }, 10);
    expect(t.strokes()).toBeGreaterThan(once);
    const small = newChartBox('line'), d = t.page();
    paint(d, small, 10);
    expect(d.images).toHaveLength(0);
  });

  it('has a stand-in picture in its own colors, when it has more sizes than get a picture each', () => {
    const t = counting(), b = newChartBox('histogram'), shared = { places: 50, pictures: [] as string[] };
    const look = (color: string): ChartBox => { const x = { ...b, chart: { ...b.chart, series: b.chart.series.map((s) => ({ ...s, color })) } }; noteShared(x, shared); return x; };
    const red = look('#ff0000'), blue = look('#0000ff');
    const reds = new Set(Array.from({ length: 25 }, (_, i) => chartPictureNow(red, 300 + i, 200, 'stored', true)));
    expect(reds.size).toBe(20);
    const one = chartPictureNow(blue, 300, 200, 'stored', true);
    expect(reds.has(one)).toBe(false);
    expect(chartPictureNow(blue, 310, 200, 'stored', true)).toBe(one);
    expect(t.made()).toBe(21);
  });
});

describe('the charts of a file together', () => {
  it('have a limit on the numbers kept, and the file says so', async () => {
    // (each chart says it has 800,000 values, in eight labels and numbers of 100,000, and gives a few)
    const line = newChartBox('line', 360, 216, [['', ...'ABCD'], ['x', ...'1234'], ['y', ...'2345']]);
    const full = (x: string) => x.replace(/<c:externalData.*?<\/c:externalData>/s, '').replace(/(<c:(?:cat|val)>.*?<c:ptCount val=")\d+/gs, '$1100000');
    const few = withCharts(await deckOf(Array.from({ length: 9 }, () => apart(line))), full), many = withCharts(await deckOf(Array.from({ length: 12 }, () => apart(line))), full);
    const a = readPptx(few), b = readPptx(many);
    expect(a.warnings.some((w) => LEFT_OUT.test(w))).toBe(false);
    expect(chartsIn(a).map((c) => boxData(c)[0].ys[0])).toEqual(Array(9).fill(1));
    expect(b.warnings.some((w) => LEFT_OUT.test(w))).toBe(true);
    // (the charts are all there, the first ones whole)
    expect(chartsIn(b)).toHaveLength(12);
    expect(boxData(chartsIn(b)[0])[3].ys[1]).toBe(5);
  }, 60000);

  it('say again that numbers were left out when the file was saved here', async () => {
    const cut = (x: string) => x.replace(/<c:ptCount val="\d+"\/>/, '<c:ptCount val="100002"/>');
    const first = readPptx(withCharts(await deckOf([newChartBox('column')]), cut));
    expect(first.warnings.some((w) => LEFT_OUT.test(w))).toBe(true);
    const saved = await deckOf(chartsIn(first)), second = readPptx(saved);
    expect(second.warnings.some((w) => LEFT_OUT.test(w))).toBe(true);
    expect(readPptx(await deckOf(chartsIn(second))).warnings.some((w) => LEFT_OUT.test(w))).toBe(true);
    // (a file with all its numbers says nothing)
    expect(readPptx(await deckOf([newChartBox('column')])).warnings.some((w) => LEFT_OUT.test(w))).toBe(false);
  });

  it('say so again in a Word file', async () => {
    const d = newDocument();
    const t: DocText = { ...d, runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 360, h: 216, chart: newChartBox('column') } } };
    const cut = withCharts(await writeDocx(t, docx), (x) => x.replace(/<c:ptCount val="\d+"\/>/, '<c:ptCount val="100002"/>'));
    const first = await readDocx(cut), second = await readDocx(await writeDocx(first.doc, docx));
    for (const r of [first, second]) expect(r.warnings.some((w) => LEFT_OUT.test(w))).toBe(true);
  });
});

describe('our copy of a chart beside the file\'s', () => {
  const typed = (cells: string[][]): ChartBox => ({ ...newChartBox('column', 360, 216, [['Run', 'Yield'], ['1a', '78'], ['1b', '3.50']]), cells });

  it('is the same chart whatever its cells that are not charted say, and however a number is typed', () => {
    const ours = typed([['Run', 'Yield', 'Note'], ['1a', '78', 'repeat'], ['1b', '3.50']]);
    expect(sameBoxData(ours, typed([['', 'Yield'], ['1a', '78'], ['1b', '3.5']]))).toBe(true);
  });

  it.each([['a number', [['', 'Yield'], ['1a', '79'], ['1b', '3.5']]], ['a label', [['', 'Yield'], ['1c', '78'], ['1b', '3.5']]], ['an emptied cell', [['', 'Yield'], ['1a', ''], ['1b', '3.5']]]])('is another chart where the file has changed %s', (_n, cells) => {
    expect(sameBoxData(typed([['Run', 'Yield'], ['1a', '78'], ['1b', '3.50']]), typed(cells))).toBe(false);
  });

  it('is compared by its worked out numbers where it has formulas', () => {
    const ours = typed([['Run', 'Yield'], ['1a', '=39*2'], ['1b', '3.5']]);
    expect(sameBoxData(ours, typed([['', 'Yield'], ['1a', '78'], ['1b', '3.5']]))).toBe(true);
    expect(sameBoxData(ours, typed([['', 'Yield'], ['1a', '77'], ['1b', '3.5']]))).toBe(false);
  });
});

describe('a large picture shown in many places of an RTF file', () => {
  const pictures = (n: number, src: (i: number) => string): DocText => {
    const d = newDocument();
    return { ...d, runs: Array.from({ length: n }, (_, i) => objectRun(i + 1, {})), paras: [{}], objects: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { kind: 'picture', src: src(i), w: 72, h: 36 }])) } as DocText;
  };
  const big = (seed: number): string => { const b = new Uint8Array(3000).map((_, i) => (i < PNG.length ? PNG[i] : (i * seed) & 0xff)); return `data:image/png;base64,${btoa(String.fromCharCode(...b))}`; };
  const written = async (t: DocText, more: Partial<RtfDeps>) => {
    const notes = new Set<string>(), rtf = strFromU8(await writeRtf(t, { warn: (n) => notes.add(n), ...more }), true);
    return { sizes: [...rtf.matchAll(/\\pict\\pngblip\\picw(\d+)\\pich(\d+)\\picwgoal(\d+)[^\n]*\n([0-9a-f\n]*)\}/g)].map((m) => [Number(m[1]), Number(m[3]), m[4].replace(/\n/g, '').length / 2]), notes: [...notes] };
  };
  const svgToPng = async () => PNG;

  it('goes in whole for the first ones, then smaller, at the same size on the page', async () => {
    const got = await written(pictures(6, () => big(7)), { svgToPng, room: { again: 13000, all: 1e6 } });
    expect(got.sizes.map((s) => s[2])).toEqual([3000, 3000, 3000, PNG.length, PNG.length, PNG.length]);
    // (72 points wide everywhere, and 150 pixels to the inch in the smaller ones)
    expect(new Set(got.sizes.map((s) => s[1]))).toEqual(new Set([1440]));
    expect(got.sizes[5][0]).toBe(150);
    expect(got.notes).toEqual([expect.stringMatching(/lower resolution/)]);
  });

  it('is left out, and said so, only once the file could not be saved with it', async () => {
    const got = await written(pictures(6, (i) => big(i + 3)), { room: { again: 13000, all: 20000 } });
    expect(got.sizes.map((s) => s[2])).toEqual([3000, 3000, 3000]);
    expect(got.notes).toEqual([expect.stringMatching(/too large/)]);
  });

  it('is whole everywhere in an ordinary file', async () => {
    const got = await written(pictures(6, () => big(7)), { svgToPng });
    expect(got.sizes.map((s) => s[2])).toEqual(Array(6).fill(3000));
    expect(got.notes).toEqual([]);
  });
});
