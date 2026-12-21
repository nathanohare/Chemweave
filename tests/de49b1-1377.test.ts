// Batch 1377 (spreadsheet engine): one test for each fix, built here.

import { expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { addSubtotals, removeSubtotals } from '../src/sheet/outline';
import { advancedRows, removeDuplicates } from '../src/sheet/data-tools';
import { buildProblem } from '../src/sheet/solver-sheet';
import { defaultModel } from '../src/sheet/solver';
import { leastSquares } from '../src/sheet/stats';
import { histogram } from '../src/sheet/chart-stats';
import { ARRAY_FUNCTIONS } from '../src/sheet/fn-array';
import { breakLines, type Pagination } from '../src/sheet/page-setup';
import { MAX_ROWS } from '../src/sheet/refs';

it('keeps handwritten SUBTOTAL formulas when replacing and removing generated rows', () => {
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => {
    ['Group', 'First', 'Second'].forEach((v, r) => s.setInput(r, 0, v));
    s.setInput(1, 1, '7');
    s.setInput(2, 1, '=SUBTOTAL(9,B2:B2)');
    s.setInput(2, 4, 'Keep this row');
  });
  const R = { r1: 0, c1: 0, r2: 2, c2: 1 };
  const options = { by: 0, fn: 9, cols: [1], replace: true };
  const first = wb.edit('Subtotal', () => addSubtotals(s, R, options));
  if (typeof first === 'string') throw new Error(first);
  expect(first.r2).toBe(5);
  const second = wb.edit('Replace', () => addSubtotals(s, first, options));
  if (typeof second === 'string') throw new Error(second);
  wb.edit('Remove', () => removeSubtotals(s, second));
  expect(s.lastRow).toBe(2);
  expect(s.value(2, 4)).toBe('Keep this row');
  expect(s.cell(2, 1)?.input).toMatch(/^=SUBTOTAL/);
  expect(s.value(2, 1)).toBe(7);
});

it('distinguishes NO and No under a Formula heading in both unique-row commands', () => {
  // PubChem CID 145068, nitric oxide (NO). IUPAC periodic table, element 102, nobelium (No).
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => ['Formula', 'NO', 'No', 'NO', 'no'].forEach((x, r) => s.setInput(r, 0, x)));
  const list = { r1: 0, c1: 0, r2: 4, c2: 0 };
  expect(advancedRows(s, { list, criteria: null, unique: true })).toEqual([1, 2]);
  expect(wb.edit('Remove Duplicates', () => removeDuplicates(s, list, [0], true))).toEqual({ removed: 2, kept: 2 });
});

it('rejects a spilled Solver variable without blocking the array', () => {
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => { s.setInput(0, 0, '=SEQUENCE(3)'); s.setInput(0, 1, '=A2*2'); });
  expect(buildProblem(wb, s, { ...defaultModel(), objective: 'B1', vars: 'A2' })).toMatch(/spilled array/i);
  expect(s.value(2, 0)).toBe(3);
});

it('keeps a small-scale LINEST predictor with genuine variation', () => {
  const fit = leastSquares([1, 3, 5, 7], [[0], [1e-16], [2e-16], [3e-16]], true)!;
  expect(fit.coef[0] * 1e-16).toBeCloseTo(2, 12);
  expect(fit.intercept).toBeCloseTo(1, 12);
});

it.each(['SUMIF', 'AVERAGEIF'])('updates %s when a name expands the target range', (fn) => {
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => {
    wb.setNames([{ name: 'Flags', formula: '=A1:A3' }, { name: 'Amounts', formula: '=B1' }]);
    for (let i = 0; i < 3; i++) { s.setInput(i, 0, '1'); s.setInput(i, 1, String(i + 1)); }
    s.setInput(0, 2, `=${fn}(Flags,1,B1)`);
    s.setInput(0, 3, `=${fn}(Flags,1,Amounts)`);
    s.setInput(0, 4, `=LET(flags2,A1:A3,${fn}(flags2,1,B1))`);
  });
  wb.edit('Change', () => s.setInput(2, 1, '9'));
  for (const c of [2, 3, 4]) expect(s.value(0, c)).toBe(fn === 'SUMIF' ? 12 : 4);
});

it('settles a reverse-order chain of conditional spills', () => {
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => {
    s.setInput(0, 5, '=E2');
    for (let c = 4; c > 0; c--) s.setInput(0, c, `=IF(${String.fromCharCode(64 + c)}2=2,SEQUENCE(2),0)`);
    s.setInput(0, 0, '=SEQUENCE(2)');
  });
  expect(s.value(0, 5)).toBe(2);
});

it('ends the last histogram bin at the overflow threshold', () => {
  const h = histogram([0, 4, 5, 6, 9], { width: 4, overflow: 5 });
  expect(h.labels).toEqual(['[0, 4]', '(4, 5]', '> 5']);
  expect(h.counts).toEqual([2, 1, 2]);
});

it.each(['VSTACK', 'HSTACK'])('checks %s dimensions before materializing its inputs', (name) => {
  const block = { h: 3000, w: 1, get block(): never { throw new Error('allocated before checking'); } };
  const wide = { h: 1, w: 3000, block: [[1]] };
  expect(ARRAY_FUNCTIONS[name].fn([block, wide], {} as never)).toMatchObject({ code: '#NUM!' });
});

it('finds only page edges shared by neighboring pages', () => {
  const pages: Pagination['pages'] = [{ rows: [2, 3], cols: [0, 1], index: 1 }, { rows: [0, 1], cols: [0, 1], index: 2 },
    { rows: [0, 1], cols: [2, 3], index: 3 }, { rows: [4, 5], cols: [8, 9], index: 4 }];
  expect(breakLines({ pages } as Pagination)).toMatchObject({ innerRows: new Set([2]), innerCols: new Set([2]) });
});

it('still takes away subtotal rows from a file, by their label and SUBTOTAL formula', () => {
  // (as Excel writes them, with no mark of this program's own)
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => {
    [['Group', 'Amount'], ['a', '1'], ['a', '2'], ['a Total', '=SUBTOTAL(9,B2:B3)'], ['Grand Total', '=SUBTOTAL(9,B2:B4)']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
  });
  const out = wb.edit('Remove All', () => removeSubtotals(s, { r1: 0, c1: 0, r2: 4, c2: 1 }));
  expect(out.r2).toBe(2);
  expect(s.lastRow).toBe(2);
});

it('sorts a table formatted to the foot of the sheet by its few records, without reading every row', () => {
  const fill = (wb: Workbook) => wb.build(() => {
    const s = wb.sheet;
    s.setInput(0, 0, '5'); s.setInput(2, 0, '2'); s.setInput(999, 0, '7');
    // (a row with no key, between empty rows: it keeps its place among them)
    s.setInput(4, 1, 'keep');
    s.setInput(2, 1, 'with 2');
  });
  const sparse = new Workbook(), dense = new Workbook();
  fill(sparse); fill(dense);
  const reads = vi.spyOn(sparse.sheet, 'cell');
  sparse.edit('Sort', () => sparse.sheet.sort({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 1 }, [{ col: 0, descending: false }]));
  expect(reads.mock.calls.length).toBeLessThan(10000);
  // the same as the sort of a block just long enough to hold them, which reads every row
  dense.edit('Sort', () => dense.sheet.sort({ r1: 0, c1: 0, r2: 1000, c2: 1 }, [{ col: 0, descending: false }]));
  const rows = (wb: Workbook) => Array.from({ length: 1001 }, (_, r) => [wb.sheet.value(r, 0), wb.sheet.value(r, 1)]);
  expect(rows(sparse)).toEqual(rows(dense));
  expect(rows(sparse).slice(0, 6)).toEqual([[2, 'with 2'], [5, null], [7, null], [null, null], [null, null], [null, 'keep']]);
  sparse.undo();
  expect(sparse.sheet.value(4, 1)).toBe('keep');
  expect(sparse.sheet.value(999, 0)).toBe(7);
});

// Review round: the cases the reviews found.

it('replaces subtotals from a file without ending a group at a typed SUBTOTAL that moved up', () => {
  // (Excel's subtotals carry no mark; a row of data with its own SUBTOTAL comes up where one was)
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => {
    [['Group', 'Amount', 'Check'], ['a', '1'], ['a Total', '=SUBTOTAL(9,B2:B2)'], ['b', '10', '=SUBTOTAL(9,B2:B2)'], ['b', '5'],
      ['b Total', '=SUBTOTAL(9,B4:B5)'], ['Grand Total', '=SUBTOTAL(9,B2:B5)']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
  });
  const out = wb.edit('Replace', () => addSubtotals(s, { r1: 0, c1: 0, r2: 6, c2: 2 }, { by: 0, fn: 9, cols: [1], replace: true }));
  if (typeof out === 'string') throw new Error(out);
  const rows = Array.from({ length: out.r2 + 1 }, (_, r) => [s.value(r, 0), s.value(r, 1)]);
  expect(rows).toEqual([['Group', 'Amount'], ['a', 1], ['a Total', 1], ['b', 10], ['b', 5], ['b Total', 15], ['Grand Total', 16]]);
  expect(s.cell(3, 2)?.input).toBe('=SUBTOTAL(9,B2:B2)');
});

it('takes away the subtotal row of a blank group from a file', () => {
  const wb = new Workbook(), s = wb.sheet;
  wb.build(() => {
    [['Group', 'Amount'], ['', '1'], ['', '2'], [' Total', '=SUBTOTAL(9,B2:B3)'], ['Grand Total', '=SUBTOTAL(9,B2:B4)']].forEach((row, r) => row.forEach((v, c) => { if (v) s.setInput(r, c, v); }));
  });
  const out = wb.edit('Remove All', () => removeSubtotals(s, { r1: 0, c1: 0, r2: 4, c2: 1 }));
  expect(out.r2).toBe(2);
  expect(s.lastRow).toBe(2);
});

it('still drops a LINEST column that is constant but for subtraction noise', () => {
  // 1.0001 - 1 and 2.0001 - 2 differ from 0.0001 by rounding only: the column doesn't vary
  const fit = leastSquares([1, 2, 3, 4], [[1.0001 - 1], [0.0001], [2.0001 - 2], [0.0001]], true)!;
  expect(fit.coef[0]).toBe(0);
  expect(fit.intercept).toBeCloseTo(2.5, 12);
});

it('settles a short spill chain in a few whole recalculations, and a long one in no more than eight', () => {
  const L = (c: number) => String.fromCharCode(65 + c);
  // a chain of N arrays, each spilling only once the one before it does, after A6 changes
  const chain = (N: number) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => {
      s.setInput(5, 0, '1');
      s.setInput(0, N + 1, `=${L(N)}2`);
      for (let c = N; c > 0; c--) s.setInput(0, c, `=IF(${L(c - 1)}2=2,SEQUENCE(2),0)`);
      s.setInput(0, 0, '=SEQUENCE(A6)');
    });
    const passes = vi.spyOn(wb as unknown as { recalcOnce: () => void }, 'recalcOnce');
    wb.edit('Grow', () => s.setInput(5, 0, '2'));
    return { passes: passes.mock.calls.length, end: s.value(0, N + 1) };
  };
  expect(chain(5).end).toBe(2);
  expect(chain(20).passes).toBeLessThanOrEqual(8);
});
