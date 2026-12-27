// @vitest-environment jsdom
//
// HRMS formulas, adducts and institutions (coordinators #2526). The formulas are the lines' own,
// counted by hand (no source needed: a group has the atoms its line writes).
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';
import * as cites from '../src/document/live-cites';
import { newPara, paraText } from '../src/si/si-import-read';
import { surname } from '../src/document/references';

/** What Import SI stores of an HRMS line, and of a line of its own. */
const stored = (ion: string) => { const into = I.newCompound('1', 'Example'); I.parseData(`HRMS (ESI) m/z: calcd for ${ion}; found 100.0000.`, into); return into.values.hrms; };

describe('The formula of an HRMS line', () => {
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
    // (as Word and a PDF give it, a run of its own above the line; how many, in an ordinary or lowered run, stays a count)
    const line = (valign?: 'super' | 'sub' | 'normal', n = '7', el = 'Li') => paraText(newPara([{ text: 'calcd for M+' }, { text: n, valign }, { text: el }] as Parameters<typeof newPara>[0]));
    expect(line('super')).toBe('calcd for M+⁷Li');
    for (const valign of [undefined, 'normal'] as const) expect(line(valign, '2', 'H')).toBe('calcd for M+2H');
    expect(line('sub', '2', 'H')).not.toContain('²');
    // (before the formula too, and with ammonium)
    expect(stored('M+⁷Li C10H10LiO2+ 169.0835')).toMatchObject({ adduct: '[M+⁷Li]+' });
    expect(stored('M+¹⁵NH4 169.0835')).toMatchObject({ adduct: '[M+¹⁵NH4]+' });
    expect(['M+Na', 'M+Na⁺', 'M−H⁻'].map((s) => stored(`${s} 169.0835`))).toMatchObject([{ adduct: '[M+Na]+' }, { adduct: '[M+Na]+' }, { adduct: '[M−H]−' }]);
  });
});

it('An institution’s name in another language is a group’s, however its first word is written', () => {
  for (const name of ['École Example', 'Grupo Example', 'Banco Example', 'L’École Example', 'Équipe Example', 'Institut ABC', 'Institut A', 'Grupo A', 'Banco BCP', 'Equipo MIT']) expect(surname(name), name).toBe(name);
  expect(['Jane Grupo', 'Banco MJ', 'Escola J.', 'Banco M. J.', 'Banco M J', 'Banco MJ Jr.', 'Grupo A. B.', 'Banco A. B', 'Banco MJ M.D.'].map(surname)).toEqual(['Grupo', 'Banco', 'Escola', 'Banco', 'Banco', 'Banco', 'Grupo', 'Banco', 'Banco']);
  const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
  for (const name of ['École Example', 'L’École Example']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name},</author>`);
});
