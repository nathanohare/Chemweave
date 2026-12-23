// @vitest-environment jsdom
//
// Small spreadsheet fixes: names that each use many others, a field column beside a table whose
// neighboring cells hold something, and a shift copied from a table. The numbers are made-up data, not chemistry.

import { describe, it, expect, vi } from 'vitest';
import { tableTsv, type KbTable } from '../src/kb/tables';
import { Workbook } from '../src/sheet/workbook';
import type { CompoundCard } from '../src/sheet/compound';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';

const fill = (wb: Workbook, rows: (string | null)[][]) => wb.edit('data', () => rows.forEach((row, r) => row.forEach((v, c) => { if (v !== null) wb.sheet.setInput(r, c, v); })));

it('lists the cells a formula reads through names once each, however many names lead to them', () => {
  const wb = new Workbook(), N = 12;
  const all = (level: number) => Array.from({ length: N }, (_, j) => `L${level}_${j}`).join('+');
  const names = Array.from({ length: 4 }, (_, level) => Array.from({ length: N }, (_x, i) => ({ name: `L${level}_${i}`, formula: level === 3 ? `Sheet1!$A$${i + 1}` : all(level + 1) }))).flat();
  wb.edit('names', () => wb.setNames(names));
  const refs = (wb as unknown as { refsIn(text: string, home: unknown): unknown[] }).refsIn(`=${all(0)}`, wb.sheet);
  expect(refs).toHaveLength(N);
});

describe('Insert Data beside a table', () => {
  const card = { cid: 702, name: 'ethanol', fields: { Formula: 'C2H6O' } } as unknown as CompoundCard;
  /** A table over A1:A6 with a compound in A3 and A4, and whatever `beside` puts in column B; then Insert Data ▸ Formula. */
  const inserted = (beside: (s: Workbook['sheet']) => void, kept = false) => {
    const flash = vi.fn();
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    fill(wb, [['Compound'], ['a'], ['ethanol'], ['ethanol'], ['b'], ['c']]);
    wb.edit('cards', () => {
      for (let r = 2; r <= 3; r++) s.setCompound(r, 0, card);
      s.setTables([{ id: 1, name: 'Table1', range: { r1: 0, c1: 0, r2: 5, c2: 0 }, header: true, totals: false, banded: true } as never]);
      beside(s);
    });
    const ui = new SheetCompounds({ view: { wb, sheet: s, sel: { active: { r: 2, c: 0 }, range: { r1: 2, c1: 0, r2: 2, c2: 0 } } } as never, flash, edit: (_l, fn) => wb.edit('Insert', () => fn(s)), editSheet: () => true });
    ui.insertData('Formula');
    if (kept) return { wb, column: (c: number) => [0, 1, 2, 3, 4, 5].map((r) => s.value(r, c)), flash };
    expect([2, 3].map((r) => s.value(r, 1))).toEqual(['C2H6O', 'C2H6O']);
    return { wb, column: (c: number) => [0, 1, 2, 3, 4, 5].map((r) => s.value(r, c)), flash };
  };
  it('puts in a column of its own when an array fills the cells there', () => {
    // the array moved one column over, whole
    expect(inserted((s) => s.setInput(0, 1, '=SEQUENCE(4)')).column(2).slice(0, 4)).toEqual([1, 2, 3, 4]);
  });
  it('also when only cells beside the table’s other rows are taken, as the table grows over them', () => {
    expect(inserted((s) => s.setInput(4, 1, '=SEQUENCE(2)')).column(2).slice(4)).toEqual([1, 2]);
    expect(inserted((s) => s.setInput(5, 1, 'kept')).column(2)[5]).toBe('kept');
  });
  it('also when the cells hold a calculated column’s values', () => {
    const { wb } = inserted((s) => s.setColDef(1, { formula: '=1+1', firstRow: 1 } as never));
    expect([...wb.sheet.colDefs.keys()]).toEqual([2]);
  });
  it('also when a cell beside a compound just below the table is taken', () => {
    const { wb } = inserted((s) => { s.setTables([{ ...s.tables[0], range: { r1: 0, c1: 0, r2: 2, c2: 0 } }]); s.setInput(3, 1, 'a note'); });
    expect(wb.sheet.value(3, 2)).toBe('a note');
  });
  it('is refused, with nothing changed, where it would part a data table from its input column', () => {
    // (a one-variable data table: the values tried in A2:A6, the formula in B1, the results in B2:B6)
    const { wb, column, flash } = inserted((s) => { s.setInput(0, 1, '=1+1'); s.setDataTables([{ id: 1, ref: { r1: 1, c1: 1, r2: 5, c2: 1 }, colInput: '=$H$1' }]); }, true);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('data table'), 8000);
    expect(wb.sheet.dataTables[0].ref.c1).toBe(1);
    expect(column(2).every((v) => v === undefined || v === null)).toBe(true);
    expect(wb.sheet.tables[0].range.c2).toBe(0);
  });
  it('uses the column beside the table when it is empty, and is undone in one step', () => {
    const { wb, column } = inserted(() => {});
    expect(wb.sheet.tables[0].range.c2).toBe(1);
    expect(column(2).every((v) => v === undefined || v === null)).toBe(true);
    wb.undo();
    expect(wb.sheet.tables[0].range.c2).toBe(0);
    expect(wb.sheet.cell(2, 1)?.input).toBeUndefined();
  });
});

it('copies one shift as a number, also a negative one or one in brackets, and a cell of several peaks as it is shown', () => {
  const t = {
    id: 'x', title: 'X', columns: [{ key: 'n', label: 'Name' }, { key: 'h', label: '1H', shift: '1H' }, { key: 'c', label: '13C', shift: '13C' }],
    rows: [{ n: 'a', h: '−0.5', c: '−2.1, 7.0' }, { n: '−1', h: '0.88 (t)', c: '14.1' }, { n: 'b', h: '3.69−3.46', c: 7 }],
  } as unknown as KbTable;
  expect(tableTsv(t, t.rows.map((row) => ({ row }))).split('\n').slice(1)).toEqual(['a\t-0.5\t−2.1, 7.0', '−1\t0.88 (t)\t14.1', 'b\t3.69−3.46\t7']);
  // (in brackets, a sheet reads 7.09 as −7.09)
  const u = { ...t, rows: [{ n: 'a', h: '(7.09)', c: '14.1' }, { n: 'b', h: '( −0.5 )', c: '(+14.1)' }] } as unknown as KbTable;
  expect(tableTsv(u, u.rows.map((row) => ({ row })))).toBe('Name\t1H\t13C\tUncertain\na\t7.09\t14.1\t1H\nb\t-0.5\t14.1\t1H, 13C');
});
