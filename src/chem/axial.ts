// Axial chirality: Ra/Sa (or P/M) for biaryls and other hindered single bonds, allenes and
// alkylidenecycloalkanes, by IUPAC 2013 P-93.5.1.1. The chemistry engine gives no labels for
// these, so they are worked out here from the molfile the drawing makes.
//
// How the drawing says which way round the molecule is: one end of the axis lies in the page and
// the other stands across it, its groups drawn with a wedge (toward you) or a hash (away). For a
// biaryl that is a wedge or hash from the ring atom next to the axis (either the ring bond to it
// or the bond to its substituent); for an allene, the bonds to the groups on one end.
//
// The rule: look along the axis. The two groups on the near end rank before the two on the far
// end, and each pair is ranked by the CIP rules. Going near 1 → near 2 → far 1 clockwise is Ra,
// anticlockwise Sa; looking from either end gives the same answer. Ra is the same as M and Sa
// the same as P (helicity from near 1 to far 1).
//
// The ranking here uses CIP rules 1a (atomic number, with duplicate atoms for multiple bonds and
// ring closures; aromatic rings with one averaged duplicate per atom, so a ring has no Kekulé
// "side") and 2 (mass number), exploring each group's hierarchical digraph sphere by sphere with
// its branches in rank order (IUPAC 2013 P-92.1.4; the order the bonds are listed in never
// matters). When those can't tell the two groups of an end apart, no label is given. Rules 3 to 5
// (double-bond geometry and stereo descriptors inside the groups) are not applied.

import { SYMBOLS, elementNumber, hasImplicitH, implicitHydrogens } from './elements';
import { mostCommonIsotope } from '../si/isotope-masses';
import { inRing, joinV3000, v2000Lines } from './engine-guard';

export type AxialLabel = 'Ra' | 'Sa';

/** `d`: how far toward the reader a molfile puts it (its z). */
export interface MAtom { z: number; x: number; y: number; d?: number; charge: number; iso: number; h: number }
interface Nb { to: number; order: number; bond: number }
export interface MBond { a: number; b: number; order: number; stereo: number }

export interface Mol { atoms: MAtom[]; bonds: MBond[]; nbrs: Nb[][] }

/**
 * The atoms and bonds of a V3000 molfile (BIOVIA CTfile Formats, V3000 atom and bond blocks): CHG=
 * and MASS= on atoms, and a bond's CFG= read as the V2000 stereo numbers (1 up, 3 down as 6, 2 either
 * as 4 on a single bond and 3 on a double). Atoms are numbered by their IDs, which needn't run
 * without gaps. Null when unreadable.
 */
function readV3000Mol(lines: string[]): { atoms: MAtom[]; bonds: MBond[] } | null {
  const body = joinV3000(lines).filter((l) => l.startsWith('M  V30 ')).map((l) => l.slice(7).trim());
  const a0 = body.indexOf('BEGIN ATOM'), a1 = body.indexOf('END ATOM');
  const b0 = body.indexOf('BEGIN BOND'), b1 = body.indexOf('END BOND');
  if (a0 < 0 || a1 < a0 || (b0 >= 0) !== (b1 > b0)) return null;
  const key = (w: string[], k: string) => { const f = w.find((t) => t.startsWith(`${k}=`)); return f ? parseInt(f.slice(k.length + 1), 10) || 0 : 0; };
  const ids = new Map<string, number>();
  const atoms: MAtom[] = [];
  for (const t of body.slice(a0 + 1, a1)) {
    const w = t.split(/\s+/);
    const sym = (w[1] ?? '').replace(/^"|"$/g, '');
    if (ids.has(w[0])) return null;
    ids.set(w[0], atoms.length);
    atoms.push({ z: sym === '*' || sym === 'R' || sym === 'A' ? 0 : elementNumber(sym) ?? 0, x: parseFloat(w[2]), y: parseFloat(w[3]), d: parseFloat(w[4]) || 0, charge: key(w, 'CHG'), iso: key(w, 'MASS') || (sym === 'D' ? 2 : sym === 'T' ? 3 : 0), h: 0 });
  }
  const bonds: MBond[] = [];
  for (const t of b0 >= 0 ? body.slice(b0 + 1, b1) : []) {
    const w = t.split(/\s+/);
    const a = ids.get(w[2]), b = ids.get(w[3]), order = parseInt(w[1], 10), cfg = key(w, 'CFG');
    if (a === undefined || b === undefined) return null;
    bonds.push({ a, b, order, stereo: cfg === 1 ? 1 : cfg === 3 ? 6 : cfg === 2 ? (order === 2 ? 3 : 4) : 0 });
  }
  return atoms.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y)) ? { atoms, bonds } : null;
}

/** Reads the atoms, bonds, charges and isotopes of a V2000 or V3000 molfile. */
export function readMol(molblock: string): Mol | null {
  const lines = molblock.split(/\r?\n/);
  if (lines[3]?.includes('V3000')) {
    const v3 = readV3000Mol(lines);
    return v3 ? finish(v3.atoms, v3.bonds) : null;
  }
  // (only the atom and bond lines the file has, however many its counts line claims)
  const table = v2000Lines(lines);
  if (!table) return null;
  // (a bond to an atom the file hasn't got, or fewer bond lines than the count says: unreadable,
  // rather than labels worked out from part of the structure)
  if (table.skipped || table.short) return null;
  const atoms: MAtom[] = [];
  for (const l of table.atoms) {
    const sym = l.slice(31, 34).trim();
    atoms.push({ z: sym === '*' || sym === 'R' || sym === 'A' ? 0 : elementNumber(sym) ?? 0, x: parseFloat(l.slice(0, 10)), y: parseFloat(l.slice(10, 20)), d: parseFloat(l.slice(20, 30)) || 0, charge: 0, iso: sym === 'D' ? 2 : sym === 'T' ? 3 : 0, h: 0 });
  }
  const bonds: MBond[] = [];
  for (const l of table.bonds) {
    bonds.push({ a: parseInt(l.slice(0, 3), 10) - 1, b: parseInt(l.slice(3, 6), 10) - 1, order: parseInt(l.slice(6, 9), 10), stereo: parseInt(l.slice(9, 12), 10) || 0 });
  }
  for (const l of lines.slice(4 + table.atoms.length + table.bonds.length)) {
    const m = /^M {2}(CHG|ISO)/.exec(l);
    if (!m) continue;
    const n = parseInt(l.slice(6, 9), 10);
    for (let k = 0; k < n; k++) {
      const i = parseInt(l.slice(9 + 8 * k, 13 + 8 * k), 10) - 1, v = parseInt(l.slice(13 + 8 * k, 17 + 8 * k), 10);
      if (!atoms[i]) continue;
      if (m[1] === 'CHG') atoms[i].charge = v; else atoms[i].iso = v;
    }
  }
  return finish(atoms, bonds);
}

const MAX_H = 8;

/**
 * Each atom's bonds, one for each neighbor: a damaged file can hold many copies of one bond, and every
 * search that follows bonds would follow each combination of copies.
 */
function neighbors(count: number, bonds: readonly MBond[]): Nb[][] {
  const nbrs: Nb[][] = Array.from({ length: count }, () => []);
  const seen = new Set<number>();
  bonds.forEach((b, i) => {
    const key = Math.min(b.a, b.b) * count + Math.max(b.a, b.b);
    if (seen.has(key)) return;
    seen.add(key);
    nbrs[b.a].push({ to: b.b, order: b.order, bond: i });
    nbrs[b.b].push({ to: b.a, order: b.order, bond: i });
  });
  return nbrs;
}

/** The molecule from its atoms and bonds: aromatic rings marked, neighbors listed and hydrogens counted. */
export function finish(atoms: MAtom[], bonds: MBond[]): Mol | null {
  if (bonds.some((b) => !atoms[b.a] || !atoms[b.b])) return null;
  markAromatic(atoms, bonds);
  const nbrs = neighbors(atoms.length, bonds);
  atoms.forEach((a, i) => {
    const sum = nbrs[i].reduce((s, n) => s + (n.order === 4 ? 1.5 : n.order), 0);
    // (no atom carries more hydrogens than this: a damaged file's charge of a billion gives as many)
    a.h = hasImplicitH(a.z) ? Math.min(MAX_H, implicitHydrogens(a.z, sum, a.charge)) : 0;
  });
  return { atoms, bonds, nbrs };
}

/** Bonds followed for each atom, at most, in looking for six-membered rings. */
const MAX_STEPS = 3000;

/**
 * Six-membered rings drawn with alternating bonds become aromatic (order 4), so ranking doesn't
 * depend on which Kekulé structure was drawn: each ring atom has its one double bond to another
 * ring atom (naphthalene, pyridine; not a quinone).
 */
function markAromatic(atoms: MAtom[], bonds: MBond[]): void {
  const nb = neighbors(atoms.length, bonds);
  const doubles = (i: number) => nb[i].filter((n) => bonds[n.bond].order === 2);
  const inSixRing = new Set<number>();
  const rings: number[][] = [];
  // six-membered rings: paths of five bonds back to the start
  // (no molecule has nearly as many such paths for its atoms: a damaged file that joins every atom to every other does)
  let steps = MAX_STEPS * atoms.length;
  const walk = (path: number[], bondPath: number[]) => {
    const last = path[path.length - 1];
    for (const n of nb[last]) {
      if (--steps < 0) return;
      if (bondPath.includes(n.bond)) continue;
      if (path.length === 6) { if (n.to === path[0]) rings.push([...bondPath, n.bond]); continue; }
      if (path.includes(n.to) || n.to < path[0]) continue;
      walk([...path, n.to], [...bondPath, n.bond]);
    }
  };
  for (let i = 0; i < atoms.length; i++) if (nb[i].length >= 2) walk([i], []);
  const ringAtoms = rings.map((r) => new Set(r.flatMap((bi) => [bonds[bi].a, bonds[bi].b])));
  // (atoms joined through rings of any size are one ring system: naphthalene's two rings, and
  // biphenylene's two benzene rings, fused through a four-membered ring. A double bond may run from
  // one ring of a system to another, but not out to a six-membered ring of another system, as in a
  // quinoid ring with two cyclohexylidene groups, which is no aromatic ring)
  const system = atoms.map((_, k) => k);
  const root = (a: number): number => { while (system[a] !== a) a = system[a] = system[system[a]]; return a; };
  const cyclic = inRing(atoms.length, bonds.map((b) => [b.a, b.b] as [number, number]));
  bonds.forEach((b, i) => { if (cyclic[i]) system[root(b.a)] = root(b.b); });
  ringAtoms.forEach((s) => s.forEach((a) => inSixRing.add(a)));
  rings.forEach((r, k) => {
    const ok = [...ringAtoms[k]].every((a) => {
      if (r.some((bi) => bonds[bi].order === 4 && (bonds[bi].a === a || bonds[bi].b === a))) return true;
      const d = doubles(a);
      return d.length === 1 && inSixRing.has(d[0].to) && root(d[0].to) === root(a) && r.every((bi) => bonds[bi].order !== 3);
    });
    if (ok) for (const bi of r) if (bonds[bi].order === 1 || bonds[bi].order === 2) bonds[bi].order = 4;
  });
}

// ------------------------------------------------------------------ ranking (CIP rules 1a and 2)

interface Node { z: number; mass: number; atom: number; from: number; path: number[]; dup: boolean }

/**
 * Standard atomic weights (IUPAC CIAAW, abridged to five figures) of elements met at stereo
 * centres and axes. Rule 2 ranks an atom given no mass number by its element's atomic weight, so a
 * lighter isotope (¹¹C, ¹H) ranks below the natural element and a heavier one (¹³C, ²H) above it
 * (Hanson, Musacchio, Mayfield, Vainio, Yerin and Redkin, J. Chem. Inf. Model. 2018, 58, 1755).
 */
const ATOMIC_WEIGHT: Record<number, number> = {
  1: 1.008, 3: 6.94, 5: 10.81, 6: 12.011, 7: 14.007, 8: 15.999, 9: 18.998, 11: 22.990, 12: 24.305,
  13: 26.982, 14: 28.085, 15: 30.974, 16: 32.06, 17: 35.45, 19: 39.098, 32: 72.630, 33: 74.922,
  34: 78.971, 35: 79.904, 50: 118.71, 51: 121.76, 52: 127.60, 53: 126.90,
};

/**
 * An atom's mass for rule 2: its mass number when given, otherwise its element's atomic weight
 * (for an element not in the list, the mass number of its most common isotope, which then only
 * tells it from a heavier or lighter isotope of the same element).
 */
function massOf(z: number, iso: number): number {
  if (iso) return iso;
  return ATOMIC_WEIGHT[z] ?? mostCommonIsotope(SYMBOLS[z] ?? '')?.[0] ?? 0;
}
const H_MASS = ATOMIC_WEIGHT[1];

/** Nodes looked at in one sphere at most; past this the groups count as the same. */
const MAX_SPHERE = 4000;

function children(m: Mol, n: Node): Node[] {
  if (n.dup || n.atom < 0) return [];
  const out: Node[] = [];
  // (a duplicate atom ranks by its element's atomic weight, as an atom given no mass number does)
  const dupOf = (atom: number): Node => ({ z: m.atoms[atom].z, mass: massOf(m.atoms[atom].z, 0), atom, from: n.atom, path: n.path, dup: true });
  let aromZ = 0, aromN = 0, aromMass = 0;
  for (const nb of m.nbrs[n.atom]) {
    if (nb.order === 4) { aromZ += m.atoms[nb.to].z; aromMass += massOf(m.atoms[nb.to].z, 0); aromN++; }
    const extra = nb.order === 2 ? 1 : nb.order === 3 ? 2 : 0;
    if (nb.to === n.from) {
      for (let k = 0; k < extra; k++) out.push(dupOf(nb.to));
      continue;
    }
    if (n.path.includes(nb.to)) out.push(dupOf(nb.to));
    else out.push({ z: m.atoms[nb.to].z, mass: massOf(m.atoms[nb.to].z, m.atoms[nb.to].iso), atom: nb.to, from: n.atom, path: [...n.path, nb.to], dup: false });
    for (let k = 0; k < extra; k++) out.push(dupOf(nb.to));
  }
  // an aromatic atom with a double bond in every Kekulé structure: one duplicate, its atomic number averaged
  const a = m.atoms[n.atom];
  if (aromN >= 2 && (a.z === 6 || a.z === 5 || ((a.z === 7 || a.z === 15) && !a.h && a.charge >= 0))) {
    out.push({ z: aromZ / aromN, mass: aromMass / aromN, atom: -1, from: n.atom, path: n.path, dup: true });
  }
  for (let k = 0; k < m.atoms[n.atom].h; k++) out.push({ z: 1, mass: H_MASS, atom: -1, from: n.atom, path: n.path, dup: true });
  return out;
}

const keyOf = (n: Node | undefined, rule: 1 | 2) => (n ? (rule === 1 ? n.z : n.mass) : 0);

/**
 * What one ranking keeps while it works: each atom's branches put in order, comparisons already
 * made, and how many atoms it has looked at (past `MAX_WORK` the groups count as the same).
 */
interface Ranking { ordered: Map<string, Node[]>; compared: Map<string, number>; work: number; depth: number; cut: number }
/** Atoms one ranking looks at, at most, and how many comparisons may wait on each other. */
const MAX_WORK = 20000, MAX_DEPTH = 12;
/** A node's place in the digraph (the path to it); a duplicate atom or hydrogen has no branches of its own, so needs none. */
const placeOf = (n: Node) => (n.dup || n.atom < 0 ? '' : n.path.join(','));

/**
 * A node's branches, highest-ranked first, by the rules up to `rule`. Branches whose atoms tie are
 * put in order by what lies beyond them (IUPAC 2013 P-92.1.4: a hierarchical digraph is explored
 * from the higher-ranked branch first, and a branch's rank comes from its whole sub-graph), never
 * by the order of the bonds in the file.
 */
function orderedChildren(m: Mol, n: Node, rule: 1 | 2, r: Ranking): Node[] {
  const at = placeOf(n), key = `${rule}|${at}`;
  const kept = at ? r.ordered.get(key) : undefined;
  if (kept) return kept;
  const ch = children(m, n);
  r.work += ch.length;
  // (an order worked out with a comparison cut short, at the depth or work limit, isn't kept: asked
  // again nearer the top, it is worked out in full, so ties don't depend on the order of the bonds)
  const cutBefore = r.cut;
  // past the budget (a large polycycle) the branches keep their atomic-number order only
  const deeper = (p: Node, q: Node) => (r.work > MAX_WORK || r.depth >= MAX_DEPTH ? (r.cut++, 0)
    : compareBranch(m, q, p, 1, r) || (rule === 2 ? compareBranch(m, q, p, 2, r) : 0));
  // rule 1 first, all the way down (P-92.1.4); mass number only once rule 1 is exhausted (P-92.3)
  ch.sort((p, q) => q.z - p.z || deeper(p, q));
  if (at && r.cut === cutBefore) r.ordered.set(key, ch);
  return ch;
}

/**
 * Which of two branches ranks higher by one rule (1: atomic number, 2: mass number): > 0 for a,
 * < 0 for b, 0 when the rule can't tell. Sphere by sphere (P-92.1.4), comparing the sets of
 * atoms in the order the branches rank, each set from the higher-ranked atom first.
 */
function compareBranch(m: Mol, a: Node, b: Node, rule: 1 | 2, r: Ranking): number {
  if (keyOf(a, rule) !== keyOf(b, rule)) return keyOf(a, rule) - keyOf(b, rule);
  const pa = placeOf(a), pb = placeOf(b);
  if (!pa && !pb) return 0;
  const memo = `${rule}|${pa}|${pb}`;
  const kept = r.compared.get(memo);
  if (kept !== undefined) return kept;
  if (r.work > MAX_WORK || r.depth >= MAX_DEPTH) { r.cut++; return 0; }
  const cutBefore = r.cut;
  r.depth++;
  let la = [a], lb = [b], out = 0;
  for (let sphere = 0; sphere < 60 && !out; sphere++) {
    const ca = la.map((n) => orderedChildren(m, n, rule, r)), cb = lb.map((n) => orderedChildren(m, n, rule, r));
    for (let i = 0; i < Math.max(ca.length, cb.length) && !out; i++) {
      const sa = ca[i] ?? [], sb = cb[i] ?? [];
      for (let j = 0; j < Math.max(sa.length, sb.length) && !out; j++) out = keyOf(sa[j], rule) - keyOf(sb[j], rule);
    }
    la = ca.flat();
    lb = cb.flat();
    if (!la.length && !lb.length) break;
    if (la.length > MAX_SPHERE || lb.length > MAX_SPHERE || r.work > MAX_WORK) { if (!out) r.cut++; break; }
  }
  r.depth--;
  // (kept only when nothing below it was cut short: see orderedChildren)
  if (r.cut === cutBefore) {
    r.compared.set(memo, out);
    r.compared.set(`${rule}|${pb}|${pa}`, -out);
  }
  return out;
}

/**
 * Ranks the groups `s1`, `s2` on `root` (−1 stands for an implicit hydrogen): > 0 when s1 ranks
 * higher, < 0 when s2 does, 0 when they can't be told apart.
 */
export function rankPair(m: Mol, root: number, s1: number, s2: number): number {
  const node = (s: number): Node => (s < 0
    ? { z: 1, mass: H_MASS, atom: -1, from: root, path: [root], dup: true }
    : { z: m.atoms[s].z, mass: massOf(m.atoms[s].z, m.atoms[s].iso), atom: s, from: root, path: [root, s], dup: false });
  // a double bond from the root to the group: its duplicate sits on the root, not in the group
  const r: Ranking = { ordered: new Map(), compared: new Map(), work: 0, depth: 0, cut: 0 };
  return compareBranch(m, node(s1), node(s2), 1, r) || compareBranch(m, node(s1), node(s2), 2, r);
}

// ------------------------------------------------------------------ geometry

type V3 = [number, number, number];
const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];

/** One end of an axis: its atom and its two groups (−1 for an implicit hydrogen). */
interface End { atom: number; groups: [number, number] }

/**
 * Up (+1), down (−1) or not shown (0) for a group on an end: a wedge or hash from the end atom
 * to it, or (for a biaryl's ring atoms, `viaGroup`) from it to one of its own substituents.
 * An allene's groups may be stereocentres with wedges of their own, so only the end's bonds count there.
 */
/**
 * A flat atom next to the axis end `end`: a carbon or nitrogen with a double bond (not a
 * sulfoxide's S or a phosphine oxide's P, which are tetrahedral), or a neutral N, O, S or Se with
 * a lone pair in a ring with another sp2 C or N than the end (pyrrole's N or NH, furan's O,
 * thiophene's S, written Kekulé or aromatic). A dialkylamino N, or an open-chain ether O, beside
 * the end is not flat: the bond from it turns freely.
 */
function flat(m: Mol, g: number, end: number): boolean {
  const a = m.atoms[g];
  if (sp2(m, g)) return true;
  if (a.charge) return false;
  // (an S, O or Se of a ring written with aromatic bonds still has two neighbours and a lone pair)
  // (its H counted from aromatic bonds as 1½ each are not real: thiophene's S has none)
  const valence = m.nbrs[g].length + (m.nbrs[g].some((x) => x.order === 4) ? 0 : a.h);
  const lonePair = (a.z === 7 && valence === 3) || ((a.z === 8 || a.z === 16 || a.z === 34) && valence === 2);
  return lonePair && m.nbrs[g].some((n) => n.to !== end && sp2(m, n.to) && ringBond(m, g, n.to, n.bond));
}

/** Whether the bond `bond` from `a` to `b` is in a ring: `b` reached from `a` without it. */
function ringBond(m: Mol, a: number, b: number, bond: number): boolean {
  const seen = new Set([a]);
  const stack = [a];
  while (stack.length) {
    const x = stack.pop()!;
    for (const n of m.nbrs[x]) {
      if (n.bond === bond || seen.has(n.to)) continue;
      if (n.to === b) return true;
      seen.add(n.to);
      stack.push(n.to);
    }
  }
  return false;
}

/** Whether an atom is the end of an allene that is a chiral axis itself, its two groups on each end unlike (not a ketene, nor one ending in CH2). */
function chiralAlleneEnd(m: Mol, end: number): boolean {
  return m.nbrs[end].some(({ to: mid, order }) => {
    const far = order === 2 && m.nbrs[mid].length === 2 && m.nbrs[mid].every((n) => n.order === 2) ? m.nbrs[mid].find((n) => n.to !== end)?.to : undefined;
    return far !== undefined && [end, far].every((e) => { const g = twoGroups(m, e, [mid]); return !!g && rankPair(m, e, g[0], g[1]) !== 0; });
  });
}

/** Whether an atom is the end of an alkylidenecycloalkane that is a chiral axis itself: its two groups unlike, and those of the ring atom across too, with both ways round the ring the same (else the double bond is E or Z, as in axialTags). */
function chiralAlkylideneEnd(m: Mol, end: number): boolean {
  const isRing = (k: number) => ringBond(m, m.bonds[k].a, m.bonds[k].b, k);
  return m.nbrs[end].some(({ to: ringAtom, order, bond }) => {
    if (order !== 2 || isRing(bond)) return false;
    const across = acrossRing(m, ringAtom, isRing);
    if (across === null) return false;
    const ways = twoGroups(m, ringAtom, [end]);
    if (!ways || rankPair(m, ringAtom, ways[0], ways[1]) !== 0) return false;
    const beside = m.nbrs[across].filter((n) => isRing(n.bond)).map((n) => n.to);
    const near = twoGroups(m, end, [ringAtom]), far = beside.length === 2 ? twoGroups(m, across, beside) : null;
    return !!near && !!far && rankPair(m, end, near[0], near[1]) !== 0 && rankPair(m, across, far[0], far[1]) !== 0;
  });
}

/** Whether a wedge from this atom shows the axis of the double bonds it ends, not that of a single bond beside it. */
const ownAxisEnd = (m: Mol, end: number): boolean => chiralAlleneEnd(m, end) || chiralAlkylideneEnd(m, end);

function tilt(m: Mol, end: number, g: number, viaGroup: boolean): number {
  if (g < 0) return 0;
  const sense = (b: MBond) => (b.stereo === 1 ? 1 : b.stereo === 6 ? -1 : 0);
  // (a wedge from the end of an allene or an alkylidenecycloalkane shows that axis, not that of a single bond beside it, to an acyl group)
  for (const nb of m.nbrs[end]) {
    const b = m.bonds[nb.bond];
    if (nb.to === g && b.a === end && sense(b) && !(viaGroup && ownAxisEnd(m, end))) return sense(b);
  }
  // (a wedge further out tilts the end only from a flat group, a ring atom next to the axis (sp2, or
  // a pyrrole-type N, furan O or thiophene S beside one): on a tetrahedral atom it is that atom's own stereocentre)
  if (!viaGroup || !flat(m, g, end)) return 0;
  for (const nb of m.nbrs[g]) {
    const b = m.bonds[nb.bond];
    // (nor does one from an allene's end that is itself the group beside the axis)
    if (nb.to !== end && b.a === g && sense(b) && !ownAxisEnd(m, g)) return sense(b);
  }
  return 0;
}

/** The two groups' up/down, the second worked out from the first when only one is shown; null if they disagree. */
function tilts(m: Mol, e: End, viaGroup: boolean): [number, number] | null {
  let [t1, t2] = [tilt(m, e.atom, e.groups[0], viaGroup), tilt(m, e.atom, e.groups[1], viaGroup)];
  if (t1 && t2) return t1 === t2 ? null : [t1, t2];
  if (t1) t2 = -t1; else if (t2) t1 = -t2;
  return [t1, t2];
}

/**
 * Where an end's groups are in space. With `stand` false they lie in the page as drawn; with
 * `stand` true the end's plane is turned to stand across the page, each group keeping how far
 * along the axis it is and going up or down by its distance from the axis, or by a tenth of its
 * bond's length when it lies along the axis: a wedge there puts it up or down all the same.
 */
function place(m: Mol, e: End, axis: V3, stand: boolean, t: [number, number]): [V3, V3] {
  const at = (i: number): V3 => [m.atoms[i].x, m.atoms[i].y, 0];
  const o = at(e.atom);
  const pos = (g: number, other: number): V3 => {
    if (g >= 0) return at(g);
    // an implicit hydrogen: across the axis from the other group
    const v = sub(at(other), o);
    const along = dot(v, axis);
    const perp = sub(v, [axis[0] * along, axis[1] * along, 0]);
    return [o[0] + axis[0] * along - perp[0], o[1] + axis[1] * along - perp[1], 0];
  };
  const p: [V3, V3] = [pos(e.groups[0], e.groups[1]), pos(e.groups[1], e.groups[0])];
  if (!stand) return p;
  return p.map((q, k) => {
    const v = sub(q, o);
    const along = dot(v, axis);
    const perp = Math.hypot(v[0] - axis[0] * along, v[1] - axis[1] * along);
    return [o[0] + axis[0] * along, o[1] + axis[1] * along, t[k] * Math.max(perp, 0.1 * Math.hypot(v[0], v[1]))] as V3;
  }) as [V3, V3];
}

/**
 * Ra or Sa for an axis from end `a` to end `b`, or null: no wedge says which way round it is,
 * the wedges disagree, or the groups on an end rank the same.
 */
export function axialDescriptor(m: Mol, a: End, b: End, viaGroup = false): AxialLabel | null {
  // the wedges first: ranking is the costly part, and an axis drawn flat gets no label anyway
  const ta = tilts(m, a, viaGroup), tb = tilts(m, b, viaGroup);
  if (!ta || !tb) return null;
  const shownA = !!ta[0], shownB = !!tb[0];
  if (!shownA && !shownB) return null;
  const ra = rankPair(m, a.atom, a.groups[0], a.groups[1]);
  const rb = rankPair(m, b.atom, b.groups[0], b.groups[1]);
  if (!ra || !rb) return null;
  return axisTurn(m, a, b, ta, tb, ra, rb);
}

/**
 * Which way round an axis is drawn, as Ra or Sa for groups ranked `ra` and `rb` (positive: the
 * end's first group is the higher), with each end's groups up or down as `ta` and `tb` say. Null
 * when the drawing doesn't say, or says two things.
 */
function axisTurn(m: Mol, a: End, b: End, ta: [number, number], tb: [number, number], ra: number, rb: number): AxialLabel | null {
  const shownA = !!ta[0], shownB = !!tb[0];
  const pa: V3 = [m.atoms[a.atom].x, m.atoms[a.atom].y, 0], pb: V3 = [m.atoms[b.atom].x, m.atoms[b.atom].y, 0];
  const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  if (len < 1e-6) return null;
  const axis: V3 = [(pb[0] - pa[0]) / len, (pb[1] - pa[1]) / len, 0];
  // (an end's two groups on the same line along the axis: lying in the page, neither is on a side of it)
  const inLine = ([p, q]: [V3, V3]): boolean => {
    const v = sub(p, q);
    return Math.abs(v[0] * axis[1] - v[1] * axis[0]) < 0.01 * len;
  };
  const at = (standing: 'a' | 'b'): AxialLabel | null => {
    const ga = place(m, a, axis, standing === 'a', ta);
    const gb = place(m, b, axis, standing === 'b', tb);
    if (inLine(standing === 'a' ? gb : ga)) return null;
    const near1 = ra > 0 ? ga[0] : ga[1], near2 = ra > 0 ? ga[1] : ga[0];
    const far1 = rb > 0 ? gb[0] : gb[1], far2 = rb > 0 ? gb[1] : gb[0];
    const near = sub(near2, near1), far = sub(far1, far2);
    let turn = dot(cross(near, sub(far1, near1)), axis);
    // (that group drawn in line with the axis, as after one ring is flipped on its own: it is on the other
    // side from the end's second group, not on the one a rounded coordinate happens to give)
    if (Math.abs(turn) < 0.01 * Math.hypot(...near) * Math.hypot(...far)) turn = dot(cross(near, far), axis);
    if (Math.abs(turn) < 1e-9) return null;
    return turn > 0 ? 'Ra' : 'Sa';
  };
  // the end with wedges is the one standing across the page; with wedges on both, both readings must be there and agree
  const fromA = shownA ? at('a') : null, fromB = shownB ? at('b') : null;
  if (shownA && shownB) return fromA === fromB ? fromA : null;
  return fromA ?? fromB;
}

// ------------------------------------------------------------------ finding axes

/** Bonds that are part of a ring. */
function ringBonds(m: Mol): Set<number> {
  const out = new Set<number>();
  m.bonds.forEach((b, i) => {
    // is there another path from b.a to b.b?
    const seen = new Set([b.a]);
    const stack = [b.a];
    while (stack.length) {
      const x = stack.pop()!;
      for (const n of m.nbrs[x]) {
        if (n.bond === i || seen.has(n.to)) continue;
        if (n.to === b.b) { out.add(i); stack.length = 0; break; }
        seen.add(n.to);
        stack.push(n.to);
      }
    }
  });
  return out;
}

/** The two groups on `atom` other than `not` (−1 for one implicit hydrogen), or null when it doesn't have exactly two. */
function twoGroups(m: Mol, atom: number, not: number[]): [number, number] | null {
  const g = m.nbrs[atom].map((n) => n.to).filter((t) => !not.includes(t));
  if (g.length === 2 && m.atoms[atom].h === 0) return [g[0], g[1]];
  if (g.length === 1 && m.atoms[atom].h === 1) return [g[0], -1];
  return null;
}

const multiple = (m: Mol, i: number) => m.nbrs[i].some((n) => n.order === 2 || n.order === 4);
/** A carbon or nitrogen with a double or aromatic bond: flat. A sulfoxide's S or a phosphine oxide's P is tetrahedral. */
const sp2 = (m: Mol, i: number) => (m.atoms[i].z === 6 || m.atoms[i].z === 7) && multiple(m, i);

/**
 * An N with three single bonds (one of them may be to a hydrogen that isn't drawn) and no charge that is flat, its lone pair shared with a double or
 * aromatic bond beside it (not `other`'s, the axis's far end): a lactam's, an amide's, a pyrrole's or an
 * indole's. A bond from it to a ring can be a chiral axis as a biaryl's C–C bond is.
 */
const flatN = (m: Mol, i: number, other: number) => m.atoms[i].z === 7 && !m.atoms[i].charge && m.nbrs[i].length + m.atoms[i].h === 3 && m.atoms[i].h < 2
  && m.nbrs[i].every((n) => n.order === 1) && m.nbrs[i].some((n) => n.to !== other && sp2(m, n.to));

export interface AxialTags {
  /** On a single bond (biaryls) or on the double bond of an alkylidenecycloalkane. */
  bonds: [number, number, AxialLabel][];
  /** On the middle atom of an allene. */
  atoms: [number, AxialLabel][];
}

/** An axis: its two ends, and what kind it is. `sides`: an alkylidenecycloalkane's ring atom and its two ring neighbours. */
interface Axis { a: End; b: End; viaGroup: boolean; mid?: number; sides?: [number, number, number] }

/**
 * The axes that the bond `i` is (part of), from the bonds alone: whether one is chiral is for the ranks
 * and wedges to say. `nitrogen`: also those that end at a flat N with single bonds only (flatN).
 */
function axesAt(m: Mol, i: number, inRing: (bond: number) => boolean, skipped: ReadonlySet<number>, nitrogen = false): Axis[] {
  const b = m.bonds[i];
  if (skipped.has(b.a) || skipped.has(b.b)) return [];
  // biaryls and other hindered single bonds between two flat (sp2) atoms
  const end = (k: number, other: number) => sp2(m, k) || (nitrogen && flatN(m, k, other));
  if (b.order === 1 && end(b.a, b.b) && end(b.b, b.a) && !inRing(i)) {
    const ga = twoGroups(m, b.a, [b.b]), gb = twoGroups(m, b.b, [b.a]);
    // (a flat carbon with a hydrogen, an aldehyde's, turns freely; a secondary anilide's N–H is an end)
    if (!ga || !gb || (ga[1] < 0 && sp2(m, b.a)) || (gb[1] < 0 && sp2(m, b.b))) return [];
    return [{ a: { atom: b.a, groups: ga }, b: { atom: b.b, groups: gb }, viaGroup: true }];
  }
  if (b.order !== 2) return [];
  const out: Axis[] = [];
  // allenes: the middle atom has two double bonds
  for (const [mid, end] of [[b.a, b.b], [b.b, b.a]]) {
    const doubles = m.nbrs[mid].filter((n) => n.order === 2);
    if (m.nbrs[mid].length !== 2 || doubles.length !== 2) continue;
    // (none where the same double bond is drawn twice)
    const other = doubles.find((n) => n.to !== end)?.to;
    if (other === undefined || end > other) continue; // each allene once
    if (skipped.has(other) || skipped.has(mid)) continue;
    const ga = twoGroups(m, end, [mid]), gb = twoGroups(m, other, [mid]);
    if (ga && gb) out.push({ a: { atom: end, groups: ga }, b: { atom: other, groups: gb }, viaGroup: false, mid });
  }
  // alkylidenecycloalkanes: a double bond out of a four- or six-membered ring, read to the ring atom across from it
  if (!inRing(i)) {
    for (const [ringAtom, outer] of [[b.a, b.b], [b.b, b.a]]) {
      const across = acrossRing(m, ringAtom, inRing);
      if (across === null || skipped.has(across)) continue;
      const ga = twoGroups(m, outer, [ringAtom]);
      const ringNbrs = m.nbrs[across].filter((n) => inRing(n.bond)).map((n) => n.to);
      if (ringNbrs.length !== 2) continue;
      const gb = twoGroups(m, across, ringNbrs);
      const sides = m.nbrs[ringAtom].filter((n) => inRing(n.bond)).map((n) => n.to);
      if (ga && gb && sides.length === 2) out.push({ a: { atom: outer, groups: ga }, b: { atom: across, groups: gb }, viaGroup: false, sides: [ringAtom, sides[0], sides[1]] });
    }
  }
  return out;
}

/**
 * Every axis in a molfile with its label. Atoms in `skip` (inside abbreviations) are never an axis end.
 * `nitrogen`: also the axes that end at an amide's or a pyrrole's N: `'rings'` only where it joins the
 * N to a ring (an N-aryl lactam, indole or anilide) or to another flat N, for the labels on the drawing, and
 * `true` every one, to compare two drawings of a molecule (flip-mirror.ts). As for any axis, there is a label
 * only where the drawing marks the axis with wedges (the maintainer's choice).
 */
export function axialTags(molblock: string, skip: readonly number[] = [], nitrogen: boolean | 'rings' = false): AxialTags {
  const out: AxialTags = { bonds: [], atoms: [] };
  const m = readMol(molblock);
  if (!m || !m.bonds.some((b) => b.stereo === 1 || b.stereo === 6)) return out;
  const skipped = new Set(skip);
  const rings = ringBonds(m);
  m.bonds.forEach((b, i) => {
    for (const x of axesAt(m, i, (k) => rings.has(k), skipped, !!nitrogen)) {
      // (an amide's own N–C(=O) bond, which turns, isn't labeled: its flat carbon is in no ring with the axis's groups)
      if (nitrogen === 'rings' && x.viaGroup && [x.a, x.b].some((e) => sp2(m, e.atom) && !m.nbrs[e.atom].some((n) => rings.has(n.bond))) && [x.a, x.b].some((e) => !sp2(m, e.atom))) continue;
      // (an alkylidenecycloalkane only when the ring's two ways round from the double bond are the
      // same: otherwise the double bond is E or Z and the atom across is a stereocentre)
      if (x.sides && rankPair(m, x.sides[0], x.sides[1], x.sides[2]) !== 0) continue;
      const l = axialDescriptor(m, x.a, x.b, x.viaGroup);
      if (!l) continue;
      if (x.mid !== undefined) out.atoms.push([x.mid, l]);
      else out.bonds.push([b.a, b.b, l]);
    }
  });
  return out;
}

/**
 * Which way round an axis is drawn, even where its groups rank the same (`turn`), and the bonds that
 * show it. `ranked`: the two groups on each end rank differently, so the axis is chiral.
 */
export interface AxisSense { ends: [number, number]; turn: 1 | -1; ranked: boolean; shownBy: number[] }

/** Ranks already worked out for a molecule's axis ends (axisSenses), by the end and its two groups. */
export type AxisRanks = Map<string, number>;

/**
 * The axes a wedge or hash shows (a biaryl's, an N-aryl lactam's, an allene's, an
 * alkylidenecycloalkane's), each with which way round it is drawn. It is
 * for telling whether a drawing whose atoms moved still shows the same molecule, so an
 * axis whose groups rank the same counts too: `turn` means something only beside another one of
 * the same atoms and bonds. With `depth` (how far each atom is toward the reader), the way round
 * is read from where the atoms are in space, not from the wedges, and an alkylidenecycloalkane is left
 * out (its wedge is on a tetrahedral atom, redrawn as a stereocentre's). `ranks` keeps the groups' ranks,
 * the costly part, between calls for the same atoms and bonds (they don't depend on places or wedges).
 * Atoms in `skip` (inside abbreviations) are never an axis end.
 */
export function axisSenses(m: Mol, depth?: readonly number[], ranks: AxisRanks = new Map(), skip: ReadonlySet<number> = new Set()): AxisSense[] {
  const rank = (root: number, p: number, q: number) => {
    const key = `${root}:${p}:${q}`;
    let r = ranks.get(key);
    if (r === undefined) ranks.set(key, r = rankPair(m, root, p, q));
    return r;
  };
  const out: AxisSense[] = [];
  let rings: ReturnType<typeof inRing> | undefined;
  const cyclic = (i: number) => (rings ??= inRing(m.atoms.length, m.bonds.map((b): [number, number] => [b.a, b.b])))[i];
  // (the atoms a wedge or hash stands at, and those beside one: an axis has an end among them, which
  // spares looking for rings through every bond of a large structure)
  const near = new Set<number>();
  for (const b of m.bonds) if (b.stereo === 1 || b.stereo === 6) { near.add(b.a); for (const n of m.nbrs[b.a]) near.add(n.to); }
  if (!near.size) return out;
  m.bonds.forEach((b, i) => {
    if (b.order === 1 && !near.has(b.a) && !near.has(b.b)) return;
    if (b.order === 2) {
      const allene = [b.a, b.b].some((k) => m.nbrs[k].length === 2 && m.nbrs[k].every((n) => n.order === 2));
      // (else only one that can be out of a ring to a carbon with a group on it: not a C=O)
      if (allene ? !m.nbrs[b.a].concat(m.nbrs[b.b]).some((n) => near.has(n.to)) : depth || m.nbrs[b.a].length < 2 || m.nbrs[b.b].length < 2) return;
    }
    for (const x of axesAt(m, i, cyclic, skip, true)) {
      if (x.sides && depth) continue;
      let a = x.a, z = x.b;
      const ta0 = tilts(m, a, x.viaGroup), tb0 = tilts(m, z, x.viaGroup);
      if (!ta0 || !tb0 || (!ta0[0] && !tb0[0])) continue;
      // (as in axialTags: with two different ways round the ring it is no axis)
      if (x.sides && rank(x.sides[0], x.sides[1], x.sides[2]) !== 0) continue;
      let ranked = true;
      // (each end's groups in a set order: by rank, so an end drawn so untidily that both its groups
      // are on one side of the axis reads as its label does, and by number where they rank the same)
      const order = (e: End): End => {
        const [p, q] = e.groups;
        const byRank = rank(e.atom, p, q);
        if (!byRank) ranked = false;
        const r = byRank || (q < 0 || (p >= 0 && p < q) ? 1 : -1);
        return r > 0 ? e : { atom: e.atom, groups: [q, p] };
      };
      a = order(a); z = order(z);
      const l = depth ? turnInSpace(m, a, z, depth) : axisTurn(m, a, z, tilts(m, a, x.viaGroup)!, tilts(m, z, x.viaGroup)!, 1, 1);
      if (l) out.push({ ends: [a.atom, z.atom], turn: l === 'Ra' ? 1 : -1, ranked, shownBy: [a, z].flatMap((e) => e.groups.flatMap((g) => tiltBonds(m, e.atom, g, x.viaGroup))) });
    }
  });
  return out;
}

/**
 * The chiral axes of a molecule as it stands in space (its atoms' `d`), whatever its wedges say: allenes,
 * and biaryls and the like whose two rings can't turn past each other (`held`). A single bond that
 * turns freely has no configuration to keep: `held` is true where at least three of the four places
 * beside the axis carry a group larger than F (BINOL has four, an N-(2-hydroxynaphthyl)isoquinolone three).
 * `turn` is 0 where the two rings lie in one plane: such an axis has no configuration to draw.
 */
export function axesInSpace(m: Mol): { ends: [number, number]; turn: 1 | -1 | 0; held: boolean }[] {
  const out: { ends: [number, number]; turn: 1 | -1 | 0; held: boolean }[] = [];
  const depth = m.atoms.map((a) => a.d ?? 0);
  const cyclic = inRing(m.atoms.length, m.bonds.map((b): [number, number] => [b.a, b.b]));
  const ringEnd = (e: End) => m.nbrs[e.atom].filter((n) => cyclic[n.bond] && e.groups.includes(n.to)).length === 2;
  const crowded = (g: number) => m.nbrs[g].filter((n) => m.atoms[n.to].z > 1 && m.atoms[n.to].z !== 9).length > 2;
  m.bonds.forEach((b, i) => {
    // (both double bonds of an allene can be in a ring, cyclonona-1,2-diene's; axesAt takes no other ring bond)
    if (b.order !== 1 && b.order !== 2) return;
    for (const x of axesAt(m, i, (k) => cyclic[k], new Set(), true)) {
      if (x.sides || (x.viaGroup && !(ringEnd(x.a) && ringEnd(x.b)))) continue;
      const ra = rankPair(m, x.a.atom, ...x.a.groups), rb = ra && rankPair(m, x.b.atom, ...x.b.groups);
      if (!ra || !rb) continue;
      const l = turnInSpace(m, x.a, x.b, depth);
      out.push({ ends: [x.a.atom, x.b.atom], turn: !l ? 0 : (l === 'Ra') === (ra > 0 === rb > 0) ? 1 : -1, held: !x.viaGroup || [...x.a.groups, ...x.b.groups].filter(crowded).length >= 3 });
    }
  });
  return out;
}

/**
 * Whether a single bond drawn as an axis is one its molecule can keep: between two rings, or from a ring to an amide's N or
 * another flat atom, where the places beside it are crowded (2,2′,6-trisubstituted biphenyl's, BINOL's; N-methyl-N-(2-tert-butylphenyl)acetamide's N, a
 * 2,6-disubstituted benzamide's C=O). Not an ester, a nitro group or the amide's own C–N, which a wedge on the ring tilts too.
 */
export function keepsHand(m: Mol, [a, b]: readonly [number, number]): boolean {
  const cyclic = inRing(m.atoms.length, m.bonds.map((x): [number, number] => [x.a, x.b])), ring = (i: number) => m.nbrs[i].some((n) => cyclic[n.bond]);
  if (!ring(a) && !ring(b)) return false;
  const open = ring(a) && ring(b) ? (m.atoms[a].z === 7 ? a : b) : ring(a) ? b : a, beside = [...m.nbrs[a].filter((n) => n.to !== b), ...m.nbrs[b].filter((n) => n.to !== a)];
  const crowded = beside.filter(({ to }) => m.nbrs[to].filter((n) => m.atoms[n.to].z > 1 && m.atoms[n.to].z !== 9).length > 2).length;
  return crowded >= (m.atoms[open].z === 7 && m.nbrs[open].every((n) => n.order === 1) ? 2 : 3);
}

/** Which way round an axis is with its atoms where they are in space, or null where its ends lie flat (within about 6° of one plane). */
function turnInSpace(m: Mol, a: End, b: End, depth: readonly number[]): AxialLabel | null {
  const at = (i: number): V3 => [m.atoms[i].x, m.atoms[i].y, depth[i]];
  const axis = sub(at(b.atom), at(a.atom));
  const l2 = dot(axis, axis);
  // from an end's first group to its second; a hydrogen not drawn is across the axis from the other group
  const across = (e: End): V3 => {
    const [p, q] = e.groups;
    if (p >= 0 && q >= 0) return sub(at(q), at(p));
    const v = sub(at(p < 0 ? q : p), at(e.atom)), k = l2 > 0 ? dot(v, axis) / l2 : 0, s = p < 0 ? 1 : -1;
    return [s * (v[0] - k * axis[0]), s * (v[1] - k * axis[1]), s * (v[2] - k * axis[2])];
  };
  const near = across(a), far = across(b);
  const size = Math.hypot(...axis) * Math.hypot(...near) * Math.hypot(...far);
  // (near 1 → near 2 → far 1 clockwise, looking along the axis, as in axisTurn: far 1 is on the
  // other side from far 2)
  const turn = -dot(cross(near, far), axis);
  if (!(size > 0) || Math.abs(turn) < 0.1 * size) return null;
  return turn > 0 ? 'Ra' : 'Sa';
}

/** The bonds that show whether the group `g` on the axis end `end` is up or down (see tilt). */
function tiltBonds(m: Mol, end: number, g: number, viaGroup: boolean): number[] {
  if (g < 0 || !tilt(m, end, g, viaGroup)) return [];
  const from = (a: number, to: (k: number) => boolean) => m.nbrs[a].filter((n) => { const b = m.bonds[n.bond]; return to(n.to) && b.a === a && (b.stereo === 1 || b.stereo === 6); }).map((n) => n.bond);
  const own = from(end, (k) => k === g);
  return own.length && !(viaGroup && ownAxisEnd(m, end)) ? own : from(g, (k) => k !== end);
}

/**
 * The ring atom across from `atom` when `atom` is in exactly one ring of four or six atoms (not a
 * fused or bridged one), else null.
 */
function acrossRing(m: Mol, atom: number, isRing: (bond: number) => boolean): number | null {
  const inRing = m.nbrs[atom].filter((n) => isRing(n.bond));
  if (inRing.length !== 2) return null;
  // walk round the ring from one neighbour back to the atom
  const path = [atom, inRing[0].to];
  while (path.length < 8) {
    const last = path[path.length - 1];
    const next = m.nbrs[last].filter((n) => isRing(n.bond) && n.to !== path[path.length - 2]);
    if (next.length !== 1) return null;
    if (next[0].to === atom) break;
    path.push(next[0].to);
  }
  if (path.length !== 4 && path.length !== 6) return null;
  return path[path.length / 2];
}
