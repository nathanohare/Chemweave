// A predicted 1H spectrum for one structure: predicted shifts per atom, couplings from coupling.ts,
// and an exact simulation (spin.ts) of each group of coupled protons. Protons that couple to nothing
// are single lines; larger coupled groups are split into clusters that fit the quality setting's
// size limit, with the couplings between clusters kept to first order.

import { partnerCount, predictCouplings, protonGroups, type JGraph, type ProtonGroup } from './coupling';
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

export interface PredictedSpectrum {
  sf: number;
  /** All lines, Hz from 0 ppm. */
  lines: LineList;
  groups: ProtonGroup[];
}

/** Lines for a first-order multiplet: each partner set splits by binomial weights. */
function firstOrder(shiftHz: number, partners: [number, number][], n: number, width: number): { hz: number[]; int: number[]; w: number[] } {
  let hz = [shiftHz], int = [n];
  for (const [j, k] of partners) {
    const nh: number[] = [], ni: number[] = [];
    const binom = [1];
    for (let a = 0; a < k; a++) binom.push((binom[a] * (k - a)) / (a + 1));
    const tot = 2 ** k;
    hz.forEach((f, i) => binom.forEach((b, m) => { nh.push(f + (m - k / 2) * j); ni.push((int[i] * b) / tot); }));
    hz = nh; int = ni;
  }
  return { hz, int, w: hz.map(() => width) };
}

/** Per-proton couplings on one atom that differ by more than this (Hz) make its protons separate spins. */
const SPLIT = 0.5;
/** Geminal coupling of an sp3 CH2 whose protons are told apart by their 3-D couplings, when coupling.ts gives none. */
const GEM_SP3 = -12.5;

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
export function predictSpectrum(g: JGraph, h1: number[], codes: string[], sf = 400, quality: NmrQuality = 'balanced', width = 0.9, pj: ProtonJ[] = [], gap: Record<number, number> = {}): PredictedSpectrum {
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
  // to the CH, as in styrene and the acrylates (the proton cis to the substituent)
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
    const partners: [number, number][] = [];
    for (const c of cs) {
      if (c.a !== rep && c.b !== rep) continue;
      const o = c.a === rep ? c.b : c.a;
      if (o === rep) { partners.push([c.j, 1]); continue; }
      if (!same.has(o)) partners.push([c.j, partnerCount(g, c, o)]);
    }
    push(firstOrder(gr.shift * sf, partners, n, width));
  };
  if (cap <= 1) {
    // fast: each group as its first-order multiplet
    for (const gr of groups) firstOrderGroup(gr);
    return { sf, lines: sorted(HZ, INT, W, sf), groups };
  }
  // Clusters of atoms simulated together. The H on one atom share a shift and couplings, so the
  // simulation treats them as one composite particle; a cluster's size is the dimension of its
  // largest composite state space, prod (nH + 1), held to 2^cap (the same as cap separate spins).
  // Atoms join along their strongest couplings first (|J| / shift difference: how far from first
  // order the pair is); couplings left between clusters are kept as weak couplings (J Iz Iz),
  // which is exact to first order, so every multiplet keeps its splittings, except between
  // protons closer in shift than their J (see the scaling below).
  // A coupling to another cluster's proton, scaled down where their shifts are closer than |J|
  const xJ = (a: number, x: number) => {
    const j = Math.abs(J(a, x));
    if (!j || isF(x)) return j;
    const d = Math.abs(h1[a] - h1[x]) * sf / j;
    return d < 1 ? j * d * d : j;
  };
  const hAtoms = g.atoms.map((_, i) => i).filter((i) => !Number.isNaN(h1[i]) && g.atoms[i].h > 0);
  const jAt = new Map<string, number>();
  for (const c of cs) jAt.set(`${Math.min(c.a, c.b)},${Math.max(c.a, c.b)}`, c.j);
  // per atom pair, the mean of a terminal alkene's cis and trans (each proton's own is in perH)
  for (const [k, e] of alkene) if (e.cis !== undefined && e.trans !== undefined) jAt.set(k, (e.cis + e.trans) / 2);
  const J = (a: number, b: number) => jAt.get(`${Math.min(a, b)},${Math.max(a, b)}`) ?? 0;
  const parent = new Map(hAtoms.map((i) => [i, i] as [number, number]));
  const size = new Map(hAtoms.map((i) => [i, split.has(i) ? 2 ** g.atoms[i].h : g.atoms[i].h + 1] as [number, number]));
  const root = (i: number): number => { let r = i; while (parent.get(r)! !== r) r = parent.get(r)!; parent.set(i, r); return r; };
  const limit = 2 ** cap;
  const pairs = [...jAt.entries()].map(([k, j]) => { const [a, b] = k.split(',').map(Number); return { a, b, j }; })
    .filter((p) => parent.has(p.a) && parent.has(p.b))
    .map((p) => ({ ...p, strength: Math.abs(p.j) / Math.max(1e-9, Math.abs(h1[p.a] - h1[p.b]) * sf) }))
    .sort((x, y) => y.strength - x.strength);
  for (const p of pairs) {
    // shifts more than 50 J apart: first order is within 1% of J, no need to simulate them together
    if (p.strength < WEAK) break;
    const ra = root(p.a), rb = root(p.b);
    if (ra === rb) continue;
    const merged = size.get(ra)! * size.get(rb)!;
    if (merged > limit) continue;
    parent.set(rb, ra); size.set(ra, merged);
  }
  // coupling between two protons: per proton where either atom's protons are told apart
  const pairJ = (p: { atom: number; k: number }, q: { atom: number; k: number }): number => {
    if (p.atom === q.atom) return p.k === q.k || !split.has(p.atom) ? 0 : (jAt.get(`${p.atom},${p.atom}`) ?? GEM_SP3);
    if (split.has(p.atom) || split.has(q.atom)) {
      const [x, y] = p.atom < q.atom ? [p, q] : [q, p];
      const v = perH.get(`${x.atom}.${x.k},${y.atom}.${y.k}`);
      if (v !== undefined) return v;
    }
    return J(p.atom, q.atom);
  };
  // fluorines coupled to some proton: weakly coupled spins of any cluster they couple to, taken
  // per atom they sit on (the three F of a CF3 together, all or none, so a multiplet never loses
  // one of them)
  const fOn = new Map<number, number[]>();
  g.atoms.forEach((_, i) => {
    if (!isF(i) || !cs.some((c) => c.a === i || c.b === i)) return;
    const on = g.bonds.find((b) => b.u === i || b.v === i);
    const k = on ? (on.u === i ? on.v : on.u) : i;
    fOn.set(k, [...(fOn.get(k) ?? []), i]);
  });
  const fUnits = [...fOn.values()];
  const statesOf = (x: number) => (split.has(x) ? 2 ** g.atoms[x].h : g.atoms[x].h + 1);
  const clusters = new Map<number, number[]>();
  for (const i of hAtoms) { const r = root(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r)!.push(i); }
  for (const atoms of clusters.values()) {
    const inC = new Set(atoms);
    // protons of other clusters coupled to this one join as weakly coupled spins; they multiply the
    // states simulated, so keep the most strongly coupled ones within the quality's budget (the
    // weakest long-range couplings of a crowded cluster are left out)
    let states = atoms.reduce((t, a) => t * statesOf(a), 1);
    const xs: number[] = [], xf: number[] = [];
    // neighbours ranked by their coupling as simulated, so one scaled to nothing takes no budget
    const jTo = (x: number) => Math.max(...atoms.map((a) => xJ(a, x)));
    // a unit's cost: the composite states the simulation uses (k + 1 for k F coupled alike to
    // this cluster, as in a CF3), else 2 per F
    const fCost = (u: number[]) => (u.every((f) => atoms.every((a) => J(a, f) === J(a, u[0]))) ? u.length + 1 : 2 ** u.length);
    const near = [
      ...hAtoms.filter((x) => !inC.has(x)).map((x) => ({ h: x, fs: [] as number[], j: jTo(x), f: statesOf(x) })),
      ...fUnits.map((u) => ({ h: -1, fs: u, j: Math.max(...u.map(jTo)), f: fCost(u) })),
    ].filter((c) => c.j > 0.05).sort((p, q) => q.j - p.j);
    for (const c of near) {
      if (states * c.f > X_BUDGET * limit) continue;
      states *= c.f;
      if (c.h >= 0) xs.push(c.h); else xf.push(...c.fs);
    }
    const spinAtoms: { atom: number; k: number; obs: boolean }[] = [];
    for (const a of atoms) for (let k = 0; k < g.atoms[a].h; k++) spinAtoms.push({ atom: a, k, obs: true });
    for (const x of xs) for (let k = 0; k < g.atoms[x].h; k++) spinAtoms.push({ atom: x, k, obs: false });
    for (const f of xf) spinAtoms.push({ atom: f, k: 0, obs: false });
    if (spinAtoms.length === 1 || !xs.length && !xf.length && atoms.length === 1 && g.atoms[atoms[0]].h === 1) {
      push({ hz: [h1[atoms[0]] * sf], int: [1], w: [width] });
      continue;
    }
    // A proton of another cluster joins as a weakly coupled spin (J Iz Iz), which is right only
    // while its shift is far from this cluster's (|Δν| >> |J|). Between protons at nearly the same
    // shift (the CH2 groups of cyclohexane, a long chain's middle) strong coupling hides the
    // splitting, and a J Iz Iz term would invent one: there the coupling is scaled by (Δν/J)²,
    // falling to 0 at equal shifts. Tuned against the exact simulation (Accurate) of cyclohexane
    // with its shifts set 0-40 Hz apart; |Δν| >= |J| is left as it was.
    const jm = spinAtoms.map((p) => spinAtoms.map((q) => {
      const j = pairJ(p, q);
      if (p.obs === q.obs || isF(p.atom) || isF(q.atom) || !j) return j;
      const x = (Math.abs(shiftOf(p) - shiftOf(q)) * sf) / Math.abs(j);
      return x < 1 ? j * x * x : j;
    }));
    try {
      // a fluorine's shift is not used (weak coupling); 0 lets equivalent F (CF3) be one composite spin
      push(transitions({ shifts: spinAtoms.map((p) => (isF(p.atom) ? 0 : shiftOf(p))), j: jm, nuclei: spinAtoms.map((p) => (p.obs ? '1H' : 'X')), widths: width }, sf));
    } catch {
      // too many neighbouring spins to simulate exactly: this cluster's protons to first order
      for (const a of atoms) { const gr = groups.find((x) => x.atoms.includes(a)); if (gr) firstOrderGroup(gr, g.atoms[a].h); }
    }
  }
  return { sf, lines: sorted(HZ, INT, W, sf), groups };
}

function sorted(hz: number[], int: number[], w: number[], sf: number): LineList {
  return mergeLines(hz, int, w, hz.map((_, i) => i), sf);
}

/** The spectrum on an axis from hi to lo ppm (n points). */
export function sampleSpectrum(s: PredictedSpectrum, hi: number, lo: number, n: number): { ppm: Float64Array; y: Float64Array } {
  const ppm = Float64Array.from({ length: n }, (_, i) => hi - ((hi - lo) * i) / (n - 1));
  return { ppm, y: lorentzian(s.lines, ppm.map((p) => p * s.sf)) };
}

/** How far a group's multiplet reaches either side of its shift, ppm. */
export function multipletHalfWidth(gr: ProtonGroup, sf: number): number {
  return (gr.j.reduce((t, j) => t + j, 0) / 2 + 2) / sf;
}
