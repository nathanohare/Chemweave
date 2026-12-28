// @vitest-environment jsdom

// Complex ions with their charge beside the label, metals written after their ligands, and structures in Chem4Word files
// (coordinators #1945, #2061 and what was left of #1622), read by the real chemistry engine.
// One describe for each line of changes/c-oxides-1945.md, in its order.

import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto, haptoEnd, splitHapto } from '../src/chem/hapto';
import { pastedReactionNote } from '../src/editor/can-run';
import { labelGraph, tokenize, unreadIon } from '../src/chem/labels';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import * as far from '../src/io/far-places';
import { Doc, type Atom } from '../src/model';

type Read = { smiles: string; formula: string };
const read = async (d: Doc) => { const got = (await structures(d)) as unknown as Read[]; return { formula: got.map((s) => s.formula).join(' '), smiles: got.map((s) => s.smiles).join('.') }; };
/** A label on its own, on an atom of element `z`. */
const lone = (label: string, z: number, more: Partial<Atom> = {}) => { const d = new Doc(); d.edit('label', () => { d.addAtom(0, 0, z, { label, ...more }); }); return d; };
const cdxml = (d: Doc) => readCdxml(writeCdxml(d)).doc;
const cml = (d: Doc) => { const e = new Doc(); e.restoreContents(readCml(writeCml(d.contents(), 'x'))!); return e; };

describe('a complex in square brackets with its charge beside it', () => {
  it('is read, and opens again from a ChemDraw file', async () => {
    // no source needed: the formulas typed (bpy is C10H8N2), with the charge given
    const want: [string, number, number, string][] = [['[Cu(NH3)4]', 29, 2, 'CuH12N4 2+'], ['[Co(NH3)6]', 27, 3, 'CoH18N6 3+'], ['[Fe(CN)6]', 26, -4, 'C6FeN6 4−'], ['[Ag(NH3)2]', 47, 1, 'AgH6N2+'], ['[Fe(H2O)6]', 26, 3, 'FeH12O6 3+'], ['[Ru(bpy)3]', 44, 2, 'C30H24N6Ru 2+']];
    for (const [text, z, charge, formula] of want) {
      const d = lone(text, z, { charge });
      expect((await read(d)).formula, text).toBe(formula);
      expect(await read(cdxml(d)), text).toEqual(await read(d));
    }
  });
});

describe('a charge typed in superscript characters', () => {
  it('is the charge, and is not lost in a ChemDraw file', async () => {
    // no source needed: the ions typed
    for (const [text, z, formula] of [['MnO4⁻', 25, 'MnO4−'], ['NH4⁺', 7, 'H4N+'], ['CO3²⁻', 6, 'CO3 2−'], ['Fe(CO)4²⁻', 26, 'C4FeO4 2−']] as const) {
      const d = lone(text, z);
      expect((await read(d)).formula, text).toBe(formula);
      expect((await read(cdxml(d))).formula, text).toBe(formula);
    }
  });
  it('reads Pr³⁺ and Ac³⁺ as the metals, and Cl²⁻ as no ion', () => {
    // no source needed: a propyl or acetyl has no charge of 3+, nor a chloride 2−
    expect([labelGraph('Pr³⁺', 0), labelGraph('Ac³⁺', 0)].map((g) => g?.atoms.map((a) => [a.z, a.charge]))).toEqual([[[59, 3]], [[89, 3]]]);
    expect(labelGraph('Pr', 1)?.atoms).toHaveLength(3);
    expect([unreadIon('Cl²⁻', 0, 0), unreadIon('H²⁺', 0, 0), unreadIon('Cl⁻', 0, 0), unreadIon('S²⁻', 0, 0)]).toEqual([true, true, false, false]);
  });
  it('is never a count, and the digit before a raised sign is one', async () => {
    // no source needed: the ions typed, each with the charge its superscript says
    for (const [text, z, formula] of [['N³⁻', 7, 'N 3−'], ['N3⁻', 7, 'N3−'], ['O2²⁻', 8, 'O2 2−'], ['Fe3⁺', 26, 'Fe 3+'], ['PdCl4²⁻', 46, 'Cl4Pd 2−']] as const) {
      const d = lone(text, z);
      expect((await read(d)).formula, text).toBe(formula);
      expect((await read(cdxml(d))).formula, text).toBe(formula);
    }
    expect(tokenize('C8H8²⁻').map((k) => [k.text, k.count, k.charge])).toEqual([['C', 8, ''], ['H', 8, '2−']]);
    expect(tokenize('C60²⁻').map((k) => [k.text, k.count, k.charge])).toEqual([['C', 60, '2−']]);
  });
  it('is read the same by Electron Count, and on a bond', async () => {
    for (const [raised, plain, z] of [['MnO4⁻', 'MnO4−', 25], ['Fe(CO)4²⁻', 'Fe(CO)42−', 26], ['Co(CO)4⁻', 'Co(CO)4−', 27]] as const) {
      const [a, b] = [raised, plain].map((text) => { const d = lone(text, z); return countElectrons(d, [...d.atoms.keys()][0]).map(({ charge, oxidation, l, x }) => ({ charge, oxidation, l, x })); });
      expect(a, raised).toHaveLength(1);
      expect(a, raised).toEqual(b);
    }
    for (const [raised, plain, z] of [['OH⁺', 'OH+', 8], ['N⁺', 'N+', 7], ['O⁻', 'O−', 8]] as const) {
      const [a, b] = await Promise.all([raised, plain].map((text) => { const d = lone(text, z); d.edit('bond', () => { d.addBond([...d.atoms.keys()][0], d.addAtom(-14, 0, 6).id); }); return read(d); }));
      expect(a.smiles, raised).toBeTruthy();
      expect(a, raised).toEqual(b);
    }
  });
});

describe('a metal written after its carbonyls, phosphines and halides', () => {
  it('is read as it is with the metal first', async () => {
    const pairs = { '(CO)5W': 'W(CO)5', '(OC)5Cr': 'Cr(CO)5', '(Ph3P)2ClRh': 'Rh(PPh3)2Cl', 'Cl(CO)Rh(PPh3)2': 'RhCl(CO)(PPh3)2', '(Ph3P)2(CO)ClIr': 'Ir(PPh3)2(CO)Cl', '(PPh3)2PdCl2': 'Pd(PPh3)2Cl2' };
    for (const [a, b] of Object.entries(pairs)) {
      const want = await read(lone(b, 6));
      expect(want.smiles, b).toBeTruthy();
      expect(await read(lone(a, 6)), a).toEqual(want);
    }
  });
  it('but one CO without a count on a bond is still an acyl group on the metal', async () => {
    // no source needed: the group as typed, a carbon with its oxygen between the methyl and the metal
    for (const text of ['(CO)ZrCp2Cl', '(CO)SnBu3']) {
      const d = lone(text, 6);
      d.edit('bond', () => { d.addBond([...d.atoms.keys()][0], d.addAtom(-14, 0, 6).id); });
      expect((await read(d)).smiles, text).toMatch(/\[C\](?:\(C\)=O|\(=O\))/);
    }
  });
});

describe('an oxide\'s arrow from a letter of a label, in a Chem4Word structure', () => {
  it('starts from that letter when it is opened again', async () => {
    // (the N the arrow starts from, by its place in the label: an amine oxide each)
    for (const [text, z, at] of [['OCH2NMe2', 8, 4], ['NHCH2NMe2', 7, 5], ['CH2N(Me)CH2NMe2', 6, 3]] as const) {
      const d = new Doc();
      d.edit('oxide', () => { const a = d.addAtom(0, 0, z, { label: text }).id; d.addBond(a, d.addAtom(14, 0, 8).id, 1, 'dative', { beginAttach: at }); d.addBond(d.addAtom(-14, 0, 6).id, a); });
      const want = await read(d);
      expect(want.smiles, text).toMatch(/\[N\+\]/);
      expect(await read(cml(d)), text).toEqual(want);
    }
  });
});

describe('a ferrocene with both rings drawn as lines, in a Chem4Word structure', () => {
  it('has the charges of its rings and its iron, and leaves another ion\'s charge alone', async () => {
    const d = lone('MnO4⁻', 25);
    d.edit('ferrocene', () => {
      const ring = (y: number) => { const ids = Array.from({ length: 5 }, (_, i) => d.addAtom(200 + 14 * Math.cos(2 * Math.PI * i / 5), y + 14 * Math.sin(2 * Math.PI * i / 5), 6).id); ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % 5], 1.5, 'solid', { circle: true })); return ids; };
      const [p, q] = [ring(100), ring(200)], fe = d.addAtom(200, 150, 26).id;
      bondHapto(d, fe, p);
      bondHapto(d, fe, q);
    });
    d.edit('Split', () => { for (const b of [...d.bonds.values()]) if (haptoEnd(d, b)) splitHapto(d, b.id); });
    const atoms = [...new DOMParser().parseFromString(writeCml(d.contents(), 'x'), 'application/xml').getElementsByTagNameNS('*', 'atom')];
    // (iron(II) and two cyclopentadienides, C5H5⁻: N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., ch. 25)
    expect(atoms.map((a) => +(a.getAttribute('formalCharge') ?? 0)).filter((q) => q).sort()).toEqual([-1, -1, 2]);
    expect(atoms.reduce((t, a) => t + +(a.getAttribute('hydrogenCount') ?? 0), 0)).toBe(10);
    expect((await read(cml(d))).formula).toBe((await read(d)).formula);
  });
});

describe('the bond lengths of a damaged file', () => {
  it('leave out only bonds longer than any program draws', () => {
    expect(far.soundLengths([0.1, 150, 151, 152])).toEqual([0.1, 150, 151, 152]);
    expect(far.soundLengths([0.05, 0.05, 1e20])).toEqual([0.05, 0.05]);
    expect(far.soundLengths([1.5, 1e20, 1e20])).toEqual([1.5]);
    expect(far.soundLengths([0.05, 1500, 1500])).toEqual([0.05, 1500, 1500]);
  });
});

describe('a pasted reaction that Clean Up Reaction would put inside repeat brackets', () => {
  it('says that it was not tidied', () => {
    expect(pastedReactionNote([], false, true)).toMatch(/repeat brackets/);
    expect(pastedReactionNote([], true, true)).toMatch(/Lock Structures/);
    expect(pastedReactionNote([], false)).toBeNull();
  });
});
