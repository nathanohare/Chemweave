// @vitest-environment jsdom
// A chart made here with more than 100,000 points in a series keeps them all when its file is saved and opened again, and so does one of
// the file's own; error bars taken from cells keep their amounts.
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
import { cachesOf } from '../src/io/office-chart';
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

  it('is the file\'s own once a number past them was changed there, with all the points the file has', async () => {
    for (const got of [inDeck(changed(await deckOf([long()]), CHART, lastChanged)), await inDocument(changed(await documentOf(long()), CHART, lastChanged))]) {
      expect(got.cut).toBe(false);
      const { ys } = boxData(got.charts[0])[0];
      expect([ys.length, ys[N - 1]]).toEqual([N, 99]);
    }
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
    // (both are our own copy, with all it says)
    const [a, b] = got.charts.map(({ chart: { id: _id, ...chart }, ...box }) => ({ ...box, chart }));
    expect(a).toEqual(b);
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

describe('a chart made here whose data starts far down its sheet', () => {
  it('keeps the workbook its file has beside it, as Office may have changed it', async () => {
    const at = 200_000, b = newChartBox('column'), down = (f: string | undefined) => f?.replace(/\$(\d+)/g, (_m, r: string) => `$${Number(r) + at}`);
    const made: ChartBox = { ...b, cells: [...Array.from({ length: at }, (): string[] => []), ...b.cells], chart: { ...b.chart, series: b.chart.series.map((s) => ({ ...s, y: down(s.y)!, x: down(s.x), name: down(s.name) })) } };
    const { charts, cut } = inDeck(await deckOf([made]));
    expect(cut).toBe(false);
    expect(boxData(charts[0])[0].ys).toEqual(boxData(b)[0].ys);
    expect(charts[0].cells).toHaveLength(made.cells.length);
    expect(charts[0].book?.xlsx).toBeTruthy();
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

describe('the points a chart part has beside its references', () => {
  const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
  /** One list for each of `lists`: how many points it says it has, and the places of those there. */
  const read = (lists: [number, number[]][], file: { values: number; empty?: number } = { values: 0 }) => {
    const cut = { values: 0 }, refs = lists.map(([n, at], i) => `<c:numRef><c:f>Sheet1!$${String.fromCharCode(65 + i)}$1:$${String.fromCharCode(65 + i)}$1048576</c:f><c:numCache><c:ptCount val="${n}"/>${at.map((k) => `<c:pt idx="${k}"><c:v>${k % 7}</c:v></c:pt>`).join('')}</c:numCache></c:numRef>`);
    const got = cachesOf(new DOMParser().parseFromString(`<c:chartSpace ${C}>${refs.join('')}</c:chartSpace>`, 'application/xml'), cut, file);
    return { lengths: got.map((c) => c.values.length), cut: cut.values > 0, file };
  };
  const every = (step: number, n: number) => Array.from({ length: n }, (_, i) => i * step);

  it('are all kept, past 100,000 of them too', () => {
    expect(read([[250_001, every(1000, 251)], [250_001, every(500, 501)]])).toMatchObject({ lengths: [250_001, 250_001], cut: false, file: { values: 752 } });
  });
  it('are cut to one length where the chart has more than a million, so that no series is left out and the room is used', () => {
    // (each series is a point every 1,000 places: 200 of its 251 are among the 200,000 kept, and only those take up room)
    expect(read(Array.from({ length: 5 }, () => [250_001, every(1000, 251)] as [number, number[]]))).toMatchObject({ lengths: Array(5).fill(200_000), cut: true, file: { values: 5 * 200 } });
    expect(read([[900_001, every(1000, 901)], [60_000, every(1000, 60)], [60_000, every(1000, 60)]])).toMatchObject({ lengths: [880_000, 60_000, 60_000], cut: true });
    expect(read(Array.from({ length: 20 }, () => [150_001, every(1000, 151)] as [number, number[]])).lengths).toEqual(Array(10).fill(100_000));
  });
  it('are not said to be cut where the file counts empty places after the last of them', () => {
    expect(read([[120_000, every(9, 13_000)]])).toMatchObject({ lengths: [120_000], cut: false });
  });
  it('are no more than 100,000 where the file only says it has them', () => {
    expect(read([[4_000_000_000, [0, 1, 2]]])).toMatchObject({ lengths: [100_000], cut: true });
  });
});

describe('a chart with error bars from cells', () => {
  const made = (dir?: 'plus' | 'minus', minus = true): ChartBox => {
    const b = newChartBox('line', 360, 216, [['Time', 'Signal'], ['a', '5'], ['b', '6'], ['c', '7']]);
    // (the amounts beside the block it charts)
    const cells = [['Time', 'Signal', 'Up', 'Down'], ['a', '5', '0.5', '1'], ['b', '6', '', '2'], ['c', '7', '1.5', '3']];
    return { ...b, cells, chart: { ...b.chart, series: [{ ...b.chart.series[0], errors: { kind: 'cells', plus: '=Sheet1!$C$2:$C$4', ...(minus ? { minus: '=Sheet1!$D$2:$D$4' } : {}), ...(dir ? { dir } : {}) } }] } };
  };
  const amounts = (b: ChartBox) => { const { plus, minus } = boxData(b)[0]; return { plus, minus }; };
  /** A value changed as in Office, so that the chart is read from the file's own part. */
  const revalued = (x: string) => x.replace('<c:v>7</c:v>', '<c:v>8</c:v>');

  it.each([[undefined, true], ['plus', true], ['minus', true], [undefined, false], ['plus', false], ['minus', false]] as const)('keeps their amounts when it is changed in Office (one way: %s; its own amounts down: %s)', async (dir, minus) => {
    const box = made(dir, minus);
    for (const got of [inDeck(changed(await deckOf([box]), CHART, revalued)).charts[0], (await inDocument(changed(await documentOf(box), CHART, revalued))).charts[0]]) {
      expect(boxData(got)[0].ys).toEqual([5, 6, 8]);
      expect(amounts(got)).toEqual(amounts(box));
    }
  });
  it('has the amounts changed there', async () => {
    const got = inDeck(changed(await deckOf([made()]), CHART, (x) => x.replace('<c:v>1.5</c:v>', '<c:v>2.5</c:v>'))).charts[0];
    expect(boxData(got)[0].plus).toEqual([0.5, NaN, 2.5]);
  });
  it('is still ours where an older file has no amounts beside them', async () => {
    const box = made(), bare = (x: string) => x.replace(/(<c:(?:plus|minus)><c:numRef><c:f>[^<]*<\/c:f>)<c:numCache>.*?<\/c:numCache>/g, '$1');
    expect(inDeck(changed(await deckOf([box]), CHART, bare)).charts[0].cells).toEqual(box.cells);
  });
});
