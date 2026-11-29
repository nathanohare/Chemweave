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
const real = (d: ReturnType<typeof compareDrawings>) => d.filter((x) => x.kind !== 'filled');

describe('compareDrawings', () => {
  it('finds nothing lost or changed in a small drawing saved as CDXML and read back', () => {
    const d = small();
    // (a label's automatic direction comes back automatic, not fixed the way it ran when saved)
    expect(real(compareDrawings(d, copy(d)))).toEqual([]);
  });

  it('keeps a label set to run against its own way as set', () => {
    const d = small();
    const o = [...d.atoms.values()].find((t) => t.z === 8)!;
    d.bulk(() => d.updateAtom(o.id, { just: 'left' }));
    const back = [...copy(d).atoms.values()].find((t) => t.z === 8)!;
    expect(back.just).toBe('left');
  });

  it('keeps a label direction set by hand that is the way it runs by itself', () => {
    const d = small();
    const o = [...d.atoms.values()].find((t) => t.z === 8)!;
    // the O at the right end runs right by itself; set to run right by hand, it must stay set
    d.bulk(() => d.updateAtom(o.id, { just: 'right' }));
    const back = copy(d);
    expect([...back.atoms.values()].find((t) => t.z === 8)!.just).toBe('right');
    expect(real(compareDrawings(d, back))).toEqual([]);
  });

  it('reads a one-letter label back automatic, whichever way it ran', () => {
    // an ether O and an F at each end: one letter is written the same both ways round
    const d = new Doc();
    d.bulk(() => {
      const f1 = d.addAtom(86, 100, 9), c = d.addAtom(100, 108), o = d.addAtom(114, 100, 8), c2 = d.addAtom(128, 108), f2 = d.addAtom(142, 100, 9);
      d.addBond(f1.id, c.id); d.addBond(c.id, o.id); d.addBond(o.id, c2.id); d.addBond(c2.id, f2.id);
    });
    const back = copy(d);
    expect([...back.atoms.values()].filter((t) => t.z !== 6).map((t) => t.just ?? 'auto')).toEqual(['auto', 'auto', 'auto']);
  });

  it('keeps a label left on its own after reopening an atom: it saves as an atom again', () => {
    const d = new Doc();
    d.bulk(() => { const c = d.addAtom(86, 108); const a = d.addAtom(100, 100, 6, { label: 'OMe' }); d.addBond(c.id, a.id); });
    const back = copy(d);
    // (the reopened drawing keeps its file's XML: the node is patched, not written afresh)
    back.bulk(() => { for (const id of [...back.bonds.keys()]) back.removeBond(id); });
    const again = copy(back);
    expect(again.captions.size).toBe(0);
    expect([...again.atoms.values()].map((t) => t.label)).toContain('OMe');
  });

  it('reads a lone label (OMe with no bonds) back as an atom, not as text', () => {
    const d = new Doc();
    d.bulk(() => { d.addAtom(100, 100, 6, { label: 'OMe' }); });
    const back = copy(d);
    expect(back.captions.size).toBe(0);
    expect(real(compareDrawings(d, back))).toEqual([]);
  });

  it('reports a drawing style the file lost, and never the style\'s name', () => {
    const d = small(), b = copy(d);
    expect(compareDrawings({ ...d, style: { name: 'Mine', bondLength: 14 } }, { ...b, style: { name: 'From file', bondLength: 14 } })).not.toContainEqual(expect.objectContaining({ what: 'Drawing style' }));
    expect(compareDrawings({ ...d, style: { bondLength: 14 } }, { ...b, style: undefined })).toContainEqual({ what: 'Drawing style', kind: 'lost' });
    // a drawing read with no place for a style (a presentation's slide) has not lost one
    const { style: _none, ...slide } = { ...b, style: undefined };
    expect(compareDrawings({ ...d, style: { bondLength: 14 } }, slide)).not.toContainEqual(expect.objectContaining({ what: 'Drawing style' }));
  });

  it('compares the atoms a caption, a ring or a pin names through the matching, not by number', () => {
    const d = new Doc(), b = new Doc();
    d.bulk(() => { d.addAtom(0, 0); d.addAtom(14, 0); });
    // the file numbers them differently: two atoms first, far away, then the same two
    b.bulk(() => { b.addAtom(500, 500); b.addAtom(600, 600); b.addAtom(0, 0); b.addAtom(14, 0); });
    const [p, q] = [...d.atoms.keys()], [, , r, t] = [...b.atoms.keys()];
    const cap = (doc: Doc, atoms: number[]) => doc.bulk(() => { doc.addCaption({ x: 50, y: 50, runs: [{ text: 'Me' }], attach: { atoms, side: 'below', gap: 4, shift: 0 } }); });
    cap(d, [p, q]); cap(b, [r, t]);
    const diffs = compareDrawings(d, b).filter((x) => x.kind !== 'added' && x.kind !== 'filled');
    expect(diffs).toEqual([]);
    // the caption tied to only one of them: a difference
    const c = [...b.captions.values()][0];
    b.bulk(() => b.updateCaption(c.id, { attach: { atoms: [r], side: 'below', gap: 4, shift: 0 } }));
    expect(compareDrawings(d, b)).toContainEqual(expect.objectContaining({ kind: 'changed', field: 'attach.atoms' }));
  });

  it('lists a group number the file gave an atom that had none as filled, not changed', () => {
    const d = new Doc(), b = new Doc();
    d.bulk(() => d.addAtom(0, 0));
    b.bulk(() => b.addAtom(0, 0, 6, { grp: 1 }));
    expect(compareDrawings(d, b)).toEqual([expect.objectContaining({ kind: 'filled', field: 'grp' })]);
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
  it('takes a value not set and one set to nothing as the same, but not two different nothings', () => {
    expect(compareTrees({ a: false, b: 0, c: '' }, {}, 'X')).toEqual([]);
    expect(compareTrees({}, { a: false, b: 0 }, 'X')).toEqual([]);
    // a cell holding 0 read back empty is a real change
    expect(compareTrees({ v: 0 }, { v: '' }, 'X')).toEqual([{ what: 'X', kind: 'changed', field: 'v', before: '0', after: '""' }]);
  });

  it('lists items one list has past the other\'s end, and says when the list is cut short', () => {
    expect(compareTrees([{ a: 1 }, { a: 2 }], [{ a: 1 }], 'L').map((d) => [d.field, d.before, d.after])).toEqual([['[1]', '{"a":2}', '(not set)']]);
    const many = (n: number) => Array.from({ length: 5 }, (_, i) => ({ v: i + n }));
    const got = compareTrees(many(0), many(10), 'L', new Set(), 3);
    expect(got.length).toBe(4);
    expect(got[3]).toEqual({ what: 'L: 2 more differences not listed (the list stops at 3).', kind: 'note' });
    expect(differencesText(got, 'H')).toMatch(/\n\nNote: L: 2 more differences/);
  });

  it('shows where a long text changed, not only its start', () => {
    const t = 'x'.repeat(200);
    const [d] = compareTrees({ t: `${t}a` }, { t: `${t}b` }, 'Doc');
    expect(d.before).not.toBe(d.after);
    expect(d.before).toMatch(/^"…x+a"$/);
  });

  it('says so when a model is nested too deep to compare', () => {
    let a: Record<string, unknown> = { v: 1 }, b: Record<string, unknown> = { v: 2 };
    for (let i = 0; i < 50; i++) { a = { in: a }; b = { in: b }; }
    expect(compareTrees(a, b, 'Deep')).toContainEqual(expect.objectContaining({ kind: 'note', what: expect.stringMatching(/not compared/) }));
  });

  it('names a changed cell by its path, leaving out the fields asked', () => {
    const a = { sheets: [{ name: 'S', cells: new Map([['A1', { v: 2 }]]), uid: 1 }] };
    const b = { sheets: [{ name: 'S', cells: new Map([['A1', { v: 3 }]]), uid: 7 }] };
    expect(compareTrees(a, b, 'Sheets', new Set(['uid']))).toEqual([{ what: 'Sheets', kind: 'changed', field: 'sheets[0].cells.A1.v', before: '2', after: '3' }]);
  });
});
