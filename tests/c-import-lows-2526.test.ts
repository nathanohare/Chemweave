// @vitest-environment jsdom
//
// HRMS formulas, ratios, adducts, prices in a title and institutions (coordinators #2526). The formulas are the lines' own,
// counted by hand (no source needed: a group has the atoms its line writes).
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';
import * as cites from '../src/document/live-cites';
import { newPara, paraText } from '../src/si/si-import-read';
import { delatex, surname } from '../src/document/references';

const formula = (ion: string) => I.parseHrms(`HRMS (ESI) m/z: calcd for ${ion}`)[2];
/** What Import SI stores of an HRMS line, and of a line of its own. */
const stored = (ion: string) => { const into = I.newCompound('1', 'Example'); I.parseData(`HRMS (ESI) m/z: calcd for ${ion}; found 100.0000.`, into); return into.values.hrms; };
const read = (line: string) => { const into = I.newCompound('1', 'Example'); I.parseData(line, into); return into; };

describe('The formula of an HRMS line', () => {
  it('is read before a method with a hyphen', () => {
    for (const s of ['(ESI-TOF)+', '(HR-ESI)+', '(EI-MS)+', '(LC-MS)+', '(TOF-MS)+', '(Orbitrap)+']) expect(formula(`C10H12NO2${s} 178.0863`), s).toBe('C10H12NO2+');
    expect(stored('C10H12NO2(ESI-TOF)+ 178.0863')).toMatchObject({ adduct: '[M+H]+', formula: 'C10H11NO2' });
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
    // (another ion later in the line says nothing of the calculated one: 655.1594 is [Ir(ppy)3]+, an electron, 0.0005, less)
    expect(stored('[Ir(ppy)3]+ 655.1594, found 655.1590; [(ppy)3IrH]+ 656.1672')).toMatchObject({ adduct: '[M]+' });
    // (a metallocene's hydride, and one with a neutral ligand, are ions of their own)
    for (const ion of ['(Cp)2ReH+ 317.0', '(Ind)2FeH+ 287.0', '(bpy)2Ru(CO)H+ 443.0']) expect(stored(ion), ion).toMatchObject({ adduct: '[M]+' });
  });
  it('keeps its mass number without brackets', () => {
    for (const s of ['M+₇Li', 'M+⁷Li', 'M+₇Li+', 'M+⁷Li⁺']) expect(stored(`${s} 169.0835`), s).toMatchObject({ adduct: '[M+⁷Li]+' });
    // (as Word and a PDF give it, a run of its own above or below the line)
    for (const valign of ['super', 'sub'] as const) expect(paraText(newPara([{ text: 'calcd for M+' }, { text: '7', valign }, { text: 'Li' }]))).toBe('calcd for M+⁷Li');
    expect(['M+Na', 'M+Na⁺', 'M−H⁻'].map((s) => stored(`${s} 169.0835`))).toMatchObject([{ adduct: '[M+Na]+' }, { adduct: '[M+Na]+' }, { adduct: '[M−H]−' }]);
  });
});

describe('A dr in Import SI', () => {
  it('is read after "dr." with a sign before the ratio', () => {
    for (const s of ['dr. >20:1', 'dr. > 20:1', 'dr. = >20:1']) expect(read(`97:3 er, ${s}.`).values, s).toMatchObject({ ee: { value: '97:3 er' }, dr: { value: '>20:1' } });
    // (the ratio before a recrystallization is not the product's)
    for (const s of ['dr. >20:1', 'dr >20:1', 'dr. 8:1']) expect(read(`97:3 er, ${s} before recrystallization, dr 5:1 after recrystallization.`).values.dr, s).toEqual({ value: '5:1' });
  });
  it('is read before a person in brackets, whose title is no method', () => {
    for (const [who, more] of [['Dr. Lee', []], ['Dr. J. Lee', []], ['Prof. J. A. Doe', []], ['Dr. Lee, 2 runs', ['(Dr. Lee, 2 runs)']], ['Dr. Lee; NMR', ['(Dr. Lee; NMR)']], ['Dr. Lee) (NMR', ['(Dr. Lee) (NMR)']]] as [string, string[]][]) {
      const into = read(`94% ee, 90:10 dr (${who}).`);
      expect([into.values, into.unrecognised], who).toEqual([{ ee: { value: '94% ee' }, dr: { value: '90:10' } }, more]);
    }
  });
  it('that says "not determined" is no note of the yield', () => {
    for (const s of ['d. r. not determined', 'd.r. not determined', 'e.r. not determined']) {
      const into = read(`Isolated as a white solid (45 mg, 90%, ${s}).`);
      expect([into.values.yield, into.unrecognised], s).toEqual([{ mass: '45', mass_unit: 'mg', percent: '90' }, [s]]);
    }
    // (what else the note says stays in it, and what nothing else reads)
    const both = read('Isolated as a white solid (45 mg, 90% over two steps, d. r. not determined).');
    expect([both.values.yield, both.unrecognised]).toEqual([{ mass: '45', mass_unit: 'mg', percent: '90', note: 'over two steps' }, ['d. r. not determined']]);
    for (const s of ['D. R. not determined', 'by Dr. Lee']) expect(read(`Isolated as a white solid (45 mg, 90%, ${s}).`).values.yield?.note, s).toBe(s);
  });
  it('with points stays whole among the unread text, with the next sentence', () => {
    expect(read('94% ee, 90:10 d. r. 5:1 mixture of rotamers.').unrecognised.join(' ')).toContain('90:10 d. r. 5:1 mixture of rotamers');
  });
});

it('Math written with ensuremath is read after two prices in a title', () => {
  expect(delatex('From $5 and $10 \\ensuremath{^{13}}C and $x^2$')).toBe('From $5 and $10 ¹³C and x²');
  expect(delatex('A $5x$ and \\ensuremath{\\beta}')).toBe('A 5x and β');
  expect(delatex('$2 Ca^\\ensuremath{2+}$')).toBe('2 Ca²⁺');
});

it('An institution’s name in another language is a group’s, however its first word is written', () => {
  for (const name of ['École Example', 'Grupo Example', 'Banco Example', 'L’École Example', 'Équipe Example', 'Institut ABC', 'Institut A', 'Grupo A', 'Banco BCP', 'Equipo MIT']) expect(surname(name), name).toBe(name);
  expect(['Jane Grupo', 'Banco MJ', 'Escola J.', 'Banco M. J.', 'Banco M J', 'Banco MJ Jr.', 'Grupo A. B.'].map(surname)).toEqual(['Grupo', 'Banco', 'Escola', 'Banco', 'Banco', 'Banco', 'Grupo']);
  const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
  for (const name of ['École Example', 'L’École Example']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name},</author>`);
});
