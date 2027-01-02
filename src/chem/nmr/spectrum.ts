// A predicted 1H spectrum for one structure: predicted shifts per atom, couplings from coupling.ts,
// and an exact simulation (spin.ts) of each group of coupled protons. Protons that couple to nothing
// are single lines; larger coupled groups are split into clusters that fit the quality setting's
// size limit, with the couplings between clusters kept to first order.

import { gemRing3, MULT_OPTS, isVinylCH2, multiplet, partnerCount, predictCouplings, protonGroups, protonPartners, type JGraph, type ProtonGroup } from './coupling';
import { equivalentCH2 } from './topicity';
import { groupKeys, type EnvGraph } from './env';
import { lorentzian, mergeLines, transitions, type LineList } from './spin';
import type { ProtonJ } from './karplus';

export type NmrQuality = 'fast' | 'balanced' | 'accurate';
/** Size of the largest cluster simulated exactly, in spin-1/2 equivalents (2^cap states); fast:
 *  first-order lines only. */
export const CLUSTER_CAP: Record<NmrQuality, number> = { fast: 1, balanced: 8, accurate: 10 };
/** How many times a cluster's own state space its coupled neighbours may multiply it by. */
export const X_BUDGET = 4;

/** |J| / shift difference below which two atoms' protons are left to first order. */
const WEAK = 0.02;
/** |J| / shift difference from which pairs alike by symmetry that cannot all join one cluster
 *  join as many as fit; below it (shifts more than 20 J apart, within about 5% of J of first
 *  order) none of them do, so the copies are simulated alike. */
const TIE_PARTIAL = 0.05;

export interface PredictedSpectrum {
  sf: number;
  /** All lines, Hz from 0 ppm. */
  lines: LineList;
  groups: ProtonGroup[];
}

/** Lines for a first-order multiplet: each partner set splits by binomial weights. Lines that
 *  coincide are merged after each step, so many partners with the same J (a heavy atom drawn with
 *  dozens of F) give k + 1 lines, not 2^k. */
function firstOrder(shiftHz: number, partners: [number, number][], n: number, width: number): { hz: number[]; int: number[]; w: number[] } {
  let hz = [shiftHz], int = [n];
  for (const [j, k] of partners) {
    const at = new Map<number, number>();
    const binom = [1];
    for (let a = 0; a < k; a++) binom.push((binom[a] * (k - a)) / (a + 1));
    const tot = 2 ** k;
    hz.forEach((f, i) => binom.forEach((b, m) => {
      // positions rounded to 1e-6 Hz, so float noise doesn't keep equal lines apart
      const x = Math.round((f + (m - k / 2) * j) * 1e6) / 1e6;
      at.set(x, (at.get(x) ?? 0) + (int[i] * b) / tot);
    }));
    hz = [...at.keys()]; int = [...at.values()];
  }
  return { hz, int, w: hz.map(() => width) };
}

/** Per-proton couplings on one atom that differ by more than this (Hz) make its protons separate spins. */
const SPLIT = 0.5;
/** Geminal coupling of an sp3 CH2 whose protons are told apart by their 3-D couplings or their shifts, when coupling.ts gives none. */
export const GEM_SP3 = -12.5;
/** That of carbon `c`: smaller in a three-membered ring. */
export const gemSp3 = (g: JGraph, c: number): number => gemRing3(g, c) ?? GEM_SP3;

/**
 * A CH2 with a predicted gap: its two protons' couplings are shared, the mean over its two
 * protons (over all four pairs when both atoms are such CH2s), since which proton is which is not
 * known. `perH`: per proton pair "a.ka,b.kb" (a < b), changed in place. The means are taken from
 * the couplings as given, never from ones already shared.
 */
export function shareGapCouplings(perH: Map<string, number>, g: JGraph, gap: Record<number, number>): void {
  const given = new Map(perH);
  const shared = (x: number) => gap[x] !== undefined && g.atoms[x].h === 2;
  for (const [k, v] of given) {
    const [p, q] = k.split(',');
    const [a, ka] = p.split('.').map(Number), [b, kb] = q.split('.').map(Number);
    if (!shared(a) && !shared(b)) continue;
    let t = 0, n = 0;
    for (const x of shared(a) ? [0, 1] : [ka]) {
      for (const y of shared(b) ? [0, 1] : [kb]) {
        const j = given.get(`${a}.${x},${b}.${y}`);
        if (j !== undefined) { t += j; n++; }
      }
    }
    perH.set(k, n ? t / n : v);
  }
}

/**
 * The structure's predicted 1H spectrum at sf MHz. h1: predicted shift per heavy atom (NaN when
 * none). pj: vicinal couplings from 3-D conformers (karplus.ts), which replace the 2-D values for
 * their atom pairs; where the protons of one CH2 couple differently (axial and equatorial, or the
 * two sides of a stereocentre), they are simulated as separate spins. gap: per CH2 atom, the
 * predicted shift difference (ppm) between its two diastereotopic protons (proton3d.ts); they are
 * simulated at h1 ± gap/2 with their couplings shared, since which proton is which is not known.
 */
/** Most hydrogens one atom's protons are simulated with (a hydrogen count from a damaged file or
 *  a typed label is rounded and bounded, so a fractional or huge count is never a RangeError from
 *  `Array(h)` or a 2^h state space). */
const MAX_H = 8;
const boundedH = (h: number): number => Math.min(MAX_H, Math.max(0, Math.round(h) || 0));

export function predictSpectrum(g0: JGraph, h1: number[], codes: string[], sf = 400, quality: NmrQuality = 'balanced', width = 0.9, pj: ProtonJ[] = [], gap: Record<number, number> = {}): PredictedSpectrum {
  const g: JGraph = g0.atoms.every((a) => a.h === boundedH(a.h)) ? g0 : { ...g0, atoms: g0.atoms.map((a) => ({ ...a, h: boundedH(a.h) })) };
  const groups = protonGroups(g, h1, codes);
  // H-F couplings stay in: the F atoms join the simulation as weakly coupled spins (19F is 100%
  // spin 1/2), as they split the multiplets in the table
  let cs = predictCouplings(g);
  const isF = (i: number) => g.atoms[i].el === 'F';
  // 3-D couplings: per proton, and their mean per atom pair in place of the 2-D value
  const perH = new Map<string, number>(), mean = new Map<string, { t: number; n: number }>();
  for (const c of pj) {
    const [a, ka, b, kb] = c.a < c.b ? [c.a, c.ka, c.b, c.kb] : [c.b, c.kb, c.a, c.ka];
    perH.set(`${a}.${ka},${b}.${kb}`, c.j);
    const m = mean.get(`${a},${b}`) ?? { t: 0, n: 0 };
    m.t += c.j; m.n++; mean.set(`${a},${b}`, m);
  }
  if (mean.size) {
    cs = cs.filter((c) => c.a === c.b || !mean.has(`${c.a},${c.b}`));
    for (const [k, m] of mean) { const [a, b] = k.split(',').map(Number); cs.push({ a, b, j: m.t / m.n, kind: 'vic-3d' }); }
  }
  shareGapCouplings(perH, g, gap);
  // atoms whose protons couple differently to some neighbour, or have different predicted shifts
  const split = new Set<number>(Object.keys(gap).map(Number).filter((a) => g.atoms[a]?.h === 2 && gap[a] > 0 && !Number.isNaN(h1[a])));
  // a terminal =CH2: one proton is trans and the other cis to each H across the double bond, so
  // its two protons are separate spins with their own couplings. Proton k of one end is trans to
  // proton k of the other: proton 0, the downfield one when the CH2 has a predicted gap, is trans
  // to the CH, as in styrene and the acrylates (the proton cis to the substituent). The gap
  // predictor gives only the size of the gap, so this is an assumption that fails for some
  // substituents (in vinylsilanes the proton trans to the CH is the upfield one): there the two
  // =CH2 multiplets swap their large couplings, while the CH's multiplet is unchanged
  const alkene = new Map<string, { cis?: number; trans?: number }>();
  for (const c of cs) {
    if (c.kind !== 'cis' && c.kind !== 'trans') continue;
    const e = alkene.get(`${c.a},${c.b}`) ?? {};
    e[c.kind] = c.j;
    alkene.set(`${c.a},${c.b}`, e);
  }
  for (const [k, e] of alkene) {
    if (e.cis === undefined || e.trans === undefined) continue;
    const [a, b] = k.split(',').map(Number);
    for (let ka = 0; ka < g.atoms[a].h; ka++) for (let kb = 0; kb < g.atoms[b].h; kb++) perH.set(`${a}.${ka},${b}.${kb}`, ka === kb ? e.trans : e.cis);
    for (const x of [a, b]) if (g.atoms[x].h === 2 && !Number.isNaN(h1[x])) split.add(x);
  }
  // a terminal =CH2 across from a fluorine (CH2=CHF, CH2=CF–R): each proton its own H–F coupling,
  // proton 0 (trans to the CH, as above) the one cis to the fluorine
  const vinylF = new Map<string, number[]>();
  for (const c of cs) {
    if (c.hk === undefined) continue;
    const [h, f] = isF(c.a) ? [c.b, c.a] : [c.a, c.b];
    perH.set(h < f ? `${h}.${c.hk},${f}.0` : `${f}.0,${h}.${c.hk}`, c.j);
    vinylF.set(`${c.a},${c.b}`, [...(vinylF.get(`${c.a},${c.b}`) ?? []), c.j]);
    if (!Number.isNaN(h1[h])) split.add(h);
  }
  const shiftOf = (p: { atom: number; k: number }) => h1[p.atom] + (split.has(p.atom) && gap[p.atom] ? (p.k === 0 ? 1 : -1) * gap[p.atom] / 2 : 0);
  for (const k of mean.keys()) {
    const [a, b] = k.split(',').map(Number);
    for (const [x, y] of [[a, b], [b, a]]) {
      if (g.atoms[x].h < 2) continue;
      const avg = [...Array(g.atoms[x].h).keys()].map((kx) => {
        let t = 0;
        for (let ky = 0; ky < g.atoms[y].h; ky++) t += perH.get(x < y ? `${x}.${kx},${y}.${ky}` : `${y}.${ky},${x}.${kx}`) ?? NaN;
        return t / g.atoms[y].h;
      });
      if (avg.every(Number.isFinite) && Math.max(...avg) - Math.min(...avg) > SPLIT) split.add(x);
    }
  }
  const HZ: number[] = [], INT: number[] = [], W: number[] = [];
  const push = (l: { hz: ArrayLike<number>; intensity?: ArrayLike<number>; int?: ArrayLike<number>; width?: ArrayLike<number>; w?: ArrayLike<number> }) => {
    const ii = (l.intensity ?? l.int)!, ww = (l.width ?? l.w)!;
    for (let k = 0; k < l.hz.length; k++) { HZ.push(l.hz[k]); INT.push(ii[k]); W.push(ww[k]); }
  };
  const cap = CLUSTER_CAP[quality];
  // a group's first-order multiplet, for n of its protons (all of them by default)
  const firstOrderGroup = (gr: ProtonGroup, n = gr.n) => {
    const rep = gr.atoms[0], same = new Set(gr.atoms);
    // a terminal =CH2: half its protons with the trans coupling, half with the cis one (each
    // proton has only one of them), as the NMR table gives them
    // a CH2 with a predicted gap: its two protons each at its own shift (as the table's two rows),
    // in the fast simulation too; proton 0 the downfield one
    // (the group's mean gap, as the table takes it, so the plot and the rows agree)
    const d = split.has(rep) ? ch2Gap(g, gr.atoms, gap) : 0;
    const apart = d > 0;
    const at = (k: number) => (apart ? gr.shift + (k === 0 ? 1 : -1) * d / 2 : gr.shift) * sf;
    if (isVinylCH2(g, cs, rep, same)) {
      // (proton 0, the downfield one, is the one trans to the CH: see `alkene` above)
      (['trans', 'cis'] as const).forEach((k, i) => push(firstOrder(at(i), protonPartners(g, cs, rep, same, k), n / 2, width)));
      return;
    }
    const partners: [number, number][] = [];
    let self: number | undefined;
    for (const c of cs) {
      if (c.a !== rep && c.b !== rep) continue;
      const o = c.a === rep ? c.b : c.a;
      if (o === rep) { self = c.j; continue; }
      if (!same.has(o)) partners.push([c.j, partnerCount(g, c, o)]);
    }
    // the coupling between an atom's own protons splits only when they are apart in shift: between
    // equivalent protons (ethylene's, a CH2 with no gap) it shows nothing, as the table gives it
    if (apart) {
      // (an sp3 CH2 with no geminal coupling of its own takes the usual one, as Balanced and the
      // table do)
      const gem = self ?? (g.atoms[rep].el === 'C' && !g.bonds.some((b) => (b.u === rep || b.v === rep) && b.o === 2) ? gemSp3(g, rep) : undefined);
      for (const k of [0, 1]) push(firstOrder(at(k), gem === undefined ? partners : [...partners, [gem, 1]], n / 2, width));
      return;
    }
    push(firstOrder(gr.shift * sf, partners, n, width));
  };
  // The groups as the table lists them: a CH2 drawn at two shifts is two groups, one per proton
  // (the downfield one first), each with its own multiplet, so the plot's tips, labels and signal
  // steps have one signal per row
  // (each with lines drawn for it: a group the plot draws nothing for gets no tip or label)
  const shownGroups = (drawn: ProtonGroup[]): ProtonGroup[] => drawn.flatMap((gr): ProtonGroup[] => {
    const rep = gr.atoms[0], same = new Set(gr.atoms);
    // (split as the table splits its row: the same test, ch2Gap)
    const d = split.has(rep) ? ch2Gap(g, gr.atoms, gap) : 0;
    if (!d) return [gr];
    const vinyl = isVinylCH2(g, cs, rep, same);
    const own = (k: 0 | 1): ProtonGroup => {
      const shift = gr.shift + (k === 0 ? 1 : -1) * d / 2, pair = k === 0 ? 'hi' as const : 'lo' as const;
      let ps: [number, number][];
      if (vinyl) ps = protonPartners(g, cs, rep, same, k === 0 ? 'trans' : 'cis');
      else {
        ps = protonPartners(g, cs, rep, same);
        // (an sp3 CH2 with no geminal coupling of its own takes the usual one, as the table does)
        if (!cs.some((c) => c.a === rep && c.b === rep) && g.atoms[rep].el === 'C' && !g.bonds.some((b) => (b.u === rep || b.v === rep) && b.o === 2)) ps.push([gemSp3(g, rep), 1]);
      }
      const m = multiplet(ps, MULT_OPTS.merge, MULT_OPTS.min);
      // (a multiplet stays one, as the table keeps it)
      const mult = !vinyl && gr.mult === 'm' ? 'm' : m.mult;
      return { atoms: gr.atoms, shift, n: gr.n / 2, mult, j: mult === 'm' ? [] : m.j, reach: m.reach, pair };
    };
    return [own(0), own(1)];
  });
  if (cap <= 1) {
    // fast: each group as its first-order multiplet
    const drawn = groups.filter((gr) => !gr.atoms.some(isF));
    for (const gr of drawn) firstOrderGroup(gr);
    return { sf, lines: sorted(HZ, INT, W, sf), groups: shownGroups(drawn) };
  }
  // The resolved CH2 shifts extend the displayed multiplet beyond the coupling width alone.
  for (const gr of groups) {
    let offset = 0;
    for (const atom of gr.atoms) {
      if (!split.has(atom) || !gap[atom]) continue;
      const hi = shiftOf({ atom, k: 0 }), lo = shiftOf({ atom, k: 1 });
      offset = Math.max(offset, Math.abs(hi - gr.shift), Math.abs(lo - gr.shift));
    }
    if (offset) gr.reach = (gr.reach ?? 0) + offset * sf;
  }
  // Clusters of atoms simulated together. The H on one atom share a shift and couplings, so the
  // simulation treats them as one composite particle; a cluster's size is the dimension of its
  // largest composite state space, prod (nH + 1), held to 2^cap (the same as cap separate spins).
  // Atoms join along their strongest couplings first (|J| / shift difference: how far from first
  // order the pair is); couplings left between clusters are kept as weak couplings (J Iz Iz),
  // which is exact to first order, so every multiplet keeps its splittings, except between
  // protons closer in shift than their J (see the scaling below).
  // (a fluorine is never observed, whatever h1 says for it)
  const hAtoms = g.atoms.map((_, i) => i).filter((i) => !Number.isNaN(h1[i]) && g.atoms[i].h > 0 && !isF(i));
  const jAt = new Map<string, number>();
  for (const c of cs) jAt.set(`${Math.min(c.a, c.b)},${Math.max(c.a, c.b)}`, c.j);
  // per atom pair, the mean of a terminal alkene's cis and trans (each proton's own is in perH)
  for (const [k, e] of alkene) if (e.cis !== undefined && e.trans !== undefined) jAt.set(k, (e.cis + e.trans) / 2);
  for (const [k, js] of vinylF) jAt.set(k, js.reduce((t, j) => t + j, 0) / js.length);
  const J = (a: number, b: number) => jAt.get(`${Math.min(a, b)},${Math.max(a, b)}`) ?? 0;
  const parent = new Map(hAtoms.map((i) => [i, i] as [number, number]));
  const size = new Map(hAtoms.map((i) => [i, split.has(i) ? 2 ** g.atoms[i].h : g.atoms[i].h + 1] as [number, number]));
  const root = (i: number): number => { let r = i; while (parent.get(r)! !== r) r = parent.get(r)!; parent.set(i, r); return r; };
  const limit = 2 ** cap;
  // Pairs alike by symmetry (the same two environments: both ends of CF3(CH2)6CF3, the ring bonds
  // of cyclohexane, the three ethyls of NEt3) and equally strong are decided together, so copies
  // alike by symmetry are simulated alike, never one copy in a cluster and another out by the
  // order the bonds were drawn in. Each pair joins only its own two atoms' clusters (the ethyls
  // of NEt3, which do not couple to each other, stay three clusters). The clusters the tie group
  // would make are taken where they fit; where one does not fit and its pairs are strongly
  // coupled, its pairs join as many as fit, as before; else none of its pairs join. Ties between
  // pairs of different environments are taken in the order of their environments, then of their
  // atoms, never in the order of the bonds.
  const env = groupKeys(g as EnvGraph, codes);
  const pairs = [...jAt.entries()].map(([k, j]) => { const [a, b] = k.split(',').map(Number); return { a, b, j }; })
    .filter((p) => parent.has(p.a) && parent.has(p.b))
    .map((p) => ({ ...p, strength: Math.abs(p.j) / Math.max(1e-9, Math.abs(h1[p.a] - h1[p.b]) * sf), kind: [env[p.a], env[p.b]].sort().join('|') }))
    .sort((x, y) => (!sameStrength(x.strength, y.strength) ? y.strength - x.strength : x.kind !== y.kind ? (x.kind < y.kind ? -1 : 1) : x.a - y.a || x.b - y.b));
  for (let i = 0; i < pairs.length;) {
    // shifts more than 50 J apart: first order is within 1% of J, no need to simulate them together
    if (pairs[i].strength < WEAK) break;
    let e = i + 1;
    while (e < pairs.length && pairs[e].kind === pairs[i].kind && sameStrength(pairs[e].strength, pairs[i].strength)) e++;
    // the clusters the group's pairs would make, each pair joining only its own two clusters
    const up = new Map<number, number>();
    const top = (r: number): number => { while (up.has(r)) r = up.get(r)!; return r; };
    for (let k = i; k < e; k++) {
      const ra = top(root(pairs[k].a)), rb = top(root(pairs[k].b));
      if (ra !== rb) up.set(rb, ra);
    }
    const parts = new Map<number, { roots: Set<number>; pairs: number[] }>();
    for (let k = i; k < e; k++) {
      const t = top(root(pairs[k].a));
      const part = parts.get(t) ?? { roots: new Set<number>(), pairs: [] };
      part.roots.add(root(pairs[k].a)); part.roots.add(root(pairs[k].b)); part.pairs.push(k);
      parts.set(t, part);
    }
    for (const part of parts.values()) {
      if (part.roots.size < 2) continue;
      const merged = [...part.roots].reduce((t, r) => t * size.get(r)!, 1);
      if (merged <= limit) {
        const [r0, ...rest] = [...part.roots];
        for (const r of rest) parent.set(r, r0);
        size.set(r0, merged);
      } else if (pairs[i].strength >= TIE_PARTIAL) {
        // (too many to join all, but strongly coupled: as many as fit join, as before, since leaving
        // them all out costs more than treating the copies unalike; Balanced against Accurate on a
        // ring of six CH2 with shifts 0-40 Hz apart, nmr-cluster-checks.test.ts)
        for (const k of part.pairs) {
          const ra = root(pairs[k].a), rb = root(pairs[k].b);
          if (ra === rb || size.get(ra)! * size.get(rb)! > limit) continue;
          parent.set(rb, ra); size.set(ra, size.get(ra)! * size.get(rb)!);
        }
      }
    }
    i = e;
  }
  // coupling between two protons: per proton where either atom's protons are told apart
  const pairJ = (p: { atom: number; k: number }, q: { atom: number; k: number }): number => {
    if (p.atom === q.atom) return p.k === q.k || !split.has(p.atom) ? 0 : (jAt.get(`${p.atom},${p.atom}`) ?? gemSp3(g, p.atom));
    if (split.has(p.atom) || split.has(q.atom)) {
      const [x, y] = p.atom < q.atom ? [p, q] : [q, p];
      const v = perH.get(`${x.atom}.${x.k},${y.atom}.${y.k}`);
      if (v !== undefined) return v;
    }
    return J(p.atom, q.atom);
  };
  type Spin = { atom: number; k: number };
  // A proton of another cluster joins as a weakly coupled spin (J Iz Iz), which is right only
  // while its shift is far from this cluster's (|Δν| >> |J|). Between protons at nearly the same
  // shift (the CH2 groups of cyclohexane, a long chain's middle) strong coupling hides the
  // splitting, and a J Iz Iz term would invent one: there the coupling is scaled by (Δν/J)²,
  // falling to 0 at equal shifts. Tuned against the exact simulation (Accurate) of cyclohexane
  // with its shifts set 0-40 Hz apart; |Δν| >= |J| is left as it was. Per proton, with each
  // proton's own shift (a CH2 with a predicted gap has two).
  const weakJ = (p: Spin, q: Spin) => {
    const j = pairJ(p, q);
    if (isF(p.atom) || isF(q.atom) || !j) return j;
    const x = (Math.abs(shiftOf(p) - shiftOf(q)) * sf) / Math.abs(j);
    return x < 1 ? j * x * x : j;
  };
  const protonsOf = (x: number): Spin[] => [...Array(g.atoms[x].h).keys()].map((k) => ({ atom: x, k }));
  // fluorines coupled to some proton: weakly coupled spins of any cluster they couple to, taken
  // per atom they sit on (the three F of a CF3 together, all or none, so a multiplet never loses
  // one of them)
  // (the coupled F and each F's atom found in one pass over the couplings and the bonds)
  const coupledF = new Set<number>();
  for (const c of cs) for (const x of [c.a, c.b]) if (isF(x)) coupledF.add(x);
  const fAtom = new Map<number, number>();
  for (const b of g.bonds) for (const [f, o] of [[b.u, b.v], [b.v, b.u]]) if (coupledF.has(f) && !fAtom.has(f)) fAtom.set(f, o);
  const fOn = new Map<number, number[]>();
  for (const i of [...coupledF].sort((x, y) => x - y)) {
    const k = fAtom.get(i) ?? i;
    fOn.set(k, [...(fOn.get(k) ?? []), i]);
  }
  const fUnits = [...fOn.values()];
  // what each atom couples to, so a cluster looks only at its own neighbours, not every atom
  const unitOf = new Map<number, number>();
  fUnits.forEach((u, k) => { for (const f of u) unitOf.set(f, k); });
  const hSet = new Set(hAtoms);
  const coupledTo = new Map<number, number[]>();
  for (const k of jAt.keys()) {
    const [a, b] = k.split(',').map(Number);
    if (a === b) continue;
    for (const [x, y] of [[a, b], [b, a]]) coupledTo.set(x, [...(coupledTo.get(x) ?? []), y]);
  }
  const statesOf = (x: number) => (split.has(x) ? 2 ** g.atoms[x].h : g.atoms[x].h + 1);
  const clusters = new Map<number, number[]>();
  for (const i of hAtoms) { const r = root(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r)!.push(i); }
  for (const atoms of clusters.values()) {
    const inC = new Set(atoms);
    // protons of other clusters and fluorines coupled to this one join as weakly coupled spins; they
    // multiply the states simulated, so only the most strongly coupled ones within the quality's
    // budget are simulated with it
    let states = atoms.reduce((t, a) => t * statesOf(a), 1);
    const obs = atoms.flatMap(protonsOf);
    // neighbours ranked by their coupling as simulated, so one scaled to nothing takes no budget
    const jTo = (xs: Spin[]) => Math.max(...xs.map((q) => Math.max(...obs.map((p) => Math.abs(weakJ(p, q))))));
    // a unit's cost: the composite states the simulation uses (k + 1 for k F coupled alike to
    // this cluster, as in a CF3), else 2 per F
    // (per proton: a =CH2 proton's coupling to the F across the bond is its own)
    const fCost = (u: number[]) => (u.every((f) => obs.every((p) => pairJ(p, { atom: f, k: 0 }) === pairJ(p, { atom: u[0], k: 0 }))) ? u.length + 1 : 2 ** u.length);
    const nbH = new Set<number>(), nbF = new Set<number>();
    for (const a of atoms) for (const x of coupledTo.get(a) ?? []) {
      if (unitOf.has(x)) nbF.add(unitOf.get(x)!);
      else if (hSet.has(x) && !inC.has(x)) nbH.add(x);
    }
    const near = [
      ...[...nbH].sort((x, y) => x - y).map((x) => ({ spins: protonsOf(x), f: statesOf(x) })),
      ...[...nbF].sort((x, y) => x - y).map((k) => fUnits[k]).map((u) => ({ spins: u.map((f) => ({ atom: f, k: 0 })), f: fCost(u) })),
    ].map((c) => ({ ...c, j: jTo(c.spins) })).filter((c) => c.j > 0.05)
      // strongest first; among equal couplings the cheapest first, so those alike are side by side
      .sort((p, q) => (Math.abs(q.j - p.j) < 1e-9 ? p.f - q.f : q.j - p.j));
    // Those that fit within the budget join the simulation. Neighbours with the same coupling and
    // cost (the two CF3 of CF3(CH2)5CF3, the F of a ring of CHF) join or stay out together, so the
    // result does not depend on the order of the atoms. A proton left out loses its (weakest)
    // couplings to this cluster's lines; a fluorine left out with a coupling the table shows
    // (MULT_OPTS.min) would lose a large, plain splitting, so then the cluster is drawn to first
    // order instead, with every coupling, as on Fast.
    const xSpins: Spin[] = [];
    let lostF = false;
    for (let i = 0; i < near.length;) {
      let e = i + 1;
      while (e < near.length && Math.abs(near[e].j - near[i].j) < 1e-9 && near[e].f === near[i].f) e++;
      const cost = near[i].f ** (e - i);
      if (states * cost <= X_BUDGET * limit) {
        states *= cost;
        for (let k = i; k < e; k++) xSpins.push(...near[k].spins);
      } else if (near[i].j >= MULT_OPTS.min && near.slice(i, e).some((c) => isF(c.spins[0].atom))) lostF = true;
      i = e;
    }
    if (lostF) {
      // each proton to first order at its own shift (a CH2 with a predicted gap has two) with its
      // own couplings (a terminal =CH2's cis and trans), as the simulation would place them;
      // protons alike (same group, same shift) do not split each other
      const groupOf = (x: number) => groups.findIndex((gr) => gr.atoms.includes(x));
      for (const p of obs) {
        const partners: [number, number][] = [];
        const others = new Set<number>();
        for (const c of cs) if (c.a === p.atom || c.b === p.atom) others.add(c.a === p.atom ? c.b : c.a);
        for (const o of others) {
          if (isF(o)) { partners.push([pairJ(p, { atom: o, k: 0 }), 1]); continue; }
          if (o === p.atom && !split.has(o)) { partners.push([J(o, o), 1]); continue; }
          for (const q of protonsOf(o)) {
            if (o === p.atom && q.k === p.k) continue;
            if (groupOf(o) === groupOf(p.atom) && Math.abs(shiftOf(p) - shiftOf(q)) < 1e-9) continue;
            partners.push([pairJ(p, q), 1]);
          }
        }
        push(firstOrder(shiftOf(p) * sf, partners, 1, width));
      }
      continue;
    }
    const spinAtoms: (Spin & { obs: boolean })[] = [...obs.map((p) => ({ ...p, obs: true })), ...xSpins.map((p) => ({ ...p, obs: false }))];
    if (spinAtoms.length === 1 || !xSpins.length && atoms.length === 1 && g.atoms[atoms[0]].h === 1) {
      push({ hz: [h1[atoms[0]] * sf], int: [1], w: [width] });
      continue;
    }
    const jm = spinAtoms.map((p) => spinAtoms.map((q) => (p.obs === q.obs ? pairJ(p, q) : weakJ(p, q))));
    try {
      // a fluorine's shift is not used (weak coupling); 0 lets equivalent F (CF3) be one composite spin
      push(transitions({ shifts: spinAtoms.map((p) => (isF(p.atom) ? 0 : shiftOf(p))), j: jm, nuclei: spinAtoms.map((p) => (p.obs ? '1H' : 'X')), widths: width }, sf));
    } catch {
      // too many neighbouring spins to simulate exactly: this cluster's protons to first order
      for (const a of atoms) { const gr = groups.find((x) => x.atoms.includes(a)); if (gr) firstOrderGroup(gr, g.atoms[a].h); }
    }
  }
  return { sf, lines: sorted(HZ, INT, W, sf), groups: shownGroups(groups) };
}

/** Two pair strengths equal but for rounding (pairs alike by symmetry). */
function sameStrength(x: number, y: number): boolean {
  return Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y));
}

function sorted(hz: number[], int: number[], w: number[], sf: number): LineList {
  return mergeLines(hz, int, w, hz.map((_, i) => i), sf);
}

/** The spectrum on an axis from hi to lo ppm (n points). */
export function sampleSpectrum(s: PredictedSpectrum, hi: number, lo: number, n: number): { ppm: Float64Array; y: Float64Array } {
  const ppm = Float64Array.from({ length: n }, (_, i) => hi - ((hi - lo) * i) / (n - 1));
  return { ppm, y: lorentzian(s.lines, ppm.map((p) => p * s.sf)) };
}

/** Smallest predicted gap (ppm) between a CH2's two protons that is used (shown as two rows, and
 *  simulated as two shifts). */
export const MIN_GAP = 0.02;

/**
 * The gap, ppm, a CH2's two protons are drawn and listed apart by (0: drawn and listed as one): a
 * carbon with two hydrogens whose atoms all have a predicted gap, their mean at least MIN_GAP.
 * The NMR table's rows (nmr-panel.ts splitRows) and the spectrum's groups both split by it, so
 * the plot's tips, labels and signal steps have one signal per row.
 */
export function ch2Gap(g: { atoms: { el: string; h: number }[] }, atoms: number[], gap: Record<number, number>): number {
  const a = g.atoms[atoms[0]];
  if (!a || a.el !== 'C' || a.h !== 2) return 0;
  const ds = atoms.map((x) => gap[x]);
  if (!ds.every((x) => x !== undefined)) return 0;
  const d = ds.reduce((t, x) => t + x, 0) / ds.length;
  return d >= MIN_GAP ? d : 0;
}

/** The predicted CH2 gaps (ppm by atom) the simulation takes, from the predicted shifts. */
export function predictedGaps(g: JGraph, shifts: { atom: number; h1gap?: number }[], h1: number[]): Record<number, number> {
  const gap: Record<number, number> = {};
  // (the networks give every CH2 a gap, bromoethane's too, whose two protons are equivalent)
  let same: ((c: number) => boolean) | null = null;
  for (const sh of shifts) if (sh.h1gap !== undefined && sh.h1gap >= MIN_GAP && g.atoms[sh.atom].h === 2 && !Number.isNaN(h1[sh.atom]) && !(same ??= equivalentCH2(g))(sh.atom)) gap[sh.atom] = sh.h1gap;
  return gap;
}

/**
 * The gaps of a CH2 whose two hydrogens really are different. A gap read from a model's geometry (the conformer trees of
 * the Accurate setting) is measured on ONE arrangement of the molecule, so it can give a gap where a symmetry of the
 * structure changes the two hydrogens over and they have one shift: those are dropped here, as `predictedGaps` drops the
 * networks' own.
 */
export function diastereotopicGaps(g: JGraph, gaps: Record<number, number>): Record<number, number> {
  const out: Record<number, number> = {};
  let same: ((c: number) => boolean) | null = null;
  for (const [key, d] of Object.entries(gaps)) { const c = Number(key); if (!(same ??= equivalentCH2(g))(c)) out[c] = d; }
  return out;
}

const PARTNERS: Record<string, number> = { d: 1, t: 2, q: 3, p: 4, sext: 5, sept: 6, oct: 7, non: 8 };

/** How far a group's multiplet reaches either side of its shift, ppm: half of each J times its
 *  number of partners (a CF3's quartet reaches 3J / 2), from the group's own reach where it has one
 *  (an 'm' of nine F partners reaches 9J / 2), else from its label, each J once for an 'm'. */
export function multipletHalfWidth(gr: ProtonGroup, sf: number): number {
  if (gr.reach !== undefined) return (gr.reach + 2) / sf;
  const parts = gr.mult === 'm' ? [] : gr.mult.match(/sext|sept|oct|non|[dtqp]/g) ?? [];
  return (gr.j.reduce((t, j, i) => t + Math.abs(j) * (PARTNERS[parts[i]] ?? 1), 0) / 2 + 2) / sf;
}
