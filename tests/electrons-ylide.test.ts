// Electron counting: an ylide's carbanion (or an iminophosphorane's N⁻) next to a saturated onium
// gives the metal its lone pair, an L donor like PR₃, even when it is drawn on a plain bond with its
// hydrogens left implicit (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., section
// 13.3.1, Table 13.1, p. 482).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { implicitHydrogens } from '../src/chem/elements';

/** Pd bonded by a plain bond to an anion (C⁻ or N⁻–Me) on P⁺Me₃. */
function ylide(z: 6 | 7) {
  const doc = new Doc();
  let donor = 0;
  const pd = doc.edit('y', () => {
    const pd = doc.addAtom(0, 0, 46);
    const c = doc.addAtom(20, 0, z, { charge: -1 });
    donor = c.id;
    doc.addBond(pd.id, c.id, 1);
    if (z === 7) doc.addBond(c.id, doc.addAtom(20, 20, 6).id, 1);
    const p = doc.addAtom(40, 0, 15, { charge: 1 });
    doc.addBond(c.id, p.id, 1);
    for (let i = 0; i < 3; i++) doc.addBond(p.id, doc.addAtom(60, 10 * i - 10, 6).id, 1);
    return pd.id;
  });
  return { doc, pd, donor };
}

describe('ylides on a plain bond', () => {
  it('reads Pd–CH₂⁻–P⁺Me₃ as an L donor, Pd(0), with CH₂', () => {
    // Pd(0), d¹⁰, one L: 10 + 2 = 12 electrons
    const { doc, pd, donor } = ylide(6);
    const c = countElectrons(doc, pd)[0];
    expect([c.classification.startsWith('ML'), c.oxidation, c.electrons]).toEqual([true, 0, 12]);
    expect(c.ligands.map((r) => r.type)).toEqual(['L']);
    expect(c.notes.join(' ')).not.toMatch(/away from the metal/);
    expect(implicitHydrogens(6, doc.valenceSum(donor), -1)).toBe(2);
  });

  it('reads an iminophosphorane Pd–N⁻(Me)–P⁺Me₃ as an L donor too', () => {
    const { doc, pd } = ylide(7);
    const c = countElectrons(doc, pd)[0];
    expect([c.oxidation, c.electrons, c.ligands.map((r) => r.type).join()]).toEqual([0, 12, 'L']);
  });

  it('reads a sulfonium ylide Pd–CH₂⁻–S⁺Me₂ as an L donor', () => {
    const doc = new Doc();
    const pd = doc.edit('s', () => {
      const pd = doc.addAtom(0, 0, 46);
      const c = doc.addAtom(20, 0, 6, { charge: -1 });
      const s = doc.addAtom(40, 0, 16, { charge: 1 });
      doc.addBond(pd.id, c.id, 1); doc.addBond(c.id, s.id, 1);
      doc.addBond(s.id, doc.addAtom(60, 10, 6).id, 1); doc.addBond(s.id, doc.addAtom(60, -10, 6).id, 1);
      return pd.id;
    });
    expect(countElectrons(doc, pd)[0].ligands.map((r) => r.type)).toEqual(['L']);
  });
});
