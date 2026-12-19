// Outside review of PR #1282 (the NMR report readers of Check NMR Data and the SI Project): the five medium findings,
// one describe for each line of changes/a-nmr-om1282.md, in its order. Each has a test that fails on the code before
// the fix. Reports are written here; no file made by another program is used.
//
// Chemistry source: Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
// Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e. Table 2 (13C in CDCl3): ethyl acetate CO 171.36, CH2 60.49, CH3CO 21.04, CH3 14.19; so the
// carbonyl is a quaternary C, the others CH2 and CH3. Table 1 (1H): the residual CHCl3 of CDCl3 at 7.26 and the
// residual CHD2 of acetone-d6 at 2.05. 2H at 61 MHz and 13C at 101 MHz are the 2H and 13C frequencies of a 400 MHz
// spectrometer (the gyromagnetic ratios: 2H/1H 0.1535, 13C/1H 0.2515).
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { referenceAt } from '../src/chem/nmr/frequency';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { nmrConditions } from '../src/si/spectra';
import { openProject } from './review-batch06-helpers';

const checkShifts = (text: string) => parsePeakLists(text)[0]?.peaks.map((p) => p.value) ?? [];
const siShifts = (text: string) => siNmr.peaks(text).map((p) => p.shift);
async function compoundWith(reports: { nucleus: string; text: string }[]) {
  const { p } = await openProject();
  const c = p.compounds[0];
  c.data.fields = [{ key: 'nmr' }];
  c.data.values = { nmr: reports.map((r, i) => ({ id: `r${i + 1}`, ...r })) };
  return c;
}

const ETHYL_ACETATE = [171.36, 60.49, 21.04, 14.19];

describe('NMR: a carbon shift labeled with a bare C is a shift, not a temperature', () => {
  it('reads a quaternary carbon written "171.36 C" in the SI Project and in Check NMR Data', () => {
    // (two shifts in a bracket with its δ: the bare C made one of them a temperature, and the bracket was then blanked as a header)
    expect(siShifts('13C NMR (CDCl3, δ 171.36 C, 60.49 CH2)')).toEqual([171.36, 60.49]);
    const inBracket = '13C NMR (CDCl3, δ 171.36 C, 60.49 CH2, 21.04 CH3, 14.19 CH3)';
    expect(siShifts(inBracket)).toEqual(ETHYL_ACETATE);
    expect(checkShifts(inBracket)).toEqual(ETHYL_ACETATE);
    const listed = '13C NMR (101 MHz, CDCl3) 171.36 C, 60.49 CH2, 21.04 CH3, 14.19 CH3';
    expect(siShifts(listed)).toEqual(ETHYL_ACETATE);
    expect(checkShifts(listed)).toEqual(ETHYL_ACETATE);
  });
  it('reads whole-number shifts labeled C in a list, and still reads "25 C" as a temperature', () => {
    expect(siShifts('13C NMR (CDCl3, δ 171 C, 60 CH2)')).toEqual([171, 60]);
    expect(siShifts('13C NMR (101 MHz, CDCl3, 25 C) δ 171.36, 60.49, 21.04, 14.19')).toEqual(ETHYL_ACETATE);
    expect(siShifts('13C NMR (101 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19, 25 C')).toEqual(ETHYL_ACETATE);
  });
});

describe('Check NMR Data: conditions after a carbon peak list are no shifts', () => {
  it('leaves out a count of scans or a temperature after the list, in Check NMR Data and the SI Project', () => {
    for (const t of [
      '13C NMR (101 MHz, CDCl3) 171.36, 60.49, 21.04, 14.19; 16 scans',
      '13C NMR (101 MHz, CDCl3) 171.36, 60.49, 21.04, 14.19, 25 °C',
      '13C NMR δ 171.36, 60.49, 21.04, 14.19 (101 MHz, CDCl3), 25.0 °C',
    ]) {
      expect([t, checkShifts(t)]).toEqual([t, ETHYL_ACETATE]);
      expect([t, siShifts(t)]).toEqual([t, ETHYL_ACETATE]);
    }
  });
});

describe('SI Project: a 2H report whose header names only a reference capillary shows no solvent', () => {
  it('does not caption "CDCl3 capillary" as the sample\'s solvent', async () => {
    const t = '2H NMR (61 MHz, CDCl3 capillary) δ 7.26 (s)';
    expect(siNmr.namedSolvent(t)).toBeNull();
    expect(siNmr.solventOf(t)).toBe('');
    const c = await compoundWith([{ nucleus: '2H', text: t }]);
    expect(nmrConditions(c, '2H')).toEqual(['61 MHz', '']);
  });
  it('gives Check NMR Data no solvent for a header that names only a reference', () => {
    expect(parsePeakLists('1H NMR (400 MHz, CDCl3 capillary) δ 2.05 (s, 6H)')[0]?.solvent ?? null).toBeNull();
  });
});

describe('NMR: a long run of letters and digits in a report is read at once', () => {
  it('reads 30,000 letter-digit pairs in time in step with 7,500', () => {
    const read = (n: number) => {
      const t0 = performance.now();
      const text = `1H NMR ${'A1'.repeat(n)}`;
      expect(reportSolvent(text)).toBeNull();
      expect(referenceAt(`${'A1'.repeat(n)} capillary`)).toBe(0);
      return performance.now() - t0;
    };
    read(2000);
    // (four times the text: about four times the time when read in one pass, sixteen when each word walks back to the start)
    const small = read(7500), big = read(30000);
    expect(big).toBeLessThan(9 * small + 150);
  }, 120_000);
});

describe('NMR: "CDCl3 in capillary" and "external reference (TMS, CDCl3)" are references, not the solvent', () => {
  it('reads acetone as the solvent in Check NMR Data and the SI Project', () => {
    for (const t of [
      '1H NMR (400 MHz, acetone, CDCl3 in capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 in a sealed capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, external reference (TMS, CDCl3)) δ 2.05 (s)',
    ]) {
      expect([t, parsePeakLists(t)[0]?.solvent]).toEqual([t, 'acetone-d6']);
      expect([t, siNmr.solventOf(t)]).toEqual([t, 'acetone-d6']);
    }
  });
  it('captions a 2H report with its own solvent, never the bracketed reference', async () => {
    const t = '2H NMR (61 MHz, external reference (TMS, CDCl3)) δ 7.26 (s)';
    expect(siNmr.headerWritten(t)).toBe('');
    // (and the solvent of a bracket with an amount in it, split only outside brackets: "sample (CHCl3, 0.5 mL)")
    expect(siNmr.headerWritten('2H NMR (61 MHz, sample (CHCl3, 0.5 mL)) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.namedSolvent(t)).toBeNull();
    const c = await compoundWith([{ nucleus: '2H', text: t }]);
    expect(nmrConditions(c, '2H')).toEqual(['61 MHz', '']);
  });
});
