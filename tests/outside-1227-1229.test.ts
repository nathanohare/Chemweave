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
import { soundContents } from '../src/io/clip-check';
import { ENERGY_DEFAULTS, putEnergy, speciesSig, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { orbitalParts, putOrbital, type OrbitalSpec } from '../src/chem/orbitals';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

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

describe('Deleting a text in a step opened from a file keeps the rest of the file\'s step as it was', () => {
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
  /** What each text of the diagram names (a level's name, a column's title), by the text it is. */
  const roles = (doc: Doc, id: number) => {
    const sh = doc.shapes.get(id)!;
    return new Map(moCaptionRoles(sh.plate!.mo!).map((role, i) => [sh.frame!.captions[i], JSON.stringify(role)]));
  };
  it('keeps every other text named as it was', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const before = [...doc.shapes.get(id)!.frame!.captions];
    expect(before.length).toBeGreaterThan(3);
    expect(moCaptionRoles(doc.shapes.get(id)!.plate!.mo!).length).toBe(before.length);
    const was = roles(doc, id);
    doc.edit('Delete', () => { doc.removeCaption(before[0]); });
    const now = roles(doc, id);
    expect(now.size).toBe(before.length - 1);
    // (each text that is still there names what it named, in the list as it is now)
    for (const [c, role] of now) expect(role).toBe(was.get(c));
    // (and the list is as long as the texts there are, as a file keeps it)
    expect(doc.shapes.get(id)!.frame!.captions.length).toBe(now.size);
  });
  it('names the same texts after the drawing is saved to a CDXML file and opened again', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const text = (dc: Doc, c: number) => dc.captions.get(c)!.runs.map((r) => r.text).join('');
    const named = (dc: Doc, sid: number) => {
      const sh = dc.shapes.get(sid)!, mo = sh.plate!.mo!;
      return moCaptionRoles(mo).map((role, i) => ({ role: JSON.stringify(role), text: text(dc, sh.frame!.captions[i]) }));
    };
    const at = doc.shapes.get(id)!.frame!.captions.indexOf(doc.shapes.get(id)!.frame!.captions[1]);
    expect(at).toBe(1);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[1]); });
    const mine = named(doc, id);
    const back = readCdxml(writeCdxml(doc, { name: 'mo.cdxml', textMeasure: (t, z) => t.length * z * 0.5 })).doc;
    const sid = [...back.shapes.values()].find((x) => x.plate?.mo)!.id;
    expect(named(back, sid)).toEqual(mine);
  });
});

describe('Double and Triple Bond dragged over a bond change it the way a click does', () => {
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

  /** A bond of the given order (and second line), then the tool clicked on it or dragged over it from one end to the other. */
  const result = (tool: string, order: number, how: 'click' | 'drag', line2?: 'dash' | 'bold') => {
    const doc = new Doc();
    const bond = doc.edit('Draw', () => { const a = doc.addAtom(100, 100).id, b = doc.addAtom(114.4, 100).id; return doc.addBond(a, b, order, 'solid', line2 ? { line2 } : {}).id; });
    const { ed, pointer } = setup(doc);
    ed.setTool(tool);
    if (how === 'click') { pointer('pointerdown', { x: 107.2, y: 100 }); pointer('pointerup', { x: 107.2, y: 100 }); }
    else { pointer('pointerdown', { x: 100, y: 100 }); pointer('pointermove', { x: 107, y: 100 }); pointer('pointermove', { x: 114.4, y: 100 }); pointer('pointerup', { x: 114.4, y: 100 }); }
    const b = doc.bonds.get(bond)!;
    return { order: b.order, display: b.display, line2: b.line2, dpos: b.dpos };
  };
  it('gives the same bond as a click when Double or Triple Bond is dragged over a bond of another order', () => {
    for (const [tool, order, line2] of [['bond-double', 1, undefined], ['bond-triple', 2, undefined], ['bond-triple', 2, 'dash'], ['bond-double-dash', 2, undefined], ['bond-double', 3, undefined]] as const) {
      expect(result(tool, order, 'drag', line2), `${tool} over order ${order} ${line2 ?? ''}`).toEqual(result(tool, order, 'click', line2));
    }
  });
  it('drops a second line the new order has no use for', () => {
    expect(result('bond-triple', 2, 'drag', 'dash').line2).toBeUndefined();
  });
  it('Tautomeric Triple Bond makes a triple bond with a dashed third line, and moves the line when used on one', () => {
    for (const order of [1, 2, 3]) for (const how of ['click', 'drag'] as const) expect(result('bond-triple-dash', order, how), `${order} ${how}`).toMatchObject({ order: 3, line2: 'dash' });
    expect(result('bond-triple-dash', 3, 'click', 'dash')).toMatchObject({ order: 3, line2: 'dash', dpos: 'right' });
    expect(result('bond-triple', 3, 'click', 'dash').line2).toBeUndefined();
    expect(result('bond-double', 3, 'click', 'dash').line2).toBeUndefined();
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
    // (C, held by neither, stays with exactly one of them; what each frame holds stays its own)
    expect([frames[0], frames[1]].filter((f) => atomsOf(doc, f).includes(a[2])).length).toBe(1);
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
  it('keeps a number written with thousands marks whole', () => {
    expect(splitPasteLine('SM, 1,234.5')).toEqual(['SM', '1,234.5']);
  });
  it('keeps a decimal comma with an exponent whole', () => {
    expect(splitPasteLine('TS,1,5e-3, 2')).toEqual(['TS', '1,5e-3', '2']);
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
  it('keeps a decimal-comma value with the units energies are written in', () => {
    expect(splitPasteLine('SM,0,1kT')).toEqual(['SM', '0,1kT']);
    expect(splitPasteLine('SM,0,1cm-1')).toEqual(['SM', '0,1cm-1']);
    expect(splitPasteLine('SM,0,1a.u.')).toEqual(['SM', '0,1a.u.']);
    expect(splitPasteLine('SM,0,1 a.u.')).toEqual(['SM', '0,1 a.u.']);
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

describe('Energy Diagram species ▸ what makes two drawn structures one species', () => {
  const two = (display: 'solid' | 'dash' | 'wavy' | 'bold', flip: boolean, radical?: 'doublet') => {
    const d = new Doc();
    d.edit('draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0).id; d.updateAtom(a, { radical }); d.addBond(flip ? b : a, flip ? a : b, 1, display); });
    return d.contents();
  };
  it('reads a bond with no direction the same from either end, whatever its look', () => {
    for (const look of ['dash', 'wavy', 'bold'] as const) expect(speciesSig(two(look, false)), look).toBe(speciesSig(two(look, true)));
  });
  it('tells a radical from an atom without one', () => {
    expect(speciesSig(two('solid', false, 'doublet'))).not.toBe(speciesSig(two('solid', false)));
  });
  it('does not mix up atom labels holding commas and bars with separate atoms', () => {
    // (one atom labeled "x:0:0,6:0:0:y" and two atoms labeled "x" and "y": the same text once written without care)
    const at = (id: number, label: string, x: number) => ({ id, x, y: 0, z: 6, charge: 0, label }) as never;
    const one = { atoms: [at(1, 'x:0:0,6:0:0:y', 0)], bonds: [] };
    const sep = { atoms: [at(1, 'x', 0), at(2, 'y', 0)], bonds: [] };
    expect(speciesSig(one)).not.toBe(speciesSig(sep));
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

describe('Energy Diagram species ▸ a point with no energy before a shared species leaves its column alone', () => {
  const two = (() => { const d = new Doc(); d.edit('draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0).id; d.addBond(a, b, 1); }); return d.contents(); })();
  const geom = [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'C', x: 1.5, y: 0, z: 0 }];
  type Pt = EnergyData['paths'][number]['points'][number];
  /** Two pathways sharing their second column's species (the same energy and name); one has no energy in its first column. */
  const make = (withGap: Pt, other: Pt, flip: boolean): EnergyData => {
    const gapPath = { name: 'G', color: '#000000', points: [{ label: 'N', g: null }, withGap, { label: 'P', g: -5 }] as Pt[] };
    const fullPath = { name: 'F', color: '#ff0000', points: [{ label: 'X', g: -1 }, other, { label: 'P', g: -6 }] as Pt[] };
    return { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140, structures: '2d', paths: flip ? [fullPath, gapPath] : [gapPath, fullPath] };
  };
  const count = (d: EnergyData) => {
    const dc = new Doc();
    dc.edit('Energy', () => { putEnergy(dc, plainMeasure(dc), d, { x: 0, y: 0 }); });
    return { atoms: dc.atoms.size, shapes: dc.shapes.size };
  };
  for (const flip of [false, true]) {
    const order = flip ? 'the pathway with the gap second' : 'the pathway with the gap first';
    it(`draws no geometry beside a structure drawn for the species (${order})`, () => {
      const SM = { label: 'SM', g: 0 };
      const bare = count(make({ ...SM }, { ...SM, drawn: two }, flip));
      expect(bare.atoms).toBe(2);
      expect(count(make({ ...SM, geom }, { ...SM, drawn: two }, flip))).toEqual(bare);
      expect(count(make({ ...SM, drawn: two }, { ...SM, geom }, flip))).toEqual(bare);
    });
    it(`keeps a copy put on the diagram by hand over the drawn one through a redraw (${order})`, () => {
      const SM = { label: 'SM', g: 0 };
      const doc = new Doc();
      const m = plainMeasure(doc);
      const d = make({ ...SM, drawn: two }, { ...SM, drawn: two }, flip);
      const id = doc.edit('Energy', () => putEnergy(doc, m, d, { x: 0, y: 0 }));
      expect(doc.atoms.size).toBe(2);
      // (the same structure laid over the drawn one, as a copy put on by hand)
      const copy = doc.edit('Copy', () => { const a = doc.addAtom(0.05, 0.05, 6), b = doc.addAtom(14.45, 0.05, 6); doc.addBond(a.id, b.id, 1); return [a.id, b.id]; });
      // (moved to where the drawn one is)
      const drawn = [...doc.atoms.values()].filter((x) => !copy.includes(x.id));
      doc.edit('Place', () => { for (const [i, c] of copy.entries()) doc.updateAtom(c, { x: drawn[i].x + 0.05, y: drawn[i].y + 0.05 }); const f = doc.shapes.get(id)!.frame!; doc.updateShape(id, { frame: { ...f, atoms: [...f.atoms, copy[0]] } }); });
      doc.edit('Redraw', () => { putEnergy(doc, m, doc.shapes.get(id)!.energy!, { x: 0, y: 0 }, id); });
      expect(copy.every((c) => doc.atoms.has(c))).toBe(true);
      expect(doc.atoms.size).toBe(4);
    });
  }
});

describe('Energy Diagram redraw ▸ only what the diagram drew where it draws is taken for its own', () => {
  const bonded = (order: number) => {
    const d = new Doc();
    d.edit('draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0).id; d.addBond(a, b, order); });
    return d.contents();
  };
  const withCopy = (order: number, at: { x: number; y: number }, first: boolean, drawnBoth: boolean) => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const x = bonded(1), y = bonded(2);
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140,
      paths: [
        { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: x }, { label: 'P', g: -5 }] },
        { name: 'B', color: '#ff0000', points: [{ label: 'SM', g: 0, ...(drawnBoth ? { drawn: y } : {}) }, { label: 'P', g: -8 }] },
      ],
    };
    const id = doc.edit('Energy', () => putEnergy(doc, m, data, { x: 0, y: 0 }));
    // (a copy of the structure put on by hand)
    const copy = doc.edit('Copy', () => { const a = doc.addAtom(at.x, at.y, 6), b = doc.addAtom(at.x + 14.4, at.y, 6); doc.addBond(a.id, b.id, order); return [a.id, b.id]; });
    doc.edit('In', () => { const f = doc.shapes.get(id)!.frame!; doc.updateShape(id, { frame: { ...f, atoms: first ? [copy[0], ...f.atoms] : [...f.atoms, copy[0]] } }); });
    return { doc, m, id, copy, data };
  };
  it('keeps a copy put on an older diagram away from where its structure is drawn', () => {
    // (an older diagram drew one structure for the two pathways' species; the other was put there by hand)
    const { doc, m, id, copy, data } = withCopy(2, { x: 300, y: 300 }, false, false);
    doc.edit('Older', () => { doc.updateShape(id, { energy: { ...doc.shapes.get(id)!.energy!, paths: data.paths.map((p, i) => (i ? { ...p, points: p.points.map((q, k) => (k ? q : { ...q, drawn: bonded(2) })) } : p)) } }); });
    doc.edit('Redraw', () => { putEnergy(doc, m, doc.shapes.get(id)!.energy!, { x: 0, y: 0 }, id); });
    expect(copy.every((c) => doc.atoms.has(c))).toBe(true);
  });
  it('keeps a copy that differs from the drawn structure only in a bond, even listed before it', () => {
    const { doc, m, id, copy } = withCopy(3, { x: 0.05, y: 0.05 }, true, false);
    // (laid over the drawn structure: the same atoms, a triple bond for its single one)
    const drawn = [...doc.atoms.values()].filter((a) => !copy.includes(a.id));
    doc.edit('Place', () => { for (const [i, c] of copy.entries()) doc.updateAtom(c, { x: drawn[i].x + 0.05, y: drawn[i].y + 0.05 }); });
    doc.edit('Redraw', () => { putEnergy(doc, m, doc.shapes.get(id)!.energy!, { x: 0, y: 0 }, id); });
    expect(copy.every((c) => doc.atoms.has(c))).toBe(true);
  });
});

describe('A pasted orbital tag with a number a file would not keep keeps the tag', () => {
  it('leaves the number off and keeps the orbital\'s kind, look and part', () => {
    const doc = new Doc();
    doc.edit('Orbital', () => { putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 30 }, { x: 0, y: 0 }, undefined, 3); });
    for (const bad of [1.5, 0, 2 ** 40, -2]) {
      const raw = JSON.parse(JSON.stringify(doc.contents()));
      for (const sh of raw.shapes) if (sh.orb) sh.orb.id = bad;
      const got = soundContents(raw);
      expect(got, String(bad)).not.toBeNull();
      const tagged = got!.shapes.filter((x) => x.orb);
      expect(tagged.length, String(bad)).toBe(2);
      for (const sh of tagged) { expect(sh.orb!.id).toBeUndefined(); expect(sh.orb!.kind).toBe('p'); }
    }
  });
  it('keeps a number that is fine', () => {
    const doc = new Doc();
    doc.edit('Orbital', () => { putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 30 }, { x: 0, y: 0 }, undefined, 3); });
    const raw = JSON.parse(JSON.stringify(doc.contents()));
    for (const sh of raw.shapes) if (sh.orb) sh.orb.id = 2 ** 32 - 1;
    expect(soundContents(raw)!.shapes.filter((x) => x.orb).every((x) => x.orb!.id === 2 ** 32 - 1)).toBe(true);
  });
});

const MAX_ID = 2 ** 32 - 1;
const orbSpec = (angle: number): OrbitalSpec => ({ kind: 'p', look: 'shaded', angle, size: 30 });
const noSel = (shapes: number[]) => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set(shapes) });

describe('Orbital numbers stay within the size a file keeps for an id', () => {
  /** A drawing whose one orbital already has the largest number a file keeps. */
  function atTop() {
    const doc = new Doc();
    let top: number[] = [];
    doc.edit('Orbital', () => {
      top = putOrbital(doc, orbSpec(0), { x: 0, y: 0 }, undefined, 3);
      for (const id of top) doc.updateShape(id, { orb: { ...doc.shapes.get(id)!.orb!, id: MAX_ID } });
    });
    return { doc, top };
  }
  it('gives a new orbital a number a file would keep', () => {
    const { doc } = atTop();
    let made: number[] = [];
    doc.edit('Orbital', () => { made = putOrbital(doc, orbSpec(90), { x: 80, y: 0 }, undefined, 4); });
    const n = doc.shapes.get(made[0])!.orb!.id!;
    expect(Number.isInteger(n) && n > 0 && n <= MAX_ID).toBe(true);
    expect(n).not.toBe(MAX_ID);
  });
  it('numbers the parts of an older file as it is copied within that size', () => {
    const { doc, top } = atTop();
    let old: number[] = [];
    doc.edit('Old file', () => {
      old = putOrbital(doc, orbSpec(90), { x: 80, y: 0 }, undefined, 4);
      for (const id of old) { const { id: _gone, ...rest } = doc.shapes.get(id)!.orb!; doc.updateShape(id, { orb: rest }); }
    });
    const copy = extractDrawing(doc, noSel([...old]));
    for (const sh of copy.shapes.values()) expect(sh.orb!.id! <= MAX_ID).toBe(true);
    const all = extractDrawing(doc, noSel([...top, ...old]));
    const ids = [...all.shapes.values()].map((x) => x.orb!.id!);
    expect(ids.every((n) => n > 0 && n <= MAX_ID)).toBe(true);
    expect(new Set(ids).size).toBe(2);
  });
  it('numbers a pasted orbital within that size, apart from the orbital already there', () => {
    const { doc, top } = atTop();
    const src = extractDrawing(doc, noSel(top));
    const pasted = [...insertDrawing(doc, src, { x: 0, y: 60 }).shapes];
    expect(pasted.length).toBe(top.length);
    const n = doc.shapes.get(pasted[0])!.orb!.id!;
    expect(n > 0 && n <= MAX_ID && n !== MAX_ID).toBe(true);
  });
  it('keeps the number of a CDXML orbital lobe only when it is a whole number a file keeps', () => {
    const read = (id: number) => {
      const doc = new Doc();
      let made: number[] = [];
      doc.edit('Orbital', () => {
        made = putOrbital(doc, orbSpec(0), { x: 0, y: 0 }, undefined, 3);
        for (const m of made) doc.updateShape(m, { orb: { ...doc.shapes.get(m)!.orb!, id } });
      });
      const back = readCdxml(writeCdxml(doc, { name: 'o.cdxml', textMeasure: (t, z) => t.length * z * 0.5 })).doc;
      return [...back.shapes.values()].filter((x) => x.orb).map((x) => x.orb!.id);
    };
    expect(read(5)).toEqual([5, 5]);
    for (const bad of [1.5, 0, 2 ** 32, -3]) expect(read(bad)).toEqual([undefined, undefined]);
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const opts: PptxOptions = {
  async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', png: PNG, box: { x1: 0, y1: 0, x2: 10, y2: 10 } }; },
  async svgToPng() { return PNG; },
};
const SLIDE2 = 'ppt/slides/slide2.xml';
async function deckOf(fill: (host: Doc) => void): Promise<Record<string, Uint8Array>> {
  const host = new Doc();
  const deck = Deck.blank(host);
  deck.attach();
  deck.addSlide('blank');
  host.edit('Draw', () => fill(host));
  return unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((sl, i) => ({ layout: sl.layout, doc: deck.docOf(i), notes: sl.notes })) }, opts));
}
describe('A PowerPoint orbital tag is read only when it is sound', () => {
  it('does not throw when a tag\'s part is not a number and the orbital is then edited', async () => {
    const p = await deckOf((host) => { putOrbital(host, { kind: 'sp3', look: 'shaded', angle: 300, size: 20 }, { x: 300, y: 300 }, undefined, 3); });
    // (the orbital's tag is kept in the slide's tag parts)
    const tags = Object.keys(p).filter((k) => /^ppt\/tags\/.*\.xml$/.test(k));
    expect(tags.some((k) => strFromU8(p[k]).includes('&quot;part&quot;:0'))).toBe(true);
    const bad = { ...p };
    for (const k of tags) bad[k] = new Uint8Array(strToU8(strFromU8(p[k]).replace(/&quot;part&quot;:\d+/g, '&quot;part&quot;:{&quot;toString&quot;:null}')));
    const shapes = [...readPptx(zipSync(bad)).slides[1].contents.shapes.values()];
    const read = new Doc();
    read.edit('Read', () => { for (const sh of shapes) { const { id: _id, ...rest } = sh; read.addShape(rest); } });
    for (const sh of read.shapes.values()) expect(() => orbitalParts(read, sh.id)).not.toThrow();
  });
});

describe('Orbitals grouped together in PowerPoint stay two orbitals', () => {
  it('keeps two orbitals apart when their groups are grouped together in PowerPoint', async () => {
    const p = await deckOf((host) => {
      const a = putOrbital(host, { kind: 'sp3', look: 'shaded', angle: 300, size: 20 }, { x: 200, y: 300 }, undefined, 3);
      const b = putOrbital(host, { kind: 'sp3', look: 'shaded', angle: 120, size: 20 }, { x: 400, y: 300 }, undefined, 4);
      // (two copies of one orbital, as a duplicate in PowerPoint keeps its tag: the same orbital number)
      for (const id of [...a, ...b]) host.updateShape(id, { orb: { ...host.shapes.get(id)!.orb!, id: 1 } });
    });
    const xml = strFromU8(p[SLIDE2]);
    const first = xml.indexOf('<p:grpSp>'), last = xml.lastIndexOf('</p:grpSp>') + '</p:grpSp>'.length;
    expect((xml.match(/<p:grpSp>/g) ?? []).length).toBe(2);
    const frame = '<a:off x="0" y="0"/><a:ext cx="9144000" cy="6858000"/><a:chOff x="0" y="0"/><a:chExt cx="9144000" cy="6858000"/>';
    const outer = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="Group 900"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${frame}</a:xfrm></p:grpSpPr>${xml.slice(first, last)}</p:grpSp>`;
    const regrouped = xml.slice(0, first) + outer + xml.slice(last);
    const back = new Doc();
    const shapes = [...readPptx(zipSync({ ...p, [SLIDE2]: new Uint8Array(strToU8(regrouped)) })).slides[1].contents.shapes.values()].filter((x) => x.orb);
    back.edit('Read', () => { for (const sh of shapes) { const { id: _id, ...rest } = sh; back.addShape(rest); } });
    const ids = [...back.shapes.values()].map((x) => x.id);
    expect(ids.length).toBe(4);
    const one = orbitalParts(back, ids[0]).map((x) => x.id);
    expect(one.length).toBe(2);
    expect(one).not.toContain(ids[2]);
  });
});

describe('Orbitals of one shape grouped together in PowerPoint stay two orbitals', () => {
  it('keeps two single-shape orbitals with one orbital number apart when they are grouped', async () => {
    const p = await deckOf((host) => {
      const a = putOrbital(host, { kind: 's', look: 'outline', angle: 0, size: 20 }, { x: 200, y: 300 });
      const b = putOrbital(host, { kind: 's', look: 'outline', angle: 0, size: 20 }, { x: 400, y: 300 });
      expect(a.length + b.length).toBe(2);
      for (const id of [...a, ...b]) host.updateShape(id, { orb: { ...host.shapes.get(id)!.orb!, id: 1 } });
    });
    const xml = strFromU8(p[SLIDE2]);
    // (each orbital is a picture of its own on the slide, its drawing in the picture's tag)
    const first = xml.indexOf('<p:pic>'), last = xml.lastIndexOf('</p:pic>') + '</p:pic>'.length;
    expect((xml.match(/<p:pic>/g) ?? []).length).toBe(2);
    const frame = '<a:off x="0" y="0"/><a:ext cx="9144000" cy="6858000"/><a:chOff x="0" y="0"/><a:chExt cx="9144000" cy="6858000"/>';
    const outer = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="Group 900"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${frame}</a:xfrm></p:grpSpPr>${xml.slice(first, last)}</p:grpSp>`;
    const regrouped = xml.slice(0, first) + outer + xml.slice(last);
    const back = new Doc();
    const shapes = [...readPptx(zipSync({ ...p, [SLIDE2]: new Uint8Array(strToU8(regrouped)) })).slides[1].contents.shapes.values()].filter((x) => x.orb);
    back.edit('Read', () => { for (const sh of shapes) { const { id: _id, ...rest } = sh; back.addShape(rest); } });
    const ids = [...back.shapes.values()].map((x) => x.id);
    expect(ids.length).toBe(2);
    expect(orbitalParts(back, ids[0]).map((x) => x.id)).toEqual([ids[0]]);
  });
});

describe('Orbitals pinned into a diagram keep their own groups and orbital numbers', () => {
  it('reads two copies of one pinned orbital placed in a drawing as two orbitals', () => {
    const src = new Doc();
    src.edit('Structure', () => {
      const a = src.addAtom(0, 0).id;
      putOrbital(src, orbSpec(0), { x: 0, y: 0 }, a);
    });
    const contents = src.contents();
    expect(contents.shapes.some((x) => x.orb)).toBe(true);
    return import('../src/design/energy').then(({ placeContents }) => {
      const doc = new Doc();
      let one: { shapes: number[] } = { shapes: [] }, two: { shapes: number[] } = { shapes: [] };
      doc.edit('Place', () => { one = placeContents(doc, contents, 0, 0, true); two = placeContents(doc, contents, 100, 0, true); });
      expect(one.shapes.length).toBe(2);
      const parts = orbitalParts(doc, one.shapes[0]).map((x) => x.id).sort((x, y) => x - y);
      expect(parts).toEqual([...one.shapes].sort((x, y) => x - y));
      expect(orbitalParts(doc, two.shapes[0]).map((x) => x.id)).not.toContain(one.shapes[0]);
    });
  });
});

describe('Brackets placed with a held structure pair with their own other half', () => {
  it('gives a copy\'s two brackets a pair number of their own', async () => {
    const src = new Doc();
    src.edit('Structure', () => {
      const a = src.addAtom(0, 0).id;
      src.addShape({ kind: 'bracket', x1: -5, y1: -5, x2: 0, y2: 5, bracketPair: 1, pin: { on: 'atom', ref: [a], at: { x: 0, y: 0 }, hand: 1, was: { x: -2, y: 0 } } } as never);
      src.addShape({ kind: 'bracket', x1: 5, y1: -5, x2: 10, y2: 5, bracketPair: 1, pin: { on: 'atom', ref: [a], at: { x: 0, y: 0 }, hand: 1, was: { x: 7, y: 0 } } } as never);
    });
    const contents = src.contents();
    expect(contents.shapes.filter((x) => x.bracketPair === 1).length).toBe(2);
    const { placeContents } = await import('../src/design/energy');
    const doc = new Doc();
    let one: { shapes: number[] } = { shapes: [] }, two: { shapes: number[] } = { shapes: [] };
    doc.edit('Place', () => { one = placeContents(doc, contents, 0, 0, true); two = placeContents(doc, contents, 100, 0, true); });
    const pairOf = (ids: number[]) => new Set(ids.map((i) => doc.shapes.get(i)!.bracketPair));
    expect(one.shapes.length).toBe(2);
    expect(pairOf(one.shapes).size).toBe(1);
    expect([...pairOf(one.shapes)][0]).not.toBe([...pairOf(two.shapes)][0]);
  });
});

describe('Copying a drawing with many unnumbered grouped orbitals reads each orbital once', () => {
  const build = (n: number) => {
    const doc = new Doc();
    const all: number[] = [];
    doc.edit('Orbitals', () => {
      for (let i = 0; i < n; i++) {
        for (const id of putOrbital(doc, orbSpec(0), { x: i * 70, y: 0 }, undefined, i % 3 + 1)) {
          const { id: _gone, ...rest } = doc.shapes.get(id)!.orb!;
          doc.updateShape(id, { orb: rest });
          all.push(id);
        }
      }
    });
    return { doc, all };
  };
  it('goes through the drawing\'s shapes a few times, however many orbitals there are', () => {
    const { doc, all } = build(1000);
    const real = doc.shapes.values.bind(doc.shapes);
    let walks = 0;
    // (throws once past a generous bound, so the old way fails at once rather than running on)
    doc.shapes.values = (() => { if (++walks > 20) throw new Error('too many walks'); return real(); }) as never;
    const copy = extractDrawing(doc, noSel(all));
    expect(walks).toBeLessThanOrEqual(20);
    expect(copy.shapes.size).toBe(all.length);
  });
  it('numbers each orbital as its own, as before', () => {
    const { doc, all } = build(12);
    const copy = extractDrawing(doc, noSel(all));
    const ids = [...copy.shapes.values()].map((x) => x.orb!.id!);
    expect(new Set(ids).size).toBe(12);
  });
});

describe('A Smart Scheme frame is fitted again to what it holds after a piece is kept in it', () => {
  it('keeps the piece cut off in the same change as a text is deleted inside the frame', () => {
    const doc = new Doc();
    const a: number[] = [];
    let frame = 0, cap = 0;
    doc.edit('build', () => {
      for (let i = 0; i < 3; i++) a.push(doc.addAtom(i * 40, 0, 6).id);
      for (let i = 0; i < 2; i++) doc.addBond(a[i], a[i + 1], 1);
      cap = doc.addCaption({ x: 0, y: -20, runs: [{ text: 'note' }], justify: 'left' } as never).id;
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -30, x2: 90, y2: 10, smart: { species: [] }, frame: { atoms: [a[0]], captions: [cap], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
    });
    const { ed } = setup(doc);
    void ed;
    const bond = [...doc.bonds.values()].find((b) => (b.a1 === a[1] && b.a2 === a[2]))!.id;
    doc.edit('Erase', () => { doc.removeBond(bond); doc.removeCaption(cap); });
    const box = doc.shapes.get(frame)!;
    expect(doc.shapes.get(frame)!.frame!.atoms).toContain(a[2]);
    const x = doc.atoms.get(a[2])!.x;
    expect(Math.min(box.x1, box.x2)).toBeLessThanOrEqual(x);
    expect(Math.max(box.x1, box.x2)).toBeGreaterThanOrEqual(x);
  });
  it('says which frames it gave other contents to', () => {
    const doc = new Doc();
    const a: number[] = [];
    let frame = 0;
    doc.edit('build', () => {
      for (let i = 0; i < 3; i++) a.push(doc.addAtom(i * 40, 0, 6).id);
      for (let i = 0; i < 2; i++) doc.addBond(a[i], a[i + 1], 1);
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -30, x2: 90, y2: 10, smart: { species: [] }, frame: { atoms: [a[0]], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
    });
    let told: unknown[] = [];
    doc.afterForget = (changed) => { told = [...changed]; };
    const bond = [...doc.bonds.values()].find((b) => b.a1 === a[1] && b.a2 === a[2])!.id;
    doc.edit('Erase', () => { doc.removeBond(bond); });
    expect(told).toEqual([frame]);
  });
});
