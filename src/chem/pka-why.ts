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
  /** Its value is for another solvent, or stands for a kind of site: good for which way the pKa goes, not for how far. */
  rough?: boolean;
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
  /** Groups to draw charged, as they are in water where this counts. */
  ions?: number[];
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
      // (a carbanion beside an S=O is stabilized by its pull, not by a C=S bond)
      if (s.at === start && g.z[start] === 6 && g.z[y] === 16) continue;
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

/**
 * Whether the O, N or S at `x`, bonded to `from`, is a plain lone-pair donor: a hydroxyl, ether, amine or sulfide
 * whose other bonds all go to hydrogen or to ordinary carbon. Anything else on it (an SO₂, a P, another
 * heteroatom, an acyl group, a fluorinated carbon) takes the pair for itself or pulls more than the atom gives, and
 * which wins isn't told from the structure. Every rule that calls an atom a donor asks here. `system`: atoms already in the
 * π system the pair goes into.
 */
function plainDonor(g: Graph, x: number, from: number, system: ReadonlySet<number> = new Set()): boolean {
  if (![7, 8, 16].includes(g.z[x]) || g.chg[x] || g.nb[x].some((b) => b.bo > 1 && !g.arom.has(x))) return false;
  const halogens = (c: number) => to(g, c).some((y) => HALOGENS.has(g.z[y]));
  return to(g, x).every((c) => c === from || system.has(c) || (g.z[c] === 6 && !g.chg[c]
    && (g.arom.has(c) || (g.nb[c].every((b) => b.bo === 1 || g.z[b.to] === 6) && g.nb[c].every((b) => b.bo < 3) && to(g, c).every((y) => y === x || (g.z[y] === 6 && !(sp3Carbon(g, y) && halogens(y))))))));
}

/** Heteroatoms whose lone pair shares the positive charge once `site` (the N or O of a C=N or C=O) is protonated; `unsure` where one there is no plain donor. */
function donorsToProtonated(g: Graph, site: number): number[] & { unsure?: boolean } {
  const dbl = g.nb[site].find((b) => b.bo === 2);
  if (!dbl) return [];
  const plus = new Set([dbl.to]), queue = [dbl.to], donors = new Set<number>(), on = new Map<number, number>();
  while (queue.length) {
    const c = queue.shift()!;
    for (const { to: y, bo } of g.nb[c]) {
      if (y === site || bo !== 1) continue;
      // (a thiazole's S or an oxazole's O gives the ring a pair already, and pulls more than it adds)
      if (g.arom.has(y) && (g.z[y] === 8 || g.z[y] === 16)) continue;
      if ([7, 8, 16].includes(g.z[y]) && g.chg[y] === 0 && g.nb[y].every((b) => b.bo === 1)) { donors.add(y); on.set(y, c); continue; }
      const w = g.nb[y].find((b) => b.bo === 2 && b.to !== c)?.to;
      if (w !== undefined && (g.z[y] === 6 || g.z[y] === 7) && g.z[w] === 6 && !plus.has(w)) { plus.add(w); queue.push(w); }
    }
  }
  // (an aromatic ring has another set of double bonds as well: the plus reaches every ring carbon ortho and para to the site)
  for (const ring of g.rings) {
    const at = ring.indexOf(site);
    if (ring.length !== 6 || at < 0 || !ring.every((x) => g.arom.has(x))) continue;
    for (const k of [1, 3, 5]) for (const y of to(g, ring[(at + k) % 6])) if (!ring.includes(y) && g.z[ring[(at + k) % 6]] === 6 && [7, 8, 16].includes(g.z[y]) && g.chg[y] === 0 && !g.arom.has(y) && g.nb[y].every((b) => b.bo === 1)) { donors.add(y); on.set(y, ring[(at + k) % 6]); }
  }
  const system = new Set([...plus, ...g.rings.filter((r) => r.includes(site)).flat()]);
  return Object.assign([...donors], { unsure: [...donors].some((y) => !plainDonor(g, y, on.get(y)!, system)) });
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
  NO2: ['nitro group', 'nitro groups'], CN: ['cyano group', 'cyano groups'], CF3: ['CF₃ group', 'CF₃ groups'], CHO: ['aldehyde group', 'aldehyde groups'],
  COR: ['ketone carbonyl group', 'ketone carbonyl groups'], CO2R: ['ester group', 'ester groups'], CO2H: ['COOH group', 'COOH groups'], CONR2: ['amide group', 'amide groups'],
  SO2R: ['sulfonyl group', 'sulfonyl groups'], SOR: ['sulfinyl group', 'sulfinyl groups'], CCl3: ['CCl₃ group', 'CCl₃ groups'],
  CHF2: ['CHF₂ group', 'CHF₂ groups'], CH2F: ['CH₂F group', 'CH₂F groups'], CH2Cl: ['CH₂Cl group', 'CH₂Cl groups'], CH2Br: ['CH₂Br group', 'CH₂Br groups'], CH2I: ['CH₂I group', 'CH₂I groups'],
  F: ['fluorine atom', 'fluorine atoms'], Cl: ['chlorine atom', 'chlorine atoms'], Br: ['bromine atom', 'bromine atoms'], I: ['iodine atom', 'iodine atoms'],
  OH: ['OH group', 'OH groups'], OR: ['alkoxy group', 'alkoxy groups'], OCOR: ['acyloxy group', 'acyloxy groups'], NH2: ['NH₂ group', 'NH₂ groups'], NR2: ['amino group', 'amino groups'],
  NHCOR: ['amido group', 'amido groups'], NHSO2R: ['sulfonamido group', 'sulfonamido groups'], OTf: ['triflate group', 'triflate groups'], OSO2R: ['sulfonate ester group', 'sulfonate ester groups'], SR: ['sulfide group', 'sulfide groups'], SH: ['SH group', 'SH groups'], Me: ['methyl group', 'methyl groups'], alkyl: ['alkyl group', 'alkyl groups'],
  aryl: ['heteroaryl ring', 'heteroaryl rings'], vinyl: ['C=C', 'C=C bonds'], alkynyl: ['alkynyl group', 'alkynyl groups'], aza: ['other ring nitrogen', 'other ring nitrogens'],
  NH3: ['NH₃⁺ group', 'NH₃⁺ groups'], NMe3: ['quaternary ammonium group', 'quaternary ammonium groups'], P: ['phosphonium group', 'phosphonium groups'], 'O-': ['CO₂⁻ group', 'CO₂⁻ groups'],
};
/** Methoxy and aryloxy by their own names, any other ether oxygen (or a mix) as alkoxy. */
function oxyName(g: Graph, same: Group[]): [string, string] {
  const all = (fits: (c: number) => boolean) => same.every((q) => to(g, q.atoms[0]).some((c) => c !== q.on && fits(c)));
  const name = all((c) => sp3Carbon(g, c) && g.hs[c] === 3) ? 'methoxy' : all((c) => g.arom.has(c)) ? 'aryloxy' : 'alkoxy';
  return [`${name} group`, `${name} groups`];
}
/** The electronegative element a group withdraws electron density with, where one atom of it says why. */
const PULLS_BY: Record<string, string> = { F: 'fluorine', Cl: 'chlorine', Br: 'bromine', I: 'iodine', OH: 'oxygen', OR: 'oxygen', OCOR: 'oxygen', OTf: 'oxygen', OSO2R: 'oxygen', aza: 'nitrogen' };
const CHARGED = new Set(['NH3', 'NMe3', 'P', 'O-']);
/** Groups that take a ring's electrons into themselves by resonance, and those that give a lone pair. */
const ACCEPTOR = new Set(['NO2', 'CN', 'CHO', 'COR', 'CO2R', 'CO2H', 'CONR2', 'SO2R']);
const LONE_PAIR = new Set(['OH', 'OR', 'OCOR', 'NH2', 'NR2', 'NHCOR', 'NHSO2R', 'SR', 'SH', 'F', 'Cl', 'Br', 'I']);
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const many = (n: number, [one, more]: [string, string]) => (n === 1 ? `the ${one}` : `the ${NUMBER[n] ?? n} ${more}`);

/** By this pH an amine on sp³ carbon has mostly lost the H⁺ it took (amino acids' are near 9, simple amines' 10 to 11). */
const AMINE_FREE = 9.3;

/** Groups by their row in Table I of the Hammett survey (src/kb/hammett-data.ts): a carbon with halogens on a ring (no alkyl group, since it pulls), and sulfonate esters (OSO₂CF₃, OSO₂CH₃). */
const HALOALKYL: Record<string, number> = { CHF2: 103, CH2F: 122, CH2Cl: 120, CH2Br: 119, CH2I: 125 }, BY_ROW: Record<string, number> = { ...HALOALKYL, OTf: 80, OSO2R: 150 };
/** The field constant F, the pull through bonds and space alone, of a group beside a pyridine nitrogen. σm holds some resonance too, which hides an alkoxy group's pull. */
const FIELD_ROWS: Record<string, number> = { F: 15, Cl: 5, Br: 2, I: 28, OR: 142, OCOR: 202 };
const tableRow = (row: number) => HAMMETT.find((x) => x.row === row);
const constants = (key: string): readonly [number, number, number] | undefined => {
  if (!(key in BY_ROW)) return SIGMA[key];
  const h = tableRow(BY_ROW[key]);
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

/** An acyl carbon of a plain carboxylic ester or amide at `x`: with hydrogen or carbon on its other side (no carbonate, carbamate, urea or trifluoroacetyl). */
const plainAcyl = (g: Graph, c: number, x: number): boolean => isCarbonyl(g, c) && to(g, c).every((y) => y === x || order(g, c, y) === 2 || (g.z[y] === 6 && !to(g, y).some((f) => HALOGENS.has(g.z[f]))));

/** The group that starts at `x`, attached to `from`: its key and atoms, or null (plain carbon, hydrogen). */
function groupAt(g: Graph, x: number, from: number, kind: Kind, pka: number): { key: string; atoms: number[] } | null {
  const rest = to(g, x).filter((b) => b !== from);
  if (HALOGENS.has(g.z[x])) return { key: SYMBOL[g.z[x]], atoms: [x] };
  if (g.z[x] === 8) {
    if (g.chg[x] < 0) return { key: 'O-', atoms: [x] };
    if (g.hs[x]) return { key: 'OH', atoms: [x] };
    if (order(g, x, from) === 2) return null;
    const s = rest.find((b) => g.z[b] === 16);
    if (s !== undefined) return terminalO(g, s).length !== 2 || to(g, s).some((c) => c !== x && g.z[c] !== 6 && order(g, s, c) === 1) ? null : { key: to(g, s).some((c) => to(g, c).filter((f) => g.z[f] === 9).length === 3) ? 'OTf' : 'OSO2R', atoms: [x] };
    // (on N, P, Si or B it is no alkoxy group, and has no constant here)
    if (rest.some((b) => isCarbonyl(g, b))) return rest.every((b) => plainAcyl(g, b, x)) ? { key: 'OCOR', atoms: [x] } : null;
    return plainDonor(g, x, from) ? { key: 'OR', atoms: [x] } : null;
  }
  if (g.z[x] === 7) {
    if (g.arom.has(x)) return { key: 'aryl', atoms: [x] };
    if (terminalO(g, x).length === 2) return { key: 'NO2', atoms: [x, ...terminalO(g, x)] };
    if (g.nb[x].some((b) => b.bo >= 2)) return null;
    if (rest.some((b) => isCarbonyl(g, b))) return g.hs[x] && rest.every((b) => plainAcyl(g, b, x)) ? { key: 'NHCOR', atoms: [x] } : null;
    if (rest.some((b) => terminalO(g, b).length === 2 && g.z[b] === 16)) return g.hs[x] && to(g, rest[0]).every((b) => b === x || g.z[b] === 6 || order(g, rest[0], b) === 2) ? { key: 'NHSO2R', atoms: [x] } : null;
    if (g.chg[x] > 0) return { key: g.hs[x] ? 'NH3' : 'NMe3', atoms: [x] };
    // (a hydrazine, a hydroxylamine, an N–P: no amine)
    if (rest.some((b) => g.z[b] !== 6)) return null;
    // an amine on sp3 carbon next to an acid is protonated at the pH where the acid loses its hydrogen
    // (one in a guanidine or amidine is no amine, and has no constant of its own here)
    if (!g.arom.has(from) && rest.some((b) => g.nb[b].some((c) => c.bo === 2 && g.z[c.to] === 7))) return null;
    const alkylAmine = !g.arom.has(from) && to(g, x).every((b) => sp3Carbon(g, b));
    if (kind === 'acid' && alkylAmine && pka < AMINE_FREE) return { key: 'NH3', atoms: [x] };
    if (!plainDonor(g, x, from)) return null;
    return { key: g.hs[x] === 2 ? 'NH2' : 'NR2', atoms: [x] };
  }
  if (g.z[x] === 15) return g.chg[x] > 0 ? { key: 'P', atoms: [x] } : null;
  if (g.z[x] === 16) {
    const o = terminalO(g, x), acidic = rest.some((b) => g.z[b] === 8 && (g.hs[b] || g.chg[b] < 0) && !(g.chg[x] > 0));
    // (a sulfonic or sulfinic acid has lost its own H⁺ by here: neither constant fits it)
    if (acidic || rest.some((b) => order(g, x, b) === 2 && g.z[b] !== 8)) return null;
    if (!o.length && !plainDonor(g, x, from)) return null;
    return { key: o.length === 2 ? 'SO2R' : o.length === 1 ? 'SOR' : g.hs[x] ? 'SH' : 'SR', atoms: [x, ...o] };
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
  /** Where a group is near that nothing here is known of: then no reasons are given, since the largest may be missing. */
  strange: number[];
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
  const strange: number[] = [];
  if (g.arom.has(a) && !six(a)) { /* (an indole's or a benzimidazole's N: the ring fused on has no ortho, meta and para to it) */ }
  else if (six(a)) ring = { atoms: six(a)!, ipso: a, direct: g.z[a] === 7 };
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
        if (!grp && !sp3Carbon(g, x)) strange.push(x);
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
      // (a halogen on a carbanion that resonance stabilizes still pulls. An F, O or N there has a lone pair that repels the charge too, and which wins can't be told)
      const onCarbanion = kind === 'acid' && g.z[a] === 6 && !n && !own.has(x) && reach.size > 0 && !reach.has(x);
      if ((onCarbanion && [7, 8, 9].includes(g.z[x]) && !(g.chg[x] > 0)) || (!grp && n < 2 && g.z[x] !== 6 && ![x, ...to(g, x)].some((y) => reach.has(y)))) strange.push(x);
      if (grp && !(grp.key === 'CF3')) { if (n > 0 || !reach.size || own.size > 1 || CHARGED.has(grp.key) || (g.z[a] === 6 && g.z[x] === 16) || (onCarbanion && HALOGENS.has(g.z[x]))) push(grp.key, n, grp.atoms[0] === x ? grp.atoms : [x, ...grp.atoms.filter((y) => y !== x)], from); if (!plain) continue; }
      if (plain && n < 4) to(g, x).filter((y) => !seen.has(y)).forEach((y) => next.push({ x: y, from: x, n: n + 1 }));
    }
    edge = next;
  }
  if (own.size > 1 && ring) groups.push({ key: 'aryl', place: 0, atoms: [ring.ipso, ...ring.atoms.filter((x) => x !== ring!.ipso)], on: acidC!, shares: false });
  const core = [...reach].filter((x) => !taken.has(x) || (!ring?.direct && !groups.some((q) => typeof q.place === 'string' && q.atoms.includes(x))));
  return { g, a, kind, own, ring, reach, groups, core, family, strange };
}

/** What kind of acid or base a site is, from the structure alone: it picks the simple compound to compare it with. */
export function siteKind(json: string, atom: number, kind: Kind): string {
  const s = siteOf({ name: '', json, atom, pka: 0 }, kind), { g, a } = s, z = g.z[a], ring = g.rings.some((r) => r.includes(a));
  if (kind === 'base') {
    if (s.family === 'amine') return g.hs[a] >= 2 ? 'primary amine' : g.hs[a] ? (ring ? 'cyclic amine' : 'secondary amine') : 'tertiary amine';
    if (s.family === 'pyridine' || s.family === 'aniline') return s.family;
    if (z !== 7) return 'other';
    if (g.arom.has(a)) return g.rings.some((r) => r.length === 5 && r.includes(a)) ? 'azole' : 'pyridine';
    const c = g.nb[a].find((b) => b.bo === 2 && g.z[b.to] === 6)?.to, amino = c === undefined ? 0 : to(g, c).filter((x) => x !== a && g.z[x] === 7).length;
    return amino === 2 ? 'guanidine' : amino === 1 ? 'amidine' : 'other';
  }
  if (s.family === 'COOH') return to(g, a).flatMap((c) => to(g, c)).some((x) => g.arom.has(x)) ? 'aromatic acid' : 'COOH';
  if (s.family !== 'other') return s.family;
  // (an O–H on a three-bonded boron takes a hydroxide ion at the boron rather than losing its H⁺)
  if (z === 8 && to(g, a).some((x) => g.z[x] === 5 && !g.chg[x])) return 'boron';
  if (z === 7) return 'N–H';
  if (z !== 6) return 'other';
  const next = to(g, a);
  if (next.some((x) => g.z[x] === 7 && terminalO(g, x).length > 1)) return 'nitro C–H';
  return next.filter((x) => isCarbonyl(g, x)).length > 1 ? 'dicarbonyl C–H' : 'C–H';
}

/** Whether all that is bonded to `atom` beyond `part` is alkyl. */
export function alkylOnly(json: string, atom: number, part: readonly number[]): boolean {
  const g = graphOf(json);
  return to(g, atom).every((x) => part.includes(x) || sp3Carbon(g, x));
}

/** Whether the group at `atom` is across a C=C from another polar group, where cis and trans differ (maleic and fumaric acid). */
export function geometryMatters(json: string, atom: number): boolean {
  const g = graphOf(json), polar = (x: number) => g.z[x] !== 6 || g.nb[x].some((b) => g.z[b.to] === 7 || g.z[b.to] === 8);
  const carbon = (x: number) => g.z[x] === 6 && !g.arom.has(x);
  return [atom, ...to(g, atom)].flatMap((x) => to(g, x).filter(carbon).map((near) => [x, near])).some(([from, near]) => g.nb[near].some(({ to: far, bo }) => {
    // (one in a ring has one geometry only, and with two polar groups, or none, at an end there is nothing to tell apart)
    if (bo !== 2 || far === from || !carbon(far) || g.rings.some((r) => r.includes(near) && r.includes(far))) return false;
    const ends = (x: number, y: number) => to(g, x).filter((b) => b !== y && polar(b)).length;
    return polar(from) && ends(near, far) === 1 && ends(far, near) === 1;
  }));
}

/** What a chemist calls the group at `atom`, where the structure says it: null for the usual ones, which the rules (src/chem/pka.ts) or the simplest compound name. */
export function groupHint(json: string, atom: number, kind: Kind): string | null {
  const g = graphOf(json), next = to(g, atom), z = g.z[atom], beside = (n: number) => next.filter((x) => g.z[x] === n);
  const acyl = next.filter((x) => isCarbonyl(g, x)).length, oxo = (x: number) => terminalO(g, x).filter((o) => order(g, x, o) === 2).length;
  const aryl = next.filter((x) => g.arom.has(x)), doubled = (x: number, n: number) => g.nb[x].some((b) => b.bo === 2 && g.z[b.to] === n);
  const heteroaryl = aryl.some((x) => g.rings.some((r) => r.includes(x) && r.some((y) => g.z[y] !== 6)));
  if (kind === 'base') {
    if (z === 8) return !next.length ? 'water' : beside(7).length ? 'N-oxide O' : acyl ? 'carbonyl O' : 'oxygen';
    if (z === 15) return 'phosphine P';
    if (z === 16) return 'sulfur';
    if (z !== 7 || g.arom.has(atom)) return null;
    if (!next.length) return 'ammonia';
    const single = next.every((x) => order(g, atom, x) === 1);
    return !single ? null : acyl ? 'amide N' : heteroaryl ? 'amino N' : !aryl.length && !acyl && next.some((x) => g.z[x] === 6 && doubled(x, 6)) ? 'enamine N' : next.some((x) => g.z[x] === 7) ? 'hydrazine N' : null;
  }
  if (HALOGEN.has(z) && !next.length) return 'hydrogen halide';
  if (z === 8) {
    const s = beside(16)[0];
    if (!next.length) return 'water';
    if (beside(8).length) return next.some((x) => to(g, x).some((y) => isCarbonyl(g, y))) ? 'peroxy acid' : 'peroxide OH';
    if (beside(14).length) return 'silanol OH';
    for (const x of beside(15)) {
      const on = to(g, x), c = on.filter((y) => g.z[y] === 6).length;
      if (on.length === 4 && on.every((y) => [6, 8].includes(g.z[y])) && c < 3) return ['phosphoric acid', 'phosphonic acid', 'phosphinic acid'][c];
    }
    if (beside(6).some((x) => to(g, x).length === 3 && to(g, x).every((y) => g.z[y] === 8 && to(g, y).length === 1))) return 'carbonic acid';
    if (next.some((x) => HALOGEN.has(g.z[x]))) return 'halogen oxyacid';
    const n = beside(7).find((x) => terminalO(g, x).length);
    if (n !== undefined && next.length === 1 && to(g, n).every((x) => g.z[x] === 8)) return terminalO(g, n).length > 1 ? 'nitric acid' : 'nitrous acid';
    if (s !== undefined) {
      const more = to(g, s).some((x) => x !== atom && g.z[x] === 8 && (g.hs[x] || g.chg[x] < 0));
      return !oxo(s) ? 'sulfenic acid' : oxo(s) < 2 ? (more ? 'sulfurous acid' : 'sulfinic acid') : more ? 'sulfuric acid' : to(g, s).every((x) => g.z[x] === 8) ? 'sulfate ester O–H' : null;
    }
    return next.some((x) => g.z[x] === 6 && !g.arom.has(x) && !acyl && doubled(x, 6)) ? 'enol OH' : null;
  }
  if (z === 15) return 'P–H';
  if (z === 7) {
    if (!next.length) return 'ammonia N–H';
    if (g.arom.has(atom)) return null;
    if (beside(16).some((x) => oxo(x) === 2)) return 'sulfonamide N–H';
    if (acyl) return acyl > 1 ? 'imide N–H' : 'amide N–H';
    // (a ring's double bonds can be drawn either way, so they name nothing)
    if (heteroaryl) return 'amino N–H';
    if (next.some((x) => doubled(x, 16))) return 'thioamide N–H';
    if (beside(7).some((x) => doubled(x, 7) && to(g, x).length === 2)) return next.length === 1 && g.hs[atom] === 1 ? 'hydrazoic acid' : 'N–H';
    if (next.some((x) => g.z[x] === 6 && doubled(x, 7))) return 'amidine N–H';
    return aryl.length ? 'aniline N–H' : 'N–H';
  }
  if (z !== 6) return null;
  if (hybrid(g, atom) === 1 && beside(7).length) return 'hydrogen cyanide';
  if (g.arom.has(atom)) return 'aromatic C–H';
  if (acyl !== 1 || simplestLike(json, atom) || next.length > 1 && siteKind(json, atom, kind) !== 'C–H') return null;
  const on = next.filter((x) => isCarbonyl(g, x)).flatMap((c) => to(g, c)).filter((x) => x !== atom);
  return on.some((x) => g.z[x] === 7) ? 'amide α C–H' : on.some((x) => g.z[x] === 8 && g.hs[x]) ? 'acid α C–H' : 'carbonyl α C–H';
}
const HALOGEN = new Set([9, 17, 35, 53]);

/** The simplest compound (by its name in the Knowledge Base's Key pKa Values) with the group that makes a site an acid, where the group is a common one; none where two such groups, or an unusual one, do. */
export function simplestLike(json: string, atom: number): string | null {
  const g = graphOf(json), z = (x: number) => g.z[x], next = to(g, atom);
  const acyl = next.filter((x) => isCarbonyl(g, x)), ring = next.some((x) => g.arom.has(x));
  if (g.chg[atom] || g.arom.has(atom)) return null;
  // (a C=S, C=N or N-acyl beside it moves an N–H far from aniline's)
  if (z(atom) === 7 && next.some((x) => !acyl.includes(x) && !g.arom.has(x) && g.nb[x].some((b) => b.bo > 1))) return null;
  if (z(atom) === 7) return acyl.length === 1 && next.every((x) => z(x) === 6) ? (ring ? 'Acetanilide' : 'Acetamide') : !acyl.length && ring && next.every((x) => z(x) === 6) ? 'Aniline (N–H)' : null;
  if ((z(atom) === 8 || z(atom) === 16) && next.length === 1 && sp3Carbon(g, next[0])) return z(atom) === 8 ? 'Ethanol' : 'Ethanethiol';
  if (z(atom) === 8 && next.length === 1 && z(next[0]) === 7) {
    const on = to(g, next[0]).filter((x) => x !== atom);
    return on.some((x) => isCarbonyl(g, x)) ? 'Acetohydroxamic acid' : on.length === 1 && order(g, next[0], on[0]) === 2 && z(on[0]) === 6 ? (to(g, on[0]).some((x) => g.arom.has(x)) ? null : 'Acetone oxime') : null;
  }
  if (z(atom) !== 6) return null;
  if (hybrid(g, atom) === 1) return next.every((x) => z(x) === 6) ? 'Phenylacetylene' : null;
  if (!sp3Carbon(g, atom)) return null;
  const pulls = next.flatMap((x): string[] => {
    const oxo = terminalO(g, x).filter((o) => order(g, x, o) === 2).length;
    if (z(x) === 6 && oxo) {
      const on = to(g, x).filter((y) => y !== atom && order(g, x, y) === 1);
      return [g.hs[x] ? 'Acetaldehyde' : on.some((y) => z(y) === 8) ? (on.some((y) => z(y) === 8 && g.hs[y]) ? '' : 'Ethyl acetate') : on.some((y) => z(y) === 7) ? '' : on.every((y) => z(y) === 6) ? 'Acetone' : ''];
    }
    if (z(x) === 6 && g.nb[x].some((b) => b.bo === 3 && z(b.to) === 7)) return ['Acetonitrile'];
    if (z(x) === 16) return [g.chg[x] || to(g, x).some((y) => z(y) !== 6 && !terminalO(g, x).includes(y)) ? '' : oxo === 2 ? 'Dimethyl sulfone' : oxo === 1 ? 'Dimethyl sulfoxide' : ''];
    return z(x) === 6 || z(x) === 1 ? [] : [''];
  });
  return pulls.length ? (pulls.length === 1 && pulls[0]) || null : ring ? 'Toluene' : null;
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
    if (s.family === 'amine') return { sigma: (AMINE_INC[q.key]?.[q.place <= 1 ? 0 : 1] ?? (CHARGED.has(q.key) ? -3 : 0)) * 0.4 ** Math.max(0, q.place - 2), pi: 0 };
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
export interface RankedSite { atom: number; pka: number; group: string }

/**
 * Why one site of a molecule is more (or less) acidic or basic than another of the same molecule.
 * Between two kinds of group the rest of the molecule is much the same for both, so only what sets
 * the sites themselves apart is told, not each substituent as each of them feels it.
 */
export function explainSites(json: string, other: RankedSite, site: RankedSite, kind: Kind): Explanation {
  const same = other.group === site.group;
  const sub = (x: RankedSite, name: string): PkaSubject => ({ name, json, atom: x.atom, pka: x.pka });
  return explain(sub(other, `the ${same ? 'other ' : ''}${other.group}`), sub(site, `this ${site.group}`), kind, true);
}

function explain(ref: PkaSubject, target: PkaSubject, kind: Kind, within: boolean): Explanation {
  const r = siteOf(ref, kind), t = siteOf(target, kind);
  // (in one molecule it can be the other site's own group, which that site's value tells)
  const odd = (s: Site, o: Site) => s.strange.some((x) => !within || ![o.a, ...to(o.g, o.a), ...to(o.g, o.a).flatMap((y) => to(o.g, y))].includes(x));
  const silent = verdictOf(ref, target, kind, [], [t.a, ...t.reach]);
  if (odd(r, t) || odd(t, r)) return silent;
  // (the other site's own atoms are its own to explain: an oxime's charge isn't spread onto the acid across the ring)
  if (within) for (const [s, o] of [[t, r], [r, t]]) if (!s.ring && o.ring && ![...s.own].some((x) => o.own.has(x))) s.core = s.core.filter((x) => !o.own.has(x));
  // (nor is what holds one site a group on the other: an alkyne's own C≡C is not told as pulling on the amine beside it, nor back;
  // one on the site's own aromatic ring is, as a phenol's charge does reach a ketone there)
  if (within) for (const [s, o] of [[t, r], [r, t]]) s.groups = s.groups.filter((q) => !q.atoms.includes(o.a) && !(o.kind === 'acid' && typeof q.place === 'number' && (o.g.z[o.a] === 6 ? q.atoms.some((x) => o.reach.has(x) || to(o.g, o.a).includes(x)) : o.g.z[o.a] === 7 && q.atoms.some((x) => isCarbonyl(o.g, x) && to(o.g, o.a).includes(x)))));
  const all: Factor[] = [];
  const add = (cls: FactorClass, change: number, text: string, atoms: number[] = [], look: Pick<Factor, 'dipoles' | 'show' | 'ions'> = {}) => {
    if (Math.abs(change) >= 0.03) all.push({ cls, effect: change < 0 ? 'lowers' : 'raises', size: Math.abs(change), text, atoms, ...(look.dipoles?.length ? { dipoles: look.dipoles } : {}), ...(look.show ? { show: look.show } : {}), ...(look.ions ? { ions: look.ions } : {}) });
  };
  /** Which way the bond to each of these groups is polarized: from its positive end to its negative one. */
  const dipoles = (groups: Group[], pulls: boolean): [number, number][] => groups.filter((q) => q.on >= 0).map((q) => (pulls ? [q.on, q.atoms[0]] : [q.atoms[0], q.on]));
  const acid = kind === 'acid';
  const zr = r.g.z[r.a], zt = t.g.z[t.a];

  /** The conjugate base of what the target is compared with, by name: of one site, where both are in one molecule. */
  const ion = (x: PkaSubject) => (within ? `the conjugate base formed at ${x.name}` : `the conjugate base of ${x.name}`);

  // ---- the atom
  if (zr !== zt) {
    const row = period(zt) - period(zr);
    if (acid) {
      if (row) add('atom', row > 0 ? -6 : 6, `The conjugate base has its negative charge on ${element(zt)} instead of ${element(zr)}. ${cap(element(row > 0 ? zt : zr))} is larger and more polarizable, so it stabilizes a negative charge better by dispersing it over a larger volume.`, [t.a]);
      else add('atom', (EN[zr] - EN[zt]) * 18, `The conjugate base has its negative charge on ${element(zt)} instead of ${element(zr)}. ${cap(element(EN[zt] > EN[zr] ? zt : zr))} is more electronegative, so it stabilizes a negative charge better.`, [t.a]);
    } else if (row) add('atom', row > 0 ? -4 : 4, `The lone pair is on ${element(zt)} instead of ${element(zr)}. ${cap(element(row > 0 ? zt : zr))} is larger and its lone pair more diffuse, so it bonds to H⁺ less strongly.`, [t.a]);
    else add('atom', (EN[zr] - EN[zt]) * 18, `The lone pair is on ${element(zt)} instead of ${element(zr)}. ${cap(element(EN[zt] > EN[zr] ? zt : zr))} is more electronegative and holds its lone pair more tightly, so the lone pair is less available for protonation.`, [t.a]);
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
  // (indene, fluorene: the six are of the five-membered ring alone)
  const fused = (s: Site) => s.g.rings.some((q) => q.includes(s.a) && s.g.rings.some((o) => o !== q && o.filter((x) => q.includes(x)).length > 1));
  const ra = aromatic(r), ta = aromatic(t);
  if (Math.sign(ra) !== Math.sign(ta)) {
    if (acid) {
      const [who, sign, val, atoms] = ta ? [target.name, -1, ta, t.g.rings.find((q) => q.includes(t.a)) ?? []] as const : [ref.name, 1, ra, []] as const;
      if (val > 0) add('aromaticity', sign * 16, `Deprotonation of ${who} gives a planar, cyclic, fully conjugated conjugate base with ${val} π electrons (4n + 2)${fused(ta ? t : r) ? ' in the ring that lost the H⁺' : ''}. It is aromatic, which makes it unusually stable.`, [...atoms]);
      else add('aromaticity', -sign * 10, `Deprotonation of ${who} would give a cyclic, fully conjugated conjugate base with ${-val} π electrons (4n), which is antiaromatic and unstable.`, [...atoms]);
    } else add('aromaticity', ta ? -10 : 10, `The nitrogen lone pair of ${ta ? target.name : ref.name} is part of the ring's aromatic sextet. Protonation there would destroy the aromaticity.`, ta ? t.g.rings.find((q) => q.includes(t.a)) ?? [] : []);
  }

  // ---- resonance at the site
  const has = (s: Site) => s.core.length > 0;
  // (a nitrogen in the ring is told as a group of its own, below: here it counts as the ring atom it replaces)
  const aza = (s: Site) => s.groups.filter((q) => q.key === 'aza' && q.shares).length;
  // (between two elements the site atoms count too: a phenoxide's oxygen holds charge as an enolate's does)
  const holders = (s: Site) => (acid && zt !== zr && (has(t) || has(r)) ? [s.a, ...s.core] : s.core);
  const better = sharing(t.g, holders(t), aza(t)) - sharing(r.g, holders(r), aza(r));
  if (Math.abs(better) > 0.4 && !(ra !== ta && Math.abs(better) < 6)) {
    const spread = (s: Site) => atomsInWords(s.g, [s.a, ...s.core]);
    const atoms = t.core;
    if (acid) {
      const text = !has(r) ? `In the conjugate base, the negative charge is delocalized over ${spread(t)}, which stabilizes it. In ${ion(ref)}, it is localized on one ${element(zr)}.`
        : !has(t) ? `In the conjugate base, the negative charge is localized on one ${element(zt)}. In ${ion(ref)}, it is delocalized over ${spread(r)}, which is more stable.`
          : `The negative charge of the conjugate base is delocalized over ${spread(t)}, compared with ${spread(r)} in ${ion(ref)}. ${why(t.g, [t.a, ...t.core], r.g, [r.a, ...r.core], better > 0)}`.trim();
      const rings = (s: Site) => s.g.rings.filter((q) => q.length === 6 && q.every((x) => s.g.arom.has(x)) && to(s.g, s.a).some((x) => q.includes(x))).length;
      const flat = Math.max(rings(t), rings(r)) > 2 && rings(t) !== rings(r) ? ' Three rings are too sterically hindered to be coplanar, so the third adds less delocalization than the second.' : '';
      add('resonance', -better * 1.7, text + flat, atoms, has(t) ? { show: 'spread' } : {});
      // the C=O pulls as well, beside the resonance (a phenol's ring carbon is only a carbon: not called induction)
      const pull = (s: Site) => (s.family === 'COOH' ? 3 : 0);
      if (zt === zr && has(t) !== has(r) && pull(t) + pull(r)) {
        const s = pull(t) ? t : r;
        add('induction', pull(r) - pull(t), `The adjacent carbonyl group${s === r ? ` of ${ref.name}` : ''} also withdraws electron density inductively, which further stabilizes ${s === r ? 'its' : 'the'} conjugate base.${s === r ? ` ${cap(target.name)} has no such group.` : ''}`, s === t || within ? to(s.g, s.a) : [],
          s.family === 'COOH' && (s === t || within) ? { dipoles: to(s.g, s.a).filter((c) => isCarbonyl(s.g, c)).map((c) => [c, s.g.nb[c].find((b) => b.bo === 2)!.to] as [number, number]) } : {});
      }
    } else {
      const text = !has(r) ? `The nitrogen lone pair is delocalized into ${into(t)}, which stabilizes the free base. This stabilization is lost in the conjugate acid. In ${ref.name}, it is localized on nitrogen.`
        : !has(t) ? `The lone pair is localized on nitrogen and available for protonation. In ${ref.name}, it is delocalized into ${into(r)}, which stabilizes that free base.`
          : `The lone pair is delocalized into ${into(t)}${into(t) === into(r) ? `, ${better > 0 ? 'over more atoms' : 'over fewer atoms'} than in ${ref.name}` : ` (in ${ref.name}, into ${into(r)})`}, so it is ${better > 0 ? 'less' : 'more'} available for protonation.`;
      add('resonance', -better * 2, text, atoms, has(t) ? { show: 'spread' } : {});
    }
  }
  if (!acid) {
    // the protonated form shares its positive charge with other lone pairs (amidines, guanidine, DMAP, amides at O)
    const dt = donorsToProtonated(t.g, t.a), dr = donorsToProtonated(r.g, r.a);
    if (dt.unsure || dr.unsure) return silent;
    if (dt.length !== dr.length) {
      // (on a pyridine an O or a halogen gives much less than an amino group: what its constants say it does)
      const given = (s: Site, d: number[]) => { const q = s.family === 'pyridine' ? s.groups.filter((x) => typeof x.place === 'string' && LONE_PAIR.has(x.key) && x.atoms.some((y) => d.includes(y))) : []; return q.length === d.length ? q.reduce((sum, x) => sum + pullOf(s, x).pi, 0) : d.length * 4; };
      const [s, d, name] = dt.length > dr.length ? [t, dt, target.name] as const : [r, dr, ref.name] as const;
      add('resonance', given(t, dt) - given(r, dr), `In the conjugate acid of ${name}${s.family === 'pyridine' ? ' (protonated at the ring nitrogen)' : ''}, the positive charge is delocalized onto ${d.length === 1 ? `the ${s.g.z[d[0]] === zt ? 'other ' : ''}${element(s.g.z[d[0]])}` : `${atomsInWords(s.g, d).replace(/^(\w+) (\w+)$/, (w, n, e) => (e.startsWith(element(zt)) ? `${n} other ${e}` : w))}`}, which stabilizes it.`, dt.length > dr.length ? dt : [], dt.length > dr.length ? { show: 'protonated' } : {});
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
      if (!plainDonor(s.g, giver, c)) return silent;
      add('resonance', (ft.length - fr.length) * 5, `In ${name}, the ${element(s.g.z[giver])} bonded to the carbonyl carbon already donates a lone pair to the carbonyl group by resonance. That stabilizes the neutral compound, and leaves the carbonyl group less able to stabilize the negative charge of the conjugate base.`, ft.length > fr.length ? [c, giver] : []);
    }
  }

  // a ring nitrogen with a positive charge beside the carbanion (the C2–H of a thiazolium or imidazolium)
  if (acid) {
    const plus = (s: Site) => (s.g.arom.has(s.a) && s.g.z[s.a] === 6 ? to(s.g, s.a).filter((x) => s.g.z[x] === 7 && s.g.chg[x] > 0 && !terminalO(s.g, x).length) : []);
    const pt = plus(t), pr = plus(r);
    if (!!pt.length !== !!pr.length) add('charge', pt.length ? -12 : 12, `The positively charged ring nitrogen bonded to the carbanion carbon of ${pt.length ? 'the conjugate base' : ion(ref)} stabilizes its negative charge electrostatically.`, pt);
  }

  // ---- the orbital
  const ht = hybrid(t.g, t.a), hr = hybrid(r.g, r.a);
  // (an alkyne's C–H against an N–H or O–H as well: there the orbital outweighs the atom)
  const alkyne = acid && ((zt === 6 && ht === 1) || (zr === 6 && hr === 1));
  if ((zt === zr || alkyne) && ht !== hr && !has(t) && !has(r) && ta === ra) {
    const sp = ['', 'sp', 'sp²', 'sp³'], s = ['', '50%', '33%', '25%'];
    const text = `${acid ? 'In the conjugate base, the' : 'The'} lone pair occupies an ${sp[ht]} orbital (${s[ht]} s character) instead of an ${sp[hr]} orbital (${s[hr]}). More s character holds the electrons closer to the nucleus, which ${acid ? 'stabilizes the conjugate base' : 'makes them less available for protonation'}.`;
    add('orbital', (ht - hr) * (acid ? 9 : 5.5), text, [t.a]);
  }
  const cyano = (s: Site) => zt === zr && zt === 6 && acid && s.g.nb[s.a].some((b) => b.bo === 3 && s.g.z[b.to] === 7);
  if (cyano(t) !== cyano(r)) add('induction', cyano(t) ? -6 : 6, `The electronegative nitrogen of the C≡N ${cyano(t) ? 'group' : `group of ${ref.name}`} withdraws electron density inductively, which also stabilizes ${cyano(t) ? 'the' : 'its'} conjugate base.`, cyano(t) ? to(t.g, t.a) : [], cyano(t) ? { dipoles: to(t.g, t.a).map((x): [number, number] => [t.a, x]) } : {});
  if (!acid) {
    const small = (s: Site) => hybrid(s.g, s.a) === 3 && s.g.rings.some((q) => q.length === 3 && q.includes(s.a));
    if (small(t) !== small(r)) add('orbital', small(t) ? -3 : 3, `The small bond angles in the three-membered ring of ${small(t) ? target.name : ref.name} give the nitrogen lone pair more s character. It is held closer to the nucleus, which makes it less available for protonation.`, small(t) ? [t.a] : []);
  }

  // ---- sulfur beside a carbanion (a dithiane)
  if (acid) {
    const sulfides = (s: Site) => (s.g.z[s.a] === 6 ? s.groups.filter((q) => (q.key === 'SR' || q.key === 'SH') && q.place === 0) : []);
    const st = sulfides(t), sr = sulfides(r), n = st.length - sr.length;
    if (n) {
      const [s, many2] = n > 0 ? [t, st] as const : [r, sr] as const;
      add('induction', -n * 8, `The ${many2.length > 1 ? 'sulfur atoms' : 'sulfur atom'} bonded to the carbanion carbon of ${n > 0 ? 'the conjugate base' : ion(ref)} help${many2.length > 1 ? '' : 's'} to stabilize its negative charge, mainly because sulfur is large and polarizable.`, s === t || within ? many2.flatMap((q) => q.atoms) : []);
      for (const x of [t, r]) x.groups = x.groups.filter((q) => !((q.key === 'SR' || q.key === 'SH') && q.place === 0));
    }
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
      add(CHARGED.has(key) ? 'charge' : 'induction', pq - po, `${cap(many(mine.length, words))} are ${nearer ? 'closer to' : 'farther from'} the ${acid ? 'acidic hydrogen' : 'nitrogen'} than in ${ref.name}. ${CHARGED.has(key) ? 'Their effect' : 'The inductive effect'} weakens with distance, so it is ${nearer ? 'stronger' : 'weaker'} here.`, mine.flatMap((q) => q.atoms), CHARGED.has(key) ? {} : { dipoles: dipoles(mine, pq < 0) });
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
        add(CHARGED.has(q.key) ? 'charge' : 'induction', diff, `The ${name} is ${nearer ? 'closer to' : 'farther from'} the ${acid ? 'acidic hydrogen' : 'nitrogen'} than in ${ref.name}. ${CHARGED.has(q.key) ? 'Its effect' : 'The inductive effect'} weakens with distance, so it is ${nearer ? 'stronger' : 'weaker'} here.`, q.atoms, CHARGED.has(q.key) ? {} : { dipoles: dipoles([q], pq.sigma < 0) });
      } else if (q.key === 'Me' || q.key === 'alkyl') {
        add('induction', diff, `The ${name} is ${q.place} instead of ${o.place}, where it donates ${diff > 0 ? 'more' : 'less'} electron density to the ${acid ? 'negatively charged' : 'basic'} ${element(zt)}.`, q.atoms, { dipoles: dipoles([q], false) });
      } else {
        add('induction', pq.sigma - po.sigma, `The ${name} ${pq.sigma < 0 ? 'withdraws' : 'donates'} electron density inductively from the ${q.place} position instead of ${o.place}.`, q.atoms, { dipoles: dipoles([q], pq.sigma < 0) });
        if (q.shares !== o.shares && Math.abs(pq.pi - po.pi) > 0.1) add('resonance', pq.pi - po.pi, q.shares ? `With the ${name} ${q.place}, resonance delocalizes the ${acid ? 'negative charge' : 'lone pair'} onto it. With it ${o.place}, no resonance structure does.` : `With the ${name} ${q.place}, no resonance structure delocalizes the ${acid ? 'negative charge' : 'lone pair'} onto it. With it ${o.place}, one does.`, q.atoms, q.shares ? { show: 'spread' } : {});
        else if (Math.abs(pq.pi - po.pi) > 0.1) add('resonance', pq.pi - po.pi, `The ${name} is ${q.place} instead of ${o.place}, so its resonance effect ${q.place === 'meta' ? 'does not reach' : 'reaches'} the ring carbon bonded to the ${acid ? 'acidic' : 'basic'} group.`, q.atoms);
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
    add('resonance', pullOf(t, q).pi - pullOf(r, o).pi, `In ${q.twisted ? target.name : ref.name}, the groups on both sides of the ${name} twist it out of the plane of the ring. Resonance requires the two to be coplanar, so the ${name} delocalizes less of the ${acid ? 'negative charge' : 'lone pair'}${q.twisted ? '' : ' there than it does here'}.`, q.atoms);
  }
  const byKind = (groups: Group[]) => { const m = new Map<string, Group[]>(); for (const q of groups) { const k = `${q.key}|${typeof q.place === 'number' ? 'chain' : q.place}|${q.twisted}`; m.set(k, [...(m.get(k) ?? []), q]); } return [...m.values()]; };
  const describe = (s: Site, same: Group[], sign: 1 | -1, resonanceTold = false) => {
    // (an acid beside an amine has lost its H⁺ long before the amine loses the one it took)
    const lostH = !acid && same[0].key === 'CO2H' && s.family === 'amine' && target.pka > 6;
    const q = same[0], n = same.length, words = lostH ? GROUP_NAME['O-']
      : q.key === 'aza' && !s.g.arom.has(s.a) ? ['ring nitrogen', 'ring nitrogens'] as [string, string]
        : q.key === 'NH3' && same.some((x) => s.g.nb[x.atoms[0]].length > 1) ? ['protonated amine', 'protonated amines'] as [string, string]
          : q.key === 'OR' ? oxyName(s.g, same) : GROUP_NAME[q.key];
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
    const s1 = n === 1 ? 's' : '';
    // where the group is: "the para nitro group" on a ring, "on the α-carbon" beside a COOH (with two sites on the drawing, of which one)
    const onRing = typeof q.place === 'string', toWhat = acid ? (s.family === 'COOH' ? 'COOH' : `${SYMBOL[s.g.z[s.a]]}–H`) : s.family === 'pyridine' ? 'basic ring nitrogen' : 'nitrogen';
    const before = onRing && !within && q.key !== 'aza' ? `${q.place} ` : '', greek = s.family === 'COOH' && !onRing && same.every((x) => x.place === q.place) ? ['', 'α', 'β', 'γ', 'δ'][q.place as number] : '';
    const after = greek ? ` on the ${greek}-carbon` : onRing && !before ? ` ${q.place} to the ${toWhat}` : '';
    const placed = (a: 'the' | 'a') => `${n > 1 ? `${a === 'the' ? 'the ' : ''}${NUMBER[n] ?? n} ${before}${words[1]}` : a === 'the' ? `the ${before}${words[0]}` : !before && words[0].startsWith('other ') ? `an${words[0]}` : `${/^([aeiou]|NH|OH)/.test(before || words[0]) ? 'an' : 'a'} ${before}${words[0]}`}${after}`;
    const it = sign > 0 ? cap(placed('the')) : `${cap(ref.name)} has ${placed('a')} that`;
    // (another site of the same molecule has its groups on the drawing too)
    const drawnHere = sign > 0 || within, atoms = drawnHere ? same.flatMap((x) => x.atoms) : [];
    const lost = sign < 0 ? ` ${cap(target.name)} doesn't.` : '';
    if (CHARGED.has(q.key)) {
      const plus = q.key !== 'O-';
      const drawn = q.key === 'NH3' && !same.some((x) => s.g.chg[x.atoms[0]] > 0) ? ' (the amine is protonated at this pH)' : '';
      add('charge', sign * sigma * damp, acid
        ? `${it}${sign > 0 ? drawn : ''} ${plus ? `withdraw${s1} electron density inductively and electrostatically stabilize${s1} the negative charge of the conjugate base.` : `already carr${n === 1 ? 'ies' : 'y'} a negative charge. Electrostatic repulsion makes a second negative charge nearby less stable.`}${lost}`
        : `${it}${sign > 0 ? drawn : ''} ${plus ? `already carr${n === 1 ? 'ies' : 'y'} a positive charge. Electrostatic repulsion makes a second positive charge nearby less stable.` : `electrostatically stabilize${s1} the positive charge of the conjugate acid.`}${lost}`, atoms);
      return;
    }
    const pulls = sigma < 0;
    if (Math.abs(sigma) >= 0.03) {
      const by = q.key === 'alkynyl' ? 'its sp carbon is more electronegative than an sp³ carbon' : hetero ? `its ${element(hetero)} is electronegative` : '', because = sign > 0 && PULLS_BY[q.key] ? `Because ${PULLS_BY[q.key]} is electronegative, ${placed('the')}` : it;
      const text = !pulls ? `${it} donate${s1} electron density inductively, which ${acid ? 'destabilizes the conjugate base' : 'stabilizes the conjugate acid'}.`
        : `${because}${lostH && sign > 0 ? ' (the acid has lost its H⁺ at this pH)' : ''} withdraw${s1} electron density inductively${by ? ` (${by})` : ''}, which ${acid ? 'stabilizes the conjugate base' : 'destabilizes the conjugate acid'}.`;
      const cant = q.place === 'meta' && ACCEPTOR.has(q.key) && s.ring?.direct && s.family !== 'pyridine' ? ` From the meta position, no resonance structure delocalizes the ${acid ? 'negative charge' : 'lone pair'} onto ${n === 1 ? 'it' : 'them'}.` : '';
      add('induction', sign * sigma * damp, text + cant + lost, atoms, drawnHere ? { dipoles: dipoles(same, pulls), ...(lostH ? { ions: atoms } : {}) } : {});
    }
    if (resonanceTold || Math.abs(pi) < 0.03 || typeof q.place === 'number') return;
    const meantime = q.twisted ? ` Groups on both sides twist the ${words[0]} out of the plane of the ring, which weakens this effect.` : '';
    if (pi < 0 && (ACCEPTOR.has(q.key) || (q.key === 'aza' && s.family === 'COOH'))) {
      const oxygens = `${q.key === 'NO2' || q.key === 'SO2R' ? 'oxygens' : q.key === 'CN' ? `nitrogen${n > 1 ? 's' : ''}` : `carbonyl oxygen${n > 1 ? 's' : ''}`} of ${placed('the')}`;
      const where = sign > 0 ? 'The' : `In ${ref.name}, the`, none = sign < 0 ? ` ${cap(target.name)} has no such group.` : '';
      add('resonance', sign * pi * damp, q.shares && s.ring?.direct
        ? `${where} ${acid ? 'negative charge of the conjugate base is also' : 'nitrogen lone pair is'} delocalized onto the ${oxygens}, which stabilizes ${acid ? 'the conjugate base' : 'the free base. This stabilization is lost in the conjugate acid'}.${meantime}${none}`
        : `${it} also withdraw${s1} electron density from the ring by resonance, which ${acid ? 'further stabilizes the conjugate base. The negative charge itself is delocalized only over the two carboxylate oxygens' : 'further destabilizes the conjugate acid'}.${meantime}${lost}`, atoms, sign > 0 && q.shares && s.ring?.direct ? { show: 'spread' } : {});
    } else if (pi > 0 && LONE_PAIR.has(q.key)) {
      // (from ortho or para, a donor's pair goes to the carbon that holds the group, not to where a phenoxide's charge goes)
      const at = q.place === 'meta' ? 'in the ring' : `at the ring carbon bonded to the ${s.family === 'COOH' ? 'CO₂⁻' : acid ? `${SYMBOL[s.g.z[s.a]]}⁻` : 'nitrogen'}`;
      add('resonance', sign * pi * damp, `${it} donate${s1} a lone pair into the ring by resonance, which ${acid ? `increases the electron density ${at} and destabilizes the conjugate base` : s.family !== 'pyridine' ? `increases the electron density ${at} and makes the lone pair more available for protonation` : q.place === 'meta' ? 'increases the electron density in the ring and stabilizes the conjugate acid' : 'delocalizes the positive charge of the conjugate acid and stabilizes it'}.${meantime}${lost}`, atoms);
    } else if (q.key === 'aza') {
      if (Math.abs(pi) >= 0.1) add('resonance', sign * pi * damp, `${it} also ${acid ? `help${s1} delocalize the negative charge` : `withdraw${s1} electron density`} by resonance.${lost}`, atoms, sign > 0 && q.shares ? { show: 'spread' } : {});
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
  for (const q of byKind(fewer)) if (telling(r, t, q) && !told(r, q[0]) && !(within && t.groups.some((x) => x.key === q[0].key))) describe(r, q, -1, skipPi(r, q[0]));

  // ---- an internal hydrogen bond
  const hb = (s: Site): { donor: number } | null => {
    if (!acid || !s.ring) return null;
    const near = s.groups.find((q) => q.place === 'ortho' && (q.key === 'OH' || q.key === 'NH2' || q.key === 'CO2H'));
    return s.family === 'COOH' && near ? { donor: near.atoms.find((x) => s.g.hs[x] && s.g.z[x] !== 6) ?? near.atoms[0] } : null;
  };
  // (catechol: the same for a phenolate, whose neighbor OH holds the charge)
  const cat = (s: Site) => acid && s.family === 'phenol' && s.groups.some((q) => q.place === 'ortho' && q.key === 'OH');
  if (cat(t) !== cat(r)) add('hydrogen bond', cat(t) ? -1.3 : 1.3, `In ${cat(t) ? 'the conjugate base' : ion(ref)}, the ortho OH group forms an intramolecular hydrogen bond to the negatively charged oxygen, which stabilizes it.`, cat(t) ? t.groups.filter((q) => q.place === 'ortho' && q.key === 'OH').flatMap((q) => q.atoms) : []);
  const ht2 = hb(t), hr2 = hb(r);
  if (!!ht2 !== !!hr2) add('hydrogen bond', ht2 ? -1.6 : 1.6, `In ${ht2 ? 'the conjugate base' : ion(ref)}, the ortho ${SYMBOL[(ht2 ? t : r).g.z[(ht2 ?? hr2)!.donor]]}–H forms an intramolecular hydrogen bond to a carboxylate oxygen, which stabilizes it.`, ht2 ? [ht2.donor] : []);
  const held = (s: Site) => acid && s.family === 'phenol' && s.groups.some((q) => q.place === 'ortho' && ['NO2', 'CHO', 'COR', 'CO2R', 'CO2H', 'CONR2'].includes(q.key));
  if (held(t) !== held(r) && !(within && r.family !== t.family)) add('hydrogen bond', held(t) ? 0.5 : -0.5, `The acidic O–H of ${held(t) ? target.name : ref.name} forms an intramolecular hydrogen bond to the ortho group, which stabilizes the neutral acid.`, held(t) ? [t.a] : []);

  // ---- solvation and size
  // (on a hydrazine's or a hydroxylamine's nitrogen the carbons alone don't count the N–H bonds)
  const onCarbon = (s: Site) => acid || to(s.g, s.a).every((x) => s.g.z[x] === 6);
  if (r.family === t.family && onCarbon(r) && onCarbon(t) && (acid ? t.family === 'alcohol' || t.family === 'COOH' : t.family === 'amine' || t.family === 'aniline')) {
    const base = (s: Site) => (!acid ? s.a : s.family === 'COOH' ? [...s.own][1] : to(s.g, s.a)[0]);
    const carbons = (s: Site) => (acid && base(s) === undefined ? 0 : to(s.g, base(s)).filter((x) => !s.own.has(x) && s.g.z[x] === 6).length);
    // (on nitrogen only alkyl carbons push: the ring of an aniline is its resonance, and a second one as well)
    const onN = (s: Site) => to(s.g, s.a).filter((x) => sp3Carbon(s.g, x)).length + (s.family === 'aniline' ? 1 : 0);
    const ct = acid ? carbons(t) : onN(t), cr = acid ? carbons(r) : onN(r);
    if (acid && ct !== cr && t.family === 'COOH') {
      // (a carbonic acid or a carbamic acid has an O or N there, not a hydrogen)
      const fewer = ct > cr ? r : t;
      if (fewer.g.hs[base(fewer)]) add('induction', ct - cr, `${cap(ct > cr ? target.name : ref.name)} has a carbon group on the carboxylate where ${ct > cr ? ref.name : target.name} has only a hydrogen. The carbon group donates a little electron density, which slightly destabilizes the conjugate base.`, ct > cr ? to(t.g, base(t)).filter((x) => !t.own.has(x)) : []);
    } else if (acid && ct !== cr) {
      add('solvation', ct - cr, `${ct > cr ? 'The conjugate base' : cap(ion(ref))} is more sterically hindered around its negatively charged oxygen, so the solvent stabilizes it less effectively.`, ct > cr ? to(t.g, base(t)).filter((x) => x !== t.a) : []);
    } else if (acid && t.family === 'COOH') {
      // longer or branched chains beside the carboxylate: a small effect, and only when nothing else differs
      const chain = (s: Site) => { const c = to(s.g, base(s)).find((x) => !s.own.has(x) && sp3Carbon(s.g, x)); return c === undefined ? 0 : to(s.g, c).filter((x) => sp3Carbon(s.g, x)).length; };
      const d = chain(t) - chain(r);
      if (d && !all.length) add('solvation', d * 0.15, `${cap(d > 0 ? target.name : ref.name)} has a bulkier carbon chain on the carboxylate, so the solvent stabilizes its conjugate base slightly less effectively.`);
    } else if (!acid && ct !== cr) {
      const d = ct - cr;
      const weak = t.family === 'aniline' ? 0.3 : 1, alkyls = (s: Site | null) => (s ? to(s.g, s.a).filter((x) => sp3Carbon(s.g, x)) : []);
      add('induction', d * 1.1 * weak, `${cap(d > 0 ? target.name : ref.name)} has more alkyl groups on nitrogen. They donate electron density inductively, which stabilizes the conjugate acid.`, alkyls(d > 0 ? t : within ? r : null), { dipoles: alkyls(d > 0 ? t : within ? r : null).map((x) => [x, (d > 0 ? t : r).a] as [number, number]) });
      // each N–H lost is a hydrogen bond to water lost by the ammonium ion; it tells most on the last
      const loss = [0, 0.1, 1.1, 3.2];
      add('solvation', -(loss[ct - (weak < 1 ? 1 : 0)] - loss[cr - (weak < 1 ? 1 : 0)]) * weak, `The conjugate acid of ${d > 0 ? target.name : ref.name} has fewer N–H bonds, so it forms fewer hydrogen bonds to water and is stabilized less by solvation.`, d > 0 ? [t.a] : []);
    }
  }

  return verdictOf(ref, target, kind, all, [t.a, ...t.reach]);
}

/** With a capital to start a sentence: "tert-Butanol", not "Tert-butanol". */
const cap = (s: string) => s.replace(/^((?:tert|sec|cis|trans|n|o|m|p|[EZRSN,]+)-)?([a-z])/, (_, pre: string | undefined, c: string) => (pre ?? '') + c.toUpperCase());

const CLASS_WORDS: Record<FactorClass, string> = {
  atom: 'the atom that bears the charge', resonance: 'resonance', induction: 'induction', orbital: 'orbital (hybridization)', aromaticity: 'aromaticity',
  charge: 'a nearby charge', 'hydrogen bond': 'an intramolecular hydrogen bond', solvation: 'solvation',
};

function into(s: Site): string {
  const z = new Set(s.core.map((x) => s.g.z[x]));
  if (z.has(8)) return s.core.some((x) => isCarbonyl(s.g, x) || (s.g.z[x] === 8 && to(s.g, x).some((c) => isCarbonyl(s.g, c)))) ? 'the carbonyl group' : 'the neighboring oxygens';
  return s.core.some((x) => s.g.arom.has(x)) ? 'the aromatic ring' : 'the neighboring π bond';
}

/** Why one spread is better than the other, in one sentence, or nothing where no one thing says it: what holds the charge, and then over how many atoms. */
function why(tg: Graph, ta: number[], rg: Graph, ra: number[], better: boolean): string {
  const count = (g: Graph, l: number[], z: number) => l.filter((x) => g.z[x] === z).length;
  const [wg, wl] = better ? [rg, ra] : [tg, ta], [bg, bl] = better ? [tg, ta] : [rg, ra];
  const end = `so this conjugate base is ${better ? 'more' : 'less'} stable.`;
  for (const z of [8, 7]) {
    // (an element there is more of in the better one holds the charge better than what the other has instead)
    const instead = [7, 6].filter((x) => x < z && count(wg, wl, x) > count(bg, bl, x));
    if (count(bg, bl, z) > count(wg, wl, z) && instead.length) return `${cap(element(z))} is more electronegative than ${list(instead.map(element))}, ${end}`;
    if (count(bg, bl, z) !== count(wg, wl, z)) break;
  }
  return bl.length > wl.length ? `Delocalization over ${better ? 'more' : 'fewer'} atoms makes it ${better ? 'more' : 'less'} stable.` : '';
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
  const factors = (l: FactorClass[]) => list(l.map((c) => CLASS_WORDS[c]));
  if (Math.abs(d) < 0.1) {
    // (reasons all one way would explain a difference that isn't there)
    const both = reasons.length > 0 && against.length > 0;
    return { verdict: 'same', classes: both ? classes(sorted) : [], reasons: both ? reasons : [], against: both ? against : [], shared, summary: `About the same as ${ref.name}.${both ? ' These effects work against each other:' : ''}` };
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
  if (!ref.rough && net < Math.abs(d) / 3) return { verdict: 'partly', classes: cls, reasons, against, shared, summary: `${main} Other effects probably add to a difference this large.` };
  return { verdict: 'explained', classes: cls, reasons, against, shared, summary: main };
}
