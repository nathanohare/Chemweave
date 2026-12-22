// The command line's and MCP server's facts of a salt grouped with its counterions (batch 1411):
// they go to its largest structure, whichever ion comes first in the file. Drawings are built here.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { factIndexOfSets } from '../src/cli/ops';
import { structureSets } from '../src/cli/figure-kind';

/** Ions, each a list of [element, charge] in one chain, grouped as one salt in the order given. */
function salt(...ions: [number, number][][]): Doc {
  const doc = new Doc();
  doc.bulk(() => ions.forEach((ion, k) => {
    let before = 0;
    ion.forEach(([z, charge], i) => {
      const a = doc.addAtom(k * 100 + i * 14, i % 2 ? 8 : 0, z, { charge });
      doc.updateAtom(a.id, { grp: 1 });
      if (before) doc.addBond(before, a.id);
      before = a.id;
    });
  }));
  return doc;
}
/** The element of the first atom of the structure given the salt's facts. */
const holder = (doc: Doc) => {
  const sets = structureSets(doc), at = factIndexOfSets(doc, sets);
  expect(at.filter((k) => k !== -1)).toEqual([0]);
  return doc.atoms.get([...sets[at.indexOf(0)]][0])!.z;
};

describe('the facts of a salt grouped with its counterion', () => {
  // (no source needed: which row the facts are listed on)
  const ethylammonium: [number, number][] = [[7, 1], [6, 0], [6, 0]], chloride: [number, number][] = [[17, -1]], sodium: [number, number][] = [[11, 1]];
  it('are the larger ion\'s, with the counterion first or last in the file', () => {
    expect(holder(salt(chloride, ethylammonium))).toBe(7);
    expect(holder(salt(ethylammonium, chloride))).toBe(7);
  });
  it('are the cation\'s when both ions are the same size', () => {
    expect(holder(salt(chloride, sodium))).toBe(11);
    expect(holder(salt(sodium, chloride))).toBe(11);
  });
  it('are the heavier cation\'s of a mixed salt, whichever is first', () => {
    const potassium: [number, number][] = [[19, 1]], oxide: [number, number][] = [[8, -2]];
    for (const ions of [[sodium, potassium, oxide], [potassium, sodium, oxide], [oxide, sodium, potassium]]) expect(holder(salt(...ions))).toBe(19);
  });
  it('are a larger anion\'s, not its sodium\'s', () => {
    const acetateLike: [number, number][] = [[8, -1], [6, 0], [6, 0]];
    expect(holder(salt(sodium, acetateLike))).toBe(8);
  });
});
