// @vitest-environment jsdom
//
// Coordinators #2435: array formulas that would fill more cells than there is memory for, #SPILL! as in Excel
// ("Spilled array formula ran out of memory", Microsoft's list of the causes of #SPILL!). The numbers are made up, not chemistry.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { CellError } from '../src/sheet/values';
import { Workbook, type Sheet } from '../src/sheet/workbook';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rels = (x: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
/** A workbook of one sheet with these rows. */
const excel = (rows: string) => zipSync(Object.fromEntries(Object.entries({
  '_rels/.rels': rels(`<Relationship Id="a" Type="${R}/officeDocument" Target="xl/workbook.xml"/>`),
  'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(`<Relationship Id="r1" Type="${R}/worksheet" Target="worksheets/s1.xml"/>`),
  'xl/worksheets/s1.xml': `<worksheet xmlns="${M}"><sheetData>${rows}</sheetData></worksheet>`,
}).map(([k, v]) => [k, strToU8(v)])));
const shown = (s: Sheet, r: number, c: number) => { const v = s.value(r, c); return v instanceof CellError ? v.code : v; };

describe('an array formula that would fill millions of cells', () => {
  it('is #SPILL! in its cell, in a file, with the rest of the sheet as it was', async () => {
    // (seven whole columns: one more than there is room for)
    const { book } = await readXlsx(excel('<row r="1"><c r="A1"><f t="array" ref="A1:G1048576">1+1</f><v>2</v></c><c r="I1"><f t="array" ref="I1:J2">1+2</f><v>3</v></c><c r="L1"><f>I1*2</f><v>6</v></c></row>'));
    const s = book.sheet;
    expect([[0, 0], [0, 1], [0, 8], [1, 9], [0, 11]].map(([r, c]) => shown(s, r, c))).toEqual(['#SPILL!', null, 3, 3, 6]);
    // (saved again it is the same array formula)
    expect(strFromU8(unzipSync(await writeXlsx(book, {} as never))['xl/worksheets/sheet1.xml'])).toMatch(/<f t="array" ref="A1:G1048576">1\+1<\/f>/);
  }, 60_000);

  it('fills its cells once there is room for them', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => s.setCell(0, 0, { input: '=1+1', array: { rows: 1_048_576, cols: 7 } }));
    expect(shown(s, 0, 0)).toBe('#SPILL!');
    wb.edit('smaller', () => s.setCell(0, 0, { input: '=1+2', array: { rows: 2, cols: 2 } }));
    expect([shown(s, 0, 0), shown(s, 1, 1)]).toEqual([3, 3]);
  }, 60_000);
});
