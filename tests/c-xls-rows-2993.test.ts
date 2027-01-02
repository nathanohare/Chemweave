// @vitest-environment jsdom
//
// Excel files of the older list (coordinators #2993): rows shown on a sheet whose other rows are hidden. The files are
// built here record by record as [MS-XLS] lays them out (DEFAULTROWHEIGHT, ROW); no chemistry value is asserted.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { readXls } from '../src/io/xls';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { writeCfb } from '../src/io/cfb';
import { RowMoves } from '../src/sheet/row-moves';

const deps = { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never;
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
const BOUNDSHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
/** DEFAULTROWHEIGHT saying that every row with no record of its own is hidden (its zero-height flag). */
const DEFAULTROWHEIGHT_ZERO = rec(0x0225, [...u16(2), ...u16(15 * 20)]);
/** A ROW record: the row is listed, so it is shown. */
const ROW = (r: number) => rec(0x0208, [...u16(r), ...u16(0), ...u16(0), ...u16(0xff), ...u16(0), ...u16(0), ...u16(0x0100), ...u16(0)]);

function one(sheet: number[]): Uint8Array {
  const globals = (at: number) => [...BOF(5), ...BOUNDSHEET(at, 'Data'), ...EOF];
  const at = globals(0).length;
  return writeCfb([['Workbook', Uint8Array.from([globals(at), [...BOF(0x10), ...sheet, ...EOF]].flat())]]);
}

describe('An .xls sheet whose rows are hidden unless the file lists them', () => {
  it('keeps the empty rows it shows shown when the workbook is saved as .xlsx', async () => {
    // (rows 1 to 6 listed, only the first holding anything: the five empty ones are shown in Excel)
    const file = one([...DEFAULTROWHEIGHT_ZERO, ...Array.from({ length: 6 }, (_, r) => ROW(r)).flat(), ...NUMBER(0, 0, 7)]);
    const { book } = readXls(file);
    expect([...book.sheet.hiddenRows.keys()]).toEqual([]);
    const xml = strFromU8(unzipSync(await writeXlsx(book, deps))['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('zeroHeight="1"');
    for (const r of [1, 2, 3, 4, 5, 6]) expect(xml).toContain(`<row r="${r}"`);
    // (and the .xlsx reader keeps it too, so a second save still lists them)
    const again = (await readXlsx(await writeXlsx(book, deps))).book;
    expect([...again.sheet.hiddenRows.keys()]).toEqual([]);
    const twice = strFromU8(unzipSync(await writeXlsx(again, deps))['xl/worksheets/sheet1.xml']);
    for (const r of [1, 2, 3, 4, 5, 6]) expect(twice).toContain(`<row r="${r}"`);
  });

  it('lists them where they are after rows are put in above them', async () => {
    const { book } = readXls(one([...DEFAULTROWHEIGHT_ZERO, ...Array.from({ length: 6 }, (_, r) => ROW(r)).flat(), ...NUMBER(0, 0, 7)]));
    book.edit('Insert Rows', () => book.sheet.insertRows(0, 3));
    const xml = strFromU8(unzipSync(await writeXlsx(book, deps))['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('<row r="9"');
  });

  it('lists no hidden row after the last rows shown are deleted', async () => {
    const rows = async (change: (s: ReturnType<typeof readXls>['book']['sheet']) => void): Promise<string[]> => {
      const { book } = readXls(one([...DEFAULTROWHEIGHT_ZERO, ...Array.from({ length: 30 }, (_, r) => ROW(r)).flat(), ...NUMBER(0, 0, 7)]));
      book.edit('Delete Rows', () => change(book.sheet));
      const xml = strFromU8(unzipSync(await writeXlsx(book, deps))['xl/worksheets/sheet1.xml']);
      return [...xml.matchAll(/<row r="(\d+)"/g)].map((m) => m[1]);
    };
    expect((await rows((s) => s.deleteRows(26, 4))).at(-1)).toBe('26');
    expect((await rows((s) => s.deleteRows(28, 10))).at(-1)).toBe('28');
    expect((await rows((s) => s.deleteRows(2, 3))).at(-1)).toBe('27');
    expect((await rows((s) => s.moveRows(RowMoves.remove([5, 27, 28, 29])))).at(-1)).toBe('26');
  });

  it('still hides the rows the file leaves out between the ones it lists', async () => {
    const file = one([...DEFAULTROWHEIGHT_ZERO, ...ROW(0), ...ROW(3), ...NUMBER(0, 0, 7)]);
    const { book } = readXls(file);
    expect([...book.sheet.hiddenRows.keys()].sort((a, b) => a - b)).toEqual([1, 2]);
    const xml = strFromU8(unzipSync(await writeXlsx(book, deps))['xl/worksheets/sheet1.xml']);
    expect(xml).toMatch(/<row r="2"[^>]*hidden="1"/);
    expect(xml).toMatch(/<row r="3"[^>]*hidden="1"/);
    expect(xml).toMatch(/<row r="4"(?![^>]*hidden)/);
  });
});
