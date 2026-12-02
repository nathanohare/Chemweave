// @vitest-environment jsdom
//
// A spectrum file named for the Supporting Information, "SI13C.pdf", names its 13C spectrum
// (coordinators #470): "SI" right before the mass number is a word, not S and I in a formula.
// File names only; no chemistry values.

import { describe, expect, it } from 'vitest';
import { guessSpectrum } from '../src/ui/si-mode';
import { nucleiInFileName } from '../src/si/spectra';

describe('"SI" before a nucleus in a file name (coordinators #470)', () => {
  it('SI13C.pdf is a 13C spectrum', () => {
    expect(nucleiInFileName('SI13C.pdf')).toEqual(['13C']);
    expect(guessSpectrum('SI13C.pdf')).toBe('13C');
    expect(guessSpectrum('si31P.pdf')).toBe('31P');
    expect(guessSpectrum('3a_SI19F.pdf')).toBe('19F');
  });
  it('Si (silicon) and other two-letter runs before a number are still not words', () => {
    expect(nucleiInFileName('Si13C.pdf')).toEqual([]);
    expect(nucleiInFileName('Cl13C.pdf')).toEqual([]);
  });
  it('a compound\'s number right after SI is used only when nothing else is named, as at the start', () => {
    for (const [n, want] of [['SI13c_1H.pdf', '1H'], ['si13c_1H.pdf', '1H'], ['SI11b_13C.pdf', '13C'], ['SI1h_13C.pdf', '13C'], ['SI2H_13C.pdf', '13C'], ['SI13c.pdf', '13C']] as const) {
      expect(guessSpectrum(n), n).toBe(want);
    }
  });
  it('SI run on from a formula is not the word', () => {
    for (const n of ['C6H5SI13C.pdf', 'CH3SI19F.pdf', 'Me3si13C.pdf', '2si13C.pdf']) expect(nucleiInFileName(n), n).toEqual([]);
    expect(nucleiInFileName('SI1H-indole.pdf')).toEqual([]);
    expect(nucleiInFileName('SI13C{1H}.pdf')[0]).toBe('13C');
  });
});
