// Calibrates the boiling point estimate in src/kb/compounds.ts (`BP_ENTROPY`): the effective
// entropy of vaporization, ΔS/R, that carries a boiling point measured at reduced pressure to 1 atm
// through the Clausius–Clapeyron equation, Tb = T·(1 + ln(760/P)/(ΔS/R)).
//
// Trouton's rule (ΔS ≈ 88 J/(mol·K), ΔS/R ≈ 10.6) is the textbook value at the normal boiling point,
// but used over a long extrapolation it gives boiling points that are too high, because the heat of
// vaporization is larger at the lower temperature. So the constant is fitted instead, on the
// compounds whose own source text (HSDB, via PubChem, in the shipped data) gives the boiling point
// both at 760 mmHg and at lower pressures (1 to 300 mmHg): each pair gives
// ΔS/R = ln(760/P) / (Tb/T − 1). Each compound counts once (the median of its pairs), records whose
// pairs can't be right (ΔS/R outside 8 to 25: a mistyped value, or a melting point among the
// boiling points) are left out, and the median over compounds is taken. Leave-one-compound-out
// errors show how well the fitted constant predicts a compound it was not fitted on.
//
//   node scripts/kb/calibrate-bp-estimate.mjs

import { readFileSync } from 'node:fs';

const read = (f) => JSON.parse(readFileSync(new URL(`../../src/kb/${f}`, import.meta.url), 'utf8')).compounds;
const records = [...read('compounds-data.json'), ...read('compounds-extra.json')];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const PAIR = /(?:^|[;,]\s*|BP:\s*)(-?\d+(?:\.\d+)?) ?°C (?:at|@) ?(\d+(?:\.\d+)?) ?\[?mm ?Hg/gi;

const compounds = [];
for (const r of records) {
  const text = r.bp?.text;
  if (!text) continue;
  const all = [...text.matchAll(PAIR)].map((m) => ({ c: Number(m[1]), p: Number(m[2]) }));
  const normal = all.find((x) => x.p === 760);
  if (!normal) continue;
  const pairs = all.filter((x) => x.p >= 1 && x.p <= 300).map((x) => ({ ...x, sr: Math.log(760 / x.p) / ((normal.c + 273.15) / (x.c + 273.15) - 1) }));
  const ok = pairs.filter((x) => x.sr >= 8 && x.sr <= 25);
  if (ok.length) compounds.push({ name: r.name, tb: normal.c, pairs: ok, sr: median(ok.map((x) => x.sr)) });
}

const estimate = (c, p, sr) => (c + 273.15) * (1 + Math.log(760 / p) / sr) - 273.15;
const fitted = median(compounds.map((x) => x.sr));
const trouton = 88 / 8.314;
// leave one compound out: fit on the others, predict its pairs
const errs = { fitted: [], trouton: [] };
for (const x of compounds) {
  const sr = median(compounds.filter((y) => y !== x).map((y) => y.sr));
  for (const p of x.pairs) {
    errs.fitted.push(estimate(p.c, p.p, sr) - x.tb);
    errs.trouton.push(estimate(p.c, p.p, trouton) - x.tb);
  }
}
const mae = (e) => e.reduce((s, v) => s + Math.abs(v), 0) / e.length;
console.log(`${compounds.length} compounds, ${errs.fitted.length} pairs`);
for (const x of compounds) console.log(`  ${x.sr.toFixed(2)}  ${x.name} (bp ${x.tb} °C, ${x.pairs.length} pair${x.pairs.length > 1 ? 's' : ''})`);
console.log(`fitted ΔS/R = ${fitted.toFixed(2)} (ΔS = ${(fitted * 8.314).toFixed(1)} J/(mol·K)); Trouton ${trouton.toFixed(2)}`);
console.log(`leave-one-compound-out error, °C: fitted median ${median(errs.fitted).toFixed(1)}, mean absolute ${mae(errs.fitted).toFixed(1)}, worst ${Math.max(...errs.fitted.map(Math.abs)).toFixed(0)}`);
console.log(`                         Trouton: median ${median(errs.trouton).toFixed(1)}, mean absolute ${mae(errs.trouton).toFixed(1)}, worst ${Math.max(...errs.trouton.map(Math.abs)).toFixed(0)}`);
