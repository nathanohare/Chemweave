// @vitest-environment jsdom
//
// Charts and dashboards over dates, tables side by side, filtered tables and charts that work on
// every row: labels are drawn as their cells show them while clicks and grouping still go by the
// value, and each tile shows only the rows of its own data that are left.
//
// Dates: Excel counts days from 1900, so 1 January 2024 is 45292 (Microsoft Support, "DATE function").

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import {
  newDashboard, resolveSource, kpiValue, tileMask, tileChartData, chartOfColumns, slicerButtons, distinctValues, slicerWords, shownRows, groupSeries,
  type ChartTile, type Dashboard, type KpiTile, type SlicerTile, type Tile,
} from '../src/sheet/dashboard';
import { chartData, chartFromRange, boundedChartFromRange, catTexts, type Chart, type ChartKind } from '../src/sheet/chart';
import { chartItems, drawChart } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { DashboardView, type DashHost } from '../src/ui/dashboard-view';
import { withKind } from '../src/ui/sheet-chart-ui';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import { writeXlsx, type XlsxPictures } from '../src/io/xlsx';

const DATE = 'yyyy-mm-dd';
type Cell = string | [string, string];

/** Fill a sheet from its top-left corner: text as typed, or [text, number format]. */
function fill(s: Sheet, rows: Cell[][], at = { r: 0, c: 0 }): void {
  s.wb.edit('fill', () => rows.forEach((row, i) => row.forEach((v, j) => {
    const [input, numFmt] = typeof v === 'string' ? [v, undefined] : v;
    if (input !== '') s.setCell(at.r + i, at.c + j, { input, ...(numFmt ? { style: { numFmt } } : {}) });
  })));
}

/** Yields by day: 1 to 3 January 2024. */
function days(): Workbook {
  const wb = new Workbook(['Runs']);
  fill(wb.sheet, [['Date', 'Yield'], [['45292', DATE], '72'], [['45293', DATE], '81'], [['45294', DATE], '45']]);
  return wb;
}
const words = (c: Chart, wb: Workbook) => chartItems(c, chartData(wb, wb.sheet, c)).flatMap((i) => (i.kind === 'text' ? [i.text] : []));
const BLOCK = { r1: 0, c1: 0, r2: 3, c2: 1 };
const JAN = ['2024-01-01', '2024-01-02', '2024-01-03'];

describe('category labels are drawn as their cells show them', () => {
  /** Dates as the labels, whatever chart is made of them. */
  const chart = (wb: Workbook, kind: ChartKind): Chart => ({
    ...chartFromRange(wb.sheet, BLOCK, kind), legend: kind === 'pie' ? 'right' : 'none',
    series: [{ name: 'Yield', x: '=Runs!$A$2:$A$4', y: '=Runs!$B$2:$B$4' }],
  });

  it.each(['column', 'line', 'bar', 'area', 'combo', 'radar', 'box', 'pie', 'sankey', 'treemap', 'decomp'] as ChartKind[])('dates on a %s chart', (kind) => {
    const wb = days();
    const text = words({ ...chart(wb, kind), w: 900, h: 600 }, wb).join('\n');
    for (const d of JAN) expect(text).toContain(d);
    expect(text).not.toContain('4529');
  });

  it('percentages, TRUE and FALSE too, and plain numbers as before', () => {
    const wb = new Workbook(['Runs']);
    fill(wb.sheet, [['Load', 'Yield'], [['0.5', '0%'], '1'], ['TRUE', '2'], ['1.5', '3'], ['Pd', '4']]);
    const c = { ...chart(wb, 'column'), series: [{ x: '=Runs!$A$2:$A$5', y: '=Runs!$B$2:$B$5' }] };
    expect(catTexts(chartData(wb, wb.sheet, c)[0])).toEqual(['50%', 'TRUE', '1.5', 'Pd']);
  });

  it('the axis\'s own number format goes before the cells\', on the axis that shows the categories', () => {
    const wb = days();
    const col = { ...chart(wb, 'column'), x: { numFmt: 'd mmm' } };
    expect(words(col, wb)).toContain('2 Jan');
    // a column chart made a bar chart shows its categories down the side: the format goes with them
    const bar = withKind(col, 'bar');
    expect(bar.y.numFmt).toBe('d mmm');
    expect(bar.x.numFmt).toBeUndefined();
    expect(words(bar, wb)).toContain('2 Jan');
  });

  it('a click still picks the value, so files with a pick saved in them work', () => {
    const wb = days();
    const c = chart(wb, 'column');
    const parts = drawChart(new VectorContext(), c, chartData(wb, wb.sheet, c), c.w, c.h).parts!;
    expect(parts.map((p) => p.pick[0].value)).toEqual(['45292', '45293', '45294']);
  });

  it('a series named by a date cell is named as the cell shows', () => {
    const wb = new Workbook(['Runs']);
    fill(wb.sheet, [['Ligand', ['45292', DATE]], ['dppf', '72']]);
    const c = { ...chart(wb, 'column'), series: [{ name: '=Runs!$B$1', x: '=Runs!$A$2:$A$2', y: '=Runs!$B$2:$B$2' }] };
    expect(chartData(wb, wb.sheet, c)[0].name).toBe('2024-01-01');
  });

  it('rows combined by label keep the labels as shown', () => {
    const wb = new Workbook(['Runs']);
    fill(wb.sheet, [['Date', 'Yield'], [['45292', DATE], '70'], [['45293', DATE], '50'], [['45292', DATE], '80']]);
    const [d] = groupSeries(chartData(wb, wb.sheet, chart(wb, 'column')), 'column', 'average');
    expect(catTexts(d)).toEqual(['2024-01-01', '2024-01-02']);
    expect(d.ys).toEqual([75, 50]);
  });

  it('Excel is given the dates as numbers with their format', async () => {
    const wb = days();
    wb.edit('chart', () => wb.sheet.setCharts([chart(wb, 'column')]));
    const xml = strFromU8(unzipSync(await writeXlsx(wb, {} as XlsxPictures))['xl/charts/chart1.xml']);
    expect(xml).toContain(`<c:cat><c:numRef><c:f>Runs!$A$2:$A$4</c:f><c:numCache><c:formatCode>${DATE}</c:formatCode><c:ptCount val="3"/><c:pt idx="0"><c:v>45292</c:v>`);
  });
});

describe('a new chart of a date column', () => {
  it.each(['line', 'column', 'bar', 'area', 'pie', 'box', 'radar'] as ChartKind[])('a %s chart takes the dates as its categories', (kind) => {
    const wb = days();
    const c = boundedChartFromRange(wb.sheet, BLOCK, kind)!;
    expect(c.series.map((s) => [s.x, s.y])).toEqual([['=Runs!$A$2:$A$4', '=Runs!$B$2:$B$4']]);
  });

  it('times too, a first date cell left blank, and a block with no header row', () => {
    const wb = new Workbook(['Runs']);
    fill(wb.sheet, [[['0.25', 'h:mm'], '5'], [['0.5', 'h:mm'], '9'], ['', ''], ['', '4'], [['45293', DATE], '6']]);
    expect(chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'line').series.map((s) => s.y)).toEqual(['=Runs!$B$1:$B$2']);
    expect(chartFromRange(wb.sheet, { r1: 3, c1: 0, r2: 4, c2: 1 }, 'line').series.map((s) => s.y)).toEqual(['=Runs!$B$4:$B$5']);
  });

  it('a histogram counts the numbers beside the dates, and a column of plain numbers is still data', () => {
    const wb = days();
    expect(chartFromRange(wb.sheet, BLOCK, 'histogram').series[0].y).toBe('=Runs!$B$2:$B$4');
    fill(wb.sheet, [['Time'], ['1'], ['2'], ['3']]);
    wb.edit('plain', () => { for (let r = 1; r < 4; r++) wb.sheet.setCell(r, 0, { input: String(r) }); });
    expect(chartFromRange(wb.sheet, BLOCK, 'column').series).toHaveLength(2);
    // dates alone are the data
    const only = days();
    expect(chartFromRange(only.sheet, { ...BLOCK, c2: 0 }, 'column').series[0].y).toBe('=Runs!$A$2:$A$4');
  });
});

const place = { x: 0, y: 0, w: 4, h: 4 };
const dash = (...tiles: Tile[]): Dashboard => ({ ...newDashboard(), tiles });
const slicer = (source: SlicerTile['source'], column: string, selected?: string[], id = 50): SlicerTile => ({ id, kind: 'slicer', ...place, source, column, ...(selected ? { selected } : {}) });
const kpi = (source: KpiTile['source'], column: string, agg: KpiTile['agg'] = 'sum'): KpiTile => ({ id: 60, kind: 'kpi', ...place, source, column, agg });

/** Two runs of each of two catalysts, as a chart tile of the yields. */
function repeats(kind: ChartKind, group?: ChartTile['group']): { wb: Workbook; tile: ChartTile } {
  const wb = new Workbook(['Runs', 'Page']);
  fill(wb.sheet, [['Catalyst', 'Yield'], ['Pd', '70'], ['Ni', '40'], ['Pd', '90'], ['Ni', '60']]);
  const res = resolveSource(wb, { range: 'Runs!A1:B5' })!;
  return { wb, tile: { id: 1, kind: 'chart', ...place, chart: { ...chartOfColumns(res, 'column', 'Catalyst', ['Yield'], 11), kind }, ...(group ? { group } : {}) } };
}

describe('charts that work on every row are not given combined rows', () => {
  it.each(['box', 'histogram', 'treemap', 'sankey', 'decomp', 'scatter'] as ChartKind[])('a %s chart gets every row', (kind) => {
    const { wb, tile } = repeats(kind, 'average');
    expect(tileChartData(wb, tile.chart, tile.group, new Map())[0].ys).toEqual([70, 40, 90, 60]);
  });

  it('a column chart changed to box and whisker drops its grouping and the axis title it gave, in one undo step', () => {
    const { wb, tile } = repeats('column', 'average');
    tile.chart.y = { ...tile.chart.y, title: 'Average Yield' };
    const page = wb.sheets[1];
    wb.edit('dash', () => page.setDashboard(dash(tile)));
    const target: { target: { set(c: Chart, label: string): void } | null } = { target: null };
    const update = (id: number, patch: Partial<Tile>, label: string) => wb.edit(label, () => page.setDashboard({ ...page.dashboard!, tiles: page.dashboard!.tiles.map((t) => (t.id === id ? { ...t, ...patch } as Tile : t)) }));
    const ui = new DashboardUi({ view: { sheet: page, wb, dash: { update } }, charts: target, flash: () => {} } as never);
    ui.bindChart(1);
    target.target!.set({ ...tile.chart, kind: 'box' }, 'Chart Type');
    const now = page.dashboard!.tiles[0] as ChartTile;
    expect(now.group).toBeUndefined();
    expect(now.chart.kind).toBe('box');
    expect(now.chart.y.title).toBeUndefined();
    wb.undo();
    expect((page.dashboard!.tiles[0] as ChartTile).group).toBe('average');
  });
});

describe('slicer buttons show what the cells show', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('dates, percentages and TRUE, each standing for its value', () => {
    const wb = new Workbook(['Runs']);
    fill(wb.sheet, [['Date', 'Load', 'Dry'], [['45293', DATE], ['0.5', '0%'], 'TRUE'], [['45292', DATE], ['0.1', '0%'], 'FALSE'], [['45293', DATE], '', 'TRUE']]);
    const src = { range: 'Runs!A1:C4' };
    expect(slicerButtons(wb, src, 'Date')).toEqual([{ text: '2024-01-01', values: ['45292'] }, { text: '2024-01-02', values: ['45293'] }]);
    expect(slicerButtons(wb, src, 'Load').map((b) => b.text)).toEqual(['50%', '10%', '(blank)']);
    expect(slicerButtons(wb, src, 'Dry').map((b) => b.text)).toEqual(['TRUE', 'FALSE']);
    // what is kept in the file is the value, as before
    expect(distinctValues(wb, src, 'Date')).toEqual(['45292', '45293']);
    expect(slicerWords(wb, slicer(src, 'Date', ['45293', '40000']))).toEqual(['2024-01-02', '40000']);
  });

  it('Excel is given a dashboard with the dates as they show, under its chart and in its slicer', () => {
    const wb = days();
    const d = dash(slicer({ range: 'Runs!A1:B4' }, 'Date', ['45292', '45294']), { id: 1, kind: 'chart', x: 6, y: 0, w: 6, h: 5, chart: chartFromRange(wb.sheet, BLOCK, 'column') });
    const page = wb.addSheet('Page');
    wb.edit('dash', () => page.setDashboard(d));
    const { sheet, data } = dashboardStandIn(wb, page);
    const text = [...sheet.cells.values()].map((c) => c.input);
    expect(text).toContain('Showing Date: 2024-01-01, 2024-01-03');
    expect(text.filter((t) => /2024|4529/.test(t ?? '')).map((t) => t!.replace(/^'/, ''))).toEqual(expect.arrayContaining(['2024-01-01', '2024-01-03']));
    expect(text.join(' ')).not.toContain('4529');
    expect([...data.values()][0][0].cats).toEqual(['2024-01-01', '2024-01-03']);
  });

  it('values shown the same are one button, and it picks all of them', () => {
    const wb = new Workbook(['Runs']);
    fill(wb.sheet, [['Date', 'n'], [['45292.25', DATE], '1'], [['45292.75', DATE], '2'], [['45293', DATE], '4']]);
    const src = { range: 'Runs!A1:B4' };
    expect(slicerButtons(wb, src, 'Date')).toEqual([{ text: '2024-01-01', values: ['45292.25', '45292.75'] }, { text: '2024-01-02', values: ['45293'] }]);
    expect(kpiValue(wb, kpi(src, 'n'), tileMask(wb, dash(slicer(src, 'Date', ['45292.25']))))).toBe(3);
  });

  it('on the dashboard, a click on a date\'s button filters by it', () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const wb = new Workbook(['Page', 'Runs']);
    fill(wb.sheets[1], [['Date', 'Yield'], [['45292', DATE], '72'], [['45293', DATE], '81']]);
    const page = wb.sheets[0];
    wb.edit('dash', () => page.setDashboard(dash(slicer({ range: 'Runs!A1:B3' }, 'Date'))));
    const root = document.createElement('div');
    const view = new DashboardView(root, { wb, zoom: 1, picked: () => {}, setDashboard: (d: Dashboard, label: string) => wb.edit(label, () => page.setDashboard(d)) } as unknown as DashHost);
    view.show(page);
    view.draw();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.dash-slicer button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['2024-01-01', '2024-01-02']);
    buttons[1].click();
    expect((page.dashboard!.tiles[0] as SlicerTile).selected).toEqual(['45293']);
    view.draw();
    expect([...root.querySelectorAll('.dash-slicer button')].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    root.querySelectorAll<HTMLButtonElement>('.dash-slicer button')[1].click();
    expect((page.dashboard!.tiles[0] as SlicerTile).selected).toBeUndefined();
  });
});

/** Two tables side by side on one sheet: Runs in A1:B5, Costs in D1:E5, and a block in no table in G1:H5. */
function sideBySide(gap = 1): Workbook {
  const wb = new Workbook(['Data']);
  const s = wb.sheet, two = 2 + gap;
  fill(s, [['Metal', 'Yield'], ['Pd', '1'], ['Ni', '2'], ['Pd', '4'], ['Cu', '8']]);
  fill(s, [['Item', 'Cost'], ['THF', '10'], ['DMF', '20'], ['MeCN', '40'], ['DMSO', '80']], { r: 0, c: two });
  wb.edit('tables', () => s.setTables([
    { ...newTable({ r1: 0, c1: 0, r2: 4, c2: 1 }, []), name: 'Runs' },
    { ...newTable({ r1: 0, c1: two, r2: 4, c2: two + 1 }, []), name: 'Costs' },
  ]));
  return wb;
}

describe('tables side by side on one sheet', () => {
  const runs = { table: 'Runs' }, costs = { table: 'Costs' };
  const tile = (wb: Workbook, src: SlicerTile['source'], x: string, y: string, pick?: string, id = 1): ChartTile => ({
    id, kind: 'chart', ...place, chart: chartOfColumns(resolveSource(wb, src)!, 'column', x, [y], id + 100), ...(pick ? { pick: [{ level: 0, value: pick }] } : {}),
  });

  it.each([0, 1])('a slicer on one filters its own tiles only (%i blank columns between)', (gap) => {
    const wb = sideBySide(gap);
    const mask = tileMask(wb, dash(slicer(runs, 'Metal', ['Pd'])));
    expect(kpiValue(wb, kpi(runs, 'Yield'), mask)).toBe(5);
    expect(kpiValue(wb, kpi(costs, 'Cost'), mask)).toBe(150);
    expect(shownRows(resolveSource(wb, costs)!, mask)).toEqual([1, 2, 3, 4]);
    expect(tileChartData(wb, tile(wb, runs, 'Metal', 'Yield').chart, undefined, mask)[0].ys).toEqual([1, 4]);
    expect(tileChartData(wb, tile(wb, costs, 'Item', 'Cost').chart, undefined, mask)[0].ys).toEqual([10, 20, 40, 80]);
    // a slicer on each: both filter, each its own
    const both = tileMask(wb, dash(slicer(runs, 'Metal', ['Pd']), slicer(costs, 'Item', ['DMF'], 51)));
    expect(kpiValue(wb, kpi(runs, 'Yield'), both)).toBe(5);
    expect(kpiValue(wb, kpi(costs, 'Cost'), both)).toBe(20);
  });

  it.each([0, 1])('so does a click on a chart of one (%i blank columns between)', (gap) => {
    const wb = sideBySide(gap);
    const mask = tileMask(wb, dash(tile(wb, runs, 'Metal', 'Yield', 'Ni')));
    expect(kpiValue(wb, kpi(runs, 'Yield'), mask)).toBe(2);
    expect(kpiValue(wb, kpi(costs, 'Cost'), mask)).toBe(150);
  });

  it('blocks in no table are told apart by a blank column, and a block of part of a table filters the table', () => {
    const wb = sideBySide();
    fill(wb.sheet, [['Day', 'Temp', 'Rate'], ['Mon', '1', '3'], ['Tue', '2', '5']], { r: 0, c: 7 });
    const mask = tileMask(wb, dash(tile(wb, { range: 'Data!H1:J3' }, 'Day', 'Temp', 'Tue')));
    expect(kpiValue(wb, kpi({ range: 'Data!H1:J3' }, 'Rate'), mask)).toBe(5);
    expect(kpiValue(wb, kpi(costs, 'Cost'), mask)).toBe(150);
    const part = tileMask(wb, dash(slicer({ range: 'Data!A1:A5' }, 'Metal', ['Cu'])));
    expect(kpiValue(wb, kpi(runs, 'Yield'), part)).toBe(8);
  });

  it('a chart of a table and of a column beside it keeps the two in step', () => {
    const wb = sideBySide();
    const c = tile(wb, runs, 'Metal', 'Yield').chart;
    c.series.push({ x: c.series[0].x, y: '=Data!$E$2:$E$5' });
    const shown = chartData(wb, wb.sheet, c, tileMask(wb, dash(slicer(runs, 'Metal', ['Pd']))));
    expect(shown.map((d) => d.ys)).toEqual([[1, 4], [10, 40]]);
  });
});

describe('rows hidden by the source\'s filter', () => {
  it('are left out of every tile, as charts leave them out', () => {
    const wb = sideBySide();
    wb.edit('hide', () => { wb.sheet.setRowHidden(2, true); wb.sheet.setRowHidden(4, true); });
    const none = tileMask(wb, dash());
    const res = resolveSource(wb, { table: 'Runs' })!;
    const chart = chartOfColumns(res, 'column', 'Metal', ['Yield'], 9);
    expect(tileChartData(wb, chart, undefined, none)[0].ys).toEqual([1, 4]);
    expect(kpiValue(wb, kpi({ table: 'Runs' }, 'Yield'), none)).toBe(5);
    expect(kpiValue(wb, kpi({ table: 'Runs' }, 'Yield', 'count'), none)).toBe(2);
    expect(shownRows(res, none)).toEqual([1, 3]);
    // with a slicer as well, a row must pass both
    expect(kpiValue(wb, kpi({ table: 'Runs' }, 'Yield'), tileMask(wb, dash(slicer({ table: 'Runs' }, 'Metal', ['Ni', 'Pd']))))).toBe(5);
    wb.undo();
    expect(kpiValue(wb, kpi({ table: 'Runs' }, 'Yield'), none)).toBe(15);
  });
});
