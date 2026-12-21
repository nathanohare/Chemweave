// NMR report readers: low findings left after PR #1315, one describe for each line of changes/a-analysis-1446.md, in its
// order, then a guard for shapes that were checked and already read right. Each describe has a test that fails on the code
// before the fix. Reports are written here; no file made by another program is used.
//
// Chemistry source: Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
// Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e: Table 1 (1H): the residual CHCl3 of CDCl3 at 7.26, the residual CHD2 of acetone-d6 at 2.05, the
// residual of DMSO-d6 at 2.50, toluene in CDCl3 at 7.17-7.25 (ArH) and 2.36 (CH3) (written rounded, 7 and 2); Table 2
// (13C, CDCl3): ethyl acetate at 171.36 and 60.49. 2H at 61 MHz is the frequency of a 400 MHz spectrometer (the
// gyromagnetic ratios: 2H/1H 0.1535). Hexamethyldisiloxane (HMDSO) stands here only as the name of a reference.
import { describe, expect, it } from 'vitest';
import { reportFrequency } from '../src/chem/nmr/frequency';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { parsePeakLists } from '../src/chem/nmr/check';
import * as siNmr from '../src/si/nmr';

/** The shifts Check NMR Data reads in a report, list by list. */
const checked = (text: string): number[][] => parsePeakLists(text).map((l) => l.peaks.map((p) => p.value));
/** The shifts the SI Project reads in a report. */
const read = (text: string): number[] => siNmr.peaks(text).map((p) => p.shift);

describe('NMR: a condition written after a δ in the header is no solvent', () => {
  it('reads "δ 25 °C" as a condition, so the solvent after it is the one written', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ 25 °C, CHCl3) δ 7.26')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ 298 K, CHCl3) δ 7.26')).toBe('CHCl3');
    // (a shift's name or unit was already none)
    expect(siNmr.headerWritten('2H NMR (61 MHz, δ Cl, CHCl3) δ 7.26')).toBe('CHCl3');
  });
});

describe('NMR: solvents in a square bracket after a word are read one by one', () => {
  it('reads "sample [CHCl3, CH2Cl2]" as the two solvents', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, sample [CHCl3, CH2Cl2]) δ 7.26')).toBe('CHCl3, CH2Cl2');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 [0.5 mL]) δ 7.26')).toBe('CHCl3');
  });
});

describe('NMR: a solvent with a second solvent in its bracket is read as the two', () => {
  it('reads "CHCl3 (CH2Cl2, 0.5 mL)" as "CHCl3, CH2Cl2", never the amount', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (CH2Cl2, 0.5 mL)) δ 7.26')).toBe('CHCl3, CH2Cl2');
  });
  it('leaves a bracket with no second solvent as written', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (anhydrous)) δ 7.26')).toBe('CHCl3 (anhydrous)');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (0.5 mL)) δ 7.26')).toBe('CHCl3');
  });
});

describe('NMR: Check NMR Data reads no compound number as a shift', () => {
  it('leaves out "compound 1.2" before the list', () => {
    expect(checked('of compound 1.2: 171.36, 60.49')).toEqual([[171.36, 60.49]]);
    expect(checked('13C NMR of compound 1.2: 171.36, 60.49')).toEqual([[171.36, 60.49]]);
    // (the SI Project already read it so)
    expect(read('13C NMR of compound 1.2: 171.36, 60.49')).toEqual([171.36, 60.49]);
  });
});

describe('NMR: a literature comparison in brackets before the shifts gives no solvent or frequency', () => {
  const report = '1H NMR; cf. lit. (300 MHz, acetone); δ 7.26 (s)';
  it('reads neither the 300 MHz nor the acetone of "cf. lit. (300 MHz, acetone)"', () => {
    expect(reportSolvent(report)).toBeNull();
    expect(reportFrequency(report)).toBeNull();
    expect(siNmr.solventOf(report)).toBe('');
    expect(siNmr.headerWritten('2H NMR; cf. lit. (61 MHz, CHCl3); δ 7.26 (s)')).toBe('');
    expect(siNmr.headerWritten('2H NMR; cf. lit. (CHCl3); δ 7.26 (s)')).toBe('');
  });
  it('still reads the report\'s own header beside it', () => {
    expect(reportSolvent('1H NMR (400 MHz, CDCl3; cf. lit. (300 MHz, acetone)) δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(reportFrequency('1H NMR (400 MHz, CDCl3) δ 7.26 (s); cf. lit. (300 MHz, acetone)')).toBe('400');
  });
});

describe('NMR: one shift in a δ bracket with its own details is read', () => {
  it('reads "(δ 171.36 (s))" after the header', () => {
    expect(read('13C NMR (101 MHz, CDCl3) (δ 171.36 (s))')).toEqual([171.36]);
  });
});

describe('NMR: a solvent ratio in a δ header is no shift', () => {
  it('leaves out the 9 and 1 of "CDCl3/CD3OD 9:1"', () => {
    expect(read('13C NMR (δ, ppm, CDCl3/CD3OD 9:1, 25 °C): 171.36, 60.49')).toEqual([171.36, 60.49]);
  });
});

describe('NMR: a compound number before the header is no shift when nothing ends the preamble', () => {
  it('reads "13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60" as 171 and 60', () => {
    expect(read('13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60')).toEqual([171, 60]);
    expect(checked('13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60')).toEqual([[171, 60]]);
  });
});

describe('NMR: a header after the shifts with a full stop after it keeps the shifts', () => {
  it('reads the shifts before "(400 MHz, CDCl3)." and before "(400 MHz, CDCl3), 2019."', () => {
    expect(read('1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3).')).toEqual([7, 2]);
    expect(checked('1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3), 2019.')).toEqual([[7, 2]]);
    expect(read('1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3), 2019.')).toEqual([7, 2]);
  });
});

describe('NMR: a line break between the parts of a preamble', () => {
  it('reads the solvent on the line after the frequency', () => {
    expect(reportSolvent('1H NMR, 400 MHz\nCDCl3, δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(siNmr.solventOf('1H NMR, 400 MHz\nCDCl3, δ 7.26 (s)')).toBe('CDCl3');
    expect(siNmr.headerWritten('2H NMR, 61 MHz\nCHCl3, δ 7.26 (s)')).toBe('CHCl3');
  });
});

describe('NMR: a solvent in a capillary later in the report is no solvent of the sample (checked, already right)', () => {
  const named = (t: string) => siNmr.namedSolvent(t)?.name ?? null;
  it('leaves out "CDCl3 in a PTFE capillary" and keeps the sample\'s solvent beside it', () => {
    expect(named('1H NMR (400 MHz) δ 7.26 (s, 1H, exchanges; CDCl3 in a PTFE capillary)')).toBeNull();
    expect(named('1H NMR (400 MHz) δ 7.26 (s, 1H), exchanges; CDCl3 in a PTFE capillary')).toBeNull();
    expect(named('1H NMR (400 MHz) δ 2.50 (s). Measured in DMSO-d6 with CDCl3 in a PTFE capillary.')).toBe('DMSO-d6');
    expect(named('1H NMR (400 MHz) δ 2.50 (s). CDCl3 in a PTFE capillary; sample in DMSO-d6.')).toBe('DMSO-d6');
  });
  it('reads the solvent of "acetone-d6 with HMDSO capillary"', () => {
    expect(named('1H NMR (400 MHz) δ 2.05 (s, 6H). acetone-d6 with HMDSO capillary')).toBe('acetone-d6');
    expect(named('1H NMR (400 MHz) δ 2.50 (s). Run in DMSO-d6 (HMDSO capillary).')).toBe('DMSO-d6');
  });
});
