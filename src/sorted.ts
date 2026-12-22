/** Whether a sorted list of numbers has one from `a` up to (not with) `b`: found by halving, not by going through the list each time. */
export function anyWithin(at: readonly number[], a: number, b: number): boolean {
  let lo = 0, hi = at.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] < a) lo = m + 1; else hi = m; }
  return lo < at.length && at[lo] < b;
}
