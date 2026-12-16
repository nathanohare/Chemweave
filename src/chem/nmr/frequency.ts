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
export const withoutFrequencyBrackets = (text: string): string => text.replace(/\((?:[^()]|\([^()]*\))*\)/g, (g) => (/(?!mHz)[Mm][Hh][Zz]/.test(g) ? '' : g));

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

/**
 * The text with a note on which compound a report is of, "of 3 (major isomer)", "for compound 3 (major)", taken out,
 * where it stands before the first δ or decimal shift (a note of letters in its brackets only, so a peak's details
 * are never one), its place left as a space: the number in it is no shift. Every part is bounded, so a long text is
 * read in one pass. One reader for Check NMR Data and the SI Project checks. Outside review of PR #1244.
 */
export function withoutHeadingNote(text: string): string {
  const end = text.search(/δ|\d[.,]\d+(?!\d)(?!\s*[Mm][Hh][Zz])/);
  const head = end < 0 ? text : text.slice(0, end);
  return head.replace(/\b(?:of|for)\s{1,3}(?:(?:compound|product|spectrum|sample|isomer|mixture)\s{1,3}){0,2}[A-Za-z]{0,2}\d{1,3}[a-z]?\s{0,3}\([A-Za-z][A-Za-z ,;+/=-]{0,60}\)/gi, ' ') + (end < 0 ? '' : text.slice(end));
}

/** A report's header, "(400 MHz, CDCl3)" or "(CDCl3, 400MHz)", with one level of brackets inside it ("(400 MHz, (CD3)2SO)"): [1] the text before the frequency, [2] the frequency as written, [3] the text after it. One reader for Check NMR Data and the SI Project checks. */
export const HEADER = /\(((?:[^()]|\([^()]*\))*?)(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz]((?:[^()]|\([^()]*\))*)\)/;

/** A shift-like token, which ends the preamble of a report where no δ or colon does: a decimal number that
 *  is no frequency ("7.26", "170,5"), or a whole number with a bracket after it ("2 (s, 3H)"). [1] what stands before it. */
const SHIFT_AT = /(^|[^\w.])[-−]?(?:\d+[.,]\d+(?!\d)(?!\s*[Mm][Hh][Zz])|\d+(?=\s*\())/;
/** A bracket that is no header: a literature comparison, a multiplicity group ("(s, 1H)", "(d, J = 8 Hz)"). */
const NOT_HEADER = /\b(?:cf|lit|ref|see|compare|literature)\b|\d\s*H\s*[,)]|\bJ\s*=/i;

/** Where the preamble of a report (its label, header and solvent) ends: at the first δ (also the math
 *  italic 𝛿), the first shift-like token, or, outside brackets, the first colon after "NMR" ("1H NMR, 400
 *  MHz, acetone: 7.26 (s, 1H)"); the text's length when none. */
export function preambleEnd(text: string): number {
  let at = text.length;
  const d = text.search(/[δ𝛿]/u);
  if (d >= 0) at = d;
  const m = SHIFT_AT.exec(text);
  if (m && m.index + m[1].length < at) at = m.index + m[1].length;
  const nmr = text.search(/NMR/i);
  if (nmr >= 0 && nmr < at) {
    let depth = 0;
    for (let i = nmr; i < at; i++) {
      const ch = text[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ':' && depth === 0) { at = i; break; }
    }
  }
  return at;
}

export interface ReportHeader { index: number; length: number; before: string; freq: string; after: string; late: boolean }

/** Every bracket of the report that holds a frequency and is no literature comparison or multiplicity group,
 *  in order. `late`: some shift stands before it ("1H NMR δ 7.26 (s, 1H) (400 MHz, CDCl3)"). */
export function reportHeaders(text: string): ReportHeader[] {
  const out: ReportHeader[] = [];
  for (let pos = 0; pos < text.length;) {
    const m = HEADER.exec(text.slice(pos));
    if (!m) break;
    const index = pos + m.index;
    // (not a number of more digits than a frequency has, "(12345 MHz, CDCl3)", whose last four the lazy text before
    // it would leave: FREQUENCY reads none after a digit or point either; outside review of PR #1244)
    // (a thousands group, "(1,000 MHz, CDCl3)", is the frequency whole, as frequencyWritten reads it)
    let before = m[1], freq = m[2];
    if (before.endsWith(',')) {
      const c = afterComma(text, index + before.length, freq);
      if (c.whole) { before = before.slice(0, before.length - c.lead.length - 1); freq = c.value; }
    }
    if (!NOT_HEADER.test(m[0]) && !/[\d.]$/.test(m[1])) out.push({ index, length: m[0].length, before, freq, after: m[3], late: SHIFT_AT.test(text.slice(0, index)) });
    pos = index + 1;
  }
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
 *  ("13C NMR, 100.6 MHz, δ 170.5"); never one after the shifts ("cf. lit. 300 MHz"). */
export function reportFrequency(text: string): string | null {
  const head = reportHeader(text);
  return head ? head.freq.replace(',', '.') : frequencyWritten(text.slice(0, preambleEnd(text)));
}
