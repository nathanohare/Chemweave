// @vitest-environment jsdom
//
// Spreadsheet charts and tables (issues 1506 and 1527). Charts are drawn into a recording and their words and boxes
// looked at; Excel files are written here and then changed the way Excel changes them (ECMA-376 Part 1). The numbers
// are made up: no chemistry values.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { chartFromRange, type Chart, type ChartKind, type Series, type SeriesData } from '../src/sheet/chart';
import { newTable } from '../src/sheet/table-styles';
import { drawChart, numAxis } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { writeResult, loadProblem } from '../src/sheet/query-sheet';
import type { Query } from '../src/sheet/query';

const asked = vi.hoisted(() => ({ answer: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => asked.answer }));

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });

// ---------------------------------------------------------------- drawing

const W = 420, H = 260, BLUE = '#4472c4';
interface Word { t: string; left: number; right: number; base: number }
interface Rect { x1: number; y1: number; x2: number; y2: number }

/** A chart's words (each with its ends and baseline) and the filled boxes of its first series, in pixels. */
function drawn(kind: ChartKind, series: { name?: string; ys: number[]; labels?: boolean; as?: Series }[], cats: string[], over: Partial<Chart> = {}): { words: Word[]; bars: Rect[]; plot: { x: number; y: number; w: number; h: number } } {
  const chart = { id: 1, kind, at: { row: 0, col: 0, dx: 0, dy: 0 }, w: W, h: H, x: {}, y: {}, legend: 'none', series: series.map((s) => ({ y: '', ...(s.labels ? { labels: true } : {}), ...s.as })), ...over } as Chart;
  const data: SeriesData[] = series.map((s, i) => ({ name: s.name ?? 'Series', xs: s.ys.map((_, j) => j + 1), cats, ys: s.ys, color: i ? '#ed7d31' : BLUE, index: i }));
  const v = new VectorContext();
  const { plot } = drawChart(v, chart, data, chart.w, chart.h);
  const words: Word[] = [], bars: Rect[] = [];
  for (const it of v.items) {
    if (it.kind === 'text') {
      const wide = it.widths.reduce((a, b) => a + b, 0);
      words.push({ t: it.text, left: it.x, right: it.x + wide, base: it.y });
    } else if (it.kind === 'path' && it.fill?.toLowerCase() === BLUE) {
      const pts = it.segs.flatMap((s) => (s.k === 'M' || s.k === 'L' ? [s] : []));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      bars.push({ x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) });
    }
  }
  return { words, bars, plot };
}
const word = (words: Word[], t: string) => { const w = words.filter((x) => x.t === t); expect(w, `"${t}" is written once`).toHaveLength(1); return w[0]; };

describe('1506 ▸ an axis with only one end set', () => {
  it('still starts at zero for columns, bars and areas when only its maximum is set', () => {
    for (const kind of ['column', 'bar', 'area'] as const) {
      const { words } = drawn(kind, [{ ys: [40, 65, 92] }], ['A', 'B', 'C'], { [kind === 'bar' ? 'x' : 'y']: { max: 100 } });
      expect(words.some((w) => w.t === '0'), kind).toBe(true);
      expect(words.some((w) => w.t === '100'), kind).toBe(true);
    }
    // the bars are in proportion to their values
    const { bars } = drawn('column', [{ ys: [40, 80] }], ['A', 'B'], { y: { max: 100 } });
    expect((bars[1].y2 - bars[1].y1) / (bars[0].y2 - bars[0].y1)).toBeCloseTo(2, 5);
  });
  it('ends at zero for negative columns when only its minimum is set', () => {
    const a = numAxis(-92, -40, { min: -100 }, 'always');
    expect(a.min).toBe(-100);
    expect(a.max).toBeCloseTo(0, 9);
  });
  it('keeps each end set by hand, and other charts\' numbers far from zero stay near them', () => {
    expect(numAxis(40, 92, { min: 20, max: 100 }, 'always')).toMatchObject({ min: 20, max: 100 });
    expect(numAxis(96, 99, { max: 100 }, 'auto').min).toBeGreaterThan(90);
    expect(numAxis(10, 99, { max: 100 }, 'auto').min).toBe(0);
  });
  it('shows the data when the maximum set is no use, and stands bad numbers', () => {
    const a = numAxis(40, 92, { max: -10 }, 'always');
    expect(a.min).toBe(0);
    expect(a.max).toBeGreaterThanOrEqual(92);
    for (const [lo, hi, max] of [[NaN, NaN, 5], [Infinity, -Infinity, 0], [0, 0, 0], [40, 92, NaN]]) {
      const b = numAxis(lo, hi, { max }, 'always');
      expect(b.ticks.length).toBeLessThan(1001);
    }
  });
});

describe('1506 ▸ data labels of horizontal bars past the axis maximum', () => {
  it('are not written outside the plot', () => {
    const { words } = drawn('bar', [{ ys: [20, 777, 45], labels: true }], ['A', 'B', 'C'], { x: { max: 50 } });
    expect(words.some((w) => w.t === '777')).toBe(false);
    word(words, '45');
  });
  it('are left out for a zero on a log axis', () => {
    const { words } = drawn('bar', [{ ys: [0, 15, 200], labels: true }], ['A', 'B', 'C'], { x: { log: true } });
    expect(words.every((w) => Number.isFinite(w.left) && Number.isFinite(w.base))).toBe(true);
    expect(words.some((w) => w.t === '0')).toBe(false);
    word(words, '15');
  });
});

describe('1506 ▸ long names on charts', () => {
  const LONG = 'A very long compound name that goes on and on, well past the side of any chart of this size, recrystallized twice from ethanol';
  const within = (words: Word[]) => { for (const w of words) { expect(w.left, w.t).toBeGreaterThanOrEqual(-0.5); expect(w.right, w.t).toBeLessThanOrEqual(W + 0.5); } };
  it('category labels of bars are cut short to their room, and short ones are whole', () => {
    const { words, plot } = drawn('bar', [{ ys: [1, 2] }], [LONG, 'Aspirin']);
    within(words);
    const cut = words.find((w) => w.t.startsWith('A very'))!;
    expect(cut.t.endsWith('…')).toBe(true);
    expect(cut.right).toBeLessThan(plot.x);
    word(words, 'Aspirin');
  });
  it('category labels under columns and round a radar chart stay on the chart', () => {
    within(drawn('column', [{ ys: [1, 2, 3] }], [LONG, 'B', 'C']).words);
    within(drawn('radar', [{ ys: [1, 2, 3, 4] }], ['A', LONG, 'C', LONG]).words);
  });
  it('legend entries are cut short on the right, at the top and at the bottom', () => {
    for (const legend of ['right', 'top', 'bottom'] as const) {
      const { words } = drawn('column', [{ name: LONG, ys: [1] }, { name: 'Run 2', ys: [2] }], ['A'], { legend });
      within(words);
      expect(words.some((w) => w.t.startsWith('A very') && w.t.endsWith('…')), legend).toBe(true);
      word(words, 'Run 2');
    }
  });
});

describe('1506 ▸ data labels of negative columns and bars', () => {
  const cats = ['A', 'B', 'C'];
  it('are under the end of a negative column, above the category names', () => {
    const { words, bars, plot } = drawn('column', [{ ys: [21, -20, -7], labels: true }], cats);
    expect(word(words, '21').base).toBeLessThan(bars[0].y1);
    for (const [t, i] of [['-20', 1], ['-7', 2]] as const) {
      const w = words.filter((x) => x.t === t && x.left > plot.x)[0];
      expect(w.base).toBeGreaterThan(bars[i].y2 + 8);
      expect(w.base).toBeLessThanOrEqual(plot.y + plot.h);
    }
  });
  it('are left of the end of a negative bar, clear of the category names', () => {
    const { words, bars, plot } = drawn('bar', [{ ys: [21, -20, -7], labels: true }], cats);
    expect(word(words, '21').left).toBeGreaterThan(bars[0].x2);
    const w = words.filter((x) => x.t === '-20' && x.base < plot.y + plot.h)[0];
    expect(w.right).toBeLessThan(bars[1].x1);
    expect(w.left).toBeGreaterThanOrEqual(plot.x);
  });
  it('change sides on a reversed axis', () => {
    const col = drawn('column', [{ ys: [21, -13], labels: true }], ['A', 'B'], { y: { reverse: true } });
    expect(word(col.words, '21').base).toBeGreaterThan(col.bars[0].y2 + 8);
    expect(word(col.words, '-13').base).toBeLessThan(col.bars[1].y1);
    const bar = drawn('bar', [{ ys: [21, -13], labels: true }], ['A', 'B'], { x: { reverse: true } });
    expect(word(bar.words, '21').right).toBeLessThan(bar.bars[0].x1);
    expect(word(bar.words, '-13').left).toBeGreaterThan(bar.bars[1].x2);
  });
  it('stay on the bar where an axis end set by hand leaves no room, not over the category names', () => {
    const col = drawn('column', [{ ys: [21, -13], labels: true }], ['A', 'B'], { y: { min: -13 } });
    expect(col.words.filter((w) => w.t === '-13').every((w) => w.base <= col.plot.y + col.plot.h + 5)).toBe(true);
    const bar = drawn('bar', [{ ys: [21, -13], labels: true }], ['A', 'B'], { x: { min: -13 } });
    expect(bar.words.filter((w) => w.t === '-13' && w.base < bar.plot.y + bar.plot.h).every((w) => w.left >= bar.plot.x)).toBe(true);
  });
  it('leave the axis alone without labels, and leave stacked columns as they were', () => {
    expect(drawn('column', [{ ys: [21, -20] }], ['A', 'B']).words.some((w) => w.t === '-30')).toBe(false);
    const { words, bars } = drawn('column', [{ ys: [21, -13], labels: true }], ['A', 'B'], { stacked: true });
    expect(word(words, '-13').base).toBeLessThan(bars[1].y2);
  });
});

describe('1506 ▸ treemap totals', () => {
  it('are written only in boxes they fit', () => {
    // (one row of boxes the whole height: a wide one, then narrow ones)
    const { words } = drawn('treemap', [{ ys: [900000, 123456.789, 111111.125] }], ['Water', 'THF', 'DMF'], { w: 200, h: 180 });
    word(words, '900000');
    word(words, 'THF');
    expect(words.some((w) => w.t.startsWith('123456') || w.t.startsWith('111111'))).toBe(false);
  });
});

// ---------------------------------------------------------------- Excel files

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const saved = async (wb: Workbook): Promise<Files> => ({ ...unzipSync(await writeXlsx(wb, plain)) });
const reopen = (f: Files) => readXlsx(zipSync(f));
/** Change a part of a file; the change must find something to change. */
const edit = (f: Files, name: string, fn: (t: string) => string) => {
  const was = strFromU8(f[name]), now = fn(was);
  expect(now, `${name} was not changed`).not.toBe(was);
  f[name] = strToU8(now);
};
const put = (s: Sheet, rows: string[][]) => rows.forEach((row, r) => row.forEach((x, c) => { if (x) s.setInput(r, c, x); }));

describe('1506 ▸ a series renamed in Excel', () => {
  const book = (name?: Partial<Series>, kind: ChartKind = 'scatter') => {
    const wb = new Workbook();
    put(wb.sheet, [['Time', 'Run 1', 'Better name'], ['1', '2', ''], ['2', '4', ''], ['3', '6', '']]);
    const c = chartFromRange(wb.sheet, R(0, 0, 3, 1), kind);
    if (kind === 'scatter') c.series[0] = { ...c.series[0], fit: { kind: 'order1' } };
    if (name) { delete c.series[0].name; Object.assign(c.series[0], name); }
    wb.sheet.setCharts([c]);
    return wb;
  };
  const tx = (inner: string) => (t: string) => t.replace(/<c:order val="0"\/>(<c:tx>.*?<\/c:tx>)?/, () => `<c:order val="0"/>${inner}`);
  const ser = async (f: Files) => (await reopen(f)).book.sheet.charts[0].series[0];

  it('shows its new name, typed or a cell, and keeps what only our copy says', async () => {
    const f = await saved(book());
    edit(f, 'xl/charts/chart1.xml', tx('<c:tx><c:v>Fast run</c:v></c:tx>'));
    const s = await ser(f);
    expect(s).toMatchObject({ name: 'Fast run', fit: { kind: 'order1' } });
    expect(s.nameText).toBeUndefined();

    const g = await saved(book());
    edit(g, 'xl/charts/chart1.xml', tx('<c:tx><c:strRef><c:f>Sheet1!$C$1</c:f></c:strRef></c:tx>'));
    expect((await ser(g)).name).toBe('=Sheet1!$C$1');

    const h = await saved(book({ name: 'Old' }));
    edit(h, 'xl/charts/chart1.xml', tx('<c:tx><c:v>=not a cell</c:v></c:tx>'));
    expect(await ser(h)).toMatchObject({ name: '=not a cell', nameText: true });
    // (and once more: saved and opened again it is the same)
    const again = (await reopen(await saved((await reopen(h)).book))).book.sheet.charts[0].series[0];
    expect(again).toMatchObject({ name: '=not a cell', nameText: true, fit: { kind: 'order1' } });
  });
  it('has none when Excel took it away, or named it with nothing', async () => {
    const f = await saved(book());
    edit(f, 'xl/charts/chart1.xml', tx(''));
    expect((await ser(f)).name).toBeUndefined();
    edit(f, 'xl/charts/chart1.xml', tx('<c:tx/>'));
    expect((await ser(f)).name).toBeUndefined();
  });
  it('keeps its name when Excel changed nothing', async () => {
    for (const n of [{}, { name: 'Typed' }, { name: '=text', nameText: true as const }, { name: undefined }]) {
      const wb = book('name' in n ? n : undefined), was = wb.sheet.charts[0].series[0];
      const s = await ser(await saved(wb));
      expect([s.name, s.nameText]).toEqual([was.name, was.nameText]);
    }
  });
  it('to a cell of a sheet whose name differs only by a dollar sign', async () => {
    const wb = new Workbook(['Sheet1', 'Runs', 'Run$s']);
    wb.edit('t', () => { [['x', 'A'], ['1', '2'], ['2', '4']].forEach((r, i) => r.forEach((v, j) => wb.sheets[0].setInput(i, j, v))); for (const s of wb.sheets.slice(1)) s.setInput(0, 0, 'Name'); });
    const c = chartFromRange(wb.sheets[0], { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column');
    wb.edit('t', () => wb.sheets[0].setCharts([{ ...c, series: c.series.map((s) => ({ ...s, name: '=Runs!$A$1' })) }]));
    const f = await saved(wb);
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/<c:f>'?Runs'?!\$A\$1<\/c:f>/, "<c:f>'Run$$s'!$$A$$1</c:f>"));
    expect((await reopen(f)).book.sheets[0].charts[0].series[0].name).toContain('Run$s');
  });

  it('is renamed in a histogram and in a chart Excel shows as bars', async () => {
    const f = await saved(book({ name: 'Old' }, 'histogram'));
    const part = Object.keys(f).find((k) => /charts\/chartEx1\.xml$/.test(k))!;
    edit(f, part, (t) => t.replace('<cx:v>Old</cx:v>', '<cx:v>New</cx:v>'));
    expect(await ser(f)).toMatchObject({ name: 'New' });
    const g = await saved(book({ name: 'Old' }, 'treemap'));
    edit(g, 'xl/charts/chart1.xml', (t) => t.replace('<c:v>Old</c:v>', '<c:v>New</c:v>'));
    const back = (await reopen(g)).book.sheet.charts[0];
    expect([back.kind, back.series[0].name]).toEqual(['treemap', 'New']);
  });
});

describe('1527 ▸ tables and merged cells', () => {
  vi.setConfig({ testTimeout: 60000 });
  beforeEach(() => { stubBrowser(); asked.answer = null; });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  // the commands that menus and keys reach, which the classes keep to themselves
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const priv = (m: unknown): any => m;
  const ROWS = [['Run', 'Yield', 'Note'], ['a', '40', 'x'], ['b', '65', ''], ['c', '92', 'z']];
  const sheetXml = async (wb: Workbook) => strFromU8((await saved(wb))['xl/worksheets/sheet1.xml']);

  it('Format as Table unmerges the cells in it, in the same step, and leaves the others merged', async () => {
    for (const header of ['true', 'false']) {
      const { mode, wb, flashes } = rig();
      const s = wb.sheet;
      wb.edit('Type', () => { put(s, ROWS); s.merge(R(2, 1, 2, 2)); s.merge(R(8, 0, 8, 1)); });
      asked.answer = { range: 'A1:C4', header };
      mode.view.selectCell(1, 0);
      await priv(mode).formatting.formatAsTable('TableStyleMedium2');
      expect(s.tables).toHaveLength(1);
      const down = header === 'true' ? 0 : 1;
      expect(s.merges).toEqual([R(8 + down, 0, 8 + down, 1)]);
      expect(flashes.at(-1)).toMatch(/unmerged/);
      expect(await sheetXml(wb)).toContain('<mergeCells count="1">');
      wb.undo();
      expect([s.tables.length, s.merges.length]).toEqual([0, 2]);
      wb.redo();
      expect([s.tables.length, s.merges.length]).toEqual([1, 1]);
    }
  });
  it('Merge and Center is refused where it touches a table, and works beside it', () => {
    const { mode, wb, flashes } = rig();
    const s = wb.sheet;
    wb.edit('Table', () => { put(s, ROWS); s.setTables([newTable(R(0, 0, 3, 2), [])]); });
    const merge = (r1: number, c1: number, r2: number, c2: number) => { mode.view.select(R(r1, c1, r2, c2)); priv(mode).mergeCells(); };
    merge(3, 1, 4, 1);
    expect(s.merges).toEqual([]);
    expect(s.value(3, 1)).toBe(92);
    expect(flashes.at(-1)).toMatch(/table can't be merged/);
    merge(4, 0, 4, 1);
    expect(s.merges).toEqual([R(4, 0, 4, 1)]);
  });
  it('a table that grows by a data column moves merged cells beside it along', () => {
    const { mode, wb } = rig();
    const s = wb.sheet;
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Name');
      for (const r of [1, 2]) s.setCompound(r, 0, { cid: 702, name: 'Ethanol', fields: { Name: 'Ethanol', Formula: 'C2H6O' } });
      s.setTables([newTable(R(0, 0, 2, 0), [])]);
      s.merge(R(1, 1, 2, 2));
    });
    mode.view.selectCell(1, 0);
    priv(mode).compounds.insertData('Formula');
    expect(s.tables[0].range).toEqual(R(0, 0, 2, 1));
    expect(s.merges).toEqual([R(1, 2, 2, 3)]);
  });
  it('query results are refused over merged cells, and put-in or deleted rows never bring the two together', () => {
    const wb = new Workbook(), s = wb.sheet;
    s.merge(R(5, 0, 6, 1));
    expect(loadProblem(s, R(0, 0, 5, 1), null)).toMatch(/merged cells/);
    writeResult(s, { row: 0, col: 0 }, { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 1], ['b', 2]] }, null, { id: 1, name: 'Q', source: { kind: 'text', file: 'q.csv', delimiter: 'auto' }, steps: [], table: null } as Query);
    const apart = () => { const t = s.tables[0].range; return s.merges.every((m) => m.r1 > t.r2 || m.r2 < t.r1); };
    s.deleteRows(2, 4); expect(apart()).toBe(true);
    s.insertRows(1, 3); expect(apart()).toBe(true);
    s.deleteRows(1, 4); expect(apart()).toBe(true);
  });
  it('a workbook with both is saved with the table and without the merged cells in it', async () => {
    const wb = new Workbook(), s = wb.sheet;
    put(s, ROWS);
    s.setMerges([R(2, 1, 2, 2), R(8, 0, 8, 1)]);
    s.setTables([newTable(R(0, 0, 3, 2), [])]);
    const x = await sheetXml(wb);
    expect(x).toContain('<mergeCells count="1"><mergeCell ref="A9:B9"/></mergeCells>');
    expect(x).toContain('<tablePart ');
  });
  it('a file with both, as saved here before, opens with the table, says so, and saves clean', async () => {
    const wb = new Workbook(), s = wb.sheet;
    put(s, ROWS);
    s.setMerges([R(8, 0, 8, 1)]);
    s.setTables([newTable(R(0, 0, 3, 2), [])]);
    const f = await saved(wb);
    const clean = await reopen(f);
    expect(clean.warnings.join(' ')).not.toMatch(/merged/);
    expect(clean.book.sheet.merges).toEqual([R(8, 0, 8, 1)]);
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace('<mergeCells count="1">', '<mergeCells count="4"><mergeCell ref="B3:C3"/><mergeCell ref="nonsense"/><mergeCell/>'));
    const got = await reopen(f);
    expect(got.book.sheet.tables).toHaveLength(1);
    expect(got.book.sheet.merges).toEqual([R(8, 0, 8, 1)]);
    expect(got.warnings.join(' ')).toMatch(/merged cells in tables/);
    expect(await sheetXml(got.book)).not.toContain('B3:C3');
  });
});
