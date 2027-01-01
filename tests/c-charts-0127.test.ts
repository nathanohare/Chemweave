// @vitest-environment jsdom
//
// Charts: an axis whose number format is linked to its source (c:numFmt's sourceLinked, ECMA-376 Part 1, 21.2.2) shows the
// format of the cells it charts, also where a Word or PowerPoint file keeps only its cached numbers (c:formatCode).
// 46023 is 2026-01-01 in the 1900 date system (Part 1, 18.17.4.1). The yields are made up.
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { chartData, chartFromRange, type Chart, type ChartKind } from '../src/sheet/chart';
import { groupSeries } from '../src/sheet/dashboard';
import { drawChart, numAxis } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { addChart, readChart } from '../src/io/office-chart';
import { Package, PackageReader } from '../src/io/ooxml';
import { boxData, newChartBox } from '../src/sheet/chart-box';

const wordsOf = (c: Chart, data: ReturnType<typeof chartData>): string[] => { const ctx = new VectorContext(); drawChart(ctx, c, data, 480, 300); return ctx.items.flatMap((it) => (it.kind === 'text' ? [it.text] : [])); };
function charted(rows: string[][], kind: ChartKind, formats: (string | undefined)[], look: (c: Chart) => Chart = (c) => c) {
  const wb = new Workbook(['Sheet1']), s = wb.sheet, r2 = rows.length - 1;
  wb.edit('x', () => rows.forEach((r, i) => r.forEach((t, j) => s.setInput(i, j, t))));
  wb.edit('f', () => formats.forEach((numFmt, c) => numFmt && s.patchStyle({ r1: 1, c1: c, r2, c2: c }, { numFmt })));
  const chart = look(chartFromRange(s, { r1: 0, c1: 0, r2, c2: rows[0].length - 1 }, kind)), data = chartData(wb, s, chart);
  return { chart, data, words: wordsOf(chart, data) };
}
const YIELDS = [['Run', 'Yield'], ['a', '0.52'], ['b', '0.97']];
const DAYS = [['Day', 'Yield'], ['46023', '0.1'], ['46033', '0.5'], ['46043', '0.9']];
const xmlDoc = (x: string): Document => new DOMParser().parseFromString(x, 'application/xml');

describe('a value axis', () => {
  it('shows its numbers in the format of their cells', () => {
    for (const kind of ['column', 'bar', 'line'] as const) expect(charted(YIELDS, kind, [undefined, '0%']).words, kind).toContain('20%');
    const days = charted(DAYS, 'scatter', ['yyyy-mm-dd', '0%']).words;
    expect(days.filter((t) => /^\d{4}-\d\d-\d\d$/.test(t)).length).toBeGreaterThan(2);
    expect(days.some((t) => /^460\d\d$/.test(t))).toBe(false);
    expect(days).toContain('20%');
  });
  it('in a format of the cells only where it rounds none of the axis’s even steps', () => {
    const labels = (lo: number, hi: number, step: number, format: string) => { const x = numAxis(lo, hi, { step }, 'auto', 5, format); return x.ticks.map(x.label); };
    // steps of 2.5, which whole numbers would show as 0, 3, 5, 8, 10
    expect(labels(0, 10, 2.5, '0')).toEqual(['0', '2.5', '5', '7.5', '10']);
    expect(labels(0, 0.1, 0.025, '0%')).toEqual(['0.000', '0.025', '0.050', '0.075', '0.100']);
    expect(labels(-5, 5, 2.5, '#,##0;(#,##0)')).toEqual(['-5', '-2.5', '0', '2.5', '5']);
    expect(labels(0, 10, 2.5, '0.0')).toEqual(['0.0', '2.5', '5.0', '7.5', '10.0']);
    expect(labels(-2000, 2000, 1000, '#,##0;(#,##0)')).toEqual(['(2,000)', '(1,000)', '0', '1,000', '2,000']);
    expect(labels(0, 4000, 1000, '$#,##0')).toEqual(['$0', '$1,000', '$2,000', '$3,000', '$4,000']);
    expect(labels(0, 2, 0.5, '# ?/?').slice(1, 2)[0]).toContain('1/2');
    // (a date's labels have no even steps: months of 28 to 31 days)
    for (const x of labels(46023, 46143, 30, 'd mmm')) expect(x).toMatch(/^\d{1,2} [A-Z][a-z]{2}$/);
  });
  it('keeps a format of its own, General too, and plain numbers where the cells’ format would say two ticks alike', () => {
    const own = (numFmt: string) => charted(YIELDS, 'column', [undefined, '0%'], (c) => ({ ...c, y: { ...c.y, numFmt } }));
    expect(own('0.000').words).toContain('0.200');
    expect(own('General').words).toContain('0.2');
    expect(charted(YIELDS, 'column', [undefined, '0']).words).toContain('0.2');
    const { chart, data } = own('General');
    const back = readChartXml(xmlDoc(chartXml(chart, data)), chart.at, 480, 300, 1)!.chart;
    expect(back.y.numFmt).toBe('General');
    const linked = charted(YIELDS, 'column', [undefined, '0%']), part = chartXml(linked.chart, linked.data);
    expect(part).toContain('<c:formatCode>0%</c:formatCode>');
    expect(readChartXml(xmlDoc(part), chart.at, 480, 300, 1)!.chart.y.numFmt).toBeUndefined();
  });
});

describe('a chart of a Word or PowerPoint file', () => {
  it('shows its axes in the formats the file keeps beside the numbers', async () => {
    const shown = async (kind: ChartKind, more = {}, percent = '0%'): Promise<string[]> => {
      const box = newChartBox(kind), pkg = new Package(), series = [{ x: '=Sheet1!$A$2:$A$4', y: '=Sheet1!$B$2:$B$4', ...more }];
      await addChart(pkg, 'word/document.xml', 'word', 1, { ...box, cells: DAYS, chart: { ...box.chart, series } }, 400, 300);
      const files = unzipSync(pkg.build()), name = Object.keys(files).find((n) => /word\/charts\/chart1\.xml$/.test(n))!;
      const part = strFromU8(files[name]).replace(/(<c:(?:cat|xVal)>.*?<c:formatCode>)General/g, '$1yyyy\\-mm\\-dd').replace(/(<c:(?:val|yVal)>.*?<c:formatCode>)General/g, (_, a: string) => a + percent);
      files[name] = strToU8(part);
      const got = readChart(new PackageReader(zipSync(files)), 'word/charts/chart1.xml', 400, 300)!.box;
      return wordsOf(got.chart, boxData(got));
    };
    for (const kind of ['line', 'scatter'] as const) {
      const words = await shown(kind);
      expect(words, kind).toContain('20%');
      expect(words.some((t) => /^2026-01-\d\d$/.test(t)), kind).toBe(true);
    }
    // (the labels' x values are dates, the y axis is not)
    expect(await shown('scatter', { labels: true, labelX: true }, 'General')).toContain('0.2');
  });
});

describe('a chart whose cells have formats', () => {
  it('goes by the cells before what a file kept, and counts rows in plain numbers', () => {
    const { data } = charted(YIELDS, 'column', ['@', '0.00'], (c) => ({ ...c, series: c.series.map((s) => ({ ...s, sourceY: '0%' })) }));
    expect(data[0].valueFmt).toBe('0.00');
    expect(groupSeries(data, 'column', 'count')[0].valueFmt).toBeUndefined();
    expect(groupSeries(data, 'column', 'average')[0].valueFmt).toBe('0.00');
  });
});

describe('an Excel chart', () => {
  it('says that names in its data labels aren’t shown', () => {
    const { chart, data } = charted(YIELDS, 'pie', []), part = chartXml({ ...chart, series: chart.series.map((s) => ({ ...s, labels: true })) }, data);
    const lost = (x: string) => readChartXml(xmlDoc(x), chart.at, 480, 300, 1)!.lost ?? [];
    expect(lost(part)).toEqual([]);
    expect(lost(part.replace('<c:showCatName val="0"/>', '<c:showCatName val="1"/>'))).toEqual(['category and series names in data labels']);
  });
  it('of stacked columns on the axis numbered 104 stays stacked', () => {
    const { chart, data } = charted([['Run', 'A', 'B'], ['a', '1', '2']], 'column', [], (c) => ({ ...c, stacked: true }));
    const part = chartXml(chart, data), id = /<c:valAx><c:axId val="(\d+)"/.exec(part)![1];
    const right = part.replaceAll(`val="${id}"`, 'val="104"').replace('<c:axPos val="l"/>', '<c:axPos val="r"/>');
    expect(readChartXml(xmlDoc(right), chart.at, 480, 300, 1)!.chart).toMatchObject({ kind: 'column', stacked: true });
  });
});
