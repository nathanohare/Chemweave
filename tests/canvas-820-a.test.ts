// @vitest-environment jsdom
//
// Canvas fixes (batch #820, part A): each test fails on the code before its fix (the phosphinine
// test, a guard that P is not held to the four-neighbor rule, passes on both). Restyling a drawing
// with atoms drawn on top of each other, hit tests in the middle of very long bonds, OS/2 bitmaps'
// sizes, Alt+click on locked structures, links under shapes, tables, labels being typed, effects
// highlights, Map Atoms' reading of labels, curved arrows and lone pairs, bond keys, arrow bends,
// arrow text fonts and branching arrows.

import { describe, it, expect, vi } from 'vitest';
import { type Arrow, Doc } from '../src/model';
import { cross, sub } from '../src/geom';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { applyStyle } from '../src/drawing-styles';
import { typicalBondLength } from '../src/io/fit-drawing';
import { rasterSize } from '../src/render/image-header';
import { emptyTable, mergeDown } from '../src/table';
import { kindOf } from '../src/morph/kind';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins, symbolPin, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { makePin, shapeAxis } from '../src/chem/pins';
import { radicalSigns } from '../src/render/radical-dots';
import { arrowPoints } from '../src/objects';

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

/** An electron-pushing arrow from one thing to another, stuck to both (as the curved-arrow tool draws one). */
function push(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  expect(p).not.toBeNull();
  doc.edit('Arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), ...(p.ellipse ? { ellipse: p.ellipse } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}
const reading = (doc: Doc) => readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
const BL = new Doc().style.bondLength;

/**
 * A six-membered ring drawn with aromatic (1.5) bonds, `z` at its first atom, and hydroxide beside
 * it; with `methyl`, a methyl group on that atom too, which is then a cation (an onium).
 */
function ringAndHydroxide(z: number, methyl = false) {
  const doc = new Doc();
  const ids = doc.edit('Build', () => {
    const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(100 + BL * Math.cos((Math.PI * k) / 3), 100 + BL * Math.sin((Math.PI * k) / 3), k ? 6 : z).id);
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1.5));
    if (methyl) { doc.addBond(ring[0], doc.addAtom(100 + BL, 100 - BL, 6).id, 1); doc.updateAtom(ring[0], { charge: 1 }); }
    return { at: ring[0], o: doc.addAtom(100 + 3 * BL, 100, 8, { charge: -1 }).id };
  });
  push(doc, { kind: 'atom', id: ids.o }, { kind: 'atom', id: ids.at });
  return { doc, ...ids };
}

describe('Curved arrows onto an atom of a ring drawn with aromatic bonds', () => {
  it('says once that a benzene carbon would go past its octet', () => {
    // benzene's carbons each have two ring neighbors and one H (OpenStax Organic Chemistry,
    // “Structure and Stability of Benzene”): a fourth bond from hydroxide gives five bonds
    const { doc, at } = ringAndHydroxide(6);
    const r = reading(doc);
    expect(productDrawing(doc, r)).toBeNull();
    const errors = r.issues.filter((i) => i.level === 'error' && i.atoms.includes(at));
    expect(errors).toHaveLength(1);
    expect(errors[0].text).toMatch(/more than an octet/);
  });

  it('stops at the silicon of silabenzene that would be bonded to four atoms', () => {
    // silabenzene's Si has two ring neighbors and an H; a nucleophile adding to it gives a
    // four-coordinate Si outside the aromatic ring (Tokitoh, Acc. Chem. Res. 2004, 37, 86–94)
    const { doc, at } = ringAndHydroxide(14);
    const r = reading(doc);
    expect(productDrawing(doc, r)).toBeNull();
    expect(r.issues).toEqual([expect.objectContaining({ level: 'error', atoms: [at], text: expect.stringContaining('counting its hydrogens') })]);
  });

  it('lets the phosphorus of phosphinine take a fourth bond', () => {
    // a λ⁵-phosphinine's P has four σ bonds in a ring still drawn as aromatic (Mathey, ed.,
    // Phosphorus–Carbon Heterocyclic Chemistry, 2001, on phosphinines): the P of a
    // 1-methylphosphininium ion, with its two ring bonds and a methyl, takes hydroxide as its fourth
    const { doc, at } = ringAndHydroxide(15, true);
    const r = reading(doc);
    productDrawing(doc, r);
    expect(doc.adj.get(at)).toHaveLength(3);
    expect(r.issues.filter((i) => /aromatic ring/.test(i.text))).toEqual([]);
  });
});

describe('Draw Next Intermediate with bar and dot lone pairs on one atom', () => {
  it('keeps the pairs the arrows did not start at', () => {
    // (bromomethane's Br is neutral and has one drawn, so the product shows neutral atoms' pairs too)
    // hydroxide's O has three lone pairs (OpenStax Chemistry 2e, “Lewis Symbols and Structures”);
    // one goes into the new O–C bond of an SN2 step on bromomethane
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      const c = doc.addAtom(100 + 2 * BL, 100, 6).id;
      const br = doc.addAtom(100 + 3 * BL, 100, 35).id;
      doc.addBond(c, br, 1);
      // a pair 4 pt off the O in direction (ux, uy), its two ends 1.12 pt either side across it
      const pair = (symbol: 'LonePair' | 'LonePairBar', ux: number, uy: number) => {
        const s = doc.addShape({ kind: 'symbol', symbol, x1: 100 + 4 * ux - 1.12 * uy, y1: 100 + 4 * uy + 1.12 * ux, x2: 100 + 4 * ux + 1.12 * uy, y2: 100 + 4 * uy - 1.12 * ux } as never);
        const pin = symbolPin(doc, s);
        if (pin) doc.updateShape(s.id, { pin });
        return s.id;
      };
      const bar = pair('LonePairBar', 1, 0);
      pair('LonePair', 0, -1);
      pair('LonePair', 0, 1);
      const x = 100 + 3 * BL, s = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: x - 1.12, y1: 94, x2: x + 1.12, y2: 94 } as never);
      doc.updateShape(s.id, { pin: symbolPin(doc, s)! });
      return { o, c, br, bar };
    });
    push(doc, { kind: 'pair', id: ids.bar }, { kind: 'atom', id: ids.c });
    push(doc, { kind: 'bond', id: doc.bondBetween(ids.c, ids.br)!.id }, { kind: 'atom', id: ids.br });
    const r = reading(doc);
    const out = productDrawing(doc, r)!;
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    const onO = [...out.shapes.values()].filter((s) => s.pin?.on === 'atom' && s.pin.ref[0] === ids.o).map((s) => s.symbol);
    expect(onO.sort()).toEqual(['LonePair', 'LonePair']);
  });
});

describe('Draw Next Intermediate with a lone pair stuck to a bond', () => {
  it('keeps it stuck after its structure is turned to bond', () => {
    // the hydroperoxide anion, HOO⁻, as the nucleophile of an SN2 step on 1-bromopropane (Clayden,
    // Greeves and Warren, Organic Chemistry, 2nd ed., on the α-effect); its OH oxygen is unchanged,
    // and HOO⁻, the smaller structure, is turned to come alongside
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const oh = doc.addAtom(100, 100 + BL, 8).id;
      const o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      doc.addBond(oh, o, 1);
      const c = doc.addAtom(100 + 2 * BL, 100, 6).id;
      const c2 = doc.addAtom(100 + 2.5 * BL, 100 + 0.87 * BL, 6).id;
      const br = doc.addAtom(100 + 3 * BL, 100, 35).id;
      doc.addBond(c, br, 1);
      doc.addBond(c, c2, 1);
      doc.addBond(c2, doc.addAtom(100 + 3.5 * BL, 100 + 0.87 * BL, 6).id, 1);
      const s = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 94, y1: 100 + BL - 1.12, x2: 94, y2: 100 + BL + 1.12 } as never);
      doc.updateShape(s.id, { pin: makePin(doc, 'bond', [oh, o], { x: 94, y: 100 + BL }, shapeAxis(s))! });
      return { oh, o, c, br, bar: s.id };
    });
    push(doc, { kind: 'atom', id: ids.o }, { kind: 'atom', id: ids.c });
    push(doc, { kind: 'bond', id: doc.bondBetween(ids.c, ids.br)!.id }, { kind: 'atom', id: ids.br });
    const r = reading(doc);
    const out = productDrawing(doc, r)!;
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    // (the copy keeps its place by the OH oxygen; Br⁻ gets new pairs of its own, drawn as bars too)
    const near = [...out.shapes.values()].filter((s) => s.symbol === 'LonePairBar' && Math.hypot((s.x1 + s.x2) / 2 - out.atoms.get(ids.oh)!.x, (s.y1 + s.y2) / 2 - out.atoms.get(ids.oh)!.y) < 0.5 * BL);
    expect(near).toHaveLength(1);
    expect(near[0].pin).toEqual(expect.objectContaining({ on: 'bond', ref: expect.arrayContaining([ids.oh, ids.o]) }));
  });
});

describe('A singlet carbene with its lone pair drawn as a bar', () => {
  it('shows the pair, so no dots are drawn for it as well', () => {
    // a singlet carbene's two nonbonding electrons are paired in one orbital (Clayden, Greeves and
    // Warren, Organic Chemistry, 2nd ed., on carbenes): drawn as a pair, as dots or as a bar
    const doc = new Doc();
    let c = 0, bar = 0;
    doc.edit('Build', () => {
      c = doc.addAtom(100, 100, 6, { radical: 'singlet' }).id;
      doc.addBond(c, doc.addAtom(100 + BL, 100, 17).id, 1);
      doc.addBond(c, doc.addAtom(100 - BL, 100, 17).id, 1);
      bar = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 98.9, y1: 96, x2: 101.1, y2: 96 } as never).id;
    });
    expect(radicalSigns(doc, doc.atoms.get(c)!).map((s) => s.id)).toEqual([bar]);
  });
});

describe('Contract Label with a lone pair drawn as a bar on an atom of the group', () => {
  it('takes the bar away with the atom', () => {
    // a methoxymethyl group, CH2–O–CH3, on a carbon: its O has two lone pairs (textbook ether oxygen)
    const doc = new Doc();
    let first = 0, rest: number[] = [];
    doc.edit('Build', () => {
      const c0 = doc.addAtom(0, 0).id, c1 = doc.addAtom(30, 0).id, o = doc.addAtom(60, 0, 8).id, c2 = doc.addAtom(90, 0).id;
      doc.addBond(c0, c1, 1); doc.addBond(c1, o, 1); doc.addBond(o, c2, 1);
      const s = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 58.9, y1: -4, x2: 61.1, y2: -4 } as never);
      const pin = symbolPin(doc, s);
      if (pin) doc.updateShape(s.id, { pin });
      first = c1; rest = [o, c2];
    });
    const { ed } = setup(doc);
    ed.sel.atoms = new Set([first, ...rest]);
    expect(ed.contractLabel('Grp820')).toBeNull();
    expect([...doc.shapes.values()].filter((s) => s.symbol === 'LonePairBar')).toEqual([]);
  });
});

describe('The Double Bond key on a double bond with a dashed second line', () => {
  it('makes it a plain double bond, undone in one step', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Bond', () => { id = doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(114.4, 100).id, 2, 'solid', { line2: 'dash' }).id; });
    const { ed } = setup(doc);
    expect(ed.bondKey(id, 'double')).toBe(true);
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
    doc.undo();
    expect(doc.bonds.get(id)!.line2).toBe('dash');
  });
});

describe('Flip Arrow Bend on a curved arrow stuck to atoms', () => {
  it('keeps the flipped bend when the drawing changes after', () => {
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      const c = doc.addAtom(100 + 2 * BL, 100, 6).id;
      const br = doc.addAtom(100 + 3 * BL, 100, 35).id;
      doc.addBond(c, br, 1);
      return { o, c, br };
    });
    push(doc, { kind: 'atom', id: ids.o }, { kind: 'atom', id: ids.c });
    const { ed } = setup(doc);
    const arrow = [...doc.arrows.values()][0];
    ed.sel.arrows = new Set([arrow.id]);
    expect(ed.flipArrowBend()).toBe(1);
    const bends = (r: Arrow) => { const p = arrowPoints(r); return Math.sign(cross(sub(r.head, r.tail), sub(p[p.length >> 1], r.tail))); };
    const flipped = bends(doc.arrows.get(arrow.id)!);
    expect(flipped).toBe(-bends(arrow));
    // (a change to the atoms it is stuck to reroutes arrows that were not bent by hand: a sodium ion
    // put where the flipped arrow runs makes the other way round the clearer one)
    const pts = arrowPoints(doc.arrows.get(arrow.id)!);
    const mid = pts[pts.length >> 1];
    doc.edit('Move', () => { doc.addAtom(mid.x, mid.y, 11, { charge: 1 }); doc.updateAtom(ids.c, { x: 100 + 2 * BL + 1 }); });
    ed.changed();
    expect(bends(doc.arrows.get(arrow.id)!)).toBe(flipped);
    expect(doc.arrows.get(arrow.id)!.bent).toBe(true);
  });
});

describe('Text typed beside an arrow in a drawing whose captions have a font of their own', () => {
  it('is set in the arrow text font', () => {
    const doc = new Doc();
    doc.style = { ...doc.style, captionFont: 'Times New Roman', arrowTextFont: 'Courier New' };
    const id = doc.edit('Arrow', () => doc.addArrow({ tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as never).id);
    const { ed } = setup(doc);
    ed.typeBesideArrow(id, 'above');
    const priv = ed as unknown as { captionEd: { ed: { type(s: string): void } } };
    priv.captionEd.ed.type('heat');
    ed.closeCaption();
    const c = [...doc.captions.values()][0];
    expect(c.runs.map((r) => r.font)).toEqual(['Courier New']);
  });
});

describe('Shift+drag from an arrow with the Arrow tool', () => {
  it('branches from the arrow when Shift is let go before the mouse button', () => {
    const doc = new Doc();
    const first = doc.edit('Arrow', () => doc.addArrow({ tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as never).id);
    const { ed, ev } = setup(doc);
    ed.setTool('arrow');
    // pressed with Shift just short of the first arrow's head, let go after Shift was released
    ev('pointerdown', { x: 197, y: 100 }, { shiftKey: true, button: 0, buttons: 1 });
    ev('pointermove', { x: 230, y: 140 }, { shiftKey: true, buttons: 1 });
    ev('pointermove', { x: 260, y: 180 }, { shiftKey: false, buttons: 1 });
    ev('pointerup', { x: 260, y: 180 }, { shiftKey: false, button: 0 });
    const made = [...doc.arrows.values()].filter((r) => r.id !== first);
    expect(made).toHaveLength(1);
    // (a branch starts exactly at the first arrow's head)
    expect(made[0].tail).toEqual({ x: 200, y: 100 });
  });
});
