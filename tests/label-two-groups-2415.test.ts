// A label with two different groups on its atom, CMe(OH), between two bonds with a wedge from it: the text doesn't say which group is on which side.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { expandInPlace, inPlaceSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { molExportNotes, molNoteSentences, writeMolFile } from '../src/io/chem-formats';
import { Doc, type BondDisplay } from '../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc, files = false): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const molfileOf = (text: string): string => { const m = RDKit.get_mol(text); try { m.set_new_coords(); return m.get_molblock(); } finally { m.delete(); } };

/** O–C–label–C–N in a zigzag turned by `deg`, with a wedge or hash from the label to one side. */
function chain(label: string, deg = 0, second = false, display: BondDisplay = 'wedge'): { doc: Doc; id: number } {
  const doc = new Doc(), t = (deg * Math.PI) / 180;
  const at = (x: number, y: number, z = 6, more = {}) => doc.addAtom(x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), z, more).id;
  const id = doc.edit('Draw', () => {
    const a = at(0, 0, 6, { label }), l = at(-17, 10), r = at(17, 10);
    doc.addBond(l, at(-34, 0, 8)); doc.addBond(r, at(34, 0, 7));
    doc.addBond(a, l, 1, second ? 'solid' : display); doc.addBond(a, r, 1, second ? display : 'solid');
    return a;
  });
  return { doc, id };
}
const each = (fn: (deg: number, second: boolean, display: BondDisplay) => void) => { for (const deg of [0, 40, 115, 200, 290]) for (const second of [false, true]) for (const display of ['wedge', 'hashWedge'] as const) fn(deg, second, display); };
const expand = ({ doc, id }: { doc: Doc; id: number }) => doc.edit('Expand Label', () => { expandInPlace(doc, id, molfileOf(inPlaceSmiles(doc, doc.atoms.get(id)!)!)); });

describe('a label with two groups on its atom, between two bonds', () => {
  it('Expand Label makes up no R or S', () => {
    for (const label of ['CMe(OH)', 'C(OH)Me', 'CMeEt', 'P(O)Ph']) each((deg, second, display) => {
      const one = chain(label, deg, second, display), before = smiles(one.doc);
      expand(one);
      expect(one.doc.atoms.get(one.id)!.label).toBeNull();
      expect([before, smiles(one.doc)], `${label} ${deg} ${second} ${display}`).toEqual([before.replace(/@/g, ''), before]);
      one.doc.undo();
      expect([...one.doc.bonds.values()].some((b) => b.display === display)).toBe(true);
    });
  });
  it('a file has a plain bond for its wedge, and says so', () => {
    for (const label of ['CMe(OH)', 'P(O)Ph']) each((deg, second, display) => {
      const { doc } = chain(label, deg, second, display);
      expect(smiles(doc, true), `${label} ${deg}`).not.toMatch(/@/);
    });
    const { doc } = chain('CMe(OH)'), ex = toMolfile(doc, doc.atoms.keys(), '', { files: true });
    expect(ex.wedgesUnsaid).toBe(1);
    expect(molExportNotes(ex)).toEqual(['a wedge from a label with two groups, such as CMe(OH), written as a plain bond (the label does not say which side each group is on)']);
    expect(molNoteSentences([ex])).toEqual(['A wedge from a label with two groups, such as CMe(OH), was written as a plain bond, since the label does not say which side each group is on.']);
    expect(writeMolFile(doc).notes).toEqual(molExportNotes(ex));
  });
  it('Check Structure says that its wedge shows no R or S', () => {
    const says = (label: string, display: BondDisplay = 'wedge') => { const { doc, id } = chain(label, 0, false, display); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
    for (const label of ['CMe(OH)', 'P(O)Ph']) { expect(says(label), label).toMatch(/shows no R or S/); expect(says(label, 'solid'), label).toBe(''); }
    // (one group, two alike, or a group with a bond at each end say the same as before)
    for (const label of ['CHMe', 'CMe2', 'SiMe2', 'CMe(OH)CH2']) expect(says(label), label).toBe('');
  });
  it('a wedge to a label with one group, or two alike, stays as it is drawn', () => {
    for (const label of ['CHMe', 'CMe2']) { const { doc } = chain(label); expect(toMolfile(doc, doc.atoms.keys(), '', { files: true }).wedgesUnsaid, label).toBeUndefined(); }
    expect(smiles(chain('CHMe').doc, true)).toMatch(/@/);
    const two = chain('CMe2');
    expand(two);
    expect([...two.doc.bonds.values()].some((b) => b.display === 'wedge')).toBe(true);
  });
});
