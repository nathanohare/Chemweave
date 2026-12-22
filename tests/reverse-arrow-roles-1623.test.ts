// @vitest-environment jsdom
//
// Reverse Arrow on a reaction arrow whose starting materials and products were chosen by hand.
// Only which thing is on which side is checked, no chemistry values.

import { describe, it, expect } from 'vitest';
import { Doc, type MorphStep } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  const ev = (type: string, p: { x: number; y: number }, o: PointerEventInit = {}) => {
    const s = r.toScreen(p);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: s.x, clientY: s.y, bubbles: true, pointerType: 'mouse', ...o }));
  };
  return { doc, ed, r, overlay, ev };
}

describe('Reverse Arrow on a reaction arrow with roles chosen by hand', () => {
  const step = { reactants: ['a1'], products: ['a2', 'c5'], above: ['c3'], below: ['c4'], plusses: ['c6'] };
  const reversed = (own: object, morph: MorphStep = { pairs: [[1, 2]] }) => {
    const { doc, ed } = setup();
    const id = doc.edit('Arrow', () => doc.addArrow({
      tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, sweep: 90, step: { ...step, ...own }, morph,
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
    }).id);
    ed.sel.arrows = new Set([id]);
    expect(ed.reverseArrows()).toBe(1);
    return { doc, arrow: () => doc.arrows.get(id)! };
  };

  it('swaps the starting materials and products, and the atom pairs of its animation, and leaves the conditions', () => {
    const { doc, arrow } = reversed({ manual: true });
    expect(arrow().tail.x).toBe(200);
    expect(arrow().step).toEqual({ ...step, reactants: ['a2', 'c5'], products: ['a1'], manual: true });
    expect(arrow().morph).toEqual({ pairs: [[2, 1]] });
    // (one Undo puts it all back)
    doc.undo();
    expect(arrow().tail.x).toBe(100);
    expect(arrow().step).toEqual({ ...step, manual: true });
    expect(arrow().morph).toEqual({ pairs: [[1, 2]] });
  });

  it('turns the shifts and slides of its animation around, and leaves out those with no pairs to go by', () => {
    const pairs: [number, number][] = [[1, 11], [2, 12], [3, 13], [4, 14]];
    // (bond 1–2 walks its atom 2 end onto 3, which is bond 11–13 there: back, that bond walks onto 12)
    expect(reversed({}, { pairs, exact: true, shifts: [[1, 2, 3], [1, 2, 9]], slides: [[[1, 2], [3, 4]], [[1, 9], [3, 4]]] }).arrow().morph).toEqual({
      pairs: [[11, 1], [12, 2], [13, 3], [14, 4]], exact: true, shifts: [[11, 13, 12]], slides: [[[13, 14], [11, 12]]],
    });
    expect(reversed({}, { pairs: [[1, 11]], shifts: [[1, 2, 3]] }).arrow().morph).toEqual({ pairs: [[11, 1]] });
  });

  it('swaps those kept with the arrow from a file too', () => {
    expect(reversed({}).arrow().step).toEqual({ ...step, reactants: ['a2', 'c5'], products: ['a1'] });
  });
});
