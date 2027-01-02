// Both chairs of a cyclohexane among a structure's conformers (coordinators #2960).

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Molecule, Resources } from 'openchemlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { numberedLike, renumberings } from '../src/chem/conformer-rank';
import { withBondRotamers } from '../src/chem/bond-rotamers';
import { buildModel, DEFAULT_SEARCH, searchModel, type Model3d } from '../src/chem/model3d-build';
import { newmanConformers } from '../src/chem/newman';
import { bondRotamers } from '../src/chem/torsion-scan';

beforeAll(() => { Resources.registerFromNodejs(join(dirname(createRequire(import.meta.url).resolve('openchemlib')), 'resources.json')); });

const block = (smiles: string): string => Molecule.fromSmiles(smiles).toMolfile();
/** How many of the ring's heavy groups are axial: within 40° of the line through its middle. */
const axial = (m: Model3d, xyz: number[]): number => {
  const next = (i: number) => m.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : []));
  // (the six ring atoms in order: the first path of six that comes back)
  const walk = (path: number[]): number[] | null => {
    if (path.length === 6) return next(path[5]).includes(path[0]) ? path : null;
    for (const n of next(path[path.length - 1])) if (m.atoms[n].z > 1 && m.bonds.every((b) => !b.aromatic || (b.a !== n && b.b !== n)) && !path.includes(n)) { const p = walk([...path, n]); if (p) return p; }
    return null;
  };
  const ring = m.atoms.map((_, i) => walk([i])).find((p) => p)!, at = (i: number) => [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]];
  const mid = [0, 1, 2].map((k) => ring.reduce((s, i) => s + at(i)[k] / 6, 0)), n = [0, 0, 0];
  ring.forEach((i, j) => { const p = at(i).map((v, k) => v - mid[k]), q = at(ring[(j + 1) % 6]).map((v, k) => v - mid[k]); for (let k = 0; k < 3; k++) n[k] += p[(k + 1) % 3] * q[(k + 2) % 3] - p[(k + 2) % 3] * q[(k + 1) % 3]; });
  return ring.flatMap((i) => next(i).filter((x) => m.atoms[x].z > 1 && !ring.includes(x)).map((x) => at(x).map((v, k) => v - at(i)[k])))
    .filter((d) => Math.abs(d.reduce((s, v, k) => s + v * n[k], 0)) / (Math.hypot(...d) * Math.hypot(...n)) > Math.cos((40 * Math.PI) / 180)).length;
};
/** The lowest energy with each number of axial groups, above the lowest of all. */
const chairs = (m: Model3d): Record<number, number> => {
  const out: Record<number, number> = {};
  for (const c of m.conformers) out[axial(m, c.xyz)] ??= c.energy! - m.conformers[0].energy!;
  return out;
};

describe('the conformers of a six-membered ring', () => {
  it('have both chairs of a ring with one group or two, the axial one above by about its measured cost', { timeout: 60000 }, () => {
    // The structures and their axial chair's free energy over the equatorial one, kcal/mol: methyl 1.74 (Booth and Everett 1976, J. Chem. Soc., Chem. Commun. 1976, 278,
    // doi 10.1039/c39760000278); phenyl 2.9 (Eliel and Manoharan 1981, J. Org. Chem. 1981, 46, 1959, doi 10.1021/jo00322a056); cis-1,3-dimethyl, both axial, 5.4: two
    // of the 0.87 of a methyl beside an axial H and the 3.7 of two methyls (Allinger and Miller 1961, J. Am. Chem. Soc. 1961, 83, 2145, doi 10.1021/ja01470a024).
    for (const [smiles, groups, cost] of [['CC1CCCCC1', 1, 1.74], ['c1ccccc1C1CCCCC1', 1, 2.9], ['C[C@H]1CCC[C@@H](C)C1', 2, 5.4]] as [string, number, number][]) {
      for (const m of [buildModel(block(smiles), 6, 1)!, searchModel(block(smiles), { ...DEFAULT_SEARCH, starts: 12 }, 1)!]) {
        const c = chairs(m);
        expect(Object.keys(c), smiles).toEqual(['0', `${groups}`]);
        expect(Math.abs(c[groups] - cost), `${smiles} ${c[groups]}`).toBeLessThan(1);
      }
    }
  });
  it('have shares that do not depend on how long the search was', { timeout: 60000 }, () => {
    // (no source needed: one structure's own shares compared)
    const share = (starts: number) => searchModel(block('CC1CCCCC1'), { ...DEFAULT_SEARCH, starts }, 1)!.conformers.map((c) => c.population!);
    const [few, many] = [share(6), share(100)];
    expect(many.length).toBe(2);
    many.forEach((p, i) => expect(p).toBeCloseTo(few[i], 3));
  });
  it('have the same shares from a short search as from a long one, however its rings happened to be numbered', { timeout: 60000 }, () => {
    // (no source needed: one structure's own shares compared: two rings on each other, and a ring alone and beside many like ions or waters)
    const shares = (smiles: string, starts: number, seed: number) => searchModel(block(smiles), { ...DEFAULT_SEARCH, starts }, seed)!.conformers.map((c) => c.population!).filter((p) => p > 0.02);
    const long = shares('C1CCCCC1C1CCCCC1', 40, 1), alone = shares('NCC1CCCCC1', 40, 1);
    for (const seed of [1, 2, 3]) shares('C1CCCCC1C1CCCCC1', 6, seed).forEach((p, i) => expect(p, `${seed}`).toBeCloseTo(long[i], 2));
    shares(`NCC1CCCCC1${'.[Na+]'.repeat(8)}`, 40, 1).forEach((p, i) => expect(p).toBeCloseTo(alone[i], 2));
  });
  it('keep the shapes of a larger ring apart that lie near each other, and the side a deuterium is on', { timeout: 60000 }, () => {
    // (no source needed: isopropylcycloheptane's shapes from two searches compared, and a made-up label read back)
    const [one, two] = [1, 2].map((seed) => searchModel(block('CC(C)C1CCCCCC1'), { ...DEFAULT_SEARCH, starts: 40, window: 1 }, seed)!.conformers.map((c) => c.population!.toFixed(2)));
    expect(one.length).toBe(4);
    expect(one).toEqual(two);
    const trans = block('[2H][C@H]1CC[C@H](CN)CC1'), d = searchModel(trans, { ...DEFAULT_SEARCH, starts: 40 }, 1)!;
    // (which side of the ring each is on: the hand of C4 and of C1, by the same way round the ring)
    const side = (xyz: number[]) => {
      const next = (i: number) => d.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : [])), at = (i: number) => [0, 1, 2].map((k) => xyz[3 * i + k]);
      const isD = d.atoms.findIndex((a) => a.mass === 2), c4 = next(isD)[0], n = d.atoms.findIndex((a) => a.z === 7), ch2 = next(n).find((i) => d.atoms[i].z === 6)!, c1 = next(ch2).find((i) => d.atoms[i].z === 6)!;
      const arm = next(c4).filter((i) => d.atoms[i].z === 6);
      const hand = (c: number, x: number, p: number, q: number) => { const [u, v, w] = [x, p, q].map((i) => at(i).map((t, k) => t - at(c)[k])); return Math.sign(u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])); };
      return hand(c4, isD, arm[0], arm[1]) * hand(c1, ch2, next(c1).find((j) => next(j).includes(arm[0]))!, next(c1).find((j) => next(j).includes(arm[1]))!);
    };
    // (the shapes numbered the other way round the ring, like the lowest one's mirror image)
    const other = numberedLike(d, d.conformers[0].xyz.map((v, i) => (i % 3 === 2 ? -v : v)), renumberings(d));
    expect(d.conformers.length).toBeGreaterThan(4);
    for (const { xyz } of d.conformers) {
      expect(other(xyz)).not.toEqual(xyz);
      expect(side(other(xyz))).toBe(side(xyz));
    }
  });
  it('count a twist-chair and its mirror image as two, also where they lie close together', { timeout: 60000 }, () => {
    // (no source needed: methylcycloheptane's twist-chairs have no mirror plane, so each has a mirror image of the same energy, and the shares are Boltzmann's)
    const m = searchModel(block('CC1CCCCCC1'), { ...DEFAULT_SEARCH, starts: 40 }, 1)!, [low, next] = m.conformers;
    expect(m.conformers.map((c) => c.forms?.length)).toEqual(m.conformers.map(() => 2));
    expect(next.population! / low.population!).toBeCloseTo(Math.exp(-(next.energy! - low.energy!) / (0.0019872 * 298.15)), 2);
  });
  it('keep their shares when a bond is turned to its other rotamers', { timeout: 60000 }, async () => {
    // (no source needed: aminomethylcyclohexane's own shares before and after)
    const mol = block('C1CCCCC1CN'), m = searchModel(mol, { ...DEFAULT_SEARCH, starts: 40 }, 1)!;
    const list = (x: Model3d) => x.conformers.map((c) => [c.population!.toFixed(2), c.degeneracy ?? 1]);
    expect(list(await withBondRotamers(m, mol, 5, 6, async (b, starts, t) => bondRotamers(b, starts, t)))).toEqual(list(m));
  });
  it('have their rings numbered alike, so one chair is one view down a ring bond', { timeout: 60000 }, () => {
    // (no source needed: which way round the ring of aminomethylcyclohexane turns, for its equatorial chairs)
    const m = searchModel(block('C1CCCCC1CN'), { ...DEFAULT_SEARCH, starts: 40 }, 1)!;
    const turns = m.conformers.filter((c) => axial(m, c.xyz) === 0).map((c) => {
      const at = [4, 5, 0, 1].map((i) => c.xyz.slice(3 * i, 3 * i + 3)), [u, v, w] = [0, 1, 2].map((k) => at[k + 1].map((x, j) => x - at[k][j]));
      return Math.sign(u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]));
    });
    // (and the two pictures down that bond, one for each chair)
    expect(newmanConformers(m, m.conformers, 5, 0).length).toBe(2);
    // (nor is one listed twice that lies a degree off, as cyclohexanecarboxylic acid's)
    const acid = searchModel(block('OC(=O)C1CCCCC1'), { ...DEFAULT_SEARCH, starts: 30 }, 1)!, pictures = newmanConformers(acid, acid.conformers, 3, 4).map((x) => x.view.front.flatMap((f) => x.view.back.map((b) => `${f.label}${b.label}${Math.round((b.angle - f.angle + 720) % 360 / 10)}`)).sort().join());
    expect(new Set(pictures).size).toBe(pictures.length);
    expect(pictures.length).toBeLessThan(4);
    expect(turns.length).toBeGreaterThan(1);
    expect(new Set(turns).size).toBe(1);
  });
  it('list a shape once beside a lone ion or a water, also after a bond is turned to its other rotamers', { timeout: 60000 }, async () => {
    // (no source needed: methylcyclohexane's own list compared with the one beside another molecule)
    const list = (m: Model3d) => m.conformers.map((c) => [c.population!.toFixed(2), c.degeneracy ?? 1]);
    const alone = list(buildModel(block('CC1CCCCC1'), 6, 1)!);
    for (const beside of ['[Na+].[Cl-]', 'O']) {
      const mol = block(`CC1CCCCC1.${beside}`), m = buildModel(mol, 6, 1)!;
      expect(list(m), beside).toEqual(alone);
      expect(list(await withBondRotamers(m, mol, 1, 0, async (b, starts, t) => bondRotamers(b, starts, t))), beside).toEqual(alone);
    }
  });
  it('list the two mirror-image chairs of a meso ring once', { timeout: 60000 }, () => {
    // (no source needed: the two chairs of cis-1,2-dimethylcyclohexane are mirror images, each with one methyl axial)
    const m = buildModel(block('C[C@H]1CCCC[C@H]1C'), 12, 1)!;
    expect(m.conformers.map((c) => c.degeneracy)).toEqual([2]);
  });
  it('have both half-chairs of a ring fused to a benzene, and only the stereoisomer drawn of one fused to a cyclopropane', { timeout: 60000 }, () => {
    // (no source needed: 2-methyltetralin's two half-chairs, its methyl equatorial or axial; and trans-like and cis-like 2-methylbicyclo[3.1.0]hexane, told apart by their energies)
    expect(buildModel(block('CC1CCc2ccccc2C1'), 6, 1)!.conformers.length).toBe(2);
    const [one, other] = ['C[C@@H]1CC[C@@H]2C[C@H]12', 'C[C@@H]1CC[C@H]2C[C@@H]12'].map((s) => buildModel(block(s), 12, 1)!.conformers.map((c) => c.energy!.toFixed(1)));
    expect(one.filter((e) => other.includes(e))).toEqual([]);
  });
  it('have each mix of chairs of two rings', { timeout: 60000 }, () => {
    // (no source needed: bicyclohexyl, counted)
    expect(buildModel(block('C1CCCCC1C1CCCCC1'), 6, 1)!.conformers.length).toBeGreaterThan(3);
  });
});
