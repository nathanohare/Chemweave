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
  it('in seconds is given in minutes however the unit is written, or written once', () => {
    for (const t of ['tmajor = 84, tminor = 100 s', 'tR (major) = 84 seconds, tR (minor) = 100 secs', 'tR (major) = 84 Sec, tR (minor) = 100 Sec', 'tR (major) = 84 SEC, tR (minor) = 100 SEC']) expect(times(`98% ee (SFC, Chiralpak AD-H, 5% MeOH, ${t}).`), t).toEqual(['1.4', '1.67']);
  });
  it('after “t (min) =” is not the minor peak’s', () => {
    for (const t of ['t (min) = 9.1 (major), 12.0 (minor)', 'tR (min) = 9.1 (major), 12.0 (minor)', 'tR = 9.1 (major), 12.0 (minor)', 'tR(maj) = 9.1 min, tR(min) = 12.0 min', 'tmaj = 9.1 min, tmin = 12.0 min']) expect(times(`98% ee (HPLC, Chiralpak AD-H, ${t}).`), t).toEqual(['9.1', '12.0']);
    expect(times('98% ee (HPLC, Chiralpak AD-H, tR (min) = 9.1, 12.0).')).toEqual([undefined, undefined]);
  });
  it('is not an area, a ratio or the other peak’s', () => {
    for (const t of ['tR = 9.1 min, 12.0 min; er = 97.5:2.5 (major:minor)', 'tR = 9.1 min, 12.0 min, areas: 98.5 (major), 1.5 (minor)', 'tR = 9.1/12.0 min (major/minor)', 'tR = 9.1 and 12.0 min (major and minor, respectively)', 'tR = 12.0, 9.1 min (minor, major)', 'tmajor/tminor = 9.1/12.0 min', 'tmaj, tmin = 9.1, 12.0 min', 'tR (major) and tR (minor) = 9.1 and 12.0 min', 'tR(minor)/tR(major) = 12.0/9.1 min', 'tR = 9:06 min (major), 12:30 min (minor)', 'tR: 9:06 min (major), 12:30 min (minor)', 'tR = 8.0 and 9.0 min (major enantiomer and minor enantiomer)', 'tR (s) = 84 (major), 100 (minor)', 'tR (sec.) = 84 (major), 100 (minor)', 'tR (major) = 84 (sec.), tR (minor) = 100 (sec.)', 'tR (major) = 84 (SEC), tR (minor) = 100 (SEC)', 'tR/s = 84 (major), 100 (minor)', 'tR, s: tmajor = 84, tminor = 100', 'Rt (s): tmajor = 84, tminor = 100', 'Time [s]: tmajor = 84, tminor = 100', 'tR = 84 (major), 100 (minor), times in s', 'retention times (sec) tR = 84 (major), 100 (minor)', 'tR (major) = 9 m 30 s, tR (minor) = 12 m 6 s', 'tR in seconds = 84 (major), 100 (minor)', 'tR = 9.1 and 12.0 min (major 99%, minor 1%, respectively)', 'tR (major) = 1 min 24,5 s, tR (minor) = 1 min 40,2 s', 'tR (major) = 9.1 to 9.3 min, tR (minor) = 12.0 to 12.3 min', 'tR (major) = 84 (s), tR (minor) = 100 (s)', 'tR (major) (s) = 84, tR (minor) (s) = 100', 'tR (major) = 9:30, tR (minor) = 10:05']) expect(times(`98% ee (HPLC, Chiralpak AD-H, 1 mL/min): ${t}.`), t).toEqual([undefined, undefined]);
    for (const t of ['tR = 9 min 30 s (major), 10 min 6 s (minor)', 'tR (major) = 9 min 30 s, tR (minor) = 10 min 6 s', 'tR (major) = 9 minutes 30 seconds, tR (minor) = 10 mins. 6 secs']) expect(times(`98% ee (HPLC, Chiralpak AD-H): ${t}.`), t).toEqual(['9.5', '10.1']);
    for (const t of ['tR = 9.1 min (major enantiomer), 12.0 min (minor enantiomer)', 'tR = 9.1 min (major, 99%), 12.0 min (minor, 1%)', 'tR (major) = 9.1 min, tR (minor) = 12.0 min (s = 45)', 'tR (major) = 9.1 min, tR (minor) = 12.0 min; selectivity factor (s): 45', 'tR (major) = 9.1 min (s), tR (minor) = 12.0 min (r)', 'sec isomer, tR (major) = 9.1 min, tR (minor) = 12.0 min']) expect(times(`98% ee (HPLC, Chiralpak AD-H): ${t}.`), t).toEqual(['9.1', '12.0']);
  });
  it('stands apart from the value before or after it', () => {
    expect(ee('98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95/5,1 mL/min).')).toMatchObject({ flow: '1' });
    expect(ee('98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95:5,1 mL/min, tR (major) = 9.1,12.0 min).')).toMatchObject({ flow: '1', t_major: '9.1' });
    expect(ee('98% ee (HPLC,Chiralpak AD-H,hexane/i-PrOH (95:5),1.0 mL/min,254 nm,9.1 min (major),12.0 min (minor)).')).toMatchObject({ flow: '1.0', t_major: '9.1', t_minor: '12.0' });
    for (const x of ['flow rate 0.8−1.0 mL/min', '1.0 to 1.5 mL/min', 'flow rate: 1 – 2 mL/min']) expect(ee(`98% ee (HPLC, Chiralpak AD-H, ${x}).`).flow, x).toBeUndefined();
    expect(ee('98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 90/10 - 1.0 mL/min).').flow).toBe('1.0');
    expect(times('98% ee (HPLC, Chiralpak AD-H, tR (major) = 9.1-9.3 min, tR (minor) = 12.0 min).')).toEqual([undefined, '12.0']);
    // (a comma that parts a ratio from a flow rate, or is a decimal one: unread; a number cut before its point)
    for (const t of ['hexane/i-PrOH 95 : 5,1 mL/min', '.5 mL/min']) expect(['1', undefined], t).toContain(ee(`98% ee (HPLC, Chiralpak AD-H, ${t}).`).flow);
    for (const t of ['tR = 84.2 (major), 100.1 (minor) s', 'tR = 9.1/12.0 min (maj./min.)', 'tR (major) = 9 min, 30 s, tR (minor) = 12 min, 5 s']) expect(times(`98% ee (HPLC, Chiralpak AD-H, ${t}).`), t).toEqual([undefined, undefined]);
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

describe('the found mass of an HRMS line', () => {
  // (no source needed: the masses are only read back as printed)
  it('is read before its word, and before the calculated mass', () => {
    for (const t of ['HRMS (ESI) m/z: 169.1010 obs., 169.1012 calcd for C13H13 [M+H]+.', 'HRMS (ESI) m/z = 169.1010 [M+H]+ (calcd. for C13H13 169.1012).', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, 169.1010 found.', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, 169.1010 measured.', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, found 169.1010.']) expect(found(t), t).toBe('169.1010');
  });
  it('is the one before “found” where the calculated one comes after it', () => {
    // (no source needed: read back as printed)
    for (const t of ['169.1010 found, 169.1012 calcd for C13H13 [M+H]+.', '169.1010 [M+H]+ found, 169.1012 calcd.', '169.1010 (M+H)+ found, 169.1012 calcd.', '169.1010 found; calcd for C13H13 [M+H]+ 169.1012.', '169.1010 (found), 169.1012 (calcd).', '169.1010 found, 169.1012 calcd for C13H13 [M+H]+, Δ = 0.0002.', '169.1010 found, 169.1012 required for C13H13.', 'calcd/found 169.1012/169.1010.']) expect(found(`HRMS (ESI) m/z: ${t}`), t).toBe('169.1010');
    expect(found('HRMS (ESI) m/z 169.1012 (calcd for C13H13 [M+H]+), 169.1010.')).toBeUndefined();
    expect(found('HRMS (ESI) m/z: calcd/found for C13H13 [M+H]+: 169.1012/169.1010.')).toBeUndefined();
    expect(found('HRMS (ESI) C13H13 169.1012 found 169.1010.')).toBe('169.1010');
  });
  it('leaves the calculated mass its own', () => {
    // (no source needed: read back as printed)
    for (const t of ['169.1010 found, 169.1012 calcd for C13H13 [M+H]+.', '169.1012 calcd for C13H13 [M+H]+, 169.1010 found.', '[M+H]+ 169.1012 calcd, 169.1010 obsd, 1.2 ppm.', '169.1012 (calcd for C13H13), 169.1010 (found).', 'calcd for C13H13 [M+H]+ 169.1012, 169.1010 found.', 'calcd 169.1012, obsd [M+H]+ 169.1010.', 'calcd for C13H13 169.1012 (found: 169.1010).', 'calcd for C13H13 [M+H]+ 169.1012 (found, 169.1010).']) {
      const [value, calcd] = I.parseHrms(`HRMS (ESI) m/z: ${t}`);
      expect([value.found, calcd], t).toEqual(['169.1010', '169.1012']);
    }
    for (const t of ['169.1012 calcd for C13H13 [M+H]+; found 169.1010.', '169.1012 calcd, found 169.1010.', '169.1012 (calcd for C13H13), found 169.1010.']) expect(I.parseHrms(`HRMS (ESI) m/z: ${t}`)[1], t).toBe('169.1012');
    for (const t of ['found/calcd 169.1010/169.1012.', 'found and calcd for C13H13 [M+H]+: 169.1010 and 169.1012.']) expect(I.parseHrms(`HRMS (ESI) m/z: ${t}`).slice(0, 2), t).toEqual([expect.not.objectContaining({ found: expect.anything() }), '']);
    expect(I.parseHrms('HRMS (ESI) m/z: 169.1012 calcd for C13H13 [M+H]+; observed value: 169.1010.').slice(0, 2)).toMatchObject([{ found: '169.1010' }, '169.1012']);
    for (const t of ['found 169.1010 (calcd for C13H13).', '169.1012 calcd for C13H13 [M+H]+, 169.1010.']) expect(I.parseHrms(`HRMS (ESI) m/z: ${t}`)[1], t).toBe('');
  });
  it('is not guessed or cut', () => {
    // (no source needed: read back as printed)
    for (const t of ['calcd for C13H13 [M+H]+ 169.1012 (obs. 169.1010).', 'calcd for C13H13 169.1012 found (M+H)+ 169.1010.', 'calcd 169.1012 observed mass 169.1010.', 'm/z: 169.1012 calcd for C13H13 [M+H]+, 169.1010.', 'm/z: 169.1012 calcd. 169.1010.', 'm/z: [M+H]+ 169.1012 (calcd 169.1010; found 2.3 ppm).']) expect(found(`HRMS (ESI) ${t}`) ?? '169.1010', t).toBe('169.1010');
    for (const t of ['169.1010 calcd for C13H13 [M+H]+ 169.1012 found in the spectrum.', 'calcd for C13H13 [M+H]+ 169.1010 (found within 5 ppm).']) expect(['169.1012', undefined], t).toContain(found(`HRMS (ESI) m/z: ${t}`));
    expect(found('HRMS (ESI) m/z: 169.1010 calcd, 169.1012 for C13H13 [M+H]+.')).toBeUndefined();
    expect(found('HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, found 1.169,1010.')).toBeUndefined();
  });
});
