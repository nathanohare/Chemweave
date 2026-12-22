// Spreadsheet calculations, charts, dashboards and fills: whole-column arrays, Simplex LP with limits
// of 0, a bar chart's gridlines, charts read back from Word and PowerPoint, picks on a dashboard, and
// fills that pass over filtered rows and merged blocks. Expected numbers are worked out beside each.

import { describe, expect, it } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { lp, type SolverModel } from '../src/sheet/solver';
import { runSolver } from '../src/sheet/solver-sheet';
import { chartFromRange, type ChartKind } from '../src/sheet/chart';
import { newChartBox, sameBoxData } from '../src/sheet/chart-box';
import { chartOfColumns, kpiValue, newDashboard, resolveSource, tileMask, type ChartTile, type Dashboard, type KpiTile, type SlicerTile, type Tile } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { fillSeries } from '../src/sheet/data-tools';
import { goalSeek } from '../src/sheet/what-if';
import { addSubtotals } from '../src/sheet/outline';
import { newCondFormatId } from '../src/sheet/conditional';
import { MAX_COLS, MAX_ROWS, parseRange } from '../src/sheet/refs';

const R = (t: string) => parseRange(t)!;
/** Rows of cells typed from a sheet's cell, A1 when not given. */
function type(s: Sheet, rows: (string | number)[][], at = 'A1'): void {
  const { r1, c1 } = R(at);
  s.wb.edit('type', () => rows.forEach((row, i) => row.forEach((v, j) => { if (v !== '') s.setInput(r1 + i, c1 + j, String(v)); })));
}
const inputs = (s: Sheet, block: string) => {
  const { r1, c1, r2, c2 } = R(block);
  return Array.from({ length: r2 - r1 + 1 }, (_, i) => Array.from({ length: c2 - c1 + 1 }, (_x, j) => s.cell(r1 + i, c1 + j)?.input ?? ''));
};

describe('arrays worked out from whole columns', () => {
  // a sheet has 1048576 rows (Microsoft Support, "Excel specifications and limits"); three of A and B are filled
  const at = (formula: string) => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, [['x', 'y', formula], ['x', 'y'], ['x', 'y']]);
    return wb.sheet.value(0, 2);
  };
  it('SUMPRODUCT counts the empty rows to the foot of the sheet', () => {
    expect(at('=SUMPRODUCT(--(A:A=""),--(B:B=""))')).toBe(1048576 - 3);
    expect(at('=SUMPRODUCT(--(A:A="x"),--(B:B="y"))')).toBe(3);
  });
  it('SUM does too', () => {
    expect(at('=SUM(--(A:A=""))')).toBe(1048576 - 3);
  });
  it('over more columns than an array can list', () => {
    // five whole empty columns: 5 x 1048576 cells
    expect(at('=SUM(--(D:H=""))')).toBe(5 * 1048576);
    expect(at('=MAX(--(D:H=""))')).toBe(1);
    expect(at('=AVERAGE(--(D:H="x"))')).toBe(0);
  });
  it('a hundred such sums are quick to recalculate', () => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, Array.from({ length: 200 }, (_, i) => [2, 3, i < 100 ? '=SUM($A:$A*$B:$B)' : '']));
    for (let i = 0; i < 4; i++) type(wb.sheet, [[2 + i]]);
    expect(wb.sheet.value(50, 2)).toBe(199 * 6 + 5 * 3);
  });
});

describe('Solver', () => {
  it('Simplex LP finds the answer of a model with limits of 0', () => {
    // x1 + x2 = 40, x2 no more than 0 (-0.1 x2 >= 0) and 0.7 x1 >= 0.5 x2: x1 = 40, x2 = 0, cost 4*40 = 160
    const got = lp([4, 6], [[1, 1], [0, -0.1], [0.7, -0.5]], [40, 0, 0], ['=', '>=', '>='], [0, 0], [Infinity, Infinity]);
    expect(got.status).toBe('optimal');
    expect(got.x[0]).toBeCloseTo(40, 6);
    expect(got.x[1]).toBeCloseTo(0, 6);
  });

  it('stopped before it found any answer, it does not offer one', () => {
    // A1 + A2 >= 7.5 with whole numbers, and no time at all to look
    const wb = new Workbook(['Model']);
    type(wb.sheet, [['1', '=A1+A2'], ['1', '=A1^2+A2^2']]);
    const m: SolverModel = { objective: '=$B$2', goal: 'min', vars: '=$A$1:$A$2', nonNegative: true, engine: 'grg', maxTime: 1e-9,
      constraints: [{ lhs: '=$B$1', rel: '>=', rhs: '7.5' }, { lhs: '=$A$1:$A$2', rel: 'int', rhs: '' }] };
    const run = runSolver(wb, wb.sheet, m);
    if (typeof run === 'string') throw new Error(run);
    expect([Number.isFinite(run.result.f), run.ok]).toEqual([false, false]);
  });
});

describe('Goal Seek', () => {
  it('does not call a value half a percent off found', () => {
    expect(goalSeek(() => 0.01005, 0.01, 1).found).toBe(false);
  });
});

describe('gridlines of a new chart', () => {
  it('a dashboard\'s bar chart too', () => {
    const wb = new Workbook(['Data', 'Dash']);
    type(wb.sheet, [['Metal', 'Yield'], ['Pd', 80], ['Ni', 60]]);
    const c = chartOfColumns(resolveSource(wb, { range: 'Data!A1:B3' })!, 'bar', 'Metal', ['Yield'], 1);
    expect([!!c.x.grid, !!c.y.grid]).toEqual([true, false]);
  });


  it.each([['bar', true, false], ['column', false, true], ['line', false, true]] as const)('%s: across its values', (kind, x, y) => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, [['Metal', 'Yield'], ['Pd', 80], ['Ni', 60]]);
    const c = chartFromRange(wb.sheet, R('A1:B3'), kind as ChartKind);
    expect([!!c.x.grid, !!c.y.grid]).toEqual([x, y]);
  });
});

describe('a chart read back from Word or PowerPoint', () => {
  it('is the same chart when its percentages, dates and TRUE come back as the text they were drawn as', () => {
    const cells = (label: string) => [['Load', 'Yield'], ['none', '40'], [label, '80']];
    for (const [typed, shown] of [['50%', "'50%"], ['TRUE', "'TRUE"]]) {
      const made = newChartBox('column', 360, 216, cells(typed));
      expect(sameBoxData(made, { ...made, cells: cells(shown) }), typed).toBe(true);
      expect(sameBoxData(made, { ...made, cells: cells('other') })).toBe(false);
    }
  });
});

describe('a pick on a dashboard filters all the data its rows belong to', () => {
  const place = { x: 0, y: 0, w: 4, h: 4 };
  const dash = (...tiles: Tile[]): Dashboard => ({ ...newDashboard(), tiles });
  const slicer = (range: string, column: string, selected: string[]): SlicerTile => ({ id: 50, kind: 'slicer', ...place, source: { range }, column, selected });
  const kpi = (range: string, column: string): KpiTile => ({ id: 60, kind: 'kpi', ...place, source: { range }, column, agg: 'sum' }) as KpiTile;

  it('a slicer on the first columns of a block, for a tile of the next column', () => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, [['Metal', 'Run', 'Yield'], ['Pd', 1, 10], ['Ni', 2, 20], ['Pd', 3, 40]]);
    // the two Pd rows: 10 + 40
    expect(kpiValue(wb, kpi('Data!C1:C4', 'Yield'), tileMask(wb, dash(slicer('Data!A1:B4', 'Metal', ['Pd']))))).toBe(50);
  });

  it('a column worked out beside a table', () => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, [['Metal', 'Yield', 'Half'], ['Pd', 10, 5], ['Ni', 20, 10], ['Pd', 40, 20]]);
    wb.edit('table', () => wb.sheet.setTables([{ ...newTable(R('A1:B4'), []), name: 'Runs' }]));
    expect(kpiValue(wb, kpi('Data!C1:C4', 'Half'), tileMask(wb, dash(slicer('Data!A1:B4', 'Metal', ['Pd']))))).toBe(25);
  });

  it('a click on a chart, for a tile whose block has a blank column in it', () => {
    const wb = new Workbook(['Data']);
    type(wb.sheet, [['Metal', 'Yield', '', 'Mass'], ['Pd', 10, '', 1], ['Ni', 20, '', 2], ['Pd', 40, '', 4]]);
    const source = { range: 'Data!A1:D4' };
    const chart: ChartTile = { id: 1, kind: 'chart', ...place, chart: chartOfColumns(resolveSource(wb, { range: 'Data!A1:B4' })!, 'column', 'Metal', ['Yield'], 101), pick: [{ level: 0, value: 'Pd' }] };
    const total: KpiTile = { ...kpi('Data!A1:D4', 'Mass'), source };
    // Pd's rows: 1 + 4
    expect(kpiValue(wb, total, tileMask(wb, dash(chart, total)))).toBe(5);
  });
});

describe('fills pass over', () => {
  it('the hidden rows of a filtered list: Fill Series counts on over those showing', () => {
    const wb = new Workbook(['Data']), s = wb.sheet;
    type(s, [['Key', 'n'], ['a', 1], ['b', 20], ['a', 30], ['b', 40], ['a', 50]]);
    wb.edit('filter', () => s.setFilter({ range: R('A1:B6'), conditions: { 0: { kind: 'values', allowed: ['a'] } } }));
    wb.edit('series', () => { fillSeries(s, R('B2:B6'), { by: 'columns', type: 'linear', step: 1 } as never); });
    expect(inputs(s, 'B2:B6').flat()).toEqual(['1', '20', '2', '40', '3']);
  });

  it('the cells under a merged block', () => {
    const wb = new Workbook(['Data']), s = wb.sheet;
    type(s, [['7']]);
    wb.edit('merge', () => s.merge(R('A3:A4')));
    wb.edit('fill', () => s.fill(R('A1:A1'), R('A1:A6'), false));
    expect(inputs(s, 'A1:A6').flat()).toEqual(['7', '7', '7', '', '7', '7']);
    wb.edit('series', () => { fillSeries(s, R('A1:A6'), { by: 'columns', type: 'linear', step: 1 } as never); });
    expect(inputs(s, 'A1:A6').flat()).toEqual(['7', '8', '9', '', '11', '12']);
  });

  it('thousands of merged blocks, quickly', () => {
    const wb = new Workbook(['Data']), s = wb.sheet, n = 24000;
    type(s, [[1, 2, 3, 4]]);
    wb.edit('merge', () => s.setMerges(Array.from({ length: n / 4 }, (_, i) => ({ r1: 4 * i + 2, r2: 4 * i + 3, c1: 0, c2: 0 }))));
    wb.edit('fill', () => s.fill(R('A1:D1'), { r1: 0, c1: 0, r2: n - 1, c2: 3 }, false));
    expect(inputs(s, `A${n - 1}:B${n}`)).toEqual([['1', '2'], ['', '2']]);
  });
});

describe('formatting on a sheet with thousands of formatted rows', () => {
  it('goes on whole rows a second time, quickly, and where they cross a formatted column', () => {
    const wb = new Workbook(['Data']), s = wb.sheet, n = 4000;
    wb.edit('look', () => {
      for (let r = 0; r < n; r += 2) s.setRowStyle(r, { fill: '#EEEEEE' });
      s.patchStyle({ r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 }, { bold: true });
    });
    const rows = { r1: 0, c1: 0, r2: n - 1, c2: MAX_COLS - 1 };
    wb.edit('Italic', () => s.patchStyle(rows, { italic: true }));
    wb.edit('Underline', () => s.patchStyle(rows, { underline: true }));
    const look = (r: number, c: number) => { const { bold, italic, underline, fill } = s.styleAt(r, c) ?? {}; return [!!bold, !!italic, !!underline, fill]; };
    expect(look(3000, 2)).toEqual([true, true, true, '#EEEEEE']);
    expect(look(3001, 2)).toEqual([true, true, true, undefined]);
    expect(look(3000, 5)).toEqual([false, true, true, '#EEEEEE']);
    expect(look(n + 5, 2)).toEqual([true, false, false, undefined]);
  }, 5000);
});

describe('Subtotal, with a rule on another sheet reading the list', () => {
  it('keeps each of its cells reading the cell it read, quickly', () => {
    const wb = new Workbook(['Data', 'Other']), [s, other] = wb.sheets, groups = 1500;
    type(s, [['Key', 'n'], ...Array.from({ length: groups * 2 }, (_, i) => [`k${String(i >> 1).padStart(5, '0')}`, i])]);
    wb.edit('rule', () => other.setCondFormats([{ id: newCondFormatId(), ranges: [{ r1: 1, c1: 0, r2: groups * 2, c2: 0 }], rule: { kind: 'formula', formula: '=Data!B2>5', look: {} } } as never]));
    wb.edit('Subtotal', () => { addSubtotals(s, { r1: 0, c1: 0, r2: groups * 2, c2: 1 }, { by: 0, fn: 9, cols: [1] } as never); });
    // the last row of the list went down by a row for each group before its own
    const last = other.condFormats.find((c) => c.ranges.some((r) => r.r2 === groups * 2))! as { ranges: { r1: number }[]; rule: { formula?: string } };
    expect(last.rule.formula).toBe(`=Data!B${last.ranges[0].r1 + 1 + groups - 1}>5`);
  });
});
