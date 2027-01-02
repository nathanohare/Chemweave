// Units for reaction conditions (°C, mol%, equiv, M…) as number formats. A cell formatted as a
// temperature shows −78 as "−78 °C" but keeps the number −78, so it still sorts, filters and
// works in formulas. The formats are ordinary Excel formats with the unit as quoted text, so
// Excel shows them the same way. Typing "-78 °C" (or "-78 C") into a cell also gives it the format.

import { isPercent } from './values';

export interface Unit {
  /** What the unit is for, as the ribbon's list and the side panel show it. */
  name: string;
  /** The unit as shown after the number. */
  unit: string;
  /** No space between the number and the unit ("95% ee"). */
  tight?: boolean;
  /** Decimal places when picked from the list. */
  decimals: number;
  /** Ways of typing the unit after a number. */
  typed: RegExp;
}

export const UNITS: Unit[] = [
  { name: 'Temperature', unit: '°C', decimals: 0, typed: /^(?:[°º˚]|o|deg ?)?C$/ },
  { name: 'Catalyst loading', unit: 'mol%', decimals: 0, typed: /^mol ?%$/i },
  { name: 'Equivalents', unit: 'equiv', decimals: 1, typed: /^(?:equiv|eq)\.?$/i },
  { name: 'Concentration', unit: 'M', decimals: 2, typed: /^M$/ },
  { name: 'Density', unit: 'g/mL', decimals: 2, typed: /^g ?\/ ?(?:mL|ml|cm3|cm³)$/ },
  { name: 'Amount', unit: 'mmol', decimals: 2, typed: /^mmol$/i },
  { name: 'Mass', unit: 'mg', decimals: 1, typed: /^mg$/ },
  { name: 'Volume', unit: 'mL', decimals: 2, typed: /^m[lL]$/ },
  { name: 'Small volume', unit: 'µL', decimals: 0, typed: /^[µμu]L$/i },
  { name: 'Time', unit: 'h', decimals: 0, typed: /^(?:h|hr|hrs|hours?)$/i },
  { name: 'Short time', unit: 'min', decimals: 0, typed: /^(?:min|mins|minutes?)$/i },
  { name: 'Pressure', unit: 'atm', decimals: 0, typed: /^atm$/i },
  { name: 'Enantiomeric excess', unit: '% ee', tight: true, decimals: 0, typed: /^% ?ee$/i },
];

/**
 * The number format for a unit: the number, then the unit, with a true minus sign (−78 °C, as
 * journals set it) for numbers below zero.
 */
export function unitFormat(u: Unit, decimals = u.decimals): string {
  const num = decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0';
  const lit = `"${u.tight ? '' : ' '}${u.unit}"`;
  return `${num}${lit};"−"${num}${lit}`;
}

/** The unit a format shows, if it is one of these. */
export function unitOfFormat(code: string | undefined): Unit | null {
  if (!code) return null;
  const first = code.split(';')[0];
  const m = /^[0#?.,]+"\s?([^"]*)"$/.exec(first);
  // ("mol %" is mol%)
  const plain = (t: string) => t.replace(/\s/g, '');
  return m ? UNITS.find((u) => plain(u.unit) === plain(m[1])) ?? null : null;
}

/**
 * The power of ten of a number typed with a unit (0 without one), or null where the text is no amount: a power without
 * a sign right before the unit, 2E5M, is more likely a code, and one past 12 is more than a cell can show in full.
 */
export function powerTyped(power: string | undefined, glued: boolean): number | null {
  if (power === undefined) return 0;
  const n = Number(power.replace('−', '-'));
  return (glued && /^\d/.test(power)) || Math.abs(n) > 12 ? null : n;
}

/**
 * Whether a percentage format shows this typed amount with its %: the section its sign picks (0%;0 shows 5 as 500%),
 * or, with conditions, the one that the number it becomes (a hundredth of it) meets.
 */
function showsPercent(numFmt: string, typed: number): boolean {
  const plain = numFmt.replace(/"[^"]*"|\\.|_.|\*./g, '');
  if (/\[[<>=]/.test(plain)) return isPercent(numFmt, typed / 100);
  const parts = plain.replace(/\[[^\]]*\]/g, '').split(';');
  return (typed < 0 && parts.length > 1 ? parts[1] : parts[0]).includes('%');
}

/** A number typed with a unit after it: the unit, the number and its decimal places. */
function typedWithUnit(s: string, units: Unit[] = UNITS): { u: Unit; value: number; decimals: number } | null {
  // (no amount is this long, and the pattern below takes seconds on a very long run of digits)
  if (s.length > 255) return null;
  const m = /^([+\-−]?(?:\d+(?:\.\d*)?|\.\d+))(?:e([+\-−]?\d{1,3}))?(\s*)(\S.*)$/i.exec(s);
  if (!m) return null;
  const power = powerTyped(m[2], !m[3]);
  if (power === null) return null;
  const u = units.find((x) => x.typed.test(m[4].trim()));
  if (!u) return null;
  // a bare C or h glued to an unsigned number (13C, 1H, 3h, 25C) is more likely a nucleus label or a compound code
  // than a temperature or a time: those need a space (25 C, 3 h), or the degree sign (25°C); a signed -78C is a temperature
  if (!m[3] && !/^[+\-−]/.test(m[1]) && ((u.unit === '°C' && m[4] === 'C') || (u.unit === 'h' && /^h$/i.test(m[4])))) return null;
  const num = m[1].replace('−', '-');
  // (a format shows 30 at most)
  const decimals = Math.min(30, Math.max(0, (num.includes('.') ? num.split('.')[1].length : 0) - power));
  return { u, value: Number(`${num}e${power}`), decimals };
}

/** A number typed with a unit after it ("-78 °C", "5 mol%", "1.2 equiv"): its value and format. */
export function readWithUnit(s: string): { value: number; format: string } | null {
  const t = typedWithUnit(s);
  return t ? { value: t.value, format: unitFormat(t.u, t.decimals) } : null;
}

/** Whether text is a number with a unit after it that typing can read ("5 g", "500 µL", "2 M"). */
export function numberWithUnit(s: string): boolean {
  const t = s.trim();
  return !!(typedWithUnit(t) ?? typedWithUnit(t, MORE));
}

/**
 * Units that measure the same thing, each with its size in the smallest of them (exact SI
 * prefixes, and 60 minutes to the hour). Units written two ways ("mol%" typed, "mol %" in a
 * template's format) are the same size.
 */
const SIZES: Record<string, { of: string; size: number }> = {
  'µL': { of: 'volume', size: 1 }, 'mL': { of: 'volume', size: 1e3 }, 'L': { of: 'volume', size: 1e6 },
  'µg': { of: 'mass', size: 1 }, 'mg': { of: 'mass', size: 1e3 }, 'g': { of: 'mass', size: 1e6 },
  'µM': { of: 'concentration', size: 1 }, 'mM': { of: 'concentration', size: 1e3 }, 'M': { of: 'concentration', size: 1e6 },
  'µmol': { of: 'amount', size: 1 }, 'mmol': { of: 'amount', size: 1e3 }, 'mol': { of: 'amount', size: 1e6 },
  'min': { of: 'time', size: 1 }, 'h': { of: 'time', size: 60 },
  'mol%': { of: 'loading', size: 1 }, 'mol %': { of: 'loading', size: 1 },
  '%': { of: 'percent', size: 1 }, '% ee': { of: 'percent', size: 1 },
};

/**
 * Units read only to convert into a cell that shows them, or another size of them (a template's g, L, mM or mmol column): typed
 * into a cell with no unit of its own they stay text, as before.
 */
const MORE: Unit[] = [
  { name: 'Mass', unit: 'g', decimals: 2, typed: /^g$/ },
  { name: 'Volume', unit: 'L', decimals: 1, typed: /^[lL]$/ },
  { name: 'Concentration', unit: 'mM', decimals: 2, typed: /^mM$/ },
  { name: 'Concentration', unit: 'µM', decimals: 0, typed: /^[µμu]M$/ },
  { name: 'Mass', unit: 'µg', decimals: 0, typed: /^[µμu]g$/ },
  { name: 'Amount', unit: 'µmol', decimals: 0, typed: /^[µμu]mol$/i },
  { name: 'Amount', unit: 'mol', decimals: 2, typed: /^mol$/ },
];

/** A unit as written in a format ("ml", "uL", "μL", "hr", "mol %"), as the unit it is; unknown text as it is. */
function unitNamed(text: string): string {
  if (text in SIZES) return text;
  return (UNITS.find((u) => u.typed.test(text)) ?? MORE.find((u) => u.typed.test(text)))?.unit ?? text;
}

/**
 * The unit a number format shows after the number, whichever way it is written ("0.0\" mL\"",
 * 0.0 "ml", 0.0\ "mL", [Blue]0.0" mL"): the unit; null for a plain number format with no
 * text; undefined for a format that isn't a plain number (a date, a percentage, text), which
 * this doesn't judge.
 */
export function formatUnit(code: string): string | null | undefined {
  // the first section (positive numbers), without its colour or condition
  const first = code.split(';')[0].replace(/^(?:\[[^\]]*\])+/, '');
  let lit = '', num = false;
  for (let i = 0; i < first.length; i++) {
    const ch = first[i];
    if (ch === '"') { const j = first.indexOf('"', i + 1); if (j < 0) return undefined; lit += first.slice(i + 1, j); i = j; }
    else if (ch === '\\') { lit += first[i + 1] ?? ''; i++; }
    else if (ch === '_' || ch === '*') i++;
    else if ('0#?'.includes(ch)) num = true;
    else if ('.,'.includes(ch)) continue;
    else if (ch === ' ') lit += ' ';
    else if (/^general/i.test(first.slice(i))) { num = true; i += 6; }
    else return undefined;
  }
  if (!num) return undefined;
  const t = lit.trim();
  return t ? unitNamed(t) : null;
}

/**
 * What a person types as the cell shows it, as a plain number: "−78" with a true minus sign where the cell has a unit (`unit`, of its format or
 * heading), and "$1,250.50" in a cell that shows dollars. Anything else is as it was; what a file holds doesn't come here.
 */
export function typedAsShown(input: string, numFmt: string | undefined, unit: string | null): string {
  const s = input.trim();
  if (unit !== null && /^−(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return `-${s.slice(1)}`;
  // ([$€-407] and [$-409] in a format are a euro sign and a language)
  const money = /^([+\-−]?)\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/.exec(s);
  return money && numFmt?.split(';')[0].replace(/\[\$([^\]-]{0,9})[^\]]{0,20}\]/g, '$1').includes('$') ? `${money[1].replace('−', '-')}${money[2].replace(/,/g, '')}${money[3] ?? ''}` : input;
}

/**
 * Typing a number with a unit into a cell whose format already has its own (review: "500 uL" in
 * an mL cell was kept as 500 mL). The same unit, or a cell with no number format, is kept as
 * typed. A cell whose format has no unit (a plain number or General) takes the unit of its
 * heading (`heading`, "%" for "Yield (%)") instead, when it has one. Another size of the same quantity is converted to the cell's unit (500 µL in an mL cell
 * is 0.5), with more decimal places shown when the cell's would round it away. Any other unit,
 * or a number format with no unit, can't show it: the typing stays text, as Excel keeps "500 uL",
 * so a formula on it shows an error instead of using the wrong number. A format that isn't a
 * plain number (a date, text) is left to the typing as before. A percentage ("95%") typed into a
 * cell that shows a literal % or mol% is that many percent (95). Returns what to keep as the
 * cell's typing and, when it changes, the cell's format.
 */
export function unitEntry(input: string, numFmt: string | undefined, heading?: string | null): { input: string; numFmt?: string } {
  if (numFmt === '@' || input.startsWith('=') || input.startsWith("'")) return { input };
  // a General cell (no number format) reads a unit only from its heading ("85%" under "Yield (%)"
  // is 85); a unit of another quantity ("2 mg" under "Volume (mL)") is kept as text, as in a
  // formatted cell, so it is not added up as a number in the heading's unit
  const general = !numFmt || /^general$/i.test(numFmt);
  if (general) {
    if (!heading) return { input };
    return { input: unitEntry(input, '0', heading).input };
  }
  const s = input.trim();
  // a percentage cell holds hundredths: "5 mol%" (or "5 % ee") typed into it is 0.05, shown 5%; another unit
  // can't be shown there and stays text ("5%" alone is no unit here: it is left to be read as a percentage). Judged
  // by the part of the format that shows this number (0%;General shows one below 0 as it is)
  const inPct = typedWithUnit(s);
  if (inPct && inPct.u.unit !== '%' && Number.isFinite(inPct.value) && showsPercent(numFmt, inPct.value)) {
    const of = SIZES[inPct.u.unit]?.of;
    return { input: of === 'loading' || of === 'percent' ? String(Number((inPct.value / 100).toPrecision(15))) : `'${input}` };
  }
  const own = formatUnit(numFmt);
  if (own === undefined) return { input };
  const cell = own ?? (heading ? unitNamed(heading) : null);
  const pct = /^([+\-−]?(?:\d+(?:\.\d*)?|\.\d+)(?:e([+\-−]?\d{1,3}))?)(\s*)%$/i.exec(s);
  if (pct && powerTyped(pct[2], false) !== null && cell !== null && (SIZES[cell]?.of === 'percent' || SIZES[cell]?.of === 'loading')) {
    // (written with a power, the number it is: 1e2% is 100, which would show as 1.00E+02 and take the next 85% for 0.85)
    const typed = pct[1].replace(/−/g, '-');
    return { input: pct[2] === undefined ? typed : String(Number(typed)) };
  }
  const t = typedWithUnit(s) ?? (cell !== null ? typedWithUnit(s, MORE) : null);
  if (!t) return { input };
  if (t.u.unit === cell) return own === null || MORE.includes(t.u) ? { input: String(t.value) } : { input };
  const from = SIZES[t.u.unit], to = cell !== null ? SIZES[cell] : undefined;
  // (a unit read only for converting, put where it can't be converted, stays as it was typed)
  if (MORE.includes(t.u) && (!to || !from || from.of !== to.of)) return { input };
  if (!from || !to || from.of !== to.of) return { input: `'${input}` };
  if (from.size === to.size) return { input: String(t.value) };
  const value = Number(((t.value * from.size) / to.size).toPrecision(15));
  // places enough to show the converted number (5 µL is 0.005 mL), or two figures of it: a smaller one than the places shown would read as 0
  let need = 0;
  while (need < 20) {
    const shown = Number(value.toFixed(need));
    if (shown === value || (shown !== 0 && Math.abs(shown - value) < 0.05 * Math.abs(value))) break;
    need++;
  }
  const m = /^(0(?:\.0+#*)?)("[^"]*")?(?:;"[−-]"0(?:\.0+#*)?(?:"[^"]*")?)?$/.exec(numFmt);
  const has = m && m[1].includes('.') ? m[1].length - 2 : 0;
  if (!m || need <= has) return { input: String(value) };
  const num = `0.${'0'.repeat(need)}`;
  const lit = m[2] ?? '';
  return { input: String(value), numFmt: `${num}${lit};"−"${num}${lit}` };
}
