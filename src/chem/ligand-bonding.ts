// Which atoms of a neutral ligand give its metal a lone pair: read from the ligand's own drawing on a
// metal (its template), so a text box, a label's file and Expand Label agree. A ligand bonded by one
// atom (pyrazine, dioxane, DMAP) gives one pair however many N or O it has; a chelate gives one from
// each atom its drawing bonds to the metal (dppe both P, a PNP pincer both P and the N, PHOX the P
// and the N, bipyrimidine two N that close a five-membered ring with the metal).

import { templateById } from './templates';
import { ligandByAbbr } from './ligands';
import { elementNumber, hasImplicitH, lowestValence } from './elements';
import { DONOR_ELEMENTS } from './labels';

/** Ligand abbreviations with a template, by the label written on the drawing. */
// (no prototype: a label such as "constructor" names no template)
export const LIGAND_TEMPLATE: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  PPh3: 'pph3', PCy3: 'pcy3', PtBu3: 'ptbu3', 'P(t-Bu)3': 'ptbu3', XPhos: 'xphos', SPhos: 'sphos',
  dppe: 'dppe', dppp: 'dppp', dppf: 'dppf', BINAP: 'binap', Xantphos: 'xantphos', IMes: 'imes', IPr: 'ipr',
  CO: 'co', MeCN: 'mecn', NCMe: 'mecn', py: 'py', bpy: 'bipy', bipy: 'bipy', phen: 'phen', TMEDA: 'tmeda', tmeda: 'tmeda',
  en: 'en', acac: 'acac', Cp: 'cp', C5H5: 'cp', 'Cp*': 'cpstar', C6H6: 'benzene', COD: 'cod', cod: 'cod',
});

/**
 * Alkene ligands bonded side-on that have no drawing of their own to say so (ligandBonding): dba,
 * whose first atom is its carbonyl O. A text box and a file leave them free beside the metal.
 */
export const ALKENE_LIGANDS: ReadonlySet<string> = new Set(['dba']);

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
