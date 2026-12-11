// A bond drawn to a later character of a label (ChemDraw's BeginAttach or EndAttach) joins that
// atom: coordinators #1203 items 8 and 9. Chemistry: carbon is tetravalent and an amine N gives its
// lone pair to a metal as a σ-donor (Clayden, Organic Chemistry, 2nd ed., ch. 4; Miessler,
// Inorganic Chemistry, 5th ed., ch. 9). Drawings are made up here in code.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { labelAtomAt } from '../src/chem/labels';
import { groupGraph } from '../src/chem/group-smiles';
import { expandWithMolblock, oneBondSmiles } from '../src/chem/expand';

describe('labelAtomAt reads bracketed and repeated labels as written', () => {
  it('finds the N of (CH2)2NH2 and the F of CH2CF3, and no one copy inside (CH2)3', () => {
    expect(labelAtomAt('(CH2)2NH2', 1, 6)).toBe(2);
    expect(labelAtomAt('CH2CF3', 1, 4)).toBe(2);
    expect(labelAtomAt('CH2CF3', 1, 3)).toBe(1);
    expect(labelAtomAt('CH3(CH2)3', 1, 4)).toBeNull();
    expect(labelAtomAt('CH(CH3)2', 1, 3)).toBeNull();
    expect(labelAtomAt('CH2C6H5', 1, 3)).toBeNull();
  });
});

describe('a group that starts at a bracketed label refuses a join on a later atom of it', () => {
  // Cl(CH2)2NH2, 2-chloroethylamine, bonded to Pt through its N: written from the label's first
  // carbon, the donor bond would move to the carbon
  it('refuses the group rather than moving the dative bond to the carbon', () => {
    const doc = new Doc();
    const ids = new Set<number>();
    let lab = 0;
    doc.edit('d', () => {
      const cl = doc.addAtom(-14, 0, 17), l = doc.addAtom(14, 0, 6, { label: '(CH2)2NH2' }), pt = doc.addAtom(50, 0, 78);
      doc.addBond(cl.id, l.id);
      doc.addBond(l.id, pt.id, 1, 'dative', { beginAttach: 6 });
      ids.add(l.id); ids.add(cl.id);
      lab = l.id;
    });
    expect(groupGraph(doc, ids, lab)).toBeNull();
  });
});

describe('Expand Label on a label with one bond joins the atom its bond meets', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  // HO–CH3CH2 with the bond meeting the CH2 (character 3): ethanol, CH3CH2OH, so the O's carbon is
  // the CH2, bonded to the CH3; joined at the CH3 it would be a carbon with five bonds
  it('draws ethanol from HO–CH3CH2 joined at its CH2', () => {
    const doc = new Doc();
    let o = 0, lab = 0;
    doc.edit('d', () => {
      const oa = doc.addAtom(0, 0, 8), l = doc.addAtom(20, 0, 6, { label: 'CH3CH2' });
      doc.addBond(oa.id, l.id, 1, 'solid', { endAttach: 3 });
      o = oa.id; lab = l.id;
    });
    const smiles = oneBondSmiles(doc, doc.atoms.get(lab)!);
    expect(smiles).not.toBeNull();
    const mol = RDKit.get_mol(smiles);
    const molblock = mol.get_molblock();
    mol.delete();
    doc.edit('e', () => { expandWithMolblock(doc, lab, molblock); });
    const c = doc.neighbors(o).filter((n) => n.z === 6);
    expect(c).toHaveLength(1);
    expect(doc.neighbors(c[0].id).filter((n) => n.z === 6)).toHaveLength(1);
  });

  it('leaves a label with its own kept group, joined at a later atom, unexpanded', () => {
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const oa = doc.addAtom(0, 0, 8), l = doc.addAtom(20, 0, 6, { label: 'CH3CH2', group: '[CH3][CH2]' });
      doc.addBond(oa.id, l.id, 1, 'solid', { endAttach: 3 });
      lab = l.id;
    });
    expect(oneBondSmiles(doc, doc.atoms.get(lab)!)).toBeNull();
  });
});
