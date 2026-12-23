// @vitest-environment jsdom
//
// Small faults in the Spreadsheet's calculation, fits, names and sorting (coordinators #2135). One describe per line of
// changes/c-sheet-calc-2135.md. The numbers are arithmetic done by hand, beside each test; no compound's data is checked (the
// stand-in for the chemistry engine gives a text's length, and 100 for a drawing, to tell the cells apart).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { MAX_ROWS, type Range } from '../src/sheet/refs';
import { CellError, isError, type Value } from '../src/sheet/values';
import { fitAt, fitPoints } from '../src/sheet/fit';
import { leastSquares } from '../src/sheet/stats';
import { regression } from '../src/sheet/analysis-tools';
import { makeSparklines, sparkShape, type SparklineGroup } from '../src/sheet/sparklines';
import { runSolver } from '../src/sheet/solver-sheet';
import { defaultModel } from '../src/sheet/solver';
import { removeDuplicates } from '../src/sheet/data-tools';
import { legacyFormula } from '../src/sheet/array-formulas';
import { usedWidth } from '../src/ui/template-thumbs';
import { chartFromRange, type Chart } from '../src/sheet/chart';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const shown = (v: Value | undefined) => (isError(v as Value) ? (v as CellError).code : v);
const engine = { smiles: (t: string) => ({ smiles: t, mw: t.length, monoisotopic: t.length }), structure: () => ({ smiles: 'CC', mw: 100, monoisotopic: 100 }) };
function sheetOf(cells: string[][], more?: (s: Sheet) => void) {
  const wb = new Workbook(['Sheet1', 'Sheet2']), s = wb.sheet;
  wb.chem = engine as never;
  wb.edit('Fill', () => { cells.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })); more?.(s); });
  return { wb, s };
}
/** What a formula in H1 gives. */
const gives = (s: Sheet, f: string) => { s.wb.edit('t', () => s.setInput(0, 7, f)); return shown(s.value(0, 7)); };
const ethane = (): Contents => { const d = new Doc(); d.edit('draw', () => { const a = d.addAtom(0, 0), b = d.addAtom(14, 0); d.addBond(a.id, b.id); }); return d.contents(); };
const red = { fill: '#ff0000' };

describe('SLOPE and the others near 1E15', () => {
  it('go by exact differences', () => {
    // x = 1.7E15, +1, +3 and y = 0, 2, 6: y = 2(x − 1.7E15); mean x is 4/3 past it, and Sxx = 14/3
    const { s } = sheetOf([['1700000000000000', '0'], ['1700000000000001', '2'], ['1700000000000003', '6']]);
    expect(gives(s, '=SLOPE(B1:B3,A1:A3)')).toBeCloseTo(2, 12);
    expect(gives(s, '=RSQ(B1:B3,A1:A3)')).toBeCloseTo(1, 12);
    expect(gives(s, '=CORREL(B1:B3,A1:A3)')).toBeCloseTo(1, 12);
    // Sxy = 2 · 14/3, over 3
    expect(gives(s, '=COVARIANCE.P(B1:B3,A1:A3)')).toBeCloseTo(28 / 9, 12);
    // (2 past the first x, y = 4)
    expect(gives(s, '=FORECAST(1700000000000002,B1:B3,A1:A3)')).toBeCloseTo(4, 12);
    // Sxx = 14/3, over n − 1 = 2; and the skewness and kurtosis of 0, 1, 3 and 0, 1, 3, 9
    expect(gives(s, '=VAR.S(A1:A3)')).toBeCloseTo(7 / 3, 12);
    s.wb.edit('t', () => [0, 1, 3, 9].forEach((x, i) => { s.setInput(i, 3, String(x)); s.setInput(i, 4, String(1.7e15 + x)); }));
    for (const f of ['SKEW', 'KURT', 'STDEV.P']) expect(gives(s, `=${f}(E1:E4)`), f).toBeCloseTo(gives(s, `=${f}(D1:D4)`) as number, 10);
    // the same points a million billion higher fit as well: y = 1, 2, 2 at x = 0, 1, 2 has R² = 3/4
    expect(fitPoints('linear', [0, 1, 2], [1, 2, 2], undefined)!.r2).toBeCloseTo(0.75, 12);
    expect(fitPoints('linear', [0, 1, 2], [1e15 + 1, 1e15 + 2, 1e15 + 2], undefined)!.r2).toBeCloseTo(0.75, 1);
    // (and a spread past the largest number has its covariance: ((1E308)(1E-300) + (−1E308)(−1E-300))/2)
    s.wb.edit('t', () => { s.setInput(0, 5, '1E308'); s.setInput(1, 5, '-1E308'); s.setInput(0, 6, '1E-300'); s.setInput(1, 6, '-1E-300'); });
    expect(gives(s, '=COVARIANCE.P(F1:F2,G1:G2)')).toBeCloseTo(1e8, -1);
  });
});

describe('fits of x too large to square', () => {
  it('have no standard error rather than 0, and the right degrees of freedom', () => {
    const f = leastSquares([1, 2, 3, 5], [[1e200], [2e200], [3e200], [4e200]], true)!;
    // 4 points, a slope and an intercept
    expect(f.df).toBe(2);
    expect(f.se[0]).toBeNaN();
    const { s } = sheetOf([['1E200', '1'], ['2E200', '2'], ['3E200', '3'], ['4E200', '5']]);
    expect(gives(s, '=INDEX(LINEST(B1:B4,A1:A4,TRUE,TRUE),2,1)')).toBe('#NUM!');
    expect(gives(s, '=INDEX(LINEST(B1:B4,A1:A4,TRUE,TRUE),4,2)')).toBe(2);
    const out = regression([1, 2, 3, 5], [[1e200, 2e200, 3e200, 4e200]], {});
    if (typeof out === 'string') throw new Error(out);
    expect(out.cells[11].slice(0, 2)).toEqual(['Regression', 1]);
  });
});

describe('Remove Duplicates', () => {
  it('leaves the look of a row filled whole where it is', () => {
    const { wb, s } = sheetOf([['a'], ['a'], ['b']], (x) => { x.setRowStyle(1, red as never); x.setCell(1, 0, { input: 'a' }); });
    wb.edit('Remove', () => removeDuplicates(s, R(0, 0, 2, 0), [0], false));
    expect(s.value(1, 0)).toBe('b');
    expect(s.styleAt(1, 0)?.fill).toBeUndefined();
    // (and one from such a row takes its look along)
    const t = sheetOf([['a'], ['a'], ['b']], (x) => { x.setRowStyle(2, red as never); x.setCell(2, 0, { input: 'b' }); });
    t.wb.edit('Remove', () => removeDuplicates(t.s, R(0, 0, 2, 0), [0], false));
    expect(t.s.styleAt(1, 0)?.fill).toBe('#ff0000');
    expect(t.s.styleAt(2, 0)?.fill).toBeUndefined();
    expect(t.s.styleAt(2, 1)?.fill).toBe('#ff0000');
  });
});

describe('sorting whole columns', () => {
  it('takes a filled row’s look along and leaves none behind', () => {
    for (const last of [9, MAX_ROWS - 1]) {
      const { wb, s } = sheetOf([['5'], ['4']], (x) => { x.setInput(6, 0, '1'); x.setRowStyle(6, red as never); x.setCell(6, 0, { input: '1' }); });
      wb.edit('Sort', () => s.sort(R(0, 0, last, 0), [{ col: 0 }]));
      expect([0, 1, 2].map((r) => s.value(r, 0)), String(last)).toEqual([1, 4, 5]);
      expect([0, 1, 2, 6].map((r) => s.styleAt(r, 0)?.fill), String(last)).toEqual(['#ff0000', undefined, undefined, undefined]);
      // (the rest of the row, outside the sort, is as it was)
      expect(s.styleAt(6, 1)?.fill).toBe('#ff0000');
    }
  });
});

describe('Solver stopped at a limit', () => {
  it('doesn’t offer values that break a constraint', () => {
    // A1 and A2 from 0 to 1 can't add up to 5; both engines are stopped by the clock at once
    for (const engineName of ['grg', 'evolutionary'] as const) {
      const { wb, s } = sheetOf([['0.5', '=A1+A2'], ['0.5']]);
      let now = 1e6;
      vi.spyOn(Date, 'now').mockImplementation(() => (now += 400));
      const run = runSolver(wb, s, { ...defaultModel(), objective: '=$B$1', goal: 'min', vars: '=$A$1:$A$2', engine: engineName, maxTime: 1, seed: 1, population: 10,
        constraints: [{ lhs: '=$A$1:$A$2', rel: '<=', rhs: '1' }, { lhs: '=$B$1', rel: '>=', rhs: '5' }] });
      vi.mocked(Date.now).mockRestore();
      if (typeof run === 'string') throw new Error(run);
      expect(run.result.status, engineName).toBe('limit');
      expect(run.ok, engineName).toBe(false);
      expect(run.message).toMatch(/constraint/);
    }
  });
});

describe('a column sparkline at the largest number', () => {
  it('has columns with a height', () => {
    const g = makeSparklines('column', R(0, 0, 0, 1), R(0, 4)) as SparklineGroup, M = Number.MAX_VALUE;
    for (const b of sparkShape(g, [M, 1], 100, 24, { min: M, max: M }).bars!) expect(b.h).toBeGreaterThan(0);
    expect(sparkShape(g, [M, 1], 100, 24, { min: M, max: M }).bars).toHaveLength(2);
  });
});

describe('a second-order fit through a set value', () => {
  it('starts there', () => {
    // 1/y = 1/2 + k·x: 1/y − 1/2 = 1, 2 and 3.3 at x = 1, 2, 3, so k = (1 + 4 + 9.9)/14
    const xs = [1, 2, 3], ys = [1 / 1.5, 1 / 2.5, 1 / 3.8], f = fitPoints('order2', xs, ys, 2)!;
    expect(f.coef[0]).toBeCloseTo(2, 10);
    expect(f.coef[1]).toBeCloseTo(14.9 / 14, 10);
    expect(fitAt(f, 0)).toBeCloseTo(2, 10);
    expect(fitPoints('order2', xs, ys, 0)).toBeNull();
  });
});

describe('a fit that can’t have its value at x = 0', () => {
  it('says why there is no line', () => {
    const r = rig();
    r.wb.edit('Fill', () => { [[1, 5], [2, 4], [3, 3]].forEach(([x, y], i) => { r.wb.sheet.setInput(i, 0, String(x)); r.wb.sheet.setInput(i, 1, String(y)); }); });
    const said = (intercept: number | undefined, kind = 'exp') => {
      const made = chartFromRange(r.wb.sheet, R(0, 0, 2, 1), 'scatter');
      const chart = { ...made, series: made.series.map((x) => ({ ...x, fit: { kind: kind as 'exp', intercept } })), at: { row: 5, col: 0, dx: 0, dy: 0 } } as Chart;
      r.wb.edit('Chart', () => r.wb.sheet.setCharts([chart]));
      return (r.priv as unknown as { charts: { panel(c: Chart): HTMLElement[] } }).charts.panel(chart).map((e) => e.textContent).join(' ');
    };
    expect(said(-1)).toMatch(/must be more than 0/);
    expect(said(-1)).not.toMatch(/Too few usable points/);
    expect(said(6)).not.toMatch(/must be more than 0/);
    // (a second-order fit has the box too)
    expect(said(6, 'order2')).toMatch(/Value at x = 0/);
    expect(said(0, 'order2')).toMatch(/must be more than 0/);
  });
});

describe('a structure cell another function gives', () => {
  it('is read as the drawing in it', () => {
    const { wb, s } = sheetOf([['1'], ['CCC']], (x) => { x.setStructure(0, 1, ethane()); x.setInput(1, 1, 'CCC'); });
    wb.edit('Name', () => wb.setNames([{ name: 'Cmpd', formula: '=INDEX(Sheet1!$B$1:$B$2,1)' }]));
    // (100 for the drawing, 3 for the text CCC)
    expect(gives(s, '=MW(B1)')).toBe(100);
    for (const f of ['INDEX(B1:B2,1)', 'IF(TRUE,B1)', 'XLOOKUP(1,A1:A2,B1:B2)', 'Cmpd', 'TAKE(B1:B2,1)']) expect(gives(s, `=MW(${f})`), f).toBe(100);
    expect(gives(s, '=SUM(MAP(B1:B2,LAMBDA(c,MW(c))))')).toBe(103);
    expect(gives(s, '=MW(INDEX(B1:B2,2))')).toBe(3);
    // (several cells too, and the last one in use of a whole column)
    expect(gives(s, '=SUM(MW(TAKE(B1:B3,2)))')).toBe(103);
    expect(gives(s, '=MW(TAKE(B:B,-1))')).toBe(3);
  });
});

describe('TAKE and DROP', () => {
  it('give back cells', () => {
    const { s } = sheetOf([[], [], [], [], ['1', '2'], ['3', '4']]);
    expect(gives(s, '=ROW(TAKE(A5:A6,1))')).toBe(5);
    expect(gives(s, '=ROW(TAKE(A5:A6,-1))')).toBe(6);
    expect(gives(s, '=COLUMN(DROP(A5:B6,1,1))')).toBe(2);
    expect(gives(s, '=OFFSET(DROP(A5:B6,1,1),-1,-1)')).toBe(1);
    expect(gives(s, '=SUM(TAKE(A5:B6,1))')).toBe(3);
    // (of an array there is no cell)
    expect(gives(s, '=ROW(TAKE({1;2},1))')).toBe('#VALUE!');
  });
});

describe('DUPLICATE in a plain file', () => {
  it('keeps its list of cells', () => {
    expect(legacyFormula('=DUPLICATE(B2,B:B)')).toBe('=DUPLICATE(B2,B:B)');
    expect(legacyFormula('=MW(B:B)')).toBe('=MW(@B:B)');
  });
});

describe('a name written back to front', () => {
  it('keeps its place when the row of its fixed end goes', () => {
    // the sum from the cell's own row up to A1: used in row 5 it is 1 + 2 + 3 + 4 + 5
    const { wb, s } = sheetOf([['1'], ['2'], ['3'], ['4'], ['5']]);
    wb.edit('Name', () => { wb.setNames([{ name: 'Up', formula: '=Sheet1!$A5:$A$1' }]); s.setInput(0, 2, '=SUM(Up)'); });
    wb.edit('Delete', () => s.deleteRows(0, 1));
    expect(wb.names[0].formula).toBe('=Sheet1!$A5:$A$1');
    // (a running sum from a fixed cell down stays below the heading over it)
    const t = sheetOf([['100'], ['1'], ['2'], ['3'], ['4']]);
    t.wb.edit('Name', () => { t.wb.setNames([{ name: 'Run', formula: '=Sheet1!$A$2:$A1' }]); t.s.setInput(4, 2, '=SUM(Run)'); });
    expect(t.s.value(4, 2)).toBe(10);
    t.wb.edit('Delete', () => t.s.deleteRows(1, 1));
    expect(t.s.value(3, 2)).toBe(9);
  });
});

describe('a 3-D reference with a sheet missing', () => {
  it('names that sheet', () => {
    const { wb, s } = sheetOf([['1']]);
    expect(wb.formulaUnknown('=SUM(Sheet1:Nope!A1)', s)).toBe('there is no sheet called Nope');
    expect(wb.formulaUnknown('=SUM(Nope:Sheet2!A1)', s)).toBe('there is no sheet called Nope');
    expect(wb.formulaUnknown('=SUM(Nope!A1)', s)).toBe('there is no sheet called Nope');
    expect(wb.formulaUnknown('=SUM(Sheet1:Sheet2!A1)', s)).toBeNull();
  });
});

describe('a template’s picture', () => {
  it('is wide enough for its sparklines', () => {
    const { wb, s } = sheetOf([['1', '2', '3']]);
    expect(usedWidth(wb, () => 10)).toBe(30);
    wb.edit('Spark', () => s.setSparklines([makeSparklines('line', R(0, 0, 0, 2), R(0, 5)) as SparklineGroup]));
    expect(usedWidth(wb, () => 10)).toBe(60);
  });
});
