// Whether the two hydrogens of a CH2 are equivalent (homotopic or enantiotopic), so that they give
// one signal however far apart a prediction puts them.

import { elementNumber } from '../elements';
import { ringInfo } from './env';
import type { JGraph } from './coupling';

/** Steps the search below may take before it gives up (and the predicted gap is kept). */
const STEPS = 20_000;
/** Atoms above which the predicted gaps are kept as they are (each CH2 is a search through the whole structure). */
const MOST = 500;

/** +1 for an even permutation of four or fewer neighbors, -1 for an odd one. */
function parity(from: number[], to: number[]): 1 | -1 {
  const p = from.map((x) => to.indexOf(x));
  let odd = false;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) odd = !odd;
  return odd ? -1 : 1;
}

/**
 * A test for the CH2 carbons of `g`: true where the structure has a symmetry, its mirror image
 * included, that leaves the carbon where it is and changes its two hydrogens over. They are then
 * homotopic or enantiotopic and have one shift; otherwise they are diastereotopic (Mislow & Raban,
 * Top. Stereochem. 1967, 1, 1; Eliel & Wilen, Stereochemistry of Organic Compounds, 1994, ch. 8).
 * Single bonds turn and rings flip, so only the arrangement round each tetrahedral atom counts.
 * It answers false where that can't be told: a metal complex, an allene, a crowded biaryl or anilide, a trans double bond in a ring, a trans pair on a ring
 * that has no R or S (1,3-dimethylcyclobutane).
 */
export function equivalentCH2(g: JGraph): (c: number) => boolean {
  const at = g.atoms, nb: number[][] = at.map(() => []), key = new Map<string, string>();
  for (const b of g.bonds) { nb[b.u].push(b.v); nb[b.v].push(b.u); }
  // (the =O and O- of a phosphate, sulfonate or carboxylate are alike, whichever way it is drawn, and so are the =O and
  //  the O-H of the acid itself: its hydrogen moves from one to the other far faster than a spectrum is measured)
  const oxo = at.map((a, i) => /^[OS]$/.test(a.el) && a.h <= 1 && nb[i].length === 1
    && nb[nb[i][0]].some((x) => x !== i && at[x].el === a.el && at[x].h <= 1 && nb[x].length === 1 && ((at[x].q ?? 0) !== (a.q ?? 0) || at[x].h !== a.h)));
  for (const b of g.bonds) {
    const k = `${at[b.u].arom && at[b.v].arom ? 'a' : oxo[b.u] || oxo[b.v] ? 'o' : b.o}${b.ez ?? ''}`;
    key.set(`${b.u},${b.v}`, k); key.set(`${b.v},${b.u}`, k);
  }
  const ring = ringInfo({ atoms: at.map((a) => ({ el: a.el, q: a.q ?? 0, arom: a.arom, h: a.h })), bonds: g.bonds.map(({ u, v, o }) => ({ u, v, o })) });
  const doubles = at.map(() => 0);
  for (const b of g.bonds) if (b.o === 2) { doubles[b.u]++; doubles[b.v]++; }
  const ortho = (x: number, y: number) => nb[x].filter((z) => z !== y && !at[z].h).length;
  /** Whether a bond is in a ring of any size (`ring` knows those of up to eight atoms). */
  const inRing = (u: number, v: number): boolean => {
    const seen = new Set([u]), todo = nb[u].filter((x) => x !== v);
    for (const x of todo) { if (x === v) return true; if (!seen.has(x)) { seen.add(x); for (const y of nb[x]) todo.push(y); } }
    return false;
  };
  // (the d- and f-block alone: a tin, zinc or magnesium alkyl is like any other group)
  const transition = (el: string) => { const z = elementNumber(el) ?? 0; return (z >= 21 && z <= 29) || (z >= 39 && z <= 47) || (z >= 57 && z <= 79) || z >= 89; };
  // (an acyl N next to an aromatic ring is an axis too: a hindered anilide or N-aryl lactam)
  const acylN = (x: number) => at[x].el === 'N' && !at[x].arom && !at[x].h && nb[x].length === 3 && nb[x].some((y) => doubles[y] > 0 && !at[y].arom);
  const axis = (x: number, y: number) => at[x].arom && (at[y].arom ? ortho(x, y) + ortho(y, x) > 2 : acylN(y) && ortho(x, y) > 0);
  // (the axis may be in a ring of seven or more, a binaphthol's phosphoramidite or diazepam; a ring of five or six is flat)
  const loose = (k: number) => !ring.bond[k] || ring.bond[k] > 6;
  const unsure = at.length > MOST || at.some((a, i) => nb[i].length > 0 && transition(a.el)) || at.some((a, i) => a.el === 'C' && doubles[i] === 2 && nb[i].every((x) => at[x].el === 'C'))
    || g.bonds.some((b, k) => b.o === 1 && (axis(b.u, b.v) || axis(b.v, b.u)) && loose(k))
    // (a trans double bond in a ring has a face of its own: trans-cyclooctene is handed)
    || g.bonds.some((b) => b.o === 2 && b.ez === 'E' && inRing(b.u, b.v));
  if (unsure) return () => false;

  // atoms that can be changed for one another: refined until no class splits
  // (an oxygen of such a group is written with its charge or its hydrogen in one place and without it in the other: neither counts)
  let cls = at.map((a, i) => `${a.el},${a.iso ?? 0},${oxo[i] ? 'o' : a.q ?? 0},${oxo[i] ? 'o' : a.h},${a.arom},${nb[i].length}`), kinds = 0;
  for (let round = 0; round < at.length; round++) {
    const next = cls.map((s, i) => `${s}(${nb[i].map((n) => key.get(`${i},${n}`)! + cls[n]).sort().join(';')})`);
    const ids = new Map<string, string>();
    cls = next.map((s) => { if (!ids.has(s)) ids.set(s, String(ids.size)); return ids.get(s)!; });
    if (ids.size === kinds) break;
    kinds = ids.size;
  }

  // Atoms that hold their neighbors in a handed arrangement: four ligands, or three and a lone pair
  // that does not turn inside out (S, P and their like; an N held by three rings' bonds, or in a three-membered ring)
  const centre = at.map((a, i) => {
    const n = nb[i].length + a.h;
    if (a.arom || a.h > 1) return false;
    if (n === 4) return true;
    return n === 3 && (/^(?:P|S|As|Se|Te)$/.test(a.el) ? doubles[i] < 2 : a.el === 'N' && !a.h && !a.q && !nb[i].some((x) => doubles[x] && !at[x].arom) && g.bonds.every((b, k) => (b.u !== i && b.v !== i) || (b.o === 1 && (ring.bond[k] > 0 || ring.atom[i] === 3))));
  });

  /** Whether the structure maps onto itself (`hand` -1: onto its mirror image) with each pair of `fixed` placed so. */
  const maps = (fixed: [number, number][], hand: 1 | -1): boolean => {
    const to = new Map<number, number>(), used = new Set<number>();
    const order: number[] = fixed.map(([x]) => x), from = new Map<number, number>(), seen = new Set(order);
    for (let k = 0; k < order.length; k++) for (const n of nb[order[k]]) if (!seen.has(n)) { seen.add(n); from.set(n, order[k]); order.push(n); }
    let steps = 0;
    // (the groups at the two ends of a double bond that stays in place change over together or not at all)
    const turned = (v: number): boolean => {
      if (to.get(v) !== v) return true;
      for (const w of nb[v]) {
        if (to.get(w) !== w || !/^2/.test(key.get(`${v},${w}`)!)) continue;
        const sides = [v, w].map((x) => nb[x].filter((n) => n !== v && n !== w));
        if (sides.flat().some((n) => !to.has(n))) continue;
        // (one end with no group, =CH2 or =O, has nothing to keep)
        if (sides.every((l) => l.length) && sides[0].some((n) => to.get(n) !== n) !== sides[1].some((n) => to.get(n) !== n)) return false;
      }
      return true;
    };
    const handed = (v: number): boolean => {
      if (!turned(v)) return false;
      if (!centre[v] || !to.has(v) || !nb[v].every((n) => to.has(n))) return true;
      const w = to.get(v)!;
      if (w === v) return parity(nb[v], nb[v].map((n) => to.get(n)!)) === hand;
      // (a pseudo-asymmetric center, written r or s, keeps its label in a mirror as well as in a turn, which is what sets
      //  it apart from R and S (Prelog & Helmchen, Angew. Chem. Int. Ed. Engl. 1982, 21, 567): an r center can only go to
      //  another r one, so two groups written r and s are changed over by no symmetry. This is read before the R and S
      //  labels below, which RDKit's older perception puts on the same atoms and which would allow the mirror)
      const pseudo = [v, w].map((x) => (/^[rs]$/.test(at[x].cip ?? '') ? at[x].cip : null));
      if (pseudo.every(Boolean) && pseudo[0] !== pseudo[1]) return false;
      // (a center that goes to another one: R to R, or R to S in the mirror; without labels, as a ring's cis and trans ones, only in a mirror
      // and where two of its groups are alike: an axis would need the two on opposite faces, which isn't known here)
      if (!pseudo.some(Boolean) && at[v].legacy && at[w].legacy) return (at[v].legacy === at[w].legacy) === (hand === 1);
      return hand === -1 && new Set(nb[v].map((n) => cls[n])).size < nb[v].length;
    };
    const place = (k: number): boolean => {
      if (k === order.length) return true;
      if (++steps > STEPS) return false;
      const v = order[k], set = fixed[k]?.[1];
      const places = set !== undefined ? [set] : nb[to.get(from.get(v)!)!];
      for (const w of places.includes(v) ? [v, ...places.filter((x) => x !== v)] : places) {
        if (used.has(w) || cls[w] !== cls[v] || !nb[v].every((n) => !to.has(n) || key.get(`${v},${n}`) === key.get(`${w},${to.get(n)!}`))) continue;
        to.set(v, w); used.add(w);
        if (handed(v) && nb[v].every(handed) && place(k + 1)) return true;
        to.delete(v); used.delete(w);
      }
      return false;
    };
    return place(0);
  };

  return (c) => {
    if (at[c].el !== 'C' || at[c].h !== 2) return false;
    if (nb[c].length === 1) {
      // =CH2: the two groups at the other end change places
      const y = nb[c][0], ends = nb[y].filter((x) => x !== c);
      if (at[y].h === 2) return true;
      return at[y].el === 'C' && ends.length === 2 && ([1, -1] as const).some((hand) => maps([[c, c], [y, y], [ends[0], ends[1]]], hand));
    }
    if (nb[c].length !== 2) return false;
    const [x, y] = nb[c];
    return maps([[c, c], [x, x], [y, y]], -1) || maps([[c, c], [x, y], [y, x]], 1);
  };
}
