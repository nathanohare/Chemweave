// @vitest-environment jsdom

// Porphyrins, one-letter metals and alkoxides in typed labels of complexes, coordinators #2531. One describe for each line of
// changes/c-porphyrins-2531.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';

function typed(label: string) { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; }
const read = async (label: string) => (await structures(typed(label).doc) as unknown as { smiles: string | null }[]).flatMap((x) => (x.smiles ?? '').split('.')).sort().join('.');
/** The oxidation state and ligands Electron Count has for a label. */
const counted = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id).map((c) => `${c.oxidation}: ${c.ligands.map((l) => `${l.count}${l.type} ${l.name}`).sort().join(', ')}`).join('; '); };
const ligands = (label: string) => counted(label).replace(/^[^:]*: ?/, '');

describe('a porphyrin no list has, with a carboxylate or a hydroperoxide', () => {
  it('is not read as another porphyrin with a tritium atom', async () => {
    // no source needed: the T of TTPP (tolyl) is no hydrogen-3
    for (const label of ['FeTTPPO2CMe', 'ZnTTPPO2H']) {
      expect(await read(label), label).not.toContain('3H');
      expect(ligands(label), label).toBe('');
    }
    expect(await read('FeTPPO2CMe')).toBe(await read('Fe(TPP)(OAc)'));
  });
});

describe('Electron Count: such a porphyrin after its ligands or beside a cation', () => {
  it('is unread, as it is right after its metal', () => {
    for (const label of ['(PPh3)2ClFeTTPP', '(CO)2FeTPPF20', '(NH4)2[ZnTPPS4]', 'FeTTPP']) expect(ligands(label), label).toBe('');
    expect(ligands('(PPh3)2ClFeTPP')).toContain('TPP');
    // (a known one's carboxylate is still read there)
    expect(ligands('(CO)RuTPPO2CMe')).toContain('TPP');
  });
});

describe('Electron Count: one group before the metal of a porphyrin, and a phosphine in square brackets after its O2', () => {
  it('are counted as with round brackets', () => {
    // no source needed: the same compounds as with brackets
    for (const [label, same] of [['ClFeTPP', 'ClFe(TPP)'], ['HFeTPP', 'HFe(TPP)'], ['MeFeTPP', 'Fe(TPP)Me'], ['FeTPPO2[PPh3]', 'FeTPPO2(PPh3)'], ['FeTPPO2[P(Ph)3]', 'FeTPPO2(PPh3)']]) expect(counted(label), label).toBe(counted(same));
    expect(ligands('ClFeTPP')).toContain('Cl');
  });
});

describe('Electron Count: a metal of one letter before acac, bpy or en', () => {
  it('has them as its ligands', () => {
    // no source needed: the same compounds as with brackets
    for (const [label, same] of [['Vacac3', 'V(acac)3'], ['Yacac3', 'Y(acac)3'], ['Wacac3', 'W(acac)3'], ['VbpyCl3', 'V(bpy)Cl3'], ['Ven3', 'V(en)3'], ['VOacac2', 'VO(acac)2']]) expect(counted(label), label).toBe(counted(same));
    // (not before an acid's anion written out, whose atoms would be counted one by one)
    for (const label of ['Vacac2MeSO3', 'VbpyMeSO3', 'VOacacOCOPh', 'VacacSO3Me', 'MoO2bpySO3Me']) expect(ligands(label), label).toBe('');
    // (Yb and pyridine, as it is drawn, not yttrium and bipyridine)
    expect(ligands('Ybpy3')).not.toContain('bpy');
    // vanadyl acetylacetonate is vanadium(IV), V(acac)3 vanadium(III): Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 22.3
    expect(['VOacac2', 'Vacac3'].map((l) => counted(l).split(':')[0])).toEqual(['4', '3']);
  });
});

describe('Electron Count: the alkoxide of a dioxo vanadium, niobium or tantalum', () => {
  it('is an alkoxide of the metal in its state V', () => {
    // no source needed: two oxides and one alkoxide or siloxide, 2 × 2 + 1
    for (const label of ['VO3sBu', 'VO3SiMe3', 'VO3(CH2CF3)', 'VO3(CH2CH3)', 'VO3CH2Ph', 'NbO3Me', 'TaO3Me', 'VO3Me']) expect(counted(label).split(':')[0], label).toBe('5');
  });
});

describe('Electron Count: methoxide and ethoxide written from their far end', () => {
  it('are one X each', () => {
    // no source needed: the same compounds as Ti(OEt)4 and Al(OEt)3
    for (const [label, same] of [['Ti(CH3CH2O)4', 'Ti(OEt)4'], ['Al(C2H5O)3', 'Al(OEt)3'], ['Fe(CH3O)3', 'Fe(OMe)3']]) expect(counted(label), label).toBe(counted(same));
    expect(ligands('Ti(CH3CH2O)4')).toContain('4X');
    // (before the metal too)
    expect(ligands('(C2H5O)4Ti')).toContain('4X');
  });
});
