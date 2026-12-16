// The spectrometer frequency in a report: one reader for Check NMR Data, the SI Project checks and
// the spectrum captions, so they spell it the same way.
//
// MHz is written MHz, MHZ, mhz or Mhz; "mHz" is millihertz (a thousandth of a hertz, SI prefix m), which no
// NMR report means, so it is left alone. The literals below spell this out as `(?!mHz)[Mm][Hh][Zz]`
// (no ignore-case flag, which would make the lookahead refuse every spelling); other files write the same
// token in their own literals, since a pattern is never built from text (docs/developers.md).

/** A frequency with its unit, after no digit or point: "400 MHz", "125.75 MHz", "125,75 MHZ", "(CDCl3,400 MHz)". [1] before it, [2] the number as written. */
export const FREQUENCY = /(^|[^\d.])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz]/;

/** The first frequency a report gives, as digits with a decimal point ("400", "125.75"), or null. */
export function frequencyWritten(text: string): string | null {
  const m = FREQUENCY.exec(text);
  if (!m) return null;
  // (after a comma that follows a digit, "1,400,13 MHz", the number is a group's: its comma is no decimal point)
  const grouped = m[1] === ',' && /\d/.test(text[m.index - 1] ?? '');
  return grouped ? m[2].split(',')[0] : m[2].replace(',', '.');
}

/** The text with a bracket that holds a frequency, "(400 MHz, CDCl3)", taken out (one level of brackets inside it, as the header is read). */
export const withoutFrequencyBrackets = (text: string): string => text.replace(/\((?:[^()]|\([^()]*\))*\)/g, (g) => (/(?!mHz)[Mm][Hh][Zz]/.test(g) ? '' : g));

/** Every frequency outside brackets ("13C NMR, 100.6 MHz, 170.5"), each handed to `found` as a number, and its place left as a space. */
export function withoutFrequencies(text: string, found?: (mhz: number) => void): string {
  return text.replace(/(^|[^\d.,])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz]\b/g, (_w, pre: string, f: string) => {
    found?.(Number(f.replace(',', '.')));
    return `${pre} `;
  });
}

/** A report's header, "(400 MHz, CDCl3)" or "(CDCl3, 400MHz)", with one level of brackets inside it ("(400 MHz, (CD3)2SO)"): [1] the text before the frequency, [2] the frequency as written, [3] the text after it. One reader for Check NMR Data and the SI Project checks.
 *  (the text before the frequency ends in no digit or point, so "(12345 MHz)" is no 2345 MHz header) */
export const HEADER = /\(((?:(?:[^()]|\([^()]*\))*?(?:[^()\d.]|\([^()]*\)))??)(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz]((?:[^()]|\([^()]*\))*)\)/;
// (the same, to find every header in one pass: built from the literal above, never from text)
const HEADER_ALL = new RegExp(HEADER.source, 'g');

/** A shift-like token, which ends the preamble of a report where no δ or colon does, read where it starts (sticky):
 *  a decimal number that is no frequency, coupling, temperature, concentration, amount or time ("7.26", "170,5", not
 *  "400.1 MHz", "25.0 °C", "0.1 M"), or a whole number with a peak's details in brackets after it ("2 (s, 3H)", "128
 *  (2C)", "7 (d, J = 8 Hz)"; not a compound's number, "3 (major isomer)"). Every gap is bounded. */
const SHIFT_TOKEN = /[-−]?(?:\d{1,5}[.,]\d{1,6}(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))|\d{1,5}(?=\s{0,3}\(\s{0,3}(?:\d{1,3}\s{0,3}[A-Z](?![a-z])|(?:br\.?\s{0,3}|app\.?\s{0,3})?[sdtqpmh]{1,6}(?![A-Za-z])|J(?![A-Za-z]))))/y;
/** A bracket that is no header: a literature comparison ("(cf. lit. 300 MHz, acetone)"), or one with a coupling in it. */
const NOT_HEADER = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/i;
/** Words just before a bracket that make it a literature comparison: "cf. lit. (300 MHz, acetone)". */
const QUALIFIED = /(?:^|[^A-Za-z])(?:cf|lit|see|compare|literature)\.?\s{0,3}$/i;
/** A δ heading with the frequency after it, "δC, 100.6 MHz,": part of the preamble. */
const DELTA_FREQUENCY = /^[HC]?\s{0,3}[,:]?\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}(?!mHz)[Mm][Hh][Zz]/;

/** Where the preamble of a report ends (`end`) and its first shift stands (`shift`; the text's length when none),
 *  in one pass. Only what comes after the first "NMR" label is read (a "Rf 0.35" or "0.25 g" before it is no shift),
 *  and only outside brackets: the preamble ends at the first δ (also the math italic 𝛿; but a δ heading with its
 *  frequency, "δC, 100.6 MHz, 170.5", is part of it), the first shift-like token, or, after the label, the first
 *  colon that does not follow the label at once ("13C NMR: 100.6 MHz, acetone, δ …" goes on past "NMR:"). */
function scan(text: string): { end: number; shift: number } {
  const label = text.search(/NMR/i);
  let from = 0;
  if (label >= 0) {
    from = label + 3;
    // (a colon straight after the label, "13C NMR:", is the label's own)
    let j = from;
    while (j < text.length && j - from < 4 && /\s/.test(text[j])) j++;
    if (text[j] === ':') from = j + 1;
  }
  let depth = 0;
  for (let i = 0; i < from; i++) { if (text[i] === '(') depth++; else if (text[i] === ')') depth = Math.max(0, depth - 1); }
  let end = -1, shift = -1;
  for (let i = from; i < text.length && shift < 0; i++) {
    const ch = text[i];
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth > 0) continue;
    if (ch === 'δ' || text.startsWith('𝛿', i)) {
      const after = i + (ch === 'δ' ? 1 : 2);
      const f = DELTA_FREQUENCY.exec(text.slice(after, after + 40));
      if (f && end < 0) { i = after + f[0].length - 1; continue; }
      if (end < 0) end = i;
      continue;
    }
    if (ch === ':' && label >= 0 && end < 0) { end = i; continue; }
    if (/[\d\-−]/.test(ch)) {
      // (a token starts after no letter, digit or point; or glued to a δH or δC heading, "δH7.26")
      const prev = text[i - 1] ?? '';
      const glued = (prev === 'H' || prev === 'C') && (text[i - 2] === 'δ' || text.slice(i - 3, i - 1) === '𝛿');
      if (!glued && /[\w.]/.test(prev)) continue;
      SHIFT_TOKEN.lastIndex = i;
      if (SHIFT_TOKEN.test(text)) { shift = i; if (end < 0) end = i; }
    }
  }
  return { end: end < 0 ? text.length : end, shift: shift < 0 ? text.length : shift };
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
 *  "cf. lit. (300 MHz)", "(cf. lit. (300 MHz, acetone))"), in order. `late`: some shift stands before it ("1H NMR δ
 *  7.26 (s, 1H) (400 MHz, CDCl3)"). In one pass, and remembered for the last text (a report's readers each ask). */
export function reportHeaders(text: string): ReportHeader[] {
  if (lastHeaders?.text === text) return lastHeaders.out;
  const out: ReportHeader[] = [];
  const { shift } = scan(text);
  let around: Map<number, number> | null = null;
  HEADER_ALL.lastIndex = 0;
  for (let m = HEADER_ALL.exec(text); m; m = HEADER_ALL.exec(text)) {
    const index = m.index;
    let no = NOT_HEADER.test(m[0]) || QUALIFIED.test(text.slice(Math.max(0, index - 24), index));
    if (!no) {
      // (inside a bracket that is a literature comparison itself)
      around ??= enclosing(text);
      const outer = around.get(index) ?? -1;
      if (outer >= 0) no = NOT_HEADER.test(text.slice(Math.max(outer + 1, index - 200), index)) || QUALIFIED.test(text.slice(Math.max(0, outer - 24), outer));
    }
    if (!no) out.push({ index, length: m[0].length, before: m[1], freq: m[2], after: m[3], late: shift < index });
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
