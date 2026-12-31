// The spaces an equation field's result starts with wait until something follows them. Many blank fields in one, side by
// side or one in another, are read in step with their number: neither the waiting spaces nor the fields round them are
// gone through again for each.
import { describe, expect, it } from 'vitest';
import { readRtf } from '../src/io/rtf';

const N = 40_000, BLANK = '{\\field{\\fldrslt {}  ';
const inEquation = (result: string): string => `{\\rtf1\\ansi before{\\field{\\*\\fldinst EQ \\\\f(1,2)}{\\fldrslt {}  ${result}}} after\\par}`;
const read = (rtf: string): { text: string; ms: number } => {
  const bytes = new TextEncoder().encode(rtf), t = performance.now();
  const { doc } = readRtf(bytes);
  return { ms: performance.now() - t, text: doc.runs.map((r) => r.text ?? '').join('') };
};

describe('an equation field with many blank fields in its result', () => {
  const shapes: [string, (n: number, last?: string) => string][] = [
    ['side by side', (n, last = '') => `${BLANK}}}`.repeat(n) + last],
    ['one in another', (n, last = '') => BLANK.repeat(n) + last + '}}'.repeat(n)],
    ['side by side, deep in fields with no spaces', (n, last = '') => '{\\field{\\fldrslt '.repeat(n / 2) + `${BLANK}}}`.repeat(n / 2) + last + '}}'.repeat(n / 2)],
  ];
  for (const [name, fields] of shapes) {
    it(`opens quickly: ${name}`, () => {
      expect(read(inEquation(fields(N))).ms).toBeLessThan(2500);
    }, 60_000);

    it(`keeps every space before text that follows them, past a thousand too: ${name}`, () => {
      // (two spaces in each)
      const n = 3000, blanks = 2 * (1 + (name.includes('deep') ? n / 2 : n));
      expect(read(inEquation(fields(n, 'x'))).text).toBe(`before${' '.repeat(blanks)}x after`);
    });
  }
});
