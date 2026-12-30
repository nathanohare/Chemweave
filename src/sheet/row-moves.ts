// Rows put in (or taken out) at many places of a sheet at once: where each row, block of rows and
// reference goes when all of them move in one pass. Subtotal puts a row under every group, and one
// insert for each group would move the cells below, and rewrite every formula, once a group.

import { MAX_ROWS } from './refs';
import { mapRefs, type RefToken } from './formula';

export class RowMoves {
  private constructor(
    /** The rows a new row goes in above (a row twice: two go in there), or the rows taken out, in order. */
    private readonly at: number[],
    readonly inserting: boolean,
  ) {}

  /** A new row above each of these rows, as they are numbered before anything moves. */
  static insertAbove(rows: number[]): RowMoves { return new RowMoves([...rows].sort((a, b) => a - b), true); }
  /** These rows taken out, as they are numbered before anything moves. */
  static remove(rows: number[]): RowMoves { return new RowMoves([...new Set(rows)].sort((a, b) => a - b), false); }

  /** How many of the places are at or above row i (`below`: above it only). */
  private upTo(i: number, below = false): number {
    let lo = 0, hi = this.at.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (below ? this.at[mid] < i : this.at[mid] <= i) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** Where a row goes; null when it is taken out, or pushed past the sheet's last row. */
  row(i: number): number | null {
    const n = this.upTo(i);
    if (!this.inserting) return n && this.at[n - 1] === i ? null : i - n;
    return i + n >= MAX_ROWS ? null : i + n;
  }

  /** Where something that sits at a row goes (a chart, a picture): kept on the sheet, and when its row is taken out, at the row that comes up. */
  corner(i: number): number {
    return this.inserting ? Math.min(i + this.upTo(i), MAX_ROWS - 1) : i - this.upTo(i, true);
  }

  /** Where a block of rows goes: it grows with rows put in inside it and shrinks with rows taken out; null when none of it is left. */
  span(lo: number, hi: number): [number, number] | null {
    const a = this.inserting ? lo + this.upTo(lo) : lo - this.upTo(lo, true);
    const b = this.inserting ? Math.min(hi + this.upTo(hi), MAX_ROWS - 1) : hi - this.upTo(hi);
    return a >= MAX_ROWS || b < a ? null : [a, b];
  }

  /** The same moves as single inserts or deletes, bottom to top, for what is moved a step at a time. */
  steps(): { at: number; count: number }[] {
    const out: { at: number; count: number }[] = [];
    for (let i = this.at.length - 1; i >= 0; i--) {
      const last = out[out.length - 1];
      if (this.inserting) { if (last?.at === this.at[i]) last.count++; else out.push({ at: this.at[i], count: 1 }); }
      else if (last && last.at === this.at[i] + 1) { last.at--; last.count--; } else out.push({ at: this.at[i], count: -1 });
    }
    return out;
  }

  /** A formula on sheet `home` kept pointing at the same cells of `sheet` (as adjustFormula does for one insert or delete). */
  formula(text: string, home: string, sheet: string): string {
    return mapRefs(text, (r) => this.ref(r, home, sheet));
  }

  /** One reference of a formula on sheet `home`, the same way. */
  ref(r: RefToken, home: string, sheet: string): RefToken {
    if (r.broken || r.kind === 'cols' || (r.sheet ?? home).toLowerCase() !== sheet.toLowerCase()) return r;
    if (!r.b) {
      const row = this.row(r.a.row);
      return row === null ? { ...r, broken: true } : { ...r, a: { ...r.a, row } };
    }
    // (a block typed backwards, A10:A5, is the same block put in order; each row number keeps its place's $)
    const s = this.span(Math.min(r.a.row, r.b.row), Math.max(r.a.row, r.b.row));
    return s ? { ...r, a: { ...r.a, row: s[0] }, b: { ...r.b, row: s[1] } } : { ...r, broken: true };
  }

  /** From a row taken out, the next one that way (`step`) that isn't: past the whole run it is in at once. */
  past(i: number, step: 1 | -1): number {
    const n = this.upTo(i) - 1;
    if (this.inserting || n < 0 || this.at[n] !== i) return i + step;
    // (in a run, each row is as many past the first as its place is)
    const inRun = (k: number) => this.at[k] - k === i - n;
    let lo = n, hi = step > 0 ? this.at.length - 1 : 0;
    while (lo !== hi) { // bounded: what is left is halved each time
      const mid = step > 0 ? (lo + hi + 1) >> 1 : (lo + hi) >> 1;
      if (inRun(mid)) lo = mid; else hi = mid - step;
    }
    return this.at[lo] + step;
  }

  /** The rows from which on what is there moves another way than what is above. */
  cuts(): number[] { return [...new Set(this.inserting ? this.at : this.at.flatMap((r) => [r, r + 1]))]; }
}
