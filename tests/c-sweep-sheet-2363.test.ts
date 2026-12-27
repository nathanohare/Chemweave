// @vitest-environment jsdom
//
// Mediums of coordinators #2363: a unit typed in a filter's test, COUNTIF and SUMIF on arrays worked out from whole columns and
// rows, Highlight Cells rules on the text "TRUE", rules on several ranges that read another sheet, and Ctrl+Enter from a date.
// (no source needed: every expected value is counted from the test's own cells; the sheet has 1,048,576 rows and 16,384 columns)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Workbook, type CompareOp } from '../src/sheet/workbook';
import { filterValue } from '../src/sheet/filter-value';
import { newCondFormat, passesOp } from '../src/sheet/conditional';
import { CONDITIONAL, VALIDATION, adjustRuleElsewhere, changeOf, onRanges } from '../src/sheet/rule-moves';
import type { Value } from '../src/sheet/values';
import { parseRange } from '../src/sheet/refs';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (t: string) => parseRange(t)!;
const NO_PICTURES: XlsxPictures = { async picture() { return null; } };

describe('a filter on a column with a unit', () => {
  const book = (cells: string[]) => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { s.setInput(0, 0, 'x'); cells.forEach((t, i) => s.typeInput(i + 1, 0, t)); });
    const rows = { r1: 1, r2: cells.length };
    return { s, rows, pass: (op: CompareOp, text: string) => cells.filter((_, i) => s.passes(i + 1, 0, { kind: 'compare', op, value: filterValue(s, rows, 0, text) })) };
  };
  it('compares in that unit, whichever unit is typed', () => {
    const t = book(['1 h', '5 h', '10 h']);
    expect(t.pass('<', '30 min')).toEqual([]);
    expect(t.pass('<=', '300 min')).toEqual(['1 h', '5 h']);
    expect(t.pass('>', '5 h')).toEqual(['10 h']);
    expect(t.pass('>', '5')).toEqual(['10 h']);
    const v = book(['5 mL', '0.5 mL']);
    expect(v.pass('=', '5 uL')).toEqual([]);
    expect(v.pass('=', '500 uL')).toEqual(['0.5 mL']);
    expect(v.pass('<', '0.001 L')).toEqual(['0.5 mL']);
  });
  it('or in the unit of its heading, or of the first number that has one', () => {
    const wb = new Workbook(['S']), s = wb.sheet, rows = { r1: 1, r2: 3 };
    wb.edit('Fill', () => { for (const [c, col] of [['Time (h)', '1', '5', '10'], ['Yield (%)', '40', '60', '80'], ['x', '0', '1 h', '5 h'], ['Mass', '1', '2', '3']].entries()) col.forEach((t, r) => s.typeInput(r, c, t)); s.patchStyle(R('D2:D4'), { numFmt: '0" kg"' }); });
    expect([[0, '30 min'], [0, '300 min'], [1, '50%'], [2, '30 min'], [3, '2 kg'], [0, '5 mL']].map(([c, t]) => filterValue(s, rows, c as number, t as string))).toEqual([0.5, 5, 50, 0.5, 2, '5 mL']);
    expect(filterValue(s, rows, 0, '2*')).toBe('2*');
  });
  it('and finds nothing for a unit the column can\'t be in', () => {
    const t = book(['1 h', '5 h', '10 h']);
    for (const op of ['<', '>', '='] as const) expect(t.pass(op, '5 mL'), op).toEqual([]);
  });
});

describe('COUNTIF and SUMIF on an array worked out from whole rows or columns', () => {
  const ROWS = 1048576, COLS = 16384;
  const value = (f: string) => {
    const wb = new Workbook(['S', 'T']), s = wb.sheet;
    wb.edit('Fill', () => { s.setInput(0, 0, 'x'); s.setInput(0, 1, 'y'); wb.sheets[1].setInput(0, 0, f); });
    return wb.sheets[1].value(0, 0);
  };
  it.each([
    ['=COUNTIF(S!A1:XFD1="",TRUE)', COLS - 2], ['=COUNTIF(S!A1:XFD1="x",FALSE)', COLS - 1], ['=COUNTIFS(S!A1:XFD1="",TRUE,S!A2:XFD2,"")', COLS - 2],
    ['=COUNTIF(S!A:A="",TRUE)', ROWS - 1], ['=COUNTIF(S!A:B=S!C:D,TRUE)', 2 * ROWS - 2], ['=SUMIF(S!C:C,"",S!C:C+1)', ROWS],
    ['=SUMIFS(S!C:C+2,S!A:A,"")', 2 * (ROWS - 1)], ['=AVERAGEIF(S!C:C,"",S!C:C+3)', 3], ['=MAXIFS(S!C:C+4,S!A:A,"")', 4],
    // (cells alone, as before)
    ['=COUNTIF(S!A:A,"")', ROWS - 1], ['=COUNTIF(S!A1:XFD1,"x")', 1], ['=SUMIF(S!A:A,"",S!B:B)', 0],
  ] as const)('%s counts the cells past the ones in use too', (f, want) => { expect(value(f)).toBe(want); });
});

describe('a Highlight Cells rule on the text "TRUE" in an Excel file', () => {
  const FILL = { fill: '#ffc7ce' };
  /** A file whose cells A1 (TRUE), A2 (the text TRUE) and A3 (other text) have a rule, its operand written as `formula`. */
  const file = async (formula: string, op = 'equal') => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { s.setInput(0, 0, 'TRUE'); s.setInput(1, 0, "'TRUE"); s.setInput(2, 0, 'no'); s.setCondFormats([newCondFormat([R('A1:A3')], { kind: 'cells', op: 'eq', value: 'q', look: FILL })]); });
    const files = unzipSync(await writeXlsx(wb, NO_PICTURES)), at = 'xl/worksheets/sheet1.xml', x = strFromU8(files[at]);
    const now = x.replace(/operator="equal"/, `operator="${op}"`).replace(/<formula>[^<]*<\/formula>/, `<formula>${formula}</formula>`);
    expect(now).not.toBe(x);
    return zipSync({ ...files, [at]: strToU8(now) });
  };
  const marked = (wb: Workbook) => [0, 1, 2].filter((r) => wb.sheet.condLook(r, 0)?.fill);
  it('marks the text, not the value TRUE, before and after a save', async () => {
    const { book } = await readXlsx(await file('"TRUE"'));
    expect(marked(book)).toEqual([1]);
    const saved = await writeXlsx(book, NO_PICTURES);
    expect(marked((await readXlsx(saved)).book)).toEqual([1]);
    expect(strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml'])).toMatch(/<formula>[^<]*(?:"|&quot;)TRUE(?:"|&quot;)/);
    expect(marked((await readXlsx(await file('"true"', 'notEqual'))).book)).toEqual([0, 2]);
  });
  it('and TRUE is after every text, as one of two limits too', () => {
    const at = (v: Value) => (['between', 'notBetween'] as const).map((op) => passesOp(v, op, 'TRUE', 'zebra'));
    expect([true, false, 'zebra', 'zz', 'abc', 5].map((v) => at(v)[0])).toEqual([true, true, true, true, false, false]);
    expect(at('abc')[1]).toBe(true);
  });
  it('and one on TRUE still marks the value', async () => {
    const { book } = await readXlsx(await file('TRUE'));
    expect(marked(book)).toEqual([0]);
    expect(book.sheet.condFormats[0].rule).toMatchObject({ kind: 'cells', value: 'TRUE' });
  });
});

describe('a rule on several ranges that reads another sheet', () => {
  const gone = changeOf({ sheet: 'Sheet1', axis: 'row', at: 2, count: -1 } as never);
  /** The formula a rule has for the cell at (row, col). */
  const at = (kind: typeof CONDITIONAL | typeof VALIDATION, rules: { ranges: ReturnType<typeof R>[] }[], row: number, col: number) => {
    const rule = rules.find((x) => x.ranges.some((r) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2))!;
    const one = onRanges(kind as never, rule as never, [{ r1: row, c1: col, r2: row, c2: col }]) as unknown as { rule?: { formula: string }; value1?: string };
    return one.rule?.formula ?? one.value1;
  };
  it('reads the same cells after a row is taken out there', () => {
    const cf = newCondFormat([R('B1'), R('A3')], { kind: 'formula', formula: '=SUM(Sheet1!A1:A5)>0', look: { fill: '#ffc7ce' } });
    expect(at(CONDITIONAL, [cf], 0, 1)).toBe('=SUM(Sheet1!B1:B5)>0');
    const after = adjustRuleElsewhere(CONDITIONAL, cf, 'Sheet2', gone);
    expect(at(CONDITIONAL, after, 0, 1)).toBe('=SUM(Sheet1!B1:B4)>0');
    expect(at(CONDITIONAL, after, 2, 0)).toBe('=SUM(Sheet1!A3:A6)>0');
  });
  it('and so does Data Validation, whose first range counts', () => {
    const v = { id: 1, ranges: [R('A4'), R('A1')], kind: 'custom', value1: '=SUM(Sheet1!$A$1:A5)>0' } as never;
    expect(at(VALIDATION, [v], 0, 0)).toBe('=SUM(Sheet1!$A$1:A2)>0');
    const after = adjustRuleElsewhere(VALIDATION, v, 'Sheet2', changeOf({ sheet: 'Sheet1', axis: 'row', at: 1, count: -1 } as never));
    expect([at(VALIDATION, after, 3, 0), at(VALIDATION, after, 0, 0)]).toEqual(['=SUM(Sheet1!$A$1:A4)>0', '=SUM(Sheet1!$A$1:A1)>0']);
  });
});

describe('Ctrl+Enter from a date left as it was', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('gives percent, text and General cells the date, not its day number', () => {
    const o = rig(['S']), s = o.wb.sheet, view = o.priv.view;
    const fmt = (a: string, numFmt: string) => s.patchStyle(R(a), { numFmt });
    o.wb.edit('Fill', () => { s.setInput(0, 0, '45659'); fmt('A1', 'yyyy-mm-dd'); fmt('B1', '0%'); fmt('C1', '@'); fmt('D1', 'General'); });
    view.select(R('A1:E1'), { r: 0, c: 0 });
    view.editCell();
    view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(s.value(0, 1)).toBe(45659);
    expect([0, 2, 3, 4].map((c) => s.shownText(0, c))).toEqual(Array(4).fill('2025-01-02'));
    expect(s.value(0, 3)).toBe(45659);
  });
  it('and a number leaves a General cell in its General format', () => {
    const o = rig(['S']), s = o.wb.sheet, view = o.priv.view;
    o.wb.edit('Fill', () => { s.setInput(0, 0, '1.5'); s.patchStyle(R('A1'), { numFmt: '0.00' }); s.patchStyle(R('B1'), { numFmt: 'General' }); });
    view.select(R('A1:C1'), { r: 0, c: 0 });
    view.editCell();
    view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect([0, 1, 2].map((c) => s.shownText(0, c))).toEqual(['1.50', '1.5', '1.5']);
  });
});
