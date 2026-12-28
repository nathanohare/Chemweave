// @vitest-environment jsdom
// Spreadsheet and Excel file faults of coordinators #2618. Values are worked by hand.

import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { chemistryTest, readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { blockFinder } from '../src/io/xlsx-cached';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newPivotId } from '../src/sheet/pivot';
import { newDataTableId } from '../src/sheet/what-if';
import { newValidation, listItems } from '../src/sheet/validation';
import { onRanges, VALIDATION } from '../src/sheet/rule-moves';
import { blockExtras, pasteExtras } from '../src/sheet/paste-extras';
import { newCondFormat } from '../src/sheet/conditional';
import { deleteCount, lineAreas, selectedLines } from '../src/ui/sheet-lines';

const pictures = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as XlsxPictures;
const reopen = async (wb: Workbook) => (await readXlsx(await writeXlsx(wb, pictures))).book;

function book(rows: string[][] = []) {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('set', () => rows.forEach((r, i) => r.forEach((v, c) => { if (v) s.setInput(i, c, v); })));
  return { wb, s };
}

describe('spreadsheet faults (coordinators #2618)', () => {
  it('deletes only the row when a whole column is selected with it', () => {
    const areas = [{ r1: 0, c1: 2, r2: 1048575, c2: 2 }, { r1: 2, c1: 0, r2: 2, c2: 16383 }];
    expect(selectedLines(lineAreas(areas, 'row'), 'row', (r) => deleteCount(r, 'row', 5))).toEqual([{ at: 2, n: 1 }]);
  });

  it('leaves out only whole columns, the last column among them', () => {
    const column = { r1: 0, c1: 3, r2: 1048575, c2: 16383 }, row = { r1: 2, c1: 0, r2: 2, c2: 16383 };
    expect(lineAreas([column, row], 'row')).toEqual([row]);
  });

  it('pastes many one-range rules repeated many times', () => {
    const { wb, s } = book();
    wb.edit('cf', () => s.setCondFormats(Array.from({ length: 6 }, (_, i) => newCondFormat([{ r1: 0, c1: i, r2: 0, c2: i }], { kind: 'formula', formula: '=A1>0', style: {} } as never))));
    let fits = false;
    wb.edit('p', () => { fits = pasteExtras(s, blockExtras(s, { r1: 0, c1: 0, r2: 1, c2: 5 }), { rows: 2, cols: 6 }, { row: 5, col: 0, down: 900 }, { conditional: true }); });
    expect(fits).toBe(true);
  });

  it('reads a unit from a column name, not a heading above, with Header Row off', () => {
    const { wb, s } = book([['Mass (g)'], [''], ['1']]);
    wb.edit('table', () => s.setTables([{ ...newTable({ r1: 2, c1: 0, r2: 3, c2: 0 }, []), header: false, columns: [{ name: 'Mass (mg)' }] }]));
    expect(s.headerUnit(2, 0)).toBe('mg');
  });

  it('deletes many separate rows in one pass, as one at a time would', () => {
    const rows = Array.from({ length: 80 }, (_, i) => [String(i + 1), `=A${i + 1}*2`]);
    const runs = Array.from({ length: 30 }, (_, i) => ({ at: 58 - i * 2, n: 1 }));
    const a = book([...rows, ['=SUM(A1:A80)']]), b = book([...rows, ['=SUM(A1:A80)']]);
    a.wb.edit('d', () => a.s.deleteRowRuns(runs));
    b.wb.edit('d', () => { for (const r of runs) b.s.deleteRows(r.at, r.n); });
    const all = (s: typeof a.s) => [...s.cells].map(([k, c]) => `${k} ${c.input}`).sort();
    expect(all(a.s)).toEqual(all(b.s));
  });

  it('will not put cut cells over part of a data table', () => {
    const { wb, s } = book();
    const t = (r1: number) => ({ id: newDataTableId(), ref: { r1, c1: 1, r2: r1 + 2, c2: 1 }, colInput: '=$Z$1' });
    wb.edit('t', () => s.setDataTables([t(1), t(10)]));
    // (B2:B4 with its formula row, cut to A9: its results would land on B10:B12)
    expect(s.dataTableSplit({ r1: 0, c1: 0, r2: 3, c2: 1 }, s, 8, 0)).toEqual({ r1: 10, c1: 1, r2: 12, c2: 1 });
    expect(s.dataTableSplit({ r1: 0, c1: 0, r2: 3, c2: 1 }, s, 20, 0)).toBeNull();
  });

  it('counts the pieces of all a rule’s ranges when a block is pasted many times', () => {
    const { wb, s } = book();
    const ranges = Array.from({ length: 20 }, (_, i) => ({ r1: 0, c1: i * 2, r2: 0, c2: i * 2 }));
    wb.edit('cf', () => s.setCondFormats([newCondFormat(ranges, { kind: 'formula', formula: '=A1>0', style: {} } as never)]));
    let fits = true;
    wb.edit('p', () => { fits = pasteExtras(s, blockExtras(s, { r1: 0, c1: 0, r2: 1, c2: 39 }), { rows: 2, cols: 40 }, { row: 5, col: 0, down: 1000 }, { conditional: true }); });
    expect([fits, s.condFormats[0].ranges.length]).toEqual([false, 20]);
  });

  it('says when a merged cell was left out for a table', () => {
    const { wb, s } = book(), { wb: other, s: to } = book();
    wb.edit('m', () => s.setMerges([{ r1: 2, c1: 0, r2: 2, c2: 1 }]));
    other.edit('t', () => to.setTables([newTable({ r1: 2, c1: 0, r2: 4, c2: 1 }, [])]));
    let told = false;
    other.edit('p', () => pasteExtras(to, blockExtras(s, { r1: 0, c1: 0, r2: 2, c2: 1 }), { rows: 3, cols: 2 }, { row: 0, col: 0, unmerged: () => { told = true; } }, { merges: true }));
    expect([told, to.merges]).toEqual([true, []]);
  });

  it('keeps a list’s values when its rule is widened upward', () => {
    const { s } = book([[''], [''], ['', '', '', 'c'], [''], ['', '', '', 'x']]);
    const rule = newValidation([{ r1: 4, c1: 0, r2: 5, c2: 0 }], { kind: 'list', value1: '=D3' } as never);
    const wide = onRanges(VALIDATION, rule, [{ r1: 0, c1: 0, r2: 5, c2: 0 }]);
    expect(listItems(wide, s, s.wb as never, 4, 0)).toEqual(['c']);
  });

  it('does not turn a list of the last two columns into the whole sheet a column to the right', () => {
    const { s } = book([['a']]);
    const rule = newValidation([{ r1: 0, c1: 1, r2: 0, c2: 2 }], { kind: 'list', value1: '=XFC:XFD' } as never);
    expect(listItems(rule, s, s.wb as never, 0, 2)).not.toContain('a');
  });

  it('tells a sheet’s own LAMBDA from a chemistry name of the same spelling on another', () => {
    const { wb } = book();
    const data = wb.sheet, other = wb.addSheet('Other');
    data.name = 'Data';
    wb.names.push({ name: 'Foo', formula: '=LAMBDA(x,x*2)', sheet: data }, { name: 'Foo', formula: '=MW("CCO")', sheet: other });
    const chem = chemistryTest(wb);
    expect([chem('=Data!Foo(A1)', data), chem('=Data!Foo(3)', other), chem('=Other!Foo', data)]).toEqual([false, false, true]);
  });

  it('brings back the rows a table’s filter hid as the filter’s', async () => {
    const { wb, s } = book([['n'], ['1'], ['2'], ['1']]);
    wb.edit('t', () => { s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 0 }, []), name: 'T1' }]); s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 0 }, conditions: {} }); s.setCondition(0, { kind: 'values', allowed: ['1'] }); });
    const back = (await reopen(wb)).sheet;
    expect([...back.hiddenRows]).toEqual([[2, 'filter']]);
  });

  it('takes a PivotTable value’s number format off when Excel reset it', async () => {
    const { wb, s } = book([['Code', 'Amount'], ['a', '5'], ['b', '7']]);
    wb.edit('p', () => s.setPivots([{ id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$B$3', at: { row: 6, col: 0 }, rows: ['Code'], cols: [], values: [{ field: 'Amount', fn: 'sum', numFmt: '0%' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true }]));
    const files = unzipSync(await writeXlsx(wb, pictures)), name = 'xl/pivotTables/pivotTable1.xml';
    files[name] = strToU8(strFromU8(files[name]).replace(/(<dataField [^>]*?) numFmtId="\d+"/, '$1'));
    const back = (await readXlsx(zipSync(files))).book.sheet.pivots[0];
    expect(back.values[0].numFmt).toBeUndefined();
  });

  it('finds the block of each of very many array formulas', () => {
    const { wb, s } = book();
    wb.build(() => { for (let i = 0; i < 32_000; i++) s.setCell(i * 2, 0, { input: '=[1]Sheet1!A1', array: { rows: 2, cols: 1 } }); });
    const find = blockFinder();
    let found = 0;
    for (const k of s.cells.keys()) if (find(s, k)) found++;
    expect(found).toBe(32_000);
  }, 60_000);
});
