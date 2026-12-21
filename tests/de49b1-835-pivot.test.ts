// @vitest-environment jsdom
// PivotTable cache kinds (batch 835, review of #1302): a label with two cache items (the number 1 and the
// text "1") still reads back as one hidden item, and a filter showing that one label still names it.

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { pivotParts, readPivot } from '../src/io/xlsx-pivot';

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');

function book() {
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data', () => {
    s.setInput(0, 0, 'Code'); s.setInput(0, 1, 'Yield');
    s.setInput(1, 0, '1'); s.setInput(1, 1, '5');
    s.setInput(2, 0, "'1"); s.setInput(2, 1, '7');
    s.setInput(3, 0, '2'); s.setInput(3, 1, '9');
  });
  return { wb, s };
}
const pivot = (over: Partial<PivotTable>): PivotTable => ({
  id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$B$4', at: { row: 6, col: 0 }, rows: ['Code'], cols: [], values: [{ field: 'Yield', fn: 'sum' }],
  filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
});
const roundTrip = (pt: PivotTable) => {
  const { wb, s } = book();
  const parts = pivotParts(wb, s, pt, 1)!;
  return readPivot(xml(parts.table), xml(parts.cache('rId1')), 'Sheet1')!;
};

describe('PivotTable cache kinds read back', () => {
  it('reads a hidden label with two cache items back once', () => {
    expect(roundTrip(pivot({ hidden: { Code: ['1'] } })).hidden.Code).toEqual(['1']);
  });
  it('names the one label a filter shows, though it has two cache items', () => {
    const { wb, s } = book();
    const pt = pivot({ rows: [], filters: ['Code'], hidden: { Code: ['2'] } });
    expect(pivotParts(wb, s, pt, 1)!.table).toMatch(/<pageField fld="0" item="\d+"/);
    expect(roundTrip(pt).hidden.Code).toEqual(['2']);
  });
});
