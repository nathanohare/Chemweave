// @vitest-environment jsdom

import { expect, it, vi } from 'vitest';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { newDataTableId } from '../src/sheet/what-if';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS } from '../src/sheet/refs';

function columnTable(row: number, col: number, last = row) {
  return { id: newDataTableId(), ref: { r1: row, c1: col, r2: last, c2: col }, colInput: '=$A$1' };
}

function volatileTables(formula: string) {
  const wb = new Workbook();
  const s = wb.sheet;
  const reader = columnTable(3, 2), producer = columnTable(3, 5);
  wb.edit('Data Table', () => {
    s.setInput(0, 0, '1');
    s.setInput(1, 0, '2');
    s.setInput(0, 3, '=F4');
    s.setInput(2, 2, '=D1+1');
    s.setInput(2, 5, formula);
    s.setInput(3, 1, '1');
    s.setInput(3, 4, '1');
    s.setDataTables([reader, producer]);
  });
  return { wb, reader, producer };
}

const today = '=IF(TODAY()>0,2,0)';
it.each([today, '=IF(NOW()>0,2,0)', '=INDIRECT("A2")', '=OFFSET(A2,0,0)'])(
  'orders a producer with header %s before a table that reads it',
  (formula) => {
    const { wb } = volatileTables(formula);
    expect([wb.sheet.value(3, 5), wb.sheet.value(3, 2)]).toEqual([2, 3]);
  },
);

it('orders tables after reopening an XLSX and preserves their IDs', async () => {
  const { wb, reader, producer } = volatileTables(today);
  const bytes = await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null });
  const { book } = await readXlsx(bytes);
  expect(book.sheet.dataTables.map((t) => t.id)).toEqual([reader.id, producer.id]);
  expect([book.sheet.value(3, 5), book.sheet.value(3, 2)]).toEqual([2, 3]);
});

it('avoids pairwise ordering entries for independent volatile headers', () => {
  const wb = new Workbook();
  const s = wb.sheet;
  const count = 128;
  const tables = Array.from({ length: count }, (_, i) => ({ s, t: columnTable(i * 2 + 1, 1) }));
  wb.edit('Enter Formulas', () => {
    for (const { t } of tables) s.setInput(t.ref.r1 - 1, 1, '=TODAY()');
    s.setInput(0, 3, '=A1');
  });
  // Count ordering work without a wall-clock assertion or committing any table results.
  const add = vi.spyOn(Set.prototype, 'add');
  let order: number[] = [], additions = 0;
  try {
    order = wb['dataTableOrder'](tables).order;
    additions = add.mock.calls.length;
  } finally {
    add.mockRestore();
  }
  expect(order).toEqual(tables.map((_, i) => i));
  expect(additions).toBeLessThan(count * 8);
});

it('calculates a downstream table after both members of a cycle', () => {
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data Table', () => {
    s.setInput(0, 0, '1');
    s.setInput(2, 1, '=D4+1');
    s.setInput(2, 3, '=B4+2');
    s.setInput(2, 5, '=B4+D4');
    for (const c of [0, 2, 4]) s.setInput(3, c, '1');
    s.setDataTables([columnTable(3, 5), columnTable(3, 1), columnTable(3, 3)]);
  });
  // B4 starts with a blank D4. D4 then uses B4, and F4 adds both results.
  expect([s.value(3, 1), s.value(3, 3), s.value(3, 5)]).toEqual([1, 3, 4]);
});

it.each([0, 3])('refreshes spill readers when the first trial starts at %i', (first) => {
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data Table', () => {
    s.setInput(0, 0, '1');
    s.setInput(0, 7, '=G2');
    s.setInput(0, 8, '=SUM(G1#)');
    s.setInput(0, 6, '=IF(INDIRECT("C4"),INDIRECT("C4:C5"),0)');
    s.setInput(2, 2, '=A1*2');
    s.setInput(3, 1, String(first));
    s.setInput(4, 1, '4');
    s.setDataTables([columnTable(3, 2, 4)]);
  });
  expect(s.value(0, 7)).toBe(first ? 8 : 0);
  if (!first) wb.edit('Edit Cell', () => s.setInput(3, 1, '3'));
  expect([s.value(1, 6), s.value(0, 7), s.value(0, 8)]).toEqual([8, 8, 14]);
});

it('blocks a spill into a table result and allows a manual override', () => {
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data Table', () => {
    s.setInput(0, 0, '1');
    s.setInput(1, 6, '=IF(INDIRECT("G4"),SEQUENCE(3),0)');
    s.setInput(3, 5, '=A1+5');
    s.setDataTables([{ id: newDataTableId(), ref: { r1: 3, c1: 6, r2: 3, c2: 6 }, rowInput: '=$A$1' }]);
  });
  expect(s.value(1, 6)).toMatchObject({ code: '#SPILL!' });
  expect(s.value(3, 6)).toBe(5);
  expect(s.spillAt(3, 6)).toBeNull();
  wb.edit('Edit Cell', () => s.setInput(3, 6, '9'));
  expect(s.value(3, 6)).toBe(9);
  wb.undo();
  expect(s.value(3, 6)).toBe(5);
});

it('updates cross-sheet readers of results beyond the stored rows and columns', () => {
  const wb = new Workbook(['Results', 'Readers']);
  const [s, readers] = wb.sheets;
  wb.edit('Data Table', () => {
    s.setInput(0, 0, '1');
    s.setInput(2, 2, '2');
    s.setInput(3, 1, '=A1+7');
    s.setInput(5, 2, '=A1+7');
    s.setInput(6, 1, '2');
    s.setDataTables([
      { id: newDataTableId(), ref: { r1: 3, c1: 2, r2: 3, c2: 3 }, rowInput: '=$A$1' },
      columnTable(6, 2, 7),
    ]);
    readers.setInput(0, 0, '=Results!D4');
    readers.setInput(1, 0, '=SUM(Results!C4:D4)');
    readers.setInput(2, 0, '=SUM(Results!C7:C8)');
  });
  expect([readers.value(0, 0), readers.value(1, 0), readers.value(2, 0)]).toEqual([7, 16, 16]);
});

it('shows #REF! for a table in the first column, with no room for its values to try', () => {
  // A4:A5 as a one-input column table (as a file can hold): its values to try would be left of
  // column A. They must not be read from the last column of the row above.
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data Table', () => {
    s.setInput(0, 1, '1');
    s.setInput(2, 0, '=B1*2');
    s.setInput(2, MAX_COLS - 1, '7');
    s.setInput(3, MAX_COLS - 1, '8');
    s.setDataTables([{ id: newDataTableId(), ref: { r1: 3, c1: 0, r2: 4, c2: 0 }, colInput: '=$B$1' }]);
  });
  expect([s.value(3, 0), s.value(4, 0)]).toMatchObject([{ code: '#REF!' }, { code: '#REF!' }]);
});

it('shows #REF! for a table in the first row, with no room for its formula or values to try', () => {
  // B1:C1 as a one-input row table, its formula =A6*2 in A1: its values to try would be above
  // row 1. E1:E2 is a column table trying 4 and 5 (D1:D2), whose formula would be above row 1.
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data Table', () => {
    s.setInput(5, 0, '1');
    s.setInput(0, 0, '=A6*2');
    s.setInput(0, 3, '4');
    s.setInput(1, 3, '5');
    s.setDataTables([
      { id: newDataTableId(), ref: { r1: 0, c1: 1, r2: 0, c2: 2 }, rowInput: '=$A$6' },
      { id: newDataTableId(), ref: { r1: 0, c1: 4, r2: 1, c2: 4 }, colInput: '=$A$6' },
    ]);
  });
  expect([s.value(0, 1), s.value(0, 2), s.value(0, 4), s.value(1, 4)]).toMatchObject([{ code: '#REF!' }, { code: '#REF!' }, { code: '#REF!' }, { code: '#REF!' }]);
});
