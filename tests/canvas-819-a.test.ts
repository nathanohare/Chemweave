// @vitest-environment jsdom
//
// Canvas fixes (batch #819, part A): pasted drawings fitted with their shapes' own widths, text
// and pins; things stuck to structures kept through whole-drawing and selection moves; joins that
// keep multicentre points and pins; arrow text centred on a lengthened fitted arrow and never left
// behind; Shift-deselecting atoms and bonds; Shift+wheel panning; 3-D places turned with 2-D
// turns, flips and scaling; a dz² ring turning with its neighbors; nested auto-fit frames moved
// once.

import { describe, it, expect } from 'vitest';
import { Doc, shiftDrawing, type Arrow, type Shape } from '../src/model';
import { ACS_1996, atomMargin, bondWidths } from '../src/style';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { makePin, shapeAxis } from '../src/chem/pins';
import { fitPasted } from '../src/io/fit-drawing';
import { mergeAtom } from '../src/chem/join';
import { fitArrowToText, lineUpText } from '../src/chem/arrow-text';
import { fittedLength, spacing } from '../src/chem/scheme-layout';
import { arrowFrame, inFrame } from '../src/chem/reaction';
import { joinGroups, moveUnit, units, POINTS, type Measure } from '../src/editor/arrange';
import { frameAround } from '../src/editor/frames';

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
  const click = (at: { x: number; y: number }, shift = false) => {
    const a = r.toScreen(at);
    overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true, shiftKey: shift }));
    overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true, shiftKey: shift }));
    overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: a.x, clientY: a.y, button: 0, bubbles: true, shiftKey: shift }));
  };
  return { doc, ed, r, overlay, click };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (o: unknown): any => o;
const L = 14.4;
const centre = (s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
const reactionArrow = (tail: { x: number; y: number }, head: { x: number; y: number }): Omit<Arrow, 'id'> =>
  ({ tail, head, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
/** Captions measured as five points a character and ten high (as the test canvas measures text). */
const TEXT: Measure = {
  atomBoxes: () => [],
  captionBox: (c) => { const w = c.runs.map((r) => r.text).join('').length * 5; return { x1: c.x, y1: c.y - 8, x2: c.x + w, y2: c.y + 2 }; },
};

/** Two carbons a bond apart, and a circled plus stuck to the first `far` bond lengths off it. */
function farCharge(far: number) {
  const doc = new Doc();
  const ids = doc.edit('Build', () => {
    const a = doc.addAtom(0, 0).id, b = doc.addAtom(L, 0).id;
    doc.addBond(a, b);
    const p = { x: 0, y: -far * L };
    const s = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: p.x - 2, y1: p.y - 2, x2: p.x + 2, y2: p.y + 2 });
    doc.updateShape(s.id, { pin: makePin(doc, 'atom', [a], p)! });
    return { a, b, s: s.id };
  });
  expect(doc.shapes.get(ids.s)!.pin).toBeDefined();
  return { doc, ...ids };
}

describe('pasted drawings fitted to the document (batch #819)', () => {
  /** A drawing with bonds 2 bond lengths long, so fitting it to 14.4 pt bonds halves it. */
  function pasted() {
    const src = new Doc();
    src.style = { ...ACS_1996 };
    const ids = src.edit('Build', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(2 * L, 0).id;
      src.addBond(a, b);
      const box = src.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 40, y2: 10, lineWidth: 1.2 }).id;
      const geo = src.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 20, x2: 40, y2: 40, text: { runs: [{ text: 'Note', size: 12 }] } }).id;
      // (two of its bond lengths off, one once fitted: further than a charge may be moved by hand and stay stuck)
      const p = { x: 0, y: -4 * L };
      const dot = src.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: p.x - 2, y1: p.y - 2, x2: p.x + 2, y2: p.y + 2 }).id;
      src.updateShape(dot, { pin: makePin(src, 'atom', [a], p)! });
      return { a, b, box, geo, dot };
    });
    return { src, ...ids };
  }

  it('scales a shape\'s own outline width with the drawing', () => {
    const { src, box } = pasted();
    fitPasted(src, { ...ACS_1996 }, L);
    expect(src.shapes.get(box)!.lineWidth).toBeCloseTo(0.6, 6);
  });

  it('scales the text in a shape with the drawing, as caption text is', () => {
    const { src, geo } = pasted();
    fitPasted(src, { ...ACS_1996 }, L);
    expect(src.shapes.get(geo)!.text!.runs[0].size).toBeCloseTo(6, 6);
  });

  it('keeps a pinned charge stuck to its atom when the drawing is fitted and then edited', () => {
    const { src, a, dot } = pasted();
    fitPasted(src, { ...ACS_1996 }, L);
    // the next change puts pins back: the charge, now two bond lengths off, is where its pin says
    src.edit('Touch', () => src.updateAtom(a, { x: 0, y: 0 }));
    const s = src.shapes.get(dot)!;
    expect(s.pin).toBeDefined();
    expect(s.pin!.was.y).toBeCloseTo(-2 * L, 6);
    expect(centre(s).y).toBeCloseTo(-2 * L, 6);
  });

  it('keeps wedge, hash and margin widths when only the line width differs', () => {
    const src = new Doc();
    src.style = { ...ACS_1996 };
    const bid = src.edit('Build', () => { const a = src.addAtom(0, 0).id, b = src.addAtom(L, 0).id; return src.addBond(a, b, 1, 'wedge').id; });
    const to = { ...ACS_1996, lineWidth: 1 };
    fitPasted(src, to);
    const w = bondWidths(to, src.bonds.get(bid)!);
    expect(w.boldWidth).toBeCloseTo(ACS_1996.boldWidth, 6);
    expect(w.hashSpacing).toBeCloseTo(ACS_1996.hashSpacing, 6);
    expect(w.marginWidth).toBeCloseTo(ACS_1996.marginWidth, 6);
  });

  it('keeps an atom\'s label margin when only the label size differs', () => {
    const src = new Doc();
    src.style = { ...ACS_1996 };
    const aid = src.edit('Build', () => src.addAtom(0, 0, 8).id);
    const to = { ...ACS_1996, labelSize: 12 };
    fitPasted(src, to);
    expect(atomMargin(to, src.atoms.get(aid)!)).toBeCloseTo(ACS_1996.marginWidth, 6);
  });
});

describe('things stuck to structures through moves (batch #819)', () => {
  it('keeps a far pinned charge stuck when the whole drawing is shifted', () => {
    const { doc, s } = farCharge(2.5);
    doc.edit('Keep on page', () => shiftDrawing(doc, 100, 40));
    const sh = doc.shapes.get(s)!;
    expect(sh.pin).toBeDefined();
    expect(sh.pin!.was.x).toBeCloseTo(100, 6);
  });

  it('keeps a far pinned charge stuck when it is moved with its structure', () => {
    const { doc, a, b, s } = farCharge(2.5);
    const { ed } = setup(doc);
    ed.sel = { atoms: new Set([a, b]), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set([s]) };
    doc.edit('Move', () => priv(ed).moveSelection(30, 0));
    expect(doc.shapes.get(s)!.pin).toBeDefined();
  });

  it('keeps a far pinned charge stuck when Align moves it grouped with its structure', () => {
    const { doc, a, b, s } = farCharge(2.5);
    // (grouped, so the structure and its charge are one object)
    doc.edit('Group', () => { doc.updateAtom(a, { grp: 1 }); doc.updateAtom(b, { grp: 1 }); doc.updateShape(s, { grp: 1 }); });
    const u = joinGroups(doc, units(doc, { atoms: new Set([a, b]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([s]) }, POINTS));
    expect(u.length).toBe(1);
    doc.edit('Align', () => { for (const x of u) moveUnit(doc, x, { x: 25, y: 0 }); });
    expect(doc.shapes.get(s)!.pin).toBeDefined();
  });
});

describe('Join (batch #819)', () => {
  /** A multicentre point over three atoms (a hapto ligand's), and a lone atom to join one of them to. */
  function hapto(n: 2 | 3) {
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const r = [doc.addAtom(0, 0).id, doc.addAtom(L, 0).id, doc.addAtom(L / 2, L * 0.8).id].slice(0, n);
      for (let i = 0; i + 1 < r.length; i++) doc.addBond(r[i], r[i + 1]);
      const c = doc.addAtom(0, 0, 6, { multi: [...r], ringOf: [...r] }).id;
      const w = doc.addAtom(200, 0).id, w2 = doc.addAtom(200 + L, 0).id;
      doc.addBond(w, w2);
      return { r, c, w };
    });
    return { doc, ...ids };
  }

  it('puts the kept atom in a multicentre point in place of the merged one', () => {
    const { doc, r, c, w } = hapto(3);
    doc.edit('Join', () => mergeAtom(doc, w, r[2]));
    const ca = doc.atoms.get(c)!;
    expect(ca.multi).toEqual([r[0], r[1], w]);
    expect(ca.ringOf).toEqual([r[0], r[1], w]);
  });

  it('keeps a two-atom multicentre point when one of its atoms is joined to another', () => {
    const { doc, r, c, w } = hapto(2);
    doc.edit('Join', () => mergeAtom(doc, w, r[1]));
    const ca = doc.atoms.get(c);
    expect(ca).toBeDefined();
    expect(ca!.multi!.length).toBe(2);
    expect(ca!.multi!.every((id) => doc.atoms.has(id))).toBe(true);
  });

  it('keeps a charge stuck to an atom that is merged into another', () => {
    const { doc, a, s } = farCharge(1);
    const w = doc.edit('Build', () => doc.addAtom(0, 0).id);
    doc.edit('Join', () => mergeAtom(doc, w, a));
    expect(doc.shapes.get(s)!.pin?.ref[0]).toBe(w);
  });
});

describe('arrow text with Fit Arrow to Text (batch #819)', () => {
  function arrowWithText(len: number, at: number) {
    const doc = new Doc();
    doc.style = { ...doc.style, scheme: { fit: true } };
    const ids = doc.edit('Build', () => {
      const r = doc.addArrow(reactionArrow({ x: 0, y: 0 }, { x: len, y: 0 })).id;
      const c = doc.addCaption({ x: at, y: -6, runs: [{ text: 'NaOH' }], justify: 'left' }).id;
      doc.updateArrow(r, { step: { reactants: [], products: [], above: ['c' + c], below: [] } });
      return { r, c };
    });
    return { doc, ...ids };
  }

  it('keeps text centred along a fitted arrow that is longer than its text needs', () => {
    const { doc, r, c } = arrowWithText(200, 5);
    doc.edit('Arrow Text Alignment', () => lineUpText(doc, TEXT, doc.arrows.get(r)!));
    const sp = spacing(doc.style.bondLength, { ...doc.style.scheme } as never);
    const f = arrowFrame(doc.arrows.get(r)!);
    const q = inFrame(f, TEXT.captionBox(doc.captions.get(c)!));
    const want = fittedLength(20, 6, doc.style.bondLength, { ...sp, fit: true } as never);
    // its middle at the middle of the space left after the fitted length, from the lead-in
    expect(q.t1).toBeCloseTo(sp.lead + (200 - want) / 2, 3);
  });

  it('lines up text a shortened arrow no longer reaches instead of leaving it behind', () => {
    const { doc, r, c } = arrowWithText(300, 240);
    doc.edit('Fit', () => fitArrowToText(doc, TEXT, doc.arrows.get(r)!));
    const now = doc.arrows.get(r)!;
    expect(now.head.x).toBeLessThan(150);
    const box = TEXT.captionBox(doc.captions.get(c)!);
    expect(box.x2).toBeLessThan(now.head.x);
  });
});

describe('selection, wheel and 3-D places (batch #819)', () => {
  it('takes an atom\'s bonds out of the selection when Shift+click takes the atom out', () => {
    const doc = new Doc();
    const { a, b, bond } = doc.edit('Build', () => { const a = doc.addAtom(0, 0).id, b = doc.addAtom(L * 3, 0).id; return { a, b, bond: doc.addBond(a, b).id }; });
    const { ed, click } = setup(doc);
    ed.sel = { atoms: new Set([a, b]), bonds: new Set([bond]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    click(doc.atoms.get(a)!, true);
    expect(ed.sel.atoms.has(a)).toBe(false);
    expect(ed.sel.bonds.has(bond)).toBe(false);
    ed.deleteSelection();
    expect(doc.atoms.has(a)).toBe(true);
  });

  it('takes a bond\'s atoms out of the selection when Shift+click takes the bond out', () => {
    const doc = new Doc();
    const { a, b, bond } = doc.edit('Build', () => { const a = doc.addAtom(0, 0).id, b = doc.addAtom(L * 3, 0).id; return { a, b, bond: doc.addBond(a, b).id }; });
    const { ed } = setup(doc);
    ed.sel = { atoms: new Set([a, b]), bonds: new Set([bond]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    priv(ed).toggleSel({ kind: 'bond', id: bond });
    ed.deleteSelection();
    expect(doc.bonds.has(bond)).toBe(true);
  });

  it('pans sideways on Shift+wheel when the system already reports the scroll as sideways', () => {
    const { r, overlay } = setup();
    const ox = r.view.ox, oy = r.view.oy;
    overlay.dispatchEvent(new WheelEvent('wheel', { deltaX: 40, deltaY: 0, shiftKey: true, bubbles: true, cancelable: true }));
    expect(r.view.ox).toBeCloseTo(ox - 40, 6);
    expect(r.view.oy).toBeCloseTo(oy, 6);
    // and once only when both are reported
    overlay.dispatchEvent(new WheelEvent('wheel', { deltaX: 30, deltaY: 30, shiftKey: true, bubbles: true, cancelable: true }));
    expect(r.view.ox).toBeCloseTo(ox - 70, 6);
    expect(r.view.oy).toBeCloseTo(oy, 6);
  });

  /** Two atoms with 3-D places kept from a 3-D turn (ChemDraw's xyz: the reader at −z). */
  function deep() {
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const a = doc.addAtom(0, 0, 6, { depth: 3, xyz: [0, 0, -3] }).id, b = doc.addAtom(L, 0, 6, { depth: -3, xyz: [L, 0, 3] }).id;
      doc.addBond(a, b);
      return [a, b];
    });
    const { ed } = setup(doc);
    ed.sel = { atoms: new Set(ids), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    const inStep = () => ids.every((id) => { const x = doc.atoms.get(id)!; return Math.hypot(x.xyz![0] - x.x, x.xyz![1] - x.y) < 1e-6 && Math.abs(x.xyz![2] + x.depth!) < 1e-6; });
    return { doc, ed, ids, inStep };
  }

  it('turns atoms\' 3-D places with Rotate', () => {
    const { ed, inStep } = deep();
    ed.rotateBy(90);
    expect(inStep()).toBe(true);
  });

  it('mirrors atoms\' 3-D places with Flip Horizontal', () => {
    const { ed, inStep } = deep();
    ed.flip('h');
    expect(inStep()).toBe(true);
  });

  it('scales atoms\' 3-D places with Scale', () => {
    const { ed, inStep } = deep();
    ed.scaleSelection(2);
    expect(inStep()).toBe(true);
  });
});

describe('orbitals and frames (batch #819)', () => {
  it('turns a dz² ring with the neighbors that turn about its atom', () => {
    const doc = new Doc();
    const { m, x, y, ring } = doc.edit('Build', () => {
      const m = doc.addAtom(0, 0, 26).id, x = doc.addAtom(L, 0).id, y = doc.addAtom(-L, 0).id;
      doc.addBond(m, x); doc.addBond(m, y);
      // a flat ring round the metal's middle, wide across the page
      const ring = doc.addShape({ kind: 'oval', x1: -8, y1: -2, x2: 8, y2: 2, orb: { kind: 'dz2' } as never });
      doc.updateShape(ring.id, { pin: makePin(doc, 'atom', [m], { x: 0, y: 0 }, shapeAxis(ring))! });
      return { m, x, y, ring: ring.id };
    });
    expect(m).toBeDefined();
    // the neighbors turned a quarter turn round the metal
    doc.edit('Turn', () => { doc.updateAtom(x, { x: 0, y: L }); doc.updateAtom(y, { x: 0, y: -L }); });
    const s = doc.shapes.get(ring)!;
    expect(Math.abs(Math.abs(s.rot ?? 0) - 90)).toBeLessThan(1e-6);
  });

  it('moves the contents of an auto-fit frame nested in another once when aligned', () => {
    const doc = new Doc();
    const { a1, a2, cap } = doc.edit('Build', () => {
      const a1 = doc.addAtom(100, 0).id, b1 = doc.addAtom(100 + L, 0).id; doc.addBond(a1, b1);
      const a2 = doc.addAtom(160, 0).id, b2 = doc.addAtom(160 + L, 0).id; doc.addBond(a2, b2);
      const cap = doc.addCaption({ x: 0, y: 60, runs: [{ text: 'X' }], justify: 'left' }).id;
      return { a1, a2, cap };
    });
    const none = { bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    const inner = doc.edit('Frame', () => doc.addShape(frameAround(doc, { ...none, atoms: new Set([a1]) }, POINTS, 4)!).id);
    const outer = doc.edit('Frame', () => doc.addShape(frameAround(doc, { ...none, atoms: new Set([a1, a2]), shapes: new Set([inner]) }, POINTS, 8)!).id);
    const { ed } = setup(doc);
    ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set([cap]), arrows: new Set(), shapes: new Set([outer, inner]) };
    const x1 = doc.atoms.get(a1)!.x, x2 = doc.atoms.get(a2)!.x;
    expect(ed.align('left')).toBe(true);
    const d1 = doc.atoms.get(a1)!.x - x1, d2 = doc.atoms.get(a2)!.x - x2;
    expect(d2).toBeLessThan(-1);
    expect(d1).toBeCloseTo(d2, 6);
  });
});
