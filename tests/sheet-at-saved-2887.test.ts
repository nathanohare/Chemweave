// @vitest-environment jsdom
// Spreadsheet: @ before a function that gives an array only for what it is given, saved in an Excel file and opened again (coordinators
// #2887), and TAKE of an array worked out for whole columns (#2883). Made-up numbers; the workbooks are made here.
import { describe, expect, it } from 'vitest';
import { FUNCTION_NAMES, takesOneValue } from '../src/sheet/evaluate';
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
