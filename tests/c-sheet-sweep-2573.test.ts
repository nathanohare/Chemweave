// @vitest-environment jsdom
// Spreadsheet findings of coordinators #2573: values an array filled in and Paste Values, a query's
// Total Row, very large ranges, Find and Replace in several blocks, pictures cut into another
// workbook, PivotTables with a running total, hidden points of a scatter chart, and functions of
// whole columns. The numbers are sums of the row numbers or of the few cells typed, by hand.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { findCells } from '../src/sheet/data-tools';
import { looksUpEmpties, workOutLooks, newCondFormat } from '../src/sheet/conditional';
import { jsonTable, runSteps, type QTable, type Query } from '../src/sheet/query';
import { writeResult } from '../src/sheet/query-sheet';
import { chartData, type Chart } from '../src/sheet/chart';
import { layoutPivot, newPivotId, type PivotTable } from '../src/sheet/pivot';
import { needsFile } from '../src/io/xlsx-pivot-kept';
import { excelFieldsNote, writePivot, readSource, reportOf } from '../src/sheet/pivot-sheet';
import { bookTable } from '../src/ui/sheet-query-ui';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const fill = (s: Sheet, rows: string[][], r0 = 0): void => rows.forEach((row, r) => row.forEach((v, c) => { if (v) s.setInput(r + r0, c, v); }));
/** The value of a formula in a cell of a sheet that holds `cells`. */
function valueOf(formula: string, cells: Record<string, string> = {}) {
  const wb = new Workbook(['Sheet1', 'Data']), [s, d] = wb.sheets;
  wb.edit('t', () => {
    for (const [at, v] of Object.entries(cells)) { const [r, c] = at.split(',').map(Number); d.setInput(r, c, v); }
    s.setInput(0, 0, formula);
  });
  return s.value(0, 0);
}
const codeOf = (v: unknown) => (isError(v as never) ? (v as { code: string }).code : v);

beforeEach(() => { stubBrowser(); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('copying and pasting', () => {
  it('Paste Values of whole rows brings every value an array filled in', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, '=SEQUENCE(1,3)'); s.setInput(9, MAX_COLS - 1, 'far'); });
    const block = s.copy(R(0, 0, 9, MAX_COLS - 1));
    wb.edit('paste', () => s.paste({ row: 20, col: 0 }, block, 'values'));
    expect([0, 1, 2, 3].map((c) => s.value(20, c))).toEqual([1, 2, 3, null]);
  });

  it('a picture placed in a cell stays where it is when it is cut into another workbook', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb, flashes, priv } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const from = new Workbook(['Other']), a = from.sheets[0], s = wb.sheets[0];
    for (const [b, x] of [[wb, s], [from, a]] as const) b.edit('t', () => { x.setInput(0, 0, 'a'); x.setCell(1, 0, { input: '#VALUE!', rich: { vm: 1, input: '#VALUE!' } } as never); });
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy(true);
    // (as if they had been cut in the other workbook)
    priv.clip = { ...priv.clip, sheet: a, block: { ...priv.clip.block, from } };
    mode.view.selectCell(0, 3);
    await mode.paste(null);
    expect([s.cell(0, 3)?.input, s.cell(1, 3)?.input]).toEqual(['a', undefined]);
    expect([a.cell(0, 0)?.input, a.cell(1, 0)?.rich]).toEqual([undefined, { vm: 1, input: '#VALUE!' }]);
    expect(flashes.at(-1)).toContain('The picture placed in a cell stays there');
  });

  it('Paste SMILES keeps what was typed in the cell meanwhile', async () => {
    const answer: { give?: (x: unknown) => void } = {};
    const contents = { atoms: [{ id: 1, x: 0, y: 0, z: 8, label: null, charge: 0, isotope: 0, just: 'auto' }], bonds: [], captions: [], arrows: [], shapes: [] };
    const { mode, wb, flashes } = rig(['Sheet1'], { toStructure: () => new Promise((ok) => { answer.give = ok; }) } as never), s = wb.sheet;
    mode.view.selectCell(1, 1);
    const pasted = mode.structureFromText('O');
    wb.edit('Typing', () => s.setInput(1, 1, 'typed'));
    answer.give!({ contents, notes: [] });
    await pasted;
    expect([s.cell(1, 1)?.input, s.cell(1, 1)?.structure]).toEqual(['typed', undefined]);
    expect(flashes.at(-1)).toContain('B2 was changed meanwhile');
  });
});

describe('queries', () => {
  const load = (cols: string[], rows: (string | number)[][]) => ({ cols, types: cols.map((c) => (c === 'Compound' ? 'text' : 'number')), rows }) as unknown as QTable;

  it('formulas and notes of the Total Row follow their columns when a refresh changes the order', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    const first = load(['Compound', 'Crude', 'Pure'], [['water', 18, 10], ['ethanol', 46, 30]]);
    wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, q));
    q.loaded = first.cols;
    wb.edit('Totals', () => {
      s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 3, 2), totals: true })));
      fill(s, [['Total', '=SUM(B2:C3)', '=B2-C2']], 3);
      s.setNote(3, 0, { kind: 'note', author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Both columns' } as never);
    });
    expect([s.value(3, 1), s.value(3, 2)]).toEqual([104, 8]);
    const next = load(['Compound', 'Pure', 'Crude'], [['water', 10, 18], ['ethanol', 30, 46], ['methanol', 20, 32]]);
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, next, s.tables[0], q));
    // (Crude less Pure of the first record is 18 - 10 still, now in column B, under Pure)
    expect(s.shownText(4, 0)).toBe('Total');
    expect(s.value(4, 1)).toBe(8);
    // (18 + 46 + 32 + 10 + 30 + 20: both columns, now the other way round)
    expect([s.cell(4, 2)?.input, s.value(4, 2)]).toEqual(['=SUM(B2:C4)', 156]);
    expect(s.noteAt(4, 0)?.text).toBe('Both columns');
  });

  it('a column split at each delimiter gives every piece of the values it has now', () => {
    const t = { cols: ['A'], types: ['text'], rows: [['1-2-3']] } as unknown as QTable;
    const got = runSteps(t, [{ op: 'split', col: 'A', by: '-', mode: 'each', n: 2 } as never]);
    expect(got.table.rows[0]).toEqual([1, 2, 3]);
  });

  it('a JSON field with a point in its name keeps a column beside the nested field of that name', () => {
    const t = jsonTable('[{"assay.yield":1,"assay":{"yield":2}}]');
    expect(t.cols).toEqual(['assay.yield', 'assay.yield.2']);
    expect(t.rows).toEqual([[1, 2]]);
    // (in any order of the fields, each keeps its column)
    expect(jsonTable('[{"assay.yield":1,"assay":{"yield":2}},{"assay":{"yield":4},"assay.yield":3},{"assay":{"yield":6}}]').rows).toEqual([[1, 2], [3, 4], [null, 6]]);
  });
});

describe('very large blocks', () => {
  it('a formula over more cells than can be listed shows #NUM!, and a query says that there are too many', () => {
    // (100 whole columns, 105 million cells, of which three are filled in: every function says so, not only those that add up)
    const far = { '0,0': '1', '1,1': '2', '1048575,99': '3' };
    for (const f of ['SUM(Data!A1:CV1048576)', 'COUNT(Data!A:CV)', 'COUNTIF(Data!A:CV,1)', 'INDEX(Data!A:CV,2,2)', 'IFERROR(VLOOKUP(1,Data!A:CV,1,FALSE),"none")']) expect(codeOf(valueOf(`=${f}`, far)), f).toBe('#NUM!');
    // (30 columns, 31 million cells)
    const near = { '0,0': '1', '1,1': '2', '1048575,29': '3' };
    expect(['SUM(Data!A1:AD1048576)', 'COUNT(Data!A:AD)', 'INDEX(Data!A:AD,2,2)', 'VLOOKUP(1,Data!A:AD,1,FALSE)'].map((f) => valueOf(`=${f}`, near))).toEqual([6, 3, 2, 1]);
    const wb = new Workbook(['Data']), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(MAX_ROWS - 1, 29, '3'); });
    expect(() => bookTable(wb, 'sheet:Data')).toThrow(/too many to read/);
    expect(readSource(wb, { name: 'PivotTable1', source: '=Data!$A$1:$AD$1048576' } as PivotTable, s)).toMatch(/too many to read/);
  }, 60000);

  it('conditional formatting looks only at the cells that hold something', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, '5'); s.setInput(1, 1, '50'); s.setInput(799_999, 2, '70'); });
    const host = (s as unknown as { cfHost(): { value(r: number, c: number): unknown } }).cfHost();
    let asked = 0;
    const counting = { ...host, value: (r: number, c: number) => { asked++; return host.value(r, c); } };
    // 800,000 rows by 3 columns
    const rules = [newCondFormat([R(0, 0, 799_999, 2)], { kind: 'cells', op: 'gt', value: 10, look: { fill: '#ff0000' } })];
    const looks = workOutLooks(rules, counting as never, s.lastRow, s.lastCol);
    expect(looks.size).toBe(2);
    expect(asked).toBeLessThan(1000);
  }, 60000);

  it('a PivotTable of thousands of items by thousands says that it would be too large', () => {
    const pt = { id: 1, name: 'PivotTable1', source: '=Data!A1:C1', at: { row: 0, col: 6 }, rows: ['Run'], cols: ['Sample'], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true } as PivotTable;
    const rep = layoutPivot(pt, { fields: ['Run', 'Sample', 'Yield'], records: Array.from({ length: 2300 }, (_, i) => [i, i, 1]) } as never);
    expect(rep).toMatch(/^PivotTable1 would have 2,30\d rows by 2,30\d columns, too many/);
  }, 60000);

  it('LINEST with more than 1,000 columns of x values shows #NUM!', () => {
    const wb = new Workbook(['Sheet1', 'Data']), [s, d] = wb.sheets;
    wb.edit('t', () => {
      for (let c = 0; c < 1002; c++) for (let r = 0; r < 2; r++) d.setInput(r, c, String((r + 1) * (c + 1)));
      s.setInput(0, 0, '=INDEX(LINEST(Data!A1:A2,Data!B1:ALN2),1,1)');
    });
    expect(codeOf(s.value(0, 0))).toBe('#NUM!');
  }, 60000);
});

describe('selected blocks and hidden cells', () => {
  it('Replace All stays in the blocks selected with Ctrl+click', () => {
    const { mode, wb, priv } = rig(), s = wb.sheet;
    wb.edit('t', () => fill(s, [['THF', 'THF', 'THF'], ['THF', 'THF', 'THF']]));
    mode.view.select(R(0, 2, 1, 2), { r: 0, c: 2 }, { r: 0, c: 2 }, true, [R(0, 0)]);
    priv.data.lastFind = { text: 'THF', replace: 'DMF', lookIn: 'formulas', within: 'sheet' };
    priv.data.replaceAll(document.createElement('div'));
    expect([0, 1].map((r) => [0, 1, 2].map((c) => s.cell(r, c)?.input))).toEqual([['DMF', 'THF', 'DMF'], ['THF', 'THF', 'DMF']]);
  });

  it('compounds are not looked up for the cells of hidden columns', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['Aspirin', 'Caffeine', 'THF']]); s.setColHidden(1, true); });
    const view = { wb, sheet: s, sel: { active: { r: 0, c: 0 }, range: R(0, 0, 0, 2) } };
    const ui = new SheetCompounds({ view: view as never, flash: () => {}, edit: () => {}, editSheet: () => true } as never);
    expect((ui as unknown as { targets(only: boolean): { shown: string }[] }).targets(false).map((t) => t.shown)).toEqual(['Aspirin', 'THF']);
  });

  it('a hidden row leaves out its point where x and y are in different rows', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    // x in rows 1 to 4, y in rows 11 to 14 (y is 10 times x)
    wb.edit('t', () => { for (let i = 0; i < 4; i++) { s.setInput(i, 0, String(i + 1)); s.setInput(i + 10, 1, String((i + 1) * 10)); } s.setRowHidden(1, true); });
    const chart = { id: 1, kind: 'scatter', series: [{ x: '=A1:A4', y: '=B11:B14' }], x: {}, y: {}, legend: 'none', at: { row: 0, col: 3, dx: 0, dy: 0 }, w: 480, h: 290 } as Chart;
    const [d] = chartData(wb, s, chart);
    expect([d.xs, d.ys]).toEqual([[1, 3, 4], [10, 30, 40]]);
    // (one amount in a cell for every point's error bar stays, whichever row is hidden)
    wb.edit('t', () => { s.setInput(0, 4, '0.5'); s.setRowHidden(0, true); });
    const bars = (e: string) => chartData(wb, s, { ...chart, series: [{ ...chart.series[0], errors: { kind: 'cells', plus: e } }] } as Chart)[0];
    expect(bars('=E21').xs).toEqual([3, 4]);
  });
});

describe('a PivotTable whose values Excel shows as a running total', () => {
  it('is saved with it, and is not laid out as plain sums', async () => {
    const pics: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };
    const wb = new Workbook(['Data', 'Report']), [d, rep] = wb.sheets;
    wb.edit('t', () => fill(d, [['Run', 'Yield'], ['1', '50'], ['2', '60'], ['3', '70']]));
    wb.edit('p', () => writePivot(rep, { id: newPivotId(), name: 'PivotTable1', source: '=Data!$A$1:$B$4', at: { row: 2, col: 0 }, rows: ['Run'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true }));
    const parts = unzipSync(await writeXlsx(wb, pics)), at = 'xl/pivotTables/pivotTable1.xml';
    for (const k of Object.keys(parts)) if (/customXml|chemillustrator/i.test(k)) delete parts[k];
    const plain = strFromU8(parts[at]);
    // (a rank, as Excel 2010 and later write it: [MS-XLSX] 2.4.27, in the dataField's extension)
    const ranked = plain.replace(/<dataField ([^>]*)\/>/, '<dataField $1><extLst><ext uri="{E15A36E0-9728-4e99-A89B-3F7291B0FE68}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:dataField pivotShowAs="rankAscending"/></ext></extLst></dataField>');
    const rankBook = (await readXlsx(zipSync({ ...parts, [at]: strToU8(ranked) }))).book;
    expect(strFromU8(unzipSync(await writeXlsx(rankBook, pics))[at])).toContain('pivotShowAs="rankAscending"');
    parts[at] = strToU8(plain.replace('<dataField ', '<dataField showDataAs="runTotal" baseField="0" '));
    // (a base field twice is no XML)
    parts[at] = strToU8(strFromU8(parts[at]).replace(/(<dataField [^>]*?baseField="0"[^>]*?) baseField="0"/, '$1'));
    const { book } = await readXlsx(zipSync(parts));
    const got = strFromU8(unzipSync(await writeXlsx(book, pics))[at]);
    expect(got).toContain('showDataAs="runTotal"');
    expect(reportOf(book, book.sheets[1], book.sheets[1].pivots[0])).toMatch(/can't be refreshed here/);
  });
});

describe('functions of whole columns and dates', () => {
  it('ROW gives every row of a range of more than 100,000', () => {
    // 1 + 2 + … + 100,001
    expect(valueOf('=SUM(ROW(Data!A1:A100001))')).toBe(100_001 * 100_002 / 2);
  });

  it('MAP over a whole column asks each empty cell where it is', () => {
    expect(valueOf('=MAX(MAP(Data!A:A,LAMBDA(x,ROW(x))))', { '0,0': '1' })).toBe(MAX_ROWS);
    expect(valueOf('=LET(g,LAMBDA(c,ROW(c)),MAX(MAP(Data!A:A,LAMBDA(x,g(x)))))', { '0,0': '1' })).toBe(MAX_ROWS);
    // (only the cells with something in them are asked: two whole columns in a moment)
    expect(valueOf('=MAX(MAP(Data!A:B,LAMBDA(x,IF(x="",0,ROW(x)))))', { '0,0': '1', '4,1': '3' })).toBe(5);
    expect(valueOf('=SUM(MAP(Data!A:A,LAMBDA(x,x*2)))', { '0,0': '1', '4,0': '3' })).toBe(8);
  }, 60000);

  it('CONCAT and TEXTJOIN count the text past the cells in use', () => {
    expect(codeOf(valueOf('=LEN(CONCAT(Data!A:A&"x"))', { '0,0': 'a' }))).toBe('#VALUE!');
    expect(codeOf(valueOf('=LEN(TEXTJOIN("",TRUE,Data!A:A&"x"))', { '0,0': 'a' }))).toBe('#VALUE!');
    expect(valueOf('=CONCAT(Data!A:A)', { '0,0': 'a', '2,0': 'b' })).toBe('ab');
  });

  it('DAY of the last half second of a day is that day', () => {
    // 45657 is December 31, 2024 (the 1900 date system, ECMA-376 Part 1, 18.17.4.1)
    expect(['DAY', 'MONTH', 'YEAR'].map((f) => valueOf(`=${f}(45657.999998)`))).toEqual([31, 12, 2024]);
  });
});

describe('what the outside review of these changes found', () => {
  it('CONCAT and TEXTJOIN of whole columns by whole rows go through what has text only', () => {
    // (column A and row 2 together: 1,048,576 rows by 16,384 columns, with text in row 1 alone)
    expect(valueOf('=LEN(CONCAT(Data!A:A&Data!2:2))', { '0,0': 'x' })).toBe(MAX_COLS);
    expect(valueOf('=LEN(TEXTJOIN("",FALSE,Data!A:A&Data!2:2))', { '0,0': 'x' })).toBe(MAX_COLS);
    expect(codeOf(valueOf('=CONCAT(Data!A:A&"x")', { '0,0': '=1/0' }))).toBe('#DIV/0!');
  });

  it('LINEST and LOGEST refuse thousands of whole columns before they are read', () => {
    const t = performance.now();
    expect(codeOf(valueOf('=LINEST(ROW(Data!A:A),Data!A:ALM+0)'))).toBe('#NUM!');
    expect(codeOf(valueOf('=LOGEST(ROW(Data!A:A),Data!A:CV+0)'))).toBe('#NUM!');
    // budget: a second or two for the million y values; all the x values would take up all memory
    expect(performance.now() - t).toBeLessThan(30000);
  }, 60000);

  it('a column split into more pieces than a sheet has columns is refused', () => {
    const t: QTable = { cols: ['A'], types: ['text'], rows: [[Array(MAX_COLS + 2).fill('x').join(',')]] };
    expect(runSteps(t, [{ op: 'split', col: 'A', by: ',', mode: 'each', n: 2 } as never])).toMatchObject({ error: expect.stringMatching(/too many for a sheet/) });
  });

  it('a hidden column of error amounts or sizes leaves the points of a chart', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['1', '10', '0.1', '5'], ['2', '20', '0.2', '6'], ['3', '30', '0.3', '7']]); s.setColHidden(2, true); });
    const chart = { id: 1, kind: 'scatter', series: [{ x: '=A1:A3', y: '=B1:B3', errors: { kind: 'cells', plus: '=C1:C3' } }], x: {}, y: {}, legend: 'none', at: { row: 0, col: 5, dx: 0, dy: 0 }, w: 480, h: 290 } as Chart;
    expect(chartData(wb, s, chart)[0]).toMatchObject({ xs: [1, 2, 3], ys: [10, 20, 30], plus: [NaN, NaN, NaN] });
    // (one amount for all of them in E1 stays with a row hidden)
    wb.edit('t', () => { s.setInput(4, 4, '0.5'); s.setRowHidden(0, true); });
    expect(chartData(wb, s, { ...chart, series: [{ ...chart.series[0], errors: { kind: 'cells', plus: '=E5' } }] } as Chart)[0]).toMatchObject({ xs: [2, 3], plus: [0.5, NaN] });
  });

  it('a name for a range too large to read ends the formula, whatever is asked of it', () => {
    const wb = new Workbook(['Sheet1', 'Data']), [s, d] = wb.sheets;
    wb.edit('t', () => { d.setInput(MAX_ROWS - 1, 99, 'far'); wb.setNames([{ name: 'Big', formula: '=Data!$A$1:$CV$1048576' }] as never); s.setInput(0, 0, '=COUNT(Big)'); s.setInput(1, 0, '=IFERROR(SUM(Big),"none")'); });
    expect([codeOf(s.value(0, 0)), codeOf(s.value(1, 0))]).toEqual(['#NUM!', '#NUM!']);
  });

  it('MAP goes through every row only where the row of one past the cells in use is asked', () => {
    const one = { '0,0': '1', '4,0': '3' };
    expect(valueOf('=LET(k,Data!B9,SUM(MAP(Data!A:D,LAMBDA(x,x*0+ROW(k)))))', one)).toBe(9 * 4 * MAX_ROWS);
    expect(valueOf('=SUM(MAP(Data!A:D,LAMBDA(x,COLUMN(x))))', one)).toBe(10 * MAX_ROWS);
    expect(valueOf('=SUM(MAP(Data!A:D,LAMBDA(x,ROW(IF(x="",Data!C1,Data!C2)))))', one)).toBe(4 * MAX_ROWS + 2);
    // (INDEX, IF and OFFSET of the value still ask where it is)
    for (const f of ['INDEX(x,1)', 'IF(TRUE,x)', 'OFFSET(x,0,0)']) expect(valueOf(`=MAX(MAP(Data!A:A,LAMBDA(x,ROW(${f}))))`, one), f).toBe(MAX_ROWS);
  }, 60000);

  it('JSON fields whose names meet keep their columns whichever comes first', () => {
    const cols = (text: string) => { const t = jsonTable(text); return Object.fromEntries(t.cols.map((c, i) => [c, t.rows[0][i]])); };
    const a = '"assay.yield": 1', b = '"assay": {"yield": 2}';
    expect(cols(`[{${a}, ${b}}]`)).toEqual(cols(`[{${b}, ${a}}]`));
  });

  it('Find in thousands of blocks selected apart is quick', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet, n = 30_000;
    wb.build(() => { for (let i = 0; i < n; i++) s.setInput(i, 0, 'THF'); });
    const areas = Array.from({ length: n / 2 }, (_, i) => R(i * 2, 0)), t = performance.now();
    expect(findCells(s, { text: 'THF', lookIn: 'values' } as never, [...areas, R(0, 3, MAX_ROWS - 1, 3)])).toHaveLength(n / 2);
    // budget: a tenth of a second; each cell with each block took many seconds
    expect(performance.now() - t).toBeLessThan(3000);
  });

  it('DUPLICATE and conditional formatting past the cells in use find none', () => {
    expect(codeOf(valueOf('=DUPLICATE("C",Data!XFD1048576)'))).not.toBe('#NUM!');
    expect(looksUpEmpties([{ ...newCondFormat([R(500_000, 5000, MAX_ROWS - 1, MAX_COLS - 1)], { kind: 'formula', formula: '=TRUE' } as never) }], 1, 1)).toBe(false);
  });

  it('a Total Row range typed from its end keeps all the records of a shorter refresh', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    const load = (...yields: number[]) => ({ cols: ['Run', 'Yield'], types: ['number', 'number'], rows: yields.map((y, i) => [i + 1, y]) }) as unknown as QTable;
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, load(10, 20, 30, 40), null, q));
    q.loaded = ['Run', 'Yield'];
    wb.edit('Totals', () => { s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 5, 1), totals: true }))); fill(s, [['Total', '=SUM(B5:B2)']], 5); });
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, load(10, 20), s.tables[0], q));
    // (10 + 20)
    expect(s.value(3, 1)).toBe(30);
  });

  it('a picture placed in a cell, copied to another workbook, leaves what is there and says so', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb, flashes, priv } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const from = new Workbook(['Other']), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 3, 'kept'); s.setCell(0, 0, { input: '#VALUE!', rich: { vm: 1, input: '#VALUE!' } } as never); s.setInput(1, 0, 'b'); });
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy();
    priv.clip = { ...priv.clip, block: { ...priv.clip.block, from } };
    mode.view.selectCell(0, 3);
    await mode.paste(null);
    expect([s.cell(0, 3)?.input, s.cell(1, 3)?.input]).toEqual(['kept', 'b']);
    expect(flashes.at(-1)).toContain('were not pasted');
  });

  it('a PivotTable too large to work out here is kept as Excel saved it', () => {
    const wb = new Workbook(['Data', 'Report']), [d, rep] = wb.sheets;
    wb.edit('t', () => fill(d, [['Run', 'Yield'], ['1', '50']]));
    const pt = (last: ReturnType<typeof R>) => ({ id: 1, name: 'PivotTable1', source: '=Data!$A$1:$B$2', at: { row: 0, col: 0 }, rows: ['Run'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, last }) as unknown as PivotTable;
    expect([needsFile(wb, rep, pt(R(0, 0, 3, 1)), {} as never), needsFile(wb, rep, pt(R(0, 0, 2999, 2999)), {} as never)]).toEqual([false, true]);
  });

  it('the message about an Excel PivotTable laid out here names all it lost', () => {
    const note = excelFieldsNote({ name: 'PivotTable1', file: { made: ['Months'], shows: true } } as never);
    expect(note).toMatch(/grouped or calculated fields from Excel \(Months\), and shows plain values now/);
  });
});
