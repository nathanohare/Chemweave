// @vitest-environment jsdom
//
// Charts with a great deal of data, one shown in many places or many in one file, and large pictures shown
// again and again in an RTF file. The files are made here, and the numbers in them are made up.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { boxData, boxFromCaches, newChartBox, noteShared, sameBoxData, type ChartBox } from '../src/sheet/chart-box';
import { chartItems } from '../src/render/chart-draw';
import { chartPictureNow, paintChartBox } from '../src/render/chart-box-paint';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { chartXml } from '../src/io/xlsx-chart';
import { FILE_EMPTY, FILE_TOTAL, cachesOf } from '../src/io/office-chart';
import { bytesHash } from '../src/io/ooxml';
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

describe('an area of a great many points', () => {
  it('fills as much of each column of pixels, at each height, as all its points do', () => {
    // (one point in twenty is high: about 100 points to a pixel, so 5% of the upper half is filled)
    const b = newChartBox('area', 360, 216, rows(50000, (i) => (i % 20 === 7 ? '100' : '10')));
    const color = 'fill', fills = chartItems(b.chart, boxData(b)).flatMap((it) => (it.kind === 'path' && it[color] ? [it.segs.flatMap((s) => (s.k === 'Z' ? [] : [[s.x, s.y] as const]))] : [])).sort((x, y) => y.length - x.length)[0];
    expect(fills.length).toBeLessThan(100000);
    const area = Math.abs(fills.reduce((n, [x, y], i) => { const [u, v] = fills[(i + 1) % fills.length]; return n + x * v - u * y; }, 0)) / 2;
    const xs = fills.map((p) => p[0]), ys = fills.map((p) => p[1]), tall = Math.max(...ys.slice(0, 1000)) - Math.min(...ys.slice(0, 1000));
    const wide = Math.max(...xs.slice(0, 40000)) - Math.min(...xs.slice(0, 40000));
    // (on average 14.5 of the 100 that the highest point stands at)
    expect(area / (wide * (tall / 0.9))).toBeCloseTo(0.145, 1);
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

  it('is drawn straight on the page when there is no room to keep more', () => {
    const t = counting(), c = t.page(2), many = Array.from({ length: 12 }, large);
    // (all in one moment: on a slow machine the first would have been painted long enough ago to give way)
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    // (each about 2.2 million pixels, and room for 16 million)
    const all = () => many.forEach((b) => paintChartBox(c as unknown as CanvasRenderingContext2D, b, 0, 0, 720, 720));
    all();
    const kept = c.images.length, once = t.strokes();
    expect(kept).toBeGreaterThan(3);
    expect(kept).toBeLessThan(8);
    all();
    // (those are kept while the page is painted over and over, and the rest is drawn)
    expect(c.images).toHaveLength(2 * kept);
    expect(t.strokes() - once).toBe((once * (12 - kept)) / 12);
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
  it('have a limit on the points kept, counted as they are read', () => {
    const b = newChartBox('column', 360, 216, [['', 'A', 'B'], ['x', '1', '2'], ['y', '3', '4']]);
    // (a long range with few values in it, as a chart of a mostly empty column has)
    const doc = new DOMParser().parseFromString(chartXml(b.chart, boxData(b)).replace(/(<c:val>.*?<c:ptCount val=")\d+/s, '$190000'), 'application/xml');
    const read = (before: number) => { const file = { values: before }, cut = { values: 0 }, got = cachesOf(doc, cut, file).map((c) => c.values.filter(Boolean).length); return { points: got.reduce((n, x) => n + x, 0), cut: cut.values, counted: file.values - before }; };
    const all = read(0);
    // (two names, and two labels and two numbers for each series)
    expect(all).toEqual({ points: 10, cut: 0, counted: 10 });
    expect(read(FILE_TOTAL - 10)).toEqual(all);
    expect(read(FILE_TOTAL)).toEqual({ points: 0, cut: 10, counted: 0 });
  });

  it('have no room made for points they only say they have, and a limit on the empty places before their points', () => {
    const b = newChartBox('line', 360, 216, [['', 'A'], ['x', '1'], ['y', '2']]);
    const doc = (change: (x: string) => string) => new DOMParser().parseFromString(change(chartXml(b.chart, boxData(b))), 'application/xml');
    const said = (x: string) => x.replace(/<c:ptCount val="2"\/>/g, '<c:ptCount val="100000"/>');
    const read = (d: Document, before: number) => { const file = { values: 0, empty: before }, cut = { values: 0 }; return { places: cachesOf(d, cut, file).map((c) => [c.values.length, Object.keys(c.values).length]), cut: cut.values, empty: file.empty - before }; };
    expect(read(doc(said), 0)).toEqual({ places: [[100000, 2], [1, 1], [100000, 2]], cut: 0, empty: 0 });
    // (the last point of each list moved to its end)
    const last = (x: string) => said(x).replace(/<c:pt idx="1"/g, '<c:pt idx="99999"');
    const far = doc((x) => last(x).replace(/\$3</g, '$100001<'));
    expect(read(far, 0)).toEqual({ places: [[100000, 2], [1, 1], [100000, 2]], cut: 0, empty: 2 * 99998 });
    expect(read(far, FILE_EMPTY - 99998)).toEqual({ places: [[100000, 2], [1, 1]], cut: 2, empty: 99998 });
    // (past the cells of their references they make no rows, and take nothing from the file's other charts)
    expect(read(doc(last), 0)).toMatchObject({ cut: 0, empty: 0 });
  });

  it('count the empty places of short lists, and of long ones not nearly empty, to the same limit', () => {
    const b = newChartBox('line', 360, 216, [['', 'A'], ['x', '1'], ['y', '2']]);
    const doc = (count: number, more = '') => new DOMParser().parseFromString(chartXml(b.chart, boxData(b)).replace(/<c:ptCount val="2"\/>/g, `<c:ptCount val="${count}"/>${more}`), 'application/xml');
    const read = (d: Document, before: number) => { const file = { values: 0, empty: before }, cut = { values: 0 }; return { places: cachesOf(d, cut, file).map((c) => c.values.length), cut: cut.values, empty: file.empty - before }; };
    expect(read(doc(1000), 0)).toEqual({ places: [1000, 1, 1000], cut: 0, empty: 2 * 998 });
    expect(read(doc(1000), FILE_EMPTY - 998)).toEqual({ places: [1000, 1], cut: 2, empty: 998 });
    expect(read(doc(1000), FILE_EMPTY)).toEqual({ places: [1], cut: 4, empty: 0 });
    // (500 points in 2,000 places)
    const points = Array.from({ length: 498 }, (_, i) => `<c:pt idx="${i + 2}"><c:v>1</c:v></c:pt>`).join('');
    expect(read(doc(2000, points), FILE_EMPTY - 1500)).toEqual({ places: [2000, 1], cut: 500, empty: 1500 });
    // (one with no points at all left out is said too)
    const none = new DOMParser().parseFromString(new XMLSerializer().serializeToString(doc(1000)).replace(/<c:pt idx="[01]">.*?<\/c:pt>/gs, ''), 'application/xml');
    expect(read(none, FILE_EMPTY - 5).cut).toBeGreaterThan(0);
  });

  it('put nearly empty lists where the same lists written out would go', () => {
    const b = newChartBox('line', 360, 216, [['', 'A', 'B'], ['x', '1', '2'], ['y', '2', '3']]), [first] = b.chart.series;
    const full = Array.from({ length: 2000 }, (_, i) => String(i + 1));
    const few = (n: number, at: number[]) => { const values: string[] = []; values.length = n; for (const i of at) values[i] = String(i); return values; };
    for (const [one, values, two] of [
      // (nothing in a list on a second sheet, and in one before a far column; numbers with blanks after them beside a far block)
      ['Sheet2!$A$1:$A$2000', few(2000, []), 'Sheet1!$ZZ$1:$ZZ$2000'],
      ['Sheet1!$A$1:$A$2000', few(2000, []), 'Sheet1!$ZZ$1:$ZZ$2000'],
      ['Sheet1!$A$1:$A$2000', few(2000, [0, 3, 7]), 'Sheet1!$ZZ$1500:$ZZ$3499'],
      ['Sheet2!$A$1:$BXY$1', few(2000, [0, 9, 21]), 'Sheet1!$ZZ$1:$ZZ$2000'],
    ] as const) {
      const chart = { ...b.chart, series: [two, one].map((y) => ({ ...first, name: undefined, x: undefined, y: `=${y}` })) };
      const box = (sparse: boolean) => boxFromCaches(chart, [{ ref: two, values: full }, sparse ? { ref: one, values, sparse } : { ref: one, values: Array.from(values, (v) => v ?? '') }]);
      expect(box(true)).toEqual(box(false));
      expect(boxData(box(true))[0].ys[1999]).toBe(2000);
      expect(boxData(box(true))[1].ys.filter(Number.isFinite)).toHaveLength(Object.keys(values).length);
    }
  });

  it('are taken from at most four sheets for each series a chart can have', () => {
    const refs = Array.from({ length: 2000 }, (_, i) => `S${i}!$A$1`), b = newChartBox('line'), cut = { values: 0 };
    const box = boxFromCaches({ ...b.chart, series: refs.map((y) => ({ ...b.chart.series[0], name: undefined, x: undefined, y: `=${y}` })) }, refs.map((ref) => ({ ref, values: ['1'] })), cut);
    expect([cut.values, boxData(box).filter((s) => s.ys[0] === 1).length]).toEqual([980, 1020]);
  });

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

  it('is never given the smaller copy of another one with the same print', async () => {
    const seen = new Map<string, Uint8Array>();
    let pair: Uint8Array[] = [];
    for (let i = 0; i < 1_000_000 && !pair.length; i++) {
      const b = new Uint8Array(64).fill(1); b.set(PNG); new DataView(b.buffer).setUint32(60, Math.imul(i, 2654435761));
      const h = bytesHash(b), was = seen.get(h);
      if (was && was[63] !== b[63]) pair = [was, b]; else seen.set(h, b);
    }
    expect(pair).toHaveLength(2);
    const url = (b: Uint8Array) => `data:image/png;base64,${btoa(String.fromCharCode(...b))}`, asked = new Set<string>();
    await written(pictures(4, (i) => url(pair[i < 2 ? 0 : 1])), { svgToPng: async (svg) => { asked.add(svg); return PNG; }, room: { again: 0, all: 200 } });
    expect(asked.size).toBe(2);
  });

  it('is whole everywhere in an ordinary file', async () => {
    const got = await written(pictures(6, () => big(7)), { svgToPng });
    expect(got.sizes.map((s) => s[2])).toEqual(Array(6).fill(3000));
    expect(got.notes).toEqual([]);
  });
});
