// Why one compound's pKa differs from another's: the reasons a first organic course teaches, found
// from the two structures. The value itself comes from elsewhere (a measured one, or an estimate);
// this only explains the difference, and says so when it can't.
//
// The classes are the usual ones (Klein, Organic Chemistry, 3rd ed., ch. 3 and 22; Anslyn and
// Dougherty, Modern Physical Organic Chemistry, section 5.4): the atom that bears the charge,
// resonance, induction, the orbital that holds the electrons, aromaticity, a charge nearby, an
// internal hydrogen bond, and solvation. For an acid they are effects on its conjugate base. For a
// base (whose value is its conjugate acid's) they are effects on the free base's lone pair, or on
// the protonated form where that is what is stabilized.
//
// Two rules hold throughout: a reason is never given for the opposite of the difference shown, and
// a difference no reason accounts for is reported as unexplained.

import { HAMMETT } from '../kb/hammett';
import { AMINE_INC, G, SIGMA } from './pka';

export type FactorClass = 'atom' | 'resonance' | 'induction' | 'orbital' | 'aromaticity' | 'charge' | 'hydrogen bond' | 'solvation';

/** A compound with one acidic hydrogen or one basic atom singled out. */
export interface PkaSubject {
  name: string;
  /** RDKit JSON of the neutral compound (an acid with its hydrogen, a base without the extra one). */
  json: string;
  /** The atom that loses or takes the hydrogen. */
  atom: number;
  pka: number;
  /** An estimate's range. A shift that may be zero within it is not explained as if it were certain. */
  range?: { low: number; high: number };
}

export interface Factor {
  cls: FactorClass;
  effect: 'lowers' | 'raises';
  /** About how much, in pKa units: only for putting reasons in order, never shown. */
  size: number;
  text: string;
  /** Atoms of the explained compound that do it, for marking them on the drawing. */
  atoms: number[];
  /** Bond dipoles that do it, each from its positive end to its negative one. */
  dipoles?: [number, number][];
  /** What to draw for it: the conjugate base's structures (`spread`), or the protonated form. */
  show?: 'spread' | 'protonated';
}

export interface Explanation {
  verdict: 'explained' | 'partly' | 'competing' | 'close' | 'same' | 'unexplained';
  /** The classes at work, strongest first. */
  classes: FactorClass[];
  summary: string;
  /** Reasons for the difference shown, strongest first. */
  reasons: Factor[];
  /** Effects that work the other way. */
  against: Factor[];
  /** Atoms of the explained compound that share the charge (or the lone pair), the site included. */
  shared: number[];
}

type Kind = 'acid' | 'base';

// -------------------------------------------------------------------------- the structure

interface Graph {
  z: number[]; hs: number[]; chg: number[];
  nb: { to: number; bo: number }[][];
  arom: Set<number>;
  rings: number[][];
}

function graphOf(json: string): Graph {
  const j = JSON.parse(json);
  const d = j.defaults ?? {}, m = j.molecules[0];
  const n = m.atoms.length;
  const g: Graph = {
    z: m.atoms.map((a: { z?: number }) => a.z ?? d.atom?.z ?? 6),
    hs: m.atoms.map((a: { impHs?: number }) => a.impHs ?? d.atom?.impHs ?? 0),
    chg: m.atoms.map((a: { chg?: number }) => a.chg ?? d.atom?.chg ?? 0),
    nb: Array.from({ length: n }, () => []), arom: new Set(), rings: [],
  };
  for (const b of m.bonds ?? []) {
    const [p, q] = b.atoms as [number, number], bo = b.bo ?? d.bond?.bo ?? 1;
    // (a hydrogen drawn as an atom counts as one of its neighbor's)
    if (g.z[p] === 1 && g.z[q] !== 1) { g.hs[q]++; continue; }
    if (g.z[q] === 1 && g.z[p] !== 1) { g.hs[p]++; continue; }
    g.nb[p].push({ to: q, bo });
    g.nb[q].push({ to: p, bo });
  }
  const ext = (m.extensions ?? []).find((e: { name: string }) => e.name === 'rdkitRepresentation');
  g.arom = new Set(ext?.aromaticAtoms ?? []);
  g.rings = ext?.atomRings ?? [];
  return g;
}

const HALOGENS = new Set([9, 17, 35, 53]);
const ELEMENT: Record<number, string> = { 5: 'boron', 6: 'carbon', 7: 'nitrogen', 8: 'oxygen', 9: 'fluorine', 14: 'silicon', 15: 'phosphorus', 16: 'sulfur', 17: 'chlorine', 34: 'selenium', 35: 'bromine', 53: 'iodine' };
const SYMBOL: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 9: 'F', 15: 'P', 16: 'S', 17: 'Cl', 34: 'Se', 35: 'Br', 53: 'I' };
/** Pauling electronegativity (Allred, J. Inorg. Nucl. Chem. 1961, 17, 215). */
const EN: Record<number, number> = { 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 15: 2.19, 16: 2.58, 17: 3.16, 34: 2.55, 35: 2.96, 53: 2.66 };
const period = (z: number) => (z <= 2 ? 1 : z <= 10 ? 2 : z <= 18 ? 3 : z <= 36 ? 4 : 5);
const element = (z: number) => ELEMENT[z] ?? 'atom';

const to = (g: Graph, a: number) => g.nb[a].map((b) => b.to);
const order = (g: Graph, a: number, b: number) => g.nb[a].find((x) => x.to === b)?.bo ?? 0;
const sp3Carbon = (g: Graph, a: number) => g.z[a] === 6 && !g.arom.has(a) && g.nb[a].every((b) => b.bo === 1);
const terminalO = (g: Graph, a: number) => to(g, a).filter((b) => g.z[b] === 8 && g.nb[b].length === 1 && !g.hs[b]);
const isCarbonyl = (g: Graph, a: number) => g.z[a] === 6 && g.nb[a].some((b) => b.bo === 2 && g.z[b.to] === 8);
/** Hybridization of an atom by its bonds: 1, 2 or 3 for sp, sp2, sp3. */
const hybrid = (g: Graph, a: number) => (g.nb[a].some((b) => b.bo === 3) || g.nb[a].filter((b) => b.bo === 2).length > 1 ? 1 : g.arom.has(a) || g.nb[a].some((b) => b.bo === 2) ? 2 : 3);

// ------------------------------------------------------------------- where charge can go

/**
 * The atoms a lone pair at `start` reaches by resonance: a pair next to a multiple bond becomes the
 * new bond and pushes the old one's electrons to its far end, over and over. A pair on an atom that
 * already has a multiple bond (pyridine N, a vinyl or alkynyl anion) lies in the plane, reaches none.
 */
function reachOfPair(g: Graph, start: number): Set<number> {
  const out = new Set<number>();
  if (g.nb[start].some((b) => b.bo >= 2)) return out;
  type State = { at: number; pi: Map<string, number> };
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const first: State = { at: start, pi: new Map() };
  g.nb.forEach((list, a) => list.forEach((b) => { if (a < b.to && b.bo > 1) first.pi.set(key(a, b.to), b.bo - 1); }));
  const name = (s: State) => `${s.at}|${[...s.pi].filter(([, n]) => n > 0).map(([k, n]) => `${k}:${n}`).sort().join(',')}`;
  const seen = new Set([name(first)]);
  const queue = [first];
  // (a big fused system has thousands of contributors; the atoms are all found long before this)
  while (queue.length && seen.size < 600) {
    const s = queue.shift()!;
    for (const y of to(g, s.at)) {
      if (s.pi.get(key(s.at, y))) continue;
      for (const w of to(g, y)) {
        const n = s.pi.get(key(y, w)) ?? 0;
        if (w === s.at || !n) continue;
        const pi = new Map(s.pi);
        pi.set(key(y, w), n - 1);
        pi.set(key(s.at, y), 1);
        const next = { at: w, pi }, id = name(next);
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push(next);
        if (w !== start) out.add(w);
        // (a nitro or similar group: the oxygen drawn negative already is the same as the one just reached)
        if (g.z[w] === 8 && g.chg[y] > 0) to(g, y).filter((o) => g.z[o] === 8 && g.nb[o].length === 1).forEach((o) => out.add(o));
      }
    }
  }
  return out;
}

/** Heteroatoms whose lone pair shares the positive charge once `site` (the N or O of a C=N or C=O) is protonated. */
function donorsToProtonated(g: Graph, site: number): number[] {
  const dbl = g.nb[site].find((b) => b.bo === 2);
  if (!dbl) return [];
  const plus = new Set([dbl.to]), queue = [dbl.to], donors = new Set<number>();
  while (queue.length) {
    const c = queue.shift()!;
    for (const { to: y, bo } of g.nb[c]) {
      if (y === site || bo !== 1) continue;
      if ([7, 8, 16].includes(g.z[y]) && g.chg[y] === 0 && g.nb[y].every((b) => b.bo === 1)) { donors.add(y); continue; }
      const w = g.nb[y].find((b) => b.bo === 2 && b.to !== c)?.to;
      if (w !== undefined && (g.z[y] === 6 || g.z[y] === 7) && g.z[w] === 6 && !plus.has(w)) { plus.add(w); queue.push(w); }
    }
  }
  // (an aromatic ring has another set of double bonds as well: the plus reaches every ring carbon ortho and para to the site)
  for (const ring of g.rings) {
    const at = ring.indexOf(site);
    if (ring.length !== 6 || at < 0 || !ring.every((x) => g.arom.has(x))) continue;
    for (const k of [1, 3, 5]) for (const y of to(g, ring[(at + k) % 6])) if (!ring.includes(y) && g.z[ring[(at + k) % 6]] === 6 && [7, 8, 16].includes(g.z[y]) && g.chg[y] === 0 && !g.arom.has(y) && g.nb[y].every((b) => b.bo === 1)) donors.add(y);
  }
  return [...donors];
}

/** Pi electrons of the ring once the site has a lone pair in it, when the whole ring is conjugated; else null. */
function ringCount(g: Graph, ring: number[], site: number): number | null {
  let e = 2;
  for (const a of ring) {
    if (a === site) continue;
    if (g.nb[a].some((b) => b.bo === 2 && ring.includes(b.to))) e += 1;
    // (a double bond of a ring fused on, as in fluorene, gives the ring one electron for each atom)
    else if (g.arom.has(a) && g.nb[a].some((b) => b.bo === 2)) e += 1;
    else return null;
  }
  return e;
}

// ---------------------------------------------------------------------- groups that push or pull

type Place = 'ortho' | 'meta' | 'para' | number;
interface Group {
  /** Its key in the constant tables (src/chem/pka.ts). */
  key: string;
  place: Place;
  atoms: number[];
  /** The atom it is on (-1: none). */
  on: number;
  /** The charge (or lone pair) reaches into it by resonance. */
  shares: boolean;
  /** A crowded nitro or acyl group, turned out of the ring's plane. */
  twisted?: boolean;
}

const GROUP_NAME: Record<string, [string, string]> = {
  NO2: ['nitro group', 'nitro groups'], CN: ['cyano group', 'cyano groups'], CF3: ['CF₃ group', 'CF₃ groups'], CHO: ['aldehyde C=O', 'aldehyde C=O groups'],
  COR: ['ketone C=O', 'ketone C=O groups'], CO2R: ['ester group', 'ester groups'], CO2H: ['COOH group', 'COOH groups'], CONR2: ['amide group', 'amide groups'],
  SO2R: ['sulfonyl group', 'sulfonyl groups'], SOR: ['sulfinyl group', 'sulfinyl groups'], CCl3: ['CCl₃ group', 'CCl₃ groups'],
  CHF2: ['CHF₂ group', 'CHF₂ groups'], CH2F: ['CH₂F group', 'CH₂F groups'], CH2Cl: ['CH₂Cl group', 'CH₂Cl groups'], CH2Br: ['CH₂Br group', 'CH₂Br groups'], CH2I: ['CH₂I group', 'CH₂I groups'], F: ['fluorine', 'fluorines'], Cl: ['chlorine', 'chlorines'], Br: ['bromine', 'bromines'], I: ['iodine', 'iodines'],
  OH: ['OH group', 'OH groups'], OR: ['ether oxygen', 'ether oxygens'], OCOR: ['ester oxygen', 'ester oxygens'], NH2: ['NH₂ group', 'NH₂ groups'], NR2: ['amino group', 'amino groups'],
  NHCOR: ['amide nitrogen', 'amide nitrogens'], SR: ['sulfur', 'sulfurs'], Me: ['methyl group', 'methyl groups'], alkyl: ['alkyl group', 'alkyl groups'],
  aryl: ['aromatic ring', 'aromatic rings'], vinyl: ['C=C', 'C=C bonds'], alkynyl: ['C≡C', 'C≡C bonds'], aza: ['other ring nitrogen', 'other ring nitrogens'],
  NH3: ['NH₃⁺ group', 'NH₃⁺ groups'], NMe3: ['quaternary N⁺', 'quaternary N⁺ groups'], P: ['P⁺', 'P⁺ groups'], 'O-': ['CO₂⁻ group', 'CO₂⁻ groups'],
};
const CHARGED = new Set(['NH3', 'NMe3', 'P', 'O-']);
/** Groups that take a ring's electrons into themselves by resonance, and those that give a lone pair. */
const ACCEPTOR = new Set(['NO2', 'CN', 'CHO', 'COR', 'CO2R', 'CO2H', 'CONR2', 'SO2R']);
const LONE_PAIR = new Set(['OH', 'OR', 'OCOR', 'NH2', 'NR2', 'NHCOR', 'SR', 'F', 'Cl', 'Br', 'I']);
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const many = (n: number, [one, more]: [string, string]) => (n === 1 ? `the ${one}` : `the ${NUMBER[n] ?? n} ${more}`);

/** By this pH an amine on sp³ carbon has mostly lost the H⁺ it took (amino acids' are near 9, simple amines' 10 to 11). */
const AMINE_FREE = 9.3;

/** A carbon with halogens on a ring, by its row in Table I of the Hammett survey (src/kb/hammett-data.ts): no alkyl group, since it pulls. */
const HALOALKYL: Record<string, number> = { CHF2: 103, CH2F: 122, CH2Cl: 120, CH2Br: 119, CH2I: 125 };
/** The field constant F, the pull through bonds and space alone, of a group beside a pyridine nitrogen. σm holds some resonance too, which hides an alkoxy group's pull. */
const FIELD_ROWS: Record<string, number> = { F: 15, Cl: 5, Br: 2, I: 28, OR: 142, OCOR: 202 };
const tableRow = (row: number) => HAMMETT.find((x) => x.row === row);
const constants = (key: string): readonly [number, number, number] | undefined => {
  if (!(key in HALOALKYL)) return SIGMA[key];
  const h = tableRow(HALOALKYL[key]);
  return h && h.sm !== null && h.sp !== null ? [h.sm, h.sp, h.spMinus ?? h.sp] : undefined;
};
/** The key of a saturated carbon on a ring: alkyl, or by its halogens; null with another atom on it, whose pull has no constant here. */
function saturatedKey(g: Graph, x: number): string | null {
  const on = to(g, x).filter((b) => g.z[b] !== 6 && g.z[b] !== 1);
  if (!on.length) return g.hs[x] === 3 ? 'Me' : 'alkyl';
  const el = SYMBOL[g.z[on[0]]], n = on.length;
  if (!HALOGENS.has(g.z[on[0]]) || on.some((b) => g.z[b] !== g.z[on[0]]) || g.hs[x] !== 3 - n) return null;
  const key = n === 3 ? `C${el}3` : n === 2 ? `CH${el}2` : `CH2${el}`;
  return key in HALOALKYL || key === 'CCl3' ? key : null;
}

/** The group that starts at `x`, attached to `from`: its key and atoms, or null (plain carbon, hydrogen). */
function groupAt(g: Graph, x: number, from: number, kind: Kind, pka: number): { key: string; atoms: number[] } | null {
  const rest = to(g, x).filter((b) => b !== from);
  if (HALOGENS.has(g.z[x])) return { key: SYMBOL[g.z[x]], atoms: [x] };
  if (g.z[x] === 8) {
    if (g.chg[x] < 0) return { key: 'O-', atoms: [x] };
    if (g.hs[x]) return { key: 'OH', atoms: [x] };
    if (order(g, x, from) === 2) return null;
    return { key: rest.some((b) => isCarbonyl(g, b)) ? 'OCOR' : 'OR', atoms: [x] };
  }
  if (g.z[x] === 7) {
    if (g.arom.has(x)) return { key: 'aryl', atoms: [x] };
    if (terminalO(g, x).length === 2) return { key: 'NO2', atoms: [x, ...terminalO(g, x)] };
    if (g.nb[x].some((b) => b.bo >= 2)) return null;
    if (rest.some((b) => isCarbonyl(g, b) || g.z[b] === 16)) return { key: 'NHCOR', atoms: [x] };
    if (g.chg[x] > 0) return { key: g.hs[x] ? 'NH3' : 'NMe3', atoms: [x] };
    // an amine on sp3 carbon next to an acid is protonated at the pH where the acid loses its hydrogen
    // (one in a guanidine or amidine is no amine, and has no constant of its own here)
    if (!g.arom.has(from) && rest.some((b) => g.nb[b].some((c) => c.bo === 2 && g.z[c.to] === 7))) return null;
    const alkylAmine = !g.arom.has(from) && to(g, x).every((b) => sp3Carbon(g, b));
    if (kind === 'acid' && alkylAmine && pka < AMINE_FREE) return { key: 'NH3', atoms: [x] };
    return { key: g.hs[x] === 2 ? 'NH2' : 'NR2', atoms: [x] };
  }
  if (g.z[x] === 15) return g.chg[x] > 0 ? { key: 'P', atoms: [x] } : null;
  if (g.z[x] === 16) {
    const o = terminalO(g, x), acidic = rest.some((b) => g.z[b] === 8 && (g.hs[b] || g.chg[b] < 0) && !(g.chg[x] > 0));
    // (a sulfonic or sulfinic acid has lost its own H⁺ by here: neither constant fits it)
    if (acidic || rest.some((b) => order(g, x, b) === 2 && g.z[b] !== 8)) return null;
    return { key: o.length === 2 ? 'SO2R' : o.length === 1 ? 'SOR' : 'SR', atoms: [x, ...o] };
  }
  if (g.z[x] !== 6) return null;
  if (g.arom.has(x)) {
    // (its own atom first: the bond to the group runs from it)
    return { key: 'aryl', atoms: [x, ...(g.rings.find((r) => r.includes(x)) ?? []).filter((b) => b !== x)] };
  }
  const nitrile = g.nb[x].find((b) => b.bo === 3);
  if (nitrile) return { key: g.z[nitrile.to] === 7 ? 'CN' : 'alkynyl', atoms: [x, nitrile.to] };
  if (isCarbonyl(g, x)) {
    const o = g.nb[x].find((b) => b.bo === 2)!.to, single = rest.filter((b) => b !== o);
    if (single.some((b) => g.z[b] === 8 && g.chg[b] < 0)) return { key: 'O-', atoms: [x, ...single, o] };
    if (single.some((b) => g.z[b] === 8 && g.hs[b])) return { key: 'CO2H', atoms: [x, o, ...single.filter((b) => g.z[b] === 8)] };
    if (single.some((b) => g.z[b] === 8)) return { key: 'CO2R', atoms: [x, o] };
    if (single.some((b) => g.z[b] === 7)) return { key: 'CONR2', atoms: [x, o] };
    return { key: g.hs[x] ? 'CHO' : 'COR', atoms: [x, o] };
  }
  const dbl = g.nb[x].find((b) => b.bo === 2);
  // (a C=N or C=S has no constant here, so nothing is said of it)
  if (dbl) return g.z[dbl.to] === 6 ? { key: 'vinyl', atoms: [x, dbl.to] } : null;
  if (rest.filter((b) => g.z[b] === 9).length === 3) return { key: 'CF3', atoms: [x, ...rest] };
  return null;
}

// ----------------------------------------------------------------------------- one compound

interface Site {
  g: Graph; a: number; kind: Kind;
  /** The atom's own group: the site and, for an acid like COOH or SO2NH2, what its charge always shares. */
  own: Set<number>;
  /** The six-membered aromatic ring its groups are counted on, from ring atom `ipso`. */
  ring: { atoms: number[]; ipso: number; direct: boolean } | null;
  reach: Set<number>;
  groups: Group[];
  /** What resonance reaches that belongs to no group on the ring. */
  core: number[];
  family: 'COOH' | 'phenol' | 'thiophenol' | 'alcohol' | 'thiol' | 'aniline' | 'pyridine' | 'amine' | 'other';
}

const RHO: Record<Site['family'], number> = {
  // the reaction constants src/chem/pka.ts uses, with their source (Perrin, Dempsey and Serjeant 1981)
  COOH: 1, phenol: 2.23, thiophenol: 2.18, aniline: 2.89, pyridine: 5.9, alcohol: 3.4, thiol: 3.5, amine: 3, other: 3,
};

function siteOf(s: PkaSubject, kind: Kind): Site {
  const g = graphOf(s.json), a = s.atom;
  const acidC = kind === 'acid' && g.z[a] === 8 ? to(g, a).find((c) => isCarbonyl(g, c)) : undefined;
  const own = new Set([a]);
  if (acidC !== undefined) { own.add(acidC); g.nb[acidC].filter((b) => b.bo === 2).forEach((b) => own.add(b.to)); }
  const six = (x: number) => g.rings.find((r) => r.length === 6 && r.includes(x) && r.every((b) => g.arom.has(b)));
  let ring: Site['ring'] = null;
  if (six(a)) ring = { atoms: six(a)!, ipso: a, direct: g.z[a] === 7 };
  else {
    const gate = acidC ?? a;
    const ipso = to(g, gate).find((b) => !own.has(b) && g.z[b] === 6 && six(b));
    if (ipso !== undefined) ring = { atoms: six(ipso)!, ipso, direct: acidC === undefined };
  }
  const reach = reachOfPair(g, a);
  const family: Site['family'] = kind === 'base'
    ? (g.z[a] !== 7 ? 'other' : ring?.ipso === a ? 'pyridine' : hybrid(g, a) !== 3 ? 'other' : ring?.direct ? 'aniline' : reach.size ? 'other' : 'amine')
    : acidC !== undefined ? 'COOH' : g.z[a] === 8 ? (ring?.direct ? 'phenol' : sp3Carbon(g, to(g, a)[0] ?? a) ? 'alcohol' : 'other') : g.z[a] === 16 ? (ring?.direct ? 'thiophenol' : 'thiol') : 'other';

  const groups: Group[] = [];
  const taken = new Set<number>();
  const push = (key: string, place: Place, atoms: number[], on: number, twisted = false) => { atoms.forEach((x) => taken.add(x)); groups.push({ key, place, atoms, on, shares: atoms.some((x) => reach.has(x)), twisted }); };
  if (ring) {
    const at = ring.atoms.indexOf(ring.ipso);
    const fromIpso = (x: number) => { const i = ring!.atoms.indexOf(x); return Math.min((i - at + 6) % 6, (at - i + 6) % 6); };
    ring.atoms.forEach((c, i) => {
      const d = Math.min((i - at + 6) % 6, (at - i + 6) % 6);
      if (!d) return;
      const place: Place = d === 1 ? 'ortho' : d === 2 ? 'meta' : 'para';
      if (g.z[c] === 7 && !g.hs[c] && g.nb[c].length === 2) push('aza', place, [c], ring.atoms.filter((x) => to(g, c).includes(x)).sort((p, q) => fromIpso(p) - fromIpso(q))[0]);
      for (const x of to(g, c)) {
        if (ring!.atoms.includes(x) || own.has(x)) continue;
        // (a ring fused on is no substituent: it is part of the aromatic system the pair is in)
        if (g.rings.some((r) => r.includes(x) && r.includes(c))) continue;
        const grp = groupAt(g, x, c, kind, s.pka);
        // (a sulfur group nothing is said of isn't where the charge is said to go either)
        if (!grp && g.z[x] === 16) [x, ...to(g, x).filter((b) => b !== c)].forEach((b) => taken.add(b));
        const crowded = grp && (ACCEPTOR.has(grp.key) || grp.key === 'NR2') && grp.key !== 'CN'
          && to(g, c).filter((r) => ring!.atoms.includes(r)).every((r) => to(g, r).some((y) => !ring!.atoms.includes(y) && g.z[y] !== 9));
        if (grp) push(grp.key, place, grp.atoms, c, !!crowded);
        else if (sp3Carbon(g, x)) {
          const key = saturatedKey(g, x);
          if (key) push(key, place, [x, ...(key === 'Me' || key === 'alkyl' ? [] : to(g, x).filter((b) => HALOGENS.has(g.z[b])))], c);
        }
      }
    });
  }
  // along the chain: out from the site through sp3 carbons, a group's place being the number of
  // carbons between it and the site's own group
  const seen = new Set<number>([...own, ...(ring?.atoms ?? [])]);
  let edge = [...own].flatMap((o) => to(g, o).filter((x) => !seen.has(x)).map((x) => ({ x, from: o, n: 0 })));
  while (edge.length) {
    const next: typeof edge = [];
    for (const { x, from, n } of edge) {
      if (seen.has(x)) continue;
      seen.add(x);
      // (the site atom's own pi neighbors are resonance, below, not a pull through the chain)
      // (nor is what the site is itself part of: its own multiple bond or aromatic ring)
      if (own.has(from) && (order(g, x, from) > 1 || g.rings.some((q) => q.includes(x) && q.includes(from) && g.arom.has(from) && g.arom.has(x)))) continue;
      const grp = groupAt(g, x, from, kind, s.pka);
      const plain = sp3Carbon(g, x);
      if (grp && !(grp.key === 'CF3')) { if (n > 0 || !reach.size || own.size > 1 || CHARGED.has(grp.key)) push(grp.key, n, grp.atoms[0] === x ? grp.atoms : [x, ...grp.atoms.filter((y) => y !== x)], from); if (!plain) continue; }
      if (plain && n < 4) to(g, x).filter((y) => !seen.has(y)).forEach((y) => next.push({ x: y, from: x, n: n + 1 }));
    }
    edge = next;
  }
  if (own.size > 1 && ring) groups.push({ key: 'aryl', place: 0, atoms: [ring.ipso, ...ring.atoms.filter((x) => x !== ring!.ipso)], on: acidC!, shares: false });
  const core = [...reach].filter((x) => !taken.has(x) || (!ring?.direct && !groups.some((q) => typeof q.place === 'string' && q.atoms.includes(x))));
  return { g, a, kind, own, ring, reach, groups, core, family };
}

// ----------------------------------------------------------------------------- the wording

const list = (items: string[]) => (items.length < 2 ? items.join('') : items.length === 2 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** "one oxygen and three ring carbons": the atoms a charge is spread over. */
function atomsInWords(g: Graph, atoms: number[]): string {
  const count = new Map<string, number>();
  for (const x of [...atoms].sort((p, q) => EN[g.z[q]] - EN[g.z[p]])) {
    const w = (g.z[x] === 6 && g.arom.has(x) ? 'ring ' : '') + element(g.z[x]);
    count.set(w, (count.get(w) ?? 0) + 1);
  }
  return list([...count].map(([w, n]) => `${NUMBER[n] ?? n} ${w}${n > 1 && !w.endsWith('s') ? 's' : ''}`));
}

/** How good a set of atoms is at sharing charge: electronegative atoms far ahead of carbon, each further one adding less. */
function sharing(g: Graph, atoms: number[], more = 0): number {
  const hetero = atoms.filter((x) => g.z[x] !== 6).map((x) => (g.z[x] === 7 ? 3.5 : 6)).sort((p, q) => q - p);
  const carbons = atoms.length - hetero.length + more;
  return hetero.reduce((s, w, i) => s + w * 0.55 ** i, 0) + (1.2 * 0.55 ** hetero.length * (1 - 0.8 ** carbons)) / 0.2;
}

/** About how far a group moves the pKa, split into its pull (or push) through the bonds and by resonance. */
function pullOf(s: Site, q: Group): { sigma: number; pi: number } {
  if (typeof q.place === 'number') {
    if (q.key === 'O-') return { sigma: 3 * 0.4 ** q.place, pi: 0 };
    if (s.family === 'amine') return { sigma: AMINE_INC[q.key]?.[q.place <= 1 ? 0 : 1] ?? (CHARGED.has(q.key) ? -3 : 0), pi: 0 };
    const rho = s.family === 'COOH' ? 1.62 : RHO[s.family];
    return { sigma: -rho * (G[q.key] ?? 0) * 0.4 ** q.place, pi: 0 };
  }
  const row = constants(q.key);
  if (!row) return { sigma: 0, pi: 0 };
  const [m, p, minus] = row, rho = RHO[s.family];
  const total = s.ring?.direct && s.family !== 'pyridine' ? minus : p;
  // (nitrogen pulls through its σ bond; the minus sign of an amino group's constants is all its lone pair's, even meta)
  if (q.key === 'NH2' || q.key === 'NR2') return { sigma: 0, pi: -rho * (q.place === 'meta' ? m : total) };
  if (q.place === 'meta') return { sigma: -rho * m, pi: 0 };
  // (an atom right beside the ring nitrogen pulls about twice as hard as its field constant says from farther off: 2-chloropyridine, 0.49 against pyridine's 5.14, where 3-chloropyridine is 2.84; src/kb/pka-water.json)
  const field = s.family === 'pyridine' && q.place === 'ortho' && q.key in FIELD_ROWS ? tableRow(FIELD_ROWS[q.key])?.F : undefined;
  if (typeof field === 'number') return { sigma: -rho * field * 2, pi: -rho * (total - m) };
  return { sigma: -rho * m * (q.place === 'ortho' ? 1.3 : 1), pi: -rho * (total - m) * (q.twisted ? 0.3 : 1) };
}

export function explainPka(ref: PkaSubject, target: PkaSubject, kind: Kind): Explanation {
  return explain(ref, target, kind, false);
}

/** A site of one molecule, as src/chem/pka.ts gives it. */
export interface RankedSite { atom: number; pka: number; group: string; range?: { low: number; high: number } }

/**
 * Why one site of a molecule is more (or less) acidic or basic than another of the same molecule.
 * Between two kinds of group the rest of the molecule is much the same for both, so only what sets
 * the sites themselves apart is told, not each substituent as each of them feels it.
 */
export function explainSites(json: string, other: RankedSite, site: RankedSite, kind: Kind): Explanation {
  const same = other.group === site.group;
  const sub = (x: RankedSite, name: string): PkaSubject => ({ name, json, atom: x.atom, pka: x.pka, range: x.range });
  return explain(sub(other, `the ${same ? 'other ' : ''}${other.group}`), sub(site, `this ${site.group}`), kind, true);
}

function explain(ref: PkaSubject, target: PkaSubject, kind: Kind, within: boolean): Explanation {
  const r = siteOf(ref, kind), t = siteOf(target, kind);
  // (the other site's own atoms are its own to explain: an oxime's charge isn't spread onto the acid across the ring)
  if (within) for (const [s, o] of [[t, r], [r, t]]) if (!s.ring && o.ring && ![...s.own].some((x) => o.own.has(x))) s.core = s.core.filter((x) => !o.own.has(x));
  const all: Factor[] = [];
  const add = (cls: FactorClass, change: number, text: string, atoms: number[] = [], look: Pick<Factor, 'dipoles' | 'show'> = {}) => {
    if (Math.abs(change) >= 0.03) all.push({ cls, effect: change < 0 ? 'lowers' : 'raises', size: Math.abs(change), text, atoms, ...(look.dipoles?.length ? { dipoles: look.dipoles } : {}), ...(look.show ? { show: look.show } : {}) });
  };
  /** Which way the bond to each of these groups is polarized: from its positive end to its negative one. */
  const dipoles = (groups: Group[], pulls: boolean): [number, number][] => groups.filter((q) => q.on >= 0).map((q) => (pulls ? [q.on, q.atoms[0]] : [q.atoms[0], q.on]));
  const acid = kind === 'acid';
  const zr = r.g.z[r.a], zt = t.g.z[t.a];

  // ---- the atom
  if (zr !== zt) {
    const row = period(zt) - period(zr);
    if (acid) {
      if (row) add('atom', row > 0 ? -6 : 6, `The negative charge is on ${element(zt)} instead of ${element(zr)}. ${cap(element(row > 0 ? zt : zr))} is larger, so it spreads the charge over more space, and its bond to hydrogen is weaker.`, [t.a]);
      else add('atom', (EN[zr] - EN[zt]) * 18, `The negative charge is on ${element(zt)} instead of ${element(zr)}. ${cap(element(EN[zt] > EN[zr] ? zt : zr))} is more electronegative, so it holds the charge better.`, [t.a]);
    } else if (row) add('atom', row > 0 ? -4 : 4, `The lone pair is on ${element(zt)} instead of ${element(zr)}. ${cap(element(row > 0 ? zt : zr))} is larger and its lone pair more spread out, so it bonds to H⁺ less strongly.`, [t.a]);
    else add('atom', (EN[zr] - EN[zt]) * 18, `The lone pair is on ${element(zt)} instead of ${element(zr)}. ${cap(element(EN[zt] > EN[zr] ? zt : zr))} is more electronegative and holds its lone pair more tightly.`, [t.a]);
  }

  // ---- aromaticity
  const aromatic = (s: Site): number => {
    if (acid) {
      if (s.g.z[s.a] !== 6 || !sp3Carbon(s.g, s.a)) return 0;
      const counts = s.g.rings.filter((q) => q.includes(s.a) && q.length <= 9).map((q) => ringCount(s.g, q, s.a)).filter((e): e is number => e !== null);
      return counts.find((e) => e % 4 === 2) ?? (counts.length ? -counts[0] : 0);
    }
    // a lone pair that is part of an aromatic ring's six electrons (pyrrole)
    return s.g.arom.has(s.a) && s.g.nb[s.a].every((b) => b.bo === 1) ? 6 : 0;
  };
  const ra = aromatic(r), ta = aromatic(t);
  if (Math.sign(ra) !== Math.sign(ta)) {
    if (acid) {
      const [who, sign, val, atoms] = ta ? [target.name, -1, ta, t.g.rings.find((q) => q.includes(t.a)) ?? []] as const : [ref.name, 1, ra, []] as const;
      if (val > 0) add('aromaticity', sign * 16, `Losing H⁺ from ${who} puts a lone pair into the ring, which then has ${val} π electrons all the way around (4n + 2): the conjugate base is aromatic.`, [...atoms]);
      else add('aromaticity', -sign * 10, `Losing H⁺ from ${who} would give a fully conjugated ring with ${-val} π electrons (4n), which is antiaromatic, so it holds on to its hydrogen.`, [...atoms]);
    } else add('aromaticity', ta ? -10 : 10, `The nitrogen lone pair of ${ta ? target.name : ref.name} is part of the ring's six aromatic π electrons. Taking a proton there would end the aromaticity.`, ta ? t.g.rings.find((q) => q.includes(t.a)) ?? [] : []);
  }

  // ---- resonance at the site
  const has = (s: Site) => s.core.length > 0;
  // (a nitrogen in the ring is told as a group of its own, below: here it counts as the ring atom it replaces)
  const aza = (s: Site) => s.groups.filter((q) => q.key === 'aza' && q.shares).length;
  const better = sharing(t.g, t.core, aza(t)) - sharing(r.g, r.core, aza(r));
  if (Math.abs(better) > 0.4 && !(ra !== ta && Math.abs(better) < 6)) {
    const spread = (s: Site) => atomsInWords(s.g, [s.a, ...s.core]);
    const atoms = t.core;
    if (acid) {
      const text = !has(r) ? `The negative charge does not stay on the ${element(zt)}: resonance spreads it over ${spread(t)}. In ${ref.name} it stays on one ${element(zr)}.`
        : !has(t) ? `The negative charge stays on one ${element(zt)}. In ${ref.name}, resonance spreads it over ${spread(r)}, which is more stable.`
          : `Resonance spreads the negative charge over ${spread(t)}, compared with ${spread(r)} in ${ref.name}. ${why(t.g, [t.a, ...t.core], r.g, [r.a, ...r.core], better > 0)}`.trim();
      const rings = (s: Site) => s.g.rings.filter((q) => q.length === 6 && q.every((x) => s.g.arom.has(x)) && to(s.g, s.a).some((x) => q.includes(x))).length;
      const flat = Math.max(rings(t), rings(r)) > 2 && rings(t) !== rings(r) ? ' Three rings are too crowded to lie flat at once, so the third helps less than the second did.' : '';
      add('resonance', -better * 1.7, text + flat, atoms, has(t) ? { show: 'spread' } : {});
      // the sp2 carbon the site is on pulls as well, beside the resonance
      const pull = (s: Site) => (s.family === 'COOH' ? 3 : s.ring?.direct && zt !== 6 ? 1.5 : 0);
      if (zt === zr && has(t) !== has(r) && pull(t) + pull(r)) {
        const s = pull(t) ? t : r;
        add('induction', pull(r) - pull(t), `The ${s.family === 'COOH' ? 'C=O carbon' : 'ring carbon'} next to the ${element(zt)}${s === r ? ` in ${ref.name}` : ''} also pulls electron density away through the σ bond (induction), which stabilizes the negative charge.${s === r ? ` ${cap(target.name)} has no such carbon.` : ''}`, s === t || within ? to(s.g, s.a) : [],
          s.family === 'COOH' && (s === t || within) ? { dipoles: to(s.g, s.a).filter((c) => isCarbonyl(s.g, c)).map((c) => [c, s.g.nb[c].find((b) => b.bo === 2)!.to] as [number, number]) } : {});
      }
    } else {
      const text = !has(r) ? `The free base is stabilized: resonance spreads the nitrogen lone pair into ${into(t)}, so it is less available to take a proton. Protonation ends that resonance. The lone pair in ${ref.name} stays on nitrogen.`
        : !has(t) ? `The lone pair stays on nitrogen, ready to take a proton. In ${ref.name}, resonance spreads it into ${into(r)}, which stabilizes that free base.`
          : `Resonance spreads the lone pair into ${into(t)}${into(t) === into(r) ? `, ${better > 0 ? 'over more atoms' : 'over fewer atoms'} than in ${ref.name}` : ` (in ${ref.name}, into ${into(r)})`}, so it is ${better > 0 ? 'less' : 'more'} available to take a proton.`;
      add('resonance', -better * 2, text, atoms, has(t) ? { show: 'spread' } : {});
    }
  }
  if (!acid) {
    // the protonated form shares its positive charge with other lone pairs (amidines, guanidine, DMAP, amides at O)
    const dt = donorsToProtonated(t.g, t.a), dr = donorsToProtonated(r.g, r.a);
    if (dt.length !== dr.length) {
      // (on a pyridine an O or a halogen gives much less than an amino group: what its constants say it does)
      const given = (s: Site, d: number[]) => { const q = s.family === 'pyridine' ? s.groups.filter((x) => typeof x.place === 'string' && LONE_PAIR.has(x.key) && x.atoms.some((y) => d.includes(y))) : []; return q.length === d.length ? q.reduce((sum, x) => sum + pullOf(s, x).pi, 0) : d.length * 4; };
      const [s, d, name] = dt.length > dr.length ? [t, dt, target.name] as const : [r, dr, ref.name] as const;
      add('resonance', given(t, dt) - given(r, dr), `Once ${name} is protonated, resonance shares the positive charge with ${d.length === 1 ? `the lone pair on the ${s.g.z[d[0]] === zt ? 'other ' : ''}${element(s.g.z[d[0]])}` : `the lone pairs on ${atomsInWords(s.g, d).replace(/^(\w+) (\w+)$/, (w, n, e) => (e.startsWith(element(zt)) ? `${n} other ${e}` : w))}`}. That stabilizes the protonated form, which alone would make it a stronger base.`, dt.length > dr.length ? dt : [], dt.length > dr.length ? { show: 'protonated' } : {});
    }
  }
  // a carbonyl already fed by an O or N next to it is a poorer place for a new charge (ester or amide against ketone)
  if (acid && zt === 6 && zr === 6) {
    const fed = (s: Site) => to(s.g, s.a).filter((c) => isCarbonyl(s.g, c) && to(s.g, c).some((x) => (s.g.z[x] === 8 || s.g.z[x] === 7) && order(s.g, x, c) === 1 && s.g.nb[x].every((b) => b.bo === 1)));
    const ft = fed(t), fr = fed(r);
    const carbonyls = (s: Site) => to(s.g, s.a).filter((c) => isCarbonyl(s.g, c)).length;
    if (carbonyls(t) === carbonyls(r) && ft.length !== fr.length) {
      const [s, c, name] = ft.length > fr.length ? [t, ft[0], target.name] as const : [r, fr[0], ref.name] as const;
      const giver = to(s.g, c).find((x) => order(s.g, x, c) === 1 && [7, 8].includes(s.g.z[x]))!;
      add('resonance', (ft.length - fr.length) * 5, `In ${name}, the ${element(s.g.z[giver])} next to the C=O already gives it a lone pair by resonance. That stabilizes the starting compound, and leaves the C=O less able to accept the new negative charge.`, ft.length > fr.length ? [c, giver] : []);
    }
  }

  // ---- the orbital
  const ht = hybrid(t.g, t.a), hr = hybrid(r.g, r.a);
  if (zt === zr && ht !== hr && !has(t) && !has(r) && ta === ra) {
    const sp = ['', 'sp', 'sp²', 'sp³'], s = ['', '50%', '33%', '25%'];
    const text = `The ${acid ? 'negative charge' : 'lone pair'} is in an ${sp[ht]} orbital (${s[ht]} s character) instead of an ${sp[hr]} orbital (${s[hr]}). More s character holds the electrons closer to the nucleus, which ${acid ? 'stabilizes the charge' : 'makes them less available to take a proton'}.`;
    add('orbital', (ht - hr) * (acid ? 9 : 5.5), text, [t.a]);
  }
  if (!acid) {
    const small = (s: Site) => hybrid(s.g, s.a) === 3 && s.g.rings.some((q) => q.length === 3 && q.includes(s.a));
    if (small(t) !== small(r)) add('orbital', small(t) ? -3 : 3, `The three-membered ring of ${small(t) ? target.name : ref.name} squeezes its bond angles, which puts more s character in the nitrogen lone pair and holds it closer to the nucleus.`, small(t) ? [t.a] : []);
  }

  // ---- groups that push or pull
  const left = (mine: Group[], theirs: Group[]) => { const rest = [...theirs]; return mine.filter((q) => { const i = rest.findIndex((o) => o.key === q.key && o.place === q.place && !!o.twisted === !!q.twisted); if (i < 0) return true; rest.splice(i, 1); return false; }); };
  let more = left(t.groups, r.groups), fewer = left(r.groups, t.groups);
  // the same group in another place: one reason about the distance or the position, not a gain and a loss
  {
    // (several alike, all nearer in one than in the other: told once, together)
    for (const key of new Set(more.map((q) => q.key))) {
      const mine = more.filter((q) => q.key === key), theirs = fewer.filter((q) => q.key === key), words = GROUP_NAME[key];
      if (mine.length < 2 || mine.length !== theirs.length || !words || key === 'Me' || key === 'alkyl' || key === 'vinyl' || key === 'aryl' || !(r.family === t.family || CHARGED.has(key))) continue;
      if ([...mine, ...theirs].some((q) => typeof q.place !== 'number')) continue;
      const pull = (s: Site, l: Group[]) => l.reduce((sum, q) => sum + pullOf(s, q).sigma, 0), pq = pull(t, mine), po = pull(r, theirs), nearer = Math.abs(pq) > Math.abs(po);
      more = more.filter((q) => !mine.includes(q));
      fewer = fewer.filter((q) => !theirs.includes(q));
      add(CHARGED.has(key) ? 'charge' : 'induction', pq - po, `${cap(many(mine.length, words))} are ${nearer ? 'closer to' : 'farther from'} the ${acid ? 'acidic hydrogen' : 'nitrogen'} than in ${ref.name}. Their effect fades with each bond in between, so here it is ${nearer ? 'stronger' : 'weaker'}.`, mine.flatMap((q) => q.atoms), CHARGED.has(key) ? {} : { dipoles: dipoles(mine, pq < 0) });
    }
    for (const q of [...more]) {
      const o = r.family === t.family || CHARGED.has(q.key) ? fewer.find((x) => x.key === q.key && x.place !== q.place && typeof x.place === typeof q.place) : undefined;
      if (!o || more.filter((x) => x.key === q.key).length > 1) continue;
      const pq = pullOf(t, q), po = pullOf(r, o);
      const name = GROUP_NAME[q.key]?.[0];
      if (!name) continue;
      more = more.filter((x) => x !== q);
      fewer = fewer.filter((x) => x !== o);
      const diff = pq.sigma + pq.pi - po.sigma - po.pi;
      if (typeof q.place === 'number' && typeof o.place === 'number') {
        const nearer = q.place < o.place;
        add(CHARGED.has(q.key) ? 'charge' : 'induction', diff, `The ${name} is ${nearer ? 'closer to' : 'farther from'} the ${acid ? 'acidic hydrogen' : 'nitrogen'} than in ${ref.name}. Its effect fades with each bond in between, so here it is ${nearer ? 'stronger' : 'weaker'}.`, q.atoms, CHARGED.has(q.key) ? {} : { dipoles: dipoles([q], pq.sigma < 0) });
      } else if (q.key === 'Me' || q.key === 'alkyl') {
        add('induction', diff, `The ${name} is ${q.place} instead of ${o.place}, and pushes ${diff > 0 ? 'more' : 'less'} electron density toward the ${acid ? 'negative charge' : 'nitrogen'} from there.`, q.atoms, { dipoles: dipoles([q], false) });
      } else {
        add('induction', pq.sigma - po.sigma, `The ${name} acts through the σ bonds from the ${q.place} position instead of ${o.place}.`, q.atoms, { dipoles: dipoles([q], pq.sigma < 0) });
        if (q.shares !== o.shares && Math.abs(pq.pi - po.pi) > 0.1) add('resonance', pq.pi - po.pi, q.shares ? `From the ${q.place} position the ${name} shares the ${acid ? 'negative charge' : 'lone pair'} by resonance. From ${o.place} it can't.` : `From the ${q.place} position the ${name} can't share the ${acid ? 'negative charge' : 'lone pair'}: no resonance structure puts it on that ring carbon. From ${o.place} it can.`, q.atoms, q.shares ? { show: 'spread' } : {});
        else if (Math.abs(pq.pi - po.pi) > 0.1) add('resonance', pq.pi - po.pi, `The ${name} is ${q.place} instead of ${o.place}, so its resonance with the ring ${q.place === 'meta' ? 'does not reach' : 'reaches'} the ring carbon next to the reacting group.`, q.atoms);
      }
    }
  }
  // the same group in the same place, but crowded out of the ring's plane in one of the two
  for (const q of [...more]) {
    const o = fewer.find((x) => x.key === q.key && x.place === q.place && !!x.twisted !== !!q.twisted);
    if (!o) continue;
    more = more.filter((x) => x !== q);
    fewer = fewer.filter((x) => x !== o);
    const name = GROUP_NAME[q.key]?.[0] ?? 'group';
    add('resonance', pullOf(t, q).pi - pullOf(r, o).pi, `In ${q.twisted ? target.name : ref.name}, the groups on both sides of the ${name} crowd it out of the plane of the ring. Resonance needs the two to be flat, so the ${name} shares less of the ${acid ? 'negative charge' : 'lone pair'}${q.twisted ? '' : ' there than it does here'}.`, q.atoms);
  }
  const byKind = (groups: Group[]) => { const m = new Map<string, Group[]>(); for (const q of groups) { const k = `${q.key}|${typeof q.place === 'number' ? 'chain' : q.place}|${q.twisted}`; m.set(k, [...(m.get(k) ?? []), q]); } return [...m.values()]; };
  const describe = (s: Site, same: Group[], sign: 1 | -1, resonanceTold = false) => {
    // (an acid beside an amine has lost its H⁺ long before the amine loses the one it took)
    const lostH = !acid && same[0].key === 'CO2H' && s.family === 'amine' && target.pka > 6;
    const q = same[0], n = same.length, words = lostH ? GROUP_NAME['O-']
      : q.key === 'aza' && !s.g.arom.has(s.a) ? ['ring nitrogen', 'ring nitrogens'] as [string, string]
        : q.key === 'NH3' && same.some((x) => s.g.nb[x.atoms[0]].length > 1) ? ['protonated amine', 'protonated amines'] as [string, string] : GROUP_NAME[q.key];
    if (!words) return;
    // an alkyl group for a hydrogen along a chain is counted under solvation, below
    if ((q.key === 'Me' || q.key === 'alkyl') && typeof q.place === 'number') return;
    // (a C=C or a ring of carbons beside the site: the difference is small, no more electronegative atom makes it, and
    // the charge can't reach it, so none of the usual factors is a fair name for it; a ring's nitrogen or oxygen does pull)
    const hetero = q.key === 'aryl' && q.place !== 0 && s.family !== 'alcohol' ? q.atoms.map((x) => s.g.z[x]).find((z) => z === 7 || z === 8 || z === 16) : undefined;
    if (q.key === 'vinyl' || (q.key === 'aryl' && hetero === undefined)) return;
    // (the ring at the end of a phenol or an aniline is its resonance; only where the site has none is it a pull)
    // (along a chain, near and far ones together, each counting for as much as it pulls)
    const sigma = same.reduce((sum, x) => sum + pullOf(s, x).sigma, 0) / n, { pi } = pullOf(s, q);
    const damp = (1 - 0.85 ** n) / 0.15;
    const it = sign > 0 ? cap(many(n, words)) : `${cap(ref.name)} has ${many(n, words).replace(/^the /, n === 1 ? (words[0].startsWith('other ') ? 'an' : /^([aeiou]|NH|OH)/.test(words[0]) ? 'an ' : 'a ') : '')} that`;
    const s1 = n === 1 ? 's' : '';
    // (another site of the same molecule has its groups on the drawing too)
    const drawnHere = sign > 0 || within, atoms = drawnHere ? same.flatMap((x) => x.atoms) : [];
    const lost = sign < 0 ? ` ${cap(target.name)} doesn't.` : '';
    const place = typeof q.place === 'string' ? `, ${q.place} to the ${acid ? (s.family === 'COOH' ? 'COOH' : `${SYMBOL[s.g.z[s.a]]}–H`) : s.family === 'pyridine' ? 'ring nitrogen' : 'nitrogen'},` : '';
    if (CHARGED.has(q.key)) {
      const plus = q.key !== 'O-';
      const drawn = q.key === 'NH3' && !same.some((x) => s.g.chg[x.atoms[0]] > 0) ? ' (the amine is protonated at this pH)' : '';
      add('charge', sign * sigma * damp, acid
        ? `${it}${sign > 0 ? drawn : ''} ${plus ? `put${s1} a positive charge near the new negative one. Opposite charges attract, which stabilizes the conjugate base.` : `already carr${n === 1 ? 'ies' : 'y'} a negative charge. Putting a second one nearby costs energy, because like charges repel.`}${lost}`
        : `${it}${sign > 0 ? drawn : ''} ${plus ? `already carr${n === 1 ? 'ies' : 'y'} a positive charge, which makes adding a second one nearby harder.` : `carr${n === 1 ? 'ies' : 'y'} a negative charge that attracts the positive one, which stabilizes the protonated form.`}${lost}`, atoms);
      return;
    }
    const pulls = sigma < 0;
    if (Math.abs(sigma) >= 0.03) {
      const text = q.key === 'Me' || q.key === 'alkyl'
        ? `${it}${place} push${s1 ? 'es' : ''} electron density toward the ${acid ? 'negative charge, which destabilizes the conjugate base' : 'nitrogen, which stabilizes the protonated form'}.`
        : pulls ? `${it}${lostH && sign > 0 ? ' (the acid has lost its H⁺ at this pH)' : ''}${place} pull${s1} electron density away through the σ bonds (induction${q.key === 'alkynyl' ? ': its sp carbon has more s character than an sp³ carbon, so it holds electrons more tightly' : hetero ? `: its ${element(hetero)} is electronegative` : ''}), which ${acid ? `stabilizes the negative charge` : 'destabilizes the positive charge of the protonated form'}.`
          : `${it}${place} push${s1 ? 'es' : ''} electron density toward the site.`;
      const cant = q.place === 'meta' && ACCEPTOR.has(q.key) && s.ring?.direct && s.family !== 'pyridine' ? ` From the meta position it can't share the ${acid ? 'charge' : 'lone pair'} by resonance.` : '';
      add('induction', sign * sigma * damp, text + cant + lost, atoms, drawnHere ? { dipoles: dipoles(same, pulls) } : {});
    }
    if (resonanceTold || Math.abs(pi) < 0.03 || typeof q.place === 'number') return;
    const meantime = q.twisted ? ' Groups on both sides crowd it out of the plane of the ring, so this effect is weaker than usual.' : '';
    if (pi < 0 && (ACCEPTOR.has(q.key) || (q.key === 'aza' && s.family === 'COOH'))) {
      const oxygens = q.key === 'NO2' ? 'its oxygens' : q.key === 'CN' ? 'its nitrogen' : q.key === 'SO2R' ? 'the sulfonyl oxygens' : 'its C=O oxygen';
      add('resonance', sign * pi * damp, (q.shares && s.ring?.direct
        ? acid ? `${it}, being ${q.place}, sit${s1} where resonance puts the negative charge. The conjugate base's lone pair spreads onto ${oxygens} too, which stabilizes it.` : `${it}, being ${q.place}, take${s1} the nitrogen lone pair onto ${oxygens} by resonance. That stabilizes the free base, and protonation ends it.`
        : acid ? `${it} also draw${s1} π electrons out of the ring from the ${q.place} position, which leaves the ring carbon beside the CO₂⁻ more positive. The charge itself stays on the two carboxylate oxygens.`
          : `${it} also draw${s1} π electrons out of the ring from the ${q.place} position, which destabilizes the positive charge on the ring nitrogen.`) + meantime + lost, atoms, sign > 0 && q.shares && s.ring?.direct ? { show: 'spread' } : {});
    } else if (pi > 0 && LONE_PAIR.has(q.key)) {
      add('resonance', sign * pi * damp, `${it}${place} give${s1} a lone pair to the ring by resonance. ${acid ? `That adds electron density ${s.ring?.direct ? 'where the negative charge would spread' : q.place === 'meta' ? 'to the ring that holds the CO₂⁻' : 'next to the negative charge'}, which destabilizes the conjugate base.` : `That ${s.family === 'pyridine' ? q.place === 'meta' ? 'adds electron density to the ring, which stabilizes the positive charge of the protonated form' : 'shares the positive charge of the protonated form, which stabilizes it' : 'pushes electron density back toward the nitrogen, so its lone pair is more available'}.`}${meantime}${lost}`, atoms);
    } else if (q.key === 'aza') {
      if (Math.abs(pi) >= 0.1) add('resonance', sign * pi * damp, `${it}${place} also accept${s1} ${acid ? 'part of the negative charge' : 'electron density'} by resonance.${lost}`, atoms, sign > 0 && q.shares ? { show: 'spread' } : {});
    } else if (q.key === 'Me' || q.key === 'alkyl') {
      const f = all[all.length - 1];
      if (f && f.cls === 'induction' && f.atoms.join() === atoms.join()) f.size += Math.abs(pi);
    }
  };
  // for DMAP and the like the donor's resonance is already the site's own, above
  const skipPi = (s: Site, q: Group) => !acid && s.family === 'pyridine' && LONE_PAIR.has(q.key) && donorsToProtonated(t.g, t.a).length !== donorsToProtonated(r.g, r.a).length && donorsToProtonated(s.g, s.a).some((x) => q.atoms.includes(x));
  // (an sp2 or aromatic neighbor the charge spreads into is resonance already told)
  const told = (s: Site, q: Group) => q.place === 0 && q.atoms.some((x) => s.core.includes(x));
  // (of two kinds of site in one molecule, a group is told where it moves the one a lot and hardly reaches the other:
  // a phenol's nitro groups, with an acid out on a chain)
  const total = (s: Site, l: Group[]) => l.reduce((sum, x) => { const p = pullOf(s, x); return sum + p.sigma + p.pi; }, 0);
  const alike = (s: Site, l: Group[]) => { const at = new Set(l.map((x) => x.atoms[0])); return s.groups.filter((x) => at.has(x.atoms[0])); };
  // (each of two sites is a group beside the other: that is not what sets them apart)
  const each = (s: Site, o: Site, l: Group[]) => l.some((x) => x.atoms.includes(o.a)) && o.groups.some((x) => x.atoms.includes(s.a));
  const telling = (s: Site, o: Site, l: Group[]) => !within || CHARGED.has(l[0].key) || (!each(s, o, l)
    && (r.family === t.family || (Math.abs(total(s, l)) >= 1 && Math.abs(total(o, alike(o, l))) < Math.abs(total(s, l)) / 3)));
  for (const q of byKind(more)) if (telling(t, r, q) && !told(t, q[0])) describe(t, q, 1, skipPi(t, q[0]));
  for (const q of byKind(fewer)) if (telling(r, t, q) && !told(r, q[0])) describe(r, q, -1, skipPi(r, q[0]));

  // ---- an internal hydrogen bond
  const hb = (s: Site): { donor: number } | null => {
    if (!acid || !s.ring) return null;
    const near = s.groups.find((q) => q.place === 'ortho' && (q.key === 'OH' || q.key === 'NH2' || q.key === 'CO2H'));
    return s.family === 'COOH' && near ? { donor: near.atoms.find((x) => s.g.hs[x] && s.g.z[x] !== 6) ?? near.atoms[0] } : null;
  };
  // (catechol: the same for a phenolate, whose neighbor OH holds the charge)
  const cat = (s: Site) => acid && s.family === 'phenol' && s.groups.some((q) => q.place === 'ortho' && q.key === 'OH');
  if (cat(t) !== cat(r)) add('hydrogen bond', cat(t) ? -1.3 : 1.3, `In ${cat(t) ? target.name : ref.name}, the neighboring O–H forms a hydrogen bond to the negative oxygen, which stabilizes the conjugate base.`, cat(t) ? t.groups.filter((q) => q.place === 'ortho' && q.key === 'OH').flatMap((q) => q.atoms) : []);
  const ht2 = hb(t), hr2 = hb(r);
  if (!!ht2 !== !!hr2) add('hydrogen bond', ht2 ? -1.6 : 1.6, `In ${ht2 ? target.name : ref.name}, the ${SYMBOL[(ht2 ? t : r).g.z[(ht2 ?? hr2)!.donor]]}–H beside the carboxylate forms a hydrogen bond to its negative oxygen, which stabilizes the conjugate base.`, ht2 ? [ht2.donor] : []);
  const held = (s: Site) => acid && s.family === 'phenol' && s.groups.some((q) => q.place === 'ortho' && ['NO2', 'CHO', 'COR', 'CO2R', 'CO2H', 'CONR2'].includes(q.key));
  if (held(t) !== held(r) && !(within && r.family !== t.family)) add('hydrogen bond', held(t) ? 0.5 : -0.5, `The acidic O–H of ${held(t) ? target.name : ref.name} is already hydrogen-bonded to the group beside it, which holds the hydrogen a little more tightly.`, held(t) ? [t.a] : []);

  // ---- solvation and size
  if (r.family === t.family && (acid ? t.family === 'alcohol' || t.family === 'COOH' : t.family === 'amine' || t.family === 'aniline')) {
    const base = (s: Site) => (!acid ? s.a : s.family === 'COOH' ? [...s.own][1] : to(s.g, s.a)[0]);
    const carbons = (s: Site) => (acid && base(s) === undefined ? 0 : to(s.g, base(s)).filter((x) => !s.own.has(x) && s.g.z[x] === 6).length);
    // (on nitrogen only alkyl carbons push: the ring of an aniline is its resonance, and a second one as well)
    const onN = (s: Site) => to(s.g, s.a).filter((x) => sp3Carbon(s.g, x)).length + (s.family === 'aniline' ? 1 : 0);
    const ct = acid ? carbons(t) : onN(t), cr = acid ? carbons(r) : onN(r);
    if (acid && ct !== cr && t.family === 'COOH') {
      add('induction', ct - cr, `${cap(ct > cr ? target.name : ref.name)} has a carbon group where ${ct > cr ? ref.name : target.name} has only a hydrogen. A carbon group pushes a little electron density toward the carboxylate, which makes its negative charge slightly less stable.`, ct > cr ? to(t.g, base(t)).filter((x) => !t.own.has(x)) : []);
    } else if (acid && ct !== cr) {
      add('solvation', ct - cr, `${cap(ct > cr ? target.name : ref.name)} is more sterically hindered around its negative oxygen, so solvent molecules can't get as close to stabilize the charge.`, ct > cr ? to(t.g, base(t)).filter((x) => x !== t.a) : []);
    } else if (acid && t.family === 'COOH') {
      // longer or branched chains beside the carboxylate: a small effect, and only when nothing else differs
      const chain = (s: Site) => { const c = to(s.g, base(s)).find((x) => !s.own.has(x) && sp3Carbon(s.g, x)); return c === undefined ? 0 : to(s.g, c).filter((x) => sp3Carbon(s.g, x)).length; };
      const d = chain(t) - chain(r);
      if (d && !all.length) add('solvation', d * 0.15, `${cap(d > 0 ? target.name : ref.name)} has a bulkier carbon chain beside the carboxylate, so solvent molecules stabilize its charge a little less well.`);
    } else if (!acid && ct !== cr) {
      const d = ct - cr;
      const weak = t.family === 'aniline' ? 0.3 : 1, alkyls = (s: Site | null) => (s ? to(s.g, s.a).filter((x) => sp3Carbon(s.g, x)) : []);
      add('induction', d * 1.1 * weak, `${cap(d > 0 ? target.name : ref.name)} has more alkyl groups on nitrogen. They push electron density toward it, which stabilizes the positive charge of the protonated form.`, alkyls(d > 0 ? t : within ? r : null), { dipoles: alkyls(d > 0 ? t : within ? r : null).map((x) => [x, (d > 0 ? t : r).a] as [number, number]) });
      // each N–H lost is a hydrogen bond to water lost by the ammonium ion; it tells most on the last
      const loss = [0, 0.1, 1.1, 3.2];
      add('solvation', -(loss[ct - (weak < 1 ? 1 : 0)] - loss[cr - (weak < 1 ? 1 : 0)]) * weak, `The protonated form of ${d > 0 ? target.name : ref.name} has fewer N–H bonds, so the solvent stabilizes it less through hydrogen bonds.`, d > 0 ? [t.a] : []);
    }
  }

  return verdictOf(ref, target, kind, all, [t.a, ...t.reach]);
}

/** With a capital to start a sentence: "tert-Butanol", not "Tert-butanol". */
const cap = (s: string) => s.replace(/^((?:tert|sec|cis|trans|n|o|m|p|[EZRSN,]+)-)?([a-z])/, (_, pre: string | undefined, c: string) => (pre ?? '') + c.toUpperCase());

const CLASS_WORDS: Record<FactorClass, string> = {
  atom: 'the atom that bears the charge', resonance: 'resonance', induction: 'induction', orbital: 'the type of orbital', aromaticity: 'aromaticity',
  charge: 'a charge nearby', 'hydrogen bond': 'an internal hydrogen bond', solvation: 'solvation',
};

function into(s: Site): string {
  const z = new Set(s.core.map((x) => s.g.z[x]));
  if (z.has(8)) return s.core.some((x) => isCarbonyl(s.g, x) || (s.g.z[x] === 8 && to(s.g, x).some((c) => isCarbonyl(s.g, c)))) ? 'the C=O' : 'the neighboring oxygens';
  return s.core.some((x) => s.g.arom.has(x)) ? 'the aromatic ring' : 'the neighboring π bond';
}

/** Why one spread is better than the other, in one sentence, or nothing where no one thing says it: what holds the charge, and then over how many atoms. */
function why(tg: Graph, ta: number[], rg: Graph, ra: number[], better: boolean): string {
  const count = (g: Graph, l: number[], z: number) => l.filter((x) => g.z[x] === z).length;
  const [wg, wl] = better ? [rg, ra] : [tg, ta], [bg, bl] = better ? [tg, ta] : [rg, ra];
  const end = `so this is ${better ? 'more' : 'less'} stable.`;
  for (const z of [8, 7]) {
    // (an element there is more of in the better one holds the charge better than what the other has instead)
    const instead = [7, 6].filter((x) => x < z && count(wg, wl, x) > count(bg, bl, x));
    if (count(bg, bl, z) > count(wg, wl, z) && instead.length) return `${cap(element(z))} holds negative charge better than ${list(instead.map(element))}, ${end}`;
    if (count(bg, bl, z) !== count(wg, wl, z)) break;
  }
  return bl.length > wl.length ? `Spreading it over ${better ? 'more' : 'fewer'} atoms makes it ${better ? 'more' : 'less'} stable.` : '';
}

/** Closer than this, no cause is named for the difference: the effects at play are only listed. */
const CLOSE = 1;

function verdictOf(ref: PkaSubject, target: PkaSubject, kind: Kind, all: Factor[], shared: number[]): Explanation {
  const d = target.pka - ref.pka;
  const sum = (l: Factor[]) => l.reduce((s, f) => s + f.size, 0);
  // (where one group works both ways, resonance is what sets its position apart, so it is told first)
  const rank = (f: Factor) => f.size * (f.cls === 'resonance' ? 1.5 : 1);
  const sorted = [...all].sort((p, q) => rank(q) - rank(p));
  const wanted = d < 0 ? 'lowers' : 'raises';
  const reasons = sorted.filter((f) => f.effect === wanted), against = sorted.filter((f) => f.effect !== wanted);
  const classes = (l: Factor[]) => [...new Set(l.map((f) => f.cls))];
  const word = d < 0 ? 'lower' : 'higher';
  const unsure = target.range ? target.range.low <= ref.pka && target.range.high >= ref.pka : false;
  const factors = (l: FactorClass[]) => list(l.map((c) => CLASS_WORDS[c]));
  if (Math.abs(d) < 0.1 || unsure) {
    // (reasons all one way would explain a difference that isn't there)
    const both = reasons.length > 0 && against.length > 0;
    return { verdict: 'same', classes: both ? classes(sorted) : [], reasons: both ? reasons : [], against: both ? against : [], shared, summary: `${unsure && Math.abs(d) >= 0.1 ? `This estimate can't tell the two apart: ${ref.name}'s value is inside its range.` : `About the same as ${ref.name}.`}${both ? ' These effects work against each other:' : ''}` };
  }
  // (a lower pKa is a stronger acid, which is easily mixed up, so both are said)
  const than = (much: string) => `${kind === 'acid' ? 'pKa' : 'pKaH'} (${much}${(kind === 'acid') === (d < 0) ? 'more' : 'less'} ${kind === 'acid' ? 'acidic' : 'basic'}) than ${ref.name}.`, far = `${cap(word)} ${than('')}`;
  // (what an estimate is typically off by, and too little to put down to one of several effects)
  if (Math.abs(d) < CLOSE) return { verdict: 'close', classes: classes(sorted), reasons, against, shared, summary: `Slightly ${word} ${than('slightly ')}${all.length ? ' Effects at play:' : ''}` };
  if (!reasons.length) return { verdict: 'unexplained', classes: [], reasons, against, shared, summary: `${far} ${against.length ? 'The effects covered here point the other way, so something else matters more, or the estimate is off.' : "The common effects don't account for the difference."}` };
  const net = sum(reasons) - sum(against);
  const cls = classes(reasons.filter((f) => f.size >= 0.15 * reasons[0].size));
  if (against.length && net < 0.25 * sum(reasons)) return { verdict: 'competing', classes: cls, reasons, against, shared, summary: `${far} Effects compete here, with ${factors(cls)} on the side of the ${word} value.` };
  const main = `${far} Main factor${cls.length === 1 ? '' : 's'}: ${factors(cls)}.`;
  if (net < Math.abs(d) / 3) return { verdict: 'partly', classes: cls, reasons, against, shared, summary: `${main} Other effects probably add to a difference this large.` };
  return { verdict: 'explained', classes: cls, reasons, against, shared, summary: main };
}
