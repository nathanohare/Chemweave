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
  it('has no adduct and no formula where the line gives another ion too, and a warning says so', () => {
    const read = (s: string) => { const into = I.newCompound('1', 'Example'); I.parseData(`HRMS (ESI) m/z: ${s}`, into); return { hrms: into.values.hrms, said: into.warnings.join(' ') }; };
    // (C16H16O4 with a proton is C16H17O4+, 273.1121: counted; its other ions [M]+•, [M+Na]+, [M+NH4]+, [2M+H]+ and [M−H]−)
    for (const s of ['C16H17O4+ 273.1121; 2M+H 545.2170', 'C16H17O4+ 273.1121; 2M+H 545.22', 'C16H17O4+ 273.1121; 2M+H', 'C16H17O4+ 273.1121, 545.2170 [2M+H]+', 'C16H17O4+ [M+H]+ / [2M+H]+ 273.1121 (found 273.1118) / 545.2170',
      'C16H17O4+ 273.1121; [M+Na]+ C16H16NaO4+ 295.0941', 'C16H17O4 273.1121 [M+Na]+ 295.0941', 'C16H17O4 [M+H]+ 273.1121; [M+Na]+ 295.0941', 'C16H17O4+ 273.1121; 272.1043 [M]+', 'C16H16O4+ 272.1043, 273.1121 [M+H]+',
      'C16H17O4+ 273.1121; [M−H]− 271.0976', 'C16H20NO4+ 290.1387, [M+NH4]+; [M+H]+ 273.1121']) {
      const { hrms, said } = read(`calcd for ${s}; found 273.1118.`);
      expect(hrms, s).not.toHaveProperty('adduct');
      expect(hrms, s).not.toHaveProperty('formula');
      expect(said, s).toContain('gives more than one ion');
      expect(said, s).toContain(/C16H\d+N?O4/.exec(s)![0]);
    }
    expect(read('calcd 295.0941 [M+Na]+, 311.0680; found 295.0940.').said).toContain('gives more than one ion');
    // (one ion: its adduct twice, a peak of its isotopes, the value found, a percentage, and a second "calcd" with its own ion)
    for (const s of ['C16H17O4 [M+H]+ 273.1121, found [M+H]+ 273.1118', 'C16H17O4 [M+H]+ 273.1121, 274.1155 (17.3%), found 273.1118', 'C16H17O4 273.1121 [M+H]+ (100.00%), found 273.1118',
      'C16H17O4 [M+H]+ 273.1121, found 273.1118; [M+Na]+ calcd for C16H16NaO4 295.0941, found 295.0940', 'C16H17O4 [M+H]+ 273.1121, found 273.1118, calcd for C16H16NaO4 [M+Na]+ 295.0941, found 295.0940']) {
      const { hrms, said } = read(`calcd for ${s}.`);
      expect(hrms, s).toMatchObject({ adduct: '[M+H]+', formula: 'C16H16O4', found: '273.1118' });
      expect(said, s).toBe('');
    }
    expect(read('calcd for C32H33O8+ 545.2170, found 545.2168 [2M+H]+.').hrms).toMatchObject({ adduct: '[2M+H]+', formula: 'C16H16O4' });
    // (the metal's H stays where only the second ion is in brackets)
    expect(stored('C33H25IrN3+/[(ppy)3IrH]++ 656.1672')).toEqual(stored('C33H25IrN3+ 656.1672'));
  });
  it('is read with its charge, spaces and dashes without brackets, and with no formula', () => {
    for (const s of ['2M+H+', '2M + H', '2M+H⁺']) expect(stored(`${s} C20H27N2O4+ 359.1965`), s).toMatchObject({ adduct: '[2M+H]+', formula: 'C10H13NO2' });
    expect(stored('2M+Na⁺ C20H26N2NaO4+ 381.1785')).toMatchObject({ adduct: '[2M+Na]+', formula: 'C10H13NO2' });
    expect(stored('M–H C10H10NO2− 176.0717')).toMatchObject({ adduct: '[M−H]−', formula: 'C10H11NO2' });
    expect(stored('2M+₁₅NH₄ 340.1000')).toMatchObject({ adduct: '[2M+¹⁵NH4]+' });
    for (const s of ['M+H−H2O', '2M+H−H2O']) expect(JSON.stringify(stored(`${s} 162.0913`)), s).not.toMatch(/"formula":"H2O/);
    // (two protons, C10H15NO2 less two H)
    expect(stored('M+2H C10H15NO2 90.5545')).toMatchObject({ adduct: '[M+2H]2+', formula: 'C10H13NO2' });
    // (not M+ alone)
    expect(JSON.stringify(stored('M+2H C10H15NO2 90.5545'))).not.toContain('[M]+');
  });
  it('is a dimer’s without brackets too', () => {
    // (two of C10H13NO2 and a proton, C20H27N2O4+; without water C20H25N2O3+)
    expect(stored('2M+H C20H27N2O4+ 359.1965')).toMatchObject({ adduct: '[2M+H]+', formula: 'C10H13NO2' });
    expect(stored('2M+H−H2O C20H25N2O3+ 341.1860')).toMatchObject({ adduct: '[2M+H−H2O]+', formula: 'C10H13NO2' });
    expect(stored('2M+Na C20H26N2NaO4+ 381.1785')).toMatchObject({ adduct: '[2M+Na]+', formula: 'C10H13NO2' });
  });
});
