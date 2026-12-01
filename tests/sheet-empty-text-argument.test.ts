// A written "" is text, not a left-out argument: XLOOKUP(…, "") and FILTER(…, "") give empty
// text where nothing is found, and REDUCE("", …) and SCAN("", …) start from empty text. An empty
// slot, as in XLOOKUP(x, A:A, B:B, , 1) or REDUCE(, …), still counts as left out. The expected
// answers follow Microsoft's Excel function reference for XLOOKUP (if_not_found), FILTER
// (if_empty), REDUCE and SCAN (initial_value), ROW (reference), OFFSET (height, width) and
// INDIRECT (a1: FALSE for R1C1 style; a value that is not TRUE or FALSE gives #VALUE!).

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { parseCellRef } from '../src/sheet/refs';
import { parseFormula } from '../src/sheet/formula';
import { CellError, Value } from '../src/sheet/values';

function check(cases: [string, Value | string][]): void {
  // D1 holds a "" worked out by a formula; E1 is blank
  const data: Record<string, string> = { A1: 'apple', A2: 'pear', A3: 'plum', B1: '1', B2: '2', B3: '3', D1: '=""' };
  const wb = new Workbook();
  const cells = { ...data, ...Object.fromEntries(cases.map(([f], i) => [`Z${i + 1}`, f])) };
  wb.edit('type', () => {
    for (const [k, v] of Object.entries(cells)) { const r = parseCellRef(k)!; wb.sheet.setInput(r.row, r.col, v); }
  });
  cases.forEach(([f, want], i) => {
    const r = parseCellRef(`Z${i + 1}`)!;
    const v = wb.sheet.value(r.row, r.col);
    expect(v instanceof CellError ? v.code : v, f).toEqual(want);
  });
}

describe('a written "" as an argument', () => {
  it('reads an empty slot apart from a written ""', () => {
    const f = parseFormula('=XLOOKUP(1,B1:B3,A1:A3,,"")');
    expect(f.t === 'fn' && f.args[3]).toMatchObject({ t: 'str', v: '', missing: true });
    expect(f.t === 'fn' && f.args[4]).toEqual({ t: 'str', v: '' });
  });

  it('is the answer of XLOOKUP when nothing is found', () => check([
    ['=XLOOKUP("fig",A1:A3,B1:B3,"")', ''],
    ['=XLOOKUP("fig",A1:A3,B1:B3,"none")', 'none'],
    ['=XLOOKUP("fig",A1:A3,B1:B3,)', '#N/A'],
    ['=XLOOKUP("fig",A1:A3,B1:B3)', '#N/A'],
    ['=XLOOKUP("pear",A1:A3,B1:B3,"")', 2],
  ]));

  it('is the answer of FILTER when nothing passes', () => check([
    ['=FILTER(A1:A3,B1:B3>10,"")', ''],
    ['=FILTER(A1:A3,B1:B3>10,)', '#CALC!'],
    ['=FILTER(A1:A3,B1:B3>10)', '#CALC!'],
  ]));

  it('is the start of REDUCE and SCAN', () => check([
    ['=REDUCE("",B1:B3,LAMBDA(t,v,t&v))', '123'],
    ['=INDEX(SCAN("",B1:B3,LAMBDA(t,v,t&v)),3)', '123'],
    ['=REDUCE(,B1:B3,LAMBDA(t,v,t+v))', 6],
    ['=REDUCE(,B1:B3,LAMBDA(t,v,t&v))', '0123'],
  ]));

  it('is not a reference for ROW and COLUMN', () => check([
    ['=ROW("")', '#VALUE!'],
    ['=COLUMN("")', '#VALUE!'],
    ['=ROW()', 3], // this formula is in Z3
    ['=ROW(B3)', 3],
  ]));

  it('leaves an empty slot as the default elsewhere', () => check([
    ['=ROUND(2.5,)', 3],
    ['=SUBSTITUTE("a-b-c","-","+",)', 'a+b+c'],
  ]));

  it('tells an empty slot from a written "" for each value of an array argument', () => check([
    ['=INDEX(LEFT({"abc";"def"},),2)', 'd'],
    // a "" is not a number of characters: #VALUE!, as Excel gives for text where a number is wanted
    ['=INDEX(LEFT({"abc";"def"},""),2)', '#VALUE!'],
    ['=INDEX(SUBSTITUTE({"a-b-c";"d-e-f"},"-","+",),2)', 'd+e+f'],
  ]));

  it('leaves the size of OFFSET as it is for an empty slot, not for a written ""', () => check([
    ['=SUM(OFFSET(B1,0,0,,))', 1],
    ['=SUM(OFFSET(B1,0,0,3,))', 6],
    ['=SUM(OFFSET(B1,,,3))', 6],
    // a "" is not left out, so the width is not kept; it is not a number either, so #VALUE! as in Excel
    ['=SUM(OFFSET(B1,0,0,3,""))', '#VALUE!'],
    ['=SUM(OFFSET(B1,0,0,3,D1))', '#VALUE!'],
  ]));

  it('reads INDIRECT\'s style as R1C1 for an empty slot or a blank cell, not for a written ""', () => check([
    ['=INDIRECT("R1C2",)', 1],
    ['=INDIRECT("R1C2",E1)', 1],
    ['=INDIRECT("R1C2",FALSE)', 1],
    ['=INDIRECT("R1C2","")', '#VALUE!'],
    ['=INDIRECT("R1C2",D1)', '#VALUE!'],
    ['=INDIRECT("B2")', 2],
  ]));

  it('uses a "" from a cell as text, not as left out', () => check([
    ['=XLOOKUP("fig",A1:A3,B1:B3,D1)', ''],
    ['=FILTER(A1:A3,B1:B3>10,D1)', ''],
    ['=REDUCE(D1,B1:B3,LAMBDA(t,v,t&v))', '123'],
  ]));

  // Microsoft's Excel function reference: VLOOKUP's range_lookup and TEXTJOIN's ignore_empty are
  // TRUE or FALSE, and text that is neither gives #VALUE!; an argument left empty is FALSE (as in
  // VLOOKUP(x,A:B,2,), the exact-match form the VLOOKUP page shows).
  it('is not TRUE or FALSE where one is wanted, though an empty slot or a blank cell is FALSE', () => check([
    ['=VLOOKUP("pear",A1:B3,2,"")', '#VALUE!'],
    ['=VLOOKUP("pear",A1:B3,2,D1)', '#VALUE!'],
    ['=VLOOKUP("pear",A1:B3,2,)', 2],
    ['=VLOOKUP("pea",A1:B3,2,E1)', '#N/A'],
    ['=TEXTJOIN(",","",A1:A3)', '#VALUE!'],
    ['=TEXTJOIN(",",,A1:A3)', 'apple,pear,plum'],
  ]));

  it('is FALSE in AND and OR as an empty slot, and not TRUE or FALSE as a written ""', () => check([
    ['=AND(TRUE,)', false],
    ['=OR(FALSE,)', false],
    ['=OR(TRUE,)', true],
    ['=AND(TRUE,"")', '#VALUE!'],
  ]));

  it('is not a left-out sum range in SUMIF, but read as the same "" from a cell is', () => check([
    ['=SUMIF(B1:B3,">1",)', 5],
    ['=SUMIF(B1:B3,">1",D1)', 0],
    // Excel does not take text as a sum range at all; here it is read as the "" in D1 is
    ['=SUMIF(B1:B3,">1","")', 0],
    // AVERAGEIF shares SUMIF's sum range: no number to average in a "", so #DIV/0!, as for D1
    ['=AVERAGEIF(B1:B3,">1",)', 2.5],
    ['=AVERAGEIF(B1:B3,">1",D1)', '#DIV/0!'],
    ['=AVERAGEIF(B1:B3,">1","")', '#DIV/0!'],
  ]));

  // Microsoft's Excel function reference: MATCH's match_type, XMATCH's match_mode and
  // search_mode, INDEX's column_num and TAKE's and DROP's rows and columns are numbers; text that
  // is not a number gives #VALUE!. An empty slot is the default (MATCH: 1, sorted ascending).
  it('is not a number where an optional number is wanted, so it is neither the default nor 0', () => check([
    ['=MATCH(1.5,B1:B3,"")', '#VALUE!'],
    ['=MATCH(1.5,B1:B3,D1)', '#VALUE!'],
    ['=MATCH(1.5,B1:B3,)', 1],
    ['=MATCH(1.5,B1:B3)', 1],
    ['=XMATCH(1.5,B1:B3,"")', '#VALUE!'],
    ['=INDEX(B1:B3,1,"")', '#VALUE!'],
    ['=INDEX(B1:B3,2,)', 2],
    ['=SUM(TAKE(B1:B3,""))', '#VALUE!'],
    ['=SUM(DROP(B1:B3,""))', '#VALUE!'],
    ['=SUM(TAKE(B1:B3,2))', 3],
    ['=SUM(OFFSET(B1:B3,"",0))', '#VALUE!'],
  ]));
});
