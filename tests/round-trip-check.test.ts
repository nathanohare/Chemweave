// @vitest-environment jsdom
// Developer ▸ Round-Trip Check: what it calls lost, added, changed or filled in when a drawing is
// compared with the same drawing read back from a file. The drawings are built here; the file is
// one this program writes (CDXML), so the test needs no outside file.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { compareDrawings, compareTrees, differencesText } from '../src/io/round-trip-check';

/** Ethanol-like: C–C–O, with the O charged. */
function small(): Doc {
  const d = new Doc();
  d.bulk(() => {
    const a = d.addAtom(100, 100), b = d.addAtom(114, 108), o = d.addAtom(128, 100, 8, { charge: -1 });
    d.addBond(a.id, b.id); d.addBond(b.id, o.id);
  });
  return d;
}
const copy = (d: Doc): Doc => readCdxml(writeCdxml(d, { name: 'x.cdxml' })).doc;
const real = (d: ReturnType<typeof compareDrawings>) => d.filter((x) => x.kind !== 'filled' && x.what !== 'Drawing style');

describe('compareDrawings', () => {
  it('finds nothing lost or changed in atoms and bonds a CDXML file keeps', () => {
    const d = small();
    expect(real(compareDrawings(d, copy(d))).filter((x) => x.field !== 'just')).toEqual([]);
  });

  it('names a lost atom and its bond, a changed charge and an added atom', () => {
    const d = small();
    const b = copy(d);
    const o = [...b.atoms.values()].find((t) => t.z === 8)!;
    const c1 = [...b.atoms.values()].find((t) => t.x < 105)!;
    b.bulk(() => { b.updateAtom(o.id, { charge: 0 }); b.removeAtom(c1.id); b.addAtom(300, 300, 7); });
    const diffs = compareDrawings(d, b);
    expect(diffs).toContainEqual(expect.objectContaining({ what: expect.stringMatching(/^Atom \d+ \(O\)$/), kind: 'changed', field: 'charge', before: '-1', after: '0' }));
    expect(diffs.filter((x) => x.kind === 'lost').map((x) => x.what)).toEqual([expect.stringMatching(/^Atom \d+ \(C\)$/), expect.stringMatching(/^Bond \d+/)]);
    expect(diffs).toContainEqual(expect.objectContaining({ what: expect.stringMatching(/^Atom \d+ \(N\) at 300, 300$/), kind: 'added' }));
  });

  it('matches groups by who shares them, not by their numbers', () => {
    const d = small();
    const b = copy(d);
    d.bulk(() => { for (const t of d.atoms.values()) d.updateAtom(t.id, { grp: 4 }); });
    b.bulk(() => { for (const t of b.atoms.values()) b.updateAtom(t.id, { grp: 9 }); });
    expect(compareDrawings(d, b).filter((x) => x.field === 'grp')).toEqual([]);
    // split in two: that is a difference
    const first = [...b.atoms.values()][0];
    b.bulk(() => b.updateAtom(first.id, { grp: 10 }));
    expect(compareDrawings(d, b).filter((x) => x.field === 'grp').length).toBeGreaterThan(0);
  });

  it('takes a bond read back from its other end as the same bond, unless it is a wedge', () => {
    const d = new Doc();
    const b = new Doc();
    for (const doc of [d, b]) doc.bulk(() => { doc.addAtom(0, 0); doc.addAtom(14, 0); });
    const [p, q] = [...d.atoms.keys()], [r, s] = [...b.atoms.keys()];
    d.bulk(() => d.addBond(p, q, 1)); b.bulk(() => b.addBond(s, r, 1));
    expect(compareDrawings(d, b).filter((x) => x.kind !== 'filled')).toEqual([]);
    d.bulk(() => d.updateBond([...d.bonds.keys()][0], { display: 'wedge' })); b.bulk(() => b.updateBond([...b.bonds.keys()][0], { display: 'wedge' }));
    expect(compareDrawings(d, b)).toContainEqual(expect.objectContaining({ field: 'direction' }));
  });

  it('lists values the file filled in apart from the real differences', () => {
    const d = new Doc(), b = new Doc();
    d.bulk(() => d.addAtom(0, 0));
    b.bulk(() => b.addAtom(0, 0, 6, { s: 1 }));
    const diffs = compareDrawings(d, b);
    expect(diffs).toEqual([{ what: 'Atom 1 (C)', kind: 'filled', field: 's', before: '(not set)', after: '1' }]);
    expect(differencesText(diffs, 'Head')).toBe('Head\n\nNot set in the open document, given a value by the file (usually the default written out): 1\n- Atom 1 (C): s (not set) → 1');
  });
});

describe('compareTrees', () => {
  it('names a changed cell by its path, leaving out the fields asked', () => {
    const a = { sheets: [{ name: 'S', cells: new Map([['A1', { v: 2 }]]), uid: 1 }] };
    const b = { sheets: [{ name: 'S', cells: new Map([['A1', { v: 3 }]]), uid: 7 }] };
    expect(compareTrees(a, b, 'Sheets', new Set(['uid']))).toEqual([{ what: 'Sheets', kind: 'changed', field: 'sheets[0].cells.A1.v', before: '2', after: '3' }]);
  });
});
