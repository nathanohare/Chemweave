// What copied cells carry besides what is in them: their merged cells, conditional formatting and
// data validation. Paste gives them to the cells pasted on, as Excel does, in place of what those
// cells had (Paste Formatting the first two only).

import { maxOf, minOf, pushAll } from '../io/min-max';
import type { CondFormat } from './conditional';
import { nameFormulaAt, transposeFormula } from './formula';
import { MAX_COLS, MAX_ROWS, colOf, keyOf, rangeMinus, rangesOverlap, rowOf, within, type Range } from './refs';
import { CONDITIONAL, VALIDATION, onRanges, readsAlike, type Kind } from './rule-moves';
import type { Validation } from './validation';
import type { CellBlock, Sheet } from './workbook';

/** The merged cells and rules on a block of cells when it was copied (each rule whole, on all its own cells). */
export interface BlockExtras {
  sheet: Sheet;
  range: Range;
  /** All the cells copied, of which `range` is the part in use (whole columns are read only that far). */
  full: Range;
  merges: Range[]; conditional: CondFormat[]; validation: Validation[];
}

/** Which of them a paste brings. */
export interface ExtraKinds { merges?: boolean; conditional?: boolean; validation?: boolean }

/** Where the block goes: `down` and `across` times over, turned with `transpose`, leaving out the rows `skip` names (one copied row over a filtered list) and those above `from` (whole columns painted from a row down). */
export interface PasteTo { row: number; col: number; down?: number; across?: number; transpose?: boolean; skip?: (row: number) => boolean; from?: number; /** Told once when a merged cell put there has values under it. */ covers?: () => void; /** Told when a merged cell was not put there, because of a table. */ unmerged?: () => void }

/** The most pieces a rule, or the merged cells, are pasted in: a pattern of rows repeated down a whole column would keep the sheet busy. */
export const MAX_PIECES = 5_000;

type Run = [from: number, to: number];

/** The cells of some blocks that are in none of the others. */
const outside = (list: Range[], others: Range[]): Range[] => others.reduce((left, o) => (left.some((r) => rangesOverlap(r, o)) ? left.flatMap((r) => rangeMinus(r, o)) : left), list);

/** A rule taken off some cells (null when it was on no others). */
function ruleOff<T extends { ranges: Range[] }>(kind: Kind<T>, rule: T, off: Range[]): T | null {
  const ranges = outside(rule.ranges, off);
  return ranges === rule.ranges ? rule : ranges.length ? onRanges(kind, rule, ranges) : null;
}

/** The merged cells and rules of a block of a sheet (`full`: see BlockExtras; taken when it starts at the same cell). */
export function blockExtras(s: Sheet, range: Range, full: Range = range): BlockExtras {
  if (full.r1 !== range.r1 || full.c1 !== range.c1) full = range;
  const on = (x: { ranges: Range[] }) => x.ranges.some((r) => rangesOverlap(r, full));
  return { sheet: s, range, full, merges: s.merges.filter((m) => within(m, full)), conditional: s.condFormats.filter(on), validation: s.validations.filter(on) };
}

/** The lines of the pasted block (from its first) that came from lines `lo` to `hi` of the copied one, `count` lines long, `from` where each came from, repeated `times` (`apart`: the repeats of a run over all of them not joined). `used`: how many lines were read, those after them following on. */
function runsOf(lo: number, hi: number, count: number, from: number[] | undefined, times: number, used: number, apart: boolean): Run[] {
  const once: Run[] = [];
  if (!from) { if (lo < count && hi >= 0) once.push([Math.max(0, lo), Math.min(count - 1, hi)]); }
  else from.forEach((at, k) => {
    if (k >= count || at < lo || at > hi) return;
    const last = once[once.length - 1];
    if (last && last[1] === k - 1) last[1] = k; else once.push([k, k]);
  });
  if (times === 1) {
    if (hi >= used) {
      const a = Math.max(lo, used) - used + count, b = hi - used + count, last = once[once.length - 1];
      if (last && last[1] === a - 1) last[1] = b; else once.push([a, b]);
    }
    return once;
  }
  if (!once.length) return once;
  if (!apart && once.length === 1 && once[0][0] === 0 && once[0][1] === count - 1) return [[0, count * times - 1]];
  const out: Run[] = [];
  for (let t = 0; t < times && out.length <= MAX_PIECES; t++) for (const [a, b] of once) out.push([a + t * count, b + t * count]);
  return out;
}

/** Runs of lines without those left out. */
function shownRuns(runs: Run[], out: (k: number) => boolean): Run[] {
  const kept: Run[] = [];
  for (const [a, b] of runs) {
    let start = -1;
    // (no more than can be pasted)
    for (let k = a; k <= b + 1 && kept.length <= MAX_PIECES; k++) {
      const on = k <= b && !out(k);
      if (on && start < 0) start = k;
      if (!on && start >= 0) { kept.push([start, k - 1]); start = -1; }
    }
  }
  return kept;
}

/** Whether a property column works out some of a merged cell's cells in column `c`, other than its first cell. */
function hasOwn(s: Sheet, n: Range, c: number): boolean {
  for (let r = c === n.c1 ? n.r1 + 1 : n.r1, end = Math.min(n.r2, s.lastDataRow); r <= end; r++) if (s.defAt(r, c)) return true;
  return false;
}

/** Whether some of a sheet's merged cells (`put`) have something under them besides their first cell's value. */
function coversValues(s: Sheet, put: readonly Range[]): boolean {
  const ours = new Set(put.map((n) => keyOf(n.r1, n.c1)));
  const all: Range = { r1: minOf(put.map((n) => n.r1)), c1: minOf(put.map((n) => n.c1)), r2: maxOf(put.map((n) => n.r2)), c2: maxOf(put.map((n) => n.c2)) };
  // (a property column works out a value in each of its rows with nothing typed in it)
  const columns = [...s.colDefs.keys()];
  if (put.some((n) => columns.some((c) => c >= n.c1 && c <= n.c2 && hasOwn(s, n, c)))) return true;
  return s.keysIn(all).some((k) => {
    const c = s.cells.get(k);
    // (a lone apostrophe is an empty cell typed as text)
    if (!((c?.input && c.input !== "'") || c?.structure || c?.rich)) return false;
    const m = s.mergeAt(rowOf(k), colOf(k)), corner = m && keyOf(m.r1, m.c1);
    return corner !== null && corner !== k && ours.has(corner);
  });
}

/**
 * Give the cells pasted on what the copied ones had. Copied from the same sheet, a conditional
 * formatting rule goes on being one rule, on more cells. False when the rules or the merged cells would be in
 * too many pieces: then none of that kind is pasted, and those there stay.
 */
export function pasteExtras(s: Sheet, x: BlockExtras, block: Pick<CellBlock, 'rows' | 'cols' | 'rowFrom' | 'colFrom'>, to: PasteTo, kinds: ExtraKinds): boolean {
  const own = x.sheet === s, R = x.range, turn = !!to.transpose, down = to.down ?? 1, across = to.across ?? 1;
  const edge = { r2: MAX_ROWS - 1, c2: MAX_COLS - 1 };
  let all = true;
  // (whole columns or rows go on past those read only where they are pasted from the sheet's first row or column, so that each row
  // stays its own: columns pasted lower down are only the cells read, and the rules below those stay)
  const starts = turn ? { row: to.col, col: to.row } : { row: to.row, col: to.col };
  const whole: Range = {
    ...x.full,
    ...(x.full.r2 >= edge.r2 && R.r1 === 0 && starts.row !== 0 ? { r2: R.r2 } : {}),
    ...(x.full.c2 >= edge.c2 && R.c1 === 0 && starts.col !== 0 ? { c2: R.c2 } : {}),
  };
  /** Where some of the copied cells are pasted (null: in too many pieces). `merge`: a merged block, each repeat its own. */
  const place = (c: Range, merge = false): Range[] | null => {
    // (merged cells reaching past those read, into an empty column, go along once)
    // (whole columns pasted lower down too, a merged block that starts among the cells read: it can be taller than them)
    const F = !merge ? whole : down > 1 || across > 1 ? R : rangesOverlap(c, R) ? x.full : whole;
    if (merge ? !within(c, F) : !rangesOverlap(c, F)) return [];
    const rows = runsOf(c.r1 - R.r1, Math.min(c.r2, F.r2) - R.r1, block.rows, block.rowFrom, turn ? 1 : down, R.r2 - R.r1 + 1, merge);
    const cols = runsOf(c.c1 - R.c1, Math.min(c.c2, F.c2) - R.c1, block.cols, block.colFrom, turn ? 1 : across, R.c2 - R.c1 + 1, merge);
    let r = turn ? cols : rows;
    if (to.skip) r = shownRuns(r, (k) => to.skip!(to.row + k));
    const k = turn ? rows : cols;
    if (r.length * k.length > MAX_PIECES) return null;
    return r.flatMap(([a, b]) => k.map(([p, q]) => ({ r1: to.row + a, c1: to.col + p, r2: Math.min(to.row + b, edge.r2), c2: Math.min(to.col + q, edge.c2) })))
      .filter((n) => n.r1 <= n.r2 && n.c1 <= n.c2 && !(merge && n.r1 < (to.from ?? 0)))
      .flatMap((n) => (n.r1 >= (to.from ?? 0) ? [n] : n.r2 >= to.from! ? [{ ...n, r1: to.from! }] : []));
  };
  const over = place(whole), used = place(R);
  if (!over || !used) {
    const inWay: Range = { r1: to.row, c1: to.col, r2: to.row + (turn ? block.cols : block.rows * down) - 1, c2: to.col + (turn ? block.rows : block.cols * across) - 1 };
    const any = (l: { ranges: Range[] }[]) => l.some((v) => v.ranges.some((r) => rangesOverlap(r, inWay)));
    return !(kinds.merges && (x.merges.length || any([{ ranges: s.merges }])) || kinds.conditional && (x.conditional.length || any(s.condFormats)) || kinds.validation && (x.validation.length || any(s.validations)));
  }

  // (whole columns are read as far as the cells in use, which can be one cell of a merged block)
  if (kinds.merges && (block.rows * block.cols > 1 || x.merges.length)) {
    let merges: Range[] | null = [];
    for (const m of x.merges) {
      const at = place(m, true);
      if (!at || merges.length + at.length > MAX_PIECES) { all = false; merges = null; break; }
      // (as Merge itself: none in a table)
      pushAll(merges, at.filter((n) => {
        if (n.r1 === n.r2 && n.c1 === n.c2) return false;
        const tabled = s.tables.some((t) => rangesOverlap(t.range, n));
        if (tabled) to.unmerged?.();
        return !tabled;
      }));
    }
    if (merges) {
      const put = merges, kept = s.merges.filter((m) => !used.some((r) => within(m, r)) && !put.some((n) => rangesOverlap(n, m)));
      if (put.length || kept.length !== s.merges.length) s.setMerges([...kept, ...put]);
      // (as in Excel, what is under them stays, and formulas go on counting it: unlike Merge)
      if (to.covers && put.length && coversValues(s, put)) to.covers();
    }
  }

  /** A sheet's rules once the copied ones are on the cells pasted on. */
  const rules = <T extends { id: number; ranges: Range[] }>(kind: Kind<T>, list: T[], copied: T[]): T[] => {
    let fits = true;
    const pasted = copied.flatMap((rule) => {
      const ranges: Range[] = [];
      let pieces = 0;
      for (const r of rule.ranges) {
        // (a block repeated: the pieces of all a rule's ranges count, not only each one's)
        const at = fits ? place(r) : null;
        if (!at || (down * across > 1 && (pieces += at.length) > MAX_PIECES)) { fits = false; return []; }
        pushAll(ranges, at);
      }
      if (!ranges.length) return [];
      const was = kind.home(rule.ranges), now = kind.home(ranges);
      // (turned: the formula as the copied cell that goes first reads it, then turned with it)
      const first = { row: R.r1 + (block.rowFrom?.[now.col - to.col] ?? now.col - to.col), col: R.c1 + (block.colFrom?.[now.row - to.row] ?? now.row - to.row) };
      const moved = kind.map(rule, (f) => (turn ? transposeFormula(nameFormulaAt(f, first.row - was.row, first.col - was.col), first, now, true) : nameFormulaAt(f, now.row - was.row, now.col - was.col)));
      return [{ ...moved, ranges }];
    });
    if (!fits) { all = false; return list; }
    const out: T[] = [];
    for (const rule of list) {
      const i = own ? pasted.findIndex((p) => p.id === rule.id) : -1;
      // (a validation rule is made again for new cells, as Paste Special ▸ Validation always did; a color scale or Top 10 goes over all its cells together)
      const more = i >= 0 && (kind.spreads || !outside(pasted[i].ranges, rule.ranges).length) ? pasted[i] : null;
      // the rule's cells that stay its own, then those it is pasted on
      const kept = ruleOff(kind, rule, more ? outside(over, more.ranges) : over);
      /** The copy as a rule of its own, right after the one copied, so rules keep their order. */
      const apart = () => { if (i >= 0) out.push(kind.fresh(pasted.splice(i, 1)[0])); };
      if (!more || !kept) { if (kept) out.push(kept); apart(); continue; }
      const fresh = outside(more.ranges, kept.ranges);
      const both = fresh.length ? onRanges(kind, kept, [...kept.ranges, ...fresh]) : kept;
      if (!readsAlike(kind, both, more)) { const bare = ruleOff(kind, rule, over); if (bare) out.push(bare); apart(); continue; }
      out.push(both);
      pasted.splice(i, 1);
    }
    return [...out, ...pasted.map((p) => kind.fresh(p))];
  };
  const changed = <T>(a: T[], b: T[]) => a.length !== b.length || a.some((v, i) => v !== b[i]);
  if (kinds.conditional && (x.conditional.length || s.condFormats.length)) {
    const next = rules(CONDITIONAL, s.condFormats, x.conditional);
    if (changed(next, s.condFormats)) s.setCondFormats(next);
  }
  if (kinds.validation && (x.validation.length || s.validations.length)) {
    const next = rules(VALIDATION, s.validations, x.validation);
    if (changed(next, s.validations)) s.setValidations(next);
  }
  return all;
}
