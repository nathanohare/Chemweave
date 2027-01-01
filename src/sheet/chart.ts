// Charts of sheet data, as Excel makes them: scatter (x–y), line, column, bar, area, pie, combo
// (columns and lines, with a second value axis), histogram, box and whisker, bubble and radar.
// Three more chart levels of categories as PowerBI does: a Sankey chart, a treemap (drilled into a
// box at a time) and a decomposition tree (expanded a node at a time). In those, each series is a
// level whose labels are a column of categories, and every level shares one column of numbers,
// the weight of each row (levels.ts).
// Each series reads its numbers from cells, so the chart follows the sheet as it changes. A
// scatter series can carry a fitted line (with its equation and R²) and error bars, for kinetics,
// calibration curves and the like. Data in rows hidden by a filter is left out, as Excel does by
// default, so a filtered table charts only what shows.

import { idAfter } from './file-ids';
import type { Sheet, Workbook } from './workbook';
import { formulaRefs, adjustFormula, renameSheetInFormula, SheetChange } from './formula';
import { Range, colName, colOf, quoteSheet, keyOf, parseCellRef, rowOf, MAX_ROWS } from './refs';
import { readsAsFormula, anyElement } from './isotopes';
import type { Value } from './values';
import { isError } from './values';
import { dateKind, formatValue, positivesShown } from './numfmt';
import type { FitKind } from './fit';
import type { EnergyUnit } from '../energy-unit';
import { pushAll } from '../io/min-max';
import { chemPieces, showsChem, type Piece } from './cell-text';
import { runsOf } from './rich-text';
import { stepped } from './chart-stats';
import { colorChannels } from '../render/css-color';

export type ChartKind =
  | 'scatter' | 'line' | 'column' | 'bar' | 'area' | 'pie' | 'combo' | 'histogram' | 'box' | 'bubble' | 'radar'
  | 'sankey' | 'treemap' | 'decomp';
export type MarkerShape = 'circle' | 'square' | 'diamond' | 'triangle' | 'cross' | 'none';

export interface SeriesFit {
  kind: FitKind;
  showEq?: boolean;
  showR2?: boolean;
  /** Fix where the line crosses x = 0 (straight line and polynomials; exponential: its value at 0). */
  intercept?: number;
  /** Arrhenius and Eyring fits: the x values are temperatures in °C (else kelvin). */
  celsius?: boolean;
  /** Arrhenius and Eyring fits: the unit of the energies worked out; unset: as Settings ▸ Analysis says. */
  energy?: EnergyUnit;
  /** Extend the line beyond the data, in x units. */
  forward?: number;
  backward?: number;
  color?: string;
  /** The line's color as one of the file's theme, and what it looks like there (not saved), as a series has them (Series.scheme, themeColor). */
  scheme?: string;
  themeColor?: string;
  /** List the line in the legend (as Excel does); off leaves it out. */
  legend?: boolean;
  /** Where the equation sits, as a fraction of the plot (dragged by hand); unset: beside the line's end. */
  labelAt?: { x: number; y: number };
}

export interface ErrorBars {
  kind: 'fixed' | 'percent' | 'stdev' | 'cells';
  value?: number;
  /** For 'cells': the plus (and minus, else the same) amounts, one per point. */
  plus?: string;
  minus?: string;
  /** Which way the bars run from each point: up (plus) or down (minus) only; unset: both (Excel's Direction). */
  dir?: 'plus' | 'minus';
}

/** New error bars that keep the Direction of the bars they take the place of. */
export function withDir(e: ErrorBars, was: ErrorBars | undefined): ErrorBars {
  return was?.dir ? { ...e, dir: was.dir } : e;
}

export interface Series {
  /** A name typed in, or a cell reference ("=Sheet1!$B$1"). */
  name?: string;
  /** The name is text, even though it starts with "=" (a name typed in, or a literal one read from a file): not a cell reference. */
  nameText?: boolean;
  /** X values (scatter) or category labels, as a reference; unset: 1, 2, 3… */
  x?: string;
  /**
   * Category labels in several levels (an Excel, Word or PowerPoint chart's c:multiLvlStrRef): the
   * whole block, as a reference, whose last column (or last row) is `x`, the innermost level; the
   * columns (or rows) before it are the outer levels, shown under the categories as groups and saved
   * back. Not used once `x` is changed by hand to anything but its last column or row.
   */
  xLevels?: string;
  /** The numbers, as a reference ("=Sheet1!$B$2:$B$9"). */
  y: string;
  color?: string;
  marker?: MarkerShape;
  markerSize?: number;
  /** Scatter: join the points with a line. Line charts: false hides it (markers only). */
  line?: boolean;
  smooth?: boolean;
  dash?: 'solid' | 'dash' | 'dot';
  lineWidth?: number;
  fit?: SeriesFit;
  errors?: ErrorBars;
  /** Show each point's value beside it. */
  labels?: boolean;
  /** Scatter: labels show each point's x value (m/z over a mass spectrum's peaks) in place of y. */
  labelX?: boolean;
  /** An Excel number format for the labels (unset: the cells' own, as Excel's Linked to Source, and the axis's where the cells have none). */
  labelFmt?: string;
  /** The format of the cells the labels show as a Word or PowerPoint chart's file keeps it (c:formatCode), for labels linked to their source: used where the cells here have none. */
  sourceFmt?: string;
  /** The same for its values and for its x values or categories, which the axes show. */
  sourceY?: string;
  sourceX?: string;
  /** Pie charts: what the labels hold, the numbers themselves or both (unset: each slice's percentage). */
  pieLabels?: 'value' | 'both';
  /**
   * Scatter: draw each point as a line up (or down) from zero, as peaks in a mass spectrum. Saved
   * for Excel as error bars running from each point to zero.
   */
  sticks?: boolean;
  /** Combo charts: drawn as columns or as a line (unset: the first series columns, the rest lines). */
  as?: 'column' | 'line';
  /** Combo charts: measured on the second value axis, on the right (unset: every series but the first). */
  secondary?: boolean;
  /** Bubble charts: the bubble sizes, as a reference (each bubble's area goes with its number). */
  size?: string;
  /**
   * The series' colour in an Excel file as a colour of the workbook's theme (its DrawingML
   * schemeClr element, such as accent1 made darker), written back so while it has no colour of its own.
   */
  scheme?: string;
  /** What `scheme` looks like in the theme of the file the chart came from: shown while it has no colour of its own (not saved; the file keeps the theme's colour). */
  themeColor?: string;
}

/**
 * A piece of a chart's or axis's title with its look, as Excel and PowerPoint keep it (bold,
 * italic, underline, lowered or raised); a run of just "\n" starts a new paragraph.
 */
export interface TitleRun { text: string; bold?: boolean; italic?: boolean; underline?: boolean; sub?: boolean; sup?: boolean }

/** A title's runs as the one-line markup the title is edited as (k_{obs}; paragraphs joined by a space). */
export function titleMarkup(runs: readonly TitleRun[]): string {
  return runs.map((r) => (r.text === '\n' ? ' ' : r.sub ? `_{${r.text}}` : r.sup ? `^{${r.text}}` : r.text.replace(/([\\_^])/g, '\\$1'))).join('');
}

/** A piece of a title typed as markup: on the line, lowered or raised. */
export interface MarkupRun { t: string; pos: 'base' | 'sub' | 'sup' }

/** Split "k_{obs} (s^{-1})" into runs; a single character may follow _ or ^ without braces; \_, \^ and \\ are a plain _, ^ and \. */
export function textRuns(text: string): MarkupRun[] {
  const out: MarkupRun[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ t: buf, pos: 'base' }); buf = ''; } };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && (text[i + 1] === '_' || text[i + 1] === '^' || text[i + 1] === '\\')) { buf += text[++i]; continue; }
    if ((ch === '_' || ch === '^') && i + 1 < text.length) {
      let t: string;
      if (text[i + 1] === '{') {
        const end = text.indexOf('}', i + 2);
        if (end < 0) { buf += ch; continue; }
        t = text.slice(i + 2, end);
        i = end;
      } else {
        t = text[i + 1];
        i++;
      }
      flush();
      if (t) out.push({ t, pos: ch === '_' ? 'sub' : 'sup' });
      continue;
    }
    buf += ch;
  }
  flush();
  return out;
}

/** A title without its markup (H2O for H_{2}O or H_2O, a_b for a\\_b), for names and messages of plain text. */
export const plainTitle = (title: string | undefined): string => textRuns(title ?? '').map((r) => r.t).join('').trim();

/**
 * The runs a title is drawn and saved with: its own (`runs`, read from a file) while the title is
 * still what they say; null once the title was changed here (it is then plain text with k_{obs}
 * markup, as typed).
 */
export function titleRunsOf(title: string | undefined, runs: readonly TitleRun[] | undefined): readonly TitleRun[] | null {
  return title && runs?.length && titleMarkup(runs) === title ? runs : null;
}

export interface ChartAxis {
  title?: string;
  /** The title's looks as a file had them (see titleRunsOf). */
  titleRuns?: TitleRun[];
  min?: number;
  max?: number;
  /** Gap between labelled ticks (unset: chosen to fit). */
  step?: number;
  log?: boolean;
  grid?: boolean;
  /** An Excel number format for the labels. */
  numFmt?: string;
  reverse?: boolean;
}

export interface Chart {
  id: number;
  kind: ChartKind;
  title?: string;
  /** The title's looks as a file had them: italic, bold, more than one paragraph (see titleRunsOf). */
  titleRuns?: TitleRun[];
  /** The title's text size (in the chart's units, as fontSize), as a file gave it; unset: 1.4 times the chart's. */
  titleSize?: number;
  /**
   * Excel's automatic title, made from the series' names ("Chart Title" for more than one), on as
   * an Excel file had it, for a chart with no title of its own: 'title' with its title element
   * (the title Excel shows), 'on' without one. Unset: no title but its own.
   */
  autoTitle?: 'title' | 'on';
  /** Alt text: what the chart shows, for people who can't see it (saved as the chart's description). */
  alt?: string;
  series: Series[];
  x: ChartAxis;
  y: ChartAxis;
  legend: 'right' | 'bottom' | 'top' | 'none';
  /** Columns, bars and areas stacked on each other. */
  stacked?: boolean;
  /** Stacked to 100%: each category's stack shows the shares of its whole (Excel's 100% stacked; only with `stacked`). */
  percent?: boolean;
  /** Colours given to series without their own. */
  palette?: string;
  /** The accent colours of the theme of the Word or PowerPoint file the chart came from: given to series without their own while no palette is picked here. */
  themePalette?: string[];
  font?: string;
  fontSize?: number;
  /** The chart's background colour; 'none' for see-through (on slides). Unset: white. */
  background?: string;
  /** The background as the color of the theme that the file read gives it in, until it is worked out in that theme (themeLook): saved as the color it is then. */
  backgroundScheme?: string;
  /** In a workbook, the color of its theme the background is, and how that looks (unset: white): the theme's while `background` is still that. */
  themeGround?: { scheme: string; color?: string };
  /** Draw the thin border round the chart (on unless turned off). */
  border?: boolean;
  /** Include data from hidden rows and columns (off: a filtered table charts what shows). */
  showHidden?: boolean;
  /**
   * The category axis shows its labels in one level only (Excel's "Multi-level Category Labels"
   * off, c:noMultiLvlLbl, ECMA-376 part 1, 21.2.2.118): the outer levels are kept with the series
   * (Series.xLevels) and saved, but not drawn.
   */
  oneLevel?: boolean;
  /** Combo charts: the second value axis, on the right. */
  y2?: ChartAxis;
  /** Histograms: how the numbers are put into bins (unset: Excel's automatic width, Scott's rule). */
  bins?: Bins;
  /** Box and whisker charts: what is shown and how the quartiles are worked out. */
  boxes?: BoxOptions;
  /**
   * Pie charts: a doughnut, with a hole of this many percent of its width, and a ring for each
   * series, the first the innermost (c:holeSize, ECMA-376 Part 1, 21.2.2). Unset: a pie.
   */
  hole?: number;
  /** Pie charts: how far clockwise from the top the first slice starts, in degrees (c:firstSliceAng, ECMA-376 Part 1, 21.2.2). Unset: at the top. */
  firstSlice?: number;
  /** Radar charts: filled shapes in place of lines with markers. */
  filled?: boolean;
  /**
   * Where a treemap or decomposition tree has been opened up to, as a category for each level
   * from the first: the box a treemap is drilled into (unset: the whole), or the node expanded at
   * each level of a decomposition tree (unset: only the total and the first level show).
   */
  path?: string[];
  /** A PivotChart: the id of the PivotTable it charts (its series follow the report when it refreshes). */
  pivot?: number;
  /** Where it sits: its top-left corner in a cell, and its size, in pixels at 100%. */
  at: { row: number; col: number; dx: number; dy: number };
  /**
   * How it follows its cells in Excel when their rows and columns are resized: moving but keeping
   * its size, or staying put (unset: moving and sizing with them, Excel's default for charts).
   */
  placement?: 'oneCell' | 'absolute';
  w: number;
  h: number;
  /**
   * The chart's part in the Excel file it came from, with the parts it leads to (its style and
   * colours), and the print of the chart as read from it: written back as it was, with its numbers
   * brought up to date, while the chart's print is the same (nothing about it changed here).
   */
  file?: { print: string; path: string; parts: { path: string; xml?: string; data?: string; type?: string }[]; rels: { from: string; type: string; target: string; external?: boolean; id?: string }[] };
}

export interface Bins {
  /** The width of each bin. */
  width?: number;
  /** The number of bins, the overflow and underflow bins included (used when no width is set). */
  count?: number;
  /** Everything above this goes in one last bin ("> 90"). */
  overflow?: number;
  /** Everything at or below this goes in one first bin ("≤ 10"). */
  underflow?: number;
}

export interface BoxOptions {
  /** The mean as a cross (on unless turned off). */
  mean?: boolean;
  /** A line joining the means of each category. */
  meanLine?: boolean;
  /** Points beyond 1.5 × the box's height drawn on their own (on unless turned off). */
  outliers?: boolean;
  /** Every other point drawn too. */
  points?: boolean;
  /** How the quartiles are worked out: Excel's exclusive median (QUARTILE.EXC, its default) or inclusive (QUARTILE.INC). */
  quartiles?: 'exclusive' | 'inclusive';
}

/** Combo charts: how a series is drawn, and whether on the second axis. */
export const comboAs = (s: Series, i: number): 'column' | 'line' => s.as ?? (i === 0 ? 'column' : 'line');
export const onSecondAxis = (s: Series, i: number): boolean => s.secondary ?? i > 0;

/** Charts Excel keeps in its newer chart part (chartEx, Excel 2016 and later). */
export const isChartEx = (k: ChartKind): boolean => k === 'histogram' || k === 'box';

/** Sankey charts, treemaps and decomposition trees: their series are levels of categories, and they have no axes. */
export const hasLevels = (k: ChartKind): boolean => ['sankey', 'treemap', 'decomp'].includes(k);
/** The hole Excel gives a new doughnut chart, in percent of its width. */
export const DOUGHNUT_HOLE = 75;
/** A hole size within what a doughnut chart takes: 1 to 90 percent (ST_HoleSize, ECMA-376 Part 1, 21.2.3). */
export const holeSize = (n: number): number => (Number.isFinite(n) ? Math.max(1, Math.min(90, Math.round(n))) : DOUGHNUT_HOLE);
/** Where a pie's first slice starts: whole degrees clockwise from the top, 0 to 359 (360 is 0). */
export const sliceAngle = (n: unknown): number => { const a = Math.round(Number(n)); return a > 0 && a < 360 ? a : 0; };
/** The hole of a doughnut chart, in percent; undefined for a pie or any other chart. */
export const doughnutHole = (c: Chart): number | undefined => (c.kind === 'pie' && c.hole !== undefined && c.hole !== null ? holeSize(Number(c.hole)) : undefined);
/** Charts whose x values are numbers (an axis of values, not of categories). */
export const isXY = (k: ChartKind): boolean => k === 'scatter' || k === 'bubble';
/** Charts that show outer category levels on their axis, under the labels: not x-y charts, histograms (their axis is of numbers), or box and whisker charts (theirs are in front of the labels: hasOuterLevels). */
export const showsLevels = (k: ChartKind): boolean => !isXY(k) && !isChartEx(k);
/** Whether a chart of this kind has category levels at all: those that show them, and a box and whisker chart, which puts them in front of its labels (chart-draw.ts). */
const hasOuterLevels = (k: ChartKind): boolean => showsLevels(k) || k === 'box';

/** Colour sets for series, the first as Excel's Office colours. */
export const CHART_PALETTES: Record<string, { name: string; colors: string[] }> = {
  office: { name: 'Office', colors: ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e', '#636363', '#997300'] },
  safe: { name: 'Color-blind safe (Okabe–Ito)', colors: ['#0072b2', '#e69f00', '#009e73', '#d55e00', '#56b4e9', '#cc79a7', '#f0e442', '#000000'] },
  journal: { name: 'Black and grays (for print)', colors: ['#000000', '#555555', '#888888', '#bbbbbb', '#333333', '#777777'] },
  blues: { name: 'Blues', colors: ['#08306b', '#2171b5', '#6baed6', '#9ecae1', '#4292c6', '#c6dbef'] },
  warm: { name: 'Warm', colors: ['#b2182b', '#ef8a62', '#f4a582', '#d6604d', '#fddbc7', '#67001f'] },
  muted: { name: 'Muted', colors: ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'] },
};

export const MARKERS: MarkerShape[] = ['circle', 'square', 'diamond', 'triangle', 'cross'];

export const CHART_NAMES: Record<ChartKind, string> = {
  scatter: 'Scatter (x–y)', line: 'Line', column: 'Column', bar: 'Bar', area: 'Area', pie: 'Pie',
  combo: 'Combo (columns and lines)', histogram: 'Histogram', box: 'Box and whisker', bubble: 'Bubble', radar: 'Radar',
  sankey: 'Sankey (flows)',
  treemap: 'Treemap',
  decomp: 'Decomposition tree',
};

let nextChartId = 1;
export function seenChartId(id: number): void {
  nextChartId = idAfter(nextChartId, id);
}
export const newChartId = (): number => nextChartId++;

/**
 * Do two charts chart the same cells the same way (so our own copy of a chart can stand in for Excel's)?
 * `fitOf` says which fits count as the same: by default only the same kind, but a chart read back from
 * Excel has Excel's trendline in place of a chemistry fit (xlsx-chart.ts excelFitKind). `olderBox`: `b` is from a file
 * whose box and whisker charts may have been saved without their outer category levels, so its having none says nothing.
 */
export function sameChartData(a: Chart, b: Chart, fitOf: (f: Series['fit']) => string = (f) => f?.kind ?? '', olderBox = false): boolean {
  // a chart of levels goes to Excel as bars of the same cells (xlsx-chart.ts): Excel draws no
  // Sankey chart or decomposition tree, and can't drill into a treemap; its stand-in bars turned into
  // columns there leave it ours. Bars turned into columns (or columns into bars) in Excel chart the
  // same cells: our copy stays, with its fits, and takes Excel's direction (xlsx.ts withExcelEdits)
  const bars = (k: ChartKind) => k === 'bar' || k === 'column';
  const standsIn = (k: ChartKind, other: ChartKind) => hasLevels(k) && (bars(other) || hasLevels(other));
  const sameKind = a.kind === b.kind || (bars(a.kind) && bars(b.kind)) || standsIn(a.kind, b.kind) || standsIn(b.kind, a.kind);
  if (!sameKind || a.series.length !== b.series.length) return false;
  const norm = (t: string | undefined) => (t ?? '').replace(/^=/, '').replace(/'/g, '').toUpperCase();
  // (and the same category levels: an outer level added or taken away in Excel is Excel's edit)
  // (levels only where the kind has them: an x-y chart and a histogram have none)
  const levels = (c: Chart, s: Series) => (hasOuterLevels(c.kind) ? levelsInUse(s) : undefined);
  return a.series.every((s, i) => norm(s.y) === norm(b.series[i].y) && norm(s.x) === norm(b.series[i].x) && norm(s.size) === norm(b.series[i].size) && fitOf(s.fit) === fitOf(b.series[i].fit)
    && (norm(levels(a, s)) === norm(levels(b, b.series[i])) || (olderBox && a.kind === 'box' && !levels(b, b.series[i]))));
}

/**
 * A series' block of category levels (Series.xLevels) while its categories (`x`) are still the
 * block's last column or row, as outerLevelRefs uses it and the chart is saved with it; else none.
 */
function levelsInUse(s: Series): string | undefined {
  if (!s.xLevels || !s.x || unionParts(s.xLevels) || unionParts(s.x)) return undefined;
  const one = (t: string) => {
    const r = formulaRefs(t.trim().startsWith('=') ? t.trim() : `=${t.trim()}`)[0];
    if (!r || r.broken) return null;
    const b = r.b ?? r.a;
    return { sheet: (r.sheet ?? '').toLowerCase(), r1: Math.min(r.a.row, b.row), c1: Math.min(r.a.col, b.col), r2: Math.max(r.a.row, b.row), c2: Math.max(r.a.col, b.col) };
  };
  const k = one(s.xLevels), x = one(s.x);
  if (!k || !x || k.sheet !== x.sheet) return undefined;
  const lastCol = k.c1 < k.c2 && x.c1 === k.c2 && x.c2 === k.c2 && x.r1 === k.r1 && x.r2 === k.r2;
  const lastRow = k.r1 < k.r2 && x.r1 === k.r2 && x.r2 === k.r2 && x.c1 === k.c1 && x.c2 === k.c2;
  return lastCol || lastRow ? s.xLevels : undefined;
}

/** A reference to a block of cells on a sheet, as a chart keeps it ("=Sheet1!$B$2:$B$9"). */
export function refText(sheet: string, r: Range): string {
  const a = `$${colName(r.c1)}$${r.r1 + 1}`, b = `$${colName(r.c2)}$${r.r2 + 1}`;
  return `=${quoteSheet(sheet)}!${a === b ? a : `${a}:${b}`}`;
}

/** The sheet and block a reference names (null when it doesn't read or names no sheet there is). */
export function readRef(wb: Workbook, text: string | undefined, home: Sheet): { sheet: Sheet; range: Range } | null {
  if (!text?.trim()) return null;
  const t = text.trim().startsWith('=') ? text.trim() : '=' + text.trim();
  let refs;
  try { refs = formulaRefs(t); } catch { return null; }
  const ref = refs[0];
  if (!ref || ref.broken) return null;
  const sheet = ref.sheet !== undefined ? wb.sheetNamed(ref.sheet) : home;
  if (!sheet) return null;
  const b = ref.b ?? ref.a;
  return { sheet, range: { r1: Math.min(ref.a.row, b.row), c1: Math.min(ref.a.col, b.col), r2: Math.max(ref.a.row, b.row), c2: Math.max(ref.a.col, b.col) } };
}

/**
 * The blocks of a union of references in brackets, =(Sheet1!$A$2:$A$3,Sheet1!$A$5:$A$6), as Excel
 * writes a series over cells that aren't next to each other; null when the text isn't one. Commas
 * and brackets inside a quoted sheet name ('Pivot (2)', 'Runs, 2024') are part of the name.
 */
export function unionParts(text: string | undefined): string[] | null {
  const t = text?.trim().replace(/^=/, '').trim() ?? '';
  if (!t.startsWith('(') || !t.endsWith(')')) return null;
  const parts: string[] = [];
  let cur = '', quoted = false, depth = 0;
  for (let i = 1; i < t.length - 1; i++) {
    const ch = t[i];
    if (ch === "'") quoted = !quoted;
    else if (!quoted && ch === '(') depth++;
    else if (!quoted && ch === ')') { if (--depth < 0) return null; }
    if (ch === ',' && !quoted && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (quoted || depth) return null;
  parts.push(cur.trim());
  if (parts.length < 2 || !parts.every((p) => formulaRefs('=' + p).length === 1)) return null;
  return parts;
}

/**
 * The most cells one reference of a chart reads: a whole column's (a series over a whole sheet with a far cell in use
 * would read billions).
 */
export const MAX_REF_CELLS = MAX_ROWS;

/**
 * The values of a reference in reading order, leaving out hidden rows and columns unless asked.
 * A union of blocks (see `unionParts`) gives each block's values in turn. At most MAX_REF_CELLS cells are read.
 */
export function refValues(wb: Workbook, text: string | undefined, home: Sheet, showHidden = false, leaveOut?: Map<Sheet, Set<number>>, /** Told the cell of each value given, in the same order. */ each?: (s: Sheet, row: number, col: number) => void, /** What a cell's value is taken as (a file's own way of holding it). */ as?: (v: Value, s: Sheet, row: number, col: number) => Value, look?: Look): Value[] | null {
  return refRead(wb, text, home, showHidden, leaveOut, (v, s, row, col) => { each?.(s, row, col); return as ? as(v, s, row, col) : v; }, look);
}

/**
 * How many more cells a chart reads for all its series together (`left`), and as many again (`spare`) for blocks read only as
 * far as their columns are filled, once the first run out. A block is read whole or not at all, and then `over` is set.
 */
interface Look { left: number; spare: number; over: boolean; used: Map<Sheet, Map<number, number>> }

/**
 * In proportion to the values the workbook holds: enough for each series' own cells and the categories they share, and for
 * whole columns of a sheet. A chart's own data (a chart in a drawing, slide or document) is smaller, so fewer empty cells of
 * it are read. A series past that shows no numbers and the chart says so; its references stay as they are.
 */
function chartLook(wb: Workbook): Look {
  const columns = (wb.forChart ? 2 : 16) * MAX_REF_CELLS;
  return { left: columns + 4 * wb.sheets.reduce((n, s) => n + s.values.size, 0), spare: columns, over: false, used: new Map() };
}
/** Takes `n` cells of what is left, when there are as many. */
function take(look: Look, n: number): boolean {
  if (n <= look.left) look.left -= n;
  else if (n <= look.spare) look.spare -= n;
  else return !(look.over = true);
  return true;
}
/** The last filled row of each column of a sheet that has any. */
function usedRows(look: Look, s: Sheet): Map<number, number> {
  let last = look.used.get(s);
  if (last) return last;
  look.used.set(s, (last = new Map()));
  for (const k of s.values.keys()) {
    const row = rowOf(k), col = colOf(k), was = last.get(col);
    if (was === undefined || row > was) last.set(col, row);
  }
  return last;
}

/** The cells of a reference as refValues reads them, each as `read` gives it. */
function refRead<T>(wb: Workbook, text: string | undefined, home: Sheet, showHidden: boolean, leaveOut: Map<Sheet, Set<number>> | undefined, read: (v: Value, s: Sheet, row: number, col: number) => T, /** How many more cells the chart may look at (unset: as many as a reference may have). */ look?: Look, /** Whether its empty end may be left out: not where another block follows it in a union. */ last = true): T[] | null {
  const parts = unionParts(text);
  if (parts) {
    const out: T[] = [];
    for (const [i, part] of parts.entries()) {
      if (out.length >= MAX_REF_CELLS || look?.over) break;
      const got = refRead(wb, part, home, showHidden, leaveOut, read, look, i === parts.length - 1);
      if (!got) return null;
      for (const v of got) { if (out.length >= MAX_REF_CELLS) break; out.push(v); }
    }
    return out;
  }
  const got = readRef(wb, text, home);
  if (!got) return null;
  const { sheet: s, range: r } = got;
  const out: T[] = [];
  let r2 = Math.min(r.r2, Math.max(s.lastRow, r.r1));
  const c2 = Math.min(r.c2, Math.max(s.lastCol, r.c1));
  if (look) {
    const cells = () => Math.min(MAX_REF_CELLS, (r2 - r.r1 + 1) * (c2 - r.c1 + 1));
    if (last && cells() > look.left) {
      // (the empty cells past the last filled one add nothing but gaps at the end; its columns all count, as each row is read across them)
      let row = r.r1;
      for (const [c, filled] of usedRows(look, s)) if (c >= r.c1 && c <= c2) row = Math.max(row, filled);
      r2 = Math.min(r2, row);
    }
    if (!take(look, cells())) return [];
  }
  const out2 = leaveOut?.get(s);
  // (the cells looked at, hidden ones too, so a block of hidden columns is no way round the limit)
  let seen = 0;
  for (let row = r.r1; row <= r2 && seen < MAX_REF_CELLS; row++) {
    if ((!showHidden && s.hiddenRows.has(row)) || out2?.has(row)) { seen++; continue; }
    for (let col = r.c1; col <= c2 && seen < MAX_REF_CELLS; col++, seen++) {
      if (!showHidden && s.hiddenCols.has(col)) continue;
      out.push(read(s.values.get(keyOf(row, col)) ?? null, s, row, col));
    }
  }
  return out;
}

/**
 * The categories a click on a chart picked (on a dashboard), each with the level it belongs to
 * (the series it is a label of). A bar or a slice is one category at level 0; a Sankey band is
 * one at each end; a treemap box or tree node is one at each level down to it.
 */
export type CategoryPick = { level: number; value: string }[];
/** Whether a series' name is a cell reference (starts with =) rather than text. */
export const nameIsRef = (s: { name?: string; nameText?: boolean }): boolean => !!s.name?.startsWith('=') && !s.nameText;

/** A series made ready to draw. */
export interface SeriesData {
  name: string;
  /** X values for a scatter chart (NaN where a cell isn't a number). */
  xs: number[];
  /** Whether the x values of a scatter or bubble chart are words, which count 1, 2, 3 in `xs`. */
  words?: boolean;
  /** Category labels for other charts: what clicks on the chart and rows combined by label go by. */
  cats: string[];
  /**
   * The category labels as they are drawn, in their axis's number format or their cells' own (a date, 50%, TRUE), one
   * for each of `cats`; unset where they are the same (catTexts).
   */
  texts?: string[];
  /** The number format of the cells the categories come from (the first with a number in it), when it has one: written with the numbers Excel caches. */
  catFmt?: string;
  /**
   * The outer levels of category labels in several levels (Series.xLevels), the next one out first:
   * each a label for each category, '' where the group before goes on.
   */
  levels?: string[][];
  /** The numbers (NaN where a cell isn't a number: a gap). */
  ys: number[];
  plus?: number[];
  minus?: number[];
  /** Error bars up (plus) or down (minus) only (the series' ErrorBars.dir); unset: both ways. */
  dir?: 'plus' | 'minus';
  /** Bubble sizes (bubble charts). */
  sizes?: number[];
  color: string;
  index: number;
  /** Its numbers were left out, as the chart has more data than can be shown (chartLook). */
  cut?: boolean;
  /** How the cells show the labels they give (categories, levels and the name) with something lowered or raised: a formula's numbers, or the cell's own. */
  looks?: Map<string, Piece[]>;
  /** The number format of the cell each label shows, for labels with none of their own (unset: the cells have none). */
  fmts?: (string | undefined)[];
  /** The number format of its first value's cell, which an axis with no format of its own shows (c:numFmt's sourceLinked, ECMA-376 Part 1, 21.2.2). */
  valueFmt?: string;
}

/** Whether a point of a series is drawn as far as its bubble goes: true in other charts, and in a bubble chart for one with a size above 0 and an x. */
export const hasBubble = (d: Pick<SeriesData, 'sizes' | 'xs'>, j: number): boolean => !d.sizes || (d.sizes[j] > 0 && Number.isFinite(d.xs[j]));

const toNum = (v: Value): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
/** A cell as the label of a category (a number to 10 significant figures, an error or empty cell as ''). */
export function cellLabel(v: Value): string {
  if (v === null || isError(v)) return '';
  return typeof v === 'number' ? String(Number(v.toPrecision(10))) : String(v);
}

/**
 * A cell as a chart writes it: a number in `axisFmt` (its axis's own number format), else in the cell's, as Excel's
 * axes, legends and series names do; TRUE and FALSE in capitals. A number with no format is its label (cellLabel).
 */
function cellText(s: Sheet, row: number, col: number, v: Value, axisFmt?: string): string {
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v !== 'number') return cellLabel(v);
  const fmt = axisFmt ?? s.styleAt(row, col)?.numFmt;
  return fmt && !/^general$/i.test(fmt) ? formatValue(v, fmt).text : cellLabel(v);
}

/** The categories of a series as they are drawn. */
export const catTexts = (d: Pick<SeriesData, 'cats' | 'texts'>): string[] => d.texts ?? d.cats;

/**
 * The format of a pie's percentages from its Label Number Format: one with a percent sign as it is (not one typed as text beside
 * the number, 0"%" or 0\\%), a plain number's (0.00) with one after it, as it would show a share as a fraction; undefined for any other.
 */
export function pieShareFormat(fmt: string | undefined): string | undefined {
  if (!fmt) return undefined;
  // (only what it does with a share counts, above 0 and up to 1: it may hide some, [<0.05]"";0%, or all, ;;;, or show some another way, [<1]0.0%;0)
  const shown = positivesShown(fmt, 1);
  if (shown.has('percent') || !shown.has('number')) return fmt;
  return /^(?:#,#{0,2})?[#0]{1,20}(?:\.[#0]{1,20})?$/.test(fmt) ? `${fmt}%` : undefined;
}

/** How a category at a level (a series) is drawn, by its label: the texts of the first cell with that label. */
export function labelTexts(data: SeriesData[]): (level: number, label: string) => string {
  const maps: (Map<string, string> | null)[] = [];
  return (level, label) => {
    const d = data[level];
    if (!d?.texts) return label;
    let m = maps[level];
    if (!m) { m = maps[level] = new Map(); d.cats.forEach((c, j) => { if (!m!.has(c)) m!.set(c, d.texts![j] ?? c); }); }
    return m.get(label) ?? label;
  };
}

/** The axis that shows a chart's categories: the vertical one of a bar chart. */
const catAxisOf = (c: Chart): ChartAxis => (c.kind === 'bar' ? c.y : c.x);
/** Charts with no category axis to take a number format from: their labels are in their cells' own. */
const noCatAxis = (k: ChartKind): boolean => k === 'pie' || hasLevels(k);

/** What a chart's text is drawn in on a light background. */
export const CHART_TEXT = '#404040';
/** The color of a chart's text: dark gray, or white where that shows better on its background (by WCAG 2.2's contrast ratio). A see-through one is taken as it looks on white. */
export function chartInk(chart: Pick<Chart, 'background'>): string {
  const rgb = colorChannels(chart.background);
  if (!rgb) return CHART_TEXT;
  // (a partly see-through one as it looks on white)
  const a = rgb[3] ?? 1, seen = rgb.slice(0, 3).map((v) => v * a + 255 * (1 - a));
  const bright = (c: number[]) => c.reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * (v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0) + 0.05;
  const ground = bright(seen), dark = bright([64, 64, 64]);
  return 1.05 / ground > ground / dark ? '#ffffff' : CHART_TEXT;
}

/** The colours a chart gives series (or pie slices) without their own: its palette, or its file's theme's accents while none is picked here. */
export function chartPalette(chart: Pick<Chart, 'palette' | 'themePalette'>): string[] {
  if (chart.palette === undefined && chart.themePalette?.length) return chart.themePalette;
  return (CHART_PALETTES[chart.palette ?? 'office'] ?? CHART_PALETTES.office).colors;
}

/**
 * The references of a series' outer category levels (Series.xLevels), the next one out first: each
 * outer column of the block when `x` is its last column, each outer row when `x` is its last row;
 * null when it has none, or `x` no longer is the block's innermost level.
 */
export function outerLevelRefs(wb: Workbook, s: Series, home: Sheet): string[] | null {
  if (!s.xLevels || !s.x || unionParts(s.xLevels) || unionParts(s.x)) return null;
  const block = readRef(wb, s.xLevels, home), inner = readRef(wb, s.x, home);
  if (!block || !inner || block.sheet !== inner.sheet) return null;
  const b = block.range, x = inner.range;
  const at = (r1: number, c1: number, r2: number, c2: number) => `=${quoteSheet(block.sheet.name)}!$${colName(c1)}$${r1 + 1}:$${colName(c2)}$${r2 + 1}`;
  const out: string[] = [];
  // (no more than MAX_OUTER_LEVELS, the next ones out first: a crafted block a million rows deep would build a reference for each)
  const last = (from: number, to: number) => Math.max(to, from - MAX_OUTER_LEVELS + 1);
  if (b.c1 < b.c2 && x.c1 === b.c2 && x.c2 === b.c2 && x.r1 === b.r1 && x.r2 === b.r2) for (let c = b.c2 - 1, end = last(c, b.c1); c >= end; c--) out.push(at(b.r1, c, b.r2, c));
  else if (b.r1 < b.r2 && x.r1 === b.r2 && x.r2 === b.r2 && x.c1 === b.c1 && x.c2 === b.c2) for (let r = b.r2 - 1, end = last(r, b.r1); r >= end; r--) out.push(at(r, b.c1, r, b.c2));
  return out.length ? out : null;
}

/** The most outer category levels a series shows (the ones nearest its categories). */
export const MAX_OUTER_LEVELS = 16;

/** The most outer category labels a series keeps, over all its levels. */
export const MAX_LEVEL_LABELS = 1_000_000;
/** The most characters of outer category labels written to a kept chart's cache, over all its levels (labels may share one long text). */
export const MAX_LEVEL_CHARS = 16_000_000;

/**
 * The labels of an outer category level (a reference), each a group's where it starts and '' where
 * the group before goes on (a blank cell), with the groups worked out over every row (or column),
 * before the hidden ones and those left out (`leaveOut`) are taken away: a group whose first row is
 * hidden is still that group, its label on its first row that is shown.
 */
function levelLabels(wb: Workbook, f: string, home: Sheet, showHidden = false, leaveOut?: Map<Sheet, Set<number>>): string[] {
  const read = (shown: boolean, out?: Map<Sheet, Set<number>>) => refRead(wb, f, home, shown, out, (v, s, row, col) => cellText(s, row, col, v)) ?? [];
  const all = read(true);
  const kept = refKept(wb, f, home, showHidden, leaveOut);
  if (!kept || kept.length !== all.length) return read(showHidden, leaveOut);
  const out: string[] = [];
  // (the row each row's group starts on: -1 before any label)
  let group = -1, last = -2;
  all.forEach((t, i) => {
    if (t) group = i;
    if (!kept[i]) return;
    out.push(group !== last && group >= 0 ? all[group] : '');
    last = group;
  });
  return out;
}

/** How many cells reading an outer level takes (levelLabels reads every row, hidden or not): its rows down to the sheet's last, by its columns. */
function levelCells(wb: Workbook, f: string, home: Sheet): number {
  const got = readRef(wb, f, home);
  if (!got) return 0;
  const { sheet: s, range: r } = got;
  return (Math.min(r.r2, Math.max(s.lastRow, r.r1)) - r.r1 + 1) * (Math.min(r.c2, Math.max(s.lastCol, r.c1)) - r.c1 + 1);
}

/** For each value of a reference, read as refValues reads it with every cell shown, whether refValues keeps it (null: it doesn't read). */
function refKept(wb: Workbook, text: string | undefined, home: Sheet, showHidden = false, leaveOut?: Map<Sheet, Set<number>>): boolean[] | null {
  const parts = unionParts(text);
  if (parts) {
    const out: boolean[] = [];
    for (const part of parts) {
      const got = refKept(wb, part, home, showHidden, leaveOut);
      if (!got) return null;
      pushAll(out, got);
    }
    return out;
  }
  const got = readRef(wb, text, home);
  if (!got) return null;
  const { sheet: s, range: r } = got;
  const out: boolean[] = [];
  const r2 = Math.min(r.r2, Math.max(s.lastRow, r.r1)), c2 = Math.min(r.c2, Math.max(s.lastCol, r.c1));
  const out2 = leaveOut?.get(s);
  for (let row = r.r1; row <= r2; row++) {
    const rowKept = (showHidden || !s.hiddenRows.has(row)) && !out2?.has(row);
    for (let col = r.c1; col <= c2; col++) out.push(rowKept && (showHidden || !s.hiddenCols.has(col)));
  }
  return out;
}

/** Rows left out of a dashboard's tiles, and the columns of the data they are rows of (a table's, or a block's). */
export interface RowsOut { c1: number; c2: number; rows: Set<number> }
/** The rows a dashboard's slicers and chart picks leave out, by sheet. */
export type RowMask = Map<Sheet, RowsOut[]>;

/** The rows of a sheet a mask leaves out of a read of columns `c1` to `c2` (every column when not given); undefined when it leaves out none. */
export function rowsLeftOut(mask: RowMask, s: Sheet, c1 = 0, c2 = Infinity): Set<number> | undefined {
  const hits = (mask.get(s) ?? []).filter((x) => x.rows.size && x.c1 <= c2 && x.c2 >= c1);
  if (hits.length < 2) return hits[0]?.rows;
  const out = new Set<number>();
  for (const x of hits) for (const r of x.rows) out.add(r);
  return out;
}

/**
 * The rows a mask leaves out of a chart: those of any data the chart reads. The same rows go from every series, and
 * from their labels, sizes and error amounts, so a series of cells beside the table stays in step with the table's.
 */
function chartRowsOut(wb: Workbook, home: Sheet, chart: Chart, mask: RowMask): Map<Sheet, Set<number>> {
  const hit = new Map<Sheet, Set<RowsOut>>();
  const refs = chart.series.flatMap((s) => [s.x, s.y, s.size, ...(s.errors?.kind === 'cells' ? [s.errors.plus, s.errors.minus] : [])]);
  for (const text of new Set(refs)) {
    for (const part of unionParts(text) ?? [text]) {
      const at = readRef(wb, part, home);
      if (!at) continue;
      for (const x of mask.get(at.sheet) ?? []) {
        if (x.c1 > at.range.c2 || x.c2 < at.range.c1) continue;
        hit.set(at.sheet, (hit.get(at.sheet) ?? new Set<RowsOut>()).add(x));
      }
    }
  }
  return new Map([...hit].map(([s, blocks]) => [s, rowsLeftOut(new Map([[s, [...blocks]]]), s) ?? new Set<number>()]));
}

/** The most cells of a chart looked at for formulas in its labels: more labels than could be read. */
const MAX_LOOKS = 5000;
/** The longest text looked at for one: a label is drawn cut short long before this many characters. */
const MAX_LOOK_CHARS = 1000;

/** Puts how the cells of a reference show their text in `into`, where something in it is lowered or raised; at most `most` cells. Gives how many it looked at. */
function labelLooks(wb: Workbook, text: string | undefined, home: Sheet, into: Map<string, Piece[]>, most: number): number {
  let seen = 0;
  for (const part of text ? unionParts(text) ?? [text] : []) {
    const got = readRef(wb, part, home);
    if (!got) continue;
    const { sheet: s, range: r } = got;
    const r2 = Math.min(r.r2, s.lastRow), c2 = Math.min(r.c2, s.lastCol);
    for (let row = r.r1; row <= r2; row++) {
      for (let col = r.c1; col <= c2; col++) {
        if (seen++ >= most) return most;
        const v = s.values.get(keyOf(row, col));
        if (typeof v !== 'string' || v.length > MAX_LOOK_CHARS || into.has(v)) continue;
        const runs = runsOf(s.cells.get(keyOf(row, col)));
        const own = runs?.some((x) => x.pos && x.pos !== 'base') ? runs.map((x): Piece => ({ text: x.text, pos: x.pos ?? 'base' })) : null;
        const look = own ?? (showsChem(s.styleAt(row, col)?.chem, v, wb.autoChem, runs) ? chemPieces(v) : null);
        if (look?.some((p) => p.pos !== 'base' || p.italic)) into.set(v, look);
      }
    }
  }
  return seen;
}

/** The cells and characters read so far for series names: one count for all the charts of a drawing. */
export interface NameCount { cells: number; chars: number }

/**
 * The names of a chart's series alone, as chartData reads them, without their data: "Series 1" for one with none.
 * Of all the names counted in `seen`, no more cells are read than one reference may have, nor more than
 * MAX_LEVEL_CHARS characters (their references' own too); a series past that has only its number.
 */
export function seriesNames(wb: Workbook, home: Sheet, chart: Chart, seen: NameCount = { cells: 0, chars: 0 }): string[] {
  const past = () => seen.cells > MAX_REF_CELLS || seen.chars > MAX_LEVEL_CHARS;
  return chart.series.map((s, i) => {
    let name = s.name ?? '';
    if (nameIsRef(s)) {
      seen.chars += name.length;
      const got = past() ? null : refRead(wb, name, home, true, undefined, (v, at, row, col) => {
        if (++seen.cells && past()) return '';
        const t = cellText(at, row, col, v);
        seen.chars += t.length;
        return t;
      });
      // (an empty cell of a name over several leaves no space at its end)
      name = past() || !got ? '' : got.length > 1 ? got.join(' ').trim() : got.join('');
    }
    return name || `Series ${i + 1}`;
  });
}

/** The series of a chart with their numbers read from the sheets, less the rows a dashboard's `mask` leaves out. */
export function chartData(wb: Workbook, home: Sheet, chart: Chart, mask?: RowMask, as?: Parameters<typeof refValues>[6]): SeriesData[] {
  const leaveOut = mask?.size ? chartRowsOut(wb, home, chart, mask) : undefined;
  const axisFmt = noCatAxis(chart.kind) ? undefined : catAxisOf(chart).numFmt;
  const palette = chartPalette(chart);
  // (outer labels read for the whole chart, all its series together: MAX_LEVEL_LABELS)
  let budget = MAX_LEVEL_LABELS, chars = 0, looked = 0;
  // (the series' names first, then each reference once for all its series, so long categories shared by many
  // series don't use up what may be looked at)
  const nameTexts = seriesNames(wb, home, chart), look = chartLook(wb);
  // (categories many series share, and the numbers 1, 2, 3… of series with none, are read and kept once for all of them)
  type Cats = Pick<SeriesData, 'xs' | 'cats' | 'texts' | 'catFmt' | 'words'>;
  const shared = new Map<string, Cats>(), counted = new Map<number, Cats>();
  const countOf = (n: number): Cats => {
    let c = counted.get(n);
    if (!c) counted.set(n, (c = { xs: Array.from({ length: n }, (_, j) => j + 1), cats: Array.from({ length: n }, (_, j) => String(j + 1)) }));
    return c;
  };
  // (the characters of the labels drawn in a format: past as many, categories are drawn as they are)
  let drawn = 0;
  const catsOf = (f: string, source: string | undefined, each?: (s: Sheet, row: number, col: number) => void): Cats => {
    const known = each ? undefined : shared.get(f);
    // (each series' use of them counts, as each is drawn and saved with its own)
    if (known) { take(look, known.cats.length); return known; }
    // (the labels as drawn are read with the values, so never further than those: the limit leaves the empty end of a
    // tall reference out. Needed only where one can be drawn differently: a number or TRUE and FALSE, on a chart of categories)
    const texts: string[] | null = isXY(chart.kind) || drawn > MAX_LEVEL_CHARS ? null : [];
    let catFmt: string | undefined, long = 0;
    const xv = refRead(wb, f, home, !!chart.showHidden, leaveOut, (v, at, row, col) => {
      each?.(at, row, col);
      if (catFmt === undefined && typeof v === 'number') catFmt = at.styleAt(row, col)?.numFmt ?? source ?? '';
      if (texts && drawn + long <= MAX_LEVEL_CHARS) {
        const t = cellText(at, row, col, v, axisFmt ?? (source && !at.styleAt(row, col)?.numFmt ? source : undefined));
        if (typeof v !== 'string') long += t.length;
        texts.push(t);
      }
      return as ? as(v, at, row, col) : v;
    }, look) ?? [];
    const c: Cats = { xs: xv.map(toNum), cats: xv.map(cellLabel) };
    // (x values that are words, with no number among them, count 1, 2, 3, as in Excel)
    if (isXY(chart.kind) && xv.some((v) => typeof v === 'string' && v.trim()) && !c.xs.some(Number.isFinite)) { c.xs = c.xs.map((_, j) => j + 1); c.words = true; }
    if (look.over) return c;
    if (catFmt && isXY(chart.kind)) c.catFmt = catFmt;
    if (texts && xv.some((v) => typeof v === 'number' || typeof v === 'boolean')) {
      drawn += long;
      if (catFmt) c.catFmt = catFmt;
      if (drawn <= MAX_LEVEL_CHARS && texts.some((t, j) => t !== c.cats[j])) c.texts = texts;
    }
    if (!each) shared.set(f, c);
    return c;
  };
  const names = new Map<string, Piece[]>(), looksIn = new Map<string, Map<string, Piece[]>>();
  for (const s of chart.series) if (nameIsRef(s)) looked += labelLooks(wb, s.name, home, names, MAX_LOOKS - looked);
  const looksOfRef = (f: string): Map<string, Piece[]> => {
    let m = looksIn.get(f);
    if (!m) { looksIn.set(f, (m = new Map())); looked += labelLooks(wb, f, home, m, MAX_LOOKS - looked); }
    return m;
  };
  // (which cells of a reference are hidden, read once for all the series that share it)
  const again = chartLook(wb), hiddenIn = new Map<string, boolean[]>();
  return chart.series.map((s, i) => {
    // (the number formats of the cells the labels show, for labels linked to their source: c:numFmt's
    // sourceLinked, ECMA-376 Part 1, 21.2.2)
    const linked = !!s.labels && !s.labelFmt;
    let fmts: (string | undefined)[] = [];
    const fmtOf = (sh: Sheet, row: number, col: number): void => { fmts.push(sh.styleAt(row, col)?.numFmt); };
    let valueFmt: string | undefined;
    const firstFmt = (sh: Sheet, row: number, col: number): void => { valueFmt ??= sh.styleAt(row, col)?.numFmt ?? s.sourceY ?? ''; };
    const ofX = chart.kind === 'scatter' && !!s.labelX;
    look.over = false;
    let ys = (refValues(wb, s.y, home, chart.showHidden, leaveOut, linked && !ofX ? (sh, row, col) => { firstFmt(sh, row, col); fmtOf(sh, row, col); } : firstFmt, as, look) ?? []).map(toNum);
    // (not shared where each series notes the formats of its own x cells)
    let c = s.x && !look.over ? catsOf(s.x, s.sourceX, linked && ofX ? fmtOf : undefined) : null;
    let sizes = chart.kind === 'bubble' && s.size && !look.over ? (refValues(wb, s.size, home, chart.showHidden, leaveOut, undefined, as, look) ?? []).map(toNum) : [];
    const e = s.errors, byCells = e?.kind === 'cells' && !look.over;
    let plus = byCells ? (refValues(wb, e.plus, home, chart.showHidden, leaveOut, undefined, undefined, look) ?? []).map(toNum) : [];
    let minus = byCells && e.minus ? (refValues(wb, e.minus, home, chart.showHidden, leaveOut, undefined, undefined, look) ?? []).map(toNum) : plus;
    // (a series that is past the limit has no numbers and no categories, rather than some of them)
    const cut = look.over;
    if (cut) { ys = []; if (c) c = countOf(0); }
    // (a point whose x and y are in different rows, one of them hidden, is left out whole: with the hidden cells of each left
    // out on their own, every x after it would go with the y of another point)
    if (!cut && c && s.x && isXY(chart.kind) && !chart.showHidden && (leaveOut || wb.sheets.some((x) => x.hiddenRows.size || x.hiddenCols.size))) {
      const gone = (f: string | undefined): boolean[] => {
        if (!f) return [];
        let m = hiddenIn.get(f);
        if (!m) hiddenIn.set(f, (m = refRead(wb, f, home, true, undefined, (_, at, row, col) => at.hiddenRows.has(row) || at.hiddenCols.has(col) || !!leaveOut?.get(at)?.has(row), again) ?? []));
        return m;
      };
      const x0 = gone(s.x), y0 = gone(s.y), size0 = chart.kind === 'bubble' ? gone(s.size) : [], plus0 = byCells ? gone(e.plus) : [], minus0 = byCells && e.minus ? gone(e.minus) : plus0;
      // (a point goes with its x, y or size; a hidden error amount only leaves it without that bar)
      const all = [x0, y0, size0].filter((l) => l.length);
      if (!again.over && x0.some((_, k) => [...all, plus0, minus0].some((l) => k < l.length && l[k] !== x0[k]))) {
        const kept = <T>(list: T[], own: boolean[]): T[] => { let j = 0; return own.flatMap((hid, k) => { if (hid) return []; const v = list[j++]; return all.some((l) => l[k]) || j > list.length ? [] : [v]; }); };
        // (one error amount given for every point is no point's own)
        const bars = (list: number[], own: boolean[]): number[] => { if (own.length < 2) return list; let j = 0; return own.flatMap((hid, k) => { const v = hid ? NaN : list[j++] ?? NaN; return all.some((l) => l[k]) ? [] : [v]; }); };
        ys = kept(ys, y0);
        c = { xs: kept(c.xs, x0), cats: kept(c.cats, x0), ...(c.words ? { words: true } : {}), ...(c.catFmt ? { catFmt: c.catFmt } : {}) };
        fmts = kept(fmts, ofX ? x0 : y0);
        sizes = kept(sizes, size0);
        [plus, minus] = [bars(plus, plus0), bars(minus, minus0)];
      }
    }
    const d: SeriesData = { name: nameTexts[i], ...(c ?? countOf(ys.length)), ys, color: s.color ?? s.themeColor ?? palette[i % palette.length], index: i, ...(cut ? { cut } : {}), ...(valueFmt ? { valueFmt } : {}) };
    const xv = !!c, { cats } = d;
    // (no more levels than leave MAX_LEVEL_LABELS labels in all: a block as wide as the sheet over
    // many categories would take up all memory; counted by the cells each level reads, every row,
    // hidden and filtered ones too, not only the categories shown)
    const refs = xv && cats.length && hasOuterLevels(chart.kind) ? outerLevelRefs(wb, s, home) : null;
    const per = refs?.length ? Math.max(1, cats.length, levelCells(wb, refs[0], home)) : 1;
    // (levels past the budget are kept without their labels, as those past the characters' below)
    const room = Math.floor(budget / per);
    const outer = refs?.slice(0, MAX_OUTER_LEVELS);
    if (fmts.some((f) => f && !/^general$/i.test(f))) d.fmts = fmts;
    else if (linked && s.sourceFmt) d.fmts = ys.map(() => s.sourceFmt);
    if (outer?.length) budget -= Math.min(room, outer.length) * per;
    const looks = new Map<string, Piece[]>();
    const nameLook = nameIsRef(s) ? names.get(d.name) : undefined;
    if (nameLook) looks.set(d.name, nameLook);
    for (const f of [isXY(chart.kind) ? undefined : s.x, ...(outer ?? [])]) if (f) for (const [t, look] of looksOfRef(f)) if (!looks.has(t)) looks.set(t, look);
    if (looks.size) d.looks = looks;
    // (nor more than MAX_LEVEL_CHARS characters in all: many cells of one long shared text would be
    // written out in full for each when the chart is saved; a level past it kept without its labels, so the
    // chart keeps its levels and saves them, only their text left out; and counted only when kept)
    if (outer?.length) {
      d.levels = outer.map((f, li) => {
        // (kept as an empty level, which draws and saves as a level with no labels: not a blank for each
        // category, which over many levels of a tall block would take the memory the budget keeps)
        if (li >= room) return [];
        const v = levelLabels(wb, f, home, chart.showHidden, leaveOut);
        const row = cats.map((_, j) => v[j] ?? '');
        const n = row.reduce((t, x) => t + x.length, 0);
        if (chars + n > MAX_LEVEL_CHARS) return [];
        chars += n;
        return row;
      });
    }
    if (chart.kind === 'bubble') {
      d.sizes = ys.map((_, j) => (s.size ? sizes[j] ?? NaN : 1));
    }
    if (e) {
      if (e.kind === 'cells') {
        d.plus = ys.map((_, j) => plus[j] ?? NaN);
        d.minus = ys.map((_, j) => minus[j] ?? NaN);
      } else if (e.kind === 'stdev') {
        // (a bubble that isn't drawn is none of the points spread)
        const ok = ys.filter((y, j) => Number.isFinite(y) && hasBubble(d, j));
        const mean = ok.reduce((a, b) => a + b, 0) / (ok.length || 1);
        const sd = ok.length > 1 ? Math.sqrt(ok.reduce((a, b) => a + (b - mean) ** 2, 0) / (ok.length - 1)) : 0;
        d.plus = ys.map(() => sd * (e.value ?? 1));
        d.minus = d.plus;
      } else {
        d.plus = ys.map((y) => (e.kind === 'percent' ? Math.abs(y) * (e.value ?? 5) / 100 : e.value ?? 1));
        d.minus = d.plus;
      }
      // bars one way only: none on the other side
      if (e.dir === 'plus') d.minus = ys.map(() => 0);
      else if (e.dir === 'minus') d.plus = ys.map(() => 0);
      if (e.dir) d.dir = e.dir;
    }
    return d;
  });
}

/** A title typed from a column's heading: as its cell shows it, k_{obs} for a lowered obs (titles are markup, so a plain k_obs has its o lowered, as one typed has). */
export function headingTitle(sheet: Sheet, row: number, col: number): string {
  const said = String(sheet.value(row, col) ?? ''), look = new Map<string, Piece[]>();
  labelLooks(sheet.wb, refText(sheet.name, { r1: row, c1: col, r2: row, c2: col }), sheet, look, 1);
  const drawn = look.get(said);
  return drawn ? titleMarkup(drawn.map((p) => ({ text: p.text, ...(p.pos === 'sub' ? { sub: true } : p.pos === 'sup' ? { sup: true } : {}) }))) : said;
}

/**
 * A new chart of a block of cells, laid out as Excel lays one out: a header row names the series;
 * for a scatter chart the first column is x and each other column a series; for other charts a
 * first column of text, or of dates or times, gives the categories.
 */
export function chartFromRange(sheet: Sheet, r: Range, kind: ChartKind, keep?: (col: number) => boolean): Chart {
  if (hasLevels(kind)) return levelChartOfRange(sheet, r, kind);
  const isNum = (row: number, col: number) => typeof sheet.value(row, col) === 'number';
  const isText = (row: number, col: number) => typeof sheet.value(row, col) === 'string' && sheet.value(row, col) !== '';
  const header = rangeHasHeader(sheet, r);
  const first = header ? r.r1 + 1 : r.r1;
  const textCats = r.c2 > r.c1 && ((!isNum(first, r.c1) && isText(first, r.c1)) || startsWithDate(sheet, r.c1, first, r.r2));
  const firstIsX = r.c2 > r.c1 && (isXY(kind) || textCats) && kind !== 'histogram';
  const ref = (c1: number, rr1: number, rr2: number) => refText(sheet.name, { r1: rr1, c1, r2: rr2, c2: c1 });
  const series: Series[] = [];
  // (the column of each series' numbers)
  const cols: number[] = [];
  // a bubble chart takes its columns in pairs: the heights, then the sizes
  const stride = kind === 'bubble' ? 2 : 1;
  for (let c = firstIsX || (kind === 'histogram' && textCats) ? r.c1 + 1 : r.c1; c <= r.c2; c += stride) {
    if (keep && !keep(c) && !(stride === 2 && c + 1 <= r.c2 && keep(c + 1))) continue;
    cols.push(c);
    series.push({
      ...(header ? { name: ref(c, r.r1, r.r1) } : {}),
      ...(firstIsX ? { x: ref(r.c1, first, r.r2) } : {}),
      y: ref(c, first, r.r2),
      ...(stride === 2 && c + 1 <= r.c2 ? { size: ref(c + 1, first, r.r2) } : {}),
    });
  }
  // a pie and a histogram chart one column of numbers
  if (kind === 'pie' || kind === 'histogram') series.splice(1);
  const heading = (col: number) => headingTitle(sheet, r.r1, col);
  const xTitle = isXY(kind) && header && firstIsX ? heading(r.c1) : undefined;
  const yCol = cols[0] ?? (firstIsX || (kind === 'histogram' && textCats) ? r.c1 + 1 : r.c1);
  const yTitle = isXY(kind) && header && series.length === 1 ? heading(yCol) : undefined;
  return {
    id: nextChartId++,
    kind,
    ...(series.length === 1 && header && !isXY(kind) ? { title: heading(yCol) } : {}),
    series,
    // (across the values: a bar chart's run along its x axis)
    x: { ...(xTitle ? { title: xTitle } : {}), grid: kind === 'bar' },
    y: { ...(yTitle ? { title: yTitle } : {}), grid: kind !== 'pie' && kind !== 'bar' },
    legend: (series.length > 1 && kind !== 'combo') || kind === 'pie' ? 'right' : kind === 'combo' && series.length > 1 ? 'bottom' : 'none',
    at: { row: r.r1, col: r.c2 + 2, dx: 0, dy: 0 },
    w: 480,
    h: 290,
  };
}

/** The most cells a chart made from a selection is drawn from (series times rows); more would take seconds and gigabytes. */
export const INSERT_CHART_CELLS = 1_000_000;

/**
 * A new chart of a block of cells for Insert, as `chartFromRange` makes it, but bounded: a block
 * larger than the cap (A1 and ZZ100000 selected, say) leaves out the series of its columns with
 * nothing in them, and null when what is left is still larger than the cap.
 */
export function boundedChartFromRange(sheet: Sheet, r: Range, kind: ChartKind, cap = INSERT_CHART_CELLS): Chart | null {
  const area = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
  if (area <= cap) return chartFromRange(sheet, r, kind);
  // (a chart of levels takes every column as a level: nothing to leave out)
  if (hasLevels(kind)) return null;
  const first = rangeHasHeader(sheet, r) ? r.r1 + 1 : r.r1;
  // the columns with something in their data rows: typed, drawn, spilled or a property column's
  // (formatting alone doesn't count, as Sheet.clipToValues counts it)
  const filled = new Set<number>();
  for (const k of sheet.keysIn({ ...r, r1: first })) {
    const c = sheet.cells.get(k);
    if (c?.input || c?.structure) filled.add(colOf(k));
  }
  for (const sp of sheet.spills.values()) {
    if (sp.r1 > r.r2 || sp.r2 < first || sp.c1 > r.c2 || sp.c2 < r.c1) continue;
    for (let c = Math.max(sp.c1, r.c1); c <= Math.min(sp.c2, r.c2); c++) filled.add(c);
  }
  for (const [c, def] of sheet.colDefs) {
    if (c >= r.c1 && c <= r.c2 && Math.max(first, def.firstRow) <= Math.min(r.r2, sheet.lastDataRow)) filled.add(c);
  }
  // (built from the filled columns alone, so a pie or histogram takes the first of them, and a
  // chart left with one series is titled as one made with one)
  const chart = chartFromRange(sheet, r, kind, (c) => filled.has(c));
  if (!chart.series.length || chart.series.length * (r.r2 - first + 1) > cap) return null;
  return chart;
}

/** Whether a column's first cell with a value is a date or a time (a number shown as one), as Excel's charts tell a column of dates. */
function startsWithDate(sheet: Sheet, col: number, r1: number, r2: number): boolean {
  for (let r = r1; r <= Math.min(r2, sheet.lastRow); r++) {
    const v = sheet.value(r, col);
    if (v === null || v === '') continue;
    return typeof v === 'number' && dateKind(sheet.styleAt(r, col)?.numFmt) !== null;
  }
  return false;
}

/** Whether a block's first row names its series, as chartFromRange reads it. */
function rangeHasHeader(sheet: Sheet, r: Range): boolean {
  const isNum = (row: number, col: number) => typeof sheet.value(row, col) === 'number';
  const isText = (row: number, col: number) => typeof sheet.value(row, col) === 'string' && sheet.value(row, col) !== '';
  if (r.r2 <= r.r1) return false;
  for (let c = r.c1; c <= r.c2; c++) if (isText(r.r1, c) && (isNum(r.r1 + 1, c) || c > r.c1)) return true;
  return false;
}

/**
 * A chart of levels (Sankey chart, treemap or decomposition tree) of the rows `first` to `last`
 * of a sheet: a series for each column in `levels`, in that order, each sharing the column
 * `weights` as its numbers (null: every row weighs one). `header`, when set, is the row naming the
 * levels.
 */
export function levelChart(sheetName: string, header: number | null, first: number, last: number, levels: number[], weights: number | null, kind: ChartKind = 'sankey'): Chart {
  const column = (c: number, from = first, to = last) => refText(sheetName, { r1: from, c1: c, r2: to, c2: c });
  const y = column(weights ?? levels[0]);
  const series: Series[] = levels.map((c) => (header === null ? { x: column(c), y } : { name: column(c, header, header), x: column(c), y }));
  const rightmost = levels.reduce((m, c) => Math.max(m, c), weights ?? 0);
  return {
    id: nextChartId++, kind, series,
    x: { grid: false }, y: { grid: false }, legend: 'none',
    at: { row: header ?? first, col: rightmost + 2, dx: 0, dy: 0 }, w: 560, h: 340,
  };
}

/**
 * A chart of levels of a block of cells. A top row all of text names the levels. The rightmost
 * column of numbers weighs the rows (with none, or only the one column, every row weighs one), and
 * each other column is a level, left to right (even one of numbers, ring sizes say).
 */
function levelChartOfRange(sheet: Sheet, r: Range, kind: ChartKind): Chart {
  const cols = Array.from({ length: r.c2 - r.c1 + 1 }, (_, i) => r.c1 + i);
  const isName = (c: number) => { const v = sheet.value(r.r1, c); return typeof v === 'string' && v !== ''; };
  const header = r.r2 > r.r1 && cols.every(isName) ? r.r1 : null;
  const first = header === null ? r.r1 : r.r1 + 1;
  const numeric = cols.filter((c) => columnIsNumbers(sheet, c, first, r.r2));
  const weights = cols.length > 1 && numeric.length ? numeric[numeric.length - 1] : null;
  const chart = levelChart(sheet.name, header, first, r.r2, cols.filter((c) => c !== weights), weights, kind);
  return { ...chart, at: { row: r.r1, col: r.c2 + 2, dx: 0, dy: 0 } };
}
/** A chart with every formula reference passed through a change (rows inserted, a sheet renamed). */
export function mapChartRefs(c: Chart, fn: (formula: string) => string): Chart {
  const m = (t: string | undefined) => (t && t.startsWith('=') ? fn(t) : t);
  return {
    ...c,
    series: c.series.map((s) => ({
      ...s,
      ...(s.name !== undefined ? { name: s.nameText ? s.name : m(s.name) } : {}),
      x: m(s.x),
      ...(s.xLevels ? { xLevels: m(s.xLevels) } : {}),
      y: m(s.y)!,
      ...(s.size ? { size: m(s.size) } : {}),
      ...(s.errors ? { errors: { ...s.errors, plus: m(s.errors.plus), minus: m(s.errors.minus) } } : {}),
    })),
  };
}

export const adjustChart = (c: Chart, home: string, ch: SheetChange): Chart => mapChartRefs(c, (f) => adjustFormula(f, home, ch));
export const renameInChart = (c: Chart, from: string, to: string): Chart => mapChartRefs(c, (f) => renameSheetInFormula(f, from, to));

// ---------------------------------------------------------------- axes

/** Ticks for an axis: a "nice" step (1, 2 or 5 × a power of ten) giving about `want` gaps. */
export function niceTicks(lo: number, hi: number, want = 5, step?: number): { min: number; max: number; step: number; ticks: number[] } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  if (lo === hi) { const d = lo === 0 ? 1 : Math.abs(lo) * 0.1; lo -= d; hi += d; }
  if (lo > hi) [lo, hi] = [hi, lo];
  let s = step;
  if (!s || s <= 0) {
    // (each end divided first only where it must be: from -1E308 to 1E308 is more than a number holds)
    const raw = Number.isFinite(hi - lo) ? (hi - lo) / want : hi / want - lo / want;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    s = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  let min = Math.floor(lo / s + 1e-9) * s, max = Math.ceil(hi / s - 1e-9) * s;
  const ticks: number[] = [];
  // (an end past the largest number stops at the data's own, with no tick there)
  const from = Number.isFinite(min) ? min : Math.ceil(lo / s) * s;
  if (!Number.isFinite(min)) min = lo;
  if (!Number.isFinite(max)) max = hi;
  for (let v = from, i = 0; v <= max + s * 1e-9 && Number.isFinite(v) && i < 1000; v = stepped(from, ++i, s)) ticks.push(Number(v.toPrecision(12)));
  return { min, max, step: s, ticks };
}

/** Ticks for a log axis: the powers of ten covering the range. */
export function logTicks(lo: number, hi: number): { min: number; max: number; ticks: number[] } {
  // (a cell can hold Infinity: the range is that of the numbers there are, so an end that is not a number takes the other's value)
  const ok = (x: number) => Number.isFinite(x) && x > 0;
  if (!ok(hi)) hi = ok(lo) ? lo : 10;
  if (!ok(lo)) lo = hi;
  const a = Math.floor(Math.log10(Math.max(lo, 1e-300))), b = Math.ceil(Math.log10(hi));
  // a very wide range (1e-300 to 1e300) is labeled at every few powers, not at hundreds of them
  const step = Math.max(1, Math.ceil((Math.max(b, a + 1) - a) / 30));
  const ticks: number[] = [];
  for (let e = a; e < Math.max(b, a + 1) + step; e += step) {
    ticks.push(Math.pow(10, Math.min(e, 308)));
    if (e >= Math.max(b, a + 1)) break;
  }
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}

/** Is a range of cells all numbers (for picking a scatter chart)? */
export function columnIsNumbers(sheet: Sheet, col: number, r1: number, r2: number): boolean {
  let any = false;
  for (let r = r1; r <= r2; r++) {
    const v = sheet.value(r, col);
    if (v === null || v === '') continue;
    if (typeof v !== 'number') return false;
    any = true;
  }
  return any;
}

/** Is every piece of a title bold (or italic)? (A title made here as markup has none.) */
export function titleIs(t: { title?: string; titleRuns?: TitleRun[] }, look: 'bold' | 'italic'): boolean {
  const runs = titleRunsOf(t.title, t.titleRuns)?.filter((r) => r.text !== '\n' && r.text.trim());
  return !!runs?.length && runs.every((r) => r[look]);
}

/**
 * A title made bold or italic, or not, all through (the Chart Titles window's Bold and Italic, as
 * Excel's Font for a title): its runs (its own, or read from its markup by `parse`) with the look
 * set on each; the title's markup is then written from those runs, so the two stay in step. A
 * title left as it was comes back unchanged.
 */
export function titleWithLook(t: { title?: string; titleRuns?: TitleRun[] }, look: { bold: boolean; italic: boolean }, parse: (markup: string) => TitleRun[]): { title?: string; titleRuns?: TitleRun[] } {
  if (!t.title) return t;
  if (titleIs(t, 'bold') === look.bold && titleIs(t, 'italic') === look.italic) return t;
  const base = titleRunsOf(t.title, t.titleRuns) ?? parse(t.title);
  const runs = base.map((r) => {
    if (r.text === '\n') return r;
    const { bold: _b, italic: _i, ...rest } = r;
    return { ...rest, ...(look.bold ? { bold: true } : {}), ...(look.italic ? { italic: true } : {}) };
  });
  // nothing left that the markup can't say: plain markup again
  if (!runs.some((r) => r.text === '\n' || r.bold || r.italic || r.underline)) return { title: titleMarkup(runs), titleRuns: undefined };
  return { title: titleMarkup(runs), titleRuns: runs };
}

/**
 * A title from the Titles window: as it was (with its looks from the file) when the words are
 * the same, spaces at the ends aside; else the words typed, without the old looks.
 */
export function retitle(was: { title?: string; titleRuns?: TitleRun[] }, typed: string): { title?: string; titleRuns?: TitleRun[] } {
  if (typed.trim() === (was.title ?? '').trim()) return { title: was.title, titleRuns: was.titleRuns };
  return { title: typed.trim() || undefined, titleRuns: undefined };
}

/**
 * Whether a series name typed in Add Series means a cell (=B2, $C$10, A1, Sheet2!C10) rather than
 * the name itself. C10, CO2 and B2 are both: such text is a cell only when written with = or $ or a
 * sheet's name, when it can't be read as a chemical formula (any element counts, T and Tc too), or
 * when that cell has something in it (`filled`, by 0-based row and column); otherwise it is the
 * name as typed.
 */
export function seriesNameIsCell(text: string, filled: (row: number, col: number) => boolean, sheetExists: (name: string) => boolean = () => true): boolean {
  const t = text.trim();
  const bare = t.replace(/^=/, '');
  // (on another sheet: Sheet2!C10, 'My Data'!$C$10; "Run 1!B2" with no sheet Run 1 is a name)
  const other = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(bare);
  // (written with =, it is a reference even to a sheet not there: #REF!, as in Excel)
  if (other) return !!parseCellRef(other[3]) && (t.startsWith('=') || sheetExists(other[1] !== undefined ? other[1].replace(/''/g, "'") : other[2]));
  const ref = parseCellRef(bare);
  if (!ref) return false;
  if (t.startsWith('=') || bare.includes('$') || !readsAsFormula(bare, anyElement)) return true;
  return filled(ref.row, ref.col);
}

/** Whether a cell has something in it for Add Series: a structure, a value, or a formula (even one that gives "" for now, or a property column's). */
export function seriesCellFilled(sheet: Sheet, row: number, col: number): boolean {
  return !!sheet.cell(row, col)?.structure || !!sheet.effectiveInput(row, col) || (sheet.value(row, col) ?? '') !== '';
}
