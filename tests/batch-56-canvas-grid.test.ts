// @vitest-environment jsdom
//
// [C] batch 56: Canvas editor lows (coordinators #1210), the editor's part. Fails before its fix.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 5 }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

function withHeldRing() {
    const doc = new Doc();
    const ring: number[] = [];
    doc.edit('Draw', () => {
      // two loose structures, one bond each
      for (const x of [100, 300]) doc.addBond(doc.addAtom(x, 100).id, doc.addAtom(x + 14.4, 100).id, 1);
      // and a benzene ring held in a locked energy diagram's figure
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + 30 * Math.cos((i * Math.PI) / 3), 400 + 30 * Math.sin((i * Math.PI) / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], i % 2 ? 1 : 2);
      doc.addShape({ kind: 'rect', x1: 150, y1: 350, x2: 250, y2: 450, energy: {} as never, locked: true, frame: { atoms: ring, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    return { doc, ring, before: ring.map((id) => ({ ...doc.atoms.get(id)! })) };
}

describe('Arrange in a Grid with nothing selected', () => {
  it('leaves a locked figure\'s structure where it is', () => {
    const { doc, ring, before } = withHeldRing();
    editor(doc).arrangeGrid({ kind: 'row', gap: 20 });
    ring.forEach((id, i) => expect([doc.atoms.get(id)!.x, doc.atoms.get(id)!.y]).toEqual([before[i].x, before[i].y]));
  });
});

describe('Clean Up Structure with nothing selected', () => {
  it('leaves a locked figure\'s structure as it is', () => {
    const { doc, ring, before } = withHeldRing();
    // (the ring drawn a little out of shape, so a clean up would redraw it)
    doc.edit('Move', () => doc.updateAtom(ring[0], { x: before[0].x + 6 }));
    const was = ring.map((id) => ({ ...doc.atoms.get(id)! }));
    editor(doc).cleanUp();
    ring.forEach((id, i) => expect([doc.atoms.get(id)!.x, doc.atoms.get(id)!.y]).toEqual([was[i].x, was[i].y]));
  });
});
