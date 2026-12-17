// The spectrometer frequency in a report: one reader for Check NMR Data, the SI Project checks and
// the spectrum captions, so they spell it the same way.
//
// MHz is written MHz, MHZ, mhz or Mhz; "mHz" is millihertz (a thousandth of a hertz, SI prefix m), which no
// NMR report means, so it is left alone. The literals below spell this out as `(?!mHz)[Mm][Hh][Zz]`
// (no ignore-case flag, which would make the lookahead refuse every spelling); other files write the same
// token in their own literals, since a pattern is never built from text (docs/developers.md).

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

/** A decimal that is a shift, not a temperature, concentration, amount, time or frequency ("7.26", not "25.0 °C" or "0.1 M"). */
export const SHIFT_DECIMAL = /\d+\.\d+(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))/;
/** The start of a peak's details in brackets (after its "("): a count with its letter, a multiplicity or a J, "1H", "s, 3H", "br d", "J = 8". */
export const PEAK_DETAILS_START = /^\s{0,3}(?:\d{1,3}\s{0,3}[A-Z](?![a-z])|(?:br\.?\s{0,3}|app\.?\s{0,3})?[sdtqpmh]{1,6}(?![A-Za-z])|J(?![A-Za-z]))/;
/** Where a heading ends: a δ, or a decimal that is no frequency, temperature, concentration, amount or time. */
const HEADING_END = /δ|\d[.,]\d+(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))/;

/**
 * The text with a note on which compound a report is of, "of 3 (major isomer)", "for compound 3 (major)", taken out,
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
  return head.replace(/\b(?:of|for)\s{1,3}(?:(?:compound|product|spectrum|sample|isomer|mixture)\s{1,3}){0,2}[A-Za-z]{0,2}\d{1,3}[a-z]?\s{0,3}\(([^()]{1,60})\)/gi,
    (g: string, note: string) => (/^[A-Za-z][A-Za-z ,;+/=-]*$/.test(note) || !PEAK_DETAILS_START.test(note) ? ' ' : g)) + (end < 0 ? '' : text.slice(end));
}

/** A report's header, "(400 MHz, CDCl3)" or "(CDCl3, 400MHz)", with one level of brackets inside it ("(400 MHz, (CD3)2SO)"): [1] the text before the frequency, [2] the frequency as written, [3] the text after it. One reader for Check NMR Data and the SI Project checks.
 *  (the text before the frequency ends in no digit or point, so "(12345 MHz)" is no 2345 MHz header) */
export const HEADER = /\(((?:(?:[^()]|\([^()]{0,300}\)){0,300}?(?:[^()\d.]|\([^()]{0,300}\)))??)(\d{2,4}(?:[.,]\d{1,6})?)\s{0,3}(?!mHz)[Mm][Hh][Zz](?![a-z])((?:[^()]|\([^()]{0,300}\)){0,300})\)/;
// (the same, to find every header in one pass: written out as a literal, never built from text)
const HEADER_ALL = /\(((?:(?:[^()]|\([^()]{0,300}\)){0,300}?(?:[^()\d.]|\([^()]{0,300}\)))??)(\d{2,4}(?:[.,]\d{1,6})?)\s{0,3}(?!mHz)[Mm][Hh][Zz](?![a-z])((?:[^()]|\([^()]{0,300}\)){0,300})\)/g;

/** A shift-like token, which ends the preamble of a report where no δ or colon does, read where it starts (sticky):
 *  a decimal number that is no frequency, coupling, temperature, concentration, amount or time ("7.26", "170,5", not
 *  "400.1 MHz", "25.0 °C", "0.1 M"), or a whole number with a peak's details in brackets after it ("2 (s, 3H)", "128
 *  (2C)", "7 (d, J = 8 Hz)"; not a compound's number, "3 (major isomer)", and never a bracket that holds a frequency,
 *  "3 (400 MHz, CDCl3)"; nor a name's locants, "1,2-dioxane"). Every gap is bounded. */
const SHIFT_TOKEN = /[-−]?(?:\d{1,5}[.,]\d{1,6}(?!\d)(?![-‐][A-Za-z])(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))|\d{1,5}(?=\s{0,3}\(\s{0,3}(?!\d{2,4}(?:[.,]\d{1,6})?\s{0,3}[Mm][Hh][Zz])(?:\d{1,3}\s{0,3}[A-Z](?![a-z])|(?:br\.?\s{0,3}|app\.?\s{0,3})?[sdtqpmh]{1,6}(?![A-Za-z])|J(?![A-Za-z]))))/y;
/** A frequency at the place (sticky): "400 MHz", "100,6 MHz". */
const FREQUENCY_AT = /\d{1,5}(?:[.,]\d{1,6})?\s{0,3}(?!mHz)[Mm][Hh][Zz]/y;
/** Two bare numbers with a comma or semicolon between: the start of a peak list with no δ, "170, 128, 21"; not a name's locants, "1,2-dioxane". */
const BARE_RUN = /\d{1,5}\s{0,3}[,;]\s{0,3}[-−]?\d{1,5}(?![\d.])(?!\s{0,3}[Mm][Hh][Zz])(?![-‐][A-Za-z])/y;
/** A bracket that holds one decimal only, a shift written as a label's detail, "C1 (170.5)". */
const BRACKETED_DECIMAL = /\(\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}\s{0,3}\)/y;
/** A whole number with a bracket after it that holds no frequency: "170 (C=O)", "7 (ArH)", or a compound's number, "3 (major isomer)". */
const WEAK_TOKEN = /\d{1,5}\s{0,3}\((?!\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}[Mm][Hh][Zz])/y;
/** The end of a sentence: a full stop with a capital letter, a bracket or the end of the text after it. */
const SENTENCE_END = /\.(?:\s{1,3}[A-Z[]|\s{0,3}$)/y;
/** A short word whose full stop ends no sentence: "ref. TMS", "cf. Lit.", "approx. 5", "Fig. S3" (read on the few characters before the stop). */
const ABBREVIATION = /(?:^|[^A-Za-z])(?:ref|refs|cf|lit|ca|approx|vs|e\.g|i\.e|fig|figs|no|nos|resp|al|temp|conc|soln|sat|aq|equiv|int|ext|std|calcd|obsd)$/i;
/** A word before a number that makes it a compound's number, not a shift: "compound 1.2", "entry 3.1". */
const NAMES_COMPOUND = /(?:^|[^A-Za-z])(?:compound|cmpd|product|entry|sample|isomer|no\.?)\s{1,3}$/i;
/** A unit after a number that makes it no shift: a temperature, concentration, amount, time, percentage or coupling ("25 °C", "0.1 M", "8 Hz"). */
const UNIT_AFTER = /^\s{0,3}-?\s{0,3}(?:°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|m?L(?![A-Za-z])|µL|%|h(?![A-Za-z])|min(?![A-Za-z])|equiv|[Hh][Zz])/;
/** A bracket that is no header: a literature comparison ("(cf. lit. 300 MHz, acetone)"), or one with a coupling in it. */
const NOT_HEADER = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/i;
// (the same, to find every one in one pass: written out as a literal, never built from text)
const NOT_HEADER_ALL = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/gi;
/** Words just before a bracket that make it a literature comparison: "cf. lit. (300 MHz, acetone)". */
const QUALIFIED = /(?:^|[^A-Za-z])(?:cf|lit|see|compare|literature)\.?\s{0,3}$/i;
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
  // (the "(" that no ")" closes: not a bracket)
  const unclosed = new Set<number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') open.push(i);
    else if (text[i] === ')') open.pop();
  }
  for (const i of open) unclosed.add(i);
  let depth = 0;
  for (let i = 0; i < from; i++) { if (text[i] === '(' && !unclosed.has(i)) depth++; else if (text[i] === ')') depth = Math.max(0, depth - 1); }
  const out: Scanned = { end: -1, shift: -1, delta: -1, afterDelta: -1, weak: -1, lastNumber: -1 };
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') {
      if (unclosed.has(i)) continue;
      BRACKETED_DECIMAL.lastIndex = i;
      if (BRACKETED_DECIMAL.test(text)) {
        if (out.shift < 0) out.shift = i;
        if (out.end < 0 && depth === 0) out.end = i;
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
      if (!UNIT_AFTER.test(text.slice(digits, digits + 8)) && !/^(?:19|20)\d\d$/.test(text.slice(i, digits))) out.lastNumber = digits;
      if (depth > 0) { i = digits - 1; continue; }
    }
    if (depth > 0) continue;
    // (a ";" or a line break is a part's end, as the solvent readers split the header: "1H NMR, 400 MHz; acetone; δ …"
    // goes on past it; the full stop of a short word, "ref. TMS", ends no sentence)
    if (ch === '.') {
      SENTENCE_END.lastIndex = i;
      if (out.end < 0 && !/\d/.test(text[i - 1] ?? '') && SENTENCE_END.test(text) && !ABBREVIATION.test(text.slice(Math.max(0, i - 8), i))) out.end = i;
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
    if (ch === ':' && label >= 0 && out.end < 0) { out.end = i; continue; }
    if (/[\d\-−]/.test(ch)) {
      // (a token starts after no letter, digit or point; or glued to a δH or δC heading, "δH7.26")
      const prev = text[i - 1] ?? '';
      if (/[\w.]/.test(prev) && !gluedToDelta(text, i)) continue;
      // (a compound's number, "compound 1.2", "entry 3": no shift)
      if (/\d/.test(ch) && NAMES_COMPOUND.test(text.slice(Math.max(0, i - 12), i))) { while (i + 1 < text.length && /[\d.,]/.test(text[i + 1])) i++; continue; }
      if (/\d/.test(ch) && out.delta >= 0 && out.afterDelta < 0) out.afterDelta = i;
      if (/\d/.test(ch)) {
        WEAK_TOKEN.lastIndex = i;
        if (out.weak < 0 && WEAK_TOKEN.test(text)) out.weak = i;
        BARE_RUN.lastIndex = i;
        if (out.end < 0 && BARE_RUN.test(text)) out.end = i;
      }
      SHIFT_TOKEN.lastIndex = i;
      if (SHIFT_TOKEN.test(text)) { if (out.shift < 0) out.shift = i; if (out.end < 0) out.end = i; }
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
  scanned.set(text, out);
  return out;
}

/** Where the preamble of a report (its label, header and solvent) ends: see `scan`; the text's length when nothing ends it. */
export const preambleEnd = (text: string): number => scan(text).end;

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

let lastHeaders: { text: string; out: ReportHeader[] } | null = null;
/** Every bracket of the report that holds a frequency and is no literature comparison ("(cf. lit. 300 MHz)",
 *  "cf. lit. (300 MHz)", "(cf. lit. (300 MHz, acetone))"), in order. `late`: the shifts stand before it ("1H NMR δ
 *  7.26 (s, 1H) (400 MHz, CDCl3)"): a decimal or a number with a peak's details in brackets, a number after a δ, a
 *  bracketed decimal ("C1 (170.5)"), or, when no number follows the bracket, a whole number with a bracket ("7 (ArH),
 *  2 (CH3) (400 MHz, CDCl3)"). In one pass, and remembered for the last text (a report's readers each ask). */
export function reportHeaders(text: string): ReportHeader[] {
  if (lastHeaders?.text === text) return lastHeaders.out;
  const out: ReportHeader[] = [];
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
      for (let n = 0; outer >= 0 && !no && n < 64; n++, outer = around.get(outer) ?? -1) {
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
      out.push({ index, length: m[0].length, before, freq, after: m[3], late });
    }
    HEADER_ALL.lastIndex = no ? index + 1 : index + m[0].length;
  }
  lastHeaders = { text, out };
  return out;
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
  return frequencyWritten(text.slice(0, preambleEnd(text))) ?? all[0]?.freq.replace(',', '.') ?? null;
}
