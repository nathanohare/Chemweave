// A SYMBOL field instruction far longer than any real one is not looked through again for every blank
// piece of its result, nor when another field sits between the pieces.
import { describe, expect, it } from 'vitest';
import { readRtf } from '../src/io/rtf';

describe('a SYMBOL field with a long instruction and many blank pieces in its result', () => {
  it('opens quickly', () => {
    const inst = 'SYMBOL 183 ' + '"x" '.repeat(30_000);
    const rtf = `{\\rtf1\\ansi{\\field{\\*\\fldinst ${inst}}{\\fldrslt ${"\\'20\\b0 {\\field{\\*\\fldinst X}{\\fldrslt }}".repeat(4_000)}}}\\par}`;
    const t = performance.now();
    readRtf(new TextEncoder().encode(rtf));
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
