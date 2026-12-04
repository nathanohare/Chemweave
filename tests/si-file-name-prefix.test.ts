// @vitest-environment jsdom
//
// A spectrum file named for the Supporting Information, "SI13C.pdf", names its 13C spectrum
// (coordinators #470): "SI" right before the mass number is a word, not S and I in a formula.
// File names and report are made up. Nuclei follow IUPAC NMR nomenclature (2001),
// Pure Appl. Chem. 73, 1795–1818.

import { describe, expect, it } from 'vitest';
import { guessSpectrum } from '../src/ui/si-mode';
import { headerParts, nmrNucleus, nucleiInFileName } from '../src/si/spectra';
import type { SiCompound } from '../src/si/project';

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
  it('prefers a named nucleus to a compound number after a separated SI prefix', () => {
    expect(guessSpectrum('batch_SI13c_1H.pdf')).toBe('1H');
    expect(guessSpectrum('run_SI11b_13C.pdf')).toBe('13C');
    expect(guessSpectrum('batch_si13c_1H.png')).toBe('1H');
    expect(nmrNucleus({ file: 'batch_SI2H_15N.pdf', type: 'Other NMR' })).toBe('15N');
  });
  it('uses the report for Other NMR when a name after SI contains indicated hydrogen', () => {
    // 2H-azirine uses indicated hydrogen (IUPAC Blue Book, 2013, "Indicated hydrogen").
    const c: SiCompound = {
      kind: 'compound', id: 'example', folder: 'example', sectionId: 'section', schemeId: null,
      data: { fields: [{ key: 'nmr' }], values: { nmr: [{ nucleus: '15N' }] } },
    };
    for (const file of ['SI2H-azirine.pdf', 'batch_si2H-azirine.svg']) {
      expect(headerParts(c, { file, type: 'Other NMR' }, '3a', 1), file).toEqual(['3a — 15N NMR']);
    }
    expect(nmrNucleus({ file: 'SI2H NMR.pdf', type: 'Other NMR' }, c)).toBe('2H');
    // (with no report, a file typed as Other NMR still reads its 2H, as "3a_2H-cdcl3.pdf" does)
    expect(nmrNucleus({ file: 'SI2H-cdcl3.pdf', type: 'Other NMR' })).toBe('2H');
  });
  it('SI run on from a formula is not the word', () => {
    for (const n of ['C6H5SI13C.pdf', 'CH3SI19F.pdf', 'Me3si13C.pdf', '2si13C.pdf']) expect(nucleiInFileName(n), n).toEqual([]);
    // (subscript digits are a formula's too)
    expect(guessSpectrum('C₆H₅SI13C_19F.pdf')).toBe('19F');
    expect(nucleiInFileName('SI1H-indole.pdf')).toEqual([]);
    expect(nucleiInFileName('SI13C{1H}.pdf')[0]).toBe('13C');
  });
});
