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
import { isError } from '../src/sheet/values';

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
