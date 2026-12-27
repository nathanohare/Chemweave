// @vitest-environment jsdom
//
// Damaged and very large spreadsheet files, and small faults of copied numbers and Insert Data. The old Excel files are
// built here record by record as [MS-XLS] lays them out (BOF 2.4.21, BOUNDSHEET8 2.4.28, COLINFO 2.4.53, NUMBER 2.4.180).
// The numbers are made-up data, not chemistry.

import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readXls } from '../src/io/xls';
import { readXlsx } from '../src/io/xlsx';
import { lengthPx } from '../src/io/ods';
import { writeCfb } from '../src/io/cfb';
import { fileValues, keepFileValues } from '../src/io/xlsx-cached';
import { cellNumbers, cellShiftRanges, searchedShift, sortRows, tableTsv, type KbTable } from '../src/kb/tables';
import { tokenize } from '../src/sheet/formula';
import { hidesLook } from '../src/io/xlsx-format';
import { keyOf } from '../src/sheet/refs';
import { Sheet, Workbook } from '../src/sheet/workbook';
import type { CompoundCard } from '../src/sheet/compound';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
const BOUNDSHEET = (at: number, name: string, type = 0) => rec(0x0085, [...u32(at), 0, type, name.length, 0, ...latin(name)]);
const COLINFO = (first: number, last: number, width: number) => rec(0x007d, [...u16(first), ...u16(last), ...u16(width), ...u16(0), ...u16(0), 0, 0]);
/** A workbook of these globals (given where the sheets begin) and what follows them. */
function workbook(globals: (at: number) => number[], rest: number[]): Uint8Array {
  return writeCfb([['Workbook', Uint8Array.from([...globals(globals(0).length), ...rest])]]);
}

describe('An old Excel file with a damaged list of sheets', () => {
  const first = [...BOF(0x10), ...NUMBER(0, 0, 1), ...NUMBER(1, 0, 2), ...NUMBER(2, 0, 3)];

  it('keeps a good sheet whole when the list names a place in the middle of it', () => {
    const inside = BOF(0x10).length + NUMBER(0, 0, 1).length;
    const { book } = readXls(workbook((at) => [...BOF(5), ...BOUNDSHEET(at, 'Good'), ...BOUNDSHEET(at + inside, 'Bad'), ...EOF], [...first, ...EOF]));
    expect(book.sheets[0].cells.size).toBe(3);
  });

  it('also when it calls a chart in the sheet a worksheet', () => {
    const chart = [...BOF(0x20), ...EOF];
    const { book } = readXls(workbook((at) => [...BOF(5), ...BOUNDSHEET(at, 'Good'), ...BOUNDSHEET(at + first.length, 'Bad'), ...EOF], [...first, ...chart, ...NUMBER(3, 0, 4), ...EOF]));
    expect(book.sheets[0].cells.size).toBe(4);
  });

  it('still ends a sheet that lacks its end where the next begins', () => {
    const { book } = readXls(workbook((at) => [...BOF(5), ...BOUNDSHEET(at, 'One'), ...BOUNDSHEET(at + first.length, 'Two'), ...EOF], [...first, ...BOF(0x10), ...NUMBER(9, 9, 9), ...EOF]));
    expect(book.sheets.map((s) => s.cells.size)).toEqual([3, 1]);
  });
});

it('reads the column widths of an old Excel file only so far when its records overlap', () => {
  const set = vi.spyOn(Sheet.prototype, 'setColWidth');
  try {
    const { book } = readXls(workbook((at) => [...BOF(5), ...BOUNDSHEET(at, 'Data'), ...EOF], [...BOF(0x10), ...Array.from({ length: 300 }, (_, i) => COLINFO(0, 255, 3000 + 300 * (i % 2))).flat(), ...EOF]));
    expect(book.sheet.colWidths.size).toBe(256);
    expect(set.mock.calls.length).toBeLessThanOrEqual(1024);
  } finally { set.mockRestore(); }
});

describe('Column widths in an Excel file', () => {
  const open = async (cols: string, format = '', row = '') => {
    const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rels = 'http://schemas.openxmlformats.org/package/2006/relationships', of = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    return (await readXlsx(zipSync({
      '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
      '_rels/.rels': strToU8(`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${of}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
      'xl/workbook.xml': strToU8(`<workbook xmlns="${main}" xmlns:r="${of}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${of}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
      'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${main}">${format}<cols>${cols}</cols><sheetData><row r="1"${row}><c r="A1"><v>1</v></c><c r="E1"><v>1</v></c></row></sheetData></worksheet>`),
    }))).book.sheet;
  };

  it('that are no numbers are left as the usual width, and ones far too large are limited', async () => {
    const s = await open('<col min="1" max="1" width="wide" customWidth="1"/><col min="2" max="2" width="1e999" customWidth="1"/><col min="3" max="3" width="255" customWidth="1"/><col min="4" max="4" width="20" customWidth="1"/>');
    expect(s.colWidths.has(0)).toBe(false);
    expect(s.hiddenCols.has(0)).toBe(false);
    expect(s.colWidths.get(1)).toBe(10_000);
    expect(s.colWidths.get(2)).toBeLessThan(2000);
    expect((await open('<col min="1" max="1" width="" customWidth="1"/>')).hiddenCols.has(0)).toBe(false);
    expect(s.colWidths.get(3)).toBeGreaterThan(100);
  });

  it.each(['defaultColWidth', 'baseColWidth'])('are finite when the usual width of the sheet is not (%s)', async (name) => {
    const s = await open('<col min="1" max="1" width="20" customWidth="1"/>', `<sheetFormatPr ${name}="1e999" defaultRowHeight="15"/>`);
    expect(s.colWidths.get(4)).toBe(10_000);
  });

  it('and row heights that are no numbers are left as usual', async () => {
    expect((await open('', '', ' ht="tall" customHeight="1"')).rowHeights.has(0)).toBe(false);
    expect((await open('', '', ' ht="1e999" customHeight="1"')).rowHeights.get(0)).toBe(10_000);
    expect((await open('', '', ' ht="30" customHeight="1"')).rowHeights.get(0)).toBe(40);
  });

  it('of an OpenDocument file are limited too', () => {
    expect(lengthPx('99999cm')).toBe(10_000);
    expect(lengthPx('1in')).toBe(96);
  });
});

it('keeps the saved value of a formula that reads one sheet when others read more sheets than are added up', () => {
  // (1,001 formulas each over its own cell of 1,000 sheets, one more sheet than the million added up, then one that reads B1 alone)
  const N = 1000, wb = new Workbook(Array.from({ length: N }, (_, i) => `S${i}`)), s = wb.sheets[0], values = new Map<number, { v: number }>();
  wb.build(() => {
    s.setInput(0, 1, '1');
    for (let r = 0; r <= N + 1; r++) { s.setInput(r, 0, `=NOSUCHFUNCTION('S0:S${N - 1}'!D${r + 1})`); values.set(keyOf(r, 0), { v: 5 }); }
    s.setInput(N + 2, 0, '=NOSUCHFUNCTION(B1)');
    values.set(keyOf(N + 2, 0), { v: 7 });
  });
  keepFileValues(wb, new Map([[s, values as never]]));
  wb.edit('elsewhere', () => wb.sheets[1].setInput(0, 6, '3'));
  const saved = fileValues(wb);
  expect(saved(s, keyOf(N + 2, 0))).toBe(7);
  // (one past the limit is kept only while nothing changes)
  expect(saved(s, keyOf(N + 1, 0))).toBeUndefined();
  wb.edit('B1', () => s.setInput(0, 1, '2'));
  expect(fileValues(wb)(s, keyOf(N + 2, 0))).toBeUndefined();
}, 30_000);

describe('A sheet found by its name', () => {
  it('is the right one after sheets are moved, renamed, deleted and brought back', () => {
    const wb = new Workbook(['A', 'B', 'C']), [a, b, c] = wb.sheets;
    expect(['a', 'B', 'c'].map((n) => wb.sheetNamed(n))).toEqual([a, b, c]);
    wb.edit('rename', () => { b.rename('X'); c.rename('B'); });
    expect(['A', 'B', 'C', 'X'].map((n) => wb.sheetNamed(n))).toEqual([a, c, undefined, b]);
    wb.edit('delete', () => { wb.removeSheet(a); });
    expect(['A', 'B', 'X'].map((n) => wb.sheetNamed(n))).toEqual([undefined, c, b]);
    wb.undo();
    wb.undo();
    expect(['A', 'B', 'C', 'X'].map((n) => wb.sheetNamed(n))).toEqual([a, b, c, undefined]);
  });

  it('is not looked for through every sheet each time', () => {
    const wb = new Workbook(Array.from({ length: 500 }, (_, i) => `S${i}`)), looks = [vi.spyOn(wb.sheets, 'findIndex'), vi.spyOn(wb.sheets, 'find')];
    for (let k = 0; k < 100; k++) expect(wb.sheetNamed('S499')).toBe(wb.sheets[499]);
    expect(looks[0].mock.calls.length + looks[1].mock.calls.length).toBeLessThanOrEqual(1);
    expect(wb.sheetNamed('none')).toBeUndefined();
  });
});

describe('Reading a formula', () => {
  it('looks for sheets and blocks of cells only where a ! or a : is still to come', () => {
    const tried = vi.spyOn(RegExp.prototype, 'exec');
    let n: number;
    try { tokenize(Array.from({ length: 100 }, () => 'A1*2').join('+')); n = tried.mock.calls.length; } finally { tried.mockRestore(); }
    // (a cell, its parts, a number and the signs between: not five more patterns at each of them)
    expect(n).toBeLessThan(1000);
  });

  it('reads the same references with and without them', () => {
    const refs = (f: string) => tokenize(f).filter((t) => t.t === 'ref').map((t) => t.s);
    expect(refs("A1+SUM(B2:$C$4,A:C,3:5)*'My sheet'!D1-Jan:Mar!B1&\"x!y:z\"&Über!A2+E9")).toEqual(['A1', 'B2:$C$4', 'A:C', '3:5', "'My sheet'!D1", 'Jan:Mar!B1', 'Über!A2', 'E9']);
    expect(tokenize('.5+1.5e3').map((t) => t.s)).toEqual(['.5', '+', '1.5e3']);
  });
});

describe('A table of values', () => {
  const t = (cells: string[]) => ({ columns: [{ key: 'n', label: 'Value', numeric: true }], rows: cells.map((n) => ({ n })) }) as unknown as KbTable;
  const copied = (cells: string[]) => tableTsv(t(cells), t(cells).rows.map((row) => ({ row }))).split('\n').slice(1);

  it('copies a value with an en dash as its minus, or no digit before its point, as a number', () => {
    expect(copied(['–0.5', '−.5', '.25', '(–0.53)'])).toEqual(['-0.5\t', '-0.5\t', '0.25\t', '-0.53\tValue']);
  });

  it('copies a limit without its space, and a range as it is', () => {
    expect(copied(['≤ −0.5', '< 7.09', '≥ .5', '1–2'])).toEqual(['≤-0.5', '<7.09', '≥0.5', '1–2']);
  });

  it('sorts by the same numbers', () => {
    expect(['–0.5', '−.5', '.25', '< .5', '3–4', '‑0.5'].map((c) => cellNumbers(c)[0])).toEqual([-0.5, -0.5, 0.25, 0.5, 3, -0.5]);
    expect(['–0.5, –0.7', '–78 to –70', '–1.2 – –.5', '0.3–.5', '1–2', '±.5'].map(cellNumbers)).toEqual([[-0.5, -0.7], [-78, -70], [-1.2, -0.5], [0.3, 0.5], [1, 2], [0.5]]);
    expect(cellShiftRanges('7.40–.28')).toEqual([[0.28, 7.4]]);
    expect(searchedShift('–.05')).toBe(-0.05);
    const { rows, columns } = t(['.7', '2', '–3']);
    expect(sortRows(rows.map((row) => ({ row })), columns[0], false).map((m) => m.row.n)).toEqual(['–3', '.7', '2']);
  });
});

describe('Insert Data beside merged cells', () => {
  const card = { cid: 702, name: 'ethanol', fields: { Formula: 'C2H6O' } } as unknown as CompoundCard;
  const inserted = (merge: { r1: number; c1: number; r2: number; c2: number }, table: boolean) => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet, flash = vi.fn();
    wb.edit('data', () => {
      ['Compound', 'ethanol', 'ethanol', 'x'].forEach((v, r) => s.setInput(r, 0, v));
      for (const r of [1, 2]) s.setCompound(r, 0, card);
      if (table) s.setTables([{ id: 1, name: 'Table1', range: { r1: 0, c1: 0, r2: 3, c2: 0 }, header: true, totals: false, banded: true } as never]);
      s.setMerges([merge]);
    });
    new SheetCompounds({ view: { wb, sheet: s, sel: { active: { r: 1, c: 0 }, range: { r1: 1, c1: 0, r2: 1, c2: 0 } } } as never, flash, edit: (_l, fn) => wb.edit('Insert', () => fn(s)), editSheet: () => true }).insertData('Formula');
    return { s, flash };
  };

  it.each([true, false])('is refused, with nothing changed, when a merged block reaches over the new column (a table: %s)', (table) => {
    const at = table ? 0 : 1, { s, flash } = inserted({ r1: at, c1: 0, r2: at, c2: 1 }, table);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('Unmerge it'), 8000);
    expect(s.merges).toEqual([{ r1: at, c1: 0, r2: at, c2: 1 }]);
    expect(s.cell(1, 1)?.input).toBeUndefined();
  });

  it('takes a title merged over this column and the next for no heading of its own', () => {
    const { s, flash } = inserted({ r1: 0, c1: 0, r2: 0, c2: 2 }, false);
    expect(flash).not.toHaveBeenCalledWith(expect.stringContaining('Unmerge'), 8000);
    expect([0, 1, 2].map((r) => s.value(r, 1) ?? null)).toEqual([null, 'C2H6O', 'C2H6O']);
    expect(s.merges).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 2 }]);
  });

  it('puts in a column of its own beside a merged block that begins in the next column, table or not', () => {
    const { s } = inserted({ r1: 1, c1: 1, r2: 2, c2: 1 }, false);
    expect(s.merges).toEqual([{ r1: 1, c1: 2, r2: 2, c2: 2 }]);
    expect([1, 2].map((r) => s.value(r, 1))).toEqual(['C2H6O', 'C2H6O']);
  });
});

describe('What a highlight look has that is not shown here', () => {
  const hides = (font: string) => hidesLook({ fileLook: { font } });
  it('counts a font element that shows, not one said to be off or an old setting for wide text', () => {
    expect(hides('<strike val="0"/><condense val="0"/><extend/><u val="none"/>')).toBe(false);
    expect(hides('<strike val="0"/><strike/>')).toBe(true);
    expect(hides('<sz val="14"/>')).toBe(true);
    expect(hidesLook({ fileLook: { border: '<border/>' } })).toBe(true);
  });
  it('reads damaged text quickly', () => {
    const start = performance.now();
    hides('<a val="0"/'.repeat(50_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
