// @vitest-environment jsdom
//
// Whole-row formatting (a row's own format, Excel's row s with customFormat, ECMA-376 Part 1,
// 18.3.1.73) and the Direction of chart error bars (both ways, or up or down only: Excel's c:errBarType
// both, plus or minus). The numbers are made-up data for the drawing, not chemistry.

import { describe, it, expect } from 'vitest';
import { Workbook, SMALL_BLOCK } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { chartFromRange, chartData, withDir } from '../src/sheet/chart';
import { groupSeries, newDashboard, resolveSource, chartOfColumns, type ChartTile } from '../src/sheet/dashboard';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import { newTable } from '../src/sheet/table-styles';
import { parseRange } from '../src/sheet/refs';
import { paintCells, cellPaintTarget } from '../src/format-painter';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';

const row = (r: number, r2 = r) => ({ r1: r, c1: 0, r2, c2: MAX_COLS - 1 });
const col = (c: number) => ({ r1: 0, c1: c, r2: MAX_ROWS - 1, c2: c });

describe('whole-row formatting', () => {
  it('goes with the Format Painter from whole rows to whole rows', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Fill Color', () => s.patchStyle(row(1), { fill: '#00ff00' }));
    const block = s.copy(row(1));
    // a cell clicked in column E: the whole row it is in, never past the last column
    expect(cellPaintTarget(block, { r1: 6, c1: 4, r2: 6, c2: 4 })).toEqual(row(6));
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 6, c1: 4, r2: 6, c2: 4 }));
    expect(s.rowStyles.get(6)).toEqual({ fill: '#00ff00' });
    // dragged over three rows: each takes it
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 10, c1: 2, r2: 12, c2: 3 }));
    expect([10, 11, 12].map((r) => s.rowStyles.get(r)?.fill)).toEqual(['#00ff00', '#00ff00', '#00ff00']);
    wb.undo();
    expect(s.rowStyles.has(11)).toBe(false);
  });

  it('keeps whole columns painted inside the sheet', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 2 }, { bold: true }));
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 2 });
    const to = cellPaintTarget(block, { r1: 0, c1: MAX_COLS - 2, r2: 0, c2: MAX_COLS - 2 });
    expect(to.c2).toBe(MAX_COLS - 1);
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 0, c1: MAX_COLS - 2, r2: 0, c2: MAX_COLS - 2 }));
    expect(s.colStyles.get(MAX_COLS - 1)?.bold).toBe(true);
  });

  it('takes borders set on whole rows', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Borders', () => s.setBorders(row(3, 4), 'outside'));
    expect(s.rowStyles.get(3)?.borders?.top).toEqual({ style: 'thin' });
    expect(s.rowStyles.get(4)?.borders?.bottom).toEqual({ style: 'thin' });
    expect(s.styleAt(4, 500)?.borders?.bottom).toEqual({ style: 'thin' });
    wb.edit('No Border', () => s.setBorders(row(3, 4), 'none'));
    expect(s.styleAt(4, 500)?.borders?.bottom).toBeUndefined();
  });

  it('takes a change worked out from each row\'s own formatting (Increase Indent)', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Indent', () => s.patchStyle(row(2), { indent: 1 }));
    wb.edit('Increase Indent', () => s.patchLineStyles(row(2), (st) => ({ indent: (st.indent ?? 0) + 1 })));
    expect(s.rowStyles.get(2)?.indent).toBe(2);
  });

  it('keeps a formatted column\'s formatting where a formatted row crosses it', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => s.patchStyle(col(1), { numFmt: '0.00', bold: true }));
    wb.edit('Fill Color', () => s.patchStyle(row(4), { fill: '#ffff00' }));
    expect(s.styleAt(4, 1)).toMatchObject({ numFmt: '0.00', bold: true, fill: '#ffff00' });
    expect(s.styleAt(4, 7)?.fill).toBe('#ffff00');
    expect(s.styleAt(4, 7)?.numFmt).toBeUndefined();
    wb.edit('Type', () => s.setInput(4, 1, '3.14159'));
    expect(s.shownText(4, 1)).toBe('3.14');
  });

  it('pasting a plain whole row takes a formatted row\'s formatting away', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Fill Color', () => s.patchStyle(row(8), { fill: '#ffff00' }));
    const plain = s.copy(row(1));
    expect(plain.rowStyles).toEqual([undefined]);
    wb.edit('Paste', () => s.paste({ row: 8, col: 0 }, plain));
    expect(s.rowStyles.has(8)).toBe(false);
  });

  it('formats rows to the foot of the sheet without a million rows of their own', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'head'); s.setInput(20, 0, 'x'); });
    wb.edit('Fill Color', () => s.patchStyle(row(1, MAX_ROWS - 1), { fill: '#ffff00' }));
    // the rows down to the last in use
    expect(s.rowStyles.size).toBe(20);
    expect(s.styleAt(20, 9)?.fill).toBe('#ffff00');
    // a block not bigger than SMALL_BLOCK rows is formatted row by row
    wb.edit('Fill Color', () => s.patchStyle(row(100, 100 + SMALL_BLOCK - 1), { fill: '#00ff00' }));
    expect(s.rowStyles.size).toBe(20 + SMALL_BLOCK);
  });
});

describe('error bar Direction', () => {
  const paths = (items: Item[]) => items.filter((i): i is Extract<Item, { kind: 'path' }> => i.kind === 'path');
  const ys = (p: Extract<Item, { kind: 'path' }>) => p.segs.filter((s) => s.k !== 'Z').map((s) => (s as { y: number }).y);

  function columnChart() {
    const wb = new Workbook();
    wb.edit('fill', () => [['', 'A'], ['x', 10]].forEach((line, i) => line.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'column');
    c.legend = 'none';
    return { wb, c };
  }

  it('draws a cap only at the end a one-way bar runs to', () => {
    const drawn = (dir?: 'plus' | 'minus') => {
      const { wb, c } = columnChart();
      c.series[0].errors = { kind: 'fixed', value: 2, ...(dir ? { dir } : {}) };
      const data = chartData(wb, wb.sheet, c);
      const v = new VectorContext();
      drawChart(v, c, data, 360, 240);
      const bar = paths(v.items).find((p) => p.fill === data[0].color)!;
      const whisker = paths(v.items).find((p) => p.stroke?.color === '#404040')!;
      return { top: Math.min(...ys(bar)), span: ys(whisker) };
    };
    const both = drawn();
    // the bar's line and a cap at each end: three lines
    expect(both.span).toHaveLength(6);
    const up = drawn('plus');
    expect(up.span).toHaveLength(4);
    // all of it at or above the top of the column (y grows downwards)
    expect(Math.max(...up.span)).toBeCloseTo(up.top, 5);
    const down = drawn('minus');
    expect(down.span).toHaveLength(4);
    expect(Math.min(...down.span)).toBeCloseTo(down.top, 5);
  });

  it('survives a change of the kind of bars', () => {
    expect(withDir({ kind: 'percent', value: 5 }, { kind: 'fixed', value: 1, dir: 'minus' })).toEqual({ kind: 'percent', value: 5, dir: 'minus' });
    expect(withDir({ kind: 'stdev', value: 1 }, undefined)).toEqual({ kind: 'stdev', value: 1 });
  });

  it('stays one way in a dashboard tile that averages its rows', () => {
    const wb = new Workbook();
    wb.edit('fill', () => [['', 'A'], ['x', 10], ['x', 12], ['y', 5], ['y', 7]].forEach((line, i) => line.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'column');
    c.series[0].errors = { kind: 'fixed', value: 1, dir: 'plus' };
    const [d] = groupSeries(chartData(wb, wb.sheet, c), 'column', 'average');
    // the standard deviation of 10 and 12 (and of 5 and 7) is √2
    expect(d.plus!.map((v) => v.toFixed(4))).toEqual([Math.SQRT2.toFixed(4), Math.SQRT2.toFixed(4)]);
    expect(d.minus).toEqual([0, 0]);
  });

  it('saves a minus-only bar of a dashboard tile to Excel with its amounts and Direction', () => {
    const wb = new Workbook(['Screen']);
    const sh = wb.sheet;
    wb.edit('fill', () => {
      sh.setInput(0, 0, 'Catalyst'); sh.setInput(0, 1, 'Yield');
      for (let i = 1; i <= 3; i++) { sh.setInput(i, 0, `Cat ${i}`); sh.setInput(i, 1, String(40 + i)); }
      sh.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Screen1' }]);
    });
    const res = resolveSource(wb, { table: 'Screen1' })!;
    const chart = chartOfColumns(res, 'column', 'Catalyst', ['Yield'], 141);
    chart.series[0].errors = { kind: 'fixed', value: 2, dir: 'minus' };
    const tile: ChartTile = { id: 140, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart };
    const dsh = wb.edit('d', () => { const x = wb.addSheet('Dash'); x.setDashboard({ ...newDashboard(), tiles: [tile] }); return x; });
    const { sheet } = dashboardStandIn(wb, dsh);
    const e = sheet.charts[0].series[0].errors!;
    expect(e.dir).toBe('minus');
    const R = parseRange(e.plus!.replace(/^=Dash!/, ''))!;
    expect(Array.from({ length: R.r2 - R.r1 + 1 }, (_, i) => sheet.value(R.r1 + i, R.c1))).toEqual([2, 2, 2]);
  });
});
