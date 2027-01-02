// Rearrangements that counting bonds cannot decide, for Map Atoms and Animate Reaction: two pairings of the step break and make as many
// bonds, and only the mechanism says which is right. Each is looked for by its own group in the starting materials; its bonds are moved as
// the mechanism moves them, and the structure it gives is laid on the products like any other, isotopes and group labels included.
// Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., the chapters on sigmatropic reactions, on radicals and carbenes, and on the
// synthesis of aromatic heterocycles.

import type { Doc } from '../model';
import { chemMap } from './bond-pairs';
import { matchBonds, type NodeMap } from './match';
import { MScene, orderOf } from './scene';

/** How many forms of a step are laid on its products at most, and how many rearrangements one step may have. */
const MOST_TRIES = 24, MOST_AT_ONCE = 4;

/** What a rearrangement does: the bonds it breaks (by key) and makes (pairs of atoms), and the pairs of atoms that stay joined. */
interface Move { cut: string[]; made: [string, string][]; stay: [string, string][] }

/** The rearrangements the starting materials can have. */
function movesIn(doc: Doc, A: MScene): Move[] {
  const z = (k: string) => doc.atoms.get(Number(k))?.z, near = (k: string) => A.nbr.get(k) ?? [], bond = (u: string, v: string) => A.bondBetween(u, v)!;
  const multiple = (u: string, v: string) => orderOf(A, u, v) > 1;
  const out: Move[] = [];
  for (const k of A.nodes.keys()) {
    if (z(k) !== 6) continue;
    // Wolff: O=C(R)–C=N=N; the group R goes from the C=O to the diazo carbon, which loses its N2
    const n = near(k).find((v) => z(v) === 7 && near(v).some((w) => w !== k && z(w) === 7 && near(w).length === 1));
    if (n) for (const c of near(k)) {
      const o = near(c).find((v) => z(v) === 8 && orderOf(A, c, v) === 2);
      if (z(c) === 6 && o) for (const r of near(c)) if (r !== k && r !== o && z(r) === 6) out.push({ cut: [bond(k, n), bond(c, r)], made: [[r, k]], stay: [[k, c], [c, o]] });
    }
    // Claisen, Overman, Carroll [3,3] and Wittig [2,3]: X–C–C=C; the far end of the allyl group joins the atom two on from X, or the one next to it
    for (const x of near(k)) if ([7, 8, 16, 34].includes(z(x)!) && orderOf(A, k, x) === 1) for (const c2 of near(k)) for (const c3 of near(c2)) {
      if (c3 === k || z(c2) !== 6 || z(c3) !== 6 || orderOf(A, c2, c3) !== 2 || orderOf(A, k, c2) !== 1) continue;
      for (const y of near(x)) if (y !== k) {
        out.push({ cut: [bond(x, k)], made: [[y, c3]], stay: [[x, y], [k, c2], [c2, c3]] });
        if (near(y).some((w) => multiple(y, w))) for (const end of near(y)) if (end !== x && (z(end) === 6 || multiple(y, end))) out.push({ cut: [bond(x, k)], made: [[end, c3]], stay: [[k, c2], [c2, c3]] });   // (an acid's C=O between the two leaves as CO2, the Carroll rearrangement)
      }
    }
    // Fischer indole: Ar–NH–N= and the C=O (or C=N) beside a CH2; that N joins the carbon of the C=O, and the CH2 the ring beside the N
    const double = near(k).find((v) => (z(v) === 8 || z(v) === 7) && orderOf(A, k, v) === 2);
    if (double) for (const [key, b] of A.bonds) if (z(b.b) === 7 && z(b.e) === 7 && b.order === 1) for (const [na, nb] of [[b.b, b.e], [b.e, b.b]]) {
      if (z(double) === 7 && double !== nb) continue;
      for (const ring of near(na)) if (z(ring) === 6 && near(ring).filter((v) => z(v) === 6).length === 2 && near(ring).some((v) => multiple(ring, v) || A.bonds.get(bond(ring, v))!.delocal)) {
        for (const ortho of near(ring)) for (const a of near(k)) if (ortho !== na && a !== double && z(a) === 6) out.push({ cut: [key, bond(k, double)], made: [[na, k], [ortho, a]], stay: [[na, ring], [ring, ortho], [k, a]] });
      }
    }
  }
  return out;
}

/** A structure after a rearrangement. */
function after(sc: MScene, move: Move): MScene {
  const next = new MScene(sc.style), like = sc.bonds.get(move.cut[0])!;
  next.nodes = sc.nodes;
  next.bonds = new Map([...sc.bonds].filter(([k]) => !move.cut.includes(k)));
  for (const [b, e] of move.made) if (!sc.bondBetween(b, e)) next.bonds.set(`${b}>${e}`, { ...like, key: `${b}>${e}`, b, e, order: 1, kekule: undefined });
  return next;
}

/**
 * The step's pairing `own`, or the one a rearrangement gives (movesIn), where that has the bonds of the rearrangement in the products, pairs as many atoms
 * and changes no more bonds, nor the hydrogens of more atoms. Null where the step has no such
 * rearrangement. Pairs in `forced` are kept.
 */
export function byMechanism(doc: Doc, A: MScene, B: MScene, own: NodeMap, forced: NodeMap): NodeMap | null {
  const sum = (sc: MScene, k: string): number => Math.round((sc.nbr.get(k) ?? []).reduce((n, v) => n + orderOf(sc, k, v), 0));
  const cost = (m: NodeMap): [number, number] => [A.bonds.size + B.bonds.size - 2 * matchBonds(A, B, m).size, [...m].filter(([a, b]) => sum(A, a) !== sum(B, b)).length + Math.min(A.nodes.size, B.nodes.size) - m.size];   // (an atom left without a partner counts as one that changes)
  const isIn = (m: NodeMap, move: Move): boolean => [...move.made, ...move.stay].every(([u, v]) => { const a = m.get(u), b = m.get(v); return a !== undefined && b !== undefined && B.bondBetween(a, b) !== undefined; });
  let now = A, best = own, was = cost(own), tries = MOST_TRIES, any = false;
  for (let round = 0; round < MOST_AT_ONCE; round++) {
    const moves = movesIn(doc, now), done = moves.find((v) => isIn(best, v));
    if (done) { now = after(now, done); any = true; continue; }
    let found: { m: NodeMap; n: [number, number]; move: Move } | null = null;
    for (const move of moves) {
      if (tries-- <= 0) break;
      const m = chemMap(doc, after(now, move), B, best, forced), n = cost(m);
      if (isIn(m, move) && m.size >= best.size && n[0] <= was[0] && n[1] <= was[1] && (!found || n[0] + n[1] < found.n[0] + found.n[1])) found = { m, n, move };
    }
    if (!found) break;
    any = true;
    [now, best, was] = [after(now, found.move), found.m, found.n];
  }
  return any ? best : null;
}
