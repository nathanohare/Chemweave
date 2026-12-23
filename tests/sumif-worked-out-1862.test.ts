// SUMIF and AVERAGEIF read as many cells of the sum range as the tested range has (ECMA-376 Part 1,
// 18.17.7.316: "sum-range ... the actual cells that are added are determined by using the top, left cell in
// sum-range as the beginning cell, and then including cells that correspond in size and shape to range").
// Here the tested range is itself worked out, so the cells added are nowhere in the formula's text.

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';

type Rows = (string | null)[][];
const book = (rows: Rows, names: { name: string; formula: string }[] = []) => {
  const wb = new Workbook();
  if (names.length) wb.edit('names', () => wb.setNames(names));
  type(wb, 0, 0, rows);
  return wb;
};
const type = (wb: Workbook, r0: number, c0: number, rows: Rows) => wb.edit('type', () => rows.forEach((row, r) => row.forEach((v, c) => { if (v !== null) wb.sheet.setInput(r0 + r, c0 + c, v); })));
/** 1, 1, 1 beside 10, 20, 40: the sum is 70 and the average 70 / 3. */
const DATA: Rows = [['1', '10'], ['1', '20'], ['1', '40']];
const E1 = [0, 4] as const, F1 = [0, 5] as const;
const at = (wb: Workbook, [r, c]: readonly [number, number]) => wb.sheet.value(r, c);

const WAYS: [string, string, { name: string; formula: string }[]?][] = [
  ['a whole column of INDEX', '=SUMIF(INDEX(A1:A3,0,1),1,B1)'],
  ['a choice', '=SUMIF(IF(TRUE,A1:A3),1,B1)'],
  ['a LAMBDA named by LET', '=LET(f,LAMBDA(x,SUMIF(A1:A3,1,x)),f(B1))'],
  ['a LAMBDA in the Name Manager', '=ADDUP(A1:A3,B1)', [{ name: 'ADDUP', formula: 'LAMBDA(r,s,SUMIF(r,1,s))' }]],
  ['a name that picks a column', '=SUMIF(PICKED,1,B1)', [{ name: 'PICKED', formula: 'INDEX(Sheet1!$A$1:$A$3,0,1)' }]],
  ['a name for the whole sum', '=TOTAL', [{ name: 'TOTAL', formula: 'SUMIF(INDEX(Sheet1!$A$1:$A$3,0,1),1,Sheet1!$B$1)' }]],
  ['a sum range from OFFSET', '=SUMIF(A1:A3,1,OFFSET(A1,0,1))'],
  ['a sum range from INDIRECT', '=SUMIF(A1:A3,1,INDIRECT("B1"))'],
  ['a sum range from INDEX', '=SUMIF(A1:A3,1,INDEX(A1:B2,1,2))'],
];

describe('SUMIF over a tested range that is worked out', () => {
  for (const [what, formula, names] of WAYS) {
    it(`${what}: the sum follows every cell it adds, and so do the formulas that read it`, () => {
      const wb = book(DATA, names);
      type(wb, 0, 4, [[formula, '=E1*2']]);
      expect(at(wb, E1)).toBe(70);
      type(wb, 2, 1, [['50']]);
      expect(at(wb, E1)).toBe(80);
      expect(at(wb, F1)).toBe(160);
      wb.undo();
      expect([at(wb, E1), at(wb, F1)]).toEqual([70, 140]);
    });
    it(`${what}: cells that are formulas themselves are worked out first`, () => {
      const wb = book([], names);
      type(wb, 0, 4, [[formula, '=E1*2']]);
      type(wb, 0, 0, [['1', '=H1+10'], ['1', '=H1*2+20'], ['1', '=H1*4+B2+20']]);
      type(wb, 0, 7, [['0']]);
      expect([at(wb, E1), at(wb, F1)]).toEqual([70, 140]);
      type(wb, 0, 7, [['1']]);
      // 11, 22 and 46
      expect([at(wb, E1), at(wb, F1)]).toEqual([79, 158]);
    });
  }
  it('an array the tested range spills into (D1#), and AVERAGEIF', () => {
    const wb = book([['1', '10', null, '={1;1;1}'], ['1', '20'], ['1', '40']]);
    type(wb, 0, 4, [['=SUMIF(D1#,1,B1)', '=AVERAGEIF(D1#,1,B1)']]);
    expect(at(wb, E1)).toBe(70);
    type(wb, 2, 1, [['60']]);
    expect([at(wb, E1), at(wb, F1)]).toEqual([90, 30]);
  });
  it('a range that grows after it was first read', () => {
    const wb = book([...DATA, [null, null, null, null], ['1']]);
    type(wb, 0, 4, [['=SUMIF(IF(A5=1,A1:A1,A1:A3),1,B1)']]);
    expect(at(wb, E1)).toBe(10);
    type(wb, 4, 0, [['2']]);
    expect(at(wb, E1)).toBe(70);
    type(wb, 2, 1, [['50']]);
    expect(at(wb, E1)).toBe(80);
  });
  it('a data table tries values in the cells it adds', () => {
    const wb = book(DATA);
    type(wb, 0, 4, [['=SUMIF(INDEX(A1:A3,0,1),1,B1)']]);
    type(wb, 5, 0, [[null, '=E1'], ['50'], ['60']]);
    wb.edit('table', () => wb.sheet.setDataTables([{ id: 1, ref: { r1: 6, c1: 1, r2: 7, c2: 1 }, colInput: 'B3' }]));
    expect([wb.sheet.value(6, 1), wb.sheet.value(7, 1)]).toEqual([80, 90]);
  });
  it('a sum that adds its own cell is a circular reference', () => {
    const wb = book([['1', '10'], ['1', '=SUMIF(INDEX(A1:A3,0,1),1,B1)+1'], ['1', '40']]);
    expect(String((wb.sheet.value(1, 1) as { code?: string }).code)).toBe('#CIRC!');
  });
  it('a cell given to a LAMBDA with a name is read as a cell, as it is by a LAMBDA called where it is written', () => {
    // (text is left out of a sum of cells, and counted by COUNTIF)
    const wb = book([["'5"]]);
    const calls = (body: string) => [`=LAMBDA(x,${body})(A1)`, `=LET(f,LAMBDA(x,${body}),f(A1))`];
    type(wb, 0, 4, [[...calls('SUM(x)'), ...calls('COUNTIF(x,5)')]]);
    expect([4, 5, 6, 7].map((c) => wb.sheet.value(0, c))).toEqual([0, 0, 1, 1]);
  });
  it('an ordinary SUMIF is not worked out again after every change', () => {
    const wb = book(DATA);
    type(wb, 0, 4, [['=SUMIF(A1:A3,1,B1)', '=SUMIF(A1:A3,1,B1:B3)']]);
    expect((wb as unknown as { graph: { volatile: number[] } }).graph.volatile).toEqual([]);
    type(wb, 2, 1, [['50']]);
    expect([at(wb, E1), at(wb, F1)]).toEqual([80, 80]);
  });
});
