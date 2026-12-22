// @vitest-environment jsdom
//
// Excel, OpenDocument and Office chart files: low-severity fixes (batch 845). Files are built here,
// part by part, as ECMA-376 (5th edition) Part 1 and OpenDocument 1.3 lay them out, or saved here
// and then changed the way Excel changes them; the section each rule comes from is named beside
// its test.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Package, REL } from '../src/io/ooxml';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { readObjects } from '../src/io/xlsx-print';
import { readDxfs } from '../src/io/xlsx-format';
import { shownNotes } from '../src/io/xlsx-notes';
import { readOds, excelFromOpenFormula, REPEATED_CELLS, REPEATED_MERGES } from '../src/io/ods';
import { sourceKey, sourceName, groupSeries } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { SPARK_DEFAULTS } from '../src/sheet/sparklines';
import { captureView } from '../src/sheet/views';
import { chemdrawObject } from '../src/io/ole-object';
import type { Contents } from '../src/model';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
/** A saved file with some of its parts changed (as Excel would change them). */
function edit(bytes: Uint8Array, change: Record<string, (xml: string) => string>): Uint8Array {
  const files = unzipSync(bytes);
  const out: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) out[k] = change[k] ? Uint8Array.from(strToU8(change[k](strFromU8(v)))) : Uint8Array.from(v);
  return zipSync(out);
}
const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/** A workbook made the way Excel writes it: one sheet with `body` (SpreadsheetML, 18.3.1.99). */
function excelBook(body: string): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  const rid = pkg.relate('xl/workbook.xml', `${R}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${R}">${body}</worksheet>`);
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="${rid}"/></sheets></workbook>`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  return pkg.build();
}

// laid out as the OpenDocument 1.3 standard (OASIS, Part 3) describes: table:number-columns-repeated,
// table:number-rows-repeated and table:number-columns-spanned (9.1.3, 9.1.4, 9.1.12), a column's
// table:default-cell-style-name (9.1.6)
const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
const ods = (columns: string, rows: string, auto = ''): Uint8Array => {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Sheet1">${columns}${rows}</table:table></office:spreadsheet></office:body></office:document-content>`;
  return zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content) });
};

describe("a table's filter after Excel inserts a column before it", () => {
  it("is ours, moved, with what only Chemweave keeps of it", async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Name'); s.setInput(0, 1, 'Value');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, '1');
      s.setInput(2, 0, 'b'); s.setInput(2, 1, '2');
      s.setInput(3, 0, 'c'); s.setInput(3, 1, '3');
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Runs' }]);
      // (an "and" chosen with no second test yet: Excel's part has no place for it, only our copy keeps it)
      s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 1: { kind: 'compare', op: '>', value: 1, join: 'and' } } });
    });
    const saved = await writeXlsx(wb, pictures);
    expect(part(saved, 'xl/workbook.xml')).toContain('Data!$A:$A,Data!$B:$B');
    // Excel's Insert Sheet Columns at A: the cells, the table, its filter and the hidden grid name all one column on
    const moved = edit(saved, {
      'xl/workbook.xml': (x) => x.replace('Data!$A:$A,Data!$B:$B', 'Data!$B:$B,Data!$C:$C'),
      'xl/tables/table1.xml': (x) => x.replace(/A1:B4/g, 'B1:C4'),
      'xl/worksheets/sheet1.xml': (x) => x.replace(/r="B(\d)"/g, 'r="C$1"').replace(/r="A(\d)"/g, 'r="B$1"').replace('A1:B4', 'B1:C4'),
    });
    const back = (await readXlsx(moved)).book.sheets[0];
    expect(back.tables[0].range).toEqual({ r1: 0, c1: 1, r2: 3, c2: 2 });
    expect(back.filter).toEqual({ range: { r1: 0, c1: 1, r2: 3, c2: 2 }, conditions: { 2: { kind: 'compare', op: '>', value: 1, join: 'and' } } });
  });
});

describe("a table's own colors after Excel inserts a column before it", () => {
  it('are kept, the table being found where it moved', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Name'); s.setInput(0, 1, 'Value');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, '1');
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 1, c2: 1 }, []), name: 'Runs', custom: { header: '#336699' } }]);
      s.setFilter({ range: { r1: 0, c1: 0, r2: 1, c2: 1 }, conditions: {} });
    });
    const saved = await writeXlsx(wb, pictures);
    const grid = /Data!\$A:\$A,Data!\$B:\$B/;
    expect(part(saved, 'xl/workbook.xml')).toMatch(grid);
    // Excel's Insert Sheet Columns at A, as in the filter's test above
    const moved = edit(saved, {
      'xl/workbook.xml': (x) => x.replace(grid, 'Data!$B:$B,Data!$C:$C'),
      'xl/tables/table1.xml': (x) => x.replace(/A1:B2/g, 'B1:C2'),
      'xl/worksheets/sheet1.xml': (x) => x.replace(/r="B(\d)"/g, 'r="C$1"').replace(/r="A(\d)"/g, 'r="B$1"').replace('A1:B2', 'B1:C2'),
    });
    const back = (await readXlsx(moved)).book.sheets[0];
    expect(back.tables[0].range).toEqual({ r1: 0, c1: 1, r2: 1, c2: 2 });
    expect(back.tables[0].custom).toEqual({ header: '#336699' });
  });
});

describe("a chart's categories typed as text that read as numbers", () => {
  it('are cached as labels, not as numbers the cells do not hold', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Lot'); s.setInput(0, 1, 'Yield');
      s.setInput(1, 0, "'001"); s.setInput(1, 1, '80');
      s.setInput(2, 0, "'002"); s.setInput(2, 1, '75');
    });
    const c = chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column');
    const x = chartXml(c, chartData(wb, s, c));
    const cat = /<c:cat>([\s\S]*?)<\/c:cat>/.exec(x)![1];
    // (a category axis of text is a string reference with its labels, ECMA-376 Part 1, 21.2.2.24 and 21.2.2.196)
    expect(cat).toContain('<c:strRef>');
    expect(cat).toContain('<c:v>001</c:v>');
    expect(cat).toContain('<c:v>002</c:v>');
  });
});

describe("a drawn line's ends with no type", () => {
  it('are no arrowheads (type none is the default, ECMA-376 Part 1, 20.1.8.38 and 20.1.8.57)', () => {
    const dr = parse(`<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}"><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
      '<xdr:cxnSp><xdr:nvCxnSpPr><xdr:cNvPr id="2" name="Line 1"/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom>' +
      '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:headEnd w="med" len="med"/><a:tailEnd w="med" len="med"/></a:ln></xdr:spPr></xdr:cxnSp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>');
    const place = () => ({ from: { row: 1, col: 1, colOff: 0, rowOff: 0 }, w: 100, h: 100, placement: 'twoCell' });
    const got = readObjects(dr, () => null, place as never, [], () => false);
    expect(got.objects).toHaveLength(1);
    expect(got.objects[0].shape).toBe('line');
    expect(got.objects[0].flipH).toBeUndefined();
  });
});

describe('repeated OpenDocument cells with no style of their own', () => {
  it("take each column's default look, not the first column's", () => {
    const auto = '<style:style style:name="red" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>' +
      '<style:style style:name="blue" style:family="table-cell"><style:table-cell-properties fo:background-color="#0000ff"/></style:style>';
    const cols = '<table:table-column table:default-cell-style-name="red"/><table:table-column table:default-cell-style-name="blue"/>';
    const rows = '<table:table-row><table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="2"/></table:table-row>';
    const s = readOds(ods(cols, rows, auto)).book.sheets[0];
    expect(s.cell(0, 0)?.style?.fill).toBe('#ff0000');
    expect(s.cell(0, 1)?.style?.fill).toBe('#0000ff');
    expect(s.cell(0, 1)?.input).toBe('1');
  });
  // (review of PR #1300: one cell cut into a piece per column look is charged for every cell it
  // makes, so a small file can't get past the repeat budget)
  const alternating = '<table:table-column table:default-cell-style-name="red"/><table:table-column table:default-cell-style-name="blue"/>';
  it('keep to the repeat budget when the columns\' looks change at every column', () => {
    const auto = '<style:style style:name="red" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>' +
      '<style:style style:name="blue" style:family="table-cell"><style:table-cell-properties fo:background-color="#0000ff"/></style:style>';
    // 130 rows of a number repeated across 16,384 columns: 2,129,920 cells, more than the 2,000,000 read
    const row = '<table:table-row><table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="16384"/></table:table-row>';
    const got = readOds(ods(alternating.repeat(8192), row.repeat(130), auto));
    const s = got.book.sheets[0];
    expect(got.warnings.join(' ')).toMatch(/repeated cells of values were left out/);
    // (the budget, and the one cell each XML cell always keeps)
    expect(s.cells.size).toBeLessThanOrEqual(REPEATED_CELLS + 130);
  }, 120000);
  it('make no formatted rows of an empty row repeated to the foot of the sheet under a formatted column', () => {
    const auto = '<style:style style:name="red" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    // as LibreOffice ends a sheet with column A formatted: one row of data, then empty rows to the foot
    const cols = '<table:table-column table:default-cell-style-name="red"/><table:table-column table:number-columns-repeated="16383"/>';
    const rows = '<table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row>' +
      '<table:table-row table:number-rows-repeated="1048575"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>';
    const s = readOds(ods(cols, rows, auto)).book.sheets[0];
    expect(s.cell(0, 0)?.input).toBe('1');
    expect(s.lastRow).toBe(0);
  }, 60000);
});

describe('a reference to a sheet named like a chemistry function', () => {
  it('is saved as a formula Excel works out', async () => {
    const wb = new Workbook(['MW (raw)', 'Summary']);
    wb.edit('t', () => {
      wb.sheets[0].setInput(0, 0, '46.07');
      wb.sheets[1].setInput(0, 0, "='MW (raw)'!A1");
    });
    const sheet = part(await writeXlsx(wb, pictures), 'xl/worksheets/sheet2.xml');
    expect(sheet).toMatch(/<f>'MW \(raw\)'!A1<\/f>/);
  });
});

describe("a chart series' fill colour", () => {
  it("is the fill's, not its border's", () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'a'); s.setInput(0, 1, '1'); s.setInput(1, 0, 'b'); s.setInput(1, 1, '2'); });
    const c = chartFromRange(s, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'column');
    // a theme fill with a border of a set colour (DrawingML shape properties, ECMA-376 Part 1, 20.1.2.2.35)
    const x = chartXml(c, chartData(wb, s, c)).replace(/(<c:ser>[\s\S]*?)<c:spPr>[\s\S]*?<\/c:spPr>/,
      '$1<c:spPr><a:solidFill><a:schemeClr val="accent2"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></c:spPr>');
    const got = readChartXml(parse(x), c.at, c.w, c.h, 7)!;
    expect(got.chart.series[0].color).not.toBe('#ff0000');
    expect(got.chart.series[0].scheme).toContain('accent2');
  });
  it("and a line series' marker color is its fill's, not its border's", () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'a'); s.setInput(0, 1, '1'); s.setInput(1, 0, 'b'); s.setInput(1, 1, '2'); });
    const c = chartFromRange(s, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'line');
    // a series with no shape properties of its own, and a marker with a theme fill and a border of a
    // set colour (c:marker, ECMA-376 Part 1, 21.2.2.105, its c:spPr, 20.1.2.2.35)
    const x = chartXml(c, chartData(wb, s, c)).replace(/(<c:ser>[\s\S]*?)<c:spPr>[\s\S]*?<\/c:spPr>/, '$1')
      .replace(/<c:marker>[\s\S]*?<\/c:marker>/, '')
      .replace(/(<c:ser>[\s\S]*?)(<c:cat>|<c:val>)/, '$1<c:marker><c:symbol val="circle"/><c:spPr><a:solidFill><a:schemeClr val="accent2"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></c:spPr></c:marker>$2');
    expect(x).toContain('<a:schemeClr val="accent2"/>');
    const got = readChartXml(parse(x), c.at, c.w, c.h, 7)!;
    expect(got.chart.series[0].color).not.toBe('#ff0000');
    expect(got.chart.series[0].scheme).toContain('accent2');
  });
});

describe("a kept chart's caches on a sheet whose name has brackets", () => {
  it('are brought up to date on saving', async () => {
    const wb = new Workbook(['Runs (2)']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'x'); s.setInput(0, 1, 'y');
      s.setInput(1, 0, '1'); s.setInput(1, 1, '10');
      s.setInput(2, 0, '2'); s.setInput(2, 1, '20');
      s.setCharts([{ ...chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'scatter'), at: { row: 1, col: 3, dx: 0, dy: 0 } }]);
    });
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book;
    expect(back.sheets[0].charts[0].file).toBeDefined();
    back.edit('t', () => back.sheets[0].setInput(2, 1, '99'));
    const chart = part(await writeXlsx(back, pictures), 'xl/charts/chart1.xml');
    expect(chart).toContain('<c:v>99</c:v>');
    expect(chart).not.toContain('<c:v>20</c:v>');
  });
});

describe('a sparkline charting another sheet with $ in its name', () => {
  it('keeps the sheet name as it is', async () => {
    const wb = new Workbook(['Summary', 'Costs ($)']);
    wb.edit('t', () => {
      for (let c = 1; c <= 5; c++) wb.sheets[1].setInput(1, c, String(c));
      wb.sheets[0].setSparklines([{ id: 1, kind: 'line', items: [{ row: 0, col: 0, data: "'Costs ($)'!B2:F2" }], ...SPARK_DEFAULTS }]);
    });
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book;
    expect(back.sheets[0].sparklines[0].items[0].data).toBe("'Costs ($)'!B2:F2");
  });
});

describe('a dashboard source on a sheet with $ in its name', () => {
  it('keeps the sheet name in its title and key, taking the $ off the cells only', () => {
    expect(sourceName({ range: "='Costs ($)'!$A$1:$B$2" })).toBe("'Costs ($)'!A1:B2");
    expect(sourceKey({ range: "'Costs ($)'!A1:B2" })).not.toBe(sourceKey({ range: "'Costs ()'!A1:B2" }));
    expect(sourceKey({ range: "'Costs ($)'!$A$1:B2" })).toBe(sourceKey({ range: "'costs ($)'!A1:B2" }));
  });
});

describe("a custom view's id", () => {
  it('is written escaped, so the saved file stays well-formed', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.setCustomViews([captureView(wb, 'Mine', { printSettings: true, hiddenAndFilters: true }, '{1"<2>&3}')]);
    const saved = await writeXlsx(wb, pictures);
    for (const name of ['xl/workbook.xml', 'xl/worksheets/sheet1.xml']) {
      const doc = parse(part(saved, name));
      expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    }
    expect(parse(part(saved, 'xl/workbook.xml')).getElementsByTagNameNS(MAIN, 'customWorkbookView')[0].getAttribute('guid')).toBe('{1"<2>&3}');
  });
});

describe('a date cell written as an ISO 8601 date (t="d")', () => {
  it('in January or February 1900 has the day number Excel gives it', async () => {
    // Excel's 1900 date system: 1 January 1900 is day 1, and it counts a 29 February 1900 (day 60),
    // so 1 March 1900 is day 61 (Microsoft Support, "Date systems in Excel"; ECMA-376 Part 1, 18.17.4.1)
    const file = excelBook('<sheetData><row r="1"><c r="A1" t="d"><v>1900-01-01</v></c><c r="B1" t="d"><v>1900-02-28</v></c><c r="C1" t="d"><v>1900-03-01</v></c></row></sheetData>');
    const s = (await readXlsx(file)).book.sheets[0];
    expect(Number(s.cell(0, 0)?.input)).toBe(1);
    expect(Number(s.cell(0, 1)?.input)).toBe(59);
    expect(Number(s.cell(0, 2)?.input)).toBe(61);
  });

  it('of a year from 0 to 99 is that year, before Excel\'s first day, not the same day of the 1900s', async () => {
    const file = excelBook('<sheetData><row r="1"><c r="A1" t="d"><v>0050-01-31</v></c><c r="B1" t="d"><v>0150-01-31</v></c><c r="C1" t="d"><v>1950-01-31T12:00</v></c></row></sheetData>');
    const s = (await readXlsx(file)).book.sheets[0];
    const day = (c: number) => Number(s.cell(0, c)?.input);
    expect(day(0)).toBeLessThan(0);
    // (a hundred years of the Gregorian calendar with 24 leap years: 100 is not one)
    expect(day(1) - day(0)).toBe(36524);
    expect(day(2) % 1).toBe(0.5);
  });
});

describe('filter values and highlight rules with tabs or line breaks', () => {
  it('keep them in the file (an attribute value turns bare ones into spaces, XML 1.0, 3.3.3)', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Notes'); s.setInput(1, 0, 'two\nlines'); s.setInput(2, 0, 'one');
      s.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 0 }, conditions: { 0: { kind: 'values', allowed: ['two\nlines'] } } });
      s.setCondFormats([{ id: 1, ranges: [{ r1: 1, c1: 0, r2: 2, c2: 0 }], rule: { kind: 'text', op: 'contains', text: 'a\tb' }, look: { bold: true } } as never]);
    });
    const sheet = part(await writeXlsx(wb, pictures), 'xl/worksheets/sheet1.xml');
    const doc = parse(sheet);
    expect(doc.getElementsByTagNameNS(MAIN, 'filter')[0].getAttribute('val')).toBe('two\nlines');
    expect(doc.getElementsByTagNameNS(MAIN, 'cfRule')[0].getAttribute('text')).toBe('a\tb');
  });
});

describe("a table's totals-row formula", () => {
  it("is written with Excel's prefixes, as the cell's own formula is", async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Name'); s.setInput(1, 0, 'a'); s.setInput(2, 0, 'b');
      // CONCAT is newer than Excel 2007: a file gives it as _xlfn.CONCAT ([MS-XLSX] 2.2.2, Formulas)
      s.setInput(3, 0, '=CONCAT(A2,A3)');
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 0 }, []), name: 'Names', totals: true }]);
    });
    const saved = await writeXlsx(wb, pictures);
    expect(part(saved, 'xl/worksheets/sheet1.xml')).toContain('<f>_xlfn.CONCAT(A2,A3)</f>');
    expect(part(saved, 'xl/tables/table1.xml')).toContain('<totalsRowFormula>_xlfn.CONCAT(A2,A3)</totalsRowFormula>');
  });
});

describe('a highlight look read from another program', () => {
  it('takes val="false" and an underline of none as off (ECMA-376 Part 1, 18.8.2, 18.4.13, 22.9.2.1 ST_OnOff)', () => {
    const styles = parse(`<styleSheet xmlns="${MAIN}"><dxfs count="2"><dxf><font><b val="false"/><i val="false"/><u val="none"/></font></dxf><dxf><font><b/><i val="true"/><u/></font></dxf></dxfs></styleSheet>`);
    const [off, on] = readDxfs(styles, () => undefined);
    // (changed on purpose: off was read as nothing said; a highlight can now turn them off)
    expect(off).toEqual({ bold: false, italic: false, underline: false });
    expect(on).toEqual({ bold: true, italic: true, underline: true });
  });
});

describe('an OpenDocument merge across the columns of a repeated row', () => {
  it('is in every copy of the row', () => {
    const rows = '<table:table-row table:number-rows-repeated="3"><table:table-cell office:value-type="string" table:number-columns-spanned="2"><text:p>Title</text:p></table:table-cell><table:covered-table-cell/></table:table-row>';
    const s = readOds(ods('<table:table-column table:number-columns-repeated="2"/>', rows)).book.sheets[0];
    expect(s.merges).toEqual([
      { r1: 0, c1: 0, r2: 0, c2: 1 },
      { r1: 1, c1: 0, r2: 1, c2: 1 },
      { r1: 2, c1: 0, r2: 2, c2: 1 },
    ]);
  });
  // (review of PR #1300: copies of merges are made only for rows that are read, and up to a budget)
  it('is only in the first copy of a repeated row that holds nothing', () => {
    const row = '<table:table-row table:number-rows-repeated="1000"><table:table-cell table:number-columns-spanned="2"/><table:covered-table-cell/></table:table-row>';
    const s = readOds(ods('<table:table-column table:number-columns-repeated="2"/>', row.repeat(50))).book.sheets[0];
    expect(s.merges.length).toBe(50);
    expect(s.merges[1]).toEqual({ r1: 1000, c1: 0, r2: 1000, c2: 1 });
  });
  it('is copied up to a budget, and what is left out is said', () => {
    const row = '<table:table-row table:number-rows-repeated="1000000"><table:table-cell office:value-type="string" table:number-columns-spanned="2"><text:p>Title</text:p></table:table-cell><table:covered-table-cell/></table:table-row>';
    const got = readOds(ods('<table:table-column table:number-columns-repeated="2"/>', row));
    expect(got.book.sheets[0].merges.length).toBe(REPEATED_MERGES + 1);
    expect(got.warnings.join(' ')).toMatch(/merges in repeated rows were left out/i);
  }, 60000);
});

describe('an OpenFormula array constant', () => {
  it("is Excel's: ; between columns and | between rows become , and ; (OpenDocument 1.3 Part 4, 5.14 Inline Arrays)", () => {
    expect(excelFromOpenFormula('of:=SUM({1;2|3;4})')).toBe('=SUM({1,2;3,4})');
    expect(excelFromOpenFormula('of:=SUM([.A1:.B2];{1;2})')).toBe('=SUM(A1:B2,{1,2})');
  });
  it('and a formula in Excel\'s own syntax (msoxl:) is left as Excel wrote it', () => {
    expect(excelFromOpenFormula('msoxl:=SUM({1,2;3,4})')).toBe('=SUM({1,2;3,4})');
  });
});

describe("a note's shape after a self-closing VML shape", () => {
  it('is not taken as shown because of the shape before it', () => {
    const vml = '<xml><v:shape id="_x0000_s1025" style="visibility:visible"/>' +
      '<v:shape id="_x0000_s1026" type="#_x0000_t202" style="visibility:hidden"><x:ClientData ObjectType="Note"><x:Row>2</x:Row><x:Column>1</x:Column></x:ClientData></v:shape></xml>';
    expect([...shownNotes(vml)]).toEqual([]);
  });
});

describe('a structure changed in ChemDraw whose cell was also edited in Excel', () => {
  const CDX_HEAD = [0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 0x04, 0x03, 0x02, 0x01];
  const cdxOf = (n: number) => new Uint8Array([...CDX_HEAD, n, n, n, n]);
  const EMF = new Uint8Array([1, 0, 0, 0, 9, 9, 9]);
  // (ethanol and propane, textbook molecules, as the labels a stand-in reader gives back)
  const mol = (label: string): Contents => ({ atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0, isotope: 0, label } as never], bonds: [], captions: [], arrows: [], shapes: [] });
  it('is said to be kept for the edit made in the cell, not for being unreadable', async () => {
    const wb = new Workbook();
    wb.sheets[0].setCell(1, 1, { structure: makeStructure(mol('CCO')) });
    const out = unzipSync(await writeXlsx(wb, { ...pictures, chemdrawObjects: true, chemdraw: () => ({ cdx: cdxOf(1), emf: EMF, w: 30, h: 20 }) }));
    const bin = Object.keys(out).find((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n))!;
    out[bin] = chemdrawObject(cdxOf(2));
    // text typed into B2 in Excel
    const sheet = strFromU8(out['xl/worksheets/sheet1.xml']);
    const typed = '<c r="B2" t="inlineStr"><is><t>typed in Excel</t></is></c>';
    out['xl/worksheets/sheet1.xml'] = strToU8(/<c r="B2"/.test(sheet)
      ? sheet.replace(/<c r="B2"[^>]*?(\/>|>[\s\S]*?<\/c>)/, typed)
      : sheet.replace(/<row r="2"([^>]*?)(\/>|>)/, (_, a: string, end: string) => `<row r="2"${a}>${typed}${end === '/>' ? '</row>' : ''}`).replace('<sheetData/>', `<sheetData><row r="2">${typed}</row></sheetData>`));
    const { book, warnings } = await readXlsx(zipSync(out), { readChemdraw: () => mol('CCC') });
    expect(book.sheets[0].ole).toHaveLength(1);
    const said = warnings.join(' ');
    expect(said).toMatch(/1 structure was changed in ChemDraw from Excel in a cell also edited in Excel/);
    expect(said).not.toMatch(/in a way that can't be read here/);
  });
  // (outside review of PR #1300: the message for several says "cells" and "pictures" throughout)
  it('is said in the plural for several', async () => {
    const wb = new Workbook();
    wb.sheets[0].setCell(1, 1, { structure: makeStructure(mol('CCO')) });
    wb.sheets[0].setCell(1, 2, { structure: makeStructure(mol('CC')) });
    const out = unzipSync(await writeXlsx(wb, { ...pictures, chemdrawObjects: true, chemdraw: () => ({ cdx: cdxOf(1), emf: EMF, w: 30, h: 20 }) }));
    const bins = Object.keys(out).filter((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n));
    expect(bins).toHaveLength(2);
    for (const b of bins) out[b] = chemdrawObject(cdxOf(2));
    // text typed into B2 and C2 in Excel
    const typed = (r: string) => `<c r="${r}" t="inlineStr"><is><t>typed in Excel</t></is></c>`;
    const sheet = strFromU8(out['xl/worksheets/sheet1.xml']).replace(/<c r="[BC]2"[^>]*?(\/>|>[\s\S]*?<\/c>)/g, '');
    out['xl/worksheets/sheet1.xml'] = strToU8(/<row r="2"/.test(sheet)
      ? sheet.replace(/<row r="2"([^>]*?)(\/>|>)/, (_, a: string, end: string) => `<row r="2"${a}>${typed('B2')}${typed('C2')}${end === '/>' ? '</row>' : ''}`)
      : sheet.replace('<sheetData/>', `<sheetData><row r="2">${typed('B2')}${typed('C2')}</row></sheetData>`));
    const { warnings } = await readXlsx(zipSync(out), { readChemdraw: () => mol('CCC') });
    const said = warnings.join(' ');
    expect(said).toMatch(/2 structures were changed in ChemDraw from Excel in cells also edited in Excel/);
    expect(said).toMatch(/the cells' own pictures aren't saved under them/);
    expect(said).not.toMatch(/the cell's own picture/);
  });
  it('is said in the plural for several that cannot be read here', async () => {
    const wb = new Workbook();
    wb.sheets[0].setCell(1, 1, { structure: makeStructure(mol('CCO')) });
    wb.sheets[0].setCell(1, 2, { structure: makeStructure(mol('CC')) });
    const out = unzipSync(await writeXlsx(wb, { ...pictures, chemdrawObjects: true, chemdraw: () => ({ cdx: cdxOf(1), emf: EMF, w: 30, h: 20 }) }));
    for (const b of Object.keys(out).filter((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n))) out[b] = chemdrawObject(cdxOf(2));
    const { warnings } = await readXlsx(zipSync(out), { readChemdraw: () => null });
    const said = warnings.join(' ');
    expect(said).toMatch(/2 structures were changed in ChemDraw from Excel in a way that can't be read here/);
    expect(said).toMatch(/the cells' own pictures aren't saved under them/);
  });
});

// ---------------------------------------------------------------- outside review of PR #1300

describe('a wide empty repeated OpenDocument cell under columns of alternating looks', () => {
  const auto = '<style:style style:name="red" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>' +
    '<style:style style:name="blue" style:family="table-cell"><style:table-cell-properties fo:background-color="#0000ff"/></style:style>';
  const alternating = '<table:table-column table:default-cell-style-name="red"/><table:table-column table:default-cell-style-name="blue"/>';
  /** How many times a cell style is looked up by name while `run` reads (each piece of a split cell looks its style up once). */
  const lookups = (run: () => void): number => {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const get = Map.prototype.get;
    let n = 0;
    Map.prototype.get = function (this: Map<unknown, unknown>, k: unknown) { if (k === 'red' || k === 'blue') n++; return get.call(this, k); };
    try { run(); } finally { Map.prototype.get = get; }
    return n;
  };
  it('is not cut into a piece per column when it can make nothing', () => {
    // 300 rows each one empty cell across all 16,384 columns: nothing to make, so no pieces either
    const row = '<table:table-row><table:table-cell table:number-columns-repeated="16384"/></table:table-row>';
    let s: ReturnType<typeof readOds>['book']['sheets'][number] | undefined;
    const n = lookups(() => { s = readOds(ods(alternating.repeat(8192), '<table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row>' + row.repeat(300), auto)).book.sheets[0]; });
    expect(s!.cell(0, 0)?.input).toBe('1');
    expect(s!.lastRow).toBe(0);
    // (before: a piece per column of every row, 300 x 16,384 lookups)
    expect(n).toBeLessThan(100_000);
  }, 120000);
  it('is not cut into pieces once the repeat budget is spent', () => {
    // 250 rows of a number across 16,384 columns: the budget is spent after about 122 rows
    const row = '<table:table-row><table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="16384"/></table:table-row>';
    const n = lookups(() => { readOds(ods(alternating.repeat(8192), row.repeat(250), auto)); });
    // (before: 250 x 16,384 = 4,096,000 lookups; the budget's own cells need about 2,000,000)
    expect(n).toBeLessThan(REPEATED_CELLS + 200_000);
  }, 180000);
});

describe("a kept chart whose reference covers a huge block", () => {
  it('keeps its cache as it was rather than reading every cell of the block', async () => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'x'); s.setInput(0, 1, 'y');
      s.setInput(1, 0, '1'); s.setInput(1, 1, '10');
      s.setInput(2, 0, '2'); s.setInput(2, 1, '20');
      s.setCharts([{ ...chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'scatter'), at: { row: 1, col: 3, dx: 0, dy: 0 } }]);
    });
    // (as a crafted file could have it: the values over 26 columns of 100,000 rows, 2,600,000 cells)
    const huge = edit(await writeXlsx(wb, pictures), {
      'xl/charts/chart1.xml': (x) => x.replace(/(<c:yVal><c:numRef><c:f>)[^<]*(<\/c:f>)/, (_, a: string, b: string) => `${a}Runs!$A$1:$Z$100000${b}`),
    });
    expect(part(huge, 'xl/charts/chart1.xml')).toContain('Runs!$A$1:$Z$100000');
    const back = (await readXlsx(huge)).book;
    expect(back.sheets[0].charts[0].file).toBeDefined();
    back.edit('t', () => back.sheets[0].setInput(2, 1, '99'));
    const notes: string[] = [];
    const chart = part(await writeXlsx(back, pictures, { notes }), 'xl/charts/chart1.xml');
    const yVal = /<c:yVal>([\s\S]*?)<\/c:yVal>/.exec(chart)![1];
    expect(yVal).not.toContain('<c:ptCount val="2600000"/>');
    expect(notes.length).toBeGreaterThan(0);
  }, 120000);
});

describe('a dashboard chart with rows of the same label combined', () => {
  it('saves its labels as text, not the numbers 1, 2, ... it plots them at', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Catalyst'); s.setInput(0, 1, 'Yield');
      s.setInput(1, 0, 'Pd'); s.setInput(1, 1, '80');
      s.setInput(2, 0, 'Ni'); s.setInput(2, 1, '60');
      s.setInput(3, 0, 'Pd'); s.setInput(3, 1, '90');
    });
    const c = chartFromRange(s, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'column');
    const x = chartXml(c, groupSeries(chartData(wb, s, c), 'column', 'average'));
    const cat = /<c:cat>([\s\S]*?)<\/c:cat>/.exec(x)![1];
    // (a category axis of text is a string reference with its labels, ECMA-376 Part 1, 21.2.2.24 and 21.2.2.196)
    expect(cat).toContain('<c:strRef>');
    expect(cat).toContain('<c:v>Pd</c:v>');
    expect(cat).toContain('<c:v>Ni</c:v>');
  });
});

describe("a table's own colors when Excel inserts a row below it", () => {
  it('are kept: the table did not move, though the filter below it did', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Name'); s.setInput(0, 1, 'Value');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, '1');
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 1, c2: 1 }, []), name: 'Runs', custom: { header: '#336699' } }]);
      for (let r = 9; r <= 11; r++) { s.setInput(r, 0, r === 9 ? 'Lot' : `L${r}`); s.setInput(r, 1, String(r)); }
      s.setFilter({ range: { r1: 9, c1: 0, r2: 11, c2: 1 }, conditions: {} });
    });
    const saved = await writeXlsx(wb, pictures);
    const wbXml = part(saved, 'xl/workbook.xml');
    expect(wbXml).toMatch(/Data!\$10:\$10/);
    expect(wbXml).toMatch(/Data!\$12:\$12/);
    // Excel's Insert Sheet Rows at row 5: the filter's rows (and the hidden grid name's) one on, the table where it was
    const down = (x: string) => x.replace(/([A-Z]+)(1[0-2])\b/g, (_, c: string, r: string) => `${c}${Number(r) + 1}`);
    const moved = edit(saved, {
      'xl/workbook.xml': (x) => x.replace(/Data!\$12:\$12/g, 'Data!$13:$13').replace(/Data!\$11:\$11/g, 'Data!$12:$12').replace(/Data!\$10:\$10/g, 'Data!$11:$11').replace(/\$A\$10:\$B\$12/g, '$A$11:$B$13'),
      'xl/worksheets/sheet1.xml': (x) => down(x.replace(/<row r="(1[0-2])"/g, (_, r: string) => `<row r="${Number(r) + 1}"`)),
    });
    const back = (await readXlsx(moved)).book.sheets[0];
    expect(back.filter?.range).toEqual({ r1: 10, c1: 0, r2: 12, c2: 1 });
    expect(back.tables[0].range).toEqual({ r1: 0, c1: 0, r2: 1, c2: 1 });
    expect(back.tables[0].custom).toEqual({ header: '#336699' });
  });
});
