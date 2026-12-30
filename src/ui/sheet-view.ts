// The grid of Sheet mode, drawn on one canvas so it scrolls smoothly with thousands of rows and
// pictures of structures in them. It works as Excel's does: click and drag to select, type to
// fill a cell, Enter and Tab to move on, F2 or a double-click to change a cell, the small
// square at the corner of the selection to fill, column and row borders to resize, frozen
// header rows that stay put, and a filter button on each header of a filtered table.
//
// Structures are drawn as pictures that shrink to fit their cell; rows grow to fit the
// structures and wrapped text in them unless their height has been set by hand.

import { pushAll } from '../io/min-max';
import { clipboardChemistryText } from '../chem/text-molfile';
import { Workbook, Sheet, Structure, CellStyle, Side, growToMerges, shownBorders, countOn } from '../sheet/workbook';
import { fillOnSpill, spillText } from '../sheet/spill-guard';
import { Range, MAX_ROWS, MAX_COLS, colName, rangeName, parseRange, normRange, inRange, rangeMinus, rangesOverlap, within, keyOf, rowOf, colOf, cellName, sheetNameProblem } from '../sheet/refs';
import { dateKind, formatValue, TOO_LARGE, numberFitting, numberWrapping, turnedNumber, turnedPlace, wrapWords, type TurnedCell } from '../sheet/numfmt';
import { percentToEdit, readTyped, isError, CellError, percentEntry, isPercent, type Value } from '../sheet/values';
import { cutPieces, chemPieces, oneBreaks, showsChem, turnedLine } from '../sheet/cell-text';
import { type RunLook, type TextRun, type ToggleLook, looksOf, lookPieces, runsOf, runsForInput, looksForInput, sameRuns } from '../sheet/rich-text';
import { freeForText, runsAs, textSpan } from '../sheet/text-run';
import { RichInput } from './rich-input';

/** Keys that format the selected text while typing in a cell. */
const TYPING_KEYS: Record<string, ToggleLook> = { b: 'bold', i: 'italic', u: 'underline', 2: 'bold', 3: 'italic', 4: 'underline', 5: 'strike' };
import { clearOfChartsOn, DEFAULT_COL_W, DEFAULT_ROW_H, STRUCTURE_SCALE, STRUCTURE_PAD, MAX_AUTO_ROW, structureHeight, structurePlace } from '../sheet/layout';
import { formulaRefs, normalizeFormula, shiftFormula } from '../sheet/formula';
import { Chart, chartData } from '../sheet/chart';
import { drawChart, hitPart, ChartHits, Box } from '../render/chart-draw';
import { DashboardView } from './dashboard-view';
import { nextShown, wayCell, wayPlace, waySize, type Shown, type Way } from './next-shown';
import { newDashboard, Tile } from '../sheet/dashboard';
import { Validation, passes, invalidCells } from '../sheet/validation';
import { followLink, linkTip } from './links-ui';
import { linkOfFormula } from '../links';
import { typingPrefs } from '../text/typing';
import type { InkPreview } from './page-ink';
import { pageNudge, pageWheel, wheelBy, wheelFactor, wheelZoomsPages } from '../editor/input-prefs';
import { isSheetInk, sheetInkLine, sheetInkPath, turnedInk } from '../sheet/sheet-ink';
import { lineNear } from '../design/ink';
import { SheetObject, objectLook, shapePath, arrowHead, lineEnds, isLine, pictureCrop, pictureClip, cropDrawRect, pictureShown, NO_PICTURE } from '../sheet/sheet-objects';
import { traceShape } from '../render/picture-fx';
import { printedCells, sheetPages, sheetSizes } from '../sheet/print-range';
import { breakLines, pageAt, pagesWithin, withSetup, toggleBreak, type PageBlock, type PrintPage } from '../sheet/page-setup';
import { defaultPaper } from '../print-layout';
import { BRUSH } from '../editor/cursors';
import { OutlineGroup, groupAtButton, outlineGroups, maxLevel, setCollapsed, showLevel } from '../sheet/outline';
import { SparklineGroup, sparkShape, sparkSource, sparkValues, sparklineAt, groupLimits, sparkLimits } from '../sheet/sparklines';
import { headerRuns, paperSize, DEFAULT_MARGINS } from '../sheet/page-setup';
import { themeOf } from '../sheet/themes';
import { MAX_CELLS, lastLine, sizeLines } from './sheet-lines';
import { fitEnergyUnit } from '../energy-unit';
import { enterStep } from '../sheet/sheet-prefs';

/** The row numbers' width and the column letters' height (when shown). */
const HEAD_W = 44;
const HEAD_H = 22;
/** One level of the outline's buttons beside the row numbers or above the column letters. */
const OUTLINE_STEP = 16;
/** The bar between split panes. */
const SPLIT_BAR = 5;
/** Calibri, as Excel uses, with stand-ins that have the same widths elsewhere. */
export const CELL_FONT = "Calibri, Carlito, 'Segoe UI', Arial, sans-serif";
export const CELL_SIZE = 11;

/** The most cells one copy takes, and one paste repeated over a larger selection fills (the sheet's and the Chart Pane's). */
export const MAX_BLOCK_CELLS = 2e6;

export interface Cursor { r: number; c: number }

export interface Selection {
  /** The active cell (where typing goes). */
  active: Cursor;
  /** Where the selection was started from (Shift+click and Shift+arrows move the other corner). */
  anchor: Cursor;
  range: Range;
  /** More blocks selected with it (Go To Special, Find All, Ctrl+click): typing with Ctrl+Enter, Delete and formatting reach them too. */
  more?: Range[];
}

export interface ViewState {
  sheet: number;
  sels: Map<Sheet, Selection>;
  scroll: Map<Sheet, { x: number; y: number }>;
  zoom: number;
}

export interface SheetViewHost {
  /** Size in points of a structure's picture. */
  structureBox(s: Structure): { w: number; h: number };
  /** The structure painted at `scale` pixels per point (null while it's being made). */
  structureBitmap(s: Structure, scale: number): CanvasImageSource | null;
  /** Open the structure editor on a cell. */
  editStructure(row: number, col: number): void;
  /** A key not handled by the grid (menus, hotkeys). True when it did something. */
  key(e: KeyboardEvent): boolean;
  /** Cut the selected cells. */
  cut?(): void;
  /** F3 and its variants (names and Insert Function), in a cell or while typing. */
  f3?(e: KeyboardEvent): void;
  /** The selection, the sheet showing or the cell being typed in changed. */
  changed(): void;
  /** A right-click: what was clicked. */
  contextMenu(x: number, y: number, where: 'cell' | 'row' | 'col' | 'chart' | 'tile' | 'object'): void;
  /** A picture, shape or text box was double-clicked (change its text). */
  editObject?(id: number): void;
  /** A letter typed while a shape is picked starts typing in it. True when it did. */
  typeInObject?(id: number, key: string): boolean;
  /** A dashboard tile was double-clicked (open its settings). */
  openTile?(tile: Tile): void;
  /** A chart was double-clicked (open its settings). */
  editChart?(id: number): void;
  /** The filter button on a header was clicked. */
  filterMenu(col: number, at: { x: number; y: number }): void;
  flash(msg: string, ms?: number): void;
  /** The typing in a cell (or the formula bar) changed. */
  typing(text: string | null): void;
  /** Text was typed into one cell and kept (not a formula). */
  typed?(row: number, col: number, text: string): void;
  /** The pointer is over a cell with a note or comment (null: over none), at this box on the screen. */
  hoverNote?(cell: Cursor | null, box: DOMRect | null): void;
  /** The grid was drawn (notes shown all the time follow it). */
  drawn?(): void;
  /** The drop-down of a cell with a list rule was opened, under this point on the screen. */
  dropDown?(r: number, c: number, at: { x: number; y: number }): void;
  /** Typing broke a cell's data validation rule: what to do about it. */
  invalid?(rule: Validation, text: string): Promise<'retry' | 'keep' | 'cancel'>;
  /** The tab showing, to come back to: the answer brings it to the front, and gives what brings back the one that showed (null: it was closed). */
  holdTab?(): () => (() => void) | null;
  /** The file's name, for &[File] in the headers and footers Page Layout view shows. */
  fileName?(): string;
  /** Page Layout view: a header or footer was double-clicked (open the Header and Footer window). */
  headerFooter?(): void;
  /** Escape or an edit cancelled a pending copy or cut. */
  cancelCopy?(cutOnly?: boolean): void;
}

/**
 * Sizes of rows or columns, with the position of each worked out once. In Page Layout view some
 * have a gap before them (the space between pages, and the margins).
 */
class Axis {
  tops: Float64Array;
  sizes: Float64Array;
  constructor(public n: number, size: (i: number) => number, public def: number, gap?: (i: number) => number) {
    this.tops = new Float64Array(n + 1);
    this.sizes = new Float64Array(n);
    let p = gap?.(0) ?? 0;
    for (let i = 0; i < n; i++) {
      this.tops[i] = p;
      const s = size(i);
      this.sizes[i] = s;
      p += s;
      if (gap && i + 1 < n) p += gap(i + 1);
    }
    this.tops[n] = p;
  }
  pos(i: number): number {
    return i <= this.n ? this.tops[i] : this.tops[this.n] + (i - this.n) * this.def;
  }
  size(i: number): number {
    return i < this.n ? this.sizes[i] : this.def;
  }
  /** The row or column at a position. */
  at(p: number): number {
    if (p < 0) return 0;
    const end = this.tops[this.n];
    if (p >= end) return Math.min(this.n + Math.floor((p - end) / this.def), this.limit - 1);
    let lo = 0, hi = this.n;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.tops[mid] <= p) lo = mid; else hi = mid - 1;
    }
    // hidden ones (no size) are skipped
    while (lo < this.n && this.sizes[lo] === 0) lo++;
    return lo;
  }
  limit = MAX_ROWS;
  get total(): number { return this.tops[this.n]; }
}

/** Page Layout view: where pages start along each axis, and the paper and margins in screen pixels. */
interface PageGrid {
  rowStarts: number[];
  colStarts: number[];
  paperW: number;
  paperH: number;
  margins: { left: number; right: number; top: number; bottom: number; header: number; footer: number };
}

/** The space between pages in Page Layout view, in pixels. */
const PAGE_GAP = 18;

/** A part of the grid on the screen: where it is, the sheet position at its corner, the cells it shows, and the rows and columns that belong in it. */
type Region = { x: number; y: number; w: number; h: number; ox: number; oy: number; r1: number; r2: number; c1: number; c2: number; rlo: number; rhi: number; clo: number; chi: number };

/** What a cell holds that its row's height is fitted to. */
type Measured = { structure?: Structure; input?: string; runs?: { size?: number }[] };

type Drag =
  | { kind: 'select'; pointer: number }
  | { kind: 'rows'; pointer: number }
  | { kind: 'cols'; pointer: number }
  | { kind: 'resize-col'; col: number; start: number; size: number; orig: number | undefined; pointer: number }
  | { kind: 'resize-row'; row: number; start: number; size: number; orig: number | undefined; pointer: number }
  | { kind: 'fill'; src: Range; to: Range; pointer: number; ctrl: boolean }
  | { kind: 'point'; pointer: number; start: Cursor }
  | { kind: 'split'; pointer: number; axis: 'row' | 'col' }
  | { kind: 'break'; pointer: number; axis: 'row' | 'col'; from: number }
  | {
      kind: 'chart'; pointer: number; id: number; how: 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'label'; series?: number;
      x0: number; y0: number; orig: Chart; moved: boolean;
      /** The chart was selected before this press (a click on a treemap or decomposition tree then opens it up). */
      wasSelected?: boolean;
    }
  | { kind: 'object'; pointer: number; id: number; how: Handle; x0: number; y0: number; orig: SheetObject; moved: boolean };

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'start' | 'end';
/** A box on the grid, in pixels. */
export interface TintBox { x: number; y: number; w: number; h: number }

/**
 * The boxes that make up `outer` without `hole` (up to four, none empty), so a selection's tint can
 * be drawn round the active cell and leave it untinted. A hole that is not inside `outer` is
 * clipped to it; one that misses it leaves `outer` whole.
 */
export function tintPieces(outer: TintBox, hole: TintBox): TintBox[] {
  const hx1 = Math.max(outer.x, hole.x), hy1 = Math.max(outer.y, hole.y);
  const hx2 = Math.min(outer.x + outer.w, hole.x + hole.w), hy2 = Math.min(outer.y + outer.h, hole.y + hole.h);
  if (hx2 <= hx1 || hy2 <= hy1) return outer.w > 0 && outer.h > 0 ? [outer] : [];
  const out: TintBox[] = [
    { x: outer.x, y: outer.y, w: outer.w, h: hy1 - outer.y }, // above the hole
    { x: outer.x, y: hy2, w: outer.w, h: outer.y + outer.h - hy2 }, // below it
    { x: outer.x, y: hy1, w: hx1 - outer.x, h: hy2 - hy1 }, // left of it
    { x: hx2, y: hy1, w: outer.x + outer.w - hx2, h: hy2 - hy1 }, // right of it
  ];
  return out.filter((b) => b.w > 0 && b.h > 0);
}

/** Anything floating over the cells: a corner cell and offset, and a size, in pixels at 100%. */
type Floating = { at: Chart['at']; w: number; h: number };

const HANDLE = 7;
/** How many texts' line counts are kept (linesOf). */
const MAX_LINE_COUNTS = 100_000;
/** The most cells of one array, or of a sheet's shorter columns together (longColumns), whose text is measured whole; the others' is measured letter by letter (SheetView.letterWidths). */
const MEASURED_WHOLE = 20_000;
/** The columns of a sheet with more cells than are measured whole, past its shortest ones, which are: a short column beside a very long one is measured exactly. */
function longColumns(s: Sheet): Set<number> {
  const counts = new Map<number, number>();
  // (only wrapped and turned text is measured, and none in merged cells: typedHeights)
  if (s.cells.size > MEASURED_WHOLE) for (const [k, x] of s.cells) {
    if (!x.input || x.structure) continue;
    const r = rowOf(k), c = colOf(k), style = s.styleAt(r, c);
    if (style && (style.wrap || style.rotate) && !s.mergeAt(r, c)) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let sum = 0;
  return new Set([...counts].sort((a, b) => a[1] - b[1]).filter(([, n]) => (sum += n) > MEASURED_WHOLE).map(([c]) => c));
}
/** How often a font has arrived: texts measured before it did are measured again. */
let fontsArrived = 0;
globalThis.document?.fonts?.addEventListener?.('loadingdone', () => { fontsArrived++; });
/** Text whose letters each have a width of their own: Latin, Greek, Cyrillic, punctuation and symbols, Chinese, Japanese and Korean. Letters of other scripts, accents and emoji join up. */
const LETTER_BY_LETTER = /^[\t\n\r -\u02ff\u0370-\u0482\u048a-\u052f\u1e00-\u1fff\u2000-\u200b\u2010-\u2029\u2030-\u20cf\u2100-\u2bff\u3000-\u3029\u3030-\u3098\u309b-\u9fff\uac00-\ud7a3\uff00-\uffef]*$/;
/** The heights found for one column of a sheet's typed cells or of a spilled array (SheetView.typedHeights, spillHeights), by row, and what they were found for. */
interface ColumnFit { width: number; large: boolean; marks: Map<string, number>; cells: Map<number, { v: Value; style: CellStyle; font: string; h: number }> }
/** What a look and its font come to for a layout: `oneLine`, the height of one line of it; `number`, whether a number stays on one; a text's width measured whole and as the sum of its letters. */
interface FitLook { tall: boolean; oneLine: number; number: boolean; font: string; mark: number; whole: (t: string) => number; sum: (t: string) => number }
/** Whether a look can need a row taller than the standard one. */
const isTall = (st: CellStyle | undefined): boolean => !!st && (!!st.wrap || !!st.rotate || (st.size ?? 0) > CELL_SIZE);
/** A text's width by its letters, to compare with `width`. Pairs of letters are set closer together or further apart, so one close to the edge is measured whole. */
function widthNear(text: string, width: number, sum: (t: string) => number, whole: (t: string) => number): number {
  const w = sum(text);
  return Math.abs(w - width) < 2 + width * 0.03 ? whole(text) : w;
}
/** How many lines a text takes in a width; for a long text that takes at least `most`, only that it does. */
function linesUpTo(most: number, text: string, width: number, sum: (t: string) => number, whole: (t: string) => number): number {
  const widthOf = (t: string) => widthNear(t, width, sum, whole);
  const enough = Math.max(1000, (most * width) / 2);
  if (text.length > enough) {
    const lines = wrapWords(text.slice(0, enough), width, widthOf, true).length;
    if (lines >= most) return lines;
  } else if (widthOf(text) <= width && !/[\r\n]/.test(text)) return 1;
  return wrapWords(text, width, widthOf, true).length;
}
/** How many of a large column's texts Fit Width to Contents measures whole: the widest by their letters. */
const WIDEST_MEASURED = 1000;
/** Whether a number in this format stays on one line in a cell with Wrap Text on: all but a date, which wraps between its words, and a format with a line break. */
const oneLineNumber = (numFmt: string | undefined): boolean => !numFmt || (!/[\r\n]/.test(numFmt) && !dateKind(numFmt));
/** Do two states of a chart look the same (all but where it sits on the sheet)? */
function samePicture(a: Chart, b: Chart): boolean {
  if (a === b) return true;
  const names = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Chart)[]);
  names.delete('at');
  return [...names].every((k) => a[k] === b[k]);
}

/** The room beside a cell's text, in pixels at 100%: more with an indent. */
export const textPad = (style: CellStyle | undefined, align: string | undefined): number => 3 + (align === 'center' ? 0 : 9 * (style?.indent ?? 0));
/** Letters and signs that reach under the baseline (in a lowered part of a cell's text). */
const DESCENDS = /[gjpqyQ,;()[\]{}|_/@]/;

/** How far down and across a selection reaches, for how much of the sheet is laid out: a whole column or row counts by its active cell. */
function selReach(sel: { range: Range; active: Cursor }): { r: number; c: number } {
  return { r: sel.range.r2 >= MAX_ROWS - 1 ? sel.active.r : sel.range.r2, c: sel.range.c2 >= MAX_COLS - 1 ? sel.active.c : sel.range.c2 };
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Is a row (or column) not shown: hidden, or of height 0 in the file it came from? The arrow keys, Enter and Tab pass it over. */
export const rowShut = (s: Sheet, r: number): boolean => s.hiddenRows.has(r) || s.rowHeights.get(r) === 0;
export const colShut = (s: Sheet, c: number): boolean => s.hiddenCols.has(c) || s.colWidths.get(c) === 0;
const shownIn = (s: Sheet): Shown => ({ rowShut: (r) => rowShut(s, r), colShut: (c) => colShut(s, c), mergeAt: (r, c) => s.mergeAt(r, c) ?? undefined });

/** The longest side of a chart's picture, its most pixels, and the most of all the charts' pictures kept (4 bytes a pixel). */
const CHART_SIDE = 8192, CHART_PIXELS = 32_000_000, CHARTS_HELD = 128_000_000;
/** The first row (column) from `from` on that is shown; `from` itself when every one after it is hidden. `n`: how many a sheet has. */
function shownFrom(n: number, from: number, shut: (i: number) => boolean): number {
  let i = from;
  while (i < n && shut(i)) i++; // bounded: the rows or columns of a sheet
  return i < n ? i : from;
}
/** The last row (column) up to `to` that is shown; the first shown after it when every one before it is hidden. */
function shownUpTo(n: number, to: number, shut: (i: number) => boolean): number {
  let i = to;
  while (i >= 0 && shut(i)) i--; // bounded: the rows or columns up to `to`
  return i >= 0 ? i : shownFrom(n, to, shut);
}

/** A sheet and the cells selected on it: where a window was opened, or an undo step was. */
export interface SheetPlace { sheet: Sheet; sel: Range }

export class SheetView {
  wb: Workbook | null = null;
  zoom = 1;
  /** The cell being typed in, if any. 'enter': arrows finish typing (Excel's Enter mode); 'edit': arrows move in the text. */
  editing: { r: number; c: number; mode: 'enter' | 'edit'; original: string; runs?: TextRun[]; /** The sheet it is typed on (what is typed goes there, whichever sheet shows when it is finished). */ sheet: Sheet } | null = null;
  /** Format Painter, while the brush is held (set by the app): called when a click or drag has picked the cells to paint. */
  painter: (() => void) | null = null;
  /** Cells copied (shown with a dashed border until Esc or the next edit). */
  copied: { sheet: Sheet; range: Range } | null = null;
  /** Called with the reference to put in a formula being typed (pointing at cells). */
  readonly el: HTMLDivElement;
  readonly input: RichInput;
  readonly scroller: HTMLDivElement;
  private spacer: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tabsEl: HTMLDivElement;
  /** The sheet tabs themselves, the tablist (the + beside them is not a tab). */
  private tabListEl: HTMLDivElement;
  private sels = new Map<Sheet, Selection>();
  private scrolls = new Map<Sheet, { x: number; y: number }>();
  private rows!: Axis;
  private cols!: Axis;
  private metricsKey = '';
  private extentRows = 200;
  /** The cell last scrolled to, which the layout makes room for (until the selection changes). */
  private revealed = { r: 0, c: 0 };
  private extentCols = 40;
  private queued = false;
  private drag: Drag | null = null;
  private hoverTip = '';
  private measureCtx: CanvasRenderingContext2D;
  /** Pictures still to be made: drawn in the next frames, a few at a time. */
  private pendingPictures = false;
  /** Point mode: a reference put in a formula by clicking, replaced as the pointer moves. */
  private pointRef: { start: number; end: number } | null = null;
  /** The cell that reference was clicked at: Shift+click extends it from there. */
  private pointFrom: Cursor = { r: 0, c: 0 };
  /** The chart picked (by its id), on the sheet showing. */
  chartSel: number | null = null;
  /** A chart being dragged, drawn in place of the saved one until the drag ends. */
  private chartPreview: Chart | null = null;
  /** The picture, shape or text box picked (by its id). */
  objSel: number | null = null;
  private objPreview: SheetObject | null = null;
  /** The pictures of each workbook's objects, decoded once; a closed workbook's go with it. */
  private objImages = new WeakMap<Workbook, Map<string, HTMLImageElement>>();
  private looseImages = new Map<string, HTMLImageElement>();
  /** Page Layout > Page Breaks: the lines where pages end, drawn on the grid. */
  showPageBreaks = false;
  /** Draw the cells and charts only (a template's picture): no selection, pane lines, prompts or drop-down buttons. */
  bare = false;
  private breakCache: { key: string; rows: Set<number>; cols: Set<number>; manualRows: Set<number>; manualCols: Set<number>; blocks: PageBlock[]; innerRows: Set<number>; innerCols: Set<number> } | null = null;
  /** Shows a dashboard sheet in place of the grid. */
  readonly dash: DashboardView;
  private chartCache = new Map<number, { key: string; chart: Chart; canvas: HTMLCanvasElement; hits: ChartHits }>();
  /** The input message of the selected cell's data validation rule. */
  private promptBox: HTMLDivElement;
  /** Notes shown all the time sit in this layer over the cells. */
  readonly noteLayer: HTMLDivElement;
  /** Data > Circle Invalid Data: red rings round cells that break their rules, until cleared. */
  circleInvalid = false;
  /** The address of the HYPERLINK formula last asked for (linkOf). */
  private linkMemo: { sheet: Sheet; key: ReturnType<typeof keyOf>; gen: number; formula: string; link: string | null } | null = null;
  private circles: { gen: number; sheet: Sheet; rules: Validation[]; merges: Range[]; cells: { row: number; col: number; block: Range | null }[] } | null = null;
  /** The cell with a note the pointer is over. */
  private hovered: Cursor | null = null;
  /** An alert about typing that broke a rule is showing. */
  private alerting = false;
  /** Typing a data validation alert still asks about, whose workbook no longer shows (another tab came to the front meanwhile). */
  private aside: SheetView['editing'] = null;
  /** How far the upper and left panes of a split window are scrolled (pixels on the sheet), by sheet. */
  private paneScroll = new WeakMap<Sheet, { top: number; left: number }>();
  /** Each sheet's frozen panes when last laid out, and where on the sheet they started (see layout). */
  private frozenSeen = new WeakMap<Sheet, { frozen: Sheet['frozen']; FY: number; FX: number }>();
  /** The width of the row numbers and the height of the column letters, with the outline's buttons beside them (0 when hidden). */
  private HW = HEAD_W;
  private HH = HEAD_H;
  /** The outline's buttons: their width beside the row numbers and height above the column letters. */
  private OW = 0;
  private OH = 0;
  private rowOutline: OutlineGroup[] = [];
  private colOutline: OutlineGroup[] = [];
  /** Page Layout view: the pages (null in the other views). */
  private pageGrid: PageGrid | null = null;
  /** Page Break Preview: a page break being dragged. */
  private breakPreview: { axis: 'row' | 'col'; at: number } | null = null;
  private sparkCache: { key: string; values: Map<SparklineGroup, (number | null)[][]>; limits: Map<SparklineGroup, { min?: number; max?: number }> } | null = null;

  constructor(root: HTMLElement, private host: SheetViewHost) {
    this.el = root as HTMLDivElement;
    root.classList.add('sheet-host');
    this.scroller = document.createElement('div');
    this.scroller.className = 'sh-scroll';
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute('role', 'grid');
    this.scroller.setAttribute('aria-label', 'Sheet');
    this.spacer = document.createElement('div');
    this.spacer.className = 'sh-spacer';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sh-canvas';
    this.ctx = this.canvas.getContext('2d')!;
    this.input = new RichInput();
    this.input.className = 'sh-input';
    this.input.spellcheck = false;
    this.input.hidden = true;
    this.input.setAttribute('aria-label', 'Cell contents');
    this.promptBox = document.createElement('div');
    this.promptBox.className = 'sh-prompt';
    this.promptBox.hidden = true;
    this.promptBox.setAttribute('role', 'tooltip');
    this.noteLayer = document.createElement('div');
    this.noteLayer.className = 'sh-note-layer';
    this.scroller.append(this.canvas, this.spacer, this.noteLayer, this.input.el, this.promptBox);
    this.tabsEl = document.createElement('div');
    this.tabsEl.className = 'sh-tabs';
    this.tabListEl = document.createElement('div');
    this.tabListEl.className = 'sh-tab-list';
    this.tabListEl.setAttribute('role', 'tablist');
    this.tabListEl.setAttribute('aria-label', 'Sheets');
    root.append(this.scroller, this.tabsEl);
    this.measureCtx = document.createElement('canvas').getContext('2d')!;
    this.rows = new Axis(0, () => DEFAULT_ROW_H, DEFAULT_ROW_H);
    this.cols = new Axis(0, () => DEFAULT_COL_W, DEFAULT_COL_W);
    this.cols.limit = MAX_COLS;

    this.scroller.addEventListener('scroll', () => {
      this.growExtent();
      this.render();
    });
    this.scroller.addEventListener('pointerdown', (e) => this.onDown(e));
    this.scroller.addEventListener('pointermove', (e) => this.onMove(e));
    this.scroller.addEventListener('pointerleave', () => this.setHovered(null));
    this.scroller.addEventListener('pointerup', (e) => this.onUp(e));
    this.scroller.addEventListener('pointercancel', (e) => this.onCancel(e));
    this.scroller.addEventListener('dblclick', (e) => this.onDouble(e));
    this.scroller.addEventListener('contextmenu', (e) => this.onContext(e));
    this.scroller.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.scroller.addEventListener('keydown', (e) => this.onKey(e));
    this.input.addEventListener('keydown', (e) => this.onInputKey(e));
    this.input.addEventListener('input', () => { this.pointRef = null; this.fitInput(); this.host.typing(this.input.value); });
    // (a click that moves the caret ends pointing: the next cell clicked goes in there)
    this.input.addEventListener('pointerdown', (e) => { this.pointRef = null; e.stopPropagation(); });
    new ResizeObserver(() => this.render()).observe(this.scroller);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const view = this;
    this.dash = new DashboardView(root, {
      get wb() { return view.wb; },
      get zoom() { return view.zoom; },
      structureBox: (st) => host.structureBox(st),
      structureBitmap: (st, scale) => host.structureBitmap(st, scale),
      setDashboard: (d, label) => {
        const sh = this.sheet!;
        this.wb!.edit(label, () => sh.setDashboard(d), this.place());
      },
      picked: () => host.changed(),
      open: (t) => host.openTile?.(t),
      contextMenu: (x, y) => host.contextMenu(x, y, 'tile'),
      flash: (m, ms) => host.flash(m, ms),
      key: (e) => host.key(e),
    });
  }

  // ---------------------------------------------------------------- the workbook shown

  /** A drag under way ends with nothing done: its button may be let go over another workbook. */
  private dropDrag(): void {
    const d = this.drag, p = this.sizePreview;
    this.drag = null;
    if (d && this.scroller.hasPointerCapture?.(d.pointer)) this.scroller.releasePointerCapture(d.pointer);
    // a size shown while dragging goes back to what it was (nothing was recorded for it)
    if (p && d && (d.kind === 'resize-col' || d.kind === 'resize-row')) {
      const map = p.kind === 'col' ? this.sheet!.colWidths : this.sheet!.rowHeights;
      if (d.orig === undefined) map.delete(p.index);
      else map.set(p.index, d.orig);
    }
    this.sizePreview = this.splitPreview = this.breakPreview = this.chartPreview = this.objPreview = null;
    this.autoDrag = null;
    this.metricsKey = '';
  }

  /** Show a workbook (a sheet tab came to the front), with its selection and scroll if kept. */
  show(wb: Workbook | null, state?: ViewState | null): void {
    // (typing an alert still asks about waits for its answer, to go into its own workbook then)
    if (this.alerting && this.editing) this.aside = this.editing;
    this.cancelEdit();
    this.dropDrag();
    this.finishRename();
    this.chartSel = null;
    this.objSel = null;
    this.chartCache.clear();
    this.lineCounts.clear();
    this.lineCountsKept = 0;
    this.wb = wb;
    this.copied = null;
    if (state) {
      this.sels = new Map(state.sels);
      this.scrolls = new Map(state.scroll);
      this.zoom = state.zoom;
      if (wb) wb.active = Math.min(state.sheet, wb.sheets.length - 1);
    } else {
      this.sels = new Map();
      this.scrolls = new Map();
      this.zoom = 1;
    }
    this.metricsKey = '';
    // (what an earlier workbook's selection made room for isn't kept)
    this.extentRows = 200;
    this.extentCols = 40;
    this.revealed = { r: 0, c: 0 };
    this.renderTabs();
    this.restoreScroll();
    this.render();
  }

  /** The selection and scroll of every sheet, kept while another tab shows. */
  state(): ViewState {
    this.saveScroll();
    return { sheet: this.wb?.active ?? 0, sels: new Map(this.sels), scroll: new Map(this.scrolls), zoom: this.zoom };
  }

  get sheet(): Sheet | null {
    return this.wb ? this.wb.sheet : null;
  }

  get sel(): Selection {
    const s = this.sheet!;
    let sel = this.sels.get(s);
    if (!sel) {
      sel = { active: { r: 0, c: 0 }, anchor: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } };
      this.sels.set(s, sel);
    }
    return sel;
  }

  /** Where the selection is, for the undo history. */
  place(): SheetPlace | undefined {
    return this.sheet ? { sheet: this.sheet, sel: { ...this.sel.range } } : undefined;
  }

  /** Go to another sheet of the workbook. */
  goSheet(i: number): void {
    const wb = this.wb;
    if (!wb || i < 0 || i >= wb.sheets.length || i === wb.active) return;
    this.commitEdit();
    // typing that broke its cell's rule stays until its alert is answered
    if (this.editing) return;
    this.dropDrag();
    this.chartSel = null;
    this.saveScroll();
    wb.active = i;
    this.copied = null;
    this.metricsKey = '';
    this.renderTabs();
    this.restoreScroll();
    this.render();
    this.host.changed();
  }

  /**
   * Do `fn` as if sheet `i` were showing (its rows measured as the grid would draw them, for
   * printing the whole workbook), then have the sheet showing back: nothing is drawn or changed.
   */
  asSheet<T>(i: number, fn: () => T): T {
    const wb = this.wb;
    if (!wb || !wb.sheets[i] || i === wb.active) return fn();
    const was = wb.active;
    // (the measures of the sheet showing are kept as they are and put back: measured again after another
    // sheet's, the grid's scrolled size would have changed in between and the browser moved the scroll)
    const { rows, cols, extentRows, extentCols, pageGrid, OW, OH, HW, HH, rowOutline, colOutline, metricsKey, apart } = this;
    wb.active = i;
    this.metricsKey = '';
    this.apart = true;
    try { return fn(); } finally {
      wb.active = was;
      Object.assign(this, { rows, cols, extentRows, extentCols, pageGrid, OW, OH, HW, HH, rowOutline, colOutline, metricsKey, apart });
    }
  }

  /** Another sheet than the one showing is being measured (asSheet): the grid on screen isn't touched. */
  private apart = false;

  private saveScroll(): void {
    if (this.sheet) this.scrolls.set(this.sheet, { x: this.scroller.scrollLeft, y: this.scroller.scrollTop });
  }

  private restoreScroll(): void {
    const p = this.sheet ? this.scrolls.get(this.sheet) : null;
    // room for the place scrolled to (rows are at least as tall as the standard row, so this is enough)
    // (and for the rows and columns above and left of panes frozen further in, out of sight)
    if (p) {
      const f = this.sheet!.frozen;
      this.extentRows = Math.min(MAX_ROWS, Math.max(this.extentRows, Math.ceil(p.y / (DEFAULT_ROW_H * this.zoom)) + (f.rows ? f.top ?? 0 : 0) + 60));
      this.extentCols = Math.min(MAX_COLS, Math.max(this.extentCols, Math.ceil(p.x / (DEFAULT_COL_W * this.zoom)) + (f.cols ? f.left ?? 0 : 0) + 12));
    }
    this.layout();
    this.scroller.scrollLeft = p?.x ?? 0;
    this.scroller.scrollTop = p?.y ?? 0;
  }

  /** After the workbook changed (an edit, undo or redo): lay out and draw again. */
  refresh(): void {
    this.metricsKey = '';
    // (a tab being renamed keeps its box, however often answers arrive meanwhile: the tabs are drawn when it is done)
    if (!this.renaming) this.renderTabs();
    this.render();
  }

  // ---------------------------------------------------------------- sizes and positions

  /**
   * While a column's or row's border is dragged, the heights the other columns' cells need don't
   * change: they are worked out once (`base`), and only the dragged column's cells are measured
   * again for each step.
   */
  private autoDrag: { sheet: Sheet; edits: number; col: number; base: Map<number, number>; cells: [number, Measured][]; still: boolean } | null = null;

  /** The height one cell needs (0 when the standard height does). */
  private cellAutoHeight(s: Sheet, row: number, col: number, c: Measured, style = s.styleAt(row, col)): number {
    let h = 0;
    if (c.structure) {
      // a structure in a column narrower than it shrinks, and needs less height
      h = structureHeight(this.boxAway ? this.boxAway(c.structure) : this.host.structureBox(c.structure), s.colWidths.get(col) ?? DEFAULT_COL_W);
    } else if (style && (style.wrap || style.rotate) && c.input) {
      // (as Excel does, a merged cell doesn't fit its row: its text isn't wrapped at its first column's width)
      if (s.mergeAt(row, col)) return 0;
      const font = this.font(style, 1);
      h = this.textHeight(s.value(row, col), style, s.colWidths.get(col) ?? DEFAULT_COL_W, (t) => this.textWidth(t, font), (t, w) => this.linesOf(t, font, w));
    } else {
      // (part of the text can be larger than the rest of its cell)
      let size = style?.size ?? CELL_SIZE;
      if (c.runs) for (const r of c.runs) if (r.size && r.size > size) size = r.size;
      if (size > CELL_SIZE) h = this.lineHeight({ size }) + 6;
    }
    return h;
  }

  /** The height a value needs in a cell `width` wide with Wrap Text on or turned text: `linesIn` counts the lines a text takes, and `widthOf` may be told the width its answer is compared with. */
  private textHeight(v: Value, style: CellStyle, width: number, widthOf: (t: string, room?: number) => number, linesIn: (t: string, w: number) => number): number {
    const shown = formatValue(v, style.numFmt), lh = this.lineHeight(style);
    // (turned text is drawn on one line, with Wrap Text on too)
    if (style.wrap && !style.rotate) {
      const w = width - 2 * textPad(style, style.align ?? shown.align);
      // (a number is never broken inside: it is rounded or #### as it is drawn)
      return linesIn(typeof v === 'number' ? numberWrapping(v, shown.text, style.numFmt, w, (t) => widthOf(t, w)) : shown.text, w) * lh + 6;
    }
    // turned text: as tall as it reaches
    const text = turnedLine(shown.text);
    if (style.rotate === 255) return [...text].length * lh + 6;
    const a = ((style.rotate ?? 0) * Math.PI) / 180;
    return Math.abs(widthOf(text) * Math.sin(a)) + Math.abs(lh * Math.cos(a)) + 6;
  }

  /**
   * How many lines texts take, by the font and width they were wrapped at: every edit, zoom step and
   * long scroll lays the rows out again, and most texts are as they were.
   */
  private lineCounts = new Map<string, Map<string, number>>();
  private lineCountsKept = 0;
  /** The width of a few letters in each font as it measures now: a font that arrives later measures otherwise, so its counts are made again. */
  private fontMark = new Map<string, number>();

  private linesOf(text: string, font: string, width: number): number {
    let mark = this.fontMark.get(font);
    if (mark === undefined) this.fontMark.set(font, mark = this.textWidth('Hamburg 0123', font));
    const look = `${width}|${mark}|${font}`;
    let kept = this.lineCounts.get(look);
    const known = kept?.get(text);
    if (known !== undefined) return known;
    const n = this.wrapLines(text, font, width).length;
    // (dragging a border wraps a column at every width it passes: they aren't all kept)
    if (this.lineCountsKept >= MAX_LINE_COUNTS) { this.lineCounts.clear(); this.lineCountsKept = 0; kept = undefined; }
    if (!kept) this.lineCounts.set(look, kept = new Map());
    kept.set(text, n);
    this.lineCountsKept++;
    return n;
  }

  /** Every filled-in cell, with what its row is fitted to (spillHeights sees to the cells arrays spill into, also those with formatting of their own). */
  private *filledCells(s: Sheet): Iterable<[number, Measured]> {
    const spilled = s.spillOwner;
    for (const x of s.cells) if (x[1].input || x[1].structure || !spilled.has(x[0])) yield x;
  }

  /** A text's width in a font as the sum of its letters' widths, each measured once: a large array has too many texts to measure them all. */
  private letterWidths(font: string): (text: string) => number {
    const known = new Map<string, number>();
    return (text) => {
      if (!LETTER_BY_LETTER.test(text)) return this.textWidth(text, font);
      let w = 0;
      for (const ch of text) {
        let one = known.get(ch);
        if (one === undefined) known.set(ch, one = this.textWidth(ch, font));
        w += one;
      }
      return w;
    };
  }

  /** What each look and its font come to, found once for a layout. */
  private looks(): (style: CellStyle) => FitLook {
    const fonts = new Map<string, { mark: number; whole: (t: string) => number; sum: (t: string) => number }>();
    const fontOf = (font: string) => {
      let f = fonts.get(font);
      if (!f) {
        // (the same words come again from row to row)
        const known = new Map<string, number>();
        const whole = (t: string) => {
          let w = known.get(t);
          if (w === undefined) {
            if (known.size >= 5000) known.clear();
            known.set(t, w = this.textWidth(t, font));
          }
          return w;
        };
        fonts.set(font, f = { mark: this.textWidth('Hamburg 0123', font), whole, sum: this.letterWidths(font) });
      }
      return f;
    };
    const lookOf = (style: CellStyle): FitLook => {
      const font = this.font(style, 1);
      return { tall: isTall(style), oneLine: this.lineHeight(style) + 6, number: !!style.wrap && !style.rotate && oneLineNumber(style.numFmt), font, ...fontOf(font) };
    };
    const known = new Map<CellStyle, FitLook>();
    return (style) => {
      let l = known.get(style);
      if (!l) known.set(style, l = lookOf(style));
      return l;
    };
  }

  /** The height of a cell with Wrap Text on or turned text in a column `fit` is for: the one found before while nothing it depends on has changed. */
  private fitted(fit: ColumnFit, row: number, v: Value, style: CellStyle, look: FitLook): number {
    if (look.number && typeof v === 'number') return look.oneLine;
    // (a font that arrives later measures otherwise)
    const mark = fit.marks.get(look.font);
    if (mark !== look.mark) { if (mark !== undefined) fit.cells.clear(); fit.marks.set(look.font, look.mark); }
    const found = fit.cells.get(row);
    if (found && found.v === v && found.style === style && found.font === look.font) return found.h;
    const { whole, sum, font } = look;
    const h = fit.large
      ? this.textHeight(v, style, fit.width, (t, w) => (w === undefined ? sum(t) : widthNear(t, w, sum, whole)), (t, w) => linesUpTo(Math.ceil(MAX_AUTO_ROW / this.lineHeight(style)), t, w, sum, whole))
      : this.textHeight(v, style, fit.width, whole, (t, w) => this.linesOf(t, font, w));
    fit.cells.set(row, { v, style, font, h });
    return h;
  }

  /** The heights found for each column's typed cells: an edit elsewhere finds none again. */
  private typedFits = new WeakMap<Sheet, Map<number, ColumnFit>>();

  /** Each sheet's long columns (longColumns), counted again only after an edit: not at every step of dragging a column's border. */
  private longCols = new WeakMap<Sheet, { edits: number; cells: number; cols: Set<number> }>();
  private longColumnsOf(s: Sheet): Set<number> {
    let got = this.longCols.get(s);
    if (got?.edits !== s.wb.edits || got.cells !== s.cells.size) this.longCols.set(s, got = { edits: s.wb.edits, cells: s.cells.size, cols: longColumns(s) });
    return got.cols;
  }

  /** The heights the filled-in cells `cells` need, in the columns `of` takes. */
  private typedHeights(s: Sheet, cells: Iterable<[number, Measured]>, lookOf: (style: CellStyle) => FitLook, of: (col: number) => boolean, add: (row: number, h: number) => void): void {
    const was = this.typedFits.get(s), kept = new Map<number, ColumnFit>(), seen = new Map<number, number>();
    for (const [k, c] of cells) {
      const row = rowOf(k), col = colOf(k);
      if (!of(col)) continue;
      const style = s.styleAt(row, col);
      if (c.structure || !c.input || !style || (!style.wrap && !style.rotate)) { add(row, this.cellAutoHeight(s, row, col, c, style)); continue; }
      // (as Excel does, a merged cell doesn't fit its row: its text isn't wrapped at its first column's width)
      if (s.mergeAt(row, col)) continue;
      let fit = kept.get(col);
      if (!fit) {
        const width = s.colWidths.get(col) ?? DEFAULT_COL_W, before = was?.get(col), long = this.longColumnsOf(s).has(col);
        kept.set(col, fit = before?.width === width && before.large === long ? before : { width, large: long, marks: new Map(), cells: new Map() });
      }
      seen.set(col, (seen.get(col) ?? 0) + 1);
      add(row, this.fitted(fit, row, s.value(row, col), style, lookOf(style)));
    }
    // (cells emptied since leave few of their heights behind)
    for (const [col, fit] of kept) if (fit.cells.size > 2 * seen.get(col)! + 100) fit.cells.clear();
    if (was) for (const [col, fit] of was) if (!of(col)) kept.set(col, fit);
    this.typedFits.set(s, kept);
  }

  /** The heights found for each column of each array, with the value, the look and the width each was found for: an edit elsewhere finds none again. */
  private spillFits = new WeakMap<Sheet, Map<string, ColumnFit>>();
  private fontsSeen = 0;

  /**
   * The heights the cells arrays spill into need, in the columns `of` takes. An array can fill a million cells, so only columns, rows and
   * blocks whose look could need a taller row are gone through, a number that stays on one line isn't measured, and other heights are kept.
   */
  private spillHeights(s: Sheet, lookOf: (style: CellStyle) => FitLook, of: (col: number) => boolean, add: (row: number, h: number) => void): void {
    if (!s.spills.size) { this.spillFits.delete(s); return; }
    const everywhere = isTall(s.wb.normalStyle), tallRows = [...s.rowStyles].filter(([, st]) => isTall(st)).map(([r]) => r);
    const tallBlocks = s.rangeStyles.some((b) => isTall(b.style));
    // cells with formatting of their own, as every cell of a sheet read from an Excel file has it: by column, as runs of rows
    const own = new Map<number, [number, number][]>();
    for (const [k, x] of s.cells) {
      if (!x.style || x.input || x.structure || !s.spillOwner.has(k)) continue;
      const row = rowOf(k), col = colOf(k);
      let runs = own.get(col);
      if (!runs) own.set(col, runs = []);
      const last = runs[runs.length - 1];
      if (last && last[1] === row - 1) last[1] = row; else runs.push([row, row]);
    }
    // (in order, so those beside a spilled array are found without going through all of them)
    for (const runs of own.values()) runs.sort((a, b) => a[0] - b[0]);
    const runsIn = (c: number, r1: number, r2: number): [number, number][] => {
      const runs = own.get(c) ?? [], out: [number, number][] = [];
      let lo = 0, hi = runs.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (runs[mid][1] < r1) lo = mid + 1; else hi = mid; }
      for (; lo < runs.length && runs[lo][0] <= r2; lo++) out.push([Math.max(runs[lo][0], r1), Math.min(runs[lo][1], r2)]);
      return out;
    };
    if (!everywhere && !own.size && !tallRows.length && !tallBlocks && ![...s.colStyles.values()].some(isTall) && ![...s.colDefs.values()].some((d) => isTall(d.style))) { this.spillFits.delete(s); return; }
    const was = this.spillFits.get(s), kept = new Map<string, ColumnFit>();
    for (const [anchor, sp] of s.spills) {
      const meets = (b: Range) => b.r1 <= sp.r2 && b.r2 >= sp.r1 && b.c1 <= sp.c2 && b.c2 >= sp.c1;
      const near = s.rangeStyles.filter((b) => meets(b.range)), blocks = near.filter((b) => isTall(b.style)).map((b) => b.range);
      const rows = tallRows.filter((r) => r >= sp.r1 && r <= sp.r2), merged = s.merges.filter(meets);
      const large = (sp.r2 - sp.r1 + 1) * (sp.c2 - sp.c1 + 1) > MEASURED_WHOLE;
      for (let c = sp.c1; c <= sp.c2; c++) {
        const name = `${anchor}|${c}`, before = was?.get(name);
        if (!of(c)) { if (before) kept.set(name, before); continue; }
        const all = everywhere || isTall(s.colStyles.get(c)) || isTall(s.colDefs.get(c)?.style);
        const spans: [number, number][] = all ? [[sp.r1, sp.r2]] : [
          ...rows.map((r): [number, number] => [r, r]),
          ...runsIn(c, sp.r1, sp.r2),
          ...blocks.filter((b) => c >= b.c1 && c <= b.c2).map((b): [number, number] => [Math.max(b.r1, sp.r1), Math.min(b.r2, sp.r2)]),
        ].sort((a, b) => a[0] - b[0]);
        if (!spans.length) continue;
        const merges = merged.filter((m) => c >= m.c1 && c <= m.c2);
        // (the column's one look, where nothing else gives any of its cells another)
        const same = !own.has(c) && !s.rowStyles.size && !s.colDefs.has(c) && !near.some((b) => c >= b.range.c1 && c <= b.range.c2);
        const width = s.colWidths.get(c) ?? DEFAULT_COL_W;
        const fit: ColumnFit = before?.width === width && before.large === large ? before : { width, large, marks: new Map(), cells: new Map() };
        // (`next`: blocks can lie over each other, and a cell is gone through once)
        let style: CellStyle | undefined, known = false, look: FitLook | undefined, next = sp.r1;
        // (an array that became shorter leaves none of its rows behind)
        if (fit.cells.size > sp.r2 - sp.r1 + 1) fit.cells.clear();
        for (const [r1, r2] of spans) for (let r = Math.max(r1, next); r <= r2; r++) {
          next = r + 1;
          const k = keyOf(r, c);
          const cell = s.cells.get(k);
          if (k === anchor || cell?.input || cell?.structure) continue;
          if (!known) {
            const now = s.styleAt(r, c);
            if (now !== style) {
              style = now;
              look = now && lookOf(now);
            }
            known = same;
          }
          if (!style || !look?.tall) continue;
          if (!style.wrap && !style.rotate) { add(r, look.oneLine); continue; }
          if (merges.some((m) => inRange(m, r, c))) continue;
          add(r, this.fitted(fit, r, s.values.get(k) ?? null, style, look));
        }
        if (fit.cells.size) kept.set(name, fit);
      }
    }
    this.spillFits.set(s, kept);
  }

  /** The height a row needs for its structures and wrapped text (null: the standard height). */
  autoHeights(s: Sheet): Map<number, number> {
    const out = new Map<number, number>();
    this.fontMark.clear();
    if (this.fontsSeen !== fontsArrived) {
      this.fontsSeen = fontsArrived;
      this.lineCounts.clear();
      this.lineCountsKept = 0;
      this.spillFits = new WeakMap();
      this.typedFits = new WeakMap();
    }
    const add = (row: number, h: number) => { if (h > DEFAULT_ROW_H) out.set(row, Math.min(MAX_AUTO_ROW, Math.max(out.get(row) ?? 0, Math.ceil(h)))); };
    const d = this.autoDrag, dragged = d && d.sheet === s && d.edits === this.wb!.edits ? d : null;
    if (dragged) for (const [r, h] of dragged.base) out.set(r, h);
    if (!dragged?.still) {
      const lookOf = this.looks(), of = (c: number) => !dragged || c === dragged.col;
      this.typedHeights(s, dragged?.cells ?? this.filledCells(s), lookOf, of, add);
      this.spillHeights(s, lookOf, of, add);
    }
    // rows Excel fitted itself, where nothing here fits them
    for (const [r, px] of s.fittedRows) if (!out.has(r)) out.set(r, px);
    return out;
  }

  /** How autoHeightsIn measures structures while it works. */
  private boxAway: ((s: Structure) => { w: number; h: number }) | null = null;

  /**
   * autoHeights for a sheet of any workbook, also one whose tab isn't showing (its file is written
   * for a recovery copy while the person works in another tab): with that workbook's theme font, and
   * its structures measured by `box`, never in the drawing style of the workbook showing, if any does.
   */
  autoHeightsIn(book: Workbook, s: Sheet, box: (st: Structure) => { w: number; h: number }): Map<number, number> {
    const was = this.wb, wasBox = this.boxAway;
    this.wb = book;
    this.boxAway = box;
    try { return this.autoHeights(s); } finally { this.wb = was; this.boxAway = wasBox; }
  }

  /** A border is being dragged (`col`: the column whose width changes, or -1 for a row, which changes nothing here): remember what the other cells need. */
  private startAutoDrag(s: Sheet, col: number): void {
    const base = new Map<number, number>();
    const add = (row: number, h: number) => { if (h > DEFAULT_ROW_H) base.set(row, Math.min(MAX_AUTO_ROW, Math.max(base.get(row) ?? 0, Math.ceil(h)))); };
    const lookOf = this.looks();
    const cells: [number, Measured][] = [];
    const others = (function* (all: Iterable<[number, Measured]>) { for (const x of all) if (colOf(x[0]) === col) cells.push(x); else yield x; })(this.filledCells(s));
    this.typedHeights(s, others, lookOf, (c) => c !== col, add);
    this.spillHeights(s, lookOf, (c) => c !== col, add);
    const own = (into: (row: number, h: number) => void) => { this.typedHeights(s, cells, lookOf, (c) => c === col, into); this.spillHeights(s, lookOf, (c) => c === col, into); };
    own(() => {});
    // too many cells to wrap again at each step: the rows keep their heights until the border is let go
    let count = this.typedFits.get(s)?.get(col)?.cells.size ?? 0;
    for (const [name, fit] of this.spillFits.get(s) ?? []) if (name.endsWith(`|${col}`)) count += fit.cells.size;
    const still = count > MEASURED_WHOLE;
    if (still) own(add);
    this.autoDrag = { sheet: s, edits: this.wb!.edits, col, base, cells, still };
  }

  private lineHeight(style: CellStyle | undefined): number {
    return Math.round(((style?.size ?? CELL_SIZE) * 96) / 72 * 1.22);
  }

  /** Lay out rows and columns (again, when the sheet, the zoom or the size changed). */
  private layout(): void {
    const s = this.sheet;
    if (!s) return;
    const key = `${s.uid}|${this.wb!.edits}|${this.zoom}|${this.extentRows}|${this.extentCols}`;
    if (key === this.metricsKey) return;
    this.metricsKey = key;
    const z = this.zoom;
    // room for what is in use, selected, scrolled to or in view; what an earlier trip far down or across made room for goes again
    const need = this.needed(s);
    this.extentRows = this.extentRows > need.r + 5000 ? need.r : Math.max(this.extentRows, need.r);
    this.extentCols = this.extentCols > need.c + 200 ? need.c : Math.max(this.extentCols, need.c);
    const auto = this.autoHeights(s);
    // the row numbers and column letters (unless hidden), and the outline's buttons beside them
    const heads = s.viewOpts?.headings !== false;
    const symbols = s.viewOpts?.outlineSymbols !== false;
    const lr = symbols ? maxLevel(s, 'row') : 0, lc = symbols ? maxLevel(s, 'col') : 0;
    this.OW = lr ? (lr + 1) * OUTLINE_STEP + 4 : 0;
    this.OH = lc ? (lc + 1) * OUTLINE_STEP + 4 : 0;
    this.HW = this.OW + (heads ? HEAD_W : this.OH ? OUTLINE_STEP + 4 : 0);
    this.HH = this.OH + (heads ? HEAD_H : this.OW ? OUTLINE_STEP + 4 : 0);
    this.rowOutline = lr ? outlineGroups(s, 'row') : [];
    this.colOutline = lc ? outlineGroups(s, 'col') : [];
    const nr = Math.min(this.extentRows, MAX_ROWS), nc = Math.min(this.extentCols, MAX_COLS);
    const rowSize = (r: number) => (s.hiddenRows.has(r) ? 0 : (s.rowHeights.get(r) ?? auto.get(r) ?? DEFAULT_ROW_H) * z);
    const colSize = (c: number) => (s.hiddenCols.has(c) ? 0 : (s.colWidths.get(c) ?? DEFAULT_COL_W) * z);
    this.pageGrid = s.viewOpts?.layout === 'pageLayout' ? this.pagesFor(s, nr, nc, rowSize, colSize) : null;
    const pg = this.pageGrid;
    const gaps = (starts: number[], size: (i: number) => number, paper: number, before: number, after: number) => {
      const out = new Map<number, number>([[0, PAGE_GAP + before]]);
      let band = 0, k = 1;
      for (let i = 0; i < starts[starts.length - 1]; i++) {
        band += size(i);
        if (i + 1 === starts[k]) { out.set(i + 1, Math.max(PAGE_GAP + before + after, paper + PAGE_GAP - band)); band = 0; k++; }
      }
      return (i: number) => out.get(i) ?? 0;
    };
    this.rows = new Axis(nr, rowSize, DEFAULT_ROW_H * z, pg ? gaps(pg.rowStarts, rowSize, pg.paperH, pg.margins.top, pg.margins.bottom) : undefined);
    this.cols = new Axis(nc, colSize, DEFAULT_COL_W * z, pg ? gaps(pg.colStarts, colSize, pg.paperW, pg.margins.left, pg.margins.right) : undefined);
    this.cols.limit = MAX_COLS;
    if (this.apart) return;
    // a split window's lower pane is shorter, so it scrolls that much further
    // (frozen from a row further down: the rows above it are out of sight, so the window scrolls that much less)
    const { x0, y0, FX, FY } = this.frozen();
    this.spacer.style.width = `${x0 + this.cols.total - FX}px`;
    this.spacer.style.height = `${y0 + this.rows.total - FY}px`;
    // panes frozen from another row or column (Freeze Panes, Unfreeze Panes, their Undo and Redo):
    // scrolled by the difference, so the cells below and right of the frozen part stay where they were
    const seen = this.frozenSeen.get(s);
    if (seen && seen.frozen !== s.frozen && !this.pageGrid) {
      const sc = this.scroller;
      if (seen.FY !== FY) sc.scrollTop = Math.max(0, sc.scrollTop + seen.FY - FY);
      if (seen.FX !== FX) sc.scrollLeft = Math.max(0, sc.scrollLeft + seen.FX - FX);
    }
    this.frozenSeen.set(s, { frozen: s.frozen, FY, FX });
  }

  /** Page Layout view: pages cut from the paper size, margins and page breaks (at 100%, as the cells show). */
  private pagesFor(s: Sheet, nr: number, nc: number, rowSize: (r: number) => number, colSize: (c: number) => number): PageGrid {
    const ps = s.pageSetup;
    const paper = paperSize(ps, defaultPaper(navigator.language));
    const m = ps?.margins ?? DEFAULT_MARGINS;
    const z = this.zoom, px = (inch: number) => inch * 96 * z;
    const paperW = (paper.w / 0.75) * z, paperH = (paper.h / 0.75) * z;
    const margins = { left: px(m.left), right: px(m.right), top: px(m.top), bottom: px(m.bottom), header: px(m.header), footer: px(m.footer) };
    const cut = (n: number, size: (i: number) => number, room: number, manual: number[] | undefined) => {
      const breaks = new Set(ps?.fit ? [] : manual ?? []);
      const starts = [0];
      let used = 0;
      for (let i = 0; i < n; i++) {
        const sz = size(i);
        if (i > 0 && (breaks.has(i) || (used + sz > room + 0.01 && used > 0))) { starts.push(i); used = 0; }
        used += sz;
      }
      starts.push(n);
      return starts;
    };
    return {
      rowStarts: cut(nr, rowSize, Math.max(20, paperH - margins.top - margins.bottom), ps?.rowBreaks),
      colStarts: cut(nc, colSize, Math.max(20, paperW - margins.left - margins.right), ps?.colBreaks),
      paperW, paperH, margins,
    };
  }

  /**
   * How many rows and columns the grid needs now: those in use, those the selection reaches (a
   * whole column, row or sheet counts by its active cell: the million rows beyond aren't laid
   * out), the cell last scrolled to and the place in view.
   */
  private needed(s: Sheet): { r: number; c: number } {
    const reach = selReach(this.sel), sc = this.scroller;
    // (panes frozen from a row further down: the window shows that much further down)
    const { FY, FX } = this.frozen();
    return {
      r: Math.min(MAX_ROWS, Math.max(s.lastRow + 60, reach.r + 30, this.revealed.r + 30, this.rows.at(sc.scrollTop + FY + sc.clientHeight) + 60)),
      c: Math.min(MAX_COLS, Math.max(s.lastCol + 12, reach.c + 8, this.revealed.c + 8, this.cols.at(sc.scrollLeft + FX + sc.clientWidth) + 12)),
    };
  }

  /** Scrolling near the end makes more rows and columns; back near the start, a trip far down or across is let go. */
  private growExtent(): void {
    const sc = this.scroller;
    let grew = false;
    const { FY, FX } = this.sheet ? this.frozen() : { FY: 0, FX: 0 };
    if (sc.scrollTop + FY + sc.clientHeight > this.rows.total - 200 && this.extentRows < MAX_ROWS) { this.extentRows += 500; grew = true; }
    if (sc.scrollLeft + FX + sc.clientWidth > this.cols.total - 200 && this.extentCols < MAX_COLS) { this.extentCols += 20; grew = true; }
    if (!grew && this.sheet) {
      const need = this.needed(this.sheet);
      grew = this.extentRows > need.r + 5000 || this.extentCols > need.c + 200;
    }
    if (grew) { this.metricsKey = ''; this.layout(); }
  }

  /** The height of a row in pixels at 100% (as the grid shows it). */
  rowHeight(r: number): number {
    this.layout();
    return this.rows.size(r) / this.zoom;
  }

  /** Row heights and column widths in pixels at 100% as they are now, whichever sheet shows when they are asked. */
  sizesNow(): { row: (r: number) => number; col: (c: number) => number } {
    this.layout();
    const { rows, cols, zoom } = this;
    return { row: (r) => rows.size(r) / zoom, col: (c) => cols.size(c) / zoom };
  }

  colWidth(c: number): number {
    this.layout();
    return this.cols.size(c) / this.zoom;
  }

  /**
   * Where the panes are. Frozen rows and columns (ft to fr − 1 and fl to fc − 1; FH, FW pixels)
   * don't scroll; FY and FX are where on the sheet they start (the rows and columns before them
   * are out of sight, as when Excel freezes panes on a sheet scrolled down). A split window's upper
   * and left panes (SH, SW pixels) scroll on their own. x0 and y0 are where the part that scrolls
   * with the scroll bars starts on the screen, before frozen rows and columns.
   */
  private frozen(): { fr: number; fc: number; ft: number; fl: number; FH: number; FW: number; FY: number; FX: number; SH: number; SW: number; x0: number; y0: number } {
    const s = this.sheet!;
    // Page Layout view has no frozen or split panes (as in Excel)
    const paged = s.viewOpts?.layout === 'pageLayout';
    const fr = paged ? 0 : s.frozen.rows, fc = paged ? 0 : s.frozen.cols;
    const ft = fr ? Math.min(s.frozen.top ?? 0, fr - 1) : 0, fl = fc ? Math.min(s.frozen.left ?? 0, fc - 1) : 0;
    // (with nothing frozen the window shows from the sheet's edge: in Page Layout view that is above the first page's header)
    const FY = fr ? this.rows.pos(ft) : 0, FX = fc ? this.cols.pos(fl) : 0;
    const sp = !fr && !fc && !paged ? s.split : null;
    const vw = this.scroller.clientWidth || 800, vh = this.scroller.clientHeight || 600;
    // a split pane takes the height of its rows, but leaves room for the pane below it
    const SH = sp?.rows ? Math.max(8, Math.min(this.rows.pos(sp.rows), vh - this.HH - 60)) : 0;
    const SW = sp?.cols ? Math.max(8, Math.min(this.cols.pos(sp.cols), vw - this.HW - 60)) : 0;
    return { fr, fc, ft, fl, FH: fr ? this.rows.pos(fr) - FY : 0, FW: fc ? this.cols.pos(fc) - FX : 0, FY, FX, SH, SW, x0: this.HW + (SW ? SW + SPLIT_BAR : 0), y0: this.HH + (SH ? SH + SPLIT_BAR : 0) };
  }

  /** How far a split window's upper and left panes are scrolled. */
  private panes(): { top: number; left: number } {
    const s = this.sheet!;
    let p = this.paneScroll.get(s);
    if (!p) { p = { top: 0, left: 0 }; this.paneScroll.set(s, p); }
    return p;
  }

  /** The parts of the grid: frozen corner, frozen rows, frozen columns and the part that scrolls; or the two or four panes of a split window. */
  private regions(): Region[] {
    const vw = this.scroller.clientWidth, vh = this.scroller.clientHeight;
    const sx = this.scroller.scrollLeft, sy = this.scroller.scrollTop;
    const { fr, fc, ft, fl, FH, FW, FY, FX, SH, SW, x0, y0 } = this.frozen();
    const make = (x: number, y: number, w: number, h: number, ox: number, oy: number, rowsFrom: number, rowsTo: number | null, colsFrom: number, colsTo: number | null): Region => {
      const r1 = rowsTo === null ? this.rows.at(oy) : rowsFrom;
      const r2 = rowsTo === null ? this.rows.at(oy + h) : rowsTo;
      const c1 = colsTo === null ? this.cols.at(ox) : colsFrom;
      const c2 = colsTo === null ? this.cols.at(ox + w) : colsTo;
      return { x, y, w, h, ox, oy, r1: Math.max(r1, rowsFrom), r2, c1: Math.max(c1, colsFrom), c2, rlo: rowsFrom, rhi: rowsTo ?? Infinity, clo: colsFrom, chi: colsTo ?? Infinity };
    };
    const out: Region[] = [];
    const mainW = Math.max(0, vw - x0 - FW), mainH = Math.max(0, vh - y0 - FH);
    out.push(make(x0 + FW, y0 + FH, mainW, mainH, FX + FW + sx, FY + FH + sy, fr, null, fc, null));
    if (fr) out.push(make(x0 + FW, y0, mainW, FH, FX + FW + sx, FY, ft, fr - 1, fc, null));
    if (fc) out.push(make(x0, y0 + FH, FW, mainH, FX, FY + FH + sy, fr, null, fl, fc - 1));
    if (fr && fc) out.push(make(x0, y0, FW, FH, FX, FY, ft, fr - 1, fl, fc - 1));
    // a split: panes in a row scroll up and down together, panes in a column across together
    if (SH || SW) {
      const p = this.panes();
      if (SH) out.push(make(x0, this.HH, mainW, SH, sx, p.top, 0, null, 0, null));
      if (SW) out.push(make(this.HW, y0, SW, mainH, p.left, sy, 0, null, 0, null));
      if (SH && SW) out.push(make(this.HW, this.HH, SW, SH, p.left, p.top, 0, null, 0, null));
    }
    return out;
  }

  /** The part of the grid under a point (by its column alone over the column letters, by its row alone over the row numbers). */
  private regionAt(x: number, y: number, regions = this.regions()): Region {
    const inX = (g: Region) => x >= g.x && x < g.x + g.w, inY = (g: Region) => y >= g.y && y < g.y + g.h;
    if (y < this.HH && x >= this.HW) return regions.find(inX) ?? regions[0];
    if (x < this.HW && y >= this.HH) return regions.find(inY) ?? regions[0];
    return regions.find((g) => inX(g) && inY(g))
      // on a split bar or past the edge: the pane nearest
      ?? regions.find((g) => inX(g) && y >= g.y + g.h - SPLIT_BAR - 1) ?? regions.find((g) => inY(g) && x >= g.x + g.w - SPLIT_BAR - 1) ?? regions[0];
  }

  /** The cell at a point in the grid (view coordinates), and whether it's on a header. */
  private hit(x: number, y: number): { r: number; c: number; where: 'cell' | 'col' | 'row' | 'corner' } {
    const g = this.regionAt(x, y);
    const sheetX = x - g.x + g.ox, sheetY = y - g.y + g.oy;
    const c = this.cols.at(Math.max(0, sheetX)), r = this.rows.at(Math.max(0, sheetY));
    const where = x < this.HW && y < this.HH ? 'corner' : y < this.HH ? 'col' : x < this.HW ? 'row' : 'cell';
    return { r, c, where };
  }

  /** The split bar under a point (to drag), if any. */
  private splitBarAt(x: number, y: number): 'row' | 'col' | null {
    const { SH, SW, x0, y0 } = this.frozen();
    if (SH && y >= y0 - SPLIT_BAR - 1 && y <= y0 + 1 && x >= this.HW) return 'row';
    if (SW && x >= x0 - SPLIT_BAR - 1 && x <= x0 + 1 && y >= this.HH) return 'col';
    return null;
  }

  /** Where a cell is on the screen (view coordinates); null when it's scrolled out of sight. */
  cellRect(r: number, c: number): { x: number; y: number; w: number; h: number } | null {
    this.layout();
    const m = this.sheet?.mergeAt(r, c);
    const w = m ? this.cols.pos(m.c2 + 1) - this.cols.pos(m.c1) : this.cols.size(c);
    const h = m ? this.rows.pos(m.r2 + 1) - this.rows.pos(m.r1) : this.rows.size(r);
    // the pane it belongs in (the one that scrolls first), unless it is scrolled out of sight there
    for (const g of this.regions()) {
      if (r < g.rlo || r > g.rhi || c < g.clo || c > g.chi) continue;
      const x = g.x + this.cols.pos(c) - g.ox, y = g.y + this.rows.pos(r) - g.oy;
      if (x + w <= g.x || y + h <= g.y || x >= g.x + g.w || y >= g.y + g.h) continue;
      return { x, y, w, h };
    }
    return null;
  }

  /** Scroll so a cell can be seen. */
  reveal(r: number, c: number): void {
    // (room for the place scrolled to: a selection run to the end of the sheet still scrolls there)
    this.revealed = { r: Math.max(this.revealed.r, r), c: Math.max(this.revealed.c, c) };
    if (r + 30 > this.extentRows || c + 8 > this.extentCols) this.metricsKey = '';
    this.layout();
    const { fr, fc, FH, FW, FY, FX, x0, y0 } = this.frozen();
    const sc = this.scroller;
    const vw = sc.clientWidth - x0 - FW, vh = sc.clientHeight - y0 - FH;
    if (r >= fr) {
      // (the first row and column of Page Layout view: with the margins before them)
      const top = r ? this.rows.pos(r) - FH - FY : 0, bottom = this.rows.pos(r + 1) - FH - FY;
      if (top < sc.scrollTop) sc.scrollTop = top;
      else if (bottom > sc.scrollTop + vh) sc.scrollTop = Math.min(top, bottom - vh);
    }
    if (c >= fc) {
      const left = c ? this.cols.pos(c) - FW - FX : 0, right = this.cols.pos(c + 1) - FW - FX;
      if (left < sc.scrollLeft) sc.scrollLeft = left;
      else if (right > sc.scrollLeft + vw) sc.scrollLeft = Math.min(left, right - vw);
    }
  }

  // ---------------------------------------------------------------- drawing

  render(): void {
    // a dashboard sheet shows its tiles in place of the grid
    const dashSheet = this.sheet?.dashboard ? this.sheet : null;
    if (this.scroller.hidden !== !!dashSheet) this.scroller.hidden = !!dashSheet;
    this.dash.show(dashSheet);
    if (dashSheet) return;
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }

  /** The grid's canvas as last drawn (a template's picture is copied from it). */
  get picture(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Draw now (tests and screenshots). */
  draw(): void {
    const s = this.sheet;
    const vw = this.scroller.clientWidth, vh = this.scroller.clientHeight;
    if (!s || !vw || !vh) return;
    this.layout();
    const dpr = window.devicePixelRatio || 1;
    const cv = this.canvas;
    if (cv.width !== Math.round(vw * dpr) || cv.height !== Math.round(vh * dpr)) {
      cv.width = Math.round(vw * dpr);
      cv.height = Math.round(vh * dpr);
      cv.style.width = `${vw}px`;
      cv.style.height = `${vh}px`;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, vw, vh);
    this.pendingPictures = false;
    this.dropPictures();
    let budget = { n: 6 };
    const regions = this.regions();
    for (const g of regions) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(g.x, g.y, g.w, g.h);
      ctx.clip();
      this.drawRegion(g, budget);
      if (!this.bare) this.drawSelection(g);
      ctx.restore();
    }
    if (s.viewOpts?.layout === 'pageBreakPreview') for (const g of regions) this.drawBreakPreview(g);
    else if (this.showPageBreaks) for (const g of regions) this.drawPageBreaks(g);
    for (const g of regions) this.drawCharts(g);
    for (const g of regions) this.drawObjects(g);
    this.drawHeaders(regions);
    if (this.bare) { this.host.drawn?.(); return; }
    const { FH, FW, SH, SW, x0, y0 } = this.frozen();
    ctx.strokeStyle = '#9aa3b5';
    ctx.lineWidth = 1;
    if (FH) { ctx.beginPath(); ctx.moveTo(0, y0 + FH + 0.5); ctx.lineTo(vw, y0 + FH + 0.5); ctx.stroke(); }
    if (FW) { ctx.beginPath(); ctx.moveTo(x0 + FW + 0.5, 0); ctx.lineTo(x0 + FW + 0.5, vh); ctx.stroke(); }
    // a split window's bars, which can be dragged (or double-clicked to take the split away)
    ctx.fillStyle = '#c9ced8';
    if (SH) ctx.fillRect(0, y0 - SPLIT_BAR, vw, SPLIT_BAR);
    if (SW) ctx.fillRect(x0 - SPLIT_BAR, 0, SPLIT_BAR, vh);
    const bp = this.breakPreview;
    if (bp) {
      ctx.fillStyle = 'rgba(47, 91, 211, 0.7)';
      if (bp.axis === 'row') ctx.fillRect(0, bp.at - 1.5, vw, 3);
      else ctx.fillRect(bp.at - 1.5, 0, 3, vh);
    }
    const sp = this.splitPreview;
    if (sp) {
      ctx.fillStyle = 'rgba(80, 90, 110, 0.5)';
      if (sp.axis === 'row') ctx.fillRect(0, sp.at - 2, vw, SPLIT_BAR);
      else ctx.fillRect(sp.at - 2, 0, SPLIT_BAR, vh);
    }
    this.drawCircles(regions);
    this.drawDropButton();
    this.placePrompt();
    if (this.editing) this.placeInput();
    this.host.drawn?.();
    if (this.pendingPictures) this.render();
    budget = { n: 0 };
  }

  // ---------------------------------------------------------------- charts

  /** The charts of the sheet showing, with one being dragged in its new place. */
  private chartsShown(): Chart[] {
    const list = this.sheet?.charts ?? [];
    const p = this.chartPreview;
    return p ? list.map((c) => (c.id === p.id ? p : c)) : list;
  }

  /** The chart picked, if it is still there. */
  get selectedChart(): Chart | null {
    if (this.chartSel === null) return null;
    return this.sheet?.charts.find((c) => c.id === this.chartSel) ?? null;
  }

  /** Pick a chart (null: back to the cells). */
  pickChart(id: number | null): void {
    if (id === this.chartSel) return;
    this.chartSel = id;
    if (id !== null) this.objSel = null;
    this.render();
    this.host.changed();
  }

  /** Where a chart (or a picture, shape or text box) is on the sheet, in pixels at this zoom. */
  private sheetBox(c: Floating): Box {
    this.layout();
    const z = this.zoom;
    return { x: this.cols.pos(c.at.col) + c.at.dx * z, y: this.rows.pos(c.at.row) + c.at.dy * z, w: c.w * z, h: c.h * z };
  }

  /**
   * Where it is on the screen (view coordinates) as one part of the grid shows it. As in Excel,
   * each part shows what lies over its own rows and columns: of a chart that starts in a frozen
   * row, the top stays there and the rest scrolls with the cells under it.
   */
  private boxIn(g: Region, c: Floating): Box {
    const b = this.sheetBox(c);
    return { ...b, x: b.x - g.ox + g.x, y: b.y - g.oy + g.y };
  }

  /** Where it is on the screen (view coordinates): in the part of the grid that shows most of it. */
  chartBox(c: Floating): Box {
    this.layout();
    let best: Box | null = null, most = 0;
    const regions = this.regions();
    for (const g of regions) {
      const b = this.boxIn(g, c);
      const area = Math.max(0, Math.min(b.x + b.w, g.x + g.w) - Math.max(b.x, g.x)) * Math.max(0, Math.min(b.y + b.h, g.y + g.h) - Math.max(b.y, g.y));
      if (area > most) { most = area; best = b; }
    }
    return best ?? this.boxIn(regions[0], c);
  }

  /** The cell and offset (pixels at 100%) of a point on the sheet, for placing a chart. */
  anchorAt(sheetX: number, sheetY: number): Chart['at'] {
    const col = this.cols.at(Math.max(0, sheetX)), row = this.rows.at(Math.max(0, sheetY));
    return { row, col, dx: Math.max(0, (sheetX - this.cols.pos(col)) / this.zoom), dy: Math.max(0, (sheetY - this.rows.pos(row)) / this.zoom) };
  }

  /** The column of the cell whose text shows at `x` in this cell: its own, or for an empty one that of a text beside it too long for its cell (as drawText runs it on). */
  private spilledFrom(row: number, col: number, x: number): number {
    const s = this.sheet!, empty = (c: number) => freeForText(s, row, c);
    let c = col;
    // (a hidden column shows none of its text)
    while (c > 0 && col - c < 60 && (empty(c) || (c !== col && s.hiddenCols.has(c)))) c--; // bounded: 60 columns, as far as a text runs on
    // (its own text's, or one set to the right or centered in a cell to its right)
    const reaches = (at: number): boolean => {
      const as = at === col ? null : runsAs(s, row, at);
      if (!as || (at < col ? as === 'right' : as === 'left')) return false;
      const over = this.runningWidth(row, at) * this.zoom - this.cols.size(at);
      const side = as === 'center' ? over / 2 : over;
      return over > 0 && (at < col ? x <= this.cols.pos(at + 1) + side : x >= this.cols.pos(at) - side);
    };
    if (reaches(c)) return c;
    let d = col;
    while (d < MAX_COLS - 1 && d - col < 60 && (empty(d) || (d !== col && s.hiddenCols.has(d)))) d++; // bounded: 60 columns, as above
    return reaches(d) ? d : col;
  }

  /** The cells with something in them that a line on the sheet is over (its points evenly apart, in the sheet's own pixels), merged ones whole; none where less than half of it is over such cells. */
  cellsUnder(stroke: { x: number; y: number }[]): Range[] {
    const s = this.sheet, by = new Map<string, { area: Range; n: number }>();
    if (!s || stroke.length < 2) return [];
    // (a chart, picture or shape is over the cells: a line on it is a mark on it)
    const boxOf = (o: Chart | SheetObject): Box => ({ x: this.cols.pos(o.at.col) + o.at.dx * this.zoom, y: this.rows.pos(o.at.row) + o.at.dy * this.zoom, w: o.w * this.zoom, h: o.h * this.zoom });
    const charts = s.charts.map(boxOf), objects = this.objectsShown().filter((o) => !isSheetInk(o)).map((o) => ({ o, b: boxOf(o) }));
    for (const p of stroke) {
      const x = p.x * this.zoom, y = p.y * this.zoom;
      if (charts.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || objects.some(({ o, b }) => this.onObject(o, b, x, y))) continue;
      const { row, col: on } = this.anchorAt(x, y), col = this.spilledFrom(row, on, x), area = s.mergeAt(row, col) ?? { r1: row, c1: col, r2: row, c2: col };
      const key = `${area.r1},${area.c1}`, had = by.get(key);
      if (had) had.n++; else by.set(key, { area, n: 1 });
    }
    let len = 0, on = 0;
    for (let i = 1; i < stroke.length; i++) len += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
    const out: Range[] = [];
    for (const { area, n } of by.values()) {
      const cell = s.cell(area.r1, area.c1);
      if (!cell?.structure && !s.shownText(area.r1, area.c1)) continue;
      // (a corner only brushed past is not one it was drawn over)
      const w = this.cols.pos(area.c2 + 1) - this.cols.pos(area.c1), h = this.rows.pos(area.r2 + 1) - this.rows.pos(area.r1);
      if ((n / stroke.length) * len * this.zoom >= Math.min(w, h, len * this.zoom) * 0.3) { out.push(area); on += n; }
    }
    return on * 2 >= stroke.length ? out : [];
  }

  /** A new chart moved down below any chart it would cover. */
  clearOfCharts(c: Chart, sheet = this.sheet!, widths?: Map<number, number>): Chart {
    // (another sheet than the one showing: by its own columns and rows, not this one's; with the
    // column widths the command is about to set, by those)
    if (sheet !== this.sheet || widths?.size) return clearOfChartsOn(c, sheet, this.autoHeights(sheet), widths);
    let cur = c;
    const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (let k = 0; k < 50; k++) {
      const b = this.sheetBox(cur);
      const hit = sheet.charts.find((o) => o.id !== cur.id && overlap(b, this.sheetBox(o)));
      if (!hit) break;
      const ob = this.sheetBox(hit);
      cur = { ...cur, at: this.anchorAt(b.x, ob.y + ob.h + 12 * this.zoom) };
    }
    return cur;
  }

  /** A chart drawn at the screen's resolution, kept until its data or settings change. */
  private chartPicture(c: Chart): { canvas: HTMLCanvasElement; hits: ChartHits } {
    const s = this.sheet!;
    const dpr = window.devicePixelRatio || 1;
    // (a chart far larger than the screen is drawn at a lower resolution: a canvas past what the browser can hold stays blank)
    const scale = Math.min(this.zoom * dpr, CHART_SIDE / Math.max(c.w, c.h, 1), Math.sqrt(CHART_PIXELS / Math.max(c.w * c.h, 1)));
    // (the values of every sheet, as worked out: chemistry answers arriving change them without an edit)
    // (and the unit fits give their energies in, a setting)
    const key = `${s.uid}|${this.wb!.edits}|${scale}|${fitEnergyUnit()}|${this.wb!.sheets.map((x) => `${x.values.size}.${x.valuesGen}`).join(',')}`;
    const got = this.chartCache.get(c.id);
    // (moved, by dragging or an arrow key, it is the same picture somewhere else)
    if (got && got.key === key && got.hits && samePicture(got.chart, c)) {
      got.chart = c;
      // (the one shown last goes last)
      this.chartCache.delete(c.id);
      this.chartCache.set(c.id, got);
      return got;
    }
    const canvas = got?.canvas ?? document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(c.w * scale));
    canvas.height = Math.max(1, Math.round(c.h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, c.w, c.h);
    const hits = drawChart(ctx, c, chartData(this.wb!, s, c), c.w, c.h);
    const entry = { key, chart: c, canvas, hits };
    this.chartCache.delete(c.id);
    this.chartCache.set(c.id, entry);
    // (the pictures drawn longest ago go first once they come to too much memory)
    let held = 0;
    for (const x of this.chartCache.values()) held += x.canvas.width * x.canvas.height;
    for (const [id, x] of this.chartCache) {
      if (held <= CHARTS_HELD || id === c.id) break;
      held -= x.canvas.width * x.canvas.height;
      this.chartCache.delete(id);
    }
    return entry;
  }

  /** Let go of the pictures of charts no longer in the workbook (deleted, or undone). */
  private dropPictures(): void {
    if (!this.chartCache.size) return;
    const there = new Set(this.wb!.sheets.flatMap((x) => x.charts.map((c) => c.id)));
    for (const id of [...this.chartCache.keys()]) if (!there.has(id)) this.chartCache.delete(id);
  }

  /** The fitted lines and plot area of a chart as last drawn (for the side panel). */
  chartHits(id: number): ChartHits | null {
    return this.chartCache.get(id)?.hits ?? null;
  }

  private drawCharts(g: Region): void {
    const charts = this.chartsShown();
    if (!charts.length) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    for (const c of charts) {
      const b = this.boxIn(g, c);
      if (b.x > g.x + g.w || b.y > g.y + g.h || b.x + b.w < g.x || b.y + b.h < g.y) continue;
      const pic = this.chartPicture(c);
      ctx.drawImage(pic.canvas, b.x, b.y, b.w, b.h);
      if (c.id === this.chartSel) {
        const acc = this.accent();
        ctx.strokeStyle = acc;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w) - 1, Math.round(b.h) - 1);
        ctx.fillStyle = '#ffffff';
        for (const [hx, hy] of this.handlePoints(b)) {
          ctx.fillRect(hx - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE);
          ctx.strokeRect(hx - HANDLE / 2 + 0.5, hy - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1);
        }
      }
    }
    ctx.restore();
  }

  private handlePoints(b: Box): [number, number, string][] {
    const { x, y, w, h } = b;
    return [[x, y, 'nw'], [x + w / 2, y, 'n'], [x + w, y, 'ne'], [x + w, y + h / 2, 'e'], [x + w, y + h, 'se'], [x + w / 2, y + h, 's'], [x, y + h, 'sw'], [x, y + h / 2, 'w']];
  }

  /** The chart under a point (the top one), and which part of it. */
  private chartAt(x: number, y: number): { chart: Chart; how: Extract<Drag, { kind: 'chart' }>['how']; series?: number } | null {
    if (x < this.HW || y < this.HH) return null;
    const charts = this.chartsShown();
    if (!charts.length) return null;
    const g = this.regionAt(x, y);
    for (let i = charts.length - 1; i >= 0; i--) {
      const c = charts[i];
      const b = this.boxIn(g, c);
      if (c.id === this.chartSel) {
        for (const [hx, hy, how] of this.handlePoints(b)) {
          if (Math.abs(x - hx) <= HANDLE && Math.abs(y - hy) <= HANDLE) return { chart: c, how: how as 'n' };
        }
      }
      if (x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h) continue;
      const hits = this.chartCache.get(c.id)?.hits;
      if (hits && c.id === this.chartSel) {
        const lx = (x - b.x) / this.zoom, ly = (y - b.y) / this.zoom;
        for (const l of hits.fitLabels) {
          if (lx >= l.box.x && lx <= l.box.x + l.box.w && ly >= l.box.y && ly <= l.box.y + l.box.h) return { chart: c, how: 'label', series: l.series };
        }
      }
      return { chart: c, how: 'move' };
    }
    return null;
  }

  /** A click on a selected treemap or decomposition tree: drill or expand to where the part clicked leads. */
  private openChartPart(c: Chart, x: number, y: number): void {
    const drawn = this.chartCache.get(c.id);
    const box = this.boxIn(this.regionAt(x, y), c);
    const to = drawn ? hitPart(drawn.hits, (x - box.x) / this.zoom, (y - box.y) / this.zoom)?.drill : undefined;
    if (!to) return;
    const { path: _from, ...closed } = c;
    const label = c.kind === 'decomp' ? (to.length ? 'Expand Tree' : 'Collapse Tree') : to.length > (c.path?.length ?? 0) ? 'Drill Down' : 'Drill Up';
    this.replaceChart(to.length ? { ...closed, path: to } : closed, label);
  }

  private dragChart(d: Extract<Drag, { kind: 'chart' }>, x: number, y: number): void {
    const z = this.zoom, o = d.orig;
    const dx = (x - d.x0) / z, dy = (y - d.y0) / z;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    const box = this.sheetBox(o);
    let next: Chart;
    if (d.how === 'label') {
      const hits = this.chartCache.get(o.id)?.hits;
      const lab = hits?.fitLabels.find((l) => l.series === d.series);
      if (!hits || !lab) return;
      const s = o.series[d.series!];
      const fx = (lab.box.x + 2 + dx - hits.plot.x) / hits.plot.w, fy = (lab.box.y + 2 + dy - hits.plot.y) / hits.plot.h;
      next = { ...o, series: o.series.map((x2, i) => (i === d.series ? { ...s, fit: { ...s.fit!, labelAt: { x: fx, y: fy } } } : x2)) };
    } else if (d.how === 'move') {
      next = { ...o, at: this.anchorAt(box.x + dx * z, box.y + dy * z) };
    } else {
      let { x: bx, y: by, w, h } = { x: box.x, y: box.y, w: o.w, h: o.h };
      const min = 80;
      if (d.how.includes('e')) w = Math.max(min, o.w + dx);
      if (d.how.includes('s')) h = Math.max(min, o.h + dy);
      if (d.how.includes('w')) { const nw = Math.max(min, o.w - dx); bx += (o.w - nw) * z; w = nw; }
      if (d.how.includes('n')) { const nh = Math.max(min, o.h - dy); by += (o.h - nh) * z; h = nh; }
      next = { ...o, at: this.anchorAt(bx, by), w: Math.round(w), h: Math.round(h) };
      this.host.flash(`${Math.round(w)} × ${Math.round(h)} pixels`, 800);
    }
    this.chartPreview = next;
    this.render();
  }

  /** Put a changed chart in the sheet (one undo step). */
  replaceChart(c: Chart, label = 'Change Chart'): void {
    const s = this.sheet!;
    this.wb!.edit(label, () => s.setCharts(s.charts.map((x) => (x.id === c.id ? c : x))), this.place());
    this.render();
  }

  deleteChart(id = this.chartSel): void {
    const s = this.sheet;
    if (id === null || !s) return;
    this.wb!.edit('Delete Chart', () => s.setCharts(s.charts.filter((c) => c.id !== id)), this.place());
    if (this.chartSel === id) this.chartSel = null;
    this.render();
    this.host.changed();
  }

  /** Keys while a chart is picked: Delete removes it, arrows nudge it, Esc goes back to the cells. */
  private chartKey(e: KeyboardEvent): boolean {
    const c = this.selectedChart;
    if (!c) { this.chartSel = null; return false; }
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); this.deleteChart(); return true; }
    if (k === 'Escape') { e.preventDefault(); this.pickChart(null); return true; }
    const arrows: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (arrows[k]) {
      e.preventDefault();
      const step = pageNudge(e.shiftKey);
      const b = this.sheetBox(c);
      this.replaceChart({ ...c, at: this.anchorAt(b.x + arrows[k][0] * step * this.zoom, b.y + arrows[k][1] * step * this.zoom) }, 'Move Chart');
      return true;
    }
    if (k === 'Enter' && this.host.editChart) { e.preventDefault(); this.host.editChart(c.id); return true; }
    if (this.host.key(e)) { e.preventDefault(); return true; }
    if (k.length === 1 && !e.ctrlKey && !e.metaKey) e.preventDefault();
    return true;
  }

  // ---------------------------------------------------------------- pictures, shapes and text boxes

  private objectsShown(): SheetObject[] {
    const list = this.sheet?.objects ?? [];
    const p = this.objPreview;
    return p ? list.map((o) => (o.id === p.id ? p : o)) : list;
  }

  get selectedObject(): SheetObject | null {
    if (this.objSel === null) return null;
    return this.sheet?.objects.find((o) => o.id === this.objSel) ?? null;
  }

  /** Pick a picture, shape or text box (null: back to the cells). */
  pickObject(id: number | null): void {
    if (id === this.objSel) return;
    this.objSel = id;
    if (id !== null) this.chartSel = null;
    this.render();
    this.host.changed();
  }

  /** Where a new object goes: by the active cell, in sight. */
  newObjectPlace(): Chart['at'] {
    const { r, c } = this.sel.active;
    return { row: r, col: c, dx: 8, dy: 4 };
  }

  private objectImage(src: string): HTMLImageElement | null {
    // (a view with no workbook yet, such as a picture drawn on its own, keeps them on the view)
    const wb = this.wb;
    let mine = wb ? this.objImages.get(wb) : this.looseImages;
    if (!mine) this.objImages.set(wb!, mine = new Map());
    let img = mine.get(src);
    if (!img) {
      img = new Image();
      img.onload = () => this.render();
      // (an EMF as its SVG; a kind no page shows isn't asked for, and stays a gray box)
      const shown = pictureShown(src);
      if (shown) img.src = shown;
      mine.set(src, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  /** The objects the pictures were last looked over for. */
  private imagesFor: readonly SheetObject[] | null = null;
  /** Lets go of the pictures no sheet holds any more, when the objects showing have changed (Undo reads one again). */
  private dropImages(): void {
    const wb = this.wb, mine = wb && this.objImages.get(wb), now = this.sheet?.objects ?? null;
    if (!mine || this.imagesFor === now) return;
    this.imagesFor = now;
    const held = new Set(wb.sheets.flatMap((s) => s.objects.map((o) => o.src)));
    for (const was of [...mine.keys()]) if (!held.has(was)) mine.delete(was);
  }

  private drawObjects(g: Region): void {
    this.dropImages();
    const list = this.objectsShown();
    if (!list.length) return;
    const ctx = this.ctx, z = this.zoom;
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    const ink = this.inkPreview;
    for (const o of list) {
      const b = this.boxIn(g, o);
      // ink being dragged, or rubbed out
      if (ink?.ids.has(o.id)) { if (ink.hide) continue; b.x += (ink.dx / 0.75) * z; b.y += (ink.dy / 0.75) * z; }
      if (b.x > g.x + g.w + 50 || b.y > g.y + g.h + 50 || b.x + b.w < g.x - 50 || b.y + b.h < g.y - 50) continue;
     ctx.save();
      ctx.translate(b.x, b.y);
      if (o.rot) { ctx.translate(b.w / 2, b.h / 2); ctx.rotate((o.rot * Math.PI) / 180); ctx.translate(-b.w / 2, -b.h / 2); }
      this.paintObject(ctx, o, z);
      ctx.restore();
      if (o.id === this.objSel) this.drawObjectHandles(o, b);
    }
    ctx.restore();
  }

  /** One object drawn at the origin, `z` pixels to each pixel at 100%. */
  paintObject(ctx: CanvasRenderingContext2D, o: SheetObject, z: number): void {
    const look = objectLook(o);
    const w = o.w * z, h = o.h * z;
    const lw = Math.max(0.5, (look.lineW * 4) / 3 * z);
    if (o.kind === 'picture') {
      const img = o.src ? this.objectImage(o.src) : null;
      const c = pictureCrop(o);
      const clip = pictureClip(o);
      // (a flipped picture is mirrored whole, its clip shape too: a:xfrm flipH and flipV, ECMA-376 Part 1 §20.1.7.6)
      const flipped = !!(o.flipH || o.flipV);
      if (flipped) {
        ctx.save();
        ctx.translate(o.flipH ? w : 0, o.flipV ? h : 0);
        ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
      }
      if (clip) {
        ctx.save();
        ctx.beginPath();
        traceShape(ctx, clip, 0, 0, w, h);
        ctx.clip();
      }
      if (img && c && img.naturalWidth && img.naturalHeight) {
        // only the part the crop keeps, stretched over the box (or, for an inset side, short of it)
        const r = cropDrawRect(c, img.naturalWidth, img.naturalHeight, w, h);
        ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
      } else if (img) ctx.drawImage(img, 0, 0, w, h);
      else { ctx.fillStyle = NO_PICTURE; ctx.fillRect(0, 0, w, h); }
      if (clip) ctx.restore();
      if (look.line !== 'none') {
        ctx.strokeStyle = look.line;
        ctx.lineWidth = lw;
        if (clip) { ctx.beginPath(); traceShape(ctx, clip, 0, 0, w, h); ctx.stroke(); }
        else ctx.strokeRect(0, 0, w, h);
      }
      if (flipped) ctx.restore();
      return;
    }
    if (isLine(o)) {
      const [x1, y1, x2, y2] = lineEnds(o, w, h);
      ctx.strokeStyle = look.line;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      const head = arrowHead(o, w, h, lw);
      if (head) { ctx.fillStyle = look.line; ctx.fill(new Path2D(head)); }
      return;
    }
    if (isSheetInk(o)) {
      ctx.globalAlpha *= 1 - (o.clear ?? 0);
      ctx.strokeStyle = look.line;
      ctx.lineWidth = (look.lineW * 4) / 3 * z;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(sheetInkPath(o, z)));
      return;
    }
    const path = new Path2D(shapePath(o.shape ?? 'rect', w, h));
    // (a flipped shape's outline is mirrored about the center of its box, as a picture is; its text is not, but a vertical flip turns it upside down, as Office has it)
    ctx.save();
    if (o.flipH || o.flipV) { ctx.translate(o.flipH ? w : 0, o.flipV ? h : 0); ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1); }
    if (look.fill !== 'none') { ctx.fillStyle = look.fill; ctx.fill(path); }
    if (look.line !== 'none') { ctx.strokeStyle = look.line; ctx.lineWidth = lw; ctx.stroke(path); }
    ctx.restore();
    if (o.text) {
      const size = ((o.size ?? 11) * 96) / 72 * z;
      const font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${size.toFixed(2)}px ${o.font ? `"${o.font}", ` : ''}${CELL_FONT}`;
      const pad = 7 * z;
      const lines = this.wrapLines(o.text, font, Math.max(4, w - 2 * pad));
      const lh = size * 1.2;
      const align = o.align ?? (o.kind === 'text' ? 'left' : 'center');
      const valign = o.valign ?? (o.kind === 'text' ? 'top' : 'middle');
      const total = lines.length * lh;
      let y = valign === 'top' ? pad * 0.6 : valign === 'bottom' ? h - pad * 0.6 - total : (h - total) / 2;
      ctx.save();
      if (o.flipV) { ctx.translate(w, h); ctx.rotate(Math.PI); }
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      ctx.font = font;
      ctx.fillStyle = look.color;
      ctx.textBaseline = 'top';
      ctx.textAlign = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
      const x = align === 'center' ? w / 2 : align === 'right' ? w - pad : pad;
      for (const line of lines) { ctx.fillText(line, x, y + size * 0.1); y += lh; }
      ctx.restore();
    }
  }

  private objectHandles(o: SheetObject, b: Box): [number, number, Handle][] {
    if (isLine(o)) {
      const [x1, y1, x2, y2] = lineEnds(o, b.w, b.h);
      return [[b.x + x1, b.y + y1, 'start'], [b.x + x2, b.y + y2, 'end']];
    }
    return this.handlePoints(b) as [number, number, Handle][];
  }

  private drawObjectHandles(o: SheetObject, b: Box): void {
    const ctx = this.ctx;
    ctx.strokeStyle = this.accent();
    ctx.lineWidth = 1.5;
    ctx.setLineDash(isLine(o) ? [] : [4, 3]);
    if (!isLine(o)) ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w) - 1, Math.round(b.h) - 1);
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    for (const [hx, hy] of this.objectHandles(o, b)) {
      ctx.beginPath();
      ctx.arc(hx, hy, HANDLE / 2 + 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  /** The object under a point (the top one), and which handle. */
  private objectAt(x: number, y: number): { o: SheetObject; how: Handle } | null {
    if (x < this.HW || y < this.HH) return null;
    const list = this.objectsShown();
    if (!list.length) return null;
    const g = this.regionAt(x, y);
    const sel = list.find((o) => o.id === this.objSel);
    if (sel) {
      for (const [hx, hy, how] of this.objectHandles(sel, this.boxIn(g, sel))) if (Math.abs(x - hx) <= HANDLE && Math.abs(y - hy) <= HANDLE) return { o: sel, how };
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (this.onObject(o, this.boxIn(g, o), x, y)) return { o, how: 'move' };
    }
    return null;
  }

  /** Whether a point is on an object whose box is `b`: on a line's own line, and in any other's box as it is turned. */
  private onObject(o: SheetObject, b: Box, x: number, y: number): boolean {
    if (isLine(o)) {
      const [x1, y1, x2, y2] = lineEnds(o, b.w, b.h);
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - b.x - x1) * dx + (y - b.y - y1) * dy) / len2));
      return Math.hypot(b.x + x1 + t * dx - x, b.y + y1 + t * dy - y) <= 5;
    }
    // (ink is clicked on its line, so the cells under its box can still be clicked)
    if (isSheetInk(o)) {
      const k = 0.75 / this.zoom, at = { x: (x - b.x) * k, y: (y - b.y) * k };
      return lineNear(turnedInk(o), sheetInkLine(o).width, at, 4 * k);
    }
    // a point turned back by the object's turn, to test against its box
    let px = x, py = y;
    if (o.rot) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (-o.rot * Math.PI) / 180;
      px = cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
      py = cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
    }
    return px >= b.x && py >= b.y && px <= b.x + b.w && py <= b.y + b.h;
  }

  /** Lines of ink shown moved, or not at all, while the Draw tab's tools drag or rub them out. */
  inkPreview: InkPreview | null = null;

  /** Whether a point in the window is on the cells (not on the headers). */
  onCells(clientX: number, clientY: number): boolean {
    const b = this.scroller.getBoundingClientRect();
    return clientX - b.left > this.HW && clientY - b.top > this.HH;
  }

  /** The pane a point in the window is in (frozen or scrolled, or a split window's), as `sheetPoint` takes it. */
  paneAt(clientX: number, clientY: number): number {
    const b = this.scroller.getBoundingClientRect(), all = this.regions();
    return all.indexOf(this.regionAt(clientX - b.left, clientY - b.top, all));
  }

  /** A point in the window as a point on the sheet (pixels at 100%), measured in the pane it is in, or in `pane`. */
  sheetPoint(clientX: number, clientY: number, pane = this.paneAt(clientX, clientY)): { x: number; y: number } {
    const b = this.scroller.getBoundingClientRect(), all = this.regions(), g = all[pane] ?? all[0];
    return { x: (clientX - b.left - g.x + g.ox) / this.zoom, y: (clientY - b.top - g.y + g.oy) / this.zoom };
  }

  /** A point on the sheet measured in `pane` (sheetPoint), measured instead in the pane it is seen in: a line drawn from frozen rows or columns out over the others. */
  pointSeen(p: { x: number; y: number }, pane: number): { x: number; y: number } {
    const b = this.scroller.getBoundingClientRect(), all = this.regions(), g = all[pane] ?? all[0];
    return this.sheetPoint(b.left + p.x * this.zoom - g.ox + g.x, b.top + p.y * this.zoom - g.oy + g.y);
  }

  /** A point on the sheet (pixels at 100%) in the window: in the pane that shows it, else where the scrolled one would. */
  windowPoint(x: number, y: number): { x: number; y: number } {
    const b = this.scroller.getBoundingClientRect(), all = this.regions();
    const on = (g: Region) => ({ x: x * this.zoom - g.ox + g.x, y: y * this.zoom - g.oy + g.y });
    const g = all.find((q) => { const p = on(q); return p.x >= q.x && p.x < q.x + q.w && p.y >= q.y && p.y < q.y + q.h; }) ?? all[0];
    return { x: b.left + on(g).x, y: b.top + on(g).y };
  }

  /** Where an object's top left corner is on the sheet (pixels at 100%). */
  placeOf(o: Pick<SheetObject, 'at'>): { x: number; y: number } {
    return { x: this.cols.pos(o.at.col) / this.zoom + o.at.dx, y: this.rows.pos(o.at.row) / this.zoom + o.at.dy };
  }

  /** The cell an object's top left corner is in once it has moved so far (pixels at 100%). */
  anchorMoved(o: Pick<SheetObject, 'at'>, dx: number, dy: number): SheetObject['at'] {
    const p = this.placeOf(o);
    return this.anchorAt((p.x + dx) * this.zoom, (p.y + dy) * this.zoom);
  }

  /** Every object on the sheet changed as one step of Undo. */
  setObjects(label: string, change: (list: SheetObject[]) => SheetObject[]): void {
    const s = this.sheet;
    if (!s) return;
    this.wb!.edit(label, () => s.setObjects(change(s.objects)), this.place());
    this.render();
  }

  private dragObject(d: Extract<Drag, { kind: 'object' }>, x: number, y: number, shift: boolean): void {
    const z = this.zoom, o = d.orig;
    const dx = (x - d.x0) / z, dy = (y - d.y0) / z;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    const box = this.sheetBox(o);
    let next: SheetObject;
    if (d.how === 'move') {
      next = { ...o, at: this.anchorAt(box.x + dx * z, box.y + dy * z) };
    } else if (d.how === 'start' || d.how === 'end') {
      // a line's end moves; the box is made again round both ends
      const [x1, y1, x2, y2] = lineEnds(o, o.w, o.h);
      let a = { x: x1, y: y1 }, b = { x: x2, y: y2 };
      if (d.how === 'start') a = { x: x1 + dx, y: y1 + dy }; else b = { x: x2 + dx, y: y2 + dy };
      const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
      const flipH = a.x > b.x, flipV = a.y > b.y;
      next = { ...o, at: this.anchorAt(box.x + left * z, box.y + top * z), w: Math.max(1, Math.round(Math.abs(b.x - a.x))), h: Math.max(1, Math.round(Math.abs(b.y - a.y))), flipH: flipH || undefined, flipV: flipV || undefined };
    } else {
      let bx = box.x, by = box.y, w = o.w, h = o.h;
      const min = 8;
      if (d.how.includes('e')) w = Math.max(min, o.w + dx);
      if (d.how.includes('s')) h = Math.max(min, o.h + dy);
      if (d.how.includes('w')) w = Math.max(min, o.w - dx);
      if (d.how.includes('n')) h = Math.max(min, o.h - dy);
      // pictures keep their shape from a corner (Shift does it for shapes)
      if (d.how.length === 2 && (o.kind === 'picture') !== shift) {
        const k = Math.max(w / o.w, h / o.h);
        w = Math.max(min, o.w * k); h = Math.max(min, o.h * k);
      }
      if (d.how.includes('w')) bx += (o.w - w) * z;
      if (d.how.includes('n')) by += (o.h - h) * z;
      next = { ...o, at: this.anchorAt(bx, by), w: Math.round(w), h: Math.round(h) };
      this.host.flash(`${Math.round(w)} × ${Math.round(h)} pixels`, 800);
    }
    this.objPreview = next;
    this.render();
  }

  /** Put a changed object in the sheet (one undo step). */
  replaceObject(o: SheetObject, label = 'Change Shape'): void {
    const s = this.sheet!;
    this.wb!.edit(label, () => s.setObjects(s.objects.map((x) => (x.id === o.id ? o : x))), this.place());
    this.render();
    this.host.changed();
  }

  deleteObject(id = this.objSel): void {
    const s = this.sheet;
    if (id === null || !s) return;
    const o = s.objects.find((x) => x.id === id);
    this.wb!.edit(`Delete ${o?.kind === 'picture' ? 'Picture' : o?.kind === 'text' ? 'Text Box' : isSheetInk(o) ? 'Ink' : 'Shape'}`, () => s.setObjects(s.objects.filter((x) => x.id !== id)), this.place());
    if (this.objSel === id) this.objSel = null;
    this.render();
    this.host.changed();
  }

  /** Keys while an object is picked: Delete, arrows to nudge, Esc back to the cells, Enter or F2 to change its text. */
  private objectKey(e: KeyboardEvent): boolean {
    const o = this.selectedObject;
    if (!o) { this.objSel = null; return false; }
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); this.deleteObject(); return true; }
    if (k === 'Escape') { e.preventDefault(); this.pickObject(null); return true; }
    const arrows: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (arrows[k]) {
      e.preventDefault();
      const step = pageNudge(e.shiftKey) * this.zoom;
      const b = this.sheetBox(o);
      this.replaceObject({ ...o, at: this.anchorAt(b.x + arrows[k][0] * step, b.y + arrows[k][1] * step) }, 'Move');
      return true;
    }
    if ((k === 'Enter' || k === 'F2') && o.kind !== 'picture' && !isLine(o) && !isSheetInk(o)) { e.preventDefault(); this.host.editObject?.(o.id); return true; }
    if (this.host.key(e)) { e.preventDefault(); return true; }
    if (k.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this.host.typeInObject?.(o.id, k);
    }
    return true;
  }

  // ---------------------------------------------------------------- page breaks

  /** The cells that print, found once after each change (Page Layout asks at every draw). */
  private printedNow(s: Sheet): Range | null {
    const key = `${s.uid}|${this.wb!.edits}|${s.valuesGen}`;
    if (this.printedCache?.key !== key) this.printedCache = { key, range: printedCells(s) };
    return this.printedCache.range;
  }
  private printedCache: { key: string; range: Range | null } | null = null;

  private pageBreaks(): NonNullable<SheetView['breakCache']> {
    const s = this.sheet!;
    const key = `${s.uid}|${this.wb!.edits}`;
    if (this.breakCache?.key === key) return this.breakCache;
    const p = sheetPages(s, sheetSizes(s, (r) => this.rowHeight(r)), defaultPaper(navigator.language), (r, c) => this.runningWidth(r, c));
    const { rows, cols, innerRows, innerCols } = breakLines(p);
    this.breakCache = { key, rows, cols, manualRows: new Set(s.pageSetup?.fit ? [] : s.pageSetup?.rowBreaks ?? []), manualCols: new Set(s.pageSetup?.fit ? [] : s.pageSetup?.colBreaks ?? []), blocks: p.blocks, innerRows, innerCols };
    return this.breakCache;
  }

  /**
   * Page Break Preview: what doesn't print greyed, each page's number over it, and the breaks as
   * blue lines (dashed where Excel put them, solid where put by hand or at the edge of what prints).
   */
  private drawBreakPreview(g: Region): void {
    const b = this.pageBreaks();
    const ctx = this.ctx;
    const X = (c: number) => g.x + this.cols.pos(c) - g.ox;
    const Y = (r: number) => g.y + this.rows.pos(r) - g.oy;
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    // (only the pages in view: a print area can be millions)
    const shown = b.blocks.flatMap((x) => [...pagesWithin(x, [g.r1, g.r2], [g.c1, g.c2])]);
    const box = (p: Pick<PrintPage, 'rows' | 'cols'>) => ({ x: X(p.cols[0]), y: Y(p.rows[0]), w: X(p.cols[1] + 1) - X(p.cols[0]), h: Y(p.rows[1] + 1) - Y(p.rows[0]) });
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    for (const { rows, cols } of b.blocks) {
      if (!rows.length || !cols.length) continue;
      const r = box({ rows: [rows[0][0], rows[rows.length - 1][1]], cols: [cols[0][0], cols[cols.length - 1][1]] });
      ctx.rect(r.x, r.y, r.w, r.h);
    }
    ctx.fillStyle = 'rgba(110, 116, 128, 0.32)';
    ctx.fill('evenodd');
    ctx.font = `bold ${Math.round(44 * this.zoom)}px ${CELL_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(120, 130, 150, 0.3)';
    for (const p of shown) {
      const r = box(p);
      if (r.x > g.x + g.w || r.y > g.y + g.h || r.x + r.w < g.x || r.y + r.h < g.y) continue;
      ctx.fillText(`Page ${p.index}`, r.x + r.w / 2, r.y + r.h / 2);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.strokeStyle = '#2f5bd3';
    ctx.lineWidth = 2.5;
    for (const p of shown) {
      const r = box(p);
      const edge = (x1: number, y1: number, x2: number, y2: number, dashed: boolean) => {
        ctx.setLineDash(dashed ? [6, 4] : []);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };
      // the left and top edges of a page that follows another are its breaks
      edge(r.x, r.y, r.x + r.w, r.y, b.innerRows.has(p.rows[0]) && !b.manualRows.has(p.rows[0]));
      edge(r.x, r.y, r.x, r.y + r.h, b.innerCols.has(p.cols[0]) && !b.manualCols.has(p.cols[0]));
      edge(r.x + r.w, r.y, r.x + r.w, r.y + r.h, false);
      edge(r.x, r.y + r.h, r.x + r.w, r.y + r.h, false);
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  /** Page Break Preview: the break between two pages under a point, to drag. */
  private breakAt(x: number, y: number): { axis: 'row' | 'col'; at: number } | null {
    if (this.sheet?.viewOpts?.layout !== 'pageBreakPreview' || x < this.HW || y < this.HH) return null;
    const b = this.pageBreaks();
    const g = this.regionAt(x, y);
    const sx = x - g.x + g.ox, sy = y - g.y + g.oy;
    for (const r of b.innerRows) if (Math.abs(this.rows.pos(r) - sy) <= 3) return { axis: 'row', at: r };
    for (const c of b.innerCols) if (Math.abs(this.cols.pos(c) - sx) <= 3) return { axis: 'col', at: c };
    return null;
  }

  /** Page Layout > Page Breaks: dashed lines where Excel would start new pages, solid ones for breaks put in by hand. */
  private drawPageBreaks(g: Region): void {
    const b = this.pageBreaks();
    const ctx = this.ctx;
    const X = (c: number) => Math.round(g.x + this.cols.pos(c) - g.ox) - 0.5;
    const Y = (r: number) => Math.round(g.y + this.rows.pos(r) - g.oy) - 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    ctx.lineWidth = 1.5;
    for (const manual of [false, true]) {
      ctx.strokeStyle = manual ? '#2f5bd3' : '#4a4f5a';
      ctx.setLineDash(manual ? [] : [5, 4]);
      ctx.beginPath();
      for (let c = g.c1; c <= g.c2 + 1; c++) if (b.cols.has(c) && b.manualCols.has(c) === manual) { ctx.moveTo(X(c), g.y); ctx.lineTo(X(c), g.y + g.h); }
      for (let r = g.r1; r <= g.r2 + 1; r++) if (b.rows.has(r) && b.manualRows.has(r) === manual) { ctx.moveTo(g.x, Y(r)); ctx.lineTo(g.x + g.w, Y(r)); }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  private font(style: CellStyle | undefined, z = this.zoom, pos: 'base' | 'sub' | 'sup' = 'base', italic = false): string {
    const size = ((style?.size ?? CELL_SIZE) * 96) / 72 * z * (pos === 'base' ? 1 : 0.7);
    // cells with no font of their own are in the theme's body font
    const family = style?.font ?? (this.wb?.theme ? themeOf(this.wb.theme).minor : undefined);
    return `${style?.italic || italic ? 'italic ' : ''}${style?.bold ? 'bold ' : ''}${size.toFixed(2)}px ${family ? `"${family}", ` : ''}${CELL_FONT}`;
  }

  /**
   * How far a font reaches under its baseline (letters such as g and p). At least as far as the
   * numbers of a formula hang, so CH2Cl2 and plain text beside it share a baseline.
   */
  private fontDepth(font: string, size: number): number {
    let d = this.depths.get(font);
    if (d === undefined) {
      this.measureCtx.font = font;
      const got = this.measureCtx.measureText('g').fontBoundingBoxDescent;
      d = Math.min(0.35, Math.max(0.26, (got || 0) / size)) * size;
      if (this.depths.size > 500) this.depths.clear();
      this.depths.set(font, d);
    }
    return d;
  }

  private depths = new Map<string, number>();

  /** The room under a cell's baseline for its text: the font's descent, what is lowered, an underline, and the grid line. */
  private roomUnder(text: string, style: CellStyle | undefined, looks?: RunLook[]): number {
    const px = 96 / 72 * this.zoom;
    const size = (style?.size ?? CELL_SIZE) * px;
    let d = this.fontDepth(this.font(style), size);
    if (looks && looks.length === text.length) {
      for (const p of lookPieces(text, style, looks)) {
        const l = p.look, sz = (l.size ?? CELL_SIZE) * px;
        const down = l.pos === 'sub' ? sz * 0.25 : l.pos === 'sup' ? -sz * 0.38 : 0;
        if (!l.pos || DESCENDS.test(p.text)) d = Math.max(d, down + this.fontDepth(this.font(l, this.zoom, l.pos ?? 'base'), sz * (l.pos ? 0.7 : 1)));
        else if (l.pos === 'sub') d = Math.max(d, down + sz * 0.01);
        if (l.underline) d = Math.max(d, down + 2 + this.zoom);
      }
    } else if (style?.chem) {
      for (const p of this.pieces(text)) if (p.pos === 'sub' && DESCENDS.test(p.text)) d = Math.max(d, size * 0.25 + this.fontDepth(this.font(style, this.zoom, 'sub', p.italic), size * 0.7));
    }
    return Math.ceil(d + 0.95);
  }

  /** A cell's text cut into its formulas' pieces (kept for the last text: measuring and drawing a cell ask one after another). */
  private pieces(text: string): ReturnType<typeof chemPieces> {
    if (this.piecesOf.text !== text) this.piecesOf = { text, pieces: chemPieces(text) };
    return this.piecesOf.pieces;
  }

  private piecesOf: { text: string; pieces: ReturnType<typeof chemPieces> } = { text: '', pieces: [] };

  /** Where one line of text sits in a cell this tall: its baseline, down from the cell's top. */
  private baselineIn(h: number, style: CellStyle | undefined, under: number): number {
    const lineH = this.lineHeight(style) * this.zoom;
    if (style?.valign === 'top') return lineH * 0.8 + 1;
    return style?.valign === 'middle' ? Math.min(h / 2 + lineH * 0.3, h - under) : h - under;
  }

  private textWidth(text: string, font: string): number {
    const m = this.measureCtx;
    m.font = font;
    return m.measureText(text).width;
  }

  /**
   * A number at full size in a cell `w` by `h` pixels inside its borders, for the printed page: what it shows, by the grid's
   * rules and with its room at the sides, a \n where it goes on to a next line (a date with Wrap Text on).
   */
  numberShown(n: number, text: string, style: CellStyle | undefined, w: number, h: number): string {
    const font = this.font(style, 1), align = style?.align ?? formatValue(n, style?.numFmt).align, widthOf = (t: string) => this.textWidth(t, font);
    if (style?.rotate) return turnedNumber(n, turnedLine(text), style.numFmt, style.rotate, this.turnedCell(style, align, w, h, 1), widthOf);
    const room = w - 2 * textPad(style, align);
    if (!style?.wrap) return numberFitting(n, turnedLine(text), style?.numFmt, room, widthOf);
    return wrapWords(numberWrapping(n, text, style.numFmt, room, widthOf), room, widthOf, true).join('\n');
  }

  /** Where a cell's turned text goes in a cell `w` by `h` pixels inside its borders, at full size, for the printed page: its middle, and a line's height. */
  turnedAt(text: string, style: CellStyle, align: string, w: number, h: number): { x: number; y: number; line: number } {
    const cell = this.turnedCell(style, align, w, h, 1), stacked = style.rotate === 255;
    return { ...turnedPlace(style.rotate!, stacked ? cell.line : this.textWidth(text, this.font(style, 1)), stacked ? [...text].length : 1, cell), line: cell.line };
  }

  /** Text broken into lines that fit a width, as in Excel (wrapWords). */
  private wrapLines(text: string, font: string, width: number): string[] {
    return wrapWords(text, width, (t) => this.textWidth(t, font), true);
  }

  private drawRegion(g: Region, budget: { n: number }): void {
    const s = this.sheet!;
    const ctx = this.ctx;
    const z = this.zoom;
    const X = (c: number) => g.x + this.cols.pos(c) - g.ox;
    const Y = (r: number) => g.y + this.rows.pos(r) - g.oy;
    // Page Layout view: sheets of paper on grey, the cells only on the paper inside the margins
    const pg = this.pageGrid;
    if (pg) this.drawPaper(g, pg, X, Y);
    // grid lines (unless hidden: View > Gridlines)
    if (s.viewOpts?.gridlines !== false) {
      ctx.strokeStyle = '#e1e4e8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = g.c1; c <= g.c2 + 1; c++) {
        const x = Math.round(X(c)) - 0.5;
        ctx.moveTo(x, g.y);
        ctx.lineTo(x, g.y + g.h);
        // pages have gaps between them: each column's right edge too
        if (pg) { const x2 = Math.round(X(c) + this.cols.size(c)) - 0.5; ctx.moveTo(x2, g.y); ctx.lineTo(x2, g.y + g.h); }
      }
      for (let r = g.r1; r <= g.r2 + 1; r++) {
        const y = Math.round(Y(r)) - 0.5;
        ctx.moveTo(g.x, y);
        ctx.lineTo(g.x + g.w, y);
        if (pg) { const y2 = Math.round(Y(r) + this.rows.size(r)) - 0.5; ctx.moveTo(g.x, y2); ctx.lineTo(g.x + g.w, y2); }
      }
      ctx.stroke();
    }
    // merged blocks in view
    const merges = s.merges.filter((m) => m.r2 >= g.r1 && m.r1 <= g.r2 && m.c2 >= g.c1 && m.c1 <= g.c2);
    const inMerge = (r: number, c: number) => merges.find((m) => inRange(m, r, c));
    // cells: fills, then contents (text that runs over empty cells shows over their fills), then borders on top
    const filter = s.filter;
    const filterRow = filter ? filter.range.r1 : -1;
    const drawn = new Set<Range>();
    const borders: (() => void)[] = [];
    const contents: (() => void)[] = [];
    const marks: (() => void)[] = [];
    for (let r = g.r1; r <= g.r2; r++) {
      if (s.hiddenRows.has(r)) continue;
      let spillUntil = -1;
      // text that runs on from a cell left of this part (scrolled out of view, or in the frozen columns beside it) into the empty cells in it
      const reach = g.c1 === g.clo && g.clo > 0 && this.scroller.scrollLeft === 0 ? 0 : g.clo;
      for (let c0 = g.c1 - 1; c0 >= Math.max(reach, g.c1 - 60); c0--) {
        if (s.hiddenCols.has(c0)) continue;
        const nv = s.values.get(keyOf(r, c0));
        const here = s.cell(r, c0);
        if ((nv === undefined || nv === null || nv === '') && !here?.structure && !s.mergeAt(r, c0)) continue;
        if (typeof nv === 'string' && !here?.structure && !s.mergeAt(r, c0) && !s.condLook(r, c0)?.hideValue) {
          const x0 = X(c0), y0 = Y(r), w0 = this.cols.size(c0), h0 = this.rows.size(r);
          contents.push(() => { const last = this.drawText(r, c0, x0, y0, w0, h0, s.shownStyleAt(r, c0), X); if (last > c0) spillUntil = last; });
        }
        break;
      }
      for (let c = g.c1; c <= g.c2; c++) {
        if (s.hiddenCols.has(c)) continue;
        const m = inMerge(r, c);
        let rr = r, cc = c, x = X(c), y = Y(r), w = this.cols.size(c), h = this.rows.size(r);
        if (m) {
          if (drawn.has(m)) continue;
          drawn.add(m);
          rr = m.r1; cc = m.c1;
          x = X(m.c1); y = Y(m.r1);
          w = this.cols.pos(m.c2 + 1) - this.cols.pos(m.c1);
          h = this.rows.pos(m.r2 + 1) - this.rows.pos(m.r1);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, y, w - 1, h - 1);
        }
        const cell = s.cell(rr, cc);
        const style = s.shownStyleAt(rr, cc);
        const look = s.condLook(rr, cc);
        const v = s.values.get(keyOf(rr, cc));
        if (style?.fill) {
          ctx.fillStyle = style.fill;
          ctx.fillRect(x - 1, y - 1, w + 1, h + 1);
        }
        // (a row too short to hold one, under 4 px, shows none)
        if (look?.bar && h >= 4) this.drawDataBar(look.bar, x, y, w, h);
        if (look?.icon) { const sz = Math.min(14 * z, h - 4); if (sz > 0) this.drawIcon(look.icon.set, look.icon.level, x + 3 * z, y + h / 2, sz); }
        if (s.sparklines.length) {
          const sp = sparklineAt(s.sparklines, rr, cc);
          if (sp && h >= 4) this.drawSparkline(s, sp.group, sp.item, x, y, w, h);
        }
        contents.push(() => {
        if (cell?.structure) this.drawStructure(cell.structure, x, y, w, h, style, budget);
        else if (look?.hideValue) { /* only the bar or icon shows */ }
        else if (v !== undefined && v !== null && v !== '' && c > spillUntil) {
          // a compound (Data > Data Types): its mark before the name, as Excel marks its data types
          const mark = cell?.compound ? this.drawCompoundMark(x, y, h) : 0;
          const last = this.drawText(rr, cc, x + mark, y, w - mark, h, style, X, spillUntil);
          if (last > c) spillUntil = last;
        }
        });
        // (after the row's texts, which can run over this cell from either side)
        marks.push(() => {
        const lines = m ? shownBorders(s, rr, cc) : style?.borders;
        if (lines) borders.push(() => this.drawBorders(lines, x, y, w, h));
        // a value typed over a property column's own: a small mark in the corner
        if (s.isOverride(rr, cc)) {
          ctx.fillStyle = '#d07a00';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 6 * z, y);
          ctx.lineTo(x, y + 6 * z);
          ctx.fill();
        }
        const note = s.notes.size ? s.noteAt(rr, cc) : undefined;
        if (isError(v) && v.code !== '#BUSY!') {
          // (at the bottom when a note's mark has the top corner)
          const top = note ? y + h - 1 : y, edge = note ? y + h - 1 - 6 * z : y + 6 * z;
          ctx.fillStyle = '#18794e';
          ctx.beginPath();
          ctx.moveTo(x + w - 7 * z, top);
          ctx.lineTo(x + w - 1, top);
          ctx.lineTo(x + w - 1, edge);
          ctx.fill();
        }
        // a note: a red triangle in the top right corner; a comment: purple, as in Excel
        if (note) {
          ctx.fillStyle = note.kind === 'comment' ? (note.done ? '#a59bb8' : '#7b3fbf') : '#e02020';
          ctx.beginPath();
          ctx.moveTo(x + w - 7 * z, y);
          ctx.lineTo(x + w - 1, y);
          ctx.lineTo(x + w - 1, y + 6 * z);
          ctx.fill();
        }
        if (rr === filterRow && filter && cc >= filter.range.c1 && cc <= filter.range.c2) this.drawFilterButton(x, y, w, h, cc in filter.conditions);
        });
      }
      // text set to the right, or centered, that runs on from a cell right of this part (not from the frozen columns' part once the rest is scrolled), as far as the texts before it leave room
      const past = g.c2 < this.frozen().fc && this.scroller.scrollLeft !== 0 ? g.c2 : Math.min(MAX_COLS - 1, g.c2 + 60);
      for (let c0 = g.c2 + 1; c0 <= past; c0++) {
        if (s.hiddenCols.has(c0) || freeForText(s, r, c0)) continue;
        const as = runsAs(s, r, c0);
        if (as === 'right' || as === 'center') {
          const x0 = X(c0), y0 = Y(r), w0 = this.cols.size(c0), h0 = this.rows.size(r);
          contents.push(() => this.drawText(r, c0, x0, y0, w0, h0, s.shownStyleAt(r, c0), X, spillUntil));
        }
        break;
      }
    }
    for (const f of contents) f();
    for (const f of marks) f();
    for (const b of borders) b();
    if (pg) ctx.restore();
    // the copied cells
    const cp = this.copied;
    if (cp && cp.sheet === s) {
      const x1 = X(cp.range.c1), y1 = Y(cp.range.r1), x2 = X(cp.range.c2 + 1), y2 = Y(cp.range.r2 + 1);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = this.accent();
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 2, y2 - y1 - 2);
      ctx.restore();
    }
    // the array the active cell spilled into (or would, dashed, when something is in the way)
    const sp = s.spillAt(this.sel.active.r, this.sel.active.c);
    if (sp) {
      const x1 = X(sp.range.c1), y1 = Y(sp.range.r1), x2 = X(sp.range.c2 + 1), y2 = Y(sp.range.r2 + 1);
      ctx.save();
      if (sp.blocked) ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#4a7fd6';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 + 1.5, y1 + 1.5, x2 - x1 - 3, y2 - y1 - 3);
      ctx.restore();
    }
  }

  /**
   * Page Layout view: grey round the pages, each page white with its header and footer, and the
   * cells clipped to the part inside the margins (the clip is undone at the end of drawRegion).
   */
  private drawPaper(g: Region, pg: PageGrid, X: (c: number) => number, Y: (r: number) => number): void {
    const s = this.sheet!, ctx = this.ctx, m = pg.margins;
    ctx.fillStyle = '#dfe2e7';
    ctx.fillRect(g.x, g.y, g.w, g.h);
    const bands = (starts: number[], lo: number, hi: number) => {
      const out: [number, number][] = [];
      for (let k = 0; k + 1 < starts.length; k++) if (starts[k + 1] - 1 >= lo && starts[k] <= hi) out.push([starts[k], starts[k + 1] - 1]);
      return out;
    };
    const rowBands = bands(pg.rowStarts, g.r1, g.r2), colBands = bands(pg.colStarts, g.c1, g.c2);
    // pages of the cells in use get their header, footer and number
    const used = this.printedNow(s);
    const usedRows = used ? pg.rowStarts.filter((r, k) => k + 1 < pg.rowStarts.length && r <= used.r2).length : 0;
    const usedCols = used ? pg.colStarts.filter((c, k) => k + 1 < pg.colStarts.length && c <= used.c2).length : 0;
    const first = s.pageSetup?.firstPage ?? 1;
    // (the last page's number, as printed: sheet-print.ts printSheet)
    // (with a print area, the pages of it: one that doesn't print has no number, so no header)
    const area = s.pageSetup?.printArea?.length ? this.pageBreaks().blocks : null;
    const pages = first + (area ? area.reduce((n, b) => n + b.rows.length * b.cols.length, 0) : usedRows * usedCols) - 1;
    const content: { x: number; y: number; w: number; h: number }[] = [];
    for (const [r1] of rowBands) {
      for (const [c1] of colBands) {
        const px = X(c1) - m.left, py = Y(r1) - m.top;
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(px + 2, py + 2, pg.paperW, pg.paperH);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px, py, pg.paperW, pg.paperH);
        content.push({ x: X(c1), y: Y(r1), w: pg.paperW - m.left - m.right, h: pg.paperH - m.top - m.bottom });
        const rb = pg.rowStarts.indexOf(r1), cb = pg.colStarts.indexOf(c1);
        if (area || (rb < usedRows && cb < usedCols)) {
          const index = area ? pageAt(area, [r1, pg.rowStarts[rb + 1] - 1], [c1, pg.colStarts[cb + 1] - 1]) : (s.pageSetup?.order === 'over' ? rb * usedCols + cb : cb * usedRows + rb) + 1;
          if (index) this.drawHeaderFooter(s, px, py, pg, index + first - 1, pages);
        }
      }
    }
    ctx.save();
    ctx.beginPath();
    for (const b of content) ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();
  }

  /** A page's header and footer in Page Layout view (double-click them to change them). */
  private drawHeaderFooter(s: Sheet, px: number, py: number, pg: PageGrid, page: number, pages: number): void {
    const ps = s.pageSetup, ctx = this.ctx, m = pg.margins;
    const first = ps?.differentFirst && page === (ps.firstPage ?? 1);
    const head = first ? ps?.firstHeader : ps?.header, foot = first ? ps?.firstFooter : ps?.footer;
    const hf = { page, pages, sheet: s.name, file: this.host.fileName?.() ?? '', date: new Date() };
    ctx.save();
    ctx.font = `${(11 * 96) / 72 * this.zoom}px ${CELL_FONT}`;
    ctx.fillStyle = '#3a414d';
    const put = (h: typeof head, base: number) => {
      for (const k of ['left', 'center', 'right'] as const) {
        const t = headerRuns(h?.[k], hf).map((r) => r.text).join('');
        if (!t) continue;
        ctx.textAlign = k === 'center' ? 'center' : k;
        ctx.fillText(t, k === 'left' ? px + m.left : k === 'right' ? px + pg.paperW - m.right : px + pg.paperW / 2, base);
      }
    };
    put(head, py + m.header + 12 * this.zoom);
    put(foot, py + pg.paperH - m.footer);
    // an empty header shows where to click
    if (!head?.left && !head?.center && !head?.right) {
      ctx.fillStyle = '#a3a9b4';
      ctx.textAlign = 'center';
      ctx.fillText('Double-click to add header', px + pg.paperW / 2, py + m.header + 12 * this.zoom);
    }
    ctx.restore();
  }

  /** Is a point in the header or footer of a page in Page Layout view? */
  headerFooterAt(x: number, y: number): boolean {
    const pg = this.pageGrid;
    // (the row numbers and column letters lie over the pages)
    if (!pg || x < this.HW || y < this.HH) return false;
    const g = this.regionAt(x, y);
    const sy = y - g.y + g.oy;
    const r = this.rows.at(sy), k = pg.rowStarts.findIndex((st, i) => i + 1 < pg.rowStarts.length && r >= st && r < pg.rowStarts[i + 1]);
    if (k < 0) return false;
    // (the header above a page's first row is past the last row of the page before it)
    return [k, k + 1].some((i) => {
      if (i + 1 >= pg.rowStarts.length) return false;
      const top = this.rows.pos(pg.rowStarts[i]) - pg.margins.top, bottom = top + pg.paperH;
      return sy >= top && sy < top + pg.margins.top || sy >= bottom - pg.margins.bottom && sy < bottom;
    });
  }

  /** The values a sparkline charts (null for empty cells; hidden rows and columns left out unless the group shows them). */
  private sparkValues(s: Sheet, g: SparklineGroup): { values: (number | null)[][]; min?: number; max?: number } {
    const wb = this.wb!;
    // (every sheet's values: a sparkline may chart cells of another sheet, whose answers can arrive on their own)
    const key = `${wb.edits}|${wb.sheets.map((x) => x.valuesGen).join(',')}|${s.uid}`;
    if (this.sparkCache?.key !== key) this.sparkCache = { key, values: new Map(), limits: new Map() };
    const c = this.sparkCache;
    let values = c.values.get(g);
    if (!values) {
      values = g.items.map((it) => {
        const src = sparkSource(it.data);
        const sh = src?.sheet ? wb.sheetNamed(src.sheet) : s;
        if (!src || !sh) return [];
        return sparkValues(sh, src.range, !!g.hidden);
      });
      c.values.set(g, values);
      const all = values.flat().filter((v): v is number => v !== null);
      c.limits.set(g, groupLimits(g, all));
    }
    return { values, ...c.limits.get(g) };
  }

  /** A sparkline in its cell. */
  private drawSparkline(s: Sheet, g: SparklineGroup, it: { row: number; col: number }, x: number, y: number, w: number, h: number): void {
    const { values, min, max } = this.sparkValues(s, g);
    const vals = values[g.items.findIndex((i) => i.row === it.row && i.col === it.col)] ?? [];
    const nums = vals.filter((v): v is number => v !== null);
    const lim = sparkLimits(g, nums, { min, max });
    const shape = sparkShape(g, vals, w - 2, h - 2, lim);
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w - 1, h - 1);
    ctx.clip();
    ctx.translate(x + 1, y + 1);
    if (shape.axis !== undefined) {
      ctx.strokeStyle = g.axisColor ?? '#000000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(shape.axis) + 0.5);
      ctx.lineTo(w - 2, Math.round(shape.axis) + 0.5);
      ctx.stroke();
    }
    for (const b of shape.bars ?? []) { ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, b.w, b.h); }
    if (shape.line) {
      ctx.strokeStyle = g.color;
      ctx.lineWidth = Math.max(0.75, ((g.weight ?? 0.75) * 96) / 72 * this.zoom);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let pen = false;
      for (const p of shape.line) {
        if (!p) { pen = false; continue; }
        if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
        pen = true;
      }
      ctx.stroke();
      for (const d of shape.dots ?? []) {
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, Math.max(1.5, 2 * this.zoom), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** A data bar across a cell (conditional formatting). */
  private drawDataBar(bar: { from: number; to: number; color: string; gradient: boolean; negative: boolean }, x: number, y: number, w: number, h: number): void {
    const ctx = this.ctx;
    const colour = bar.negative ? '#ff0000' : bar.color;
    const inner = w - 4;
    const bx = x + 2 + bar.from * inner, bw = Math.max(1, (bar.to - bar.from) * inner);
    const by = y + 2, bh = Math.max(2, h - 5);
    if (bar.gradient) {
      const g = bar.negative ? ctx.createLinearGradient(bx + bw, 0, bx, 0) : ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, colour);
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
    } else ctx.fillStyle = colour;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.max(0, Math.round(bw) - 1), Math.max(0, Math.round(bh) - 1));
  }

  /** An icon of an icon set at the left of a cell: level 0 the lowest, 2 the highest. */
  private drawIcon(set: string, level: number, x: number, cy: number, size: number): void {
    if (size <= 0) return;
    const ctx = this.ctx;
    const colours = ['#e0453a', '#f2b81b', '#3a9b4a'];
    const col = colours[level];
    const s = size, r = s / 2, cx = x + r;
    ctx.save();
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1, s / 7);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (set === 'arrows') {
      const a = level === 2 ? -Math.PI / 2 : level === 1 ? 0 : Math.PI / 2;
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.moveTo(r * 0.9, 0); ctx.lineTo(0, -r * 0.8); ctx.lineTo(0, -r * 0.3); ctx.lineTo(-r * 0.9, -r * 0.3);
      ctx.lineTo(-r * 0.9, r * 0.3); ctx.lineTo(0, r * 0.3); ctx.lineTo(0, r * 0.8); ctx.closePath();
      ctx.fill();
    } else if (set === 'lights') {
      ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (set === 'marks') {
      ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      if (level === 2) { ctx.moveTo(cx - r * 0.45, cy); ctx.lineTo(cx - r * 0.1, cy + r * 0.35); ctx.lineTo(cx + r * 0.45, cy - r * 0.35); }
      else if (level === 1) { ctx.moveTo(cx, cy - r * 0.45); ctx.lineTo(cx, cy + r * 0.1); ctx.moveTo(cx, cy + r * 0.42); ctx.lineTo(cx, cy + r * 0.44); }
      else { ctx.moveTo(cx - r * 0.35, cy - r * 0.35); ctx.lineTo(cx + r * 0.35, cy + r * 0.35); ctx.moveTo(cx + r * 0.35, cy - r * 0.35); ctx.lineTo(cx - r * 0.35, cy + r * 0.35); }
      ctx.stroke();
    } else if (set === 'flags') {
      ctx.lineWidth = Math.max(1, s / 10);
      ctx.strokeStyle = '#555555';
      ctx.moveTo(x + s * 0.2, cy + r * 0.9); ctx.lineTo(x + s * 0.2, cy - r * 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + s * 0.22, cy - r * 0.9); ctx.lineTo(x + s * 0.95, cy - r * 0.5); ctx.lineTo(x + s * 0.22, cy - r * 0.05); ctx.closePath();
      ctx.fill();
    } else {
      // stars: empty, half and full
      const star = () => {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rr = i % 2 ? r * 0.42 : r * 0.95, a = -Math.PI / 2 + (i * Math.PI) / 5;
          ctx[i ? 'lineTo' : 'moveTo'](cx + rr * Math.cos(a), cy + rr * Math.sin(a));
        }
        ctx.closePath();
      };
      ctx.fillStyle = '#f2b81b';
      ctx.strokeStyle = '#c99200';
      ctx.lineWidth = 1;
      star();
      if (level === 2) ctx.fill();
      else if (level === 1) { ctx.save(); ctx.clip(); ctx.fillRect(cx - r, cy - r, r, s); ctx.restore(); star(); }
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * The mode's colour for the grid. The grid stays white in a dark window, as Excel's does, so it
   * takes the colours made for a light window (the dark window's are pale on dark, and vanish here).
   */
  private accent(): string {
    const css = getComputedStyle(this.el);
    return css.getPropertyValue('--mode-accent').trim() || css.getPropertyValue('--accent').trim() || '#1e8a50';
  }

  /** The pale tint of the mode's colour under selected headings (for a light grid, as accent()). */
  private accentSoft(): string {
    return getComputedStyle(this.el).getPropertyValue('--mode-soft').trim() || '#d8eee2';
  }

  private drawBorders(b: Partial<Record<Side, { style: string; color?: string }>>, x: number, y: number, w: number, h: number): void {
    const ctx = this.ctx;
    const line = (side: Side, x1: number, y1: number, x2: number, y2: number) => {
      const bd = b[side];
      if (!bd) return;
      const width = bd.style === 'thick' ? 3 : bd.style === 'medium' ? 2 : 1;
      ctx.save();
      ctx.strokeStyle = bd.color ?? '#000000';
      ctx.lineWidth = width;
      if (bd.style === 'dashed') ctx.setLineDash([4, 2]);
      if (bd.style === 'dotted') ctx.setLineDash([1, 2]);
      const off = width % 2 ? 0.5 : 0;
      ctx.beginPath();
      if (bd.style === 'double') {
        const dx = y1 === y2 ? 0 : 1.5, dy = y1 === y2 ? 1.5 : 0;
        ctx.moveTo(x1 - dx + off, y1 - dy + off); ctx.lineTo(x2 - dx + off, y2 - dy + off);
        ctx.moveTo(x1 + dx + off, y1 + dy + off); ctx.lineTo(x2 + dx + off, y2 + dy + off);
      } else {
        ctx.moveTo(x1 + off, y1 + off);
        ctx.lineTo(x2 + off, y2 + off);
      }
      ctx.stroke();
      ctx.restore();
    };
    const L = Math.round(x) - 1, T = Math.round(y) - 1, R = Math.round(x + w) - 1, B = Math.round(y + h) - 1;
    line('top', L, T, R, T);
    line('bottom', L, B, R, B);
    line('left', L, T, L, B);
    line('right', R, T, R, B);
  }

  private drawFilterButton(x: number, y: number, w: number, h: number, on: boolean): void {
    const ctx = this.ctx;
    const s = Math.min(16, h - 4);
    if (s <= 0) return; // (a row too short to hold it)
    const bx = x + w - s - 3, by = y + h - s - 2;
    ctx.fillStyle = on ? this.accent() : '#f3f4f6';
    ctx.strokeStyle = '#9aa3b5';
    ctx.lineWidth = 1;
    ctx.fillRect(bx, by, s, s);
    ctx.strokeRect(bx + 0.5, by + 0.5, s - 1, s - 1);
    ctx.fillStyle = on ? '#ffffff' : '#3a414d';
    ctx.beginPath();
    if (on) {
      // a funnel: this column is filtered
      ctx.moveTo(bx + s * 0.22, by + s * 0.28); ctx.lineTo(bx + s * 0.78, by + s * 0.28); ctx.lineTo(bx + s * 0.56, by + s * 0.52);
      ctx.lineTo(bx + s * 0.56, by + s * 0.78); ctx.lineTo(bx + s * 0.44, by + s * 0.72); ctx.lineTo(bx + s * 0.44, by + s * 0.52);
    } else {
      ctx.moveTo(bx + s * 0.28, by + s * 0.4); ctx.lineTo(bx + s * 0.72, by + s * 0.4); ctx.lineTo(bx + s * 0.5, by + s * 0.66);
    }
    ctx.fill();
  }

  /** The filter button's box in a header cell (for clicks). */
  private filterButtonAt(x: number, y: number): number | null {
    const s = this.sheet!;
    const f = s.filter;
    if (!f) return null;
    const h = this.hit(x, y);
    if (h.where !== 'cell' || h.r !== f.range.r1 || h.c < f.range.c1 || h.c > f.range.c2) return null;
    const rect = this.cellRect(h.r, h.c);
    if (!rect) return null;
    const size = Math.min(16, rect.h - 4);
    if (size <= 0) return null;
    return x >= rect.x + rect.w - size - 3 && y >= rect.y + rect.h - size - 2 ? h.c : null;
  }

  private drawStructure(st: Structure, x: number, y: number, w: number, h: number, style: CellStyle | undefined, budget: { n: number }): void {
    const p = structurePlace(this.host.structureBox(st), { x, y, w, h }, style?.align, style?.valign, this.zoom);
    if (p.k <= 0) return;
    const { x: dx, y: dy, w: dw, h: dh } = p;
    const scale = p.k * (window.devicePixelRatio || 1);
    let pic = this.host.structureBitmap(st, scale);
    let tried = false;
    if (!pic && budget.n > 0) {
      budget.n--;
      tried = true;
      pic = this.host.structureBitmap(st, -scale); // negative: make it now
    }
    if (pic) this.ctx.drawImage(pic, dx, dy, dw, dh);
    else {
      // left for a later frame only when this frame's budget ran out: one that can't be made isn't
      // tried again every frame, and gives its turn back (failing costs nothing) so it can't keep
      // the pictures after it from being made
      if (tried) budget.n++;
      else this.pendingPictures = true;
      this.ctx.fillStyle = '#f3f4f6';
      this.ctx.fillRect(dx, dy, dw, dh);
    }
  }

  /** Draw a cell's text; returns the last column its text spills into. */
  /** A compound cell's mark: a small ring at the left of the cell. Returns the room it takes. */
  private drawCompoundMark(x: number, y: number, h: number): number {
    const ctx = this.ctx, z = this.zoom;
    const r = 4.2 * z, cx = x + 3 * z + r, cy = y + h - Math.min(h, 20 * z) / 2 - 0.5;
    ctx.save();
    ctx.strokeStyle = '#2b6cb0';
    ctx.lineWidth = Math.max(1, 1.1 * z);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return 2 * r + 4 * z;
  }

  private drawText(r: number, c: number, x: number, y: number, w: number, h: number, style: CellStyle | undefined, X: (c: number) => number, taken = -1): number {
    const s = this.sheet!;
    const ctx = this.ctx;
    const v = s.values.get(keyOf(r, c)) ?? null;
    // part of the text bold, italic… (typed text only, shown as typed)
    const runs = typeof v === 'string' ? runsOf(s.cell(r, c)) : undefined;
    style = this.chemLook(style, v, runs);
    const shown = formatValue(v, style?.numFmt);
    let text = shown.text;
    // (a number too large for its percent format shows an error, and is drawn as one: in red, and not as ### where it is narrow)
    const number = typeof v === 'number' && text !== TOO_LARGE.text;
    let looks = runs && runs.map((x) => x.text).join('') === text ? looksOf(text, runs) : undefined;
    // the whole cell struck through, lowered or raised (the Font group, G5-26): drawn as runs, which
    // take those from the cell's look
    const wholeLook = !!(style?.strike || style?.pos);
    if (!looks && wholeLook) looks = looksOf(text, undefined);
    if (text.includes('\r')) {
      // (each character's look stays with it where Windows's two for a line break become one)
      const was = text;
      looks = looks?.filter((_, i) => was[i] !== '\r' || was[i + 1] !== '\n');
      text = oneBreaks(was);
    }
    const align = style?.align ?? shown.align;
    const font = this.font(style);
    ctx.font = font;
    ctx.fillStyle = shown.color ?? style?.color ?? (isError(v) || (typeof v === 'number' && !number) ? '#b4232a' : '#000000');
    // an indent moves the text in from the side it is aligned to (about three characters a level)
    const pad = textPad(style, align) * this.zoom;
    const lineH = this.lineHeight(style) * this.zoom;
    const valign = style?.valign ?? 'bottom';
    let last = c;
    if (style?.rotate) {
      const cell = this.turnedCell(style, align, w, h, this.zoom);
      text = turnedLine(text);
      if (number) text = turnedNumber(v, text, style.numFmt, style.rotate, cell, (t) => this.textWidth(t, font));
      this.drawTurned(text, style, x, y, cell, font);
      return c;
    }
    if (style?.wrap) {
      if (number) text = numberWrapping(v, text, style.numFmt, w - 2 * pad, (t) => this.textWidth(t, font));
      const lines = this.wrapLines(text, font, w - 2 * pad);
      const total = lines.length * lineH;
      let ty = valign === 'top' ? y + 2 : valign === 'middle' ? y + (h - total) / 2 : y + h - total - Math.max(2, this.roomUnder(text, style, looks) - lineH * 0.22);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w - 1, h - 1);
      ctx.clip();
      let at = 0;
      const whole = style.chem && !looks ? this.pieces(text) : null;
      const chem = whole && whole.map((p) => p.text).join('') === text ? whole : null;
      for (const line of lines) {
        // where the line is in the text, for its runs' looks and its formulas' (a long formula goes on to the
        // next line with its subscripts, which that line read by itself would not have)
        const from = Math.max(at, text.indexOf(line, at));
        const base = ty + lineH * 0.78, pieces = chem && !looks ? cutPieces(chem, from, line.length) : undefined;
        this.drawLine(line, style, x, w, pad, base, align, looks?.slice(from, from + line.length), pieces);
        // (words with looks of their own are underlined by drawLine)
        if (style.underline && !looks && line) {
          const lw = pieces ? this.widthOfPieces(pieces, style) : style.chem ? this.piecesWidth(line, style) : this.textWidth(line, font);
          ctx.fillRect(align === 'right' ? x + w - pad - lw : align === 'center' ? x + (w - lw) / 2 : x + pad, base + 2, lw, Math.max(1, this.zoom));
        }
        at = from + line.length;
        ty += lineH;
      }
      ctx.restore();
      return c;
    }
    text = turnedLine(text);
    const widthOf = (t: string) => (looks && t.length === looks.length ? this.richWidth(t, style, looks) : style?.chem ? this.piecesWidth(t, style) : this.textWidth(t, font));
    let tw = widthOf(text);
    // a number too wide for its column: fewer decimals (General), else ### as in Excel
    if (number && tw > w - 2 * pad) {
      text = numberFitting(v, text, style?.numFmt, w - 2 * pad, widthOf);
      looks = wholeLook ? looksOf(text, undefined) : undefined;
      tw = widthOf(text);
    }
    let clipX = x, clipW = w;
    // text too long for its cell runs on over empty cells beside it (as in Excel)
    if (tw > w - 2 * pad && typeof v === 'string') {
      const span = textSpan(s, r, c, (k) => (k === c ? w : this.cols.size(k)), () => tw + 2 * pad, taken);
      // (a compound's mark is before its name: only what is to its right is the text's)
      if (s.cell(r, c)?.compound) span.c1 = c;
      last = span.c2;
      if (span.c1 < c) clipX = X(span.c1);
      clipW = (last > c ? X(last + 1) : x + w) - clipX;
      if (last > c || span.c1 < c) {
        // hide the grid lines under the text (the cells it runs over keep their own fills)
        for (let k = span.c1; k <= last; k++) {
          if (k === c || s.hiddenCols.has(k) || s.shownStyleAt(r, k)?.fill) continue;
          // a sparkline, bar or icon in an empty cell was drawn before the text: keep it
          if ((s.sparklines.length && sparklineAt(s.sparklines, r, k)) || s.condLook(r, k)?.bar || s.condLook(r, k)?.icon) continue;
          ctx.fillStyle = '#ffffff';
          // (the line between it and the next one toward the text's own cell)
          ctx.fillRect(k < c ? X(k) : X(k) - 1, y, X(k + 1) - X(k), h - 1);
        }
        ctx.fillStyle = shown.color ?? style?.color ?? '#000000';
      }
    }
    const baseline = y + this.baselineIn(h, style, this.roomUnder(text, style, looks));
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipX, y, clipW - 1, h - 1);
    ctx.clip();
    this.drawLine(text, style, x, w, pad, baseline, align, looks);
    ctx.restore();
    if (style?.underline && !looks) {
      const from = align === 'right' ? x + w - pad - tw : align === 'center' ? x + (w - tw) / 2 : x + pad;
      const lx = Math.max(from, clipX + (clipX < x ? 0 : pad)), end = Math.min(from + tw, clipX + clipW - pad);
      if (end > lx) ctx.fillRect(lx, baseline + 2, end - lx, Math.max(1, this.zoom));
    }
    return last;
  }

  /**
   * Text turned in its cell (Format Cells > Orientation): at an angle, up or down the cell, or
   * stacked a letter to a line. Turned text stays in its cell (it doesn't run on over the next).
   */
  private drawTurned(text: string, style: CellStyle, x: number, y: number, cell: TurnedCell, font: string): void {
    const ctx = this.ctx, lineH = cell.line, stacked = style.rotate === 255;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cell.w - 1, cell.h - 1);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.font = font;
    // stacked: one letter under another, centred across the cell
    const chars = stacked ? [...text] : [text], tw = stacked ? lineH : this.textWidth(text, font);
    const at = turnedPlace(style.rotate!, tw, chars.length, cell);
    ctx.translate(x + at.x, y + at.y);
    if (stacked) chars.forEach((ch, i) => ctx.fillText(ch, 0, (i - chars.length / 2 + 0.78) * lineH));
    else {
      ctx.textBaseline = 'middle';
      ctx.rotate(-(style.rotate! * Math.PI) / 180);
      ctx.fillText(text, 0, 0);
      if (style.underline) ctx.fillRect(-tw / 2, lineH * 0.35, tw, Math.max(1, this.zoom));
    }
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /** The cell of a turned text, for turnedPlace and turnedNumber, `w` by `h` pixels at a zoom. */
  private turnedCell(style: CellStyle, align: string, w: number, h: number, zoom: number): TurnedCell {
    return { w, h, line: this.lineHeight(style) * zoom, size: ((style.size ?? CELL_SIZE) * 96 / 72) * zoom, pad: textPad(style, align) * zoom, align, valign: style.valign, cut: 1 };
  }

  /** The cell's look with chemistry on where its text has a formula in it (see showsChem). */
  private chemLook(style: CellStyle | undefined, v: unknown, runs?: TextRun[]): CellStyle | undefined {
    return style?.chem === undefined && showsChem(undefined, v, this.wb?.autoChem, runs) ? { ...style, chem: true } : style;
  }

  /** How wide a cell's text is on one line, with the space at its sides (its indent), in pixels at 100% (how far it runs on, printed too). */
  runningWidth(r: number, c: number): number {
    const s = this.sheet!, cell = s.cell(r, c);
    if (!cell) return this.measureRunning(r, c);
    // (every row's last text is measured for the page breaks, after every edit: kept by the cell, which an edit replaces)
    const text = s.shownText(r, c), look = this.chemLook(s.shownStyleAt(r, c), s.values.get(keyOf(r, c)) ?? null, runsOf(cell));
    // (all that decides the width: the font holds the zoom and the workbook's own font too)
    const key = JSON.stringify([text, this.font(look), look?.chem, look?.strike, look?.pos, look?.indent, look?.align]), kept = this.runningWidths.get(cell);
    if (kept?.key === key) return kept.w;
    const w = this.measureRunning(r, c);
    this.runningWidths.set(cell, { key, w });
    return w;
  }

  private runningWidths = new WeakMap<object, { key: string; w: number }>();

  private measureRunning(r: number, c: number): number {
    const s = this.sheet!, v = s.values.get(keyOf(r, c)) ?? null;
    const runs = typeof v === 'string' ? runsOf(s.cell(r, c)) : undefined;
    const style = this.chemLook(s.shownStyleAt(r, c), v, runs);
    const text = s.shownText(r, c);
    const looks = (runs && runs.map((x) => x.text).join('') === text) || style?.strike || style?.pos ? looksOf(text, runs && runs.map((x) => x.text).join('') === text ? runs : undefined) : undefined;
    // (on one line as it is drawn: Windows's two characters for a line break are one space)
    const line = turnedLine(text), kept = line.length < text.length ? looks?.filter((_, i) => text[i] !== '\r' || text[i + 1] !== '\n') : looks;
    const w = kept ? this.richWidth(line, style, kept) : style?.chem ? this.piecesWidth(line, style) : this.textWidth(line, this.font(style));
    return w / this.zoom + 2 * textPad(style, style?.align ?? formatValue(v, style?.numFmt).align);
  }

  private piecesWidth(text: string, style: CellStyle | undefined): number {
    return this.widthOfPieces(this.pieces(text), style);
  }

  private widthOfPieces(pieces: ReturnType<typeof chemPieces>, style: CellStyle | undefined): number {
    let w = 0;
    for (const p of pieces) w += this.textWidth(p.text, this.font(style, this.zoom, p.pos, p.italic));
    return w;
  }

  private richWidth(text: string, style: CellStyle | undefined, looks: RunLook[]): number {
    let w = 0;
    for (const p of lookPieces(text, style, looks)) w += this.textWidth(p.text, this.font(p.look, this.zoom, p.look.pos ?? 'base'));
    return w;
  }

  private drawLine(text: string, style: CellStyle | undefined, x: number, w: number, pad: number, baseline: number, align: string, looks?: RunLook[], chem?: ReturnType<typeof chemPieces>): void {
    const ctx = this.ctx;
    if (looks && looks.length === text.length) {
      const pieces = lookPieces(text, style, looks);
      const tw = this.richWidth(text, style, looks);
      let tx = align === 'right' ? x + w - pad - tw : align === 'center' ? x + (w - tw) / 2 : x + pad;
      const ink = ctx.fillStyle;
      for (const p of pieces) {
        const l = p.look;
        ctx.font = this.font(l, this.zoom, l.pos ?? 'base');
        const pw = this.textWidth(p.text, ctx.font);
        const size = ((l.size ?? CELL_SIZE) * 96) / 72 * this.zoom;
        const dy = l.pos === 'sub' ? size * 0.25 : l.pos === 'sup' ? -size * 0.38 : 0;
        ctx.fillStyle = l.color && l.color !== style?.color ? l.color : ink;
        ctx.fillText(p.text, tx, baseline + dy);
        if (l.underline) ctx.fillRect(tx, baseline + dy + 2, pw, Math.max(1, this.zoom));
        if (l.strike) ctx.fillRect(tx, baseline + dy - size * 0.28, pw, Math.max(1, this.zoom));
        tx += pw;
      }
      ctx.fillStyle = ink;
      return;
    }
    if (!style?.chem) {
      ctx.font = this.font(style);
      const tw = this.textWidth(text, ctx.font);
      const tx = align === 'right' ? x + w - pad - tw : align === 'center' ? x + (w - tw) / 2 : x + pad;
      ctx.fillText(text, tx, baseline);
      return;
    }
    const pieces = chem ?? this.pieces(text);
    const tw = this.widthOfPieces(pieces, style);
    let tx = align === 'right' ? x + w - pad - tw : align === 'center' ? x + (w - tw) / 2 : x + pad;
    const size = ((style.size ?? CELL_SIZE) * 96) / 72 * this.zoom;
    for (const p of pieces) {
      ctx.font = this.font(style, this.zoom, p.pos, p.italic);
      const dy = p.pos === 'sub' ? size * 0.25 : p.pos === 'sup' ? -size * 0.38 : 0;
      ctx.fillText(p.text, tx, baseline + dy);
      tx += this.textWidth(p.text, ctx.font);
    }
  }

  private drawSelection(g: Region): void {
    const s = this.sheet!;
    const sel = this.sel;
    const ctx = this.ctx;
    const X = (c: number) => g.x + this.cols.pos(c) - g.ox;
    const Y = (r: number) => g.y + this.rows.pos(r) - g.oy;
    const range = growToMerges(s, sel.range);
    const x1 = X(range.c1), y1 = Y(range.r1), x2 = X(range.c2 + 1), y2 = Y(range.r2 + 1);
    const accent = this.accent();
    // the other blocks selected: shaded, with a thin edge
    for (const m of sel.more ?? []) {
      const a = growToMerges(s, m);
      const mx = X(a.c1), my = Y(a.r1), mw = X(a.c2 + 1) - mx, mh = Y(a.r2 + 1) - my;
      if (mx > g.x + g.w || my > g.y + g.h || mx + mw < g.x || my + mh < g.y) continue;
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = accent;
      ctx.fillRect(mx, my, mw, mh);
      ctx.restore();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.strokeRect(mx + 0.5, my + 0.5, mw - 1, mh - 1);
    }
    const one = !sel.more?.length && (range.r1 === range.r2 && range.c1 === range.c2 || !!(s.mergeAt(sel.active.r, sel.active.c) && sameRange(s.mergeAt(sel.active.r, sel.active.c)!, range)));
    if (!one) {
      // the active cell (or its merged cell) is left out of the tint, as Excel leaves it white
      const m = s.mergeAt(sel.active.r, sel.active.c);
      const ar = m ?? { r1: sel.active.r, c1: sel.active.c, r2: sel.active.r, c2: sel.active.c };
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = accent;
      for (const t of tintPieces({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, { x: X(ar.c1), y: Y(ar.r1), w: X(ar.c2 + 1) - X(ar.c1), h: Y(ar.r2 + 1) - Y(ar.r1) })) ctx.fillRect(t.x, t.y, t.w, t.h);
      ctx.restore();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.strokeRect(X(ar.c1) + 0.5, Y(ar.r1) + 0.5, X(ar.c2 + 1) - X(ar.c1) - 2, Y(ar.r2 + 1) - Y(ar.r1) - 2);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x1 - 0.5, y1 - 0.5, x2 - x1 - 0.5, y2 - y1 - 0.5);
    // the fill handle
    if (!this.editing) {
      ctx.fillStyle = accent;
      ctx.fillRect(x2 - 4, y2 - 4, 6, 6);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(x2 - 4.5, y2 - 4.5, 7, 7);
    }
    if (this.drag?.kind === 'fill') {
      const t = this.drag.to;
      ctx.save();
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = '#3a414d';
      ctx.lineWidth = 1;
      ctx.strokeRect(X(t.c1) + 0.5, Y(t.r1) + 0.5, X(t.c2 + 1) - X(t.c1) - 1, Y(t.r2 + 1) - Y(t.r1) - 1);
      ctx.restore();
    }
  }

  private drawHeaders(regions: Region[]): void {
    const s = this.sheet!;
    const ctx = this.ctx;
    const vw = this.scroller.clientWidth, vh = this.scroller.clientHeight;
    const HW = this.HW, HH = this.HH, OW = this.OW, OH = this.OH;
    if (!HW && !HH) return;
    const sels = this.areas().map((a) => growToMerges(s, a));
    const accent = this.accent();
    const css = getComputedStyle(this.el);
    const headBg = css.getPropertyValue('--sh-head').trim() || '#f3f4f6';
    const headText = css.getPropertyValue('--sh-head-text').trim() || '#3a414d';
    const soft = this.accentSoft();
    ctx.fillStyle = headBg;
    ctx.fillRect(0, 0, vw, HH);
    ctx.fillRect(0, 0, HW, vh);
    const filtered = s.filterRows();
    ctx.font = `${12 * Math.min(1.2, Math.max(0.8, this.zoom))}px ${CELL_FONT}`;
    ctx.textBaseline = 'middle';
    const wholeCols = sels.filter((a) => a.r1 === 0 && a.r2 >= MAX_ROWS - 1), wholeRows = sels.filter((a) => a.c1 === 0 && a.c2 >= MAX_COLS - 1);
    const hasCol = (list: Range[], c: number) => list.some((a) => c >= a.c1 && c <= a.c2), hasRow = (list: Range[], r: number) => list.some((a) => r >= a.r1 && r <= a.r2);
    const heads = s.viewOpts?.headings !== false;
    // column letters (below the outline's buttons)
    const doneCols = new Set<string>();
    if (heads) for (const g of regions) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(g.x, OH, g.w, HH - OH);
      ctx.clip();
      for (let c = g.c1; c <= g.c2; c++) {
        const id = `${g.x}|${c}`;
        if (doneCols.has(id)) continue;
        doneCols.add(id);
        const x = g.x + this.cols.pos(c) - g.ox, w = this.cols.size(c);
        if (!w) continue;
        const on = hasCol(sels, c);
        if (on) {
          ctx.fillStyle = soft;
          ctx.fillRect(x, OH, w, HH - OH);
          ctx.fillStyle = accent;
          ctx.fillRect(x, HH - 2, w, 2);
        }
        ctx.fillStyle = hasCol(wholeCols, c) ? accent : headText;
        ctx.textAlign = 'center';
        ctx.fillText(colName(c), x + w / 2, OH + (HH - OH) / 2 + 1);
        ctx.fillStyle = '#d6dae1';
        ctx.fillRect(Math.round(x + w) - 1, OH, 1, HH - OH);
      }
      ctx.restore();
    }
    // row numbers (right of the outline's buttons)
    const doneRows = new Set<string>();
    if (heads) for (const g of regions) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(OW, g.y, HW - OW, g.h);
      ctx.clip();
      for (let r = g.r1; r <= g.r2; r++) {
        const id = `${g.y}|${r}`;
        if (doneRows.has(id)) continue;
        doneRows.add(id);
        const y = g.y + this.rows.pos(r) - g.oy, h = this.rows.size(r);
        if (!h) continue;
        const on = hasRow(sels, r);
        if (on) {
          ctx.fillStyle = soft;
          ctx.fillRect(OW, y, HW - OW, h);
          ctx.fillStyle = accent;
          ctx.fillRect(HW - 2, y, 2, h);
        }
        // rows of a filtered table show their numbers in the accent colour, as in Excel
        const inFilter = filtered && r >= filtered.r1 && r <= filtered.r2 && Object.keys(s.filter!.conditions).length > 0;
        ctx.fillStyle = hasRow(wholeRows, r) || inFilter ? accent : headText;
        ctx.textAlign = 'right';
        ctx.fillText(String(r + 1), HW - 6, y + Math.min(h, 20 * this.zoom) / 2 + 1);
        ctx.fillStyle = '#d6dae1';
        ctx.fillRect(OW, Math.round(y + h) - 1, HW - OW, 1);
      }
      ctx.restore();
    }
    if (OW || OH) this.drawOutline(regions, headBg, headText);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    // the corner (select all)
    ctx.fillStyle = headBg;
    ctx.fillRect(OW, OH, HW - OW, HH - OH);
    if (heads) {
      ctx.fillStyle = '#b8bec9';
      ctx.beginPath();
      ctx.moveTo(HW - 4, OH + 6); ctx.lineTo(HW - 4, HH - 4); ctx.lineTo(HW - 4 - (HH - OH - 10), HH - 4);
      ctx.fill();
    }
    // the level buttons (1 2 3) of the row outline sit beside the corner, the columns' above it
    const levelButtons = (n: number, across: boolean) => {
      ctx.font = `${10 * Math.min(1.2, Math.max(0.8, this.zoom))}px ${CELL_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i <= n; i++) {
        const bx = across ? i * OUTLINE_STEP + 3 : HW - OUTLINE_STEP - 1, by = across ? HH - OUTLINE_STEP - 1 : i * OUTLINE_STEP + 3;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, by, OUTLINE_STEP - 3, OUTLINE_STEP - 3);
        ctx.strokeStyle = '#8a93a3';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, OUTLINE_STEP - 4, OUTLINE_STEP - 4);
        ctx.fillStyle = headText;
        ctx.fillText(String(i + 1), bx + (OUTLINE_STEP - 3) / 2, by + (OUTLINE_STEP - 3) / 2 + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
    };
    if (OW) { ctx.fillStyle = headBg; ctx.fillRect(0, 0, OW, HH); levelButtons(maxLevel(s, 'row'), true); }
    if (OH) { ctx.fillStyle = headBg; ctx.fillRect(0, 0, HW, OH); levelButtons(maxLevel(s, 'col'), false); }
    ctx.fillStyle = '#c5cad3';
    ctx.fillRect(0, HH - 1, vw, 1);
    ctx.fillRect(HW - 1, 0, 1, vh);
  }

  /** The outline beside the row numbers and above the column letters: a bracket for each group, and its − or + button. */
  private drawOutline(regions: Region[], bg: string, ink: string): void {
    const ctx = this.ctx;
    const vw = this.scroller.clientWidth, vh = this.scroller.clientHeight;
    const box = OUTLINE_STEP - 5;
    const button = (cx: number, cy: number, plus: boolean) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - box / 2, cy - box / 2, box, box);
      ctx.strokeStyle = '#7b8494';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(cx - box / 2) + 0.5, Math.round(cy - box / 2) + 0.5, box - 1, box - 1);
      ctx.fillStyle = ink;
      ctx.fillRect(Math.round(cx - box / 2 + 2), Math.round(cy) - 0.5, box - 4, 1.2);
      if (plus) ctx.fillRect(Math.round(cx) - 0.5, Math.round(cy - box / 2 + 2), 1.2, box - 4);
    };
    if (this.OW) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, this.HH, this.OW, vh);
      const done = new Set<number>();
      for (const g of regions) {
        if (done.has(g.y)) continue;
        done.add(g.y);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, g.y, this.OW, g.h);
        ctx.clip();
        const Y = (r: number) => g.y + this.rows.pos(r) - g.oy;
        for (const o of this.rowOutline) {
          if (o.to < g.r1 - 1 && o.button < g.r1) continue;
          if (o.from > g.r2 + 1 && o.button > g.r2) continue;
          const cx = (o.level - 1) * OUTLINE_STEP + OUTLINE_STEP / 2 + 2;
          const by = Y(o.button) + Math.min(this.rows.size(o.button) || DEFAULT_ROW_H * this.zoom, 20 * this.zoom) / 2;
          if (!o.collapsed) {
            const y1 = Y(o.from) + 2, y2 = Y(o.to + 1) - 1;
            ctx.strokeStyle = '#7b8494';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx + 0.5, Math.min(y1, by));
            ctx.lineTo(cx + 0.5, Math.max(y2, by));
            // a tick at the far end from the button
            const tip = o.button > o.to ? y1 : y2;
            ctx.moveTo(cx + 0.5, tip + 0.5);
            ctx.lineTo(cx + 5.5, tip + 0.5);
            ctx.stroke();
          }
          button(cx + 0.5, by, o.collapsed);
        }
        ctx.restore();
      }
    }
    if (this.OH) {
      ctx.fillStyle = bg;
      ctx.fillRect(this.HW, 0, vw, this.OH);
      const done = new Set<number>();
      for (const g of regions) {
        if (done.has(g.x)) continue;
        done.add(g.x);
        ctx.save();
        ctx.beginPath();
        ctx.rect(g.x, 0, g.w, this.OH);
        ctx.clip();
        const X = (c: number) => g.x + this.cols.pos(c) - g.ox;
        for (const o of this.colOutline) {
          if (o.to < g.c1 - 1 && o.button < g.c1) continue;
          if (o.from > g.c2 + 1 && o.button > g.c2) continue;
          const cy = (o.level - 1) * OUTLINE_STEP + OUTLINE_STEP / 2 + 2;
          const bx = X(o.button) + (this.cols.size(o.button) || DEFAULT_COL_W * this.zoom) / 2;
          if (!o.collapsed) {
            const x1 = X(o.from) + 2, x2 = X(o.to + 1) - 1;
            ctx.strokeStyle = '#7b8494';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.min(x1, bx), cy + 0.5);
            ctx.lineTo(Math.max(x2, bx), cy + 0.5);
            const tip = o.button > o.to ? x1 : x2;
            ctx.moveTo(tip + 0.5, cy + 0.5);
            ctx.lineTo(tip + 0.5, cy + 5.5);
            ctx.stroke();
          }
          button(bx, cy + 0.5, o.collapsed);
        }
        ctx.restore();
      }
    }
  }

  /**
   * A click on the outline: a group's − or + (hide or show its details), or a level button.
   * True when it was one.
   */
  private outlineClick(x: number, y: number): boolean {
    const s = this.sheet, wb = this.wb;
    if (!s || !wb || (!this.OW && !this.OH)) return false;
    const act = (label: string, fn: () => void) => { this.commitEdit(); if (this.editing) return; wb.edit(label, fn, this.place()); this.refresh(); this.host.changed(); };
    // level buttons
    if (this.OW && x < this.OW && y >= this.HH - OUTLINE_STEP - 1 && y < this.HH) {
      const n = Math.floor((x - 3) / OUTLINE_STEP) + 1;
      if (n >= 1 && n <= maxLevel(s, 'row') + 1) act(`Show Row Level ${n}`, () => showLevel(s, 'row', n));
      return true;
    }
    if (this.OH && y < this.OH && x >= this.HW - OUTLINE_STEP - 1 && x < this.HW) {
      const n = Math.floor((y - 3) / OUTLINE_STEP) + 1;
      if (n >= 1 && n <= maxLevel(s, 'col') + 1) act(`Show Column Level ${n}`, () => showLevel(s, 'col', n));
      return true;
    }
    // a group's button
    if (this.OW && x < this.OW && y >= this.HH) {
      const level = Math.floor((x - 2) / OUTLINE_STEP) + 1;
      const r = this.hit(this.HW, y).r;
      const g = groupAtButton(s, 'row', r, level, this.rowOutline);
      if (g) act(g.collapsed ? 'Show Detail' : 'Hide Detail', () => setCollapsed(s, 'row', g, !g.collapsed));
      return true;
    }
    if (this.OH && y < this.OH && x >= this.HW) {
      const level = Math.floor((y - 2) / OUTLINE_STEP) + 1;
      const c = this.hit(x, this.HH).c;
      const g = groupAtButton(s, 'col', c, level, this.colOutline);
      if (g) act(g.collapsed ? 'Show Detail' : 'Hide Detail', () => setCollapsed(s, 'col', g, !g.collapsed));
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- sheet tabs

  /** Finishes renaming a sheet's tab, while its name is being typed (and draws the tabs again). */
  private renaming: ((keep: boolean) => void) | null = null;

  /** A sheet tab's name still being typed is taken. */
  finishRename(): void {
    this.renaming?.(true);
  }

  renderTabs(): void {
    this.finishRename();
    const wb = this.wb;
    if (!wb) { this.tabsEl.replaceChildren(); return; }
    const items = wb.sheets.map((s, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `sh-tab${i === wb.active ? ' active' : ''}${s.dashboard ? ' dash-tab' : ''}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(i === wb.active));
      b.textContent = s.name;
      b.title = `${s.name}: double-click to rename, right-click for more`;
      b.addEventListener('click', () => this.goSheet(i));
      b.addEventListener('dblclick', () => this.renameSheet(i));
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.goSheet(i);
        this.sheetMenu(e.clientX, e.clientY);
      });
      return b;
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'sh-tab-add';
    add.textContent = '+';
    add.title = 'New sheet';
    add.addEventListener('click', () => this.addSheet());
    this.tabListEl.replaceChildren(...items);
    this.tabsEl.replaceChildren(this.tabListEl, add);
  }

  addSheet(): void {
    const wb = this.wb;
    if (!wb) return;
    this.commitEdit();
    if (this.editing) return;
    const s = wb.edit('New Sheet', () => wb.addSheet(undefined, wb.active + 1), this.place());
    this.goSheet(wb.sheets.indexOf(s));
  }

  /** A new dashboard sheet after the one showing. */
  addDashboard(): void {
    const wb = this.wb;
    if (!wb) return;
    this.commitEdit();
    if (this.editing) return;
    let n = 1;
    while (wb.sheetNamed(`Dashboard${n === 1 ? '' : n}`)) n++;
    const s = wb.edit('New Dashboard', () => {
      const sh = wb.addSheet(`Dashboard${n === 1 ? '' : n}`, wb.active + 1);
      sh.setDashboard(newDashboard());
      return sh;
    }, this.place());
    this.goSheet(wb.sheets.indexOf(s));
  }

  renameSheet(i: number): void {
    const wb = this.wb;
    if (!wb) return;
    this.finishRename();
    const btn = this.tabListEl.children[i] as HTMLElement | undefined;
    if (!btn) return;
    const s = wb.sheets[i];
    const box = document.createElement('input');
    box.className = 'sh-tab-name';
    box.value = s.name;
    box.setAttribute('aria-label', 'Sheet name');
    btn.replaceWith(box);
    box.focus();
    box.select();
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      this.renaming = null;
      const name = box.value.trim().replace(/[\\/?*[\]:]/g, '').slice(0, 31);
      if (keep && name && name !== s.name && wb.sheets.includes(s)) {
        const problem = sheetNameProblem(name, wb.sheets.filter((x) => x !== s).map((x) => x.name));
        if (problem) this.host.flash(problem);
        else wb.edit('Rename Sheet', () => s.rename(name), this.place());
      }
      this.renderTabs();
      this.focus();
    };
    this.renaming = finish;
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    box.addEventListener('blur', () => finish(true));
  }

  private sheetMenu(x: number, y: number): void {
    const wb = this.wb!;
    const i = wb.active;
    popupMenu(x, y, [
      ['Insert Sheet', () => this.addSheet()],
      ['Insert Dashboard', () => this.addDashboard()],
      ['Rename…', () => this.renameSheet(i)],
      ['Delete Sheet', () => this.deleteSheet(), wb.sheets.length > 1],
      null,
      ['Move Left', () => this.moveSheet(-1), i > 0],
      ['Move Right', () => this.moveSheet(1), i < wb.sheets.length - 1],
    ]);
  }

  deleteSheet(): void {
    const wb = this.wb;
    if (!wb) return;
    const s = wb.sheet;
    if (wb.sheets.length < 2) { this.host.flash('A workbook needs at least one sheet.'); return; }
    // what was being typed on the sheet goes with it, and so does what was picked on it
    this.cancelEdit();
    this.chartSel = null;
    this.objSel = null;
    wb.edit('Delete Sheet', () => wb.removeSheet(s), this.place());
    this.metricsKey = '';
    this.renderTabs();
    this.restoreScroll();
    this.render();
    this.host.changed();
  }

  moveSheet(step: number): void {
    const wb = this.wb!;
    const i = wb.active, j = i + step;
    if (j < 0 || j >= wb.sheets.length) return;
    const list = wb.sheets.slice();
    [list[i], list[j]] = [list[j], list[i]];
    wb.edit('Move Sheet', () => wb.setSheets(list), this.place());
    wb.active = j;
    this.renderTabs();
  }

  // ---------------------------------------------------------------- selecting

  /** Select a block (the active cell at `active`). */
  select(range: Range, active: Cursor = { r: range.r1, c: range.c1 }, anchor: Cursor = active, reveal = true, more?: Range[]): void {
    const s = this.sheet;
    if (!s) return;
    const r = normRange({ r1: clampR(range.r1), c1: clampC(range.c1), r2: clampR(range.r2), c2: clampC(range.c2) });
    this.sels.set(s, { active: { r: clampR(active.r), c: clampC(active.c) }, anchor: { r: clampR(anchor.r), c: clampC(anchor.c) }, range: r, ...(more?.length ? { more } : {}) });
    const reach = selReach({ range: r, active: { r: clampR(active.r), c: clampC(active.c) } });
    this.revealed = { r: 0, c: 0 };
    if (reach.r + 30 > this.extentRows || reach.c + 8 > this.extentCols) { this.metricsKey = ''; }
    if (reveal) this.reveal(active.r, active.c);
    this.render();
    this.host.changed();
  }

  selectCell(r: number, c: number): void {
    const s = this.sheet!;
    const m = s.mergeAt(r, c);
    this.select(m ?? { r1: r, c1: c, r2: r, c2: c }, { r: m?.r1 ?? r, c: m?.c1 ?? c });
  }

  /** Grow the selection from its anchor to a cell (the last block, when several are selected). */
  private extendTo(r: number, c: number, reveal = true): void {
    const sel = this.sel;
    const range = growToMerges(this.sheet!, { r1: sel.anchor.r, c1: sel.anchor.c, r2: r, c2: c });
    this.select(range, sel.active, sel.anchor, false, sel.more);
    if (reveal) this.reveal(r, c);
  }

  /** The corner of the selection that Shift with an arrow or Home moves: the one away from the anchor. */
  private movingCorner(): Cursor {
    const { anchor, range } = this.sel;
    return { r: anchor.r === range.r1 ? range.r2 : range.r1, c: anchor.c === range.c1 ? range.c2 : range.c1 };
  }

  /** Every block selected: the one being worked in first. */
  areas(): Range[] {
    const sel = this.sel;
    return [sel.range, ...(sel.more ?? [])];
  }

  /** The blocks selected, to keep beside the one about to be. */
  private areasKept(): Range[] {
    const sel = this.sel;
    return [...(sel.more ?? []), sel.range];
  }

  /** Select several blocks (Go To Special, Find All); the active cell is the first block's corner unless given. */
  selectAreas(areas: Range[], active?: Cursor): void {
    if (!areas.length) return;
    const i = active ? Math.max(0, areas.findIndex((a) => inRange(a, active.r, active.c))) : 0;
    const first = areas[i];
    const at = active && inRange(first, active.r, active.c) ? active : { r: first.r1, c: first.c1 };
    this.select(first, at, at, true, areas.filter((_, j) => j !== i));
  }

  /** Ctrl+A: the table around the active cell, then the whole sheet. */
  selectAll(): void {
    const s = this.sheet!;
    const sel = this.sel;
    const region = s.currentRegion(sel.active.r, sel.active.c);
    const isOne = region.r1 === region.r2 && region.c1 === region.c2;
    if (!isOne && !sameRange(region, sel.range)) this.select(region, sel.active, sel.active, false);
    else this.select({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, sel.active, sel.active, false);
  }

  selectRows(): void {
    const sel = this.sel;
    this.select({ r1: sel.range.r1, c1: 0, r2: sel.range.r2, c2: MAX_COLS - 1 }, sel.active, sel.active, false);
  }

  selectCols(): void {
    const sel = this.sel;
    this.select({ r1: 0, c1: sel.range.c1, r2: MAX_ROWS - 1, c2: sel.range.c2 }, sel.active, sel.active, false);
  }

  /** Move the active cell (arrows, Enter, Tab); with `extend`, grow the selection instead. */
  move(dr: number, dc: number, extend = false, jump = false): void {
    const s = this.sheet!;
    const sel = this.sel;
    if (extend) {
      const cur = this.movingCorner();
      const to = jump ? this.edge(cur, dr, dc) : this.step(cur, dr, dc);
      this.extendTo(to.r, to.c);
      return;
    }
    const from = sel.active;
    const to = jump ? this.edge(from, dr, dc) : this.step(from, dr, dc);
    const m = s.mergeAt(to.r, to.c);
    this.select(m ?? { r1: to.r, c1: to.c, r2: to.r, c2: to.c }, { r: m?.r1 ?? to.r, c: m?.c1 ?? to.c });
  }

  /** One cell on, skipping hidden rows and columns and the rest of a merged block. */
  private step(from: Cursor, dr: number, dc: number): Cursor {
    // (Page Up on the first row, Page Down on the last: no way to pass over the cell's own hidden row or column)
    if (!dr && !dc) return { r: from.r, c: from.c };
    const s = this.sheet!;
    let { r, c } = from;
    const m = s.mergeAt(r, c);
    if (m) {
      if (dr > 0) r = m.r2;
      if (dc > 0) c = m.c2;
      if (dr < 0) r = m.r1;
      if (dc < 0) c = m.c1;
    }
    const shut = () => (dr ? rowShut(s, r) : colShut(s, c)), off = () => r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS;
    const ur = Math.sign(dr), uc = Math.sign(dc);
    r += dr; c += dc;
    while (!off() && shut()) { r += ur; c += uc; }
    // (a page on, with only hidden rows past it: the last one shown before those)
    if (off() && Math.abs(dr + dc) > 1) {
      r = Math.min(MAX_ROWS - 1, Math.max(0, from.r + dr)); c = Math.min(MAX_COLS - 1, Math.max(0, from.c + dc));
      while (shut() && (r !== from.r || c !== from.c)) { r -= ur; c -= uc; }
    }
    // nothing but hidden rows (columns) that way, or the sheet's edge: stay, rather than land on a hidden one
    if (off()) return { r: from.r, c: from.c };
    return { r, c };
  }

  /**
   * Page Down and Page Up: the active cell goes down (up) by the rows that fill the window, as
   * tall as they really are, and the window scrolls by the same distance, so the cell stays
   * where it was on the screen.
   */
  private pageMove(dir: 1 | -1, extend: boolean): void {
    this.layout();
    const sc = this.scroller;
    const { FH, y0 } = this.frozen();
    const room = Math.max(this.rows.def, sc.clientHeight - y0 - FH - 40);
    const sel = this.sel;
    const from = extend ? this.movingCorner().r : sel.active.r;
    const startPos = this.rows.pos(from);
    let to = dir > 0 ? this.rows.at(startPos + room) : this.rows.at(Math.max(0, startPos - room));
    // at least one row (the window may be shorter than the row)
    if (dir > 0 && to <= from) to = from + 1;
    if (dir < 0 && to >= from) to = from - 1;
    to = Math.max(0, Math.min(MAX_ROWS - 1, to));
    const top = sc.scrollTop;
    this.move(to - from, 0, extend);
    sc.scrollTop = Math.max(0, top + this.rows.pos(to) - startPos);
  }

  /** Ctrl+arrow: to the edge of the block of filled cells, or the next filled cell. */
  private edge(from: Cursor, dr: number, dc: number): Cursor {
    const s = this.sheet!;
    const filled = (r: number, c: number) => {
      // (the guarded reader: a column past the last one is empty, not the next row's first cell)
      const v = s.value(r, c);
      return (v !== undefined && v !== null && v !== '') || !!s.cell(r, c)?.structure;
    };
    // (hidden rows and columns, filtered out ones too, are passed over as if they weren't there, as in Excel)
    const hidden = (at: Cursor) => (dr ? rowShut(s, at.r) : colShut(s, at.c));
    const step = (at: Cursor, by: 1 | -1 = 1): Cursor => {
      let { r, c } = at;
      // bounded: one row or column a time, and only those on the sheet can be hidden
      do { r += by * dr; c += by * dc; } while (hidden({ r, c }));
      return { r, c };
    };
    const limitR = dr > 0 ? Math.max(s.lastRow, from.r) + 1 : 0, limitC = dc > 0 ? Math.max(s.lastCol, from.c) + 1 : 0;
    const inside = ({ r, c }: Cursor) => r >= 0 && c >= 0 && (dr <= 0 || r <= limitR) && (dc <= 0 || c <= limitC) && r < MAX_ROWS && c < MAX_COLS;
    const full = (at: Cursor) => inside(at) && filled(at.r, at.c);
    let at = step(from);
    if (filled(from.r, from.c) && full(at)) {
      for (let on = step(at); full(on); on = step(on)) at = on;
      return at;
    }
    while (inside(at) && !filled(at.r, at.c)) at = step(at);
    if (inside(at)) return at;
    // nothing filled that way: past the last cell in use, the sheet's end or its first row or column
    let end: Cursor = dr > 0 || dc > 0
      ? { r: dr > 0 ? (s.lastRow < from.r ? MAX_ROWS - 1 : clampR(limitR)) : from.r, c: dc > 0 ? (s.lastCol < from.c ? MAX_COLS - 1 : clampC(limitC)) : from.c }
      : { r: dr ? 0 : from.r, c: dc ? 0 : from.c };
    // (a hidden one there: the next shown past it, else the last shown before it)
    if (hidden(end)) {
      const past = step(end);
      end = past.r >= 0 && past.c >= 0 && past.r < MAX_ROWS && past.c < MAX_COLS ? past : step(end, -1);
    }
    // (none shown that way: it stays)
    return (end.r - from.r) * dr + (end.c - from.c) * dc > 0 ? end : from;
  }

  // ---------------------------------------------------------------- typing in a cell

  /** Insert > Symbol: type text at the caret in the cell being typed in, or start typing in the active cell (keeping what is there). */
  typeText(text: string): boolean {
    if (!this.sheet) return false;
    if (!this.editing) this.editCell();
    if (!this.editing) return false;
    const inp = this.input;
    inp.setRangeText(text, inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length, 'end');
    this.host.typing(inp.value);
    this.fitInput();
    return true;
  }

  /** Start typing in the active cell: `text` replaces it (typing), or undefined keeps it (F2, double-click). */
  editCell(text?: string): void {
    const s = this.sheet;
    if (!s) return;
    const active = this.sel.active;
    const m = s.mergeAt(active.r, active.c);
    const r = m?.r1 ?? active.r, c = m?.c1 ?? active.c;
    const cell = s.cell(r, c);
    if (cell?.structure && text === undefined) {
      this.host.editStructure(r, c);
      return;
    }
    const original = s.editInput(r, c) ?? '';
    const runs = runsOf(cell);
    this.editing = { r, c, mode: text === undefined ? 'edit' : 'enter', original, runs, sheet: s };
    this.input.setText(text ?? original, text === undefined ? looksForInput(original, runs) : undefined);
    this.input.hidden = false;
    this.pointRef = null;
    this.placeInput();
    this.input.focus();
    const end = this.input.value.length;
    this.input.setSelectionRange(end, end);
    this.host.typing(this.input.value);
    this.render();
  }

  /** Type in the formula bar: the same as typing in the cell. */
  beginFromBar(): void {
    if (!this.editing) {
      const s = this.sheet!;
      const active = this.sel.active;
      const m = s.mergeAt(active.r, active.c);
      const r = m?.r1 ?? active.r, c = m?.c1 ?? active.c;
      if (s.cell(r, c)?.structure) return;
      const runs = runsOf(s.cell(r, c));
      this.editing = { r, c, mode: 'edit', original: s.editInput(r, c) ?? '', runs, sheet: s };
      this.input.setText(this.editing.original, looksForInput(this.editing.original, runs));
      this.input.hidden = false;
      this.placeInput();
      this.render();
    }
  }

  /** The formula bar's text changed. */
  setTyping(text: string, start = text.length, end = start): void {
    if (!this.editing) this.beginFromBar();
    this.pointRef = null;
    this.input.setTypedValue(text, end);
    this.input.setSelectionRange(start, end);
    this.fitInput();
  }

  /** The formula bar's cursor or selection moved without changing text. */
  setTypingSelection(start: number, end = start): void {
    if (!this.editing) return;
    this.pointRef = null;
    this.input.setSelectionRange(start, end);
  }

  private placeInput(): void {
    const e = this.editing;
    if (!e) return;
    const rect = this.cellRect(e.r, e.c);
    const inp = this.input;
    if (!rect) { inp.style.left = '-9999px'; return; }
    const style = this.sheet!.styleAt(e.r, e.c);
    inp.style.font = this.font(style);
    inp.style.left = `${rect.x + this.scroller.scrollLeft}px`;
    inp.style.top = `${rect.y + this.scroller.scrollTop}px`;
    inp.style.minWidth = `${rect.w + 1}px`;
    inp.style.minHeight = `${rect.h + 1}px`;
    inp.style.textAlign = style?.align ?? 'left';
    // one line of text sits on the line the cell draws it on (under the box's own 2 px border); more start at the cell's top
    let top = 2;
    if (!style?.wrap && !inp.value.includes('\n')) {
      this.measureCtx.font = this.font(style);
      const up = this.measureCtx.measureText('g').fontBoundingBoxAscent || ((style?.size ?? CELL_SIZE) * 96) / 72 * this.zoom * 0.95;
      top = Math.max(0, this.baselineIn(rect.h, style, this.roomUnder('', style)) - up - 2);
    }
    inp.style.paddingTop = `${top}px`;
    this.fitInput();
  }

  /** The typing box grows to the right as text is typed, like Excel's. */
  private fitInput(): void {
    const inp = this.input;
    const lines = inp.value.split('\n');
    const w = Math.max(...lines.map((l) => this.textWidth(l + 'MM', inp.style.font || this.font(undefined))));
    inp.style.width = `${Math.min(w + 8, this.scroller.clientWidth * 0.8)}px`;
    inp.style.height = 'auto';
    inp.style.height = `${inp.scrollHeight}px`;
  }

  /** Typing a data validation alert holds out of the cell while it asks (not put in yet). */
  get typingHeld(): boolean {
    return this.alerting && !!(this.editing ?? this.aside);
  }

  /**
   * Put what was typed into the cell. False when nothing was being typed. Typing that breaks the
   * cell's data validation rule stays in the cell while its alert asks what to do (`force` puts
   * it in anyway).
   */
  commitEdit(dr = 0, dc = 0, allSelected = false, force = false, byEnter = false): boolean {
    const e = this.editing;
    const wb = this.wb;
    if (!e || !wb) return false;
    const s = e.sheet;
    const text = this.input.value;
    // part of the text bold, italic… (only typed text holds it)
    const runs = runsForInput(text, this.input.charLooks);
    if (this.alerting) return true;
    const rule = !force && text !== e.original && this.host.invalid ? s.validationAt(e.r, e.c) : undefined;
    if (rule && !rule.noAlert && !this.typedPasses(s, rule, e.r, e.c, text)) {
      this.alerting = true;
      const bring = this.host.holdTab?.();
      void this.host.invalid!(rule, text).then((what) => {
        this.alerting = false;
        if (this.editing !== e) {
          if (this.aside !== e) return;
          this.aside = null;
          if (what === 'cancel') return;
          // (typed on in its own workbook, as if that had shown all along; Keep Value goes back to the tab showing now)
          const at = wb.sheets.indexOf(s), back = at < 0 ? null : bring?.();
          if (!back || this.wb !== wb) { this.host.flash(`What was typed was not kept: its ${at < 0 ? 'sheet was deleted' : 'workbook was closed'}.`, 6000); return; }
          this.goSheet(at);
          this.editing = e;
          this.input.setText(text, looksForInput(text, runs));
          this.input.hidden = false;
          this.placeInput();
          this.fitInput();
          this.host.typing(text);
          if (what === 'keep') { this.commitEdit(dr, dc, allSelected, true, byEnter); back(); return; }
        }
        if (what === 'keep') this.commitEdit(dr, dc, allSelected, true, byEnter);
        else if (what === 'cancel') this.cancelEdit();
        else { this.input.focus(); this.input.select(); }
      });
      return true;
    }
    const areas = this.areas();
    // Ctrl+Enter: every cell of each block (a whole column or row: as far as the cells in use go, and one more)
    const filled = areas.map((sel) => ({
      sel,
      lastR: sel.r2 >= MAX_ROWS - 1 ? Math.min(sel.r2, Math.max(s.lastRow, e.r, sel.r1) + 1) : sel.r2,
      lastC: sel.c2 >= MAX_COLS - 1 ? Math.min(sel.c2, Math.max(s.lastCol, e.c, sel.c1) + 1) : sel.c2,
    }));
    const changed = text !== e.original || !sameRuns(runs, e.runs);
    // (a selection that is one merged block is one cell, as when moving within it)
    const one = filled[0].sel, oneMerge = areas.length === 1 ? s.mergeAt(one.r1, one.c1) : null;
    const single = !!oneMerge && oneMerge.r1 === one.r1 && oneMerge.c1 === one.c1 && oneMerge.r2 === one.r2 && oneMerge.c2 === one.c2;
    const fillCells = allSelected && (changed || (!single && (areas.length > 1 || filled[0].lastR > one.r1 || filled[0].lastC > one.c1)));
    if (fillCells
      && filled.reduce((n, f) => n + (f.lastR - f.sel.r1 + 1) * (f.lastC - f.sel.c1 + 1), 0) > MAX_CELLS) {
      this.host.flash(`That is more than ${MAX_CELLS.toLocaleString('en-US')} cells. Select fewer cells, or fill a part at a time.`, 5000);
      return true; // the typing stays open
    }
    this.editing = null;
    this.pointRef = null;
    this.input.hidden = true;
    this.copied = null;
    this.host.cancelCopy?.(true);
    if (changed || fillCells) {
      // a line break typed in (Alt+Enter) turns Wrap Text on, as in Excel, so it shows (a wrap taken off afterwards stays off)
      const breaks = (t: string) => t.split('\n').length;
      const wrapsAt = (r: number, c: number) => {
        // (a molfile typed in becomes a structure)
        if (breaks(text.trimEnd()) <= breaks(e.original) || /^M {2}END/m.test(text) || (text.startsWith('=') && s.styleAt(r, c)?.numFmt !== '@') || s.styleAt(r, c)?.wrap) return;
        s.patchStyle({ r1: r, c1: c, r2: r, c2: c }, { wrap: true });
      };
      wb.edit('Typing', () => {
        if (allSelected) {
          // the same typing in every selected cell, in every block (formulas move with each cell)
          // (a date left as it was goes in whole, with the part of a second its text leaves out)
          // (and a percentage as the box shows it: the 1.5 a percent cell holds would be 1.5% in another)
          const held = changed ? text : s.effectiveInput(e.r, e.c) ?? '';
          const raw = text.endsWith('%') ? text : held, fmt = changed ? undefined : s.styleAt(e.r, e.c)?.numFmt;
          const block = { rows: 1, cols: 1, cells: [[{ input: text }]], origin: { row: e.r, col: e.c } };
          // (records the filter hides are left as they are, as in Excel)
          const out = s.filteredOut();
          for (const { sel, lastR, lastC } of filled) {
            // (only the merged blocks that reach this block are looked at, not every merge for every cell)
            const under = s.underMerge({ r1: sel.r1, c1: sel.c1, r2: lastR, c2: lastC });
            for (let r = sel.r1; r <= lastR; r++) for (let c = sel.c1; c <= lastC; c++) {
              // (unchanged typing leaves the cell it was typed in as it is: retyping it would rebuild it,
              // losing a Data Types card or turning 1.2 in a percent cell into 1.2%)
              if (!changed && r === e.r && c === e.c) continue;
              if (r !== e.r && out(r)) continue;
              // (the hidden cells inside a merged block are left alone, as in Excel)
              if (under(r, c)) continue;
              // (unchanged typing taken from a calculated column leaves the cells that already calculate it as they are)
              const def = changed ? null : s.defAt(r, c);
              if (def && text.startsWith('=') && normalizeFormula(shiftFormula(text, r - e.r, c - e.c)) === normalizeFormula(shiftFormula(def.formula, r - def.firstRow, 0))) continue;
              if (text.startsWith('=') && s.styleAt(r, c)?.numFmt !== '@') s.paste({ row: r, col: c }, block, 'values');
              else {
                const had = s.styleAt(r, c)?.numFmt, own = had && /^general$/i.test(had) ? undefined : had;
                // (a date into a percent or text cell as the box shows it: its day number would be 100 times too small, or a text)
                // (and that date's number as a percentage, with the part of a second the box leaves out)
                const number = raw.trim() && Number.isFinite(Number(raw)) ? Number(raw) : undefined, percent = !!own && own !== '@' && isPercent(own, number);
                const whole = percent && number !== undefined && held !== text ? percentToEdit(raw, own) ?? raw : text;
                s.typeInput(r, c, own === '@' || percent ? whole : raw, runs);
                // (the format of the cell it comes from, not the one the typing alone suggests: 95.0%, not 95%)
                // (95% goes in as 95 under a heading that says %: no percentage any more)
                const now = s.styleAt(r, c)?.numFmt;
                if (fmt && !own && (now && !/^general$/i.test(now) || had && dateKind(fmt) || held !== text && s.cell(r, c)?.input === raw)) s.patchStyle({ r1: r, c1: c, r2: r, c2: c }, { numFmt: fmt });
              }
              wrapsAt(r, c);
            }
          }
        } else {
          this.typeInto(s, e.r, e.c, text, runs);
          wrapsAt(e.r, e.c);
          this.widenForDate(s, e.r, e.c, text);
        }
      }, this.place());
      this.metricsKey = '';
      // (a molfile keeps its first lines, a blank title line included: only its end is trimmed)
      if (!allSelected && text.trim() && !text.startsWith('=')) this.host.typed?.(e.r, e.c, clipboardChemistryText(text));
    }
    this.host.typing(null);
    this.scroller.focus({ preventScroll: true });
    if (dr || dc) this.moveWithin(dr, dc, byEnter);
    else this.render();
    this.host.changed();
    return true;
  }

  /** Excel widens a column still at its first width to fit a date or time typed in it, rather than show ####. */
  widenForDate(s: Sheet, r: number, c: number, text: string): void {
    if (s.colWidths.has(c) || !text.trim()) return;
    const typed = readTyped(text);
    const style = s.styleAt(r, c);
    const fmt = style?.numFmt ?? typed.format;
    if (!fmt || !/[dmyh]/i.test(fmt.replace(/"[^"]*"|\[[^\]]*\]/g, '')) || /[0#?]/.test(fmt)) return;
    const v = typed.formula ? this.wb!.formulaAt(s, text, { row: r, col: c }, r, c) : typed.value;
    if (typeof v !== 'number') return;
    const w = this.textWidth(formatValue(v, fmt).text, this.font(style, 1)) + 10;
    if (w > DEFAULT_COL_W) s.setColWidth(c, Math.min(600, Math.ceil(w)));
  }

  /** Would typing this into a cell pass its rule? (A formula's answer isn't known yet, so it passes, and Circle Invalid Data finds it.) */
  private typedPasses(s: Sheet, rule: Validation, r: number, c: number, text: string): boolean {
    const typed = readTyped(text);
    // in a cell formatted as Text what is typed stays text: a formula is its own letters, 00123 is five characters long
    const asText = s.styleAt(r, c)?.numFmt === '@';
    if (typed.formula && !asText) return true;
    // a custom rule's formula reads the workbook: with the typing in the cell, not what it held before
    if (rule.kind === 'custom') {
      const host = this.wb!.validationHost(s);
      return this.wb!.trial(() => s.typeInput(r, c, text), () => passes(rule, s.value(r, c), s.shownText(r, c), s, host, r, c));
    }
    if (asText) {
      const own = text.startsWith("'") ? text.slice(1) : text;
      return passes(rule, own === '' ? null : own, own, s, this.wb!.validationHost(s), r, c);
    }
    // what the cell would hold, not the raw typing: percent entry (95 in a percent cell is 0.95) and a
    // unit converted to the cell's (outside review of #976)
    const host = this.wb!.validationHost(s);
    // (tried in the cell, as the commit itself types it (typeInto), only where the cell would hold
    // something else than the typing reads as: a trial recalculates what depends on the cell twice;
    // outside review of #1078)
    const fmt = s.styleAt(r, c)?.numFmt;
    if (s.colDefs.has(c) || percentEntry(text, fmt) !== text || s.unitEntryAt(r, c, text, fmt).input !== text) {
      return this.wb!.trial(() => this.typeInto(s, r, c, text), () => passes(rule, s.value(r, c), s.shownText(r, c), s, host, r, c));
    }
    return passes(rule, typed.value, formatValue(typed.value, fmt ?? typed.format).text, s, host, r, c);
  }

  /** Typing into a property column puts back its own formula when the typing is that formula, or nothing at all. */
  private typeInto(s: Sheet, r: number, c: number, text: string, runs?: TextRun[]): void {
    const def = s.colDefs.get(c);
    const cell = s.cell(r, c);
    if (def && r >= def.firstRow && !text) {
      // emptying a typed-over value brings the calculated one back
      s.setCell(r, c, { style: cell?.style });
      return;
    }
    s.typeInput(r, c, text, runs);
  }

  /**
   * Bold, Italic or Underline pressed while typing in a cell: on the selected text, or on what
   * is typed next (as in Excel). False when not typing, or typing a formula (whose answer has
   * one look).
   */
  styleTyping(key: ToggleLook): boolean {
    const e = this.editing;
    if (!e || !this.sheet) return false;
    if (this.input.value.startsWith('=')) return true;
    const base = this.sheet.styleAt(e.r, e.c);
    this.input.toggle(key, !!base?.[key as 'bold' | 'italic' | 'underline'], base?.excel?.u);
    this.input.focus();
    this.host.changed();
    return true;
  }

  /** Whether the text being typed has a look where the caret is (the ribbon's Bold shows pressed). */
  typingHas(key: ToggleLook): boolean | null {
    const e = this.editing;
    if (!e || !this.sheet || this.input.value.startsWith('=')) return null;
    return this.input.has(key, !!this.sheet.styleAt(e.r, e.c)?.[key as 'bold' | 'italic' | 'underline']);
  }

  cancelEdit(): void {
    if (!this.editing) return;
    this.editing = null;
    this.pointRef = null;
    this.input.hidden = true;
    this.host.typing(null);
    if (document.activeElement === this.input.el) this.scroller.focus({ preventScroll: true });
    this.render();
  }

  /** Enter while typing (here or in the formula bar): what was typed goes in, and the selection moves as Settings says; with Ctrl it goes in every selected cell and stays. */
  enterEdit(e: KeyboardEvent): void {
    const all = e.ctrlKey || e.metaKey;
    const [dr, dc] = all ? [0, 0] : enterStep(e.shiftKey);
    this.commitEdit(dr, dc, all, false, true);
  }

  /** Enter and Tab move within a selected block, as in Excel; otherwise one cell on (`byEnter`: across a row by Enter isn't Tab's run of cells, which Enter ends). */
  private moveWithin(dr: number, dc: number, byEnter = false): void {
    const sel = this.sel;
    const R = sel.range;
    if (sel.more?.length) { this.moveAcrossAreas(dr || dc, !!dr); return; }
    if (R.r1 === R.r2 && R.c1 === R.c2 || this.sheet!.mergeAt(sel.active.r, sel.active.c) && sameRange(this.sheet!.mergeAt(sel.active.r, sel.active.c)!, R)) {
      // as in Excel, Enter after typing across a row with Tab goes to the next row's first cell
      const a = sel.active, t = this.tabStart;
      const carry = t && t.sheet === this.sheet && t.at.r === a.r && t.at.c === a.c;
      this.tabStart = null;
      if (dc && !dr && !byEnter) {
        const start = carry ? t.c : a.c;
        this.move(0, dc);
        this.tabStart = { sheet: this.sheet!, c: start, at: { ...this.sel.active } };
      } else if (dr === 1 && carry) this.selectCell(this.step({ r: a.r, c: t.c }, 1, 0).r, t.c);
      else this.move(dr, dc);
      return;
    }
    let { r, c } = sel.active;
    // (hidden rows and columns and merge interiors are passed over, as in Excel: it moves among the cells shown)
    const s = this.sheet!;
    const shown = shownIn(s);
    const way: Way = { box: R, down: !!dr }, dir = (dr || dc) > 0 ? 1 : -1, size = waySize(way);
    let i = nextShown(shown, way, wayPlace(way, r, c) + dir, dir);
    // (past the last, on from the first; with nothing shown, it stays)
    if (i < 0 || i >= size) i = nextShown(shown, way, dir > 0 ? 0 : size - 1, dir);
    if (i >= 0 && i < size) ({ r, c } = wayCell(way, i));
    const m = s.mergeAt(r, c);
    if (m) { r = m.r1; c = m.c1; }
    this.sels.set(this.sheet!, { ...sel, active: { r, c } });
    this.reveal(r, c);
    this.render();
    this.host.changed();
  }

  /** Enter and Tab with several blocks selected: on through each block, then into the next (as in Excel); `down`: a column at a time (Enter that goes down or up), otherwise a row at a time. */
  private moveAcrossAreas(dir: number, down: boolean): void {
    const sel = this.sel;
    const R = sel.range, { r, c } = sel.active;
    const way: Way = { box: R, down }, size = waySize(way), from = wayPlace(way, r, c), step = dir > 0 ? 1 : -1;
    // (past the hidden rows and columns and merge interiors)
    const s = this.sheet!;
    const shown = shownIn(s), i = nextShown(shown, way, from + step, step);
    if (i >= 0 && i < size) {
      this.sels.set(this.sheet!, { ...sel, active: wayCell(way, i) });
    } else {
      // the next block becomes the one worked in, starting at its first cell (or its last, going back)
      const all = [R, ...sel.more!];
      const next = all[(dir > 0 ? 1 : all.length - 1) % all.length];
      const rest = dir > 0 ? [...all.slice(2), R] : [R, ...all.slice(1, -1)];
      const way2: Way = { box: next, down }, size2 = waySize(way2);
      let j = nextShown(shown, way2, dir > 0 ? 0 : size2 - 1, step);
      if (j < 0 || j >= size2) j = dir > 0 ? 0 : size2 - 1;   // (a block with nothing shown: its corner)
      const { r: rr, c: cc } = wayCell(way2, j), m = s.mergeAt(rr, cc);
      const at = m ? { r: m.r1, c: m.c1 } : { r: rr, c: cc };
      this.sels.set(this.sheet!, { active: at, anchor: at, range: next, more: rest });
    }
    this.reveal(this.sel.active.r, this.sel.active.c);
    this.render();
    this.host.changed();
  }

  /** Where typing across a row with Tab started (Enter goes back to that column on the next row). */
  private tabStart: { sheet: Sheet; c: number; at: Cursor } | null = null;

  /** Is the typing at a place where clicking a cell should put its address in (a formula, after an operator)? */
  private pointing(): boolean {
    if (!this.editing) return false;
    const v = this.input.value;
    if (!v.startsWith('=')) return false;
    if (this.pointRef) return true;
    const before = v.slice(0, this.input.selectionStart ?? v.length).trimEnd();
    return /[=(,+\-*/^&<>:]$/.test(before);
  }

  /** As in Excel, Shift+click goes on from a cell's address typed by hand just before the insertion point (=SUM(B2), or a range's (=SUM(B2:B3): taken as one clicked. */
  private pointFromTyped(): void {
    const inp = this.input, at = inp.selectionStart ?? inp.value.length, before = inp.value.slice(0, at);
    if (!this.editing || this.pointRef || at !== inp.selectionEnd || !before.startsWith('=')) return;
    const typed = /[=(,+\-*/^&<>;\s]((\$?[A-Z]{1,3}\$?\d{1,7})(?::\$?[A-Z]{1,3}\$?\d{1,7})?)$/i.exec(before);
    // (not in a text or a sheet's name in quotes, nor where more of the word follows)
    if (!typed || (before.split('"').length - 1) % 2 || (before.replace(/"[^"]*"/g, '').split("'").length - 1) % 2 || /^[\w.($!:']/.test(inp.value.slice(at))) return;
    const cell = parseRange(typed[2].replace(/\$/g, '').toUpperCase());
    if (!cell) return;
    // (the # of a spilled range, =SUM(B2|#), goes with its cell: left after a range, the formula couldn't be read)
    this.pointRef = { start: at - typed[1].length, end: inp.value[at] === '#' ? at + 1 : at };
    this.pointFrom = { r: cell.r1, c: cell.c1 };
    this.pointTyped = typed[2].includes('$') ? typed[2].toUpperCase() : null;
  }

  /** The address with $ signs typed by hand that Shift+click goes on from, which keeps them ($B$2:B6); null for one clicked. */
  private pointTyped: string | null = null;

  /** Put a reference in the formula being typed, replacing the one put in by the last click. */
  private putRef(range: Range): void {
    const inp = this.input;
    // (from the corner at the cell typed with $ signs, which are kept, to the one across: the first corner where merged cells took the range past that cell both ways)
    const across = (at: number, a: number, b: number): [number, number] => (at === b ? [b, a] : [a, b]);
    const [r, farR] = across(this.pointFrom.r, range.r1, range.r2), [c, farC] = across(this.pointFrom.c, range.c1, range.c2);
    const signs = this.pointRef && this.pointTyped ? /^(\$?)[A-Z]+(\$?)/.exec(this.pointTyped) : null;
    const text = signs ? `${cellName(r, c).replace(/^([A-Z]+)/, (_m, col: string) => `${signs[1]}${col}${signs[2]}`)}:${cellName(farR, farC)}` : rangeName(range);
    const at = this.pointRef ?? { start: inp.selectionStart ?? inp.value.length, end: inp.selectionEnd ?? inp.value.length };
    inp.value = inp.value.slice(0, at.start) + text + inp.value.slice(at.end);
    this.pointRef = { start: at.start, end: at.start + text.length };
    inp.setSelectionRange(this.pointRef.end, this.pointRef.end);
    this.fitInput();
    this.host.typing(inp.value);
  }

  /**
   * The block a formula is given for cells pointed at from one to another: as wide as the merged cells
   * it touches. A merged cell alone is its first cell, which holds its value.
   */
  private pointed(from: Cursor, to: Cursor): Range {
    const s = this.sheet!;
    const r = growToMerges(s, { r1: from.r, c1: from.c, r2: to.r, c2: to.c });
    const m = s.mergeAt(from.r, from.c);
    return m && sameRange(m, r) ? { r1: m.r1, c1: m.c1, r2: m.r1, c2: m.c1 } : r;
  }

  // ---------------------------------------------------------------- keys

  private onInputKey(e: KeyboardEvent): void {
    e.stopPropagation();
    // (Enter, Escape and the arrows meant for an input method's word are its own)
    if (e.isComposing || e.keyCode === 229) return;
    const ed = this.editing;
    if (!ed) return;
    const k = e.key;
    if (k === 'Enter' && e.altKey) {
      // a new line in the cell
      e.preventDefault();
      const inp = this.input;
      const p = inp.selectionStart ?? inp.value.length;
      inp.value = inp.value.slice(0, p) + '\n' + inp.value.slice(inp.selectionEnd ?? p);
      this.pointRef = null;
      inp.setSelectionRange(p + 1, p + 1);
      this.fitInput();
      this.host.typing(inp.value);
      return;
    }
    if (k === 'Enter') { e.preventDefault(); this.enterEdit(e); return; }
    if (k === 'Tab') { e.preventDefault(); this.commitEdit(0, e.shiftKey ? -1 : 1); return; }
    if (k === 'Escape') { e.preventDefault(); this.cancelEdit(); return; }
    if (k === 'F2') { e.preventDefault(); ed.mode = ed.mode === 'enter' ? 'edit' : 'enter'; return; }
    if (k === 'F3' && this.host.f3) { e.preventDefault(); this.host.f3(e); return; }
    // Ctrl+B, I, U (and Excel's Ctrl+2, 3, 4) on the selected text
    const look = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey ? TYPING_KEYS[k.toLowerCase()] : undefined;
    if (look) { e.preventDefault(); this.styleTyping(look); return; }
    if (ed.mode === 'enter' && /^Arrow/.test(k) && !this.pointing()) {
      e.preventDefault();
      const [dr, dc] = k === 'ArrowUp' ? [-1, 0] : k === 'ArrowDown' ? [1, 0] : k === 'ArrowLeft' ? [0, -1] : [0, 1];
      this.commitEdit(dr, dc);
      return;
    }
    // (Shift or Ctrl alone is on its way to a click that extends the reference just put in, or adds another)
    if (/^(?:Shift|Control|Meta|CapsLock)$/.test(k)) return;
    this.pointRef = null;
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.wb || e.defaultPrevented) return;
    if (e.target !== this.scroller) return;
    if (this.chartSel !== null && this.chartKey(e)) return;
    if (this.objSel !== null && this.objectKey(e)) return;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    // Alt+Down: the cell's drop-down list, as in Excel
    if (k === 'ArrowDown' && e.altKey && !ctrl) { e.preventDefault(); this.openDropDown(); return; }
    if (arrows[k] && !e.altKey) {
      e.preventDefault();
      this.move(arrows[k][0], arrows[k][1], e.shiftKey, ctrl);
      return;
    }
    if (k === 'Enter' && !ctrl && !e.altKey) { e.preventDefault(); const [dr, dc] = enterStep(e.shiftKey); if (dr || dc) this.moveWithin(dr, dc, true); return; }
    if (k === 'Tab' && !ctrl && !e.altKey) { e.preventDefault(); this.moveWithin(0, e.shiftKey ? -1 : 1); return; }
    if (k === 'Home' && !e.altKey) {
      e.preventDefault();
      const { fr, fc } = this.frozen();
      // (the first cell shown, chosen or, in its row, the selection taken as far as it: hidden rows and columns are passed over, as by Enter, Tab and the arrow keys)
      const s = this.sheet!, c0 = shownFrom(MAX_COLS, 0, (c) => colShut(s, c));
      if (ctrl) { if (e.shiftKey) this.extendTo(fr, fc); else this.selectCell(shownFrom(MAX_ROWS, fr, (x) => rowShut(s, x)), shownFrom(MAX_COLS, fc, (x) => colShut(s, x))); }
      else if (e.shiftKey) {
        // (the row of the corner that moves, so the rows selected stay; a whole column stays in view where it is)
        const r = this.movingCorner().r;
        this.extendTo(r, c0, false);
        this.reveal(r >= MAX_ROWS - 1 ? this.sel.active.r : r, c0);
      } else this.selectCell(this.sel.active.r, c0);
      return;
    }
    if (k === 'End' && ctrl) {
      e.preventDefault();
      const s = this.sheet!;
      const r = Math.max(0, s.lastRow), c = Math.max(0, s.lastCol);
      if (e.shiftKey) this.extendTo(r, c);
      // (the last cell shown, before hidden rows and columns; a merged one with a part shown is itself)
      else {
        const m = s.mergeAt(r, c), row = (x: number) => rowShut(s, x), col = (x: number) => colShut(s, x);
        const part = !!m && !row(shownFrom(m.r2 + 1, m.r1, row)) && !col(shownFrom(m.c2 + 1, m.c1, col));
        if (part) this.selectCell(r, c);
        else this.selectCell(shownUpTo(MAX_ROWS, r, row), shownUpTo(MAX_COLS, c, col));
      }
      return;
    }
    if ((k === 'PageDown' || k === 'PageUp') && !e.altKey) {
      e.preventDefault();
      if (ctrl) { this.goSheet(this.wb.active + (k === 'PageDown' ? 1 : -1)); return; }
      this.pageMove(k === 'PageDown' ? 1 : -1, e.shiftKey);
      return;
    }
    if (k === 'F2' && !e.shiftKey && !ctrl) { e.preventDefault(); this.editCell(); return; }
    if (k === 'F3' && this.host.f3) { e.preventDefault(); this.host.f3(e); return; }
    if (k === 'Escape') {
      if (this.copied) { this.copied = null; this.render(); }
      this.host.cancelCopy?.(true);
      return;
    }
    if (k === ' ' && ctrl && !e.shiftKey) { e.preventDefault(); this.selectCols(); return; }
    if (k === ' ' && e.shiftKey && !ctrl) { e.preventDefault(); this.selectRows(); return; }
    if (k === 'Backspace' && !ctrl && !e.altKey) {
      e.preventDefault();
      const { r, c } = this.sel.active;
      if (this.sheet!.cell(r, c)?.structure) { this.clearSelection(); return; }
      this.editCell('');
      return;
    }
    // (Shift+Delete is Cut on Windows and Linux, as in Excel)
    if (k === 'Delete' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isMac && this.host.cut) { e.preventDefault(); this.host.cut(); return; }
    if (k === 'Delete' && !ctrl && !e.altKey) { e.preventDefault(); this.clearSelection(); return; }
    // menu commands and hotkeys (Ctrl+C, Ctrl+B, Ctrl+D…)
    if (this.host.key(e)) { e.preventDefault(); return; }
    // a character starts typing in the cell
    if (k.length === 1 && !ctrl && !e.altKey) {
      e.preventDefault();
      const { r, c } = this.sel.active;
      if (this.sheet!.cell(r, c)?.structure) {
        this.host.flash('This cell holds a structure: double-click to change it, or press Delete first to type here.');
        return;
      }
      this.editCell(k);
    }
  }

  /** Delete: empty the selected cells (keeping their formatting). */
  clearSelection(): void {
    const wb = this.wb!;
    const s = wb.sheet;
    const areas = this.areas();
    wb.edit('Clear', () => { for (const r of areas) s.clearShown(r, 'contents'); }, this.place());
    this.copied = null;
    this.host.cancelCopy?.(true);
    this.metricsKey = '';
    this.render();
  }

  // ---------------------------------------------------------------- the mouse

  private viewPoint(e: MouseEvent): { x: number; y: number } {
    const b = this.scroller.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  /** Near a column or row border on the headers (for resizing): which one. */
  private borderAt(x: number, y: number): { kind: 'col' | 'row'; index: number } | null {
    if (y < this.HH && x > this.HW) {
      const g = this.regionAt(x, y);
      const sheetX = x - g.x + g.ox;
      const c = this.cols.at(sheetX);
      const left = this.cols.pos(c), right = left + this.cols.size(c);
      if (right - sheetX <= 4) return { kind: 'col', index: c };
      if (sheetX - left <= 3 && c > 0) {
        let p = c - 1;
        while (p > 0 && this.cols.size(p) === 0) p--;
        if (this.cols.size(p) > 0) return { kind: 'col', index: p };
      }
    }
    if (x < this.HW && y > this.HH) {
      const g = this.regionAt(x, y);
      const sheetY = y - g.y + g.oy;
      const r = this.rows.at(sheetY);
      const top = this.rows.pos(r), bottom = top + this.rows.size(r);
      if (bottom - sheetY <= 3) return { kind: 'row', index: r };
      if (sheetY - top <= 2 && r > 0) {
        // (the border under a hidden row is the visible row's above it)
        let p = r - 1;
        while (p > 0 && this.rows.size(p) === 0) p--;
        if (this.rows.size(p) > 0) return { kind: 'row', index: p };
      }
    }
    return null;
  }

  /** On the fill handle (the small square at the selection's corner)? */
  private onFillHandle(x: number, y: number): boolean {
    const R = growToMerges(this.sheet!, this.sel.range);
    const rect = this.cellRect(R.r2, R.c2);
    if (!rect) return false;
    const hx = rect.x + rect.w, hy = rect.y + rect.h;
    const m = this.sheet!.mergeAt(R.r2, R.c2);
    if (m) return false;
    // (a cell on the last row has one, to fill it right, left or up, as in Excel; whole columns have none, as no fill
    // of them fits: the sheet's every row)
    return Math.abs(x - hx) <= 5 && Math.abs(y - hy) <= 5 && !(R.r1 === 0 && R.r2 >= MAX_ROWS - 1);
  }

  private onDown(e: PointerEvent): void {
    if (!this.wb || !dragPress(e)) return;
    if (this.input.el.contains(e.target as Node)) return;
    const { x, y } = this.viewPoint(e);
    if (x > this.scroller.clientWidth || y > this.scroller.clientHeight) return; // the scroll bars
    e.preventDefault();
    if (this.overDrop(x, y)) {
      this.commitEdit();
      if (!this.editing) this.openDropDown();
      return;
    }
    if (this.outlineClick(x, y)) return;
    const pb = this.breakAt(x, y);
    if (pb) {
      this.commitEdit();
      this.scroller.setPointerCapture(e.pointerId);
      this.drag = { kind: 'break', pointer: e.pointerId, axis: pb.axis, from: pb.at };
      this.breakPreview = { axis: pb.axis, at: pb.axis === 'row' ? y : x };
      return;
    }
    const fb = this.filterButtonAt(x, y);
    if (fb !== null) {
      this.commitEdit();
      const rect = this.cellRect(this.sheet!.filter!.range.r1, fb);
      if (!rect) return;
      const b = this.scroller.getBoundingClientRect();
      this.host.filterMenu(fb, { x: b.left + rect.x + rect.w - 16, y: b.top + rect.y + rect.h });
      return;
    }
    const onObj = this.pointing() ? null : this.objectAt(x, y);
    if (onObj) {
      this.commitEdit();
      this.scroller.focus({ preventScroll: true });
      this.scroller.setPointerCapture(e.pointerId);
      this.pickObject(onObj.o.id);
      this.drag = { kind: 'object', pointer: e.pointerId, id: onObj.o.id, how: onObj.how, x0: x, y0: y, orig: onObj.o, moved: false };
      return;
    }
    // (a title or another setting typed in the Side Panel goes to the chart or object it was typed for first)
    if ((this.chartSel !== null || this.objSel !== null) && !this.pointing()) this.scroller.focus({ preventScroll: true });
    if (this.objSel !== null) this.pickObject(null);
    const onChart = this.pointing() ? null : this.chartAt(x, y);
    if (onChart) {
      this.commitEdit();
      this.scroller.focus({ preventScroll: true });
      this.scroller.setPointerCapture(e.pointerId);
      // the second click on a treemap or decomposition tree opens it up (openChartPart)
      const wasSelected = this.chartSel === onChart.chart.id;
      this.pickChart(onChart.chart.id);
      this.drag = { kind: 'chart', pointer: e.pointerId, id: onChart.chart.id, how: onChart.how, series: onChart.series, x0: x, y0: y, orig: onChart.chart, moved: false, wasSelected };
      return;
    }
    if (this.chartSel !== null) this.pickChart(null);
    const bar = this.splitBarAt(x, y);
    if (bar) {
      this.commitEdit();
      this.scroller.setPointerCapture(e.pointerId);
      this.drag = { kind: 'split', pointer: e.pointerId, axis: bar };
      return;
    }
    const border = this.borderAt(x, y);
    if (border) {
      this.commitEdit();
      this.scroller.setPointerCapture(e.pointerId);
      const s = this.sheet!;
      if (border.kind === 'col') this.drag = { kind: 'resize-col', col: border.index, start: x, size: this.colWidth(border.index), orig: s.colWidths.get(border.index), pointer: e.pointerId };
      else this.drag = { kind: 'resize-row', row: border.index, start: y, size: this.rowHeight(border.index), orig: s.rowHeights.get(border.index), pointer: e.pointerId };
      return;
    }
    const h = this.hit(x, y);
    if (e.shiftKey && h.where === 'cell') this.pointFromTyped();
    if (this.pointing() && h.where === 'cell') {
      this.scroller.setPointerCapture(e.pointerId);
      // as in Excel, Shift+click goes on from the cell clicked before, and Ctrl+click adds another reference after it
      const p = this.pointRef;
      if (!e.shiftKey || !p) { this.pointFrom = { r: h.r, c: h.c }; this.pointTyped = null; }
      this.drag = { kind: 'point', pointer: e.pointerId, start: this.pointFrom };
      const range = this.pointed(this.pointFrom, h);
      if (p && !e.shiftKey && (e.ctrlKey || e.metaKey)) {
        // (the comma and the reference are one step to undo: a comma left alone is an empty value, which AVERAGE counts as 0)
        const text = rangeName(range);
        this.input.setRangeText(`,${text}`, p.end, p.end, 'end');
        this.pointRef = { start: p.end + 1, end: p.end + 1 + text.length };
        this.fitInput();
        this.host.typing(this.input.value);
      } else this.putRef(range);
      this.input.focus();
      return;
    }
    if (!this.editing) this.scroller.focus({ preventScroll: true });
    if (h.where === 'cell' && !this.editing && this.onFillHandle(x, y)) {
      this.scroller.setPointerCapture(e.pointerId);
      const src = growToMerges(this.sheet!, this.sel.range);
      this.drag = { kind: 'fill', src, to: src, pointer: e.pointerId, ctrl: e.ctrlKey || e.altKey };
      return;
    }
    this.commitEdit();
    // typing that broke its cell's rule stays until its alert is answered
    if (this.editing) return;
    // a cell's link: Ctrl+click follows it (or a plain click, if Edit > Typing and Spelling says so)
    if (h.where === 'cell' && !e.shiftKey && !e.altKey) {
      const at = this.cellOf(h.r, h.c);
      const link = this.linkOf(at.r, at.c);
      if (link && (e.ctrlKey || e.metaKey || !typingPrefs.linkCtrlClick)) {
        this.selectCell(h.r, h.c);
        void followLink(link);
        return;
      }
    }
    this.scroller.setPointerCapture(e.pointerId);
    if (h.where === 'corner') { this.select({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, this.sel.active, this.sel.active, false); return; }
    // Ctrl+click: another block (whole columns or rows too), keeping those selected (as in Excel)
    const kept = (e.ctrlKey || e.metaKey) && !e.altKey ? this.areasKept() : undefined;
    // (on one of several cells selected: that one is taken out of the selection)
    if (kept && !e.shiftKey && this.takeOut(h)) return;
    if (h.where === 'col') {
      if (e.shiftKey) this.select({ r1: 0, c1: Math.min(this.sel.anchor.c, h.c), r2: MAX_ROWS - 1, c2: Math.max(this.sel.anchor.c, h.c) }, this.sel.active, this.sel.anchor, false, this.sel.more);
      else this.select({ r1: 0, c1: h.c, r2: MAX_ROWS - 1, c2: h.c }, { r: this.firstVisibleRow(), c: h.c }, { r: 0, c: h.c }, false, kept);
      this.drag = { kind: 'cols', pointer: e.pointerId };
      return;
    }
    if (h.where === 'row') {
      if (e.shiftKey) this.select({ r1: Math.min(this.sel.anchor.r, h.r), c1: 0, r2: Math.max(this.sel.anchor.r, h.r), c2: MAX_COLS - 1 }, this.sel.active, this.sel.anchor, false, this.sel.more);
      else this.select({ r1: h.r, c1: 0, r2: h.r, c2: MAX_COLS - 1 }, { r: h.r, c: this.firstVisibleCol() }, { r: h.r, c: 0 }, false, kept);
      this.drag = { kind: 'rows', pointer: e.pointerId };
      return;
    }
    if (e.shiftKey) this.extendTo(h.r, h.c, false);
    else if (kept) {
      const m = this.sheet!.mergeAt(h.r, h.c);
      this.select(m ?? { r1: h.r, c1: h.c, r2: h.r, c2: h.c }, { r: m?.r1 ?? h.r, c: m?.c1 ?? h.c }, undefined, false, kept);
    } else this.selectCell(h.r, h.c);
    this.drag = { kind: 'select', pointer: e.pointerId };
  }

  /** Ctrl+click on a cell (or a whole row or column) already selected with others: the rest stay selected. False when it isn't, or is all there is. */
  private takeOut(h: { where: string; r: number; c: number }): boolean {
    const s = this.sheet!;
    const R: Range = h.where === 'col' ? { r1: 0, c1: h.c, r2: MAX_ROWS - 1, c2: h.c } : h.where === 'row' ? { r1: h.r, c1: 0, r2: h.r, c2: MAX_COLS - 1 }
      : s.mergeAt(h.r, h.c) ?? { r1: h.r, c1: h.c, r2: h.r, c2: h.c };
    const areas = this.areasKept();
    // (all of it is selected, in one block or several, but for merged cells that go on past a row or column: one before it, taken out, took them with it)
    const past = h.where === 'col' || h.where === 'row' ? s.merges.filter((m) => rangesOverlap(m, R) && !within(m, R)) : [];
    let unselected = [R];
    for (const a of [...areas, ...past]) if (rangesOverlap(a, R)) unselected = unselected.flatMap((p) => rangeMinus(p, a));
    if (unselected.length || !areas.some((a) => rangesOverlap(a, R))) return false;
    let rest = areas.flatMap((a) => rangeMinus(a, R));
    // (a command on a block takes in all of the merged cells it reaches. So those a row or column taken out runs
    // through go with it, and any others the blocks left would cut stay whole, as a block of their own)
    const merges = s.merges.filter((m) => areas.some((a) => rangesOverlap(a, m)));
    for (const m of merges) if (rangesOverlap(m, R)) rest = rest.flatMap((p) => rangeMinus(p, m));
    const whole = new Set(merges.filter((m) => !rangesOverlap(m, R) && areas.some((a) => within(m, a))));
    const cuts = (parts: Range[], m: Range): boolean => parts.some((p) => rangesOverlap(p, m) && !within(m, p));
    const todo = [...whole].filter((m) => cuts(rest, m)), own: Range[] = [];
    // (each made a block of its own can cut others of the block it was in, and of that one only)
    for (let m = todo.pop(); m; m = todo.pop()) { // bounded: each of the merged cells is made a block of its own once at most, and adds others only then
      if (!whole.delete(m)) continue;
      own.push(m);
      const next: Range[] = [];
      for (const p of rest) {
        if (!rangesOverlap(p, m)) { next.push(p); continue; }
        const parts = rangeMinus(p, m);
        pushAll(next, parts);
        for (const w of whole) if (rangesOverlap(w, p) && cuts(parts, w)) todo.push(w);
      }
      rest = next;
    }
    rest = [...own.reverse(), ...rest];
    if (!rest.length) return false;
    // (worked in from then on: the block last selected, or what is left of it)
    const on = rest[rest.length - 1], { active } = this.sel;
    const at = inRange(on, active.r, active.c) ? active : this.cellOf(Math.max(on.r1, on.r2 >= MAX_ROWS - 1 ? this.firstVisibleRow() : 0), Math.max(on.c1, on.c2 >= MAX_COLS - 1 ? this.firstVisibleCol() : 0));
    this.select(on, at, inRange(on, at.r, at.c) ? at : { r: on.r1, c: on.c1 }, false, rest.slice(0, -1));
    return true;
  }

  /** The cell that holds what shows at a place: a merged block's is its top left one. */
  private cellOf(r: number, c: number): Cursor {
    const m = this.sheet!.mergeAt(r, c);
    return m ? { r: m.r1, c: m.c1 } : { r, c };
  }

  /** How many rows (columns) of the standard size fit in the window. */
  visibleRows(): number {
    return Math.floor((this.scroller.clientHeight - this.HH) / (DEFAULT_ROW_H * this.zoom));
  }

  visibleCols(): number {
    return Math.floor((this.scroller.clientWidth - this.HW) / (DEFAULT_COL_W * this.zoom));
  }

  private firstVisibleRow(): number {
    const f = this.frozen();
    return this.rows.at(this.scroller.scrollTop + f.FH + f.FY);
  }

  private firstVisibleCol(): number {
    const f = this.frozen();
    return this.cols.at(this.scroller.scrollLeft + f.FW + f.FX);
  }

  private onMove(e: PointerEvent): void {
    if (!this.wb) return;
    const { x, y } = this.viewPoint(e);
    const d = this.drag;
    if (!d) {
      // cursors and tips
      const ob = this.objectAt(x, y);
      if (ob) {
        const cur: Record<string, string> = { move: 'move', start: 'crosshair', end: 'crosshair', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };
        this.scroller.style.cursor = this.objSel === ob.o.id ? cur[ob.how] : 'pointer';
        if (this.hoverTip !== (ob.o.descr ?? '')) { this.hoverTip = ob.o.descr ?? ''; this.scroller.title = this.hoverTip; }
        this.setHovered(null);
        return;
      }
      const ch = this.chartAt(x, y);
      if (ch) {
        const cur: Record<string, string> = { move: 'move', label: 'move', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };
        this.scroller.style.cursor = this.chartSel === ch.chart.id ? cur[ch.how] : 'pointer';
        if (this.hoverTip) { this.hoverTip = ''; this.scroller.title = ''; }
        this.setHovered(null);
        return;
      }
      const brk = this.breakAt(x, y);
      if (brk) { this.scroller.style.cursor = brk.axis === 'row' ? 'row-resize' : 'col-resize'; return; }
      if ((this.OW && x < this.OW) || (this.OH && y < this.OH)) { this.scroller.style.cursor = 'pointer'; return; }
      const border = this.borderAt(x, y);
      const h = this.hit(x, y);
      const bar = this.splitBarAt(x, y);
      const at = this.cellOf(h.r, h.c);
      const noted = h.where === 'cell' && !!this.sheet?.noteAt(at.r, at.c);
      this.setHovered(noted ? at : null);
      this.scroller.style.cursor = bar ? (bar === 'row' ? 'row-resize' : 'col-resize') : border ? (border.kind === 'col' ? 'col-resize' : 'row-resize')
        : this.filterButtonAt(x, y) !== null ? 'pointer'
          : !this.editing && h.where === 'cell' && this.onFillHandle(x, y) ? 'crosshair'
            : h.where === 'col' ? 's-resize' : h.where === 'row' ? 'e-resize'
              // a structure: a hand, since a double-click opens it for drawing
              : h.where === 'cell' && this.painter ? BRUSH
                : h.where === 'cell' && this.sheet?.cell(at.r, at.c)?.structure ? 'pointer' : 'cell';
      const overDrop = this.overDrop(x, y);
      if (overDrop) this.scroller.style.cursor = 'pointer';
      // a note's card says what a tip would (and the drop-down's button what it is)
      const tip = overDrop ? 'Choose from the list (Alt+Down)' : h.where === 'cell' && !noted ? this.tipFor(at.r, at.c) : '';
      if (tip !== this.hoverTip) { this.hoverTip = tip; this.scroller.title = tip; }
      return;
    }
    if (e.pointerId !== d.pointer) return;
    if (d.kind === 'chart') { this.dragChart(d, x, y); return; }
    if (d.kind === 'split') { this.splitPreview = { axis: d.axis, at: d.axis === 'row' ? y : x }; this.render(); return; }
    if (d.kind === 'break') { this.breakPreview = { axis: d.axis, at: d.axis === 'row' ? y : x }; this.render(); return; }
    if (d.kind === 'object') { this.dragObject(d, x, y, e.shiftKey); return; }
    this.autoScroll(x, y);
    const h = this.hit(Math.max(this.HW + 1, x), Math.max(this.HH + 1, y));
    switch (d.kind) {
      case 'select': this.extendTo(h.r, h.c, false); break;
      case 'cols': this.select({ r1: 0, c1: Math.min(this.sel.anchor.c, h.c), r2: MAX_ROWS - 1, c2: Math.max(this.sel.anchor.c, h.c) }, this.sel.active, this.sel.anchor, false, this.sel.more); break;
      case 'rows': this.select({ r1: Math.min(this.sel.anchor.r, h.r), c1: 0, r2: Math.max(this.sel.anchor.r, h.r), c2: MAX_COLS - 1 }, this.sel.active, this.sel.anchor, false, this.sel.more); break;
      case 'resize-col': {
        const w = Math.max(0, d.size + (x - d.start) / this.zoom);
        this.previewSize('col', d.col, w);
        break;
      }
      case 'resize-row': {
        const hh = Math.max(0, d.size + (y - d.start) / this.zoom);
        this.previewSize('row', d.row, hh);
        break;
      }
      case 'fill': {
        // fill goes one way: down, up, right or left, whichever the pointer has gone furthest
        const s = d.src;
        const downBy = h.r - s.r2, upBy = s.r1 - h.r, rightBy = h.c - s.c2, leftBy = s.c1 - h.c;
        const best = Math.max(downBy, upBy, rightBy, leftBy);
        let to = s;
        if (best > 0) {
          if (best === downBy) to = { ...s, r2: h.r };
          else if (best === upBy) to = { ...s, r1: h.r };
          else if (best === rightBy) to = { ...s, c2: h.c };
          else to = { ...s, c1: h.c };
        }
        d.to = to;
        d.ctrl = e.ctrlKey || e.altKey;
        this.render();
        break;
      }
      case 'point': {
        this.putRef(this.pointed(d.start, h));
        break;
      }
    }
  }

  private sizePreview: { kind: 'col' | 'row'; index: number; size: number } | null = null;
  /** A split bar being dragged: where it would go. */
  private splitPreview: { axis: 'row' | 'col'; at: number } | null = null;

  private previewSize(kind: 'col' | 'row', index: number, size: number): void {
    this.sizePreview = { kind, index, size };
    const s = this.sheet!;
    if (!this.autoDrag || this.autoDrag.sheet !== s) this.startAutoDrag(s, kind === 'col' ? index : -1);
    // show it at once, without recording each step
    const map = kind === 'col' ? s.colWidths : s.rowHeights;
    map.set(index, Math.round(size));
    this.metricsKey = '';
    this.render();
    this.host.flash(kind === 'col' ? `Width: ${Math.round(size)} pixels` : `Height: ${Math.round(size)} pixels`, 800);
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    if (this.scroller.hasPointerCapture(e.pointerId)) this.scroller.releasePointerCapture(e.pointerId);
    const wb = this.wb!;
    const s = wb.sheet;
    if (d.kind === 'split') {
      const p = this.splitPreview;
      this.splitPreview = null;
      if (p) this.dropSplitBar(p.axis, p.at);
      this.render();
      return;
    }
    if (d.kind === 'break') {
      const p = this.breakPreview;
      this.breakPreview = null;
      if (p) {
        // the nearest edge between rows (or columns) to where it was let go
        const { x, y } = this.viewPoint(e);
        const g = this.regionAt(x, y);
        const axis = d.axis === 'row' ? this.rows : this.cols;
        const at = d.axis === 'row' ? y - g.y + g.oy : x - g.x + g.ox;
        let i = axis.at(at);
        if (at - axis.pos(i) > axis.size(i) / 2) i++;
        const ps = s.pageSetup;
        if (i > 0 && i !== d.from) {
          const key = d.axis === 'row' ? 'rowBreaks' : 'colBreaks';
          // fitting to pages ignores breaks put in by hand, so dragging one turns fitting off (as Excel does)
          wb.edit('Move Page Break', () => s.setPageSetup(withSetup(ps, { [key]: toggleBreak(toggleBreak(ps?.[key], d.from, false), i, true), fit: undefined })), this.place());
          this.host.changed();
        }
      }
      this.render();
      return;
    }
    if (d.kind === 'object') {
      const p = this.objPreview;
      this.objPreview = null;
      if (p && d.moved) this.replaceObject(p, d.how === 'move' ? 'Move' : 'Resize');
      this.render();
      return;
    }
    if (d.kind === 'chart') {
      const p = this.chartPreview;
      this.chartPreview = null;
      if (p && d.moved) this.replaceChart(p, d.how === 'move' ? 'Move Chart' : d.how === 'label' ? 'Move Equation' : 'Resize Chart');
      else if (!d.moved && d.wasSelected && d.how === 'move' && ['treemap', 'decomp'].includes(d.orig.kind)) this.openChartPart(d.orig, d.x0, d.y0);
      this.render();
      return;
    }
    if ((d.kind === 'resize-col' || d.kind === 'resize-row') && this.sizePreview) {
      const p = this.sizePreview;
      this.sizePreview = null;
      this.autoDrag = null;
      const map = p.kind === 'col' ? s.colWidths : s.rowHeights;
      // put the old size back so the change is recorded (and undoable)
      if (d.orig === undefined) map.delete(p.index);
      else map.set(p.index, d.orig);
      const lines = this.wholeLines(p.kind, p.index) ?? [[p.index, p.index]];
      const shut = Math.round(p.size) === 0 && (p.kind === 'col' ? 'Hide Columns' : 'Hide Rows');
      wb.edit(shut || (p.kind === 'col' ? 'Column Width' : 'Row Height'), () => {
        // with several whole columns (or rows) selected, they all get the new size
        sizeLines(s, p.kind, lines, p.size);
      }, this.place());
      this.metricsKey = '';
      this.render();
    } else if (d.kind === 'fill' && !sameRange(d.src, d.to) && this.fillFits(d.to)) {
      const src = d.src;
      const series = this.fillSeries(s, src, d.ctrl);
      if (this.fillRefused(s, src, d.to)) { this.render(); return; }
      wb.edit('Fill', () => s.fill(src, d.to, series), this.place(), () => ({ sheet: s, sel: d.to }));
      this.select(d.to, this.sel.active, this.sel.anchor, false);
    } else if (d.kind === 'point') {
      this.input.focus();
    } else if ((d.kind === 'select' || d.kind === 'rows' || d.kind === 'cols') && this.painter) {
      this.painter();
    }
    this.render();
  }

  /** The browser took the pointer over (a touch pan): end the drag as if it had never been, without changing anything. */
  private onCancel(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.dropDrag();
    this.render();
  }

  private autoScroll(x: number, y: number): void {
    const sc = this.scroller;
    const step = 18;
    if (y > sc.clientHeight - 10) sc.scrollTop += step;
    else if (y < this.HH + 4 && sc.scrollTop > 0) sc.scrollTop -= step;
    if (x > sc.clientWidth - 10) sc.scrollLeft += step;
    else if (x < this.HW + 4 && sc.scrollLeft > 0) sc.scrollLeft -= step;
  }

  private onDouble(e: MouseEvent): void {
    if (!this.wb) return;
    const { x, y } = this.viewPoint(e);
    const bar = this.splitBarAt(x, y);
    if (bar) { this.dropSplitBar(bar, 0); return; }
    const onObj = this.objectAt(x, y);
    if (onObj) { this.host.editObject?.(onObj.o.id); return; }
    const onChart = this.chartAt(x, y);
    if (onChart) { this.host.editChart?.(onChart.chart.id); return; }
    const border = this.borderAt(x, y);
    if (border) {
      const lines = this.wholeLines(border.kind, border.index);
      if (lines) this.fitLines(border.kind, lines); else this.autoFit(border.kind, border.index);
      return;
    }
    if (this.headerFooterAt(x, y)) {
      this.commitEdit();
      if (!this.editing) this.host.headerFooter?.();
      return;
    }
    const h = this.hit(x, y);
    if (h.where !== 'cell') return;
    if (this.onFillHandle(x, y)) { this.fillToEnd(); return; }
    this.selectCell(h.r, h.c);
    const s = this.sheet!;
    const m = s.mergeAt(h.r, h.c);
    if (s.cell(m?.r1 ?? h.r, m?.c1 ?? h.c)?.structure) this.host.editStructure(m?.r1 ?? h.r, m?.c1 ?? h.c);
    else this.editCell();
  }

  /** Does a fill from these cells count on (1, 2 → 3; S1 → S2) or copy? As in Excel: a single number is copied (Ctrl counts on), anything else counts on (Ctrl copies). */
  private fillSeries(s: Sheet, src: Range, ctrl: boolean): boolean {
    // (only one cell can be a single number: the cells of a larger block aren't read at all)
    const single = src.r1 === src.r2 && src.c1 === src.c2 && typeof readTyped(s.effectiveInput(src.r1, src.c1) ?? '').value === 'number';
    return single ? ctrl : !ctrl;
  }

  /** Whether a fill over these cells is small enough to make (as Fill Down's, the typing's): if not, says so. */
  private fillFits(to: Range): boolean {
    if ((to.r2 - to.r1 + 1) * (to.c2 - to.c1 + 1) <= MAX_CELLS) return true;
    this.host.flash(`That is more than ${MAX_CELLS.toLocaleString('en-US')} cells. Select fewer cells, or fill a part at a time.`, 5000);
    return false;
  }

  /** Would the fill put a structure into a spilled array? Says why it isn't made when so. */
  private fillRefused(s: Sheet, src: Range, to: Range): boolean {
    const hit = fillOnSpill(s, src, to);
    if (hit) this.host.flash(spillText(hit), 6000);
    return !!hit;
  }

  /** Double-clicking the fill handle fills down as far as the column beside it has data (Excel's). */
  fillToEnd(): void {
    const wb = this.wb!;
    const s = wb.sheet;
    const src = growToMerges(s, this.sel.range);
    const filled = (r: number, c: number) => {
      // (the guarded reader: a column past the last one is empty, not the next row's first cell)
      const v = s.value(r, c);
      return (v !== undefined && v !== null && v !== '') || !!s.cell(r, c)?.structure;
    };
    let end = src.r2;
    for (const c of [src.c1 - 1, src.c2 + 1]) {
      if (c < 0) continue;
      let r = src.r2;
      while (r + 1 <= s.lastRow + 1 && filled(r + 1, c)) r++;
      end = Math.max(end, r);
    }
    if (end === src.r2) return;
    const to = { ...src, r2: end };
    if (!this.fillFits(to)) return;
    if (this.fillRefused(s, src, to)) return;
    // as dragging the handle does: numbers and compound numbers count on, a single number is copied
    const series = this.fillSeries(s, src, false);
    wb.edit('Fill', () => s.fill(src, to, series), this.place(), () => ({ sheet: s, sel: to }));
    this.select(to, this.sel.active, this.sel.anchor, false);
  }

  /** Make a column as wide (or a row as tall) as its contents need. */
  autoFit(kind: 'col' | 'row', index: number): void {
    this.autoFitLines(kind, index, index);
  }

  /** Make columns (or rows) `from` to `to` as wide (tall) as their contents need: one step to undo, one drawing. */
  autoFitLines(kind: 'col' | 'row', from: number, to: number): void {
    this.fitLines(kind, [[from, to]]);
  }

  /**
   * The whole columns (or rows) selected, as [first, last] of each block, when `index` is one of
   * them: what its border changes. As far as the cells in use go, and always as far as `index`.
   */
  private wholeLines(kind: 'col' | 'row', index: number): [number, number][] | null {
    const s = this.sheet!, col = kind === 'col';
    const whole = this.areas().filter((a) => (col ? a.r1 === 0 && a.r2 >= MAX_ROWS - 1 : a.c1 === 0 && a.c2 >= MAX_COLS - 1));
    const lines = whole.map((a): [number, number, number] => (col ? [a.c1, a.c2, lastLine(a, 'col', s.lastCol)] : [a.r1, a.r2, lastLine(a, 'row', s.lastRow)]));
    if (!lines.some(([from, to]) => index >= from && index <= to)) return null;
    return lines.map(([from, to, last]) => [from, Math.max(from, last, index <= to ? index : 0)]);
  }

  private fitLines(kind: 'col' | 'row', lines: [number, number][]): void {
    const wb = this.wb!;
    const s = wb.sheet;
    this.commitEdit();
    wb.edit(kind === 'row' ? 'Row Height' : 'Column Width', () => {
      for (const [from, to] of lines) for (let i = from; i <= to; i++) {
        if (kind === 'row') s.setRowHeight(i, undefined);
        else s.setColWidth(i, Math.max(24, Math.min(600, this.fittedWidth(s, i) || DEFAULT_COL_W)));
      }
    }, this.place());
    this.metricsKey = '';
    this.render();
  }

  /** How wide a column needs to be for what is in it (0 when it holds nothing). */
  private fittedWidth(s: Sheet, index: number): number {
    let w = 0;
    // (as in Excel, a cell merged with the columns beside it doesn't count: its text has their room too)
    const wide = s.merges.filter((m) => m.c1 <= index && m.c2 >= index && m.c2 > m.c1);
    const across = (r: number) => wide.some((m) => r >= m.r1 && r <= m.r2);
    // (wrapped text with line breaks: as wide as its widest line)
    const widest = (r: number, style: CellStyle | undefined, widthOf: (line: string) => number) => {
      const shown = formatValue(s.value(r, index), style?.numFmt);
      let most = 0;
      for (const line of style?.wrap ? shown.text.split(/\r\n?|\n/) : [turnedLine(shown.text)]) most = Math.max(most, widthOf(line));
      // (and the room drawText leaves at its sides, more with an indent)
      return most + 4 + 2 * textPad(style, style?.align ?? shown.align);
    };
    // (a property column's cells are measured as plain text too: those are kept as -1 - row)
    const rows: number[] = [], runs = new Map<number, TextRun[]>();
    for (const k of s.keysIn({ r1: 0, c1: index, r2: Math.max(0, s.lastRow), c2: index })) {
      const r = rowOf(k);
      if (across(r)) continue;
      const c = s.cells.get(k)!;
      if (c.structure) { w = Math.max(w, this.host.structureBox(c.structure).w * STRUCTURE_SCALE + 2 * STRUCTURE_PAD); continue; }
      const own = typeof s.values.get(k) === 'string' ? runsOf(c) : undefined;
      if (own) runs.set(r, own);
      rows.push(r);
    }
    // the values a formula's array spills into the column, in cells that hold nothing themselves
    for (const sp of s.spills.values()) {
      if (index < sp.c1 || index > sp.c2) continue;
      for (let r = sp.r1; r <= sp.r2; r++) if (!s.cells.has(keyOf(r, index)) && !across(r)) rows.push(r);
    }
    // property columns: their worked-out values count too
    if (s.colDefs.has(index)) for (let r = 0; r <= s.lastDataRow; r++) if (!across(r)) rows.push(-1 - r);
    const measure = (x: number, style: CellStyle | undefined, look: CellStyle | undefined) => {
      const r = x < 0 ? -1 - x : x, chem = look?.chem && x >= 0;
      w = Math.max(w, widest(r, chem ? look : style, (t) => (chem ? this.piecesWidth(t, look) / this.zoom : this.textWidth(t, this.font(style, 1)))));
    };
    const looks = (x: number): [CellStyle | undefined, CellStyle | undefined] => {
      const style = s.styleAt(x < 0 ? -1 - x : x, index);
      return [style, x < 0 ? style : this.chemLook(style, s.value(x, index), runs.get(x))];
    };
    if (rows.length <= MEASURED_WHOLE) { for (const x of rows) measure(x, ...looks(x)); return w; }
    // too many to measure them all: from the widest down, by the sum of their letters' widths, until the rest can't be wider
    const lookOf = this.looks(), standard: CellStyle = {};
    const sums = Float64Array.from(rows, (x) => { const r = x < 0 ? -1 - x : x, style = s.styleAt(r, index); return widest(r, style, (t) => lookOf(style ?? standard).sum(t.slice(0, 2000))); });
    const known = new Set<string>();
    let plain = 0, formulas = 0;
    for (const i of Uint32Array.from(rows, (_, i) => i).sort((a, b) => sums[b] - sums[a])) {
      // (two pixels: pairs of letters can be set further apart than their widths say)
      if (sums[i] + 2 <= w) break;
      const x = rows[i], r = x < 0 ? -1 - x : x, own = s.styleAt(r, index);
      const text = runs.has(x) ? null : `${x < 0}|${this.font(own, 1)}|${own?.chem}|${typeof s.value(r, index)}|${s.shownText(r, index)}`;
      if (text !== null && known.has(text)) continue;
      // (a formula is narrower with its numbers lowered than as plain text, so many can come before the widest text: after
      // this many the column is as wide as the next one's letters, which none of the rest is wider than)
      if (plain >= WIDEST_MEASURED || formulas >= 10 * WIDEST_MEASURED) return sums[i] + 2;
      if (text !== null) known.add(text);
      const [style, look] = looks(x);
      if (look?.chem && x >= 0) formulas++; else plain++;
      measure(x, style, look);
    }
    return w;
  }

  private onContext(e: MouseEvent): void {
    e.preventDefault();
    if (!this.wb) return;
    const { x, y } = this.viewPoint(e);
    // (as for a press: what was typed in the Side Panel goes to the chart or object it was typed for)
    if ((this.chartSel !== null || this.objSel !== null) && !this.pointing()) this.scroller.focus({ preventScroll: true });
    const onObj = this.objectAt(x, y);
    if (onObj) {
      this.commitEdit();
      this.pickObject(onObj.o.id);
      this.host.contextMenu(e.clientX, e.clientY, 'object');
      return;
    }
    const onChart = this.chartAt(x, y);
    if (onChart) {
      this.commitEdit();
      this.pickChart(onChart.chart.id);
      this.host.contextMenu(e.clientX, e.clientY, 'chart');
      return;
    }
    const h = this.hit(x, y);
    this.commitEdit();
    // a right-click on any of the blocks selected keeps them all; the one clicked becomes the one
    // worked in, at the cell clicked, for the commands that take a single block or cell
    const areas = this.areas();
    const i = areas.findIndex((a) => (h.where === 'cell' ? inRange(a, h.r, h.c)
      : h.where === 'col' ? h.c >= a.c1 && h.c <= a.c2 && a.r1 === 0 && a.r2 >= MAX_ROWS - 1
        : h.where === 'row' && h.r >= a.r1 && h.r <= a.r2 && a.c1 === 0 && a.c2 >= MAX_COLS - 1));
    if (i > 0) {
      const a = areas[i];
      const at = h.where === 'cell' ? this.cellOf(h.r, h.c) : h.where === 'col' ? { r: this.firstVisibleRow(), c: h.c } : { r: h.r, c: this.firstVisibleCol() };
      this.select(a, at, { r: a.r1, c: a.c1 }, false, areas.filter((_, j) => j !== i));
    } else if (i === 0 || h.where === 'corner') { /* (on the block worked in: as it is) */ }
    else if (h.where === 'cell') this.selectCell(h.r, h.c);
    // (as a click on the header does: the window stays where it is)
    else if (h.where === 'col') this.select({ r1: 0, c1: h.c, r2: MAX_ROWS - 1, c2: h.c }, { r: this.firstVisibleRow(), c: h.c }, { r: 0, c: h.c }, false);
    else this.select({ r1: h.r, c1: 0, r2: h.r, c2: MAX_COLS - 1 }, { r: h.r, c: this.firstVisibleCol() }, { r: h.r, c: 0 }, false);
    this.host.contextMenu(e.clientX, e.clientY, h.where === 'col' ? 'col' : h.where === 'row' ? 'row' : 'cell');
  }

  /** The mouse wheel goes by Settings (off for a small grid in a pane, where it scrolls). */
  wheelBySettings = true;
  /** The zoom the wheel has come to before rounding, for the zoom shown then. */
  private wheelZoom: { shown: number; exact: number } | null = null;

  private onWheel(e: WheelEvent): void {
    const does = pageWheel(e, this.wheelBySettings);
    if (does !== 'zoom') {
      this.wheelPane(e);
      // (scrolled by hand with Ctrl held, where no pane has taken it)
      if (does !== 'scroll' || e.defaultPrevented) return;
      e.preventDefault();
      this.scroller.scrollBy(...wheelBy(e, this.scroller));
      return;
    }
    e.preventDefault();
    if (!this.wheelBySettings || !wheelZoomsPages()) { this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); return; }
    // (by how far it turned where the wheel alone zooms: two fingers on a trackpad send many turns, each too small for the whole percent a sheet zooms by, so they add up)
    const from = this.wheelZoom?.shown === this.zoom ? this.wheelZoom.exact : this.zoom;
    const exact = Math.max(0.25, Math.min(4, from * wheelFactor(e)));
    if (Math.round(exact * 100) !== Math.round(this.zoom * 100)) this.setZoom(exact);
    this.wheelZoom = { shown: this.zoom, exact };
  }

  /** The wheel over a split window's upper or left pane scrolls that pane. */
  private wheelPane(e: WheelEvent): void {
    if (!this.sheet) return;
    const { SH, SW, x0, y0 } = this.frozen();
    if (!SH && !SW) return;
    const { x, y } = this.viewPoint(e);
    const inTop = !!SH && y >= this.HH && y < y0, inLeft = !!SW && x >= this.HW && x < x0;
    if (!inTop && !inLeft) return;
    e.preventDefault();
    const [dx, dy] = wheelBy(e, this.scroller);
    const p = this.panes();
    if (inTop) p.top = Math.max(0, Math.min(this.rows.total, p.top + dy)); else this.scroller.scrollTop += dy;
    if (inLeft) p.left = Math.max(0, Math.min(this.cols.total, p.left + dx)); else this.scroller.scrollLeft += dx;
    this.growExtent();
    this.render();
  }

  /** A split bar let go at a point: the split moves to the nearest row or column edge (or goes, at the edge of the grid). */
  private dropSplitBar(axis: 'row' | 'col', at: number): void {
    const s = this.sheet!, wb = this.wb!;
    const cur = s.split ?? { rows: 0, cols: 0 };
    // the upper pane is as tall as the rows above the split (the left pane as wide as the columns left of it)
    let n = 0;
    if (axis === 'row' && at > this.HH + 4) n = Math.max(1, this.rows.at(at - this.HH + this.rows.size(0) / 2));
    if (axis === 'col' && at > this.HW + 4) n = Math.max(1, this.cols.at(at - this.HW + this.cols.size(0) / 2));
    // a pane can't push the other off the screen
    if (axis === 'row' && at > this.scroller.clientHeight - 40) n = 0;
    if (axis === 'col' && at > this.scroller.clientWidth - 40) n = 0;
    const next = axis === 'row' ? { rows: n, cols: cur.cols } : { rows: cur.rows, cols: n };
    wb.edit(next.rows || next.cols ? 'Move Split' : 'Remove Split', () => s.setSplit(next), this.place());
    this.metricsKey = '';
  }

  /** View > Sheet > Split: split the window above and left of a cell (the top left cell: no split), each pane scrolled to go on from the one before. */
  splitAt(rows: number, cols: number): void {
    const s = this.sheet, wb = this.wb;
    if (!s || !wb) return;
    this.layout();
    // (with panes frozen from a row further down, the window showed from there)
    const f = this.frozen();
    const keepTop = this.scroller.scrollTop + f.FY, keepLeft = this.scroller.scrollLeft + f.FX;
    // (frozen panes and a split don't go together: freezing is undone in the same step)
    wb.edit(rows || cols ? 'Split' : 'Remove Split', () => { if (rows || cols) s.setFrozen(0, 0); s.setSplit(rows || cols ? { rows, cols } : null); }, this.place());
    this.metricsKey = '';
    this.layout();
    // the upper and left panes show what showed there; the others go on from them
    this.paneScroll.set(s, { top: rows ? keepTop : 0, left: cols ? keepLeft : 0 });
    if (rows) this.scroller.scrollTop = keepTop + this.rows.pos(rows);
    if (cols) this.scroller.scrollLeft = keepLeft + this.cols.pos(cols);
    this.render();
  }

  /**
   * Where Freeze Panes freezes from, as Excel does: the top left cell in view (of a split window's
   * upper and left panes, or of the frozen part when panes are frozen already). Rows and columns
   * from there to the active cell (or a split's bars) stay in view. A cell at the top (left) edge
   * of the window freezes no rows (columns); one out of view above or left of it freezes from row 1
   * or column A instead.
   */
  freezePlace(): { rows: number; cols: number; top: number; left: number } {
    const s = this.sheet!;
    this.layout();
    const f = this.frozen();
    const sp = !f.fr && !f.fc ? s.split : null;
    if (sp) {
      // the rows and columns showing in the upper and left panes
      const p = this.panes();
      const top = sp.rows ? this.rows.at(p.top) : 0, left = sp.cols ? this.cols.at(p.left) : 0;
      return {
        rows: sp.rows ? Math.max(top + 1, this.rows.at(p.top + f.SH)) : 0,
        cols: sp.cols ? Math.max(left + 1, this.cols.at(p.left + f.SW)) : 0,
        top, left,
      };
    }
    const vt = f.fr ? f.ft : this.firstVisibleRow(), vl = f.fc ? f.fl : this.firstVisibleCol();
    const { r, c } = this.sel.active;
    // (a cell at the top edge of the window, with rows above it out of view: no rows frozen; likewise columns)
    return { rows: r === vt ? 0 : r, cols: c === vl ? 0 : c, top: r > vt ? vt : 0, left: c > vl ? vl : 0 };
  }

  /** The first row and column of the part that scrolls, as in view now (to freeze from). */
  viewTopLeft(): { r: number; c: number } {
    this.layout();
    const f = this.frozen();
    return { r: f.fr ? f.ft : this.firstVisibleRow(), c: f.fc ? f.fl : this.firstVisibleCol() };
  }

  /** Whether this many frozen rows and columns, from row `top` and column `left`, leave room in the window for the part that scrolls. */
  roomToFreeze(rows: number, cols: number, top = 0, left = 0): boolean {
    const vh = this.scroller.clientHeight, vw = this.scroller.clientWidth;
    // (a window with no size yet, as before it is shown, has no limit)
    if (!vh || !vw) return true;
    this.layout();
    const t = rows ? Math.min(top, rows - 1) : 0, l = cols ? Math.min(left, cols - 1) : 0;
    return this.rows.pos(rows) - this.rows.pos(t) <= vh - this.HH - 60 && this.cols.pos(cols) - this.cols.pos(l) <= vw - this.HW - 60;
  }

  /**
   * Before panes are frozen (up to row `rows` and column `cols`, see freezePlace) or unfrozen: what
   * keeps the cells below and right of the frozen part where they were on the screen. Call what it
   * returns once the panes are changed.
   */
  keepPlaceForFreeze(rows = 0, cols = 0): () => void {
    const s = this.sheet;
    if (!s) return () => undefined;
    this.layout();
    const f = this.frozen();
    const sp = !f.fr && !f.fc ? s.split : null;
    const sc = this.scroller;
    // a split window's lower and right panes go on from where the frozen part ends (without a split,
    // layout scrolls by the change in where the frozen part starts, Undo and Redo included)
    const y = sp?.rows ? Math.max(0, sc.scrollTop - this.rows.pos(rows || sp.rows)) : null;
    const x = sp?.cols ? Math.max(0, sc.scrollLeft - this.cols.pos(cols || sp.cols)) : null;
    return () => {
      this.metricsKey = '';
      this.layout();
      if (y !== null) sc.scrollTop = y;
      if (x !== null) sc.scrollLeft = x;
      this.render();
    };
  }

  /** Told when the zoom changes (the status bar's slider and percent). */
  onZoom?: () => void;

  setZoom(z: number): void {
    const was = this.zoom, sc = this.scroller;
    this.zoom = Math.max(0.25, Math.min(4, Math.round(z * 100) / 100));
    this.metricsKey = '';
    // the same cells stay at the top left: the scroll is in pixels, and they are bigger or smaller now
    if (this.sheet && this.zoom !== was) {
      const top = sc.scrollTop / was, left = sc.scrollLeft / was;
      // (a split window's upper and left panes, and the places kept for the other sheets, are in pixels too)
      const k = this.zoom / was;
      for (const s of this.wb!.sheets) {
        const p = this.paneScroll.get(s), at = this.scrolls.get(s);
        if (p) this.paneScroll.set(s, { top: p.top * k, left: p.left * k });
        if (at) this.scrolls.set(s, { x: at.x * k, y: at.y * k });
      }
      this.layout();
      sc.scrollTop = top * this.zoom;
      sc.scrollLeft = left * this.zoom;
    }
    this.render();
    this.onZoom?.();
    this.host.flash(`Zoom ${Math.round(this.zoom * 100)}%`, 900);
  }

  // ---------------------------------------------------------------- notes, drop-downs and input messages

  private setHovered(cell: Cursor | null): void {
    const was = this.hovered;
    if (was === cell || (was && cell && was.r === cell.r && was.c === cell.c)) return;
    this.hovered = cell;
    this.host.hoverNote?.(cell, cell ? this.screenRect(cell.r, cell.c) : null);
  }

  /** A cell's box on the screen (for cards and menus beside it), or null when out of sight. */
  screenRect(r: number, c: number): DOMRect | null {
    const rect = this.cellRect(r, c);
    if (!rect) return null;
    const b = this.scroller.getBoundingClientRect();
    return new DOMRect(b.left + rect.x, b.top + rect.y, rect.w, rect.h);
  }

  /** A cell's box within the scrolling area (for boxes laid over the cells there). */
  layerRect(r: number, c: number): { x: number; y: number; w: number; h: number } | null {
    const rect = this.cellRect(r, c);
    return rect ? { x: rect.x + this.scroller.scrollLeft, y: rect.y + this.scroller.scrollTop, w: rect.w, h: rect.h } : null;
  }

  /** The list rule of the active cell, when it shows a drop-down. */
  private dropRule(): Validation | undefined {
    const s = this.sheet;
    if (!s || s.dashboard || !s.validations.length) return undefined;
    const v = s.validationAt(this.sel.active.r, this.sel.active.c);
    return v?.kind === 'list' && !v.noDropDown ? v : undefined;
  }

  /** The drop-down button beside the active cell (view coordinates), when it has one. */
  private dropBtn: { x: number; y: number; w: number; h: number } | null = null;

  private overDrop(x: number, y: number): boolean {
    const b = this.dropBtn;
    return !!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  private drawDropButton(): void {
    this.dropBtn = null;
    if (!this.dropRule() || this.chartSel !== null) return;
    const { r, c } = this.sel.active;
    const rect = this.cellRect(r, c);
    if (!rect) return;
    const size = Math.max(12, Math.min(17, rect.h - 1));
    // just right of the cell, as Excel puts it
    const x = rect.x + rect.w + 1, y = rect.y + rect.h - size;
    if (x < this.HW || y < this.HH) return;
    const ctx = this.ctx;
    ctx.fillStyle = '#f3f4f6';
    ctx.strokeStyle = '#9aa3b5';
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, size, size);
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    ctx.fillStyle = '#3a414d';
    ctx.beginPath();
    ctx.moveTo(x + size * 0.28, y + size * 0.4); ctx.lineTo(x + size * 0.72, y + size * 0.4); ctx.lineTo(x + size * 0.5, y + size * 0.66);
    ctx.fill();
    this.dropBtn = { x, y, w: size, h: size };
  }

  /** Open the active cell's drop-down (its list, or the column's entries, as Excel's Pick From Drop-down List). */
  openDropDown(): void {
    const s = this.sheet;
    if (!s || this.editing) return;
    const { r, c } = this.sel.active;
    const rect = this.screenRect(r, c);
    if (!rect) return;
    this.host.dropDown?.(r, c, { x: rect.left, y: rect.bottom });
  }

  private placePrompt(): void {
    const box = this.promptBox;
    const s = this.sheet;
    const v = s && !s.dashboard && s.validations.length && this.chartSel === null ? s.validationAt(this.sel.active.r, this.sel.active.c) : undefined;
    const text = v && !v.hidePrompt ? (v.prompt ?? '') : '';
    const title = v && !v.hidePrompt ? (v.promptTitle ?? '') : '';
    const rect = text || title ? this.cellRect(this.sel.active.r, this.sel.active.c) : null;
    if (!rect) { box.hidden = true; return; }
    const key = `${title}\n${text}`;
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren();
      if (title) { const b = document.createElement('b'); b.textContent = title; box.append(b); }
      if (text) { const p = document.createElement('div'); p.textContent = text; box.append(p); }
    }
    box.hidden = false;
    // under the cell and a little to its right, as Excel shows it
    box.style.left = `${rect.x + Math.min(rect.w / 2, 40) + this.scroller.scrollLeft}px`;
    box.style.top = `${rect.y + rect.h + 6 + this.scroller.scrollTop}px`;
  }

  /** Red rings round the cells that break their rules (Data > Circle Invalid Data). */
  private drawCircles(regions: Region[]): void {
    const s = this.sheet!;
    if (!this.circleInvalid || !s.validations.length || !regions.length) return;
    if (!this.circles || this.circles.gen !== s.valuesGen || this.circles.sheet !== s || this.circles.rules !== s.validations || this.circles.merges !== s.merges) {
      const cells = invalidCells(s, this.wb!.validationHost(s)).map((x) => ({ ...x, block: s.merges.length ? s.mergeAt(x.row, x.col) : null }));
      this.circles = { gen: s.valuesGen, sheet: s, rules: s.validations, merges: s.merges, cells };
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.HW, this.HH, this.scroller.clientWidth, this.scroller.clientHeight);
    ctx.clip();
    ctx.strokeStyle = '#e02020';
    ctx.lineWidth = 1.6;
    for (const { row, col, block } of this.circles.cells) {
      // (there can be thousands, most of them out of view)
      if (!regions.some((g) => row <= g.r2 && (block?.r2 ?? row) >= g.r1 && col <= g.c2 && (block?.c2 ?? col) >= g.c1)) continue;
      if (s.hiddenRows.has(row) || s.hiddenCols.has(col)) continue;
      const rect = this.cellRect(row, col);
      if (!rect) continue;
      ctx.beginPath();
      ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2 + 4, rect.h / 2 + 3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** How many cells break their rules on the sheet showing. */
  invalidCount(): number {
    const s = this.sheet;
    return s && this.wb ? invalidCells(s, this.wb.validationHost(s)).length : 0;
  }

  /** A tip for a cell: an error's reason, or that a value was typed over a calculated one. */
  /** Where a cell links to: its own link, or the address in its HYPERLINK formula. */
  linkOf(r: number, c: number): string | null {
    const s = this.sheet;
    if (!s) return null;
    const own = s.cell(r, c)?.link;
    if (own != null) return own;
    const key = keyOf(r, c), formula = s.formulas.get(key);
    if (!formula) return null;
    // asked at every move of the pointer: worked out once until the values or the formula change
    const m = this.linkMemo;
    if (m && m.sheet === s && m.key === key && m.gen === s.valuesGen && m.formula === formula) return m.link;
    const link = linkOfFormula(formula, (address) => s.wb.formulaAt(s, address, { row: r, col: c }, r, c));
    this.linkMemo = { sheet: s, key, gen: s.valuesGen, formula, link };
    return link;
  }

  private tipFor(r: number, c: number): string {
    const s = this.sheet!;
    const link = this.linkOf(r, c);
    if (link) return linkTip(link, typingPrefs.linkCtrlClick);
    const v = s.values.get(keyOf(r, c));
    if (isError(v)) {
      const f = s.formulas.get(keyOf(r, c));
      const problem = f ? this.wb!.formulaProblem(f) : null;
      return `${(v as CellError).code}: ${problem ?? (v as CellError).detail}`;
    }
    if (s.isOverride(r, c)) return 'A value typed over the calculated one (right-click ▸ Reset to Calculated restores it)';
    if (s.cell(r, c)?.structure) return 'Double-click to change the structure';
    return '';
  }

  focus(): void {
    if (this.sheet?.dashboard) this.dash.el.focus({ preventScroll: true });
    else if (this.editing) this.input.focus();
    else this.scroller.focus({ preventScroll: true });
  }

  get hasFocus(): boolean {
    return this.el.contains(document.activeElement);
  }
}

const clampR = (r: number) => Math.max(0, Math.min(MAX_ROWS - 1, r));
const clampC = (c: number) => Math.max(0, Math.min(MAX_COLS - 1, c));
const sameRange = (a: Range, b: Range) => a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;

import { popupMenu } from './popup-menu';
import { dragPress } from './drag-press';
export { popupMenu };

/** The text a reference for the selection reads as in the name box (B3, or A1:C5). */
export function selectionName(range: Range): string {
  if (range.r1 === 0 && range.r2 >= MAX_ROWS - 1 && range.c1 === 0 && range.c2 >= MAX_COLS - 1) return 'All';
  if (range.r1 === 0 && range.r2 >= MAX_ROWS - 1) return `${colName(range.c1)}:${colName(range.c2)}`;
  if (range.c1 === 0 && range.c2 >= MAX_COLS - 1) return `${range.r1 + 1}:${range.r2 + 1}`;
  return rangeName(range);
}

export { cellName, normalizeFormula, formulaRefs, countOn };
