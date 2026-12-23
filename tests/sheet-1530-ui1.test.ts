// @vitest-environment jsdom
//
// The windows and menus of Sheet mode: chart settings, PubChem lookups, Find and Go To Special with
// merged cells, conditional formatting rules, tables, Function Arguments, names and themes.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Field } from '../src/ui/ask';

/** What each question of a window is answered with, over what its boxes hold (null: Cancel). */
const asked = vi.hoisted(() => ({ answers: [] as (Record<string, string> | null)[], seen: [] as { title: string; fields: { name: string; label: string; value: string }[] }[], refused: '' }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: async (title: string, fields: Field[], o?: { check?: (values: Record<string, string>) => string | null }) => {
    asked.seen.push({ title, fields });
    const a = asked.answers.shift(), got = a ? { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...a } : null;
    // (an entry the window refuses keeps it open: said there, and then canceled here)
    asked.refused = (got && o?.check?.(got)) || '';
    return asked.refused ? null : got;
  },
}));
const pubchem = vi.hoisted(() => ({ card: async (_q: unknown): Promise<unknown> => null }));
vi.mock('../src/chem/pubchem', async (orig) => ({ ...(await orig<typeof import('../src/chem/pubchem')>()), pubchemCard: (q: unknown) => pubchem.card(q) }));

import { Workbook, type Sheet } from '../src/sheet/workbook';
import { MAX_ROWS, MAX_COLS, type Range } from '../src/sheet/refs';
import { chartFromRange, type Chart, type ChartKind } from '../src/sheet/chart';
import { newCondFormat, type CfRule } from '../src/sheet/conditional';
import { newTable } from '../src/sheet/table-styles';
import { newValidation } from '../src/sheet/validation';
import { WORKBOOK_THEMES } from '../src/sheet/themes';
import { cellStyleNamed } from '../src/sheet/cell-styles';
import { functionHelp } from '../src/sheet/fn-help';
import { PubChemError } from '../src/chem/pubchem';
import { SheetCharts, withKind } from '../src/ui/sheet-chart-ui';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';
import { SheetData } from '../src/ui/sheet-data-ui';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetFormulas, argSlots, slotsText } from '../src/ui/sheet-formulas-ui';
import { SheetAnalysis } from '../src/ui/sheet-analysis-ui';
import { SheetLook } from '../src/ui/sheet-look-ui';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const key = (el: EventTarget, k: string) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e; };
const buttonNamed = (text: string, from: ParentNode = document) => [...from.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;

beforeEach(() => { asked.answers = []; asked.seen = []; });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A workbook with a view of it that holds a selection as the grid does, and a host for the windows. */
function setUp(sheets = ['Sheet1']) {
  const wb = new Workbook(sheets);
  const flashes: string[] = [];
  const view = {
    wb,
    get sheet() { return wb.sheet; },
    sel: { active: { r: 0, c: 0 }, anchor: { r: 0, c: 0 }, range: R(0, 0), more: undefined as Range[] | undefined },
    areas() { return [this.sel.range, ...(this.sel.more ?? [])]; },
    select(range: Range, active = { r: range.r1, c: range.c1 }) { this.sel = { active, anchor: active, range, more: undefined }; },
    selectCell(r: number, c: number) { const m = wb.sheet.mergeAt(r, c); this.select(m ?? R(r, c)); },
    selectAreas(a: Range[]) { this.select(a[0]); this.sel.more = a.slice(1); },
    goSheet(i: number) { wb.active = i; },
    draw() {}, focus() {}, refresh() {}, commitEdit() {}, place: () => undefined,
    editing: false, clearOfCharts: (c: unknown) => c, pickChart() {},
  };
  const host = {
    view: view as never,
    edit: (l: string, fn: (s: Sheet) => void) => wb.edit(l, () => fn(wb.sheet)),
    editSheet: (s: Sheet, l: string, fn: (s: Sheet) => void) => { wb.edit(l, () => fn(s)); return true; },
    flash: (m: string) => { flashes.push(m); },
    goTo() {},
  };
  const fill = (rows: string[][], r0 = 0, c0 = 0) => wb.edit('fill', () => rows.forEach((row, r) => row.forEach((t, c) => { if (t) wb.sheet.setInput(r0 + r, c0 + c, t); })));
  return { wb, s: wb.sheets[0], view, host, flashes, fill };
}

/** The chart tools on one chart, as a dashboard tile gives them it. */
function chartTools(kind: ChartKind, rows: string[][], change: Partial<Chart> = {}) {
  const at = setUp();
  at.fill(rows);
  let chart: Chart = { ...chartFromRange(at.s, R(0, 0, rows.length - 1, rows[0].length - 1), kind), ...change };
  const labels: string[] = [];
  const charts = new SheetCharts(at.host as never);
  charts.target = { get: () => chart, set: (c, l) => { chart = c; labels.push(l); }, remove() {} };
  return { ...at, charts, labels, get chart() { return chart; } };
}
const YIELDS = [['Ligand', 'Yield (%)'], ['A', '82'], ['B', '45']];
const TWO = [['Run', 'A', 'B'], ['r1', '10', '20'], ['r2', '30', '40']];

describe('a column chart made bars', () => {
  // (a bar chart's values run along its x axis and its categories down its y axis)
  const column: Partial<Chart> = { x: { title: 'Ligand', grid: false }, y: { title: 'Yield (%)', grid: true, min: 0, max: 100, step: 25, numFmt: '0.0' } };

  it('keeps each title, the limits and the gridlines with the values and the names', () => {
    const t = chartTools('column', YIELDS, column);
    t.charts.setKind('bar');
    expect(t.chart.x).toEqual({ title: 'Yield (%)', grid: true, min: 0, max: 100, step: 25, numFmt: '0.0' });
    expect(t.chart.y).toEqual({ title: 'Ligand', grid: false });
    t.charts.setKind('column');
    expect([t.chart.x, t.chart.y]).toEqual([column.x, column.y]);
  });

  it('and so do a line, area, combo or radar chart, by way of a pie too', () => {
    for (const k of ['line', 'area', 'combo', 'radar', 'pie'] as const) {
      const bars = withKind({ ...chartTools(k, YIELDS).chart, ...column }, 'bar');
      expect([bars.x.title, bars.x.max, bars.y.title]).toEqual(['Yield (%)', 100, 'Ligand']);
      const back = withKind(withKind(bars, 'pie'), 'column');
      expect([back.x.title, back.y.title, back.y.max]).toEqual(['Ligand', 'Yield (%)', 100]);
    }
  });

  it('gridlines nobody set stay across the values', () => {
    const bars = withKind({ ...chartTools('column', YIELDS).chart, x: {}, y: {} }, 'bar');
    expect([bars.x.grid, bars.y.grid]).toEqual([true, false]);
  });

  it('100% stacked: the titles change places and the limits are set again', () => {
    const c = { ...chartTools('column', TWO).chart, stacked: true, percent: true, x: { title: 'Run' }, y: { title: 'Share', min: 0, max: 0.5, numFmt: '0%' } };
    const bars = withKind(c, 'bar');
    expect([bars.stacked, bars.percent]).toEqual([true, true]);
    expect(bars.x).toEqual({ title: 'Share', grid: true });
    expect(bars.y).toEqual({ title: 'Run', grid: false });
  });

  it('a dashboard tile\'s automatic title goes with the values too', () => {
    const wb = setUp();
    wb.fill(YIELDS);
    const start = { ...chartFromRange(wb.s, R(0, 0, 2, 1), 'column'), x: { title: 'Ligand' }, y: { title: 'Average of Yield (%)' } };
    wb.wb.edit('dash', () => wb.s.setDashboard({ cols: 24, tiles: [{ id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart: start, group: 'average' }] } as never));
    const charts = new SheetCharts(wb.host as never);
    const put = (id: number, patch: object, label: string) => wb.wb.edit(label, () => wb.s.setDashboard({ ...wb.s.dashboard!, tiles: wb.s.dashboard!.tiles.map((x) => (x.id === id ? { ...x, ...patch } : x)) } as never));
    const dui = new DashboardUi({ ...wb.host, charts, view: { wb: wb.wb, sheet: wb.s, dash: { update: put } } } as never);
    dui.bindChart(1);
    charts.setKind('bar');
    expect([charts.chart!.x.title, charts.chart!.y.title]).toEqual(['Average of Yield (%)', 'Ligand']);
  });
});

describe('the chart menu', () => {
  it('opens its lists where the menu is, on a dashboard tile too', () => {
    const t = chartTools('column', YIELDS);
    const opened: [string, number, number][] = [];
    for (const m of ['typeMenu', 'fitMenu', 'legendMenu', 'paletteMenu', 'errorsMenu'] as const) t.charts[m] = (x, y) => { opened.push([m, x, y]); };
    // (a sheet's chart was right-clicked before)
    t.charts.contextMenu(5, 6);
    const dui = new DashboardUi({ ...t.host, charts: t.charts, view: { wb: t.wb, sheet: t.s, dash: { pickedTile: { id: 1, kind: 'chart', chart: t.chart } } } } as never);
    const target = t.charts.target;
    dui.bindChart = () => { t.charts.target = target; };
    for (const name of ['Change Chart Type ▸', 'Fit Line ▸', 'Legend ▸', 'Colors ▸', 'Error Bars ▸']) { dui.contextMenu(300, 200); buttonNamed(name).click(); }
    expect(opened).toEqual([['typeMenu', 300, 200], ['fitMenu', 300, 200], ['legendMenu', 300, 200], ['paletteMenu', 300, 200], ['errorsMenu', 300, 200]]);
  });

  it('grays Axes… for the charts that have none, and the command only says so there', async () => {
    const on = (k: ChartKind) => chartTools('column', YIELDS, { kind: k }).charts.menuItems(0, 0).find((m) => m?.[0] === 'Axes…')![2];
    expect((['pie', 'treemap', 'sankey', 'decomp', 'column', 'bar', 'scatter', 'radar', 'box'] as const).map(on)).toEqual([false, false, false, false, true, true, true, true, true]);
    const t = chartTools('column', YIELDS, { kind: 'treemap' });
    asked.answers = [{ ymin: '5' }];
    await t.charts.axes();
    expect([asked.seen.length, t.labels.length]).toEqual([0, 0]);
    // (the ribbon's Axes button says why)
    expect(t.flashes).toEqual(['This type of chart has no axes.']);
  });

  it('the Colors list in the panel recolors a series with a color of its own, as the Colors menu does', () => {
    const own = (c: Chart): Chart => ({ ...c, series: c.series.map((s, i) => (i ? s : { ...s, color: '#ff0000' })) });
    const start = own(chartTools('column', TWO).chart);
    const a = chartTools('column', TWO, start), b = chartTools('column', TWO, start);
    const list = a.charts.panel(a.chart).find((r) => r.firstChild?.textContent === 'Colors')!.querySelector('select')!;
    list.value = 'safe';
    list.dispatchEvent(new Event('change'));
    b.charts.paletteMenu(0, 0);
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((x) => x.textContent!.includes(list.selectedOptions[0].text))!.click();
    expect(a.chart.palette).toBe('safe');
    expect(a.chart.series[0].color).toBeUndefined();
    expect(a.chart).toEqual(b.chart);
  });

  it('Custom (From Cells) leaves the bars of a series with a blank box unless they came from cells', async () => {
    const run = async (kind: 'percent' | 'cells') => {
      const t = chartTools('column', TWO);
      t.charts.target!.set({ ...t.chart, series: t.chart.series.map((s, i) => (i ? { ...s, errors: kind === 'cells' ? { kind, plus: '=Sheet1!$C$2:$C$3' } : { kind, value: 5 } } : s)) }, '');
      asked.answers = [{ p0: 'B2:B3', p1: '' }];
      await (t.charts as unknown as { cellErrors(): Promise<void> }).cellErrors();
      return t.chart.series.map((s) => s.errors);
    };
    expect(await run('percent')).toEqual([{ kind: 'cells', plus: '=Sheet1!$B$2:$B$3' }, { kind: 'percent', value: 5 }]);
    expect(await run('cells')).toEqual([{ kind: 'cells', plus: '=Sheet1!$B$2:$B$3' }, undefined]);
  });
});

describe('a PubChem lookup that fails partway', () => {
  const NAMES = ['aspirin', 'caffeine', 'phenol', 'aniline', 'toluene'];
  /** Look the names in A1:A5 up; the third one (and any after) fails. */
  async function lookUp(refresh: boolean, failAt = 3) {
    const t = setUp();
    t.fill(NAMES.map((n) => [n]));
    t.view.select(R(0, 0, 4, 0));
    const card = (n: string, cid: number) => ({ cid, name: n, fields: { Name: n } });
    if (refresh) t.wb.edit('cards', () => NAMES.forEach((n, i) => t.s.setCompound(i, 0, card(n, i + 1) as never)));
    let n = 0;
    pubchem.card = async () => { n++; if (n >= failAt) throw new PubChemError('PubChem is busy.'); return card('x', n); };
    await new SheetCompounds(t.host as never).convert(false, refresh);
    return t;
  }

  it.each([[false, 'Converted 2 compounds.'], [true, 'Refreshed 2 compounds.']])('says so with what was done, and how many cells are left (refresh: %s)', async (refresh, done) => {
    const t = await lookUp(refresh);
    // the third of five failed: it and the two after it were not looked up
    expect(t.flashes.at(-1)).toContain(`${done} PubChem is busy. 3 of 5 cells were not looked up.`);
  });

  it('and when nothing was found before it', async () => {
    const t = await lookUp(false, 1);
    expect(t.flashes.at(-1)).toBe('PubChem is busy. 5 of 5 cells were not looked up.');
    expect(t.s.cell(0, 0)?.compound).toBeUndefined();
  });
});

describe('a merged cell selected on its own', () => {
  /** A title merged over A1:D1 with matches under it. */
  function merged() {
    const t = setUp();
    t.fill([['Yield'], ['Yield A', '12'], ['x', ''], ['Yield B', '30']]);
    t.wb.edit('merge', () => t.s.setMerges([R(0, 0, 0, 3)]));
    t.view.selectCell(0, 0);
    expect(t.view.sel.range).toEqual(R(0, 0, 0, 3));
    const data = new SheetData(t.host as never);
    (data as unknown as { lastFind: unknown }).lastFind = { text: 'Yield', replace: 'Conversion', matchCase: false, whole: false, lookIn: 'formulas', byColumns: false, within: 'sheet' };
    return { ...t, data, status: document.createElement('p') };
  }

  it('Find Next goes on past it, and Replace All works on the whole sheet', () => {
    const { data, view, status, s, wb } = merged();
    data.findNext(status);
    expect(view.sel.range).toEqual(R(1, 0));
    data.findNext(status);
    expect(view.sel.range).toEqual(R(3, 0));
    data.findNext(status);
    expect(view.sel.range).toEqual(R(0, 0, 0, 3));
    (data as unknown as { replaceAll(s: HTMLElement): void }).replaceAll(status);
    expect([0, 1, 3].map((r) => s.cell(r, 0)?.input)).toEqual(['Conversion', 'Conversion A', 'Conversion B']);
    wb.undo();
    expect([0, 1, 3].map((r) => s.cell(r, 0)?.input)).toEqual(['Yield', 'Yield A', 'Yield B']);
  });

  it('a larger block is still searched on its own', () => {
    const { data, view, status } = merged();
    view.select(R(0, 0, 1, 3));
    data.findNext(status);
    data.findNext(status);
    data.findNext(status);
    expect(view.sel.range).toEqual(R(0, 0, 1, 3));
    expect(status.textContent).toContain('2 found');
  });

  it('Go To Special looks on the whole sheet', () => {
    const { data, view } = merged();
    data.goToSpecial();
    const w = document.querySelector('dialog')!;
    const pick = [...w.querySelectorAll<HTMLInputElement>('input[type=radio]')].find((i) => i.closest('label')?.textContent?.trim() === 'Constants')!;
    pick.checked = true;
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    w.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    // the six constants typed: A1, A2, B2, A3, A4 and B4
    expect(view.areas().reduce((n, a) => n + (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1), 0)).toBe(6);
  });

  it('charts and Format as Table take the cells around it', async () => {
    const t = setUp();
    t.fill([['Yields'], ['Run', 'Yield'], ['A', '12'], ['B', '30']]);
    t.wb.edit('merge', () => t.s.setMerges([R(0, 0, 0, 1)]));
    t.view.selectCell(0, 0);
    new SheetCharts(t.host as never).insert('column');
    expect(t.s.charts[0].series[0].y).toMatch(/^=Sheet1!\$B\$\d:\$B\$4$/);
    await new SheetFormatting(t.host as never).formatAsTable('none');
    expect(asked.seen.at(-1)!.fields[0].value).toBe('A1:B4');
  });

  it('gives Goal Seek its first cell, and a block still gives the block', () => {
    const t = setUp();
    t.fill([['=B2*2', ''], ['', '3']]);
    t.wb.edit('merge', () => t.s.setMerges([R(1, 1, 1, 2)]));
    const ui = new SheetAnalysis(t.host as never);
    ui.goalSeekWindow();
    const by = [...document.querySelectorAll<HTMLInputElement>('input.ref-box')][1];
    by.focus();
    by.dispatchEvent(new FocusEvent('focus'));
    t.view.selectCell(1, 1);
    ui.selectionChanged();
    expect(by.value).toBe('$B$2');
    t.view.select(R(1, 1, 2, 2));
    ui.selectionChanged();
    expect(by.value).toBe('$B$2:$C$3');
  });
});

type Fmt = SheetFormatting & { highlight(k: string): Promise<void>; topBottom(b: boolean, p: boolean): Promise<void>; average(b: boolean): Promise<void>; clear(w: string): void; add(r: CfRule, l: string): void };
const formatting = (host: unknown) => new SheetFormatting(host as never) as unknown as Fmt;
const RED = { fill: '#ffc7ce', color: '#9c0006' };

describe('conditional formatting rules', () => {
  const marked = (s: Sheet, col: number, rows: number[]) => rows.filter((r) => !!s.condLook(r, col)?.fill);

  it('a cell typed as the value (=$D$1) is compared with, in Highlight Cells and in New Rule', async () => {
    const t = setUp();
    // yields as percentages, and the limit in D1
    t.fill([['Yield', '', '', '50%'], ['82%'], ['40%'], ['50%']]);
    t.view.select(R(1, 0, 3, 0));
    const fmt = formatting(t.host);
    asked.answers = [{ a: '=$D$1', look: '0' }];
    await fmt.highlight('lt');
    expect(marked(t.s, 0, [1, 2, 3])).toEqual([2]);
    // (it follows the cell)
    t.wb.edit('limit', () => t.s.setInput(0, 3, '90%'));
    expect(marked(t.s, 0, [1, 2, 3])).toEqual([1, 2, 3]);
    t.wb.undo();
    t.wb.undo();
    expect(t.s.condFormats).toEqual([]);
    asked.answers = [{ op: 'between', a: '=D1', b: '1' }];
    await fmt.ruleDialog({ kind: 'cells', op: 'gt', value: 0, look: RED });
    // A2 reads D1, A3 D2 (empty, 0), A4 D3 (0), each up to 1, so 40% and 50% are between and 82% is
    expect(marked(t.s, 0, [1, 2, 3])).toEqual([1, 2, 3]);
    // it survives the .xlsx
    const back = (await readXlsx(await writeXlsx(t.wb, {} as XlsxPictures))).book.sheets[0];
    expect(back.condFormats[0].rule).toEqual(t.s.condFormats[0].rule);
  });

  it('text beside a typed cell is compared as text, and a formula that can\'t be read is refused with a message', async () => {
    const t = setUp();
    t.fill([['say "x"'], ['y']]);
    t.view.select(R(0, 0, 1, 0));
    const fmt = formatting(t.host);
    asked.answers = [{ a: 'say "x"', b: '=A1', look: '0' }];
    await fmt.highlight('between');
    expect(t.s.condFormats[0].rule).toMatchObject({ kind: 'formula', formula: '=OR(AND(A1>=("say ""x"""),A1<=(A1)),AND(A1>=(A1),A1<=("say ""x""")))' });
    // (each cell against that text and its own copy of the reference, itself here: both are between the two)
    expect(marked(t.s, 0, [0, 1])).toEqual([0, 1]);
    for (const a of ['=', '=(1']) {
      asked.answers = [{ a, look: '0' }];
      await fmt.highlight('gt');
      expect(t.s.condFormats).toHaveLength(1);
      expect(asked.refused).toContain('can\'t be read');
    }
  });

  it('a scale, bar or icon limit typed as 50% or 1,000 is that number', async () => {
    const t = setUp();
    asked.answers = [{ tmin: 'num', vmin: '50%', tmax: 'num', vmax: '1,000' }, { tmin: 'percent', vmin: '50%', tmax: 'percentile', vmax: '90' }];
    const fmt = formatting(t.host);
    await fmt.ruleDialog({ kind: 'bar', color: '#638ec6' });
    expect(t.s.condFormats[0].rule).toMatchObject({ min: { type: 'num', value: 0.5 }, max: { type: 'num', value: 1000 } });
    await fmt.ruleDialog({ kind: 'bar', color: '#638ec6' });
    expect(t.s.condFormats[0].rule).toMatchObject({ min: { type: 'percent', value: 50 }, max: { type: 'percentile', value: 90 } });
  });

  it('go on every block selected, whole columns as far as they are filled', async () => {
    const t = setUp();
    t.fill([['1', '', '2', '', '3'], ['4', '', '5', '', '6']]);
    t.view.selectAreas([R(0, 4, MAX_ROWS - 1, 4), R(0, 0, 1, 0), R(0, 2, 1, 2)]);
    const fmt = formatting(t.host);
    fmt.add({ kind: 'bar', color: '#638ec6' }, 'Data Bars');
    expect(t.s.condFormats[0].ranges).toEqual([R(0, 4, 1, 4), R(0, 0, 1, 0), R(0, 2, 1, 2)]);
    asked.answers = [{}];
    await fmt.topBottom(false, false);
    expect(asked.seen[0].fields.find((f) => f.name === 'range')!.value).toBe('E1:E2, A1:A2, C1:C2');
    // (one rule over all of them: the ten highest of the six numbers together)
    expect(t.s.condFormats[0].ranges).toHaveLength(3);
  });

  it('Clear Rules from Selected Cells clears every block selected, in one step', () => {
    const t = setUp();
    const rule = newCondFormat([R(0, 0, 9, 3)], { kind: 'blank', look: RED });
    t.wb.edit('cf', () => t.s.setCondFormats([rule, newCondFormat([R(0, 1, 9, 1)], { kind: 'blank', look: RED })]));
    t.view.selectAreas([R(0, 1, 9, 1), R(0, 3, 9, 3)]);
    formatting(t.host).clear('selection');
    // (the rule on B1:B10 alone is gone)
    expect(t.s.condFormats.map((x) => x.ranges)).toEqual([[R(0, 0, 9, 0), R(0, 2, 9, 2)]]);
    t.wb.undo();
    expect(t.s.condFormats).toHaveLength(2);
  });

  it('the formula window names the cell the formula is read from', async () => {
    const t = setUp();
    const cf = newCondFormat([R(1, 3, 8, 3), R(1, 1, 8, 1)], { kind: 'formula', formula: '=B2>5', look: RED });
    const fmt = formatting(t.host);
    asked.answers = [null, null];
    await fmt.ruleDialog(cf.rule, cf);
    expect(asked.seen[0].fields[0]).toMatchObject({ label: 'Formula for B2', value: '=B2>5' });
    // a new rule on D2:D9 and B2:B9: its formula starts from B2 as well
    t.view.selectAreas([R(1, 3, 8, 3), R(1, 1, 8, 1)]);
    asked.answers = [{ kind: 'formula' }, null];
    await fmt.ruleDialog(null);
    expect(asked.seen.at(-1)!.fields[0]).toMatchObject({ label: 'Formula for B2', value: '=B2>0' });
  });

  it('Top/Bottom and Above/Below Average say so when the range can\'t be read', async () => {
    const t = setUp();
    const fmt = formatting(t.host);
    for (const run of [() => fmt.topBottom(false, false), () => fmt.average(true)]) {
      asked.answers = [{ range: 'B2-B20' }];
      await run();
      expect(t.flashes.pop()).toBe('The "Applies to" cells don\'t read as a range (like B2:B20).');
    }
    expect(t.s.condFormats).toEqual([]);
  });
});

describe('tables', () => {
  it('after a table style is picked, Escape goes to the window that opens', async () => {
    const t = setUp();
    const fmt = formatting(t.host);
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard);
    for (const pick of ['.tg-grid button', '.tg-none']) {
      const picked: string[] = [];
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => () => undefined, set: () => true }) as never);
      fmt.tableMenu(0, 0, (st) => picked.push(st));
      await tick();
      document.querySelector<HTMLButtonElement>(pick)!.click();
      expect(picked).toHaveLength(1);
      heard.mockClear();
      expect(key(document.body, 'Escape').defaultPrevented).toBe(false);
      expect(heard).toHaveBeenCalledTimes(1);
      // (Escape with the gallery open closes it only)
      fmt.tableMenu(0, 0, () => {});
      await tick();
      heard.mockClear();
      key(document.body, 'Escape');
      expect(document.querySelector('.table-gallery')).toBeNull();
      expect(heard).not.toHaveBeenCalled();
    }
    document.body.removeEventListener('keydown', heard);
  });

  it('Format as Table without headers leaves a list beside the cells where it is', async () => {
    const t = setUp();
    t.fill(Array.from({ length: 9 }, (_, i) => [`A${i}`, String(i)]), 1, 0);
    t.fill(Array.from({ length: 10 }, (_, i) => [`F${i}`]), 0, 5);
    t.view.select(R(1, 0, 9, 1));
    asked.answers = [{ header: 'false' }];
    await formatting(t.host).formatAsTable('none');
    expect(t.s.cell(1, 5)?.input).toBe('F1');
    expect(t.s.tables).toEqual([]);
    expect(t.flashes.at(-1)).toContain('The header row has no room');
    // with nothing beside it, the header row goes in
    t.wb.edit('clear', () => t.s.clear(R(0, 5, 9, 5), 'all'));
    asked.answers = [{ header: 'false' }];
    await formatting(t.host).formatAsTable('none');
    expect(t.s.tables[0].range).toEqual(R(1, 0, 10, 1));
    expect([t.s.cell(1, 0)?.input, t.s.cell(2, 0)?.input]).toEqual(['Column1', 'A0']);
  });

  it('Convert to Range keeps what the cells show, over a formatted column and past hidden rows', () => {
    const t = setUp();
    t.fill([['a', 'b', 'c'], ...Array.from({ length: 6 }, (_, i) => [String(i), '1'])]);
    t.wb.edit('look', () => {
      t.s.patchStyle(R(0, 2, MAX_ROWS - 1, 2), { fill: '#ffff00' });
      t.s.setTables([newTable(R(0, 0, 6, 2), [], 'TableStyleMedium2')]);
      t.s.setRowHidden(2, true);
    });
    const shown = () => Array.from({ length: 7 }, (_, r) => [0, 1, 2].map((c) => t.s.shownStyleAt(r, c)?.fill));
    const before = shown();
    expect(before[3][2]).toBe('#ffff00');
    formatting(t.host).convertToRange(t.s.tables[0]);
    expect(t.s.tables).toEqual([]);
    expect(shown()).toEqual(before);
    t.wb.undo();
    expect(shown()).toEqual(before);
  });

  it('the Totals Row of a table with no header row counts its first record', () => {
    const t = setUp();
    t.fill([['A', '10'], ['B', '20'], ['C', '30'], ['D', '40']]);
    t.wb.edit('table', () => t.s.setTables([newTable(R(0, 0, 3, 1), [], 'TableStyleLight1', false)]));
    formatting(t.host).toggleTotals(t.s.tables[0]);
    expect(t.s.cell(4, 1)?.input).toBe('=SUBTOTAL(109,B1:B4)');
    // 10 + 20 + 30 + 40
    expect(t.s.value(4, 1)).toBe(100);
  });
});

describe('Function Arguments', () => {
  const update = (name: string, given: string[], change: (slots: ReturnType<typeof argSlots>) => void = () => {}) => {
    const slots = argSlots(functionHelp().get(name)!.args, given);
    change(slots);
    return slotsText(name, slots);
  };

  it('Update without a change keeps an empty last argument', () => {
    const t = setUp();
    // sorted down but for the exact match asked for: 2 is found exactly, where an approximate match differs
    t.fill([['3', 'three', '', '', '2'], ['1', 'one'], ['2', 'two']]);
    t.wb.edit('f', () => t.s.setInput(0, 6, '=VLOOKUP(E1,A:B,2,)'));
    expect(t.s.value(0, 6)).toBe('two');
    t.view.select(R(0, 6));
    new SheetFormulas(t.host as never).insertFunction();
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(t.s.cell(0, 6)?.input).toBe('=VLOOKUP(E1, A:B, 2, )');
    expect(t.s.value(0, 6)).toBe('two');
  });

  it('keeps as many empty ones as the formula had, not the ones cleared or never given', () => {
    expect(update('IF', ['A1', '1', ''])).toBe('IF(A1, 1, )');
    expect(update('IF', ['A1', '1'])).toBe('IF(A1, 1)');
    expect(update('IF', ['A1', '1', '2'], (s) => { s[2].value = ''; })).toBe('IF(A1, 1)');
    // a repeating argument's (CHOOSE), and one filled in after all
    expect(update('CHOOSE', ['3', '"a"', '', ''])).toBe('CHOOSE(3, "a", , )');
    expect(update('IF', ['A1', '1', ''], (s) => { s[2].value = '0'; })).toBe('IF(A1, 1, 0)');
  });
});

describe('names', () => {
  it('going to a name on another sheet waits while a typed entry\'s alert is open', () => {
    stubBrowser();
    const { wb, priv } = rig(['Sheet1', 'Sheet2']);
    wb.edit('names', () => {
      wb.setNames([{ name: 'Yields', formula: '=Sheet2!$A$1:$A$5' }]);
      wb.sheets[0].setInput(3, 3, 'here');
      wb.sheets[1].setInput(0, 0, 'Yields to find');
      wb.sheets[0].setValidations([newValidation([R(0, 0)], { kind: 'whole', op: 'lessThan', value1: '10' })]);
    });
    const formulas = Object.values(priv).find((x) => x instanceof SheetFormulas) as SheetFormulas;
    const view = priv.view;
    view.selectCell(0, 0);
    view.editCell('500');
    expect(formulas.goToName('Yields')).toBe(true);
    // the entry is still being asked about, on its own sheet, with its own cell selected
    expect(wb.active).toBe(0);
    expect(view.sel.range).toEqual(R(0, 0));
  });

  it('a match on another sheet, too', () => {
    const t = setUp(['Sheet1', 'Sheet2']);
    t.wb.edit('fill', () => t.wb.sheets[1].setInput(4, 2, 'phenol'));
    const data = new SheetData(t.host as never);
    (data as unknown as { lastFind: unknown }).lastFind = { text: 'phenol', replace: '', matchCase: false, whole: false, lookIn: 'values', byColumns: false, within: 'workbook' };
    // (the view stays where it is while the alert is open)
    t.view.goSheet = () => {};
    data.findNext(document.createElement('p'));
    expect(t.view.sel.range).toEqual(R(0, 0));
  });

  it('Name Manager\'s rows are picked with Enter and Space, and keep the keys', () => {
    const t = setUp();
    t.wb.edit('names', () => t.wb.setNames([{ name: 'Amounts', formula: '=Sheet1!$A$1' }, { name: 'Yields', formula: '=Sheet1!$B$1' }]));
    new SheetFormulas(t.host as never).nameManager();
    const rows = () => [...document.querySelectorAll<HTMLElement>('.nm-table tbody tr')];
    const edit = buttonNamed('Edit…');
    expect(edit.disabled).toBe(true);
    for (const [i, k] of [[1, 'Enter'], [0, ' ']] as const) {
      rows()[i].focus();
      expect(key(rows()[i], k).defaultPrevented).toBe(true);
      expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(rows().map((_, j) => String(j === i)));
      expect(document.activeElement).toBe(rows()[i]);
      expect([edit.disabled, buttonNamed('Delete').disabled]).toEqual([false, false]);
    }
  });
});

describe('changing the theme', () => {
  it('changes cell styles on whole columns, whole rows and large blocks, undone in one step', () => {
    const t = setUp();
    const look = new SheetLook(t.host as never);
    const NAME = '20% - Accent1';
    const old = cellStyleNamed(NAME)!.look(look.theme).fill;
    for (const range of [R(0, 1, MAX_ROWS - 1, 1), R(4, 0, 4, MAX_COLS - 1), R(100, 10, 1600, 60)]) { t.view.select(range); look.applyCellStyle(NAME); }
    // (a column filled by hand on top of the style keeps its fill)
    t.view.select(R(0, 5, MAX_ROWS - 1, 5));
    look.applyCellStyle(NAME);
    t.wb.edit('fill', () => t.s.patchStyle(R(0, 5, MAX_ROWS - 1, 5), { fill: '#ffff00' }));
    const fills = () => [t.s.styleAt(5000, 1), t.s.styleAt(4, 90), t.s.styleAt(300, 40), t.s.styleAt(5000, 5)].map((x) => x?.fill);
    expect(t.s.rangeStyles.length).toBeGreaterThan(0);
    expect(fills()).toEqual([old, old, old, '#ffff00']);
    const next = WORKBOOK_THEMES.find((x) => cellStyleNamed(NAME)!.look(x).fill !== old)!;
    const now = cellStyleNamed(NAME)!.look(next).fill;
    look.setTheme(next, 'Theme');
    expect(fills()).toEqual([now, now, now, '#ffff00']);
    t.wb.undo();
    expect(fills()).toEqual([old, old, old, '#ffff00']);
  });
});
