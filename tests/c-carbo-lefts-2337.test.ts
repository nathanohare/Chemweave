// @vitest-environment jsdom
//
// Coordinators #2337, what the carbocation labels left: a contracted group's own charge, Expand Label
// between two bonds and the tooltip. Every drawing is built here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { expandInPlace, expandSmiles, inPlaceSmiles, oneBondSmiles } from '../src/chem/expand';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { addFileNicknames } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';

interface Mol { get_smiles(): string; get_molblock(): string; delete(): void }
let RDKit: { get_mol(s: string): Mol | null };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canonical = (text: string): string | null => { const m = RDKit.get_mol(text), s = m?.get_smiles() ?? null; m?.delete(); return s; };
const smilesOf = (doc: Doc): string | null => canonical(toMolfile(doc, [...doc.atoms.keys()]).molblock);

/** The atomic numbers of the atoms that the bonds outside a label meet in it, as a ChemDraw file has them. */
function met(doc: Doc): number[] {
  const inner = /<fragment[^>]*>(?:(?!<fragment)[\s\S])*?<\/fragment>/.exec(writeCdxml(doc))![0], nodes = inner.match(/<n [^>]*>/g)!;
  const point = new Set(nodes.filter((n) => n.includes('ExternalConnectionPoint')).map((n) => /id="(\d+)"/.exec(n)![1]));
  const ends = [...inner.matchAll(/<b [^>]*B="(\d+)" E="(\d+)"/g)].flatMap(([, b, e]) => (point.has(b) ? [e] : point.has(e) ? [b] : []));
  return ends.map((id) => Number(/Element="(\d+)"/.exec(nodes.find((n) => n.startsWith(`<n id="${id}"`))!)?.[1] ?? 6));
}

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
    for (const [label, bonds] of [['NMe+', 2], ['NMe2+', 3], ['CN+', 2], ['AlMe-', 2], ['CF2+', 2]] as const) {
      const { doc, id } = labeled(label, Array<number>(bonds).fill(0));
      expect(inPlaceSmiles(doc, doc.atoms.get(id)!), label).toBeNull();
    }
  });
  it('and leaves one whose mass number is a later atom\'s, or whose unpaired electron leaves its charged atom no room', () => {
    // (a file's CF+ whose stored atom is the fluorine, a ¹⁸F: the carbon would be drawn out without it)
    const mass = labeled('CF+', [0, 0]), radical = labeled('CF+', [0, 0]);
    mass.doc.edit('Mark', () => { mass.doc.updateAtom(mass.id, { z: 9, isotope: 18 }); });
    radical.doc.edit('Mark', () => { radical.doc.updateAtom(radical.id, { radical: 'doublet' }); });
    for (const { doc, id } of [mass, radical]) expect(inPlaceSmiles(doc, doc.atoms.get(id)!)).toBeNull();
  });
});

describe('the group of a label in an opened file', () => {
  it('is a name for this session where it has a charge that the text does not say', () => {
    // (no source needed: the text and its group differ by the charge alone)
    expect(addFileNicknames({ CH2CH2NMe2: 'CC[N+](C)C' }).added).toEqual(['CH2CH2NMe2']);
    expect(addFileNicknames({ CH3CH2NH: 'CCN' }).added).toEqual([]);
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

describe('a contracted label with a bond drawn to a later atom of it, in a ChemDraw file', () => {
  it('has the bond on that atom, as in a molfile', () => {
    // (no source needed: the group is the text of the label, and the atom the one its character names)
    for (const [text, group, at, z, smiles] of [['CH3CH2NH', 'CCN', [6], 7, 'CCNC'], ['CH3CH2O', 'CCO', [6], 8, 'CCOC'], ['CF2Br+', 'C(F)(F)[Br+]', [3], 35, null]] as const) {
      const { doc } = labeled(text, [...at], { group });
      expect(met(doc), text).toEqual([z]);
      if (smiles) expect([smilesOf(doc), smilesOf(readCdxml(writeCdxml(doc)).doc)], text).toEqual([canonical(smiles), canonical(smiles)]);
    }
    const two = labeled('CH2CH2', [0, 3], { group: 'CC' });
    expect([met(two.doc), smilesOf(two.doc)]).toEqual([[6, 6], canonical('CCCC')]);
  });
  it('and a metal\'s line or an arrow drawn to it on the atom that the molfile has it on', () => {
    // (no source needed: the ChemDraw file and the molfile of one drawing are compared with each other)
    for (const [text, at, group] of [['CH2CH2NH2', 6, 'CCN'], ['CH2CH2PMe2', 6, 'CCP(C)C'], ['CH2Cl', 3, 'CCl'], ['CH2CH2NH2', 6, 'CC[NH3+]']] as const) for (const kind of ['solid', 'dative'] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => { doc.addBond(doc.addAtom(0, 0, 6, { label: text, group }).id, doc.addAtom(14.4, 0, 46).id, 1, kind, { beginAttach: at }); });
      expect(smilesOf(readCdxml(writeCdxml(doc)).doc), `${text} ${kind}`).toBe(smilesOf(doc));
      if (kind === 'dative' && group === 'CCN') expect(met(doc)).toEqual([7]);
    }
  });
  it('and one whose group is not its text keeps it on its first atom', () => {
    const { doc } = labeled('CH3CH2NH', [6], { group: 'C(C)N' });
    expect(met(doc)).toEqual([6]);
  });
});
