// NMR report readers: low findings left after PR #1290 (its outside review), one describe for each line of
// changes/a-nmr-1432.md, in its order. Each has a test that fails on the code before the fix. Reports are written here; no
// file made by another program is used.
//
// Chemistry source: Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
// Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e, Table 1 (1H): the residual CHCl3 of CDCl3 at 7.26 and the residual CHD2 of acetone-d6 at 2.05;
// tetramethylsilane (TMS) as the 0 ppm reference; Table 2 (13C, CDCl3): ethyl acetate at 171.36, 60.49, 21.04 and 14.19
// (171.36 written rounded, 171), 1,2-dichloroethane at 43.50. 2H at 61 MHz is the 2H frequency of a 400 MHz spectrometer (the
// gyromagnetic ratios: 2H/1H 0.1535). Hexamethyldisiloxane (HMDSO) and ferrocene stand here only as names written before
// "capillary"; no value of theirs is used.
import { describe, expect, it } from 'vitest';
import { withoutReference } from '../src/chem/nmr/frequency';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { parsePeakLists } from '../src/chem/nmr/check';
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
    expect(withoutReference('((CDCl3 ref. TMS))')).toBe('CDCl3');
    expect(withoutReference('(acetone-d6 (TMS ref.))')).toBe('acetone-d6');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (0.5 mL, ref. TMS)) δ 7.26 (s)')).toBe('CHCl3');
  });
  it('keeps the solvent written in the bracket before the reference', () => {
    expect(withoutReference('sample (CDCl3, TMS ref.)')).toBe('sample (CDCl3)');
    expect(withoutReference('sample (CHCl3 ref. TMS)')).toBe('sample (CHCl3)');
    expect(withoutReference('sample (CHCl3 (0.5 mL) ref. TMS)')).toBe('sample (CHCl3 (0.5 mL))');
    expect(reportSolvent('1H NMR (400 MHz, sample (CDCl3, TMS ref.)) δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(reportSolvent('1H NMR (400 MHz, 3a (CDCl3, referenced to TMS)) δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, sample (CHCl3 ref. TMS)) δ 7.26 (s)')).toBe('CHCl3');
  });
  it('reads the solvent of a preamble with no bracketed header in Check NMR Data', () => {
    expect(reportSolvent('1H NMR, 400 MHz, CDCl3 (TMS ref.), δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(reportSolvent('1H NMR, 400 MHz, acetone-d6 (TMS ref.), δ 2.05 (s)')?.solvent).toBe('acetone-d6');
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
  it('captions only a known solvent or a formula, and Y of "X in Y"', () => {
    for (const part of ['3a-d5', 'compound 3a-d5', 'd5', 'Me3Si derivative', 'isomer A2', 'Bruker AV400', 'D1 = 2 s', 'T1 corrected']) {
      expect(siNmr.headerWritten(`2H NMR, 61 MHz, ${part}, δ 7.26 (s)`), part).toBe('');
    }
    for (const part of ['sample 3b in CHCl3', 'sample in CHCl3', '0.1 M in CHCl3', '4-d2 in CHCl3']) {
      expect(siNmr.headerWritten(`2H NMR, 61 MHz, ${part}, δ 7.26 (s)`), part).toBe('CHCl3');
    }
    expect(siNmr.headerWritten('2H NMR, 61 MHz, C6D5CD3 as internal standard, CHCl3, δ 7.26 (s)')).toBe('CHCl3');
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
  it('reads a reference compound in any case', () => {
    expect(withoutReference('acetone-d6 with Tms capillary')).toBe('acetone-d6');
    expect(withoutReference('acetone-d6 with Tsp capillary')).toBe('acetone-d6');
    expect(withoutReference('acetone-d6 with TETRAMETHYLSILANE capillary')).toBe('acetone-d6');
    expect(reportSolvent('1H NMR (400 MHz, acetone-d6 with Dss capillary) δ 2.05 (s)')?.solvent).toBe('acetone-d6');
  });
  it('stops at a solvent named before "capillary", with no linking or filler word left', () => {
    expect(withoutReference('acetone-d6 in a THF capillary')).toBe('acetone-d6');
    expect(withoutReference('acetone-d6 in a DMSO capillary')).toBe('acetone-d6');
    expect(reportSolvent('1H NMR (400 MHz, acetone-d6 in a DMSO capillary) δ 2.05 (s)')?.solvent).toBe('acetone-d6');
  });
  it('walks over a capillary\'s material or make, never taking it for a reference compound', () => {
    expect(withoutReference('CDCl3 in a PTFE capillary')).toBe('');
    expect(withoutReference('CDCl3 in a WILMAD capillary')).toBe('');
    expect(reportSolvent('1H NMR (400 MHz, CDCl3 in a PTFE capillary) δ 7.26 (s)')).toBeNull();
    expect(siNmr.headerWritten('2H NMR (61 MHz, CDCl3 in a PTFE capillary) δ 7.26 (s)')).toBe('');
    expect(siNmr.headerWritten('2H NMR (61 MHz, H2O with D2O in a sealed FEP capillary) δ 4.79 (s)')).toBe('H2O');
  });
});

describe('NMR: a δ with its nucleus in a header is no solvent', () => {
  it('captions CHCl3 in "(61 MHz, δ2H, CHCl3)"', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ2H, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ 2H, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
  });
  it('reads a nucleus in superscripts, with two letters, or in brackets after δ', () => {
    for (const d of ['δ²H', 'δ29Si', 'δ7Li', 'δ(2H)', 'δ{2H}', 'δ(D)']) {
      expect(siNmr.headerWritten(`2H NMR (61 MHz, ${d}, CHCl3) δ 7.26 (s)`), d).toBe('CHCl3');
    }
  });
});

describe('SI Project: an Other NMR spectrum of a compound with a decoupled report', () => {
  it('takes 29Si from a report of 29Si{1H}', () => {
    const c = { data: { fields: [{ key: 'nmr' }], values: { nmr: [{ id: 'r1', nucleus: '1H', text: '' }, { id: 'r2', nucleus: '29Si{1H}', text: '' }] } } } as unknown as SiCompound;
    expect(nmrNucleus({ type: 'Other NMR', file: 'spectrum.pdf' }, c)).toBe('29Si');
  });
  it('takes the nucleus of a report written in superscripts, with spaces, a hyphen or after "NMR"', () => {
    const of = (nucleus: string) => ({ data: { fields: [{ key: 'nmr' }], values: { nmr: [{ id: 'r1', nucleus: '1H', text: '' }, { id: 'r2', nucleus, text: '' }] } } } as unknown as SiCompound);
    for (const n of ['²⁹Si{¹H}', '29Si-{1H}', '29Si{1H} NMR', '29Si{1H}{31P}']) expect(nmrNucleus({ type: 'Other NMR', file: 'spectrum.pdf' }, of(n)), n).toBe('29Si');
    expect(nmrNucleus({ type: 'Other NMR', file: 'spectrum.pdf' }, of('77Se { 1H }'))).toBe('77Se');
    // (a 2D report names no 1D nucleus)
    expect(nmrNucleus({ type: 'Other NMR', file: 'spectrum.pdf' }, of('29Si-1H HMBC'))).toBeNull();
  });
});

describe('SI Project: a reference compound written "as internal standard" is no solvent of a 2H report', () => {
  it('captions CHCl3 in "(61 MHz, C6D6 as internal standard, CHCl3)"', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, C6D6 as internal standard, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
  });
});

describe('Check NMR Data: a name\'s locants are no start of a peak list', () => {
  it('reads 43.50 only of "1,2-dichloroethane: 43.50"', () => {
    const lists = parsePeakLists('13C NMR (101 MHz, CDCl3) 1,2-dichloroethane: 43.50');
    expect(lists.map((l) => l.peaks.map((p) => p.value))).toEqual([[43.5]]);
  });
});

describe('NMR: a peak list after a semicolon', () => {
  it('reads the first shift of "(101 MHz, CDCl3); 171, 60.49, 21.04, 14.19"', () => {
    const text = '13C NMR (101 MHz, CDCl3); 171, 60.49, 21.04, 14.19';
    expect(parsePeakLists(text).map((l) => l.peaks.map((p) => p.value))).toEqual([[171, 60.49, 21.04, 14.19]]);
    expect(siNmr.peaks(text).map((p) => p.shift)).toEqual([171, 60.49, 21.04, 14.19]);
  });
});
