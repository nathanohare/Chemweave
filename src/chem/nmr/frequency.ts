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
    if (!NOT_HEADER.test(m[0])) out.push({ index, length: m[0].length, before: m[1], freq: m[2], after: m[3], late: SHIFT_AT.test(text.slice(0, index)) });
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
