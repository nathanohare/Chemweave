// Numbers for the bench: a compound's density, boiling and melting points, vapor pressure, flash
// point and refractive index, read from the values PubChem's sources write out ("115.2 °C",
// "0.9819 g/cu cm at 20 °C", "20.8 mm Hg at 25 °C"), and the lab calculations the Analysis panel
// shows (the mass and volume of 0.5 mmol, say).

import { SAME_IN_BRACKETS, SLASH_REMARK, anotherSubstance, closedCup, isBulk, ownPart, ownPressure, readVaporPressure, solutionNamed, toCelsius, waterVapor, withLeadingZero } from './source-values';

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
    s = s.replace(/^[ ([,:–—-]+/, '');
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
// (a decimal comma, "1,25", is not read; a comma after a number with a decimal point is a separator only when a
// temperature follows it, "1.25,20 °C": "1.5,3.0" and "0.9,5" are no density; outside review of PR #1250)
const RELATIVE_DENSITY = /(?:relative density|specific gravity)(\s*\([^)]*\))?[^:\d(]*:?\s*([−-]?(?:\d+\.\d+(?!\d|\.\d)(?:(?=,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b))|(?!,\d))|\d+(?!\d|[.,]\d)))/i;
/** Its value where a temperature comes first: after that only brackets, "=", ":", "is" or "about" stand before it. */
const AFTER_CONDITIONS = /^(\s{0,3}\([^)]*\))?(?:[\s:=,~≈–-]|is\b|was\b|about\b|ca\.?(?![a-z])|approx(?:imately|\.)?)*([−-]?(?:\d+\.\d+(?!\d|\.\d)(?:(?=,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b))|(?!,\d))|\d+(?!\d|[.,]\d)))/i;
/** What makes the number before it a temperature: a degree or C, F or K ("15 °C", "68 F"; not "1.365 deg 15 C"), also at the end of a range ("20-25 °C"). */
const DEGREES = /^\s?(?:(?:-|–|to|\/)\s?\d+(?:\.\d+)?\s?)?(?:°|º|[Dd]eg(?:rees?)?\b(?!\.?\s?\d)|(?:C|F|K|Celsius|Fahrenheit|Kelvin)(?![\w-]))/;

/** Where the temperature at `at` of a text ends ("15 °C", "20 °C/4 °C", "20/4", "@ 20" before "= 0.98"), or null where the number there is none. */
function temperatureEnd(t: string, at: number): number | null {
  const n = /^[−-]?(\d+(?:\.\d+)?)/.exec(t.slice(at, at + 40));
  if (!n) return null;
  const rest = t.slice(at + n[0].length, at + n[0].length + 80), said = /(?:\bat|@)\s*$/i.test(t.slice(Math.max(0, at - 6), at));
  // (a value may have the temperature it is for after a slash, "0.98/20 °C")
  const pair = /^\s?\/\s?\d/.test(rest);
  if (pair ? !said && Number(n[1]) < 10 : !DEGREES.test(rest) && !(said && /^\s*[:=]\s*[−-]?\d/.test(rest))) return null;
  const all = /^(?:\s?(?:-|–|to)\s?\d+(?:\.\d+)?)?(?:\s?(?:°|º|[Dd]eg(?:rees?)?\b\.?))?(?:\s?(?:C|F|K|Celsius|Fahrenheit|Kelvin)(?![\w-]))?(?:\s?\/\s?\d+(?:\.\d+)?(?:\s?(?:°|º|[Dd]eg(?:rees?)?\b\.?))?(?:\s?(?:C|F|K|Celsius|Fahrenheit|Kelvin)(?![\w-]))?)?/.exec(rest);
  return at + n[0].length + (all?.[0].length ?? 0);
}

/**
 * A relative density as RELATIVE_DENSITY finds it, past the temperature it was measured at ("Specific gravity @ 15 °C = 1.001"
 * is 1.001, not 15); null where only a temperature follows its name ("3.654 at 21.7 °C, relative density to water at 4 °C").
 */
function relativeDensity(t: string): { index: number; 0: string; 1?: string; 2: string } | null {
  const m = RELATIVE_DENSITY.exec(t);
  if (!m) return null;
  let end = m.index + m[0].length, value = m[2], brackets = m[1] ?? '';
  // (a temperature and one it is compared to at the most: "at 68 °F, 20 °C: 0.98")
  for (let n = 0; ; n++) {
    const past = temperatureEnd(t, end - value.length);
    // (nor is a solution's strength, "Specific gravity @ 17.5 °C: 5% solution, 1.0407")
    if (past === null) return /^\s?(?:%|percent|per cent)/i.test(t.slice(end, end + 12)) ? null : { index: m.index, 0: t.slice(m.index, end), 1: brackets, 2: value };
    const next = n < 3 ? AFTER_CONDITIONS.exec(t.slice(past)) : null;
    if (!next) return null;
    brackets += next[1] ?? '';
    value = next[2];
    end = past + next[0].length;
  }
}
// what marks a value as a gas's or vapor's density: in its own clause, before it ("vapor density",
// "Gas: 1.2") or right after it ("(GAS)", "(cold gas)", "(VAPOR)", "(gaseous)", "(relative gas
// density)", "(air = 1)", "vs air"), though not another value of its own after it ("1.05 g/mL
// (vapor density 3.2, air = 1)") or a word that only starts with gas ("(Gas Chromatography grade)")
const GAS_BEFORE = /vapou?r|gas\s*(?:density|specific gravity|:)|relative gas|\bgaseous\b/i;
/** A gas's or vapor's tag in brackets: "(gas)", "(VAPOR)", "(cold gas)", "(gaseous, 20 °C)". */
export const GAS_TAG = /\(\s*(?:[a-z]+\s+)?(?:gas(?:eous)?|vapou?r)\s*[),]/i;
const GAS_AFTER = /^[^(]{0,12}\(\s*(?:[a-z]+\s+)?(?:gas(?:eous)?|vapou?r)\s*[),]|\b(?:gas|vapou?r)\b\s*(?:density|phase)(?!\s*:?\s*[\d.])|air\s*=|vs\.?\s*air|relative to air|^\s*(?:gas(?:eous)?|vapou?r)\b(?!\s+(?:(?:density|specific gravity|pressure)\b[^\d]{0,20}\d|chromatograph))/i;

/** The temperatures in a text; a product's number, a small k right after it or a K with a colon ("Grade 22k 46 °C", "Grade 22K: 46 °C"), is no kelvin. */
const temperatures = (t: string) => [...t.matchAll(TEMPERATURES)].filter((m) => !/\dk$/i.test(m[0]) || (m[2] === 'K' && t[m.index + m[0].length] !== ':'));

/** A temperature in °C from text such as "115.2 °C", "239 °F (NTP, 1992)" or "388 K"; null if none is written. */
export function readTemperature(texts: string[]): number | null {
  for (const raw of texts) {
    const t = withLeadingZero(raw);
    // (a range "-42 to -41 °C" or "40-42 °C": the first number)
    const m = temperatures(t)[0];
    if (!m) continue;
    const v = toNum(m[1]);
    const u = m[2].toUpperCase();
    return u === 'C' ? v : u === 'F' ? ((v - 32) * 5) / 9 : v - 273.15;
  }
  return null;
}

/** A temperature that follows a number and a comma, with the separators after it: ",20 °C, ". */
const AFTER_TEMPERATURE = /^,\s*[−-]?\d+(?:\.\d+)?\s*(?:(?:°|[Dd]eg(?:rees?)?\.?)(?:\s?(?:C(?:elsius)?|F(?:ahrenheit)?|K(?:elvin)?))?|K(?:elvin)?\b)[\s,]*/;

/** Whether what follows a density is a temperature and then the word gas or vapor as its state ("0.637,293 K, GAS"), not the start of other words ("vapor pressure 6 kPa", "gas-free"). */
export function gasAfterTemperature(after: string): boolean {
  const m = AFTER_TEMPERATURE.exec(after);
  return !!m && /^(?:gas(?:eous)?|vapou?r)(?:\s+(?:density|phase))?\s*(?:$|\.\s*$|[,;()]|at\b|\d+(?:\.\d+)?\s*(?:atm|bar)\b)/i.test(after.slice(m[0].length));
}

/** Whether the value at `at` to `end` of a clause is a gas's or vapor's density. */
function isGas(clause: string, at: number, end: number): boolean {
  const before = clause.slice(0, at);
  const label = before.slice(Math.max(before.lastIndexOf(','), 0));
  if (GAS_BEFORE.test(label) && !/liquid|liquefied|solid/i.test(label)) return true;
  const after = clause.slice(end);
  // (a gas's tag may come after a temperature that follows the number, "0.637,-20 °C (GAS)", "0.637,20°C,(GAS)", "0.637,20 °C, GAS",
  // "0.637,20 °C gas": the temperature and its separators are skipped, then up to the next comma or semicolon)
  const temperature = AFTER_TEMPERATURE.exec(after);
  // (a number after it is another value's, "0.98,20 °C, 1.5 (GAS)": that one is the gas's, not this)
  const rest = temperature ? (/^[−-]?\d/.test(after.slice(temperature[0].length)) ? '' : ` ${after.slice(temperature[0].length)}`) : after;
  // (the vapor's own density with its number, "vapor density: 3.2 (air = 1)": that is another value, not this one)
  if (temperature && /^\s*(?:relative\s+)?(?:gas|vapou?r)\s+(?:density|specific gravity)[^\d,;]{0,20}\d/i.test(rest)) return false;
  const cut = rest.search(/[,;]/);
  return GAS_AFTER.test(cut < 0 ? rest : rest.slice(0, cut));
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
    const text = withLeadingZero(raw);
    const clauses = text.split(/;|\.\s+(?=[A-Z])/);
    for (const t of clauses) {
      for (const m of t.matchAll(DENSITY)) {
        const end = m.index! + m[0].length;
        const at = end - m[0].length + m[0].indexOf(m[1]);
        if (isGas(t, at, end) || /critical/i.test(t.slice(0, at)) || solutionNamed(t.slice(0, at)) || isBulk(t.slice(0, at), t.slice(end)) || anotherSubstance(t.slice(end), name)) continue;
        const v = toNum(m[1]);
        const u = m[2].toLowerCase();
        // g/L is how a gas's density is written; kg/m³ under 10 (0.01 g/mL) is a gas's too
        if (/^g\s*\/\s*l/.test(u)) continue;
        const g = /^kg\s*\/\s*(?:m|cu)/.test(u) ? v / 1000 : v;
        if (g >= 0.05 && g <= 25) return g;
      }
      const rel = relativeDensity(t);
      if (rel && !/gas|vapou?r|air/i.test(rel[1] ?? '')) {
        const at = rel.index + rel[0].length - rel[2].length;
        // (a decimal comma, "1,25", is not read, and the same range as a density with its unit)
        const v = toNum(rel[2]);
        if (!isGas(t, at, rel.index + rel[0].length) && !anotherSubstance(t.slice(rel.index + rel[0].length), name) && v >= 0.05 && v <= 25) return v;
      }
      // a bare number that can only be a density: one that starts its clause, on its own ("0.98",
      // "0.98 at 20 °C/4 °C", "1.434 @ 20 °C (LIQ)", "0.98 to 0.99"; a range's first number), not a
      // percentage or a number with another unit
      // (and a number with a decimal point straight before a comma and a temperature, "0.98,20 °C", whose comma is no
      // decimal comma; a comma and another number that is no temperature, "1.5,3.0 g/mL", is none; outside review of PR #1250)
      const bare = /^\s*(?:density ?(?:[:=] ?)?)?(\d+(?:\.\d+)?)(?=\s*(?:(?:to|-|–)\s*\d+(?:\.\d+)?\s*)?(?:$|\(|at\b|@|,(?!\d)|\/|deg\b))/i.exec(t) ?? /^\s*(?:density ?(?:[:=] ?)?)?(\d+\.\d+)(?=,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b))/i.exec(t);
      // (nor a number with a unit of mass per volume after it that the reading above doesn't take,
      // "1.2 (g/L)", "1.2/L", "1.2, mg/mL": that is the number's unit, not g/mL; kg/m³ is divided by 1000)
      if (!bare || /mm|Pa\b|atm|bar\b/i.test(t) || isGas(t, 0, bare[0].length)) continue;
      if (isBulk('', t.slice(bare[0].length)) || anotherSubstance(t.slice(bare[0].length), name)) continue;
      const unit = unitAfterNumber(t.slice(bare[0].length).replace(SLASH_REMARK, ' '));
      if (unit === 'other') continue;
      // (with its unit in brackets, a gas's or vapor's tag can come after that: "105 (kg/m³) (vapor)";
      // up to where another value starts, ", 6.59 lb/gal")
      if (unit && GAS_TAG.test(t.slice(bare[0].length).split(/[,;]\s*[−-]?\d/)[0])) continue;
      // (nor the temperature a density was measured at, "Density: 20 deg C: 0.98", "20/4 0.98")
      if (temperatureEnd(t, bare[0].length - bare[1].length) !== null) continue;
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
    const t = withLeadingZero(raw);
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
    const got = { kPa: kPaOf(/^\s*[−-]/.test(raw) ? -r.low : r.low, r.unit), at: r.atC, q: r.q };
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
  if (u === 'atm') return v * 101.325;
  if (u === 'psi') return v * 6.894757; // NIST SP 811, appendix B.8
  return v * 100; // bar
}

/** A refractive index (n, about 1.3–1.8) from text such as "1.5095 at 20 °C/D". */
export function readRefractiveIndex(texts: string[]): number | null {
  for (const t of texts) {
    const m = /(?:^|[^\d.]|[^\d]\.)(1\.\d{2,5})\b/.exec(t);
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
