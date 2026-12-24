// @vitest-environment jsdom
//
// Low-severity bugs of the Spreadsheet (batch 1848): formulas, formatting, notes, filters, fits, sparklines and charts.
// The numbers are made up to test the arithmetic, not data of any compound.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CellBlock, Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, type Range } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { newCondFormat } from '../src/sheet/conditional';
import { makeSparklines, moveSparklines, sparkShape, type SparklineGroup } from '../src/sheet/sparklines';
import { goToSpecial, pasteSpecial } from '../src/sheet/data-tools';
import { leastSquares } from '../src/sheet/stats';
import { autoBins, regression } from '../src/sheet/analysis-tools';
import { goalSeek } from '../src/sheet/what-if';
import { histogram } from '../src/sheet/chart-stats';
import { chartFromRange, niceTicks, type Chart } from '../src/sheet/chart';
import { newChartBox } from '../src/sheet/chart-box';
import { numAxis } from '../src/render/chart-draw';
import { cellsPicture } from '../src/render/object-picture';
import { objectSvg } from '../src/sheet/sheet-objects';
import { sheetInkOf } from '../src/sheet/sheet-ink';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });

/** A workbook of one sheet with these cells typed. */
function sheetOf(cells: string[][]) {
  const wb = new Workbook(['Sheet1']);
  const s = wb.sheet;
  wb.edit('Fill', () => cells.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })));
  return { wb, s };
}
/** What a formula gives beside these cells (it is put in Z1). */
function worked(formula: string, cells: string[][] = []) {
  const { wb, s } = sheetOf(cells);
  wb.edit('Formula', () => s.setInput(0, 25, formula));
  const v = s.value(0, 25);
  return isError(v) ? v.code : v;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Spreadsheet formulas', () => {
  it('a block past the cells in use reads as one empty cell, and takes no room among the blocks kept', () => {
    const { wb, s } = sheetOf([['1']]);
    const block = (wb as unknown as { hostFor(x: unknown): { block(sheet: undefined, r: Range): unknown[][] } }).hostFor(s).block;
    // (asked for twice: a block is kept from the second time)
    for (let i = 0; i < 3; i++) expect(block(undefined, R(50, 5, 5000, 9))).toEqual([[null]]);
    for (let i = 0; i < 3; i++) expect(block(undefined, R(0, 5, 5000, 9))).toEqual([[null]]);
    expect(worked('=SUM(F60:J5000)+COUNT(F60:J5000)', [['1']])).toBe(0);
  });
  it('a spilled range (A1#) is counted, added and averaged whole', () => {
    const cells = [['=SEQUENCE(4)']];
    expect(worked('=COUNTIF(A1#,">1")', cells)).toBe(3);
    expect(worked('=SUMIF(A1#,">1")', cells)).toBe(9);
    expect(worked('=AVERAGEIF(A1#,">1")', cells)).toBe(3);
    expect(worked('=SUBTOTAL(9,A1#)', cells)).toBe(10);
  });
  it('A1# of a cell that spills nothing is #REF! to a function that takes a range, as it is alone', () => {
    const alone = worked('=B1#', [['', '5']]);
    expect(alone).toBe('#REF!');
    expect(worked('=COUNTIF(B1#,">0")', [['', '5']])).toBe(alone);
    expect(worked('=MW(B1#)', [['', 'CCO']])).toBe(alone);
    expect(worked('=DUPLICATE(B1#,B:B)', [['', 'CCO']])).toBe(alone);
    for (const f of ['COUNTIFS(B1#,">0")', 'SUMIFS(A1:A1,B1#,">0")', 'SUMIFS(B1#,A1:A1,">0")', 'MAXIFS(B1#,A1:A1,">0")', 'SUMIF(A1:A1,">0",B1#)']) expect(worked(`=${f}`, [['1', '5']]), f).toBe(alone);
    // (one cell that holds an error is still a range of one cell)
    const err = [['=NA()', '-1', '5']];
    for (const f of ['COUNTIFS(A1,">0")', 'SUMIFS(A1,B1,">0")', 'SUMIFS(C1,A1,">0")', 'COUNTIFS(INDIRECT("A1"),">0")']) expect(worked(`=${f}`, err), f).toBe(0);
  });
  it('a pattern with too many wildcards is an error that IFERROR and ISERROR can test', () => {
    const cells = [['aaa', '1', 'a*'.repeat(300)]];
    for (const f of ['COUNTIF(A1:A1,C1)', 'SUMIF(A1:A1,C1,B1:B1)', 'SEARCH(C1,A1)', 'MATCH(C1,A1:A1,0)']) {
      expect(worked(`=${f}`, cells), f).toBe('#VALUE!');
      expect(worked(`=IFERROR(${f},"none")`, cells), f).toBe('none');
      expect(worked(`=ISERROR(${f})`, cells), f).toBe(true);
    }
  });
  it('a sum of a column past the largest number is the same error as the sum of its cells', () => {
    const cells = [['1E308'], ['1E308'], ['1E308']];
    expect(worked('=SUM(A1:A3)', cells)).toBe('#NUM!');
    expect(worked('=ISERROR(SUM(A1:A3))', cells)).toBe(true);
    expect(worked('=ISNUMBER(SUM(A1:A3))', cells)).toBe(false);
  });
  it('VALUE takes no sign inside brackets, which are the minus sign themselves', () => {
    expect(worked('=VALUE("(5)")')).toBe(-5);
    expect(worked('=VALUE("($5)")')).toBe(-5);
    for (const t of ['(-5)', '(+5)', '((5))', '($-5)', '(-$5)']) expect(worked(`=VALUE("${t}")`), t).toBe('#VALUE!');
  });
  it('VALUE refuses the 12-hour times that TIMEVALUE does', () => {
    expect(worked('=VALUE("12:30")')).toBeCloseTo(12.5 / 24, 12);
    expect(worked('=VALUE("12:30 AM")')).toBeCloseTo(0.5 / 24, 12);
    for (const t of ['13:00 PM', '0:30 AM']) {
      expect(worked(`=TIMEVALUE("${t}")`), t).toBe('#VALUE!');
      expect(worked(`=VALUE("${t}")`), t).toBe('#VALUE!');
    }
  });
  it('renaming a sheet renames it in a reference across sheets written without quotes', () => {
    const wb = new Workbook(['Jan', 'Feb', 'Mar', 'Sum']);
    wb.edit('Fill', () => wb.sheets[3].setInput(0, 0, '=SUM(Jan:Mar!B2)'));
    wb.edit('Rename', () => wb.sheets[0].rename('First'));
    expect(wb.sheets[3].cell(0, 0)!.input).toBe('=SUM(First:Mar!B2)');
  });
});

describe('Spreadsheet formatting and rules', () => {
  it('a fill on a whole row or column makes no cells of the empty ones, and shows in them all the same', () => {
    const { wb, s } = sheetOf([['1']]);
    wb.edit('Far', () => s.setInput(2000, 20, '2'));
    const cells = s.cells.size;
    wb.edit('Fill', () => s.patchStyle(R(0, 3, MAX_ROWS - 1, 3), { fill: '#ffff00' }));
    wb.edit('Fill', () => s.patchStyle(R(4, 0, 4, MAX_COLS - 1), { fill: '#00ff00' }));
    wb.edit('Borders', () => s.setBorders(R(0, 6, MAX_ROWS - 1, 6), 'all', 'thin'));
    // (one: where the row crosses the formatted column)
    expect(s.cells.size - cells).toBeLessThan(5);
    expect(s.styleAt(100, 3)?.fill).toBe('#ffff00');
    expect(s.styleAt(4, 10)?.fill).toBe('#00ff00');
    expect(s.styleAt(4, 3)?.fill).toBe('#00ff00');
    expect(s.styleAt(100, 6)?.borders).toMatchObject({ top: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' }, bottom: { style: 'thin' } });
    wb.edit('No Fill', () => s.patchStyle(R(0, 3, MAX_ROWS - 1, 3), { fill: undefined }));
    expect(s.styleAt(100, 3)?.fill).toBeUndefined();
  });
  it("a rule's reference follows a cell moved, past one that goes round the sheet's edge for that part of the rule", () => {
    const { wb, s } = sheetOf([['1', '', '', '7'], [], ['1', '', '', '7']]);
    wb.edit('Rule', () => s.setCondFormats([newCondFormat([R(0, 0), R(2, 0)], { kind: 'formula', formula: `=OR(A${MAX_ROWS}>0,D1>0)`, look: { fill: '#ff0000' } })]));
    wb.edit('Cut', () => s.move(R(2, 3), { row: 2, col: 5 }));
    const at = (row: number) => { const rule = s.condFormats.find((c) => c.ranges.some((r) => r.r1 === row))!.rule; return rule.kind === 'formula' ? rule.formula : ''; };
    expect(at(0)).toBe(`=OR(A${MAX_ROWS}>0,D1>0)`);
    expect(at(2)).toBe('=OR(A2>0,F3>0)');
  });
});

describe('Spreadsheet formatting and rules, beside the ones above', () => {
  it("a property column's reference follows a cell moved, past one that runs off the sheet", () => {
    const { wb, s } = sheetOf([['1', '', '1'], ['2', '', '2'], ['3', '', '3']]);
    wb.edit('Column', () => s.setColDef(1, { formula: `=N(A${MAX_ROWS})+C1`, firstRow: 0 } as never));
    wb.edit('Cut', () => s.move(R(2, 2), { row: 2, col: 5 }));
    expect(s.effectiveInput(2, 1)).toBe('=N(#REF!)+F3');
    expect(s.effectiveInput(1, 1)).toBe('=N(#REF!)+C2');
  });
  it('Sort takes the fill of a whole row with the row, its empty cells too', () => {
    const { wb, s } = sheetOf([['3', 'c', 'x'], ['2', 'b', 'y'], ['1', 'a']]);
    wb.edit('Fill', () => s.patchStyle(R(2, 0, 2, MAX_COLS - 1), { fill: '#ffff00' }));
    wb.edit('Sort', () => s.sort(R(0, 0, 2, 2), [{ col: 0 }]));
    expect(s.value(0, 0)).toBe(1);
    expect([0, 1, 2].map((c) => s.styleAt(0, c)?.fill)).toEqual(['#ffff00', '#ffff00', '#ffff00']);
  });
});

describe('Spreadsheet notes, filters and Go To Special', () => {
  const noted = () => {
    const { wb, s } = sheetOf([['1', '2']]);
    wb.edit('Note', () => { s.setNote(4, 0, { text: 'old' }); s.setNote(0, 1, { text: 'copied' }); });
    return { wb, s };
  };
  it('Paste and Paste Special ▸ All take the note there away with a cell that has none', () => {
    for (const how of ['paste', 'special'] as const) {
      const { wb, s } = noted();
      const paste = (block: CellBlock) => wb.edit('Paste', () => { if (how === 'paste') s.paste({ row: 4, col: 0 }, block); else pasteSpecial(s, { row: 4, col: 0 }, block, { what: 'all' }); });
      paste(s.copy(R(0, 0)));
      expect(s.noteAt(4, 0), how).toBeUndefined();
      wb.undo();
      expect(s.noteAt(4, 0)?.text, how).toBe('old');
      paste(s.copy(R(0, 1)));
      expect(s.noteAt(4, 0)?.text, how).toBe('copied');
    }
  });
  it('Cut and Paste does too, and values or formatting alone leave it', () => {
    const { wb, s } = noted();
    wb.edit('Paste Values', () => s.paste({ row: 4, col: 0 }, s.copy(R(0, 0)), 'values'));
    wb.edit('Paste Formatting', () => s.paste({ row: 4, col: 0 }, s.copy(R(0, 0)), 'formats'));
    expect(s.noteAt(4, 0)?.text).toBe('old');
    wb.edit('Cut', () => s.move(R(0, 0), { row: 4, col: 0 }));
    expect(s.noteAt(4, 0)).toBeUndefined();
  });
  it("Merge keeps the corner's note when a value moves there", () => {
    const { wb, s } = sheetOf([['', '1']]);
    wb.edit('Note', () => s.setNote(0, 0, { text: 'mine' }));
    wb.edit('Merge', () => s.merge(R(0, 0, 0, 2)));
    expect([s.value(0, 0), s.noteAt(0, 0)?.text]).toEqual([1, 'mine']);
  });
  it('one noted cell pasted over thousands, one at a time, does not go through every note each time', () => {
    const { wb, s } = noted();
    const block = s.copy(R(0, 1)), keys = vi.spyOn(s.notes, 'keys');
    wb.edit('Paste', () => { for (let r = 10; r < 2010; r++) s.paste({ row: r, col: 0 }, block); });
    expect(s.notes.size).toBe(2002);
    expect(keys.mock.calls.length).toBeLessThan(5);
  });
  it('a filter that compares with text lets only text through', () => {
    const { wb, s } = sheetOf([['Head'], ['500'], ['apple'], ['zinc'], ['TRUE']]);
    const passes = (op: '<' | '>' | '<=' | '>=' | '<>') => [1, 2, 3, 4].filter((r) => s.passes(r, 0, { kind: 'compare', op, value: 'm' }));
    expect(passes('<')).toEqual([2]);
    expect(passes('<=')).toEqual([2]);
    expect(passes('>')).toEqual([3]);
    expect(passes('>=')).toEqual([3]);
    expect(passes('<>')).toEqual([1, 2, 3, 4]);
  });
  it('Visible Cells leaves out a hidden column however far along the selection it is', () => {
    const { wb, s } = sheetOf([['1', '2']]);
    wb.edit('Hide', () => { s.setColHidden(400, true); s.setRowHidden(700, true); });
    expect(goToSpecial(s, R(0, 0, 999, 599), { r: 0, c: 0 }, { kind: 'visible' })).toEqual([R(0, 0, 699, 399), R(0, 401, 699, 599), R(701, 0, 999, 399), R(701, 401, 999, 599)]);
  });
  it('Blanks leaves out a cell with a picture placed in it, or a link', () => {
    const { wb, s } = sheetOf([['1', '', '', '2']]);
    wb.edit('Cells', () => { s.setCell(0, 1, { rich: { vm: 1 } }); });
    expect(goToSpecial(s, R(0, 0, 0, 3), { r: 0, c: 0 }, { kind: 'blanks' })).toEqual([R(0, 2)]);
  });
});

describe('Spreadsheet sparklines', () => {
  const group = (extra: Partial<SparklineGroup> = {}): SparklineGroup => ({ ...(makeSparklines('line', R(0, 0, 0, 3), R(0, 5)) as SparklineGroup), ...extra });
  it('one in the last column or row is gone when it is pushed off the sheet, which asks first', () => {
    const last = { ...group(), items: [{ row: MAX_ROWS - 1, col: MAX_COLS - 1, data: 'A1:D1' }] };
    expect(moveSparklines([last], 'col', 2, 1)).toEqual([]);
    expect(moveSparklines([last], 'row', 2, 1)).toEqual([]);
    const { wb, s } = sheetOf([['1']]);
    wb.edit('Sparkline', () => s.setSparklines([last]));
    expect(s.insertLosesData('col', 2, 1)).toBe(true);
    expect(s.insertLosesData('row', 2, 1)).toBe(true);
  });
  it('of one very large number over and over is a line across the middle', () => {
    for (const v of [5, 2 ** 53, 1e16, 1e308, -1e308]) {
      const pts = JSON.stringify(sparkShape(group(), [v, v, v], 60, 20));
      expect(pts, String(v)).not.toContain('null');
      for (const p of sparkShape(group(), [v, v, v], 60, 20).line!) expect(p.y, String(v)).toBeCloseTo(10, 6);
    }
    expect(JSON.stringify(sparkShape(group(), [-1.7e308, 1.7e308], 60, 20))).not.toContain('null');
  });
  it('a group with one axis for all reads its cells once for a picture of the sheet, not once for each cell', () => {
    const n = 40;
    const { wb, s } = sheetOf(Array.from({ length: n }, (_, i) => [String(i), String(i * 2), '', '', 'x']));
    const g = { ...(makeSparklines('line', R(0, 0, n - 1, 1), R(0, 3, n - 1, 3)) as SparklineGroup), minAxis: 'group' as const, maxAxis: 'group' as const };
    wb.edit('Sparklines', () => s.setSparklines([g]));
    const read = vi.spyOn(s.values, 'get');
    expect(cellsPicture(wb)).not.toBeNull();
    // (every sparkline's two cells for itself and once for the group, and the cells themselves)
    expect(read.mock.calls.length).toBeLessThan(n * 20);
  });
});

describe('Spreadsheet fits, Goal Seek and data analysis', () => {
  it('a straight line far from zero leaves the residual it leaves near zero', () => {
    const y = [1.1, 2.9, 5.2, 6.8, 9.05], from = (at: number) => leastSquares(y, y.map((_, i) => [at + i]), true)!;
    // (by hand: the slope is 19.8 / 10, and the squares left are 39.302 - 19.8² / 10)
    expect(from(0).ssresid).toBeCloseTo(0.098, 10);
    expect(from(1e15).coef[0]).toBeCloseTo(1.98, 10);
    expect(from(1e15).ssresid).toBeCloseTo(0.098, 10);
  });
  it("the Regression tool's residuals there are the same as near zero", () => {
    const y = [1.1, 2.9, 5.2, 6.8, 9.05], left = (at: number) => { const o = regression(y, [y.map((_, i) => at + i)], { residuals: true }); if (typeof o === 'string') throw new Error(o); const h = o.cells.findIndex((r) => r[2] === 'Residuals'); return o.cells.slice(h + 1, h + 6).map((r) => r[2] as number); };
    left(1e15).forEach((v, i) => expect(v).toBeCloseTo(left(0)[i], 9));
  });
  it("the Regression tool's residuals stay right when the x values add up past what a number holds exactly", () => {
    // (y = 2i and one more at every other row: by hand, the residuals are half of one up and down, but for the ends' small tilt)
    const n = 1000, y = Array.from({ length: n }, (_, i) => 2 * i + (i % 2));
    const left = (at: number) => { const o = regression(y, [y.map((_, i) => at + i)], { residuals: true }); if (typeof o === 'string') throw new Error(o); const h = o.cells.findIndex((r) => r[2] === 'Residuals'); return o.cells.slice(h + 1, h + 1 + n).map((r) => r[2] as number); };
    for (const at of [1.7e12, 1.7e15]) {
      const got = left(at);
      for (let i = 0; i < n; i++) expect(Math.abs(got[i] - (i % 2 ? 0.5 : -0.5)), `row ${i}`).toBeLessThan(0.01);
    }
  });
  it('axes and bins of ordinary numbers have their usual steps', () => {
    expect(niceTicks(6, 11)).toEqual({ min: 6, max: 11, step: 1, ticks: [6, 7, 8, 9, 10, 11] });
    expect(niceTicks(7, 7.5).step).toBeCloseTo(0.1, 12);
    expect(sparkShape(makeSparklines('line', R(0, 0, 0, 1), R(0, 5)) as SparklineGroup, [5e-324, 0], 60, 20).line!.map((p) => p.y)).toEqual([2, 18]);
  });
  it('Regression on an X that never changes gives #DIV/0!, never the text NaN', () => {
    const out = regression([1, 2, 4], [[3, 3, 3]], {});
    if (typeof out === 'string') throw new Error(out);
    expect(out.cells.flat().filter((v) => typeof v === 'number' && Number.isNaN(v))).toEqual([]);
    const v = out.cells[11][3];
    expect(isError(v as never) && (v as { code: string }).code).toBe('#DIV/0!');
  });
  it('Goal Seek finds an answer with places between its ends where the formula gives no number', () => {
    // (no number from 4 to 6, the answer at 6.5)
    const f = (x: number) => (x > 4 && x < 6 ? NaN : x < 5 ? x - 12 : (x - 6.5) * 3);
    const got = goalSeek(f, 0, 1);
    expect(got.found).toBe(true);
    expect(got.x).toBeCloseTo(6.5, 2);
  });
  it('a histogram and its axis take numbers whose distance is more than a number holds', () => {
    const h = histogram([-1.5e308, 0, 1.5e308]);
    expect(h.counts.reduce((a, b) => a + b, 0)).toBe(3);
    expect(h.labels.join()).not.toMatch(/NaN|Infinity/);
    expect(histogram([-1.5e308, 0, 1.5e308], { count: 3 }).counts).toEqual([1, 1, 1]);
    expect(autoBins([-1.5e308, 0, 1.5e308, 1]).every(Number.isFinite)).toBe(true);
    const t = niceTicks(-1e308, 1e308);
    expect(t.min).toBe(-1e308);
    expect(t.max).toBe(1e308);
    expect(t.ticks).toEqual([-1e308, -5e307, 0, 5e307, 1e308]);
    const a = numAxis(-1e308, 1e308, {}, 'auto');
    expect([a.frac(-1e308), a.frac(0), a.frac(1e308)]).toEqual([0, 0.5, 1]);
  });
});

describe('Spreadsheet charts and drawings', () => {
  it('a new bar chart has its % along the bars, where its values are', () => {
    const { chart } = newChartBox('bar');
    expect(chart.x.title).toBe('%');
    expect(chart.y.title).not.toBe('%');
    expect(newChartBox('column').chart.y.title).toBe('%');
  });
  it('flipped ink is flipped once in a print', () => {
    const ink = sheetInkOf({ color: '#ff0000', width: 2, pts: [{ x: 0, y: 0 }, { x: 40, y: 10 }, { x: 60, y: 45 }] }, () => ({ row: 0, col: 0, dx: 0, dy: 0 }))!;
    const plain = objectSvg(ink), flipped = objectSvg({ ...ink, flipH: true });
    expect(flipped).not.toContain('scale(-1');
    expect(flipped).not.toBe(plain);
  });
  it('an exponential fit takes no value of 0 or below at x = 0, and says so', () => {
    stubBrowser();
    const { wb, flashes, priv, mode } = rig(['Sheet1'], {});
    const s = wb.sheet;
    wb.edit('Fill', () => [['0', '10'], ['1', '5'], ['2', '2.5']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    const made = { ...chartFromRange(s, R(0, 0, 2, 1), 'scatter'), at: { row: 0, col: 4, dx: 0, dy: 0 } };
    wb.edit('Chart', () => s.setCharts([{ ...made, series: made.series.map((x) => ({ ...x, fit: { kind: 'exp', intercept: 8 } })) } as Chart]));
    mode.view.pickChart(made.id);
    const rowOf = (t: string) => (priv.charts.panel(s.charts[0]) as HTMLElement[]).flatMap((e) => [e, ...e.querySelectorAll<HTMLElement>('*')]).find((e) => e.firstChild?.textContent === t && e.querySelector('input, select'))!;
    const type = (t: string) => { const b = rowOf('Value at x = 0').querySelector('input')!; b.value = t; b.dispatchEvent(new Event('change')); return b.value; };
    expect(type('0')).toBe('8');
    expect(type('-2')).toBe('8');
    expect(s.charts[0].series[0].fit!.intercept).toBe(8);
    expect(flashes.join(' ')).toContain('must be more than 0');
    type('9');
    expect(s.charts[0].series[0].fit!.intercept).toBe(9);
    // (a line through the origin made exponential leaves its 0 behind)
    const kind = (k: string) => { const b = rowOf('Fitted line').querySelector('select')!; b.value = k; b.dispatchEvent(new Event('change')); };
    wb.edit('Origin', () => s.setCharts([{ ...s.charts[0], series: s.charts[0].series.map((x) => ({ ...x, fit: { kind: 'linear', intercept: 0 } })) } as Chart]));
    kind('exp');
    expect(s.charts[0].series[0].fit).toMatchObject({ kind: 'exp' });
    expect(s.charts[0].series[0].fit!.intercept).toBeUndefined();
  });
});
