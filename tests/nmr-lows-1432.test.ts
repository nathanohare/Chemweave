// NMR report readers: low findings left after PR #1290 (its outside review), one describe for each line of
// changes/a-nmr-1432.md, in its order. Each has a test that fails on the code before the fix. Reports are written here; no
// file made by another program is used.
//
// Chemistry source: Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
// Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e, Table 1 (1H): the residual CHCl3 of CDCl3 at 7.26 and the residual CHD2 of acetone-d6 at 2.05;
// tetramethylsilane (TMS) as the 0 ppm reference. 2H at 61 MHz is the 2H frequency of a 400 MHz spectrometer (the
// gyromagnetic ratios: 2H/1H 0.1535). Hexamethyldisiloxane (HMDSO) and ferrocene stand here only as names written before
// "capillary"; no value of theirs is used.
import { describe, expect, it } from 'vitest';
import { withoutReference } from '../src/chem/nmr/frequency';
import * as siNmr from '../src/si/nmr';
import { nmrNucleus } from '../src/si/spectra';
import type { SiCompound } from '../src/si/project';
import { overBudget } from './matrix';

describe('NMR: a reference written in a bracket after the solvent is left out of the solvent', () => {
  it('reads "acetone-d6 (TMS ref.)" as acetone-d6, with no half bracket', () => {
    expect(withoutReference('acetone-d6 (TMS ref.)')).toBe('acetone-d6');
    expect(withoutReference('acetone-d6 [TMS ref.]')).toBe('acetone-d6');
    expect(siNmr.headerWritten('1H NMR (400 MHz, acetone-d6 (TMS ref.)) δ 2.05 (s)')).toBe('acetone-d6');
  });
  it('keeps the solvent of a bracket around the whole part, never its amount or reference', () => {
    expect(withoutReference('(CDCl3 ref. TMS)')).toBe('CDCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (0.5 mL, ref. TMS)) δ 7.26 (s)')).toBe('CHCl3');
  });
});

describe('NMR: the solvent of a 2H report written in nested brackets', () => {
  it('captions every solvent of "sample (CHCl3, CH2Cl2)"', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, sample (CHCl3, CH2Cl2)) δ 7.26 (s)')).toBe('CHCl3, CH2Cl2');
  });
  it('captions the solvent of a bracket around the whole part, never its amount or extra brackets', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, (CHCl3, 0.5 mL)) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR ((CHCl3)) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, ((CHCl3))) δ 7.26 (s)')).toBe('CHCl3');
    // (a formula's own brackets stay)
    expect(siNmr.headerWritten('2H NMR (61 MHz, (CH3)2SO) δ 2.50 (s)')).toBe('(CH3)2SO');
  });
});

describe('NMR: the solvent of a 2H report with no bracketed header', () => {
  it('captions CHCl3 in "2H NMR, 61 MHz, CHCl3, external reference (TMS, CDCl3)", never the reference', () => {
    expect(siNmr.headerWritten('2H NMR, 61 MHz, CHCl3, external reference (TMS, CDCl3), δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR, 61 MHz, external reference (TMS, CDCl3), δ 7.26 (s)')).toBe('');
    expect(siNmr.headerWritten('2H NMR, 61 MHz, of 3a-d5, δ 7.26 (s)')).toBe('');
  });
  it('reads a long preamble of spaces in time in step with its length', () => {
    // (a fixed budget far above the few milliseconds the work takes; a walk that went back over the spaces at each one
    // took seconds)
    const { result, problems } = overBudget(() => siNmr.headerWritten(`2H NMR ${' '.repeat(40000)}(x)y`), { ms: 500 });
    expect(result).toBe('');
    expect(problems).toEqual([]);
  });
});

describe('NMR: a capillary of another reference compound is no solvent of the sample', () => {
  it('stops at HMDSO, ferrocene or another reference named before "capillary"', () => {
    expect(withoutReference('acetone-d6 with HMDSO capillary')).toBe('acetone-d6');
    expect(withoutReference('acetone-d6 with ferrocene capillary')).toBe('acetone-d6');
    expect(withoutReference('acetone-d6 (hexamethyldisiloxane capillary)')).toBe('acetone-d6');
    // (still walks back over plain words to the solvent of the capillary itself)
    expect(withoutReference('acetone-d6, CDCl3 in a sealed capillary')).toBe('acetone-d6');
    expect(withoutReference('CDCl3 in NMR capillary')).toBe('');
  });
});

describe('NMR: a δ with its nucleus in a header is no solvent', () => {
  it('captions CHCl3 in "(61 MHz, δ2H, CHCl3)"', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ2H, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ 2H, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
  });
});

describe('SI Project: an Other NMR spectrum of a compound with a decoupled report', () => {
  it('takes 29Si from a report of 29Si{1H}', () => {
    const c = { data: { fields: [{ key: 'nmr' }], values: { nmr: [{ id: 'r1', nucleus: '1H', text: '' }, { id: 'r2', nucleus: '29Si{1H}', text: '' }] } } } as unknown as SiCompound;
    expect(nmrNucleus({ type: 'Other NMR', file: 'spectrum.pdf' }, c)).toBe('29Si');
  });
});
