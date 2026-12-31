// The two chairs of a substituted cyclohexane and why one is more stable, as it is taught: each axial
// group costs its A-value, neighboring groups that touch cost a gauche interaction, and two groups
// axial on the same side cost a 1,3-diaxial one. The costs are published measurements, each with its
// source, and are only added up; a published measurement of the compound itself is used instead of the
// sum where there is one. Method: Corey and Feiner, J. Org. Chem. 1980, 45, 765 (10.1021/jo01293a002).
//
// No drawing and no page here: chair-svg.ts draws the chairs, ui/chair-panel.ts shows them.

import type { Doc } from '../model';
import { ringsThroughBond } from './aromatic';
import { readMol } from './axial';
import { toMolfile } from './molfile';
import { groupKey, groupLabel, neighbours, type NewmanMol } from './newman';
import { subscriptFormula } from './lab-calc';
import { drawnChair, facesOf, viewRingOf, type ViewRing } from './ring-views';
import { heldGroups } from './move-structure';

export interface Source { by: string; ref: string; doi?: string }
export const SOURCES = {
  booth76: { by: 'Booth and Everett 1976', ref: 'J. Chem. Soc., Chem. Commun. 1976, 278', doi: '10.1039/c39760000278' },
  booth80: { by: 'Booth and Everett 1980', ref: 'J. Chem. Soc., Perkin Trans. 2 1980, 255', doi: '10.1039/p29800000255' },
  schneider78: { by: 'Schneider and Hoppen 1978', ref: 'J. Org. Chem. 1978, 43, 3866', doi: '10.1021/jo00414a017' },
  hirsch67: { by: 'Hirsch 1967', ref: 'Top. Stereochem. 1967, 1, 199' },
  manoharan84: { by: 'Manoharan and Eliel 1984', ref: 'Tetrahedron Lett. 1984, 25, 3267', doi: '10.1016/s0040-4039(01)81359-9' },
  eliel81: { by: 'Eliel and Manoharan 1981', ref: 'J. Org. Chem. 1981, 46, 1959', doi: '10.1021/jo00322a056' },
  della67: { by: 'Della 1967', ref: 'J. Am. Chem. Soc. 1967, 89, 5221', doi: '10.1021/ja00996a024' },
  kitching82: { by: 'Kitching et al. 1982', ref: 'J. Org. Chem. 1982, 47, 5153', doi: '10.1021/jo00147a022' },
  eliel94: { by: 'Eliel, Wilen and Mander 1994', ref: 'Stereochemistry of Organic Compounds, Wiley' },
  manoharan83: { by: 'Manoharan and Eliel 1983', ref: 'Tetrahedron Lett. 1983, 24, 453', doi: '10.1016/s0040-4039(00)81435-5' },
  allinger61: { by: 'Allinger and Miller 1961', ref: 'J. Am. Chem. Soc. 1961, 83, 2145', doi: '10.1021/ja01470a024' },
  booth83: { by: 'Booth and Grindley 1983', ref: 'J. Chem. Soc., Chem. Commun. 1983, 1013', doi: '10.1039/c39830001013' },
  freitas05: { by: 'Freitas et al. 2005', ref: 'Spectrochim. Acta A 2005, 61, 1771', doi: '10.1016/j.saa.2004.07.007' },
  pihlaja74: { by: 'Pihlaja 1974', ref: 'J. Chem. Soc., Perkin Trans. 2 1974, 890', doi: '10.1039/p29740000890' },
  gill05: { by: 'Gill et al. 2005', ref: 'J. Org. Chem. 2005, 70, 10726', doi: '10.1021/jo051654z' },
} as const satisfies Record<string, Source>;
export type SourceId = keyof typeof SOURCES;

/** "Booth and Everett 1976, J. Chem. Soc., Chem. Commun. 1976, 278." */
export const cite = (id: SourceId): string => `${SOURCES[id].by}, ${SOURCES[id].ref}.`;

interface AValue {
  /** kcal/mol: how much more stable the equatorial group is. */
  a: number;
  src: SourceId;
  /** The value in a solvent that hydrogen-bonds, where it differs. */
  protic?: number;
  /** The published values' own spread, where they disagree by more than about 0.1. */
  range?: [number, number];
}

/** Published A-values (kcal/mol) by groupKey (newman.ts). */
export const A_VALUES: Readonly<Record<string, AValue>> = {
  CH3: { a: 1.74, src: 'booth76' },
  'CH2(CH3)': { a: 1.79, src: 'booth80' },
  'CH(CH3,CH3)': { a: 2.21, src: 'booth80' },
  'C(CH3,CH3,CH3)': { a: 4.9, src: 'manoharan84', range: [4.7, 4.9] },
  c: { a: 2.9, src: 'eliel81', range: [2.7, 2.9] },
  'CH(=CH2)': { a: 1.68, src: 'eliel81', range: [1.5, 1.7] },
  'C(#CH)': { a: 0.515, src: 'schneider78' },
  'C(#N)': { a: 0.21, src: 'schneider78' },
  'C(F,F,F)': { a: 2.5, src: 'della67', range: [2.4, 2.5] },
  'Si(CH3,CH3,CH3)': { a: 2.5, src: 'kitching82' },
  F: { a: 0.36, src: 'schneider78', range: [0.25, 0.42] },
  Cl: { a: 0.507, src: 'schneider78', range: [0.5, 0.64] },
  Br: { a: 0.485, src: 'schneider78', range: [0.48, 0.67] },
  I: { a: 0.49, src: 'schneider78', range: [0.47, 0.61] },
  OH: { a: 0.52, protic: 0.87, src: 'hirsch67' },
  'O(CH3)': { a: 0.75, src: 'schneider78', range: [0.55, 0.75] },
  'O(C(=O,CH3))': { a: 0.785, src: 'schneider78', range: [0.68, 0.87] },
  'N+(=O,O-)': { a: 1.13, src: 'schneider78' },
  'N(=O,=O)': { a: 1.13, src: 'schneider78' },
  'C(=O,OH)': { a: 1.35, src: 'hirsch67' },
  'C(=O,O(CH3))': { a: 1.27, src: 'eliel94', range: [1.2, 1.3] },
  'CH(=O)': { a: 0.7, src: 'eliel94', range: [0.56, 0.8] },
  NH2: { a: 1.6, src: 'eliel94', range: [1.2, 1.7] },
};

/** Costs of two groups beside each other (gauche) and on the same side two apart (1,3-diaxial), kcal/mol, by pairKey. */
export const GAUCHE: Readonly<Record<string, { v: number; src: SourceId }>> = { 'CH3|CH3': { v: 0.74, src: 'manoharan83' } };
/** The measured CH₃/CH₃ 1,3-diaxial cost, and the CH₃/H one it takes the place of (twice: half of methyl's A-value each). */
export const DIAXIAL_ME = 3.7, ME_H = 0.87;
/** What is added for a 1,3-diaxial pair on top of the two groups' A-values. */
export const DIAXIAL: Readonly<Record<string, { v: number; src: SourceId }>> = { 'CH3|CH3': { v: DIAXIAL_ME - 2 * ME_H, src: 'allinger61' } };
/** How far a twist-boat cyclohexane is above the chair at 25 °C (kcal/mol). */
export const TWIST_BOAT = 5.1;
/** Both chairs costing more than this are said to be near it (a margin chosen here, not a published one). */
const NEAR_TWIST = 4;

const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * A compound whose own chairs have been measured. `on`: each group's place round the ring, what it is, and
 * whether it is up (any numbering of the ring matches). `axial`: the groups axial in the more stable chair.
 */
interface Measured { on: [number, string, boolean][]; in?: string; by: number; pm?: number; axial: string[]; src: SourceId; note: string }
export const MEASURED: readonly Measured[] = [
  { on: [[0, 'CH3', true], [1, 'CH3', false]], by: 2.58, pm: 0.05, axial: [], src: 'booth83', note: 'Carbon-13 NMR, 195 to 240 K.' },
  { on: [[0, 'CH3', true], [0, 'c', false]], by: 0.32, pm: 0.04, axial: ['c'], src: 'eliel81', note: 'Low-temperature NMR, about −100 °C. The methyl group forces an equatorial phenyl to rotate into a strained position, which adding the two A-values cannot show.' },
  { on: [[0, 'Br', true], [1, 'Br', false]], in: 'CCl₄', by: 0.93, axial: ['Br', 'Br'], src: 'freitas05', note: 'NMR couplings and solvation theory. The two C–Br dipoles repel when both are equatorial.' },
  { on: [[0, 'Br', true], [1, 'Br', false]], in: 'DMSO', by: 0.05, axial: [], src: 'freitas05', note: 'NMR couplings and solvation theory.' },
];
/** cis-1,4-Di-tert-butylcyclohexane: found mostly as a twist-boat. */
const TWISTED: Measured['on'] = [[0, 'C(CH3,CH3,CH3)', true], [3, 'C(CH3,CH3,CH3)', true]];

// ------------------------------------------------------------------ reading the ring

export interface ChairGroup {
  /** Its first atom in the drawing, and the ring atom it is on. */
  id: number; at: number;
  /** Place round the ring, 0 to 5, clockwise seen from the face the reader sees. */
  pos: number;
  /** The carbon's number. */
  loc: number;
  key: string;
  /** The key, with what it leaves out that makes two groups differ: isotopes, a long chain's length, and which group it is when it has wedges of its own. */
  like: string;
  /** As it is written (CH3, OMe). */
  label: string;
  /** On the face toward the reader (a wedge on the flat ring; up in a chair). */
  up: boolean;
}

export interface ChairRing {
  ring: ViewRing;
  /** Ring atoms by place, clockwise, and each place's carbon number. */
  atoms: number[];
  loc: number[];
  groups: ChairGroup[];
  /** The chair it is drawn as: 0 where a group up on an even place is axial, 1 the other one, null drawn flat. */
  drawn: 0 | 1 | null;
  /**
   * The drawing doesn't say which faces the groups are on relative to each other. `pair`: there are just two
   * such carbons with a group each, so it is cis or trans.
   */
  unknown?: { pair: boolean };
  /** What the reader said it is, where the drawing doesn't show it. */
  relation?: 'cis' | 'trans';
}

/** The most atoms of a structure looked through for its rings (in a bigger one, only those selected), and the most in all. */
const MOST_ATOMS = 400, MOST_IN_ALL = 2000;

/** A ring as text, whichever of its atoms it was found from. */
export const ringId = (r: readonly number[]): string => [...r].sort((p, q) => p - q).join();

/** The six-membered rings the selection is about, each by its atoms: those selected whole, else those touched, else every one in the structures. */
export function chairRings(doc: Doc, atoms: ReadonlySet<number>): number[][] {
  const done = new Set<number>(), looked = new Set<number>(), out = new Map<string, number[]>();
  let left = MOST_IN_ALL;
  for (const first of atoms) {
    if (!doc.atoms.has(first) || done.has(first)) continue;
    const frag = doc.fragmentOf(first);
    for (const id of frag) done.add(id);
    for (const id of frag.size > MOST_ATOMS ? [...atoms].filter((x) => frag.has(x)) : frag) {
      if (left-- <= 0) break;
      for (const bid of doc.adj.get(id) ?? []) {
        if (looked.has(bid)) continue;
        looked.add(bid);
        if (doc.bonds.get(bid)!.order !== 1) continue;
        for (const r of ringsThroughBond(doc, bid, 6, (e) => e.order === 1)) if (r.length === 6 && !out.has(ringId(r))) out.set(ringId(r), r);
      }
    }
  }
  const all = [...out.values()];
  const whole = all.filter((r) => r.every((id) => atoms.has(id)));
  if (whole.length) return whole;
  const touched = all.filter((r) => r.some((id) => atoms.has(id)));
  return touched.length ? touched : all;
}

/** The structure's atoms and bonds with every hydrogen, as groupKey reads them, and where each drawn bond's ends are in it. */
function molOf(doc: Doc, frag: ReadonlySet<number>): { mol: NewmanMol; iso: number[]; at: Map<number, [number, number]> } | null {
  const ex = toMolfile(doc, frag);
  const m = readMol(ex.molblock);
  if (!m) return null;
  const mol: NewmanMol = {
    atoms: m.atoms.map((a) => ({ z: a.z, charge: a.charge })),
    bonds: m.bonds.map((b) => ({ a: b.a, b: b.b, order: b.order === 4 ? 1.5 : b.order })),
  };
  m.atoms.forEach((a, i) => { for (let k = 0; k < a.h; k++) { mol.bonds.push({ a: i, b: mol.atoms.length, order: 1 }); mol.atoms.push({ z: 1, charge: 0 }); } });
  return { mol, iso: m.atoms.map((a) => a.iso), at: ex.bondAt };
}

/**
 * A number for each atom, the same for two whose groups are the same to the last atom, with the ring's atoms
 * left out: told apart by element, charge and isotope, then by what each is bonded to, until that tells no more apart.
 */
function classesOf(mol: NewmanMol, iso: readonly number[], ring: ReadonlySet<number>, nb: { atom: number; order: number }[][]): (atom: number) => number {
  const number = (texts: string[]): number[] => { const of = new Map<string, number>(); return texts.map((t) => { if (!of.has(t)) of.set(t, of.size); return of.get(t)!; }); };
  let now = number(mol.atoms.map((a, i) => (ring.has(i) ? 'ring' : `${a.z},${a.charge},${iso[i] ?? 0}`))), count = new Set(now).size;
  // (each round tells more apart, so there are at most as many as there are atoms)
  for (let round = 0; round < mol.atoms.length; round++) {
    const next = number(now.map((c, i) => (ring.has(i) ? 'ring' : `${c}:${nb[i].map((n) => `${n.order}/${now[n.atom]}`).sort().join()}`))), more = new Set(next).size;
    now = next;
    if (more <= count) break;
    count = more;
  }
  return (atom) => now[atom];
}

/** Has the group a stereocenter or an E or Z double bond of its own? Whether two such groups are the same, or mirror images, isn't worked out: each counts as one of its own. */
function ownStereo(doc: Doc, s: { first: number; bond: number; branch: readonly number[] }): boolean {
  const bonds = (id: number) => [...(doc.adj.get(id) ?? [])];
  return s.branch.some((id) => bonds(id).some((x) => {
    const e = doc.bonds.get(x)!;
    if (/wedge|wavy/i.test(e.display)) return x !== s.bond || (e.a1 === s.first && bonds(s.first).length > 2);
    return e.order === 2 && bonds(e.a1).length > 1 && bonds(e.a2).length > 1 && !doc.ringThroughBond(x);
  }));
}

/** Groups named first when a ring is numbered, as its name would be: an acid, an ester, an amide, a nitrile, an aldehyde, an alcohol, an amine. */
const SUFFIX = [/^C\(=O,OH\)$/, /^C\(=O,O\(/, /^C\(=O,N/, /^C\(#N\)$/, /^CH\(=O\)$/, /^OH$/, /^NH2$/];
/** The other groups' names as substituents, for their order in the alphabet (tert- doesn't count in it). */
const NAMES: Readonly<Record<string, string>> = {
  CH3: 'methyl', 'CH2(CH3)': 'ethyl', 'CH(CH3,CH3)': 'isopropyl', 'C(CH3,CH3,CH3)': 'butyl', c: 'phenyl', 'CH(=CH2)': 'ethenyl', 'C(#CH)': 'ethynyl', 'C(#N)': 'cyano',
  'C(F,F,F)': 'trifluoromethyl', 'Si(CH3,CH3,CH3)': 'trimethylsilyl', F: 'fluoro', Cl: 'chloro', Br: 'bromo', I: 'iodo', OH: 'hydroxy', 'O(CH3)': 'methoxy',
  'O(C(=O,CH3))': 'acetyloxy', 'N+(=O,O-)': 'nitro', 'N(=O,=O)': 'nitro', 'CH(=O)': 'formyl', NH2: 'amino',
};
const nameOf = (g: { key: string; label: string }): string => (Object.prototype.hasOwnProperty.call(NAMES, g.key) ? NAMES[g.key] : g.label.toLowerCase());

/** The carbons numbered: the lowest numbers for the group its name ends in, then for every group, then in the order of the groups' names. */
function numbering(on: { pos: number; key: string; label: string }[]): number[] {
  const main = SUFFIX.find((k) => on.some((g) => k.test(g.key)));
  let best: { rank: string; loc: number[] } | null = null;
  for (let start = 0; start < 6; start++) for (const dir of [1, -1]) {
    const loc = [0, 1, 2, 3, 4, 5].map((p) => ((dir * (p - start)) % 6 + 6) % 6 + 1);
    const nums = (gs: typeof on) => gs.map((g) => loc[g.pos]).sort().join('');
    const rank = [nums(on.filter((g) => main?.test(g.key))), nums(on), [...on].sort((a, b) => (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0)).map((g) => loc[g.pos]).join('')].join(' ');
    if (!best || rank < best.rank) best = { rank, loc };
  }
  return best!.loc;
}

/**
 * The cyclohexane ring with these atoms as its two chairs are drawn, or why it can't be. `relation`: what
 * the reader said it is, for two groups the drawing doesn't show as cis or trans.
 */
export function readChair(doc: Doc, ringAtoms: Iterable<number>, relation?: 'cis' | 'trans' | null): { chair: ChairRing } | { why: string } {
  const got = viewRingOf(doc, ringAtoms);
  if ('why' in got) return { why: got.why };
  const vr = got.ring;
  const odd = vr.ring.map((id) => doc.atoms.get(id)!).find((a) => a.z !== 6 || a.charge || a.radical || a.label);
  if (odd) return { why: 'A-values are measured on cyclohexane, so they don’t apply to a ring with another atom, a charge, a radical or a label in it.' };
  const frag = doc.fragmentOf(vr.ring[0]);
  // (brackets round the whole of it, as a salt's, say how many of it there are)
  if (heldGroups(doc).some((g) => g.inner.some((id) => frag.has(id)) && ![...frag].every((id) => g.inner.includes(id)))) return { why: 'A chair can’t show a part repeated in brackets. Draw the repeated part out.' };
  const m = molOf(doc, frag);
  if (!m) return { why: 'This structure can’t be read. Check its bonds and labels.' };
  const faces = facesOf(doc, vr);
  // clockwise on the page, so that toward the reader is up
  const pts = vr.ring.map((id) => doc.atoms.get(id)!);
  const cw = pts.reduce((s, p, i) => { const q = pts[(i + 1) % 6]; return s + p.x * q.y - q.x * p.y; }, 0) >= 0;
  const place = (i: number) => (cw ? i : (6 - i) % 6);
  const nb = neighbours(m.mol), inRing = new Set(vr.ring);
  const alike = classesOf(m.mol, m.iso, new Set([...m.at].flatMap(([id, ends]) => { const b = doc.bonds.get(id); return b && inRing.has(b.a1) && inRing.has(b.a2) ? ends : []; })), nb);
  const groups: Omit<ChairGroup, 'loc'>[] = [], sides: number[] = [];
  for (const s of vr.subs) {
    const a = doc.atoms.get(s.first)!;
    if (a.z === 1 && !a.label) continue;
    const ends = m.at.get(s.bond), b = doc.bonds.get(s.bond)!;
    if (!ends || b.order !== 1) return { why: b.order === 1 ? 'A group on this ring can’t be read.' : 'A-values are for a ring whose carbons are all sp³: this one has a double bond on it, which changes the ring’s shape.' };
    const [me, from] = b.a1 === s.first ? ends : [ends[1], ends[0]];
    const label = a.label && s.branch.length === 1 ? a.label : groupLabel(m.mol, me, from, nb);
    // (R1 and R2 are two groups, though neither says which)
    const shape = groupKey(m.mol, me, from, nb), key = shape.includes('*') ? `${shape}:${s.branch.map((id) => doc.atoms.get(id)?.label ?? '').filter(Boolean).join()}` : shape;
    groups.push({ id: s.first, at: s.at, pos: place(vr.ring.indexOf(s.at)), key, like: [key, alike(me), ownStereo(doc, s) ? s.first : ''].join('~'), label, up: false });
    sides.push((faces.get(s.first) ?? 0) * (cw ? 1 : -1));
  }
  // the carbons whose two sides differ: only these say anything of up and down
  const here = (pos: number) => groups.map((_, i) => i).filter((i) => groups[i].pos === pos);
  const same = (is: number[]) => is.length === 2 && groups[is[0]].like === groups[is[1]].like;
  const told = [0, 1, 2, 3, 4, 5].map(here).filter((is) => is.length);
  const sided = told.filter((is) => !same(is));
  const vague = sided.filter((is) => is.some((i) => !sides[i]));
  const pair = sided.length === 2 && sided.every((is) => is.length === 1);
  let unknown: ChairRing['unknown'], said: ChairRing['relation'];
  if (vague.length && sided.length > 1) {
    if (pair && relation) { said = relation; const [p] = sided[0], [q] = sided[1]; sides[p] = sides[p] || (sides[q] ? sides[q] * (relation === 'cis' ? 1 : -1) : 1); sides[q] = sides[p] * (relation === 'cis' ? 1 : -1); }
    else unknown = { pair };
  }
  for (const is of told) {
    const [i, j] = is;
    if (!sides[i]) sides[i] = -(sides[j] ?? 0) || 1;
    if (j !== undefined && (!sides[j] || sides[j] === sides[i])) sides[j] = -sides[i];
  }
  groups.forEach((g, i) => { g.up = sides[i] > 0; });
  const loc = numbering(groups);
  const atoms: number[] = [];
  vr.ring.forEach((id, i) => { atoms[place(i)] = id; });
  // (the ring's first atom is at place 0 either way round)
  const ax = drawnChair(doc, vr), drawn = ax === null ? null : ax * (cw ? 1 : -1) > 0 ? 0 : 1;
  groups.sort((a, b) => loc[a.pos] - loc[b.pos]);
  return { chair: { ring: vr, atoms, loc, groups: groups.map((g) => ({ ...g, loc: loc[g.pos] })), drawn, ...(unknown ? { unknown } : {}), ...(said ? { relation: said } : {}) } };
}

/** Is the bond up (or down) from this place axial in chair 0 or 1? Axial bonds point up and down by turns; a ring flip changes every one. */
export const isAxial = (chair: number, pos: number, up: boolean): boolean => ((pos % 2 === 0) === up) === (chair === 0);

// ------------------------------------------------------------------ comparing arrangements

type Place = [pos: number, key: string, up: boolean];
const placesOf = (r: ChairRing): Place[] => r.groups.map((g) => [g.pos, g.key, g.up]);
/** Each way one arrangement of groups fits on another: the ring turned, taken the other way round (its mirror image has the same energies) or turned over. */
function* fits(a: readonly Place[], b: readonly Place[]): Generator<{ swaps: boolean }> {
  if (a.length !== b.length) return;
  const text = (p: readonly Place[]) => p.map((x) => x.join()).sort().join(';');
  const want = text(b);
  for (let turn = 0; turn < 6; turn++) for (const dir of [1, -1]) for (const over of [false, true]) {
    if (text(a.map(([p, k, up]): Place => [((dir * p + turn) % 6 + 6) % 6, k, up !== over])) === want) yield { swaps: (turn % 2 === 1) !== over };
  }
}
/** Are the two chairs the same, or mirror images, so that they have the same energy whatever the groups cost? */
export function sameChairs(r: ChairRing): boolean {
  const p = r.groups.map((g): Place => [g.pos, g.like, g.up]);
  for (const f of fits(p, p)) if (f.swaps) return true;
  return false;
}
const isCompound = (r: ChairRing, on: readonly Place[]): boolean => !fits(placesOf(r), on).next().done;

// ------------------------------------------------------------------ the sum

export type Confidence = 'high' | 'medium' | 'low';
export interface CostRow {
  /** What a value typed over it is kept under. */
  key: string;
  kind: 'axial' | 'gauche' | 'diaxial';
  /** Places in `groups`: one, or the two that touch. */
  of: number[];
  /** kcal/mol in each chair; null: it costs something here that nobody has measured. */
  cost: [number | null, number | null];
  src?: SourceId;
  range?: [number, number];
}
export interface ChairWork {
  rows: CostRow[];
  total: [number, number];
  /** How much chair 1 is more stable than chair 0 by the sum (kcal/mol); null with a group of no known A-value. */
  sum: number | null;
  /** The same as measured on this compound. */
  measured?: { diff: number; pm?: number; src: SourceId; note: string; in?: string };
  /** What to go by: the measurement, else the sum. */
  diff: number | null;
  /** The two chairs are the same or mirror images. */
  equal: boolean;
  /** The sum picks the other chair than the measurement does. */
  disagrees: boolean;
  confidence: Confidence;
  /** Why the sum is as good as that, in sentences. */
  why: string[];
  /** Both chairs are about as strained as a twist-boat. */
  twist: boolean;
  /** cis-1,4-di-tert-butylcyclohexane, seen as a twist-boat. */
  twistSeen: boolean;
  /** Groups (labels) with no A-value. */
  missing: string[];
  /** The solvents there are different values for. */
  solvents: string[];
  solvent: string;
}

/** Groups with a dipole that acts on another one's. */
const isPolar = (key: string): boolean => /^(?:F|Cl|Br|I|O|N|S(?!i)|P|C\(#N|C\(=O|CH\(=O|C\(F)/.test(key);
/** How far apart published values may be and the sum still count as high confidence. */
const NARROW = 0.2;
const TYPED = 'The sum uses a value you typed, so it is only as good as that value.';
/** Estimates, not published: about how far such sums are from the measured compounds here. */
const PLUS_MINUS: Record<Confidence, number | null> = { high: 0.2, medium: 0.5, low: null };
export const plusMinus = (c: Confidence): number | null => PLUS_MINUS[c];

/** What each chair costs and how far to trust it. `own`: values typed over the published ones, by row key. */
export function chairWork(r: ChairRing, o: { solvent?: string; own?: Readonly<Record<string, number>> } = {}): ChairWork {
  const own = o.own ?? {}, g = r.groups;
  const typed = (key: string): number | undefined => (Object.prototype.hasOwnProperty.call(own, key) ? own[key] : undefined);
  const known = (key: string): AValue | undefined => (Object.prototype.hasOwnProperty.call(A_VALUES, key) ? A_VALUES[key] : undefined);
  const measuredHere = MEASURED.filter((m) => isCompound(r, m.on));
  const solvents = measuredHere.some((m) => m.in) ? measuredHere.flatMap((m) => (m.in ? [m.in] : [])) : g.some((x) => known(x.key)?.protic !== undefined) ? ['Aprotic', 'Protic'] : [];
  const solvent = solvents.includes(o.solvent ?? '') ? o.solvent! : solvents[0] ?? '';
  const rows: CostRow[] = [], why: string[] = [], missing: string[] = [];
  const say = (t: string) => { if (!why.includes(t)) why.push(t); };
  let level = 0, edited = false;
  const atLeast = (n: number) => { level = Math.max(level, n); };
  const both = (f: (chair: number) => boolean, v: number | null): [number | null, number | null] => [f(0) ? v : 0, f(1) ? v : 0];
  g.forEach((x, i) => {
    const key = `a:${x.key}`, k = known(x.key), t = typed(key);
    const v = t ?? (k ? (solvent === 'Protic' && k.protic !== undefined ? k.protic : k.a) : null);
    if (t !== undefined) { edited = true; atLeast(1); say(TYPED); }
    if (v === null && !missing.includes(x.label)) missing.push(x.label);
    rows.push({ key, kind: 'axial', of: [i], cost: both((c) => isAxial(c, x.pos, x.up), v), ...(k ? { src: k.src, ...(k.range ? { range: k.range } : {}) } : {}) });
    if (t === undefined && k?.range && k.range[1] - k.range[0] > NARROW + 1e-9) { atLeast(1); say(`Published A-values for ${subscriptFormula(x.label)} run from ${k.range[0]} to ${k.range[1]} kcal/mol, partly because the solvent matters.`); }
  });
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    const a = g[i], b = g[j], apart = Math.min((a.pos - b.pos + 6) % 6, (b.pos - a.pos + 6) % 6), pk = pairKey(a.key, b.key);
    const bothAxial = (c: number) => isAxial(c, a.pos, a.up) && isAxial(c, b.pos, b.up);
    if (apart === 0) { atLeast(2); say('Two groups on one carbon get in each other’s way, so their A-values don’t simply add.'); }
    // (two neighbors both axial point opposite ways, 180° apart: any other way they are 60° apart and touch)
    const kind = apart === 1 ? 'gauche' : apart === 2 && (bothAxial(0) || bothAxial(1)) ? 'diaxial' : null;
    if (!kind) continue;
    const table = kind === 'gauche' ? GAUCHE : DIAXIAL, k = Object.prototype.hasOwnProperty.call(table, pk) ? table[pk] : undefined;
    const key = `${kind}:${pk}`, t = typed(key), v = t ?? k?.v ?? null;
    if (t !== undefined) { edited = true; say(TYPED); }
    rows.push({ key, kind, of: [i, j], cost: both((c) => (kind === 'gauche' ? !bothAxial(c) : bothAxial(c)), v), ...(k ? { src: k.src } : {}) });
    if (v === null) { atLeast(2); say(`There is no measured cost for ${subscriptFormula(a.label)} ${kind === 'gauche' ? 'beside' : 'and'} ${subscriptFormula(b.label)}${kind === 'gauche' ? '' : ' both axial on the same side'}, so nothing is added for it.`); }
    else { atLeast(1); say(kind === 'gauche' ? 'Neighboring groups touch, so the sum uses a gauche cost as well as A-values.' : 'The sum uses a 1,3-diaxial cost as well as A-values.'); }
  }
  if (g.filter((x) => isPolar(x.key)).length > 1) { atLeast(2); say('Two polar groups attract or repel each other, and the balance changes with the solvent.'); }
  if (missing.length) { atLeast(2); say(`There is no published A-value for ${missing.map(subscriptFormula).join(', ')}.`); }
  const total = [0, 1].map((c) => rows.reduce((s, x) => s + (x.cost[c] ?? 0), 0)) as [number, number];
  const equal = sameChairs(r);
  const twist = !missing.length && Math.min(...total) > NEAR_TWIST;
  if (equal) { level = 0; why.length = 0; say(g.length ? 'The ring flip gives the same chair or its mirror image, so the energies are equal whatever the groups cost.' : 'With no groups on the ring, the two chairs are the same.'); }
  if (twist) { level = 2; say(`Both chairs are strained by nearly as much as a twist-boat, about ${TWIST_BOAT} kcal/mol above an unstrained chair at 25 °C, so the ring may not be a chair at all.`); }
  if (!why.length) say(g.length > 1 ? 'The groups are too far apart to touch and at most one is polar, so their A-values add well.' : 'With one group, the difference is its measured A-value.');
  const sum = equal ? 0 : missing.length ? null : total[0] - total[1];
  const m = edited ? undefined : measuredHere.find((x) => !x.in || x.in === solvent);
  let measured: ChairWork['measured'];
  if (m) {
    const axial = (c: number) => g.filter((x) => isAxial(c, x.pos, x.up)).map((x) => x.key).sort().join();
    measured = { diff: axial(1) === [...m.axial].sort().join() ? m.by : -m.by, src: m.src, note: m.note, ...(m.pm ? { pm: m.pm } : {}), ...(m.in ? { in: m.in } : {}) };
  }
  return {
    rows, total, sum, equal, twist, missing, solvents, solvent, why, twistSeen: isCompound(r, TWISTED),
    ...(measured ? { measured } : {}), diff: measured ? measured.diff : sum,
    disagrees: !!measured && sum !== null && sum * measured.diff < 0,
    confidence: (['high', 'medium', 'low'] as const)[level],
  };
}

/** The gas constant (kcal/(mol K)), from R = 8.314462618 J/(mol K) (CODATA 2018) and 4.184 J to the calorie. */
const R_KCAL = 8.314462618e-3 / 4.184;
/** The share (0 to 1) of chair 1 at equilibrium when it is more stable by `diff` kcal/mol, at `celsius`. */
export const shareOf = (diff: number, celsius = 25): number => 1 / (1 + Math.exp(-diff / (R_KCAL * (celsius + 273.15))));
/** "93%", ">99%", "<1%". */
export const percent = (x: number): string => (x > 0.995 ? '>99%' : x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);

/** A label in pieces: its counts as subscripts, a charge at its end raised, and the italic prefix of t-Bu and i-Pr. */
export function labelPieces(label: string): { text: string; sub?: boolean; sup?: boolean; italic?: boolean }[] {
  const alkyl = /^([nist])-?(Bu|Pr)$/.exec(label);
  if (alkyl) return [{ text: alkyl[1], italic: true }, { text: `-${alkyl[2]}` }];
  const charge = label.length > 1 && /[+−-]$/.test(label) ? label.slice(-1) : '', rest = charge ? label.slice(0, -1) : label;
  return [...[...rest.matchAll(/\d+|\D+/g)].map((m) => (/^\d/.test(m[0]) && m.index > 0 ? { text: m[0], sub: true } : { text: m[0] })), ...(charge ? [{ text: charge.replace('-', '−'), sup: true }] : [])];
}
