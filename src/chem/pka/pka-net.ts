// The pKa network's runner (Analysis: pKa). It reads the network file public/pka/pka-net-clean.dat
// (weights in float16, magic "PKAN"; public/pka/NOTICE.md says what it was trained on) and predicts,
// for each acidic hydrogen and each basic atom of a drawn molecule, its pKa in water with an 80%
// range. Each heavy atom is described by features that don't depend on the order the atoms are
// numbered in or on which Kekulé structure is drawn (resonance-averaged bond orders and a Hückel
// calculation on the conjugated system); a graph network then gives each site a class-specific
// linear free-energy relation. No outside libraries.

import { half } from '../half-float';
import { ours, said } from '../../error-text';
import { rdkitJsonToHeavyGraph } from '../charge/charge-net';

/** The network file, served from public/pka/. */
export const PKA_MODEL_FILE = 'pka-net-clean.dat';

export type DrawnIonState =
  | 'neutral'
  | 'deprotonated_conjugate_base'
  | 'protonated_conjugate_acid'
  | 'zwitterion_tautomer_corrected';

export interface PkaPredictOptions {
  /** Include weakly acidic/basic sites outside the primary water window (default: false). */
  includeWeak?: boolean;
  /** Canonicalize drawn conjugate anions/cations (e.g. RCOO-, RSO3-, PhO-, RNH3+, R3PH+) to neutral parents while preserving 1,2-dipoles and quaternary betaine N+ (default: true). */
  normalizeDrawnIons?: boolean;
  /** Safety guard if any exotic zwitterion ever exhibits inverted acid/base heads (default: true). */
  fixZwitterions?: boolean;
}

export interface HeavyGraphInput {
  /** Atomic numbers of heavy atoms (Z > 1), length N. */
  z: number[];
  /** Total attached hydrogens (implicit + explicit) on each heavy atom, length N. */
  h: number[];
  /** Drawn formal charge on each heavy atom (including any charge on attached H), length N. */
  q: number[];
  /** Unpaired radical electrons on each heavy atom (0 or 1), length N. */
  rad?: number[];
  /** Heavy-to-heavy bond endpoints [u, v], length M. */
  edges: [number, number][];
  /** Drawn bond orders (1, 2, 3), length M (Kekulé form for aromatic rings). */
  bo: number[];
}

export interface PkaSitePrediction {
  /** Heavy-atom index in input graph (0..N-1). */
  atomIdx: number;
  /** 'acid' = deprotonation pKa (A-H -> A- + H+); 'base' = conjugate-acid pKaH (B-H+ -> B + H+). */
  kind: 'acid' | 'base';
  /** Human-readable student-accurate functional-group class name. */
  groupName: string;
  /** Ensemble mean microscopic pKa (or pKaH for bases). */
  pka: number;
  /** Ensemble standard deviation across seeds (pKa units). */
  pkaSd: number;
  /** Teaching range lower bound: pka - (c0 + c1 * pkaSd). */
  rangeLow: number;
  /** Teaching range upper bound: pka + (c0 + c1 * pkaSd). */
  rangeHigh: number;
  /** Distilled AIMNet2+ALPB(water) site deprotonation/protonation energy (kcal/mol). */
  deltaEKcal: number;
  /** Annotation describing any automatic drawn-ion or zwitterion UX normalization applied. */
  drawnState?: DrawnIonState;
  /** True if this site's macroscopic pKa/pKaH was swapped by the zwitterion fallback guard. */
  zwitterionCorrected?: boolean;
}

export interface PkaMoleculePrediction {
  /** Candidate acidic (sorted most acidic first) and basic (sorted most basic first) sites. */
  sites: PkaSitePrediction[];
  /** Macroscopic first acidic pKa = -log10(sum 10^-pka_acid), or null if no acidic H exists. */
  pkaAcid: number | null;
  /** Macroscopic first basic pKaH = +log10(sum 10^+pka_base), or null if no basic lone pair exists. */
  pkaBase: number | null;
  /** Indices of standalone spectator counterions (e.g. Na+, K+, Li+, Cl-, Br-) skipped from scoring. */
  spectatorIons?: number[];
  /** Indices of heavy atoms belonging to unsupported covalent/organometallic fragments skipped cleanly. */
  unsupportedAtoms?: number[];
  /** Per-atom raw predictions across all N heavy atoms (for diagnostics & parity checks). */
  atoms: {
    pkaAcid: number;
    pkaAcidSd: number;
    pkaBase: number;
    pkaBaseSd: number;
    eAcidAimKcal: number;
    eBaseAimKcal: number;
    isAcidCand: boolean;
    isBaseCand: boolean;
    acidClass: number;
    baseClass: number;
  }[];
}

export interface ChemweavePkaSite {
  /** Original RDKit atom index (as `PkaSite` in src/chem/pka.ts). */
  atom: number;
  kind: 'acid' | 'base';
  pka: number;
  group: string;
}

export interface PkaRdkitPrediction extends PkaMoleculePrediction {
  /** Drop-in `PkaSite[]` as src/chem/pka.ts gives them, with original RDKit atom indices. */
  chemweaveSites: ChemweavePkaSite[];
}

export const N_ACID_CLASSES = 18;
export const N_BASE_CLASSES = 11;
export const PKA_ATOM_DIM = 82;
export const PKA_EDGE_DIM = 10;

export const ACID_CLASSES = [
  'halogen oxyacid',              // 0
  'sulfonic/sulfuric acid',       // 1
  'nitric/nitrous oxyacid',       // 2
  'phosphoric/phosphonic acid',   // 3
  'boronic acid',                 // 4
  'carboxylic acid',              // 5
  'phenol/enol OH',               // 6
  'hydroxamic/oxime OH',          // 7
  'alcohol/water OH',             // 8
  'thiol/thiophenol SH',          // 9
  'sulfonamide/imide/amide NH',   // 10
  'azole/aromatic NH',            // 11
  'hydrohalic acid (HX)',         // 12
  'oxonium/cationic acid',        // 13
  'other activated NH/PH',        // 14
  'sp C-H (alkyne/HCN)',          // 15
  'activated C-H',                // 16
  'unactivated C-H / weak X-H',   // 17
] as const;

export const BASE_CLASSES = [
  'guanidine/amidine N',          // 0
  'tertiary amine',               // 1
  'secondary amine',              // 2
  'primary amine',                // 3
  'aniline/arylamine N',          // 4
  'hydrazine/hydroxylamine N',    // 5
  'pyridine/aza-arene N',         // 6
  'azole N',                      // 7
  'imine/sp2 N',                  // 8
  'phosphine P',                  // 9
  'N-oxide/weak oxygen base',     // 10
] as const;

// duplicate-ok: the trained network's own reader, kept as it was exported and checked against the PyTorch model
const ELEMENTS = ['C', 'N', 'O', 'F', 'P', 'S', 'Cl', 'Br', 'I', 'B', 'Si', 'Se'] as const;
const Z_TO_EL: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 9: 'F', 15: 'P', 16: 'S', 17: 'Cl', 35: 'Br', 53: 'I', 5: 'B', 14: 'Si', 34: 'Se' };
const VALENCE_E: Record<number, number> = { 1: 1, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 14: 4, 15: 5, 16: 6, 17: 7, 34: 6, 35: 7, 53: 7 };
const EN_PAULING: Record<number, number> = { 1: 2.20, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 14: 1.90, 15: 2.19, 16: 2.58, 17: 3.16, 34: 2.55, 35: 2.96, 53: 2.66 };

// duplicate-ok: the trained network's own reader, kept as it was exported and checked against the PyTorch model
const VC_ORDER = ['C', 'B', 'N1', 'N2', 'O1', 'O2', 'F', 'Si', 'P1', 'P2', 'S1', 'S2', 'Cl'] as const;
const VC_H = [0.0, -0.45, 0.51, 1.37, 0.97, 2.09, 2.71, 0.0, 0.19, 0.75, 0.46, 1.11, 1.48];
const VC_K: number[][] = [
  [1.00],
  [0.73, 0.87],
  [1.02, 0.66, 1.09],
  [0.89, 0.53, 0.99, 0.98],
  [1.06, 0.60, 1.14, 1.13, 1.26],
  [0.66, 0.35, 0.80, 0.89, 1.02, 0.95],
  [0.52, 0.26, 0.65, 0.77, 0.92, 0.94, 1.04],
  [0.75, 0.57, 0.72, 0.43, 0.65, 0.24, 0.17, 0.64],
  [0.77, 0.53, 0.78, 0.55, 0.75, 0.31, 0.21, 0.62, 0.63],
  [0.76, 0.54, 0.81, 0.64, 0.82, 0.39, 0.22, 0.52, 0.58, 0.63],
  [0.81, 0.51, 0.83, 0.68, 0.84, 0.43, 0.28, 0.61, 0.65, 0.65, 0.68],
  [0.69, 0.44, 0.78, 0.73, 0.85, 0.54, 0.32, 0.40, 0.48, 0.60, 0.58, 0.63],
  [0.62, 0.41, 0.77, 0.80, 0.88, 0.70, 0.51, 0.34, 0.35, 0.55, 0.52, 0.59, 0.68],
];

// duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
function piType(z: number, coreE: number): string | null {
  const two = coreE >= 1.5;
  switch (z) {
    case 5: return 'B';
    case 6: return 'C';
    case 7: return two ? 'N2' : 'N1';
    case 8: return two ? 'O2' : 'O1';
    case 9: return 'F';
    case 14: return 'Si';
    case 15: case 33: return two ? 'P2' : 'P1';
    case 16: case 34: return two ? 'S2' : 'S1';
    case 17: return 'Cl';
    case 35: case 53: return 'Br';
    default: return null;
  }
}

const hOf = (pt: string): number => (pt === 'Br' ? 1.50 : VC_H[(VC_ORDER as readonly string[]).indexOf(pt)]);
// duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
const kOf = (pt1: string, pt2: string): number => {
  if (pt1 === 'Br' || pt2 === 'Br') return 0.30;
  const i = (VC_ORDER as readonly string[]).indexOf(pt1), j = (VC_ORDER as readonly string[]).indexOf(pt2);
  return VC_K[Math.max(i, j)][Math.min(i, j)];
};

// duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
const cmpNumArr = (a: readonly number[], b: readonly number[]): number => {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};

/**
 * Exact mirror of Python `canonicalize_heavy_graph`:
 * Computes a 100% permutation- & Kekulé-invariant canonical vertex and edge ordering for a connected graph.
 */
export function canonicalizeHeavyGraph(g: HeavyGraphInput): {
  canGraph: HeavyGraphInput;
  perm: number[];
  invPerm: number[];
  edgeMap: { u: number; v: number; bo: number; oldBi: number }[];
} {
  const n = g.z.length;
  const rad = g.rad ?? new Array<number>(n).fill(0);
  if (n === 0) {
    return { canGraph: { z: [], h: [], q: [], rad: [], edges: [], bo: [] }, perm: [], invPerm: [], edgeMap: [] };
  }
  if (n === 1) {
    return {
      canGraph: { z: [...g.z], h: [...g.h], q: [...g.q], rad: [...rad], edges: [], bo: [] },
      perm: [0],
      invPerm: [0],
      edgeMap: [],
    };
  }

  const adjU: number[][] = Array.from({ length: n }, () => []);
  const drawnPi = new Array<number>(n).fill(0);
  g.edges.forEach(([u, v], bi) => {
    adjU[u].push(v);
    adjU[v].push(u);
    const p = Math.max(0, Math.round(g.bo[bi] - 1));
    drawnPi[u] += p;
    drawnPi[v] += p;
  });

  const deg = adjU.map((x) => x.length);
  const localQ = g.q.map((qv, i) =>
    drawnPi[i] === 0 && adjU[i].every((v) => drawnPi[v] === 0) ? Math.trunc(qv) : 0
  );

  // All-pairs shortest-path distance profile flattened to numeric array for exact tuple comparison
  const initTuples: number[][] = [];
  for (let s = 0; s < n; s++) {
    const dist = new Int32Array(n).fill(-1);
    dist[s] = 0;
    const qBfs = [s];
    for (let head = 0; head < qBfs.length; head++) {
      const u = qBfs[head];
      const du1 = dist[u] + 1;
      for (const v of adjU[u]) {
        if (dist[v] < 0) {
          dist[v] = du1;
          qBfs.push(v);
        }
      }
    }
    const prof: [number, number, number, number][] = [];
    for (let v = 0; v < n; v++) {
      prof.push([dist[v] >= 0 ? dist[v] : 9999, g.z[v], g.h[v], deg[v]]);
    }
    prof.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    const flat = [g.z[s], g.h[s], deg[s], rad[s], localQ[s]];
    for (const p of prof) flat.push(p[0], p[1], p[2], p[3]);
    initTuples.push(flat);
  }

  const rankTuples = (tuples: number[][]): { ranks: number[]; nUnique: number } => {
    const idxs = Array.from({ length: tuples.length }, (_, i) => i).sort((a, b) => cmpNumArr(tuples[a], tuples[b]));
    const ranks = new Array<number>(tuples.length);
    let r = 0;
    ranks[idxs[0]] = 0;
    for (let k = 1; k < idxs.length; k++) {
      if (cmpNumArr(tuples[idxs[k]], tuples[idxs[k - 1]]) !== 0) r++;
      ranks[idxs[k]] = r;
    }
    return { ranks, nUnique: r + 1 };
  };

  const wlRefine = (cIn: number[]): { cols: number[]; nCls: number } => {
    let c = [...cIn];
    let nCls = new Set(c).size;
    for (let iter = 0; iter < n; iter++) {
      const sigs: number[][] = [];
      for (let u = 0; u < n; u++) {
        const nbCols = adjU[u].map((v) => c[v]).sort((a, b) => a - b);
        sigs.push([c[u], ...nbCols]);
      }
      const { ranks, nUnique } = rankTuples(sigs);
      let same = true;
      for (let u = 0; u < n; u++) if (ranks[u] !== c[u]) { same = false; break; }
      c = ranks;
      nCls = nUnique;
      if (same) break;
    }
    return { cols: c, nCls };
  };

  let { cols, nCls } = wlRefine(rankTuples(initTuples).ranks);

  const individualize = (cIn: number[], chosen: number) => {
    const tc = cIn[chosen];
    const seeded = cIn.map((cu, u) => cu * 2 + (u === chosen ? 0 : cu === tc ? 1 : 0));
    return wlRefine(seeded);
  };

  const pickSmallestCell = (cIn: number[]): number[] => {
    const byC = new Map<number, number[]>();
    cIn.forEach((cu, u) => {
      const arr = byC.get(cu);
      if (arr) arr.push(u);
      else byC.set(cu, [u]);
    });
    let bestLen = Infinity, bestCu = Infinity, bestMs: number[] = [];
    for (const [cu, ms] of byC.entries()) {
      if (ms.length > 1 && (ms.length < bestLen || (ms.length === bestLen && cu < bestCu))) {
        bestLen = ms.length; bestCu = cu; bestMs = ms;
      }
    }
    return bestMs;
  };

  const greedyComplete = (cIn: number[], kIn: number): number[] => {
    let c = cIn, k = kIn;
    while (k < n) {
      const cell = pickSmallestCell(c);
      const nxt = individualize(c, cell[0]);
      c = nxt.cols; k = nxt.nCls;
    }
    return c;
  };

  const certOfDiscrete = (cDisc: number[]): number[] => {
    const perm = new Array<number>(n);
    cDisc.forEach((newI, oldI) => { perm[newI] = oldI; });
    const cert: number[] = [];
    for (const o of perm) cert.push(g.z[o], g.h[o], deg[o], rad[o], localQ[o]);
    const ePairs: [number, number][] = g.edges.map(([u, v]) =>
      cDisc[u] < cDisc[v] ? [cDisc[u], cDisc[v]] : [cDisc[v], cDisc[u]]
    );
    ePairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [eu, ev] of ePairs) cert.push(eu, ev);
    return cert;
  };

  while (nCls < n) {
    const cell = pickSmallestCell(cols);
    let bestCert: number[] | null = null;
    let bestNext: { cols: number[]; nCls: number } | null = null;
    for (const cand of cell) {
      const nxt = individualize(cols, cand);
      const cFull = nxt.nCls === n ? nxt.cols : greedyComplete(nxt.cols, nxt.nCls);
      const cert = certOfDiscrete(cFull);
      if (bestCert === null || cmpNumArr(cert, bestCert) < 0) {
        bestCert = cert;
        bestNext = nxt;
      }
    }
    cols = bestNext!.cols;
    nCls = bestNext!.nCls;
  }

  const invPerm = [...cols];
  const perm = new Array<number>(n);
  invPerm.forEach((newI, oldI) => { perm[newI] = oldI; });

  const edgeMap = g.edges.map(([u, v], oldBi) => {
    const nu = invPerm[u], nv = invPerm[v];
    return nu <= nv
      ? { u: nu, v: nv, bo: g.bo[oldBi], oldBi }
      : { u: nv, v: nu, bo: g.bo[oldBi], oldBi };
  });
  edgeMap.sort((a, b) => a.u - b.u || a.v - b.v);

  const canGraph: HeavyGraphInput = {
    z: perm.map((o) => g.z[o]),
    h: perm.map((o) => g.h[o]),
    q: perm.map((o) => g.q[o]),
    rad: perm.map((o) => rad[o]),
    edges: edgeMap.map((e) => [e.u, e.v]),
    bo: edgeMap.map((e) => e.bo),
  };
  return { canGraph, perm, invPerm, edgeMap };
}

// duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
function eighSymmetricDesc(A: Float64Array, n: number): { evals: Float64Array; evecs: Float64Array } {
  const M = new Float64Array(A);
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  const maxIter = Math.max(50, 12 * n * n);
  for (let it = 0; it < maxIter; it++) {
    let p = 0, q = 1, maxVal = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const v = Math.abs(M[i * n + j]);
        if (v > maxVal) { maxVal = v; p = i; q = j; }
      }
    }
    if (maxVal < 1e-12) break;
    const app = M[p * n + p], aqq = M[q * n + q], apq = M[p * n + q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.hypot(1, tau)) : -1 / (-tau + Math.hypot(1, tau));
    const c = 1 / Math.hypot(1, t), s = t * c;
    M[p * n + p] = app - t * apq;
    M[q * n + q] = aqq + t * apq;
    M[p * n + q] = M[q * n + p] = 0;
    for (let r = 0; r < n; r++) {
      if (r !== p && r !== q) {
        const mrp = M[r * n + p], mrq = M[r * n + q];
        M[r * n + p] = M[p * n + r] = c * mrp - s * mrq;
        M[r * n + q] = M[q * n + r] = s * mrp + c * mrq;
      }
      const vrp = V[r * n + p], vrq = V[r * n + q];
      V[r * n + p] = c * vrp - s * vrq;
      V[r * n + q] = s * vrp + c * vrq;
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => M[b * n + b] - M[a * n + a]);
  const evals = new Float64Array(n);
  const evecs = new Float64Array(n * n);
  for (let col = 0; col < n; col++) {
    const srcCol = order[col];
    evals[col] = M[srcCol * n + srcCol];
    for (let row = 0; row < n; row++) evecs[row * n + col] = V[row * n + srcCol];
  }
  return { evals, evecs };
}

// duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
function smallestRings(nAtoms: number, edges: [number, number][], maxRing = 8): { atomRing: number[]; bondRing: number[] } {
  const adj: [number, number][][] = Array.from({ length: nAtoms }, () => []);
  edges.forEach(([u, v], bi) => { adj[u].push([v, bi]); adj[v].push([u, bi]); });
  const bondRing = new Array<number>(edges.length).fill(0);
  // duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
  edges.forEach(([u, v], bi) => {
    const dist = new Map<number, number>([[v, 0]]);
    const q = [v];
    let found = 0;
    while (q.length && !found) {
      const x = q.shift()!;
      const d = dist.get(x)!;
      if (d + 1 >= maxRing) continue;
      for (const [nxt, b2] of adj[x]) {
        if (b2 === bi || dist.has(nxt)) continue;
        if (nxt === u) { found = d + 2; break; }
        dist.set(nxt, d + 1);
        q.push(nxt);
      }
    }
    bondRing[bi] = found;
  });
  const atomRing = adj.map((nbs) => {
    let best = 0;
    for (const [, bi] of nbs) if (bondRing[bi] > 0 && (!best || bondRing[bi] < best)) best = bondRing[bi];
    return best;
  });
  return { atomRing, bondRing };
}

function solveHuckelState(
  zList: number[],
  edges: [number, number][],
  adj: [number, number][][],
  sigmaDeg: number[],
  room: number[],
  kNb: number[],
  kPi: number[]
) {
  const n = zList.length, m = edges.length;
  const eSite: (number | null)[] = new Array(n).fill(null);
  const coreSite = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const z = zList[i], piBonds = adj[i].reduce((t, [, bi]) => t + kPi[bi], 0);
    const sh = 2 * sigmaDeg[i] + kNb[i] + 2 * piBonds;
    const qi = room[i] - kNb[i] - piBonds;
    if (sh > 8 || z === 1) continue;
    if ((z === 16 || z === 34) && sigmaDeg[i] === 3 && piBonds === 0 && kNb[i] === 2) continue;
    const elI = piBonds >= 1 ? 1 : kNb[i] % 2 === 1 ? 1 : kNb[i] >= 2 ? (sh <= 6 ? 0 : 2) : (sh <= 6 ? 0 : null);
    if (elI !== null && piType(z, elI + qi) !== null) {
      eSite[i] = elI; coreSite[i] = elI + qi;
    }
  }

  const inPi = eSite.map((v, i) => v !== null && (v !== 2 || adj[i].some(([nxt]) => eSite[nxt] !== null && eSite[nxt] !== 2)));
  const visited = new Array<boolean>(n).fill(false);
  const huckelQ = new Array<number>(n).fill(0), huckelHomo = new Array<number>(n).fill(0), huckelLumo = new Array<number>(n).fill(0);
  const huckelBo = new Array<number>(m).fill(0);
  const activePi = new Array<boolean>(n).fill(false);
  let ePiBondTotal = 0;

  for (let start = 0; start < n; start++) {
    if (!inPi[start] || visited[start]) continue;
    const comp: number[] = [], q = [start];
    visited[start] = true;
    while (q.length) {
      const x = q.shift()!;
      comp.push(x);
      for (const [nxt] of adj[x]) if (inPi[nxt] && !visited[nxt]) { visited[nxt] = true; q.push(nxt); }
    }
    if (comp.length < 2 || comp.length > 64) continue;
    for (const a of comp) activePi[a] = true;
    const kLen = comp.length;
    const loc = new Map(comp.map((a, idx) => [a, idx]));
    const pts = comp.map((a) => piType(zList[a], coreSite[a])!);
    const H = new Float64Array(kLen * kLen);
    comp.forEach((_, idxA) => { H[idxA * kLen + idxA] = hOf(pts[idxA]); });
    const compBonds: [number, number, number, number][] = [];
    // duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
    edges.forEach(([u, v], bi) => {
      const iu = loc.get(u), iv = loc.get(v);
      if (iu !== undefined && iv !== undefined) {
        const kv = kOf(pts[iu], pts[iv]);
        H[iu * kLen + iv] = H[iv * kLen + iu] = kv;
        compBonds.push([bi, iu, iv, kv]);
      }
    });

    const { evals, evecs } = eighSymmetricDesc(H, kLen);
    const totE = Math.max(0, Math.min(2 * kLen, Math.round(comp.reduce((t, a) => t + (eSite[a] ?? 0), 0))));
    const occ = new Float64Array(kLen);
    let rem = totE, idxO = 0;
    // bounded: idxO rises by at least one each pass, up to kLen
    while (idxO < kLen && rem > 1e-9) {
      let j = idxO + 1;
      while (j < kLen && Math.abs(evals[j] - evals[idxO]) < 1e-6) j++;
      const deg = j - idxO, take = Math.min(rem, 2 * deg);
      for (let t = idxO; t < j; t++) occ[t] = take / deg;
      rem -= take; idxO = j;
    }

    const occIdx: number[] = [], virIdx: number[] = [];
    for (let i = 0; i < kLen; i++) {
      if (occ[i] > 1e-6) occIdx.push(i);
      if (occ[i] < 2 - 1e-6) virIdx.push(i);
    }
    const homoSet = occIdx.length ? Array.from({ length: kLen }, (_, i) => i).filter((i) => Math.abs(evals[i] - evals[occIdx[occIdx.length - 1]]) < 1e-6) : [];
    const lumoSet = virIdx.length ? Array.from({ length: kLen }, (_, i) => i).filter((i) => Math.abs(evals[i] - evals[virIdx[0]]) < 1e-6) : [];

    // duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
    comp.forEach((a, idxA) => {
      let pop = 0;
      for (let k = 0; k < kLen; k++) pop += occ[k] * evecs[idxA * kLen + k] ** 2;
      huckelQ[a] = coreSite[a] - pop;
      huckelHomo[a] = homoSet.length ? homoSet.reduce((t, k) => t + evecs[idxA * kLen + k] ** 2, 0) / homoSet.length : 0;
      huckelLumo[a] = lumoSet.length ? lumoSet.reduce((t, k) => t + evecs[idxA * kLen + k] ** 2, 0) / lumoSet.length : 0;
    });

    for (const [bi, iu, iv, kv] of compBonds) {
      let pUv = 0;
      for (let k = 0; k < kLen; k++) pUv += occ[k] * evecs[iu * kLen + k] * evecs[iv * kLen + k];
      huckelBo[bi] = pUv;
      ePiBondTotal += 2 * pUv * kv;
    }
  }
  return { huckelQ, huckelHomo, huckelLumo, huckelBo, activePi, ePiBondTotal };
}

function solveHuckelEnsemble(
  zList: number[],
  edges: [number, number][],
  adj: [number, number][][],
  sigmaDeg: number[],
  room: number[],
  contributors: [number[], number[]][]
) {
  const use = contributors.slice(0, 8);
  const k = use.length;
  const n = zList.length, m = edges.length;
  const huckelQ = new Array<number>(n).fill(0), huckelHomo = new Array<number>(n).fill(0), huckelLumo = new Array<number>(n).fill(0);
  const huckelBo = new Array<number>(m).fill(0);
  const activePi = new Array<boolean>(n).fill(false);
  let ePiBondTotal = 0;
  for (const [knb, kpi] of use) {
    const r = solveHuckelState(zList, edges, adj, sigmaDeg, room, knb, kpi);
    for (let i = 0; i < n; i++) {
      huckelQ[i] += r.huckelQ[i] / k;
      huckelHomo[i] += r.huckelHomo[i] / k;
      huckelLumo[i] += r.huckelLumo[i] / k;
      if (r.activePi[i]) activePi[i] = true;
    }
    for (let bi = 0; bi < m; bi++) huckelBo[bi] += r.huckelBo[bi] / k;
    ePiBondTotal += r.ePiBondTotal / k;
  }
  return { huckelQ, huckelHomo, huckelLumo, huckelBo, activePi, ePiBondTotal };
}

function find5And6Rings(n: number, adj: [number, number][][]): { rings5: [number[], number[]][]; rings6: [number[], number[]][] } {
  const rings5: [number[], number[]][] = [], rings6: [number[], number[]][] = [];
  const seen5 = new Set<string>(), seen6 = new Set<string>();
  for (let start = 0; start < n; start++) {
    const stack: [number, number[], number[]][] = [[start, [start], []]];
    while (stack.length) {
      const [curr, apath, bpath] = stack.pop()!;
      const plen = apath.length;
      for (const [nxt, bi] of adj[curr]) {
        if (plen >= 2 && bi === bpath[bpath.length - 1]) continue;
        if (nxt === start && (plen === 5 || plen === 6)) {
          const key = [...apath].sort((a, b) => a - b).join(',');
          if (plen === 5 && !seen5.has(key)) { seen5.add(key); rings5.push([[...apath], [...bpath, bi]]); }
          else if (plen === 6 && !seen6.has(key)) { seen6.add(key); rings6.push([[...apath], [...bpath, bi]]); }
        } else if (nxt > start && plen < 6 && !apath.includes(nxt)) {
          stack.push([nxt, [...apath, nxt], [...bpath, bi]]);
        }
      }
    }
  }
  return { rings5, rings6 };
}

function extractCanonicalPkaFeatures(g: HeavyGraphInput) {
  const n = g.z.length, m = g.edges.length;
  const adj: [number, number][][] = Array.from({ length: n }, () => []);
  g.edges.forEach(([u, v], bi) => { adj[u].push([v, bi]); adj[v].push([u, bi]); });

  const sigmaDeg = g.z.map((_, i) => adj[i].length + g.h[i]);
  const room = g.z.map((z, i) => (VALENCE_E[z] ?? 4) - sigmaDeg[i]);
  const pi = g.bo.map((b) => Math.round(b - 1));
  const nb = g.z.map((_, i) => Math.max(0, room[i] - g.q[i] - adj[i].reduce((t, [, bi]) => t + pi[bi], 0)));

  let changed = true;
  while (changed) {
    changed = false;
    for (let center = 0; center < n; center++) {
      const shC = 2 * sigmaDeg[center] + nb[center] + 2 * adj[center].reduce((t, [, b2]) => t + pi[b2], 0);
      if (shC <= 8) continue;
      const zc = g.z[center];
      const cands: [number, number, number, number][] = [];
      for (const [end, bi] of adj[center]) {
        if (pi[bi] <= 0) continue;
        const ze = g.z[end];
        const shE = 2 * sigmaDeg[end] + nb[end] + 2 * adj[end].reduce((t, [, b2]) => t + pi[b2], 0);
        if (shE <= 8 && (EN_PAULING[ze] ?? 2.5) >= (EN_PAULING[zc] ?? 2.5) - 0.5) {
          cands.push([-(EN_PAULING[ze] ?? 2.5), adj[end].length, end, bi]);
        }
      }
      if (cands.length) {
        cands.sort((a, b) => cmpNumArr(a, b));
        const [, , end, bi] = cands[0];
        pi[bi] -= 1; nb[end] += 2; changed = true; break;
      }
    }
  }

  const chargeAt = (nbS: number[], piS: number[], i: number) => room[i] - nbS[i] - adj[i].reduce((t, [, bi]) => t + piS[bi], 0);
  const shellAt = (nbS: number[], piS: number[], i: number) => 2 * sigmaDeg[i] + nbS[i] + 2 * adj[i].reduce((t, [, bi]) => t + piS[bi], 0);
  const sepOf = (nbS: number[], piS: number[]) => g.z.reduce((t, _, i) => t + Math.abs(chargeAt(nbS, piS, i)), 0);

  const validState = (nbS: number[], piS: number[], maxSep: number | null): boolean => {
    let sTot = 0;
    for (let i = 0; i < n; i++) {
      if (nbS[i] < 0) return false;
      if (shellAt(nbS, piS, i) > (g.z[i] === 1 ? 2 : 8)) return false;
      const qi = Math.abs(chargeAt(nbS, piS, i));
      if (qi > 2) return false;
      sTot += qi;
    }
    if (maxSep !== null && sTot > maxSep) return false;
    return true;
  };

  type Score = [number, number, number, number];
  // duplicate-ok: the pKa network's features must stay exactly as it was trained, whatever the charge network's copy becomes
  const scoreState = (nbS: number[], piS: number[]): Score => {
    let octets = 0, sepPen = 0, enScore = 0;
    const totalPi = piS.reduce((t, x) => t + x, 0);
    for (let i = 0; i < n; i++) {
      const z = g.z[i], sh = shellAt(nbS, piS, i);
      if (sh === (z === 1 ? 2 : 8)) octets += 1;
      else if ((z === 7 || z === 8 || z === 9 || z === 17 || z === 35 || z === 53) && sh < 8) octets -= 2;
      const q = chargeAt(nbS, piS, i);
      sepPen += Math.abs(q);
      let en = EN_PAULING[z] ?? 2.5;
      if ((z === 16 || z === 34) && q < 0) en = 3.44;
      enScore += (-q) * en;
    }
    return [octets, totalPi, -sepPen, Math.round(enScore * 10000) / 10000];
  };

  let maxAllowedSep = sepOf(nb, pi) + 2;
  const MAX_STATES = 512;
  const keyOf = (nbS: number[], piS: number[]) => `${nbS.join(',')}|${piS.join(',')}`;
  const seen = new Map<string, [number[], number[]]>([[keyOf(nb, pi), [[...nb], [...pi]]]]);
  let queue: [number[], number[]][] = [[[...nb], [...pi]]];
  const tryPush = (nNb: number[], nPi: number[], capSep = true) => {
    if (seen.size >= MAX_STATES) return;
    const k = keyOf(nNb, nPi);
    if (!seen.has(k) && validState(nNb, nPi, capSep ? maxAllowedSep : null)) {
      seen.set(k, [nNb, nPi]); queue.push([nNb, nPi]);
    }
  };

  const qKek: [number[], number[]][] = [[[...nb], [...pi]]];
  const seenKek = new Set<string>([keyOf(nb, pi)]);
  while (qKek.length && seen.size < MAX_STATES) {
    const [cNb, cPi] = qKek.shift()!;
    const cSep = sepOf(cNb, cPi);
    for (let bi = 0; bi < m; bi++) {
      if (cPi[bi] !== 1) continue;
      const [u, v] = g.edges[bi];
      const stack: [number, number[], Set<number>, boolean][] = [[v, [bi], new Set([u, v]), false]];
      while (stack.length) {
        const [curr, bpath, vis, wantPi] = stack.pop()!;
        if (bpath.length >= 22) continue;
        for (const [nxt, bNxt] of adj[curr]) {
          if (bNxt === bpath[bpath.length - 1]) continue;
          if ((cPi[bNxt] >= 1) !== wantPi) continue;
          if (nxt === u && !wantPi && bpath.length >= 3 && (bpath.length + 1) % 2 === 0) {
            const ringBonds = [...bpath, bNxt];
            const nNb = [...cNb], nPi = [...cPi];
            ringBonds.forEach((rb, idxRb) => { nPi[rb] += idxRb % 2 === 0 ? -1 : 1; });
            const k = keyOf(nNb, nPi);
            if (!seenKek.has(k) && validState(nNb, nPi, cSep)) {
              seenKek.add(k); qKek.push([nNb, nPi]); tryPush(nNb, nPi, false);
            }
          } else if (!vis.has(nxt)) {
            const nVis = new Set(vis); nVis.add(nxt);
            stack.push([nxt, [...bpath, bNxt], nVis, !wantPi]);
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      if (cNb[i] >= 2) {
        for (const [j, bi1] of adj[i]) {
          for (const [k2, bi2] of adj[j]) {
            if (bi2 !== bi1 && k2 !== i && cPi[bi1] < 2 && cPi[bi2] >= 1) {
              const nNb = [...cNb], nPi = [...cPi];
              nNb[i] -= 2; nPi[bi1] += 1; nPi[bi2] -= 1; nNb[k2] += 2;
              const k = keyOf(nNb, nPi);
              if (!seenKek.has(k) && seen.size < 256 && validState(nNb, nPi, maxAllowedSep)) {
                seenKek.add(k); qKek.push([nNb, nPi]); tryPush(nNb, nPi);
              }
            }
          }
        }
      }
    }
  }

  let minKekSep = Infinity;
  for (const [knb, kpi] of seen.values()) {
    const s = sepOf(knb, kpi);
    if (s < minKekSep) minKekSep = s;
  }
  maxAllowedSep = minKekSep + 2;

  const initStates = [...seen.values()].sort((a, b) => cmpNumArr(b[0], a[0]) || cmpNumArr(b[1], a[1]));
  queue = initStates.map(([knb, kpi]) => [[...knb], [...kpi]]);

  while (queue.length && seen.size < MAX_STATES) {
    const [cNb, cPi] = queue.shift()!;
    for (let i = 0; i < n; i++) {
      if (cNb[i] >= 2) {
        for (const [j, bi] of adj[i]) {
          if (g.z[j] !== 5 && cPi[bi] < 2 && shellAt(cNb, cPi, j) <= 6) {
            const nNb = [...cNb], nPi = [...cPi];
            nNb[i] -= 2; nPi[bi] += 1; tryPush(nNb, nPi);
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      if (cNb[i] >= 2) {
        for (const [j, bi1] of adj[i]) {
          for (const [k2, bi2] of adj[j]) {
            if (bi2 !== bi1 && k2 !== i && cPi[bi1] < 2 && cPi[bi2] >= 1) {
              const nNb = [...cNb], nPi = [...cPi];
              nNb[i] -= 2; nPi[bi1] += 1; nPi[bi2] -= 1; nNb[k2] += 2; tryPush(nNb, nPi);
            }
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      if (cNb[i] % 2 === 1) {
        for (const [j, bi1] of adj[i]) {
          for (const [k2, bi2] of adj[j]) {
            if (bi2 !== bi1 && k2 !== i && cPi[bi1] < 2 && cPi[bi2] >= 1) {
              const nNb = [...cNb], nPi = [...cPi];
              nNb[i] -= 1; nPi[bi1] += 1; nPi[bi2] -= 1; nNb[k2] += 1; tryPush(nNb, nPi);
            }
          }
        }
      }
    }
    for (let bi = 0; bi < m; bi++) {
      if (cPi[bi] >= 1) {
        const [u, v] = g.edges[bi];
        for (const dst of [v, u]) {
          const nNb = [...cNb], nPi = [...cPi];
          nPi[bi] -= 1; nNb[dst] += 2; tryPush(nNb, nPi);
        }
      }
    }
  }

  const cmpScore = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];
  const scored = [...seen.values()].map(([kNb, kPi]) => ({ sc: scoreState(kNb, kPi), kNb, kPi }));
  scored.sort((a, b) => cmpScore(b.sc, a.sc) || cmpNumArr(b.kNb, a.kNb) || cmpNumArr(b.kPi, a.kPi));
  const bestSc = scored[0].sc;

  const kept: { w: number; kNb: number[]; kPi: number[] }[] = [];
  const topContributors: [number[], number[]][] = [];
  for (const { sc, kNb, kPi } of scored) {
    if (cmpScore(sc, bestSc) === 0) topContributors.push([kNb, kPi]);
    if (sc[0] < bestSc[0] - 1) continue;
    if (sc[0] === bestSc[0] && -sc[2] > -bestSc[2] + 2.01) continue;
    const eqBest = cmpScore(sc, bestSc) === 0;
    const w = eqBest ? 3.0 : (sc[0] === bestSc[0] && sc[1] === bestSc[1] ? 1.5 : sc[0] === bestSc[0] ? 0.6 : 0.25);
    kept.push({ w, kNb, kPi });
  }

  const topQ = new Array<number>(n).fill(0);
  for (const [kNb, kPi] of topContributors) {
    for (let i = 0; i < n; i++) topQ[i] += chargeAt(kNb, kPi, i) / topContributors.length;
  }

  const wSum = kept.reduce((t, x) => t + x.w, 0);
  const avgQ = new Array<number>(n).fill(0), minQ = new Array<number>(n).fill(99), maxQ = new Array<number>(n).fill(-99);
  const avgNb = new Array<number>(n).fill(0), avgRad = new Array<number>(n).fill(0), avgPi = new Array<number>(m).fill(0);

  for (const { w, kNb, kPi } of kept) {
    const wn = w / wSum;
    for (let i = 0; i < n; i++) {
      const qi = chargeAt(kNb, kPi, i);
      avgQ[i] += wn * qi;
      if (qi < minQ[i]) minQ[i] = qi;
      if (qi > maxQ[i]) maxQ[i] = qi;
      avgNb[i] += wn * kNb[i];
      avgRad[i] += wn * (kNb[i] % 2);
    }
    for (let bi = 0; bi < m; bi++) avgPi[bi] += wn * kPi[bi];
  }

  const parentHuckel = solveHuckelEnsemble(g.z, g.edges, adj, sigmaDeg, room, topContributors);
  const { huckelQ, huckelHomo, huckelLumo, huckelBo, ePiBondTotal: ePiParent } = parentHuckel;

  const deg = adj.map((x) => x.length);
  const piSum = adj.map((nbs) => nbs.reduce((t, [, bi]) => t + avgPi[bi], 0));

  const { rings5, rings6 } = find5And6Rings(n, adj);
  const isConjRing = (atoms: number[], bonds: number[]) =>
    atoms.every((u) => sigmaDeg[u] <= 3 && (piSum[u] > 0.05 || avgNb[u] >= 1.0)) &&
    bonds.reduce((t, bi) => t + avgPi[bi], 0) >= 1.4;

  const inArom5 = new Array<boolean>(n).fill(false), inArom6 = new Array<boolean>(n).fill(false), inAny5 = new Array<boolean>(n).fill(false);
  const arom5RingsOf: number[][][] = Array.from({ length: n }, () => []);
  const arom6RingsOf: number[][][] = Array.from({ length: n }, () => []);
  const rings5Of: number[][][] = Array.from({ length: n }, () => []);

  for (const [atoms, bonds] of rings5) {
    const conj = isConjRing(atoms, bonds);
    for (const u of atoms) {
      inAny5[u] = true; rings5Of[u].push(atoms);
      if (conj) { inArom5[u] = true; arom5RingsOf[u].push(atoms); }
    }
  }
  for (const [atoms, bonds] of rings6) {
    if (isConjRing(atoms, bonds)) for (const u of atoms) { inArom6[u] = true; arom6RingsOf[u].push(atoms); }
  }
  const inArom = inArom5.map((v, i) => v || inArom6[i]);

  const nOxo = g.z.map((_, c) =>
    adj[c].filter(([b, bi]) => (g.z[b] === 8 || g.z[b] === 16) && deg[b] === 1 && g.h[b] === 0 && (avgPi[bi] >= 0.25 || topQ[b] <= -0.40)).length
  );
  const isCarbonyl = g.z.map((z, i) => z === 6 && !inArom[i] && nOxo[i] === 1);
  const isSulfonyl = g.z.map((z, i) => (z === 16 || z === 34) && nOxo[i] >= 2);
  const isSulfinyl = g.z.map((z, i) => (z === 16 || z === 34) && nOxo[i] === 1);
  const isPhosphoryl = g.z.map((z, i) => z === 15 && nOxo[i] >= 1);
  const isNitro = g.z.map((z, i) => z === 7 && nOxo[i] >= 2);
  const isNitroso = g.z.map((z, i) => z === 7 && nOxo[i] === 1 && deg[i] === 2);
  const isCyanoC = g.z.map((z, i) => z === 6 && deg[i] === 2 && adj[i].some(([b, bi]) => g.z[b] === 7 && deg[b] === 1 && avgPi[bi] >= 1.2));
  const isEwgCenter = g.z.map((z, i) =>
    isCarbonyl[i] || isSulfonyl[i] || isSulfinyl[i] || isPhosphoryl[i] || isNitro[i] || isNitroso[i] || isCyanoC[i] ||
    (z === 6 && !inArom[i] && adj[i].some(([b, bi]) => g.z[b] === 7 && avgPi[bi] >= 0.4)) ||
    (topQ[i] >= 0.45 && (z === 7 || z === 15 || z === 16))
  );
  const isSp3C = g.z.map((z, i) => z === 6 && sigmaDeg[i] === 4 && piSum[i] < 0.05 && Math.abs(topQ[i]) < 0.25);

  const isAmidineC = g.z.map((z, c) => {
    if (z !== 6 || inArom[c] || nOxo[c] !== 0) return false;
    const nNbs = adj[c].filter(([b]) => g.z[b] === 7 && !isNitro[b] && !isNitroso[b]);
    if (nNbs.length < 2 || !nNbs.some(([, bi]) => avgPi[bi] >= 0.20)) return false;
    return adj[c].filter(([, bi]) => avgPi[bi] >= 0.75).length <= 1;
  });

  const acidClass = new Array<number>(n).fill(-1), baseClass = new Array<number>(n).fill(-1);
  const isAcidCand = new Array<boolean>(n).fill(false), isBaseCand = new Array<boolean>(n).fill(false);

  // 1. Acid classification (18 clean classes)
  for (let a = 0; a < n; a++) {
    if (g.h[a] <= 0) continue;
    const za = g.z[a], nbs = adj[a].map(([b]) => b);
    if ((za === 9 || za === 17 || za === 35 || za === 53) && deg[a] === 0 && topQ[a] < 0.45) {
      acidClass[a] = 12; isAcidCand[a] = true; continue;
    }
    if (topQ[a] >= 0.45 && !(za === 8 && deg[a] === 1 && g.z[nbs[0]] === 5)) {
      acidClass[a] = 13; isAcidCand[a] = true; continue;
    }
    if (za === 8) {
      if (deg[a] === 0) acidClass[a] = 8;
      else {
        const c = nbs[0], zc = g.z[c];
        if (zc === 17 || zc === 35 || zc === 53) acidClass[a] = 0;
        else if (zc === 16 || zc === 34) acidClass[a] = 1;
        else if (zc === 7 && (isNitro[c] || isNitroso[c] || nOxo[c] >= 1)) acidClass[a] = 2;
        else if (zc === 15) acidClass[a] = 3;
        else if (zc === 5) acidClass[a] = 4;
        else if (isCarbonyl[c]) acidClass[a] = 5;
        else if (zc === 6 && (inArom[c] || piSum[c] >= 0.20)) acidClass[a] = 6;
        else if (zc === 7) acidClass[a] = 7;
        else acidClass[a] = 8;
      }
      isAcidCand[a] = true; continue;
    }
    if (za === 16 || za === 34) { acidClass[a] = 9; isAcidCand[a] = true; continue; }
    if (za === 7 || za === 15) {
      if (nbs.some((b) => isSulfonyl[b] || isPhosphoryl[b] || isCarbonyl[b])) { acidClass[a] = 10; isAcidCand[a] = true; }
      else if (inArom[a] || (za === 7 && piSum[a] >= 0.10 && nbs.some((b) => inArom[b]))) { acidClass[a] = 11; isAcidCand[a] = true; }
      else if (deg[a] > 0 && nbs.every((b) => isSp3C[b])) { acidClass[a] = 17; isAcidCand[a] = false; }
      else if (deg[a] === 0) { acidClass[a] = 17; isAcidCand[a] = false; }
      else {
        const aromNitroCnt = Array.from({ length: n }, (_, u) => u).filter(
          (u) => (inArom6[u] || inArom5[u]) && adj[u].some(([x]) => isNitro[x] || isSulfonyl[x])
        ).length;
        const hasStrongEwg = nbs.some((b) => isNitro[b] || isCyanoC[b] || isSulfinyl[b] || (inArom[b] && aromNitroCnt >= 2));
        acidClass[a] = za === 15 || hasStrongEwg ? 14 : 17;
        isAcidCand[a] = acidClass[a] === 14;
      }
      continue;
    }
    if (za === 6) {
      if (piSum[a] >= 1.35 && sigmaDeg[a] <= 2) { acidClass[a] = 15; isAcidCand[a] = true; continue; }
      if (!isCarbonyl[a] && nbs.some((b) => isEwgCenter[b])) { acidClass[a] = 16; isAcidCand[a] = true; continue; }
      if (inArom5[a] && arom5RingsOf[a].some((rg) => rg.filter((u) => g.z[u] !== 6).length >= 2 || rg.some((u) => topQ[u] >= 0.35))) {
        acidClass[a] = 16; isAcidCand[a] = true; continue;
      }
      if (inAny5[a] && sigmaDeg[a] === 4 && rings5Of[a].some((rg) => nbs.filter((b) => rg.includes(b) && piSum[b] >= 0.35).length >= 2)) {
        acidClass[a] = 16; isAcidCand[a] = true; continue;
      }
      if (sigmaDeg[a] === 4 && nbs.filter((b) => [9, 17, 35, 53, 16, 34].includes(g.z[b])).length >= 2) {
        acidClass[a] = 16; isAcidCand[a] = true; continue;
      }
      acidClass[a] = 17; isAcidCand[a] = false;
    }
  }

  // 2. Base classification (11 clean classes)
  for (let a = 0; a < n; a++) {
    if (avgNb[a] < 1.0 || topQ[a] > 0.15) continue;
    const za = g.z[a], nbs = adj[a].map(([b]) => b);
    if (za === 7) {
      if (isNitro[a] || isNitroso[a]) continue;
      if (deg[a] === 1 && adj[a].some(([, bi]) => avgPi[bi] >= 1.2)) continue;
      if (adj[a].some(([b, bi]) => g.z[b] === 7 && topQ[b] >= 0.4 && avgPi[bi] >= 0.4)) continue;
      if (nbs.some((b) => isCarbonyl[b] || isSulfonyl[b] || isPhosphoryl[b])) {
        baseClass[a] = 10; isBaseCand[a] = false; continue;
      }
      const amidineCs = nbs.filter((b) => isAmidineC[b]);
      if (amidineCs.length) {
        const c0 = amidineCs[0];
        const hasSp2N = adj[c0].some(([x]) => g.z[x] === 7 && sigmaDeg[x] === 2);
        if (sigmaDeg[a] === 2 || !hasSp2N) { baseClass[a] = 0; isBaseCand[a] = true; }
        else { baseClass[a] = -1; isBaseCand[a] = false; }
        continue;
      }
      if (inArom6[a] && g.h[a] === 0 && deg[a] === 2) {
        const hasRingOxo = arom6RingsOf[a].some((rg) => rg.some((u) => nOxo[u] > 0));
        baseClass[a] = hasRingOxo ? 10 : 6; isBaseCand[a] = !hasRingOxo; continue;
      }
      if (inArom5[a] && g.h[a] === 0 && deg[a] === 2) { baseClass[a] = 7; isBaseCand[a] = true; continue; }
      if (sigmaDeg[a] === 2 && piSum[a] >= 0.25) { baseClass[a] = 8; isBaseCand[a] = true; continue; }
      if (sigmaDeg[a] === 3 && !inArom[a]) {
        if (nbs.some((b) => g.z[b] === 7 || g.z[b] === 8)) {
          if (nbs.some((b) => isNitro[b] || isNitroso[b])) { baseClass[a] = 10; isBaseCand[a] = false; }
          else { baseClass[a] = 5; isBaseCand[a] = true; }
          continue;
        }
        if (nbs.some((b) => inArom[b] || piSum[b] >= 0.20)) { baseClass[a] = 4; isBaseCand[a] = true; continue; }
        baseClass[a] = deg[a] === 3 ? 1 : deg[a] === 2 ? 2 : 3;
        isBaseCand[a] = true; continue;
      }
    } else if (za === 15 && sigmaDeg[a] === 3 && nOxo[a] === 0) {
      baseClass[a] = 9; isBaseCand[a] = true;
    } else if (za === 8) {
      if (deg[a] === 1 && g.h[a] === 0 && topQ[a] <= -0.45) {
        const b = nbs[0];
        if (g.z[b] === 7 && !isNitro[b] && !isNitroso[b]) { baseClass[a] = 10; isBaseCand[a] = true; continue; }
        if ([6, 15, 16, 5].includes(g.z[b]) && topQ[b] < 0.45) { baseClass[a] = 10; isBaseCand[a] = true; continue; }
      }
      if (deg[a] >= 1 && g.h[a] === 0 && nbs.some((b) => isCarbonyl[b] || isSulfinyl[b])) {
        baseClass[a] = 10; isBaseCand[a] = false;
      }
    }
  }

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const acidDePi = new Array<number>(n).fill(0), acidDqPi = new Array<number>(n).fill(0), acidQStay = new Array<number>(n).fill(1);
  const baseDePi = new Array<number>(n).fill(0), baseDqPi = new Array<number>(n).fill(0), baseQStay = new Array<number>(n).fill(1);

  const useTop = topContributors.slice(0, 4);
  for (let a = 0; a < n; a++) {
    if (isAcidCand[a] || (acidClass[a] === 17 && n <= 8)) {
      const sdegC = [...sigmaDeg], roomC = [...room];
      sdegC[a] -= 1; roomC[a] += 1;
      const cStates: [number[], number[]][] = useTop.map(([knb, kpi]) => [
        knb.map((nbI, idx) => nbI + (idx === a ? 2 : 0)),
        kpi,
      ]);
      const hc = solveHuckelEnsemble(g.z, g.edges, adj, sdegC, roomC, cStates);
      acidDePi[a] = clamp(hc.ePiBondTotal - ePiParent, -4, 4);
      acidDqPi[a] = clamp(hc.huckelQ[a] - huckelQ[a], -2, 2);
      acidQStay[a] = hc.activePi[a] ? clamp(-hc.huckelQ[a], 0, 1.5) : 1;
    }
    if (isBaseCand[a] || (baseClass[a] === 10 && n <= 16)) {
      const validBTop = topContributors.filter(([knb]) => knb[a] >= 2).slice(0, 4);
      if (validBTop.length) {
        const sdegC = [...sigmaDeg], roomC = [...room];
        sdegC[a] += 1; roomC[a] -= 1;
        const cStates: [number[], number[]][] = validBTop.map(([knb, kpi]) => [
          knb.map((nbI, idx) => nbI - (idx === a ? 2 : 0)),
          kpi,
        ]);
        const hc = solveHuckelEnsemble(g.z, g.edges, adj, sdegC, roomC, cStates);
        baseDePi[a] = clamp(hc.ePiBondTotal - ePiParent, -4, 4);
        baseDqPi[a] = clamp(hc.huckelQ[a] - huckelQ[a], -2, 2);
        baseQStay[a] = hc.activePi[a] ? clamp(hc.huckelQ[a], 0, 1.5) : 1;
      }
    }
  }

  const { atomRing, bondRing } = smallestRings(n, g.edges);
  const periodOf = (z: number) => (z <= 2 ? 1 : z <= 10 ? 2 : z <= 18 ? 3 : z <= 36 ? 4 : 5);
  const x = new Float32Array(n * PKA_ATOM_DIM);
  for (let i = 0; i < n; i++) {
    const z = g.z[i], off = i * PKA_ATOM_DIM;
    const elIdx = (ELEMENTS as readonly string[]).indexOf(Z_TO_EL[z] ?? '');
    x[off + (elIdx < 0 ? 12 : elIdx)] = 1;
    x[off + 13 + Math.min(deg[i], 5)] = 1;
    x[off + 19 + Math.min(g.h[i], 4)] = 1;
    const r = atomRing[i];
    x[off + 24 + (r >= 3 && r <= 8 ? r - 2 : 0)] = 1;
    x[off + 31 + Math.min(Math.max(deg[i] + g.h[i] - 1, 0), 3)] = 1;
    x[off + 35] = (EN_PAULING[z] ?? 2.5) - 2.5;
    x[off + 36] = (periodOf(z) - 2) / 3;
    x[off + 37] = avgQ[i];
    x[off + 38] = minQ[i];
    x[off + 39] = maxQ[i];
    x[off + 40] = avgNb[i] / 4;
    x[off + 41] = avgRad[i];
    x[off + 42] = piSum[i] / 2;
    x[off + 43] = huckelQ[i];
    x[off + 44] = huckelHomo[i] - huckelLumo[i];

    x[off + 45] = isAcidCand[i] ? 1 : 0;
    x[off + 46] = isBaseCand[i] ? 1 : 0;
    if (acidClass[i] >= 0) x[off + 47 + acidClass[i]] = 1;
    if (baseClass[i] >= 0) x[off + 65 + baseClass[i]] = 1;
    x[off + 76] = acidDePi[i];
    x[off + 77] = acidDqPi[i];
    x[off + 78] = acidQStay[i];
    x[off + 79] = baseDePi[i];
    x[off + 80] = baseDqPi[i];
    x[off + 81] = baseQStay[i];
  }

  const edgeAttr = new Float32Array(m * PKA_EDGE_DIM);
  for (let bi = 0; bi < m; bi++) {
    const off = bi * PKA_EDGE_DIM, br = bondRing[bi], ap = avgPi[bi];
    edgeAttr[off + (br === 0 ? 0 : br === 3 || br === 4 ? 1 : br === 6 ? 3 : 2)] = 1;
    edgeAttr[off + 4] = ap;
    edgeAttr[off + 5] = ap < 0.05 ? 1 : 0;
    edgeAttr[off + 6] = ap >= 0.05 && ap <= 0.95 ? 1 : 0;
    edgeAttr[off + 7] = ap > 0.95 && ap <= 1.5 ? 1 : 0;
    edgeAttr[off + 8] = ap > 1.5 ? 1 : 0;
    edgeAttr[off + 9] = huckelBo[bi];
  }

  return { x, edgeAttr, acidClass, baseClass, isAcidCand, isBaseCand };
}

export function extractPkaFeatures(g: HeavyGraphInput) {
  const n = g.z.length, m = g.edges.length;
  if (n === 0) {
    return {
      x: new Float32Array(0),
      edgeAttr: new Float32Array(0),
      acidClass: [] as number[],
      baseClass: [] as number[],
      isAcidCand: [] as boolean[],
      isBaseCand: [] as boolean[],
    };
  }
  const comps = connectedComponents(n, g.edges);
  const xOut = new Float32Array(n * PKA_ATOM_DIM);
  const efOut = new Float32Array(m * PKA_EDGE_DIM);
  const acOut = new Array<number>(n).fill(-1);
  const bcOut = new Array<number>(n).fill(-1);
  const iacOut = new Array<boolean>(n).fill(false);
  const ibcOut = new Array<boolean>(n).fill(false);

  const compOf = new Int32Array(n), locOf = new Int32Array(n);
  comps.forEach((comp, ci) => comp.forEach((origA, li) => { compOf[origA] = ci; locOf[origA] = li; }));
  const compEdges: [number, number][][] = comps.map(() => []);
  const compBo: number[][] = comps.map(() => []);
  const compOrigBi: number[][] = comps.map(() => []);
  g.edges.forEach(([u, v], bi) => {
    const ci = compOf[u];
    if (ci === compOf[v]) {
      compEdges[ci].push([locOf[u], locOf[v]]);
      compBo[ci].push(g.bo[bi]);
      compOrigBi[ci].push(bi);
    }
  });

  comps.forEach((comp, ci) => {
    const sub: HeavyGraphInput = {
      z: comp.map((a) => g.z[a]),
      h: comp.map((a) => g.h[a]),
      q: comp.map((a) => g.q[a]),
      rad: g.rad ? comp.map((a) => g.rad![a]) : undefined,
      edges: compEdges[ci],
      bo: compBo[ci],
    };
    const { canGraph, invPerm, edgeMap } = canonicalizeHeavyGraph(sub);
    const ft = extractCanonicalPkaFeatures(canGraph);
    comp.forEach((origA, li) => {
      const ca = invPerm[li];
      xOut.set(ft.x.subarray(ca * PKA_ATOM_DIM, (ca + 1) * PKA_ATOM_DIM), origA * PKA_ATOM_DIM);
      acOut[origA] = ft.acidClass[ca];
      bcOut[origA] = ft.baseClass[ca];
      iacOut[origA] = ft.isAcidCand[ca];
      ibcOut[origA] = ft.isBaseCand[ca];
    });
    edgeMap.forEach((em, canBi) => {
      const origBi = compOrigBi[ci][em.oldBi];
      efOut.set(ft.edgeAttr.subarray(canBi * PKA_EDGE_DIM, (canBi + 1) * PKA_EDGE_DIM), origBi * PKA_EDGE_DIM);
    });
  });

  return { x: xOut, edgeAttr: efOut, acidClass: acOut, baseClass: bcOut, isAcidCand: iacOut, isBaseCand: ibcOut };
}

interface TensorInfo { name: string; shape: number[]; offset: number }
interface Header {
  version: number;
  atom_dim: number;
  edge_dim: number;
  track: string;
  qm_distillation: string;
  calib: { c0: number; c1: number };
  models: { seed: number; hidden: number; layers: number; tensors: TensorInfo[] }[];
}
interface Dense { w: Float32Array; b: Float32Array | null; out: number; inp: number }
interface PkaModelWeights {
  hidden: number;
  inp: Dense;
  msg: Dense[];
  edge: Dense[];
  self: Dense[];
  agg: Dense[];
  o1: Dense;
  o2: Dense;
  lferAcid: Dense;
  lferBase: Dense;
}

const SPECTATOR_METAL_Z = new Set<number>([3, 11, 12, 19, 20, 30, 37, 47, 55, 56]);
const SPECTATOR_HALIDE_Z = new Set<number>([9, 17, 35, 53]);

// duplicate-ok: the trained network's own reader, as exported with it (the charge network's has its own copy)
function connectedComponents(n: number, edges: [number, number][]): number[][] {
  if (n === 0) return [];
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [u, v] of edges) { adj[u].push(v); adj[v].push(u); }
  const seen = new Uint8Array(n);
  const comps: number[][] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const comp: number[] = [s];
    seen[s] = 1;
    for (let head = 0; head < comp.length; head++) {
      const u = comp[head];
      for (const v of adj[u]) {
        if (!seen[v]) { seen[v] = 1; comp.push(v); }
      }
    }
    comps.push(comp);
  }
  return comps;
}

function normalizeDrawnIonsGraph(g: HeavyGraphInput): {
  graph: HeavyGraphInput;
  deprotonated: Set<number>;
  protonated: Set<number>;
} {
  const n = g.z.length;
  const hWork = [...g.h];
  const qWork = [...g.q];
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [u, v] of g.edges) { adj[u].push(v); adj[v].push(u); }

  const directDeprot = new Set<number>();
  const protonated = new Set<number>();

  // Handle nitrate [O-][N+](=O)[O-] (two O- neighbors on one N+, net -1 anion -> protonate one O- to HNO3)
  for (let c = 0; c < n; c++) {
    if (g.z[c] === 7 && qWork[c] === 1) {
      const negOx = adj[c].filter((b) => g.z[b] === 8 && qWork[b] === -1 && adj[b].length === 1);
      if (negOx.length >= 2) {
        const pick = negOx[0];
        qWork[pick] = 0;
        hWork[pick] += 1;
        directDeprot.add(pick);
      }
    }
  }

  for (let a = 0; a < n; a++) {
    const za = g.z[a];
    if (qWork[a] === -1 && (za === 8 || za === 16 || za === 7) && !adj[a].some((b) => qWork[b] > 0)) {
      qWork[a] = 0;
      hWork[a] += 1;
      directDeprot.add(a);
    } else if (qWork[a] === 1 && (za === 7 || za === 15) && hWork[a] > 0 && !adj[a].some((b) => qWork[b] < 0)) {
      qWork[a] = 0;
      hWork[a] -= 1;
      protonated.add(a);
    }
  }

  const deprotonated = new Set<number>(directDeprot);
  for (const a of directDeprot) {
    if (g.z[a] === 8 && adj[a].length === 1) {
      const c = adj[a][0];
      const zc = g.z[c];
      if ([5, 6, 7, 15, 16, 17, 34, 35, 53].includes(zc)) {
        for (const o2 of adj[c]) {
          if (o2 !== a && g.z[o2] === 8 && adj[o2].length === 1 && g.h[o2] === 0 && qWork[o2] <= 0) {
            deprotonated.add(o2);
          }
        }
      }
    }
  }

  const changed = directDeprot.size > 0 || protonated.size > 0;
  return {
    graph: changed ? { z: g.z, h: hWork, q: qWork, rad: g.rad, edges: g.edges, bo: g.bo } : g,
    deprotonated,
    protonated,
  };
}

function dense(x: Float32Array, n: number, d: Dense): Float32Array {
  const { w, b, inp, out } = d;
  const y = new Float32Array(n * out);
  const inp4 = inp & ~3;
  for (let a = 0; a < n; a++) {
    const xo = a * inp, yo = a * out;
    for (let o = 0; o < out; o++) {
      let s0 = b ? b[o] : 0;
      let s1 = 0, s2 = 0, s3 = 0;
      const wo = o * inp;
      let i = 0;
      for (; i < inp4; i += 4) {
        s0 += w[wo + i] * x[xo + i];
        s1 += w[wo + i + 1] * x[xo + i + 1];
        s2 += w[wo + i + 2] * x[xo + i + 2];
        s3 += w[wo + i + 3] * x[xo + i + 3];
      }
      let s = (s0 + s1) + (s2 + s3);
      for (; i < inp; i++) s += w[wo + i] * x[xo + i];
      y[yo + o] = s;
    }
  }
  return y;
}

const reluInPlace = (x: Float32Array): Float32Array => {
  for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0;
  return x;
};

const softplus = (v: number): number => (v > 20 ? v : v < -20 ? Math.exp(v) : Math.log1p(Math.exp(v)));
const LN10 = Math.LN10;

export class PkaNet {
  private readonly head: Header;
  private readonly models: PkaModelWeights[];
  private readonly nAcidCls: number;
  private readonly nBaseCls: number;

  constructor(buf: ArrayBuffer) {
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'PKAN') throw new Error('Not a Chemweave PkaNet file');
    const dv = new DataView(buf);
    const ver = dv.getUint32(4, true);
    if (ver !== 1) throw said`Unsupported pKa network file version ${ours(String(ver))}`;
    const len = dv.getUint32(8, true);
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, len))) as Header;
    let base = 12 + len;
    base += (8 - (base % 8)) % 8;

    // duplicate-ok: the trained network's own reader, kept as it was exported and checked against the PyTorch model
    this.models = this.head.models.map((m) => {
      const map = new Map(m.tensors.map((t) => [t.name, t]));
      // duplicate-ok: the trained network's own reader (see above)
      const get = (name: string) => {
        const info = map.get(name);
        if (!info) throw said`The pKa network file lacks tensor ${ours(name)}`;
        const count = info.shape.reduce((a, b) => a * b, 1);
        // (a file cut short is said so, not read as zeros)
        if (base + info.offset + 2 * count > buf.byteLength) throw new Error('The pKa network file is incomplete. Download it again.');
        return { a: half(new Uint16Array(buf.slice(base + info.offset, base + info.offset + 2 * count))), shape: info.shape };
      };
      const lin = (prefix: string, bias = true): Dense => {
        const w = get(`${prefix}.weight`);
        return { w: w.a, b: bias ? get(`${prefix}.bias`).a : null, out: w.shape[0], inp: w.shape[1] };
      };
      const ks = Array.from({ length: m.layers }, (_, k) => k);
      return {
        hidden: m.hidden,
        inp: lin('inp'),
        msg: ks.map((k) => lin(`msg.${k}`)),
        edge: ks.map((k) => lin(`edge.${k}`, false)),
        self: ks.map((k) => lin(`self_.${k}`)),
        agg: ks.map((k) => lin(`agg.${k}`, false)),
        o1: lin('o1'),
        o2: lin('o2'),
        lferAcid: lin('lfer_acid', false),
        lferBase: lin('lfer_base', false),
      };
    });
    this.nAcidCls = this.models[0]?.lferAcid.inp ?? N_ACID_CLASSES;
    this.nBaseCls = this.models[0]?.lferBase.inp ?? N_BASE_CLASSES;
  }

  get size(): number { return this.models.length; }
  get track(): string { return this.head.track; }

  private runModel(mw: PkaModelWeights, x: Float32Array, n: number, edges: [number, number][], edgeAttr: Float32Array) {
    const H = mw.hidden, M = edges.length;
    const atomDim = mw.inp.inp;
    const h = reluInPlace(dense(x, n, mw.inp));
    for (let k = 0; k < mw.msg.length; k++) {
      const mh = dense(h, n, mw.msg[k]);
      const eh = M > 0 ? dense(edgeAttr, M, mw.edge[k]) : new Float32Array(0);
      const agg = new Float32Array(n * H);
      for (let bi = 0; bi < M; bi++) {
        const [u, v] = edges[bi];
        const eo = bi * H;
        for (const [s, d] of [[u, v], [v, u]]) {
          const so = s * H, doff = d * H;
          for (let c = 0; c < H; c++) {
            const val = mh[so + c] + eh[eo + c];
            if (val > 0) agg[doff + c] += val;
          }
        }
      }
      const a = dense(h, n, mw.self[k]), b = dense(agg, n, mw.agg[k]);
      for (let i = 0; i < h.length; i++) {
        const val = a[i] + b[i];
        if (val > 0) h[i] += val;
      }
    }
    const raw = dense(reluInPlace(dense(h, n, mw.o1)), n, mw.o2);
    const pkaAcid = new Float64Array(n), pkaBase = new Float64Array(n);
    const eAcidAim = new Float64Array(n), eBaseAim = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const xo = i * atomDim;
      const deAAim = raw[6 * i] * 10;
      const deBAim = raw[6 * i + 2] * 10;
      const resAcid = raw[6 * i + 4];
      const resBase = raw[6 * i + 5];
      eAcidAim[i] = 300 + deAAim;
      eBaseAim[i] = 285 + deBAim;

      let la0 = 0, la1 = 0;
      for (let c = 0; c < this.nAcidCls; c++) {
        const v = x[xo + 47 + c];
        if (v !== 0) {
          la0 += mw.lferAcid.w[c] * v;
          la1 += mw.lferAcid.w[this.nAcidCls + c] * v;
        }
      }
      const slopeA = softplus(la1) + 0.05;
      pkaAcid[i] = la0 + slopeA * deAAim + resAcid;

      let lb0 = 0, lb1 = 0;
      const baseOff = 47 + this.nAcidCls;
      for (let c = 0; c < this.nBaseCls; c++) {
        const v = x[xo + baseOff + c];
        if (v !== 0) {
          lb0 += mw.lferBase.w[c] * v;
          lb1 += mw.lferBase.w[this.nBaseCls + c] * v;
        }
      }
      const slopeB = softplus(lb1) + 0.05;
      pkaBase[i] = lb0 + slopeB * deBAim + resBase;
    }
    return { pkaAcid, pkaBase, eAcidAim, eBaseAim };
  }

  private predictSingleComponent(g: HeavyGraphInput, opts?: PkaPredictOptions): PkaMoleculePrediction {
    const n = g.z.length;
    if (n === 0) return { sites: [], pkaAcid: null, pkaBase: null, atoms: [] };

    const doNorm = opts?.normalizeDrawnIons ?? true;
    const doZwit = opts?.fixZwitterions ?? true;

    // Canonicalize the input graph FIRST so ion normalization, feature extraction, AND all GNN
    // message-passing float32 edge summations execute in 100.000000% identical canonical order!
    const { canGraph: gCan0, invPerm } = canonicalizeHeavyGraph(g);
    const { graph: gWork, deprotonated: depCan, protonated: protCan } = doNorm
      ? normalizeDrawnIonsGraph(gCan0)
      : { graph: gCan0, deprotonated: new Set<number>(), protonated: new Set<number>() };

    // Re-canonicalize after drawn-ion protonation/deprotonation so acetate [O-] vs AcOH OH get
    // the exact same canonical vertex order too!
    const { canGraph: gCan, invPerm: inv2 } = canonicalizeHeavyGraph(gWork);
    const ftCan = extractCanonicalPkaFeatures(gCan);
    const outsCan = this.models.map((mw) => this.runModel(mw, ftCan.x, n, gCan.edges, ftCan.edgeAttr));

    const mean = (vs: number[]) => vs.reduce((a, b) => a + b, 0) / vs.length;
    const sd = (vs: number[]) => {
      if (vs.length < 2) return 0;
      const mu = mean(vs);
      return Math.sqrt(vs.reduce((t, v) => t + (v - mu) ** 2, 0) / (vs.length - 1));
    };
    const { c0, c1 } = this.head.calib;

    const deprotonated = new Set<number>();
    const protonated = new Set<number>();
    for (let origI = 0; origI < n; origI++) {
      const c0Idx = invPerm[origI];
      if (depCan.has(c0Idx)) deprotonated.add(origI);
      if (protCan.has(c0Idx)) protonated.add(origI);
    }

    const atoms = Array.from({ length: n }, (_, origI) => {
      const ci = inv2[invPerm[origI]];
      const pas = outsCan.map((o) => o.pkaAcid[ci]);
      const pbs = outsCan.map((o) => o.pkaBase[ci]);
      const eas = outsCan.map((o) => o.eAcidAim[ci]);
      const ebs = outsCan.map((o) => o.eBaseAim[ci]);
      return {
        pkaAcid: mean(pas),
        pkaAcidSd: sd(pas),
        pkaBase: mean(pbs),
        pkaBaseSd: sd(pbs),
        eAcidAimKcal: mean(eas),
        eBaseAimKcal: mean(ebs),
        isAcidCand: ftCan.isAcidCand[ci],
        isBaseCand: ftCan.isBaseCand[ci],
        acidClass: ftCan.acidClass[ci],
        baseClass: ftCan.baseClass[ci],
      };
    });

    // Safety fallback if any exotic zwitterion ever exhibits inverted strong-acid / strong-base heads
    const zwitCorrected = new Set<number>();
    if (doZwit) {
      const strongAcids: number[] = [];
      const aliphBases: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = atoms[i];
        if (a.isAcidCand && [0, 1, 2, 3, 5].includes(a.acidClass) && a.pkaAcid > 6.2) strongAcids.push(i);
        if (a.isBaseCand && [0, 1, 2, 3, 5].includes(a.baseClass) && a.pkaBase < 6.8) aliphBases.push(i);
      }
      if (strongAcids.length > 0 && aliphBases.length > 0) {
        const minStrongAcidPka = Math.min(...strongAcids.map((i) => atoms[i].pkaAcid));
        const maxAliphBasePka = Math.max(...aliphBases.map((i) => atoms[i].pkaBase));
        if (minStrongAcidPka > maxAliphBasePka + 0.5) {
          strongAcids.sort((a, b) => atoms[b].pkaAcid - atoms[a].pkaAcid);
          aliphBases.sort((a, b) => atoms[a].pkaBase - atoms[b].pkaBase);
          const nPairs = Math.min(strongAcids.length, aliphBases.length);
          for (let k = 0; k < nPairs; k++) {
            const ai = strongAcids[k], bi = aliphBases[k];
            const tmpPka = atoms[ai].pkaAcid, tmpSd = atoms[ai].pkaAcidSd;
            atoms[ai].pkaAcid = atoms[bi].pkaBase;
            atoms[ai].pkaAcidSd = atoms[bi].pkaBaseSd;
            atoms[bi].pkaBase = tmpPka;
            atoms[bi].pkaBaseSd = tmpSd;
            zwitCorrected.add(ai);
            zwitCorrected.add(bi);
          }
        }
      }
    }

    const hasPrimAc = atoms.some((a) => a.isAcidCand);
    const hasPrimBc = atoms.some((a) => a.isBaseCand);
    const useAc = atoms.map((a) => (hasPrimAc ? a.isAcidCand : a.acidClass >= 0));
    const useBc = atoms.map((a) => (hasPrimBc ? a.isBaseCand : a.baseClass >= 0));

    let pkaAcidMacro: number | null = null;
    if (useAc.some(Boolean)) {
      if (zwitCorrected.size > 0) {
        const vals: number[] = [];
        for (let i = 0; i < n; i++) if (useAc[i]) vals.push(-LN10 * Math.max(-30, Math.min(80, atoms[i].pkaAcid)));
        const mx = Math.max(...vals);
        pkaAcidMacro = -(mx + Math.log(Math.max(vals.reduce((t, v) => t + Math.exp(Math.min(50, v - mx)), 0), 1e-12))) / LN10;
      } else {
        const seedMacros = outsCan.map((o) => {
          const vals: number[] = [];
          for (let ci = 0; ci < n; ci++) {
            const isU = hasPrimAc ? ftCan.isAcidCand[ci] : ftCan.acidClass[ci] >= 0;
            if (isU) vals.push(-LN10 * Math.max(-30, Math.min(80, o.pkaAcid[ci])));
          }
          const mx = Math.max(...vals);
          return -(mx + Math.log(Math.max(vals.reduce((t, v) => t + Math.exp(Math.min(50, v - mx)), 0), 1e-12))) / LN10;
        });
        pkaAcidMacro = mean(seedMacros);
      }
    }

    let pkaBaseMacro: number | null = null;
    if (useBc.some(Boolean)) {
      if (zwitCorrected.size > 0) {
        const vals: number[] = [];
        for (let i = 0; i < n; i++) if (useBc[i]) vals.push(LN10 * Math.max(-30, Math.min(80, atoms[i].pkaBase)));
        const mx = Math.max(...vals);
        pkaBaseMacro = (mx + Math.log(Math.max(vals.reduce((t, v) => t + Math.exp(Math.min(50, v - mx)), 0), 1e-12))) / LN10;
      } else {
        const seedMacros = outsCan.map((o) => {
          const vals: number[] = [];
          for (let ci = 0; ci < n; ci++) {
            const isU = hasPrimBc ? ftCan.isBaseCand[ci] : ftCan.baseClass[ci] >= 0;
            if (isU) vals.push(LN10 * Math.max(-30, Math.min(80, o.pkaBase[ci])));
          }
          const mx = Math.max(...vals);
          return (mx + Math.log(Math.max(vals.reduce((t, v) => t + Math.exp(Math.min(50, v - mx)), 0), 1e-12))) / LN10;
        });
        pkaBaseMacro = mean(seedMacros);
      }
    }

    const incWeak = Boolean(opts?.includeWeak);
    const acidSites: PkaSitePrediction[] = [];
    const baseSites: PkaSitePrediction[] = [];

    for (let i = 0; i < n; i++) {
      const a = atoms[i];
      const isZwit = zwitCorrected.has(i);
      const stateOf = (kind: 'acid' | 'base'): DrawnIonState => {
        if (isZwit) return 'zwitterion_tautomer_corrected';
        if (kind === 'acid' && deprotonated.has(i)) return 'deprotonated_conjugate_base';
        if (kind === 'base' && protonated.has(i)) return 'protonated_conjugate_acid';
        return 'neutral';
      };

      if (a.isAcidCand || (incWeak && a.acidClass >= 0)) {
        const isCarbonAcid = a.acidClass === 15 || a.acidClass === 16 || a.acidClass === 17;
        const maxDefaultAcidPka = isCarbonAcid ? 13.8 : 16.3;
        if (incWeak || a.pkaAcid <= maxDefaultAcidPka) {
          const err = c0 + c1 * a.pkaAcidSd;
          const site: PkaSitePrediction = {
            atomIdx: i,
            kind: 'acid',
            groupName: ACID_CLASSES[a.acidClass] ?? 'acid site',
            pka: a.pkaAcid,
            pkaSd: a.pkaAcidSd,
            rangeLow: a.pkaAcid - err,
            rangeHigh: a.pkaAcid + err,
            deltaEKcal: a.eAcidAimKcal,
            drawnState: stateOf('acid'),
          };
          if (isZwit) site.zwitterionCorrected = true;
          acidSites.push(site);
        }
      }
      if (a.isBaseCand || (incWeak && a.baseClass >= 0)) {
        if (incWeak || a.pkaBase >= -2.5) {
          const err = c0 + c1 * a.pkaBaseSd;
          const site: PkaSitePrediction = {
            atomIdx: i,
            kind: 'base',
            groupName: BASE_CLASSES[a.baseClass] ?? 'base site',
            pka: a.pkaBase,
            pkaSd: a.pkaBaseSd,
            rangeLow: a.pkaBase - err,
            rangeHigh: a.pkaBase + err,
            deltaEKcal: a.eBaseAimKcal,
            drawnState: stateOf('base'),
          };
          if (isZwit) site.zwitterionCorrected = true;
          baseSites.push(site);
        }
      }
    }

    acidSites.sort((p, q) => p.pka - q.pka || p.atomIdx - q.atomIdx);
    baseSites.sort((p, q) => q.pka - p.pka || p.atomIdx - q.atomIdx);
    return {
      sites: [...acidSites, ...baseSites],
      pkaAcid: pkaAcidMacro,
      pkaBase: pkaBaseMacro,
      atoms,
    };
  }

  predict(g: HeavyGraphInput, opts?: PkaPredictOptions): PkaMoleculePrediction {
    const n = g.z.length;
    if (n === 0) return { sites: [], pkaAcid: null, pkaBase: null, spectatorIons: [], unsupportedAtoms: [], atoms: [] };

    const isSpectatorAtom = (idx: number) =>
      g.h[idx] === 0 && (
        SPECTATOR_METAL_Z.has(g.z[idx]) ||
        (SPECTATOR_HALIDE_Z.has(g.z[idx]) && g.q[idx] !== 0)
      );

    const comps = connectedComponents(n, g.edges);
    if (comps.length === 1) {
      if (n === 1 && isSpectatorAtom(0)) {
        return {
          sites: [], pkaAcid: null, pkaBase: null,
          spectatorIons: [0], unsupportedAtoms: [],
          atoms: [{
            pkaAcid: NaN, pkaAcidSd: NaN, pkaBase: NaN, pkaBaseSd: NaN,
            eAcidAimKcal: NaN, eBaseAimKcal: NaN,
            isAcidCand: false, isBaseCand: false, acidClass: -1, baseClass: -1,
          }],
        };
      }
      if (g.z.every((z) => Z_TO_EL[z] !== undefined)) {
        const res = this.predictSingleComponent(g, opts);
        return { ...res, spectatorIons: [], unsupportedAtoms: [] };
      }
      return {
        sites: [], pkaAcid: null, pkaBase: null,
        spectatorIons: [],
        unsupportedAtoms: Array.from({ length: n }, (_, i) => i),
        atoms: Array.from({ length: n }, () => ({
          pkaAcid: NaN, pkaAcidSd: NaN, pkaBase: NaN, pkaBaseSd: NaN,
          eAcidAimKcal: NaN, eBaseAimKcal: NaN,
          isAcidCand: false, isBaseCand: false, acidClass: -1, baseClass: -1,
        })),
      };
    }

    const spectatorIons: number[] = [];
    const unsupportedAtoms: number[] = [];
    const atoms = Array.from({ length: n }, () => ({
      pkaAcid: NaN, pkaAcidSd: NaN, pkaBase: NaN, pkaBaseSd: NaN,
      eAcidAimKcal: NaN, eBaseAimKcal: NaN,
      isAcidCand: false, isBaseCand: false, acidClass: -1, baseClass: -1,
    }));

    const compOf = new Int32Array(n);
    const localIdx = new Int32Array(n);
    comps.forEach((comp, ci) => comp.forEach((a, li) => { compOf[a] = ci; localIdx[a] = li; }));
    const compEdges: [number, number][][] = comps.map(() => []);
    const compBo: number[][] = comps.map(() => []);
    g.edges.forEach(([u, v], bi) => {
      const ci = compOf[u];
      if (ci === compOf[v]) {
        compEdges[ci].push([localIdx[u], localIdx[v]]);
        compBo[ci].push(g.bo[bi]);
      }
    });

    const allAcidSites: PkaSitePrediction[] = [];
    const allBaseSites: PkaSitePrediction[] = [];
    const macroAcids: number[] = [];
    const macroBases: number[] = [];

    comps.forEach((comp, ci) => {
      if (comp.length === 1 && isSpectatorAtom(comp[0])) {
        spectatorIons.push(comp[0]);
        return;
      }
      if (!comp.every((a) => Z_TO_EL[g.z[a]] !== undefined)) {
        for (const idx of comp) unsupportedAtoms.push(idx);
        return;
      }
      const sub: HeavyGraphInput = {
        z: comp.map((a) => g.z[a]),
        h: comp.map((a) => g.h[a]),
        q: comp.map((a) => g.q[a]),
        rad: g.rad ? comp.map((a) => g.rad![a]) : undefined,
        edges: compEdges[ci],
        bo: compBo[ci],
      };
      const subRes = this.predictSingleComponent(sub, opts);
      comp.forEach((origIdx, li) => { atoms[origIdx] = subRes.atoms[li]; });
      for (const s of subRes.sites) {
        const remapped = { ...s, atomIdx: comp[s.atomIdx] };
        if (s.kind === 'acid') allAcidSites.push(remapped);
        else allBaseSites.push(remapped);
      }
      if (subRes.pkaAcid !== null) macroAcids.push(subRes.pkaAcid);
      if (subRes.pkaBase !== null) macroBases.push(subRes.pkaBase);
    });

    spectatorIons.sort((a, b) => a - b);
    unsupportedAtoms.sort((a, b) => a - b);
    allAcidSites.sort((p, q) => p.pka - q.pka || p.atomIdx - q.atomIdx);
    allBaseSites.sort((p, q) => q.pka - p.pka || p.atomIdx - q.atomIdx);

    let pkaAcidMacro: number | null = null;
    if (macroAcids.length > 0) {
      const vals = macroAcids.map((v) => -LN10 * Math.max(-30, Math.min(80, v)));
      const mx = Math.max(...vals);
      pkaAcidMacro = -(mx + Math.log(Math.max(vals.reduce((t, v) => t + Math.exp(Math.min(50, v - mx)), 0), 1e-12))) / LN10;
    }
    let pkaBaseMacro: number | null = null;
    if (macroBases.length > 0) {
      const vals = macroBases.map((v) => LN10 * Math.max(-30, Math.min(80, v)));
      const mx = Math.max(...vals);
      pkaBaseMacro = (mx + Math.log(Math.max(vals.reduce((t, v) => t + Math.exp(Math.min(50, v - mx)), 0), 1e-12))) / LN10;
    }

    return {
      sites: [...allAcidSites, ...allBaseSites],
      pkaAcid: pkaAcidMacro,
      pkaBase: pkaBaseMacro,
      spectatorIons,
      unsupportedAtoms,
      atoms,
    };
  }

  predictFromRdkitJson(rdkitJson: string, opts?: PkaPredictOptions): PkaRdkitPrediction {
    // (the drawing read as the charge network reads it: explicit H folded into its heavy atom)
    const { graph, heavyToRdkitAtom: heavyToRdkit } = rdkitJsonToHeavyGraph(rdkitJson);
    if (!graph.z.length) {
      return { sites: [], chemweaveSites: [], pkaAcid: null, pkaBase: null, spectatorIons: [], unsupportedAtoms: [], atoms: [] };
    }
    const res = this.predict(graph, opts);
    const sites = res.sites.map((s) => ({ ...s, atomIdx: heavyToRdkit[s.atomIdx] }));
    const chemweaveSites: ChemweavePkaSite[] = sites.map((s) => ({
      atom: s.atomIdx,
      kind: s.kind,
      pka: s.pka,
      group: s.groupName,
    }));
    return {
      ...res,
      sites,
      chemweaveSites,
      spectatorIons: (res.spectatorIons ?? []).map((i) => heavyToRdkit[i]),
      unsupportedAtoms: (res.unsupportedAtoms ?? []).map((i) => heavyToRdkit[i]),
    };
  }
}
