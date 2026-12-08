// @vitest-environment jsdom
//
// Canvas fixes (batch #819, review fixes, part A): atoms' kept 3-D places moved with every move
// of them (Move, Join, a pasted drawing fitted, a slide resized); things stuck to a structure
// kept stuck through Rotate, Flip, Scale and a slide resized; Shift+click taking a bond out of a
// larger selection (Delete leaves it) and leaving an atom picked on its own; Shift+wheel by the
// larger amount and in pages; Join next to a multicentre point and with a pin naming both atoms;
// a dz² ring's frame kept in a saved file.

import { describe, it, expect } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { makePin, pinPoint, shapeAxis } from '../src/chem/pins';
import { fitPasted } from '../src/io/fit-drawing';
import { joinAtoms } from '../src/chem/join';
import { Deck, STANDARD } from '../src/deck/deck';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

window.requestAnimationFrame = () => 0;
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
const all = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set(doc.captions.keys()), arrows: new Set(doc.arrows.keys()), shapes: new Set(doc.shapes.keys()) });
/** A kept 3-D place in step with the atom (ChemDraw's xyz: the reader at −z). */
const inStep = (doc: Doc, id: number) => {
  const a = doc.atoms.get(id)!;
  return Math.hypot(a.xyz![0] - a.x, a.xyz![1] - a.y) < 1e-6 && Math.abs(a.xyz![2] + a.depth!) < 1e-6;
};

describe('3-D places kept in step with their atoms (batch #819 review)', () => {
  it('moves an atom\'s 3-D place when the atom is moved', () => {
    const doc = new Doc();
    const a = doc.edit('Build', () => doc.addAtom(10, 20, 6, { depth: 3, xyz: [10, 20, -3] }).id);
    doc.edit('Move', () => doc.moveAtoms([a], 30, -5));
    expect(inStep(doc, a)).toBe(true);
  });

  it('moves the 3-D places of the structure Join slides over', () => {
    const doc = new Doc();
    const { a, b, b2 } = doc.edit('Build', () => {
      const a = doc.addAtom(0, 0).id, a2 = doc.addAtom(L, 0).id, a3 = doc.addAtom(2 * L, 0).id;
      doc.addBond(a, a2); doc.addBond(a2, a3);
      const b = doc.addAtom(100, 50, 6, { depth: 2, xyz: [100, 50, -2] }).id, b2 = doc.addAtom(100 + L, 50, 6, { depth: -2, xyz: [100 + L, 50, 2] }).id;
      doc.addBond(b, b2);
      return { a, b, b2 };
    });
    doc.edit('Join', () => joinAtoms(doc, a, b));
    expect(doc.atoms.has(b2)).toBe(true);
    expect(inStep(doc, b2)).toBe(true);
  });

  it('scales the 3-D places and depths of a pasted drawing fitted to the document\'s bond length', () => {
    const src = new Doc();
    const ids = src.edit('Build', () => {
      const a = src.addAtom(0, 0, 6, { depth: 3, xyz: [0, 0, -3] }).id, b = src.addAtom(L, 0, 6, { depth: -3, xyz: [L, 0, 3] }).id;
      src.addBond(a, b);
      return [a, b];
    });
    fitPasted(src, ACS_1996, 2 * L);
    expect(src.atoms.get(ids[1])!.x).toBeCloseTo(2 * L, 6);
    for (const id of ids) expect(inStep(src, id)).toBe(true);
  });

  it('scales atoms\' 3-D places with the slide when the slide size changes', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    const a = host.edit('A', () => host.addAtom(480, 270, 6, { depth: 4, xyz: [480, 270, -4] }).id);
    const b = host.edit('B', () => host.addAtom(300, 100, 6, { depth: -2, xyz: [300, 100, 2] }).id);
    d.setSize(STANDARD, 'fit');
    expect(inStep(host, a)).toBe(true);
    expect(inStep(host, b)).toBe(true);
  });
});

describe('things stuck to a structure through Rotate, Flip, Scale and a slide resized (batch #819 review)', () => {
  /** A chain with a charge stuck far off its first atom (further than a hand may move one and keep it stuck). */
  function charged(withArrow = false) {
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(100 + L, 100 - L / 2).id, c = doc.addAtom(100 + 2 * L, 100).id;
      doc.addBond(a, b); doc.addBond(b, c);
      const s = doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: 98, y1: 98 + 2.2 * L, x2: 102, y2: 102 + 2.2 * L } as Omit<Shape, 'id'>);
      doc.updateShape(s.id, { pin: makePin(doc, 'atom', [a], centre(s))! });
      let r: number | undefined;
      if (withArrow) {
        // an electron-pushing arrow whose tail is stuck to the last atom, a little way off
        const tail = { x: 100 + 2 * L, y: 100 + 0.6 * L };
        const arrow = doc.addArrow({ tail, head: { x: 100 + 2 * L, y: 100 + 3 * L }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as Omit<Arrow, 'id'>);
        doc.updateArrow(arrow.id, { pin: { tail: makePin(doc, 'atom', [c], tail)! } });
        r = arrow.id;
      }
      return { a, b, c, s: s.id, r };
    });
    const { ed } = setup(doc);
    ed.sel = all(doc);
    /** Still stuck, where its pin holds it. */
    const stuck = () => {
      const s = doc.shapes.get(ids.s)!;
      if (!s.pin) return false;
      const p = pinPoint(doc, s.pin)!;
      return Math.hypot(p.x - centre(s).x, p.y - centre(s).y) < 1e-3;
    };
    /** And it goes with its atoms when they move afterward. */
    const follows = () => {
      const before = centre(doc.shapes.get(ids.s)!);
      doc.edit('Move', () => doc.moveAtoms([ids.a, ids.b, ids.c], 7, 3));
      const after = centre(doc.shapes.get(ids.s)!);
      return Math.abs(after.x - before.x - 7) < 1e-3 && Math.abs(after.y - before.y - 3) < 1e-3;
    };
    return { doc, ed, ...ids, stuck, follows };
  }

  it('keeps a charge stuck far off its atom stuck through Rotate', () => {
    const t = charged();
    t.ed.rotateBy(90);
    expect(t.stuck()).toBe(true);
    expect(t.follows()).toBe(true);
  });

  it('keeps a charge stuck far off its atom stuck through Flip Horizontal', () => {
    const t = charged();
    t.ed.flip('h');
    expect(t.stuck()).toBe(true);
    expect(t.follows()).toBe(true);
  });

  it('keeps a charge stuck far off its atom stuck through Scale', () => {
    const t = charged();
    t.ed.scaleSelection(2);
    expect(t.stuck()).toBe(true);
    expect(t.follows()).toBe(true);
  });

  it('keeps an arrow\'s end stuck to its atom through Scale', () => {
    const t = charged(true);
    t.ed.scaleSelection(2);
    const r = t.doc.arrows.get(t.r!)!;
    expect(r.pin?.tail).toBeDefined();
    const p = pinPoint(t.doc, r.pin!.tail!)!;
    expect(Math.hypot(p.x - r.tail.x, p.y - r.tail.y)).toBeLessThan(1e-3);
  });

  it('keeps a charge stuck far off its atom stuck when the slide size changes', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    const { a, b, s } = host.edit('Build', () => {
      const a = host.addAtom(480, 270).id, b = host.addAtom(480 + L, 270).id;
      host.addBond(a, b);
      const s = host.addShape({ kind: 'symbol', symbol: 'Plus', x1: 478, y1: 268 + 2.2 * L, x2: 482, y2: 272 + 2.2 * L } as Omit<Shape, 'id'>);
      host.updateShape(s.id, { pin: makePin(host, 'atom', [a], centre(s))! });
      return { a, b, s: s.id };
    });
    d.setSize(STANDARD);
    // (the next change puts what is stuck back in place: it goes with its atom, not taken as moved by hand)
    const before = centre(host.shapes.get(s)!);
    host.edit('Move', () => host.moveAtoms([a, b], 0, 0.5));
    const sh = host.shapes.get(s)!;
    expect(centre(sh).y - before.y).toBeCloseTo(0.5, 3);
    expect(sh.pin).toBeDefined();
    const p = pinPoint(host, sh.pin!)!;
    expect(Math.hypot(p.x - centre(sh).x, p.y - centre(sh).y)).toBeLessThan(1e-3);
  });
});

describe('Shift+click taking a bond out of a larger selection (batch #819 review)', () => {
  it('leaves a bond taken out of a selected ring when Delete removes the rest', () => {
    const doc = new Doc();
    const { ring, bonds } = doc.edit('Build', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(100 + L * Math.cos((i * Math.PI) / 3), 100 + L * Math.sin((i * Math.PI) / 3)).id);
      const bonds = ring.map((id, i) => doc.addBond(id, ring[(i + 1) % 6]).id);
      return { ring, bonds };
    });
    const { ed } = setup(doc);
    ed.sel = all(doc);
    priv(ed).toggleSel({ kind: 'bond', id: bonds[0] });
    ed.deleteSelection();
    expect(doc.bonds.has(bonds[0])).toBe(true);
    expect(doc.atoms.has(ring[0]) && doc.atoms.has(ring[1])).toBe(true);
    expect(doc.bonds.size).toBe(1);
    expect(doc.atoms.size).toBe(2);
  });

  it('leaves a bond taken out of a selected chain when Delete removes the rest', () => {
    const doc = new Doc();
    const { a, b, c, ab, bc } = doc.edit('Build', () => {
      const a = doc.addAtom(0, 0).id, b = doc.addAtom(L, 0).id, c = doc.addAtom(2 * L, 0).id;
      return { a, b, c, ab: doc.addBond(a, b).id, bc: doc.addBond(b, c).id };
    });
    const { ed } = setup(doc);
    ed.sel = all(doc);
    priv(ed).toggleSel({ kind: 'bond', id: ab });
    ed.deleteSelection();
    expect(doc.bonds.has(ab)).toBe(true);
    expect(doc.atoms.has(a) && doc.atoms.has(b)).toBe(true);
    expect(doc.bonds.has(bc)).toBe(false);
    expect(doc.atoms.has(c)).toBe(false);
  });

  it('keeps an atom picked on its own selected when a bond added to it is taken out again', () => {
    const doc = new Doc();
    const { a, b, ab } = doc.edit('Build', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(100 + 3 * L, 100).id;
      return { a, b, ab: doc.addBond(a, b).id };
    });
    const { ed, click } = setup(doc);
    click(doc.atoms.get(a)!);
    expect([...ed.sel.atoms]).toEqual([a]);
    priv(ed).toggleSel({ kind: 'bond', id: ab });
    priv(ed).toggleSel({ kind: 'bond', id: ab });
    expect(ed.sel.atoms.has(a)).toBe(true);
    expect(ed.sel.atoms.has(b)).toBe(false);
    ed.deleteSelection();
    expect(doc.atoms.has(a)).toBe(false);
    expect(doc.atoms.has(b)).toBe(true);
  });
});

describe('Shift+wheel (batch #819 review)', () => {
  it('pans sideways by the larger of the two amounts reported', () => {
    const { r, overlay } = setup();
    const ox = r.view.ox, oy = r.view.oy;
    overlay.dispatchEvent(new WheelEvent('wheel', { deltaX: 10, deltaY: 40, shiftKey: true, bubbles: true, cancelable: true }));
    expect(r.view.ox).toBeCloseTo(ox - 40, 6);
    expect(r.view.oy).toBeCloseTo(oy, 6);
  });

  it('pans a window\'s width for each page the wheel reports', () => {
    const { r, overlay } = setup();
    r.resize(500, 300, 1);
    const ox = r.view.ox, oy = r.view.oy;
    overlay.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, deltaMode: 2, shiftKey: true, bubbles: true, cancelable: true }));
    expect(r.view.ox).toBeCloseTo(ox - 500, 6);
    expect(r.view.oy).toBeCloseTo(oy, 6);
  });
});

describe('Join beside multicentre points and pins (batch #819 review)', () => {
  it('does not put a metal in the multicentre point it is bonded to when a ring carbon is joined onto it', () => {
    const doc = new Doc();
    const { ring, x, m } = doc.edit('Build', () => {
      const ring = Array.from({ length: 5 }, (_, i) => doc.addAtom(100 + L * Math.cos((i * 2 * Math.PI) / 5), 100 + L * Math.sin((i * 2 * Math.PI) / 5)).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 5]));
      const x = doc.addAtom(100, 100, 0, { multi: [...ring], ringOf: [...ring] }).id;
      const m = doc.addAtom(100, 100 - 2 * L, 26).id;
      doc.addBond(x, m);
      return { ring, x, m };
    });
    doc.edit('Join', () => joinAtoms(doc, m, ring[0]));
    const xa = doc.atoms.get(x);
    expect(xa?.multi ?? []).not.toContain(m);
    expect(doc.atoms.has(ring[0])).toBe(false);
  });

  it('frames a pin that named both joined atoms afresh, without the one removed', () => {
    const doc = new Doc();
    const { k, d, s } = doc.edit('Build', () => {
      const k = doc.addAtom(0, 0).id, n = doc.addAtom(L, -L / 2).id, d = doc.addAtom(2 * L, 0).id;
      doc.addBond(k, n); doc.addBond(n, d);
      const s = doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: -2, y1: 8, x2: 2, y2: 12 } as Omit<Shape, 'id'>);
      const pin = makePin(doc, 'atom', [k], centre(s))!;
      expect(pin.ref).toContain(d);
      doc.updateShape(s.id, { pin });
      return { k, d, s: s.id };
    });
    doc.edit('Join', () => joinAtoms(doc, k, d));
    expect(doc.atoms.has(d)).toBe(false);
    const sh = doc.shapes.get(s)!;
    expect(sh.pin).toBeDefined();
    expect(sh.pin!.ref).not.toContain(d);
    expect(sh.pin!.ref[0]).toBe(k);
  });
});

describe('a dz² ring saved and opened again (batch #819 review)', () => {
  it('still turns with the neighbors turning about its atom after a save and reopen', () => {
    const doc = new Doc();
    const { x, y, ring } = doc.edit('Build', () => {
      const m = doc.addAtom(100, 100, 26).id, x = doc.addAtom(100 + L, 100).id, y = doc.addAtom(100 - L, 100).id;
      doc.addBond(m, x); doc.addBond(m, y);
      const ring = doc.addShape({ kind: 'oval', x1: 92, y1: 98, x2: 108, y2: 102, orb: { kind: 'dz2' } as never });
      doc.updateShape(ring.id, { pin: makePin(doc, 'atom', [m], { x: 100, y: 100 }, shapeAxis(ring))! });
      return { m, x, y, ring: ring.id };
    });
    // turned a quarter turn before saving
    doc.edit('Turn', () => { doc.updateAtom(x, { x: 100, y: 100 + L }); doc.updateAtom(y, { x: 100, y: 100 - L }); });
    expect(Math.abs(Math.abs(doc.shapes.get(ring)!.rot ?? 0) - 90)).toBeLessThan(1e-6);
    const back = readCdxml(writeCdxml(doc)).doc;
    const oval = [...back.shapes.values()].find((s) => s.kind === 'oval')!;
    expect(oval.pin?.turn).toBeDefined();
    const fe = [...back.atoms.values()].find((a) => a.z === 26)!;
    const [nx, ny] = back.neighbors(fe.id).map((a) => a.id);
    // and turned back again after opening it
    back.edit('Turn', () => {
      const p = back.atoms.get(nx)!;
      back.updateAtom(nx, { x: fe.x + (p.y - fe.y), y: fe.y - (p.x - fe.x) });
      const q = back.atoms.get(ny)!;
      back.updateAtom(ny, { x: fe.x + (q.y - fe.y), y: fe.y - (q.x - fe.x) });
    });
    const rot = back.shapes.get(oval.id)!.rot ?? 0;
    expect(Math.min(Math.abs(rot), Math.abs(Math.abs(rot) - 180))).toBeLessThan(1e-6);
  });
});
