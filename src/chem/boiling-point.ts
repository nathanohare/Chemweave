// A compound's boiling point from the values PubChem's sources write out, with the pressure each was
// measured at ("118 °C at 10 mm Hg", "245 °C at 760 mm Hg"), and the estimate at 1 atm of one
// measured only under vacuum. The Analysis panel's reading; the Physical Constants table
// (src/kb/compounds.ts) uses the same estimate. No data files here, so the app loads it cheaply.

import { trimEndWhere } from '../text/space-runs';
import { distillsWith, HEATING_RATE, WITH_STEAM, withoutVaporLines, WITH_DENIED, changeAt, deniedAt, losesWaterAt, joinedMinus, plainDegrees, pressureUnits, qualifier, saysItBreaksDown, type Change } from './source-values';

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
/** Of readings at about 1 atm the one nearest 760 mmHg, "84 °C at 760 mmHg" before "82 °C at 700 mmHg", the first of those alike. */
export const nearestNormal = <T extends { mmHg: number | null }>(all: readonly T[]): T | undefined => all.reduce<T | undefined>((best, x) => (x.mmHg !== null && nearNormal(x.mmHg) && (!best || Math.abs(x.mmHg - 760) < Math.abs(best.mmHg! - 760) - 1) ? x : best), undefined);

/** Whether a boiling point measured at this pressure can be carried to 1 atm: from 1 mmHg up to 2 atm. The estimate is fitted below 1 atm, so just above it, where it moves a value by a few degrees, it still serves; from 50 atm it would give a number far off. */
export const carriedToOneAtm = (mmHg: number): boolean => mmHg >= 1 && mmHg <= 1520;

/** A boiling point as read: °C at about 1 atm, or worked out at 1 atm (`estimate`) from the measurement in `from`; `how`: what else the compound does at that temperature, or does there instead of boiling; `q`: < or >, where the source gives only a limit. */
export interface BoilingPoint { c: number; estimate: boolean; how?: Change; q?: '<' | '>'; from?: { c: number; pressure: string } }

// (a number is up to 6 digits, or thousands with commas, and up to 8 decimals, so a long run of digits costs little)
/** A temperature or a range of them with its unit, on text tidied by `tidy`: "118 °C", "-42 to -41 °C", "388 K". */
const TEMPERATURE = /([-−]?(?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?)(?: ?(?:to|[-–−]) ?[-−]?((?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?))?(?: ?°| ?deg(?:rees?)?\.?)? ?([CFK])(?![A-Za-z])/g;
/** The same at the start of a text. */
const TEMPERATURE_FIRST = /^[-−]?(?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?(?: ?(?:to|[-–−]) ?[-−]?(?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?)?(?: ?°| ?deg(?:rees?)?\.?)? ?[CFK](?![A-Za-z])/;
/** A pressure or a range of them: "10 mm Hg", "10-12 Torr", "1.5e-3 mbar". */
const PRESSURES = /((?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?(?:e[-+]?\d{1,3})?)(?: ?(?:to|[-–−]) ?((?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?))? ?\[?(mm of mercury|mm mercury|mm(?: ?| of )Hg|cm ?Hg|in\.? ?Hg|(?:[uµμ]m|micromet(?:er|re)s?(?: of)?) ?(?:Hg|mercury)|microns?(?: ?Hg|(?! ?-?(?:filt|pore|sieve|mesh|partic|powder|membrane|syringe|frit|film|column|silica|size|thick)))|m?torr|mbar|hPa|kPa|MPa|Pa|atmospheres?|atm|barg?|psi[ag]?|mm(?! ?(?!pressure)[a-z]))(?![A-Za-z])\]?/gi;
/** The first pressure in a text, or null. */
const pressureIn = (text: string): RegExpExecArray | null => text.matchAll(PRESSURES).next().value ?? null;
/** The first pressure in a text that is no length: the 0.1 atm of "(2 mm × 5 mm) at 0.1 atm"; or null. */
const pressureNotLength = (text: string): RegExpExecArray | null => [...text.matchAll(PRESSURES)].find((m) => !ofLength(text, m)) ?? null;
/** A pressure in mmHg written against "bp" as its subscript, "bp10 118 °C", "b.p.12: 98 °C", at the end of the text before the temperature. */
const BP_SUBSCRIPT = /\bb\.?p\.?(\d{1,3}(?:\.\d{1,3})?)(?: ?[-–−] ?\d{1,3}(?:\.\d{1,3})?)? ?[:=,]? ?$/i;
/** A power of ten written there with no unit, "bp10⁻³", "bp10^-3", "bp10-³", "bp10⁻3", "bp1x10-3" (also as `tidy` leaves it, "bp1e-3"). */
const BP_POWER = /\bb\.?p\.? ?(?:(?:\d{1,4}(?:\.\d{1,8})? ?[x×*·] ?)?10 ?(?:\^ ?[-−–+]?\d{1,2}|[-−–—¯⁻₋⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2}|[¯⁻₋]\d{1,2})|\d{1,4}(?:\.\d{1,8})?(?: ?[x×*·] ?10 ?[-−–—¯⁻₋+]?|e[-−+]?)\d{1,3}) ?[:=,]? ?$/i;
/** One that lost its raised digits, "bp10-3" or "bp 10-3" for 10⁻³ mmHg: a 10 and then a smaller whole number, which no range of pressures is written as. */
const BP_LOST_POWER = /\bb\.?p\.? ?10 ?[-−–—] ?0?[1-9] ?[:=,]? ?$/i;
/** A text before a temperature without the "ca.", "about", "~" or ">" that ends it, so that what stands before that is found: the "bp10-3 " of "bp10-3 ca. 120 °C". */
const unqualified = (before: string): string => before.replace(/(^|[\s\d.,:=])(?:about|around|approx[a-z]{0,8}\.?|circa|ca?\.?|[~≈<>≤≥]=?) ?$/i, '$1');
/** The pressure a "bp" subscript gives (of a range its first) in mmHg and as written, or null where there is none. NaN, not read: a power of ten. */
function bpSubscript(before: string): { mmHg: number; pressure: string } | null {
  if (BP_POWER.test(before) || BP_LOST_POWER.test(before)) return { mmHg: NaN, pressure: '' };
  const m = BP_SUBSCRIPT.exec(before);
  return m ? { mmHg: toNum(m[1]), pressure: `${m[1]} mmHg` } : null;
}
/** What says after a pressure that it was read off a gauge: "psi (gauge)", "10 mm Hg, gauge", "10 mm Hg pressure gauge", "[10 mm Hg], gauge". */
export const GAUGE_AFTER = /^ ?[)\]]? ?,? ?\(?(?:pressure\)?,? ?\(?)?(?:gauge|gage|g\b(?! ?\/))/i;
/** A length's word after a comma, "3 mm, capillary", or its other side, "2 mm × 5 mm"; not "10 mm, short path", a still's pressure. */
const LENGTH_NEXT = /^ ?(?:, ?(?:capillar(?:y|ies)|tub(?:e|ing)|cuvette|bore|diam(?:eter)?|i\.? ?d|o\.? ?d)(?![a-z])|[x×] ?\d)/i;
/** The pressure a text starts with, in mmHg (NaN: a gauge pressure, or a power of ten that lost its raised digits), and how long it is; or null. Of a range its middle, or its first with a range of temperatures (`ranged`; 'end': its last). */
export function pressureAtStart(text: string, ranged: boolean | 'end' = false): { mmHg: number; length: number } | null {
  const m = pressureIn(text.slice(0, 80));
  if (!m || m.index !== 0 || (/^mm\]?$/i.test(m[3]) && LENGTH_NEXT.test(text.slice(m[0].length)))) return null;
  const lo = toNum(m[1]), hi = m[2] === undefined ? lo : toNum(m[2]);
  const gauge = GAUGE_AFTER.test(text.slice(m[0].length));
  return { mmHg: hi < lo || gauge ? NaN : (ranged === 'end' ? hi : ranged ? lo : (lo + hi) / 2) * mmHgPer(m[3]), length: m[0].length };
}
/** Words that a length in mm is of, before or after it: "capillary 3 mm", "3 mm tube". */
const OF_LENGTH = /\b(?:capillar(?:y|ies)|tubes?|tubing|columns?|cells?|cuvette|path|layers?|thick(?:ness)?|bore|film|diam(?:eter)?|i\.? ?d|o\.? ?d|long|wide|length|width)\b/i;
/** A still named after its pressure, "10 mm, short path": no length's word. */
const STILL = /^[\s,;()]{0,4}(?:short[- ]path|(?:thin|falling|wiped)[- ]film)/i;
/** And before it, "short path, 10 mm". */
const STILL_BEFORE = /(?:short[- ]path|(?:thin|falling|wiped)[- ]film)(?:(?: (?:still|distillation|evaporator))[\s,;:()]{0,4}|[\s,;()]{0,4})$/i;
/** The word right before it that says it is a pressure: "distillation column, pressure 10 mm". */
const PRESSURE_NAMED = /\bpressure(?: of| is| was)?[\s:=,(]{0,3}$/i;
/** Whether the bare "mm" found beside a temperature is a length, "capillary 3 mm: 100 °C", "100 °C (capillary 3 mm)". */
const ofLength = (text: string, m: RegExpExecArray): boolean => /^mm$/i.test(m[3]) && !PRESSURE_NAMED.test(text.slice(Math.max(0, m.index - 20), m.index)) && (OF_LENGTH.test(text.slice(Math.max(0, m.index - 60), m.index).replace(STILL_BEFORE, '').slice(-24)) || OF_LENGTH.test(text.slice(m.index + m[0].length, m.index + m[0].length + 60).replace(STILL, '').slice(0, 16)) || /^ ?[x×] ?\d/i.test(text.slice(m.index + m[0].length)) || /\d ?(?:mm ?)?[x×] ?$/i.test(text.slice(Math.max(0, m.index - 12), m.index)));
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
export function pressureBefore(before: string, later: boolean, ranged: boolean | 'end' = false): number | null {
  const t = unqualified(before.slice(-80).replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050))), sub = bpSubscript(t);
  if (sub !== null) return sub.mmHg;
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
const RAISED_BEFORE = /(?:(\d{1,4}(?:\.\d{1,8})?) ?[x×*·] ?|^|[^\w.]|\bb\.?p\.?)10 ?(?:\^ ?([-−–+]?\d{1,2})|([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})|([-−–+]\d{1,2})) ?\[?(mm(?: ?| of )(?:Hg|mercury)|mm|cm ?Hg|in\.? ?Hg|[uµμ]m ?(?:Hg|mercury)|m?torr|[mµμu]?bar|barg|psi[ag]?|[hkM]?Pa|atm|microns?(?: ?Hg)?)(?![A-Za-z])([^;\d°]{0,20}?)[:,=]? ?$/i;
/** That pressure in mmHg (NaN: a gauge pressure, or a unit not read), or null. */
function raisedBefore(before: string): number | null {
  const m = RAISED_BEFORE.exec(before.slice(-80));
  // ("10-12 Torr" alone is a range, "1.0×10-3 Torr" a power of ten)
  if (!m || (m[4] && !m[1])) return null;
  // (nor from inside a longer number)
  // (nor what the point of ".5×10³ Pa" stands before; "b.p.1.0×10³ Pa" and "20 °C,1.013×10⁵ Pa" are read)
  if (m[1] && /\d[.,]?$|(?:^|[^A-Za-z])\.$/.test(before.slice(-80).slice(0, m.index))) return NaN;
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

/** The text with its spaces single, a tolerance ("± 2", "+/- 4", "+ or - 2") taken out and a power of ten as one number ("1X10-3" as 1e-3, "2X10+1" as 2e1; "1 x 105 Pa", whose raised digits were lost, as 1e5), subscript digits as plain ones ("bp₁₀"), a unit of pressure written out as its symbol (pressureUnits), and a number that starts at its point with its zero (".5" as 0.5). */
function tidy(text: string): string {
  return pressureUnits(joinedMinus(plainDegrees(text).replace(/\s+/g, ' ')))
    .replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050))
    .replace(/(^|[^\d\p{L}])\.(?=\d)/gu, '$10.')
    .replace(/ ?(?:±|\+ ?\/? ?[-−]|\+ ?or ?[-−]|plus or minus) ?[\d,]{1,9}(?:\.\d{1,8})?/gi, '')
    .replace(/(\d) ?[x×] ?10 ?\^? ?([-−+]?)(?!0)(\d{1,3})(?=[ )\];]|$|[a-z])/gi, (_m, a: string, sign: string, e: string) => `${a}e${sign && sign !== '+' ? '-' : ''}${e}`);
}

/** What stands between a temperature and the same one in another unit: "100 °C (212 °F", "100 °C or 212 °F", "(212 °F); 373 K". */
const SAME_AGAIN = /^\)?\s?(?:[(/=,;]|\bor\b)\s?$/i;
/** What stands between that and its pressure: "(212 °F), (10 mm Hg)", "or 212 °F at 10 mm Hg". No ";": what follows one is another value. */
const TO_PRESSURE = /^\)?\s?[,/]?\s?[([]?\s?(?:(?:at|@|under)\s?(?:a pressure of\s)?)?[([]?\s?/i;
/** What follows a pressure that is not this boiling point's: "10 mm Hg at 25 °C", "10 mm Hg (approx. 25 °C)" and "10 mm Hg vapor pressure" are its vapor's, "10 mm Hg: 40 °C" the next one's. What the compound does at another temperature, "10 mm Hg, decomposes at 150 °C", is no such thing. */
const OF_ANOTHER = /^(?! ?[)\]]? ?,? ?[(\[]? ?(?:and |with |slowly |may |it |also ){0,3}(?:dec\b|decomp|subl|explo|polymeri|melt|m\.? ?p\b|flash|auto-?ignit)) ?[)\]]? ?(?::|[^;(\d]{0,20}?(?:\(?[^;()\d]{0,12}?(?:[^A-Za-z;\d]|\bP)vapou?r\b|\(? ?(?:\bat|@) ?(?:(?:room|ambient)\b|(?:(?:about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?[-−]?\d{1,4}(?:\.\d{1,3})? ?(?:°|deg|[CFK]\b|to\b|[-–−]))|[(,] ?(?:(?:room|ambient) temp|r\.? ?t\b|(?:(?:about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?[-−]?\d{1,4}(?:\.\d{1,3})?(?: ?(?:to|[-–−]) ?[-−]?\d{1,4}(?:\.\d{1,3})?)? ?(?:°|deg[a-z.]{0,5})? ?[CFK]\b(?! ?(?:at\b|@|[(\/=]|or\b)))))/i;
/** The two ends of a temperature read by TEMPERATURE in °C, the second with its own sign. */
function endsInC(m: RegExpExecArray): number[] {
  const unit = m[3].toUpperCase(), lo = toC(toNum(m[1]), unit);
  return m[2] === undefined ? [lo] : [lo, toC((/(?:to|[-–−]) ?[-−]$/.test(m[0].slice(0, m[0].indexOf(m[2], m[1].length))) ? -1 : 1) * toNum(m[2]), unit)];
}
/** Whether the reading that ends before a ";" at `at` has a pressure in its own clause, "760 mm Hg: 100 °C (212 °F);": what follows is then another value. Without one the same temperature again is the same value, "100 °C (212 °F); 373 K at 10 mm Hg". */
function wholeBefore(text: string, a: RegExpExecArray, at: number): boolean {
  const from = text.lastIndexOf(';', a.index) + 1, clause = text.slice(from, at), c = endsInC(a)[0];
  // (from the last other temperature on, whose pressure is its own unless a colon gives it to this one: "50 °C at 10 mm Hg, 100 °C; 212 °F at 20 mm Hg")
  const earlier = [...text.slice(from, a.index).matchAll(TEMPERATURE)], other = earlier.filter((m) => Math.abs(endsInC(m)[0] - c) > 1.5).pop();
  // (and up to the first unit it is given in, the 100 °C of "10⁵ Pa: 100 °C (212 °F)", which its pressure stands right before)
  const first = earlier.find((m) => !other || m.index > other.index);
  const before = text.slice(from + (other ? other.index + other[0].length : 0), first ? from + first.index : a.index);
  // (a ";" in a bracket ends nothing: "353 K (176 °F; 80 °C) at 10 mm Hg")
  if (clause.lastIndexOf('(') > clause.lastIndexOf(')')) return false;
  if (other && !before.includes(':')) return false;
  return pressureIn(before) !== null || bpSubscript(unqualified(before)) !== null || raisedBefore(unqualified(before)) !== null;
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
    if (between.includes(';') && wholeBefore(text, a, end + between.indexOf(';'))) continue;
    // (what stands there now: the one after it can have been taken out before)
    const now = TEMPERATURE_FIRST.exec(out.slice(b.index)), rest = out.slice(b.index + (now?.[0].length ?? 0));
    if (!now) continue;
    const past = rest.slice(TO_PRESSURE.exec(rest)![0].length), p = pressureAtStart(past, x.length > 1);
    // (at normal pressure nothing is wrong with either)
    if (p !== null && (nearNormal(p.mmHg) || OF_ANOTHER.test(past.slice(p.length)))) continue;
    // (a power of ten, "1.5X10-3 mm Hg", is told but not read here)
    if (p === null && !/^(?:in )?(?:vacuo|(?:high )?vacuum|reduced pressure)|^\d{1,4}(?:\.\d{1,4})? ?[x×] ?10(?: ?[-−^⁻]|\d{1,2}(?!\d))/i.test(past)) continue;
    // ("(212 °F, 10 mm Hg)": its bracket goes on around the pressure)
    const open = between.trimEnd().endsWith('('), after = open ? (rest.startsWith(')') ? rest.slice(1) : ` (${rest.replace(/^[\s,]{1,3}/, '')}`) : rest;
    out = out.slice(0, a.index) + (/C$/i.test(now[0]) ? now[0] : a[0]) + (between.startsWith(')') ? ')' : '') + after;
  }
  return out;
}

interface Reading { c: number; /** null: none given; NaN: under vacuum, or a pressure that couldn't be read. */ mmHg: number | null; pressure: string; /** The temperature it decomposes or explodes at, not one it is said to boil at; or the one it is said to sublime at. */ breaksAt: boolean; how?: Change; /** Said to be under or over it. */ q?: '<' | '>' }

/** A pressure after a comma, a period, an opening bracket or "and", however it is written: ", 10 mm Hg", ", 10-12 Torr", ", 1.5×10⁻³ mbar", ", about 0.4 in. Hg", " and 10 microns", ", <10 mm Hg", ", 1,013 hPa", ", 1 333 Pa", ". 40 mm Hg", " (40 mm Hg"; not after a slash, "150 °C/0.5 mm Hg (rt)", which is how a boiling point's own is written. */
const AFTER_COMMA = /(?:(?:, ?(?:and )?| and |\. )\(?| ?\()(?:(?:at|@|about|approx[a-z]{0,8}\.?|ca?\.?|[~≈<>≤≥]) ?)?(?:(?:\d{1,4}(?:\.\d{1,8})? ?[x×*·] ?)?10 ?(?:\^ ?[-−–+]?\d{1,2}|[⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2}|[-−–]\d{1,2})|(?:\d{1,3}(?:[, ]\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?(?:e[-+]?\d{1,3})?(?: ?(?:to|[-–−]) ?\d{1,6}(?:\.\d{1,8})?)?) ?\[?(?:mm(?: ?| of )(?:Hg|mercury)|mm|cm ?Hg|in\.? ?Hg|[uµμ]m ?(?:Hg|mercury)|microns?(?: ?Hg)?|m?torr|mbar|[hkM]?Pa|atmospheres?|atm|bar|psia?)(?![a-z])\]?/gi;
/** The pressures a text has after a comma or the like, none after the period of "ca. 10 mm Hg" and not the "013 hPa" of "1,013 hPa"; the "10 mm Hg" of "sample 2, 10 mm Hg" is one. */
const afterCommas = (text: string): RegExpExecArray[] => [...text.matchAll(AFTER_COMMA)].filter((m) => !(/\d/.test(text.charAt(m.index - 1)) && /^,\d{3}(?!\d)/.test(m[0])) && !(m[0].startsWith('.') && !/[CFKg\d)]/.test(text.charAt(m.index - 1))));
/** The same with another mark before it, where "at" and a temperature follow: "100 °C: 40 mm Hg at -20 °C", "100 °C [40 mm Hg at -20 °C]", "100 °C - 40 mm Hg at …"; not with none, "65 °C 15 torr at 25 °C", which says neither. */
const BESIDE = /[CFKcfk]\)? ?(?:[:[] ?|[-–—] )(?:(?:ca\.?|about|[~≈<>]) ?)?((?:\d{1,3}(?:,\d{3}){1,4}|\d{1,6})(?:\.\d{1,8})?(?: ?[-–] ?\d{1,6}(?:\.\d{1,8})?)? ?(?:mm ?[Hh][Gg]|cm ?[Hh][Gg]|[Tt]orr|TORR|mbar|[hkM]?Pa|atm|bar|psi))(?= ?(?:at|@) ?(?:[-–—−] ?|minus )?\d)/g;
/** What a vapor pressure was measured at, straight after it: " at 25 °C", " (approx. 25 °C)", " @ 20-25 °C", " at room temperature", " at –20 °C", " at minus 20 °C", " at 25,0 °C", with the same in another unit, " at 25 °C (77 °F)". */
const MEASURED_AT = /^(?: ?,(?= ?(?:at\b|@)))? ?(?:(?:at|@) ?|\( ?(?:(?:at|@) ?)?)(?:(?:about|approx[a-z.]{0,8}|ca\.?|~|≈) ?)?(?:((?:[-–—−] ?|minus )?\d{1,3}(?:\.\d{1,3}|,\d{1,2})?)(?: ?(?:to|[-–−]) ?(?:[-–—−]|minus )?\d{1,3}(?:\.\d{1,3}|,\d{1,2})?)? ?(?:°|deg[a-z.]{0,5})? ?([CFK])\b(?: ?\( ?(?:[-–−] ?|minus )?\d{1,3}(?:\.\d{1,3}|,\d{1,2})? ?(?:°|deg[a-z.]{0,5})? ?[CFK] ?\))?|(?:room|ambient) temp[a-z]{0,8}\.?|r\.? ?t\b\.?)\)?/i;
/** What stands between a temperature and the pressure it has of its own: ": ", " = ", ": <", " - ", " -> about ". */
const OWN_AFTER = /^ ?(?:[-–—=]>|→|[,(/[:=–—-])? ?(?:(?:ca\.?|about|approx\.?|[~≈<>≤≥]) ?)?/i;
/** The same with "VP" before it, as onePressureEach has written that; after ", at 25 °C" only, as "40 mm Hg at 25 °C; vapor pressure 5 mm Hg" gives two of the same kind. */
const OWN_VAPOR = /^ ?(?:[,:(;.]|--|=>|[⇒→–—-]|with\b|and\b)? ?(?:; ?vapor pressure|v\.? ?p\.?|P_?vap\b|P(?= ?[=\d])|vapou?r pressure) ?(?:is |of |[:=])? ?(?:(?:ca\.?|about|approx\.?|[~≈<>≤≥]) ?)?/i;
/**
 * The text without vapor pressures given beside a boiling point, ", 10 mm Hg at 25 °C" and any after it, ", 20 mm Hg at 30 °C": a
 * pressure after a comma with room temperature or less (to 30 °C) after it, well below the boiling point. Not where that
 * temperature has a pressure of its own, "120 °C, 760 mm Hg, 25 °C at 10 mm Hg".
 */
function withoutVaporAt(text: string): string {
  let out = '', done = 0, boils = NaN;
  for (const m of [...afterCommas(text), ...besideIts(text)].sort((x, y) => x.index - y.index)) {
    const end = m.index + m[0].length, at = MEASURED_AT.exec(text.slice(end, end + 80));
    if (!at) continue;
    const after = text.slice(end + at[0].length, end + at[0].length + 80), next = (at[0].startsWith(',') || at[0].startsWith(' ,') ? OWN_VAPOR.exec(after) : null)?.[0].length ?? OWN_AFTER.exec(after)![0].length, own = pressureAtStart(after.slice(next));
    if (/^\)? ?[,(/=]? ?(?:at\b|@|under\b|or\b)/i.test(after) || (own && !MEASURED_AT.test(after.slice(next + own.length)))) continue;
    const c = at[1] === undefined ? 25 : toC(Number(at[1].replace(/^(?:[-–—−] ?|minus )/i, '-').replace(',', '.')), at[2].toUpperCase());
    // (one right after another vapor pressure is one too, whatever it was measured at below the boiling point)
    const again = done > 0 && !text.slice(done, m.index).trim() && c < boils;
    if (!again) {
      const near = text.slice(Math.max(done, m.index - 60), m.index), last = [...near.slice(near.lastIndexOf(';') + 1).matchAll(TEMPERATURE)].pop();
      if (!(c <= 30 && last && Math.min(...endsInC(last)) > c + 10)) continue;
      boils = Math.min(...endsInC(last));
    }
    out += text.slice(done, m.index) + (again ? '' : '; ');
    done = end + at[0].length;
  }
  return out + text.slice(done);
}
/** The pressures found by BESIDE, from the number on, each with where it starts. */
const besideIts = (text: string): { 0: string; index: number }[] => [...text.matchAll(BESIDE)].map((m) => ({ 0: m[1], index: m.index + m[0].length - m[1].length }));
/** The "bp" that gives a value's pressure after it, "65 °C (bp10)", "65 °C (212 °F), bp10", "65 °C (bp 10-3)" or "(bp 10^-3)" for 10⁻³ mmHg, "[bp 1e-3]" as `tidy` writes 1x10-3. */
const BP_AFTER = /([CFK]\)? ?)[([,/] ?[bB]\.?[pP]\.?:?(?:(\d{1,3}(?:\.\d{1,3})?(?: ?[-–−] ?\d{1,3}(?:\.\d{1,3})?)?)| ?(?:\d{1,3}(?:\.\d{1,3})? ?[x×*·] ?)?10 ?\^? ?[-−–—] ?0?[1-9]\d?| ?\d{1,3}(?:\.\d{1,3})?[eE][-−–]\d{1,3}| ?(0?\.\d{1,4}|\d{1,2}(?:\.\d{1,3})?)) ?(?:[)\]]|(?=;|$))/g;
/** "VP" or "v.p." before a number, which is a vapor pressure; in a clause of its own, so that a pressure before it, "118 °C, 10 mm Hg, VP 0.1 mm Hg", stays the boiling point's. */
const VP = /\bv\.? ?p\.?(?= ?(?:is |of |at |[:=<>~≈(@])? ?\d)/gi;
/** A vapor pressure given with its temperature first, "vapor pressure: 25 °C, 10 mm Hg", "vapor pressure (20-25 °C): 10-12 mmHg", "vapor pressure at 25 °C is 1,013 hPa": [1] what is before the temperature. */
const VAPOR_AT_FIRST = /((?:^|[^A-Za-z])vapou?r pressures? ?[:=,(]? ?(?:at |@ ?)?)[-−]?\d{1,4}(?:\.\d{1,3})?(?: ?(?:to|[-–−]) ?[-−]?\d{1,4}(?:\.\d{1,3})?)? ?(?:°|deg[a-z.]{0,5})? ?[CFK](?: ?\([^()]{0,20}\))?\)?(?: ?[;,:=(]| (?:is|was|of)\b)? ?(?:(?:ca\.?|about|approx\.?|[~≈<>≤≥]) ?)?(?:\d{1,3}(?:,\d{3}){1,3}|\d{1,6})(?:\.\d{1,8})?(?:e[-+]?\d{1,3})?(?: ?(?:to|[-–−]) ?\d{1,6}(?:\.\d{1,8})?)? ?(?:mm(?: ?Hg)?|m?torr|m?bar|[hkM]?Pa|atm|psi|cm ?Hg|in\.? ?Hg|microns?)(?![A-Za-z])\)?/gi;
/** The property's name, and a temperature with the pressure at it after a comma or a colon, "20 °C, 5 mm Hg", as an item of a list: "vapor pressures: 20 °C, 5 mm Hg; 25 °C, 10 mm Hg". "; 118 °C at 10 mm Hg" is a boiling point. */
const VAPOR_NAMED = /(?:^|[^A-Za-z])vapou?r pressures? ?[:=,(]? ?(?:at )?(?=[-−]?\d)/gi;
const VAPOR_PAIR = /^(?: ?(?:[;,.]|\band\b) ?(?:and )?)?[-−]?\d{1,4}(?:\.\d{1,3})? ?(?:°|deg[a-z.]{0,5})? ?[CFK] ?[,:] ?(?:(?:ca\.?|about|approx\.?|[~≈<>≤≥]) ?)?(\d{1,6}(?:\.\d{1,8})?(?:e[-+]?\d{1,3})?) ?(mm(?: ?Hg)?|m?torr|m?bar|[hkM]?Pa|atm|psi)(?![A-Za-z])(?: ?[([][^()[\]\d]{0,20}(?:\d{4})?[)\]])?/i;
/** A text with such a list as its first pair alone, in a clause of its own; a pair at about 1 atm, where the compound boils, stays. */
function firstOfVapors(text: string): string {
  let out = '', from = 0;
  for (const m of text.matchAll(VAPOR_NAMED)) {
    if (m.index < from) continue;
    let end = m.index + m[0].length, kept = 0;
    for (let k = 0; k < 40; k++) { // bounded: 40 pairs
      const pair = VAPOR_PAIR.exec(text.slice(end, end + 120));
      if (!pair || (k && nearNormal(toNum(pair[1]) * mmHgPer(pair[2])))) break;
      end += pair[0].length;
      kept ||= end;
    }
    if (!kept || /^ ?[)\]]?$/.test(text.slice(kept))) continue;
    out += `${text.slice(from, kept)};`;
    from = end;
  }
  return out + text.slice(from);
}
/** What stands between a pressure and the temperature that a colon gives it to: the ": " of ", 10 mm Hg: 120 °C" and " pressure: ". */
const FOR_NEXT = /^\)?(?: ?pressure\)?)? ?: ?$/i;
/** Said right after a pressure, that it is a vapor pressure: ", 44 mm Hg (vapor pressure)". Not a vapor pressure with a value of its own, ", 10 mm Hg, vapor pressure 0.1 mm Hg", nor a vapor density. */
export const OF_VAPOR = /^ ?,? ?\(?(?:sat(?:urated|\.)? )?(?:P_?)?vapou?r\b(?![ -]?densit)(?! ?(?:pressures?)? ?(?:is |of |[:=])? ?(?:(?:ca\.?|about|approx\.?|[~≈<>≤≥]) ?)?\d[\d.,]{0,12}(?![\d.,]| ?(?:°|deg|[CFK]\b)))/i;
/** A text without the pressures after a comma or the like that are said to be vapor pressures, in whatever unit they are. */
const withoutVaporAfter = (text: string): string => text.replace(AFTER_COMMA, (m: string, at: number) => (OF_VAPOR.test(text.slice(at + m.length, at + m.length + 70)) ? '; ' : m));
/**
 * A boiling point's text put so that each temperature stands in its own clause with the pressure it was measured at, for the
 * Analysis panel and the Physical Constants table alike: lengths and vapor pressures taken out, a "bp10" after a value as its
 * pressure, one that a colon gives to the next temperature with that one, and each temperature in one unit.
 */
export function onePressureEach(text: string): string {
  // (one with a temperature of its own is taken out, after a comma in a clause of its own, so that a pressure before that stays the boiling point's; "10 mm Hg vapor pressure at 25 °C" is the vapor's)
  let out = firstOfVapors(withoutLengths(text).replace(VP, '; vapor pressure')).replace(VAPOR_AT_FIRST, (_m, name: string, at: number, all: string) => `${/(?:,|\band)$/.test(all.slice(Math.max(0, at - 4), at)) ? ';' : ''}${name}; `).replace(/ ?(?:\( ?\)|\[ ?\])/g, '')
    .replace(BP_AFTER, (_m, unit: string, bp?: string, apart?: string) => `${unit}${bp ?? apart ? `(${bp ?? apart} mm Hg)` : '(in vacuo)'}`);
  // "100 °C, 10 mm Hg: 50 °C" as "100 °C; 10 mm Hg: 50 °C" (from the last back, so that the places before stay)
  const all = [...out.matchAll(TEMPERATURE)];
  // bounded: once for each temperature
  for (let k = all.length - 1; k > 0; k--) {
    const from = all[k - 1].index + all[k - 1][0].length, between = out.slice(from, all[k].index), m = between.length <= 200 ? afterCommas(`C${between}`).map((x) => Object.assign(x, { index: x.index - 1 })).filter((x) => /^(?:,| and |\.)/i.test(x[0])).pop() : undefined;
    if (m && FOR_NEXT.test(between.slice(m.index + m[0].length))) out = `${out.slice(0, from + m.index)}; ${out.slice(from + m.index + /^(?:, ?(?:and )?| and |\. ?)/i.exec(m[0])![0].length)}`;
  }
  // "50 °C at 10 mm Hg; 760 mm Hg; 100 °C" as "...; 760 mm Hg: 100 °C": a normal pressure alone is the next one's where the one before has its own
  const parts = withoutVaporAt(out).split(';'), alone = (s: string) => s.search(TEMPERATURE) < 0 && nearNormal(pressureBefore(`${s.trim()}: `, false) ?? 0);
  out = parts.map((s, i) => {
    if (i === parts.length - 1) return s;
    const mine = alone(s) && TEMPERATURE_FIRST.test(parts[i + 1].trim()) && !pressureIn(parts[i + 1]) && (i === 0 || (parts[i - 1].search(TEMPERATURE) >= 0 && pressureIn(parts[i - 1]) !== null));
    return s + (mine ? ':' : ';');
  }).join('');
  return withoutVaporAfter(inOneUnit(out));
}
/** The boiling points one text gives, each with the pressure written with it. */
function readings(text: string): Reading[] {
  const out: Reading[] = [];
  // (a clause at a time, so one value's pressure is never another's; a vapor pressure is another property)
  // ("245 °C, 10 mm Hg vapor pressure": that pressure is the vapor's)
  // (nor lines of a temperature and a pressure alone below "vapor pressure: 20 °C, 5 mm Hg", which go on with it)
  for (const clause of onePressureEach(tidy(withoutVaporLines(text))).split(/;|(?:^|[^A-Za-z]|\bP)vapou?r\b/i)) {
    // (a decimal comma, "78,5 °C", is not read rather than read wrong; nor is a number inside a word or a longer number)
    const all = [...clause.matchAll(TEMPERATURE)].filter((m) => !/\d[.,−-]?$|[A-Za-z]$/.test(clause.slice(0, m.index)) && !HEATING_RATE.test(clause.slice(m.index + m[0].length, m.index + m[0].length + 14)));
    // each temperature with the text before it, back to the last one, and after it, up to the next
    const found: { m: RegExpExecArray; c: number; before: string; own: string; rest: string }[] = [];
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
      // (nor one it loses its water at, "120 °C (loses H2O)")
      if (/triple point/i.test(before) || denied || losesWaterAt(before, clause.slice(m.index + m[0].length, m.index + m[0].length + 80))) continue;
      if (distillsWith(before) || (/\bdistill?s (?:at|@) ?$/i.test(before) && WITH_STEAM.test(clause.slice(m.index + m[0].length)))) {
        // (nor the same in its other unit, "steam distills at 99 °C (210 °F)")
        while (k + 1 < all.length && all[k + 1][3].toUpperCase() !== unit && Math.abs(toC(toNum(all[k + 1][1]), all[k + 1][3].toUpperCase()) - c) <= 1.5) k++;
        continue;
      }
      if (k && /^ ?\/ ?$/.test(before) && all[k - 1][3].toUpperCase() === unit) continue;
      // (passing over the same value in another unit, "212 °F (100 °C) at 760 mm Hg")
      let n = k + 1;
      while (n < all.length && all[n][3].toUpperCase() !== unit && Math.abs(toC(toNum(all[n][1]), all[n][3].toUpperCase()) - c) <= 1.5) n++;
      found.push({ m, c, before, own: clause.slice(m.index + m[0].length, all[n]?.index ?? clause.length), rest: clause.slice(m.index + m[0].length, m.index + m[0].length + 160) });
      k = n - 1;
    }
    // Is each pressure written before its temperature ("760 mm Hg: 245 °C, 10 mm Hg: 118 °C") or after
    // it? Before, when every temperature has one before it and none follows the last: the text between two
    // temperatures reads the same either way.
    const pressuresAhead = (before: string): RegExpExecArray[] => [...before.matchAll(PRESSURES)].filter((p) => !isLength(before, p));
    const first = found.length > 0 && found.every((f) => pressuresAhead(f.before).length) && !pressureIn(found[found.length - 1].own);
    let was: ReturnType<typeof changeAt> = null;
    found.forEach(({ m, c, before, own, rest }, k) => {
      const ahead = pressuresAhead(before), bare = unqualified(before), sub = bpSubscript(bare);
      // (of two between one temperature and the next, "118 °C at 10 mm Hg, 760 mm Hg: 245 °C", the first is the earlier one's)
      const lead = first || k === 0 || ahead.length > 1 ? ahead[ahead.length - 1] : undefined;
      const after = first ? null : pressureNotLength(own), p = after ?? lead;
      let mmHg: number | null = null, pressure = '';
      const raised = after || (k > 0 && !/: ?$/.test(before)) ? null : raisedBefore(bare);
      if (raised !== null) {
        mmHg = raised;
        pressure = trimEndWhere(RAISED_BEFORE.exec(bare.slice(-80))![0], (c) => ':,='.includes(c) || !c.trim()).trim();
      } else if (p) {
        const text = after ? own : before, lo = toNum(p[1]), hi = p[2] === undefined ? lo : toNum(p[2]);
        // (a range of temperatures goes with a range of pressures end by end, so its first with the first; one
        // temperature goes with the middle of the range. "10-3 mm Hg" is a power of ten, not a range)
        mmHg = hi < lo ? NaN : (m[2] === undefined ? (lo + hi) / 2 : lo) * mmHgPer(p[3]);
        pressure = p[0].replace(/[[\]]/g, '').trim();
        // (a gauge pressure isn't the pressure it boiled at; nor is the end of a longer number one)
        if (GAUGE_AFTER.test(text.slice(p.index + p[0].length)) || /(?:\d[.,]?|[+^*×⁻−-])$/.test(text.slice(0, p.index))) mmHg = NaN;
      } else if (sub) {
        ({ mmHg, pressure } = sub);
      } else if (REDUCED.test(own) || /vacuum|vacuo|reduced pressure/i.test(before)) mmHg = NaN;
      // (said before the temperature, "decomposes at 200 °C", or right after it, "200 °C (decomposes)", "290 °C with
      // decomposition"; the end of a range has what its start has, "Decomposes at >225 °C and <235 °C")
      const beside = k && /^ ?(?:and|to|or|[-–]) ?[<>~]? ?$/i.test(before) ? was : changeAt(before, rest);
      was = beside;
      // (or after a pressure, "599 °F at 760 mmHg (sublimes)": it boils there, with that)
      const change = beside ?? (after ? changeAt('', rest.slice(after.index + after[0].length).replace(/^\]? ?\)/, '')) : null);
      const breaksAt = !!beside && (beside.only || !/boil|distil|\bb\.?p\b/i.test(before));
      // ("decomposes above 200 °C" says where that starts, no limit; ">200 °C (dec.)" and "greater than 200 °C (dec.)" are one)
      const said = breaksAt && (beside.only || (!/[<>≤≥]=? ?$/.test(before) && !!changeAt(before, ''))) ? '' : qualifier(before);
      out.push({ c, mmHg, pressure, breaksAt, ...(change ? { how: change.how } : {}), ...(said === '<' || said === '>' ? { q: said } : {}) });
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
 * others can't be carried there or are estimated above it; `how` says what happens there. A limit (">200 °C") is taken only
 * when no text gives a value, never carried to 1 atm, and `q` says it is one.
 */
export function readBoilingPoint(texts: string[]): BoilingPoint | null {
  const all = texts.flatMap((t) => { const breaks = saysItBreaksDown(t); return readings(t).map((r) => ({ ...r, breaks })); });
  const boils = all.filter((r) => !r.breaksAt);
  const from = boils.length ? boils : all;
  const as = (r: Reading): BoilingPoint => ({ c: r.c, estimate: false, ...(r.how ? { how: r.how } : {}), ...(r.q ? { q: r.q } : {}) });
  const first = (l: Reading[]) => nearestNormal(l) ?? l.find((r) => r.mmHg === null);
  const plain = first(from.filter((r) => !r.q)), limit = first(from.filter((r) => r.q));
  if (plain) return as(plain);
  // (nor is a sublimation temperature carried to 1 atm: Trouton's rule is for a liquid boiling)
  const low = from.filter((r) => r.mmHg !== null && carriedToOneAtm(r.mmHg) && !r.breaks && r.how !== 'sublimes' && !r.q);
  // (one it boils or decomposes at with 1 atm said, "243.5 °C, decomp (760 mm Hg); 173.5 °C at 100 mm Hg")
  const broken = all.find((r) => r.breaksAt && r.mmHg !== null && nearNormal(r.mmHg)), instead = broken ? as(broken) : limit ? as(limit) : null;
  if (!low.length) return instead;
  const best = low.reduce((x, y) => (Math.abs(Math.log(y.mmHg! / 760)) < Math.abs(Math.log(x.mmHg! / 760)) ? y : x));
  const c = boilingAtOneAtm(best.c, best.mmHg!);
  if (all.some((r) => r.breaksAt && r.how !== 'sublimes' && r.c < c)) return instead;
  return { c, estimate: true, from: { c: best.c, pressure: best.pressure } };
}

/** Of the boiling points PubChem's sources write, the first that is at about 1 atm, or else that says no pressure, a limit (>200 °C) only when no other is; when there is none, the first as it is, with its pressure. */
export function normalBoilingText(texts: string[]): string | undefined {
  const all = texts.map((t) => ({ t, at: readings(t).filter((r) => !r.breaksAt || r.mmHg !== null) }));
  const first = (limits: boolean) => {
    const boils = (r: Reading) => !r.breaksAt && !!r.q === limits;
    const best = nearestNormal(all.flatMap(({ at }) => at.filter(boils)));
    return (best && all.find(({ at }) => at.includes(best))) ?? all.find(({ at }) => at.some((r) => boils(r) && r.mmHg === null));
  };
  return (first(false) ?? first(true) ?? all.find(({ at }) => at.some((r) => !r.breaksAt)) ?? all.find(({ at }) => at.length))?.t ?? texts[0];
}
