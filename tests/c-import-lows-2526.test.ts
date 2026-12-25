// @vitest-environment jsdom
//
// HRMS formulas, ratios, adducts, prices in a title and institutions (coordinators #2526). The formulas are the lines' own,
// counted by hand (no source needed: a group has the atoms its line writes).
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';
import * as cites from '../src/document/live-cites';
import { parseValues } from '../src/si/ms-parse';
import { delatex, surname } from '../src/document/references';

const formula = (ion: string) => I.parseHrms(`HRMS (ESI) m/z: calcd for ${ion}`)[2];
/** What Import SI stores of an HRMS line, and of a line of its own. */
const stored = (ion: string) => { const into = I.newCompound('1', 'Example'); I.parseData(`HRMS (ESI) m/z: calcd for ${ion}; found 100.0000.`, into); return into.values.hrms; };
const read = (line: string) => { const into = I.newCompound('1', 'Example'); I.parseData(line, into); return into; };

describe('The formula of an HRMS line', () => {
  it('is not read in part where a group is only a word', () => {
    for (const s of ['C10H12(Unknown)', '(C10H12(Unknown))', 'C10H12(Unknown)(μ-H)', 'C10H12(Unknown)C3H4NOSCl']) expect(formula(`${s} 200.1000`), s).toBe('');
    // (a word that says how it was measured is no group)
    for (const s of ['Found 178.1', 'Orbitrap', 'Monoisotopic', 'Measured']) expect(formula(`C10H12NO2(${s}) 178.0863`), s).toBe('C10H12NO2');
  });
  it('is read before a method with a hyphen', () => {
    for (const s of ['(ESI-TOF)+', '(HR-ESI)+', '(EI-MS)+', '(LC-MS)+', '(TOF-MS)+', '(Orbitrap)+']) expect(formula(`C10H12NO2${s} 178.0863`), s).toBe('C10H12NO2');
    // (a group with a hyphen in its name still isn't counted)
    expect(formula('C10H12(t-bu)+ 178.0863')).toBe('');
  });
  it('is read with a hapticity before three levels of brackets', () => {
    // (a ferrocene with C(CH2OCH3)3 on each ring, C24H38FeO6: 478.2018 from C 12, H 1.007825, O 15.994915 and Fe 55.934936, NIST)
    expect(stored('(η5-C5H4(C(CH2(OCH3))3))2Fe+ 478.2012')).toMatchObject({ adduct: '[M]+', formula: 'C24H38FeO6+' });
  });
});

describe('An adduct', () => {
  it('is [M+H]+ of a neutral complex with its ligands before the metal', () => {
    // (tris(2-phenylpyridinato)iridium(III), C33H24IrN3, 655.1599, and its acetylacetonate C27H23IrN2O2, 600.1389, from C 12, H 1.007825,
    // N 14.003074, O 15.994915 and Ir 192.962926 (NIST, Atomic Weights and Isotopic Compositions), and 1.0073 for a proton)
    for (const ion of ['(ppy)3IrH+', '[(ppy)3IrH]+']) expect(stored(`${ion} 656.1672`), ion).toMatchObject({ adduct: '[M+H]+', formula: 'C33H24IrN3' });
    for (const ion of ['(ppy)2Ir(acac)H+', '(ppy)2(acac)IrH+']) expect(stored(`${ion} 601.1467`), ion).toMatchObject({ adduct: '[M+H]+', formula: 'C27H23IrN2O2' });
    // (a metallocene's hydride, and one with a neutral ligand, are ions of their own)
    for (const ion of ['(Cp)2ReH+ 317.0', '(bpy)2Ru(CO)H+ 443.0']) expect(stored(ion), ion).toMatchObject({ adduct: '[M]+' });
  });
  it('keeps its mass number without brackets', () => {
    for (const s of ['M+₇Li', 'M+⁷Li', 'M+₇Li+', 'M+⁷Li⁺']) expect(stored(`${s} 169.0835`), s).toMatchObject({ adduct: '[M+⁷Li]+' });
    expect(['M+Na', 'M+Na⁺', 'M−H⁻'].map((s) => stored(`${s} 169.0835`))).toMatchObject([{ adduct: '[M+Na]+' }, { adduct: '[M+Na]+' }, { adduct: '[M−H]−' }]);
  });
});

describe('A dr in Import SI', () => {
  it('is read after "dr." with a sign before the ratio', () => {
    for (const s of ['dr. >20:1', 'dr. > 20:1', 'dr. = >20:1']) expect(read(`97:3 er, ${s}.`).values, s).toMatchObject({ ee: { value: '97:3 er' }, dr: { value: '>20:1' } });
  });
  it('is read before a person in brackets, whose title is no method', () => {
    for (const [who, more] of [['Dr. Lee', []], ['Dr. J. Lee', []], ['Prof. J. A. Doe', []], ['Dr. Lee, 2 runs', ['(Dr. Lee, 2 runs)']]] as [string, string[]][]) {
      const into = read(`94% ee, 90:10 dr (${who}).`);
      expect([into.values, into.unrecognised], who).toEqual([{ ee: { value: '94% ee' }, dr: { value: '90:10' } }, more]);
    }
  });
  it('is read after an er with its label first', () => {
    for (const er of ['er 97:3,', 'er 97:3 (HPLC)', 'e.r. = 97:3 and']) expect(read(`${er} 90:10 d. r. 5:1 mixture of rotamers.`).values, er).toMatchObject({ ee: { value: '97:3 er' }, dr: { value: '90:10' } });
  });
  it('is the ratio before it, not that of the next sentence, also where it could be a time', () => {
    for (const r of ['1:20', '15:10']) for (const label of ['dr.', 'd. r.']) expect(read(`Isolated as a white solid (45 mg, 90%, ${r} ${label} 5:1 mixture of rotamers).`).values.dr, r + label).toEqual({ value: r });
    expect(read('Isolated as a white solid (45 mg, 90%, at 12:30 dr. 5:1).').values.dr).toEqual({ value: '5:1' });
    expect(parseValues('Compound 3: 10 dr. 5:1 mixture of diastereomers')).toMatchObject({ dr: '5:1' });
  });
  it('that says "not determined" is no note of the yield', () => {
    for (const s of ['d. r. not determined', 'd.r. not determined', 'e.r. not determined']) {
      const into = read(`Isolated as a white solid (45 mg, 90%, ${s}).`);
      expect([into.values.yield, into.unrecognised], s).toEqual([{ mass: '45', mass_unit: 'mg', percent: '90' }, [s]]);
    }
  });
});

it('Math written with ensuremath is read after two prices in a title', () => {
  expect(delatex('From $5 and $10 \\ensuremath{^{13}}C and $x^2$')).toBe('From $5 and $10 ¹³C and x²');
  expect(delatex('A $5x$ and \\ensuremath{\\beta}')).toBe('A 5x and β');
});

it('An institution’s name in another language is a group’s, however its first word is written', () => {
  for (const name of ['École Example', 'Grupo Example', 'Banco Example', 'L’École Example', 'Équipe Example']) expect(surname(name), name).toBe(name);
  expect(['Jane Grupo', 'Banco MJ', 'Escola J.'].map(surname)).toEqual(['Grupo', 'Banco', 'Escola']);
  const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
  for (const name of ['École Example', 'L’École Example']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name},</author>`);
});
