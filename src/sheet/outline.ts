// Data > Outline: Group and Ungroup rows or columns (up to seven levels deep), show and hide the
// details of a group, show the outline to a level (the 1 2 3 buttons), Auto Outline from the
// formulas, and Subtotal: a total row under each change in a column, worked out with SUBTOTAL,
// and a grand total, all grouped so the details fold away. Saved to Excel as its own outline
// (outlineLevel on rows and columns, the summary rows' places in sheetPr).

import type { Sheet } from './workbook';
import { Range, keyOf, colName, SHIFT_OFF_SHEET } from './refs';
import { formulaRefs } from './formula';
import { maxOf } from './values';
import { RowMoves } from './row-moves';

export const MAX_LEVEL = 7;

export interface OutlineSettings {
  /** Summary rows above their details (unset: below, Excel's default). */
  summaryAbove?: boolean;
  /** Summary columns to the left of their details (unset: to the right). */
  summaryLeft?: boolean;
}

export type Axis = 'row' | 'col';

const levelsOf = (s: Sheet, axis: Axis) => (axis === 'row' ? s.rowLevels : s.colLevels);
const setLevel = (s: Sheet, axis: Axis, i: number, n: number) => (axis === 'row' ? s.setRowLevel(i, n) : s.setColLevel(i, n));
const isHidden = (s: Sheet, axis: Axis, i: number) => (axis === 'row' ? s.hiddenRows.has(i) : s.hiddenCols.has(i));
const setHidden = (s: Sheet, axis: Axis, i: number, on: boolean) => (axis === 'row' ? s.setRowHidden(i, on) : s.setColHidden(i, on));
const summaryBefore = (s: Sheet, axis: Axis) => !!(axis === 'row' ? s.outline?.summaryAbove : s.outline?.summaryLeft);
const foldedOf = (s: Sheet, axis: Axis) => (axis === 'row' ? s.rowFolded : s.colFolded);
const putFolded = (s: Sheet, axis: Axis, i: number, bits: number) => (axis === 'row' ? s.setRowFolded(i, bits) : s.setColFolded(i, bits));
const bit = (level: number) => 1 << level;
function setFolded(s: Sheet, axis: Axis, g: { button: number; level: number }, on: boolean): void {
  const was = foldedOf(s, axis).get(g.button) ?? 0;
  putFolded(s, axis, g.button, on ? was | bit(g.level) : was & ~bit(g.level));
}

/** A summary row (column) marked collapsed in a file, before it is known which of its groups that is (see settleFolded). */
export const FOLDED_ANY = 0xff;

/** Whether a group was folded with Hide Detail (Excel's collapsed on its summary row). */
export const isFolded = (s: Sheet, axis: Axis, g: { button: number; level: number }): boolean => !!((foldedOf(s, axis).get(g.button) ?? 0) & bit(g.level));

/** Folded marks only for groups there are: those on rows (columns) no longer a summary, or for levels no group there has, go. */
function tidyFolded(s: Sheet, axis: Axis): void {
  const folded = foldedOf(s, axis);
  if (!folded.size) return;
  const levels = new Map<number, number>();
  for (const g of outlineGroups(s, axis)) levels.set(g.button, (levels.get(g.button) ?? 0) | bit(g.level));
  for (const [i, bits] of [...folded]) {
    const keep = bits === FOLDED_ANY ? bits : bits & (levels.get(i) ?? 0);
    if (keep !== bits) putFolded(s, axis, i, keep);
  }
}

/** Outline Settings: summary rows above or below, columns left or right; the folded marks move to the groups' new summaries. */
export function setSummaryPlaces(s: Sheet, o: OutlineSettings | null): void {
  const was = { row: outlineGroups(s, 'row').filter((g) => isFolded(s, 'row', g)), col: outlineGroups(s, 'col').filter((g) => isFolded(s, 'col', g)) };
  s.setOutline(o);
  for (const axis of ['row', 'col'] as Axis[]) {
    for (const i of [...foldedOf(s, axis).keys()]) putFolded(s, axis, i, 0);
    const now = outlineGroups(s, axis);
    for (const g of was[axis]) {
      const n = now.find((x) => x.level === g.level && x.from === g.from && x.to === g.to);
      if (n) setFolded(s, axis, n, true);
    }
  }
}

/**
 * The folded marks of a sheet read from a file: a summary marked collapsed folds those of its
 * groups whose rows are all hidden; and for a file that marks none, the groups whose rows are all
 * hidden while their summary shows are folded.
 */
export function settleFolded(s: Sheet, axis: Axis): void {
  const folded = foldedOf(s, axis);
  const groups = outlineGroups(s, axis);
  const any = folded.size > 0;
  for (const [i, bits] of [...folded]) {
    if (bits !== FOLDED_ANY) continue;
    let keep = 0;
    for (const g of groups) if (g.button === i && g.collapsed) keep |= bit(g.level);
    putFolded(s, axis, i, keep);
  }
  tidyFolded(s, axis);
  if (any) return;
  for (const g of groups) if (g.collapsed && !isHidden(s, axis, g.button)) setFolded(s, axis, g, true);
}

/** The deepest level in use (0: no outline). */
export function maxLevel(s: Sheet, axis: Axis): number {
  let m = 0;
  for (const v of levelsOf(s, axis).values()) if (v > m) m = v;
  return m;
}

/** Group rows or columns a level deeper. False when some are already seven deep. */
export function group(s: Sheet, axis: Axis, from: number, to: number): boolean {
  const levels = levelsOf(s, axis);
  for (let i = from; i <= to; i++) if ((levels.get(i) ?? 0) >= MAX_LEVEL) return false;
  for (let i = from; i <= to; i++) setLevel(s, axis, i, (levels.get(i) ?? 0) + 1);
  tidyFolded(s, axis);
  return true;
}

/** Take rows or columns a level out (hidden ones that leave every group are shown). False when none were grouped. */
export function ungroup(s: Sheet, axis: Axis, from: number, to: number): boolean {
  const levels = levelsOf(s, axis);
  let any = false;
  for (let i = from; i <= to; i++) {
    const n = levels.get(i) ?? 0;
    if (!n) continue;
    any = true;
    setLevel(s, axis, i, n - 1);
    if (n === 1 && isHidden(s, axis, i)) setHidden(s, axis, i, false);
  }
  tidyFolded(s, axis);
  return any;
}

/** Clear Outline: every level gone, and the rows and columns it hid shown. */
export function clearOutline(s: Sheet, axis: Axis): void {
  for (const i of [...levelsOf(s, axis).keys()]) {
    setLevel(s, axis, i, 0);
    if (isHidden(s, axis, i)) setHidden(s, axis, i, false);
  }
  for (const i of [...foldedOf(s, axis).keys()]) putFolded(s, axis, i, 0);
}

export interface OutlineGroup {
  level: number;
  from: number;
  to: number;
  /** Where its +/− button goes: the summary row or column (after the group, or before it). */
  button: number;
  collapsed: boolean;
}

/** Every group: the runs of rows (or columns) at each level or deeper. */
export function outlineGroups(s: Sheet, axis: Axis): OutlineGroup[] {
  const levels = levelsOf(s, axis);
  if (!levels.size) return [];
  const keys = [...levels.keys()].sort((a, b) => a - b);
  const before = summaryBefore(s, axis);
  const out: OutlineGroup[] = [];
  const top = maxLevel(s, axis);
  for (let L = 1; L <= top; L++) {
    let start = -1, prev = -2;
    const close = () => {
      if (start < 0) return;
      let collapsed = true;
      for (let i = start; i <= prev; i++) if (!isHidden(s, axis, i)) { collapsed = false; break; }
      out.push({ level: L, from: start, to: prev, button: before ? Math.max(0, start - 1) : prev + 1, collapsed });
      start = -1;
    };
    for (const k of keys) {
      if ((levels.get(k) ?? 0) < L) continue;
      if (k !== prev + 1) close();
      if (start < 0) start = k;
      prev = k;
    }
    close();
  }
  return out;
}

/**
 * Hide Detail and Show Detail: fold a group away, or open it. Each group remembers whether it was
 * folded (on its summary row, as Excel's collapsed), so opening an outer group brings its inner
 * groups back as they were: those folded stay folded, those open show.
 */
export function setCollapsed(s: Sheet, axis: Axis, g: OutlineGroup, collapse: boolean): void {
  const inner = outlineGroups(s, axis).filter((x) => x.level > g.level && x.from >= g.from && x.to <= g.to);
  if (collapse) {
    // (an inner group marked folded whose rows were shown some other way, Unhide or a custom view, is open)
    for (const x of inner) if (!x.collapsed && isFolded(s, axis, x)) setFolded(s, axis, x, false);
    setFolded(s, axis, g, true);
    for (let i = g.from; i <= g.to; i++) setHidden(s, axis, i, true);
    return;
  }
  setFolded(s, axis, g, false);
  const folded = inner.filter((x) => isFolded(s, axis, x));
  for (let i = g.from; i <= g.to; i++) {
    if (folded.some((x) => i >= x.from && i <= x.to)) continue;
    setHidden(s, axis, i, false);
  }
}

/** The group whose button is at a row or column at a level, if any. */
export function groupAtButton(s: Sheet, axis: Axis, at: number, level: number): OutlineGroup | undefined {
  return outlineGroups(s, axis).find((g) => g.level === level && g.button === at);
}

/** The 1 2 3 buttons: show rows (or columns) above a level, hide the deeper ones. */
export function showLevel(s: Sheet, axis: Axis, n: number): void {
  for (const [i, lv] of levelsOf(s, axis)) setHidden(s, axis, i, lv >= n);
  // the groups at level n and deeper are folded, those above it open
  const groups = outlineGroups(s, axis);
  for (const g of groups) setFolded(s, axis, g, g.level >= n);
}

/**
 * Auto Outline: rows whose formulas add up the rows just above them (=SUM(C2:C5) in C6) become
 * a group of those rows, and the same across columns. The outline the block had is replaced, as in
 * Excel, so running it again (or after Subtotal) never puts a group inside a copy of itself.
 * Returns how many groups were made.
 */
export function autoOutline(s: Sheet, R: Range): number {
  let made = 0;
  for (const axis of ['row', 'col'] as Axis[]) {
    const spans: [number, number][] = [];
    for (let r = R.r1; r <= R.r2; r++) {
      for (let c = R.c1; c <= R.c2; c++) {
        const f = s.formulas.get(keyOf(r, c));
        if (!f) continue;
        for (const ref of formulaRefs(f)) {
          if (ref.sheet !== undefined || ref.kind !== 'range' || !ref.b) continue;
          const b = { r1: Math.min(ref.a.row, ref.b.row), r2: Math.max(ref.a.row, ref.b.row), c1: Math.min(ref.a.col, ref.b.col), c2: Math.max(ref.a.col, ref.b.col) };
          if (axis === 'row' && b.c1 === c && b.c2 === c && b.r2 === r - 1 && b.r1 < b.r2) spans.push([b.r1, b.r2]);
          if (axis === 'col' && b.r1 === r && b.r2 === r && b.c2 === c - 1 && b.c1 < b.c2) spans.push([b.c1, b.c2]);
        }
      }
    }
    // (no totals this way: an outline made by hand stays)
    if (!spans.length) continue;
    // the lines the block takes in, and the level they all share: a group around the whole block stays
    const levels = levelsOf(s, axis);
    let from = axis === 'row' ? R.r1 : R.c1;
    const to = axis === 'row' ? R.r2 : R.c2;
    for (const [a] of spans) from = Math.min(from, a);
    let base = MAX_LEVEL;
    for (let i = from; i <= to; i++) base = Math.min(base, levels.get(i) ?? 0);
    const next = new Array<number>(to - from + 1).fill(base);
    // each block once; larger blocks (grand totals) take in smaller ones
    const seen = new Set<string>();
    for (const [a, b] of spans.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))) {
      const id = `${a}:${b}`;
      if (seen.has(id)) continue;
      seen.add(id);
      let full = false;
      for (let i = a; i <= b; i++) if (next[i - from] >= MAX_LEVEL) full = true;
      if (full) continue;
      for (let i = a; i <= b; i++) next[i - from]++;
      made++;
    }
    next.forEach((n, k) => {
      const i = from + k, was = levels.get(i) ?? 0;
      if (n === was) return;
      setLevel(s, axis, i, n);
      // (a line that leaves every group shows, as with Ungroup)
      if (!n && isHidden(s, axis, i)) setHidden(s, axis, i, false);
    });
    tidyFolded(s, axis);
  }
  return made;
}

// ---------------------------------------------------------------- subtotals

/** SUBTOTAL's function numbers, by name in the Subtotal window. */
export const SUBTOTAL_FUNCTIONS: [string, number][] = [['Sum', 9], ['Count', 3], ['Average', 1], ['Max', 4], ['Min', 5], ['Product', 6], ['Count Numbers', 2], ['StdDev', 7], ['StdDevp', 8], ['Var', 10], ['Varp', 11]];

export interface SubtotalOptions {
  /** The column whose changes start a new group. */
  by: number;
  /** SUBTOTAL's function number (9 sum…). */
  fn: number;
  /** The columns added up. */
  cols: number[];
  /** Take away subtotals already there first (unset: keep them, nesting the new ones inside). */
  replace?: boolean;
  /** A page break after each group. */
  pageBreaks?: boolean;
  /** Totals above each group instead of below it. */
  above?: boolean;
}

/** A label Subtotal writes in its rows ("Water Total", "Grand Average"), in Excel's words too. */
// (the names of SUBTOTAL_FUNCTIONS, longest first where one starts another)
const SUBTOTAL_LABEL = /(?:^Grand | )(?:Total|Sum|Count Numbers|Count|Average|Max|Min|Product|StdDevp|StdDev|Varp|Var)$/;

/**
 * A row Subtotal put in: one with a SUBTOTAL formula it wrote (marked so), or, in a file from
 * elsewhere (Excel's subtotals, or saved before rows were marked), one with a SUBTOTAL formula and
 * a subtotal's label. A SUBTOTAL formula typed into a row of data doesn't make it one.
 */
const isSubtotalRow = (s: Sheet, r: number, R: Range) => {
  let formula = false, label = false;
  for (let c = R.c1; c <= R.c2; c++) {
    const cell = s.cell(r, c);
    if (!/^=\s*SUBTOTAL\s*\(/i.test(cell?.input ?? '')) {
      // (the label as typed, not its shown value: within one edit the values are worked out
      // again only at its end, so once rows are deleted or put in they no longer line up with the
      // cells, #371; and not trimmed at the start: a blank group's label is " Total")
      const text = cell?.input;
      if (text && !text.startsWith('=') && SUBTOTAL_LABEL.test(text.trimEnd())) label = true;
      continue;
    }
    if (cell!.subtotal) return true;
    formula = true;
  }
  return formula && label;
};

/** Remove All: the subtotal rows go, and the outline with them. Returns the table's block afterwards. */
export function removeSubtotals(s: Sheet, R: Range): Range {
  // the rows the outline folded away: those inside a group whose rows are all hidden. A hidden
  // row inside an open group (or in none) was hidden by hand, and stays hidden
  const folded = new Set<number>();
  for (const g of outlineGroups(s, 'row')) {
    if (!g.collapsed || g.to < R.r1 || g.from > R.r2 + 1) continue;
    for (let r = g.from; r <= g.to; r++) folded.add(r);
  }
  const gone: number[] = [];
  for (let r = R.r1 + 1; r <= R.r2; r++) if (isSubtotalRow(s, r, R)) gone.push(r);
  if (gone.length) {
    // all of them in one pass, however many groups there are; the rows below move up with them
    const m = RowMoves.remove(gone);
    s.moveRows(m);
    const moved = [...folded].map((x) => m.row(x)).filter((x): x is number => x !== null);
    folded.clear();
    for (const x of moved) folded.add(x);
  }
  const out = { ...R, r2: R.r2 - gone.length };
  for (let r = out.r1; r <= out.r2 + 1; r++) {
    if (!s.rowLevels.has(r)) continue;
    s.setRowLevel(r, 0);
    if (folded.has(r) && s.hiddenRows.has(r) && !s.filter) s.setRowHidden(r, false);
  }
  tidyFolded(s, 'row');
  return out;
}

/**
 * Data > Subtotal: a row after (or before) each run of the same value in a column, with SUBTOTAL
 * of the chosen columns, and a Grand Total; the rows are grouped in an outline so the details
 * fold away. `R` is the table with its header row. Returns the table's block afterwards.
 */
export function addSubtotals(s: Sheet, R: Range, o: SubtotalOptions): Range | string {
  if (R.r2 <= R.r1) return 'Subtotal needs a table with a header row and rows of data under it.';
  if (!o.cols.length) return 'Select at least one column to add a subtotal to.';
  // the total rows' labels ("Pd Count") go in the column the groups are of; when that one gets a
  // subtotal itself, in the nearest column that doesn't (to its left first, where Excel puts them)
  const ticked = new Set(o.cols);
  const free = (c: number) => !ticked.has(c) && !s.hiddenCols.has(c);
  let labelCol = ticked.has(o.by) ? -1 : o.by;
  for (let c = o.by - 1; labelCol < 0 && c >= R.c1; c--) if (free(c)) labelCol = c;
  for (let c = o.by + 1; labelCol < 0 && c <= R.c2; c++) if (free(c)) labelCol = c;
  if (labelCol < 0) return 'Every column of the table gets a subtotal, which leaves no column for the labels of the total rows. Clear one of the columns, or insert a column with a heading beside the table first.';
  // the rows the subtotals add (one for each group and the Grand Total, less the old ones a
  // replace takes away), counted before anything moves: not when that pushes cells off the sheet,
  // as Excel refuses, with nothing changed
  let adding = 1, gone = 0, prev: string | null = null;
  for (let r = R.r1 + 1; r <= R.r2; r++) {
    if (isSubtotalRow(s, r, R)) { gone++; if (!o.replace) prev = null; continue; }
    const k = s.shownText(r, o.by);
    if (prev === null || k !== prev) adding++;
    prev = k;
  }
  if (adding - (o.replace ? gone : 0) > 0 && s.insertLosesData('row', R.r1 + 1, adding - (o.replace ? gone : 0))) return SHIFT_OFF_SHEET;
  // each data row's text in the By column, read before old subtotal rows go: the shown values are
  // worked out again only after the whole edit, so once rows are deleted they no longer line up
  // with the cells (#371); the rows left are these, in this order
  const kept: string[] = [];
  if (o.replace) for (let r = R.r1 + 1; r <= R.r2; r++) if (!isSubtotalRow(s, r, R)) kept.push(s.shownText(r, o.by));
  let T = o.replace ? removeSubtotals(s, R) : { ...R };
  const key = (r: number) => (o.replace ? kept[r - T.r1 - 1] ?? '' : s.shownText(r, o.by));
  const fnName = SUBTOTAL_FUNCTIONS.find(([, n]) => n === o.fn)?.[0] ?? 'Total';
  const label = (v: string) => (o.fn === 9 ? `${v} Total` : `${v} ${fnName}`);
  const deepest = maxOf([...s.rowLevels.entries()].filter(([r]) => r > T.r1 && r <= T.r2).map(([, v]) => v), 0);
  if (deepest + 2 > MAX_LEVEL) return 'The outline is seven levels deep already.';
  // groups of rows with the same value, top to bottom (existing subtotal rows end a group)
  const groups: [number, number][] = [];
  let start = -1;
  for (let r = T.r1 + 1; r <= T.r2 + 1; r++) {
    const end = r > T.r2 || isSubtotalRow(s, r, T) || (start >= 0 && key(r) !== key(start));
    if (start >= 0 && end) { groups.push([start, r - 1]); start = -1; }
    if (r <= T.r2 && !isSubtotalRow(s, r, T) && start < 0) start = r;
  }
  if (!groups.length) return 'There are no rows of data to add up.';
  const subtotalRow = (row: number, from: number, to: number, text: string) => {
    s.setInput(row, labelCol, text);
    s.patchStyle({ r1: row, c1: labelCol, r2: row, c2: labelCol }, { bold: true });
    for (const c of o.cols) {
      const col = colName(c);
      s.setInput(row, c, `=SUBTOTAL(${o.fn},${col}${from + 1}:${col}${to + 1})`);
      s.setCell(row, c, { ...s.cell(row, c), subtotal: true });
      s.patchStyle({ r1: row, c1: c, r2: row, c2: c }, { bold: true });
    }
  };
  // every new row's place worked out first, and the rows put in in one pass: the total of each
  // group after it (before it when totals go above), and the Grand Total at the end (the start)
  const firstData = T.r1 + 1;
  const names = groups.map(([a]) => key(a));
  s.moveRows(RowMoves.insertAbove([...groups.map(([a, b]) => (o.above ? a : b + 1)), o.above ? firstData : T.r2 + 1]));
  T = { ...T, r2: T.r2 + groups.length + 1 };
  const grandRow = o.above ? firstData : T.r2;
  const from = o.above ? firstData + 1 : firstData, to = o.above ? T.r2 : T.r2 - 1;
  groups.forEach(([a, b], i) => {
    // the rows put in above this group: a total for each group before it, and with totals above, the Grand Total and its own
    const down = o.above ? i + 2 : i;
    const row = o.above ? a + down - 1 : b + down + 1;
    subtotalRow(row, a + down, b + down, label(names[i]));
    // the total sits at the level its rows were at, and they go one deeper
    s.setRowLevel(row, s.rowLevels.get(a + down) ?? 0);
    for (let r = a + down; r <= b + down; r++) s.setRowLevel(r, (s.rowLevels.get(r) ?? 0) + 1);
  });
  // the grand total, over everything (SUBTOTAL leaves the subtotals out)
  subtotalRow(grandRow, from, to, o.fn === 9 ? 'Grand Total' : `Grand ${fnName}`);
  for (let r = from; r <= to; r++) s.setRowLevel(r, (s.rowLevels.get(r) ?? 0) + 1);
  if (o.above !== !!s.outline?.summaryAbove) s.setOutline({ ...s.outline, summaryAbove: o.above || undefined });
  if (o.pageBreaks) {
    const rowBreaks = new Set(s.pageSetup?.rowBreaks ?? []);
    for (let r = T.r1 + 1; r < T.r2; r++) {
      if (r === grandRow || !isSubtotalRow(s, r, T)) continue;
      const next = o.above ? r : r + 1;
      if (next > T.r1 + 1 && next < (o.above ? T.r2 + 1 : grandRow)) rowBreaks.add(next);
    }
    s.setPageSetup({ ...s.pageSetup, rowBreaks: [...rowBreaks].sort((a, b) => a - b) });
  }
  tidyFolded(s, 'row');
  return T;
}
