// @vitest-environment jsdom
//
// Import SI's HRMS formulas, PubMed IDs, EndNote authors and names in reference lists: small fixes of 24 December 2026.
// Every name here is made up. Formulas are the sum of what each one prints (CH3 three times is C3H9), and the ligands'
// are those of the free molecule or its anion: 2,2'-bipyridine C10H8N2 (PubChem CID 1474), acetate C2H3O2 (CID 175).
// m/z are the sums of the 2021 atomic masses of IUPAC less the electrons gone, as in tests/b-refs-ions-2169.test.ts.

import { describe, expect, it } from 'vitest';
import { delatex, groupLike, shortLabel, surname, type Reference } from '../src/document/references';
import * as cites from '../src/document/live-cites';
import { parsePmids } from '../src/library/online';
import { parseCompound, parseData, parseHrms } from '../src/si/si-import';
import * as chem from '../src/si/chem';

const printed = (ion: string) => parseHrms(`HRMS (ESI) m/z calcd for ${ion} 82.0651, found 82.0650`)[2];
/** The formula with its elements added up, in Hill order, and its charge as read. */
const hill = (ion: string) => { const f = printed(ion), m = /^(.*?)([²³⁴]?[+−-]?)$/.exec(f)!; return f && chem.hillFormula(chem.labeledFormula(m[1])) + m[2]; };
const hrms = (name: string, line: string) => { const c = parseCompound('1', name, []); parseData(line, c); return [c.values.hrms?.adduct, c.values.hrms?.formula]; };

describe('Formulas in Import SI', () => {
  it('a condensed formula is read whole', () => {
    expect(['C16H33N(CH3)3+', '(CH3)4N+', '[(CH3)4N]+', '((CH3)4N)+', 'C6H4(CH3)2+', '(Ph3P)2N+', 'N(CH2CH(CH3)2)4+'].map(hill))
      .toEqual(['C19H42N+', 'C4H12N+', 'C4H12N+', 'C4H12N+', 'C8H10+', 'C36H30NP2+', 'C16H36N+']);
    expect(printed('[13C]H3(CH2)2+')).toBe('[13C]H3C2H4+');
    // tetramethylammonium, C4H12N+: 4 x 12 + 12 x 1.007825 + 14.003074 - 0.000549 = 74.0964
    expect(hrms('Tetramethylammonium salt', 'HRMS (ESI) m/z: calcd for (CH3)4N+ 74.0964; found 74.0963.')).toEqual(['[M]+', 'C4H12N+']);
  });
  it('a formula with a group that is not known is not read in part, and an adduct or a number in brackets is no group', () => {
    expect([printed('C10H12(Unknown)3+'), printed('[Ru(CO)2(Unknown)]+')]).toEqual(['', '']);
    expect([printed('C10H12NO2(M+H)+'), printed('C10H12NO2(3a)'), printed('(C9H12NO)+'), printed('(C10H16N2)2+')]).toEqual(['C10H12NO2', 'C10H12NO2', 'C9H12NO+', 'C10H16N2²+']);
    expect(parseHrms(`HRMS calcd for ${'('.repeat(3000)}C${')3'.repeat(3000)}`)[2]).toBe('');
  });
  it('a complex ion with its ligands named has its formula', () => {
    expect(['[Ru(bpy)3]2+', '[(bpy)3Ru]2+', '[Pd(OAc)3]−'].map(hill)).toEqual(['C30H24N6Ru²+', 'C30H24N6Ru²+', 'C6H9O6Pd−']);
  });
  it('an oxidation state, a note or a single letter in brackets adds no atoms', () => {
    // vanadyl acetylacetonate's cation and trisoxalatoferrate: acetylacetonate C5H7O2, oxalate C2O4 (PubChem CID 31261 and 971, less their acid hydrogens)
    expect(['[Ru(II)(bpy)3]2+', '[Fe(III)(CN)6]3−', '[V(O)(acac)2]+', '[Fe(ox)3]3−', 'C6H5C(O)OCH3Na+', '[Cu(bpy)2(I)]+', '[Cu(I)(bpy)2]+'].map(hill)).toEqual(['C30H24N6Ru²+', 'C6FeN6³−', 'C10H14O5V+', 'C6FeO12³−', 'C8H8NaO2+', 'C20H16CuIN4+', 'C20H16CuN4+']);
    expect(['C10H12O(S)', 'C10H12NO2(I)', 'C10H12NO2(M)2', '[Ru(BPY)3]2+', '[(CH3)2N]2CH+', '([13C]H3)4N+'].map(printed)).toEqual(['C10H12O', 'C10H12NO2', 'C10H12NO2', '', '', '']);
    const start = performance.now();
    printed(`[A(${'Ph9'.repeat(20)})2]+ `.repeat(1500));
    expect(performance.now() - start).toBeLessThan(2000);
  });
  it('a charge after a space is kept', () => {
    expect([printed('C10H16N2 2+'), printed('C10H16N2 ²⁺'), printed('C4H4O4 2−')]).toEqual(['C10H16N2²+', 'C10H16N2²+', 'C4H4O4²−']);
    expect(printed('C10H12NO2 2- phenyl')).toBe('C10H12NO2');
  });
  it('a radical ion is the molecule itself, not a protonated one', () => {
    // naphthalene, C10H8 (PubChem CID 931): 10 x 12 + 8 x 1.007825 -/+ 0.000549 = 128.0621 and 128.0631
    expect(hrms('Compound 2', 'HRMS (ESI) m/z: calcd for C10H8•+ 128.0621; found 128.0620.')).toEqual(['[M]+•', 'C10H8']);
    expect(hrms('Compound 2', 'HRMS (ESI) m/z: calcd for C10H8+• 128.0621; found 128.0620.')).toEqual(['[M]+•', 'C10H8']);
    expect(hrms('Compound 2', 'HRMS (ESI) m/z: calcd for C10H8•− 128.0631; found 128.0630.')).toEqual(['[M]−•', 'C10H8']);
    // (with two charges: 128.0626 less two electrons, over 2)
    expect(hrms('Compound 2', 'HRMS (ESI) m/z: calcd for C10H8•2+ 64.0308; found 64.0307.')).toEqual(['[M]2+•', 'C10H8']);
    // (the dot of a salt or a solvate is no radical's)
    for (const s of ['C19H42N+·Br−', 'C19H42N+· Cl−', 'C19H42N+·H2O', 'C19H42N+·2H2O']) expect(parseHrms(`HRMS (ESI) m/z: calcd for ${s} 284.3312`)[0].adduct, s).toBeUndefined();
    // (an adduct printed is the one kept)
    expect(parseHrms('HRMS (ESI) [M+H]+ m/z calcd for C10H9•+ 129.0699')[0].adduct).toBe('[M+H]+');
  });
});

describe('PubMed IDs in a list', () => {
  it('numbers with a closing bracket are the list\'s own', () => {
    expect([parsePmids('1) 123 2) 456'), parsePmids('(1) 123 (2) 456'), parsePmids('1) 31234567\n2) 31234568')]).toEqual([['123', '456'], ['123', '456'], ['31234567', '31234568']]);
    expect(parsePmids('31234567 (2020)')).toEqual(['31234567']);
    expect([parsePmids('PMIDs: 1) 31234567 2) 31234568'), parsePmids('1)123 2)456'), parsePmids('1) 31234567 2) 31234568 3'), parsePmids('1) 31234567 2')]).toEqual([['31234567', '31234568'], ['123', '456'], ['31234567', '31234568'], ['31234567']]);
    expect([parsePmids('PMIDs: 1) 31234567\n2) 31234568\n3) 31234569'), parsePmids('PMIDs:\n1) 31234567\n2) 31234568'), parsePmids('PMIDs: 1) 31234567 (2020)'), parsePmids('PMID: 31234567\n2) Smith J')]).toEqual([['31234567', '31234568', '31234569'], ['31234567', '31234568'], ['31234567'], ['31234567']]);
    expect([parsePmids('(2020) 142, 1234'), parsePmids('(12) 3456 789')]).toEqual([[], []]);
  });
  it('the next record\'s number after "and" is no ID', () => {
    expect(parsePmids('PMIDs: 31234567, 31234568 and 2: Smith')).toEqual(['31234567', '31234568']);
    expect([parsePmids('PMIDs: 31234567 and 2) Smith J'), parsePmids('PMIDs: 31234567 and 1234: notes')]).toEqual([['31234567'], ['31234567', '1234']]);
    expect(parsePmids('PMIDs: 31234567 and 31234568: notes')).toEqual(['31234567', '31234568']);
  });
});

describe('Names in references', () => {
  it('a person with a small word in the family name goes to EndNote as a person', () => {
    const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
    const back = (name: string) => /<author>(.*?)<\/author>/.exec(cites.endNoteRecord({ ...ref, authors: [name] }))![1];
    expect([back('Jane van Example'), back('Jane van der Example'), back('Example Society')]).toEqual(['Jane van Example', 'Jane van der Example', 'Example Society,']);
  });
  it('an institution with a small word is still a group', () => {
    const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
    for (const name of ['Institut de Example', 'Banco del Example', 'Museum van Example']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name},</author>`);
    for (const name of ['Colleen van Example', 'Bankole van Example', 'Constance de Example']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name}</author>`);
  });
  it('initials after a family name are not taken for it', () => {
    expect(['Smith JA', 'Smith J', 'Smith J. A.', 'van der Berg AB', 'Smith JTB'].map(surname)).toEqual(['Smith', 'Smith', 'Smith', 'van der Berg', 'Smith']);
    expect(['Li XU', 'Bruce LEE', 'J. A. Smith', 'J A Smith', 'J. NG', 'IUPAC', '', 'Jane LY', 'John FRY', 'John Smith MD', 'Smith JA Jr'].map(surname)).toEqual(['XU', 'LEE', 'Smith', 'Smith', 'NG', 'IUPAC', '', 'LY', 'FRY', 'Smith', 'Smith']);
  });
  it('a group that starts with a country\'s initials is named whole', () => {
    expect([surname('U.K. Met Office'), groupLike('U.K. Met Office'), surname('U.S. EPA')]).toEqual(['U.K. Met Office', true, 'U.S. EPA']);
    expect([surname('U.S. Example Jane Roe'), groupLike('U.S. Example Roe'), surname('UK Met Office'), surname('U. S. Geological Survey')]).toEqual(['Roe', false, 'UK Met Office', 'U. S. Geological Survey']);
    expect(shortLabel({ authors: ['U.K. Met Office'], title: 'T', year: '2020' } as Reference)).toBe('U.K. Met Office 2020');
  });
  it('a superscript in a box or in two pairs of braces is raised', () => {
    expect(['Ca$^\\mbox{2+}$', 'Ca$^\\mathrm{{2+}}$', 'Ca$^{\\mathrm{{2+}}}$', 'Ca$^{2+}$'].map(delatex)).toEqual(['Ca²⁺', 'Ca²⁺', 'Ca²⁺', 'Ca²⁺']);
    expect(delatex(`$^${'{'.repeat(20000)}$`)).toBeTypeOf('string');
  });
});
