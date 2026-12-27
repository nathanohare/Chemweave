// @vitest-environment jsdom
//
// Coordinators #2435: array formulas that would fill more cells than there is memory for, #SPILL! as in Excel
// ("Spilled array formula ran out of memory", Microsoft's list of the causes of #SPILL!). The numbers are made up, not chemistry.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { keyOf } from '../src/sheet/refs';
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

  it('fills its cells once another array gives up its room', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => {
      s.setCell(0, 0, { input: '=1+1', array: { rows: 1_048_576, cols: 3 } });
      s.setCell(0, 8, { input: '=1+2', array: { rows: 900_000, cols: 1 } });
    });
    expect([shown(s, 0, 8), s.spillAt(0, 8)?.blocked]).toEqual(['#SPILL!', true]);
    // (the same formula over fewer cells)
    wb.edit('smaller', () => s.setCell(0, 0, { input: '=1+1', array: { rows: 1, cols: 1 } }));
    expect([shown(s, 0, 8), shown(s, 899_999, 8), s.value(5, 2)]).toEqual([3, 3, null]);
  }, 120_000);

  it('is #SPILL! where arrays that spill fill too many cells together, until one is gone', () => {
    const wb = new Workbook(), s = wb.sheet;
    // (each of three million cells: two have room)
    wb.build(() => { for (const c of [0, 4, 8]) s.setCell(0, c, { input: '=SEQUENCE(1000000,3)' }); });
    expect([0, 4, 8].map((c) => shown(s, 0, c)).sort()).toEqual(['#SPILL!', 1, 1].sort());
    expect(s.value(999_999, 2)).toBe(3_000_000);
    wb.edit('clear', () => s.setCell(0, 0, { input: '' }));
    expect([4, 8].map((c) => shown(s, 999_999, c + 2))).toEqual([3_000_000, 3_000_000]);
  }, 120_000);

  it('fills its cells while values are tried, once another array gives up its room', () => {
    const wb = new Workbook(), s = wb.sheet;
    // (A1 rows of three columns, and three million cells beside them)
    wb.build(() => { s.setCell(0, 0, { input: '1000000' }); s.setCell(0, 1, { input: '=SEQUENCE(A1,3)' }); s.setCell(0, 5, { input: '=SEQUENCE(1000000,3)' }); s.setCell(0, 9, { input: '=SEQUENCE(1000000,1)' }); s.setCell(0, 11, { input: '=J1' }); });
    const waiting = [1, 5, 9].filter((c) => shown(s, 0, c) === '#SPILL!');
    expect(waiting).toEqual([9]);
    expect(wb.whatIf([{ s, key: keyOf(0, 0), value: 5 }], () => [shown(s, 0, 9), s.value(999_999, 9), shown(s, 0, 11)])).toEqual([1, 1_000_000, 1]);
    // (and as it was after it)
    expect([shown(s, 0, 9), s.value(5, 9), s.value(999_999, 3), shown(s, 0, 11)]).toEqual(['#SPILL!', null, 3_000_000, '#SPILL!']);
  }, 120_000);

  it('leaves room for the others where a file has many that are too large', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => {
      for (let r = 0; r < 4000; r++) { s.setCell(r, 0, { input: '1' }); s.setCell(r, 2, { input: '=1+1', array: { rows: 1_000_000, cols: 16_000 } }); }
      s.setCell(5000, 0, { input: '=1+2', array: { rows: 2, cols: 2 } });
    });
    expect([shown(s, 0, 2), shown(s, 5001, 1), s.spillWanted.size]).toEqual(['#SPILL!', 3, 0]);
  }, 60_000);

  it('goes over the columns once, not once for each of the arrays that wait', () => {
    const wb = new Workbook(), s = wb.sheet, inner = wb as unknown as { formulaCols: Map<Sheet, Set<number>>; colHasFormulas(s: Sheet, col: number): boolean };
    let looked = 0;
    // (each as wide as the sheet but for its first column, so they never cover it all; one that leaves a gap comes first)
    for (let i = 0; i < 500; i++) s.spillWanted.set(-i - 1, { r1: i, r2: i + 1, c1: i ? 9 : 2, get c2() { looked++; return i ? 16_383 : 4; } });
    inner.formulaCols.clear();
    expect([1, 2, 4, 5, 8, 9, 16_383].map((c) => inner.colHasFormulas(s, c))).toEqual([false, true, true, false, false, true, true]);
    expect(looked).toBeLessThan(50_000);
  });

  it('counts only the cells filled at once when values are tried many times', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => { s.setCell(0, 0, { input: '1' }); s.setCell(0, 1, { input: '=SEQUENCE(A1)' }); });
    const last = Array.from({ length: 7 }, () => wb.whatIf([{ s, key: keyOf(0, 0), value: 900_000 }], () => s.value(899_999, 1)));
    expect(last).toEqual(Array(7).fill(900_000));
  }, 120_000);
});

describe('an array formula given fewer cells', () => {
  it('clears the cells it no longer fills, its formula unchanged', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => s.setCell(0, 0, { input: '=1+1', array: { rows: 4, cols: 3 } }));
    expect(s.value(3, 2)).toBe(2);
    wb.edit('smaller', () => s.setCell(0, 0, { input: '=1+1', array: { rows: 2, cols: 1 } }));
    expect([s.value(1, 0), s.value(3, 2)]).toEqual([2, null]);
  });
});
