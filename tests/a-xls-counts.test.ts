/**
 * Old Excel workbooks (.xls, BIFF8) whose records say more, or point elsewhere, than the file holds, built here record by
 * record as [MS-XLS] lays them out: BOUNDSHEET, EXTERNSHEET, SUPBOOK, MERGECELLS, FORMULA with PtgRef3d and PtgExp, SHRFMLA.
 */
import { describe, expect, it, vi } from 'vitest';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { fixSheetName, fixSheetNames } from '../src/sheet/refs';
import { Workbook } from '../src/sheet/workbook';

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
const BOUNDSHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
const SUPBOOK_SELF = rec(0x01ae, [...u16(3), ...u16(0x0401)]);
const FORMULA = (r: number, c: number, cached: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);
/** Merged blocks as r1, r2, c1, c2, with the number of them the record says. */
const MERGECELLS = (list: number[][], says = list.length) => rec(0x00e5, [...u16(says), ...list.flatMap((m) => m.flatMap(u16))]);

/** Globals then sheets; `at` gives each sheet's place, `names` how many sheets the globals list (place k for sheet k). */
function workbook(globals: (at: number[]) => number[], sheets: number[][]): Uint8Array {
  const at: number[] = [];
  let n = globals(sheets.map(() => 0)).length;
  for (const s of sheets) { at.push(n); n += s.length; }
  return writeCfb([['Workbook', Uint8Array.from([globals(at), ...sheets].flat())]]);
}
const one = (sheet: number[]) => workbook((at) => [...BOF(5), ...BOUNDSHEET(at[0], 'Data'), ...EOF], [[...BOF(0x10), ...sheet, ...EOF]]);

describe('An .xls file whose records say more than it holds', () => {
  it('reads as many merged blocks as the record has', () => {
    const { book } = readXls(one([...NUMBER(0, 0, 7), ...MERGECELLS([[0, 1, 0, 2]], 65535), ...MERGECELLS([], 65535), ...rec(0x00e5, [1])]));
    expect(book.sheet.merges).toEqual([{ r1: 0, r2: 1, c1: 0, c2: 2 }]);
    expect(book.sheet.cell(0, 0)?.input).toBe('7');
  });

  it('leaves out merged blocks with their corners the wrong way round, off the sheet, or of one cell', () => {
    const { book } = readXls(one(MERGECELLS([[5, 2, 0, 1], [0, 1, 4, 3], [0, 1, 250, 256], [3, 3, 3, 3], [65534, 65535, 254, 255]])));
    expect(book.sheet.merges).toEqual([{ r1: 65534, r2: 65535, c1: 254, c2: 255 }]);
  });

  it('reads as many sheet references as the record has: a formula naming one past them shows its saved value', () => {
    const REF3D = (ixti: number) => [0x3a, ...u16(ixti), ...u16(0), ...u16(0)];
    const { book } = readXls(workbook((at) => [
      ...BOF(5), ...BOUNDSHEET(at[0], 'Data'), ...BOUNDSHEET(at[1], 'Sum'), ...SUPBOOK_SELF,
      ...rec(0x0017, [...u16(65535), ...u16(0), ...u16(0), ...u16(0)]), ...EOF,
    ], [[...BOF(0x10), ...NUMBER(0, 0, 7), ...EOF], [...BOF(0x10), ...FORMULA(0, 0, 7, REF3D(0)), ...FORMULA(1, 0, 9, REF3D(1)), ...EOF]]));
    expect(book.sheets[1].cell(0, 0)?.input).toBe('=Data!$A$1');
    expect(book.sheets[1].cell(1, 0)?.input).toBe('9');
  });

  it('reads one part of the file that many sheets name only so many times, and says so', () => {
    const cells = Array.from({ length: 200 }, (_, r) => NUMBER(r, 0, r)).flat();
    const file = (n: number) => workbook((at) => [...BOF(5), ...Array.from({ length: n }, (_, i) => BOUNDSHEET(at[0], `S${i}`)).flat(), ...EOF], [[...BOF(0x10), ...cells, ...EOF]]);
    const many = readXls(file(60));
    expect(many.book.sheets).toHaveLength(60);
    expect(many.book.sheets[0].cells.size).toBe(200);
    expect(many.book.sheets.reduce((t, s) => t + s.cells.size, 0)).toBeLessThan(2000);
    expect(many.warnings.some((w) => w.startsWith('This workbook is damaged'))).toBe(true);
    // (two that share a part are still read whole)
    const two = readXls(file(2));
    expect(two.book.sheets.map((s) => s.cells.size)).toEqual([200, 200]);
    expect(two.warnings.some((w) => w.includes('damaged'))).toBe(false);
  });

  it('writes a shared formula out for the cells that name it up to a limit, the rest showing their saved values', () => {
    // (=1+1+1… of 30,001 characters, in 900 cells: past the limit after a few hundred)
    const N = 30_000, rgce = [0x1e, 1, 0, ...Array.from({ length: N / 2 }, () => [0x1e, 1, 0, 0x03]).flat()];
    const cell = (r: number) => FORMULA(r, 0, 5, [0x01, ...u16(0), ...u16(0)]);
    const sheet = [...cell(0), ...rec(0x04bc, [...u16(0), ...u16(899), 0, 0, 0, 0, ...u16(rgce.length), ...rgce]), ...Array.from({ length: 899 }, (_, r) => cell(r + 1)).flat()];
    const { book, warnings } = readXls(one(sheet));
    expect(book.sheet.cell(1, 0)?.input).toHaveLength(N + 2);
    expect(book.sheet.cell(899, 0)?.input).toBe('5');
    expect(warnings.some((w) => w.includes('long formulas show their last calculated values'))).toBe(true);
    expect(warnings.some((w) => w.includes('could not be read'))).toBe(false);
    // (a short one is written out for every cell)
    const short = readXls(one([...cell(0), ...rec(0x04bc, [...u16(0), ...u16(3999), 0, 0, 0, 0, ...u16(7), 0x1e, 1, 0, 0x1e, 1, 0, 0x03]), ...Array.from({ length: 3999 }, (_, r) => cell(r + 1)).flat()]));
    expect(short.book.sheet.cell(3999, 0)?.input).toBe('=1+1');
  }, 60_000);

  it('makes no text for a formula far longer than Excel takes', () => {
    // (a name of 200 letters, added up 300 times: 60,000 characters from 1,800 bytes)
    const name = 'n'.repeat(200), use = [0x43, ...u16(1), 0, 0];
    const NAME = rec(0x0018, [...u16(0), 0, name.length, ...u16(3), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, ...latin(name), 0x1e, 1, 0]);
    const file = (n: number) => workbook((at) => [...BOF(5), ...BOUNDSHEET(at[0], 'Data'), ...NAME, ...EOF], [[...BOF(0x10), ...FORMULA(0, 0, 5, [...use, ...Array.from({ length: n }, () => [...use, 0x03]).flat()]), ...EOF]]);
    expect(readXls(file(299)).book.sheet.cell(0, 0)?.input).toBe('5');
    expect(readXls(file(1)).book.sheet.cell(0, 0)?.input).toBe(`=${name}+${name}`);
  });

  it('keeps every formula of a large sheet filled down from one long formula', () => {
    // (=1+1+… of 801 characters in 30,000 cells, as Excel can write it)
    const rgce = [0x1e, 1, 0, ...Array.from({ length: 400 }, () => [0x1e, 1, 0, 0x03]).flat()];
    const cell = (r: number) => FORMULA(r, 0, 5, [0x01, ...u16(0), ...u16(0)]);
    const sheet = [...cell(0), ...rec(0x04bc, [...u16(0), ...u16(29999), 0, 0, 0, 0, ...u16(rgce.length), ...rgce]), ...Array.from({ length: 29999 }, (_, r) => cell(r + 1)).flat()];
    const { book } = readXls(one(sheet));
    expect(book.sheet.cell(29999, 0)?.input).toHaveLength(802);
  }, 60_000);

  it('numbers many sheets of one name in turn', () => {
    const { book } = readXls(workbook((at) => [...BOF(5), ...Array.from({ length: 4000 }, () => BOUNDSHEET(at[0], 'Data')).flat(), ...EOF], [[...BOF(0x10), ...EOF]]));
    expect(book.sheets.slice(0, 3).map((s) => s.name)).toEqual(['Data', 'Data (2)', 'Data (3)']);
    expect(book.sheets[3999].name).toBe('Data (4000)');
    expect(new Set(book.sheets.map((s) => s.name)).size).toBe(4000);
  });

  it('opens sheets up to a limit, and says how many are left out', () => {
    const { book, warnings } = readXls(workbook((at) => [...BOF(5), ...Array.from({ length: 5003 }, (_, i) => BOUNDSHEET(at[0], `S${i}`)).flat(), ...EOF], [[...BOF(0x10), ...EOF]]));
    expect(book.sheets).toHaveLength(5000);
    expect(warnings.some((w) => w.startsWith('3 sheets were left out'))).toBe(true);
  });

  it('reads a small part that thousands of sheets name for a few of them, however small it is', () => {
    // (one cell that reads all the sheets)
    const SUM_ALL = [0x5a, ...u16(0), ...u16(1), ...u16(0), 0x42, 1, ...u16(4)];
    const { book, warnings } = readXls(workbook((at) => [
      ...BOF(5), ...Array.from({ length: 5000 }, (_, i) => BOUNDSHEET(at[0], `S${i}`)).flat(), ...SUPBOOK_SELF,
      ...rec(0x0017, [...u16(1), ...u16(0), ...u16(0), ...u16(4999)]), ...EOF,
    ], [[...BOF(0x10), ...FORMULA(0, 0, 5, SUM_ALL), ...EOF]]));
    expect(book.sheets).toHaveLength(5000);
    expect(book.sheets[0].cell(0, 0)?.input).toBe("=SUM('S0:S4999'!$A$2)");
    expect(book.sheets.filter((s) => s.cells.size).length).toBe(9);
    expect(warnings).toContain('This workbook is damaged: several sheets share the same part of the file. 4,991 of them are empty or cut short here.');
  });

  // 30 texts of 250 quotation marks and then a token no program writes, shared by 2,000 cells
  const unreadable = () => {
    const bad = [...Array.from({ length: 30 }, () => [0x17, 250, 0, ...Array<number>(250).fill(34)]).flat(), 0x7f];
    const cell = (r: number) => FORMULA(r, 0, 5, [0x01, ...u16(0), ...u16(0)]);
    return [...cell(0), ...rec(0x04bc, [...u16(0), ...u16(1999), 0, 0, 0, 0, ...u16(bad.length), ...bad]), ...Array.from({ length: 1999 }, (_, r) => cell(r + 1)).flat()];
  };

  it('counts the text made for formulas that turn out unreadable', () => {
    const { book, warnings } = readXls(one(unreadable()));
    expect(book.sheet.cell(1999, 0)?.input).toBe('5');
    expect(warnings.some((w) => w.includes('long formulas show their last calculated values'))).toBe(true);
  }, 60_000);

  it('still reads short formulas and names once there is no room for long ones', () => {
    // (names are read after the cells)
    const ones = (n: number) => [0x1e, 1, 0, ...Array.from({ length: n }, () => [0x1e, 1, 0, 0x03]).flat()];
    const NAME = (name: string, rgce: number[]) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, ...latin(name), ...rgce]);
    const { book } = readXls(workbook((at) => [...BOF(5), ...BOUNDSHEET(at[0], 'Data'), ...NAME('Long_one', ones(300)), ...NAME('Short_one', ones(20)), ...EOF],
      [[...BOF(0x10), ...unreadable(), ...FORMULA(0, 1, 5, ones(20)), ...EOF]]));
    expect(book.names.map((n) => n.name)).toEqual(['Short_one']);
    expect(book.sheet.value(0, 1)).toBe(21);
  }, 60_000);

  it('finds the name a formula means without looking through every name for each', () => {
    // (200 sheets, each with its own Rate, and a formula reading it)
    const NAME = (name: string, rgce: number[], itab: number) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(itab), 0, 0, 0, 0, 0, ...latin(name), ...rgce]);
    const looks = vi.spyOn(Workbook.prototype, 'liveNames');
    try {
      const { book } = readXls(workbook((at) => [
        ...BOF(5), ...at.flatMap((a, i) => BOUNDSHEET(a, `S${i}`)), ...at.flatMap((_, i) => NAME('Rate', [0x1e, ...u16(i)], i + 1)), ...NAME('Rate', [0x1e, ...u16(999)], 0), ...EOF,
      ], Array.from({ length: 200 }, (_, i) => [...BOF(0x10), ...FORMULA(0, 0, 0, [0x43, ...u16(i + 1), 0, 0]), ...EOF])));
      expect(looks.mock.calls.length).toBeLessThan(10);
      expect(book.sheets.map((s) => s.value(0, 0))).toEqual(Array.from({ length: 200 }, (_, i) => i));
      // (a sheet with no name of its own takes the workbook's; so does one whose name is taken away, and Undo brings it back)
      const own = book.names;
      book.edit('Names', () => book.setNames(own.filter((n) => n.sheet !== book.sheets[3])));
      expect(book.sheets[3].value(0, 0)).toBe(999);
      expect(book.sheets[4].value(0, 0)).toBe(4);
      book.undo();
      expect(book.sheets[3].value(0, 0)).toBe(3);
    } finally {
      looks.mockRestore();
    }
  });

  it('leaves a column its width when its record ends before one', () => {
    const { book } = readXls(one([...NUMBER(0, 0, 7), ...rec(0x007d, [...u16(0), ...u16(1)]), ...rec(0x007d, [...u16(2), ...u16(2), ...u16(5120)])]));
    expect(book.sheet.colWidths.has(0)).toBe(false);
    expect(book.sheet.colWidths.get(2)).toBeGreaterThan(100);
  });

  it('numbers sheet names as before, those cut to 31 characters too', () => {
    const long = 'A'.repeat(40);
    expect(fixSheetNames([long, long, 'data', 'Data', 'Data (2)', 'DATA', 'History', "'x'", '', ''])).toEqual(
      ['A'.repeat(31), `${'A'.repeat(27)} (2)`, 'data', 'Data (2)', 'Data (2) (2)', 'DATA (3)', 'History_', 'x', 'Sheet1', 'Sheet1 (2)']);
    expect(fixSheetName('Data', ['data', 'Data (2)'])).toBe('Data (3)');
  });
});
