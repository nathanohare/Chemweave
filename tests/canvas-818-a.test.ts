// @vitest-environment jsdom
//
// Canvas editor fixes (batch #818): a hotkey after the hovered bond was deleted, a new variable
// attachment that a drag moves at once, and highlight effects painted only in their own layer
// when objects are put in order.

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { qmBonds } from '../src/chem/qm-bonds';
import { openTurn3d } from '../src/ui/turn3d-dialog';
import { Toolboxes } from '../src/ui/toolboxes';
import { makePin } from '../src/chem/pins';
import { snapshot, transform } from '../src/editor/arrange';
import { ArrangeDialog } from '../src/ui/arrange-dialog';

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
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const a = r.toScreen(from), b = r.toScreen(to);
    overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true }));
    overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true }));
    for (let i = 1; i <= 5; i++) {
      const x = a.x + (b.x - a.x) * i / 5, y = a.y + (b.y - a.y) * i / 5;
      overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, buttons: 1, bubbles: true }));
    }
    overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x, clientY: b.y, button: 0, bubbles: true }));
  };
  return { doc, ed, r, drag };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (o: unknown): any => o;

describe('canvas editor (batch #818)', () => {
  it('takes Space and Tab after the hovered bond was deleted without an error', () => {
    const doc = new Doc();
    const { a, b, c, bond } = doc.edit('Build', () => {
      const a = doc.addAtom(0, 0).id, b = doc.addAtom(14.4, 0).id, c = doc.addAtom(28.8, 0).id;
      const bond = doc.addBond(a, b).id;
      doc.addBond(b, c);
      return { a, b, c, bond };
    });
    const { ed } = setup(doc);
    // the keyboard highlight on an atom, the pointer over a bond; then both go
    priv(ed).hover = { kind: 'bond', id: bond };
    ed.setKeyHot({ kind: 'atom', id: a });
    doc.edit('Delete', () => { doc.removeBond(bond); doc.removeAtom(a); });
    expect(doc.bonds.has(bond)).toBe(false);
    for (const key of [' ', 'Tab']) {
      ed.setKeyHot({ kind: 'atom', id: a });
      priv(ed).hover = { kind: 'bond', id: bond };
      expect(() => priv(ed).onKey(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : 'Tab' }))).not.toThrow();
    }
    expect(ed.hotspot()).toBeNull();
    expect(doc.atoms.has(b) && doc.atoms.has(c)).toBe(true);
  });

  it('moves a new variable attachment with a drag straight after it is drawn', () => {
    const doc = new Doc();
    doc.edit('Build', () => {
      const L = 14.4, ring: number[] = [];
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(L * Math.cos(i * Math.PI / 3), L * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], i % 2 ? 1 : 2);
    });
    const { ed, drag } = setup(doc);
    ed.setTool('bond-variable');
    const before = new Set(doc.atoms.keys());
    drag({ x: 60, y: 0 }, { x: 0, y: 0 });
    const added = [...doc.atoms.keys()].filter((id) => !before.has(id));
    expect(added.length).toBe(2);
    const from = doc.atoms.get(added.find((id) => !doc.atoms.get(id)!.variable)!)!;
    const start = { x: from.x, y: from.y };
    ed.setTool('select');
    // the new bond is picked: a drag on it takes it along
    drag({ x: 40, y: 0 }, { x: 40, y: 20 });
    const now = doc.atoms.get(from.id)!;
    expect(now.y - start.y).toBeCloseTo(20, 3);
  });

  it('paints a highlight with effects only in its own structure layer when objects are put in order', () => {
    const doc = new Doc();
    const { s1, s2 } = doc.edit('Build', () => {
      const pair = (x: number) => {
        const p = doc.addAtom(x, 0), q = doc.addAtom(x + 14.4, 0);
        const b = doc.addBond(p.id, q.id);
        doc.updateBond(b.id, { highlight: '#ffcc00', hl: { glow: true } });
        return [p.id, q.id];
      };
      const s1 = pair(0);
      const c = doc.addCaption({ x: 40, y: 0, runs: [{ text: 'Text' }], justify: 'left' }).id;
      const s2 = pair(80);
      // back to front: one structure, the text, the other structure
      doc.updateAtom(s1[0], { stack: 0 }); doc.updateAtom(s1[1], { stack: 0 });
      doc.updateCaption(c, { stack: 1 });
      doc.updateAtom(s2[0], { stack: 2 }); doc.updateAtom(s2[1], { stack: 2 });
      return { s1, s2 };
    });
    const { r } = setup(doc);
    const painted: number[][] = [];
    const fx = vi.spyOn(priv(r), 'highlightFx').mockImplementation((...args: unknown[]) => {
      painted.push((args[1] as { lit: { a1: number }[] }).lit.map((b) => b.a1));
      return { fx: {} };
    });
    r.drawDocument(ctx as CanvasRenderingContext2D, doc);
    fx.mockRestore();
    // each layer paints the one highlight on its own structure
    expect(painted).toEqual([[s1[0]], [s2[0]]]);
  });
});

describe('a freeform being drawn when the drawing is put away (batch #818)', () => {
  it('ends in its own drawing, not in the one shown next', () => {
    const { doc, ed, r } = setup();
    ed.setTool('shape-freeform');
    const click = (p: { x: number; y: number }) => {
      const a = r.toScreen(p);
      r.overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true }));
      r.overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true }));
      r.overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: a.x, clientY: a.y, button: 0, bubbles: true }));
    };
    click({ x: 0, y: 0 }); click({ x: 40, y: 0 }); click({ x: 40, y: 40 });
    expect(priv(ed).pen?.at.length).toBe(3);
    // another tab comes to the front: its drawing fills the editor's, and its tool is chosen
    ed.finishUnfinished();
    expect(doc.shapes.size).toBe(1);
    doc.swap(new Doc());
    ed.setTool('select');
    expect(doc.shapes.size).toBe(0);
  });
});

describe('energy diagram geometries (batch #818)', () => {
  it('bonds the two atoms of H2', () => {
    // H–H equilibrium bond length 0.741 Å (NIST Computational Chemistry Comparison and Benchmark
    // Database, experimental geometry of H2; CRC Handbook of Chemistry and Physics, 0.74144 Å)
    const h2 = [{ el: 'H', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.741, y: 0, z: 0 }];
    expect(qmBonds(h2).map((b) => [b.i, b.j, b.order, b.partial])).toEqual([[0, 1, 1, false]]);
    // two hydrogens 1.5 Å apart are not bonded
    expect(qmBonds([h2[0], { ...h2[1], x: 1.5 }])).toEqual([]);
  });
});

describe('3-D Rotation window (batch #818)', () => {
  it('steps Shift+arrow on from the angle the slider shows after a typed angle past 180°', async () => {
    (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    const host = {
      prepare: async () => ({ notes: [], set: () => 0, keep: () => {}, cancel: () => {} }),
      side: () => 'right' as const,
    };
    void openTurn3d(host, 'flat');
    await new Promise((r) => setTimeout(r, 0));
    const box = document.querySelector<HTMLInputElement>('#turn3d-x')!;
    const slider = box.previousElementSibling as HTMLInputElement;
    box.value = '450';
    box.dispatchEvent(new Event('input'));
    expect(slider.value).toBe('90');
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, cancelable: true }));
    expect(slider.value).toBe('105');
    expect(box.value).toBe('105');
    document.querySelector('dialog')?.remove();
  });
});

describe('side panel edge (batch #818)', () => {
  it('saves no height when the browser calls the drag off', () => {
    let saved: { stripHeight?: number } = { stripHeight: 300 };
    const f = document.createElement('div'), body = document.createElement('div');
    f.dataset.dock = 'bottom';
    f.append(body);
    document.body.append(f);
    body.getBoundingClientRect = () => ({ height: 300 }) as DOMRect;
    priv(Toolboxes.prototype).stripEdge.call({ hooks: { get: () => saved, set: (s: typeof saved) => { saved = s; } } }, f, body);
    const edge = f.querySelector<HTMLElement>('.tb-strip-edge')!;
    edge.setPointerCapture = () => {};
    const ev = (type: string, y: number) => new PointerEvent(type, { clientY: y, button: 0, pointerId: 1 });
    edge.dispatchEvent(ev('pointerdown', 500));
    edge.dispatchEvent(ev('pointermove', 400));
    edge.dispatchEvent(ev('pointercancel', 400));
    expect(saved.stripHeight).toBe(300);
    expect(f.style.getPropertyValue('--strip-h')).toBe('300px');
    // a drag that ends with the button let go is kept
    edge.dispatchEvent(ev('pointerdown', 500));
    edge.dispatchEvent(ev('pointerup', 450));
    expect(saved.stripHeight).toBe(350);
  });
});

describe('flipping a curved arrow stuck to a structure (batch #818)', () => {
  it('bends it the other way once when its stuck end is on the mirror line', () => {
    const doc = new Doc();
    const { r } = doc.edit('Build', () => {
      const a = doc.addAtom(-14.4, 0).id, b = doc.addAtom(0, 8).id, c = doc.addAtom(14.4, 0).id;
      doc.addBond(a, b); doc.addBond(b, c);
      const tail = { x: 0, y: 8 };
      const r = doc.addArrow({
        tail, head: { x: -20, y: 20 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: Math.PI / 3, headLength: 6, headWidth: 1.5,
      }).id;
      doc.updateArrow(r, { pin: { tail: makePin(doc, 'atom', [b], tail)! } });
      return { r };
    });
    const ids = (m: Map<number, unknown>) => new Set(m.keys());
    const snap = snapshot(doc, { atoms: ids(doc.atoms), bonds: ids(doc.bonds), captions: new Set(), arrows: new Set([r]), shapes: new Set() }, { captionBox: () => ({ x1: 0, y1: 0, x2: 0, y2: 0 }) } as never);
    // turned over left to right about x = 0, where the stuck end is
    doc.edit('Flip Horizontal', () => transform(doc, snap, (p) => ({ x: -p.x, y: p.y }), true));
    const now = doc.arrows.get(r)!;
    // an arrow's sweep is in radians and is kept under one whole turn
    expect(now.sweep).toBeCloseTo(-Math.PI / 3, 12);
    expect(now.head.x).toBeCloseTo(20, 9);
    expect(now.tail.x).toBeCloseTo(0, 9);
    expect(now.tail.y).toBeCloseTo(8, 9);
    expect(now.pin?.tail).toBeDefined();
    // and it stays stuck: moving the structure takes the end along
    doc.edit('Move', () => doc.moveAtoms(new Set(doc.atoms.keys()), 10, 0));
    expect(doc.arrows.get(r)!.tail.x).toBeCloseTo(10, 6);
  });
});

describe('Arrange Scheme (batch #818)', () => {
  it('takes back nothing on Cancel or the next layout after a layout that changed nothing', () => {
    (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    (HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
    let undos = 0;
    const got: (boolean | 'unchanged')[] = ['unchanged', true, 'unchanged'];
    new ArrangeDialog({ apply: () => got.shift()!, undo: () => { undos++; } }).open();
    const d = document.querySelector<HTMLDialogElement>('dialog')!;
    const tiles = [...d.querySelectorAll<HTMLButtonElement>('.arrange-tile')];
    tiles[0].click(); // laid out that way already: no step
    expect(d.querySelector('.error')).toBeNull();
    tiles[1].click(); // the next layout: nothing to take back first
    expect(undos).toBe(0);
    tiles[2].click(); // this one takes back the step the last one made
    expect(undos).toBe(1);
    [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(undos).toBe(1);
  });

  it('says a layout that changes nothing made no step', () => {
    const doc = new Doc();
    doc.edit('Build', () => {
      const a = doc.addAtom(0, 0).id, b = doc.addAtom(14.4, 0).id;
      doc.addBond(a, b);
      const c = doc.addAtom(100, 0).id, e = doc.addAtom(114.4, 0).id;
      doc.addBond(c, e);
      doc.addArrow({ tail: { x: 30, y: 0 }, head: { x: 80, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
    });
    const { ed } = setup(doc);
    ed.selectAll();
    expect(ed.arrangeScheme({ kind: 'line', perRow: 3, anticlockwise: false, reagentArrows: false, forked: false })).toBe(true);
    const top = doc.topStep;
    expect(ed.arrangeScheme({ kind: 'line', perRow: 3, anticlockwise: false, reagentArrows: false, forked: false })).toBe('unchanged');
    expect(doc.topStep).toBe(top);
  });
});
