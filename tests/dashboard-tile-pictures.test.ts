// @vitest-environment jsdom
//
// #871: a dashboard chart tile's Copy as Picture, Save as Picture and settings-panel readouts show
// what the tile shows, with its slicers, the other charts' picks and its grouping applied, as the
// tile on the dashboard does (Excel's Copy as Picture copies a chart "as shown on screen").

import { describe, it, expect, vi } from 'vitest';
import type { SeriesData } from '../src/sheet/chart';

const drawn = vi.hoisted(() => ({ data: [] as SeriesData[][] }));
vi.mock('../src/render/chart-draw', async (orig) => {
  const m = await orig<typeof import('../src/render/chart-draw')>();
  return { ...m, chartItems: (c: never, data: SeriesData[]) => { drawn.data.push(data); return m.chartItems(c, data); } };
});
vi.mock('../src/io/clipboard', async (orig) => ({ ...(await orig<typeof import('../src/io/clipboard')>()), copySvg: async () => 'Copied' }));

import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, chartOfColumns, resolveSource, type ChartTile, type SlicerTile, type Tile, type Dashboard } from '../src/sheet/dashboard';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { SheetCharts } from '../src/ui/sheet-chart-ui';

describe('a dashboard chart tile\'s pictures (#871)', () => {
  it('show the rows the slicers leave, grouped as the tile groups them', async () => {
    const wb = new Workbook(['Data', 'Dash']);
    const s = wb.sheets[0];
    const rows: [string, number][] = [['A', 1], ['A', 2], ['B', 3], ['B', 4], ['C', 5]];
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Name');
      s.setInput(0, 1, 'Score');
      rows.forEach(([n, v], i) => { s.setInput(i + 1, 0, n); s.setInput(i + 1, 1, String(v)); });
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: rows.length, c2: 1 }, []), name: 'T1' }]);
    });
    const chart = chartOfColumns(resolveSource(wb, { table: 'T1' })!, 'column', 'Name', ['Score'], 105);
    const tile: ChartTile = { id: 11, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart, group: 'sum' };
    const slicer: SlicerTile = { id: 12, kind: 'slicer', x: 6, y: 0, w: 3, h: 5, source: { table: 'T1' }, column: 'Name', selected: ['A', 'B'] };
    const sheet = wb.sheets[1];
    wb.edit('dash', () => sheet.setDashboard({ ...newDashboard(), tiles: [tile, slicer] } as Dashboard));
    wb.active = 1;
    const view = {
      sheet, wb, place: () => undefined, focus: () => undefined,
      dash: { get pickedTile(): Tile { return tile; }, pick: () => undefined, update: () => undefined, remove: () => undefined },
    };
    const charts = new SheetCharts({ view, edit: () => undefined, flash: () => undefined } as never);
    const dui = new DashboardUi({ view, charts, flash: () => undefined } as never);
    dui.bindChart(tile.id);
    drawn.data = [];
    await charts.copySvg();
    // A: 1 + 2 = 3, B: 3 + 4 = 7; C is left out by the slicer
    expect(drawn.data[0]?.[0]?.cats).toEqual(['A', 'B']);
    expect(drawn.data[0]?.[0]?.ys).toEqual([3, 7]);
  });
});
