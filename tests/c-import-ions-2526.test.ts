// @vitest-environment jsdom
//
// The ion an HRMS line calculates (coordinators #2526): lowered mass numbers, two pluses, a second ion after a slash and
// losses without brackets. The formulas are the lines' own, counted by hand (no source needed: an adduct's parts taken off).
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';

/** What Import SI stores of an HRMS line. */
const stored = (ion: string) => { const into = I.newCompound('1', 'Example'); I.parseData(`HRMS (ESI) m/z: calcd for ${ion}; found 100.0000.`, into); return into.values.hrms; };

describe('The ion of an HRMS line', () => {
  it('is an adduct with ammonium whose mass number is typed below the line, without brackets', () => {
    for (const s of ['M+₁₅NH₄', 'M+₁₅NH4']) expect(stored(`${s} 169.0835`), s).toMatchObject({ adduct: '[M+¹⁵NH4]+' });
  });
  it('is the ion itself where a metal hydride has two pluses', () => {
    // (tris(2-phenylpyridinato)iridium, C33H24IrN3, and the H; no source needed: counted from the ligands' formula C11H8N)
    for (const ion of ['[(ppy)3IrH]++', '[Ir(ppy)3H]++', '[(ppy)3IrH]⁺⁺']) expect(stored(`${ion} 328.0836`), ion).not.toMatchObject({ formula: 'C33H23IrN3' });
    expect(stored('[(ppy)3IrH]++ 328.0836')).toMatchObject({ adduct: '[M]2+', formula: 'C33H25IrN3²⁺' });
    expect(stored('[(ppy)3IrH]+ 656.1672')).toMatchObject({ adduct: '[M+H]+', formula: 'C33H24IrN3' });
  });
  it('is the first of two parted by a slash or a comma', () => {
    for (const by of ['/', ', ', '; ']) expect(stored(`[Ir(ppy)3]+${by}[(ppy)3IrH]+ 655.1594`), by).toMatchObject({ adduct: '[M]+', formula: 'C33H24IrN3+' });
  });
  it('has the formula after a loss of water, ammonia or CO2, not the loss itself', () => {
    // (C10H13NO2 with a proton and without water is C10H12NO+)
    for (const s of ['M+H-H2O C10H12NO', 'M+H−H2O C10H12NO+', 'M+H − H2O C10H12NO+']) expect(stored(`${s} 162.0913`), s).toMatchObject({ adduct: '[M+H−H2O]+', formula: 'C10H13NO2' });
    expect(stored('M−H−CO2 C9H10N− 132.0819')).toMatchObject({ adduct: '[M−H−CO2]−', formula: 'C10H11NO2' });
    expect(stored('M+H C10H12NO2 178.0863')).toMatchObject({ adduct: '[M+H]+', formula: 'C10H11NO2' });
  });
  it('is read with an en dash and with two protons without brackets', () => {
    expect(stored('M–H C10H10NO2− 176.0717')).toMatchObject({ adduct: '[M−H]−', formula: 'C10H11NO2' });
    for (const s of ['M+H−H2O']) expect(JSON.stringify(stored(`${s} 162.0913`)), s).not.toMatch(/"formula":"H2O/);
    // (two protons, C10H15NO2 less two H)
    expect(stored('M+2H C10H15NO2 90.5545')).toMatchObject({ adduct: '[M+2H]2+', formula: 'C10H13NO2' });
    // (not M+ alone)
    expect(JSON.stringify(stored('M+2H C10H15NO2 90.5545'))).not.toContain('[M]+');
  });
});
