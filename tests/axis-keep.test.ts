// axisTurns and drawnAxes (src/chem/axis-keep.ts) on their own: which way round a chiral axis is
// drawn, and the wedges to turn over so that it stays so (IUPAC 2013 recommendations, P-93.5.1).

import { describe, expect, it, vi } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import { axialTags } from '../src/chem/axial';
import { axisTurns, drawnAxes } from '../src/chem/axis-keep';
import { toMolfile } from '../src/chem/molfile';

// (the ranks each reading of the axes was given, to see that they are kept)
const given: unknown[] = [];
vi.mock('../src/chem/axial', async (load) => {
  const real = await load<typeof import('../src/chem/axial')>();
  return { ...real, axisSenses: (...a: Parameters<typeof real.axisSenses>) => { given.push(a[2]); return real.axisSenses(...a); } };
});

type A = [z: number, x: number, y: number];
type B = [a: number, b: number, order: number, display?: BondDisplay];
type Shape = [A[], B[]];
const L = 30, H = Math.sqrt(3) / 2;

/** A drawing of `shape`, y up and bonds 1 long. */
function draw([atoms, bonds]: Shape): { d: Doc; ids: number[] } {
  const d = new Doc();
  const ids: number[] = [];
  d.bulk(() => {
    for (const [z, x, y] of atoms) ids.push(d.addAtom(x * L, -y * L, z).id);
    for (const [a, b, o, s] of bonds) d.addBond(ids[a], ids[b], o, s ?? 'solid');
  });
  return { d, ids };
}

describe('axisTurns', () => {
  it('an allene mirrored at the end without the wedge has its wedge turned over', () => {
    // 2-chloropenta-2,3-diene: C=C=C along the page, the methyl on the CH end wedged
    const shape: Shape = [[[6, 0, 0], [6, 1, 0], [6, 2, 0], [6, -0.5, H], [6, 2.5, H], [17, 2.5, -H]], [[0, 1, 2], [1, 2, 2], [0, 3, 1, 'wedge'], [2, 4, 1], [2, 5, 1]]];
    const { d, ids } = draw(shape);
    const tag = () => axialTags(toMolfile(d, ids).molblock).atoms.map((a) => a[1]).join();
    const was = tag(), axes = drawnAxes(d, ids);
    expect(was).toMatch(/^[RS]a$/);
    d.bulk(() => { for (const i of [4, 5]) d.updateAtom(ids[i], { y: -d.atoms.get(ids[i])!.y }); });
    expect(tag()).not.toBe(was);
    const turns = axisTurns(d, ids, axes)!;
    d.bulk(() => { for (const [id, display] of turns) d.updateBond(id, { display }); });
    expect(tag()).toBe(was);
  });
  it('leaves a drawing with no wedge, or one on an ordinary stereocenter, alone', () => {
    // (buta-1,3-diene: a single bond between two flat atoms, with no wedge)
    const plain = draw([[[6, 0, 0], [6, H, 0.5], [6, 2 * H, 0], [6, 3 * H, 0.5]], [[0, 1, 2], [1, 2, 1], [2, 3, 2]]]);
    expect(drawnAxes(plain.d, plain.ids)).toEqual([]);
    // butan-2-ol
    const { d, ids } = draw([[[6, 0, 0], [6, H, 0.5], [6, 2 * H, 0], [6, 3 * H, 0.5], [8, H, 1.5]], [[0, 1, 1], [1, 2, 1], [2, 3, 1], [1, 4, 1, 'wedge']]]);
    expect(drawnAxes(d, ids)).toEqual([]);
  });  it('ranks the groups once while the atoms only move or the wedges turn over', () => {
    const { d, ids } = draw([[[6, 0, 0], [6, 1, 0], [6, 2, 0], [6, -0.5, H], [6, 2.5, H], [17, 2.5, -H]], [[0, 1, 2], [1, 2, 2], [0, 3, 1, 'wedge'], [2, 4, 1], [2, 5, 1]]]);
    given.length = 0;
    drawnAxes(d, ids);
    const ranks = given[0] as Map<string, number>;
    expect(ranks.size).toBe(2);
    d.bulk(() => { d.updateAtom(ids[3], { x: 1 }); d.updateBond([...d.bonds.keys()][2], { display: 'hashWedge' }); });
    drawnAxes(d, ids);
    expect(given[1]).toBe(ranks);
    // (another atom: other ranks)
    d.bulk(() => d.updateAtom(ids[5], { z: 9 }));
    drawnAxes(d, ids);
    expect(given[2]).not.toBe(ranks);
  });
});
