// Which atoms of a neutral ligand give its metal a lone pair: read from the ligand's own drawing on a
// metal (its template), so a text box, a label's file and Expand Label agree. A ligand bonded by one
// atom (pyrazine, dioxane, DMAP) gives one pair however many N or O it has; a chelate gives one from
// each atom its drawing bonds to the metal (dppe both P, a PNP pincer both P and the N, PHOX the P
// and the N, bipyrimidine two N that close a five-membered ring with the metal).

import { templateById } from './templates';
import { ligandByAbbr } from './ligands';
import { elementNumber, hasImplicitH, lowestValence } from './elements';
import { DONOR_ELEMENTS, atomLabelGraph, labelGraph, nicknameVersion, type MiniGraph } from './labels';

/** Ligand abbreviations with a template, by the label written on the drawing. */
// (no prototype: a label such as "constructor" names no template)
export const LIGAND_TEMPLATE: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  PPh3: 'pph3', PCy3: 'pcy3', PtBu3: 'ptbu3', 'P(t-Bu)3': 'ptbu3', XPhos: 'xphos', SPhos: 'sphos',
  dppe: 'dppe', dppp: 'dppp', dppf: 'dppf', BINAP: 'binap', binap: 'binap', Xantphos: 'xantphos', IMes: 'imes', IPr: 'ipr',
  CO: 'co', MeCN: 'mecn', NCMe: 'mecn', py: 'py', bpy: 'bipy', bipy: 'bipy', phen: 'phen', TMEDA: 'tmeda', tmeda: 'tmeda',
  en: 'en', acac: 'acac', Cp: 'cp', C5H5: 'cp', 'Cp*': 'cpstar', C5Me5: 'cpstar', C6H6: 'benzene', COD: 'cod', cod: 'cod',
});

/**
 * Alkene ligands bonded side-on that have no drawing of their own to say so (ligandBonding): dba,
 * whose first atom is its carbonyl O. A text box and a file leave them free beside the metal.
 */
export const ALKENE_LIGANDS: ReadonlySet<string> = new Set(['dba', 'η2-C2H4', 'η2-C2D4', 'η2-C2F4']);

/** How a ligand's drawing on a metal bonds it. */
export interface LigandBonding {
  /** The element of each atom bonded to the metal (dppe P and P, PHOX P and N, MeCN N). */
  donors: number[];
  /** How many bonds apart each two of those atoms are, not through the metal (dppe's P and P: 3). */
  apart: number[][];
  /** Bonded side-on (cod, Cp: a hapto bond from the metal), not by lone pairs. */
  pi: boolean;
  /** How many bonds it shares (its X), from the Ligand Library (0 for a name not in it). */
  x: number;
}

/** How a ligand's drawing on a metal bonds it (LigandBonding); null for a name with no drawing. */
export function ligandBonding(label: string): LigandBonding | null {
  const lib = ligandByAbbr(label);
  const t = templateById(LIGAND_TEMPLATE[label] ?? lib?.tpl ?? '');
  const m = t ? t.atoms.findIndex((x) => x[4] === 'M') : -1;
  if (!t || m < 0) return null;
  const at = t.bonds.filter((b) => b[0] === m || b[1] === m).map((b) => (b[0] === m ? b[1] : b[0]));
  const adj = t.atoms.map((): number[] => []);
  for (const b of t.bonds) if (b[0] !== m && b[1] !== m) { adj[b[0]]?.push(b[1]); adj[b[1]]?.push(b[0]); }
  return {
    donors: at.map((i) => elementNumber(t.atoms[i][2]) ?? 0),
    apart: at.map((i) => { const d = distances(adj, i); return at.map((j) => d[j]); }),
    // (only a hapto bond from the metal itself: dppf's Cp rings on its own iron are not)
    pi: !!lib?.hapto || !!t.hapto?.some((h) => h[0] === m),
    x: lib?.x ?? 0,
  };
}

/** Each atom's number of bonds from atom `from` (-1 where it can't be reached). */
function distances(adj: readonly number[][], from: number): number[] {
  const d = adj.map(() => -1);
  d[from] = 0;
  const todo = [from];
  for (let k = 0; k < todo.length; k++) for (const n of adj[todo[k]] ?? []) if (d[n] < 0) { d[n] = d[todo[k]] + 1; todo.push(n); }
  return d;
}

/**
 * Whether an atom of a ligand can give its metal a lone pair as drawn (`sum`, its bond orders and
 * written hydrogens, an aromatic bond 1.5): not past its lowest valence (a P=O phosphorus, an N⁺),
 * and, for a ligand that also shares a bond (`x`: acac, 8-hydroxyquinolinate), not one that still
 * carries an H (the OH of 8-hydroxyquinoline, whose H would have to go).
 */
export function givesLonePair(z: number, charge: number, sum: number, x: number): boolean {
  const low = lowestValence(z, charge);
  return !charge && low !== undefined && sum <= low + 1e-6 && (!x || !hasImplicitH(z) || sum >= low - 1e-6);
}

/**
 * The atoms of a ligand (`n` atoms, joined as `adj`, not through the metal) that give its metal the
 * rest of its lone pairs, besides `first`, bonded already: one for each other atom its drawing bonds
 * to the metal (`how`), of that element, able to give a pair (`can`), and as many bonds from `first`
 * and from each other one taken as in the drawing, so each chelate ring has the drawing's size (the
 * second N of bipyrimidine that closes a five-membered ring, never one across the ring; never a
 * Xantphos ether O, which its drawing doesn't bond). Atoms equally placed are taken in order. Null
 * when the drawing's donors can't all be found so, or one is no lone-pair donor (a PCP pincer's aryl
 * C), or the ligand is bonded side-on, or the search runs past its bound: then it stays bonded by
 * `first` alone.
 */
export function moreDonors(how: LigandBonding, adj: readonly number[][], first: number, z: (i: number) => number, can: (i: number) => boolean): number[] | null {
  if (how.pi || how.donors.length < 2 || how.donors.some((e) => !DONOR_ELEMENTS.has(e))) return null;
  const far = new Map<number, number[]>();
  // (a bounded search: a ligand's donors are a few, but a hand-made group could hold many equally placed)
  let steps = 0;
  const apart = (i: number, j: number) => { let d = far.get(i); if (!d) far.set(i, d = distances(adj, i)); return d[j]; };
  for (let k = 0; k < how.donors.length; k++) {
    if (how.donors[k] !== z(first)) continue;
    // the drawing's donor `k` is `first`; the others are placed one by one
    const rest = how.donors.map((_, i) => i).filter((i) => i !== k);
    const placed = new Map<number, number>([[k, first]]);
    const used = new Set([first]);
    const place = (r: number): boolean => {
      if (r === rest.length) return true;
      if (++steps > 20_000) return false;
      const want = rest[r];
      for (let i = 0; i < adj.length; i++) {
        if (used.has(i) || z(i) !== how.donors[want] || !can(i)) continue;
        if ([...placed].some(([d, at]) => apart(at, i) !== how.apart[d][want])) continue;
        placed.set(want, i); used.add(i);
        if (place(r + 1)) return true;
        placed.delete(want); used.delete(i);
      }
      return false;
    };
    if (place(0)) return rest.map((r) => placed.get(r)!);
  }
  return null;
}

/**
 * Whether a contracted label's group has the same donor atoms (the same elements, as many of each)
 * as the group its name stands for: a multidentate ligand's name over a larger or smaller drawing of
 * the same donor set (an iPr pincer under the label PNP, a dppm with other groups on its phosphorus,
 * N-methylated en) still gives the same donor sites. False when the name has no such atom (Ind, COD:
 * their sites are a pi system, which the group alone doesn't tell), so those are read by the group
 * they keep. Each donor must match the name's by element, charge, whether it still has a lone pair
 * as drawn (as givesLonePair of ligand-bonding.ts judges it: a quaternized N⁺ or the NH of a pyrrole
 * has none) and its bonds' kind (single, double or aromatic, triple: a nitrile N is no amine N); the
 * group must join by an atom like the one the name joins by, or like another donor the name's own
 * drawing bonds to the metal (a PNP pincer by its N or a P; en joined through a C, or Xantphos through
 * its ether O, is not the chelate); and each
 * pair of donors must be as many bonds apart (4,4'-bipyridine under bpy cannot chelate).
 */
export function sameDonorAtoms(a: { label?: string | null; group?: string }): boolean {
  if (!a.group || !a.label) return false;
  // (asked on every electron count and Expand Label: worked out once for each name and group)
  const key = `${nicknameVersion}\u0000${a.label}\u0000${a.group}`;
  const was = donorsSame.get(key);
  if (was !== undefined) return was;
  const named = labelGraph(a.label);
  const kept = atomLabelGraph(a, 0);
  let same = false;
  if (named && kept && named.atoms.length && kept.atoms.length) {
    // (null for a name of the person's own with more donors than any ligand: not one counted here)
    // (an anion spelled out, acac's or acetate's O⁻, is the O the name's own drawing has as OH: as
    // many of them as the bonds the ligand shares, its X; coordinators #1627)
    const x = ligandByAbbr(a.label)?.x ?? 0;
    const want = donorSites(named, MOST_DONORS, x);
    // (the donors' kinds compared first, a sort of each list: the walks below are made only when the
    // group has as many donors as the name, a few, so a large group costs one pass over its atoms)
    const got = want?.sites.length ? donorSites(kept, want.sites.length, x) : null;
    same = !!want && !!got && String(want.kinds) === String(got.kinds)
      && (want.join === got.join || joinsByDonor(a.label, kept.atoms[0].z, got.join, want.kinds))
      && donorSpacing(named, want.sites) === donorSpacing(kept, got.sites);
  }
  if (donorsSame.size > 500) donorsSame.clear();
  donorsSame.set(key, same);
  return same;
}
/** Whether a group's joining atom (element `z`, described as `join`) is like one of the name's donors (`kinds`) that its drawing bonds to the metal. */
const joinsByDonor = (label: string, z: number, join: string, kinds: readonly string[]) =>
  kinds.includes(join) && !!ligandBonding(label)?.donors.includes(z);

/** More donor atoms than any ligand counted here has (the Ligand Library's most is 13): the walks of donorSpacing are for a few. */
const MOST_DONORS = 32;

/** sameDonorAtoms' answers, by name and group. */
const donorsSame = new Map<string, boolean>();

/**
 * A ligand graph's donor atoms (DONOR_ELEMENTS, not dummies), each described by element, charge,
 * whether it gives a lone pair and its bonds' kind; `join`, the same for the joining atom (the first).
 * Null when there are more than `most` of them (no match for a name with that many). An aromatic five-ring's
 * N, O or S drawn Kekulé (pyrrole's NH, furan's O) is described as the aromatic spelling is. The first
 * `x` atoms spelled O⁻ or S⁻ on one single bond, or N⁻ on two (nacnac's, a porphyrin's), are described as the OH, SH or NH they come from.
 */
function donorSites(g: MiniGraph, most: number, x: number): { sites: number[]; kinds: string[]; join: string } | null {
  const sum = new Array<number>(g.atoms.length).fill(0);
  const kind = new Array<number>(g.atoms.length).fill(1);
  for (const b of g.bonds) for (const k of [b.a, b.b]) {
    sum[k] += b.order;
    kind[k] = Math.max(kind[k], b.order >= 3 ? 3 : b.order > 1 ? 2 : 1);
  }
  const near = neighborsOf(g);
  const anions = new Set(g.atoms.flatMap((p, k) => (p.charge === -1 && !p.hCount && (p.z === 7 ? 2 : p.z === 8 || p.z === 16 ? 1 : 0) === sum[k] ? [k] : [])).slice(0, x));
  const describe = (k: number) => {
    const x = anions.has(k) ? { ...g.atoms[k], charge: 0 } : g.atoms[k];
    const inRing = !x.aromatic && fiveRingPair(g, near, k, x.charge);
    if (x.aromatic || inRing) kind[k] = Math.max(kind[k], 2);
    if (x.dummy || !DONOR_ELEMENTS.has(x.z)) return `${x.dummy ? '*' : x.z}${x.charge || ''}`;
    // (a lone pair to give as drawn, givesLonePair's test for an L donor: no charge, and its bonds
    // and written hydrogens not past the element's lowest valence)
    const low = lowestValence(x.z, x.charge);
    const pair = !inRing && !x.charge && low !== undefined && sum[k] + (x.hCount ?? 0) <= low + 1e-6;
    return `${x.z}${x.charge || ''}${pair ? 'L' : ''}/${kind[k]}`;
  };
  const sites: number[] = [];
  const kinds: string[] = [];
  for (let k = 0; k < g.atoms.length; k++) {
    if (g.atoms[k].dummy || !DONOR_ELEMENTS.has(g.atoms[k].z)) continue;
    if (sites.length >= most) return null;
    sites.push(k);
    kinds.push(describe(k));
  }
  return { sites, kinds: kinds.sort(), join: describe(0) };
}

/** Each atom's bonds, as the atom at the other end and the order. */
function neighborsOf(g: MiniGraph): { to: number; order: number }[][] {
  const near = g.atoms.map((): { to: number; order: number }[] => []);
  for (const b of g.bonds) { near[b.a].push({ to: b.b, order: b.order }); near[b.b].push({ to: b.a, order: b.order }); }
  return near;
}

/**
 * Whether an atom drawn with single bonds only (a Kekulé pyrrole's NH, a furan's O) gives its lone
 * pair to an aromatic five-ring, so has none for a metal (Hückel's 4n + 2 rule, IUPAC Gold Book): the
 * ring's other four atoms are two pairs, each joined by a double bond in the ring, aromatic, or the
 * shared side of a fused benzene ring whose double bonds are drawn the other way (indole).
 */
function fiveRingPair(g: MiniGraph, near: { to: number; order: number }[][], k: number, charge: number): boolean {
  if (charge || near[k].some((b) => b.order !== 1)) return false;
  const double = (i: number) => near[i].find((b) => b.order === 2)?.to;
  const paired = (i: number, order: number, j: number) => {
    if (order === 2 || (g.atoms[i].aromatic && g.atoms[j].aromatic)) return true;
    const p = double(i), q = double(j);
    return p !== undefined && q !== undefined && near[p].some((x) => { const y = double(x.to); return x.order === 1 && y !== undefined && near[y].some((e) => e.to === q); });
  };
  for (const a of near[k]) for (const c of near[a.to]) {
    if (c.to === k || !paired(a.to, c.order, c.to)) continue;
    for (const d of near[c.to]) {
      if (d.to === a.to || d.to === k) continue;
      for (const b of near[d.to]) if (b.to !== c.to && b.to !== a.to && near[b.to].some((e) => e.to === k) && paired(b.to, b.order, d.to)) return true;
    }
  }
  return false;
}

/** Each pair of donor atoms of a graph by their elements and how many bonds apart they are, sorted. */
function donorSpacing(g: MiniGraph, at: number[]): string {
  const next = neighborsOf(g);
  const pairs: string[] = [];
  // (a breadth-first walk from each donor: called only when the donors are as many as the name's, a few)
  for (const [n, k] of at.entries()) {
    const far = new Map([[k, 0]]);
    // bounded: each atom joins the queue once (far holds those met)
    for (let q = [k]; q.length;) {
      const more: number[] = [];
      for (const u of q) for (const { to: v } of next[u]) if (!far.has(v)) { far.set(v, far.get(u)! + 1); more.push(v); }
      q = more;
    }
    for (const j of at.slice(n + 1)) pairs.push([g.atoms[k].z, g.atoms[j].z].sort((p, q) => p - q).join('-') + ':' + (far.get(j) ?? -1));
  }
  return pairs.sort().join(',');
}
