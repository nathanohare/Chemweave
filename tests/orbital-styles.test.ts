// @vitest-environment jsdom
//
// How orbitals are drawn: lobes as in a line drawing, glossy lobes, and a π system's orbital as one
// blended surface; clear of the labels under them, and the same object whichever way they are drawn.

import { describe, expect, it } from 'vitest';
import { energyDrawn } from '../src/design/energy';
import { flatten, insideOutline, moveSteps, ORBITAL_LOBE, shapeOutline } from '../src/design/geo';
import { LOBE_WIDTH, PROFILE } from '../src/chem/lobe-3d';
import { followPins } from '../src/chem/pins';
import { labelGap, putOrbital, readOrbital, redrawOrbital } from '../src/chem/orbitals';
import { readPi, redrawPi, shows, untinted, type PiLook } from '../src/chem/pi-orbitals';
import { piSurface, SHEET_EDGES } from '../src/chem/pi-surface';
import { fillShade, shadeAt } from '../src/render/fills';
import type { Doc, Shape } from '../src/model';
import { addPi, build, drawnOrder, piParts, polyene, sixRing, snapshot, turn } from './orbital-kit';

const seen = (doc: Doc) => piParts(doc).filter(shows);
const redraw = (doc: Doc, look: Partial<PiLook>) => doc.edit('Style', () => redrawPi(doc, piParts(doc), look));
const outline = (s: Shape) => flatten(moveSteps(shapeOutline(s, s.x2 - s.x1, s.y2 - s.y1).body, s.x1, s.y1));
/** The silhouettes of a blended surface (not the edges of its light). */
const silhouettes = (doc: Doc) => seen(doc).filter((s) => s.orb!.pi!.sheet! % SHEET_EDGES === 0);
const phenoxide = () => build([{}, {}, {}, {}, {}, {}, { z: 8, charge: -1 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);

describe('lobes keep off the label of their atom', () => {
  it('start outside the letters, in every direction, and a hair off the bonds where there are none', () => {
    const { doc, atoms } = phenoxide(), gap = labelGap(doc, atoms[6]), size = doc.style.labelSize;
    // (a capital letter is 0.716 of the type size tall in Arial, set about its atom)
    expect(gap({ x: 0, y: -1 })).toBeGreaterThan(0.358 * size);
    expect(gap({ x: 0, y: -1 })).toBeLessThan(0.7 * size);
    expect(labelGap(doc, atoms[0])({ x: 0, y: -1 })).toBe(doc.style.lineWidth);
  });

  it('for a π system and a p orbital, flat and tilted', () => {
    const { doc, atoms } = phenoxide(), o = doc.atoms.get(atoms[6])!, tall = 0.358 * doc.style.labelSize;
    addPi(doc, atoms, { level: 3, side: true });
    const clear = (parts: Shape[]) => { for (const s of parts) for (const p of outline({ ...s })) for (const v of p) if (!s.rot || s.rot === 180) expect(Math.abs(v.y - o.y)).toBeGreaterThan(tall); };
    clear(seen(doc).filter((s) => s.pin!.ref[0] === o.id));
    const ids = doc.edit('p', () => putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 12 }, o, o.id));
    clear(ids.map((id) => doc.shapes.get(id)!));
    expect(readOrbital(ids.map((id) => doc.shapes.get(id)!))!.spec.size).toBeCloseTo(12, 6);
  });
});

describe('the look of a lobe', () => {
  it('a line drawing’s is white in the middle and dark at its rim; a solid’s has the light on its own color', () => {
    const { doc, atoms } = polyene(2);
    addPi(doc, atoms, { side: true });
    const dark = fillShade(seen(doc).find((s) => s.fill === 'shaded')!)!;
    expect(shadeAt(dark, 0)).toBe('#ffffff');
    expect(shadeAt(dark, 1)).toBe('#1c1c1c');
    redraw(doc, { style: '3d', look: 'colour' });
    const solid = fillShade(seen(doc)[0])!;
    expect(solid.via!.color).toBe(seen(doc)[0].fillColor);
  });

  it('the light comes from the upper left however a lobe is turned', () => {
    const { doc, atoms } = polyene(2);
    addPi(doc, atoms, { side: true, style: '3d', look: 'colour' });
    for (const s of seen(doc)) {
      const l = fillShade(s)!.light!, r = ((s.rot ?? 0) * Math.PI) / 180;
      expect(l.x * Math.cos(r) - l.y * Math.sin(r)).toBeCloseTo(-0.6, 6);
      expect(l.x * Math.sin(r) + l.y * Math.cos(r)).toBeCloseTo(-0.8, 6);
    }
  });

  it('glossy lobes nearer the reader are larger, and only with Nearer Lobes Larger', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style: '3d', look: 'colour', equal: true, near: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    const wide = () => { const l = seen(doc).filter((s) => s.orb!.part % 2 === 0).sort((a, b) => doc.atoms.get(a.pin!.ref[0])!.depth! - doc.atoms.get(b.pin!.ref[0])!.depth!); return [l[0].x2 - l[0].x1, l[5].x2 - l[5].x1]; };
    expect(wide()[1]).toBeGreaterThan(1.2 * wide()[0]);
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
    redraw(doc, { near: undefined });
    expect(wide()[1]).toBeCloseTo(wide()[0], 6);
  });
});

describe('the blended surface', () => {
  // The Hückel orbitals of butadiene have 0, 1, 2 and 3 nodes across the chain, and each side of the molecule has one lump
  // between nodes (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 7).
  it.each([0, 1, 2, 3])('of butadiene’s orbital %i has a lump for each run of one phase, on each side', (level) => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { style: 'mo', look: 'colour', level, size: 12 });
    turn(doc, [1, 0, 0], 70);
    const lumps = silhouettes(doc).map((s) => ({ end: Math.floor(s.orb!.pi!.sheet! / (2 * SHEET_EDGES)), n: outline(s).length }));
    for (const end of [0, 1]) expect(lumps.filter((l) => l.end === end).reduce((t, l) => t + l.n, 0)).toBe(level + 1);
    // the two sides of the molecule, one before it and one behind
    const order = drawnOrder(doc), at = order.indexOf('structure');
    expect(new Set(silhouettes(doc).map((s) => order.indexOf(`s${s.id}`) > at)).size).toBe(2);
  });

  it('covers its atoms from above, on a flat drawing, in one phase', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style: 'mo', look: 'colour', level: 0, size: 12 });
    expect(silhouettes(doc).length).toBe(1);
    const polys = outline(silhouettes(doc)[0]);
    for (const id of atoms) expect(insideOutline(polys, doc.atoms.get(id)!)).toBe(true);
  });

  it('stays one object: another level, back to lobes, and back again', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1, size: 12 });
    turn(doc, [1, 0, 0], 60);
    const lobes = piParts(doc).map((s) => structuredClone(s)), id = piParts(doc)[0].orb!.id;
    redraw(doc, { style: 'mo', look: 'colour' });
    expect(readPi(piParts(doc))!.look).toMatchObject({ style: 'mo', level: 1, look: 'colour' });
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 2);
    redraw(doc, { level: 3 });
    expect(new Set(piParts(doc).map((s) => s.orb!.id))).toEqual(new Set([id]));
    redraw(doc, { style: undefined, look: 'shaded', level: 1 });
    expect(piParts(doc).length).toBe(8);
    expect(seen(doc).length).toBe(8);
    // (each lobe as it was; its size is read back from the surface, to a hundredth of a point)
    piParts(doc).forEach((s, i) => {
      for (const k of ['x1', 'y1', 'x2', 'y2'] as const) expect(Math.abs(s[k] - lobes[i][k])).toBeLessThan(0.01);
      const paint = ({ geo, rot, fill, fill2, fillColor, color, lineWidth, orb }: Shape) => ({ geo, rot, fill, fill2, fillColor, color, lineWidth, orb });
      expect(paint(s)).toEqual(paint(lobes[i]));
    });
  });

  it('follows a turn in its own plane, a turn on the page and a move; and nothing changes when nothing moved', () => {
    for (const side of [undefined, true]) {
      const { doc, atoms } = polyene(4);
      addPi(doc, atoms, { style: 'mo', level: 1, size: 12, ...(side ? { side } : {}) });
      const covered = () => atoms.every((id) => { const a = doc.atoms.get(id)!; return seen(doc).some((s) => a.x > s.x1 - 1 && a.x < s.x2 + 1 && a.y > s.y1 - 12 && a.y < s.y2 + 12); });
      const was = seen(doc)[0].geo;
      turn(doc, [0, 0, 1], 50);
      expect(covered()).toBe(true);
      expect(seen(doc).some((s) => s.geo === was)).toBe(false);
      const still = snapshot(doc);
      doc.edit('Nothing', () => { const a = doc.atoms.get(atoms[0])!; doc.updateAtom(a.id, { x: a.x }); });
      expect(snapshot(doc)).toBe(still);
      const geo = seen(doc).map((s) => s.geo).sort(), n = piParts(doc).length;
      doc.edit('Move', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + 40, y: a.y - 7 }); } });
      expect(covered()).toBe(true);
      expect(seen(doc).map((s) => s.geo).sort()).toEqual(geo);
      expect(piParts(doc).length).toBe(n);
      doc.undo(); doc.undo();
      expect(seen(doc)[0].geo).toBe(was);
    }
  });

  it('a deleted part stays deleted, a painted one keeps its paint, and one transparency is for all of it', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { style: 'mo', level: 0, size: 12, look: 'colour' });
    const [a, b] = silhouettes(doc).concat(seen(doc).filter((s) => s.orb!.pi!.sheet! % SHEET_EDGES === 2)), sheet = b.orb!.pi!.sheet;
    doc.edit('Paint', () => doc.updateShape(a.id, { fillColor: '#228833' }));
    doc.edit('Delete', () => doc.removeShape(b.id));
    turn(doc, [0, 0, 1], 30);
    const first = () => seen(doc).find((s) => s.orb!.pi!.sheet === a.orb!.pi!.sheet)!;
    expect(first().fillColor).toBe('#228833');
    expect(seen(doc).some((s) => s.orb!.pi!.sheet === sheet)).toBe(false);
    redraw(doc, { clear: 0.65 });
    expect(first().transparency).toBe(0.65);
    doc.edit('All', () => { for (const s of seen(doc)) doc.removeShape(s.id); });
    expect(piParts(doc)).toEqual([]);
  });

  it('of a long chain, or of values that are no numbers, is worked out in good time or not at all', () => {
    const at = (i: number): [number, number, number] => [i * 12.5, i % 2 ? 7 : 0, 0], up: [number, number, number] = [0, 0, 1];
    const chain = piSurface(Array.from({ length: 60 }, (_, i) => ({ at: at(i), up, c: 0.2 })), 12, [0]);
    expect(chain[0].edges[0].length).toBe(1);
    for (const bad of [NaN, Infinity, 1e300]) expect(() => piSurface([{ at: [bad, 0, 0], up, c: 1 }, { at: [0, 0, 0], up, c: 1 }], 12)).not.toThrow();
    expect(piSurface([{ at: [0, 0, 0], up, c: 1 }], 0)).toEqual([]);
  });
});

describe('the tint of a selected orbital', () => {
  it('marks the silhouettes of a surface, not the light on them or the atoms at a node', () => {
    const { doc, atoms } = phenoxide();
    addPi(doc, atoms, { level: 3, side: true });
    redraw(doc, { style: 'mo' });
    const ids = new Set(piParts(doc).map((s) => s.id)), plain = untinted(doc, ids);
    expect([...ids].filter((id) => !plain.has(id)).sort()).toEqual(silhouettes(doc).map((s) => s.id).sort());
    // (a piece of light selected alone is marked)
    const light = seen(doc).find((s) => s.orb!.pi!.sheet! % SHEET_EDGES)!;
    expect(untinted(doc, new Set([light.id])).size).toBe(0);
  });
});

describe('what is done by hand, and what changes under an orbital', () => {
  const shape = (doc: Doc, id: number) => doc.shapes.get(id)!;
  const lobes = (doc: Doc) => seen(doc).filter((s) => s.orb!.pi!.sheet === undefined);
  const p = (doc: Doc, atom: number, size = 12) => { const a = doc.atoms.get(atom)!; return doc.edit('p', () => putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size }, a, atom)); };

  it('lobes move out from a label that comes, grows or goes, and keep what was done to them', () => {
    const { doc, atoms } = polyene(4), a = doc.atoms.get(atoms[1])!, [, up] = p(doc, atoms[1]);
    doc.edit('Narrower', () => doc.updateShape(up, { x1: shape(doc, up).x1 + 1, x2: shape(doc, up).x2 - 1 }));
    const before = snapshot(doc), bottom = () => shape(doc, up).y2, wide = shape(doc, up).x2 - shape(doc, up).x1;
    expect(bottom()).toBeCloseTo(a.y - doc.style.lineWidth, 6);
    doc.edit('Nitrogen', () => doc.updateAtom(atoms[1], { z: 7 }));
    const clear = a.y - bottom();
    expect(clear).toBeCloseTo(labelGap(doc, atoms[1])({ x: 0, y: -1 }), 5);
    expect(clear).toBeGreaterThan(3);
    expect(shape(doc, up).x2 - shape(doc, up).x1).toBeCloseTo(wide, 6);
    doc.edit('Carbon', () => doc.updateAtom(atoms[1], { z: 6 }));
    expect(bottom()).toBeCloseTo(a.y - doc.style.lineWidth, 5);
    doc.undo(); doc.undo();
    expect(snapshot(doc)).toBe(before);
  });

  it('so do the lobes of a π system when a carbon is shown', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true, level: 1 });
    const own = () => lobes(doc).filter((s) => s.pin!.ref[0] === atoms[0] && s.orb!.part % 2 === 0)[0].y2;
    const y = own();
    doc.edit('Show Carbon', () => doc.updateAtom(atoms[0], { showCarbon: true }));
    expect(y - own()).toBeGreaterThan(3);
  });

  it('an orbital taken off its atom is redrawn where it is', () => {
    const { doc, atoms } = phenoxide(), ids = p(doc, atoms[6]), a = doc.atoms.get(atoms[6])!, o = readOrbital(ids.map((id) => shape(doc, id)))!;
    expect(o.at.x).toBeCloseTo(a.x, 5);
    expect(o.at.y).toBeCloseTo(a.y, 5);
  });

  it('a color, line or size set by hand stays through another shading, a new transparency and a change elsewhere', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    turn(doc, [1, 0, 0], 60);
    const mine = () => lobes(doc).find((s) => s.orb!.part === 1)!;
    doc.edit('By hand', () => doc.updateShape(mine().id, { fillColor: '#228833', lineWidth: 2 }));
    redraw(doc, { style: '3d' });
    expect(mine()).toMatchObject({ fillColor: '#228833', lineWidth: 2 });
    const box = { x1: mine().x1 - 3, x2: mine().x2 + 3 };
    doc.edit('Wider', () => doc.updateShape(mine().id, box));
    followPins(doc);
    expect(mine()).toMatchObject(box);
    redraw(doc, { style: 'mo' });
    const sheet = silhouettes(doc)[0].id;
    doc.edit('Green', () => doc.updateShape(sheet, { fillColor: '#228833' }));
    const which = shape(doc, sheet).orb!.pi!.sheet, now = () => silhouettes(doc).find((s) => s.orb!.pi!.sheet === which)!;
    redraw(doc, { clear: 0.65 });
    expect(now()).toMatchObject({ fillColor: '#228833', transparency: 0.65 });
  });

  it('glossy lobes keep their size through turns and changes, whether or not the nearer are larger', () => {
    for (const near of [true, false]) {
      const { doc, atoms } = build([{}, {}, { charge: 1 }], [[0, 1, 2], [1, 2, 1]]);
      addPi(doc, atoms, { level: 0, size: 12, equal: true });
      redraw(doc, { style: '3d', near });
      for (let i = 0; i < 8; i++) { turn(doc, [1, 0.3, 0], 9); redraw(doc, { flip: i % 2 === 0 }); }
      expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
    }
  });

  it('a surface too small or large to work out is drawn as lobes, never as nothing', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1, side: true });
    redraw(doc, { style: 'mo', size: 0.2 });
    expect(seen(doc).length).toBeGreaterThan(0);
  });

  it('an ordinary shaded oval that once had a gradient is shaded in its own color', () => {
    const oval = { id: 1, kind: 'oval', x1: 0, y1: 0, x2: 10, y2: 10, filled: true, fill: 'shaded', fillColor: '#0000ff', fill2: '#ff0000' } as Shape;
    expect(fillShade(oval)!.light).toBeUndefined();
    expect(fillShade({ ...oval, orb: { kind: 's', look: 'shaded', part: 0 } })!.light).toBeDefined();
  });

  it('the solid lobe has the outline of the flat one', () => {
    const flat = flatten(moveSteps(shapeOutline({ kind: 'geo', geo: ORBITAL_LOBE } as Shape, 1, 1).body, 0, 0)).flat();
    for (const { t, r } of PROFILE) expect(Math.min(...flat.map((v) => Math.hypot(v.x - (0.5 + r / LOBE_WIDTH), v.y - (1 - t))))).toBeLessThan(0.05);
  });

  it('an s orbital on a species of an energy diagram is not one of the balls the diagram draws', () => {
    const { doc, atoms } = polyene(2), a = doc.atoms.get(atoms[0])!;
    for (const style of [undefined, '3d'] as const) for (const id of doc.edit('s', () => putOrbital(doc, { kind: 's', look: 'shaded', angle: 0, size: 12, ...(style ? { style } : {}) }, a, a.id))) expect(energyDrawn(shape(doc, id))).toBe(false);
  });

  it('each lobe of a tilted orbital keeps its own place in the stack when it is drawn again', () => {
    const { doc, atoms } = polyene(4);
    turn(doc, [1, 0, 0], 60);
    const ids = p(doc, atoms[1]);
    doc.edit('Stacked', () => ids.forEach((id, i) => doc.updateShape(id, { stack: 10 + 10 * i })));
    const at = (l: number[]) => l.map((id) => [shape(doc, id).orb!.part, shape(doc, id).stack]).sort(), before = at(ids);
    const next = doc.edit('Longer', () => redrawOrbital(doc, ids.map((id) => shape(doc, id)), { ...readOrbital(ids.map((id) => shape(doc, id)))!.spec, size: 15 }));
    expect(at(next)).toEqual(before);
  });

  it('new phases leave an outline color set by hand', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    turn(doc, [1, 0, 0], 60);
    const one = lobes(doc)[0].orb!.part, mine = () => lobes(doc).find((s) => s.orb!.part === one)!;
    doc.edit('Outline', () => doc.updateShape(mine().id, { color: '#aa3377' }));
    redraw(doc, { flip: true });
    expect(mine().color).toBe('#aa3377');
  });

  it('a long surface that faces the viewer has its upper side in front, as a short one has', () => {
    for (const n of [4, 40]) {
      const { doc, atoms } = polyene(n);
      addPi(doc, atoms, { level: 0, side: true, behind: false });
      turn(doc, [1, 0, 0], 30);
      redraw(doc, { style: 'mo' });
      expect(silhouettes(doc).some((s) => s.orb!.front)).toBe(true);
    }
  });
});
