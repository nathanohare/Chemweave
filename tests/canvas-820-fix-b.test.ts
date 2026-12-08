// @vitest-environment jsdom
//
// Canvas fixes (batch #820, review fixes B): the paths beside the ones batch 820 fixed. Very long
// bonds in crossings and warnings, bonds that are all but zero long, OS/2 bitmaps on the
// clipboard, the bond keys and Order list with a dashed or bold second line, links under locked
// shapes, arrow bends kept by hand, curved arrows on the rings of heavier group 14 elements,
// Alt+click on locked structures, and Contract Label's atom marks.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { crossingBonds, crossingBondsCached } from '../src/chem/crossing';
import { StructureChecks } from '../src/chem/warnings';
import { applyStyle } from '../src/drawing-styles';
import { typicalBondLength } from '../src/io/fit-drawing';
import { medianBond } from '../src/morph/rotate';
import { dibToBmp } from '../src/io/clipboard';
import type { MScene } from '../src/morph/scene';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { arrowPoints } from '../src/objects';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';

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

describe('Bonds longer than 200 pt', () => {
  it('finds a long bond again after a step that was given up (Doc.restoreVersion)', () => {
    const doc = new Doc();
    let a2 = 0, bond = 0, other = 0;
    doc.edit('Bond', () => {
      a2 = doc.addAtom(600, 0).id;
      bond = doc.addBond(doc.addAtom(0, 0).id, a2, 1).id;
      other = doc.addAtom(0, 300).id;
    });
    const version = doc.version;
    doc.begin('Save');
    // (made short for the step: no long bonds while it lasts)
    doc.updateAtom(a2, { x: 100 });
    const during = doc.version;
    expect(doc.bondsNear({ x: 300, y: 0 }, 3).map((b) => b.id)).not.toContain(bond);
    doc.abandon();
    doc.restoreVersion(version);
    for (let x = 1; doc.version < during; x++) doc.edit('Move', () => doc.updateAtom(other, { x }));
    expect(doc.version).toBe(during);
    expect(doc.bondsNear({ x: 300, y: 0 }, 3).map((b) => b.id)).toContain(bond);
  });

  it('crosses a short bond with both its atoms far from the crossing', () => {
    const doc = new Doc();
    let long = 0, short = 0;
    doc.edit('Bonds', () => {
      long = doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(600, 0).id, 1).id;
      short = doc.addBond(doc.addAtom(300, -10).id, doc.addAtom(300, 10).id, 1).id;
    });
    expect(crossingBonds(doc, doc.bonds.get(short)!).map((b) => b.id)).toEqual([long]);
  });

  it('crosses a short bond after one of its atoms moved far from the short bond', () => {
    const doc = new Doc();
    let a2 = 0, long = 0, short = 0;
    doc.edit('Bonds', () => {
      a2 = doc.addAtom(600, 50).id;
      long = doc.addBond(doc.addAtom(0, 50).id, a2, 1).id;
      short = doc.addBond(doc.addAtom(300, -10).id, doc.addAtom(300, 10).id, 1).id;
    });
    expect(crossingBondsCached(doc, doc.bonds.get(short)!)).toEqual([]);
    // (now running from (0, 50) to (600, −50): through (300, 0), the short bond's middle)
    doc.edit('Move', () => doc.updateAtom(a2, { y: -50 }));
    expect(crossingBondsCached(doc, doc.bonds.get(short)!).map((b) => b.id)).toEqual([long]);
  });

  it('warns of an atom it runs through far from both its atoms', () => {
    const doc = new Doc();
    let c = 0;
    doc.edit('Build', () => {
      doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(600, 0).id, 1);
      c = doc.addAtom(300, 0).id;
    });
    const checks = new StructureChecks(doc);
    checks.update();
    expect(checks.atoms.get(c) ?? []).toContain('This atom sits on a bond it is not part of.');
  });
});

describe('Bonds all but zero long', () => {
  /** A chain whose first two bonds are 0.00001 pt long and whose last is 14.4 pt. */
  const tiny = () => {
    const doc = new Doc();
    doc.edit('Atoms', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(100.00001, 100).id, c = doc.addAtom(100.00002, 100).id, d = doc.addAtom(114.40002, 100).id;
      doc.addBond(a, b, 1); doc.addBond(b, c, 1); doc.addBond(c, d, 1);
    });
    return doc;
  };

  it('are not what Restyle goes by', () => {
    const doc = tiny();
    doc.edit('Style', () => applyStyle(doc, { ...doc.style, bondLength: 20 }, 'restyle'));
    const xs = [...doc.atoms.values()].map((a) => a.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(20, 3);
  });

  it('are not the typical bond length of a pasted drawing', () => {
    expect(typicalBondLength(tiny())).toBeCloseTo(14.4, 3);
  });

  it('are not the selected bonds’ length in the Scale window', () => {
    const { ed, doc } = setup(tiny());
    ed.sel.atoms = new Set(doc.atoms.keys());
    expect(ed.selectionBondLength()).toBeCloseTo(14.4, 3);
  });

  it('of zero length are not counted in the median bond of an animation’s scene', () => {
    const p = (x: number) => ({ p: { x, y: 0 } });
    const sc = {
      nodes: new Map([['a', p(0)], ['b', p(0)], ['c', p(0)], ['d', p(10)]]),
      bonds: new Map([['1', { b: 'a', e: 'b' }], ['2', { b: 'b', e: 'c' }], ['3', { b: 'c', e: 'd' }]]),
    } as unknown as MScene;
    expect(medianBond(sc)).toBe(10);
  });
});

describe('An OS/2 bitmap (BITMAPCOREHEADER) on the clipboard', () => {
  it('has its pixels found after a palette of three bytes a color', () => {
    // a 12-byte BITMAPCOREHEADER: size, width and height (WORDs), planes, bits per pixel; its color
    // table is RGBTRIPLEs, three bytes each (Microsoft, BITMAPCOREHEADER and BITMAPCOREINFO
    // structures). 2 × 2 pixels at 1 bit: two colors, then two rows of 4 bytes
    const dib = new Uint8Array(12 + 2 * 3 + 2 * 4);
    const dv = new DataView(dib.buffer);
    dv.setUint32(0, 12, true);
    dv.setUint16(4, 2, true);
    dv.setUint16(6, 2, true);
    dv.setUint16(8, 1, true);
    dv.setUint16(10, 1, true);
    const bmp = dibToBmp(dib);
    const o = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    // BITMAPFILEHEADER's bfOffBits: 14 + 12 + 6
    expect(o.getUint32(10, true)).toBe(32);
    expect(bmp.length).toBe(14 + dib.length);
  });
});

describe('A double bond with a dashed second line given another order', () => {
  const dashed = () => {
    const doc = new Doc();
    const id = doc.edit('Bond', () => doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(114.4, 100).id, 2, 'solid', { line2: 'dash' }).id);
    return { doc, id, ...setup(doc) };
  };

  it('loses the line with the Triple Bond key, undone in one step', () => {
    const { doc, id, ed } = dashed();
    expect(ed.bondKey(id, 'triple')).toBe(true);
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
    doc.undo();
    expect(doc.bonds.get(id)!).toEqual(expect.objectContaining({ order: 2, line2: 'dash' }));
  });

  it('is a plain bold double bond with the Bold Double Bond key', () => {
    const { doc, id, ed } = dashed();
    expect(ed.bondKey(id, 'bold-double')).toBe(true);
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
  });

  it('is a plain double bond when clicked round to double again with the Bond tool', () => {
    const { doc, id, ed } = dashed();
    const click = (ed as unknown as { clickBond(id: number, t: unknown, p: { x: number; y: number }): void }).clickBond.bind(ed);
    const tool = { kind: 'bond', order: 1, display: 'solid' };
    // double → triple → single → double
    for (let k = 0; k < 3; k++) doc.edit('Click', () => click(id, tool, { x: 107, y: 100 }));
    expect(doc.bonds.get(id)!.order).toBe(2);
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
  });
});

describe('A link in text covered by a locked shape put in front of it', () => {
  const linked = (front: boolean) => {
    const doc = new Doc();
    doc.edit('Text', () => {
      const c = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'Example', link: 'https://example.org/' }], justify: 'left' } as never).id;
      const s = doc.addShape({ kind: 'rect', filled: true, locked: true, x1: 60, y1: 60, x2: 260, y2: 160 } as never).id;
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

/** An electron-pushing arrow from one thing to another, stuck to both (as the curved-arrow tool draws one). */
function push(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  expect(p).not.toBeNull();
  doc.edit('Arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}
const BL = new Doc().style.bondLength;

describe('Reverse Arrow on a curved arrow stuck to atoms', () => {
  it('keeps the reversed arrow when the drawing changes after', () => {
    // hydroxide's O attacking the carbon of bromomethane (an SN2 step, textbook)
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
    expect(ed.reverseArrows()).toBe(1);
    const reversed = doc.arrows.get(arrow.id)!;
    expect(reversed.bent).toBe(true);
    // (a sodium ion put where the arrow runs, and the carbon nudged: arrows not bent by hand are rerouted)
    const pts = arrowPoints(reversed);
    const mid = pts[pts.length >> 1];
    doc.edit('Move', () => { doc.addAtom(mid.x, mid.y, 11, { charge: 1 }); doc.updateAtom(ids.c, { x: 100 + 2 * BL + 1 }); });
    ed.changed();
    expect(doc.arrows.get(arrow.id)!.sweep).toBe(reversed.sweep);
  });
});

const reading = (doc: Doc) => readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));

/** A six-membered ring drawn with aromatic (1.5) bonds, `z` at its first atom, and hydroxide beside it. */
function ringAndHydroxide(z: number) {
  const doc = new Doc();
  const ids = doc.edit('Build', () => {
    const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(100 + BL * Math.cos((Math.PI * k) / 3), 100 + BL * Math.sin((Math.PI * k) / 3), k ? 6 : z).id);
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1.5));
    return { at: ring[0], o: doc.addAtom(100 + 3 * BL, 100, 8, { charge: -1 }).id };
  });
  push(doc, { kind: 'atom', id: ids.o }, { kind: 'atom', id: ids.at });
  return { doc, ...ids };
}

describe('Curved arrows onto the heavier group 14 atom of an aromatic ring', () => {
  it('stops at the germanium of germabenzene that would be bonded to four atoms', () => {
    // germabenzene's Ge, as silabenzene's Si, has two ring neighbors and an H, and a fourth σ bond
    // takes it out of the aromatic ring (Tokitoh, Acc. Chem. Res. 2004, 37, 86–94, on germabenzene)
    const { doc, at } = ringAndHydroxide(32);
    const r = reading(doc);
    expect(productDrawing(doc, r)).toBeNull();
    expect(r.issues).toEqual([expect.objectContaining({ level: 'error', atoms: [at], text: expect.stringContaining('counting its hydrogens') })]);
  });

  it('says so about the ring as well when another error names the atom', () => {
    const { doc, at } = ringAndHydroxide(14);
    // (a second arrow from the silicon itself, which has no lone pair, onto a bromine atom)
    const br = doc.edit('Br', () => doc.addAtom(100, 100 - 3 * BL, 35).id);
    push(doc, { kind: 'atom', id: at }, { kind: 'atom', id: br });
    const r = reading(doc);
    productDrawing(doc, r);
    const about = r.issues.filter((i) => i.level === 'error' && i.atoms.includes(at)).map((i) => i.text);
    expect(about).toEqual([expect.stringMatching(/no lone pair/), expect.stringContaining('counting its hydrogens')]);
  });
});

describe('Alt+click on a locked structure with Lock Structures turned off while pressed', () => {
  const chain = (doc: Doc) => doc.edit('Chain', () => { doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(114.4, 100).id, 1); });
  const pressed = () => {
    const doc = new Doc();
    chain(doc);
    const s = setup(doc);
    s.ed.structuresLocked = true;
    s.ev('pointermove', { x: 100, y: 100 }, { altKey: true });
    s.ev('pointerdown', { x: 100, y: 100 }, { altKey: true, button: 0, buttons: 1 });
    // (Lock Structures turned off, or a change of mode that leaves structures unlocked)
    s.ed.structuresLocked = false;
    return s;
  };

  it('leaves the structures unlocked when the button is let go', async () => {
    const { ed, ev } = pressed();
    ev('pointerup', { x: 100, y: 100 }, { altKey: true, button: 0 });
    await Promise.resolve();
    expect(ed.structuresLocked).toBe(false);
  });

  it('leaves the structures unlocked when the press is taken away', () => {
    const { ed, ev } = pressed();
    ev('pointercancel', { x: 100, y: 100 }, { altKey: true });
    expect(ed.structuresLocked).toBe(false);
  });

  it('locks them again after the press when the lock is still on', async () => {
    const doc = new Doc();
    chain(doc);
    const { ed, ev } = setup(doc);
    ed.structuresLocked = true;
    ev('pointermove', { x: 100, y: 100 }, { altKey: true });
    ev('pointerdown', { x: 100, y: 100 }, { altKey: true, button: 0, buttons: 1 });
    expect(ed.structuresLocked).toBe(false);
    ev('pointerup', { x: 100, y: 100 }, { altKey: true, button: 0 });
    await Promise.resolve();
    expect(ed.structuresLocked).toBe(true);
  });
});
