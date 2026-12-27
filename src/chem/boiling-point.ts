// A compound's boiling point from the values PubChem's sources write out, with the pressure each was
// measured at ("118 °C at 10 mm Hg", "245 °C at 760 mm Hg"), and the estimate at 1 atm of one
// measured only under vacuum. The Analysis panel's reading; the Physical Constants table
// (src/kb/compounds.ts) uses the same estimate. No data files here, so the app loads it cheaply.

import { trimEndWhere } from '../text/space-runs';
import { WITH_DENIED, changeAt, deniedAt, joinedMinus, plainDegrees, saysItBreaksDown, type Change } from './source-values';

/**
 * How a boiling point measured at reduced pressure is carried to 1 atm. Trouton's rule gives the
 * entropy of vaporization at the normal boiling point, about 88 J/(mol·K) (ΔS/R ≈ 10.58; P. W. Atkins
 * and J. de Paula, Physical Chemistry), and the Clausius–Clapeyron equation with a constant ΔS
 * carries a boiling point from one pressure to another, as a boiling point nomograph does. Over a
 * long extrapolation Trouton's value alone overshoots (by a median 18 °C on the compounds below),
 * because the heat of vaporization is larger at the lower temperature: the effective ΔS/R of a pair
 * grows with the distance extrapolated, L = ln(760/P). So ΔS/R = 10.58 + k·L, with k fitted
 * (scripts/kb/calibrate-bp-estimate.mjs, which tests/kb-bp-calibration.test.ts reruns) on the 17
 * compounds whose HSDB records give the boiling point at both 760 mmHg and 1 to 300 mmHg (44 pairs;
 * values the source calls extrapolated or decomposing, "dec." too, left out): the median over compounds of each
 * compound's median k is 0.610. Left out of the fit one compound at a time, it predicts their
 * boiling points with a median error of −1 °C and a mean absolute error of 8 °C (8 °C from 5 to
 * 20 mmHg, where most of the table's estimates are, but 17 °C from 1 to 5 mmHg); Trouton's value
 * alone: +18 °C and 22 °C. A single fitted constant does as well overall but runs +6 °C high from 5
 * to 20 mmHg and +11 °C from 1 to 5 mmHg.
 */
export const BP_ENTROPY_SLOPE = 0.61;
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

/** Whether a boiling point measured at this pressure can be carried to 1 atm: from 1 mmHg up to 2 atm. The estimate is fitted below 1 atm, so just above it, where it moves a value by a few degrees, it still serves; from 50 atm it would give a number far off. */
export const carriedToOneAtm = (mmHg: number): boolean => mmHg >= 1 && mmHg <= 1520;

/** A boiling point as read: °C at about 1 atm, or worked out at 1 atm (`estimate`) from the measurement in `from`; `how`: what else the compound does at that temperature, or does there instead of boiling. */
export interface BoilingPoint { c: number; estimate: boolean; how?: Change; from?: { c: number; pressure: string } }

// (a number is up to 6 digits, or thousands with commas, and up to 8 decimals, so a long run of digits costs little)
/** A temperature or a range of them with its unit, on text tidied by `tidy`: "118 °C", "-42 to -41 °C", "388 K". */
const TEMPERATURE = /([-−]?(?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?)(?: ?(?:to|[-–−]) ?[-−]?((?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?))?(?: ?°| ?deg(?:rees?)?\.?)? ?([CFK])(?![A-Za-z])/g;
/** The same at the start of a text. */
const TEMPERATURE_FIRST = /^[-−]?(?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?(?: ?(?:to|[-–−]) ?[-−]?(?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?)?(?: ?°| ?deg(?:rees?)?\.?)? ?[CFK](?![A-Za-z])/;
/** A pressure or a range of them: "10 mm Hg", "10-12 Torr", "1.5e-3 mbar". */
const PRESSURES = /((?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?(?:e[-+]?\d{1,3})?)(?: ?(?:to|[-–−]) ?((?:\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,8})?))? ?\[?(mm of mercury|mm mercury|mm(?: ?| of )Hg|cm ?Hg|in\.? ?Hg|(?:[uµμ]m|micromet(?:er|re)s?(?: of)?) ?(?:Hg|mercury)|microns?(?: ?Hg|(?! ?-?(?:filt|pore|sieve|mesh|partic|powder|membrane|syringe|frit|film|column|silica|size|thick)))|m?torr|mbar|hPa|kPa|MPa|Pa|atmospheres?|atm|barg?|psi[ag]?|mm(?! ?(?!pressure)[a-z]))(?![A-Za-z])\]?/gi;
/** The first pressure in a text, or null. */
const pressureIn = (text: string): RegExpExecArray | null => text.matchAll(PRESSURES).next().value ?? null;
/** The first pressure in a text that is no length: the 0.1 atm of "(2 mm × 5 mm) at 0.1 atm"; or null. */
const pressureNotLength = (text: string): RegExpExecArray | null => [...text.matchAll(PRESSURES)].find((m) => !ofLength(text, m)) ?? null;
/** A pressure in mmHg written against "bp" as its subscript, "bp10 118 °C", "b.p.12: 98 °C", at the end of the text before the temperature. */
const BP_SUBSCRIPT = /\bb\.?p\.?(\d{1,3}(?:\.\d{1,3})?)(?: ?[-–] ?\d{1,3}(?:\.\d{1,3})?)? ?[:=,]? ?$/i;
/** What says after a pressure that it was read off a gauge: "psi (gauge)", "10 mm Hg, gauge", "10 mm Hg pressure gauge", "[10 mm Hg], gauge". */
export const GAUGE_AFTER = /^ ?[)\]]? ?,? ?\(?(?:pressure\)?,? ?\(?)?(?:gauge|gage|g\b(?! ?\/))/i;
/** A length's word after a comma, "3 mm, capillary", or its other side, "2 mm × 5 mm"; not "10 mm, short path", a still's pressure. */
const LENGTH_NEXT = /^ ?(?:, ?(?:capillar(?:y|ies)|tub(?:e|ing)|cuvette|bore|diam(?:eter)?|i\.? ?d|o\.? ?d)(?![a-z])|[x×] ?\d)/i;
/** The pressure a text starts with, in mmHg (NaN: a gauge pressure, or a power of ten that lost its raised digits), and how long it is; or null. Of a range its middle, or its first with a range of temperatures (`ranged`). */
export function pressureAtStart(text: string, ranged = false): { mmHg: number; length: number } | null {
  const m = pressureIn(text.slice(0, 80));
  if (!m || m.index !== 0 || (/^mm\]?$/i.test(m[3]) && LENGTH_NEXT.test(text.slice(m[0].length)))) return null;
  const lo = toNum(m[1]), hi = m[2] === undefined ? lo : toNum(m[2]);
  const gauge = GAUGE_AFTER.test(text.slice(m[0].length));
  return { mmHg: hi < lo || gauge ? NaN : (ranged ? lo : (lo + hi) / 2) * mmHgPer(m[3]), length: m[0].length };
}
/** Words that a length in mm is of, before or after it: "capillary 3 mm", "3 mm tube". */
const OF_LENGTH = /\b(?:capillar(?:y|ies)|tubes?|tubing|columns?|cells?|cuvette|path|layers?|thick(?:ness)?|bore|film|diam(?:eter)?|i\.? ?d|o\.? ?d|long|wide|length|width)\b/i;
/** A still named after its pressure, "10 mm, short path": no length's word. */
const STILL = /^[\s,;()]{0,4}(?:short[- ]path|(?:thin|falling|wiped)[- ]film)/i;
/** And before it, "short path, 10 mm". */
const STILL_BEFORE = /(?:short[- ]path|(?:thin|falling|wiped)[- ]film)(?:(?: (?:still|distillation|evaporator))[\s,;:()]{0,4}|[\s,;()]{0,4})$/i;
/** Whether the bare "mm" found beside a temperature is a length, "capillary 3 mm: 100 °C", "100 °C (capillary 3 mm)". */
const ofLength = (text: string, m: RegExpExecArray): boolean => /^mm$/i.test(m[3]) && (OF_LENGTH.test(text.slice(Math.max(0, m.index - 60), m.index).replace(STILL_BEFORE, '').slice(-24)) || OF_LENGTH.test(text.slice(m.index + m[0].length, m.index + m[0].length + 60).replace(STILL, '').slice(0, 16)) || /^ ?[x×] ?\d/i.test(text.slice(m.index + m[0].length)) || /\d ?(?:mm ?)?[x×] ?$/i.test(text.slice(Math.max(0, m.index - 12), m.index)));
/** A length in mm with its word before it, "capillary 3 mm", which is no pressure; the pressure of a still can stand after "short path", "thin film" or "Vigreux column". */
const LENGTH_SAID = /\b(?:capillar(?:y|ies)|tubes?|tubing|cells?|cuvette|bore|diam(?:eter)?|i\.? ?d\.?|o\.? ?d\.?) ?(?:of |[:=] ?)?\d{1,4}(?:\.\d{1,3})? ?mm(?![a-z]| ?(?:hg|mercury|of|pressure))/gi;
/** The sides of something, "2 mm × 5 mm", "2 × 5 mm"; not a power of ten that lost its raised digits, "1 x 102 mm", nor "2 x 1000 mm". */
const SIDES = /\d{1,4}(?:\.\d{1,3})? ?(?:mm ?[x×]|[x×](?! ?10\d{0,3}(?!\d))) ?\d{1,4}(?:\.\d{1,3})?(?: ?(?:mm ?)?[x×] ?\d{1,4}(?:\.\d{1,3})?)? ?mm(?![a-z]|[ ./(,[-]{0,2}(?:hg|mercury|of|pressure))/gi;
/** The text without such lengths (the size of a film is left: what is distilled as a film is distilled under vacuum). */
export const withoutLengths = (text: string): string => (/\bfilm\b|\bshort[- ]path/i.test(text) ? text : text.replace(SIDES, ' ')).replace(LENGTH_SAID, ' ');
/**
 * The same before a temperature, where a bare "mm" is a pressure only when something says so: a colon or "pressure" after it, or
 * "bp", "boiling point", "pressure", "at" or "under" straight before it ("bp (10 mm) 100 °C", "pressure 3 mm, 100 °C").
 */
const isLength = (text: string, m: RegExpExecArray): boolean => ofLength(text, m) || (/^mm$/i.test(m[3]) && !/:\s?$|pressure/i.test(text.slice(m.index)) && !/(?:\bb\.? ?p\.?|\bboil(?:s|ing(?: point)?)|\bpressure(?: of)?|\bat|@|\bunder) ?[:=,]? ?\(? ?$/i.test(text.slice(0, m.index)));
/**
 * The pressure in mmHg written right before a temperature, at the end of the text before it: "bp10 ", "at 10 mm Hg: ". After
 * another temperature (`later`) only with a colon, as "100 °C at 10 mm Hg, 250 °C" has the first one's there. Null when none.
 */
export function pressureBefore(before: string, later: boolean, ranged = false): number | null {
  const t = before.slice(-80).replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050)), sub = BP_SUBSCRIPT.exec(t);
  if (sub) return toNum(sub[1]);
  const raised = !later || /: ?$/.test(t) ? raisedBefore(t) : null;
  if (raised !== null) return raised;
  if (/(?:^|[^A-Za-z])vapou?r/i.test(t)) return null;
  const all = [...t.matchAll(PRESSURES)], m = all[all.length - 1];
  if (!m) return null;
  if (!(later ? /^ ?\]? ?\)?(?:,? ?\(?(?:gauge|gage|g)\)?)?(?:,? ?\(?pressure\)?(?:,? ?\(?(?:gauge|gage|g)\)?)?)?\)? ?: ?$/i : /^ ?\]? ?\)?(?:,? ?\(?(?:gauge|gage|g)\)?)?(?:,? ?\(?pressure\)?(?:,? ?\(?(?:gauge|gage|g)\)?)?)?\)? ?[:,=]? ?$/i).test(t.slice(m.index + m[0].length))) return null;
  if (/[\d×^*⁻] ?$|\d ?[.,+−-]$/.test(t.slice(0, m.index))) return NaN;
  // (".5 mm Hg" or "-10 mm Hg" is one that can't be read; "foo,10 mm Hg" and "b.p.10 mm Hg" are read)
  if (/[+−-]$|(?:^|[^A-Za-z])\.$/.test(t.slice(0, m.index))) return NaN;
  if (isLength(t, m)) return null;
  return pressureAtStart(t.slice(m.index), ranged)?.mmHg ?? null;
}
/** A pressure written with a power of ten at the end of the text before a temperature: "1.0×10⁻³ mm Hg: ", "10⁵ Pa, ", "1.013×10^5 Pa: ". */
const RAISED_BEFORE = /(?:(\d{1,4}(?:\.\d{1,4})?) ?[x×*·] ?|^|[^\w.])10 ?(?:\^ ?([-−–+]?\d{1,2})|([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})|([-−–+]\d{1,2})) ?\[?(mm(?: ?| of )(?:Hg|mercury)|mm|cm ?Hg|in\.? ?Hg|[uµμ]m ?(?:Hg|mercury)|m?torr|[mµμu]?bar|barg|psi[ag]?|[hkM]?Pa|atm|microns?(?: ?Hg)?)(?![A-Za-z])([^;\d°]{0,20}?)[:,=]? ?$/i;
/** That pressure in mmHg (NaN: a gauge pressure, or a unit not read), or null. */
function raisedBefore(before: string): number | null {
  const m = RAISED_BEFORE.exec(before.slice(-80));
  // ("10-12 Torr" alone is a range, "1.0×10-3 Torr" a power of ten)
  if (!m || (m[4] && !m[1])) return null;
  if (/gauge|gage|\bg\b/i.test(m[6]) || /^[µμu]bar$/i.test(m[5])) return NaN;
  const power = (m[2] ?? m[4] ?? [...m[3]].map((c) => (c === '⁻' ? '-' : c === '⁺' ? '' : String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)))).join('')).replace(/[−–]/, '-');
  return Number(m[1] ?? 1) * 10 ** Number(power) * mmHgPer(m[5]);
}
/** Said to be under vacuum, or a pressure in a form not read here: the value beside it isn't an ordinary boiling point. */
const REDUCED = /vacuum|vacuo|reduced pressure|\d ?(?:mm\b(?!, ?(?:capillar|tub(?:e|ing)|cuvette|bore|diam|i\.? ?d\b|o\.? ?d\b)| (?:capillar|tub(?:e|ing)|columns?\b|cells?\b|cuvette|path|layer|thick|bore|film|diam|plate|i\.? ?d\b|o\.? ?d\b|long\b|wide\b|length|width|mesh))|m?torr|[mµμu]?bar\b|k?pa\b|psi)|(?:^|[^\d.])0?\.[0-8]\d{0,8} ?atm|10 ?[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/i;

/** mmHg in one of a unit (NIST SP 811, appendix B.8: 1 atm = 101.325 kPa = 760 mmHg, 1 psi = 6.894757 kPa; an inch is 25.4 mm, a micron of mercury 0.001 mm). */
function mmHgPer(unit: string): number {
  // (millipascals told from megapascals by their case)
  if (unit === 'mPa') return 7.50062e-6;
  // (a gauge pressure isn't the one it boiled at)
  if (/^(?:psig|barg)$/i.test(unit)) return NaN;
  const u = unit.toLowerCase().replace(/[ .]/g, '').replace(/^atmospheres?$/, 'atm');
  if (/^(?:[uµμ]m(?:hg|mercury)|micromet.*|microns?(?:hg)?|mtorr)$/.test(u)) return 0.001;
  const by: Record<string, number> = { mbar: 0.750062, hpa: 0.750062, kpa: 7.50062, mpa: 7500.62, pa: 0.00750062, atm: 760, bar: 750.062, psi: 51.7149, psia: 51.7149, cmhg: 10, inhg: 25.4 };
  return by[u] ?? 1;
}

const toC = (v: number, unit: string): number => (unit === 'F' ? ((v - 32) * 5) / 9 : unit === 'K' ? v - 273.15 : v);
const toNum = (s: string): number => Number(s.replace('−', '-').replace(/,/g, ''));

/** The text with its spaces single, a tolerance ("± 2", "+/- 4", "+ or - 2") taken out and a power of ten as one number ("1X10-3" as 1e-3, "2X10+1" as 2e1; "1 x 105 Pa", whose raised digits were lost, as 1e5), subscript digits as plain ones ("bp₁₀"), and a number that starts at its point with its zero (".5" as 0.5). */
function tidy(text: string): string {
  return joinedMinus(plainDegrees(text).replace(/\s+/g, ' '))
    .replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050))
    .replace(/(^|[^\d\p{L}])\.(?=\d)/gu, '$10.')
    .replace(/ ?(?:±|\+ ?\/? ?[-−]|\+ ?or ?[-−]|plus or minus) ?[\d,]{1,9}(?:\.\d{1,8})?/gi, '')
    .replace(/(\d) ?[x×] ?10 ?\^? ?([-−+]?)(?!0)(\d{1,3})(?=[ \]]|[a-z])/gi, (_m, a: string, sign: string, e: string) => `${a}e${sign && sign !== '+' ? '-' : ''}${e}`);
}

/** What stands between a temperature and the same one in another unit: "100 °C (212 °F", "100 °C or 212 °F", "(212 °F); 373 K". */
const SAME_AGAIN = /^\)?\s?(?:[(/=,;]|\bor\b)\s?$/i;
/** What stands between that and its pressure: "(212 °F), (10 mm Hg)", "or 212 °F at 10 mm Hg". No ";": what follows one is another value. */
const TO_PRESSURE = /^\)?\s?[,/]?\s?[([]?\s?(?:(?:at|@|under)\s?(?:a pressure of\s)?)?[([]?\s?/i;
/** What follows a pressure that is not this boiling point's: "10 mm Hg at 25 °C", "10 mm Hg (approx. 25 °C)" and "10 mm Hg vapor pressure" are its vapor's, "10 mm Hg: 40 °C" the next one's. What the compound does at another temperature, "10 mm Hg, decomposes at 150 °C", is no such thing. */
const OF_ANOTHER = /^(?! ?[)\]]? ?,? ?[(\[]? ?(?:and |with |slowly |may |it |also ){0,3}(?:dec\b|decomp|subl|explo|polymeri|melt|m\.? ?p\b|flash|auto-?ignit)) ?[)\]]? ?(?::|[^;(\d]{0,20}?(?:\(?[^;()\d]{0,12}?(?:[^A-Za-z;\d]|\bP)vapou?r\b|\(? ?(?:\bat|@) ?(?:(?:room|ambient)\b|(?:(?:about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?[-−]?\d{1,4}(?:\.\d{1,3})? ?(?:°|deg|[CFK]\b|to\b|[-–−]))|[(,] ?(?:(?:room|ambient) temp|r\.? ?t\b|(?:(?:about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?[-−]?\d{1,4}(?:\.\d{1,3})?(?: ?(?:to|[-–−]) ?[-−]?\d{1,4}(?:\.\d{1,3})?)? ?(?:°|deg[a-z.]{0,5})? ?[CFK]\b(?! ?(?:at\b|@|(?:[(\/=]|or\b)(?! ?[-−]?\d{1,4}(?:\.\d{1,3})?(?: ?(?:to|[-–−]) ?[-−]?\d{1,4}(?:\.\d{1,3})?)? ?(?:°|deg[a-z.]{0,5})? ?[CFK]\b ?\)?(?: ?\(\d{4}\))?(?:$|[;.]|,(?! ?\d))))))))/i;
/** The two ends of a temperature read by TEMPERATURE in °C, the second with its own sign. */
function endsInC(m: RegExpExecArray): number[] {
  const unit = m[3].toUpperCase(), lo = toC(toNum(m[1]), unit);
  return m[2] === undefined ? [lo] : [lo, toC((/(?:to|[-–−]) ?[-−]$/.test(m[0].slice(0, m[0].indexOf(m[2], m[1].length))) ? -1 : 1) * toNum(m[2]), unit)];
}
/** Whether the temperature at `k` has a pressure before it, "760 mm Hg: 100 °C" or "760 mm Hg; 100 °C", also with itself in another unit between, "760 mm Hg: 100 °C (212 °F)". With ";" only a normal pressure that starts the text: after another temperature it is that one's. */
function hasItsOwn(text: string, all: RegExpExecArray[], k: number): boolean {
  let i = k;
  // bounded: a temperature is written in at most three units
  for (let n = 0; n < 2 && i > 0; n++) {
    const [p, a] = [all[i - 1], all[i]], [x, y] = [endsInC(p), endsInC(a)], between = text.slice(p.index + p[0].length, a.index);
    // (what follows a ";" is another value, with no part in the pressure before that)
    if (p[3].toUpperCase() === a[3].toUpperCase() || between.includes(';') || !SAME_AGAIN.test(between) || x.length !== y.length || x.some((c, j) => Math.abs(c - y[j]) > 1.5)) break;
    i--;
  }
  const from = i > 0 ? all[i - 1].index + all[i - 1][0].length : 0, a = all[i];
  const before = text.slice(Math.max(from, a.index - 80), a.index);
  return pressureBefore(before, i > 0, a[2] !== undefined) !== null
    || (i === 0 && nearNormal(pressureBefore(before.replace(/; ?$/, ': '), false, a[2] !== undefined) ?? 0));
}
/**
 * A text without the same temperature in a second (and third) unit where a reduced pressure follows it, "100 °C (212 °F), (10 mm Hg)" as
 * "100 °C, (10 mm Hg)", so that it reads as with one unit; the °C is kept. One reader for the Analysis panel and the Physical Constants table.
 */
export function inOneUnit(text: string): string {
  let out = text;
  const all = [...text.matchAll(TEMPERATURE)];
  // (from the last back, so that the places before stay what they were; bounded: once for each temperature)
  for (let k = all.length - 1; k > 0; k--) {
    const a = all[k - 1], b = all[k], end = a.index + a[0].length, between = text.slice(end, b.index);
    if (a[3].toUpperCase() === b[3].toUpperCase() || !SAME_AGAIN.test(between) || /[\w.,]/.test(text.charAt(a.index - 1))) continue;
    const [x, y] = [endsInC(a), endsInC(b)];
    if (x.length !== y.length || x.some((c, i) => Math.abs(c - y[i]) > 1.5)) continue;
    // ("760 mm Hg: 100 °C; 210 °F at 695 mm Hg": the first has a pressure of its own, before it)
    if (between.includes(';') && hasItsOwn(text, all, k - 1)) continue;
    // (what stands there now: the one after it can have been taken out before)
    const now = TEMPERATURE_FIRST.exec(out.slice(b.index)), rest = out.slice(b.index + (now?.[0].length ?? 0));
    if (!now) continue;
    const past = rest.slice(TO_PRESSURE.exec(rest)![0].length), p = pressureAtStart(past, x.length > 1);
    // (at normal pressure nothing is wrong with either)
    if (p !== null && (nearNormal(p.mmHg) || OF_ANOTHER.test(past.slice(p.length)))) continue;
    // (a power of ten, "1.5X10-3 mm Hg", is told but not read here)
    const raised = p === null ? RAISED_PRESSURE.exec(past) : null;
    if (p === null && !/^(?:in )?(?:vacuo|(?:high )?vacuum|reduced pressure)/i.test(past) && (!raised || OF_ANOTHER.test(past.slice(raised[0].length)))) continue;
    // ("(212 °F, 10 mm Hg)": its bracket goes on around the pressure)
    const open = between.trimEnd().endsWith('('), after = open ? (rest.startsWith(')') ? rest.slice(1) : ` (${rest.replace(/^[\s,]{1,3}/, '')}`) : rest;
    out = out.slice(0, a.index) + (/C$/i.test(now[0]) ? now[0] : a[0]) + (between.startsWith(')') ? ')' : '') + after;
  }
  return out;
}

interface Reading { c: number; /** null: none given; NaN: under vacuum, or a pressure that couldn't be read. */ mmHg: number | null; pressure: string; /** The temperature it decomposes or explodes at, not one it is said to boil at; or the one it is said to sublime at. */ breaksAt: boolean; how?: Change }

/** A pressure with raised digits, or with a power of ten that lost them, at the start of a text: "1.5 × 10⁻³ mm Hg", "1.5 x 102 Pa". */
const RAISED_PRESSURE = /^(?:(?:\d{1,4}(?:\.\d{1,4})? ?[x×*·] ?)?10 ?(?:\^ ?[-−–+]?\d{1,2}|[⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})|\d{1,4}(?:\.\d{1,4})? ?[x×*·] ?10 ?[-−–+]?\d{1,2}) ?\[?(?:mm(?: ?| of )(?:Hg|mercury)|mm|cm ?Hg|in\.? ?Hg|(?:[uµμ]m|micromet(?:er|re)s?(?: of)?) ?(?:Hg|mercury)|microns?(?: ?Hg)?|m?torr|m?bar|barg|[hkM]?Pa|atmospheres?|atm|psi[ag]?)(?![A-Za-z])\]?/i;
/** A bare "mm" that is a vapor pressure by what follows: "10 mm at 25 °C", "10 mm (vapor pressure)". */
const BARE_MM = /^(?:\d{1,3}(?:,\d{3})+|\d{1,4})(?:\.\d{1,3})?(?:e[-+]?\d{1,3})?(?: ?(?:to|[-–−]) ?\d{1,4}(?:\.\d{1,3})?)? ?mm(?= ?(?:at\b|@|,? ?\(?(?:sat(?:urated|\.)? )?(?:P_?)?vapou?r))/i;
/** How long the pressure is that a text starts with; 0: none. */
const pressureLength = (text: string): number => {
  if (/^\.\d/.test(text)) return Math.max(0, pressureLength(`0${text}`) - 1);
  const m = pressureIn(text);
  return m?.index === 0 ? m[0].length : (RAISED_PRESSURE.exec(text) ?? BARE_MM.exec(text))?.[0].length ?? 0;
};
/** What leads from a vapor pressure to the temperature it was measured at: " at ", " (approx. ", " (". */
const TO_ITS_TEMPERATURE = /^ ?(?:(?:at|@) ?(?:(?:about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?|\( ?(?:(?:at|@|about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?)(?=\d)/i;
/** The temperature a text starts with, whatever case its unit is in, or null. */
function temperatureFirst(text: string): { c: number[]; length: number } | null {
  const m = text.slice(0, 60).replace(/(° ?|deg[a-z.]{0,5} ?)([cfk])(?![a-z])/gi, (_, to: string, unit: string) => to + unit.toUpperCase()).matchAll(TEMPERATURE).next().value;
  return m?.index === 0 ? { c: endsInC(m), length: m[0].length } : null;
}
/** The temperature a text starts with after "at" or "(approx.", in °C, and what follows it and the same one in another unit, " (77 °F)" or " / 77 °F"; or null. */
function itsTemperature(text: string): { c: number[]; rest: string } | null {
  const lead = TO_ITS_TEMPERATURE.exec(text), m = lead && temperatureFirst(text.slice(lead[0].length));
  if (!lead || !m) return null;
  let rest = text.slice(lead[0].length + m.length);
  const to = /^ ?[(/] ?(?=\d)/.exec(rest)?.[0].length ?? 0, again = to ? temperatureFirst(rest.slice(to)) : null;
  if (again && again.c.length === m.c.length && again.c.every((c, i) => Math.abs(c - m.c[i]) <= 1.5)) rest = rest.slice(to + again.length).replace(/^ ?\)/, '');
  return { c: m.c, rest: rest.replace(/^\)/, '') };
}
/**
 * How much of a text after a pressure says that it is a vapor pressure, with the temperature given for it: ", vapor pressure",
 * " (vapor pressure, 25 °C)", " vapor pressure measured at 25 °C"; 0 when it doesn't, as "vapor density", or may name another value.
 */
function vaporSaid(text: string): number {
  const m = /^( ?, ?| ?\(| )(?:sat(?:urated|\.)? )?(?:P_?)?vapou?r(?: (pressure|tension)\b| press\.)?(?![a-z])/i.exec(text);
  if (!m) return 0;
  const rest = text.slice(m[0].length), named = /pressure|press\.|tension/i.test(m[0]);
  const measured = named ? /^(?: (?:measured|determined|given))?/i.exec(rest)![0].length : 0;
  const its = itsTemperature(rest.slice(measured)) ?? (/^, ?(?=\d)/.test(rest) ? itsTemperature(rest.replace(/^, ?/, '(')) : null);
  const left = its ? its.rest : rest.slice(measured);
  // (", vapor pressure not known" is about another value; "10 mm Hg vapor pressure, colorless" is not)
  if (!/^ ?(?:$|[),;.\]])/.test(left) && (!named || m[1].includes(','))) return 0;
  return hasPressureAfter(left, true) ? 0 : text.length - left.length;
}
/**
 * Whether what follows, up to the next temperature, has a pressure or a vacuum that can be of what stands before it: " at 5 mm Hg", ": 0.1 mm Hg",
 * " in high vacuum". Not a vapor pressure of its own, ", 20 mm Hg at 30 °C", nor one for the next temperature, ", 5 mm Hg: 80 °C" (either is, when `any`).
 */
function hasPressureAfter(rest: string, any = false): boolean {
  const clause = rest.slice(0, 160).split(';')[0], next = clause.matchAll(TEMPERATURE).next().value?.index ?? clause.length;
  const upTo = clause.slice(0, next);
  if (/vacu(?:um|o)\b|reduced pressure/i.test(upTo)) return true;
  // bounded: each number of 160 characters
  for (const d of upTo.matchAll(/\.?\d/g)) {
    if (/[\d.,]$/.test(clause.slice(0, d.index))) continue;
    const n = pressureLength(clause.slice(d.index));
    if (!n) continue;
    const after = clause.slice(d.index + n);
    return any || !/^[\s)]*(?:,|\(|and\b)[\s(]*$/.test(clause.slice(0, d.index)) || !(/^ ?\)? ?:/.test(after) || !!itsTemperature(after) || /^ ?,? ?\(?(?:P_?)?vapou?r pressure/i.test(after));
  }
  return false;
}
/**
 * The text without the vapor pressures given after a comma or a bracket: one said to be that, ", 44 mm Hg (vapor pressure)", and one with
 * about room temperature after it (15 to 30 °C, after a boiling point well above that), ", 10 mm Hg at 25 °C", ", 1.5e-3 Torr (approx. 25 °C)".
 * Only where nothing else can have been meant: a pressure left in too often is safer than a boiling point under vacuum shown as a normal one.
 */
export function withoutVapor(text: string): string {
  let out = '', done = 0, boils = NaN;
  for (const m of text.matchAll(/(?:, ?\(?|\() ?(?=\.?\d)/g)) {
    // (the comma of "1,000 mm Hg")
    if (m.index < done || (m[0] === ',' && /\d/.test(text.charAt(m.index - 1)))) continue;
    const from = m.index + m[0].length, near = text.slice(from, from + 200), n = pressureLength(near);
    if (!n) continue;
    const said = vaporSaid(near.slice(n));
    let end = from + n + said;
    if (!said) {
      const its = itsTemperature(near.slice(n));
      if (!its || hasPressureAfter(its.rest) || Math.min(...its.c) < 15 || Math.max(...its.c) > 30) continue;
      // (a second vapor pressure straight after the first is of the same boiling point)
      const straight = done > 0 && /^[\s)]*$/.test(text.slice(done, Math.min(m.index, done + 9))) && m.index < done + 9, before = text.slice(Math.max(0, m.index - 60), m.index);
      const last = straight ? undefined : [...before.slice(before.lastIndexOf(';') + 1).matchAll(TEMPERATURE)].pop();
      if (last) boils = Math.min(...endsInC(last));
      else if (!straight) continue;
      if (!(boils > Math.max(...its.c) + 10)) continue;
      end = from + near.length - its.rest.length;
    } else boils = NaN;
    out += `${text.slice(done, m.index)}; `;
    done = end;
  }
  return out + text.slice(done);
}
/** A pressure after a comma that a colon gives to the next temperature: the ", 10 mm Hg: " of "100 °C, 10 mm Hg: 120 °C". */
const AHEAD_OF_NEXT = /^ ?\)? ?, ?\(?(?:\d{1,6}(?:\.\d{1,8})?|\.\d{1,8})(?:e-?\d{1,3}| ?[x×] ?10 ?[-−^]{0,2}\d{1,3})?(?: ?(?:to|[-–−]) ?\d{1,6}(?:\.\d{1,8})?)? ?[a-z µμ.]{2,12}\)? ?: ?$/i;
/** Whether the text between two temperatures gives its pressure to the next one, also after a size: " (2 mm × 5 mm), 10 mm Hg: ". */
const forNext = (between: string): boolean => AHEAD_OF_NEXT.test(between) || AHEAD_OF_NEXT.test(withoutLengths(between).replace(/^ ?\)? ?(?:(?:[([]\s{0,3}[)\]]|, )\s{0,2}){1,4}(?=, )/, ''));
/** The text with a ";" before each pressure that a colon gives to the next temperature: "100 °C, 10 mm Hg: 120 °C" as "100 °C; 10 mm Hg: 120 °C". */
export function nextOnesApart(text: string): string {
  let out = '', done = 0, end = 0;
  for (const m of text.matchAll(TEMPERATURE)) {
    const between = text.slice(end, m.index), comma = [...between.matchAll(/,(?!\d{3}(?!\d))/g)].pop()?.index ?? -1;
    if (end && comma >= 0 && forNext(between)) {
      out += `${text.slice(done, end + comma)};`;
      done = end + comma + 1;
    }
    end = m.index + m[0].length;
  }
  return out + text.slice(done);
}
/** The boiling points one text gives, each with the pressure written with it. */
function readings(text: string): Reading[] {
  const out: Reading[] = [];
  // (a clause at a time, so one value's pressure is never another's; a vapor pressure is another property)
  // ("245 °C, 10 mm Hg vapor pressure": that pressure is the vapor's)
  for (const clause of withoutVapor(inOneUnit(tidy(text))).split(/;|(?:^|[^A-Za-z]|\bP)vapou?r\b/i)) {
    // (a decimal comma, "78,5 °C", is not read rather than read wrong; nor is a number inside a word or a longer number)
    const all = [...clause.matchAll(TEMPERATURE)].filter((m) => !/\d[.,−-]?$|[A-Za-z]$/.test(clause.slice(0, m.index)));
    // each temperature with the text before it, back to the last one, and after it, up to the next
    const found: { m: RegExpExecArray; c: number; before: string; own: string; toNext: string; rest: string }[] = [];
    let denied = false;
    for (let k = 0; k < all.length; k++) {
      const m = all[k], unit = m[3].toUpperCase(), c = toC(toNum(m[1]), unit);
      const before = clause.slice(k ? all[k - 1].index + all[k - 1][0].length : 0, m.index);
      // (nor one it is said not to decompose at, "no decomposition below 150 °C")
      denied = deniedAt(before) || (denied && WITH_DENIED.test(before));
      // ("10 mm Hg at 25 °C", "specific gravity 1.03 at 20 °C/4 °C", "loses water at 100 °C": the
      // temperature something else was measured at or happens at, not a boiling point; "decomposes at 200 °C" is read, as the Physical Constants table reads it)
      if (/(?:^|[^a-z])(?:at|@) ?$/i.test(before) && !/(?:boils|distill?s|subl[a-z]{0,6}|decomp(?:oses)?|(?:boils|distill?s|sublimes) with(?:out)? (?:[a-z]{1,12} )?decomposition|explodes|\bb\.?p\.?|boiling point) (?:at|@) ?$/i.test(before)) continue;
      // (nor "triple point (graphite-liquid-gas), 4492 °C")
      if (/triple point/i.test(before) || denied) continue;
      if (k && /^ ?\/ ?$/.test(before) && all[k - 1][3].toUpperCase() === unit) continue;
      // (passing over the same value in another unit, "212 °F (100 °C) at 760 mm Hg")
      let n = k + 1;
      while (n < all.length && all[n][3].toUpperCase() !== unit && Math.abs(toC(toNum(all[n][1]), all[n][3].toUpperCase()) - c) <= 1.5) n++;
      found.push({ m, c, before, own: clause.slice(m.index + m[0].length, all[n]?.index ?? clause.length), toNext: clause.slice(all[n - 1].index + all[n - 1][0].length, all[n]?.index ?? clause.length), rest: clause.slice(m.index + m[0].length, m.index + m[0].length + 160) });
      k = n - 1;
    }
    // Is each pressure written before its temperature ("760 mm Hg: 245 °C, 10 mm Hg: 118 °C") or after
    // it? Before, when every temperature has one before it and none follows the last: the text between two
    // temperatures reads the same either way.
    const pressuresAhead = (before: string): RegExpExecArray[] => [...before.matchAll(PRESSURES)].filter((p) => !isLength(before, p));
    const first = found.length > 0 && found.every((f) => pressuresAhead(f.before).length) && !pressureIn(found[found.length - 1].own);
    let was: ReturnType<typeof changeAt> = null;
    found.forEach(({ m, c, before, own, toNext, rest }, k) => {
      const ahead = pressuresAhead(before), sub = BP_SUBSCRIPT.exec(before);
      // (of two between one temperature and the next, "118 °C at 10 mm Hg, 760 mm Hg: 245 °C", the first is the earlier one's)
      const lead = first || k === 0 || ahead.length > 1 || forNext(before) ? ahead[ahead.length - 1] : undefined;
      // (the last pressure before the next temperature can be that one's; one before it is still this one's, "118 °C at 10 mm Hg (244 °F), 5 mm Hg: 100 °C")
      const mine = k < found.length - 1 && forNext(toNext) ? own.slice(0, own.length - toNext.length) : own;
      const after = first ? null : pressureNotLength(mine), p = after ?? lead;
      let mmHg: number | null = null, pressure = '';
      const raised = after || (k > 0 && !/: ?$/.test(before)) ? null : raisedBefore(before);
      if (raised !== null) {
        mmHg = raised;
        pressure = trimEndWhere(RAISED_BEFORE.exec(before.slice(-80))![0], (c) => ':,='.includes(c) || !c.trim()).trim();
      } else if (p) {
        const text = after ? own : before, lo = toNum(p[1]), hi = p[2] === undefined ? lo : toNum(p[2]);
        // (a range of temperatures goes with a range of pressures end by end, so its first with the first; one
        // temperature goes with the middle of the range. "10-3 mm Hg" is a power of ten, not a range)
        mmHg = hi < lo ? NaN : (m[2] === undefined ? (lo + hi) / 2 : lo) * mmHgPer(p[3]);
        pressure = p[0].replace(/[[\]]/g, '').trim();
        // (a gauge pressure isn't the pressure it boiled at; nor is the end of a longer number one)
        if (GAUGE_AFTER.test(text.slice(p.index + p[0].length)) || /(?:\d[.,]?|[+^*×⁻−-])$/.test(text.slice(0, p.index))) mmHg = NaN;
      } else if (sub) {
        mmHg = toNum(sub[1]);
        pressure = `${sub[1]} mmHg`;
      } else if (REDUCED.test(withoutLengths(mine)) || /vacuum|vacuo|reduced pressure/i.test(before)) mmHg = NaN;
      // (said before the temperature, "decomposes at 200 °C", or right after it, "200 °C (decomposes)", "290 °C with
      // decomposition"; the end of a range has what its start has, "Decomposes at >225 °C and <235 °C")
      const beside = k && /^ ?(?:and|to|or|[-–]) ?[<>~]? ?$/i.test(before) ? was : changeAt(before, rest);
      was = beside;
      // (or after a pressure, "599 °F at 760 mmHg (sublimes)": it boils there, with that)
      const change = beside ?? (after ? changeAt('', rest.slice(after.index + after[0].length).replace(/^\]? ?\)/, '')) : null);
      const breaksAt = !!beside && (beside.only || !/boil|distil|\bb\.?p\b/i.test(before));
      out.push({ c, mmHg, pressure, breaksAt, ...(change ? { how: change.how } : {}) });
    });
  }
  return out;
}

/**
 * The boiling point from the texts PubChem's sources give: one said to be at about 1 atm first, then
 * one with no pressure given, then the estimate at 1 atm from the one at the highest pressure up to it. Null
 * when there is none, or only one that can't be carried to 1 atm: from below 1 mmHg (the
 * extrapolation runs hundreds of degrees) or above normal pressure, at a pressure that couldn't be read, or of a compound
 * that decomposes. The temperature a compound decomposes, sublimes or explodes at is taken only when
 * no text gives one it boils at, under vacuum included, or when it is said to be at 1 atm and the
 * others can't be carried there or are estimated above it; `how` says what happens there.
 */
export function readBoilingPoint(texts: string[]): BoilingPoint | null {
  const all = texts.flatMap((t) => { const breaks = saysItBreaksDown(t); return readings(t).map((r) => ({ ...r, breaks })); });
  const boils = all.filter((r) => !r.breaksAt);
  const from = boils.length ? boils : all;
  const as = (r: Reading): BoilingPoint => ({ c: r.c, estimate: false, ...(r.how ? { how: r.how } : {}) });
  const plain = from.find((r) => r.mmHg !== null && nearNormal(r.mmHg)) ?? from.find((r) => r.mmHg === null);
  if (plain) return as(plain);
  // (nor is a sublimation temperature carried to 1 atm: Trouton's rule is for a liquid boiling)
  const low = from.filter((r) => r.mmHg !== null && carriedToOneAtm(r.mmHg) && !r.breaks && r.how !== 'sublimes');
  // (one it boils or decomposes at with 1 atm said, "243.5 °C, decomp (760 mm Hg); 173.5 °C at 100 mm Hg")
  const broken = all.find((r) => r.breaksAt && r.mmHg !== null && nearNormal(r.mmHg)), instead = broken ? as(broken) : null;
  if (!low.length) return instead;
  const best = low.reduce((x, y) => (Math.abs(Math.log(y.mmHg! / 760)) < Math.abs(Math.log(x.mmHg! / 760)) ? y : x));
  const c = boilingAtOneAtm(best.c, best.mmHg!);
  if (all.some((r) => r.breaksAt && r.how !== 'sublimes' && r.c < c)) return instead;
  return { c, estimate: true, from: { c: best.c, pressure: best.pressure } };
}

/** Of the boiling points PubChem's sources write, the first that is at about 1 atm, or else that says no pressure; when there is none, the first as it is, with its pressure. */
export function normalBoilingText(texts: string[]): string | undefined {
  const all = texts.map((t) => ({ t, at: readings(t).filter((r) => !r.breaksAt || r.mmHg !== null) }));
  return (all.find(({ at }) => at.some((r) => !r.breaksAt && r.mmHg !== null && nearNormal(r.mmHg))) ?? all.find(({ at }) => at.some((r) => !r.breaksAt && r.mmHg === null)) ?? all.find(({ at }) => at.some((r) => !r.breaksAt)) ?? all.find(({ at }) => at.length))?.t ?? texts[0];
}
