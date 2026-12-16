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

describe('a PivotTable whose saved location is bigger than its report', () => {
  it('Clear All leaves a cell beside the report that the location takes in', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    const runs = [['Catalyst', 'Yield'], ['Pd', '80'], ['Ni', '60'], ['Pd', '70']];
    wb.edit('data', () => runs.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const p: PivotTable = {
      id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$4', at: { row: 0, col: 4 },
      rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    wb.edit('pivot', () => { const kept = writePivot(s, p); if (typeof kept === 'string') throw new Error(kept); });
    expect(s.pivots[0].last).toEqual({ r1: 0, c1: 4, r2: 3, c2: 5 });
    // a run's catalyst changed to Cu and not refreshed: the report on the sheet is still E1:F4, but
    // the file's location (written for the report as it would be now) is one row longer; a note in E5
    wb.edit('change', () => { s.setInput(3, 0, 'Cu'); s.setInput(4, 4, 'Repeat run'); });
    const files = unzipSync(await writeXlsx(wb, pictures));
    const def = Object.keys(files).find((k) => /pivotTables\/pivotTable\d+\.xml$/.test(k))!;
    expect(strFromU8(files[def])).toContain('ref="E1:F5"');
    const back = (await readXlsx(zipSync(files))).book;
    const sh = back.sheets[0];
    expect(sh.pivots[0].last).toEqual({ r1: 0, c1: 4, r2: 3, c2: 5 });
    back.edit('Clear All', () => removePivot(sh, sh.pivots[0]));
    expect(sh.value(4, 4)).toBe('Repeat run');
    expect(sh.value(0, 4)).toBeFalsy();
  });

  it('a report filter over a report one column wide keeps both its cells in the report', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    const runs = [['Catalyst', 'Solvent'], ['Pd', 'THF'], ['Ni', 'DMF'], ['Pd', 'THF']];
    wb.edit('data', () => runs.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const p: PivotTable = {
      id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$4', at: { row: 0, col: 4 },
      rows: ['Catalyst'], cols: [], values: [], filters: ['Solvent'], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    wb.edit('pivot', () => { const kept = writePivot(s, p); if (typeof kept === 'string') throw new Error(kept); });
    const laid = s.pivots[0].last!;
    // the filter's name in E1 and its value in F1, a blank row, then the report one column wide
    expect(laid.c2).toBe(5);
    const files = unzipSync(await writeXlsx(wb, pictures));
    const def = Object.keys(files).find((k) => /pivotTables\/pivotTable\d+\.xml$/.test(k))!;
    // as Excel writes it: the location is the report's own column (ECMA-376 Part 1, 18.10.1.49),
    // the filter above it left out
    const text = strFromU8(files[def]).replace(/<location ref="([A-Z]+)(\d+):[A-Z]+(\d+)"/, '<location ref="$1$2:$1$3"');
    expect(text).toMatch(/<location ref="E3:E\d+"/);
    files[def] = strToU8(text);
    // (as Excel would save it, its location is all it says of the report: our own record of it left out)
    const back = (await readXlsx(zipSync(files))).book;
    const sh = back.sheets[0];
    expect(sh.pivots[0].last).toEqual({ ...laid });
    back.edit('Clear All', () => removePivot(sh, sh.pivots[0]));
    expect(sh.value(0, 5)).toBeFalsy();
  });
});
