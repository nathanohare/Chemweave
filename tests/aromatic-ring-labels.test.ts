// @vitest-environment jsdom
//
// Labeled atoms in aromatic rings drawn with 1½ bonds (chemweavecoordinators #662, items 1 and 2).
//
// - Pyrrole's N carries an H and gives the ring its lone pair: C4H4NH, three bonds on N (PubChem
//   CID 8027, pyrrole). A ring N labeled NH there is not over its valence.
// - Cyclopentadienide is C5H5⁻ (PubChem CID 3490527): with one ring carbon labeled CMe
//   (methylcyclopentadienide, C6H7⁻) the charged carbon still has its H.
// - Cyclononatetraenide is C9H9⁻, a planar aromatic ring of nine CH (T. J. Katz and P. J. Garratt,
//   J. Am. Chem. Soc. 1963, 85, 2852): every carbon has one H, the charged one too.
// - Indenide is indene (C9H8, PubChem CID 7219) less a proton, C9H7⁻; drawn with its charge on a
//   fusion carbon, that carbon has three ring bonds and no H, and the charge doesn't make it over its
//   valence whichever order its bonds were drawn in.
// - Pyridinium (C5H5NH⁺) and pyrylium (C5H5O⁺) carry their charge; N-methylpyrrole is deprotonated
//   at C2 to a 2-pyrrolyl anion with no H there (J. A. Joule and K. Mills, Heterocyclic Chemistry,
//   5th ed., Wiley, 2010: pyridinium and pyrylium salts; lithiation of N-substituted pyrroles).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { circleRing, kekulize } from '../src/chem/aromatic';
import { implicitHydrogens } from '../src/chem/elements';
import { selectedGroup } from '../src/chem/group-smiles';
import { smilesMolfile, toMolfile } from '../src/chem/molfile';
import { atomWarnings, isTooMany, StructureChecks } from '../src/chem/warnings';
import { readMolfile } from '../src/io/chem-formats';

/** A ring of `n` atoms with 1½ bonds; `at` gives each atom's element and options. */
function ring(n: number, at: (k: number) => [number, Record<string, unknown>]): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const ids = Array.from({ length: n }, (_, k) => {
      const [z, o] = at(k);
      return doc.addAtom(100 + 30 * Math.cos((2 * Math.PI * k) / n), 100 + 30 * Math.sin((2 * Math.PI * k) / n), z, o).id;
    });
    ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % n], 1.5));
    return ids;
  });
  return { doc, ids };
}

const hOf = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return implicitHydrogens(a.z, doc.valenceSum(id), a.charge); };

describe('a labeled N in an aromatic ring (chemweavecoordinators #662)', () => {
  it('pyrrole drawn with 1½ bonds and its N labeled NH has no valence warning', () => {
    const { doc, ids } = ring(5, (k) => (k === 0 ? [7, { label: 'NH' }] : [6, {}]));
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!).filter((w) => /bonds/.test(w))).toEqual([]);
  });

  it('warns about NH on the imine nitrogen of an azole', () => {
    // NIST Chemistry WebBook, Oxazole, Thiazole, and 1H-imidazole: the imine N has no H.
    for (const donor of [8, 16, 7]) {
      const { doc, ids } = ring(5, (k) => k === 0 ? [7, { label: 'NH' }]
        : k === 2 ? [donor, donor === 7 ? { label: 'NH' } : {}] : [6, {}]);
      expect(atomWarnings(doc, doc.atoms.get(ids[0])!).some(isTooMany)).toBe(true);
    }
  });

  it('accepts the pyrrole-like NH of imidazole when the imine nitrogen is shown as N', () => {
    // NIST Chemistry WebBook, 1H-imidazole: one N carries H and the other takes a double bond.
    const { doc, ids } = ring(5, (k) => k === 0 ? [7, { label: 'NH' }] : k === 2 ? [7, { label: 'N' }] : [6, {}]);
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!).some(isTooMany)).toBe(false);
  });

  it('counts the ring double bond in a warning about OH with another donor', () => {
    // OpenStax Chemistry 2e, §7.3, "Lewis Symbols and Structures": neutral O makes
    // two bonds. This synthetic label asks O to take a ring single, a ring double, and an H.
    const { doc, ids } = ring(5, (k) => k === 0 ? [8, { label: 'OH' }] : [k === 2 ? 16 : 6, {}]);
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!).find(isTooMany)).toMatch(/has 4 bonds \(max 2/);
  });

  it('in a six-membered ring an NH or O label still needs its charge', () => {
    // pyridinium is C5H5NH⁺ and pyrylium C5H5O⁺ (Joule and Mills, above): uncharged, they are over their valence
    for (const label of ['NH', 'O']) {
      const { doc, ids } = ring(6, (k) => (k === 0 ? [label === 'O' ? 8 : 7, { label }] : [6, {}]));
      expect(atomWarnings(doc, doc.atoms.get(ids[0])!).some((w) => /bonds/.test(w))).toBe(true);
    }
  });
});

describe('charged carbons in odd aromatic rings (chemweavecoordinators #662)', () => {
  it('keeps the H on the charged carbon of methylcyclopentadienide in the drawing and export', () => {
    // PubChem CID 3490527, cyclopentadienide: substitute methyl for H on a carbon in a
    // double bond. The charged carbon still has one H and two single bonds.
    const { doc, ids } = ring(5, (k) => (k === 0 ? [6, { charge: -1 }] : k === 2 ? [6, { label: 'CMe' }] : [6, {}]));
    expect(hOf(doc, ids[0])).toBe(1);
    for (const ex of [
      smilesMolfile(doc, ids),
      toMolfile(doc, ids, '', { files: true }),
      toMolfile(doc, ids, '', { files: true, v3000: true }),
    ]) {
      const mol = readMolfile(ex.molblock, { keepSup: true })!;
      const ringOrders = (id: number) => {
        const i = ex.map.indexOf(id);
        return mol.bonds.filter((b) => (b.a === i || b.b === i) && ex.map[b.a] >= 0 && ex.map[b.b] >= 0)
          .map((b) => b.order).sort();
      };
      expect(ringOrders(ids[0])).toEqual([1, 1]);
      expect(ringOrders(ids[2])).toEqual([1, 2]);
    }

    const group = selectedGroup(doc, ids);
    expect('smiles' in group ? group.smiles : '').toMatch(/^\[CH-\]/);
    doc.edit('Aromatic Circles', () => circleRing(doc, ids));
    expect(doc.edit('Aromatic Circles', () => kekulize(doc, []))).toBe(1);
    expect(hOf(doc, ids[0])).toBe(1);
  });

  it('a ring N labeled NMe still brings the pair: the charged carbon beside it takes a double bond', () => {
    // (an N-methylpyrrole ring with a C⁻ on it: a 2-pyrrolyl anion, its charged carbon with no H)
    const { doc, ids } = ring(5, (k) => (k === 0 ? [6, { charge: -1 }] : k === 1 ? [7, { label: 'NMe' }] : [6, {}]));
    expect(hOf(doc, ids[0])).toBe(0);
  });

  it('a ring carbon labeled CO or CH2 has no room for a ring double bond: the charged carbon takes one', () => {
    // (cyclopentadienone's enolate-like anion C5H3O⁻ drawn with a CO label: its only Kekulé structure
    // has C=O outside the ring, the C⁻ in a ring double bond and no H on it. Hand-worked from carbon's
    // four bonds (OpenStax Chemistry 2e, §7.3, "Lewis Symbols and Structures"): the CO carbon has two
    // ring bonds and C=O, so no ring double bond; the ring's two double bonds then go C⁻=C and C=C, and
    // the C⁻ with three bonds and its lone pair has no H. CH2 likewise has two ring bonds and two H.)
    for (const label of ['CO', 'CH2']) {
      const { doc, ids } = ring(5, (k) => (k === 0 ? [6, { charge: -1 }] : k === 1 ? [6, { label }] : [6, {}]));
      expect(hOf(doc, ids[0])).toBe(0);
    }
  });

  it('finds the odd aromatic ring when other bonds make shorter cycles', () => {
    // PubChem CID 3490527, cyclopentadienide: its charged carbon carries one H.
    // The extra shortcuts are synthetic drawing inputs.
    for (const shortcut of ['single', 'dative', 'metal']) {
      const { doc, ids } = ring(5, (k) => [6, k === 0 ? { charge: -1 } : {}]);
      doc.edit('Draw Bond', () => {
        if (shortcut === 'metal') {
          const metal = doc.addAtom(100, 100, 26).id;
          doc.addBond(ids[1], metal, 1.5);
          doc.addBond(metal, ids[4], 1.5);
        } else if (shortcut === 'dative') {
          doc.addBond(ids[1], ids[4], 1.5, 'dative');
        } else {
          doc.addBond(ids[1], ids[4], 1);
        }
      });
      const rings = doc.oddAromaticRings(ids[0]);
      expect(rings).not.toHaveLength(0);
      expect(rings.every((r) => r.length === ids.length)).toBe(true);
      expect(hOf(doc, ids[0])).toBe(1);
    }
  });

  it('counts a drawn substituent as well as the ring carbon label', () => {
    // OpenStax Organic Chemistry, "Alkanes and Alkane Isomers": carbon is tetravalent.
    // In this synthetic ring two methyl groups and two ring singles fill that valence.
    const { doc, ids } = ring(5, (k) => k === 0 ? [6, { charge: -1 }] : k === 2 ? [6, { label: 'CMe' }] : [6, {}]);
    doc.edit('Draw Bond', () => doc.addBond(ids[2], doc.addAtom(55, 130).id));
    expect(doc.inOddAromaticRing(ids[0])).toBe(false);
    expect(hOf(doc, ids[0])).toBe(0);
  });

  it('a ring of 1½ bonds fused to a saturated ring is not an odd aromatic ring', () => {
    // indane's five-membered ring has two CH2: only its benzene ring is aromatic
    const doc = new Doc();
    const c = doc.edit('build', () => {
      const at = (x: number, y: number, charge = 0) => doc.addAtom(x, y, 6, charge ? { charge } : {}).id;
      const c3a = at(100, 100), c7a = at(100, 70);
      const six = [at(74, 115), at(48, 100), at(48, 70), at(74, 55)];
      const ch2 = [at(128, 61), at(146, 85), at(128, 109)];
      doc.addBond(c3a, c7a, 1.5);
      doc.addBond(c3a, six[0], 1.5); for (let k = 0; k < 3; k++) doc.addBond(six[k], six[k + 1], 1.5); doc.addBond(six[3], c7a, 1.5);
      doc.addBond(c7a, ch2[0], 1); doc.addBond(ch2[0], ch2[1], 1); doc.addBond(ch2[1], ch2[2], 1); doc.addBond(ch2[2], c3a, 1);
      return c3a;
    });
    expect(doc.inOddAromaticRing(c)).toBe(false);
  });

  it('cyclononatetraenide keeps one H on its charged carbon', () => {
    const { doc, ids } = ring(9, (k) => [6, k === 0 ? { charge: -1 } : {}]);
    expect(hOf(doc, ids[0])).toBe(1);
    expect(hOf(doc, ids[3])).toBe(1);
  });

  it('indenide with its charge on a fusion carbon: no valence warning, whichever bond was drawn first', () => {
    for (const fusedFirst of [true, false]) {
      const doc = new Doc();
      const { c3a, far } = doc.edit('build', () => {
        // six-ring C3a, C4…C7, C7a and five-ring C7a, C1, C2, C3, C3a
        const at = (x: number, y: number, charge = 0) => doc.addAtom(x, y, 6, charge ? { charge } : {}).id;
        const c3a = at(100, 100, -1), c7a = at(100, 70);
        const six = [at(74, 115), at(48, 100), at(48, 70), at(74, 55)];
        const five = [at(128, 61), at(146, 85), at(128, 109)];
        const sixBonds = () => { doc.addBond(c3a, six[0], 1.5); for (let k = 0; k < 3; k++) doc.addBond(six[k], six[k + 1], 1.5); doc.addBond(six[3], c7a, 1.5); };
        const fiveBonds = () => { doc.addBond(c7a, five[0], 1.5); for (let k = 0; k < 2; k++) doc.addBond(five[k], five[k + 1], 1.5); doc.addBond(five[2], c3a, 1.5); };
        if (fusedFirst) { sixBonds(); fiveBonds(); } else { fiveBonds(); sixBonds(); }
        doc.addBond(c3a, c7a, 1.5);
        return { c3a, far: doc.bondBetween(five[0], five[1])!.id };
      });
      expect(hOf(doc, c3a)).toBe(0);
      expect(atomWarnings(doc, doc.atoms.get(c3a)!).filter((w) => /bonds/.test(w))).toEqual([]);
      const checks = new StructureChecks(doc);
      checks.update();
      doc.edit('Change Bond Order', () => doc.updateBond(far, { order: 1 }));
      expect(checks.update()).toContain(c3a);
      expect(checks.atoms.get(c3a)?.some(isTooMany)).toBe(true);
      doc.undo();
      expect(checks.update()).toContain(c3a);
      expect(checks.atoms.get(c3a)?.some(isTooMany) ?? false).toBe(false);
    }
  });
});

describe('incremental aromatic ring warnings', () => {
  it('clears and restores a distant NH warning after a bond edit and Undo', () => {
    // Heterocyclic Chemistry, 5th ed., cited above: pyridinium NH needs a positive charge.
    const { doc, ids } = ring(6, (k) => k === 0 ? [7, { label: 'NH' }] : [6, {}]);
    const checks = new StructureChecks(doc);
    const warns = () => checks.atoms.get(ids[0])?.some(isTooMany) ?? false;
    checks.update();
    expect(warns()).toBe(true);

    const far = doc.bondBetween(ids[3], ids[4])!.id;
    doc.edit('Change Bond Order', () => doc.updateBond(far, { order: 1 }));
    expect(checks.update()).toContain(ids[0]);
    expect(warns()).toBe(false);

    doc.undo();
    expect(checks.update()).toContain(ids[0]);
    expect(warns()).toBe(true);
  });

  it('rechecks NH after a distant atom is labeled as a donor', () => {
    // NIST Chemistry WebBook, 1H-pyrrole and Thiazole: pyrrole has NH and thiazole's N has no H.
    const { doc, ids } = ring(5, (k) => k === 0 ? [7, { label: 'NH' }] : [6, {}]);
    const checks = new StructureChecks(doc);
    const warns = () => checks.atoms.get(ids[0])?.some(isTooMany) ?? false;
    checks.update();
    expect(warns()).toBe(false);

    doc.edit('Label Atom', () => doc.updateAtom(ids[2], { z: 16, label: 'S' }));
    expect(checks.update()).toContain(ids[0]);
    expect(warns()).toBe(true);
  });
});
