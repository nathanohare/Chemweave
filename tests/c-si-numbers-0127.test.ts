// Import SI reads the numbers of HPLC, SFC and HRMS lines whole. The values are made up for the test and only read
// back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const one = (data: string): I.ImportedCompound => I.analyse([para('**Toluene (1).** White solid.'), para(data)]).compounds[0];
const ee = (data: string) => one(data).values.ee ?? {};
const times = (data: string): unknown[] => [ee(data).t_major, ee(data).t_minor];
const found = (data: string): unknown => one(data).values.hrms?.found;

describe('a retention time or a flow rate', () => {
  it('is never cut at its decimal comma', () => {
    for (const t of ['tR (major) = 10,876 min, tR (minor) = 10,342 min', 'tR = 10,876 min (major), 10,342 min (minor)', 'tmajor = 10,876 min, tminor = 10,342 min']) expect(times(`98% ee (HPLC, Chiralpak AD-H, 1 mL/min, ${t}).`), t).toEqual(['10.876', '10.342']);
    expect(ee('98% ee (HPLC, Chiralpak AD-H, 1,250 mL/min, 254 nm).').flow).toBe('1.250');
    // (two kinds of separators: unread)
    expect(times('98% ee (HPLC, Chiralpak AD-H, tR (major) = 1.234,5 min, 2.345,6 min (minor)).')).toEqual([undefined, undefined]);
  });
  it('in seconds is given in minutes', () => {
    for (const t of ['tR (major) = 84 s, tR (minor) = 100 sec', 'tR = 84 s (major), 100 s (minor)', 'tmajor = 84 s, tminor = 100 s']) expect(times(`98% ee (SFC, Chiralpak AD-H, 5% MeOH, ${t}).`), t).toEqual(['1.4', '1.67']);
    expect(times('98% ee (HPLC, AD-H, tR (major) = 9.1, tR (minor) = 12.0).')).toEqual(['9.1', '12.0']);
  });
  it('stands apart from the value before or after it', () => {
    expect(ee('98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95:5,1 mL/min, tR (major) = 9.1,12.0 min).')).toMatchObject({ eluent: 'hexane/i-PrOH 95:5', flow: '1', t_major: '9.1' });
    // (S is a stereocenter, and 3s a compound)
    expect(times('98% ee (HPLC, AD-H, tR (major) = 10.9 S, tR (minor) = 12.1 R).')).toEqual(['10.9', '12.1']);
    expect(times('98% ee (HPLC, AD-H, 3s (major diastereomer)).')).toEqual([undefined, undefined]);
  });
  it('is read from tmajor = and tminor = too', () => {
    expect(times('98% ee (HPLC, Chiralpak AD-H, 1 mL/min, tmajor = 9.1 min, tminor = 12.0 min).')).toEqual(['9.1', '12.0']);
  });
  it('leaves no ee over 100 from the end of a cut number', () => {
    expect(ee('98,555% ee (HPLC, Chiralpak AD-H).').value).toBeUndefined();
  });
});

describe('an eluent written as solvents and their ratio', () => {
  it('is read, with a decimal comma as a point', () => {
    for (const [t, eluent] of [['hexane/i-PrOH = 95:5', 'hexane/i-PrOH = 95:5'], ['hexanes:iPrOH (90:10)', 'hexanes:iPrOH (90:10)'], ['80/20 n-hexane/2-propanol', '80/20 n-hexane/2-propanol'], ['hexane/i-PrOH/TFA = 90:10:0,1', 'hexane/i-PrOH/TFA = 90:10:0.1'],
      ['hexane/i-PrOH 90:10 (0.1% TFA)', 'hexane/i-PrOH 90:10 (0.1% TFA)'], ['MeCN/H2O 60:40 + 0.1% formic acid', 'MeCN/H2O 60:40 + 0.1% formic acid'], ['hexane/i-PrOH (90:10, v/v)', 'hexane/i-PrOH (90:10, v/v)']]) {
      for (const sep of [', ', '; ']) expect(ee(`98% ee (HPLC, Chiralpak AD-H${sep}${t}${sep}1 mL/min, 254 nm).`).eluent, t + sep).toBe(eluent);
    }
  });
  it('is not half a gradient, an er or a purification’s', () => {
    for (const t of ['98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95:5 → 60:40, 1 mL/min).', '98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95:5 to 60:40, 1 mL/min).', '98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95:5–60:40, 1 mL/min).', 'HPLC (Chiralcel OD-H, hexane/i-PrOH, 97:3 er, 1.0 mL/min).', '95% ee (HPLC, Chiralpak AD-H); purified by flash chromatography (hexane/EtOAc 9:1).',
      '98% ee (HPLC, Chiralpak AD-H); column chromatography (hexane/EtOAc 9:1).', '99% ee (HPLC, Chiralpak AD-H) after crystallization from hexane/EtOAc 10:1.', '98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH, 254/210 nm).']) {
      const got = ee(t);
      expect([!!got.value, got.eluent], t).toEqual([true, undefined]);
    }
  });
});

describe('the found mass of an HRMS line', () => {
  // (no source needed: the masses are only read back as printed)
  it('is read before its word, and before the calculated mass', () => {
    for (const t of ['HRMS (ESI) m/z: 169.1010 obs., 169.1012 calcd for C13H13 [M+H]+.', 'HRMS (ESI) m/z = 169.1010 [M+H]+ (calcd. for C13H13 169.1012).', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, 169.1010 found.', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, 169.1010 measured.', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, found 169.1010.']) expect(found(t), t).toBe('169.1010');
  });
  it('is not guessed or cut', () => {
    // (no source needed: read back as printed)
    for (const t of ['calcd for C13H13 [M+H]+ 169.1012 (obs. 169.1010).', 'calcd for C13H13 169.1012 found (M+H)+ 169.1010.', 'calcd 169.1012 observed mass 169.1010.', 'm/z: 169.1012 calcd for C13H13 [M+H]+, 169.1010.', 'm/z: 169.1012 calcd. 169.1010.', 'm/z: [M+H]+ 169.1012 (calcd 169.1010; found 2.3 ppm).']) expect(found(`HRMS (ESI) ${t}`) ?? '169.1010', t).toBe('169.1010');
    expect(found('HRMS (ESI) m/z: 169.1010 calcd, 169.1012 for C13H13 [M+H]+.')).toBeUndefined();
    expect(found('HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, found 1.169,1010.')).toBeUndefined();
  });
});
