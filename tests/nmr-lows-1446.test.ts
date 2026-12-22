// NMR report readers: low findings left after PR #1315, one describe for each line of changes/a-analysis-1446.md, in its
// order, then a guard for shapes that were checked and already read right. Each describe has a test that fails on the code
// before the fix. Reports are written here; no file made by another program is used.
//
// Chemistry source: Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
// Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e: Table 1 (1H): the residual CHCl3 of CDCl3 at 7.26, the residual CHD2 of acetone-d6 at 2.05, the
// residual of DMSO-d6 at 2.50, toluene in CDCl3 at 7.17-7.25 (ArH) and 2.36 (CH3) (written rounded, 7 and 2); Table 2
// (13C, CDCl3): ethyl acetate at 171.36 and 60.49. 2H at 61 MHz is the frequency of a 400 MHz spectrometer (the
// gyromagnetic ratios: 2H/1H 0.1535). Table 1 also: ethyl acetate in CDCl3 at 4.12 (q), 2.05 (s) and 1.26 (t); Table 2:
// its 21.04 and 14.19, and CDCl3 itself at 77.16; Table 1: CD2Cl2's residual at 5.32. Hexamethyldisiloxane (HMDSO)
// stands here only as the name of a reference.
import { describe, expect, it } from 'vitest';
import { reportFrequency } from '../src/chem/nmr/frequency';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { parsePeakLists } from '../src/chem/nmr/check';
import * as siNmr from '../src/si/nmr';
import { nmrConditions } from '../src/si/spectra';
import { allWarnings } from '../src/si/checks';
import { fp } from '../src/si/pyrepr';
import type { SiCompound } from '../src/si/project';
import { openProject } from './review-batch06-helpers';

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
  it('leaves the same solvent by another name, a mixture with it, or an insert\'s or lock\'s solvent as written (rule-6 review)', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (chloroform)) δ 7.26')).toBe('CHCl3 (chloroform)');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (CHCl3/CH2Cl2)) δ 7.26')).toBe('CHCl3 (CHCl3/CH2Cl2)');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3 (CDCl3 insert)) δ 7.26')).toBe('CHCl3 (CDCl3 insert)');
  });
  const caption = (solvent: string) => siNmr.headerWritten(`2H NMR (61 MHz, ${solvent}) δ 7.26`);
  it('tells a protiated formula from the deuterated solvent (outside review of PR #1333)', () => {
    expect(caption('H2O (D2O, MeOH, 0.5 mL)')).toBe('H2O, D2O, MeOH');
    expect(caption('H2O (water)')).toBe('H2O (water)');
  });
  it('leaves the bracket as written when any item of it is an insert\'s or a reference\'s (outside review of PR #1333)', () => {
    expect(caption('CHCl3 (D2O, coaxial insert)')).toBe('CHCl3 (D2O, coaxial insert)');
  });
  it('repeats no solvent by its bracketed formula, and leaves out the words and amounts around the second (outside review of PR #1333)', () => {
    expect(caption('(CH3)2SO (DMSO)')).toBe('(CH3)2SO (DMSO)');
    expect(caption('CHCl3 (with D2O)')).toBe('CHCl3, D2O');
    expect(caption('CHCl3 (10% CDCl3)')).toBe('CHCl3, CDCl3');
    expect(caption('CHCl3 (10% chloroform)')).toBe('CHCl3 (10% chloroform)');
    expect(caption('CHCl3 (CH2Cl2/MeOH 9:1)')).toBe('CHCl3, CH2Cl2/MeOH 9:1');
    expect(caption('CHCl3 (1,2-dichloroethane)')).toBe('CHCl3, 1,2-dichloroethane');
  });
});

describe('NMR: Check NMR Data reads no compound number as a shift', () => {
  it('leaves out "compound 1.2" before the list', () => {
    expect(checked('of compound 1.2: 171.36, 60.49')).toEqual([[171.36, 60.49]]);
    expect(checked('13C NMR of compound 1.2: 171.36, 60.49')).toEqual([[171.36, 60.49]]);
    // (the SI Project already read it so)
    expect(read('13C NMR of compound 1.2: 171.36, 60.49')).toEqual([171.36, 60.49]);
  });
  it('keeps a shift after "isomer", "sample" or "entry" inside the list (rule-6 review)', () => {
    expect(checked('13C NMR (101 MHz, CDCl3) δ 171.36 (C=O), 60.49; minor isomer 21.04, 14.19')).toEqual([[171.36, 60.49, 21.04, 14.19]]);
    expect(checked('1H NMR (400 MHz, CDCl3) δ: cis isomer 4.12 (q, 2H); trans isomer 1.26 (t, 3H)')).toEqual([[4.12, 1.26]]);
    expect(checked('1H NMR δ 7.26 (s, 1H), 2.05 (s, 3H); major isomer 4.12 (q, 2H), 1.26 (t, 3H)')).toEqual([[7.26, 2.05, 4.12, 1.26]]);
    expect(checked('13C NMR δ 171.36, sample 21.04')).toEqual([[171.36, 21.04]]);
  });
  it('keeps such a shift when it ends the report with a period or a bracket (outside review of PR #1333)', () => {
    expect(checked('13C NMR (101 MHz, CDCl3) δ 171.36, 60.49; minor isomer 21.04.')).toEqual([[171.36, 60.49, 21.04]]);
    expect(checked('13C NMR (101 MHz, CDCl3): 171.36, 60.49; minor isomer 21.04.')).toEqual([[171.36, 60.49, 21.04]]);
    expect(checked('13C NMR: minor isomer 171.36.')).toEqual([[171.36]]);
    expect(checked('13C NMR (δ minor isomer 171.36)')).toEqual([[171.36]]);
    // (still a compound's number before the list)
    expect(checked('13C NMR of compound 1.2. 171.36, 60.49')).toEqual([[171.36, 60.49]]);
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
  it('still reads a bracket after "see" or a bare "lit" in a sentence (rule-6 review)', () => {
    expect(reportFrequency('1H NMR, see (400 MHz, CDCl3): 7.26 (s)')).toBe('400');
    expect(reportSolvent('1H NMR, see (400 MHz, CDCl3): 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(reportFrequency('1H NMR (see SI; 400 MHz, CDCl3) δ 7.26 (s)')).toBe('400');
    expect(reportSolvent('1H NMR (see SI; 400 MHz, CDCl3) δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(reportFrequency('1H NMR (see below, 400 MHz) δ 7.26 (s)')).toBe('400');
    expect(reportSolvent('spectrum matched lit (CDCl3) δ 7.26')?.solvent).toBe('CDCl3');
    expect(siNmr.solventOf('spectrum matched lit (CDCl3) δ 7.26')).toBe('CDCl3');
  });
  it('reads no "cf. lit (…)" with no period after "lit" (outside review of PR #1333)', () => {
    const bare = '1H NMR; cf. lit (300 MHz, acetone); δ 7.26 (s)';
    expect(reportSolvent(bare)).toBeNull();
    expect(reportFrequency(bare)).toBeNull();
    expect(siNmr.solventOf(bare)).toBe('');
  });
  it('still reads a header that starts with a note in brackets of its own (outside review of PR #1333)', () => {
    const noted = '1H NMR ((cf. Fig. 2), 400 MHz, CDCl3) δ 7.26 (s)';
    expect(reportFrequency(noted)).toBe('400');
    expect(reportSolvent(noted)?.solvent).toBe('CDCl3');
    expect(siNmr.solventOf(noted)).toBe('CDCl3');
    expect(reportFrequency('1H NMR ((cf. lit. 300 MHz, acetone)); δ 7.26 (s)')).toBeNull();
  });
});

describe('NMR: one shift in a δ bracket with its own details is read', () => {
  it('reads "(δ 171.36 (s))" after the header', () => {
    expect(read('13C NMR (101 MHz, CDCl3) (δ 171.36 (s))')).toEqual([171.36]);
  });
  it('still blanks a δ bracket whose one number has a reference after it (rule-6 review)', () => {
    expect(read('13C NMR (δ 77.16 (CDCl3 as reference)): 171.36, 60.49')).toEqual([171.36, 60.49]);
    expect(read('13C NMR (δ 77.16 (ref. CDCl3)): 171.36, 60.49')).toEqual([171.36, 60.49]);
  });
  it('takes no literature comparison\'s one shift for a measured peak (outside review of PR #1333)', () => {
    expect(read('13C NMR; cf. lit. (δ 171.36 (s))')).toEqual([]);
    expect(read('1H NMR; cf. lit. (δ 7.26 (s, 1H))')).toEqual([]);
    expect(read('13C NMR; cf. lit. (101 MHz, CDCl3); (δ 171.36 (s))')).toEqual([171.36]);
  });
  it('knows a reference by whole words only, never "preferred" or "reflux" (outside review of PR #1333)', () => {
    expect(read('1H NMR (δ 7.26 (s, preferred conformer))')).toEqual([7.26]);
    expect(read('1H NMR (δ 7.26 (s, after reflux))')).toEqual([7.26]);
    expect(read('1H NMR (δ 7.26 (s, referenced))')).toEqual([]);
  });
  it('reads a decimal comma as one shift (outside review of PR #1333)', () => {
    expect(read('13C NMR (101 MHz, CDCl3) (δ 171,36 (s))')).toEqual([171.36]);
    expect(read('1H NMR (400 MHz, CDCl3) (δ 7,26 (s, 1H))')).toEqual([7.26]);
  });
});

describe('NMR: a solvent ratio in a δ header is no shift', () => {
  it('leaves out the 9 and 1 of "CDCl3/CD3OD 9:1"', () => {
    expect(read('13C NMR (δ, ppm, CDCl3/CD3OD 9:1, 25 °C): 171.36, 60.49')).toEqual([171.36, 60.49]);
  });
  it('takes no label\'s or shift\'s colon for a ratio, and reads no ratio as shifts (rule-6 review)', () => {
    expect(read('13C NMR (δ 171.36:60.49)')).toEqual([171.36, 60.49]);
    expect(read('13C NMR (101 MHz, CDCl3) (δ 171.36: 60.49)')).toEqual([171.36, 60.49]);
    expect(read('13C NMR (δ, entry 3: 171.36, 60.49)')).toEqual(expect.arrayContaining([171.36, 60.49]));
    expect(read('13C NMR (CDCl3, δ C1: 171.36, C2: 60.49)')).toEqual(expect.arrayContaining([171.36, 60.49]));
  });
});

describe('NMR: a compound number before the header is no shift when nothing ends the preamble', () => {
  it('reads "13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60" as 171 and 60', () => {
    expect(read('13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60')).toEqual([171, 60]);
    expect(checked('13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60')).toEqual([[171, 60]]);
  });
  it('reads a late header\'s shifts from the NMR label on, never a number before the label (rule-6 review)', () => {
    expect(read('Compound 1: 1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3). Mp 120 °C.')).toEqual([7, 2]);
    expect(read('mp 85. 13C NMR 171 (C=O), 60 (CH2) (101 MHz, CDCl3).')).toEqual([171, 60]);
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
    expect(reportSolvent('1H NMR, 400 MHz, 25 °C\nCDCl3, δ 7.26 (s)')?.solvent).toBe('CDCl3');
  });
  it('keeps a name or formula broken over two lines whole (rule-6 review)', () => {
    expect(siNmr.headerWritten('1H NMR (400 MHz, DMSO-\nd6) δ 2.50 (s)')).toBe('DMSO-\nd6');
    expect(siNmr.headerWritten('1H NMR (400 MHz, methylene\nchloride-d2) δ 5.32 (s)')).toBe('methylene\nchloride-d2');
    expect(siNmr.headerWritten('1H NMR (400 MHz, CDCl3/\nCD3OD 9:1) δ 7.26 (s)')).toBe('CDCl3/\nCD3OD 9:1');
    expect(siNmr.headerWritten('1H NMR (400 MHz, dimethyl\nsulfoxide-d6) δ 2.50 (s)')).toBe('dimethyl\nsulfoxide-d6');
    expect(reportSolvent('1H NMR (400 MHz, CDCl3\ncapillary, DMSO-d6) δ 2.50 (s)')?.solvent).toBe('DMSO-d6');
    expect(reportSolvent('1H NMR (400 MHz, external reference\nCDCl3, DMSO-d6) δ 2.50 (s)')?.solvent).toBe('DMSO-d6');
    expect(siNmr.headerWritten('1H NMR (400 MHz, CDCl3\ncapillary, DMSO-d6) δ 2.50 (s)')).toBe('DMSO-d6');
  });
});

describe('SI Project: a report typed over two lines is read line by line', () => {
  const compound = (nucleus: string, text: string) => ({ id: 'c', data: { fields: [{ key: 'nmr' }], values: { nmr: [{ id: 'r', nucleus, text }] } } }) as unknown as SiCompound;
  it('captions the solvent on the line after the frequency (outside review of PR #1333)', () => {
    expect(nmrConditions(compound('1H', '1H NMR, 400 MHz\nCDCl3, δ 7.26 (s, 1H)'), '1H')).toEqual(['400 MHz', 'CDCl₃']);
    expect(nmrConditions(compound('2H', '2H NMR, 61 MHz\nCHCl3, δ 7.26 (s)'), '2H')).toEqual(['61 MHz', 'CHCl₃']);
    // (a name broken over two lines is written on one)
    expect(nmrConditions(compound('1H', '1H NMR (400 MHz, methylene\nchloride-d2) δ 5.32 (s)'), '1H')).toEqual(['400 MHz', 'methylene chloride-d₂']);
  });
  it('checks its peaks against that solvent, and keeps a dismissed warning\'s fingerprint', async () => {
    // (acetone: the note about the assumed deuteration is given only when the solvent is read)
    const text = '1H NMR, 400 MHz\nacetone, δ 2.05 (s, 1H)';
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data = { ...c.data, ...compound('1H', text).data };
    const got = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity' && w.key === 'solvent:r');
    expect(got).toHaveLength(1);
    expect(got[0].fingerprint).toBe(fp(text.replace('\n', ' ')));
  });
});

describe('NMR: a solvent ratio beside the shifts in a δ bracket is no shift', () => {
  it('leaves out the numbers of "9:1" and "1:1" and reads the shifts after them', () => {
    expect(read('13C NMR (δ, CDCl3/CD3OD 9:1, 171.36)')).toEqual([171.36]);
    expect(read('13C NMR (δ ppm CDCl3 1:1, 171.36, 60.49)')).toEqual([171.36, 60.49]);
  });
});

describe('NMR: a literature comparison\'s shifts before the list are no measured peaks', () => {
  it('reads "cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5" as two shifts in both readers', () => {
    const text = '13C NMR; cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5';
    expect(read(text)).toEqual([171.4, 60.5]);
    expect(checked(text)).toEqual([[171.4, 60.5]]);
    expect(checked('1H NMR; cf. lit. (δ 7.26 (s, 1H)); δ 7.3 (s, 1H)')).toEqual([[7.3]]);
  });
  it('leaves a report whose only shifts are in the bracket as it is', () => {
    expect(read('13C NMR lit. (δ 171.36, 60.49)')).toEqual([171.36, 60.49]);
    expect(checked('13C NMR lit. (δ 171.36, 60.49)')).toEqual([[171.36, 60.49]]);
  });
});

describe('SI Project: a label\'s number before a colon in the list is no shift', () => {
  it('reads "isomer 1: 7 (s, 1H)", "entry 3: 7" and "C-1: 7" as the 7 only', () => {
    // (never the 7 as one side of a ratio, "1: 7", either: outside review of PR #1333)
    expect(read('1H NMR (400 MHz, CDCl3) δ isomer 1: 7 (s, 1H), 2.36 (s, 3H)')).toEqual([7, 2.36]);
    expect(read('1H NMR (400 MHz, CDCl3) δ entry 3: 7 (s, 1H)')).toEqual([7]);
    expect(read('1H NMR (400 MHz, CDCl3) δ C-1: 7 (s, 1H), C-2: 2 (s, 3H)')).toEqual([7, 2]);
    expect(siNmr.protonCount('1H NMR (400 MHz, CDCl3) δ isomer 1: 7 (s, 1H), 2.36 (s, 3H)')).toBe(4);
  });
  it('still leaves out a solvent ratio, before or after its solvents and of three', () => {
    expect(read('13C NMR (δ, 9:1 CDCl3/CD3OD, 171.36, 60.49)')).toEqual([171.36, 60.49]);
    expect(read('13C NMR (δ, CDCl3 / TFA (9:1 v/v), 171.36, 60.49)')).toEqual([171.36, 60.49]);
    expect(read('13C NMR (δ, CDCl3/CD3OD/D2O 9:1:1, 171.36, 60.49)')).toEqual([171.36, 60.49]);
    expect(read('13C NMR (δ, dimethyl sulfoxide-d6 9:1, 171.36, 60.49)')).toEqual([171.36, 60.49]);
  });
});

describe('SI Project: a very long peak list is read in good time', () => {
  it('reads 40000 shifts, not looking over all the text before each one', () => {
    const list = `13C NMR (101 MHz, CDCl3) δ ${Array(20000).fill('171.36 (C=O), 60.49').join(', ')}`;
    const t0 = performance.now();
    expect(siNmr.peaks(list)).toHaveLength(40000);
    expect(performance.now() - t0).toBeLessThan(5000);
  }, 120000);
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
