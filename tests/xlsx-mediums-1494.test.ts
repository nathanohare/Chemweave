// @vitest-environment jsdom
//
// Excel and .ods mediums (issue 1494). Every file is built in the test: OpenDocument XML laid out as the OpenDocument
// 1.3 standard (OASIS, Part 3) describes, and Excel files written by Chemweave and then changed the way Excel changes
// them (ECMA-376 Part 1, MS-XLSX). No chemistry values: MW() is only a formula here, never checked for its answer.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readOds } from '../src/io/ods';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { isError } from '../src/sheet/values';
import { chartFromRange, type Chart } from '../src/sheet/chart';
import { newDashboard, newTileId, type Dashboard, type Tile } from '../src/sheet/dashboard';
import { newObjectId, type SheetObject } from '../src/sheet/sheet-objects';
import { keyText, newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { readPivot, pivotCacheItems } from '../src/io/xlsx-pivot';
import { newCondFormat, type CfRule } from '../src/sheet/conditional';

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = Uint8Array.from(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const reopen = (f: Files) => readXlsx(zipSync(f));
/** Change a part of a file; the change must find something to change. */
const edit = (f: Files, name: string, fn: (t: string) => string) => {
  const was = text(f, name), now = fn(was);
  expect(now, `${name} was not changed`).not.toBe(was);
  f[name] = strToU8(now);
};
const shows = (s: Sheet, r: number, c: number) => { const v = s.value(r, c); return isError(v) ? v.code : v; };

/** Type a block of cells, from A1. */
const put = (s: Sheet, rows: string[][]) => rows.forEach((row, r) => row.forEach((x, c) => { if (x) s.setInput(r, c, x); }));

const ODS_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"';
/** An .ods file of the `body` of its office:spreadsheet. */
const ods = (body: string): Uint8Array => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODS_NS}><office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`),
});
const oNum = (v: number, attrs = '') => `<table:table-cell ${attrs} office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;
const oRow = (cells: string, attrs = '') => `<table:table-row ${attrs}>${cells}</table:table-row>`;
const oTable = (name: string, inner: string) => `<table:table table:name="${name}">${inner}</table:table>`;

// ---------------------------------------------------------------- V09-16

describe('1494 ▸ array formulas in .ods files', () => {
  const matrix = (f: string, rows: number, cols: number) => `table:formula="${f}" table:number-matrix-columns-spanned="${cols}" table:number-matrix-rows-spanned="${rows}"`;

  it('fill their block again, across the columns', async () => {
    const f = ods(oTable('Data', oRow(oNum(1) + oNum(2) + oNum(20, matrix('of:=[.A1:.B1]*20', 1, 2)) + oNum(40))));
    const s = readOds(f).book.sheets[0];
    expect([shows(s, 0, 2), shows(s, 0, 3)]).toEqual([20, 40]);
    expect(s.cell(0, 2)?.array).toEqual({ rows: 1, cols: 2 });
    expect(s.cell(0, 3)?.input).toBeUndefined();
    // and follow the cells they read
    s.setInput(0, 1, '5');
    expect(shows(s, 0, 3)).toBe(100);
    // saved as .xlsx and opened again
    const back = (await reopen(await saved(readOds(f).book))).book.sheets[0];
    expect([shows(back, 0, 2), shows(back, 0, 3), back.cell(0, 2)?.array]).toEqual([20, 40, { rows: 1, cols: 2 }]);
  });

  it('take only their own rows of a run of repeated rows', () => {
    // (rows 2 to 6 all hold 7 in column A: rows 2 and 3 are the array's, 4 to 6 were typed)
    const s = readOds(ods(oTable('Data', oRow(oNum(7, matrix('of:=[.C1:.C3]*0+7', 3, 1))) + oRow(oNum(7), 'table:number-rows-repeated="5"')))).book.sheets[0];
    expect([0, 1, 2, 3, 4, 5].map((r) => shows(s, r, 0))).toEqual([7, 7, 7, 7, 7, 7]);
    expect([1, 2, 3, 4, 5].map((r) => s.cell(r, 0)?.input)).toEqual([undefined, undefined, '7', '7', '7']);
  });

  it('with a damaged or enormous block open with the values the file has', () => {
    for (const [rows, cols] of [['1048576', '16384'], ['-3', 'NaN'], ['1e400', '0.5']]) {
      const s = readOds(ods(oTable('Data', oRow(oNum(3, `table:formula="of:=1+2" table:number-matrix-columns-spanned="${cols}" table:number-matrix-rows-spanned="${rows}"`) + oNum(9))))).book.sheets[0];
      expect([shows(s, 0, 0), shows(s, 0, 1)]).toEqual([3, 9]);
    }
  });
});

// ---------------------------------------------------------------- V09-18

describe('1494 ▸ defined names in .ods files', () => {
  const names = (inner: string) => `<table:named-expressions>${inner}</table:named-expressions>`;
  const range = (name: string, at: string) => `<table:named-range table:name="${name}" table:base-cell-address="$Data.$A$1" table:cell-range-address="${at}"/>`;
  const expr = (name: string, f: string) => `<table:named-expression table:name="${name}" table:base-cell-address="$Data.$A$1" table:expression="${f}"/>`;
  const oF = (f: string) => `<table:table-cell table:formula="of:${f}" office:value-type="float" office:value="0"/>`;

  it('are read for the workbook and for one sheet, and the formulas using them work', async () => {
    const f = ods(
      oTable('Data', oRow(oNum(1) + oF('=SUM(Masses)')) + oRow(oNum(2) + oF('=[.A1]*Factor')) + oRow(oNum(4) + oF('=Local')) + names(range('Local', '$Data.$A$3')))
      + oTable('My notes', oRow(oNum(8) + oF('=SUM(Masses;Other)')))
      + names(range('Masses', '$Data.$A$1:.$A$3') + expr('Factor', 'of:=2.5') + range('Other', "$'My notes'.$A$1:$'My notes'.$A$1") + range('_xlnm.Print_Area', '$Data.$A$1')),
    );
    const { book, warnings } = readOds(f);
    const [data, notes] = book.sheets;
    expect([0, 1, 2].map((r) => shows(data, r, 1))).toEqual([7, 2.5, 4]);
    expect(shows(notes, 0, 1)).toBe(15);
    expect(book.names.map((n) => [n.name, n.formula, n.sheet?.name])).toEqual([
      ['Local', '=Data!$A$3', 'Data'], ['Masses', '=Data!$A$1:$A$3', undefined], ['Factor', '=2.5', undefined], ['Other', "='My notes'!$A$1:$A$1", undefined],
    ]);
    expect(warnings.some((w) => /name/.test(w))).toBe(false);
    const back = (await reopen(await saved(book))).book;
    expect(shows(back.sheets[0], 0, 1)).toBe(7);
    expect(back.names.map((n) => n.name).sort()).toEqual(['Factor', 'Local', 'Masses', 'Other']);
  });

  it('follow a sheet that is given another name here', () => {
    const long = 'A sheet name longer than the thirty-one characters Excel takes';
    const { book } = readOds(ods(oTable(long, oRow(oNum(3) + oF('=Mass'))) + names(range('Mass', `$'${long}'.$A$1`))));
    expect(book.sheets[0].name).not.toBe(long);
    expect(shows(book.sheets[0], 0, 1)).toBe(3);
  });

  it('that Excel would refuse are left out and said; damaged ones are passed over', () => {
    const { book, warnings } = readOds(ods(oTable('Data', oRow(oNum(3)))
      + names(range('TAX2024', '$Data.$A$1') + range('Größe', '$Data.$A$1') + range('Good', '$Data.$A$1') + range('GOOD', '$Data.$A$1') + range('', '$Data.$A$1') + range('Empty', '') + '<table:named-expression/><table:other table:name="x"/>')));
    expect(book.names.map((n) => n.name)).toEqual(['Größe', 'Good']);
    expect(warnings.join(' ')).toContain('1 name was left out');
  });
});

// ---------------------------------------------------------------- conditional formatting

const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main', XM = 'http://schemas.microsoft.com/office/excel/2006/main';
/** A saved file with the numbers 1 to 5 in A1:A5, words in B1:B3 and `main` as its conditional formatting, `x14` as the Excel 2010 rules of its extLst. */
async function withRules(main: string, x14 = ''): Promise<Files> {
  const wb = new Workbook(['Data']);
  put(wb.sheets[0], [['1', 'alpha'], ['2', 'beta'], ['3', 'gamma'], ['4', ''], ['5', '']]);
  wb.sheets[0].setInput(0, 3, 'be');
  const seed = await saved(wb);
  // (one look, for the highlight rules: dxfId 0)
  edit(seed, 'xl/styles.xml', (t) => t.replace(/<dxfs [^>]*\/>|<dxfs .*<\/dxfs>|(?=<\/styleSheet>)/, '<dxfs count="1"><dxf><font><b/></font></dxf></dxfs>'));
  edit(seed, 'xl/worksheets/sheet1.xml', (t) => t.replace('</sheetData>', `</sheetData>${main}`)
    .replace('</worksheet>', x14 ? `<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="${X14}"><x14:conditionalFormattings>${x14}</x14:conditionalFormattings></ext></extLst></worksheet>` : '</worksheet>'));
  return seed;
}
const onCells = (rule: string, sqref = 'A1:A5') => `<conditionalFormatting sqref="${sqref}">${rule}</conditionalFormatting>`;
const CF_SAID = /some conditional formatting rules/;

describe('1494 ▸ color scale, data bar and icon set limits that are a cell or a formula', () => {
  const scale = (first: string) => `<cfRule type="colorScale" priority="1"><colorScale>${first}<cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale></cfRule>`;
  const bar = (first: string) => `<cfRule type="dataBar" priority="1"><dataBar>${first}<cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule>`;
  const icons = (second: string) => `<cfRule type="iconSet" priority="1"><iconSet iconSet="3Flags"><cfvo type="percent" val="0"/>${second}<cfvo type="percent" val="67"/></iconSet></cfRule>`;

  it.each([['color scale', scale], ['data bar', bar], ['icon set', icons]] as const)('a %s is left out and said, not given another limit', async (_n, rule) => {
    for (const limit of ['<cfvo type="num" val="$D$1"/>', '<cfvo type="formula" val="AVERAGE($A$1:$A$5)"/>', '<cfvo type="percent" val="$D$1"/>']) {
      const { book, warnings } = await reopen(await withRules(onCells(rule(limit))));
      expect(book.sheets[0].condFormats, limit).toEqual([]);
      expect(warnings.join(' ')).toMatch(CF_SAID);
    }
    // a number is still a number, written as a formula too
    for (const limit of ['<cfvo type="num" val="2"/>', '<cfvo type="formula" val="2"/>']) {
      const { book, warnings } = await reopen(await withRules(onCells(rule(limit))));
      expect(JSON.stringify(book.sheets[0].condFormats[0].rule)).toContain('{"type":"num","value":2}');
      expect(warnings.join(' ')).not.toMatch(CF_SAID);
    }
  });
});

describe('1494 ▸ rules on text that point at a cell', () => {
  const rule = (type: string, op: string, f: string, attrs = '') => `<cfRule type="${type}" dxfId="0" priority="1" operator="${op}"${attrs}><formula>${f}</formula></cfRule>`;
  /** Which of B1:B3 (alpha, beta, gamma) the rules make bold, with D1 holding "be". */
  const bold = (wb: Workbook) => [0, 1, 2].map((r) => !!wb.sheets[0].condLook(r, 1)?.bold);

  it.each([
    ['contains', rule('containsText', 'containsText', 'NOT(ISERROR(SEARCH($D$1,B1)))'), [false, true, false]],
    ['does not contain', rule('notContainsText', 'notContains', 'ISERROR(SEARCH($D$1,B1))', ' text="$D$1"'), [true, false, true]],
    ['begins with', rule('beginsWith', 'beginsWith', 'LEFT(B1,LEN($D$1))=$D$1'), [false, true, false]],
    ['ends with', rule('endsWith', 'endsWith', 'RIGHT(B1,LEN($D$1))=$D$1', ' text=""'), [false, false, false]],
  ] as const)('%s: test the cell they point at, and are saved so', async (_n, xml, want) => {
    const { book } = await reopen(await withRules(onCells(xml, 'B1:B3')));
    expect(bold(book)).toEqual(want);
    const f = await saved(book);
    expect(text(f, 'xl/worksheets/sheet1.xml')).toContain('$D$1');
    expect(bold((await reopen(f)).book)).toEqual(want);
  });

  it('on typed words stay rules on text, with brackets round each part too', async () => {
    for (const f of ['NOT(ISERROR(SEARCH("ET",B1)))', 'NOT(ISERROR(SEARCH(("ET"),(B1))))', 'not(iserror(search( "ET", B1 )))']) {
      const { book } = await reopen(await withRules(onCells(rule('containsText', 'containsText', f, ' text="ET"'), 'B1:B3')));
      expect(book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'text', op: 'contains', text: 'ET' });
      expect(bold(book)).toEqual([false, true, false]);
    }
    // the words alone, from a program that writes no formula; and neither, which says nothing
    const words = await reopen(await withRules(onCells('<cfRule type="containsText" dxfId="0" priority="1" operator="containsText" text="ET"/>', 'B1:B3')));
    expect(words.book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'text', text: 'ET' });
    const none = await reopen(await withRules(onCells('<cfRule type="containsText" dxfId="0" priority="1" operator="containsText"/>', 'B1:B3')));
    expect(none.book.sheets[0].condFormats).toEqual([]);
    expect(none.warnings.join(' ')).toMatch(CF_SAID);
  });
});

/** The file as another program has it: without Chemweave's own part. */
const foreign = (f: Files): Files => { edit(f, 'customXml/item1.xml', (t) => t.replace(/<chemIllustrator[^]*<\/chemIllustrator>/, '<other/>')); return f; };

describe('1494 ▸ data bars with Automatic limits', () => {
  const sheet = 'xl/worksheets/sheet1.xml';
  const withBar = (rule: Partial<CfRule & { kind: 'bar' }>) => {
    const wb = new Workbook(['Data']);
    put(wb.sheets[0], [['90'], ['95'], ['100']]);
    wb.sheets[0].setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 2, c2: 0 }], { kind: 'bar', color: '#638ec6', gradient: true, ...rule })]);
    return wb;
  };
  /** How long the bars of A1:A3 are. */
  const bars = (wb: Workbook) => [0, 1, 2].map((r) => +wb.sheets[0].condLook(r, 0)!.bar!.to.toFixed(2));

  it('are given to Excel as Automatic, for a gradient bar too, and read back so without our own part', async () => {
    const f = await saved(withBar({}));
    expect(text(f, sheet)).toMatch(/<x14:cfvo type="autoMin"\/><x14:cfvo type="autoMax"\/>/);
    expect(text(f, sheet)).not.toContain('gradient="0"');
    const rule = (await reopen(foreign(f))).book.sheets[0].condFormats[0].rule;
    expect(rule).toEqual({ kind: 'bar', color: '#638ec6', gradient: true });
  });

  it('are told from Lowest Value and Highest Value, in our files and others\'', async () => {
    for (const make of [(f: Files) => f, foreign]) {
      const auto = (await reopen(make(await saved(withBar({}))))).book;
      expect(bars(auto)).toEqual([0.9, 0.95, 1]);
      const ends = (await reopen(make(await saved(withBar({ min: { type: 'min' }, max: { type: 'max' } }))))).book;
      expect(ends.sheets[0].condFormats[0].rule).toMatchObject({ min: { type: 'min' }, max: { type: 'max' } });
      expect(bars(ends)).toEqual([0.02, 0.5, 1]);
      // one end alone
      const one = (await reopen(make(await saved(withBar({ max: { type: 'num', value: 200 } }))))).book;
      expect(one.sheets[0].condFormats[0].rule).toEqual({ kind: 'bar', color: '#638ec6', gradient: true, max: { type: 'num', value: 200 } });
    }
  });

  it('changed to Lowest Value in Excel are Excel\'s; one from a file saved here before stays Automatic', async () => {
    const f = await saved(withBar({}));
    edit(f, sheet, (t) => t.replace('type="autoMin"', 'type="min"'));
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ min: { type: 'min' } });
    const old = await saved(withBar({}));
    edit(old, sheet, (t) => t.replace(/<extLst>.*?<\/extLst>/g, ''));
    edit(old, 'customXml/item1.xml', (t) => t.replace(/,(&quot;|")cfX14\1:true/, ''));
    expect((await reopen(old)).book.sheets[0].condFormats[0].rule).toEqual({ kind: 'bar', color: '#638ec6', gradient: true });
  });

  it('with an Excel 2010 limit that is a formula are left out and said', async () => {
    const id = '{00000000-000E-0000-0000-000000000001}';
    const main = onCells(`<cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="${X14}"><x14:id>${id}</x14:id></ext></extLst></cfRule>`);
    const copy = (vo: string) => `<x14:conditionalFormatting xmlns:xm="${XM}"><x14:cfRule type="dataBar" id="${id}"><x14:dataBar>${vo}<x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>A1:A5</xm:sqref></x14:conditionalFormatting>`;
    const lost = await reopen(await withRules(main, copy('<x14:cfvo type="num"><xm:f>$D$1</xm:f></x14:cfvo>')));
    expect(lost.book.sheets[0].condFormats).toEqual([]);
    expect(lost.warnings.join(' ')).toMatch(CF_SAID);
    const kept = await reopen(await withRules(main, copy('<x14:cfvo type="num"><xm:f>2</xm:f></x14:cfvo>')));
    expect(kept.book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'bar', min: { type: 'num', value: 2 } });
  });
});

describe('1494 ▸ rules Excel stores only as Excel 2010 rules', () => {
  const only = (rule: string, sqref = 'A1:A5') => `<x14:conditionalFormatting xmlns:xm="${XM}">${rule}<xm:sqref>${sqref}</xm:sqref></x14:conditionalFormatting>`;
  const vos = (...at: (number | string)[]) => at.map((v) => `<x14:cfvo type="percent"><xm:f>${v}</xm:f></x14:cfvo>`).join('');
  const icons = (attrs: string, inner: string, priority = 1) => only(`<x14:cfRule type="iconSet" priority="${priority}" id="{00000000-000E-0000-0000-00000000000${priority}}"><x14:iconSet ${attrs}>${inner}</x14:iconSet></x14:cfRule>`);

  it('3 Stars are read, shown, and saved as Excel saves them', async () => {
    const { book, warnings } = await reopen(await withRules(onCells('<cfRule type="cellIs" dxfId="0" priority="2" operator="greaterThan"><formula>3</formula></cfRule>'), icons('iconSet="3Stars" showValue="0"', vos(0, 40, 80))));
    const stars = { kind: 'icons', set: 'stars', limits: [{ type: 'percent', value: 40 }, { type: 'percent', value: 80 }], iconOnly: true };
    // (in the order of their priorities, the main list's rule among them)
    expect(book.sheets[0].condFormats.map((x) => x.rule.kind)).toEqual(['icons', 'cells']);
    expect(book.sheets[0].condFormats[0].rule).toEqual(stars);
    expect(book.sheets[0].condLook(4, 0)?.icon).toEqual({ set: 'stars', level: 2 });
    expect(warnings.join(' ')).not.toMatch(CF_SAID);
    const f = await saved(book);
    expect(text(f, 'xl/worksheets/sheet1.xml')).toContain('iconSet="3Stars"');
    expect(text(f, 'xl/worksheets/sheet1.xml')).not.toContain('3Symbols2');
    // as Excel's copy alone says it (another program's file has no part of ours)
    expect((await reopen(foreign(f))).book.sheets[0].condFormats.map((x) => x.rule)).toMatchObject([stars, { kind: 'cells' }]);
  });

  it('others are counted, so opening says they are left out', async () => {
    const icon = '<x14:cfIcon iconSet="3Flags" iconId="0"/>';
    for (const rule of [icons('iconSet="3Triangles"', vos(0, 33, 67)), icons('iconSet="5Boxes"', vos(0, 20, 40, 60, 80)), icons('iconSet="3Stars" custom="1"', vos(0, 33, 67) + icon.repeat(3)), icons('iconSet="3Stars"', vos(0, '$D$1', 67)),
      only(`<x14:cfRule type="expression" priority="1" id="{0}"><xm:f>Other!$A$1&gt;0</xm:f></x14:cfRule>`)]) {
      const { book, warnings } = await reopen(await withRules('', rule));
      expect(book.sheets[0].condFormats, rule).toEqual([]);
      expect(warnings.join(' '), rule).toMatch(CF_SAID);
    }
  });

  it('stars from a file saved here before, given to Excel as 3 Symbols, stay stars', async () => {
    const wb = new Workbook(['Data']);
    put(wb.sheets[0], [['1'], ['2'], ['3']]);
    wb.sheets[0].setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 2, c2: 0 }], { kind: 'icons', set: 'stars', limits: [{ type: 'percent', value: 33 }, { type: 'percent', value: 67 }] })]);
    const f = await saved(wb);
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ set: 'stars' });
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/<extLst>.*<\/extLst>/, '')
      .replace('</sheetData>', '</sheetData><conditionalFormatting sqref="A1:A3"><cfRule type="iconSet" priority="1"><iconSet iconSet="3Symbols2"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>'));
    // (changed to 3 Symbols in Excel, in a file saved now: Excel's)
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ set: 'marks' });
    edit(f, 'customXml/item1.xml', (t) => t.replace(/,(&quot;|")cfX14\1:true/, ''));
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ set: 'stars' });
  });
});

// ---------------------------------------------------------------- V11-14

describe('1494 ▸ PivotTable filters on date fields', () => {
  // (5, 6 and 7 January 2024, the last at 10:20; day 45292 is 1 January 2024, so they are 45296 to 45298)
  const ISO = ['2024-01-05T00:00:00', '2024-01-06T00:00:00', '2024-01-07T10:20:00'];
  const pivotFile = async (over: Partial<PivotTable>, date1904 = false): Promise<Files> => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheets[0];
    put(s, [['Date', 'Yield'], ['2024-01-05', '10'], ['2024-01-06', '20'], ['2024-01-07 10:20', '40'], ['2024-01-05', '1']]);
    if (date1904) wb.date1904 = true;
    const pt: PivotTable = { id: newPivotId(), name: 'PivotTable1', source: '=Runs!$A$1:$B$5', at: { row: 0, col: 4 }, rows: [], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over };
    wb.edit('pivot', () => { const got = writePivot(s, pt); if (typeof got === 'string') throw new Error(got); });
    const f = foreign(await saved(wb));
    // Excel saves the dates of a cache as d items
    let k = 0;
    edit(f, 'xl/pivotCache/pivotCacheDefinition1.xml', (t) => t.replace(/<n v="4529[678][^"]*"\/>/g, () => `<d v="${ISO[k++]}"/>`));
    expect(k).toBe(3);
    return f;
  };
  /** The report's grand total after Refresh. */
  const total = (wb: Workbook) => {
    const s = wb.sheets[0];
    wb.edit('refresh', () => { writePivot(s, s.pivots[0]); });
    const at = [...s.cells].find(([, c]) => c.input === 'Grand Total')![0];
    return s.value(Math.floor(at / 16384), (at % 16384) + 1);
  };

  it.each([false, true])('unticked dates stay left out on Refresh, and hidden in the file saved next (counting from 1904: %s)', async (date1904) => {
    const f = await pivotFile({ rows: ['Date'], hidden: {} }, date1904);
    // (6 January and 7 January 10:20 unticked in Excel)
    edit(f, 'xl/pivotTables/pivotTable1.xml', (t) => t.replace('<item x="1"/>', '<item h="1" x="1"/>').replace('<item x="2"/>', '<item h="1" x="2"/>'));
    const { book } = await reopen(f);
    expect(book.sheets[0].pivots[0].hidden.Date).toHaveLength(2);
    expect(total(book)).toBe(11);
    expect(text(await saved(book), 'xl/pivotTables/pivotTable1.xml').match(/<item h="1"/g)).toHaveLength(2);
  });

  it('a time of day left out stays so when its cell has it to 15 figures, as Excel saves it', async () => {
    const f = await pivotFile({ rows: ['Date'], hidden: {} });
    edit(f, 'xl/pivotTables/pivotTable1.xml', (t) => t.replace('<item x="2"/>', '<item h="1" x="2"/>'));
    // (01:00: a third of the times of day don't end within 15 figures)
    edit(f, 'xl/pivotCache/pivotCacheDefinition1.xml', (t) => t.replace('2024-01-07T10:20:00', '2024-01-07T01:00:00'));
    let n = 0;
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/<v>45298\.\d+<\/v>/g, () => { n++; return '<v>45298.0416666667</v>'; }));
    expect(n).toBeGreaterThan(0);
    const { book } = await reopen(f);
    expect(total(book)).toBe(31);
  });

  it('a report filter on one date shows that date', async () => {
    const f = await pivotFile({ rows: [], filters: ['Date'], hidden: {} });
    edit(f, 'xl/pivotTables/pivotTable1.xml', (t) => t.replace(/<pageField fld="0"/, '<pageField fld="0" item="1"'));
    const { book } = await reopen(f);
    expect(book.sheets[0].pivots[0].hidden.Date.sort()).toEqual(['45296', String(Number((book.sheets[0].value(3, 0) as number).toPrecision(15)))]);
    const s = book.sheets[0];
    book.edit('refresh', () => { writePivot(s, s.pivots[0]); });
    expect([...s.values.values()].filter((v) => v === 20).length).toBeGreaterThan(1);
    expect([...s.values.values()]).not.toContain(71);
  });

  it('a damaged date, a time alone and a day before March 1900 are read as they are', () => {
    const doc = (items: string) => new DOMParser().parseFromString(`<pivotCacheDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cacheFields><cacheField name="When"><sharedItems>${items}</sharedItems></cacheField></cacheFields></pivotCacheDefinition>`, 'application/xml');
    expect(pivotCacheItems(doc('<d v="soon"/><d/><d v="1899-12-30T12:00:00"/><d v="1900-01-01T00:00:00"/><d v="1900-03-01T00:00:00"/>')).When.map(keyText)).toEqual(['soon', '(blank)', '0.5', '1', '61']);
    expect(readPivot(doc('<d/>'), null, 'Runs')).toBeNull();
  });
});

// ---------------------------------------------------------------- V11-18

describe('1494 ▸ pictures and shapes turned about 90 or 270 degrees', () => {
  // (the smallest PNG there is: one pixel)
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const drawing = 'xl/drawings/drawing1.xml';
  // rows of 20 px, columns of 64 px or as set
  const withObject = (o: Partial<SheetObject>): Workbook => {
    const wb = new Workbook(['Data']);
    wb.sheets[0].setObjects([{ id: newObjectId(), kind: 'picture', src: PNG, at: { row: 10, col: 3, dx: 8, dy: 5 }, w: 200, h: 100, ...o } as SheetObject]);
    return wb;
  };
  const px = (emu: string) => Number(emu) / 9525;
  /** The anchor's corners in pixels, on a sheet of standard columns and rows. */
  const box = (f: Files, colW: number, rowH: number) => {
    const c = (tag: string) => /<xdr:col>(\d+)<\/xdr:col><xdr:colOff>(-?\d+)<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row><xdr:rowOff>(-?\d+)</.exec(text(f, drawing).split(`<xdr:${tag}>`)[1])!;
    const a = c('from'), b = c('to');
    const x = Number(a[1]) * colW + px(a[2]), y = Number(a[3]) * rowH + px(a[4]);
    return { x, y, w: Number(b[1]) * colW + px(b[2]) - x, h: Number(b[3]) * rowH + px(b[4]) - y };
  };

  it.each([[90, true], [270, true], [45, true], [134, true], [135, false], [44, false], [180, false], [225, true], [315, false], [0, false]])('at %s degrees the anchor is the box Excel uses (turned a quarter: %s), and the object comes back as it was', async (rot, quarter) => {
    for (const kind of [{}, { kind: 'shape', shape: 'rect' }, { placement: 'absolute' }] as Partial<SheetObject>[]) {
      const was = withObject({ ...kind, ...(rot ? { rot } : {}) });
      const f = await saved(was);
      if (!kind.placement) {
        const plainBox = box(await saved(withObject(kind)), DEFAULT_COL_W, DEFAULT_ROW_H), b = box(f, DEFAULT_COL_W, DEFAULT_ROW_H);
        expect(plainBox).toMatchObject({ w: 200, h: 100 });
        // the same center, width and height exchanged
        expect([b.w, b.h, b.x + b.w / 2, b.y + b.h / 2]).toEqual([...(quarter ? [100, 200] : [200, 100]), plainBox.x + 100, plainBox.y + 50]);
      }
      // the object's own size stays in its xfrm
      expect(text(f, drawing)).toContain('<a:ext cx="1905000" cy="952500"/></a:xfrm>');
      const o = (await reopen(f)).book.sheets[0].objects[0];
      expect({ at: o.at, w: o.w, h: o.h, rot: o.rot ?? 0 }).toEqual({ at: was.sheets[0].objects[0].at, w: 200, h: 100, rot });
      // and saving it again writes the same drawing
      expect(text(await saved((await reopen(f)).book), drawing).replace(/ id="\d+"/g, '')).toBe(text(f, drawing).replace(/ id="\d+"/g, ''));
    }
  });

  it('against the sheet\'s corner, the box Excel anchors stays on the sheet and the object is where it was', async () => {
    // (its anchor starts at A1; its own box, 200 wide, starts 50 px left of the sheet)
    const f = await saved(withObject({ rot: 90, at: { row: 0, col: 0, dx: -50, dy: 50 } }));
    expect(box(f, DEFAULT_COL_W, DEFAULT_ROW_H)).toEqual({ x: 0, y: 0, w: 100, h: 200 });
    const o = (await reopen(f)).book.sheets[0].objects[0];
    expect([o.at.col, o.at.dx, o.w, o.h]).toEqual([0, -50, 200, 100]);
  });

  it('from a file saved here before, anchored unturned, keep their shape', async () => {
    const f = await saved(withObject({}));
    edit(f, drawing, (t) => t.replace('<a:xfrm>', '<a:xfrm rot="5400000">'));
    const o = (await reopen(f)).book.sheets[0].objects[0];
    expect([o.rot, o.w, o.h, o.at]).toEqual([90, 200, 100, { row: 10, col: 3, dx: 8, dy: 5 }]);
  });

  it('with a damaged turn or no size of their own still open', async () => {
    for (const [from, to] of [[/ rot="\d+"/, ' rot="NaN"'], [/ rot="\d+"/, ' rot="1e999"'], [/<a:ext [^>]*\/>/, '']] as const) {
      const f = await saved(withObject({ rot: 90 }));
      edit(f, drawing, (t) => t.replace(from, to));
      const o = (await reopen(f)).book.sheets[0].objects[0];
      expect(Number.isFinite(o.w + o.h + o.at.dx + o.at.dy + (o.rot ?? 0)), to).toBe(true);
    }
  });
});

// ---------------------------------------------------------------- V11-36

describe('1494 ▸ Excel\'s filter with (Blanks) unticked', () => {
  const sheet = 'xl/worksheets/sheet1.xml';
  /** A filtered sheet, saved without our part, with `custom` as its filter on column A (rows: 0, blank, 5, x). */
  const filtered = async (custom: string) => {
    const wb = new Workbook(['Data']);
    put(wb.sheets[0], [['Mass', 'Run'], ['0', 'a'], ['', 'b'], ['5', 'c'], ['x', 'd']]);
    wb.sheets[0].setFilter({ range: { r1: 0, c1: 0, r2: 4, c2: 1 }, conditions: {} });
    const f = foreign(await saved(wb));
    edit(f, sheet, (t) => t.replace(/<autoFilter ref="([^"]*)">?<?\/(?:autoFilter)?>/, `<autoFilter ref="$1"><filterColumn colId="0"><customFilters${custom.includes('><') ? ' and="1"' : ''}>${custom}</customFilters></filterColumn></autoFilter>`));
    return f;
  };
  const hiddenRows = (wb: Workbook) => [...wb.sheets[0].hiddenRows.keys()].sort();

  it('hides the blank rows, not those with 0, and is saved as Excel has it', async () => {
    const { book } = await reopen(await filtered('<customFilter operator="notEqual" val=" "/>'));
    const s = book.sheets[0];
    book.edit('Reapply', () => s.applyFilter());
    expect(hiddenRows(book)).toEqual([2]);
    const f = await saved(book);
    expect(text(f, sheet)).toContain('<customFilter operator="notEqual" val=" "/>');
    const back = (await reopen(foreign(f))).book;
    expect(back.sheets[0].filter?.conditions).toEqual(s.filter?.conditions);
  });

  it('with a second test, and beside a real "does not equal 0"', async () => {
    const both = (await reopen(await filtered('<customFilter operator="notEqual" val=" "/><customFilter operator="notEqual" val="0"/>'))).book;
    both.edit('Reapply', () => both.sheets[0].applyFilter());
    expect(hiddenRows(both)).toEqual([1, 2]);
    const zero = (await reopen(await filtered('<customFilter operator="notEqual" val="0"/>'))).book;
    zero.edit('Reapply', () => zero.sheets[0].applyFilter());
    expect(hiddenRows(zero)).toEqual([1]);
  });
});

// ---------------------------------------------------------------- rows put in and taken out in Excel

/**
 * Put `n` rows in before row `at` (1-based) of the file's `no`th sheet, `name`, or take out -n rows from it, as Excel
 * does: the sheet's cells move, and so do the references to it in the defined names (Chemweave's hidden one too, ECMA-376
 * Part 1, 18.2.5) and in the charts. Chemweave's own part is left alone, as Excel leaves it.
 */
function excelRows(f: Files, no: number, name: string, at: number, n: number): void {
  const gone = (r: number) => n < 0 && r >= at && r < at - n;
  const now = (r: number) => (r < at ? r : r + n);
  const sheet = `xl/worksheets/sheet${no}.xml`;
  edit(f, sheet, (t) => t.replace(/<row r="(\d+)".*?(?:<\/row>|\/>(?=<row|<\/sheetData))/gs, (all, r: string) => (gone(Number(r)) ? '' : all.replace(/(<row r="|<c r="[A-Z]+)(\d+)/g, (_, a: string, x: string) => a + now(Number(x)))))
    .replace(/(autoFilter ref|sqref)="([^"]*)"/g, (_, a: string, v: string) => `${a}="${v.replace(/([A-Z]+)(\d+):([A-Z]+)(\d+)/g, (_all, c: string, x: string, d: string, y: string) => `${c}${gone(Number(x)) ? at : now(Number(x))}:${d}${gone(Number(y)) ? at - 1 : now(Number(y))}`)}"`));
  const moved = (t: string) => t.split(`${name}!`).map((part, i) => {
    if (!i) return part;
    return part.replace(/^(\$?[A-Z]*\$?)(\d+)(?::(\$?[A-Z]*\$?)(\d+))?/, (all, a: string, x: string, b: string | undefined, y: string | undefined) => {
      if (/^\$?[A-Z]+\$?$/.test(all)) return all;
      let lo = Number(x), hi = Number(y ?? x);
      while (lo <= hi && gone(lo)) lo++;
      while (hi >= lo && gone(hi)) hi--;
      return lo > hi ? '#REF!' : `${a}${now(lo)}${b === undefined ? '' : `:${b}${now(hi)}`}`;
    });
  }).join(`${name}!`);
  const names = Object.keys(f).filter((k) => /^xl\/charts\/chart\d+\.xml$/.test(k));
  f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace(/(<definedName [^>]*>)([^<]*)/g, (_, tag: string, t: string) => tag + moved(t)));
  for (const k of names) f[k] = strToU8(text(f, k).replace(/<c:f>([^<]*)<\/c:f>/g, (_, t: string) => `<c:f>${moved(t)}</c:f>`));
}
/** Give a sheet another name, as Excel does: in the list of sheets, the defined names and the charts. */
function excelRename(f: Files, from: string, to: string): void {
  edit(f, 'xl/workbook.xml', (t) => t.replace(`<sheet name="${from}"`, `<sheet name="${to}"`).split(`${from}!`).join(`${to}!`));
  for (const k of Object.keys(f)) if (/^xl\/charts\/chart\d+\.xml$/.test(k)) f[k] = strToU8(text(f, k).split(`${from}!`).join(`${to}!`));
}

// ---------------------------------------------------------------- V11-24

describe('1494 ▸ a property column over a block of its own row, after rows change in Excel', () => {
  const file = async (formula = '=SUM(B2:C2)') => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    put(s, [['Run', 'x', 'y', 'Sum'], ['a', '1', '10'], ['b', '2', '20'], ['c', '3', '30']]);
    s.setColDef(3, { formula, firstRow: 1 });
    return saved(wb);
  };
  const column = (wb: Workbook, rows: number[]) => rows.map((r) => shows(wb.sheets[0], r, 3));

  it('a row put in under the header, between others or above the header moves no value to another row', async () => {
    for (const [at, rows, formula] of [[2, [2, 3, 4], '=SUM(B2:C2)'], [3, [1, 3, 4], '=SUM(B2:C2)'], [1, [2, 3, 4], '=SUM(B3:C3)']] as const) {
      const f = await file();
      excelRows(f, 1, 'Data', at, 1);
      const { book, warnings } = await reopen(f);
      expect(book.sheets[0].colDefs.get(3)?.formula, `row ${at}`).toBe(formula);
      expect(column(book, [...rows]), `row ${at}`).toEqual([11, 22, 33]);
      expect(warnings.join(' ')).not.toContain('changed in another program');
    }
  });

  it('the first row of data taken out keeps the formula', async () => {
    const f = await file();
    excelRows(f, 1, 'Data', 2, -1);
    const { book } = await reopen(f);
    expect(book.sheets[0].colDefs.get(3)).toMatchObject({ formula: '=SUM(B2:C2)', firstRow: 1 });
    expect(column(book, [1, 2])).toEqual([22, 33]);
  });

  it('a fixed end still goes where Excel moved it', async () => {
    const f = await file('=SUM(B$1:B2)');
    excelRows(f, 1, 'Data', 1, 2);
    expect((await reopen(f)).book.sheets[0].colDefs.get(3)).toMatchObject({ formula: '=SUM(B$3:B4)', firstRow: 3 });
  });

  it('a chemistry rule over a block of its own row keeps its formula too', async () => {
    const wb = new Workbook(['Data']);
    put(wb.sheets[0], [['A', 'B'], ['CCO', 'CO'], ['CO', 'CO'], ['CCO', 'CCO']]);
    const formula = '=SUM(MW($A2:$B2))>100';
    wb.sheets[0].setCondFormats([newCondFormat([{ r1: 1, c1: 0, r2: 3, c2: 1 }], { kind: 'formula', formula, look: { bold: true } })]);
    const f = await saved(wb);
    excelRows(f, 1, 'Data', 2, -1);
    const [cf] = (await reopen(f)).book.sheets[0].condFormats;
    expect(cf.rule).toMatchObject({ formula });
    expect(cf.ranges).toEqual([{ r1: 1, c1: 0, r2: 2, c2: 1 }]);
  });
});

// ---------------------------------------------------------------- V11-31

/** Data on one sheet: routes with a solvent and a yield, in A1:C6. */
const RUNS = [['Catalyst', 'Solvent', 'Yield'], ['Pd', 'THF', '80'], ['Pd', 'DMF', '70'], ['Ni', 'THF', '62'], ['Cu', 'DMF', '50'], ['Ni', 'DMF', '40']];

describe('1494 ▸ a dashboard\'s tiles after Excel moves or renames their data', () => {
  const file = async () => {
    const wb = new Workbook(['Data']);
    put(wb.sheets[0], RUNS);
    const chart = chartFromRange(wb.sheets[0], { r1: 0, c1: 1, r2: 5, c2: 2 }, 'column');
    wb.edit('dash', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: ([
      { kind: 'table', source: { range: '=Data!A1:C6' } }, { kind: 'slicer', source: { range: '=Data!$A$1:$C$6' }, column: 'Catalyst' },
      { kind: 'kpi', agg: 'sum', formula: '=SUM(Data!C2:C6)' }, { kind: 'chart', chart }, { kind: 'text', text: 'Data!C2' },
    ] as Partial<Tile>[]).map((t, i) => ({ id: newTileId(), x: 0, y: i * 4, w: 6, h: 4, ...t }) as Tile) }));
    return saved(wb);
  };
  const refs = (d: Dashboard | null) => d!.tiles.map((t) => (t.kind === 'chart' ? t.chart.series[0].y : t.kind === 'kpi' ? t.formula : t.kind === 'text' ? t.text : t.source.range));

  it('follow rows put in above and inside the data', async () => {
    const above = await file();
    excelRows(above, 1, 'Data', 1, 3);
    expect(refs((await reopen(above)).book.sheets[1].dashboard)).toEqual(['=Data!A4:C9', '=Data!$A$4:$C$9', '=SUM(Data!C5:C9)', '=Data!$C$5:$C$9', 'Data!C2']);
    const inside = await file();
    excelRows(inside, 1, 'Data', 4, 2);
    expect(refs((await reopen(inside)).book.sheets[1].dashboard)).toEqual(['=Data!A1:C8', '=Data!$A$1:$C$8', '=SUM(Data!C2:C8)', '=Data!$C$2:$C$8', 'Data!C2']);
  });

  it('shrink with rows taken out, at their end too', async () => {
    const f = await file();
    excelRows(f, 1, 'Data', 6, -1);
    expect(refs((await reopen(f)).book.sheets[1].dashboard)).toEqual(['=Data!A1:C5', '=Data!$A$1:$C$5', '=SUM(Data!C2:C5)', '=Data!$C$2:$C$5', 'Data!C2']);
  });

  it('follow a column put in before the data', async () => {
    const f = await file();
    // what Excel does to the hidden name when a column is put in before A
    edit(f, 'xl/workbook.xml', (t) => t.replace(/(Data!)\$([A-Y]):\$([A-Y])/g, (_, name: string, a: string, b: string) => `${name}$${String.fromCharCode(a.charCodeAt(0) + 1)}:$${String.fromCharCode(b.charCodeAt(0) + 1)}`));
    expect(refs((await reopen(f)).book.sheets[1].dashboard)).toEqual(['=Data!B1:D6', '=Data!$B$1:$D$6', '=SUM(Data!D2:D6)', '=Data!$D$2:$D$6', 'Data!C2']);
  });

  it('follow their sheet\'s new name, with rows put in as well', async () => {
    const f = await file();
    excelRename(f, 'Data', 'Runs');
    excelRows(f, 1, 'Runs', 1, 1);
    const { book } = await reopen(f);
    expect(refs(book.sheets[1].dashboard)).toEqual(['=Runs!A2:C7', '=Runs!$A$2:$C$7', '=SUM(Runs!C3:C7)', '=Runs!$C$3:$C$7', 'Data!C2']);
    // saved and opened again, nothing more moves
    expect(refs((await reopen(await saved(book))).book.sheets[1].dashboard)).toEqual(refs(book.sheets[1].dashboard));
  });

  it('are as they were when Excel changed nothing', async () => {
    expect(refs((await reopen(await file())).book.sheets[1].dashboard)).toEqual(['=Data!A1:C6', '=Data!$A$1:$C$6', '=SUM(Data!C2:C6)', '=Data!$C$2:$C$6', 'Data!C2']);
  });
});

// ---------------------------------------------------------------- V11-35

describe('1494 ▸ charts Excel has no kind or fit for, after Excel moves or renames their data', () => {
  const file = async (kind: Chart['kind'], R: { r1: number; c1: number; r2: number; c2: number }, change: (c: Chart) => Chart = (c) => c, elsewhere = false) => {
    const wb = new Workbook(elsewhere ? ['Data', 'Plots'] : ['Data']);
    put(wb.sheets[0], RUNS);
    put(wb.sheets[0], [...RUNS.map(() => []), ...[['x', 'y'], ['1', '2'], ['2', '4.1'], ['3', '7.9'], ['4', '16.2']]]);
    wb.sheets[elsewhere ? 1 : 0].setCharts([change(chartFromRange(wb.sheets[0], R, kind))]);
    return saved(wb);
  };
  const levels = { r1: 0, c1: 0, r2: 5, c2: 2 }, xy = { r1: 6, c1: 0, r2: 10, c2: 1 };
  const withFit = (c: Chart): Chart => ({ ...c, series: c.series.map((s) => ({ ...s, fit: { kind: 'arrhenius' } }) as typeof s) });

  it.each([['sankey', false], ['treemap', true], ['decomp', false]] as const)('a %s chart stays one (on another sheet: %s)', async (kind, elsewhere) => {
    for (const change of [(f: Files) => excelRows(f, 1, 'Data', 1, 2), (f: Files) => excelRows(f, 1, 'Data', 3, 1), (f: Files) => excelRows(f, 1, 'Data', 2, -1), (f: Files) => excelRename(f, 'Data', 'Runs')]) {
      const f = await file(kind, levels, undefined, elsewhere);
      change(f);
      const { book } = await reopen(f);
      const c = book.sheets[elsewhere ? 1 : 0].charts[0];
      expect(c.kind).toBe(kind);
      // reading the cells Excel's own chart part reads
      expect(text(f, 'xl/charts/chart1.xml')).toContain(`<c:f>${c.series[0].y.slice(1)}</c:f>`);
    }
  });

  it('an Arrhenius fit stays; a chart pointed at other cells in Excel is Excel\'s', async () => {
    const f = await file('scatter', xy, withFit);
    excelRows(f, 1, 'Data', 2, 1);
    const c = (await reopen(f)).book.sheets[0].charts[0];
    expect(c.series[0]).toMatchObject({ y: '=Data!$B$9:$B$12', fit: { kind: 'arrhenius' } });
    const other = await file('scatter', xy, withFit);
    edit(other, 'xl/charts/chart1.xml', (t) => t.replace(/\$B\$8:\$B\$11/g, '$B$8:$B$10').replace(/\$A\$8:\$A\$11/g, '$A$8:$A$10'));
    expect((await reopen(other)).book.sheets[0].charts[0].series[0].fit?.kind).not.toBe('arrhenius');
  });
});
