// Statistical functions that go with the Analysis ToolPak's reports, as Excel has them: the F
// distribution and F-test, skewness and kurtosis, the mode, covariance, sums of squared
// differences (which moving-average and smoothing reports use for their standard errors) and
// percent rank.

import { Arg, FnDef, asBlock, numArg, numbers, omitted, offMean, pairs, scalar } from './args';
import { chiCdf, chiInv, chiPdf, chiTail, devSq, fCdf, fPdf, fTail, fInvTail } from './stats';
import { kurtOf, modeOf, skewOf } from './analysis-tools';
import { CellError, ERR, Value, isError, toBool } from './values';

/** Numbers from the arguments at these places (an error is returned as it is). */
function nums(args: Arg[], ...idx: number[]): number[] | CellError {
  const out: number[] = [];
  for (const i of idx) {
    const x = numArg(args, i);
    if (isError(x)) return x;
    out.push(x);
  }
  return out;
}

const dfs = (n: number[]): [number, number] | CellError => {
  const d1 = Math.trunc(n[1]), d2 = Math.trunc(n[2]);
  return d1 < 1 || d2 < 1 ? ERR.num('Degrees of freedom must be 1 or more') : [d1, d2];
};

const F_DIST_RT: FnDef = {
  min: 3, max: 3,
  fn: (args) => {
    const n = nums(args, 0, 1, 2);
    if (isError(n)) return n;
    const d = dfs(n);
    if (isError(d)) return d;
    if (n[0] < 0) return ERR.num('x must be 0 or more');
    return fTail(n[0], d[0], d[1]);
  },
};

const F_INV_RT: FnDef = {
  min: 3, max: 3,
  fn: (args) => {
    const n = nums(args, 0, 1, 2);
    if (isError(n)) return n;
    const d = dfs(n);
    if (isError(d)) return d;
    if (n[0] <= 0 || n[0] > 1) return ERR.num('Probability must be greater than 0 and at most 1');
    // (a chance next to 1 from the other tail of the reversed ratio, as F.INV: 1 less it has all its digits there)
    return n[0] === 1 ? 0 : n[0] > 0.5 ? 1 / fInvTail(1 - n[0], d[1], d[0]) : fInvTail(n[0], d[0], d[1]);
  },
};

/** Degrees of freedom of a chi-square, as Excel takes them (CHISQ.DIST: a whole number from 1 to 10^10). */
const chiDf = (x: number): number | CellError => (Math.trunc(x) < 1 || x > 1e10 ? ERR.num('Degrees of freedom must be from 1 to 10^10') : Math.trunc(x));

/** A chi-square function of a number and degrees of freedom. */
const chiFn = (work: (x: number, df: number) => number | CellError): FnDef => ({
  min: 2, max: 2,
  fn: (args) => {
    const n = nums(args, 0, 1);
    if (isError(n)) return n;
    const df = chiDf(n[1]);
    return isError(df) ? df : work(n[0], df);
  },
});

const CHISQ_DIST_RT = chiFn((x, df) => (x < 0 ? ERR.num('x must be 0 or more') : chiTail(x, df)));
const CHISQ_INV_RT = chiFn((p, df) => (p <= 0 || p > 1 ? ERR.num('Probability must be greater than 0 and at most 1') : p === 1 ? 0 : chiInv(p, df, true)));

/** CHISQ.TEST: the chance of counts at least as far from the expected ones, if the rows and columns are independent. */
const CHISQ_TEST: FnDef = {
  min: 2, max: 2,
  fn: (args) => {
    const p = pairs(args[0], args[1]);
    if (isError(p)) return p;
    const { h, w } = asBlock(args[0]);
    if (h * w < 2) return ERR.na('The ranges need more than one cell');
    if (!p.xs.length) return ERR.div0('No numbers');
    let sum = 0;
    for (let i = 0; i < p.xs.length; i++) {
      if (p.ys[i] === 0) return ERR.div0('An expected value is 0');
      if (p.ys[i] < 0) return ERR.num('An expected value is below 0');
      sum += p.ns[i] * ((p.xs[i] - p.ys[i]) ** 2 / p.ys[i]);
    }
    return chiTail(sum, h > 1 && w > 1 ? (h - 1) * (w - 1) : h * w - 1);
  },
};

const F_TEST: FnDef = {
  min: 2, max: 2,
  fn: (args) => {
    const a = numbers([args[0]]), b = numbers([args[1]]);
    if (isError(a)) return a;
    if (isError(b)) return b;
    if (a.length < 2 || b.length < 2) return ERR.div0('Each array needs at least two numbers');
    const v = (xs: number[]) => devSq(xs) / (xs.length - 1);
    const va = v(a), vb = v(b);
    if (va === 0 || vb === 0) return ERR.div0('A variance is 0');
    // (each tail worked out on its own: 1 minus the lower tail is 0 once F is large)
    const F = va / vb, d1 = a.length - 1, d2 = b.length - 1;
    return 2 * Math.min(fCdf(F, d1, d2), fTail(F, d1, d2));
  },
};

const ofNumbers = (f: (xs: number[]) => Value): FnDef => ({
  min: 1, max: 255,
  fn: (args) => { const xs = numbers(args); return isError(xs) ? xs : f(xs); },
});

const covariance = (sample: boolean): FnDef => ({
  min: 2, max: 2,
  fn: (args) => {
    const p = pairs(args[0], args[1]);
    if (isError(p)) return p;
    const n = p.n;
    if (n < (sample ? 2 : 1)) return ERR.div0('Needs more pairs of numbers');
    const X = offMean(p.xs, p.ns).off, Y = offMean(p.ys, p.ns).off;
    let s = 0;
    for (let i = 0; i < p.ns.length; i++) s += p.ns[i] * X[i] * Y[i];
    return s / (sample ? n - 1 : n);
  },
});

const sumPairs = (f: (x: number, y: number) => number): FnDef => ({
  min: 2, max: 2,
  fn: (args) => {
    const p = pairs(args[0], args[1]);
    if (isError(p)) return p;
    let s = 0;
    for (let i = 0; i < p.xs.length; i++) s += p.ns[i] * f(p.xs[i], p.ys[i]);
    return s;
  },
});

/**
 * PERCENTRANK.INC / .EXC: where x falls among the numbers, as a fraction, interpolated between
 * the numbers around it, and cut (not rounded) to `significance` digits (3 when left out).
 */
const percentRank = (exc: boolean): FnDef => ({
  min: 2, max: 3,
  fn: (args) => {
    const xs = numbers([args[0]]);
    if (isError(xs)) return xs;
    const x = numArg(args, 1);
    if (isError(x)) return x;
    const sig = omitted(args, 2) ? 3 : numArg(args, 2);
    if (isError(sig)) return sig;
    const digits = Math.trunc(sig);
    if (digits < 1) return ERR.num('Significance must be 1 or more');
    const s = [...xs].sort((a, b) => a - b), n = s.length;
    if (!n || x < s[0] || x > s[n - 1]) return ERR.na('x is outside the numbers');
    const rankAt = (v: number) => {
      // how many numbers are below v (the first place it would go)
      let lo = 0;
      while (lo < n && s[lo] < v) lo++;
      return lo;
    };
    const rankValue = (k: number) => (exc ? (k + 1) / (n + 1) : n > 1 ? k / (n - 1) : 1);
    let r: number;
    const i = rankAt(x);
    if (s[i] === x) r = rankValue(i);
    else {
      // between s[i − 1] and s[i], interpolating from the first occurrence of s[i − 1] as Excel does
      const lo = s[i - 1], hi = s[i];
      const r0 = rankValue(rankAt(lo)), r1 = rankValue(i);
      r = r0 + ((x - lo) / (hi - lo)) * (r1 - r0);
    }
    if (r === 0 || digits > 308) return r;
    const f = 10 ** digits;
    return Number.isFinite(r * f) ? Math.floor(r * f + 1e-9) / f : r;
  },
});

export const ANALYSIS_FUNCTIONS: Record<string, FnDef> = {
  'F.DIST': {
    min: 4, max: 4,
    fn: (args) => {
      const n = nums(args, 0, 1, 2);
      if (isError(n)) return n;
      const d = dfs(n);
      if (isError(d)) return d;
      const cum = toBool(scalar(args[3]));
      if (isError(cum)) return cum;
      if (n[0] < 0) return ERR.num('x must be 0 or more');
      return cum ? fCdf(n[0], d[0], d[1]) : fPdf(n[0], d[0], d[1]);
    },
  },
  'F.DIST.RT': F_DIST_RT,
  FDIST: F_DIST_RT,
  'F.INV': {
    min: 3, max: 3,
    fn: (args) => {
      const n = nums(args, 0, 1, 2);
      if (isError(n)) return n;
      const d = dfs(n);
      if (isError(d)) return d;
      if (n[0] < 0 || n[0] >= 1) return ERR.num('Probability must be at least 0 and less than 1');
      if (n[0] === 0) return 0;
      // (a small chance from the other tail of the reversed ratio, which 1 − p can't give: it is 1 below 1e-16)
      return n[0] < 0.5 ? 1 / fInvTail(n[0], d[1], d[0]) : fInvTail(1 - n[0], d[0], d[1]);
    },
  },
  'F.INV.RT': F_INV_RT,
  FINV: F_INV_RT,
  'CHISQ.DIST': {
    min: 3, max: 3,
    fn: (args) => {
      const n = nums(args, 0, 1);
      if (isError(n)) return n;
      const df = chiDf(n[1]);
      if (isError(df)) return df;
      const cum = toBool(scalar(args[2]));
      if (isError(cum)) return cum;
      if (n[0] < 0) return ERR.num('x must be 0 or more');
      const y = cum ? chiCdf(n[0], df) : chiPdf(n[0], df);
      return Number.isFinite(y) ? y : ERR.num('The density has no limit at 0');
    },
  },
  'CHISQ.DIST.RT': CHISQ_DIST_RT,
  CHIDIST: CHISQ_DIST_RT,
  'CHISQ.INV': chiFn((p, df) => (p < 0 || p >= 1 ? ERR.num('Probability must be at least 0 and less than 1') : p === 0 ? 0 : p > 0.5 ? chiInv(1 - p, df, true) : chiInv(p, df))),
  'CHISQ.INV.RT': CHISQ_INV_RT,
  CHIINV: CHISQ_INV_RT,
  'CHISQ.TEST': CHISQ_TEST,
  CHITEST: CHISQ_TEST,
  'F.TEST': F_TEST,
  FTEST: F_TEST,
  SKEW: ofNumbers(skewOf),
  KURT: ofNumbers(kurtOf),
  'MODE.SNGL': ofNumbers((xs) => (xs.length ? modeOf(xs) : ERR.na('No numbers'))),
  MODE: ofNumbers((xs) => (xs.length ? modeOf(xs) : ERR.na('No numbers'))),
  'COVARIANCE.P': covariance(false),
  COVAR: covariance(false),
  'COVARIANCE.S': covariance(true),
  SUMXMY2: sumPairs((x, y) => (x - y) ** 2),
  SUMX2MY2: sumPairs((x, y) => x * x - y * y),
  SUMX2PY2: sumPairs((x, y) => x * x + y * y),
  'PERCENTRANK.INC': percentRank(false),
  PERCENTRANK: percentRank(false),
  'PERCENTRANK.EXC': percentRank(true),
};
