// What-If Analysis, as Excel's Data tab has it: Goal Seek (find the value of one cell that makes
// a formula give a target) and Data Tables (a block of results for a list of values tried in
// one input cell, or every pair of values tried in two). Both try values without changing the
// sheet: the workbook works out what the formulas would give and puts everything back (see
// Workbook.whatIf). Solver, which tries many cells at once, is in solver.ts.

import type { Sheet } from './workbook';
import { MAX_COLS, MAX_ROWS, colOf, keyOf, rowOf, type Range } from './refs';
import type { Value } from './values';

/**
 * A data table (Excel's {=TABLE(row_input, col_input)}): the block of results it fills. Its
 * input values are in the row above and the column to the left of the results; the formulas
 * whose results it shows are in the top-left corner (two inputs), along the top row (an input
 * for the column of values), or down the left column (an input for the row of values).
 */
export interface DataTable {
  id: number;
  /** The result cells (not the values tried or the formulas). */
  ref: Range;
  /** Where the values along the top row are put in, as a reference ("=$B$1"). */
  rowInput?: string;
  /** Where the values down the left column are put in. */
  colInput?: string;
  /** The results a file held for a table too big to be worked out here, by their place from its first result (keyOf), and how many rows and columns they were for. */
  kept?: { h: number; w: number; values: ReadonlyMap<number, Value> };
}

/** The most result cells a data table worked out here has: each is a trial of the workbook, worked out again at every change. */
export const MAX_DATA_TABLE_CELLS = 100000;

/** Has a table, from a file, more results than are worked out here? It shows the ones the file held. */
export const dataTableTooBig = (t: Pick<DataTable, 'ref'>): boolean => (t.ref.r2 - t.ref.r1 + 1) * (t.ref.c2 - t.ref.c1 + 1) > MAX_DATA_TABLE_CELLS;

/** A data table whose cells go elsewhere, some of them perhaps out or with new ones between: the results kept from its file go with them. */
export function movedDataTable(t: DataTable, ref: Range, to: (key: number) => number | null): DataTable {
  if (!t.kept) return { ...t, ref };
  const values = new Map<number, Value>();
  for (const [k, v] of t.kept.values) {
    const at = to(keyOf(t.ref.r1 + rowOf(k), t.ref.c1 + colOf(k)));
    if (at !== null) values.set(keyOf(rowOf(at) - ref.r1, colOf(at) - ref.c1), v);
  }
  return { ...t, ref, kept: { h: ref.r2 - ref.r1 + 1, w: ref.c2 - ref.c1 + 1, values } };
}

let nextId = 1;
export const newDataTableId = (): number => nextId++;
export const seenDataTableId = (id: number): void => { if (id >= nextId) nextId = id + 1; };

/** For one result cell of a data table: the cell whose formula gives it, and the values to put in each input. */
export interface DataTableCell {
  /** The formula's cell. */
  formula: { row: number; col: number };
  /** The cells the values come from (row input's, column input's). */
  rowValue?: { row: number; col: number };
  colValue?: { row: number; col: number };
}

/** Where a data table's result cell gets its formula and its input values. */
export function dataTableCell(t: DataTable, row: number, col: number): DataTableCell {
  const R = t.ref;
  if (t.rowInput && t.colInput) {
    return { formula: { row: R.r1 - 1, col: R.c1 - 1 }, rowValue: { row: R.r1 - 1, col }, colValue: { row, col: R.c1 - 1 } };
  }
  if (t.colInput) return { formula: { row: R.r1 - 1, col }, colValue: { row, col: R.c1 - 1 } };
  return { formula: { row, col: R.c1 - 1 }, rowValue: { row: R.r1 - 1, col } };
}

/**
 * The data table Excel would make of a selected block: its result cells, or why it can't. A
 * block for one input needs a row and a column of values and formulas; for two, a formula in
 * its top-left corner as well.
 */
export function dataTableRef(sel: Range): Range | string {
  if (sel.r2 <= sel.r1 || sel.c2 <= sel.c1) return 'Select the whole table: the values to try, the formulas, and the cells for the results (at least two rows and two columns).';
  return { r1: sel.r1 + 1, c1: sel.c1 + 1, r2: sel.r2, c2: sel.c2 };
}

/**
 * The result cells of the data table a selection on a sheet makes, or why it makes none: whole columns or rows go as
 * far as what those columns or rows hold, and no more than MAX_DATA_TABLE_CELLS.
 */
export function dataTableOn(s: Sheet, sel: Range): Range | string {
  const rows = sel.r2 >= MAX_ROWS - 1, cols = sel.c2 >= MAX_COLS - 1;
  const used = rows || cols ? s.clipToValues(sel) : null;
  const ref = dataTableRef({ ...sel, ...(rows ? { r2: used?.r2 ?? sel.r1 } : {}), ...(cols ? { c2: used?.c2 ?? sel.c1 } : {}) });
  if (typeof ref !== 'string' && dataTableTooBig({ ref })) return `A data table can have up to ${MAX_DATA_TABLE_CELLS.toLocaleString('en-US')} result cells. Select fewer cells.`;
  return ref;
}

// ---------------------------------------------------------------- Goal Seek

export interface GoalSeekResult {
  /** The value found for the changing cell (the best tried, when no exact answer was found). */
  x: number;
  /** What the formula gives with it. */
  y: number;
  found: boolean;
  steps: number;
}

/**
 * How near the target counts as reached: `most`, or a `part` of the target (for a target of 0, of what the
 * formula's numbers are like, `scale`) when that is less. 0.001 alone would call 0 a solution for a
 * target of 0.0002, such as a concentration in mol/L. Never finer than the target's own digits.
 */
function seekTolerance(target: number, scale: number, most: number, part: number): number {
  const size = Math.abs(target) || scale;
  return Math.max(size > 0 ? Math.min(most, size * part) : most, Math.abs(target) * 1e-15);
}

/** Where Goal Seek tries next between the two ends of a bracket, one after another, while the formula gives no number there. */
const BRACKET_TRIES = [0.25, 0.75, 0.125, 0.875, 0.375, 0.625, 0.0625, 0.9375, 0.01, 0.99];

/** How often a Goal Seek step that only leads away from the target is halved. */
const SHORTER_STEPS = 6;

/**
 * Find x where f(x) = target, starting from x0, as Goal Seek does: steps along the slope (a
 * secant), and when a sign change brackets the answer, a safe mix of secant and bisection within
 * it. Where that finds nothing, it is tried once more with shorter steps (seek). Stops when the formula is within `most` of the target (Excel's default 0.001, and less
 * where the numbers themselves are small: see seekTolerance), or after `maxSteps` tries (Excel's 100).
 */
export function goalSeek(f: (x: number) => number, target: number, x0: number, most = 0.001, maxSteps = 100): GoalSeekResult {
  const first = seek(f, target, x0, most, maxSteps, false);
  if (first.found) return first;
  const again = seek(f, target, x0, most, maxSteps, true);
  const nearer = Math.abs(again.y - target) < Math.abs(first.y - target) || !Number.isFinite(first.y);
  return { ...(again.found || nearer ? again : first), steps: first.steps + again.steps };
}

/** One search of Goal Seek's; `shorter`: a step that leads nowhere is made shorter, not followed. */
function seek(f: (x: number) => number, target: number, x0: number, most: number, maxSteps: number, shorter: boolean): GoalSeekResult {
  const g = (x: number) => f(x) - target;
  let best = { x: x0, y: f(x0) };
  let steps = 1;
  const better = (x: number, y: number) => { if (Number.isFinite(y) && (!Number.isFinite(best.y) || Math.abs(y - target) < Math.abs(best.y - target))) best = { x, y }; };
  let a = x0, ga = best.y - target;
  // a first step a little way off the start, to read the slope
  let b = x0 === 0 ? 0.01 : x0 * 1.01, gb = NaN;
  // (for a target of 0 what the formula's numbers are like shows in that step: a start that is 0 but for rounding is an answer)
  if (target === 0 && ga !== 0) { gb = g(b); steps++; }
  const scale = Math.max(...[ga, 100 * (gb - ga)].map((v) => (Number.isFinite(v) ? Math.abs(v) : 0)));
  const tolerance = seekTolerance(target, scale, most, 1e-3), near = seekTolerance(target, scale, most, 1e-2);
  if (Math.abs(ga) <= tolerance) return { ...best, found: true, steps };
  if (steps === 1) { gb = g(b); steps++; }
  better(b, gb + target);
  let lo: number | null = null, hi: number | null = null, glo = 0;
  // (tries in a row inside a bracket where the formula gave no number)
  let failed = 0;
  // no number at any of them: the gap reaches from near one end to near the other, and the answer is between an end and
  // the gap. Each end in turn is taken halfway to the nearest place known to give no number.
  let gap: { byLo: number; byHi: number; atLo: boolean } | null = null;
  const bracket = (x1: number, g1: number, x2: number, g2: number) => {
    if (Number.isFinite(g1) && Number.isFinite(g2) && Math.sign(g1) !== Math.sign(g2)) { lo = x1; glo = g1; hi = x2; }
  };
  bracket(a, ga, b, gb);
  while (steps < maxSteps) {
    if (Math.abs(gb) <= tolerance) return { x: b, y: gb + target, found: true, steps };
    let next: number;
    if (lo !== null && hi !== null) {
      // inside a bracket: the secant step if it lands inside, else halve it
      const s = Number.isFinite(ga) && gb !== ga ? b - (gb * (b - a)) / (gb - ga) : NaN;
      const L = Math.min(lo, hi), H = Math.max(lo, hi);
      // (where the last try gave no number, another place between the two ends: neither end is given up for it)
      next = gap ? (gap.atLo ? (lo + gap.byLo) / 2 : (hi + gap.byHi) / 2) : failed ? lo + (hi - lo) * BRACKET_TRIES[failed - 1] : s > L && s < H ? s : (lo + hi) / 2;
    } else if (Number.isFinite(ga) && Number.isFinite(gb) && gb !== ga) {
      next = b - (gb * (b - a)) / (gb - ga);
      // don't leap too far at once
      const span = Math.max(Math.abs(b - a) * 100, Math.abs(b) * 10, 1);
      if (Math.abs(next - b) > span) next = b + Math.sign(next - b) * span;
    } else {
      // flat, or the formula failed: look further away
      next = b + (b - a || 1) * 2;
    }
    if (!Number.isFinite(next)) break;
    let gn = g(next);
    steps++;
    // a shorter step where this one leads to no number (the logarithm of a concentration below 0), or over 0 to further from the
    // target on the same side of it (the gap of 1/x): half as far, and again. One still further off after a few is taken as it was.
    if (shorter && lo === null && Number.isFinite(gb)) {
      const first = { next, gn }, over = Math.sign(next) !== Math.sign(b);
      const away = () => Math.abs(gn) > Math.abs(gb) && Math.sign(gn) === Math.sign(gb);
      for (let k = 0; steps < maxSteps && next !== b && (!Number.isFinite(gn) || (k < SHORTER_STEPS && over && away())); k++) {
        next = (b + next) / 2;
        gn = g(next);
        steps++;
      }
      if (Number.isFinite(first.gn) && away()) ({ next, gn } = first);
    }
    better(next, gn + target);
    if (lo !== null && hi !== null) {
      if (Number.isFinite(gn)) {
        const like = Math.sign(gn) === Math.sign(glo);
        // (past the answer, seen from the end it was reached from: the gap is left behind)
        if (gap && like !== gap.atLo) gap = null;
        failed = 0;
        if (like) { lo = next; glo = gn; } else hi = next;
      } else if (gap) { if (gap.atLo) gap.byLo = next; else gap.byHi = next; }
      else if (++failed > BRACKET_TRIES.length) gap = { byLo: lo + (hi - lo) * 0.01, byHi: lo + (hi - lo) * 0.99, atLo: false };
      if (gap) gap.atLo = !gap.atLo;
    } else bracket(b, gb, next, gn);
    a = b; ga = gb; b = next; gb = gn;
    if (lo !== null && hi !== null && Math.abs(hi - lo) <= 1e-15 * Math.max(1, Math.abs(hi))) break;
  }
  // (between two sides of the target and nothing nearer to be had, a formula that goes in steps say: within `most`, and a hundredth)
  const off = Math.abs(best.y - target);
  return { ...best, found: off <= tolerance || (lo !== null && off <= near), steps };
}
