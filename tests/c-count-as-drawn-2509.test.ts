/**
 * Electron Count of a metal complex typed with no brackets round its ligands says nothing else than its
 * structure does: where the two would take the label apart differently, the ligands are not counted, and a
 * note says to put each in brackets. The counts themselves follow the covalent model (M. L. H. Green,
 * J. Organomet. Chem. 1995, 500, 127-148).
 */
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as electrons from '../src/chem/electrons';
import { countElectrons, countSaltElectrons, genericMetalNotes, selectedComplex } from '../src/chem/electrons';
import { electronsHtml } from '../src/ui/analysis-panel';

const count = (label: string) => {
  const doc = new Doc(), id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id), [c] = countElectrons(doc, id);
  return { ligands: c.ligands.map((l) => `${l.count} ${l.name}`).join(', '), oxidation: c.oxidation, notes: c.notes.join(' ') };
};
const unread = (label: string) => {
  const c = count(label);
  expect(c.ligands, label).toBe('');
  expect(c.notes, label).toMatch(/can be read in more than one way\. Put each ligand in parentheses\./);
};

describe('a complex that Electron Count and the structure read differently is not counted', () => {
  it('has a phosphite or an acyl after a carboxylate', () => {
    for (const l of ['PdO2CEtP(OBu)3', 'PdO2CEtP(O)Ph2', 'PdO2CMeCOCl', 'PdO2CMeCO(PPh3)', 'PdO2CMeSnBu', 'PdO2CMeCOBr', 'PdO2CMePEt2Cl', 'PdO2CMeSn(Bu)2', 'PdO2C(CH3)P(OBu)3', 'Pd(O2CMe)P(OBu)3', 'PdO2C(Me)COCl', 'PdOSiMe2OiPr']) unread(l);
  });
  it('but a silyloxide after a carboxylate is read as one by both', () => {
    // no source needed: an acetate and a trimethylsilanolate, one electron each on palladium's ten
    for (const [l, silyl] of [['PdO2CMeOTMS', 'OTMS'], ['PdO2CMeOTES', 'OTES'], ['PdO₂CMeOTMS', 'OTMS']]) expect([count(l).ligands, count(l).oxidation], l).toEqual([`1 O2CMe, 1 ${silyl}`, 2]);
  });
  it('has an oxygen and then a group in brackets', () => {
    for (const l of ['Cp2NbO(Me)', 'Cp2MoO(Me)', 'VO3(SiMe2Ph)', 'VO3(Si(OEt)3)', 'Cp₂NbO(Me)', 'Cp2NbO(Et)', 'Cp2NbO(Ph)', 'VO3(C(CH3)3)', 'VO3(GeMe3)']) unread(l);
  });
  it('has a carboxylate or hydroperoxide after TPP', () => {
    for (const l of ['(PPh3)2ClFeTPPO2CMe', '(PPh3)2ClFeTPPO2H', '(CO)RuTPPO2CCl3', '(CO)RuTPPO2C2H5', '(PPh3)2ClFeTPPO2CtBu']) unread(l);
  });
  it('but a chlorophosphine after a carboxylate, and dppe written out before two chlorides, are read as they are by both', () => {
    // no source needed: an acetate and PPh2Cl, and palladium(II) with two chlorides and dppe
    expect(count('PdO2CMePPh2Cl')).toMatchObject({ ligands: '1 OAc, 1 PPh2Cl', oxidation: 1, notes: '' });
    for (const l of ['PdPPh2(C2H4)PPh2Cl2', '[PdPPh2(C2H4)PPh2Cl2]']) expect(count(l)).toMatchObject({ ligands: '1 dppe, 2 Cl', oxidation: 2, notes: '' });
  });
  it('has a diphosphine written out before a halide or a charge', () => {
    for (const l of ['PdCl2PPh2(C2H4)PPh22+', 'PdPPh2(C3H6)PPh2Cl2', 'PdPPh2(C4H8)PPh2Cl2']) unread(l);
  });
});

it('says so for a salt of such a complex, with or without brackets round it', () => {
  for (const l of ['[PdO2CEtP(OBu)3]BF4', '[PdPPh2(C3H6)PPh2Cl2]PF6', '[Cp2MoO(Me)]BF4', 'K[VO3(SiMe2Ph)]', 'PdO2CMeP(OBu)3BF4']) unread(l);
  expect(count('[Rh(cod)(PPh2(C2H4)PPh2)]BF4').oxidation).toBe(1);
  expect(count('[Pd(PPh2(C2H4)PPh2)Cl]BF4').oxidation).toBe(2);
});

it('is said in the Analysis panel and in the Side Panel, which show no count without ligands', () => {
  const doc = new Doc(), id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label: 'PdO2CMeCOCl' }).id);
  expect(electronsHtml(countSaltElectrons(doc, [id]), genericMetalNotes(doc, [id]))).toContain('Put each ligand in parentheses.');
  expect(selectedComplex(doc, [id])).toBeNull();
  expect(electrons.twoWayNotes(doc, [id])).toHaveLength(1);
});

it('takes the bonds drawn to the metal into account', () => {
  const doc = new Doc(), id = doc.edit('Draw', () => { const m = doc.addAtom(0, 0, 6, { label: 'Pd(PPh2(C2H4)PPh2)OMe2' }); for (const x of [-30, 30]) doc.addBond(m.id, doc.addAtom(x, 0, 17).id); return m.id; });
  const [c] = countElectrons(doc, id);
  expect([c.oxidation, c.ligands.length]).toEqual([2, 3]);
  // (nor is a tritioxide or a phosphine oxide in parentheses of its own taken for a part of the next ligand)
  expect(count('Pd(OT)(OTMS)').notes).toBe('');
  expect(count('Fe(TPPO)TPPO2CMe').notes).toBe('');
  // (an alkene in parentheses after an oxide is no alkoxide)
  expect(count('RuO(C2H4)(CO)2')).toMatchObject({ oxidation: 2, notes: '' });
});

it('counts the same complexes with each ligand in parentheses', () => {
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
