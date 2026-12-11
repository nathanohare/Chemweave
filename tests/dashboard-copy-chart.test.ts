// @vitest-environment jsdom
//
// #907: Dashboard ▸ Add Chart ▸ Copy of a chart on a sheet keeps reading that sheet's cells. A
// chart's reference that names no sheet means the chart's own sheet (Excel writes every series
// reference with its sheet's name, in quotes when the name has a space: Office Open XML, ECMA-376
// Part 1, 21.2.2.215 f (Formula), and Excel's rule for quoting sheet names in formulas).

import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => ({ from: '0' }) }));

import { Workbook } from '../src/sheet/workbook';
import { newDashboard, type ChartTile, type Tile } from '../src/sheet/dashboard';
import { chartData, chartFromRange, mapChartRefs } from '../src/sheet/chart';
import { mapRefs } from '../src/sheet/formula';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';

describe('a sheet chart copied onto a dashboard (#907)', () => {
  it('reads its own sheet\'s cells, on the dashboard and after saving to .xlsx and opening again', async () => {
    const wb = new Workbook(['My Data', 'Dash']);
    const s = wb.sheets[0];
    wb.edit('fill', () => {
      [['Name', 'Score'], ['A', '3'], ['B', '5'], ['C', '7']].forEach(([a, b], r) => { s.setInput(r, 0, a); s.setInput(r, 1, b); });
    });
    // a chart whose references name no sheet (as one made before sheet names were written, or by hand)
    const made = chartFromRange(s, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'column');
    const chart = mapChartRefs(made, (f) => mapRefs(f, (r) => ({ ...r, sheet: undefined })));
    expect(chart.series[0].y).toBe('=$B$2:$B$4');
    wb.edit('chart', () => s.setCharts([chart]));
    const dash = wb.sheets[1];
    wb.edit('dash', () => dash.setDashboard(newDashboard()));
    wb.active = 1;
    const view = {
      sheet: dash, wb, place: () => undefined, focus: () => undefined,
      dash: { pickedTile: null as Tile | null, pick: () => undefined, update: () => undefined, remove: () => undefined },
    };
    const dui = new DashboardUi({ view, charts: { menuItems: () => [], panel: () => [], target: null }, flash: () => undefined } as never);
    await dui.addTile('chart');
    const tile = dash.dashboard!.tiles.find((t): t is ChartTile => t.kind === 'chart')!;
    expect(tile.chart.series[0].y).toBe("='My Data'!$B$2:$B$4");
    // the dashboard draws its tiles with the dashboard sheet as home
    expect(chartData(wb, dash, tile.chart)[0].ys).toEqual([3, 5, 7]);
    expect(chartData(wb, dash, tile.chart)[0].cats).toEqual(['A', 'B', 'C']);
    // the sheet's own chart is as it was
    expect(s.charts[0].series[0].y).toBe('=$B$2:$B$4');
    const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book;
    const d2 = back.sheets[1];
    const t2 = d2.dashboard!.tiles.find((t): t is ChartTile => t.kind === 'chart')!;
    expect(chartData(back, d2, t2.chart)[0].ys).toEqual([3, 5, 7]);
  });
});
