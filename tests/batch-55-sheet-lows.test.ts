// [C] batch 55: Spreadsheet engine lows (coordinators #1228). Each test fails before its fix.
// The values are worked by hand from the formulas in each test.
import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { newDataTableId, type DataTable } from '../src/sheet/what-if';

function book(cells: Record<string, string>) {
  const wb = new Workbook();
  const s = wb.sheets[0];
  wb.edit('set', () => {
    for (const [ref, v] of Object.entries(cells)) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
      s.setInput(Number(m[2]) - 1, m[1].charCodeAt(0) - 65, v);
    }
  });
  return { wb, s };
}

describe('What-If Analysis ▸ Data Table', () => {
  it('works out a formula that reads its input through INDIRECT for each value tried', () => {
    // B1 is the input; H9 = B1*2 and C3 = INDIRECT("H9") (typed first, so worked out before H9 in the made order); 1 and 2 tried in B4:B5, so C4:C5 hold 2 and 4
    const { wb, s } = book({ C3: '=INDIRECT("H9")', B1: '1', H9: '=B1*2', B4: '1', B5: '2' });
    const t: DataTable = { id: newDataTableId(), ref: { r1: 3, c1: 2, r2: 4, c2: 2 }, colInput: '=$B$1' };
    wb.edit('table', () => s.setDataTables([t]));
    expect([s.value(3, 2), s.value(4, 2)]).toEqual([2, 4]);
    // and the sheet itself is as it was
    expect([s.value(0, 1), s.value(8, 7), s.value(2, 2)]).toEqual([1, 2, 2]);
  });
});
