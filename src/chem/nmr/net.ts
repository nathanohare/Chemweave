// The phase 2 shift networks (public/nmr/nmr-net.dat, from scripts/nmr/train_net.py and
// export_net.py), run in plain TypeScript: a few small matrix products per atom, no runtime.
// Several networks trained with different seeds give a mean and, from their spread, an error bar.

import type { EnvGraph } from './env';
import { atomBlockSizes, atomDim, type FeatureSet, graphFeatures, NET_SOLVENTS, solventIndex } from './features';
import { hasC13Signal, type AtomShifts, type Nucleus, type ShiftHit } from './lookup';

interface TensorInfo { name: string; shape: number[]; offset: number }
/** How the lookup and the networks are weighed (scripts/nmr/blend_tune.py), and the error bar. */
export interface BlendParams { g: [number, number, number]; b: number; d: number; calib?: { c0: number; c1: number } }

/**
 * features: the graph feature set (features.ts; 2 adds stereochemistry). outputs: per atom 2 (13C,
 * 1H) or 3, where the third gives the gap between the two protons of a CH2: gap = 1H scale x softplus.
 */
interface Header { blend?: Record<Nucleus, BlendParams> | null; version: number; features?: FeatureSet; outputs?: number; models: { hidden: number; layers: number; tensors: TensorInfo[] }[]; norm: Record<Nucleus, [number, number]>; solvents: string[] }

/** A dense layer: out = W x + b, with W stored rows = outputs. */
interface Dense { w: Float32Array; b: Float32Array | null; out: number; inp: number }

interface Model { hidden: number; inp: Dense; msg: Dense[]; bond: Float32Array[]; self: Dense[]; agg: Dense[]; o1: Dense; o2: Dense }

/** Per atom: the ensemble mean and standard deviation for 13C and for the attached 1H, and for a CH2
 * the gap between its two protons (NaN when the networks don't predict one). */
export interface NetShift { c13: number; c13sd: number; h1: number; h1sd: number; h1gap: number }

function half(u: Uint16Array): Float32Array {
  const out = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) {
    const h = u[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
    out[i] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return out;
}

function dense(x: Float32Array, n: number, d: Dense): Float32Array {
  const y = new Float32Array(n * d.out);
  const { w, b, inp, out } = d;
  // four atoms at a time, so each weight row is read once for all four (about 2x faster for wide nets)
  let a = 0;
  for (; a + 4 <= n; a += 4) {
    const x0 = a * inp, x1 = x0 + inp, x2 = x1 + inp, x3 = x2 + inp;
    for (let o = 0; o < out; o++) {
      const b0 = b ? b[o] : 0;
      let s0 = b0, s1 = b0, s2 = b0, s3 = b0;
      const wo = o * inp;
      for (let i = 0; i < inp; i++) {
        const wi = w[wo + i];
        s0 += wi * x[x0 + i]; s1 += wi * x[x1 + i]; s2 += wi * x[x2 + i]; s3 += wi * x[x3 + i];
      }
      y[a * out + o] = s0; y[(a + 1) * out + o] = s1; y[(a + 2) * out + o] = s2; y[(a + 3) * out + o] = s3;
    }
  }
  for (; a < n; a++) {
    const xo = a * inp, yo = a * out;
    for (let o = 0; o < out; o++) {
      let s = b ? b[o] : 0;
      const wo = o * inp;
      for (let i = 0; i < inp; i++) s += w[wo + i] * x[xo + i];
      y[yo + o] = s;
    }
  }
  return y;
}

const softplus = (z: number) => (z > 20 ? z : Math.log1p(Math.exp(z)));
const relu = (x: Float32Array) => { for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0; return x; };

export class ShiftNet {
  private readonly head: Header;
  private readonly models: Model[];

  constructor(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'NMRN') throw new Error('Not an NMR shift network');
    const len = dv.getUint32(8, true);
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, len))) as Header;
    if (this.head.version !== 1 && this.head.version !== 2) throw new Error(`NMR shift network version ${this.head.version} is not supported`);
    let base = 12 + len;
    base += (8 - (base % 8)) % 8;
    this.models = this.head.models.map((m) => {
      const t = new Map(m.tensors.map((x) => [x.name, x]));
      const get = (name: string) => {
        const x = t.get(name);
        if (!x) throw new Error(`NMR shift network is missing ${name}`);
        const n = x.shape.reduce((a, b) => a * b, 1);
        return { a: half(new Uint16Array(buf.slice(base + x.offset, base + x.offset + 2 * n))), shape: x.shape };
      };
      const lin = (p: string, bias = true): Dense => {
        const w = get(`${p}.weight`);
        return { w: w.a, b: bias ? get(`${p}.bias`).a : null, out: w.shape[0], inp: w.shape[1] };
      };
      const ks = Array.from({ length: m.layers }, (_, k) => k);
      return {
        hidden: m.hidden, inp: lin('inp'), msg: ks.map((k) => lin(`msg.${k}`)), bond: ks.map((k) => get(`bond.${k}.weight`).a),
        self: ks.map((k) => lin(`self_.${k}`)), agg: ks.map((k) => lin(`agg.${k}`, false)), o1: lin('o1'), o2: lin('o2'),
      };
    });
  }

  get size(): number { return this.models.length; }

  private run(m: Model, x: Float32Array, n: number, bonds: [number, number, number][]): Float32Array {
    const H = m.hidden;
    let h = relu(dense(x, n, m.inp));
    for (let k = 0; k < m.msg.length; k++) {
      const mh = dense(h, n, m.msg[k]);
      const agg = new Float32Array(n * H);
      const e = m.bond[k];
      for (const [u, v, t] of bonds) {
        for (const [s, d] of [[u, v], [v, u]]) {
          for (let c = 0; c < H; c++) { const val = mh[s * H + c] + e[t * H + c]; if (val > 0) agg[d * H + c] += val; }
        }
      }
      const a = dense(h, n, m.self[k]), b = dense(agg, n, m.agg[k]);
      for (let i = 0; i < h.length; i++) { const z = a[i] + b[i]; if (z > 0) h[i] += z; }
    }
    return dense(relu(dense(h, n, m.o1)), n, m.o2);
  }

  /** Shifts for every atom of a structure in a solvent (any name; unknown solvents count as "other"). */
  predict(g: EnvGraph, solvent: string | null): NetShift[] {
    const v = this.head.features ?? 1;
    const f = graphFeatures(g, v);
    const n = g.atoms.length;
    const sizes = atomBlockSizes(v);
    const AD = atomDim(v), D = AD + NET_SOLVENTS.length + 1;
    const x = new Float32Array(n * D);
    const si = solventIndex(solvent);
    f.atoms.forEach((a, i) => {
      let off = 0;
      a.forEach((v, j) => { x[i * D + off + v] = 1; off += sizes[j]; });
      x[i * D + AD + si] = 1;
    });
    const [cm, cs] = this.head.norm['13C'], [hm, hs] = this.head.norm['1H'];
    const outs = this.models.map((m) => this.run(m, x, n, f.bonds));
    const k = this.head.outputs ?? 2;
    return Array.from({ length: n }, (_, i) => {
      const c = outs.map((o) => o[k * i] * cs + cm), h = outs.map((o) => o[k * i + 1] * hs + hm);
      const mean = (v: number[]) => v.reduce((t, z) => t + z, 0) / v.length;
      const sd = (v: number[]) => { const mu = mean(v); return Math.sqrt(v.reduce((t, z) => t + (z - mu) ** 2, 0) / Math.max(1, v.length - 1)); };
      const gap = k >= 3 ? mean(outs.map((o) => hs * softplus(o[k * i + 2]))) : NaN;
      return { c13: mean(c), c13sd: sd(c), h1: mean(h), h1sd: sd(h), h1gap: gap };
    });
  }

  /**
   * Blends the networks into the lookup's predictions (inverse-variance weights tuned on held-out
   * papers). The value and its error bar change; the lookup's radius and count stay for the chip.
   */
  apply(g: EnvGraph, shifts: AtomShifts[], solvent: string | null): void {
    blendNet(this.head.blend ?? null, g, shifts, this.predict(g, solvent));
  }

  /** How this file weighs the lookup against the networks (sent along with background predictions). */
  get blend(): NetBlend { return this.head.blend ?? null; }
}

export type NetBlend = Record<Nucleus, BlendParams> | null;

/**
 * Blends network shifts (`net`, from {@link ShiftNet.predict}, here or in the background worker)
 * into the lookup's predictions: inverse-variance weights tuned on held-out papers. The value and
 * its error bar change; the lookup's radius and count stay for the chip.
 */
export function blendNet(blend: NetBlend, g: EnvGraph, shifts: AtomShifts[], net: NetShift[]): void {
  // An isocyanide's carbon and the one on its N: the networks, which saw next to none, give them a nitrile's shifts (118 and 24 ppm for benzyl
  // isocyanide, measured 157.7 and 45.1, NMRShiftDB2 74193), so the lookup's are kept (for the carbons only: it has too few of the protons)
  const lookedUp = new Map<number, number>();
  for (const { u, v, o } of g.bonds) for (const [c, x] of [[u, v], [v, u]]) {
    if (o !== 3 || g.atoms[c].el !== 'C' || g.atoms[c].q !== -1 || g.atoms[x].el !== 'N' || g.atoms[x].q !== 1) continue;
    lookedUp.set(c, 0);
    for (const b of g.bonds) if (b.o === 1 && (b.u === x || b.v === x)) lookedUp.set(b.u === x ? b.v : b.u, 1);
  }
  const keeps = (i: number, hit: ShiftHit | null): boolean => !!hit && hit.radius >= (lookedUp.get(i) ?? Infinity);
  shifts.forEach((s, i) => {
    const n = net[i];
    if (!n) return;
    if (s.c13 !== undefined && hasC13Signal(g.atoms[i]) && !keeps(i, s.c13)) s.c13 = blendOne(blend, '13C', s.c13, n.c13, n.c13sd);
    if (g.atoms[i].h > 0) s.h1 = blendOne(blend, '1H', s.h1, n.h1, n.h1sd);
    if (g.atoms[i].el === 'C' && g.atoms[i].h === 2 && Number.isFinite(n.h1gap)) s.h1gap = n.h1gap;
  });
}

function blendOne(blend: NetBlend, nuc: Nucleus, look: ShiftHit | null, mean: number, sd: number): ShiftHit {
  const p = blend?.[nuc] ?? { g: [1e6, 1e6, 1e6], b: 0, d: 0 };
  const base = nuc === '13C' ? 2.0 : 0.17; // blend_tune.py BASE
  const sn = base * (1 + (p.d * sd) / base);
  let value = mean;
  if (look) {
    const grp = look.radius >= 4 ? 2 : look.radius >= 2 ? 1 : 0;
    const sl = base * p.g[grp] + p.b * look.spread;
    const wl = 1 / sl ** 2, wn = 1 / sn ** 2;
    value = (look.value * wl + mean * wn) / (wl + wn);
  }
  const spread = p.calib ? p.calib.c0 + p.calib.c1 * sd : look?.spread ?? base;
  return { value, spread, radius: look?.radius ?? 0, n: look?.n ?? 0 };
}
