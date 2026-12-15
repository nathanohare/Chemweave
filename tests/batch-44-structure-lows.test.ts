// @vitest-environment jsdom
//
// Coordinators batch #1230 (structure chemistry, low): a salt's label kept from the ion it took in,
// the command line's typed ions with drawn ions that sum to none, and the valence warning on a
// charged cyclopentadienide carbon labeled CH. Drawings are made up here in code.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { withSalts } from '../src/library/structures';
import { structures } from '../src/cli/ops';
import { textRuns } from '../src/chem/arrow-text';
import { atomWarnings } from '../src/chem/warnings';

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
    // C4H12N+ (tetramethylammonium, N(CH3)4+), Br−, K+ and Cl−, C4H12BrClKN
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

  it('gives no typed ion to a neutral structure with charges in it, nitromethane drawn CH3-N+(=O)-O-', async () => {
    // nitromethane CH3NO2 (PubChem CID 6375) drawn first, then tetramethylammonium, N(CH3)4+, with
    // "Cl−" typed, all one group: the chloride goes with the cation, C4H12N+ + Cl− = C4H12ClN
    const doc = new Doc();
    doc.edit('draw', () => {
      const c = doc.addAtom(0, 100), n = doc.addAtom(14, 100, 7, { charge: 1, grp: 1 });
      doc.updateAtom(c.id, { grp: 1 });
      doc.addBond(c.id, n.id); doc.addBond(n.id, doc.addAtom(21, 88, 8, { grp: 1 }).id, 2); doc.addBond(n.id, doc.addAtom(21, 112, 8, { charge: -1, grp: 1 }).id);
      const m = doc.addAtom(100, 100, 7, { charge: 1, grp: 1 });
      for (const [dx, dy] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) doc.addBond(m.id, doc.addAtom(100 + dx, 100 + dy, 6, { grp: 1 }).id);
      doc.addCaption({ x: 140, y: 100, runs: textRuns('Cl−'), justify: 'left', grp: 1 });
    });
    expect((await structures(doc)).map((s) => s.formula).sort()).toEqual(['C4H12ClN', 'CH3NO2']);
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
    // (and with the minus typed in the label, CH-, the atom itself uncharged)
    doc.edit('label', () => doc.updateAtom(ids[0], { label: 'CH-', charge: 0 }));
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!)).toEqual([]);
  });
});
