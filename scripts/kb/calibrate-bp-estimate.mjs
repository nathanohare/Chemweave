// Calibrates the boiling point estimate in src/kb/compounds.ts (`BP_ENTROPY_SLOPE`): how a boiling
// point measured at reduced pressure is carried to 1 atm through the Clausius–Clapeyron equation,
// Tb = T·(1 + L/(ΔS/R)) with L = ln(760/P).
//
// Trouton's rule (ΔS ≈ 88 J/(mol·K), ΔS/R ≈ 10.58) is the textbook entropy of vaporization at the
// normal boiling point, but used over a long extrapolation it gives boiling points that are too
// high, because the heat of vaporization is larger at the lower temperature: the effective ΔS/R of a
// pair grows with the distance extrapolated. So the estimate keeps Trouton's value at 1 atm and lets
// ΔS/R rise linearly in L, ΔS/R = 10.58 + k·L, with k fitted on the compounds whose own source text
// (HSDB, via PubChem, in the shipped data) gives the boiling point both at 760 mmHg and at lower
// pressures (1 to 300 mmHg). Each pair gives k = (L/(Tb/T − 1) − 10.58)/L; each compound counts once
// (the median of its pairs) and the median over compounds is taken. A normal boiling point its text
// calls extrapolated or decomposing is not a measurement to fit to, and is left out, as are pairs
// whose ΔS/R is outside 8 to 25 (a mistyped value). Leave-one-compound-out errors, overall and by
// pressure band, show how well the fit predicts a compound it was not fitted on, beside a single
// constant ΔS/R and Trouton's rule alone.
//
//   node scripts/kb/calibrate-bp-estimate.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TROUTON = 88 / 8.314;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
// "56 °C at 10 mm Hg", "114-115 °C @ 760 MM HG", "222 °Cat 20 mm Hg", "243.5 °C, decomp (760 mm Hg)",
// "20 dg C at 3 mm Hg", "BP: 75 °C: 12 mm Hg"
const PAIR = /(-?\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*(-?\d+(?:\.\d+)?))?\s*(?:°\s*C|d(?:e)?g\s*C)\b\s*[,:]?\s*(?:decomp\w*\.?\s*)?\(?\s*(?:at|@)?\s*(\d+(?:\.\d+)?)\s*\[?\s*mm\s*Hg/gi;

/** The pairs of every compound in the shipped data, and what was dropped and why. */
export function extract() {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../src/kb/${f}`, import.meta.url), 'utf8')).compounds;
  const records = [...read('compounds-data.json'), ...read('compounds-extra.json')];
  const compounds = [];
  const dropped = [];
  for (const r of records) {
    const text = r.bp?.text;
    if (!text) continue;
    const all = [...text.matchAll(PAIR)].map((m) => {
      const c = m[2] === undefined ? Number(m[1]) : (Number(m[1]) + Number(m[2])) / 2;
      const rest = text.slice(m.index, (text.indexOf(';', m.index) + 1 || text.length + 1) - 1);
      return { c, p: Number(m[3]), rest };
    });
    const normal = all.find((x) => x.p === 760);
    if (!normal) continue;
    // (as the app reads these texts, src/chem/source-values.ts: a date's "Dec", a count of decimal places and DEC, diethyl carbonate, say nothing)
    const said = normal.rest.replace(/\bdec(?=\.?,? ?(?:\d{1,2},? ?)?\d{4}\b|[-/]\d|\.? ?['’]\d\d\b|\.? ?(?:pl\b|places?\b))/gi, 'day').replace(/\b(?:in|with|of|from) DEC\b(?! ?\()|\bDEC(?= ?\(diethyl)/g, 'day');
    if (/extrapolat|decomp|\bdec(?![a-z])/i.test(said)) { if (all.length > 1) dropped.push(`${r.name}: its 760 mmHg value is ${/extrapolat/i.test(said) ? 'extrapolated' : 'decomposing'}`); continue; }
    const pairs = [];
    for (const x of all.filter((y) => y.p >= 1 && y.p <= 300)) {
      const L = Math.log(760 / x.p);
      const sr = L / ((normal.c + 273.15) / (x.c + 273.15) - 1);
      if (sr >= 8 && sr <= 25) pairs.push({ c: x.c, p: x.p, L, sr, k: (sr - TROUTON) / L });
      else dropped.push(`${r.name}: ${x.c} °C at ${x.p} mm Hg gives ΔS/R ${sr.toFixed(1)}`);
    }
    if (pairs.length) compounds.push({ name: r.name, tb: normal.c, pairs, sr: median(pairs.map((x) => x.sr)), k: median(pairs.map((x) => x.k)) });
  }
  return { compounds, dropped };
}

/** The fitted slope k: the median over compounds of each compound's median k. */
export const fitSlope = (compounds) => median(compounds.map((x) => x.k));

const estimate = (c, p, sr) => (c + 273.15) * (1 + Math.log(760 / p) / sr) - 273.15;

function main() {
  const { compounds, dropped } = extract();
  const k = fitSlope(compounds);
  const constant = median(compounds.map((x) => x.sr));
  const models = {
    [`Trouton + ${k.toFixed(3)}·L`]: (rest) => { const kk = fitSlope(rest); return (p) => TROUTON + kk * Math.log(760 / p); },
    [`constant ${constant.toFixed(2)}`]: (rest) => { const s = median(rest.map((y) => y.sr)); return () => s; },
    'Trouton alone': () => () => TROUTON,
  };
  console.log(`${compounds.length} compounds, ${compounds.reduce((s, x) => s + x.pairs.length, 0)} pairs`);
  for (const x of compounds) console.log(`  k ${x.k.toFixed(3)}  ΔS/R ${x.sr.toFixed(2)}  ${x.name} (bp ${x.tb} °C; ${x.pairs.map((p) => `${p.c} °C at ${p.p}`).join(', ')})`);
  for (const d of dropped) console.log(`  left out: ${d}`);
  const bands = [[1, 5], [5, 20], [20, 100], [100, 301]];
  const mae = (e) => (e.length ? e.reduce((s, v) => s + Math.abs(v), 0) / e.length : NaN);
  for (const [name, fit] of Object.entries(models)) {
    // leave one compound out: fit on the others, predict its pairs
    const errs = [];
    for (const x of compounds) {
      const sr = fit(compounds.filter((y) => y !== x));
      for (const p of x.pairs) errs.push({ p: p.p, e: estimate(p.c, p.p, sr(p.p)) - x.tb, name: x.name });
    }
    const worst = errs.reduce((a, b) => (Math.abs(b.e) > Math.abs(a.e) ? b : a));
    console.log(`\n${name}: leave-one-compound-out error, °C: median ${median(errs.map((x) => x.e)).toFixed(1)}, mean absolute ${mae(errs.map((x) => x.e)).toFixed(1)}, worst ${worst.e.toFixed(0)} (${worst.name}), within 10 °C ${errs.filter((x) => Math.abs(x.e) <= 10).length}/${errs.length}`);
    for (const [lo, hi] of bands) {
      const b = errs.filter((x) => x.p >= lo && x.p < hi).map((x) => x.e);
      console.log(`  ${lo}–${hi === 301 ? 300 : hi} mm Hg: ${b.length} pairs, mean ${(b.reduce((s, v) => s + v, 0) / b.length).toFixed(1)}, mean absolute ${mae(b).toFixed(1)}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
