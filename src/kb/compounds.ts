// The Physical Constants table and the compound records behind it and the pKa in Water table, made
// from compounds-data.json (built by scripts/kb/build-compounds.mjs from public-domain US
// government records via PubChem).

import data from './compounds-data.json';
import type { Cell, KbSource, KbTable } from './tables';
import { GAS_TAG, readPressureAt, unitAfterNumber } from '../chem/bench';
import { oneSpace } from '../text/space-runs';
import { notAfter } from '../regex-behind';

/** A value as its source gives it, with the source's short name. */
export interface Sourced { text: string; source: string }

/** One compound's physical data, each value with the source it came from. */
export interface CompoundRecord {
  name: string;
  cid: number;
  formula: string | null;
  mw: number | null;
  smiles: string | null;
  vp: Sourced | null;
  bp: Sourced | null;
  mp: Sourced | null;
  density: Sourced | null;
  flash: Sourced | null;
  /** pKa in water, as the source gives it. */
  pka?: Sourced | null;
}

export const COMPOUND_RECORDS = (data as unknown as { compounds: CompoundRecord[] }).compounds;

/**
 * Vapour pressure in mmHg from texts like "0.677 mm Hg at 25 °C", "65 Pa", "1.2 kPa", "1 atm" or
 * "4.5 mPa" (millipascals, told from megapascals, "MPa", by their case) or "1.5 x 10^-3 mPa"; a tolerance after the value
 * ("20.8 +/- 1 mm Hg") is not read as it.
 */
export function vpMmHg(text: string): number | null {
  return vpRead(text)?.mmHg ?? null;
}

/**
 * A vapor pressure's number and unit (vpRead), never read from inside a longer number: the last 40
 * digits of 1 and 40 zeros are no reading (notAfter: old WebKit can't read a lookbehind).
 */
// (an exponent's minus may be the true minus, "1.2e−3 mm Hg"; a number's digits and commas at most
// 40, as a run of "1,1,1…" with no unit after it was read again from each digit: seconds at 20,000)
const VP_PATTERN = notAfter(/(\d[\d,]{0,39}(?:\.\d+)?(?:\s*[xX×]\s*10\s*\^?\s*[-+−]?\d+|e[-+−]?\d+)?)\s*(mm ?Hg|mmHg|torr|kPa|MPa|Pa|atm|mbar|bar|psi)\b/gi, /[\d,]/);

/** The unit written in square brackets, "118 [mm Hg] @20 °C", as many records have it. */
const BRACKETED_UNIT = /\[ ?(mm ?Hg|torr|kPa|MPa|Pa|atm|mbar|bar|psi) ?\]/gi;
/** A number and a dash or ^ right before a reading: a range's first number, or a power of ten that lost its raised digits. */
const BEFORE_DASH = /(\d+(?:\.\d+)?)( ?)(\^? ?[-−–]|\^)( ?)$/;
/** What a unit conversion or a saturated-air figure says before its own pressure ("1 mg/L = 137.2 ppm at 25 °C 760 mm Hg"). */
const CONVERSION = /\bppm\b|\bmg\/(?:l|cu ?m)\b|saturated air/i;
/** "VP:" or "Vapor pressure" with no other number between it and the reading. */
const VP_LABEL = /\b(?:VP|vapou?r pressures?)\b[^\d;]*$/i;
/** The same pressure again in another unit, straight after the first: "(24 mm Hg)", "/SRC: 4.89X10-14 mm Hg/", "(1 hectoPa)". */
const SECOND_PRESSURE = /^ ?(?:\((?:SRC:)? ?[<>~]? ?\d[^();°]{0,30}(?:Hg|torr|Pa|Pascals?|atm|bar|psi) ?\)+|\/(?:SRC:)? ?[<>~]? ?\d[^/;°]{0,30}(?:Hg|torr|Pa|Pascals?|atm|bar|psi) ?\)?\/)/i;

/** vpMmHg's reading, the < > ~ before it, and the temperature (°C) written with it. */
function vpRead(text: string): { mmHg: number; q: string; atC: number | null } | null {
  // (runs of spaces read as one: TOLERANCE and VP_PATTERN would retry from each space of a long run)
  const t = oneSpace(text).replace(TOLERANCE, '').replace(BRACKETED_UNIT, '$1').replace(/\batmospheres?\b/gi, 'atm');
  let first: { m: RegExpExecArray; at: number; v: number } | null = null;
  for (const m of t.matchAll(VP_PATTERN)) {
    // (only the text just before is looked at, so a long text stays quick)
    const before = t.slice(Math.max(0, m.index - 120), m.index);
    const s = m[1].replace(/,/g, '').replace(/\s/g, '').replace('−', '-');
    const sci = /^([\d.]+)[xX×]10\^?([-+−]?\d+)$/.exec(s);
    // (as one number, 5e-324: worked out as 5 * 10 ** -324 the power of ten is too small to hold and gives 0)
    let v = sci ? Number(`${sci[1]}e${sci[2].replace('−', '-')}`) : Number(s);
    let at = m.index;
    const dash = BEFORE_DASH.exec(before);
    if (dash) {
      const [all, low, gap, sign, gap2] = dash;
      const alone = !/[\d.,xX×] ?$/.test(before.slice(0, dash.index));
      if (low === '10' && alone && /^\d{1,2}$/.test(s) && sign !== '^' && (sign.startsWith('^') || (!gap && !gap2 && Number(s) < 10))) {
        // "10-7 mm Hg" is 10⁻⁷ whose raised digits were lost, not 7
        v = Number(`1e-${s}`);
        at -= all.length;
      } else if (!alone || sign.startsWith('^') || Number(low) >= v || (low === '10' && !gap && v <= 15)) continue; // an exponent, or one that can't be told from a range ("3.0X01-2", "10-12")
    }
    if (!Number.isFinite(v)) continue;
    // (the clause the reading is in, up to it)
    if (CONVERSION.test(before.split(/;|\.\s/).pop()!)) continue;
    const hit = { m, at, v };
    if (VP_LABEL.test(before)) { first = hit; break; }
    first ??= hit;
  }
  if (!first) return null;
  const { m, at, v } = first;
  const u = m[2].toLowerCase().replace(/\s/g, '');
  const f = u === 'mmhg' || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062 : u === 'mpa' ? (m[2] === 'mPa' ? 0.00000750062 : 7500.62) : u === 'mbar' ? 0.750062 : u === 'atm' ? 760 : u === 'bar' ? 750.062 : 51.7149;
  // The temperature is read from this reading's own clause (cut at ";"): a text with several, "20 Pa at
  // 25 °C; 1.2e-3 Pa at 80 °C", never pairs one with another's. The same pressure in a second unit
  // stands between the two in many records ("3.2 kPa (24 mm Hg) at 25 °C"), so it is taken out first,
  // as is the bracket that closes when the reading is itself the second one.
  const after = t.slice(m.index + m[0].length, m.index + m[0].length + 400).split(';')[0];
  const rest = after.replace(SECOND_PRESSURE, '').replace(/^ ?[)/]+ ?(?=at\b|@)/i, ' ');
  const lead = /(?:\bat|@) ?[−-]?\d+(?:\.\d+)? ?(?:°|deg[a-z]*\.?)? ?[CFK] ?: ?$/i.exec(t.slice(Math.max(0, at - 80), at).replace(/(?:[<>~≈≤≥]|less than|greater than|about|approximately) ?$/i, ''))?.[0] ?? '';
  // (a stand-in for the reading, which is read already: only the temperature beside it is wanted)
  const atC = readPressureAt([`${lead}1e0 mm Hg${rest}`])?.at ?? null;
  return { mmHg: v * f, q: qualifier(t.slice(Math.max(0, at - 24), at)), atC };
}

/** A number with sensible significant figures: 0.0012, 0.68, 7.3, 162, 90,000; below 0.001 as 9.8 × 10⁻¹¹ (it was rounded to 0). */
export function sig(n: number): string {
  if (n === 0 || !Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  if (a < 1e-3) {
    // (from toExponential, which carries 9.96 × 10⁻⁵ to 1.0e-4 and never makes a power of ten too small to hold, as 10 ** −324 is)
    const [mant, pow] = a.toExponential(1).split('e');
    // (0.000996 rounds to 1.0e-3: written as 0.001 is, not 1 × 10⁻³)
    if (pow === '-3') return `${n < 0 ? '−' : ''}0.001`;
    const raised = pow.replace(/^\+/, '').replace(/[-\d]/g, (c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]));
    return `${n < 0 ? '−' : ''}${Number(mant)} × 10${raised}`;
  }
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(a)));
  const r = a >= 1000 ? Math.round(n / 10 ** (Math.floor(Math.log10(a)) - 1)) * 10 ** (Math.floor(Math.log10(a)) - 1) : Number(n.toFixed(d));
  return r.toLocaleString('en-US', { maximumFractionDigits: d });
}

// ---------------------------------------------------------------- values and their notes

/**
 * A Physical Constants cell: the value alone (a number when it is one, so it sorts and pastes as a
 * number; a range or a value with < > ~ as short text), and the source's whole text when it says
 * more than that (a pressure, "decomposes", a test method, a value in °F), shown behind an "i".
 * `estimate`: a boiling point worked out at 1 atm from one measured at a lower pressure.
 */
export interface ValueNote { value: Cell; note: string | null; estimate?: boolean }

/**
 * A number or range, then a temperature unit (°C, °F, deg C, K) or none. A number may have
 * thousands commas ("1,538") and a minus written apart from it ("- 2 °C").
 */
const TEMP = /((?:[-−] ?)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*(?:to|TO|–|—|-|and)\s*((?:[-−] ?)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?))?\s*(°\s*[CF](?![A-Za-z])|deg(?:ree)?s?\s*[CF](?![A-Za-z])|DEGdeg\s*C(?![A-Za-z])|K(?![A-Za-z])|[CF](?![A-Za-z]))?/g;
/** A density: a number or range, then its unit or none. */
const DENSITY = /((?:[-−] ?)?\d+(?:\.\d+)?)(?:\s*(?:to|TO|–|—|-)\s*((?:[-−] ?)?\d+(?:\.\d+)?))?\s*(g\s*\/\s*(?:cu\s*cm|cm3|cm³|cc|mL|ml)(?![A-Za-z0-9])|kg\s*\/\s*(?:L|l|dm3|dm³)(?![A-Za-z0-9])|kg\s*\/\s*(?:cu\s*m|m3|m³)(?![A-Za-z0-9])|g\s*\/\s*(?:L|l)(?![A-Za-z0-9])|mg\s*\/\s*(?:L|l|mL|ml)(?![A-Za-z0-9])|lbs?\s*\/|lb(?![A-Za-z]))?/gi;
/** A pressure right after a number: "260 mm Hg" is not a temperature. */
const PRESSURE_AFTER = /^\s*(?:mm|torr|kpa|hpa|mbar|pa\b|atm|bar|psi)/i;
/**
 * The pressure a boiling point was measured at, right after it ("at 10 mm Hg", "@760 [mm Hg]", "AT 1 ATM",
 * "@ 0.013 mbar", "(0.05 mm Hg)", "10 mm of mercury", "14.7 psia"), or after the same value in
 * another unit in brackets ("212 °F (100 °C) at 760 mm Hg": the ")" is skipped): a pressure missed
 * here would show a vacuum boiling point as a normal one. A gauge pressure (psig) is not read: it
 * isn't the pressure the liquid boiled at (outside review of #1078).
 */
const PRESSURE = /^\s*[)\]]?\s*(?:at|@|\/|\((?:\s*at\b)?)\s*(\d*\.?\d+)(?:\s*-\s*\d*\.?\d+)?\s*\[?\s*(mm\s*(?:of\s*)?(?:hg|mercury)\b|millimet(?:er|re)s?\s+(?:of\s+)?(?:hg|mercury)\b|mmhg|mm(?![a-z]|\s+[a-z])|torr|mbar|hpa|kpa|pa\b|atm|bar|psia?(?![a-z])(?!\s*\(?\s*(?:g\b|gauge|gage)))\]?/i;
/**
 * A pressure the reading above can't take ("1X10-3 mm Hg", "l.0 mm Hg", "under 0.1 mbar", "in
 * vacuo"): the boiling point beside it is then not given as a value, only behind the "i", since it
 * isn't known to be at normal pressure. "3 mm capillary" is a length, not a pressure.
 */
const PRESSURE_UNREAD = /[\d⁰¹²³⁴⁵⁶⁷⁸⁹]\s*(?:mm\s*hg|mmhg|mm\s*(?:of\s*)?mercury|millimet(?:er|re)s?\s+(?:of\s+)?(?:hg|mercury)|mm(?![a-z]|\s+[a-z])|torr|mtorr|m?bar\b|millibar|[µu]bar|[kmhµ]?pa\b|atm\b|psi[ag]?\b|psi\s*\(?\s*(?:gauge|gage)|in\.?\s*hg)|[x×]\s*10\s*[-−]\s*\d|10\s*[⁻−-]?\s*[⁰¹²³⁴⁵⁶⁷⁸⁹]|vacuum|vacuo|reduced pressure/i;
/** A vacuum said before a reading ("Sublimes in high vacuum between 140 and 170 °C"). */
const VACUUM_BEFORE = /vacuum|vacuo|reduced pressure/i;
/**
 * A temperature with its unit, where the text after a reading stops being about it ("260 °C, 186 °C
 * at 0.05 mm Hg"), unless it is the same reading in another unit ("195 °C (383 °F) at 10 mm Hg").
 */
const NEXT_TEMP = /([-−]?\d+(?:\.\d+)?)\s*(°\s*[CF]|deg(?:ree)?s?\s*[CF]|[CF]|K)(?![A-Za-z])/g;

/** Where the text after a reading in `unit` at `c` °C stops being about it: the next other reading, or its end. */
function ownPart(text: string, unit: string, c: number): string {
  for (const m of text.matchAll(NEXT_TEMP)) {
    const u = /F$/.test(m[2]) ? 'F' : m[2] === 'K' ? 'K' : 'C';
    // (the same value in another unit, with only brackets or punctuation before it: the same reading)
    if (u !== unit && /^[\s()[\],;=/]*$/.test(text.slice(0, m.index)) && Math.abs(toCelsius(m[1], u) - c) <= 1.5) continue;
    return text.slice(0, m.index);
  }
  return text;
}
/** A reading's value again in brackets, whatever its unit (sources misprint one: "404 °F (207 °F) (Closed cup)"). */
const SAME_IN_BRACKETS = /^ ?\( ?(?:less than |greater than |below |above |under |over |about |[<>~≈] ?)?[-−]?\d{1,6}(?:\.\d{1,6})? ?(?:° ?[CF]|deg[a-z]{0,6}\.? ?[CF]|K) ?\)/i;
/**
 * Whether a flash point's own text says it was measured in a closed cup: the cup named first after it
 * ("110 °C (open cup) ... 118 °C (closed cup)" is cut before the 118 by ownPart), or named just before
 * it ("closed cup: 92 °F"). A Tag tester comes as an open cup too, so "tag" alone counts only when
 * "open" doesn't follow.
 */
function closedCup(own: string, lead: string): boolean {
  const cup = /(closed|\bc\.?c\.?\b|\btag\b(?![\s(,]*open))|\bopen\b|\bo\.?c\.?\b/i.exec(own.replace(/(?:closed|open)(?:[ -]cup)?\s*[:=]\s*$/i, '')); // (a label at its end is the next reading's)
  return cup ? cup[1] !== undefined : /(?:closed(?:[ -]cup)?|\bc\.?c\.?)\s*[:=]\s*$/i.test(lead);
}
/** A tolerance after a value ("± 2", "+/- 10", "+ or - 4"): part of that value, not a value of its own. */
const TOLERANCE = /\s*(?:±|\+\s*\/?\s*[-−]|\+\s*or\s*[-−]|plus or minus)\s*\d+(?:\.\d+)?/gi;
/** Any temperature, for telling whether another one in the text is the same value in another unit. */
const ANY_TEMP = /([-−]?\d+(?:\.\d+)?)\s*(?:°\s*([CF])|deg(?:ree)?s?\s*([CF])|([K]))(?![A-Za-z])/g;

/** That pressure in mmHg, and how much of the text it took (null: none given). */
function pressureAfter(rest: string): { mmHg: number; length: number } | null {
  const m = PRESSURE.exec(rest);
  if (!m) return null;
  const u = m[2].toLowerCase().replace(/\s/g, '');
  // (mmHg per unit: 1 kPa = 7.50062 mmHg, 1 mbar = 1 hPa = 100 Pa, 1 psi = 51.7149 mmHg; NIST SP 811, appendix B.8)
  const f = u.startsWith('mm') || u.startsWith('millim') || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062
    : u === 'mbar' || u === 'hpa' ? 0.750062 : u.startsWith('psi') ? 51.7149 : u === 'atm' ? 760 : 750.062;
  return { mmHg: Number(m[1]) * f, length: m[0].length };
}
/** Near enough to normal pressure (700 to 800 mmHg) to list as the boiling point. */
const nearNormal = (mmHg: number): boolean => mmHg >= 700 && mmHg <= 800;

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

const num = (s: string): number => Number(s.replace('−', '-').replace(/[\s,]/g, ''));
/** Up to `d` decimals, without trailing zeros. */
const round = (n: number, d: number): number => Number(n.toFixed(d));
const decimals = (s: string): number => (s.split('.')[1] ?? '').length;
/** °C from a value in °C, °F or K (worked out ones to 0.1 °C, or the kelvin value's own decimals). */
const toCelsius = (s: string, unit: string): number => {
  const n = num(s);
  if (unit === 'F') return round(((n - 32) * 5) / 9, 1);
  if (unit === 'K') return round(n - 273.15, Math.max(1, decimals(s)));
  return n;
};

/** < > ~ written before a value: "greater than 200 °F", "Approximately 150", "<-10", ">= 280". */
function qualifier(before: string): string {
  const b = before.slice(-24).toLowerCase();
  if (/(?:>|≥|>=|=>|>\/=|greater than|above|more than|higher than|over|exceeds)\s*$/.test(b)) return '>';
  if (/(?:<|≤|<=|=<|<\/=|less than|below|under|lower than)\s*$/.test(b)) return '<';
  if (/(?:~|≈|approx\.?|approximately|about|ca\.?|circa|around)\s*$/.test(b)) return '~';
  return '';
}

/** A value with its qualifier and range as the table shows it (a plain number when it is one). */
function shown(q: string, a: number, b: number | null): Cell {
  if (!q && b === null) return a;
  const m = (n: number) => String(n).replace(/^-/, '−');
  const v = b === null ? m(a) : a < 0 || b < 0 ? `${m(a)} to ${m(b)}` : `${m(a)}–${m(b)}`;
  return q + v;
}

/** A note is the source's own text, whitespace tidied and kept to a readable length. */
const noteText = (t: string): string => (t.length > 300 ? t.slice(0, 298).trimEnd() + '…' : t);

/** A source's year tag, already in the Sources column: "(NTP, 1992)", "(USCG, 1999)". */
const SOURCE_TAG = /\((?:NTP|USCG|EPA|NFPA|NIOSH|OSHA|NOAA|ILO|ICSC)[^()]{0,12}\)/gi;
/** CAMEO's reminder after a density: "- Denser than water; will sink". */
const SINK_OR_FLOAT = /-?\s*(?:denser|less dense) than water;?\s*will (?:sink|float)\.?/gi;
/** A density measured near room temperature (15 to 30 °C, 59 to 86 °F): "at 20 °C/4 °C", "@ 25/25 °C", "(20 °C)", "20 °C/4 °C". */
const ROOM_TEMP = /(?:at|@)?\s*\(?\s*(-?\d+(?:\.\d+)?)\s*(?:°\s*([CF]))?(?:\s*\/\s*-?\d+(?:\.\d+)?)?\s*°\s*([CF])(?:\s*\/\s*-?\d+(?:\.\d+)?\s*°\s*[CF])?\s*\)?/gi;
/** The density of a powder with the air between its grains, not the compound's: "0.28 (bulk)", "packed: 0.515 g/cu cm". */
const BULK = /\b(?:bulk|packed|tapped|loose(?:ly)?)\b/i;
/**
 * A remark between slashes after a density ("1.77 /Sodium hypophosphite monohydrate/"), as HSDB writes
 * them: a word or name ("1-Octene") that starts no unit of volume, closed by a slash that ends a word ("/cu cm at 20/4 °C" is none).
 */
const SLASH_REMARK = /\/\s*(?!(?:cu|cubic|c?m|c?m[23³]|dm[3³]?|cc|m?l|lit\w*|gal\w*|ft|mol)\b)(?:\d+(?:,\d+)*-)?[A-Za-z(][^/°]{0,200}\/(?=[\s.,;)]|$)/g;
/** "Density:", "Specific gravity:", "Relative density =" before a density. */
const DENSITY_LABEL = /^(?:density|specific gravity|sp\.? ?gr\.?|relative density)\s*[:=]?/i;

/**
 * Whether the source says more than the value read from `t[start, end)`: a source's year tag, the
 * same temperature in another unit (`sameC`, the value in °C), a density's room temperature and its
 * "will sink" remark, and a flash point's closed cup (the usual test) don't count.
 */
function saysMore(t: string, start: number, end: number, o: { density?: boolean; flash?: boolean; sameC?: number | null } = {}): boolean {
  // (runs of spaces read as one: ROOM_TEMP would try every split of a run, taking seconds at thousands of spaces)
  let rest = oneSpace(t.slice(0, start) + ' ' + t.slice(end)).replace(SOURCE_TAG, ' ');
  const same = o.sameC;
  if (typeof same === 'number') {
    rest = rest.replace(ANY_TEMP, (all, n: string, c?: string, d?: string, k?: string) => {
      const u = (c ?? d ?? (k ? 'K' : 'C')).toUpperCase();
      return Math.abs(toCelsius(n, u) - same) <= 1.5 ? ' ' : all;
    }).replace(/[(),;/=]/g, ' ');
  }
  if (o.flash) rest = rest.replace(/(?:tag\s+)?closed[ -]cup|\bc\.?c\.?\b|flash\s*point\s*[:=]?|value:|type:/gi, ' ');
  if (o.density) {
    rest = rest.replace(SINK_OR_FLOAT, ' ').replace(ROOM_TEMP, (all, n: string, u1?: string, u2?: string) => {
      const v = Number(n.replace('−', '-')), f = (u1 ?? u2 ?? 'C').toUpperCase() === 'F';
      return (f ? v >= 59 && v <= 86 : v >= 15 && v <= 30) ? ' ' : all;
    }).trim().replace(DENSITY_LABEL, ' ');
  }
  return /[A-Za-z0-9]/.test(rest);
}

/**
 * A temperature that is a condition, not the value: "at 25 °C", "@ 20 °C", or the "15.5 °C" of a
 * specific gravity's "15.5 °C/15.5 °C" (a temperature over another in the same unit; "107.78 °C /226 °F"
 * is one value in two units, and "205 °C/101 kPa" a boiling point and its pressure).
 */
const isCondition = (t: string, at: number, end: number, unit: string): boolean =>
  /(?:^|[^a-z])(?:at|@)\s*$/i.test(t.slice(Math.max(0, at - 6), at)) && !/(?:decomposes|sublimes|melts|boils|explodes|ignites|volatilizes)\s+(?:at|@)\s*$/i.test(t.slice(Math.max(0, at - 18), at))
  || unit === 'C' && /^\s*\/\s*-?\d+(?:\.\d+)?\s*°\s*C/.test(t.slice(end));

/**
 * A melting point, boiling point or flash point (`kind`) in °C ("25 °F (NTP, 1992)" gives −3.9 with
 * that text as its note). A boiling point at normal pressure is taken first; one known only at a
 * lower pressure is worked out at 1 atm (`boilingAtOneAtm`) and marked as an estimate. A flash
 * point measured in a closed cup is taken before an open-cup one.
 */
export function tempCell(text: string | undefined, kind: 'mp' | 'bp' | 'flash' = 'mp'): ValueNote | null {
  const boiling = kind === 'bp';
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // the text as read: tolerances out ("326 +/- 4 °C" is 326), "ca.78" as "ca 78"
  const p = t.replace(TOLERANCE, '').replace(/\bca\.(?=\d)/gi, 'ca ');
  type Hit = { at: number; end: number; a: string; b: string | undefined; unit: string; mmHg: number | null; closed: boolean; unread: boolean };
  const hits: Hit[] = [];
  for (const m of p.matchAll(TEMP)) {
    const at = m.index ?? 0, end = at + m[0].length;
    // a digit inside a word or number ("C3", "1,1-"), a pressure, or a bare number that isn't first
    if (at > 0 && /[\w.,/]/.test(p[at - 1]) && !/[>< ~≈≤≥:=(]/.test(p[at - 1])) continue;
    if (PRESSURE_AFTER.test(p.slice(at + m[1].length))) continue;
    const unitRaw = (m[3] ?? '').replace(/\s+/g, '');
    const unit = /F$/.test(unitRaw) ? 'F' : unitRaw === 'K' ? 'K' : unitRaw ? 'C' : '';
    if (!unit && hits.length) continue;
    // a bare number counts only when the text starts with it ("173.5", "112.5-113.5 @ 8 mm Hg")
    if (!unit && !/^(?:[<>~≈≤≥=/]\s*)*$/.test(p.slice(0, at).replace(/^(?:mp|bp|fp|melting point|boiling point|flash point)\s*[:=]?\s*/i, ''))) continue;
    if (!unit && (!/^\s*(?:$|[;,(]|@|at\b)/i.test(p.slice(end)) || /^,\d/.test(p.slice(end)))) continue;
    if (isCondition(p, at, end, unit)) continue;
    // a boiling point's pressure is part of the value read ("at 760 mm Hg" needs no note)
    const pr = boiling ? pressureAfter(p.slice(end)) : null;
    const normal = pr !== null && Math.abs(pr.mmHg - 760) < 1;
    const seg = p.slice(end, (p.indexOf(';', end) + 1 || p.length + 1) - 1);
    // (a pressure given but not read: before any vapor pressure the same text gives, and before the
    // next reading, whose pressure is its own; or a vacuum said before this reading, since the last
    // one or the last ";"; outside review of #1078)
    const own = boiling ? ownPart(seg.split(/vapou?r/i)[0], unit || 'C', toCelsius(m[1], unit || 'C')) : '';
    const since = p.slice(Math.max(hits.length ? hits[hits.length - 1].end : 0, p.lastIndexOf(';', at) + 1), at);
    const unread = boiling && pr === null && (PRESSURE_UNREAD.test(own) || VACUUM_BEFORE.test(since));
    hits.push({ at, end: normal ? end + pr!.length : end, a: m[1], b: m[2], unit, mmHg: pr?.mmHg ?? null, closed: kind === 'flash' && closedCup(ownPart(seg.replace(SAME_IN_BRACKETS, ' '), unit || 'C', toCelsius(m[1], unit || 'C')), since), unread });
  }
  if (!hits.length) return { value: null, note: noteText(t) };
  // at normal pressure first, then one with no pressure given, then the one at the highest pressure
  let h = boiling
    ? hits.find((x) => x.mmHg !== null && nearNormal(x.mmHg)) ?? hits.find((x) => x.mmHg === null && !x.unread)
      ?? hits.reduce((x, y) => ((y.mmHg ?? 0) > (x.mmHg ?? 0) ? y : x))
    : kind === 'flash' ? hits.find((x) => x.closed) ?? hits[0] : hits[0];
  if (h.unread) return { value: null, note: noteText(t) };
  // the qualifier goes with the reading, even when the source's own °C is taken below
  const q = qualifier(p.slice(0, h.at));
  // "77 °F (25 °C)", "98 °F, 37 °C", "588 K (315 °C)": the source's own °C is taken rather than worked out
  if (h.unit === 'F' || h.unit === 'K') {
    const next = hits[hits.indexOf(h) + 1];
    if (next && next.unit === 'C' && /^[\s(),;=/]*(?:[<>]\s*)?$/i.test(p.slice(h.end, next.at))) h = next;
  }
  let a = toCelsius(h.a, h.unit), b = h.b === undefined ? null : toCelsius(h.b, h.unit);
  // "120 to 110" or "170-2": the first number alone
  let range = b !== null && b > a ? b : null;
  // a boiling point measured only at a lower pressure: worked out at 1 atm, the measurement in the note
  if (boiling && h.mmHg !== null && !nearNormal(h.mmHg) && h.mmHg > 0) {
    // below 1 mmHg the extrapolation runs hundreds of degrees, and a compound that decomposes never
    // boils at 1 atm: no number then, only the measurement behind the "i"
    if (h.mmHg < 1 || /decompos|explodes/i.test(t)) return { value: null, note: noteText(t) };
    const est = (c: number) => Math.round(boilingAtOneAtm(c, h.mmHg!));
    a = est(a);
    if (range !== null) range = est(range);
    const v = shown(q, a, range);
    return { value: v, estimate: true, note: `Measured: ${noteText(t)}. Shown: ${ESTIMATE_NOTE}` };
  }
  const value = shown(q, a, range);
  // a value worked out from °F or K, or a source that says more: its own text behind the "i"
  const converted = (h.unit === 'F' || h.unit === 'K') || t !== p && /±|\+\s*\/|\+\s*or/i.test(t);
  const note = converted || (b !== null && range === null) || saysMore(p, h.at, h.end, { flash: kind === 'flash', sameC: a }) ? noteText(t) : null;
  return { value, note };
}

/**
 * A density in g/mL: g/cm³, g/mL and kg/L as given, kg/m³ divided by 1000, a bare number (a
 * specific gravity, against water) as given. A value in g/L, mg/L or pounds, a vapor or gas density,
 * a critical density, or a value outside 0.05 to 25 g/mL is left as a note only.
 */
export function densityCell(text: string | undefined): ValueNote | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // (the text before each match is read only back to the start of its part, so a long text stays quick)
  for (const m of t.matchAll(DENSITY)) {
    const at = m.index ?? 0, end = at + m[0].length;
    if (at > 0 && /[\w.,/+^]/.test(t[at - 1])) continue;
    const after = t.slice(at + m[1].length);
    // a number that is part of a name ("4-Aminophenol"), of another quantity (kJ/mol, ml/g, %, ×10³), or a temperature
    if (/^-?[A-Za-z]/.test(after) && !m[3]) continue;
    if (/^\s*(?:-\s*\d+(?:\.\d+)?(?![\d.])\s*)?(?:°|deg\s*[CF]\b|deg(?:ree)?s?\b(?!\s*\d)|mm|kpa|atm|wt|%|ppm|k\b|kj|j\b|j\/|kcal|cal\b|ml\/g|g\/100|kmol|mol\b|[x×]\s*10|e[-+]?\d|\.\d|lb\/gal)/i.test(after) || (/^,\d{3}/.test(after) && !(m[1].includes('.') && /^,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b)/.test(after)))) continue;
    // a decimal comma ("1,25 g/mL"): a comma and one or two digits, not a group of thousands; a comma after a number
    // that has a decimal point is a separator only when a temperature follows it, "1.25,20 °C", not "1.5,3.0 g/mL" or
    // "1.0,5%" (outside review of PR #1250)
    const commaFirst = (rest: string, num: string) => /^,\d{1,2}(?!\d)/.test(rest) && !(num.includes('.') && /^,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b)/.test(rest));
    if (commaFirst(after, m[1])) continue;
    // (nor a range whose upper bound has one, "1–1,25 g/mL": not 1)
    if (m[2] !== undefined && commaFirst(t.slice(end), m[2])) continue;
    const start = Math.max(t.lastIndexOf(';', at), t.lastIndexOf('.', at - 2) > 0 && /\.\s[A-Z]/.test(t.slice(t.lastIndexOf('.', at - 2), t.lastIndexOf('.', at - 2) + 3)) ? t.lastIndexOf('.', at - 2) : -1) + 1;
    const segEnd = t.indexOf(';', end) < 0 ? t.length : t.indexOf(';', end);
    const before = t.slice(Math.max(start, at - 60), at).toLowerCase(), seg = t.slice(start, segEnd).toLowerCase();
    // "(water = 1)", a degree ("deg 15 C"), a temperature ("at 20/4"), a critical density, or a gas's or vapor's density: not this value
    if (/(?:water|air)\s*=\s*$|deg\s*$|(?:\bat|@)\s*$|critical/.test(before)) continue;
    // a number with no unit counts only at the start of a part, after a density's label, a colon or
    // an equals sign ("5,6-double bond" is not one)
    if (!m[3] && !/^[\s(]*(?:(?:density|specific gravity|sp\.? ?gr\.?|relative density|liquid|solid)[^0-9]{0,24})?(?:[<>~≈≤≥]|approx\w*\.?|about|greater than|less than)?\s*$/i.test(t.slice(start, at)) && !/(?:^\s*\([^)]*\)|[:=])\s*$/.test(t.slice(start, at))) continue;
    if (/air\s*=|relative gas density|vapou?r density|\(gas\b|\bgas:|\bgas\)|\/\s*(?:gas|vapou?r)\b/.test(seg) || GAS_TAG.test(seg)) continue;
    // (up to the end of its sentence: a bulk density in the next one is another value)
    const about = t.slice(end, segEnd).split(/\.\s+(?=[A-Z])/)[0];
    if (BULK.test(t.slice(start, at)) || BULK.test(about)) continue;
    // (nor a solution's, "1.26 at 23 °C /TECHNICAL 47% WATER SOLUTION/")
    if (!m[3] && /\/[^/]*\bsolution\b[^/]*\//i.test(about)) continue;
    // (a number with no unit read and a unit of mass per volume after it that this reading doesn't
    // take, "1.2 g/dL", "1.2 (g/L)": that is the number's unit, not g/mL; "1050 (kg/m3)" is kg/m³)
    const after3 = m[3] ? null : unitAfterNumber(t.slice(end).replace(SLASH_REMARK, ' '));
    if (after3 === 'other') continue;
    const unit = (m[3] ?? '').toLowerCase().replace(/\s+/g, '');
    // g/L is a gas's unit, but sources also write it for a liquid's g/mL ("1.368 g/L at 242 °C"):
    // which one can't be told, so the value is left to the note
    if (/^(?:mg|lb|g\/l$)/.test(unit)) return { value: null, note: noteText(t) };
    const f = /^kg\/(?:cum|m3|m³)$/.test(unit) || after3 === 'kg/m3' ? 1 / 1000 : 1;
    const conv = (s: string) => (f === 1 ? num(s) : Number((num(s) * f).toPrecision(Math.max(2, s.replace(/[-−.\s]/g, '').replace(/^0+/, '').length))));
    const a = conv(m[1]), b = m[2] === undefined ? null : conv(m[2]);
    // nothing is denser than about 23 g/mL (osmium); a number this far out is something else
    if (!(a >= 0.05 && a <= 25)) continue;
    const value = shown(qualifier(t.slice(Math.max(0, at - 24), at)), a, b !== null && b > a ? b : null);
    const said = f !== 1 || saysMore(t, at, end, { density: true });
    return { value, note: said ? noteText(t) : null };
  }
  return { value: null, note: noteText(t) };
}

function links(r: CompoundRecord): KbSource[] {
  return [
    { label: 'PubChem', url: `https://pubchem.ncbi.nlm.nih.gov/compound/${r.cid}` },
    { label: 'EROS', url: `https://onlinelibrary.wiley.com/action/doSearch?AllField=${encodeURIComponent(r.name)}&SeriesKey=10.1002%2F047084289X` },
  ];
}

const byCid = new Map(COMPOUND_RECORDS.map((r) => [r.cid, r]));
/** Records loaded later (the big table) get their row links too. */
export function registerRecords(records: CompoundRecord[]): void {
  for (const r of records) if (!byCid.has(r.cid)) byCid.set(r.cid, r);
}
const rowLinks = (row: Record<string, Cell>): KbSource[] => {
  const r = byCid.get(Number(row.cid));
  return r ? links(r) : [];
};

/** A Physical Constants row. */
export function constantsRow(r: CompoundRecord): Record<string, Cell> {
  const vr = r.vp ? vpRead(r.vp.text) : null;
  // a pressure over 1 atm, or given only as more than 1 atm (">1 atm"), is a gas's
  const gas = vr !== null && vr.q !== '<' && (vr.mmHg > 760 || (vr.q === '>' && vr.mmHg >= 760));
  // the temperature its source measured it at (null when it doesn't say)
  const vpAt = vr && !gas ? vr.atC : null;
  const mp = tempCell(r.mp?.text), bp = tempCell(r.bp?.text, 'bp'), density = densityCell(r.density?.text), flash = tempCell(r.flash?.text, 'flash');
  const src = [['mp', r.mp], ['bp', r.bp], ['density', r.density], ['flash point', r.flash], ['VP', r.vp]].filter(([, v]) => v).map(([k, v]) => `${k} ${(v as { source: string }).source}`).join('; ');
  return {
    cid: r.cid, name: r.name, formula: r.formula, mw: r.mw === null ? null : Number(r.mw.toFixed(2)),
    mp: mp?.value ?? null, bp: bp?.value ?? null, density: density?.value ?? null, flash: flash?.value ?? null,
    mpNote: mp?.note ?? null, bpNote: bp?.note ?? null, densityNote: density?.note ?? null, flashNote: flash?.note ?? null,
    bpEstimate: bp?.estimate ? 1 : null,
    vp: vr === null ? null : gas ? 'gas' : vr.q + sig(vr.mmHg), vpAt: vpAt === null ? null : Math.round(vpAt), smiles: r.smiles, sources: src || null,
  };
}

/** Molar mass, melting and boiling points, density, flash point and vapour pressure. */
export const PHYSICAL_CONSTANTS: KbTable = {
  id: 'physical-constants',
  title: 'Physical Constants',
  about: 'Melting and boiling points, density, flash point and vapor pressure of common reagents and solvents, each from the source named in the last column.',
  columns: [
    { key: 'name', label: 'Compound' },
    { key: 'formula', label: 'Formula' },
    { key: 'mw', label: 'MW (g/mol)', numeric: true },
    { key: 'mp', label: 'mp (°C)', numeric: true, note: 'mpNote' },
    { key: 'bp', label: 'bp (°C)', numeric: true, note: 'bpNote', estimate: 'bpEstimate' },
    { key: 'density', label: 'Density (g/mL)', numeric: true, note: 'densityNote' },
    { key: 'flash', label: 'Flash point (°C)', numeric: true, note: 'flashNote' },
    { key: 'vp', label: 'VP (mmHg)', numeric: true, info: 'Vapor pressure, at the temperature in the next column, as the source gives it (empty: the source doesn\'t say; most are near 25 °C). A value given only as a limit keeps its < or >; gas: more than 760 mmHg.' },
    { key: 'vpAt', label: 'VP at (°C)', numeric: true, narrow: true },
    { key: 'sources', label: 'Sources' },
  ],
  rows: COMPOUND_RECORDS.map(constantsRow).sort((a, b) => String(a.name).localeCompare(String(b.name))),
  sources: [
    { label: 'Hazardous Substances Data Bank, NIOSH, NOAA CAMEO and OSHA, via PubChem', url: 'https://pubchem.ncbi.nlm.nih.gov/' },
    { label: 'Formula and molar mass computed by PubChem' },
  ],
  links: rowLinks,
};
