// What copied cells carry besides what is in them: their merged cells, conditional formatting and
// data validation. Paste gives them to the cells pasted on, as Excel does, in place of what those
// cells had (Paste Formatting the first two only).

import { pushAll } from '../io/min-max';
import type { CondFormat } from './conditional';
import { nameFormulaAt, transposeFormula } from './formula';
import { MAX_COLS, MAX_ROWS, rangeMinus, rangesOverlap, type Range } from './refs';
import { CONDITIONAL, VALIDATION, onRanges, readsAlike, ruleOutside, type Kind } from './rule-moves';
import type { Validation } from './validation';
import type { CellBlock, Sheet } from './workbook';

/** The merged cells and rules on a block of cells when it was copied (each rule whole, on all its own cells). */
export interface BlockExtras { sheet: Sheet; range: Range; merges: Range[]; conditional: CondFormat[]; validation: Validation[] }

/** Which of them a paste brings. */
export interface ExtraKinds { merges?: boolean; conditional?: boolean; validation?: boolean }

/** Where the block goes: `down` and `across` times over, turned with `transpose`, leaving out the rows `skip` names (one copied row over a filtered list). */
export interface PasteTo { row: number; col: number; down?: number; across?: number; transpose?: boolean; skip?: (row: number) => boolean }

/** The most pieces a rule, or the merged cells, are pasted in: a pattern of rows repeated down a whole column would take minutes to draw. */
export const MAX_PIECES = 10_000;

type Run = [from: number, to: number];

const within = (a: Range, b: Range): boolean => a.r1 >= b.r1 && a.r2 <= b.r2 && a.c1 >= b.c1 && a.c2 <= b.c2;

/** The cells of some blocks that are in none of the others. */
const outside = (list: Range[], others: Range[]): Range[] => others.reduce((left, o) => left.flatMap((r) => rangeMinus(r, o)), list);

/** The merged cells and rules of a block of a sheet. */
export function blockExtras(s: Sheet, range: Range): BlockExtras {
  const on = (x: { ranges: Range[] }) => x.ranges.some((r) => rangesOverlap(r, range));
  return { sheet: s, range, merges: s.merges.filter((m) => within(m, range)), conditional: s.condFormats.filter(on), validation: s.validations.filter(on) };
}

/** The lines of the pasted block (from its first) that came from lines `lo` to `hi` of the copied one, `count` lines long, `from` where each came from, repeated `times`. */
function runsOf(lo: number, hi: number, count: number, from: number[] | undefined, times: number): Run[] {
  const once: Run[] = [];
  if (!from) { if (lo < count && hi >= 0) once.push([Math.max(0, lo), Math.min(count - 1, hi)]); }
  else from.forEach((at, k) => {
    if (k >= count || at < lo || at > hi) return;
    const last = once[once.length - 1];
    if (last && last[1] === k - 1) last[1] = k; else once.push([k, k]);
  });
  if (times === 1 || !once.length) return once;
  if (once.length === 1 && once[0][0] === 0 && once[0][1] === count - 1) return [[0, count * times - 1]];
  const out: Run[] = [];
  for (let t = 0; t < times && out.length <= MAX_PIECES; t++) for (const [a, b] of once) out.push([a + t * count, b + t * count]);
  return out;
}

/** Runs of lines without those left out. */
function shownRuns(runs: Run[], out: (k: number) => boolean): Run[] {
  const kept: Run[] = [];
  for (const [a, b] of runs) {
    let start = -1;
    for (let k = a; k <= b + 1; k++) {
      const on = k <= b && !out(k);
      if (on && start < 0) start = k;
      if (!on && start >= 0) { kept.push([start, k - 1]); start = -1; }
    }
  }
  return kept;
}

/**
 * Give the cells pasted on what the copied ones had. Copied from the same sheet, a conditional
 * formatting rule goes on being one rule, on more cells. False when a rule or the merged cells came in too
 * many pieces, and were left out.
 */
export function pasteExtras(s: Sheet, x: BlockExtras, block: Pick<CellBlock, 'rows' | 'cols' | 'rowFrom' | 'colFrom'>, to: PasteTo, kinds: ExtraKinds): boolean {
  const own = x.sheet === s, R = x.range, turn = !!to.transpose, down = to.down ?? 1, across = to.across ?? 1;
  const edge = { r2: MAX_ROWS - 1, c2: MAX_COLS - 1 };
  let all = true;
  /** Where some of the copied cells are pasted (null: in too many pieces). */
  const place = (c: Range): Range[] | null => {
    if (!rangesOverlap(c, R)) return [];
    const rows = runsOf(c.r1 - R.r1, c.r2 - R.r1, block.rows, block.rowFrom, turn ? 1 : down), cols = runsOf(c.c1 - R.c1, c.c2 - R.c1, block.cols, block.colFrom, turn ? 1 : across);
    let r = turn ? cols : rows;
    if (to.skip) r = shownRuns(r, (k) => to.skip!(to.row + k));
    const k = turn ? rows : cols;
    if (r.length * k.length > MAX_PIECES) return null;
    return r.flatMap(([a, b]) => k.map(([p, q]) => ({ r1: to.row + a, c1: to.col + p, r2: Math.min(to.row + b, edge.r2), c2: Math.min(to.col + q, edge.c2) })))
      .filter((n) => n.r1 <= n.r2 && n.c1 <= n.c2);
  };
  const over = place(R) ?? [{ r1: to.row, c1: to.col, r2: Math.min(edge.r2, to.row + (turn ? block.cols : block.rows * down) - 1), c2: Math.min(edge.c2, to.col + (turn ? block.rows : block.cols * across) - 1) }];

  if (kinds.merges && block.rows * block.cols > 1) {
    const merges: Range[] = [];
    for (const m of x.merges) {
      const at = place(m);
      if (!at || merges.length + at.length > MAX_PIECES) { all = false; merges.length = 0; break; }
      // (as Merge itself: none in a table)
      pushAll(merges, at.filter((n) => (n.r1 !== n.r2 || n.c1 !== n.c2) && !s.tables.some((t) => rangesOverlap(t.range, n))));
    }
    const kept = s.merges.filter((m) => !over.some((r) => within(m, r)) && !merges.some((n) => rangesOverlap(n, m)));
    if (merges.length || kept.length !== s.merges.length) s.setMerges([...kept, ...merges]);
  }

  /** A sheet's rules once the copied ones are on the cells pasted on. */
  const rules = <T extends { id: number; ranges: Range[] }>(kind: Kind<T>, list: T[], copied: T[]): T[] => {
    const pasted = copied.flatMap((rule) => {
      const parts = rule.ranges.map(place);
      if (parts.some((p) => !p)) { all = false; return []; }
      const ranges = parts.flatMap((p) => p!);
      if (!ranges.length) return [];
      const was = kind.home(rule.ranges), now = kind.home(ranges);
      // (turned: the formula as the copied cell that goes first reads it, then turned with it)
      const first = { row: R.r1 + (block.rowFrom?.[now.col - to.col] ?? now.col - to.col), col: R.c1 + (block.colFrom?.[now.row - to.row] ?? now.row - to.row) };
      const moved = kind.map(rule, (f) => (turn ? transposeFormula(nameFormulaAt(f, first.row - was.row, first.col - was.col), first, now, true) : nameFormulaAt(f, now.row - was.row, now.col - was.col)));
      return [{ ...moved, ranges }];
    });
    const out: T[] = [];
    for (const rule of list) {
      const i = own ? pasted.findIndex((p) => p.id === rule.id) : -1;
      // (a validation rule is made again for new cells, as Paste Special ▸ Validation always did; a color scale or Top 10 goes over all its cells together)
      const more = i >= 0 && (kind.spreads || !outside(pasted[i].ranges, rule.ranges).length) ? pasted[i] : null;
      // the rule's cells that stay its own, then those it is pasted on
      const cut = more ? outside(over, more.ranges) : over;
      const kept = cut.reduce<T | null>((r, o) => r && ruleOutside(kind, r, o), rule);
      if (!more || !kept) { if (kept) out.push(kept); continue; }
      const fresh = outside(more.ranges, kept.ranges);
      const both = fresh.length ? onRanges(kind, kept, [...kept.ranges, ...fresh]) : kept;
      if (!readsAlike(kind, both, more)) { const bare = over.reduce<T | null>((r, o) => r && ruleOutside(kind, r, o), rule); if (bare) out.push(bare); continue; }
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
