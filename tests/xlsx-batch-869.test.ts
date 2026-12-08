// Excel, ODS and XLS batch (4) (coordinators #869): a PivotTable's grid shows the same unique value
// names the file saves ("Sum of Yield2" for a second "Sum of Yield"), as Excel's own grid does.
import { describe, it, expect } from 'vitest';
import { layoutPivot, sourceOf, newPivotId, pivotChartSeries, type PivotTable } from '../src/sheet/pivot';

const RUNS = [
  ['Catalyst', 'Yield'],
  ['Pd', 80],
  ['Ni', 60],
];
const pivot = (over: Partial<PivotTable>): PivotTable => ({
  id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$3', at: { row: 0, col: 4 },
  rows: [], cols: [], values: [], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
});

describe('PivotTable value names in the grid', () => {
  const src = sourceOf(RUNS);
  if (typeof src === 'string') throw new Error(src);

  it('two sums of the same field head their columns as the file names them', () => {
    const pt = pivot({ rows: ['Catalyst'], values: [{ field: 'Yield', fn: 'sum' }, { field: 'Yield', fn: 'sum' }] });
    const rep = layoutPivot(pt, src);
    if (typeof rep === 'string') throw new Error(rep);
    const heads = rep.cells.flat().filter((v) => typeof v === 'string' && v.includes('of Yield'));
    expect(heads).toContain('Sum of Yield');
    expect(heads).toContain('Sum of Yield2');
    expect(rep.valueNames).toEqual(['Sum of Yield', 'Sum of Yield2']);
    const series = pivotChartSeries(rep, pt.at, 'Sheet1', pt);
    expect(series.map((s) => s.name)).toEqual(['Sum of Yield', 'Sum of Yield2']);
  });

  it('a source column already named like a value pushes the value to the next number', () => {
    const s2 = sourceOf([['Catalyst', 'Yield', 'Sum of Yield'], ['Pd', 80, 1]]);
    if (typeof s2 === 'string') throw new Error(s2);
    const rep = layoutPivot(pivot({ rows: ['Catalyst'], values: [{ field: 'Yield', fn: 'sum' }] }), s2);
    if (typeof rep === 'string') throw new Error(rep);
    expect(rep.cells[0]).toEqual(['Row Labels', 'Sum of Yield2']);
  });
});
