// @vitest-environment jsdom
//
// Ions by what is written: an isotope's with more than one charge (coordinators #2744), nickel's with its charge from the Charge tool
// (#2741), and a person's own abbreviation of a formyl on a metal (#2738).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { labelSmiles } from '../src/chem/expand';
import { addFileNicknames, addNicknames, removeNickname } from '../src/chem/labels';
import { smilesMolfile, toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Editor } from '../src/editor/editor';
import { Doc, isMetalAtom } from '../src/model';
import { Renderer } from '../src/render/renderer';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const editorOf = (doc: Doc): Editor => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  return new Editor(doc, new Renderer(scene, overlay), host);
};
/** An atom with this typed as its label, and what it is. */
const typed = (text: string) => {
  const doc = new Doc(), ed = editorOf(doc), id = doc.edit('Label', () => { const a = doc.addAtom(0, 0, 6).id; ed.applyLabel(a, text); return a; });
  const a = doc.atoms.get(id)!;
  return { a, charge: Number(/M {2}CHG +1 +1 +(-?\d+)/.exec(toMolfile(doc, [id]).molblock)?.[1] ?? 0) };
};

describe('an ion typed with its mass number and more than one charge', () => {
  it('is that element, not the group its letters are', () => {
    // (actinium 89, praseodymium 59, nitrogen 7, argon 18, calcium 20 and iron 26: IUPAC Periodic Table of the Elements)
    for (const [text, z, mass, charge] of [
      ['²²⁵Ac³⁺', 89, 225, 3], ['¹⁴¹Pr³⁺', 59, 141, 3], ['¹⁵N³⁻', 7, 15, -3], ['⁴⁰Ar²⁺', 18, 40, 2],
      ['²²⁵Ac3+', 89, 225, 3], ['¹⁴¹Pr3+', 59, 141, 3], ['⁴⁰Ca2+', 20, 40, 2], ['⁵⁷Fe3+', 26, 57, 3],
    ] as const) {
      const got = typed(text);
      expect([got.a.z, got.a.isotope, got.charge, got.a.label], text).toEqual([z, mass, charge, null]);
    }
  });

  it('is not looked for in a count of hydrogens before the sign', () => {
    // (ammonium and a methyl cation, labeled: nitrogen 7 and carbon 6, IUPAC Periodic Table of the Elements)
    for (const [text, z, mass, label] of [['¹⁵NH4+', 7, 15, 'NH4+'], ['¹³CH3+', 6, 13, 'CH3+'], ['¹³CD3+', 6, 13, 'CD3+'], ['¹⁵ND4+', 7, 15, 'ND4+']] as const) {
      expect([typed(text).a, typed(text).charge], text).toMatchObject([{ z, isotope: mass, label }, 1]);
    }
  });

  it('is left as typed where the text may be of more than one atom, or the element has no such mass', () => {
    // (¹⁵N3- may be azide, ¹⁸O2+ dioxygen’s; no actinium has a mass of 13)
    for (const text of ['¹⁵N3-', '¹⁸O2+', '¹³Ac³⁺', '¹³CH22+']) expect(typed(text).a, text).toMatchObject({ label: text, isotope: 0 });
  });
});

describe('nickel’s ion with its − from the Charge tool', () => {
  const drawn = (label: string, charge: number) => { const doc = new Doc(), id = doc.edit('Label', () => doc.addAtom(0, 0, 6, { label, charge }).id); return { doc, id }; };
  /** Its atoms and bonds as the engine is given them, the first atom's element, and its charge. */
  const file = (label: string, charge: number) => {
    const { doc, id } = drawn(label, charge), lines = smilesMolfile(doc, [id]).molblock.split('\n');
    return { atoms: lines.filter((l) => /^ .{29} [A-Z]/.test(l)).map((l) => l.slice(31, 34).trim()).sort().join(), charge: lines.filter((l) => l.startsWith('M  CHG')).join(), metal: isMetalAtom(doc.atoms.get(id)), warnings: atomWarnings(doc, doc.atoms.get(id)!), electrons: countElectrons(doc, id).map((m) => [m.metal, m.charge]) };
  };
  it('is read as with the − typed', () => {
    for (const label of ['[NiBu2Me]', '[NiPr2Cl]', '[NiBu2Ph]', 'NiBu2Me']) {
      const beside = file(label, -1), inText = file(`${label}-`, 0);
      expect(inText.atoms, label).toMatch(/Ni/);
      expect(beside, label).toEqual(inText);
    }
  });
  it('is an amine without it', () => {
    for (const label of ['[NiBu2Me]', 'NiPr2Et']) expect(file(label, 0), label).toMatchObject({ metal: false, atoms: expect.not.stringMatching(/Ni/) });
  });
});

describe('a person’s own abbreviation of a formyl on a metal', () => {
  afterEach(() => { removeNickname('PdX'); });
  it('keeps the hydrogen that its SMILES gives the carbon, typed as contracted', () => {
    for (const smiles of ['[Pd]C=O', '[Pd]C=NC']) {
      addNicknames({ PdX: smiles });
      const read = [{ label: 'PdX' }, { label: 'PdX', group: smiles }].map((look) => {
        const doc = new Doc(), id = doc.edit('Draw', () => { const c = doc.addAtom(-20, 0, 6).id, a = doc.addAtom(0, 0, 6, look).id; doc.addBond(c, a); return a; });
        expect(labelSmiles(doc.atoms.get(id)!, 1), smiles).not.toContain('-]');
        return toMolfile(doc, doc.atoms.keys()).molblock;
      });
      expect(read[0], smiles).not.toContain('M  CHG');
      expect(read[0], smiles).toBe(read[1]);
    }
    // (and one that an opened file brings)
    removeNickname('PdX');
    addFileNicknames({ PdX: '[Pd]C=O' });
    const fromFile = new Doc();
    fromFile.edit('Draw', () => { fromFile.addBond(fromFile.addAtom(-20, 0, 6).id, fromFile.addAtom(0, 0, 6, { label: 'PdX' }).id); });
    expect(toMolfile(fromFile, fromFile.atoms.keys()).molblock).not.toContain('M  CHG');
    // (a carbon with no hydrogen left is still carbon monoxide's)
    addNicknames({ PdX: '[Pd]=C=O' });
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(-20, 0, 6).id, doc.addAtom(0, 0, 6, { label: 'PdX' }).id); });
    expect(toMolfile(doc, doc.atoms.keys()).molblock).toContain('M  CHG');
  });
});
