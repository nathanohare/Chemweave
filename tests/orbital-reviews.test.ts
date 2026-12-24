// @vitest-environment jsdom
//
// Orbitals that are taken apart, deleted in part, dragged off, flattened, saved with a place in the
// stack, or on atoms with no plane of their own; and π systems with radicals and labels in them.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { outOfFrame } from '../src/chem/atom-frame';
import { ORBITAL_LOBE } from '../src/design/geo';
import { orbitalParts, putOrbital, readOrbital, redrawOrbital, type OrbitalSpec } from '../src/chem/orbitals';
import { putPi, readPi, redrawPi, shows, solutionOf } from '../src/chem/pi-orbitals';
import { piSystems, solvePi } from '../src/chem/pi-system';
import { shapeAxis } from '../src/chem/pins';
import type { Doc, Shape } from '../src/model';
import { frontier } from '../src/ui/pi-levels';
import { addPi, build, drawnOrder, editorOn, pick, piParts, polyene, shapesOf, sixRing, snapshot, systemOf, turn } from './orbital-kit';

afterEach(() => { vi.restoreAllMocks(); });

const put = (doc: Doc, atom: number, spec: Partial<OrbitalSpec> & Pick<OrbitalSpec, 'kind'>): number[] =>
  doc.edit('Orbital', () => putOrbital(doc, { look: 'shaded', angle: 0, size: 12, ...spec }, doc.atoms.get(atom)!, atom));
const move = (doc: Doc, atoms: Iterable<number>, dx: number, shapes: Iterable<number> = []) => doc.edit('Move', () => {
  for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + dx }); }
  for (const id of shapes) { const s = doc.shapes.get(id)!; doc.updateShape(id, { x1: s.x1 + dx, x2: s.x2 + dx }); }
});
const lobesOn = (doc: Doc, atom: number): Shape[] => piParts(doc).filter((s) => s.pin?.ref[0] === atom);
const seen = (doc: Doc): Shape[] => piParts(doc).filter(shows);
const upOf = (s: Shape): number[] => s.orb!.up!;
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('radicals', () => {
  // counted from the Lewis structures, not from a run of the code: O has six valence electrons and N five;
  // the bonds in the plane take one (O) or two (N, with its H), pairs in the plane four or two, and the
  // odd one is left for the p orbital. With the ring's six that is seven, as in the benzyl radical, with
  // which both are isoelectronic (its unpaired electron is in the fourth of seven π orbitals).
  it.each([[8, 'phenoxyl'], [7, 'anilino']] as const)('an atom of z %i with an odd electron beside a ring gives one (%s: 7 in all)', (z) => {
    const { doc, atoms } = build([...Array.from({ length: 6 }, () => ({})), { z, radical: 'doublet' }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);
    const s = systemOf(doc, [atoms[0]]), r = solvePi(s)!.result;
    expect(s.atoms.find((a) => a.id === atoms[6])!.electrons).toBe(1);
    expect(r.electrons).toBe(7);
    expect(r.somo).toEqual([3]);
    expect(r.charge.reduce((t, c) => t + c, 0)).toBeCloseTo(0, 6);
  });

  it('a radical’s highest full level isn’t called the HOMO', () => {
    const { doc, atoms } = build([{}, {}, { radical: 'doublet' }], [[0, 1, 2], [1, 2, 1]]);
    const r = solvePi(systemOf(doc, atoms))!.result;
    expect([0, 1, 2].map((k) => frontier(r, k))).toEqual(['', 'SOMO', 'LUMO']);
  });

  it('a triplet carbene is refused, not left out unsaid', () => {
    const { doc, atoms } = build([{}, {}, {}], [[0, 1, 2], [1, 2, 1]]);
    doc.edit('Radical', () => doc.updateAtom(atoms[2], { radical: 'triplet' }));
    expect(piSystems(doc, [atoms[0]])).toBe('triplet');
    expect(piSystems(doc, [atoms[2]])).toBe('triplet');
  });

  it('a group with π bonds written as a label is named', () => {
    const { doc, atoms } = build([{}, {}, {}], [[0, 1, 2], [1, 2, 1]]);
    doc.edit('Label', () => doc.updateAtom(atoms[2], { label: 'CHO' }));
    expect(systemOf(doc, [atoms[0]]).folded).toBe('CHO');
    doc.edit('Label', () => doc.updateAtom(atoms[2], { label: 'OMe' }));
    expect(systemOf(doc, [atoms[0]]).folded).toBeUndefined();
  });

  it('with an atom’s electrons set by hand there is no delocalization energy', () => {
    const { doc, atoms } = sixRing();
    expect(solvePi(systemOf(doc, atoms), { atoms: new Map([[atoms[0], { e: 2 }]]) })!.result.delocalization).toBeNull();
  });
});

describe('a π object taken apart', () => {
  it('ungrouped, its lobes are picked one by one and still follow as one object', () => {
    const { doc, atoms } = polyene(4), ids = addPi(doc, atoms), ed = editorOn(doc);
    pick(ed, [], ids);
    expect(ed.ungroup()).toBe(true);
    move(doc, [atoms[0]], 1);
    move(doc, atoms, 5);
    turn(doc, [1, 0, 0], 40);
    doc.edit('Atom', () => doc.updateAtom(atoms[0], { z: 7 }));
    expect(piParts(doc)).toHaveLength(8);
    expect(piParts(doc).every((s) => s.grp === undefined)).toBe(true);
    expect(solutionOf(doc, readPi(piParts(doc))!)).not.toBeNull();
  });

  it('a loose lobe or two from a damaged file never fill in the rest', () => {
    const { doc, atoms } = polyene(12), ids = addPi(doc, atoms);
    const keep = piParts(doc).find((s) => s.orb!.part === 9)!, tag = keep.orb!;
    for (const id of ids) if (id !== keep.id) doc.shapes.delete(id);
    doc.edit('Atom', () => doc.updateAtom(atoms[4], { z: 7 }));
    expect([...doc.shapes.values()].map((s) => s.orb)).toEqual([tag]);
  });

  it.each([0, 5])('both lobes on atom %i deleted: they stay deleted, and the object goes on', (at) => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { level: 0 });
    doc.edit('Delete', () => { for (const s of lobesOn(doc, atoms[at])) doc.removeShape(s.id); });
    expect(seen(doc)).toHaveLength(10);
    const o = readPi(piParts(doc))!;
    expect(o.atoms).toHaveLength(6);
    // benzene's levels, not those of the five atoms left
    expect(solutionOf(doc, o)!.result.orbitals[0].x).toBeCloseTo(2, 6);
    expect(doc.edit('Level', () => redrawPi(doc, piParts(doc), { level: 0, flip: true }))).not.toBeNull();
    turn(doc, [1, 0, 0], 50);
    expect(seen(doc)).toHaveLength(10);
    expect(lobesOn(doc, atoms[at]).some(shows)).toBe(false);
  });

  it('with the last lobe to see deleted, nothing is left; one undo puts them back', () => {
    const { doc, atoms } = polyene(2);
    addPi(doc, atoms);
    const before = snapshot(doc), all = seen(doc);
    doc.edit('Delete', () => { for (const s of all.slice(0, 2)) doc.removeShape(s.id); });
    doc.edit('Delete', () => { for (const s of seen(doc)) doc.removeShape(s.id); });
    expect(doc.shapes.size).toBe(0);
    doc.undo(); doc.undo();
    expect(snapshot(doc)).toBe(before);
  });

  it('a lobe dragged off its atom is an ordinary shape; the whole object dragged off keeps its look', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms);
    const one = seen(doc)[0];
    move(doc, [], 60, [one.id]);
    const now = doc.shapes.get(one.id)!;
    expect(now.orb).toBeUndefined();
    expect(now.x1).toBeCloseTo(one.x1 + 60, 6);
    expect(seen(doc)).toHaveLength(11);
    move(doc, [], 300, piParts(doc).map((s) => s.id));
    expect(seen(doc)).toHaveLength(11);
    expect(piParts(doc).every((s) => !s.pin)).toBe(true);
  });

  it('two systems joined into one have one object', () => {
    const { doc, atoms } = build([{}, {}, {}, {}], [[0, 1, 2], [2, 3, 2]]);
    addPi(doc, atoms.slice(0, 2));
    addPi(doc, atoms.slice(2));
    expect(piParts(doc)).toHaveLength(8);
    doc.edit('Bond', () => doc.addBond(atoms[1], atoms[2], 1));
    expect(new Set(piParts(doc).map((s) => s.orb!.id)).size).toBe(1);
    expect(piParts(doc)).toHaveLength(8);
    expect(solutionOf(doc, readPi(piParts(doc))!)!.result.orbitals).toHaveLength(4);
  });

  it('one lobe made larger by hand doesn’t resize the others at the next change', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { size: 12 });
    const s = seen(doc)[0];
    doc.edit('Resize', () => doc.updateShape(s.id, { x1: s.x1 - 5, x2: s.x2 + 5 }));
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 3);
  });
});

describe('atoms with no plane of their own', () => {
  it('ethylene’s lobes turn with it, also about its own bond, and come back round', () => {
    const { doc, atoms } = build([{}, {}], [[0, 1, 2]]);
    doc.edit('Level', () => { const [a, b] = atoms.map((id) => doc.atoms.get(id)!); doc.updateAtom(b.id, { y: a.y }); });
    addPi(doc, atoms);
    turn(doc, [1, 0, 0], 60);
    // 60° about its bond: the lobes that faced the reader lean that far from it
    for (const s of seen(doc)) expect(Math.abs(upOf(s)[2])).toBeCloseTo(0.5, 4);
    turn(doc, [0, 1, 0], 35);
    const u = upOf(seen(doc)[0]), [a, b] = atoms.map((id) => doc.atoms.get(id)!);
    expect(dot(u, [b.x - a.x, b.y - a.y, (b.depth ?? 0) - (a.depth ?? 0)])).toBeCloseTo(0, 4);
    expect(Math.abs(u[2])).toBeCloseTo(0.5 * Math.cos((35 * Math.PI) / 180), 4);
  });

  it('a p orbital on ethylene stands square to its sheet once tilted', () => {
    const { doc, atoms } = build([{}, {}], [[0, 1, 2]]), ids = put(doc, atoms[0], { kind: 'p' });
    turn(doc, [1, 0, 0], 60);
    expect(Math.abs(upOf(doc.shapes.get(ids[0])!)[2])).toBeCloseTo(0.5, 4);
  });

  it.each(['lobe', 'd', 'dz2', 'p'] as const)('a %s orbital aimed on a diatomic turns rigidly with it', (kind) => {
    const { doc, atoms } = build([{ z: 8 }, { z: 1 }], [[0, 1, 1]]), ids = put(doc, atoms[0], { kind, angle: 40, ...(kind === 'p' ? { fixed: true } : {}) });
    const a = (40 * Math.PI) / 180, start = [Math.sin(a), -Math.cos(a), 0];
    for (let i = 0; i < 3; i++) turn(doc, [0, 1, 0], 30);
    // a quarter turn about the page's upright axis: the part along x is now out of the page
    const up = upOf(doc.shapes.get(ids[0])!);
    expect(Math.abs(up[0])).toBeLessThan(1e-3);
    expect(up[1]).toBeCloseTo(start[1], 3);
    expect(Math.abs(up[2])).toBeCloseTo(start[0], 3);
  });
});

describe('small changes by hand', () => {
  it('nudged by a point, an orbital keeps the way it points in space and its phases their faces', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms);
    turn(doc, [1, 0, 0], 140);
    const was = upOf(seen(doc)[0]);
    move(doc, [], 1, piParts(doc).map((s) => s.id));
    expect(seen(doc).every((s) => s.pin?.dir3)).toBe(true);
    turn(doc, [1, 0, 0], 5);
    expect(dot(upOf(seen(doc)[0]), was)).toBeGreaterThan(0.98);
  });

  it('an angle typed for an orbital on a tilted ring is the angle it takes', () => {
    const { doc, atoms } = sixRing(), ids = put(doc, atoms[0], { kind: 'p' });
    turn(doc, [1, 0, 0], 50);
    const parts = orbitalParts(doc, ids[0]), now = readOrbital(parts)!;
    const next = doc.edit('Angle', () => redrawOrbital(doc, parts, { ...now.spec, angle: 90, fixed: true }));
    expect(readOrbital(shapesOf(doc, next))!.spec.angle).toBeCloseTo(90, 3);
    // and Follow Molecule stands it on its ring again at once
    const { fixed: _, ...spec } = readOrbital(shapesOf(doc, next))!.spec;
    const back = doc.edit('Follow', () => redrawOrbital(doc, shapesOf(doc, next), spec));
    expect(Math.abs(dot(upOf(doc.shapes.get(back[0])!), now.spec.up!))).toBeCloseTo(1, 4);
  });

  it('a p orbital aimed by a typed angle on a flat drawing keeps it when the ring is tilted', () => {
    const { doc, atoms } = sixRing(), ids = put(doc, atoms[0], { kind: 'p', angle: 90, fixed: true });
    turn(doc, [1, 0, 0], 50);
    expect(Math.abs(upOf(doc.shapes.get(ids[0])!)[0])).toBeCloseTo(1, 3);
  });

  it('Face Viewer and back, on a flat and on a tilted ring', () => {
    for (const tilt of [0, 50]) {
      const { doc, atoms } = sixRing();
      addPi(doc, atoms);
      if (tilt) turn(doc, [1, 0, 0], tilt);
      const up = upOf(seen(doc)[0]).map(Math.abs);
      doc.edit('Side', () => redrawPi(doc, piParts(doc), { side: true }));
      // (on the tilted ring they keep their directions in space, and are drawn in the page)
      if (!tilt) expect(upOf(seen(doc)[0])).toEqual([0, -1, 0]);
      for (const s of seen(doc)) { expect(s.geo).toBe(ORBITAL_LOBE); expect(Math.abs(shapeAxis(s)!.x)).toBeLessThan(1e-3); }
      doc.edit('Follow', () => redrawPi(doc, piParts(doc), { side: undefined }));
      upOf(seen(doc)[0]).forEach((v, i) => expect(Math.abs(v)).toBeCloseTo(up[i], 4));
    }
  });

  it('a structure whose lobes face the viewer is rotated by angles without an error', async () => {
    const { doc, atoms } = sixRing(), ed = editorOn(doc);
    addPi(doc, atoms, { side: true });
    turn(doc, [1, 0, 0], 50);
    pick(ed, atoms);
    expect(await ed.turnSelectionBy(10, 0, 0, false)).toBe(true);
    for (const s of seen(doc)) expect(Math.abs(shapeAxis(s)!.x)).toBeLessThan(1e-3);
  });

  it('flattened, a p orbital stands up the page again as a plain lobe', () => {
    const { doc, atoms } = sixRing(), ed = editorOn(doc), ids = put(doc, atoms[0], { kind: 'p' }), plain = shapesOf(doc, ids).map((s) => s.geo);
    turn(doc, [1, 0, 0], 50);
    pick(ed, atoms);
    ed.flattenSelection();
    const now = shapesOf(doc, ids);
    expect(now.map((s) => s.geo)).toEqual(plain);
    expect(now.every((s) => !s.orb!.up && !!s.orb!.front === (s.orb!.part === 1) && !s.pin!.dir3)).toBe(true);
    expect(readOrbital(now)!.spec.angle).toBeCloseTo(0, 6);
  });

  it('on no atom, an orbital in perspective rotated by hand points the new way when it is drawn again', () => {
    const { doc, atoms } = sixRing(), ids = put(doc, atoms[0], { kind: 'p' });
    turn(doc, [1, 0, 0], 50);
    doc.edit('Delete', () => { for (const id of atoms) doc.removeAtom(id); });
    const ed = editorOn(doc), at = readOrbital(shapesOf(doc, ids))!.spec.angle;
    pick(ed, [], ids);
    expect(ed.rotateBy(90)).toBe(true);
    const got = readOrbital(shapesOf(doc, ids))!.spec.angle;
    expect((got - at + 360) % 180).toBeCloseTo(90, 3);
  });

  it('a lone atom’s orbital is mirrored in space too', () => {
    const { doc, atoms } = build([{}, {}], [[0, 1, 1]]), ids = put(doc, atoms[0], { kind: 'lobe', angle: 60 }), ed = editorOn(doc);
    turn(doc, [0, 1, 0], 20);
    const was = upOf(doc.shapes.get(ids[0])!);
    doc.edit('Delete', () => doc.removeAtom(atoms[1]));
    expect(doc.shapes.get(ids[0])!.pin!.ref).toEqual([atoms[0]]);
    expect(outOfFrame(doc, doc.shapes.get(ids[0])!.pin!, doc.shapes.get(ids[0])!.pin!.dir3!)).toEqual(was.map((v) => expect.closeTo(v, 4)));
    pick(ed, [atoms[0]], ids);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ measureText: (t: string) => ({ width: t.length * 50 }) }) as never);
    ed.flip('h');
    const s = doc.shapes.get(ids[0])!, now = outOfFrame(doc, s.pin!, s.pin!.dir3!)!;
    expect(now[0]).toBeCloseTo(-was[0], 4);
    expect(now[1]).toBeCloseTo(was[1], 4);
  });
});

describe('objects that have places in the stack, as in a file', () => {
  const stacked = (doc: Doc) => doc.edit('Order', () => {
    const order = drawnOrder(doc);
    order.forEach((k, i) => { if (k === 'structure') for (const id of [...doc.atoms.keys()]) doc.updateAtom(id, { stack: i + 1 }); else doc.updateShape(Number(k.slice(1)), { stack: i + 1 }); });
  });
  const over = (doc: Doc) => { const o = drawnOrder(doc), vis = new Set(seen(doc).map((s) => `s${s.id}`)); return o.slice(o.indexOf('structure') + 1).filter((k) => vis.has(k)); };

  it('Behind Molecule puts every lobe behind, and By Depth the nearer ones in front', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms);
    turn(doc, [1, 0, 0], 60);
    stacked(doc);
    expect(over(doc)).toHaveLength(6);
    doc.edit('Behind', () => redrawPi(doc, piParts(doc), { behind: true }));
    expect(over(doc)).toHaveLength(0);
    doc.edit('Depth', () => redrawPi(doc, piParts(doc), { behind: undefined }));
    expect(over(doc)).toHaveLength(6);
  });

  it('turned over, the lobes that come nearer are drawn over the structure', () => {
    const { doc, atoms } = sixRing(), p = put(doc, atoms[0], { kind: 'p' });
    addPi(doc, atoms);
    turn(doc, [1, 0, 0], 60);
    stacked(doc);
    turn(doc, [1, 0, 0], 136);
    const o = drawnOrder(doc), at = o.indexOf('structure');
    for (const s of [...seen(doc), ...shapesOf(doc, p)]) expect(o.indexOf(`s${s.id}`) > at, `part ${s.orb!.part}`).toBe(!!s.orb!.front);
    expect(over(doc)).toHaveLength(6);
  });
});

it('putPi on a system with a hand-set look starts at the level it is given', () => {
  const { doc, atoms } = polyene(4), ids = doc.edit('π', () => putPi(doc, systemOf(doc, atoms), { look: 'outline', size: 10, level: 3 }));
  expect(readPi(shapesOf(doc, ids))!.look.level).toBe(3);
});
