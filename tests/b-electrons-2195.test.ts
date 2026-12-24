// @vitest-environment jsdom
//
// Electron Count: nitrosyls and substituted Cp anions; "2 Cl−" over an arrow in a Stoichiometry Table; the formula of an
// HRMS line whose ion has its charge on the line.
import { beforeAll, describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import type { StepMember } from '../src/chem/species';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { Doc } from '../src/model';
import { parseCompound, parseData } from '../src/si/si-import';
import { modalWindows } from './review-batch06-helpers';

beforeAll(modalWindows);

describe('Electron Count of nitrosyls', () => {
  const count = (label: string) => { const doc = new Doc(); const id = doc.edit('build', () => doc.addAtom(0, 0, 6, { label }).id); return countElectrons(doc, id)[0]; };
  it('NO is LX, three electrons, and the count says so', () => {
    // The 18-electron nitrosyls Mn(CO)4(NO), Co(CO)3(NO) and Cr(NO)4, each NO giving three electrons (counted neutral): Miessler,
    // Fischer and Tarr, Inorganic Chemistry, 5th ed., 2014, chapter 13; nitroprusside, [Fe(CN)5(NO)]2−, has 18 too
    for (const label of ['Mn(CO)4(NO)', 'Co(CO)3(NO)', 'Cr(NO)4', '[Fe(CN)5(NO)]2−', '[Fe(CN)5NO]2−']) expect(count(label).electrons, label).toBe(18);
    expect(count('Co(CO)3(NO)').notes.join()).toContain('counted as linear');
    const doc = new Doc(), id = doc.edit('build', () => doc.addAtom(0, 0, 6, { label: 'Co(CO)3(NO)' }).id), no = countElectrons(doc, id)[0].ligands.find((r) => r.name === 'NO')!;
    doc.edit('bent', () => doc.updateAtom(id, { ecount: { types: { [`NO|${no.auto}`]: 'X' } } }));
    expect(countElectrons(doc, id)[0].electrons).toBe(16);
    expect(countElectrons(doc, id)[0].notes.join()).not.toContain('linear');
    expect(count('Co(CO)4H').notes.join()).not.toContain('linear');
  });
  it('a nitrite bonded by its O is one X, and a bridging NO gives three electrons in all', () => {
    // nitritopentaamminecobalt(III), [Co(NH3)5(ONO)]2+, is octahedral d6 with 18 electrons, as the nitro isomer is (ibid., chapter 9)
    for (const label of ['[Co(NH3)5ONO]2+', '[Co(NH3)5(ONO)]2+']) expect([count(label).electrons, count(label).oxidation], label).toEqual([18, 3]);
    const doc = new Doc();
    const at = doc.edit('build', () => {
      const [a, b] = [0, 40].map((x) => doc.addAtom(x, 0, 27).id), no = doc.addAtom(20, 20, 6, { label: 'NO' }).id;
      for (const m of [a, b]) doc.addBond(m, no);
      return a;
    });
    const each = countElectrons(doc, at).map((c) => c.electrons - 9);
    expect(each.reduce((t, n) => t + n, 0)).toBe(3);
  });
  it('Cp over a ring anion with a group on it is still Cp', () => {
    const ferrocene = (group: string) => {
      const doc = new Doc();
      const id = doc.edit('build', () => {
        const m = doc.addAtom(0, 0, 26, { charge: 2 });
        for (const x of [-20, 20]) doc.addBond(m.id, doc.addAtom(x, 0, 6, { label: 'Cp', group }).id);
        return m.id;
      });
      const c = countElectrons(doc, id)[0];
      return [c.classification, c.oxidation, c.electrons];
    };
    // Fe(II) with two Cp ligands has 18 electrons (ibid.), and so has 1,1′-dimethylferrocene
    for (const group of ['[CH-]1C=CC=C1', '[C-]1(C)C=CC=C1', '[CH-]1C=CC(C)=C1', '[C-]1([Si](C)(C)C)C=CC=C1']) expect(ferrocene(group), group).toEqual(['ML₄X₂', 2, 18]);
    // (a cyclopentyl anion has no double bonds to give)
    expect(ferrocene('[C-]1(C)CCCC1')[2]).not.toBe(18);
  });
});

describe('Stoichiometry Table: a counted ion over the arrow', () => {
  const engine: StoichAnalyze = async (mols) => ({ results: mols.map((m) => ({ formula: `n${Number((m.molblock.split('\n')[3] ?? '').slice(0, 3))}`, mw: 1 })) });
  const rows = async (text: string) => {
    const doc = new Doc();
    const cap = doc.edit('cap', () => doc.addCaption({ x: 0, y: -50, runs: [{ text }], justify: 'left' }));
    return stoichRows(doc, [{ role: 'Conditions', atoms: [], species: [], cap } as unknown as StepMember], engine);
  };
  it('2 Cl− is two equivalents of one ion', async () => {
    expect(await rows('2 Cl−')).toMatchObject([{ role: 'Reagent', name: '2 Cl−', equiv: 2, formula: 'n1' }]);
    expect((await rows('Cl−'))[0].equiv).toBeUndefined();
    expect(await rows('2 K+')).toMatchObject([{ role: 'Reagent', equiv: 2 }]);
    expect(await rows('298 K')).toMatchObject([{ role: 'Conditions' }]);
  });
});

describe('Import SI: the charge of an ion on the line', () => {
  const formula = (line: string): unknown => { const c = parseCompound('1', 'Example', []); parseData(line, c); return (c.values.hrms as { formula?: string } | undefined)?.formula; };
  it('is told from the last count by the adduct', () => {
    // no source needed: the formula as printed, less the two protons the adduct says (or with them, for an anion)
    expect(formula('HRMS (ESI) m/z: [M+2H]2+ calcd for C10H20N22+ 84.0808; found 84.0810')).toBe('C10H18N2');
    expect(formula('HRMS (ESI) m/z: [M-2H]2- calcd for C10H16O42- 100.0528; found 100.0530')).toBe('C10H18O4');
    // a bare + after a count that ends in the adduct's charge: the calculated m/z says which. C30H40N4O12 is 648.2643 Da and
    // C42H32 536.2504 Da by the monoisotopic masses of CIAAW, so [M+2H]2+ is 325.1394 and M2+ 268.1247
    expect(formula('HRMS (ESI) m/z: [M+2H]2+ calcd for C30H42N4O12+ 325.1394; found 325.1390')).toBe('C30H40N4O12');
    expect(formula('HRMS (ESI) m/z: [M]2+ calcd for C42H32+ 268.1247; found 268.1250')).toBe('C42H32');
    expect(formula('HRMS (ESI) m/z: [M+H]+ calcd for C10H19N2+ 167.1543; found 167.1545')).toBe('C10H18N2');
  });
});
