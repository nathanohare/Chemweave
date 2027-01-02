// Pure-TypeScript resonance-invariant + Van-Catledge Hückel feature extractor and float16 binary
// GNN runner (`charge-net-compact.dat` default / `charge-net.dat` full) for Chemweave Partial Charges.
// Zero external dependencies; designed for drop-in use in `src/chem/` and verified against Python.

/** Default shipped model binary (5-seed h96-l5, 1.52 MB fp16, virtually tied with full model). */
export const DEFAULT_CHARGE_MODEL_FILE = 'charge-net-compact.dat';
/** Optional full-capacity model binary (5-seed h128-l6, 3.13 MB fp16). */
export const FULL_CHARGE_MODEL_FILE = 'charge-net.dat';
/** Elements supported by ChargeNet v2 (H is folded onto bonded heavy atoms). */
export const SUPPORTED_CHARGE_ELEMENTS = new Set<number>([1, 5, 6, 7, 8, 9, 14, 15, 16, 17, 34, 35, 53]);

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

export interface AtomChargePrediction {
  /** Headline partial charge for skeletal display: condensed C+H on carbon, bare charge on heteroatoms. */
  qDisplay: number;
  /** Ensemble standard deviation across seeds on qDisplay. */
  qDisplaySd: number;
  /** Calibrated expected uncertainty (c0 + c1 * qDisplaySd). */
  errorBar: number;
  /** Total charge of the heavy atom + all its attached hydrogens (sums strictly to Q_total across heavy atoms). */
  qUnit: number;
  /** Bare charge of the heavy atom alone (qUnit - nH * qH). */
  qBare: number;
  /** Mean partial charge of each hydrogen attached to this heavy atom (0 when nH == 0). */
  qH: number;
  /** Ensemble standard deviation on qH. */
  qHSd: number;
  /** Analytical Van-Catledge Hückel π-charge (for the secondary "Resonance π-Charge" view). */
  huckelPiQ: number;
}

export interface ChargeAtomResult extends AtomChargePrediction {
  /** False when this atom belongs to a fragment containing an unsupported element (e.g. RMgBr, PdL4). */
  supported: boolean;
  /** True for standalone counterions (e.g. Na+, K+, Li+, Cl-, Br-) assigned exact formal charge. */
  isSpectatorIon: boolean;
  /** Diagnostic tag when bypassed or analytically assigned. */
  reason?: 'spectator_ion' | 'unsupported_fragment';
}

export interface ChargeMoleculeResult {
  /** Per-atom predictions aligned to input heavy-atom indices 0..N-1. */
  atoms: ChargeAtomResult[];
  /** Indices of standalone spectator counterions assigned their exact formal charge. */
  spectatorIons: number[];
  /** Indices of heavy atoms belonging to unsupported covalent/organometallic fragments. */
  unsupportedAtoms: number[];
}

export const ATOM_DIM = 45;
export const EDGE_DIM = 10;

const SPECTATOR_METAL_Z = new Set<number>([3, 11, 12, 19, 20, 30, 37, 47, 55, 56]);
const SPECTATOR_HALIDE_Z = new Set<number>([9, 17, 35, 53]);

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
    comp.sort((a, b) => a - b);
    comps.push(comp);
  }
  return comps;
}

/**
 * Convert an RDKit CommonChem JSON string (Kekulé bond orders, Chemweave convention) into a
 * heavy-atom graph for ChargeNet, returning the map from heavy index -> original RDKit atom index.
 * Explicit hydrogens (Z === 1) are folded into `h` and any charge on H is added to the parent heavy atom.
 */
export function rdkitJsonToHeavyGraph(rdkitJson: string): { graph: HeavyGraphInput; heavyToRdkitAtom: number[] } {
  const j = JSON.parse(rdkitJson) as {
    defaults?: { atom?: { z?: number; impHs?: number; chg?: number; rad?: number; nRad?: number }; bond?: { bo?: number } };
    molecules: {
      atoms: { z?: number; impHs?: number; chg?: number; rad?: number; nRad?: number }[];
      bonds?: { bo?: number; atoms: [number, number] }[];
    }[];
  };
  const defs = j.defaults ?? {};
  const mol = j.molecules?.[0];
  if (!mol || !mol.atoms) {
    return { graph: { z: [], h: [], q: [], rad: [], edges: [], bo: [] }, heavyToRdkitAtom: [] };
  }
  const nRaw = mol.atoms.length;
  const zRaw = mol.atoms.map((a) => a.z ?? defs.atom?.z ?? 6);
  const hRaw = mol.atoms.map((a) => a.impHs ?? defs.atom?.impHs ?? 0);
  const qRaw = mol.atoms.map((a) => a.chg ?? defs.atom?.chg ?? 0);
  const radRaw = mol.atoms.map((a) => a.nRad ?? a.rad ?? defs.atom?.nRad ?? defs.atom?.rad ?? 0);

  const rawToHeavy = new Int32Array(nRaw).fill(-1);
  const heavyToRdkitAtom: number[] = [];
  for (let i = 0; i < nRaw; i++) {
    if (zRaw[i] !== 1) {
      rawToHeavy[i] = heavyToRdkitAtom.length;
      heavyToRdkitAtom.push(i);
    }
  }

  const z = heavyToRdkitAtom.map((ri) => zRaw[ri]);
  const h = heavyToRdkitAtom.map((ri) => hRaw[ri]);
  const q = heavyToRdkitAtom.map((ri) => qRaw[ri]);
  const rad = heavyToRdkitAtom.map((ri) => radRaw[ri]);
  const edges: [number, number][] = [];
  const bo: number[] = [];

  for (const b of mol.bonds ?? []) {
    const [p, s] = b.atoms;
    const order = b.bo ?? defs.bond?.bo ?? 1;
    if (zRaw[p] === 1 && zRaw[s] !== 1) {
      const hs = rawToHeavy[s];
      h[hs] += 1;
      q[hs] += qRaw[p];
      continue;
    }
    if (zRaw[s] === 1 && zRaw[p] !== 1) {
      const hp = rawToHeavy[p];
      h[hp] += 1;
      q[hp] += qRaw[s];
      continue;
    }
    const hp = rawToHeavy[p], hs = rawToHeavy[s];
    if (hp >= 0 && hs >= 0) {
      edges.push([hp, hs]);
      bo.push(order);
    }
  }

  return { graph: { z, h, q, rad, edges, bo }, heavyToRdkitAtom };
}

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
const kOf = (pt1: string, pt2: string): number => {
  if (pt1 === 'Br' || pt2 === 'Br') return 0.30;
  const i = (VC_ORDER as readonly string[]).indexOf(pt1), j = (VC_ORDER as readonly string[]).indexOf(pt2);
  return VC_K[Math.max(i, j)][Math.min(i, j)];
};

/** Jacobi symmetric eigensolver (returns eigenvalues sorted descending, columns of V as eigenvectors). */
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

function smallestRings(nAtoms: number, edges: [number, number][], maxRing = 8): { atomRing: number[]; bondRing: number[] } {
  const adj: [number, number][][] = Array.from({ length: nAtoms }, () => []);
  edges.forEach(([u, v], bi) => { adj[u].push([v, bi]); adj[v].push([u, bi]); });
  const bondRing = new Array<number>(edges.length).fill(0);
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

export function extractFeatures(g: HeavyGraphInput) {
  const n = g.z.length, m = g.edges.length;
  const adj: [number, number][][] = Array.from({ length: n }, () => []);
  g.edges.forEach(([u, v], bi) => { adj[u].push([v, bi]); adj[v].push([u, bi]); });

  const sigmaDeg = g.z.map((_, i) => adj[i].length + g.h[i]);
  const room = g.z.map((z, i) => (VALENCE_E[z] ?? 4) - sigmaDeg[i]);
  const pi = g.bo.map((b) => Math.round(b - 1));
  const nb = g.z.map((_, i) => {
    const pSum = adj[i].reduce((t, [, bi]) => t + pi[bi], 0);
    return Math.max(0, room[i] - g.q[i] - pSum);
  });

  // Canonicalize hypervalent expanded-octet multiple bonds (S=O, P=C ylide, N(=O)=O, etc.)
  let changed = true;
  while (changed) {
    changed = false;
    for (let bi = 0; bi < m; bi++) {
      if (pi[bi] <= 0) continue;
      const [u, v] = g.edges[bi];
      for (const [center, end] of [[u, v], [v, u]]) {
        const zc = g.z[center], ze = g.z[end];
        const shC = 2 * sigmaDeg[center] + nb[center] + 2 * adj[center].reduce((t, [, b2]) => t + pi[b2], 0);
        const shE = 2 * sigmaDeg[end] + nb[end] + 2 * adj[end].reduce((t, [, b2]) => t + pi[b2], 0);
        if (shC > 8 && shE <= 8 && (EN_PAULING[ze] ?? 2.5) >= (EN_PAULING[zc] ?? 2.5) - 0.5) {
          pi[bi] -= 1; nb[end] += 2; changed = true; break;
        }
      }
      if (changed) break;
    }
  }

  const chargeAt = (nbS: number[], piS: number[], i: number) => room[i] - nbS[i] - adj[i].reduce((t, [, bi]) => t + piS[bi], 0);
  const shellAt = (nbS: number[], piS: number[], i: number) => 2 * sigmaDeg[i] + nbS[i] + 2 * adj[i].reduce((t, [, bi]) => t + piS[bi], 0);
  const validState = (nbS: number[], piS: number[]): boolean => {
    for (let i = 0; i < n; i++) {
      if (nbS[i] < 0) return false;
      if (shellAt(nbS, piS, i) > (g.z[i] === 1 ? 2 : 8)) return false;
      if (Math.abs(chargeAt(nbS, piS, i)) > 2) return false;
    }
    return true;
  };

  type Score = [number, number, number, number];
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

  const keyOf = (nbS: number[], piS: number[]) => `${nbS.join(',')}|${piS.join(',')}`;
  const seen = new Map<string, [number[], number[]]>([[keyOf(nb, pi), [[...nb], [...pi]]]]);
  const queue: [number[], number[]][] = [[[...nb], [...pi]]];
  const tryPush = (nNb: number[], nPi: number[]) => {
    const k = keyOf(nNb, nPi);
    if (!seen.has(k) && validState(nNb, nPi)) { seen.set(k, [nNb, nPi]); queue.push([nNb, nPi]); }
  };

  while (queue.length && seen.size < 256) {
    const [cNb, cPi] = queue.shift()!;
    for (let bi = 0; bi < m; bi++) {
      if (cPi[bi] >= 1) {
        const [u, v] = g.edges[bi];
        for (const dst of [v, u]) {
          const nNb = [...cNb], nPi = [...cPi];
          nPi[bi] -= 1; nNb[dst] += 2; tryPush(nNb, nPi);
        }
      }
    }
    // Move 2: Push a lone pair into an adjacent bond if neighbor has sextet (<8 shell)
    for (let i = 0; i < n; i++) {
      if (cNb[i] >= 2) {
        for (const [j, bi] of adj[i]) {
          if (cPi[bi] < 2 && shellAt(cNb, cPi, j) <= 6) {
            const nNb = [...cNb], nPi = [...cPi];
            nNb[i] -= 2; nPi[bi] += 1; tryPush(nNb, nPi);
          }
        }
      }
    }
    // Move 3: Allylic 2-electron shift: lone pair on i -> bond(i,j) while bond(j,k) -> lone pair on k
    for (let i = 0; i < n; i++) {
      if (cNb[i] >= 2) {
        for (const [j, bi] of adj[i]) {
          for (const [k2, bi2] of adj[j]) {
            if (bi2 !== bi && k2 !== i && cPi[bi] < 2 && cPi[bi2] >= 1) {
              const nNb = [...cNb], nPi = [...cPi];
              nNb[i] -= 2; nPi[bi] += 1; nPi[bi2] -= 1; nNb[k2] += 2; tryPush(nNb, nPi);
            }
          }
        }
      }
    }
    // Move 4: Allylic 1-electron (radical) shift
    for (let i = 0; i < n; i++) {
      if (cNb[i] % 2 === 1) {
        for (const [j, bi] of adj[i]) {
          for (const [k2, bi2] of adj[j]) {
            if (bi2 !== bi && k2 !== i && cPi[bi] < 2 && cPi[bi2] >= 1) {
              const nNb = [...cNb], nPi = [...cPi];
              nNb[i] -= 1; nPi[bi] += 1; nPi[bi2] -= 1; nNb[k2] += 1; tryPush(nNb, nPi);
            }
          }
        }
      }
    }
    // Move 5: Concerted 6-electron / 4n+2 ring Kekulé shift
    for (let bi = 0; bi < m; bi++) {
      if (cPi[bi] !== 1) continue;
      const [u, v] = g.edges[bi];
      const stack: [number, number[], Set<number>, boolean][] = [[v, [bi], new Set([u, v]), false]];
      while (stack.length) {
        const [curr, bpath, vis, wantPi] = stack.pop()!;
        if (bpath.length >= 10) continue;
        for (const [nxt, bNxt] of adj[curr]) {
          if (bNxt === bpath[bpath.length - 1]) continue;
          if ((cPi[bNxt] >= 1) !== wantPi) continue;
          if (nxt === u && !wantPi && bpath.length >= 3 && (bpath.length + 1) % 2 === 0) {
            const ringBonds = [...bpath, bNxt];
            const nNb = [...cNb], nPi = [...cPi];
            ringBonds.forEach((rb, idxRb) => { nPi[rb] += idxRb % 2 === 0 ? -1 : 1; });
            tryPush(nNb, nPi);
          } else if (!vis.has(nxt)) {
            const nVis = new Set(vis); nVis.add(nxt);
            stack.push([nxt, [...bpath, bNxt], nVis, !wantPi]);
          }
        }
      }
    }
  }

  const cmpArr = (a: number[], b: number[]) => {
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  };
  const cmpScore = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];
  const scored = [...seen.values()].map(([kNb, kPi]) => ({ sc: scoreState(kNb, kPi), kNb, kPi }));
  scored.sort((a, b) => cmpScore(b.sc, a.sc) || cmpArr(b.kNb, a.kNb) || cmpArr(b.kPi, a.kPi));
  const bestSc = scored[0].sc;

  const kept: { w: number; kNb: number[]; kPi: number[] }[] = [];
  for (const { sc, kNb, kPi } of scored) {
    if (sc[0] < bestSc[0] - 1) continue;
    if (sc[0] === bestSc[0] && -sc[2] > -bestSc[2] + 2.01) continue;
    const eqBest = cmpScore(sc, bestSc) === 0;
    const w = eqBest ? 3.0 : (sc[0] === bestSc[0] && sc[1] === bestSc[1] ? 1.5 : sc[0] === bestSc[0] ? 0.6 : 0.25);
    kept.push({ w, kNb, kPi });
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

  // Analytical Van-Catledge Hückel features on canonical top contributor
  const topNb = scored[0].kNb, topPi = scored[0].kPi;
  const eSite: (number | null)[] = new Array(n).fill(null);
  const coreSite = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const z = g.z[i], piBonds = adj[i].reduce((t, [, bi]) => t + topPi[bi], 0);
    const sh = 2 * sigmaDeg[i] + topNb[i] + 2 * piBonds;
    const qi = room[i] - topNb[i] - piBonds;
    if (sh > 8 || z === 1) continue;
    if ((z === 16 || z === 34) && sigmaDeg[i] === 3 && piBonds === 0 && topNb[i] === 2) continue;
    const elI = piBonds >= 1 ? 1 : topNb[i] % 2 === 1 ? 1 : topNb[i] >= 2 ? (sh <= 6 ? 0 : 2) : (sh <= 6 ? 0 : null);
    if (elI !== null && piType(z, elI + qi) !== null) {
      eSite[i] = elI; coreSite[i] = elI + qi;
    }
  }

  const inPi = eSite.map((v, i) => v !== null && (v !== 2 || adj[i].some(([nxt]) => eSite[nxt] !== null && eSite[nxt] !== 2)));
  const visited = new Array<boolean>(n).fill(false);
  const huckelQ = new Array<number>(n).fill(0), huckelHomo = new Array<number>(n).fill(0), huckelLumo = new Array<number>(n).fill(0);
  const huckelBo = new Array<number>(m).fill(0);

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
    const kLen = comp.length;
    const loc = new Map(comp.map((a, idx) => [a, idx]));
    const pts = comp.map((a) => piType(g.z[a], coreSite[a])!);
    const H = new Float64Array(kLen * kLen);
    comp.forEach((_, idxA) => { H[idxA * kLen + idxA] = hOf(pts[idxA]); });
    const compBonds: [number, number, number][] = [];
    g.edges.forEach(([u, v], bi) => {
      const iu = loc.get(u), iv = loc.get(v);
      if (iu !== undefined && iv !== undefined) {
        const kv = kOf(pts[iu], pts[iv]);
        H[iu * kLen + iv] = H[iv * kLen + iu] = kv;
        compBonds.push([bi, iu, iv]);
      }
    });

    const { evals, evecs } = eighSymmetricDesc(H, kLen);
    const totE = Math.max(0, Math.min(2 * kLen, Math.round(comp.reduce((t, a) => t + (eSite[a] ?? 0), 0))));
    const occ = new Float64Array(kLen);
    let rem = totE, idxO = 0;
// bounded: idxO grows by at least one each time round, up to kLen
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

    comp.forEach((a, idxA) => {
      let pop = 0;
      for (let k = 0; k < kLen; k++) pop += occ[k] * evecs[idxA * kLen + k] ** 2;
      huckelQ[a] = coreSite[a] - pop;
      huckelHomo[a] = homoSet.length ? homoSet.reduce((t, k) => t + evecs[idxA * kLen + k] ** 2, 0) / homoSet.length : 0;
      huckelLumo[a] = lumoSet.length ? lumoSet.reduce((t, k) => t + evecs[idxA * kLen + k] ** 2, 0) / lumoSet.length : 0;
    });

    for (const [bi, iu, iv] of compBonds) {
      let pUv = 0;
      for (let k = 0; k < kLen; k++) pUv += occ[k] * evecs[iu * kLen + k] * evecs[iv * kLen + k];
      huckelBo[bi] = pUv;
    }
  }

  const { atomRing, bondRing } = smallestRings(n, g.edges);
  const periodOf = (z: number) => (z <= 2 ? 1 : z <= 10 ? 2 : z <= 18 ? 3 : z <= 36 ? 4 : 5);
  const x = new Float32Array(n * ATOM_DIM);
  for (let i = 0; i < n; i++) {
    const z = g.z[i], deg = adj[i].length, off = i * ATOM_DIM;
    const elIdx = (ELEMENTS as readonly string[]).indexOf(Z_TO_EL[z] ?? '');
    x[off + (elIdx < 0 ? 12 : elIdx)] = 1;
    x[off + 13 + Math.min(deg, 5)] = 1;
    x[off + 19 + Math.min(g.h[i], 4)] = 1;
    const r = atomRing[i];
    x[off + 24 + (r >= 3 && r <= 8 ? r - 2 : 0)] = 1;
    x[off + 31 + Math.min(Math.max(deg + g.h[i] - 1, 0), 3)] = 1;
    x[off + 35] = (EN_PAULING[z] ?? 2.5) - 2.5;
    x[off + 36] = (periodOf(z) - 2) / 3;
    x[off + 37] = avgQ[i];
    x[off + 38] = minQ[i];
    x[off + 39] = maxQ[i];
    x[off + 40] = avgNb[i] / 4;
    x[off + 41] = avgRad[i];
    x[off + 42] = adj[i].reduce((t, [, bi]) => t + avgPi[bi], 0) / 2;
    x[off + 43] = huckelQ[i];
    x[off + 44] = huckelHomo[i] - huckelLumo[i];
  }

  const edgeAttr = new Float32Array(m * EDGE_DIM);
  for (let bi = 0; bi < m; bi++) {
    const off = bi * EDGE_DIM, br = bondRing[bi], ap = avgPi[bi];
    edgeAttr[off + (br === 0 ? 0 : br === 3 || br === 4 ? 1 : br === 6 ? 3 : 2)] = 1;
    edgeAttr[off + 4] = ap;
    edgeAttr[off + 5] = ap < 0.05 ? 1 : 0;
    edgeAttr[off + 6] = ap >= 0.05 && ap <= 0.95 ? 1 : 0;
    edgeAttr[off + 7] = ap > 0.95 && ap <= 1.5 ? 1 : 0;
    edgeAttr[off + 8] = ap > 1.5 ? 1 : 0;
    edgeAttr[off + 9] = huckelBo[bi];
  }

  return { x, edgeAttr, huckelQ, totalCharge: g.q.reduce((t, v) => t + v, 0) };
}

interface TensorInfo { name: string; shape: number[]; offset: number }
interface Header {
  version: number;
  atom_dim: number;
  edge_dim: number;
  qm_method: string;
  calib: { c0: number; c1: number };
  models: { seed: number; hidden: number; layers: number; tensors: TensorInfo[] }[];
}
interface Dense { w: Float32Array; b: Float32Array | null; out: number; inp: number }
interface ModelWeights { hidden: number; inp: Dense; msg: Dense[]; edge: Dense[]; self: Dense[]; agg: Dense[]; o1: Dense; o2: Dense }

// duplicate-ok: the trained network's own reader, kept as it was exported and checked against the PyTorch model
function halfToFloat32(u: Uint16Array): Float32Array {
  const out = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) {
    const h = u[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
    out[i] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return out;
}

function dense(x: Float32Array, n: number, d: Dense): Float32Array {
  const y = new Float32Array(n * d.out);
  for (let a = 0; a < n; a++) {
    const xo = a * d.inp, yo = a * d.out;
    for (let o = 0; o < d.out; o++) {
      let s = d.b ? d.b[o] : 0;
      const wo = o * d.inp;
      for (let i = 0; i < d.inp; i++) s += d.w[wo + i] * x[xo + i];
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

export class PartialChargeNet {
  private readonly head: Header;
  private readonly models: ModelWeights[];

  constructor(buf: ArrayBuffer) {
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'CHGN') throw new Error('Not a Chemweave PartialChargeNet file');
    const dv = new DataView(buf);
    const ver = dv.getUint32(4, true);
    if (ver !== 1) throw new Error(`Unsupported PartialChargeNet version "${ver}"`);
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
        if (!info) throw new Error(`Missing tensor "${name}"`);
        const count = info.shape.reduce((a, b) => a * b, 1);
        return { a: halfToFloat32(new Uint16Array(buf.slice(base + info.offset, base + info.offset + 2 * count))), shape: info.shape };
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
      };
    });
  }

  get size(): number { return this.models.length; }
  get method(): string { return this.head.qm_method; }

  private runModel(mw: ModelWeights, x: Float32Array, n: number, edges: [number, number][], edgeAttr: Float32Array, qTotal: number, z: number[], nH: number[]) {
    const H = mw.hidden, M = edges.length;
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
    const qUnitRaw = new Float64Array(n), wUnit = new Float64Array(n), qH = new Float64Array(n);
    let sumQ = 0, sumW = 0;
    for (let i = 0; i < n; i++) {
      qUnitRaw[i] = raw[3 * i];
      wUnit[i] = softplus(raw[3 * i + 1]) + 1e-3;
      qH[i] = raw[3 * i + 2];
      sumQ += qUnitRaw[i];
      sumW += wUnit[i];
    }
    const delta = (qTotal - sumQ) / Math.max(sumW, 1e-6);
    const qUnit = new Float64Array(n), qBare = new Float64Array(n), qDisplay = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      qUnit[i] = qUnitRaw[i] + wUnit[i] * delta;
      qBare[i] = qUnit[i] - nH[i] * qH[i];
      qDisplay[i] = z[i] === 6 ? qUnit[i] : qBare[i];
    }
    return { qDisplay, qUnit, qBare, qH };
  }

  private predictSupportedComponent(g: HeavyGraphInput): ChargeAtomResult[] {
    const n = g.z.length;
    const { x, edgeAttr, huckelQ, totalCharge } = extractFeatures(g);
    const outs = this.models.map((mw) => this.runModel(mw, x, n, g.edges, edgeAttr, totalCharge, g.z, g.h));
    const mean = (vs: number[]) => vs.reduce((a, b) => a + b, 0) / vs.length;
    const sd = (vs: number[]) => {
      if (vs.length < 2) return 0;
      const mu = mean(vs);
      return Math.sqrt(vs.reduce((t, v) => t + (v - mu) ** 2, 0) / (vs.length - 1));
    };
    const { c0, c1 } = this.head.calib;
    return Array.from({ length: n }, (_, i) => {
      const qd = outs.map((o) => o.qDisplay[i]);
      const qu = outs.map((o) => o.qUnit[i]);
      const qb = outs.map((o) => o.qBare[i]);
      const qh = outs.map((o) => o.qH[i]);
      const dSd = sd(qd);
      return {
        qDisplay: mean(qd),
        qDisplaySd: dSd,
        errorBar: c0 + c1 * dSd,
        qUnit: mean(qu),
        qBare: mean(qb),
        qH: mean(qh),
        qHSd: sd(qh),
        huckelPiQ: huckelQ[i],
        supported: true,
        isSpectatorIon: false,
      };
    });
  }

  /**
   * Predict charges across an entire canvas drawing, splitting disconnected fragments so each
   * ion/molecule conserves its own formal charge independently, assigning exact formal charges
   * to standalone spectator counterions (Na+, K+, Li+, Cl-, Br-, ...), and flagging covalent
   * organometallic/unsupported-element fragments without throwing or polluting organic fragments.
   */
  predictDrawing(g: HeavyGraphInput): ChargeMoleculeResult {
    const n = g.z.length;
    if (n === 0) return { atoms: [], spectatorIons: [], unsupportedAtoms: [] };

    const isSpectatorAtom = (idx: number) =>
      g.h[idx] === 0 && (
        SPECTATOR_METAL_Z.has(g.z[idx]) ||
        (SPECTATOR_HALIDE_Z.has(g.z[idx]) && g.q[idx] !== 0)
      );

    // Fast path: single connected component.
    const comps = connectedComponents(n, g.edges);
    if (comps.length === 1) {
      if (n === 1 && isSpectatorAtom(0)) {
        const qf = g.q[0];
        return {
          atoms: [{
            qDisplay: qf, qDisplaySd: 0, errorBar: 0,
            qUnit: qf, qBare: qf, qH: 0, qHSd: 0, huckelPiQ: 0,
            supported: true, isSpectatorIon: true, reason: 'spectator_ion',
          }],
          spectatorIons: [0],
          unsupportedAtoms: [],
        };
      }
      if (g.z.every((z) => Z_TO_EL[z] !== undefined)) {
        return { atoms: this.predictSupportedComponent(g), spectatorIons: [], unsupportedAtoms: [] };
      }
      const allIdx = Array.from({ length: n }, (_, i) => i);
      return {
        atoms: allIdx.map(() => ({
          qDisplay: NaN, qDisplaySd: NaN, errorBar: NaN,
          qUnit: NaN, qBare: NaN, qH: NaN, qHSd: NaN, huckelPiQ: 0,
          supported: false, isSpectatorIon: false, reason: 'unsupported_fragment' as const,
        })),
        spectatorIons: [],
        unsupportedAtoms: allIdx,
      };
    }

    const atoms = new Array<ChargeAtomResult>(n);
    const spectatorIons: number[] = [];
    const unsupportedAtoms: number[] = [];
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

    comps.forEach((comp, ci) => {
      if (comp.length === 1 && isSpectatorAtom(comp[0])) {
        const idx = comp[0];
        const qf = g.q[idx];
        spectatorIons.push(idx);
        atoms[idx] = {
          qDisplay: qf, qDisplaySd: 0, errorBar: 0,
          qUnit: qf, qBare: qf, qH: 0, qHSd: 0, huckelPiQ: 0,
          supported: true, isSpectatorIon: true, reason: 'spectator_ion',
        };
        return;
      }
      if (!comp.every((a) => Z_TO_EL[g.z[a]] !== undefined)) {
        for (const idx of comp) {
          unsupportedAtoms.push(idx);
          atoms[idx] = {
            qDisplay: NaN, qDisplaySd: NaN, errorBar: NaN,
            qUnit: NaN, qBare: NaN, qH: NaN, qHSd: NaN, huckelPiQ: 0,
            supported: false, isSpectatorIon: false, reason: 'unsupported_fragment',
          };
        }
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
      const subPred = this.predictSupportedComponent(sub);
      comp.forEach((origIdx, li) => { atoms[origIdx] = subPred[li]; });
    });

    return { atoms, spectatorIons, unsupportedAtoms };
  }

  predict(g: HeavyGraphInput): ChargeAtomResult[] {
    return this.predictDrawing(g).atoms;
  }
}
