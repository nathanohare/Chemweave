// Circled and other delocalized rings as the 3-D model builder needs them: OpenChemLib takes a
// molfile's aromatic bond (type 4) as a single one, so benzene drawn with a circle, or the Ph of a
// label, would get the hydrogens and the shape of cyclohexane.

import { Molecule } from 'openchemlib';
import { kekulize, type MiniGraph } from './labels';

const UNPAIRED = 'the bonds of a circled ring can\'t be written as alternating single and double bonds. Draw its double bonds instead of the circle.';

/** The molecule with its delocalized bonds made alternating single and double ones, in place. Throws where a ring has no such pattern: any model of it would have the wrong hydrogens. */
export function withDoubleBonds(mol: Molecule): Molecule {
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  const n = mol.getAllBonds();
  const delocalized = (b: number) => mol.getBondType(b) === Molecule.cBondTypeDelocalized;
  if (!Array.from({ length: n }, (_, b) => b).some(delocalized)) return mol;
  const g: MiniGraph = {
    atoms: Array.from({ length: mol.getAllAtoms() }, (_, i) => ({ z: mol.getAtomicNo(i), charge: mol.getAtomCharge(i), aromatic: false, dummy: false })),
    // (a coordination bond, order 0 here, is 9 there)
    bonds: Array.from({ length: n }, (_, b) => ({ a: mol.getBondAtom(0, b), b: mol.getBondAtom(1, b), order: delocalized(b) ? 1.5 : mol.getBondOrder(b) || 9 })),
  };
  kekulize(g).forEach(({ order }, b) => {
    if (!delocalized(b)) return;
    if (order === 1.5) throw new Error(UNPAIRED);
    mol.setBondType(b, order === 2 ? Molecule.cBondTypeDouble : Molecule.cBondTypeSingle);
  });
  return mol;
}
