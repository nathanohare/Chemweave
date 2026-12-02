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
});
