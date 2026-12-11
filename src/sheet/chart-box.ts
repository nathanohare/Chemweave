// A chart with its own little table of data, for Document and Slides modes (Insert > Chart), as
// Word and PowerPoint keep one: the chart is Sheet mode's chart, and its series point at cells of
// a one-sheet workbook that travels with it. Editing the data opens that workbook in a grid, so
// formulas, pasting from Excel and everything else a sheet does work there too. Saved in Word and
// PowerPoint files as their own charts, with the workbook embedded for their Edit Data.

import { Workbook, type Sheet } from './workbook';
import { Chart, ChartKind, SeriesData, chartData, chartFromRange, newChartId, mapChartRefs, isXY, hasLevels } from './chart';
import { MAX_COLS, MAX_ROWS, keyOf, colName, colIndex, quoteSheet, rangesOverlap, type Range } from './refs';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from './layout';
import { mapRefs } from './formula';
import { cellHoldsContent } from './cell-holds';

export interface ChartBox {
  chart: Chart;
  /** What is typed in each cell of the data sheet, row by row ('' for an empty cell). */
  cells: string[][];
  /** The data sheet's name, when it is not Sheet1 (a chart from Word or PowerPoint may name another). */
  sheet?: string;
}

/** The data sheet's name. */
export const boxSheetName = (b: ChartBox): string => b.sheet ?? 'Sheet1';

/** Points to the chart's own pixels (96 to the inch), and back. */
export const PX_PER_PT = 96 / 72;

const books = new WeakMap<ChartBox, { wb: Workbook; sheet: Sheet }>();

/** The chart's data as a workbook (worked out once for each box: boxes are never changed in place). */
export function boxBook(b: ChartBox): { wb: Workbook; sheet: Sheet } {
  let got = books.get(b);
  if (!got) {
    const wb = new Workbook([boxSheetName(b)]);
    const sheet = wb.sheet;
    wb.build(() => b.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') sheet.setInput(r, c, t); })));
    got = { wb, sheet };
    books.set(b, got);
  }
  return got;
}

/** The series made ready to draw. */
export function boxData(b: ChartBox): SeriesData[] {
  const { wb, sheet } = boxBook(b);
  return chartData(wb, sheet, b.chart);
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
  return { ...structuredClone(b), chart: { ...structuredClone(b.chart), id: newChartId() } };
}

/** The most cells a box read from a file's caches keeps, empty ones before a value in its row too. */
export const MAX_BOX_SLOTS = 1_000_000;

/**
 * A box from a chart and the numbers and labels Word, PowerPoint or Excel cached beside its
 * references: each cached value is put back in its cell, so the chart reads the same data. A
 * chart naming several sheets has them all put on one, each other sheet's cells to the right of
 * the ones before (a column apart), with the chart's references moved to match.
 */
export function boxFromCaches(chart: Chart, caches: { ref: string; values: string[] }[]): ChartBox {
  const col = (t: string) => [...t.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  // each cache's sheet and block (a block written bottom to top, or right to left, the right way round)
  const blocks: { sheet: string; r1: number; c1: number; r2: number; c2: number; values: string[] }[] = [];
  for (const { ref, values } of caches) {
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(ref.replace(/^=/, ''));
    if (!m) continue;
    const ca = col(m[3]), ra = Number(m[4]) - 1;
    const cb = m[5] ? col(m[5]) : ca, rb = m[6] ? Number(m[6]) - 1 : ra;
    const r1 = Math.min(ra, rb), r2 = Math.max(ra, rb), c1 = Math.min(ca, cb), c2 = Math.max(ca, cb);
    // (a reference from a file outside the sheet's size, or at row 0, has no cells to put values in)
    if (r1 < 0 || c1 < 0 || r2 >= MAX_ROWS || c2 >= MAX_COLS) continue;
    blocks.push({ sheet: (m[1] ?? m[2]).replace(/''/g, "'"), r1, c1, r2, c2, values });
  }
  // where each sheet's cells go: the first sheet's where they are; each other's where they are when
  // that is clear of the sheets before (a column apart), else in the first clear columns from the left,
  // so the grid stays as small as the data; a sheet with no clear columns left is not shown
  const sheetName = blocks[0]?.sheet;
  // (each sheet's leftmost and rightmost columns, in the order the sheets come)
  const span = new Map<string, { left: number; right: number }>();
  for (const b of blocks) {
    const key = b.sheet.toLowerCase();
    const was = span.get(key);
    if (!was) span.set(key, { left: b.c1, right: b.c2 });
    else { was.left = Math.min(was.left, b.c1); was.right = Math.max(was.right, b.c2); }
  }
  // (`compact`: every sheet in the first clear columns from the left, the first one too, for data far
  // to the right that would make a grid too big to keep)
  const place = (compact: boolean): Map<string, number> => {
    const shift = new Map<string, number>();
    const taken: [number, number][] = [];
    const clear = (a: number, z: number) => z < MAX_COLS && taken.every(([l, r]) => z < l - 1 || a > r + 1);
    for (const [key, { left, right }] of span) {
      const w = right - left;
      const at = !compact && (!taken.length || clear(left, right)) ? left : [0, ...taken.map(([, r]) => r + 2)].sort((x, y) => x - y).find((a) => clear(a, a + w));
      if (at === undefined) { shift.set(key, NaN); continue; }
      shift.set(key, at - left);
      taken.push([at, at + w]);
    }
    return shift;
  };
  // (the cells kept, empty ones before a value in its row too: at most a few rows each as wide as the
  // sheet, so a long block far to the right, which pads every row out to its column, is moved left)
  const slots = (shift: Map<string, number>): number => blocks.reduce((n, b) => {
    const by = shift.get(b.sheet.toLowerCase())!;
    return Number.isNaN(by) ? n : n + Math.min(b.r2 - b.r1 + 1, b.values.length) * (b.c2 + by + 1);
  }, 0);
  let shift = place(false);
  let moved = false;
  if (slots(shift) > MAX_BOX_SLOTS) { shift = place(true); moved = true; }
  const cells: string[][] = [];
  // (and never more than that, whatever is left: a value that would pass it is not put back)
  let room = MAX_BOX_SLOTS;
  const put = (r: number, c: number, t: string) => {
    const row = cells[r];
    const need = Math.max(0, r + 1 - cells.length) + Math.max(0, c + 1 - (row?.length ?? 0));
    if (need > room) return;
    room -= need;
    while (cells.length <= r) cells.push([]);
    const at = cells[r];
    while (at.length <= c) at.push('');
    if (!at[c]) at[c] = t;
  };
  for (const b of blocks) {
    const by = shift.get(b.sheet.toLowerCase())!;
    if (Number.isNaN(by)) continue;
    const rows = b.r2 - b.r1 + 1, cols = b.c2 - b.c1 + 1;
    b.values.forEach((v, k) => {
      // down a column, across a row, or a block row by row, as far as the values go (a block's cache
      // order is a best reading: Word and PowerPoint chart caches here are one row or column)
      const r = cols === 1 ? b.r1 + k : rows === 1 ? b.r1 : b.r1 + Math.floor(k / cols);
      const c = cols === 1 ? b.c1 : rows === 1 ? b.c1 + k : b.c1 + (k % cols);
      if (r <= b.r2 && c <= b.c2) put(r, c + by, v);
    });
  }
  for (const row of cells) for (let i = 0; i < row.length; i++) row[i] ??= '';
  const name = sheetName ?? 'Sheet1';
  let c = chart;
  if (shift.size > 1 || moved) {
    c = mapChartRefs(c, (f) => mapRefs(f, (r) => {
      const by = r.sheet !== undefined ? shift.get(r.sheet.toLowerCase()) : undefined;
      if (by === undefined || (r.sheet!.toLowerCase() === name.toLowerCase() && by === 0)) return r;
      // (a sheet with no room, or a reference with no cache that would go off the sheet, has no cells)
      const off = (col: number) => Number.isNaN(by) || col + by < 0 || col + by >= MAX_COLS;
      if (off(r.a.col) || (r.b && off(r.b.col))) return { ...r, broken: true };
      return { ...r, sheet: name, a: { ...r.a, col: r.a.col + by }, ...(r.b ? { b: { ...r.b, col: r.b.col + by } } : {}) };
    }));
  }
  return { chart: { ...c, at: { row: 0, col: 0, dx: 0, dy: 0 } }, cells, ...(name !== 'Sheet1' ? { sheet: name } : {}) };
}

/** Do two boxes chart the same numbers (so our own copy can stand in for what Word or PowerPoint saved)? */
export function sameBoxData(a: ChartBox, b: ChartBox): boolean {
  const da = boxData(a), db = boxData(b);
  if (da.length !== db.length) return false;
  const same = (x: number[], y: number[]) => x.length === y.length && x.every((v, i) => (Number.isNaN(v) && Number.isNaN(y[i])) || Math.abs(v - y[i]) <= 1e-9 * Math.max(1, Math.abs(v)));
  return da.every((s, i) => same(s.ys, db[i].ys) && (!isXY(a.chart.kind) || same(s.xs, db[i].xs)) && same(s.sizes ?? [], db[i].sizes ?? []) && s.cats.join('\u0001') === db[i].cats.join('\u0001'));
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
