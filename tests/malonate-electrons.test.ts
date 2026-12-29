// @vitest-environment jsdom

// Malonate and the other two-site dianions typed by name in a metal's label were counted as one X each.
// Sources: malonate is 2− (ChEBI 15792, malonate(2−)), and gives two X as oxalate does (Green, J. Organomet. Chem.
// 1995, 500, 127: one X for each anionic donor atom); carboplatin is Pt(II) with two NH3 and one
// cyclobutane-1,1-dicarboxylate(2−) (ChEBI 31355); 1-butylpyridinium [Ni(mnt)2], a 1− complex, is Ni(III)
// (Acta Crystallogr. 2011, E67, doi 10.1107/S1600536811042103). Square planar d8 has 16 electrons: Miessler, Fischer
// and Tarr, Inorganic Chemistry, 5th ed., section 13.3.3.

import { describe, expect, it } from 'vitest';
import { countElectrons, ligandKey } from '../src/chem/electrons';
import { Doc, type Atom } from '../src/model';

function count(label: string, more: Partial<Atom> = {}) {
  const doc = new Doc();
  const id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label, ...more }).id);
  const all = countElectrons(doc, id);
  expect(all, label).toHaveLength(1);
  return all[0];
}
/** A platinum with one ligand drawn on it as a label. */
function drawn(label: string, more: Partial<Atom> = {}) {
  const doc = new Doc();
  const pt = doc.edit('Draw', () => {
    const m = doc.addAtom(0, 0, 78).id;
    doc.addBond(m, doc.addAtom(30, 0, 6, { label, ...more }).id);
    return m;
  });
  return countElectrons(doc, pt)[0];
}
const PT2 = { oxidation: 2, dn: 8, electrons: 16 };

describe('malonate in a metal label', () => {
  it('is a dianion, X2, in the reported salts and wherever it is written', () => {
    for (const mal of ['mal', 'cbdca', 'CBDCA', 'malonate', 'malonato', 'C3H2O4', 'O2CCH2CO2', 'OOCCH2COO', 'CH2(CO2)2', 'CH2(COO)2', 'ox', 'C2O4']) {
      for (const label of [`(NH4)2[PtCl2(${mal})]`, `K2[PtCl2(${mal})]`, `[PtCl2(${mal})]2-`, `Pt(${mal})(NH3)2`, `(NH3)2Pt(${mal})`, `K2[Pt(${mal})2]`]) {
        const c = count(label);
        expect(c, label).toMatchObject(PT2);
        expect(c.ligands.find((l) => l.name === mal)?.type, label).toBe('X2');
      }
    }
  });
  it('is one ligand written with no brackets', () => {
    for (const mal of ['C3H2O4', 'O2CCH2CO2', 'OOCCH2COO', 'CH2(CO2)2']) expect(count(`Pt${mal}(NH3)2`), mal).toMatchObject(PT2);
  });
  it('is one ligand with another after it and no brackets', () => {
    // (a malonate and a neutral donor on palladium(II): three pairs; and two chlorides, on platinum(II) in the salt, (IV) in the neutral one)
    for (const mal of ['C3H2O4', 'O2CCH2CO2', 'OOCCH2COO', 'CH2(CO2)2', 'CH2(COO)2']) {
      expect(count(`K2Pt${mal}Cl2`), mal).toMatchObject(PT2);
      expect(count(`Pt${mal}Cl2`), mal).toMatchObject({ oxidation: 4, dn: 6, electrons: 14 });
      expect(count(`Pt${mal}Me2`), mal).toMatchObject({ oxidation: 4, dn: 6, electrons: 14 });
      for (const donor of ['PPh3', 'NH3', 'H2O', 'MeCN', 'CH3CN', 'CO', 'C2H4', 'Me2S']) {
        const c = count(`Pd${mal}${donor}`);
        expect(c, mal + donor).toMatchObject({ oxidation: 2, dn: 8, electrons: 14 });
        expect(c.ligands.map((l) => l.name), mal + donor).toContain(mal);
      }
    }
  });
  it('is not found in its half ester, a carboxylate of one X', () => {
    expect(count('Pt(O2CCH2CO2Me)2(NH3)2')).toMatchObject(PT2);
    expect(count('PtO2CCH2CO2Me(NH3)2').ligands.map((l) => l.name)).not.toContain('O2CCH2CO2');
    for (const r of ['H', 'Me', 'Et', 'iPr', 'tBu', 't-Bu', 'Ph', 'Bn', 'CH3', 'C2H5', 'CH2CH3', 'CH2Ph', 'MePPh3', 'MeCl']) {
      for (const mal of ['O2CCH2CO2', 'OOCCH2COO']) expect(count(`Pt${mal}${r}`).ligands.map((l) => l.name), mal + r).not.toContain(mal);
    }
  });
});

it('counts maleonitriledithiolate as a dianion', () => {
  expect(count('[Ni(MNT)2]-')).toMatchObject({ oxidation: 3, dn: 7 });
  expect(count('[Ni(mnt)2]-')).toMatchObject({ oxidation: 3, dn: 7 });
  expect(count('K2[Ni(mnt)2]')).toMatchObject(PT2);
});

describe('a ligand drawn as the label mal', () => {
  it('gives two X on its one line', () => {
    expect(drawn('mal')).toMatchObject({ oxidation: 2, dn: 8 });
  });
  it('gives one X to each of two metals it bridges', () => {
    const doc = new Doc();
    const pt = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 78).id, b = doc.addAtom(60, 0, 78).id, mal = doc.addAtom(30, 30, 6, { label: 'mal' }).id;
      doc.addBond(a, mal);
      doc.addBond(b, mal);
      return a;
    });
    expect(countElectrons(doc, pt).map((c) => c.ligands.map((l) => l.type))).toEqual([['X'], ['X']]);
  });
  it('is read by the group it keeps where it has one', () => {
    // a dimethyl malonate carbon: one X by its carbon
    expect(drawn('mal', { group: 'C(C(=O)OC)C(=O)OC' }).oxidation).toBe(1);
  });
  it('gives one X over a carbanion it keeps, whose charge is the ligand\'s', () => {
    // (the same carbanion under a name that stands for nothing says the same)
    for (const label of ['mal', 'cbdca', 'mnt', 'malonate ester']) {
      const c = drawn(label, { group: '[CH-](C(=O)OC)C(=O)OC' });
      expect(c.ligands.map((l) => l.type), label).toEqual(['X']);
      expect(c, label).toMatchObject({ charge: -1, oxidation: 0 });
    }
  });
});

it('keeps a type set by hand, also one saved while malonate was counted as one X', () => {
  for (const key of ['mal|X', 'mal|X2']) {
    const c = count('Pt(mal)(NH3)2', { ecount: { types: { [key]: 'LX' } } });
    expect(c.ligands.find((l) => l.name === 'mal')?.type, key).toBe('LX');
    expect(ligandKey(c.ligands.find((l) => l.name === 'mal')!), key).toBe(key);
  }
});

it('gives one X to each of two metals it stands between, by any of its names', () => {
  // (the drawing has one line to each metal: an anionic donor atom, X, on each)
  for (const label of ['mal', 'malonate', 'malonato', 'cbdca', 'CBDCA', 'mnt', 'MNT']) {
    const doc = new Doc();
    const pt = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 78).id, b = doc.addAtom(60, 0, 78).id, l = doc.addAtom(30, 30, 6, { label }).id;
      doc.addBond(a, l, 1);
      doc.addBond(b, l, 1);
      return a;
    });
    expect(countElectrons(doc, pt).map((c) => c.ligands.map((x) => x.type)), label).toEqual([['X'], ['X']]);
  }
});
