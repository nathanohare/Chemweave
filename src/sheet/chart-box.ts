// A chart with its own little table of data, for Document and Slides modes (Insert > Chart), as
// Word and PowerPoint keep one: the chart is Sheet mode's chart, and its series point at cells of
// a one-sheet workbook that travels with it. Editing the data opens that workbook in a grid, so
// formulas, pasting from Excel and everything else a sheet does work there too. Saved in Word and
// PowerPoint files as their own charts, with the workbook embedded for their Edit Data.

import { Workbook, type Sheet } from './workbook';
import { Chart, ChartKind, SeriesData, NameCount, chartData, seriesNames, nameIsRef, chartFromRange, newChartId, mapChartRefs, isXY, hasLevels, catTexts } from './chart';
import { MAX_COLS, MAX_ROWS, keyOf, colName, colIndex, quoteSheet, rangeName, rangesOverlap, type Range, type CellRef } from './refs';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from './layout';
import { refRange } from './evaluate';
import { formulaRefs, mapRefs } from './formula';
import { cellHoldsContent } from './cell-holds';

export interface ChartBox {
  chart: Chart;
  /** What is typed in each cell of the data sheet, row by row ('' for an empty cell). */
  cells: string[][];
  /** The data sheet's name, when it is not Sheet1 (a chart from Word or PowerPoint may name another). */
  sheet?: string;
  /**
   * Off for a chart from someone else's Word or PowerPoint file: formulas in its cells and labels stay
   * as typed, as in a spreadsheet from another program (Workbook.autoChem). Unset: on.
   */
  autoChem?: false;
  /**
   * The data workbook a Word or PowerPoint chart came with (base64 of its .xlsx), saved back as it
   * was while the chart's data and references are still the ones it was read with (`key`,
   * boxBookKey): its formulas, other sheets and formatting are kept, not remade from the numbers
   * the chart cached. Changing the data or what the chart charts makes a new one from the cells.
   * (In a file's own kept copy of the chart, `xlsx` is empty: the file has the workbook embedded.)
   */
  /** `part`: which part of which file it was read from, so charts sharing one part share one copy when saved (never told by content). */
  book?: { xlsx: string; key: string; part?: string };
  /** Some of the numbers its file had were too many to keep: said each time it is opened, as the numbers saved here are only the ones kept. */
  cut?: true;
}

/**
 * What a box's kept workbook (ChartBox.book) has to still match: the data sheet's name, its cells
 * (as a sheet keeps them, trailing blanks off: the chart pane's grid gives them back that way) and
 * every reference the chart makes.
 */
export function boxBookKey(b: ChartBox): string {
  return JSON.stringify([boxSheetName(b), trimmedCells(b.cells), chartRefs(b.chart)]);
}

/** A box's cells as a sheet keeps them: the blank cells at the end of each row, and the empty rows at the end, left off. */
export function trimmedCells(cells: string[][]): string[][] {
  const out = cells.map((r) => { const x = [...r]; while (x.length && x[x.length - 1] === '') x.pop(); return x; });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

/**
 * A box without its kept workbook (ChartBox.book): what goes anywhere but a Word or PowerPoint
 * file (a drawing's file, the clipboard), and what is taken from them (a pasted workbook is not
 * one a file came with).
 */
export function withoutBook(b: ChartBox): ChartBox {
  if (!('book' in b)) return b;
  const { book: _book, ...rest } = b;
  return rest;
}

/** Every reference a chart makes (its series' names, categories, values, sizes and error amounts), in order. */
export function chartRefs(c: Chart): string[] {
  const refs: string[] = [];
  mapChartRefs(c, (f) => { refs.push(f); return f; });
  return refs;
}

/** The data sheet's name. */
export const boxSheetName = (b: ChartBox): string => b.sheet ?? 'Sheet1';

/** Points to the chart's own pixels (96 to the inch), and back. */
export const PX_PER_PT = 96 / 72;

/**
 * Something worked out for each box, once (boxes are never changed in place), or once for all the boxes with the same
 * `keyOf` while `sameAs` is the same. Of all but the small ones only the last few are kept, up to `most` in all by `sizeOf`, and the others are worked out again when they are asked for.
 */
export class BoxCache<T extends object> {
  private made = new WeakMap<object, { got: T; as: string }>();
  private large: { key: WeakRef<object>; got: WeakRef<T>; size: number }[] = [];
  private sum = 0;
  constructor(private make: (b: ChartBox) => T, private sizeOf: (t: T) => number, private most = KEPT_CELLS, private keyOf: (b: ChartBox) => object = (b) => b, private sameAs: (b: ChartBox) => string = () => '') {}
  get(b: ChartBox): T {
    const key = this.keyOf(b), as = this.sameAs(b), known = this.made.get(key);
    if (known?.as === as) return known.got;
    const got = this.make(b), size = this.sizeOf(got);
    this.made.set(key, { got, as });
    if (size < 1000) return got;
    this.large.push({ key: new WeakRef(key), got: new WeakRef(got), size });
    this.sum += size;
    let gone = 0;
    while (this.sum > this.most && gone < this.large.length - 1) { // bounded: one entry further each time
      const old = this.large[gone++], k = old.key.deref();
      if (k && this.made.get(k)?.got === old.got.deref()) this.made.delete(k);
      this.sum -= old.size;
    }
    if (gone) this.large.splice(0, gone);
    return got;
  }
}
const KEPT_CELLS = 4_000_000;
/** The same for the workbooks: a cell of one takes about half a kilobyte, and it is seldom asked for again once its series are made. */
const BOOK_CELLS = 1_000_000;

// (the boxes of a chart its file shows in several places share their cells, and so the workbook made of them)
const books = new BoxCache<{ wb: Workbook; sheet: Sheet }>(makeBook, ({ sheet }) => sheet.values.size, BOOK_CELLS, (b) => b.cells, (b) => `${b.autoChem}|${boxSheetName(b)}`);

/** A chart its file shows in one or more `places` (office-chart.ts reads it once for them all), and the `pictures` drawn of it. */
export interface SharedChart { places: number; pictures: string[] }
/** What the boxes made of a SharedChart in one theme have in common: which it is, what they were as read, and their pictures by size. */
export interface SharedLook { chart: SharedChart; cells: string[][]; book: ChartBox['book']; rest: string; pictures: Map<string, string> }

/** By the list of series the boxes share. */
const sharedLooks = new WeakMap<Chart['series'], SharedLook>();
/** All of a box but its cells, series, workbook, size and id. */
const restOf = ({ cells: _c, book: _b, chart: { id: _i, w: _w, h: _h, series: _s, ...look }, ...box }: ChartBox): string => JSON.stringify([box, look]);

/** Note that a box was read from a chart of its file. */
export function noteShared(box: ChartBox, chart: SharedChart): void {
  sharedLooks.set(box.chart.series, { chart, cells: box.cells, book: box.book, rest: restOf(box), pictures: new Map() });
}

/** What a box shares with others, when its file showed its chart in several places (`least` or more) and it has not been changed since; else undefined. */
export function sharedLook(box: ChartBox, least = 2): SharedLook | undefined {
  const was = sharedLooks.get(box.chart.series);
  return was && was.chart.places >= least && was.cells === box.cells && was.book === box.book && was.rest === restOf(box) ? was : undefined;
}

/** A copy of a box that shares no look with it (sharedLook): a chart copied here is a chart of its own when it is saved. */
export const apart = (b: ChartBox): ChartBox => ({ ...b, chart: { ...b.chart, series: [...b.chart.series] } });

/** The chart's data as a workbook. */
export const boxBook = (b: ChartBox): { wb: Workbook; sheet: Sheet } => books.get(b);

function makeBook(b: ChartBox): { wb: Workbook; sheet: Sheet } {
  const wb = new Workbook([boxSheetName(b)]);
  if (b.autoChem === false) wb.autoChem = false;
  wb.forChart = true;
  const sheet = wb.sheet;
  wb.build(() => b.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') sheet.setInput(r, c, t); })));
  return { wb, sheet };
}

/** The most numbers and labels kept of the large charts' series, so that a page of them is not worked out again each time it is drawn, compared or saved. */
const KEPT_VALUES = 20_000_000;
/** The numbers and labels held by a chart's series: labels that several of them share count once. */
export const valuesIn = (d: SeriesData[]): number => d.reduce((n, s) => n + s.ys.length, 0) + [...new Set(d.map((s) => s.cats))].reduce((n, c) => n + c.length, 0);
const seriesMade = new BoxCache<SeriesData[]>((b) => { const { wb, sheet } = boxBook(b); return chartData(wb, sheet, b.chart); }, valuesIn, KEPT_VALUES, (b) => sharedLook(b) ?? b);

/** The series made ready to draw (kept, and shared by all who ask: never changed in place). */
export const boxData = (b: ChartBox): SeriesData[] => seriesMade.get(b);

/**
 * The names of its series, without reading their data: as typed in its cells. No formula is worked out for one (a
 * series named by a formula has only its number), so listing a drawing's text costs no more than reading its file.
 * `seen`: one count for all the charts of a drawing.
 */
export function boxSeriesNames(b: ChartBox, seen?: NameCount): string[] {
  // (only the cells the names are in are put in a sheet: the data can be far more, and none of it is asked for)
  // (a block that many series are named by is gone through once)
  const blocks = new Map<string, Range>();
  for (const s of b.chart.series) if (nameIsRef(s)) for (const x of formulaRefs(s.name!)) if (!x.broken) { const r = refRange(x); blocks.set(rangeName(r), r); }
  const refs = [...blocks.values()];
  const typed: string[][] = [];
  for (const { r1, r2, c1, c2 } of refs) for (let r = r1; r <= r2 && r < b.cells.length; r++) {
    const from = b.cells[r], row = (typed[r] ??= []);
    for (let c = c1; c <= c2 && c < from.length; c++) if (from[c] && !from[c].startsWith('=')) row[c] = from[c];
  }
  const cells = Array.from(typed, (row) => Array.from(row ?? [], (t) => t ?? ''));
  const { wb, sheet } = boxBook({ ...b, cells });
  return seriesNames(wb, sheet, b.chart, seen);
}

/** What is typed in each cell of a sheet, as a box keeps it (trailing empty rows and cells left off). */
export function sheetCells(sheet: Sheet): string[][] {
  const out: string[][] = [];
  for (const [key, cell] of sheet.cells) {
    const text = cell.input ?? '';
    if (!text) continue;
    const r = Math.floor(key / MAX_COLS), c = key % MAX_COLS;
    while (out.length <= r) out.push([]);
    const row = out[r];
    while (row.length < c) row.push('');
    row[c] = text;
  }
  for (const row of out) for (let i = 0; i < row.length; i++) row[i] ??= '';
  return out;
}

/** The sample data a new chart starts with (to be typed over), as Word and PowerPoint give one. */
export function sampleCells(kind: ChartKind): string[][] {
  if (kind === 'scatter') {
    return [
      ['Time (min)', 'Conversion (%)'],
      ['0', '0'], ['10', '22'], ['20', '41'], ['30', '55'], ['45', '71'], ['60', '82'], ['90', '93'],
    ];
  }
  if (kind === 'pie') return [['Product', 'Yield'], ['Major', '72'], ['Minor', '18'], ['Recovered', '10']];
  if (kind === 'histogram') {
    return [['Yield (%)'], ...['62', '71', '68', '75', '80', '66', '73', '78', '84', '70', '77', '69', '74', '81', '72', '65', '79', '76', '88', '58'].map((v) => [v])];
  }
  if (kind === 'box') {
    const runs: [string, string[]][] = [['Pd(OAc)₂', ['78', '81', '74', '80', '76', '62']], ['Pd₂(dba)₃', ['85', '88', '83', '86', '90', '84']], ['PdCl₂', ['41', '45', '38', '50', '43', '44']]];
    return [['Catalyst', 'Yield (%)'], ...runs.flatMap(([cat, ys]) => ys.map((y) => [cat, y]))];
  }
  if (kind === 'bubble') {
    return [
      ['Temperature (°C)', 'Yield (%)', 'Scale (mmol)'],
      ['25', '42', '0.5'], ['40', '61', '1'], ['60', '78', '2'], ['80', '85', '5'], ['100', '71', '10'],
    ];
  }
  if (kind === 'combo') {
    return [
      ['Catalyst', 'Yield (%)', 'TON'],
      ['Pd(OAc)₂', '78', '780'],
      ['Pd₂(dba)₃', '85', '1700'],
      ['Pd(PPh₃)₄', '62', '620'],
      ['PdCl₂', '41', '410'],
    ];
  }
  if (hasLevels(kind)) {
    // a year of a lab's solvent waste: its class, its kind, the solvent, and liters
    return [
      ['Class', 'Kind', 'Solvent', 'Liters'],
      ['Non-halogenated', 'Hydrocarbon', 'Hexanes', '55'],
      ['Non-halogenated', 'Ester', 'Ethyl acetate', '47'],
      ['Non-halogenated', 'Ether', 'THF', '31'],
      ['Non-halogenated', 'Ether', 'Diethyl ether', '18'],
      ['Halogenated', 'Chlorinated', 'Dichloromethane', '42'],
      ['Halogenated', 'Chlorinated', 'Chloroform', '9'],
    ];
  }
  if (kind === 'radar') {
    return [
      ['Property', 'Ligand A', 'Ligand B'],
      ['Yield', '8', '6'], ['ee', '9', '5'], ['Rate', '5', '9'], ['Stability', '7', '8'], ['Cost', '4', '7'],
    ];
  }
  return [
    ['Catalyst', 'Yield (%)', 'ee (%)'],
    ['Pd(OAc)₂', '78', '64'],
    ['Pd₂(dba)₃', '85', '71'],
    ['Pd(PPh₃)₄', '62', '55'],
    ['PdCl₂', '41', '38'],
  ];
}

/** A new chart of the sample data (or of `cells`, a table with a header row, as the command line gives it), `w` × `h` points. */
export function newChartBox(kind: ChartKind, w = 360, h = 216, cells: string[][] = sampleCells(kind)): ChartBox {
  const wb = new Workbook(['Sheet1']);
  const sheet = wb.sheet;
  wb.build(() => cells.forEach((row, r) => row.forEach((t, c) => sheet.setInput(r, c, t))));
  const chart = chartFromRange(sheet, { r1: 0, c1: 0, r2: cells.length - 1, c2: cells[0].length - 1 }, kind);
  chart.at = { row: 0, col: 0, dx: 0, dy: 0 };
  chart.w = Math.round(w * PX_PER_PT);
  chart.h = Math.round(h * PX_PER_PT);
  if (kind === 'histogram') chart.y = { ...chart.y, title: 'Count' };
  else if (kind === 'combo') { chart.y = { ...chart.y, title: 'Yield (%)' }; chart.y2 = { title: 'TON' }; }
  // (bars lie along x, their value axis)
  else if (kind === 'bar') { if (!chart.x.title) chart.x = { ...chart.x, title: '%' }; }
  else if (kind !== 'pie' && kind !== 'radar' && !isXY(kind) && !hasLevels(kind) && !chart.y.title) chart.y = { ...chart.y, title: '%' };
  return { chart, cells };
}

/** A box whose chart is `w` × `h` points (the size it is shown at). */
export function sizedBox(b: ChartBox, w: number, h: number): ChartBox {
  const cw = Math.max(40, Math.round(w * PX_PER_PT)), ch = Math.max(40, Math.round(h * PX_PER_PT));
  return cw === b.chart.w && ch === b.chart.h ? b : { ...b, chart: { ...b.chart, w: cw, h: ch } };
}

/** A copy with a fresh chart id (a chart pasted or read from a file). */
export function freshBox(b: ChartBox): ChartBox {
  // (its cells are shared: they are never changed in place, and can be a great many)
  return { ...b, chart: { ...structuredClone(b.chart), id: newChartId() } };
}

/** The most values a box read from a file's caches keeps (as many as a chart part's caches hold: cachesOf). */
export const MAX_BOX_SLOTS = 1_000_000;
/** The most empty cells a box read from caches keeps besides its values (in rows before a value, and before it in its row). */
export const MAX_BOX_PADDING = 1_000_000;

/**
 * Where a sheet's cells go in a box: each column and row to its new place (NaN: off the sheet, or
 * nowhere). `start`: the number starts a range of them, so one before all the data goes to the data's first.
 */
interface Moves { col: (c: number, start?: boolean) => number; row: (r: number, start?: boolean) => number }

/**
 * Spans of columns or rows (`spans`, any order) closed up from `base`: each run of used ones keeps
 * its order, with one empty one between runs. Numbers past the last run keep their distance from it;
 * numbers in a gap go to the gap's one; numbers before the first run go nowhere (NaN), as they hold
 * nothing and every place before the first run's is taken, but a range starting there (`start`)
 * starts at the first run's first.
 */
function squeeze(spans: [number, number][], base: number): { at: (n: number, start?: boolean) => number; end: number } {
  const merged: [number, number][] = [];
  for (const [a, z] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], z);
    else merged.push([a, z]);
  }
  const to: number[] = [];
  let next = base;
  for (const [a, z] of merged) { to.push(next); next += z - a + 2; }
  const at = (n: number, start = false): number => {
    if (!merged.length) return n;
    if (n < merged[0][0]) return start ? to[0] : NaN;
    // (the last run starting at or before n)
    let lo = 0, hi = merged.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (merged[mid][0] <= n) lo = mid; else hi = mid - 1; }
    const [a, z] = merged[lo];
    if (n <= z) return to[lo] + n - a;
    return lo + 1 < merged.length ? to[lo] + z - a + 1 : to[lo] + z - a + (n - z);
  };
  return { at, end: next - 2 };
}

/** The values a file keeps beside a reference of a chart. `sparse`: nearly all are empty, and only the others are set (by their places). */
export interface ChartCache { ref: string; values: string[]; sparse?: boolean }
/** The sheet and block a cache's reference names (one written bottom to top, or right to left, the right way round); null when it names none. */
function cacheBlock(ref: string): { sheet: string; r1: number; c1: number; r2: number; c2: number } | null {
  const col = (t: string) => [...t.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(ref.replace(/^=/, ''));
  if (!m) return null;
  const ca = col(m[3]), ra = Number(m[4]) - 1;
  const cb = m[5] ? col(m[5]) : ca, rb = m[6] ? Number(m[6]) - 1 : ra;
  const r1 = Math.min(ra, rb), r2 = Math.max(ra, rb), c1 = Math.min(ca, cb), c2 = Math.max(ca, cb);
  // (a reference from a file outside the sheet's size, or at row 0, has no cells to put values in)
  if (r1 < 0 || c1 < 0 || r2 >= MAX_ROWS || c2 >= MAX_COLS) return null;
  return { sheet: (m[1] ?? m[2]).replace(/''/g, "'"), r1, c1, r2, c2 };
}
/** How many cells a cache's reference has for its values: those placed past them are left out. */
export function cacheCells(ref: string): number { const b = cacheBlock(ref); return b ? (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) : 0; }
/** The most sheets a chart's data is taken from: the name, x, y and size of each of the 255 series Excel lets a chart have. */
const MAX_BOX_SHEETS = 4 * 255;

/**
 * A box from a chart and the numbers and labels Word, PowerPoint or Excel cached beside its
 * references: each cached value is put back in its cell, so the chart reads the same data. A
 * chart naming several sheets has them all put on one, each other sheet's cells to the right of
 * the ones before (a column apart), with the chart's references moved to match. Data that would
 * make a grid too big to keep (far to the right, far down, or columns far apart) is closed up to
 * the top left, its columns and rows in order, one empty one between runs. Values that still do
 * not fit are left out and counted in `cut` (so the reader can say so). `room`: the most values and
 * empty cells kept, where they are to be others than a file's usual.
 */
export function boxFromCaches(chart: Chart, caches: ChartCache[], cut?: { values: number }, room?: { values: number; padding: number }): ChartBox {
  // each cache's sheet and block
  const blocks: { sheet: string; r1: number; c1: number; r2: number; c2: number; values: string[]; sparse?: boolean }[] = [];
  for (const { ref, values, sparse } of caches) {
    const at = cacheBlock(ref);
    if (at) blocks.push({ ...at, values, sparse });
  }
  const sheetName = blocks[0]?.sheet;
  // (where a block's values go: down a column, across a row, or a block row by row, as far as the
  // values go; a block's cache order is a best reading: Word and PowerPoint chart caches are one row or column)
  const cellOf = (b: (typeof blocks)[number], k: number): [number, number] => {
    const rows = b.r2 - b.r1 + 1, cols = b.c2 - b.c1 + 1;
    return cols === 1 ? [b.r1 + k, b.c1] : rows === 1 ? [b.r1, b.c1 + k] : [b.r1 + Math.floor(k / cols), b.c1 + (k % cols)];
  };
  // (the cells a block's values fill: no further than its reference, nor than its values go)
  const used = (b: (typeof blocks)[number]): [[number, number], [number, number]] | null => {
    const n = Math.min(b.values.length, (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1));
    if (!n) return null;
    const [rl] = cellOf(b, n - 1);
    const cols = b.c2 - b.c1 + 1, rows = b.r2 - b.r1 + 1;
    const cz = cols === 1 ? b.c1 : rows === 1 ? b.c1 + n - 1 : n >= cols ? b.c2 : b.c1 + n - 1;
    return [[b.r1, Math.min(rl, b.r2)], [b.c1, cz]];
  };
  // (each sheet's blocks, in the order the sheets come)
  const bySheet = new Map<string, (typeof blocks)[number][]>();
  for (const b of blocks) {
    const key = b.sheet.toLowerCase();
    const list = bySheet.get(key);
    if (list) list.push(b); else bySheet.set(key, [b]);
  }
  // where each sheet's cells go, first as they are: the first sheet's where they are; each other's
  // where they are when that is clear of the sheets before (a column apart), else in the first clear
  // columns from the left, so the grid stays as small as the data; a sheet with no clear columns left
  // is not shown
  // (the columns the chart's references name on each sheet, caches or none: a reference to a column with no cache has no
  // cells, but must keep a column of its own, and not read the columns of another sheet put beside it; room is kept for
  // those within REF_ROOM columns of the cached ones, and a farther one stops in the empty column between)
  const REF_ROOM = 16;
  const refCols = new Map<string, [number, number]>();
  if (bySheet.size > 1) {
    mapChartRefs(chart, (f) => mapRefs(f, (r) => {
      if (!r.broken) {
        const key = (r.sheet ?? sheetName ?? 'Sheet1').toLowerCase();
        const lo = Math.min(r.a.col, r.b?.col ?? r.a.col), hi = Math.max(r.a.col, r.b?.col ?? r.a.col);
        const got = refCols.get(key);
        refCols.set(key, got ? [Math.min(got[0], lo), Math.max(got[1], hi)] : [lo, hi]);
      }
      return r;
    }));
  }
  /** A sheet's columns as the chart uses them: its cached ones with the room kept for references past them. */
  const reach = (key: string, bs: (typeof blocks)[number][]): [number, number] => {
    const left = bs.reduce((m, b) => Math.min(m, b.c1), Infinity), right = bs.reduce((m, b) => Math.max(m, b.c2), -Infinity);
    const ext = refCols.get(key);
    return ext ? [Math.min(left, Math.max(ext[0], left - REF_ROOM, 0)), Math.max(right, Math.min(ext[1], right + REF_ROOM))] : [left, right];
  };
  const asTheyAre = (): Map<string, Moves | null> => {
    const out = new Map<string, Moves | null>();
    const taken: [number, number][] = [];
    const clear = (a: number, z: number) => z < MAX_COLS && taken.every(([l, r]) => z < l - 1 || a > r + 1);
    for (const [key, bs] of bySheet) {
      if (out.size >= MAX_BOX_SHEETS) { out.set(key, null); continue; }
      const [left, right] = reach(key, bs);
      const w = right - left;
      let at = left;
      if (taken.length && !clear(left, right)) {
        // (the first gap wide enough, a column clear on each side: `taken` is in order)
        at = 0;
        for (const [l, r] of taken) { if (at + w < l - 1) break; at = Math.max(at, r + 2); }
        if (at + w >= MAX_COLS) { out.set(key, null); continue; }
      }
      const after = taken.findIndex(([l]) => l > at);
      taken.splice(after < 0 ? taken.length : after, 0, [at, at + w]);
      const by = at - left;
      // (a reference farther out than the room kept stops in the empty column on its side, never reaching another sheet's columns)
      out.set(key, { col: (c) => (bySheet.size > 1 ? Math.min(Math.max(c, left - 1), right + 1) : c) + by, row: (r) => r });
    }
    return out;
  };
  // and closed up: each sheet's used columns and rows from the top left, sheets side by side a column apart
  const closedUp = (): Map<string, Moves | null> => {
    const out = new Map<string, Moves | null>();
    let base = 0;
    const sheets = [...bySheet];
    for (let i = 0; i < sheets.length; i++) {
      const [key, bs] = sheets[i];
      if (i >= MAX_BOX_SHEETS) { out.set(key, null); continue; }
      const spans = bs.map(used).filter((u): u is [[number, number], [number, number]] => !!u);
      const cols = squeeze(spans.map((u) => u[1]), base), rows = squeeze(spans.map((u) => u[0]), 0);
      if (spans.length && cols.end >= MAX_COLS) { out.set(key, null); continue; }
      // (a reference past this sheet's last cached column keeps its own column, within the room kept, before the next
      // sheet's columns; a farther one stops in the empty column after that room)
      const next = spans.length > 0 && sheets.slice(i + 1).some(([, later]) => later.some((b) => used(b)));
      const lastCol = spans.reduce((m, u) => Math.max(m, u[1][1]), 0), ext = refCols.get(key);
      const room = next && ext ? Math.max(0, Math.min(ext[1], lastCol + REF_ROOM) - lastCol) : 0;
      out.set(key, { col: next ? (c, start) => Math.min(cols.at(c, start), cols.end + room + 1) : cols.at, row: rows.at });
      if (spans.length) base = cols.end + room + 2;
    }
    // (a sheet with nothing cached is empty: it gets columns of its own after the others, not their cells)
    for (const [key, bs] of sheets) {
      if (!base || !out.get(key) || bs.some((b) => used(b))) continue;
      const [left, right] = reach(key, bs), from = base;
      if (from >= MAX_COLS) { out.set(key, null); continue; }
      // (columns too far apart for the room left: one empty column does for all)
      if (from + right - left >= MAX_COLS) { out.set(key, { col: () => from, row: (r) => r }); base = from + 2; continue; }
      out.set(key, { col: (c) => from + Math.min(Math.max(c, left), right) - left, row: (r) => r });
      base = from + right - left + 2;
    }
    return out;
  };
  const most = room?.values ?? MAX_BOX_SLOTS;
  // the cells, at most `most` values and `padding` empty cells and rows besides (a value
  // that would pass either is left out and counted)
  const fill = (moves: Map<string, Moves | null>, padding: number): { cells: string[][]; lost: number } => {
    const cells: string[][] = [];
    let slots = 0, values = 0, lost = 0;
    const put = (r: number, c: number, t: string) => {
      // (an empty value fills nothing: its cell stays empty)
      if (!t) return;
      if (!(r >= 0 && r < MAX_ROWS && c >= 0 && c < MAX_COLS)) { lost++; return; }
      const row = cells[r];
      // (a value counts when it fills an empty cell, one made as padding before it too; a cell
      // already filled keeps its value: nothing more is kept)
      if (row?.[c]) return;
      // (the empty rows made before this one, and the cells this row grows by)
      const need = Math.max(0, r - cells.length) + Math.max(0, c + 1 - (row?.length ?? 0));
      if (values + 1 > most || slots + need - values - 1 > padding) { lost++; return; }
      slots += need;
      values++;
      while (cells.length <= r) cells.push([]);
      const at = cells[r];
      while (at.length <= c) at.push('');
      at[c] = t;
    };
    for (const b of blocks) {
      const mv = moves.get(b.sheet.toLowerCase());
      // (a sheet with no room: its values are left out, and counted)
      const each = (v: string, k: number) => {
        const [r, c] = cellOf(b, k);
        if (!v || r > b.r2 || c > b.c2) return;
        if (mv) put(mv.row(r), mv.col(c), v); else lost++;
      };
      // (only the places set of one that is nearly empty: it can say it has a great many)
      if (b.sparse) for (const k of Object.keys(b.values)) each(b.values[Number(k)], Number(k)); else b.values.forEach(each);
    }
    for (const row of cells) for (let i = 0; i < row.length; i++) row[i] ??= '';
    return { cells, lost };
  };
  // (kept where it is while that pads it with no more than a tenth of the most a box may have:
  // else closed up, so any chart whose values fit opens whole, and small)
  let moves = asTheyAre();
  let got = fill(moves, room?.padding ?? MAX_BOX_PADDING / 10);
  let moved = [...moves.values()].some((m, i) => i > 0 || !m || m.col(0) !== 0);
  if (got.lost) {
    moves = closedUp();
    got = fill(moves, room?.padding ?? MAX_BOX_PADDING);
    moved = true;
  }
  if (cut && got.lost) cut.values += got.lost;
  const name = sheetName ?? 'Sheet1';
  let c = chart;
  if (moved) {
    c = mapChartRefs(c, (f) => mapRefs(f, (r) => {
      const key = (r.sheet ?? name).toLowerCase();
      if (!moves.has(key)) return r;
      // (a sheet with no room, or a reference with no cache that would go off the sheet or lies
      // before all the data, where other data now is, has no cells)
      const mv = moves.get(key);
      const to = (x: CellRef, wholeCol: boolean, start: boolean): CellRef | null => {
        const cc = mv ? mv.col(x.col, start) : NaN, rr = wholeCol || !mv ? x.row : mv.row(x.row, start);
        return cc >= 0 && cc < MAX_COLS && rr >= 0 && rr < MAX_ROWS ? { ...x, col: cc, row: rr } : null;
      };
      const a = to(r.a, r.kind === 'cols', !!r.b), b = r.b ? to(r.b, r.kind === 'cols', false) : null;
      if (!a || (r.b && !b)) return { ...r, broken: true };
      return { ...r, ...(r.sheet !== undefined ? { sheet: name } : {}), a, ...(b ? { b } : {}) };
    }));
  }
  return { chart: { ...c, at: { row: 0, col: 0, dx: 0, dy: 0 } }, cells: got.cells, ...(name !== 'Sheet1' ? { sheet: name } : {}) };
}

/**
 * Do the cells two boxes chart hold the same plain text and numbers (no formula), by the same references, so that their series
 * need not be worked out to be compared? The other cells can differ: a file keeps beside a chart only what it charts.
 */
function sameAsTyped(a: ChartBox, b: ChartBox): boolean {
  const refs = chartRefs(a.chart);
  if (a.chart.kind !== b.chart.kind || boxSheetName(a) !== boxSheetName(b) || JSON.stringify(refs) !== JSON.stringify(chartRefs(b.chart))) return false;
  // (a name typed in is in no cell: one renamed in Word or PowerPoint is a name of its own)
  const typed = (c: Chart) => JSON.stringify(c.series.map((s) => (s.nameText || !s.name?.startsWith('=') ? s.name ?? '' : null)));
  if (typed(a.chart) !== typed(b.chart)) return false;
  if (!refs.every((f) => /^=?[^!]+!\$?[A-Z]+\$?\d+(:\$?[A-Z]+\$?\d+)?$/i.test(f))) return false;
  const charted = refs.flatMap((f) => formulaRefs(f)).map(refRange);
  // (few cells differ but aren't charted: with more, the series tell)
  let others = 100;
  for (let r = 0; r < Math.max(a.cells.length, b.cells.length); r++) {
    const p = a.cells[r] ?? [], q = b.cells[r] ?? [];
    for (let c = 0; c < Math.max(p.length, q.length); c++) {
      const t = p[c] ?? '', u = q[c] ?? '';
      if ((t === u || sameNumber(t, u)) && !t.startsWith('=')) continue;
      if (!others-- || charted.some((x) => r >= x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2)) return false;
    }
  }
  return true;
}
/** Two ways to type one plain number (3.50 and 3.5). */
const sameNumber = (a: string, b: string): boolean => /^-?\d+(\.\d+)?$/.test(a) && /^-?\d+(\.\d+)?$/.test(b) && Number(a) === Number(b);

/** A reference to error amounts, as sameBoxData compares them: in capitals, without its "=", the "$"s and the quotes round its sheet. */
export const amountsRef = (f: string): string => f.trim().replace(/^=\s*/, '').replace(/[$']/g, '').toUpperCase();

/**
 * Do two boxes chart the same numbers (so our own copy can stand in for what Word or PowerPoint saved)? `olderBox`: `b` is
 * from a file whose box and whisker charts may have been saved without their outer category levels, so its having none
 * says nothing (the print kept with a chart says so then: it has the levels' reference where they were saved). `da`: the
 * data of `a` as it was saved, where that is not all of it (`full`): a label left out there is blank in the file, or whole
 * where another series that has the same labels saved it. `emptied`: the references (amountsRef) of error amounts the file has,
 * but with no number left in them.
 */
export function sameBoxData(a: ChartBox, b: ChartBox, olderBox = false, da = boxData(a), full = da, emptied?: ReadonlySet<string>): boolean {
  if (sameAsTyped(a, b)) return true;
  const db = boxData(b);
  if (da.length !== db.length) return false;
  // (to nine significant digits, however small the number: 1E-10 is not 9E-10)
  // (and a sum that is zero but for rounding, 5.55E-17 beside numbers near 1, is zero)
  const most = (x: number[]) => x.reduce((m, v) => (Math.abs(v) > m && Number.isFinite(v) ? Math.abs(v) : m), 0);
  const same = (x: number[], y: number[], none = 1e-15 * most(x)) => x.length === y.length && x.every((v, i) => (Number.isNaN(v) && Number.isNaN(y[i])) || Math.abs(v - y[i]) <= Math.max(none, 1e-9 * Math.abs(v)));
  // (the outer category levels too: labels changed in Word or PowerPoint are theirs to show)
  // (a level with no labels the same however long: one left out past the budget is saved with none, and comes
  // back from Word or PowerPoint as a blank for each category)
  const texts = (saved: string[], whole: string[], read: string[]) => saved.length === read.length && read.every((t, j) => t === saved[j] || (!saved[j] && t === whole[j]));
  const levels = (saved: string[][] = [], whole: string[][] = [], read: string[][] = []) => saved.length === read.length && read.every((l, k) => (!l.some(Boolean) && !saved[k].some(Boolean)) || texts(saved[k], whole[k], l));
  // (labels are saved as they are drawn, a date or 50%: read back they are that text)
  // (an x-y chart saves only the numbers of its x values, compared as such: a text among them is a gap in the file)
  const xy = isXY(a.chart.kind);
  const labels = (p: (typeof da)[number], f: (typeof da)[number], q: (typeof da)[number]) => (xy && p.cats.length === q.cats.length && q.cats.every((t, j) => t === '' || t === p.cats[j] || (!p.words && Number.isFinite(p.xs[j])))) || texts(p.cats, f.cats, q.cats) || texts(catTexts(p), catTexts(f), catTexts(q));
  // (a series renamed in Word or PowerPoint; a name not saved, past the most letters, says nothing)
  const name = (t: string) => t.replace(/\s+/g, ' ').trim();
  // (error amounts from cells; a file saved without their numbers says nothing)
  const amounts = (p: number[] | undefined, q: number[] | undefined, ref: string | undefined) => (q?.some(Number.isFinite) ? same(p ?? [], q) : !(ref && emptied?.has(amountsRef(ref)) && p?.some(Number.isFinite)));
  const bars = (p: (typeof da)[number], q: (typeof da)[number], i: number) => {
    const e = a.chart.series[i]?.errors;
    return e?.kind !== 'cells' || (amounts(p.plus, q.plus, e.plus) && amounts(p.minus, q.minus, e.minus ?? e.plus));
  };
  return da.every((s, i) => bars(s, db[i], i) && (!name(db[i].name) || (!s.name && full[i].name) || name(s.name) === name(db[i].name)) && same(s.ys, db[i].ys) && (!xy || same(s.xs, db[i].xs)) && same(s.sizes ?? [], db[i].sizes ?? []) && labels(s, full[i], db[i]) && (levels(s.levels, full[i].levels, db[i].levels) || (olderBox && a.chart.kind === 'box' && !db[i].levels?.length)));
}


/** A ready-made chart: its name, where it comes from, and how it is made (at `w` × `h` points). */
export interface ChartPreset {
  id: string;
  name: string;
  /** What it shows, and the paper it follows (shown behind the "i"). */
  about: string;
  make(w: number, h: number): ChartBox;
}

/**
 * The spokes of the sensitivity screen, in the order of the method's radar diagram (clockwise from
 * the top): higher and lower concentration, added water, less and more oxygen, lower and higher
 * temperature, dimmer and brighter light, a larger scale (see sensitivityScreenBox).
 */
export const SENSITIVITY_CONDITIONS = ['High C', 'Low C', 'H₂O', 'Low O₂', 'High O₂', 'Low T', 'High T', 'Low I', 'High I', 'Big Scale'] as const;

/**
 * The condition-based sensitivity screen: each condition changed on its own, one at a time, and the
 * deviation of the yield from the yield under the standard conditions, as a radar chart.
 * Method: L. Pitzer, F. Schäfers, F. Glorius, Angew. Chem. Int. Ed. 2019, 58, 8572–8576
 * (doi:10.1002/anie.201901935): the parameters and the radar diagram are on p. 8573, the conditions
 * of each run in its Supporting Information, Table S1 (p. S12), and the deviation, plotted per spoke,
 * is relative to the standard yield, (yield − standard yield) / standard yield × 100 (SI p. S14 and
 * its tables). The value axis runs from +50% at the center to −100% (no product) at the rim, every
 * 25%, so a loss of yield points outward and the 0% ring (the standard conditions) is a third of the
 * way out. The parameters are listed again in F. R. Schäfer, L. Lückemeier, F. Glorius, Chem. Sci.
 * 2024, 15, 14548–14555 (doi:10.1039/d4sc03017f). The numbers are made-up examples to type over,
 * not results from either paper.
 */
export function sensitivityScreenBox(w = 300, h = 300): ChartBox {
  const example = ['-6', '-14', '-38', '-9', '-71', '-25', '4', '-33', '8', '-18'];
  const cells: string[][] = [
    ['Condition', 'Deviation (%)', 'Standard conditions'],
    ...SENSITIVITY_CONDITIONS.map((c, i) => [c, example[i], '0']),
  ];
  const wb = new Workbook(['Sheet1']);
  const sheet = wb.sheet;
  wb.build(() => cells.forEach((row, r) => row.forEach((t, c) => sheet.setInput(r, c, t))));
  const chart = chartFromRange(sheet, { r1: 0, c1: 0, r2: cells.length - 1, c2: 2 }, 'radar');
  chart.title = 'Sensitivity Screen';
  chart.at = { row: 0, col: 0, dx: 0, dy: 0 };
  chart.w = Math.round(w * PX_PER_PT);
  chart.h = Math.round(h * PX_PER_PT);
  // +50% at the center, −100% (no product) at the rim: a loss of yield points outward
  chart.y = { ...chart.y, min: -100, max: 50, step: 25, grid: true, reverse: true, numFmt: '+0"%";-0"%";0"%"' };
  chart.legend = 'bottom';
  // the deviations as a black line, the standard conditions as the dashed 0% ring
  chart.series = chart.series.map((s, i) => (i === 0
    ? { ...s, color: '#000000', marker: 'none' as const, lineWidth: 2.5 }
    : { ...s, color: '#7f7f7f', marker: 'none' as const, dash: 'dash' as const, lineWidth: 1.5 }));
  return { chart, cells };
}

export const CHART_PRESETS: ChartPreset[] = [
  {
    id: 'sensitivity',
    name: 'Sensitivity Screen',
    about: 'A condition-based sensitivity screen as a radar chart: one condition changed at a time (higher and lower concentration C, added water, less and more O₂, lower and higher temperature T, dimmer and brighter light I, a bigger scale), each with the deviation of its yield from the standard yield, as a percent of the standard yield. The center is +50% and the rim −100% (no product), so a loss points outward; the dashed ring is the standard conditions (0%). After L. Pitzer, F. Schäfers and F. Glorius, Angew. Chem. Int. Ed. 2019, 58, 8572. The numbers are examples to type over; rename, add or remove conditions as your reaction needs.',
    make: (w, h) => sensitivityScreenBox(w, h),
  },
];

const holdsContent = cellHoldsContent;

/**
 * Where a ready-made chart's table of `rows` × `cols` cells goes in the sheet (Spreadsheet mode's
 * Templates), with its chart one column to the right of it: at the selected cell when everything
 * there is empty, else below the last row with content, in column A. A cell is taken when it
 * holds text, a structure, a link, a compound card or an array formula, or shows a value that a
 * formula's array filled it with (the rest of a spill, or of an old-style array formula's block:
 * those cells hold nothing of their own, but typing over one turns the formula into #SPILL!), or
 * lies in an old-style array formula's block (even one blocked by a cell in it), in a merged range or in a hidden row or column (data typed there would not
 * be seen).
 * Null when it fits nowhere on the sheet: the table and the whole chart (`chartW` × `chartH`
 * pixels at 100%) stay before the end of the sheet, row 1,048,576 and column XFD.
 */
export function presetSpot(s: Pick<Sheet, 'cell' | 'cells' | 'values' | 'merges' | 'colWidths' | 'rowHeights' | 'hiddenCols' | 'hiddenRows'>, row: number, col: number, rows: number, cols: number, chartW = 0, chartH = 0): { row: number; col: number } | null {
  // (the chart sits one column past the table, and must end on the sheet as well)
  // (whether `px` pixels from line `from` on end before line `max`)
  const reaches = (from: number, px: number, size: (i: number) => number, max: number) => {
    let i = from, left = px;
    for (; left > 0 && i < max; i++) left -= size(i);
    return left <= 0;
  };
  const colW = (c: number) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W);
  const rowH = (r: number) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? DEFAULT_ROW_H);
  const fits = (r: number, c: number) => r >= 0 && c >= 0 && r + rows <= MAX_ROWS && c + cols + 1 < MAX_COLS
    && reaches(c + cols + 1, chartW, colW, MAX_COLS) && reaches(r, chartH, rowH, MAX_ROWS);
  // blocks that are taken though their cells may show nothing: merged ranges and old-style array
  // formulas' blocks, which fill their whole block even when blocked (found once, not for each
  // cell). A new-style spill that is blocked already shows #SPILL!, and the cells it wants are
  // free: they may run to the end of the sheet.
  const blocks: Range[] = [...s.merges];
  for (const [k, c] of s.cells) {
    if (!c.array) continue;
    const r1 = Math.floor(k / MAX_COLS), c1 = k % MAX_COLS;
    blocks.push({ r1, c1, r2: r1 + Math.max(1, c.array.rows) - 1, c2: c1 + Math.max(1, c.array.cols) - 1 });
  }
  // (a hidden row or column is taken too: data typed there would not be seen)
  const taken = (y: number, x: number) => holdsContent(s.cell(y, x)) || s.values.has(keyOf(y, x)) || s.hiddenRows.has(y) || s.hiddenCols.has(x);
  const free = (r: number, c: number) => {
    const R = { r1: r, c1: c, r2: r + rows - 1, c2: c + cols - 1 };
    if (blocks.some((b) => rangesOverlap(b, R))) return false;
    for (let y = r; y < r + rows; y++) for (let x = c; x < c + cols; x++) if (taken(y, x)) return false;
    return true;
  };
  if (fits(row, col) && free(row, col)) return { row, col };
  // below the last row with content (a cell with only formatting, however far down, is not content)
  let last = -1;
  for (const [k, c] of s.cells) if (holdsContent(c)) last = Math.max(last, Math.floor(k / MAX_COLS));
  for (const k of s.values.keys()) last = Math.max(last, Math.floor(k / MAX_COLS));
  // (an old-style array's block holds its answers; a merged range, however far it reaches, holds
  // nothing below its content, and is only kept clear of)
  for (const [k, c] of s.cells) if (c.array) last = Math.max(last, Math.floor(k / MAX_COLS) + Math.max(1, c.array.rows) - 1);
  // (one row clear of it; past hidden rows or a merged range there, a little further down)
  // (free first: a hidden row is never free, and whether the chart fits below one means walking
  // every hidden row under it; past the first free row the chart fits no better further down)
  for (let r = last + 2; r < last + 2 + 1000; r++) if (free(r, 0)) return fits(r, 0) ? { row: r, col: 0 } : null;
  return null;
}

/**
 * A box's chart charting the box's cells once they are typed into the sheet `sheet` with their
 * top-left (A1) at row `r0`, column `c0` (Spreadsheet mode's Templates): each reference to the
 * box's own sheet moves there; anything else is left as it is.
 */
export function placeBoxChart(b: ChartBox, sheet: string, r0: number, c0: number): Chart {
  const from = boxSheetName(b).toLowerCase();
  const one = (col: string, row: string) => `$${colName(colIndex(col) + c0)}$${Number(row) + r0}`;
  const move = (f: string) => f.replace(/('(?:[^']|'')+'|[A-Za-z0-9_.]+)!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?/g, (m: string, sh: string, a: string, r1: string, c?: string, r2?: string) => {
    if (sh.replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase() !== from) return m;
    return `${quoteSheet(sheet)}!${one(a, r1)}${c && r2 ? `:${one(c, r2)}` : ''}`;
  });
  return mapChartRefs(b.chart, move);
}
