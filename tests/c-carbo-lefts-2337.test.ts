// @vitest-environment node
//
// Coordinators #2337, what the carbocation labels left: a contracted group's own charge, Expand Label
// between two bonds and the tooltip. Every drawing is built here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { expandInPlace, expandSmiles, inPlaceSmiles, oneBondSmiles } from '../src/chem/expand';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

interface Mol { get_smiles(): string; get_molblock(): string; delete(): void }
let RDKit: { get_mol(s: string): Mol | null };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canonical = (text: string): string | null => { const m = RDKit.get_mol(text), s = m?.get_smiles() ?? null; m?.delete(); return s; };
const smilesOf = (doc: Doc): string | null => canonical(toMolfile(doc, [...doc.atoms.keys()]).molblock);

/** An atom labeled `label` with a methyl on each of `at`, the characters of the label its bonds are drawn to (0: none). */
function labeled(label: string, at: number[], more: { group?: string; charge?: number } = {}): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => {
    id = doc.addAtom(0, 0, 6, { label, ...more }).id;
    at.forEach((beginAttach, k) => { const t = (120 * k * Math.PI) / 180; doc.addBond(id, doc.addAtom(14.4 * Math.cos(t), 14.4 * Math.sin(t), 6).id, 1, 'solid', beginAttach ? { beginAttach } : {}); });
  });
  return { doc, id };
}

describe('a contracted label with its charge on a halogen', () => {
  it('keeps a bond drawn to that halogen there', () => {
    // (Source: IUPAC Gold Book, "halonium ions": R2X+, a halogen with two bonds that bears the charge)
    const { doc, id } = labeled('CF2Br+', [3, 0], { group: 'C(F)(F)[Br+]' });
    expect(smilesOf(doc)).toBe(canonical('CC(F)(F)[Br+]C'));
    // (Expand Label, which draws all of a label's bonds on one atom, leaves it a label)
    expect(inPlaceSmiles(doc, doc.atoms.get(id)!)).toBeNull();
    const one = labeled('CF2Br+', [3], { group: 'C(F)(F)[Br+]' });
    expect(oneBondSmiles(one.doc, one.doc.atoms.get(one.id)!)).toBeNull();
  });
  it('and one whose charge is the carbon\'s has it on the carbon still', () => {
    const { doc } = labeled('CFBr+', [2], { group: '[C+](F)Br' });
    // (no source needed: the structure given to the label as its group, written out)
    expect(smilesOf(doc)).toBe(canonical('C[C+](F)Br'));
    // (the charged carbon a later one of the label, and a halide ion, which has no bond to give)
    // (no source needed: CF2Cl- is the label's text, and the two are compared with each other)
    expect(smilesOf(labeled('CH2CFBr+', [5], { group: 'C[C+](F)Br' }).doc)).toBe(canonical('CC[C+](F)Br'));
    expect(smilesOf(labeled('CF2Cl-', [3], { group: 'C(F)(F)[Cl-]' }).doc)).toBe(smilesOf(labeled('CF2Cl-', [0], { group: 'C(F)(F)[Cl-]' }).doc));
  });
});

describe('Expand Label for a label with a typed charge between two bonds', () => {
  it('draws it out with the charge on the atom that joins them', () => {
    // (Source: IUPAC Gold Book, "carbenium ion", "carbanion", "ammonium compounds", "sulfonium compounds" and "phosphonium compounds": three
    // bonds on the charged carbon or sulfur, four on the nitrogen or phosphorus; BF2 between two carbons is a tetracoordinate borate)
    for (const [label, whole] of [['CF+', 'C[C+](C)F'], ['CF-', 'C[C-](C)F'], ['CMe+', 'C[C+](C)C'], ['CPh+', 'C[C+](C)c1ccccc1'], ['NMe2+', 'C[N+](C)(C)C'],
      ['SMe+', 'C[S+](C)C'], ['PPh2+', 'C[P+](C)(c1ccccc1)c1ccccc1'], ['BF2-', 'C[B-](C)(F)F']] as const) {
      const { doc, id } = labeled(label, [0, 0]);
      const smiles = inPlaceSmiles(doc, doc.atoms.get(id)!);
      expect(smiles, label).not.toBeNull();
      const m = RDKit.get_mol(expandSmiles(doc, id, smiles!))!, block = m.get_molblock();
      m.delete();
      doc.edit('Expand Label', () => { expandInPlace(doc, id, block); });
      expect(doc.atoms.get(id)!.label, label).toBeNull();
      expect(Math.abs(doc.atoms.get(id)!.charge), label).toBe(1);
      expect(smilesOf(doc), label).toBe(canonical(whole));
    }
  });
  it('and leaves one whose charge its file has on another atom, by a contact to it', () => {
    const { doc, id } = labeled('CF2+', [0]);
    doc.edit('Contact', () => { doc.addBond(id, doc.addAtom(-14.4, 0, 8).id, 1, 'hydrogen'); });
    expect(inPlaceSmiles(doc, doc.atoms.get(id)!)).toBeNull();
  });
  it('and leaves one that would get a hydrogen it does not write, or that has no room, as it is', () => {
    for (const [label, bonds] of [['NMe+', 2], ['NMe2+', 3], ['CN+', 2], ['AlMe-', 2]] as const) {
      const { doc, id } = labeled(label, Array<number>(bonds).fill(0));
      expect(inPlaceSmiles(doc, doc.atoms.get(id)!), label).toBeNull();
    }
  });
});

describe('the tooltip of a halogenated carbocation on its own', () => {
  it('shows the ion, not a group with a charged halogen', () => {
    // (Source: IUPAC Gold Book, "carbenium ion" and "carbanion")
    for (const [label, whole] of [['CF3+', '[C+](F)(F)F'], ['CCl3+', '[C+](Cl)(Cl)Cl'], ['CHF2+', '[CH+](F)F'], ['CMe2Cl+', 'C[C+](C)Cl'], ['CF2Cl-', '[C-](F)(F)Cl']]) {
      const { doc, id } = labeled(label, []);
      const a = doc.atoms.get(id)!, tip = labelTip(label, labelTipBonds(doc, a));
      expect(canonical(tip?.smiles ?? ''), label).toBe(canonical(whole));
    }
    // (a neutral group, and one short of a bond, are groups still)
    for (const label of ['CF3', 'CF2+']) { const { doc, id } = labeled(label, []); expect(labelTipBonds(doc, doc.atoms.get(id)!), label).toEqual([1]); }
  });
});
