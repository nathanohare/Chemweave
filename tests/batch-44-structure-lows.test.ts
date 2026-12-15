// @vitest-environment jsdom
//
// Coordinators batch #1230 (structure chemistry, low): a ring carbon whose charge is typed in its
// label, a salt's label kept from the ion it took in, and the command line's typed ions with drawn
// ions that sum to none. Drawings are made up here in code.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { kekuleDoubles, systemKekule } from '../src/chem/aromatic';
import { withSalts } from '../src/library/structures';
import { structures } from '../src/cli/ops';
import { textRuns } from '../src/chem/arrow-text';
import { atomWarnings } from '../src/chem/warnings';

describe('Kekulé structure: a ring carbon whose minus is typed in its label', () => {
  it('gives cyclopentadienide with one carbon labeled "CH-" its two double bonds', () => {
    // C5H5−: five ring carbons, one of them the carbanion with no double bond, so two C=C (IUPAC
    // Gold Book, "Kekulé structure": four carbons paired off by two double bonds)
    const doc = new Doc();
    const todo = new Set<number>();
    doc.bulk(() => {
      const r = 14;
      const ids = Array.from({ length: 5 }, (_, i) => doc.addAtom(r * Math.cos((2 * Math.PI * i) / 5), r * Math.sin((2 * Math.PI * i) / 5)).id);
      doc.updateAtom(ids[0], { label: 'CH-' });
      for (let i = 0; i < 5; i++) todo.add(doc.addBond(ids[i], ids[(i + 1) % 5], 1.5).id);
    });
    expect(kekuleDoubles(doc, todo)?.size).toBe(2);
  });

  it('gives pentalenide with one minus on an atom and one typed as "CH-" its three double bonds', () => {
    // C8H6²−, two fused five-membered rings with a carbanion in each: six carbons paired off by
    // three double bonds (IUPAC Gold Book, "Kekulé structure")
    const doc = new Doc();
    const todo = new Set<number>();
    const ids: number[] = [];
    doc.bulk(() => {
      // fusion carbons 0 (top) and 1 (bottom); ring A to the left (2, 3, 4), ring B to the right (5, 6, 7);
      // the charges on 2 and 5, next to the same fusion carbon, as in one of its Kekulé structures
      for (const [x, y] of [[0, -7], [0, 7], [-13, 11], [-21, 0], [-13, -11], [13, 11], [21, 0], [13, -11]]) ids.push(doc.addAtom(x, y).id);
      doc.updateAtom(ids[2], { charge: -1 });
      doc.updateAtom(ids[5], { label: 'CH-' });
      for (const [p, q] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [1, 5], [5, 6], [6, 7], [7, 0]]) todo.add(doc.addBond(ids[p], ids[q], 1.5).id);
    });
    const sys = systemKekule(doc, todo, ids);
    expect(sys?.doubles.size).toBe(3);
    // (neither carbanion takes a double bond)
    for (const bid of sys?.doubles ?? []) { const b = doc.bonds.get(bid)!; expect([b.a1, b.a2]).not.toContain(ids[2]); expect([b.a1, b.a2]).not.toContain(ids[5]); }
  });
});

describe('library structures: a salt keeps the label of the ion it took in', () => {
  it('gives sodium chloride the anion\'s compound number when the cation has none', () => {
    const doc = new Doc();
    let na = 0, cl = 0;
    doc.edit('draw', () => {
      na = doc.addAtom(0, 0, 11, { charge: 1, grp: 1 }).id;
      cl = doc.addAtom(30, 0, 17, { charge: -1, grp: 1 }).id;
    });
    const [salt, ...rest] = withSalts(doc, [{ atoms: [na] }, { atoms: [cl], label: '2' }] as { atoms: number[]; label?: string }[]);
    expect(rest).toHaveLength(0);
    expect(salt.atoms.sort()).toEqual([na, cl].sort());
    expect(salt.label).toBe('2');
  });
});

describe('the command line: typed ions grouped with drawn ions that sum to none', () => {
  it('counts the typed ions too, as the Analysis panel does', async () => {
    // tetramethylammonium and bromide drawn, "K+" and "Cl−" typed, all one group: the formula adds
    // C4H12N+ (tetramethylammonium, PubChem CID 6380), Br−, K+ and Cl−, C4H12BrClKN
    const doc = new Doc();
    doc.edit('draw', () => {
      const n = doc.addAtom(100, 100, 7, { charge: 1, grp: 1 });
      for (const [dx, dy] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) doc.addBond(n.id, doc.addAtom(100 + dx, 100 + dy, 6, { grp: 1 }).id);
      doc.addAtom(60, 100, 35, { charge: -1, grp: 1 });
      doc.addCaption({ x: 140, y: 100, runs: textRuns('K+'), justify: 'left', grp: 1 });
      doc.addCaption({ x: 160, y: 100, runs: textRuns('Cl−'), justify: 'left', grp: 1 });
    });
    const got = await structures(doc);
    expect(got.map((s) => s.formula)).toEqual(['C4H12BrClKN']);
  });
});

describe('valence warnings: the charged carbon of cyclopentadienide labeled CH', () => {
  it('gives no "4 bonds (max 3)" warning, as for the same carbon unlabeled', () => {
    // C5H5−: the carbanion has two ring bonds and one H, three in all (IUPAC Gold Book, "carbanion")
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('draw', () => {
      for (let i = 0; i < 5; i++) ids.push(doc.addAtom(14 * Math.cos((2 * Math.PI * i) / 5), 14 * Math.sin((2 * Math.PI * i) / 5)).id);
      for (let i = 0; i < 5; i++) doc.addBond(ids[i], ids[(i + 1) % 5], 1.5);
      doc.updateAtom(ids[0], { charge: -1 });
    });
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!)).toEqual([]);
    doc.edit('label', () => doc.updateAtom(ids[0], { label: 'CH' }));
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!)).toEqual([]);
  });
});
