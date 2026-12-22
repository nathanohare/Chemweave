// @vitest-environment jsdom
//
// Reverse Arrow on a reaction arrow whose starting materials and products were chosen by hand.
// Only which thing is on which side is checked, no chemistry values.

import { describe, it, expect } from 'vitest';
import { Doc, type MorphStep } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { stepPairs } from '../src/morph/step-pairs';
import { buildSteps, planOf } from '../src/morph/clip';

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

const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;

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

  it('takes the bond that walks from either end of a shift', () => {
    const { doc, ed } = setup();
    const id = doc.edit('Draw', () => {
      const [a, b, c] = [0, 14, 28].map((x) => doc.addAtom(x, 100));
      doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
      expect([a.id, b.id, c.id]).toEqual([1, 2, 3]);
      return doc.addArrow({ ...LOOK, tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, sweep: 90, morph: { pairs: [[1, 11], [2, 12], [3, 13]], shifts: [[2, 1, 3], [1, 2, 3]] } }).id;
    });
    ed.sel.arrows = new Set([id]);
    ed.reverseArrows();
    // (atom 2, bonded to 3, is the one that walks, whichever way round the bond was typed)
    expect(doc.arrows.get(id)!.morph!.shifts).toEqual([[11, 13, 12], [11, 13, 12]]);
  });

  it('keeps a double bond move typed with no pairs saved, by the pairs Animate Reaction makes', () => {
    const { doc, ed, r } = setup();
    // allyl alcohol to its enol: the C=C moves one bond along
    const { id, a, b } = doc.edit('Draw', () => {
      const chain = (x: number, first: number, second: number) => {
        const at = [0, 1, 2, 3].map((n) => doc.addAtom(x + 12.5 * n, n % 2 ? 93 : 100, n === 3 ? 8 : 6));
        doc.addBond(at[0].id, at[1].id, first as never); doc.addBond(at[1].id, at[2].id, second as never); doc.addBond(at[2].id, at[3].id);
        return at.map((q) => q.id);
      };
      const a = chain(0, 2, 1), b = chain(150, 1, 2);
      return { a, b, id: doc.addArrow({ ...LOOK, tail: { x: 70, y: 97 }, head: { x: 130, y: 97 }, sweep: 40, step: { reactants: [`a${a[0]}`], products: [`a${b[0]}`], above: [], below: [] }, morph: { slides: [[[a[0], a[1]], [a[1], a[2]]]] } }).id };
    });
    ed.sel.arrows = new Set([id]);
    expect(ed.reverseNeedsPairs).toBe(true);
    const pairs = stepPairs(doc, id, r);
    expect([...pairs]).toEqual(expect.arrayContaining(a.map((x, i) => [x, b[i]])));
    const said: string[] = [];
    ed.onNotice = (m: string) => { said.push(m); };
    ed.reverseArrows((arrow) => stepPairs(doc, arrow, r));
    const m = doc.arrows.get(id)!.morph!;
    expect(m.slides).toEqual([[[b[1], b[2]], [b[0], b[1]]]]);
    expect(m.exact).toBeUndefined();
    expect(m.pairs).toEqual(expect.arrayContaining([[b[0], a[0]], [b[1], a[1]], [b[2], a[2]]]));
    expect(said).toEqual([]);
    // (it still runs, and back again it is the move that was typed)
    expect(buildSteps(doc, planOf(doc, { arrow: id }), r)[0].error).toBeUndefined();
    ed.reverseArrows();
    expect(doc.arrows.get(id)!.morph!.slides).toEqual([[[a[0], a[1]], [a[1], a[2]]]]);
  });

  it('says so when a shift or slide has to be left out', () => {
    const { doc, ed } = setup();
    const id = doc.edit('Arrow', () => doc.addArrow({ ...LOOK, tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, sweep: 90, morph: { slides: [[[1, 2], [2, 3]]] } }).id);
    ed.sel.arrows = new Set([id]);
    const said: string[] = [];
    ed.onNotice = (m: string) => { said.push(m); };
    ed.reverseArrows();
    expect(said.join()).toMatch(/left out/);
    doc.undo();
    expect(doc.arrows.get(id)!.morph).toEqual({ slides: [[[1, 2], [2, 3]]] });
  });

  it('swaps those kept with the arrow from a file too', () => {
    expect(reversed({}).arrow().step).toEqual({ ...step, reactants: ['a2', 'c5'], products: ['a1'] });
  });
});
