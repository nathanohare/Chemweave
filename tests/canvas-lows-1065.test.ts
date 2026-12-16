// @vitest-environment jsdom
//
// Canvas lows (coordinators #1065): what lists a text, arrow or shape lets go of it when it is
// deleted, and a ChemDraw bond order this program has no bond for (2.5, 3.5, kept from the file and
// drawn as the nearest order) is replaced by the order chosen by hand, even the one it is drawn as.
// No chemistry values.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

function setup(doc: Doc) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  return ed;
}

describe('a deleted text, arrow or shape is let go of by frames and reaction steps', () => {
  const scheme = () => {
    const doc = new Doc();
    const ids = doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100).id;
      const c = doc.addCaption({ x: 200, y: 80, runs: [{ text: 'heat' }], justify: 'left' } as never).id;
      const plus = doc.addCaption({ x: 130, y: 100, runs: [{ text: '+' }], justify: 'left' } as never).id;
      const s = doc.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 40, y2: 40 } as never).id;
      const r = doc.addArrow({ tail: { x: 160, y: 100 }, head: { x: 240, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
        step: { reactants: ['a' + a, 's' + s], products: [], above: ['c' + c], below: [], plusses: ['c' + plus] } } as never).id;
      const other = doc.addArrow({ tail: { x: 160, y: 200 }, head: { x: 240, y: 200 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 } as never).id;
      const f = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 300, y2: 300, frame: { atoms: [a], captions: [c, plus], arrows: [r, other], shapes: [s], padX: 4, padY: 4, fit: false } } as never).id;
      return { a, c, plus, s, r, other, f };
    });
    return { doc, ...ids };
  };

  it('takes a deleted text out of its frame and its reaction step, undone in one step', () => {
    const { doc, c, plus, r, f } = scheme();
    doc.edit('Delete', () => { doc.removeCaption(c); doc.removeCaption(plus); });
    expect(doc.shapes.get(f)!.frame!.captions).toEqual([]);
    expect(doc.arrows.get(r)!.step!.above).toEqual([]);
    expect(doc.arrows.get(r)!.step!.plusses).toEqual([]);
    doc.undo();
    expect(doc.shapes.get(f)!.frame!.captions).toEqual([c, plus]);
    expect(doc.arrows.get(r)!.step!.above).toEqual(['c' + c]);
  });

  it('takes a deleted shape and arrow out of the frame and the step', () => {
    const { doc, a, s, r, other, f } = scheme();
    doc.edit('Delete', () => { doc.removeShape(s); doc.removeArrow(other); });
    expect(doc.shapes.get(f)!.frame!).toEqual(expect.objectContaining({ shapes: [], arrows: [r] }));
    expect(doc.arrows.get(r)!.step!.reactants).toEqual(['a' + a]);
  });
});

describe('a bond kept with a ChemDraw order it has no bond for, given an order by hand', () => {
  const kept = (order: number, fileOrder: string) => {
    const doc = new Doc();
    const id = doc.edit('Bond', () => doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(114.4, 100).id, order).id);
    doc.edit('Read', () => doc.updateBond(id, { fileOrder }));
    return { doc, id, ed: setup(doc) };
  };
  type Click = (id: number, t: unknown, p: { x: number; y: number }) => void;
  const clicker = (ed: Editor): Click => (ed as unknown as { clickBond: Click }).clickBond.bind(ed);

  it('is a plain double bond with the Double Bond key, undone in one step', () => {
    const { doc, id, ed } = kept(2, '2.5');
    expect(ed.bondKey(id, 'double')).toBe(true);
    expect(doc.bonds.get(id)!.fileOrder).toBeUndefined();
    expect(doc.bonds.get(id)!.order).toBe(2);
    doc.undo();
    expect(doc.bonds.get(id)!.fileOrder).toBe('2.5');
  });

  it('is a plain double bond when clicked with the Double Bond tool', () => {
    const { doc, id, ed } = kept(2, '2.5');
    doc.edit('Click', () => clicker(ed)(id, { kind: 'bond', order: 2, display: 'solid' }, { x: 107, y: 100 }));
    expect(doc.bonds.get(id)!.fileOrder).toBeUndefined();
    expect(doc.bonds.get(id)!.order).toBe(2);
  });

  it('is a plain triple bond when clicked with the Triple Bond tool', () => {
    const { doc, id, ed } = kept(3, '3.5');
    doc.edit('Click', () => clicker(ed)(id, { kind: 'bond', order: 3, display: 'solid' }, { x: 107, y: 100 }));
    expect(doc.bonds.get(id)!.fileOrder).toBeUndefined();
  });
});
