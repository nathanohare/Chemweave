// @vitest-environment jsdom
//
// A file whose own copy gives two data tables, or two PivotTables, the same id (two sheets, one copied from the
// other before ids were kept apart) reads with each id once: the second keeps what the copy says of it with a new
// id, as tables already do. Placeholder data, not chemistry.
import { describe, it, expect } from 'vitest';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newDataTableId } from '../src/sheet/what-if';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };

function book(): Workbook {
  const wb = new Workbook(['Runs', 'One', 'Two']);
  const [s, a, b] = wb.sheets;
  const dt = newDataTableId(), pid = newPivotId();
  wb.edit('data', () => {
    [['Group', 'Value'], ['x', 1], ['y', 2], ['x', 3]].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, String(v))));
    for (const m of [a, b]) {
      m.setInput(0, 1, '1');
      m.setInput(2, 2, '=B1*2+1');
      for (const [r, v] of [[3, 1], [4, 2], [5, 3]]) m.setInput(r, 1, String(v));
      m.setDataTables([{ id: dt, ref: { r1: 3, c1: 2, r2: 5, c2: 2 }, colInput: '=$B$1' }]);
    }
  });
  wb.edit('pivot', () => {
    for (const m of [a, b]) {
      const pt: PivotTable = {
        id: pid, name: 'PivotTable1', source: '=Runs!$A$1:$B$4', at: { row: 0, col: 6 },
        rows: ['Group'], cols: [], values: [{ field: 'Value', fn: 'sum' }], filters: [], hidden: {},
        layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
      };
      writePivot(m, pt);
    }
  });
  return wb;
}

describe('ids repeated in a saved file', () => {
  it('data tables and PivotTables each get an id of their own when read', async () => {
    const wb = book();
    expect(wb.sheets[1].dataTables[0].id).toBe(wb.sheets[2].dataTables[0].id);
    expect(wb.sheets[1].pivots[0].id).toBe(wb.sheets[2].pivots[0].id);
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    const dts = back.sheets.flatMap((x) => x.dataTables.map((t) => t.id));
    const pts = back.sheets.flatMap((x) => x.pivots.map((p) => p.id));
    expect(dts).toHaveLength(2);
    expect(pts).toHaveLength(2);
    expect(new Set(dts).size).toBe(2);
    expect(new Set(pts).size).toBe(2);
    // (the second keeps what our copy says of it: its name and layout)
    expect(back.sheets[2].pivots[0]).toMatchObject({ name: 'PivotTable1', rows: ['Group'] });
    // (the first keeps the saved id)
    expect(back.sheets[1].dataTables[0].id).toBe(wb.sheets[1].dataTables[0].id);
    expect(back.sheets[1].pivots[0].id).toBe(wb.sheets[1].pivots[0].id);
  });
});
