// The numbers behind a histogram and a box and whisker chart, worked out as Excel 2016 works them
// out: bins of equal width from the smallest value (Scott's normal reference rule when no width
// is given), each holding the values above its start up to and including its end; quartiles by
// the exclusive or inclusive median (QUARTILE.EXC or QUARTILE.INC), whiskers out to the furthest
// points within 1.5 × the box's height, and the points beyond them as outliers.

import type { Bins, BoxOptions } from './chart';

export interface Histogram {
  /** Each bin's label: "[1, 3]", "(3, 5]", and "≤ 0" or "> 9" for the underflow and overflow bins. */
  labels: string[];
  counts: number[];
  /** The bin width used (worked out when none was given). */
  width: number;
  /** Set when the width asked for (or worked out) needed more than 1000 bins, so a wider one was used. */
  widened?: boolean;
}

const short = (v: number) => String(Number(v.toPrecision(6)));

/** `i` steps on from a number (in halves where the steps alone come to more than a number holds: from -1E308 to 1E308). */
export const stepped = (from: number, i: number, step: number): number => (Number.isFinite(i * step) ? from + i * step : (from / 2 + i * (step / 2)) * 2);

/** Put the numbers into bins. */
export function histogram(values: number[], bins: Bins = {}): Histogram {
  const xs = values.filter(Number.isFinite);
  if (!xs.length) return { labels: [], counts: [], width: 0 };
  const min = xs.reduce((a, b) => (b < a ? b : a), Infinity), max = xs.reduce((a, b) => (b > a ? b : a), -Infinity);
  const under = bins.underflow !== undefined && bins.underflow > min ? bins.underflow : undefined;
  // (an overflow value below the underflow one, or the same but for rounding, leaves nothing between them: every
  // number not in the underflow bin is then past the underflow value)
  const past = bins.overflow !== undefined && under !== undefined && bins.overflow - under <= 1e-9 * Math.max(Math.abs(under), Math.abs(bins.overflow)) ? under : bins.overflow;
  const over = past !== undefined && past < max ? past : undefined;
  const lo = under ?? min, hi = over ?? max;
  /** The span from lo to hi over a number (each end divided first: from -1E308 to 1E308 is more than a number holds). */
  const spanOver = (d: number) => (Number.isFinite(hi - lo) ? (hi - lo) / d : hi / d - lo / d);
  let width = bins.width && bins.width > 0 ? bins.width : 0;
  // (Excel's number of bins counts the overflow and underflow bins too: Microsoft Support, "Create a histogram", Number of bins)
  const ends = (under !== undefined ? 1 : 0) + (over !== undefined ? 1 : 0);
  const asked = !width && bins.count && bins.count > 0 ? Math.max(1, Math.round(bins.count) - ends) : Infinity;
  if (asked < Infinity) width = spanOver(asked);
  if (!width) {
    // (very large numbers are made smaller first, as their squares are more than a number holds)
    const most = Math.max(Math.abs(min), Math.abs(max)), unit = most > 1e150 ? most : 1;
    const mean = xs.reduce((a, b) => a + b / unit, 0) / xs.length;
    const sd = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b / unit - mean) ** 2, 0) / (xs.length - 1)) : 0;
    width = ((3.5 * sd) / Math.cbrt(xs.length)) * unit;
  }
  if (!(width > 0)) width = hi > lo ? hi - lo : 1;
  width = Math.min(width, Number.MAX_VALUE);
  // at most 1000 bins: a width that would need more (a far outlier stretching the range) is
  // widened so 1000 cover it all, rather than piling everything past the 1000th into the last;
  // the width used is returned, so the chart's Format pane shows it
  const MAX_BINS = 1000;
  const widened = spanOver(width) - 1e-9 > MAX_BINS;
  if (widened) width = spanOver(MAX_BINS);
  // (no bin between an underflow and an overflow value that leave nothing between them, or past an
  // underflow or overflow value that takes in every number)
  // (nor more than asked for, where one bin's width is more than a number holds)
  const n = hi < lo || (hi === lo && under !== undefined) ? 0 : Math.min(MAX_BINS, asked, Math.max(1, Math.ceil(spanOver(width) - 1e-9)));
  const counts = new Array<number>(n).fill(0);
  let below = 0, above = 0;
  for (const v of xs) {
    if (under !== undefined && v <= under) { below++; continue; }
    if (over !== undefined && v > over) { above++; continue; }
    const k = Math.min(n - 1, Math.max(0, Math.ceil((Number.isFinite(v - lo) ? (v - lo) / width : v / width - lo / width) - 1e-9) - 1));
    counts[k]++;
  }
  // (the last bin before an overflow bin ends at the overflow value: what is past it is in that bin)
  const labels = counts.map((_, k) => {
    const end = k === n - 1 && (over !== undefined || (n === asked && hi > lo)) ? hi : Math.min(Number.MAX_VALUE, stepped(lo, k + 1, width));
    return `${k === 0 && under === undefined ? '[' : '('}${short(stepped(lo, k, width))}, ${short(end)}]`;
  });
  if (under !== undefined) { labels.unshift(`≤ ${short(under)}`); counts.unshift(below); }
  if (over !== undefined) { labels.push(`> ${short(over)}`); counts.push(above); }
  return { labels, counts, width, ...(widened ? { widened } : {}) };
}

export interface BoxStats {
  q1: number; median: number; q3: number;
  /** The ends of the whiskers: the furthest points within 1.5 × the box's height. */
  lo: number; hi: number;
  mean: number;
  outliers: number[];
  /** The points within the whiskers. */
  inside: number[];
  n: number;
}

/** A quartile (p = 0.25, 0.5, 0.75) of numbers in order, as QUARTILE.EXC or QUARTILE.INC. */
export function quartile(sorted: number[], p: number, method: 'exclusive' | 'inclusive' = 'exclusive'): number {
  const n = sorted.length;
  if (!n) return NaN;
  let h = method === 'exclusive' ? (n + 1) * p - 1 : (n - 1) * p;
  h = Math.min(n - 1, Math.max(0, h));
  const i = Math.floor(h);
  return i + 1 < n ? sorted[i] + (h - i) * (sorted[i + 1] - sorted[i]) : sorted[i];
}

/** The box, whiskers and outliers of some numbers (null when there are none). */
export function boxStats(values: number[], opts: BoxOptions = {}): BoxStats | null {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return null;
  const m = opts.quartiles ?? 'exclusive';
  const q1 = quartile(xs, 0.25, m), median = quartile(xs, 0.5, m), q3 = quartile(xs, 0.75, m);
  const reach = 1.5 * (q3 - q1);
  // one pass splits the points (no search of the whisker list for each point)
  const inside: number[] = [], outliers: number[] = [];
  // (the slack for rounding is in step with the numbers: a fixed 1e-12 is bigger than nanomolar values)
  const slack = 1e-12 * Math.max(Math.abs(q1), Math.abs(q3), reach);
  for (const v of xs) (v >= q1 - reach - slack && v <= q3 + reach + slack ? inside : outliers).push(v);
  return {
    q1, median, q3,
    // (a whisker never ends inside the box: with every point inside it on one side, there is none on that side)
    lo: inside.length ? Math.min(q1, inside[0]) : q1,
    hi: inside.length ? Math.max(q3, inside[inside.length - 1]) : q3,
    mean: xs.reduce((a, b) => a + b, 0) / xs.length,
    outliers, inside, n: xs.length,
  };
}

/**
 * A box and whisker chart's boxes: one for each series in each category. The categories are the
 * different labels of the first series' labels column, in the order they first come (rows with
 * the same label make one box); with no labels there is one category.
 */
export function boxGroups(series: { cats: string[]; ys: number[] }[], hasLabels: boolean, opts: BoxOptions = {}): { cats: string[]; stats: (BoxStats | null)[][] } {
  const cats: string[] = [];
  const known = new Set<string>();
  if (hasLabels) for (const s of series) for (const c of s.cats) if (!known.has(c)) { known.add(c); cats.push(c); }
  if (!cats.length) cats.push('');
  // each series' rows put in their categories once (not a pass over every row for each category)
  const stats = series.map((s) => {
    if (!hasLabels) return cats.map(() => boxStats(s.ys, opts));
    const byCat = new Map<string, number[]>();
    s.ys.forEach((y, j) => {
      const c = s.cats[j];
      if (c === undefined) return;
      const list = byCat.get(c);
      if (list) list.push(y); else byCat.set(c, [y]);
    });
    return cats.map((c) => boxStats(byCat.get(c) ?? [], opts));
  });
  return { cats, stats };
}
