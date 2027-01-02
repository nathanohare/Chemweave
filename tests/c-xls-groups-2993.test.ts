// @vitest-environment jsdom
//
// Excel files of the older list (coordinators #2993): rows and columns grouped in an .xls file, and which of the
// hidden rows a filter owns. The files are built here record by record as [MS-XLS] lays them out (ROW, COLINFO,
// FILTERMODE, the sheet's _FilterDatabase name); no chemistry value is asserted.
import { describe, expect, it } from 'vitest';
import { readXls } from '../src/io/xls';
import { isFolded, outlineGroups } from '../src/sheet/outline';
import { writeCfb } from '../src/io/cfb';

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
const BOUNDSHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
/** A ROW record; flags holds the group it is in, whether it is the folded group's summary row, and whether it is hidden. */
const ROW = (r: number, flags = 0) => rec(0x0208, [...u16(r), ...u16(0), ...u16(0), ...u16(0xff), ...u16(0), ...u16(0), ...u16(0x0100 | flags), ...u16(0)]);
/** A COLINFO record over one column, its group in bits 8 to 10. */
const COLINFO = (c: number, opts: number) => rec(0x007d, [...u16(c), ...u16(c), ...u16(2048), ...u16(0), ...u16(opts), ...u16(0)]);
const FILTERMODE = rec(0x009b, []);
/** The sheet's built-in _FilterDatabase name (0x0D), a PtgArea3d over the rows the filter covers. */
const FILTER_NAME = (itab: number, r1: number, r2: number) => rec(0x0018, [...u16(0x0020), 0, 1, ...u16(11), ...u16(0), ...u16(itab), 0, 0, 0, 0, 0, 0x0d, 0x3b, ...u16(0), ...u16(r1), ...u16(r2), ...u16(0), ...u16(0)]);

function one(sheet: number[], globalExtra: number[] = []): Uint8Array {
  const globals = (at: number) => [...BOF(5), ...BOUNDSHEET(at, 'Data'), ...globalExtra, ...EOF];
  const at = globals(0).length;
  return writeCfb([['Workbook', Uint8Array.from([globals(at), [...BOF(0x10), ...sheet, ...EOF]].flat())]]);
}

describe('Rows grouped in an .xls file', () => {
  it('keeps the group, and the rows it folded away do not belong to the filter', () => {
    // rows 2 and 3 are a folded group (level 1, hidden), row 4 is its summary row; the filter hid row 1
    const sheet = [...FILTERMODE,
      ...ROW(0), ...ROW(1, 0x20), ...ROW(2, 0x21), ...ROW(3, 0x21), ...ROW(4, 0x10), ...ROW(5),
      ...NUMBER(0, 0, 7)];
    const { book } = readXls(one(sheet, FILTER_NAME(1, 0, 5)));
    const s = book.sheet;
    expect([...s.rowLevels]).toEqual([[2, 1], [3, 1]]);
    expect([s.hiddenRows.get(1), s.hiddenRows.get(2), s.hiddenRows.get(3)]).toEqual(['filter', true, true]);
  });

  it('keeps a group of columns, folded away with Hide Detail', () => {
    // columns 2 and 3 are the group (level 1, hidden), column 4 is its summary column
    const { book } = readXls(one([...COLINFO(1, 0x0101), ...COLINFO(2, 0x0101), ...COLINFO(3, 0x1000), ...ROW(0), ...NUMBER(0, 0, 7)]));
    expect([...book.sheet.colLevels]).toEqual([[1, 1], [2, 1]]);
    expect(isFolded(book.sheet, 'col', outlineGroups(book.sheet, 'col')[0])).toBe(true);
  });

  it('reads a file whose summary rows are above their rows', () => {
    // WSBOOL with neither fRowSumsBelow (0x40) nor fColSumsRight (0x80): row 0 is the summary of rows 1 and 2
    const sheet = [...rec(0x0081, [...u16(0x0001)]), ...FILTERMODE,
      ...ROW(0, 0x10), ...ROW(1, 0x21), ...ROW(2, 0x21), ...ROW(3), ...NUMBER(0, 0, 7)];
    const { book } = readXls(one(sheet, FILTER_NAME(1, 0, 3)));
    expect(book.sheet.outline).toEqual({ summaryAbove: true, summaryLeft: true });
    expect([book.sheet.hiddenRows.get(1), book.sheet.hiddenRows.get(2)]).toEqual([true, true]);
  });

  it('leaves a group the filter hid whole to the filter, and one outside its list folded', () => {
    // (Excel marks a folded group's summary row: with no mark, the filter hid rows 1 and 2, and SUBTOTAL leaves them out)
    const sheet = [...FILTERMODE, ...ROW(0), ...ROW(1, 0x21), ...ROW(2, 0x21), ...ROW(3), ...ROW(4), ...ROW(5, 0x21), ...ROW(6), ...NUMBER(0, 0, 7)];
    const { book } = readXls(one(sheet, FILTER_NAME(1, 0, 3))), s = book.sheet;
    expect([s.hiddenRows.get(1), s.hiddenRows.get(2), s.hiddenRows.get(5)]).toEqual(['filter', 'filter', true]);
    expect(outlineGroups(s, 'row').map((g) => isFolded(s, 'row', g))).toEqual([false, true]);
  });
});
