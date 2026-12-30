// @vitest-environment jsdom
// Spreadsheet: @ before a function that gives an array only for what it is given, saved in an Excel file and opened again (coordinators
// #2887), and TAKE of an array worked out for whole columns (#2883). Made-up numbers; the workbooks are made here.
import { describe, expect, it } from 'vitest';
import { FUNCTION_NAMES, takesOneValue } from '../src/sheet/evaluate';
import { needsDynamic } from '../src/sheet/array-formulas';
import { Workbook } from '../src/sheet/workbook';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';

const pictures: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };
/** What each formula gives, and gives after a save, each on a sheet of its own with 1, 2, 4 in A1:A3, in C5. */
async function savedAndNot(all: string[]): Promise<[string[], string[]]> {
  const wb = new Workbook(all.map((_, i) => `S${i}`));
  wb.sheets.forEach((s, i) => { [1, 2, 4].forEach((v, k) => s.typeInput(k, 0, String(v))); s.typeInput(4, 2, `=${all[i]}`); });
  const shown = (b: Workbook): string[] => { b.recalc(); return b.sheets.map((s, i) => `${all[i]}: ${[[4, 2], [5, 2], [4, 3]].map(([r, c]) => String(s.value(r, c) ?? '')).join('|')}`); };
  const was = shown(wb);
  return [was, shown((await readXlsx(await writeXlsx(wb, pictures))).book)];
}

describe('@ before a function, saved in an Excel file and opened again', () => {
  it('stays before one that gives an array for what it is given', async () => {
    // (one value each, as @ takes the first of an array)
    const all: [string, string][] = [['SUM(@TRANSPOSE({1,2;3,4}))', '1'], ['SUM(@TRANSPOSE(XLOOKUP(2,A1:A3,A1:B3)))', '2'], ['SUM(@ROW(INDEX(A1:A3,0)))', '1'], ['@TRANSPOSE(IF(TRUE,A1:A3))', '1'], ['@TRANSPOSE({1,2;3,4})', '1'],
      ['INDEX(A1:A5,@ROW(INDIRECT("2:4")))', '2'], ['@ROW(IF(TRUE,A1:A3))', '1'], ['@COLUMN(IF(TRUE,A1:B1))', '1'], ['SUM(@LARGE(A1:A3,{1,2}))', '4'], ['SUM(@SMALL(A1:A3,{1,2}))', '1'], ['SUM(@({5,6}*2))', '10'], ['SUM(@ROUND({1.26,2.26},1))', '1.3'], ['SUM(@LARGE(A1:A3,@{1,2}))', '4']];
    const [was, is] = await savedAndNot(all.map(([f]) => f));
    expect(was).toEqual(all.map(([f, v]) => `${f}: ${v}||`));
    expect(is).toEqual(was);
  });
  it('stays before a name that gives an array, and where the formula takes an array', async () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.setNames([['arr', '={5,6}'], ['ranks', '={1,2}'], ['twice', '=S!$A$1:$A$3*2'], ['seq', '=SEQUENCE(3)'], ['again', '=seq'], ['data', '=S!$A$1:$A$3'], ['one', '=S!$A$2']].map(([name, formula]) => ({ name, formula })));
    [1, 2, 4].forEach((v, i) => s.typeInput(i, 0, String(v)));
    const all: [string, string][] = [['SUM(@arr)', '5'], ['@arr', '5'], ['SUM(@ROUND(arr,0))', '5'], ['SUM(@LARGE(A1:A3,ranks))', '4'], ['SUM(@twice)', '2'], ['SUM(@TRANSPOSE(twice))', '2'], ['@again', '1'], ['SUM(@one*2)', '4'], ['SUMPRODUCT(@A1:A3*1)', '2'], ['SUMPRODUCT(@data*1)', '2'], ['LOOKUP(9,@A1:A3*1)', '2']];
    // (in row 2: @ on cells takes the 2 there)
    all.forEach(([f], i) => s.typeInput(1, 2 * i + 2, `=${f}`));
    const shown = (b: Workbook): string[] => { b.recalc(); return all.map(([f], i) => `${f}: ${String(b.sheets[0].value(1, 2 * i + 2))} ${String(b.sheets[0].value(2, 2 * i + 2) ?? '')}`); };
    expect(shown(wb)).toEqual(all.map(([f, v]) => `${f}: ${v} `));
    expect(shown((await readXlsx(await writeXlsx(wb, pictures))).book)).toEqual(shown(wb));
  });
  it('stays before what calls a name of a LAMBDA that gives an array (coordinators #2937)', async () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.setNames([['Twice', '=LAMBDA(x,x*2)'], ['Results', '=Twice(S!$A$1:$A$3)'], ['Again', '=IF(TRUE,Results)']].map(([name, formula]) => ({ name, formula })));
    [1, 2, 4].forEach((v, i) => s.typeInput(i, 0, String(v)));
    const all = ['SUM(@IFERROR(Results,0))', 'SUM(@Results)', 'SUM(@Again)', 'SUM(@Twice(A1:A3))'];
    all.forEach((f, i) => s.typeInput(4, 2 * i + 2, `=${f}`));
    const shown = (b: Workbook): unknown[] => { b.recalc(); return all.map((_, i) => b.sheets[0].value(4, 2 * i + 2)); };
    expect(shown(wb)).toEqual([2, 2, 2, 2]);
    expect(shown((await readXlsx(await writeXlsx(wb, pictures))).book)).toEqual([2, 2, 2, 2]);
  });
  it('is written only where an array can be: not before one that picks single cells', () => {
    expect(['=@ABS(IF(A1>1,A2,A3))', '=@IFERROR(A1,0)', '=@ROUND(A1,1)', '=@TRANSPOSE(Table1[Qty])'].map(needsDynamic)).toEqual([false, false, false, true]);
  });
  it('stays before any function given an array where it takes one value', async () => {
    const all = FUNCTION_NAMES.filter((n) => [0, 1, 2].some((k) => takesOneValue(n, k))).flatMap((n) => [`SUM(@${n}({1,2}))`, `SUM(@${n}(A1:A3,{1,2}))`, `SUM(@${n}({2,3},{1,2},1))`]);
    const [was, is] = await savedAndNot(all);
    expect(is).toEqual(was);
  }, 60_000);
});

it('TAKE of an answer for each whole row goes on past the cells in use', () => {
  const wb = new Workbook(['S']), s = wb.sheet;
  [1, 2].forEach((v, i) => s.typeInput(i, 0, String(v)));
  const at = (f: string) => wb.formulaAt(s, f, { row: 9, col: 9 }, 9, 9), rows = 'TAKE(BYROW(A:B,LAMBDA(x,SUM(x))),7)';
  // (1 + 2 and five rows of nothing: 3 over 7)
  expect([at(`=ROWS(${rows})`), at(`=AVERAGE(${rows})`)]).toEqual([7, 3 / 7]);
  s.typeInput(0, 4, `=${rows}`);
  wb.recalc();
  expect(Array.from({ length: 8 }, (_, i) => s.value(i, 4) ?? null)).toEqual([1, 2, 0, 0, 0, 0, 0, null]);
});
