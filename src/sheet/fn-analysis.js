// Statistical functions that go with the Analysis ToolPak's reports, as Excel has them: the F
// distribution and F-test, skewness and kurtosis, the mode, covariance, sums of squared
// differences (which moving-average and smoothing reports use for their standard errors) and
// percent rank.
import { numArg, numbers, omitted, pairedValues, scalar } from './args';
import { fCdf, fPdf, fTail, fInvTail } from './stats';
import { kurtOf, modeOf, skewOf } from './analysis-tools';
import { ERR, isError, toBool } from './values';
/** Numbers from the arguments at these places (an error is returned as it is). */
function nums(args, ...idx) {
    const out = [];
    for (const i of idx) {
        const x = numArg(args, i);
        if (isError(x))
            return x;
        out.push(x);
    }
    return out;
}
/** Matching pairs of numbers from two blocks the same size, skipping pairs where either isn't a number. */
function pairs(a, b) {
    // (by each range's full size, not the part of it in use, #382)
    const out = { xs: [], ys: [] };
    let bad = null;
    const same = pairedValues(a, b, (x, y) => {
        if (isError(x) || isError(y)) {
            bad = (isError(x) ? x : y);
            return false;
        }
        if (typeof x === 'number' && typeof y === 'number') {
            out.xs.push(x);
            out.ys.push(y);
        }
        return true;
    });
    if (!same)
        return ERR.na('The two ranges are different sizes');
    return bad ?? out;
}
const dfs = (n) => {
    const d1 = Math.trunc(n[1]), d2 = Math.trunc(n[2]);
    return d1 < 1 || d2 < 1 ? ERR.num('Degrees of freedom must be 1 or more') : [d1, d2];
};
const F_DIST_RT = {
    min: 3, max: 3,
    fn: (args) => {
        const n = nums(args, 0, 1, 2);
        if (isError(n))
            return n;
        const d = dfs(n);
        if (isError(d))
            return d;
        if (n[0] < 0)
            return ERR.num('x must be 0 or more');
        return fTail(n[0], d[0], d[1]);
    },
};
const F_INV_RT = {
    min: 3, max: 3,
    fn: (args) => {
        const n = nums(args, 0, 1, 2);
        if (isError(n))
            return n;
        const d = dfs(n);
        if (isError(d))
            return d;
        if (n[0] <= 0 || n[0] > 1)
            return ERR.num('Probability must be greater than 0 and at most 1');
        return n[0] === 1 ? 0 : fInvTail(n[0], d[0], d[1]);
    },
};
const F_TEST = {
    min: 2, max: 2,
    fn: (args) => {
        const a = numbers([args[0]]), b = numbers([args[1]]);
        if (isError(a))
            return a;
        if (isError(b))
            return b;
        if (a.length < 2 || b.length < 2)
            return ERR.div0('Each array needs at least two numbers');
        const v = (xs) => { const m = xs.reduce((s, x) => s + x, 0) / xs.length; return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1); };
        const va = v(a), vb = v(b);
        if (va === 0 || vb === 0)
            return ERR.div0('A variance is 0');
        // (each tail worked out on its own: 1 minus the lower tail is 0 once F is large)
        const F = va / vb, d1 = a.length - 1, d2 = b.length - 1;
        return 2 * Math.min(fCdf(F, d1, d2), fTail(F, d1, d2));
    },
};
const ofNumbers = (f) => ({
    min: 1, max: 255,
    fn: (args) => { const xs = numbers(args); return isError(xs) ? xs : f(xs); },
});
const covariance = (sample) => ({
    min: 2, max: 2,
    fn: (args) => {
        const p = pairs(args[0], args[1]);
        if (isError(p))
            return p;
        const n = p.xs.length;
        if (n < (sample ? 2 : 1))
            return ERR.div0('Needs more pairs of numbers');
        const mx = p.xs.reduce((s, x) => s + x, 0) / n, my = p.ys.reduce((s, y) => s + y, 0) / n;
        let s = 0;
        for (let i = 0; i < n; i++)
            s += (p.xs[i] - mx) * (p.ys[i] - my);
        return s / (sample ? n - 1 : n);
    },
});
const sumPairs = (f) => ({
    min: 2, max: 2,
    fn: (args) => {
        const p = pairs(args[0], args[1]);
        if (isError(p))
            return p;
        let s = 0;
        for (let i = 0; i < p.xs.length; i++)
            s += f(p.xs[i], p.ys[i]);
        return s;
    },
});
/**
 * PERCENTRANK.INC / .EXC: where x falls among the numbers, as a fraction, interpolated between
 * the numbers around it, and cut (not rounded) to `significance` digits (3 when left out).
 */
const percentRank = (exc) => ({
    min: 2, max: 3,
    fn: (args) => {
        const xs = numbers([args[0]]);
        if (isError(xs))
            return xs;
        const x = numArg(args, 1);
        if (isError(x))
            return x;
        const sig = omitted(args, 2) ? 3 : numArg(args, 2);
        if (isError(sig))
            return sig;
        const digits = Math.trunc(sig);
        if (digits < 1)
            return ERR.num('Significance must be 1 or more');
        const s = [...xs].sort((a, b) => a - b), n = s.length;
        if (!n || x < s[0] || x > s[n - 1])
            return ERR.na('x is outside the numbers');
        const rankAt = (v) => {
            // how many numbers are below v (the first place it would go)
            let lo = 0;
            while (lo < n && s[lo] < v)
                lo++;
            return lo;
        };
        const rankValue = (k) => (exc ? (k + 1) / (n + 1) : n > 1 ? k / (n - 1) : 1);
        let r;
        const i = rankAt(x);
        if (s[i] === x)
            r = rankValue(i);
        else {
            // between s[i − 1] and s[i], interpolating from the first occurrence of s[i − 1] as Excel does
            const lo = s[i - 1], hi = s[i];
            const r0 = rankValue(rankAt(lo)), r1 = rankValue(i);
            r = r0 + ((x - lo) / (hi - lo)) * (r1 - r0);
        }
        if (r === 0 || digits > 308)
            return r;
        const f = 10 ** digits;
        return Number.isFinite(r * f) ? Math.floor(r * f + 1e-9) / f : r;
    },
});
export const ANALYSIS_FUNCTIONS = {
    'F.DIST': {
        min: 4, max: 4,
        fn: (args) => {
            const n = nums(args, 0, 1, 2);
            if (isError(n))
                return n;
            const d = dfs(n);
            if (isError(d))
                return d;
            const cum = toBool(scalar(args[3]));
            if (isError(cum))
                return cum;
            if (n[0] < 0)
                return ERR.num('x must be 0 or more');
            return cum ? fCdf(n[0], d[0], d[1]) : fPdf(n[0], d[0], d[1]);
        },
    },
    'F.DIST.RT': F_DIST_RT,
    FDIST: F_DIST_RT,
    'F.INV': {
        min: 3, max: 3,
        fn: (args) => {
            const n = nums(args, 0, 1, 2);
            if (isError(n))
                return n;
            const d = dfs(n);
            if (isError(d))
                return d;
            if (n[0] < 0 || n[0] >= 1)
                return ERR.num('Probability must be at least 0 and less than 1');
            if (n[0] === 0)
                return 0;
            // (a small chance from the other tail of the reversed ratio, which 1 − p can't give: it is 1 below 1e-16)
            return n[0] < 0.5 ? 1 / fInvTail(n[0], d[1], d[0]) : fInvTail(1 - n[0], d[0], d[1]);
        },
    },
    'F.INV.RT': F_INV_RT,
    FINV: F_INV_RT,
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
