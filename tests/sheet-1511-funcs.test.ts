// @vitest-environment jsdom
//
// Formulas, names, criteria, Fill Series, Find and Replace and number formats in Spreadsheet.
// Expected values follow Excel's documented behavior (the page is named where it matters) or
// arithmetic shown beside them.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Workbook, type Cell } from '../src/sheet/workbook';
import { CellError, type Value } from '../src/sheet/values';
import { keyOf, parseCellRef, parseRange, rangeName, type Range } from '../src/sheet/refs';
import { advancedRows, fillSeries, findCells, goToSpecial, replaceCell, type FindOptions } from '../src/sheet/data-tools';
import { legacyFormula, needsDynamic } from '../src/sheet/array-formulas';
import { nameFromLabel, nameProblem, nameTarget } from '../src/sheet/names';
import { flashFill } from '../src/sheet/flash-fill';
import { changeDecimals, formatValue } from '../src/sheet/numfmt';
import { newValidation, listItems } from '../src/sheet/validation';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { numOrText } from '../src/ui/sheet-format-ui';

const R = (t: string): Range => parseRange(t)!;
function type(wb: Workbook, cells: Record<string, string | number>, s = wb.sheet): void {
  wb.edit('Typing', () => { for (const [a, v] of Object.entries(cells)) { const c = parseCellRef(a)!; s.setInput(c.row, c.col, String(v)); } });
}
function book(cells: Record<string, string | number> = {}, sheets?: string[]): Workbook {
  const wb = sheets ? new Workbook(sheets) : new Workbook();
  type(wb, cells);
  return wb;
}
const plain = (v: Value | undefined): unknown => (v instanceof CellError ? v.code : v ?? null);
const val = (wb: Workbook, a: string, s = wb.sheet): unknown => { const c = parseCellRef(a)!; return plain(s.value(c.row, c.col)); };
/** What a formula gives in a cell away from the data. */
const calc = (wb: Workbook, f: string): unknown => { type(wb, { Z50: '' }); type(wb, { Z50: f }); return val(wb, 'Z50'); };
/** The values of a block, row by row. */
const block = (wb: Workbook, range: string): unknown[][] => {
  const r = R(range);
  return Array.from({ length: r.r2 - r.r1 + 1 }, (_, i) => Array.from({ length: r.c2 - r.c1 + 1 }, (_, j) => plain(wb.sheet.value(r.r1 + i, r.c1 + j))));
};
const cellAt = (wb: Workbook, a: string): Cell | undefined => { const c = parseCellRef(a)!; return wb.sheet.cell(c.row, c.col); };

describe('Go To Special > Precedents', () => {
  const precedents = (wb: Workbook, sel: string, allLevels = false) => {
    const r = R(sel);
    return (goToSpecial(wb.sheet, r, { r: r.r1, c: r.c1 }, { kind: 'precedents', allLevels }) ?? []).map(rangeName);
  };

  it('a long column of formulas gives one block at once', () => {
    const wb = new Workbook();
    const n = 10_000;
    wb.edit('fill', () => {
      for (let r = 0; r < n; r++) { wb.sheet.setInput(r, 0, '2'); wb.sheet.setInput(r, 1, '3'); wb.sheet.setInput(r, 2, `=A${r + 1}*B${r + 1}`); }
    });
    const t = performance.now();
    expect(precedents(wb, `C1:C${n}`)).toEqual([`A1:B${n}`]);
    // (cutting every reference against every other took about 20 s)
    expect(performance.now() - t).toBeLessThan(3000);
  });

  it('blocks that overlap are given without a cell twice', () => {
    const wb = book({ D1: '=SUM(A1:A100)+A50', D2: '=SUM(A90:B110)', D3: '=F1+F3+A200', B110: 1 });
    const got = precedents(wb, 'D1:D3').map(R);
    const cells = got.flatMap((b) => Array.from({ length: (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) }, (_, i) => keyOf(b.r1 + Math.floor(i / (b.c2 - b.c1 + 1)), b.c1 + (i % (b.c2 - b.c1 + 1)))));
    expect(new Set(cells).size).toBe(cells.length);
    // A1:A100 (100), A101:A110 (10), B90:B110 (21), F1, F3 and A200
    expect(cells.length).toBe(100 + 10 + 21 + 3);
  });
});

describe('Advanced Filter criteria', () => {
  const rows = (crit: string, data: string[]) => {
    const wb = book({ A1: 'x', D1: 'x' });
    wb.edit('fill', () => {
      data.forEach((d, i) => wb.sheet.setInput(i + 1, 0, d));
      wb.sheet.setInput(1, 3, `'${crit}`);
    });
    return advancedRows(wb.sheet, { list: { r1: 0, c1: 0, r2: data.length, c2: 0 }, criteria: R('D1:D2') }).map((r) => data[r - 1]);
  };

  it('reads a date, a percentage and a thousands comma after an operator', () => {
    expect(rows('>=10/1/2026', ['9/30/2026', '10/1/2026', '10/2/2026'])).toEqual(['10/1/2026', '10/2/2026']);
    expect(rows('<10/1/2026', ['9/30/2026', '10/1/2026', '10/2/2026'])).toEqual(['9/30/2026']);
    expect(rows('>50%', ['40%', '50%', '95%'])).toEqual(['95%']);
    expect(rows('>1,000', ['999', '1000', '1001', 'done'])).toEqual(['1001']);
    expect(rows('=50%', ['0.5', '50', 'x'])).toEqual(['0.5']);
    expect(rows('<>1,000', ['1000', '7', 'x'])).toEqual(['7', 'x']);
    // text stays text, and plain numbers work as before
    expect(rows('<>done', ['done', '7'])).toEqual(['7']);
    expect(rows('>5', ['4', '6'])).toEqual(['6']);
  });
});

it('a conditional formatting rule compares with a typed date, percentage or 1,000 as a number', () => {
  // 10/1/2026 is day 46296 (1/1/2026 is 46023, and October 1 is 273 days later)
  expect([numOrText('10/1/2026'), numOrText('50%'), numOrText('1,000'), numOrText('2.5')]).toEqual([46296, 0.5, 1000, 2.5]);
  expect([numOrText(' done '), numOrText('=B2'), numOrText('')]).toEqual(['done', '=B2', '']);
});

describe('INDIRECT with a defined name', () => {
  const named = () => {
    const wb = book({ H1: 'Pd/C', H2: 'PtO2', H3: 'Raney Ni', A2: 'Catalysts', B1: 7 });
    wb.edit('names', () => wb.setNames([
      { name: 'Catalysts', formula: '=Sheet1!$H$1:$H$3' }, { name: 'One', formula: '=Sheet1!$B$1' }, { name: 'R_gas', formula: '=0.082057' },
    ]));
    return wb;
  };

  it('reads the cells the name stands for', () => {
    const wb = named();
    expect(calc(wb, '=COUNTA(INDIRECT(A2))')).toBe(3);
    expect(calc(wb, '=COUNTA(INDIRECT("catalysts"))')).toBe(3);
    expect(calc(wb, '=INDIRECT("One")*2')).toBe(14);
    expect(calc(wb, '=ROWS(OFFSET(INDIRECT(A2),0,0,2))')).toBe(2);
    // a constant's name and a name there isn't are no reference
    expect(calc(wb, '=INDIRECT("R_gas")')).toBe('#REF!');
    expect(calc(wb, '=INDIRECT("Missing")')).toBe('#REF!');
  });

  it('follows the cells it reads', () => {
    const wb = named();
    type(wb, { C1: '=COUNTA(INDIRECT(A2))' });
    type(wb, { H2: '' });
    expect(val(wb, 'C1')).toBe(2);
    wb.undo();
    expect(val(wb, 'C1')).toBe(3);
  });

  it('fills a dependent drop-down list', () => {
    const wb = named();
    const v = newValidation([R('C2:C2')], { kind: 'list', value1: '=INDIRECT(A2)' });
    expect(listItems(v, wb.sheet, wb.validationHost(wb.sheet), 1, 2)).toEqual(['Pd/C', 'PtO2', 'Raney Ni']);
  });
});

describe('an array where one value is wanted', () => {
  const wb = () => book({ A1: 10, A2: 40, A3: 30, A4: 20, B1: 'Pd', B2: 'Ni', B3: 'Pd', B4: 'Cu' });

  it('ranks and quantiles give one answer for each', () => {
    const b = wb();
    expect(calc(b, '=SUM(LARGE(A1:A4,{1,2,3}))')).toBe(40 + 30 + 20);
    expect(calc(b, '=SUM(SMALL(A1:A4,{1,2}))')).toBe(10 + 20);
    // quartiles 0, 2 and 4 of 10, 20, 30, 40: 10, 25 and 40
    expect(calc(b, '=SUM(QUARTILE(A1:A4,{0,2,4}))')).toBe(75);
    expect(calc(b, '=SUM(PERCENTILE(A1:A4,{0,0.5,1}))')).toBe(75);
    expect(calc(b, '=SUM(RANK(A1:A4,A1:A4))')).toBe(1 + 2 + 3 + 4);
  });

  it('criteria of the *IF and *IFS functions give one answer for each', () => {
    const b = wb();
    expect(calc(b, '=SUM(COUNTIF(B1:B4,{"Pd","Ni"}))')).toBe(3);
    expect(calc(b, '=SUM(SUMIF(B1:B4,{"Pd","Cu"},A1:A4))')).toBe(10 + 30 + 20);
    expect(calc(b, '=SUM(SUMIFS(A1:A4,B1:B4,{"Pd","Ni"},A1:A4,">10"))')).toBe(30 + 40);
    expect(calc(b, '=SUM(COUNTIFS(B1:B4,{"Pd","Ni"},A1:A4,{">15";">35"}))')).toBe(1 + 1 + 0 + 1);
    expect(calc(b, '=MAX(MAXIFS(A1:A4,B1:B4,{"Pd","Cu"}))')).toBe(30);
    // how many different values: 1/2 + 1 + 1/2 + 1
    expect(calc(b, '=SUMPRODUCT(1/COUNTIF(B1:B4,B1:B4))')).toBe(3);
    type(b, { D1: '=COUNTIF(B1:B4,B1:B4)' });
    expect(block(b, 'D1:D4')).toEqual([[2], [1], [2], [1]]);
  });

  it('an index picks for each of its values', () => {
    const b = wb();
    type(b, { D1: '=CHOOSE({1,2},B1:B4,A1:A4)' });
    expect(block(b, 'D1:E4')).toEqual([['Pd', 10], ['Ni', 40], ['Pd', 30], ['Cu', 20]]);
    // the usual way to look to the left
    expect(calc(b, '=VLOOKUP("Ni",CHOOSE({1,2},B1:B4,A1:A4),2,FALSE)')).toBe(40);
    expect(calc(b, '=SUM(INDEX(A1:A4,{1,3}))')).toBe(40);
    expect(calc(b, '=SUM(VLOOKUP(40,CHOOSE({1,2,3},A1:A4,A1:A4,A1:A4),{2,3},FALSE))')).toBe(80);
    expect(calc(b, '=CHOOSE(2,"a","b")')).toBe('b');
    expect(calc(b, '=SUM(CHOOSE({1,3},1,2))')).toBe('#VALUE!');
  });

  it('IFS and SWITCH answer for each value', () => {
    const b = wb();
    type(b, { D1: '=IFS(A1:A4>25,"high",TRUE,"low")', E1: '=SWITCH(B1:B4,"Pd",46,"Ni",28,"other")', F1: '=IFS(FALSE,1/0,A1:A4>25,A1:A4)' });
    expect(block(b, 'D1:F4')).toEqual([['low', 46, '#N/A'], ['high', 28, 40], ['high', 46, 30], ['low', 'other', '#N/A']]);
    // one value: still only the answer needed is worked out
    expect(calc(b, '=IFS(A1=10,1,TRUE,1/0)')).toBe(1);
    expect(calc(b, '=SWITCH(A1,10,"ten",1/0,2)')).toBe('ten');
    expect(calc(b, '=SWITCH(A1,1,2)')).toBe('#N/A');
  });

  it('CEILING, FLOOR, FACT and COMBIN work through a range', () => {
    const b = book({ A1: 1.2, A2: 2.7, A3: 3, A4: 4 });
    expect(calc(b, '=SUM(CEILING(A1:A2,1))')).toBe(2 + 3);
    expect(calc(b, '=SUM(FLOOR(A1:A2,{1}))')).toBe(1 + 2);
    expect(calc(b, '=SUM(FACT(A3:A4))')).toBe(6 + 24);
    expect(calc(b, '=SUM(COMBIN(4,{1,2,3}))')).toBe(4 + 6 + 4);
  });

  it('errors and empty arguments beside an array stay what they are', () => {
    const b = book({ A1: 5, A2: '=1/0' });
    expect(calc(b, '=SUM(LARGE(A1:A2,{1,2}))')).toBe('#DIV/0!');
    expect(calc(book({ A1: 3 }), '=SUM(SUMIF(A1:A2,{3,4},))')).toBe(3);
  });

  it('is saved so that Excel spills it, and an old formula takes one value of a range', async () => {
    expect(needsDynamic('=COUNTIF(A2:A5,A2:A5)')).toBe(true);
    expect(needsDynamic('=COUNTIF(A2:A5,B1)')).toBe(false);
    expect(legacyFormula('=COUNTIF(A2:A5,A2:A5)')).toBe('=COUNTIF(A2:A5,@A2:A5)');
    const b = wb();
    type(b, { D1: '=COUNTIF(B1:B4,B1:B4)' });
    const { book: back } = await readXlsx(await writeXlsx(b, { box: () => ({ w: 1, h: 1 }), async picture() { return null; } } as never));
    expect(cellAt(back, 'D1')?.input).toBe('=COUNTIF(B1:B4,B1:B4)');
    expect(block(back, 'D1:D4')).toEqual([[2], [1], [2], [1]]);
  });
});

describe('formulas from before arrays spilled', () => {
  it('SUMPRODUCT and LOOKUP keep working on whole ranges, with no @ put in them', async () => {
    // Excel works these arguments out as arrays however the formula was entered (support.microsoft.com, SUMPRODUCT function, Example 2)
    for (const f of ['=SUMPRODUCT((A1:A3="Pd")*B1:B3)', '=SUMPRODUCT(1/COUNTIF(A1:A3,A1:A3))', '=LOOKUP(2,1/(A1:A3="Pd"),B1:B3)', '=SUMPRODUCT(--(A1:A3="Pd"),B1:B3)+SUM(B1:B3)']) expect(legacyFormula(f)).toBe(f);
    // beside them, and in IF, a range still gives one value
    expect(legacyFormula('=SUMPRODUCT(A1:A3*1)+A1:A3')).toBe('=SUMPRODUCT(A1:A3*1)+@A1:A3');
    expect(legacyFormula('=LOOKUP(A1:A3,B1:B3)')).toBe('=LOOKUP(@A1:A3,B1:B3)');
    // from a file: the marks of a dynamic array formula (cm) taken off
    const wb = book({ A1: 'Pd', A2: 'Ni', A3: 'Pd', B1: 1, B2: 2, B3: 4, C2: '=SUMPRODUCT((A1:A3="Pd")*B1:B3)' });
    const zip = unzipSync(await writeXlsx(wb, { box: () => ({ w: 1, h: 1 }), async picture() { return null; } } as never));
    const path = 'xl/worksheets/sheet1.xml';
    const xml = strFromU8(zip[path]);
    zip[path] = strToU8(xml.replace(/<c r="C2"[^>]*>.*?<\/c>/, '<c r="C2"><f>SUMPRODUCT((A1:A3="Pd")*B1:B3)</f><v>5</v></c>'));
    const { book: back } = await readXlsx(zipSync(zip));
    expect(cellAt(back, 'C2')?.input).toBe('=SUMPRODUCT((A1:A3="Pd")*B1:B3)');
    expect(val(back, 'C2')).toBe(5);
  });
});

describe('AND and OR', () => {
  it('leave out empty and text cells named one by one, as in a range', () => {
    const wb = book({ B1: 'TRUE', C1: 'done', D1: 'FALSE' });
    expect(calc(wb, '=AND(A1,B1)')).toBe(true);
    expect(calc(wb, '=AND(A1:B1)')).toBe(true);
    expect(calc(wb, '=OR(C1,B1)')).toBe(true);
    expect(calc(wb, '=OR(C1,D1)')).toBe(false);
    expect(calc(wb, '=AND(B1,D1)')).toBe(false);
    expect(calc(wb, '=AND(INDIRECT("C1"),B1)')).toBe(true);
    // nothing left to test is #VALUE! (support.microsoft.com, AND function: "contains no logical values")
    expect(calc(wb, '=AND(A1)')).toBe('#VALUE!');
    // an empty argument is still FALSE, and typed text still an error
    expect(calc(wb, '=AND(B1,)')).toBe(false);
    expect(calc(wb, '=AND(B1,"done")')).toBe('#VALUE!');
    type(wb, { E1: '=1/0' });
    expect(calc(wb, '=OR(B1,E1)')).toBe('#DIV/0!');
  });

  it('and sums leave out text in a cell given by its name', () => {
    const wb = book({ A1: 'n/a', A2: 5, B1: 'TRUE' });
    wb.edit('names', () => wb.setNames([{ name: 'Note', formula: '=Sheet1!$A$1' }]));
    expect(calc(wb, '=SUM(Note,A2)')).toBe(5);
    expect(calc(wb, '=AND(Note,B1)')).toBe(true);
    expect(calc(wb, '=LET(x,A1,SUM(x,A2))')).toBe(5);
  });
});

describe('whole columns with a condition', () => {
  const wb = () => book({ A1: 'THF', B1: 'Pd', C1: 1, A2: 'DMF', B2: 'Pd', C2: 2, A3: 'THF', B3: 'Ni', C3: 4 });

  it('match whole columns in SUMPRODUCT and XLOOKUP', () => {
    const b = wb();
    expect(calc(b, '=SUMPRODUCT(--(B:B="Pd"),C:C)')).toBe(3);
    expect(calc(b, '=XLOOKUP(1,(A:A="THF")*(B:B="Ni"),C:C)')).toBe(4);
    expect(calc(b, '=INDEX(C:C,MATCH(1,(A:A="DMF")*(B:B="Pd"),0))')).toBe(2);
    expect(calc(b, '=SUMPRODUCT(--(A1:XFD1="THF"),A3:XFD3)')).toBe(0);
    expect(calc(b, '=ROWS(C:C*2)')).toBe(1048576);
    // the sizes still have to match
    expect(calc(b, '=SUMPRODUCT(--(B1:B3="Pd"),C:C)')).toBe('#VALUE!');
  });

  it('pair with whole columns in SLOPE and CORREL', () => {
    const b = book({ A1: 1, A2: 2, A3: 3, B1: 3, B2: 5, B3: 7 });
    // y = 2x + 1; doubling y doubles the slope
    expect(calc(b, '=SLOPE(IF(B:B<>"",B:B*2),A:A)')).toBeCloseTo(4, 12);
  });

  it('go on past a shorter column of another sheet', () => {
    const b = book({ A1: 'x', A2: 'x' }, ['Sheet1', 'Data']);
    type(b, { A1: 1, A2: 2, A3: 4, A4: 8 }, b.sheets[1]);
    // rows 3 and 4 of Sheet1 are empty
    expect(calc(b, '=SUMPRODUCT((A1:A4="")*Data!A1:A4)')).toBe(12);
    type(b, { Z50: '' });
    type(b, { B1: '=SUMPRODUCT((Sheet1!A:A="")*A:A)' }, b.sheets[1]);
    expect(val(b, 'B1', b.sheets[1])).toBe(12);
  });
});

describe('letters beyond A to Z', () => {
  it('are read in sheet names without quotes', () => {
    const wb = book({ A1: '=Übersicht!A1*2', A2: '=SUM(Données!A1:A2)', A3: '=Σύνοψη!A1' }, ['Sheet1', 'Übersicht', 'Données', 'Σύνοψη']);
    type(wb, { A1: 21 }, wb.sheets[1]);
    type(wb, { A1: 1, A2: 2 }, wb.sheets[2]);
    type(wb, { A1: 5 }, wb.sheets[3]);
    expect([val(wb, 'A1'), val(wb, 'A2'), val(wb, 'A3')]).toEqual([42, 3, 5]);
    // and follow a row put in above, and a new name for the sheet
    wb.edit('Insert', () => wb.sheets[1].insertRows(0));
    expect(val(wb, 'A1')).toBe(42);
    wb.edit('Rename', () => wb.sheets[1].rename('Overview'));
    expect(cellAt(wb, 'A1')?.input).toBe('=Overview!A2*2');
    wb.undo();
    wb.undo();
    expect(val(wb, 'A1')).toBe(42);
  });

  it('are read in defined names, their LAMBDAs included', () => {
    const wb = book({ A1: 3, A2: 4 });
    for (const ok of ['Größe', 'Δδ', 'λ_max', 'été.1']) expect(nameProblem(ok), ok).toBeNull();
    for (const bad of ['1é', 'é-b', 'a b', '½x']) expect(nameProblem(bad), bad).not.toBeNull();
    wb.edit('names', () => wb.setNames([{ name: 'Größe', formula: '=Sheet1!$A$1:$A$2' }, { name: 'maß', formula: '=LAMBDA(x,x*10)' }]));
    expect(calc(wb, '=SUM(Größe)')).toBe(7);
    expect(calc(wb, '=maß(A1)')).toBe(30);
    expect(calc(wb, '=LET(λ, 2, λ*A2)')).toBe(8);
    type(wb, { A2: 5 });
    expect(val(wb, 'Z50')).toBe(10);
    expect(nameTarget('=Übersicht!$A$1:$B$2')).toEqual({ sheet: 'Übersicht', range: R('A1:B2') });
    expect(nameFromLabel('Größe (cm)')).toBe('Größe__cm_');
  });

  it('keep their formulas through a saved Excel file', async () => {
    const wb = book({ A1: '=Übersicht!A1*2', A2: '=maß(4)' }, ['Sheet1', 'Übersicht']);
    type(wb, { A1: 4 }, wb.sheets[1]);
    wb.edit('names', () => wb.setNames([{ name: 'maß', formula: '=LAMBDA(x,x*10)' }]));
    const zip = unzipSync(await writeXlsx(wb, { box: () => ({ w: 1, h: 1 }), async picture() { return null; } } as never));
    // Excel writes the sheet's name without quotes
    zip['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet1.xml']).replace(/(?:'|&apos;)Übersicht(?:'|&apos;)!/g, 'Übersicht!'));
    const { book: back } = await readXlsx(zipSync(zip));
    type(back, { A1: 10 }, back.sheets[1]);
    expect([val(back, 'A1'), val(back, 'A2')]).toEqual([20, 40]);
  });

  it('do not turn text after a reference into part of it', () => {
    const wb = book({ A1: 3 });
    expect(calc(wb, '=A1²')).toBe('#NAME?');
    expect(calc(wb, '=A1é')).toBe('#NAME?');
  });
});

describe('Fill Series', () => {
  const fill = (wb: Workbook, range: string, o: Partial<Parameters<typeof fillSeries>[2]>) => {
    let n = 0;
    wb.edit('Series', () => { n = fillSeries(wb.sheet, R(range), { by: 'cols', type: 'linear', step: 1, ...o }); });
    return n;
  };

  it('AutoFill goes on from text', () => {
    const wb = book({ A1: 'S1', B1: 'mp', C1: '2a', C2: '2b' });
    expect(fill(wb, 'A1:C4', { type: 'auto' })).toBe(3 + 3 + 2);
    expect(block(wb, 'A1:C4')).toEqual([['S1', 'mp', '2a'], ['S2', 'mp', '2b'], ['S3', 'mp', '2c'], ['S4', 'mp', '2d']]);
    wb.undo();
    expect(block(wb, 'A2:B4').flat()).toEqual([null, null, null, null, null, null]);
    // an empty first cell has nothing to go on from
    expect(fill(book({ A2: 'S1' }), 'A1:A4', { type: 'auto' })).toBe(0);
  });

  it('leaves nothing of the old cell behind the new number', () => {
    const wb = book({ A1: 1, A2: 'aspirin' });
    wb.edit('card', () => wb.sheet.setCell(1, 0, { input: 'aspirin', style: { bold: true }, compound: { name: 'aspirin' } as never, runs: [{ text: 'aspirin' }] as never }));
    fill(wb, 'A1:A3', {});
    expect(cellAt(wb, 'A2')).toEqual({ input: '2', style: { bold: true }, link: undefined });
    wb.undo();
    expect(cellAt(wb, 'A2')?.compound).toBeTruthy();
  });

  it('a falling trend runs down to its stop value', () => {
    const wb = book({ A1: 10, A2: 8, A3: 6 });
    // 10, 8, 6, 4, 2, 0: the line goes down 2 a cell, whatever the grayed-out Step box holds
    expect(fill(wb, 'A1:A10', { trend: true, stop: 0 })).toBe(6);
    expect(block(wb, 'A1:A7').flat()).toEqual([10, 8, 6, 4, 2, 0, null]);
    const g = book({ A1: 8, A2: 4 });
    expect(fill(g, 'A1:A10', { type: 'growth', trend: true, stop: 1 })).toBe(4);
    expect(block(g, 'A1:A5').flat()).toEqual([8, 4, 2, 1, null]);
    // a rising one still stops above
    const up = book({ A1: 1, A2: 2 });
    expect(fill(up, 'A1:A10', { trend: true, stop: 4, step: -1 })).toBe(4);
  });

  it('one cell and a stop value run all the way to it', () => {
    const wb = book({ A1: 1 });
    expect(fill(wb, 'A1:A1', { stop: 25000 })).toBe(24999);
    expect([val(wb, 'A25000'), val(wb, 'A25001')]).toEqual([25000, null]);
    wb.undo();
    expect(val(wb, 'A2')).toBe(null);
    // along a row, no further than the last column (XFD, 16,384)
    const row = book({ A1: 1 });
    expect(fill(row, 'A1:A1', { by: 'rows', stop: 1e6 })).toBe(16383);
  });

  it('a series that can never reach its stop value ends', () => {
    // halving goes to 0 and stays there; ×1 and ×−1 go nowhere
    expect(fill(book({ A1: 1 }), 'A1:A1', { type: 'growth', step: 0.5, stop: 0 })).toBeLessThan(1100);
    expect(fill(book({ A1: 1 }), 'A1:A1', { type: 'growth', step: 1, stop: 5 })).toBe(0);
    expect(fill(book({ A1: 1 }), 'A1:A1', { type: 'growth', step: -1, stop: -5 })).toBe(0);
    // the last date there is, 12/31/9999, is day 2958465
    const n = fill(book({ A1: '12/31/9900' }), 'A1:A1', { type: 'date', unit: 'year', stop: 1e8 });
    expect(n).toBe(99);
  });

  it('the values below one selected cell are not taken for the start of the series', () => {
    const wb = book({ A1: 1, A2: 5, A3: 9 });
    expect(fill(wb, 'A1:A1', { trend: true, step: 2, stop: 7 })).toBe(3);
    expect(block(wb, 'A1:A4').flat()).toEqual([1, 3, 5, 7]);
  });
});

describe('Find and Replace', () => {
  const opts = (o: Partial<FindOptions>): FindOptions => ({ text: '', ...o }) as FindOptions;

  it('finds and replaces numbers kept as text by the whole cell', () => {
    const wb = new Workbook();
    wb.edit('text', () => { wb.sheet.setInput(0, 0, "'00123"); wb.sheet.setInput(1, 0, '123'); });
    const o = opts({ text: '00123', whole: true });
    expect(findCells(wb.sheet, o)).toEqual([{ r: 0, c: 0 }]);
    let done = false;
    wb.edit('Replace', () => { done = replaceCell(wb.sheet, 0, 0, o, '00456'); });
    expect(done).toBe(true);
    // still text, zeros and all
    expect(val(wb, 'A1')).toBe('00456');
    expect(cellAt(wb, 'A1')?.input).toBe("'00456");
    wb.edit('Replace', () => { replaceCell(wb.sheet, 0, 0, opts({ text: '00' }), ''); });
    expect(val(wb, 'A1')).toBe('456');
    // nothing left empties the cell; the ' itself is not something typed
    wb.edit('Replace', () => { replaceCell(wb.sheet, 0, 0, opts({ text: '456', whole: true }), ''); });
    expect(cellAt(wb, 'A1')?.input).toBeUndefined();
    type(wb, { B1: "'a'b" });
    expect(findCells(wb.sheet, opts({ text: "'a" }))).toEqual([]);
    expect(findCells(wb.sheet, opts({ text: "a'b" }))).toEqual([{ r: 0, c: 1 }]);
  });
});

it('0 to a negative power is #DIV/0!', () => {
  const wb = book({ B1: 0 });
  expect(calc(wb, '=A1^-1')).toBe('#DIV/0!');
  expect(calc(wb, '=POWER(B1,-2)')).toBe('#DIV/0!');
  expect(calc(wb, '=B1^0')).toBe('#NUM!');
  expect(calc(wb, '=2^-1')).toBe(0.5);
  expect(calc(wb, '=B1^2')).toBe(0);
});

it('Flash Fill sees no pattern in one example that takes nothing from its row', () => {
  const names = [['Jane Doe'], ['Alex Sample']];
  // the heading Initials beside Name
  expect(flashFill([{ row: ['Name'], out: 'Initials' }], names)).toBeNull();
  // a real example, and two examples of the same fixed text, still fill
  expect(flashFill([{ row: ['Robin Fictional'], out: 'RF' }], names)?.values).toEqual(['JD', 'AS']);
  expect(flashFill([{ row: ['Name'], out: 'yes' }, { row: ['Jane Doe'], out: 'yes' }], [['Alex Sample']])?.values).toEqual(['yes']);
});

it('SIGMA knows azide, nitroso, isocyanate, isothiocyanate, isocyanide and trimethylammonium', () => {
  const wb = new Workbook();
  // [σm, σp] from Table I of Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165
  const table: Record<string, [number, number]> = {
    N3: [0.37, 0.08], NO: [0.62, 0.91], NCO: [0.27, 0.19], NCS: [0.48, 0.38], NC: [0.48, 0.49], NMe3: [0.88, 0.82], 'NMe3+': [0.88, 0.82],
  };
  for (const [g, [m, p]] of Object.entries(table)) {
    expect(calc(wb, `=SIGMA("${g}","meta")`), g).toBe(m);
    expect(calc(wb, `=SIGMA("${g}")`), g).toBe(p);
  }
  // cyanide and nitro are not taken for them
  expect([calc(wb, '=SIGMA("CN")'), calc(wb, '=SIGMA("NO2")')]).toEqual([0.66, 0.78]);
});

it('an empty lookup cell finds nothing, though the table has a blank row', () => {
  const wb = book({ A1: 'a', B1: 1, A3: 'c', B3: 3, F1: 'end' });
  for (const f of ['=VLOOKUP(D2,A1:B100,2,FALSE)', '=VLOOKUP(D2,A1:B100,2)', '=HLOOKUP(D2,A1:F2,2,FALSE)', '=LOOKUP(D2,A1:A3,B1:B3)', '=MATCH(D2,A1:A100,0)', '=MATCH(D2,A1:A100)']) expect(calc(wb, f), f).toBe('#N/A');
  expect(calc(wb, '=IFERROR(VLOOKUP(D2,A1:B100,2,FALSE),"")')).toBe('');
  // XMATCH and XLOOKUP do find a blank cell
  expect(calc(wb, '=XMATCH(D2,A1:A3)')).toBe(2);
});

it('Increase Decimal leaves the padding of an Accounting format\'s zero alone', () => {
  // Excel's Accounting format with no decimals
  const accounting = '_(* #,##0_);_(* \\(#,##0\\);_(* "-"??_);_(@_)';
  expect(changeDecimals(accounting, 1)).toBe('_(* #,##0.0_);_(* \\(#,##0.0\\);_(* "-"??_);_(@_)');
  expect(changeDecimals(changeDecimals(accounting, 1), -1)).toBe(accounting);
  expect(changeDecimals('0.??', 1)).toBe('0.??0');
});

it('a small negative number shown in thousands is 0, not -0', () => {
  const shown = (v: number, f: string) => formatValue(v, f).text;
  expect(shown(-300, '#,##0,')).toBe('0');
  expect(shown(-600, '#,##0,')).toBe('-1');
  expect(shown(-300, '0.0,')).toBe('-0.3');
  expect(shown(-400000, '0.0,,"M"')).toBe('-0.4M');
  expect(shown(-300, '0-0,')).toBe('0-0');
  expect(shown(-0.3, '0')).toBe('0');
  expect(shown(-0.004, '0%')).toBe('0%');
  expect(shown(-1e-9, '0.0E+00')).toBe('-1.0E-09');
});

it('thousands of lookups in one table are quick after one of its cells changes', () => {
  const wb = new Workbook();
  const s = wb.sheet;
  const n = 3000;
  wb.edit('fill', () => {
    for (let r = 0; r < n; r++) {
      s.setInput(r, 0, `k${r}`);
      s.setInput(r, 1, String(r));
      s.setInput(r, 2, String(2 * r));
      s.setInput(r, 4, `K${n - 1 - r}`);
      s.setInput(r, 5, `=VLOOKUP(E${r + 1},A$1:C$${n},3,FALSE)`);
      s.setInput(r, 6, `=COUNTIF(A$1:C$${n},E${r + 1})`);
    }
  });
  const t = performance.now();
  wb.edit('type', () => s.setInput(5, 2, '99'));
  // (reading the table afresh for each formula took several seconds; now about a tenth of one)
  expect(performance.now() - t).toBeLessThan(2000);
  // row 6's key, k5, is looked up in row n - 5
  expect(s.value(n - 6, 5)).toBe(99);
  expect(s.value(0, 5)).toBe(2 * (n - 1));
  expect(s.value(0, 6)).toBe(1);
}, 60_000);
