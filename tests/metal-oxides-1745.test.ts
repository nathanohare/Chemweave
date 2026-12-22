// Neutral metal oxides and dioxyhalides typed alone (#1745). The formulas are the compounds' own, as
// N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, gives them in each group's
// section on oxides; molar masses are from the CRC Handbook of Chemistry and Physics, 97th ed., section 4,
// "Physical Constants of Inorganic Compounds".

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import { labelGraph } from '../src/chem/labels';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { groupFormula } from '../src/chem/group-formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** The formula and molar mass the chemistry engine gives a label drawn alone. */
function engine(label: string): { formula: string; mass: number } {
  const doc = new Doc();
  doc.edit('p', () => doc.addAtom(0, 0, 6, { label }));
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { return m?.is_valid() ? { formula: formulaFromJson(m.get_json()).formula, mass: JSON.parse(m.get_descriptors()).amw } : { formula: 'INVALID', mass: 0 }; } finally { m?.delete(); }
}
const drawn = (label: string) => engine(label).formula;

/** A formula's elements in Hill order without carbon: by the alphabet. */
const hill = (f: string) => [...f.matchAll(/[A-Z][a-z]?\d*/g)].map((x) => x[0]).sort().join('');

const OXIDES = ['Mn2O7', 'Re2O7', 'Tc2O7', 'Ta2O5', 'Nb2O5', 'Au2O3', 'Bi2O3', 'Fe3O4', 'Co3O4', 'Mn3O4', 'Pb3O4', 'Mn2O3', 'Rh2O3',
  'In2O3', 'Ga2O3', 'Tl2O3', 'La2O3', 'Y2O3', 'Sc2O3', 'V2O3', 'Ti2O3', 'V2O4', 'U3O8', 'ReO3', 'UO3', 'Sb2O3', 'Sb2O5', 'Sb2O4', 'Pb2O3', 'As2O3', 'As2O5', 'B2O3',
  'Fe2O3', 'Al2O3', 'Cr2O3', 'V2O5', 'CrO3', 'OsO4', 'Fe2S3', 'Al2S3', 'Bi2S3', 'Sb2S3',
  'Yb2O3', 'Er2O3', 'Lu2O3', 'Dy2O3', 'Nd2O3'];

describe('a neutral metal oxide typed alone has no hydrogens', () => {
  it.each(OXIDES)('%s', (label) => {
    expect(drawn(label)).toBe(hill(label));
    const g = labelGraph(label, 0);
    expect(g && groupFormula(g, 0)).toBe(hill(label));
    expect(speciesFormula(readSpecies(label)!)).toBe(hill(label));
  });

  it('with the molar mass in the CRC Handbook', () => {
    const mass = { Mn2O7: 221.872, Ta2O5: 441.893, Bi2O3: 465.959, Fe3O4: 231.533, Co3O4: 240.798, Nb2O5: 265.81 };
    for (const [f, m] of Object.entries(mass)) expect(Math.abs(engine(f).mass - m), f).toBeLessThan(0.02);
  });

  it('is one molecule, the metals of dimanganese heptoxide and magnetite in their known states', () => {
    // (Mn(VII) on both; Fe(II) once and Fe(III) twice)
    const states = (label: string) => {
      const g = labelGraph(label, 0)!;
      return g.atoms.flatMap((a, i) => (a.z === 8 ? [] : [g.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0)])).sort();
    };
    expect(states('Mn2O7')).toEqual([7, 7]);
    expect(states('Fe3O4')).toEqual([2, 3, 3]);
    expect(states('V2O4')).toEqual([4, 4]);
    // (uranium(V) twice and uranium(VI): K. O. Kvashnina et al., Phys. Rev. Lett. 2013, 111, 253002)
    expect(states('U3O8')).toEqual([5, 5, 6]);
  });

  it('and the tooltip gives the same formula', () => {
    for (const label of ['Mn2O7', 'Er2O3', 'BaO2']) {
      const doc = new Doc();
      let id = 0;
      doc.edit('p', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
      const a = doc.atoms.get(id)!;
      expect(labelTipBonds(doc, a), label).toEqual([0]);
      const tip = labelTip(label, labelTipBonds(doc, a))!;
      expect(tip.formula, label).toBe(hill(label));
      // (with no place to join a structure)
      expect(tip.smiles, label).not.toContain('*');
    }
  });
  it('and one that is not read has no tooltip', () => {
    for (const label of ['V6O13', 'W18O49']) {
      const doc = new Doc();
      doc.edit('p', () => { doc.addAtom(0, 0, 6, { label }); });
      expect(labelTip(label, labelTipBonds(doc, [...doc.atoms.values()][0])), label).toBeNull();
    }
  });
  it('one in a low state, with one oxygen, gains none either', () => {
    for (const l of ['Al2O', 'Ga2S', 'In2S', 'Pb2O']) expect(drawn(l), l).toBe(hill(l));
  });
});

describe('oxides of the metals whose symbols are abbreviations too', () => {
  it.each(['Pr2O3', 'Ac2O3', 'Am2O3', 'Cm2O3', 'Pm2O3', 'Np2O5'])('%s', (label) => {
    expect(drawn(label)).toBe(hill(label));
    expect(speciesFormula(readSpecies(label)!)).toBe(hill(label));
  });
  it('dipropyl trisulfide stays one', () => { expect(speciesFormula(readSpecies('Pr2S3')!)).toBe('C6H14S3'); });
});

describe('dioxyhalides', () => {
  it('permanganyl fluoride has its fluorine on the manganese', () => {
    expect(drawn('MnO3F')).toBe('FMnO3');
    expect(labelGraph('MnO3F', 0)!.bonds.map((b) => [b.a, b.order])).toEqual([[0, 2], [0, 2], [0, 2], [0, 1]]);
  });
  it.each(['CrO2Cl2', 'MoO2Cl2', 'WO2Cl2', 'UO2Cl2', 'CrO2F2'])('%s is one molecule with its halogens on the metal', (label) => {
    const g = readSpecies(label)!.graph;
    expect(drawn(label)).toBe(hill(label));
    expect(g.bonds.map((b) => [b.a, b.order])).toEqual([[0, 2], [0, 2], [0, 1], [0, 1]]);
  });
});

describe('sulfides, selenides and tellurides', () => {
  const bondsOf = (label: string) => labelGraph(label, 0)!.bonds.map((b) => b.order).sort();
  it.each(['CdSe', 'ZnSe', 'HgSe', 'PbSe', 'FeSe', 'SnSe', 'GaSe', 'GaS', 'GeSe', 'GeSe2', 'CdTe', 'ZnTe', 'PbTe', 'MoSe2', 'WSe2', 'TiSe2', 'NbSe2', 'PtSe2', 'SnSe2', 'MoTe2', 'Bi2Te3', 'Cu2Se'])('%s has no hydrogens', (label) => {
    expect(drawn(label)).toBe(hill(label));
    expect(speciesFormula(readSpecies(label)!)).toBe(hill(label));
  });
  it('CdSe with its molar mass in the CRC Handbook', () => {
    expect(Math.abs(engine('CdSe').mass - 191.37)).toBeLessThan(0.03);
  });
  // (S. Furuseth et al., Acta Chem. Scand. 1975, A29, 623, for TiS3 and those like it; R. Allmann et al., Monatsh. Chem.
  // 1964, 95, 1434, for VS4; pyrite and those like it, Greenwood and Earnshaw, chapter 15)
  it('TiS3, VS4 and FeS2 have a pair of sulfurs joined to each other, and no hydrogens', () => {
    for (const l of ['TiS3', 'ZrS3', 'HfS3', 'NbS3', 'TaS3', 'NbSe3', 'VS4', 'FeS2', 'CoS2', 'MnS2']) expect(drawn(l), l).toBe(hill(l));
    expect(bondsOf('TiS3')).toEqual([1, 1, 1, 2]);
    expect(bondsOf('VS4')).toEqual([1, 1, 1, 1, 1, 1]);
    expect(bondsOf('FeS2')).toEqual([1, 1, 1]);
    expect(bondsOf('MoS3')).toEqual([2, 2, 2]);
  });
});

describe('peroxides', () => {
  it.each(['Li2O2', 'Na2O2', 'K2O2', 'Rb2O2', 'Cs2O2'])('%s is two metal ions and a peroxide', (label) => {
    expect(drawn(label)).toBe(hill(label));
    expect(readSpecies(label)!.graph.atoms.map((a) => a.charge).sort()).toEqual([-1, -1, 1, 1]);
  });
  it.each(['MgO2', 'CaO2', 'SrO2', 'BaO2', 'ZnO2'])('%s is the metal ion and a peroxide', (label) => {
    expect(drawn(label)).toBe(hill(label));
    expect(readSpecies(label)!.graph.atoms.map((a) => a.charge)).toEqual([2, -1, -1]);
  });
});

describe('what is not a neutral oxide', () => {
  it('an oxide of more metals than are drawn is left unread, not given hydrogens', () => {
    for (const l of ['V6O13', 'Ti4O7', 'Mo8O23']) { expect(labelGraph(l, 0), l).toBeNull(); expect(readSpecies(l), l).toBeNull(); }
  });
  it('an ion with its charge missing still asks for it', () => {
    expect(readSpecies('MnO4')?.expected).toBe(-1);
    expect(labelGraph('MnO4', 0)!.atoms).toHaveLength(5);
  });
  it('acetic anhydride and dipropyl ether are not oxides of actinium and praseodymium', () => {
    expect(speciesFormula(readSpecies('Ac2O')!)).toBe('C4H6O3');
    expect(speciesFormula(readSpecies('Pr2O')!)).toBe('C6H14O');
  });
});
