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

/** The header of a report, "(400 MHz, CDCl3)": the first bracket that holds a frequency before the
 *  first shift (before the first δ, or right after it, as in "δH (400 MHz, CDCl3) 7.26"), so a
 *  frequency in brackets later in the text ("(cf. lit. 300 MHz, acetone)") is never taken for it.
 *  [index, length] of the match in the text, `before` and `after` the frequency inside it, and the
 *  frequency as written. One reader for Check NMR Data and the SI Project checks. */
export function reportHeader(text: string): { index: number; length: number; before: string; freq: string; after: string } | null {
  const d = text.indexOf('δ');
  const found = (m: RegExpExecArray, shift: number) => ({ index: m.index + shift, length: m[0].length, before: m[1], freq: m[2], after: m[3] });
  if (d < 0) { const m = HEADER.exec(text); return m ? found(m, 0) : null; }
  const early = HEADER.exec(text.slice(0, d));
  if (early) return found(early, 0);
  // (a header right after the δ and its H or C: "δH (400 MHz, CDCl3) 7.26 (s, 1H)")
  const rest = text.slice(d + 1), late = HEADER.exec(rest);
  return late && /^\s*[HC]?\s*$/.test(rest.slice(0, late.index)) ? found(late, d + 1) : null;
}
