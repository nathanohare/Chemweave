// @vitest-environment jsdom
//
// The Chart Pane: a series name typed in stays when a row or column is added to the chart's data (the chart takes
// in the new cells; only names that come from a cell are taken afresh). Placeholder data, not chemistry.
import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange } from '../src/sheet/chart';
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
});
