// The Dashboard tab and panel: adding tiles (each fed by a table or block of cells), their
// right-click menu, and the side panel where every setting of a tile can be changed by hand.

import { popupMenu } from './sheet-view';
import type { SheetView } from './sheet-view';
import type { SheetCharts } from './sheet-chart-ui';
import { cardWidth, shownSize, textSize, tileGap, tileRow } from '../sheet/tile-sizes';
import { ask, Field } from './ask';
import { addInfo, withInfo } from './info-tip';
import { refText, readRef, nameIsRef, CHART_NAMES, ChartKind, hasLevels, isXY, mapChartRefs, type Chart } from '../sheet/chart';
import { chartData, labelTexts, plainTitle } from '../sheet/chart';
import { combinesRows, slicerWords } from '../sheet/dashboard';
import type { Workbook } from '../sheet/workbook';
import { qualifyRefs } from '../sheet/formula';
import {
  Dashboard, Tile, TileKind, Source, Aggregate, KpiTile, TableTile, SlicerTile, GalleryTile, TextTile, ChartTile,
  AGGREGATE_NAMES, TILE_NAMES, resolveSource, sourceKey, sourceName, columnOf, newTileId, freeSpot, chartOfColumns,
  levelChartOfSource, GALLERY_CARDS, TABLE_ROWS, tableRowLimit, hasFilters, withoutFilters, describePick, labelsName, tileChartData, tileMask, type Resolved,
} from '../sheet/dashboard';

export interface DashUiHost {
  readonly view: SheetView;
  readonly charts: SheetCharts;
  flash(msg: string, ms?: number): void;
  /** Open the side panel when it is folded away (SheetModeHost.openPanel). */
  openPanel?(): void;
}

type MenuItem = [string, () => void, boolean?] | null;
/** The kinds of chart a tile takes (the newer kinds need their own data: bin widths, sizes, raw repeat runs). */
export const DASH_CHART_KINDS: ChartKind[] = [
  'scatter', 'line', 'column', 'bar', 'area', 'pie',
  'sankey', 'treemap', 'decomp',
];
const KINDS = DASH_CHART_KINDS;
const AGGS = Object.keys(AGGREGATE_NAMES) as Aggregate[];
/** A chart's vertical axis title for rows combined by label ("Average Yield"; one of several columns: only the statistic). */
const groupTitle = (group: Aggregate, ys: string[]): string => `${AGGREGATE_NAMES[group]}${group === 'count' ? '' : ` ${ys.length === 1 ? ys[0] : ''}`}`.trim();
/** The axis that shows a chart's values, where the title its rows' combining gives goes: the horizontal one of a bar chart. */
export const valueAxis = (kind: ChartKind): 'x' | 'y' => (kind === 'bar' ? 'x' : 'y');
/**
 * The axis that holds the title `title` the rows' combining gave, or null when neither does (a title typed
 * by hand stays). A bar chart saved by an earlier version has it on the vertical axis, though its values
 * are on the horizontal one, where a title may have been typed since.
 */
const autoTitleAxis = (chart: Chart, title: string): 'x' | 'y' | null => {
  const a = valueAxis(chart.kind);
  if (chart[a].title === title) return a;
  return a === 'x' && chart.y.title === title ? 'y' : null;
};
/** A chart with the title taken off one axis (`from`, if any) and `title` put on another, unless that one has a title typed by hand. */
const moveTitle = (chart: Chart, from: 'x' | 'y' | null, to: 'x' | 'y', title: string | undefined): Chart => {
  const out = from ? { ...chart, [from]: { ...chart[from], title: undefined } } : chart;
  return from !== to && out[to].title ? out : { ...out, [to]: { ...out[to], title } };
};
/**
 * A chart's series' names as its data names its columns, as the axis title was made from them: a
 * blank header is Column2, a repeated one Score2, spaces around a name go. (A table's columns by
 * its own naming; a block of cells counted from the chart's leftmost column, its labels as a rule.)
 */
function seriesNames(wb: Workbook, chart: Chart): string[] {
  const refs = [...chart.series.map((x) => (nameIsRef(x) ? x.name : undefined)), ...chart.series.map((x) => x.x)];
  const places = refs.map((ref) => (ref ? readRef(wb, ref, wb.sheet) : null));
  return chart.series.map((x, i) => {
    if (!nameIsRef(x)) return x.name ?? '';
    const at = places[i];
    if (!at) return '';
    const { r1: r, c1: c } = at.range;
    const table = at.sheet.tables.find((t) => t.header && t.range.r1 === r && c >= t.range.c1 && c <= t.range.c2);
    const left = Math.min(c, ...places.filter((p) => p && p.sheet === at.sheet).map((p) => p!.range.c1));
    const res = resolveSource(wb, table ? { table: table.name } : { range: refText(at.sheet.name, { r1: r, c1: left, r2: r, c2: c }) });
    return res?.names[c - res.range.c1] ?? at.sheet.shownText(r, c).trim();
  });
}
const num = (s: string): number | undefined => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : undefined);

/** Tiles' usual sizes, in grid squares. */
const SIZES: Record<TileKind, [number, number]> = { chart: [6, 5], kpi: [3, 2], table: [6, 5], slicer: [3, 4], gallery: [6, 5], text: [12, 1] };

export class DashboardUi {
  constructor(private host: DashUiHost) {}

  private get view(): SheetView { return this.host.view; }
  private get dash(): Dashboard | null { return this.view.sheet?.dashboard ?? null; }
  private get wb() { return this.view.wb!; }

  private set(d: Dashboard, label: string): void {
    const s = this.view.sheet!;
    this.wb.edit(label, () => s.setDashboard(d), this.view.place());
  }

  private update(id: number, patch: Partial<Tile>, label = 'Change Tile'): void {
    this.view.dash.update(id, patch, label);
  }

  /** Every table in the workbook, and each sheet's block of data, as places tiles can read from. */
  sources(): { label: string; src: Source }[] {
    const out: { label: string; src: Source }[] = [];
    for (const s of this.wb.sheets) for (const t of s.tables) out.push({ label: `Table ${t.name} (${s.name})`, src: { table: t.name } });
    for (const s of this.wb.sheets) {
      if (s.dashboard || s.lastRow < 1 || s.lastCol < 0) continue;
      out.push({ label: `All of ${s.name} (A1 down to the last row)`, src: { range: refText(s.name, { r1: 0, c1: 0, r2: Math.max(s.lastRow, s.lastDataRow), c2: s.lastCol }) } });
    }
    return out;
  }

  /** Ask which table a new tile reads (skipped when there is only one). */
  private async pickSource(title: string): Promise<Source | null> {
    const list = this.sources();
    if (!list.length) { this.host.flash('There is no data to show yet: put a table on another sheet first (Format as Table makes one that grows).', 7000); return null; }
    if (list.length === 1) return list[0].src;
    const got = await ask(title, [
      { name: 'src', label: 'Data from', value: '0', options: [...list.map((x, i) => ({ value: String(i), label: x.label })), { value: 'cells', label: 'Other cells (type below)…' }] },
      { name: 'cells', label: 'Cells, with a header row', value: '', placeholder: 'Sheet1!A1:F30' },
    ], { ok: 'Next' });
    if (!got) return null;
    if (got.src === 'cells') {
      const t = got.cells.trim();
      if (!t) return null;
      const res = resolveSource(this.wb, { range: t.startsWith('=') ? t : '=' + t });
      if (!res) { this.host.flash(`${t} isn't a block of cells here (write it as Sheet1!A1:F30).`); return null; }
      return { range: refText(res.sheet.name, res.range) };
    }
    return list[Number(got.src)].src;
  }

  private place(kind: TileKind): Pick<Tile, 'x' | 'y' | 'w' | 'h'> {
    const [w, h] = SIZES[kind];
    const d = this.dash!;
    return { ...freeSpot(d, Math.min(w, d.cols), h), w: Math.min(w, d.cols), h };
  }

  private add(t: Tile): void {
    const d = this.dash!;
    this.set({ ...d, tiles: [...d.tiles, t] }, `Add ${TILE_NAMES[t.kind].toLowerCase()}`);
    this.view.dash.pick(t.id);
    this.view.focus();
  }

  /** Dashboard > a new tile of a kind, asking what it shows. */
  async addTile(kind: TileKind, chartKind: ChartKind = 'column'): Promise<void> {
    if (!this.dash) return;
    if (kind === 'text') {
      const got = await ask('Add Text', [
        { name: 'text', label: 'Text', value: '', type: 'textarea' },
        { name: 'size', label: 'Size', value: '20', type: 'number', unit: 'px' },
        { name: 'bold', label: 'Bold', value: 'true', type: 'checkbox' },
      ], { ok: 'Add' });
      if (!got || !got.text.trim()) return;
      this.add({ id: newTileId(), kind: 'text', ...this.place('text'), text: got.text, size: textSize(num(got.size) ?? 20), bold: got.bold === 'true' });
      return;
    }
    if (kind === 'chart') {
      // a chart already on a sheet can be copied in, or a new one made from a table's columns
      const existing = this.wb.sheets.flatMap((s) => s.charts.map((c) => ({ s, c })));
      if (existing.length) {
        const got = await ask('Add Chart', [{ name: 'from', label: 'Chart', value: 'new', options: [
          { value: 'new', label: 'A new chart of a table…' },
          ...existing.map((x, i) => ({ value: String(i), label: `Copy of ${plainTitle(x.c.title) || CHART_NAMES[x.c.kind]} (${x.s.name})` })),
        ] }], { ok: 'Next' });
        if (!got) return;
        if (got.from !== 'new') {
          // (without the part an Excel file had for it, which is the sheet's chart's)
          const from = existing[Number(got.from)];
          const { file: _file, ...c } = from.c;
          // (a reference that names no sheet meant the chart's own sheet: on the dashboard it says so)
          const chart = mapChartRefs({ ...c, id: newTileId() }, (f) => qualifyRefs(f, from.s.name));
          this.add({ id: newTileId(), kind: 'chart', ...this.place('chart'), chart });
          return;
        }
      }
    }
    const src = await this.pickSource(`Add ${TILE_NAMES[kind]}`);
    if (!src) return;
    const res = resolveSource(this.wb, src);
    if (!res) return;
    const cols = res.names.map((n) => ({ value: n, label: n }));
    const numeric = res.names.filter((_, i) => res.rows.some((r) => typeof res.sheet.value(r, res.range.c1 + i) === 'number'));
    const structCol = res.names.find((_, i) => res.rows.some((r) => !!res.sheet.cell(r, res.range.c1 + i)?.structure));
    const checks = (prefix: string, names: string[], on: (n: string) => boolean): Field[] => names.map((n) => ({ name: prefix + n, label: n, value: String(on(n)), type: 'checkbox' as const }));
    const picked = (got: Record<string, string>, prefix: string) => res.names.filter((n) => got[prefix + n] === 'true');
    const base = { id: newTileId(), ...this.place(kind) };
    switch (kind) {
      case 'chart': {
        if (hasLevels(chartKind)) return this.addLevelChart(res, base, chartKind);
        const got = await ask('Add Chart', [
          { name: 'kind', label: 'Type', value: chartKind, options: KINDS.map((k) => ({ value: k, label: CHART_NAMES[k] })) },
          { name: 'x', label: 'Horizontal axis (x or labels)', value: res.names[0], options: [{ value: '', label: '(1, 2, 3…)' }, ...cols] },
          { name: 'group', label: 'Rows with the same label', value: 'auto', options: [
            { value: 'auto', label: 'Average them if labels repeat' }, { value: '', label: 'One bar or point per row' },
            ...(['average', 'sum', 'count', 'median', 'min', 'max'] as Aggregate[]).map((a) => ({ value: a, label: `${AGGREGATE_NAMES[a]} of each label` })),
          ] },
          ...checks('y:', numeric, (n) => n === numeric.find((m) => m !== res.names[0])),
        ], { ok: 'Add', note: 'Check the columns of numbers to chart. Scatter charts always show every row.' });
        if (!got) return;
        if (hasLevels(got.kind as ChartKind)) return this.addLevelChart(res, base, got.kind as ChartKind);
        const ys = picked(got, 'y:');
        if (!ys.length) { this.host.flash('Select at least one column of numbers.'); return; }
        const chart = chartOfColumns(res, got.kind as ChartKind, got.x || undefined, ys, newTileId());
        const xc = columnOf(res, got.x);
        const repeats = xc !== null && new Set(res.rows.map((r) => res.sheet.shownText(r, xc))).size < res.rows.length;
        // (a scatter or box chart shows every row, so it combines none: no aggregation, and no axis title for one)
        const group = !combinesRows(chart.kind) ? undefined : got.group === 'auto' ? (repeats ? 'average' : undefined) : (got.group as Aggregate) || undefined;
        if (group && chart.kind !== 'pie') { const a = valueAxis(chart.kind); chart[a] = { ...chart[a], title: groupTitle(group, ys) }; }
        this.add({ ...base, kind: 'chart', chart, ...(group ? { group } : {}) });
        return;
      }
      case 'kpi': {
        const got = await ask('Add Headline Number', [
          { name: 'agg', label: 'Show the', value: numeric.length ? 'average' : 'count', options: AGGS.map((a) => ({ value: a, label: AGGREGATE_NAMES[a] })) },
          { name: 'col', label: 'of', value: numeric[0] ?? res.names[0], options: cols },
          { name: 'fmt', label: 'Number format', value: '', placeholder: 'automatic (or 0.0, 0%…)' },
          { name: 'suffix', label: 'Suffix', value: '', placeholder: ' %' },
          { name: 'target', label: 'Target (optional)', value: '', type: 'number' },
          { name: 'high', label: 'Higher is better', value: 'true', type: 'checkbox' },
        ], { ok: 'Add', note: 'The number follows the slicers. Its settings can also take any formula instead.' });
        if (!got) return;
        // (no title of its own: the tile names its statistic and column, and follows when they are changed)
        const t: KpiTile = { ...base, kind: 'kpi', source: src, column: got.col, agg: got.agg as Aggregate };
        if (got.fmt.trim()) t.numFmt = got.fmt.trim();
        if (got.suffix) t.suffix = got.suffix;
        if (num(got.target) !== undefined) { t.target = num(got.target); if (got.high !== 'true') t.higherIsBetter = false; }
        this.add(t);
        return;
      }
      case 'table': {
        const got = await ask('Add Table', checks('c:', res.names, () => true), { ok: 'Add', note: 'Check the columns to show. Click a heading on the dashboard to sort by it.' });
        if (!got) return;
        const columns = picked(got, 'c:');
        this.add({ ...base, kind: 'table', source: src, ...(columns.length && columns.length < res.names.length ? { columns } : {}), title: sourceName(src) });
        return;
      }
      case 'slicer': {
        const text = res.names.filter((n) => !numeric.includes(n) && n !== structCol);
        const got = await ask('Add Slicer', [{ name: 'col', label: 'Filter by', value: text[0] ?? res.names[0], options: cols }], { ok: 'Add', note: 'A button for each different value. Clicking buttons filters every tile fed by this table.' });
        if (!got) return;
        this.add({ ...base, kind: 'slicer', source: src, column: got.col });
        return;
      }
      case 'gallery': {
        if (!structCol) this.host.flash('No column of drawn structures found; select the column that holds them.', 6000);
        const got = await ask('Add Structure Gallery', [
          { name: 'col', label: 'Structures in', value: structCol ?? res.names[0], options: cols },
          { name: 'size', label: 'Card width', value: '140', type: 'number', unit: 'px' },
          ...checks('l:', res.names.filter((n) => n !== structCol), (n) => n === res.names.find((m) => m !== structCol) || n === numeric[0]),
        ], { ok: 'Add', note: 'Check what to write under each structure (an ID, a yield…).' });
        if (!got) return;
        this.add({ ...base, kind: 'gallery', source: src, structure: got.col, labels: picked(got, 'l:'), size: cardWidth(num(got.size) ?? 140), title: sourceName(src) });
        return;
      }
    }
  }

  /** How each chart of levels reads its columns, and what clicks on it do, for the Add dialog. */
  private static readonly LEVEL_NOTES: Partial<Record<ChartKind, string>> = {
    sankey: 'Check the columns for the rows to flow through, in table order: each becomes a column of nodes. On the dashboard, click a node or band to filter the other tiles by it.',
    treemap: 'Check the columns to break the total down by, in table order: the first makes the big boxes, the next the boxes inside them. On the dashboard, click a box to drill into it and filter the other tiles by it.',
    decomp: 'Check the columns to split the total by, in table order: each is a level of the tree. On the dashboard, click a node to split it by the next level and filter the other tiles by it, and click it again to close it.',
  };

  /** A tile with a chart of levels (Sankey chart, treemap or decomposition tree): its level columns, and the column weighing the rows. */
  private async addLevelChart(res: Resolved, base: Pick<Tile, 'id' | 'x' | 'y' | 'w' | 'h'>, kind: ChartKind): Promise<void> {
    const numeric = res.names.filter((_, i) => res.rows.some((r) => typeof res.sheet.value(r, res.range.c1 + i) === 'number'));
    const weights = numeric.at(-1) ?? '';
    const answers = await ask(`Add ${CHART_NAMES[kind]}`, [
      { name: 'weights', label: 'Weight of each row', value: weights, options: [{ value: '', label: 'Every row counts once' }, ...numeric.map((n) => ({ value: n, label: n }))] },
      ...res.names.map((n) => ({ name: 'level:' + n, label: n, value: String(!numeric.includes(n)), type: 'checkbox' as const })),
    ], { ok: 'Add', note: DashboardUi.LEVEL_NOTES[kind] });
    if (!answers) return;
    const levels = res.names.filter((n) => n !== answers.weights && answers['level:' + n] === 'true');
    if (!levels.length) { this.host.flash('Select at least one column of categories.'); return; }
    const chart = levelChartOfSource(res, levels, answers.weights || undefined, newTileId(), kind);
    const title = kind === 'decomp' ? `${answers.weights || 'Rows'} by ${levels.join(', ')}` : levels.join(' → ');
    // (placed for its own size: the spot found for a usual chart can overlap the tiles beside it)
    const d = this.dash!, w = Math.min(12, d.cols), h = kind === 'decomp' ? 7 : 6;
    this.add({ ...base, ...freeSpot(d, w, h), kind: 'chart', chart, title, w, h });
  }

  clearFilters(): void {
    const d = this.dash;
    if (d && hasFilters(d)) this.set(withoutFilters(d), 'Clear Filters');
  }

  /** Right-click on the dashboard: the tile's commands, or adding tiles. */
  contextMenu(x: number, y: number): void {
    const t = this.view.dash.pickedTile;
    const add: MenuItem[] = (Object.keys(TILE_NAMES) as TileKind[]).map((k) => [`Add ${TILE_NAMES[k]}…`, () => void this.addTile(k)] as MenuItem);
    if (!t) { popupMenu(x, y, [...add, null, ['Clear All Filters', () => this.clearFilters()], ['Dashboard Settings', () => this.focusPanel()]]); return; }
    const items: MenuItem[] = [];
    if (t.kind === 'chart') items.push(['Clear Chart Filter', () => this.clearPick(t), !!t.pick?.length], ...this.chartItems(t, x, y), null);
    if (t.kind === 'slicer') items.push(['Clear This Slicer', () => this.update(t.id, { selected: undefined } as Partial<SlicerTile>, 'Clear Slicer'), !!t.selected?.length], null);
    items.push(
      ['Settings…', () => this.focusPanel()],
      ['Duplicate', () => {
        const d = this.dash!;
        const copy = { ...structuredClone(t), id: newTileId(), ...freeSpot(d, t.w, t.h) } as Tile;
        // (a chart's id is the key its drawn data is saved under in .xlsx, so the copy needs its own; dashboard charts take their ids from the tile counter)
        if (copy.kind === 'chart') copy.chart = { ...copy.chart, id: newTileId() };
        this.add(copy);
      }],
      ['Delete Tile', () => this.view.dash.remove(t.id)],
      null,
      ...add,
    );
    popupMenu(x, y, items);
  }

  private chartItems(t: ChartTile, x: number, y: number): MenuItem[] {
    this.bindChart(t.id);
    return this.host.charts.menuItems(x, y).filter((m) => !m || !/^(Bring|Send|Delete Chart|All Settings)/.test(m[0]));
  }

  /** Let the chart tools (Chart tab, chart panel) change a chart tile. */
  bindChart(id: number | null): void {
    if (id === null) { this.host.charts.target = null; return; }
    this.host.charts.target = {
      get: () => (this.dash?.tiles.find((x) => x.id === id && x.kind === 'chart') as ChartTile | undefined)?.chart ?? null,
      set: (given, label) => {
        let chart = given;
        // a decomposition tree or a treemap filters by the part it is opened up to, so the filter follows the chart's path
        const before = (this.dash?.tiles.find((x) => x.id === id) as ChartTile | undefined)?.chart.path ?? [];
        const after = chart.path ?? [];
        const follow = (chart.kind === 'decomp' || chart.kind === 'treemap') && (after.length !== before.length || after.some((v, i) => v !== before[i]));
        const pick = after.length ? after.map((value, level) => ({ level, value })) : undefined;
        // a chart changed to one that shows every row (a scatter chart, a histogram, a treemap) combines none: its grouping goes, and
        // the axis title the grouping gave with it (one typed by hand stays)
        const t = this.dash?.tiles.find((x): x is ChartTile => x.id === id && x.kind === 'chart');
        const gave = t?.group ? groupTitle(t.group, seriesNames(this.wb, t.chart)) : null;
        const held = t && gave !== null ? autoTitleAxis(t.chart, gave) : null;
        // (still there in the chart as changed)
        const was = held && chart[held].title === gave ? held : null;
        if (t?.group && !combinesRows(chart.kind)) {
          this.update(id, { chart: was ? { ...chart, [was]: { ...chart[was], title: undefined } } : chart, group: undefined } as Partial<ChartTile>, label);
          return;
        }
        // (a column chart made a bar chart, or back: the automatic title goes to the axis that now shows the values)
        const now = valueAxis(chart.kind);
        if (was && t && chart.kind !== t.chart.kind && now !== was && !chart[now].title) chart = moveTitle(chart, was, now, chart[was].title);
        this.update(id, (follow ? { chart, pick } : { chart }) as Partial<ChartTile>, label);
      },
      remove: () => this.view.dash.remove(id),
      // (the pictures and the panel's readouts show what the tile shows: filtered and grouped as it is)
      data: (chart) => {
        const d = this.dash, t = d?.tiles.find((x): x is ChartTile => x.id === id && x.kind === 'chart');
        return tileChartData(this.wb, chart, t?.group, d ? tileMask(this.wb, d, id) : new Map());
      },
    };
  }

  /** What a chart tile picked, in words, its levels named by the header cells over their categories. */
  private pickWords(t: ChartTile): string {
    const names = t.chart.series.map((s) => labelsName(this.wb, s.x));
    // (each value as the chart draws it: a date, not its number)
    const text = labelTexts(chartData(this.wb, this.wb.sheet, { ...t.chart, showHidden: true }));
    return describePick({ ...t, pick: t.pick?.map(({ level, value }) => ({ level, value: text(level, value) })) }, names);
  }

  private clearPick(t: ChartTile): void {
    this.update(t.id, { pick: undefined } as Partial<ChartTile>, 'Clear Chart Filter');
  }

  focusPanel(): void {
    this.host.openPanel?.();
    document.querySelector<HTMLElement>('#cell-body input, #cell-body select, #cell-body textarea')?.focus();
  }

  // ---------------------------------------------------------------- the side panel

  panel(): HTMLElement[] {
    const d = this.dash!;
    const t = this.view.dash.pickedTile;
    const out: HTMLElement[] = [];
    const head = (s: string) => Object.assign(document.createElement('h4'), { textContent: s, className: 'cp-head' });
    const note = (s: string, cls = 'muted small') => Object.assign(document.createElement('p'), { textContent: s, className: cls });
    if (!t) {
      out.push(withInfo(head('Dashboard'), 'Click a tile to change it. Drag a tile to move it, or its corner to resize it. Slicer buttons filter every tile fed by the same table, and so does clicking a bar, slice, Sankey node or band, treemap box or decomposition tree node.'));
      out.push(row('Columns', numberBox(d.cols, (v) => {
        if (!v) return;
        // the tiles keep inside the grid as it will be (at most 24 columns), not as typed
        const n = Math.max(2, Math.min(24, Math.round(v)));
        this.set({ ...d, cols: n, tiles: d.tiles.map((x) => ({ ...x, w: Math.min(x.w, n), x: Math.min(x.x, Math.max(0, n - x.w)) })) }, 'Dashboard Columns');
      })));
      out.push(row('Row height', numberBox(tileRow(d.rowH), (v) => v !== undefined && this.set({ ...d, rowH: v > 0 ? tileRow(v) : 20 }, 'Dashboard Row Height'), '', 'px')));
      out.push(row('Gap', numberBox(tileGap(d.gap), (v) => v !== undefined && this.set({ ...d, gap: tileGap(v) }, 'Dashboard Gap'), '', 'px')));
      out.push(row('Background', colour(d.background ?? '#f3f4f6', (v) => this.set({ ...d, background: v }, 'Dashboard Background')), d.background ? button('Default', () => this.set({ ...d, background: undefined }, 'Dashboard Background')) : null));
      out.push(head('Add a tile'));
      const btns = document.createElement('div');
      btns.className = 'cp-buttons';
      for (const k of Object.keys(TILE_NAMES) as TileKind[]) btns.append(button(TILE_NAMES[k], () => void this.addTile(k)));
      out.push(btns);
      if (hasFilters(d)) {
        out.push(head('Filters on'));
        for (const x of d.tiles) {
          const words = x.kind === 'slicer' && x.selected?.length ? `${x.column}: ${slicerWords(this.wb, x).join(', ')}` : x.kind === 'chart' && x.pick?.length ? this.pickWords(x) : '';
          if (words) out.push(note(words, 'cp-value'));
        }
        out.push(rowOf(button('Clear All Filters', () => this.clearFilters())));
      }
      return out;
    }

    out.push(head(TILE_NAMES[t.kind]));
    out.push(row('Title', text(t.title ?? '', (v) => this.update(t.id, { title: v || undefined }, 'Tile Title'), t.kind === 'chart' ? 'none (the chart has its own)' : 'automatic')));
    out.push(row('Place', numberBox(t.x + 1, (v) => v && this.update(t.id, { x: Math.max(0, Math.min(d.cols - t.w, Math.round(v) - 1)) }, 'Move Tile'), '', 'across'), numberBox(t.y + 1, (v) => v && this.update(t.id, { y: Math.max(0, Math.round(v) - 1) }, 'Move Tile'), '', 'down')));
    out.push(row('Size', numberBox(t.w, (v) => v && this.update(t.id, { w: Math.max(1, Math.min(d.cols - t.x, Math.round(v))) }, 'Resize Tile'), '', 'wide'), numberBox(t.h, (v) => v && this.update(t.id, { h: Math.max(1, Math.round(v)) }, 'Resize Tile'), '', 'high')));
    out.push(row('Fill', colour(t.fill ?? '#ffffff', (v) => this.update(t.id, { fill: v === '#ffffff' ? undefined : v }, 'Tile Fill'))));

    const sourceRow = (src: Source | undefined, set: (s: Source) => void) => {
      const list = this.sources();
      const key = sourceKey(src);
      const options: [string, string][] = list.map((x) => [sourceKey(x.src), x.label]);
      if (src && !options.some(([k]) => k === key)) options.unshift([key, sourceName(src)]);
      return row('Data from', select(options, key, (k) => { const hit = list.find((x) => sourceKey(x.src) === k); if (hit) set(hit.src); }));
    };
    const res = 'source' in t ? resolveSource(this.wb, t.source) : null;
    const names: [string, string][] = (res?.names ?? []).map((n) => [n, n]);
    if ('source' in t && t.kind !== 'kpi' && !res) out.push(note(`The data (${sourceName(t.source)}) is no longer in this workbook. Choose a new source.`, 'cp-error'));

    switch (t.kind) {
      case 'chart': {
        this.bindChart(t.id);
        // the tile sets the chart's size, background and border, so those rows go
        const tileSets = new Set(['Size', 'Background', 'Border']);
        if (combinesRows(t.chart.kind)) {
          const same = row('Same labels', select([['', 'One bar or point per row'], ...(['average', 'sum', 'count', 'median', 'min', 'max'] as Aggregate[]).map((a): [string, string] => [a, `${AGGREGATE_NAMES[a]} of each`])], t.group ?? '', (v) => {
            // (the values axis's title the rows' combining gave follows it; one typed by hand stays)
            const group = (v as Aggregate) || undefined;
            const ys = seriesNames(this.wb, t.chart);
            const a = valueAxis(t.chart.kind);
            const held = t.group ? autoTitleAxis(t.chart, groupTitle(t.group, ys)) : null;
            const auto = t.group ? held !== null : t.chart[a].title === undefined;
            const chart = auto && t.chart.kind !== 'pie' ? moveTitle(t.chart, held, a, group ? groupTitle(group, ys) : undefined) : t.chart;
            this.update(t.id, { group, chart } as Partial<ChartTile>, 'Combine Rows');
          }));
          if (t.group === 'average' || t.group === 'median') addInfo(same.firstElementChild, 'Turn on error bars to show the standard deviation of each label.');
          out.push(same);
        } else if (t.group && isXY(t.chart.kind)) {
          // a scatter chart tile saved by an earlier version can still hold the rows' combining, and the axis title it
          // gave ("Average Yield"): a scatter chart shows every row, so this row only clears them (one typed by hand stays)
          // (a file can name a combining this version doesn't know, which can be cleared too)
          const was = t.group;
          const same = row('Same labels', select([['', 'One point per row'], [was, `${Object.hasOwn(AGGREGATE_NAMES, was) ? `${AGGREGATE_NAMES[was]} of each` : 'Rows combined'} (earlier version)`]], was, (v) => {
            if (v) return;
            const a = valueAxis(t.chart.kind);
            const auto = t.chart[a].title === groupTitle(was, seriesNames(this.wb, t.chart));
            const chart = auto ? { ...t.chart, [a]: { ...t.chart[a], title: undefined } } : t.chart;
            this.update(t.id, { group: undefined, chart } as Partial<ChartTile>, 'Combine Rows');
          }));
          addInfo(same.firstElementChild, 'A scatter chart shows every row. Choose One point per row to clear this setting, kept from an earlier version, and the axis title it gave.');
          out.push(same);
        }
        if (t.pick?.length) out.push(note(`Filtering by ${this.pickWords(t)}`, 'cp-value'), rowOf(button('Clear Chart Filter', () => this.clearPick(t))));
        out.push(...this.host.charts.panel(t.chart).slice(1).filter((el) => !tileSets.has(el.querySelector(':scope > span')?.textContent ?? '')));
        break;
      }
      case 'kpi': {
        out.push(sourceRow(t.source, (s) => this.update(t.id, { source: s } as Partial<KpiTile>)));
        // (a title that only named the old statistic and column, as one added before gets, goes: the automatic one follows)
        const autoTitle = t.title !== undefined && t.title === `${AGGREGATE_NAMES[t.agg]}${t.agg === 'count' ? '' : ` ${t.column}`}` ? { title: undefined } : {};
        out.push(row('Show the', select([...(AGGS.includes(t.agg) ? [] : [[t.agg, 'Unknown statistic'] as [string, string]]), ...AGGS.map((a): [string, string] => [a, AGGREGATE_NAMES[a]])], t.agg, (v) => this.update(t.id, { agg: v as Aggregate, ...autoTitle } as Partial<KpiTile>))));
        out.push(row('Of', select(names, t.column ?? '', (v) => this.update(t.id, { column: v, ...autoTitle } as Partial<KpiTile>))));
        out.push(row('Or a formula', text(t.formula ?? '', (v) => this.update(t.id, { formula: v ? (v.startsWith('=') ? v : '=' + v) : undefined } as Partial<KpiTile>, 'Tile Formula'), '=AVERAGE(Sheet1!C2:C30)', true)));
        out.push(row('Number format', text(t.numFmt ?? '', (v) => this.update(t.id, { numFmt: v || undefined } as Partial<KpiTile>), 'automatic')));
        out.push(row('Suffix', text(t.suffix ?? '', (v) => this.update(t.id, { suffix: v || undefined } as Partial<KpiTile>), ' %')));
        out.push(row('Target', numberBox(t.target, (v) => this.update(t.id, { target: v } as Partial<KpiTile>), 'none'), check(t.higherIsBetter !== false, (v) => this.update(t.id, { higherIsBetter: v ? undefined : false } as Partial<KpiTile>), 'Higher is better')));
        break;
      }
      case 'table': {
        out.push(sourceRow(t.source, (s) => this.update(t.id, { source: s, columns: undefined, sortBy: undefined } as Partial<TableTile>)));
        const shown = new Set(t.columns?.length ? t.columns : res?.names ?? []);
        for (const [n] of names) {
          const box: HTMLElement = check(shown.has(n), (v) => {
            const next = (res?.names ?? []).filter((m) => (m === n ? v : shown.has(m)));
            // (an empty list would mean every column, so the last one stays checked)
            if (!next.length) { (box.querySelector('input') ?? box as HTMLInputElement).checked = true; return; }
            this.update(t.id, { columns: next.length === res?.names.length ? undefined : next } as Partial<TableTile>, 'Table Columns');
          }, n);
          out.push(row('', box));
        }
        out.push(row('Sort by', select([['', '(sheet order)'], ...names], t.sortBy ?? '', (v) => this.update(t.id, { sortBy: v || undefined } as Partial<TableTile>)), check(!!t.descending, (v) => this.update(t.id, { descending: v || undefined } as Partial<TableTile>), 'Largest first')));
        out.push(row('Most rows', numberBox(tableRowLimit(t), (v) => this.update(t.id, { maxRows: v === undefined ? undefined : Math.max(1, Math.round(v)) } as Partial<TableTile>), String(TABLE_ROWS))));
        break;
      }
      case 'slicer': {
        out.push(sourceRow(t.source, (s) => this.update(t.id, { source: s, selected: undefined } as Partial<SlicerTile>)));
        const filterBy = row('Filter by', select(names, t.column, (v) => this.update(t.id, { column: v, selected: undefined } as Partial<SlicerTile>)));
        addInfo(filterBy.firstElementChild, 'Choose buttons on the tile to filter by them (choose one again to remove its filter).');
        out.push(filterBy);
        out.push(note(t.selected?.length ? `Showing only: ${t.selected.join(', ')}` : 'Showing everything.'));
        if (t.selected?.length) out.push(rowOf(button('Clear This Slicer', () => this.update(t.id, { selected: undefined } as Partial<SlicerTile>, 'Clear Slicer'))));
        break;
      }
      case 'gallery': {
        out.push(sourceRow(t.source, (s) => this.update(t.id, { source: s } as Partial<GalleryTile>)));
        out.push(row('Structures in', select(names, t.structure, (v) => this.update(t.id, { structure: v } as Partial<GalleryTile>))));
        out.push(row('Card width', numberBox(shownSize(t.size, cardWidth), (v) => this.update(t.id, { size: v === undefined ? undefined : cardWidth(v) } as Partial<GalleryTile>), '120', 'px')));
        out.push(row('Most cards', numberBox(t.maxCards, (v) => this.update(t.id, { maxCards: v === undefined ? undefined : Math.max(1, Math.round(v)) } as Partial<GalleryTile>), String(GALLERY_CARDS))));
        const labels = new Set(t.labels ?? []);
        out.push(withInfo(head('Card Labels'), 'Choose the columns shown under each structure.'));
        for (const [n] of names) if (n !== t.structure) out.push(row('', check(labels.has(n), (v) => this.update(t.id, { labels: (res?.names ?? []).filter((m) => (m === n ? v : labels.has(m))) } as Partial<GalleryTile>, 'Gallery Labels'), n)));
        break;
      }
      case 'text': {
        const ta = document.createElement('textarea');
        ta.value = t.text;
        ta.rows = 3;
        ta.className = 'cp-textarea';
        ta.addEventListener('keydown', (e) => e.stopPropagation());
        ta.addEventListener('change', () => this.update(t.id, { text: ta.value } as Partial<TextTile>, 'Tile Text'));
        out.push(ta);
        out.push(row('Size', numberBox(shownSize(t.size, textSize), (v) => this.update(t.id, { size: v === undefined ? undefined : textSize(v) } as Partial<TextTile>), '16', 'px'), check(!!t.bold, (v) => this.update(t.id, { bold: v || undefined } as Partial<TextTile>), 'Bold')));
        out.push(row('Align', select([['left', 'Left'], ['center', 'Center'], ['right', 'Right']], t.align ?? 'left', (v) => this.update(t.id, { align: v as TextTile['align'] } as Partial<TextTile>))));
        out.push(row('Color', colour(t.color ?? '#1f2937', (v) => this.update(t.id, { color: v } as Partial<TextTile>))));
        break;
      }
    }
    out.push(rowOf(button('Delete Tile', () => this.view.dash.remove(t.id))));
    return out;
  }
}

// ---------------------------------------------------------------- panel controls (as the chart panel's)

function row(label: string, ...controls: (HTMLElement | null)[]): HTMLElement {
  const r = document.createElement('div');
  r.className = 'cp-row cp-chart-row';
  r.append(Object.assign(document.createElement('span'), { textContent: label }), ...controls.filter((x): x is HTMLElement => !!x));
  return r;
}

function rowOf(...bs: HTMLElement[]): HTMLElement {
  const d = document.createElement('div');
  d.className = 'cp-buttons';
  d.append(...bs);
  return d;
}

function button(label: string, fn: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}

const stop = (el: HTMLElement) => el.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter' && el instanceof HTMLInputElement) el.blur();
});

function text(value: string, set: (v: string) => void, placeholder = '', wide = false): HTMLInputElement {
  const i = document.createElement('input');
  i.value = value;
  i.placeholder = placeholder;
  i.spellcheck = false;
  if (wide) i.className = 'cp-ref';
  stop(i);
  i.addEventListener('change', () => set(i.value.trim()));
  return i;
}

function numberBox(value: number | undefined, set: (v: number | undefined) => void, placeholder = '', unit = ''): HTMLElement {
  const i = document.createElement('input');
  i.type = 'number';
  i.step = 'any';
  i.value = value === undefined ? '' : String(value);
  i.placeholder = placeholder;
  stop(i);
  i.addEventListener('change', () => set(num(i.value)));
  if (!unit) return i;
  const w = document.createElement('label');
  w.className = 'cp-unit';
  w.append(i, document.createTextNode(` ${unit}`));
  return w;
}

function select(options: [string, string][], value: string, set: (v: string) => void): HTMLSelectElement {
  const s = document.createElement('select');
  for (const [v, l] of options) s.add(new Option(l, v, false, v === value));
  s.value = value;
  stop(s);
  s.addEventListener('change', () => set(s.value));
  return s;
}

function check(on: boolean, set: (v: boolean) => void, label = ''): HTMLElement {
  const i = document.createElement('input');
  i.type = 'checkbox';
  i.checked = on;
  i.addEventListener('change', () => set(i.checked));
  if (!label) return i;
  const l = document.createElement('label');
  l.className = 'cp-check';
  l.append(i, document.createTextNode(` ${label}`));
  return l;
}

function colour(value: string, set: (v: string) => void): HTMLInputElement {
  const i = document.createElement('input');
  i.type = 'color';
  i.value = /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  i.addEventListener('change', () => set(i.value));
  return i;
}

