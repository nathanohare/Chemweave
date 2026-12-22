// Rows put in or taken out at many places in one pass (Subtotal's): everything lands where the same
// single inserts and deletes, tested elsewhere, put it.

import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { keyOf, parseRange } from '../src/sheet/refs';
import { RowMoves } from '../src/sheet/row-moves';

const R = (t: string) => parseRange(t)!;

/** Everything on the sheets that moves with rows. */
const dump = (wb: Workbook) => JSON.stringify([wb.names.map((n) => [n.name, n.formula]), ...wb.sheets.map((s) => {
  const map = (m: Map<number, unknown>) => [...m].sort((a, b) => a[0] - b[0]);
  return {
    cells: map(s.cells), notes: map(s.notes), heights: map(s.rowHeights), hidden: map(s.hiddenRows), rowStyles: map(s.rowStyles), levels: map(s.rowLevels), folded: map(s.rowFolded),
    merges: s.merges, cf: s.condFormats, styles: s.rangeStyles, val: s.validations, charts: s.charts, sparks: s.sparklines, page: s.pageSetup, filter: s.filter, defs: map(s.colDefs), tables: s.tables,
  };
})]);

/** Two sheets with one of nearly everything that rows carry, 14 rows long. */
function busy(): Workbook {
  const wb = new Workbook(['Data', 'Other']);
  const [s, o] = wb.sheets;
  wb.edit('fill', () => {
    for (let r = 0; r < 14; r++) { s.setInput(r, 0, `run ${r}`); s.setInput(r, 1, String(r)); }
    s.setInput(0, 2, '=SUM(B1:B14)'); s.setInput(5, 2, '=B5+$B$6+B$7+SUM(B:B)'); s.setInput(13, 2, '=SUM(B9:B4)');
    o.setInput(0, 0, '=Data!B6'); o.setInput(1, 0, '=SUM(data!$B$4:B9)'); o.setInput(2, 0, '=B6+Data!B14');
    s.setNote(6, 0, { text: 'note' }); s.setRowHeight(7, 40); s.setRowHidden(9, true); s.setRowStyle(8, { bold: true }); s.setRowLevel(4, 1); s.setRowLevel(5, 2); s.setRowFolded(6, 2);
    s.setMerges([R('D4:D7'), R('E6:F6')]);
    s.setCondFormats([{ id: 1, ranges: [R('B2:B6'), R('B7:B7')], rule: { kind: 'formula', formula: '=B2>$B$8' }, look: {} } as never]);
    s.setRangeStyles([{ range: R('G3:G9'), style: { italic: true } }]);
    s.setValidations([{ ranges: [R('B4:B10')], kind: 'list', value1: '=$A$5:$A$8' } as never]);
    s.setSparklines([{ kind: 'line', color: '#000000', items: [{ row: 4, col: 8, data: 'B4:B9' }, { row: 6, col: 8, data: 'B7:C7' }] } as never]);
    s.setPageSetup({ rowBreaks: [4, 6, 9], printArea: [R('A1:C10')], titleRows: [0, 1] } as never);
    s.setColDef(10, { firstRow: 4, formula: '=B5*2', name: 'x' } as never);
    wb.setNames([{ name: 'limits', formula: '=Data!$B$5:$B$9' } as never]);
  });
  return wb;
}

describe('rows moved in one pass', () => {
  it('rows put in at many places at once land where single inserts put them, and undo in one step', () => {
    const places = [1, 4, 4, 6, 7, 10, 14];
    const once = busy(), single = busy();
    const before = dump(once);
    once.edit('rows', () => once.sheet.moveRows(RowMoves.insertAbove(places)));
    single.edit('rows', () => { for (const at of [...places].reverse()) single.sheet.insertRows(at, 1); });
    expect(dump(once)).toBe(dump(single));
    // =Data!B6 is seven rows down less the three places below row 6: 1, 4, 4 go in above it
    expect(once.sheets[1].cells.get(keyOf(0, 0))?.input).toBe('=Data!B9');
    once.undo();
    expect(dump(once)).toBe(before);
  });

  it('rows taken out at many places at once leave what single deletes leave, and undo in one step', () => {
    for (const gone of [[1, 4, 5, 6, 10], [3, 4, 5, 6, 7, 8, 9], [5], [13]]) {
      const once = busy(), single = busy();
      const before = dump(once);
      once.edit('rows', () => once.sheet.moveRows(RowMoves.remove(gone)));
      single.edit('rows', () => { for (const at of [...gone].reverse()) single.sheet.deleteRows(at, 1); });
      expect(dump(once)).toBe(dump(single));
      once.undo();
      expect(dump(once)).toBe(before);
    }
  });
});
