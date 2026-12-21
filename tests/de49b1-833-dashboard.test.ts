// @vitest-environment jsdom
//
// Dashboard low-severity fixes (batch 833): the Structure Gallery's number of cards, where Sankey,
// treemap and decomposition tiles are placed, the axis title of a scatter chart tile, and a
// headline number's name after its statistic or column is changed. Workbooks are built here.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const answers = vi.hoisted(() => ({ list: [] as (Record<string, string> | null)[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => answers.list.shift() ?? null }));

import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, chartOfColumns, resolveSource, GALLERY_CARDS, AGGREGATE_NAMES, type Tile, type Dashboard, type GalleryTile, type ChartTile, type KpiTile } from '../src/sheet/dashboard';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { DashboardView, type DashHost } from '../src/ui/dashboard-view';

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

/** The dashboard's panel and Add commands over the dashboard sheet, each change one undoable step. */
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
  // (the table to read from, as the Data From window would answer)
  (dui as unknown as { pickSource: () => Promise<unknown> }).pickSource = async () => ({ table: 'T1' });
  return { dui, sheet, pick: (t: Tile) => view.dash.pick(t.id) };
}

/** The panel's drop-down labelled `label`, changed to `value`. */
function choose(els: HTMLElement[], label: string, value: string): void {
  const row = els.find((el) => el.querySelector(':scope > span')?.textContent === label || el.firstElementChild?.textContent === label);
  const sel = row?.querySelector('select');
  expect(sel, label).toBeTruthy();
  sel!.value = value;
  sel!.dispatchEvent(new Event('change'));
}

beforeEach(() => { answers.list = []; });

let frames: FrameRequestCallback[] = [];
/** The tile drawn by the dashboard view, on the dashboard sheet. */
const show = (wb: Workbook, tile: GalleryTile) => {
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

describe('a Structure Gallery tile of a long table', () => {
  it('shows at most 200 cards, says how many more there are, and its settings can show more or fewer', () => {
    const wb = workbook(260);
    const tile: GalleryTile = { id: 4, kind: 'gallery', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' }, structure: 'Name' };
    const el = show(wb, tile);
    expect(GALLERY_CARDS).toBe(200);
    expect(el.querySelectorAll('.dash-card')).toHaveLength(200);
    expect(el.textContent).toContain('60 more structures not shown');
    expect(show(wb, { ...tile, maxCards: 10 }).querySelectorAll('.dash-card')).toHaveLength(10);
    expect(show(wb, { ...tile, maxCards: 500 }).querySelectorAll('.dash-card')).toHaveLength(260);
  });
});

describe('a Structure Gallery tile with a card limit from a file', () => {
  // (review round: a limit read from a file that is no whole number of 1 or more isn't used)
  it('with a limit from a file of 0, below 0 or not a number, shows the usual number of cards', () => {
    const wb = workbook(6);
    const tile: GalleryTile = { id: 4, kind: 'gallery', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' }, structure: 'Name' };
    for (const maxCards of [-5, 0, Number.NaN, '3' as unknown as number]) {
      const el = show(wb, { ...tile, maxCards });
      expect(el.querySelectorAll('.dash-card'), String(maxCards)).toHaveLength(6);
      expect(el.textContent, String(maxCards)).not.toContain('more structures not shown');
    }
    expect(show(wb, { ...tile, maxCards: 2.7 }).querySelectorAll('.dash-card')).toHaveLength(2);
  });
});

describe('Sankey, treemap and decomposition tiles', () => {
  it('are put where a tile of their own size fits, not over the tiles already there', async () => {
    const wb = workbook(6);
    const chart = chartOfColumns(resolveSource(wb, { table: 'T1' })!, 'column', 'Name', ['Score'], 105);
    // a chart at the top left and one under it, leaving the top right free for a 6 x 5 tile only
    const a: ChartTile = { id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart };
    const b: ChartTile = { id: 2, kind: 'chart', x: 0, y: 5, w: 12, h: 5, chart };
    const { dui, sheet } = ui(wb, { ...newDashboard(), tiles: [a, b] });
    for (const kind of ['sankey', 'treemap', 'decomp'] as const) {
      answers.list = [{ weights: 'Score', 'level:Group': 'true', 'level:Name': 'false' }];
      await dui.addTile('chart', kind);
    }
    const tiles = sheet.dashboard!.tiles;
    expect(tiles).toHaveLength(5);
    const overlap = (p: Tile, q: Tile) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    for (const t of tiles.slice(2)) {
      expect(t.w).toBe(12);
      for (const o of tiles) if (o !== t) expect(overlap(t, o), `${t.id} over ${o.id}`).toBe(false);
    }
  });
});

describe('a scatter chart tile', () => {
  it('gets no "Average" axis title, as a scatter chart shows every row; and a column chart\'s follows Same Labels', async () => {
    const wb = workbook(6);
    const { dui, sheet, pick } = ui(wb, { ...newDashboard(), tiles: [] });
    answers.list = [{ kind: 'scatter', x: 'Name', group: 'average', 'y:Score': 'true' }];
    await dui.addTile('chart', 'scatter');
    const sc = sheet.dashboard!.tiles[0] as ChartTile;
    expect(sc.chart.y.title ?? '').not.toMatch(/Average/);
    expect(sc.group).toBeUndefined();
    // a column chart with the rows summed: the axis says Sum Score; changed to Maximum, it follows
    answers.list = [{ kind: 'column', x: 'Group', group: 'sum', 'y:Score': 'true' }];
    await dui.addTile('chart', 'column');
    const col = sheet.dashboard!.tiles[1] as ChartTile;
    expect(col.chart.y.title).toBe('Sum Score');
    pick(col);
    choose(dui.panel(), 'Same labels', 'max');
    const now = sheet.dashboard!.tiles[1] as ChartTile;
    expect(now.group).toBe('max');
    expect(now.chart.y.title).toBe(`${AGGREGATE_NAMES.max} Score`);
    // a title typed by hand stays
    wb.edit('t', () => sheet.setDashboard({ ...sheet.dashboard!, tiles: sheet.dashboard!.tiles.map((t) => (t.id === now.id ? { ...now, chart: { ...now.chart, y: { ...now.chart.y, title: 'Best score' } } } : t)) }));
    pick(sheet.dashboard!.tiles[1]);
    choose(dui.panel(), 'Same labels', 'sum');
    expect((sheet.dashboard!.tiles[1] as ChartTile).chart.y.title).toBe('Best score');
  });
});

describe('a headline number tile', () => {
  it('names the statistic and column it shows after either is changed', async () => {
    const wb = workbook(6);
    const { dui, sheet, pick } = ui(wb, { ...newDashboard(), tiles: [] });
    answers.list = [{ agg: 'average', col: 'Score', fmt: '', suffix: '', target: '', high: 'true' }];
    await dui.addTile('kpi');
    const k = sheet.dashboard!.tiles[0] as KpiTile;
    // (no title of its own: the tile writes Average of Score itself)
    expect(k.title).toBeUndefined();
    // one saved by an earlier version, with the old statistic's name as its title, takes the new one
    wb.edit('t', () => sheet.setDashboard({ ...sheet.dashboard!, tiles: [{ ...k, title: 'Average Score' }] }));
    pick(sheet.dashboard!.tiles[0]);
    choose(dui.panel(), 'Show the', 'sum');
    const after = sheet.dashboard!.tiles[0] as KpiTile;
    expect(after.agg).toBe('sum');
    expect(after.title).toBeUndefined();
    // a title typed by hand stays when the column changes
    wb.edit('t', () => sheet.setDashboard({ ...sheet.dashboard!, tiles: [{ ...after, title: 'Total' }] }));
    pick(sheet.dashboard!.tiles[0]);
    choose(dui.panel(), 'Of', 'Name');
    expect((sheet.dashboard!.tiles[0] as KpiTile).title).toBe('Total');
  });
});

describe('a column chart tile changed to a scatter chart on the Chart tab', () => {
  it('drops its grouping and the "Sum" axis title it gave; a title typed by hand stays', async () => {
    const wb = workbook(6);
    const { dui, sheet } = ui(wb, { ...newDashboard(), tiles: [] });
    const target = () => (dui as unknown as { host: { charts: { target: { set: (c: ChartTile['chart'], l: string) => void } } } }).host.charts.target;
    for (const typed of [undefined, 'Best score']) {
      answers.list = [{ kind: 'column', x: 'Group', group: 'sum', 'y:Score': 'true' }];
      await dui.addTile('chart', 'column');
      let col = sheet.dashboard!.tiles[sheet.dashboard!.tiles.length - 1] as ChartTile;
      expect(col.chart.y.title).toBe('Sum Score');
      if (typed) {
        wb.edit('t', () => sheet.setDashboard({ ...sheet.dashboard!, tiles: sheet.dashboard!.tiles.map((t) => (t.id === col.id ? { ...col, chart: { ...col.chart, y: { ...col.chart.y, title: typed } } } : t)) }));
        col = sheet.dashboard!.tiles.find((t) => t.id === col.id) as ChartTile;
      }
      dui.bindChart(col.id);
      target().set({ ...col.chart, kind: 'scatter' }, 'Chart Type');
      const now = sheet.dashboard!.tiles.find((t) => t.id === col.id) as ChartTile;
      expect(now.chart.kind).toBe('scatter');
      expect(now.group).toBeUndefined();
      expect(now.chart.y.title).toBe(typed);
    }
  });
});

// ---------------------------------------------------------------- outside review round

describe('a Structure Gallery tile with one card over its limit', () => {
  it('says "1 more structure", not "1 more structures"', () => {
    const wb = workbook(11);
    const tile: GalleryTile = { id: 4, kind: 'gallery', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' }, structure: 'Name', maxCards: 10 };
    const el = show(wb, tile);
    expect(el.querySelectorAll('.dash-card')).toHaveLength(10);
    expect(el.textContent).toContain('1 more structure not shown');
    expect(el.textContent).not.toContain('1 more structures');
  });
});

describe('a headline number counting rows', () => {
  it('names no column, on the dashboard and in the sheet saved for Excel, as it counts rows whatever the column', async () => {
    const wb = workbook(6);
    const k: KpiTile = { id: 7, kind: 'kpi', x: 0, y: 0, w: 3, h: 2, source: { table: 'T1' }, column: 'Score', agg: 'count' };
    const el = show(wb, k as unknown as GalleryTile);
    expect(el.textContent).toContain(AGGREGATE_NAMES.count);
    expect(el.textContent).not.toContain(`${AGGREGATE_NAMES.count} of Score`);
    const { dashboardStandIn } = await import('../src/io/xlsx-dashboard');
    const stand = dashboardStandIn(wb, wb.sheets[1]).sheet;
    const texts = [...stand.cells.keys()].map((key) => stand.cells.get(key)?.input ?? '');
    expect(texts).toContain(AGGREGATE_NAMES.count);
    expect(texts.join('|')).not.toContain(' of Score');
    // (another statistic still names its column)
    wb.sheets[1].dashboard = { ...newDashboard(), tiles: [{ ...k, agg: 'sum' }] };
    const sums = dashboardStandIn(wb, wb.sheets[1]).sheet;
    expect([...sums.cells.values()].map((c) => c.input)).toContain(`${AGGREGATE_NAMES.sum} of Score`);
  });
});

describe('a bar chart tile with rows combined', () => {
  it('puts the "Sum" title on its horizontal axis, the one with the values, and Same labels changes it there', async () => {
    const wb = workbook(6);
    const { dui, sheet, pick } = ui(wb, { ...newDashboard(), tiles: [] });
    answers.list = [{ kind: 'bar', x: 'Group', group: 'sum', 'y:Score': 'true' }];
    await dui.addTile('chart', 'bar');
    const bar = sheet.dashboard!.tiles[0] as ChartTile;
    expect(bar.chart.x.title).toBe('Sum Score');
    expect(bar.chart.y.title).toBeUndefined();
    pick(bar);
    choose(dui.panel(), 'Same labels', 'max');
    const now = sheet.dashboard!.tiles[0] as ChartTile;
    expect(now.chart.x.title).toBe(`${AGGREGATE_NAMES.max} Score`);
    expect(now.chart.y.title).toBeUndefined();
    // made a column chart on the Chart tab, the title goes to the vertical axis, which now has the values
    const target = (dui as unknown as { host: { charts: { target: { set: (c: ChartTile['chart'], l: string) => void } } } }).host.charts.target;
    dui.bindChart(now.id);
    target.set({ ...now.chart, kind: 'column' }, 'Chart Type');
    const col = sheet.dashboard!.tiles[0] as ChartTile;
    expect(col.chart.y.title).toBe(`${AGGREGATE_NAMES.max} Score`);
    expect(col.chart.x.title).toBeUndefined();
  });
});

describe('a chart tile over a block whose number column has a blank header', () => {
  it('changes its "Sum Column2" axis title with Same labels, as the title was made by the program', async () => {
    const wb = new Workbook(['Data', 'Dash']);
    const s = wb.sheets[0];
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Group');
      for (let r = 1; r <= 6; r++) { s.setInput(r, 0, r % 2 ? 'odd' : 'even'); s.setInput(r, 1, String(r)); }
    });
    const { dui, sheet, pick } = ui(wb, { ...newDashboard(), tiles: [] });
    (dui as unknown as { pickSource: () => Promise<unknown> }).pickSource = async () => ({ range: 'Data!A1:B7' });
    answers.list = [{ kind: 'column', x: 'Group', group: 'sum', 'y:Column2': 'true' }];
    await dui.addTile('chart', 'column');
    const col = sheet.dashboard!.tiles[0] as ChartTile;
    expect(col.chart.y.title).toBe(`${AGGREGATE_NAMES.sum} Column2`);
    pick(col);
    choose(dui.panel(), 'Same labels', 'max');
    expect((sheet.dashboard!.tiles[0] as ChartTile).chart.y.title).toBe(`${AGGREGATE_NAMES.max} Column2`);
  });
});
