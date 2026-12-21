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
