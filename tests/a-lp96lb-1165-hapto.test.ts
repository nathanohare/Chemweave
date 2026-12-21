// Batch 1165: the hydrogens the drawing counts on the odd chains bonded to a metal through their
// middle, however they were drawn, against the formula of each ligand, and against the molfile.
//
// Sources: η³-allyl is C3H5, CH2–CH–CH2 (C. Elschenbroich, Organometallics, 3rd ed., Wiley-VCH,
// 2006, the chapter on allyl complexes); formate is CHO2⁻ with no hydrogen on O (PubChem CID 283);
// methyl formate, HC(=O)OCH3, is C2H4O2 (PubChem CID 7865); acetone enolate (2-oxidopropene, an
// oxaallyl) is C3H5O⁻, CH2=C(CH3)–O⁻.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { implicitHydrogens } from '../src/chem/elements';
import { toMolfile } from '../src/chem/molfile';

/** A chain of atoms (its bonds single unless said) bonded through its middle to an iron. */
function chain(elements: number[], o: { labels?: (string | null)[]; orders?: number[] } = {}) {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const list = elements.map((z, i) => {
      const a = doc.addAtom(14 * i, i % 2 ? 10 : 0, z);
      if (o.labels?.[i]) doc.updateAtom(a.id, { label: o.labels[i]! });
      return a.id;
    });
    for (let i = 1; i < list.length; i++) doc.addBond(list[i - 1], list[i], o.orders?.[i - 1] ?? 1);
    bondHapto(doc, doc.addAtom(14, 40, 26).id, list);
    return list;
  });
  return { doc, ids };
}
const counts = (doc: Doc, ids: number[]) => ids.map((id) => implicitHydrogens(doc.atoms.get(id)!.z, doc.valenceSum(id), 0));

describe('hydrogens on an η³ chain in the drawing', () => {
  it('an allyl drawn with single bonds is C3H5, as one drawn with a double bond', () => {
    for (const orders of [[1, 1], [2, 1], [1, 2]]) {
      const { doc, ids } = chain([6, 6, 6], { orders });
      expect(counts(doc, ids)).toEqual([2, 1, 2]);
    }
  });
  it('a formate whose middle carbon is labeled CH has no hydrogen on either O', () => {
    const { doc, ids } = chain([8, 6, 8], { labels: [null, 'CH', null] });
    expect(counts(doc, [ids[0], ids[2]])).toEqual([0, 0]);
  });
  it('an O–CH–OMe chain, whose OMe has no room for a double bond, has no hydrogen on its O', () => {
    const { doc, ids } = chain([8, 6, 8], { labels: [null, 'CH', 'OMe'] });
    expect(counts(doc, [ids[0]])).toEqual([0]);
  });
  it('an oxaallyl, O–C(Me)–CH2 drawn with single bonds, has two hydrogens on its CH2 and none on O', () => {
    const { doc, ids } = chain([8, 6, 6]);
    doc.edit('Methyl', () => doc.addBond(ids[1], doc.addAtom(14, -10, 6).id, 1));
    expect(counts(doc, ids)).toEqual([0, 0, 2]);
  });
  it('a chain through its middle to no metal keeps the hydrogens its bonds give', () => {
    const { doc, ids } = chain([6, 6, 6]);
    doc.edit('No metal', () => doc.updateAtom([...doc.atoms.values()].find((a) => a.z === 26)!.id, { z: 6 }));
    expect(counts(doc, ids)).toEqual([3, 2, 3]);
  });
  it('one Undo brings the count before back', () => {
    const { doc, ids } = chain([6, 6, 6]);
    expect(counts(doc, ids)).toEqual([2, 1, 2]);
    doc.undo();
    doc.redo();
    expect(counts(doc, ids)).toEqual([2, 1, 2]);
    doc.edit('Cut the bonds to Fe', () => { for (const b of [...doc.bonds.values()]) if ([b.a1, b.a2].some((a) => doc.atoms.get(a)?.z === 26)) doc.removeBond(b.id); });
    expect(counts(doc, ids)).toEqual([3, 2, 3]);
    doc.undo();
    expect(counts(doc, ids)).toEqual([2, 1, 2]);
  });
  it('the molfile for the engine has the allyl as an anion of one double bond on the metal', () => {
    const { doc } = chain([6, 6, 6]);
    const got = toMolfile(doc, doc.atoms.keys());
    expect(JSON.stringify(got)).toMatch(/CHG=-1|M  CHG/);
  });
});
