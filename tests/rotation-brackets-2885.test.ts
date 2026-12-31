// What stands in brackets after an optical rotation, for Import SI: a value is only taken from text read to its end, and the
// rest is kept as text. The texts are made up, with common solvents.
import { describe, expect, it } from 'vitest';
import { newCompound, parseData } from '../src/si/si-import';

/** A rotation's boxes with `inside` in its brackets, and the text no box holds. */
function read(inside: string, head = '[α]D'): { r: Record<string, string>; left: string } {
  const c = newCompound('1', 'x');
  parseData(`${head} +12.5 (${inside}).`, c);
  const { value, ...r } = c.values.rotation as Record<string, string>;
  expect(value, inside).toBe('+12.5');
  return { r, left: JSON.stringify([c.unrecognised, c.values.ee ?? '', c.values.dr ?? '']) };
}

describe('a rotation’s brackets in Import SI, read to their end', () => {
  it('give a solvent whose name starts with N- or a number', () => {
    for (const [inside, solvent] of [['c 1.0, N-methylpyrrolidone', 'N-methylpyrrolidone'], ['c 1.0,N-methylpyrrolidone', 'N-methylpyrrolidone'], ['c 1.0, N,N-dimethylformamide', 'N,N-dimethylformamide'], ['c 1.0, N, N-dimethylformamide', 'N, N-dimethylformamide'], ['c 1.0,1,2-dichloroethane', '1,2-dichloroethane'], ['c 1.0, 2-MeTHF', '2-MeTHF']]) expect(read(inside).r, inside).toEqual({ c: '1.0', solvent });
    const two = read('c 1.0, CHCl3; N-methylpyrrolidone');
    expect(two.r).toEqual({ c: '1.0', solvent: 'CHCl3' });
    expect(two.left).toContain('N-methylpyrrolidone');
  });
  it('give no concentration for a number in moles, a mass alone, a range or a power of ten, and keep it as text', () => {
    for (const c of ['c 0.5 M', 'c 1.0 mM', 'c 2 mg', 'c 1.0e-2 g/mL', 'c 1.0e-3 g/mL', 'c 1.0E-3', 'c 1.0 * 10^-2 g/mL', 'c 1.0 × 10−2', 'c 1.0 to 2.0', 'c 1.0—2.0', 'c 1.0 ± 0.1', 'c 1.0 wt%', 'c 1.0% w/w', 'c 1.0 equiv', 'c 1.0 mol/L', 'c 1.0 (M)', 'c 1.0 g', 'c 10 mg mL−3', 'c 0', 'c (mol/L) 1.0', '1 mM', '0.5 M']) {
      for (const s of ['N-methylpyrrolidone', 'CHCl3', '1,2-dichloroethane']) for (const gap of [', ', ',', '; ']) {
        const { r, left } = read(`${c}${gap}${s}`);
        expect(r, `${c}${gap}${s}`).toEqual({ solvent: s });
        expect(left, c).toContain(c);
      }
    }
  });
  it('give a concentration whose unit is in brackets or in capitals', () => {
    for (const [c, want] of [['c 1.0 (mg/mL)', '0.10'], ['c 1.0 [mg/mL]', '0.10'], ['c 1.0 MG/ML', '0.10'], ['c 1.0 (g/100 mL)', '1.0'], ['c (g/100 mL) 1.0', '1.0'], ['c [mg/mL] = 1.0', '0.10'], ['c 1.0, mg/mL', '0.10'], ['c 1.0%', '1.0'], ['c 1.0% w/v', '1.0'], ['c 1.0% (w/v)', '1.0']]) expect(read(`${c}, CHCl3`).r, c).toEqual({ c: want, solvent: 'CHCl3' });
  });
  it('read a decimal comma in the concentration and the temperature', () => {
    for (const inside of ['c 1,5 MeOH, 23,5 °C', 'c 1,5, MeOH, 23,5 °C', 'c 1.5, MeOH, 23,5 °C', 'c = 1,5; MeOH; 23,5 °C', 'c 1,5 in MeOH at 23,5 °C', 'c 1,5,MeOH,23,5 °C', 'c 1,5, MeOH 23,5 °C']) expect(read(inside).r, inside).toEqual({ c: '1.5', solvent: 'MeOH', temperature: '23.5' });
    // (against a name that starts with numbers of its own)
    for (const [inside, c, solvent] of [['c 1,2-propanol', '1', '2-propanol'], ['c 1,N-methylpyrrolidone', '1', 'N-methylpyrrolidone'], ['c 1,1,2-dichloroethane', '1', '1,2-dichloroethane'], ['c 1,5,1,2-dichloroethane', '1.5', '1,2-dichloroethane'], ['c 1,5,2-MeTHF', '1.5', '2-MeTHF'], ['c 1,5, 1,4-dioxane', '1.5', '1,4-dioxane']]) expect(read(inside).r, inside).toEqual({ c, solvent });
    expect(read('c 1,1,1,2-tetrachloroethane').r).not.toHaveProperty('c');
  });
  it('take nothing from a literature value or a second measurement', () => {
    for (const inside of ['c 1.0, CHCl3; lit. +12.0, c 0.5, MeOH', 'c 1.0, CHCl3 (lit. +12.0 (c 0.5, MeOH))', 'c 1.0, CHCl3; lit. +12.0, c 0.5, MeOH, 25 °C', 'c 1.0, CHCl3, lit.: +12.0 (c 0.5, MeOH, 25 °C, 546 nm)', 'c 1.0, CHCl3; reported +12.0, MeOH, 25 °C', 'c 1.0, CHCl3; c 0.5, MeOH', 'c 1.0, CHCl3; +14.2 at 25 °C in MeOH', 'CHCl3, c 1.0; MeOH, c 0.5']) {
      const { r, left } = read(inside);
      expect(r, inside).toEqual({ c: '1.0', solvent: 'CHCl3' });
      expect(left, inside).toContain('MeOH');
    }
    expect(read('lit. +12.0, c 0.5, MeOH, 25 °C').r).toEqual({});
  });
  it('take no remark or number for the solvent', () => {
    for (const inside of ['c 1.0, +0.125', 'c 1.0, 1 mM', 'c 1.0, 3 runs', 'c 1.0, 95% purity', 'c 1.0, major diastereomer']) expect(read(inside).r, inside).toEqual({ c: '1.0' });
    for (const [inside, solvent] of [['c 1.0, sulfolane', 'sulfolane'], ['c 1.0 in sulfolane', 'sulfolane'], ['c 1.0, CHCl3, sulfolane', 'CHCl3']]) expect(read(inside).r, inside).toEqual({ c: '1.0', solvent });
    expect(read('c 1.0, EtOH/H2O (4:1, v/v)').r.solvent).toBe('EtOH/H2O (4:1, v/v)');
    expect(read('c 1,25 °C, CHCl3').r).toEqual({ solvent: 'CHCl3' });
    expect(read('c 1.0, CHCl3 25 °C').r).toEqual({ c: '1.0', solvent: 'CHCl3', temperature: '25' });
    expect(read('c 1.0, CHCl3 (filtered through SiO2)').r).toEqual({ c: '1.0', solvent: 'CHCl3' });
  });
  it('give a solvent with what is said beside it, and no remark’s temperature or name', () => {
    for (const [inside, solvent] of [['c 1.0, CF3CH2OH', 'CF3CH2OH'], ['c 1.0, (CF3)2CHOH', '(CF3)2CHOH'], ['c 1.0, 95 % EtOH', '95 % EtOH'], ['c 1.0, CHCl3:MeOH = 9:1', 'CHCl3:MeOH = 9:1'], ['c 1.0 in 2,2,2-trifluoroethanol', '2,2,2-trifluoroethanol'], ['c 1.0 in CHCl3 (99% ee)', 'CHCl3'], ['c 1.0 CHCl3 >99% ee', 'CHCl3'], ['c 1.0, CHCl3, dried at 40 °C', 'CHCl3'], ['CHCl3, c 1.0; MeOH, 25 °C, c 0.5', 'CHCl3'], ['c 1.0, CHCl3; natural product: MeOH, 25 °C', 'CHCl3'], ['c 1.0, after recrystallization from EtOAc/hexane', ''], ['c 1.0, epoxide', '']]) expect(read(inside).r, inside).toEqual({ c: '1.0', ...(solvent ? { solvent } : {}) });
    expect(read('c 1.0, CF3COOH, 25 °C').r).toEqual({ c: '1.0', solvent: 'CF3COOH', temperature: '25' });
    expect(read('c 1.0, MeOH, entries 3,4').left).toContain('entries 3,4');
    // (a name's numbers are no concentration, nor is a number that could be read two ways)
    for (const inside of ['c 1,4-dioxane', 'c 2,2,2-trifluoroethanol', 'c 1,5,20 °C,MeOH']) expect(read(inside).r, inside).not.toHaveProperty('c');
  });
});

describe('two measurements in one rotation’s brackets (coordinators #2925)', () => {
  it('keep the first one’s concentration, solvent and temperature', () => {
    for (const [inside, want, over] of [
      ['10 mg/mL, MeOH; c 0.5, CHCl3, 25 °C', { c: '1.0', solvent: 'MeOH' }, 'c 0.5'],
      ['10 mg/mL; c 0.5', { c: '1.0' }, 'c 0.5'],
      ['c 1.0, CHCl3; MeOH, 25 °C, c 0.5', { c: '1.0', solvent: 'CHCl3' }, '25 °C'],
      ['c 1.0, CHCl3; 25 °C, MeOH, c 0.5', { c: '1.0', solvent: 'CHCl3' }, '25 °C'],
      ['c 1.0, CHCl3, MeOH, 25 °C, c 0.5', { c: '1.0', solvent: 'CHCl3' }, '25 °C'],
      ['CHCl3 (+14.2, MeOH, 25 °C)', { solvent: 'CHCl3' }, '25 °C'],
    ] as const) {
      const { r, left } = read(inside);
      expect(r, inside).toEqual(want);
      expect(left, inside).toContain(over);
    }
    // (a temperature of the first one's own is its)
    expect(read('CHCl3, c 1.0, 25 °C; MeOH, c 0.5').r).toEqual({ c: '1.0', solvent: 'CHCl3', temperature: '25' });
    expect(read('10 mg/mL, c 1.0, CHCl3').r).toEqual({ c: '1.0', solvent: 'CHCl3' });
    // (one with only its unit to say it is a concentration, and a first solvent with a remark)
    expect(read('MeOH, c 1.0; CHCl3, 5 mg/mL').r).toEqual({ c: '1.0', solvent: 'MeOH' });
    expect(read('c 1.0, CHCl3; 5 mg/mL, MeOH, 25 °C').r).toEqual({ c: '1.0', solvent: 'CHCl3' });
    expect(read('c 1.0, CHCl3 (99% ee); MeOH, 25 °C, c 0.5').r).toEqual({ c: '1.0', solvent: 'CHCl3' });
    expect(read('c 1.0, CHCl3, 10 mg/mL, 25 °C').r).toEqual({ c: '1.0', solvent: 'CHCl3', temperature: '25' });
    // (two in the same concentration)
    for (const inside of ['c 1.0, CHCl3; c 1.0, MeOH', 'c 1.0 in CHCl3; c 1.0 in MeOH', '10 mg/mL, CHCl3; c 1.0, MeOH']) expect(read(inside).r, inside).toEqual({ c: '1.0', solvent: 'CHCl3' });
    expect(read('c 1.0, CHCl3, 25 °C; c 1.0, MeOH, 20 °C').r).toEqual({ c: '1.0', solvent: 'CHCl3', temperature: '25' });
  });
  it('take the unit after a comma however it is written', () => {
    for (const unit of ['MG/ML', '[mg/mL]', '(MG/ML)', 'g/L', 'kg/m3']) expect(read(`c 1.0, ${unit}, CHCl3`).r, unit).toEqual({ c: '0.10', solvent: 'CHCl3' });
    const { r, left } = read('c 1.0, % w/w, MeOH');
    expect(r).toEqual({ solvent: 'MeOH' });
    expect(left).toContain('w/w');
  });
  it('read a comma before a percentage as a comma, and no single value from a range', () => {
    expect(read('c 1,95% EtOH').r).toEqual({ c: '1', solvent: '95% EtOH' });
    for (const [inside, c, solvent] of [['c 0,95% EtOH', '0.95', 'EtOH'], ['c 1,50% in MeOH', '1.50', 'MeOH'], ['c 2,50% w/v MeOH', '2.50', 'MeOH'], ['c 0,75% CHCl3', '0.75', 'CHCl3'], ['c 1,95% w/v EtOH', '1.95', 'EtOH']]) expect(read(inside).r, inside).toEqual({ c, solvent });
    expect(read('c 1.0 - 2-propanol').r).toHaveProperty('c', '1.0');
    expect(read('c 1–2 CHCl3').r).not.toHaveProperty('c');
  });
});
