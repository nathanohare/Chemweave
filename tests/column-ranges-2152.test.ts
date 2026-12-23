// @vitest-environment jsdom
//
// One short range of columns in an Excel or OpenDocument file sets all 16,384 columns of a sheet, so a small file with
// many sheets could ask for millions of widths: past the room for them each sheet has those of its first 256 columns
// (A to IV), and it is said. A width for every column of a sheet is common, so many sheets may have one. The files are
// built here, with the element names of ECMA-376 Part 1 (18.3.1.13, col) and OpenDocument 1.3 Part 3 (9.1.6, table-column).

import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readXlsx } from '../src/io/xlsx';
import { readOds } from '../src/io/ods';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const zip = (f: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])));
const rels = (x: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
const each = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const CUT = 'This file gives widths, formatting, hiding or grouping to a great many columns. On some sheets they were left out past column IV; the cells were read.';
const ALL = 16_384;

describe('Excel: ranges of columns over many sheets', () => {
  const open = (n: number, col: string) => readXlsx(zip({
    '_rels/.rels': rels(`<Relationship Id="a" Type="${R}/officeDocument" Target="xl/workbook.xml"/>`),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${each(n, (i) => `<sheet name="S${i}" sheetId="${i + 1}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(each(n, (i) => `<Relationship Id="r${i}" Type="${R}/worksheet" Target="worksheets/s${i}.xml"/>`).join('')),
    ...Object.fromEntries(each(n, (i) => [`xl/worksheets/s${i}.xml`, `<worksheet xmlns="${M}"><cols><col min="1" max="${ALL}" ${col}/></cols><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`])),
  }));

  it('60 sheets with a width for every column keep them all', async () => {
    const got = await open(60, 'width="20" customWidth="1"');
    expect(got.book.sheets.every((s) => s.colWidths.size === ALL)).toBe(true);
    expect(got.warnings).toEqual([]);
  });
  it('past the room, a sheet keeps those of its first 256 columns, and it is said', async () => {
    const got = await open(70, 'width="20" customWidth="1"');
    expect(got.book.sheets.map((s) => s.colWidths.size)).toEqual([...Array(64).fill(ALL), ...Array(6).fill(256)]);
    expect(got.book.sheets[69].value(0, 0)).toBe(1);
    expect(got.warnings).toEqual([CUT]);
  });
  it('each setting of a column counts, and the usual width takes no room', async () => {
    const four = await open(18, 'width="20" hidden="1" outlineLevel="1" collapsed="1"');
    expect(four.book.sheets.map((s) => s.hiddenCols.size)).toEqual([...Array(16).fill(ALL), 256, 256]);
    expect(four.book.sheets[17].colLevels.size).toBe(256);
    expect((await open(70, 'width="9.140625"')).warnings).toEqual([]);
  });
});

describe('OpenDocument: hidden columns over many sheets', () => {
  const O = 'urn:oasis:names:tc:opendocument:xmlns:';
  const open = (n: number) => readOds(zip({
    mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
    'content.xml': `<office:document-content xmlns:office="${O}office:1.0" xmlns:table="${O}table:1.0"><office:body><office:spreadsheet>${each(n, (i) => `<table:table table:name="S${i}"><table:table-column table:visibility="collapse" table:number-columns-repeated="${ALL}"/></table:table>`).join('')}</office:spreadsheet></office:body></office:document-content>`,
  }));
  it('have the same room', async () => {
    const some = await open(20), many = await open(66);
    expect(some.book.sheets.every((s) => s.hiddenCols.size === ALL)).toBe(true);
    expect(some.warnings).not.toContain(CUT);
    expect(many.book.sheets.map((s) => s.hiddenCols.size)).toEqual([...Array(64).fill(ALL), 256, 256]);
    expect(many.warnings).toContain(CUT);
  });
});
