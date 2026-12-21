// @vitest-environment jsdom
//
// What the reviews of the Excel and .ods mediums found (issue 1494), and links in .ods cells. Every file is built in the
// test: OpenDocument XML laid out as the OpenDocument 1.3 standard (OASIS, Parts 3 and 4) describes, and Excel files
// written by Chemweave and then changed the way Excel changes them (ECMA-376 Part 1, MS-XLSX).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readOds } from '../src/io/ods';
import { isError } from '../src/sheet/values';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { newObjectId, type SheetObject } from '../src/sheet/sheet-objects';
import { newCondFormat, type CfRule } from '../src/sheet/conditional';
import { chartFromRange } from '../src/sheet/chart';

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

const ODS_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
/** An .ods file of the `body` of its office:spreadsheet. */
const ods = (body: string): Uint8Array => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODS_NS}><office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`),
});
const oNum = (v: number, attrs = '') => `<table:table-cell ${attrs} office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;
const oF = (f: string) => `<table:table-cell table:formula="of:${f}" office:value-type="float" office:value="0"/>`;
const oRow = (cells: string, attrs = '') => `<table:table-row ${attrs}>${cells}</table:table-row>`;
const oTable = (name: string, inner: string) => `<table:table table:name="${name}">${inner}</table:table>`;

// ---------------------------------------------------------------- .ods names

describe('1494 review ▸ names in .ods files', () => {
  const names = (inner: string) => `<table:named-expressions>${inner}</table:named-expressions>`;
  const range = (name: string, at: string, base = '$Data.$A$1') => `<table:named-range table:name="${name}"${base ? ` table:base-cell-address="${base}"` : ''} table:cell-range-address="${at}"/>`;
  const expr = (name: string, f: string, base = '$Data.$A$1') => `<table:named-expression table:name="${name}" table:base-cell-address="${base}" table:expression="${f}"/>`;
  const database = (name: string, at: string) => `<table:database-range table:name="${name}" table:target-range-address="${at}"/>`;
  const data = oTable('Data', [1, 2, 4].map((n) => oRow(oNum(n) + oNum(n * 10))).join(''));
  const listed = (wb: Workbook) => wb.names.map((n) => [n.name, n.formula]);
  /** The names as the saved Excel file has them. */
  const written = async (wb: Workbook) => [...text(await saved(wb), 'xl/workbook.xml').matchAll(/<definedName name="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);

  it('joined blocks are written with Excel\'s comma and space', async () => {
    const { book, warnings } = readOds(ods(data + names(expr('Uni', 'of:=[$Data.$A$1]~[$Data.$B$1:.$B$2]') + expr('Shared', 'of:=[$Data.$A$1:.$B$2] ! [$Data.$B$1:.$B$3]'))));
    const want = [['Uni', 'Data!$A$1,Data!$B$1:$B$2'], ['Shared', 'Data!$A$1:$B$2 Data!$B$1:$B$3']];
    expect(listed(book)).toEqual(want.map(([n, f]) => [n, `=${f}`]));
    expect(await written(book)).toEqual(want);
    expect(warnings.some((w) => /name/.test(w))).toBe(false);
    expect(listed((await reopen(await saved(book))).book)).toEqual(listed(book));
  });

  it('joined blocks inside a function are in brackets, in a name and in a cell', () => {
    const { book } = readOds(ods(oTable('Data', oRow(oNum(1) + oNum(2) + oF('=SUM([.A1]~[.B1])'))) + names(expr('Total', 'of:=SUM([$Data.$A$1]~[$Data.$B$1])*2'))));
    expect(book.sheets[0].cell(0, 2)?.input).toBe('=SUM((A1,B1))');
    expect(listed(book)).toEqual([['Total', '=SUM((Data!$A$1,Data!$B$1))*2']]);
  });

  it('a reference to a sheet or cells that are gone is #REF!, in a cell too', async () => {
    const { book } = readOds(ods(oTable('Data', oRow(oNum(1) + oF('=[$#REF!.$A$1]') + oF('=[.#REF!$1]*2'))) + names(expr('Gone', 'of:=[$#REF!.$A$1]+1') + range('Cells', '$Data.$A$#REF!'))));
    expect([1, 2].map((c) => book.sheets[0].cell(0, c)?.input)).toEqual(['=#REF!', '=#REF!*2']);
    expect(await written(book)).toEqual([['Gone', '#REF!+1'], ['Cells', '#REF!']]);
  });

  it.each([
    ['nothing', 'of:='], ['another file\'s cell', 'of:=[\'file:///runs.ods\'#$Data.$A$1]'], ['a sheet there isn\'t', 'of:=[$Other.$A$1]'],
    ['blocks of which one is on a sheet there isn\'t', 'of:=[$Data.$A$1]~[$Other.$A$1]'], ['a formula cut short', 'of:=1+'], ['LibreOffice\'s own error', 'of:=#ERR520!'],
  ])('a name for %s is left out and said', async (_what, f) => {
    const { book, warnings } = readOds(ods(data + names(expr('Bad', f) + expr('Good', 'of:=2'))));
    expect(listed(book)).toEqual([['Good', '=2']]);
    expect(await written(book)).toEqual([['Good', '2']]);
    expect(warnings.join(' ')).toContain('1 name was left out, as what it stands for can\'t be kept');
  });

  it('a range across sheets and a name with letters past A to Z are kept', async () => {
    const { book } = readOds(ods(data + oTable('Größen', oRow(oNum(5))) + names(expr('Across', 'of:=SUM([$Data.$A$1:$Größen.$A$1])') + range('Größe', '$Größen.$A$1') + expr('Doppelt', 'of:=Größe*2'))));
    expect(await written(book)).toEqual([['Across', 'SUM(\'Data:Größen\'!$A$1:$A$1)'], ['Größe', '\'Größen\'!$A$1'], ['Doppelt', 'Größe*2']]);
  });

  it('counted from their base cell are left out and said; with no base cell their cells are fixed', async () => {
    // (Part 3, table:base-cell-address: Left1, written for C2, is the cell to the left of the one using it)
    const { book, warnings } = readOds(ods(data + names(range('Left1', '$Data.B2', '$Data.$C$2') + expr('Up', 'of:=[.A$1]*2', '$Data.$C$3') + range('Plain', 'Data.A1:Data.A3', ''))));
    expect(listed(book)).toEqual([['Plain', '=Data!$A$1:$A$3']]);
    expect(warnings.join(' ')).toContain('2 names were left out, as what they stand for can\'t be kept');
  });

  it('database ranges work as names; LibreOffice\'s own, and those with a named range of the same name, are passed over', async () => {
    const f = oTable('Data', oRow(oNum(1) + oF('=SUM(Runs)')) + oRow(oNum(2)) + oRow(oNum(4)));
    const { book, warnings } = readOds(ods(f + names(range('Twice', '$Data.$A$1'))
      + `<table:database-ranges>${database('Runs', 'Data.A1:Data.A3')}${database('__Anonymous_Sheet_DB__0', 'Data.A1:Data.A3')}${database('My runs', 'Data.A1:Data.A3')}${database('TWICE', 'Data.A2:Data.A2')}${database('None', '')}</table:database-ranges>`));
    expect(shows(book.sheets[0], 0, 1)).toBe(7);
    expect(listed(book)).toEqual([['Twice', '=Data!$A$1'], ['Runs', '=Data!$A$1:$A$3']]);
    expect(warnings.some((w) => /name/.test(w))).toBe(false);
    expect(shows((await reopen(await saved(book))).book.sheets[0], 0, 1)).toBe(7);
  });
});

// ---------------------------------------------------------------- turned objects at the sheet's edge

describe('1494 review ▸ turned pictures and shapes at the sheet\'s top and left edges', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const drawing = 'xl/drawings/drawing1.xml';
  const at = (row: number, col: number, dx = 0, dy = 0) => ({ row, col, dx, dy });
  const withObject = (o: Partial<SheetObject>, change?: (s: Sheet) => void): Workbook => {
    const wb = new Workbook(['Data']);
    change?.(wb.sheets[0]);
    wb.sheets[0].setObjects([{ id: newObjectId(), kind: 'picture', src: PNG, at: at(0, 0), w: 400, h: 100, rot: 90, ...o } as SheetObject]);
    return wb;
  };
  const place = (wb: Workbook) => { const { at: a, w, h } = wb.sheets[0].objects[0]; return { ...a, w, h }; };

  it.each([
    ['a wide one at A1', { w: 400, h: 100 }], ['a tall one at A1', { w: 100, h: 200, rot: 270 }], ['a shape', { kind: 'shape', shape: 'rect' }],
    ['one that doesn\'t move with cells', { placement: 'absolute' }], ['one a little way in', { at: at(1, 1, 7, 3), w: 300, h: 40 }], ['a tall one in column B', { at: at(12, 1, 5, 0), w: 60, h: 300 }],
  ] as [string, Partial<SheetObject>][])('%s stays where it is, saved twice', async (_what, o) => {
    const was = withObject(o);
    const f = await saved(was);
    const back = (await reopen(f)).book;
    expect(place(back)).toEqual(place(was));
    expect(place((await reopen(await saved(back))).book)).toEqual(place(was));
    // Excel's anchor has no place before the first row or column
    expect(text(f, drawing)).not.toMatch(/<xdr:(?:row|col|rowOff|colOff)>-|<xdr:pos [^>]*="-/);
  });

  it('with the first column hidden too', async () => {
    const was = withObject({ at: at(5, 1), w: 100, h: 200 }, (s) => s.setColHidden(0, true));
    expect(place((await reopen(await saved(was))).book)).toEqual(place(was));
  });

  it('moved in Excel, or with a damaged place, is where its anchor says', async () => {
    // (moved four rows down: the anchor counts, whatever the xfrm still says)
    const f = await saved(withObject({}));
    edit(f, drawing, (t) => t.replace(/<xdr:row>(\d+)</g, (_, r: string) => `<xdr:row>${Number(r) + 4}<`));
    // its box is 100 x 400 from the top of row 5, so the object itself starts 150 px further down
    expect(place((await reopen(f)).book)).toMatchObject({ row: 4 + Math.floor(150 / DEFAULT_ROW_H), dy: 150 % DEFAULT_ROW_H, w: 400, h: 100 });
    for (const y of ['-99999999999999', 'NaN', '1e999']) {
      const g = await saved(withObject({}));
      edit(g, drawing, (t) => t.replace(/(<a:off x="[^"]*" y=)"[^"]*"/, `$1"${y}"`));
      expect(place((await reopen(g)).book), y).toMatchObject({ row: Math.floor(150 / DEFAULT_ROW_H), dy: 150 % DEFAULT_ROW_H });
    }
    expect(DEFAULT_COL_W).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- conditional formatting

describe('1494 review ▸ conditional formatting', () => {
  const sheet = 'xl/worksheets/sheet1.xml';
  const withRule = async (rule: CfRule): Promise<Files> => {
    const wb = new Workbook(['Data']);
    ['alpha', 'beta', '3', '4'].forEach((x, r) => wb.sheets[0].setInput(r, 0, x));
    wb.sheets[0].setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 3, c2: 0 }], rule)]);
    return saved(wb);
  };
  const rules = async (f: Files) => (await reopen(f)).book.sheets[0].condFormats.map((c) => c.rule);
  const look = { bold: true };

  it.each([['begins', 'be', 'LEFT(A1,LEN("be"))', 'LEFT(A1,2)'], ['ends', 'ta', 'RIGHT(A1,LEN("ta"))', 'RIGHT(A1,2)']] as const)('a %s rule whose formula counts the letters is still one on text', async (op, words, long, counted) => {
    const f = await withRule({ kind: 'text', op, text: words, look });
    edit(f, sheet, (t) => t.replace(long.replace(/"/g, '&quot;'), counted).replace(long, counted));
    expect(await rules(f)).toEqual([{ kind: 'text', op, text: words, look }]);
    // (another count tests something else: Excel's formula is what counts)
    edit(f, sheet, (t) => t.replace(counted, counted.replace('2', '3')));
    expect((await rules(f))[0].kind).toBe('formula');
  });

  it('a data bar\'s copy for Excel 2010 runs the cell\'s whole width (MS-XLSX x14:dataBar: 10 and 90 percent where not said)', async () => {
    const copy = /<x14:dataBar[^>]*>/.exec(text(await withRule({ kind: 'bar', color: '#638ec6', gradient: true }), sheet))![0];
    expect(copy).toContain(' minLength="0"');
    expect(copy).toContain(' maxLength="100"');
  });

  it.each(['num', 'percent', 'percentile'])('a %s limit with no number is left out and said, not read as 0', async (type) => {
    for (const val of ['', ' val=""', ' val=" "']) {
      const f = await withRule({ kind: 'average', look });
      edit(f, sheet, (t) => t.replace(/<conditionalFormatting.*<\/conditionalFormatting>/, `<conditionalFormatting sqref="A1:A4"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="${type}"${val}/><cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>`));
      const { book, warnings } = await reopen(f);
      expect(book.sheets[0].condFormats).toEqual([]);
      expect(warnings.join(' ')).toMatch(/some conditional formatting rules/);
    }
  });
});

// ---------------------------------------------------------------- charts read by relative references

describe('1494 review ▸ a chart reading its own sheet without $', () => {
  it.each(['', 'Data!'])('follows rows put in above its data in Excel (sheet named: "%s")', async (pre) => {
    const wb = new Workbook(['Data']), s = wb.sheets[0];
    [['x', 'y'], ['1', '2'], ['2', '4'], ['3', '8']].forEach((row, r) => row.forEach((x, c) => s.setInput(r, c, x)));
    const chart = chartFromRange(s, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'scatter');
    s.setCharts([{ ...chart, series: chart.series.map((x) => ({ ...x, name: `=${pre}B1`, y: `=${pre}B2:B4`, fit: { kind: 'arrhenius' } }) as typeof x) }]);
    const f = await saved(wb);
    // what Excel does when two rows are put in at the top: the hidden name's rows and the chart's own references move
    edit(f, 'xl/workbook.xml', (t) => t.replace(/\$(\d+):\$(\d+)/g, (_, a: string, b: string) => `$${Number(a) + 2}:$${Number(b) + 2}`));
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/<c:f>([^<]*)<\/c:f>/g, (_, ref: string) => `<c:f>${ref.replace(/([AB]\$?)(\d)/g, (_m, c: string, r: string) => `${c}${Number(r) + 2}`)}</c:f>`));
    expect((await reopen(f)).book.sheets[0].charts[0].series[0]).toMatchObject({ name: `=${pre}B3`, y: `=${pre}B4:B6`, fit: { kind: 'arrhenius' } });
  });
});
