// Sheet mode's charts: making one from the selected cells (Insert tab), the Chart tab's menus,
// and the panel on the right where every setting can be changed by hand, down to each series'
// cell references, axis limits and fitted-line options.

import { fitStem, safeFilename } from '../si/ids';
import { addInfo, withInfo } from './info-tip';
import { askAltText } from './accessibility-pane';
import { popupMenu } from './sheet-view';
import type { SheetView } from './sheet-view';
import { pickedCells } from './picked-cells';
import { ask, Field } from './ask';
import type { Sheet, Workbook } from '../sheet/workbook';
import { whyAway } from './sheet-away';
import { MAX_ROWS, MAX_COLS, fitsOnSheet, colName, keyOf, parseCellRef, rangeName, type Range } from '../sheet/refs';
import { cellHoldsContent, contentOf, shortText } from '../sheet/cell-holds';
import { positivesShown } from '../sheet/numfmt';
import { inTheWay, inTheWayText } from '../sheet/placement';
import { placeBoxChart, presetSpot, type ChartPreset } from '../sheet/chart-box';
import {
  Chart, ChartKind, ChartAxis, Series, SeriesFit, ErrorBars, MarkerShape, CHART_NAMES, CHART_PALETTES, MARKERS,
  boundedChartFromRange, INSERT_CHART_CELLS, chartData, labelTexts, readRef, refText, unionParts, isXY, hasLevels, showsLevels, comboAs, onSecondAxis, Bins, BoxOptions, retitle, titleIs, titleWithLook, withDir, newChartId, seriesNameIsCell, seriesCellFilled, nameIsRef, type SeriesData,
  doughnutHole, holeSize, sliceAngle, DOUGHNUT_HOLE, plainTitle,
} from '../sheet/chart';
import { CHEM_FITS, FIT_NAMES, FitKind, fitEquation, fitResults, fromAbove, isChemFit, isTemperatureFit, r2Text, fitNumber } from '../sheet/fit';
import { histogram } from '../sheet/chart-stats';
import { chartCanvas, chartItems, chartFits, markupRuns, percentData, percentStacked } from '../render/chart-draw';
import { itemsToSvg } from '../render/svg';
import { copyPictureItems, copySvg } from '../io/clipboard';
import { writeFile, PICTURE, SVG } from '../io/files';
import { saveCopy } from '../io/save-copy';
import { bitmapScale, canvasPng, EXPORT_MAX_PIXELS, EXPORT_MAX_SIDE } from '../render/picture';
import { pngWithDpi } from '../render/emf-read';
import { inchesShown, inchesText } from './length-unit';
import { fitEnergyUnit, isEnergyUnit } from '../energy-unit';

export interface ChartHost {
  readonly view: SheetView;
  /** One undoable change to the sheet showing. */
  edit(label: string, fn: (s: Sheet) => void): boolean | void;
  flash(msg: string, ms?: number): void;
  /** Whether a workbook is still open, showing or not. */
  isOpen?(book: Workbook): boolean;
  /** Open the side panel when it is folded away (SheetModeHost.openPanel). */
  openPanel?(): void;
}

type MenuItem = [string, () => void, boolean?] | null;

const KINDS = Object.keys(CHART_NAMES) as ChartKind[];
/** Charts that take fitted lines and error bars. */
const FITTED = new Set<ChartKind>(['scatter', 'line', 'column', 'bar', 'area', 'bubble']);
const FITS = (Object.keys(FIT_NAMES) as FitKind[]).filter((k) => !isChemFit(k));

const num = (s: string): number | undefined => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : undefined);

export class SheetCharts {
  constructor(private host: ChartHost) {}

  private get view(): SheetView { return this.host.view; }
  private get sheet(): Sheet { return this.view.sheet!; }
  /** A chart kept somewhere other than on a sheet (a dashboard tile), while it is the one being changed. */
  target: { get(): Chart | null; set(c: Chart, label: string): void; remove(): void; data?(c: Chart): SeriesData[] } | null = null;
  /** The chart keeps its own data (a chart in a document or on a slide): no sheet-only settings. */
  ownData = false;

  get chart(): Chart | null { return this.target ? this.target.get() : this.view.selectedChart; }

  private change(c: Chart, label = 'Change Chart'): void {
    if (this.target) this.target.set(c, label);
    else this.view.replaceChart(c, label);
  }

  deleteChart(): void {
    if (this.target) this.target.remove();
    else this.view.deleteChart();
  }

  /** What the chart shows: on a dashboard, with its slicers, the other charts' picks and its grouping applied. */
  private dataOf(c: Chart): SeriesData[] {
    return this.target?.data?.(c) ?? chartData(this.view.wb!, this.sheet, c);
  }

  /** Change the picked chart. */
  private patch(fn: (c: Chart) => Chart, label?: string): void {
    const c = this.chart;
    if (c) this.change(fn(c), label);
  }

  /**
   * Whether the chart a window was opened for is still the one selected, with what the window shows of it
   * (`of`) as it was then; says so when not. (By what it holds: refreshing a PivotTable makes its charts again.)
   */
  private still(c: Chart | null, on: Sheet | null, label: string, of: (c: Chart) => unknown = () => null): boolean {
    const now = this.chart, same = !!c && now?.id === c.id && this.view.sheet === on;
    if (same && JSON.stringify(of(now!)) === JSON.stringify(of(c))) return true;
    this.host.flash(`${label} was not done: ${same ? 'the chart was changed meanwhile' : (on && whyAway(this.host, on)) ?? 'the chart is no longer selected'}.`, 6000);
    return false;
  }

  private patchSeries(i: number, p: Partial<Series>, label?: string): void {
    this.patch((c) => ({ ...c, series: c.series.map((s, j) => (j === i ? clean({ ...s, ...p }) : s)) }), label);
  }

  // ---------------------------------------------------------------- making a chart

  /** Insert > a chart of the selected cells (the table around the cell when one is selected). */
  insert(kind: ChartKind): void {
    const v = this.view;
    const s = this.sheet;
    let R = pickedCells(s, v.sel.range);
    if (R.r1 === R.r2 && R.c1 === R.c2) {
      const t = s.tableAt(R.r1, R.c1);
      R = t ? t.range : s.currentRegion(R.r1, R.c1);
    } else {
      // (an empty selection, a blank sheet with everything selected say, has nothing to chart:
      // never a chart of every row and column)
      const used = s.chartableIn(R);
      if (!used) { this.host.flash('Select the numbers to chart first (with their header row, and for a scatter chart the x column first).', 6000); return; }
      R = used;
    }
    if (s.value(R.r1, R.c1) === null && R.r1 === R.r2 && R.c1 === R.c2) {
      this.host.flash('Select the numbers to chart first (with their header row, and for a scatter chart the x column first).', 6000);
      return;
    }
    // (a large, mostly empty selection, A1 and ZZ100000 say, charts only its columns with something
    // in them; one still too large to draw is refused rather than freezing the program)
    const made = boundedChartFromRange(s, R, kind);
    if (!made) {
      this.host.flash(`That selection is too large to chart: select fewer rows or columns (at most ${INSERT_CHART_CELLS.toLocaleString('en-US')} cells of data).`, 6000);
      return;
    }
    const chart = v.clearOfCharts(made);
    if (this.host.edit(`Insert ${CHART_NAMES[kind].replace(/ \(.*/, '').replace(/\b(?!and\b)[a-z]/g, (c) => c.toUpperCase())} Chart`, (sh) => sh.setCharts([...sh.charts, chart])) === false) return;
    v.pickChart(chart.id);
    v.focus();
    if (kind === 'scatter') this.host.flash('Chart tab ▸ Fit Line adds a straight line (or curve) with its equation and R². Drag the chart to move it; the corners resize it.', 7000);
    else if (HINTS[kind]) this.host.flash(HINTS[kind]!, 7000);
  }

  /**
   * A ready-made chart (Charts ▸ Templates): its data typed into the sheet at the selected cell
   * (below the data already there when those cells are taken), and its chart beside it, in one step.
   */
  insertPreset(p: ChartPreset): void {
    const v = this.view;
    const s = this.sheet;
    const box = p.make(300, 300);
    const rows = box.cells.length, cols = Math.max(...box.cells.map((r) => r.length));
    const spot = presetSpot(s, v.sel.active.r, v.sel.active.c, rows, cols, box.chart.w, box.chart.h);
    if (!spot) { this.host.flash('There is no room left on the sheet for this template.', 6000); return; }
    const { row: r0, col: c0 } = spot;
    // (its references, to its own sheet from A1, moved to where its data goes)
    const moved = placeBoxChart(box, s.name, r0, c0);
    const chart = v.clearOfCharts({ ...moved, id: newChartId(), at: { row: r0, col: c0 + cols + 1, dx: 0, dy: 0 } });
    if (this.host.edit(`Insert ${p.name}`, (sh) => {
      box.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') sh.setInput(r0 + r, c0 + c, t); }));
      sh.setCharts([...sh.charts, chart]);
    }) === false) return;
    v.pickChart(chart.id);
    v.focus();
  }

  // ---------------------------------------------------------------- the Chart tab

  typeMenu(x: number, y: number): void {
    const c = this.chart;
    if (!c) return;
    popupMenu(x, y, [
      ...KINDS.map((k) => [`${c.kind === k ? '✓ ' : ''}${CHART_NAMES[k]}`, () => this.setKind(k)] as MenuItem),
      null,
      [`${c.stacked && !c.percent ? '✓ ' : ''}Stacked`, () => this.patch((x2) => stackedChoice(x2, 'stacked'), 'Stacked'), canStack(c.kind)],
      [`${c.stacked && c.percent ? '✓ ' : ''}100% Stacked`, () => this.patch((x2) => stackedChoice(x2, 'percent'), '100% Stacked'), canStack(c.kind)],
    ]);
  }

  /**
   * Set by a holder that charts its own data (the Chart Pane): every change of type (the menu, the Type list) goes
   * through it, so it can chart its block again as the new kind takes a table; `apply` makes the change itself.
   */
  kindHook: ((k: ChartKind, apply: () => void) => void) | null = null;

  setKind(k: ChartKind): void {
    if (this.kindHook) { this.kindHook(k, () => this.applyKind(k)); return; }
    this.applyKind(k);
  }

  private applyKind(k: ChartKind): void {
    this.patch((c) => {
      const out = withKind(c, k);
      if (k === 'pie' && c.legend === 'none') out.legend = 'right';
      if (k !== 'pie' && c.kind === 'pie' && c.series.length === 1) out.legend = 'none';
      // (a pie has no axes, so its grid setting is left as it was and comes back with the next kind)
      out.y = { ...out.y, grid: out.y.grid ?? true };
      return out;
    }, 'Chart Type');
  }

  fitMenu(x: number, y: number): void {
    const c = this.chart;
    if (!c) return;
    const all = (fn: (s: Series) => Series) => this.patch((x2) => ({ ...x2, series: x2.series.map((s) => clean(fn(s))) }), 'Fitted Line');
    const first = c.series[0]?.fit;
    popupMenu(x, y, [
      [`${!c.series.some((s) => s.fit) ? '✓ ' : ''}None`, () => all((s) => ({ ...s, fit: undefined }))],
      ...FITS.map((k) => [`${first?.kind === k ? '✓ ' : ''}${FIT_NAMES[k]}`, () => all((s) => ({ ...s, fit: ofKind({ showEq: true, showR2: true, ...s.fit }, k) }))] as MenuItem),
      null,
      // the chemistry fits: rate laws, Arrhenius, Eyring and Hammett plots
      ...CHEM_FITS.map((k) => [`${first?.kind === k ? '✓ ' : ''}${FIT_NAMES[k]}`, () => all((s) => ({ ...s, fit: ofKind({ showEq: true, showR2: true, ...s.fit }, k) }))] as MenuItem),
      null,
      [`${first?.showEq ? '✓ ' : ''}Show Equation`, () => all((s) => (s.fit ? { ...s, fit: { ...s.fit, showEq: !s.fit.showEq } } : s)), !!first],
      [`${first?.showR2 ? '✓ ' : ''}Show R²`, () => all((s) => (s.fit ? { ...s, fit: { ...s.fit, showR2: !s.fit.showR2 } } : s)), !!first],
      [`${first?.intercept === 0 ? '✓ ' : ''}Through the Origin`, () => all((s) => (s.fit ? { ...s, fit: { ...s.fit, intercept: s.fit.intercept === 0 ? undefined : 0 } } : s)), !!first && (first.kind === 'linear' || first.kind.startsWith('poly') || first.kind === 'hammett')],
      null,
      ['More Options (each series)…', () => this.focusPanel()],
    ]);
  }

  legendMenu(x: number, y: number): void {
    const c = this.chart;
    if (!c) return;
    const opts: [Chart['legend'], string][] = [['right', 'Right'], ['bottom', 'Bottom'], ['top', 'Top'], ['none', 'None']];
    popupMenu(x, y, opts.map(([v, l]) => [`${c.legend === v ? '✓ ' : ''}${l}`, () => this.patch((x2) => ({ ...x2, legend: v }), 'Legend')] as MenuItem));
  }

  paletteMenu(x: number, y: number): void {
    const c = this.chart;
    if (!c) return;
    popupMenu(x, y, [
      ...Object.entries(CHART_PALETTES).map(([k, p]) => [`${(c.palette ?? (c.themePalette ? '' : 'office')) === k ? '✓ ' : ''}${p.name}`, () => this.patch((x2) => withPalette(x2, k), 'Chart Colors')] as MenuItem),
      null,
      ['Each Series Its Own Color…', () => this.focusPanel()],
    ]);
  }

  errorsMenu(x: number, y: number): void {
    const c = this.chart;
    if (!c) return;
    // (each series keeps the Direction of its bars)
    const all = (e: ErrorBars | undefined) => this.patch((x2) => ({ ...x2, series: x2.series.map((s) => clean({ ...s, errors: e && withDir(e, s.errors) })) }), 'Error Bars');
    const now = c.series[0]?.errors;
    popupMenu(x, y, [
      [`${!now ? '✓ ' : ''}None`, () => all(undefined)],
      [`${now?.kind === 'stdev' ? '✓ ' : ''}Standard Deviation`, () => all({ kind: 'stdev', value: 1 })],
      [`${now?.kind === 'percent' ? '✓ ' : ''}5%`, () => all({ kind: 'percent', value: 5 })],
      [`${now?.kind === 'fixed' ? '✓ ' : ''}Fixed Amount…`, () => void this.fixedErrors()],
      [`${now?.kind === 'cells' ? '✓ ' : ''}Custom (From Cells)…`, () => void this.cellErrors()],
    ]);
  }

  private async fixedErrors(): Promise<void> {
    const c = this.chart, on = this.view.sheet;
    const got = await ask('Error Bars', [{ name: 'v', label: 'Amount', value: String(c?.series[0]?.errors?.value ?? 1), type: 'number' }], { ok: 'Apply' });
    const v = got ? num(got.v) : undefined;
    if (v !== undefined && this.still(c, on, 'Error Bars')) this.patch((x) => ({ ...x, series: x.series.map((s) => ({ ...s, errors: withDir({ kind: 'fixed', value: v }, s.errors) })) }), 'Error Bars');
  }

  private async cellErrors(): Promise<void> {
    const c = this.chart, on = this.view.sheet;
    if (!c) return;
    const fields: Field[] = c.series.flatMap((s, i) => [
      { name: `p${i}`, label: `${seriesLabel(c, i)}: plus`, value: s.errors?.kind === 'cells' ? s.errors.plus ?? '' : '', placeholder: '=Sheet1!$D$2:$D$9' },
      { name: `m${i}`, label: `${seriesLabel(c, i)}: minus (blank: same)`, value: s.errors?.kind === 'cells' ? s.errors.minus ?? '' : '' },
    ]);
    const got = await ask('Error Bars from Cells', fields, { ok: 'Apply', note: 'One amount per point, such as a column of standard deviations from repeat runs. Type a range like D2:D9.' });
    if (!got || !this.still(c, on, 'Error Bars', (x) => x.series.map((s) => [s.name, s.errors]))) return;
    this.patch((x) => ({
      ...x,
      series: x.series.map((s, i) => {
        const p = this.asRef(got[`p${i}`]);
        // (a blank box takes off bars from cells only: the window doesn't show a series' other bars)
        if (!p) return s.errors?.kind === 'cells' ? { ...s, errors: undefined } : s;
        return { ...s, errors: withDir({ kind: 'cells', plus: p, ...(this.asRef(got[`m${i}`]) ? { minus: this.asRef(got[`m${i}`]) } : {}) }, s.errors) };
      }),
    }), 'Error Bars');
  }

  /** "D2:D9" or "=Sheet2!D2:D9" as a full reference on this sheet ("=Sheet1!$D$2:$D$9"); '' stays unset. */
  asRef(text: string | undefined): string | undefined {
    const t = text?.trim();
    if (!t) return undefined;
    // a union of blocks (a PivotChart's labels over a Tabular report) stays a union
    const parts = unionParts(t);
    if (parts) {
      const each = parts.map((p) => readRef(this.view.wb!, p, this.sheet));
      return each.every(Boolean) ? `=(${each.map((g) => refText(g!.sheet.name, g!.range).replace(/^=/, '')).join(',')})` : t.startsWith('=') ? t : '=' + t;
    }
    const got = readRef(this.view.wb!, t, this.sheet);
    return got ? refText(got.sheet.name, got.range) : t.startsWith('=') ? t : '=' + t;
  }

  async titles(): Promise<void> {
    const c = this.chart, on = this.view.sheet;
    if (!c) return;
    const got = await ask('Chart Titles', [
      { name: 'title', label: 'Chart title', value: c.title ?? '' },
      // (Excel's Font for the title: Bold and Italic on the whole title, F8b)
      { name: 'titleBold', label: 'Chart title: Bold', value: String(titleIs(c, 'bold')), type: 'checkbox' },
      { name: 'titleItalic', label: 'Chart title: Italic', value: String(titleIs(c, 'italic')), type: 'checkbox' },
      { name: 'x', label: c.kind === 'bar' ? 'Horizontal (Value) Axis' : 'Horizontal axis', value: c.x.title ?? '' },
      { name: 'y', label: c.kind === 'bar' ? 'Vertical (Category) Axis' : 'Vertical axis', value: c.y.title ?? '' },
      ...(c.kind === 'combo' ? [{ name: 'y2', label: 'Second vertical axis (right)', value: c.y2?.title ?? '' }] : []),
    ], { ok: 'Apply', note: 'k_{obs} writes a subscript and s^{-1} a superscript; one character needs no braces (H_2O). Leave a box empty for no title.' });
    if (!got || !this.still(c, on, 'Chart Titles', (x) => [x.kind, x.title, x.titleRuns, x.x, x.y, x.y2])) return;
    this.patch((x) => clean({
      ...x, ...titleWithLook(retitle(x, got.title), { bold: got.titleBold === 'true', italic: got.titleItalic === 'true' }, markupRuns), x: clean({ ...x.x, ...retitle(x.x, got.x) }), y: clean({ ...x.y, ...retitle(x.y, got.y) }),
      ...(got.y2 !== undefined ? { y2: clean({ ...x.y2, ...retitle(x.y2 ?? {}, got.y2) }) } : {}),
    }), 'Chart Titles');
  }

  async axes(): Promise<void> {
    const c = this.chart, on = this.view.sheet;
    if (!c) return;
    if (!hasAxes(c.kind)) { this.host.flash('This type of chart has no axes.'); return; }
    const f = (p: 'x' | 'y' | 'y2', label: string): Field[] => [
      { name: `${p}min`, label: `${label}: minimum`, value: c[p]?.min?.toString() ?? '', placeholder: 'auto' },
      { name: `${p}max`, label: `${label}: maximum`, value: c[p]?.max?.toString() ?? '', placeholder: 'auto' },
      { name: `${p}step`, label: `${label}: gap between labels`, value: c[p]?.step?.toString() ?? '', placeholder: 'auto' },
      { name: `${p}fmt`, label: `${label}: number format`, value: c[p]?.numFmt ?? '', placeholder: 'as the cells show (or 0.00, 0.0E+00…)' },
      { name: `${p}log`, label: `${label}: log scale`, value: String(!!c[p]?.log), type: 'checkbox' },
      { name: `${p}grid`, label: `${label}: grid lines`, value: String(p === 'y' ? c.y.grid !== false : !!c[p]?.grid), type: 'checkbox' },
      { name: `${p}rev`, label: `${label}: values in reverse order`, value: String(!!c[p]?.reverse), type: 'checkbox' },
    ];
    const numeric = isXY(c.kind);
    const second = c.kind === 'combo' && c.series.some(onSecondAxis), axes = c.series.map(onSecondAxis);
    /** Whether each series is still on the axis it had: by its place (its values may have moved), or by its values (it may be in another place; the second of two with the same values is the second still). One taken out has none. */
    const asBefore = (x: Chart): boolean => {
      if (x.kind !== 'combo') return true;
      const now = new Map<string, number[]>(), used = new Map<string, number>();
      x.series.forEach((s, i) => { const at = now.get(s.y); if (at) at.push(i); else now.set(s.y, [i]); });
      const moved = c.series.map(({ y }) => { const n = used.get(y) ?? 0; used.set(y, n + 1); return now.get(y)?.[n] ?? -1; });
      const at = moved.every((i) => i >= 0) ? moved : axes.map((_, i) => i);
      return axes.every((on2, i) => !!x.series[at[i]] && onSecondAxis(x.series[at[i]], at[i]) === on2);
    };
    const got = await ask('Axes', [...(numeric || c.kind === 'bar' ? f('x', 'Horizontal') : []), ...(c.kind !== 'bar' ? f('y', 'Vertical') : []), ...(second ? f('y2', 'Second vertical (right)') : [])], { ok: 'Apply', note: 'Leave a box empty for the automatic value.' });
    if (!got || !this.still(c, on, 'Axes', (x) => [x.kind, x.x, x.y, x.y2, asBefore(x)])) return;
    const read = (p: 'x' | 'y' | 'y2', a: ChartAxis): ChartAxis => (got[`${p}min`] === undefined ? a : clean({
      ...a, min: num(got[`${p}min`]), max: num(got[`${p}max`]), step: num(got[`${p}step`]), numFmt: got[`${p}fmt`].trim() || undefined,
      log: got[`${p}log`] === 'true' || undefined, grid: got[`${p}grid`] === 'true', reverse: got[`${p}rev`] === 'true' || undefined,
    }));
    this.patch((x) => clean({ ...x, x: read('x', x.x), y: read('y', x.y), ...(second ? { y2: read('y2', x.y2 ?? {}) } : {}) }), 'Axes');
  }

  async addSeries(): Promise<void> {
    const c = this.chart, on = this.view.sheet;
    if (!c) return;
    const last = c.series[c.series.length - 1];
    const got = await ask('Add Series', [
      { name: 'name', label: 'Name', value: '', help: SERIES_NAME_TIP },
      { name: 'y', label: 'Values', value: '', placeholder: 'C2:C10' },
      { name: 'x', label: isXY(c.kind) ? 'X values' : 'Category labels', value: last?.x ?? '', placeholder: 'A2:A10' },
      ...(c.kind === 'bubble' ? [{ name: 'size', label: 'Bubble sizes', value: '', placeholder: 'D2:D10' }] : []),
    ], { ok: 'Add', note: 'Type ranges such as C2:C10, or Sheet2!C2:C10 for another sheet.' });
    if (!got || !got.y.trim() || !this.still(c, on, 'Add Series', (x) => x.kind)) return;
    const y = this.asRef(got.y)!;
    const s: Series = clean({ y, x: this.asRef(got.x), size: this.asRef(got.size), ...this.seriesName(got.name) });
    this.patch((x) => ({ ...x, series: [...x.series, s], legend: x.legend === 'none' ? 'right' : x.legend }), 'Add Series');
  }

  /**
   * A series name typed (Add Series, the panel's Name): a cell when written as a reference (=B2,
   * $B$2, Sheet2!B2), anything else as text (a leading = that is no cell stays text), so CO2 or H2
   * typed bare stays the name even when that cell is filled (SERIES_NAME_TIP).
   */
  private seriesName(typed: string): Pick<Series, 'name' | 'nameText'> {
    const t = typed.trim();
    const asRef = t.startsWith('=') || t.includes('$') || t.includes('!');
    const isCell = asRef && seriesNameIsCell(typed, (r, col) => seriesCellFilled(this.sheet, r, col), (n) => this.view.wb!.sheets.some((sh) => sh.name.toLowerCase() === n.toLowerCase()));
    return { name: isCell ? this.asRef(typed) : t || undefined, nameText: !isCell && t.startsWith('=') ? true : undefined };
  }

  toggleLabels(): void {
    const c = this.chart;
    if (!c) return;
    const on = !c.series.every((s) => s.labels);
    this.patch((x) => ({ ...x, series: x.series.map((s) => clean({ ...s, labels: on || undefined })) }), 'Data Labels');
  }

  /** The chart as shapes in points, and a bitmap of it, at fewer dots per inch than asked for where the bitmap would be larger than a browser can draw. */
  private pictureOf(c: Chart, asked = 300, data = this.dataOf(c)): { items: ReturnType<typeof chartItems>; canvas: HTMLCanvasElement; dpi: number } {
    const dpi = 72 * bitmapScale(c.w * 0.75, c.h * 0.75, asked, EXPORT_MAX_SIDE, EXPORT_MAX_PIXELS);
    return { items: chartItems(c, data), canvas: chartCanvas(c, data, dpi / 96), dpi };
  }

  async copyPicture(): Promise<void> {
    const c = this.chart;
    if (!c) return;
    const p = this.pictureOf(c), fewer = p.dpi < 299 ? ` At ${Math.round(p.dpi)} dpi, the most for a chart this big.` : '';
    this.host.flash(await copyPictureItems(p.items, { x1: 0, y1: 0, x2: c.w * 0.75, y2: c.h * 0.75 }, p.canvas, p.dpi, 'Save as Picture').then((m) => m + fewer).catch((e: unknown) => `Could not copy: ${String(e)}`));
  }

  async copySvg(): Promise<void> {
    const c = this.chart;
    if (!c) return;
    const data = this.dataOf(c);
    this.host.flash(await copySvg(itemsToSvg(chartItems(c, data), { x1: 0, y1: 0, x2: c.w * 0.75, y2: c.h * 0.75 }), 'Save as Picture').catch((e: unknown) => `Could not copy: ${String(e)}`));
  }

  async savePicture(): Promise<void> {
    const c = this.chart;
    if (!c) return;
    // (its numbers as they are now: another workbook may be showing once both windows are answered)
    const numbers = this.dataOf(c);
    const got = await ask('Save Chart as Picture', [
      { name: 'format', label: 'Format', value: 'png', options: [
        { value: 'png', label: 'PNG (Word, journals, web)' },
        { value: 'svg', label: 'SVG (stays sharp: Illustrator, Inkscape)' },
      ] },
      { name: 'dpi', label: 'Resolution (PNG)', value: '300', type: 'number', unit: 'dpi' },
    ], { ok: 'Save…', note: `The chart is ${inchesShown(c.w / 96)} × ${inchesText(c.h / 96)}; resize it on the sheet to change that.` });
    if (!got) return;
    const svg = got.format === 'svg';
    const type = svg ? SVG : PICTURE;
    const name = `${fitStem(safeFilename((plainTitle(c.title) || 'Chart').replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'Chart'), `.${type.extension}`)}.${type.extension}`;
    // (made before the file is asked for: a browser empties the file as it is chosen, and a picture that can't be made would leave it so)
    const asked = Math.max(72, Math.min(1200, Number(got.dpi) || 300));
    let data: string | Uint8Array, dpi = asked;
    try {
      const p = svg ? null : this.pictureOf(c, asked, numbers);
      if (p) dpi = p.dpi;
      data = !p ? itemsToSvg(chartItems(c, numbers), { x1: 0, y1: 0, x2: c.w * 0.75, y2: c.h * 0.75 }) : pngWithDpi(new Uint8Array(await (await canvasPng(p.canvas)).arrayBuffer()), p.dpi);
    } catch (e) { this.host.flash(`The picture could not be made: ${e instanceof Error ? e.message : String(e)}`); return; }
    await saveCopy(name, type, async (where) => {
      await writeFile(where.ref, where.name, data, type);
      this.host.flash(`Saved ${where.name}${dpi < asked - 1 ? ` at ${Math.round(dpi)} dpi (the most for a chart this big)` : ''}.`);
    }, (e) => { throw e; });
  }

  /** Put SLOPE, INTERCEPT and RSQ formulas for a series' straight line into cells, so they follow the data. */
  async fitToCells(i: number): Promise<void> {
    const c = this.chart;
    const wb = this.view.wb;
    const sheet = this.view.sheet;
    if (!c || !wb || !sheet) return;
    const s = c.series[i];
    if (unionParts(s.y) || unionParts(s.x)) { this.host.flash('Fitted Line in Cells needs the series\' values and labels each in one block of cells.'); return; }
    const yr = readRef(wb, s.y, sheet);
    const xr = s.x ? readRef(wb, s.x, sheet) : null;
    if (!yr) return;
    const at = { r: Math.min(yr.range.r2 + 2, MAX_ROWS - 4), c: Math.min(xr && xr.sheet === yr.sheet ? xr.range.c1 : yr.range.c1, MAX_COLS - 2) };
    // as in Excel, the chart leaves out hidden rows and columns (unless it shows them) but SLOPE and the others don't
    const hidden = (b: { sheet: Sheet; range: Range } | null): boolean => !!b && ([...b.sheet.hiddenRows.keys()].some((r) => r >= b.range.r1 && r <= b.range.r2) || [...b.sheet.hiddenCols.keys()].some((k) => k >= b.range.c1 && k <= b.range.c2));
    const hiddenNote = !c.showHidden && (hidden(yr) || hidden(xr)) ? ' Rows and columns that are hidden are counted too, as in Excel, though the chart leaves them out.' : '';
    const got = await ask('Fitted Line in Cells', [{ name: 'at', label: 'Top-left cell', value: `${colName(at.c)}${at.r + 1}` }], {
      ok: 'Insert into Cells',
      note: 'Writes Slope, Intercept and R² with formulas (SLOPE, INTERCEPT, RSQ) that follow the data, and the standard error of y (STEYX).' + hiddenNote,
    });
    const ref = got ? parseCellRef(got.at.trim()) : null;
    const still = (): boolean => this.still(c, sheet, 'Fitted Line in Cells', (x) => [x.series[i]?.x, x.series[i]?.y]);
    if (!ref || !still()) return;
    const plain = (t: string | undefined) => (t ?? '').replace(/^=/, '');
    const yref = plain(s.y), xs = plain(s.x);
    if (!xs) return;
    const rows: [string, string][] = [
      ['Slope', `=SLOPE(${yref},${xs})`],
      ['Intercept', `=INTERCEPT(${yref},${xs})`],
      ['R²', `=RSQ(${yref},${xs})`],
      ['Standard error of y', `=STEYX(${yref},${xs})`],
    ];
    const range: Range = { r1: ref.row, c1: ref.col, r2: ref.row + rows.length - 1, c2: ref.col + 1 };
    if (!fitsOnSheet(range)) {
      this.host.flash('The fitted line cells do not fit there: choose a cell further up or to the left.', 6000);
      return;
    }
    // (looked at again after the question: the sheet may change while it is open)
    // (a What-If data table's results are worked out by it, not typed: writing over them would stop them)
    const blocked = (): string | null => { const way = inTheWay(sheet, range); return way && inTheWayText(way, 'The fitted line cells'); };
    const no = blocked();
    if (no) { this.host.flash(no, 6000); return; }
    // which cells hold something, and what, so a question answered while more cells filled or one changed (as by typing or a background refresh) is asked again
    const filled = (): string => {
      const out: string[] = [];
      for (let r = range.r1; r <= range.r2; r++) {
        for (let col = range.c1; col <= range.c2; col++) {
          const cell = sheet.cell(r, col);
          if (cellHoldsContent(cell) || sheet.spillOwner.has(keyOf(r, col)) || sheet.defAt(r, col)) out.push(`${r},${col} ${shortText(contentOf(cell))}`);
        }
      }
      return out.join(' ');
    };
    // (typing still open goes in first: what the question is about is judged with it)
    this.view.commitEdit();
    for (let agreed = ''; filled() && filled() !== agreed;) {
      agreed = filled();
      const ok = await ask('Replace the cells?', [], {
        ok: 'Replace',
        note: `The fitted line cells (${rangeName(range)}) would overwrite existing cell data. Replace it?`,
      });
      if (ok) this.view.commitEdit();
      if (!ok || !still()) return;
      const now = blocked();
      if (now) { this.host.flash(now, 6000); return; }
    }
    if (this.host.edit('Fitted Line in Cells', (sh) => rows.forEach(([label, f], k) => { sh.setInput(ref.row + k, ref.col, label); sh.setInput(ref.row + k, ref.col + 1, f); })) === false) return;
    this.view.pickChart(null);
    this.view.select(range);
  }

  /** Delete, and the right-click menu's chart items; the lists they open go where the menu is. */
  menuItems(x: number, y: number): MenuItem[] {
    const c = this.chart;
    if (!c) return [];
    return [
      ['Change Chart Type ▸', () => this.typeMenu(x, y)],
      ['Fit Line ▸', () => this.fitMenu(x, y), FITTED.has(c.kind)],
      ['Titles…', () => void this.titles()],
      ['Axes…', () => void this.axes(), hasAxes(c.kind)],
      ['Legend ▸', () => this.legendMenu(x, y)],
      ['Colors ▸', () => this.paletteMenu(x, y)],
      ['Error Bars ▸', () => this.errorsMenu(x, y), FITTED.has(c.kind)],
      ['Add Series…', () => void this.addSeries()],
      [`${c.series.every((s) => s.labels) ? '✓ ' : ''}Data Labels`, () => this.toggleLabels()],
      null,
      ['Copy as Picture', () => void this.copyPicture()],
      ['Copy as SVG', () => void this.copySvg()],
      ['Save as Picture…', () => void this.savePicture()],
      null,
      ['Bring to Front', () => this.restack(1), !this.target && this.sheet.charts.length > 1],
      ['Send to Back', () => this.restack(-1), !this.target && this.sheet.charts.length > 1],
      ['All Settings…', () => this.focusPanel()],
      // a chart on a slide or in a document has its alt text on its picture
      ...(this.target ? [] : [['Alt Text…', () => void this.altText()] as MenuItem]),
      ['Delete Chart', () => this.deleteChart()],
    ];
  }

  /** Alt Text… for the chart picked on the sheet. */
  async altText(): Promise<boolean> {
    const c = this.chart, on = this.view.sheet;
    if (!c) return false;
    const got = await askAltText(plainTitle(c.title) ? `"${plainTitle(c.title)}"` : 'chart', c.alt);
    if (got === null || !this.still(c, on, 'Alt Text')) return false;
    this.change({ ...this.chart!, alt: got || undefined }, 'Alt Text');
    return true;
  }

  contextMenu(x: number, y: number): void {
    popupMenu(x, y, this.menuItems(x, y));
  }

  private restack(dir: 1 | -1): void {
    const c = this.chart;
    if (!c) return;
    this.host.edit(dir > 0 ? 'Bring to Front' : 'Send to Back', (s) => {
      const rest = s.charts.filter((x) => x.id !== c.id);
      s.setCharts(dir > 0 ? [...rest, c] : [c, ...rest]);
    });
  }

  focusPanel(): void {
    this.host.openPanel?.();
    document.querySelector<HTMLElement>('#cell-body input, #cell-body select')?.focus();
  }

  // ---------------------------------------------------------------- the side panel

  /** Every setting of the picked chart, each changeable by hand. */
  panel(c: Chart): HTMLElement[] {
    const out: HTMLElement[] = [];
    const head = (t: string) => Object.assign(document.createElement('h4'), { textContent: t, className: 'cp-head' });
    const note = (t: string, cls = 'muted small') => Object.assign(document.createElement('p'), { textContent: t, className: cls });
    out.push(withInfo(head('Chart'), this.ownData ? 'Everything here can be changed; a blank box means automatic. Series take ranges of the data, such as B2:B5.' : 'Drag the chart to move it and its corners to resize it. Everything here can be changed; a blank box means automatic.'));
    out.push(row('Type', select(KINDS.map((k) => [k, CHART_NAMES[k]]), c.kind, (v) => this.setKind(v as ChartKind))));
    out.push(row('Title', text(c.title ?? '', (v) => this.patch((x) => clean({ ...x, title: v || undefined }), 'Chart Title'), 'none')));
    out.push(row('Legend', select([['right', 'Right'], ['bottom', 'Bottom'], ['top', 'Top'], ['none', 'None']], c.legend, (v) => this.patch((x) => ({ ...x, legend: v as Chart['legend'] }), 'Legend'))));
    out.push(row('Colors', select([...(c.themePalette && !c.palette ? [['theme', "The file's theme"]] : []), ...Object.entries(CHART_PALETTES).map(([k, p]) => [k, p.name])] as [string, string][], c.palette ?? (c.themePalette ? 'theme' : 'office'), (v) => v !== 'theme' && this.patch((x) => withPalette(x, v), 'Chart Colors'))));
    if (canStack(c.kind)) {
      // (as the chart menu's choices: 100% off leaves the chart stacked, stackedChoice)
      out.push(row('Stacked', check(!!c.stacked, (v) => this.patch((x) => withStacking(x, v, !!x.percent), 'Stacked'))));
      // (each category's stack as shares of its whole, as Excel's 100% stacked charts)
      out.push(row('100% Stacked', check(!!c.stacked && !!c.percent, (v) => this.patch((x) => withStacking(x, v || !!x.stacked, v), '100% Stacked'))));
    }
    if (c.kind === 'pie') {
      const hole = doughnutHole(c), setHole = (v: number | undefined) => this.patch((x) => clean({ ...x, hole: v }), 'Doughnut');
      out.push(row('Doughnut', check(hole !== undefined, (v) => setHole(v ? DOUGHNUT_HOLE : undefined))));
      // (past a whole turn, and turned the other way, it is the same angle from 0 to 359)
      const turnTo = (v = 0): false | void => {
        const firstSlice = sliceAngle(((v % 360) + 360) % 360) || undefined;
        return firstSlice === this.chart?.firstSlice ? false : this.patch((x) => clean({ ...x, firstSlice }), 'Angle of First Slice');
      };
      out.push(row('Angle of First Slice', numberBox(sliceAngle(c.firstSlice), turnTo, '0', '°')));
      if (hole !== undefined) out.push(row('Doughnut Hole Size', numberBox(hole, (v) => setHole(holeSize(v ?? DOUGHNUT_HOLE)), String(DOUGHNUT_HOLE), '%', 1)));
    }
    if (c.kind === 'radar') out.push(row('Filled', check(!!c.filled, (v) => this.patch((x) => clean({ ...x, filled: v || undefined }), 'Filled Radar'), 'Shapes filled in')));
    if (c.kind === 'histogram') {
      const b = c.bins ?? {};
      const setB = (q: Partial<Bins>) => this.patch((x) => { const bins = clean({ ...x.bins, ...q }); return clean({ ...x, bins: Object.keys(bins).length ? bins : undefined }); }, 'Bins');
      const widthRow = row('Bin width', numberBox(b.width, (v) => setB({ width: v && v > 0 ? v : undefined }), 'auto'));
      addInfo(widthRow.firstElementChild, 'Each bin holds the numbers above its start, up to and including its end.');
      out.push(widthRow);
      out.push(row('Or bins', numberBox(b.count, (v) => setB({ count: v && v >= 1 ? Math.round(v) : undefined }), 'auto', 'of them')));
      out.push(row('Overflow', numberBox(b.overflow, (v) => setB({ overflow: v }), 'none', 'and above in one bin')));
      out.push(row('Underflow', numberBox(b.underflow, (v) => setB({ underflow: v }), 'none', 'and below in one bin')));
      const h = histogram(this.dataOf(c)[0]?.ys ?? [], b);
      if (h.width) out.push(note(`Bins ${Number(h.width.toPrecision(4))} wide${h.widened ? ' (widened so the data fits in 1000 bins)' : b.width || b.count ? '' : ' (chosen by Scott\'s rule, as Excel does)'}.`));
    }
    if (c.kind === 'box') {
      const o = c.boxes ?? {};
      const setO = (q: Partial<BoxOptions>) => this.patch((x) => { const boxes = clean({ ...x.boxes, ...q }); return clean({ ...x, boxes: Object.keys(boxes).length ? boxes : undefined }); }, 'Box Options');
      out.push(row('Mean', check(o.mean !== false, (v) => setO({ mean: v ? undefined : false }), 'Cross'), check(!!o.meanLine, (v) => setO({ meanLine: v || undefined }), 'Line joining them')));
      out.push(row('Points', check(o.outliers !== false, (v) => setO({ outliers: v ? undefined : false }), 'Outliers'), check(!!o.points, (v) => setO({ points: v || undefined }), 'All the others')));
      out.push(row('Quartiles', select([['exclusive', 'Exclusive median (Excel\'s default)'], ['inclusive', 'Inclusive median']], o.quartiles ?? 'exclusive', (v) => setO({ quartiles: v === 'inclusive' ? 'inclusive' : undefined }))));
    }
    out.push(row('Font', text(c.font ?? '', (v) => this.patch((x) => clean({ ...x, font: v || undefined }), 'Chart Font'), 'Arial')));
    out.push(row('Font size', numberBox(c.fontSize, (v) => this.patch((x) => clean({ ...x, fontSize: v, titleSize: undefined }), 'Chart Font Size'), '12', 'px', 1)));
    if (!this.ownData) out.push(row('Size', numberBox(c.w, (v) => v && this.patch((x) => ({ ...x, w: Math.max(80, v) }), 'Resize Chart'), '', '×'), numberBox(c.h, (v) => v && this.patch((x) => ({ ...x, h: Math.max(80, v) }), 'Resize Chart'), '', 'px')));
    out.push(row('Background', colour(c.background && c.background !== 'none' ? c.background : '#ffffff', (v) => this.patch((x) => ({ ...x, background: v === '#ffffff' ? undefined : v }), 'Chart Background')),
      check(c.background === 'none', (v) => this.patch((x) => clean({ ...x, background: v ? 'none' : undefined }), 'Chart Background'), 'No Fill (transparent)')));
    out.push(row('Border', check(c.border !== false, (v) => this.patch((x) => clean({ ...x, border: v ? undefined : false }), 'Chart Border'))));
    if (!this.ownData) out.push(row('Hidden rows', check(!!c.showHidden, (v) => this.patch((x) => clean({ ...x, showHidden: v || undefined }), 'Chart Hidden Rows'), 'Chart them too (off: a filtered table charts what shows)')));

    // treemaps and decomposition trees open up by clicks on the chart once it is selected
    const textOf = c.path?.length ? labelTexts(this.dataOf(c)) : null;
    const opened = textOf ? c.path!.map((v, level) => textOf(level, v)).join(' › ') : '';
    if (c.kind === 'treemap') {
      const drilled = row('Drilled into', note(opened || 'The whole', 'cp-value'), opened ? button('Drill Up', () => this.patch((x) => clean({ ...x, path: undefined }), 'Drill Up')) : null);
      addInfo(drilled.firstElementChild, 'Click a chart box to drill down, and click a breadcrumb step above to drill back up.');
      out.push(drilled);
    } else if (c.kind === 'decomp') {
      const expanded = row('Expanded', note(opened || 'The first level only', 'cp-value'), opened ? button('Collapse', () => this.patch((x) => clean({ ...x, path: undefined }), 'Collapse Tree')) : null);
      addInfo(expanded.firstElementChild, 'Click a node of the chart to split it by the next level, and click it again to close it.');
      out.push(expanded);
    }

    // charts of levels have no axes, and their series are the levels
    const levels = hasLevels(c.kind);
    if (hasAxes(c.kind)) {
      const axis = (p: 'x' | 'y' | 'y2', name: string) => {
        const a = c[p] ?? {};
        const set = (q: Partial<ChartAxis>, label = 'Axis') => this.patch((x) => ({ ...x, [p]: clean({ ...x[p], ...q }) }), label);
        out.push(head(name));
        out.push(row('Title', text(a.title ?? '', (v) => set({ title: v || undefined }, 'Axis Title'), 'none')));
        const numeric = p === 'x' ? isXY(c.kind) || c.kind === 'bar' : c.kind !== 'bar';
        if (numeric) {
          out.push(row('From', numberBox(a.min, (v) => set({ min: v }), 'auto'), numberBox(a.max, (v) => set({ max: v }), 'auto', 'to')));
          out.push(row('Label every', numberBox(a.step, (v) => set({ step: v }), 'auto')));
          out.push(row('Numbers', text(a.numFmt ?? '', (v) => set({ numFmt: v || undefined }), 'As the cells show')));
          if (c.kind !== 'radar') out.push(row('Log scale', check(!!a.log, (v) => set({ log: v || undefined }))));
        }
        // (the labels of a category axis: dates, percentages, TRUE as the cells show them unless a format is given here)
        else if (c.kind !== 'histogram') out.push(row('Numbers', text(a.numFmt ?? '', (v) => set({ numFmt: v || undefined }), 'As the cells show')));
        out.push(row('Grid lines', check(p === 'y' ? a.grid !== false : !!a.grid, (v) => set({ grid: v }))));
        if (c.kind !== 'radar') out.push(row('Reverse', check(!!a.reverse, (v) => set({ reverse: v || undefined }))));
        // (the category axis of a chart whose categories have outer levels: Excel's Format Axis ▸ Multi-level Category Labels)
        if (p === (c.kind === 'bar' ? 'y' : 'x') && showsLevels(c.kind) && c.series.some((s) => s.xLevels && s.xLevels !== s.x)) {
          out.push(row('Multi-level Category Labels', check(!c.oneLevel, (v) => this.patch((x) => clean({ ...x, oneLevel: v ? undefined : true }), 'Multi-level Category Labels'))));
        }
      };
      if (c.kind !== 'radar') axis('x', c.kind === 'bar' ? 'Horizontal (Value) Axis' : 'Horizontal axis');
      axis('y', c.kind === 'bar' ? 'Vertical (Category) Axis' : c.kind === 'radar' ? 'Values (along the spokes)' : 'Vertical axis');
      if (c.kind === 'combo' && c.series.some((s, i) => onSecondAxis(s, i))) axis('y2', 'Second vertical axis (right)');
    }

    const data = this.dataOf(c);
    // (fitted to what the chart draws: on a 100% stacked chart, the shares, drawChart)
    const fits = chartFits(c, percentStacked(c) ? percentData(data) : data);
    c.series.forEach((s, i) => {
      out.push(head(`${levels ? 'Level' : 'Series'} ${i + 1}: ${data[i]?.name ?? ''}`));
      const nameRow = row('Name', text(s.name ?? '', (v) => this.patchSeries(i, this.seriesName(v), 'Series Name'), `Series ${i + 1}`));
      addInfo(nameRow.firstElementChild, SERIES_NAME_TIP);
      out.push(nameRow);
      out.push(row(levels ? 'Weights' : 'Values', text(s.y, (v) => v && this.patchSeries(i, { y: this.asRef(v)! }, 'Series Values'), '', true)));
      if ((c.kind !== 'pie' || i === 0) && c.kind !== 'histogram') out.push(row(isXY(c.kind) ? 'X values' : levels ? 'Categories' : 'Labels', text(s.x ?? '', (v) => this.patchSeries(i, { x: this.asRef(v) }, 'Series X Values'), c.kind === 'box' ? 'one box' : '1, 2, 3…', true)));
      if (levels) {
        if (c.series.length > 1) out.push(row('', button('Remove Level', () => this.patch((x) => ({ ...x, series: x.series.filter((_, j) => j !== i) }), 'Remove Level'))));
        return;
      }
      if (c.kind === 'bubble') out.push(row('Sizes', text(s.size ?? '', (v) => this.patchSeries(i, { size: this.asRef(v) }, 'Bubble Sizes'), 'all the same', true)));
      if (c.kind === 'combo') {
        out.push(row('Drawn as', select([['column', 'Columns'], ['line', 'A line']], comboAs(s, i), (v) => this.patchSeries(i, { as: v === (i === 0 ? 'column' : 'line') ? undefined : v as 'column' | 'line' }, 'Series Drawn as')),
          check(onSecondAxis(s, i), (v) => this.patchSeries(i, { secondary: v === i > 0 ? undefined : v }, 'Second Axis'), 'Second axis')));
      }
      if (c.kind !== 'pie') {
        out.push(row('Color', colour(data[i]?.color ?? '#4472c4', (v) => this.patchSeries(i, { color: v }, 'Series Color')),
          s.color ? button('Auto', () => this.patchSeries(i, { color: undefined }, 'Series Color')) : null));
      }
      const lineLike = c.kind === 'scatter' || c.kind === 'line' || (c.kind === 'radar' && !c.filled) || (c.kind === 'combo' && comboAs(s, i) === 'line');
      if (lineLike) {
        const joined = c.kind !== 'scatter';
        if (c.kind === 'scatter') out.push(row('Sticks', check(!!s.sticks, (v) => this.patchSeries(i, { sticks: v || undefined, ...(v ? { errors: undefined } : {}) }, 'Sticks'), 'Peaks drawn from zero, as a mass spectrum')));
        out.push(row('Markers', select([...MARKERS, 'none'].map((m) => [m, m[0].toUpperCase() + m.slice(1)]), s.marker ?? (c.kind === 'scatter' && !s.sticks ? 'circle' : 'none'), (v) => this.patchSeries(i, { marker: v as MarkerShape }, 'Markers')),
          numberBox(s.markerSize, (v) => this.patchSeries(i, { markerSize: v !== undefined ? Math.max(0, v) : undefined }, 'Marker Size'), '7', 'px', 0)));
        out.push(row('Line', check(joined ? s.line !== false : !!s.line, (v) => this.patchSeries(i, { line: joined ? (v ? undefined : false) : v || undefined }, 'Series Line')),
          c.kind !== 'radar' ? check(!!s.smooth, (v) => this.patchSeries(i, { smooth: v || undefined }, 'Smooth Line'), 'Smooth') : null));
        out.push(row('Line style', select([['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']], s.dash ?? 'solid', (v) => this.patchSeries(i, { dash: v === 'solid' ? undefined : (v as 'dash') }, 'Line Style')),
          numberBox(s.lineWidth, (v) => this.patchSeries(i, { lineWidth: v !== undefined ? Math.max(0, v) : undefined }, 'Line Width'), '2', 'px', 0)));
      }
      const remove = () => row('', button('Remove Series', () => this.patch((x) => ({ ...x, series: x.series.filter((_, j) => j !== i) }), 'Remove Series')));
      if (c.kind === 'pie') {
        // (Excel's Format Data Labels ▸ Label Contains: with neither, no labels)
        const has = { value: !!s.labels && !!s.pieLabels, pct: !!s.labels && s.pieLabels !== 'value' };
        const hold = (q: Partial<typeof has>) => { const h = { ...has, ...q }; this.patchSeries(i, { labels: h.value || h.pct || undefined, pieLabels: !h.value ? undefined : h.pct ? 'both' : 'value' }, 'Data Labels'); };
        out.push(row('Label Contains', check(has.value, (v) => hold({ value: v }), 'Value'), check(has.pct, (v) => hold({ pct: v }), 'Percentage')));
      } else if (c.kind !== 'box') out.push(row('Values shown', check(!!s.labels, (v) => this.patchSeries(i, { labels: v || undefined }, 'Data Labels')),
        c.kind === 'scatter' ? check(!!s.labelX, (v) => this.patchSeries(i, { labelX: v || undefined, ...(v ? { labels: true } : {}) }, 'Data Labels'), 'Show x (m/z)') : null));
      if (s.labels && c.kind !== 'box' && c.kind !== 'histogram') out.push(row('Label Number Format', text(s.labelFmt ?? '', (v) => this.patchSeries(i, { labelFmt: v || undefined }, 'Data Labels'), 'Linked to Source')));
      if (!FITTED.has(c.kind)) { if (c.series.length > 1 && (c.kind !== 'pie' || doughnutHole(c) !== undefined)) out.push(remove()); return; }
      // error bars
      const e = s.errors;
      if (!s.sticks) out.push(row('Error bars', select([['', 'None'], ['fixed', 'Fixed amount'], ['percent', 'Percentage'], ['stdev', 'Standard deviations'], ['cells', 'From cells']], e?.kind ?? '', (v) => this.patchSeries(i, { errors: v ? withDir({ kind: v as ErrorBars['kind'], value: v === 'percent' ? 5 : 1 }, e) : undefined }, 'Error Bars'))));
      // Excel's Direction: both ways, or up (Plus) or down (Minus) only
      if (e) out.push(row('Direction', select([['', 'Both'], ['minus', 'Minus'], ['plus', 'Plus']], e.dir ?? '', (v) => this.patchSeries(i, { errors: clean({ ...e, dir: (v || undefined) as ErrorBars['dir'] }) }, 'Error Bars'))));
      if (e && e.kind !== 'cells') out.push(row(e.kind === 'percent' ? 'Percent' : e.kind === 'stdev' ? 'How many' : 'Amount', numberBox(e.value, (v) => this.patchSeries(i, { errors: { ...e, value: v } }, 'Error Bars'), '1', '', 0)));
      if (e?.kind === 'cells') {
        out.push(row('Plus', text(e.plus ?? '', (v) => this.patchSeries(i, { errors: clean({ ...e, plus: this.asRef(v) }) }, 'Error Bars'), 'D2:D9', true)));
        out.push(row('Minus', text(e.minus ?? '', (v) => this.patchSeries(i, { errors: clean({ ...e, minus: this.asRef(v) }) }, 'Error Bars'), 'same as plus', true)));
      }
      // fitted line
      const f = s.fit;
      const setFit = (q: Partial<SeriesFit> | null) => this.patchSeries(i, { fit: q === null ? undefined : clean({ kind: 'linear', showEq: true, showR2: true, ...f, ...q } as SeriesFit) }, 'Fitted Line');
      const how: Partial<Record<FitKind, string>> = {
        order1: 'Fitted as ln y against x. k is in the reciprocal of the x units (s⁻¹ for seconds).',
        order2: 'Fitted as 1/y against x. k is in 1/(concentration × time) of your units.',
        arrhenius: 'Fitted as ln k against 1/T. A has the units of k.',
        eyring: 'Fitted as ln(k/T) against 1/T. For ΔS‡ to be right, k must be in s⁻¹ (first order) or M⁻¹ s⁻¹.',
        hammett: 'Plot log(kX/kH), or log(KX/KH), against σ; the slope is ρ. =SIGMA("NO2", "para") gives σ values.',
      };
      const fitRow = row('Fitted line', select([['', 'None'], ...[...FITS, ...CHEM_FITS].map((k) => [k, FIT_NAMES[k]] as [string, string])], f?.kind ?? '', (v) => setFit(v ? ofKind(f ?? {}, v as FitKind) : null)));
      if (f && how[f.kind]) addInfo(fitRow.firstElementChild, how[f.kind]);
      out.push(fitRow);
      if (f) {
        out.push(row('Show', check(!!f.showEq, (v) => setFit({ showEq: v }), 'Equation'), check(!!f.showR2, (v) => setFit({ showR2: v }), 'R²')));
        if (f.kind === 'linear' || f.kind.startsWith('poly') || fromAbove(f.kind) || f.kind === 'hammett') out.push(row(fromAbove(f.kind) ? 'Value at x = 0' : 'Crosses y at', numberBox(f.intercept, (v) => {
          if (v !== undefined && v <= 0 && fromAbove(f.kind)) { this.host.flash('The value at x = 0 must be more than 0 for this fit, whose curve never reaches 0.', 6000); return false; }
          setFit({ intercept: v });
          return true;
        }, 'fitted')));
        if (isTemperatureFit(f.kind)) out.push(row('x is in', select([['K', 'kelvin (K)'], ['C', 'degrees Celsius (°C)']], f.celsius ? 'C' : 'K', (v) => setFit({ celsius: v === 'C' || undefined }))),
          row('Energies in', select([['', `As in Settings (${fitEnergyUnit()})`], ['kJ/mol', 'kJ/mol'], ['kcal/mol', 'kcal/mol']], isEnergyUnit(f.energy) ? f.energy : '', (v) => setFit({ energy: isEnergyUnit(v) ? v : undefined }))));
        out.push(row('Extend', numberBox(f.backward, (v) => setFit({ backward: v }), '0', 'back', 0), numberBox(f.forward, (v) => setFit({ forward: v }), '0', 'forward', 0)));
        out.push(row('Color', colour(f.color ?? f.themeColor ?? data[i]?.color ?? '#4472c4', (v) => setFit({ color: v })), f.color || f.scheme ? button('Auto', () => setFit({ color: undefined, scheme: undefined, themeColor: undefined })) : null));
        out.push(row('Legend', check(f.legend !== false, (v) => setFit({ legend: v ? undefined : false }), 'List it')));
        if (f.labelAt) out.push(row('Equation', button('Reset Position', () => setFit({ labelAt: undefined }))));
        const fit = fits[i];
        if (fit) {
          const box = document.createElement('div');
          box.className = 'cp-fit';
          box.append(note(`${fitEquation(fit, 6)}`, 'cp-value'), ...fitResults(fit, 5, fitEnergyUnit(f.energy)).map((l) => note(l, 'cp-value')), note(`${r2Text(fit, 5)}   (n = ${fit.n})`, 'cp-value'));
          if (fit.kind === 'linear') box.append(note(`Slope ${fitNumber(fit.coef[1], 6)}, intercept ${fitNumber(fit.coef[0], 6)}`, 'muted small'));
          const btns = document.createElement('div');
          btns.className = 'cp-buttons';
          btns.append(button('Copy Equation', () => void navigator.clipboard?.writeText([fitEquation(fit, 6), ...fitResults(fit, 6, fitEnergyUnit(f.energy)), r2Text(fit, 5)].join('\n')).then(() => this.host.flash('Copied the equation.'), () => this.host.flash('This browser would not copy.'))));
          if (fit.kind === 'linear' && f.intercept === undefined && s.x && c.kind === 'scatter' && !this.target) btns.append(button('Insert into Cells…', () => void this.fitToCells(i)));
          box.append(btns);
          out.push(box);
        } else out.push(note(data[i]?.words
          ? 'No line: the x values are text, not numbers.'
          : fromAbove(f.kind) && f.intercept !== undefined && !(f.intercept > 0)
          ? 'No line: this fit never reaches 0, so its value at x = 0 must be more than 0.'
          : isChemFit(f.kind)
          ? 'Not enough valid points to fit (rate fits need y > 0; Arrhenius and Eyring need k > 0 and T above absolute zero).'
          : 'Too few usable points to fit (log and power fits need x > 0; exponential and power fits need y > 0).', 'cp-error'));
      }
      if (c.series.length > 1) out.push(remove());
    });
    out.push(rowOf(button('Add Series…', () => void this.addSeries()), button('Copy as Picture', () => void this.copyPicture()), button('Delete Chart', () => this.deleteChart())));
    return out;
  }
}

/** What to select for each newer kind of chart, said when one is made. */
const HINTS: Partial<Record<ChartKind, string>> = {
  combo: 'The first series is drawn as columns and the others as lines on a second axis, on the right; the panel changes each series.',
  histogram: 'A histogram counts the numbers of one column in bins of equal width; set the width or number of bins in the panel.',
  box: 'One box for each label in the first column (or one per column of numbers): the line is the median, the cross the mean.',
  bubble: 'Columns go x, y, then the bubble sizes (a bubble\'s area goes with its number).',
  radar: 'One spoke for each row label; each column of numbers is a shape around them.',
};

const seriesLabel = (c: Chart, i: number) => c.series[i].name && !nameIsRef(c.series[i]) ? c.series[i].name! : `Series ${i + 1}`;

/** Does a chart of this kind have axes (a pie and the charts of levels have none)? */
export const hasAxes = (k: ChartKind): boolean => k !== 'pie' && !hasLevels(k);

/** A chart in a palette's colors: the colors its series were given one by one go. */
export function withPalette(c: Chart, palette: string): Chart {
  return clean({ ...c, palette: palette === 'office' ? undefined : palette, themePalette: undefined, series: c.series.map((s) => clean({ ...s, color: undefined, scheme: undefined, themeColor: undefined })) });
}

/** Can a chart of this kind be stacked (columns, bars, areas and lines)? */
export const canStack = (k: ChartKind): boolean => k === 'column' || k === 'bar' || k === 'area' || k === 'line';

/**
 * A chart stacked or not, and to 100% or not (100% only when stacked). Turning 100% on or off
 * changes what the value axis counts (shares or the values): its minimum, maximum and unit are
 * set again automatically, and its percent format goes with 100%.
 */
export function withStacking(c: Chart, stacked: boolean, percent: boolean): Chart {
  const out: Chart = clean({ ...c, stacked: stacked || undefined, percent: (stacked && percent) || undefined });
  if (!!out.percent === (!!c.stacked && !!c.percent)) return out;
  const k = c.kind === 'bar' ? 'x' : 'y';
  const { min: _min, max: _max, step: _step, ...axis } = out[k];
  return { ...out, [k]: clean({ ...axis, numFmt: axis.numFmt === '0%' || (!out.percent && axis.numFmt && positivesShown(axis.numFmt).has('percent')) ? undefined : axis.numFmt }) };
}

/**
 * A chart made another kind, stacked and 100% stacked only where the new kind stacks (columns, bars, areas and lines). A 100% stacked chart's value axis is set again (withStacking) where
 * 100% goes, on the axis it was on (a bar chart's value axis is its x axis), and where it moves to
 * the other axis (bars made columns, or columns bars). The titles, limits and gridlines go with the values and the categories (turnedAxes).
 * Another kind made lines is plain lines, as Excel's Line is a type apart from Stacked Line: stacked lines read as if each
 * were its own values. Stacked turns it on again.
 */
export function withKind(was: Chart, k: ChartKind): Chart {
  // (Pie is a pie, and a doughnut's hole is no setting of the others)
  const { hole: _hole, firstSlice: _first, ...c } = was;
  const stacks = canStack(k) && (k !== 'line' || c.kind === 'line');
  if ((c.kind === 'bar') !== (k === 'bar') && !isXY(c.kind) && !isXY(k)) {
    // (a 100% chart's limits are set again: they go before the axes change places)
    // (and its own percent format goes with them)
    const pct = !!c.stacked && !!c.percent, k2 = k === 'bar' ? 'x' : 'y', numFmt = (c.kind === 'bar' ? c.x : c.y).numFmt;
    const turned = turnedAxes(pct ? withStacking(c, true, false) : c, k);
    if (!stacks) return withStacking(turned, false, false);
    const out = withStacking(turned, !!c.stacked, pct);
    return pct && numFmt && numFmt !== '0%' ? { ...out, [k2]: { ...out[k2], numFmt } } : out;
  }
  return stacks ? { ...c, kind: k } : { ...withStacking(c, false, false), kind: k };
}

/**
 * A chart made bars, or bars made another kind. A bar chart's values run along its x axis and its
 * categories down its y axis, so the two axes change places. What only an axis of values has (its
 * limits, unit and log scale) stays off the axis that now has the categories.
 */
function turnedAxes(c: Chart, k: ChartKind): Chart {
  const bars = k === 'bar';
  const { min: _min, max: _max, step: _step, log: _log, ...categories } = bars ? c.x : c.y;
  const was = bars ? c.y : c.x;
  // (gridlines nobody set: drawn across the values, not between the categories)
  // (bars made here before had them set the wrong way round, as a column chart's: nobody's choice)
  const swapped = !bars && c.x.grid === false && c.y.grid === true;
  const values = { ...was, grid: swapped || was.grid !== false }, names = { ...categories, grid: !swapped && !!categories.grid };
  return { ...c, kind: k, x: bars ? values : names, y: bars ? names : values };
}

/**
 * The chart menu's Stacked and 100% Stacked, each turned on, or off when it is the one on: Stacked
 * off leaves the columns side by side; 100% Stacked off leaves them stacked, as the chart pane's
 * 100% Stacked box does.
 */
export function stackedChoice(c: Chart, which: 'stacked' | 'percent'): Chart {
  const pct = !!c.stacked && !!c.percent, plain = !!c.stacked && !c.percent;
  if (which === 'stacked') return withStacking(c, !plain, false);
  return withStacking(c, true, !pct);
}

/** Drop unset fields, so saved charts stay small and "unset" means automatic. */
function clean<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined || out[k] === '') delete out[k];
  return out as T;
}

/** How a series name is told from a cell (Add Series, the panel's Name): CO2 or H2 typed bare is a name. */
const SERIES_NAME_TIP = 'Type a name, or a cell written as =B2 or $B$2 to take the name from it.';

// ---------------------------------------------------------------- panel controls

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

/** Keys typed in the panel stay out of the grid; Enter and leaving the box apply the change. */
function guard(el: HTMLInputElement | HTMLSelectElement): void {
  el.addEventListener('keydown', (ev) => {
    const e = ev as KeyboardEvent;
    e.stopPropagation();
    if (e.key === 'Enter' && el instanceof HTMLInputElement) el.blur();
  });
}

function text(value: string, set: (v: string) => void, placeholder = '', wide = false): HTMLInputElement {
  const i = document.createElement('input');
  i.value = value;
  i.placeholder = placeholder;
  i.spellcheck = false;
  if (wide) i.className = 'cp-ref';
  guard(i);
  i.addEventListener('change', () => set(i.value.trim()));
  return i;
}

/** A fitted line's settings for another kind: a value at x = 0 that the kind can't have (Through the Origin, on an exponential) is left out. */
function ofKind<T extends Partial<SeriesFit>>(fit: T, kind: FitKind): T & { kind: FitKind } {
  return { ...fit, kind, ...(fromAbove(kind) && fit.intercept !== undefined && fit.intercept <= 0 ? { intercept: undefined } : {}) };
}

/** A box for a number; `set` gives false for a number it doesn't take, and the box goes back to what it was. */
function numberBox(value: number | undefined, set: (v: number | undefined) => unknown, placeholder = '', unit = '', min?: number): HTMLElement {
  const i = document.createElement('input');
  i.type = 'number';
  i.step = 'any';
  if (min !== undefined) i.min = String(min);
  i.value = value === undefined ? '' : String(value);
  i.placeholder = placeholder;
  i.className = 'cp-num';
  guard(i);
  i.addEventListener('change', () => {
    let v = num(i.value);
    if (v !== undefined && min !== undefined && v < min) { v = min; i.value = String(v); }
    if (set(v) === false) i.value = value === undefined ? '' : String(value);
  });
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
  guard(s);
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
  i.value = /^#[0-9a-f]{6}$/i.test(value) ? value : '#4472c4';
  i.addEventListener('change', () => set(i.value));
  return i;
}
