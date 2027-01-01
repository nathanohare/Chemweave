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
    for (const t of ['tmajor = 84, tminor = 100 s', 'tR (major) = 84 seconds, tR (minor) = 100 secs', 'tR (s) = 84 (major), 100 (minor)']) expect(times(`98% ee (SFC, Chiralpak AD-H, 5% MeOH, ${t}).`), t).toEqual(['1.4', '1.67']);
  });
  it('after “t (min) =” is not the minor peak’s', () => {
    for (const t of ['t (min) = 9.1 (major), 12.0 (minor)', 'tR (min) = 9.1 (major), 12.0 (minor)', 'tR = 9.1 (major), 12.0 (minor)', 'tR(maj) = 9.1 min, tR(min) = 12.0 min', 'tmaj = 9.1 min, tmin = 12.0 min']) expect(times(`98% ee (HPLC, Chiralpak AD-H, ${t}).`), t).toEqual(['9.1', '12.0']);
    expect(times('98% ee (HPLC, Chiralpak AD-H, tR (min) = 9.1, 12.0).')).toEqual([undefined, undefined]);
  });
  it('is not an area, a ratio or the other peak’s', () => {
    for (const t of ['tR = 9.1 min, 12.0 min; er = 97.5:2.5 (major:minor)', 'tR = 9.1 min, 12.0 min, areas: 98.5 (major), 1.5 (minor)', 'tR = 9.1/12.0 min (major/minor)', 'tR = 9.1 and 12.0 min (major and minor, respectively)', 'tR = 12.0, 9.1 min (minor, major)', 'tR (major) = 9:30, tR (minor) = 10:05']) expect(times(`98% ee (HPLC, Chiralpak AD-H, 1 mL/min): ${t}.`), t).toEqual([undefined, undefined]);
    for (const t of ['tR = 9 min 30 s (major), 10 min 6 s (minor)', 'tR (major) = 9 min 30 s, tR (minor) = 10 min 6 s']) expect(times(`98% ee (HPLC, Chiralpak AD-H): ${t}.`), t).toEqual(['9.5', '10.1']);
    for (const t of ['tR = 9.1 min (major enantiomer), 12.0 min (minor enantiomer)', 'tR = 9.1 min (major, 99%), 12.0 min (minor, 1%)']) expect(times(`98% ee (HPLC, Chiralpak AD-H): ${t}.`), t).toEqual(['9.1', '12.0']);
  });
  it('stands apart from the value before or after it', () => {
    expect(ee('98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95/5,1 mL/min).')).toMatchObject({ eluent: 'hexane/i-PrOH 95/5', flow: '1' });
    expect(ee('98% ee (HPLC, Chiralpak AD-H, hexane/i-PrOH 95:5,1 mL/min, tR (major) = 9.1,12.0 min).')).toMatchObject({ eluent: 'hexane/i-PrOH 95:5', flow: '1', t_major: '9.1' });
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

describe('an eluent', () => {
  const eluent = (t: string): unknown => ee(`98% ee (HPLC, Chiralpak AD-H, ${t}`).eluent;
  it('is none for a gradient, a purification or the sample’s solvent', () => {
    for (const t of ['gradient 5% to 60% i-PrOH/hexane, 1 mL/min).', '5–60% i-PrOH in hexane, 1 mL/min).', 'hexane/i-PrOH 95:5 (0–5 min), 60:40).', '1 mL/min); purified by flash chromatography (5% EtOAc/hexanes).', '1 mL/min); the sample was dissolved in hexane/i-PrOH 90:10.',
      'CO2/MeOH 95/5 for 2 min, then ramp to 60/40).', 'hexane/i-PrOH 95:5 increasing to 70:30).', '5% MeOH to 40% MeOH).', '5% i-PrOH/hexane for 10 min then 20% i-PrOH).', '1 mL/min); FC (hexane/EtOAc 9:1).', '1 mL/min) after preparative HPLC (MeCN/H2O 60:40).', '1 mL/min); PTLC (30% EtOAc/hexanes).']) expect(eluent(t), t).toBeUndefined();
    expect(eluent('eluting with 5% i-PrOH/hexanes, 1 mL/min).')).toBe('5% i-PrOH/hexanes');
    for (const t of ['MeCN/H2O (5:95) to (80:20), 1 mL/min).', '5% MeCN in water to 80%, 1 mL/min).', '5% MeCN in water at 0 min, 80% at 20 min).', 'MeCN/H2O 5:95, 80:20 at 20 min).', '1 mL/min, injected in hexane/i-PrOH 90:10).', '1 mL/min, injection solvent hexane/i-PrOH 90:10).', '5% MeCN in water, 80% MeCN in water).']) expect(eluent(t), t).toBeUndefined();
  });
  it('ends with the method’s brackets, and is read before and after other words for it', () => {
    for (const [x, want] of [['hexane/i-PrOH 95:5).', 'hexane/i-PrOH 95:5'], ['hexane/i-PrOH 95:5 v/v).', 'hexane/i-PrOH 95:5 v/v'], ['hexane/i-PrOH (95:5)).', 'hexane/i-PrOH (95:5)'], ['hexane/i-PrOH 95:5): tR = 9.1 min (major).', 'hexane/i-PrOH 95:5'], ['hexane/i-PrOH = 90,5:9,5, 1,0 mL/min).', 'hexane/i-PrOH = 90.5:9.5'],
      ...[' at a flow rate of 1 mL/min).', ' (1 mL/min, 254 nm)).', ' as the eluent, 1 mL/min).', ' mobile phase, 1 mL/min).', ' at rt).', ' - 1 mL/min).', ', UV (254 nm)).'].map((e) => [`10% i-PrOH in hexanes${e}`, '10% i-PrOH in hexanes']), ...['mobile phase was ', 'eluent of ', 'isocratic mixture of ', 'UV (254 nm), ', '1 mg/mL in EtOH, '].map((e) => [`${e}10% i-PrOH in hexanes, 1 mL/min).`, '10% i-PrOH in hexanes']), ['10% MeOH in scCO2).', '10% MeOH in scCO2'], ['10% MeOH as modifier).', '10% MeOH']]) expect(eluent(x), x).toBe(want);
  });
  it('is none where the run has another composition, and not the solvent of something else', () => {
    for (const x of ['MeCN/water 20:80, 5 min, 80:20, 10 min, 1 mL/min).', 'MeCN/water 20:80, 20 min; 100:0, 10 min).', 'MeCN/H2O = 20:80/80:20, 1 mL/min).', 'diluent: MeCN/water 50:50, 1 mL/min).', '1 mL/min, make-up solvent: MeOH/H2O 90:10).', 'needle wash: 50% MeOH in water).', 'hexane/i-PrOH 90:10, 1 mL/min, containing 0.1% DEA).', '20% MeCN in water. After 10 min the MeCN content was raised to 80%).', '1 mL/min). Prep-HPLC: 40% MeCN in water.']) expect(eluent(x), x).toBeUndefined();
    for (const x of ['flow rate 0.8−1.0 mL/min', '1.0 to 1.5 mL/min']) expect(ee(`98% ee (HPLC, Chiralpak AD-H, ${x}).`).flow, x).toBeUndefined();
    expect(times('98% ee (HPLC, Chiralpak AD-H, tR (major) = 9.1-9.3 min, tR (minor) = 12.0 min).')).toEqual([undefined, '12.0']);
  });
  it('takes no long time on a long line', () => {
    const t0 = performance.now();
    for (const x of ['hexane/i-PrOH 95:5, ', '5% i-PrOH and 95% hexane, ', '0.1% DEA, ']) I.parseEe(`98% ee (HPLC, Chiralpak AD-H, ${x.repeat(2500)}`);
    // (some milliseconds; 50 s before each run was read on its own)
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('is read whole with its additive, or not at all', () => {
    for (const t of ['MeCN/H2O 60:40 + 0.1% (v/v) formic acid', '20% MeOH in CO2', 'hexane/EtOH/DEA 90:10:0.1']) expect(eluent(`${t}, 1 mL/min).`), t).toBe(t);
    for (const t of ['MeCN/H2O 60:40, 10 mM ammonium acetate', 'MeCN/H2O 60:40 (10 mM NH4OAc)', 'MeCN/H2O 60:40 + 0.1% ammonia', '30% MeOH + additive in CO2', 'hexane/i-PrOH/xylene 80:10:10']) expect(eluent(`${t}, 1 mL/min).`), t).toBeUndefined();
  });
  it('has its additive, and nothing of what comes after', () => {
    expect(eluent('hexane/i-PrOH 90:10 + 0.1% DEA, tR (major) = 9.1 min).')).toBe('hexane/i-PrOH 90:10 + 0.1% DEA');
    for (const t of ['90:10 + 0.1% DEA, tR (major) = 9.1 min).', 'hexane/i-PrOH, 0.1% DEA, 90:10).', 'hexane (0.1% DEA)/i-PrOH = 90:10).']) expect(eluent(t), t).toBeUndefined();
    for (const t of ['hexane/i-PrOH 90:10, 0.1% DEA', 'hexane/i-PrOH 90:10 v/v with 0.1% TFA', '5% i-PrOH/hexanes, 0.1% DEA', '0.5% i-PrOH in hexane']) expect(eluent(`${t}, 1 mL/min).`), t).toBe(t);
    expect(eluent('10% i-PrOH, tR (major) = 9.1 min).')).toBe('10% i-PrOH');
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
    for (const t of ['169.1010 found, 169.1012 calcd for C13H13 [M+H]+.', '169.1012 calcd for C13H13 [M+H]+, 169.1010 found.', '[M+H]+ 169.1012 calcd, 169.1010 obsd, 1.2 ppm.', '169.1012 (calcd for C13H13), 169.1010 (found).', 'calcd for C13H13 [M+H]+ 169.1012, 169.1010 found.', 'calcd 169.1012, obsd [M+H]+ 169.1010.', 'calcd for C13H13 169.1012 (found: 169.1010).']) {
      const [value, calcd] = I.parseHrms(`HRMS (ESI) m/z: ${t}`);
      expect([value.found, calcd], t).toEqual(['169.1010', '169.1012']);
    }
    for (const t of ['169.1012 calcd for C13H13 [M+H]+; found 169.1010.', '169.1012 calcd, found 169.1010.', '169.1012 (calcd for C13H13), found 169.1010.']) expect(I.parseHrms(`HRMS (ESI) m/z: ${t}`)[1], t).toBe('169.1012');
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
