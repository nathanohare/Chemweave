// The spaces an equation field's result starts with wait until something follows them. Many blank fields in one, side by
// side or one in another, are read in step with their number: neither the waiting spaces nor the fields round them are
// gone through again for each.
import { describe, expect, it } from 'vitest';
import { machineSlowness } from './hostile-input';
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
      expect(read(inEquation(fields(N))).ms).toBeLessThan(2500 * machineSlowness());
    }, 60_000);

    it(`keeps the order, size and tracked change of the spaces, past a thousand too: ${name}`, () => {
      const looks = ['\\fs20 ', '\\fs24 ', '\\fs28\\deleted '];
      let k = 0;
      // (each blank field's spaces in the next of the looks)
      const rtf = inEquation(fields(3000, 'x')).replace(/\{\\fldrslt \{\} {2}/g, (w) => (k++ ? `{\\fldrslt\\plain${looks[(k - 2) % 3]} ` : w));
      const { doc } = readRtf(new TextEncoder().encode(rtf));
      const spaces = doc.runs.filter((r) => /^ +x?$/.test(r.text ?? ''));
      expect(spaces.length).toBe(k - 1);
      expect(spaces.slice(-3).map((r) => [r.size, !!r.rev])).toEqual([[10, false], [12, false], [14, true]]);
    });

    it(`keeps every space before text that follows them, past a thousand too: ${name}`, () => {
      // (two spaces in each)
      const n = 3000, blanks = 2 * (1 + (name.includes('deep') ? n / 2 : n));
      expect(read(inEquation(fields(n, 'x'))).text).toBe(`before${' '.repeat(blanks)}x after`);
    });
  }

  it('opens quickly with them in its instruction', () => {
    const rtf = `{\\rtf1\\ansi{\\field{\\*\\fldinst EQ \\\\f(1,2)${'{\\field}'.repeat(3 * N)}}{\\fldrslt x}}\\par}`;
    expect(read(rtf)).toMatchObject({ text: 'x' });
    expect(read(rtf).ms).toBeLessThan(2500 * machineSlowness());
  }, 60_000);

  // (a field that ends hidden, so that it shows no equation)
  it('puts the spaces of a field in a caption number\'s result before the number', () => {
    const eq = (code: string, result: string, end = ''): string => `{\\field{\\*\\fldinst EQ \\\\f(${code})}{\\fldrslt ${result}}${end}}`;
    const { doc } = readRtf(new TextEncoder().encode(`{\\rtf1\\ansi before${eq('1,2', `{\\field{\\*\\fldinst SEQ Figure}{\\fldrslt {${eq('3,4', '{}  ', '\\v')}}}}`)} after\\par}`));
    expect(doc.runs.map((r) => (r.obj ? 'object' : r.text))).toEqual(['before  ', 'object', ' after']);
  });
});
