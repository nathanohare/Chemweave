// @vitest-environment jsdom
//
// One short range of columns in an Excel or OpenDocument file sets all 16,384 columns of a sheet, so a small file with
// many sheets could ask for millions of widths: past the room for them a sheet has those of its first 256 columns
// (A to IV), then none, and it is said. A width and a look for every column are common, so hundreds of sheets may have them. The files are
// built here, with the element names of ECMA-376 Part 1 (18.3.1.13, col) and OpenDocument 1.3 Part 3 (9.1.6, table-column).

import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readXlsx } from '../src/io/xlsx';
import { readOds } from '../src/io/ods';
import { ColumnRoom } from '../src/io/repeat-room';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const zip = (f: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])));
const rels = (x: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
const each = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const CUT = 'This file sets the widths, formatting, hiding or grouping of a great many columns. On some sheets they were left out past column IV, or for all columns; the cells were read.';
const ALL = 16_384;

describe('Excel: ranges of columns over many sheets', () => {
  const open = (n: number, col: string) => readXlsx(zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': rels(`<Relationship Id="a" Type="${R}/officeDocument" Target="xl/workbook.xml"/>`),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${each(n, (i) => `<sheet name="S${i}" sheetId="${i + 1}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(each(n, (i) => `<Relationship Id="r${i}" Type="${R}/worksheet" Target="worksheets/s${i}.xml"/>`).join('')),
    ...Object.fromEntries(each(n, (i) => [`xl/worksheets/s${i}.xml`, `<worksheet xmlns="${M}"><cols><col min="1" max="${ALL}" ${col}/></cols><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`])),
  }));

  it('a width for every column of 70 sheets, or a width and hiding, is kept', async () => {
    const wide = await open(70, 'width="20" customWidth="1"'), two = await open(70, 'width="20" customWidth="1" hidden="1"');
    expect(wide.book.sheets.every((s) => s.colWidths.size === ALL)).toBe(true);
    expect(two.book.sheets.every((s) => s.colWidths.size === ALL && s.hiddenCols.size === ALL)).toBe(true);
    expect([...wide.warnings, ...two.warnings]).toEqual([]);
    expect(wide.book.canUndo()).toBe(false);
  });
  it('a grouping level below none is none', async () => {
    for (const lv of ['-1', '-3.5', 'x', '0.4']) expect((await open(1, `outlineLevel="${lv}"`)).book.sheets[0].colLevels.size, lv).toBe(0);
    expect((await open(1, 'outlineLevel="9"')).book.sheets[0].colLevels.get(0)).toBe(7);
  });
  it('past the room, a sheet keeps those of its first 256 columns, and it is said', async () => {
    const got = await open(130, 'width="20" hidden="1" outlineLevel="1" collapsed="1"');
    expect(got.book.sheets.map((s) => s.hiddenCols.size)).toEqual([...Array(128).fill(ALL), 256, 256]);
    expect(got.book.sheets[129].colLevels.size).toBe(256);
    expect(got.book.sheets[129].value(0, 0)).toBe(1);
    expect(got.warnings).toEqual([CUT]);
  }, 30_000);
});

describe('the room for column settings', () => {
  it('is 512 whole sheets, then the first 256 columns of each, then none', () => {
    const room = new ColumnRoom();
    for (let i = 0; i < 512; i++) expect(room.upTo(0, ALL - 1, 1)).toBe(ALL - 1);
    expect(room.cut).toBe(false);
    expect(room.upTo(300, 310, 1)).toBe(299);
    expect(room.cut).toBe(true);
    const more = each(10_000, () => room.upTo(0, ALL - 1, 1));
    expect(more[0]).toBe(255);
    expect(more[9_999]).toBe(-1);
    expect(room.taken).toBe((512 + 128) * ALL);
  });
  it('a range without settings takes none', () => {
    const room = new ColumnRoom();
    expect(room.upTo(0, ALL - 1, 0)).toBe(ALL - 1);
    expect(room.taken).toBe(0);
  });
});

describe('OpenDocument: hidden columns over many sheets', () => {
  const O = 'urn:oasis:names:tc:opendocument:xmlns:';
  const open = (n: number) => readOds(zip({
    mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
    'content.xml': `<office:document-content xmlns:office="${O}office:1.0" xmlns:table="${O}table:1.0"><office:body><office:spreadsheet>${each(n, (i) => `<table:table table:name="S${i}"><table:table-column table:visibility="collapse" table:number-columns-repeated="${ALL}"/></table:table>`).join('')}</office:spreadsheet></office:body></office:document-content>`,
  }));
  it('have the same room', async () => {
    const some = await open(70), many = await open(9_000);
    expect(some.book.sheets.every((s) => s.hiddenCols.size === ALL)).toBe(true);
    expect(some.warnings).not.toContain(CUT);
    const sizes = many.book.sheets.map((s) => s.hiddenCols.size);
    expect([sizes[0], sizes[511], sizes[512], sizes[8_999]]).toEqual([ALL, ALL, 256, 0]);
    expect(many.warnings).toContain(CUT);
  }, 60_000);
});
