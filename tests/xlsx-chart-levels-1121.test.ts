// @vitest-environment jsdom
//
// Category labels in several levels (c:multiLvlStrRef, ECMA-376 part 1, 21.2.2.115 and 21.2.2.116):
// the outer levels (groups such as the metal of a catalyst) stay with the chart, are drawn under the
// categories and are saved back as a multi-level reference, not only the innermost level (#1121).
// Files are built here.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { chartData, type Chart } from '../src/sheet/chart';
import { readChartXml } from '../src/io/xlsx-chart';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const CHART = 'xl/charts/chart1.xml';

/** Metal in A2:A5 (outer level, given where each group starts), solvent in B2:B5 (inner level), a number in C2:C5. */
function book(): Workbook {
  const wb = new Workbook(['Data']);
  const s = wb.sheet;
  wb.edit('x', () => {
    [['Metal', 'Solvent', 'Runs'], ['Pd', 'THF', '1'], ['', 'Toluene', '2'], ['Ni', 'THF', '3'], ['', 'Toluene', '4']]
      .forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); }));
    const c: Chart = {
      id: 1, kind: 'column', at: { row: 0, col: 4, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ name: 'Runs', x: '=Data!$B$2:$B$5', xLevels: '=Data!$A$2:$B$5', y: '=Data!$C$2:$C$5' }],
    } as Chart;
    s.setCharts([c]);
  });
  return wb;
}

describe('chart category labels in several levels (#1121)', () => {
  it('reads the outer level of a two-level category axis for the chart', () => {
    const wb = book();
    const d = chartData(wb, wb.sheet, wb.sheet.charts[0]);
    expect(d[0].cats).toEqual(['THF', 'Toluene', 'THF', 'Toluene']);
    expect(d[0].levels).toEqual([['Pd', '', 'Ni', '']]);
  });

  it('drops the outer levels once the categories are changed by hand', () => {
    const wb = book();
    const c = wb.sheet.charts[0];
    const d = chartData(wb, wb.sheet, { ...c, series: [{ ...c.series[0], x: '=Data!$A$2:$A$5' }] });
    expect(d[0].levels).toBeUndefined();
  });

  it('takes an outer level added or taken away in Excel as Excel\'s edit, not our copy\'s chart (#1121 review)', async () => {
    const { sameChartData } = await import('../src/sheet/chart');
    const c = book().sheet.charts[0];
    const flat = { ...c, series: [{ ...c.series[0], xLevels: undefined }] };
    expect(sameChartData(c, c)).toBe(true);
    expect(sameChartData(c, flat)).toBe(false);
    // (levels no longer in use, the categories changed by hand to another column: the same as none)
    const moved = { ...c, series: [{ ...c.series[0], x: '=Data!$A$2:$A$5' }] };
    expect(sameChartData(moved, { ...moved, series: [{ ...moved.series[0], xLevels: undefined }] })).toBe(true);
  });

  it('saves a two-level category axis to Excel as a multi-level reference and reads it back', async () => {
    const f: Files = unzipSync(await writeXlsx(book(), pictures));
    const xml = strFromU8(f[CHART]);
    expect(xml).toContain('<c:multiLvlStrRef><c:f>Data!$A$2:$B$5</c:f>');
    // (the innermost level first, every point; the outer level only where its groups start)
    expect(xml).toMatch(/<c:multiLvlStrCache><c:ptCount val="4"\/><c:lvl><c:pt idx="0"><c:v>THF<\/c:v><\/c:pt>.*?<\/c:lvl><c:lvl><c:pt idx="0"><c:v>Pd<\/c:v><\/c:pt><c:pt idx="2"><c:v>Ni<\/c:v><\/c:pt><\/c:lvl><\/c:multiLvlStrCache>/);
    // Excel's own chart part, read as a chart made in Excel
    const fromExcel = readChartXml(new DOMParser().parseFromString(xml, 'application/xml'), { row: 0, col: 4, dx: 0, dy: 0 }, 400, 300, 1)!;
    expect(fromExcel.chart.series[0].x).toBe('=Data!$B$2:$B$5');
    expect(fromExcel.chart.series[0].xLevels).toBe('=Data!$A$2:$B$5');
    // and the whole workbook opened again
    const back = (await readXlsx(zipSync(f))).book;
    const s = back.sheets[0];
    expect(s.charts[0].series[0].xLevels).toBe('=Data!$A$2:$B$5');
    expect(chartData(back, s, s.charts[0])[0].levels).toEqual([['Pd', '', 'Ni', '']]);
    // saved again, still with both levels
    expect(strFromU8(unzipSync(await writeXlsx(back, pictures))[CHART])).toContain('<c:multiLvlStrRef><c:f>Data!$A$2:$B$5</c:f>');
  });

  it('keeps the outer level of a Word or PowerPoint chart\'s categories', async () => {
    const { PackageReader } = await import('../src/io/ooxml');
    const { readChart } = await import('../src/io/office-chart');
    const { boxData } = await import('../src/sheet/chart-box');
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
    const chart = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
      `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Runs</c:v></c:tx>` +
      `<c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$2:$B$5</c:f><c:multiLvlStrCache><c:ptCount val="4"/>` +
      `<c:lvl>${pt(0, 'THF')}${pt(1, 'Toluene')}${pt(2, 'THF')}${pt(3, 'Toluene')}</c:lvl><c:lvl>${pt(0, 'Pd')}${pt(2, 'Ni')}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>` +
      `<c:val><c:numRef><c:f>Sheet1!$C$2:$C$5</c:f><c:numCache><c:ptCount val="4"/>${pt(0, '1')}${pt(1, '2')}${pt(2, '3')}${pt(3, '4')}</c:numCache></c:numRef></c:val></c:ser>` +
      `<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
    const got = readChart(new PackageReader(zipSync({ 'word/charts/chart1.xml': strToU8(chart) })), 'word/charts/chart1.xml', 400, 300);
    expect(got!.box.chart.series[0].xLevels).toBe('=Sheet1!$A$2:$B$5');
    expect(boxData(got!.box)[0].levels).toEqual([['Pd', '', 'Ni', '']]);
  });
});

describe('a chart draws the outer level of its categories (#1121)', () => {
  it('draws each outer group\'s label once, below the categories and between its own', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const texts: { s: string; x: number; y: number }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 })
        : k === 'fillText' ? (s: string, x: number, y: number) => { texts.push({ s, x, y }); }
        : k in o ? o[k as string] : () => undefined),
      set: (o, k, v) => { o[k as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const wb = book();
    const c = wb.sheet.charts[0];
    drawChart(ctx, c, chartData(wb, wb.sheet, c), 400, 300);
    const pd = texts.filter((t) => t.s === 'Pd'), ni = texts.filter((t) => t.s === 'Ni');
    expect(pd).toHaveLength(1);
    expect(ni).toHaveLength(1);
    const inner = texts.filter((t) => t.s === 'THF' || t.s === 'Toluene');
    expect(inner).toHaveLength(4);
    // under the solvents, centered on its own two
    expect(pd[0].y).toBeGreaterThan(inner[0].y);
    // (each label written from its left end: its middle is half its width, 5 a letter here, further on)
    const mid = (t: { s: string; x: number }) => t.x + t.s.length * 2.5;
    expect(mid(pd[0])).toBeCloseTo((mid(inner[0]) + mid(inner[1])) / 2, 5);
    expect(mid(ni[0])).toBeCloseTo((mid(inner[2]) + mid(inner[3])) / 2, 5);
  });

  it('puts the X axis title below the outer groups when the legend is at the bottom, and thins crowded groups (#1121 review)', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const texts: { s: string; x: number; y: number }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 })
        : k === 'fillText' ? (s: string, x: number, y: number) => { texts.push({ s, x, y }); }
        : k in o ? o[k as string] : () => undefined),
      set: (o, k, v) => { o[k as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const wb = book();
    const c = { ...wb.sheet.charts[0], legend: 'bottom', x: { title: 'Solvent' } } as Chart;
    drawChart(ctx, c, chartData(wb, wb.sheet, c), 400, 300);
    const title = texts.find((t) => t.s === 'Solvent')!, pd = texts.find((t) => t.s === 'Pd')!;
    // (a line of the title's 12 px text below the groups, not on them)
    expect(title.y).toBeGreaterThanOrEqual(pd.y + 12);
    // forty one-category groups with long names on a narrow chart: not every one is written over the others
    texts.length = 0;
    const d = chartData(wb, wb.sheet, wb.sheet.charts[0]);
    const n = 40;
    const many = [{ ...d[0], cats: Array.from({ length: n }, (_, i) => `c${i}`), ys: Array.from({ length: n }, () => 1), xs: Array.from({ length: n }, (_, i) => i + 1), levels: [Array.from({ length: n }, (_, i) => `Group number ${i}`)] }];
    drawChart(ctx, wb.sheet.charts[0], many, 300, 200);
    const groups = texts.filter((t) => t.s.startsWith('Group number')).sort((a, b) => a.x - b.x);
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.length).toBeLessThan(n);
    for (let i = 1; i < groups.length; i++) expect(groups[i].x).toBeGreaterThanOrEqual(groups[i - 1].x + groups[i - 1].s.length * 5);
  });
});
