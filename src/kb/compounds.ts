// The Physical Constants table and the compound records behind it and the pKa in Water table, made
// from compounds-data.json (built by scripts/kb/build-compounds.mjs from public-domain US
// government records via PubChem).

import data from './compounds-data.json';
import type { Cell, KbSource, KbTable } from './tables';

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

/** Vapour pressure in mmHg from texts like "0.677 mm Hg at 25 °C", "65 Pa", "1.2 kPa", "1 atm". */
export function vpMmHg(text: string): number | null {
  const m = /(\d[\d,]*(?:\.\d+)?(?:\s*[xX×]\s*10\s*[-+−]?\d+|e[-+]?\d+)?)\s*(mm ?Hg|mmHg|torr|kPa|Pa|atm|bar|psi)\b/i.exec(text);
  if (!m) return null;
  const s = m[1].replace(/,/g, '').replace(/\s/g, '');
  const sci = /^([\d.]+)[xX×]10([-+−]?\d+)$/.exec(s);
  const v = sci ? Number(sci[1]) * 10 ** Number(sci[2].replace('−', '-')) : Number(s);
  const u = m[2].toLowerCase().replace(/\s/g, '');
  const f = u === 'mmhg' || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062 : u === 'atm' ? 760 : u === 'bar' ? 750.062 : 51.7149;
  return Number.isFinite(v) ? v * f : null;
}

/** A number with sensible significant figures: 0.0012, 0.68, 7.3, 162, 90,000. */
export function sig(n: number): string {
  if (n === 0) return '0';
  const a = Math.abs(n);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(a)));
  const r = a >= 1000 ? Math.round(n / 10 ** (Math.floor(Math.log10(a)) - 1)) * 10 ** (Math.floor(Math.log10(a)) - 1) : Number(n.toFixed(d));
  return r.toLocaleString('en-US', { maximumFractionDigits: d });
}

// ---------------------------------------------------------------- values and their notes

/**
 * A Physical Constants cell: the value alone (a number when it is one, so it sorts and pastes as a
 * number; a range or a value with < > ~ as short text), and the source's whole text when it says
 * more than that (a pressure, "decomposes", a test method, a value in °F), shown behind an "i".
 */
export interface ValueNote { value: Cell; note: string | null }

const NUM = String.raw`[-−]?\d+(?:\.\d+)?`;
/** A number or range, then a temperature unit (°C, °F, deg C, K) or none. */
const TEMP = new RegExp(String.raw`(${NUM})(?:\s*(?:to|TO|–|—|-|and)\s*(${NUM}))?\s*(°\s*[CF]\b|deg(?:ree)?s?\s*[CF]\b|DEGdeg\s*C\b|K\b|[CF]\b)?`, 'g');
/** A pressure right after a number: "260 mm Hg" is not a temperature. */
const PRESSURE_AFTER = /^\s*(?:mm|torr|kpa|pa\b|atm|bar|psi)/i;
/** The pressure a boiling point was measured at, right after it ("at 10 mm Hg", "@760 [mm Hg]", "AT 1 ATM"). */
const PRESSURE = /^\s*(?:at|@)\s*(\d+(?:\.\d+)?)(?:\s*-\s*\d+(?:\.\d+)?)?\s*\[?\s*(mm\s*hg|mmhg|mm|torr|kpa|pa\b|atm|bar)\]?/i;

/** That pressure in mmHg, and how much of the text it took (null: none given). */
function pressureAfter(rest: string): { mmHg: number; length: number } | null {
  const m = PRESSURE.exec(rest);
  if (!m) return null;
  const u = m[2].toLowerCase().replace(/\s/g, '');
  const f = u.startsWith('mm') || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062 : u === 'atm' ? 760 : 750.062;
  return { mmHg: Number(m[1]) * f, length: m[0].length };
}
/** Near enough to normal pressure (700 to 800 mmHg) to list as the boiling point. */
const nearNormal = (mmHg: number): boolean => mmHg >= 700 && mmHg <= 800;

const num = (s: string): number => Number(s.replace('−', '-'));
/** Up to `d` decimals, without trailing zeros. */
const round = (n: number, d: number): number => Number(n.toFixed(d));
const decimals = (s: string): number => (s.split('.')[1] ?? '').length;

/** < > ~ written before a value: "greater than 200 °F", "Approximately 150", "<-10". */
function qualifier(before: string): string {
  const b = before.slice(-24).toLowerCase();
  if (/(?:>|≥|greater than|above|more than|higher than|over|exceeds)\s*$/.test(b)) return '>';
  if (/(?:<|≤|less than|below|under|lower than)\s*$/.test(b)) return '<';
  if (/(?:~|≈|approx\.?|approximately|about|ca\.?|circa|around)\s*$/.test(b)) return '~';
  return '';
}

/** A value with its qualifier and range as the table shows it (a plain number when it is one). */
function shown(q: string, a: number, b: number | null): Cell {
  if (!q && b === null) return a;
  const m = (n: number) => String(n).replace('-', '−');
  const v = b === null ? m(a) : a < 0 || b < 0 ? `${m(a)} to ${m(b)}` : `${m(a)}–${m(b)}`;
  return q + v;
}

/** A note is the source's own text, whitespace tidied and kept to a readable length. */
const noteText = (t: string): string => (t.length > 300 ? t.slice(0, 298).trimEnd() + '…' : t);

/** A source's year tag, already in the Sources column: "(NTP, 1992)", "(USCG, 1999)". */
const SOURCE_TAG = /\((?:NTP|USCG|EPA|NFPA|NIOSH|OSHA|NOAA|ILO|ICSC)[^()]{0,12}\)/gi;
/** CAMEO's reminder after a density: "- Denser than water; will sink". */
const SINK_OR_FLOAT = /-?\s*(?:denser|less dense) than water;?\s*will (?:sink|float)\.?/gi;
/** A density measured near room temperature (15 to 30 °C, 59 to 86 °F), "at 20 °C/4 °C" or "@ 25/25 °C". */
const ROOM_TEMP = /(?:at|@)\s*(-?\d+(?:\.\d+)?)\s*(?:°\s*([CF]))?(?:\s*\/\s*-?\d+(?:\.\d+)?)?\s*°\s*([CF])(?:\s*\/\s*-?\d+(?:\.\d+)?\s*°\s*[CF])?/gi;
/** "Density:", "Specific gravity:", "Relative density =" before a density. */
const DENSITY_LABEL = /^(?:density|specific gravity|sp\.? ?gr\.?|relative density)\s*[:=]?/i;

/**
 * Whether the source says more than the value read from `t[start, end)`: a source's year tag, a
 * density's room temperature and its "will sink" remark don't count.
 */
function saysMore(t: string, start: number, end: number, density = false, flash = false): boolean {
  let rest = (t.slice(0, start) + ' ' + t.slice(end)).replace(SOURCE_TAG, ' ');
  // a flash point: the same value in the other unit ("(75 °F)", ", 53 °F") and a closed cup (the usual test) don't count
  if (flash) rest = rest.replace(/[(,;/]?\s*-?\d+(?:\.\d+)?\s*°\s*[CF]\s*\)?/g, ' ').replace(/(?:tag\s+)?closed[ -]cup|\bc\.?c\.?\b|flash\s*point\s*[:=]?|value:|type:/gi, ' ');
  if (density) {
    rest = rest.replace(SINK_OR_FLOAT, ' ').replace(ROOM_TEMP, (all, n: string, u1?: string, u2?: string) => {
      const v = Number(n.replace('−', '-')), f = (u1 ?? u2 ?? 'C').toUpperCase() === 'F';
      return (f ? v >= 59 && v <= 86 : v >= 15 && v <= 30) ? ' ' : all;
    }).trim().replace(DENSITY_LABEL, ' ');
  }
  return /[A-Za-z0-9]/.test(rest);
}

/**
 * A melting point, boiling point or flash point (`kind`) in °C ("25 °F (NTP, 1992)" gives −3.9 with that
 * text as its note). A boiling point at normal pressure is taken before one at reduced pressure.
 */
export function tempCell(text: string | undefined, kind: 'mp' | 'bp' | 'flash' = 'mp'): ValueNote | null {
  const boiling = kind === 'bp';
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  type Hit = { at: number; end: number; a: string; b: string | undefined; unit: string; mmHg: number | null };
  const hits: Hit[] = [];
  for (const m of t.matchAll(TEMP)) {
    const at = m.index ?? 0, end = at + m[0].length;
    // a digit inside a word or number ("C3", "1,1-"), a pressure, or a bare number that isn't first
    if (at > 0 && /[\w.,/]/.test(t[at - 1]) && !/[>< ~≈≤≥:=(]/.test(t[at - 1])) continue;
    if (PRESSURE_AFTER.test(t.slice(at + (m[1].length)))) continue;
    const unitRaw = (m[3] ?? '').replace(/\s+/g, '');
    const unit = /F$/.test(unitRaw) ? 'F' : unitRaw === 'K' ? 'K' : unitRaw ? 'C' : '';
    if (!unit && hits.length) continue;
    // a bare number counts only when the text starts with it ("173.5", "112.5-113.5 @ 8 mm Hg")
    if (!unit && !/^(?:[<>~≈≤≥]\s*)?$/.test(t.slice(0, at).replace(/^(?:mp|bp|fp|melting point|boiling point|flash point)\s*[:=]?\s*/i, ''))) continue;
    if (!unit && !/^\s*(?:$|[;,(]|@|at\b)/i.test(t.slice(end))) continue;
    // a boiling point's pressure is part of the value read ("at 760 mm Hg" needs no note)
    const p = boiling ? pressureAfter(t.slice(end)) : null;
    const normal = p !== null && nearNormal(p.mmHg) && Math.abs(p.mmHg - 760) < 1;
    hits.push({ at, end: normal ? end + p!.length : end, a: m[1], b: m[2], unit, mmHg: p?.mmHg ?? null });
  }
  if (!hits.length) return { value: null, note: noteText(t) };
  // at normal pressure first, then one with no pressure given, then the one at the highest pressure
  let h = !boiling ? hits[0]
    : hits.find((x) => x.mmHg !== null && nearNormal(x.mmHg)) ?? hits.find((x) => x.mmHg === null)
      ?? hits.reduce((x, y) => ((y.mmHg ?? 0) > (x.mmHg ?? 0) ? y : x));
  // "77 °F (25 °C)": the source's own °C is taken rather than worked out
  if (h.unit === 'F') {
    const next = hits[hits.indexOf(h) + 1];
    if (next && next.unit === 'C' && /^\s*\(\s*(?:[a-z ]*)$/i.test(t.slice(h.end, next.at))) h = next;
  }
  const toC = (s: string): number => {
    const n = num(s);
    if (h.unit === 'F') return round(((n - 32) * 5) / 9, 1);
    if (h.unit === 'K') return round(n - 273.15, Math.max(1, decimals(s)));
    return n;
  };
  const a = toC(h.a), b = h.b === undefined ? null : toC(h.b);
  // "120 to 110" or a range whose second number is a pressure: the first number alone
  const range = b !== null && b > a ? b : null;
  const value = shown(qualifier(t.slice(0, h.at)), a, range);
  // a value worked out from °F or K, or a source that says more: its own text behind the "i"
  const note = h.unit === 'F' || h.unit === 'K' || (b !== null && range === null) || saysMore(t, h.at, h.end, false, kind === 'flash') ? noteText(t) : null;
  return { value, note };
}

const DENSITY = new RegExp(String.raw`(${NUM})(?:\s*(?:to|TO|–|—|-)\s*(${NUM}))?\s*(g\s*/\s*(?:cu\s*cm|cm3|cm³|cc|mL|ml)\b|kg\s*/\s*(?:L|l|dm3)\b|kg\s*/\s*(?:cu\s*m|m3|m³)\b|g\s*/\s*(?:L|l)\b|mg\s*/\s*(?:L|l|mL|ml)\b|lbs?\s*/|lb\b)?`, 'gi');

/**
 * A density in g/mL: g/cm³, g/mL and kg/L as given, kg/m³ divided by 1000, a bare number (a
 * specific gravity, against water) as given. A value in g/L, mg/L or pounds, or a vapor density, is
 * left as a note only.
 */
export function densityCell(text: string | undefined): ValueNote | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  for (const m of t.matchAll(DENSITY)) {
    const at = m.index ?? 0, end = at + m[0].length;
    if (at > 0 && /[\w.]/.test(t[at - 1])) continue;
    // a number that is part of a name ("4-Aminophenol") or a word
    if (/^-?[A-Za-z]/.test(t.slice(at + m[1].length)) && !m[3]) continue;
    const before = t.slice(0, at).toLowerCase();
    // "(water = 1)", "(Air = 1.00)", a temperature or pressure, or a vapor or bulk density: not this value
    if (/(?:water|air)\s*=\s*$/.test(before) || /^\s*(?:°|deg|mm|k\b|kpa|atm|wt|%|lb\/gal)/i.test(t.slice(end - (m[3]?.length ?? 0)))) continue;
    if (/^\s*(?:°|deg|mm|kpa|atm|%|wt)/i.test(t.slice(at + m[1].length))) continue;
    if (/(?:vapou?r density|bulk density|air\s*=)[^;]*$/.test(before) || /\(?\s*air\s*=/i.test(t.slice(end, end + 12))) return { value: null, note: noteText(t) };
    const unit = (m[3] ?? '').toLowerCase().replace(/\s+/g, '');
    // g/L is a gas's unit, but sources also write it for a liquid's g/mL ("1.368 g/L at 242 °C"):
    // which one can't be told, so the value is left to the note
    if (/^(?:mg|lb|g\/l$)/.test(unit)) return { value: null, note: noteText(t) };
    const f = /^kg\/(?:cum|m3|m³)$/.test(unit) ? 1 / 1000 : 1;
    const conv = (s: string) => (f === 1 ? num(s) : Number((num(s) * f).toPrecision(Math.max(2, s.replace(/[-−.]/g, '').replace(/^0+/, '').length))));
    const a = conv(m[1]), b = m[2] === undefined ? null : conv(m[2]);
    const value = shown(qualifier(t.slice(0, at)), a, b !== null && b > a ? b : null);
    const said = f !== 1 || saysMore(t, at, end, true);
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
  const vp = r.vp ? vpMmHg(r.vp.text) : null;
  const mp = tempCell(r.mp?.text), bp = tempCell(r.bp?.text, 'bp'), density = densityCell(r.density?.text), flash = tempCell(r.flash?.text, 'flash');
  const src = [['mp', r.mp], ['bp', r.bp], ['density', r.density], ['flash point', r.flash], ['VP', r.vp]].filter(([, v]) => v).map(([k, v]) => `${k} ${(v as { source: string }).source}`).join('; ');
  return {
    cid: r.cid, name: r.name, formula: r.formula, mw: r.mw === null ? null : Number(r.mw.toFixed(2)),
    mp: mp?.value ?? null, bp: bp?.value ?? null, density: density?.value ?? null, flash: flash?.value ?? null,
    mpNote: mp?.note ?? null, bpNote: bp?.note ?? null, densityNote: density?.note ?? null, flashNote: flash?.note ?? null,
    vp: vp === null ? null : vp > 760 ? 'gas' : sig(vp), smiles: r.smiles, sources: src || null,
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
    { key: 'bp', label: 'bp (°C)', numeric: true, note: 'bpNote' },
    { key: 'density', label: 'Density (g/mL)', numeric: true, note: 'densityNote' },
    { key: 'flash', label: 'Flash point (°C)', numeric: true, note: 'flashNote' },
    { key: 'vp', label: 'VP (mmHg, ~25 °C)', numeric: true },
    { key: 'sources', label: 'Sources' },
  ],
  rows: COMPOUND_RECORDS.map(constantsRow).sort((a, b) => String(a.name).localeCompare(String(b.name))),
  sources: [
    { label: 'Hazardous Substances Data Bank, NIOSH, NOAA CAMEO and OSHA, via PubChem', url: 'https://pubchem.ncbi.nlm.nih.gov/' },
    { label: 'Formula and molar mass computed by PubChem' },
  ],
  links: rowLinks,
};
