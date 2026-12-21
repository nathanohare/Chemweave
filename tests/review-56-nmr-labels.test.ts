// V02-03: a label typed hydrogen first (HC, H2C) gives its atom the element H, so Expand Label and Save took a radical or a
// carbon-13 set on the carbon for the hydrogen's and dropped it. Carbon-13: IUPAC, Isotopic compositions of the elements;
// hydrogen's isotopes are ¹H, ²H and ³H (IUPAC Red Book 2005, IR-3.3.2). A doublet radical is M  RAD 2 and a mass M  ISO in a
// molfile (Dassault Systèmes, CTfile Formats, "Properties block").
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { expandWithMolblock, labelSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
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

  it('still warns about a mass its heavy atom has no isotope of', () => {
    const { doc, x } = labeled('HC', { isotope: 40 });
    expect(atomWarnings(doc, doc.atoms.get(x)!).join(' ')).toMatch(/There is no isotope 40C/);
  });
});
