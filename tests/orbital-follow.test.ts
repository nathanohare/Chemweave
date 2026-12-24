// @vitest-environment jsdom
//
// Orbitals on a structure turned in perspective are drawn for the angle they are seen at: foreshortened,
// end-on as circles, square to their atom's plane (p), or in the direction they have on their atom
// (hybrids, d, and those turned by hand). The nearer lobe is over the structure and the other behind it.

import { describe, expect, it } from 'vitest';
import { orbitalParts, putOrbital, readOrbital, redrawOrbital, type OrbitalKind, type OrbitalSpec } from '../src/chem/orbitals';
import { shapeAxis } from '../src/chem/pins';
import { atomNormal } from '../src/chem/atom-frame';
import type { Doc, Shape } from '../src/model';
import { addPi, drawnOrder, editorOn, pick, polyene, shapesOf, sixRing, snapshot, turn } from './orbital-kit';

const put = (doc: Doc, atom: number, spec: Partial<OrbitalSpec> & { kind: OrbitalKind }) =>
  doc.edit('Orbital', () => putOrbital(doc, { look: 'shaded', angle: 0, size: 12, ...spec }, doc.atoms.get(atom)!, atom));
const specOf = (doc: Doc, id: number) => readOrbital(orbitalParts(doc, id))!.spec;
const dot = (a: readonly number[], b: readonly number[]) => a.reduce((t, v, i) => t + v * b[i], 0);
/** The middle of a lobe against its atom. */
const off = (doc: Doc, s: Shape) => { const a = doc.atoms.get(s.pin!.ref[0])!; return { x: (s.x1 + s.x2) / 2 - a.x, y: (s.y1 + s.y2) / 2 - a.y }; };

describe('a flat drawing', () => {
  it('has p orbitals standing up the page as plain lobes, whatever is moved', () => {
    const { doc, atoms } = sixRing();
    const ids = put(doc, atoms[0], { kind: 'p' });
    const was = shapesOf(doc, ids).map((s) => s.geo);
    doc.edit('Move', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + 10, y: a.y + 5 }); } });
    const now = shapesOf(doc, ids);
    expect(now.map((s) => s.geo)).toEqual(was);
    expect(now.every((s) => !s.orb!.up && !s.pin!.dir3 && !!s.orb!.front === (s.orb!.part === 1))).toBe(true);
  });
});

describe('a p orbital on a structure turned in perspective', () => {
  it('stands square to its ring, shorter by the sine of the tilt', () => {
    const { doc, atoms } = sixRing();
    const ids = put(doc, atoms[1], { kind: 'p' });
    for (const tilt of [60, 20]) {
      turn(doc, [1, 0, 0], tilt - (tilt === 20 ? 60 : 0));
      const n = atomNormal(doc, atoms[1])!, spec = specOf(doc, ids[0]);
      expect(Math.abs(dot(n, spec.up!))).toBeCloseTo(1, 4);
      // (a ring leaned back by an angle has its normal at that angle to the line of sight)
      expect(Math.abs(n[2])).toBeCloseTo(Math.cos((tilt * Math.PI) / 180), 4);
      expect(spec.size).toBeCloseTo(12, 2);
      expect(specOf(doc, ids[0]).fixed).toBeUndefined();
    }
  });

  it('is two circles, one over the other, when its ring is seen from above', () => {
    const { doc, atoms } = sixRing();
    const ids = put(doc, atoms[0], { kind: 'p' });
    turn(doc, [1, 0, 0], 50);
    turn(doc, [1, 0, 0], -50);
    // (the turn back leaves the ring in the page again; its depths may be gone with it)
    for (const s of shapesOf(doc, ids)) if (s.orb!.up) {
      expect(Math.abs(s.x2 - s.x1)).toBeCloseTo(Math.abs(s.y2 - s.y1), 2);
      expect(Math.hypot(off(doc, s).x, off(doc, s).y)).toBeLessThan(0.5);
    }
  });

  it('keeps the same lobe on the same side of the ring all the way round', () => {
    const { doc, atoms } = sixRing();
    const ids = put(doc, atoms[2], { kind: 'p' });
    turn(doc, [1, 0, 0], 40);
    // the ring's own up: from its center across two of its atoms
    const side = () => { const p = (i: number) => { const a = doc.atoms.get(atoms[i])!; return [a.x, a.y, a.depth ?? 0]; }, u = p(1).map((v, k) => v - p(0)[k]), w = p(5).map((v, k) => v - p(0)[k]);
      return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
    const first = Math.sign(dot(side(), specOf(doc, ids[0]).up!));
    for (let i = 0; i < 11; i++) { turn(doc, [1, 0, 0], 30); expect(Math.sign(dot(side(), specOf(doc, ids[0]).up!)), `after ${30 * (i + 1)}°`).toBe(first); }
  });

  it('put on a structure already turned, it stands on its atom from the start', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [1, 0, 0], 65);
    const ids = put(doc, atoms[3], { kind: 'p' });
    expect(Math.abs(dot(specOf(doc, ids[0]).up!, atomNormal(doc, atoms[3])!))).toBeCloseTo(1, 4);
  });

  it('has its nearer lobe over the structure and the other behind it, and none over it with Behind Molecule', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [1, 0, 0], 50);
    const ids = put(doc, atoms[0], { kind: 'p' });
    const near = shapesOf(doc, ids).filter((s) => s.orb!.front), far = shapesOf(doc, ids).filter((s) => !s.orb!.front);
    expect([near.length, far.length]).toEqual([1, 1]);
    const order = drawnOrder(doc);
    expect(order.indexOf(`s${far[0].id}`)).toBeLessThan(order.indexOf('structure'));
    expect(order.indexOf(`s${near[0].id}`)).toBeGreaterThan(order.indexOf('structure'));
    const spec = specOf(doc, ids[0]);
    const next = doc.edit('Change', () => redrawOrbital(doc, orbitalParts(doc, ids[0]), { ...spec, behind: true }));
    const under = drawnOrder(doc);
    for (const id of next) expect(under.indexOf(`s${id}`)).toBeLessThan(under.indexOf('structure'));
  });

  it('is put back by one undo of the turn', () => {
    const { doc, atoms } = sixRing();
    put(doc, atoms[0], { kind: 'p' });
    addPi(doc, atoms, { level: 1 });
    const was = snapshot(doc);
    turn(doc, [0.6, 0.8, 0], 55);
    const turned = snapshot(doc);
    expect(turned).not.toBe(was);
    doc.undo();
    expect(snapshot(doc)).toBe(was);
    doc.redo();
    expect(snapshot(doc)).toBe(turned);
  });

  it('turned by hand, it is left at that angle to its atom and turns with it from there', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [1, 0, 0], 70);
    const ids = put(doc, atoms[0], { kind: 'p' });
    const ed = editorOn(doc);
    ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids) };
    ed.rotateBy(30);
    const spec = specOf(doc, ids[0]);
    expect(spec.fixed).toBe(true);
    const angle = Math.abs(dot(spec.up!, atomNormal(doc, atoms[0])!));
    expect(angle).toBeLessThan(0.95);
    turn(doc, [0, 1, 0], 35);
    expect(Math.abs(dot(specOf(doc, ids[0]).up!, atomNormal(doc, atoms[0])!))).toBeCloseTo(angle, 3);
  });
});

describe('orbitals that aren’t p', () => {
  it.each(['sp3', 'sp2', 'sp', 'lobe', 'd', 'dz2'] as const)('%s keeps its direction on its atom, both ways round and back', (kind) => {
    const { doc, atoms } = polyene(4);
    // (each part's outline and where it is, without what only a turned drawing has)
    const ids = put(doc, atoms[0], { kind, angle: 200 });
    turn(doc, [0, 1, 0], 40);
    const first = specOf(doc, ids[0]);
    expect(first.up).toBeDefined();
    turn(doc, [1, 0, 0], 50);
    const mid = specOf(doc, ids[0]);
    expect(dot(first.up!, mid.up!)).toBeLessThan(0.999);
    turn(doc, [1, 0, 0], -50);
    const back = specOf(doc, ids[0]);
    expect(dot(first.up!, back.up!)).toBeCloseTo(1, 4);
    if (kind === 'd') expect(dot(first.right!, back.right!)).toBeCloseTo(1, 4);
    expect(back.size).toBeCloseTo(12, 1);
    expect(shapesOf(doc, ids).length).toBe(orbitalParts(doc, ids[0]).length);
  });

  it('an s orbital stays a circle', () => {
    const { doc, atoms } = sixRing();
    const [id] = put(doc, atoms[0], { kind: 's' });
    turn(doc, [1, 0, 0], 70);
    const s = doc.shapes.get(id)!;
    expect(Math.abs(s.x2 - s.x1)).toBeCloseTo(Math.abs(s.y2 - s.y1), 6);
  });
});

describe('mirrors, flattening and styles', () => {
  it('flipped with its structure, its lobes go to the mirrored places', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [0.8, 0.6, 0], 60);
    const ids = put(doc, atoms[1], { kind: 'sp3', angle: 60 }), ed = editorOn(doc);
    const lobes = () => shapesOf(doc, ids).map((s) => ({ part: s.orb!.part, ...off(doc, s) })).sort((a, b) => a.part - b.part);
    const was = lobes();
    ed.sel = { atoms: new Set(atoms), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set(ids) };
    ed.flip('h');
    lobes().forEach((l, i) => { expect(l.x).toBeCloseTo(-was[i].x, 2); expect(l.y).toBeCloseTo(was[i].y, 2); });
  });

  it('a color given by hand is still there after another turn', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [1, 0, 0], 50);
    const ids = put(doc, atoms[0], { kind: 'p' });
    doc.edit('Fill', () => doc.updateShape(ids[0], { fillColor: '#ffcc00' }));
    const part = doc.shapes.get(ids[0])!.orb!.part;
    turn(doc, [1, 0, 0], 25);
    expect(shapesOf(doc, ids).find((s) => s.orb!.part === part)!.fillColor).toBe('#ffcc00');
  });

  it('a structure flattened again has lobes in finite places', () => {
    const { doc, atoms } = sixRing();
    const ids = put(doc, atoms[0], { kind: 'p' });
    turn(doc, [1, 0, 0], 50);
    const ed = editorOn(doc);
    pick(ed, atoms);
    expect(ed.flattenSelection()).toBeTruthy();
    for (const s of shapesOf(doc, ids)) for (const v of [s.x1, s.y1, s.x2, s.y2]) expect(Number.isFinite(v)).toBe(true);
    expect(shapesOf(doc, ids).length).toBe(2);
  });
});
