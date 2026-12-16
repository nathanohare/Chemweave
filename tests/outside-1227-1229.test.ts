// @vitest-environment jsdom
//
// Outside review of the fixes in coordinators #1227 and #1229 (side B). One describe per fix. Every
// drawing, file and clipboard text is built here. No chemistry values: atoms and chains stand for
// any structure (no source needed: pure geometry and text).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { newPlate, putPlate } from '../src/design/plates';
import { moCaptionRoles } from '../src/design/mo';
import { energyNumber, splitPasteLine } from '../src/ui/energy-dialog';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';

beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  window.requestAnimationFrame = () => 0;
  // (a canvas that draws nothing)
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

function setup(doc: Doc) {
  document.body.replaceChildren();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  const pointer = (type: string, at: { x: number; y: number }) => {
    const pos = r.toScreen(at);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, pointerType: 'mouse', bubbles: true, buttons: type === 'pointerup' ? 0 : 1 }));
  };
  return { ed, pointer };
}

describe('Deleting a text in a ChemDraw step keeps the rest of the file\'s step as it was', () => {
  // A step whose starting material is off the arrow's line (a stand-in for any scheme drawn so).
  const frag = (id: number, x: number, y: number) => `<fragment id="${id + 10}"><n id="${id}" p="${x} ${y}"/></fragment>`;
  const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">' + frag(1, 100, 100) + frag(2, 150, 20) + frag(3, 400, 100)
    + '<arrow id="40" Head3D="360 100 0" Tail3D="180 100 0" FillType="None" ArrowheadHead="Full"/>'
    + '<t id="50" p="250 80"><s font="3" size="10">text</s></t>'
    + '<scheme id="30"><step id="31" ReactionStepReactants="11 12" ReactionStepProducts="13" ReactionStepArrows="40" ReactionStepObjectsAboveArrow="50"/></scheme></page></CDXML>';
  const stepOf = (xml: string) => (xml.match(/<step[^>]*>/g) ?? [])[0] ?? '';

  it('saves both starting materials after the text above the arrow is deleted', () => {
    const doc = readCdxml(file).doc;
    expect(stepOf(writeCdxml(doc))).toContain('ReactionStepReactants="11 12"');
    doc.edit('Delete', () => { for (const c of [...doc.captions.keys()]) doc.removeCaption(c); });
    const step = stepOf(writeCdxml(doc));
    expect(step).toContain('ReactionStepReactants="11 12"');
    expect(step).not.toContain('ReactionStepObjectsAboveArrow');
  });
});

describe('Erasing one text of an MO diagram leaves the others named by their own place', () => {
  it('keeps every other text at its place in the diagram\'s list', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const before = [...doc.shapes.get(id)!.frame!.captions];
    expect(before.length).toBeGreaterThan(3);
    expect(moCaptionRoles(doc.shapes.get(id)!.plate!.mo!).length).toBe(before.length);
    doc.edit('Delete', () => { doc.removeCaption(before[0]); });
    const after = doc.shapes.get(id)!.frame!.captions;
    // (each text that is still there is where it was in the list, so its role is the same)
    for (let i = 1; i < before.length; i++) expect(after.indexOf(before[i])).toBe(i);
  });
});

describe('Double and Triple Bond dragged over a bond kept with a ChemDraw order replace that order', () => {
  const run = (tool: string, order: number, fileOrder: string) => {
    const doc = new Doc();
    const ids = doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(114.4, 100).id;
      return { a, b, bond: doc.addBond(a, b, order).id };
    });
    doc.edit('Read', () => doc.updateBond(ids.bond, { fileOrder }));
    const { ed, pointer } = setup(doc);
    ed.setTool(tool);
    pointer('pointerdown', { x: 100, y: 100 });
    pointer('pointermove', { x: 107, y: 100 });
    pointer('pointermove', { x: 114.4, y: 100 });
    pointer('pointerup', { x: 114.4, y: 100 });
    return doc.bonds.get(ids.bond)!;
  };
  it('makes a plain double bond when the Double Bond is dragged from one end to the other', () => {
    const b = run('bond-double', 2, '2.5');
    expect(b.fileOrder).toBeUndefined();
    expect(b.order).toBe(2);
  });
  it('makes a plain triple bond when the Triple Bond is dragged from one end to the other', () => {
    const b = run('bond-triple', 3, '3.5');
    expect(b.fileOrder).toBeUndefined();
    expect(b.order).toBe(3);
  });
});

describe('Erasing an atom and a bond together leaves Smart Scheme frames their own species', () => {
  /** Atoms in a chain, and a Smart Scheme species frame holding each of the given atoms. */
  const build = (n: number, held: number[]) => {
    const doc = new Doc();
    const a: number[] = [], frames: number[] = [];
    doc.edit('build', () => {
      for (let i = 0; i < n; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
      for (let i = 0; i + 1 < n; i++) doc.addBond(a[i], a[i + 1], 1);
      for (const h of held) frames.push(doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 80, y2: 10, smart: { species: [] }, frame: { atoms: [a[h]], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id);
    });
    const bond = (p: number, q: number) => [...doc.bonds.values()].find((b) => (b.a1 === a[p] && b.a2 === a[q]) || (b.a1 === a[q] && b.a2 === a[p]))!.id;
    return { doc, a, frames, bond };
  };
  const atomsOf = (doc: Doc, f: number) => [...doc.shapes.get(f)!.frame!.atoms].sort((x, y) => x - y);

  it('does not give a frame the structure another frame holds, past a bond cut beside the atom', () => {
    // A-B-C-D: one frame holds A, another D; B goes and so does the bond C-D
    const { doc, a, frames, bond } = build(4, [0, 3]);
    doc.edit('Erase', () => { doc.removeAtom(a[1]); doc.removeBond(bond(2, 3)); });
    // (C, held by neither, may stay with both; what each frame holds stays its own)
    expect(atomsOf(doc, frames[0])).not.toContain(a[3]);
    expect(atomsOf(doc, frames[1])).not.toContain(a[0]);
    expect(atomsOf(doc, frames[0])).toContain(a[0]);
    expect(atomsOf(doc, frames[1])).toContain(a[3]);
  });
  it('does not give a frame the structure another frame holds when only an atom between them goes', () => {
    // A-B-C: B goes, one frame holds A, another C
    const { doc, a, frames } = build(3, [0, 2]);
    doc.edit('Erase', () => { doc.removeAtom(a[1]); });
    expect(atomsOf(doc, frames[0])).toEqual([a[0]]);
    expect(atomsOf(doc, frames[1])).toEqual([a[2]]);
  });
});

describe('A refused copy stays refused while focus moves inside the page', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown };
  const realItem = g.ClipboardItem;
  afterEach(async () => {
    (await import('../src/io/clipboard')).forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem;
  });
  async function refused() {
    const clip = await import('../src/io/clipboard');
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { throw new Error('NotAllowedError'); } } });
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(100, 100).id, b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
    await clip.copyDrawing(d, null);
    expect(clip.copyWasRefused()).toBe(true);
    return clip;
  }
  it('is not cleared when the drawing canvas loses focus to a text box', async () => {
    const clip = await refused();
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    canvas.dispatchEvent(new Event('blur'));
    expect(clip.copyWasRefused()).toBe(true);
  });
  it('is cleared when the window itself is left', async () => {
    const clip = await refused();
    window.dispatchEvent(new Event('blur'));
    expect(clip.copyWasRefused()).toBe(false);
  });
});

describe('Energy Diagram paste ▸ a line mixing commas with and without a space', () => {
  it('splits every comma that is not a decimal comma', () => {
    expect(splitPasteLine('TS,12, 15')).toEqual(['TS', '12', '15']);
    expect(splitPasteLine('SM,, 5')).toEqual(['SM', '', '5']);
    expect(splitPasteLine('SM,0, TS, 15')).toEqual(['SM', '0', 'TS', '15']);
  });
  it('still keeps a decimal comma in a cell beside a unit or in a bare number', () => {
    expect(splitPasteLine('TS1, 0,1 Eh')).toEqual(['TS1', '0,1 Eh']);
    expect(splitPasteLine('TS1, 1,5')).toEqual(['TS1', '1,5']);
    expect(splitPasteLine('0,1 Eh, 0,2 Eh')).toEqual(['0,1 Eh', '0,2 Eh']);
  });
});

describe('Energy Diagram paste ▸ a letter after a number is a unit only after a space or a unit\'s own name', () => {
  it('splits a compound\'s number such as 1a from the energy beside it', () => {
    expect(splitPasteLine('TS1,1,2a')).toEqual(['TS1', '1', '2a']);
    expect(splitPasteLine('SM,0,1a')).toEqual(['SM', '0', '1a']);
  });
  it('keeps a value with a unit written after a space or against the number', () => {
    expect(splitPasteLine('0,1 kJ')).toEqual(['0,1 kJ']);
    expect(splitPasteLine('0,1kJ/mol')).toEqual(['0,1kJ/mol']);
    expect(splitPasteLine('TS1,0,1 Eh')).toEqual(['TS1', '0,1 Eh']);
  });
});

describe('Energy Diagram paste ▸ a long number followed by a letter is read at once', () => {
  it('reads a line of tens of thousands of digits and a letter without stalling', () => {
    const t0 = performance.now();
    energyNumber('1'.repeat(40000) + 'x');
    splitPasteLine('TS,' + '1'.repeat(40000) + 'x');
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('Energy Diagram species ▸ two different drawn structures on the same points are two species', () => {
  /** Two carbons 14.4 apart joined by a bond of the given order and look: a stand-in for any drawn structure. */
  const bonded = (order: number, display: 'solid' | 'wedge' = 'solid', flip = false) => {
    const d = new Doc();
    d.edit('draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0).id; d.addBond(flip ? b : a, flip ? a : b, order, display); });
    return d.contents();
  };
  const data = (x: ReturnType<typeof bonded>, y: ReturnType<typeof bonded>): EnergyData => ({
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120,
    paths: [
      { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: x }, { label: 'P', g: -5 }] },
      { name: 'B', color: '#ff0000', points: [{ label: 'SM', g: 0, drawn: y }, { label: 'P', g: -8 }] },
    ],
  });
  const atomsOf = (d: EnergyData, redraw = false) => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }); });
    if (redraw) doc.edit('Redraw', () => { putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }, id); });
    return doc.atoms.size;
  };
  it('draws both when only the bond order differs', () => {
    expect(atomsOf(data(bonded(1), bonded(2)))).toBe(4);
    expect(atomsOf(data(bonded(1), bonded(2)), true)).toBe(4);
  });
  it('draws both when only a wedge\'s direction differs (the two ways round a stereocenter)', () => {
    expect(atomsOf(data(bonded(1, 'wedge'), bonded(1, 'wedge', true)))).toBe(4);
  });
  it('draws a shared structure once', () => {
    expect(atomsOf(data(bonded(2), bonded(2)))).toBe(2);
  });
  it('tells atoms by label and isotope too', () => {
    const labeled = (label: string | null, isotope = 0) => {
      const d = new Doc();
      d.edit('draw', () => { const a = d.addAtom(0, 0).id; d.addAtom(14.4, 0); d.updateAtom(a, { label, isotope }); });
      return d.contents();
    };
    expect(atomsOf(data(labeled(null), labeled('X')))).toBe(4);
    expect(atomsOf(data(labeled(null), labeled(null, 13)))).toBe(4);
  });
});

describe('Energy Diagram species ▸ a file geometry never hides a drawn structure, whichever pathway comes first', () => {
  const two = (() => { const d = new Doc(); d.edit('draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0).id; d.addBond(a, b, 1); }); return d.contents(); })();
  const three = (() => { const d = new Doc(); d.edit('draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0).id, c = d.addAtom(28.8, 0).id; d.addBond(a, b, 1); d.addBond(b, c, 1); }); return d.contents(); })();
  const geom = [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'C', x: 1.5, y: 0, z: 0 }];
  type Pt = EnergyData['paths'][number]['points'][number];
  const make = (...firsts: Pt[]): EnergyData => ({
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120, structures: '2d',
    paths: firsts.map((q, i) => ({ name: 'P' + i, color: '#000000', points: [q, { label: 'P', g: -5 - i }] })),
  });
  const count = (d: EnergyData) => {
    const dc = new Doc();
    dc.edit('Energy', () => { putEnergy(dc, plainMeasure(dc), d, { x: 0, y: 0 }); });
    return { atoms: dc.atoms.size, shapes: dc.shapes.size };
  };
  // (the same diagram with the geometry left off: what the geometry must not change)
  it('draws both hand-drawn structures when a geometry comes first', () => {
    const bare = count(make({ label: 'SM', g: 0 }, { label: 'SM', g: 0, drawn: two }, { label: 'SM', g: 0, drawn: three }));
    expect(bare.atoms).toBe(5);
    expect(count(make({ label: 'SM', g: 0, geom }, { label: 'SM', g: 0, drawn: two }, { label: 'SM', g: 0, drawn: three }))).toEqual(bare);
  });
  it('draws the same when the geometry comes last', () => {
    const bare = count(make({ label: 'SM', g: 0, drawn: two }, { label: 'SM', g: 0, drawn: three }, { label: 'SM', g: 0 }));
    expect(bare.atoms).toBe(5);
    expect(count(make({ label: 'SM', g: 0, drawn: two }, { label: 'SM', g: 0, drawn: three }, { label: 'SM', g: 0, geom }))).toEqual(bare);
  });
});
