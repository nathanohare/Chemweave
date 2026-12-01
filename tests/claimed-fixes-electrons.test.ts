// @vitest-environment jsdom
//
// Claimed electron-count fixes (workstream W3): a dative metal-metal bond counts L on the metal
// taking the pair and Z on the metal giving it, as Green's covalent bond classification has it
// (Green, J. Organomet. Chem. 1995, 500, 127; Green & Parkin, J. Chem. Educ. 2014, 91, 807); a
// partial (forming or breaking) metal-metal bond adds nothing. Group numbers and CO and PR3 as L
// ligands from Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., 2014, Table 13.1.

import { describe, expect, it } from 'vitest';
import { Doc, PARTIAL } from '../src/model';
import { countElectrons } from '../src/chem/electrons';

describe('metal-metal bonds in the electron count', () => {
  it('(Me3P)(OC)4Os→W(CO)5: L on tungsten, Z on osmium, 18 electrons each', () => {
    const doc = new Doc();
    const { os, w } = doc.edit('mm', () => {
      const os = doc.addAtom(0, 0, 76), w = doc.addAtom(30, 0, 74);
      doc.addBond(os.id, w.id, 1, 'dative');
      for (let k = 0; k < 4; k++) doc.addBond(os.id, doc.addAtom(-5, 15 + 5 * k, 6, { label: 'CO' }).id);
      doc.addBond(os.id, doc.addAtom(-20, 0, 15, { label: 'PMe3' }).id);
      for (let k = 0; k < 5; k++) doc.addBond(w.id, doc.addAtom(35, 15 + 5 * k, 6, { label: 'CO' }).id);
      return { os: os.id, w: w.id };
    });
    const counts = countElectrons(doc, os);
    const cOs = counts.find((c) => c.metal === os)!, cW = counts.find((c) => c.metal === w)!;
    // W(0): group 6 + 5 CO (10) + the osmium's pair (2) = 18
    expect([cW.l, cW.z, cW.oxidation, cW.electrons]).toEqual([6, 0, 0, 18]);
    // Os(0): group 8 + 4 CO + PMe3 (10) = 18; the tungsten takes its pair as a Z ligand
    expect([cOs.l, cOs.z, cOs.oxidation, cOs.electrons]).toEqual([5, 1, 0, 18]);
  });

  it('a partial (forming) Mn–Mn bond adds no half electrons: 17 each', () => {
    const doc = new Doc();
    const m1 = doc.edit('mm', () => {
      const a = doc.addAtom(0, 0, 25), b = doc.addAtom(30, 0, 25);
      doc.addBond(a.id, b.id, PARTIAL);
      for (const m of [a, b]) for (let k = 0; k < 5; k++) doc.addBond(m.id, doc.addAtom(m.x, 15 + 5 * k, 6, { label: 'CO' }).id);
      return a.id;
    });
    // Mn(0), group 7, + 5 CO = 17 (the 17-electron ·Mn(CO)5 fragment)
    for (const c of countElectrons(doc, m1)) expect([c.mm, c.electrons]).toEqual([0, 17]);
  });
});
