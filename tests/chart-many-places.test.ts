// @vitest-environment jsdom
//
// A chart part that a PowerPoint or Word file shows in several places is read once and saved once
// for them all, and each place can still be changed on its own. The files are made here.

import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { boxData, newChartBox, type ChartBox } from '../src/sheet/chart-box';
import type { ChartKind } from '../src/sheet/chart';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { PackageReader } from '../src/io/ooxml';
import { ownChart, readChart } from '../src/io/office-chart';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const rezip = (f: Record<string, Uint8Array>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)])));
const partsOf = (bytes: Uint8Array, re: RegExp) => Object.keys(unzipSync(bytes)).filter((k) => re.test(k));
const CHARTS = /\/charts\/chart(Ex)?\d+\.xml$/, TAGS = /\/tags\/tag\d+\.xml$/, BOOKS = /\/embeddings\/.*\.xlsx$/;
/** What a chart shows: its look but where it is and how large, and its data. */
const shown = (b: ChartBox) => { const { id: _i, w: _w, h: _h, ...look } = b.chart; return [look, boxData(b), b.cells]; };

/** A deck with the charts on one blank slide, as PowerPoint's. */
function deckOf(charts: ChartBox[]): Promise<Uint8Array> {
  const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
  doc.edit('chart', () => charts.forEach((chart, i) => doc.addShape({ kind: 'picture', x1: 40 + 20 * i, y1: 80, x2: 400 + 20 * i, y2: 296, src: 'data:image/png;base64,AA==', chart })));
  return writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
}
/** The file with its first slide changed. */
function onSlide(bytes: Uint8Array, change: (x: string) => string): Uint8Array {
  const f = unzipSync(bytes), k = 'ppt/slides/slide1.xml';
  f[k] = strToU8(change(strFromU8(f[k])));
  return rezip(f);
}
const FRAME = /(<mc:AlternateContent(?:(?!<\/mc:AlternateContent>).)*<p:graphicFrame>.*?<\/mc:AlternateContent>|<p:graphicFrame>.*?<\/p:graphicFrame>)/s;
/** A slide showing one chart `n` times, each a little wider; `own`: with this program's own copy of it. */
async function shownTimes(kind: ChartKind, n: number, own = false): Promise<Uint8Array> {
  return onSlide(await deckOf([newChartBox(kind)]), (x) => (own ? x : x.replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''))
    .replace(FRAME, (f) => Array.from({ length: n }, (_, i) => f.replace(/(<a:ext cx=")(\d+)/g, (_m, a: string, cx: string) => a + (Number(cx) + 12700 * 10 * i))).join('')));
}
const chartsOf = (bytes: Uint8Array): ChartBox[] => readPptx(bytes).slides[0].contents.shapes.flatMap((s: Shape) => (s.chart ? [s.chart] : []));

describe('a PowerPoint chart shown in several places', () => {
  it.each(['column', 'scatter', 'pie', 'bubble', 'radar', 'combo', 'histogram', 'treemap'] as ChartKind[])('is saved once and opens the same again (%s)', async (kind) => {
    for (const own of [false, true]) {
      const was = chartsOf(await shownTimes(kind, 4, own));
      expect(was).toHaveLength(4);
      expect(new Set(was.map((b) => b.chart.id)).size).toBe(4);
      expect(was.map((b) => b.chart.w - was[0].chart.w)).toEqual([0, 13, 27, 40]);
      const saved = await deckOf(was);
      expect(partsOf(saved, CHARTS)).toHaveLength(1);
      expect(partsOf(saved, BOOKS)).toHaveLength(1);
      expect(Object.entries(unzipSync(saved)).filter(([k, v]) => TAGS.test(k) && strFromU8(v).includes('&quot;cells&quot;'))).toHaveLength(1);
      const now = chartsOf(saved);
      expect(now.map(shown)).toEqual(was.map(shown));
      // (and once more: a file that was opened and saved here before)
      const again = await deckOf(now);
      expect(partsOf(again, CHARTS)).toHaveLength(1);
      expect(chartsOf(again).map(shown)).toEqual(was.map(shown));
    }
  });

  it('shares its cells and series between the places', async () => {
    for (const own of [false, true]) {
      const [a, b, c] = chartsOf(await shownTimes('column', 3, own));
      expect(b.cells, `own: ${own}`).toBe(a.cells);
      expect(c.chart.series).toBe(a.chart.series);
      expect(c.chart).not.toBe(a.chart);
    }
  });

  it('is saved as a chart of its own where it was changed', async () => {
    const [a, b, c, d] = chartsOf(await shownTimes('column', 4));
    const titled = { ...b, chart: { ...b.chart, title: 'Yields of the screen' } };
    const typed = { ...c, cells: c.cells.map((r, i) => r.map((t, j) => (i === 1 && j === 1 ? '12' : t))) };
    const saved = await deckOf([a, titled, typed, d]);
    expect(partsOf(saved, CHARTS)).toHaveLength(3);
    const now = chartsOf(saved);
    expect(now.map((x) => x.chart.title)).toEqual([a.chart.title, 'Yields of the screen', c.chart.title, d.chart.title]);
    expect(now.map((x) => boxData(x)[0].ys[0])).toEqual([78, 78, 12, 78]);
  });

  it('is still ours in every place, however large our copy of it is', async () => {
    const LARGE = /one large piece of Chemweave data/;
    const f = unzipSync(await shownTimes('column', 20, true)), tag = Object.keys(f).find((k) => TAGS.test(k) && strFromU8(f[k]).includes('&quot;cells&quot;'))!;
    // (spaces before the copy's text say nothing in JSON)
    f[tag] = strToU8(strFromU8(f[tag]).replace(/val="(?=\{)/, () => `val="${' '.repeat(1_500_000)}`));
    const got = readPptx(rezip(f));
    expect(got.warnings.filter((w) => LARGE.test(w))).toEqual([]);
    const charts = got.slides[0].contents.shapes.flatMap((s: Shape) => (s.chart ? [s.chart] : []));
    expect(charts).toHaveLength(20);
    expect(new Set(charts.map((c) => c.cells)).size).toBe(1);
    // (but each chart part reads the copy again, so a great many parts that name one large copy count)
    const rel = 'ppt/slides/_rels/slide1.xml.rels', slide = 'ppt/slides/slide1.xml', types = '[Content_Types].xml', part = 'ppt/charts/chart1.xml';
    const id = /<Relationship\b(?=[^>]*charts\/chart1\.xml)[^>]*\bId="([^"]+)"/.exec(strFromU8(f[rel]))![1];
    let n = 0, more = '', named = '';
    f[slide] = strToU8(strFromU8(f[slide]).replaceAll(`r:id="${id}"`, () => {
      const k = 100 + n++;
      f[`ppt/charts/chart${k}.xml`] = f[part];
      more += `<Relationship Id="rIdMore${k}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${k}.xml"/>`;
      named += `<Override PartName="/ppt/charts/chart${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`;
      return `r:id="rIdMore${k}"`;
    }));
    f[rel] = strToU8(strFromU8(f[rel]).replace('</Relationships>', `${more}</Relationships>`));
    f[types] = strToU8(strFromU8(f[types]).replace('</Types>', `${named}</Types>`));
    expect(n).toBeGreaterThanOrEqual(20);
    expect(readPptx(rezip(f)).warnings.some((w) => LARGE.test(w))).toBe(true);
  });

  it('is limited in how often one large copy is read, whatever the chart parts are named', async () => {
    const LARGE = /one large piece of Chemweave data/;
    const base = unzipSync(await shownTimes('column', 40, true)), tag = Object.keys(base).find((k) => TAGS.test(k) && strFromU8(base[k]).includes('&quot;cells&quot;'))!;
    base[tag] = strToU8(strFromU8(base[tag]).replace(/val="(?=\{)/, () => `val="${' '.repeat(1_500_000)}`));
    const rel = 'ppt/slides/_rels/slide1.xml.rels', slide = 'ppt/slides/slide1.xml', types = '[Content_Types].xml';
    const id = /<Relationship\b(?=[^>]*charts\/chart1\.xml)[^>]*\bId="([^"]+)"/.exec(strFromU8(base[rel]))![1];
    // (the parts at the root of the package, with names that a path is not expected to begin with)
    for (const name of ['plain', '\u0000slide c', '\u0000chart c', 'ppt/slides/slide']) {
      const f = { ...base };
      let n = 0, more = '', named = '';
      f[slide] = strToU8(strFromU8(f[slide]).replaceAll(`r:id="${id}"`, () => {
        const k = 100 + n++, part = `${name}${k}.xml`;
        f[part] = f['ppt/charts/chart1.xml'];
        more += `<Relationship Id="rIdMore${k}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="/${encodeURI(part)}"/>`;
        named += `<Override PartName="/${encodeURI(part)}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`;
        return `r:id="rIdMore${k}"`;
      }));
      f[rel] = strToU8(strFromU8(f[rel]).replace('</Relationships>', `${more}</Relationships>`));
      f[types] = strToU8(strFromU8(f[types]).replace('</Types>', `${named}</Types>`));
      const got = readPptx(rezip(f));
      expect(got.slides[0].contents.shapes.filter((s: Shape) => s.chart).length, name).toBeGreaterThanOrEqual(20);
      expect(got.warnings.some((w) => LARGE.test(w)), name).toBe(true);
    }
  });

  it('stays two charts where the file has two that are the same', async () => {
    const two = await deckOf([newChartBox('column'), newChartBox('column')]);
    const was = chartsOf(two);
    expect(was[1].cells).not.toBe(was[0].cells);
    expect(partsOf(await deckOf(was), CHARTS)).toHaveLength(2);
  });

  it('is saved once where slides show it in colors of their own', async () => {
    const d = Deck.design(new Doc(), { w: 960, h: 540 });
    const slidesOf = (charts: ChartBox[]) => writePptx({ size: d.size, master: d.master, slides: charts.map((chart) => {
      const doc = new Doc();
      doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 40, y1: 80, x2: 400, y2: 296, src: 'data:image/png;base64,AA==', chart }));
      return { layout: 'blank' as const, doc, notes: '' };
    }) }, opts);
    for (const own of [false, true]) {
      const b = newChartBox('column');
      b.chart.series = b.chart.series.map((x) => ({ ...x, color: undefined, scheme: '<a:schemeClr val="accent1"/>' }));
      const f = unzipSync(await slidesOf([b, b]));
      // (the second slide shows the first's chart, with the first two accents the other way round)
      const rel = 'ppt/slides/_rels/slide2.xml.rels', two = 'ppt/slides/slide2.xml', x = strFromU8(f[two]);
      f[rel] = strToU8(strFromU8(f[rel]).replace(/charts\/chart\d+\.xml/, 'charts/chart1.xml'));
      const map = '<p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent2" accent2="accent1" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>';
      f[two] = strToU8(x.includes('<p:clrMapOvr>') ? x.replace(/<p:clrMapOvr>.*?<\/p:clrMapOvr>/s, map) : x.replace('</p:cSld>', `</p:cSld>${map}`));
      if (!own) for (const k of ['ppt/slides/slide1.xml', two]) f[k] = strToU8(strFromU8(f[k]).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''));
      const charts = readPptx(rezip(f)).slides.map((s) => s.contents.shapes.find((c) => c.chart)!.chart!);
      expect(charts[1].cells, `own: ${own}`).toBe(charts[0].cells);
      if (!own) expect(charts[1].chart.series[0].themeColor).not.toBe(charts[0].chart.series[0].themeColor);
      expect(partsOf(await slidesOf(charts), CHARTS)).toHaveLength(1);
    }
  });

  it('keeps each slide\'s colors in a kind of chart that has them written out', async () => {
    const theme = (a: string, b: string) => Object.fromEntries(['dk1', 'lt1', 'dk2', 'lt2', ...[1, 2, 3, 4, 5, 6].map((i) => `accent${i}`)].map((k, i) => [k, i === 4 ? a : i === 5 ? b : `1122${i}${i}`]));
    const made = unzipSync(await shownTimes('histogram', 2)), path = 'ppt/charts/chartEx1.xml';
    // (its columns in no color of their own, as Excel makes one)
    made[path] = strToU8(strFromU8(made[path]).replace(/(<cx:series .*?)<cx:spPr>.*?<\/cx:spPr>/s, '$1'));
    const file = new PackageReader(rezip(made));
    const charts = [theme('2F6FDF', '9AA5B1'), theme('9AA5B1', '2F6FDF'), theme('2F6FDF', '9AA5B1')].map((t) => readChart(file, path, 360, 216, t)!.box);
    expect(charts[1].cells).toBe(charts[0].cells);
    const f = unzipSync(await deckOf(charts)), parts = Object.keys(f).filter((k) => CHARTS.test(k));
    expect(parts).toHaveLength(2);
    expect(parts.map((k) => /srgbClr val="([^"]+)"/.exec(strFromU8(f[k]))?.[1].toUpperCase())).toEqual(['2F6FDF', '9AA5B1']);
  });

  it('is compared with a few different copies of ours at most, and once with those that differ in size only', async () => {
    const file = new PackageReader(await shownTimes('column', 1)), path = 'ppt/charts/chart1.xml', theme = { accent1: '#2F6FDF' };
    const kept = (k: number, title: string): ChartBox => { const b = newChartBox('column'); return { ...b, chart: { ...b.chart, id: `c${k}`, w: 300 + k, title } }; };
    let made = 0;
    const own = (k: number, title: string, right: boolean) => ownChart(file, path, `${k} ${title}`, () => kept(k, title), theme, undefined, 360, 216, (b) => { made++; return right ? b : null; });
    // (three that say another chart, one that is this one, and then no other)
    expect([own(1, 'a', false), own(2, 'a', false), own(3, 'b', false)]).toEqual([null, null, null]);
    expect(made).toBe(2);
    const first = own(4, 'c', true)!;
    expect(own(5, 'c', true)!.cells).toBe(first.cells);
    for (let k = 6; k < 40; k++) expect(own(k, `d${k}`, true)).toBe(null);
    expect(made).toBe(3);
  });

  it('is a chart of its own on a slide duplicated here', async () => {
    const was = chartsOf(await shownTimes('column', 2)), d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
    doc.edit('chart', () => was.forEach((chart) => doc.addShape({ kind: 'picture', x1: 40, y1: 80, x2: 400, y2: 296, src: 'data:image/png;base64,AA==', chart })));
    d.duplicate([0]);
    const saved = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: '' })) }, opts);
    // (one for the two places its file showed it in, and one for each of the copies)
    expect(partsOf(saved, CHARTS)).toHaveLength(3);
  });

  it('keeps the formulas of its data where an arrow is attached to one place of it', async () => {
    const b = newChartBox('column', 360, 216, [['Catalyst', 'Yield (%)'], ['A', '=40+38'], ['B', '85']]);
    let was = chartsOf(onSlide(await deckOf([b]), (x) => x.replace(FRAME, (f) => f.repeat(3))));
    for (let round = 0; round < 2; round++) {
      const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
      doc.edit('chart', () => {
        const ids = was.map((chart, i) => doc.addShape({ kind: 'picture', x1: 40 + 20 * i, y1: 80, x2: 400, y2: 296, src: 'data:image/png;base64,AA==', chart }).id);
        doc.addArrow({ tail: { x: 500, y: 188 }, head: { x: 400, y: 188 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, to: { shape: ids[1], port: 1 } });
      });
      const saved = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
      // (the place has a tag of its own: that its arrow is attached to it)
      expect(Object.entries(unzipSync(saved)).filter(([k, v]) => TAGS.test(k) && strFromU8(v).includes('&quot;cells&quot;'))).toHaveLength(2);
      expect(partsOf(saved, CHARTS)).toHaveLength(1);
      was = chartsOf(saved);
      expect(was.map((c) => [c.cells[1][1], c.autoChem])).toEqual(Array.from({ length: 3 }, () => ['=40+38', undefined]));
    }
  });
});

describe('a chart of many series', () => {
  it.each(['column', 'combo'] as ChartKind[])('is read without going through all of them for each (%s)', (kind) => {
    const n = 400, b = newChartBox(kind), s = b.chart.series;
    const chart = { ...b.chart, series: Array.from({ length: n }, (_, i) => s[i % s.length]) };
    const doc = new DOMParser().parseFromString(chartXml(chart, boxData({ ...b, chart })), 'application/xml');
    const next = Object.getOwnPropertyDescriptor(Element.prototype, 'nextElementSibling')!;
    let steps = 0;
    Object.defineProperty(Element.prototype, 'nextElementSibling', { ...next, get() { steps++; return next.get!.call(this) as Element | null; } });
    try {
      expect(readChartXml(doc, chart.at, 480, 288, 1)!.chart.series).toHaveLength(n);
    } finally {
      Object.defineProperty(Element.prototype, 'nextElementSibling', next);
    }
    expect(steps).toBeLessThan(n * 200);
  });
});

/** A document with the charts, one in a line each. */
function docOf(charts: ChartBox[]): DocText {
  const d = newDocument(), n = runStyleOf(d.styles.Normal), N = paraFromStyle(d.styles.Normal, {});
  const runs = charts.flatMap((_, i) => [{ ...n, text: `Chart\n` }, objectRun(i + 1, n), { ...n, text: '\n' }]);
  return { ...d, runs: rt.normalizeRuns(runs), paras: Array.from({ length: 2 * charts.length + 1 }, () => N),
    objects: Object.fromEntries(charts.map((chart, i) => [i + 1, { kind: 'picture', src: 'data:image/png;base64,AA==', w: 360, h: 216, chart }])) };
}
const docCharts = async (bytes: Uint8Array): Promise<ChartBox[]> => {
  const { doc } = await readDocx(bytes);
  return Object.keys(doc.objects).map(Number).sort((a, b) => a - b).flatMap((id) => { const o = doc.objects[id]; return o.kind === 'picture' && o.chart ? [o.chart] : []; });
};
/** A document showing one chart `n` times; `own`: with this program's own copy of it. */
async function inWord(n: number, own: boolean): Promise<Uint8Array> {
  const f = unzipSync(await writeDocx(docOf([newChartBox('column')]), deps)), k = 'word/document.xml';
  f[k] = strToU8(strFromU8(f[k]).replace(/<w:drawing>.*?<\/w:drawing>/s, (x) => (own ? x : x.replace(/(<wp:docPr [^>]*name=")[^"]*/, '$1Results')).repeat(n)));
  return rezip(f);
}

describe('a Word chart shown in several places', () => {
  it.each([false, true])('is saved once and opens the same again (saved here before: %s)', async (own) => {
    const was = await docCharts(await inWord(4, own));
    expect(was).toHaveLength(4);
    expect(was[3].cells).toBe(was[0].cells);
    const saved = await writeDocx(docOf(was), deps);
    expect(partsOf(saved, CHARTS)).toHaveLength(1);
    const now = await docCharts(saved);
    expect(now.map(shown)).toEqual(was.map(shown));
    expect(partsOf(await writeDocx(docOf(now), deps), CHARTS)).toHaveLength(1);
  });

  it('is saved as a chart of its own where it was changed', async () => {
    const [a, b, c] = await docCharts(await inWord(3, true));
    const saved = await writeDocx(docOf([a, { ...b, chart: { ...b.chart, title: 'Second run' } }, c]), deps);
    expect(partsOf(saved, CHARTS)).toHaveLength(2);
    expect((await docCharts(saved)).map((x) => x.chart.title)).toEqual([a.chart.title, 'Second run', c.chart.title]);
  });
});
