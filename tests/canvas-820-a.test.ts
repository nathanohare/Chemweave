// @vitest-environment jsdom
//
// Canvas fixes (batch #820, part A): each test fails on the code before its fix. Restyling a
// drawing with atoms drawn on top of each other, hit tests in the middle of very long bonds, OS/2
// bitmaps' sizes, Alt+click on locked structures that ends without the button being let go.

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { applyStyle } from '../src/drawing-styles';
import { typicalBondLength } from '../src/io/fit-drawing';
import { rasterSize } from '../src/render/image-header';
import { emptyTable, mergeDown } from '../src/table';
import { kindOf } from '../src/morph/kind';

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

describe('Restyle with atoms drawn on top of each other', () => {
  it('keeps every coordinate a number when the only bond has no length', () => {
    const doc = new Doc();
    doc.edit('Atoms', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(100, 100).id;
      doc.addBond(a, b, 1);
    });
    doc.edit('Style', () => applyStyle(doc, { ...doc.style, bondLength: 20 }, 'restyle'));
    for (const a of doc.atoms.values()) {
      expect(Number.isFinite(a.x)).toBe(true);
      expect(Number.isFinite(a.y)).toBe(true);
    }
  });

  it('goes by the bonds that have a length when some have none', () => {
    // three zero-length bonds and two 10 pt ones: the median of all five is 0
    const doc = new Doc();
    doc.edit('Atoms', () => {
      const c = doc.addAtom(0, 0).id;
      for (let i = 0; i < 3; i++) doc.addBond(c, doc.addAtom(0, 0).id, 1);
      doc.addBond(c, doc.addAtom(10, 0).id, 1);
      doc.addBond(c, doc.addAtom(-10, 0).id, 1);
    });
    doc.edit('Style', () => applyStyle(doc, { ...doc.style, bondLength: 20 }, 'restyle'));
    const xs = [...doc.atoms.values()].map((a) => a.x);
    expect(xs.every(Number.isFinite)).toBe(true);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(40, 6);
    expect(typicalBondLength(doc)).toBeCloseTo(20, 6);
  });
});

describe('Hit tests on bonds longer than 200 pt', () => {
  it('finds a 600 pt bond at its middle', () => {
    const doc = new Doc();
    let bond = 0;
    doc.edit('Bond', () => { bond = doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(600, 0).id, 1).id; });
    expect(doc.bondsNear({ x: 300, y: 1 }, 3).map((b) => b.id)).toContain(bond);
    // and not far from it
    expect(doc.bondsNear({ x: 300, y: 100 }, 3).map((b) => b.id)).not.toContain(bond);
  });

  it('finds it again after it moved (the list of long bonds follows the drawing)', () => {
    const doc = new Doc();
    let bond = 0, a2 = 0;
    doc.edit('Bond', () => { a2 = doc.addAtom(600, 0).id; bond = doc.addBond(doc.addAtom(0, 0).id, a2, 1).id; });
    expect(doc.bondsNear({ x: 300, y: 0 }, 3).map((b) => b.id)).toContain(bond);
    // (now straight down from the first atom)
    doc.edit('Move', () => doc.updateAtom(a2, { x: 0, y: 600 }));
    expect(doc.bondsNear({ x: 300, y: 0 }, 3).map((b) => b.id)).not.toContain(bond);
    expect(doc.bondsNear({ x: 1, y: 300 }, 3).map((b) => b.id)).toContain(bond);
  });
});

describe('Pictures: an OS/2 bitmap (BITMAPCOREHEADER) has its own size', () => {
  it('reads the width and height as 16-bit words', () => {
    // BITMAPFILEHEADER (14 bytes) then a 12-byte BITMAPCOREHEADER: size, width and height (WORDs),
    // planes, bits per pixel (Microsoft, BITMAPCOREHEADER structure); 3 × 2 pixels at 24 bits
    const b = new Uint8Array(26 + 2 * 12);
    const dv = new DataView(b.buffer);
    b[0] = 0x42; b[1] = 0x4d;
    dv.setUint32(2, b.length, true);
    dv.setUint32(10, 26, true);
    dv.setUint32(14, 12, true);
    dv.setUint16(18, 3, true);
    dv.setUint16(20, 2, true);
    dv.setUint16(22, 1, true);
    dv.setUint16(24, 24, true);
    expect(rasterSize(b, 'image/bmp')).toEqual({ w: 3, h: 2 });
  });
});

describe('Alt+click on a locked structure', () => {
  const chain = (doc: Doc) => doc.edit('Chain', () => { doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(114.4, 100).id, 1); });

  it('locks again when the press is taken away before the button is let go', () => {
    const doc = new Doc();
    chain(doc);
    const { ed, ev } = setup(doc);
    ed.structuresLocked = true;
    ev('pointermove', { x: 100, y: 100 }, { altKey: true });
    ev('pointerdown', { x: 100, y: 100 }, { altKey: true, button: 0, buttons: 1 });
    ev('pointercancel', { x: 100, y: 100 }, { altKey: true });
    expect(ed.structuresLocked).toBe(true);
  });

  it('locks again when the press turns into a pinch', () => {
    const doc = new Doc();
    chain(doc);
    const { ed, ev } = setup(doc);
    ed.structuresLocked = true;
    ev('pointermove', { x: 100, y: 100 }, { altKey: true });
    ev('pointerdown', { x: 100, y: 100 }, { altKey: true, button: 0, buttons: 1 });
    ed.abandonPress();
    expect(ed.structuresLocked).toBe(true);
  });
});

describe('A link in text covered by a shape put in front of it', () => {
  const linked = (front: boolean) => {
    const doc = new Doc();
    doc.edit('Text', () => {
      const c = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'Example', link: 'https://example.org/' }], justify: 'left' } as never).id;
      const s = doc.addShape({ kind: 'rect', filled: true, x1: 60, y1: 60, x2: 260, y2: 160 } as never).id;
      doc.updateCaption(c, { stack: front ? 1 : 0 });
      doc.updateShape(s, { stack: front ? 0 : 1 });
    });
    return setup(doc).ed;
  };

  it('does not open from under the shape', () => {
    expect(linked(false).captionLinkAt({ x: 101.5, y: 97 })).toBeNull();
  });

  it('opens when the text is in front', () => {
    expect(linked(true).captionLinkAt({ x: 101.5, y: 97 })).toBe('https://example.org/');
  });
});

describe('Tab in the last cell of a table whose last cell is merged down to the bottom row', () => {
  it('adds a row and goes to its first cell', () => {
    // one column, its two cells merged into one: the last cell starts in the first row
    const doc = new Doc();
    let id = 0;
    doc.edit('Table', () => { id = doc.addShape({ kind: 'table', x1: 50, y1: 50, x2: 150, y2: 100, table: mergeDown(emptyTable(2, 1, 10), 0, 0) } as never).id; });
    const { ed } = setup(doc);
    ed.editTable(id, { r: 0, c: 0 });
    const priv = ed as unknown as { captionEd: { onKey(e: KeyboardEvent): void }; tablePart: { part: unknown } | null };
    expect(() => priv.captionEd.onKey(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }))).not.toThrow();
    expect(doc.shapes.get(id)!.table!.rows.length).toBe(3);
    expect(priv.tablePart?.part).toEqual({ r: 2, c: 0 });
  });
});

describe('Typing in the label of a charged labelled carbon', () => {
  it('draws no bare-carbon charge beside the label being typed', () => {
    // a methyl cation drawn with its label, CH3+
    const doc = new Doc();
    let c = 0;
    doc.edit('Atom', () => { c = doc.addAtom(100, 100, 6, { label: 'CH3', charge: 1 }).id; });
    const { r } = setup(doc);
    const priv = r as unknown as { drawStructures(...a: unknown[]): boolean; drawCarbonCharge(...a: unknown[]): string };
    const spy = vi.spyOn(priv, 'drawCarbonCharge');
    const g = document.createElement('canvas').getContext('2d');
    r.hiddenLabel = c;
    priv.drawStructures(g, doc, { x1: 0, y1: 0, x2: 300, y2: 300 }, [...doc.atoms.values()], [], null);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('Editing part of a long structure with a gradient highlight', () => {
  it('paints again every tile the whole highlight covers', () => {
    // a 41-atom chain, 576 pt long, every atom and bond highlighted with a gradient
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Chain', () => {
      for (let i = 0; i <= 40; i++) ids.push(doc.addAtom(i * 14.4, 0, 6, { highlight: '#ffcc00', hl: { fill: 'linear' } }).id);
      for (let i = 0; i < 40; i++) doc.addBond(ids[i], ids[i + 1], 1, 'solid', { highlight: '#ffcc00', hl: { fill: 'linear' } });
    });
    const { r } = setup(doc);
    r.invalidate(doc);
    const priv = r as unknown as { dropTiles(d: Doc, rects: { x1: number; x2: number }[]): void };
    let reach = -Infinity;
    const spy = vi.spyOn(priv, 'dropTiles').mockImplementation((_d, rects) => { for (const b of rects) reach = Math.max(reach, b.x2); });
    // the first atom moves a little: the gradient runs across the whole chain, so its far end is repainted too
    doc.edit('Move', () => doc.updateAtom(ids[0], { y: 2 }));
    r.invalidate(doc);
    expect(spy).toHaveBeenCalled();
    expect(reach).toBeGreaterThanOrEqual(40 * 14.4);
  });
});

describe('Map Atoms reads a label for the bonds it has', () => {
  // (a CO label with two bonds is a ketone's C=O; with three, a carbon with an OH, C–OH: the
  // reading Expand Label gives it, which goes by the number of bonds)
  it('tells a two-bond CO label from a three-bond one', () => {
    const co = { z: 6, label: 'CO', isotope: 0 };
    expect(kindOf(co, 2).key).not.toBe(kindOf(co, 3).key);
    expect(kindOf(co, 3).key).toBe(kindOf({ z: 6, label: 'COH', isotope: 0 }, 3).key);
  });
});
