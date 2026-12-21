// Blocks of typed cells kept while the sheets are worked out, so that thousands of formulas
// looking in one table (=VLOOKUP(A2,F$2:I$5000,3,FALSE) in every row) read its cells once
// rather than once each, and share the index made of them (block-index.ts).
//
// Only blocks whose values can't change while formulas are worked out are kept: no formula, no
// array spilled into them, no data table's results. The workbook forgets them all before typed
// values change, and those an array spills into when it does.

import { Range, inRange, rangesOverlap } from './refs';
import { ChemistryEngineError, type Value } from './values';

/** A block's values, and the first chemistry failure among its cells (which a formula reading it passes on). */
export interface KeptBlock {
  R: Range;
  rows: Value[][];
  failure?: ChemistryEngineError;
}

/** Smaller blocks than this are read again each time: that is as quick as looking them up. */
const SMALL = 64;
/** The most cells kept, so that many large blocks can't fill memory. */
const MAX_CELLS = 2_000_000;
/** The most blocks remembered as asked for once. */
const MAX_ASKED = 100_000;

const sizeOf = (R: Range): number => (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);
const nameOf = (R: Range): string => `${R.r1}:${R.c1}:${R.r2}:${R.c2}`;

export class BlockCache<S extends object> {
  private kept = new Map<S, Map<string, KeptBlock>>();
  private cells = 0;
  /** Blocks asked for once: a block is kept the second time, so ranges each used by one formula (A$2:A2, A$2:A3…) never are. */
  private asked = new Map<S, Set<string>>();
  private askedCount = 0;

  get(s: S, R: Range): KeptBlock | undefined {
    return sizeOf(R) < SMALL ? undefined : this.kept.get(s)?.get(nameOf(R));
  }

  /** Is a block being read worth keeping? (Asked once for each reading: true from the second.) */
  worthKeeping(s: S, R: Range): boolean {
    const size = sizeOf(R);
    if (size < SMALL || this.cells + size > MAX_CELLS) return false;
    let names = this.asked.get(s);
    if (!names) this.asked.set(s, (names = new Set()));
    const name = nameOf(R);
    if (names.has(name)) return true;
    if (this.askedCount >= MAX_ASKED) { this.asked.clear(); this.askedCount = 0; return false; }
    names.add(name);
    this.askedCount++;
    return false;
  }

  keep(s: S, R: Range, rows: Value[][]): void {
    let failure: ChemistryEngineError | undefined;
    for (const row of rows) for (const v of row) if (!failure && v instanceof ChemistryEngineError) failure = v;
    const b: KeptBlock = { R, rows, failure };
    let blocks = this.kept.get(s);
    if (!blocks) this.kept.set(s, (blocks = new Map()));
    blocks.set(nameOf(b.R), b);
    this.cells += sizeOf(b.R);
  }

  /** Forget every block. */
  clear(): void {
    this.kept.clear();
    this.cells = 0;
  }

  /** Forget the blocks holding any cell of R. */
  forget(s: S, R: Range): void {
    for (const [name, b] of this.kept.get(s) ?? []) if (rangesOverlap(b.R, R)) { this.kept.get(s)!.delete(name); this.cells -= sizeOf(b.R); }
  }

  /**
   * For values tried in some cells and then put back: the blocks that hold none of those cells
   * stay for the trial. The function returned brings back the blocks as they were before it.
   */
  trial(inputs: readonly { s: S; row: number; col: number }[]): () => void {
    const kept = this.kept, cells = this.cells;
    this.kept = new Map([...kept].map(([s, blocks]) => {
      const here = inputs.filter((i) => i.s === s);
      return [s, new Map([...blocks].filter(([, b]) => !here.some((i) => inRange(b.R, i.row, i.col))))] as const;
    }));
    return () => { this.kept = kept; this.cells = cells; };
  }
}

/** Does a list of rows in order hold one from r1 to r2? */
export function anyBetween(rows: readonly number[] | undefined, r1: number, r2: number): boolean {
  if (!rows) return false;
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid] < r1) lo = mid + 1; else hi = mid; }
  return lo < rows.length && rows[lo] <= r2;
}
