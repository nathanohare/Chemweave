// Data ▸ Outline: Subtotal's rows put in and taken out in one pass, the total rows' labels, and
// Auto Outline run more than once.

import { describe, expect, it, vi } from 'vitest';
import { Sheet, Workbook } from '../src/sheet/workbook';
import { keyOf, parseRange } from '../src/sheet/refs';
import { addSubtotals, autoOutline, group, isFolded, maxLevel, outlineGroups, removeSubtotals, setCollapsed } from '../src/sheet/outline';

const R = (t: string) => parseRange(t)!;
const input = (s: Sheet, a: string) => s.cells.get(keyOf(R(a).r1, R(a).c1))?.input;
const val = (s: Sheet, a: string) => s.values.get(keyOf(R(a).r1, R(a).c1));

function book(rows: string[][]): Workbook {
  const wb = new Workbook();
  wb.edit('fill', () => rows.forEach((row, r) => row.forEach((v, c) => { if (v) wb.sheet.setInput(r, c, v); })));
  return wb;
}

const RUNS = [['Catalyst', 'Solvent', 'Yield'], ['Pd', 'THF', '80'], ['Pd', 'DMF', '70'], ['Ni', 'THF', '60'], ['Cu', 'THF', '40'], ['Cu', 'DMF', '30']];

describe('Subtotal in one pass', () => {
  it('puts in, replaces and removes the rows of many groups without moving the sheet once for each', () => {
    const rows = [['Catalyst', 'Yield']];
    for (let i = 0; i < 300; i++) rows.push([`C${Math.floor(i / 2)}`, '1']);
    const wb = book(rows), s = wb.sheet;
    const passes = vi.spyOn(wb, 'rewriteAllFormulas');
    let T = R('A1:B301');
    wb.edit('Subtotal', () => { T = addSubtotals(s, T, { by: 0, fn: 9, cols: [1] }) as typeof T; });
    // 150 groups of two, their totals and the grand total
    expect(T.r2).toBe(300 + 151);
    expect(input(s, 'B4')).toBe('=SUBTOTAL(9,B2:B3)');
    expect(val(s, 'B4')).toBe(2);
    expect(input(s, 'A451')).toBe('C149 Total');
    expect(input(s, 'B452')).toBe('=SUBTOTAL(9,B2:B451)');
    expect(val(s, 'B452')).toBe(300);
    expect(passes.mock.calls.length).toBeLessThanOrEqual(1);
    wb.edit('Subtotal', () => { T = addSubtotals(s, T, { by: 0, fn: 1, cols: [1], replace: true }) as typeof T; });
    expect(T.r2).toBe(451);
    expect(val(s, 'B452')).toBe(1);
    expect(passes.mock.calls.length).toBeLessThanOrEqual(3);
    wb.edit('Remove All', () => { T = removeSubtotals(s, T); });
    expect(T.r2).toBe(300);
    expect(input(s, 'A301')).toBe('C149');
    expect(passes.mock.calls.length).toBeLessThanOrEqual(4);
    wb.undo(); wb.undo(); wb.undo();
    expect(s.cells.size).toBe(602);
    expect(input(s, 'A4')).toBe('C1');
  });

  it('puts the totals above their groups, the Grand Total first, and nests a second subtotal inside the first', () => {
    const wb = book(RUNS), s = wb.sheet;
    let T = R('A1:C6');
    wb.edit('Subtotal', () => { T = addSubtotals(s, T, { by: 0, fn: 9, cols: [2], above: true }) as typeof T; });
    expect(['A2', 'A3', 'A6', 'A8'].map((a) => input(s, a))).toEqual(['Grand Total', 'Pd Total', 'Ni Total', 'Cu Total']);
    expect(['C2', 'C3', 'C6', 'C8'].map((a) => input(s, a))).toEqual(['=SUBTOTAL(9,C3:C10)', '=SUBTOTAL(9,C4:C5)', '=SUBTOTAL(9,C7:C7)', '=SUBTOTAL(9,C9:C10)']);
    expect([1, 2, 3, 5, 6, 7, 9].map((r) => s.rowLevels.get(r) ?? 0)).toEqual([0, 1, 2, 1, 2, 1, 2]);
    wb.undo();
    // totals below, then the solvents inside each catalyst
    wb.edit('Subtotal', () => { T = addSubtotals(s, R('A1:C6'), { by: 0, fn: 9, cols: [2] }) as typeof T; });
    wb.edit('Subtotal', () => { T = addSubtotals(s, T, { by: 1, fn: 9, cols: [2] }) as typeof T; });
    expect(input(s, 'B3')).toBe('THF Total');
    expect(input(s, 'A6')).toBe('Pd Total');
    // (the solvent total put in just above Pd Total is not data, so its sum need not take it in)
    expect(input(s, 'C6')).toBe('=SUBTOTAL(9,C2:C4)');
    expect(val(s, 'C6')).toBe(150);
  });
});

describe('Subtotal of the column the groups are of', () => {
  it('keeps the labels of the total rows, in the nearest column with no subtotal', () => {
    const wb = book(RUNS), s = wb.sheet;
    let out: unknown;
    wb.edit('Subtotal', () => { out = addSubtotals(s, R('A1:C6'), { by: 0, fn: 3, cols: [0] }); });
    expect(out).toEqual(R('A1:C10'));
    expect([input(s, 'A4'), input(s, 'B4')]).toEqual(['=SUBTOTAL(3,A2:A3)', 'Pd Count']);
    expect([val(s, 'A10'), input(s, 'B10')]).toEqual([5, 'Grand Count']);
    // and they are still known as total rows
    wb.edit('Remove All', () => { out = removeSubtotals(s, R('A1:C10')); });
    expect(out).toEqual(R('A1:C6'));
    // the column to the left first, as in Excel
    wb.edit('Subtotal', () => { addSubtotals(s, R('A1:C6'), { by: 1, fn: 3, cols: [1, 2] }); });
    expect(input(s, 'A3')).toBe('THF Count');
  });

  it('refuses, with nothing changed, when no column is left for the labels', () => {
    const wb = book(RUNS), s = wb.sheet;
    wb.edit('Subtotal', () => { addSubtotals(s, R('A1:C6'), { by: 0, fn: 9, cols: [2] }); });
    const before = JSON.stringify([...s.cells]);
    let out: unknown;
    wb.edit('Subtotal', () => { out = addSubtotals(s, R('A1:C10'), { by: 0, fn: 3, cols: [0, 1, 2], replace: true }); });
    expect(out).toMatch(/no column for the labels/);
    expect(JSON.stringify([...s.cells])).toBe(before);
  });
});

describe('Auto Outline again', () => {
  const totals = () => book([['1', '1', '=SUM(A1:B1)'], ['2', '2', '=SUM(A2:B2)'], ['3', '3', '=SUM(A3:B3)'], ['=SUM(A1:A3)', '=SUM(B1:B3)', '=SUM(A4:B4)']]);

  it('makes the same groups, not a second copy inside them', () => {
    const wb = totals(), s = wb.sheet;
    wb.edit('Auto Outline', () => autoOutline(s, R('A1:C4')));
    wb.edit('Fold', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    let n = 0;
    for (let i = 0; i < 3; i++) wb.edit('Auto Outline', () => { n = autoOutline(s, R('A1:C4')); });
    expect(n).toBe(2);
    expect([maxLevel(s, 'row'), maxLevel(s, 'col')]).toEqual([1, 1]);
    // the group folded away stays folded
    const g = outlineGroups(s, 'row');
    expect(g).toEqual([{ level: 1, from: 0, to: 2, button: 3, collapsed: true }]);
    expect(isFolded(s, 'row', g[0])).toBe(true);
  });

  it('keeps the two levels Subtotal made', () => {
    const wb = book(RUNS), s = wb.sheet;
    wb.edit('Subtotal', () => { addSubtotals(s, R('A1:C6'), { by: 0, fn: 9, cols: [2] }); });
    const levels = [...s.rowLevels].filter(([r]) => r !== 4 && r !== 5);
    wb.edit('Auto Outline', () => autoOutline(s, R('A1:C10')));
    expect(maxLevel(s, 'row')).toBe(2);
    expect([...s.rowLevels].filter(([r]) => r !== 4 && r !== 5)).toEqual(levels);
  });

  it('leaves a group around the whole block, and an outline with no totals', () => {
    const wb = totals(), s = wb.sheet;
    wb.edit('Group', () => { group(s, 'row', 0, 5); });
    for (let i = 0; i < 2; i++) wb.edit('Auto Outline', () => autoOutline(s, R('A1:C4')));
    expect([0, 1, 2, 3, 4, 5].map((r) => s.rowLevels.get(r))).toEqual([2, 2, 2, 1, 1, 1]);
    expect(wb.edit('Auto Outline', () => autoOutline(s, R('A1:B3')))).toBe(0);
    expect(s.rowLevels.get(0)).toBe(2);
  });
});
