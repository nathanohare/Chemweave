// @vitest-environment jsdom
//
// Canvas mediums, coordinators batch #1167: Fill Rings on a selected diagram fills the rings of the
// structures it holds, also when its frame does not list them (as after opening a file); a new diagram
// put over a structure still moves clear of it. (No chemistry values: a six-membered ring drawn as a
// placeholder.)

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor, ringsWereFilled } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { POINTS } from '../src/editor/arrange';
import { newDiagram, putDiagram, refitDiagramStructures, refitDiagrams } from '../src/design/diagrams';

window.requestAnimationFrame = () => 0;

function editorWith(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

describe('Fill Rings on a diagram whose frame does not list the structures it holds', () => {
  it('fills the ring of the structure in its item', () => {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('process', 'A\nB\nC'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((x) => x.name === 'Item 2')!;
    const c = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    doc.edit('Ring', () => {
      const ids = Array.from({ length: 6 }, (_, i) => doc.addAtom(c.x + 14 * Math.cos((i * Math.PI) / 3), c.y + 14 * Math.sin((i * Math.PI) / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 2 : 1);
    });
    expect(doc.shapes.get(frame)!.frame!.atoms.length).toBeGreaterThan(0);
    doc.beforeCommit = undefined;
    doc.edit('unlist', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [] } }); });
    const ed = editorWith(doc);
    ed.sel.shapes.add(frame);
    expect(ringsWereFilled(ed.fillRings())).toBe(true);
    expect([...doc.shapes.values()].filter((s) => s.kind === 'ring')).toHaveLength(1);
  });
});

describe('a new diagram put over a structure already drawn', () => {
  it('moves clear of the structure, which stays where it was', () => {
    // (a six-membered ring as a placeholder, drawn where the diagram's middle item will be)
    const doc = new Doc();
    const at = { x: 300, y: 150 };
    doc.edit('Ring', () => {
      const ids = Array.from({ length: 6 }, (_, i) => doc.addAtom(at.x + 14 * Math.cos((i * Math.PI) / 3), at.y + 14 * Math.sin((i * Math.PI) / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 2 : 1);
    });
    const before = [...doc.atoms.values()].map((a) => ({ x: a.x, y: a.y }));
    const ed = editorWith(doc);
    Object.assign(ed, { measure: () => POINTS, fullMeasure: () => POINTS });
    const frame = ed.putDiagramAt(newDiagram('process', 'A\nB\nC'), at)!;
    expect([...doc.atoms.values()].map((a) => ({ x: a.x, y: a.y }))).toEqual(before);
    const s = doc.shapes.get(frame)!;
    const box = { x1: Math.min(s.x1, s.x2), x2: Math.max(s.x1, s.x2), y1: Math.min(s.y1, s.y2), y2: Math.max(s.y1, s.y2) };
    const over = before.some((a) => a.x > box.x1 && a.x < box.x2 && a.y > box.y1 && a.y < box.y2);
    expect(over).toBe(false);
  });
});
