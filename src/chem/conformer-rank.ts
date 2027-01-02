// Ranking conformers without the 3-D library: the conformer search's settings, Boltzmann
// populations and the fitted RMSD that tells two conformers apart. Kept apart from
// model3d-build.ts (which loads OpenChemLib) so the window and the 3-D engine's code can use them cheaply.

import type { Conformer } from './model3d-build';
import { det3, type V3 } from './crystal';
import { cross3 } from './perspective';

/** Conformer Search settings. */
export interface SearchOptions {
  /** How many starting conformers to relax (more finds more, slower). */
  starts: number;
  /** Conformers more than this far above the lowest (kcal/mol) are dropped. */
  window: number;
  /** Two conformers closer than this (heavy-atom RMSD after fitting, Å) with nearly the same energy are one. */
  rmsd: number;
  /** Called now and then with how many have been relaxed. */
  progress?: (done: number, total: number) => void;
}

export const DEFAULT_SEARCH: SearchOptions = { starts: 200, window: 10, rmsd: 0.5 };

/**
 * A model's method when none of its shapes could be relaxed (MMFF94s+ has no parameters for boron,
 * selenium, lithium and most metals): the conformer generator's own geometries, with no energies.
 */
export const NOT_RELAXED = 'OpenChemLib torsion library, not relaxed';

/** kcal/mol per kelvin (the gas constant), for Boltzmann populations. */
const R_KCAL = 0.0019872043;

/**
 * The conformers whose energies can be used. The force field sometimes gives NaN or Infinity
 * (OpenChemLib's MMFF94s+ does for some nitriles, alkynes, azides, allenes and isocyanides); such a
 * conformer is dropped when any other has a real energy, or else every energy is treated as missing.
 */
export function finiteEnergies(cs: Conformer[]): Conformer[] {
  const ok = (c: Conformer) => c.energy !== null && Number.isFinite(c.energy);
  if (cs.every(ok)) return cs;
  if (cs.some(ok)) return cs.filter(ok);
  return cs.map((c) => (c.energy === null ? c : { ...c, energy: null }));
}

/** Each conformer's Boltzmann population at `T` kelvin, from its energy (none when energies are missing). */
export function withPopulations(cs: Conformer[], T = 298.15): Conformer[] {
  cs = finiteEnergies(cs);
  if (!cs.length || cs.some((c) => c.energy === null)) return cs;
  const e0 = Math.min(...cs.map((c) => c.energy!));
  // a conformer found more than once in equivalent forms (degeneracy) counts that many times
  const w = cs.map((c) => (c.degeneracy ?? 1) * Math.exp(-(c.energy! - e0) / (R_KCAL * T)));
  const sum = w.reduce((a, b) => a + b, 0);
  return cs.map((c, i) => ({ ...c, population: w[i] / sum }));
}

/**
 * RMSD between two conformers over the atoms `idx`, after moving and turning one onto the other
 * (Kabsch's fit, by the quaternion method: the largest eigenvector of Horn's 4×4 matrix, found by
 * power iteration on a shifted matrix).
 */
export function fittedRmsd(p: number[], q: number[], idx: number[]): number {
  const n = idx.length;
  if (!n) return 0;
  const cp = [0, 0, 0], cq = [0, 0, 0];
  for (const i of idx) for (let k = 0; k < 3; k++) { cp[k] += p[3 * i + k] / n; cq[k] += q[3 * i + k] / n; }
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let gp = 0, gq = 0;
  for (const i of idx) {
    const a = [p[3 * i] - cp[0], p[3 * i + 1] - cp[1], p[3 * i + 2] - cp[2]], b = [q[3 * i] - cq[0], q[3 * i + 1] - cq[1], q[3 * i + 2] - cq[2]];
    for (let r = 0; r < 3; r++) { gp += a[r] * a[r]; gq += b[r] * b[r]; for (let c = 0; c < 3; c++) S[r][c] += a[r] * b[c]; }
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  // the largest eigenvalue: shift so every eigenvalue is positive, then power iteration
  const shift = gp + gq;
  let v = [1, 0.1, 0.01, 0.001];
  for (let it = 0; it < 2000; it++) {
    const w = [0, 1, 2, 3].map((r) => N[r].reduce((s, x, c) => s + x * v[c], 0) + shift * v[r]);
    const len = Math.hypot(...w);
    if (!len) break;
    const next = w.map((x) => x / len);
    const done = next.every((x, k) => Math.abs(x - v[k]) < 1e-12);
    v = next;
    if (done) break;
  }
  // the eigenvalue, as the Rayleigh quotient (accurate even when the vector has not quite settled)
  const lambda = [0, 1, 2, 3].reduce((t, r) => t + v[r] * N[r].reduce((s, x, c) => s + x * v[c], 0), 0);
  const msd = Math.max(0, (gp + gq - 2 * lambda) / n);
  return Math.sqrt(msd);
}

/** What telling equivalent atoms apart needs of a molecule: its atoms and, when known, its bonds. */
interface Graph {
  atoms: { z: number; charge?: number; mass?: number }[];
  bonds?: { a: number; b: number; order: number; aromatic?: boolean }[];
  /** Single bonds drawn as a chiral axis (a hindered biaryl's): the two atoms of each. */
  axes?: [number, number][];
}

/** Each atom's bonds, by kind, and its charge: the ends of a nitro group or a carboxylate are alike in both. */
function bondKinds({ atoms, bonds = [] }: Graph): { nb: { to: number; kind: string }[][]; charge: number[] } {
  const nb: { to: number; kind: string }[][] = atoms.map(() => []);
  for (const b of bonds) {
    const kind = b.aromatic ? 'a' : String(b.order);
    nb[b.a]?.push({ to: b.b, kind }); nb[b.b]?.push({ to: b.a, kind });
  }
  // (the oxygens of a nitro group, a carboxylate or a sulfonate are alike, though drawn as O⁻ and =O)
  const charge = atoms.map((a) => a.charge ?? 0);
  nb.forEach((ns, i) => {
    const ends = ns.filter((n) => (atoms[n.to].z === 8 || atoms[n.to].z === 16) && nb[n.to].length === 1 && (charge[n.to] === -1 || n.kind === '2'));
    if (!ends.some((n) => charge[n.to] === -1) || !ends.some((n) => n.kind === '2')) return;
    for (const n of ends) { n.kind = 'r'; charge[n.to] = 0; for (const back of nb[n.to]) if (back.to === i) back.kind = 'r'; }
  });
  return { nb, charge };
}

/** Each atom's class: atoms with the same element, charge, isotope and surroundings (taken all the way out along the bonds) share one. */
function atomClasses(mol: Graph): number[] {
  const { atoms } = mol, { nb, charge } = bondKinds(mol);
  const number = (keys: string[]): number[] => { const m = new Map<string, number>(); return keys.map((k) => m.get(k) ?? (m.set(k, m.size), m.size - 1)); };
  let cls = number(atoms.map((a, i) => `${a.z}|${charge[i]}|${a.mass ?? 0}`)), count = new Set(cls).size;
  for (let round = 0; round < atoms.length; round++) {
    const next = number(cls.map((c, i) => `${c}:${nb[i].map((n) => `${n.kind}${cls[n.to]}`).sort().join(',')}`));
    const n = new Set(next).size;
    cls = next;
    if (n === count) break;
    count = n;
  }
  return cls;
}

/** How far apart (Å, heavy atoms after fitting) two copies of one conformer can lie. */
const SAME = 0.3;

/**
 * How conformer `q` is conformer `p` with equivalent atoms swapped, as its mirror image, or both: `perm[i]` is the
 * atom of `p` that stands where q's atom i does (heavy atoms; hydrogens go with the atom they are on). Null when it is
 * another shape. The atoms are matched class by class so that every distance between them agrees, which holds for a
 * mirror image too; the fit then says which of the two it is.
 */
export function equivalentForm(mol: Graph, p: number[], q: number[]): SymmetryOp | null {
  const heavy = mol.atoms.map((x, i) => (x.z === 1 ? -1 : i)).filter((i) => i >= 0);
  const cls = atomClasses(mol);
  const dist = (x: number[], a: number, b: number) => Math.hypot(x[3 * a] - x[3 * b], x[3 * a + 1] - x[3 * b + 1], x[3 * a + 2] - x[3 * b + 2]);
  const perm: number[] = mol.atoms.map(() => -1), used = new Set<number>();
  let steps = 0, found: SymmetryOp | null = null;
  const place = (k: number): boolean => {
    if (k === heavy.length) {
      const put: number[] = [...q];
      heavy.forEach((i) => { for (let c = 0; c < 3; c++) put[3 * i + c] = p[3 * perm[i] + c]; });
      const plain = fittedRmsd(put, q, heavy), turned = fittedRmsd(mirrored(put), q, heavy);
      if (Math.min(plain, turned) >= SAME) return false;
      found = { perm: [...perm], mirror: turned < plain };
      return true;
    }
    const i = heavy[k];
    for (const j of heavy) {
      if (used.has(j) || cls[j] !== cls[i]) continue;
      if (++steps > 20000) return true; // (a very symmetrical molecule: given up, the two are listed apart)
      if (!heavy.slice(0, k).every((h) => Math.abs(dist(q, i, h) - dist(p, j, perm[h])) < SAME)) continue;
      perm[i] = j; used.add(j);
      if (place(k + 1)) return true;
      used.delete(j); perm[i] = -1;
    }
    return false;
  };
  place(0);
  return found;
}

const mirrored = (xyz: number[]): number[] => xyz.map((v, i) => (i % 3 === 2 ? -v : v));

/** One way a molecule's atoms can be told off again without breaking a bond: heavy atom i stands where atom perm[i] stood, in the mirror image when `mirror`. */
export interface SymmetryOp { perm: number[]; mirror: boolean }

/** The drawn chiral axes with one heavy neighbor beyond each end: [p, i, j, q] for the axis i–j. */
function axisEnds({ atoms, bonds = [], axes = [] }: Graph): [number, number, number, number][] {
  const beside = (i: number, not: number) => bonds.map((b) => (b.a === i ? b.b : b.b === i ? b.a : -1)).find((n) => n >= 0 && n !== not && atoms[n].z !== 1);
  return axes.flatMap(([i, j]) => { const p = beside(i, j), q = beside(j, i); return p === undefined || q === undefined ? [] : [[p, i, j, q] as [number, number, number, number]]; });
}

/** Whether two shapes of a molecule have the same hand at every drawn chiral axis. */
function sameAxes(mol: Graph, x: number[], y: number[]): boolean {
  const hand = (xyz: number[], [p, i, j, q]: number[]) => {
    const v = (a: number, b: number) => [0, 1, 2].map((k) => xyz[3 * a + k] - xyz[3 * b + k]) as V3;
    return det3([v(p, i), v(j, i), v(q, j)]);
  };
  return axisEnds(mol).every((a) => hand(x, a) * hand(y, a) >= 0);
}

/** More ways than this and a molecule's forms are not all worked out (the ones found are counted instead). */
const MAX_OPS = 200;

/** Each atom's neighbors, and its heavy ones. */
function neighborLists({ atoms, bonds = [] }: Graph): { all: number[][]; nb: number[][] } {
  const all: number[][] = atoms.map(() => []);
  for (const b of bonds) { all[b.a].push(b.b); all[b.b].push(b.a); }
  return { all, nb: all.map((ns) => ns.filter((i) => atoms[i].z !== 1)) };
}

/** Every way the heavy atoms can change places without breaking a bond, each atom i to where atom [i] stood; a lone ion or a water stays. Null when there are too many. */
export function renumberings(mol: Graph): number[][] | null {
  const { atoms } = mol, cls = atomClasses(mol), { nb } = neighborLists(mol);
  const isHeavy = (i: number) => atoms[i].z !== 1, alone = (i: number) => mol.bonds !== undefined && !nb[i].length;
  // the heavy atoms in an order that walks along the bonds, so a wrong start is found at once
  const order: number[] = [], seen = new Set<number>();
  atoms.forEach((_, i) => {
    if (!isHeavy(i) || alone(i) || seen.has(i)) return;
    seen.add(i); order.push(i);
    for (let k = order.length - 1; k < order.length; k++) for (const n of nb[order[k]]) if (!seen.has(n)) { seen.add(n); order.push(n); } // bounded: each atom joins the list once
  });
  // (a bond's kind goes with it: cyclooctatetraene turned by one atom puts its double bonds where its single ones are)
  const kinds = bondKinds(mol).nb, kind = (i: number, j: number) => kinds[i].find((n) => n.to === j)?.kind;
  const perm: number[] = atoms.map((_, i) => (isHeavy(i) && alone(i) ? i : -1)), used = new Set<number>(), perms: number[][] = [];
  let steps = 0, over = false;
  const place = (k: number): void => {
    if (over) return;
    if (k === order.length) { perms.push([...perm]); if (perms.length > 4000) over = true; return; }
    const i = order[k], done = nb[i].filter((n) => perm[n] >= 0);
    for (const j of done.length ? nb[perm[done[0]]] : order) {
      if (used.has(j) || cls[j] !== cls[i] || !done.every((n) => nb[j].includes(perm[n]) && kind(j, perm[n]) === kind(i, n))) continue;
      if (++steps > 200000) { over = true; return; }
      perm[i] = j; used.add(j);
      place(k + 1);
      used.delete(j); perm[i] = -1;
    }
  };
  place(0);
  return over ? null : perms;
}

/**
 * The test of a renumbering of shape `from`: whether it leaves every stereocentre as its atoms are numbered, every double bond's
 * sides and every chiral axis as they are in shape `xyz`. A ring atom with two equal arms is held like a stereocentre: its arms, once
 * numbered, can't change places by turning bonds.
 */
function keepsHands(mol: Graph, xyz: number[]): (op: SymmetryOp, from: number[]) => boolean {
  const { atoms, bonds = [] } = mol, { all, nb } = neighborLists(mol);
  let now = xyz;
  const at = (i: number): V3 => [now[3 * i], now[3 * i + 1], now[3 * i + 2]];
  const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  // the hand of three neighbours round a centre, and which side of a double bond (or, across an allene, which hand) two groups are
  const hand = (c: number, n: number[]) => { const [p, q, r] = n.map((x) => sub(at(x), at(c))); return det3([p, q, r]); };
  const centres = atoms.map((_, i) => i).filter((i) => atoms[i].z !== 1 && nb[i].length >= 3 && nb[i].length <= 4
    && (all[i].length === 4 || [15, 16, 33, 34].includes(atoms[i].z)) && Math.abs(hand(i, nb[i].slice(0, 3))) > 0.5);
  const doubles: [number, number, number, number][] = [], allenes: [number, number, number, number][] = [];
  const isDouble = (i: number, j: number) => bonds.some((b) => !b.aromatic && b.order === 2 && ((b.a === i && b.b === j) || (b.a === j && b.b === i)));
  for (const b of bonds) {
    if (b.aromatic || b.order !== 2) continue;
    const p = nb[b.a].find((n) => n !== b.b && !isDouble(n, b.a)), q = nb[b.b].find((n) => n !== b.a && !isDouble(n, b.b));
    if (p !== undefined && q !== undefined) doubles.push([p, b.a, b.b, q]);
  }
  atoms.forEach((_, c) => {
    const ends = nb[c].filter((n) => isDouble(n, c));
    if (ends.length !== 2) return;
    const p = nb[ends[0]].find((n) => n !== c), q = nb[ends[1]].find((n) => n !== c);
    if (p !== undefined && q !== undefined) allenes.push([p, ends[0], ends[1], q]);
  });
  // (a biaryl drawn as one hand of its axis is held like an allene: its mirror image is the other atropisomer, no conformer of it)
  allenes.push(...axisEnds(mol));
  const side = ([p, i, j, q]: number[]) => { const u = sub(at(j), at(i)), v = sub(at(p), at(i)), w = sub(at(q), at(j)); return dot(u, u) * dot(v, w) - dot(u, w) * dot(v, u); };
  const turn = ([p, i, j, q]: number[]) => det3([sub(at(p), at(i)), sub(at(j), at(i)), sub(at(q), at(j))]);
  // (as they are in `xyz`)
  const hands = centres.map((c) => hand(c, nb[c].slice(0, 3))), sides = doubles.map(side), turns = allenes.map(turn);
  return ({ perm, mirror }, from) => {
    now = from;
    const to = (x: number[]) => x.map((i) => perm[i]), s = mirror ? -1 : 1;
    return doubles.every((d, k) => side(to(d)) * sides[k] > 0) && centres.every((c, k) => s * hand(perm[c], to(nb[c].slice(0, 3))) * hands[k] > 0)
      && allenes.every((a, k) => s * turn(to(a)) * turns[k] > 0);
  };
}

/**
 * Every way equivalent atoms can change places (with or without a mirror) by turning bonds alone (keepsHands): the ortho
 * carbons of a phenyl change places, the methyls of an isopropyl only in the mirror image. Null when there are too many. It is
 * the same list for all of a molecule's conformers that are numbered alike (numberedLike).
 */
export function symmetryOps(mol: Graph, xyz: number[], perms = renumberings(mol)): SymmetryOp[] | null {
  if (!perms) return null;
  const keeps = keepsHands(mol, xyz), ops: SymmetryOp[] = [];
  for (const perm of perms) for (const mirror of [false, true]) {
    if (keeps({ perm, mirror }, xyz)) ops.push({ perm, mirror });
    if (ops.length > MAX_OPS) return null;
  }
  return ops;
}

/**
 * Puts a shape in the numbering of shape `ref`: a search builds a ring with one group with its two equal arms numbered either way round, which
 * is the same shape, but only one of them can be compared atom by atom, or counted as a form, with the others. As it is where
 * no renumbering does it (the other stereoisomer).
 */
export function numberedLike(mol: Graph, ref: number[], perms: number[][] | null): (xyz: number[]) => number[] {
  const keeps = keepsHands(mol, ref), same = { perm: mol.atoms.map((_, i) => i), mirror: false };
  return (xyz) => {
    if (!perms || keeps(same, xyz)) return xyz;
    const perm = perms.find((p) => keeps({ perm: p, mirror: false }, xyz));
    return perm ? moved(mol, xyz, { perm, mirror: false }, true) : xyz;
  };
}

/**
 * `xyz` with its atoms changed about by `op`; each hydrogen goes along with its own atom, matched by isotope. A carbon
 * with H and D beside two other groups is a stereocentre: a mirror would change its hand, so its two hydrogens change
 * places back (they weigh the same in the force field, so the energy stays). Not where the shape is only numbered another way (`renumbered`), which changes no hand.
 */
function moved(mol: Graph, xyz: number[], op: SymmetryOp, renumbered = false): number[] {
  const from = op.mirror ? mirrored(xyz) : xyz, next = [...from];
  const at = (i: number, j: number) => { for (let k = 0; k < 3; k++) next[3 * i + k] = from[3 * j + k]; };
  const hs: number[][] = mol.atoms.map(() => []);
  for (const b of mol.bonds ?? []) {
    if (mol.atoms[b.a].z === 1) hs[b.b].push(b.a); else if (mol.atoms[b.b].z === 1) hs[b.a].push(b.b);
  }
  const mass = (h: number) => mol.atoms[h].mass ?? 0;
  for (const l of hs) l.sort((p, q) => mass(p) - mass(q) || p - q);
  op.perm.forEach((j, i) => { if (j >= 0) { at(i, j); hs[i].forEach((h, n) => { if (hs[j][n] !== undefined) at(h, hs[j][n]); }); } });
  if (renumbered) return next;
  const heavy: number[][] = mol.atoms.map(() => []);
  for (const b of mol.bonds ?? []) if (mol.atoms[b.a].z !== 1 && mol.atoms[b.b].z !== 1) { heavy[b.a].push(b.b); heavy[b.b].push(b.a); }
  const hand = (x: number[], c: number, n: number[]) => det3(n.map((a) => [0, 1, 2].map((k) => x[3 * a + k] - x[3 * c + k])) as [V3, V3, V3]);
  hs.forEach(([h, d, more], c) => {
    if (d === undefined || more !== undefined || mass(h) === mass(d) || heavy[c].length !== 2) return;
    if (hand(next, c, [...heavy[c], h]) * hand(xyz, c, [...heavy[c], h]) > 0) return;
    for (let k = 0; k < 3; k++) [next[3 * h + k], next[3 * d + k]] = [next[3 * d + k], next[3 * h + k]];
  });
  return next;
}

/** The heavy atoms of each molecule, by the bonds: a salt's ions, or a solvent drawn beside a compound, are apart. */
export function heavyByMolecule(mol: Graph): number[][] {
  const at = mol.atoms.map((_, i) => i), root = (i: number): number => { while (at[i] !== i) i = at[i]; return i; };
  for (const b of mol.bonds ?? []) at[root(b.a)] = root(b.b);
  const out = new Map<number, number[]>();
  mol.atoms.forEach((x, i) => { if (x.z !== 1) { const k = mol.bonds ? root(i) : 0; out.set(k, [...(out.get(k) ?? []), i]); } });
  return [...out.values()];
}

/** fittedRmsd of the molecule that fits worst, each fitted by itself: how a second one happens to lie beside the first makes no other form of it. */
export const worstRmsd = (p: number[], q: number[], molecules: number[][]): number => molecules.reduce((worst, m) => Math.max(worst, fittedRmsd(p, q, m)), 0);

/** Two shapes of one conformer have every bond turned alike to this many degrees. A ring's twist-chairs with its group on neighboring places lie within 0.5 Å of each other, but differ by far more. */
const TURNED = 40;
/**
 * The test of whether two shapes numbered alike are one: each molecule's heavy atoms fit within `limit` Å, and every bond is turned about the same
 * way. Bonds in line with a neighbor (an alkyne's) turn nothing.
 */
export function sameShape(mol: Graph, molecules: number[][], limit: number): (p: number[], q: number[]) => boolean {
  const { nb } = neighborLists(mol), turns: [number, number, number, number][] = [];
  for (const { a, b } of mol.bonds ?? []) for (const x of nb[a]) for (const y of nb[b]) if (x !== b && y !== a && x !== y && mol.atoms[a].z !== 1 && mol.atoms[b].z !== 1) turns.push([x, a, b, y]);
  const angle = (xyz: number[], t: number[]): number | null => {
    const [u, v, w] = [0, 1, 2].map((k) => [0, 1, 2].map((c) => xyz[3 * t[k + 1] + c] - xyz[3 * t[k] + c]) as V3);
    const m = cross3(u, v), n = cross3(v, w), len = Math.hypot(...v);
    if (Math.hypot(...m) < 0.3 * Math.hypot(...u) * len || Math.hypot(...n) < 0.3 * Math.hypot(...w) * len) return null;
    return (Math.atan2(len * (u[0] * n[0] + u[1] * n[1] + u[2] * n[2]), m[0] * n[0] + m[1] * n[1] + m[2] * n[2]) * 180) / Math.PI;
  };
  return (p, q) => worstRmsd(p, q, molecules) < limit && turns.every((t) => {
    const x = angle(p, t), y = angle(q, t);
    return x === null || y === null || Math.abs(((x - y + 540) % 360) - 180) < TURNED;
  });
}

/** Every different equivalent form of conformer `xyz` under `ops` (symmetryOps), its own first: a form an op leaves as it was (gauche butane turned end for end) counts once. */
export function allForms(mol: Graph, xyz: number[], ops: SymmetryOp[]): number[][] {
  // (a ring's twist-chair can lie within SAME of its mirror image, with its bonds turned the other way: another form of it)
  const same = sameShape(mol, heavyByMolecule(mol), SAME);
  const plain = (op: SymmetryOp) => !op.mirror && op.perm.every((j, i) => j < 0 || j === i);
  const key = (perm: number[], mirror: boolean) => `${mirror ? '-' : '+'}${perm.join(',')}`;
  const keeps = ops.filter((op) => plain(op) || same(moved(mol, xyz, op), xyz));
  const out = [xyz], had = new Set<string>();
  const add = (g: SymmetryOp) => { for (const h of keeps) had.add(key(g.perm.map((j) => (j < 0 ? -1 : h.perm[j])), h.mirror !== g.mirror)); };
  const own = ops.find(plain);
  if (own) add(own);
  for (const g of ops) {
    if (had.has(key(g.perm, g.mirror))) continue;
    add(g);
    out.push(moved(mol, xyz, g));
  }
  return out;
}

/**
 * A conformer's equivalent forms (Conformer.forms) after its shape was optimized again to `xyz`: each
 * is the new shape with the same atoms swapped, or mirrored, as it was of the old one.
 */
export function formsMoved(mol: Graph, c: Conformer, xyz: number[]): number[][] {
  const out = [xyz];
  for (const f of c.forms ?? []) {
    const how = equivalentForm(mol, c.xyz, f);
    if (!how || (!how.mirror && how.perm.every((j, i) => j < 0 || j === i))) continue;
    out.push(moved(mol, xyz, how));
  }
  return out;
}

/** The conformers with each equivalent form found (Conformer.forms) listed by itself: they share the conformer's population equally. */
export function everyForm<C extends Conformer>(cs: C[]): C[] {
  return cs.flatMap((c) => {
    const { forms, ...rest } = c;
    if (!forms || forms.length < 2) return [c];
    const n = forms.length;
    return forms.map((xyz) => ({
      ...rest, xyz,
      ...(c.population !== undefined ? { population: c.population / n } : {}),
      ...(c.degeneracy !== undefined ? { degeneracy: c.degeneracy / n } : {}),
    }) as unknown as C);
  });
}

/**
 * Conformers added to a search's (rotamers about one bond it may have missed): those already
 * found (energy within 0.1 kcal/mol and heavy atoms within 0.3 Å of it or of one of its equivalent
 * forms) are left out, a mirror image of one or the same with equivalent atoms swapped is one more
 * of its forms (counted once in its degeneracy), the rest are kept within `window` kcal/mol of the
 * lowest, and the shares worked out again. A shape with the other hand of a drawn chiral axis (`axes`) is
 * the other atropisomer, no conformer of the molecule drawn, and is left out.
 */
export function mergeConformers(atoms: Graph['atoms'], found: Conformer[], extra: { xyz: number[]; energy: number }[], window = 8, bonds?: Graph['bonds'], axes?: Graph['axes']): Conformer[] {
  // (molecule by molecule: where a lone ion was put makes no other shape)
  const each = heavyByMolecule({ atoms, bonds }), same = sameShape({ atoms, bonds }, each, SAME);
  // each found conformer keeps how many equivalent forms it was found in (its degeneracy); its share is worked out again below
  const all: Conformer[] = finiteEnergies(found.map((c) => ({ ...c, population: undefined })));
  let ops: SymmetryOp[] | undefined;
  for (const r of extra) {
    if (!Number.isFinite(r.energy) || (found[0] && !sameAxes({ atoms, bonds, axes }, found[0].xyz, r.xyz))) continue;
    const close = all.filter((k) => k.energy !== null && Math.abs(k.energy - r.energy) < 0.1);
    if (close.some((k) => [k.xyz, ...(k.forms ?? [])].some((f) => same(f, r.xyz)))) continue;
    const twin = close.find((k) => equivalentForm({ atoms, bonds }, k.xyz, r.xyz));
    if (twin) {
      twin.forms = [...(twin.forms ?? [twin.xyz]), r.xyz];
      twin.degeneracy = Math.max(twin.degeneracy ?? 1, twin.forms.length);
      continue;
    }
    ops ??= bonds ? symmetryOps({ atoms, bonds, axes }, r.xyz) ?? [] : [];
    const forms = ops.length ? allForms({ atoms, bonds }, r.xyz, ops) : [r.xyz];
    all.push({ ...r, ...(forms.length > 1 ? { forms, degeneracy: forms.length } : {}) });
  }
  all.sort((p, q) => (p.energy ?? 0) - (q.energy ?? 0));
  const e0 = all[0]?.energy ?? 0;
  return withPopulations(all.filter((c) => (c.energy ?? 0) - e0 <= window));
}
