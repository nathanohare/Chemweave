// A salt (two fragments) held in a diagram item (coordinators #797, from #669)
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { applyDiagramStructures, diagramContents, newDiagram, putDiagram, readDiagramStructures, refitDiagramStructures, refitDiagrams } from '../src/design/diagrams';

describe('a salt held in a diagram item', () => {
  it('is held whole: both fragments move with the diagram, are read out together, and are centered as one', () => {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    const m = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    let c1 = 0, na = 0;
    doc.edit('Draw', () => {
      // an acetate-like anion (two atoms) and a sodium ion beside it: two fragments
      c1 = doc.addAtom(m.x - 20, m.y, 6).id;
      doc.addBond(c1, doc.addAtom(m.x - 6, m.y, 8).id, 1);
      na = doc.addAtom(m.x + 14, m.y, 11).id;
      doc.updateAtom(na, { label: 'Na', charge: 1 });
    });
    const f = doc.shapes.get(frame)!;
    const held = new Set(diagramContents(doc, f));
    expect(held.has(c1)).toBe(true);
    expect(held.has(na)).toBe(true);
    const read = readDiagramStructures(doc, frame, POINTS);
    expect(read['2'].atoms).toHaveLength(3);
    // centered as one: the middle of all three atoms is the item's middle
    const now = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    const xs = [c1, na, ...doc.fragmentOf(c1)].map((id) => doc.atoms.get(id)!.x);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo((now.x1 + now.x2) / 2, 0);
  });

  const setUp = () => {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    return { doc, frame, m: { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 } };
  };

  it('is reused whole when the diagram is changed, and removed whole when its item is cleared (#797 review)', () => {
    const { doc, frame, m } = setUp();
    doc.edit('Draw', () => {
      const c = doc.addAtom(m.x - 20, m.y, 6).id;
      doc.addBond(c, doc.addAtom(m.x - 6, m.y, 8).id, 1);
      const na = doc.addAtom(m.x + 14, m.y, 11).id;
      doc.updateAtom(na, { label: 'Na', charge: 1 });
    });
    const read = readDiagramStructures(doc, frame, POINTS);
    doc.edit('Change', () => applyDiagramStructures(doc, frame, read, POINTS));
    expect(doc.atoms.size).toBe(3);
    // every fragment of the salt is anchored in the frame, so it moves with the diagram
    expect(doc.shapes.get(frame)!.frame!.atoms).toHaveLength(2);
    doc.edit('Clear', () => applyDiagramStructures(doc, frame, {}, POINTS));
    expect(doc.atoms.size).toBe(0);
  });

  it('takes in a counter-ion added in a later edit, instead of dropping it on its partner (#797 review)', () => {
    const { doc, m } = setUp();
    let c = 0, o = 0, na = 0;
    doc.edit('Draw', () => {
      c = doc.addAtom(m.x - 7, m.y, 6).id;
      o = doc.addAtom(m.x + 7, m.y, 8).id;
      doc.addBond(c, o, 1);
    });
    doc.edit('Add', () => {
      na = doc.addAtom(doc.atoms.get(o)!.x + 20, m.y, 11).id;
      doc.updateAtom(na, { label: 'Na', charge: 1 });
    });
    const gap = (doc.atoms.get(na)!.x - doc.atoms.get(o)!.x);
    expect(gap).toBeCloseTo(20, 1);
  });
});
