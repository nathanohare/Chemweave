// The Physical Constants table and the compound records behind it and the pKa in Water table, made
// from compounds-data.json (built by scripts/kb/build-compounds.mjs from public-domain US
// government records via PubChem).

import data from './compounds-data.json';
import type { Cell, KbSource, KbTable } from './tables';
import { unitAfterNumber, otherQuantity } from '../chem/bench';
import { ESTIMATE_NOTE, GAUGE_AFTER, OF_VAPOR, boilingAtOneAtm, carriedToOneAtm, onePressureEach, nearestNormal, nearNormal, pressureAtStart, pressureBefore, withoutLengths } from '../chem/boiling-point';
import { AGAINST_GAS, distillsWith, HEATING_RATE, WITH_STEAM, withoutVaporLines, SAME_IN_BRACKETS, SLASH_REMARK, TOLERANCE, anotherDensity, changeAt, type Change, closedCup, WITH_DENIED, deniedAt, losesWaterAt, startsValue, densityText, PER_AMOUNT, hasPowerOfTen, inPowerOfTen, isBulk, isGasDensity, num, ownFlash, ownPart, ownPressure, saysItBreaksDown, saysItSublimes, qualifier, readVaporPressure, toCelsius, waterBoils, solutionDensity, waterVapor, withoutSolutions, gasAlone, gasInUnit, meltsNot, plainDegrees, joinedMinus, pressureUnits } from '../chem/source-values';
import { oneSpace } from '../text/space-runs';

export { BP_ENTROPY_SLOPE, ESTIMATE_NOTE, boilingAtOneAtm } from '../chem/boiling-point';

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
  /** Another formula it is known by, found by a search but not shown (P2S5 for P4S10). */
  also?: string;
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

/** A source's vapor pressure (readVaporPressure) in mmHg. */
function vpRead(text: string): { mmHg: number; q: string; atC: number | null } | null {
  const r = readVaporPressure(text);
  if (!r) return null;
  const u = r.unit.toLowerCase().replace(/\s/g, '');
  const f = u === 'mmhg' || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062 : u === 'mpa' ? (r.unit === 'mPa' ? 0.00000750062 : 7500.62) : u === 'mbar' || u === 'hpa' ? 0.750062 : u === 'atm' ? 760 : u === 'bar' ? 750.062 : 51.7149;
  return { mmHg: r.v * f, q: r.q, atC: r.atC };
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
 * `change`: what the compound does at this temperature where its source says it sublimes, decomposes or explodes there.
 */
export interface ValueNote { value: Cell; note: string | null; estimate?: boolean; change?: Change }

/**
 * A number or range, then a temperature unit (°C, °F, deg C, K) or none. A number may have
 * thousands commas ("1,538") and a minus written apart from it ("- 2 °C").
 */
const TEMP = /((?:[-−] ?)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:(?:\s*(?:to|TO|–|—|-|and)\s*|−\s*|\s+−\s+)((?:[-−] ?)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?))?\s*(°\s*[CFK](?![A-Za-z])|deg(?:ree)?s?\s*[CFK](?![A-Za-z])|DEGdeg\s*C(?![A-Za-z])|K(?![A-Za-z])|[CF](?![A-Za-z]))?/g;
/** A density: a number or range, then its unit or none. */
const DENSITY = /((?:[-−] ?)?\d+(?:\.\d+)?)(?:\s*(?:to|TO|–|—|-)\s*((?:[-−] ?)?\d+(?:\.\d+)?))?\s*(g\s*\/\s*(?:cu\s*cm|cm3|cm³|cc|mL|ml)(?![A-Za-z0-9])|kg\s*\/\s*(?:L|l|dm3|dm³)(?![A-Za-z0-9])|kg\s*\/\s*(?:cu\s*m|m3|m³)(?![A-Za-z0-9])|g\s*\/\s*(?:L|l)(?![A-Za-z0-9])|mg\s*\/\s*(?:L|l|mL|ml)(?![A-Za-z0-9])|lbs?\s*\/|lb(?![A-Za-z]))?/gi;
/** A pressure right after a number: "260 mm Hg" is not a temperature. */
const PRESSURE_AFTER = /^\s*(?:mm|cm ?hg|in\.? ?hg|(?:[uµμ]m|micromet\w+(?: of)?) ?(?:hg|mercury)|microns?\b|torr|kpa|hpa|mbar|pa\b|atm|bar|psi)/i;
/**
 * The pressure a boiling point was measured at, right after it ("at 10 mm Hg", "@760 [mm Hg]", "AT 1 ATM",
 * "@ 0.013 mbar", "(0.05 mm Hg)", "10 mm of mercury", "14.7 psia"), or after the same value in
 * another unit in brackets ("212 °F (100 °C) at 760 mm Hg": the ")" is skipped): a pressure missed
 * here would show a vacuum boiling point as a normal one. A gauge pressure (psig) is not read: it
 * isn't the pressure the liquid boiled at (outside review of #1078).
 */
const PRESSURE = /^\s*[)\]]?\s*(?:at|@|under|\/|\((?:\s*(?:at|under)\b)?)\s*(\d*\.?\d+)(?:\s*-\s*(\d*\.?\d+))?\s*\[?\s*(mm\s*(?:of\s*)?(?:hg|mercury)\b|millimet(?:er|re)s?\s+(?:of\s+)?(?:hg|mercury)\b|mmhg|mm(?![a-z]|\s?[x×]\s?\d|\s+(?!pressure)[a-z]|\s?,\s?(?:capillar|tub(?:e|ing)|cuvette|bore|diam|i\.? ?d\b|o\.? ?d\b))|torr|mbar|hpa|kpa|pa\b|atm|bar|psia?(?![a-z])(?!\s*\(?\s*(?:g\b|gauge|gage)))\]?/i;
/**
 * A pressure the reading above can't take ("1X10-3 mm Hg", "l.0 mm Hg", "under 0.1 mbar", "in
 * vacuo"): the boiling point beside it is then not given as a value, only behind the "i", since it
 * isn't known to be at normal pressure. "3 mm capillary" is a length, not a pressure.
 */
const PRESSURE_UNREAD = /[\d⁰¹²³⁴⁵⁶⁷⁸⁹]\s*\[?(?:mm\s*hg|mmhg|mm\s*(?:of\s*)?mercury|millimet(?:er|re)s?\s+(?:of\s+)?(?:hg|mercury)|mm(?![a-z]|\s?,\s?(?:capillar|tub(?:e|ing)|cuvette|bore|diam|i\.? ?d\b|o\.? ?d\b)|\s+(?:capillar|tub(?:e|ing)|columns?\b|cells?\b|cuvette|path|layer|thick|bore|film|diam|plate|i\.? ?d\b|o\.? ?d\b|long\b|wide\b|length|width|mesh))|cm\s*hg|(?:[uµμ]m|micromet\w+(?:\s+of)?)\s*(?:hg|mercury)|microns?\b(?! ?-?(?:filt|pore|sieve|mesh|partic|powder|membrane|syringe|frit|film|column|silica|size|thick))|torr|mtorr|m?barg?\b|millibar|[µu]bar|[kmhµ]?pa\b|atm\b|psi[ag]?\b|psi\s*\(?\s*(?:gauge|gage)|in\.?\s*hg)|[x×]\s*10\s*[-−]\s*\d|10\s*[⁻−-]?\s*[⁰¹²³⁴⁵⁶⁷⁸⁹]|vacuum|vacuo|reduced pressure/i;
/** A vacuum said before a reading ("Sublimes in high vacuum between 140 and 170 °C"). */
const VACUUM_BEFORE = /vacuum|vacuo|reduced pressure/i;
/** Any temperature, for telling whether another one in the text is the same value in another unit. */
const ANY_TEMP = /([-−]?\d+(?:\.\d+)?)\s*(?:°\s*([CF])|deg(?:ree)?s?\s*([CF])|([K]))(?![A-Za-z])/g;

/** That pressure in mmHg, and how much of the text it took (null: none given). Of a range its middle, or its first with a range of temperatures (`ranged`; 'end': its last). `c`: the temperature before it in °C. */
function pressureAfter(rest: string, ranged: boolean | 'end' = false, c = NaN): { mmHg: number; length: number } | null {
  const m = PRESSURE.exec(rest);
  if (!m) {
    // (the other units the Analysis panel reads: "at 10 cm Hg", "at 100 microns", "at 2 inHg"; one it can't take is left to PRESSURE_UNREAD)
    const at = /^\s{0,3}[)\]]?\s{0,3}(?:at|@|under|,|\/|\((?:\s{0,3}(?:at|under)\b)?)\s{0,3}/i.exec(rest), other = at && pressureAtStart(rest.slice(at[0].length), ranged);
    // (after a comma only, "100 °C, 5 mm pressure", where no other temperature comes that it could be of: "100 °C, 10 mm Hg: 120 °C")
    // (nor after a bracket, "78 °C (172 °F), 44 mm Hg (vapor pressure)"; the same temperature in another unit is no other, "100 °C, 10 mm Hg (212 °F)")
    const past = at && other ? rest.slice(at[0].length + other.length).replace(ANY_TEMP, (m, v: string, u1?: string, u2?: string, u3?: string) => (Math.abs(toCelsius(v, (u1 ?? u2 ?? u3)!.toUpperCase()) - c) <= 1.5 ? '' : m)) : '';
    if (at && /,$/.test(at[0].trim()) && other && (OF_VAPOR.test(rest.slice(at[0].length + other.length)) || /\d ?(?:°|deg|[CFK](?![A-Za-z]))/.test(past.split(/;|vapou?r/i)[0]))) return null;
    return at && other && !Number.isNaN(other.mmHg) ? { mmHg: other.mmHg, length: at[0].length + other.length } : null;
  }
  // (a gauge pressure, "at 1 atm gauge", isn't the one it boiled at)
  if (GAUGE_AFTER.test(rest.slice(m[0].length))) return null;
  // ("10-3 mm Hg" is a power of ten, not a range)
  const lo = Number(m[1]), hi = m[2] === undefined ? lo : Number(m[2]);
  if (hi < lo) return null;
  const u = m[3].toLowerCase().replace(/\s/g, '');
  // (mmHg per unit: 1 kPa = 7.50062 mmHg, 1 mbar = 1 hPa = 100 Pa, 1 psi = 51.7149 mmHg; NIST SP 811, appendix B.8)
  const f = u.startsWith('mm') || u.startsWith('millim') || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062
    : u === 'mbar' || u === 'hpa' ? 0.750062 : u.startsWith('psi') ? 51.7149 : u === 'atm' ? 760 : 750.062;
  return { mmHg: (ranged === 'end' ? hi : ranged ? lo : (lo + hi) / 2) * f, length: m[0].length };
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
const isCondition = (t: string, at: number, end: number, unit: string, boiling = false): boolean =>
  // (what it melts at is no boiling point: "100 °C at 10 mm Hg [melts at 20 °C]")
  boiling && /melts(?: with(?:out)? (?:[a-z]{1,12} )?decomposition)?\s(?:at|@)\s?$/i.test(t.slice(Math.max(0, at - 50), at))
  || /(?:^|[^a-z])(?:at|@)\s*$/i.test(t.slice(Math.max(0, at - 6), at)) && !(boiling && /\bdistill?s\s(?:at|@)\s?$/i.test(t.slice(Math.max(0, at - 50), at)) && !distillsWith(t.slice(Math.max(0, at - 120), at)) && !WITH_STEAM.test(t.slice(end))) && !/(?:decomp(?:oses)?|sublimes|melts|boils|explodes|ignites|volatilizes|(?:melts|boils|distill?s|sublimes) with(?:out)? (?:[a-z]{1,12} )?decomposition)(?:\s(?:afterwards?|then|again|finally|later|only|sharply|completely))?\s+(?:at|@)\s*$/i.test(t.slice(Math.max(0, at - 50), at))
  || unit === 'C' && /^\s*\/\s*-?\d+(?:\.\d+)?\s*°\s*C/.test(t.slice(end));

/**
 * A melting point, boiling point or flash point (`kind`) in °C ("25 °F (NTP, 1992)" gives −3.9 with
 * that text as its note). A boiling point at normal pressure is taken first; one known only at a
 * lower pressure is worked out at 1 atm (`boilingAtOneAtm`) and marked as an estimate. A flash
 * point measured in a closed cup is taken before an open-cup one.
 */
/**
 * A triple point is never where the compound boils, and the pressure written with it is the triple point's own, far from
 * the 1 atm a boiling point is read at: a clause that is nothing but a triple point goes out of the boiling point and out
 * of its note, which would otherwise name a pressure that belongs to no value shown ("Sublimes at 3642 °C; triple point
 * (graphite-liquid-gas), 4492 °C at a pressure of 101.325 kPa"). A melting point keeps it, since for a solid melting
 * under its own vapor the triple point IS the melting point to a fraction of a degree, and sources list it in that
 * column ("−56.558 °C (triple point)" is carbon dioxide's melting point).
 */
const withoutTriplePoint = (text: string): string => text.replace(/(?:^|;) ?(?:the )?triple[ -]point\b[^;]*/gi, '').split(';').filter((part) => part.trim()).join(';').trim();

export function tempCell(text: string | undefined, kind: 'mp' | 'bp' | 'flash' = 'mp'): ValueNote | null {
  const boiling = kind === 'bp';
  if (!text) return null;
  const whole = boiling ? withoutTriplePoint(text) : text;
  const t = whole.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // the text as read: tolerances out ("326 +/- 4 °C" is 326), "ca.78" as "ca 78"
  const plain = plainDegrees(boiling ? withoutVaporLines(whole).replace(/\s+/g, ' ').trim() : t), own = kind === 'flash' ? ownFlash(plain) : withoutSolutions(plain);
  const near = own.replace(TOLERANCE, '').replace(/\bca\.(?=\d)/gi, 'ca '), spelled = boiling ? pressureUnits(joinedMinus(near)) : near, p = boiling ? onePressureEach(spelled) : near;
  type Hit = { at: number; end: number; a: string; b: string | undefined; unit: string; mmHg: number | null; /** The pressure of a range's second temperature. */ mmHgEnd: number | null; closed: boolean; unread: boolean; breaks: boolean; melts: boolean; changes: boolean; /** What it does there, where the source says it sublimes or decomposes. */ how: Change | null };
  const hits: Hit[] = [];
  // (the end of the last temperature that is no melting point: water lost, a glass transition)
  let notMelting = 0, notMeltingAt = NaN, notMeltingUnit = '';
  let deniedTo = 0;
  // (the last ";" before a place, the places asked in order, so that a long text is gone through once)
  let semi = -1, nextSemi = p.indexOf(';');
  const clauseStart = (at: number): number => { while (nextSemi >= 0 && nextSemi < at) { semi = nextSemi; nextSemi = p.indexOf(';', semi + 1); } return semi + 1; }; // bounded: once for each ";"
  /** The last temperature that is a condition, not a value. */
  let passed: { end: number; unit: string; c: number } | null = null;
  for (const m of p.matchAll(TEMP)) {
    const at = m.index ?? 0, end = at + m[0].length;
    // a digit inside a word or number ("C3", "1,1-"), a pressure, or a bare number that isn't first
    if (at > 0 && /[\w.,/]/.test(p[at - 1]) && !/[>< ~≈≤≥:=(]/.test(p[at - 1])) continue;
    if (PRESSURE_AFTER.test(p.slice(at + m[1].length))) continue;
    // (nor how fast it was heated, "10 K/min")
    if (HEATING_RATE.test(p.slice(end, end + 14))) continue;
    const unitRaw = (m[3] ?? '').replace(/\s+/g, '');
    const unit = /F$/.test(unitRaw) ? 'F' : /K$/.test(unitRaw) ? 'K' : unitRaw ? 'C' : '';
    // (a product's number before a colon, "Grade 22K: 46 °C")
    if (unit === 'K' && /\dK$/.test(m[0]) && p[end] === ':') continue;
    if (!unit && hits.length) continue;
    // a bare number counts only when the text starts with it ("173.5", "112.5-113.5 @ 8 mm Hg")
    if (!unit && !/^(?:[<>~≈≤≥=/]\s*)*$/.test(p.slice(0, at).replace(/^(?:mp|bp|fp|melting point|boiling point|flash point)\s*[:=]?\s*/i, ''))) continue;
    if (!unit && (!/^\s*(?:$|[;,(]|@|at\b)/i.test(p.slice(end)) || /^,\d/.test(p.slice(end)))) continue;
    // (nor one it is said not to decompose at, "no decomposition below 150 °C")
    if (deniedAt(p.slice(Math.max(hits.length ? hits[hits.length - 1].end : 0, deniedTo, clauseStart(at), at - 200), at)) || (deniedTo && WITH_DENIED.test(p.slice(deniedTo, at)))) { deniedTo = end; continue; }
    // (nor the same temperature in its other unit, "steam distills at 99 °C (210 °F)")
    if (isCondition(p, at, end, unit, boiling) || (boiling && passed && unit && passed.unit !== unit && /^\s?[(/=,]\s?$/.test(p.slice(passed.end, at)) && Math.abs(passed.c - toCelsius(m[1], unit)) <= 1.5)) { passed = { end, unit, c: toCelsius(m[1], unit || 'C') }; continue; }
    // a temperature it loses its water at, or a glass transition, is no melting point
    if (boiling && losesWaterAt(p.slice(Math.max(clauseStart(at), at - 60), at), p.slice(end, end + 80))) continue;
    if (kind === 'mp') {
      const lead = p.slice(Math.max(hits.length ? hits[hits.length - 1].end : 0, notMelting, clauseStart(at), p.lastIndexOf('. ', at) + 1), at);
      // (nor the same in its other unit, "120 °C (248 °F)")
      if (meltsNot(lead, p.slice(end, end + 80)) || (notMelting && lead.trim() === '(' && /^\)/.test(p.slice(end)) && unit !== notMeltingUnit && (p.slice(notMelting, at).trim() === '(' || Math.abs(toCelsius(m[1], unit) - notMeltingAt) <= 1.5))) { notMelting = end; notMeltingAt = toCelsius(m[1], unit); notMeltingUnit = unit; continue; }
    }
    // a boiling point's pressure is part of the value read ("at 760 mm Hg" needs no note)
    // ("243.5 °C, decomp (760 mm Hg)")
    const said = boiling ? /^,? ?\(?decomp[a-z]{0,8}\.?\)?(?= ?\()/i.exec(p.slice(end, end + 24))?.[0].length ?? 0 : 0;
    const since = p.slice(Math.max(hits.length ? hits[hits.length - 1].end : 0, clauseStart(at)), at);
    // (or written before it, "bp10 118 °C", "at 10 mm Hg: 119 °C")
    const lead = boiling ? pressureBefore(since, hits.length > 0, m[2] !== undefined) : null, after = boiling ? pressureAfter(p.slice(end + said), m[2] !== undefined, toCelsius(m[1], unit || 'C')) : null;
    // (the same temperature again in another unit, "bp10 248 °F (120 °C)": at the same pressure)
    const last = hits[hits.length - 1], again = boiling && !!last && last.unit !== unit && !!unit && /^\s?[(/=,]\s?$/.test(p.slice(last.end + (last.mmHg === null ? 0 : pressureAfter(p.slice(last.end, at))?.length ?? 0), at)) && Math.abs(toCelsius(last.a, last.unit) - toCelsius(m[1], unit)) <= 1.5;
    const pr = after ?? (again && last.mmHg !== null ? { mmHg: last.mmHg, length: 0 } : null) ?? (lead !== null && !Number.isNaN(lead) ? { mmHg: lead, length: -said } : null);
    // (a wide range of temperatures goes with a range of pressures end by end; a narrow one, "118–120 °C at 10–12 mm Hg", was measured at a pressure that wavered)
    const prEnd = m[2] === undefined || pr === null ? null : after ? pressureAfter(p.slice(end + said), 'end', toCelsius(m[1], unit || 'C'))?.mmHg ?? null : again ? last.mmHgEnd : pressureBefore(since, hits.length > 0, 'end');
    const normal = pr !== null && Math.abs(pr.mmHg - 760) < 1;
    const seg = p.slice(end, (p.indexOf(';', end) + 1 || p.length + 1) - 1);
    // (a pressure given but not read: before any vapor pressure the same text gives, and before the
    // next reading, whose pressure is its own; or a vacuum said before this reading, since the last
    // one or the last ";"; outside review of #1078)
    const own = boiling ? ownPart(seg.split(/(?:^|[^A-Za-z]|\bP)vapou?r\b/i)[0], unit || 'C', toCelsius(m[1], unit || 'C')) : '';
    const unread = boiling && pr === null && ((again && last.unread) || lead !== null || PRESSURE_UNREAD.test(withoutLengths(own)) || VACUUM_BEFORE.test(since));
    hits.push({ at, end: normal ? end + said + pr!.length : end, a: m[1], b: m[2], unit, mmHg: pr?.mmHg ?? null, mmHgEnd: prEnd !== null && carriedToOneAtm(prEnd) ? prEnd : pr?.mmHg ?? null, closed: kind === 'flash' && closedCup(ownPart(seg.replace(SAME_IN_BRACKETS, ' '), unit || 'C', toCelsius(m[1], unit || 'C')), since), unread, breaks: pr === null && boiling && (!/boil|distil|\bb\.? ?p\b/i.test(since) || !!changeAt(since, '')?.only) && !!changeAt(since, p.slice(end, end + 160).replace(again ? /^\)/ : /^$/, '')), melts: ((!hits.length && !notMelting) || (startsValue(since, p.slice(end, end + 80)) && /;[^;]*$/.test(p.slice(Math.max(0, at - 40), at))) || /melt|\bm\.? ?p\b|fusion/i.test(since)) && !/\bwhich melts/i.test(since) && !changeAt(since, '')?.only && changeAt('', p.slice(end, end + 80))?.how !== 'sublimes', changes: !!changeAt(since, p.slice(end, end + 80)),
      // (said before it, straight after it, or after its pressure: "599 °F at 760 mmHg (sublimes)")
      how: (changeAt(since, p.slice(end, end + 160)) ?? (after ? changeAt('', p.slice(end + said + after.length, end + said + after.length + 160)) : null))?.how ?? null });
  }
  if (!hits.length) return { value: null, note: noteText(t) };
  // at normal pressure first, then one with no pressure given, then the one at the pressure nearest it
  // (as the Analysis panel's readBoilingPoint takes it: 380 mmHg before 10 atm)
  // (one it is only said to decompose at, at no pressure given, is not where it boils, when another is: "119 °C at 10 mm Hg; 250 °C (decomposes)")
  const boils = hits.some((x) => !x.breaks) ? hits.filter((x) => !x.breaks) : hits;
  const off = (x: Hit) => (x.mmHg && carriedToOneAtm(x.mmHg) ? Math.abs(Math.log(x.mmHg / 760)) : Infinity);
  let h = boiling
    ? nearestNormal(boils.filter((x) => !/[<>]/.test(qualifier(p.slice(Math.max(0, x.at - 32), x.at))))) ?? nearestNormal(boils) ?? boils.find((x) => x.mmHg === null && !x.unread)
      ?? boils.reduce((x, y) => (off(y) < off(x) ? y : x))
    : kind === 'flash' ? hits.find((x) => x.closed) ?? hits[0]
      // (one it melts at before one it only decomposes or sublimes at, as readMeltingPoint takes it)
      // (after water lost or a glass transition, only what is said to melt, decompose or sublime: not a density's or a flash point's)
      : hits.find((x) => x.melts) ?? (notMelting ? hits.find((x) => x.changes) : hits[0])!;
  if (!h) return { value: null, note: noteText(t) };
  if (h.unread) return { value: null, note: noteText(t) };
  // the qualifier goes with the reading, even when the source's own °C is taken below, and so does what it does there
  const first = h;
  const q = qualifier(p.slice(0, h.at));
  // "77 °F (25 °C)", "98 °F, 37 °C", "588 K (315 °C)": the source's own °C is taken rather than worked out
  if (h.unit === 'F' || h.unit === 'K') {
    const next = hits[hits.indexOf(h) + 1];
    // (not the next reading, "473.15 K at 760 mm Hg; 30 °C at 5 mm Hg": one at another pressure, or a far one that is not in brackets)
    const sep = next ? p.slice(h.end, next.at) : '';
    if (next && next.unit === 'C' && /^[\s(),;=/]*(?:[<>]\s*)?$/i.test(sep) && !(next.mmHg !== null && h.mmHg !== null && next.mmHg !== h.mmHg)
      && (/^\s*\(/.test(sep) || Math.abs(toCelsius(h.a, h.unit) - toCelsius(next.a, next.unit)) <= 10)) {
      if (next.unread) {
        // (in brackets it is this same reading, at a pressure that can't be read; after it, another one)
        if (/^\s*\(/.test(sep) && h.mmHg === null) return { value: null, note: noteText(t) };
      // (nor is one in °C at a pressure said for it alone this reading, "473.15 K; 205 °C at 10 mm Hg", unless it is in brackets or the same temperature)
      } else if (h.mmHg === null && next.mmHg !== null && !nearNormal(next.mmHg) && !/^\s*\(/.test(sep) && Math.abs(toCelsius(h.a, h.unit) - toCelsius(next.a, next.unit)) > 2.5) {
        // (left as read)
      } else if (next.mmHg !== null || h.mmHg === null) h = next;
      // (a pressure said for the first only is its °C's too, when that is the same temperature; else it is not known to be this reading)
      else if (Math.abs(toCelsius(h.a, h.unit) - toCelsius(next.a, next.unit)) <= 2.5) h = { ...next, mmHg: h.mmHg, mmHgEnd: h.mmHgEnd };
    }
  }
  let a = toCelsius(h.a, h.unit), b = h.b === undefined ? null : toCelsius(h.b, h.unit);
  // "120 to 110" or "170-2": the first number alone
  // ("−12.5−10.5 °C": whether the second is below zero too can't be told, so it is left to the note)
  const unclear = b !== null && a < 0 && b > 0 && /\d−\d/.test(p.slice(h.at, h.end));
  let range = b !== null && b > a && !unclear ? b : null;
  // a boiling point measured only at a lower pressure: estimated at 1 atm, the measurement in the note
  if (boiling && h.mmHg !== null && !nearNormal(h.mmHg) && h.mmHg > 0) {
    // below 1 mmHg the extrapolation runs hundreds of degrees, and a compound that decomposes never
    // boils at 1 atm (nor is a sublimation temperature a boiling point): no number then, only the measurement behind the "i"
    // (nor is one above normal pressure carried down to it: the estimate is fitted to reduced pressures)
    if (!carriedToOneAtm(h.mmHg) || saysItBreaksDown(t) || saysItSublimes(p.slice(p.lastIndexOf(';', h.at) + 1).split(';')[0])) return { value: null, note: noteText(t) };
    const est = (c: number, mmHg = h.mmHg!) => Math.round(boilingAtOneAtm(c, mmHg));
    // (nor one estimated above where it is said to decompose: "180 °C (dec); 100 °C at 10 mm Hg")
    if (hits.some((x) => x.breaks && toCelsius(x.a, x.unit) < est(a))) return { value: null, note: noteText(t) };
    const b0 = a;
    a = est(a);
    if (range !== null) { 
      const paired = est(range, h.mmHgEnd!), wide = range - b0 >= 5;
      // (the end at the higher pressure comes out below the start, "70–110 °C at 40–760 mm Hg": which was measured where isn't known, so nothing is estimated)
      if (wide && paired <= a && Math.max(h.mmHgEnd! / h.mmHg!, h.mmHg! / h.mmHgEnd!) > 2) return { value: null, note: noteText(t) };
      range = wide && paired > a ? paired : est(range);
    }
    const v = shown(q, a, range);
    return { value: v, estimate: true, note: `Measured: ${noteText(t)}. Shown: ${ESTIMATE_NOTE}` };
  }
  const value = shown(q, a, range);
  // a value worked out from °F or K, or a source that says more: its own text behind the "i"
  const converted = own !== t || p !== spelled || (h.unit === 'F' || h.unit === 'K') || t !== p && /±|\+\s*\/|\+\s*or/i.test(t);
  const note = converted || (b !== null && range === null) || saysMore(p, h.at, h.end, { flash: kind === 'flash', sameC: a }) ? noteText(t) : null;
  const change = h.how ?? first.how;
  return { value, note, ...(change && kind !== 'flash' ? { change } : {}) };
}

/** A density's label, or nothing, before what it was measured at: "Specific gravity (", "Density at ". */
const LABEL_ALONE = /^[\s([]*(?:(?:density|specific gravity|sp\.? ?gr\.?|relative density|liquid|solid)[^0-9]{0,24})?$/i;
const QUALIFIER_ALONE = /^(?:[<>~≈≤≥]|about|approx\w*\.?|ca\.?|circa|greater than|less than)?$/i;
/** A temperature, a range or a pair of them ("20.5 to 21.5 °C", "15.6-16.6", "20/4 °C", "20.5 ± 0.5 °C"), the bracket that closes round it and the colon, comma or equals sign after it. */
// redos-ok: looks at 90 characters
const MEASURED_AT = /^([-−]?\d+(?:\.\d+)?)(\s*(?:to|and|[-−–±])\s*\d+(?:\.\d+)?|,\s*\d+(?:\.\d+)?(?=\s*(?:°|deg|[CFK]\b)))?\s*(°\s?[CFK]?|deg(?:rees?)?\.?\s?[CFK]?|[CFK]\b)?(\s*\/\s*[-−]?\d+(?:\.\d+)?\s*(?:°\s?[CFK]?|deg(?:rees?)?\.?\s?[CFK]?|[CFK]\b)?)?(\s*[)\]])?\s*([:=]|,(?=\s))?\s*/;
/**
 * The length of a temperature at the start of a text that has a number which can be a density straight after it, 0 where
 * there is none: "20/4 °C) 0.98", "20.5 to 21.5 °C = 0.98"; not "0.98: 20 °C", "13.6 at 20 °C" or "13.6, 0.98".
 */
function measuredAt(text: string): number {
  const m = MEASURED_AT.exec(text);
  if (!m) return 0;
  const [all, first, range, degrees, over, closed, sign] = m;
  // (one under 4 is a density, "0.98,20 °C, 1.5 (GAS)", unless it is over another)
  if (Number(first) < 4 && !over && !(/^[-−]/.test(first) && degrees)) return 0;
  // ("-20 °C: 1.05": below zero it is no density)
  // (one without degrees starts at 10 at least; over 23 nothing is a density)
  if (!degrees && Number(first) <= 23 && !over?.match(/[°CFK]|deg/) && (Number(first) < 10 || !(range || over || closed || sign === ':'))) return 0;
  const next = /^(?:[<>~≈≤≥]|(?:about|approx\w*\.?|ca\.?|circa|greater than|less than)\s)?\s*(\d+(?:\.\d+)?)(?![\d.]|\s*(?:°|deg|[CFK]\b|%|\/\s*\d))/i.exec(text.slice(all.length));
  if (!next) return 0;
  // (up to 25 g/mL, or that in kg/m³: "20 °C: 1050 kg/m³")
  const most = /^\(?kg(?:\/(?!l|dm)|[·.m])/i.test(text.slice(all.length + next[0].length).replace(/\s/g, '')) ? 25000 : 25;
  return Number(next[1]) >= 0.05 && Number(next[1]) <= most ? all.length : 0;
}

/**
 * A density in g/mL: g/cm³, g/mL and kg/L as given, kg/m³ divided by 1000, a bare number (a
 * specific gravity, against water) as given. A value in g/L, mg/L or pounds, a vapor or gas density,
 * a critical density, or a value outside 0.05 to 25 g/mL is left as a note only.
 */
export function densityCell(text: string | undefined, name = ''): ValueNote | null {
  if (!text) return null;
  const said = text.replace(/\s+/g, ' ').trim();
  if (!said) return null;
  // (a number of over 40 digits is no measurement, and the readings below would go through it once from each digit)
  if (/\d{41}/.test(said)) return { value: null, note: noteText(said) };
  const t = densityText(said);
  // (the text before each match is read only back to the start of its part, so a long text stays quick)
  let otherUnit = false;
  /** Where what the density was measured at begins and ends, once one is passed. */
  let measured: { at: number; end: number } | null = null;
  for (const m of t.matchAll(DENSITY)) {
    const at = m.index ?? 0, end = at + m[0].length;
    if (measured && at < measured.end) continue;
    if (at > 0 && /[\w.,/+^]/.test(t[at - 1])) continue;
    const past = m[3] ? 0 : measuredAt(t.slice(at, at + 90));
    if (past) { measured = { at, end: at + past }; continue; }
    const after = t.slice(at + m[1].length);
    // a number that is part of a name ("4-Aminophenol"), of another quantity (kJ/mol, ml/g, %, ×10³), or a temperature
    if (/^-?[A-Za-z]/.test(after) && !m[3]) continue;
    if (/^\s*(?:(?:[-–—−]|to\s)\s*\d+(?:\.\d+)?(?![\d.])\s*)?(?:°|deg\s*[CF]\b|deg(?:ree)?s?\b(?!\s*\d)|mm|kpa|[hm]?pa\b|[kmµμu]?bar[sag]?\b|torr|psi[ag]?\b|cm ?hg|in\.? ?hg|atm|wt|%|ppm|k\b|kj|j\b|j\/|kcal|cal\b|ml\/g|g\/100|kmol|mol\b|[x×]\s*10|e[-+]?\d|\.\d|lb\/gal)/i.test(after) || (/^,\d{3}/.test(after) && !(m[1].includes('.') && /^,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b)/.test(after)))) continue;
    if (hasPowerOfTen(after) || PER_AMOUNT.test(after) || (!m[3] && otherQuantity(after))) continue;
    // a decimal comma ("1,25 g/mL"): a comma and one or two digits, not a group of thousands; a comma after a number
    // that has a decimal point is a separator only when a temperature follows it, "1.25,20 °C", not "1.5,3.0 g/mL" or
    // "1.0,5%" (outside review of PR #1250)
    const commaFirst = (rest: string, num: string) => /^,\d{1,2}(?!\d)/.test(rest) && !(num.includes('.') && /^,\s*[−-]?\d+(?:\.\d+)?\s*(?:°|[Dd]eg|K(?:elvin)?\b)/.test(rest));
    if (commaFirst(after, m[1])) continue;
    // (nor a range whose upper bound has one, "1–1,25 g/mL": not 1)
    if (m[2] !== undefined && commaFirst(t.slice(end), m[2])) continue;
    const start = Math.max(t.lastIndexOf(';', at), t.lastIndexOf('.', at - 2) > 0 && /\.\s[A-Z]/.test(t.slice(t.lastIndexOf('.', at - 2), t.lastIndexOf('.', at - 2) + 3)) ? t.lastIndexOf('.', at - 2) : -1) + 1;
    if (inPowerOfTen(t.slice(Math.max(0, at - 20), at))) continue;
    // (what follows it, up to the end of its sentence: what the next one says is another value's)
    const about = t.slice(end, end + 600).split(/;|\.\s+(?=[A-Z])/)[0];
    const parts = t.slice(end, end + 700).split(';', 3);
    if (!m[3] && gasAlone(parts[1], parts[2])) continue;
    const before = t.slice(Math.max(start, at - 60), at).toLowerCase();
    // "(water = 1)", a degree ("deg 15 C"), a temperature ("at 20/4"), a refractive index ("n = 1.42"), a critical density, or a gas's or vapor's density: not this value
    if (/(?:(?:water|air|h[2₂]o|hydrogen|h[2₂]|steam|nitrogen|oxygen|\b[no][2₂])[ ,(]{1,3}(?:at |@ ?)?\d[^:;=]{0,20}|water|air|h[2₂]o?|hydrogen|steam|nitrogen|oxygen|\b[no][2₂]|\bn(?:\d\d(?:\.\d)?)? ?\/? ?d?(?:\d\d(?:\.\d)?)?)\s*=\s*$|deg\s*$|(?:\bat|@)\s*$|critical/.test(before)) continue;
    // (nor the 1 of another gas's, "(NO2 = 1)": a gas's density against it, passed over below)
    if (/^1(?:\.0+)?$/.test(m[1]) && !m[3] && AGAINST_GAS.test(`${before}1`)) continue;
    // (nor the 1 of "(water (g) = 1)" or "(water, dry = 1)")
    if (/^1(?:\.0+)?$/.test(m[1]) && !m[3] && /(?:water|air|h[2₂]o) ?(?:\([^()]{1,20}\)|, ?[a-z]{1,8}\.?)\s?=\s?$/.test(before)) continue;
    // a number with no unit counts only at the start of a part, after a density's label, a colon or
    // an equals sign ("5,6-double bond" is not one)
    if (!m[3] && !/^[\s(]*(?:(?:density|specific gravity|sp\.? ?gr\.?|relative density|liquid|solid)[^0-9]{0,24})?(?:[<>~≈≤≥]|approx\w*\.?|about|greater than|less than)?\s*$/i.test(t.slice(start, at)) && !/(?:^\s*\([^)]*\)|[:=])\s*$/.test(t.slice(start, at)) && !(measured && measured.at >= start && LABEL_ALONE.test(t.slice(start, measured.at)) && (m[1].includes('.') || /[a-z]/i.test(t.slice(start, measured.at))) && QUALIFIER_ALONE.test(t.slice(measured.end, at).trim()))) continue;
    // (nor one against air or hydrogen at a temperature, "(air, 0 °C = 1): 2.5": a gas's)
    // redos-ok: `before` is no longer than 60 letters
    if (/\b(?:(?:air|hydrogen|steam|nitrogen|oxygen|[hno][2₂])[ ,(]{1,3}[^:;=]{1,24}|(?:hydrogen|steam|nitrogen|oxygen|[hno][2₂])\s?|(?:water|h[2₂]o) ?\((?:g|steam|gas|vap)[^()]{0,12}\)\s?)=\s*1(?:\.0+)?(?:,? ?(?:at |@ ?)?[-−]?\d{1,3}(?:\.\d{1,2})? ?° ?[cf])?\s*\)?\s*:?\s*$/i.test(before) || AGAINST_GAS.test(before)) continue;
    if (isGasDensity(t.slice(Math.max(start, at - 200), at), about, !!m[3])) continue;
    if (isBulk(t.slice(start, at), about)) continue;
    // (the part before gives a gas's in another unit: "1.25 g dm-3; 1.5")
    if (!m[3] && start > 0 && t.slice(Math.max(0, start - 200), start - 1).split(';').slice(-3).some((x, i, all) => gasInUnit(x) && (i === all.length - 1 || gasAlone(all[i + 1], all[i + 2])))) otherUnit = true;
    // (nor a solution's, "1.26 at 23 °C /TECHNICAL 47% WATER SOLUTION/", or another salt's)
    if (anotherDensity(about, name) || solutionDensity(t.slice(start, at))) continue;
    // (nor one whose label has another unit than g/mL, "Density (g/L): 1.25", "Density (g/L, 20 °C): 1.25")
    const labelUnit = m[3] ? null : /(?:^|[\s(,])((?:[km]?g|lbs?) ?\/ ?[a-z]{1,3}\^?[3³]?)(?![a-z\d])(?:(?!densit|gravity)[^:=;]){0,30}[:=] ?$/i.exec(before);
    if (labelUnit && unitAfterNumber(` ${labelUnit[1]}`) !== 'g/mL') continue;
    // (a number with no unit read and a unit of mass per volume after it that this reading doesn't
    // take, "1.2 g/dL", "1.2 (g/L)": that is the number's unit, not g/mL; "1050 (kg/m3)" is kg/m³)
    const after3 = m[3] ? null : unitAfterNumber(t.slice(end).replace(SLASH_REMARK, ' '));
    if (after3 === 'other') { otherUnit ||= /^[^;]{0,40}\bk?g ?(?:\/ ?|)(?:l|m\^?[3³])\b/i.test(t.slice(end, end + 60)); continue; }
    const unit = (m[3] ?? '').toLowerCase().replace(/\s+/g, '');
    // g/L is a gas's unit, but sources also write it for a liquid's g/mL ("1.368 g/L at 242 °C"):
    // which one can't be told, so that value is left to the note ("1.977 g/L at 0 °C; 0.789 g/mL" gives the second)
    if (/^(?:mg|lb|g\/l$)/.test(unit)) { otherUnit = true; continue; }
    // (after such a value a number with no unit counts only where it is said to be the liquid's or solid's: "0.0899 g/L; 14.4 times lighter than air")
    if (otherUnit && !m[3] && !after3 && !/\b(?:liq(?:uid)?|solid|water ?= ?1)\b/i.test(`${t.slice(Math.max(start, at - 60), at)} ${about.slice(0, 40)}`)) continue;
    const f = /^kg\/(?:cum|m3|m³)$/.test(unit) || after3 === 'kg/m3' ? 1 / 1000 : 1;
    const conv = (s: string) => (f === 1 ? num(s) : Number((num(s) * f).toPrecision(Math.max(2, s.replace(/[-−.\s]/g, '').replace(/^0+/, '').length))));
    const a = conv(m[1]), b = m[2] === undefined ? null : conv(m[2]);
    // nothing is denser than about 23 g/mL (osmium); a number this far out is something else
    if (!(a >= 0.05 && a <= 25)) continue;
    const value = shown(qualifier(t.slice(Math.max(0, at - 24), at)), a, b !== null && b > a ? b : null);
    const more = f !== 1 || saysMore(t, at, end, { density: true });
    return { value, note: more ? noteText(said) : null };
  }
  return { value: null, note: noteText(said) };
}

const bareName = (name: string): string => name.replace(/ \([^()]*\)$/, '');
/** A name for a search elsewhere: without the note in brackets at its end, unless another record has the same name without it (copper oxide, Cu2O and CuO). */
function searchName(r: CompoundRecord): string {
  if (sharedNames.size !== byCid.size) {
    sharedNames.clear();
    for (const x of byCid.values()) sharedNames.set(x.cid, bareName(x.name).toLowerCase());
    const seen = new Map<string, number>();
    for (const n of sharedNames.values()) seen.set(n, (seen.get(n) ?? 0) + 1);
    shared = new Set([...seen].filter(([, n]) => n > 1).map(([n]) => n));
  }
  const bare = bareName(r.name);
  return shared.has(bare.toLowerCase()) ? r.name : bare;
}
/** Each record's name without its note, and those that more than one record has (made again when more records are registered). */
const sharedNames = new Map<number, string>();
let shared: ReadonlySet<string> = new Set();

function links(r: CompoundRecord): KbSource[] {
  return [
    { label: 'PubChem', url: `https://pubchem.ncbi.nlm.nih.gov/compound/${r.cid}` },
    { label: 'EROS', url: `https://onlinelibrary.wiley.com/action/doSearch?AllField=${encodeURIComponent(searchName(r))}&SeriesKey=10.1002%2F047084289X` },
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
  const mp = tempCell(r.mp?.text), bp = tempCell(r.bp?.text, 'bp'), density = densityCell(r.density?.text, r.name), flash = tempCell(r.flash?.text, 'flash');
  if (bp && waterBoils(Number.parseFloat(String(bp.value)), r.bp!.text, r.smiles)) { bp.value = null; bp.note = noteText(r.bp!.text.replace(/\s+/g, ' ').trim()); }
  const own = r.vp ? vpRead(ownPressure(r.vp.text, r.name)) : null;
  const vr = own && !waterVapor(own.mmHg, r.smiles) ? own : null;
  // a pressure over 1 atm, or given only as more than 1 atm (">1 atm"), is a gas's; so is just 1 atm,
  // with no temperature, for a compound that boils below room temperature (ethane's "760 [mm Hg]")
  const gas = vr !== null && vr.q !== '<' && (vr.mmHg > 760 || (vr.mmHg === 760 && (vr.q === '>' || (vr.atC === null && typeof bp?.value === 'number' && bp.value < 20))));
  // the temperature its source measured it at (null when it doesn't say)
  const vpAt = vr && !gas ? vr.atC : null;
  const src = [['mp', r.mp], ['bp', r.bp], ['density', r.density], ['flash point', r.flash], ['VP', r.vp]].filter(([, v]) => v).map(([k, v]) => `${k} ${(v as { source: string }).source}`).join('; ');
  return {
    cid: r.cid, name: r.name, formula: r.formula, mw: r.mw === null ? null : Number(r.mw.toFixed(2)),
    mp: mp?.value ?? null, bp: bp?.value ?? null, density: density?.value ?? null, flash: flash?.value ?? null,
    mpNote: mp?.note ?? null, bpNote: bp?.note ?? null, densityNote: density?.note ?? null, flashNote: flash?.note ?? null,
    bpEstimate: bp?.estimate ? 1 : null, mpChange: mp?.change ?? null, bpChange: bp?.value != null ? bp.change ?? null : null,
    vp: vr === null ? null : gas ? 'gas' : vr.q + sig(vr.mmHg), vpAt: vpAt === null ? null : Math.round(vpAt), smiles: r.smiles, sources: src || null, ...(r.also ? { also: r.also } : {}),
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
    { key: 'mp', label: 'mp (°C)', numeric: true, note: 'mpNote', change: 'mpChange' },
    { key: 'bp', label: 'bp (°C)', numeric: true, note: 'bpNote', estimate: 'bpEstimate', change: 'bpChange' },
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
