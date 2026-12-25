// Fitted lines (Excel's trendlines) by least squares: straight line, polynomial, exponential,
// logarithmic and power, with the equation and R² worked out as Excel works them out (for the
// exponential and power fits, R² is that of the straight line through the logarithms).
//
// Chemistry fits, each a straight line through the data transformed as the textbooks plot it
// (and R² that line's), drawn back on the chart's own axes:
// - first order:  ln y = ln y₀ − k·x            (concentration against time)
// - second order: 1/y = 1/y₀ + k·x
// - Arrhenius:    ln k = ln A − Ea/(R·T)         (rate constant against temperature)
// - Eyring:       ln(k/T) = ln(kB/h) + ΔS‡/R − ΔH‡/(R·T)
// - Hammett:      log(kX/kH) = ρ·σ (+ c)          (against the substituent constant σ)

import { J_PER_CAL, type EnergyUnit } from '../energy-unit';

export type FitKind = 'linear' | PolyKind | 'exp' | 'log' | 'power' | ChemFitKind;
/** Polynomials of order 2 to 6 (Excel's range for a polynomial trendline). */
export type PolyKind = 'poly2' | 'poly3' | 'poly4' | 'poly5' | 'poly6';
/** A polynomial fit's order (1 for a straight line), or 0 for another kind. */
export const polyOrder = (k: FitKind): number => (k === 'linear' ? 1 : /^poly[2-6]$/.test(k) ? Number(k.slice(4)) : 0);
export type ChemFitKind = 'order1' | 'order2' | 'arrhenius' | 'eyring' | 'hammett';

export interface Fit {
  kind: FitKind;
  /**
   * Coefficients: linear and polynomial c0 + c1·x + c2·x²…; exp a·e^(b·x) as [a, b]; log a·ln(x) + b as [a, b]; power a·x^b as [a, b].
   * Chemistry: order1 and order2 [y₀, k]; arrhenius [A, Ea in J/mol]; eyring [ΔH‡ in J/mol, ΔS‡ in J/(mol·K)]; hammett [c, ρ].
   */
  coef: number[];
  /** Linear and polynomial: the same polynomial centred and scaled, to work it out from without losing digits (coef is it in x, for the equation). */
  centred?: Centred;
  /** Arrhenius and Eyring: the temperatures were in °C (273.15 is added to each x). */
  celsius?: boolean;
  r2: number;
  /** How many points it was fitted to. */
  n: number;
}

/** Is it a fit whose value at x = 0 has to be more than 0 (a curve through e^…, or 1/y₀)? */
export const fromAbove = (k: FitKind): boolean => k === 'exp' || k === 'order1' || k === 'order2';

export const FIT_NAMES: Record<FitKind, string> = {
  linear: 'Linear', poly2: 'Polynomial (x²)', poly3: 'Polynomial (x³)', poly4: 'Polynomial (x⁴)', poly5: 'Polynomial (x⁵)', poly6: 'Polynomial (x⁶)', exp: 'Exponential', log: 'Logarithmic', power: 'Power',
  order1: 'First-Order Decay', order2: 'Second-Order Decay', arrhenius: 'Arrhenius (k Against T)', eyring: 'Eyring (k Against T)', hammett: 'Hammett (Against σ)',
};

/** The chemistry fits, in menu order (Excel has none of them). */
export const CHEM_FITS: readonly ChemFitKind[] = ['order1', 'order2', 'arrhenius', 'eyring', 'hammett'];
export const isChemFit = (k: FitKind): k is ChemFitKind => (CHEM_FITS as readonly string[]).includes(k);
/** Fits whose x is a temperature. */
export const isTemperatureFit = (k: FitKind): boolean => k === 'arrhenius' || k === 'eyring';

/** The gas constant (J/(mol·K)), Boltzmann's and Planck's constants (CODATA 2018, exact in SI). */
export const R_GAS = 8.314462618;
const KB = 1.380649e-23, H_PLANCK = 6.62607015e-34;

/**
 * Least squares of a tall system A·c ≈ b by Householder QR, which keeps the precision the normal
 * equations (AᵀA, whose condition number is A's squared) lose. Null when a column depends on the
 * others.
 */
function leastSquaresQR(a: number[][], b: number[]): number[] | null {
  const m = a.length, n = a[0]?.length ?? 0;
  if (m < n) return null;
  const r = a.map((row) => [...row]);
  const y = [...b];
  const norms = Array.from({ length: n }, (_, j) => Math.sqrt(r.reduce((t, row) => t + row[j] * row[j], 0)));
  for (let k = 0; k < n; k++) {
    let alpha = 0;
    for (let i = k; i < m; i++) alpha += r[i][k] * r[i][k];
    alpha = Math.sqrt(alpha);
    // a column with nothing left once the earlier ones are taken out has no coefficient of its own
    if (alpha <= 1e-12 * (norms[k] || 1)) return null;
    if (r[k][k] > 0) alpha = -alpha;
    const v = new Array<number>(m).fill(0);
    v[k] = r[k][k] - alpha;
    for (let i = k + 1; i < m; i++) v[i] = r[i][k];
    const vv = v.reduce((t, x) => t + x * x, 0);
    if (vv === 0) continue;
    for (let j = k; j < n; j++) {
      let dot = 0;
      for (let i = k; i < m; i++) dot += v[i] * r[i][j];
      const f = (2 * dot) / vv;
      for (let i = k; i < m; i++) r[i][j] -= f * v[i];
    }
    let dot = 0;
    for (let i = k; i < m; i++) dot += v[i] * y[i];
    const f = (2 * dot) / vv;
    for (let i = k; i < m; i++) y[i] -= f * v[i];
  }
  const c = new Array<number>(n).fill(0);
  for (let k = n - 1; k >= 0; k--) {
    let t = y[k];
    for (let j = k + 1; j < n; j++) t -= r[k][j] * c[j];
    c[k] = t / r[k][k];
  }
  return c.every(Number.isFinite) ? c : null;
}

/** Polynomial least squares of a degree; `intercept` fixes the value at x = 0. */
function polyFit(xs: number[], ys: number[], degree: number, intercept?: number): number[] | null {
  return centredPolyFit(xs, ys, degree, intercept)?.coef ?? null;
}

/**
 * A least-squares polynomial: its coefficients in x, and the same polynomial in t = (x − m)/s,
 * which it is solved in and best worked out from. With x itself (x = 300 to 320, kelvin, say) the
 * sums of x¹² lose every digit a 6th-order fit needs; centred and scaled to about −1…1 they keep
 * them (as centring before a polynomial fit is done to keep it well conditioned). A fixed
 * intercept is kept at x = 0, so then x is scaled only.
 */
function centredPolyFit(xs: number[], ys: number[], degree: number, intercept?: number): { coef: number[]; centred: Centred } | null {
  const start = intercept === undefined ? 0 : 1;
  const terms = degree + 1 - start;
  // too few different x values for the terms (every x 0.1, say) has no fit: rounding would
  // otherwise leave a tiny pivot and a huge, meaningless line instead of a singular system
  // (whole numbers up to 2^53 are exact, 1E15 and 1E15 + 1 are two; of others the 12th digit on may be rounding)
  const distinct = new Set(xs.every(Number.isSafeInteger) ? xs : xs.map((x) => Number(x.toPrecision(12))));
  if (intercept !== undefined) distinct.delete(0);
  if (distinct.size < terms) return null;
  const m = intercept === undefined && xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
  // (a loop, not Math.max(...xs): a spread of 130 000 points overflows the stack)
  let s = 0;
  for (const x of xs) s = Math.max(s, Math.abs(x - m));
  if (!(s > 0) || !Number.isFinite(s)) s = 1;
  const ts = xs.map((x) => (x - m) / s);
  // solved by QR on the design matrix, not by the normal equations (whose condition number is its square)
  const a = ts.map((t) => Array.from({ length: terms }, (_, j) => Math.pow(t, j + start)));
  const c = leastSquaresQR(a, ys.map((y) => y - (intercept ?? 0)));
  if (!c) return null;
  const d = intercept === undefined ? c : [intercept, ...c];
  // in x: Σ dⱼ ((x − m)/s)ʲ = Σ dⱼ s⁻ʲ Σₖ C(j, k) xᵏ (−m)ʲ⁻ᵏ
  const coef = new Array<number>(d.length).fill(0);
  for (let j = 0; j < d.length; j++) {
    let binom = 1;
    for (let k = 0; k <= j; k++) {
      coef[k] += d[j] * binom * Math.pow(-m, j - k) / Math.pow(s, j);
      binom = (binom * (j - k)) / (k + 1);
    }
  }
  if (!coef.every(Number.isFinite)) return null;
  return { coef, centred: { m, s, d } };
}

/** A polynomial in t = (x − m)/s: how a polynomial fit is worked out at a point. */
export interface Centred { m: number; s: number; d: number[] }

/** A centred polynomial at x (Horner's rule). */
const centredAt = (c: Centred, x: number) => { const t = (x - c.m) / c.s; let v = 0; for (let j = c.d.length - 1; j >= 0; j--) v = v * t + c.d[j]; return v; };

const polyAt = (c: number[], x: number) => c.reduce((s, ci, i) => s + ci * Math.pow(x, i), 0);

/** R² of predictions against values. */
function rSquared(ys: number[], pred: number[], throughOrigin = false): number {
  const mean = throughOrigin ? 0 : ys.reduce((s, y) => s + y, 0) / ys.length;
  let ssRes = 0, ssTot = 0, ssY = 0;
  for (let i = 0; i < ys.length; i++) { ssRes += (ys[i] - pred[i]) ** 2; ssTot += (ys[i] - mean) ** 2; ssY += ys[i] ** 2; }
  // all y the same: a fit that hits them is a perfect one, but one that misses them (a fixed intercept) explains none of it
  if (ssTot === 0) return ssRes <= 1e-20 * (1 + ssY) ? 1 : 0;
  return 1 - ssRes / ssTot;
}

/**
 * Fit points. Points that can't be used (not numbers, or x ≤ 0 for log and power, y ≤ 0 for exp
 * and power) are left out, as Excel leaves them out. Null when too few are left.
 */
export function fitPoints(kind: FitKind, xs: number[], ys: number[], intercept?: number, celsius = false): Fit | null {
  const px: number[] = [], py: number[] = [];
  const shift = isTemperatureFit(kind) && celsius ? 273.15 : 0;
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    const x = xs[i] + shift, y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if ((kind === 'log' || kind === 'power' || isTemperatureFit(kind)) && x <= 0) continue;
    if ((kind === 'exp' || kind === 'power' || kind === 'order1' || kind === 'order2' || isTemperatureFit(kind)) && y <= 0) continue;
    px.push(x); py.push(y);
  }
  // (a curve through e^… never reaches 0 or below: a file can ask for that value at x = 0, and no such curve has it)
  if (fromAbove(kind) && intercept !== undefined && !(intercept > 0)) return null;
  if (isChemFit(kind)) return chemFit(kind, px, py, intercept, celsius);
  const degree = polyOrder(kind) || 1;
  if (px.length < degree + 1 - (intercept !== undefined && (kind === 'linear' || kind.startsWith('poly')) ? 1 : 0) || px.length < 2) return null;
  switch (kind) {
    case 'linear': case 'poly2': case 'poly3': case 'poly4': case 'poly5': case 'poly6': {
      const got = centredPolyFit(px, py, degree, intercept);
      if (!got) return null;
      // only a line through the origin (intercept 0) takes R² about zero, as LINEST does with no
      // constant; any other fixed intercept takes it about the mean of y
      return { kind, coef: got.coef, centred: got.centred, r2: rSquared(py, px.map((x) => centredAt(got.centred, x)), intercept === 0), n: px.length };
    }
    case 'exp': {
      const ly = py.map(Math.log);
      const got = centredPolyFit(px, ly, 1, intercept !== undefined ? Math.log(intercept) : undefined);
      if (!got) return null;
      return { kind, coef: [Math.exp(got.coef[0]), got.coef[1]], centred: got.centred, r2: rSquared(ly, px.map((x) => centredAt(got.centred, x))), n: px.length };
    }
    case 'log': {
      const lx = px.map(Math.log);
      const c = polyFit(lx, py, 1);
      if (!c) return null;
      return { kind, coef: [c[1], c[0]], r2: rSquared(py, lx.map((x) => c[0] + c[1] * x)), n: px.length };
    }
    case 'power': {
      const lx = px.map(Math.log), ly = py.map(Math.log);
      const got = centredPolyFit(lx, ly, 1);
      if (!got) return null;
      return { kind, coef: [Math.exp(got.coef[0]), got.coef[1]], centred: got.centred, r2: rSquared(ly, lx.map((x) => centredAt(got.centred, x))), n: px.length };
    }
  }
}

/** A chemistry fit of usable points (temperatures already in kelvin). */
function chemFit(kind: ChemFitKind, px: number[], py: number[], intercept: number | undefined, celsius: boolean): Fit | null {
  if (px.length < (intercept !== undefined && (kind === 'order1' || kind === 'hammett') ? 1 : 2) || px.length < 2) return null;
  // R² about zero only for a Hammett line fixed through the origin; first-order decay's fixed
  // intercept is ln y₀ (0 when y₀ = 1), which is not a line through the origin of the data
  const line = (xs: number[], ys: number[], icpt?: number, throughOrigin = false) => {
    const got = centredPolyFit(xs, ys, 1, icpt);
    return got ? { c: got.coef, centred: got.centred, r2: rSquared(ys, xs.map((x) => centredAt(got.centred, x)), throughOrigin) } : null;
  };
  const extra = celsius && isTemperatureFit(kind) ? { celsius: true } : {};
  switch (kind) {
    case 'order1': {
      // ln y = ln y₀ − k·x; a fixed y₀ fixes the intercept
      const l = line(px, py.map(Math.log), intercept !== undefined ? Math.log(intercept) : undefined);
      return l ? { kind, coef: [Math.exp(l.c[0]), -l.c[1]], centred: l.centred, r2: l.r2, n: px.length } : null;
    }
    case 'order2': {
      // 1/y = 1/y₀ + k·x; a fixed y₀ fixes the intercept
      const l = line(px, py.map((y) => 1 / y), intercept !== undefined ? 1 / intercept : undefined);
      return l && l.c[0] !== 0 ? { kind, coef: [1 / l.c[0], l.c[1]], r2: l.r2, n: px.length } : null;
    }
    case 'arrhenius': {
      // ln k = ln A − (Ea/R)·(1/T)
      const l = line(px.map((t) => 1 / t), py.map(Math.log));
      return l ? { kind, coef: [Math.exp(l.c[0]), -l.c[1] * R_GAS], centred: l.centred, r2: l.r2, n: px.length, ...extra } : null;
    }
    case 'eyring': {
      // ln(k/T) = ln(kB/h) + ΔS‡/R − (ΔH‡/R)·(1/T)
      const l = line(px.map((t) => 1 / t), py.map((k, i) => Math.log(k / px[i])));
      return l ? { kind, coef: [-l.c[1] * R_GAS, (l.c[0] - Math.log(KB / H_PLANCK)) * R_GAS], r2: l.r2, n: px.length, ...extra } : null;
    }
    case 'hammett': {
      const l = line(px, py, intercept, intercept === 0);
      return l ? { kind, coef: l.c, r2: l.r2, n: px.length } : null;
    }
  }
}

/** The fitted value at x. */
export function fitAt(f: Fit, x: number): number {
  const t = x + (f.celsius ? 273.15 : 0);
  switch (f.kind) {
    case 'order1': return f.centred ? Math.exp(centredAt(f.centred, x)) : f.coef[0] * Math.exp(-f.coef[1] * x);
    case 'order2': return f.coef[0] / (1 + f.coef[1] * f.coef[0] * x);
    case 'arrhenius': return t > 0 ? (f.centred ? Math.exp(centredAt(f.centred, 1 / t)) : f.coef[0] * Math.exp(-f.coef[1] / (R_GAS * t))) : NaN;
    case 'eyring': return t > 0 ? ((KB * t) / H_PLANCK) * Math.exp((f.coef[1] - f.coef[0] / t) / R_GAS) : NaN;
    case 'hammett': return f.coef[0] + f.coef[1] * x;
    case 'linear': case 'poly2': case 'poly3': case 'poly4': case 'poly5': case 'poly6': return f.centred ? centredAt(f.centred, x) : polyAt(f.coef, x);
    case 'exp': return f.centred ? Math.exp(centredAt(f.centred, x)) : f.coef[0] * Math.exp(f.coef[1] * x);
    case 'log': return x > 0 ? f.coef[0] * Math.log(x) + f.coef[1] : NaN;
    case 'power': return x > 0 ? (f.centred ? Math.exp(centredAt(f.centred, Math.log(x))) : f.coef[0] * Math.pow(x, f.coef[1])) : NaN;
  }
}

/** Where a polynomial fit turns between x = a and x = b, in order. */
export function polyTurns(f: Fit, a: number, b: number): number[] {
  if (!f.kind.startsWith('poly')) return [];
  const { m, s, d: own } = f.centred ?? { m: 0, s: 1, d: f.coef };
  // (numbers near the largest there is would grow past it in the slopes: divided by the largest of them, the curve turns at the same places)
  const largest = own.reduce((v, c) => Math.max(v, Math.abs(c)), 0), d = largest > 1e250 ? own.map((c) => c / largest) : own;
  const within = (t: number) => Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, t));
  const slope = (p: number[]) => p.slice(1).map((v, k) => v * (k + 1)), at = (p: number[], t: number) => p.reduceRight((v, c) => v * t + c, 0);
  // (between two places where its slope is 0 a polynomial only rises or only falls: at most one 0 there, found by halving)
  const zeros = (p: number[], lo: number, hi: number): number[] => {
    if (p.length < 2) return [];
    const ends = [lo, ...zeros(slope(p), lo, hi), hi], out: number[] = [];
    for (let k = 1; k < ends.length; k++) {
      let l = ends[k - 1], h = ends[k];
      const up = at(p, h) > 0;
      if (at(p, h) === 0 && h < hi) { out.push(h); continue; }
      if (at(p, l) === 0 || at(p, l) > 0 === up) continue;
      // (until no number lies between the two, at most about 1,100 halvings from the largest number there is: a line carried on very far)
      for (let n = 0; n < 2200; n++) {
        const mid = l / 2 + h / 2;
        if (mid <= l || mid >= h || !Number.isFinite(mid)) break;
        if (at(p, mid) > 0 === up) h = mid; else l = mid;
      }
      out.push(l / 2 + h / 2);
    }
    return out;
  };
  return zeros(slope(d), within((a - m) / s), within((b - m) / s)).map((t) => m + s * t).filter((x) => x > a && x < b);
}

/** A number for an equation: 4 significant figures, as Excel shows them, with E notation for very big or small. */
export function fitNumber(v: number, digits = 4): string {
  if (v === 0 || !Number.isFinite(v)) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) {
    const [m, e] = v.toExponential(digits - 1).split('e');
    return `${Number(m)}E${Number(e) >= 0 ? '+' : '−'}${String(Math.abs(Number(e))).padStart(2, '0')}`.replace('-', '−');
  }
  return String(Number(v.toPrecision(digits))).replace('-', '−');
}

/** e to the power `ln` as fitNumber writes a number, also where it is too large or too small for one to hold (a line far from x = 0). */
function expNumber(ln: number, digits: number): string {
  const v = Math.exp(ln);
  if ((Number.isFinite(v) && v >= 1e-300) || !Number.isFinite(ln)) return fitNumber(v, digits);
  const power = ln / Math.LN10;
  let e = Math.floor(power), m = Number((10 ** (power - e)).toPrecision(digits));
  if (m >= 10) { m /= 10; e++; }
  return `${m}E${e < 0 ? '−' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
}

/** The first coefficient of a fit through logarithms (a of a·e^(b·x) or a·x^b, y₀, A), written from its logarithm: that line's value at 0. */
const leadNumber = (f: Fit, digits: number): string => (f.centred ? expNumber(centredAt(f.centred, 0), digits) : fitNumber(f.coef[0], digits));

/** The equation of a fit as Excel writes it: "y = 0.0123x + 1.234". */
export function fitEquation(f: Fit, digits = 4): string {
  const n = (v: number) => fitNumber(v, digits);
  const lead = () => leadNumber(f, digits);
  const signed = (v: number) => (v < 0 ? ` − ${n(-v)}` : ` + ${n(v)}`);
  switch (f.kind) {
    case 'linear': case 'poly2': case 'poly3': case 'poly4': case 'poly5': case 'poly6': {
      const parts: string[] = [];
      for (let i = f.coef.length - 1; i >= 0; i--) {
        const c = f.coef[i];
        // a zero term is left out (y = 2x for a line through the origin), but a lone zero stays
        if (c === 0 && (i > 0 || parts.length)) continue;
        const term = i === 0 ? '' : i === 1 ? 'x' : `x${'⁰¹²³⁴⁵⁶'[i]}`;
        if (!parts.length) parts.push(`${n(c)}${term}`);
        else parts.push(`${signed(c)}${term}`);
      }
      return `y = ${parts.join('')}`;
    }
    case 'exp': return `y = ${lead()}e^${n(f.coef[1])}x`;
    // (k is above 0 for a decay; for a rise it is below, and the exponent's own sign shows: e^(0.5x), not e^(−−0.5x))
    case 'order1': return f.coef[1] < 0 ? `y = ${lead()}e^(${n(-f.coef[1])}x)` : `y = ${lead()}e^(−${n(f.coef[1])}x)`;
    case 'order2': return `1/y = ${n(1 / f.coef[0])}${signed(f.coef[1])}x`;
    case 'arrhenius': return `k = ${lead()}·e^(−Ea/RT)`;
    case 'eyring': return `k = (kB·T/h)·e^(ΔS‡/R)·e^(−ΔH‡/RT)`;
    case 'hammett': return f.coef[0] === 0 ? `log(kX/kH) = ${n(f.coef[1])}σ` : `log(kX/kH) = ${n(f.coef[1])}σ${signed(f.coef[0])}`;
    case 'log': return `y = ${n(f.coef[0])}ln(x)${signed(f.coef[1])}`;
    case 'power': return `y = ${lead()}x^${n(f.coef[1])}`;
  }
}

/**
 * What a chemistry fit works out, one line each: the rate constant and half-life, the activation
 * energy, ΔH‡, ΔS‡ and ΔG‡ at 298.15 K, or ρ. Units follow the data's own (time, concentration)
 * except energies, in `energy` (kJ/mol with entropies in J/(mol·K), or kcal/mol with cal/(mol·K)). Empty for the other fits.
 */
export function fitResults(f: Fit, digits = 4, energy: EnergyUnit = 'kJ/mol'): string[] {
  const n = (v: number) => fitNumber(v, digits);
  const kcal = energy === 'kcal/mol', e = (joules: number) => n(kcal ? joules / J_PER_CAL : joules);
  switch (f.kind) {
    case 'order1': return [`k = ${n(f.coef[1])}`, `t½ = ${f.coef[1] > 0 ? n(Math.LN2 / f.coef[1]) : '—'}`];
    case 'order2': return [`k = ${n(f.coef[1])}`, `y₀ = ${n(f.coef[0])}`, `t½ = ${f.coef[1] > 0 && f.coef[0] > 0 ? n(1 / (f.coef[1] * f.coef[0])) : '—'}`];
    case 'arrhenius': return [`Ea = ${e(f.coef[1] / 1000)} ${energy}`, `A = ${leadNumber(f, digits)}`];
    case 'eyring': {
      const g = f.coef[0] - 298.15 * f.coef[1];
      return [`ΔH‡ = ${e(f.coef[0] / 1000)} ${energy}`, `ΔS‡ = ${e(f.coef[1])} ${kcal ? 'cal' : 'J'}/(mol·K)`, `ΔG‡(298 K) = ${e(g / 1000)} ${energy}`];
    }
    case 'hammett': return [`ρ = ${n(f.coef[1])}`];
    default: return [];
  }
}

/** R² as Excel shows it: "R² = 0.9987". */
export const r2Text = (f: Fit, digits = 4): string => `R² = ${f.r2.toFixed(digits)}`;
