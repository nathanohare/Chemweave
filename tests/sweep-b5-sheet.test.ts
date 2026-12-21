// @vitest-environment jsdom
//
// Bug sweep, batch 5: spreadsheet number formats, Paste Special, Get Data, CSV, functions over
// ranges cut to the cells in use, trendlines, Subtotal and Cut and Paste. Each test failed
// before its fix. No chemistry values: the numbers are made up, or built from a known curve.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Workbook } from '../src/sheet/workbook';
import { formatValue } from '../src/sheet/numfmt';
import { pasteSpecial } from '../src/sheet/data-tools';
import { detectType, convert } from '../src/sheet/query';
import { writeResult, DATETIME_FORMAT } from '../src/sheet/query-sheet';
import type { Query, QTable } from '../src/sheet/query';
import { detectSeparator, parseDelimited } from '../src/sheet/csv';
import { fitPoints } from '../src/sheet/fit';
import { addSubtotals } from '../src/sheet/outline';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { documentSaveNote } from '../src/io/doc-sniff';

const A = (s: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(s)!;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  return [Number(m[2]) - 1, col - 1] as const;
};
const R = (s: string) => {
  const [a, b] = s.split(':');
  const [r1, c1] = A(a), [r2, c2] = A(b ?? a);
  return { r1, c1, r2, c2 };
};
function book(cells: Record<string, string> = {}): Workbook {
  const wb = new Workbook();
  wb.edit('Type', () => { for (const [addr, v] of Object.entries(cells)) wb.sheet.setInput(...A(addr), v); });
  return wb;
}
/** The value a formula gives, typed into a cell of a book with these cells. */
function calc(cells: Record<string, string>, formula: string, at = 'Z1'): unknown {
  const wb = book({ ...cells, [at]: formula });
  return wb.sheet.value(...A(at));
}

describe('Scientific format (#376)', () => {
  it('keeps the minus sign of a negative number too small to round to anything but zero', () => {
    expect(formatValue(-1.6e-19, '0.00E+00').text).toBe('-1.60E-19');
    expect(formatValue(-4.2e-13, '0.0E+0').text).toBe('-4.2E-13');
    expect(formatValue(1.6e-19, '0.00E+00').text).toBe('1.60E-19');
  });

  it('shows the smallest denormal number as a number', () => {
    // 5E−324 is the smallest positive double (IEEE 754 binary64)
    expect(formatValue(-5e-324, '0.00E+00').text).toBe('-4.94E-324');
  });
});

describe('Paste Special with an operation (#378)', () => {
  it('leaves the cell under a copied structure as it was', () => {
    const d = new Doc();
    d.edit('draw', () => { const a = d.addAtom(0, 0), b = d.addAtom(14.4, 0); d.addBond(a.id, b.id); });
    const wb = book({ B1: '7' });
    wb.edit('draw', () => wb.sheet.setStructure(0, 0, d.contents()));
    const block = wb.sheet.copy(R('A1'));
    wb.edit('Paste', () => pasteSpecial(wb.sheet, { row: 0, col: 1 }, block, { what: 'all', op: 'add' }));
    expect(wb.sheet.cell(0, 1)?.input).toBe('7');
    expect(wb.sheet.value(0, 1)).toBe(7);
  });

  it('leaves a structure pasted onto as it was', () => {
    const d = new Doc();
    d.edit('draw', () => { const a = d.addAtom(0, 0), b = d.addAtom(14.4, 0); d.addBond(a.id, b.id); });
    const wb = book({ A1: '7' });
    wb.edit('draw', () => wb.sheet.setStructure(0, 1, d.contents()));
    const block = wb.sheet.copy(R('A1'));
    wb.edit('Paste', () => pasteSpecial(wb.sheet, { row: 0, col: 1 }, block, { what: 'values', op: 'add' }));
    expect(wb.sheet.cell(0, 1)?.structure).toBeTruthy();
  });
});

describe('Get Data date-times (#380)', () => {
  it('reads "yyyy-mm-dd hh:mm" text as a Date/Time and keeps the time of day', () => {
    expect(detectType(['2024-03-01 06:00', '2024-03-02 18:30'])).toBe('datetime');
    // 18:30 is 0.770833… of a day (18.5 / 24)
    const v = convert('2024-03-02 18:30', 'datetime') as number;
    expect(v % 1).toBeCloseTo(18.5 / 24, 9);
    // dates alone stay dates
    expect(detectType(['2024-03-01', '2024-03-02'])).toBe('date');
    // a column of both is Date/Time
    expect(detectType(['2024-03-01', '2024-03-02 12:00'])).toBe('datetime');
  });

  it('loads a Date/Time column with a format that shows the time', () => {
    const wb = book();
    const t: QTable = { cols: ['When'], types: ['datetime'], rows: [[convert('2024-03-02 18:30', 'datetime')]] };
    const q = { id: 'q1', name: 'Query1', source: { kind: 'text', text: '' }, steps: [] } as unknown as Query;
    wb.edit('Load', () => writeResult(wb.sheet, { row: 0, col: 0 }, t, null, q));
    expect(wb.sheet.cell(1, 0)?.style?.numFmt).toBe(DATETIME_FORMAT);
    expect(wb.sheet.shownText(1, 0)).toBe('2024-03-02 18:30:00');
  });
});

describe('CSV separator detection (#381)', () => {
  it('reads a comma file with one tab in a notes field as commas', () => {
    const text = 'name,amount,notes\r\nA,1,first\r\nB,2,has a\ttab\r\nC,3,last\r\n';
    expect(detectSeparator(text)).toBe(',');
    expect(parseDelimited(text)[2]).toEqual(['B', '2', 'has a\ttab']);
  });

  it('does not let a quote inside a field hide the rest of the sample', () => {
    // 12" is a length in inches, not the start of a quoted field
    const text = 'size 12" bolt;count\nA;4\nB;10\nC;20\n';
    expect(detectSeparator(text)).toBe(';');
    expect(parseDelimited(text)[0]).toEqual(['size 12" bolt', 'count']);
  });

  it('keeps a last line of just "" as a row', () => {
    expect(parseDelimited('a\n""', ',')).toEqual([['a'], ['']]);
  });

  it('reads a semicolon file whose quoted fields hold commas as semicolons', () => {
    expect(detectSeparator('1;"Doe, Jane"\n2;"Roe, Rich"\n3;"Poe, Ann"\n')).toBe(';');
    expect(detectSeparator('Smith, J;12;34;56\nDoe, A;7;8;9\n')).toBe(';');
  });

  it('reads a tab file whose rows end early as tabs', () => {
    expect(detectSeparator('Smith, John\t5\t\nDoe, Jane\t7\n')).toBe('\t');
  });
});

describe('Functions over ranges cut to the cells in use (#382)', () => {
  it('COUNTBLANK counts the empty cells past the last row in use', () => {
    expect(calc({ A1: '1', A2: '2', A3: '3' }, '=COUNTBLANK(A1:A10)')).toBe(7);
  });

  it('SUMIF on an empty condition column adds the numbers beside it', () => {
    // D (the condition column) is past the last column in use, B holds the numbers
    expect(calc({ A1: 'x', B1: '1', B2: '2', B3: '4' }, '=SUMIF(D1:D3,"",B1:B3)', 'C5')).toBe(7);
  });

  it('TEXTJOIN keeps the empty cells past the last row in use when told to', () => {
    expect(calc({ A1: 'a', A2: 'b' }, '=TEXTJOIN("-",FALSE,A1:A4)', 'B1')).toBe('a-b--');
  });

  it('TEXTJOIN keeps the empty cells of a row as wide as the sheet', () => {
    // A1:XFD1 is 16,384 cells: 16,383 separators around one "a"
    expect(calc({ A1: 'a' }, '=LEN(TEXTJOIN(",",FALSE,A1:XFD1))', 'A2')).toBe(16384);
  });

  it('TEXTJOIN with many empty separators over whole columns joins without a part for every cell (outside review of #976)', () => {
    // B:Z is 25 x 1,048,576 = 26,214,400 cells (Excel specifications and limits); the separators
    // D1:D1000 are one comma then 999 empty ones (D1000 is ="", so all 1000 are read), so the
    // 26,214,399 gaps hold ceil(26,214,399 / 1000) = 26,215 commas; D1's own comma is a cell of B:Z too
    const t0 = performance.now();
    expect(calc({ B1: 'a', D1: ',', D1000: '=""' }, '=LEN(TEXTJOIN(D1:D1000,FALSE,B:Z))', 'A1')).toBe(1 + 26215 + 1);
    // (joined a part per cell, this took about 3 s and hundreds of MB; now a few ms)
    expect(performance.now() - t0).toBeLessThan(1500);
    // and a separator range longer than the gaps between used cells: each gap is one slice
    const many: Record<string, string> = { E1: ',', E50000: '=""' };
    for (let r = 1; r <= 2000; r++) many[`A${r}`] = 'a';
    const t1 = performance.now();
    expect(calc(many, '=LEN(TEXTJOIN(E1:E50000,FALSE,A1:C2000))', 'F1')).toBe(2000 + Math.ceil((3 * 2000 - 1) / 50000));
    expect(performance.now() - t1).toBeLessThan(1500);
    // and the separators still go round in order between kept empty cells
    expect(calc({ A1: 'a', B1: '-', C1: '+' }, '=TEXTJOIN(B1:C1,FALSE,A1:A6)', 'D1')).toBe('a-+-+-');
  });

  it('TEXTJOIN never joins separators it doesn\'t use (outside review of #1078)', () => {
    // 20,000 separators of 32,767 characters each (a cell's most; Excel specifications and limits)
    // are 655,340,000 characters together, more than a JavaScript string can hold: joined all at once
    // as before, the formula failed; none are used between one text
    const big = 'x'.repeat(32767);
    expect(calc({ A1: big }, '=TEXTJOIN(IF(SEQUENCE(20000)>0,$A$1,""),TRUE,"ok")', 'B1')).toBe('ok');
    expect(calc({ A1: big }, '=TEXTJOIN(IF(SEQUENCE(20000)>0,$A$1,""),FALSE,"ok")', 'B1')).toBe('ok');
    // and with kept empty cells, the separators used are still the ones in order
    expect(calc({ A1: 'a', B1: '-', C1: '+', D1: 'yyy' }, '=TEXTJOIN(B1:D1,FALSE,A1:A7)', 'E1')).toBe('a-+yyy-+yyy');
  });

  it('TEXTSPLIT makes no pattern of delimiters it can\'t split at (review of #1078)', () => {
    // 20,000 delimiters of 32,767 characters, all the same and longer than the text: the text as it is
    const big = 'x'.repeat(32767);
    expect(calc({ A1: big, B1: 'a,b' }, '=TEXTSPLIT(B1,IF(SEQUENCE(20000)>0,$A$1,""))', 'C1')).toBe('a,b');
    expect(calc({ A1: big, B1: 'a,b' }, '=INDEX(TEXTSPLIT(B1,IF(SEQUENCE(20000)>0,",","")),1,2)', 'C2')).toBe('b');
  });

  it('SUMPRODUCT matches whole columns on sheets in use to different rows', () => {
    const wb = book({ A1: '1', A2: '2', A3: '3' });
    wb.edit('Add', () => wb.addSheet('Sheet2'));
    const s2 = wb.sheets[1];
    wb.edit('Type', () => { s2.setInput(0, 1, '4'); s2.setInput(1, 1, '5'); s2.setInput(0, 3, '=SUMPRODUCT(Sheet1!A:A,B:B)'); });
    // 1·4 + 2·5 + 3·0 = 14
    expect(s2.value(0, 3)).toBe(14);
  });

  it('CORREL over wide ranges with two columns in use is quick', () => {
    const cells: Record<string, string> = {};
    for (let r = 1; r <= 2000; r++) { cells[`A${r}`] = String(r); cells[`B${r}`] = String(2 * r + (r % 3)); }
    const t0 = performance.now();
    const got = calc(cells, '=CORREL(A1:XFD2000,A1:XFD2000)', 'A2001');
    expect(got as number).toBeCloseTo(1, 12);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it('SLOPE pairs a range with one on a sheet in use to fewer rows', () => {
    const wb = book({ A1: '1', A2: '2', A3: '3', A4: '4', B1: '2', B2: '4', B3: '6', B4: '8' });
    wb.edit('Add', () => wb.addSheet('Sheet2'));
    const s2 = wb.sheets[1];
    wb.edit('Type', () => { s2.setInput(0, 0, '5'); s2.setInput(0, 3, '=SLOPE(Sheet1!B1:B6,A1:A6)'); });
    // Sheet2's A1:A6 holds one number, Sheet1's B1:B6 four: the same size, so a slope, not #N/A
    // (only one pair of numbers: #DIV/0!, as Excel gives for a single point)
    const got = s2.value(0, 3) as { code?: string };
    expect(got?.code).toBe('#DIV/0!');
  });

  it('paired T.TEST lines up ranges cut to different widths', () => {
    // A1:B3 is all in use; C1:D3 only in column C (D past the last column), read cell for cell
    const cells = { A1: '1', B1: '2', A2: '3', B2: '5', A3: '4', B3: '9', C1: '2', C2: '3', C3: '4' };
    // pairs (A1,C1)=(1,2), (B1,D1)=(2,·), (A2,C2)=(3,3), (B2,D2)=(5,·), (A3,C3)=(4,4), (B3,D3)=(9,·):
    // differences −1, 0, 0, so the t-test runs on three pairs (not #DIV/0! or misaligned pairs)
    const got = calc(cells, '=T.TEST(A1:B3,C1:D3,2,1)', 'A10');
    expect(typeof got).toBe('number');
    // by hand: d = (−1, 0, 0), mean −1/3, sd = √(1/3), t = −1, df 2: two-tailed p = 0.42265 (Student's t with 2 df: p = 1 − |t|/√(t² + 2))
    expect(got as number).toBeCloseTo(1 - 1 / Math.sqrt(3), 5);
  });
});

describe('Polynomial trendlines on large x (#385)', () => {
  it('fits a cubic exactly on date-serial x values', () => {
    // y = 3 + 0.5·u − 0.02·u² + 0.001·u³ with u = x − 45000: points on it, so the fit must give it back
    const xs = Array.from({ length: 12 }, (_, i) => 45000 + i * 7);
    const f = (x: number) => { const u = x - 45000; return 3 + 0.5 * u - 0.02 * u * u + 0.001 * u ** 3; };
    const ys = xs.map(f);
    const fit = fitPoints('poly3', xs, ys)!;
    expect(fit.r2).toBeCloseTo(1, 9);
    // the fitted curve passes through the points
    const at = (x: number) => fit.coef.reduce((s, c, i) => s + c * x ** i, 0);
    for (const x of xs) expect(at(x)).toBeCloseTo(f(x), 3);
  });

  it('gives R² 1 for a quadratic exactly on x near a million', () => {
    // y = 1 + 2·u + 3·u² with u = x − 1e6, points on it
    const xs = Array.from({ length: 20 }, (_, i) => 1e6 + i);
    const ys = xs.map((x) => { const u = x - 1e6; return 1 + 2 * u + 3 * u * u; });
    const fit = fitPoints('poly2', xs, ys)!;
    expect(fit.r2).toBeCloseTo(1, 9);
  });

  it('fits a straight line to 200,000 points', () => {
    const xs = Array.from({ length: 200000 }, (_, i) => i);
    const fit = fitPoints('linear', xs, xs.map((x) => 2 * x + 1))!;
    expect(fit.coef[1]).toBeCloseTo(2, 9);
  });
});

describe('Subtotal ▸ Replace current subtotals (#371)', () => {
  it('groups and labels from the rows as they are after the old subtotals go', () => {
    const wb = book({ A1: 'Region', B1: 'Sales', A2: 'North', B2: '1', A3: 'North', B3: '2', A4: 'South', B4: '3', A5: 'South', B5: '4' });
    const s = wb.sheet;
    let T = R('A1:B5');
    wb.edit('Subtotal', () => { const got = addSubtotals(s, T, { by: 0, fn: 9, cols: [1] }); if (typeof got !== 'string') T = got; });
    // rows: header, North, North, North Total, South, South, South Total, Grand Total
    expect(s.value(3, 0)).toBe('North Total');
    wb.edit('Subtotal', () => { addSubtotals(s, T, { by: 0, fn: 9, cols: [1], replace: true }); });
    expect([1, 2, 3, 4, 5, 6, 7].map((r) => s.value(r, 0))).toEqual(['North', 'North', 'North Total', 'South', 'South', 'South Total', 'Grand Total']);
    expect(s.value(3, 1)).toBe(3);
    expect(s.value(6, 1)).toBe(7);
  });
});

describe('Cut and Paste near the edge of the sheet (#372)', () => {
  it('refuses a move that would run off the sheet, and loses nothing', () => {
    const wb = book({ A1: 'kept', B1: 'also kept' });
    wb.edit('Move', () => wb.sheet.move(R('A1:B1'), { row: 0, col: MAX_COLS - 1 }));
    expect(wb.sheet.value(0, 0)).toBe('kept');
    expect(wb.sheet.value(0, 1)).toBe('also kept');
    expect(wb.sheet.cell(0, MAX_COLS - 1)).toBeUndefined();
  });

  it('refuses a move onto another sheet that would run off it', () => {
    const wb = book({ A1: 'kept', A2: 'also kept' });
    wb.edit('Add', () => wb.addSheet('Sheet2'));
    wb.edit('Move', () => wb.sheets[0].moveTo(R('A1:A2'), wb.sheets[1], { row: MAX_ROWS - 1, col: 0 }));
    expect(wb.sheets[0].value(1, 0)).toBe('also kept');
  });
});

describe('Saving a document as RTF or OpenDocument (#369)', () => {
  it('says the structures are kept only as pictures', () => {
    expect(documentSaveNote('Report.rtf', false)).toMatch(/any structures are kept as pictures/);
    expect(documentSaveNote('Report.odt', false)).toMatch(/any structures are kept as pictures/);
  });
});
