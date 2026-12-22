// @vitest-environment jsdom
//
// Low-severity bugs of Excel, old Excel (.xls) and chart files (batch 1444). Every file is built in the test, written by
// Chemweave and then changed the way Excel or another program changes it. Formulas that use chemistry are followed as
// text here: no chemistry value is compared.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { Workbook, type Cell } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { keepFileValues, fileValues } from '../src/io/xlsx-cached';
import { chartXml, readChartExXml, refreshChartCaches } from '../src/io/xlsx-chart';
import { cachesOf } from '../src/io/office-chart';
import { tableXml, dxfXml, readDxfs, readTable } from '../src/io/xlsx-format';
import { chartData, newChartId, type Chart } from '../src/sheet/chart';
import type { ChartBox } from '../src/sheet/chart-box';
import { SPARK_DEFAULTS } from '../src/sheet/sparklines';
import { withSetup } from '../src/sheet/page-setup';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { newCondFormat } from '../src/sheet/conditional';
import { newValidation } from '../src/sheet/validation';
import { newTable } from '../src/sheet/table-styles';
import { chartOfColumns, newDashboard, resolveSource, type ChartTile } from '../src/sheet/dashboard';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { CellError } from '../src/sheet/values';
import { keyOf, rangeName } from '../src/sheet/refs';
import { ownClipText, reviveBlock } from '../src/ui/sheet-mode';
import * as formatUi from '../src/ui/sheet-format-ui';
import { pointerOf } from '../src/io/xlsx-rich';

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name), now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };
const reopen = (f: Files) => readXlsx(zipSync(f));
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const AT = { row: 0, col: 0, dx: 0, dy: 0 };
const chartOf = (c: Partial<Chart>): Chart => ({ id: newChartId(), kind: 'column', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [], ...c }) as Chart;

const colNo = (n: string) => [...n].reduce((v, ch) => v * 26 + ch.charCodeAt(0) - 64, 0);
const colOfNo = (n: number): string => (n > 26 ? colOfNo(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
/** What Excel does to a sheet and to its hidden grid name when a column is put in before column `at` (A is 1). */
function excelPutsInColumn(f: Files, at: number): void {
  const moved = (c: string) => (colNo(c) >= at ? colOfNo(colNo(c) + 1) : c);
  f['xl/worksheets/sheet1.xml'] = strToU8(text(f, 'xl/worksheets/sheet1.xml').replace(/<cols>.*?<\/cols>/, '').replace(/ r="([A-Z]+)(\d+)"/g, (_m, c: string, r: string) => ` r="${moved(c)}${r}"`));
  edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid"[^>]*>)([^<]*)/g, (_m, open: string, g: string) => open + g.replace(/\$([A-Z]+):\$([A-Z]+)/g, (_x, c: string) => `$${moved(c)}:$${moved(c)}`)));
}

/** And when column `at` is taken out. */
function excelTakesOutColumn(f: Files, at: number): void {
  const moved = (c: string) => (colNo(c) > at ? colOfNo(colNo(c) - 1) : c);
  f['xl/worksheets/sheet1.xml'] = strToU8(text(f, 'xl/worksheets/sheet1.xml').replace(/<cols>.*?<\/cols>/, '')
    .replace(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>.*?<\/c>)/g, (m, c: string) => (colNo(c) === at ? '' : m))
    .replace(/ r="([A-Z]+)(\d+)"/g, (_m, c: string, r: string) => ` r="${moved(c)}${r}"`));
  edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid"[^>]*>)([^<]*)/g, (_m, open: string, g: string) => open + g.replace(/\$([A-Z]+):\$([A-Z]+)/g, (_x, c: string) => (colNo(c) === at ? '#REF!' : `$${moved(c)}:$${moved(c)}`))));
}

/** A sheet with SMILES in columns A and C, rows 1 to 6. */
function smilesBook(): Workbook {
  const wb = new Workbook(['Data']);
  wb.build(() => { for (let r = 0; r < 6; r++) for (const c of [0, 2, 3, 5]) wb.sheet.setInput(r, c, 'CCO'); });
  return wb;
}

describe('Excel lows 1444 ▸ a chemistry rule over several blocks of cells, columns moved in Excel', () => {
  // the rule: on B1:B5 and F1:F5, each cell reading the cell to its left (A and E); Excel then puts a column in between
  // E and F, so the second block (now G) reads two columns to its left (E), and the first still one

  it('gives each block of a conditional format the formula its cells have now', async () => {
    const wb = smilesBook();
    wb.build(() => wb.sheet.setCondFormats([newCondFormat([{ r1: 0, c1: 1, r2: 4, c2: 1 }, { r1: 0, c1: 5, r2: 4, c2: 5 }], { kind: 'formula', formula: '=MW(A1)>100', look: { fill: '#ffff00' } })]));
    const f = await saved(wb);
    excelPutsInColumn(f, 6);
    const rules = (await reopen(f)).book.sheet.condFormats;
    expect(rules.map((x) => [x.ranges.map(rangeName).join(' '), x.rule.kind === 'formula' && x.rule.formula])).toEqual([['B1:B5', '=MW(A1)>100'], ['G1:G5', '=MW(E1)>100']]);
    expect(new Set(rules.map((x) => x.id)).size).toBe(2);
  });

  it('keeps one rule whose blocks still read alike, written for the top left of them all', async () => {
    // (F first: the formula is for B1, the first column of the two, whichever block is listed first)
    const wb = smilesBook();
    wb.build(() => wb.sheet.setCondFormats([newCondFormat([{ r1: 0, c1: 5, r2: 4, c2: 5 }, { r1: 0, c1: 1, r2: 4, c2: 1 }], { kind: 'formula', formula: '=MW(A1)>100', look: { fill: '#ffff00' } })]));
    const f = await saved(wb);
    // (before A: every column moves by one)
    excelPutsInColumn(f, 1);
    const rules = (await reopen(f)).book.sheet.condFormats;
    expect(rules.map((x) => [x.ranges.map(rangeName).join(' '), x.rule.kind === 'formula' && x.rule.formula])).toEqual([['G1:G5 C1:C5', '=MW(B1)>100']]);
  });

  it('keeps the other block right when Excel takes the first one\'s column out', async () => {
    const wb = smilesBook();
    wb.build(() => wb.sheet.setCondFormats([newCondFormat([{ r1: 0, c1: 1, r2: 4, c2: 1 }, { r1: 0, c1: 5, r2: 4, c2: 5 }], { kind: 'formula', formula: '=MW(A1)>100', look: { fill: '#ffff00' } })]));
    const f = await saved(wb);
    excelTakesOutColumn(f, 2);
    const rules = (await reopen(f)).book.sheet.condFormats;
    // (F1:F5 is E1:E5 now, and the column its cells read, E, is D)
    expect(rules.map((x) => [x.ranges.map(rangeName).join(' '), x.rule.kind === 'formula' && x.rule.formula])).toEqual([['E1:E5', '=MW(D1)>100']]);
  });

  it('gives each block of a data validation rule the formula its cells have now', async () => {
    const wb = smilesBook();
    wb.build(() => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 1, r2: 4, c2: 1 }, { r1: 0, c1: 5, r2: 4, c2: 5 }], { kind: 'custom', value1: '=MW(A1)>100' })]));
    const f = await saved(wb);
    excelPutsInColumn(f, 6);
    const rules = (await reopen(f)).book.sheet.validations;
    expect(rules.map((x) => [x.ranges.map(rangeName).join(' '), x.value1])).toEqual([['B1:B5', '=MW(A1)>100'], ['G1:G5', '=MW(E1)>100']]);
    expect(new Set(rules.map((x) => x.id)).size).toBe(2);
  });

  // 230 single cells, in columns B and F by turns, each reading the cell to its left: after the column put in, the ones
  // in B still read one column to the left and the ones now in G two. (Two columns left of B is off the sheet, so the
  // second kind can't be said for the first cell of them all.)
  const turns = Array.from({ length: 230 }, (_, r) => ({ r1: r, c1: r % 2 ? 5 : 1, r2: r, c2: r % 2 ? 5 : 1 }));

  it('makes two conditional formats of 230 single cells that read two ways, not one for each cell', async () => {
    const wb = smilesBook();
    const fill = (value: number) => newCondFormat([{ r1: 0, c1: 3, r2: 4, c2: 3 }], { kind: 'cells', op: 'gt', value, look: { fill: '#00ff00' } });
    wb.build(() => wb.sheet.setCondFormats([fill(1), newCondFormat(turns, { kind: 'formula', formula: '=MW(A1)>100', look: { fill: '#ffff00' } }), fill(2)]));
    const f = await saved(wb);
    excelPutsInColumn(f, 6);
    const rules = (await reopen(f)).book.sheet.condFormats;
    // (and in their place among the others)
    expect(rules.map((x) => (x.rule.kind === 'formula' ? [x.ranges.length, x.rule.formula] : x.rule.kind === 'cells' ? x.rule.value : null))).toEqual([1, [115, '=MW(A1)>100'], [115, '=MW(E2)>100'], 2]);
  });

  it('makes two data validation rules of them', async () => {
    const wb = smilesBook();
    wb.build(() => wb.sheet.setValidations([newValidation(turns, { kind: 'custom', value1: '=MW(A1)>100' })]));
    const f = await saved(wb);
    excelPutsInColumn(f, 6);
    expect((await reopen(f)).book.sheet.validations.map((x) => [x.ranges.length, x.value1])).toEqual([[115, '=MW(A1)>100'], [115, '=MW(E2)>100']]);
  });
});

describe('Excel lows 1444 ▸ a box and whisker chart with labels in two levels', () => {
  // [MS-ODRAWXML] CT_StringDimension: a cx:lvl for each level, the innermost first
  const book = () => {
    const wb = new Workbook(['Data']);
    wb.build(() => [['Pd', 'dry', 1], ['', 'wet', 2], ['Ni', 'dry', 3], ['', 'wet', 5]].forEach((row, r) => row.forEach((v, c) => wb.sheet.setInput(r, c, String(v)))));
    return wb;
  };
  const box = () => chartOf({ kind: 'box', series: [{ y: '=Data!$C$1:$C$4', x: '=Data!$B$1:$B$4', xLevels: '=Data!$A$1:$B$4' }] });

  it('is written with both levels, and read back with them', () => {
    const wb = book(), ch = box();
    const xml = chartXml(ch, chartData(wb, wb.sheet, ch));
    expect(xml).toContain('<cx:strDim type="cat"><cx:f>Data!$A$1:$B$4</cx:f><cx:lvl ptCount="4"><cx:pt idx="0">dry</cx:pt><cx:pt idx="1">wet</cx:pt><cx:pt idx="2">dry</cx:pt><cx:pt idx="3">wet</cx:pt></cx:lvl><cx:lvl ptCount="4"><cx:pt idx="0">Pd</cx:pt><cx:pt idx="2">Ni</cx:pt></cx:lvl></cx:strDim>');
    const back = readChartExXml(parse(xml), AT, 400, 300, 1)!.chart.series[0];
    expect(back.x?.replace(/\$/g, '')).toBe('=Data!B1:B4');
    expect(back.xLevels?.replace(/\$/g, '')).toBe('=Data!A1:B4');
  });

  it('makes a box for each group\'s label, not one for equal labels in different groups', () => {
    const wb = book(), ch = box();
    const g = new VectorContext();
    drawChart(g as never, ch, chartData(wb, wb.sheet, ch), 400, 300);
    const svg = JSON.stringify(g);
    for (const t of ['Pd dry', 'Pd wet', 'Ni dry', 'Ni wet']) expect(svg).toContain(t);
    // (and four boxes, each a filled block: with the labels of one level, two)
    const boxesOf = (c: Chart) => {
      const seen = new VectorContext(), rects: number[] = [];
      const fill = seen.fillRect.bind(seen);
      seen.fillRect = (x: number, y: number, w: number, h: number) => { if (String(seen.fillStyle).startsWith('rgba(18, 52, 86')) rects.push(x); fill(x, y, w, h); };
      drawChart(seen as never, { ...c, series: c.series.map((s) => ({ ...s, color: '#123456' })) }, chartData(wb, wb.sheet, { ...c, series: c.series.map((s) => ({ ...s, color: '#123456' })) }), 400, 300);
      return new Set(rects).size;
    };
    expect(boxesOf(ch)).toBe(4);
    expect(boxesOf(chartOf({ kind: 'box', series: [{ y: '=Data!$C$1:$C$4', x: '=Data!$B$1:$B$4' }] }))).toBe(2);
  });

  /** The outer level taken away in Office: the labels are the inner column alone. */
  const oneLevel = (xml: string) => xml.replace(/(<cx:strDim type="cat"><cx:f>)[^<]*(<\/cx:f><cx:lvl .*?<\/cx:lvl>)<cx:lvl .*?<\/cx:lvl>/g, (_m, a: string, b: string) => `${a}${xml.includes('Data!') ? 'Data' : 'Sheet1'}!$B$1:$B$4${b}`);

  it('loses the outer level when it was taken away in Excel, and keeps it in a file saved before levels were written', async () => {
    const wb = book();
    wb.build(() => wb.sheet.setCharts([box()]));
    const f = await saved(wb);
    const levels = async () => (await reopen(f)).book.sheet.charts[0].series[0].xLevels;
    expect((await levels())?.replace(/\$/g, '')).toBe('=Data!A1:B4');
    edit(f, 'xl/charts/chartEx1.xml', oneLevel);
    expect(await levels()).toBeUndefined();
    const part = Object.keys(f).find((k) => k.startsWith('customXml/') && text(f, k).includes('boxLevels'))!;
    edit(f, part, (t) => t.replace(/,(&quot;|")boxLevels\1:\[\d+\]/, ''));
    expect((await levels())?.replace(/\$/g, '')).toBe('=Data!A1:B4');
  });

  it('loses the outer level when it was taken away in PowerPoint', async () => {
    const own: ChartBox = { chart: chartOf({ kind: 'box', series: [{ y: '=Sheet1!$C$1:$C$4', x: '=Sheet1!$B$1:$B$4', xLevels: '=Sheet1!$A$1:$B$4' }] }), cells: [['Pd', 'dry', '1'], ['', 'wet', '2'], ['Ni', 'dry', '3'], ['', 'wet', '5']] };
    const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 100, y1: 80, x2: 460, y2: 296, src: 'data:image/png;base64,AAAA', chart: own }));
    const f: Files = {};
    for (const [k, v] of Object.entries(unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, { picture: async () => null, svgToPng: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]) })))) f[k] = copyOf(v);
    const back = () => readPptx(zipSync(f)).slides[0].contents.shapes.find((s) => s.chart)!.chart!.chart.series[0];
    expect(back().xLevels?.replace(/\$/g, '')).toBe('=Sheet1!A1:B4');
    edit(f, 'ppt/charts/chartEx1.xml', oneLevel);
    expect(back().xLevels).toBeUndefined();
  });

  it('gives each level its own column when a Word or PowerPoint chart is read from its copy of the numbers', () => {
    const wb = book(), ch = box();
    const got = cachesOf(parse(chartXml(ch, chartData(wb, wb.sheet, ch))));
    expect(got.filter((x) => /[AB]/.test(x.ref.split('!')[1])).map((x) => [x.ref.replace(/\$/g, ''), x.values])).toEqual([['Data!B1:B4', ['dry', 'wet', 'dry', 'wet']], ['Data!A1:A4', ['Pd', '', 'Ni', '']]]);
  });
});

describe('Excel lows 1444 ▸ a kept Excel chart whose number labels became words', () => {
  const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const part = `<c:chartSpace xmlns:c="${C}"><c:ser><c:cat><c:numRef><c:f>Data!$A$1:$A$2</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:cat></c:ser></c:chartSpace>`;
  const valuesOf = (cells: (number | string | null)[]) => (_ref: string, words: boolean) => cells.map((v) => (words ? (v === null ? null : String(v)) : typeof v === 'number' ? v : null));

  it('refers to the labels as text, with the words in its copy', () => {
    const doc = parse(refreshChartCaches(part, valuesOf(['one', 'two'])));
    expect(doc.getElementsByTagNameNS(C, 'numRef').length).toBe(0);
    const ref = doc.getElementsByTagNameNS(C, 'strRef')[0];
    expect(ref?.parentElement?.localName).toBe('cat');
    expect(ref?.getElementsByTagNameNS(C, 'f')[0].textContent).toBe('Data!$A$1:$A$2');
    expect(Array.from(ref?.getElementsByTagNameNS(C, 'v') ?? []).map((v) => v.textContent)).toEqual(['one', 'two']);
    expect(doc.getElementsByTagNameNS(C, 'formatCode').length).toBe(0);
  });

  it('stays numbers while the cells hold numbers', () => {
    const doc = parse(refreshChartCaches(part, valuesOf([1, 7])));
    expect(doc.getElementsByTagNameNS(C, 'strRef').length).toBe(0);
    expect(Array.from(doc.getElementsByTagNameNS(C, 'v')).map((v) => v.textContent)).toEqual(['1', '7']);
  });
});

describe('Excel lows 1444 ▸ an array formula in a table\'s totals row', () => {
  it('is an array formula in the table\'s part too, as in the cell', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      const s = wb.sheet;
      [['Run', 'Yield'], ['a', '2'], ['b', '3']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
      s.setInput(3, 0, 'Total');
      s.setInput(3, 1, '=SUM(B2:B3*2)');
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Runs', totals: true }]);
    });
    const f = await saved(wb);
    expect(text(f, 'xl/worksheets/sheet1.xml')).toContain('<c r="B4" cm="1"><f t="array" ref="B4">SUM(B2:B3*2)</f>');
    // ECMA-376 part 1, 18.5.1.6 totalsRowFormula, its array attribute
    expect(text(f, 'xl/tables/table1.xml')).toContain('<totalsRowFormula array="1">SUM(B2:B3*2)</totalsRowFormula>');
  });

  it('is not one for an ordinary formula', () => {
    const t = { ...newTable({ r1: 0, c1: 0, r2: 2, c2: 0 }, []), name: 'T', totals: true };
    expect(tableXml(t, 1, ['Run'], [{ formula: '=SUM(A2:A2)' }], '', () => 0)).toContain('<totalsRowFormula>SUM(A2:A2)</totalsRowFormula>');
  });
});

describe('Excel lows 1444 ▸ a chart of dates in a workbook counting from 1904', () => {
  it('has the dates in its copy as the cells have them', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      const s = wb.sheet;
      wb.date1904 = true;
      // 1 January 2020 is day 43831 counted from 1900 and 42369 from 1904 (1,462 days fewer: ECMA-376 part 1, 18.17.4.1)
      for (let r = 0; r < 2; r++) { s.setCell(r, 0, { input: String(43831 + r), style: { numFmt: 'yyyy-mm-dd' } }); s.setInput(r, 1, String(5 + r)); }
      s.setCharts([chartOf({ kind: 'line', series: [{ y: '=Data!$B$1:$B$2', x: '=Data!$A$1:$A$2' }] })]);
    });
    const f = await saved(wb);
    expect(text(f, 'xl/worksheets/sheet1.xml')).toContain('<v>42369</v>');
    const chart = text(f, 'xl/charts/chart1.xml');
    expect(chart).toContain('<c:v>42369</c:v>');
    expect(chart).not.toContain('43831');
    // (numbers that are not dates as they are)
    expect(chart).toContain('<c:v>5</c:v>');
  });

  it('has them so in a dashboard\'s charts and the cells they read too', async () => {
    const wb = new Workbook(['Data', 'Dash']);
    wb.build(() => {
      const s = wb.sheets[0];
      wb.date1904 = true;
      s.setInput(0, 0, 'Day'); s.setInput(0, 1, 'Yield');
      for (let r = 1; r < 3; r++) { s.setCell(r, 0, { input: String(43830 + r), style: { numFmt: 'yyyy-mm-dd' } }); s.setInput(r, 1, String(5 + r)); }
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 2, c2: 1 }, []), name: 'Runs' }]);
    });
    wb.build(() => {
      const chart = (kind: 'scatter' | 'column', id: number) => chartOfColumns(resolveSource(wb, { table: 'Runs' })!, kind, 'Day', ['Yield'], id);
      wb.sheets[1].dashboard = { ...newDashboard(), tiles: [{ id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart: chart('scatter', 11) }, { id: 2, kind: 'chart', x: 6, y: 0, w: 6, h: 6, chart: chart('column', 12) }] as ChartTile[] };
    });
    const f = await saved(wb);
    // (a column chart's categories are the dates as the cells show them)
    for (const [k, day] of [['xl/charts/chart1.xml', '42369'], ['xl/charts/chart2.xml', '2020-01-01']]) {
      expect(text(f, k)).toContain(`<c:v>${day}</c:v>`);
      expect(text(f, k)).not.toContain('43831');
    }
    expect(text(f, 'xl/worksheets/sheet2.xml')).toContain('<v>42369</v>');
    expect(text(f, 'xl/worksheets/sheet2.xml')).not.toContain('43831');
  });
});

describe('Excel lows 1444 ▸ a reference across sheets, one of them renamed', () => {
  const book = (formula: string) => {
    const wb = new Workbook(['Jan', 'Feb', 'Sum']);
    wb.build(() => { wb.sheets[0].setInput(0, 0, 'CCO'); wb.sheets[1].setInput(0, 0, 'CCO'); wb.sheets[2].setInput(0, 0, formula); });
    return wb;
  };

  it('is followed in a chemistry formula when Excel renamed the sheet', async () => {
    const f = await saved(book("=SUM('Jan:Feb'!B1)+MW(Jan!A1)"));
    edit(f, 'xl/workbook.xml', (t) => t.replace('name="Jan"', 'name="January"'));
    expect((await reopen(f)).book.sheets[2].cell(0, 0)?.input).toBe("=SUM('January:Feb'!B1)+MW(January!A1)");
  });

  it('is followed when the sheet is renamed here', () => {
    const wb = book("=SUM('Jan:Feb'!B1)");
    wb.edit('rename', () => wb.sheets[1].rename('February'));
    expect(wb.sheets[2].cell(0, 0)?.input).toBe("=SUM('Jan:February'!B1)");
  });
});

describe('Excel lows 1444 ▸ the kept value of a formula reading a spilled array this program can\'t work out', () => {
  it('goes when a value is typed in the array\'s block, as in Excel', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setInput(0, 0, '1'); wb.sheet.setInput(0, 2, '1'); wb.sheet.setInput(0, 4, '1'); });
    const f = await saved(wb);
    // LENB is a function this program lacks: A1 spills over A1:A3 in Excel, and E1 reads all of it (A1#)
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/<sheetData>.*<\/sheetData>/, '<sheetData>'
      + '<row r="1"><c r="A1" cm="1"><f t="array" ref="A1:A3">LENB(C1:C3)</f><v>1</v></c><c r="C1"><v>1</v></c><c r="E1"><f>LENB(SUM(_xlfn.ANCHORARRAY(A1)))</f><v>7</v></c></row>'
      + '<row r="2"><c r="A2"><v>2</v></c></row><row r="3"><c r="A3"><v>3</v></c></row></sheetData>'));
    const { book } = await reopen(f);
    const s = book.sheet, e1 = keyOf(0, 4);
    expect(s.cell(0, 4)?.input).toBe('=LENB(SUM(A1#))');
    expect(fileValues(book)(s, e1)).toBe(7);
    book.edit('type', () => s.setInput(1, 0, '99'));
    expect(fileValues(book)(s, e1)).toBeUndefined();
  });
});

describe('Excel lows 1444 ▸ formulas another program wrote with an = in front', () => {
  it('open with one =, in cells, shared formulas, defined names and chart series', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      const s = wb.sheet;
      for (let r = 0; r < 3; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, '=A1+1'); }
      wb.setNames([{ name: 'Total', formula: '=SUM(Data!$A$1:$A$3)' }]);
      s.setCharts([chartOf({ series: [{ y: '=Data!$A$1:$A$3' }] })]);
    });
    const f = await saved(wb);
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/(<c r="B1"[^>]*>)<f>[^<]*<\/f>/, '$1<f>=A1+1</f>').replace(/(<c r="B2"[^>]*>)<f>[^<]*<\/f>/, '$1<f t="shared" si="0" ref="B2:B3">=A2+1</f>').replace(/(<c r="B3"[^>]*>)<f>[^<]*<\/f>/, '$1<f t="shared" si="0"/>'));
    edit(f, 'xl/workbook.xml', (t) => t.replace('>SUM(Data!', '>=SUM(Data!'));
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/<c:f>/g, '<c:f>='));
    // (the drawing's chart as another program's: read from its part)
    for (const k of Object.keys(f)) if (k.startsWith('customXml/')) delete f[k];
    edit(f, 'xl/_rels/workbook.xml.rels', (t) => t.replace(/<Relationship [^>]*customXml[^>]*\/>/g, '') + ' ');
    const { book } = await reopen(f);
    expect([0, 1, 2].map((r) => book.sheet.cell(r, 1)?.input)).toEqual(['=A1+1', '=A2+1', '=A3+1']);
    expect(book.names.find((n) => n.name === 'Total')?.formula.replace(/\$/g, '')).toBe('=SUM(Data!A1:A3)');
    expect(book.sheet.charts[0].series[0].y).toBe('=Data!$A$1:$A$3');
  });

  it('open with none doubled in error bars, sparklines, calculated columns and print areas, and in a chart\'s copy of its numbers', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      const s = wb.sheet;
      [['Run', 'Yield'], ['1', '40'], ['2', '60']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 2, c2: 1 }, []), name: 'Runs' }]);
      s.setCharts([chartOf({ series: [{ y: '=Data!$B$2:$B$3', errors: { kind: 'cells', plus: '=Data!$A$2:$A$3', minus: '=Data!$B$2:$B$3' } }] })]);
      s.setSparklines([{ id: 1, kind: 'line', items: [{ row: 5, col: 0, data: 'B2:B3' }], ...SPARK_DEFAULTS }]);
      s.setPageSetup(withSetup(null, { printArea: [{ r1: 0, c1: 0, r2: 2, c2: 1 }] }));
    });
    const f = await saved(wb);
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/<c:f>/g, '<c:f>='));
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/<xm:f>/g, '<xm:f>='));
    edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_xlnm.Print_Area"[^>]*>)/, '$1='));
    const cachesOfFile = cachesOf(parse(text(f, 'xl/charts/chart1.xml')));
    expect(cachesOfFile.map((x) => x.ref.replace(/\$/g, ''))).toContain('Data!B2:B3');
    expect(cachesOfFile.some((x) => x.ref.startsWith('='))).toBe(false);
    const asked: string[] = [];
    refreshChartCaches(text(f, 'xl/charts/chart1.xml'), (ref) => { asked.push(ref); return null; });
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.some((x) => x.startsWith('='))).toBe(false);
    for (const k of Object.keys(f)) if (k.startsWith('customXml/')) delete f[k];
    edit(f, 'xl/_rels/workbook.xml.rels', (t) => t.replace(/<Relationship [^>]*customXml[^>]*\/>/g, '') + ' ');
    const s = (await reopen(f)).book.sheet;
    expect(s.charts[0].series[0].errors).toMatchObject({ plus: '=Data!$A$2:$A$3', minus: '=Data!$B$2:$B$3' });
    expect(s.sparklines[0].items).toEqual([{ row: 5, col: 0, data: 'B2:B3' }]);
    expect(s.pageSetup?.printArea?.map(rangeName)).toEqual(['A1:B3']);
    const table = parse('<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="T" displayName="T" ref="A1:B3"><tableColumns count="2"><tableColumn id="1" name="Run"/><tableColumn id="2" name="Twice"><calculatedColumnFormula>=T[Run]*2</calculatedColumnFormula></tableColumn></tableColumns></table>');
    expect(readTable(table, 1)?.table.columns?.[1].calc).toBe('<calculatedColumnFormula>T[Run]*2</calculatedColumnFormula>');
  });
});

describe('Excel lows 1444 ▸ kept values in a long run of formulas', () => {
  it('are looked through to the end of a run of 20,000, each reading the one above', () => {
    const N = 20_000;
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    const values = new Map<number, { v: number }>();
    // (set as cells, not worked out one by one: only the kept values are looked at)
    wb.build(() => {
      s.setInput(0, 0, '1');
      for (let r = 1; r < N; r++) { s.cells.set(keyOf(r, 0), { input: `=LENB(A${r})` } as Cell); values.set(keyOf(r, 0), { v: r }); }
    });
    for (const k of values.keys()) s.values.set(k, new CellError('#NAME?'));
    keepFileValues(wb, new Map([[s, values]]));
    expect(fileValues(wb)(s, keyOf(N - 1, 0))).toBe(N - 1);
    s.cells.set(keyOf(0, 0), { input: '2' } as Cell);
    s.values.set(keyOf(0, 0), 2);
    expect(fileValues(wb)(s, keyOf(N - 1, 0))).toBeUndefined();
  }, 60_000);

  /** Formulas in column A from row 2 on with kept values, over a 1 in A1. */
  const run = (N: number, formula: (row: number) => string) => {
    const wb = new Workbook(['Data']), s = wb.sheet;
    const values = new Map<number, { v: number }>();
    wb.build(() => {
      s.setInput(0, 0, '1');
      for (let r = 1; r < N; r++) { s.cells.set(keyOf(r, 0), { input: formula(r + 1) } as Cell); values.set(keyOf(r, 0), { v: r }); }
    });
    for (const k of values.keys()) s.values.set(k, new CellError('#NAME?'));
    keepFileValues(wb, new Map([[s, values]]));
    const change = () => { s.cells.set(keyOf(0, 0), { input: '2' } as Cell); s.values.set(keyOf(0, 0), 2); };
    return { wb, s, change };
  };

  it('are looked through without listing every cell of every range, each reading the whole range above', () => {
    const N = 12_000, { wb, s, change } = run(N, (row) => `=LENB(A$1:A${row - 1})`);
    // (a list of each range's cells for each formula would be 72 million entries: counted by the lists' pushes)
    const push = Array.prototype.push;
    let pushed = 0;
    let last: unknown, all = 0;
    Array.prototype.push = function (this: unknown[], ...items: unknown[]) { pushed += items.length; return push.apply(this, items); };
    try {
      last = fileValues(wb)(s, keyOf(N - 1, 0));
      const of = fileValues(wb);
      for (let r = 1; r < N; r++) if (of(s, keyOf(r, 0)) === r) all++;
    } finally { Array.prototype.push = push; }
    expect(last).toBe(N - 1);
    expect(all).toBe(N - 1);
    expect(pushed).toBeLessThan(50 * N);
    change();
    const of = fileValues(wb);
    expect([1, 2, 500, N - 1].map((r) => of(s, keyOf(r, 0)))).toEqual([undefined, undefined, undefined, undefined]);
  }, 60_000);

  it('go for every formula of a loop when what one of them reads is changed, and stay when nothing is', () => {
    // A2 and A3 read each other, A3 also reads A4, and A4 reads A1
    const { wb, s, change } = run(4, (row) => ['=LENB(A3)', '=LENB(A2,A4)', '=LENB(A1)'][row - 2]);
    const got = (order: number[]) => { const of = fileValues(wb); return order.map((r) => of(s, keyOf(r, 0))); };
    expect(got([1, 2, 3])).toEqual([1, 2, 3]);
    change();
    expect(got([1, 2, 3])).toEqual([undefined, undefined, undefined]);
    expect(got([2, 1, 3])).toEqual([undefined, undefined, undefined]);
    expect(got([3, 2, 1])).toEqual([undefined, undefined, undefined]);
  });
});

describe('Excel lows 1444 ▸ a big formatted block of empty cells in an old .xls workbook', () => {
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  // a bold font (weight 700, [MS-XLS] 2.4.122) and a cell format using it (2.4.353)
  const FONT = rec(0x0031, [...u16(200), ...u16(0), ...u16(0x7fff), ...u16(700), ...u16(0), 0, 0, 0, 0, 0, ...latin('Arial')]);
  const XF = rec(0x00e0, [...u16(0), ...u16(0), ...u16(0), 0x20, 0, ...Array(12).fill(0)]);
  const xls = (cells: number[][]) => {
    const head = (at: number) => [...BOF(0x0005), ...FONT, ...XF, ...rec(0x0085, [...u32(at), 0, 0, 4, 0, ...latin('Data')]), ...EOF];
    const parts = [head(head(0).length), BOF(0x0010), ...cells, EOF];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return writeCfb([['Workbook', out]]);
  };

  it('keeps its formatting to the end, as one block and not a cell each', () => {
    // MULBLANK records ([MS-XLS] 2.4.175) of 4,000 cells: 300 rows are 1,200,000 cells
    const rows = Array.from({ length: 300 }, (_, r) => rec(0x00be, [...u16(r), ...u16(0), ...new Array(8000).fill(0), ...u16(3999)]));
    const { book, warnings } = readXls(xls(rows));
    expect(book.sheet.styleAt(299, 3999)?.bold).toBe(true);
    expect(book.sheet.styleAt(0, 0)?.bold).toBe(true);
    expect(book.sheet.styleAt(300, 0)?.bold).toBeFalsy();
    expect(book.sheet.cells.size).toBe(0);
    expect(warnings.some((w) => /empty cells/.test(w))).toBe(false);
  }, 30_000);
});

describe('Excel lows 1444 ▸ a highlight that turns bold, italic or underline off', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

  it('is read from an Excel file and written back', () => {
    // ECMA-376 part 1: 18.8.2 b, 18.8.26 i (ST_OnOff), 18.4.13 u (none)
    const xml = '<dxf><font><b val="0"/><i val="0"/><u val="none"/></font></dxf>';
    const [look] = readDxfs(parse(`<styleSheet xmlns="${MAIN}"><dxfs count="1">${xml}</dxfs></styleSheet>`), () => undefined);
    expect(look).toEqual({ bold: false, italic: false, underline: false });
    expect(dxfXml(look)).toBe(xml);
    expect(dxfXml({ bold: true })).toBe('<dxf><font><b/></font></dxf>');
  });

  it('shows bold cells plain where the rule holds', () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      for (let r = 0; r < 2; r++) wb.sheet.setCell(r, 0, { input: String(r * 10), style: { bold: true } });
      wb.sheet.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 1, c2: 0 }], { kind: 'cells', op: 'gt', value: 5, look: { bold: false } })]);
    });
    expect(wb.sheet.shownStyleAt(0, 0)?.bold).toBe(true);
    expect(wb.sheet.shownStyleAt(1, 0)?.bold).toBeFalsy();
  });

  it('can be set in the rule window: as the cell, on or off', () => {
    const { fontFields, fontLook } = formatUi;
    const values = Object.fromEntries(fontFields({ bold: false, underline: true }).map((f) => [f.name, String(f.value)]));
    expect(values).toEqual({ bold: 'off', italic: 'same', underline: 'on' });
    expect(fontLook(values)).toEqual({ bold: false, underline: true });
  });
});

describe('Excel lows 1444 ▸ a dashboard chart whose labels are numbers', () => {
  it('refers to its labels as text in the Excel file, as the cells hold them', async () => {
    const wb = new Workbook(['Data', 'Dash']);
    wb.build(() => {
      const s = wb.sheets[0];
      [['Hours', 'Yield'], ['5', '40'], ['10', '60']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 2, c2: 1 }, []), name: 'Screen' }]);
    });
    wb.build(() => {
      const chart = chartOfColumns(resolveSource(wb, { table: 'Screen' })!, 'column', 'Hours', ['Yield'], 11);
      const tile: ChartTile = { id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart };
      wb.sheets[1].dashboard = { ...newDashboard(), tiles: [tile] };
    });
    const f = await saved(wb);
    const chart = text(f, 'xl/charts/chart1.xml');
    expect(chart).toMatch(/<c:cat><c:strRef>/);
    expect(chart).not.toMatch(/<c:cat><c:numRef>/);
    expect(chart).toMatch(/<c:strCache>.*<c:v>5<\/c:v>.*<c:v>10<\/c:v>.*<\/c:strCache><\/c:strRef><\/c:cat>/);
  });
});

describe('Excel lows 1444 ▸ a picture placed in a cell, copied before the program was closed', () => {
  /** The same file opened: a cell pointing at the file's first rich value (the picture named by `target`). */
  const open = (target: string) => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setCell(0, 0, { input: '#VALUE!', rich: { vm: 1, input: '#VALUE!' } }));
    wb.excel = { richValues: { trees: [{ from: 'main', type: 't', path: 'xl/richData/rdrichvalue.xml', parts: [{ path: 'xl/media/image1.png', data: target }], rels: [] }], metadata: { types: [], blocks: [[['XLRICHVALUE', 0]]] } } } as never;
    return wb;
  };
  const R = { r1: 0, c1: 0, r2: 0, c2: 0 };
  const paste = (from: Workbook, into: Workbook) => {
    const o = JSON.parse(ownClipText(from.sheet.copy(R), from));
    into.edit('paste', () => into.sheet.paste({ row: 4, col: 0 }, reviveBlock(o.block, o.book, into, o.rich), 'all'));
    return pointerOf(into.sheet.cell(4, 0));
  };

  it('is pasted into the same workbook opened again, and not into one with another picture', () => {
    expect(paste(open('data:image/png;base64,AAAA'), open('data:image/png;base64,AAAA'))).toBe(1);
    expect(paste(open('data:image/png;base64,AAAA'), open('data:image/png;base64,BBBB'))).toBeUndefined();
  });

  it('is left out, and the cells still copied, when the workbook\'s pictures can\'t be gone through', () => {
    const wb = open('data:image/png;base64,AAAA');
    Object.defineProperty(wb.excel!.richValues!.trees[0].parts[0], 'data', { enumerable: true, get() { throw new RangeError('Invalid string length'); } });
    const o = JSON.parse(ownClipText(wb.sheet.copy(R), wb));
    expect(o.rich).toBeUndefined();
    expect(o.block.cells[0][0].input).toBe('#VALUE!');
  });

  it('is not written in a cell pointing past the file\'s pictures', async () => {
    const wb = open('data:image/png;base64,AAAA');
    const o = JSON.parse(ownClipText(wb.sheet.copy(R), wb));
    o.block.cells[0][0].rich.vm = 99;
    wb.edit('paste', () => wb.sheet.paste({ row: 4, col: 0 }, reviveBlock(o.block, o.book, wb, o.rich), 'all'));
    const sheet = text(await saved(wb), 'xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<c r="A1"[^>]* vm="1"/);
    expect(sheet).toMatch(/<c r="A5"/);
    expect(sheet).not.toContain('vm="99"');
  });
});
