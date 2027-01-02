// Numbers for the bench: a compound's density, boiling and melting points, vapor pressure, flash
// point and refractive index, read from the values PubChem's sources write out ("115.2 °C",
// "0.9819 g/cu cm at 20 °C", "20.8 mm Hg at 25 °C"), and the lab calculations the Analysis panel
// shows (the mass and volume of 0.5 mmol, say).

import { oneSpace } from '../text/space-runs';
import { BY_MASS, SAME_IN_BRACKETS, SLASH_REMARK, WITH_DENIED, deniedAt, anotherDensity, changeAt, startsValue, closedCup, densityText, hasPowerOfTen, PER_AMOUNT, inPowerOfTen, isBulk, isGasDensity, joinedMinus, ownPart, ownPressure, pastConditions, readVaporPressure, solutionDensity, toCelsius, waterBoils, waterVapor, withLeadingZero, withoutSolutions, gasAlone, gasInUnit, meltsNot, HEATING_RATE, plainDegrees, qualifier, type Change } from './source-values';

// A number, with its sign; a number written right after a digit, or after a decimal point, is
// never one (in "0.86-0.88 g/cm3" or "10-12 mm Hg" the hyphen joins a range, it is not a minus
// sign), though one after an abbreviation's point is ("b.p.78 °C"), or after a word's comma
// ("Decomp,250 °C"). Where a range is written ("-42 to -41 °C", "40-42 °C", "1,000-1,100 °C",
// "10-12 mm Hg") or an uncertainty ("1.2±0.1 g/cm3", "326 +/- 4 °C", "326 +- 4 °C", "-192.7 + or
// - 2 °C", "101.3 plus or minus 1 kPa") its first number is read. Thousands are read whole
// ("2,550 °C", "1,013 hPa", "1,050 kg/m3"); a decimal comma ("78,5 °C") is not read at all, rather
// than as a wrong number. (Literal patterns, the same number written out in each: no lookbehind,
// for old WebKit.)
const toNum = (s: string) => Number(s.replace('−', '-').replace(/,/g, ''));

// redos-ok: read from one source's value, a line or two of a record
const TEMPERATURES = /(?:^|[^\d.,]|[^\d][.,])([−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*(?:to|–|−|-|±|\+\s*\/?\s*[−-]|\+\s*or\s*[−-]|plus or minus)\s*[−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)?\s*(?:°|deg(?:rees?)?\s*)?\s*([CFK])\b/gi;
const DENSITY = /(?:^|[^\d.,]|[^\d][.,])([−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*(?:to|–|−|-|±|\+\s*\/?\s*[−-]|\+\s*or\s*[−-]|plus or minus)\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)?\s*(g(?:m|rams?)?\s*\/\s*(?:cu\s*-?\s*cm|cm3|cm³|ml|mL)|kg\s*\/\s*(?:m\s*\^?\s*3|m³|cu\s*m|L\b|l\b)|g\s*\/\s*(?:L|l|liter|litre)\b)/gi;
// a temperature written after a density ("at 20 °C", "@ 25", "20 °C/4 °C", "at 20 deg C"): with
// "at" or "@" before it, or a degree or C, F or K after it
const TEMPERATURE_CLAUSE = /^(?:(?:at|@) ?[−-]? ?\d+(?:\.\d+)?(?: ?(?:°|deg(?:rees?)?\.?)? ?(?:C(?:elsius)?|F(?:ahrenheit)?|K(?:elvin)?)\b)?|[−-]? ?\d+(?:\.\d+)? ?(?:°|deg(?:rees?)?\.?)? ?(?:C(?:elsius)?|F(?:ahrenheit)?|K(?:elvin)?)\b)(?: ?\/ ?[−-]? ?\d+(?:\.\d+)?(?: ?(?:°|deg(?:rees?)?\.?)? ?(?:C(?:elsius)?|F(?:ahrenheit)?|K(?:elvin)?)\b)?)?/i;
/**
 * The unit written right after a number with no unit the readers take ("1.2 (g/mL)", "1.05, g/mL",
 * "1.2/L", "1.2 (g L−1)"; a range's second number is passed over): 'g/mL' for g/mL and the units
 * equal to it (g/cm³, g/cc, g/cu cm, kg/L, kg/dm³), 'kg/m3' for kg/m³ (1000 times smaller), 'other'
 * for any other unit of mass per something (g/L, mg/mL, g/dL, lb/gal, g/100 mL, g/mol, "/L"), and
 * null where no such unit follows ("0.98 at 20 °C/4 °C"). A unit elsewhere in the text, another
 * value's ("0.79 at 20 °C, 6.59 lb/gal"), is not this number's.
 */
export function unitAfterNumber(rest: string): 'g/mL' | 'kg/m3' | 'other' | null {
  // (whitespace as one space, so a line break after the unit is read like any other text)
  let s = rest.replace(/\s+/g, ' ').replace(/^ ?(?:(?:to|-|–) ?\d+(?:\.\d+)? ?)?/i, '');
  // the temperature it was measured at and a "units:" label come before the unit, not instead of it
  // ("1.2 at 20 °C (kg/m3)", "1.2 (20 °C, g/L)", "1.2 (units: g/L)"); a unit with its own number
  // before it is that number's ("0.79 at 20 °C, 6.59 lb/gal"), so the reading stops there
  for (let was = ''; was !== s;) {
    was = s;
    s = pastConditions(s).replace(/^[ ([,:–—-]+/, '');
    // (with the bracket that closes after it: "1.92 (20 °C) g/L")
    const cool = s.replace(TEMPERATURE_CLAUSE, '');
    s = (cool === s ? s : cool.replace(/^ ?[)\]]/, '')).replace(/^units? ?:?/i, '');
  }
  // (a mass per mole, "1.2 g mol-1", "g·mol−1", "g.mol-1", "g*mol-1", "g (mol-1)", "gmol-1", "g/mmol",
  // "g per mole": a molar mass, never a density)
  if (/^(?:kilograms?|kg|milligrams?|mg|[µμu]g|grams?|gms?|g)\s*(?:[·⋅.*/]|per\b)?\s*\(?\s*[kmµμun]?mol(?:es?|s)?(?![a-z])/i.test(s)) return 'other';
  // redos-ok: every run of whitespace is one space by now (the first line), so there is one way to split it
  const m = /^(kilograms?|kg|milligrams?|mg|[µμu]g|grams?|gms?|g|pounds?|lbs?|oz)(?![a-z])(\s*\/\s*|\s*per\s+|\s*[·⋅]\s*|\s+)?(.*)$/i.exec(s);
  if (!m) return /^\/\s*[a-z\d]/i.test(s) ? 'other' : null;
  const [, mass, sep = '', tail] = m;
  const vol = /^(cu\.?\s*-?\s*(?:cm|dm|m)|cubic\s+(?:centi|deci)?met(?:er|re)s?|[cd]?m\s*(?:3|³|\^\s*3|\^?\s*[-−⁻]\s*3|⁻³)|c\.\s*c\.?|cc|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?)(?![a-z0-9])/i.exec(tail)?.[1];
  // (a mass with no "/" or "per" counts only with a volume after it, "g L−1", "g cm−3")
  if (!/\/|per/i.test(sep) && !vol) return /[·⋅]/.test(sep) ? 'other' : null;
  if (!vol) return 'other';
  const v = vol.toLowerCase().replace(/[\s^⁻−.-]/g, '').replace('³', '3').replace(/^cubic(centi|deci)?met(?:er|re)s?$/, (_, p) => (p === 'centi' ? 'cucm' : p === 'deci' ? 'cudm' : 'cum'));
  const g = /^(?:g|gms?|grams?)$/i.test(mass), kg = /^(?:kg|kilograms?)$/i.test(mass);
  if (g && /^(?:cucm|cm3|cc|ml|millilit(?:er|re)s?)$/.test(v)) return 'g/mL';
  if (kg && /^(?:cudm|dm3|l|lit(?:er|re)s?)$/.test(v)) return 'g/mL';
  if (kg && /^(?:cum|m3)$/.test(v)) return 'kg/m3';
  return 'other';
}
// The name before a relative density.
const RELATIVE_DENSITY = /relative density|specific gravity/i;
/** One with no such name, said by what it is compared with: "(H₂O, 4 °C = 1): 1.2", "Density (water = 1): 0.98". */
const AGAINST_WATER = /^\s*(?:(?:liquid |solid )?density ?:? ?)?(?=\( ?(?:water|h[2₂]o)\b[^()]{0,40}= ?1(?:\.0{1,3})?(?:(?: at |, ?)[^()]{1,16})?\))/i;
// (a decimal comma, "1,25", is not read; a comma after a number with a decimal point is a separator only when a
// temperature follows it, "1.25,20 °C": "1.5,3.0" and "0.9,5" are no density; outside review of PR #1250)
const PLAIN_NUMBER = /^(?:\d+\.\d+(?!\d|\.\d)(?:(?=,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b))|(?!,\d))|\d+(?!\d|[.,]\d))/;
/** A degree sign as records write it ("°", "℃", "˚C", "oC", "deg C", "DEG C"; not "1.365 deg 15 C"). */
const SIGNED_DEGREES = /^\s?(?:[°º˚⁰℃℉]|deg(?:rees?)?\b\.?(?!\s?\d)|deg(?=[CFK]\b)|o(?=[CF]\b))(?:\s?(?:C(?:elsius|entigrade)?|F(?:ahrenheit)?|K(?:elvin)?)\b)?/i;
/** The same, or C, F or K alone. */
function degreesAt(t: string): RegExpExecArray | null {
  return SIGNED_DEGREES.exec(t) ?? /^\s?(?:C|F|K|Celsius|Centigrade|Fahrenheit|Kelvin)\b/i.exec(t);
}
/** A second number after a first: the end of a range, a tolerance, the next of a list ("20-25", "20±5", "20 and 25"), or the temperature of the water it is compared with ("20/4"). */
const SECOND = /^\s?(\/|±|\+\s?\/?\s?[−-]|[−–—-]|to\b|and\b|or\b|,(?=\s))\s?[−-]?(\d+(?:\.\d+)?)/i;
/** A number with one of these after it is a pressure. */
const PRESSURE = /^\s?(?:atm(?:ospheres?)?|[kmµμu]?bar[sag]?|[hkM]?Pa|mm(?:\.?\s?(?:of\s?)?(?:Hg|mercury))?|torr|psi[ag]?|p\.\s?s\.\s?i\.?)(?![a-z])/i;
/** What may stand between a temperature and the density measured at it. */
const BETWEEN = /^(?:[\s:=,~≈<>≤≥@/−–—-]|(?:is|was|at|and|or|d|D|about|circa|ca\.?|approx(?:imately|\.)?|vs\.?|water|h[2₂]o|relative|referred|compared|to|with|under|pressure|specific gravity|relative density|density|of|the|liquid|solid|pure|molten|est(?:\.|imated)?|calc(?:\.|ulated)?|lit\.?)(?![a-z]))*$/i;

/** Where the temperature that begins with the number at `at` of a text ends ("20 °C/4 °C", "20-25 °C", "20/4", "@ 20"), or null where that number is none. */
function temperatureEnd(t: string, at: number): number | null {
  const first = /^\d+(?:\.\d+)?/.exec(t.slice(at, at + 40));
  if (!first) return null;
  const whole = !first[0].includes('.'), v = Number(first[0]);
  const said = /(?:\bat|@|\bbetween|\bfrom|\bd)\s?[−-]?$/i.test(t.slice(Math.max(0, at - 9), at)) && (whole || v >= 10 || /water at\s?$/i.test(t.slice(Math.max(0, at - 9), at)));
  let end = at + first[0].length, is = said;
  const rest = (n = 60) => t.slice(end, end + n);
  // (a small number with a decimal point and a letter alone after it, "1.2 C.", is a value; with a degree sign it is a temperature)
  const degrees = whole || v >= 5 || said ? degreesAt(rest()) : SIGNED_DEGREES.exec(rest());
  if (degrees) { is = true; end += degrees[0].length; }
  for (let n = 0; n < 4; n++) {
    const m = SECOND.exec(rest());
    if (!m) break;
    const past = t.slice(end + m[0].length, end + m[0].length + 60), more = degreesAt(past), pair = m[1] === '/', second = !m[2].includes('.');
    // ("20 °C and 760 mm Hg", and a name between slashes, "8 /3,3-Dimethylbutane/", "8 /1-Octene/")
    if (PRESSURE.test(past) || (pair && /^(?:[,'′]\S|-[a-z])/i.test(past))) break;
    if (!is) {
      // ("24.5/0.97": a temperature and the value at it. "13.6/4.0", "13.6/3.5" and "22.5/3.0" are a value and its temperature:
      // no substance is denser than osmium, 22.59, and a temperature is seldom under 1 or written to a hundredth; not "20/2.00: 0.98", with the value after it)
      if (pair && !more && v >= 10 && !second && Number(m[2]) < 3.9 && !/^\s?(?:(?:[([][^()[\]]{1,40}[)\]]\s?){1,2}[:=,;]|[:=])\s?\d+\.\d/.test(past) && (v > 22.6 || Number(m[2]) < 1 || /\.\d\d/.test(m[2]))) return end;
      // ("13.5, 20.0 °C" is a value and its temperature)
      if (m[1] === ',' && more && !whole && !/^[\s:=]{0,3}\d+\.\d/.test(past.slice(more[0].length))) return null;
      // a value may have its temperature after a slash, a dash or "to" ("13.6/4", "0.98/20 °C", "1.02 - 20 °C"): two
      // temperatures are whole numbers, or alike ("15.5/15.5"), or have a value after them ("15.6/4: 0.98"); a single
      // digit is a value where none follows ("1 - 20 °C", "7-9")
      const value = /^[\s:=]{0,3}\d+\.\d/.test(past.slice(more?.[0].length ?? 0));
      // (a range written with decimals has a value after it, or its degrees and decimals at both ends: "20.5-21.5 °C", not "13.6 - 20 °C")
      if (pair ? !(whole || m[2] === first[0] || (v >= 10 && value)) : (!whole && !(v >= 10 && (value || (more && !second)))) || (v < 10 && !value) || !(more || value || (second && !/^\s?[%a-z]/i.test(past)))) return null;
      is = true;
    } else if (!more) {
      // (after a temperature, "at 20/0.98" and "at 20, 0.98" have the value there; "at 15.6/15.6: 0.98" has it later)
      // ("at 20/0.98, 24.5/0.97" goes on with the next pair, not with this one's value)
      const later = m[2] === first[0] || /^[\s:=,]{0,3}\d+\.\d+(?!\d|\s?\/\s?\d)/.test(past)
        // ("at 20/15.5, 25/15.5: 0.98": pairs of temperatures, with the value after the last)
        || (Number(m[2]) >= 10 && /^\s?,\s\d+(?:\.\d+)?\s?\/\s?\d+(?:\.\d+)?\s?(?:,|[:=]\s?\d+\.\d)/.test(past));
      if (pair ? !second && !later : !second || (m[1] === ',' && !/^\s?(?:,(?=\s)|and\b|or\b)/.test(past))) break;
    }
    end += m[0].length + (more?.[0].length ?? 0);
  }
  // (a whole number and then one with a decimal point, "25 0.98", "20 = 0.98")
  if (!is && whole && /^\s*[:=]?\s*\d+\.\d/.test(rest(20))) return end;
  return is ? end : null;
}

/** Whether the brackets before a value name a unit that is not g/mL, whatever words stand before it: "(g/L)", "(20 °C, kg/m3)", "(in units of g/L)". A number's own unit is that number's. */
const otherLabel = (remarks: string): boolean => (remarks.slice(0, 400).match(/\([^)]*\)|\[[^\]]*\]/g) ?? [])
  .some((r) => [r, ...[...r.matchAll(/[a-zµμ]+/gi)].filter((m) => !/[\d./·⋅-]$|\d\s$/.test(r.slice(Math.max(0, m.index - 2), m.index))).map((m) => r.slice(m.index))].some((u) => /^(?:kg|other)/.test(unitAfterNumber(u) ?? '')));

/** Whether what follows a number says it is no density: an amount it is given for, a percentage, a solution's strength ("1.02 M", "1.02 N HCl"), a viscosity or a power of ten. */
export const otherQuantity = (rest: string): boolean => PER_AMOUNT.test(rest) || /^\s?(?:(?:to|[-−–])\s?\d+(?:\.\d+)?\s?)?(?:%|percent|per cent|mol(?:e|es|ar|al)?\b|c(?:P|St)\b|(?:wt|weight)\.?\s?(?:%|per)|[x×*]\s?10)/i.test(rest) || /^\s?[MN](?!\w|\/A\b|\.\s?[a-z]|\s?=)/i.test(rest);

/** The density after a name that ends at `from`, past the temperatures, pressures and remarks before it: where it begins and ends; null where the text has none that is sure. */
function valueAfter(t: string, from: number, first = /^[^:\d([]*:?\s*/): { at: number; end: number; remarks: string } | null {
  let end = from, remarks = '', past = false;
  // (the 2 of H2O is no number)
  t = t.replace(/h2o/gi, 'h₂o');
  for (let n = 0; n < 8; n++) {
    // (a remark in brackets, "(water = 1)", "(20/4 °C)", "[20 °C]")
    const bracket = /^[\s:,]{0,3}(\([^)]{0,80}\)|\[[^\]]{0,80}\])/.exec(t.slice(end, end + 90));
    // (a solution's, "at 20 °C (10% solution): 1.07")
    if (bracket && past && bracket[1].includes('%') && !/^[^%]*(?:\b100(?:\.0+)? ?%|\b9\d(?:\.\d+)? ?% ?(?:pure|purity)\b)[^%]*$/i.test(bracket[1])) return null;
    if (bracket) { remarks += bracket[1]; end += bracket[0].length; continue; }
    const gap = /^[^\d([]{0,80}/.exec(t.slice(end, end + 81))![0], at = end + gap.length;
    if (!/\d/.test(t[at] ?? '')) return null;
    if (past ? !BETWEEN.test(gap) : first.exec(gap)![0] !== gap) return null;
    // (a pressure with its thousands apart, "1,013 hPa")
    const thousands = /^\d{1,3}(?:,\d{3})+/.exec(t.slice(at, at + 20))?.[0];
    if (thousands && PRESSURE.test(t.slice(at + thousands.length, at + thousands.length + 40))) { end = at + thousands.length + PRESSURE.exec(t.slice(at + thousands.length, at + thousands.length + 40))![0].length; past = true; continue; }
    // ("Specific gravity, water = 1.26", "vs water = 1.26" are the value too, unless it could be water's own, 0.95 to 1.00, or its temperature, 4.0 or 15.6)
    const ofWater = /(?:,|\bvs\.?|\bversus) ?(?:water|h₂o)\s?=\s?$/i.test(gap) && /^(?:0\.(?:[0-8]|9[0-4])|1\.(?!00|0\s?$)\d|(?!3\.9|4\.0)[2-9]\.\d)\d*\s?$/.test(t.slice(at, at + 40)) && t.length < at + 40;
    // (the 1 of "water = 1", or water's own density; "relative to water = 1.02" is the value itself, where nothing but a temperature follows)
    if (/(?:water|h₂o)\s?=\s?$/i.test(gap) && !ofWater && !(/\b(?:relative|compared|referred) to (?:water|h₂o)\s?=\s?$/i.test(gap) && /^(?:0\.(?!99)|1\.(?!0+(?!\d))|[2-9]|1\d)[\d.]*(?:(?:\sat\s|\s?@\s?|\s)\d+\s?(?:°\s?|deg\s?)[CFK]\.?)?\s?$/i.test(t.slice(at, at + 40)) && t.length < at + 40)) { end = at + /^[\d.]+/.exec(t.slice(at, at + 40))![0].replace(/\.$/, '').length; continue; }
    const degrees = temperatureEnd(t, at);
    if (degrees !== null) { end = degrees; past = true; continue; }
    const number = PLAIN_NUMBER.exec(t.slice(at, at + 60))?.[0];
    // (nor a number in a name or a count of something, "of 2-propanol: 0.785", "of the 1:1 mixture", "of 3 samples")
    const beside = number ? t.slice(at + number.length, at + number.length + 40) : '';
    if (/^(?:['′,:-]?\d*-[a-z]|:\d)/i.test(beside) || (/\b(?:of|the|pure|molten)\b/i.test(gap) && /^\s(?!(?:at|to|and|or|for|g|gm|grams?|kg|relative|compared|referred|approx|about|ca|water|liquid|solid)\b)[a-z]/i.test(beside)) || (/\bof\s$/i.test(gap) && (!number?.includes('.') || /^\s?(?:[mk]?g|gms?|grams?)\s(?!\s?(?:\/|per\b|cu\b|cubic|c?m|cc|m?l\b))/i.test(beside)))) return null;
    // (a value below zero is none)
    if (!number || /(?:^|[\s:=])[−-]$/.test(gap)) return null;
    end = at + number.length;
    // (a remark between slashes and "/water" are no unit: "2.066 at 15 °C /Disodium phosphate dihydrate/", "1.02 at 20 °C/water")
    const rest = t.slice(end, end + 200).replace(SLASH_REMARK, ' ').replace(/\s\/(?!\s?(?:cu|cubic|c?m[23³]?|dm[3³]?|cc|m?l|lit\w*|gal\w*|ft|mol)\b)[^/]{1,200}\/(?=[\s.,;)]|$)/gi, ' ').replace(/\/\s?(?:water|h₂o|room|ambient)(?![a-z])/i, ' ');
    if (PRESSURE.test(rest)) { end += PRESSURE.exec(rest)![0].length; past = true; continue; }
    // (nor a range of pressures, "1.013–1.05 bar")
    const upTo = /^\s?(?:[-–—−]|to)\s?\d[\d.,]{0,12}/.exec(rest)?.[0].length ?? 0;
    if (upTo && PRESSURE.test(rest.slice(upTo))) { end += upTo + PRESSURE.exec(rest.slice(upTo))![0].length; past = true; continue; }
    // (nor a solution's strength, "Specific gravity @ 17.5 °C: 5% solution, 1.0407", a power of ten or another unit's number)
    if (otherQuantity(rest) || (!/^\s?\/\s?\d/.test(rest) && (unitAfterNumber(rest) ?? 'g/mL') !== 'g/mL')) return null;
    return { at, end, remarks };
  }
  return null;
}

/**
 * A relative density in a text, past the temperature it was measured at ("Specific gravity @ 15 °C = 1.001" is 1.001, not
 * 15); null where only a temperature follows its name ("3.654 at 21.7 °C, relative density to water at 4 °C").
 */
function relativeDensity(t: string): { index: number; 0: string; 1: string; 2: string } | null {
  const name = RELATIVE_DENSITY.exec(t) ?? AGAINST_WATER.exec(t);
  if (!name) return null;
  const from = name.index + name[0].length, m = valueAfter(t, from);
  // (a gas's, "Specific gravity of gas at 20 °C: 1.5")
  if (!m || /\b(?:gas|vapou?r|air)\b(?!-free)/i.test(t.slice(from, m.at))) return null;
  return { index: name.index, 0: t.slice(name.index, m.end), 1: m.remarks, 2: t.slice(m.at, m.end) };
}
/** A gas's or vapor's tag in brackets: "(gas)", "(VAPOR)", "(cold gas)", "(gaseous, 20 °C)". */
const GAS_TAG = /\(\s*(?:[a-z]+\s+)?(?:gas(?:eous)?|vapou?r)\s*[),]/i;

/** The temperatures in a text; a product's number, a small k right after it or a K with a colon ("Grade 22k 46 °C", "Grade 22K: 46 °C"), is no kelvin, and how fast it was heated, "10 K/min", no temperature. */
const temperatures = (t: string) => [...t.matchAll(TEMPERATURES)].filter((m) => (!/\dk$/i.test(m[0]) || (m[2] === 'K' && t[m.index + m[0].length] !== ':')) && !HEATING_RATE.test(t.slice(m.index + m[0].length, m.index + m[0].length + 14)));

/** A temperature in °C from text such as "115.2 °C", "239 °F (NTP, 1992)" or "388 K"; null if none is written. */
export function readTemperature(texts: string[]): number | null {
  for (const raw of texts) {
    const t = joinedMinus(plainDegrees(withLeadingZero(raw)));
    // (a range "-42 to -41 °C" or "40-42 °C": the first number)
    const m = temperatures(t)[0];
    if (!m) continue;
    return celsiusOf(m);
  }
  return null;
}

/** A melting or boiling point's text without the parts that are a solution's; empty when no temperature is left in it. */
export function ownTemperature(text: string): string {
  const own = withoutSolutions(text);
  return own !== text && readTemperature([own]) === null ? '' : own;
}

/** The same for a boiling point, empty too when it can only be the water's of a salt's solution (`smiles`: the compound's). */
export function ownBoiling(text: string, smiles: string | null | undefined): string {
  const own = ownTemperature(text);
  return waterBoils(readTemperature([own]) ?? 0, own, smiles) ? '' : own;
}

/** The °C of a temperature found by `temperatures`. */
function celsiusOf(m: RegExpExecArray): number {
  const v = toNum(m[1]), u = m[2].toUpperCase();
  return u === 'C' ? v : u === 'F' ? ((v - 32) * 5) / 9 : v - 273.15;
}

/**
 * A melting point in °C. A temperature the compound only decomposes, sublimes or explodes at ("Decomposes
 * at 250 °C") is taken when no text gives one it melts at ("Starts to decompose at 320 °C and melts at
 * 375 °C" is 375), and `how` says what happens there; it also marks a compound that decomposes as it
 * melts, "250 °C (decomposes)".
 */
export function readMeltingPoint(texts: string[]): { c: number; how?: Change; q?: '<' | '>' } | null {
  let other: { c: number; how: Change; q?: '<' | '>' } | null = null;
  for (const raw of texts) {
    const t = joinedMinus(plainDegrees(withLeadingZero(oneSpace(raw))));
    let last = 0, denied = false, kept = 0, skipped: { c: number; f: boolean } | null = null;
    for (const [k, m] of temperatures(t).entries()) {
      const end = m.index + m[0].length, at = end - m[0].length + m[0].indexOf(m[1]);
      // (its clause so far, back to the last temperature: never more than 200 characters)
      const since = t.slice(Math.max(last, at - 200), at), cut = Math.max(since.lastIndexOf(';'), since.replace(/\bequiv\./g, 'equiv ').search(/\.\s(?=[A-Z][^.]*$)/)), before = since.slice(cut + 1);
      // (nor one it is said not to decompose at, "no decomposition below 150 °C")
      denied = deniedAt(before) || (denied && WITH_DENIED.test(since));
      last = end;
      if (denied) continue;
      // (one it changes at, after those it is said to be stable to, is as good as the first)
      const first = !k || (!kept && !!changeAt(before, t.slice(end, end + 80)));
      // (after the first one, a temperature is a melting point only where the text says so or a clause starts with it,
      // so that the 20 °C of "Decomposes at 200 °C; density 1.2 at 20 °C" is none)
      // (nor the melting point of what it turns into, "to the oxide, which melts at 2000 °C")
      if (k && /\bwhich melts/i.test(before)) continue;
      if (!first && !/melt|\bm\.? ?p\b|fusion/i.test(before) && !(cut >= 0 && startsValue(before, t.slice(end, end + 80)))) continue;
      // (nor one it loses its water at, or a glass transition)
      const here = { c: celsiusOf(m), f: /F|fahr/i.test(m[0]) };
      if (meltsNot(before, t.slice(end, end + 80))) { skipped = here; continue; }
      // (nor that temperature again in another unit, "Tg 105 °C; (221 °F)")
      if (skipped && skipped.f !== here.f && /^\s*\($/.test(before) && Math.abs(skipped.c - here.c) <= 1.5) continue;
      kept++;
      const change = changeAt(before, t.slice(end, end + 80)), { c } = here;
      // (">300 °C": it had not melted there)
      const sign = qualifier(before), q = sign === '<' || sign === '>' ? { q: sign } as const : {};
      // (nor is "100 °C (sublimes)" taken before one another source gives)
      if (!change?.only && change?.how !== 'sublimes') return { c, ...(change ? { how: change.how } : {}), ...q };
      other ??= { c, how: change.how, ...q };
    }
  }
  return other;
}

/**
 * A density in g/mL from text such as "0.9819 g/cu cm at 20 °C", "1.05 g/mL", "Relative density
 * (water = 1): 0.98" or "0.98". A gas's or vapor's density ("1.45 (relative gas density)", "(air = 1)",
 * "0.637 (GAS)", "2.898 g/L", "Vapor density: 2.8") is not one: the Lab Calculator works out a
 * liquid's volume from it. Each clause of a text is read on its own, so a liquid's density written
 * beside a gas's is still found ("0.637 (GAS); 1.434 @ 20 °C (LIQ)", "Liquid density: 1.274 g/cu cm.
 * Vapor density: 2.849 g/L").
 */
export function readDensity(texts: string[], name = ''): number | null {
  for (const raw of texts) {
    const text = densityText(withLeadingZero(oneSpace(raw)));
    // ("Density (liquid): 0.98", "Density (liquid, 20 °C) 0.98" as "liquid density: 0.98")
    const clauses = text.split(/;|\.\s+(?=[A-Z])/).map((c) => c.replace(/^\s?(?:density ?)?\( ?(liquid|solid)(?:, ?(?:(?:at |@ ?)?[-−]?\d{1,3}(?:\.\d{1,2})?(?: ?(?:°|deg(?:rees?)?\.?)? ?[CFK]?)? ?(?:\/ ?\d{1,2}(?:\.\d{1,2})? ?)?(?:°|deg(?:rees?)?\.?)? ?[CFK]|[-−]?\d{1,3}(?:\.\d{1,2})? ?(?:° ?[CF]|K)? ?\/ ?[-−]?\d{1,2}(?:\.\d{1,2})?|(?:at )?(?:RT|room temp[a-z]{0,8}\.?))(?:, ?(?:at )?\d{1,4}(?:\.\d{1,3})? ?(?:atm|bar|[hkM]?Pa|torr|mbar|mm ?Hg))?)?\) ?:? ?/i, '$1 density '));
    // (after a value in g/L, a gas's, a number with nothing at all said of it is the gas's too, against air: "1.25 g/L; 1.5")
    let gas = false;
    for (const [i, t] of clauses.entries()) {
      const gasBefore = gas;
      for (const m of t.matchAll(DENSITY)) {
        const end = m.index! + m[0].length;
        const at = end - m[0].length + m[0].indexOf(m[1]);
        // (only the text near the number is looked at, so a long text stays quick)
        const lead = t.slice(Math.max(0, at - 300), at), tail = t.slice(end, end + 600);
        if (inPowerOfTen(lead) || isGasDensity(lead, tail, true) || /critical/i.test(lead) || solutionDensity(lead) || isBulk(lead, tail) || anotherDensity(tail, name)) continue;
        const v = toNum(m[1]);
        const u = m[2].toLowerCase();
        // g/L is how a gas's density is written; kg/m³ under 10 (0.01 g/mL) is a gas's too
        if (/^g\s*\/\s*l/.test(u)) { gas ||= !/solub|dissol|miscib|water/i.test(lead + tail.slice(0, 60)); continue; }
        const g = /^kg\s*\/\s*(?:m|cu)/.test(u) ? v / 1000 : v;
        if (g >= 0.05 && g <= 25) return g;
      }
      const gasUnit = i > 0 && gasInUnit(clauses[i - 1]);
      gas ||= gasInUnit(t);
      if (gasAlone(clauses[i + 1], clauses[i + 2])) continue;
      // (nor a relative density after a gas's in another unit, against air unless the text says of what: "1.25 kg/m³; Relative density: 1.5")
      const rel = relativeDensity(t);
      // (nor one whose label has another unit, "Relative density (g/L): 1.25")
      if (rel && !(gasUnit && !/\b(?:liq(?:uid)?|solid|water|h[2₂]o)\b/i.test(t)) && !/gas|vapou?r|air(?!-free)/i.test(rel[1] ?? '') && !otherLabel(rel[1] ?? '')) {
        const at = rel.index + rel[0].length - rel[2].length;
        // (a decimal comma, "1,25", is not read, and the same range as a density with its unit)
        const v = toNum(rel[2]);
        if (!solutionDensity(t.slice(0, at)) && !hasPowerOfTen(t.slice(rel.index + rel[0].length)) && !isGasDensity(t.slice(0, at), t.slice(rel.index + rel[0].length)) && !anotherDensity(t.slice(rel.index + rel[0].length), name) && v >= 0.05 && v <= 23) return v;
      }
      // a bare number that can only be a density: one that starts its clause, on its own ("0.98",
      // "0.98 at 20 °C/4 °C", "1.434 @ 20 °C (LIQ)", "0.98 to 0.99"; a range's first number), not a
      // percentage or a number with another unit
      // (and a number with a decimal point straight before a comma and a temperature, "0.98,20 °C", whose comma is no
      // decimal comma; a comma and another number that is no temperature, "1.5,3.0 g/mL", is none; outside review of PR #1250)
      const bare = /^\s*(?:liquid |solid )?density (?:at|@) ?(\d{1,2})(?=(?: ?° ?[CF])?(?: ?[:=]| about| approx[a-z]{0,8}\.?| ca\.?| circa)? ?[~≈]? ?\d\.\d)/i.exec(t) ?? /^\s*(?:liquid |solid )?density (?:about|approx[a-z]{0,8}\.?|ca\.?|circa|[~≈]) ?(\d{1,2}\.\d{1,4})(?=\s?(?:$|\(|at\b|@))/i.exec(t) ?? /^\s*(?:(?:liquid |solid )?density ?(?:[:=] ?)?)?(\d+(?:\.\d+)?)(?=\s*(?:(?:to|-|–)\s*\d+(?:\.\d+)?\s*)?(?:$|\(|at\b|@|,(?!\d)|\/|deg\b))/i.exec(t) ?? /^\s*(?:(?:liquid |solid )?density ?(?:[:=] ?)?)(\d+(?:\.\d+)?)(?= ?°)/i.exec(t) ?? /^\s*(?:(?:liquid |solid )?density ?(?:[:=] ?)?)?(\d+\.\d+)(?=,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b))/i.exec(t);
      // (nor a number with a unit of mass per volume after it that the reading above doesn't take,
      // "1.2 (g/L)", "1.2/L", "1.2, mg/mL": that is the number's unit, not g/mL; kg/m³ is divided by 1000)
      if (!bare || /mm|(?:^|[^a-z])[kmh]?Pa\b|atm|bar\b/i.test(t) || PRESSURE.test(t.slice(bare[0].length)) || isGasDensity('', t.slice(bare[0].length))) continue;
      if (isBulk('', t.slice(bare[0].length)) || anotherDensity(t.slice(bare[0].length), name)) continue;
      // (nor the temperature a density was measured at, "Density: 20 deg C: 0.98", "20/4 0.98": the density is after it)
      const start = bare[0].length - bare[1].length;
      if (temperatureEnd(t, start) !== null) {
        const m = valueAfter(t, start), w = m ? toNum(t.slice(m.at, m.end)) : 0;
        // (nor one whose label says another unit, a powder, a solution or a critical density after the temperature: "Density: 20 °C (g/L): 1.25")
        const label = m ? t.slice(0, m.at) : '';
        if (m && w > 0.3 && w < 25 && !otherLabel(m.remarks) && !/critical/i.test(label) && !solutionDensity(label) && !isGasDensity(label, t.slice(m.end)) && !isBulk(label, t.slice(m.end)) && !anotherDensity(t.slice(m.end), name)) return w;
        continue;
      }
      const unit = unitAfterNumber(t.slice(bare[0].length).replace(SLASH_REMARK, ' '));
      if (unit === 'other') { gas ||= /^[^;]{0,40}\bg ?\/ ?l\b/i.test(t.slice(bare[0].length)) && !/solub|dissol|miscib|water/i.test(t); continue; }
      if (gasBefore && /^[\d.\s]+$/.test(t)) continue;
      // (with its unit in brackets, a gas's or vapor's tag can come after that: "105 (kg/m³) (vapor)";
      // up to where another value starts, ", 6.59 lb/gal")
      if (unit && GAS_TAG.test(t.slice(bare[0].length).split(/[,;]\s*[−-]?\d/)[0])) continue;
      const v = Number(bare[1]);
      if (unit === 'kg/m3') {
        if (v / 1000 >= 0.05 && v / 1000 <= 25) return v / 1000;
        continue;
      }
      // (a number with no unit is taken only above 0.3, where few things but a density are; one
      // written in g/mL is a density from 0.05, as with its unit read above)
      if (unit === 'g/mL' ? v >= 0.05 && v <= 25 : v > 0.3 && v < 25) return v;
    }
  }
  return null;
}

/**
 * A flash point in °C: the closed-cup one where a source gives both ("24.4 °C (Tag open cup), 17.8 °C
 * (Tag closed cup)"), as Physical Constants shows it, or where another source gives one; else the first.
 */
export function readFlashPoint(texts: string[]): number | null {
  for (const raw of texts) {
    const t = joinedMinus(plainDegrees(withLeadingZero(raw)));
    let last = 0;
    for (const m of temperatures(t)) {
      const end = m.index + m[0].length, unit = m[2].toUpperCase();
      const own = ownPart(t.slice(end).split(';')[0].replace(SAME_IN_BRACKETS, ' '), unit, toCelsius(m[1], unit));
      if (closedCup(own, t.slice(Math.max(last, t.lastIndexOf(';', m.index) + 1), end - m[0].length + m[0].indexOf(m[1])))) return readTemperature([m[0]]);
      last = end;
    }
  }
  return readTemperature(texts);
}

/** A vapor pressure in kPa from text such as "20.8 mm Hg at 25 °C", "2.8 kPa" or "0.03 atm". */
export function readPressure(texts: string[]): number | null {
  return readPressureAt(texts)?.kPa ?? null;
}

/** A pressure as typed, with a minus before it: "-5 kPa", "-5 to -3 kPa", "-5e-3 kPa". */
const SIGNED_PRESSURE = /([−-]?)\s?(\d[\d.,]{0,20}|\.\d{1,12})(?:e[-−+]?\d{1,3})?(?:\s?(?:±|\+\s?\/\s?[-−]|to|[-–−])\s?[−-]?[\d.]{1,12}(?:e[-−+]?\d{1,3})?)?\s?(?:atm|[kmµμu]?bar|[hkmM]?Pa|mm|torr|psi)/gi;
/** Whether a text gives the pressure read from it below zero, "-5 kPa" or "-10 °C: -5 kPa": the sign of the pressure itself, not of a temperature before it, "-40 °C, -40 °F: 1.5 mm Hg". */
function belowZero(raw: string, low: number): boolean {
  const read = [...raw.slice(0, 2000).matchAll(SIGNED_PRESSURE)].map((m) => ({ v: Number(m[2].replace(/,/g, '')), minus: !!m[1] && /(?:^|[:,;=(])$/.test(raw.slice(Math.max(0, m.index - 20), m.index).trimEnd()) }));
  return !!read[0]?.minus && !read.some((x) => !x.minus && x.v === low);
}
/**
 * A vapor pressure in kPa, the temperature it was measured at (°C, null when the text doesn't say)
 * and the < > ~ written before it: "20.8 mm Hg at 25 °C", "0.03 atm (20 °C)", "<0.01 mm Hg". A
 * range's first number is read. A value is taken before a limit another source gives. A solution's is
 * left out, and with the compound's `smiles` its water's (waterVapor).
 */
export function readPressureAt(texts: string[], smiles = ''): { kPa: number; at: number | null; q: string } | null {
  let limit: { kPa: number; at: number | null; q: string } | null = null;
  for (const text of texts) {
    const raw = ownPressure(text);
    const r = readVaporPressure(raw, true);
    if (!r || waterVapor(kPaOf(r.v, r.unit) / 0.133322, smiles)) continue;
    // (a number written negative is kept so, "-5 kPa": it is no pressure, and is not to look like one)
    const got = { kPa: kPaOf(belowZero(raw, r.low) ? -r.low : r.low, r.unit), at: r.atC, q: r.q };
    if (r.q !== '<' && r.q !== '>') return got;
    limit ??= got;
  }
  return limit;
}

/** A pressure in kPa, millipascals ("mPa") told apart from megapascals ("MPa") by their case. */
function kPaOf(v: number, unit: string): number {
  return unit === 'mPa' ? v / 1e6 : toKpa(v, unit);
}

function toKpa(v: number, unit: string): number {
  const u = unit.toLowerCase().replace(/\s/g, '');
  if (u === 'mmhg' || u === 'torr') return v * 0.133322;
  if (u === 'kpa') return v;
  if (u === 'hpa' || u === 'mbar') return v / 10;
  if (u === 'mpa') return v * 1000;
  if (u === 'pa') return v / 1000;
  if (/^[µμu]bar$/.test(u)) return v / 10000;
  if (u === 'atm') return v * 101.325;
  if (u === 'psi') return v * 6.894757; // NIST SP 811, appendix B.8
  return v * 100; // bar
}

/** A solution's strength anywhere in a text, "1.3442 at 20 °C, 10% solution" or "10% solution, 1.3442"; "100% solution" is the compound itself, and 90% or more written before the solution word is how pure it is, "purity 99%". */
const OF_STRENGTH = /(?:^|[^\d.])(?!100(?:\.0+)? ?(?:(?:wt|mass)\.? ?)?(?:%|per))\d{1,3}(?:\.\d{1,3})? ?(?:(?:wt|mass)\.? ?)?(?:%|per ?cent\b)[^;]{0,30}\b(?:solutions?|solns?|aq|aqueous|in water)\b|\b(?:solutions?|solns?|aq|aqueous)\b(?:(?!solub|dissolv|miscib)[^;]){0,30}(?:^|[^\d.])(?!(?:9\d|100)(?:\.\d{1,3})? ?(?:(?:wt|mass)\.? ?)?(?:%|per))\d{1,3}(?:\.\d{1,3})? ?(?:(?:wt|mass)\.? ?)?(?:%|per ?cent\b)/i;
/** The same after an index: "1.3330 for 70%", "1.3330 for solution of 70-72% w/w at 20 °C", "1.3330 for 70% w/w (NTP, 1992)"; not how pure it is, "for 99%", "for 95-99%", "purity of 85%", nor a grade or an isomer, "for 80% cis", "for 80%, cis isomer". */
const INDEX_OF_SOLUTION = /\bfor (?:an? )?(?:(?:solutions?|solns?\.?) of )?(?!(?:9\d|100)(?:\.\d{1,3})?(?: ?[-–] ?\d{1,3}(?:\.\d{1,3})?)? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per))\d{1,2}(?:\.\d{1,3})?(?: ?[-–] ?\d{1,2}(?:\.\d{1,3})?)? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent\b)(?: ?\(?(?:w\/[wv]|v\/v|by (?:weight|volume))\)?)? ?(?:at\b|@|,(?! ?(?:[a-z()±+-]{1,20}[ -])?(?:cis|trans|[ez]|syn|anti|endo|exo|threo|erythro|meso|racemic|racemate|mix(?:ed|ture)|isomers?|diastereomers?|enantiomers?|ee|de|tech(?:nical)?|commercial|practical|reagent|analytical|lab(?:oratory)?|grade|pure|purity|purum|assay|min(?:imum)?)\b)|\.?$|\((?:(?:at |@ ?)?\d|[a-z]{2,}[^()]{0,20}\d{4}\)))/i;
/**
 * A part after a ";" that says nothing but what solution the index before it was measured on: "10% aq.", "10 wt% NaOH
 * solution", "1 M soln". What the compound dissolves in ("aq. solubility 5%") or how pure it is ("99% purity") says
 * nothing about the index, so it is not joined to it.
 */
const JUST_STRENGTH = /^[\s,(]{0,3}(?:(?!(?:9\d|100)(?:\.\d{1,3})? ?)\d{1,3}(?:\.\d{1,3})?(?: ?[-\u2013] ?\d{1,3}(?:\.\d{1,3})?)? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent)(?: ?\(?(?:w\/[wv]|v\/v|m\/m|by (?:weight|volume))\)?)?|\d{1,3}(?:\.\d{1,3})? ?(?:[MN]|mol ?\/ ?L|molar))(?: (?:aq(?:ueous|\.)?|in water))?(?: (?:[A-Za-z][A-Za-z0-9()]{0,11} )?(?:solutions?|solns?\.?|aq(?:ueous|\.)?))?[\s).]{0,3}$/i;
/** And by its molarity: "1.3442 of a 1 M solution", "1.3442 for 1 mol/L SOLUTION". */
const INDEX_OF_MOLAR = /\b\d{1,3}(?:\.\d{1,3})? ?(?:[MN]|mol ?\/ ?L|mol dm-3|molar) (?:[Aa][Qq](?:ueous|UEOUS|\.)? )?(?:[Ss]olution|[Ss]oln|SOLUTION|SOLN)\b/;
/** Where the next index starts, whose strength is its own: the comma of "1.4500 (pure), 1.3442 for 70% w/w". */
const NEXT_INDEX = /(;|(?:, ?(?:and )?| and )(?=1\.[3-7]\d{1,4}\b(?! ?(?:atm|bar))))/;
/** A text's indices, each with what is said of it. A solution's strength before the next one, "10% solution, 1.3442" or "1.4500, 10% solution, 1.3442", may be either's, so those stay together and neither is read. */
const eachIndex = (text: string): string[] => {
  const out: string[] = [], split = text.split(NEXT_INDEX);
  // (every second one is the mark between two parts)
  for (let k = 0; k < split.length; k += 2) {
    const mark = split[k - 1];
    if (mark && mark !== ';' && (OF_STRENGTH.test(out[out.length - 1]) || INDEX_OF_MOLAR.test(out[out.length - 1]))) out[out.length - 1] += mark + split[k];
    else out.push(split[k]);
  }
  return out;
};
/** A strength written as a fraction of the mass or the volume after an index, "1.3970 (68% w/w)": the same rule a density is read by (BY_MASS). */
const strengthAfter = (part: string): boolean => {
  const m = /1\.\d{2,5}/.exec(part);
  return !!m && BY_MASS.test(part.slice(m.index + m[0].length));
};
/** A refractive index (n, about 1.3–1.8) from text such as "1.5095 at 20 °C/D"; not a solution's. */
export function readRefractiveIndex(texts: string[]): number | null {
  for (const all of texts) {
    // (what it dissolves in says nothing of what was measured: "1.4500 (99% purity, insoluble in water)"; and a strength
    // alone after a ";" is of the value before it, "1.3442; 10% solution")
    const water = all.replace(/\b(?:(?:in|un)?soluble|miscible|dissolves) (?:in|with) (?:cold |hot )?water\b/gi, ' ');
    // (a part after a ";" that gives no index of its own, only what a solution it was measured on was, belongs to the index before it: "1.3442; 10% aq.")
    const parts = water.split(';');
    const said = parts.slice(1).reduce((out, part) => (JUST_STRENGTH.test(part) ? `${out},${part}` : `${out};${part}`), parts[0] ?? '');
    const t = eachIndex(withoutSolutions(said)).filter((part) => !OF_STRENGTH.test(part) && !INDEX_OF_SOLUTION.test(part.trim()) && !INDEX_OF_MOLAR.test(part) && !strengthAfter(part)).join(';');
    // (not the pressure, wavelength, temperature or density written with it, "at 1.01 atm: 1.3330")
    const m = /(?:^|[^\d.]|[^\d]\.)(1\.\d{2,5})\b(?!\s{0,2}(?:[°×]|x ?10|deg|(?:atm(?:ospheres?)?|m?bars?|mb|[hkm]?Pa|torr|mm|[nµμu]m|microns?|g)\b))/i.exec(t);
    if (m) return Number(m[1]);
  }
  return null;
}

// ---------------------------------------------------------------- lab calculations

export type CalcUnit = 'mmol' | 'mol' | 'equiv' | 'mg' | 'g' | 'uL' | 'mL';
export const CALC_UNITS: { value: CalcUnit; label: string }[] = [
  { value: 'mmol', label: 'mmol' }, { value: 'mol', label: 'mol' }, { value: 'equiv', label: 'equiv' },
  { value: 'mg', label: 'mg' }, { value: 'g', label: 'g' }, { value: 'uL', label: 'µL' }, { value: 'mL', label: 'mL' },
];

/** A row the Analysis panel works out for what is selected: an amount, and what to show for it. */
export interface LabCalc {
  id: string;
  /** Its name in the panel ("0.5 mmol"); blank: made from the amount. */
  name: string;
  amount: number;
  unit: CalcUnit;
  /** For equiv: the reaction's scale, mmol. */
  scale: number;
  mass: boolean;
  /** The neat volume (liquids, from the density). */
  volume: boolean;
  /** The volume of a solution of this molarity (M); null: not shown. */
  solution: number | null;
  /** The amount in mmol (when given as a mass or volume). */
  mmol: boolean;
  /** Significant figures. */
  sig: number;
}

export const unitLabel = (u: CalcUnit) => CALC_UNITS.find((x) => x.value === u)?.label ?? u;

/** The calculation's name: its own, or the amount ("0.5 mmol", "1.2 equiv"). */
export function calcName(c: LabCalc): string {
  return c.name.trim() || `${c.amount} ${unitLabel(c.unit)}`;
}

/** A number to `sig` significant figures, without a trailing ".0" a chemist wouldn't write. */
export function sigFig(x: number, sig: number): string {
  if (!isFinite(x)) return '—';
  if (x === 0) return '0';
  const places = (v: number) => Math.min(8, Math.max(0, sig - 1 - Math.floor(Math.log10(Math.abs(v)))));
  const digits = places(x);
  // halves round up (39.55 → 39.6), as on paper, not down as the float 39.549999… would
  const f = 10 ** digits;
  const r = Math.round(x * f * (1 + 1e-12)) / f;
  // rounding up to the next power of ten (9.996 → 10.00) takes a digit more before the point, so one fewer after it
  return r.toFixed(r !== 0 ? Math.min(digits, places(r)) : digits);
}

/** A mass in mg, written in mg, g or µg as suits its size. */
function massText(mg: number, sig: number): string {
  if (mg >= 1000) return `${sigFig(mg / 1000, sig)} g`;
  if (mg < 1) return `${sigFig(mg * 1000, sig)} µg`;
  return `${sigFig(mg, sig)} mg`;
}

/** A volume in µL, written in µL or mL. */
function volumeText(uL: number, sig: number): string {
  return uL >= 1000 ? `${sigFig(uL / 1000, sig)} mL` : `${sigFig(uL, sig)} µL`;
}

export interface CalcInput {
  /** Molecular weight, g/mol. */
  mw: number;
  /** Density, g/mL, if known. */
  density: number | null;
  /** False for a solid at room temperature (no neat volume), true or null otherwise. */
  liquid: boolean | null;
}

/**
 * The parts a calculation shows for a compound ("39.6 mg", "40.3 µL"), in order; empty when it
 * can't be worked out (an amount by volume with no density, say).
 */
export function labCalc(c: LabCalc, x: CalcInput): string[] {
  if (!(x.mw > 0) || !(c.amount > 0)) return [];
  const d = x.density && x.density > 0 ? x.density : null;
  let mmol: number;
  switch (c.unit) {
    case 'mmol': mmol = c.amount; break;
    case 'mol': mmol = c.amount * 1000; break;
    case 'equiv': mmol = c.amount * (c.scale > 0 ? c.scale : 1); break;
    case 'mg': mmol = c.amount / x.mw; break;
    case 'g': mmol = (c.amount * 1000) / x.mw; break;
    case 'uL': if (!d) return []; mmol = (c.amount * d) / x.mw; break;
    case 'mL': if (!d) return []; mmol = (c.amount * 1000 * d) / x.mw; break;
  }
  const mg = mmol * x.mw;
  const out: string[] = [];
  const given = c.unit;
  if (c.mmol && given !== 'mmol' && given !== 'mol') out.push(`${sigFig(mmol, c.sig)} mmol`);
  if (c.mass && given !== 'mg' && given !== 'g') out.push(massText(mg, c.sig));
  if (c.volume && d && x.liquid !== false && given !== 'uL' && given !== 'mL') out.push(volumeText(mg / d, c.sig));
  if (c.solution && c.solution > 0) out.push(`${volumeText((mmol / c.solution) * 1000, c.sig)} of ${c.solution} M`);
  return out;
}

/**
 * Why a calculation shows nothing for a compound (labCalc gave no parts), in a few words for its
 * preview: no molecular weight, no amount, a volume with no density, a solid's neat volume, or
 * nothing ticked beyond the amount it is given in.
 */
export function labCalcEmptyWhy(c: LabCalc, x: CalcInput): string {
  // (nothing ticked to show is said first: no weight, amount or density would make it show anything)
  if (!c.mass && !c.volume && !c.mmol && !(c.solution && c.solution > 0)) return 'nothing is checked to show: check the mass, the volume, the amount in mmol or a solution';
  if (!(x.mw > 0)) return 'needs a molecular weight';
  if (!(c.amount > 0)) return 'needs an amount above 0';
  const d = x.density && x.density > 0 ? x.density : null;
  const byVolume = c.unit === 'uL' || c.unit === 'mL';
  if (byVolume && !d) return 'needs a density for an amount by volume';
  if (c.volume && !byVolume) {
    if (x.liquid === false) return 'a solid has no neat volume';
    if (!d) return 'needs a density for a volume';
  }
  return 'nothing to show: check a part other than the unit of the amount';
}

/** A new calculation: 0.5 mmol, its mass and neat volume. */
export function newCalc(id: string): LabCalc {
  return { id, name: '', amount: 0.5, unit: 'mmol', scale: 1, mass: true, volume: true, solution: null, mmol: true, sig: 3 };
}
