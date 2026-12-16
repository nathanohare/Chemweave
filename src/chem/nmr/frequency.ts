// The spectrometer frequency in a report: one reader for Check NMR Data, the SI Project checks and
// the spectrum captions, so they spell it the same way.
//
// MHz is written MHz, MHZ, mhz or Mhz; "mHz" is millihertz (a thousandth of a hertz, SI prefix m), which no
// NMR report means, so it is left alone. The literals below spell this out as `(?!mHz)[Mm][Hh][Zz]`
// (no ignore-case flag, which would make the lookahead refuse every spelling); other files write the same
// token in their own literals, since a pattern is never built from text (docs/developers.md).

/** A frequency with its unit, after no digit, point or comma: "400 MHz", "125.75 MHz", "125,75 MHZ". [1] before it, [2] the number as written. */
export const FREQUENCY = /(^|[^\d.,])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz]\b/;

/** The first frequency a report gives, as digits with a decimal point ("400", "125.75"), or null. */
export function frequencyWritten(text: string): string | null {
  const m = FREQUENCY.exec(text);
  return m ? m[2].replace(',', '.') : null;
}

/** The text with a bracket that holds a frequency, "(400 MHz, CDCl3)", taken out. */
export const withoutFrequencyBrackets = (text: string): string => text.replace(/\([^)]*(?!mHz)[Mm][Hh][Zz][^)]*\)/g, '');

/** Every frequency outside brackets ("13C NMR, 100.6 MHz, 170.5"), each handed to `found` as a number, and its place left as a space. */
export function withoutFrequencies(text: string, found?: (mhz: number) => void): string {
  return text.replace(/(^|[^\d.,])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz]\b/g, (_w, pre: string, f: string) => {
    found?.(Number(f.replace(',', '.')));
    return `${pre} `;
  });
}
