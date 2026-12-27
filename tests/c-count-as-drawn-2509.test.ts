/**
 * Electron Count of a metal complex typed with no brackets round its ligands says nothing else than its
 * structure does: where the two would take the label apart differently, the ligands are not counted, and a
 * note says to put each in brackets. The counts themselves follow the covalent model (M. L. H. Green,
 * J. Organomet. Chem. 1995, 500, 127-148).
 */
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';

const count = (label: string) => {
  const doc = new Doc(), id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id), [c] = countElectrons(doc, id);
  return { ligands: c.ligands.map((l) => `${l.count} ${l.name}`).join(', '), oxidation: c.oxidation, notes: c.notes.join(' ') };
};
const unread = (label: string) => {
  const c = count(label);
  expect(c.ligands, label).toBe('');
  expect(c.notes, label).toMatch(/can be read in more than one way\. Put each ligand in brackets\./);
};

describe('a complex that Electron Count and the structure read differently is not counted', () => {
  it('has a silyloxide, a phosphite or an acyl after a carboxylate', () => {
    for (const l of ['PdO2CMeOTMS', 'PdO2CMeOTES', 'PdO2CEtP(OBu)3', 'PdO2CEtP(O)Ph2', 'PdO2CMeCOCl', 'PdO2CMeCO(PPh3)', 'PdO2CMeSnBu', 'PdO2CMePPh2Cl', 'PdO₂CMeOTMS']) unread(l);
  });
  it('has an oxygen and then a group in brackets', () => {
    for (const l of ['Cp2NbO(Me)', 'Cp2MoO(Me)', 'VO3(SiMe2Ph)', 'VO3(Si(OEt)3)', 'Cp₂NbO(Me)']) unread(l);
  });
  it('has a carboxylate or hydroperoxide after TPP', () => {
    for (const l of ['(PPh3)2ClFeTPPO2CMe', '(PPh3)2ClFeTPPO2H', '(CO)RuTPPO2CCl3', '(CO)RuTPPO2C2H5']) unread(l);
  });
  it('has a diphosphine written out before a halide or a charge', () => {
    for (const l of ['PdPPh2(C2H4)PPh2Cl2', 'PdCl2PPh2(C2H4)PPh22+']) unread(l);
  });
});

it('counts the same complexes with each ligand in brackets', () => {
  expect(count('Pd(O2CMe)(OTMS)')).toMatchObject({ ligands: '1 OAc, 1 OTMS', oxidation: 2 });
  expect(count('Cp2Nb(O)(Me)')).toMatchObject({ ligands: '1 O, 1 Me, 2 Cp', oxidation: 5 });
  expect(count('VO2(OSiMe2Ph)')).toMatchObject({ ligands: '2 O, 1 OSiMe2Ph', oxidation: 5 });
});

it('still counts labels that both read alike, and salts', () => {
  expect(count('PdO2CMeOMe')).toMatchObject({ ligands: '1 O2CMe, 1 OMe', oxidation: 2, notes: '' });
  expect(count('PdO2CMePPh3')).toMatchObject({ ligands: '1 O2CMe, 1 PPh3', oxidation: 1, notes: '' });
  expect(count('AgO2CCF3')).toMatchObject({ oxidation: 1, notes: '' });
  expect(count('PdOSO2CF3')).toMatchObject({ oxidation: 1, notes: '' });
  expect(count('PdTPPO2Cl2')).toMatchObject({ ligands: '2 TPPO, 2 Cl', oxidation: 2 });
  // (the structure is read otherwise here, but the count is right)
  expect(count('IrClCO(PPh3)2')).toMatchObject({ oxidation: 1, notes: '' });
  expect(count('Ru(O2CMe)2CO(PPh3)2')).toMatchObject({ oxidation: 2, notes: '' });
  expect(count('Mo(O)2(OSiMe3)2')).toMatchObject({ oxidation: 6, notes: '' });
  expect(count('[Ru(O2CMe)(C6Me6)(PPh3)]+')).toMatchObject({ oxidation: 2, notes: '' });
  expect(count('Rh(cod)(PPh2(C2H4)PPh2)BF4').oxidation).toBe(1);
  expect(count('PdMeO2CMe')).toMatchObject({ oxidation: 2, notes: '' });
});
