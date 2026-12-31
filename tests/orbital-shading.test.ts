// @vitest-environment jsdom
//
// Matte lobes, lobes that face the viewer or are true to the angle they are seen at, and which lobes are
// drawn over the structure.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ORBITAL_LOBE } from '../src/design/geo';
import { putOrbital, readOrbital, redrawOrbital, type OrbitalLook, type OrbitalSpec } from '../src/chem/orbitals';
import { chargePrefs, labelBonds, labelSpec, layoutLabel } from '../src/chem/labels';
import { clearTurn, readPi, redrawPi, shows, type PiLook } from '../src/chem/pi-orbitals';
import { shapeAxis } from '../src/chem/pins';
import { restack, stackItems } from '../src/editor/stacking';
import { fillShade, shadedPieces, shadeStops } from '../src/render/fills';
import { pictureSvg, recordPicture } from '../src/render/picture';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { arialWidth } from '../src/text-metrics';
import { inPolygon } from '../src/geom';
import { carbonCharge } from '../src/render/carbon-charge';
import type { Atom, Doc, Shape } from '../src/model';
import { addPi, build, drawnOrder, editorOn, pick, piParts, polyene, shapesOf, sixRing, snapshot, turn } from './orbital-kit';

const seen = (doc: Doc) => piParts(doc).filter(shows);
const redraw = (doc: Doc, look: Partial<PiLook>) => doc.edit('Style', () => redrawPi(doc, piParts(doc), look));
const long = (s: Shape) => s.y2 - s.y1;
const wide = (s: Shape) => s.x2 - s.x1;
const spec = (more: Partial<OrbitalSpec> = {}): OrbitalSpec => ({ kind: 'p', look: 'shaded', angle: 0, size: 12, ...more });
/** Whether a shape is drawn over the structure. */
const over = (doc: Doc, s: Shape) => { const order = drawnOrder(doc); return order.indexOf(`s${s.id}`) > order.indexOf('structure'); };

describe('matte lobes', () => {
  it.each(['shaded', 'solid', 'colour', 'outline'] as OrbitalLook[])('are filled with soft tones of their phase’s color, lightest where the light falls (%s)', (look) => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { style: 'matte', look, side: true });
    for (const s of seen(doc)) {
      const shade = fillShade(s)!, stops = shadeStops(shade), tones = [...new Set(stops.map((g) => g.color))];
      expect(stops.length).toBe(32);
      expect(stops.every((g, i) => !i || g.at > stops[i - 1].at)).toBe(true);
      const light = tones.map((c) => parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16));
      expect(light).toEqual([...light].sort((a, b) => b - a));
      const box = { x: 0, y: 0, w: 10, h: 20 };
      expect(new Set(shadedPieces([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }]], box, shade).map((p) => p.color))).toEqual(new Set(tones));
    }
  });

  it('are the same tones in a picture', () => {
    const { doc, atoms } = polyene(2);
    addPi(doc, atoms, { style: 'matte', look: 'colour', side: true });
    const svg = pictureSvg(recordPicture(doc, 2)!);
    const tones = new Set(seen(doc).flatMap((s) => shadeStops(fillShade(s)!).map((g) => g.color)));
    expect(tones.size).toBe(32);
    for (const c of tones) expect(svg.toLowerCase()).toContain(c);
  });

  it('keep a line and color set by hand from one shading to another, and are saved in a .cdxml file', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true });
    const id = seen(doc)[0].id, part = seen(doc)[0].orb!.part;
    doc.edit('Outline', () => doc.updateShape(id, { lineWidth: 2, color: '#00aa00' }));
    for (const style of ['matte', '3d', undefined, 'matte'] as const) {
      redraw(doc, { style });
      expect(seen(doc).find((s) => s.orb!.part === part)).toMatchObject({ lineWidth: 2, color: '#00aa00' });
      expect(seen(doc).filter((s) => s.lineWidth === 2).length).toBe(1);
    }
    const back = readCdxml(writeCdxml(doc)).doc;
    expect(readPi(piParts(back))!.look).toMatchObject({ style: 'matte', side: true });
    expect(seen(back).every((s) => s.shadeSteps === 16)).toBe(true);
  });
});

describe('lobes that face the viewer', () => {
  it('are drawn at their full length however the molecule is tilted; true to the angle they are circles from the top', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { side: true });
    for (const tilt of [50, 20, -60, -30]) {
      turn(doc, [1, 0, 0], tilt);
      for (const s of seen(doc)) { expect(s.geo).toBe(ORBITAL_LOBE); expect(long(s)).toBeCloseTo(12, 4); expect(Math.abs(shapeAxis(s)!.x)).toBeLessThan(1e-3); }
    }
    // (nearly flat again: straight from the top)
    redraw(doc, { side: undefined });
    turn(doc, [1, 0, 0], 20);
    for (const s of seen(doc)) expect(long(s)).toBeCloseTo(wide(s), 1);
  });

  it('point along the projection of their own direction, and stand up the page again when the drawing is flattened', () => {
    const { doc, atoms } = sixRing(), ed = editorOn(doc);
    addPi(doc, atoms, { side: true });
    turn(doc, [Math.SQRT1_2, Math.SQRT1_2, 0], 60);
    for (const s of seen(doc)) {
      const a = shapeAxis(s)!, u = s.orb!.up!, k = (s.orb!.part % 2 ? -1 : 1) / Math.hypot(u[0], u[1]);
      expect(Math.abs(u[2])).toBeGreaterThan(0.3);
      expect(a.x).toBeCloseTo(u[0] * k, 4);
      expect(a.y).toBeCloseTo(u[1] * k, 4);
    }
    pick(ed, atoms);
    ed.flattenSelection();
    for (const s of seen(doc)) expect(shapeAxis(s)!.y).toBeCloseTo(s.orb!.part % 2 ? 1 : -1, 4);
  });

  it('is one step to undo, and nothing changes when nothing moved', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { side: true });
    turn(doc, [1, 0, 0], 60);
    const was = snapshot(doc);
    doc.edit('Nothing', () => { const a = doc.atoms.get(atoms[0])!; doc.updateAtom(a.id, { x: a.x }); });
    expect(snapshot(doc)).toBe(was);
    redraw(doc, { side: undefined, style: 'matte' });
    expect(snapshot(doc)).not.toBe(was);
    doc.undo();
    expect(snapshot(doc)).toBe(was);
  });

  it('a single p orbital can too, and gives back what it was drawn with', () => {
    const { doc, atoms } = sixRing();
    const ids = doc.edit('p', () => putOrbital(doc, spec({ face: true }), doc.atoms.get(atoms[0])!, atoms[0]));
    turn(doc, [1, 0, 0], 60);
    for (const s of shapesOf(doc, ids)) { expect(s.geo).toBe(ORBITAL_LOBE); expect(long(s)).toBeCloseTo(12, 4); }
    const now = readOrbital(shapesOf(doc, ids))!, at = doc.atoms.get(atoms[0])!;
    expect(now.spec).toMatchObject({ face: true });
    expect(now.spec.size).toBeCloseTo(12, 4);
    expect(now.at.x).toBeCloseTo(at.x, 3);
    expect(now.at.y).toBeCloseTo(at.y, 3);
    const made = doc.edit('True Angle', () => redrawOrbital(doc, shapesOf(doc, ids), { ...now.spec, face: undefined }));
    // (seen 60° from the top: sin 60° of the length, and the tip's own roundness)
    expect(long(shapesOf(doc, made)[0])).toBeLessThan(11.5);
  });
});

describe('which lobes cover the structure', () => {
  it('on a flat drawing the upper ones, as seen from a little above; on a tilted one those on the near side', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true });
    for (const tilt of [0, 60]) {
      if (tilt) turn(doc, [1, 0, 0], tilt);
      for (const s of seen(doc)) expect(over(doc, s)).toBe(tilt ? s.orb!.up![2] * (s.orb!.part % 2 ? -1 : 1) > 0 : s.orb!.part % 2 === 0);
    }
    redraw(doc, { behind: true });
    expect(seen(doc).some((s) => over(doc, s))).toBe(false);
  });

  it('the same for a p orbital on one atom', () => {
    const { doc, atoms } = polyene(4);
    const ids = doc.edit('p', () => putOrbital(doc, spec(), doc.atoms.get(atoms[1])!, atoms[1]));
    expect(shapesOf(doc, ids).map((s) => over(doc, s))).toEqual([false, true]);
  });

  it('never one that would cover the label of another atom', () => {
    // (phenoxide with its O straight up the page from the carbon it is on)
    const { doc, atoms } = build([{}, {}, {}, {}, {}, {}, { z: 8, charge: -1 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);
    addPi(doc, atoms, { side: true, level: -1 });
    const up = (atom: number) => seen(doc).find((s) => s.pin!.ref[0] === atom && s.orb!.part % 2 === 0)!;
    expect(over(doc, up(atoms[0]))).toBe(false);
    expect(over(doc, up(atoms[1]))).toBe(true);
    const ids = doc.edit('p', () => putOrbital(doc, spec(), doc.atoms.get(atoms[0])!, atoms[0]));
    expect(shapesOf(doc, ids).some((s) => over(doc, s))).toBe(false);
  });
});

describe('after the drawing changes', () => {
  const both = () => {
    const { doc, atoms } = build([{}, {}, {}, {}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);
    addPi(doc, atoms.slice(0, 6), { side: true, level: -1 }, true);
    const p = doc.edit('p', () => putOrbital(doc, spec(), doc.atoms.get(atoms[0])!, atoms[0]))[1];
    const upper = () => [doc.shapes.get(p)!, seen(doc).find((s) => s.pin!.ref[0] === atoms[0] && s.orb!.part % 2 === 0)!];
    return { doc, atoms, upper };
  };

  it('a lobe goes behind a label that comes under it, and back over once it is gone', () => {
    const { doc, atoms, upper } = both();
    expect(upper().map((s) => over(doc, s))).toEqual([true, true]);
    doc.edit('Fluorine', () => doc.updateAtom(atoms[6], { z: 9 }));
    expect(upper().map((s) => over(doc, s))).toEqual([false, false]);
    doc.edit('Carbon', () => doc.updateAtom(atoms[6], { z: 6 }));
    expect(upper().map((s) => over(doc, s))).toEqual([true, true]);
  });

  it('the upper lobe is still the one over the structure when the page is upside down', () => {
    const { doc, atoms } = polyene(4), ed = editorOn(doc);
    addPi(doc, atoms, { side: true });
    doc.edit('p', () => putOrbital(doc, spec(), doc.atoms.get(atoms[1])!, atoms[1]));
    pick(ed, atoms, doc.shapes.keys());
    ed.rotateBy(180);
    for (const s of doc.shapes.values()) if (shows(s)) expect(over(doc, s)).toBe(shapeAxis(s)!.y < 0);
  });

  it('Behind Molecule works on a drawing that was saved and opened', () => {
    const { doc, atoms } = polyene(4);
    doc.edit('p', () => putOrbital(doc, spec(), doc.atoms.get(atoms[1])!, atoms[1]));
    const back = readCdxml(writeCdxml(doc)).doc, parts = [...back.shapes.values()];
    expect(parts.some((s) => over(back, s))).toBe(true);
    const ids = back.edit('Behind', () => redrawOrbital(back, parts, { ...readOrbital(parts)!.spec, behind: true }));
    expect(shapesOf(back, ids).some((s) => over(back, s))).toBe(false);
  });

  it('a p orbital drawn before any lobe was put over its structure stays behind it', () => {
    const { doc, atoms } = polyene(4);
    const ids = doc.edit('p', () => putOrbital(doc, spec(), doc.atoms.get(atoms[1])!, atoms[1]));
    doc.edit('Old', () => { for (const s of shapesOf(doc, ids)) { const { gap: _g, front: _f, ...orb } = s.orb!; doc.updateShape(s.id, { orb }); } });
    expect(readOrbital(shapesOf(doc, ids))!.spec.behind).toBe(true);
    doc.edit('Move', () => doc.updateAtom(atoms[1], { y: doc.atoms.get(atoms[1])!.y - 1 }));
    expect(shapesOf(doc, ids).some((s) => over(doc, s))).toBe(false);
  });

  it('another View keeps the lobes of a molecule turned over on their sides', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true });
    turn(doc, [1, 0, 0], 55);
    turn(doc, [1, 0, 0], 100);
    const up = seen(doc).map((s) => s.orb!.up);
    redraw(doc, { side: undefined });
    expect(seen(doc).map((s) => s.orb!.up)).toEqual(up);
  });

  it('a surface and back is the same size, and one that is a surface already stays as it is', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true, size: 12 });
    const change = (blended: boolean) => doc.edit('Style', () => redrawPi(doc, piParts(doc), { blended }));
    change(true);
    expect(readPi(piParts(doc))!.look).toMatchObject({ style: 'mo', look: 'colour' });
    const was = snapshot(doc);
    change(true);
    expect(snapshot(doc)).toBe(was);
    change(false);
    expect(readPi(piParts(doc))!.look).toMatchObject({ style: 'matte', look: 'colour' });
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
  });

  it('a damaged number of tones is drawn smooth or in as many as can be', () => {
    const { doc, atoms } = polyene(2);
    addPi(doc, atoms, { side: true, style: 'matte' });
    for (const n of [1.4, 0.5, -3, NaN, 1e9]) for (const g of shadeStops(fillShade({ ...seen(doc)[0], shadeSteps: n })!)) expect(g.color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('Tilt Molecule', () => {
  it('turns a ring whose atoms would stand one behind another, and leaves a chain as it is', () => {
    for (const start of [0, 30]) {
      const { doc, atoms } = sixRing();
      turn(doc, [0, 0, 1], start);
      const at = atoms.map((id) => doc.atoms.get(id)!), deg = clearTurn([at], 7.2), r = (deg * Math.PI) / 180;
      const xs = at.map((p) => p.x * Math.cos(r) - p.y * Math.sin(r)).sort((a, b) => a - b);
      expect(Math.abs(deg)).toBeLessThanOrEqual(30);
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(2.5);
    }
    const chain = polyene(6);
    const line = chain.atoms.map((id) => chain.doc.atoms.get(id)!);
    expect(clearTurn([line], 7.2)).toBe(0);
    // (another one above it hides nothing: each is turned about its own middle)
    expect(clearTurn([line, line.map((p) => ({ x: p.x, y: p.y + 80 }))], 7.2)).toBe(0);
    expect(clearTurn([], 7.2)).toBe(0);
  });
});

/** The lobes to see, from the back to the front, with how near the reader each one's atom is and whether it is on the near side. */
const stacked = (doc: Doc) => { const at = new Map(stackItems(doc).flatMap((i) => (i.kind === 'structure' ? [] : i.ids)).map((id, k) => [id, k])); return piParts(doc).filter((s) => shows(s)).sort((p, q) => at.get(p.id)! - at.get(q.id)!).map((s) => ({ z: doc.atoms.get(s.pin!.ref[0])!.depth ?? 0, near: s.orb!.up![2] * (s.orb!.part % 2 ? -1 : 1) > 0 })); };

it('stacks the lobes by depth, also after a tilted molecule is rotated in its own plane', () => {
  for (const patch of [{}, { equal: undefined }, { side: undefined }, { style: 'matte' }] as Partial<PiLook>[]) {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { side: true, equal: true, ...patch });
    turn(doc, [1, 0, 0], 65);
    const up = piParts(doc)[0].orb!.up as [number, number, number];
    for (let k = 0; k < 4; k++) {
      const l = stacked(doc);
      expect(l).toHaveLength(12);
      // (the far side of the ring's plane behind the near one, and on each side the farther atoms first)
      expect(l.map((x) => x.near)).toEqual([...Array(6).fill(false), ...Array(6).fill(true)]);
      for (const side of [l.slice(0, 6), l.slice(6)]) for (let i = 1; i < 6; i++) expect(side[i].z).toBeGreaterThan(side[i - 1].z - 0.06);
      turn(doc, up, 75);
    }
  }
});

describe('a tilted orbital whose drawing has places in the stack (Format ▸ Order, or a file)', () => {
  const all = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), shapes: new Set(doc.shapes.keys()), arrows: new Set<number>(), captions: new Set<number>() });
  const near = (s: Shape) => s.orb!.up![2] * (s.orb!.part % 2 ? -1 : 1) > 0;
  const reopened = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;

  it.each(['Order', 'file'])('keeps its near lobes over the bonds and its far ones behind them after a turn in its plane or another level (%s)', (how) => {
    for (const patch of [{}, { side: undefined }, { equal: undefined }] as Partial<PiLook>[]) {
      const made = sixRing();
      addPi(made.doc, made.atoms, { side: true, equal: true, ...patch });
      turn(made.doc, [1, 0, 0], 65);
      if (how === 'Order') made.doc.edit('Order', () => restack(made.doc, all(made.doc), 'front'));
      const doc = how === 'Order' ? made.doc : reopened(made.doc);
      expect(piParts(doc).some((s) => s.stack !== undefined)).toBe(true);
      const right = (when: string) => { for (const s of seen(doc)) expect(over(doc, s), `${when}: part ${s.orb!.part}`).toBe(near(s)); };
      right('at first');
      const up = piParts(doc)[0].orb!.up as [number, number, number];
      for (let k = 0; k < 4; k++) { turn(doc, up, 75); right(`turn ${k}`); }
      for (const level of [0, 3, 1, 5, 2]) { redraw(doc, { level }); right(`level ${level}`); }
      turn(doc, [0, 0, 1], 90);
      right('on the page');
    }
  });

  it('keeps a far lobe that was brought to the front by hand there, and the others in their places', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { side: true, equal: true, level: 0 });
    turn(doc, [1, 0, 0], 65);
    const far = seen(doc).find((s) => !near(s))!, part = far.orb!.part;
    // (as the Layers panel does)
    doc.edit('Order', () => { restack(doc, all(doc), 'front'); doc.updateShape(far.id, { stack: 100, z: 100 }); });
    const right = () => { for (const s of seen(doc)) expect(over(doc, s), `part ${s.orb!.part}`).toBe(near(s) || s.orb!.part === part); };
    right();
    const up = piParts(doc)[0].orb!.up as [number, number, number];
    for (let k = 0; k < 4; k++) { turn(doc, up, 75); right(); }
    // (also once another lobe is deleted, or numbers are written)
    doc.edit('Delete', () => doc.removeShape(seen(doc).find(near)!.id));
    expect(seen(doc)).toHaveLength(11);
    for (let k = 0; k < 2; k++) { turn(doc, up, 75); right(); }
    redraw(doc, { coef: 'all' });
    right();
  });

  it('keeps a lobe of a d orbital that was brought to the front by hand there', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [1, 0, 0], 65);
    const a = doc.atoms.get(atoms[0])!, ids = doc.edit('d', () => putOrbital(doc, spec({ kind: 'd', up: [0, -0.8, 0.6], right: [1, 0, 0], fixed: true }), a, a.id)), d = () => shapesOf(doc, ids);
    doc.edit('Order', () => restack(doc, all(doc), 'front'));
    const behind = d().filter((s) => !over(doc, s)).map((s) => s.orb!.part);
    expect(behind).toHaveLength(2);
    doc.edit('Order', () => doc.updateShape(d().find((s) => s.orb!.part === behind[0])!.id, { stack: 100, z: 100 }));
    for (let k = 0; k < 4; k++) { turn(doc, [0, 0, 1], 75); expect(d().filter((s) => !over(doc, s)).map((s) => s.orb!.part)).toEqual([behind[1]]); }
  });
});

it('has the near lobes of a tilted phenoxide over its bonds, also where they lie over the O', () => {
  const { doc, atoms } = build([{}, {}, {}, {}, {}, {}, { z: 8, charge: -1 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);
  addPi(doc, atoms, { side: true, equal: true, level: -1 });
  for (const deg of [65, 15]) {
    turn(doc, [1, 0, 0], deg);
    for (const s of seen(doc)) expect(over(doc, s)).toBe(s.orb!.up![2] * (s.orb!.part % 2 ? -1 : 1) > 0);
  }
});

it('has the near lobe of a single orbital on a tilted molecule over its bonds, see-through where it lies over a label', () => {
  for (const kind of ['p', 'sp3'] as const) {
    const { doc, atoms } = build([{}, {}, {}, {}, {}, {}, { z: 8, charge: -1 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);
    turn(doc, [1, 0, 0], 65);
    const ids = doc.edit('Orbital', () => putOrbital(doc, spec({ kind, ...(kind === 'sp3' ? { angle: 0, fixed: true, up: [0, -0.8, 0.6] } : {}), size: 16 }), doc.atoms.get(atoms[0])!, atoms[0]));
    const lobes = () => shapesOf(doc, ids), near = () => lobes().filter((s) => over(doc, s));
    expect(near()).toHaveLength(1);
    expect(near()[0].transparency).toBeCloseTo(0.4);
    // (drawn again with another look, it is no more see-through than that, nor is its other lobe)
    const again = doc.edit('Look', () => redrawOrbital(doc, lobes(), { ...readOrbital(lobes())!.spec, look: 'colour' }));
    expect(shapesOf(doc, again).map((s) => s.transparency ?? 0).sort()).toEqual([0, 0.4]);
    doc.edit('Carbon', () => doc.updateAtom(atoms[6], { z: 6, charge: 0 }));
    expect(shapesOf(doc, again).some((s) => s.transparency)).toBe(false);
    expect(shapesOf(doc, again).filter((s) => over(doc, s))).toHaveLength(1);
    // (how see-through it was made by hand stays)
    const top = shapesOf(doc, again).find((s) => over(doc, s))!;
    doc.edit('Transparency', () => doc.updateShape(top.id, { transparency: 0.7 }));
    doc.edit('Oxygen', () => doc.updateAtom(atoms[6], { z: 8, charge: -1 }));
    expect(doc.shapes.get(top.id)!.transparency).toBe(0.7);
    turn(doc, [1, 0, 0], -65);
    expect(shapesOf(doc, again).some((s) => s.orb!.veil)).toBe(false);
  }
});

describe('a charge that moves off the lobes stays outside its rings where charges are kept outside rings', () => {
  beforeEach(() => { chargePrefs.outside = true; });
  afterEach(() => { chargePrefs.outside = false; });
  const C = {}, ring = (n: number): [number, number, 1 | 2 | 3][] => Array.from({ length: n }, (_, i) => [i, (i + 1) % n, i % 2 ? 1 : 2]);
  /** Two rings that share the bond from atom 0 to atom 5, atom 0 as given. */
  const fused = (z: number) => {
    const got = build([{ z, charge: 1 }, C, C, C, C, C, C, C, C, C], [...ring(6), [0, 6, 1], [6, 7, 2], [7, 8, 1], [8, 9, 2], [9, 5, 1]], 6), { doc, atoms } = got, at = (i: number) => doc.atoms.get(atoms[i])!;
    // (the second ring is the first one's mirror image across the bond they share)
    const p = at(0), q = at(5), dx = q.x - p.x, dy = q.y - p.y, n = dx * dx + dy * dy;
    doc.edit('Place', () => [1, 2, 3, 4].forEach((i, k) => { const o = at(i), t = ((o.x - p.x) * dx + (o.y - p.y) * dy) / n; doc.updateAtom(atoms[6 + k], { x: 2 * (p.x + t * dx) - o.x, y: 2 * (p.y + t * dy) - o.y }); }));
    return { ...got, rings: [[0, 1, 2, 3, 4, 5], [0, 6, 7, 8, 9, 5]] };
  };
  it.each([
    ['N⁺ in one ring', () => ({ ...sixRing([{ z: 7, charge: 1 }, C, C, C, C, C]), rings: [[0, 1, 2, 3, 4, 5]] })],
    ['N⁺ in two rings', () => fused(7)],
    ['C⁺ in one ring', () => ({ ...sixRing([{ charge: 1 }, C, C, C, C, C]), rings: [[0, 1, 2, 3, 4, 5]] })],
  ] as const)('%s', (_, make) => {
    for (const deg of [0, 20, 35, 50, 65, 80]) for (const way of [1, -1]) for (let page = 0; page < 360; page += 30) {
      const { doc, atoms, rings } = make();
      // (there the atom's own lobe fills the only place outside both rings)
      if (rings.length > 1 && deg && page === 210) continue;
      addPi(doc, atoms, { side: true, equal: true, level: -1 });
      if (page) turn(doc, [0, 0, 1], page);
      if (deg) turn(doc, [1, 0, 0], way * deg);
      const a = doc.atoms.get(atoms[0])!, m = middleOfCharge(doc, a);
      for (const r of rings) expect(inPolygon(m, r.map((i) => doc.atoms.get(atoms[i])!)), `${way * deg} ${page}`).toBe(false);
    }
  });
});

/** The middle of an atom's charge on the page. */
function middleOfCharge(doc: Doc, a: Atom) {
  const measure = (t: string, s: number) => arialWidth(t, s), spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id));
  if (!spec) return carbonCharge(doc, a).at;
  const lay = layoutLabel(spec, labelBonds(doc, a), doc.style.labelSize, measure), r = lay.runs[lay.charge!];
  return { x: a.x + r.dx + measure(r.text, r.size) / 2, y: a.y + r.dy - 0.35 * r.size };
}
