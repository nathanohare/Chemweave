// The spectrometer frequency in a report: one reader for Check NMR Data, the SI Project checks and
// the spectrum captions, so they spell it the same way.
//
// MHz is written MHz, MHZ, mhz or Mhz; "mHz" is millihertz (a thousandth of a hertz, SI prefix m), which no
// NMR report means, so it is left alone. The literals below spell this out as `(?!mHz)[Mm][Hh][Zz]`
// (no ignore-case flag, which would make the lookahead refuse every spelling); other files write the same
// token in their own literals, since a pattern is never built from text (docs/developers.md).

import { maxOf, minOf } from '../../io/min-max';
import { trimEndChars } from '../../text/space-runs';
import { LIST_END } from './decimal-comma';
import { endsInDeuterated, findSolvent } from './solvents';

/** A frequency with its unit, after no digit or point: "400 MHz", "125.75 MHz", "125,75 MHZ", "(CDCl3,400 MHz)". [1] before it, [2] the number as written. */
export const FREQUENCY = /(^|[^\d.])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz](?![a-z])/;

/**
 * The number written just before a comma at `comma`, or null when none is: no digit before it, or digits that end
 * a name ("CDCl3,400 MHz", "DMSO-d6,400 MHz"), whose comma is a separator. Walks back over the digits and points only.
 */
function numberBefore(text: string, comma: number): string | null {
  let j = comma - 1;
  while (j >= 0 && /[\d.]/.test(text[j])) j--;
  if (j === comma - 1 || /[A-Za-z]/.test(text[j] ?? '')) return null;
  return text.slice(j + 1, comma);
}

/** The highest frequency a group of thousands is read whole up to: commercial high-resolution NMR spectrometers reach
 *  1.2 GHz (Bruker, press release on the first 1.2 GHz high-resolution NMR installation, 2020), so "1,200 MHz" is
 *  1200 MHz and "1,400 MHz" is not a frequency of that group. */
const MAX_WHOLE_MHZ = 1300;

/**
 * A frequency `f` written after a comma, as a number with a point: after a name or with no number before the comma,
 * `f` itself (its comma a decimal comma, "CDCl3,400,13 MHz" is 400.13); after a lone 1, the thousands group whole
 * when it makes no more than MAX_WHOLE_MHZ, "1,000 MHz" or "1,200 MHz" (`whole`: true), unless that 1 ends a list or a
 * ratio ("170,1,125 MHz", "9:1,400 MHz"); after any other number, a shift,
 * "128.45,100 MHz", what follows the comma up to any other. Outside review of PR #1244.
 */
function afterComma(text: string, comma: number, f: string): { value: string; lead: string; whole: boolean } {
  const lead = numberBefore(text, comma);
  if (lead === null) return { value: f.replace(',', '.'), lead: '', whole: false };
  const g = /^(\d{3})(?:[.,](\d+))?$/.exec(f);
  if (lead === '1' && g) {
    const value = lead + g[1] + (g[2] ? `.${g[2]}` : '');
    const at = comma - lead.length, before = text[at - 1] ?? '', dashed = /[-\u2010-\u2015\u2212]/.test(before) && /\d/.test(text[at - 2] ?? '');
    if (Number(value) <= MAX_WHOLE_MHZ && !/[,.:;]/.test(before) && !dashed) return { value, lead, whole: true };
  }
  return { value: f.split(',')[0], lead, whole: false };
}

/** The first frequency a report gives, as digits with a decimal point ("400", "125.75"), or null. */
export function frequencyWritten(text: string): string | null {
  const m = FREQUENCY.exec(text);
  if (!m) return null;
  return m[1] === ',' ? afterComma(text, m.index, m[2]).value : m[2].replace(',', '.');
}

/** The text with a bracket that holds a frequency, "(400 MHz, CDCl3)", taken out (one level of brackets inside it, as the header is read). */
export const withoutFrequencyBrackets = (text: string): string => text.replace(/\((?:[^()]|\([^()]*\))*\)/g, (g) => (/(?!mHz)[Mm][Hh][Zz](?![a-z])/.test(g) ? '' : g));

/** Every frequency outside brackets ("13C NMR, 100.6 MHz, 170.5"), each handed to `found` as a number, and its place left as a space. */
export function withoutFrequencies(text: string, found?: (mhz: number) => void): string {
  // (each that FREQUENCY reads: after a comma that follows a name, "CDCl3,100.6 MHz", with a letter straight after
  // the unit, "100.6 MHzCDCl3", and a thousands group whole, "1,000 MHz", so none is left among the shifts; outside
  // review of PR #1244. One after a comma that follows a shift, "128.45,100 MHz", is read as frequencyWritten reads it:
  // what follows the comma)
  const re = /(^|[^\d.])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz](?![a-z])/g;
  let out = '', from = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(text));) {
    let start = m.index + m[1].length, value = m[2].replace(',', '.');
    if (m[1] === ',') {
      const c = afterComma(text, m.index, m[2]);
      if (c.whole) start = Math.max(from, m.index - c.lead.length);
      value = c.value;
    }
    found?.(Number(value));
    out += `${text.slice(from, start)} `;
    from = m.index + m[0].length;
  }
  return out + text.slice(from);
}

/** The two or three numbers of a solvent ratio written with decimals, "9.5/0.5", "95.0:5.0", "9.5:0.5:0.1"; read by withoutDecimalRatios. */
const DECIMAL_RATIO = /(\d{1,3}(?:\.\d{1,2})?)\s{0,2}[/:]\s{0,2}(\d{1,3}(?:\.\d{1,2})?)(?:[/:](\d{1,3}(?:\.\d{1,2})?))?(?![\d.]|\s{0,3}\((?!v\/v)|\s{0,3}ppm)/g;
/** A mixture at the end of a text, "CDCl3/CD3OD ", "CDCl3–CD3OD (", and at the start of one, " CDCl3/CD3OD": [1] the mixture. (A hyphen
 *  joins no two solvents: it is in a name, "DMSO-d6", or a label, "C-3".) */
const MIXTURE_BEFORE = /(?:^|[\s,;(])([A-Za-z([][\w₀-₉()[\]-]{1,24}\s{0,3}(?:[/:+‒–—]|and)\s{0,3}[A-Za-z([][\w₀-₉()[\]-]{1,24}?(?:\s{0,3}[/:+]\s{0,3}[A-Za-z([][\w₀-₉()[\]-]{1,24}?)?)[\s,(=]{0,4}$/;
const MIXTURE_AFTER = /^\s{0,3}(?:v\/v\s{1,3})?(?:(?:in|of)\s{1,3})?([A-Za-z([][\w₀-₉()[\]-]{1,24}\s{0,3}(?:[/:+‒–—]|and)\s{0,3}[A-Za-z([][\w₀-₉()[\]-]{1,24})/;
/** The text with the decimal ratios of its solvents, "CDCl3/CD3OD 9.5/0.5", blanked, its length kept: their numbers are no shifts. Only
 *  a pair that makes a whole number of parts, up to 100, or three, beside a mixture with an NMR solvent in it. One reader for Check NMR Data and the SI Project checks. */
export function withoutDecimalRatios(text: string): string {
  if (!/[:/]/.test(text)) return text;
  return text.replace(DECIMAL_RATIO, (all: string, a: string, b: string, c: string | undefined, at: number) => {
    const pair = Number(a) + Number(b), sum = pair + Number(c ?? 0);
    const near = (x: number, y: number): boolean => Math.abs(x - y) <= 0.005;
    // (a third number larger than a pair that makes whole parts by itself, "9.5:0.5:77.0", or after one that makes 100 is the first shift, unless the three make 1, 10 or 100, or it is 2 or less, "80.0:20.0:0.1")
    const shift = c !== undefined && near(pair, Math.round(pair)) && (Number(c) > pair || (near(pair, 100) && Number(c) > 2)) && ![1, 10, 100].some((n) => near(sum, n));
    const w = shift ? all.slice(0, all.length - c!.length - 1) : all;
    // (three parts need no whole sum, "9.5:0.5:0.1"; the third has no space before it: "9.5:0.5: 77.0" is a ratio and a shift. With
    // slashes, "9.5/0.5/0.1", the first two or all three make 1, 10 or 100, as slashes stand between shifts too)
    const parts = c === undefined || shift ? near(pair, Math.round(pair)) : !all.includes('/') || [1, 10, 100].some((n) => near(pair, n) || near(sum, n));
    if (!/\./.test(w) || (shift || near(pair, 100) ? pair : sum) > 100.005 || !parts || /[\w.]/.test(text[at - 1] ?? '')) return all;
    const before = text.slice(Math.max(0, at - 60), at), after = text.slice(at + w.length, at + w.length + 60);
    const mixture = MIXTURE_BEFORE.exec(before)?.[1] ?? MIXTURE_AFTER.exec(after)?.[1];
    return mixture && findSolvent(subscriptsPlain(mixture)) ? ' '.repeat(w.length) + (shift ? ` ${c}` : '') : all;
  });
}
const subscriptsPlain = (t: string): string => t.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080));

/** The numbers of a ratio of isomers with its name before it, "dr 3:1", "d.r. = 95:5", "E/Z = 9:1", "er 98.5:1.5". */
const ISOMER_RATIO = /((?:^|[^A-Za-z./])(?:[der]\.?r\.?|[EZ][/:][EZ]|(?:cis|trans|syn|anti|exo|endo|major|minor)[/:](?:cis|trans|syn|anti|exo|endo|major|minor)|ratio(?:\s{1,3}of(?:\s[a-z]{1,16})?)?)\s{0,3}(?:[=:≈~>]|ca\.)?\s{0,3}[>~]?\s{0,2})(\d{1,3}(?:\.\d{1,2})?(?:(?::\d{1,3}(?:\.\d{1,2})?){1,3}|(?:\s{1,2}:\s{1,2}\d{1,3}(?:\.\d{1,2})?){1,3}|\s{0,2}:\s{0,2}\d{1,3}(?:\.\d{1,2})?)|\d{1,2}\/\d{1,2})(?!\d|\.\d|\/)/g;
/** The same with its name after it, "3:1 dr", "95:5 e.r.", "4:1 cis/trans", "2:1 mixture of rotamers". */
const RATIO_BEFORE_NAME = /(^|[^\w.:/])(\d{1,3}(?:\.\d{1,2})?(?:\s{0,2}:\s{0,2}\d{1,3}(?:\.\d{1,2})?){1,3})(?=\s{1,3}(?:[der]\.?r\.?|[EZ][/:][EZ]|(?:cis|trans|syn|anti|exo|endo|major|minor)[/:](?:cis|trans|syn|anti|exo|endo|major|minor)|(?:diastereomeric\s{1,3}|isomer\s{1,3})?(?:mixture|ratio)|(?:rotam|diastereom|enantiom|epim|anom|is|conform)ers)(?![A-Za-z]))/g;
/** The two whole numbers of a solvent ratio with a colon and the mixture after it, "9:1 CDCl3/CD3OD", "100:1 CDCl3/CD3OD". */
const RATIO_BEFORE_MIXTURE = /(^|[^\w.:/])((?:100|\d{1,2}):(?:100|\d{1,2}))(?=\s{1,3}[A-Za-z([])/g;
/** Isomers named one by one, with their ratio after the word, "rotamers 60/40", "rotamers, 60:40", "rotamers in 60/40 ratio", "rotamers 60 to 40", "rotamers (60.0/40.0)", "diastereoisomers 2:1:1"; [2] the ratio. */
const ISOMERS_RATIO = /((?:^|[^A-Za-z])(?:rotam|diastereom|enantiom|conform|(?:[a-z]{2,11})?isom|epim|anom|tautom)er(?:s|ic\s{1,2}mixture)?(?:\s{0,3}(?:[,:=(≈~‒–—-]|in(?:\s{1,2}an?)?(?=\s)|ca\.?|about(?=\s)|approx(?:\.|imately)?)){0,3}\s{0,3})((?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)(?:\s{0,2}(?:[/:]|to(?=\s))\s{0,2}(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)){1,3})(?![\d./:]*\d|\s{0,3}ppm)/gi;
/** The same before the word, "60/40 rotamers", "1.5:1 mixture of rotamers", and one in a bracket or after "in" with only the word ratio, "in 60/40 ratio". */
const RATIO_ISOMERS = /((?:^|[,;(]|\sin(?=\s))\s{0,3}(?:an?\s|as\s|ca\.?\s|about\s|approx(?:\.|imately)?\s){0,2}\s{0,2})((?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)(?:\s{0,2}(?:[/:]|to(?=\s))\s{0,2}(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)){1,3})(?=\s{1,3}(?:ratio(?![A-Za-z])|(?:mixture\sof\s|ratio\sof\s)?(?:rotam|diastereom|enantiom|conform|(?:[a-z]{2,11})?isom|epim|anom|tautom)er(?:s|ic)(?![A-Za-z])))/gi;
/** How many isomers there are, "2 rotamers". */
const ISOMERS_COUNTED = /((?:^|[,;(])\s{0,3})([2-4])(?=\s{1,3}(?:rotam|diastereom|enantiom|conform|(?:[a-z]{2,11})?isom|epim|anom|tautom)ers(?![A-Za-z]))/gi;
/**
 * Whether numbers beside isomers are their ratio, not two isomers' shifts ("80.1/79.5", "50.2/49.8", "1.00/0.95"): whole numbers
 * that make 100 or are small (3:2, 19:1), or, with decimals, ones of which one is 1 (1.5:1) or that make 100 and
 * are well apart (60.5/39.5). `one`: after a single isomer's name, whose own number may be there ("isomer 1: 7.26").
 * `after`: what follows, which may be a peak's details ("1/0.95 (t, 3H)").
 */
function isRatio(ratio: string, one: boolean, after: string): boolean {
  const parts = ratio.split(/[/:]|to/i).map((t) => t.trim()), n = parts.map(Number), sum = n.reduce((t, x) => t + x, 0);
  const whole = parts.every((t) => !t.includes('.'));
  if (one) return whole && sum === 100;
  if (whole) return Math.abs(sum - 100) <= 1 || n.length > 2 || n.every((x) => x > 0 && x <= 20);
  if (/^\s{0,3}\(\s{0,3}(?:\d{1,2}\s?H(?![A-Za-z])|(?:br\s{1,2})?[sdtqm]{1,4}\s{0,3}[,)])/.test(after)) return false;
  return parts.includes('1') || (n.includes(1) && ratio.includes(':')) || (Math.abs(sum - 100) < 0.15 && (!ratio.includes('/') || Math.max(...n) - Math.min(...n) >= 5));
}
/** The text with its ratios, of isomers ("dr 3:1") and of a solvent mixture named after them ("9:1 CDCl3/CD3OD"), blanked, its length
 *  kept: their numbers are no shifts. One reader for Check NMR Data and the SI Project checks. */
export function withoutRatios(text: string): string {
  if (/[a-z]mer|ratio/i.test(text)) {
    text = text.replace(ISOMERS_RATIO, (w: string, name: string, all: string, at: number, whole: string) => {
      // (a shift after the ratio and a colon, "2:1: 7.26 (d, 1H)", is none of its parts)
      const ratio = /^(\S{3,16}):\s{1,2}\d{1,3}\.\d{1,2}$/.exec(all)?.[1] ?? all, end = at + name.length + ratio.length;
      // (one name with both, "major/minor rotamer 3:1", is of the two)
      const one = /mer(?!s|ic)/i.test(name) && !/(?:major|minor)\s?[/:]\s?(?:major|minor)\s{0,2}$/i.test(whole.slice(Math.max(0, at - 16), at + 1));
      return isRatio(ratio, one, whole.slice(end, end + 24)) ? name + ' '.repeat(ratio.length) + w.slice(name.length + ratio.length) : w;
    })
      .replace(RATIO_ISOMERS, (w: string, pre: string, ratio: string) => (isRatio(ratio, false, '') ? pre + ' '.repeat(w.length - pre.length) : w))
      .replace(ISOMERS_COUNTED, '$1 ');
  }
  if (!/\d\s{0,2}[:/]\s{0,2}\d/.test(text)) return text;
  // (one in a peak's brackets, "(s, 1H, dr = 95:5)", stays in its details; the brackets are counted on from the last ratio, in one pass)
  const inBracket = () => {
    let depth = 0, counted = 0;
    return (at: number): boolean => {
      for (; counted < at + 1; counted++) { if (text[counted] === '(') depth++; else if (text[counted] === ')') depth = Math.max(0, depth - 1); }
      return depth > 0;
    };
  };
  const named = inBracket(), before = inBracket();
  return text.replace(ISOMER_RATIO, (w: string, name: string, n: string, at: number) => {
    const slash = /^(\d+)\/(\d+)$/.exec(n);
    return named(at) || (slash && Number(slash[1]) + Number(slash[2]) > 100) ? w : name + ' '.repeat(n.length);
  })
    .replace(RATIO_BEFORE_NAME, (w: string, pre: string, n: string, at: number) => (before(at) ? w : pre + ' '.repeat(n.length)))
    .replace(RATIO_BEFORE_MIXTURE, (w: string, pre: string, n: string, at: number) => {
      const mixture = MIXTURE_AFTER.exec(text.slice(at + w.length, at + w.length + 60))?.[1];
      return mixture && findSolvent(subscriptsPlain(mixture)) ? pre + ' '.repeat(n.length) : w;
    });
}

/** Items of a list that each start with an atom's label and its number, "C 1 171, C 2 60" (a space before the number) or "C1, 171.36, C2,
 *  60.5" (a comma after it): the labels, when two or more of the list's shifts have one. */
const SPACED_LABELS = /((?:^|[,;])\s{0,3})[CH]\s{1,2}\d{1,2}[a-z'′″]{0,2}\s{1,3}(?=\d{1,3}(?:\.\d{1,3})?\s{0,3}(?:[,;(]|$))/g;
/** The same with whole-number shifts among them, "C1, 171, C2, 60": every shift has a label, and one is too large for a label's number. */
const WHOLE_COMMA_LABELS = /((?:^|[,;])\s{0,3})[CH]-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}(?=(\d{1,3})(?:\.\d{1,3})?\s{0,3}(?:\([^()]{0,60}\)\s{0,3})?(?:[,;]\s{0,3}[CH]-?\d{1,2}[a-z'′″]{0,2}\s{0,2},|,(?=[\d\s.,]{1,300}$)|[.;,]?\s{0,3}$))/g;
const COMMA_LABELS = /((?:^|[,;])\s{0,3})[CH]-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}(?=\d{1,3}\.\d{1,3}\s{0,3}(?:[,;(]|$))/g;
/** Labels with a comma after them and any shifts, "C1, 14, C2, 21, C3, 60.5", "C1, 340, C2, 128.4": [2] and [3] the first two labels' numbers. */
const COMMA_LABELED_ANY = /^\s*([CH])-?(\d{1,2})[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}(?:\.\d{1,3})?\s{0,3}(?:\([^()]{0,60}\)\s{0,3})?[,;]\s{0,3}\1-?(\d{1,2})[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}(?![\d:=])/;
/** Whether a list starts with such labels one after the other from 1, 2 or 3 ("δC14, 22, C15, 128" starts with a shift). */
export function labelsFromFirst(list: string): boolean {
  const m = COMMA_LABELED_ANY.exec(list);
  return !!m && Number(m[2]) <= 3 && Number(m[2]) + 1 === Number(m[3]);
}
/** A peak list without such labels (SPACED_LABELS, COMMA_LABELS): their numbers are no shifts. One reader for both. */
export function withoutListLabels(list: string): string {
  // (whole numbers and decimals together, "C1, 14, C2, 21, C3, 28.5", every shift with its label, in one pass)
  const all = [...list.matchAll(WHOLE_COMMA_LABELS)];
  let out = all.length >= 2 && (all.some((m) => Number(m[2]) > 30) || labelsFromFirst(list)) ? list.replace(WHOLE_COMMA_LABELS, '$1') : list;
  for (const re of [SPACED_LABELS, COMMA_LABELS]) {
    if ((out.match(re)?.length ?? 0) >= 2) out = out.replace(re, '$1');
  }
  // (nothing taken out: the first look has already said that there are none)
  if (out === list) return out;
  const whole = [...out.matchAll(WHOLE_COMMA_LABELS)];
  if (whole.length >= 2 && (whole.some((m) => Number(m[2]) > 30) || labelsFromFirst(out))) out = out.replace(WHOLE_COMMA_LABELS, '$1');
  return out;
}

/** A decimal that is a shift, not a temperature, concentration, amount, time or frequency ("7.26", not "25.0 °C" or "0.1 M"). */
export const SHIFT_DECIMAL = /\d+\.\d+(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))/;
/** A name's locants, "1,2,3-trichlorobenzene", "2,2'-bipyridine", from their first number to the hyphen. */
const LOCANTS = /^\d{1,2}['′]?(?:,\d{1,2}['′]?){1,8}[-‐](?=[a-z([]|((?!Ar)[A-Z](?:[a-z]{2}|[A-Z]{1,4}(?![A-Za-z\d])|[a-z]-)))/;
/** Where the locants of a name that start at `at` end, else -1: in a peak list they are no shifts. One reader for Check NMR Data and the SI Project. */
export const locantsEnd = (text: string, at: number): number => {
  const m = LOCANTS.exec(text.slice(at, at + 40));
  // (before a capital only numbers that go up, "1,2-Dichloroethane", "2,6-Di-tert-butylphenol", "1,2-DCE"; "43,21-Bis" is two shifts)
  return m && (!m[1] || (m[0].match(/\d+/g) ?? []).every((n, i, all) => Number(n) <= 20 && (!i || Number(n) >= Number(all[i - 1])))) ? at + m[0].length : -1;
};
/** One shift of the literature's from the start of a text, or a range of them, with their details: [1] its first number, [2] what joins the ends,
 *  [3] its last, [4] the details. */
const LITERATURE_SHIFT = /^\s{0,3}([-−]?\d{1,3}(?:\.\d{1,4})?)(?:\s{0,3}ppm(?![A-Za-z]))?(?:\s{0,3}([-−–—‐‑~]|(?:to|and)\s)\s{0,3}(?:(?:δ|𝛿)\s{0,3})?([-−]?\d{1,3}(?:\.\d{1,4})?)(?![\d.]))?(?:\s{0,3}ppm(?![A-Za-z]))?(?:\s{0,3}\(((?:[^()]|\([^()]{0,20}\)){0,80})\))?/u;
/** How long that shift is. A second number is the list's own next shift, not the range's end, after an "and" but for a multiplet's close one, "5.32 and
 *  5.35 (m, 1H)", and after a dash when it is far and no multiplet, "5.32 – 4.50 (s, 1H)"; "7.80–6.50 (m, 5H)" is a range. */
function literatureShift(text: string): number {
  const m = LITERATURE_SHIFT.exec(text);
  if (!m) return 0;
  if (m[3] === undefined) return m[0].length;
  const [a, b] = [m[1], m[3]].map((x) => Number(x.replace('−', '-'))), apart = Math.abs(a - b);
  const multiplet = /^\s{0,3}m\b/.test(m[4] ?? '');
  if (/^and/.test(m[2]) ? multiplet && apart <= 0.3 : apart <= 0.3 || multiplet || !/^\s{0,3}(?:s|d|t|q)\b/.test(m[4] ?? '')) return m[0].length;
  return m[0].indexOf(m[1]) + m[1].length;
}
/** The heading of another list, "13C NMR", "¹³C{¹H} NMR", "RMN de 13C". */
const NEXT_HEADING = /^(?:(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})\s?[A-Z][a-z]?(?:\s{0,3}\{[^{}]{0,30}\})?[\s\-‐-―−]{0,3}(?:APT[\s-]{0,3})?(?:NMR|RMN)|(?:Carbon|Proton|NMR|RMN)(?![A-Za-z]))/i;
/** An isomer's or rotamer's name just before a place: what is "reported" there is that isomer's, not the literature's. */
export const ISOMER_BEFORE = /(?:^|[^A-Za-z])(?:major|minor|(?:[a-z]{0,12}(?:isom|rotam|om))ers?)(?![A-Za-z])[^\d]{0,40}$/i;
/** The shifts with decimals of a stretch of a list, in order, its brackets read past. */
const ownShifts = (text: string): number[] => [...text.replace(/\((?:[^()]|\([^()]{0,300}\)){0,300}\)/g, ' ').matchAll(/(?:^|[^\w.])((?:[-−](?=\d))?\d{1,3}\.\d{1,3})(?![\d.])/g)].map((m) => Number(m[1].replace('−', '-')));
/** Where a list of the literature's shifts that goes on at `at` ends: at the next semicolon, the end of the sentence, a δH or δC or another list's
 *  heading, outside brackets. `measured`: the report's own shifts, where semicolons stand between them and the literature's may go on past one,
 *  "lit. 170.6; 128.5; 21.1": as long as each is close to the next of them, else it is the list's own next shift, "128.6; 128.4; lit. 128.6; 77.2".
 *  `own`: the H or C of a δH or δC the literature has before each of its shifts, "lit. δH 7.25, δH 2.11", which ends no list after a comma. */
function literatureListEnd(text: string, at: number, measured: number[] = [], own = ''): number {
  let depth = 0, k = 0;
  const goesOn = (end: number): boolean => {
    const m = ++k < measured.length ? /^;\s{0,3}([-−]?\d{1,3})(?:[.,](\d{1,3}))?(?!\d|\.\d)/.exec(text.slice(end, end + 13)) : null;
    return !!m && Math.abs(Number(`${m[1].replace('−', '-')}.${m[2] ?? 0}`) - measured[k]) <= (measured.some((x) => x > 15) ? 1 : 0.1);
  };
  for (let end = at; end < text.length; end++) {
    const ch = text[end];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') { if (!depth) return end; depth--; }
    else if (!depth && ((ch === ';' && !goesOn(end)) || ch === '\n' || (ch === '.' && /\s/.test(text[end + 1] ?? '')) || (ch === 'δ' && /^δ\s{0,3}[HC]/.test(text.slice(end, end + 6)) && !(own && text.slice(end + 1, end + 6).trimStart().startsWith(own) && /(?:,|and)\s{0,3}$/.test(text.slice(Math.max(0, end - 6), end))))
      || (/[\dcprn⁰¹²³⁴-⁹]/i.test(ch) && !/[A-Za-z\d.⁰¹²³⁴-⁹]/.test(text[end - 1] ?? '') && NEXT_HEADING.test(text.slice(end, end + 50))))) return end;
  }
  return text.length;
}
/** A literature's word with its first shift after it, "lit. δH 7.30", "lit δ = 7.30", "Lit: 7.30", "cf. lit. in CDCl3: δ 7.30",
 *  "lit. (CDCl3) 7.30", "literature 13C data (101 MHz, CDCl3) δ 170.6", "reported δ 7.30", or "lit. 7.30" with a decimal only, or a list of whole
 *  numbers, "lit. 171, 129", which may be references, or labels with their shifts in brackets, "lit. C1 (170.6)": [1] what is before it. */
const LITERATURE_FIRST = /(^|[^A-Za-z\d-])(?:(?:[Cc]f\.?\s{0,3})?(?:(?:[Ll]it|LIT)(?:\.:?|:|(?=\s))|(?:[Ll]iterature|LITERATURE)(?![A-Za-z.]):?)|[Rr]eported:?(?=\s{1,3}(?:values?:?\s{1,3}|shifts?:?\s{1,3})?(?:δ|𝛿)))\s{0,3}(?:(?:(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})\s?[A-Z][a-z]?\s{1,3})?(?:values?|data|shifts?)(?::?\s{1,3}|\s{0,3}\([^()]{1,60}\)\s{0,3}[:,]?\s{0,3}))?(?:in\s{1,3}[^\s,;:δ𝛿()]{1,20}\s{0,3}[:,]?\s{0,3}|\((?![^()]{0,20}\d\s{0,3}[Mm][Hh][Zz])[^()]{1,20}\)\s{0,3}[:,]?\s{0,3})?(?:[:,]\s{0,3})?(?:(?:δ|𝛿)\s{0,3}(?:[HC](?=[\s:=]|\d{1,3}\.\d))?\s{0,3}[:=]?\s{0,3}(?=[-−]?\d{1,3}(?!\d|\.?\d{0,3}\s{0,3}[Mm][Hh][Zz]))|(?=[-−]?\d{1,3}\.\d{1,4}(?!\d|\s{0,3}(?:[Mm][Hh][Zz]|°|%|K\b|m?g\b)))|(?=\d{1,3}(?:,\s{0,3}\d{1,3}){0,20}\s{0,3}(?:[;)\n]|\.(?!\d)|$))|(?=(?:[nist]-?|[omp]-)?[A-Z][A-Za-z\d₂₃=-]{0,8}['′″]{0,2}\s{0,3}[([]\s{0,3}[-−]?\d{1,3}\.\d{1,3}(?![\d.])))/gu;
/** A literature's shifts in square brackets or braces, "171.4 [lit. δ 171.5]", "[reported δ 7.30 (d, J = 8.1 Hz)]", "{lit. δ 171.5}". */
export const LITERATURE_SQUARE = /\[\s{0,3}(?:[Cc]f\.?\s{0,3}(?:[Ll]it|δ)|(?:[Ll]it(?:erature)?|LIT)(?![A-Za-z])|[Rr]eported\s{0,3}δ)(?:[^[\]]|\[[^[\]]{0,20}\]){0,400}\]|\{\s{0,3}(?:[Cc]f\.?\s{0,3}(?:[Ll]it|δ)|(?:[Ll]it(?:erature)?|LIT)(?![A-Za-z])|[Rr]eported\s{0,3}δ)[^{}]{0,400}\}/g;
/** The first, the last, the lowest and the highest shift of a stretch of a list, its brackets read past but for a label's own shift, "C1 (170.5)", or null: a decimal, or a number after a δ. */
function shiftsAround(text: string): { first: number; last: number; low: number; high: number } | null {
  const bare = withoutFrequencies(text.replace(/(?:^|[\s,;δ𝛿])[CH]-?(?:[12]?\d|30)[a-z'′″]{0,2}\s{0,2},(?=\s{1,3}\d)/gu, ' ; ').replace(/(?:(?:C(?:q|H[23]?)?|H)[\s-]{0,2}\d{1,2}[a-z'′″]{0,2}|(?:^|[\s,;δ𝛿])(?!NMR|ppm)[A-Za-z][A-Za-z\d=-]{0,8}(?=\s{0,3}\())\s{0,3}(?::|[–—-]\s|\(\s?(\d{1,3}\.\d{1,4})(?:[^()\d.](?:[^()]|\([^()]{0,40}\)){0,120})?\))/g, (_w, shift?: string) => `; ${shift ?? ''} `).replace(/\((?:[^()]|\([^()]{0,300}\)){0,300}\)/g, ' '));
  // ("31.0 -30.0 (m)": a range's dash after a shift and a space, no shift below zero)
  const signed = bare.replace(/(\d\s{1,3})[-−](?=\d)/g, '$1 ');
  // (a list of whole numbers alone: those that stand as its items, "194 (2C), 100, 71")
  const items = /\d\.\d/.test(bare) ? /(?:^|[^\w.])([-−]?\d{1,3}\.\d{1,4})(?!\.?\d)(?!\s{0,3}(?:°|K\b|M\b|%))|δ\s?[HC]?\s?(\d{1,3})(?![\d.])|[,;]\s{0,3}([-−]\d{1,3})(?=\s{0,3}(?:[,;]|$))/g : /(?:^|[,;:]|\s|δ\s?[HC]?)([-−]?\d{1,3})(?=\s{0,3}(?:ppm\s{0,3})?(?:[,;]|$))/g;
  // (a minus with a space or comma before it is the shift's own, "30.0, −5.0", not a range's)
  const n = [...signed.matchAll(items)].map((m) => Number((m[1] ?? m[2] ?? m[3]).replace('−', '-')));
  return n.length ? { first: n[0], last: n[n.length - 1], low: minOf(n), high: maxOf(n) } : null;
}
/**
 * A report without the literature's shifts written after its own, "7.26 (s, 1H), lit. δH 7.30, 2.10 (s, 3H)", also where its own list has no δ. A whole list goes
 * after a semicolon, a stop or a line break, and after a comma, "in agreement with the lit. δ 7.30, 2.12", when it starts at the list's first shift
 * again; one that compares the shift just before it goes alone. Those in brackets stay, and so does a list with a header of
 * its own, "as in the lit. δH (400 MHz, CDCl3) 5.30". One reader for Check NMR Data and the SI Project.
 */
export function withoutLiteratureShifts(text: string): string {
  if (!/[Ll]it|LIT|eported/.test(text)) return text;
  const heads = [...text.matchAll(/NMR|δ\s?[HC](?![a-z])/g)].map((m) => m.index);
  if (!heads.length) heads.push(text.search(/δ/));
  // (the first number after the δ from a heading on, looked for once for each heading)
  let asked = -1, found = Infinity;
  const numberAfterDelta = (at: number): number => {
    if (asked !== at) {
      const delta = /[δ𝛿]/gu, digit = /\d/g;
      delta.lastIndex = at; asked = at;
      const d = delta.exec(text);
      if (d) digit.lastIndex = d.index;
      found = (d ? digit.exec(text)?.index : undefined) ?? Infinity;
    }
    return found;
  };
  let out = '', from = 0, depth = 0, counted = 0, head = 0, firstOf = -1, ofCommas = false, opening: ReturnType<typeof shiftsAround> = null;
  for (const m of text.matchAll(LITERATURE_FIRST)) {
    const start = m.index + m[1].length;
    if (start < from) continue;
    for (; counted < start; counted++) { if (/[([{]/.test(text[counted])) depth++; else if (/[)\]}]/.test(text[counted])) depth = Math.max(0, depth - 1); }
    while (head + 1 < heads.length && heads[head + 1] < start) head++;
    const at = heads[head];
    if (depth || at < 0 || at >= start) continue;
    // (a list with decimal commas compared as with points: 5,32 is no 5 and 32)
    const commas = /^[-−]?\d{1,3},\d{1,3}(?!\d)/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 9)), points = (t: string): string => (commas ? t.replace(/(\d),(?=\d{1,3}(?!\d))/g, '$1.') : t);
    // (the list's first shift is looked for once, so many literature words are read in one pass)
    if (firstOf !== at || !opening || ofCommas !== commas) { ofCommas = commas; firstOf = at; opening = shiftsAround(points(text.slice(Math.max(at, from), Math.min(start, Math.max(at, from) + 600)))); }
    if (!opening) continue;
    const before = text.slice(Math.max(at, start - 60), start), closing = shiftsAround(points(text.slice(Math.max(at, from, start - 200), start))) ?? opening;
    const first = opening.first, last = closing.last, low = Math.min(opening.low, closing.low), high = Math.max(opening.high, closing.high);
    // ("reported δ" is the literature's only after a shift the report has given after a δ of its own, and after a comma or stop: not "referenced to 77.16
    // ppm and reported δ 170.5", nor another isomer's, "minor rotamer, reported δ 7.60")
    if (/^[Rr]eported/.test(text.slice(start, start + 8)) && (!/[,;.\n]\s{0,3}$/.test(before) || ISOMER_BEFORE.test(before) || !(numberAfterDelta(at) < start))) continue;
    const end = m.index + m[0].length, labeled = /^(?:[a-z]-?)?[A-Z]/.test(text.slice(end, end + 3)) ? /[([]\s{0,3}([-−]?\d{1,3}\.\d{1,3})/.exec(text.slice(end, end + 48)) : null, typed = labeled?.[1] ?? /[-−]?\d{1,3}(?:\.\d{1,4})?/.exec(points(text.slice(end, end + 12)))?.[0];
    if (typed === undefined) continue;
    const value = Number(typed.replace('−', '-'));
    // (it starts there again only when its next shift is still one of the list's, not one below its last: "7.30, 7.26, lit. δH 7.29, 3.70, 2.10")
    const next = /^[-−]?\d{1,3}(?:\.\d{1,4})?\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,80}\)\s{0,3})?(?:,|and\s)\s{0,3}([-−]?\d{1,3}(?:\.\d{1,4})?)(?!\d|\s?[A-Z])/.exec(points(text.slice(end, end + 110)));
    const near = Math.max(Math.max(first, last) > 15 ? 0.5 : 0.1, Math.abs(last) * 0.02), second = next ? Number(next[1].replace('−', '-')) : NaN, inside = second >= low - near && second <= high + near;
    const again = first !== last && (inside || !!labeled) && Math.abs(value - first) < Math.abs(value - last);
    // (whole numbers with no δ up to the end of the sentence, "lit. 171, 129, 22" or references, "lit. 12, 13", are none of this list's, unless
    // the first compares the shift just before, "170, lit. 171, 128")
    const bare = !labeled && !/[δ𝛿]/u.test(m[0]) && !/^[-−]?\d{1,3}\.\d/.test(text.slice(end, end + 6));
    const whole = /[;.\n]\s{0,3}$/.test(before) || again || (bare && (first % 1 !== 0 || last % 1 !== 0 || Math.abs(value - last) > Math.max(1, last * 0.02)));
    // ("128.4, lit. C2 (128.5)": the one shift, with its label)
    if (labeled && !whole) {
      const one = Math.abs(value - last) <= near ? /^[^()[\]]{1,14}[([][^()[\]]{1,60}[)\]]/.exec(text.slice(end, end + 80)) : null;
      if (one) { out += `${text.slice(from, start)} `; from = end + one[0].length; }
      continue;
    }
    // (one with a decimal comma waits for withoutLaterLiterature, after the commas are read)
    if (!whole && /^[-−]?\d{1,3},\d/.test(text.slice(end, end + 6))) continue;
    out += `${text.slice(from, start)} `;
    from = whole ? literatureListEnd(text, end, /[;]\s{0,3}$/.test(before) && first !== last && Math.abs(value - first) < Math.abs(value - last) && /\d\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,80}\)\s{0,3})?[;,]\s{0,3}[-−]?\d/.test(text.slice(at, start)) ? ownShifts(points(text.slice(Math.max(at, from), start))) : [],
      /δ\s{0,3}([HC])/.exec(m[0])?.[1]) : end + literatureShift(text.slice(end, end + 130));
  }
  return out + text.slice(from);
}
/** Literature shifts after the measured ones, "cf. lit. CDCl3: δ 7.30, 2.10", "lit. δ 171.3", up to their δ; never "CF3, δ 60.5" or "the literature. δ 1.25". */
const LATER_LITERATURE = /(?:^|[^A-Za-z\d-])(?:[Cc]f(?:\.\s{0,3}|\s{1,3})(?:[Ll]it(?:erature|\.)?(?![A-Za-z]))?|[Ll]it\.:?|[Ll]iterature(?![A-Za-z.]))\s{0,3}(?:values?\s{1,3}|data\s{1,3})?(?:in\s{1,3})?(?:\([^()]{0,60}\)|[^\s,;:δ𝛿()]{1,20})?\s{0,3}[:,]?\s{0,3}(?:δ|𝛿)(?!\s{0,3}[HC])/gu;
/** A peak list without the literature's shifts among or after its own. After a semicolon or stop, "; cf. lit. δ 7.30, 2.10", they go up to the next
 *  semicolon, the end of the sentence or a δH or δC; elsewhere, "5.30 (s, 1H), lit. δ 5.32, 2.10 (s, 3H)", only the one shift goes, or one range. Those in
 *  brackets of any kind stay. One reader for Check NMR Data and the SI Project. */
export function withoutLaterLiterature(list: string): string {
  const first = list.search(/\d/);
  if (first < 0 || !/cf|lit/i.test(list)) return list;
  let depth = 0, counted = 0, from = 0, out = '';
  const count = (to: number): void => { for (; counted < to; counted++) { if (/[([{]/.test(list[counted])) depth++; else if (/[)\]}]/.test(list[counted])) depth = Math.max(0, depth - 1); } };
  for (const m of list.matchAll(LATER_LITERATURE)) {
    if (m.index < from) continue;
    count(m.index + 1);
    if (m.index <= first || depth) continue;
    const start = m.index + (/^[A-Za-z]/.test(m[0]) ? 0 : 1);
    let end = m.index + m[0].length;
    if (/[;.\n]\s{0,3}$/.test(list.slice(Math.max(0, start - 4), start))) {
      end = literatureListEnd(list, end);
    } else end += literatureShift(list.slice(end, end + 130));
    out += list.slice(from, start);
    from = end;
  }
  return out + list.slice(from);
}
/** The largest shift of a carbon either reader takes: a Fischer carbene's is near 300 to 360. */
export const MAX_CARBON = 400;
/** A mass spectrum's note on a peak, "310 (M+)", "311.2 [M+H]+", "310 (M+, 12%)", "105 (100%)", "310 (100)". */
const MASS_NOTE = /^\s{0,3}[([]\s{0,3}(?:(?:[Ff]ound|[Cc]alcd)\b|\[?M(?:[+\-−⁺•·)\]]|\s?[+−-])|\d{1,3}\s?[%)])/;
/** Words before a number that make it no shift of the list, "LCMS: 311.2", "MW = 310.4", "λ 365.5"; a carbon's label is none, "C=Cr 340.4", "NHC
 *  280.3", nor is the "and" before the last shift. */
const OTHER_WORDS = /[A-Za-z]{2,}|[=:λ]/;
const CARBON_WORD = /C[=≡\d]|(?:^|[^A-Za-z])(?:CO?|NHC|C?[Cc]arb(?:ene|yne|onyl)|[Aa]lkylid[ey]ne)(?![A-Za-z])|^[\s,;]{0,6}(?:and|&)\s{0,3}$/;
/** An isomer's or rotamer's name right before a shift, with nothing but a colon, a label's bracket or a δ between, "minor isomer: ", "minor isomer (10%) ", "(Z)-isomer δ ". */
const ISOMER_LIST = /(?:^|[^A-Za-z])(?:major|minor|[a-z]{0,12}(?:isom|rotam|stereom|enantiom|anom|epim|conform|tautom|atrop[a-z]{0,2}om|rotom|invertom|isotopom|protom|topom)ers?)\s{0,3}(?:\((?:[EZRSAB]|cis|trans|syn|anti|endo|exo|major|minor|alpha|beta|[αβ]|[~≈]?\s?\d{1,3}(?:\.\d)?\s?%|\d{1,3}\s?[:\/]\s?\d{1,3})\)\s{0,3})?[:=,]?\s{0,3}(?:δ\s{0,3}[:=]?\s{0,3})?$/i;
/** What a number over 260 in a 13C list is: such a shift is a carbene's or a metal carbonyl's. 'end': another datum, "LCMS: 311.2", or the first
 *  of a mass spectrum's fragments, "171, 128, 21; 310 (M+), 105, 77", after a semicolon or stop, or where a list going down goes up again after
 *  it too; 'skip': no shift, as a list going up goes on below it, "14, 22, 280, 128, 170"; 'shift' otherwise. `gap` stands before it, `rest` after it; `first` and
 *  `last` are the shifts read so far, `whole` tells that it has no decimals. One reader for Check NMR Data and the SI Project. */
export function largeShift(value: number, whole: boolean, gap: string, rest: string, first: number | undefined, last: number | undefined): 'shift' | 'skip' | 'end' {
  if (value <= 260 || first === undefined || last === undefined) return 'shift';
  // (the kind of carbon glued to the shift before, "128.4Cq, 310.2", is no word of another datum)
  gap = gap.replace(/^\s{0,3}C(?:q|H[23₂₃]?)?(?=\s{0,3}[,;])/, '');
  // (an isomer's own list starts again with one, "; minor isomer 312.6 (C=Cr), 129.8")
  if (value <= MAX_CARBON && !MASS_NOTE.test(rest) && ISOMER_LIST.test(gap.slice(-60))) return 'shift';
  if (MASS_NOTE.test(rest) || (OTHER_WORDS.test(gap) && !CARBON_WORD.test(gap))) return 'end';
  if (!whole || /^\s{0,3}\(/.test(rest)) return 'shift';
  const m = /^\s{0,3},\s{0,3}(\d{1,3})(?![\d.])/.exec(rest), next = m ? Number(m[1]) : null;
  // (after a number too large for a shift, "60.5, 1234, 310, 105", too)
  if (value > MAX_CARBON && next !== null && next > 260) return 'end';
  if (value < 1000 && last <= first && /[;.]\s{0,3}$/.test(gap) && (next !== null || !rest.replace(/^\.\s{0,3}$/, '').trim())) return 'end';
  if (next === null) return last < first && value > first ? 'skip' : 'shift';
  if (value < 1000 && last < first && next > last + 20) return 'end';
  return last > first && value > last && next < value ? 'skip' : 'shift';
}
/** The start of a peak's details in brackets (after its "("): a count with its nucleus, a multiplicity (also
 *  spelled out, "quint", "doublet of doublets") or a J, "1H", "s, 3H", "br d", "J = 8"; never a solvent, a temperature or a name, "d6-DMSO",
 *  "298 K", "p-tolyl". */
export const PEAK_DETAILS_START = /^\s{0,3}(?:(?!(?:2\d|3\d)\s{1,3}C\s{0,3}[,;)])\d{1,3}\s{0,3}(?:H(?![A-Za-z\d])|C(?![a-zF])|[FPBNDS](?![A-Za-z\d]))|(?:(?:br|app)\.?\s{0,3}|(?:broad|apparent)\s{1,3})?(?:(?![a-z][\d₀-₉]{1,2}[-‐]|[a-z][-‐](?!like)|[dm]\.\s?[rp])[sdtqpmh]{1,6}|quin|pent|(?:[Qq]uint|[Ss]ext|[Ss]ept|[Hh]ept|[Oo]ct|[Nn]on)(?:et)?|(?:[Ss]ingl|[Dd]oubl|[Tt]ripl|[Qq]uart|[Pp]ent|[Hh]ext|[Mm]ultipl)ets?)(?![A-Za-z])|br\.?(?=\s{0,3}[,;)])|J(?![a-z]))/;
/** A bracket that holds only the label of the atom a shift is of: "C=O)", "CH3)", "Cq)", "C-2)", "ArH)", "OCH3)", "CO2Me)", "Ph)", or one with a word after it, "C=O, ester)"; not "C2)", which may name anything. */
export const ATOM_LABEL = /^\s{0,3}(?:(?:Ar-?|[ONS])?C(?:=[ONSC]|H[23]?|q|O|N|F3|-\d{1,2}['′]?|O[2₂]?(?:H|Me|Et|R|Bn|t-?Bu)|OO(?:H|Me|Et|R)|ON(?:H[2₂]?|R[2₂]?)|HO)?|Ar(?:-?[CH])?|Ph|[ON]H2?)\s{0,3}(?:,\s{0,3}[a-z][a-z ]{2,20})?\)/;
/** A note in brackets with a temperature or a time in it, "1H, 298 K", "t, 2 h". */
const CONDITION_NOTE = /\d\s{0,3}(?:K|°\s?C|h|min)\s{0,3}(?:$|[,;])/;
/** Where a heading ends: a δ, or a decimal that is no frequency, temperature, concentration, amount or time. */
const HEADING_END = /δ|\d[.,]\d+(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))/;

/**
 * The text with a note on which compound a report is of, "of 3 (major isomer)", "for compound 3 (major)", "compound 3 (major)", taken out,
 * where it stands before the first δ or decimal shift (a note of letters in its brackets only, so a peak's details
 * are never one), its place left as a space: the number in it is no shift. Every part is bounded, so a long text is
 * read in one pass. One reader for Check NMR Data and the SI Project checks. Outside review of PR #1244.
 */
export function withoutHeadingNote(text: string): string {
  // (a decimal that is no shift, a temperature, concentration, amount or time, "25.0 °C", "0.1 M", is no end of it either)
  const end = text.search(HEADING_END);
  const head = end < 0 ? text : text.slice(0, end);
  // (its note is letters, "(major isomer)", or anything that is no peak's details: "(R = 4-MeOC6H4)", "(CDCl3)", "(2 rotamers)", "(major
  // isomer, 60%)"; not "7 (s, 1H)", a peak of a list with no δ)
  return head.replace(/\b(?:(?:of|for)\s{1,3}(?:(?:compound|product|spectrum|sample|isomer|mixture)\s{1,3}){0,2}|(?:compound|cmpd|product|sample|isomer|entry)\s{1,3})[A-Za-z]{0,2}\d{1,3}[a-z]?\s{0,3}\(([^()]{1,60})\)/gi,
    // (with no "of" before it, "major isomer 7 (ArH, 2H)" is a peak: its brackets hold a count of H)
    // (and a note with a temperature or a time in it, "of 3 (1H, 298 K)", "of 3 (t, 2 h)", is none of a peak's)
    (g: string, note: string) => (!/^(?:of|for)\s/i.test(g) && /[,;]\s{0,3}\d{1,3}\s{0,3}H\s{0,3}(?:$|[,;])/.test(note) ? g : (/^(?:of|for)\s/i.test(g) && CONDITION_NOTE.test(note)) || (/^(?:of|for)\s/i.test(g) && /^[A-Za-z][A-Za-z ,;+/=-]*$/.test(note)) || !PEAK_DETAILS_START.test(note) ? ' ' : g))
    // (nor is a compound's number with only a temperature after it, "3 (298 K) 7.26 (s, 1H)", a peak: no comma follows it)
    .replace(/((?:^|[\s,)])\s{0,3})\d{1,3}[a-z]?\s{0,3}\(\s{0,3}\d{2,3}(?:\.\d{1,2})?\s{0,3}(?:K|°\s?C)\s{0,3}\)(?=[\s:]{1,4}$)/, '$1') + (end < 0 ? '' : text.slice(end));
}

/** A report's header, "(400 MHz, CDCl3)" or "(CDCl3, 400MHz)", with one level of brackets inside it ("(400 MHz, (CD3)2SO)"): [1] the text before the frequency, [2] the frequency as written, [3] the text after it. One reader for Check NMR Data and the SI Project checks.
 *  (the text before the frequency ends in no digit or point, so "(12345 MHz)" is no 2345 MHz header) */
export const HEADER = /\(((?:(?:[^()]|\([^()]{0,300}\)){0,300}?(?:[^()\d.]|\([^()]{0,300}\)))??)(\d{2,4}(?:[.,]\d{1,6})?)\s{0,3}(?!mHz)[Mm][Hh][Zz](?![a-z])((?:[^()]|\([^()]{0,300}\)){0,300})\)/;
// (the same, to find every header in one pass: written out as a literal, never built from text)
const HEADER_ALL = /\(((?:(?:[^()]|\([^()]{0,300}\)){0,300}?(?:[^()\d.]|\([^()]{0,300}\)))??)(\d{2,4}(?:[.,]\d{1,6})?)\s{0,3}(?!mHz)[Mm][Hh][Zz](?![a-z])((?:[^()]|\([^()]{0,300}\)){0,300})\)/g;

/** A shift-like token, which ends the preamble of a report where no δ or colon does, read where it starts (sticky):
 *  a decimal number that is no frequency, coupling, temperature, concentration, amount or time ("7.26", "170,5", not
 *  "400.1 MHz", "25.0 °C", "0.1 M"), or a whole number with a peak's details in brackets after it ("2 (s, 3H)", "128
 *  (2C)", "7 (d, J = 8 Hz)"; WHOLE_BRACKET; not a compound's number, "3 (major isomer)", and never a bracket that holds a frequency,
 *  "3 (400 MHz, CDCl3)"; nor a name's locants, "1,2-dioxane", "1,2,3-trichloropropane", primed or long ones too, "2,2'-bipyridine",
 *  "1,4,7,10,13,16-hexaoxacyclooctadecane"; outside review of PR #1315). Every gap is bounded. */
const SHIFT_TOKEN = /[-−]?(?:\d{1,5}[.,]\d{1,6}(?!\d)(?![\d,'′]{0,40}[-‐][A-Za-z])(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z]))))/y;
/** A whole number and its bracket's "(", but for one that holds a frequency (sticky): a shift where a peak's details follow. */
const WHOLE_BRACKET = /[-−]?\d{1,5}\s{0,3}\((?!\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}[Mm][Hh][Zz])/y;
/** Whether a shift that ends the preamble starts at the place: SHIFT_TOKEN, or a whole number with a peak's details (PEAK_DETAILS_START). */
function shiftAt(text: string, at: number): boolean {
  SHIFT_TOKEN.lastIndex = at;
  if (SHIFT_TOKEN.test(text)) return true;
  WHOLE_BRACKET.lastIndex = at;
  if (!WHOLE_BRACKET.test(text)) return false;
  const details = text.slice(WHOLE_BRACKET.lastIndex, WHOLE_BRACKET.lastIndex + 40);
  // (a compound's number, "of 3 (Ph)", also with a note that holds a temperature or a time, "of 3 (1H, 298 K)", is none)
  const compound = /\b(?:of|for)\s{1,3}$/i.test(text.slice(Math.max(0, at - 8), at));
  if (PEAK_DETAILS_START.test(details)) return !(compound && CONDITION_NOTE.test(details.split(')')[0]));
  // (or only its atom's label, with another shift after it: "170 (C=O), 128 (2C)", never "3 (CH3)" alone, nor "3 (Ph), 400 MHz", nor
  // a small number before a decimal, "12 (Ph), 170.5", a compound's)
  const label = ATOM_LABEL.exec(details);
  const next = label && !compound ? /^\s{0,3}[,;]\s{0,3}[-−]?\d{1,3}(?!\d|(?:\.\d{1,4})?\s{0,3}[Mm][Hh][Zz])(\.\d)?/.exec(details.slice(label[0].length)) : null;
  return !!next && (!next[1] || /^1\d\d(?!\d)|^2\d\d(?!\d)/.test(text.slice(at, at + 4)));
}
/** A decimal with a count of H in its brackets, "7.26 (ArH, 2H)": a peak, also after "major isomer". */
const COUNTED_DECIMAL = /^\d{1,3}\.\d{1,3}\s{0,3}\((?:[^()]{0,40}[,;])?\s{0,3}\d{1,3}\s{0,3}H\s{0,3}[,;)]/;
/** A frequency at the place (sticky): "400 MHz", "100,6 MHz". */
const FREQUENCY_AT = /\d{1,5}(?:[.,]\d{1,6})?\s{0,3}(?!mHz)[Mm][Hh][Zz]/y;
/** A heading written the Romance way, "NMR 13C", "RMN de ¹³C {1H}", "Carbon-13 NMR" or with RMN for NMR, "13C RMN", as "13C{1H} NMR". One reader for Check NMR Data and
 *  the SI Project (its mass number in plain or raised digits). */
export function plainHeading(text: string): string {
  if (!/RMN|NMR/.test(text)) return text;
  let out = text.replace(/\bRMN\b/g, 'NMR');
  // (first whether there is one at all: a search that starts with what stands before it tries every place, and most texts have none)
  if (/[Cn]-13/.test(out)) out = out.replace(/(^|[^\w-])(?:[Cc]arbon|C)-13(?=\s{0,3}(?:\{[^{}]{0,30}\}\s{0,3})?[-‐-―]?\s{0,3}NMR)/g, (_w, pre: string) => `${pre}13C`);
  if (/NMR[\s\-‐-―−]{1,3}(?:d[eo]\s{1,3})?[\d⁰¹²³⁴-⁹]/.test(out)) out = out.replace(/(^|[^\w}\s\-‐-―−]\s{0,3}|\n\s{0,3})NMR[\s\-‐-―−]{1,3}(?:d[eo]\s{1,3})?((?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})[A-Z][a-z]?)(?![A-Za-z\d])(?:\s{0,2}(\{[^{}]{0,30}\}))?(?![\s\-‐-―−]{0,3}NMR)/g, (_w, pre: string, nucleus: string, dec?: string) => `${pre}${nucleus}${dec ?? ''} NMR`);
  return out;
}

/** Two bare numbers with a comma or semicolon between: the start of a peak list with no δ, "170, 128, 21"; not a name's locants, "1,2-dioxane", "2,2,2-trifluoroethanol", "2,2'-bipyridine". */
const BARE_RUN = /\d{1,5}\s{0,3}[,;]\s{0,3}[-−]?\d{1,5}(?![\d.])(?!\s{0,3}[Mm][Hh][Zz])(?![\d,'′]{0,40}[-‐][A-Za-z])/y;
/** Whether a text ends with a solvent, "CDCl3/CD3OD", "CDCl3 / TFA-d", what stands before a ratio or its colon; no word or number of its own kind
 *  does, "compound", "major", "C-1". */
function endsInSolvent(text: string): boolean {
  const word = /(?:^|[\s,;(/+])([^\s,;()/+]{2,24})\s{0,3}:?\s{0,3}$/.exec(text.slice(-40))?.[1].replace(/:$/, '');
  return !!word && (endsInDeuterated(word) || !!findSolvent(word) || /^(?:CHCl3|CH2Cl2|CH3CN|CH3OH|TFA|H2O)$/.test(word));
}
/** The first number of a ratio and its sign, "9:", "9 / ", just before its last number: [1] what is before the ratio. */
const RATIO_PART = /^(.*[^\w.])\d{1,3}\s{0,3}[:/]\s{0,3}$/s;
/** Whether the number at `at` is the last of a solvents' ratio, "CDCl3/CD3OD 9:1"; never a shift after a label, "compound 3: 171". */
function endsRatio(text: string, at: number): boolean {
  const m = RATIO_PART.exec(text.slice(Math.max(0, at - 60), at));
  return !!m && endsInSolvent(m[1]);
}
/** Whether the colon at `at` is a solvents' ratio's with a space on each side, "CDCl3/CD3OD 9 : 1", or stands before their ratio, "CDCl3/CD3OD: 9:1". */
function ratioColon(text: string, at: number): boolean {
  const after = text.slice(at + 1, at + 14), before = text.slice(Math.max(0, at - 60), at);
  if (/^\s{0,2}\d{1,2}\s{0,2}[:/]\s{0,2}\d{1,2}(?!\w|[.,]\d)/.test(after)) return endsInSolvent(before);
  const m = /^\s\d{1,2}(?!\w|[.,]\d)/.test(after) ? /^(.*[^\w.:])\d{1,2}\s$/s.exec(before) : null;
  return !!m && endsInSolvent(m[1]);
}
/** A bracket that holds one decimal only, a shift written as a label's detail, "C1 (170.5)", "C1 (170.5 ppm, C=O)"; with its group and no "ppm", "C1
 *  (170.5, C=O)" ([1]), only after a label (LABEL_JUST_BEFORE). */
const BRACKETED_DECIMAL = /\(\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}(?:\s?[-‒–—−]\s?\d{1,3}[.,]\d{1,3})?\s{0,3}(?:ppm\s{0,3}(?:,(?:[^()]|\([^()]{0,40}\)){1,120})?|(,(?:[^()]|\([^()]{0,40}\)){1,120}))?\)/y;
/** A carbon's or hydrogen's label at the end of a text, "C1 ", "Cq-4"; not a compound's code, "A1 (25.0, TFA salt)". */
export const LABEL_JUST_BEFORE = /(?:^|[^A-Za-z\d])(?:C(?:q|H[23]?)?|H)-?\d{1,3}[a-z'′″]{0,3}\s{0,3}$/;
/** A whole number with a bracket after it that holds no frequency: "170 (C=O)", "7 (ArH)", or a compound's number, "3 (major isomer)". */
const WEAK_TOKEN = /\d{1,5}\s{0,3}\((?!\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}[Mm][Hh][Zz])/y;
/** The end of a sentence: a full stop with a capital letter, a bracket or the end of the text after it. */
const SENTENCE_END = /\.(?:\s{1,3}[A-Z[]|\s{0,3}$)/y;
/** A short word whose full stop ends no sentence: "cf. Lit.", "approx. 5", "Fig. S3" (read on the few characters before
 *  the stop), or a reference word, "ref. TMS", "int. std." (REFERENCE_WORDS). */
const ABBREVIATION = /(?:^|[^A-Za-z])(?:refs|cf|lit|ca|approx|vs|e\.g|i\.e|fig|figs|no|nos|resp|al|temp|conc|soln|sat|aq|equiv|calcd|obsd)$/i;
/** The words that make what follows them in a part of a header a reference, a lock or a standard, not the sample's
 *  solvent: "ref. TMS", "external reference CDCl3", "int. std. C6D6", "locked on CDCl3", "CDCl3 capillary". One list for
 *  the preamble's full stops (ABBREVIATION), the solvent readers (known-peaks.ts) and the SI Project's written solvent. */
const REFERENCE_WORDS: ReadonlySet<string> = new Set(['ref', 'reference', 'references', 'referenced', 'referencing', 'internal', 'external', 'int', 'ext', 'std', 'standard', 'lock', 'locked', 'capillary']);
/** The words that name a reference kept outside the sample, in a capillary, by its lock or as an external reference: what
 *  follows them is never the sample's solvent, even in a report's later text ("external reference (TMS, CDCl3)", "CDCl3
 *  capillary", "locked on CDCl3"); after "internal standard" or "referenced to" it may be ("TMS as internal standard in
 *  CDCl3", "referenced to TMS in CDCl3"). */
const OUTSIDE_REFERENCE_WORDS: ReadonlySet<string> = new Set(['external', 'ext', 'lock', 'locked', 'capillary']);
/** The words that link a reference's solvent to "capillary" a few words after it: "CDCl3 in capillary", "CDCl3 in a
 *  flame-sealed capillary", "CDCl3 inside an NMR capillary", "C6D6 as capillary". */
const CAPILLARY_LINK: ReadonlySet<string> = new Set(['in', 'as', 'inside', 'within']);
/** A reference compound or solvent named without digits, as the word before "capillary" (with its opening bracket),
 *  any case: "TMS", "(TMS", "Tms", "DSS", "TSP", "TMSP", "HMDSO", "HMDS", "TMSS", "tetramethylsilane",
 *  "hexamethyldisiloxane", "ferrocene", or a solvent, "DMSO", "THF", "benzene", "DCM", "EtOH": the capillary holds it,
 *  so the walk back stops there ("acetone-d6 with HMDSO capillary", "acetone-d6 in a THF capillary" leave acetone-d6). A list, never any
 *  word in capitals: a capillary's material or make, "PTFE", "FEP", "Wilmad", is walked over (outside review of PR
 *  #1290). */
const REFERENCE_COMPOUND = /^[([]?(?:TMS|DSS|TSP|TMSP|HMDSO|HMDS|TMSS|tetramethylsilane|hexamethyldisiloxane|hexamethyldisilane|ferrocene|DMSO|THF|DMF|acetone|chloroform|benzene|toluene|methanol|MeOH|ethanol|EtOH|acetonitrile|MeCN|dioxane|pyridine|water|DCM|dichloromethane|EtOAc)$/i;
/** A reference compound only, never a solvent (of REFERENCE_COMPOUND), with its deuteration or not: what is written
 *  before "ref." in "(TMS ref.)" or "(TSP-d4 ref.)" (outside review of PR #1315). */
const REFERENCE_STANDARD = /^[([]?(?:TMS|DSS|TSP|TMSP|HMDSO|HMDS|TMSS|tetramethylsilane|hexamethyldisiloxane|hexamethyldisilane|ferrocene)(?:-d\d{1,2})?$/i;
/** Where a part of a header turns to a reference (REFERENCE_WORDS, or only OUTSIDE_REFERENCE_WORDS with `outside`): the
 *  place of the first such word, or, for "capillary", of the solvent before it ("CDCl3 capillary", "CDCl3 (capillary)",
 *  "CDCl3 / capillary"): the word before it, or, when a linking word stands in the few words before it, the word before
 *  that ("CDCl3 in a sealed capillary", CAPILLARY_LINK), but never past a formula with digits ("acetone with CDCl3
 *  capillary" is cut at CDCl3); -1 when none. Spaces, brackets and signs between the words are passed over, so the cut is
 *  never after the solvent. The text before "capillary" is walked back at most six words, so a long run of letters and
 *  digits is read in linear time (outside review of PR #1282). */
export function referenceAt(part: string, outside = false): number {
  const words = outside ? OUTSIDE_REFERENCE_WORDS : REFERENCE_WORDS;
  for (const w of part.matchAll(/[A-Za-z]+/g)) {
    const word = w[0].toLowerCase();
    if (!words.has(word)) continue;
    if (word !== 'capillary') return w.index;
    // (the words before it, nearest first, up to six)
    const before: { start: number; word: string }[] = [];
    let at = w.index;
    // bounded: at most six words, each a step back that is never empty (else the walk stops)
    while (before.length < 6) {
      let end = at;
      while (end > 0 && /[\s(\[/:=]/.test(part[end - 1])) end--;
      let start = end;
      while (start > 0 && /[\w\[\]()-]/.test(part[start - 1])) start--;
      if (start === end) break;
      before.push({ start, word: part.slice(start, end) });
      at = start;
    }
    if (!before.length) return w.index;
    for (let k = 0; k < before.length; k++) {
      // (a formula with digits is the reference's solvent itself: "CDCl3 sealed capillary"; a reference compound named
      // without digits is the capillary's too, and the walk stops there: "CDCl3 with TMS capillary", "DMSO-d6 (TMS
      // capillary)" leave the sample's solvent; outside review of PR #1290)
      if (/\d/.test(before[k].word) || REFERENCE_COMPOUND.test(before[k].word)) return before[k].start;
      if (CAPILLARY_LINK.has(before[k].word.toLowerCase())) return (before[k + 1] ?? before[k]).start;
      // ("with" or "using" joins the capillary to the sample: what is before it is the sample's, "water with a PTFE
      // capillary of D2O"; outside review of PR #1315)
      // (straight before "capillary" too, "CDCl3 with capillary of D3PO4")
      if (/^(?:with|using)$/i.test(before[k].word)) return before[k].start;
    }
    return before[0].start;
  }
  return -1;
}
/** A part of a header up to where it turns to a reference: "CHCl3 + D2O ref. TMS" → "CHCl3 + D2O", "external reference
 *  CDCl3" → "" (`outside`: only at a reference kept outside the sample, referenceAt). The spaces, brackets, signs and
 *  linking or filler words left before the cut are trimmed by a walk back ("CDCl3 in a" → "CDCl3"), so a long run of them
 *  is read in linear time (outside review of PR #1282).
 *  A cut inside brackets the part opens keeps what each bracket holds before the reference, part by part, and closes it
 *  again: "sample (CDCl3, TMS ref.)" → "sample (CDCl3)", "sample (CHCl3 ref. TMS)" → "sample (CHCl3)"; a bracket left
 *  holding nothing, or only the reference compound, goes: "acetone-d6 (TMS ref.)" → "acetone-d6"; a bracket around the
 *  whole part goes, at any depth: "((CDCl3 ref. TMS))" → "CDCl3", "(acetone-d6 (TMS ref.))" → "acetone-d6" (outside
 *  review of PR #1290). In one pass over the part and one over its open brackets. */
export function withoutReference(part: string, outside = false): string {
  const at = referenceAt(part, outside);
  if (at < 0) return part;
  // (the brackets still open at the cut, outermost first, and, for the text at each depth, where its last part starts:
  // after its last comma or semicolon at that depth)
  const opens: number[] = [];
  const partStart: number[] = [0];
  for (let i = 0; i < at; i++) {
    const ch = part[i];
    if (OPENS(ch)) { opens.push(i); partStart.push(i + 1); }
    else if (CLOSES(ch)) { if (opens.length) { opens.pop(); partStart.pop(); } }
    else if (ch === ',' || ch === ';') partStart[partStart.length - 1] = i + 1;
  }
  // (depth k is the text from the start of the part or after bracket k − 1, to bracket k or the cut: the parts before its
  // last part, and its last part, which runs on into bracket k)
  const depth = opens.length;
  const from = (k: number) => (k === 0 ? 0 : opens[k - 1] + 1);
  const to = (k: number) => (k === depth ? at : opens[k]);
  const blank = (lo: number, hi: number) => { for (let i = lo; i < hi; i++) if (!/\s/.test(part[i])) return false; return true; };
  // (the last part at the cut's own depth, as kept: up to the cut, trimmed, and none when it is only the reference
  // compound, "TMS" of "(TMS ref.)")
  const lastKept = (k: number): number => {
    const end = trimmedEnd(part, partStart[k], to(k));
    return REFERENCE_STANDARD.test(part.slice(partStart[k], end).trim()) ? partStart[k] : end;
  };
  // (from the innermost depth out: whether what a depth keeps is empty, and so how its bracket is written)
  const keeps: boolean[] = new Array(depth + 1).fill(false);
  const mode: ('plain' | 'wrap' | 'unwrap')[] = new Array(depth + 1).fill('plain');
  for (let k = depth; k >= 0; k--) {
    const inner = k < depth && keeps[k + 1];
    let last: boolean;
    // (unwrapped only when the bracket is all of its depth's text, never one after a comma, "CDCl3, [0.03% TMS ref.]";
    // outside review of PR #1315)
    if (k < depth && blank(from(k), to(k))) { mode[k] = 'unwrap'; last = inner; }
    else if (inner) { mode[k] = 'wrap'; last = true; }
    else { mode[k] = 'plain'; last = lastKept(k) > partStart[k]; }
    keeps[k] = last || !blank(from(k), partStart[k]);
  }
  // (then written from the outermost depth in, with the closing brackets after)
  let out = '', close = '';
  for (let k = 0; k <= depth; k++) {
    const last = mode[k] === 'plain' ? lastKept(k) > partStart[k] : k < depth && keeps[k + 1];
    if (!last) { out += part.slice(from(k), trimmedEnd(part, from(k), partStart[k])); break; }
    out += part.slice(from(k), partStart[k]);
    if (mode[k] === 'plain') { out += part.slice(partStart[k], lastKept(k)); break; }
    if (mode[k] === 'wrap') {
      out += part.slice(partStart[k], opens[k] + 1);
      close = (part[opens[k]] === '[' ? ']' : ')') + close;
    }
  }
  // (a whole-part bracket's spaces after its "(" taken off the front)
  let lo = 0;
  while (lo < out.length && /\s/.test(out[lo])) lo++;
  return out.slice(lo) + close;
}
/** Where a stretch of a part ends once the spaces, brackets, signs and linking or filler words at its end are taken off:
 *  "acetone with" → "acetone", "CDCl3 in a sealed" → "CDCl3", "CHCl3 + " → "CHCl3"; and a compound named as the
 *  reference with "as" before the cut, "C6D5CD3 as" (of "C6D5CD3 as internal standard"), with it: every word of its name
 *  and its bracket, "dimethyl sulfone as", "C6D6 (0.05%) as", back to a sign, "CDCl3+TMS as", or a linking word,
 *  "CDCl3 with TMS as" (outside review of PR #1315). Never before `lo`. Each step takes off one word, bracket or run of
 *  signs, so the walk is linear (outside review of PR #1290). */
function trimmedEnd(part: string, lo: number, end: number): number {
  // bounded: each turn takes a word off the end, so at most one turn for every few characters of the stretch
  for (;;) {
    while (end > lo && /[\s(\[,;:+&/]/.test(part[end - 1])) end--;
    const link = /(?:^|[^A-Za-z-])(with|in|using|and|a|an|the|as|inside|within|containing|sealed|flame-sealed|coaxial|insert|relative|to|vs\.?|versus|against|at)$/i.exec(part.slice(Math.max(lo, end - 14), end));
    if (!link) break;
    end -= link[1].length;
    if (link[1].toLowerCase() === 'as') end = referenceNameStart(part, lo, end);
  }
  return Math.max(lo, end);
}
/** A word between a standard's name and "as" that is no part of the name: "C6D6 used as external standard", "CDCl3 signal as". */
const BEFORE_AS = /^(?:used|added|sealed|solution|employed|serving|served|acting|taken|chosen|set|inserted?|solvent|residual|peaks?|signals?|resonances?)$/i;
/** Where the name of the compound that ends at `end` (before "as internal standard") starts: walked back over its
 *  words and closed brackets, "dimethyl sulfone", "C6D6 (0.05%)", to a sign, an open bracket or a linking word ("CDCl3
 *  relative to TMS as"), or to a deuterated solvent that is not the name's own last word, the sample's, "CDCl3 TMS as",
 *  never before `lo`. Each step takes off one word or one bracket, so the walk is linear. */
function referenceNameStart(part: string, lo: number, end: number): number {
  // (words: how many whole words of the name were taken; glued: the last one goes on in a bracket, "(CD3)" of "(CD3)2CO")
  let words = 0, glued = false;
  // bounded: every turn moves `end` back by one word or bracket at least, or stops
  for (;;) {
    let at = end;
    while (at > lo && /\s/.test(part[at - 1])) at--;
    if (at <= lo) return lo;
    // (the name's own last word is taken whatever it is: "C6D6 as internal standard")
    if (words && endsInDeuterated(part.slice(Math.max(lo, at - 40), at))) return end;
    if (CLOSES(part[at - 1])) {
      // (a closed bracket of the name, "(0.05%)", back to its own open bracket)
      let depth = 0, i = at - 1;
      for (; i >= lo; i--) { if (CLOSES(part[i])) depth++; else if (OPENS(part[i]) && --depth === 0) break; }
      if (i < lo) return end;
      end = i;
      if (glued) { words++; glued = false; }
      continue;
    }
    let start = at;
    while (start > lo && !/[\s,;+&/()[\]]/.test(part[start - 1])) start--;
    if (start === at || /^(?:with|in|using|and|containing|plus|of|relative|to|vs\.?|versus|against|at)$/i.test(part.slice(start, at))) return end;
    // (a word of BEFORE_AS after the name is none of its words, so the name after it is still taken whole: "THF, C6D6 used as")
    const filler: boolean = !words && !glued && BEFORE_AS.test(part.slice(start, at));
    end = start;
    glued = !filler && CLOSES(part[start - 1] ?? '');
    if (!glued && !filler) words++;
  }
}
const OPENS = (ch: string) => ch === '(' || ch === '[';
const CLOSES = (ch: string) => ch === ')' || ch === ']';
const NO_UNCLOSED: ReadonlySet<number> = new Set<number>();
/** The places of the brackets that no close matches, "(" only, or "(" and "[" too (`square`): no brackets. The shared
 *  empty set when there are none, so a cached reading holds no set of its own. In one pass. */
function unclosedOpens(text: string, square: boolean): ReadonlySet<number> {
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || (square && ch === '[')) open.push(i);
    else if (ch === ')' || (square && ch === ']')) open.pop();
  }
  return open.length ? new Set(open) : NO_UNCLOSED;
}
/** Whether a line break at `at` ends a part: only after a frequency or a temperature, "1H NMR, 400 MHz" then "CDCl3"; a
 *  name or formula broken over two lines, "DMSO-" then "d6", "dimethyl" then "sulfoxide-d6", "CDCl3/" then "CD3OD", or a
 *  word that goes on, "CDCl3" then "capillary", is one part (rule-6 review of batch 1446). */
const breakEndsPart = (text: string, at: number): boolean =>
  (text[at] === '\n' || (text[at] === '\r' && text[at + 1] !== '\n') || text[at] === '\u2028' || text[at] === '\u2029') && /\d\s{0,3}(?:[kMG]?[Hh][Zz]|[°º˚℃]\s{0,2}C?|K)[ \t\r]*$/.test(text.slice(Math.max(0, at - 24), at));
/** The parts of a header, split at its commas and semicolons outside round or square brackets, and at a line break after a
 *  frequency or temperature (breakEndsPart): "acetone, external
 *  reference (TMS, CDCl3)" is two parts, not three, so a reference's bracket stays with its reference word. A bracket that
 *  is never closed is no bracket. In one pass (outside review of PR #1282). */
export function headerParts(text: string): string[] {
  const unclosed = unclosedOpens(text, true);
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (OPENS(ch) && !unclosed.has(i)) depth++;
    else if (CLOSES(ch)) depth = Math.max(0, depth - 1);
    else if ((ch === ',' || ch === ';' || breakEndsPart(text, i)) && depth === 0) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out;
}
/** A header's text with each part (headerParts) read only up to where it turns to a reference (withoutReference;
 *  `outside`: only a reference kept outside the sample), the parts joined by commas: "CDCl3 capillary" and "external
 *  reference (TMS, CDCl3)" name no solvent of the sample. */
export const withoutReferences = (text: string, outside = false): string => headerParts(text).map((x) => withoutReference(x, outside)).join(', ');
/** A report's text with each reference kept outside the sample (OUTSIDE_REFERENCE_WORDS: "CDCl3 capillary", "external
 *  lock", "external reference (TMS, CDCl3)") taken out from where it starts (referenceAt) only to the end of its own
 *  bracket, part or sentence: what follows, "… in DMSO-d6", is still read, and a peak's bracket it stands in stays closed
 *  ("4.79 (br s, D2O exchange, external lock)"). At most 40 references are taken out; past them the rest of the text is
 *  dropped (outside review of PR #1290). */
export function withoutOutsideReferences(text: string): string {
  let out = '', rest = text;
  for (let n = 0; n < 40; n++) {
    const at = referenceAt(rest, true);
    if (at < 0) return out + rest;
    // (the cut ends at the close of the bracket it starts in (kept), or at a comma, semicolon, line break or sentence's
    // end outside the brackets it opens after it)
    let depth = 0, stop = rest.length;
    for (let i = at; i < rest.length; i++) {
      const ch = rest[i];
      if (OPENS(ch)) depth++;
      else if (CLOSES(ch)) { if (depth === 0) { stop = i; break; } depth--; }
      else if (depth === 0 && (ch === ',' || ch === ';' || ch === '\n' || (ch === '.' && /^\.(?:\s|$)/.test(rest.slice(i, i + 2)) && i > at && !REFERENCE_WORDS.has(/[A-Za-z]{0,12}$/.exec(rest.slice(Math.max(0, i - 12), i))![0].toLowerCase())))) { stop = i; break; }
    }
    out += rest.slice(0, at) + ' ';
    rest = rest.slice(stop);
  }
  return out;
}
/** Whether one of the reference words (REFERENCE_WORDS) stands in the text. */
const holdsReferenceWord = (text: string): boolean => {
  for (const w of text.matchAll(/[A-Za-z]+/g)) if (REFERENCE_WORDS.has(w[0].toLowerCase())) return true;
  return false;
};
/** Whether the bracket that opens at `at` belongs to a reference: a reference word stands before it in its part, after
 *  the last comma, semicolon or bracket ("external reference (TMS, CDCl3)", "ref. [TMS, CDCl3]"); at most 80 characters back. */
export function bracketOfReference(text: string, at: number): boolean {
  const lead = text.slice(Math.max(0, at - 80), at);
  let from = lead.length;
  while (from > 0 && !/[,;()[\]]/.test(lead[from - 1])) from--;
  return holdsReferenceWord(lead.slice(from));
}
/** The parts of a report's preamble, its brackets opened: split at commas, semicolons and a line break after a frequency or
 *  temperature (breakEndsPart), and each bracket's contents
 *  parts of their own, at any depth ("((CD3)2CO, 25 °C)" is "(CD3)2CO" and "25 °C"; "(CDCl3 (0.03% TMS), 298 K)" is
 *  "CDCl3", "0.03% TMS" and "298 K"). A bracket stays whole in its part when a letter, digit or hyphen follows it, a
 *  formula's "(CD3)2SO" or "[D6]-acetone", when it holds a reference word after a word of its part, "CDCl3
 *  (capillary)", or when a reference word stands before it in its part, "external reference (TMS, CDCl3)", so its
 *  solvent stays the reference's. A bracket that is never closed is no bracket. In one pass, at any depth (outside review of PR
 *  #1282). */
export function preambleParts(text: string): string[] {
  const partner = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (OPENS(text[i])) open.push(i);
    else if (CLOSES(text[i]) && open.length) partner.set(open.pop()!, i);
  }
  // (how many reference words start before each place, so whether a bracket holds one is a subtraction: "CDCl3
  // (capillary)", "CDCl3 [capillary]"; a word never runs over a bracket, so one that starts inside it ends there)
  const refs = new Int32Array(text.length + 1);
  for (const w of text.matchAll(/[A-Za-z]+/g)) if (REFERENCE_WORDS.has(w[0].toLowerCase())) refs[w.index + 1]++;
  for (let i = 1; i <= text.length; i++) refs[i] += refs[i - 1];
  const out: string[] = [];
  // (`written`: the part has text before this place, so a bracket here follows a word of it)
  let from = 0, checked = 0, reference = false, written = false;
  const cut = (at: number) => { out.push(text.slice(from, at)); from = at + 1; checked = from; reference = false; written = false; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ',' || ch === ';' || breakEndsPart(text, i) || CLOSES(ch)) { cut(i); continue; }
    const close = OPENS(ch) ? partner.get(i) : undefined;
    if (close === undefined) { if (!/\s/.test(ch)) written = true; continue; }
    // (each stretch of the part is looked at for a reference word once)
    if (!reference && refs[i] - refs[checked] > 0) reference = true;
    checked = i;
    // (kept whole too when it holds a reference word after a word of its part, "CDCl3 (capillary)", so the reference
    // stays with its solvent (a bracket around a whole part, "(CDCl3 (0.03% TMS), ref. TMS)", is still opened); and when
    // a hyphen follows it, "[D6]-acetone"; outside review of PR #1290)
    if (reference || (written && refs[close] - refs[i + 1] > 0) || /[A-Za-z0-9-]/.test(text[close + 1] ?? '')) { i = close; written = true; continue; }
    cut(i);
  }
  out.push(text.slice(from));
  return out;
}
/** Whether only conditions stand between a compound's whole number, from `at` to `end`, and its colon, at most 60 characters on: "entry 3, 25 °C: 170.5"; never
 *  a shift's, "isomer 170.5, 50 °C: 60.1". */
export function conditionsToColon(text: string, at: number, end: number): boolean {
  const colon = text.slice(end, end + 60).search(/:(?!\d)/);
  if (colon < 0 || !/^\d{1,3}$/.test(text.slice(at, end))) return false;
  // (a peak of one isomer before the other's list: "minor isomer 2 (s), major: 2.10")
  if (/^\s{0,3}\(|(?:^|[^A-Za-z])(?:major|minor|(?:[a-z]{0,12}(?:isom|rotam|om))ers?)(?![A-Za-z])/i.test(text.slice(end, end + colon))) return false;
  for (const n of text.slice(end, end + colon).matchAll(/[-−]?\d{1,5}(?:\.\d{1,6})?/g)) {
    if (!isCondition(text, end + n.index, end + n.index + n[0].length)) return false;
  }
  return true;
}
/** A word before a number that makes it a compound's number, not a shift: "compound 1.2", "entry 3.1". */
export const NAMES_COMPOUND = /(?:^|[^A-Za-z])(?:compound|cmpd|product|entry|sample|isomer|no\.?)\s{1,3}$/i;
/** A unit after a number that makes it no shift: a temperature, concentration, amount, time, percentage, pressure,
 *  count of scans, length or coupling ("25 °C", "25 ºC", "25 ℃", "25 C", "25 deg C", "0.1 M", "2 mmol", "1 atm", "5 wt%",
 *  "16 scans", "2 drops", "5 mm", "8 Hz"), or a count of signals ("4 signals", "2 peaks"; outside review of PR #1290); a bare C,
 *  "25 C", is bareCelsius. */
const UNIT_AFTER = /^(?:\s{0,3}-?\s{0,3}(?:[°º˚℃]|deg(?:rees?)?\s{0,3}C(?![A-Za-z])|K(?![A-Za-z])|m?M(?![A-Za-z])|m?mol(?![A-Za-z])|m?g(?![A-Za-z])|m?L(?![A-Za-z])|µL|[mn]m(?![A-Za-z])|atm(?![A-Za-z])|wt\s{0,3}%|%|h(?![A-Za-z])|min(?![A-Za-z])|scans?(?![A-Za-z])|drops?(?![A-Za-z])|(?:signals?|peaks?|lines?|resonances?|carbons?)(?![A-Za-z])|equiv|[Hh][Zz]))/;
/** A bare C after a number, "25 C" (after a space, before no letter, digit, brace, "=", "≡", "(" or "-", nor any other dash
 *  with a letter or digit after it: "13C", "170 C=O", "128 C-2" and "159.8 C–O" are none; but the C of a range of
 *  temperatures, "25 C–30 C", is one). */
const BARE_C = /^\s{1,3}C(?![A-Za-z\d{=≡(-]|[‐‑‒–—−](?!\d{1,3}(?:[.,]\d)?\s{0,3}°?\s?C(?![A-Za-z\d]))[A-Za-z\d])/;
/** The same, with a note after a spaced dash too, "170.5 C - ester", "170.5 C — quaternary". */
const BARE_C_ANY = /^\s{1,3}C(?:(?=\s{1,3}[‐‑‒–—−-])|(?![A-Za-z\d{=≡(-]|[‐‑‒–—−](?!\d{1,3}(?:[.,]\d)?\s{0,3}°?\s?C(?![A-Za-z\d]))[A-Za-z\d]))/;
/** A carbon's label after its shift: "C", "Cq", "CH", "CH2", "CH3", "CD3". */
const CARBON_LABEL = /^\s{1,3}C(?:q|[HD][23₂₃]?)?(?![A-Za-z\d{=≡(‐‑‒–—−-])/;
/** A shift with a carbon's label just before, and the separator after it: "128 CH, ", "170.5 C;", "60 CH2\n". */
const LABELLED_BEFORE = /(?:^|[^\w.])[-−]?\d{1,5}(?:[.,]\d{1,6})?\s{1,3}C(?:q|[HD][23₂₃]?)?\s{0,3}[,;\n]\s{0,3}$/;
/** A decimal shift with a label of any kind just before, and the separator or "and" after it, read by labelJustBefore: [1] the
 *  label written after a space, "55.3 OCH3, ", "128.4 CH and "; [2] the label in brackets, "14.2 (CH3), ". */
const LABEL_BEFORE = /(?:^|[^\w.])[-−]?\d{1,5}[.,]\d{1,6}(?:\s{1,3}([A-Za-z][\w₀-₉=≡‐‑‒–−'′-]{0,14})|\s{0,3}\(([^()]{1,24})\))\s{0,3}(?:[,;\n]\s{0,3}(?:and\s{1,3})?|(?:and|&)\s{1,3})$/;
/** A label that names a carbon: a formula's or a position's capital C ("OCH3", "C-4", "CO2H", "C=O"), or a group's name. */
const NAMES_CARBON = /C(?![a-z])|C(?:q|quat|ipso|ar)|^(?:[NOS]|Si|Ar|t-?|i-?|n-?)?(?:Me|Et|Pr|Bu|Ph|Bn|Ar)(?:[‐‑‒–−-]?\d)?$/;
/** What a bare-C decimal after a labeled shift is, by its value (labelJustBefore). Above HOT it is a carbon's shift, as no
 *  ordinary probe is that hot and an aromatic, alkene or carbonyl carbon is there; up to WARM it is a temperature, the 20 to 30
 *  of a room (or a cold probe), where a carbon with no hydrogen is rare. Between the two the list's own labels
 *  decide: where they are written after a space, "60.49 OCH2, 80.0 C", the C is one more of them; where they stand in
 *  brackets, "60.49 (CH2), 80.0 C", the shift's own would be in brackets too, so it is a heated probe. */
const HOT = 100, WARM = 30;
/** Whether the item just before a decimal with a bare C, `value`, shows that the C is the shift's label: a shift with its
 *  own carbon label after a space ("55.3 OCH3, 159.8 C", "128.4 CH and 170.5 C") or in brackets ("130.1 (ArCH), 140.2 C"),
 *  and a value that is no temperature (HOT, WARM: never "55.3 OCH3, 25.0 C" or "60.5 (CH2), 25.0 C"). A solvent's name,
 *  "0.6 CDCl3, 25.0 C", or a salt's, "30.1 Cs2CO3", is no label. (After C, CH, CH2 or CH3 and a comma, LABELLED_BEFORE,
 *  every value is a shift, "60.49 CH2, 25.0 C", as before.) */
function labelJustBefore(before: string, value: number): boolean {
  const m = LABEL_BEFORE.exec(before);
  if (!m) return false;
  const label = m[1] ?? m[2].trim();
  if (!NAMES_CARBON.test(label) || findSolvent(label) || /^(?:CHCl3|CH2Cl2|CH3CN|CH3OH|CCl4|CS2)$/i.test(label) || /^(?:Li|Na|K|Cs)(?![a-z])/.test(label)) return false;
  return value > HOT || (m[1] !== undefined && value > WARM);
}
/** A whole-number shift just before, with a carbon's label or none, and the separator after it: "14, ", "21 CH3; ". */
const WHOLE_BEFORE = /(?:^|[^\w.,])[-−]?\d{1,5}(?:\s{1,3}C(?:q|[HD][23₂₃]?)?)?\s{0,3}[,;\n]\s{0,3}$/;
/** The next item of a list: a separator and a number, read whole ("100.61", never "100.6" of it). */
const NEXT_NUMBER = /^\s{0,3}[,;\n]\s{0,3}[-−]?(\d{1,5}(?:[.,]\d{1,6})?)(?!\d|[.,]\d)/;
/** A frequency's unit: "MHz" after a number. */
const MHZ_AFTER = /^\s{0,3}-?\s{0,3}[Mm][Hh][Zz]/;
/** Whether the number from `start` to `end` with a bare C after it is a temperature, "25 C", not a carbon's shift with
 *  its label. A whole number is a shift with its label in a list of whole numbers (one just before it, labeled or not:
 *  "128 CH, 60 C", "60, 21, 14, 171 C"), with a bracket of details after it ("171 C (C=O)"), or with one of the list
 *  after it ("170 C, 128 CH", "170 C, 128.4"; a decimal with a unit after it, "25 C, 3.5 h", "25 C, 0.1 M", or a
 *  frequency, "25 C, 100.61 MHz", is none); a labeled decimal before it, "14.19 CH3; 25 C", makes it no shift. A decimal
 *  is a shift with its label after a labeled shift ("60.49 CH2, 171.36 C"; any label that names a carbon, labelJustBefore) or before any shift of the list that is no
 *  condition ("170.5 C, 128.4"), and a temperature otherwise ("171.36, 60.49, 25.0 C") (outside review of PRs #1282 and
 *  #1290). */
function bareCelsius(text: string, start: number, end: number): boolean {
  const c = BARE_C.exec(text.slice(end, end + 20));
  if (!c) return false;
  const after = end + c[0].length;
  if (/^\s{0,3}\(/.test(text.slice(after, after + 4))) return false;
  const before = text.slice(Math.max(0, start - 40), start);
  const decimal = /[.,]/.test(text.slice(start, end));
  if (decimal ? LABELLED_BEFORE.test(before) || labelJustBefore(before, Number(text.slice(start, end).replace('−', '-').replace(',', '.'))) : WHOLE_BEFORE.test(before)) return false;
  const rest = text.slice(after, after + 40);
  const next = NEXT_NUMBER.exec(rest);
  if (!next) return true;
  const tail = rest.slice(next[0].length);
  if (decimal || /[.,]/.test(next[1])) return UNIT_AFTER.test(tail) || MHZ_AFTER.test(tail);
  return !CARBON_LABEL.test(tail);
}
/** A shift straight after a heading's temperature, " 171.4, 60.5", with no temperature of its own ("253 (−20 °C) 148 (25 °C)" are two shifts). */
const FIRST_SHIFT = /^\s{1,3}[-−]?\d{1,4}(?:\.\d{1,4})?(?![\d.]|\s{0,3}[([]\s{0,3}[-−+]?\d{1,3}(?:[.,]\d{1,3})?\s{0,3}(?:K|C(?![A-Za-z\d])|[°º˚℃]))/;
/** A number on its own with no unit after it, as a shift stands in a list: the 7.26 of "7.26 (s, 1H)", not the 101 of "101 MHz", nor the 13 of "13C". */
const LONE_NUMBER = /(?:^|[^\w.:])\d{1,3}(?:[.,]\d{1,6})?(?![\w.:°º˚℃%]|\s{0,3}(?:-?\s?[Mm][Hh][Zz]|Hz|ppm|K\b|[°º˚℃%]|C\b))/g;
/** Whether a shift stands before `start`, after the last δ (or the last 400 characters). */
function shiftBefore(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 400), start);
  return before.slice(before.lastIndexOf('δ') + 1).search(LONE_NUMBER) >= 0;
}
/** The words before a number that name a compound, table or figure the text turns to after a list, "See compound 1", "cf. Table 2", "Entries 1–3", "see
 *  compounds 1 and 2", "See Table 1, Table 2"; [1] the numbers already read after them. */
const CITED = /(?:(?:^|[^A-Za-z])(?:see|also|cf\.?|as\sfor|same\sas)\s{1,3}|(?:^|[.;])\s{0,3}|[,(]\s{0,3}(?=compounds|cmpds|products|entr|table|fig|scheme|ref))(?:compounds?|cmpds?\.?|products?|entry|entries|tables?|fig(?:ures?|s?\.|s)|schemes?|ref(?:erence)?s?\.?)\s{1,3}((?:\d{1,3}(?:\.\d{1,2})?[a-z]?(?:\s{0,3}[,–-]\s{0,3}(?:and\s{1,3})?|\s{1,3}(?:and|to|or|&)\s{1,3})(?:(?:compounds?|cmpds?\.?|products?|entry|entries|tables?|fig(?:ures?|s?\.|s)|schemes?|ref(?:erence)?s?\.?)\s{1,3})?){0,30})$/i;
/** Names of several, whose numbers may stand in a list with commas. */
const CITED_LIST = /(?:compounds|cmpds|products|entries|tables|figures|figs|schemes|references|refs)\.?\s{1,3}[^A-Za-z]{0,160}$/i;
/** Whether the number at `at` is a compound's, table's or figure's the text turns to (CITED), and no shift. A number after a comma is one only after a
 *  name of several, "compounds 1, 2 and 3"; one with decimals above 10, "Product 171.0, 59.8", is a shift. */
export function isCited(text: string, at: number): boolean {
  if (/^\d{2,3}[.,]\d/.test(text.slice(at, at + 5)) || /^\d{4}/.test(text.slice(at, at + 4))) return false;
  const before = text.slice(Math.max(0, at - 200), at);
  if (!/comp|cmpd|prod|entr|tabl|fig|schem|ref/i.test(before)) return false;
  const m = CITED.exec(before);
  if (!m) return false;
  // (a shift of the product's, "Product 171, 60, 21")
  if (!m[1] && /^\d{3}\s{0,3},\s{0,3}\d/.test(text.slice(at, at + 12)) && !CITED_LIST.test(before)) return false;
  // (nor the first of three falling ones after one compound's name, "Product 28, 21, 14", "Product 28, 28, 14.5"; not "See compound 28, 21, 14")
  const falling = /^(\d{2})\s{0,3},\s{0,3}(\d{1,2}(?:\.\d)?|\d{2}\.\d{2,3})\s{0,3},\s{0,3}(\d{1,2}(?:\.\d{1,3})?)(?!\.?\d|[\w-])/.exec(text.slice(at, at + 32));
  if (!m[1] && falling && Number(falling[1]) >= Number(falling[2]) && Number(falling[2]) >= Number(falling[3]) && Number(falling[1]) > Number(falling[3]) && /(?:^\s{0,3}|[^A-Za-z\s]\s{0,3})(?:compound|cmpd\.?|product)\s{1,3}$/i.test(before)) return false;
  return !/\d[a-z]?\s{0,3},\s{0,3}$/i.test(m[1]) || CITED_LIST.test(before);
}
/** "Product" before a number, at the start of a list's part. */
const PRODUCTS = /(?:^|[,;.)])\s{0,3}(?:[Pp]roducts?|[Cc]ompound)\s{1,3}$/;
/** Whether the number from `at` to `end` is one the text turns to (isCited) and no shift of the product's with its details, "Product 4.25 (s, 1H)", "Product 4.25 (ArH, 2H)"; "Product 101.5 (mp 90 °C)" is none. */
export function isCitedPeak(text: string, at: number, end: number): boolean {
  if (!isCited(text, at)) return false;
  if (text[end] !== '(' || !/^\d{1,3}\.\d/.test(text.slice(at, at + 6)) || !PRODUCTS.test(text.slice(Math.max(0, at - 24), at))) return true;
  const details = text.slice(end + 1, end + 90);
  return !(PEAK_DETAILS_START.test(details) || /^[A-Za-z\d][A-Za-z\d=-]{0,12}H\d?\)|^[^(),;]{1,40}[,;]\s{0,3}(?:br\s{0,3}[sdtqm]{1,4}\s{0,3},\s{0,3}|[sdtqm]{1,4}\s{0,3},\s{0,3})?\d{1,2}\s?H\s{0,3}[,;)]/.test(details)) || /^\s{0,3}[mbd]\.?\s?p\b/i.test(details);
}
/** How many decimals a number is written with. */
const decimalsOf = (n: string): number => /[.,](\d+)$/.exec(n)?.[1].length ?? 0;
/** A report without the times of its pulses, "d1 = 2.0 s", "relaxation delay 2.0 s", "2.0 s delay", nor a relaxation time in brackets after its symbol, "T1 (2.50, inversion recovery)", or after an equals sign, "T1 = 2.5 s", which are no shifts (as many characters); not the shift of an atom called T1, "T1 (7.26, d, 1H)". */
export const withoutDelays = (text: string): string => text
  .replace(/(^|[^\w-])T-?[12₁₂]\s{0,3}\([^()]{0,60}(?:recover|CPMG|relax|spin[-‐–\s](?:lattice|spin|echo)|satura|\d\s?ms\b)[^()]{0,60}\)(?:\s{0,3}[=:]?\s{0,3}\d{1,4}(?:\.\d{1,3})?\s?m?s(?![A-Za-z]))?/gi, (m, before: string) => (/\d\s?H(?![A-Za-z])|J\s?=/.test(m) ? m : before.padEnd(m.length)))
  .replace(/(^|[^\w-])T-?[12₁₂]\s{0,3}=\s{0,3}\d{1,4}(?:\.\d{1,3})?\s?m?s(?![A-Za-z]|\s{0,3},\s{0,3}\d{1,2}\s?H)/g, (m, before: string) => before.padEnd(m.length))
  .replace(/\b(?:[Dd]1|(?:(?:relaxation|recycle|pulse)\s{1,3})?delay(?:\s{1,3}time)?)\s{0,3}(?:[=:]|of)?\s{0,3}\d{1,3}(?:[.,]\d{1,3})?(?:\s{0,3}(?:[-‐-―]|to)\s{0,3}\d{1,3}(?:[.,]\d{1,3})?)?\s{0,3}m?s(?:ec(?:s|onds?)?)?(?![A-Za-z])/gi, (m) => ' '.repeat(m.length))
  // (a range of times too, "2.0–3.0 s delay", but not the shift before one, "21.0 to 2 s delay", "21.0 – 30 s delay")
  .replace(/(^|[^\w.])(?:(\d{1,4}(?:[.,]\d{1,3})?)(\s{0,3}m?s)?([-‐-―]|\s{1,3}[-‐-―]\s{1,3}|\sto\s))?(\d{1,4}(?:[.,]\d{1,3})?)\s{0,3}-?m?s(?:ec(?:onds?)?\.?)?\s{1,3}(?:(?:(?:relaxation|acquisition|recovery|recycl(?:e|ing)|pulse|interpulse)\s{1,3})?delay|d1)(?![A-Za-z\d])/gi, (m, before: string, from: string | undefined, unit: string | undefined, dash: string | undefined, to: string) => (from && !unit && (Number(from.replace(',', '.')) >= Number(to.replace(',', '.')) || (/^\s.*\s$/.test(dash ?? '') && dash !== ' to ' && decimalsOf(from) !== decimalsOf(to))) ? before + from : before).padEnd(m.length));
/** Whether a list of shifts goes on from here, within 400 characters and before another spectrum: a number that is no unit's, "101 MHz",
 *  "mp 101–103 °C", and no compound's, "See compound 1" (isCited, NAMES_COMPOUND). */
export function shiftsAfter(text: string): boolean {
  // (nor a literature's shifts, "(lit. 25.4)", "; lit. δ 25.4", nor the standard's own, "referenced to CDCl3 (77.16)", after which the list may come)
  const next = text.slice(0, 400).replace(/[([]\s{0,3}(?:cf|[Ll]it|[Rr]ef)(?![A-Za-df-z])(?:[^()[\]]|\[\d{1,3}\]){0,80}[)\]]/g, ' ')
    .split(/(?:^|[\s;,.])(?:(?:cf\.?\s{0,3})?[Ll]it(?:\.|erature(?![A-Za-z])|(?=\s))|[Rr]ef(?:\.|erence)?(?:\s{1,3}(?:values?|data|shifts?))?\s{0,3}[:=]?\s{0,3}(?:δ|\d{1,3}\.\d))/)[0]
    .replace(/(^|[\s;,.])[Rr]ef(?:\.|erenced?)?(?![A-Za-z])(?:[\s(]{0,3}[A-Za-z][\w=-]{0,15}[.,:]?){1,6}[\s(=:]{0,4}(?:δ\s{0,3}(?:=\s{0,3})?)?\d{1,3}(?:\.\d{1,3})?(?![\d.])(?:\s?ppm)?\)?/g, '$1'), other = next.search(/\d{1,3}[A-Z][a-z]?(?:\s{0,3}\{[^{}]{0,20}\})?[\s-]{0,3}NMR/), own = other < 0 ? next : next.slice(0, other);
  // (nor another kind of data, "HRMS (ESI) m/z 299.1")
  const data = own.search(/(?:^|[^A-Za-z])(?:HRMS|LRMS|MS|IR|Anal\.|m\/z|mp)(?![A-Za-z])/), before = data < 0 ? own : own.slice(0, data);
  // (nor a buffer's pH and the conditions after it, "pH 7.4, ionic strength 0.15": but a para proton's label has a shift, "pH 7.20 (t, 1H)", and a list
  // may start with its own δ after the conditions, "pH 7.4; δ 7.20")
  const buffer = [...before.matchAll(/(?:^|[^A-Za-z])pH(?![A-Za-z])/g)].find((m) => { const from = m.index + m[0].length, digit = before.slice(from, from + 40).search(/\d/); return digit < 0 || isAcidity(before, from + digit); });
  // (or right after its colon, "pH 7.4: 171.4, 60.5")
  const goesOn = buffer && /^[^A-Za-z]?pH\s{0,3}[=:]?\s{0,3}\d{1,2}(?:\.\d{1,2})?\s{0,3}[)\]]?\s{0,3}:(?=\s{0,3}[-−]?\d)/.exec(before.slice(buffer.index, buffer.index + 40));
  const rest = goesOn ? before.slice(0, buffer.index) + ' '.repeat(goesOn[0].length) + before.slice(buffer.index + goesOn[0].length) : buffer && !/[δ𝛿]/u.test(before.slice(buffer.index)) ? before.slice(0, buffer.index) : before;
  for (const m of rest.matchAll(/(^|[^\w.])[-−]?\d{1,5}(?:[.,]\d{1,6})?/g)) {
    const at = m.index + m[1].length, end = m.index + m[0].length;
    const after = rest.slice(end, end + 40), range = /^\s{0,2}[-–−]\s{0,2}\d{1,4}(?:\.\d{1,2})?/.exec(after), unit = range ? after.slice(range[0].length) : after;
    // (a year, or seconds, "2 s"; "171.4 s" is a singlet)
    if (/^[-−]?(?:19|20)\d\d$/.test(m[0].slice(m[1].length)) || /^[-−]?\d{1,2}$/.test(m[0].slice(m[1].length)) && /^\s{1,3}m?s(?![A-Za-z])/.test(unit)) continue;
    if (!UNIT_AFTER.test(unit) && !MHZ_AFTER.test(unit) && !isAcidity(rest, at) && !isCited(rest, at) && !NAMES_COMPOUND.test(rest.slice(Math.max(0, at - 12), at))) return true;
  }
  return false;
}
/** Whether a number after a comma is a second pH that ends the same bracket or names the buffers, "(D2O, pH 7.4, 9.0)", "pH 7.4, 9.0 buffers", "in buffers of pH 7.4, 9.0": after any other pH it can be a shift, "pH 7.4, 4.79 (s, 1H)". */
const secondOf = (before: string, from: string): boolean => (/\([^()]{0,80}(?:^|[^A-Za-z])pH\s{0,3}[=:]?\s{0,3}\d{1,2}(?:\.\d{1,2})?\s{0,3},\s{1,3}$/.test(before) && /^\d{1,2}(?:\.\d{1,2})?\s{0,3}\)/.test(from))
  || (/(?:^|[^A-Za-z])pH\s{0,3}[=:]?\s{0,3}\d{1,2}(?:\.\d{1,2})?\s{0,3},\s{1,3}$/.test(before) && /^\d{1,2}(?:\.\d{1,2})?\s{1,3}buffers?(?![A-Za-z])/i.test(from))
  || (/(?:^|[^A-Za-z])buffers\s(?:(?:of|at|with)\s)?pH\s{0,3}[=:]?\s{0,3}\d{1,2}(?:\.\d{1,2})?\s{0,3},\s{1,3}$/i.test(before) && /^\d{1,2}(?:\.\d{1,2})?(?![\d.]\d)\s{0,3}(?:$|[;)]|\.(?!\d))/.test(from));
/** Whether the number at `at` is a pH, a pD or a pKa and no shift, "δ 2.1, pH 7.4", "pH of ca. 7.4 (phosphate buffer)", also the second of two, "pH 7.4 ± 0.1",
 *  "pH 7.4 and 9.0"; not a proton's label with its peak, "pH 7.20 (t, J = 7.4 Hz, 1H)", or beside another's before its shift, "oH 7.45, mH 7.20, pH 7.05", "pH 7.05, mH 7.20". */
export function isAcidity(text: string, at: number): boolean {
  const before = text.slice(Math.max(0, at - 240), at);
  if (!/p[HDK]/.test(before)) return false;
  // (labels in the same sentence only: "δ oH 7.45, mH 7.20. The buffer had pH 7.4"; "br. s" and "ca. 7" end none)
  const ends = [...before.matchAll(/\.\s/g)].filter((m) => !/\b(?:br|ca|approx|app|c)$/i.test(before.slice(Math.max(0, m.index - 7), m.index))), here = before.slice(ends.length ? ends[ends.length - 1].index + 1 : 0);
  const next = text.slice(at, at + 60).split(/\.\s/)[0];
  // (only a bare "pH 7.05" can be a proton's: not a pKa, "pH of 7.4" or "pH 7.4 buffer")
  const labels = /(?:^|[^A-Za-z])[om]H\s{0,3}[=:(]?\s{0,3}\d/, peak = /^\d{1,2}[.,]\d{1,3}(?:\s?[-–−]\s?\d{1,2}[.,]\d{1,3})?\s{0,3}\((?:br\.?\s?)?(?:\d{1,2}H\b|[^()]{0,60}[,;]\s?\d{1,2}H\b|(?:[sdtqm]|[dtq]{2,3}|quint?|sept?|hept?)\s?[,)]|br\.?(?:\ss)?\s?[,)])/,
    // (a whole number only with its multiplicity and count, "pH 7 (t, 1H)", "pH 7 (t, J = 7.5 Hz, 1H)")
    wholePeak = /^\d{1,2}\s{0,3}\(\s{0,3}(?:(?:br\.?\s?)?(?:[sdtqm]|[dtq]{2,3}|quint?|sept?|hept?)\s{0,3},\s{0,3}(?:(?:[\d²³⁴]?\s?J(?:\s?\([^()]{1,12}\))?[^=(),;]{0,14}=\s{0,3})?\d{1,2}(?:[.,]\d{1,2})?(?:\s{0,3}(?:Hz|and))?\s{0,3},?\s{0,3}){0,4}\d{1,2}\s?H|\d{1,2}\s?H\s{0,3},\s{0,3}(?:br\.?\s?)?(?:[sdtqm]|[dtq]{2,3}|quint?|sept?|hept?))\s{0,3}[,)]/, proton = /(?:^|[^A-Za-z])pH\s{0,3}[=:(]?\s{0,3}$/.test(before)
    && !/^[\d.,]{1,6}\s{0,3}\(?(?:[A-Za-z0-9]{1,12}\s{1,3})?(?:buffer|phosphate|D2O|D₂O|H2O|H₂O)/.test(text.slice(at, at + 40)) && (labels.test(here) || labels.test(next) || peak.test(text.slice(at, at + 100)) || wholePeak.test(text.slice(at, at + 90)));
  return !proton && /(?:^|[^A-Za-z])p(?:[HD]\*?|K[aₐ][\d₁₂₃]?)\s{0,3}\(?\s{0,3}(?:(?:of|was|is|at|adjusted\s{1,3}to)\s{1,3})?(?:ca\.?|about|[=:≈~∼<>≤≥])?\s{0,3}(?:\d{1,2}(?:[.,]\d{1,2})?\s{0,3}(?:\/|±|and|to|[-–−])\s{0,3}|\d{1,2},(?=$)){0,3}$/.test(before) || (!proton && secondOf(before, text.slice(at, at + 24)));
}
/** Whether the number from `start` to `end` is a temperature with the same one in its bracket, at the end of a heading,
 *  "(δ 25 (298 K)): 171.4", "(δ 20.0 (293.15 K)): 7.26", "δ 298 [25 °C]: 171.4": never a shift with the temperature it was measured at, "25.4 (298 K), 14.1",
 *  "7 (280 K)", nor one after other shifts, "(δ 7.26 (s, 1H), 6.85 (280 K))". `closed`: the heading ends where the text does. */
export function temperatureTwice(text: string, start: number, end: number, closed = false): boolean {
  const m = /^\s{0,3}[([]\s{0,3}([-−]?\d{1,3}(?:\.\d{1,2})?)\s{0,3}(K|[°º˚]\s{0,2}C|℃)\s{0,3}[)\]](?:\s{0,3}(?:,?\s{0,3}ppm\s{0,3})?([):]|$))?/.exec(text.slice(end, end + 32));
  // (kelvin with the same in °C after it is a temperature with the first shift straight after it too, "δ 298 [25 °C] 171.4")
  if (!m || (!m[3] && !closed && (m[2] === 'K' || !FIRST_SHIFT.test(text.slice(end + m[0].length, end + m[0].length + 24)))) || !/^[-−]?\d{1,3}(?:\.\d{1,2})?$/.test(text.slice(start, end))) return false;
  // (after a shift of the same list it is the last shift, with the temperature it was measured at: "(δ 171.4, 60.5, 14 (287 K))";
  // never where the list comes after the bracket: "(CDCl3, 101; 25 (298 K)): 171.4")
  const listAfter = m[3] === ')' && /^\s{0,3}:?\s{0,3}[-−]?\d/.test(text.slice(end + m[0].length, end + m[0].length + 12));
  // (one with decimals is as near as rounding the other to whole degrees leaves it, 20.5 °C and 294 K: 25.4 is not 298 K)
  const decimal = text.slice(start, end).includes('.');
  const own = Number(text.slice(start, end).replace('−', '-')), other = Number(m[1].replace('−', '-'));
  return Math.abs((m[2] === 'K' ? other - own : own - other) - 273.15) <= (decimal ? 0.5 : 1) && (listAfter || !shiftBefore(text, start))
    // (one with decimals and nothing after it is the list, "31P NMR (δ 25.6 (299 K))")
    && !(decimal && !closed && !shiftsAfter(text.slice(end + m[0].length)));
}
/** Whether the number that ends at `end` (and starts at `start`) is a condition, not a shift: a unit after it (UNIT_AFTER),
 *  a year ("2019"), or a number with a bare C that is a temperature (bareCelsius). */
export const isCondition = (text: string, start: number, end: number): boolean => {
  if (temperatureTwice(text, start, end)) return true;
  if (UNIT_AFTER.test(text.slice(end, end + 40))) return true;
  const n = trimEndChars(text.slice(start, end), '.,');
  // (a year with the stop or comma after it read, "2019.", is a year too)
  return /^(?:19|20)\d\d$/.test(n) || (/^[-−]?\d+(?:[.,]\d+)?$/.test(n) && bareCelsius(text, start, start + n.length));
};
/** Words before a number with a bare C that make it a temperature in a list of carbons too, with what may stand between: "at 25 C", "at about
 *  50 C", "mp > 250 C", "melting point (dec.) 120 C", "T = +25 C", "heated to 80 C", and the second of two, "at 25 C and 50 C". */
const NAMES_TEMPERATURE = /(?:^|[^A-Za-z\d-])(?:at|T(?:m|g|c|d|emp(?:erature)?s?)?|VT|(?:melting|boiling)\s{1,3}(?:point|range)|[mb]\.?\s?p(?:ts?)?|decomp(?:os(?:es|ed|ition))?|dec|reflux(?:ed|ing)?|(?:heated|cooled|warmed)\s{1,3}(?:to|at)|probe)\.?(?:\s{0,3}(?:[=:≈~<>≤≥+,]|\(?dec(?:omp)?\.?\)?|of|about|approx(?:imately|\.)?|around|ca\.?|above|below)){0,3}\s{0,3}(?:[-−]?\d{1,3}(?:\.\d{1,2})?(?:\s{0,3}C)?\s{0,3}(?:and|or|to|[-‒–—−])\s{0,3})?$/i;
/** One end of a range of temperatures, "25 C–30 C", "25 C to 50 C", and a colon or bracket that ends the heading a temperature stands in, "25 C: 170.5", "CDCl3, 25 C) 170.5". */
const RANGE_AFTER = /^\s{0,3}(?:(?:[-‐‑‒–—−]|to\s)\s{0,3}\d|\)?\s{0,3}:\s{0,3}[-−]?\d|\)\s{0,3}[-−]?\d)/, RANGE_BEFORE = /C\s{0,3}(?:[-‐‑‒–—−]|to\s)\s{0,3}$/;
/** A bracket opened and not closed before a number, "(CDCl3, " or "[": what stands in it is a note or a header, no item of the list. */
const IN_BRACKET = /[([][^()[\]]{0,80}$/;
/** Whether a number may be a count of carbons, "2 C": a whole one up to 12. */
const mayBeCount = (n: string): boolean => /^\s{0,3}\d{1,2}\s{0,3}$/.test(n) && Number(n) <= 12;
/** Whether a number of a list of carbon shifts is a condition (isCondition). With a bare C after it, "170.5 C" or "25.0 C", it is a shift
 *  with its label, never a temperature (the maintainer, 2026-12-24), but where a word (NAMES_TEMPERATURE), a bracket, a range or a
 *  heading's colon says so. `started`: whether the list has started, by a δ or an earlier shift; before it, a heading with no
 *  brackets may still give its temperature, "13C NMR, 101 MHz, CDCl3, 25 C, 171.4". */
export function isCarbonCondition(text: string, start: number, end: number, started: boolean): boolean {
  // Both special cases require a literal C in the text after the number.
  if (!text.slice(end, end + 32).includes('C')) return isCondition(text, start, end);
  return isTemperature(text, start, end) || ((!started || !labeledCarbon(text, start, end)) && isCondition(text, start, end));
}
/** Whether a list's first number stands right after its heading, whose bracket or colon ended it: "13C NMR (101 MHz, CDCl3) 25.0 C", "13C NMR: 25.0 C".
 *  Not after a comma, "13C NMR (101 MHz, CDCl3), 25 C, 171.4", where the conditions may go on. */
export function listAfterHeading(text: string): boolean {
  let at = text.indexOf('NMR');
  if (at < 0) return false;
  at += 3;
  while (text[at] === ' ' || text[at] === ':') at++;
  if (text[at] === '(') {
    let depth = 0;
    for (const stop = Math.min(text.length, at + 400); at < stop; at++) { if (text[at] === '(') depth++; else if (text[at] === ')' && !--depth) break; }
    if (text[at++] !== ')') return false;
  } else if (!text.slice(0, at).trimEnd().endsWith(':')) return false;
  return /^\s{0,3}:?\s{0,3}[-−–]?\d/.test(text.slice(at, at + 12));
}
/** What goes on after the first of two temperatures, "25 or 50 C". */
const SECOND_TEMPERATURE = /^\s{0,3}(?:and|or|to)\s{0,3}[-−]?\d{1,3}(?:\.\d{1,2})?(?=\s{0,3}C)/;
/** Whether a word before a number or a range, "at 25–50 C", names a temperature, with a bare C after it. */
const isTemperature = (text: string, start: number, end: number): boolean => BARE_C_ANY.test(text.slice(end, end + 32).replace(SECOND_TEMPERATURE, ' ')) && NAMES_TEMPERATURE.test(text.slice(Math.max(0, start - 60), start));
/** Whether a number of a list that has started is a carbon's shift by the bare C after it (isCarbonCondition). */
export function labeledCarbon(text: string, start: number, end: number): boolean {
  const c = BARE_C_ANY.exec(text.slice(end, end + 20));
  // (no carbon's shift is under -50: "-78 C")
  if (!c || mayBeCount(text.slice(start, end)) || Number(text.slice(start, end).replace('−', '-')) < -50 || RANGE_AFTER.test(text.slice(end + c[0].length, end + c[0].length + 10))) return false;
  const before = text.slice(Math.max(0, start - 81), start);
  return !RANGE_BEFORE.test(before.slice(-8)) && !NAMES_TEMPERATURE.test(before.slice(-60)) && !IN_BRACKET.test(before);
}
/** Whether a number with a C glued to it, "25.0C", "171C", is a carbon's shift: one with decimals or over 100, as "2C" and "25C" may be a count, a
 *  temperature or a mass number; and none under -50, after a word that names a temperature, in a range of them or before a heading's colon, as
 *  labeledCarbon has it. `end`: where the C stands. */
export const gluedCarbon = (text: string, start: number, end: number, n: string): boolean => (n.includes('.') || Number(n) > 100) && !(Number(n.replace('−', '-')) < -50)
  && !RANGE_AFTER.test(text.slice(end + 1, end + 11)) && !RANGE_BEFORE.test(text.slice(Math.max(0, start - 8), start)) && !NAMES_TEMPERATURE.test(text.slice(Math.max(0, start - 60), start));
/** A count of carbons written with no bracket, "2C", "2CH", "2xC", "2 × CH2": [1] the count; "2 C", with only a space, is one
 *  only where `spaced` says so (it may be a temperature). */
const CARBON_COUNT = /^(\d{1,3})(\s{0,2}[x×]\s{0,2}|\s{0,2})C(?:q|H[23]?)?(?![A-Za-z\d=≡(-])/;
/** The count of carbons that starts at `at`, and where it ends, or null when none does. One reader for Check NMR Data and the SI
 *  Project, so neither takes the 2 of "130.1, 2×C" for a shift. */
export function carbonCountAt(text: string, at: number, spaced = false): { n: number; end: number } | null {
  const m = CARBON_COUNT.exec(text.slice(at, at + 14));
  // (without a ×, at most 12: "171C" and "25C" are a shift or a temperature)
  if (!m || (!m[2].trim() && (Number(m[1]) > 12 || (m[2] && !spaced)))) return null;
  return { n: Number(m[1]), end: at + m[0].length };
}
/** The word before a label's number and the shift the label stands after, "171.36 Cq-", "129.1 (CH) Ar-", "60.1 and C–"; after a
 *  comma a carbon's or hydrogen's label only, "171.36, C-", as "-63.2, F-70" may be a shift. */
const LABEL_NUMBER = /(?:(?:[\d)]|\d,?\s{1,3}and|&)\s{1,3}[A-Z][A-Za-z\d₀-₉]{0,7}|[\d)]\s{0,3}[,;]\s{0,3}(?:C|H|Ar)[a-z\d]{0,3})['′]?[-‐‑‒–−]$/;
/** Whether the whole number at `at` is the number of an atom's label written after its shift, "113.8 C-3", "171.36 Cq-4",
 *  "30.1 CH2-3": never one with no shift before the label, "δF-63 (s, 3F)", whose number is the shift. */
export const labelNumberAt = (text: string, at: number): boolean => LABEL_NUMBER.test(text.slice(Math.max(0, at - 20), at));
/** A multiplicity's letter straight after a whole-number shift of a list, "171, 162d, 115". */
export const MULTIPLET_LETTER = /^[sdtqm](?=\s{0,3}(?:[,;]|$))/;

/** A bracket that is no header: a literature comparison ("(cf. lit. 300 MHz, acetone)"), or one with a coupling in it. */
const NOT_HEADER = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/i;
// (the same, to find every one in one pass: written out as a literal, never built from text)
const NOT_HEADER_ALL = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/gi;
/** Words just before a bracket that make it a literature comparison: "cf. lit. (300 MHz, acetone)". */
const QUALIFIED = /(?:^|[^A-Za-z])(?:cf|lit|see|compare|literature)\.?\s{0,3}$/i;
/** Words just before a bracket that make it a literature comparison for withoutLiteratureBrackets: "cf. (…)", "compare (…)",
 *  "literature (…)", "lit. (…)", "cf. lit (…)", never a pointer, "see (400 MHz, CDCl3)", nor a bare "lit" in a sentence, "spectrum matched
 *  lit (CDCl3)", whose brackets may be the report's own (rule-6 review of batch 1446). */
const LITERATURE_BEFORE = /(?:^|[^A-Za-z])(?:(?:cf\.?|compare)(?:\s{0,3}lit\.?)?|literature|lit\.)\s{0,3}$/i;
/** Words just before a bracket that make it a literature comparison only where the report has a header of its own beside it (besideOwn),
 *  as they may as well stand before the report's own, "as reported (400 MHz, CDCl3)", "made as in lit. 12 (400 MHz, CDCl3)":
 *  "reported", and a literature word with the reference's number, "cf. lit.12", "lit.[12]", "literature 12a", "ref. 12". */
const REPORTED_BEFORE = /(?:^|[^A-Za-z])(?:reported|(?:reported|literature\.?|lit\.|ref\.)\s?(?:[[(]?\d{1,3}[a-z]?(?:[,–-]\s?\d{1,3}[a-z]?){0,3}[\])]?|[⁰¹²³⁴-⁹]{1,4}))\s{0,3}$/i;
/** Words just before a bracket that say it is the literature's, "literature value (300 MHz, C6D6)", "lit. data (…)": a comparison where
 *  the report has any other header beside it, one after "as reported" too. */
const LITERATURE_NOUN = /(?:^|[^A-Za-z])(?:literature|lit\.?)\s{1,3}(?:values?|data|shifts?|spectrum|spectra|report)\s{0,3}$/i;
/** A bracket, with at most one more inside it at a time. */
const BRACKET = /\(((?:[^()]|\([^()]{0,40}\)){1,160})\)/g;
/** The brackets of a text that are a report's own header, in order, [start, end]: a frequency and something named beside it,
 *  "(400 MHz, CDCl3)", not "(recorded at 400 MHz)", with no literature word before it or at its start (`reported`: one after
 *  "reported" too). */
function ownHeaders(text: string, reported = false): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(BRACKET)) {
    if (!/\d\s{0,3}MHz/i.test(m[1]) || !/[,;]\s{0,3}[A-Za-z([]|[A-Za-z\d)]\s{0,3}[,;]/.test(m[1])) continue;
    const before = text.slice(Math.max(0, m.index - 32), m.index);
    if ((reported || !REPORTED_BEFORE.test(before)) && !LITERATURE_NOUN.test(before) && !QUALIFIED.test(before) && !NOT_HEADER.test(m[1])) out.push([m.index, m.index + m[0].length]);
  }
  return out;
}
/** Whether the bracket from `at` to `end` has one of the report's own headers beside it: at most 200 characters off, with no δ,
 *  shift or other report's label between them ("reported (400 MHz, CDCl3): δ 7.26 (s, 1H). 13C NMR (101 MHz, CDCl3)" has none). */
function besideOwn(text: string, own: readonly [number, number][], at: number, end: number): boolean {
  let lo = 0, hi = own.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (own[mid][0] < at) lo = mid + 1; else hi = mid; }
  const near = (from: number, to: number): boolean => to - from <= 200 && !/[δ𝛿]|NMR|\d\.\d/u.test(text.slice(from, to));
  return (lo < own.length && near(end, own[lo][0])) || (lo > 0 && near(own[lo - 1][1], at));
}
/** The same words at a bracket's start: "(cf. lit. 300 MHz, acetone)", "(lit. 300 MHz)"; never "(see below, 400 MHz)",
 *  nor a header that starts with a note in brackets of its own, "((cf. Fig. 2), 400 MHz, CDCl3)". */
const LITERATURE_START = /^\s{0,3}(?:cf\b|compare\b|literature\b|lit\.)/i;
const LITERATURE_BRACKET_WORD = /cf|lit|compare|reported|ref\./i;
/** The text with each bracket (round or square) that is a literature comparison blanked, its length kept: one with a
 *  literature word before it, "cf. lit. (300 MHz, acetone)", or at its start, "(cf. lit. 300 MHz, acetone)". For the
 *  preamble's readers of the solvent and frequency, as reportHeaders leaves such a bracket out of the header. A bracket
 *  that is never closed is no bracket. In one pass. */
export function withoutLiteratureBrackets(text: string): string {
  if (!LITERATURE_BRACKET_WORD.test(text)) return text;
  let own: [number, number][] | null = null, any: [number, number][] | null = null;
  const unclosed = unclosedOpens(text, true);
  const open: number[] = [];
  // (where each blanked bracket starts and ends; an inner one is inside its outer one, so the last outer one found is kept)
  const cuts: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (OPENS(ch) && !unclosed.has(i)) open.push(i);
    else if (CLOSES(ch) && open.length) {
      const at = open.pop()!;
      const before = text.slice(Math.max(0, at - 32), at);
      if (LITERATURE_BEFORE.test(before) || (REPORTED_BEFORE.test(before) && besideOwn(text, own ??= ownHeaders(text), at, i + 1)) || (LITERATURE_NOUN.test(before) && besideOwn(text, any ??= ownHeaders(text, true), at, i + 1)) || LITERATURE_START.test(text.slice(at + 1, Math.min(i, at + 40)))) {
        while (cuts.length && cuts[cuts.length - 1][0] > at) cuts.pop();
        cuts.push([at, i + 1]);
      }
    }
  }
  if (!cuts.length) return text;
  let out = '', from = 0;
  for (const [a, b] of cuts) { out += text.slice(from, a) + ' '.repeat(b - a); from = b; }
  return out + text.slice(from);
}
/** The text with the literature brackets of its preamble blanked (withoutLiteratureBrackets), its length kept, when the
 *  report's own numbers follow: "13C NMR; cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5" has two measured shifts, not four. A
 *  text whose only numbers are in the bracket is left as it is. */
export function withoutLiteratureList(text: string): string {
  if (!LITERATURE_BRACKET_WORD.test(text)) return text;
  const end = preambleEnd(text);
  if (end >= text.length || !/\d/.test(text.slice(end))) return text;
  return withoutLiteratureBrackets(text.slice(0, end)) + text.slice(end);
}
/** A δ heading with the frequency after it, "δC, 100.6 MHz,": part of the preamble. */
const DELTA_FREQUENCY = /^[HC]?\s{0,3}[,:]?\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}(?!mHz)[Mm][Hh][Zz]/;

/** A number glued to a δH or δC heading, "δH7.26". */
const gluedToDelta = (text: string, i: number): boolean => (text[i - 1] === 'H' || text[i - 1] === 'C') && (text[i - 2] === 'δ' || text.slice(i - 3, i - 1) === '𝛿');

interface Scanned {
  /** where the preamble ends (the text's length when nothing ends it) */
  end: number;
  /** the first shift for certain: a decimal, a number with a peak's details, a bracketed decimal (the text's length when none) */
  shift: number;
  /** the first δ that is no heading with a frequency, and the first number after it (-1 when none) */
  delta: number; afterDelta: number;
  /** the first whole number with a bracket after it, and the end of the last number that is no frequency (-1 when none) */
  weak: number; lastNumber: number;
  /** each "(" that no ")" closes: no bracket */
  unclosed: ReadonlySet<number>;
}

/** Where the preamble of a report ends and its first shifts stand, in one pass over the text. Only what comes after
 *  the first "NMR" label is read (a "Rf 0.35" or "0.25 g" before it is no shift), and only outside brackets (a "(" with
 *  no ")" is no bracket). The preamble ends at the first δ (also the math italic 𝛿; but a δ heading with its frequency,
 *  "δC, 100.6 MHz, 170.5", is part of it), the first shift-like token, a run of bare numbers ("170, 128, 21"), the end
 *  of a sentence (not the full stop of "ref." or "cf."), or, after the label, the first colon that does not follow the
 *  label at once ("13C NMR: 100.6 MHz, acetone, δ …" goes on past "NMR:"). A line break or ";" ends no preamble:
 *  "1H NMR, 400 MHz; acetone; δ …" names its solvent after it. */
function scanOnce(text: string): Scanned {
  const label = text.search(/NMR/i);
  let from = 0;
  if (label >= 0) {
    from = label + 3;
    // (a colon straight after the label, "13C NMR:", is the label's own)
    let j = from;
    while (j < text.length && j - from < 4 && /\s/.test(text[j])) j++;
    if (text[j] === ':') from = j + 1;
  }
  // (the "(" that no ")" closes: not a bracket; one shared empty set when every bracket is closed, as nearly always, so
  // the cached scans hold no set of their own; outside review of PR #1282)
  const unclosed = unclosedOpens(text, false);
  let depth = 0;
  for (let i = 0; i < from; i++) { if (text[i] === '(' && !unclosed.has(i)) depth++; else if (text[i] === ')') depth = Math.max(0, depth - 1); }
  const out: Scanned = { end: -1, shift: -1, delta: -1, afterDelta: -1, weak: -1, lastNumber: -1, unclosed };
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') {
      if (unclosed.has(i)) continue;
      // A bracketed shift can only set the first shift or end the preamble.
      if (out.shift < 0 || (out.end < 0 && depth === 0)) {
        BRACKETED_DECIMAL.lastIndex = i;
        const one = BRACKETED_DECIMAL.exec(text);
        if (one && (!one[1] || LABEL_JUST_BEFORE.test(text.slice(Math.max(0, i - 14), i)))) {
          if (out.shift < 0) out.shift = i;
          if (out.end < 0 && depth === 0) out.end = i;
        }
      }
      depth++;
      continue;
    }
    if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
    if (/\d/.test(ch)) {
      // (a number that starts after no letter, digit or point; a frequency is no number here)
      const prev = text[i - 1] ?? '';
      if (/[\w.]/.test(prev) && !gluedToDelta(text, i)) continue;
      FREQUENCY_AT.lastIndex = i;
      if (FREQUENCY_AT.test(text)) { i = FREQUENCY_AT.lastIndex - 1; continue; }
      let digits = i;
      while (digits < text.length && /[\d.,]/.test(text[digits]) && digits - i < 12) digits++;
      // (a number with a unit after it, "25 °C", "0.1 M", or a year, "2019", is no shift: a header with only
      // these after it is still after the shifts, "7 (ArH), 2 (CH3) (400 MHz, CDCl3), 25 °C")
      if (!isCondition(text, i, digits)) out.lastNumber = digits;
      if (depth > 0) { i = digits - 1; continue; }
    }
    if (depth > 0) continue;
    // (a ";" or a line break is a part's end, as the solvent readers split the header: "1H NMR, 400 MHz; acetone; δ …"
    // goes on past it; the full stop of a short word, "ref. TMS", ends no sentence)
    if (ch === '.') {
      SENTENCE_END.lastIndex = i;
      if (out.end < 0 && !/\d/.test(text[i - 1] ?? '') && SENTENCE_END.test(text) && !ABBREVIATION.test(text.slice(Math.max(0, i - 8), i)) && !REFERENCE_WORDS.has(/[A-Za-z]{0,12}$/.exec(text.slice(Math.max(0, i - 12), i))![0].toLowerCase())) out.end = i;
      continue;
    }
    if (ch === 'δ' || text.startsWith('𝛿', i)) {
      const after = i + (ch === 'δ' ? 1 : 2);
      const f = DELTA_FREQUENCY.exec(text.slice(after, after + 40));
      if (f && out.end < 0) { i = after + f[0].length - 1; continue; }
      if (out.end < 0) out.end = i;
      if (out.delta < 0) out.delta = i;
      continue;
    }
    // (a ratio's colon, "CDCl3/CD3OD 9:1", "9 : 1" or ": 9:1", ends nothing)
    if (ch === ':' && label >= 0 && out.end < 0 && !(!/\b(?:of|for|compounds?|cmpds?|products?|isomers?|entry|entries)\s{0,3}\d{1,2}$/i.test(text.slice(Math.max(0, i - 16), i)) && /(?:^|[^\w.:])\d{1,2}$/.test(text.slice(Math.max(0, i - 3), i)) && /^\d{1,2}(?![\w]|[.,]\d)/.test(text.slice(i + 1, i + 5))) && !ratioColon(text, i)) { out.end = i; continue; }
    if (/[\d\-−]/.test(ch)) {
      // (a token starts after no letter, digit or point; or glued to a δH or δC heading, "δH7.26")
      const prev = text[i - 1] ?? '';
      if (/[\w.]/.test(prev) && !gluedToDelta(text, i)) continue;
      // (a compound's number, "compound 1.2", "entry 3": no shift)
      if (/\d/.test(ch) && NAMES_COMPOUND.test(text.slice(Math.max(0, i - 12), i)) && !(/isomer\s{1,3}$/i.test(text.slice(Math.max(0, i - 12), i)) && COUNTED_DECIMAL.test(text.slice(i, i + 60)))) { while (i + 1 < text.length && /[\d.,]/.test(text[i + 1])) i++; continue; }
      if (/\d/.test(ch) && out.delta >= 0 && out.afterDelta < 0) out.afterDelta = i;
      if (/\d/.test(ch)) {
        WEAK_TOKEN.lastIndex = i;
        if (out.weak < 0 && WEAK_TOKEN.test(text)) out.weak = i;
        BARE_RUN.lastIndex = i;
        // (not a solvent ratio's last number before the list, "CDCl3/CD3OD 9:1, 171, 60": the run starts after it)
        if (out.end < 0 && BARE_RUN.test(text) && !endsRatio(text, i)) out.end = i;
      }
      // The scan still records the last number and the first number after δ.
      if ((out.shift < 0 || out.end < 0) && shiftAt(text, i)) { if (out.shift < 0) out.shift = i; if (out.end < 0) out.end = i; }
    }
  }
  const n = text.length;
  return { ...out, end: out.end < 0 ? n : out.end, shift: out.shift < 0 ? n : out.shift };
}

// (each report is read by several checks in turn: the last few texts' scans are kept, as they cost a pass each)
const scanned = new Map<string, Scanned>();
function scan(text: string): Scanned {
  let out = scanned.get(text);
  if (out) return out;
  out = scanOnce(text);
  if (scanned.size >= 64) scanned.delete(scanned.keys().next().value!);
  // (of texts with very many brackets never closed, only the last: each scan keeps the place of every one)
  if (out.unclosed.size > 1000) for (const [t, s] of scanned) if (s.unclosed.size > 1000) scanned.delete(t);
  scanned.set(text, out);
  return out;
}

/** Where the preamble of a report (its label, header and solvent) ends: see `scan`; the text's length when nothing ends it. */
export const preambleEnd = (text: string): number => scan(text).end;
/** Where the last number of a report that is no frequency, unit or year ends (`scan`); -1 when there is none. */
export const lastNumberEnd = (text: string): number => scan(text).lastNumber;

/** A peak list with no δ that starts at `at` (after spaces and commas): a whole or decimal number, after a short label or
 *  none ("170", "C=O 170"), with ",", ";" or a line break and another number after it ("170, 128.4", "C=O 170, CH 128.4");
 *  or two shifts each with a carbon's label after it ("171 C, 60 CH2"; outside review of PR #1282), or a whole number with
 *  a carbon's label and a decimal after it ("170 C, 128.4"; outside review of PR #1290); or a label with its
 *  shift in brackets ("C1 (170.5)"). Not a year, "2019, 2020", nor a number with a unit
 *  ("25 °C, 170.5": the separator follows the number at once), nor a name's locants, "1,2-dichloroethane", "2,2'-bipyridine"; a semicolon
 *  may stand before the list, "(101 MHz, CDCl3); 170, 128.4" (outside review of PR #1282). (sticky, every gap bounded) */
const LIST_START = /[\s,;]{0,6}(?:(?:[A-Z][A-Za-z0-9=]{0,5}|Product|Compound)\s{1,3})?([-−]?\d{1,5}(?:[.,]\d{1,6})?)(?![\d,'′]{0,40}[-‐][A-Za-z])\s{0,3}(?:[,;]|\n)\s{0,3}(?:[A-Z][A-Za-z0-9=]{0,5}\s{1,3})?[-−]?\d|[\s,;]{0,6}[-−]?\d{1,5}(?:[.,]\d{1,6})?\s{1,3}C(?:q|[HD][23₂₃]?)?\s{0,3}[,;\n]\s{0,3}[-−]?\d{1,5}(?:[.,]\d{1,6})?\s{1,3}C(?:q|[HD][23₂₃]?)?(?![A-Za-z\d{=(-])|[\s,;]{0,6}[-−]?\d{1,5}\s{1,3}C(?:q|[HD][23₂₃]?)?\s{0,3}[,;\n]\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}(?!\d)|[\s,;]{0,6}[A-Z][a-z]?-?\d{1,3}[a-z']{0,3}\s{0,3}\(\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}\s{0,3}(?:ppm\s{0,3})?(?:,[^()]{1,40})?\)/y;
export function listStartsAt(text: string, at: number): boolean {
  LIST_START.lastIndex = at;
  let m = LIST_START.exec(text);
  if (!m) {
    // (the first shifts may have their counts of carbons after them, "130.1 2C, 128, 21", "130.1 2xC, 128, 21")
    const start = text.slice(at, at + 80), bare = start.replace(/(\d)\s{1,3}\d{1,2}\s{0,2}[x×]?\s{0,2}C(?:q|H[23]?)?(?=\s{0,3}[,;\n])/g, '$1');
    LIST_START.lastIndex = 0;
    if (bare !== start) m = LIST_START.exec(bare);
  }
  if (!m) return false;
  // (nor a compound's number, "Compound 1, 2.5 mg")
  const named = /^[\s,;]{0,6}(?:Product|Compound)\s{1,3}/.exec(text.slice(at, at + 20));
  if (named && isCited(text, at + named[0].length)) return false;
  return !m[1] || !/^[-−]?(?:19|20)\d\d$/.test(m[1]);
}

export interface ReportHeader { index: number; length: number; before: string; freq: string; after: string; late: boolean }

/** For each "(" of the text, the "(" of the bracket around it (-1 at the top level), in one pass. */
function enclosing(text: string): Map<number, number> {
  const out = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') { out.set(i, open.length ? open[open.length - 1] : -1); open.push(i); }
    else if (text[i] === ')') open.pop();
  }
  return out;
}

/** The last texts read, the last one first. */
const lastHeaders: { text: string; out: ReportHeader[] }[] = [];
/** Every bracket of the report that holds a frequency and is no literature comparison ("(cf. lit. 300 MHz)",
 *  "cf. lit. (300 MHz)", "(cf. lit. (300 MHz, acetone))"), in order. `late`: the shifts stand before it ("1H NMR δ
 *  7.26 (s, 1H) (400 MHz, CDCl3)"): a decimal or a number with a peak's details in brackets, a number after a δ, a
 *  bracketed decimal ("C1 (170.5)"), or, when no number follows the bracket, a whole number with a bracket ("7 (ArH),
 *  2 (CH3) (400 MHz, CDCl3)"). In one pass, and remembered for the last few texts (the readers of a compound's reports each ask). */
export function reportHeaders(text: string): ReportHeader[] {
  const known = lastHeaders.find((h) => h.text === text);
  if (known) return known.out;
  let out: ReportHeader[] = [];
  const s = scan(text);
  let around: Map<number, number> | null = null;
  // (where each literature word or coupling stands, found once: whether one stands in a bracket before a header is a search)
  let words: number[] | null = null;
  const wordEnds: number[] = [];
  const wordBetween = (from: number, to: number): boolean => {
    if (!words) {
      words = []; NOT_HEADER_ALL.lastIndex = 0;
      for (let w = NOT_HEADER_ALL.exec(text); w; w = NOT_HEADER_ALL.exec(text)) { words.push(w.index); wordEnds.push(w.index + w[0].length); }
    }
    let lo = 0, hi = words.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (words[mid] < from) lo = mid + 1; else hi = mid; }
    return lo < words.length && wordEnds[lo] <= to;
  };
  HEADER_ALL.lastIndex = 0;
  for (let m = HEADER_ALL.exec(text); m; m = HEADER_ALL.exec(text)) {
    const index = m.index;
    // (not a number of more digits than a frequency has, "(12345 MHz, CDCl3)", whose last four the lazy text before
    // it would leave: FREQUENCY reads none after a digit or point either; outside review of PR #1244)
    let no = NOT_HEADER.test(m[0]) || /[\d.]$/.test(m[1]) || QUALIFIED.test(text.slice(Math.max(0, index - 24), index));
    if (!no) {
      // (inside a bracket that is a literature comparison itself, however far before the header its words stand
      // and at any depth: "(cf. lit. … (a) (300 MHz, acetone))"; at most 64 brackets out)
      around ??= enclosing(text);
      let outer = around.get(index) ?? -1;
      // (a "(" that no ")" closes is no bracket: its words are not read, "1H NMR (see … (400 MHz, CDCl3)")
      for (let n = 0; outer >= 0 && !no && n < 64; n++, outer = around.get(outer) ?? -1) {
        if (s.unclosed.has(outer)) continue;
        no = wordBetween(outer + 1, index) || QUALIFIED.test(text.slice(Math.max(0, outer - 24), outer));
      }
    }
    if (!no) {
      const late = s.shift < index || (s.afterDelta >= 0 && s.afterDelta < index) || (s.weak >= 0 && s.weak < index && s.lastNumber < index + m[0].length);
      // (a thousands group, "(1,000 MHz, CDCl3)", is the frequency whole, as frequencyWritten reads it)
      let before = m[1], freq = m[2];
      if (before.endsWith(',')) {
        const c = afterComma(text, index + before.length, freq);
        if (c.whole) { before = before.slice(0, before.length - c.lead.length - 1); freq = c.value; }
      }
      const list = late ? -1 : listInHeader(m[3], text.slice(index + m[0].length));
      out.push(list < 0 ? { index, length: m[0].length, before, freq, after: m[3], late } : { index, length: m[0].length - 1 - m[3].length + list, before, freq, after: m[3].slice(0, list), late });
    }
    HEADER_ALL.lastIndex = no ? index + 1 : index + m[0].length;
  }
  // (one after "reported" or a reference's number is a literature comparison's where the report's own header stands beside it)
  const compared = (h: ReportHeader): boolean => REPORTED_BEFORE.test(text.slice(Math.max(0, h.index - 32), h.index));
  const noun = (h: ReportHeader): boolean => LITERATURE_NOUN.test(text.slice(Math.max(0, h.index - 32), h.index));
  if (out.length > 1 && out.some((h) => compared(h) || noun(h))) {
    const own = ownHeaders(text), any = ownHeaders(text, true);
    const kept = out.filter((h) => !(compared(h) && besideOwn(text, own, h.index, h.index + h.length)) && !(noun(h) && besideOwn(text, any, h.index, h.index + h.length)));
    if (kept.length) out = kept;
  }
  lastHeaders.unshift({ text, out });
  if (lastHeaders.length > 8) lastHeaders.pop();
  return out;
}

/** Whether a peak list follows a header's bracket, before other data (LIST_END). Only the text up to its first number is looked at, so many headers are read in one pass. */
function listFollows(rest: string): boolean {
  const m = /[δ𝛿]|\d\.\d|\d\s{0,3}[(,;]/u.exec(rest);
  if (!m) return false;
  const at = rest.slice(0, m.index + 300).search(LIST_END);
  return at < 0 || m.index + m[0].length <= at;
}

/** Where the peak list starts in a header that holds it, "(101 MHz, CDCl3, δ 170.5, 128.4)", "(101 MHz, CDCl3, δ 170.5 (C=O))", from `after` its
 *  frequency: the place of its δ; -1 for none. Two shifts, or one with a count of H, C or its atom's label after it: one alone,
 *  "(101 MHz, CDCl3, δ 77.16)", "δ 7.26 (CHCl3)", "δ 2.50 (quint)", is the reference's. Only where no list follows the bracket (`rest`), and
 *  where all of it is written with points: a decimal comma in a header is not told from a list's. */
function listInHeader(after: string, rest: string): number {
  const m = /[,;]\s{0,3}(?:δ|𝛿)\s{0,3}[HC]?\s{0,3}[:=]?\s{0,3}(?=[-−]?\d{1,3}\.\d)/u.exec(after);
  if (!m) return -1;
  const at = m.index + m[0].search(/[δ𝛿]/u), list = after.slice(at);
  if (/\d,\d/.test(list) || list.search(LIST_END) >= 0 || listFollows(rest)) return -1;
  const first = after.slice(m.index + m[0].length), one = /^[-−]?\d{1,3}\.\d{1,4}(?:\s{0,3}[-‒–—−]\s{0,3}\d{1,3}\.\d{1,4})?\s{0,3}(?=\(|([,;])\s{0,3}[-−]?\d{1,3}\.\d)/.exec(first);
  if (!one || holdsReferenceWord(list) || findSolvent(list) || /\b(?:residual|solvent)\b/i.test(list)) return -1;
  // (a condition after the reference is no second shift: "δ 77.16, 25.0 °C")
  if (one[1] && /^[^,;]{0,20}[,;]\s{0,3}[-−]?\d{1,3}\.\d{1,6}/.test(first) && conditionSecond(first)) return -1;
  const details = first.slice(one[0].length + 1);
  return one[1] || ATOM_LABEL.test(details) || /^[^()]{0,60}(?:^|[\s,;(])\d{1,3}\s{0,3}[HC]\s{0,3}[),;]/.test(details) ? at : -1;
}

/** Whether the second number of a header's δ is a condition, "77.16, 25.0 °C", "77.16, 25.0 C" (isCondition). */
function conditionSecond(first: string): boolean {
  const m = /^[^,;]{0,20}[,;]\s{0,3}([-−]?\d{1,3}\.\d{1,6})/.exec(first);
  return !!m && isCondition(first, m[0].length - m[1].length, m[0].length);
}

/** The header of a report, "(400 MHz, CDCl3)": the first bracket with a frequency that no shift stands before
 *  ("δH (400 MHz, CDCl3) 7.26", "1H NMR (δ, ppm, 400 MHz, DMSO): 7.26"); with none, the first one after the shifts
 *  ("1H NMR δ 7.26 (s, 1H) (400 MHz, CDCl3)", `late`). A literature comparison "(cf. lit. 300 MHz, acetone)" is
 *  neither. [index, length] of the match in the text, `before` and `after` the frequency inside it, and the
 *  frequency as written. One reader for Check NMR Data and the SI Project checks. */
export function reportHeader(text: string): ReportHeader | null {
  const all = reportHeaders(text);
  return all.find((h) => !h.late) ?? all[0] ?? null;
}

/** The frequency of a report as written: its header's, else one written before the first shift
 *  ("13C NMR, 100.6 MHz, δ 170.5"), else a header after the shifts; never an unbracketed one after the shifts ("cf. lit. 300 MHz"). */
export function reportFrequency(text: string): string | null {
  // (an early header's, else one in the preamble, else a late header's: a later bracket never overrides an earlier frequency)
  const all = reportHeaders(text);
  const early = all.find((h) => !h.late);
  if (early) return early.freq.replace(',', '.');
  // (not a literature comparison's bracket in the preamble, "1H NMR; cf. lit. (300 MHz, acetone); δ 7.26")
  return frequencyWritten(withoutLiteratureBrackets(text.slice(0, preambleEnd(text)))) ?? all[0]?.freq.replace(',', '.') ?? null;
}
