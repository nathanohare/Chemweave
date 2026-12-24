// Outside review of PR #1282 (the NMR report readers of Check NMR Data and the SI Project): the five medium findings and
// the review of their fix, one describe for each line of changes/a-nmr-om1282.md, in its order. Each has a test that
// fails on the code before the fix. Reports are written here; no file made by another program is used.
//
// Chemistry source: Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
// Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e. Table 2 (13C in CDCl3): ethyl acetate CO 171.36, CH2 60.49, CH3CO 21.04, CH3 14.19; so the
// carbonyl is a quaternary C, the others CH2 and CH3. Table 1 (1H): the residual CHCl3 of CDCl3 at 7.26 and the
// residual CHD2 of acetone-d6 at 2.05; Table 2 (13C in acetone-d6): the solvent's own CO 206.26 and CD3 29.84. 2H at 61 MHz and 13C at 101 MHz are the 2H and 13C frequencies of a 400 MHz
// spectrometer (the gyromagnetic ratios: 2H/1H 0.1535, 13C/1H 0.2515).
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { referenceAt, withoutReference } from '../src/chem/nmr/frequency';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { nmrConditions } from '../src/si/spectra';
import { openProject } from './review-batch06-helpers';
import { overBudget } from './matrix';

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
  it('reads whole-number shifts labeled C in a list, "25 C" too, and one in the header as a temperature', () => {
    expect(siShifts('13C NMR (CDCl3, δ 171 C, 60 CH2)')).toEqual([171, 60]);
    expect(siShifts('13C NMR (101 MHz, CDCl3, 25 C) δ 171.36, 60.49, 21.04, 14.19')).toEqual(ETHYL_ACETATE);
    expect(siShifts('13C NMR (101 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19, 25 C')).toEqual([...ETHYL_ACETATE, 25]);
  });
  it('reads a whole-number "N C" as a shift anywhere in a list with carbon labels: last, after a line break, beside a Cq', () => {
    // (whole numbers, the ethyl acetate shifts of Fulmer et al. rounded: 171 C, 60 CH2, 21 CH3, 14 CH3)
    const whole = [171, 60, 21, 14];
    for (const t of [
      '13C NMR (101 MHz, CDCl3) δ 60 CH2, 21 CH3, 14 CH3, 171 C',
      '13C NMR (101 MHz, CDCl3) δ 171 C\n60 CH2\n21 CH3\n14 CH3',
      '13C NMR (101 MHz, CDCl3) δ 171 C, 60 Cq, 21 CH3, 14 CH3',
      '13C NMR (101 MHz, CDCl3) δ 171 C; 60 CH2; 21 CH3; 14 C',
    ]) {
      const want = t.includes('δ 60') ? [60, 21, 14, 171] : whole;
      expect([t, siShifts(t)]).toEqual([t, want]);
      expect([t, checkShifts(t)]).toEqual([t, want]);
    }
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
  it('reads "25 C" before a frequency in the header, and "25 °C" before a time or a concentration, as a temperature, in both readers', () => {
    for (const t of [
      '13C NMR (101 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19, 25 °C, 3.5 h',
      '13C NMR (101 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19, 25 °C, 0.1 M',
      '13C NMR (25 C, 100.61 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19',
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
    // (also with the capillary in brackets, and a reference written after the header)
    for (const t of ['1H NMR (400 MHz, CDCl3 (capillary)) δ 2.05 (s, 6H)', '1H NMR (400 MHz) external reference (TMS, CDCl3) δ 2.05 (s, 6H)']) {
      expect([t, parsePeakLists(t)[0]?.solvent ?? null]).toEqual([t, null]);
      expect([t, siNmr.solventOf(t)]).toEqual([t, '']);
    }
  });
  it('captions no solvent for a 2H reference written in brackets or after the header', async () => {
    for (const t of ['2H NMR (61 MHz, CDCl3 (capillary)) δ 7.26 (s)', '2H NMR (61 MHz) external reference (TMS, CDCl3) δ 7.26 (s)']) {
      const c = await compoundWith([{ nucleus: '2H', text: t }]);
      expect([t, nmrConditions(c, '2H')]).toEqual([t, ['61 MHz', '']]);
    }
  });
});

describe('NMR: a long run of letters and digits in a report is read at once', () => {
  // (fixed budgets, not a ratio of two timings: the code before the fix took about 27 s for 30,000 pairs, this about
  // 50 ms; the budgets leave room for a machine many times slower)
  it('reads 30,000 letter-digit pairs within a fixed budget', () => {
    const run = overBudget(() => {
      expect(reportSolvent(`1H NMR ${'A1'.repeat(30000)}`)).toBeNull();
      expect(referenceAt(`${'A1'.repeat(30000)} capillary`)).toBe(0);
    }, { ms: 3000 });
    expect(run.problems).toEqual([]);
  }, 120_000);
  it('reads 100,000 brackets around a solvent and a reference within a fixed budget', () => {
    // (each "(" once: a trim of the brackets left before the reference that tried each one again took over 10 s)
    const nested = `${'('.repeat(100000)}CDCl3${')'.repeat(100000)} ref. TMS`;
    const run = overBudget(() => {
      expect(withoutReference(nested)).toBe(`${'('.repeat(100000)}CDCl3${')'.repeat(100000)}`);
      reportSolvent(`1H NMR ${nested} δ 7.26 (s)`);
      siNmr.namedSolvent(`1H NMR ${nested} δ 7.26 (s)`);
      parsePeakLists(`1H NMR ${nested} δ 7.26 (s)`);
    }, { ms: 4000 });
    expect(run.problems).toEqual([]);
  }, 120_000);
});

describe('NMR: "CDCl3 in capillary" and "external reference (TMS, CDCl3)" are references, not the solvent', () => {
  it('reads acetone as the solvent in Check NMR Data and the SI Project', () => {
    for (const t of [
      '1H NMR (400 MHz, acetone, CDCl3 in capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 in a sealed capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, external reference (TMS, CDCl3)) δ 2.05 (s)',
      // (the capillary in brackets or after a slash, the linking word before it, square brackets)
      '1H NMR (400 MHz, acetone, CDCl3 (capillary)) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 / capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 inside a capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 in a flame-sealed capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 in an NMR capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, CDCl3 as capillary) δ 2.05 (s)',
      '1H NMR (400 MHz, acetone, external reference [TMS, CDCl3]) δ 2.05 (s)',
      // (and a reference outside a bracketed header: no frequency in the bracket, or no bracket at all)
      '1H NMR (acetone, external reference (TMS, CDCl3)) δ 2.05 (s)',
      '1H NMR, 400 MHz, acetone, external reference (TMS, CDCl3), δ 2.05 (s)',
    ]) {
      expect([t, parsePeakLists(t)[0]?.solvent]).toEqual([t, 'acetone-d6']);
      expect([t, siNmr.solventOf(t)]).toEqual([t, 'acetone-d6']);
    }
  });
  it('still reads the sample\'s solvent named after a reference word later in the report', () => {
    // (a reference inside the sample, an internal standard, leaves the solvent named with it the sample's)
    for (const t of ['1H NMR δ 7.26 (s, 1H) (TMS as internal standard in CDCl3)', '1H NMR spectrum referenced to TMS in CDCl3: δ 7.26 (s, 1H)']) {
      expect([t, siNmr.solventOf(t)]).toEqual([t, 'CDCl3']);
    }
  });
  it('still reads the solvent of a header with no frequency and brackets inside it', () => {
    for (const [t, want] of [
      ['13C NMR ((CD3)2CO, 25 °C) δ 206.26, 29.84', 'acetone-d6'],
      ['1H NMR ((CD3)2SO, 298 K) δ 2.50 (s)', 'DMSO-d6'],
      ['1H NMR (CDCl3 (0.03% TMS), 298 K) δ 7.26 (s)', 'CDCl3'],
      ['1H NMR (25 °C (298 K), CDCl3) δ 7.26 (s)', 'CDCl3'],
      ['1H NMR (CDCl3, TMS (0 ppm)) δ 7.26 (s)', 'CDCl3'],
      ['1H NMR (DMSO-d6 (2.50 ppm)) δ 2.50 (s)', 'DMSO-d6'],
    ]) {
      expect([t, parsePeakLists(t)[0]?.solvent]).toEqual([t, want]);
      expect([t, siNmr.solventOf(t)]).toEqual([t, want]);
    }
  });
  it('captions a 2H report with its own solvent, never the bracketed reference', async () => {
    const t = '2H NMR (61 MHz, external reference (TMS, CDCl3)) δ 7.26 (s)';
    expect(siNmr.headerWritten(t)).toBe('');
    expect(siNmr.namedSolvent(t)).toBeNull();
    const c = await compoundWith([{ nucleus: '2H', text: t }]);
    expect(nmrConditions(c, '2H')).toEqual(['61 MHz', '']);
  });
});

describe('Check NMR Data: a carbon list of whole-number shifts is read', () => {
  it('reads whole-number shifts with carbon labels after the header, and whole numbers after a δ, as the SI Project does', () => {
    // (the ethyl acetate shifts of Fulmer et al. rounded to whole numbers)
    const whole = [171, 60, 21, 14];
    for (const t of [
      '13C NMR (101 MHz, CDCl3) 171 C, 60 CH2, 21 CH3, 14 CH3',
      '13C NMR (101 MHz, CDCl3) δ 171 C, 60 CH2, 21 CH3, 14 CH3',
      '13C NMR (101 MHz, CDCl3) δ 171, 60, 21, 14',
    ]) {
      expect([t, checkShifts(t)]).toEqual([t, whole]);
      expect([t, siShifts(t)]).toEqual([t, whole]);
    }
  });
});

describe('SI Project: a 2H header bracket with an amount in it captions its solvent', () => {
  it('reads "sample (CHCl3, 0.5 mL)" part by part, with no stray bracket', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, sample (CHCl3, 0.5 mL)) δ 7.26 (s)')).toBe('CHCl3');
  });
});

// The outside review of the fix (PR #1290): its findings, each a repair of the fix above. Residual 1H shifts from Fulmer et
// al. Table 1: acetone-d6 2.05, DMSO-d6 2.50, CD3OD 3.31, CDCl3 7.26, HDO in D2O 4.79, and 1,2-dichloroethane 3.73 (in
// CDCl3); 13C as above (ethyl acetate).
describe('NMR readers: the outside review of the fix (PR #1290)', () => {
  it('keeps a bracketed deuteration with a hyphen whole in the preamble, "[D6]-acetone" and "[D4]-methanol"', () => {
    expect(reportSolvent('1H NMR, 400 MHz, [D6]-acetone, δ 2.05 (s)')?.solvent).toBe('acetone-d6');
    expect(reportSolvent('1H NMR (400 MHz) [D4]-methanol δ 3.31 (s)')).toMatchObject({ solvent: 'CD3OD', written: '[D4]-methanol' });
  });
  it('reads "CDCl3 (capillary)" and "CDCl3 [capillary]" after the header as a reference, not the solvent', () => {
    for (const t of ['1H NMR, 400 MHz, acetone, CDCl3 (capillary), δ 2.05 (s)', '1H NMR, 400 MHz, acetone, CDCl3 [capillary] δ 2.05 (s)']) {
      expect([t, reportSolvent(t)?.solvent]).toEqual([t, 'acetone-d6']);
      expect([t, siNmr.solventOf(t)]).toEqual([t, 'acetone-d6']);
    }
  });
  it('stops at TMS when walking back from "capillary", and drops the linking word left before the cut', () => {
    expect(withoutReference('CDCl3 with TMS capillary')).toBe('CDCl3');
    expect(withoutReference('DMSO-d6 (TMS capillary)')).toBe('DMSO-d6');
    expect(withoutReference('CDCl3 (TMS capillary)')).toBe('CDCl3');
    expect(withoutReference('acetone with CDCl3 capillary')).toBe('acetone');
    expect(withoutReference('acetone with CDCl3 in capillary')).toBe('acetone');
    expect(reportSolvent('1H NMR (400 MHz, DMSO-d6 (TMS capillary)) δ 2.50 (s)')?.solvent).toBe('DMSO-d6');
    expect(reportSolvent('1H NMR (400 MHz, CDCl3 with TMS capillary) δ 7.26 (s)')?.solvent).toBe('CDCl3');
  });
  it('takes a reference out of a later bracket only, so the solvent after it is read and a peak note stays closed', () => {
    expect(siNmr.namedSolvent('1H NMR δ 7.26 (s, 1H, capillary) 2.50 (s, 3H) in DMSO-d6')?.name).toBe('DMSO-d6');
    expect(siNmr.namedSolvent('1H NMR δ 4.79 (br s, exchanges in D2O, external lock) 7.26 (s)')).toBeNull();
  });
  it('reads a whole number with a bare C after a list of whole numbers, or with an assignment, as a shift', () => {
    // (Fulmer et al. ethyl acetate rounded: 60 CH2, 21 CH3CO, 14 CH3, 171 CO)
    for (const t of ['13C NMR (101 MHz, CDCl3) δ 60, 21, 14, 171 C', '13C NMR (101 MHz, CDCl3) δ 60, 21, 14, 171 C (C=O)']) {
      expect([t, siShifts(t)]).toEqual([t, [60, 21, 14, 171]]);
      expect([t, checkShifts(t)]).toEqual([t, [60, 21, 14, 171]]);
    }
  });
  it('reads carbon labels written with Unicode subscripts, "CH₂", "CH₃", in the SI Project', () => {
    expect(siShifts('13C NMR (101 MHz, CDCl₃) δ 60 CH₂, 21 CH₃, 14 C')).toEqual([60, 21, 14]);
    expect(siShifts('13C NMR (CDCl₃, δ 60 CH₂, 171 C)')).toEqual([60, 171]);
  });
  it('reads a number with a bare C after a list as a shift, "14.19 CH3; 25 C", "…, 25.0 C" (the maintainer, 2026-12-24), but none after a late header', () => {
    const labelled = '13C NMR (101 MHz, CDCl3) δ 171.36 C, 60.49 CH2, 21.04 CH3, 14.19 CH3; 25 C';
    expect(checkShifts(labelled)).toEqual([...ETHYL_ACETATE, 25]);
    expect(siShifts(labelled)).toEqual([...ETHYL_ACETATE, 25]);
    const decimal = '13C NMR (101 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19, 25.0 C';
    expect(checkShifts(decimal)).toEqual([...ETHYL_ACETATE, 25]);
    expect(siShifts(decimal)).toEqual([...ETHYL_ACETATE, 25]);
    expect(siShifts('13C NMR δ 7 (ArH), 2 (CH3) (400 MHz, CDCl3), 25.0 C')).toEqual([7, 2]);
  });
  it('reads a count of signals after a carbon list as no shift', () => {
    expect(checkShifts('13C NMR (101 MHz, CDCl3) δ 171.36, 60.49, 21.04, 14.19; 4 signals')).toEqual(ETHYL_ACETATE);
  });
  it('reads a whole-number carbon list after ", δ", and one that starts "171 C, 60.49", in Check NMR Data', () => {
    expect(checkShifts('13C NMR (101 MHz, CDCl3), δ 171, 60, 21, 14')).toEqual([171, 60, 21, 14]);
    expect(checkShifts('13C NMR (101 MHz, CDCl3) δ 171 C, 60.49, 21.04, 14.19')).toEqual([171, 60.49, 21.04, 14.19]);
  });
  it('reads a long run of commas inside a bracket within a fixed budget', () => {
    // (the trailing-sign trim of each part was quadratic: about 1.3 s for 30,000 commas, so over 10 s for 100,000)
    const run = overBudget(() => {
      reportSolvent(`1H NMR, (${','.repeat(100000)})X δ 7.26 (s)`);
      reportSolvent(`1H NMR, (${','.repeat(100000)}X)X δ 7.26 (s)`);
    }, { ms: 3000 });
    expect(run.problems).toEqual([]);
  }, 120_000);
  it('captions a 2H header with a locant in its bracket, or a reference after an amount, by its solvent alone', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, sample (1,2-dichloroethane, 0.5 mL)) δ 3.73 (s)')).toBe('1,2-dichloroethane');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (0.5 mL, ref. TMS)) δ 7.26 (s)')).toBe('CHCl3');
  });
});
