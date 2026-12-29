import { beforeAll, describe, expect, it } from 'vitest';
import { Molecule, Resources } from 'openchemlib';
import { axisSenses, readMol } from '../src/chem/axial';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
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
});
