import { beforeAll, describe, expect, it } from 'vitest';
import { Molecule, Resources } from 'openchemlib';
import { axisSenses, readMol } from '../src/chem/axial';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
import { buildPose } from '../src/chem/pose3d';
import { DEFAULT_SEARCH } from '../src/chem/conformer-rank';

beforeAll(() => { Resources.registerFromNodejs(); });

type A = [string, number, number];
const molfile = (atoms: A[], bonds: number[][]) => ['', '  test', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...atoms.map(([e, x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${e.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...bonds.map((b) => [b[0] + 1, b[1] + 1, b[2], b[3] ?? 0].map((n) => String(n).padStart(3)).join('')), 'M  END', ''].join('\n');
const ring = (cx: number, start: number): A[] => Array.from({ length: 6 }, (_, k): A => ['C', cx + 1.5 * Math.cos((start + 60 * k) * Math.PI / 180), 1.5 * Math.sin((start + 60 * k) * Math.PI / 180)]);
const RING = [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1]];

/** N-Methyl-N-(2-tert-butyl-6-methylphenyl)acetamide, a hindered anilide: `look` 1 is a wedge to the tert-butyl, 6 a hash. */
const anilide = (look: number): string => molfile(
  [...ring(0, 0), ['N', 3, 0], ['C', 3.75, 1.3], ['C', 3.75, -1.3], ['O', 5.25, -1.3], ['C', 3, -2.6], ['C', 1.5, 2.6], ['C', 0.2, 3.4], ['C', 2.8, 3.4], ['C', 1.5, 4.1], ['C', 1.5, -2.6]],
  [...RING, [0, 6, 1], [6, 7, 1], [6, 8, 1], [8, 9, 2], [8, 10, 1], [1, 11, 1, look], [11, 12, 1], [11, 13, 1], [11, 14, 1], [5, 15, 1]]);
/** 2,2′-Dichloro-6,6′-dimethylbiphenyl, its wedge on the ring (which OpenChemLib reads itself, so it says which way round space goes) or to a methyl. */
const biaryl = (on: 'ring' | 'methyl') => (look: number): string => molfile(
  [...ring(0, 0), ...ring(4.5, 180), ['C', 1.5, 2.6], ['Cl', 1.5, -2.6], ['C', 3, -2.6], ['Cl', 3, 2.6]],
  [...RING.slice(0, 5), [0, 5, 1, on === 'ring' ? look : 0], ...RING.map(([a, b, o]) => [a + 6, b + 6, o]), [0, 6, 1], [1, 12, 1, on === 'methyl' ? look : 0], [5, 13, 1], [7, 14, 1], [11, 15, 1]]);

/** The anilide with its wedge on the ring's bond at the N, which tilts the amide's own C–N bond too; `chiral`: with a stereocenter, a wedged OH, on the acetyl. */
const other = (look: number, chiral = false): string => molfile(
  [...ring(0, 0), ['N', 3, 0], ['C', 3.75, 1.3], ['C', 3.75, -1.3], ['O', 5.25, -1.3], ['C', 3, -2.6], ['C', 1.5, 2.6], ['C', 0.2, 3.4], ['C', 2.8, 3.4], ['C', 1.5, 4.1], ['C', 1.5, -2.6], ...(chiral ? [['O', 1.5, -4.1], ['C', 4.3, -3.6]] as A[] : [])],
  [...RING.slice(0, 5), [0, 5, 1, chiral ? 0 : look], [0, 6, 1], [6, 7, 1], [6, 8, 1], [8, 9, 2], [8, 10, 1], [1, 11, 1, chiral ? look : 0], [11, 12, 1], [11, 13, 1], [11, 14, 1], [5, 15, 1], ...(chiral ? [[10, 16, 1, 1], [10, 17, 1]] : [])]);
/** Dimethyl 6,6′-dimethylbiphenyl-2,2′-dicarboxylate, its wedge on the ring. */
const diester = (look: number): string => molfile(
  [...ring(0, 0), ...ring(4.5, 180), ['C', 1.5, 2.6], ['C', 1.5, -2.6], ['C', 3, -2.6], ['C', 3, 2.6], ['O', 0.4, -3.5], ['O', 2.2, -3.9], ['C', 1.4, -5.1], ['O', 4.1, 3.5], ['O', 2.3, 3.9], ['C', 3.1, 5.1]],
  [...RING.slice(0, 5), [0, 5, 1, look], ...RING.map(([a, b, o]) => [a + 6, b + 6, o]), [0, 6, 1], [1, 12, 1], [5, 13, 1], [7, 14, 1], [11, 15, 1], [13, 16, 2], [13, 17, 1], [17, 18, 1], [15, 19, 2], [15, 20, 1], [20, 21, 1]]);

/** The ways round of the axes in each conformer, and the one drawn. */
function turns(block: string, model: Model3d): { drawn: number[]; found: number[] } {
  const mol = Molecule.fromMolfile(block);
  mol.ensureHelperArrays(Molecule.cHelperParities);
  const m = readMol(mol.toMolfile())!;
  return {
    drawn: axisSenses(m).map((s) => s.turn),
    found: model.conformers.flatMap(({ xyz }) => axisSenses({ ...m, atoms: m.atoms.map((a, i) => ({ ...a, x: xyz[3 * i], y: xyz[3 * i + 1] })) }, m.atoms.map((_, i) => xyz[3 * i + 2])).map((s) => s.turn)),
  };
}

describe('the conformers of a molecule whose chiral axis one wedge shows', () => {
  for (const [name, of] of [['a biaryl with its wedge on the ring', biaryl('ring')], ['a biaryl with its wedge to a group', biaryl('methyl')], ['a hindered anilide', anilide]] as const) {
    it(`of ${name} have the hand drawn`, () => {
      const seen: number[] = [];
      for (const look of [1, 6]) for (const model of [buildModel(of(look), 12, 1)!, searchModel(of(look), { ...DEFAULT_SEARCH, starts: 30 }, 1)!]) {
        const { drawn, found } = turns(of(look), model);
        expect(drawn).toHaveLength(1);
        expect(found.length).toBeGreaterThan(0);
        expect(new Set(found), `${name} ${look}`).toEqual(new Set(drawn));
        expect(model.axes).toHaveLength(1);
        seen.push(drawn[0]);
      }
      expect(new Set(seen).size).toBe(2);
    }, 60_000);
  }

  it('counts no bond that turns freely beside it, the amide\'s own or an ester\'s, as an axis', () => {
    for (const look of [1, 6]) {
      expect(buildModel(other(look), 6, 1)!.axes).toEqual([[0, 6]]);
      expect(buildModel(diester(look), 6, 1)!.axes).toEqual([[0, 6]]);
    }
  }, 60_000);

  // Biphenyls with two small ortho groups turn freely at room temperature (Eliel and Wilen, Stereochemistry of Organic Compounds, Wiley 1994, 14-5)
  it('counts no bond between two rings with one group each beside it as an axis', () => {
    // (2,2′-dichlorobiphenyl with a 1-hydroxyethyl group, wedged, and a wedge to one chlorine)
    const free = molfile([...ring(0, 0), ...ring(4.5, 180), ['Cl', 1.5, 2.6], ['Cl', 3, 2.6], ['C', -3, 0], ['O', -3.75, 1.3], ['C', -3.75, -1.3]],
      [...RING, ...RING.map(([a, b, o]) => [a + 6, b + 6, o]), [0, 6, 1], [1, 12, 1, 1], [11, 13, 1], [3, 14, 1], [14, 15, 1, 1], [14, 16, 1]]);
    expect(buildModel(free, 6, 1)!.axes ?? []).toEqual([]);
  }, 60_000);

  it('has the hand drawn also from one starting point and beside a stereocenter', () => {
    for (const look of [1, 6]) for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { drawn, found } = turns(other(look, true), buildModel(other(look, true), 1, seed)!);
      expect(drawn).toHaveLength(1);
      expect(found, `${look} ${seed}`).toEqual(drawn);
    }
  }, 60_000);
});

describe('the shape Show in Perspective takes of a hindered anilide with a stereocenter', () => {
  it('has the hand drawn', () => {
    const L = 14.4, block = other(1, true), m = readMol(block)!;
    const wedges = block.split('\n').filter((l) => /^( +\d+){4}$/.test(l)).map((l) => l.trim().split(/ +/).map(Number)).filter((b) => b[3]).map((b) => ({ a: b[0] - 1, b: b[1] - 1, toward: b[3] === 1 }));
    const cues = { xy: m.atoms.map((a): [number, number] => [(a.x * L) / 1.5, (-a.y * L) / 1.5]), wedges, near: [], far: [] };
    for (const seed of [1, 6, 10, 11]) {
      const r = buildPose(block, cues, L, 8, seed);
      if (!('pose' in r)) throw new Error(`${seed}: ${r.message}`);
      const { drawn, found } = turns(block, { conformers: [{ xyz: r.pose.pts.flatMap(([x, y, z]) => [x, -y, -z]) }] } as unknown as Model3d);
      expect(found, `${seed}`).toEqual(drawn);
    }
  }, 60_000);
});
