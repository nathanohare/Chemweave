// Low-severity bugs of the Spreadsheet (batch 1855): merges, fills, tables, rules, printing and what its messages say.
// The numbers are made up to test the arithmetic, not data of any compound.

import { describe, expect, it, vi } from 'vitest';
import { makeStructure, Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, type Range } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { RowMoves } from '../src/sheet/row-moves';
import { describeRule, newCondFormat, type CfRule } from '../src/sheet/conditional';
import { criterionTest } from '../src/sheet/data-tools';
import { readDate } from '../src/sheet/validation';
import { paginate } from '../src/sheet/page-setup';
import { resolveSource } from '../src/sheet/dashboard';
import { describeFormat } from '../src/sheet/numfmt';
import { sizeProblem } from '../src/sheet/query-sheet';
import { flashFill } from '../src/sheet/flash-fill';
import { tTest } from '../src/sheet/analysis-tools';
import { functionHelp } from '../src/sheet/fn-help';
import { TEMPLATE_CALLOUTS } from '../src/sheet/template-samples';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });

/** A workbook of one sheet with these cells typed. */
function sheetOf(cells: string[][]) {
  const wb = new Workbook(['Sheet1']);
  const s = wb.sheet;
  wb.edit('Fill', () => cells.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })));
  return { wb, s };
}
/** The error a formula gives beside these cells, or its value. */
function worked(formula: string, cells: string[][] = []) {
  const { wb, s } = sheetOf(cells);
  wb.edit('Formula', () => s.setInput(0, 25, formula));
  const v = s.value(0, 25);
  return isError(v) ? { code: v.code, detail: v.detail } : v;
}

describe('Spreadsheet formulas', () => {
  it('ROW and COLUMN of a sheet that is not there are #REF!', () => {
    for (const f of ['=ROW(Gone!B3)', '=COLUMN(Gone!B3)', '=ROW(Gone!B3:B5)']) expect(worked(f), f).toMatchObject({ code: '#REF!' });
    for (const f of ['=ROWS(Gone!B3:B5)', '=COLUMNS(Gone!B3:C5)', '=COUNTBLANK(Gone!B3)']) expect(worked(f), f).toMatchObject({ code: '#REF!' });
    // (a cell that holds an error is a cell all the same)
    expect(worked('=ROWS(A1)', [['=1/0']])).toBe(1);
    expect(worked('=ROW(Sheet1!B3)')).toBe(3);
    expect(worked('=COLUMN(B3)')).toBe(2);
  });
  it('VLOOKUP past a table of one column says "1 column"', () => {
    expect(worked('=VLOOKUP(1,A1:A2,2,FALSE)', [['1'], ['2']])).toMatchObject({ detail: 'The table has only 1 column' });
    expect(worked('=HLOOKUP(1,A1:B1,2,FALSE)', [['1', '2']])).toMatchObject({ detail: 'The table has only 1 row' });
    expect(worked('=VLOOKUP(1,A1:B2,3,FALSE)', [['1'], ['2']])).toMatchObject({ detail: 'The table has only 2 columns' });
  });
});

describe('Spreadsheet merges, fills and tables', () => {
  it('Merge keeps the look of a formatted column in an empty corner cell when a date moves there', () => {
    const { wb, s } = sheetOf([['', '1']]);
    wb.edit('Look', () => { s.patchStyle(R(0, 0, MAX_ROWS - 1, 0), { bold: true }); s.patchStyle(R(0, 1), { numFmt: 'yyyy-mm-dd' }); });
    wb.edit('Merge', () => s.merge(R(0, 0, 0, 1)));
    expect(s.styleAt(0, 0)).toMatchObject({ bold: true, numFmt: 'yyyy-mm-dd' });
  });
  it('Merge leaves no link or picture under the merged block', () => {
    const { wb, s } = sheetOf([['1']]);
    wb.edit('Link', () => { s.setCell(0, 1, { link: 'https://example.org' }); s.setCell(1, 1, { rich: { vm: 1 } }); });
    wb.edit('Merge', () => s.merge(R(0, 0, 1, 1)));
    expect(s.cell(0, 1)?.link).toBeUndefined();
    expect(s.cell(1, 1)?.rich).toBeUndefined();
    // (the only thing in the block goes to its corner, as a value does)
    const b = sheetOf([]);
    b.wb.edit('Link', () => b.s.setCell(1, 1, { link: 'https://example.org' }));
    b.wb.edit('Merge', () => b.s.merge(R(0, 0, 1, 1)));
    expect(b.s.cell(0, 0)?.link).toBe('https://example.org');
  });
  it('Merge keeps a value beside a cell that has only a link', () => {
    // (the link in the corner itself stays with the value)
    const a = sheetOf([['', '5']]);
    a.wb.edit('Link', () => a.s.setCell(0, 0, { link: 'https://example.org' }));
    a.wb.edit('Merge', () => a.s.merge(R(0, 0, 0, 1)));
    expect(a.s.value(0, 0)).toBe(5);
    expect(a.s.cell(0, 0)?.link).toBe('https://example.org');
    const b = sheetOf([['', '', '5']]);
    b.wb.edit('Link', () => b.s.setCell(0, 1, { link: 'https://example.org' }));
    b.wb.edit('Merge', () => b.s.merge(R(0, 0, 0, 2)));
    expect(b.s.value(0, 0)).toBe(5);
    expect(b.s.cell(0, 1)?.link).toBeUndefined();
    b.wb.undo();
    expect(b.s.value(0, 2)).toBe(5);
  });
  it('Fill gives the column its formula back above a cell typed further down', () => {
    const { wb, s } = sheetOf([['1'], ['2']]);
    wb.edit('Column', () => s.setColDef(1, { formula: '=A1*2', firstRow: 0 } as never));
    wb.edit('Typed', () => { s.setInput(2, 1, '99'); s.setInput(5, 1, '7'); });
    wb.edit('Fill', () => s.fill(R(1, 1), R(1, 1, 3, 1)));
    expect(s.cell(2, 1)?.input).toBeUndefined();
    expect(s.value(5, 1)).toBe(7);
  });
  it("Fill over a cell typed over in a property column takes the column's formula again", () => {
    const { wb, s } = sheetOf([['1'], ['2'], ['3'], ['4']]);
    wb.edit('Column', () => s.setColDef(1, { formula: '=A1*2', firstRow: 0 } as never));
    wb.edit('Typed', () => { s.setInput(2, 1, '99'); s.setInput(5, 1, '7'); });
    wb.edit('Fill', () => s.fill(R(1, 1), R(1, 1, 5, 1)));
    expect(s.cell(2, 1)?.input).toBeUndefined();
    expect(s.value(2, 1)).toBe(6);
    // (row 6 holds nothing else: the column doesn't reach there without a formula of its own)
    expect(s.value(5, 1)).toBe(0);
    wb.edit('Formula', () => s.setColDef(1, { formula: '=A1*3', firstRow: 0 } as never));
    expect(s.value(2, 1)).toBe(9);
  });
  it('taking out the rows of a table with its Totals Row leaves it without one', () => {
    const { wb, s } = sheetOf([['Name', 'n'], ['a', '1'], ['b', '2'], ['Total', '3']]);
    wb.edit('Table', () => s.setTables([{ id: 1, name: 'T', range: R(0, 0, 3, 1), header: true, totals: true } as never]));
    wb.edit('Rows', () => s.moveRows(RowMoves.remove([3])));
    expect(s.tables[0]).toMatchObject({ range: R(0, 0, 2, 1), totals: false });
    wb.undo();
    expect(s.tables[0].totals).toBe(true);
    wb.edit('Rows', () => s.moveRows(RowMoves.remove([1])));
    expect(s.tables[0].totals).toBe(true);
  });
  const dataTable = () => {
    // (B1 is the input; B3 the formula; A4:A6 the values tried)
    const { wb, s } = sheetOf([['', '1'], [], ['', '=B1*10'], ['1'], ['2'], ['3']]);
    wb.edit('Data Table', () => s.setDataTables([{ id: 1, ref: R(3, 1, 5, 1), colInput: '=$B$1' }]));
    return { wb, s };
  };
  it('a change of look alone does not try the data tables again', () => {
    const { wb, s } = dataTable();
    expect(s.value(5, 1)).toBe(30);
    const tried = vi.spyOn(wb as unknown as { whatIf(): unknown }, 'whatIf');
    wb.edit('Bold', () => s.patchStyle(R(0, 1), { bold: true }));
    expect(tried).not.toHaveBeenCalled();
    wb.edit('Typed', () => s.setInput(5, 0, '4'));
    expect(tried).toHaveBeenCalled();
    expect(s.value(5, 1)).toBe(40);
  });
  it('a data table leaves the value of a drawn structure in it alone', () => {
    const { wb, s } = dataTable();
    wb.edit('Draw', () => s.setCell(4, 1, { structure: makeStructure({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [] }) }));
    expect(s.value(4, 1)).not.toBe(20);
    expect(s.value(5, 1)).toBe(30);
  });
});

describe('Spreadsheet rules and printing', () => {
  it('Advanced Filter text that ends in ~ finds what begins with it', () => {
    const test = criterionTest('a~');
    expect(['a~', 'a~b', 'a*', 'ab'].filter((t) => test(t, t))).toEqual(['a~', 'a~b']);
    expect(['a~', 'a~b', 'ab'].filter((t) => criterionTest('a~~')(t, t))).toEqual(['a~', 'a~b']);
    expect(['abc', 'b'].filter((t) => criterionTest('a')(t, t))).toEqual(['abc']);
  });
  it('a data bar never runs past the edge of its cell', () => {
    const { wb, s } = sheetOf([['-10'], ['-1'], ['0'], ['5'], ['10']]);
    const bar = (rule: Partial<CfRule>) => { wb.edit('Bar', () => s.setCondFormats([newCondFormat([R(0, 0, 4, 0)], { kind: 'bar', color: '#638ec6', ...rule } as CfRule)])); return [0, 1, 2, 3, 4].map((r) => s.condLook(r, 0)!.bar!); };
    for (const b of [...bar({}), ...bar({ max: { type: 'num', value: 0 } } as never)]) {
      expect(b.from).toBeGreaterThanOrEqual(0);
      expect(b.to).toBeLessThanOrEqual(1);
      expect(b.to - b.from).toBeGreaterThan(0.0199);
    }
  });
  it('a small negative data bar is on the negative side of the axis', () => {
    const { wb, s } = sheetOf([['-0.01'], ['99.5'], ['-0.5'], ['0']]);
    wb.edit('Bar', () => s.setCondFormats([newCondFormat([R(0, 0, 3, 0)], { kind: 'bar', color: '#638ec6' } as CfRule)]));
    const small = s.condLook(0, 0)!.bar!;
    expect(small.from).toBe(0);
    expect(small.to).toBeCloseTo(0.02, 10);
  });
  it('Duplicate Values takes numbers the same to 15 digits as the same, as = does', () => {
    const { wb, s } = sheetOf([['=0.1+0.2'], ['0.3'], ['0.4']]);
    wb.edit('Rule', () => s.setCondFormats([newCondFormat([R(0, 0, 2, 0)], { kind: 'duplicates', look: { fill: '#ffc7ce' } })]));
    expect([0, 1, 2].map((r) => !!s.condLook(r, 0)?.fill)).toEqual([true, true, false]);
  });
  it('a date limit the month does not have is not a date, with the month in letters too', () => {
    for (const t of ['Feb 31, 2026', '31 Feb 2026', 'February 29, 2025', '2/31/2026', 'Feb 31 2026 3:00', 'Feb 31 2026 mar', 'Dec 31, 2026 may']) expect(readDate(t), t).toBeNull();
    // (day 46081 is February 28, 2026: 46023 is January 1)
    expect(readDate('Feb 28')).toBe(readDate(`2/28/${new Date().getFullYear()}`));
    expect(readDate('Feb 2026')).toBe(46054);
    for (const t of ['Sat 2/28/2026', 'Feb 28, 2026', '28 Feb 2026', 'February 28, 2026', '2/28/2026']) expect(readDate(t), t).toBe(46081);
  });
  it('page 1 has the room of the title rows when they print there as rows of their own', () => {
    const sizes = { colW: () => 64, rowH: () => 20 }, used = R(0, 0, 199, 2);
    const plain = paginate({}, sizes, used).pages, titled = paginate({ titleRows: [0, 4] }, sizes, used).pages;
    const n = plain[0].rows[1] + 1;
    expect(titled[0].rows).toEqual([0, n - 1]);
    expect(titled[1].rows).toEqual([n, 2 * n - 1 - 5]);
    // (and across: the title columns)
    const wide = R(0, 0, 2, 60), w = paginate({}, sizes, wide).pages[0].cols[1] + 1, t = paginate({ titleCols: [0, 1] }, sizes, wide).pages;
    expect(t[0].cols).toEqual([0, w - 1]);
    expect(t[1].cols).toEqual([w, 2 * w - 1 - 2]);
  });
  it("a dashboard's second Yield never takes the name of a column that is there", () => {
    const { wb } = sheetOf([['Yield', 'Yield', 'Yield2', 'yield', 'Other'], ['1', '2', '3', '4', '5']]);
    const names = resolveSource(wb, { range: '=Sheet1!A1:E2' })!.names;
    expect(names).toEqual(['Yield', 'Yield3', 'Yield2', 'yield4', 'Other']);
  });
});

describe('Spreadsheet messages and help', () => {
  it('say what they mean', () => {
    expect(describeFormat('0" mol %"')).toBe('Catalyst loading (mol%), 0 decimal places');
    expect(describeRule({ kind: 'icons', set: 'lights' })).toBe('Icons: 3 traffic lights');
    const at = (n: number) => sizeProblem({ r1: MAX_ROWS - 1, c1: 0, r2: MAX_ROWS - 1 + n, c2: 0 });
    expect(at(1)).toBe('The results (1 row) go past the last row of the sheet from here.');
    expect(at(1200)).toBe('The results (1,200 rows) go past the last row of the sheet from here.');
    expect(sizeProblem({ r1: 0, c1: 0, r2: 1, c2: MAX_COLS })).toContain('more columns');
    expect(tTest('paired', { label: 'A', values: [1, 2] }, { label: 'B', values: [1] }, 0, 0.05)).toBe('Paired data needs the two ranges to be the same size.');
    // (moles in mmol over mol/L is mL, and the column is in µL)
    expect(TEMPLATE_CALLOUTS['reagent-sheet'].notes.at(-1)!.text).toBe('= mass ÷ density, or 1000 × mmol ÷ conc.');
    const help = (fn: string) => functionHelp().get(fn)!.args.map((a) => a.help).join(' ');
    expect(help('SUBTOTAL')).toContain('they also leave out rows hidden by hand');
    expect(help('VLOOKUP')).toContain('largest value at or below it');
    for (const fn of ['XLOOKUP', 'XMATCH']) expect(help(fn)).toContain('2 binary search in data sorted ascending, −2 in data sorted descending');
  });
  it('Flash Fill counts its pieces 21st, 22nd and 23rd, and 11th to 13th', () => {
    // (rows of different lengths, so that no piece is counted from the end)
    const words = (n: number, tag: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + ((i * tag) % 26), 97 + ((i * i + tag) % 26), 97 + ((i * 11 + tag) % 26))).join(' ');
    const told = (n: number) => flashFill([words(30, 3), words(27, 17)].map((t) => ({ row: [t], out: t.split(' ')[n - 1] })), [])!.describe;
    expect(told(21)).toContain('21st');
    expect(told(22)).toContain('22nd');
    expect(told(23)).toContain('23rd');
    expect(told(12)).toContain('12th');
  });
});
