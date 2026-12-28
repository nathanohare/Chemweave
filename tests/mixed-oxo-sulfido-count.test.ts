// @vitest-environment jsdom

// The electron count of a metal typed with oxides and sulfides (selenides, tellurides) together: each is X₂, as where all are one element.
// Oxidation states: the tetrathio-, oxothio- and tetraoxometalates [MOₙS₄₋ₙ]ⁿ⁻ of V, Mo, W and Re are all d⁰, V(V), Mo(VI), W(VI) and Re(VII)
// (A. Müller, E. Diemann, R. Jostes and H. Bögge, Angew. Chem. Int. Ed. Engl. 1981, 20, 934; Greenwood and Earnshaw, Chemistry of the
// Elements, 2nd ed., 1997, ch. 22 to 24).

import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';

const lone = (label: string, z: number, charge = 0) => { const d = new Doc(); d.edit('label', () => { d.addAtom(0, 0, z, { label, charge }); }); return d; };
/** [oxidation state, dⁿ, electrons, the X of all its ligands] of a label on its own. */
const count = (label: string, z: number, charge = 0) => {
  const d = lone(label, z, charge), [c] = countElectrons(d, [...d.atoms.keys()][0]);
  return [c.oxidation, c.dn, c.electrons, c.x];
};

describe('oxides and sulfides together in a metal label', () => {
  it('are X₂ each in a salt, as in MoS4 and MoO4 salts', () => {
    // (16 electrons each: d⁰ and two from each of the eight X, and the ion's own)
    for (const [label, z] of [['(NH4)2[MoS4]', 42], ['(NH4)2[MoOS3]', 42], ['(NH4)2[MoO2S2]', 42], ['(NH4)2[MoO3S]', 42], ['(NH4)2[MoO4]', 42], ['Cs2[MoOS3]', 55], ['K2[WOS3]', 19], ['Na2WO2S2', 11]] as const) {
      expect(count(label, z), label).toEqual([6, 0, 16, 8]);
    }
    expect(count('K[ReO3S]', 19)).toEqual([7, 0, 16, 8]);
    expect(count('K3[VOS3]', 19)).toEqual([5, 0, 16, 8]);
  });

  it('are X₂ each in the ion, however its charge is given and in either order', () => {
    for (const label of ['[MoOS3]2-', 'MoOS3 2-', 'MoOS3²⁻', '[MoOS₃]²⁻', '[MoS3O]2-', '[Mo(O)(S)3]2-', '[Mo(S)(O)3]2-', '[MoS2O2]2-', '[MoOSe3]2-', '[MoS2Se2]2-']) expect(count(label, 42), label).toEqual([6, 0, 16, 8]);
    expect(count('MoOS3', 42, -2)).toEqual([6, 0, 16, 8]);
  });

  it('count as the ion does drawn out', () => {
    const d = new Doc();
    let m = 0;
    d.edit('draw', () => {
      m = d.addAtom(0, 0, 42).id;
      d.addBond(m, d.addAtom(30, 0, 8).id, 2);
      d.addBond(m, d.addAtom(-30, 0, 16).id, 2);
      d.addBond(m, d.addAtom(0, 30, 16, { charge: -1 }).id, 1);
      d.addBond(m, d.addAtom(0, -30, 16, { charge: -1 }).id, 1);
    });
    const [c] = countElectrons(d, m);
    expect([c.oxidation, c.dn, c.electrons, c.x]).toEqual(count('[MoOS3]2-', 42));
  });

  it('are X₂ each beside other ligands and a peroxide', () => {
    // (by the IUPAC definition of the oxidation state, O and S −2, a halide and a dithiocarbamate −1: P. Karen et al., Pure Appl. Chem. 2016,
    // 88, 831; and a peroxide −2)
    expect(count('WOSCl2', 74).slice(0, 2)).toEqual([6, 0]);
    expect(count('MoO(S)(S2CNEt2)2', 42).slice(0, 2)).toEqual([6, 0]);
    expect(count('[WOS2(O2)]2-', 74).slice(0, 2)).toEqual([6, 0]);
    // (MoSSe, layered as MoS2 is, Mo(IV): A.-Y. Lu et al., Nat. Nanotechnol. 2017, 12, 744)
    expect(count('MoSSe', 42).slice(0, 2)).toEqual([4, 2]);
  });

  it('are left as they were where the metal cannot hold them so, or the S may be part of a group', () => {
    // no source needed: the reading of labels that name no such ion is unchanged, one X for each bare atom
    // (a pyrite's S–Se pair is one ligand 2−; zinc is no more than Zn(II); an SO2 on a metal carbonyl; a dithiolate with no brackets)
    expect(count('FeSSe', 26)[0]).toBe(2);
    expect(count('ZnOS', 30)[0]).toBe(2);
    for (const [label, z, x] of [['W(CO)5SO2', 74, 3], ['Fe(CO)4SO2', 26, 3], ['MoOS2C2H4', 42, 3], ['WNS', 74, 2]] as const) expect(count(label, z)[3], label).toBe(x);
  });

  it('count alike in a thousand labels', () => {
    const d = new Doc();
    d.edit('labels', () => { for (let k = 0; k < 1000; k++) d.addAtom(60 * (k % 40), 60 * Math.floor(k / 40), 42, { label: k % 2 ? '[MoOS3]2-' : '[MoS4]2-' }); });
    expect(new Set([...d.atoms.keys()].map((id) => countElectrons(d, id)[0].oxidation))).toEqual(new Set([6]));
  });
});
