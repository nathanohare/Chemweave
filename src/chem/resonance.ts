// Resonance structures: which ones a drawn structure has, how good each one is and the curved
// arrows between any two of them. Only π electrons, lone pairs and unpaired electrons move; the
// atoms, their hydrogens and the σ bonds stay as drawn, so the electron count and total charge do
// too (IUPAC Gold Book, "resonance", https://goldbook.iupac.org/terms/view/R05326).
//
// A structure is held as numbers: the non-bonding electrons on each atom and the π bonds in each
// bond. The rest are found from the drawn one by the moves a student makes with curved arrows (a
// lone pair next to a π bond, a π bond next to an empty orbital, a π bond pushed onto its more
// electronegative end, a ring's double bonds shifted round), one after another. A structure that
// breaks a rule (an octet passed, a nitrogen or oxygen with six electrons, a double bond at a
// bridgehead) is never made.

import type { Atom, Doc } from '../model';
import { Doc as Drawing, isMetalAtom, outsideValence } from '../model';
import { kekuleDoubles } from './aromatic';
import { isChiralFlag } from './chiral-flag';
import { electronsOf, valenceElectrons } from './atom-electrons';
import { hasImplicitH, implicitHydrogens, isMetal, SYMBOLS } from './elements';
import { hybridsPlain } from './hybrid';
import { repeatBracketsOf } from './move-structure';
import { atomLabelGraph } from './labels';
import { isAtomSymbol, symbolAtom, type PushEnd } from './mechanism';
import { productDrawing, type PushReading } from './push-electrons';
import { pushAll } from '../io/min-max';
import type { OpenedGroups } from './resonance-groups';

/** An atom that can take part. Its charge follows from its electrons: v − nb − bonds − hydrogens. */
interface Site {
  id: number;
  z: number;
  /** Valence electrons less its σ bonds and hydrogens: charge = room − nb − π. */
  room: number;
  /** Electrons in σ bonds (two each): the shell is this plus nb plus 2π. */
  sigma: number;
  /** The most electrons its shell may hold. */
  limit: number;
  /** Bonds to other sites: the bond's place in the list and the neighbour's. */
  nbrs: { b: number; to: number }[];
  /** σ neighbours that are carbon, for how substituted a cation or radical is. */
  carbons: number;
  hydrogens: number | null;
  /** What it is besides its charge and electrons (element, label, isotope, σ bonds and hydrogens): two ends of one group are alike only where this is. */
  kind: string;
}
interface Link { id: number; i: number; j: number }

/** One structure: non-bonding electrons by site, π bonds by link. */
export interface Lewis { nb: number[]; pi: number[] }

export type Grade = 'major' | 'equivalent' | 'minor' | 'either';
export interface Contributor extends Lewis {
  grade: Grade;
  /** One sentence: why it is major or minor. */
  why: string;
  /** The structure as it was drawn. */
  drawn?: boolean;
}

export interface Resonance {
  /** The structure on its own (ids kept), circled rings written with alternating bonds. */
  base: Doc;
  frame: Frame;
  /** The drawn structure first, then in an order where each is a few arrows from the one before. */
  list: Contributor[];
  /** What the list leaves out, in words for the card (ring alternations, minor structures past the limit, a group to expand). */
  notes: string[];
  /** The atoms it was asked for. */
  picked: number[];
  /** The labels that hide a multiple bond next to the electrons that move (expandNote). */
  folded: readonly Atom[];
  /** The atoms whose charge or lone pairs differ from the drawn ones in some structure (one that only writes S⁺–O⁻ for S=O aside). */
  moved: ReadonlySet<number>;
  /** The atoms anything differs at, their double bonds too. */
  changed: ReadonlySet<number>;
  /** The abbreviated groups drawn out in `base` that are still labels in the drawing (resonance-groups.ts). */
  opened?: OpenedGroups;
}

/** Some of a frame's sites and links, by their numbers. */
interface Part { sites: readonly number[]; links: readonly number[] }
/** The part that stays the same in every structure. */
export interface Frame { /** Every site and link. */ whole: Part; sites: Site[]; links: Link[]; at: Map<number, number>; rings: Rings; drawn: Lewis; charge: number; /** Which conjugated part each site is in (-1: none). */ part: number[] }
interface Rings { /** Rings of 3 to 7 atoms, as links. */ small: number[][]; /** Six-membered rings, as links. */ six: number[][]; bridgeheads: Set<number>; /** Sites in a ring of 7 or fewer. */ inSmall: Set<number>; linkInSmall: Set<number> }

/** Pauling electronegativities (A. L. Allred, J. Inorg. Nucl. Chem. 1961, 17, 215). */
const EN: Record<number, number> = { 1: 2.2, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 13: 1.61, 14: 1.9, 15: 2.19, 16: 2.58, 17: 3.16, 33: 2.18, 34: 2.55, 35: 2.96, 53: 2.66 };
const en = (z: number) => EN[z] ?? 2;
/** How well an atom carries a minus charge: its electronegativity, but for sulfur and selenium, which their size makes as good as oxygen. */
const holds = (z: number) => z === 16 || z === 34 ? EN[8] : en(z);
const HALOGENS = new Set([9, 17, 35, 53]);
/** Atoms never drawn with six electrons. */
const KEEPS_OCTET = new Set([7, 8, 16, 34, ...HALOGENS]);
/** Atoms a new minus charge may sit on when it leaves a carbon with six electrons. */
const HOLDS_MINUS = new Set([7, 8, 16, 34, ...HALOGENS]);
const LONE_ATOMS = new Set([7, 8, 15, 16, 34, ...HALOGENS]);
const MAX_STATES = 600;
/** The most structures offered; a class handout rarely shows more than this. */
export const MAX_SHOWN = 12;
/** The most ways to alternate the rings' double bonds that are each shown (phenanthrene has five). */
const MAX_KEKULE = 5;
/** The most separate conjugated parts looked at (a peptide has one for each amide). */
const MAX_PARTS = 12;

const names: Record<number, string> = { 1: 'hydrogen', 5: 'boron', 6: 'carbon', 7: 'nitrogen', 8: 'oxygen', 9: 'fluorine', 14: 'silicon', 15: 'phosphorus', 16: 'sulfur', 17: 'chlorine', 34: 'selenium', 35: 'bromine', 53: 'iodine' };
export const elementWord = (z: number): string => names[z] ?? SYMBOLS[z] ?? 'atom';

export const chargeOf = (f: Frame, s: Lewis, i: number): number => f.sites[i].room - s.nb[i] - piAt(f, s, i);
const piAt = (f: Frame, s: Lewis, i: number): number => f.sites[i].nbrs.reduce((t, n) => t + s.pi[n.b], 0);
const shellOf = (f: Frame, s: Lewis, i: number): number => f.sites[i].sigma + s.nb[i] + 2 * piAt(f, s, i);
/** Six electrons or fewer (seven is a radical's, counted apart). */
const deficient = (f: Frame, s: Lewis, i: number): boolean => f.sites[i].z !== 1 && shellOf(f, s, i) <= 6;
export const keyOf = (s: Lewis): string => s.nb.join(',') + '|' + s.pi.join('');

/** Why a structure has no resonance structures to show. */
export type NoResonance = 'none' | 'aromatic' | 'metal' | 'valence' | 'folded';

// ------------------------------------------------------------------ the frame

/** A copy of these atoms with their bonds, lone pairs and charge signs, ids kept. */
export function structureCopy(doc: Doc, atoms: ReadonlySet<number>): Doc {
  const out = new Drawing();
  out.style = { ...doc.style };
  let max = 0;
  for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of doc[k].keys()) max = Math.max(max, id);
  out.reserveIds(max);
  out.bulk(() => {
    for (const id of atoms) { const a = doc.atoms.get(id); if (a) out.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const b of doc.bonds.values()) if (atoms.has(b.a1) && atoms.has(b.a2)) out.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    for (const s of doc.shapes.values()) {
      if (s.hidden || s.kind !== 'symbol') continue;
      const on = s.pin?.on === 'atom' ? s.pin.ref[0] : null, o = isAtomSymbol(s) ? symbolAtom(doc, s).id : on;
      if (o !== null && atoms.has(o)) out.addShape(structuredClone(s));
    }
    // (repeat brackets say how many times what they are round is there)
    for (const id of repeatBracketsOf(doc)(atoms)) out.addShape(structuredClone(doc.shapes.get(id)!));
  });
  return out;
}

/** Is this a neutral atom in one double bond, to something other than carbon, and no other? */
const lonelyDouble = (doc: Doc, a: Atom): boolean => { const on = doc.adj.get(a.id) ?? []; return !a.charge && on.length === 1 && doc.bonds.get(on[0])!.order === 2 && doc.neighbors(a.id)[0].z !== 6; };

/** An atom's electrons where a label can be read: OMe, NMe2 and NH2 as their O or N, CH2 as its C. */
export function labelElectrons(doc: Doc, a: Atom): { z: number; nb: number; sigma: number; room: number } | null {
  const g = atomLabelGraph(a, Math.max(1, Math.round(doc.bondOrderSum(a.id))));
  const head = g?.atoms[0];
  if (!g || !head || head.dummy || head.charge || head.aromatic || a.radical === 'singlet' || a.radical === 'triplet') return null;
  const inner = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  // (a label with a multiple bond at its joining atom, CO2Me or NO2, is a π system folded away)
  if (inner.some((b) => b.order !== 1)) return null;
  const v = valenceElectrons(head.z);
  if (v === null) return null;
  // (a hydrogen bond takes none of its electrons, and is no bond of its valence)
  const outer = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => b.display !== 'hydrogen');
  if (outer.some((b) => outsideValence(b) || isMetalAtom(doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)))) return null;
  const order = outer.reduce((t, b) => t + b.order, 0);
  // (written C, a neutral carbon double-bonded to an N or O and to nothing else has no hydrogens, as in a file: the C=O form of carbon monoxide)
  const bare = head.z === 6 && g.atoms.length === 1 && !(a.fileLabel && a.hByRule) && lonelyDouble(doc, a);
  const h = head.hCount ?? (hasImplicitH(head.z) && !bare ? implicitHydrogens(head.z, order + inner.length, a.charge) : 0);
  const sigma = outer.length + inner.length + h;
  return { z: head.z, nb: v - a.charge - order - inner.length - h, sigma: 2 * sigma, room: v - sigma };
}

/** The atoms bonded to this one, those of a hydrogen, ionic or partial bond left out: another molecule's π bonds are none of its own. */
export const bondedTo = (doc: Doc, id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!);

/** A label that hides a multiple bond (NO2, CO2Et, CN), which could join in if it were expanded. */
export function foldsPi(a: Atom): boolean {
  const g = a.label ? atomLabelGraph(a, 1) : null;
  return !!g && g.bonds.some((b) => (b.a === 0 || b.b === 0) && b.order !== 1);
}

function buildFrame(doc: Doc, /** Take atoms past an octet too (a student's drawing, to say what is wrong with it). */ any = false): Frame | NoResonance {
  const sites: Site[] = [], at = new Map<number, number>(), nb: number[] = [];
  for (const a of doc.atoms.values()) {
    let e: { z: number; nb: number; sigma: number; room: number } | null = null, h: number | null = null;
    if (a.label) e = labelElectrons(doc, a);
    else if (a.radical !== 'triplet') {
      // (a hydrogen bond takes none of its electrons, and is no bond of its valence)
      const on = [...doc.adj.get(a.id) ?? []].map((bid) => doc.bonds.get(bid)!), far = on.filter((b) => b.display === 'hydrogen').length;
      const x = electronsOf(doc, a.id, far > 0 && !on.some((b) => b.display === 'dative' || b.display === 'ionic'));
      if (x) {
        const n = on.length - far;
        e = { z: a.z, nb: x.nb, sigma: 2 * (n + x.h), room: x.v - n - x.h };
        h = x.h;
      }
    }
    // (five bonds on a carbon: none of its electrons are left over, and one is missing)
    if (e && e.nb < 0 && e.z >= 5 && e.z <= 9 && !any) return 'valence';
    if (!e || e.nb < 0 || e.z === 1) continue;
    const i = sites.length;
    at.set(a.id, i);
    sites.push({ id: a.id, z: e.z, room: e.room, sigma: e.sigma, limit: 8, nbrs: [], carbons: 0, hydrogens: h, kind: `${a.z}/${a.label ?? ''}/${a.isotope}/${e.sigma}` });
    nb.push(e.nb);
  }
  const links: Link[] = [], pi: number[] = [];
  for (const b of doc.bonds.values()) {
    const i = at.get(b.a1), j = at.get(b.a2);
    const other = i === undefined ? j : i;
    // (a π bond to an atom that can't take part stays where it is: its atoms are left out too)
    if (i === undefined || j === undefined) { if (other !== undefined && b.order > 1 && !outsideValence(b)) sites[other].limit = 0; }
    if (outsideValence(b)) continue;
    for (const [p, q] of [[b.a1, b.a2], [b.a2, b.a1]]) { const k = at.get(p), o = doc.atoms.get(q)!; if (k !== undefined && (o.label ? atomLabelGraph(o, 1)?.atoms[0]?.z === 6 : o.z === 6)) sites[k].carbons++; }
    if (i === undefined || j === undefined) continue;
    if (!Number.isInteger(b.order)) return 'aromatic';
    const k = links.length;
    links.push({ id: b.id, i, j });
    pi.push(b.order - 1);
    sites[i].nbrs.push({ b: k, to: j });
    sites[j].nbrs.push({ b: k, to: i });
  }
  // (what an atom has on it that takes no part tells it apart too: urea's ND from its NH2)
  // (a drawn H that a file gave the label H is one of its hydrogens)
  for (const x of sites) {
    const off = doc.neighbors(x.id).filter((n) => !at.has(n.id) && (n.z !== 1 || n.isotope || (n.label && n.label !== 'H'))).map((n) => `${n.z}/${n.label ?? ''}/${n.isotope}`).sort();
    if (off.length) x.kind += `/${off.join('/')}`;
  }
  const frame: Frame = { whole: { sites: [...sites.keys()], links: [...links.keys()] }, sites, links, at, rings: ringsOf(sites, links), drawn: { nb, pi }, charge: 0, part: [] };
  sites.forEach((x, i) => {
    const shell = shellOf(frame, frame.drawn, i);
    if (x.limit === 0) x.limit = shell;
    else x.limit = Math.max(8, shell);
  });
  // (a drawing with a five-bond carbon has no resonance structures until it is put right)
  if (!any && sites.some((x, i) => x.z >= 5 && x.z <= 9 && shellOf(frame, frame.drawn, i) > 8)) return 'valence';
  frame.charge = sites.reduce((t, _x, i) => t + chargeOf(frame, frame.drawn, i), 0);
  frame.part = sites.map(() => -1);
  systems(frame).forEach((sys, k) => { for (const i of sys) frame.part[i] = k; });
  return frame;
}

// ------------------------------------------------------------------ rings

function ringsOf(sites: Site[], links: Link[]): Rings {
  // every ring of up to eight atoms once: walked from its lowest atom, its second lower than its last
  const rings: { atoms: number[]; links: number[] }[] = [];
  let work = 0;
  const walk = (path: number[], via: number[], on: Set<number>): void => {
    if (++work > 200_000 || rings.length > 400) return;
    const last = path[path.length - 1];
    for (const n of sites[last].nbrs) {
      if (n.to === path[0] && path.length >= 3 && path[1] < last) rings.push({ atoms: [...path], links: [...via, n.b] });
      else if (n.to > path[0] && !on.has(n.to) && path.length < 8) {
        path.push(n.to); via.push(n.b); on.add(n.to);
        walk(path, via, on);
        path.pop(); via.pop(); on.delete(n.to);
      }
    }
  };
  sites.forEach((_s, i) => walk([i], [], new Set([i])));
  // Bredt's rule: no double bond at a bridgehead of a small bridged ring. Two rings that share a
  // path of three or more atoms are bridged at its ends, unless those are bonded (fused rings, seen
  // round their outside). Eight atoms besides the two bridgeheads is about where such a double bond
  // becomes stable (F. S. Fawcett, Chem. Rev. 1950, 47, 219).
  const bridgeheads = new Set<number>();
  const bonded = (a: number, b: number) => sites[a].nbrs.some((n) => n.to === b);
  for (let p = 0; p < rings.length; p++) for (let q = p + 1; q < rings.length; q++) {
    const A = new Set(rings[p].links), shared = rings[q].links.filter((l) => A.has(l));
    if (shared.length < 2 || shared.length === rings[p].links.length) continue;
    const seen = new Map<number, number>();
    for (const l of shared) for (const x of [links[l].i, links[l].j]) seen.set(x, (seen.get(x) ?? 0) + 1);
    const ends = [...seen].filter(([, n]) => n === 1).map(([x]) => x);
    if (ends.length !== 2 || bonded(ends[0], ends[1])) continue;
    const size = new Set([...rings[p].atoms, ...rings[q].atoms]).size - 2;
    if (size < 8) for (const x of ends) bridgeheads.add(x);
  }
  const small = rings.filter((r) => r.atoms.length <= 7);
  return {
    small: small.map((r) => r.links), six: rings.filter((r) => r.atoms.length === 6).map((r) => r.links),
    bridgeheads, inSmall: new Set(small.flatMap((r) => r.atoms)), linkInSmall: new Set(small.flatMap((r) => r.links)),
  };
}

// ------------------------------------------------------------------ what is allowed

/** A rule a structure breaks, with the atoms it breaks it at. */
export interface Fault { rule: 'octet' | 'six' | 'bredt' | 'strain' | 'charge' | 'like' | 'negative'; sites: number[] }

const NONE: ReadonlySet<number> = new Set();
/** The first rule a structure breaks that the drawn one doesn't, or null. */
export function faultOf(f: Frame, s: Lewis, /** Only these sites and bonds can differ from the drawn structure. */ part: Part = f.whole, /** Sulfurs, seleniums and chlorines that may have a charge of +2 or +3 (splitTwice). */ twice: ReadonlySet<number> = NONE): Fault | null {
  const { sites, rings, drawn } = f;
  for (const i of part.sites) {
    if (s.nb[i] < 0) return { rule: 'negative', sites: [i] };
    const x = sites[i], shell = shellOf(f, s, i), was = shellOf(f, drawn, i);
    if (shell > x.limit && !(expands(f, s, i) && shell <= (HALOGENS.has(x.z) ? 14 : 12))) return { rule: 'octet', sites: [i] };
    // (four electrons on a carbon: a second pair taken from one already short, as in C⁺–O⁻ from carbon monoxide)
    if (shell <= 6 && shell < was && (KEEPS_OCTET.has(x.z) || shell < 6)) return { rule: 'six', sites: [i] };
    const q = chargeOf(f, s, i), q0 = chargeOf(f, drawn, i);
    if (Math.abs(q) > 1 && Math.abs(q) > Math.abs(q0) && !twice.has(i) && !(q === -2 && azideEnd(f, s, i))) return { rule: 'charge', sites: [i] };
    const pi = piAt(f, s, i), pi0 = piAt(f, drawn, i);
    if (pi > pi0 && rings.bridgeheads.has(i)) return { rule: 'bredt', sites: [i] };
    if (pi >= 2 && pi > pi0 && rings.inSmall.has(i) && x.limit === 8) return { rule: 'strain', sites: [i] };
  }
  for (const k of part.links) {
    const l = f.links[k], a = chargeOf(f, s, l.i), b = chargeOf(f, s, l.j);
    if (a * b > 0 && chargeOf(f, drawn, l.i) * chargeOf(f, drawn, l.j) <= 0) return { rule: 'like', sites: [l.i, l.j] };
  }
  return null;
}

/** The end N of an azide's N²⁻–N⁺≡, the one place a second minus charge is drawn: it is one of the textbook three of N₃⁻. */
function azideEnd(f: Frame, s: Lewis, i: number): boolean {
  const x = f.sites[i], n = x.nbrs[0];
  return x.z === 7 && x.nbrs.length === 1 && x.sigma === 2 && f.sites[n.to].z === 7 && s.pi[n.b] === 0 && piAt(f, s, n.to) === 2 && chargeOf(f, s, n.to) === 1;
}

/** Can an atom of EITHER have a double bond to this neighbor for its + and −? Phosphorus and sulfur to any, as in their ylides; selenium and a halogen to oxygen only (an iodonium ylide keeps its I⁺–C⁻). */
const takesFrom = (f: Frame, i: number, from: number): boolean => f.sites[i].z === 15 || f.sites[i].z === 16 || EITHER.has(f.sites[i].z) && f.sites[from].z === 8;

/** Is an atom drawn with no double bonds, a halogen on oxygens alone, some of them double, or a sulfur or selenium with single bonds to all but oxygen: a perchlorate drawn halfway, O=Cl²⁺ with three O⁻, or a sulfone, O=S⁺ with an O⁻, can take the rest. */
const toOxygen = (f: Frame, i: number): boolean => piAt(f, f.drawn, i) === 0 || HALOGENS.has(f.sites[i].z) && f.sites[i].nbrs.every((n) => f.sites[n.to].z === 8)
  || (f.sites[i].z === 16 || f.sites[i].z === 34) && f.sites[i].nbrs.length === 4 && f.sites[i].nbrs.every((n) => !f.drawn.pi[n.b] || f.sites[n.to].z === 8);
/** Phosphorus, sulfur, selenium or a halogen drawn with a plus charge and single bonds (or some to oxygen double already), some of that charge now gone into double bonds (Ph3P=CH2, Me2S=O; a sulfonate drawn S²⁺ takes two, a perchlorate drawn Cl³⁺ three). */
function expands(f: Frame, s: Lewis, i: number): boolean {
  const q = chargeOf(f, s, i);
  return EITHER.has(f.sites[i].z) && q >= 0 && q < chargeOf(f, f.drawn, i) && toOxygen(f, i) && f.sites[i].nbrs.every((n) => !s.pi[n.b] || takesFrom(f, i, n.to));
}

/** How many atoms are short of an octet (boron, content with six, aside). */
const shortOf = (f: Frame, s: Lewis): number => f.sites.filter((x, i) => x.z !== 5 && deficient(f, s, i)).length;
const apart = (f: Frame, s: Lewis): number => f.sites.reduce((t, _x, i) => t + Math.abs(chargeOf(f, s, i)), 0);

/** Worth drawing: at most one more pair of charges than the best, and one that costs a carbon its octet only with the minus on a good atom for it. */
function sensible(f: Frame, s: Lewis, least: number): boolean {
  const total = apart(f, s);
  if (total > least + 2) return false;
  // (nor an oxygen with both a plus charge and an unpaired electron, NO2's)
  if (f.sites.some((x, i) => x.z === 8 && s.nb[i] % 2 && chargeOf(f, s, i) > 0 && !(f.drawn.nb[i] % 2 && chargeOf(f, f.drawn, i) > 0))) return false;
  // (nor a triple bond from oxygen to sulfur, phosphorus or chlorine)
  if (f.links.some((l, k) => s.pi[k] >= 2 && f.drawn.pi[k] < 2 && (f.sites[l.i].z > 10 || f.sites[l.j].z > 10))) return false;
  if (total === least) return true;
  const short = f.sites.some((x, i) => x.z !== 5 && deficient(f, s, i) && !deficient(f, f.drawn, i));
  if (short && shortOf(f, s) > shortOf(f, f.drawn) + 1) return false;
  return !short || f.sites.every((x, i) => chargeOf(f, s, i) >= 0 || chargeOf(f, f.drawn, i) < 0 || HOLDS_MINUS.has(x.z));
}

// ------------------------------------------------------------------ the moves

function moves(f: Frame, s: Lewis, part: Part): Lewis[] {
  const out: Lewis[] = [];
  const next = (dn: [number, number][], dp: [number, number][]) => {
    const t: Lewis = { nb: [...s.nb], pi: [...s.pi] };
    for (const [i, d] of dn) t.nb[i] += d;
    for (const [b, d] of dp) t.pi[b] += d;
    if (!faultOf(f, t, part)) out.push(t);
  };
  part.sites.forEach((i) => {
    const x = f.sites[i];
    const pi = piAt(f, s, i);
    for (const n of x.nbrs) {
      const y = n.to, Y = f.sites[y];
      // (an atom with a π bond of its own has its lone pair at right angles to its neighbours' π
      // bonds, as pyridine's: it can only make its own double bond a triple one)
      const free = pi === 0 || s.pi[n.b] > 0;
      if (s.nb[i] >= 2 && free) {
        if (shellOf(f, s, y) <= 6 || takesFrom(f, y, i) && chargeOf(f, s, i) < 0 && chargeOf(f, s, y) > 0 && toOxygen(f, y)) next([[i, -2]], [[n.b, 1]]);
        for (const m of Y.nbrs) {
          if (m.to === i || !s.pi[m.b]) continue;
          // (a sulfonamide's N doesn't make S=N: only a minus charge is spread over S=O and P=O)
          if ((Y.z === 15 || Y.z === 16 ? Y.limit > 8 || shellOf(f, s, y) > 8 : expands(f, s, y)) && (chargeOf(f, s, i) >= 0 || !takesFrom(f, y, i))) continue;
          next([[i, -2], [m.to, 2]], [[n.b, 1], [m.b, -1]]);
        }
      }
      if (s.nb[i] % 2 === 1 && free) {
        for (const m of Y.nbrs) if (m.to !== i && s.pi[m.b]) next([[i, -1], [m.to, 1]], [[n.b, 1], [m.b, -1]]);
        // a nitroxide: the odd electron and the neighbour's lone pair change places
        if (LONE_ATOMS.has(x.z) && LONE_ATOMS.has(Y.z) && s.nb[y] >= 2) next([[i, 1], [y, -1]], []);
      }
      if (s.pi[n.b]) {
        // (not a sulfate's S=O, whose sulfur would still have more than an octet)
        // (nor from S=C or P=C onto the S or P, which has more than an octet already: that π bond goes onto the carbon, the ylide)
        const full = (z: number, k: number) => (z === 15 || z === 16) && shellOf(f, s, k) > 8;
        if ((full(Y.z, y) ? !full(x.z, i) : en(x.z) > en(Y.z) && !full(x.z, i)) && (Y.limit === 8 || shellOf(f, s, y) === 10)) next([[i, 2]], [[n.b, -1]]);
        for (const m of Y.nbrs) {
          if (m.to === i) continue;
          const w = f.sites[m.to];
          // the π bond moves over to a neighbour with an empty orbital
          if (shellOf(f, s, m.to) <= 6) next([], [[n.b, -1], [m.b, 1]]);
          // or to a double bond that gives way onto its far end (a ring next to C=O or NO2)
          for (const k of w.nbrs) if (k.to !== y && k.to !== i && s.pi[k.b] && en(f.sites[k.to].z) > en(w.z)) next([[k.to, 2]], [[n.b, -1], [m.b, 1], [k.b, -1]]);
        }
      }
    }
  });
  for (const ring of alternating(f, s, part)) next([], ring.map((b, k): [number, number] => [b, k % 2 ? 1 : -1]));
  return out;
}

/** Closed loops of 6, 10 or 14 bonds, double and single in turn, from a double bond on: shifting them all along gives the other Kekulé form. */
function alternating(f: Frame, s: Lewis, part: Part): number[][] {
  const out: number[][] = [];
  let work = 0;
  part.links.forEach((start) => {
    const l = f.links[start];
    if (!s.pi[start]) return;
    const go = (at: number, path: number[], on: Set<number>): void => {
      if (++work > 20_000) return;
      const double = path.length % 2 === 0;
      for (const n of f.sites[at].nbrs) {
        if ((s.pi[n.b] > 0) !== double || double && n.b < start) continue;
        if (!double && n.to === l.i) { if (path.length % 4 === 1 && path.length > 1) out.push([...path, n.b]); continue; }
        if (on.has(n.to) || path.length >= 13) continue;
        on.add(n.to); path.push(n.b);
        go(n.to, path, on);
        path.pop(); on.delete(n.to);
      }
    };
    go(l.j, [start], new Set([l.i, l.j]));
  });
  return out;
}

// ------------------------------------------------------------------ ranking
//
// How good each structure is, by the first of these rules that tells two apart:
//
//  1. Octets. The more atoms with a full shell the better. Electrons only move here, so this is also the rule of the
//     most covalent bonds: each π bond more fills two shells. Six electrons on N, O, S or a halogen is never drawn.
//     Boron is content with six next to oxygen or a halogen (BF3, boronic acids are drawn neutral), but not next to a
//     nitrogen or carbon that can share its pair: an aminoborane's B=N and a borylcarbanion's B=C are the better ones.
//  2. The least charge separation.
//     Two charges on one atom (an azide ion's N2−) are worse than the same two on two atoms.
//  3. Charges where they belong: minus on the more electronegative atom, plus on the less. Sulfur and selenium, being
//     large, carry a minus as well as oxygen does.
//  4. Double bonds between second-row atoms rather than to a larger one: C=O before C=S. (With rule 3 this puts a
//     thiocarboxylate's minus on its sulfur.)
//  5. The most six-membered rings with three double bonds, aromatic rings being the more stable (the Fries rule, which
//     counts a double bond two rings share in both; not Clar's, whose sextets share no atoms); then an unpaired electron on the less electronegative atom.
//  6. Like charges far apart, then opposite charges close together.
//  7. A plus or an unpaired electron on a carbon that is not itself in a double bond, then on the more substituted
//     carbon; a minus on the less substituted one.
//
// Rules 1 to 3, in that order: R. B. Grossman, The Art of Writing Reasonable Organic Reaction Mechanisms, 3rd ed.,
// 2019, section 1.1.1; P. H. Scudder, Electron Flow in Organic Chemistry, 2nd ed., 2013, section 1.3; S. Hardinger,
// Illustrated Glossary of Organic Chemistry (UCLA), "Resonance contributor preference rules", which also has rules 4 and 5.
// Rule 6: Intro Organic Chemistry (University of Saskatchewan Open Press), section 5.5. Rule 7: J. Ashenhurst,
// Master Organic Chemistry, "Evaluating Resonance Forms", which also has the size of the atom in rule 3. The order of
// 4 to 7 among themselves is this program's.
//
// A minor structure that makes a ring aromatic matters more than its charges say (a cyclopropenone's C–O−), and says so.
// S=O and P=O against S+–O− and P+–O− is left open (grade "either"). Structures that break a σ bond ("no-bond" forms,
// H+ Cl−) or split a π bond into two unpaired electrons are not drawn.

/** Is this boron short of an octet that a nitrogen or carbon by it could fill? */
const openBoron = (f: Frame, s: Lewis, i: number): boolean => f.sites[i].z === 5 && f.sites[i].nbrs.some((n) => (f.sites[n.to].z === 7 || f.sites[n.to].z === 6) && s.nb[n.to] >= 2 && piAt(f, s, n.to) === 0);
/** Short of an octet, where that counts against a structure. */
const lacking = (f: Frame, s: Lewis, i: number): boolean => deficient(f, s, i) && (f.sites[i].z !== 5 || openBoron(f, s, i));

/** How many bonds apart the charged atoms of each conjugated part are: how near like charges are to each other, and how far opposite ones. */
function spread(f: Frame, q: number[]): [number, number] {
  const on = q.flatMap((c, i) => c ? [i] : []);
  let like = 0, opposite = 0;
  if (on.length < 2) return [0, 0];
  for (const start of on) {
    const far = new Map([[start, 0]]), queue = [start];
    for (let k = 0; k < queue.length; k++) for (const n of f.sites[queue[k]].nbrs) if (!far.has(n.to)) { far.set(n.to, far.get(queue[k])! + 1); queue.push(n.to); }
    for (const i of on) { const d = i > start ? far.get(i) : undefined; if (!d || f.part[i] !== f.part[start]) continue; if (q[i] * q[start] > 0) like += 1 / d; else opposite += d; }
  }
  return [Math.round(like * 1000), opposite];
}

/** The small rings that are aromatic as drawn (Hückel's 4n + 2): each atom in a double bond of the ring, or with an empty orbital or a lone pair to share. */
function aromaticRings(f: Frame, s: Lewis): number {
  return f.rings.small.filter((ring) => {
    const inside = new Set(ring.flatMap((b) => [f.links[b].i, f.links[b].j]));
    let electrons = 0;
    for (const i of inside) {
      const own = ring.some((b) => s.pi[b] > 0 && (f.links[b].i === i || f.links[b].j === i));
      if (own) electrons += 1;
      else if (piAt(f, s, i)) return false;
      else if (s.nb[i] >= 2) electrons += 2;
      else if (!deficient(f, s, i)) return false;
    }
    return electrons % 4 === 2;
  }).length;
}

/** What decides between two structures, the most important first (the rules above); the lower the better. */
function scoreOf(f: Frame, s: Lewis): number[] {
  let six = 0, sep = 0, q = 0, odd = 0, onDouble = 0, sub = 0;
  const charges = f.sites.map((_x, i) => chargeOf(f, s, i));
  f.sites.forEach((x, i) => {
    const c = charges[i];
    if (lacking(f, s, i)) { six++; if (x.z === 6) { sub -= x.carbons; if (piAt(f, s, i)) onDouble++; } }
    // (a carbanion is the better for fewer alkyl groups, a cation or radical for more)
    else if (x.z === 6 && c < 0) sub += x.carbons;
    sep += Math.abs(c);
    q += c * (c < 0 ? holds(x.z) : en(x.z));
    if (s.nb[i] % 2) { odd += en(x.z); if (x.z === 6) { sub -= x.carbons; if (piAt(f, s, i)) onDouble++; } }
  });
  const sextets = f.rings.six.filter((r) => r.reduce((t, b) => t + s.pi[b], 0) === 3).length;
  const heavy = f.links.reduce((t, l, b) => t + (f.sites[l.i].z > 10 || f.sites[l.j].z > 10 ? s.pi[b] : 0), 0);
  const doubled = charges.reduce((t, c) => t + Math.max(0, Math.abs(c) - 1), 0);
  return [six, sep, doubled, Math.round(q * 100), heavy, -sextets, Math.round(odd * 100), ...spread(f, charges), onDouble, sub];
}
const compare = (a: number[], b: number[]): number => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; };
const firstDiff = (a: number[], b: number[]): number => a.findIndex((x, k) => x !== b[k]);

/** What each atom of a structure is by itself and by what is round it, whatever its electrons, worked out once; and the sites whose electrons can move. */
/** Bonds that show which way a group points, and nothing else. */
const FLAT: ReadonlySet<string> = new Set(['wedge', 'hashWedge', 'hash', 'bold', 'dash', 'hollowWedge']);
/** `flat`: the marks with a wedge or hash as a plain bond. */
interface Standing { marks: ReadonlyMap<number, string>; flat: ReadonlyMap<number, string>; moving: readonly number[] }
const standing = new WeakMap<Frame, Standing>();
function standingOf(f: Frame, doc: Doc): Standing {
  const had = standing.get(f);
  if (had) return had;
  const moving = [...new Set(systems(f).flatMap((sys) => [...sys]))], links = new Set(f.links.map((l) => l.id));
  const still = new Set(moving.map((i) => f.sites[i].id));
  const marksOf = (wedges: boolean) => refined([...doc.atoms.keys()], (id) => { const a = doc.atoms.get(id)!; return `${a.label ?? ''}/${a.z}/${a.isotope}/${still.has(id) ? f.sites[f.at.get(id)!].hydrogens : `${a.charge},${f.at.has(id) ? f.drawn.nb[f.at.get(id)!] : ''}`}`; },
    (id) => (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!, to = b.a1 === id ? b.a2 : b.a1; return { to, by: links.has(bid) && still.has(id) && still.has(to) ? '' : `${b.order}${wedges || !FLAT.has(b.display) ? b.display : 'solid'}` }; }));
  // (the flat ones only where a wedge is asked about)
  let flat: ReadonlyMap<number, string> | undefined;
  const got: Standing = { marks: marksOf(true), moving, get flat() { return flat ??= marksOf(false); } };
  standing.set(f, got);
  return got;
}

/** Marks of these atoms, each with those round it, told apart further out each time. */
function refined(ids: readonly number[], first: (id: number) => string, round: (id: number) => { to: number; by: string }[]): Map<number, string> {
  let mark = new Map(ids.map((id) => [id, hash(first(id))]));
  const beside = new Map(ids.map((id) => [id, round(id)]));
  for (let k = 0; k < Math.min(16, ids.length); k++) mark = new Map(ids.map((id) => [id, hash(`${mark.get(id)}(${beside.get(id)!.map(({ to, by }) => `${by}:${mark.get(to) ?? ''}`).sort().join(' ')})`)]));
  return mark;
}

/** Can these two atoms be told apart, whatever the electrons (a C=C's two methyl groups can't)? */
export const alikeIn = (r: Pick<Resonance, 'base' | 'frame'>, a: number, b: number): boolean => { const { marks } = standingOf(r.frame, r.base); return marks.get(a) === marks.get(b); };

/** The same with wedges and hashes read as plain bonds: a CH's two methyls, one of them on a wedge. */
export const alikeFlat = (r: Pick<Resonance, 'base' | 'frame'>, a: number, b: number): boolean => { const { flat } = standingOf(r.frame, r.base); return flat.get(a) === flat.get(b); };

/** The same for two structures that are the same molecule drawn from another side (a carboxylate's two). */
function shapeOf(f: Frame, s: Lewis, doc: Doc): string {
  // (only the atoms whose electrons differ from the drawn one's are gone through for each structure, the rest once for all)
  const { marks, moving } = standingOf(f, doc), on = new Set(moving);
  f.sites.forEach((_x, i) => { if (s.nb[i] !== f.drawn.nb[i]) on.add(i); });
  f.links.forEach((l, k) => { if (s.pi[k] !== f.drawn.pi[k]) { on.add(l.i); on.add(l.j); } });
  const mark = refined([...on], (i) => `${marks.get(f.sites[i].id)}/${chargeOf(f, s, i)},${s.nb[i]}`, (i) => f.sites[i].nbrs.filter((n) => on.has(n.to)).map((n) => ({ to: n.to, by: String(s.pi[n.b] + 1) })));
  return [...mark.values()].sort().join(' ');
}
/** A short stand-in for a long description. */
export function hash(t: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b + c, 0x85ebca6b) ^ (b >>> 13); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const list = (words: string[]): string => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
const elementsAt = (f: Frame, which: number[]): string => list([...new Set(which.map((i) => elementWord(f.sites[i].z)))]);

const who = (f: Frame, s: Lewis): string => f.sites.some((_x, i) => s.nb[i] % 2) ? 'unpaired electron' : f.sites.some((x, i) => x.z === 6 && deficient(f, s, i)) ? 'positive charge' : 'negative charge';

/** Why `s` is worse than the best structure, by the first thing that differs. */
function whyMinor(f: Frame, s: Lewis, best: Lewis): string {
  const at = (t: Lewis, sign: number) => f.sites.flatMap((_x, i) => Math.sign(chargeOf(f, t, i)) === sign ? [i] : []);
  switch (firstDiff(scoreOf(f, s), scoreOf(f, best))) {
    case 0: return `Not every atom has an octet: ${elementsAt(f, f.sites.flatMap((_x, i) => lacking(f, s, i) ? [i] : []))} has only six electrons.`;
    case 1: return 'It has more charge separation than the major structure.';
    case 2: return 'It has two charges on one atom.';
    case 3: {
      const n = at(s, -1), m = at(best, -1), p = at(s, 1), r = at(best, 1);
      // (a charge both have, a nitro group's, says nothing of the difference)
      const only = (x: number[], y: number[]) => { const l = y.map((i) => f.sites[i].z); return x.filter((i) => { const k = l.indexOf(f.sites[i].z); if (k >= 0) l.splice(k, 1); return k < 0; }); };
      const a = only(n, m), b = only(m, n), c = only(p, r), d = only(r, p);
      // (a minus on sulfur is there for its size, not its electronegativity)
      if (a.length && b.some((i) => holds(f.sites[i].z) !== en(f.sites[i].z))) return `The negative charge is on ${elementsAt(f, a)}, which carries it less well than the larger ${elementsAt(f, b)}.`;
      if (a.length && b.length) return `The negative charge is on ${elementsAt(f, a)}, which is less electronegative than ${elementsAt(f, b)}.`;
      if (c.length && d.length) return `The positive charge is on ${elementsAt(f, c)}, which is more electronegative than ${elementsAt(f, d)}.`;
      return 'Its charges are on less suitable atoms than in the major structure.';
    }
    case 4: return 'It has a double bond to a larger atom, which is weaker than one between second-row atoms.';
    case 5: return 'Fewer six-membered rings have three double bonds.';
    case 6: return 'The unpaired electron is on a more electronegative atom.';
    case 7: return 'Its like charges are closer together.';
    case 8: return 'Its opposite charges are farther apart.';
    case 9: return `The ${who(f, s)} is on a carbon that is also in a double bond.`;
    default: return `The ${who(f, s)} is on a ${who(f, s) === 'negative charge' ? 'more' : 'less'} substituted carbon.`;
  }
}
/** Why the best is the best: the most important thing any other falls short in. */
function whyMajor(f: Frame, best: Lewis, others: Lewis[]): string {
  const b = scoreOf(f, best);
  const by = Math.min(...others.map((o) => firstDiff(scoreOf(f, o), b)).filter((k) => k >= 0));
  const minus = f.sites.flatMap((_x, i) => chargeOf(f, best, i) < 0 ? [i] : []);
  switch (by) {
    case 0: return 'Every atom has an octet, with the most covalent bonds.';
    case 1: return b[1] === Math.abs(f.charge) ? (f.charge ? 'It has no charges beyond the ion’s own.' : 'It has no charge separation.') : 'It has the least charge separation.';
    case 2: return 'No atom has more than one charge.';
    case 3: return minus.some((i) => holds(f.sites[i].z) !== en(f.sites[i].z)) ? `The negative charge is on ${elementsAt(f, minus)}, where the atom’s size spreads it out.` : minus.length ? `The negative charge is on ${elementsAt(f, minus)}, the more electronegative atom.` : 'The positive charge is on the less electronegative atom.';
    case 4: return 'Its double bond is between second-row atoms, not to a larger one.';
    case 5: return 'It has the most six-membered rings with three double bonds.';
    case 6: return 'The unpaired electron is on the less electronegative atom.';
    case 7: return 'Its like charges are farther apart.';
    case 8: return 'Its opposite charges are closer together.';
    case 9: return `The ${who(f, best)} is not on a carbon of a double bond.`;
    case 10: return `The ${who(f, best)} is on the ${who(f, best) === 'negative charge' ? 'less' : 'more'} substituted carbon.`;
    default: return 'It is as good as the others.';
  }
}

// ------------------------------------------------------------------ finding them

/** Can a site take part: it has a π bond, a lone pair, an odd electron or an empty orbital? */
const live = (f: Frame, i: number): boolean => piAt(f, f.drawn, i) > 0 || f.drawn.nb[i] > 0 || shellOf(f, f.drawn, i) <= 6 || chargeOf(f, f.drawn, i) > 0 && f.sites[i].nbrs.some((n) => takesFrom(f, i, n.to));
/** The groups of sites that are conjugated with each other: next to one another, each with a π bond, a lone pair, an odd electron or an empty orbital. */
export function systems(f: Frame): Set<number>[] {
  const on = f.sites.map((_x, i) => live(f, i));
  const seen = new Set<number>(), out: Set<number>[] = [];
  on.forEach((is, i) => {
    if (!is || seen.has(i)) return;
    const sys = new Set([i]), stack = [i];
    seen.add(i);
    while (stack.length) for (const n of f.sites[stack.pop()!].nbrs) if (on[n.to] && !seen.has(n.to)) { seen.add(n.to); sys.add(n.to); stack.push(n.to); }
    if (sys.size > 1) out.push(sys);
  });
  return out;
}

/** Every structure reached from the drawn one that keeps the rest of the molecule as it is. */
function reach(f: Frame, sys: Set<number>): { found: Lewis[]; full: boolean } {
  const start = f.drawn;
  const part: Part = { sites: [...sys], links: f.whole.links.filter((k) => sys.has(f.links[k].i) || sys.has(f.links[k].j)) };
  // (a sheet of hundreds of fused rings has more than can be looked at while someone waits)
  const most = Math.max(20, Math.min(MAX_STATES, Math.round(60_000 / sys.size)));
  // (the least charge separation seen so far sets the limit; the drawn one may be a poor structure)
  let least = apart(f, start);
  const seen = new Map([[keyOf(start), start]]);
  const queue = [start];
  for (let k = 0; k < queue.length && seen.size < most; k++) {
    for (const t of moves(f, queue[k], part)) {
      const key = keyOf(t);
      if (seen.has(key) || !within(f, t, sys)) continue;
      if (!sensible(f, t, least)) continue;
      seen.set(key, t);
      least = Math.min(least, apart(f, t));
      queue.push(t);
      if (seen.size >= most) break;
    }
  }
  let found = [...seen.values()].filter((t) => t === start || sensible(f, t, least));
  // In an ion or a radical the structures that only move its charge or unpaired electron come first. One that adds a pair of charges to those, and fills
  // no shell that one of them doesn't, would crowd them out: crystal violet's C⁻ between two N⁺, for its ring C⁺.
  if (part.sites.reduce((t, i) => t + chargeOf(f, start, i), 0) || part.sites.some((i) => start.nb[i] % 2)) {
    const lean = found.filter((t) => apart(f, t) === least), short = Math.min(...lean.map((t) => shortOf(f, t)));
    if (lean.length > 1) found = found.filter((t) => t === start || apart(f, t) === least || shortOf(f, t) < short);
  }
  return { found, full: seen.size >= most };
}
/** Changes nothing outside these sites. */
function within(f: Frame, s: Lewis, sys: Set<number>): boolean {
  return s.nb.every((n, i) => n === f.drawn.nb[i] || sys.has(i)) && s.pi.every((n, b) => n === f.drawn.pi[b] || sys.has(f.links[b].i));
}

const bondsMoved = (a: Lewis, b: Lewis): number => a.pi.reduce((t, n, k) => t + Math.abs(n - b.pi[k]), 0);

/** Write a drawing's 1½ bonds as alternating single and double ones; false, with nothing changed, where they can't be. */
export function writeAlternating(d: Doc): boolean {
  const half = new Set([...d.bonds.values()].filter((b) => b.order === 1.5).map((b) => b.id));
  if (!half.size) return true;
  // (a ring's 1½ bond with none beside it is no part of one that alternates: which it stands for can't be told)
  const alone = [...half].some((id) => { const b = d.bonds.get(id)!; return !!d.ringThroughBond(id) && ![b.a1, b.a2].some((a) => d.adj.get(a)!.some((x) => x !== id && half.has(x))); });
  const doubles = alone ? null : kekuleDoubles(d, half, true);
  if (!doubles) return false;
  // (an NH the circle hid is written by the ring's own valence rule once its bonds are single)
  d.bulk(() => { for (const id of half) d.updateBond(id, { order: doubles.has(id) ? 2 : 1, circle: undefined, plain: undefined }); });
  return true;
}

/** The structure `atoms` are in, ready to look for its resonance structures: a copy, its rings written with alternating bonds. */
export function resonanceFrame(doc: Doc, atoms: Iterable<number>): { base: Doc; frame: Frame } | NoResonance {
  const all = new Set<number>();
  for (const id of atoms) if (doc.atoms.has(id) && !all.has(id)) for (const x of doc.fragmentOf(id)) all.add(x);
  if (!all.size) return 'none';
  const base = structureCopy(doc, all);
  base.bulk(() => hybridsPlain(base));
  if (!writeAlternating(base)) return 'aromatic';
  const frame = buildFrame(base);
  return typeof frame === 'string' ? frame : { base, frame };
}

/**
 * The resonance structures of the structure these atoms are in, graded, the drawn one first. Where
 * only some atoms of it are picked, only the conjugated parts they are in are looked at.
 */
export function resonanceOf(doc: Doc, atoms: Iterable<number>, /** Nothing for atoms outside every conjugated part, rather than the whole structure's. */ strict = false): Resonance | NoResonance {
  const picked = new Set([...atoms].filter((id) => doc.atoms.has(id)));
  const r = resonanceFrame(doc, picked);
  if (typeof r === 'string') return r;
  const { base, frame: f } = r;
  const notes: string[] = [];
  const all = systems(f), on = all.filter((sys) => [...sys].some((i) => picked.has(f.sites[i].id)));
  if (strict && !on.length) return 'none';
  const free = (on.length ? on : all).filter((sys) => !byMetal(base, f, sys));
  const parts: Contributor[][] = [];
  for (const sys of free.slice(0, MAX_PARTS)) {
    const { found, full } = reach(f, sys);
    if (full && !notes.length) notes.push('This structure has too many resonance structures to look at all of them.');
    const graded = gradeAll(f, base, choose(f, found, full, notes), full ? null : found);
    if (graded.length) parts.push(graded);
  }
  if (free.length > MAX_PARTS) notes.push(`This structure has ${free.length} separate conjugated parts, and ${MAX_PARTS} were looked at. Select a part to see its own.`);
  const folded = [...base.atoms.values()].filter((a) => a.label && !f.at.has(a.id) && foldsPi(a) && bondedTo(base, a.id).some((n) => { const i = f.at.get(n.id); return i !== undefined && live(f, i); }));
  if (!parts.length) return folded.length ? 'folded' : free.length < (on.length ? on : all).length || [...base.atoms.values()].some((a) => isMetalAtom(a)) ? 'metal' : 'none';
  const { drawn, rest, equal, shown } = together(f, parts);
  // (the parts change one at a time, so a structure with two of them changed is counted in "one of 4" and isn't there)
  if (parts.length > 1 && equal > 1 && equal > shown) notes.push(`Each separate part changes on its own here: ${equal - shown} more equivalent structure${equal - shown > 1 ? 's come' : ' comes'} from changing more than one part at once.`);
  if (rest.length >= MAX_SHOWN) {
    // (the drawn one's other ring alternations, but for one, are the first to go)
    const again = rest.filter((c) => c.nb.every((n, i) => n === drawn.nb[i] && piAt(f, c, i) === piAt(f, drawn, i))).slice(1);
    rest.sort((a, b) => Number(again.includes(a)) - Number(again.includes(b)));
  }
  const kept = rest.slice(0, MAX_SHOWN - 1), left = rest.length - kept.length;
  if (left) notes.push(`${left} more structure${left > 1 ? 's are' : ' is'} not shown.${parts.length > 1 ? ' Select a part of the structure to see its own.' : ''}`);
  if (folded.length) notes.push(expandNote(folded));
  const moved = new Set<number>(), changed = new Set<number>();
  for (const c of parts.flat()) {
    f.sites.forEach((x, i) => { if (c.nb[i] !== f.drawn.nb[i] || chargeOf(f, c, i) !== chargeOf(f, f.drawn, i)) { changed.add(x.id); if (c.grade !== 'either') moved.add(x.id); } });
    f.links.forEach((l, k) => { if (c.pi[k] !== f.drawn.pi[k]) changed.add(f.sites[l.i].id).add(f.sites[l.j].id); });
  }
  return { base, frame: f, list: inOrder(f, drawn, kept), notes, folded, picked: [...picked], moved, changed };
}

/** The note that these labels, which hide a multiple bond, could take part. */
export const expandNote = (labels: readonly Atom[]): string => `Expand ${list([...new Set(labels.map((a) => a.label!.replace(/([A-Za-z)])(\d)/g, (_, c: string, d: string) => c + String.fromCharCode(0x2080 + +d))))])} to let ${labels.length > 1 ? 'them' : 'it'} take part.`;

/** Is one of these sites, or an atom next to one, on a metal (a bond to it, or a face it sits on)? A salt written with a bond counts. */
function byMetal(base: Doc, f: Frame, sys: ReadonlySet<number>): boolean {
  const near = new Set<number>();
  for (const i of sys) { const id = f.sites[i].id; near.add(id); for (const n of base.neighbors(id)) near.add(n.id); }
  const metal = (a: Atom) => isMetalAtom(a) || !!a.label && !!atomLabelGraph(a, 1)?.atoms.some((x) => isMetal(x.z));
  for (const id of near) { const a = base.atoms.get(id)!; if (metal(a) || base.neighbors(id).some(metal)) return true; }
  for (const a of base.atoms.values()) if (a.multi?.some((id) => near.has(id)) && base.neighbors(a.id).some(metal)) return true;
  return false;
}

/**
 * The conjugated parts of a structure put together. Each structure of a part is drawn with the other parts at their best
 * (as drawn, where that is as good as any), and the drawn one is as good as its worst part. The best come first, in
 * turn from each part. `equal`: how many equivalent ones there are with the parts changed together, and `shown`: how many of those are here.
 */
function together(f: Frame, parts: Contributor[][]): { drawn: Contributor; rest: Contributor[]; equal: number; shown: number } {
  const own = keyOf(f.drawn), here = parts.map((p) => p.find((c) => keyOf(c) === own)!);
  if (parts.length === 1) return { drawn: { ...here[0], drawn: true }, rest: parts[0].filter((c) => c !== here[0]), equal: 0, shown: 0 };
  const best = parts.map((p, k) => here[k].grade === 'minor' ? p[0] : here[k]);
  const plus = (a: Lewis, b: Lewis): Lewis => ({ nb: a.nb.map((n, i) => n + b.nb[i] - f.drawn.nb[i]), pi: a.pi.map((n, i) => n + b.pi[i] - f.drawn.pi[i]) });
  const only = (c: Contributor, s: Lewis): Contributor => ({ ...c, nb: s.nb, pi: s.pi });
  const poor = here.find((c) => c.grade === 'minor');
  const others: Contributor[] = [];
  // (two sulfones each drawn halfway, S⁺–O⁻ beside S=O: the structure with every S=O too)
  const lifted = parts.map((p, k) => (here[k].grade === 'either' && p[0].grade === 'major' ? p[0] : null)), whole = lifted.filter((c) => c);
  if (whole.length > 1) others.push(only(whole[0]!, best.reduce<Lewis>((t, b, j) => plus(t, lifted[j] ?? b), f.drawn)));
  const rows = parts.map((p, k) => p.filter((c) => c !== here[k]).map((c) => only(c, best.reduce<Lewis>((t, b, j) => plus(t, j === k ? c : b), f.drawn))));
  for (let n = 0; rows.some((r) => n < r.length); n++) for (const r of rows) if (r[n]) others.push(r[n]);
  const seen = new Set([own]), rest = others.filter((c) => { const k = keyOf(c); if (seen.has(k)) return false; seen.add(k); return true; });
  const worst = (c: Contributor) => c.grade === 'minor' ? 1 : 0;
  rest.sort((a, b) => worst(a) - worst(b));
  // (alike as a pair, but with less important ones beside them, or a major one of another part)
  const mixed = [...here, ...rest].some((c) => c.grade !== 'equivalent');
  // (each part has its own equivalent ones, whatever the others are at: two nitro groups on a chain have two each, so four in all. Only where every part's
  // are known and alike)
  // (nor does one with two drawings that say the same, a sulfoxide's S=O and S⁺–O⁻: it stays as it is drawn)
  const eitherWay = (best: Contributor[]) => best.length === 2 && best.every((c) => c.grade === 'either'), still = parts.map((p) => eitherWay(p.filter((c) => c.grade !== 'minor')));
  const COUNT = /^It is one of (\d+) equivalent/, counts = parts.map((p) => {
    // (a part with one best structure, a ketone or a perchlorate ester with its Cl⁺–O⁻ kind beside it, multiplies nothing)
    const best = p.filter((c) => c.grade !== 'minor');
    return Number(COUNT.exec(best[0]?.why ?? '')?.[1] ?? (best[0]?.grade === 'major' && best.slice(1).every((c) => c.grade === 'either') || eitherWay(best) ? 1 : 0));
  }), all = counts.reduce((t, n) => t * n, 1);
  const counted = (c: Contributor): Contributor => (all ? { ...c, why: c.why.replace(COUNT, `It is one of ${all} equivalent`) } : c);
  // (how many of them are listed: each part at one of its equivalent ones, so not one with a sulfonate at S⁺–O⁻)
  const top = (c: Contributor) => c.grade === 'major' || c.grade === 'equivalent', fit = (but: number) => best.every((c, j) => j === but || still[j] || top(c));
  const listed = new Set(parts.flatMap((_p, k) => (!still[k] && fit(k) ? rows[k].filter(top).map(keyOf) : [])).concat(here.every((c, k) => still[k] || top(c)) ? [own] : [])), shown = [own, ...rest.map(keyOf)].filter((k) => listed.has(k)).length;
  const say = (c: Contributor): Contributor => c.grade === 'equivalent' && mixed ? { ...c, grade: 'major', why: c.why.replace('equivalent structures', 'equivalent major structures') } : c;
  return { drawn: { ...counted(say(poor ?? here.find((c, k) => c.grade === 'either' && !still[k]) ?? (all ? here.find((c) => COUNT.test(c.why)) : undefined) ?? here.find((c) => c.grade === 'major' || c.grade === 'equivalent') ?? here[0])), nb: f.drawn.nb, pi: f.drawn.pi, drawn: true }, rest: rest.map((c) => counted(say(c))), equal: all, shown };
}

/** One structure for each place the electrons can be, and a few of the drawn one's other ring alternations. */
function choose(f: Frame, found: Lewis[], full: boolean, notes: string[]): Lewis[] {
  const groups = new Map<string, Lewis[]>();
  for (const s of found) { const k = s.nb.join(',') + f.sites.map((_x, i) => piAt(f, s, i)).join(''); groups.set(k, [...groups.get(k) ?? [], s]); }
  const out: Lewis[] = [];
  const own = twinKey(f, f.drawn);
  // (the drawn one with a nitro group's or carboxylate's ends exchanged has its rings' alternations shown as well, where that makes four in all,
  // nitrobenzene's: with more of them they would crowd out the structures with their charges elsewhere)
  const ways = [...groups.values()].filter((g) => twinKey(f, g[0]) === own), few = ways.reduce((t, g) => t + g.length, 0) <= 4;
  for (const g of groups.values()) {
    if (g.includes(f.drawn) || few && ways.includes(g)) {
      // the nearest first, and of those the ones with the most whole benzene rings
      const near = [...g].sort((a, b) => bondsMoved(a, f.drawn) - bondsMoved(b, f.drawn) || compare(scoreOf(f, a), scoreOf(f, b)));
      pushAll(out, near.slice(0, MAX_KEKULE));
      if (g.length > MAX_KEKULE && g.includes(f.drawn)) notes.push(`The rings’ double bonds can alternate in ${full ? 'many' : g.length} ways; ${MAX_KEKULE} are shown.`);
      continue;
    }
    // (the one that moves the fewest bonds; where they tie, the one with the most whole benzene rings)
    out.push(g.reduce((a, b) => (bondsMoved(b, f.drawn) - bondsMoved(a, f.drawn) || compare(scoreOf(f, b), scoreOf(f, a))) < 0 ? b : a));
  }
  // a nitro group's or carboxylate's two forms are shown once, not again with every other structure
  // (but for the best where the drawn one is not among them: a carbonate drawn C⁺ has all three)
  const twins = new Map<string, Lewis>();
  const top = out.map((s) => scoreOf(f, s)).reduce((a, b) => compare(b, a) < 0 ? b : a), poor = compare(scoreOf(f, f.drawn), top) > 0;
  for (const s of [...out]) {
    const k = twinKey(f, s), t = twins.get(k);
    if (k === own || !t || poor && !compare(scoreOf(f, s), top)) { twins.set(k, s); continue; }
    const worse = bondsMoved(s, f.drawn) < bondsMoved(t, f.drawn) ? t : s;
    out.splice(out.indexOf(worse), 1);
    if (worse === t) twins.set(k, s);
  }
  // a structure short of an octet says little where another of the same kind keeps every octet
  const score = new Map(out.map((s) => [s, scoreOf(f, s).slice(0, 4)]));
  const best = [...score.values()].reduce((a, b) => compare(b, a) < 0 ? b : a);
  const whole = [...score.values()].some((x) => x[0] === best[0] && compare(x, best) > 0);
  // (nor does a carbon with six electrons between two atoms that would each share a pair with it, a carboxylate's)
  const starved = (s: Lewis) => f.sites.some((x, i) => x.z === 6 && deficient(f, s, i) && x.nbrs.filter((n) => s.nb[n.to] >= 2 && LONE_ATOMS.has(f.sites[n.to].z)).length > 1);
  return out.filter((s) => s === f.drawn || !(scoreOf(f, s)[0] > best[0] && (whole && apart(f, s) > Math.abs(f.charge) || starved(s))));
}

/** Where the lone pairs and charges are, with the atoms at the ends of one group (a nitro group's two oxygens) not told apart. */
function twinKey(f: Frame, s: Lewis): string {
  const parts: string[] = [];
  f.sites.forEach((x, i) => {
    const ends = new Map<string, string[]>();
    for (const n of x.nbrs) if (f.sites[n.to].nbrs.length === 1) ends.set(f.sites[n.to].kind, [...ends.get(f.sites[n.to].kind) ?? [], `${s.nb[n.to]},${chargeOf(f, s, n.to)}`]);
    if (x.nbrs.length > 1) parts.push(`${i}:${s.nb[i]},${chargeOf(f, s, i)}/${[...ends].map(([z, l]) => `${z}=${l.sort().join('|')}`).join(';')}`);
    else if (!x.nbrs.length || f.sites[x.nbrs[0].to].nbrs.length === 1) parts.push(`${i}:${s.nb[i]},${chargeOf(f, s, i)}`);
  });
  return parts.join(' ');
}

/** The elements drawn with more than an octet or with a + and a − for a double bond: which is the better drawing is still argued about. */
const EITHER: ReadonlySet<number> = new Set([15, 16, 17, 34, 35, 53]);
/** How the pairs of charges that `s` has and `best` hasn't are named: S⁺–O⁻ or P⁺–O⁻, Se⁺–O⁻, Cl⁺–O⁻. */
const splitPairs = (f: Frame, s: Lewis, best: Lewis): string => {
  const on = new Set(f.sites.flatMap((x, i) => (EITHER.has(x.z) && chargeOf(f, s, i) > chargeOf(f, best, i) ? [x.z] : [])));
  return [...(on.has(34) ? ['Se⁺–O⁻'] : []), ...(on.has(17) ? ['Cl⁺–O⁻'] : []), ...(on.has(35) ? ['Br⁺–O⁻'] : []), ...(on.has(53) ? ['I⁺–O⁻'] : []), ...(on.has(15) || on.has(16) ? ['S⁺–O⁻', 'P⁺–O⁻'] : [])].join(' or ');
};
const splitWords = (f: Frame, s: Lewis, best: Lewis): string => `It has ${splitPairs(f, s, best)} where the other has a double bond. Which is the better drawing is still argued about.`;
/** Does `s` differ from `best` only by S⁺–O⁻ or P⁺–O⁻ (or Se⁺–O⁻ or Cl⁺–O⁻) for a double bond to the S or P, the new minus charges on atoms as good for them as oxygen? */
function splitOnly(f: Frame, s: Lewis, best: Lewis): boolean {
  const split = f.sites.reduce((t, x, i) => t + (EITHER.has(x.z) ? chargeOf(f, s, i) - chargeOf(f, best, i) : 0), 0);
  // (each of them for a double bond it lost: not a Cl⁺=C or S⁺=C beside an O⁻, which takes one from the C=O of an acyl chloride or a thioester)
  if (f.sites.some((x, i) => EITHER.has(x.z) && chargeOf(f, s, i) > chargeOf(f, best, i) && piAt(f, s, i) >= piAt(f, best, i))) return false;
  return split > 0 && scoreOf(f, s)[0] === scoreOf(f, best)[0] && apart(f, s) === apart(f, best) + 2 * split && f.sites.every((x, i) => chargeOf(f, s, i) >= Math.min(0, chargeOf(f, best, i)) || holds(x.z) >= holds(8));
}

const splitBack = (f: Frame, s: Lewis, other: Lewis): string => `It has a double bond where the other has ${splitPairs(f, other, s)}. Which is the better drawing is still argued about.`;
/** The charge an atom of a sulfate, selenate or perchlorate has drawn with single bonds alone, S²⁺, Se²⁺ and Cl³⁺. */
const SINGLE_BONDED: Readonly<Record<number, number>> = { 16: 2, 17: 3, 34: 2, 35: 3, 53: 3 };
/** Is this the sulfur of a sulfonate, sulfate or sulfonamide drawn S²⁺ (or a selenate's Se²⁺, a perchlorate's Cl³⁺ or Cl²⁺), with single bonds and an octet (chlorine also with some of its double bonds left), where the first structure has S=O: as good a drawing as that one (splitWords)? */
const splitTwice = (f: Frame, s: Lewis, i: number): boolean => chargeOf(f, s, i) >= 2 && chargeOf(f, s, i) <= (SINGLE_BONDED[f.sites[i].z] ?? 0) && (shellOf(f, s, i) === 8 && piAt(f, s, i) === 0 || HALOGENS.has(f.sites[i].z)) && piAt(f, f.drawn, i) > piAt(f, s, i)
  && f.sites[i].nbrs.every((n) => chargeOf(f, s, n.to) >= chargeOf(f, f.drawn, n.to) || holds(f.sites[n.to].z) >= holds(8));

/** The structures found, graded. `every`: all there are, those not listed too (choose), so that the equivalent ones are counted right; null where not all were looked at. */
function gradeAll(f: Frame, base: Doc, found: Lewis[], every: readonly Lewis[] | null): Contributor[] {
  if (found.length < 2) return [];
  // S⁺–O⁻ against S=O: which is the better drawing is still argued about, so neither is called minor
  const expanded = (s: Lewis) => f.sites.some((x, i) => (x.z === 15 || x.z === 16) && shellOf(f, s, i) > 8);
  const plain = found.some(expanded) ? found.filter((s) => !expanded(s)) : [];
  const ranked = plain.length ? found.filter(expanded) : found;
  const scored = ranked.map((s) => ({ s, score: scoreOf(f, s) })).sort((a, b) => compare(a.score, b.score));
  const best = scored.filter((x) => !compare(x.score, scored[0].score)).map((x) => x.s);
  const shape = best.length > 1 ? best.map((s) => shapeOf(f, s, base)) : [];
  const alike = shape.length > 1 && shape.every((t) => t === shape[0]);
  const same = alike && every ? every.filter((s) => (!plain.length || expanded(s)) && !compare(scoreOf(f, s), scored[0].score) && shapeOf(f, s, base) === shape[0]).length : 0;
  const others = scored.slice(best.length).map((x) => x.s);
  const graded = scored.map(({ s }): Contributor => {
    if (plain.length && scored.length === 1) return { ...s, grade: 'either', why: 'Phosphorus or sulfur is drawn with more than an octet, as many books do.' };
    // (S⁺–O⁻ for one of several S=O, a sulfonate's: that pair of charges is all it differs by)
    if (splitOnly(f, s, best[0])) return { ...s, grade: 'either', why: splitWords(f, s, best[0]) };
    if (!best.includes(s)) return { ...s, grade: 'minor', why: whyMinor(f, s, best[0]) + (aromaticRings(f, s) > aromaticRings(f, best[0]) ? ' It makes a ring aromatic, so it matters more than most minor structures.' : '') };
    return { ...s, grade: alike && !others.length ? 'equivalent' : 'major', why: alike ? `It is one of ${every ? same : 'many'} equivalent${others.length ? ' major' : ''} structures${expanded(s) ? ' with more than an octet on phosphorus or sulfur, as many books draw them' : ''}, which contribute equally.` : others.length ? whyMajor(f, s, others) : `It is about as good as the other major structure${best.length > 2 ? 's' : ''}.` };
  });
  const octets = plain.map((s) => ({ s, score: scoreOf(f, s) })).sort((a, b) => compare(a.score, b.score));
  pushAll(graded, octets.map(({ s, score }): Contributor => compare(score, octets[0].score) ? { ...s, grade: 'minor', why: whyMinor(f, s, octets[0].s) }
    : { ...s, grade: 'either', why: 'Every atom keeps an octet. Calculations favor this structure over one with an expanded octet.' }));
  return graded;
}

/** The drawn structure first, then the order that takes the fewest arrows in all from each to the next. */
function inOrder(f: Frame, first: Contributor, rest: Contributor[]): Contributor[] {
  const all = [first, ...rest], n = all.length;
  const cost = all.map((a) => all.map((b) => { const k = a === b ? 0 : arrowsBetween(f, a, b)?.length; return k === undefined ? 1000 : k * k; }));
  if (n > MAX_SHOWN + 1) {
    // (too many to try every order: each time the nearest)
    const out = [0], left = new Set(all.keys());
    left.delete(0);
    while (left.size) { const from = out[out.length - 1]; const at = [...left].reduce((a, b) => cost[from][b] < cost[from][a] ? b : a); out.push(at); left.delete(at); }
    return out.map((k) => all[k]);
  }
  // the cheapest way through each set of structures ending at each one (sets as bits)
  const size = 1 << n, dp = new Float64Array(size * n).fill(Infinity), via = new Int8Array(size * n).fill(-1);
  dp[n] = 0;
  for (let set = 1; set < size; set += 2) for (let a = 0; a < n; a++) {
    const here = dp[set * n + a];
    if (here === Infinity) continue;
    for (let b = 1; b < n; b++) {
      if (set & (1 << b)) continue;
      const t = (set | (1 << b)) * n + b, c = here + cost[a][b];
      if (c < dp[t]) { dp[t] = c; via[t] = a; }
    }
  }
  let set = size - 1, at = 0;
  for (let k = 1; k < n; k++) if (dp[set * n + k] < dp[set * n + at] || at === 0) at = k;
  const out: number[] = [];
  while (at >= 0) { out.push(at); const prev = via[set * n + at]; set &= ~(1 << at); at = prev; }
  return out.reverse().map((k) => all[k]);
}

// ------------------------------------------------------------------ the arrows from one to another

/** One curved arrow: a pair of electrons (or one, a fishhook) from an atom or bond to an atom or bond. */
export interface Flow { from: PushEnd; to: PushEnd; k: 1 | 2 }

/**
 * The curved arrows that turn one structure into another: each source (a lone pair, a π bond) is
 * matched with a place that gains electrons next to it. Null when no set of arrows does it.
 */
export function arrowsBetween(f: Frame, a: Lewis, b: Lewis): Flow[] | null {
  interface End { site?: number; link?: number }
  const changed = new Map<number, number[]>();
  const touch = (i: number, j: number) => { changed.set(i, [...changed.get(i) ?? [], j]); };
  f.links.forEach((l, k) => { if (a.pi[k] !== b.pi[k] || a.nb[l.i] !== b.nb[l.i] && a.nb[l.j] !== b.nb[l.j]) { touch(l.i, l.j); touch(l.j, l.i); } });
  f.sites.forEach((_x, i) => { if (a.nb[i] !== b.nb[i] && !changed.has(i)) changed.set(i, []); });
  const out: Flow[] = [], seen = new Set<number>();
  for (const start of changed.keys()) {
    if (seen.has(start)) continue;
    const part = new Set([start]), stack = [start];
    while (stack.length) for (const n of changed.get(stack.pop()!) ?? []) if (!part.has(n)) { part.add(n); stack.push(n); }
    for (const i of part) seen.add(i);
    const k: 1 | 2 = [...part].some((i) => (b.nb[i] - a.nb[i]) % 2) ? 1 : 2;
    const from: End[] = [], to: End[] = [];
    const put = (e: End, electrons: number) => { for (let n = 0; n < Math.abs(electrons) / k; n++) (electrons < 0 ? from : to).push(e); };
    for (const i of part) put({ site: i }, b.nb[i] - a.nb[i]);
    f.links.forEach((l, n) => { if (part.has(l.i)) put({ link: n }, 2 * (b.pi[n] - a.pi[n])); });
    if (from.length !== to.length) return null;
    const near = (p: End, q: End): boolean => {
      const ends = (e: End) => e.site !== undefined ? [e.site] : [f.links[e.link!].i, f.links[e.link!].j];
      if (p.site !== undefined && q.site !== undefined) return k === 1 && f.sites[p.site].nbrs.some((n) => n.to === q.site);
      return ends(p).some((i) => ends(q).includes(i));
    };
    // (a source next to only one place goes there first, so a chain is matched from its ends)
    const match = new Array<number>(to.length).fill(-1);
    const place = (s: number, tried: Set<number>): boolean => {
      for (let t = 0; t < to.length; t++) {
        if (tried.has(t) || !near(from[s], to[t])) continue;
        tried.add(t);
        if (match[t] < 0 || place(match[t], tried)) { match[t] = s; return true; }
      }
      return false;
    };
    for (let s = 0; s < from.length; s++) if (!place(s, new Set())) return null;
    const end = (e: End): PushEnd => e.site !== undefined ? { kind: 'atom', id: f.sites[e.site].id } : { kind: 'bond', id: f.links[e.link!].id };
    match.forEach((s, t) => out.push({ from: end(from[s]), to: end(to[t]), k }));
  }
  return out;
}

// ------------------------------------------------------------------ drawing one

/** One of the structures as a drawing: the drawn structure with its bonds, charges, lone pairs and dots changed. Atoms and bonds keep their ids. */
export function drawLewis(r: Pick<Resonance, 'base' | 'frame'>, s: Lewis): Doc {
  const { base, frame: f } = r, a = f.drawn;
  const reading: PushReading = { steps: [], dn: new Map(), de: new Map(), after: new Map(), slipped: new Set(), unheld: new Map(), issues: [] };
  const moved = new Set<number>();
  f.links.forEach((l, k) => {
    const d = 2 * (s.pi[k] - a.pi[k]);
    if (!d) return;
    const p = f.sites[l.i].id, q = f.sites[l.j].id;
    reading.de.set(p < q ? `${p}-${q}` : `${q}-${p}`, d);
    moved.add(l.i).add(l.j);
  });
  f.sites.forEach((x, i) => { if (s.nb[i] !== a.nb[i]) { moved.add(i); reading.dn.set(x.id, s.nb[i] - a.nb[i]); } });
  if (!moved.size) return structureCopy(base, new Set(base.atoms.keys()));
  for (const i of moved) {
    const x = f.sites[i], was = base.atoms.get(x.id)!;
    reading.after.set(x.id, { charge: chargeOf(f, s, i), radical: s.nb[i] % 2 ? 'doublet' : s.nb[i] === a.nb[i] ? was.radical : undefined, h: x.hydrogens });
  }
  const d = productDrawing(base, reading);
  if (!d) return structureCopy(base, new Set(base.atoms.keys()));
  d.bulk(() => { for (const x of base.shapes.values()) if ((x.kind === 'bracket' || isChiralFlag(x)) && !d.shapes.has(x.id)) d.addShape(structuredClone(x)); });
  return d;
}

// ------------------------------------------------------------------ reading an attempt

/** A drawn attempt's electrons on the starting structure's sites (`map`: the starting atoms' ids to the attempt's). Null when its bonds aren't whole. */
export function readLewis(r: Pick<Resonance, 'base' | 'frame'>, attempt: Doc, map: ReadonlyMap<number, number>): {
  s: Lewis & { shell: number[]; electrons: number }; charges: number[];
  /** Each unlabelled atom's hydrogens before and now. */
  hydrogens: { id: number; was: number; now: number }[];
  /** The attempt's atoms whose electrons can't be told. */
  unread: number[];
} | null {
  const f = r.frame;
  const part = structureCopy(attempt, new Set(map.values()));
  part.bulk(() => hybridsPlain(part));
  if (!writeAlternating(part)) return null;
  // (a carbon that had no hydrogens has none in its answer either: carbon monoxide's C=O, which would read as CH2 on the page)
  part.bulk(() => { for (const x of f.sites) { const a = part.atoms.get(map.get(x.id)!); if (a && x.z === 6 && x.hydrogens === 0 && !a.label && lonelyDouble(part, a)) part.updateAtom(a.id, { label: 'C' }); } });
  const g = buildFrame(part, true);
  if (typeof g === 'string') return null;
  const nb: number[] = [], charges: number[] = [], unread: number[] = [], shell: number[] = [];
  const hydrogens: { id: number; was: number; now: number }[] = [];
  f.sites.forEach((x, i) => {
    const id = map.get(x.id)!, j = g.at.get(id);
    if (j === undefined) { unread.push(id); nb.push(f.drawn.nb[i]); charges.push(0); shell.push(8); return; }
    nb.push(g.drawn.nb[j]);
    charges.push(part.atoms.get(id)!.charge);
    shell.push(shellOf(g, g.drawn, j));
    const was = f.sites[i].sigma, now = g.sites[j].sigma;
    if (was !== now) hydrogens.push({ id: x.id, was: x.hydrogens ?? 0, now: (x.hydrogens ?? 0) + (now - was) / 2 });
  });
  const pi = f.links.map((l) => (part.bondBetween(map.get(f.sites[l.i].id)!, map.get(f.sites[l.j].id)!)?.order ?? 1) - 1);
  return { s: { nb, pi, shell, electrons: nb.reduce((t, n) => t + n, 0) + 2 * pi.reduce((t, n) => t + n, 0) }, charges, hydrogens, unread };
}

/** What a structure with the right atoms, charge and electrons is: the drawn one, one of the list, one the arrows reach, or one that breaks a rule. */
export function gradeOne(r: Resonance, s: Lewis): { fault: Fault } | { same?: true; match?: number; /** As good as the best of the list, though not in it. */ good?: boolean; /** Why it is neither better nor worse than those of the list. */ either?: string; reached: boolean } {
  const f = r.frame, key = keyOf({ nb: s.nb, pi: s.pi });
  const first = faultOf(f, s), fault = first?.rule === 'charge' ? faultOf(f, s, f.whole, new Set(f.sites.flatMap((_x, i) => (splitTwice(f, s, i) ? [i] : [])))) : first;
  if (fault) return { fault };
  if (key === keyOf(f.drawn)) return { same: true, reached: true };
  const match = r.list.findIndex((c) => keyOf(c) === key);
  if (match >= 0) return { match, reached: true };
  // (one of the list's drawn from another side: a nitro group's other oxygen)
  const shape = shapeOf(f, s, r.base), like = r.list.findIndex((c) => shapeOf(f, c, r.base) === shape);
  if (like > 0) return { match: like, reached: true };
  const good = like === 0 || r.list.some((c) => c.grade !== 'minor' && !compare(scoreOf(f, c), scoreOf(f, s)));
  const major = good ? [] : r.list.filter((c) => c.grade !== 'minor');
  const plus = major.find((c) => splitOnly(f, s, c)), back = plus ? undefined : major.find((c) => splitOnly(f, c, s) && f.sites.every((x, i) => chargeOf(f, s, i) >= Math.min(0, chargeOf(f, c, i)) || holds(x.z) >= holds(8)));
  const either = plus ? { either: splitWords(f, s, plus) } : back ? { either: splitBack(f, s, back) } : {};
  return { good, ...either, reached: systems(f).some((sys) => reach(f, sys).found.some((t) => keyOf(t) === key)) || arrowsBetween(f, f.drawn, s) !== null && f.sites.every((_x, i) => s.nb[i] >= f.drawn.nb[i] || piAt(f, f.drawn, i) === 0) };
}

/** A structure's grade and why, in a sentence or two. */
export const reasonFor = (c: Contributor): string => c.grade === 'minor' ? `It is a minor structure. ${c.why}` : c.grade === 'major' ? `It is a major structure. ${c.why}` : c.why;
