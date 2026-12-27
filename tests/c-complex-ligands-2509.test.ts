// @vitest-environment jsdom

// What the outside review of Chemweave #1900 left in the labels of complexes, coordinators #2509. One describe for each line of
// changes/c-complex-ligands-2509.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';

function typed(label: string) { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; }
/** The structure of a label, its parts in one order. */
const read = async (label: string) => (await structures(typed(label).doc) as unknown as { smiles: string }[]).flatMap((x) => x.smiles.split('.')).sort().join('.');
/** The ligands Electron Count has for a label, with their types. */
const counted = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id).flatMap((c) => c.ligands.map((l) => `${l.count}${l.type} ${l.name}`)).sort().join(', '); };
/** That each label is the compound of the other, which says the same with brackets. */
const same = async (pairs: [string, string][]) => { for (const [label, plain] of pairs) expect(await read(label), label).toBe(await read(plain)); };

describe('a carboxylate written from its O2 before another ligand', () => {
  it('is on the metal by one oxygen', async () => {
    // no source needed: each is the compound its label with OAc or in brackets is
    await same([['PdO2CMePPh3', 'Pd(OAc)(PPh3)'], ['PdO2CMeSPh', 'Pd(OAc)(SPh)'], ['PdO2CMeN3', 'Pd(OAc)(N3)'], ['PdO2CMeNH3', 'Pd(OAc)(NH3)'], ['PdO2CMeOSiMe3', 'Pd(OAc)(OSiMe3)'], ['PdO2CMeOsBu', 'Pd(OAc)(OsBu)'],
      ['PdO2CHNO3', 'Pd(O2CH)(NO3)'], ['PdO2C(CH2CH3)Cl', 'Pd(O2CEt)Cl'], ['PdO2CMeP(OMe)3', 'Pd(OAc)(P(OMe)3)'], ['PdO2CMeAsPh3', 'Pd(OAc)(AsPh3)'], ['PdO2CMeCO', 'Pd(OAc)(CO)']]);
    expect(await read('PdO2CMePPh3')).not.toContain('=[O]');
  });
});

describe('a silyloxide with different groups on its silicon, or on a metal after its halide', () => {
  it('is on the metal by its oxygen', async () => {
    // no source needed: the same compounds as with brackets
    await same([['PdOSiMe2Ph', 'Pd(OSiMe2Ph)'], ['PdOSiMePh2', 'Pd(OSiMePh2)'], ['PdOSi(Me)(Et)2', 'Pd(OSiMeEt2)'], ['PdOSi(C2H5)3', 'Pd(OSiEt3)'], ['PdOSi(OC2H5)3', 'Pd(OSi(OEt)3)'], ['PdO2CC2H5OSiMe3', 'Pd(O2CC2H5)(OSiMe3)'], ['ClPdOSiMe3', 'PdCl(OSiMe3)'], ['Cl3TiOSiMe3', 'TiCl3(OSiMe3)']]);
    expect(await read('PdOSiMe2Ph')).toMatch(/\[Si\].*\[O\]|\[O\].*\[Si\]/);
    // (a silyl hypochlorite has no metal)
    expect(await read('ClOSiMe3')).toBe('C[Si](C)(C)OCl');
  });
});

describe('a nitrate, triflate or perchlorate at the end of a complex with its groups first', () => {
  it('is on the metal by an oxygen', async () => {
    // no source needed: the same compounds as with the anion in brackets
    await same([['CpFe(CO)2NO3', 'CpFe(CO)2(NO3)'], ['Cp2TiClNO3', 'Cp2TiCl(NO3)'], ['Me2Pt(C2H4)NO3', 'Me2Pt(C2H4)(NO3)'], ['Me3SnNO3', 'Me3Sn(ONO2)'], ['Bu3SnNO3', 'Bu3Sn(ONO2)'], ['Me2PtClO4', 'Me2Pt(OClO3)'], ['Me2Pt(ClO4)', 'Me2Pt(OClO3)']]);
    for (const label of ['CpFe(CO)2NO3', 'Cp2TiClNO3', 'Me3SnNO3', 'Me2PtClO4']) expect(await read(label), label).toMatch(/\[O\]/);
    expect(counted('Cp2ZrClOTf')).toBe(counted('Cp2ZrCl(OTf)'));
    expect(counted('Cp2ZrClOTf')).toContain('OTf');
    // (an ammonium's stays its counterion)
    expect(await read('Et3NHNO3')).toContain('[NH+]');
    // (nor is there platinum or nickel in a phosphonium or an ammonium)
    for (const label of ['MePtBu3ClO4', 'MeNiPr3ClO4']) { const { doc, id } = typed(label); expect(countElectrons(doc, id), label).toEqual([]); }
  });
});

describe('the counterion of a half-sandwich cation with a halide, DMSO or a phosphite', () => {
  it('is beside the complex', async () => {
    // no source needed: each is the salt its label with square brackets is
    await same([['Cp*Rh(bpy)ClOTf', '[Cp*Rh(bpy)Cl]OTf'], ['Cp(CO)2Fe(DMSO)PF6', '[Cp(CO)2Fe(DMSO)]PF6'], ['CpFe(CO)2(P(OMe)3)PF6', '[CpFe(CO)2(P(OMe)3)]PF6'], ['Cp2Fe(I3)', '[Cp2Fe]I3'], ['Rh(Cp*)(PPh2(C2H4)PPh2)ClOTf', '[Rh(Cp*)(dppe)Cl]OTf'], ['(Cp)2FeI3', '[Cp2Fe]I3'], ['Cp2(CO)FeI3', '[Cp2Fe(CO)]I3'], ['Cp(CO)2Fe(NCH)PF6', '[Cp(CO)2Fe(HCN)]PF6']]);
    expect(await read('Cp*Rh(bpy)ClOTf')).toContain('[Rh+]');
    // (a triflate stays on a metal with two halides or two phosphines and one)
    for (const label of ['Cp*Ir(PPh3)Cl2OTf', 'CpRu(PPh3)2ClOTf']) expect(await read(label), label).not.toMatch(/\+\]|\[O-\]/);
    // (three iodides of one metal, not a triiodide, on a half-sandwich complex with carbonyls)
    expect(await read('Cp(CO)2FeI3')).toBe(await read('FeI3(Cp)(CO)2'));
    expect(counted('CpTiI3')).toBe(counted('CpTiCl3').replace('Cl', 'I'));
    expect(counted('CpTiI3')).toContain('I');
  });
});

describe('the oxo of an indenyl complex, or beside a halide in brackets or an alkyl', () => {
  it('is double-bonded to the metal', async () => {
    // no source needed: two M=O, and the halide or methyl on the metal
    for (const [label, on] of [['IndMoO2Cl', '[Cl]'], ['CpMoO2(Cl)', '[Cl]'], ['CpMoO2Me', '[CH3]'], ['CpMoO2(Me)', '[CH3]'], ['CpWO2CH3', '[CH3]']]) {
      const s = await read(label);
      expect(s.match(/=?\[O\]=?/g)?.every((o) => o.includes('=')), label).toBe(true);
      expect(s, label).toContain(on);
    }
    // (one oxygen and an alkyl or aryl with no brackets are an alkoxide)
    await same([['CpMoOMe', 'CpMo(OMe)'], ['CpWOPh', 'CpW(OPh)'], ['Cp2NbOMe', 'Cp2Nb(OMe)']]);
    expect(await read('CpMoOMe')).not.toContain('=[O]');
  });
});

describe('(C2H4) between an oxygen or an N–H and another donor', () => {
  it('is a chain of CH2 on that atom', async () => {
    // no source needed: each is the compound written out
    await same([['PdO(C2H4)OCH2CH3', 'Pd(OCH2CH2OCH2CH3)'], ['PdO(C2H4)OSiMe3', 'Pd(OCH2CH2OSiMe3)'], ['PdO(C2H4)O(C2H4)OMe', 'Pd(OCH2CH2OCH2CH2OMe)'], ['TiO(C2H4)OMe', 'Ti(OCH2CH2OMe)'], ['TiO(C2H4)O(i-Pr)', 'Ti(OCH2CH2OiPr)'], ['PdO(C2H4)O2CMe', 'Pd(OCH2CH2OAc)'], ['PdCl2NH(C2H4)NH2', 'PdCl2(NHCH2CH2NH2)'],
      ['HO(C2H4)2OH', 'HO(CH2)4OH'], ['NC(C2H4)CN', 'NCCH2CH2CN']]);
    expect(counted('PdO(C2H4)OSiMe3')).toBe('1X OCH2CH2OSiMe3');
    // (a neutral ligand on the second oxygen ends no chain, and none starts on a vanadyl; the count is none where the drawing is one ligand)
    for (const label of ['VO(C2H4)O(i-Pr)', 'VO(C2H4)OMe', 'VO(C2H4)OSiMe3', 'MoO(C2H4)OCH2CH3']) expect(await read(label), label).toMatch(/^C=C\./);
    for (const label of ['PdCl2(PPh3)O(C2H4)O(i-Pr)', 'PdCl2OPPh2(C2H4)PPh2']) expect(counted(label), label).toBe('');
    // (an ethylene beside an oxo)
    await same([['RuO(C2H4)PPh3', 'Ru(O)(C2H4)(PPh3)'], ['RuO(C2H4)O2CMe', 'Ru(O)(C2H4)(OAc)']]);
    expect(await read('RuO(C2H4)PPh3')).toContain('C=C.');
  });
});

describe('hydrogen cyanide typed NCH', () => {
  it('is the molecule, alone and on a metal', async () => {
    // no source needed: H–C≡N
    expect(await read('NCH')).toBe(await read('HCN'));
    // (an L donor, as HCN is: Green, J. Organomet. Chem. 1995, 500, 127)
    expect(counted('Me2Pt(NCH)')).toBe(counted('Me2Pt(HCN)'));
  });
});

describe('Electron Count: the N of a halomethoxy or silyloxy amide, and a longer bridge between two phosphines', () => {
  it('are no nitrosyl and no ligand of their own', () => {
    // no source needed: N–O–CHnX3−n and N–O–Si hold the metal by a nitrogen with a group on its oxygen
    for (const label of ['PdNOCH2Br', 'PdNOCHCl2', 'PdNOCCl3', 'PdNOSi(t-Bu)Me2', 'PdNOSi(OiPr)3']) expect(counted(label), label).toBe('');
    expect(counted('PdCl2PPh2(C3H6)PPh2')).toBe(counted('PdCl2(dppp)'));
    expect(counted('PdCl2(dppp)')).toContain('dppp');
    // (also in a cation whose counterion has no brackets)
    expect(counted('Rh(Cp*)(PPh2(C2H4)PPh2)ClOTf')).toBe(counted('[Rh(Cp*)(dppe)Cl]OTf'));
    expect(counted('Pd(NO)Cl')).toContain('NO');
  });
});
