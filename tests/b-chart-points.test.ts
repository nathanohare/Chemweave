// @vitest-environment jsdom
// A chart made here with more points in a series than are read of a file's own chart (100,000) keeps them all when its file
// is saved and opened again: our own copy beside it has them.
import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { boxData, newChartBox, type ChartBox } from '../src/sheet/chart-box';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { chartData } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { newDocument, objectRun, type DocText } from '../src/document/document';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), SRC = 'data:image/png;base64,AA==';
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const docx: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
/** One white pixel. */
const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
const LEFT_OUT = /more data than can be kept/, N = 100_010;
/** A line over N rows, with a number and a label in every fiftieth and the last ones (each point there is takes jsdom time). */
const there = (i: number): boolean => i % 50 === 0 || i > N - 20;
const long = (): ChartBox => newChartBox('line', 360, 216, [['Time', 'Signal'], ...Array.from({ length: N }, (_, i) => (there(i) ? [`t${i + 1}`, String(i % 7)] : ['', '']))]);

function deckOf(charts: ChartBox[]): Promise<Uint8Array> {
  const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
  doc.edit('chart', () => charts.forEach((chart, i) => doc.addShape({ kind: 'picture', x1: 40 + 20 * i, y1: 80, x2: 400 + 20 * i, y2: 296, src: SRC, chart })));
  return writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
}
const documentOf = (chart: ChartBox): Promise<Uint8Array> => {
  const t: DocText = { ...newDocument(), runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'picture', src: SRC, w: 360, h: 216, chart } } };
  return writeDocx(t, docx);
};
/** The file with its parts of this name changed. */
function changed(bytes: Uint8Array, part: RegExp, change: (x: string) => string): Uint8Array {
  const f = unzipSync(bytes);
  for (const k of Object.keys(f)) if (part.test(k)) f[k] = strToU8(change(strFromU8(f[k])));
  return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)])));
}
const CHART = /\/charts\/chart\d+\.xml$/;
const inDeck = (bytes: Uint8Array) => { const r = readPptx(bytes); return { charts: r.slides[0].contents.shapes.flatMap((s: Shape) => (s.chart ? [s.chart] : [])), cut: r.warnings.some((w) => LEFT_OUT.test(w)) }; };
const inDocument = async (bytes: Uint8Array) => { const r = await readDocx(bytes); return { charts: Object.values(r.doc.objects).flatMap((o) => ('chart' in o && o.chart ? [o.chart as ChartBox] : [])), cut: r.warnings.some((w) => LEFT_OUT.test(w)) }; };
/** The last point's number, changed as it would be in Office. */
const lastChanged = (x: string): string => { const at = x.lastIndexOf('</c:numCache>'), v = x.lastIndexOf('<c:v>', at) + 5; return x.slice(0, v) + '99' + x.slice(x.indexOf('</c:v>', v)); };

describe('a chart made here with more than 100,000 points in a series', () => {
  it('keeps them all in a PowerPoint file, saved and opened twice', async () => {
    const made = long(), first = inDeck(await deckOf([made]));
    expect(first.cut).toBe(false);
    expect(first.charts[0].cells).toEqual(made.cells);
    const again = inDeck(await deckOf(first.charts));
    expect(again.cut).toBe(false);
    expect(again.charts[0].cells).toEqual(made.cells);
  }, 120_000);

  it('keeps them all in a Word file', async () => {
    const made = long(), got = await inDocument(await documentOf(made));
    expect(got.cut).toBe(false);
    expect(got.charts[0].cells).toEqual(made.cells);
  }, 120_000);

  it('is the file\'s own once a number past them was changed there, and says what was left out', async () => {
    const file = await deckOf([long()]);
    const edited = changed(file, CHART, lastChanged);
    expect(inDeck(edited)).toMatchObject({ cut: true });
    expect(boxData(inDeck(edited).charts[0])[0].ys).toHaveLength(100_000);
    expect((await inDocument(changed(await documentOf(long()), CHART, lastChanged))).cut).toBe(true);
  }, 120_000);

  it('gets no more room than our copy has, whatever number of points the file says', async () => {
    const small = await deckOf([newChartBox('column')]);
    const got = inDeck(changed(small, CHART, (x) => x.replace(/<c:ptCount val="\d+"\/>/g, '<c:ptCount val="4000000000"/>')));
    expect(got.cut).toBe(true);
  });

  it.each([['the first', true], ['the last', false]])('keeps them in %s of two places, whose own copy was not written', async (_which, first) => {
    // (as in a deck with so many copies that no more are written: pptx-write.ts CHART_COPIES)
    const frame = /<p:graphicFrame>.*<\/p:graphicFrame>/s, tags = /<p:custDataLst>.*?<\/p:custDataLst>/s;
    const bare = changed(await deckOf([long()]), /slides\/slide1\.xml$/, (x) => x.replace(frame, (f) => (first ? f.replace(tags, '') + f : f + f.replace(tags, ''))));
    const got = inDeck(bare);
    expect(got.charts.map((c) => c.cells.length)).toEqual([N + 1, N + 1]);
  }, 120_000);

  it('keeps them all where the labels its series share are more letters than are saved', async () => {
    // (2,000 labels of 5,000 letters, for each of two series; a number typed as a percentage, so that the cells are not all as the file has them)
    const cells = [['Run', 'A', 'B'], ...Array.from({ length: N }, (_, i) => (there(i) ? [`${i} `.padEnd(5000, 'x'), i ? String(i % 7) : '50%', String(i % 5)] : ['', '', '']))];
    const made = newChartBox('line', 360, 216, cells), bytes = await deckOf([made]), got = inDeck(bytes);
    expect(got.cut).toBe(false);
    expect(got.charts[0].cells).toEqual(made.cells);
    // (a label changed in Office is the file's own)
    const other = inDeck(changed(bytes, CHART, (x) => x.replace('<c:v>50 xxx', '<c:v>50 yyy')));
    expect(other.charts[0].cells).not.toEqual(made.cells);
  }, 240_000);

  it('keeps them all with outer levels of labels past those that are kept', async () => {
    const LEVELS = 12, head = [...Array.from({ length: LEVELS }, (_, k) => `L${k}`), 'Run', 'A'];
    const cells = [head, ...Array.from({ length: N }, (_, i) => (there(i) ? [...Array.from({ length: LEVELS }, (_, k) => (i % 5000 ? '' : `g${k}-${i}`)), `r${i}`, i ? String(i % 7) : '50%'] : []))];
    const made = newChartBox('column', 360, 216, cells), rows = N + 1;
    made.chart.series = [{ ...made.chart.series[0], name: '=Sheet1!$N$1', x: `=Sheet1!$M$2:$M$${rows}`, xLevels: `=Sheet1!$A$2:$M$${rows}`, y: `=Sheet1!$N$2:$N$${rows}` }];
    expect(boxData(made)[0].levels?.some((l) => !l.length)).toBe(true);
    const got = inDeck(await deckOf([made]));
    expect(got.cut).toBe(false);
    expect(boxData(got.charts[0])[0].ys.length).toBe(N);
    expect(got.charts[0].cells[rows - 1]).toEqual(made.cells[rows - 1]);
  }, 240_000);

  it('keeps them all in a Canvas file and in a spreadsheet', async () => {
    const made = long(), doc = new Doc();
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 40, y1: 80, x2: 400, y2: 296, src: PICTURE, px: { w: 1, h: 1 }, chart: made }));
    expect([...readCdxml(writeCdxml(doc)).doc.shapes.values()][0].chart?.cells).toEqual(made.cells);
    const wb = new Workbook();
    wb.build(() => made.cells.forEach((r, i) => r.forEach((t, c) => { if (t) wb.sheet.setInput(i, c, t); })));
    wb.sheet.charts.push(structuredClone(made.chart));
    const { book, warnings } = await readXlsx(await writeXlsx(wb, { async picture() { return null; }, async svgToPng() { return PNG; } } as unknown as Parameters<typeof writeXlsx>[1]));
    const [data] = chartData(book, book.sheet, book.sheet.charts[0]);
    expect([data.ys.length, data.ys[N - 1], data.cats[N - 1], warnings]).toEqual([N, (N - 1) % 7, `t${N}`, []]);
  }, 120_000);

  it('keeps them in a scatter chart with text among its x values and a very long gap', async () => {
    const cells = [['x', 'y'], ...Array.from({ length: N }, (_, i) => (there(i) ? [i % 500 ? String(i) : 'none', String(i % 7)] : ['', '']))];
    while (cells.length < 1_048_575) cells.push([]);
    cells.push(['5', '6']);
    const made = newChartBox('scatter', 360, 216, cells), got = inDeck(await deckOf([made]));
    expect(got.cut).toBe(false);
    expect(got.charts[0].cells).toEqual(made.cells);
  }, 120_000);
});

describe('a chart made here whose series was renamed in Office', () => {
  it('has its new name', async () => {
    const box = newChartBox('column'), name = boxData(box)[0].name, rename = (x: string) => x.replace(`<c:v>${name}</c:v>`, '<c:v>Renamed</c:v>');
    expect(boxData(inDeck(changed(await deckOf([box]), CHART, rename)).charts[0])[0].name).toBe('Renamed');
    expect(boxData((await inDocument(changed(await documentOf(box), CHART, rename))).charts[0])[0].name).toBe('Renamed');
    expect(boxData(inDeck(await deckOf([box])).charts[0])[0].name).toBe(name);
  });
});
