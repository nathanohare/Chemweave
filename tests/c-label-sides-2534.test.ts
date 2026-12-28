// A label's groups that differ only by a stereo mark that tells nothing, and what Check Structure says of groups that share a charge (coordinators issue 2534).
import { describe, expect, it } from 'vitest';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

/** O–C–label–C–N, or O–C–label, with a wedge from the label. */
function drawn(label: string, more: object = {}, bonds = 2): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, ...more }).id, l = doc.addAtom(-17, 10).id;
    doc.addBond(l, doc.addAtom(-34, 0, 8).id); doc.addBond(a, l, 1, 'wedge');
    if (bonds > 1) { const r = doc.addAtom(17, 10).id; doc.addBond(r, doc.addAtom(34, 0, 7).id); doc.addBond(a, r, 1); }
    return a;
  });
  return { doc, id };
}
const says = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).filter((x) => x.includes('wedge')).join(' ');
/** Whether the groups of a contracted CX2 are taken as different. */
const differ = (group: string): boolean => { const x = drawn('CX2'); x.doc.edit('Group', () => x.doc.updateAtom(x.id, { group })); return says(x) !== ''; };

describe('wedges from a label whose groups have marks that tell nothing', () => {
  it('leave out the mark round one that is left out', () => {
    // (a carbon with two alike groups is no stereocenter: IUPAC Blue Book 2013, P-91.2.1.1; marks as in the OpenSMILES specification, 3.9)
    for (const group of ['C([C@H]([C@H](C)C)C(C)C)C(C(C)C)C(C)C', 'C([C@H]([C@H]([C@H](C)C)C(C)C)C(C(C)C)C(C)C)C(C(C(C)C)C(C)C)C(C(C)C)C(C)C']) expect(differ(group), group).toBe(false);
    // (a real center is still told, beside a mark that tells nothing too)
    expect(differ('C([C@H]([C@H](C)C)CC)[C@@H](C(C)C)CC')).toBe(true);
    expect(differ('C([C@H](C(C)C)CC)[C@H](C(C)C)CC')).toBe(false);
  });
});

describe('Check Structure on groups that share a charge', () => {
  it('says that two of them are alike, not all, where there is a third', () => {
    // (the two O of a phosphinate share its charge: IUPAC Gold Book, "delocalization")
    const said = says(drawn('PMeO2', { charge: -1 }, 1));
    expect(said).toMatch(/^Two groups on this label's atom are alike, since they share its charge/);
  });
});
