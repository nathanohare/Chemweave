// Insert > Sparklines: a little line, column or win/loss chart inside a cell, of a row or column of
// numbers (yields across a screen, conversion over time). Sparklines made together are a group
// that shares its look: colours, the points marked (high, low, first, last, negative, every
// point), the axis and how empty cells show. Saved to Excel as its own sparklines (the x14
// extension of a worksheet), so they come back in either program.

import { idAfter } from './file-ids';
import type { Range } from './refs';
import { parseRange, rangeName, quoteSheet, keyOf, MAX_ROWS, MAX_COLS } from './refs';
import { maxOf, minOf } from './values';

export type SparkKind = 'line' | 'column' | 'winloss';

export interface Sparkline {
  /** The cell it is drawn in. */
  row: number;
  col: number;
  /** The cells it charts, as a reference (B2:F2, or Data!B2:F2 on another sheet). */
  data: string;
}

/** Where an axis of a group starts or ends: each sparkline its own, the same for the group, or a number. */
export type SparkAxisLimit = 'each' | 'group' | number;

export interface SparklineGroup {
  id: number;
  kind: SparkKind;
  items: Sparkline[];
  /** "#rrggbb" colours. */
  color: string;
  negColor: string;
  markerColor: string;
  highColor: string;
  lowColor: string;
  firstColor: string;
  lastColor: string;
  axisColor?: string;
  /** Which points stand out. */
  markers?: boolean;
  high?: boolean;
  low?: boolean;
  first?: boolean;
  last?: boolean;
  negative?: boolean;
  /** Draw the line where the values cross zero. */
  axis?: boolean;
  /** Line width in points (unset: 0.75). */
  weight?: number;
  /** Empty cells: a gap (unset), zero, or the line joined across them. */
  empty?: 'zero' | 'span';
  /** Values shown in hidden rows and columns too. */
  hidden?: boolean;
  minAxis?: SparkAxisLimit;
  maxAxis?: SparkAxisLimit;
  /** The cells holding the date of each point, from an Excel file whose group has a date axis: kept and saved back (the points are drawn evenly here). */
  dates?: string;
  /** Right to left. */
  rtl?: boolean;
}

/** Excel's first sparkline style: dark blue, with red for the points marked. */
export const SPARK_DEFAULTS = { color: '#376092', negColor: '#d00000', markerColor: '#d00000', highColor: '#d00000', lowColor: '#d00000', firstColor: '#d00000', lastColor: '#d00000' };

/** Ready-made looks for the Sparkline tab's Style gallery: line colour and marked points. */
export const SPARK_STYLES: { name: string; color: string; mark: string; neg: string }[] = [
  { name: 'Dark blue', color: '#376092', mark: '#d00000', neg: '#d00000' },
  { name: 'Blue', color: '#4472c4', mark: '#ed7d31', neg: '#c00000' },
  { name: 'Teal', color: '#2d6a7a', mark: '#e07a3f', neg: '#b33951' },
  { name: 'Green', color: '#548235', mark: '#c00000', neg: '#c00000' },
  { name: 'Orange', color: '#c55a11', mark: '#2f5597', neg: '#7f7f7f' },
  { name: 'Gray', color: '#595959', mark: '#c00000', neg: '#c00000' },
  { name: 'Purple', color: '#7030a0', mark: '#00b050', neg: '#c00000' },
  { name: 'Black', color: '#000000', mark: '#ff0000', neg: '#ff0000' },
];

let nextId = 1;
export function newSparkId(): number { return nextId++; }
export function seenSparkId(id: number): void { nextId = idAfter(nextId, id); }

/** The most sparklines one group is made with (each is drawn and saved on its own). */
export const MAX_SPARKLINES = 100000;

/**
 * A group made from one block of data and the cells to put the sparklines in (one each along its rows or columns).
 * `used`: the last row and column in use on the data's sheet. Whole columns of both (data in C:F, sparklines
 * in G:G) get one for each row down to the last in use, not one for each of the sheet's million rows; whole rows likewise.
 */
export function makeSparklines(kind: SparkKind, data: Range, place: Range, sheet?: string, used?: { row: number; col: number }): SparklineGroup | string {
  if (place.r1 !== place.r2 && place.c1 !== place.c2) return 'Put the sparklines in one row or one column of cells.';
  if (used && place.c1 === place.c2 && place.r2 === MAX_ROWS - 1 && data.r2 === MAX_ROWS - 1 && place.r1 === data.r1) {
    const r2 = Math.max(data.r1, Math.min(data.r2, used.row));
    data = { ...data, r2 }; place = { ...place, r2 };
  }
  if (used && place.r1 === place.r2 && place.c2 === MAX_COLS - 1 && data.c2 === MAX_COLS - 1 && place.c1 === data.c1) {
    const c2 = Math.max(data.c1, Math.min(data.c2, used.col));
    data = { ...data, c2 }; place = { ...place, c2 };
  }
  // (counted before any cell is listed: a whole column, B:B, for a few rows of data is a million cells)
  const count = (place.r2 - place.r1 + 1) * (place.c2 - place.c1 + 1);
  if (count > 1 && count !== data.r2 - data.r1 + 1 && count !== data.c2 - data.c1 + 1) return 'The place for the sparklines needs one cell for each row (or column) of the data.';
  if (count > MAX_SPARKLINES) return `Choose at most ${MAX_SPARKLINES.toLocaleString('en-US')} cells for one group of sparklines.`;
  const cells: { row: number; col: number }[] = [];
  for (let r = place.r1; r <= place.r2; r++) for (let c = place.c1; c <= place.c2; c++) cells.push({ row: r, col: c });
  const rows = data.r2 - data.r1 + 1, cols = data.c2 - data.c1 + 1;
  // (a sheet named like a cell, Q1 or R1C1, is quoted too, or Q1!B2:F2 wouldn't read)
  const prefix = sheet ? `${quoteSheet(sheet)}!` : '';
  const ref = (R: Range) => prefix + rangeName(R);
  let pieces: Range[];
  if (cells.length === 1) pieces = [data];
  // one sparkline for each row of data (the cells in a column), or each column (the cells in a row)
  else if (place.c1 === place.c2 && cells.length === rows) pieces = cells.map((_, i) => ({ r1: data.r1 + i, c1: data.c1, r2: data.r1 + i, c2: data.c2 }));
  else if (place.r1 === place.r2 && cells.length === cols) pieces = cells.map((_, i) => ({ r1: data.r1, c1: data.c1 + i, r2: data.r2, c2: data.c1 + i }));
  else if (cells.length === rows) pieces = cells.map((_, i) => ({ r1: data.r1 + i, c1: data.c1, r2: data.r1 + i, c2: data.c2 }));
  else pieces = cells.map((_, i) => ({ r1: data.r1, c1: data.c1 + i, r2: data.r2, c2: data.c1 + i }));
  return { id: newSparkId(), kind, items: cells.map((c, i) => ({ ...c, data: ref(pieces[i]) })), ...SPARK_DEFAULTS };
}

/** A sparkline's data reference split into its sheet (undefined: the sparkline's own) and block. */
export function sparkSource(data: string): { sheet?: string; range: Range } | null {
  const bang = data.lastIndexOf('!');
  const sheet = bang < 0 ? undefined : data.slice(0, bang).replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
  const range = parseRange(data.slice(bang + 1).replace(/\$/g, ''));
  return range ? { sheet, range } : null;
}

type SparkHit = { group: SparklineGroup; item: Sparkline };
/** Each list of groups' sparklines by cell, made once per list (a sheet's list is replaced, never changed, when they change). */
const byCell = new WeakMap<SparklineGroup[], Map<number, SparkHit>>();

/** The group and sparkline drawn in a cell, if any. */
export function sparklineAt(groups: SparklineGroup[], row: number, col: number): SparkHit | null {
  let map = byCell.get(groups);
  if (!map) {
    map = new Map();
    for (const g of groups) for (const it of g.items) {
      const k = keyOf(it.row, it.col);
      if (!map.has(k)) map.set(k, { group: g, item: it });
    }
    byCell.set(groups, map);
  }
  return map.get(keyOf(row, col)) ?? null;
}

/** Sparklines after rows or columns go in or out: each moves with its cell (and its data's block with its cells); one whose cell goes, or is pushed off the end of the sheet, is gone. */
export function moveSparklines(groups: SparklineGroup[], axis: 'row' | 'col', at: number, count: number): SparklineGroup[] {
  const out: SparklineGroup[] = [];
  for (const g of groups) {
    const items: Sparkline[] = [];
    for (const it of g.items) {
      const i = axis === 'row' ? it.row : it.col;
      if (count < 0 && i >= at && i < at - count) continue;
      const n = i >= at ? i + count : i;
      if (n >= (axis === 'row' ? MAX_ROWS : MAX_COLS)) continue;
      items.push(n === i ? it : axis === 'row' ? { ...it, row: n } : { ...it, col: n });
    }
    if (items.length) out.push(items.some((x, k) => x !== g.items[k]) || items.length !== g.items.length ? { ...g, items } : g);
  }
  return out;
}

// ---------------------------------------------------------------- what is drawn

/**
 * The axis limits a group's settings give: a number typed for Minimum or Maximum as it is; Same
 * for All Sparklines the lowest and highest of every value in the group (`all`). Columns stand
 * on zero, so the automatic limits take in zero (all below zero, the bars hang from it).
 */
export function groupLimits(g: SparklineGroup, all: number[]): { min?: number; max?: number } {
  const col = g.kind === 'column';
  return {
    min: typeof g.minAxis === 'number' ? g.minAxis : g.minAxis === 'group' && all.length ? minOf(all, col ? 0 : Infinity) : undefined,
    max: typeof g.maxAxis === 'number' ? g.maxAxis : g.maxAxis === 'group' && all.length ? maxOf(all, col ? 0 : -Infinity) : undefined,
  };
}

/** The limits one sparkline is drawn with: the group's, with its own values for a limit left to each sparkline (undefined when both are). */
export function sparkLimits(g: SparklineGroup, nums: number[], set: { min?: number; max?: number }): { min: number; max: number } | undefined {
  if (set.min === undefined && set.max === undefined) return undefined;
  const col = g.kind === 'column';
  // (one limit left to the sparkline when it has no numbers is no limit at all, not an infinite one; and a Minimum above the Maximum is put the right way round)
  const lo = set.min ?? minOf(nums, col ? 0 : Infinity), hi = set.max ?? maxOf(nums, col ? 0 : -Infinity);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return undefined;
  return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
}

export interface SparkShape {
  /** A line through the points (gaps break it: null). */
  line?: ({ x: number; y: number } | null)[];
  /** Columns or win/loss bars: each with its colour. */
  bars?: { x: number; y: number; w: number; h: number; color: string }[];
  /** Points marked on a line. */
  dots?: { x: number; y: number; color: string }[];
  /** The zero line, if shown. */
  axis?: number;
}

/**
 * The most cells a sparkline reads (far more points than a cell has pixels for), hidden ones
 * included, so a huge range can't hang drawing. A range of more cells than this (a whole column,
 * or the whole sheet) is first cut to the part of the sheet in use; one within it keeps its
 * empty cells at the end as gaps.
 */
export const SPARK_MAX_CELLS = 10_000;

/** What sparkValues reads of a sheet. */
export interface SparkSheet {
  lastRow: number;
  lastCol: number;
  hiddenRows: { has(row: number): boolean };
  hiddenCols: { has(col: number): boolean };
  values: { get(key: number): unknown };
}

/**
 * The values a sparkline charts from a range of a sheet: null for an empty cell (or text), so an
 * empty cell keeps its place, trailing ones included; hidden rows and columns left out unless
 * `showHidden`. A range of more than SPARK_MAX_CELLS cells is cut to the part in use, and no more
 * than SPARK_MAX_CELLS cells (hidden or not) are looked at.
 */
export function sparkValues(sh: SparkSheet, range: Range, showHidden: boolean): (number | null)[] {
  let { r2, c2 } = range;
  const { r1, c1 } = range;
  if ((r2 - r1 + 1) * (c2 - c1 + 1) > SPARK_MAX_CELLS) { r2 = Math.min(r2, sh.lastRow); c2 = Math.min(c2, sh.lastCol); }
  const out: (number | null)[] = [];
  let seen = 0;
  for (let r = r1; r <= r2 && seen < SPARK_MAX_CELLS; r++) {
    if (!showHidden && sh.hiddenRows.has(r)) { seen += c2 - c1 + 1; continue; }
    for (let c = c1; c <= c2 && seen < SPARK_MAX_CELLS; c++, seen++) {
      if (!showHidden && sh.hiddenCols.has(c)) continue;
      const v = sh.values.get(keyOf(r, c));
      out.push(typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : null);
    }
  }
  return out;
}

/**
 * Where everything goes in a box of w × h pixels: values in order (null for an empty cell), and
 * the lowest and highest the axis runs to (the group's, when it shares them).
 */
export function sparkShape(g: SparklineGroup, values: (number | null)[], w: number, h: number, lim?: { min: number; max: number }): SparkShape {
  let vals = g.empty === 'zero' ? values.map((v) => v ?? 0) : values.slice();
  if (g.rtl) vals = vals.reverse();
  const nums = vals.filter((v): v is number => v !== null);
  if (!nums.length) return {};
  const pad = 2;
  const innerW = Math.max(1, w - 2 * pad), innerH = Math.max(1, h - 2 * pad);
  const n = vals.length;
  const hi = maxOf(nums), lo = minOf(nums);
  // a mark on each special point (the first of equal highs and lows), first and last in the
  // data's own order: right to left, the first point is drawn at the right
  const leftAt = vals.findIndex((v) => v !== null);
  let rightAt = -1;
  for (let i = n - 1; i >= 0; i--) if (vals[i] !== null) { rightAt = i; break; }
  const firstAt = g.rtl ? rightAt : leftAt, lastAt = g.rtl ? leftAt : rightAt;
  const hiAt = g.rtl ? vals.lastIndexOf(hi) : vals.indexOf(hi), loAt = g.rtl ? vals.lastIndexOf(lo) : vals.indexOf(lo);
  const markOf = (i: number, v: number): string | null => {
    if (g.kind === 'winloss' || g.kind === 'column') {
      if (g.high && i === hiAt) return g.highColor;
      if (g.low && i === loAt) return g.lowColor;
      if (g.first && i === firstAt) return g.firstColor;
      if (g.last && i === lastAt) return g.lastColor;
      if (v < 0 && (g.negative || g.kind === 'winloss')) return g.negColor;
      return null;
    }
    if (g.high && i === hiAt) return g.highColor;
    if (g.low && i === loAt) return g.lowColor;
    if (g.first && i === firstAt) return g.firstColor;
    if (g.last && i === lastAt) return g.lastColor;
    if (g.negative && v < 0) return g.negColor;
    if (g.markers) return g.markerColor;
    return null;
  };
  if (g.kind === 'winloss') {
    const slot = innerW / n, bw = Math.max(1, slot * 0.7), mid = pad + innerH / 2;
    const bars = vals.flatMap((v, i) => (v === null || v === 0 ? [] : [{ x: pad + i * slot + (slot - bw) / 2, y: v > 0 ? pad : mid, w: bw, h: innerH / 2, color: markOf(i, v) ?? g.color }]));
    return { bars, ...(g.axis ? { axis: mid } : {}) };
  }
  // columns stand on zero unless the axis is set otherwise (all below zero, they hang from it)
  let min = lim?.min ?? (g.kind === 'column' ? Math.min(0, lo) : lo);
  let max = lim?.max ?? (g.kind === 'column' ? Math.max(0, hi) : hi);
  // (one value all along runs through the middle, the largest number there is too, which has none above it)
  const flat = max === min && g.kind !== 'column' ? max : null;
  // (by 1, or enough to tell apart: 1 more than 1E16 is 1E16)
  if (max === min) { const step = Math.max(1, Math.abs(max) * 1e-9); max = Math.min(Number.MAX_VALUE, max + step); if (g.kind !== 'column' || max === min) min = Math.max(-Number.MAX_VALUE, min - step); }
  // (in halves where the span is more than a number holds: from -1E308 to 1E308)
  const half = Number.isFinite(max - min) ? 1 : 2;
  const yOf = (v: number) => v === flat ? pad + innerH / 2 : pad + innerH - ((Math.min(max, Math.max(min, v)) / half - min / half) / (max / half - min / half)) * innerH;
  const zero = min <= 0 && max >= 0 ? yOf(0) : undefined;
  if (g.kind === 'column') {
    const slot = innerW / n, bw = Math.max(1, slot * 0.75);
    const base = zero ?? yOf(min);
    const bars = vals.flatMap((v, i) => {
      if (v === null) return [];
      const y = yOf(v);
      return [{ x: pad + i * slot + (slot - bw) / 2, y: Math.min(y, base), w: bw, h: Math.max(1, Math.abs(base - y)), color: markOf(i, v) ?? g.color }];
    });
    return { bars, ...(g.axis && zero !== undefined ? { axis: zero } : {}) };
  }
  const xOf = (i: number) => pad + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const line: ({ x: number; y: number } | null)[] = [];
  vals.forEach((v, i) => {
    if (v === null) { if (g.empty !== 'span') line.push(null); return; }
    line.push({ x: xOf(i), y: yOf(v) });
  });
  const dots = vals.flatMap((v, i) => {
    if (v === null) return [];
    const c = markOf(i, v);
    return c ? [{ x: xOf(i), y: yOf(v), color: c }] : [];
  });
  return { line, dots, ...(g.axis && zero !== undefined ? { axis: zero } : {}) };
}
