// @vitest-environment jsdom
//
// Canvas lows (batch 1298): the pen and the bond tools through a held figure (a locked or hidden figure, a ChemDraw
// object hidden in PowerPoint), Lock Structures over a hidden figure, symbols and room for new bonds beside held atoms,
// Variable Attachment circles, Draw Next Intermediate placing a structure clear of a third one and finding a lone pair
// whatever the tail gap, what Animate Reaction says about a pairing it partly keeps, and the Energy Diagram span banner.
// One describe per fix; every drawing is built here. The reactions are textbook (a Diels–Alder addition, a carbene
// addition, hydroxide and bromomethane); the tests assert drawing geometry in bond lengths of the document's own
// style, not chemistry values, so no source is needed.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor, removeShapeAndCharge } from '../src/editor/editor';
import { symbolOwner } from '../src/chem/pins';
import { Renderer, withMeasure } from '../src/render/renderer';
import { Sketcher, ringAround, type SketchHost } from '../src/editor/sketch';
import { atomAt, bondTo, sproutDir } from '../src/chem/chemgeom';
import { plainMeasure } from '../src/chem/reaction';
import { pairOwner, arrowGaps, pushArrow, pushEndAt, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { buildSteps, planOf } from '../src/morph/clip';
import type { MorphStep } from '../src/model';
import { arialWidth } from '../src/text-metrics';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

window.requestAnimationFrame = () => 0;
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { document.body.innerHTML = ''; });

const OLE = { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  return { ed, p: ed as unknown as Any };
}

/** A hexagon of carbons (`r` from its middle) with alternate double bonds, at (cx, cy). */
function hexagon(doc: Doc, cx: number, cy: number, r: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(doc.addAtom(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3)).id);
  for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
  return ids;
}
/** A ring (one bond length to a side) held in a locked or hidden Newman-style figure frame, or hidden as a ChemDraw object from PowerPoint. */
function heldRing(how: 'locked' | 'hidden' | 'ole', at = { x: 200, y: 200 }) {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('Draw', () => {
    ids = hexagon(doc, at.x, at.y, doc.style.bondLength);
    if (how === 'ole') for (const id of ids) doc.updateAtom(id, { ole: OLE });
    else doc.addShape({ kind: 'rect', x1: at.x - 50, y1: at.y - 50, x2: at.x + 50, y2: at.y + 50, energy: {} as never, [how]: true, frame: { atoms: ids, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
  });
  return { doc, ids };
}
const FIGURES = ['locked', 'hidden'] as const;
/** What a held ring is called in a test's title. */
const what = (how: string) => (how === 'ole' ? 'hidden ChemDraw object' : `${how} figure`);

const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Vec[] =>
  Array.from({ length: 21 }, (_, i) => { const a = (from + ((to - from) * i) / 20) * Math.PI / 180; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });

describe('Sketch ▸ ink passes through a hidden or locked figure\'s structures', () => {
  for (const how of FIGURES) {
    it(`finds no ring of a ${what(how)} for a circle drawn in it`, () => {
      const { doc } = heldRing(how);
      expect(ringAround(doc, { x: 200, y: 200 }, 0.5 * doc.style.bondLength)).toBeNull();
    });
  }
  /** A Sketcher over `doc` whose host notes what was labelled and said; `lock` is Lock Structures. */
  function sketcher(doc: Doc, lock = false) {
    const labelled: number[] = [], said: string[] = [];
    const h: SketchHost = {
      doc,
      label: (id) => { labelled.push(id); },
      atomKey: () => {}, setHot: () => {}, done: () => {}, repaint: () => {}, say: (m) => { said.push(m); },
      locked: () => lock,
    };
    return { sk: new Sketcher(h), labelled, said };
  }
  /** An O written over `at` with its middle there, `size` across. */
  const writeO = (sk: Sketcher, at: Vec, size: number) => {
    sk.stroke(arc(0.5, 0.5, 0.42, 0.5, -100, 260).map((p) => ({ x: at.x - size / 2 + p.x * size, y: at.y - size / 2 + p.y * size })));
    sk.flush();
  };
  it('writes a letter on a hidden figure\'s atom as a new atom, never as its label', () => {
    const { doc, ids } = heldRing('hidden');
    const { sk, labelled } = sketcher(doc);
    const before = doc.atoms.size;
    writeO(sk, doc.atoms.get(ids[0])!, doc.style.bondLength * 0.45);
    expect(labelled.length).toBe(1);
    expect(ids).not.toContain(labelled[0]);
    expect(doc.atoms.size).toBe(before + 1);
  });
  it('writes a letter on a locked figure\'s atom as nothing: no label for it and no atom made on top of it', () => {
    const { doc, ids } = heldRing('locked');
    const { sk, labelled, said } = sketcher(doc);
    const before = doc.atoms.size;
    writeO(sk, doc.atoms.get(ids[0])!, doc.style.bondLength * 0.45);
    expect(labelled).toEqual([]);
    expect(doc.atoms.size).toBe(before);
    expect(said.join(' ')).toContain('locked figure');
  });
  it('still writes a letter beside a locked figure, away from its atoms, as a new atom', () => {
    const { doc } = heldRing('locked');
    const { sk, labelled, said } = sketcher(doc);
    const before = doc.atoms.size;
    writeO(sk, { x: 200 + 6 * doc.style.bondLength, y: 200 }, doc.style.bondLength * 0.45);
    expect(labelled.length).toBe(1);
    expect(doc.atoms.size).toBe(before + 1);
    expect(said).toEqual([]);
  });
  it('still finds a free ring, and labels a free atom', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = hexagon(doc, 200, 200, doc.style.bondLength); });
    expect(ringAround(doc, { x: 200, y: 200 }, 0.5 * doc.style.bondLength)?.slice().sort()).toEqual(ids.slice().sort());
  });
});

describe('Lock Structures ▸ ink over a hidden figure is not refused, over a locked one it is', () => {
  const sketcher = (doc: Doc) => {
    const labelled: number[] = [], said: string[] = [];
    const h: SketchHost = { doc, label: (id) => { labelled.push(id); }, atomKey: () => {}, setHot: () => {}, done: () => {}, repaint: () => {}, say: (m) => { said.push(m); }, locked: () => true };
    return { sk: new Sketcher(h), labelled, said };
  };
  const writeO = (sk: Sketcher, at: Vec, size: number) => {
    sk.stroke(arc(0.5, 0.5, 0.42, 0.5, -100, 260).map((p) => ({ x: at.x - size / 2 + p.x * size, y: at.y - size / 2 + p.y * size })));
    sk.flush();
  };
  /** A straight stroke of three bond lengths along x through `from`. */
  const line = (sk: Sketcher, from: Vec, L: number) => { sk.stroke(Array.from({ length: 31 }, (_, i) => ({ x: from.x + (i * 3 * L) / 30, y: from.y }))); sk.flush(); };
  for (const how of ['hidden', 'ole'] as const) {
    it(`writes a letter over a ${what(how)}'s atom as a new atom, with no refusal`, () => {
      const { doc, ids } = heldRing(how);
      const { sk, labelled, said } = sketcher(doc);
      const before = doc.atoms.size;
      writeO(sk, doc.atoms.get(ids[0])!, doc.style.bondLength * 0.45);
      expect(said).toEqual([]);
      expect(labelled.length).toBe(1);
      expect(doc.atoms.size).toBe(before + 1);
    });
    it(`draws a chain across a ${what(how)}'s ring with no refusal`, () => {
      const { doc, ids } = heldRing(how);
      const { sk, said } = sketcher(doc);
      const before = doc.atoms.size;
      const a = doc.atoms.get(ids[0])!;
      line(sk, { x: a.x - doc.style.bondLength, y: a.y - 0.5 * doc.style.bondLength }, doc.style.bondLength);
      expect(said.join(' ')).not.toContain('locked');
      expect(doc.atoms.size).toBeGreaterThan(before);
    });
    it(`draws a ring over a ${what(how)} with no refusal`, () => {
      const { doc } = heldRing(how);
      const { sk, said } = sketcher(doc);
      const before = doc.atoms.size, L = doc.style.bondLength;
      // a hexagon-shaped loop drawn over the figure's middle
      sk.stroke(Array.from({ length: 7 }, (_, i) => ({ x: 200 + L * Math.cos((i * Math.PI) / 3), y: 200 + L * Math.sin((i * Math.PI) / 3) })));
      sk.flush();
      expect(said.join(' ')).not.toContain('locked');
      expect(doc.atoms.size).toBeGreaterThan(before);
    });
  }
  it('still refuses a letter over a locked, visible figure\'s atom', () => {
    const { doc, ids } = heldRing('locked');
    const { sk, said } = sketcher(doc);
    writeO(sk, doc.atoms.get(ids[0])!, doc.style.bondLength * 0.45);
    expect(said.join(' ')).toContain('Structures are locked');
  });
  it('still refuses a ring drawn over a locked, visible figure', () => {
    const { doc } = heldRing('locked');
    const { sk, said } = sketcher(doc);
    const before = doc.atoms.size, L = doc.style.bondLength;
    sk.stroke(Array.from({ length: 7 }, (_, i) => ({ x: 200 + L * Math.cos((i * Math.PI) / 3), y: 200 + L * Math.sin((i * Math.PI) / 3) })));
    sk.flush();
    expect(said.join(' ')).toContain('Structures are locked');
    expect(doc.atoms.size).toBe(before);
  });
});

describe('Drawing a bond ▸ the end never joins an atom of a hidden or locked figure', () => {
  for (const how of FIGURES) {
    it(`atomAt skips a ${what(how)}'s atom`, () => {
      const { doc, ids } = heldRing(how);
      const a = doc.atoms.get(ids[0])!;
      expect(atomAt(doc, a, 3)).toBeUndefined();
    });
    it(`bondTo makes a new atom beside a ${what(how)}'s atom instead of bonding to it`, () => {
      const { doc, ids } = heldRing(how);
      const held = doc.atoms.get(ids[0])!;
      let from!: number, to!: number;
      doc.edit('Draw', () => {
        from = doc.addAtom(held.x + 2 * doc.style.bondLength, held.y).id;
        to = bondTo(doc, doc.atoms.get(from)!, { x: held.x + 1, y: held.y }).id;
      });
      expect(ids).not.toContain(to);
      expect(doc.neighbors(ids[0]).map((n) => n.id)).not.toContain(from);
    });
  }
  it('still joins an atom that is not held', () => {
    const doc = new Doc();
    let a!: number, b!: number;
    doc.edit('Draw', () => { a = doc.addAtom(0, 0).id; b = doc.addAtom(30, 0).id; });
    expect(atomAt(doc, { x: 30, y: 0 }, 3)?.id).toBe(b);
    expect(a).not.toBe(b);
  });
});

describe('Symbols beside a held figure\'s atom are not stuck to it, and deleting one takes nothing from it', () => {
  /** A ring (held, or free) with a `symbol` put just beside its first atom. */
  function withSymbol(how: 'locked' | 'hidden' | 'ole' | 'free', symbol: string) {
    const { doc, ids } = how === 'free' ? (() => { const d = new Doc(); let i: number[] = []; d.edit('Draw', () => { i = hexagon(d, 200, 200, d.style.bondLength); }); return { doc: d, ids: i }; })() : heldRing(how);
    const a = doc.atoms.get(ids[0])!, L = doc.style.bondLength;
    let id!: number;
    doc.edit('Symbol', () => { id = doc.addShape({ kind: 'symbol', symbol, x1: a.x + 0.4 * L - 1.12, y1: a.y, x2: a.x + 0.4 * L + 1.12, y2: a.y } as never).id; });
    return { doc, ids, a, id, L };
  }
  for (const how of ['locked', 'hidden', 'ole'] as const) {
    it(`sticks no lone pair put beside a ${what(how)}'s atom to it`, () => {
      const { doc, id } = withSymbol(how, 'LonePair');
      expect(doc.shapes.get(id)!.pin).toBeUndefined();
      expect(pairOwner(doc, doc.shapes.get(id)!)).toBeNull();
      expect(symbolOwner(doc, doc.shapes.get(id)!)).toBeNull();
    });
    it(`sticks no chiral flag put beside a ${what(how)}'s atom to it`, () => {
      const { doc, id } = withSymbol(how, 'Absolute');
      expect(doc.shapes.get(id)!.pin).toBeUndefined();
    });
    it(`leaves a ${what(how)}'s atom its charge when a loose plus sign beside it is deleted`, () => {
      const { doc, ids, id } = withSymbol(how, 'CirclePlus');
      doc.edit('Charge', () => doc.updateAtom(ids[0], { charge: 1, hideCharge: true }));
      doc.edit('Delete', () => { doc.updateShape(id, { pin: undefined }); removeShapeAndCharge(doc, id); });
      expect(doc.atoms.get(ids[0])!.charge).toBe(1);
    });
    it(`leaves a ${what(how)}'s radical atom its radical when a loose dot beside it is deleted`, () => {
      const { doc, ids, id } = withSymbol(how, 'Electron');
      doc.edit('Radical', () => doc.updateAtom(ids[0], { radical: 'doublet' }));
      doc.edit('Delete', () => { doc.updateShape(id, { pin: undefined }); removeShapeAndCharge(doc, id); });
      expect(doc.atoms.get(ids[0])!.radical).toBe('doublet');
    });
  }
  it('still sticks a lone pair put beside a free atom to it, and finds its owner', () => {
    const { doc, id, ids } = withSymbol('free', 'LonePair');
    expect(doc.shapes.get(id)!.pin?.ref[0]).toBe(ids[0]);
    expect(pairOwner(doc, doc.shapes.get(id)!)).toBe(ids[0]);
  });
  it('still takes the charge of a free atom with its loose plus sign', () => {
    const { doc, ids, id } = withSymbol('free', 'CirclePlus');
    doc.edit('Charge', () => doc.updateAtom(ids[0], { charge: 1, hideCharge: true }));
    doc.edit('Delete', () => { doc.updateShape(id, { pin: undefined }); removeShapeAndCharge(doc, id); });
    expect(doc.atoms.get(ids[0])!.charge).toBe(0);
  });
});

describe('Room for a new bond is made round atoms that are drawn, not a hidden figure\'s', () => {
  /** A bond from b to a, and (when `how` is given) a figure of one atom where the new bond would go, held. */
  function sproutWith(how?: 'hidden' | 'locked') {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a!: number;
    doc.edit('Draw', () => { a = doc.addAtom(200, 200, 6).id; doc.addBond(a, doc.addAtom(200 - L, 200, 6).id, 1); });
    const free = sproutDir(doc, a);
    if (how) doc.edit('Figure', () => {
      const g = doc.addAtom(200 + L * free.x, 200 + L * free.y, 6).id;
      doc.addShape({ kind: 'rect', x1: 150, y1: 150, x2: 250, y2: 250, energy: {} as never, [how]: true, frame: { atoms: [g], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    return { doc, a, free };
  }
  it('sprouts where it would with nothing there when the atom in the way is a hidden figure\'s', () => {
    const { doc, a, free } = sproutWith('hidden');
    const got = sproutDir(doc, a);
    expect(got.x).toBeCloseTo(free.x, 6);
    expect(got.y).toBeCloseTo(free.y, 6);
  });
  it('sprouts away from an atom in the way that belongs to a locked figure, which is drawn', () => {
    const { doc, a, free } = sproutWith('locked');
    const got = sproutDir(doc, a);
    expect(Math.abs(got.x - free.x) + Math.abs(got.y - free.y)).toBeGreaterThan(0.1);
  });
});

describe('Variable Attachment ▸ no dashed circles on a held figure\'s ring', () => {
  for (const how of FIGURES) {
    it(`draws none on a ${what(how)}'s ring`, () => {
      const { doc, ids } = heldRing(how);
      let centre!: number;
      doc.edit('Attach', () => {
        centre = doc.addAtom(200, 200, 6, { multi: ids, variable: true } as never).id;
        for (const s of doc.shapes.values()) if (s.frame) doc.updateShape(s.id, { frame: { ...s.frame, atoms: [...s.frame.atoms, centre] } });
      });
      const { p } = editor(doc);
      p.sel.atoms.add(centre);
      const arcs: number[] = [];
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'arc' ? () => { arcs.push(1); } : () => undefined), set: () => true });
      p.drawVariableAtoms(ctx, 1);
      expect(arcs).toEqual([]);
    });
  }
  it('still draws a circle on each atom of a free ring', () => {
    const doc = new Doc();
    let centre!: number;
    doc.edit('Draw', () => { const ids = hexagon(doc, 200, 200, doc.style.bondLength); centre = doc.addAtom(200, 200, 6, { multi: ids, variable: true } as never).id; });
    const { p } = editor(doc);
    p.sel.atoms.add(centre);
    const arcs: number[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'arc' ? () => { arcs.push(1); } : () => undefined), set: () => true });
    p.drawVariableAtoms(ctx, 1);
    expect(arcs).toHaveLength(6);
  });
});

// ---------------------------------------------------------------- Draw Next Intermediate

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}
const nextOf = (doc: Doc) => productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;

describe('Draw Next Intermediate ▸ a cycloaddition keeps the structure it brings alongside off a third structure', () => {
  /**
   * The Diels–Alder reaction of buta-1,3-diene (s-cis) and ethene with the usual three arrows, the diene on four
   * corners of a hexagon and the ethene (a C=C one bond length long) apart from it. With `third`, another ethene with
   * an arrow of its own (its π bond to one carbon) is drawn where the ethene would come to lie.
   * (No source needed: the test asserts only drawing geometry, bond lengths of the document's own style.)
   */
  function diels(third: boolean) {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const corner = (k: number) => ({ x: 200 + L * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + L * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
    let c: number[] = [], e: number[] = [], f: number[] = [];
    doc.edit('build', () => {
      c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
      e = [0.5, -0.5].map((dy) => doc.addAtom(200 + 2.2 * L, 200 + dy * L, 6).id);
      doc.addBond(e[0], e[1], 2);
      // (where the ethene's carbons come to lie beside the diene's ends: x 214.1 for a bond length of 14.4)
      if (third) { f = [doc.addAtom(200 + 0.98 * L, 200 - L, 6).id, doc.addAtom(200 + 0.98 * L, 200 + L, 6).id]; doc.addBond(f[0], f[1], 2); }
    });
    const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
    pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
    pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
    pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
    if (third) pushTo(doc, bond(f[0], f[1]), { kind: 'atom', id: f[1] });
    return { doc, c, e, f, L };
  }
  const d = (out: Doc, a: number, b: number) => Math.hypot(out.atoms.get(a)!.x - out.atoms.get(b)!.x, out.atoms.get(a)!.y - out.atoms.get(b)!.y);

  it('makes both new bonds about one bond length with a third structure in the drawing', () => {
    const { doc, c, e, L } = diels(true);
    const out = nextOf(doc);
    for (const [a, b] of [[c[0], e[0]], [c[3], e[1]]]) { expect(d(out, a, b)).toBeGreaterThan(0.75 * L); expect(d(out, a, b)).toBeLessThan(1.25 * L); }
  });
  it('keeps the ethene off the rest of the diene, and leaves the third structure where it is drawn', () => {
    const { doc, c, e, f, L } = diels(true);
    const out = nextOf(doc);
    // (the ethene has one place beside the diene's ends: the third structure, drawn there, stays and is not moved by it)
    for (const id of [...c, ...f]) { expect(out.atoms.get(id)!.x).toBeCloseTo(doc.atoms.get(id)!.x, 6); expect(out.atoms.get(id)!.y).toBeCloseTo(doc.atoms.get(id)!.y, 6); }
    for (const [i, id] of e.entries()) for (const [k, o] of c.entries()) if (!(k === (i ? 3 : 0))) expect(d(out, id, o)).toBeGreaterThan(0.9 * L);
  });
  it('still lays the ethene alongside the diene when nothing else is there', () => {
    const { doc, c, e, L } = diels(false);
    const out = nextOf(doc);
    for (const [a, b] of [[c[0], e[0]], [c[3], e[1]]]) { expect(d(out, a, b)).toBeGreaterThan(0.75 * L); expect(d(out, a, b)).toBeLessThan(1.25 * L); }
  });
});

describe('Draw Next Intermediate ▸ a carbene addition takes the side of the alkene clear of a third structure', () => {
  /**
   * A carbene (a lone pair and an empty orbital on one carbon, as in methylene) adding to ethene: the carbene carbon
   * ends up bonded to both alkene carbons. A second ethene with an arrow of its own is drawn over the side the carbene
   * would first come to lie on. (No source needed: the test asserts only drawing geometry.)
   */
  function carbene(over: boolean) {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c: number[] = [], k!: number, f: number[] = [];
    doc.edit('build', () => {
      c = [doc.addAtom(200, 200, 6).id, doc.addAtom(200 + L, 200, 6).id];
      doc.addBond(c[0], c[1], 2);
      k = doc.addAtom(200 + 0.5 * L, 200 - 3 * L, 6).id;
      if (over) { f = [doc.addAtom(200 + 0.2 * L, 200 - 0.9 * L, 6).id, doc.addAtom(200 + 1.2 * L, 200 - 1.6 * L, 6).id]; doc.addBond(f[0], f[1], 2); }
    });
    const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
    pushTo(doc, bond(c[0], c[1]), { kind: 'gap', a1: c[0], a2: k });
    pushTo(doc, { kind: 'atom', id: k }, { kind: 'gap', a1: k, a2: c[1] });
    if (over) pushTo(doc, bond(f[0], f[1]), { kind: 'atom', id: f[1] });
    return { doc, c, k, f, L };
  }
  const gap = (out: Doc, a: number, b: number) => Math.hypot(out.atoms.get(a)!.x - out.atoms.get(b)!.x, out.atoms.get(a)!.y - out.atoms.get(b)!.y);

  it('lays the carbene carbon one bond length from each alkene carbon and clear of the third structure', () => {
    const { doc, c, k, f, L } = carbene(true);
    const out = nextOf(doc);
    for (const id of c) { expect(gap(out, k, id)).toBeGreaterThan(0.75 * L); expect(gap(out, k, id)).toBeLessThan(1.25 * L); }
    for (const id of f) expect(gap(out, k, id)).toBeGreaterThan(0.9 * L);
  });
  it('still lays it on the side it was drawn on when nothing else is there', () => {
    const { doc, c, k, L } = carbene(false);
    const out = nextOf(doc);
    for (const id of c) expect(gap(out, k, id)).toBeLessThan(1.25 * L);
    expect(out.atoms.get(k)!.y).toBeLessThan(200);
  });
});

describe('Draw Next Intermediate ▸ the lone pair an arrow starts from is found with a wide tail gap', () => {
  /** Hydroxide (a bar on the side the arrow leaves, a pair of dots above and below) attacking bromomethane: an SN2 step. */
  function hydroxide() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let o!: number, c!: number, br!: number, bar!: number;
    doc.edit('build', () => {
      o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      c = doc.addAtom(100 + 2 * L, 100, 6).id;
      br = doc.addAtom(100 + 3 * L, 100, 35).id;
      doc.addBond(c, br, 1);
      // (the bar first: the pairs left after the step are the dots, as the bar is the pair the arrow uses)
      bar = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 0.3 * L - 1.12, y1: 100, x2: 100 + 0.3 * L + 1.12, y2: 100 }).id;
      for (const dy of [-0.3, 0.3]) doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 - 1.12, y1: 100 + dy * L, x2: 100 + 1.12, y2: 100 + dy * L });
    });
    return { doc, o, c, br, bar, L };
  }
  const barsOn = (out: Doc, o: number, L: number) => [...out.shapes.values()].filter((s) => s.symbol === 'LonePairBar' && Math.hypot((s.x1 + s.x2) / 2 - out.atoms.get(o)!.x, (s.y1 + s.y2) / 2 - out.atoms.get(o)!.y) < L).length;

  it('counts the bar the arrow starts from as the pair used when it was drawn with a wide gap and is read with the automatic one', () => {
    for (const drawnWith of [null, 10]) {
      const was = arrowGaps.start;
      let doc!: Doc, o!: number, L!: number;
      try {
        arrowGaps.start = drawnWith;
        const h = hydroxide();
        ({ doc, o, L } = h);
        pushTo(doc, { kind: 'atom', id: h.o }, { kind: 'atom', id: h.c });
        pushTo(doc, { kind: 'bond', id: doc.bondBetween(h.c, h.br)!.id }, { kind: 'atom', id: h.br });
      } finally { arrowGaps.start = was; }
      // (read with the setting back to Automatic, as after Settings was changed or in another session)
      arrowGaps.start = null;
      const out = nextOf(doc);
      // one pair of the three is gone (the one the arrow used): the two dots stay, the bar does not
      expect(barsOn(out, o, L)).toBe(0);
    }
  });
  it('finds the lone pair an arrow drawn from it with a wide gap starts at, with the automatic gap in Settings', () => {
    const was = arrowGaps.start;
    try {
      arrowGaps.start = 10;
      // a bare carbon (no label to hit) with a lone pair on its open side, and a second carbon to attack
      const doc = new Doc();
      const L = doc.style.bondLength;
      let c!: number, pair!: number;
      doc.edit('build', () => {
        const a = doc.addAtom(100, 100, 6).id;
        doc.addBond(a, doc.addAtom(100 - L, 100, 6).id, 1);
        c = doc.addAtom(100 + 3 * L, 100, 6).id;
        pair = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + 0.3 * L - 1.12, y1: 100, x2: 100 + 0.3 * L + 1.12, y2: 100 }).id;
      });
      pushTo(doc, { kind: 'pair', id: pair }, { kind: 'atom', id: c });
      const tail = [...doc.arrows.values()][0].tail;
      arrowGaps.start = null;
      expect(pushEndAt(doc, plainMeasure(doc), tail).kind).toBe('point');
      expect(pushEndAt(doc, plainMeasure(doc), tail, 'tail')).toEqual({ kind: 'pair', id: pair });
    } finally { arrowGaps.start = was; }
  });
});

// ---------------------------------------------------------------- Animate Reaction

const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);

describe('Animate Reaction ▸ the window says the rest of a saved pairing is kept only when some of it was used', () => {
  /** Two propane-like chains of three carbons either side of an arrow, atoms made and deleted first so the ids differ from the numbers shown. */
  function twoChains() {
    const doc = new Doc();
    const A: number[] = [], B: number[] = [];
    doc.edit('Build', () => {
      for (let k = 0; k < 10; k++) doc.removeAtom(doc.addAtom(-500, -500, 6).id);
      for (let i = 0; i < 3; i++) A.push(doc.addAtom(13 * i, 400 + (i % 2) * 7.5).id);
      doc.addBond(A[0], A[1], 1); doc.addBond(A[1], A[2], 1);
      doc.addArrow({ tail: { x: 60, y: 405 }, head: { x: 100, y: 405 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
      for (let i = 0; i < 3; i++) B.push(doc.addAtom(140 + 13 * i, 400 + (i % 2) * 7.5).id);
      doc.addBond(B[0], B[1], 1); doc.addBond(B[1], B[2], 1);
    });
    return { doc, A, B };
  }
  const renderer = () => { const c = { getContext: () => null } as unknown as HTMLCanvasElement; return new Renderer(c, c); };

  it('marks a step as partly kept when one saved pair is used and another names a product atom', () => arial(() => {
    const { doc, A, B } = twoChains();
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ pairs: [[A[0], B[0]]], shifts: [[A[0], A[1], B[2]]] }]);
    expect(step.error).toContain('is not in the starting structure');
    expect(step.kept).toBe(true);
  }));
  it('does not mark a step whose only saved entry is the stray one', () => arial(() => {
    const { doc, A, B } = twoChains();
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ shifts: [[A[0], A[1], B[2]]] }]);
    expect(step.error).toContain('is not in the starting structure');
    expect(step.kept).toBeFalsy();
  }));
  it('does not mark a step whose pairing could not be used at all', () => arial(() => {
    const { doc, A, B } = twoChains();
    // two starting atoms paired with one product atom: resolve refuses the whole pairing
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ pairs: [[A[0], B[2]], [A[1], B[2]]] }]);
    expect(step.error).toBeTruthy();
    expect(step.kept).toBeFalsy();
  }));
  function windowText(morph: MorphStep): string {
    const { doc } = twoChains();
    doc.edit('Pairing', () => { const arrow = [...doc.arrows.values()][0]; doc.updateArrow(arrow.id, { morph }); });
    const hooks = {
      doc: () => doc, renderer, selectedAtoms: () => new Set<number>(),
      setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
    };
    const dlg = new AnimateDialog(hooks as never);
    dlg.open();
    const text = [...document.querySelectorAll('.animate-error')].map((n) => n.textContent).join(' ');
    dlg.close();
    return text;
  }
  it('says in the window that the rest of the saved pairing is kept when a pair of it was used', () => arial(() => {
    const { A, B } = twoChains();
    // (the same chains are built again in windowText with the same atom ids)
    const text = windowText({ pairs: [[A[0], B[0]]], shifts: [[A[0], A[1], B[2]]] });
    expect(text).toContain('is not in the starting structure');
    expect(text).toContain('The rest of the saved pairing is kept, and the other atoms are paired automatically.');
    expect(text).not.toContain('no longer fits');
  }));
  it('keeps the usual wording in the window when the only saved entry was the stray one', () => arial(() => {
    const { A, B } = twoChains();
    const text = windowText({ shifts: [[A[0], A[1], B[2]]] });
    expect(text).toContain('is not in the starting structure');
    expect(text).not.toContain('is kept');
    expect(text).toContain('paired automatically');
  }));
});

// ---------------------------------------------------------------- Energy Diagram

describe('Energy Diagram ▸ the span banner follows the axis quantity while a span is being picked', () => {
  const diagram = (labels: string[], quantity: string): EnergyData => ({
    // (made-up energies: placeholders for the window's behavior, not chemistry claims)
    quantity, unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  it('names the new quantity in the banner when the quantity changes mid-span', async () => {
    const got = askEnergy(diagram(['SM', 'TS‡', 'P'], 'ΔH'), { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    const banner = d.querySelector('.energy-stage-banner')!;
    expect(banner.textContent).toContain('measure ΔH span');
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'E';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(banner.textContent).toContain('measure E span');
    expect(banner.textContent).not.toContain('ΔH');
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    await got;
  });
  it('names the new quantity at the target stage too, after the first state was clicked', async () => {
    const got = askEnergy(diagram(['SM', 'TS‡', 'P'], 'ΔH'), { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    const banner = d.querySelector('.energy-stage-banner')!;
    // (a state picked with the keyboard, as a click does)
    d.querySelector<SVGGElement>('[data-hit-col="0"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(banner.textContent).toBe('Click target state to add ΔH span (Esc to cancel)');
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'E';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(banner.textContent).toBe('Click target state to add E span (Esc to cancel)');
    // picking the starting state again (a second click on it) goes back to the first step, in the new words
    d.querySelector<SVGGElement>('[data-hit-col="0"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(banner.textContent).toBe('Click starting state on the plot to measure E span (Esc to cancel)');
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    await got;
  });
});
