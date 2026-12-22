// V02-03: a label typed hydrogen first (HC, H2C) gives its atom the element H, so Expand Label and Save took a radical or a
// carbon-13 set on the carbon for the hydrogen's and dropped it. Carbon-13: IUPAC, Isotopic compositions of the elements;
// hydrogen's isotopes are ¹H, ²H and ³H (IUPAC Red Book 2005, IR-3.3.2). A doublet radical is M  RAD 2 and a mass M  ISO in a
// molfile (Dassault Systèmes, CTfile Formats, "Properties block").
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { expandWithMolblock, labelSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { labelSpec } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const layout = (smi: string) => { const m = RDKit.get_mol(smi); m.set_new_coords(true); try { return m.get_molblock(); } finally { m.delete(); } };

/** A label on the end of a bond or between two carbons, as the label box leaves it: element H for a label that starts with H. */
function labeled(label: string, extra: Record<string, unknown>, bonds = 2) {
  const doc = new Doc();
  const x = doc.edit('a', () => {
    const cs = [doc.addAtom(-30, 0), ...(bonds > 1 ? [doc.addAtom(30, 0)] : [])], x = doc.addAtom(0, 20, 1, { label, ...extra });
    for (const c of cs) doc.addBond(c.id, x.id);
    return x.id;
  });
  return { doc, x };
}
const saved = (doc: Doc) => toMolfile(doc, doc.atoms.keys()).molblock;
/** Expand Label on a label with one bond: the atom drawn of element `z`. */
const expand = (doc: Doc, x: number, z: number) => {
  const ids = doc.edit('Expand', () => expandWithMolblock(doc, x, layout(`*${labelSmiles(doc.atoms.get(x)!, 1)!}`)));
  return ids.map((id) => doc.atoms.get(id)!).find((a) => a.z === z)!;
};

describe('a label typed hydrogen first keeps its heavy atom\'s own marks', () => {
  it('HC with a radical: in the saved file and drawn out, undone in one step', () => {
    expect(saved(labeled('HC', { radical: 'doublet' }).doc)).toMatch(/^M {2}RAD {2}1 {3}3 {3}2$/m);
    const { doc, x } = labeled('HC', { radical: 'doublet' }, 1);
    expect(saved(doc)).toMatch(/^M {2}RAD {2}1 {3}2 {3}2$/m);
    expect(expand(doc, x, 6)).toMatchObject({ label: null, radical: 'doublet' });
    doc.undo();
    expect(doc.atoms.size).toBe(2);
    expect(doc.atoms.get(x)).toMatchObject({ z: 1, label: 'HC', radical: 'doublet' });
  });

  it('H2C and HC with a carbon-13, which is no warning', () => {
    for (const label of ['H2C', 'HC']) {
      const { doc, x } = labeled(label, { isotope: 13 });
      expect(atomWarnings(doc, doc.atoms.get(x)!).join(' ')).not.toMatch(/no isotope/);
      expect(saved(doc)).toMatch(/^M {2}ISO {2}1 {3}3 {2}13$/m);
      const one = labeled(label, { isotope: 13 }, 1);
      expect([label, expand(one.doc, one.x, 6).isotope]).toEqual([label, 13]);
    }
  });

  it('HN with a nitrogen-15, but not with a deuterium or tritium: that mass is a hydrogen\'s', () => {
    expect(saved(labeled('HN', { isotope: 15 }).doc)).toMatch(/^M {2}ISO {2}1 {3}3 {2}15$/m);
    const n = labeled('HN', { isotope: 15 }, 1);
    expect(expand(n.doc, n.x, 7).isotope).toBe(15);
    for (const isotope of [2, 3]) {
      const d = labeled('HN', { isotope }, 1);
      expect(saved(d.doc)).not.toMatch(/^M {2}ISO/m);
      expect(expand(d.doc, d.x, 7).isotope ?? 0).toBe(0);
    }
  });

  it('HCO and HOCH2: the atom the label is joined through', () => {
    // (HCO and HOCH2 join by their C, H3CO by its O)
    for (const [label, isotope, z] of [['HCO', 13, 6], ['HOCH2', 13, 6], ['H3CO', 18, 8]] as const) {
      const { doc, x } = labeled(label, { isotope }, 1);
      expect([label, atomWarnings(doc, doc.atoms.get(x)!).join(' ')]).not.toEqual([label, expect.stringMatching(/no isotope/)]);
      expect([label, saved(doc).split('\n').filter((l) => l.startsWith('M  ISO'))]).toEqual([label, [`M  ISO  1   2  ${isotope}`]]);
      expect([label, expand(doc, x, z).isotope]).toEqual([label, isotope]);
    }
    for (const [label, z] of [['HCO', 6], ['HOCH2', 6], ['H3CO', 8]] as const) {
      const { doc, x } = labeled(label, { radical: 'doublet' }, 1);
      expect([label, saved(doc)]).toEqual([label, expect.stringMatching(/^M {2}RAD {2}1 {3}2 {3}2$/m)]);
      expect([label, expand(doc, x, z).radical]).toEqual([label, 'doublet']);
    }
  });

  it('H3CCO: drawn beside the carbon the saved file has it on, the one the label is joined through', () => {
    // (acetyl, –C(=O)CH3: joined through its C=O. The drawn label's tokens: H, C, C, O)
    for (const [label, z, at] of [['H3CCO', 1, 2], ['H3C', 1, 1]] as const) {
      const spec = labelSpec(z, label, 0, 13, 1, 1)!;
      expect([label, spec.isotope, spec.isoAt]).toEqual([label, 13, at]);
    }
    const { doc, x } = labeled('H3CCO', { isotope: 13 }, 1);
    expect(saved(doc)).toMatch(/^M {2}ISO {2}1 {3}2 {2}13$/m);
    expect(expand(doc, x, 6)).toMatchObject({ isotope: 13 });
  });

  it('nor on one of several atoms written together, H5C2 and H(CH2)2OH', () => {
    for (const label of ['H5C2', 'H(CH2)2OH']) {
      expect([label, saved(labeled(label, { isotope: 13 }, 1).doc)]).toEqual([label, expect.not.stringMatching(/^M {2}ISO/m)]);
      expect([label, labelSpec(1, label, 0, 13, 1, 1)!.isotope]).toEqual([label, undefined]);
    }
  });

  it('but no mass that is another atom\'s, or could be, nor a hydrogen\'s', () => {
    // (carbon-13 on H3CO is not the oxygen's it is joined through; a 14 on H2NCH2 may be carbon-14 or nitrogen-14)
    for (const [label, isotope] of [['H3CO', 13], ['HNO2', 13], ['H2NCH2', 14], ['HOCH2', 18], ['HCO', 2], ['HOCH2', 3]] as const) {
      expect([label, saved(labeled(label, { isotope }, 1).doc)]).toEqual([label, expect.not.stringMatching(/^M {2}ISO/m)]);
    }
    // (HNO2 is read as joined through one of its two O atoms: a radical on it is no one's for certain)
    expect(saved(labeled('HNO2', { radical: 'doublet' }, 1).doc)).not.toMatch(/^M {2}RAD/m);
  });

  it('still warns about a mass its heavy atom has no isotope of', () => {
    const { doc, x } = labeled('HC', { isotope: 40 });
    expect(atomWarnings(doc, doc.atoms.get(x)!).join(' ')).toMatch(/There is no isotope 40C/);
  });
});
