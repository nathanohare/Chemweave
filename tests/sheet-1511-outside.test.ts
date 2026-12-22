// @vitest-environment jsdom
//
// Spreadsheet: whole columns calculated in a formula (reused, compared cell by cell, looked in),
// Clear All on a filtered property column, Solver limits of very different sizes, and a list of
// SMILES with no heading. Expected numbers are worked out beside each.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contents } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { runSolver } from '../src/sheet/solver-sheet';
import type { SolverModel } from '../src/sheet/solver';
import { fillSeries } from '../src/sheet/data-tools';
import { MAX_ROWS, parseRange } from '../src/sheet/refs';

// (the first test with the spreadsheet's screen loads all of it)
vi.setConfig({ testTimeout: 30_000 });

const R = (t: string) => parseRange(t)!;
function type(s: Sheet, rows: (string | number)[][], at = 'A1'): void {
  const { r1, c1 } = R(at);
  s.wb.edit('type', () => rows.forEach((row, i) => row.forEach((v, j) => { if (v !== '') s.setInput(r1 + i, c1 + j, String(v)); })));
}
/** What a formula gives beside x, 5 / y, 7 in A1:B2. */
const gives = (formula: string) => {
  const wb = new Workbook(['Data']);
  type(wb.sheet, [['x', 5, '', formula], ['y', 7]]);
  return wb.sheet.value(0, 3);
};

describe('a whole-column calculation', () => {
  it('named once in LET and used over and over costs no more each time', () => {
    // x1 = B + 0, then each name twice the one before: 5 + 7 doubled 40 times
    const names = Array.from({ length: 40 }, (_, i) => `_n${i + 2},_n${i + 1}+_n${i + 1}`).join(',');
    expect(gives(`=LET(_n1,B:B+0,${names},SUM(_n41))`)).toBe(12 * 2 ** 40);
  }, 5000);

  it('CORREL and its like count the empty rows of wide ones without listing them', () => {
    // every cell against itself: 1, whatever the numbers
    expect(gives('=CORREL(F:DD+0,F:DD+0)')).toMatchObject({ code: '#DIV/0!' });
    expect(gives('=CORREL(B:B+0,B:B+0)')).toBeCloseTo(1, 12);
    // Σ(x − y)² with y = x + 1, over two whole columns: 1 for each of 2 × 1048576 cells
    expect(gives('=SUMXMY2(F:G+0,F:G+1)')).toBe(2 * MAX_ROWS);
    // the mean of 5, 7 and 1048574 zeros; the covariance with itself is the variance, Σx²/n − mean²
    expect(gives('=COVARIANCE.P(B:B+0,B:B+0)')).toBeCloseTo(74 / MAX_ROWS - (12 / MAX_ROWS) ** 2, 15);
  }, 5000);

  it('MATCH and XLOOKUP find what its empty rows give', () => {
    // A1 and A2 are filled, so row 3 is the first blank and 1048576 the last
    expect(gives('=MATCH(TRUE,A:A="",0)')).toBe(3);
    expect(gives('=XMATCH(TRUE,A:A="",0,-1)')).toBe(MAX_ROWS);
    expect(gives('=XLOOKUP(TRUE,A:A="",A:A&"!")')).toBe('!');
    expect(gives('=MATCH("x",A:A&"",0)')).toBe(1);
    expect(gives('=MATCH("z",A:A&"",0)')).toMatchObject({ code: '#N/A' });
    // the last row with something in it, as LOOKUP(2,1/…) is used for
    expect(gives('=LOOKUP(2,1/(A:A<>""),B:B)')).toBe(7);
  });

  it('INDEX reads a row past the last one used', () => {
    expect(gives('=INDEX(B:C+1,5,1)')).toBe(1);
    expect(gives('=SUM(INDEX(B:C+1,5,0))')).toBe(2);
  });

  it('COUNT, COUNTA, AND and OR read its empty rows too', () => {
    expect(gives('=COUNT(--(A:A=""))')).toBe(MAX_ROWS);
    expect(gives('=COUNTA(A:A="")')).toBe(MAX_ROWS);
    // A1 and A2 hold something, every row after them nothing
    expect(gives('=AND(A:A<>"")')).toBe(false);
    expect(gives('=OR(A:A="")')).toBe(true);
  });

  it('PRODUCT with a 0 is 0, and blanks are counted to the foot of the sheet', () => {
    expect(gives('=PRODUCT(0,B:B+2)')).toBe(0);
    expect(gives('=COUNTBLANK(A:A&"")')).toBe(MAX_ROWS - 2);
  });
});

describe('a property column in a filtered list', () => {
  it('keeps the values of the hidden rows when the ones showing are deleted', () => {
    for (const what of ['all', 'contents'] as const) {
      const wb = new Workbook(['Data']);
      const s = wb.sheet;
      type(s, [['Kind', 'Twice', 'n'], ['a', '', 1], ['b', '', 2], ['a', '', 3]]);
      wb.edit('column', () => s.setColDef(1, { formula: '=C2*2', firstRow: 1 }));
      wb.edit('filter', () => s.setFilter({ range: R('A1:C4'), conditions: { 0: { kind: 'values', allowed: ['a'] } } }));
      wb.edit('Clear', () => s.clearShown(R('B1:B1048576'), what));
      expect([0, 1, 2, 3].map((r) => s.value(r, 1)), what).toEqual([null, null, 4, null]);
      wb.undo();
      expect([1, 2, 3].map((r) => s.value(r, 1)), what).toEqual([2, 4, 6]);
      expect(s.colDefs.size).toBe(1);
    }
  });
});

describe('Solver with limits of very different sizes', () => {
  const run = (cells: (string | number)[][], over: Partial<SolverModel>) => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, cells);
    const got = runSolver(wb, wb.sheet, { objective: '=$C$1', goal: 'min', vars: '=$A$1', constraints: [], nonNegative: true, engine: 'grg', ...over });
    if (typeof got === 'string') throw new Error(got);
    return got.result.status;
  };
  const at = (lhs: string, rel: '<=' | '>=' | '=', rhs: string) => ({ lhs, rel, rhs });
  it('finds none where two small ones contradict each other beside a large one', () => {
    // B1 is at least 0.002 and at most 0.001
    expect(run([[1, '=A1', '=(A1-1)^2', '=A1*1e9']], { constraints: [at('=$B$1', '>=', '0.002'), at('=$B$1', '<=', '0.001'), at('=$D$1', '<=', '1000000000')] })).toBe('infeasible');
  });
  it('finds none where the result can\'t be the 0 asked of it', () => {
    // A1² + 1 is never 0
    expect(run([[1, '=A1^2+0.0001', '=A1', '=A1*1e12+1e12']], { constraints: [at('=$B$1', '=', '0'), at('=$D$1', '<=', '2000000000000')] })).toBe('infeasible');
  });
  it('still finds one that keeps them all', () => {
    // the least (A1 − 1)² with A1 at most 0.001
    expect(run([[1, '=A1', '=(A1-1)^2', '=A1*1e9']], { constraints: [at('=$B$1', '<=', '0.001'), at('=$D$1', '<=', '1000000000')] })).toBe('optimal');
  });
});

describe('a date series down a whole column', () => {
  it('stops at the last date there is', () => {
    // 9999-12-31 is 2958465 (Microsoft Support, "Excel specifications and limits": latest date allowed)
    const last = (from: number, unit: 'day' | 'month' | 'year') => {
      const wb = new Workbook(['Data']);
      const s = wb.sheet;
      type(s, [[from]]);
      wb.edit('Fill', () => fillSeries(s, R('A1'), { by: 'cols', type: 'date', unit, step: 1, stop: 9999999 }));
      return s.value(s.lastRow, 0);
    };
    expect(last(2958460, 'day')).toBe(2958465);
    // 9999-11-30 and a month on, 9999-12-30
    expect(last(2958434, 'month')).toBe(2958464);
    expect(last(2958465, 'year')).toBe(2958465);
  });
});

describe('Insert Property Columns beside SMILES some of which are drawn', () => {
  const drawing = (label = 'C'): Contents => ({ atoms: [{ id: 1, x: 0, y: 0, element: label }], bonds: [], captions: [], arrows: [], shapes: [] }) as unknown as Contents;
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });
  const first = (head: string, bold = false) => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => {
      s.setInput(0, 0, head);
      if (bold) s.patchStyle(R('A1'), { bold: true });
      s.setStructure(1, 0, drawing('N'));
      s.setStructure(2, 0, drawing('O'));
    });
    priv.insertPropertyColumns(s, 0, [{ name: 'MW' }], R('A1:A3'));
    return s.colDefs.get(1)?.firstRow;
  };
  it('takes a SMILES left as text at the top for the first compound', () => {
    expect(first('CCO')).toBe(0);
    expect(first('Compound')).toBe(1);
    expect(first('CCO', true)).toBe(1);
  });
});
