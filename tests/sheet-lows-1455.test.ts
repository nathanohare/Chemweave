// @vitest-environment jsdom
//
// Spreadsheet engine and screens, low items (batch 1455): a log axis padded from bounds it can't
// have, the Notes Page's bold kept on the right one of two alike characters, a scatter chart tile
// from an earlier version cleared of its rows' combining, a table tile's row limit from a file,
// the fill handle's drag and the last row, Structure from Name and other commands that read the
// cells with typing still open, the structure panel's drawing style, the Chart Pane's refusal to
// chart data too large, an HRMS error that isn't a number, and names that use each other many
// times over. Values are the tests' own cells, names and settings (no chemistry values).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { NotesPageView } from '../src/ui/notes-page-view';
import { padLog } from '../src/render/chart-draw';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, resolveSource, chartOfColumns, AGGREGATE_NAMES, TABLE_ROWS, type Tile, type Dashboard, type ChartTile, type TableTile, type GalleryTile } from '../src/sheet/dashboard';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { DashboardView, type DashHost } from '../src/ui/dashboard-view';
import { MAX_ROWS } from '../src/sheet/refs';
import { ERR } from '../src/sheet/values';
import { hrmsCalc, monoisotopic, outOfTolerance, ppmText, type HrmsResult } from '../src/si/checks';
import { infoFromCounts } from '../src/si/chem';
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { openChartPane, closeChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { SheetView } from '../src/ui/sheet-view';
import { countCalls } from './matrix';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

const noop = () => undefined;

// ---------------------------------------------------------------- the log axis's padding

describe('a log axis padded at its ends', () => {
  it('gives back bounds it can\'t have as they are, never infinite or not-a-number ones', () => {
    for (const [lo, hi] of [[0, 100], [-5, 10], [Number.NaN, 10], [1, Infinity]]) {
      const got = padLog(lo, hi, 0.12);
      expect(got, `${lo} to ${hi}`).toEqual([lo, hi]);
    }
    // (ends near the largest and smallest numbers: that end stays as it is, the other gets its room)
    const [big0, big1] = padLog(1, 1e305, 0.12);
    expect(big0).toBeGreaterThan(0);
    expect(big0).toBeLessThan(1);
    expect(big1).toBe(1e305);
    expect(padLog(Number.MIN_VALUE, 1, 0.12)[0]).toBe(Number.MIN_VALUE);
    // (no source needed: 1 to 100 spans two decades, padded by 12% of them, 10^0.24, at each end)
    const [a, b] = padLog(1, 100, 0.12);
    expect(a).toBeCloseTo(1 / 10 ** 0.24, 12);
    expect(b).toBeCloseTo(100 * 10 ** 0.24, 9);
  });
});

// ---------------------------------------------------------------- Notes Page

describe('Notes Page view: deleting one of two alike characters', () => {
  const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
  beforeEach(() => { (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d; });

  it('takes the look of the one deleted away, not the other\'s, as typing in a cell does', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('title-content' as never);
    // "aa": the first bold, the second plain
    d.setNotes('aa', 0, { text: 'aa', runs: [{ text: 'a', bold: true }, { text: 'a' }] });
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new NotesPageView(parent, { deck: () => d, open: noop });
    view.show(true);
    const ta = parent.querySelector<HTMLTextAreaElement>('textarea.np-notes')!;
    expect(ta.value).toBe('aa');
    ta.focus();
    // Delete with the cursor at the start takes the first (bold) a away
    ta.value = 'a';
    ta.setSelectionRange(0, 0);
    ta.dispatchEvent(new Event('input'));
    ta.dispatchEvent(new Event('blur'));
    expect(d.slides[0].notes).toBe('a');
    expect((d.slides[0].notesLook?.runs ?? []).some((r) => r.bold)).toBe(false);
    // and Backspace after the second takes that one: the bold one stays
    d.setNotes('aa', 0, { text: 'aa', runs: [{ text: 'a', bold: true }, { text: 'a' }] });
    view.show(false);
    view.show(true);
    const again = parent.querySelector<HTMLTextAreaElement>('textarea.np-notes')!;
    again.focus();
    again.value = 'a';
    again.setSelectionRange(1, 1);
    again.dispatchEvent(new Event('input'));
    again.dispatchEvent(new Event('blur'));
    expect(d.slides[0].notesLook?.runs).toEqual([{ text: 'a', bold: true }]);
    view.show(false);
    parent.remove();
  });

  it('typing after Undo took back bold (the words the same) keeps it taken back, and Redo\'s bold is kept', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('title-content' as never);
    d.setNotes('ab', 0);
    d.setNotes('ab', 0, { text: 'ab', runs: [{ text: 'ab', bold: true }] });
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new NotesPageView(parent, { deck: () => d, open: noop });
    view.show(true);
    const ta = parent.querySelector<HTMLTextAreaElement>('textarea.np-notes')!;
    const type = (text: string) => {
      ta.value = text;
      ta.setSelectionRange(text.length, text.length);
      ta.dispatchEvent(new Event('input'));
      ta.dispatchEvent(new Event('blur'));
    };
    const bold = () => (d.slides[0].notesLook?.runs ?? []).filter((r) => r.bold).map((r) => r.text).join('');
    expect(bold()).toBe('ab');
    d.undo();
    view.sync();
    expect([ta.value, bold()]).toEqual(['ab', '']);
    d.redo();
    expect(bold()).toBe('ab');
    d.undo();
    type('abc');
    expect([d.slides[0].notes, bold()]).toEqual(['abc', '']);
    // and bold put back by Redo is kept by what is typed next
    d.setNotes('abc', 0, { text: 'abc', runs: [{ text: 'abc', bold: true }] });
    d.undo();
    ta.dispatchEvent(new Event('input'));
    d.redo();
    expect(bold()).toBe('abc');
    type('ab');
    expect([d.slides[0].notes, bold()]).toEqual(['ab', 'ab']);
    view.show(false);
    parent.remove();
  });
});

// ---------------------------------------------------------------- dashboards

/** A table T1 (Name, Group, Score) of `rows` rows on the first sheet; the dashboard goes on the second. */
function workbook(rows: number): Workbook {
  const wb = new Workbook(['Data', 'Dash']);
  const s = wb.sheets[0];
  wb.edit('fill', () => {
    s.setInput(0, 0, 'Name'); s.setInput(0, 1, 'Group'); s.setInput(0, 2, 'Score');
    for (let r = 1; r <= rows; r++) { s.setInput(r, 0, `Row ${r}`); s.setInput(r, 1, r % 2 ? 'odd' : 'even'); s.setInput(r, 2, String(r % 7)); }
    s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: rows, c2: 2 }, []), name: 'T1' }]);
  });
  return wb;
}

/** The dashboard's panel over the dashboard sheet, each change one undoable step. */
function ui(wb: Workbook, dash: Dashboard) {
  const sheet = wb.sheets[1];
  sheet.dashboard = dash;
  let picked: Tile | null = null;
  const change = (d: Dashboard) => wb.edit('change', () => sheet.setDashboard(d));
  const view = {
    sheet, wb, place: () => undefined, focus: () => undefined,
    dash: {
      get pickedTile() { return picked; },
      pick: (id: number) => { picked = sheet.dashboard!.tiles.find((t) => t.id === id) ?? null; },
      update: (id: number, patch: Partial<Tile>) => { const d = sheet.dashboard!; change({ ...d, tiles: d.tiles.map((t) => (t.id === id ? ({ ...t, ...patch } as Tile) : t)) }); picked = sheet.dashboard!.tiles.find((t) => t.id === id) ?? null; },
      remove: () => undefined,
    },
  };
  const charts = { menuItems: () => [], panel: () => [], target: null };
  const dui = new DashboardUi({ view, charts, flash: () => undefined } as never);
  return { dui, sheet, pick: (t: Tile) => view.dash.pick(t.id) };
}

// (a row's label may carry an "i" tip after its words)
const rowNamed = (els: HTMLElement[], label: string) => els.find((el) => (el.querySelector(':scope > span')?.textContent ?? '').startsWith(label));

let frames: FrameRequestCallback[] = [];
/** The tile drawn by the dashboard view, on the dashboard sheet. */
const show = (wb: Workbook, tile: Tile) => {
  frames = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  wb.sheets[1].dashboard = { ...newDashboard(), tiles: [tile] };
  const h = { wb, zoom: 1, structureBox: () => ({ w: 1, h: 1 }), structureBitmap: () => null, setDashboard: () => {}, picked: () => {}, open: () => {}, contextMenu: () => {}, flash: () => {}, key: () => false } as DashHost;
  const view = new DashboardView(document.body, h);
  view.show(wb.sheets[1]);
  for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); }
  vi.unstubAllGlobals();
  return view.el;
};

describe('a scatter chart tile saved by an earlier version with its rows combined', () => {
  it('offers to clear the combining and the "Average" axis title it gave, in one step; a title typed by hand stays', () => {
    for (const typed of [undefined, 'Best score']) {
      const wb = workbook(6);
      const chart = chartOfColumns(resolveSource(wb, { table: 'T1' })!, 'scatter', 'Name', ['Score'], 105);
      const title = typed ?? `${AGGREGATE_NAMES.average} Score`;
      const old: ChartTile = { id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart: { ...chart, y: { ...chart.y, title } }, group: 'average' };
      const { dui, sheet, pick } = ui(wb, { ...newDashboard(), tiles: [old] });
      pick(old);
      const same = rowNamed(dui.panel(), 'Same labels');
      expect(same, 'the Same labels row').toBeTruthy();
      const sel = same!.querySelector('select')!;
      sel.value = '';
      sel.dispatchEvent(new Event('change'));
      const now = sheet.dashboard!.tiles[0] as ChartTile;
      expect(now.group).toBeUndefined();
      expect(now.chart.y.title).toBe(typed);
      wb.undo();
      expect((sheet.dashboard!.tiles[0] as ChartTile).group).toBe('average');
      // (one with nothing combined has no such row: a scatter chart shows every row)
      pick(sheet.dashboard!.tiles[0]);
      wb.edit('t', () => sheet.setDashboard({ ...sheet.dashboard!, tiles: [{ ...old, group: undefined }] }));
      pick(sheet.dashboard!.tiles[0]);
      expect(rowNamed(dui.panel(), 'Same labels')).toBeUndefined();
      // (a file's combining this version doesn't know is named without "undefined", and cleared in the same way)
      for (const odd of ['mode', 'toString']) {
        wb.edit('t', () => sheet.setDashboard({ ...sheet.dashboard!, tiles: [{ ...old, group: odd as never }] }));
        pick(sheet.dashboard!.tiles[0]);
        const list = rowNamed(dui.panel(), 'Same labels')!.querySelector('select')!;
        expect([...list.options].map((o) => o.text), odd).toEqual(['One point per row', 'Rows combined (earlier version)']);
        list.value = '';
        list.dispatchEvent(new Event('change'));
        expect((sheet.dashboard!.tiles[0] as ChartTile).group).toBeUndefined();
      }
    }
  });
});

describe('a table tile with a row limit from a file', () => {
  it('with a limit of 0, below 0 or not a number, shows the usual number of rows; and says "1 more row"', () => {
    const wb = workbook(6);
    const tile: TableTile = { id: 3, kind: 'table', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' } };
    for (const maxRows of [-5, 0, Number.NaN, '3' as unknown as number]) {
      const el = show(wb, { ...tile, maxRows });
      expect(el.querySelectorAll('.dash-table tbody tr'), String(maxRows)).toHaveLength(6);
      expect(el.textContent, String(maxRows)).not.toContain('more row');
    }
    expect(show(wb, { ...tile, maxRows: 2.7 }).querySelectorAll('.dash-table tbody tr')).toHaveLength(2);
    const five = show(wb, { ...tile, maxRows: 5 });
    expect(five.textContent).toContain('1 more row not shown');
    expect(five.textContent).not.toContain('1 more rows');
    expect(TABLE_ROWS).toBe(200);
  });

  it('its Most rows box shows the limit the tile uses (2 of 2.5, none of one not used)', () => {
    const wb = workbook(6);
    for (const [maxRows, box] of [[2.5, '2'], [0, ''], [7, '7']] as const) {
      const tile: TableTile = { id: 3, kind: 'table', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' }, maxRows };
      const { dui, pick } = ui(wb, { ...newDashboard(), tiles: [tile] });
      pick(tile);
      expect(rowNamed(dui.panel(), 'Most rows')!.querySelector('input')!.value, String(maxRows)).toBe(box);
    }
  });
});

describe('a Structure Gallery tile\'s card limit', () => {
  it('is kept through a save and reopen', async () => {
    const { writeXlsx, readXlsx } = await import('../src/io/xlsx');
    const wb = workbook(6);
    const tile: GalleryTile = { id: 4, kind: 'gallery', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' }, structure: 'Name', maxCards: 3 };
    wb.edit('t', () => wb.sheets[1].setDashboard({ ...newDashboard(), tiles: [tile] }));
    const back = (await readXlsx(await writeXlsx(wb, { box: () => ({ w: 0, h: 0 }), picture: async () => null }))).book;
    const dash = back.sheets.find((s) => s.dashboard)?.dashboard;
    expect((dash?.tiles[0] as GalleryTile | undefined)?.maxCards).toBe(3);
  });
});

// ---------------------------------------------------------------- the sheet's commands

// (each builds the app's page: slow on a busy machine)
describe('the sheet', { timeout: 30000 }, () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('the fill handle dragged fills in one step; a fill too large is refused and says so', () => {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); });
    const v = r.priv.view;
    v.scroller.hasPointerCapture = () => false;
    const src = { r1: 0, c1: 0, r2: 1, c2: 0 };
    v.select(src, { r: 0, c: 0 });
    v.drag = { kind: 'fill', src, to: { r1: 0, c1: 0, r2: 4, c2: 0 }, pointer: 1, ctrl: false };
    v.onUp({ pointerId: 1 });
    expect([2, 3, 4].map((row) => s.value(row, 0))).toEqual([3, 4, 5]);
    expect(v.sel.range).toEqual({ r1: 0, c1: 0, r2: 4, c2: 0 });
    r.wb.undo();
    expect(s.value(2, 0) ?? null).toBeNull();
    // (more than the cells a fill makes at once: nothing filled, and the message says why)
    v.select(src, { r: 0, c: 0 });
    v.drag = { kind: 'fill', src, to: { r1: 0, c1: 0, r2: 29999, c2: 25 }, pointer: 1, ctrl: false };
    v.onUp({ pointerId: 1 });
    expect(s.value(0, 1) ?? null).toBeNull();
    expect(r.flashes.join(' ')).toMatch(/more than 500,000 cells/);
  });

  it('a cell on the last row has a fill handle (to fill it right, left or up); whole columns have none', () => {
    const r = rig();
    const v = r.priv.view;
    v.cellRect = () => ({ x: 0, y: 0, w: 64, h: 20 });
    v.selectCell(MAX_ROWS - 1, 0);
    expect(v.onFillHandle(64, 20)).toBe(true);
    v.select({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { r: 0, c: 0 });
    expect(v.onFillHandle(64, 20)).toBe(false);
  });

  it('Structure from Name reads a name still being typed in its cell, as Enter would put it in', async () => {
    const asked: string[] = [];
    const r = rig(['Sheet1'], { toStructure: async (t: string) => { asked.push(t); return { error: 'none' } as never; } });
    r.mode.view.selectCell(0, 0);
    r.mode.view.editCell('benzene');
    const p = r.priv.structureFromName();
    await Promise.resolve();
    await Promise.resolve();
    expect(asked).toEqual(['benzene']);
    await p;
    expect(r.wb.sheet.value(0, 0)).toBe('benzene');
    expect(r.mode.view.editing).toBeNull();
  });

  it('Copy, Copy as SMILES and a structure filter read what is still being typed; typing its rule refuses stops them', async () => {
    const wrote: string[] = [];
    const looked: string[] = [];
    const r = rig(['Sheet1'], {
      writeCells: async (_own: string, text: string) => { wrote.push(text); },
      toStructure: async (t: string) => { looked.push(t); return { error: 'none' } as never; },
    } as never);
    const s = r.wb.sheet;
    r.mode.view.selectCell(0, 0);
    r.mode.view.editCell('typed');
    await r.mode.copy();
    expect(wrote.map((t) => t.trim())).toEqual(['typed']);
    r.mode.view.editCell('more');
    await r.mode.copySmiles();
    expect(r.mode.view.editing).toBeNull();
    expect(s.value(0, 0)).toBe('more');
    // the filter's condition is applied to the value typed, not the one before it
    r.wb.edit('t', () => { s.setInput(0, 0, 'Head'); s.setInput(1, 0, 'a'); s.setInput(2, 0, 'b'); s.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 0 }, conditions: {} }); });
    r.mode.view.selectCell(1, 0);
    r.mode.view.editCell('b');
    const passes = vi.spyOn(s, 'passes');
    const before: unknown[] = [];
    passes.mockImplementation((row: number) => { before.push(s.value(row, 0)); return true; });
    await r.priv.setCondition(0, { kind: 'values', allowed: ['b'] });
    passes.mockRestore();
    expect(before[0]).toBe('b');
    // typing a rule refuses stays open, and nothing is copied or pasted over it
    vi.spyOn(r.priv.validation, 'alert').mockReturnValue(new Promise(() => {})); // (the alert, not answered)
    s.setValidations([{ id: 1, ranges: [{ r1: 5, c1: 0, r2: 5, c2: 0 }], kind: 'whole', op: 'greaterThanOrEqual', value1: '10' }] as never);
    r.mode.view.selectCell(5, 0);
    r.mode.view.editCell('3');
    wrote.length = 0;
    await r.mode.copy();
    await r.mode.structureFromText('CCO');
    expect(await r.mode.copySmiles()).toBeNull();
    expect(r.mode.view.editing).not.toBeNull();
    expect([wrote, looked]).toEqual([[], []]);
  });

  it('the structure panel asks for a structure\'s properties in its own workbook\'s drawing style', () => {
    const r = rig();
    const spy = vi.spyOn(r.priv.chem, 'structure').mockReturnValue(ERR.busy());
    const st = { id: 77, contents: { atoms: [], bonds: [] } };
    r.priv.structureTable(st, 0);
    expect(spy).toHaveBeenCalledWith(st, r.wb.drawingStyle);
    settleFrames();
  });
});

// ---------------------------------------------------------------- the Chart Pane

describe('the Chart Pane with data too large to chart whole', () => {
  let paneFrames: FrameRequestCallback[] = [];
  const shown: SheetView[] = [];
  const run = () => { for (let n = 0; paneFrames.length && n < 20; n++) { const f = paneFrames; paneFrames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    shown.length = 0;
    const real = SheetView.prototype.show;
    vi.spyOn(SheetView.prototype, 'show').mockImplementation(function (this: SheetView, ...a: Parameters<typeof real>) { shown.push(this); return real.apply(this, a); });
    vi.useFakeTimers();
    paneFrames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { paneFrames.push(cb); return paneFrames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const flashes: string[] = [];
  const say = (m: string) => { flashes.push(m); };
  /** A chart box whose data has a far-off cell: `cols` columns of 600,000 rows, more than a chart takes with two series. */
  function page(cols: string[][]) {
    const start = newChartBox('column');
    const cells: string[][] = Array.from({ length: 600_000 }, () => []);
    cols.forEach((row, r) => { cells[r] = row; });
    cells[599_999] = cols[1].map((_, c) => (c === cols[1].length - 1 ? '9' : ''));
    let now: ChartBox | null = { ...start, cells };
    const commits: ChartBox[] = [];
    const b: ChartBinding = {
      current: () => now,
      commit: (x) => { commits.push(x); now = sizedBox(x, now!.chart.w * 0.75, now!.chart.h * 0.75); },
      remove: () => { now = null; }, undo: () => {}, redo: () => {}, closed: () => {},
    };
    return { b, commits };
  }
  const pane = () => document.getElementById('chart-pane')!;
  /** The pane's own grid, whose workbook holds the chart's cells. */
  const grid = () => shown[shown.length - 1];

  it('Chart All the Data keeps the chart and says so', () => {
    const p = page([['x', 'p', 'q'], ['a', '1', '2']]);
    openChartPane(p.b, say);
    run();
    flashes.length = 0;
    pane().querySelector<HTMLButtonElement>('[data-act=whole]')!.click();
    vi.advanceTimersByTime(1000);
    expect(flashes.join(' ')).toMatch(/too large to chart all of it/);
    expect(p.commits).toHaveLength(0);
  }, 60000);

  it('a chart of all the data changed to a type that can\'t take it whole keeps its cells and says so', () => {
    const p = page([['x', 'p'], ['a', '1']]);
    openChartPane(p.b, say);
    run();
    // (one series of 600,000 rows: charted whole)
    pane().querySelector<HTMLButtonElement>('[data-act=whole]')!.click();
    flashes.length = 0;
    // a Sankey chart takes every column as a level: too many cells
    pane().querySelector<HTMLButtonElement>('.cpane-kinds button[data-kind=sankey]')!.click();
    // (the type did change: the message says the cells were kept, not the chart)
    expect(flashes.join(' ')).toMatch(/too large to chart all of it as this type, so the chart kept the cells it had/);
  }, 60000);

  it('a chart of all the data that grows past what can be charted keeps its cells and says so once', () => {
    const p = page([['x', 'p'], ['a', '1']]);
    openChartPane(p.b, say);
    run();
    pane().querySelector<HTMLButtonElement>('[data-act=whole]')!.click();
    vi.advanceTimersByTime(1000);
    flashes.length = 0;
    const { wb, sheet } = (() => { const v = grid(); return { wb: v.wb!, sheet: v.sheet! }; })();
    const now = () => p.b.current()!.chart.series.map((x) => x.y);
    const was = now();
    // a second and a third column of 600,000 rows: more than the most cells a chart is drawn from
    wb.edit('t', () => { sheet.setInput(0, 2, 'q'); sheet.setInput(1, 2, '5'); });
    wb.edit('t', () => { sheet.setInput(0, 3, 'r'); sheet.setInput(1, 3, '6'); });
    vi.advanceTimersByTime(1000);
    expect(flashes.filter((m) => /now too large to chart all of it/.test(m))).toHaveLength(1);
    expect(now()).toEqual(was);
  }, 60000);
});

// ---------------------------------------------------------------- SI Project

describe('an HRMS error that is not a number', () => {
  it('is outside the tolerance, never a check mark', () => {
    // (no source needed: the result's numbers are placeholders, not a measured mass)
    const r = (ppm: number | null, tolerance = 5): HrmsResult => ({ adduct: '[M+H]+', peaks: [], found: 100, matched: null, ppm, tolerance });
    expect(outOfTolerance(r(Number.NaN))).toBe(true);
    expect(outOfTolerance(r(Infinity))).toBe(true);
    expect(outOfTolerance(r(1, Number.NaN))).toBe(true);
    expect(outOfTolerance(r(1))).toBe(false);
    expect(outOfTolerance(r(-6))).toBe(true);
    expect(outOfTolerance(r(null))).toBe(false);
  });

  it('is said in words, not as Infinity, and is reckoned from the monoisotopic peak', () => {
    // (no source needed: a found m/z of 1e305 is no mass; its error is past the largest number)
    const r = hrmsCalc(infoFromCounts(new Map([['C', 6], ['H', 6]])), '[M+H]+', '1e305', 5);
    expect(r.ppm).toBe(Infinity);
    expect(r.matched).toBe(monoisotopic(r));
    expect(ppmText(r.ppm!)).toBe('error not calculated');
    expect(ppmText(Number.NaN)).toBe('error not calculated');
    expect([ppmText(1.24), ppmText(-1.24)]).toEqual(['+1.2 ppm', '−1.2 ppm']);
  });
});

// ---------------------------------------------------------------- names

describe('names that use each other many times over', () => {
  it('are each worked out once for a formula, not once for every use, and still give the right answer', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    const F = 12;
    const names = [] as { name: string; formula: string }[];
    for (let d = 1; d <= 3; d++) names.push({ name: `Lvl_${d}`, formula: '=' + Array.from({ length: F }, () => `Lvl_${d + 1}`).join('+') });
    names.push({ name: 'Lvl_4', formula: '=S!$A$1' });
    wb.build(() => { s.setInput(0, 0, '1'); wb.setNames(names as never); s.setInput(1, 0, '=' + Array.from({ length: F }, () => 'Lvl_1').join('+')); });
    // (no source needed: each level adds its next F times, so the cell is F⁴ times A1)
    expect(s.value(1, 0)).toBe(F ** 4);
    // worked out again after A1 changes: a few name look-ups, not F⁴ of them
    const parses = countCalls(wb as unknown as { parse(t: string): unknown }, 'parse', () => wb.edit('x', () => s.setInput(0, 0, '2')));
    expect(s.value(1, 0)).toBe(2 * F ** 4);
    expect(parses).toBeLessThan(100);
    // conditional formatting, data validation and previews (no cell of their own): as few
    const at = { row: 5, col: 0 };
    let got: unknown[] = [];
    const outside = countCalls(wb as unknown as { parse(t: string): unknown }, 'parse', () => { got = [wb.formulaAt(s, '=Lvl_1', at, 5, 0), wb.formulaArgAt(s, '=Lvl_1', at, 6, 0), wb.formulaArg(s, '=Lvl_1', 5, 0)]; });
    expect(got).toEqual([2 * F ** 3, 2 * F ** 3, 2 * F ** 3]);
    expect(outside).toBeLessThan(30);
    // and a name that uses itself is still an error
    wb.edit('loop', () => { wb.setNames([{ name: 'Loop', formula: '=Loop+1' }] as never); s.setInput(3, 0, '=Loop'); });
    expect(String((s.value(3, 0) as { code?: string })?.code)).toMatch(/#REF!|#CIRC|#NAME/);
  });
});
