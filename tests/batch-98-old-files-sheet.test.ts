// @vitest-environment jsdom
//
// Excel files: a PivotTable whose report Excel laid out again (its location in the file changed)
// is refreshed and removed over the cells Excel now gives it, not those it had when saved here.
// Files are built here in code; the runs are made up.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot, removePivot } from '../src/sheet/pivot-sheet';

const pictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };

describe('a PivotTable whose report Excel made smaller', () => {
  it('Clear All takes away only the cells Excel now gives the report', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    const runs = [['Catalyst', 'Yield'], ['Pd', '80'], ['Ni', '60'], ['Pd', '70']];
    wb.edit('data', () => runs.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const p: PivotTable = {
      id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$4', at: { row: 0, col: 4 },
      rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    wb.edit('pivot', () => { const kept = writePivot(s, p); if (typeof kept === 'string') throw new Error(kept); });
    // the report: a header, Ni, Pd and the grand total in E1:F4
    expect(s.pivots[0].last).toEqual({ r1: 0, c1: 4, r2: 3, c2: 5 });
    const files = unzipSync(await writeXlsx(wb, pictures));
    // in Excel: a run's catalyst changed to Pd and the PivotTable refreshed, so its report is E1:F3
    // (ECMA-376 Part 1, 18.10.1.49 location), and a note typed in E4, where the grand total was
    const def = Object.keys(files).find((k) => /pivotTables\/pivotTable\d+\.xml$/.test(k))!;
    const text = strFromU8(files[def]);
    expect(text).toContain('ref="E1:F4"');
    files[def] = strToU8(text.replace('ref="E1:F4"', 'ref="E1:F3"'));
    const back = (await readXlsx(zipSync(files))).book;
    const sh = back.sheets[0];
    expect(sh.pivots[0].last).toEqual({ r1: 0, c1: 4, r2: 2, c2: 5 });
    back.edit('note', () => sh.setInput(3, 4, 'Repeat run'));
    back.edit('Clear All', () => removePivot(sh, sh.pivots[0]));
    expect(sh.value(3, 4)).toBe('Repeat run');
    expect(sh.value(0, 4)).toBeFalsy();
  });
});
