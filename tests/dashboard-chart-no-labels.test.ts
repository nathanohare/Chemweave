// @vitest-environment jsdom
//
// A dashboard chart made with Horizontal axis "(1, 2, 3…)" has no label column, so a click on one
// of its bars stands for no row: it says so (and how to give the chart labels) instead of
// filtering nothing. A chart with a label column still filters the other tiles.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { chartOfColumns, chartPickMask, newDashboard, pickCanFilter, resolveSource, type ChartTile, type Dashboard } from '../src/sheet/dashboard';
import { rowsLeftOut } from '../src/sheet/chart';
import { DashboardView, NO_LABELS_MESSAGE, type DashHost } from '../src/ui/dashboard-view';

function workbook(): Workbook {
  const wb = new Workbook(['Data', 'Dash']);
  const s = wb.sheets[0];
  wb.edit('fill', () => {
    s.setInput(0, 0, 'Ligand'); s.setInput(0, 1, 'Yield');
    ['PPh3', 'dppf', 'XPhos', 'SPhos'].forEach((n, i) => { s.setInput(i + 1, 0, n); s.setInput(i + 1, 1, String(40 + 10 * i)); });
    s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 4, c2: 1 }, []), name: 'Screen' }]);
  });
  return wb;
}

function tiles(wb: Workbook): { plain: ChartTile; labelled: ChartTile } {
  const res = resolveSource(wb, { table: 'Screen' })!;
  const plain: ChartTile = { id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart: chartOfColumns(res, 'bar', undefined, ['Yield'], 11) };
  const labelled: ChartTile = { id: 2, kind: 'chart', x: 6, y: 0, w: 6, h: 6, chart: chartOfColumns(res, 'bar', 'Ligand', ['Yield'], 12) };
  return { plain, labelled };
}

describe('a pick on a chart with no label column', () => {
  it('cannot filter: there are no labels to match rows by', () => {
    const wb = workbook();
    const { plain, labelled } = tiles(wb);
    expect(plain.chart.series[0].x).toBeUndefined();
    expect(pickCanFilter(plain, [{ level: 0, value: '2' }])).toBe(false);
    expect(pickCanFilter(labelled, [{ level: 0, value: 'dppf' }])).toBe(true);
    const d: Dashboard = { ...newDashboard(), tiles: [{ ...labelled, pick: [{ level: 0, value: 'dppf' }] }] };
    // dppf is row 2 of the four: the other three are left out
    expect([...rowsLeftOut(chartPickMask(wb, d), wb.sheets[0]) ?? []].sort()).toEqual([1, 3, 4]);
  });

  it('takes the labels of a later series when the first has none', () => {
    const wb = workbook();
    const { plain, labelled } = tiles(wb);
    const mixed: ChartTile = { ...plain, chart: { ...plain.chart, series: [plain.chart.series[0], labelled.chart.series[0]] } };
    expect(pickCanFilter(mixed, [{ level: 0, value: 'XPhos' }])).toBe(true);
    const d: Dashboard = { ...newDashboard(), tiles: [{ ...mixed, pick: [{ level: 0, value: 'XPhos' }] }] };
    // XPhos is row 3 of the four
    expect([...rowsLeftOut(chartPickMask(wb, d), wb.sheets[0]) ?? []].sort()).toEqual([1, 2, 4]);
  });
});

describe('clicking a bar of a dashboard chart', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as never);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function clickBar(t: ChartTile, value: string) {
    const wb = workbook();
    wb.sheets[1].dashboard = { ...newDashboard(), tiles: [t] };
    const flashes: string[] = [], changes: string[] = [], after: Dashboard[] = [];
    const h = { wb, zoom: 1, structureBox: () => ({ w: 1, h: 1 }), structureBitmap: () => null, setDashboard: (d: Dashboard, label: string) => { changes.push(label); after.push(d); }, picked: () => {}, open: () => {}, contextMenu: () => {}, flash: (m: string) => { flashes.push(m); }, key: () => false } as DashHost;
    const view = new DashboardView(document.body, h);
    view.show(wb.sheets[1]);
    // (no canvas drawing here: the bar is put where the chart would have drawn it)
    const canvas = document.createElement('canvas');
    const priv = view as unknown as { drawn: WeakMap<HTMLCanvasElement, unknown>; clickChart(c: HTMLCanvasElement, e: { clientX: number; clientY: number }): void };
    priv.drawn.set(canvas, { tile: t.id, hits: { parts: [{ shape: 'rect', x: 0, y: 0, w: 50, h: 50, pick: [{ level: 0, value }] }] } });
    priv.clickChart(canvas, { clientX: 10, clientY: 10 });
    return { flashes, changes, after };
  }

  it('says why a chart over 1, 2, 3… can’t filter, and changes nothing', () => {
    const got = clickBar(tiles(workbook()).plain, '2');
    expect(got.changes).toEqual([]);
    expect(got.flashes).toEqual([NO_LABELS_MESSAGE]);
    expect(NO_LABELS_MESSAGE).toContain('no label column');
    expect(NO_LABELS_MESSAGE).toContain('Horizontal axis');
  });

  it('takes off a filter the chart kept from before its labels went, in one step, with no message', () => {
    const got = clickBar({ ...tiles(workbook()).plain, pick: [{ level: 0, value: 'dppf' }] }, '2');
    expect(got.changes).toEqual(['Clear Chart Filter']);
    expect((got.after[0].tiles[0] as ChartTile).pick).toBeUndefined();
    expect(got.flashes).toEqual([]);
  });

  it('filters by a chart with a label column, with no message', () => {
    const got = clickBar(tiles(workbook()).labelled, 'dppf');
    expect(got.changes).toEqual(['Filter by Chart']);
    expect(got.flashes).toEqual([]);
  });
});
