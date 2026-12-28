// @vitest-environment jsdom
//
// Spreadsheet engine and screens, low-severity fixes (batch 834): numbers in powers of ten in the
// Knowledge Base tables, typed formulas with a count of 0, a huge formula's main peak, Find Next,
// #SPILL! and MW messages, Function Arguments, and the charts (stacked error bars, areas, radar,
// the Chart Pane and the Chart Gallery).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cellNumbers, sortRows, parseUserTable, type KbColumn, type RowMatch } from '../src/kb/tables';
import { vpMmHg } from '../src/kb/compounds';
import { cifUncertainty } from '../src/chem/cif';
import { parseFormula, labeledFormula, infoFromCounts, monoisotopicPeak, ChemError } from '../src/si/chem';
import { Workbook } from '../src/sheet/workbook';
import { CellError } from '../src/sheet/values';
import type { SheetView } from '../src/ui/sheet-view';
import { SheetData } from '../src/ui/sheet-data-ui';
import { SheetFormulas } from '../src/ui/sheet-formulas-ui';
import { drawChart } from '../src/render/chart-draw';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { openChartPane, closeChartPane, rechart, type ChartBinding } from '../src/ui/chart-editor';
import { ChartGallery } from '../src/ui/chart-gallery';

const AT = { row: 0, col: 0, dx: 0, dy: 0 };

beforeEach(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});

describe('Knowledge Base tables read numbers in powers of ten whole', () => {
  it('reads E-notation, x and ^ forms and a lost superscript as one number each', () => {
    // (no source needed: how numbers are written, not chemistry values)
    expect(cellNumbers('9.8E-11')).toEqual([9.8e-11]);
    expect(cellNumbers('1e-5')).toEqual([1e-5]);
    expect(cellNumbers('1.5 x 10⁻⁵')).toEqual([1.5e-5]);
    expect(cellNumbers('1.5 × 10^-5')).toEqual([1.5e-5]);
    expect(cellNumbers('1.5 × 10−5')).toEqual([1.5e-5]);
    // (still each shift of a list, and the table's own form)
    expect(cellNumbers('7.26 (s), 2.10 (s)')).toEqual([7.26, 2.1]);
    expect(cellNumbers('9.8 × 10⁻¹¹')).toEqual([9.8e-11]);
    // a pasted table (the form the table's own Copy writes) sorts 9.8E-11 below 1
    const col: KbColumn = { key: 'v', label: 'Value', numeric: true };
    const rows: RowMatch[] = [{ row: { v: '1' } }, { row: { v: '9.8E-11' } }];
    expect(sortRows(rows, col, false).map((m) => m.row.v)).toEqual(['9.8E-11', '1']);
  });

  it('sorts a value too large to hold below "miscible", not with it', () => {
    const col: KbColumn = { key: 'sol', label: 'Solubility', numeric: true };
    const rows: RowMatch[] = [{ row: { sol: 'Miscible' } }, { row: { sol: '1 × 10³⁰⁹' } }, { row: { sol: '5' } }];
    expect(sortRows(rows, col, true).map((m) => m.row.sol)).toEqual(['Miscible', '1 × 10³⁰⁹', '5']);
    expect(sortRows(rows, col, false).map((m) => m.row.sol)).toEqual(['5', '1 × 10³⁰⁹', 'Miscible']);
  });

  it('reads a vapor pressure as small as a number can be', () => {
    // (no source needed: the smallest number a double holds, 2^−1074 ≈ 4.94e-324, IEEE 754)
    expect(vpMmHg('5 x 10^-324 mm Hg')).toBe(5e-324);
    expect(vpMmHg('1.2 × 10^-3 mm Hg')).toBeCloseTo(0.0012, 12);
  });
});

describe('a CIF value\'s uncertainty near the smallest number', () => {
  it('is not 0 when the power of ten alone is too small to hold', () => {
    // (no source needed: "1.0e-323(5)" is ±5 in the last digit, 5e-324; IEEE 754's smallest double)
    expect(cifUncertainty('1.0e-323(5)')).toBe(5e-324);
    expect(cifUncertainty('12.345(6)')).toBeCloseTo(0.006, 12);
  });
});

describe('a formula typed with a count of 0', () => {
  it('is refused, and a composition with no atoms of an element leaves it out', () => {
    expect(() => parseFormula('C0H4')).toThrow(ChemError);
    expect(() => labeledFormula('[13C]0H4')).toThrow(ChemError);
    // (C10 is ten carbons, not a zero)
    expect(parseFormula('C10H8').get('C')).toBe(10);
    // methane, CH4 (IUPAC Hill order): a C with no atoms is not one of its elements
    const info = infoFromCounts(new Map([['C', 0], ['H', 4], ['O', 0]]));
    expect([...info.elements]).toEqual(['H']);
    expect(info.formula).toBe('H4');
  });
});

describe('the main isotope peak of a huge formula', () => {
  it('is worked out at once for a typo such as C1000000000', () => {
    const t0 = performance.now();
    const p = monoisotopicPeak(infoFromCounts(new Map([['C', 1_000_000_000]])), '[M]+');
    expect(performance.now() - t0).toBeLessThan(500);
    expect(Number.isFinite(p.abundance)).toBe(true);
  });

  it('gives the binomial value for C1000', () => {
    // 12C 0.9893, 13C 0.0107 (IUPAC, Isotopic compositions of the elements 2013, Pure Appl. Chem. 2016, 88, 293):
    // for 1000 C the most likely number of 13C is 10 (the binomial's mode, floor(1001 × 0.0107)), and the
    // all-12C peak is P(0) / P(10) = q^10 / (C(1000, 10) p^10) of it
    const p = 0.0107, q = 0.9893;
    let lnC = 0;
    for (let i = 0; i < 10; i++) lnC += Math.log(1000 - i) - Math.log(i + 1);
    const want = 100 * Math.exp(10 * Math.log(q) - lnC - 10 * Math.log(p));
    const got = monoisotopicPeak(infoFromCounts(new Map([['C', 1000]])), '[M]+').abundance;
    // (the app's own isotope table may round the abundances differently)
    expect(Math.abs(got - want) / want).toBeLessThan(0.05);
  });
});

describe('Find Next on to a later sheet', () => {
  it('says "Wrapped" only when it went back', () => {
    const wb = new Workbook(['A', 'B']);
    wb.edit('data', () => { wb.sheets[0].setInput(0, 0, 'ethanol'); wb.sheets[1].setInput(0, 0, 'ethanol'); });
    const flashes: string[] = [];
    const view = {
      wb, get sheet() { return this.wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 }, anchor: { r: 0, c: 0 } },
      goSheet(i: number) { wb.active = i; }, selectCell(r: number, c: number) { this.sel.active = { r, c }; this.sel.range = { r1: r, c1: c, r2: r, c2: c }; },
      areas() { return [this.sel.range]; }, select() {}, commitEdit() {}, refresh() {}, focus() {}, place: () => undefined,
    };
    const ui = new SheetData({ view: view as unknown as SheetView, edit() {}, flash: (m: string) => { flashes.push(m); }, table: () => null, goTo() {}, pasteSpecial() {} });
    (ui as unknown as { lastFind: object }).lastFind = { text: 'ethanol', lookIn: 'formulas', within: 'workbook', replace: '' };
    wb.active = 0;
    ui.findNext();
    expect(wb.active).toBe(1);
    expect(flashes.at(-1)).not.toMatch(/Wrapped/);
    // from the second sheet back to the first: that wraps
    ui.findNext();
    expect(wb.active).toBe(0);
    expect(flashes.at(-1)).toMatch(/Wrapped to the beginning/);
  });
});

describe('#SPILL! and the structure functions say what is wrong', () => {
  it('names merged cells in the way, though they are empty', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    wb.edit('m', () => { s.merge({ r1: 1, c1: 0, r2: 2, c2: 1 }); s.setInput(0, 0, '=SEQUENCE(3)'); });
    wb.recalc();
    const v = s.value(0, 0) as { code: string; detail: string };
    expect(v.code).toBe('#SPILL!');
    expect(v.detail).toMatch(/merged cells/);
    expect(v.detail).not.toMatch(/non-empty/);
  });

  it('says TRUE or FALSE, not "not a number", for a logical value', () => {
    const wb = new Workbook(['S']);
    wb.chem = { smiles: () => null, structure: () => null } as unknown as Workbook['chem'];
    const s = wb.sheet;
    wb.edit('m', () => { s.setInput(0, 0, 'TRUE'); s.setInput(0, 1, '=MW(A1)'); s.setInput(0, 2, '=MW(TRUE)'); s.setInput(0, 3, '=MW(5)'); });
    wb.recalc();
    for (const c of [1, 2]) {
      const v = s.value(0, c) as { code: string; detail: string };
      expect(v.code).toBe('#VALUE!');
      expect(v.detail).toMatch(/TRUE or FALSE/);
    }
    expect((s.value(0, 3) as { detail: string }).detail).toMatch(/not a number/);
  });
});

describe('Function Arguments on a formula already in the cell', () => {
  afterEach(() => document.body.replaceChildren());
  it('says Update, not Insert', () => {
    const wb = new Workbook(['S']);
    wb.edit('m', () => wb.sheet.setInput(0, 0, '=ROUND(2.5, 0)'));
    const view = { wb, get sheet() { return this.wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } }, editing: false, focus() {} };
    const labels: string[] = [];
    const ui = new SheetFormulas({ view: view as unknown as SheetView, edit: (l: string, fn: (s: Workbook['sheet']) => void) => { labels.push(l); wb.edit(l, () => fn(wb.sheet)); }, flash() {} } as never);
    ui.insertFunction();
    const ok = document.querySelector<HTMLButtonElement>('dialog.fx-dialog button.primary')!;
    expect(ok.textContent).toBe('Update');
    ok.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(labels).toEqual(['Edit ROUND']);
    // (a new one, picked from the list, is inserted)
    wb.edit('m', () => wb.sheet.setInput(0, 0, ''));
    ui.insertFunction(undefined, 'ROUND');
    expect(document.querySelector<HTMLButtonElement>('dialog.fx-dialog button.primary')!.textContent).toBe('Insert');
  });
});

/** A drawing context that keeps the text it is given and each path's points. */
function recorder() {
  const texts: string[] = [];
  const paths: { x: number; y: number; move: boolean }[][] = [];
  const filled: { x: number; y: number; move: boolean }[][] = [];
  const stroked: { x: number; y: number; move: boolean }[][] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: String(s).length * 5 })
      : k === 'fillText' ? (s: string) => { texts.push(String(s)); }
      : k === 'beginPath' ? () => { paths.push([]); }
      : k === 'moveTo' ? (x: number, y: number) => { paths.at(-1)?.push({ x, y, move: true }); }
      : k === 'lineTo' ? (x: number, y: number) => { paths.at(-1)?.push({ x, y, move: false }); }
      : k === 'fill' ? () => { if (paths.length) filled.push(paths.at(-1)!); }
      : k === 'stroke' ? () => { if (paths.length) stroked.push(paths.at(-1)!); }
      : k in o ? o[k as string] : () => undefined),
    set: (o, k, v) => { o[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, filled, stroked };
}

const series = (name: string, ys: number[], more: Partial<SeriesData> = {}): SeriesData =>
  ({ name, xs: ys.map((_, j) => j + 1), cats: ys.map((_, j) => `C${j + 1}`), ys, color: '#000000', index: 0, ...more });

describe('charts drawn', () => {
  it('a stacked column chart\'s value axis reaches the end of each error bar', () => {
    const r = recorder();
    const c = { id: 1, kind: 'column', stacked: true, at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [{ y: '=S!$A$1:$A$1' }, { y: '=S!$B$1:$B$1' }] } as unknown as Chart;
    // (no source needed: plotted numbers) the stack ends at 5, its error bar at 5 + 20 = 25
    drawChart(r.ctx, c, [series('A', [2]), series('B', [3], { plus: [20], minus: [0] })], 400, 300);
    const ticks = r.texts.map(Number).filter((n) => Number.isFinite(n));
    expect(Math.max(...ticks)).toBeGreaterThanOrEqual(25);
  });

  it('an area chart\'s shorter series ends where its values do', () => {
    const r = recorder();
    const c = { id: 1, kind: 'area', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [{ y: '=S!$A$1:$A$4' }, { y: '=S!$B$1:$B$2' }] } as unknown as Chart;
    drawChart(r.ctx, c, [series('A', [1, 2, 3, 4]), series('B', [2, 1])], 400, 300);
    expect(r.filled).toHaveLength(2);
    const right = (p: { x: number }[]) => Math.max(...p.map((q) => q.x));
    expect(right(r.filled[1])).toBeLessThan(right(r.filled[0]) - 1);
  });

  it('a radar chart with its axis reversed keeps its spokes', () => {
    const r = recorder();
    const c = { id: 1, kind: 'radar', at: AT, w: 400, h: 300, x: {}, y: { reverse: true }, legend: 'none', series: [{ y: '=S!$A$1:$A$5' }] } as unknown as Chart;
    drawChart(r.ctx, c, [series('A', [1, 2, 3, 4, 5])], 400, 300);
    // the spokes: one path of five lines out from the middle
    const spokes = r.stroked.find((p) => p.length === 10 && p.every((q, i) => q.move === (i % 2 === 0)) && p.filter((q) => q.move).every((q) => q.x === p[0].x && q.y === p[0].y))!;
    expect(spokes).toBeDefined();
    for (let i = 0; i < 10; i += 2) expect(Math.hypot(spokes[i + 1].x - spokes[i].x, spokes[i + 1].y - spokes[i].y)).toBeGreaterThan(10);
  });
});

describe('the Chart Pane', () => {
  let frames: FrameRequestCallback[] = [];
  const run = () => { for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'clipboard'); });

  function page(start: ChartBox) {
    let now: ChartBox | null = start;
    const commits: ChartBox[] = [];
    const b: ChartBinding = {
      current: () => now,
      commit: (x) => { commits.push(x); now = sizedBox(x, now!.chart.w * 0.75, now!.chart.h * 0.75); },
      remove: () => { now = null; }, undo: () => {}, redo: () => {}, closed: () => {},
    };
    return { b, commits };
  }
  // (the pane is made once and keeps the first message sink it is given: one for every test here)
  const flashes: string[] = [];
  const say = (m: string) => { flashes.push(m); };
  const pane = () => document.getElementById('chart-pane')!;
  const grid = () => pane().querySelector<HTMLElement>('.sh-scroll')!;
  const key = (k: string, more: KeyboardEventInit = {}) => grid().dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, ...more }));

  it('Cut leaves the cells as they are when the clipboard refuses the text', async () => {
    const start = newChartBox('column');
    const p = page(start);
    flashes.length = 0;
    openChartPane(p.b, say);
    run();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) } });
    key(' ');
    key('x');
    await vi.advanceTimersByTimeAsync(1000);
    expect(flashes.some((m) => /not cut/.test(m))).toBe(true);
    // nothing changed on the page: the cells were kept
    expect(p.commits).toHaveLength(0);
    // and with a clipboard that takes it, Cut empties them, in one step
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    key('x');
    await vi.advanceTimersByTimeAsync(1000);
    expect(copied).toHaveLength(1);
    expect(p.commits.length).toBeGreaterThan(0);
    expect(p.commits.at(-1)!.cells.map((r) => r[0] ?? '').every((t) => t === '')).toBe(true);
  });

  it('Cut keeps the cells when they were changed while the clipboard was taking their text', async () => {
    const p = page(newChartBox('column'));
    flashes.length = 0;
    openChartPane(p.b, say);
    run();
    let done: () => void = () => {};
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>((ok) => { done = ok; }) } });
    key(' ');
    key('x');
    // (a paste into the cells cut before the clipboard answers: that text was never copied)
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '99' } });
    grid().dispatchEvent(paste);
    done();
    await vi.advanceTimersByTimeAsync(1000);
    expect(flashes.some((m) => /not cut/.test(m))).toBe(true);
    expect(p.commits.at(-1)!.cells[0][0]).toBe('99');
  });

  it('Copy of a huge, mostly empty selection says so instead of going over every cell', async () => {
    const box = newChartBox('column');
    // a value far from the others: the cells in use reach row 1,000,000
    const cells = box.cells.map((r) => [...r]);
    for (let i = cells.length; i < 1_000_000; i++) cells.push(i === 999_999 ? ['9'] : []);
    const p = page({ ...box, cells });
    flashes.length = 0;
    openChartPane(p.b, say);
    run();
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    // Ctrl+Space selects column A, Excel's key, and Shift+Right takes in B and C: 3,000,000 cells, nearly all empty
    key(' ');
    key('ArrowRight', { ctrlKey: false, shiftKey: true });
    key('ArrowRight', { ctrlKey: false, shiftKey: true });
    const t0 = performance.now();
    key('c');
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(copied).toHaveLength(0);
    expect(flashes.join(' / ')).toMatch(/too many cells/);
    // (and Cut says cut, not copy; outside review of #1304)
    flashes.length = 0;
    key('x');
    expect(copied).toHaveLength(0);
    expect(flashes.join(' / ')).toMatch(/too many cells to cut/);
  }, 60000);

  it('the Type list charts a bubble chart\'s columns in pairs, as the type buttons do', () => {
    const viaButton = page(newChartBox('column'));
    openChartPane(viaButton.b, say);
    run();
    pane().querySelector<HTMLButtonElement>('.cpane-kinds [data-kind="bubble"]')!.click();
    run();
    vi.advanceTimersByTime(400);
    closeChartPane();
    document.body.innerHTML = '<main id="work"></main>';
    const viaList = page(newChartBox('column'));
    openChartPane(viaList.b, say);
    run();
    const type = [...pane().querySelectorAll<HTMLElement>('.cpane-settings .cp-chart-row')].find((r) => r.firstElementChild?.textContent === 'Type')!.querySelector('select')!;
    type.focus(); type.value = 'bubble'; type.dispatchEvent(new Event('change', { bubbles: true }));
    run();
    vi.advanceTimersByTime(400);
    expect(viaList.commits.at(-1)!.chart.kind).toBe('bubble');
    expect(viaList.commits.at(-1)!.chart.series.map((s) => [s.x, s.y, s.size])).toEqual(viaButton.commits.at(-1)!.chart.series.map((s) => [s.x, s.y, s.size]));
  });
});

describe('charting a block again', () => {
  it('drops a bubble size the block no longer gives', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('d', () => [['x', 'y'], ['1', '2'], ['3', '4']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    const c = { id: 1, kind: 'bubble', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [{ x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$B$2:$B$3', size: '=Sheet1!$C$2:$C$3' }] } as unknown as Chart;
    const again = rechart(c, s, { r1: 0, c1: 0, r2: 2, c2: 1 });
    expect(again.series[0].size).toBeUndefined();
  });
});

describe('the Chart Gallery', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it('draws its pictures again after a value is changed in the cells charted', () => {
    vi.useFakeTimers();
    const wb = new Workbook(['S']);
    wb.edit('d', () => [['x', 'y'], ['1', '2'], ['3', '4']].forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t))));
    const view = { sheet: wb.sheet, wb, sel: { range: { r1: 0, c1: 0, r2: 2, c2: 1 } } };
    const g = new ChartGallery(() => view as never, () => undefined);
    g.toggle();
    vi.runAllTimers();
    const first = document.querySelector('.cg-item');
    expect(first).not.toBeNull();
    // the same selection, one value changed
    wb.edit('v', () => wb.sheet.setInput(1, 1, '20'));
    g.refresh(true);
    vi.runAllTimers();
    expect(document.querySelector('.cg-item')).not.toBe(first);
    g.toggle();
  });
});

describe('review round', () => {
  it('ISOMZ and ISOABUND given TRUE or FALSE say so, not "not a number"', () => {
    const wb = new Workbook(['S']);
    wb.chem = { smiles: () => null, structure: () => null } as unknown as Workbook['chem'];
    const s = wb.sheet;
    wb.edit('m', () => { s.setInput(0, 0, '=ISOMZ(TRUE,"[M+H]+",1)'); s.setInput(0, 1, '=ISOABUND(FALSE,"[M+H]+",1)'); s.setInput(0, 2, '=ISOMZ(5,"[M+H]+",1)'); });
    wb.recalc();
    for (const c of [0, 1]) {
      const v = s.value(0, c) as { code: string; detail: string };
      expect(v.code).toBe('#VALUE!');
      expect(v.detail).toMatch(/TRUE or FALSE/);
    }
    expect((s.value(0, 2) as { detail: string }).detail).toMatch(/not a number/);
  });

  it('a power of ten written with a plain hyphen after × 10 is one number', () => {
    // (no source needed: how numbers are written)
    expect(cellNumbers('1.5 × 10-5')).toEqual([1.5e-5]);
    expect(cellNumbers('1.5 x 10-5')).toEqual([1.5e-5]);
    expect(cellNumbers('1.5x10-5')).toEqual([1.5e-5]);
    // (a range with no × before it is still two numbers)
    expect(cellNumbers('10-15')).toEqual([10, -15]);
  });

  it('a labeled formula with a count of 0 quotes the whole formula typed', () => {
    expect(() => labeledFormula('[13C]2H0')).toThrow(/“\[13C\]2H0”/);
  });

  it('a CIF uncertainty with a very long digit string is a number', () => {
    // (no source needed: 1.0(10^21) is ±10^21 in the first decimal, 1e20)
    expect(cifUncertainty('1.0(1000000000000000000000)')).toBe(1e20);
  });

  it('the Chart Gallery draws again for another workbook with the same sheet, cells and count of changes', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    vi.useFakeTimers();
    try {
      const book = (y: string) => { const wb = new Workbook(['S']); wb.build(() => [['x', 'y'], ['1', y], ['3', '4']].forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t)))); return wb; };
      const a = book('2'), b = book('20');
      expect(a.edits).toBe(b.edits);
      let wb = a;
      const g = new ChartGallery(() => ({ sheet: wb.sheet, wb, sel: { range: { r1: 0, c1: 0, r2: 2, c2: 1 } } }) as never, () => undefined);
      g.toggle();
      vi.runAllTimers();
      const first = document.querySelector('.cg-item');
      expect(first).not.toBeNull();
      wb = b;
      g.refresh(true);
      vi.runAllTimers();
      expect(document.querySelector('.cg-item')).not.toBe(first);
      g.toggle();
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); }
  });
});

describe('outside review round', () => {
  it('a pasted table sorts a column of numbers written with a power of ten as numbers', () => {
    // (no source needed: how numbers are written, not chemistry values)
    const t = parseUserTable('Name\tValue\nA\t1\nB\t9.8E-11\nC\t1.5 × 10⁻⁵\nD\t0.5', 'T', 't')!;
    const col = t.columns.find((c) => c.key === 'value')!;
    expect(col.numeric).toBe(true);
    expect(sortRows(t.rows.map((row) => ({ row })), col, false).map((m) => m.row.name)).toEqual(['B', 'C', 'D', 'A']);
    // (a column with a word in it is still text)
    const u = parseUserTable('Name\tValue\nA\t1\nB\tabout 2', 'T', 'u')!;
    expect(u.columns.find((c) => c.key === 'value')!.numeric).toBeFalsy();
  });

  it('charting a block again with one far-off cell charts only the columns with something in them', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('d', () => { [['a', 'b'], ['1', '2'], ['3', '4']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))); s.setInput(99_999, 701, '9'); });
    const c = { id: 1, kind: 'column', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'right', series: [{ name: '=Sheet1!$A$1', y: '=Sheet1!$A$2:$A$3' }, { name: '=Sheet1!$B$1', y: '=Sheet1!$B$2:$B$3' }] } as unknown as Chart;
    const t0 = performance.now();
    const again = rechart(c, s, { r1: 0, c1: 0, r2: s.lastRow, c2: s.lastCol });
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(again.series.length).toBeLessThanOrEqual(3);
  }, 30000);

  it('charting a block again keeps each series\' error bars on the column they were set for', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('d', () => [['x', 'p', 'q', 'r'], ['1', '2', '5', '7'], ['3', '4', '6', '8']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    // a scatter chart of p, q and r against x, error bars set on r (the third series) only
    const c = { id: 1, kind: 'scatter', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'right', series: [
      { x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$B$2:$B$3' },
      { x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$C$2:$C$3' },
      { x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$D$2:$D$3', errors: { kind: 'fixed', value: 1 } },
    ] } as unknown as Chart;
    // as a bubble chart: p with q as its sizes, then r; r's error bars go with r, now the second series
    const again = rechart({ ...c, kind: 'bubble' }, s, { r1: 0, c1: 0, r2: 2, c2: 3 });
    expect(again.series.map((x) => x.y)).toEqual(['=Sheet1!$B$2:$B$3', '=Sheet1!$D$2:$D$3']);
    expect(again.series[0].errors).toBeUndefined();
    expect(again.series[1].errors).toEqual({ kind: 'fixed', value: 1 });
  });

  it('the Chart Gallery draws again when the values are worked out again with no edit (a chemistry answer)', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    vi.useFakeTimers();
    try {
      const wb = new Workbook(['S']);
      // (a chemistry engine that answers later: #BUSY! until then; ethanol's average mass, 46.07, IUPAC 2021 atomic weights)
      let answered = false;
      const props = { formula: 'C2H6O', charge: 0, mw: 46.069, exact: 46.0418648, smiles: 'CCO', inchikey: '', clogp: 0, tpsa: 0, hbd: 0, hba: 0, rotb: 0 };
      wb.chem = { smiles: () => (answered ? props : new CellError('#BUSY!', 'Calculating…')), structure: () => new CellError('#BUSY!', 'Calculating…') } as unknown as Workbook['chem'];
      wb.edit('d', () => [['x', 'y'], ['1', '=MW("CCO")'], ['3', '4']].forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t))));
      expect(wb.sheet.value(1, 1)).toBeInstanceOf(CellError);
      const g = new ChartGallery(() => ({ sheet: wb.sheet, wb, sel: { range: { r1: 0, c1: 0, r2: 2, c2: 1 } } }) as never, () => undefined);
      g.toggle();
      vi.runAllTimers();
      const first = document.querySelector('.cg-item');
      expect(first).not.toBeNull();
      // (an answer arriving: the values change and the workbook is worked out again, with no edit, as chem.onAnswers does)
      const edits = wb.edits;
      answered = true;
      wb.recalc();
      expect(wb.edits).toBe(edits);
      expect(wb.sheet.value(1, 1)).toBeCloseTo(46.07, 1);
      g.refresh(true);
      vi.runAllTimers();
      expect(document.querySelector('.cg-item')).not.toBe(first);
      g.toggle();
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); }
  });

  it('a stacked chart on a log axis is not stretched by the error bar of a piece it cannot draw', () => {
    const r = recorder();
    const c = { id: 1, kind: 'column', stacked: true, at: AT, w: 400, h: 300, x: {}, y: { log: true }, legend: 'none', series: [{ y: '=S!$A$1:$A$1' }, { y: '=S!$B$1:$B$1' }] } as unknown as Chart;
    // (no source needed: plotted numbers) B's piece ends at −3, which a log axis can't show; its bar would reach 997
    drawChart(r.ctx, c, [series('A', [2]), series('B', [-3], { plus: [1000], minus: [0] })], 400, 300);
    const ticks = r.texts.map(Number).filter((n) => Number.isFinite(n));
    expect(Math.max(...ticks)).toBeLessThan(997);
  });

  it('a CIF uncertainty with a power of ten past what a number holds is not NaN', () => {
    // (no source needed: 10^(10^21) is past the largest double and 10^-(10^21) below the smallest, IEEE 754)
    expect(cifUncertainty('1e1000000000000000000000(5)')).toBe(Infinity);
    expect(cifUncertainty('1e-1000000000000000000000(5)')).toBe(0);
  });
});
