// @vitest-environment jsdom

// Older faults in the labels of complexes that the outside review of Chemweave #1867 found, coordinators #2509. One describe
// for each line of changes/c-complex-more-2509.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto } from '../src/chem/hapto';
import { labelTipBonds } from '../src/chem/label-tip';
import { Doc } from '../src/model';
import { dimerUnit } from '../src/text/charge-digits';

function typed(label: string) { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; }
const all = async (doc: Doc) => await structures(doc) as unknown as { formula: string; smiles: string }[];
const read = async (label: string) => (await all(typed(label).doc))[0];
const types = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id).flatMap((c) => c.ligands.map((l) => `${l.count}${l.type}`)).join(' '); };

describe('whole ligands written as formulas in a complex\'s label', () => {
  it('are beside the metal', async () => {
    // no source needed: each is the compound its label with the usual names is: acetone, trimethylphosphine oxide, piperidine, ethylene, hydrogen cyanide
    for (const [label, ligand, metal] of [['PdCl2(OC(CH3)2)', 'CC(C)=O', '[Cl][Pd][Cl]'], ['PdCl2(OP(CH3)3)', 'CP(C)(C)=O', '[Cl][Pd][Cl]'], ['Cl2Pd(OC(CH3)2)', 'CC(C)=O', '[Cl][Pd][Cl]'], ['PdCl2(NHC4H8)', 'C1CCNC1', '[Cl][Pd][Cl]'], ['PdCl2(C5H10NH)', 'C1CCNCC1', '[Cl][Pd][Cl]'], ['PdCl2(HCN)', 'C#N', '[Cl][Pd][Cl]'], ['Me2Pt(C2H4)', 'C=C', '[CH3][Pt][CH3]']]) expect((await read(label)).smiles.split('.').sort(), label).toEqual([ligand, metal].sort());
    // (a CH2CH2 between two groups is no ethylene: a phosphine's, a phenethyl's, a hydroxyethyl's)
    for (const label of ['Cl2PdPPh2(C2H4)PPh2', 'Ph(C2H4)PdBr', 'ClHg(C2H4)OH']) expect((await read(label)).smiles, label).not.toContain('C=C');
    // (an isopropoxide and a tert-butoxide are not)
    expect((await read('Ti(OCH(CH3)2)4')).formula).toBe((await read('Ti(OiPr)4')).formula);
    expect((await read('Al(OC(CH3)3)3')).formula).toBe((await read('Al(OtBu)3')).formula);
  });
});

describe('a silyloxide after halides, or on any metal', () => {
  it('is on the metal by its oxygen', async () => {
    // no source needed: the same compounds as with brackets
    for (const [label, same] of [['PdClOSiMe3', 'PdCl(OSiMe3)'], ['VOSiMe3', 'V(OSiMe3)'], ['LaOSiMe3', 'La(OSiMe3)']]) expect((await read(label)).smiles, label).toBe((await read(same)).smiles);
    expect((await read('VOCl3')).smiles).toContain('=');
  });
});

describe('the oxo of a cyclopentadienyl complex', () => {
  it('is double-bonded to the metal, beside its halides', async () => {
    // no source needed: C5H5 rings, oxo and chloride on molybdenum(VI), the states the formulas have
    for (const [label, formula, oxos] of [['CpMoO2Cl', 'C5H5ClMoO2', 2], ['Cp2MoOCl2', 'C10H10Cl2MoO', 1], ['Cp2Mo(O)2', 'C10H10MoO2', 2], ['CpNbO2', 'C5H5NbO2', 2], ['C5H5MoO2Cl', 'C5H5ClMoO2', 2]] as const) {
      const { formula: found, smiles } = await read(label);
      expect([found, smiles.match(/=\[O\]|\[O\]=/g)?.length], label).toEqual([formula, oxos]);
    }
  });
});

describe('a phosphole\'s PH or PMe typed as a label, in a ring drawn with a circle', () => {
  it('gives the metal its lone pair', () => {
    const on = (label?: string) => {
      const doc = new Doc(), pd = doc.edit('Draw', () => {
        const ids = Array.from({ length: 5 }, (_, i) => doc.addAtom(14 * Math.cos((i * 2 * Math.PI) / 5), 14 * Math.sin((i * 2 * Math.PI) / 5), i ? 6 : 15, i || !label ? {} : { label }).id);
        ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 5], 1.5));
        const m = doc.addAtom(40, 0, 46).id;
        doc.addBond(m, ids[0], 1);
        return m;
      });
      return countElectrons(doc, pd)[0].ligands.map((l) => l.type);
    };
    // no source needed: a phosphole with a group on its phosphorus is a phosphine, L, and a phospholide X
    for (const label of ['PH', 'PMe', 'PPh']) expect(on(label), label).toEqual(['L']);
    expect(on()).toEqual(['X']);
  });
});

describe('a nitrosyl typed N=O over four metals, one side-on, and an N whose O has a group', () => {
  it('are counted as they are drawn', () => {
    const doc = new Doc(), irons: number[] = [];
    doc.edit('Draw', () => { const n = doc.addAtom(0, 40, 7, { label: 'N=O' }).id; for (let i = 0; i < 4; i++) { irons.push(doc.addAtom(i * 30, 0, 26).id); doc.addBond(irons[i], n, 1); } });
    expect(countElectrons(doc, irons[0]).map((c) => c.ligands.map((l) => l.type).join())).toEqual(['X', 'X', 'X', '']);
    const side = new Doc(), m = side.edit('Draw', () => { const [n, o, fe] = [side.addAtom(0, 0, 7).id, side.addAtom(20, 0, 8).id, side.addAtom(10, 20, 26).id]; side.addBond(n, o, 2); side.addBond(fe, n, 1); side.addBond(fe, o, 1); return fe; });
    expect(countElectrons(side, m)[0].notes.join()).not.toContain('bent');
    for (const label of ['PdNOSi(CH3)3', 'PdNOCD3', 'PdNOCH2Cl']) expect(types(label), label).toBe('');
  });
});

describe('neutral acids and esters in a complex\'s brackets', () => {
  it('are no acetates for the charge', () => {
    // no source needed: each names the acid that HOAc is
    for (const acid of ['HO2CMe', 'HO2CCH3', 'AcOH', 'CH3COOH', 'H(TFA)', 'MeO2CMe']) expect(dimerUnit(`[PdCl2(${acid})2]`), acid).toBe(true);
    expect(dimerUnit('[PdCl2(HOAc)2]')).toBe(true);
  });
});

describe('a whole molecule typed as its formula', () => {
  it('has no bond to give in the tooltip, and C5H5PtBu2 is a phosphine', async () => {
    for (const [label, bonds] of [['NC5H5', []], ['C5H10NH', []], ['OMe', [1]]] as const) { const { doc, id } = typed(label); expect(labelTipBonds(doc, doc.atoms.get(id)!), label).toEqual(bonds); }
    // no source needed: C5H5 with P and two C4H9
    expect((await read('C5H5PtBu2')).formula).toBe('C13H23P');
  });
});

describe('a cyclopentadienyl drawn on tin or on an aluminum with a charge', () => {
  it('leaves the metal no hydrogens', async () => {
    const on = (z: number, charge: number) => {
      const doc = new Doc();
      const ids = doc.edit('Draw', () => {
        const ring = Array.from({ length: 5 }, (_, i) => doc.addAtom(14 * Math.cos((i * 2 * Math.PI) / 5), 14 * Math.sin((i * 2 * Math.PI) / 5), 6).id);
        [2, 1, 2, 1, 1].forEach((o, i) => doc.addBond(ring[i], ring[(i + 1) % 5], o));
        return [doc.addAtom(0, 60, z, { charge } as never).id, ...ring];
      });
      doc.edit('Hapto', () => bondHapto(doc, ids[0], ids.slice(1)));
      return doc;
    };
    // no source needed: one C5H5 and the metal
    for (const [z, charge, formula] of [[13, 1, 'C5H5Al+'], [50, 0, 'C5H5Sn'], [50, 1, 'C5H5Sn+']] as const) expect((await all(on(z, charge)))[0].formula.replace(/\s/g, ''), formula).toBe(formula);
  });
});

describe('ligands between a cyclopentadienyl and its metal', () => {
  it('are on the metal, as the ring is', async () => {
    // no source needed: each is the same compound with its metal written first
    for (const [label, same] of [['Cp(CO)2FeI', 'FeI(Cp)(CO)2'], ['Cp(CO)2FePF6', '[Fe(Cp)(CO)2]PF6'], ['Cp(CO)2Fe(MeCN)OTf', '[Fe(Cp)(CO)2(MeCN)]OTf'], ['Cp(C2H4)2Rh', 'Rh(Cp)(C2H4)2'], ['Cp*(CO)2FeCH2Ph', 'Fe(CH2Ph)(Cp*)(CO)2']]) {
      const [a, b] = [(await all(typed(label).doc)), (await all(typed(same).doc))].map((list) => list.flatMap((x) => x.smiles.split('.')).sort().join('.'));
      expect(a, label).toBe(b);
      expect(a, label).toMatch(/\[Fe|\[Rh/);
    }
    expect(types('Cp(CO)2FeI').split(' ').sort()).toEqual(types('CpFe(CO)2I').split(' ').sort());
    // (a second metal's count is not the carbonyls')
    expect((await read('Cp2(CO)4Fe2')).formula).toContain('Fe2');
  });
});

describe('(C2H4) and longer between two groups', () => {
  it('are a chain of CH2', async () => {
    // no source needed: ethylene glycol, ethylenediamine, dppe, propane-1,3-diol and a glycolate's CH2CH2
    for (const [label, same] of [['HO(C2H4)OH', 'HOCH2CH2OH'], ['H2N(C2H4)NH2', 'H2NCH2CH2NH2'], ['Ph2P(C2H4)PPh2', 'Ph2PCH2CH2PPh2'], ['HO(C3H6)OH', 'HO(CH2)3OH'], ['TiO(C2H4)OH', 'TiOCH2CH2OH'], ['Ph(C2H4)PdBr', 'PhCH2CH2PdBr']]) expect((await read(label)).smiles, label).toBe((await read(same)).smiles);
    // (after a metal too, where each end is held by a donor: a diether, dppe, an amine)
    for (const [label, same] of [['TiO(C2H4)OMe', 'TiOCH2CH2OMe'], ['PdCl2O(C2H4)OMe', 'PdCl2(OCH2CH2OMe)'], ['PdCl2(PPh2(C2H4)PPh2)', 'PdCl2(dppe)'], ['PdCl2PPh2(C2H4)PPh2', 'PdCl2(dppe)'], ['PdCl2N(C2H4)NMe2', 'PdCl2(NHCH2CH2NMe2)']]) expect((await all(typed(label).doc)).map((x) => x.smiles).join('.'), label).toBe((await all(typed(same).doc)).map((x) => x.smiles).join('.'));
    for (const [label, same] of [['TiO(C2H4)OMe', 'TiOCH2CH2OMe'], ['PdCl2PPh2(C2H4)PPh2', 'PdCl2(dppe)']]) expect(types(label), label).toBe(types(same));
    expect(types('PdCl2PPh2(C2H4)PPh2').split(' ').sort()).toEqual(['1L2', '2X']);
    // (an ethylene on its metal, beside a halide, or after its other ligands)
    for (const label of ['Cl(C2H4)PtCl2', 'Pt(C2H4)Cl2', 'Me2Pt(C2H4)Cl(PPh3)', 'PhPd(PPh3)(C2H4)Br', 'Me3Pt(PMe3)(C2H4)I', 'HRh(CO)(C2H4)(PPh3)', 'RuO(C2H4)(CO)2', 'Pt(C2H4)PPh3', 'PdCl2(C2H4)NH3', 'PtCl2(C2H4)OH2', 'Me2Pt(C2H4)PPh3', 'PdCl2(C2H4)O2CMe', 'Ti(C2H4)OH']) expect((await all(typed(label).doc)).map((x) => x.smiles).join('.'), label).toContain('C=C');
  });
});

describe('alkyls and aryls before the metal, a halide last', () => {
  it('are one X each', () => {
    // no source needed: the groups and the halide are X, the phosphines and ethylene L, as their formulas say
    const counted = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id).flatMap((c) => c.ligands.map((l) => `${l.count}${l.name}`)).sort().join(' '); };
    expect(counted('PhPd(PPh3)2Br')).toBe('1Br 1Ph 2PPh3');
    expect(counted('Me3Pt(C2H4)I')).toBe('1C2H4 1I 3Me');
    // (typed with lowered digits too)
    expect(types('Cp₂FePF₆')).toBe(types('Cp2FePF6'));
    expect(types('Cp₂FePF₆')).not.toBe('');
  });
});
