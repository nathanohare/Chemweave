// Issue #1842: what Import SI and Manuscript Check read of an ee, er or dr and what stands beside it, and the ion of a
// negative-mode HRMS. The texts and values are made up for the readers. The masses are those of C6F6 (hexafluorobenzene)
// and C7H6O2 (benzoic acid) from the monoisotopic masses of the IUPAC/CIAAW table (C 12, H 1.00783, F 18.99840,
// O 15.99491) and the electron's 0.00055: C6F6 185.9904; C7H5O2− 121.0295.
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';
import { defaultAdduct } from '../src/si/fields';
import { parseAdduct } from '../src/chem/hrms';
import { eeValue } from '../src/si/ms-check';

const read = (text: string): I.ImportedCompound => {
  const into = { name: 'benzoic acid', values: {}, unrecognised: [], warnings: [] } as unknown as I.ImportedCompound;
  I.parseData(text, into);
  return into;
};
/** [ee, dr, the text kept]. */
const got = (text: string): unknown[] => { const c = read(text); return [c.values.ee?.value, c.values.dr?.value, c.unrecognised]; };

describe('Import SI: an ee, er or dr and what stands beside it', () => {
  it('reads a dr after an ee or er', () => {
    expect(got('94% ee, 5:1 dr.')).toEqual(['94% ee', '5:1', []]);
    expect(got('Yield: 45 mg (90%), 94% ee, 5:1 dr.')).toEqual(['94% ee', '5:1', []]);
    expect(got('er 97:3, 10:1 dr.')).toEqual(['97:3 er', '10:1', []]);
    expect(got('10:1 d.r., 97:3 e.r.')).toEqual(['97:3 er', '10:1', []]);
    expect(got('10:1 dr (NMR), 97:3 er.')).toEqual(['97:3 er', '10:1', []]);
  });
  it('keeps the sentence after an ee or er', () => {
    expect(got('97:3 er. Purity 98% by GC.')).toEqual(['97:3 er', undefined, ['Purity 98% by GC.']]);
    expect(read('97:3 er. Purity 98% by GC.').values.ee).toEqual({ value: '97:3 er' });
    expect(got('94% ee. Stored at −20 °C.')).toEqual(['94% ee', undefined, ['Stored at −20 °C.']]);
    expect(got('Yield: 45 mg (90%), 10:1 dr. 99% de.')).toEqual([undefined, '10:1', ['99% de']]);
    expect(got('Colorless oil (45 mg, 90%). d.r. 10:1 e.r. 97:3.')).toEqual(['97:3 er', '10:1', []]);
    // (how it was measured is still read, and the line listed for its eluent)
    const c = read('94% ee. HPLC (Chiralcel OD-H, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm): tR (major) = 8.1 min, tR (minor) = 9.4 min.');
    expect(c.values.ee).toMatchObject({ value: '94% ee', method: 'HPLC', flow: '1.0', wavelength: '254', t_major: '8.1', t_minor: '9.4' });
    expect(c.unrecognised.join(' ')).toContain('10% iPrOH in hexanes');
  });
  it('loses nothing of how the ee was measured, over several sentences', () => {
    for (const how of ['Lux Cellulose-1. tR (major) = 8.1 min, tR (minor) = 9.4 min.', 'HPLC purity 98%. tR (major) = 8.1 min, tR (minor) = 9.4 min.', 'Temperature 40 °C. tR 8.1 min (major), 9.4 min (minor).']) {
      expect(read(`94% ee. ${how}`).values.ee, how).toMatchObject({ value: '94% ee', t_major: '8.1', t_minor: '9.4' });
    }
    const c = read('94% ee. Regis (S,S)-Whelk-O1. 10% EtOH. 1.0 mL/min.');
    expect(c.values.ee).toMatchObject({ flow: '1.0' });
    expect(c.values.ee?.column).toMatch(/^Regis/);
    expect(c.unrecognised.join(' ')).toContain('10% EtOH');
    expect(got('94% ee. Stored at −20 °C. Used directly in step B. Purity 98%.')[2]).toEqual(['Stored at −20 °C.', 'Used directly in step B.', 'Purity 98%.']);
  });
  it('takes no dr that a sentence only speaks of', () => {
    expect(got('94% ee, obtained from the 3:1 dr mixture.')).toEqual(['94% ee', undefined, ['obtained from the 3:1 dr mixture']]);
    expect(got('97:3 er after separation of the 5:1 dr mixture. dr = 20:1.').slice(0, 2)).toEqual(['97:3 er', '20:1']);
  });
  it('keeps a ratio with no label, a second dr and a value that was not read', () => {
    expect(got('White solid (45 mg, 90%, 10:1, 97:3 er).')).toEqual(['97:3 er', undefined, ['10:1']]);
    expect(got('White solid (45 mg, 90%, 90:5:5).')).toEqual([undefined, undefined, ['90:5:5']]);
    expect(got('White solid (45 mg, 90%, 10:1 dr (crude), 20:1 dr (isolated)).')).toEqual([undefined, '10:1', ['20:1 dr (isolated)']]);
    expect(got('White solid (45 mg, 90%, 10:1 dr 5:1 rr).')).toEqual([undefined, '10:1', ['5:1 rr']]);
    expect(got('Yield 45 mg (90%, er not determined).')).toEqual([undefined, undefined, ['er not determined']]);
    expect(got('White solid (45 mg, 90%, 97:3 er, 10:1 dr).')).toEqual(['97:3 er', '10:1', []]);
    expect(got('White solid (45 mg, 90%, 5,5:1).')).toEqual([undefined, undefined, ['5,5:1']]);
    expect(got('White solid (45 mg, 90%, 99% de).')[2]).toEqual([]);
    expect(read('White solid (45 mg, 90%, 99% de).').values.yield?.note).toBe('99% de');
    expect(got('Yield: 45 mg (90%, 2 diastereomers, 5:1 dr).')[2]).toEqual(['Yield: 45 mg (90%, 2 diastereomers, 5:1 dr).']);
    expect(got('White solid (45 mg, 90%).')).toEqual([undefined, undefined, []]);
  });
  it('reads a ratio with another colon, and two ratios with only a comma between them', () => {
    expect(got('White solid (45 mg, 90%, 10∶1 dr).')).toEqual([undefined, '10:1', []]);
    expect(got('Yield: 45 mg (90%, 10：1 dr).')).toEqual([undefined, '10:1', []]);
    expect(got('White solid (45 mg, 90%, dr 90:7,97:3 er).')).toEqual(['97:3 er', '90:7', []]);
  });
  it('keeps text as it was printed, and a dr with its method once', () => {
    expect(got('10:1, 5,5:1 dr.')).toEqual([undefined, undefined, ['10:1, 5,5:1 dr.']]);
    expect(got('Yield: 45 mg (90%), 10:1 dr (NMR).')).toEqual([undefined, '10:1', []]);
  });
});

describe('Import SI: the ion of a negative HRMS', () => {
  const ion = (head: string, formula = 'C6F6', mz = '185.9904'): unknown[] => { const h = read(`${head} calcd for ${formula} ${mz}, found ${mz}.`).values.hrms; return [h?.adduct, h?.formula]; };
  it('is [M−H]− with electrospray, however its sign is written', () => {
    for (const head of ['HRMS (ESI, −) m/z', 'HRMS (ESI) negative m/z', 'HRESIMS (−) m/z', 'HRMS (ESI−) m/z']) expect(ion(head, 'C7H5O2', '121.0295'), head).toEqual(['[M−H]−', 'C7H6O2']);
    expect(defaultAdduct('ESI, −')).toBe('[M−H]−');
    expect(defaultAdduct('ESI, 3 kV')).toBe('[M+H]+');
    // (nor is a "(−)" of the compound's name, or both signs, the ion's)
    for (const head of ['HRMS (ESI) m/z', 'HRMS (ESI) for (−)-12a', 'HRMS (ESI) (−)-1', 'HRMS (ESI) of the (−) enantiomer:', 'HRMS (ESI) (positive and negative) m/z']) expect(ion(head, 'C7H7O2', '123.0441')[0], head).toBeUndefined();
    // (a salt's anion is the ion itself: tetrafluoroborate, 11.0093 + 4 × 18.9984 + 0.0005 = 87.0035 from the masses of AME2020)
    const salt = { name: 'sodium tetrafluoroborate', values: {}, unrecognised: [], warnings: [] } as unknown as I.ImportedCompound;
    I.parseData('HRMS (ESI, −) m/z calcd for BF4 87.0035, found 87.0030.', salt);
    expect([salt.values.hrms?.adduct, salt.values.hrms?.formula]).toEqual(['[M]−', 'BF4-']);
  });
  it('is the radical anion with electron ionization, with its method read in every place', () => {
    for (const head of ['HRMS EIMS (−) m/z', 'HRMS GC-EI (−) m/z', 'HRMS electron impact (−) m/z', 'HRMS (EI) m/z: M-•', 'HRMS (EI−) m/z: [M]•']) expect(ion(head), head).toEqual(['[M]−•', 'C6F6']);
    // (the ion as it is printed, which the HRMS calculator reads too)
    expect(ion('HRMS (EI) m/z: [M]•−')).toEqual(['[M]•−', 'C6F6']);
    expect(ion('HRMS GC-EI m/z')[0]).toBe('[M]+•');
  });
});

describe('Manuscript Check: an er with a slash after its label', () => {
  it('is read as an er, not as an ee', () => {
    for (const t of ['er 97/3', 'er: 97/3', 'er (97/3)', 'e.r. 97/3', '97/3 er']) expect(eeValue(t), t).toEqual(['', 94, true]);
  });
});

describe('HRMS: a radical anion', () => {
  it('is read with its dot before a true minus sign', () => {
    for (const t of ['[M]•−', '[M]•-', '[M]−•', '[M]⁻•']) expect(parseAdduct(t).z, t).toBe(-1);
  });
});
