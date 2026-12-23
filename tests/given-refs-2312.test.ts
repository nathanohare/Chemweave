// Which cell an answer came from: in Excel, INDEX, IF, CHOOSE, XLOOKUP, OFFSET, LET and a defined name for any of them give
// back a reference, not only a value, so ROW, OFFSET, ROWS and SUMIFS can use its place (Microsoft's help for INDEX, "Reference
// form": "the result of the INDEX function is a reference and is interpreted as such by other formulas"). Made-up numbers only.
// The .xls files are built record by record as [MS-XLS] lays them out (NAME 2.4.150, EXTERNSHEET 2.4.106, FORMULA 2.4.127).

import { describe, expect, it, vi } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { isError } from '../src/sheet/values';
import { pasteSpecial } from '../src/sheet/data-tools';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';

vi.setConfig({ testTimeout: 60000 });

const shows = (s: Sheet, r: number, c: number) => { const v = s.value(r, c); return isError(v) ? v.code : v; };
/** 1 to 6 down A, 10 to 60 down B, an error in A8, text "5" in A9 and formulas down D: what each of them shows. */
function answers(formulas: string[], names: Record<string, string> = {}): unknown[] {
  const wb = new Workbook();
  wb.edit('t', () => {
    for (let r = 0; r < 6; r++) { wb.sheet.setInput(r, 0, String(r + 1)); wb.sheet.setInput(r, 1, String((r + 1) * 10)); }
    wb.sheet.setInput(7, 0, '=1/0');
    wb.sheet.setInput(8, 0, '="5"');
    wb.setNames(Object.entries(names).map(([name, formula]) => ({ name, formula })));
    formulas.forEach((f, i) => wb.sheet.setInput(i * 10, 3, f));
  });
  return formulas.map((_, i) => shows(wb.sheet, i * 10, 3));
}

describe('ROW, COLUMN and OFFSET', () => {
  it('take a LET name given its cells by a function', () => {
    expect(answers([
      '=LET(x,OFFSET(A1,4,0),ROW(x))', '=LET(x,INDEX(A1:B6,3,2),COLUMN(x))', '=LET(x,IF(TRUE,A4,A1),ROW(x))', '=LET(x,INDIRECT("B6"),ROW(x))',
      '=LET(x,INDEX(A1:B6,2,0),COLUMNS(x)*10+ROW(x))', '=LET(x,INDEX(A1:A6,2),y,x,OFFSET(y,1,1))', '=LET(x,XLOOKUP(30,B1:B6,A1:A6),ROW(x))', '=LET(x,CHOOSE(2,A1,A5),ROW(x))',
    ])).toEqual([5, 2, 4, 6, 22, 30, 3, 5]);
  });

  it('take those functions themselves, names for them, and a LAMBDA\'s argument', () => {
    expect(answers(['=ROW(INDEX(A1:A6,5))', '=OFFSET(INDEX(A1:A6,2),0,1)', '=ROW(Third)', '=ROW(IFERROR(A3,1))', '=LAMBDA(c,ROW(c))(INDEX(A1:A6,4))', '=ROW(XLOOKUP(99,A1:A6,B1:B6,A2))', '=ROW(@Col)'], { Third: '=INDEX(Sheet1!$A$1:$A$6,3)', Col: '=Sheet1!$A$1:$A$100' }))
      .toEqual([5, 20, 3, 3, 4, 2, 61]);
  });

  it('take each cell MAP, REDUCE and BYROW go over', () => {
    expect(answers(['=SUM(MAP(A5:A6,LAMBDA(c,ROW(c))))', '=REDUCE(0,A2:A3,LAMBDA(t,c,t+OFFSET(c,0,1)))', '=SUM(BYROW(A2:B3,LAMBDA(r,ROW(r)*COLUMNS(r))))', '=SUM(MAP(A1:A2,B3:B4,LAMBDA(a,b,ROW(a)*100+ROW(b))))'])).toEqual([11, 50, 10, 307]);
  });

  it('take a single cell those go over, and the total REDUCE starts from', () => {
    expect(answers(['=MAP(A5,LAMBDA(c,ROW(c)))', '=BYROW(A5,LAMBDA(r,ROW(r)))', '=REDUCE(0,A5,LAMBDA(t,c,t+ROW(c)))', '=MAP(A8,LAMBDA(c,ROWS(c)))', '=REDUCE(A8,1,LAMBDA(t,c,ROWS(t)))', '=REDUCE(A4:A6,1,LAMBDA(t,c,ROWS(t)*100+ROW(t)))', '=SUM(REDUCE(A1:A2,B1:B2,LAMBDA(a,v,OFFSET(a,1,0))))', '=ROWS(@A8:A8)']))
      .toEqual([5, 5, 5, 1, 1, 304, 7, 1]);
  });

  it('give no cell outside an array, or for several values looked up', () => {
    expect(answers(['=SUM(MAP(A1:A3,B1:B2,LAMBDA(a,b,IFERROR(ROW(b),0))))', '=ROW(XLOOKUP({2;3},A1:A6,B1:B6))'])).toEqual([3, '#VALUE!']);
  });

  it('SUM leaves out text in a cell they give, and reads it from IFERROR', () => {
    expect(answers(['=SUM(IF(TRUE,A9),1)', '=SUM(INDEX(A1:A9,9),1)', '=SUM(IFERROR(A9,0),1)', '=SUM(IFNA(A9,0),1)'])).toEqual([1, 1, 6, 6]);
  });

  it('refuse what is only a value', () => {
    expect(answers(['=LET(x,A1+0,ROW(x))', '=LET(x,A5,ROW(x+0))', '=ROW(IF({1,0},A1,A2))', '=MAP({1,2},LAMBDA(c,ROW(c)))', '=ROW(IF(A1,5))'])).toEqual(['#VALUE!', '#VALUE!', '#VALUE!', '#VALUE!', '#VALUE!']);
  });

  it('SUBTOTAL in BYROW leaves out the hidden rows', () => {
    const wb = new Workbook();
    wb.edit('t', () => { for (let r = 0; r < 4; r++) wb.sheet.setInput(r, 0, '1'); wb.sheet.setInput(0, 3, '=SUM(BYROW(A1:A4,LAMBDA(r,SUBTOTAL(103,r))))'); wb.sheet.setInput(0, 4, '=MAP(A2,LAMBDA(r,SUBTOTAL(103,r)))'); wb.sheet.setRowHidden(1, true); wb.sheet.setRowHidden(2, true); });
    expect([shows(wb.sheet, 0, 3), shows(wb.sheet, 0, 4)]).toEqual([2, 0]);
  });
});

describe('Errors in place of cells', () => {
  it('one cell that holds an error is one row, however the formula comes to it', () => {
    expect(answers(['=ROWS(Off)', '=COLUMNS(LET(x,A8,x))', '=ROWS(IFERROR(A1,A8))', '=ROWS(LAMBDA(x,x)(A8))'], { Off: '=OFFSET(Sheet1!$A$8,0,0)' })).toEqual([1, 1, 1, 1]);
  });

  it('an error of the formula itself is no cell', () => {
    expect(answers(['=ROWS(LET(y,SQRT(-1),y))', '=ROWS(IFNA(1/0,2))', '=ROWS(Bad)', '=ROWS(LET(y,INDIRECT("Gone!A1"),y))', '=COUNTBLANK(IF(TRUE,Gone!A1))'], { Bad: '=1/0' }))
      .toEqual(['#NUM!', '#DIV/0!', '#DIV/0!', '#REF!', '#REF!']);
  });

  it('COUNTIFS and SUMIFS give the error of a range that is not there', () => {
    expect(answers(['=COUNTIFS(INDIRECT("B3#"),10)', '=SUMIFS(IF(TRUE,B3#),A1,1)', '=COUNTIFS(IF(TRUE,Gone!A1),1)', '=SUMIFS(B1,IF(TRUE,B3#),1)'])).toEqual(['#REF!', '#REF!', '#REF!', '#REF!']);
  });

  it('an error a cell holds is still only a value in it for COUNTIFS and SUMIFS', () => {
    expect(answers(['=COUNTIFS(INDIRECT("A8"),1)', '=SUMIFS(INDEX(B1:B6,2),IF(TRUE,A2),2)', '=COUNTIFS(IF(TRUE,A8),"#DIV/0!")'])).toEqual([0, 20, 1]);
  });
});

describe('The # range of an array of one value', () => {
  it('is the formula\'s own cell, until its formula gives no array', () => {
    const wb = new Workbook();
    const put = (r: number, c: number, t: string) => wb.edit('t', () => wb.sheet.setInput(r, c, t));
    put(0, 0, '=SEQUENCE(1)'); put(0, 2, '=SUM(A1#)+ROWS(A1#)'); put(1, 2, '=COUNTIF(A1#,1)'); put(2, 2, '=A1#');
    const now = () => [0, 1, 2].map((r) => shows(wb.sheet, r, 2));
    expect(now()).toEqual([2, 1, 1]);
    put(0, 0, '=SEQUENCE(3)');
    expect(shows(wb.sheet, 0, 2)).toBe(9);
    // (the same value, but no array)
    put(0, 0, '=SEQUENCE(1)');
    put(0, 0, '=1');
    expect(now()).toEqual(['#REF!', '#REF!', '#REF!']);
    wb.undo();
    expect(now()).toEqual([2, 1, 1]);
    // (one value worked out from such an array is an array of one too; a sum of it is not)
    put(5, 0, '7');
    for (const f of ['=IFERROR(FILTER(A6:A8,A6:A8=7),"")', '=FILTER(A6:A8,A6:A8=7)*1', '=-(-SEQUENCE(1)*7)', '=ROUND(SEQUENCE(1)*7,0)', '=LET(x,SEQUENCE(1)+6,x)', '=XLOOKUP({7},A6:A8,A6:A8)']) { put(0, 0, f); expect(shows(wb.sheet, 2, 2), f).toBe(7); }
    for (const f of ['=SUM(SEQUENCE(1))', '=A6*1', '=IFERROR(A6,1)']) { put(0, 0, f); expect(shows(wb.sheet, 2, 2), f).toBe('#REF!'); }
  });
});

describe('Text pasted from another program', () => {
  const pasted = (rows: number, numFmt: string, special: boolean) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => s.patchStyle({ r1: 0, c1: 0, r2: rows - 1, c2: 0 }, { numFmt }));
    const block = { rows: 4, cols: 1, cells: [[{ input: '12.5%' }], [{ input: '12/22/2026' }], [{ input: '00123' }], [undefined]], origin: null, foreign: true };
    wb.edit('p', () => { if (special) pasteSpecial(s, { row: 0, col: 0 }, block, { what: 'all' } as Parameters<typeof pasteSpecial>[3]); else s.paste({ row: 0, col: 0 }, block); });
    return [0, 1, 2, 3].map((r) => [s.cell(r, 0)?.input, s.styleAt(r, 0)?.numFmt]);
  };
  it('stays text in a large block formatted as Text, as in a small one, and keeps a number format', () => {
    for (const rows of [10, 100_000]) for (const special of [false, true]) {
      expect(pasted(rows, '@', special), `${rows} ${special}`).toEqual([["'12.5%", '@'], ["'12/22/2026", '@'], ["'00123", '@'], [undefined, '@']]);
      expect(pasted(rows, '0.000', special).map((x) => x[1]), `${rows} ${special}`).toEqual(['0.000', '0.000', '0.000', '0.000']);
    }
  });
});

describe('Defined names left out of an .xls file', () => {
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], zeros = (n: number) => new Array<number>(n).fill(0);
  const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...zeros(12)]);
  const FORMULA = (r: number, c: number, cached: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...f64(cached), ...zeros(6), ...u16(rgce.length), ...rgce]);
  const NAME = (name: string, rgce: number[]) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...zeros(9), ...latin(name), ...rgce]);
  /** PtgName, PtgRef3d and PtgInt. */
  const name = (n: number) => [0x43, ...u16(n), 0, 0], ref = (ixti: number, r: number, c: number) => [0x3a, ...u16(ixti), ...u16(r), ...u16(c)], int = (n: number) => [0x1e, ...u16(n)];

  it('leave the formulas using them their last values, also through another name', () => {
    const globals = (at: number) => [
      ...BOF(5), ...rec(0x0085, [...u16(at), 0, 0, 0, 0, 4, 0, ...latin('Data')]),
      ...rec(0x01ae, [...u16(1), ...u16(0x0401)]), ...rec(0x01ae, [...u16(1), ...u16(5), 0, ...latin('o.xls'), ...u16(4), 0, ...latin('Data')]),
      ...rec(0x0017, [...u16(2), ...u16(0), ...u16(0), ...u16(0), ...u16(1), ...u16(0), ...u16(0)]),
      // Rate is in another workbook, Double twice it, Here in this one
      ...NAME('Rate', ref(1, 0, 0)), ...NAME('Double', [...name(1), ...int(2), 0x05]), ...NAME('Here', ref(0, 0, 0)), ...rec(0x000a, []),
    ];
    const sheet = [...BOF(0x10), ...rec(0x0203, [...u16(0), ...u16(0), ...u16(0), ...f64(7)]), ...FORMULA(1, 0, 0.25, name(1)), ...FORMULA(2, 0, 0.5, name(2)), ...FORMULA(3, 0, 7, name(3)), ...rec(0x000a, [])];
    const { book, warnings } = readXls(writeCfb([['Workbook', new Uint8Array([...globals(globals(0).length), ...sheet])]]));
    expect([1, 2, 3].map((r) => book.sheets[0].cell(r, 0)?.input)).toEqual(['0.25', '0.5', '=Here']);
    expect(book.names.map((n) => n.name)).toEqual(['Here']);
    expect(shows(book.sheets[0], 3, 0)).toBe(7);
    expect(warnings.join(' ')).toContain('2 formulas could not be read');
  });
});

it('SUMIF takes the range to add up from the cell an @ picks', () => {
  // (row 1 picks B1; B1:B3 holds 10, 20 and 30)
  expect(answers(['=SUMIF(A1:A3,">0",@B1:B1)'])).toEqual([60]);
  expect(answers(['=SUMIF(A1:A3,">0",@B1:B3)'])).toEqual([60]);
  expect(answers(['=AVERAGEIF(A1:A3,">1",@B1:B1)'])).toEqual([25]);
});

it('a part with a wrong number of arguments gives its error through LET', () => {
  expect(answers(['=ROWS(LET(x,INDEX(B1,1,1,2),x))', '=COUNTBLANK(LET(x,INDEX(B1,1,1,2),x))', '=COLUMNS(LET(x,INDEX(B1,1,1,2),x))'])).toEqual(['#VALUE!', '#VALUE!', '#VALUE!']);
});
