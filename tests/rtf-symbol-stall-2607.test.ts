// A long SYMBOL field instruction is read once, not again for every blank piece of its result.
import { describe, expect, it } from 'vitest';
import { readRtf } from '../src/io/rtf';

describe('a SYMBOL field with a long instruction and many blank pieces in its result', () => {
  it('opens quickly, and still shows its character', () => {
    const inst = 'SYMBOL 183 ' + '"x" '.repeat(30_000);
    const rtf = `{\\rtf1\\ansi{\\field{\\*\\fldinst ${inst}}{\\fldrslt ${"\\'20\\b0 ".repeat(20_000)}}}\\par}`;
    const t = performance.now();
    const { doc } = readRtf(new TextEncoder().encode(rtf));
    expect(performance.now() - t).toBeLessThan(3000);
    expect(doc.runs.map((r) => r.text).join('').trim().length).toBeGreaterThan(0);
  });
});
