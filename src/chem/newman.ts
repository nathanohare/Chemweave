// Newman and sawhorse projections of a single bond, worked out from a 3-D conformer (built by the
// 3-D worker from the drawing, so wedges, hashes and double bonds fix where the groups go): the
// groups on the front and back atoms as angles seen down the bond, the label each one is written
// with, and how big each group is (its A-value, the cyclohexane axial-equatorial free energy
// difference), which ranks the groups on each atom largest, middle and smallest.
// No OpenChemLib here, so the drawing code and the window can use it cheaply.

import { elementNumber, SYMBOLS } from './elements';
import { everyForm } from './conformer-rank';
import type { Conformer } from './model3d-build';
import { labelGraph } from './labels';

export type V3 = [number, number, number];

/** A molecule as the 3-D builder gives it (Model3d without its conformers). */
export interface NewmanMol {
  /** `mass`: its mass number when it is labeled with an isotope (¹⁵N), kept in a charged group's SMILES. */
  atoms: { z: number; charge: number; mass?: number }[];
  bonds: { a: number; b: number; order: number; aromatic?: boolean }[];
}

/** One group on the front or back atom. */
export interface NewmanGroup {
  /** The 3-D model's atom the group is joined by. */
  atom: number;
  /** Angle seen down the bond, degrees clockwise from straight up. */
  angle: number;
  /** As it is written: CH3, OH, Ph, CO2Me (written the other way round by the drawing code on the left). */
  label: string;
  /** How big the group is, kcal/mol (its A-value): ranks the groups on each atom. */
  size: number;
  /** The group is part of a ring that runs through the bond (drawn joined to its partner by an arc). */
  ring?: number;
  /** Bond order from the atom to this group when not a single bond (2 for =O or =CH2, 3 for ≡N). */
  order?: number;
  /**
   * The group as SMILES from the atom where it joins, when its label alone can't be read back: a
   * charged group written as a condensed formula (CH2NH2+CH3), or one with isotopes in it (C¹⁸OOH).
   */
  group?: string;
}

export interface NewmanView {
  front: NewmanGroup[];
  back: NewmanGroup[];
  /** The 3-D atoms viewed down: nearer the reader first. */
  frontAtom: number;
  backAtom: number;
  /** Dihedral between the largest front and largest back groups, degrees (−180 to 180). */
  dihedral: number;
}

// (every element by its symbol, from the shared table: a short list of its own printed * for Li, Al, Fe, Pd
// and the like; coordinators #796, from #523)
export const elementSymbol = (z: number): string => (Number.isInteger(z) && z > 0 && SYMBOLS[z]) || '*';

const sub3 = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
export const dot3 = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
// duplicate-ok: not new, only exported for conformer-rank.ts (axial.ts keeps its own beside its stereo code)
export const cross3 = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const norm3 = (p: V3): V3 => { const l = Math.hypot(...p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const at = (xyz: number[], i: number): V3 => [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]];

/** Each atom's neighbours (by bond), with the bond order. */
export function neighbours(mol: NewmanMol): { atom: number; order: number }[][] {
  const out: { atom: number; order: number }[][] = mol.atoms.map(() => []);
  for (const b of mol.bonds) {
    out[b.a].push({ atom: b.b, order: b.aromatic ? 1.5 : b.order });
    out[b.b].push({ atom: b.a, order: b.aromatic ? 1.5 : b.order });
  }
  return out;
}

/** The atoms on `from`'s side of the bond from–block (from included, block left out), or null when a ring joins them. */
export function sideOf(mol: NewmanMol, from: number, block: number, nb = neighbours(mol)): number[] | null {
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const a = stack.pop()!;
    for (const { atom } of nb[a]) {
      if (a === from && atom === block) continue;
      if (atom === block) return null;
      if (!seen.has(atom)) { seen.add(atom); stack.push(atom); }
    }
  }
  return [...seen];
}

/** The ring (shortest path back round) through the bond a–b, as atoms from a's side to b's side, or null when the bond is in no ring. */
export function ringThrough(mol: NewmanMol, a: number, b: number, nb = neighbours(mol)): number[] | null {
  const prev = new Map<number, number>([[a, -1]]);
  const queue = [a];
  while (queue.length) {
    const x = queue.shift()!;
    for (const { atom } of nb[x]) {
      if (x === a && atom === b) continue;
      if (prev.has(atom)) continue;
      prev.set(atom, x);
      if (atom === b) {
        const path = [b];
        for (let p = x; p !== -1; p = prev.get(p)!) path.push(p);
        return path.reverse();
      }
      queue.push(atom);
    }
  }
  return null;
}

/**
 * Whether a 3-D model numbers its atoms as the molfile it was built from does (the molfile's atoms
 * first, in order, then added hydrogens): each of the molfile's atoms has the same element in the
 * model. A projection labels its groups through that numbering, so when it doesn't hold the labels
 * would land on the wrong groups (an H written CH3): better no projection than a wrong one.
 */
export function sameAtomOrder(mol: NewmanMol, molblock: string): boolean {
  const lines = molblock.split(/\r?\n/);
  const n = parseInt((lines[3] ?? '').slice(0, 3), 10);
  if (!Number.isFinite(n) || (lines[3] ?? '').includes('V3000')) return true;
  if (mol.atoms.length < n) return false;
  for (let i = 0; i < n; i++) {
    const z = elementNumber((lines[4 + i] ?? '').slice(31, 34).trim());
    // (an R group or unknown label is a dummy atom, which the model doesn't have)
    if (z !== undefined && mol.atoms[i].z !== z) return false;
  }
  return true;
}


/**
 * The molecule of a drawn pose, for naming the groups on it: the pose's elements and bonds, with
 * each bond's order and each atom's charge from the molfile it was made from (the pose keeps the
 * molfile's atoms first, in order), so a charged group keeps its + or - in its label (and its
 * isotope, in its SMILES).
 */
export function poseMol(z: number[], bonds: [number, number][], from: { atoms: { charge?: number; iso?: number }[]; bonds: { a: number; b: number; order: number }[] } | null | undefined): NewmanMol {
  const orderOf = (a: number, b: number) => from?.bonds.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))?.order ?? 1;
  return { atoms: z.map((n, i) => ({ z: n, charge: from?.atoms[i]?.charge ?? 0, mass: from?.atoms[i]?.iso })), bonds: bonds.map(([a, b]) => ({ a, b, order: orderOf(a, b) })) };
}
/**
 * The bond's Newman projection in conformer `xyz` (Å, 3 numbers an atom): seen from `front`'s
 * side, with the largest front group straight up (or turned by `turn` degrees). `drawn` gives the
 * label written on the drawing for a 3-D atom, when there is one (an abbreviation like OTBS).
 */
export function newmanView(mol: NewmanMol, xyz: number[], front: number, back: number, opts: { turn?: number; drawn?: (atom: number) => string | null } = {}): NewmanView {
  const nb = neighbours(mol);
  const pf = at(xyz, front), pb = at(xyz, back);
  const k = norm3(sub3(pb, pf));
  const ring = ringThrough(mol, front, back, nb);
  const groups = (centre: number, other: number): NewmanGroup[] => nb[centre].filter((n) => n.atom !== other).map((n) => ({
    atom: n.atom, angle: 0, ...groupName(mol, n.atom, centre, opts.drawn?.(n.atom) ?? null, nb),
    size: groupSize(mol, n.atom, centre, nb), ...(ring && ring.includes(n.atom) ? { ring: ring.indexOf(n.atom) } : {}),
    ...(n.order !== 1 ? { order: n.order } : {}),
  }));
  const fg = groups(front, back), bg = groups(back, front);
  // up: square to the bond, towards the largest front group (or any group)
  const big = [...fg].sort((p, q) => q.size - p.size || p.atom - q.atom)[0] ?? [...bg].sort((p, q) => q.size - p.size)[0];
  let ref: V3 = big ? sub3(at(xyz, big.atom), pf) : [0, 1, 0];
  ref = sub3(ref, k.map((v) => v * dot3(ref, k)) as V3);
  if (Math.hypot(...ref) < 1e-6) ref = Math.abs(k[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const up = norm3(sub3(ref, k.map((v) => v * dot3(ref, k)) as V3));
  // looking along k from the front: right = forward × up
  const right = cross3(k, up);
  const turn = opts.turn ?? 0;
  const angleOf = (p: V3, c: V3) => {
    const v = sub3(p, c);
    return norm360((Math.atan2(dot3(v, right), dot3(v, up)) * 180) / Math.PI + turn);
  };
  for (const g of fg) g.angle = angleOf(at(xyz, g.atom), pf);
  for (const g of bg) g.angle = angleOf(at(xyz, g.atom), pb);
  fg.sort((p, q) => p.angle - q.angle);
  bg.sort((p, q) => p.angle - q.angle);
  const bf = largest(fg), bb = largest(bg);
  const dihedral = bf && bb ? norm180(bb.angle - bf.angle) : 0;
  return { front: fg, back: bg, frontAtom: front, backAtom: back, dihedral };
}

const largest = (gs: NewmanGroup[]): NewmanGroup | undefined => [...gs].sort((p, q) => q.size - p.size || p.angle - q.angle)[0];

export const norm360 = (a: number): number => ((a % 360) + 360) % 360;
export const norm180 = (a: number): number => { const x = norm360(a); return x > 180 ? x - 360 : x; };

/**
 * One atom's groups as a textbook draws them, `ref` kept where it is: three groups 120° apart (in
 * the order they really are), two a multiple of 60° apart, four or more left as they are. `shift`
 * is how far the real groups sit, on average, from where the ideal ones were put.
 */
export function spreadGroups(gs: NewmanGroup[], ref: NewmanGroup | undefined): { gs: NewmanGroup[]; shift: number } {
  if (!ref || gs.length > 3) return { gs: gs.map((g) => ({ ...g })), shift: 0 };
  const rest = gs.filter((g) => g !== ref).sort((p, q) => norm360(p.angle - ref.angle) - norm360(q.angle - ref.angle));
  const step = (g: NewmanGroup) => (gs.length === 3 ? (rest.indexOf(g) + 1) * 120 : Math.max(60, Math.min(300, Math.round(norm360(g.angle - ref.angle) / 60) * 60)));
  const out = gs.map((g) => ({ ...g, angle: g === ref ? ref.angle : norm360(ref.angle + step(g)) }));
  const shift = gs.reduce((sum, g, i) => sum + norm180(g.angle - out[i].angle), 0) / gs.length;
  return { gs: out, shift };
}

/** Where the front atom's reference group is drawn: the whole atom's real place (its groups' average shift added) on the nearest 30°. */
export const uprightAngle = (ref: NewmanGroup, shift: number): number => Math.round((ref.angle + shift) / 30) * 30;

/**
 * The groups as a textbook draws them: the bonds on an atom with three groups 120° apart (in the
 * order they really are), and the back atom turned to the nearest staggered or eclipsed position
 * (a gauche conformer at 53° is drawn at 60°). An atom with two groups keeps them a multiple of
 * 60° apart; one with four or more is left as it is.
 */
export function idealGroups(front: NewmanGroup[], back: NewmanGroup[]): { front: NewmanGroup[]; back: NewmanGroup[] } {
  const spread = (gs: NewmanGroup[]) => { const ref = largest(gs); return { ...spreadGroups(gs, ref), ref }; };
  const f = spread(front), b = spread(back);
  const turnAll = (x: typeof f, by: number) => x.gs.map((g) => ({ ...g, angle: norm360(g.angle + by) }));
  if (!f.ref) return { front: f.gs, back: b.gs };
  const fRef = uprightAngle(f.ref, f.shift);
  const fOut = turnAll(f, fRef - f.ref.angle);
  if (!b.ref) return { front: fOut, back: b.gs };
  const unit = front.length === 3 && back.length === 3 ? 60 : 30;
  const rel = Math.round(norm180(b.ref.angle + b.shift - (f.ref.angle + f.shift)) / unit) * unit;
  return { front: fOut, back: turnAll(b, fRef + rel - b.ref.angle) };
}

/** Rank of each group on its atom by size: 0 the largest, 2 the smallest, 1 between (equal sizes share a rank). */
export function sizeRanks(gs: NewmanGroup[]): (0 | 1 | 2)[] {
  const sizes = [...new Set(gs.map((g) => Math.round(g.size * 100)))].sort((p, q) => q - p);
  return gs.map((g) => {
    const s = Math.round(g.size * 100);
    if (sizes.length === 1) return 2;
    if (s === sizes[0]) return 0;
    if (s === sizes[sizes.length - 1]) return 2;
    return 1;
  });
}

/** The torsion (dihedral) angle a–b–c–d in degrees, −180 to 180, by IUPAC's sign rule. */
export function torsion(xyz: number[], a: number, b: number, c: number, d: number): number {
  const b1 = sub3(at(xyz, b), at(xyz, a)), b2 = sub3(at(xyz, c), at(xyz, b)), b3 = sub3(at(xyz, d), at(xyz, c));
  const n1 = cross3(b1, b2), n2 = cross3(b2, b3);
  // m1 = b2̂ × n1 (not n1 × b2̂, which gives the opposite sign): positive is clockwise from the
  // front bond to the back bond, looking from b to c, as newmanView measures its angles
  const m1 = cross3(norm3(b2), n1);
  return (Math.atan2(dot3(m1, n2), dot3(n1, n2)) * 180) / Math.PI;
}

/** The name of a conformation by the torsion between the two groups compared (Klyne–Prelog). */
export function conformationName(phi: number): string {
  const a = Math.abs(norm180(phi));
  if (a < 30) return 'synperiplanar';
  if (a < 90) return 'synclinal';
  if (a < 150) return 'anticlinal';
  return 'antiperiplanar';
}

/** The everyday name: eclipsed, gauche or anti (staggered and eclipsed told apart by the angle). */
export function commonName(phi: number): string {
  // relaxed conformers sit well off the ideal 60° steps, so each name covers a band round its angle
  const a = Math.abs(norm180(phi));
  if (a < 20) return 'eclipsed';
  if (a >= 30 && a <= 90) return 'gauche';
  if (Math.abs(a - 120) < 20) return 'eclipsed';
  if (a >= 150) return 'anti';
  return '';
}

// ------------------------------------------------------------------ labels

/** The group's heavy atoms (from `start`, not crossing back to `from`), or null when it reaches round to `from` (a ring). */
function groupAtoms(mol: NewmanMol, start: number, from: number, nb: { atom: number; order: number }[][]): number[] | null {
  return sideOf(mol, start, from, nb);
}

const hCount = (mol: NewmanMol, a: number, nb: { atom: number; order: number }[][]) => nb[a].filter((n) => mol.atoms[n.atom].z === 1).length;
const heavy = (mol: NewmanMol, a: number, nb: { atom: number; order: number }[][], not: number) => nb[a].filter((n) => n.atom !== not && mol.atoms[n.atom].z !== 1);

/** A key for a small group: each heavy atom with its hydrogens and the bond to it, depth first. */
function shapeKey(mol: NewmanMol, a: number, from: number, nb: { atom: number; order: number }[][], depth = 0): string {
  const el = elementSymbol(mol.atoms[a].z);
  const h = hCount(mol, a, nb);
  // a benzene ring on the group is written c, as in the keys for OBz and Bn (a 4-methylphenyl t, for Ts)
  const kids = heavy(mol, a, nb, from).map((n) => (n.order === 2 ? '=' : n.order === 3 ? '#' : n.order === 1.5 ? ':' : '')
    + (isPhenyl(mol, n.atom, a, nb) ? 'c' : isTolyl(mol, n.atom, a, nb) ? 't' : depth > 5 ? '…' : shapeKey(mol, n.atom, a, nb, depth + 1))).sort();
  const q = mol.atoms[a].charge ? (mol.atoms[a].charge > 0 ? '+' : '-') : '';
  return el + (h ? 'H' + (h > 1 ? h : '') : '') + q + (kids.length ? '(' + kids.join(',') + ')' : '');
}

/** What group this is, whatever its label: the same text for the same atoms and bonds ('c' for phenyl, 'CH3', 'O(CH3)'). */
export const groupKey = (mol: NewmanMol, a: number, from: number, nb = neighbours(mol)): string => (isPhenyl(mol, a, from, nb) ? 'c' : shapeKey(mol, a, from, nb));

/** Common groups by their shape key: how they are written and their A-value (kcal/mol). */
const KNOWN: Record<string, [string, number]> = {
  H: ['H', 0], F: ['F', 0.25], Cl: ['Cl', 0.43], Br: ['Br', 0.38], I: ['I', 0.43],
  OH: ['OH', 0.87], 'O(CH3)': ['OMe', 0.6], 'O(C(=O,CH3))': ['OAc', 0.7], 'O(C(=O,c))': ['OBz', 0.7], NH2: ['NH2', 1.4], 'NH(CH3)': ['NHMe', 1.3], 'N(CH3,CH3)': ['NMe2', 2.1],
  'N+(=O,O-)': ['NO2', 1.1], 'N(=O,O)': ['NO2', 1.1], SH: ['SH', 1.2], 'S(CH3)': ['SMe', 1.0],
  CH3: ['CH3', 1.74], 'CH2(CH3)': ['CH2CH3', 1.79], 'CH(CH3,CH3)': ['iPr', 2.21], 'C(CH3,CH3,CH3)': ['tBu', 4.9],
  'CH2(OH)': ['CH2OH', 1.76], 'CH2(CH2(CH3))': ['CH2CH2CH3', 1.8], 'CH2(Br)': ['CH2Br', 1.79], 'CH2(Cl)': ['CH2Cl', 1.79],
  'C(F,F,F)': ['CF3', 2.4], 'C(#N)': ['CN', 0.2], 'C(#CH)': ['C≡CH', 0.41], 'CH(=CH2)': ['CH=CH2', 1.68],
  'CH(=O)': ['CHO', 0.7], 'C(=O,CH3)': ['Ac', 1.17], 'C(=O,OH)': ['CO2H', 1.35], 'C(=O,O(CH3))': ['CO2Me', 1.27], 'C(=O,O(CH2(CH3)))': ['CO2Et', 1.2],
  'C(=O,NH2)': ['CONH2', 1.6], 'C(=O,O-)': ['CO2−', 2.0], 'Si(CH3,CH3,CH3)': ['SiMe3', 2.5], 'CH2(c)': ['Bn', 1.8],
};

/**
 * More groups by their shape key, for how they are written only (their size is worked out as any other
 * group's). Those on a nitrogen that have a name of their own there are in ON_NITROGEN.
 */
const NAMED: Record<string, string> = {
  'C(=O,c)': 'Bz', 'S(=O,=O,CH3)': 'Ms', 'S(=O,=O,t)': 'Ts', 'S(=O,=O,C(F,F,F))': 'Tf', 'Si(C(CH3,CH3,CH3),CH3,CH3)': 'TBS',
  'N(=N+(=N-))': 'N3', 'N(=C(=O))': 'NCO', 'N(=C(=S))': 'NCS', 'CH2(CH(CH3,CH3))': 'iBu',
};
const ON_NITROGEN: Record<string, string> = { 'C(=O,O(C(CH3,CH3,CH3)))': 'Boc', 'C(=O,O(CH2(c)))': 'Cbz' };

/** The heavy atoms of a group that is one six-membered ring of carbons joined at `a`, with what is on the ring; null for any other group. */
function sixRing(mol: NewmanMol, a: number, from: number, nb: Neighbours): number[] | null {
  if (mol.atoms[a].z !== 6 || !sideOf(mol, a, from, nb)) return null;
  for (const n of heavy(mol, a, nb, from)) {
    const ring = ringThrough(mol, a, n.atom, nb);
    if (ring?.length === 6 && ring.every((x) => mol.atoms[x].z === 6)) return ring;
  }
  return null;
}

/** The rings of a group that its atom `a` is in, one through each bond from it (none for a ring that runs through the bond itself). */
function ringsAt(mol: NewmanMol, a: number, from: number, nb: Neighbours): number[][] {
  if (!sideOf(mol, a, from, nb)) return [];
  return heavy(mol, a, nb, from).flatMap((n) => { const ring = ringThrough(mol, a, n.atom, nb); return ring ? [ring] : []; });
}

/** Is the group an aryl, joined at an aromatic ring of five or six atoms (phenyl, naphthyl, pyridyl, furyl), whatever is on it? */
function isAryl(mol: NewmanMol, a: number, from: number, nb: Neighbours): boolean {
  return ringsAt(mol, a, from, nb).some((ring) => {
    if (ring.length !== 5 && ring.length !== 6) return false;
    // (a double bond drawn in the next ring of a naphthalene counts, so the way its double bonds are drawn doesn't matter; a C=O doesn't)
    const inside = (x: number) => nb[x].some((n) => ring.includes(n.atom) && (n.order === 1.5 || n.order === 2));
    const unsaturated = ring.filter((x) => inside(x) || nb[x].some((n) => n.order === 2 && ringThrough(mol, x, n.atom, nb)));
    const rest = ring.filter((x) => !unsaturated.includes(x));
    if (ring.length === 6) return !rest.length && ring.filter(inside).length >= 4;
    // (furan, pyrrole, thiophene: one atom gives its lone pair)
    return ring.some(inside) && (!rest.length || (rest.length === 1 && [7, 8, 16, 34].includes(mol.atoms[rest[0]].z)));
  });
}

/** Is the group 4-methylphenyl (the p-tolyl of a tosylate)? */
function isTolyl(mol: NewmanMol, a: number, from: number, nb: Neighbours): boolean {
  const ring = isAryl(mol, a, from, nb) ? sixRing(mol, a, from, nb) : null;
  if (!ring) return false;
  const on = ring.flatMap((x, i) => heavy(mol, x, nb, from).filter((n) => !ring.includes(n.atom)).map((n) => ({ i, atom: n.atom })));
  return on.length === 1 && on[0].i === 3 && mol.atoms[on[0].atom].z === 6 && hCount(mol, on[0].atom, nb) === 3;
}

/** Is the group cyclohexyl (C6H11)? */
function isCyclohexyl(mol: NewmanMol, a: number, from: number, nb: Neighbours): boolean {
  const ring = sixRing(mol, a, from, nb);
  return !!ring && ring.every((x) => hCount(mol, x, nb) === (x === a ? 1 : 2));
}

/** A group's short name (Ph, OMe, CO2Me, Boc on a nitrogen), or undefined when it has none here. */
function shortName(mol: NewmanMol, a: number, from: number, nb: Neighbours): string | undefined {
  if (isPhenyl(mol, a, from, nb)) return 'Ph';
  if (!groupAtoms(mol, a, from, nb)) return undefined;
  const key = shapeKey(mol, a, from, nb);
  return (mol.atoms[from].z === 7 ? ON_NITROGEN[key] : undefined) ?? KNOWN[key]?.[0] ?? KNOWN[benzylKey(mol, a, from, nb)]?.[0] ?? NAMED[key]
    ?? (isCyclohexyl(mol, a, from, nb) ? 'Cy' : undefined);
}

/** Is the group a benzene ring (C6H5)? */
function isPhenyl(mol: NewmanMol, a: number, from: number, nb: { atom: number; order: number }[][]): boolean {
  const atoms = groupAtoms(mol, a, from, nb);
  if (!atoms) return false;
  const hv = atoms.filter((x) => mol.atoms[x].z !== 1);
  return hv.length === 6 && hv.every((x) => mol.atoms[x].z === 6 && heavy(mol, x, nb, -1).length === (x === a ? 3 : 2) && nb[x].some((n) => n.order === 1.5 || n.order === 2));
}

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const raised = (n: number): string => String(n).replace(/\d/g, (d) => RAISED[+d]);
const isotopeOf = (mol: NewmanMol, a: number): number => { const m = mol.atoms[a].mass; return m !== undefined && Number.isInteger(m) && m > 0 ? m : 0; };
/** A hydrogen as it is written: D and T for deuterium and tritium (IUPAC Red Book 2005, IR-3.3.2), else H (¹H when it is given its mass). */
const hydrogen = (mol: NewmanMol, a: number): string => {
  const m = isotopeOf(mol, a);
  return m === 2 ? 'D' : m === 3 ? 'T' : (m ? raised(m) : '') + 'H';
};
const hydrogens = (mol: NewmanMol, a: number, nb: Neighbours): number[] => nb[a].filter((n) => mol.atoms[n.atom].z === 1).map((n) => n.atom);
type Neighbours = { atom: number; order: number }[][];

/** The hydrogens on some atoms as a label writes them: H3, HD2, D5. */
function hydrogenText(mol: NewmanMol, hs: number[]): string {
  const n = new Map<string, number>();
  for (const h of hs) { const t = hydrogen(mol, h); n.set(t, (n.get(t) ?? 0) + 1); }
  const place = (t: string) => ['H', 'D', 'T'].indexOf(t);
  return [...n].sort(([p], [q]) => place(p) - place(q)).map(([t, k]) => t + (k > 1 ? k : '')).join('');
}

/** An atom's symbol with its mass number raised before it (IUPAC Red Book 2005, IR-3.2): C, ¹³C. */
const symbolText = (mol: NewmanMol, a: number): string => { const m = isotopeOf(mol, a); return (m ? raised(m) : '') + elementSymbol(mol.atoms[a].z); };

/** An atom and its hydrogens as a label writes them, isotopes included: CH3, CD3, CHD2, ¹³CH3, ¹⁵NH2. */
const atomText = (mol: NewmanMol, a: number, nb: Neighbours): string => symbolText(mol, a) + hydrogenText(mol, hydrogens(mol, a, nb));

/**
 * An atom's charge as a label writes it, never dropped: CO2−, NH3+, O− (one of two or more with raised
 * digits, NH3²⁺ not NH32+, so the number isn't read as the H count).
 */
const chargeText = (mol: NewmanMol, a: number): string => { const c = mol.atoms[a].charge ?? 0; return c ? (Math.abs(c) > 1 ? raised(Math.abs(c)) : '') + (c > 0 ? '+' : '−') : ''; };

/** A labeled benzene ring's formula: C6D5, C6H4D, ¹³C6H5, and with one ¹³C ¹³CC5H5 (the joining atom's kind first). */
function phenylText(mol: NewmanMol, a: number, atoms: number[]): string {
  const cs = atoms.filter((x) => mol.atoms[x].z === 6), n = new Map<string, number>([[symbolText(mol, a), 0]]);
  for (const c of cs) n.set(symbolText(mol, c), (n.get(symbolText(mol, c)) ?? 0) + 1);
  return [...n].map(([t, k]) => t + (k > 1 ? k : '')).join('') + hydrogenText(mol, atoms.filter((x) => mol.atoms[x].z === 1));
}

/** The longest condensed formula a labeled group is written with. */
const MAX_FORMULA = 18;

/**
 * A group with isotopes in it as a condensed formula written from its atoms, each isotope on its own
 * atom: CDO, CO2D, C¹⁸OOH, COCD3, N(CD3)2, CD(CH3)2, C≡CD, CD2Ph. A part with no isotope in it keeps
 * its short name (Ph, Bn, iPr, tBu). Null for a group with another ring in it, or one too long to write.
 */
function isotopeFormula(mol: NewmanMol, a: number, from: number, nb: Neighbours): string | null {
  const atoms = groupAtoms(mol, a, from, nb);
  if (!atoms || atoms.filter((x) => mol.atoms[x].z !== 1).length > MAX_FORMULA) return null;
  const charge = (x: number) => mol.atoms[x].charge ?? 0;
  const single = (x: number) => hydrogens(mol, x, nb).length === 0 && nb[x].length === 1;
  const group = (x: number, prev: number, seen: Set<number>): string | null => {
    if (seen.has(x)) return null;
    const own = groupAtoms(mol, x, prev, nb);
    if (own && isPhenyl(mol, x, prev, nb)) return own.some((y) => isotopeOf(mol, y)) ? phenylText(mol, x, own) : 'Ph';
    if (own && !own.some((y) => isotopeOf(mol, y))) {
      const short = KNOWN[shapeKey(mol, x, prev, nb)]?.[0] ?? KNOWN[benzylKey(mol, x, prev, nb)]?.[0];
      if (short === 'iPr' || short === 'tBu' || short === 'Bn') return short;
    }
    const rest = after(x, prev, seen);
    return rest === null ? null : symbolText(mol, x) + rest;
  };
  /** What follows an atom's symbol (and its count): its hydrogens, charge and groups. */
  const after = (x: number, prev: number, had: Set<number>): string | null => {
    const seen = new Set(had).add(x);
    let kids = heavy(mol, x, nb, prev);
    if (kids.some((k) => k.order === 1.5 || seen.has(k.atom))) return null;
    // an azide: N3, whichever way its double bonds are drawn
    if (mol.atoms[x].z === 7 && kids.length === 1 && mol.atoms[kids[0].atom].z === 7) {
      const mid = kids[0].atom, end = heavy(mol, mid, nb, x);
      if (end.length === 1 && mol.atoms[end[0].atom].z === 7 && single(end[0].atom) && ![x, mid].some((y) => hydrogens(mol, y, nb).length)) {
        const [s0, s1, s2] = [x, mid, end[0].atom].map((y) => symbolText(mol, y));
        return s0 === s1 ? (s1 === s2 ? '3' : '2' + s2) : s1 === s2 ? s1 + '2' : s1 + s2;
      }
    }
    // the =O (and the O− of a nitro group or an N-oxide), written right after the atom: CO, SO2, NO2
    const oxo = kids.filter((k) => mol.atoms[k.atom].z === 8 && single(k.atom) && (k.order === 2 ? !charge(k.atom) : charge(k.atom) === -1 && charge(x) > 0));
    kids = kids.filter((k) => !oxo.includes(k));
    const paired = oxo.filter((k) => k.order === 1).length;
    // (an isocyanide's N+≡C−: NC)
    const ended = kids.find((k) => k.order === 3 && single(k.atom));
    const own = charge(x) - paired - (ended && charge(ended.atom) === -1 && charge(x) > 0 ? 1 : 0);
    const q = own ? (Math.abs(own) > 1 ? raised(Math.abs(own)) : '') + (own > 0 ? '+' : '−') : '';
    const os = new Map<string, number>();
    for (const k of oxo) { const t = symbolText(mol, k.atom); os.set(t, (os.get(t) ?? 0) + 1); }
    const head = hydrogenText(mol, hydrogens(mol, x, nb));
    const oText = () => [...os].map(([t, k]) => t + (k > 1 ? k : '')).join('');
    // the O of an acid or an ester counted with the =O when they are the same isotope: CO2D, SO3H
    if (kids.length === 1 && os.size === 1 && kids[0].order === 1 && mol.atoms[kids[0].atom].z === 8 && os.has(symbolText(mol, kids[0].atom)) && !q) {
      const more = after(kids[0].atom, x, seen);
      return more === null ? null : head + symbolText(mol, kids[0].atom) + (oxo.length + 1) + more;
    }
    const parts = new Map<string, { n: number; halogen: boolean; multiple: boolean }>();
    for (const k of kids) {
      const t = group(k.atom, x, seen);
      if (t === null) return null;
      const halogen = k.order === 1 && single(k.atom) && !charge(k.atom) && [9, 17, 35, 53].includes(mol.atoms[k.atom].z);
      // (no sign before the last atom of a cyano or thiocarbonyl group, nor in an isocyanate, NCO)
      const bare = single(k.atom) ? k.order === 3 || mol.atoms[k.atom].z === 16
        : mol.atoms[x].z === 7 && mol.atoms[k.atom].z === 6 && heavy(mol, k.atom, nb, x).some((o) => o.order === 2 && single(o.atom));
      const text = (k.order === 1 || bare ? '' : k.order === 2 ? '=' : '≡') + (k === ended ? symbolText(mol, k.atom) : t);
      const had2 = parts.get(text);
      if (had2) had2.n++; else parts.set(text, { n: 1, halogen, multiple: k.order > 1 });
    }
    const all = [...parts];
    const halogens = all.filter(([, p]) => p.halogen).map(([t, p]) => t + (p.n > 1 ? p.n : '')).join('');
    const rest = all.filter(([, p]) => !p.halogen);
    // the last group is written with no brackets when there is only one of it: CH(CH3)CD3, C(CH3)=CD2
    const last = rest.filter(([, p]) => p.n === 1).sort(([s, p], [t, r]) => Number(r.multiple) - Number(p.multiple) || t.length - s.length)[0];
    const bracketed = rest.filter((r) => r !== last).map(([t, p]) => `(${t})${p.n > 1 ? p.n : ''}`).join('');
    // (a charge on an atom with several groups goes after them, N(CD3)3+, else right after its hydrogens, ND2+CH3)
    const late = kids.length > 1;
    const before = head + (late ? '' : q) + oText() + halogens + bracketed;
    // (iPr right after a T, CHTiPr, would read as titanium and a propyl group: CHTCH(CH3)2)
    const end = last ? last[0] : '';
    return before + (before.endsWith('T') && end === 'iPr' ? 'CH(CH3)2' : end) + (late ? q : '');
  };
  const text = group(a, from, new Set());
  return text !== null && text.length <= MAX_FORMULA ? text : null;
}

/** Longest condensed formula written on a projection; a longer one ends in R. */
const LONGEST_LABEL = 13;

/** An atom with its hydrogens and charge, as a condensed formula writes it: CH2, NH3+. */
const headText = (mol: NewmanMol, a: number, nb: Neighbours): string => atomText(mol, a, nb) + chargeText(mol, a);

/** What a C=O carbon or an S=O sulfur (no hydrogens) is written as, and the one other group on it: CO and SO2; null for another atom. */
function oxoHead(mol: NewmanMol, a: number, from: number, nb: Neighbours): { head: string; rest: number } | null {
  const kids = heavy(mol, a, nb, from), z = mol.atoms[a].z;
  const oxo = kids.filter((n) => n.order === 2 && mol.atoms[n.atom].z === 8), rest = kids.filter((n) => !oxo.includes(n));
  if (hCount(mol, a, nb) || mol.atoms[a].charge || rest.length !== 1 || rest[0].order !== 1) return null;
  if (z === 6 && oxo.length === 1) return { head: 'CO', rest: rest[0].atom };
  return z === 16 && (oxo.length === 1 || oxo.length === 2) ? { head: oxo.length === 2 ? 'SO2' : 'SO', rest: rest[0].atom } : null;
}

/** A group as a whole condensed formula, its double and triple bonds and its branches with it (CH2CN, NHAc, CONHCH3, CH(OH)CH3); null for one with a ring that has no short name. */
function condensed(mol: NewmanMol, a: number, from: number, nb: Neighbours, depth = 0): string | null {
  const name = shortName(mol, a, from, nb);
  if (name) return name;
  // (a ring without a name comes back to an atom already written: too deep, like a long chain)
  if (depth > 5) return null;
  const go = (x: number, prev: number) => condensed(mol, x, prev, nb, depth + 1);
  const oxo = oxoHead(mol, a, from, nb);
  if (oxo) {
    // an ester: CO2 and the group on its oxygen
    const o = oxo.rest, on = heavy(mol, o, nb, a);
    if (oxo.head === 'CO' && mol.atoms[o].z === 8 && !mol.atoms[o].charge && on.length === 1 && on[0].order === 1) { const t = go(on[0].atom, o); return t && 'CO2' + t; }
    const t = go(o, a);
    // (a sulfinic acid is written S(=O)OH, as SO2H would be read back with its H on the sulfur, and a sulfonic acid SO3H)
    return t && (t === 'OH' && oxo.head !== 'CO' ? (oxo.head === 'SO' ? 'S(=O)OH' : 'SO3H') : oxo.head + t);
  }
  const head = headText(mol, a, nb), kids = heavy(mol, a, nb, from);
  if (!kids.length) return head;
  if (kids.length === 1) {
    const { atom, order } = kids[0], t = order === 1.5 ? null : go(atom, a);
    return t && head + (order === 2 ? '=' : order === 3 ? '≡' : '') + t;
  }
  if (kids.some((n) => n.order !== 1)) return null;
  // branches in brackets, the longest last without; two alike as (CH3)2, or Ph2 and F2
  const texts = kids.map((n) => go(n.atom, a));
  if (texts.some((t) => t === null || /[+−]/.test(t))) return null;
  const count = new Map<string, number>();
  for (const t of texts as string[]) count.set(t, (count.get(t) ?? 0) + 1);
  const parts = [...count].sort(([t, n], [u, m]) => m - n || t.length - u.length || (t < u ? -1 : 1));
  // (the charge of an atom with groups all alike stands after them, as PPh3+ is written)
  const charge = parts.length === 1 ? chargeText(mol, a) : '', alike = charge && head.endsWith(charge);
  return (alike ? head.slice(0, -charge.length) : head) + parts.map(([t, n], i) => (n > 1 ? `${/^[A-Z][a-z]?$/.test(t) ? t : `(${t})`}${n}` : i === parts.length - 1 ? t : `(${t})`)).join('') + (alike ? charge : '');
}

/** How a group is written on the projection: CH3, OH, Ph, CO2Me; a larger one by a condensed formula, R when even that is long. */
export function groupLabel(mol: NewmanMol, a: number, from: number, nb = neighbours(mol)): string {
  if (mol.atoms[a].z === 1) return hydrogen(mol, a);
  const atoms = groupAtoms(mol, a, from, nb);
  const labeled = (x: number) => isotopeOf(mol, x) > 0;
  const head = headText(mol, a, nb);
  if (atoms?.some(labeled)) {
    // (never the plain name of a group that has an isotope in it: when its formula is too long, R* says so)
    const rest = atoms.filter((x) => x !== a && !hydrogens(mol, a, nb).includes(x));
    return isotopeFormula(mol, a, from, nb) ?? head + (rest.length ? (rest.some(labeled) ? 'R*' : 'R') : '');
  }
  // in a ring through the bond: the atom and its hydrogens (CH2)
  if (!atoms) return isPhenyl(mol, a, from, nb) ? 'Ph' : head;
  const name = shortName(mol, a, from, nb);
  if (name) return name;
  const whole = condensed(mol, a, from, nb);
  if (whole && whole.length <= LONGEST_LABEL) return whole;
  // anything else: as much of its start as is a short unbranched chain, then R (Ar for an aromatic ring that isn't a plain phenyl)
  let text = '', prev = from, cur = a;
  for (let i = 0; i < 4; i++) {
    const oxo = oxoHead(mol, cur, prev, nb);
    if (oxo) {
      const o = oxo.rest, ester = oxo.head === 'CO' && mol.atoms[o].z === 8 && !mol.atoms[o].charge;
      const [end, before] = ester ? [heavy(mol, o, nb, cur)[0]?.atom, o] : [o, cur];
      return text + (ester ? 'CO2' : oxo.head) + (end !== undefined && isAryl(mol, end, before, nb) ? 'Ar' : 'R');
    }
    if (isAryl(mol, cur, prev, nb)) return text + 'Ar';
    // (another ring is R from its first atom: a cyclopropyl's CH and an R would leave out one of its bonds. A charged atom keeps its sign)
    if (!mol.atoms[cur].charge && ringsAt(mol, cur, prev, nb).length) return text + 'R';
    text += headText(mol, cur, nb);
    const next = heavy(mol, cur, nb, prev);
    if (!next.length) return text;
    if (next.length > 1 || next[0].order !== 1) break;
    prev = cur; cur = next[0].atom;
  }
  return text + 'R';
}

/**
 * How a group is written, and its SMILES when the label can't be read back. `drawn` is the label it
 * has on the drawing, kept as it is unless the group has isotopes that label doesn't say (an OMe
 * whose O is ¹⁸O): then the group is written from its atoms.
 */
export function groupName(mol: NewmanMol, a: number, from: number, drawn: string | null, nb = neighbours(mol)): { label: string; group?: string } {
  const isotopes = (groupAtoms(mol, a, from, nb) ?? [a]).filter((x) => isotopeOf(mol, x));
  if (drawn !== null && !isotopes.length) return { label: drawn };
  const list = (xs: { z: number; m: number }[]) => xs.map((x) => `${x.z}/${x.m}`).sort().join(',');
  const said = drawn !== null && list((labelGraph(drawn)?.atoms ?? []).filter((x) => x.iso).map((x) => ({ z: x.z, m: x.iso! }))) === list(isotopes.map((x) => ({ z: mol.atoms[x].z, m: isotopeOf(mol, x) })));
  const group = groupSmiles(mol, a, from, nb);
  return { label: said ? drawn : groupLabel(mol, a, from, nb), ...(group ? { group } : {}) };
}

/**
 * A group whose label can't be read back, as SMILES from the atom where it joins (as Contract Label
 * keeps a group). A charged group that groupLabel writes as a condensed formula (NH2+CH3, NH3²⁺, N+R:
 * [NH2+][CH3]): a label reads a charge only at its end and only as a sign after the H count. And a
 * group with isotopes in it, each kept on its atom, D and T as atoms of their own
 * ([N+]([2H])([2H])[2H]), rings included. Undefined for any other group: one written by its known
 * name, a charged one with a ring in it, which stays the generic group it was, and an uncharged
 * atom with only H, D and T (CD3, ¹⁵NH2), which its label and the atom's own mass number say (one with
 * a hydrogen of another given mass, ¹H, can't be read from its label).
 */
export function groupSmiles(mol: NewmanMol, a: number, from: number, nb = neighbours(mol)): string | undefined {
  const atoms = mol.atoms[a].z === 1 ? null : groupAtoms(mol, a, from, nb);
  if (!atoms) return undefined;
  const labeled = atoms.some((x) => isotopeOf(mol, x));
  const hv = atoms.filter((x) => mol.atoms[x].z !== 1);
  const charged = hv.some((x) => mol.atoms[x].charge);
  const told = atoms.every((x) => mol.atoms[x].z !== 1 || [0, 2, 3].includes(isotopeOf(mol, x)));
  if (labeled ? hv.length === 1 && !charged && told : !charged || !!shortName(mol, a, from, nb)) return undefined;
  if (hv.length > (labeled ? 200 : 40)) return undefined;
  // each bond in the group with its order as drawn (a benzene ring's as alternating double bonds)
  const inside = new Set(hv), next = new Map<number, { atom: number; order: number }[]>(hv.map((x) => [x, []]));
  let edges = 0;
  for (const b of mol.bonds) {
    if (!inside.has(b.a) || !inside.has(b.b)) continue;
    if (b.order !== 1 && b.order !== 2 && b.order !== 3) return undefined;
    next.get(b.a)!.push({ atom: b.b, order: b.order });
    next.get(b.b)!.push({ atom: b.a, order: b.order });
    edges++;
  }
  if (!labeled && edges !== hv.length - 1) return undefined;
  if (hv.some((x) => !/^[A-Z][a-z]?$/.test(elementSymbol(mol.atoms[x].z)))) return undefined;
  const sign = (o: number) => (o === 2 ? '=' : o === 3 ? '#' : '');
  // the atoms depth first, each ring closed by a number written on both its ends
  const kidsOf = new Map<number, { atom: number; order: number }[]>(), closures = new Map<number, string[]>(), seen = new Set<number>();
  let rings = 0;
  const visit = (x: number, prev: number): void => {
    seen.add(x);
    const kids: { atom: number; order: number }[] = [];
    kidsOf.set(x, kids);
    for (const n of next.get(x)!) {
      if (n.atom === prev) continue;
      if (!seen.has(n.atom)) { kids.push(n); visit(n.atom, x); continue; }
      // (a ring bond is met from both its ends: numbered once, from the end reached later)
      if (kidsOf.get(n.atom)!.some((k) => k.atom === x) || closed.has(`${n.atom}-${x}`)) continue;
      closed.add(`${x}-${n.atom}`);
      const no = ++rings, digit = no > 9 ? '%' + no : String(no);
      for (const [y, text] of [[x, digit], [n.atom, sign(n.order) + digit]] as const) closures.set(y, [...(closures.get(y) ?? []), text]);
    }
  };
  const closed = new Set<string>();
  visit(a, from);
  if (rings > 99) return undefined;
  const one = (x: number) => {
    const c = mol.atoms[x].charge ?? 0, hs = hydrogens(mol, x, nb), heavyH = hs.filter((h) => isotopeOf(mol, h)), h = hs.length - heavyH.length;
    return ['[' + (isotopeOf(mol, x) || '') + elementSymbol(mol.atoms[x].z) + (h ? 'H' + (h > 1 ? h : '') : '') + (c ? (c > 0 ? '+' : '-') + (Math.abs(c) > 1 ? Math.abs(c) : '') : '') + ']' + (closures.get(x) ?? []).join(''),
      ...heavyH.map((y) => `[${isotopeOf(mol, y)}H]`)];
  };
  const walk = (x: number): string => {
    const [me, ...ds] = one(x);
    const kids = [...ds, ...kidsOf.get(x)!.map((n) => sign(n.order) + walk(n.atom))];
    return me + kids.slice(0, -1).map((k) => '(' + k + ')').join('') + (kids.length ? kids[kids.length - 1] : '');
  };
  return walk(a);
}

/** CH2 joined to a benzene ring: written Bn. */
function benzylKey(mol: NewmanMol, a: number, from: number, nb: { atom: number; order: number }[][]): string {
  const next = heavy(mol, a, nb, from);
  if (mol.atoms[a].z === 6 && hCount(mol, a, nb) === 2 && next.length === 1 && isPhenyl(mol, next[0].atom, a, nb)) return 'CH2(c)';
  return '';
}

/**
 * How big a group is, as its A-value (kcal/mol, from the cyclohexane conformational free
 * energies tabulated by Eliel, Wilen and Mander, Stereochemistry of Organic Compounds, 1994):
 * known groups by value, others by their first atom and how branched it is.
 */
export function groupSize(mol: NewmanMol, a: number, from: number, nb = neighbours(mol)): number {
  const z = mol.atoms[a].z;
  if (z === 1) return 0;
  if (isPhenyl(mol, a, from, nb)) return 2.8;
  const key = shapeKey(mol, a, from, nb);
  const known = KNOWN[key] ?? KNOWN[benzylKey(mol, a, from, nb)];
  if (known) return known[1];
  const branches = heavy(mol, a, nb, from).length;
  if (z === 6) return [1.74, 1.8, 2.2, 4.9][Math.min(3, branches)];
  if (z === 7) return 1.4 + 0.3 * branches;
  if (z === 8) return 0.6 + 0.1 * branches;
  if (z === 16) return 1.0 + 0.1 * branches;
  if (z === 14) return 2.5;
  return 0.5 + 0.2 * branches;
}

// ------------------------------------------------------------------ conformers seen down the bond

/** One picture down the bond: the lowest conformer that gives it, and the share of every conformer that does. */
export interface NewmanConformer {
  view: NewmanView;
  /** kcal/mol above the lowest picture (null when the force field had no energies). */
  energy: number | null;
  /** Share at 25 °C of all the conformers that look like this down the bond (0 to 1). */
  population?: number;
  /** Which of the model's conformers it is. */
  index: number;
  /** The model's shapes could not be relaxed (its method is NOT_RELAXED, conformer-rank.ts). */
  unrelaxed?: true;
}

/** Whether pairs of groups, sorted by name and angle, each sit at the angle `at` to 15°: of the pairs with one name in any order round the circle. */
function samePairs(pairs: { name: string; at: number }[], at: number[]): boolean {
  const near = (x: number, y: number) => Math.abs(((x - y + 540) % 360) - 180) <= 15;
  for (let from = 0; from < pairs.length;) { // bounded: past each name once
    let to = from + 1;
    while (to < pairs.length && pairs[to].name === pairs[from].name) to++; // bounded: by the list
    const n = to - from, first = from;
    // (sorted round the circle, 359° is last and 1° first: any turn of the order that fits)
    if (!Array.from({ length: n }, (_, k) => k).some((k) => Array.from({ length: n }, (_, j) => j).every((j) => near(pairs[first + j].at, at[first + ((j + k) % n)])))) return false;
    from = to;
  }
  return true;
}

/**
 * The model's conformers as they look down the bond `front`→`back`: conformers that differ only
 * away from the bond (a far-off rotamer) give the same picture and are kept once, lowest energy
 * first, their populations added. A picture is the same when every front–back pair of groups
 * (by label) sits at the same angle, to 15° either way, so a methyl turned by 120° is no new picture. A
 * conformer's mirror image, or it with equivalent atoms swapped, can look different down the bond:
 * each form it was found in is looked at, with its part of the population.
 */
export function newmanConformers(mol: NewmanMol, conformers: Conformer[], front: number, back: number, opts: { drawn?: (atom: number) => string | null } = {}): NewmanConformer[] {
  // (by the labels of the pairs of groups, then compared by their angles)
  const seen = new Map<string, { out: NewmanConformer; at: number[] }[]>();
  const order = conformers.map((c, i) => ({ c, i })).sort((p, q) => (p.c.energy ?? 0) - (q.c.energy ?? 0));
  for (const { c, i } of order.flatMap(({ c, i }) => everyForm([c]).map((f) => ({ c: f, i })))) {
    const view = newmanView(mol, c.xyz, front, back, opts);
    const pairs = view.front.flatMap((f) => view.back.map((b) => ({ name: `${f.label}|${b.label}`, at: norm360(b.angle - f.angle) }))).sort((p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : p.at - q.at));
    const key = pairs.map((p) => p.name).join(';'), like = seen.get(key) ?? [];
    const had = like.find((x) => samePairs(pairs, x.at))?.out;
    if (had) { if (had.population !== undefined && c.population !== undefined) had.population += c.population; continue; }
    like.push({ out: { view, energy: c.energy, ...(c.population !== undefined ? { population: c.population } : {}), index: i }, at: pairs.map((p) => p.at) });
    seen.set(key, like);
  }
  const out = [...seen.values()].flat().map((x) => x.out).sort((p, q) => (p.energy ?? 0) - (q.energy ?? 0));
  const e0 = out.find((x) => x.energy !== null)?.energy ?? null;
  for (const x of out) x.energy = x.energy !== null && e0 !== null ? x.energy - e0 : null;
  return out;
}
