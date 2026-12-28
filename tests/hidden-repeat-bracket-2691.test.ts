import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { heldGroups } from '../src/chem/move-structure';
import { copiedIds } from '../src/io/extract-drawing';
import { bracketRegions, labelBrackets, repeatGroups, repeatLoss, unpairedRepeats } from '../src/chem/polymer';

/** Pentane drawn as a chain, and repeat brackets round its three middle carbons, labeled 4 on the closing one. */
function bracketed(): { doc: Doc; open: number; close: number } {
  const doc = new Doc();
  let open = 0, close = 0;
  doc.bulk(() => {
  const c = [0, 1, 2, 3, 4].map((i) => doc.addAtom(i * 40, i % 2 ? 20 : 0).id);
  for (let i = 0; i < 4; i++) doc.addBond(c[i], c[i + 1]);
  open = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 20, y1: 50, x2: 20, y2: -30 } as never).id;
  close = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 140, y1: -30, x2: 140, y2: 50, repeat: '4' } as never).id;
  });
  return { doc, open, close };
}

const change = (doc: Doc, id: number, hidden: boolean) => doc.bulk(() => doc.updateShape(id, { hidden: hidden || undefined }));

describe('a hidden repeat bracket and a shown structure (coordinators #2691)', () => {
  it('reads two shown brackets as a group', () => {
    const { doc } = bracketed();
    expect(repeatGroups(doc).map((g) => [g.text, g.inner.length, g.crossing.length])).toEqual([['4', 3, 2]]);
  });
  it('counts a hidden bracket as no half of a group, and warns for the shown labeled one', () => {
    const { doc, open } = bracketed();
    change(doc, open, true);
    expect(repeatGroups(doc)).toEqual([]);
    expect(unpairedRepeats(doc).map((s) => s.repeat)).toEqual(['4']);
    change(doc, open, false);
    expect(repeatGroups(doc)).toHaveLength(1);
  });
  it('reads a shown structure as drawn with its brackets hidden: no group', () => {
    const { doc, open, close } = bracketed();
    change(doc, open, true);
    change(doc, close, true);
    expect(repeatGroups(doc)).toEqual([]);
    expect(bracketRegions(doc).every((r) => r.shapes.every((s) => s.hidden))).toBe(true);
  });
  it('keeps the group of a polymer hidden whole', () => {
    const { doc, open, close } = bracketed();
    for (const id of [open, close]) change(doc, id, true);
    doc.bulk(() => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { ole: { id: 1, hidden: true } } as never); });
    expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual([3]);
  });
  it('still moves, copies and deletes hidden brackets with their structure', () => {
    const { doc, open, close } = bracketed();
    for (const id of [open, close]) change(doc, id, true);
    const sel = { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    expect([...copiedIds(doc, sel).shapes].sort()).toEqual([open, close].sort());
    expect(heldGroups(doc).map((g) => g.shapes.sort())).toEqual([[open, close].sort()]);
    expect(repeatGroups(doc)).toEqual([]);
  });
  it('reads the same across a bond half hidden, whichever way the bond runs', () => {
    const { doc } = bracketed();
    const ids = [...doc.atoms.keys()];
    doc.bulk(() => doc.updateAtom(ids[0], { ole: { id: 1, hidden: true } } as never));
    expect(repeatGroups(doc).map((g) => g.crossing.length)).toEqual([1]);
  });
});

describe('what keeps or saves a hidden repeat unit (coordinators #2691)', () => {
  it('still refuses to make one label of part of it', () => {
    const { doc, open, close } = bracketed();
    for (const id of [open, close]) change(doc, id, true);
    const ids = [...doc.atoms.keys()];
    expect(repeatLoss(doc, new Set([ids[0], ids[1]]))).not.toBeNull();
  });
  it('relabels a half-hidden pair as one', () => {
    const { doc, open, close } = bracketed();
    change(doc, close, true);
    doc.bulk(() => labelBrackets(doc, [open], '7'));
    change(doc, close, false);
    expect(repeatGroups(doc).map((g) => g.text)).toEqual(['7']);
  });
  it('moves the shown pair, not a stray hidden bracket', () => {
    const { doc, open, close } = bracketed();
    let stray = 0;
    doc.bulk(() => { stray = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 100, y1: -30, x2: 100, y2: 50, repeat: '9' } as never).id; doc.updateShape(stray, { hidden: true }); });
    expect(heldGroups(doc).map((g) => g.shapes.sort())).toEqual([[open, close].sort()]);
  });
});
