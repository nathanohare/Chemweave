// @vitest-environment jsdom
//
// Excel files: fixes from one batch of review findings (Excel, ODS and XLS files and Office charts).
// Every file here is written by Chemweave and then changed the way Excel changes it, in the test.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { moveFormula, readGridName, STILL, type Mover } from '../src/io/xlsx-relocate';
import { Workbook } from '../src/sheet/workbook';
import { Package, REL } from '../src/io/ooxml';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { readChartXml, chartXml } from '../src/io/xlsx-chart';
import { percentData, percentAxis, chartItems } from '../src/render/chart-draw';
import { SheetCharts, stackedChoice, withStacking } from '../src/ui/sheet-chart-ui';
import type { Chart } from '../src/sheet/chart';

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const rezip = (f: Files) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)])));
const text = (f: Files, p: string) => strFromU8(f[p]);

describe('chemistry formulas pointing at another sheet follow rows put in there in Excel (coordinators #771)', () => {
  it('moves a reference to another sheet where that sheet\'s grid says', () => {
    // Samples: a row put in above row 2 (everything from row 2 down one)
    const samples: Mover = { row: (r) => (r >= 1 ? r + 1 : r), col: (c) => c };
    const m: Mover = { ...STILL, sheets: (name) => (name.toLowerCase() === 'samples' ? samples : undefined) };
    expect(moveFormula('=MW(Samples!A2)+MW(A2)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, m)).toBe('=MW(Samples!A3)+MW(A2)');
    // (fixed or not: Excel moves a reference to the sheet it changed either way)
    expect(moveFormula('=MW(Samples!$A$2)', 'Calc', { row: 4, col: 0 }, { row: 5, col: 0 }, m)).toBe('=MW(Samples!$A$3)');
  });

  // (review, round 3: a row only another sheet points at, far below, was used to guess where the
  // sheet's own cells above it went, so a row put in between moved them all)
  it('does not place the sheet\'s own cells by a row only another sheet points at', () => {
    // column A, and row 501, which only Calc's formulas point at; Excel put a row in above row 501
    const m = readGridName('Samples!$A:$A,Samples!$502:$502', { cols: [0], rows: [500], cross: [500] });
    expect(m.row(3)).toBe(3);
    expect(m.row(500)).toBe(501);
    // (a row the sheet's own part lists still says how the rows before it moved)
    const own = readGridName('Samples!$A:$A,Samples!$502:$502', { cols: [0], rows: [500] });
    expect(own.row(3)).toBe(4);
  });

  it('reads =MW(Samples!A2) back as =MW(Samples!A3) after a row is put in at the top of Samples', async () => {
    const wb = new Workbook(['Samples', 'Calc']);
    wb.build(() => {
      wb.sheets[0].setInput(0, 0, 'SMILES');
      wb.sheets[0].setInput(1, 0, 'CCO');
      wb.sheets[1].setInput(0, 0, '=MW(Samples!A2)');
    });
    const f = unzipSync(await writeXlsx(wb, plain));
    // the hidden grid name lists Samples' row 2, which Calc's formula points at
    const book = text(f, 'xl/workbook.xml');
    expect(book).toMatch(/<definedName name="_ChemIllustrator_Grid" localSheetId="0" hidden="1">[^<]*Samples!\$2:\$2/);
    // Excel puts a row in at the top of Samples: its cells go down one, and the name with them
    f['xl/worksheets/sheet1.xml'] = strToU8(text(f, 'xl/worksheets/sheet1.xml')
      .replace(/<row r="(\d+)"/g, (_, r: string) => `<row r="${Number(r) + 1}"`)
      .replace(/ r="([A-Z]+)(\d+)"/g, (_, c: string, r: string) => ` r="${c}${Number(r) + 1}"`));
    f['xl/workbook.xml'] = strToU8(book.replace(/(<definedName name="_ChemIllustrator_Grid" localSheetId="0"[^>]*>)([^<]*)/, (_, open: string, g: string) => open + g.replace(/\$(\d+):\$(\d+)/g, (_m, a: string, b: string) => `$${Number(a) + 1}:$${Number(b) + 1}`)));
    const back = (await readXlsx(rezip(f))).book;
    expect(back.sheets[0].cell(2, 0)?.input).toBe('CCO');
    expect(back.sheets[1].cell(0, 0)?.input).toBe('=MW(Samples!A3)');
  });
});

describe('the hidden grid name with many cells of other sheets pointed at (review)', () => {
  it('keeps the sheet\'s own filter end, and lists the other sheets\' rows in the room left', async () => {
    const wb = new Workbook(['Samples', 'Calc']);
    wb.build(() => {
      const samples = wb.sheets[0];
      samples.setInput(0, 0, 'SMILES');
      for (let r = 1; r <= 700; r++) samples.setInput(r, 0, 'CCO');
      samples.restoreFilter({ range: { r1: 0, c1: 0, r2: 19999, c2: 0 }, conditions: {} });
      // 700 formulas, each pointing at its own row of Samples
      for (let r = 1; r <= 700; r++) wb.sheets[1].setInput(r, 0, `=MW(Samples!A${r + 1})`);
    });
    const book = text(unzipSync(await writeXlsx(wb, plain)), 'xl/workbook.xml');
    const grid = /<definedName name="_ChemIllustrator_Grid" localSheetId="0" hidden="1">([^<]*)</.exec(book)![1];
    // the filter's first and last rows are the sheet's own: always listed
    expect(grid).toContain('Samples!$1:$1');
    expect(grid).toContain('Samples!$20000:$20000');
    // the other sheet's rows from the top, as many as fit in a name (8,000 characters)
    expect(grid).toContain('Samples!$2:$2');
    expect(grid.length).toBeLessThanOrEqual(8000);
    // (and the last of them, so every one left out is between two listed)
    expect(grid).toContain('Samples!$701:$701');
    expect(grid).not.toContain('Samples!$700:$700');
  });

  // (review, round 3: the rows left out of the name were placed by the nearest listed row above
  // them, so a formula pointing at one read the wrong sample after Excel put a row in below that row)
  it('moves a formula pointing at a row left out of the name only when the rows on each side of it moved alike', async () => {
    const wb = new Workbook(['Samples', 'Calc']);
    wb.build(() => {
      const samples = wb.sheets[0];
      samples.setInput(0, 0, 'SMILES');
      for (let r = 1; r <= 700; r++) samples.setInput(r, 0, 'CCO');
      samples.restoreFilter({ range: { r1: 0, c1: 0, r2: 19999, c2: 0 }, conditions: {} });
      for (let r = 1; r <= 700; r++) wb.sheets[1].setInput(r, 0, `=MW(Samples!A${r + 1})`);
    });
    const f = unzipSync(await writeXlsx(wb, plain));
    const book = text(f, 'xl/workbook.xml');
    const listed = new Set([...book.matchAll(/Samples!\$(\d+):\$\1/g)].map((m) => Number(m[1])));
    // the last row from the top the name had room for, and a row left out below it (rows counted from 1)
    let last = 2;
    while (listed.has(last + 1)) last++;
    expect(last).toBeLessThan(690);
    const out = 695;
    expect(listed.has(out)).toBe(false);
    /** The file as Excel leaves it after putting a row in above row `at` of Samples (counted from 1). */
    const inserted = (at: number): Uint8Array => {
      const g = { ...f };
      const down = (r: number) => (r >= at ? r + 1 : r);
      g['xl/worksheets/sheet1.xml'] = strToU8(text(f, 'xl/worksheets/sheet1.xml')
        .replace(/<row r="(\d+)"/g, (_, r: string) => `<row r="${down(Number(r))}"`)
        .replace(/ r="([A-Z]+)(\d+)"/g, (_, c: string, r: string) => ` r="${c}${down(Number(r))}"`));
      g['xl/workbook.xml'] = strToU8(book.replace(/(<definedName name="_ChemIllustrator_Grid" localSheetId="0"[^>]*>)([^<]*)/, (_, open: string, gr: string) => open + gr.replace(/\$(\d+):\$(\d+)/g, (_m, a: string, b: string) => `$${down(Number(a))}:$${down(Number(b))}`)));
      return rezip(g);
    };
    // a row put in at the top: every row of Samples went down one, so the one left out did too
    const top = (await readXlsx(inserted(1))).book;
    expect(top.sheets[1].cell(out - 1, 0)?.input).toBe(`=MW(Samples!A${out + 1})`);
    // a row put in between the last row listed from the top and the row left out: not known where
    // it went, so the formula is not pointed at another sample (Excel's value is kept)
    const below = (await readXlsx(inserted(690))).book;
    const got = below.sheets[1].cell(out - 1, 0)?.input;
    expect(got).not.toBe(`=MW(Samples!A${out})`);
    expect(got?.startsWith('=')).toBe(false);
    // (a listed row is moved exactly as the name says)
    expect(below.sheets[1].cell(1, 0)?.input).toBe('=MW(Samples!A2)');
  });
});

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RD = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';

interface ExtraPart { path: string; xml: string | Uint8Array; type?: string; from?: string; rel?: string; target?: string; id?: string }

/** A workbook laid out as Excel writes one (ECMA-376 part 1, 12.3), with other parts related by the ids given. */
function excelBook(sheetBody: string, parts: ExtraPart[] = []): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  const list = `<sheet name="Sheet1" sheetId="1" r:id="${pkg.relate('xl/workbook.xml', `${R}/worksheet`, 'worksheets/sheet1.xml')}"/>`;
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${R}">${sheetBody}</worksheet>`);
  for (const p of parts) {
    pkg.add(p.path, p.xml, p.type);
    if (p.rel) pkg.relate(p.from ?? 'xl/workbook.xml', p.rel, p.target ?? p.path.replace(/^xl\//, ''), false, p.id);
  }
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${list}</sheets></workbook>`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  return pkg.build();
}

describe('a picture placed in a cell stays when the cell is formatted (coordinators #772)', () => {
  // Two pictures placed in cells A1 and B1, laid out as Excel 365 writes them (value metadata,
  // rich value structure, rich values, and richValueRel.xml naming each picture by relationship id)
  const PNG = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
  const file = (data = '<row r="1"><c r="A1" t="e" vm="1"><v>#VALUE!</v></c><c r="B1" t="e" vm="2"><v>#VALUE!</v></c></row>') => excelBook(
    `<sheetData>${data}</sheetData>`,
    [
      { path: 'xl/metadata.xml', rel: `${R}/sheetMetadata`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml',
        xml: `<metadata xmlns="${MAIN}" xmlns:xlrd="${RD}"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000"/></metadataTypes>` +
          '<futureMetadata name="XLRICHVALUE" count="2"><bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="0"/></ext></extLst></bk>' +
          '<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="1"/></ext></extLst></bk></futureMetadata>' +
          '<valueMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>' },
      { path: 'xl/richData/rdrichvaluestructure.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure', type: 'application/vnd.ms-excel.rdrichvaluestructure+xml',
        xml: `<rvStructures xmlns="${RD}" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>` },
      { path: 'xl/richData/rdrichvalue.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue', type: 'application/vnd.ms-excel.rdrichvalue+xml',
        xml: `<rvData xmlns="${RD}" count="2"><rv s="0"><v>0</v><v>5</v></rv><rv s="0"><v>1</v><v>5</v></rv></rvData>` },
      { path: 'xl/richData/richValueRel.xml', rel: 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', type: 'application/vnd.ms-excel.richvaluerel+xml',
        xml: `<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="${R}"><rel r:id="rId1"/><rel r:id="rId2"/></richValueRels>` },
      { path: 'xl/media/image1.png', xml: PNG(1), type: 'image/png', from: 'xl/richData/richValueRel.xml', rel: `${R}/image`, target: '../media/image1.png', id: 'rId1' },
      { path: 'xl/media/image2.png', xml: PNG(2), type: 'image/png', from: 'xl/richData/richValueRel.xml', rel: `${R}/image`, target: '../media/image2.png', id: 'rId2' },
    ],
  );

  it('saves both pictures after the first cell is made bold and filled', async () => {
    const { book } = await readXlsx(file());
    book.edit('Bold', () => book.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true, fill: '#ffff00' }));
    const sheet = text(unzipSync(await writeXlsx(book, plain)), 'xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<c r="A1"[^>]* vm="1"/);
    expect(sheet).toMatch(/<c r="B1"[^>]* vm="2"/);
  });

  it('still drops the picture of a cell typed over', async () => {
    const { book } = await readXlsx(file());
    book.edit('Type', () => book.sheet.setInput(0, 0, '12'));
    const sheet = text(unzipSync(await writeXlsx(book, plain)), 'xl/worksheets/sheet1.xml');
    expect(sheet).not.toMatch(/<c r="A1"[^>]* vm=/);
    expect(sheet).toMatch(/<c r="B1"[^>]* vm="1"/);
  });

  // (review: the pictures went by the place they were read at, so a sort left them where they were)
  // A1 picture 1 beside 2, A2 picture 2 beside 1: sorted by column B, picture 2 comes first
  const twoRows = '<row r="1"><c r="A1" t="e" vm="1"><v>#VALUE!</v></c><c r="B1"><v>2</v></c></row>' +
    '<row r="2"><c r="A2" t="e" vm="2"><v>#VALUE!</v></c><c r="B2"><v>1</v></c></row>';

  it('takes each picture with its row when the rows are sorted', async () => {
    const { book } = await readXlsx(file(twoRows));
    book.edit('Sort', () => book.sheet.sort({ r1: 0, c1: 0, r2: 1, c2: 1 }, [{ col: 1 }]));
    expect(book.sheet.cell(0, 1)?.input).toBe('1');
    const sheet = text(unzipSync(await writeXlsx(book, plain)), 'xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<c r="A1"[^>]* vm="2"/);
    expect(sheet).toMatch(/<c r="A2"[^>]* vm="1"/);
  });

  it('takes a formatted cell\'s picture up with it when the row above is taken out', async () => {
    const { book } = await readXlsx(file(twoRows));
    book.edit('Bold', () => book.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { bold: true }));
    book.edit('Delete', () => book.sheet.deleteRows(0));
    const files = unzipSync(await writeXlsx(book, plain));
    expect(text(files, 'xl/worksheets/sheet1.xml')).toMatch(/<c r="A1"[^>]* vm="1"/);
    // (the one rich value left is the second picture)
    const rel = /<rel r:id="(\w+)"/.exec(text(files, 'xl/richData/richValueRel.xml'))![1];
    const rels = text(files, 'xl/richData/_rels/richValueRel.xml.rels').split('<Relationship ');
    expect(rels.find((r) => r.includes(`Id="${rel}"`))).toContain('Target="../media/image2.png"');
  });

  it('drops the picture of a cell #VALUE! is typed into', async () => {
    const { book } = await readXlsx(file());
    book.edit('Type', () => book.sheet.setInput(0, 0, '#VALUE!'));
    const sheet = text(unzipSync(await writeXlsx(book, plain)), 'xl/worksheets/sheet1.xml');
    expect(sheet).not.toMatch(/<c r="A1"[^>]* vm=/);
  });
});

describe('a PivotTable whose source was shortened in Excel (coordinators #773)', () => {
  // made-up runs: catalyst and yield
  const RUNS = [['Catalyst', 'Yield'], ['Pd', 80], ['Pd', 70], ['Ni', 60], ['Ni', 64], ['Cu', 50]];
  async function saved(name = 'PivotTable1'): Promise<Uint8Array> {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    // (its source runs past the records: it is written cut down to them, A1:B6)
    const pt: PivotTable = {
      id: newPivotId(), name, source: '=Runs!$A$1:$B$10', at: { row: 0, col: 4 },
      rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {},
      layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    wb.edit('data', () => RUNS.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, String(v)))));
    wb.edit('pivot', () => writePivot(s, pt));
    const bytes = await writeXlsx(wb, plain);
    expect(text(unzipSync(bytes), 'xl/pivotCache/pivotCacheDefinition1.xml')).toContain('<worksheetSource ref="A1:B6" sheet="Runs"/>');
    return bytes;
  }

  it('keeps our own source while Excel\'s is the one written', async () => {
    const { book } = await readXlsx(await saved());
    expect(book.sheet.pivots[0].source).toBe('=Runs!$A$1:$B$10');
  });

  it('takes Excel\'s shorter source over rows that hold records', async () => {
    const f = unzipSync(await saved());
    f['xl/pivotCache/pivotCacheDefinition1.xml'] = strToU8(text(f, 'xl/pivotCache/pivotCacheDefinition1.xml').replace('ref="A1:B6"', 'ref="A1:B4"'));
    const { book } = await readXlsx(rezip(f));
    expect(book.sheet.pivots[0].source).toBe('=Runs!$A$1:$B$4');
  });

  // (review: the model's list of ends was read by name, and "constructor" found every object's own)
  it('keeps our own source for a PivotTable named as something every object has', async () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      const { book } = await readXlsx(await saved(name));
      expect(book.sheet.pivots[0].source, name).toBe('=Runs!$A$1:$B$10');
    }
  });
});

describe('100% stacked charts (coordinators #774)', () => {
  const parse = (t: string) => new DOMParser().parseFromString(t, 'application/xml');
  function stackedBook() {
    const wb = new Workbook(['Sheet1']);
    // made-up yields of two products in two runs
    const cells = [['Run', 'Major', 'Minor'], ['A', '30', '10'], ['B', '20', '20']];
    wb.build(() => cells.forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t))));
    const chart = { ...chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 2, c2: 2 }, 'column'), stacked: true };
    return { wb, chart };
  }

  it('reads Excel\'s percentStacked grouping as 100% stacked, and writes it back', () => {
    const { wb, chart } = stackedBook();
    const xml = chartXml(chart, chartData(wb, wb.sheet, chart)).replace('<c:grouping val="stacked"/>', '<c:grouping val="percentStacked"/>');
    const got = readChartXml(parse(xml), chart.at, chart.w, chart.h, 1)!;
    expect(got.chart.stacked).toBe(true);
    expect(got.chart.percent).toBe(true);
    expect(chartXml(got.chart, chartData(wb, wb.sheet, got.chart))).toContain('<c:grouping val="percentStacked"/>');
    // (plain stacked stays plain)
    expect(chartXml(chart, chartData(wb, wb.sheet, chart))).toContain('<c:grouping val="stacked"/>');
  });

  it('draws each category as shares of its whole', () => {
    const { wb, chart } = stackedBook();
    const data = percentData(chartData(wb, wb.sheet, chart));
    // run A: 30 and 10 of 40 are 75% and 25%; run B: 20 and 20 of 40 are 50% each
    expect(data.map((d) => d.ys)).toEqual([[0.75, 0.5], [0.25, 0.5]]);
  });

  /** The chart menu and pane's settings for a chart (as the chart pane holds one), and the chart after each change. */
  function settings(start: Chart, wb: Workbook) {
    let chart = start;
    const charts = new SheetCharts({ view: { sheet: wb.sheet, wb }, flash: () => {} } as never);
    charts.ownData = true;
    charts.target = { get: () => chart, set: (c) => { chart = c; }, remove: () => {} };
    return { charts, get chart() { return chart; } };
  }

  // (review: 100% stayed on after a change to a line chart, which Excel was then told was 100% stacked)
  it('is turned off with stacking when the chart becomes a kind that doesn\'t stack', () => {
    const { wb, chart } = stackedBook();
    const p = settings({ ...chart, percent: true }, wb);
    p.charts.setKind('line');
    expect(p.chart.stacked).toBeUndefined();
    expect(p.chart.percent).toBeUndefined();
    expect(chartXml(p.chart, chartData(wb, wb.sheet, p.chart))).toContain('<c:grouping val="standard"/>');
    // (columns keep it)
    const q = settings({ ...chart, percent: true }, wb);
    q.charts.setKind('bar');
    expect(q.chart.percent).toBe(true);
  });

  it('turned off in the menu or in the pane, leaves the chart stacked either way', () => {
    const { wb, chart } = stackedBook();
    const pct = { ...chart, percent: true };
    expect(stackedChoice(pct, 'percent')).toMatchObject({ stacked: true });
    expect(stackedChoice(pct, 'percent').percent).toBeUndefined();
    const p = settings(pct, wb);
    const row = p.charts.panel(pct).flatMap((e) => [e, ...e.querySelectorAll('.cp-chart-row')]).find((r) => r.firstChild?.textContent === '100% Stacked')!;
    const box = row.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(p.chart.stacked).toBe(true);
    expect(p.chart.percent).toBeUndefined();
  });

  it('turned on, sets the value axis again from shares, not from the values\' bounds', () => {
    const { chart } = stackedBook();
    const set = { ...chart, y: { ...chart.y, min: 0, max: 60, step: 20 } };
    const on = withStacking(set, true, true);
    expect([on.y.min, on.y.max, on.y.step]).toEqual([undefined, undefined, undefined]);
    // (and drawing one that has them leaves them out; shares, as Excel keeps them, stay)
    expect(percentAxis({ min: 0.2, max: 60 })).toEqual({ min: 0.2, numFmt: '0%' });
    expect(percentAxis({ min: 0, max: 0.8, numFmt: '0.0%' })).toEqual({ min: 0, max: 0.8, numFmt: '0.0%' });
  });

  // (review: only the bound that is not a share is left out, the others kept)
  it('drops only the axis bounds that are not shares', () => {
    expect(percentAxis({ min: 0, max: 100, step: 0.25 })).toEqual({ min: 0, step: 0.25, numFmt: '0%' });
    expect(percentAxis({ min: -5, max: 1, step: 10 })).toEqual({ max: 1, numFmt: '0%' });
  });

  // (review: a maximum of 100 was written as it was, and Excel ran the shares' axis to 10000%)
  it('writes for Excel the value axis it draws, without bounds that are not shares', () => {
    const { wb, chart } = stackedBook();
    const pct: Chart = { ...chart, percent: true, y: { ...chart.y, min: 0, max: 100, step: 20 } };
    const out = chartXml(pct, chartData(wb, wb.sheet, pct));
    const valAx = out.slice(out.indexOf('<c:valAx>'), out.indexOf('</c:valAx>'));
    expect(valAx).toContain('<c:min val="0"/>');
    expect(valAx).not.toContain('<c:max ');
    expect(valAx).not.toContain('<c:majorUnit ');
    // (shares stay, as Excel keeps them)
    const shares: Chart = { ...pct, y: { ...chart.y, max: 0.8, step: 0.2 } };
    const out2 = chartXml(shares, chartData(wb, wb.sheet, shares));
    expect(out2).toContain('<c:max val="0.8"/>');
    expect(out2).toContain('<c:majorUnit val="0.2"/>');
    // (a chart that is not 100% stacked keeps its bounds as they are)
    expect(chartXml({ ...pct, percent: undefined }, chartData(wb, wb.sheet, pct))).toContain('<c:max val="100"/>');
  });

  // (review: the value axis's percent settings stayed when 100% went with a change of chart type,
  // and a bar chart's, on its x axis, were looked for on the new kind's axis)
  it('sets the value axis again when a change of chart type takes 100% away', () => {
    const { wb, chart } = stackedBook();
    const col = settings({ ...chart, percent: true, y: { ...chart.y, numFmt: '0%', min: 0, max: 1, grid: false } }, wb);
    col.charts.setKind('line');
    expect([col.chart.y.min, col.chart.y.max, col.chart.y.numFmt]).toEqual([undefined, undefined, undefined]);
    expect(col.chart.y.grid).toBe(false);
    const bar = settings({ ...chart, kind: 'bar', percent: true, x: { ...chart.x, numFmt: '0%', min: 0, max: 1 }, y: { ...chart.y, min: 5, max: 50 } }, wb);
    bar.charts.setKind('line');
    expect([bar.chart.x.min, bar.chart.x.max, bar.chart.x.numFmt]).toEqual([undefined, undefined, undefined]);
    expect([bar.chart.y.min, bar.chart.y.max]).toEqual([5, 50]);
    // (bars made columns stay 100%: the percent settings move from the x axis to the y axis's own)
    const bc = settings({ ...chart, kind: 'bar', percent: true, x: { ...chart.x, numFmt: '0%', min: 0, max: 1 }, y: { ...chart.y, min: 5, max: 50 } }, wb);
    bc.charts.setKind('column');
    expect(bc.chart.percent).toBe(true);
    expect([bc.chart.x.min, bc.chart.x.max, bc.chart.x.numFmt]).toEqual([undefined, undefined, undefined]);
    expect([bc.chart.y.min, bc.chart.y.max]).toEqual([undefined, undefined]);
  });

  it('tells Excel its value axis is in percent', () => {
    const { wb, chart } = stackedBook();
    const pct = { ...chart, percent: true };
    expect(chartXml(pct, chartData(wb, wb.sheet, pct))).toMatch(/<c:valAx>(?:(?!<\/c:valAx>).)*<c:numFmt formatCode="0%" sourceLinked="0"\/>/);
    // (plain stacked: the source's format, as before)
    expect(chartXml(chart, chartData(wb, wb.sheet, chart))).toMatch(/<c:valAx>(?:(?!<\/c:valAx>).)*<c:numFmt formatCode="General" sourceLinked="1"\/>/);
  });

  it('labels its columns with their values, not in the axis\'s percent format', () => {
    const { wb, chart } = stackedBook();
    const pct: Chart = { ...chart, percent: true, y: { ...chart.y, numFmt: '0%' }, series: chart.series.map((x) => ({ ...x, labels: true })) };
    const shown = JSON.stringify(chartItems(pct, chartData(wb, wb.sheet, pct)));
    expect(shown).toContain('"30"');
    expect(shown).not.toContain('3000%');
  });
});

describe('axis changes made in Excel to a chart saved here (coordinators #775)', () => {
  let made: ReturnType<typeof chartFromRange> | undefined;
  async function saved(): Promise<Files> {
    const wb = new Workbook(['Sheet1']);
    // made-up yields of three runs
    const cells = [['Run', 'Yield'], ['A', '30'], ['B', '45'], ['C', '60']];
    wb.build(() => cells.forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t))));
    const chart = { ...chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'column'), title: 'Yields', palette: 'safe' };
    made = chart;
    wb.edit('chart', () => wb.sheet.setCharts([chart]));
    return unzipSync(await writeXlsx(wb, plain));
  }
  const chartPart = (f: Files) => Object.keys(f).find((k) => /^xl\/charts\/chart\d+\.xml$/.test(k))!;

  it('takes the value axis\'s maximum, unit and format set in Excel, keeping our own settings', async () => {
    const f = await saved();
    const p = chartPart(f);
    const xml = text(f, p);
    expect(xml).toContain('<c:valAx>');
    // Excel: Format Axis > Maximum 100, Major unit 25, number format 0.0
    f[p] = strToU8(xml.replace(/(<c:valAx>[\s\S]*?<c:orientation val="minMax"\/>)/, '$1<c:max val="100"/>')
      .replace(/(<c:valAx>[\s\S]*?)<c:numFmt formatCode="General" sourceLinked="1"\/>/, '$1<c:numFmt formatCode="0.0" sourceLinked="0"/>')
      .replace(/(<c:crossBetween val="between"\/>)(<\/c:valAx>)/, '$1<c:majorUnit val="25"/>$2'));
    const { book } = await readXlsx(rezip(f));
    const c = book.sheet.charts[0];
    expect(c.y).toMatchObject({ max: 100, step: 25, numFmt: '0.0' });
    // (ours: the palette Excel's file has no place for)
    expect(c.palette).toBe('safe');
  });

  // (review, round 3: a change to stacked or 100% stacked in Excel was dropped, our copy's grouping won)
  it('takes 100% stacked set in Excel', async () => {
    const f = await saved();
    const p = chartPart(f);
    // Excel: Change Chart Type > 100% Stacked Column (its grouping, and columns overlapped in full)
    f[p] = strToU8(text(f, p).replace('<c:grouping val="clustered"/>', '<c:grouping val="percentStacked"/>'));
    const c = (await readXlsx(rezip(f))).book.sheet.charts[0];
    expect([c.stacked, c.percent]).toEqual([true, true]);
  });

  // (review, round 3: the second value axis of a combo chart whose own settings were never set was skipped)
  it('takes the second value axis\'s maximum set in Excel on a combo chart', async () => {
    const wb = new Workbook(['Sheet1']);
    // made-up yields and times of three runs
    const cells = [['Run', 'Yield', 'Time'], ['A', '30', '2'], ['B', '45', '4'], ['C', '60', '6']];
    wb.build(() => cells.forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t))));
    const chart = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 3, c2: 2 }, 'combo');
    expect(chart.y2).toBeUndefined();
    wb.edit('chart', () => wb.sheet.setCharts([chart]));
    const f = unzipSync(await writeXlsx(wb, plain));
    const p = chartPart(f);
    const xml = text(f, p);
    // the second value axis (id 104), as Excel's Format Axis > Maximum 10 leaves it
    const at = xml.indexOf('<c:axId val="104"/>', xml.indexOf('<c:valAx>', xml.lastIndexOf('<c:catAx>')));
    expect(at).toBeGreaterThan(0);
    f[p] = strToU8(xml.slice(0, at) + xml.slice(at).replace('<c:orientation val="minMax"/>', '<c:orientation val="minMax"/><c:max val="10"/>'));
    const c = (await readXlsx(rezip(f))).book.sheet.charts[0];
    expect(c.y2?.max).toBe(10);
  });

  it('keeps our axes when Excel changed nothing', async () => {
    const { book } = await readXlsx(rezip(await saved()));
    const c = book.sheet.charts[0];
    expect(c.x).toEqual(made!.x);
    expect(c.y).toEqual(made!.y);
  });
});
