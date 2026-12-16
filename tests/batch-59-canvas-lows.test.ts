// [C] batch 59: Canvas editor, diagrams and schemes lows (coordinators #1208). Each test fails
// before its fix. The structures are made-up carbon skeletons.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { mergeAtom } from '../src/chem/join';
import { isTsLabel, labelFromParts } from '../src/design/energy';
import { bondTo } from '../src/chem/chemgeom';
import type { Vec } from '../src/geom';
import { Sketcher, type SketchHost } from '../src/editor/sketch';

describe('Joining two atoms of a product', () => {
  it('keeps the animation pairing, dropping only a pair that would name one atom twice', () => {
    const doc = new Doc();
    const [s1, s2, p1, p2] = doc.edit('Draw', () => [doc.addAtom(0, 0).id, doc.addAtom(14.4, 0).id, doc.addAtom(100, 0).id, doc.addAtom(114.4, 0).id]);
    doc.edit('Pair', () => doc.updateAtom(s1, { turnMorph: { pairs: [[s1, p1], [s2, p2]] } }));
    doc.edit('Join', () => mergeAtom(doc, p1, p2));
    expect(doc.atoms.get(s1)!.turnMorph!.pairs).toEqual([[s1, p1]]);
  });
});

describe('Energy diagram ▸ a ‡ set as a superscript inside a name', () => {
  it('is part of the name, not a transition-state mark', () => {
    const { label } = labelFromParts([{ text: 'a' }, { text: '‡', sup: true }, { text: 'b' }]);
    expect(isTsLabel(label)).toBe(false);
    // (a mark at the end is still one)
    expect(isTsLabel('TS‡')).toBe(true);
    // (and one followed by a lowered or raised letter, or a digit)
    expect(isTsLabel(labelFromParts([{ text: 'TS' }, { text: '‡', sup: true }, { text: 'a', sub: true }]).label)).toBe(true);
    expect(isTsLabel('TS‡_{rds}')).toBe(true);
    expect(isTsLabel('TS‡2')).toBe(true);
  });
});

describe('A double bond drawn with a dashed second line', () => {
  it('loses it when the Bond tool makes it single, so it is not dashed when made double again', () => {
    const doc = new Doc();
    const [a, b] = doc.edit('Draw', () => [doc.addAtom(0, 0), doc.addAtom(14.4, 0)]);
    const id = doc.edit('Bond', () => doc.addBond(a.id, b.id, 2).id);
    doc.edit('Dash', () => doc.updateBond(id, { line2: 'dash' }));
    doc.edit('Single', () => bondTo(doc, doc.atoms.get(a.id)!, { x: 14.4, y: 0 }, 1));
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
  });

  it('loses it when a sketched stroke along it makes it triple', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    const [a, b] = doc.edit('Draw', () => [doc.addAtom(0, 0), doc.addAtom(L, 0)]);
    const id = doc.edit('Bond', () => doc.addBond(a.id, b.id, 2).id);
    doc.edit('Dash', () => doc.updateBond(id, { line2: 'dash' }));
    const h: SketchHost = { doc, label: () => {}, atomKey: () => {}, setHot: () => {}, done: () => {}, repaint: () => {}, say: () => {} };
    const line: Vec[] = Array.from({ length: 11 }, (_, i) => ({ x: (L * i) / 10, y: 0.01 * L * Math.sin(i) }));
    new Sketcher(h).stroke(line);
    expect(doc.bonds.get(id)!.order).toBe(3);
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
  });
});
