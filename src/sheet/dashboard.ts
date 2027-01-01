// Dashboards: a sheet of tiles (charts, headline numbers, tables, slicers, galleries of
// structures, notes) laid out on a grid and fed by the workbook's tables. Clicking values in a
// slicer filters every tile fed by the same table, as PowerBI's slicers do. Clicking a chart's
// bar, slice, Sankey node or band, treemap box or decomposition tree node filters them the same
// way, and the chart clicked shows what it picked. The cells themselves never change.

import { idAfter } from './file-ids';
import type { Sheet, Workbook } from './workbook';
import type { Range } from './refs';
import { inRange } from './refs';
import { tileRows } from './tile-sizes';
import type { Value } from './values';
import { isError } from './values';
import {
  Chart, CategoryPick, SeriesData, RowMask, RowsOut, rowsLeftOut, readRef, refText, mapChartRefs, levelChart, cellLabel, labelTexts, unionParts, isXY, hasLevels, isChartEx,
  chartData, headingTitle, plainTitle,
} from './chart';
import { adjustFormula, renameSheetInFormula, SheetChange } from './formula';

/** Where a tile's rows come from: a table by name (it grows with the table), or a block of cells with a header row. */
export interface Source {
  table?: string;
  range?: string;
}

export type Aggregate = 'count' | 'countValues' | 'sum' | 'average' | 'median' | 'min' | 'max' | 'stdev' | 'distinct';

export const AGGREGATE_NAMES: Record<Aggregate, string> = {
  count: 'Number of rows', countValues: 'Number of values', sum: 'Sum', average: 'Average', median: 'Median', min: 'Smallest', max: 'Largest', stdev: 'Standard deviation', distinct: 'Number of different values',
};

interface TileBase {
  id: number;
  /** Place on the grid: column, row, width and height in grid squares. */
  x: number; y: number; w: number; h: number;
  title?: string;
  /** Background colour of the tile (unset: white). */
  fill?: string;
}

export interface ChartTile extends TileBase {
  kind: 'chart';
  chart: Chart;
  /** Rows with the same label are combined into one bar or point (an average, a total…); unset: one per row. */
  group?: Aggregate;
  /** The categories a click on the chart picked: the other tiles leave out the rows not in them, as for a slicer. */
  pick?: CategoryPick;
}
export interface KpiTile extends TileBase {
  kind: 'kpi';
  source?: Source;
  column?: string;
  agg: Aggregate;
  /** Instead of an aggregate: any formula ("=AVERAGE(Sheet1!C2:C20)"), which slicers don't filter. */
  formula?: string;
  numFmt?: string;
  /** A target: the number shows green when it meets it (or red when not). */
  target?: number;
  higherIsBetter?: boolean;
  /** Text after the number (" %", " h"). */
  suffix?: string;
}
export interface TableTile extends TileBase { kind: 'table'; source: Source; columns?: string[]; sortBy?: string; descending?: boolean; maxRows?: number }
export interface SlicerTile extends TileBase { kind: 'slicer'; source: Source; column: string; selected?: string[] }
/** At most this many cards in a Structure Gallery unless its settings say otherwise (a card and a picture each). */
export const GALLERY_CARDS = 200;
/** The most rows a table tile shows, unless its Most rows says otherwise. */
export const TABLE_ROWS = 200;
/** A table tile's own row limit, as the tile and its settings both show it (2 of a file's 2.5); undefined for the usual one, or for one from a file that is no number of 1 or more. */
export const tableRowLimit = (t: TableTile): number | undefined => (Number.isFinite(t.maxRows) && t.maxRows! >= 1 ? Math.floor(t.maxRows!) : undefined);
export interface GalleryTile extends TileBase { kind: 'gallery'; source: Source; structure: string; labels?: string[]; size?: number; maxCards?: number }
export interface TextTile extends TileBase { kind: 'text'; text: string; size?: number; bold?: boolean; align?: 'left' | 'center' | 'right'; color?: string }

export type Tile = ChartTile | KpiTile | TableTile | SlicerTile | GalleryTile | TextTile;
export type TileKind = Tile['kind'];

export const TILE_NAMES: Record<TileKind, string> = {
  chart: 'Chart', kpi: 'Headline number', table: 'Table', slicer: 'Slicer (filter buttons)', gallery: 'Structure gallery', text: 'Text',
};

export interface Dashboard {
  tiles: Tile[];
  /** Grid columns across the page (tiles snap to them). */
  cols: number;
  /** Height of a grid row, in pixels at 100%. */
  rowH: number;
  /** Space between tiles, in pixels. */
  gap: number;
  background?: string;
}

export const newDashboard = (): Dashboard => ({ tiles: [], cols: 12, rowH: 60, gap: 10 });

let nextTileId = 1;
export function seenTileId(id: number): void { nextTileId = idAfter(nextTileId, id); }
export const newTileId = (): number => nextTileId++;

// ---------------------------------------------------------------- sources

export interface Resolved {
  sheet: Sheet;
  range: Range;
  /** Column names from the header row (made unique). */
  names: string[];
  /** The rows of data (header and totals rows left out). */
  rows: number[];
  /** The header row, or null for a table without one (its names are the table's own). */
  header: number | null;
  /** The first row of data. */
  first: number;
}

/** The cells a source names; null when its table or sheet has gone. `home`, here and below: the sheet cells named without one are on, the dashboard's own (the sheet showing, while it shows). */
export function resolveSource(wb: Workbook, src: Source | undefined, home = wb.sheet): Resolved | null {
  if (!src) return null;
  let sheet: Sheet | undefined, range: Range | undefined, totals = false;
  // a table without a header row: its names are its own (from its file, or Column1, Column2…)
  let own: (string | undefined)[] | null = null;
  if (src.table) {
    for (const s of wb.sheets) {
      const t = s.tables.find((x) => x.name.toLowerCase() === src.table!.toLowerCase());
      if (t) { sheet = s; range = t.range; totals = !!t.totals; if (!t.header) own = (t.columns ?? []).map((x) => x.name); break; }
    }
  }
  if (!sheet && src.range) {
    const got = readRef(wb, src.range, home);
    if (got) {
      sheet = got.sheet;
      // a whole-column or overlong block stops at the last row in use
      range = { ...got.range, r2: Math.min(got.range.r2, Math.max(got.range.r1, got.sheet.lastRow, got.sheet.lastDataRow)) };
    }
  }
  if (!sheet || !range) return null;
  const heads: string[] = [];
  for (let c = range.c1; c <= range.c2; c++) heads.push((own ? own[c - range.c1]?.trim() : sheet.shownText(range.r1, c).trim()) || `Column${c - range.c1 + 1}`);
  // the second Yield is Yield2, or the next number no column has
  const taken = new Set(heads.map((n) => n.toLowerCase())), seen = new Map<string, number>();
  const names = heads.map((n) => {
    const k = n.toLowerCase();
    let count = (seen.get(k) ?? 0) + 1;
    if (count > 1) while (taken.has(`${k}${count}`)) count++;
    seen.set(k, count);
    if (count === 1) return n;
    taken.add(`${k}${count}`);
    return `${n}${count}`;
  });
  const rows: number[] = [];
  const first = own ? range.r1 : range.r1 + 1;
  for (let r = first; r <= range.r2 - (totals ? 1 : 0); r++) rows.push(r);
  return { sheet, range, names, rows, header: own ? null : range.r1, first };
}

/** A range's text with no = and no $ in its cells (a sheet's name keeps its own $: 'Costs ($)'!A1:B2). */
const plainRange = (range: string): string => {
  const text = range.replace(/^=/, '');
  const bang = text.lastIndexOf('!');
  return text.slice(0, bang + 1) + text.slice(bang + 1).replace(/\$/g, '');
};
export const sourceKey = (src: Source | undefined): string => (src?.table ? `t:${src.table.toLowerCase()}` : `r:${plainRange(src?.range ?? '').toUpperCase()}`);
export const sourceName = (src: Source | undefined): string => src?.table ?? plainRange(src?.range ?? '');

/** A column of a source by name (any case), else by its letter position (1-based number). */
export function columnOf(res: Resolved, name: string | undefined): number | null {
  if (!name) return null;
  const i = res.names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
  return i >= 0 ? res.range.c1 + i : null;
}

/** A value as a slicer keeps it (empty cells as "(blank)"); its button shows it as its cell does (slicerButtons). */
export function slicerText(v: Value): string {
  if (v === null || v === '') return '(blank)';
  if (isError(v)) return String((v as { code?: string }).code ?? v);
  if (typeof v === 'number') return String(Number(v.toPrecision(12)));
  return String(v);
}

/** A cell's caption on a slicer button: as the cell shows it (a date, 50%, TRUE), or its value where its format shows nothing. */
function slicerCaption(s: Sheet, r: number, col: number): string {
  const v = s.value(r, col);
  if (typeof v !== 'number' && typeof v !== 'boolean') return slicerText(v);
  return (s.styleAt(r, col)?.numFmt || typeof v === 'boolean' ? s.shownText(r, col).trim() : '') || slicerText(v);
}

/** A slicer's button: its caption, and the values it stands for (slicerText), more than one where their cells show the same. */
export interface SlicerButton { text: string; values: string[] }

/** The buttons of a slicer on a column of a source: one for each thing its cells show, in sheet order (numbers sorted when all are numbers). */
export function slicerButtons(wb: Workbook, src: Source, column: string, home = wb.sheet): SlicerButton[] {
  const res = resolveSource(wb, src, home);
  const col = res ? columnOf(res, column) : null;
  if (!res || col === null) return [];
  const seen = new Set<string>();
  const list: { v: Value; key: string; text: string }[] = [];
  for (const r of res.rows) {
    const v = res.sheet.value(r, col);
    const key = slicerText(v);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ v, key, text: slicerCaption(res.sheet, r, col) });
  }
  if (list.every(({ v }) => typeof v === 'number')) list.sort((a, b) => (a.v as number) - (b.v as number));
  const out = new Map<string, SlicerButton>();
  for (const { key, text } of list) {
    const b = out.get(text);
    if (b) b.values.push(key); else out.set(text, { text, values: [key] });
  }
  return [...out.values()];
}

/** The different values in a column of a source, in sheet order (numbers sorted when all are numbers). */
export const distinctValues = (wb: Workbook, src: Source, column: string): string[] => slicerButtons(wb, src, column).flatMap((b) => b.values);

/** What a slicer has selected, as its buttons say it (a value no longer in the column, as it is kept). */
export function slicerWords(wb: Workbook, t: SlicerTile, home = wb.sheet): string[] {
  const buttons = slicerButtons(wb, t.source, t.column, home);
  return [...new Set((t.selected ?? []).map((v) => buttons.find((b) => b.values.includes(v))?.text ?? v))];
}

/**
 * Add rows left out to a mask, for the columns of the data they are rows of: a table beside it on the sheet keeps its
 * own. A block that is part of a table, or that holds one, takes in the table's columns: its rows are the table's
 * (dataAround).
 */
function leaveOut(mask: RowMask, s: Sheet, span: Range, rows: Set<number>): void {
  if (!rows.size) return;
  const { c1, c2 } = dataAround(s, span);
  const list = mask.get(s) ?? [];
  mask.set(s, list);
  const same = list.find((x) => x.c1 === c1 && x.c2 === c2);
  if (same) for (const r of rows) same.rows.add(r);
  else list.push({ c1, c2, rows });
}

/**
 * The block of cells some columns are part of: with the tables they are in or hold, and the filled columns
 * on either side up to a blank one or another table (a column worked out beside a table goes with it).
 */
function dataAround(s: Sheet, { r1, r2, c1: from, c2: to }: Range): Range {
  const near = s.tables.map((t) => t.range).filter((t) => t.r1 <= r2 && t.r2 >= r1);
  const own = near.filter((t) => from <= t.c2 && to >= t.c1);
  const others = near.filter((t) => !own.includes(t));
  const filled = (c: number): boolean => {
    if (c < 0 || c > s.lastCol || others.some((t) => c >= t.c1 && c <= t.c2)) return false;
    for (let r = Math.max(0, r1 - 1); r <= r2; r++) if ((s.value(r, c) ?? '') !== '' || s.cell(r, c)?.structure) return true;
    return false;
  };
  let c1 = Math.min(from, ...own.map((t) => t.c1)), c2 = Math.max(to, ...own.map((t) => t.c2));
  while (filled(c1 - 1)) c1--;
  while (filled(c2 + 1)) c2++;
  return { r1, c1, r2, c2 };
}

/**
 * The rows each slicer leaves out: by sheet, then the source's columns. Slicers on one source combine (a
 * row must pass them all), and the rows they leave out are left out of every tile reading those cells.
 */
export function slicerMask(wb: Workbook, d: Dashboard, home = wb.sheet): RowMask {
  const out: RowMask = new Map();
  for (const t of d.tiles) {
    if (t.kind !== 'slicer' || !t.selected?.length) continue;
    const res = resolveSource(wb, t.source, home);
    const col = res ? columnOf(res, t.column) : null;
    if (!res || col === null) continue;
    const keep = new Set(t.selected);
    // (a button stands for every value its cells show alike, one typed since it was clicked too)
    for (const b of slicerButtons(wb, t.source, t.column, home)) if (b.values.some((v) => keep.has(v))) for (const v of b.values) keep.add(v);
    leaveOut(out, res.sheet, res.range, new Set(res.rows.filter((r) => !keep.has(slicerText(res.sheet.value(r, col))))));
  }
  return out;
}

/**
 * The rows the charts' picks leave out: a row is out when its category at a picked level isn't
 * the one picked (a level's categories are the cells its series takes its labels from). Chart
 * `except` is skipped (it draws its own pick as a highlight instead); `only`, when given, is the
 * one chart whose pick counts.
 */
export function chartPickMask(wb: Workbook, d: Dashboard, except?: number, only?: number, home = wb.sheet): RowMask {
  const out: RowMask = new Map();
  const counts = (t: Tile): t is ChartTile => t.kind === 'chart' && !!t.pick?.length && t.id !== except && (only === undefined || t.id === only);
  for (const t of d.tiles.filter(counts)) {
    for (const { level, value } of t.pick!) {
      const labels = pickLabels(t, level);
      // (a union of blocks, a PivotChart's labels over a Tabular report, block by block)
      for (const part of labels ? unionParts(labels) ?? [labels] : []) {
        const at = readRef(wb, part, home);
        if (!at) continue;
        const rows = new Set<number>();
        const end = Math.min(at.range.r2, Math.max(at.range.r1, at.sheet.lastRow));
        for (let r = at.range.r1; r <= end; r++) if (cellLabel(at.sheet.value(r, at.range.c1)) !== value) rows.add(r);
        if (rows.size) leaveOut(out, at.sheet, pickedData(wb, d, t, at.sheet, { ...at.range, r2: end }, home), rows);
      }
    }
  }
  return out;
}

/**
 * The columns a pick's rows are rows of: the label column's, with the chart's other cells beside those rows, and
 * the source of any tile that takes both in (a block with a blank column in it is one source).
 */
function pickedData(wb: Workbook, d: Dashboard, t: ChartTile, s: Sheet, labels: Range, home: Sheet): Range {
  let { c1, c2 } = labels;
  const add = (r: Range) => { c1 = Math.min(c1, r.c1); c2 = Math.max(c2, r.c2); };
  for (const text of new Set(t.chart.series.flatMap((x) => [x.x, x.y, x.size]))) {
    for (const part of unionParts(text) ?? [text]) {
      const at = readRef(wb, part, home);
      if (at?.sheet === s && at.range.r1 <= labels.r2 && at.range.r2 >= labels.r1) add(at.range);
    }
  }
  for (const tile of d.tiles) {
    const source = 'source' in tile ? tile.source : undefined;
    const res = source ? resolveSource(wb, source, home) : null;
    if (res?.sheet === s && res.range.r1 <= labels.r2 && res.range.r2 >= labels.r1 && res.range.c1 <= labels.c1 && res.range.c2 >= labels.c1) add(res.range);
  }
  return { ...labels, c1, c2 };
}

/**
 * The cells a chart's categories at a level come from: that level's series' labels, else those of
 * the first series with labels; undefined for a chart over 1, 2, 3… (no label column).
 */
function pickLabels(t: ChartTile, level: number): string | undefined {
  return t.chart.series[level]?.x ?? t.chart.series.find((s) => s.x)?.x;
}

/**
 * Can a pick on a chart filter the other tiles: has each level picked a column of labels to match
 * rows by? A chart over 1, 2, 3… has none, so a bar of it stands for no row.
 */
export function pickCanFilter(t: ChartTile, pick: CategoryPick): boolean {
  return pick.every(({ level }) => !!pickLabels(t, level));
}

/**
 * The name of the column a chart's labels come from: the header cell over them, or, in a table
 * without a header row, the table's own name for the column (its first row is a record).
 */
export function labelsName(wb: Workbook, ref: string | undefined): string {
  const at = ref ? readRef(wb, unionParts(ref)?.[0] ?? ref, wb.sheet) : null;
  if (!at) return '';
  const t = at.sheet.tables.find((x) => !x.header && x.range.r1 === at.range.r1 && at.range.c1 >= x.range.c1 && at.range.c1 <= x.range.c2);
  if (t) return t.columns?.[at.range.c1 - t.range.c1]?.name ?? `Column${at.range.c1 - t.range.c1 + 1}`;
  return at.range.r1 > 0 ? at.sheet.shownText(at.range.r1 - 1, at.range.c1) : '';
}

/** Every row left out by any of several masks. */
export function unionMasks(...masks: RowMask[]): RowMask {
  const out = new Map<Sheet, RowsOut[]>();
  for (const mask of masks) for (const [sheet, blocks] of mask) out.set(sheet, [...(out.get(sheet) ?? []), ...blocks]);
  return out;
}

/** The rows a tile leaves out (or, with no tile, the whole dashboard): the slicers', and every other chart's pick. */
export function tileMask(wb: Workbook, d: Dashboard, tile?: number, home = wb.sheet): RowMask {
  return unionMasks(slicerMask(wb, d, home), chartPickMask(wb, d, tile, undefined, home));
}

/** Is anything filtering the dashboard: a slicer with buttons on, or a chart with a pick? */
export function hasFilters(d: Dashboard): boolean {
  return d.tiles.some((t) => (t.kind === 'slicer' ? !!t.selected?.length : t.kind === 'chart' && !!t.pick?.length));
}

/** The dashboard with no slicer buttons on and no chart picks. */
export function withoutFilters(d: Dashboard): Dashboard {
  const clear = (t: Tile): Tile => {
    if (t.kind === 'slicer' && t.selected) return { ...t, selected: undefined };
    if (t.kind === 'chart' && t.pick) return { ...t, pick: undefined };
    return t;
  };
  return { ...d, tiles: d.tiles.map(clear) };
}

/** A chart's pick in words, given the names of its levels: "Ring: Aromatic → Size: 6-membered". */
export function describePick(t: ChartTile, levelNames: string[]): string {
  const say = ({ level, value }: { level: number; value: string }) => (levelNames[level] ? `${levelNames[level]}: ${value}` : value);
  return (t.pick ?? []).map(say).join(' → ');
}

/** The rows of a source a tile shows: with the slicers applied, and without the rows hidden on its sheet (by its filter, or by hand), as charts leave them out. */
export function shownRows(res: Resolved, mask: RowMask): number[] {
  const out = rowsLeftOut(mask, res.sheet, res.range.c1, res.range.c2), hidden = res.sheet.hiddenRows;
  return out || hidden.size ? res.rows.filter((r) => !out?.has(r) && !hidden.has(r)) : res.rows;
}

/** A headline number's automatic name: its statistic and column ("Average of Score"); a count of rows names no column, as it counts the rows whatever the column. */
export const kpiName = (t: KpiTile): string => `${Object.hasOwn(AGGREGATE_NAMES, t.agg) ? AGGREGATE_NAMES[t.agg] : 'Unknown statistic'}${t.column && t.agg !== 'count' ? ` of ${t.column}` : ''}`;

/** A headline number: an aggregate of a column over the rows the slicers leave, or a formula. */
export function kpiValue(wb: Workbook, t: KpiTile, mask: RowMask, home = wb.sheet): Value {
  if (t.formula?.trim()) return wb.formulaAt(home, t.formula, { row: 0, col: 0 }, 0, 0);
  const res = resolveSource(wb, t.source, home);
  if (!res) return null;
  const rows = shownRows(res, mask);
  if (t.agg === 'count') return rows.length;
  const col = columnOf(res, t.column);
  if (col === null) return null;
  const vals = rows.map((r) => res.sheet.value(r, col));
  return aggregate(t.agg, vals);
}

export function aggregate(agg: Aggregate, vals: Value[]): Value {
  const nums = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  switch (agg) {
    case 'count': return vals.length;
    case 'countValues': return vals.filter((v) => v !== null && v !== '').length;
    case 'distinct': return new Set(vals.filter((v) => v !== null && v !== '').map(slicerText)).size;
    case 'sum': return nums.reduce((a, b) => a + b, 0);
    case 'average': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    case 'min': return nums.length ? nums.reduce((a, b) => (b < a ? b : a)) : null;
    case 'max': return nums.length ? nums.reduce((a, b) => (b > a ? b : a)) : null;
    case 'median': {
      if (!nums.length) return null;
      const s = [...nums].sort((a, b) => a - b), m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    case 'stdev': {
      if (nums.length < 2) return null;
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1));
    }
  }
}

/**
 * What a chart tile shows: its chart's data with the rows `rowsOut` leaves out taken away (the
 * slicers' and the other charts' picks, tileMask) and rows of the same label combined as the tile
 * groups them. The tile on the dashboard, its pictures (Copy, Save as Picture) and its settings
 * panel all read it from here.
 */
export function tileChartData(wb: Workbook, chart: Chart, group: Aggregate | undefined, rowsOut: RowMask): SeriesData[] {
  return groupSeries(chartData(wb, wb.sheet, chart, rowsOut), chart.kind, group);
}

/**
 * Can a chart of this kind combine rows of the same label? Not x-y charts (they plot each row at its x, and a bubble's
 * size goes with its row), nor histograms, box and whisker charts and charts of levels, which work on every row themselves.
 */
export const combinesRows = (kind: Chart['kind']): boolean => !isXY(kind) && !isChartEx(kind) && !hasLevels(kind);

/**
 * Series with rows of the same label combined (bars per catalyst, not per run). Labels keep the
 * order they first appear in; with an average or median, the error bars become the standard
 * deviation of each group when the chart has error bars. Charts that show every row (combinesRows) are left as they are.
 */
export function groupSeries(data: SeriesData[], kind: Chart['kind'], agg: Aggregate | undefined): SeriesData[] {
  if (!agg || !combinesRows(kind)) return data;
  const textOf = labelTexts(data);
  return data.map((d, i) => {
    const order: string[] = [];
    const groups = new Map<string, number[]>();
    const first: number[] = [];
    d.cats.forEach((c, j) => {
      let g = groups.get(c);
      if (!g) { groups.set(c, (g = [])); order.push(c); first.push(j); }
      g.push(d.ys[j]);
    });
    const ys = order.map((c) => {
      const v = aggregate(agg, groups.get(c)!.map((y) => (Number.isFinite(y) ? y : null)));
      return typeof v === 'number' ? v : NaN;
    });
    // (the outer category levels were the rows' own: the groups have none)
    const out: SeriesData = { ...d, cats: order, ...(d.texts ? { texts: order.map((c) => textOf(i, c)) } : {}), xs: order.map((_, j) => j + 1), ys, plus: undefined, minus: undefined, levels: undefined };
    // (each group in the format of its first row's cell; a count is a plain number)
    if (agg === 'count') out.valueFmt = undefined;
    if (d.fmts) out.fmts = agg === 'count' ? undefined : first.map((j) => d.fmts![j]);
    if (d.plus && (agg === 'average' || agg === 'median')) {
      const sds = order.map((c) => {
        const sd = aggregate('stdev', groups.get(c)!.map((y) => (Number.isFinite(y) ? y : null)));
        return typeof sd === 'number' ? sd : 0;
      });
      // (bars one way only stay so: none on the other side)
      out.plus = d.dir === 'minus' ? sds.map(() => 0) : sds;
      out.minus = d.dir === 'plus' ? sds.map(() => 0) : sds;
    }
    return out;
  });
}

/** True when a chart's labels repeat (so combining rows would help). */
export const labelsRepeat = (data: SeriesData[]): boolean => data.some((d) => new Set(d.cats).size < d.cats.length);

/** A chart of columns of a source: x (or labels) and one or more value columns. */
export function chartOfColumns(res: Resolved, kind: Chart['kind'], x: string | undefined, ys: string[], id: number): Chart {
  const ref = (col: number, r1: number, r2: number) => refText(res.sheet.name, { r1, c1: col, r2, c2: col });
  const first = res.first, last = Math.max(first, res.rows[res.rows.length - 1] ?? first);
  const xc = columnOf(res, x);
  const series = ys.map((name) => columnOf(res, name)).filter((c): c is number => c !== null).map((c) => ({
    // (a table without a header row has no cell holding the name: the name itself)
    name: res.header === null ? res.names[c - res.range.c1] : ref(c, res.header, res.header),
    ...(xc !== null ? { x: ref(xc, first, last) } : {}),
    y: ref(c, first, last),
  }));
  // (as its cell shows the heading, as in a sheet's own charts; a name that isn't the heading's own text, one of two alike, as the name)
  const heading = (name: string): string => {
    const c = res.header === null ? null : columnOf(res, name), said = c === null ? '' : headingTitle(res.sheet, res.header!, c).trim();
    return c !== null && plainTitle(said) === res.names[c - res.range.c1].trim() ? said : name;
  };
  return {
    id, kind, series,
    x: { ...(kind === 'scatter' && x ? { title: heading(x) } : {}), grid: kind === 'bar' },
    y: { ...(series.length === 1 && kind === 'scatter' ? { title: heading(ys[0]) } : {}), grid: kind !== 'pie' && kind !== 'bar' },
    legend: series.length > 1 || kind === 'pie' ? 'right' : 'none',
    ...(series.length === 1 && kind !== 'scatter' ? { title: heading(ys[0]) } : {}),
    at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290,
  };
}

/**
 * A chart of levels (Sankey chart, treemap or decomposition tree) of a source: the columns named
 * in `levels`, in that order, weighed by the column named `weights` (unset: every row weighs one).
 */
export function levelChartOfSource(res: Resolved, levels: string[], weights: string | undefined, id: number, kind: Chart['kind'] = 'sankey'): Chart {
  const first = res.first;
  const last = Math.max(first, res.rows.at(-1) ?? first);
  const cols = levels.flatMap((name) => { const c = columnOf(res, name); return c === null ? [] : [c]; });
  const chart = levelChart(res.sheet.name, res.header, first, last, cols, columnOf(res, weights), kind);
  return { ...chart, id, w: 480, h: 290 };
}
// ---------------------------------------------------------------- keeping references right

function mapRefs(d: Dashboard, fn: (f: string) => string): Dashboard {
  const src = (s: Source | undefined) => (s?.range ? { ...s, range: fn(s.range.startsWith('=') ? s.range : '=' + s.range) } : s);
  return {
    ...d,
    tiles: d.tiles.map((t): Tile => {
      switch (t.kind) {
        case 'chart': return { ...t, chart: mapChartRefs(t.chart, fn) };
        case 'kpi': return { ...t, source: src(t.source), ...(t.formula ? { formula: fn(t.formula.startsWith('=') ? t.formula : '=' + t.formula) } : {}) };
        case 'table': case 'slicer': case 'gallery': return { ...t, source: src(t.source)! };
        default: return t;
      }
    }),
  };
}

export const mapDashboardRefs = mapRefs;

/**
 * A table renamed: the tiles that read it follow (a tile's source names its table; left behind, the
 * tile would show nothing and its slicers would stop filtering the other tiles). `names` maps the
 * old name, in lower case, to the new one. The same object comes back when no tile reads one.
 */
export function renameTableInDashboard(d: Dashboard, names: Map<string, string>): Dashboard {
  let changed = false;
  const tiles = d.tiles.map((t): Tile => {
    if (t.kind === 'text' || t.kind === 'chart' || !t.source?.table) return t;
    const to = names.get(t.source.table.toLowerCase());
    if (to === undefined || to === t.source.table) return t;
    changed = true;
    return { ...t, source: { ...t.source, table: to } } as Tile;
  });
  return changed ? { ...d, tiles } : d;
}
export const adjustDashboard = (d: Dashboard, home: string, ch: SheetChange): Dashboard => mapRefs(d, (f) => adjustFormula(f, home, ch));
export const renameInDashboard = (d: Dashboard, from: string, to: string): Dashboard => mapRefs(d, (f) => renameSheetInFormula(f, from, to));

/** Is a cell inside a source (so a click on the sheet could find the tiles it feeds)? */
export const sourceHas = (res: Resolved, s: Sheet, r: number, c: number): boolean => res.sheet === s && inRange(res.range, r, c);

/** A free place on the grid for a new tile of a size: the first row it fits in, left to right. */
export function freeSpot(d: Dashboard, w: number, h: number): { x: number; y: number } {
  const taken = (x: number, y: number) => d.tiles.some((t) => x < t.x + t.w && t.x < x + w && y < t.y + t.h && t.y < y + h);
  for (let y = 0; y < 500; y++) for (let x = 0; x + w <= d.cols; x++) if (!taken(x, y)) return { x, y };
  return { x: 0, y: tileRows(Math.max(0, ...d.tiles.map((t) => t.y + t.h)), 0) };
}
