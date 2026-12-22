// Decision (coordinators #1609, the maintainer, 2026-12-22): a chiral C–N axis (an N-aryl lactam's) is labeled Ra or Sa
// only where the drawing marks it with a wedge.
// The expected labels are read by hand by IUPAC 2013 recommendations, P-93.5.1: seen from the
// naphthalene end, that end's higher group to its lower, then the far end's higher group, clockwise is Ra.
// N-(2-Hydroxy-1-naphthyl)isoquinolin-1(2H)-one, axis along the page: C2 (bearing OH) ranks over C8a, and
// the lactam's C=O over its C3. The C2–OH bond wedged puts C2 toward the reader and C8a behind, so with
// the C=O on the same side of the axis as the OH the path top, bottom, left is clockwise: Ra.
import { describe, expect, it } from 'vitest';
import { Doc, type BondDisplay } from '../../src/model';
import { axialTags } from '../../src/chem/axial';
import { toMolfile } from '../../src/chem/molfile';
import { groupStereoLoss } from '../../src/chem/group-smiles';

const H = Math.sqrt(3) / 2;
type A = [number, number, number];
type B = [number, number, number, BondDisplay?];
const draw = (atoms: A[], bonds: B[]) => {
  const d = new Doc();
  const ids: number[] = [];
  d.bulk(() => {
    for (const [z, x, y] of atoms) ids.push(d.addAtom(x * 30, -y * 30, z).id);
    for (const [a, b, o, s] of bonds) d.addBond(ids[a], ids[b], o, s ?? 'solid');
  });
  return { d, ids };
};
const tags = (atoms: A[], bonds: B[]) => {
  const { d, ids } = draw(atoms, bonds);
  const t = axialTags(toMolfile(d, ids).molblock, [], 'rings');
  return [...t.bonds.map((b) => b[2]), ...t.atoms.map((a) => a[1])];
};
const nAryl = (syn: boolean, display?: BondDisplay): [A[], B[]] => {
  const u = syn ? 1 : -1;
  return [
    [[6, -0.5, 0], [6, -1, H], [6, -2, H], [6, -2.5, 0], [6, -2, -H], [6, -1, -H], [6, -0.5, -2 * H], [6, -1, -3 * H], [6, -2, -3 * H], [6, -2.5, -2 * H], [8, -0.5, 2 * H],
      [7, 0.5, 0], [6, 1, u * H], [6, 2, u * H], [6, 2.5, 0], [6, 2, -u * H], [6, 1, -u * H], [6, 2.5, u * 2 * H], [6, 3.5, u * 2 * H], [6, 4, u * H], [6, 3.5, 0], [8, 0.5, u * 2 * H]],
    [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [5, 6, 1], [6, 7, 2], [7, 8, 1], [8, 9, 2], [9, 4, 1], [1, 10, 1, display],
      [0, 11, 1], [11, 12, 1], [12, 13, 1], [13, 14, 2], [14, 15, 1], [15, 16, 2], [16, 11, 1], [13, 17, 1], [17, 18, 2], [18, 19, 1], [19, 20, 2], [20, 14, 1], [12, 21, 2]],
  ];
};

describe('decision: Ra and Sa on C–N axes marked by a wedge', () => {
  it('labels an N-aryl lactam by its wedge', () => {
    expect(tags(...nAryl(true, 'wedge'))).toEqual(['Ra']);
    expect(tags(...nAryl(false, 'wedge'))).toEqual(['Sa']);
    expect(tags(...nAryl(true, 'hashWedge'))).toEqual(['Sa']);
  });
  it('labels a secondary anilide with its N–H drawn or not', () => {
    // N-(2-chloro-6-methylphenyl)acetamide, C–Cl wedged. C(Cl) ranks over C(CH3), C=O over H. The Cl side is toward
    // the reader and the C=O on its side of the axis, as OH and C=O in the lactam above: Ra
    const anilide = (h: boolean): [A[], B[]] => [
      [[6, -0.5, 0], [6, -1, H], [6, -2, H], [6, -2.5, 0], [6, -2, -H], [6, -1, -H], [17, -0.5, 2 * H], [6, -0.5, -2 * H], [7, 0.5, 0], [6, 1, H], [8, 0.5, 2 * H], [6, 2, H], ...(h ? [[1, 1, -H] as A] : [])],
      [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [1, 6, 1, 'wedge'], [5, 7, 1], [0, 8, 1], [8, 9, 1], [9, 10, 2], [9, 11, 1], ...(h ? [[8, 12, 1] as B] : [])],
    ];
    expect(tags(...anilide(true))).toEqual(['Ra']);
    expect(tags(...anilide(false))).toEqual(['Ra']);
    // its acetyl group as a label leaves the axis; the whole amide as one doesn't
    const { d, ids } = draw(...anilide(false));
    expect(groupStereoLoss(d, ids.slice(9))).toBeFalsy();
    expect(groupStereoLoss(d, ids.slice(8))).toMatch(/stereo axis/);
  });
  it('a labeled axis is not lost by contracting the lactam to a label', () => {
    const { d, ids } = draw(...nAryl(true, 'wedge'));
    const axis = [...d.bonds.values()].find((b) => b.a1 === ids[0] && b.a2 === ids[11])!.id;
    d.stereo = { atom: () => null, bond: (id: number) => (id === axis ? 'Ra' : null) } as unknown as Doc['stereo'];
    expect(groupStereoLoss(d, ids.slice(11))).toMatch(/stereo axis/);
  });
  it('gives none to one drawn flat', () => {
    expect(tags(...nAryl(true))).toEqual([]);
  });
  it('gives none to an amide\'s N–C(=O) bond, or for the stereocentre beside it', () => {
    // N-acetylproline, its Cα–CO2H bond wedged: ring N 0, Cα 1, 2, 3, 4; acetyl 5-7; CO2H 8-10
    const wedgedAt = (from: 0 | 1): [A[], B[]] => [
      [[7, 0, 0], [6, 1, 0.3], [6, 1.6, -0.5], [6, 1, -1.3], [6, 0, -1], [6, -0.8, 0.6], [8, -0.8, 1.6], [6, -1.7, 0.1], [6, 1.5, 1.2], [8, 2.5, 1.2], [8, 1, 2]],
      [[0, 1, 1, from ? undefined : 'wedge'], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 0, 1], [0, 5, 1], [5, 6, 2], [5, 7, 1], [1, 8, 1, from ? 'wedge' : undefined], [8, 9, 2], [8, 10, 1]],
    ];
    expect(tags(...wedgedAt(1))).toEqual([]);
    expect(tags(...wedgedAt(0))).toEqual([]);
  });
});
