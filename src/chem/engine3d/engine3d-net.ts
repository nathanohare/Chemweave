// Zero-dependency Pure-TypeScript 3-D Equivariant PaiNN Potential & L-BFGS Geometry Optimizer
// (`engine3d-v1.2.dat`, 1.14 MB float16 "E3DN" binary format) for Chemweave.
//
// Speed optimizations (v1.2):
//  - Undirected pair symmetry (i < j, P = E/2) cuts neighbor RBF, cutoff, and filterNet work in half.
//  - Float32Array activations & weights with 4x4 register-unrolled GEMMs and pre-allocated zero-GC
//    workspace buffers, while keeping eInt, eRef, totalEnergyKcal, coordinates, forces, and L-BFGS
//    state strictly in Float64 (never truncating -500,000 kcal/mol reference sums to Float32).
//  - Fast forward-only evaluateEnergyOnly() and evaluateBatchEnergies() for torsion scans and
//    L-BFGS backtracking safeguards (driven by eInt).

import { half } from '../half-float';

/** Default shipped 3-D conformer engine weights (Stage-2 v1.2, 1.14 MB fp16). */
export const DEFAULT_ENGINE3D_MODEL_FILE = 'engine3d-v1.2.dat';

/** Validated organic element scope for Chemweave conformer/torsion refinement (H, B, C, N, O, F, P, S, Cl, Br, I). */
// (silicon too: it is in the training data, SPICE 2, and geometries of 12 silicon compounds checked against DFT came out as
// close as MMFF94s+, with better angles at Si and axial/equatorial energies)
export const SUPPORTED_ENGINE3D_ELEMENTS = new Set<number>([1, 5, 6, 7, 8, 9, 14, 15, 16, 17, 35, 53]);

export interface Engine3dEnergyResult {
  /** Interaction energy relative to atomic/charge reference offsets (kcal/mol, Float64). */
  interactionEnergyKcal: number;
  /** Total DFT-scale energy including element & charge references (kcal/mol, Float64). */
  totalEnergyKcal: number;
}

export interface Engine3dEvaluation extends Engine3dEnergyResult {
  /** Conservative atomic forces F = -dE/dx in kcal/mol/Å, length 3*N ([fx0, fy0, fz0, ...]). */
  forcesKcalPerA: Float64Array;
}

export interface RelaxOptions {
  charge?: number;
  maxSteps?: number;
  fmaxKcalPerA?: number;
  maxStepA?: number;
  /** Optional cooperative cancellation hook checked at each L-BFGS iteration. */
  shouldStop?: () => boolean;
}

export interface RelaxResult {
  positions: Float64Array;
  interactionEnergyKcal: number;
  totalEnergyKcal: number;
  maxForceKcalPerA: number;
  steps: number;
  converged: boolean;
}

interface TensorMeta { name: string; shape: number[]; offset: number }
interface E3dHeader {
  version: number;
  width: number;
  layers: number;
  cutoff: number;
  rbf: number;
  scale: number;
  ref: number[];
  ref_q: number[];
  tensors: TensorMeta[];
}

interface LinearLayer {
  w: Float32Array;
  wT: Float32Array;
  b: Float32Array | null;
  out: number;
  inp: number;
}

interface Workspace {
  maxN: number;
  maxP: number;
  // Pair buffers (length scaled by maxP)
  pI: Int32Array;
  pJ: Int32Array;
  pDist: Float64Array;
  dir: Float64Array;
  fcut: Float32Array;
  dFcut: Float32Array;
  phi: Float32Array;
  dPhi: Float32Array;
  rawFilters: Float32Array;
  filters: Float32Array;
  gFilters: Float32Array;
  gRawFilters: Float32Array;
  gPhi: Float32Array;
  gDir: Float64Array;
  gDist: Float64Array;
  // Atom buffers (length scaled by maxN)
  qBuf: Float32Array[];   // L+1 buffers of [maxN * F]
  muBuf: Float32Array[];  // L+1 buffers of [maxN * 3 * F]
  qMid: Float32Array;     // [maxN * F]
  muMid: Float32Array;    // [maxN * 3 * F]
  dqAgg: Float32Array;    // [maxN * F]
  dmuAgg: Float32Array;   // [maxN * 3 * F]
  interZ0: Float32Array;  // [maxN * F]
  interA0: Float32Array;  // [maxN * F]
  interDa0: Float32Array[];
  xFull: Float32Array[];  // L buffers of [maxN * 3 * F]
  muMixOut: Float32Array; // [maxN * 3 * 2 * F]
  muV: Float32Array[];    // L buffers of [maxN * 3 * F]
  muW: Float32Array[];    // L buffers of [maxN * 3 * F]
  muVn: Float32Array[];   // L buffers of [maxN * F]
  muDot: Float32Array[];  // L buffers of [maxN * F]
  ctx: Float32Array;      // [maxN * 2 * F]
  mixZ0: Float32Array;    // [maxN * F]
  mixA0: Float32Array;    // [maxN * F]
  mixDa0: Float32Array[];
  xIntra: Float32Array[]; // L buffers of [maxN * 3 * F]
  hz0: Float32Array;      // [maxN * H0]
  ha0: Float32Array;      // [maxN * H0]
  hda0: Float32Array;     // [maxN * H0]
  hOut: Float32Array;     // [maxN]
  dhOut: Float32Array;    // [maxN]
  // Backward atom buffers
  gq: Float32Array;
  gmu: Float32Array;
  gqMid: Float32Array;
  gmuMid: Float32Array;
  gxIntra: Float32Array;
  gmuDot: Float32Array;
  gmuW: Float32Array;
  gmuV: Float32Array;
  gMuMixOut: Float32Array;
  gms0: Float32Array;
  gCtx: Float32Array;
  gxFull: Float32Array;
  gs0: Float32Array;
  dhs0: Float32Array;
  tmpF: Float32Array;     // [maxN * F]
  tmp3F: Float32Array;    // [maxN * 3 * F]
  forcesTmp: Float64Array; // [maxN * 3]
}

function transpose(w: Float32Array, rows: number, cols: number): Float32Array {
  const wt = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const ro = r * cols;
    for (let c = 0; c < cols; c++) wt[c * rows + r] = w[ro + c];
  }
  return wt;
}

/** y[nRows, out] = x[nRows, inp] @ W^T[inp, out] + b[out], 4x4 register-unrolled. */
function matmulFwdF32(x: Float32Array, nRows: number, L: LinearLayer, y: Float32Array): void {
  const { w, b, inp, out } = L;
  const r4 = nRows & ~3;
  const o4 = out & ~3;
  let r = 0;
  for (; r < r4; r += 4) {
    const x0 = r * inp, x1 = x0 + inp, x2 = x1 + inp, x3 = x2 + inp;
    const y0 = r * out, y1 = y0 + out, y2 = y1 + out, y3 = y2 + out;
    let o = 0;
    for (; o < o4; o += 4) {
      const b0 = b ? b[o] : 0, b1 = b ? b[o + 1] : 0, b2 = b ? b[o + 2] : 0, b3 = b ? b[o + 3] : 0;
      let c00 = b0, c01 = b1, c02 = b2, c03 = b3;
      let c10 = b0, c11 = b1, c12 = b2, c13 = b3;
      let c20 = b0, c21 = b1, c22 = b2, c23 = b3;
      let c30 = b0, c31 = b1, c32 = b2, c33 = b3;
      const w0 = o * inp, w1 = w0 + inp, w2 = w1 + inp, w3 = w2 + inp;
      for (let i = 0; i < inp; i++) {
        const a0 = x[x0 + i], a1 = x[x1 + i], a2 = x[x2 + i], a3 = x[x3 + i];
        const v0 = w[w0 + i], v1 = w[w1 + i], v2 = w[w2 + i], v3 = w[w3 + i];
        c00 += a0 * v0; c01 += a0 * v1; c02 += a0 * v2; c03 += a0 * v3;
        c10 += a1 * v0; c11 += a1 * v1; c12 += a1 * v2; c13 += a1 * v3;
        c20 += a2 * v0; c21 += a2 * v1; c22 += a2 * v2; c23 += a2 * v3;
        c30 += a3 * v0; c31 += a3 * v1; c32 += a3 * v2; c33 += a3 * v3;
      }
      y[y0 + o] = c00; y[y0 + o + 1] = c01; y[y0 + o + 2] = c02; y[y0 + o + 3] = c03;
      y[y1 + o] = c10; y[y1 + o + 1] = c11; y[y1 + o + 2] = c12; y[y1 + o + 3] = c13;
      y[y2 + o] = c20; y[y2 + o + 1] = c21; y[y2 + o + 2] = c22; y[y2 + o + 3] = c23;
      y[y3 + o] = c30; y[y3 + o + 1] = c31; y[y3 + o + 2] = c32; y[y3 + o + 3] = c33;
    }
    for (; o < out; o++) {
      const bv = b ? b[o] : 0;
      let c0 = bv, c1 = bv, c2 = bv, c3 = bv;
      const w0 = o * inp;
      for (let i = 0; i < inp; i++) {
        const vi = w[w0 + i];
        c0 += x[x0 + i] * vi;
        c1 += x[x1 + i] * vi;
        c2 += x[x2 + i] * vi;
        c3 += x[x3 + i] * vi;
      }
      y[y0 + o] = c0; y[y1 + o] = c1; y[y2 + o] = c2; y[y3 + o] = c3;
    }
  }
  for (; r < nRows; r++) {
    const x0 = r * inp, y0 = r * out;
    let o = 0;
    for (; o < o4; o += 4) {
      let c0 = b ? b[o] : 0, c1 = b ? b[o + 1] : 0, c2 = b ? b[o + 2] : 0, c3 = b ? b[o + 3] : 0;
      const w0 = o * inp, w1 = w0 + inp, w2 = w1 + inp, w3 = w2 + inp;
      for (let i = 0; i < inp; i++) {
        const ai = x[x0 + i];
        c0 += ai * w[w0 + i];
        c1 += ai * w[w1 + i];
        c2 += ai * w[w2 + i];
        c3 += ai * w[w3 + i];
      }
      y[y0 + o] = c0; y[y0 + o + 1] = c1; y[y0 + o + 2] = c2; y[y0 + o + 3] = c3;
    }
    for (; o < out; o++) {
      let c0 = b ? b[o] : 0;
      const w0 = o * inp;
      for (let i = 0; i < inp; i++) c0 += x[x0 + i] * w[w0 + i];
      y[y0 + o] = c0;
    }
  }
}

/** dx[nRows, inp] = dy[nRows, out] @ W[out, inp] (via wT[inp, out]), 4x4 register-unrolled. */
function matmulBwdF32(dy: Float32Array, nRows: number, L: LinearLayer, dx: Float32Array): void {
  const { wT, inp, out } = L;
  const r4 = nRows & ~3;
  const i4 = inp & ~3;
  let r = 0;
  for (; r < r4; r += 4) {
    const y0 = r * out, y1 = y0 + out, y2 = y1 + out, y3 = y2 + out;
    const x0 = r * inp, x1 = x0 + inp, x2 = x1 + inp, x3 = x2 + inp;
    let i = 0;
    for (; i < i4; i += 4) {
      let c00 = 0, c01 = 0, c02 = 0, c03 = 0;
      let c10 = 0, c11 = 0, c12 = 0, c13 = 0;
      let c20 = 0, c21 = 0, c22 = 0, c23 = 0;
      let c30 = 0, c31 = 0, c32 = 0, c33 = 0;
      const t0 = i * out, t1 = t0 + out, t2 = t1 + out, t3 = t2 + out;
      for (let o = 0; o < out; o++) {
        const a0 = dy[y0 + o], a1 = dy[y1 + o], a2 = dy[y2 + o], a3 = dy[y3 + o];
        const v0 = wT[t0 + o], v1 = wT[t1 + o], v2 = wT[t2 + o], v3 = wT[t3 + o];
        c00 += a0 * v0; c01 += a0 * v1; c02 += a0 * v2; c03 += a0 * v3;
        c10 += a1 * v0; c11 += a1 * v1; c12 += a1 * v2; c13 += a1 * v3;
        c20 += a2 * v0; c21 += a2 * v1; c22 += a2 * v2; c23 += a2 * v3;
        c30 += a3 * v0; c31 += a3 * v1; c32 += a3 * v2; c33 += a3 * v3;
      }
      dx[x0 + i] = c00; dx[x0 + i + 1] = c01; dx[x0 + i + 2] = c02; dx[x0 + i + 3] = c03;
      dx[x1 + i] = c10; dx[x1 + i + 1] = c11; dx[x1 + i + 2] = c12; dx[x1 + i + 3] = c13;
      dx[x2 + i] = c20; dx[x2 + i + 1] = c21; dx[x2 + i + 2] = c22; dx[x2 + i + 3] = c23;
      dx[x3 + i] = c30; dx[x3 + i + 1] = c31; dx[x3 + i + 2] = c32; dx[x3 + i + 3] = c33;
    }
    for (; i < inp; i++) {
      let c0 = 0, c1 = 0, c2 = 0, c3 = 0;
      const t0 = i * out;
      for (let o = 0; o < out; o++) {
        const vo = wT[t0 + o];
        c0 += dy[y0 + o] * vo;
        c1 += dy[y1 + o] * vo;
        c2 += dy[y2 + o] * vo;
        c3 += dy[y3 + o] * vo;
      }
      dx[x0 + i] = c0; dx[x1 + i] = c1; dx[x2 + i] = c2; dx[x3 + i] = c3;
    }
  }
  for (; r < nRows; r++) {
    const y0 = r * out, x0 = r * inp;
    let i = 0;
    for (; i < i4; i += 4) {
      let c0 = 0, c1 = 0, c2 = 0, c3 = 0;
      const t0 = i * out, t1 = t0 + out, t2 = t1 + out, t3 = t2 + out;
      for (let o = 0; o < out; o++) {
        const ao = dy[y0 + o];
        c0 += ao * wT[t0 + o];
        c1 += ao * wT[t1 + o];
        c2 += ao * wT[t2 + o];
        c3 += ao * wT[t3 + o];
      }
      dx[x0 + i] = c0; dx[x0 + i + 1] = c1; dx[x0 + i + 2] = c2; dx[x0 + i + 3] = c3;
    }
    for (; i < inp; i++) {
      let c0 = 0;
      const t0 = i * out;
      for (let o = 0; o < out; o++) c0 += dy[y0 + o] * wT[t0 + o];
      dx[x0 + i] = c0;
    }
  }
}

export class Engine3dNet {
  private readonly head: E3dHeader;
  private readonly cutoff: number;
  private readonly rbfWidths: Float32Array;
  private readonly rbfInvNeg2W2: Float64Array;
  private readonly rbfOffsets: Float32Array;
  private readonly atomEmb: Float32Array;
  private readonly chgEmb: Float32Array;
  private readonly filterNet: LinearLayer;
  private readonly inter0: LinearLayer[];
  private readonly inter1: LinearLayer[];
  private readonly mix0: LinearLayer[];
  private readonly mix1: LinearLayer[];
  private readonly muMix: LinearLayer[];
  private readonly head0: LinearLayer;
  private readonly head2: LinearLayer;
  private ws: Workspace;

  static supportsElements(z: ArrayLike<number>): boolean {
    for (let i = 0; i < z.length; i++) {
      if (!SUPPORTED_ENGINE3D_ELEMENTS.has(z[i])) return false;
    }
    return true;
  }

  constructor(buf: ArrayBuffer) {
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'E3DN') throw new Error('Not an Engine3dNet .dat file');
    const dv = new DataView(buf);
    const ver = dv.getUint32(4, true);
    if (ver !== 1) throw new Error(`Unsupported Engine3dNet version "${ver}"`);
    const hLen = dv.getUint32(8, true);
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, hLen))) as E3dHeader;
    let base = 12 + hLen;
    base += (8 - (base % 8)) % 8;

    const map = new Map<string, { a: Float32Array; shape: number[] }>();
    for (const m of this.head.tensors) {
      const count = m.shape.reduce((a, b) => a * b, 1);
      map.set(m.name, { a: half(new Uint16Array(buf.slice(base + m.offset, base + m.offset + 2 * count))), shape: m.shape });
    }
    const get = (nm: string) => {
      const t = map.get(nm);
      if (!t) throw new Error(`Missing tensor "${nm}"`);
      return t;
    };
    const lin = (prefix: string, bias = true): LinearLayer => {
      const w = get(`${prefix}.weight`);
      const out = w.shape[0], inp = w.shape[1];
      return { w: w.a, wT: transpose(w.a, out, inp), b: bias ? get(`${prefix}.bias`).a : null, out, inp };
    };

    this.cutoff = get('body.cutoff_fn.cutoff').a[0];
    this.rbfWidths = get('body.radial_basis.widths').a;
    this.rbfInvNeg2W2 = new Float64Array(this.rbfWidths.length);
    for (let b = 0; b < this.rbfWidths.length; b++) {
      const w = this.rbfWidths[b];
      this.rbfInvNeg2W2[b] = -0.5 / (w * w);
    }
    this.rbfOffsets = get('body.radial_basis.offsets').a;
    this.atomEmb = get('body.embedding.weight').a;
    this.chgEmb = get('body.electronic_embeddings.0.emb.weight').a;
    this.filterNet = lin('body.filter_net');

    const L = this.head.layers;
    this.inter0 = Array.from({ length: L }, (_, k) => lin(`body.interactions.${k}.interatomic_context_net.0`));
    this.inter1 = Array.from({ length: L }, (_, k) => lin(`body.interactions.${k}.interatomic_context_net.1`));
    this.mix0 = Array.from({ length: L }, (_, k) => lin(`body.mixing.${k}.intraatomic_context_net.0`));
    this.mix1 = Array.from({ length: L }, (_, k) => lin(`body.mixing.${k}.intraatomic_context_net.1`));
    this.muMix = Array.from({ length: L }, (_, k) => lin(`body.mixing.${k}.mu_channel_mix`, false));
    this.head0 = lin('head.0');
    this.head2 = lin('head.2');

    this.ws = this.allocWorkspace(64, 1024);
  }

  private allocWorkspace(maxN: number, maxP: number): Workspace {
    const F = this.head.width;
    const L = this.head.layers;
    const nRbf = this.head.rbf;
    const H0 = this.head0.out;
    const L3F = L * 3 * F;
    return {
      maxN,
      maxP,
      pI: new Int32Array(maxP),
      pJ: new Int32Array(maxP),
      pDist: new Float64Array(maxP),
      dir: new Float64Array(maxP * 3),
      fcut: new Float32Array(maxP),
      dFcut: new Float32Array(maxP),
      phi: new Float32Array(maxP * nRbf),
      dPhi: new Float32Array(maxP * nRbf),
      rawFilters: new Float32Array(maxP * L3F),
      filters: new Float32Array(maxP * L3F),
      gFilters: new Float32Array(maxP * L3F),
      gRawFilters: new Float32Array(maxP * L3F),
      gPhi: new Float32Array(maxP * nRbf),
      gDir: new Float64Array(maxP * 3),
      gDist: new Float64Array(maxP),
      qBuf: Array.from({ length: L + 1 }, () => new Float32Array(maxN * F)),
      muBuf: Array.from({ length: L + 1 }, () => new Float32Array(maxN * 3 * F)),
      qMid: new Float32Array(maxN * F),
      muMid: new Float32Array(maxN * 3 * F),
      dqAgg: new Float32Array(maxN * F),
      dmuAgg: new Float32Array(maxN * 3 * F),
      interZ0: new Float32Array(maxN * F),
      interA0: new Float32Array(maxN * F),
      interDa0: Array.from({ length: L }, () => new Float32Array(maxN * F)),
      xFull: Array.from({ length: L }, () => new Float32Array(maxN * 3 * F)),
      muMixOut: new Float32Array(maxN * 3 * 2 * F),
      muV: Array.from({ length: L }, () => new Float32Array(maxN * 3 * F)),
      muW: Array.from({ length: L }, () => new Float32Array(maxN * 3 * F)),
      muVn: Array.from({ length: L }, () => new Float32Array(maxN * F)),
      muDot: Array.from({ length: L }, () => new Float32Array(maxN * F)),
      ctx: new Float32Array(maxN * 2 * F),
      mixZ0: new Float32Array(maxN * F),
      mixA0: new Float32Array(maxN * F),
      mixDa0: Array.from({ length: L }, () => new Float32Array(maxN * F)),
      xIntra: Array.from({ length: L }, () => new Float32Array(maxN * 3 * F)),
      hz0: new Float32Array(maxN * H0),
      ha0: new Float32Array(maxN * H0),
      hda0: new Float32Array(maxN * H0),
      hOut: new Float32Array(maxN),
      dhOut: new Float32Array(maxN),
      gq: new Float32Array(maxN * F),
      gmu: new Float32Array(maxN * 3 * F),
      gqMid: new Float32Array(maxN * F),
      gmuMid: new Float32Array(maxN * 3 * F),
      gxIntra: new Float32Array(maxN * 3 * F),
      gmuDot: new Float32Array(maxN * F),
      gmuW: new Float32Array(maxN * 3 * F),
      gmuV: new Float32Array(maxN * 3 * F),
      gMuMixOut: new Float32Array(maxN * 3 * 2 * F),
      gms0: new Float32Array(maxN * F),
      gCtx: new Float32Array(maxN * 2 * F),
      gxFull: new Float32Array(maxN * 3 * F),
      gs0: new Float32Array(maxN * F),
      dhs0: new Float32Array(maxN * H0),
      tmpF: new Float32Array(maxN * F),
      tmp3F: new Float32Array(maxN * 3 * F),
      forcesTmp: new Float64Array(maxN * 3),
    };
  }

  private ensureAtoms(N: number): void {
    if (N <= this.ws.maxN) return;
    const newN = Math.max(N, this.ws.maxN * 2);
    this.ws = this.allocWorkspace(newN, this.ws.maxP);
  }

  private ensurePairs(P: number): void {
    if (P <= this.ws.maxP) return;
    const newP = Math.max(P, Math.ceil(this.ws.maxP * 1.5));
    const F = this.head.width;
    const L = this.head.layers;
    const nRbf = this.head.rbf;
    const L3F = L * 3 * F;
    // (every buffer made before any is swapped in, so running out of memory leaves the old, consistent set)
    const next = {
      pI: new Int32Array(newP), pJ: new Int32Array(newP), pDist: new Float64Array(newP), dir: new Float64Array(newP * 3),
      fcut: new Float32Array(newP), dFcut: new Float32Array(newP), phi: new Float32Array(newP * nRbf), dPhi: new Float32Array(newP * nRbf),
      rawFilters: new Float32Array(newP * L3F), filters: new Float32Array(newP * L3F), gFilters: new Float32Array(newP * L3F), gRawFilters: new Float32Array(newP * L3F),
      gPhi: new Float32Array(newP * nRbf), gDir: new Float64Array(newP * 3), gDist: new Float64Array(newP),
    };
    Object.assign(this.ws, next);
    this.ws.maxP = newP;
  }

  /** How many pairs of atoms are within the cutoff: the pair buffers are made for these, not for every pair (150 atoms have 11,175 pairs, about 200 MB of buffers). */
  private pairsWithin(N: number, pos: Float64Array | number[]): number {
    const rc2 = this.cutoff * this.cutoff;
    let P = 0;
    for (let i = 0; i < N; i++) {
      const xi = pos[3 * i], yi = pos[3 * i + 1], zi = pos[3 * i + 2];
      for (let j = i + 1; j < N; j++) {
        const rx = pos[3 * j] - xi, ry = pos[3 * j + 1] - yi, rz = pos[3 * j + 2] - zi;
        if (rx * rx + ry * ry + rz * rz < rc2) P++;
      }
    }
    return P;
  }

  private buildUndirectedPairs(N: number, pos: Float64Array | number[], withDeriv: boolean): number {
    const rc = this.cutoff;
    const rc2 = rc * rc;
    const nRbf = this.head.rbf;
    const piOverRc = Math.PI / rc;
    const inv2W2 = this.rbfInvNeg2W2;
    const offs = this.rbfOffsets;

    // (counted first, so the buffers fit the pairs there are and the scan below never outgrows them)
    this.ensurePairs(this.pairsWithin(N, pos));
    const { pI, pJ, pDist, dir, fcut, dFcut, phi, dPhi } = this.ws;

    let P = 0;
    for (let i = 0; i < N; i++) {
      const xi = pos[3 * i], yi = pos[3 * i + 1], zi = pos[3 * i + 2];
      for (let j = i + 1; j < N; j++) {
        const rx = pos[3 * j] - xi, ry = pos[3 * j + 1] - yi, rz = pos[3 * j + 2] - zi;
        const d2 = rx * rx + ry * ry + rz * rz;
        if (d2 < rc2) {
          const d = Math.sqrt(d2);
          pI[P] = i;
          pJ[P] = j;
          pDist[P] = d;
          const invD = 1 / d;
          dir[3 * P] = rx * invD;
          dir[3 * P + 1] = ry * invD;
          dir[3 * P + 2] = rz * invD;
          const ang = d * piOverRc;
          fcut[P] = 0.5 * (Math.cos(ang) + 1);
          if (withDeriv) dFcut[P] = -0.5 * piOverRc * Math.sin(ang);
          const pOff = P * nRbf;
          for (let b = 0; b < nRbf; b++) {
            const c = inv2W2[b];
            const diff = d - offs[b];
            const val = Math.exp(c * diff * diff);
            phi[pOff + b] = val;
            if (withDeriv) dPhi[pOff + b] = val * (2 * c * diff);
          }
          P++;
        }
      }
    }
    return P;
  }

  private forwardCore(z: number[], pos: Float64Array | number[], charge: number, withDeriv: boolean): { P: number; eInt: number; eRef: number } {
    const N = z.length;
    const F = this.head.width;
    const L = this.head.layers;
    const L3F = L * 3 * F;
    const NF = N * F;
    const N3F = N * 3 * F;
    const eps = 1e-8;

    this.ensureAtoms(N);
    const P = this.buildUndirectedPairs(N, pos, withDeriv);
    const ws = this.ws;

    if (P > 0) {
      matmulFwdF32(ws.phi, P, this.filterNet, ws.rawFilters);
      const { rawFilters, filters, fcut } = ws;
      for (let p = 0; p < P; p++) {
        const fc = fcut[p];
        const base = p * L3F;
        for (let k = 0; k < L3F; k++) filters[base + k] = rawFilters[base + k] * fc;
      }
    }

    // (it was trained on total charges of -1, 0 and +1 only: anything else would silently be read as one of them)
    if (!(charge === -1 || charge === 0 || charge === 1)) throw new Error(`The 3-D engine takes a total charge of -1, 0 or +1, not "${charge}".`);
    const qIdx = charge + 1;
    const q0 = ws.qBuf[0];
    const mu0 = ws.muBuf[0];
    for (let i = 0; i < N; i++) {
      const embOff = z[i] * F, chgOff = qIdx * F, dst = i * F;
      for (let c = 0; c < F; c++) q0[dst + c] = this.atomEmb[embOff + c] + this.chgEmb[chgOff + c];
    }
    mu0.fill(0, 0, N3F);

    const { pI, pJ, dir, filters, qMid, muMid, dqAgg, dmuAgg, interZ0, interA0, muMixOut, ctx, mixZ0, mixA0 } = ws;
    for (let l = 0; l < L; l++) {
      const q = ws.qBuf[l];
      const mu = ws.muBuf[l];
      const xFull = ws.xFull[l];
      const interDa0 = ws.interDa0[l];

      // --- PaiNNInteraction l (undirected pairs i < j) ---
      matmulFwdF32(q, N, this.inter0[l], interZ0);
      for (let k = 0; k < NF; k++) {
        const v = interZ0[k];
        const sig = 1 / (1 + Math.exp(-v));
        interA0[k] = v * sig;
        if (withDeriv) interDa0[k] = sig * (1 + v * (1 - sig));
      }
      matmulFwdF32(interA0, N, this.inter1[l], xFull);

      dqAgg.fill(0, 0, NF);
      dmuAgg.fill(0, 0, N3F);
      const fLayerOff = l * 3 * F;
      for (let p = 0; p < P; p++) {
        const ii = pI[p], jj = pJ[p];
        const wOff = p * L3F + fLayerOff;
        const xiOff = ii * 3 * F, xjOff = jj * 3 * F;
        const qiOff = ii * F, qjOff = jj * F;
        const ux = dir[3 * p], uy = dir[3 * p + 1], uz = dir[3 * p + 2];

        for (let c = 0; c < F; c++) {
          const f0 = filters[wOff + c];
          const f1 = filters[wOff + F + c];
          const f2 = filters[wOff + 2 * F + c];

          // Direction 1: (i <- j) with +u_p
          dqAgg[qiOff + c] += f0 * xFull[xjOff + c];
          const dmuR1 = f1 * xFull[xjOff + F + c];
          const dmumu1 = f2 * xFull[xjOff + 2 * F + c];
          dmuAgg[xiOff + c] += dmuR1 * ux + dmumu1 * mu[xjOff + c];
          dmuAgg[xiOff + F + c] += dmuR1 * uy + dmumu1 * mu[xjOff + F + c];
          dmuAgg[xiOff + 2 * F + c] += dmuR1 * uz + dmumu1 * mu[xjOff + 2 * F + c];

          // Direction 2: (j <- i) with -u_p
          dqAgg[qjOff + c] += f0 * xFull[xiOff + c];
          const dmuR2 = f1 * xFull[xiOff + F + c];
          const dmumu2 = f2 * xFull[xiOff + 2 * F + c];
          dmuAgg[xjOff + c] += -dmuR2 * ux + dmumu2 * mu[xiOff + c];
          dmuAgg[xjOff + F + c] += -dmuR2 * uy + dmumu2 * mu[xiOff + F + c];
          dmuAgg[xjOff + 2 * F + c] += -dmuR2 * uz + dmumu2 * mu[xiOff + 2 * F + c];
        }
      }

      for (let k = 0; k < NF; k++) qMid[k] = q[k] + dqAgg[k];
      for (let k = 0; k < N3F; k++) muMid[k] = mu[k] + dmuAgg[k];

      // --- PaiNNMixing l ---
      matmulFwdF32(muMid, N * 3, this.muMix[l], muMixOut);
      const muV = ws.muV[l], muW = ws.muW[l];
      for (let r = 0; r < N * 3; r++) {
        const src = r * 2 * F, dst = r * F;
        for (let c = 0; c < F; c++) {
          muV[dst + c] = muMixOut[src + c];
          muW[dst + c] = muMixOut[src + F + c];
        }
      }

      const muVn = ws.muVn[l], muDot = ws.muDot[l];
      for (let i = 0; i < N; i++) {
        const b0 = i * 3 * F, b1 = b0 + F, b2 = b0 + 2 * F;
        const cOff = i * 2 * F, qOff = i * F;
        for (let c = 0; c < F; c++) {
          const vx = muV[b0 + c], vy = muV[b1 + c], vz = muV[b2 + c];
          const wx = muW[b0 + c], wy = muW[b1 + c], wz = muW[b2 + c];
          const vn = Math.sqrt(vx * vx + vy * vy + vz * vz + eps);
          muVn[qOff + c] = vn;
          muDot[qOff + c] = vx * wx + vy * wy + vz * wz;
          ctx[cOff + c] = qMid[qOff + c];
          ctx[cOff + F + c] = vn;
        }
      }

      matmulFwdF32(ctx, N, this.mix0[l], mixZ0);
      const mixDa0 = ws.mixDa0[l];
      for (let k = 0; k < NF; k++) {
        const v = mixZ0[k];
        const sig = 1 / (1 + Math.exp(-v));
        mixA0[k] = v * sig;
        if (withDeriv) mixDa0[k] = sig * (1 + v * (1 - sig));
      }
      const xIntra = ws.xIntra[l];
      matmulFwdF32(mixA0, N, this.mix1[l], xIntra);

      const qNext = ws.qBuf[l + 1];
      const muNext = ws.muBuf[l + 1];
      for (let i = 0; i < N; i++) {
        const qOff = i * F, m0 = i * 3 * F;
        for (let c = 0; c < F; c++) {
          const dqI = xIntra[m0 + c];
          const dmuI = xIntra[m0 + F + c];
          const dqmuI = xIntra[m0 + 2 * F + c];
          qNext[qOff + c] = qMid[qOff + c] + dqI + dqmuI * muDot[qOff + c];
          muNext[m0 + c] = muMid[m0 + c] + dmuI * muW[m0 + c];
          muNext[m0 + F + c] = muMid[m0 + F + c] + dmuI * muW[m0 + F + c];
          muNext[m0 + 2 * F + c] = muMid[m0 + 2 * F + c] + dmuI * muW[m0 + 2 * F + c];
        }
      }
    }

    // --- Head: Linear(128->64) -> SiLU -> Linear(64->1) * scale (Float64 energy sum) ---
    const H0 = this.head0.out;
    matmulFwdF32(ws.qBuf[L], N, this.head0, ws.hz0);
    for (let k = 0; k < N * H0; k++) {
      const v = ws.hz0[k];
      const sig = 1 / (1 + Math.exp(-v));
      ws.ha0[k] = v * sig;
      if (withDeriv) ws.hda0[k] = sig * (1 + v * (1 - sig));
    }
    matmulFwdF32(ws.ha0, N, this.head2, ws.hOut);

    const scale = this.head.scale;
    let eInt = 0;
    for (let i = 0; i < N; i++) eInt += ws.hOut[i] * scale;

    let eRef = this.head.ref_q[qIdx];
    for (let i = 0; i < N; i++) eRef += this.head.ref[z[i]];

    return { P, eInt, eRef };
  }

  /** Fast forward-only energy evaluation (skips reverse-mode force pass). */
  evaluateEnergyOnly(z: number[], pos: Float64Array | number[], charge = 0): Engine3dEnergyResult {
    const { eInt, eRef } = this.forwardCore(z, pos, charge, false);
    return { interactionEnergyKcal: eInt, totalEnergyKcal: eInt + eRef };
  }

  /** Batch forward-only total energy evaluation across frames (e.g. 36-point torsion scans). */
  evaluateBatchEnergies(z: number[], frames: (Float64Array | number[])[], charge = 0): Float64Array {
    const out = new Float64Array(frames.length);
    for (let k = 0; k < frames.length; k++) {
      const { eInt, eRef } = this.forwardCore(z, frames[k], charge, false);
      out[k] = eInt + eRef;
    }
    return out;
  }

  private backwardFromSaved(z: number[], P: number, forcesOut: Float64Array): void {
    const N = z.length;
    const F = this.head.width;
    const L = this.head.layers;
    const nRbf = this.head.rbf;
    const H0 = this.head0.out;
    const L3F = L * 3 * F;
    const NF = N * F;
    const N3F = N * 3 * F;
    const ws = this.ws;

    // --- Exact reverse-mode backward pass ---
    ws.dhOut.fill(this.head.scale, 0, N);
    matmulBwdF32(ws.dhOut, N, this.head2, ws.dhs0);
    for (let k = 0; k < N * H0; k++) ws.dhs0[k] *= ws.hda0[k];
    matmulBwdF32(ws.dhs0, N, this.head0, ws.gq);
    ws.gmu.fill(0, 0, N3F);

    ws.gFilters.fill(0, 0, P * L3F);
    ws.gDir.fill(0, 0, P * 3);

    const {
      pI, pJ, pDist, dir, filters, gFilters, gDir,
      gq, gmu, gqMid, gmuMid, gxIntra, gmuDot, gmuW, gmuV, gMuMixOut, gms0, gCtx,
      gxFull, gs0, tmpF, tmp3F,
    } = ws;

    for (let l = L - 1; l >= 0; l--) {
      // --- Backward through PaiNNMixing l ---
      const muV = ws.muV[l], muW = ws.muW[l], muVn = ws.muVn[l], muDot = ws.muDot[l];
      const mixDa0 = ws.mixDa0[l], xIntra = ws.xIntra[l];

      gqMid.set(gq.subarray(0, NF));
      gmuMid.set(gmu.subarray(0, N3F));
      gmuW.fill(0, 0, N3F);

      for (let i = 0; i < N; i++) {
        const qOff = i * F, m0 = i * 3 * F;
        for (let c = 0; c < F; c++) {
          const gqi = gq[qOff + c];
          const gmx = gmu[m0 + c], gmy = gmu[m0 + F + c], gmz = gmu[m0 + 2 * F + c];
          const dmuI = xIntra[m0 + F + c];
          const dqmuI = xIntra[m0 + 2 * F + c];

          gxIntra[m0 + c] = gqi;
          gxIntra[m0 + F + c] = gmx * muW[m0 + c] + gmy * muW[m0 + F + c] + gmz * muW[m0 + 2 * F + c];
          gxIntra[m0 + 2 * F + c] = gqi * muDot[qOff + c];
          gmuDot[qOff + c] = gqi * dqmuI;

          gmuW[m0 + c] += gmx * dmuI;
          gmuW[m0 + F + c] += gmy * dmuI;
          gmuW[m0 + 2 * F + c] += gmz * dmuI;
        }
      }

      matmulBwdF32(gxIntra, N, this.mix1[l], gms0);
      for (let k = 0; k < NF; k++) gms0[k] *= mixDa0[k];
      matmulBwdF32(gms0, N, this.mix0[l], gCtx);

      for (let i = 0; i < N; i++) {
        const cOff = i * 2 * F, qOff = i * F, m0 = i * 3 * F;
        for (let c = 0; c < F; c++) {
          gqMid[qOff + c] += gCtx[cOff + c];
          const gVn = gCtx[cOff + F + c];
          const vn = muVn[qOff + c];
          const gd = gmuDot[qOff + c];
          const vx = muV[m0 + c], vy = muV[m0 + F + c], vz = muV[m0 + 2 * F + c];
          const wx = muW[m0 + c], wy = muW[m0 + F + c], wz = muW[m0 + 2 * F + c];

          gmuV[m0 + c] = (gVn * vx) / vn + gd * wx;
          gmuV[m0 + F + c] = (gVn * vy) / vn + gd * wy;
          gmuV[m0 + 2 * F + c] = (gVn * vz) / vn + gd * wz;

          gmuW[m0 + c] += gd * vx;
          gmuW[m0 + F + c] += gd * vy;
          gmuW[m0 + 2 * F + c] += gd * vz;
        }
      }

      for (let r = 0; r < N * 3; r++) {
        const dst = r * 2 * F, src = r * F;
        for (let c = 0; c < F; c++) {
          gMuMixOut[dst + c] = gmuV[src + c];
          gMuMixOut[dst + F + c] = gmuW[src + c];
        }
      }
      matmulBwdF32(gMuMixOut, N * 3, this.muMix[l], tmp3F);
      for (let k = 0; k < N3F; k++) gmuMid[k] += tmp3F[k];

      // --- Backward through PaiNNInteraction l (undirected pairs i < j) ---
      const xFull = ws.xFull[l];
      const muIn = ws.muBuf[l];
      const interDa0 = ws.interDa0[l];
      gxFull.fill(0, 0, N3F);
      gq.set(gqMid.subarray(0, NF));
      gmu.set(gmuMid.subarray(0, N3F));

      const fLayerOff = l * 3 * F;
      for (let p = 0; p < P; p++) {
        const ii = pI[p], jj = pJ[p];
        const wOff = p * L3F + fLayerOff;
        const xiOff = ii * 3 * F, xjOff = jj * 3 * F;
        const qiOff = ii * F, qjOff = jj * F;
        const ux = dir[3 * p], uy = dir[3 * p + 1], uz = dir[3 * p + 2];

        let gUx = 0, gUy = 0, gUz = 0;
        for (let c = 0; c < F; c++) {
          const f0 = filters[wOff + c], f1 = filters[wOff + F + c], f2 = filters[wOff + 2 * F + c];

          // Direction 1: (i <- j) with +u_p
          const gqi = gqMid[qiOff + c];
          const gmxi = gmuMid[xiOff + c], gmyi = gmuMid[xiOff + F + c], gmzi = gmuMid[xiOff + 2 * F + c];
          const xj0 = xFull[xjOff + c], xj1 = xFull[xjOff + F + c], xj2 = xFull[xjOff + 2 * F + c];
          const mujx = muIn[xjOff + c], mujy = muIn[xjOff + F + c], mujz = muIn[xjOff + 2 * F + c];
          const gdmuR1 = gmxi * ux + gmyi * uy + gmzi * uz;
          const gdmumu1 = gmxi * mujx + gmyi * mujy + gmzi * mujz;

          let gf0 = gqi * xj0;
          let gf1 = gdmuR1 * xj1;
          let gf2 = gdmumu1 * xj2;

          gxFull[xjOff + c] += gqi * f0;
          gxFull[xjOff + F + c] += gdmuR1 * f1;
          gxFull[xjOff + 2 * F + c] += gdmumu1 * f2;

          const dmuR1 = f1 * xj1;
          const dmumu1 = f2 * xj2;
          gUx += gmxi * dmuR1;
          gUy += gmyi * dmuR1;
          gUz += gmzi * dmuR1;
          gmu[xjOff + c] += gmxi * dmumu1;
          gmu[xjOff + F + c] += gmyi * dmumu1;
          gmu[xjOff + 2 * F + c] += gmzi * dmumu1;

          // Direction 2: (j <- i) with -u_p
          const gqj = gqMid[qjOff + c];
          const gmxj = gmuMid[xjOff + c], gmyj = gmuMid[xjOff + F + c], gmzj = gmuMid[xjOff + 2 * F + c];
          const xi0 = xFull[xiOff + c], xi1 = xFull[xiOff + F + c], xi2 = xFull[xiOff + 2 * F + c];
          const muix = muIn[xiOff + c], muiy = muIn[xiOff + F + c], muiz = muIn[xiOff + 2 * F + c];
          const gdmuR2 = -(gmxj * ux + gmyj * uy + gmzj * uz);
          const gdmumu2 = gmxj * muix + gmyj * muiy + gmzj * muiz;

          gf0 += gqj * xi0;
          gf1 += gdmuR2 * xi1;
          gf2 += gdmumu2 * xi2;

          gxFull[xiOff + c] += gqj * f0;
          gxFull[xiOff + F + c] += gdmuR2 * f1;
          gxFull[xiOff + 2 * F + c] += gdmumu2 * f2;

          const dmuR2 = f1 * xi1;
          const dmumu2 = f2 * xi2;
          gUx -= gmxj * dmuR2;
          gUy -= gmyj * dmuR2;
          gUz -= gmzj * dmuR2;
          gmu[xiOff + c] += gmxj * dmumu2;
          gmu[xiOff + F + c] += gmyj * dmumu2;
          gmu[xiOff + 2 * F + c] += gmzj * dmumu2;

          gFilters[wOff + c] += gf0;
          gFilters[wOff + F + c] += gf1;
          gFilters[wOff + 2 * F + c] += gf2;
        }
        gDir[3 * p] += gUx;
        gDir[3 * p + 1] += gUy;
        gDir[3 * p + 2] += gUz;
      }

      matmulBwdF32(gxFull, N, this.inter1[l], gs0);
      for (let k = 0; k < NF; k++) gs0[k] *= interDa0[k];
      matmulBwdF32(gs0, N, this.inter0[l], tmpF);
      for (let k = 0; k < NF; k++) gq[k] += tmpF[k];
    }

    // --- Backward through filter_net, RBF, CosineCutoff, and R_p = x[j] - x[i] ---
    const { rawFilters, gRawFilters, fcut, dFcut, dPhi, gPhi, gDist } = ws;
    for (let p = 0; p < P; p++) {
      const fc = fcut[p], base = p * L3F;
      let gfcut = 0;
      for (let k = 0; k < L3F; k++) {
        const gf = gFilters[base + k];
        gRawFilters[base + k] = gf * fc;
        gfcut += gf * rawFilters[base + k];
      }
      gDist[p] = gfcut * dFcut[p];
    }
    if (P > 0) {
      matmulBwdF32(gRawFilters, P, this.filterNet, gPhi);
      for (let p = 0; p < P; p++) {
        let s = 0;
        const pOff = p * nRbf;
        for (let b = 0; b < nRbf; b++) s += gPhi[pOff + b] * dPhi[pOff + b];
        gDist[p] += s;
      }
    }

    forcesOut.fill(0, 0, N * 3);
    for (let p = 0; p < P; p++) {
      const ii = pI[p], jj = pJ[p];
      const d = pDist[p];
      const ux = dir[3 * p], uy = dir[3 * p + 1], uz = dir[3 * p + 2];
      const gdx = gDir[3 * p], gdy = gDir[3 * p + 1], gdz = gDir[3 * p + 2];
      const dot = gdx * ux + gdy * uy + gdz * uz;
      const gd = gDist[p];
      const invD = 1 / d;

      const dEdRx = gd * ux + (gdx - dot * ux) * invD;
      const dEdRy = gd * uy + (gdy - dot * uy) * invD;
      const dEdRz = gd * uz + (gdz - dot * uz) * invD;

      forcesOut[3 * ii] += dEdRx;
      forcesOut[3 * ii + 1] += dEdRy;
      forcesOut[3 * ii + 2] += dEdRz;
      forcesOut[3 * jj] -= dEdRx;
      forcesOut[3 * jj + 1] -= dEdRy;
      forcesOut[3 * jj + 2] -= dEdRz;
    }
  }

  private evaluateInto(z: number[], pos: Float64Array | number[], charge: number, forcesOut: Float64Array): { eInt: number; eRef: number } {
    const { P, eInt, eRef } = this.forwardCore(z, pos, charge, true);
    this.backwardFromSaved(z, P, forcesOut);
    return { eInt, eRef };
  }

  /** Evaluate exact interaction energy, total energy, and conservative forces F = -dE/dx for a single molecule. */
  evaluate(z: number[], pos: Float64Array | number[], charge = 0): Engine3dEvaluation {
    const N = z.length;
    const forces = new Float64Array(N * 3);
    const { eInt, eRef } = this.evaluateInto(z, pos, charge, forces);
    return {
      interactionEnergyKcal: eInt,
      totalEnergyKcal: eInt + eRef,
      forcesKcalPerA: forces,
    };
  }

  /** Built-in L-BFGS 3-D geometry optimizer in pure TypeScript with eInt backtracking safeguard. */
  relax(z: number[], initPos: Float64Array | number[], opts?: RelaxOptions): RelaxResult {
    const charge = opts?.charge ?? 0;
    const maxSteps = opts?.maxSteps ?? 250;
    const fmax = opts?.fmaxKcalPerA ?? 0.25;
    const maxStep = opts?.maxStepA ?? 0.20;
    const shouldStop = opts?.shouldStop;
    const mHist = 8;
    const N = z.length;
    const D = N * 3;

    const x = new Float64Array(initPos);
    const fCur = new Float64Array(D);
    const fNew = new Float64Array(D);
    const xOld = new Float64Array(D);
    const xTry = new Float64Array(D);
    const q = new Float64Array(D);

    let { eInt, eRef } = this.evaluateInto(z, x, charge, fCur);
    const sHist: Float64Array[] = [], yHist: Float64Array[] = [], rhoHist: number[] = [];

    const maxAtomForce = (f: Float64Array) => {
      let mx = 0;
      for (let i = 0; i < N; i++) {
        const fn = Math.hypot(f[3 * i], f[3 * i + 1], f[3 * i + 2]);
        if (!Number.isFinite(fn)) return Infinity;
        if (fn > mx) mx = fn;
      }
      return mx;
    };

    const minPairDistOk = (pos: Float64Array, minDist = 0.65) => {
      const min2 = minDist * minDist;
      for (let i = 0; i < N; i++) {
        const xi = pos[3 * i], yi = pos[3 * i + 1], zi = pos[3 * i + 2];
        for (let j = i + 1; j < N; j++) {
          const dx = pos[3 * j] - xi, dy = pos[3 * j + 1] - yi, dz = pos[3 * j + 2] - zi;
          if (dx * dx + dy * dy + dz * dz < min2) return false;
        }
      }
      return true;
    };

    let mf = maxAtomForce(fCur);
    let step = 0;
    for (; step < maxSteps && mf > fmax; step++) {
      if (shouldStop && shouldStop()) break;
      if (!Number.isFinite(eInt) || !Number.isFinite(mf)) break;

      for (let k = 0; k < D; k++) q[k] = -fCur[k];
      const kLen = sHist.length;
      const alpha = new Float64Array(kLen);
      for (let i = kLen - 1; i >= 0; i--) {
        let dot = 0;
        const si = sHist[i], yi = yHist[i];
        for (let k = 0; k < D; k++) dot += si[k] * q[k];
        alpha[i] = rhoHist[i] * dot;
        for (let k = 0; k < D; k++) q[k] -= alpha[i] * yi[k];
      }
      let gamma = 0.002;
      if (kLen > 0) {
        const yLast = yHist[kLen - 1], sLast = sHist[kLen - 1];
        let sy = 0, yy = 0;
        for (let k = 0; k < D; k++) { sy += sLast[k] * yLast[k]; yy += yLast[k] * yLast[k]; }
        if (sy > 1e-10 && yy > 1e-10) gamma = sy / yy;
      }
      for (let k = 0; k < D; k++) q[k] *= gamma;
      for (let i = 0; i < kLen; i++) {
        let dot = 0;
        const si = sHist[i], yi = yHist[i];
        for (let k = 0; k < D; k++) dot += yi[k] * q[k];
        const beta = rhoHist[i] * dot;
        for (let k = 0; k < D; k++) q[k] += si[k] * (alpha[i] - beta);
      }

      // Clamp max per-atom displacement to `maxStep`
      let maxDisp = 0;
      for (let i = 0; i < N; i++) {
        const dn = Math.hypot(q[3 * i], q[3 * i + 1], q[3 * i + 2]);
        if (dn > maxDisp) maxDisp = dn;
      }
      let scale = maxDisp > maxStep ? maxStep / maxDisp : 1.0;

      // Fast eInt backtracking safeguard with close-contact & finiteness guards.
      // Saves forward activations so accepted steps skip a duplicate forward pass.
      xOld.set(x);
      let stepAccepted = false;
      let nextP = 0;
      let nextEInt = eInt;
      let nextERef = eRef;
      for (let bt = 0; bt < 8; bt++) {
        for (let k = 0; k < D; k++) xTry[k] = xOld[k] - scale * q[k];
        if (!minPairDistOk(xTry, 0.65)) { scale *= 0.5; continue; }
        const trial = this.forwardCore(z, xTry, charge, true);
        if (Number.isFinite(trial.eInt) && trial.eInt <= eInt + 0.05) {
          stepAccepted = true;
          nextP = trial.P;
          nextEInt = trial.eInt;
          nextERef = trial.eRef;
          break;
        }
        scale *= 0.5;
      }
      if (!stepAccepted) {
        // Fall back to a conservative steepest-descent probe if L-BFGS history stalled
        sHist.length = 0; yHist.length = 0; rhoHist.length = 0;
        let maxF = 0;
        for (let i = 0; i < N; i++) {
          const fn = Math.hypot(fCur[3 * i], fCur[3 * i + 1], fCur[3 * i + 2]);
          if (fn > maxF) maxF = fn;
        }
        let sdScale = Math.min(0.02, maxStep / Math.max(maxF, 1e-8));
        let fbAccepted = false;
        for (let bt = 0; bt < 6; bt++) {
          for (let k = 0; k < D; k++) xTry[k] = xOld[k] + sdScale * fCur[k];
          if (minPairDistOk(xTry, 0.65)) {
            const fb = this.forwardCore(z, xTry, charge, true);
            if (Number.isFinite(fb.eInt) && fb.eInt <= eInt + 0.05) {
              nextP = fb.P;
              nextEInt = fb.eInt;
              nextERef = fb.eRef;
              fbAccepted = true;
              break;
            }
          }
          sdScale *= 0.5;
        }
        if (!fbAccepted) break;
      }

      x.set(xTry);
      this.backwardFromSaved(z, nextP, fNew);
      const mfNew = maxAtomForce(fNew);
      if (!Number.isFinite(mfNew)) {
        // Reject non-finite force state and restore last valid geometry cleanly.
        x.set(xOld);
        break;
      }
      const sVec = new Float64Array(D), yVec = new Float64Array(D);
      let sy = 0;
      for (let k = 0; k < D; k++) {
        sVec[k] = x[k] - xOld[k];
        yVec[k] = (-fNew[k]) - (-fCur[k]);
        sy += sVec[k] * yVec[k];
      }
      if (sy > 1e-10 && stepAccepted) {
        if (sHist.length >= mHist) { sHist.shift(); yHist.shift(); rhoHist.shift(); }
        sHist.push(sVec); yHist.push(yVec); rhoHist.push(1 / sy);
      } else {
        sHist.length = 0; yHist.length = 0; rhoHist.length = 0;
      }
      fCur.set(fNew);
      eInt = nextEInt;
      eRef = nextERef;
      mf = mfNew;
    }

    return {
      positions: x,
      interactionEnergyKcal: eInt,
      totalEnergyKcal: eInt + eRef,
      maxForceKcalPerA: mf,
      steps: step,
      converged: mf <= fmax,
    };
  }
}
