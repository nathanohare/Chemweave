// @vitest-environment jsdom
//
// The Chart Pane: a series name typed in stays when a row or column is added to the chart's data (the chart takes
// in the new cells; only names that come from a cell are taken afresh). Placeholder data, not chemistry.
import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, mapChartRefs } from '../src/sheet/chart';
import { adjustFormula } from '../src/sheet/formula';
import { rechart } from '../src/ui/chart-editor';

describe('Chart Pane series names when the data grows', () => {
  it('keeps a name typed in after a row is added', () => {
    const wb = new Workbook();
    const sh = wb.sheet;
    wb.edit('fill', () => { sh.setInput(0, 0, 'x'); sh.setInput(0, 1, 'Run 1'); sh.setInput(1, 0, '1'); sh.setInput(1, 1, '2'); sh.setInput(2, 0, '2'); sh.setInput(2, 1, '3'); });
    const c = chartFromRange(sh, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'scatter');
    c.series[0].name = 'My series';
    wb.edit('row', () => { sh.setInput(3, 0, '3'); sh.setInput(3, 1, '5'); });
    const out = rechart(c, sh, { r1: 0, c1: 0, r2: 3, c2: 1 });
    expect(out.series[0].name).toBe('My series');
    expect(out.series[0].y).toContain('$4');
  });
  it('a name from the header cell still follows the cells', () => {
    const wb = new Workbook();
    const sh = wb.sheet;
    wb.edit('fill', () => { sh.setInput(0, 0, 'x'); sh.setInput(0, 1, 'Run 1'); sh.setInput(1, 0, '1'); sh.setInput(1, 1, '2'); });
    const c = chartFromRange(sh, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'scatter');
    const out = rechart(c, sh, { r1: 0, c1: 0, r2: 2, c2: 2 });
    expect(out.series[0].name).toBe(c.series[0].name);
    expect(out.series[0].name?.startsWith('=')).toBe(true);
  });
  it('keeps a name typed in with its column when a column to its left is deleted or inserted', () => {
    for (const count of [-1, 1]) {
      const wb = new Workbook();
      const sh = wb.sheet;
      wb.edit('fill', () => ['x', 'A', 'B', 'C'].forEach((h, c) => { sh.setInput(0, c, h); sh.setInput(1, c, String(c + 1)); sh.setInput(2, c, String(c + 2)); }));
      const c = chartFromRange(sh, { r1: 0, c1: 0, r2: 2, c2: 3 }, 'scatter');
      // (the name typed on the series of column C)
      c.series[1].name = 'Typed';
      wb.edit('cols', () => (count < 0 ? sh.deleteCols(1, 1) : sh.insertCols(1, 1)));
      if (count > 0) wb.edit('fill', () => { sh.setInput(0, 1, 'New'); sh.setInput(1, 1, '7'); sh.setInput(2, 1, '8'); });
      // (as the pane's chart follows the columns, as a chart on a sheet does)
      const moved = mapChartRefs(c, (f) => adjustFormula(f, sh.name, { sheet: sh.name, axis: 'col', at: 1, count }));
      const out = rechart(moved, sh, { r1: 0, c1: 0, r2: 2, c2: count < 0 ? 2 : 4 });
      const typed = out.series.findIndex((x) => x.name === 'Typed');
      // (column C's data: in B after the delete, in D after the insert)
      expect(out.series[typed]?.y, String(count)).toContain(count < 0 ? '$B$' : '$D$');
      expect(out.series.filter((x) => x.name === 'Typed'), String(count)).toHaveLength(1);
    }
  });
});
