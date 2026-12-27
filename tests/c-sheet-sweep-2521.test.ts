// @vitest-environment jsdom
//
// Coordinators #2521: spreadsheet formulas, Solver, Go To Special, Subtotal, custom views and dates counted from 1904, as a sweep of the
// spreadsheet code found them. The numbers are made up unless a source is given.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { readComplex } from '../src/sheet/analysis-tools';
import { needsDynamic } from '../src/sheet/array-formulas';
import { chemPieces } from '../src/sheet/cell-text';
import type { Chart } from '../src/sheet/chart';
import { boxFromCaches, newChartBox } from '../src/sheet/chart-box';
import { advancedRows, goToSpecial, removeDuplicates } from '../src/sheet/data-tools';
import * as outline from '../src/sheet/outline';
import { convert } from '../src/sheet/query';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { solve, type Problem } from '../src/sheet/solver';
import * as stats from '../src/sheet/stats';
import { invalidCells } from '../src/sheet/validation';
import { isError, type Value } from '../src/sheet/values';
import { captureView } from '../src/sheet/views';
import { Sheet, Workbook } from '../src/sheet/workbook';

const at = (a: string): [number, number] => { const m = /^([A-Z])(\d+)$/.exec(a)!; return [Number(m[2]) - 1, m[1].charCodeAt(0) - 65]; };
/** A sheet with these cells typed. */
const sheet = (cells: Record<string, string>): { wb: Workbook; s: Sheet } => {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('Typing', () => { for (const [a, text] of Object.entries(cells)) s.setInput(...at(a), text); });
  return { wb, s };
};
/** What cells show: an error by its code. */
const shows = (s: Sheet, ...cells: string[]) => cells.map((a) => { const v = s.value(...at(a)); return isError(v) ? v.code : v; });
const answer = (formula: string, cells: Record<string, string> = {}) => shows(sheet({ ...cells, Z99: formula }).s, 'Z99')[0];
const took = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };
const PICTURES = { box: () => ({ w: 60, h: 40 }), png: async () => null, async cdx() { return null; } };
const saved = (wb: Workbook) => writeXlsx(wb, PICTURES);
const part = (bytes: Uint8Array, path: string) => strFromU8(unzipSync(bytes)[path]);
const changed = (bytes: Uint8Array, path: string, change: (xml: string) => string) => { const f = unzipSync(bytes); f[path] = strToU8(change(strFromU8(f[path]))); return zipSync(f); };

describe('formulas', () => {
  it('that read their own result through INDIRECT are circular, whatever they show', () => {
    expect(shows(sheet({ A1: '=INDIRECT("A1")' }).s, 'A1')).toEqual(['#CIRC!']);
    expect(shows(sheet({ A1: '=INDIRECT("B1")', B1: '=A1', C1: '=B1&"x"' }).s, 'A1', 'B1', 'C1')).toEqual(['#CIRC!', '#CIRC!', '#CIRC!']);
    expect(shows(sheet({ A1: '=INDIRECT("B1")', B1: '=INDIRECT("A1")' }).s, 'A1', 'B1')).toEqual(['#CIRC!', '#CIRC!']);
    // (these only name themselves)
    expect(shows(sheet({ A1: '=ROW(INDIRECT("A1"))', B1: '=IF(TRUE,7,C1)', C1: '=INDIRECT("B1")' }).s, 'A1', 'B1', 'C1')).toEqual([1, 7, 7]);
    // (one another circular cell lets read itself, and a number so large that one more is the same)
    expect(shows(sheet({ A1: '=INDIRECT("A1")', C1: '=IF(ISERROR(A1),INDIRECT("C1"),5)' }).s, 'A1', 'C1')).toEqual(['#CIRC!', '#CIRC!']);
    const { wb, s } = sheet({ A1: '=INDIRECT("A1")', B1: '=A1' });
    wb.edit('Typing', () => s.setInput(0, 0, '4'));
    expect(shows(s, 'A1', 'B1')).toEqual([4, 4]);
    // (nothing is left of what a formula would show for another result)
    const once = sheet({ A1: '=SEQUENCE(1+(INDIRECT("B1")>0))', B1: '=IF(TRUE,0,A1)', C1: '=COUNT(A1:A5)' }).s;
    expect([once.value(0, 0), once.value(1, 0), once.value(0, 1), once.value(0, 2), once.spills.size]).toEqual([1, null, 0, 1, 0]);
    const self = sheet({ A1: '=IF(INDIRECT("A1")=1,SEQUENCE(3),0)' }).s;
    expect([shows(self, 'A1'), self.value(1, 0), self.value(2, 0), self.spills.size]).toEqual([['#CIRC!'], null, null, 0]);
  });

  it('keep an array made wider than the sheet whole', () => {
    expect(answer('=COLUMNS(SEQUENCE(1,20000)+1)')).toBe(20000);
    expect(answer('=SUM(SEQUENCE(1,20000)*1)')).toBe(200010000);
    expect(answer('=COLUMNS(SEQUENCE(1,20000)+2:2)')).toBe(20000);
    expect(answer('=SUMPRODUCT(--(A:A="x"))', { A1: 'x', A3: 'x' })).toBe(2);
  });

  it('refuse an array or a text too large to make', () => {
    const many = Array.from({ length: 50 }, () => 'SEQUENCE(1,1000,1,0)').join(',');
    expect(answer(`=ROWS(CHOOSEROWS(SEQUENCE(1,1000),${many}))`)).toBe('#NUM!');
    expect(answer(`=COLUMNS(CHOOSECOLS(SEQUENCE(1000),${many}))`)).toBe('#NUM!');
    expect(answer('=ROWS(CHOOSEROWS(SEQUENCE(5,2),1,-1,1))')).toBe(3);
    expect(answer('=LEN(SUBSTITUTE(TEXTJOIN("",TRUE,SEQUENCE(1000,1,1,0)),"1",TEXTJOIN("",TRUE,SEQUENCE(100,1,2,0))))')).toBe('#VALUE!');
    expect(answer('=LEN(SUBSTITUTE(TEXTJOIN("",TRUE,SEQUENCE(32767,1,1,0)),"1",TEXTJOIN("",TRUE,SEQUENCE(32767,1,2,0)),2))')).toBe('#VALUE!');
    expect(answer('=LEN(REPLACE(TEXTJOIN("",TRUE,SEQUENCE(20000,1,1,0)),1,1,TEXTJOIN("",TRUE,SEQUENCE(20000,1,2,0))))')).toBe('#VALUE!');
    expect(answer('=LEN(SUBSTITUTE(TEXTJOIN("",TRUE,SEQUENCE(32767,1,1,0)),"1","2"))')).toBe(32767);
  });

  it('read a complex number only with a sign between its two parts', () => {
    expect(readComplex('1.52.5i')).toBeNull();
    // (digits apart are not one number)
    expect((['3 4i', '1 2', '3 + 4i', ' 2 i '] as Value[]).map(readComplex)).toEqual([null, null, [3, 4], [0, 2]]);
    expect((['3+4i', '-2.5j', 'i', '-i', '2-i', '1e3+2e-1i', '.5i'] as Value[]).map(readComplex)).toEqual([[3, 4], [0, -2.5], [0, 1], [0, -1], [2, -1], [1000, 0.2], [0, 0.5]]);
  });

  it('give t and F with very many degrees of freedom', () => {
    // t with more and more degrees of freedom becomes the normal distribution: Φ(1) = 0.841344746, z(0.975) = 1.959963985
    // (NIST/SEMATECH e-Handbook of Statistical Methods, 1.3.6.7.1 and 1.3.6.7.2)
    expect(stats.tCdf(1, 1e10)).toBeCloseTo(0.841344746, 9);
    expect(stats.tInv(0.975, 1e10)).toBeCloseTo(1.959963985, 8);
    expect(stats.tPdf(1, 1e10)).toBeCloseTo(Math.exp(-0.5) / Math.sqrt(2 * Math.PI), 9);
    // F with both the same is as likely above 1 as below it
    expect(stats.fTail(1, 1e9, 1e9)).toBeCloseTo(0.5, 9);
    // F with 10 and more and more is χ² of 10 over 10: 18.307 (the same handbook, 1.3.6.7.4) at 0.05
    expect(stats.fInvTail(0.05, 10, 1e10)).toBeCloseTo(1.8307, 4);
    // (and of 20 over 20: 31.410, however many the second has)
    for (const many of [1e12, 1e14, 1e16, 1e20]) { expect(stats.fTail(1.5705, 20, many), `${many}`).toBeCloseTo(0.05, 4); expect(stats.fCdf(1 / 1.5705, many, 20), `${many}`).toBeCloseTo(0.05, 4); }
    // (so many that no more steps help, and that their product is no number: still a chance, and half on each side)
    for (const many of [1e18, 1e20, 1e160]) {
      expect(stats.fTail(1, many, many), `${many}`).toBeCloseTo(0.5, 6);
      expect(stats.fTail(1.5, many, many)).toBe(0);
      expect(stats.fTail(0.5, many, many)).toBe(1);
      expect(stats.fPdf(1, many, many) / Math.sqrt(many / (8 * Math.PI)), `${many}`).toBeCloseTo(1, 6);
    }
    // no source needed: F of n and n has ln F next to normal with a spread of 2/√n, so one spread up is Φ(−1), 0.158655
    expect(stats.fTail(1 + 2e-9, 1e18, 1e18)).toBeCloseTo(0.158655, 5);
    // (and with few: t(0.975, 10) = 2.228, F(0.05; 5, 10) = 3.326, the same handbook, 1.3.6.7.2 and 1.3.6.7.3)
    expect(stats.tInv(0.975, 10)).toBeCloseTo(2.228, 3);
    expect(stats.fInvTail(0.05, 5, 10)).toBeCloseTo(3.326, 3);
    // far out, F(f; 30, 30) is f^15 / (15 B(15, 15)), with B(15, 15) = 14! 14! / 29! (DLMF 8.17.7 and 5.12.1)
    const f = (n: number): number => (n ? n * f(n - 1) : 1), first = (x: number): number => (x ** 15 * f(29)) / (15 * f(14) ** 2);
    for (const x of [1e-14, 1e-17]) { expect(stats.fCdf(x, 30, 30) / first(x)).toBeCloseTo(1, 10); expect(stats.fTail(1 / x, 30, 30) / first(x)).toBeCloseTo(1, 10); }
  });

  it('take T for tritium in the isotope functions', () => {
    // 2 × 3.0160492779 + 15.9949146196 (AME2020, as NIST lists the masses), less an electron, 0.0005485799
    expect(answer('=ISOMZ("T2O","[M]+",0)')).toBeCloseTo(22.0264646, 6);
    expect(answer('=ISOMZ("CT4","[M]+",0)')).toBeCloseTo(12 + 4 * 3.0160492779 - 0.0005485799, 6);
  });
});

describe('an Excel file', () => {
  it('marks formulas that read row numbers of a block, or turn one, as dynamic arrays', async () => {
    expect(['=SUM(ROW(A1:A5))', '=MAX(COLUMN(A1:C1))', '=SUM(TRANSPOSE(A1:B2))'].map(needsDynamic)).toEqual([true, true, true]);
    expect(['=SUM(ROW(INDIRECT("1:5")))', '=SUM(ROW(OFFSET(A1,0,0,5,1)))', '=INDEX(A:A,ROW(OFFSET(A1,2,0)))'].map(needsDynamic)).toEqual([true, true, false]);
    // (and with something done to the numbers first)
    expect(['=SUM(ROW(INDIRECT("1:5"))*1)', '=SUM(-TRANSPOSE(INDIRECT("A1:B2")))', '=SUM(ABS(COLUMN(OFFSET(A1,0,0,1,3))))', '=INDEX(A:A,ROW(OFFSET(A1,2,0))+1)', '=INDEX(A:A,SUM(ROW(INDIRECT("1:3"))*1))'].map(needsDynamic)).toEqual([true, true, true, false, true]);
    // (the cells a sum goes over, where INDEX is asked for more than one; where one cell is asked for, it is one number)
    expect(['=SUM(INDEX(A1:A10,ROW(INDIRECT("1:5"))))', '=SUM(INDEX(A1:C3,1,COLUMN(OFFSET(A1,0,0,1,3)))*2)', '=SUM(IF(TRUE,INDEX(A1:A10,ROW(INDIRECT("1:5"))+1)))', '=IF(TRUE,INDEX(A:A,ROW(OFFSET(A1,2,0))))', '=ABS(INDEX(A:A,ROW(INDIRECT("A5"))))'].map(needsDynamic)).toEqual([true, true, true, false, false]);
    expect(['=SUM(ROW(A1))', '=ROW()', '=SUM(ROWS(A1:A5))'].map(needsDynamic)).toEqual([false, false, false]);
    expect(part(await saved(sheet({ B1: '=SUM(ROW(A1:A5))' }).wb), 'xl/worksheets/sheet1.xml')).toMatch(/<c r="B1"[^>]* cm="1"/);
  });

  it('with a damaged custom view opens with the rest of it', async () => {
    const { wb } = sheet({ A1: 'x' });
    wb.edit('Page Setup', () => wb.sheet.setPageSetup({ paper: 'a4', scale: 80, fit: { wide: 1, tall: 0 }, paperOwn: { width: '210mm', height: '297mm' }, centerH: true }));
    wb.edit('Add View', () => wb.setCustomViews([captureView(wb, 'Print', { printSettings: true, hiddenAndFilters: true })]));
    const file = await saved(wb), ITEM = 'customXml/item1.xml';
    expect((await readXlsx(file, PICTURES)).book.customViews[0].sheets[0].pageSetup).toMatchObject({ paper: 'a4', scale: 80 });
    for (const [was, is] of [['a4', 'zz9'], ['"scale":80', '"scale":-4'], ['"hiddenRows":[]', '"hiddenRows":7'], ['"width":"210mm"', '"width":210'], ['"wide":1', '"wide":1.5'], ['"centerH":true', '"centerH":{}'],
      ['"view":null', '"view":{"layout":"x"}'], ['"filter":null', '"filter":{"range":{"r1":0,"c1":0,"r2":2,"c2":0},"conditions":{"0":{"kind":"values","allowed":7}}}']]) {
      const bad = changed(file, ITEM, (t) => t.replaceAll('&quot;', '"').replaceAll(was, is));
      expect(bad).not.toEqual(file);
      const got = (await readXlsx(bad, PICTURES)).book.customViews;
      expect(got.map((v) => v.name)).toEqual(['Print']);
      expect(got[0].sheets[0]).toMatchObject({ hiddenRows: [] });
      expect(got[0].sheets[0].pageSetup).toBeUndefined();
    }
  });

  it('counting from 1904 keeps limits on times of day beside dates', async () => {
    const limitOf = async (value: number, dayFirst: boolean) => {
      const wb = new Workbook(), s = wb.sheet;
      wb.date1904 = true;
      wb.edit('Typing', () => {
        const [day, time] = dayFirst ? [0, 1] : [1, 0];
        s.setInput(day, 0, '45000'); s.setInput(time, 0, '0.25');
        s.patchStyle({ r1: day, c1: 0, r2: day, c2: 0 }, { numFmt: 'm/d/yyyy' });
        s.patchStyle({ r1: time, c1: 0, r2: time, c2: 0 }, { numFmt: 'h:mm' });
        s.setCondFormats([{ id: 1, ranges: [{ r1: 0, c1: 0, r2: 1, c2: 0 }], rule: { kind: 'cells', op: 'gt', value, look: { fill: '#ffff00' } } }] as never);
      });
      const xml = part(await saved(wb), 'xl/worksheets/sheet1.xml');
      return /<conditionalFormatting.*?<formula>([^<]*)<\/formula>/s.exec(xml)?.[1];
    };
    expect(await limitOf(0.5, true)).toBe('0.5');
    // (a day is one whichever comes first: 1462 days between the two counts, ECMA-376 part 1, 18.17.4.1)
    for (const dayFirst of [true, false]) expect(await limitOf(100, dayFirst), String(dayFirst)).toBe('-1362');
  });
});

describe('the look of cells', () => {
  it('raises the whole charge of an ion written with no space', () => {
    const look = (t: string) => chemPieces(t).map((p) => (p.pos === 'sub' ? '_' : p.pos === 'sup' ? '^' : '') + p.text).join('');
    // no source needed: how the charge of an ion is written
    expect(['Ca2+', 'Fe3+', 'SO42-', 'PO43-', 'Cr2O72-', 'S2O32-'].map(look)).toEqual(['Ca^2+', 'Fe^3+', 'SO_4^2-', 'PO_4^3-', 'Cr_2O_7^2-', 'S_2O_3^2-']);
    expect(['Zr4+', 'Nd3+', 'Cr6+', 'Mn7+', 'AsO43-'].map(look)).toEqual(['Zr^4+', 'Nd^3+', 'Cr^6+', 'Mn^7+', 'AsO_4^3-']);
    expect(['NH4+', 'NO3-', 'C8H11N4O2+', 'C4H12N2 2+'].map(look)).toEqual(['NH_4^+', 'NO_3^-', 'C_8H_11N_4O_2^+', 'C_4H_12N_2^ 2+']);
  });

  it('of a block over many formatted rows and columns is set at once', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Format', () => {
      for (let r = 0; r < 2000; r += 2) s.patchStyle({ r1: r, c1: 0, r2: r, c2: MAX_COLS - 1 }, { fill: r % 4 ? '#ff0000' : '#00ff00' });
      for (let c = 0; c < 100; c += 2) s.patchStyle({ r1: 0, c1: c, r2: MAX_ROWS - 1, c2: c }, { bold: true });
    });
    expect(took(() => wb.edit('Italic', () => s.patchStyle({ r1: 1, c1: 1, r2: 1999, c2: 99 }, { italic: true })))).toBeLessThan(2000);
    expect([[1, 1], [2, 2], [3, 4], [4, 3], [0, 0]].map(([r, c]) => { const { italic, bold, fill } = s.styleAt(r, c) ?? {}; return [!!italic, !!bold, fill]; }))
      .toEqual([[true, false, undefined], [true, true, '#ff0000'], [true, true, undefined], [true, false, '#00ff00'], [false, true, '#00ff00']]);
  }, 60_000);
});

describe('Get Data', () => {
  it('reads a number with a percent unit as that percentage', () => {
    expect(['5 mol%', '95% ee', '12%', '12'].map((v) => convert(v, 'percent'))).toEqual([0.05, 0.95, 0.12, 0.12]);
    expect(isError(convert('25 mg', 'percent'))).toBe(true);
    expect(convert('95% ee', 'number')).toBe(95);
  });
});

describe('Solver', () => {
  const problem = (p: Partial<Problem>): Problem => ({ n: 1, x0: [0], lower: [0], upper: [10], integer: [true], allDifferent: [], limits: [], evaluate: () => ({ f: 0, g: [] }),
    precision: 1e-6, intTolerance: 0, convergence: 1e-4, deadline: Date.now() + 20_000, maxEvaluations: 20_000, population: 20, seed: 3, ...p });

  it('says so when no values it tried give the objective a number', () => {
    // (only the start gives one, and it breaks the limit)
    const got = solve(problem({ integer: [false], limits: [{ rel: '>=' } as Problem['limits'][number]], evaluate: ([x]) => ({ f: x === 0 ? 1 : NaN, g: [x - 1] }) }), 'evolutionary');
    expect(got.status).toBe('error');
  });

  it('keeps the best whole-number answer it has found', () => {
    // GRG's answers near whole numbers are worked out again for the rounded values, where this objective is worse, and worse still at some of them
    const seen: number[] = [];
    const evaluate = ([x, y]: number[]) => {
      const whole = Number.isInteger(x) && Number.isInteger(y);
      const f = (x - 2.4) ** 2 + (y - 3.4) ** 2 + (whole ? (x === 2 && y === 3 ? 5 : 50) : 0);
      if (whole && x >= 0 && y >= 0) seen.push(f);
      return { f, g: [] };
    };
    const got = solve(problem({ n: 2, x0: [7, 7], lower: [0, 0], upper: [10, 10], integer: [true, true], evaluate }), 'grg');
    expect(got.f).toBeLessThanOrEqual(Math.min(...seen) + 1e-9);
  });

  it('stopped before any whole-number answer says that, not that there is none', () => {
    // 2x + 2y = 2z + 1 has no whole-number answer, which takes longer to show than it is given
    const got = solve(problem({ n: 3, x0: [0, 0, 0], lower: [0, 0, 0], upper: [1e6, 1e6, 1e6], integer: [true, true, true], limits: [{ rel: '=' } as Problem['limits'][number]],
      evaluate: ([x, y, z]) => ({ f: x + y + z, g: [2 * x + 2 * y - 2 * z - 1] }) }), 'simplex');
    expect(got.status).toBe('limit');
    expect(got.message).toBeTruthy();
  });
});

describe('the Data tab', () => {
  it('finds the cells with an error an advanced filter asks for, not every row', () => {
    const { s } = sheet({ A1: 'Yield', A2: '5', A3: '=1/0', A4: '7', C1: 'Yield', C2: '=1/0' });
    const list = { r1: 0, c1: 0, r2: 3, c2: 0 }, criteria = { r1: 0, c1: 2, r2: 1, c2: 2 };
    expect(advancedRows(s, { list, criteria })).toEqual([2]);
  });

  it('selects the blanks and differences of a sheet with one cell far out at once', () => {
    const { wb, s } = sheet({ A1: 'a', B1: 'a', C1: 'b', A3: 'x' });
    wb.edit('Typing', () => s.setInput(999, 5999, 'far'));
    const all = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, A1 = { r: 0, c: 0 };
    let blanks: ReturnType<typeof goToSpecial> = null, rows: typeof blanks = null, cols: typeof blanks = null;
    expect(took(() => { blanks = goToSpecial(s, all, A1, { kind: 'blanks' }); })).toBeLessThan(1000);
    expect(blanks).toEqual([
      { r1: 0, c1: 3, r2: 0, c2: 5999 }, { r1: 1, c1: 0, r2: 1, c2: 5999 }, { r1: 2, c1: 1, r2: 2, c2: 5999 },
      { r1: 3, c1: 0, r2: 998, c2: 5999 }, { r1: 999, c1: 0, r2: 999, c2: 5998 },
    ]);
    expect(took(() => { rows = goToSpecial(s, all, A1, { kind: 'rowdiff' }); cols = goToSpecial(s, all, A1, { kind: 'coldiff' }); })).toBeLessThan(1000);
    expect(rows).toEqual([{ r1: 0, c1: 2, r2: 0, c2: 5999 }, { r1: 2, c1: 1, r2: 2, c2: 5999 }, { r1: 999, c1: 5999, r2: 999, c2: 5999 }]);
    expect(cols).toEqual([{ r1: 1, c1: 0, r2: 999, c2: 2 }, { r1: 999, c1: 5999, r2: 999, c2: 5999 }]);
    // (and with thousands of merged cells, each a block of its own by its first cell)
    const many = sheet({}), rows3 = 6000;
    many.wb.edit('Merge', () => { for (let r = 0; r < rows3; r++) many.s.setInput(r, 0, 'a'); many.s.setInput(rows3 - 1, 40, 'far'); many.s.setMerges(Array.from({ length: rows3 }, (_, r) => ({ r1: r, c1: 1, r2: r, c2: 2 }))); });
    expect(took(() => { blanks = goToSpecial(many.s, all, A1, { kind: 'blanks' }); })).toBeLessThan(1500);
    expect(blanks).toHaveLength(rows3 + 2);
    expect(blanks).toContainEqual({ r1: 0, c1: 3, r2: rows3 - 2, c2: 40 });
  }, 60_000);

  it('circles invalid data at once on a sheet with one cell far out', () => {
    const { wb, s } = sheet({ A1: '5', B2: '50' });
    wb.edit('Typing', () => { s.setInput(4999, 3999, '70'); s.setValidations([{ ranges: [{ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }], kind: 'whole', op: 'between', value1: '1', value2: '10' } as Sheet['validations'][number]]); });
    let got: ReturnType<typeof invalidCells> = [];
    expect(took(() => { got = invalidCells(s, wb.validationHost(s)); })).toBeLessThan(500);
    expect(got).toEqual([{ row: 1, col: 1 }, { row: 4999, col: 3999 }]);
  }, 60_000);

  it('removes no duplicates past a merged cell that would hide rows', () => {
    const { wb, s } = sheet({ A1: 'a', A2: 'a', A3: 'b', A4: 'c', A5: 'd' });
    wb.edit('Merge', () => s.merge({ r1: 2, c1: 0, r2: 2, c2: 1 }));
    let got: ReturnType<typeof removeDuplicates> | undefined;
    wb.edit('Remove Duplicates', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 4, c2: 1 }, [0], false); });
    expect(got).toMatchObject({ removed: 0, kept: 5, merged: { r1: 2, c1: 0, r2: 2, c2: 1 } });
    expect(shows(s, 'A1', 'A2', 'A3', 'A4', 'A5')).toEqual(['a', 'a', 'b', 'c', 'd']);
    // (one above the first repeated row is in nobody's way)
    wb.edit('Merge', () => { s.setMerges([{ r1: 0, c1: 0, r2: 0, c2: 1 }]); });
    wb.edit('Remove Duplicates', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 4, c2: 1 }, [0], false); });
    expect(got).toMatchObject({ removed: 1, kept: 4 });
    // (nor are rows all merged alike)
    const alike = sheet({ A1: 'a', B1: 'x', A2: 'a', B2: 'x', A3: 'b', B3: 'y' });
    alike.wb.edit('Merge', () => alike.s.setMerges([0, 1, 2].map((r) => ({ r1: r, c1: 1, r2: r, c2: 2 }))));
    alike.wb.edit('Remove Duplicates', () => { got = removeDuplicates(alike.s, { r1: 0, c1: 0, r2: 2, c2: 2 }, [0, 1], false); });
    expect(got).toMatchObject({ removed: 1, kept: 2 });
    expect(shows(alike.s, 'A1', 'A2', 'B2')).toEqual(['a', 'b', 'y']);
    // (but merged with a cell beside what is selected they are)
    const cut = sheet({ A1: 'a', B1: 'x', A2: 'a', B2: 'x', A3: 'b', B3: 'y' });
    cut.wb.edit('Merge', () => cut.s.setMerges([0, 1, 2].map((r) => ({ r1: r, c1: 1, r2: r, c2: 2 }))));
    cut.wb.edit('Remove Duplicates', () => { got = removeDuplicates(cut.s, { r1: 0, c1: 0, r2: 2, c2: 1 }, [0, 1], false); });
    expect(got).toMatchObject({ removed: 0, merged: { r1: 1, c1: 1 } });
    expect(shows(cut.s, 'A1', 'A2', 'A3')).toEqual(['a', 'a', 'b']);
  });

  it('leaves old subtotals where there is nothing else to total', () => {
    const { wb, s } = sheet({ A1: 'Metal', B1: 'Yield', A2: 'Pd', B2: '5' });
    const o = { by: 0, fn: 9, cols: [1], replace: true, pageBreaks: false, above: false };
    let table = { r1: 0, c1: 0, r2: 1, c2: 1 };
    wb.edit('Subtotal', () => { table = outline.addSubtotals(s, table, o) as typeof table; });
    wb.edit('Delete', () => s.deleteRows(1, 1));
    const before = s.cells.size;
    let said: unknown;
    wb.edit('Subtotal', () => { said = outline.addSubtotals(s, { ...table, r2: table.r2 - 1 }, o); });
    expect([typeof said, s.cells.size]).toEqual(['string', before]);
  });

  it('opens a folded group that starts at row 1 with its summary above', () => {
    const { wb, s } = sheet({ A1: '1', A2: '2', A3: '3', A4: '4' });
    wb.edit('Group', () => { for (let r = 0; r < 3; r++) s.setRowLevel(r, 1); s.setOutline({ summaryAbove: true }); });
    const g = outline.outlineGroups(s, 'row')[0];
    expect(outline.groupAtButton(s, 'row', 0, 1)).toMatchObject({ from: 0, to: 2 });
    wb.edit('Hide Detail', () => outline.setCollapsed(s, 'row', g, true));
    // (row 4 is the first that shows, where the button is drawn)
    expect(outline.groupAtButton(s, 'row', 3, 1)).toMatchObject({ from: 0, to: 2, collapsed: true });
    expect(outline.groupAtButton(s, 'row', 4, 1)).toBeUndefined();
    // (an open group with its own button on that row is the one clicked)
    wb.edit('Group', () => { for (let r = 4; r < 7; r++) s.setRowLevel(r, 1); });
    expect(outline.groupAtButton(s, 'row', 3, 1)).toMatchObject({ from: 4, to: 6 });
    wb.edit('Hide Detail', () => outline.setCollapsed(s, 'row', outline.groupAtButton(s, 'row', 3, 1)!, true));
    expect(outline.groupAtButton(s, 'row', 3, 1)).toMatchObject({ from: 0, to: 2 });
  });
});

describe('a chart of cells of several sheets', () => {
  it('doesn\'t read another sheet\'s cells for a sheet with nothing kept', () => {
    const b = newChartBox('line'), series = ['=Sheet1!$A$1:$A$2', '=Sheet2!$A$1:$A$2', '=Sheet1!$XFD$1048575:$XFD$1048576'].map((y) => ({ ...b.chart.series[0], name: undefined, x: undefined, y }));
    const box = boxFromCaches({ ...b.chart, series } as Chart, [{ ref: 'Sheet1!$A$1:$A$2', values: ['1', '2'] }, { ref: 'Sheet2!$A$1:$A$2', values: [] }, { ref: 'Sheet1!$XFD$1048575:$XFD$1048576', values: ['8', '9'] }]);
    const ys = box.chart.series.map((x) => x.y);
    expect(new Set(ys).size).toBe(3);
    expect(box.cells.flat().filter(Boolean)).toEqual(['1', '2', '8', '9']);
  });
});
