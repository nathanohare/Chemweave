// @vitest-environment jsdom
//
// A structure made smaller beside, or across, the repeat unit of another one.

import { describe, expect, it } from 'vitest';
import { repeatGroups } from '../src/chem/polymer';
import { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

describe('scaling a structure near the repeat brackets of another', () => {
  it.each([0.3, 1.5])('by %s adds none of its atoms to the repeat unit', (f) => withMeasure((t, font) => arialWidth(t, font), () => {
    const doc = new Doc(), L = doc.style.bondLength;
    const host = document.createElement('div'), scene = document.createElement('canvas'), over = document.createElement('canvas');
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host);
    let other: number[] = [];
    doc.edit('Draw', () => {
      const ids = [0, 1, 2, 3].map((k) => doc.addAtom(k * L, 0, 6).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      doc.addShape({ kind: 'bracket', x1: 0.5 * L, y1: 0.8 * L, x2: 0.5 * L, y2: -0.8 * L, bracketPair: 1 } as never);
      doc.addShape({ kind: 'bracket', x1: 2.5 * L, y1: -0.8 * L, x2: 2.5 * L, y2: 0.8 * L, bracketPair: 1, repeat: 'n' } as never);
      other = [doc.addAtom(1.5 * L, -2 * L, 8).id, doc.addAtom(1.5 * L, 2 * L, 6).id];
      doc.addBond(other[0], other[1], 1);
    });
    const inner = () => repeatGroups(doc).map((g) => g.inner), was = inner(), brackets = JSON.stringify([...doc.shapes.values()]);
    expect(was[0]).toHaveLength(2);
    ed.sel = { atoms: new Set(other), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.scaleSelection(f, { x: 1.5 * L, y: 0 });
    expect(doc.atoms.get(other[1])!.y).toBeCloseTo(2 * L * f);
    expect(inner()).toEqual(was);
    doc.undo();
    expect(JSON.stringify([...doc.shapes.values()])).toBe(brackets);
  }));
});
