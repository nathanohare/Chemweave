// A compound's boiling point from the values PubChem's sources write out, with the pressure each was
// measured at ("118 °C at 10 mm Hg", "245 °C at 760 mm Hg"), and the estimate at 1 atm of one
// measured only under vacuum. The Analysis panel's reading; the Physical Constants table
// (src/kb/compounds.ts) uses the same estimate. No data files here, so the app loads it cheaply.

/**
 * How a boiling point measured at reduced pressure is carried to 1 atm. Trouton's rule gives the
 * entropy of vaporization at the normal boiling point, about 88 J/(mol·K) (ΔS/R ≈ 10.58; P. W. Atkins
 * and J. de Paula, Physical Chemistry), and the Clausius–Clapeyron equation with a constant ΔS
 * carries a boiling point from one pressure to another, as a boiling point nomograph does. Over a
 * long extrapolation Trouton's value alone overshoots (by a median 20 °C on the compounds below),
 * because the heat of vaporization is larger at the lower temperature: the effective ΔS/R of a pair
 * grows with the distance extrapolated, L = ln(760/P). So ΔS/R = 10.58 + k·L, with k fitted
 * (scripts/kb/calibrate-bp-estimate.mjs, which tests/kb-bp-calibration.test.ts reruns) on the 18
 * compounds whose HSDB records give the boiling point at both 760 mmHg and 1 to 300 mmHg (50 pairs;
 * values the source calls extrapolated or decomposing left out): the median over compounds of each
 * compound's median k is 0.627. Left out of the fit one compound at a time, it predicts their
 * boiling points with a median error of −1 °C and a mean absolute error of 8 °C (7.5 °C from 5 to
 * 20 mmHg, where most of the table's estimates are, but 17 °C from 1 to 5 mmHg); Trouton's value
 * alone: +20 °C and 23 °C. A single fitted constant does as well overall but runs +6 °C high from 5
 * to 20 mmHg and +11 °C from 1 to 5 mmHg.
 */
export const BP_ENTROPY_SLOPE = 0.63;
const TROUTON = 88 / 8.314;
/** What an estimated boiling point's note says about it (after the measurement, never cut). */
export const ESTIMATE_NOTE = 'estimated at 1 atm (760 mmHg) with the Clausius–Clapeyron equation, as a boiling point nomograph does, using Trouton\'s rule with a correction fitted to compounds whose boiling points are known at both pressures. Usually within about 10 °C from 5 mmHg or more; from below 5 mmHg, or for compounds that hydrogen-bond, it can be off by 20 °C or more.';

/**
 * The boiling point at 760 mmHg (°C) estimated from one measured at `mmHg`: the Clausius–Clapeyron
 * equation, ln(760/P) = (ΔS/R)(Tb/T − 1) with ΔH = ΔS·Tb, so Tb = T·(1 + L/(ΔS/R)) in kelvin, where
 * L = ln(760/P) and ΔS/R = 10.58 + `BP_ENTROPY_SLOPE`·L.
 */
export function boilingAtOneAtm(c: number, mmHg: number): number {
  const t = c + 273.15;
  const l = Math.log(760 / mmHg);
  return t * (1 + l / (TROUTON + BP_ENTROPY_SLOPE * l)) - 273.15;
}

/** Near enough to normal pressure (700 to 800 mmHg) to list as the boiling point. */
export const nearNormal = (mmHg: number): boolean => mmHg >= 700 && mmHg <= 800;

/** A boiling point as read: °C at about 1 atm, or worked out at 1 atm (`estimate`) from the measurement in `from`. */
export interface BoilingPoint { c: number; estimate: boolean; from?: { c: number; pressure: string } }

// (a number is up to 6 digits, or thousands with commas, and up to 8 decimals, so a long run of digits costs little)
/** A temperature or a range of them with its unit, on text tidied by `tidy`: "118 °C", "-42 to -41 °C", "388 K". */
const TEMPERATURE = /([-−]?(?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?)(?: ?(?:to|[-–−]) ?[-−]?((?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?))?(?: ?°| ?deg(?:rees?)?\.?)? ?([CFK])(?![A-Za-z])/g;
/** A pressure or a range of them: "10 mm Hg", "10-12 Torr", "1.5e-3 mbar". */
const PRESSURE = /((?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?(?:e-?\d{1,3})?)(?: ?(?:to|[-–−]) ?((?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?))? ?\[?(mm of mercury|mm mercury|mm ?Hg|torr|mbar|hPa|kPa|MPa|Pa|atm|bar|psia?|mm(?! ?[a-z]))(?![A-Za-z])/i;
/** Said to be under vacuum, or a pressure in a form not read here: the value beside it isn't an ordinary boiling point. */
const REDUCED = /vacuum|vacuo|reduced pressure|\d ?(?:mm\b|m?torr|[mµμu]?bar\b|k?pa\b|psi)|10 ?[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/i;

/** mmHg in one of a unit (NIST SP 811, appendix B.8: 1 atm = 101.325 kPa = 760 mmHg, 1 psi = 6.894757 kPa). */
function mmHgPer(unit: string): number {
  // (millipascals told from megapascals by their case)
  if (unit === 'mPa') return 7.50062e-6;
  const u = unit.toLowerCase();
  const by: Record<string, number> = { mbar: 0.750062, hpa: 0.750062, kpa: 7.50062, mpa: 7500.62, pa: 0.00750062, atm: 760, bar: 750.062, psi: 51.7149, psia: 51.7149 };
  return by[u] ?? 1;
}

const toC = (v: number, unit: string): number => (unit === 'F' ? ((v - 32) * 5) / 9 : unit === 'K' ? v - 273.15 : v);
const toNum = (s: string): number => Number(s.replace('−', '-').replace(/,/g, ''));

/** The text with its spaces single, a tolerance ("± 2", "+/- 4", "+ or - 2") taken out and a power of ten as one number ("1X10-3" as 1e-3), and a number that starts at its point with its zero (".5" as 0.5). */
function tidy(text: string): string {
  return text.replace(/\s+/g, ' ')
    .replace(/(^|[^\d\p{L}])\.(?=\d)/gu, '$10.')
    .replace(/ ?(?:±|\+ ?\/? ?[-−]|\+ ?or ?[-−]|plus or minus) ?[\d,]{1,9}(?:\.\d{1,8})?/gi, '')
    .replace(/(\d) ?[x×] ?10 ?\^? ?([-−]?)(\d{1,3})(?=[ \]]|[a-z])/gi, (_m, a: string, sign: string, e: string) => `${a}e${sign ? '-' : ''}${e}`);
}

interface Reading { c: number; /** null: none given; NaN: under vacuum, or a pressure that couldn't be read. */ mmHg: number | null; pressure: string }

/** The boiling points one text gives, each with the pressure written with it. */
function readings(text: string): Reading[] {
  const out: Reading[] = [];
  // (a clause at a time, so one value's pressure is never another's; a vapor pressure is another property)
  for (const clause of tidy(text).split(/;|\bvapou?r\b/i)) {
    // (a decimal comma, "78,5 °C", is not read rather than read wrong; nor is a number inside a word or a longer number)
    const all = [...clause.matchAll(TEMPERATURE)].filter((m) => !/\d[.,−-]?$|[A-Za-z]$/.test(clause.slice(0, m.index)));
    for (let k = 0; k < all.length; k++) {
      const m = all[k], unit = m[3].toUpperCase(), c = toC(toNum(m[1]), unit);
      const before = clause.slice(k ? all[k - 1].index + all[k - 1][0].length : 0, m.index);
      // ("10 mm Hg at 25 °C", "specific gravity 1.03 at 20 °C/4 °C", "loses water at 100 °C": the
      // temperature something else was measured at or happens at, not a boiling point; "decomposes at 200 °C" is read, as the Physical Constants table reads it)
      if (/(?:^|[^a-z])(?:at|@) ?$/i.test(before) && !/(?:boils|distill?s|subl[a-z]{0,6}|decomposes|explodes|\bb\.?p\.?|boiling point) (?:at|@) ?$/i.test(before)) continue;
      if (k && /^ ?\/ ?$/.test(before) && all[k - 1][3].toUpperCase() === unit) continue;
      // the text about this reading: up to the next one, passing over the same value in another unit ("212 °F (100 °C) at 760 mm Hg")
      let n = k + 1;
      while (n < all.length && all[n][3].toUpperCase() !== unit && Math.abs(toC(toNum(all[n][1]), all[n][3].toUpperCase()) - c) <= 1.5) n++;
      const own = clause.slice(m.index + m[0].length, all[n]?.index ?? clause.length);
      // (or the pressure said first: "at 10 mm Hg: 118 °C", "760 mm Hg, 245 °C"; not one that is the reading before's)
      const p = PRESSURE.exec(own) ?? (k === 0 || out.length === 0 ? PRESSURE.exec(before) : null);
      let mmHg: number | null = null, pressure = '';
      if (p) {
        const lo = toNum(p[1]), hi = p[2] === undefined ? lo : toNum(p[2]);
        // (a range of temperatures goes with a range of pressures end by end, so its first with the first; one
        // temperature goes with the middle of the range. "10-3 mm Hg" is a power of ten, not a range)
        mmHg = hi < lo ? NaN : (m[2] === undefined ? (lo + hi) / 2 : lo) * mmHgPer(p[3]);
        pressure = p[0].replace(/[[\]]/g, '').trim();
        // (a gauge pressure isn't the pressure it boiled at)
        if (/^ ?\(?(?:g\b|gauge|gage)/i.test((PRESSURE.exec(own) ? own : before).slice(p.index + p[0].length))) mmHg = NaN;
      } else if (REDUCED.test(own) || /vacuum|vacuo|reduced pressure/i.test(before)) mmHg = NaN;
      out.push({ c, mmHg, pressure });
      k = n - 1;
    }
  }
  return out;
}

/**
 * The boiling point from the texts PubChem's sources give: one said to be at about 1 atm first, then
 * one with no pressure given, then the estimate at 1 atm from the one at the highest pressure. Null
 * when there is none, or only one that can't be carried to 1 atm: from below 1 mmHg (the
 * extrapolation runs hundreds of degrees), at a pressure that couldn't be read, or of a compound
 * that decomposes.
 */
export function readBoilingPoint(texts: string[]): BoilingPoint | null {
  const all = texts.flatMap((t) => readings(t).map((r) => ({ ...r, breaks: /decompos|explodes/i.test(t) })));
  const plain = all.find((r) => r.mmHg !== null && nearNormal(r.mmHg)) ?? all.find((r) => r.mmHg === null);
  if (plain) return { c: plain.c, estimate: false };
  const low = all.filter((r) => r.mmHg !== null && r.mmHg >= 1 && !r.breaks);
  if (!low.length) return null;
  const best = low.reduce((x, y) => (Math.abs(Math.log(y.mmHg! / 760)) < Math.abs(Math.log(x.mmHg! / 760)) ? y : x));
  return { c: boilingAtOneAtm(best.c, best.mmHg!), estimate: true, from: { c: best.c, pressure: best.pressure } };
}
