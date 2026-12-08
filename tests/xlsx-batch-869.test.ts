// @vitest-environment jsdom
//
// Excel, ODS and XLS batch (4) (coordinators #869): a PivotTable's grid shows the same unique value
// names the file saves ("Sum of Yield2" for a second "Sum of Yield"), as Excel's own grid does.
import { describe, it, expect } from 'vitest';
import { layoutPivot, sourceOf, newPivotId, pivotChartSeries, type PivotTable } from '../src/sheet/pivot';

const RUNS = [
  ['Catalyst', 'Yield'],
  ['Pd', 80],
  ['Ni', 60],
];
const pivot = (over: Partial<PivotTable>): PivotTable => ({
  id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$3', at: { row: 0, col: 4 },
  rows: [], cols: [], values: [], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
});

describe('PivotTable value names in the grid', () => {
  const src = sourceOf(RUNS);
  if (typeof src === 'string') throw new Error(src);

  it('two sums of the same field head their columns as the file names them', () => {
    const pt = pivot({ rows: ['Catalyst'], values: [{ field: 'Yield', fn: 'sum' }, { field: 'Yield', fn: 'sum' }] });
    const rep = layoutPivot(pt, src);
    if (typeof rep === 'string') throw new Error(rep);
    const heads = rep.cells.flat().filter((v) => typeof v === 'string' && v.includes('of Yield'));
    expect(heads).toContain('Sum of Yield');
    expect(heads).toContain('Sum of Yield2');
    expect(rep.valueNames).toEqual(['Sum of Yield', 'Sum of Yield2']);
    const series = pivotChartSeries(rep, pt.at, 'Sheet1', pt);
    expect(series.map((s) => s.name)).toEqual(['Sum of Yield', 'Sum of Yield2']);
  });

  it('a source column already named like a value pushes the value to the next number', () => {
    const s2 = sourceOf([['Catalyst', 'Yield', 'Sum of Yield'], ['Pd', 80, 1]]);
    if (typeof s2 === 'string') throw new Error(s2);
    const rep = layoutPivot(pivot({ rows: ['Catalyst'], values: [{ field: 'Yield', fn: 'sum' }] }), s2);
    if (typeof rep === 'string') throw new Error(rep);
    expect(rep.cells[0]).toEqual(['Row Labels', 'Sum of Yield2']);
  });
});

describe('.xls text split by CONTINUE records (coordinators #869)', () => {
  // BIFF8 records built here ([MS-XLS] 2.4.148 LABEL, 2.4.126 Format, 2.4.353 XF, 2.4.180 Number,
  // 2.4.58 Continue: the part after the break starts with its own flags byte, 2.5.294 XLUnicodeString)
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const CONTINUE = 0x003c;
  async function open(globalsExtra: number[], sheetRecs: number[]) {
    const { readXls } = await import('../src/io/xls');
    const { writeCfb } = await import('../src/io/cfb');
    const sheet = [...BOF(0x0010), ...sheetRecs, ...EOF];
    const globals = (at: number) => [...BOF(0x0005), ...globalsExtra, ...rec(0x0085, [...u32(at), 0, 0, 5, 0, ...latin('Sheet')]), ...EOF];
    const g = globals(globals(0).length);
    return readXls(writeCfb([['Workbook', new Uint8Array([...g, ...sheet])]])).book;
  }

  it('a number format whose text runs on into a CONTINUE record reads whole', async () => {
    // format 164 "0.00" split after "0.", the rest in a CONTINUE with its own flags byte
    const format = [...rec(0x041e, [...u16(164), ...u16(4), 0, ...latin('0.')]), ...rec(CONTINUE, [0, ...latin('00')])];
    const xf = rec(0x00e0, [...u16(0), ...u16(164), ...new Array(16).fill(0)]);
    const num = rec(0x0203, [...u16(0), ...u16(0), ...u16(0), ...[0, 0, 0, 0, 0, 0, 0xf8, 0x3f]]); // 1.5
    const book = await open([...format, ...xf], num);
    expect(book.sheets[0].cell(0, 0)?.style?.numFmt).toBe('0.00');
  });

  it('a 16-bit character cut in two by a CONTINUE record doesn\'t turn its half into a flags byte', async () => {
    // a damaged LABEL: 3 wide characters, the first part ending after "A" and half of "B"
    const label = [...rec(0x0204, [...u16(0), ...u16(0), ...u16(0), ...u16(3), 1, ...latin('A'), 0, ...latin('B')]), ...rec(CONTINUE, [1, ...latin('C'), 0])];
    const book = await open([], label);
    // (the cut character is lost and counted, so the rest is read in step)
    expect(book.sheets[0].value(0, 0)).toBe('AC');
  });
});

describe('Office chart caches in several levels (coordinators #869)', () => {
  it('puts each level of a two-level category cache back in its own column', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const { PackageReader } = await import('../src/io/ooxml');
    const { readChart } = await import('../src/io/office-chart');
    const { boxBook } = await import('../src/sheet/chart-box');
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
    // categories in A2:B5: column A the outer level (Pd for rows 2-3, Ni for 4-5), column B the inner one
    const chart = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
      `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Yield</c:v></c:tx>` +
      `<c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$2:$B$5</c:f><c:multiLvlStrCache><c:ptCount val="4"/>` +
      `<c:lvl>${pt(0, 'THF')}${pt(1, '=Wet')}${pt(2, 'THF')}${pt(3, '12')}</c:lvl><c:lvl>${pt(0, 'Pd')}${pt(2, 'Ni')}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>` +
      `<c:val><c:numRef><c:f>Sheet1!$C$2:$C$5</c:f><c:numCache><c:ptCount val="4"/>${pt(0, '1')}${pt(1, '2')}${pt(2, '3')}${pt(3, '4')}</c:numCache></c:numRef></c:val></c:ser>` +
      `<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
    const got = readChart(new PackageReader(zipSync({ 'word/charts/chart1.xml': strToU8(chart) })), 'word/charts/chart1.xml', 400, 300);
    const s = boxBook(got!.box).wb.sheets[0];
    expect([1, 2, 3, 4].map((r) => [s.value(r, 0), s.value(r, 1), s.value(r, 2)])).toEqual([
      ['Pd', 'THF', 1], [null, '=Wet', 2], ['Ni', 'THF', 3], [null, '12', 4],
    ]);
    // the chart's categories are the innermost level's column
    expect(got!.box.chart.series[0].x).toBe('=Sheet1!$B$2:$B$5');
  });

  it('a reference with an absurd column or many huge caches is cut short, not read on forever', async () => {
    const { cachesOf } = await import('../src/io/office-chart');
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const wrap = (inner: string) => new DOMParser().parseFromString(`<c:chartSpace xmlns:c="${C}">${inner}</c:chartSpace>`, 'application/xml');
    const far = 'A'.repeat(230);
    const hostile = wrap(`<c:multiLvlStrRef><c:f>Sheet1!$${far}$2:$${far}$5</c:f><c:multiLvlStrCache><c:ptCount val="4"/><c:lvl><c:pt idx="0"><c:v>x</c:v></c:pt></c:lvl></c:multiLvlStrCache></c:multiLvlStrRef>`);
    expect(cachesOf(hostile)).toEqual([]);
    const many = wrap(Array.from({ length: 30 }, (_, i) => `<c:numRef><c:f>Sheet1!$A$${i + 1}</c:f><c:numCache><c:ptCount val="100000"/></c:numCache></c:numRef>`).join(''));
    const got = cachesOf(many);
    expect(got.reduce((n, c) => n + c.values.length, 0)).toBeLessThanOrEqual(1_000_000);
    expect(got.length).toBe(10);
  });
});
