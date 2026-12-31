// The statistics behind the sheet's statistical functions: the normal and Student's t
// distributions (and their inverses), percentiles, and least-squares fits with Excel's LINEST
// layout. Worked to full double precision, so results agree with Excel's to the digits it shows.

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** ln Γ(x) for x > 0 (Lanczos). */
export function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGamma(1 - x);
  x -= 1;
  let a = LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** What Stirling's formula leaves out of ln Γ(x), for x of 10 or more (Abramowitz & Stegun 6.1.41). */
const stirlingRest = (x: number): number => {
  const q = 1 / (x * x);
  return (1 / 12 - q * (1 / 360 - q * (1 / 1260 - q * (1 / 1680 - q * (1 / 1188 - (q * 691) / 360360))))) / x;
};

/** ln(1 + u) − u, exact for a small u too. */
function log1pLess(u: number): number {
  if (Math.abs(u) > 0.1) return Math.log1p(u) - u;
  let sum = 0, power = -u;
  for (let k = 2; k < 40; k++) { power *= -u; sum -= power / k; }
  return sum;
}

/**
 * x^a y^b / B(a, b), with y = 1 − x given for itself. The logarithms of Γ of a million and more are far larger than
 * what they come to together, so for large a or b that is worked out as such, not as their difference.
 */
function betaFront(x: number, y: number, a: number, b: number): number {
  if (x <= 0 || y <= 0) return 0;
  if (a < b) return betaFront(y, x, b, a);
  const n = a + b, logs = () => a * (x > 0.5 ? Math.log1p(-y) : Math.log(x)) + b * (y > 0.5 ? Math.log1p(-x) : Math.log(y));
  if (a < 10) return Math.exp(lnGamma(n) - lnGamma(a) - lnGamma(b) + logs());
  const rest = stirlingRest(a) - stirlingRest(n);
  if (b < 10) return Math.exp(logs() - lnGamma(b) - rest - b + b * Math.log(n) - (a - 0.5) * Math.log1p(-b / n));
  return Math.sqrt(((a / n) * b) / (2 * Math.PI)) * Math.exp(belowTop(x, y, a, b).power - rest - stirlingRest(b));
}

/** How far x is past the top of the curve x^a y^b, a/(a + b), as `off` = (a + b)x − a, and the logarithm of the curve there over its top; a is no less than b. */
function belowTop(x: number, y: number, a: number, b: number): { off: number; power: number } {
  // (from the smaller of x and y, which has more digits: of an x all but 1 the rest is lost, and a can be 10^12 times it)
  const n = a + b, off = x > 0.5 ? b - y * n : x * n - a;
  // (far from there the logarithms as they are: 1 − off/b has no digits left for an x next to 0)
  if (Math.abs(off) > 0.1 * b) return { off, power: a * (Math.abs(off) > 0.1 * a ? Math.log((x * n) / a) : Math.log1p(off / a)) + b * Math.log((y * n) / b) };
  return { off, power: a * log1pLess(off / a) + b * log1pLess(-off / b) };
}

/**
 * The continued fraction of the incomplete beta function, I_x(a, b) over x^a y^b / B(a, b), for x up to about a/(a + b): the form of
 * Didonato and Morris (ACM Transactions on Mathematical Software 1992, 18, 360, equation 9), which takes 1 − x as given, so
 * nothing is lost where x is all but 1. NaN where it takes too many steps.
 */
function betaFraction(a: number, b: number, x: number, y: number): number {
  // (with both past this it is never done in the steps allowed: not begun, as finding an F value asks many times)
  if (Math.min(a, b) > 1e17) return NaN;
  const c = 1 + (a > b ? (a + b) * y - b : a - (a + b) * x), c0 = b / a, c1 = 1 + 1 / a;
  let p = 1, s = a + 1, an = 0, bn = 1, a1 = 1, b1 = c / c1, r = c1 / c;
  // (large a and b take more steps: about their square root, some times over)
  const most = Math.min(3e6, 1000 + 20 * Math.sqrt(Math.max(a, b)));
  for (let n = 1; n <= most; n++) {
    const t = n / a, w = n * (b - n) * x, e = a / s;
    const alpha = p * (p + c0) * e * e * w * x, beta = n + w / s + ((1 + t) / (c1 + t + t)) * (c + n * (1 + y));
    p = 1 + t;
    s += 2;
    [an, a1] = [a1, alpha * an + beta * a1];
    [bn, b1] = [b1, alpha * bn + beta * b1];
    const was = r;
    r = a1 / b1;
    if (Math.abs(r - was) <= 1e-16 * r) return r;
    an /= b1; bn /= b1; a1 = r; b1 = 1;
  }
  return NaN;
}

/** The regularised incomplete beta function I_x(a, b). */
export function betaInc(x: number, a: number, b: number, /** 1 − x, where it is known better than x says (x all but 1). */ y = 1 - x): number {
  if (x <= 0) return 0;
  if (y <= 0) return 1;
  const front = betaFront(x, y, a, b), low = x > 0.5 ? y >= b / (a + b) : x <= a / (a + b);
  const tail = front && front * (low ? betaFraction(a, b, x, y) : betaFraction(b, a, y, x));
  if (Number.isNaN(tail)) {
    // (a and b of 10^17 and more: the normal distribution, by the square root of how far below its top the curve is, Temme's leading term, DLMF 8.18(ii))
    const { off, power } = a < b ? belowTop(y, x, b, a) : belowTop(x, y, a, b);
    return normCdf((off > 0 === a < b ? -1 : 1) * Math.sqrt(-2 * Math.min(0, power)));
  }
  return low ? Math.min(1, tail) : Math.max(0, 1 - tail);
}

/** Degrees of freedom past which no answer changes: with more, the numbers on the way to one are too large to hold. */
const most = (df: number): number => Math.min(df, 2 ** 332); // (about 10^100; a power of two, so a ratio to it loses no digit)

/** Student's t: the chance of a value at or below t, with df degrees of freedom (df need not be whole). */
export function tCdf(t: number, df: number): number {
  const tail = tTail(t, df);
  return t > 0 ? 1 - tail : tail;
}

/** The chance of a value above |t| (one tail), kept exact far out in the tail. */
export function tTail(t: number, df: number): number {
  df = most(df);
  const q = (t * t) / df;
  return 0.5 * betaInc(1 / (1 + q), df / 2, 0.5, q === Infinity ? 1 : q / (1 + q));
}

/** Student's t density. */
export function tPdf(t: number, df: number): number {
  df = most(df);
  // (as flat as can be told next to 0)
  const at = Math.max(Math.abs(t), 1e-8), q = (at * at) / df;
  return q === Infinity ? 0 : betaFront(1 / (1 + q), q / (1 + q), df / 2, 0.5) / at;
}

/** The t with a chance p of a value at or below it (left tail), 0 < p < 1. */
export function tInv(p: number, df: number): number {
  if (p === 0.5) return 0;
  if (p > 0.5) return -tInv(1 - p, df);
  if (df === 1) return -1 / Math.tan(Math.PI * p);
  if (df === 2) return (2 * p - 1) / Math.sqrt(2 * p * (1 - p));
  // p < 0.5: t is negative; bracket it, then bisect and polish with Newton steps
  let lo = -1, hi = 0;
  while (tCdf(lo, df) > p) { hi = lo; lo *= 2; if (lo < -1e150) break; }
  let t = (lo + hi) / 2;
  for (let i = 0; i < 200; i++) {
    const f = tCdf(t, df) - p;
    if (f > 0) hi = t; else lo = t;
    const step = f / tPdf(t, df);
    let next = t - step;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - t) <= 1e-15 * Math.max(1, Math.abs(t))) { t = next; break; }
    t = next;
  }
  return t;
}

/** The F distribution: the chance of a value above f (the right tail), with d1 and d2 degrees of freedom. */
export function fTail(f: number, d1: number, d2: number): number {
  if (f <= 0) return 1;
  d1 = most(d1); d2 = most(d2);
  // the right tail as I_x(d2/2, d1/2) with x = d2 / (d2 + d1 f), exact far out
  const q = (d1 / d2) * f;
  return betaInc(1 / (1 + q), d2 / 2, d1 / 2, q === Infinity ? 1 : q / (1 + q));
}

/** The F distribution: the chance of a value at or below f. */
export function fCdf(f: number, d1: number, d2: number): number {
  if (f <= 0) return 0;
  d1 = most(d1); d2 = most(d2);
  const all = d1 * f + d2;
  return all === Infinity ? 1 - fTail(f, d1, d2) : betaInc((d1 * f) / all, d1 / 2, d2 / 2, d2 / all);
}

/** The F density. */
export function fPdf(f: number, d1: number, d2: number): number {
  if (f < 0) return 0;
  if (f === 0) return d1 < 2 ? Infinity : d1 === 2 ? 1 : 0;
  // (beside one far smaller; with both so large the density grows with them)
  if (Math.min(d1, d2) < 1e60) { d1 = most(d1); d2 = most(d2); }
  // (chi-square's with d2 without end, where the ratio below is too small to hold)
  if (d1 < 1000 && d2 >= 1e30) return chiPdf(d1 * f, d1) * d1;
  // (next to 0 it goes as a power of f, d1/2 − 1: from a place where the curve is not too small to hold)
  const near = 2 ** -60 / (d1 * (1 + d1 / d2));
  if (f < near && near > 0) return fPdf(near, d1, d2) * Math.pow(f / near, d1 / 2 - 1);
  // (by their ratio: their sum can be too large to hold)
  const q = (d1 / d2) * f;
  return q === Infinity ? 0 : betaFront(q / (1 + q), 1 / (1 + q), d1 / 2, d2 / 2) / f;
}

/** The f with a chance p of a value above it (the right tail), 0 < p < 1. */
export function fInvTail(p: number, d1: number, d2: number): number {
  let lo = 0, hi = 1;
  while (fTail(hi, d1, d2) > p) { lo = hi; hi *= 2; if (hi > 1e300) return Infinity; }
  // Newton steps between the two, halving where one would leave them: each look costs a million steps with very many degrees of freedom
  let f = (lo + hi) / 2;
  for (let i = 0; i < 300; i++) {
    const over = fTail(f, d1, d2) - p;
    if (over > 0) lo = f; else hi = f;
    if (over === 0 || hi - lo <= 1e-15 * hi) break;
    // (by the logarithm of the chance where it is small: it falls about evenly there, and far out a plain step gets only a little nearer. Halving after
    // 40 of them, as a chance next to 1 or 0 has too few digits to step by)
    const tail = over + p;
    let next = i < 40 ? f + (tail < 0.5 && tail > 0 ? tail * Math.log(tail / p) : over) / fPdf(f, d1, d2) : NaN;
    const small = Math.abs(next - f) <= 1e-15 * f;
    if (!small && !(next > lo && next < hi)) next = (lo + hi) / 2;
    f = next;
    if (small) break;
  }
  return f;
}

/** The regularised lower incomplete gamma function P(a, x). */
function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  const lead = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let sum = 1 / a, term = sum;
    // (a large a takes more terms: about its square root, some times over)
    for (let n = 1, most = 1000 + 20 * Math.sqrt(a); n < most; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-17) break;
    }
    return sum * lead;
  }
  return 1 - gammaQFraction(a, x) * lead;
}

function gammaQFraction(a: number, x: number): number {
  const TINY = 1e-300;
  let b = x + 1 - a, c = 1 / TINY, d = 1 / b, h = d;
  for (let i = 1, most = 1000 + 20 * Math.sqrt(a); i < most; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < TINY) d = TINY;
    c = b + an / c; if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  return h;
}

/** The chi-square distribution past this many degrees of freedom: from the normal one, as its series would take too long. */
const CHI_NORMAL = 1e6;
/** Wilson and Hilferty's cube root of a chi-square as a normal z (Proc. Natl. Acad. Sci. USA 1931, 17, 684). */
const chiZ = (x: number, df: number): number => (Math.cbrt(x / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));

/** The chi-square distribution: the chance of a value at or below x (the left tail). */
export function chiCdf(x: number, df: number): number {
  if (x <= 0) return 0;
  return df > CHI_NORMAL ? normCdf(chiZ(x, df)) : gammaP(df / 2, x / 2);
}

/** The chi-square distribution: the chance of a value above x (the right tail), kept exact far out in the tail. */
export function chiTail(x: number, df: number): number {
  if (x <= 0) return 1;
  if (df > CHI_NORMAL) return normTail(chiZ(x, df));
  const a = df / 2, h = x / 2;
  return h < a + 1 ? 1 - gammaP(a, h) : gammaQFraction(a, h) * Math.exp(-h + a * Math.log(h) - lnGamma(a));
}

/** The chi-square density. */
export function chiPdf(x: number, df: number): number {
  if (x < 0) return 0;
  if (x === 0) return df < 2 ? Infinity : df === 2 ? 0.5 : 0;
  if (x === Infinity) return 0;
  return Math.exp((df / 2 - 1) * Math.log(x) - x / 2 - (df / 2) * Math.LN2 - lnGamma(df / 2));
}

/** The chi-square with a chance p of a value at or below it (`right`: above it), 0 < p < 1. */
export function chiInv(p: number, df: number, right = false): number {
  // (from the nearer end, whose chance has all its digits)
  if (p > 0.5) return chiInv(1 - p, df, !right);
  /** Is x short of the value looked for? */
  const short = (x: number) => (right ? chiTail(x, df) > p : chiCdf(x, df) < p);
  let lo = 0, hi = df;
  // bounded: hi doubles, and no chance that a number holds is past a few thousand times the degrees of freedom
  while (short(hi) && hi < 1e300) { lo = hi; hi *= 2; }
  for (let i = 0; i < 1100; i++) {
    // (by ratio far below 1, where halving the distance would take long)
    const mid = lo > 0 && hi / lo > 4 ? Math.sqrt(lo) * Math.sqrt(hi) : lo === 0 && hi > 1e-300 ? hi / 16 : (lo + hi) / 2;
    if (short(mid)) lo = mid; else hi = mid;
    if (hi - lo <= 1e-15 * hi) break;
  }
  return (lo + hi) / 2;
}

/** erfc(x), accurate in the far tails too. */
export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  if (x < 0.5) return 1 - gammaP(0.5, x * x);
  return gammaQFraction(0.5, x * x) * Math.exp(-x * x - lnGamma(0.5) + 0.5 * Math.log(x * x));
}

/** The standard normal distribution: the chance of a value at or below z. */
export const normCdf = (z: number): number => 0.5 * erfc(-z / Math.SQRT2);

/** The chance of a value above z (the right tail), kept exact far out in the tail. */
export const normTail = (z: number): number => 0.5 * erfc(z / Math.SQRT2);

export const normPdf = (z: number): number => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

/** The z with a chance p of a value at or below it (Acklam's start, polished by Halley steps). */
export function normInv(p: number): number {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  let x: number;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - lo) {
    const q = p - 0.5, r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  for (let i = 0; i < 2; i++) {
    // the error measured on the side of the tail that keeps it exact
    const e = x < 0 ? 0.5 * erfc(-x / Math.SQRT2) - p : (1 - p) - 0.5 * erfc(x / Math.SQRT2);
    const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
    x -= u / (1 + (x * u) / 2);
  }
  return x;
}

/** The k-th percentile of sorted numbers by Excel's PERCENTILE.INC (exc false) or PERCENTILE.EXC (exc true); NaN when k is out of range. */
export function percentile(sorted: number[], k: number, exc: boolean): number {
  const n = sorted.length;
  if (!n) return NaN;
  let h: number;
  if (exc) {
    h = k * (n + 1) - 1;
    if (h < 0 || h > n - 1) return NaN;
  } else {
    if (k < 0 || k > 1) return NaN;
    h = k * (n - 1);
  }
  const i = Math.floor(h), f = h - i;
  return f === 0 || i + 1 >= n ? sorted[i] : sorted[i] + f * (sorted[i + 1] - sorted[i]);
}

/** A least-squares fit as Excel's LINEST lays it out: 1 row of coefficients, or 5 rows with the statistics. */
export interface Fit {
  /** Coefficients for each x, in the order the x columns were given. */
  coef: number[];
  intercept: number;
  /** Standard errors of each coefficient (same order), and of the intercept (NaN when it is fixed at 0). */
  se: number[];
  seIntercept: number;
  r2: number;
  sey: number;
  F: number;
  df: number;
  ssreg: number;
  ssresid: number;
}

/**
 * The mean of n values and how far each is from it, both taken from the first value on: a sum of values near 1E15
 * is not exact, and their mean can fall between the numbers that can be held there, but their differences are exact.
 */
export function centered(n: number, at: (i: number) => number): { mean: number; off: number[] } {
  if (!n) return { mean: 0, off: [] };
  const first = at(0), off = new Array<number>(n);
  let d = 0;
  for (let i = 0; i < n; i++) d += off[i] = at(i) - first;
  const m = d / n;
  for (let i = 0; i < n; i++) off[i] -= m;
  // (from -1E308 to 1E308, a difference is past the largest number where the mean isn't)
  if (!off.every(Number.isFinite)) { let mean = 0; for (let i = 0; i < n; i++) mean += at(i) / n; for (let i = 0; i < n; i++) off[i] = at(i) - mean; return { mean, off }; }
  return { mean: first + m, off };
}

/** The sum of the squares of how far each number is from their mean. */
export const devSq = (xs: number[]): number => centered(xs.length, (i) => xs[i]).off.reduce((s, d) => s + d * d, 0);

/** The step between neighboring numbers of a size. */
const ulp = (a: number): number => (a > 0 ? 2 ** (Math.floor(Math.log2(a)) - 52) : 0);

/**
 * Do values that spread this far, the largest of this size, differ by no more than rounding does? A few steps between
 * neighboring numbers of their size, or, for values that vary by less than a hundredth of their size, 1E-15 (1.0001 - 1
 * is not 0.0001 to better than that, nor 1.00000001 - 1 1E-8: rounding an operand near 1 leaves about 1E-16 whatever
 * the size of the result). Tiny values that vary by about their own size (0, 1E-16, 2E-16…) do differ, and so do ones
 * that vary a little round a large value (1E14 + 0, 1, 2…).
 */
const onlyRounding = (spread: number, big: number): boolean => spread <= 8 * ulp(big) || (spread <= 1e-15 && spread < big * 0.01);

/** How many of the values are different, rounding aside (whole numbers up to 2^53 are exact: 1E15 and 1E15 + 1 are two). */
export function distinctValues(xs: number[]): number {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const big = Math.max(Math.abs(sorted[0]), Math.abs(sorted[sorted.length - 1]));
  const whole = xs.every(Number.isSafeInteger);
  const same = (a: number, b: number) => a === b || (!whole && onlyRounding(Math.abs(b - a), big));
  let count = 0, last = NaN;
  for (const x of sorted) {
    if (same(last, x)) continue;
    last = x;
    count++;
  }
  return count;
}

/**
 * Least squares of y on the columns of xs (xs[i] holds the x values of observation i). With
 * `constant` false the line goes through the origin. A column that is a combination of the
 * others is dropped (its coefficient and error are 0), as Excel does. Null when there are too few
 * observations.
 */
export function leastSquares(y: number[], xs: number[][], constant: boolean): Fit | null {
  const n = y.length, k = xs[0]?.length ?? 0;
  const p = k + (constant ? 1 : 0);
  // centred data when there is a constant keeps the sums well conditioned
  const about = (at: (i: number) => number) => (constant ? centered(n, at) : { mean: 0, off: Array.from({ length: n }, (_, i) => at(i)) });
  const { mean: my, off: Y } = about((i) => y[i]);
  const cols = Array.from({ length: k }, (_, j) => about((i) => xs[i][j]));
  const mx = cols.map((c) => c.mean);
  const X = (j: number, i: number) => cols[j].off[i];
  // normal equations of the centred x's (the intercept follows from the means)
  const A: number[][] = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => { let s = 0; for (let i = 0; i < n; i++) s += X(a, i) * X(b, i); return s; }));
  const rhs = Array.from({ length: k }, (_, a) => { let s = 0; for (let i = 0; i < n; i++) s += X(a, i) * Y[i]; return s; });
  // (x too large for its sums of squares, 1E200 say: nothing can be told, and 0 would pass for an answer)
  const lost = A.some((row) => row.some((v) => !Number.isFinite(v)));
  // invert by Gauss-Jordan, dropping columns whose pivot vanishes (collinear x's)
  const inv: number[][] = A.map((row, a) => row.map((_, b) => (a === b ? 1 : 0)));
  const M = A.map((r) => [...r]);
  const dropped = new Array<boolean>(k).fill(false);
  // a column is collinear when what is left of it, once the columns before it are taken out, is
  // a vanishing part of its own sum of squares (judged against itself, not the largest column:
  // time in seconds beside its cube differ by 1e14 in scale and are still independent); and, with
  // an intercept, a column that doesn't vary is one: its values differ by no more than rounding
  // does (onlyRounding).
  const constantColumn = (j: number): boolean => {
    if (!constant) return false;
    return distinctValues(xs.map((row) => row[j])) < 2;
  };
  for (let c = 0; c < k; c++) {
    // (with x too large for its sums, no column can be told from another)
    if (lost) break;
    if (!(A[c][c] > 0) || constantColumn(c) || Math.abs(M[c][c]) <= 1e-12 * A[c][c]) { dropped[c] = true; continue; }
    const piv = M[c][c];
    for (let j = 0; j < k; j++) { M[c][j] /= piv; inv[c][j] /= piv; }
    for (let r = 0; r < k; r++) {
      if (r === c || M[r][c] === 0) continue;
      const f = M[r][c];
      for (let j = 0; j < k; j++) { M[r][j] -= f * M[c][j]; inv[r][j] -= f * inv[c][j]; }
    }
  }
  for (let c = 0; c < k; c++) if (dropped[c]) for (let j = 0; j < k; j++) { inv[c][j] = 0; inv[j][c] = 0; }
  const coef = Array.from({ length: k }, (_, a) => (lost ? NaN : dropped[a] ? 0 : inv[a].reduce((s, v, b) => s + v * rhs[b], 0)));
  const intercept = constant ? my - coef.reduce((s, m, j) => s + m * mx[j], 0) : 0;
  const used = p - dropped.filter(Boolean).length;
  const df = n - used;
  if (df < 0 || n === 0) return null;
  let ssresid = 0, sstot = 0;
  for (let i = 0; i < n; i++) {
    // (from the means, as the fit was made: far from zero, x near 1E15 say, the intercept and slope · x cancel and leave their rounding)
    let left = Y[i];
    for (let j = 0; j < k; j++) left -= coef[j] * X(j, i);
    ssresid += left ** 2;
    sstot += Y[i] ** 2;
  }
  const ssreg = sstot - ssresid;
  const s2 = df > 0 ? ssresid / df : NaN;
  const se = coef.map((_, a) => (lost ? NaN : dropped[a] ? 0 : Math.sqrt(s2 * inv[a][a])));
  let seIntercept = NaN;
  if (constant) {
    // var(b) = s²(1/n + mx' (X'X)⁻¹ mx)
    let q = 0;
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) q += mx[a] * inv[a][b] * mx[b];
    seIntercept = Math.sqrt(s2 * (1 / n + q));
  }
  const r2 = sstot === 0 ? NaN : ssreg / sstot;
  const regDf = used - (constant ? 1 : 0);
  const F = regDf > 0 && df > 0 && ssresid > 0 ? ssreg / regDf / s2 : NaN;
  return { coef, intercept, se, seIntercept, r2, sey: Math.sqrt(s2), F, df, ssreg, ssresid };
}
