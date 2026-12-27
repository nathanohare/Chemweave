// @vitest-environment jsdom
//
// Small calculation faults of the Spreadsheet: big data tables from files, output over a spilled array, Solver and
// Goal Seek at errors, fits and Regression at very large numbers, sparklines, sorting rows filled whole, and the
// chemistry functions over a range. The numbers are arithmetic done by hand; no compound's data is checked (the
// stand-in for the chemistry engine gives a text's length, to tell the cells apart).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, type Range } from '../src/sheet/refs';
import { CellError, isError, type Value } from '../src/sheet/values';
import { goalSeek, newDataTableId } from '../src/sheet/what-if';
import { fitAt, fitPoints } from '../src/sheet/fit';
import { leastSquares } from '../src/sheet/stats';
import { regression } from '../src/sheet/analysis-tools';
import { makeSparklines, sparkShape, type SparklineGroup } from '../src/sheet/sparklines';
import { defaultModel } from '../src/sheet/solver';
import { runSolver } from '../src/sheet/solver-sheet';
import { cellsPicture } from '../src/render/object-picture';
import { needsDynamic } from '../src/sheet/array-formulas';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { ToolWindow } from '../src/ui/tool-window';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const shown = (v: Value | undefined) => (isError(v as Value) ? (v as CellError).code : v);
const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** A stand-in for the chemistry engine: a SMILES has as its weight its length. */
const engine = { smiles: (t: string) => ({ smiles: t, mw: t.length, monoisotopic: t.length }), structure: () => null, hammett: (t: string) => new CellError('#N/A', t) };
function sheetOf(cells: string[][]) {
  const wb = new Workbook(['Sheet1']);
  wb.chem = engine as never;
  const s = wb.sheet;
  wb.edit('Fill', () => cells.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })));
  return { wb, s };
}

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
beforeEach(() => stubBrowser());
afterEach(() => { ToolWindow.open?.close(); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Chemistry functions over several cells', () => {
  it('give one answer per cell of a range, a spilled range or an array', () => {
    const { s } = sheetOf([
      ['C', '=A1:A3', '=MW(A1:A3)', '=MW(B1#)', '=MW({"CCCC","C"})', '', '=SUM(MW(A1:A2))'],
      ['CC'],
      ['5'],
    ]);
    const col = (c: number) => [0, 1, 2].map((r) => shown(s.value(r, c)));
    expect(col(2)).toEqual([1, 2, '#VALUE!']);
    expect(col(3)).toEqual([1, 2, '#VALUE!']);
    expect([s.value(0, 4), s.value(0, 5)]).toEqual([4, 1]);
    expect(s.value(0, 6)).toBe(3);
  });
  it('leave an empty cell of the range empty, and read whole columns as far as they go', () => {
    const { s } = sheetOf([['C', '=MW(A1:A3)', '=SUM(MW(A:A))'], [''], ['CCC']]);
    expect([0, 1, 2].map((r) => s.value(r, 1))).toEqual([1, '', 3]);
    expect(s.value(0, 2)).toBe(4);
  });
  it('HAMMETT and ISOMZ work over a range too, and one value stays one value', () => {
    const { s } = sheetOf([['CC', '=HAMMETT(A1:A2,"sigma","wavy")', '=ISOMZ(F1:F2)', '=MW(A1)', '=MW("CCC")', 'C2H6O'], ['', '', '', '', '', '']]);
    expect([0, 1].map((r) => shown(s.value(r, 1)))).toEqual(['#N/A', '']);
    // (the second is of an empty cell)
    expect([typeof s.value(0, 2), s.value(1, 2)]).toEqual(['number', '']);
    expect([s.value(0, 3), s.value(0, 4)]).toEqual([2, 3]);
  });
  it('are saved so that they spill again when the file is opened', async () => {
    expect(needsDynamic('=SUM(MW(A1:A2))')).toBe(true);
    const { wb } = sheetOf([['C', '=MW(A1:A2)'], ['CC']]);
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book;
    back.chem = engine as never;
    back.recalc();
    expect([0, 1].map((r) => back.sheet.value(r, 1))).toEqual([1, 2]);
  });
});

describe('Data tables from files', () => {
  const big = async (values = true) => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('Fill', () => { wb.sheet.setInput(0, 3, '5'); wb.sheet.setInput(0, 1, '=D1*2'); wb.sheet.setInput(1, 0, '1'); wb.sheet.setInput(2, 0, '2'); wb.sheet.setInput(0, 5, '=SUM(B2:B3)'); wb.sheet.setDataTables([{ id: newDataTableId(), ref: R(1, 1, 2, 1), colInput: '=$D$1' }]); });
    const files = unzipSync(await writeXlsx(wb, pictures));
    for (const k of Object.keys(files)) if (k.startsWith('customXml/')) delete files[k];
    const at = 'xl/worksheets/sheet1.xml';
    // the same table said to reach 200,001 rows down, with results no calculation here would give
    const xml = strFromU8(files[at]).replace('ref="B2:B3"', 'ref="B2:B200002"').replace(/(<c r="B2"[^>]*>.*?<v>)[^<]*/, '$170').replace(/(<c r="B3"[^>]*>.*?<v>)[^<]*/, '$180')
      .replace(/<v>(7|8)0<\/v>/g, values ? '$&' : '');
    files[at] = strToU8(xml);
    // (from here on no result is tried: 200,001 trials would run for minutes)
    vi.spyOn(Workbook.prototype, 'whatIf').mockImplementation(() => { throw new Error('tried'); });
    return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Uint8Array(v)])));
  };
  it('one with more than 100,000 results keeps those of its file, and says so', async () => {
    const got = await readXlsx(await big());
    const wb = got.book, s = wb.sheet;
    wb.recalc();
    expect([s.value(1, 1), s.value(2, 1), s.value(3, 1)]).toEqual([70, 80, null]);
    expect(s.value(0, 5)).toBe(150);
    wb.edit('Type', () => s.setInput(0, 3, '9'));
    expect(vi.mocked(wb.whatIf)).not.toHaveBeenCalled();
    expect([s.value(0, 1), s.value(1, 1), s.value(0, 5)]).toEqual([18, 70, 150]);
    expect(got.warnings.join(' ')).toMatch(/data table in Sheet1!B2:B200002 has more than 100,000 results/);
    // saved again, the table and its results are as they were; and they move with a row put in above
    const again = strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/worksheets/sheet1.xml']);
    expect(again).toMatch(/<f t="dataTable" ref="B2:B200002"[^>]*\/><v>70<\/v>/);
    expect(again).toMatch(/<c r="B3"[^>]*><v>80<\/v>/);
    wb.edit('Insert', () => s.insertRows(0, 1));
    expect([s.value(2, 1), s.value(3, 1)]).toEqual([70, 80]);
  });
  it('such a table keeps its results when rows are put in or taken out among them', async () => {
    const wb = (await readXlsx(await big())).book, s = wb.sheet;
    wb.recalc();
    wb.edit('Insert', () => s.insertRows(2, 1));
    expect([1, 2, 3].map((r) => s.value(r, 1))).toEqual([70, null, 80]);
    expect(s.dataTables[0].ref).toEqual(R(1, 1, 200002, 1));
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book;
    back.recalc();
    expect([1, 2, 3].map((r) => back.sheet.value(r, 1))).toEqual([70, null, 80]);
    wb.undo();
    expect([1, 2].map((r) => s.value(r, 1))).toEqual([70, 80]);
    wb.edit('Delete', () => s.deleteRows(1, 1));
    expect([1, 2].map((r) => s.value(r, 1))).toEqual([80, null]);
    wb.edit('Insert', () => s.insertCols(1, 1));
    expect([1, 2].map((r) => s.value(r, 2))).toEqual([80, null]);
  });
  it('a change elsewhere leaves its results alone, and one typed over is back once cleared', async () => {
    const wb = (await readXlsx(await big())).book, s = wb.sheet;
    wb.recalc();
    const set = vi.spyOn(s.values, 'set');
    wb.edit('Type', () => s.setInput(0, 0, '3'));
    expect(set.mock.calls.filter(([k]) => k === MAX_COLS + 1)).toEqual([]);
    set.mockRestore();
    wb.edit('Type', () => s.setInput(2, 1, '5'));
    expect([s.value(1, 1), s.value(2, 1)]).toEqual([70, 5]);
    wb.edit('Clear', () => s.setInput(2, 1, ''));
    expect([s.value(1, 1), s.value(2, 1)]).toEqual([70, 80]);
  });
  it('one with no results in its file is saved as a data table all the same, and the note says its cells are empty', async () => {
    const got = await readXlsx(await big(false));
    got.book.recalc();
    expect(got.book.sheet.value(1, 1)).toBeNull();
    expect(got.warnings.join(' ')).toMatch(/its cells are empty until Excel calculates them/);
    const back = (await readXlsx(await writeXlsx(got.book, pictures))).book;
    expect(back.sheet.dataTables.map((t) => t.ref)).toEqual([R(1, 1, 200001, 1)]);
  });
});

describe('What-If Analysis and Solver', () => {
  it('Goal Seek finds an answer just past a wide gap where the formula gives no number', () => {
    // (a number only up to 2 and from 50 on, the answer at 50.1)
    const f = (x: number) => (x > 2 && x < 50 ? NaN : x <= 2 ? x - 3002 : (x - 50.1) * 1000);
    const got = goalSeek(f, 0, 0);
    expect(got.found).toBe(true);
    expect(got.x).toBeCloseTo(50.1, 4);
  });
  it('Goal Seek finds an answer just before such a gap', () => {
    const f = (x: number) => (x > 2 && x < 998 ? NaN : x <= 2 ? (x - 1.5) * 2000 : x + 5000);
    const got = goalSeek(f, 0, 1);
    expect(got.found).toBe(true);
    expect(got.x).toBeCloseTo(1.5, 2);
  });
  it('the Evolutionary engine says that a constraint is an error', () => {
    const { wb, s } = sheetOf([['1', '=A1^2', '=NA()']]);
    const run = runSolver(wb, s, { ...defaultModel(), engine: 'evolutionary', goal: 'min', objective: '=$B$1', vars: '=$A$1', seed: 3, maxIterations: 30, constraints: [{ lhs: '=$A$1', rel: '<=', rhs: '5' }, { lhs: '=$A$1', rel: '>=', rhs: '0' }, { lhs: '=$C$1', rel: '<=', rhs: '5' }] });
    if (typeof run === 'string') throw new Error(run);
    expect(run.result.status).toBe('error');
    expect(run.ok).toBe(false);
  });
});

describe('Fits', () => {
  it('an exponential or first-order fit has no line for a value of 0 or less at x = 0', () => {
    const xs = [1, 2, 3, 4], ys = [8, 4, 2, 1];
    for (const kind of ['exp', 'order1'] as const) {
      for (const at of [0, -2]) expect(fitPoints(kind, xs, ys, at), `${kind} ${at}`).toBeNull();
      // (halved at each step from 16)
      expect(fitPoints(kind, xs, ys, 16)?.coef[0]).toBeCloseTo(16, 9);
      expect(fitPoints(kind, xs, ys)?.coef[0]).toBeCloseTo(16, 9);
    }
  });
  it('a line is fitted to points with x near 1E15', () => {
    const at = 1e15, f = fitPoints('linear', [at, at + 1, at + 2, at + 3], [1, 3, 5, 7]);
    expect(f).not.toBeNull();
    expect(f!.coef[1]).toBeCloseTo(2, 9);
    expect([0, 3].map((d) => fitAt(f!, at + d)).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 7]);
  });
  it('points whose x differs only by rounding still have no fit', () => {
    const x = 0.1 + 0.2;
    expect(fitPoints('linear', [0.3, x, 0.3], [1, 2, 3])).toBeNull();
    expect(fitPoints('linear', [1.1 - 1, 0.1, 0.1], [1, 2, 3])).toBeNull();
    expect(fitPoints('linear', [1000.1 - 1000, 0.1, 0.1], [1, 2, 3])).toBeNull();
    expect(fitPoints('linear', [1, 1 + 1e-13, 1, 1 + 1e-13], [1, 2, 3, 4])).toBeNull();
  });
  it('Regression of x whose mean can\'t be held exactly has no residuals on a perfect line', () => {
    const at = 1.7e15, xs = [at, at + 1, at + 3], ys = [0, 2, 6];
    const fit = leastSquares(ys, xs.map((x) => [x]), true)!;
    expect(fit.r2).toBeCloseTo(1, 12);
    expect(fit.coef[0]).toBeCloseTo(2, 12);
    const out = regression(ys, [xs], { residuals: true });
    if (typeof out === 'string') throw new Error(out);
    const h = out.cells.findIndex((r) => r[2] === 'Residuals');
    for (const row of out.cells.slice(h + 1, h + 4)) expect(row[2] as number).toBeCloseTo(0, 9);
    expect(out.cells.slice(h + 1, h + 4).map((r) => Math.round((r[1] as number) * 1e6) / 1e6)).toEqual([0, 2, 6]);
  });
  it('Regression without a constant keeps its residuals', () => {
    // (y = 2x through the origin, the last a whole 1 off: Σxy/Σx² = 31/14)
    const out = regression([2, 4, 7], [[1, 2, 3]], { zeroConstant: true, residuals: true });
    if (typeof out === 'string') throw new Error(out);
    const h = out.cells.findIndex((r) => r[2] === 'Residuals');
    expect(out.cells[h + 3][2] as number).toBeCloseTo(7 - 3 * 31 / 14, 12);
  });
  it('Regression of numbers near 1E200 gives errors, never NaN or Infinity', () => {
    for (const [y, x] of [[[1e200, 3e200, 2e200, 5e200], [1, 2, 3, 4]], [[1, 3, 2, 5], [1e200, 2e200, 3e200, 4e200]]]) {
      const out = regression(y, [x], { residuals: true, standardResiduals: true });
      if (typeof out === 'string') throw new Error(out);
      expect(out.cells.flat().filter((v) => typeof v === 'number' && !Number.isFinite(v))).toEqual([]);
      expect(shown(out.cells[13][2] as Value)).toBe('#NUM!');
    }
  });
  it('SLOPE, INTERCEPT, FORECAST and CORREL give an error, not 0, for x near 1E200, and CORREL is right for 1E100', () => {
    const { s } = sheetOf([
      ['1E200', '1', '=SLOPE(B1:B3,A1:A3)', '=INTERCEPT(B1:B3,A1:A3)', '=FORECAST(4,B1:B3,A1:A3)', '=CORREL(B1:B3,A1:A3)', '1E100', '=CORREL(G1:G3,H2:H4)'],
      ['2E200', '2', '', '', '', '', '2E100', '1E100'], ['3E200', '3', '', '', '', '', '3E100', '2E100'], ['', '', '', '', '', '', '', '3E100'],
    ]);
    expect([2, 3, 4, 5].map((c) => shown(s.value(0, c)))).toEqual(['#NUM!', '#NUM!', '#NUM!', '#NUM!']);
    expect(s.value(0, 7)).toBeCloseTo(1, 12);
  });
  it('LINEST gives an error for a sum of squares too large to hold', () => {
    const { s } = sheetOf([['1E200', '1', '=INDEX(LINEST(A1:A3,B1:B3,TRUE,TRUE),5,1)'], ['3E200', '2'], ['2E200', '3']]);
    expect(shown(s.value(0, 2))).toBe('#NUM!');
  });
});

describe('Sparklines', () => {
  const line = (): SparklineGroup => makeSparklines('line', R(0, 0, 0, 3), R(0, 4)) as SparklineGroup;
  it('one value all along runs through the middle, the largest number there is too', () => {
    for (const v of [7, -Number.MAX_VALUE, Number.MAX_VALUE]) expect(sparkShape(line(), [v, v, v], 100, 24).line!.map((p) => p!.y), String(v)).toEqual([12, 12, 12]);
  });
  it('are in the picture of a sheet\'s cells when they stand past the cells in use', () => {
    const { wb, s } = sheetOf([['1', '4', '2', '3']]);
    wb.edit('Spark', () => s.setSparklines([line(), makeSparklines('column', R(0, 0, 0, 3), R(3, 1)) as SparklineGroup]));
    const svg = atob(cellsPicture(wb)!.src.split('base64,')[1]);
    const inner = [...svg.matchAll(/<svg x="([\d.]+)" y="([\d.]+)"/g)].map((m) => [Number(m[1]) / 64, Number(m[2]) / 20]);
    expect(inner).toEqual([[4, 0], [1, 3]]);
  });
});

describe('Sort', () => {
  const red = { fill: '#ff0000' };
  it('cells take none of the look of a row filled whole that they come to, and take their own row\'s with them', () => {
    const { wb, s } = sheetOf([['3', 'c'], ['1', 'a'], ['2', '']]);
    // row 1 filled whole before its cells were typed in
    wb.edit('Style', () => { s.setRowStyle(0, red); s.setCell(0, 0, { input: '3' }); s.setCell(0, 1, { input: 'c' }); });
    const fills = () => [0, 1, 2].map((r) => [0, 1].map((c) => s.styleAt(r, c)?.fill ?? ''));
    expect(fills()).toEqual([['#ff0000', '#ff0000'], ['', ''], ['', '']]);
    wb.edit('Sort', () => s.sort(R(0, 0, 2, 1), [{ col: 0 }]));
    expect([0, 1, 2].map((r) => s.value(r, 0))).toEqual([1, 2, 3]);
    expect(fills()).toEqual([['', ''], ['', ''], ['#ff0000', '#ff0000']]);
    // (the row's own look past the block sorted stays)
    expect(s.styleAt(0, 5)?.fill).toBe('#ff0000');
    wb.undo();
    expect(fills()).toEqual([['#ff0000', '#ff0000'], ['', ''], ['', '']]);
  });
});

describe('Spreadsheet windows', () => {
  it('Data Analysis asks for another place when its output would break a spilled array', () => {
    const g = rig();
    g.wb.edit('Fill', () => g.wb.sheet.setInput(0, 0, '=SEQUENCE(3)'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const a = (g.priv as any).analysis;
    const out = { cells: [[1], [2]], styles: [] };
    expect(a.write(out, { sheet: g.wb.sheet, at: { row: 1, col: 0 } }, 'Sampling')).toMatch(/overlap the cells of a spilled array/);
    expect(g.wb.sheet.value(2, 0)).toBe(3);
  });
  it('Isotope Pattern goes past hidden columns and rows', async () => {
    const g = rig(), s = g.wb.sheet;
    g.wb.edit('Fill', () => { s.setInput(0, 0, 'C2H6O'); s.setColHidden(3, true); s.setRowHidden(2, true); });
    g.mode.view.select(R(0, 0));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const done = (g.priv as any).isotopePattern();
    await wait();
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    settleFrames();
    const at = s.charts.length ? [...s.cells.keys()].map((k) => [Math.floor(k / MAX_COLS), k % MAX_COLS]).filter(([, c]) => c > 0) : [];
    expect(at.length).toBeGreaterThan(0);
    expect(Math.min(...at.map(([r]) => r))).toBe(3);
    expect(Math.min(...at.map(([, c]) => c))).toBe(4);
  });
  it('Isotope Pattern stays beside the structure where rows are hidden all the way down', async () => {
    const g = rig(), s = g.wb.sheet;
    g.wb.edit('Fill', () => { s.setInput(0, 0, 'C2H6O'); for (let r = 2; r < 600; r += 3) s.setRowHidden(r, true); });
    g.mode.view.select(R(0, 0));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const done = (g.priv as any).isotopePattern();
    await wait();
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    settleFrames();
    const rows = [...s.cells.keys()].filter((k) => k % MAX_COLS > 0).map((k) => Math.floor(k / MAX_COLS));
    expect(Math.min(...rows)).toBe(0);
  });
  it('a formula that says what to give for an error may name what isn\'t there', () => {
    const wb = new Workbook();
    expect(wb.formulaUnknown('=IFERROR(NOSUCH(1),0)', wb.sheet)).toBeNull();
    expect(wb.formulaUnknown('=NOSUCH(1)', wb.sheet)).toContain('NOSUCH');
  });
  it('a formatting rule\'s formula naming no function, name or sheet there is keeps its window open, with what was typed', async () => {
    const wb = new Workbook();
    const view = { wb, sheet: wb.sheet, place: () => undefined, sel: { active: { r: 0, c: 0 }, range: R(0, 0, 3, 0) }, areas: () => [R(0, 0, 3, 0)], draw() {}, refresh() {} };
    const fmt = new SheetFormatting({ view: view as never, edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), flash: () => {} });
    const done = fmt.ruleDialog({ kind: 'formula', formula: '=A1>0', look: { bold: true } });
    await wait();
    const form = document.querySelector<HTMLFormElement>('dialog form')!;
    const box = form.querySelector<HTMLInputElement>('input')!;
    const said = async (text: string) => { box.value = text; form.dispatchEvent(new Event('submit', { cancelable: true })); await wait(); return form.querySelector('.ask-wrong')?.textContent ?? ''; };
    expect(await said('=A1>(')).toContain('can\'t be read');
    expect(await said('=NOSUCH(A1)')).toContain('no function called NOSUCH');
    expect(await said('=Sheet9!A1>0')).toContain('no sheet called Sheet9');
    expect(await said('=A1>Limit')).toContain('no name or cell called Limit');
    expect(box.value).toBe('=A1>Limit');
    expect(form.isConnected).toBe(true);
    expect(wb.sheet.condFormats).toHaveLength(0);
    await said('=LET(x,A1,x>1)');
    await done;
    expect(form.isConnected).toBe(false);
    expect(wb.sheet.condFormats.map((x) => x.rule)).toEqual([expect.objectContaining({ formula: '=LET(x,A1,x>1)' })]);
  });
  it('a rule from a file keeps a formula this program doesn\'t know when only its look is changed', async () => {
    const wb = new Workbook();
    const view = { wb, sheet: wb.sheet, place: () => undefined, sel: { active: { r: 0, c: 0 }, range: R(0, 0) }, areas: () => [R(0, 0)], draw() {}, refresh() {} };
    const fmt = new SheetFormatting({ view: view as never, edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), flash: () => {} });
    const cf = { id: 7, ranges: [R(0, 0)], rule: { kind: 'formula' as const, formula: '=NOSUCH(A1)', look: { bold: true } } };
    wb.edit('Rule', () => wb.sheet.setCondFormats([cf]));
    const done = fmt.ruleDialog(cf.rule, cf);
    await wait();
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(wb.sheet.condFormats[0].rule).toMatchObject({ formula: '=NOSUCH(A1)', look: { bold: true } });
  });
});
