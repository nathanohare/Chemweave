import { describe, expect, it } from 'vitest';
import { energyText, hOf, huckel, kOf, MAX_PI_ATOMS, type HuckelAtom, type HuckelBond } from '../src/chem/huckel';

// Sources of the values here:
// [W] Wikipedia, "Hückel method", tables of results and the general solutions for chains and rings
//     (https://en.wikipedia.org/wiki/H%C3%BCckel_method): E = α + 2β cos(kπ/(N+1)) and α + 2β cos(2πk/N).
// [M] H.-U. Wagner, SHMO manual (2010), pages 14 to 16
//     (https://molvis.cup.uni-muenchen.de/site/assets/files/1048/shmo-manual.pdf): a facsimile of Tables I
//     and II of F. A. Van-Catledge, J. Org. Chem. 1980, 45, 4801, Streitwieser's parameters, and the
//     printed results for a diaminopentamethine cyanine.
// [I] H.-U. Wagner, SHMO Indigo (https://molvis.cup.uni-muenchen.de/site/assets/files/1048/indigoshmo.pdf):
//     the printed results for indigo with Van-Catledge's parameters.
// [X] Xiamen University, theoretical chemistry slides 6.2 (https://pcoss.xmu.edu.cn/xlv/courses/theochem/i3-6-hmo.pdf):
//     butadiene's delocalization energy.

const carbon = (n: number, e: Record<number, number> = {}): HuckelAtom[] => Array.from({ length: n }, (_, i) => ({ h: 0, electrons: e[i] ?? 1 }));
const chain = (n: number): HuckelBond[] => Array.from({ length: n - 1 }, (_, i) => ({ a: i, b: i + 1, k: 1, double: i % 2 === 0 }));
const ring = (n: number): HuckelBond[] => [...chain(n), { a: n - 1, b: 0, k: 1 }];
const run = (a: HuckelAtom[], b: HuckelBond[], e?: number) => huckel(a, b, e)!;
const xs = (r: { orbitals: { x: number }[] }) => r.orbitals.map((o) => o.x);
const near = (got: number[], want: number[], digits = 3) => { expect(got.length).toBe(want.length); got.forEach((g, i) => expect(g, `value ${i + 1}`).toBeCloseTo(want[i], digits)); };

describe('Hückel energies against published results', () => {
  it('gives ethylene, butadiene, hexatriene, cyclobutadiene and benzene [W]', () => {
    near(xs(run(carbon(2), chain(2))), [1, -1]);
    near(xs(run(carbon(4), chain(4))), [1.618, 0.618, -0.618, -1.618]);
    near(xs(run(carbon(6), chain(6))), [1.802, 1.247, 0.445, -0.445, -1.247, -1.802]);
    near(xs(run(carbon(4), ring(4))), [2, 0, 0, -2]);
    near(xs(run(carbon(6), ring(6))), [2, 1, 1, -1, -1, -2]);
  });

  it('gives the general solutions for chains and rings of 3 to 14 atoms [W]', () => {
    for (let n = 3; n <= 14; n++) {
      near(xs(run(carbon(n), chain(n))), Array.from({ length: n }, (_, k) => 2 * Math.cos(((k + 1) * Math.PI) / (n + 1))), 9);
      near(xs(run(carbon(n), ring(n))), Array.from({ length: n }, (_, k) => 2 * Math.cos((2 * Math.PI * k) / n)).sort((a, b) => b - a), 9);
    }
  });

  it('gives butadiene its coefficients [W] and its delocalization energy, 0.472β [X]', () => {
    const r = run(carbon(4), chain(4));
    near(r.orbitals[0].c, [0.372, 0.602, 0.602, 0.372]);
    near(r.orbitals[1].c, [0.602, 0.372, -0.372, -0.602]);
    expect(r.energy).toBeCloseTo(4.472, 3);
    expect(r.delocalization).toBeCloseTo(0.472, 3);
    expect([r.homo, r.lumo, r.somo]).toEqual([[1], [2], []]);
  });

  it('gives benzene a delocalization energy of 2β [W]', () => {
    const r = run(carbon(6), ring(6));
    expect(r.energy).toBeCloseTo(8, 9);
    expect(r.delocalization).toBeCloseTo(2, 9);
  });

  it('gives the cyanine of the SHMO manual, with Streitwieser\'s values [M]', () => {
    const h = hOf('N2', 'streitwieser').value, k = kOf('N2', 'C', 'streitwieser').value;
    expect([h, k]).toEqual([1.5, 0.8]);
    const atoms: HuckelAtom[] = [{ h, electrons: 2 }, ...carbon(4), { h: 0, electrons: 0, charge: 1 }, { h, electrons: 2 }];
    const r = run(atoms, [{ a: 0, b: 1, k }, ...[1, 2, 3, 4].map((i) => ({ a: i, b: i + 1, k: 1 })), { a: 5, b: 6, k }]);
    expect(r.electrons).toBe(8);
    expect(r.energy).toBeCloseTo(12.278, 2);
    near(xs(r), [2.060, 1.947, 1.450, 0.682, -0.242, -1.129, -1.768]);
    near(r.orbitals[3].c, [0.342, -0.349, -0.511, 0, 0.511, 0.349, -0.342]);
    expect(r.orbitals[3].c[3]).toBe(0);
    near(r.population, [1.819, 0.702, 1.090, 0.777, 1.090, 0.702, 1.819]);
    near(r.order, [0.471, 0.708, 0.620, 0.620, 0.708, 0.471]);
    // (the manual spreads the ion's charge; here it sits on the atom it is drawn on, and the sum is the same)
    expect(r.charge.reduce((t, q) => t + q, 0)).toBeCloseTo(1, 9);
  });

  it('gives indigo as printed, with Van-Catledge\'s values [I]', () => {
    const kinds = ['C', 'C', 'N2', 'N2', 'C', 'C', 'O1', 'O1', ...Array(12).fill('C')] as ('C' | 'N2' | 'O1')[];
    const bonds = [[1, 2], [1, 3], [2, 4], [1, 5], [2, 6], [5, 7], [6, 8], [3, 9], [4, 10], [9, 11], [10, 12], [11, 5], [6, 12], [9, 13], [10, 14], [13, 15], [14, 16], [15, 17], [16, 18], [17, 19], [18, 20], [19, 11], [12, 20]];
    const r = run(kinds.map((t) => ({ h: hOf(t).value, electrons: t === 'N2' ? 2 : 1 })), bonds.map(([a, b]) => ({ a: a - 1, b: b - 1, k: kOf(kinds[a - 1], kinds[b - 1]).value })));
    expect(r.electrons).toBe(22);
    expect(r.energy).toBeCloseTo(33.308, 2);
    near(xs(r).slice(0, 16), [2.753, 2.515, 1.859, 1.793, 1.790, 1.706, 1.000, 0.995, 0.993, 0.772, 0.477, -0.068, -0.744, -1.000, -1.120, -1.201], 2);
    expect([r.homo, r.lumo]).toEqual([[10], [11]]);
    near(r.population.slice(0, 12), [0.924, 0.924, 1.743, 1.743, 0.789, 0.789, 1.538, 1.538, 0.932, 0.932, 1.074, 1.074], 2);
    near(r.charge.slice(2, 8), [0.257, 0.257, 0.211, 0.211, -0.538, -0.538], 2);
    near(r.order.slice(0, 10), [0.669, 0.399, 0.399, 0.424, 0.424, 0.675, 0.675, 0.367, 0.367, 0.565], 2);
  });
});

describe('parameters', () => {
  it('are Van-Catledge\'s, either way round [M]', () => {
    expect(['C', 'B', 'N1', 'N2', 'O1', 'O2', 'F', 'Si', 'P1', 'P2', 'S1', 'S2', 'Cl'].map((t) => hOf(t as 'C').value)).toEqual([0, -0.45, 0.51, 1.37, 0.97, 2.09, 2.71, 0, 0.19, 0.75, 0.46, 1.11, 1.48]);
    for (const [s, t, k] of [['C', 'N1', 1.02], ['C', 'N2', 0.89], ['C', 'O1', 1.06], ['C', 'O2', 0.66], ['N1', 'O1', 1.14], ['O2', 'N1', 0.8], ['S2', 'C', 0.69], ['Cl', 'P2', 0.55], ['Cl', 'Cl', 0.68], ['F', 'B', 0.26]] as const) {
      expect(kOf(s, t)).toEqual({ value: k, borrowed: false });
      expect(kOf(t, s)).toEqual({ value: k, borrowed: false });
    }
  });

  it('say when a set has no value of its own', () => {
    expect(hOf('Br')).toEqual({ value: 1.5, borrowed: true });
    expect(hOf('Br', 'streitwieser')).toEqual({ value: 1.5, borrowed: false });
    expect(kOf('N1', 'O1', 'streitwieser')).toEqual({ value: 1.14, borrowed: true });
    expect(hOf('Si', 'streitwieser').borrowed).toBe(true);
  });
});

describe('orbitals of equal energy', () => {
  const s = Math.sqrt;
  it('are the textbook pair for benzene and trimethylenemethane, with exact zeros', () => {
    // F. A. Cotton, Chemical Applications of Group Theory, 3rd ed., Wiley, 1990, chapter 7: benzene's E1g pair
    const b = run(carbon(6), ring(6)).orbitals;
    near(b[1].c, [2, 1, -1, -2, -1, 1].map((v) => v / s(12)), 9);
    near(b[2].c, [0, 1, 1, 0, -1, -1].map((v) => v / 2), 9);
    expect([b[2].c[0], b[2].c[3]]).toEqual([0, 0]);
    expect(b.map((o) => o.nodes)).toEqual([0, 1, 1, 2, 2, 3]);
    expect(b[1].set).toEqual([1, 2]);
    const t = run(carbon(4), [1, 2, 3].map((i) => ({ a: 0, b: i, k: 1 }))).orbitals;
    near(t[1].c, [0, 2, -1, -1].map((v) => v / s(6)), 9);
    near(t[2].c, [0, 0, 1, -1].map((v) => v / s(2)), 9);
    expect(t[1].nodes).toBe(null);
  });

  it('fill by Hund\'s rule, and leave charges that do not depend on the pair chosen', () => {
    const c4 = run(carbon(4), ring(4));
    expect(c4.orbitals.map((o) => o.occupancy)).toEqual([2, 1, 1, 0]);
    expect(c4.somo).toEqual([1, 2]);
    expect([c4.homo, c4.lumo]).toEqual([[0], [3]]);
    const cation = run(carbon(6), ring(6), 5);
    expect(cation.orbitals.map((o) => o.occupancy)).toEqual([2, 2, 1, 0, 0, 0]);
    near(cation.population, Array(6).fill(5 / 6), 9);
    expect(cation.delocalization).toBe(null);
  });

  it('come out alike however the atoms are numbered', () => {
    const order = [3, 0, 5, 1, 4, 2], back = order.map((_, i) => order.indexOf(i));
    const a = run(carbon(6), ring(6)), b = run(carbon(6), ring(6).map((x) => ({ ...x, a: order[x.a], b: order[x.b] })));
    const sizes = (r: typeof a, at: (i: number) => number) => r.orbitals.map((o) => o.c.map((_, i) => Math.abs(o.c[at(i)]).toFixed(6)).sort().join());
    expect(sizes(b, (i) => back[i])).toEqual(sizes(a, (i) => i));
  });
});

it('allyl: a node on the middle atom, and the cation\'s charge at the ends', () => {
  // [W] general solution for a chain of three: ±√2 and 0
  const r = run(carbon(3, { 2: 0 }).map((a, i) => (i === 2 ? { ...a, charge: 1 } : a)), chain(3));
  near(xs(r), [Math.SQRT2, 0, -Math.SQRT2], 9);
  expect(r.orbitals[1].c[1]).toBe(0);
  expect(r.orbitals[1].nodes).toBe(1);
  near(r.population, [0.5, 1, 0.5], 9);
  near(r.charge, [0.5, 0, 0.5], 9);
});

it('refuses what it cannot work on and keeps to a sane number of electrons', () => {
  expect(huckel([], [])).toBe(null);
  expect(huckel(carbon(MAX_PI_ATOMS + 1), [])).toBe(null);
  expect(huckel([{ h: NaN, electrons: 1 }], [])).toBe(null);
  expect(huckel(carbon(2), [{ a: 0, b: 5, k: 1 }])).toBe(null);
  expect(huckel(carbon(2), [{ a: 0, b: 1, k: Infinity }])).toBe(null);
  expect(run(carbon(2), chain(2), 99).electrons).toBe(4);
  expect(run(carbon(2), chain(2), -3).electrons).toBe(0);
  expect(run(carbon(2), chain(2), NaN).electrons).toBe(2);
});

it('writes an energy as α + xβ', () => {
  expect([energyText(1.618), energyText(-0.618), energyText(0), energyText(-0.001)]).toEqual(['α + 1.62β', 'α − 0.62β', 'α', 'α']);
});
