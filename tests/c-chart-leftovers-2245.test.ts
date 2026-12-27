// @vitest-environment jsdom
//
// Small chart faults: which side the axes of a reversed chart are at in a saved file, the hidden categories of a second axis,
// trendlines that can't be shown, and a dashboard chart's title from a heading with a formula. The numbers are made up.
import { describe, expect, it } from 'vitest';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import type { Chart, ChartAxis, SeriesData } from '../src/sheet/chart';
import { chartOfColumns, resolveSource } from '../src/sheet/dashboard';
import { Workbook } from '../src/sheet/workbook';

const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
const at = { row: 0, col: 0, dx: 0, dy: 0 };
const xmlOf = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const data: SeriesData[] = [0, 1].map((i) => ({ name: `s${i}`, xs: [1, 2], ys: [3, 4], cats: ['a', 'b'] }) as SeriesData);
const chartOf = (kind: Chart['kind'], x: ChartAxis, y: ChartAxis, more: Partial<Chart> = {}, second = false): Chart => ({
  id: 1, kind, at, w: 400, h: 300, legend: 'none', x, y, ...more,
  series: [0, 1].map((i) => ({ name: `s${i}`, x: '=Data!$A$1:$A$2', y: '=Data!$B$1:$B$2', ...(kind === 'combo' ? { as: i ? 'line' : 'column', secondary: second || i > 0 } : {}) })),
} as Chart);
/** What the file says of each axis: its number, the way it runs, where its labels are and where it crosses the other one. */
const axes = (c: Chart) => [...xmlOf(chartXml(c, data)).querySelectorAll('catAx, valAx')].map((a) => ['axId', 'orientation', 'tickLblPos', 'crosses'].map((n) => a.querySelector(n)!.getAttribute('val')).join(' '));

// (c:orientation maxMin puts an axis's start at the far side, where the other axis crosses it, and c:tickLblPos high puts that
// one's labels at the other end: ECMA-376 Part 1, 21.2.2.130 orientation, 21.2.3.47 ST_TickLblPos)
describe('the axes of a chart with Reverse on, in a file', () => {
  it.each(['column', 'line', 'area'] as const)('keep their labels at the left and below in a %s chart', (kind) => {
    expect(axes(chartOf(kind, {}, {}))).toEqual(['101 minMax nextTo autoZero', '102 minMax nextTo autoZero']);
    expect(axes(chartOf(kind, { reverse: true }, {}))).toEqual(['101 maxMin nextTo autoZero', '102 minMax nextTo max']);
    expect(axes(chartOf(kind, {}, { reverse: true }))).toEqual(['101 minMax high autoZero', '102 maxMin nextTo autoZero']);
  });
  it('and in a bar chart, whose categories are at its left, and a scatter chart', () => {
    expect(axes(chartOf('bar', {}, { reverse: true }))).toEqual(['101 maxMin nextTo autoZero', '102 minMax nextTo max']);
    expect(axes(chartOf('bar', { reverse: true }, {}))).toEqual(['101 minMax high autoZero', '102 maxMin nextTo autoZero']);
    expect(axes(chartOf('scatter', {}, {}))).toEqual(['101 minMax low autoZero', '102 minMax nextTo autoZero']);
    expect(axes(chartOf('scatter', { reverse: true }, { reverse: true }))).toEqual(['101 maxMin high max', '102 maxMin nextTo max']);
  });
  it('and both sets of categories of a combo chart run the same way, the second values at the right', () => {
    const c = chartOf('combo', { reverse: true }, { title: 'First' }, { y2: { title: 'Second' } });
    expect(axes(c)).toEqual(['101 maxMin nextTo autoZero', '102 minMax nextTo max', '103 maxMin nextTo autoZero', '104 minMax nextTo autoZero']);
    expect(axes(chartOf('combo', {}, {}))).toEqual(['101 minMax nextTo autoZero', '102 minMax nextTo autoZero', '103 minMax nextTo autoZero', '104 minMax nextTo max']);
    for (const second of [false, true]) {
      const back = readChartXml(xmlOf(chartXml({ ...c, ...chartOf('combo', c.x, c.y, { y2: c.y2 }, second) }, data)), at, 400, 300, 1)!.chart;
      expect([back.kind, back.x.reverse, back.y2?.title, ...back.series.map((s, i) => s.secondary ?? i > 0)]).toEqual(['combo', true, 'Second', second, true]);
    }
  });
});

describe('a chart of a file made in Excel', () => {
  const group = (tag: string, i: number, ids: [number, number], more = '') => `<c:${tag}>${tag === 'barChart' ? '<c:barDir val="col"/>' : ''}<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${more}<c:val><c:numRef><c:f>Data!$B$1:$B$2</c:f></c:numRef></c:val></c:ser>${ids.map((n) => `<c:axId val="${n}"/>`).join('')}</c:${tag}>`;
  const axis = (tag: string, id: number, other: number, pos: string, back: boolean, crosses: string, title = '') => `<c:${tag}><c:axId val="${id}"/><c:scaling><c:orientation val="${back ? 'maxMin' : 'minMax'}"/></c:scaling><c:axPos val="${pos}"/>${title ? `<c:title><c:tx><c:rich><a:p xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:r><a:t>${title}</a:t></a:r></a:p></c:rich></c:tx></c:title>` : ''}<c:crossAx val="${other}"/><c:crosses val="${crosses}"/></c:${tag}>`;
  const read = (plot: string) => readChartXml(xmlOf(`<c:chartSpace ${C}><c:chart><c:plotArea>${plot}</c:plotArea></c:chart></c:chartSpace>`), at, 400, 300, 1)!;

  it('with reversed categories has its columns and lines on the first axis, which is at the right there', () => {
    const { chart } = read(group('barChart', 0, [1, 2]) + group('lineChart', 1, [1, 2]) + axis('catAx', 1, 2, 'b', true, 'autoZero') + axis('valAx', 2, 1, 'r', false, 'autoZero', 'Yield'));
    expect([chart.kind, chart.y.title, chart.y2?.title]).toEqual(['combo', 'Yield', undefined]);
    expect(chart.series.map((s, i) => s.secondary ?? i > 0)).toEqual([false, false]);
  });
  it('and a second axis is still the second', () => {
    const { chart } = read(group('barChart', 0, [1, 2]) + group('lineChart', 1, [3, 4]) + axis('catAx', 1, 2, 'b', true, 'autoZero') + axis('valAx', 2, 1, 'r', false, 'autoZero', 'Yield') + axis('valAx', 4, 3, 'r', false, 'max', 'ee') + axis('catAx', 3, 4, 'b', false, 'autoZero'));
    expect([chart.y.title, chart.y2?.title]).toEqual(['Yield', 'ee']);
    expect(chart.series.map((s, i) => s.secondary ?? i > 0)).toEqual([false, true]);
  });
  it('and in any order in the file, or with an only axis moved to the right', () => {
    const first = axis('catAx', 1, 2, 'b', true, 'autoZero') + axis('valAx', 2, 1, 'r', false, 'autoZero', 'Yield'), second = axis('valAx', 4, 3, 'r', false, 'max', 'ee') + axis('catAx', 3, 4, 'b', false, 'autoZero');
    const groups = group('barChart', 0, [1, 2]) + group('lineChart', 1, [3, 4]);
    expect(read(groups + second + first).chart.series.map((s, i) => s.secondary ?? i > 0)).toEqual([false, true]);
    // (a second axis at the start of its own categories, at the left, as the file has them)
    const left = axis('catAx', 3, 4, 'b', false, 'autoZero') + axis('valAx', 4, 3, 'l', false, 'autoZero', 'ee');
    expect([read(groups + first + left).chart.y.title, read(groups + first + left).chart.y2?.title]).toEqual(['ee', 'Yield']);
    const only = read(group('barChart', 0, [1, 2]) + group('lineChart', 1, [1, 2]) + axis('catAx', 1, 2, 'b', false, 'autoZero') + axis('valAx', 2, 1, 'r', false, 'max', 'Yield')).chart;
    expect([only.y.title, ...only.series.map((s, i) => s.secondary ?? i > 0)]).toEqual(['Yield', false, false]);
  });
  it('or saved by Chemweave before keeps its second axis, and one that crosses at a value is where the file says', () => {
    // (as chartXml wrote them: the second axis, 104, at c:crosses max of its reversed categories)
    const second = axis('catAx', 103, 104, 'b', true, 'autoZero') + axis('valAx', 104, 103, 'r', false, 'max', 'ee');
    const one = read(group('barChart', 0, [103, 104]) + second).chart;
    expect([one.kind, one.y2?.title, one.series[0].secondary]).toEqual(['combo', 'ee', true]);
    const both = read(group('barChart', 0, [103, 104]) + group('lineChart', 1, [103, 104]) + second).chart;
    expect([both.kind, both.y2?.title, ...both.series.map((s, i) => s.secondary ?? i > 0)]).toEqual(['combo', 'ee', true, true]);
    const at0 = (x: string) => x.replace('<c:crosses val="autoZero"/></c:valAx>', '<c:crossesAt val="3"/></c:valAx>');
    const { chart } = read(group('barChart', 0, [1, 2]) + group('lineChart', 1, [3, 4]) + axis('catAx', 1, 2, 'b', true, 'autoZero') + at0(axis('valAx', 2, 1, 'l', false, 'autoZero', 'Yield')) + axis('valAx', 4, 3, 'r', false, 'max', 'ee') + axis('catAx', 3, 4, 'b', false, 'autoZero'));
    expect([chart.y.title, chart.y2?.title]).toEqual(['Yield', 'ee']);
  });
  it('says which trendlines are left out', () => {
    // (c:trendlineType movingAvg, and more than one c:trendline in a series: ECMA-376 Part 1, 21.2.3.51 and 21.2.2.211)
    const line = (type: string) => `<c:trendline><c:trendlineType val="${type}"/></c:trendline>`;
    const lost = (...types: string[]) => read(group('lineChart', 0, [1, 2], types.map(line).join('')) + axis('catAx', 1, 2, 'b', false, 'autoZero') + axis('valAx', 2, 1, 'l', false, 'autoZero')).lost ?? [];
    expect(lost('linear')).toEqual([]);
    expect(lost('movingAvg')).toEqual(['moving average trendlines']);
    expect(lost('linear', 'exp')).toEqual(['trendlines after the first one of a series']);
  });
});

describe('a dashboard chart\'s title', () => {
  it('has the formula of its heading as the cell shows it', () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      ['Run', 'H2O (mL)', 'k_obs'].forEach((t, c) => wb.sheet.setCell(0, c, { input: t, ...(c === 1 ? { style: { chem: true } } : {}) }));
      [['1', '2', '3'], ['2', '4', '5']].forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r + 1, c, t)));
    });
    const res = resolveSource(wb, { range: 'Data!A1:C3' })!;
    expect(chartOfColumns(res, 'column', 'Run', ['H2O (mL)'], 1).title).toBe('H_{2}O (mL)');
    expect(chartOfColumns(res, 'column', 'Run', ['k_obs'], 1).title).toBe('k_obs');
    const xy = chartOfColumns(res, 'scatter', 'H2O (mL)', ['k_obs'], 1);
    expect([xy.x.title, xy.y.title]).toEqual(['H_{2}O (mL)', 'k_obs']);
  });
});
