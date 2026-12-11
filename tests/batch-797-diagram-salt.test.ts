// A salt (two fragments) held in a diagram item (coordinators #797, from #669)
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { makePin } from '../src/chem/pins';
import { POINTS } from '../src/editor/arrange';
import { applyDiagramStructures, diagramContents, newDiagram, putDiagram, readDiagramStructures, refitDiagramStructures, refitDiagrams } from '../src/design/diagrams';
import { placeContents } from '../src/design/energy';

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
      // (right beside its partner, where it now sits in the item's space)
      na = doc.addAtom(doc.atoms.get(o)!.x + 20, doc.atoms.get(o)!.y, 11).id;
      doc.updateAtom(na, { label: 'Na', charge: 1 });
    });
    const gap = (doc.atoms.get(na)!.x - doc.atoms.get(o)!.x);
    expect(gap).toBeCloseTo(20, 1);
  });

  it("a neutral molecule lying in an item beside its structure is not the item's, and clearing the item leaves it (#797 outside review)", () => {
    const { doc, frame, m } = setUp();
    let first = 0, other = 0;
    doc.edit('Draw', () => {
      first = doc.addAtom(m.x - 6, m.y, 6).id;
      doc.addBond(first, doc.addAtom(m.x + 6, m.y, 8).id, 1);
    });
    // (lying there as from a file, not drawn there now: a structure drawn into an item takes its place)
    doc.beforeCommit = undefined;
    doc.edit('Free', () => { other = doc.addAtom(m.x + 2, m.y + 4, 7).id; doc.addBond(other, doc.addAtom(m.x + 10, m.y + 4, 6).id, 1); });
    expect(diagramContents(doc, doc.shapes.get(frame)!)).not.toContain(other);
    doc.edit('Clear', () => applyDiagramStructures(doc, frame, {}, POINTS));
    expect(doc.atoms.has(first)).toBe(false);
    expect(doc.atoms.has(other)).toBe(true);
  });

  it("a salt's circled charge goes with its structure: read out with it, and removed with it when the item is cleared (#797 outside review)", () => {
    const { doc, frame, m } = setUp();
    let sign = 0;
    doc.edit('Draw', () => {
      const c = doc.addAtom(m.x - 20, m.y, 6).id;
      const o = doc.addAtom(m.x - 6, m.y, 8).id;
      doc.addBond(c, o, 1);
      doc.updateAtom(o, { charge: -1, hideCharge: true });
      sign = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: m.x - 9, y1: m.y - 12, x2: m.x - 3, y2: m.y - 6, pin: makePin(doc, 'atom', [o], { x: m.x - 6, y: m.y - 9 }) ?? undefined } as never).id;
      const na = doc.addAtom(m.x + 14, m.y, 11).id;
      doc.updateAtom(na, { label: 'Na', charge: 1 });
    });
    const read = readDiagramStructures(doc, frame, POINTS);
    expect(read['2'].shapes.map((s) => s.symbol)).toEqual(['CircleMinus']);
    doc.edit('Clear', () => applyDiagramStructures(doc, frame, {}, POINTS));
    expect(doc.atoms.size).toBe(0);
    expect(doc.shapes.has(sign)).toBe(false);
  });
});

describe('a salt held in a diagram item (#797 review)', () => {
  const setUp = () => {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    return { doc, frame, m: { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 } };
  };
  const ion = (doc: Doc, x: number, y: number, z: number, label: string, charge: number) => {
    const id = doc.addAtom(x, y, z).id;
    doc.updateAtom(id, { label, charge });
    return id;
  };

  // MgCl2 as three ions, the two like ones first, as from a file: all three are the item's
  for (const order of ['anions first', 'cation first']) {
    it(`holds every ion of a 1:2 salt whichever is drawn first (${order})`, () => {
      const { doc, frame, m } = setUp();
      doc.beforeCommit = undefined;
      const ids = doc.edit('Draw', () => order === 'anions first'
        ? [ion(doc, m.x - 14, m.y, 17, 'Cl', -1), ion(doc, m.x + 14, m.y, 17, 'Cl', -1), ion(doc, m.x, m.y, 12, 'Mg', 2)]
        : [ion(doc, m.x, m.y, 12, 'Mg', 2), ion(doc, m.x - 14, m.y, 17, 'Cl', -1), ion(doc, m.x + 14, m.y, 17, 'Cl', -1)]);
      expect(new Set(diagramContents(doc, doc.shapes.get(frame)!))).toEqual(new Set(ids));
      doc.edit('Clear', () => applyDiagramStructures(doc, frame, {}, POINTS));
      expect(doc.atoms.size).toBe(0);
    });
  }

  it('keeps the structure the diagram lists when a molecule lying there was drawn before it', () => {
    const { doc, frame, m } = setUp();
    let stray = 0, mine = 0;
    doc.beforeCommit = undefined;
    doc.edit('Free', () => { stray = doc.addAtom(m.x - 30, m.y + 6, 7).id; doc.addBond(stray, doc.addAtom(m.x - 24, m.y + 6, 6).id, 1); });
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    doc.edit('Draw', () => { mine = doc.addAtom(m.x - 6, m.y, 6).id; doc.addBond(mine, doc.addAtom(m.x + 6, m.y, 8).id, 1); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([mine]);
    expect(diagramContents(doc, doc.shapes.get(frame)!)).not.toContain(stray);
    doc.edit('Clear', () => applyDiagramStructures(doc, frame, {}, POINTS));
    expect(doc.atoms.has(mine)).toBe(false);
    expect(doc.atoms.has(stray)).toBe(true);
  });

  it('takes in a structure moved into an item while it is in a plain frame', () => {
    const { doc, frame, m } = setUp();
    let c = 0, o = 0;
    doc.beforeCommit = undefined;
    doc.edit('Draw', () => { c = doc.addAtom(m.x - 6, m.y + 200, 6).id; o = doc.addAtom(m.x + 6, m.y + 200, 8).id; doc.addBond(c, o, 1); });
    doc.edit('Add Frame', () => doc.addShape({ kind: 'rect', x1: m.x - 20, y1: m.y + 180, x2: m.x + 20, y2: m.y + 220, frame: { atoms: [c], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    doc.edit('Move', () => doc.moveAtoms(new Set([c, o]), 0, -200));
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([c]);
    expect(diagramContents(doc, doc.shapes.get(frame)!)).toContain(c);
  });

  it("a structure's circled sign is taken off when it is deleted in the item's structure", () => {
    const { doc, frame, m } = setUp();
    let sign = 0;
    doc.edit('Draw', () => {
      const n = doc.addAtom(m.x, m.y, 7).id;
      doc.updateAtom(n, { label: 'N', charge: 1, hideCharge: true });
      sign = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: m.x + 3, y1: m.y - 12, x2: m.x + 9, y2: m.y - 6, pin: makePin(doc, 'atom', [n], { x: m.x + 6, y: m.y - 9 }) ?? undefined } as never).id;
    });
    const read = readDiagramStructures(doc, frame, POINTS);
    expect(read['2'].shapes).toHaveLength(1);
    doc.edit('Change', () => applyDiagramStructures(doc, frame, { 2: { ...read['2'], shapes: [] } }, POINTS));
    expect(doc.shapes.has(sign)).toBe(false);
    expect([...doc.shapes.values()].some((s) => s.symbol === 'CirclePlus')).toBe(false);
  });

  it('places only the signs stuck to its atoms, not a loose shape', () => {
    const doc = new Doc();
    const placed = doc.edit('Place', () => placeContents(doc, {
      atoms: [{ id: 1, x: 0, y: 0, z: 7, label: 'N', charge: 1, isotope: 0, just: 'auto' } as never],
      bonds: [], captions: [], arrows: [],
      shapes: [{ id: 5, kind: 'symbol', symbol: 'CirclePlus', x1: 20, y1: 20, x2: 26, y2: 26 } as never],
    }, 0, 0, true));
    expect(placed.shapes).toHaveLength(0);
  });

  it("another diagram moved over an item keeps its own structure", () => {
    const { doc, frame, m } = setUp();
    const other = doc.edit('d2', () => putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 400 }));
    const item2 = (fid: number) => doc.shapes.get(fid)!.frame!.shapes.map((id) => doc.shapes.get(id)!).find((s) => s.name === 'Item 2')!;
    const it2 = item2(other);
    const o = { x: (it2.x1 + it2.x2) / 2, y: (it2.y1 + it2.y2) / 2 };
    let c = 0;
    doc.edit('Draw', () => { c = doc.addAtom(o.x - 6, o.y, 6).id; doc.addBond(c, doc.addAtom(o.x + 6, o.y, 8).id, 1); });
    expect(doc.shapes.get(other)!.frame!.atoms).toEqual([c]);
    // the whole of the other diagram, with its structure, moved onto this one's item
    const dy = m.y - o.y;
    doc.edit('Move', () => {
      const f = doc.shapes.get(other)!;
      for (const id of [other, ...f.frame!.shapes]) { const s = doc.shapes.get(id)!; doc.updateShape(id, { y1: s.y1 + dy, y2: s.y2 + dy }); }
      doc.moveAtoms(new Set(diagramContents(doc, f)), 0, dy);
    });
    expect(doc.shapes.get(frame)!.frame!.atoms).not.toContain(c);
    expect(doc.shapes.get(other)!.frame!.atoms).toEqual([c]);
  });

  it('does not hold a neutral molecule lying between the two far ions of a salt', () => {
    const { doc, frame, m } = setUp();
    doc.beforeCommit = undefined;
    let mol = 0;
    const ions = doc.edit('Draw', () => {
      // (a salt still charged as drawn so far: Mg2+ and one Cl−, far apart)
      const ids = [ion(doc, m.x - 40, m.y, 12, 'Mg', 2), ion(doc, m.x + 40, m.y, 17, 'Cl', -1)];
      mol = doc.addAtom(m.x - 6, m.y + 8, 6).id;
      doc.addBond(mol, doc.addAtom(m.x + 6, m.y + 8, 8).id, 1);
      return ids;
    });
    const held = new Set(diagramContents(doc, doc.shapes.get(frame)!));
    expect(ions.every((a) => held.has(a))).toBe(true);
    expect(held.has(mol)).toBe(false);
  });

  it('keeps every listed ion of a double salt, however far apart they lie', () => {
    const { doc, frame, m } = setUp();
    doc.beforeCommit = undefined;
    // K2Mg(SO4)2 as six ions, drawn as Mg, one sulfate (as S 2−), then the far K+ and second sulfate
    const ids = doc.edit('Draw', () => [
      ion(doc, m.x, m.y, 12, 'Mg', 2), ion(doc, m.x + 14, m.y, 16, 'S', -2),
      ion(doc, m.x - 45, m.y, 19, 'K', 1), ion(doc, m.x + 45, m.y, 19, 'K', 1), ion(doc, m.x - 45, m.y + 20, 16, 'S', -2),
    ]);
    doc.edit('Anchor', () => { const f = doc.shapes.get(frame)!; doc.updateShape(frame, { frame: { ...f.frame!, atoms: ids } }); });
    expect(new Set(diagramContents(doc, doc.shapes.get(frame)!))).toEqual(new Set(ids));
  });
});

