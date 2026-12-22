// @vitest-environment jsdom
//
// Small spreadsheet fixes: SUMIF in a LAMBDA with a name, names that each use many others, a field
// column beside a table whose neighboring cells an array fills, and a negative shift copied from a
// table. The numbers are made-up data, not chemistry.

import { describe, it, expect, vi } from 'vitest';
import { tableTsv, type KbTable } from '../src/kb/tables';
import { Workbook } from '../src/sheet/workbook';
import type { CompoundCard } from '../src/sheet/compound';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';

const fill = (wb: Workbook, rows: (string | null)[][]) => wb.edit('data', () => rows.forEach((row, r) => row.forEach((v, c) => { if (v !== null) wb.sheet.setInput(r, c, v); })));

describe('SUMIF in a LAMBDA that has a name', () => {
  // A1:A3 are 1, so the sum of B1:B3 is 10 + 20 + 40 = 70 (one cell alone would be 10)
  const book = (formula: string) => {
    const wb = new Workbook();
    wb.edit('names', () => wb.setNames([
      { name: 'Amt', formula: 'Sheet1!$B$1' },
      { name: 'Ones', formula: 'LAMBDA(x,SUMIF(Sheet1!$A$1:$A$3,1,x))' },
      { name: 'Same', formula: 'Ones' },
      { name: 'Twice', formula: 'LAMBDA(y,2*Ones(y))' },
      { name: 'Again', formula: 'LAMBDA(n,x,IF(n=0,SUMIF(Sheet1!$A$1:$A$3,1,x),Again(n-1,x)))' },
      { name: 'Either', formula: 'IF(TRUE,LAMBDA(x,SUMIF(Sheet1!$A$1:$A$3,1,x)),0)' },
    ]));
    fill(wb, [['1', '10', formula], ['1', '20'], ['1', '40']]);
    return wb;
  };
  const CASES: [string, string, number][] = [
    ['a LET name', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),f(B1))', 1],
    ['a LET name given a defined name', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),f(Amt))', 1],
    ['a LET name for a LET name', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),g,f,g(B1))', 1],
    ['one LET name called by another', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),g,LAMBDA(z,f(z)),g(B1))', 1],
    ['a LET name written among other LET names', '=LET(y,B1,f,LAMBDA(x,SUMIF(A1:A3,x,y)),y,A1,f(1))', 1],
    ['a name in the Name Manager', '=Ones(B1)', 1],
    ['a name for such a name', '=Same(B1)', 1],
    ['a LET name for such a name', '=LET(f,Ones,f(B1))', 1],
    ['such a name called by another', '=Twice(B1)', 2],
    ['such a name that calls itself', '=Again(3,B1)', 1],
  ];
  it('adds the whole range', () => {
    for (const [what, formula, times] of CASES) expect(book(formula).sheet.value(0, 2), what).toBe(70 * times);
  });
  it('is worked out again when a cell further down the range changes', () => {
    for (const [what, formula, times] of CASES) {
      const wb = book(formula);
      wb.edit('type', () => wb.sheet.setInput(2, 1, '50'));
      expect(wb.sheet.value(0, 2), what).toBe(80 * times);
    }
  });
  it('never shows an old sum for a LAMBDA whose calls are not followed', () => {
    for (const formula of ['=LET(f,IF(TRUE,LAMBDA(x,SUMIF(A1:A3,1,x)),0),f(B1))', '=Either(B1)', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),LAMBDA(h,h(B1))(f))', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),f,LAMBDA(x,x),f(B1))']) {
      const wb = book(formula);
      wb.edit('type', () => wb.sheet.setInput(2, 1, '50'));
      const now = wb.sheet.value(0, 2);
      wb.recalc();
      expect(now, formula).toBe(wb.sheet.value(0, 2));
    }
  });
  it('follows LET names that each call the one before twice without following every call again', () => {
    const names = Array.from({ length: 40 }, (_, i) => `f${i + 1}x,LAMBDA(x,IF(FALSE,f${i}x(x)+f${i}x(x),1))`);
    const t0 = performance.now();
    expect(book(`=LET(f0x,LAMBDA(x,SUMIF(A1:A3,1,x)),${names.join(',')},f40x(B1))`).sheet.value(0, 2)).toBe(1);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

it('lists the cells a formula reads through names once each, however many names lead to them', () => {
  const wb = new Workbook(), N = 12;
  const all = (level: number) => Array.from({ length: N }, (_, j) => `L${level}_${j}`).join('+');
  const names = Array.from({ length: 4 }, (_, level) => Array.from({ length: N }, (_x, i) => ({ name: `L${level}_${i}`, formula: level === 3 ? `Sheet1!$A$${i + 1}` : all(level + 1) }))).flat();
  wb.edit('names', () => wb.setNames(names));
  const refs = (wb as unknown as { refsIn(text: string, home: unknown): unknown[] }).refsIn(`=${all(0)}`, wb.sheet);
  expect(refs).toHaveLength(N);
});

it('puts a field column beside a table in a column of its own when an array fills the cells there', () => {
  const wb = new Workbook(['Sheet1']), s = wb.sheet;
  fill(wb, [['Compound', null], ['ethanol', null], ['ethanol', null], ['ethanol', null]]);
  const card = { cid: 702, name: 'ethanol', fields: { Formula: 'C2H6O' } } as unknown as CompoundCard;
  wb.edit('cards', () => {
    for (let r = 2; r <= 3; r++) s.setCompound(r, 0, card);
    s.setTables([{ id: 1, name: 'Table1', range: { r1: 0, c1: 0, r2: 3, c2: 0 }, header: true, totals: false, banded: true } as never]);
    // (its own cell is in the header row, which the new column leaves alone: the block starts below it)
    s.setInput(0, 1, '=SEQUENCE(4)');
  });
  expect(s.value(3, 1)).toBe(4);
  const ui = new SheetCompounds({ view: { wb, sheet: s, sel: { active: { r: 2, c: 0 }, range: { r1: 2, c1: 0, r2: 2, c2: 0 } } } as never, flash: vi.fn(), edit: (_l, fn) => wb.edit('Insert', () => fn(s)), editSheet: () => true });
  ui.insertData('Formula');
  // the array moved one column over, whole
  expect([0, 1, 2, 3].map((r) => s.value(r, 2))).toEqual([1, 2, 3, 4]);
  expect([2, 3].map((r) => s.value(r, 1))).toEqual(['C2H6O', 'C2H6O']);
});

it('copies a negative shift as a number, and a cell of several peaks as it is shown', () => {
  const t = {
    id: 'x', title: 'X', columns: [{ key: 'n', label: 'Name' }, { key: 'h', label: '1H', shift: '1H' }, { key: 'c', label: '13C', shift: '13C' }],
    rows: [{ n: 'a', h: '−0.5', c: '−2.1, 7.0' }, { n: '−1', h: '0.88 (t)', c: '14.1' }, { n: 'b', h: '3.69−3.46', c: 7 }],
  } as unknown as KbTable;
  expect(tableTsv(t, t.rows.map((row) => ({ row }))).split('\n').slice(1)).toEqual(['a\t-0.5\t−2.1, 7.0', '−1\t0.88 (t)\t14.1', 'b\t3.69−3.46\t7']);
});
