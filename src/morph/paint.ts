// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// Painting one frame: strokes are cut back at the labels, double bonds' second lines are placed
// off the trimmed bond, bonds passing behind others get their gaps from the live geometry (so a
// crossing that exists only mid-step is drawn right), and wedges, hashes and labels are drawn
// the way the still drawing draws them.

import type { Rect, Vec } from '../geom';
import { keepSome, perp } from '../geom';
import { traceHDot } from '../render/atom-marks';
import { endTip, joinWideEnds, LINE_MITRE_LIMIT, meetBeside, type EndJoin, type WideEnd } from '../render/bond-joins';
import { chargeCut } from '../render/renderer';
import { circleIn, ellipseArc } from '../chem/aromatic';
import { bondEndPrefs } from '../style';
import { frame, insetAt, type FrameData, type FrameOptions, type Stroke } from './frame';
import { marksAlong, type BondLook, type MScene, type MStyle, type RGB } from './scene';
import { inkCut } from '../chem/label-ink';
import type { Mapping } from './mapping';

/** Pairs of bonds whose front-to-back order changes, and when to swap them (out of any crossing). */
export type Swaps = Map<string, [number, string, string]>;

const pairKey = (a: string, b: string) => (a < b ? a + '\u0000' + b : b + '\u0000' + a);

/** Where segments p→q and r→s cross (fractions along each, and the sine of the angle), or null. */
function crossAt(p: Vec, q: Vec, r: Vec, s: Vec): { t: number; u: number; sin: number } | null {
  const d1 = { x: q.x - p.x, y: q.y - p.y }, d2 = { x: s.x - r.x, y: s.y - r.y };
  const den = d1.x * d2.y - d1.y * d2.x;
  const l1 = Math.hypot(d1.x, d1.y), l2 = Math.hypot(d2.x, d2.y);
  if (Math.abs(den) < 1e-9 * l1 * l2) return null;
  const t = ((r.x - p.x) * d2.y - (r.y - p.y) * d2.x) / den;
  const u = ((r.x - p.x) * d1.y - (r.y - p.y) * d1.x) / den;
  if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) return null;
  return { t, u, sin: Math.abs(den) / (l1 * l2) };
}

/** Does segment a come within `th` of segment b anywhere (sampled)? */
function overlaps(a0: Vec, a1: Vec, b0: Vec, b1: Vec, th: number): boolean {
  const ex = b1.x - b0.x, ey = b1.y - b0.y, L2 = ex * ex + ey * ey;
  const L = Math.hypot(a1.x - a0.x, a1.y - a0.y);
  if (L < 1e-9 || L2 < 1e-12) return false;
  if (Math.min(a0.x, a1.x) - th > Math.max(b0.x, b1.x) || Math.max(a0.x, a1.x) + th < Math.min(b0.x, b1.x)) return false;
  if (Math.min(a0.y, a1.y) - th > Math.max(b0.y, b1.y) || Math.max(a0.y, a1.y) + th < Math.min(b0.y, b1.y)) return false;
  const n = Math.max(24, Math.ceil(L / 0.25));
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const px = a0.x + f * (a1.x - a0.x), py = a0.y + f * (a1.y - a0.y);
    const u = Math.max(0, Math.min(1, ((px - b0.x) * ex + (py - b0.y) * ey) / L2));
    if (Math.hypot(px - (b0.x + u * ex), py - (b0.y + u * ey)) <= th) return true;
  }
  return false;
}

/** Pairs of groups planSwaps follows through a clip, at most: far more than a drawing that can be read has. The swaps of the rest stay where their depths cross. */
const MOST_FOLLOWED = 2_000_000;

/**
 * Depth is discrete, so when two bonds change places the swap would land wherever the numbers
 * happen to cross, often mid-crossing, and the gap would flicker between them. Each swap is
 * moved to the first moment the two are clear of each other.
 */
export function planSwaps(A: MScene, B: MScene, M: Mapping, ts: number[], opt: FrameOptions): Swaps {
  const margin = A.style.marginWidth;
  const frames = ts.map((t) => {
    const vis = new Map<string, Stroke[]>();
    for (const l of frame(A, B, M, t, opt).lines) if (l.alpha > 0.5) { const g = vis.get(l.grp); if (g) g.push(l); else vis.set(l.grp, [l]); }
    return [t, vis] as const;
  });
  // Only pairs of groups that come near each other at some moment can need a swap (one is moved
  // only where they overlap): each group's box over the whole clip, grown by half its widest line
  // and half the margin, and only pairs whose boxes meet are followed (review F651).
  const reach = new Map<string, [number, number, number, number]>();
  for (const [, vis] of frames) {
    for (const [g, ls] of vis) {
      let b = reach.get(g);
      if (!b) reach.set(g, (b = [Infinity, Infinity, -Infinity, -Infinity]));
      for (const l of ls) {
        const e = l.w / 2 + margin / 2;
        b[0] = Math.min(b[0], l.p0.x - e, l.p1.x - e); b[1] = Math.min(b[1], l.p0.y - e, l.p1.y - e);
        b[2] = Math.max(b[2], l.p0.x + e, l.p1.x + e); b[3] = Math.max(b[3], l.p0.y + e, l.p1.y + e);
      }
    }
  }
  const gs = [...reach.keys()].sort();
  const boxes = gs.map((g) => reach.get(g)!);
  // (by left edge, so each group is tried only against those that start before it ends)
  const byLeft = gs.map((_, i) => i).sort((a, b) => boxes[a][0] - boxes[b][0]);
  // (each group's depth at each moment, NaN when it isn't drawn, and its least and greatest: a pair whose depths never meet
  // keeps its order, and needs no following. Pairs are met one at a time and never all kept: a drawing piled on itself has millions)
  const depth = gs.map((g) => Float64Array.from(frames, ([, vis]) => vis.get(g)?.[0].z ?? NaN));
  const range = depth.map((zs) => zs.reduce<[number, number]>(([lo, hi], z) => (Number.isNaN(z) ? [lo, hi] : [Math.min(lo, z), Math.max(hi, z)]), [Infinity, -Infinity]));
  const found: [string, string, [number, string, string]][] = [];
  let followed = 0;
  /** What moves the swap of groups i and j (by their place in `gs`), if anything does. */
  const follow = (i: number, j: number): void => {
    const zi = depth[i], zj = depth[j];
    let first = -1, last = -1, nat = -1;
    for (let f = 0; f < zi.length; f++) {
      if (Number.isNaN(zi[f]) || Number.isNaN(zj[f])) continue;
      if (first < 0) first = f;
      else if (nat < 0 && zi[f] > zj[f] !== zi[first] > zj[first]) nat = f;
      last = f;
    }
    if (nat < 0) return;
    const g1 = gs[i], g2 = gs[j], s0 = zi[first] > zj[first], s1 = zi[last] > zj[last];
    const over = (f: number): boolean => {
      const a = frames[f][1].get(g1), b = frames[f][1].get(g2);
      if (!a || !b || a[0].ends.some((e) => b[0].ends.includes(e))) return false;
      return a.some((x) => b.some((y) => overlaps(x.p0, x.p1, y.p0, y.p1, x.w / 2 + y.w / 2 + margin)));
    };
    if (!over(nat)) return;
    let k = nat;
    while (k + 1 < frames.length && over(k + 1)) k++;
    if (k + 1 < frames.length) k++;
    else {
      k = nat;
      while (k - 1 >= 0 && over(k - 1)) k--;
    }
    found.push([g1, g2, [frames[k][0], s0 ? g1 : g2, s1 ? g1 : g2]]);
  };
  for (let x = 0; x < byLeft.length && followed < MOST_FOLLOWED; x++) {
    const i = byLeft[x], bi = boxes[i], [lo, hi] = range[i];
    for (let y = x + 1; y < byLeft.length && followed < MOST_FOLLOWED; y++) {
      const j = byLeft[y], bj = boxes[j];
      if (bj[0] > bi[2]) break;
      if (range[j][0] > hi || range[j][1] < lo || bj[1] > bi[3] || bi[1] > bj[3]) continue;
      // (one depth throughout, and the same)
      if (lo === hi && range[j][0] === range[j][1]) continue;
      followed++;
      follow(Math.min(i, j), Math.max(i, j));
    }
  }
  found.sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0));
  return new Map(found.map(([g1, g2, swap]) => [pairKey(g1, g2), swap]));
}

// Least share of a bond that must survive its crossing gaps; shortest piece a gap may leave; most
// pieces one bond may be cut into and still read as one bond.
const MIN_SURVIVING = 0.2;
const MIN_PIECE = 2.5;
const MAX_PIECES = 2;
const MIN_FRAGMENT = 1.5;

type Piece = [Vec, Vec, number];

/** Cut arc-length intervals out of p0→p1; the pieces left. */
function punch(p0: Vec, p1: Vec, cuts: [number, number][]): [Vec, Vec][] {
  const L = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (L < 1e-9) return [];
  let keep: [number, number][] = [[0, L]];
  for (const [lo, hi] of cuts) {
    const nxt: [number, number][] = [];
    for (const [a, b] of keep) {
      if (lo <= a && hi >= b) continue;
      if (hi <= a || lo >= b) { nxt.push([a, b]); continue; }
      if (lo > a) nxt.push([a, lo]);
      if (hi < b) nxt.push([hi, b]);
    }
    keep = nxt;
  }
  const ux = (p1.x - p0.x) / L, uy = (p1.y - p0.y) / L;
  return keep.filter(([a, b]) => b - a > 1e-6).map(([a, b]) => [{ x: p0.x + a * ux, y: p0.y + a * uy }, { x: p0.x + b * ux, y: p0.y + b * uy }]);
}

/** The widest gaps one bond is tried with, at most: a bond with more bonds over it is under a pile that no gap would sort out. */
const MOST_CUTS = 200;
/** The gaps of a bond that are given up one at a time. */
const FEW_CUTS = 16;
/** The widest gaps of a bond, widest first. */
const widestCuts = (cuts: readonly [number, number][]): [number, number][] => [...cuts].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, MOST_CUTS);

/**
 * Cut the crossing gaps, giving a gap up only where the bond would stop reading as one bond (too
 * little left, or diced into too many pieces); the narrowest gap goes first. A piece near the
 * length that stops reading as a bond fades rather than blinking off between frames.
 */
function punchSurviving(p0: Vec, p1: Vec, cuts: [number, number][], w: number, labelled: [boolean, boolean], whole: boolean): Piece[] {
  const full = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (!cuts.length || full < 1e-9) return [[p0, p1, 1]];
  const pieces = (cs: [number, number][]): Piece[] => {
    const thr = whole ? Math.max(MIN_PIECE, MIN_FRAGMENT * w) : Math.max(MIN_FRAGMENT * w, 0.4);
    const kept: Piece[] = [];
    for (const [a, b] of punch(p0, p1, cs)) {
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const atLabel = (labelled[0] && Math.hypot(a.x - p0.x, a.y - p0.y) < 1e-6) || (labelled[1] && Math.abs(Math.hypot(b.x - p0.x, b.y - p0.y) - full) < 1e-6);
      // (a scrap beside a label, under two line widths, would show as a dot)
      if ((atLabel && L >= 2 * w) || L >= thr) kept.push([a, b, 1]);
      else if (L > 0.1 * thr) kept.push([a, b, L / thr]);
    }
    return kept;
  };
  const cs = widestCuts(cuts);
  /** The bond with its `n` widest gaps, or null where it stops reading as one bond. */
  const withCuts = (n: number): Piece[] | null => {
    const sg = pieces(cs.slice(0, n));
    const tot = sg.reduce((s, [a, b, wt]) => s + Math.hypot(b.x - a.x, b.y - a.y) * wt, 0);
    return sg.length && (!whole || sg.length <= MAX_PIECES) && tot >= MIN_SURVIVING * full ? sg : null;
  };
  // (one gap fewer at a time for the few an ordinary drawing has; how many of a pile's can stay is found by halving first)
  let n = cs.length;
  if (n > FEW_CUTS && !withCuts(n)) {
    let fits = 0;
    while (n - fits > 1) { const mid = (fits + n) >> 1; if (withCuts(mid)) fits = mid; else n = mid; }
    n = fits;
  }
  for (; n > 0; n--) { const sg = withCuts(n); if (sg) return sg; }
  return [[p0, p1, 1]];
}

const rgba = (c: RGB, a: number) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Paint frame data (in document points, with the context's transform). */
export function paintFrame(ctx: Ctx, F: FrameData, style: MStyle, t: number, swaps?: Swaps): void {
  const margin = style.marginWidth;
  // ---- trim at the labels
  interface Raw extends Stroke { trimmed: [Vec, Vec]; labelled: [boolean, boolean]; atoms: [Vec, Vec] }
  const raw: Raw[] = [];
  for (const ln of F.lines) {
    let [p0, p1] = ln.base ?? [ln.p0, ln.p1];
    const at0 = p0, at1 = p1;
    let t0 = 0, t1 = 0;
    ln.ends.slice(0, 2).forEach((k, i) => {
      const bx = F.boxes.get(k);
      if (!bx || bx.alpha <= 0.01 || ln.placed) return;
      // the letters grow out of the atom with the label's opacity, so the bond end travels smoothly;
      // a bond fading in or out stops at the full label, as it is drawn at its own end
      const la = ln.whole ? 1 : Math.min(1, Math.max(0, bx.alpha));
      const anchor = i === 0 ? at0 : at1, far = i === 0 ? at1 : at0;
      const ink = la === 1 ? bx.ink : bx.ink.map((k) => k.map((v, j) => { const o = j % 2 ? anchor.y : anchor.x; return o + la * (v - o); }));
      const e = inkCut(anchor, far, ink, la * roomAt(ln, i === 0 ? 0 : 1, bx.margin));
      if (i === 0) t0 = e; else t1 = e;
    });
    [t0, t1] = keepSome(t0, t1);
    const d = { x: p1.x - p0.x, y: p1.y - p0.y };
    [p0, p1] = [{ x: p0.x + d.x * t0, y: p0.y + d.y * t0 }, { x: p1.x - d.x * t1, y: p1.y - d.y * t1 }];
    const shown = (k: string | undefined) => k !== undefined && (F.boxes.get(k)?.alpha ?? 0) > (ln.whole ? 0.01 : 0.45);
    const labelled: [boolean, boolean] = [shown(ln.ends[0]), shown(ln.ends[1])];
    let q0 = p0, q1 = p1;
    if (ln.inner) {
      // the second line, off the trimmed bond, stopping short of the bonds at each end
      const L = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      if (L < 1e-9) continue;
      const n = { x: -(p1.y - p0.y) / L, y: (p1.x - p0.x) / L };
      const off = ln.inner.off;
      const far = ln.inner.off1 ?? off;
      q0 = { x: p0.x + off * n.x, y: p0.y + off * n.y };
      q1 = { x: p1.x + far * n.x, y: p1.y + far * n.y };
      if (far !== off) {
        // (a crossed line leaves a label at a slant, so it is stopped at its letters again)
        const a = q0, b = q1;
        let u = 0, v = 0;
        if (labelled[0]) { const bx = F.boxes.get(ln.ends[0])!; u = inkCut(a, b, bx.ink, roomAt(ln, 0, bx.margin)); }
        if (labelled[1]) { const bx = F.boxes.get(ln.ends[1])!; v = inkCut(b, a, bx.ink, roomAt(ln, 1, bx.margin)); }
        // (as far as it slants: crossed lines on their way to level ones)
        const k = Math.min(1, Math.abs(far - off) / (ln.look?.gap || style.gap));
        [u, v] = keepSome(u * k, v * k);
        q0 = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
        q1 = { x: b.x + (a.x - b.x) * v, y: b.y + (a.y - b.y) * v };
      }
      const { nbrs, trim = 1, meet = 0 } = ln.inner;
      const s0 = q0, s1 = q1;
      if (nbrs && trim > 0) {
        const side = Math.sign(off + far) || 1;
        const g = Math.abs(off + far) / 2;
        // (back only as far as the bond beside it on that side, so a free end is full length)
        const u = labelled[0] ? 0 : trim * Math.min(g * insetAt(at0, at1, side, nbrs[0]), L * 0.3);
        const v = labelled[1] ? 0 : trim * Math.min(g * insetAt(at1, at0, -side, nbrs[1]), L * 0.3);
        const ux = (p1.x - p0.x) / L, uy = (p1.y - p0.y) / L;
        q0 = { x: q0.x + ux * u, y: q0.y + uy * u };
        q1 = { x: q1.x - ux * v, y: q1.y - uy * v };
      }
      if (nbrs && meet > 0) {
        // one of a centred pair, carried in to meet the bond beside it at a bare atom
        const l = Math.hypot(s1.x - s0.x, s1.y - s0.y) || 1, dir = { x: (s1.x - s0.x) / l, y: (s1.y - s0.y) / l };
        const m0 = labelled[0] ? null : meetBeside(at0, s0, dir, nbrs[0]);
        const m1 = labelled[1] ? null : meetBeside(at1, s1, { x: -dir.x, y: -dir.y }, nbrs[1]);
        if (m0) q0 = { x: q0.x + (m0.x - s0.x) * meet, y: q0.y + (m0.y - s0.y) * meet };
        if (m1) q1 = { x: q1.x + (m1.x - s1.x) * meet, y: q1.y + (m1.y - s1.y) * meet };
      }
    }
    // a line that would run under a charge starts past it
    const g0 = F.boxes.get(ln.ends[0])?.sign, g1 = F.boxes.get(ln.ends[1])?.sign;
    if (g0 || g1) {
      const [u, v] = keepSome(g0 ? chargeCut(q0, q1, g0) * g0.alpha : 0, g1 ? chargeCut(q1, q0, g1) * g1.alpha : 0);
      const a = q0, b = q1;
      q0 = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      q1 = { x: b.x + (a.x - b.x) * v, y: b.y + (a.y - b.y) * v };
    }
    if (Math.hypot(q1.x - q0.x, q1.y - q0.y) < 1e-6) continue;
    raw.push({ ...ln, p0: q0, p1: q1, trimmed: [p0, p1], labelled, atoms: [at0, at1] });
  }

  // ---- crossing gaps: the bond in front cuts the one behind
  const half = margin + style.lineWidth;
  const cuts: [number, number][][] = raw.map(() => []);
  // (two lines can only cross where their boxes meet: tested first, before any lookup; review F652)
  const boxes = raw.map((r) => [Math.min(r.p0.x, r.p1.x), Math.min(r.p0.y, r.p1.y), Math.max(r.p0.x, r.p1.x), Math.max(r.p0.y, r.p1.y)]);
  const anySwaps = !!swaps?.size;
  for (let i = 0; i < raw.length; i++) for (let j = i + 1; j < raw.length; j++) {
    const bi0 = boxes[i], bj0 = boxes[j];
    if (bi0[0] > bj0[2] || bj0[0] > bi0[2] || bi0[1] > bj0[3] || bj0[1] > bi0[3]) continue;
    const r = raw[i], s = raw[j];
    if (r.grp === s.grp || r.ends.some((e) => s.ends.includes(e))) continue;
    const sched = anySwaps ? swaps!.get(pairKey(r.grp, s.grp)) : undefined;
    let bi: number, fi: number;
    if (sched) { const front = t < sched[0] ? sched[1] : sched[2]; [bi, fi] = r.grp === front ? [j, i] : [i, j]; } else if (r.z < s.z) [bi, fi] = [i, j];
    else [bi, fi] = [j, i];
    if (raw[fi].alpha <= 0.5) continue;
    const back = raw[bi], front = raw[fi];
    const c = crossAt(back.p0, back.p1, front.p0, front.p1);
    if (!c) continue;
    const L = Math.hypot(back.p1.x - back.p0.x, back.p1.y - back.p0.y);
    const h = half / Math.max(0.35, c.sin);
    cuts[bi].push([c.t * L - h, c.t * L + h]);
    // (a pile of thousands of bonds keeps no more than are tried)
    if (cuts[bi].length >= 5 * MOST_CUTS) cuts[bi] = widestCuts(cuts[bi]);
  }

  // ---- bold bonds' ends and wedges' wide ends mitred into the other bonds at a bare atom (as the still drawing joins them)
  const joins = boldJoins(raw);

  // ---- draw, back to front
  const order = raw.map((_, i) => i).sort((a, b) => raw[a].z - raw[b].z);
  ctx.lineJoin = 'round';
  for (const i of order) {
    const r = raw[i];
    const st = r.stereo;
    const look = r.look ?? plainLook(style, r.w);
    const whole = st?.display !== 'dash' && st?.display !== 'ionic';
    const segs = punchSurviving(r.p0, r.p1, cuts[i], r.w, r.labelled, whole);
    if (!segs.length) continue;
    if (st?.display === 'bold') { fillBand(ctx, r, segs, joins[i], r.w / 2, r.w / 2); continue; }
    if (st?.display === 'wedge') {
      const wide = look.wedge / 2, thin = look.line / 2, first = !narrowLast(r);
      fillBand(ctx, r, segs, joins[i], first ? thin : wide, first ? wide : thin);
      continue;
    }
    if (st) { drawStereo(ctx, r, segs, look); continue; }
    ctx.lineCap = r.dashed ? 'butt' : 'round';
    ctx.lineWidth = r.w;
    ctx.setLineDash(r.dashed ? [look.line * 2.2, look.line * 2.2] : []);
    for (const [a, b, wt] of segs) {
      ctx.strokeStyle = rgba(r.color, r.alpha * wt);
      ctx.beginPath();
      const [u, v] = r.dashFromEnd ? [b, a] : [a, b];
      ctx.moveTo(u.x, u.y);
      ctx.lineTo(v.x, v.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // ---- aromatic circles
  for (const ring of F.rings) {
    const c = circleIn(ring.pts);
    if (ring.edges) {
      // each stretch in the color of the bond it faces
      ctx.lineCap = 'butt';
      ring.edges.forEach((e, k) => {
        const p = ring.pts[k], q = ring.pts[(k + 1) % ring.pts.length];
        ctx.strokeStyle = rgba(e.color, ring.alpha);
        ctx.lineWidth = e.w;
        ctx.beginPath();
        if (c.ellipse) ellipseArc(c.center, c.ellipse, p, q).forEach((v, n) => (n ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        else {
          const a0 = Math.atan2(p.y - c.center.y, p.x - c.center.x), a1 = Math.atan2(q.y - c.center.y, q.x - c.center.x);
          // (the short way round)
          ctx.arc(c.center.x, c.center.y, c.radius, a0, a1, Math.sin(a1 - a0) < 0);
        }
        ctx.stroke();
      });
      continue;
    }
    ctx.strokeStyle = rgba(ring.color, ring.alpha);
    ctx.lineWidth = ring.w;
    ctx.beginPath();
    if (c.ellipse) {
      const n = 48;
      for (let k = 0; k <= n; k++) {
        const ph = (2 * Math.PI * k) / n, [a, b, cc, d] = c.ellipse.m, rr = c.ellipse.r;
        const x = c.center.x + rr * (a * Math.cos(ph) + b * Math.sin(ph)), y = c.center.y + rr * (cc * Math.cos(ph) + d * Math.sin(ph));
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
    } else ctx.arc(c.center.x, c.center.y, c.radius, 0, 2 * Math.PI);
    ctx.stroke();
  }

  // ---- arcs along open ligands (an allyl's)
  for (const arc of F.arcs) {
    const [s0] = arc.stretches;
    const alike = arc.stretches.every((s) => s.w === s0.w && s.color.every((c, i) => c === s0.color[i]));
    // (in one color, a single path, so a fading arc has no darker spots where its stretches meet)
    ctx.lineCap = alike ? 'round' : 'butt';
    for (const part of alike ? [{ ...s0, curves: arc.stretches.flatMap((s) => s.curves) }] : arc.stretches) {
      if (!part.curves.length) continue;
      ctx.strokeStyle = rgba(part.color, arc.alpha);
      ctx.lineWidth = part.w;
      ctx.beginPath();
      part.curves.forEach((q, k) => { if (!k) ctx.moveTo(q.from.x, q.from.y); ctx.quadraticCurveTo(q.ctrl.x, q.ctrl.y, q.to.x, q.to.y); });
      ctx.stroke();
    }
  }

  // ---- ring-fusion Hs on their atoms
  for (const m of F.marks) {
    ctx.fillStyle = rgba(m.color, m.alpha);
    ctx.beginPath();
    traceHDot(ctx, m.kind, m.at, m.lw, m.over);
    ctx.fill();
  }

  // ---- labels and charges, over the bonds
  ctx.textBaseline = 'alphabetic';
  let font = '';
  for (const tx of F.texts) {
    if (tx.alpha <= 0.004) continue;
    const f = `${tx.italic ? 'italic ' : ''}${tx.bold ? 'bold ' : ''}${tx.size}px ${tx.font ?? style.font}`;
    if (f !== font) { ctx.font = f; font = f; }
    ctx.fillStyle = rgba(tx.color, tx.alpha);
    ctx.fillText(tx.text, tx.x, tx.y);
    if (tx.underline) ctx.fillRect(tx.x, tx.y + tx.size * 0.12, ctx.measureText(tx.text).width, Math.max(0.5, tx.size * 0.06));
  }
}

/** Two points the same (an atom shared by two bonds sits at one place in a frame). */
const same = (a: Vec, b: Vec) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** The gap a line keeps from a label with this margin at one of its ends: its own as far as it has one. */
const roomAt = (ln: { look?: BondLook }, end: 0 | 1, margin: number): number => margin + (ln.look?.ownMargin?.[end] ?? 0) * ((ln.look?.margin ?? margin) - margin);

/** The drawing's widths, at the size of a stroke with none of its own. */
function plainLook(st: MStyle, w: number): BondLook {
  const k = w / st.lineWidth || 1;
  return { line: st.lineWidth * k, bold: st.boldWidth * k, hash: st.hashSpacing * k, gap: st.gap * k, wedge: st.wedge * k, len: st.bondLength * k };
}

/** Whether the atom a bond begins at (a wedge's narrow end) is at the far end of its stroke. */
function narrowLast(r: Pick<Stroke, 'p0' | 'p1' | 'stereo'>): boolean {
  const b = r.stereo!.begin;
  return Math.hypot(r.p1.x - b.x, r.p1.y - b.y) < Math.hypot(r.p0.x - b.x, r.p0.y - b.y);
}

/**
 * How each bold bond's two ends, and a wedge's wide end, join the bonds that meet it at a bare atom (no label shown):
 * mitred into the bold bonds and the plain lines there, as the still drawing does, so a bold
 * bond's square corner doesn't stick out past the bond it meets. Null where an end stays square.
 */
export function boldJoins(raw: (Stroke & { labelled: [boolean, boolean]; atoms: [Vec, Vec] })[]): [EndJoin | null, EndJoin | null][] {
  const out: [EndJoin | null, EndJoin | null][] = raw.map(() => [null, null]);
  // the ends meeting at each atom: bold bands, and plain lines (round-capped, so they join each other already)
  const at = new Map<string, { i: number; e: 0 | 1; end: WideEnd }[]>();
  let anyBold = false;
  raw.forEach((r, i) => {
    if (r.inner || r.dashed || r.alpha <= 0.01) return;
    const d = r.stereo?.display;
    // (a dashed bond ends with a dash, so it meets the others as a plain line does)
    if (d && d !== 'bold' && d !== 'wedge' && d !== 'dash' && d !== 'ionic') return;
    const bold = d === 'bold' || d === 'wedge';
    const last = d === 'wedge' && narrowLast(r), wide = (r.look?.wedge ?? 0) / 2;
    anyBold ||= bold;
    const L = Math.hypot(r.p1.x - r.p0.x, r.p1.y - r.p0.y);
    if (L < 1e-9) return;
    for (const e of [0, 1] as const) {
      const key = r.ends[e];
      // a wedge's narrow end joins nothing
      if (d === 'wedge' && (e === 1) === last) continue;
      if (key === undefined || r.labelled[e]) continue;
      const here = e ? r.p1 : r.p0, far = e ? r.p0 : r.p1;
      // an end cut back from its atom (a label fading) has nothing to join
      if (!same(here, r.atoms[e])) continue;
      const u = { x: (far.x - here.x) / L, y: (far.y - here.y) / L }, n = perp(u), h = d === 'wedge' ? wide : r.w / 2, hf = r.w / 2;
      const end: WideEnd = { id: i, at: here, u, h, farPlus: { x: far.x + n.x * hf, y: far.y + n.y * hf }, farMinus: { x: far.x - n.x * hf, y: far.y - n.y * hf }, line: !bold };
      const list = at.get(key);
      if (list) list.push({ i, e, end }); else at.set(key, [{ i, e, end }]);
    }
  });
  if (!anyBold) return out;
  for (const list of at.values()) {
    if (list.length < 2 || !list.some((x) => !x.end.line)) continue;
    // bonds whose ends sit apart (a bond still moving in) don't join
    const ends = list.filter((x) => same(x.end.at, list[0].end.at));
    if (ends.length < 2) continue;
    const j = joinWideEnds(ends.map((x) => x.end));
    for (const x of ends) if (!x.end.line) out[x.i][x.e] = j.get(x.i) ?? null;
  }
  return out;
}

/**
 * The surviving pieces of a bold bond, or of a wedge, as filled bands `h0` either side of the bond
 * at its first end and `h1` at its last, the pieces at its ends joined as `joins` says.
 */
function fillBand(ctx: Ctx, r: Stroke, segs: Piece[], joins: [EndJoin | null, EndJoin | null], h0: number, h1: number): void {
  const L = Math.hypot(r.p1.x - r.p0.x, r.p1.y - r.p0.y);
  if (L < 1e-9) return;
  const nrm = perp({ x: (r.p1.x - r.p0.x) / L, y: (r.p1.y - r.p0.y) / L });
  const poly = (pts: Vec[]) => {
    // all one way round, so a band and its corner fillers fill once where they overlap
    let area = 0;
    pts.forEach((v, k) => { const w = pts[(k + 1) % pts.length]; area += v.x * w.y - w.x * v.y; });
    const ring = area < 0 ? [...pts].reverse() : pts;
    ctx.moveTo(ring[0].x, ring[0].y);
    for (const v of ring.slice(1)) ctx.lineTo(v.x, v.y);
    ctx.closePath();
  };
  for (const [a, b, wt] of segs) {
    // at a's end "plus" is the +nrm side; at b's (looking back along the bond) it is the -nrm side
    const js = same(a, r.p0) ? joins[0] : null, je = same(b, r.p1) ? joins[1] : null;
    const off = (p: Vec, side: number) => { const k = side * (h0 + (h1 - h0) * (Math.hypot(p.x - r.p0.x, p.y - r.p0.y) / L)); return { x: p.x + nrm.x * k, y: p.y + nrm.y * k }; };
    ctx.fillStyle = rgba(r.color, r.alpha * wt);
    ctx.beginPath();
    poly([js?.plus ?? off(a, 1), je?.minus ?? off(b, 1), ...(je ? [b] : []), je?.plus ?? off(b, -1), js?.minus ?? off(a, -1), ...(js ? [a] : [])]);
    for (const f of [...(js?.fill ?? []), ...(je?.fill ?? [])]) poly(f);
    ctx.fill();
  }
}

/** Hashes, dashes, dots, waves or an arrow along a bond's surviving pieces, as Renderer.bondPaths draws them. */
function drawStereo(ctx: Ctx, r: Stroke, segs: Piece[], look: BondLook): void {
  const st = r.stereo!;
  // the bond runs from its first atom (a wedge's narrow end) to the far end
  const [s, e] = narrowLast(r) ? [r.p1, r.p0] : [r.p0, r.p1];
  const L = Math.hypot(e.x - s.x, e.y - s.y);
  if (L < 1e-9) return;
  const dir = { x: (e.x - s.x) / L, y: (e.y - s.y) / L }, n = perp(dir);
  const lw = look.line, wide = look.wedge / 2;
  const at = (f: number, side = 0): Vec => ({ x: s.x + dir.x * L * f + n.x * side, y: s.y + dir.y * L * f + n.y * side });
  ctx.strokeStyle = ctx.fillStyle = rgba(r.color, r.alpha);
  const round = bondEndPrefs.round >= 1;
  /** Straight lines, their ends rounded as the still drawing's are. */
  const lines = (list: [Vec, Vec][]) => {
    if (!list.length) return;
    ctx.lineWidth = lw;
    ctx.lineCap = round ? 'round' : 'butt';
    ctx.beginPath();
    for (const [a, b] of list) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
    if (round || !(bondEndPrefs.round > 0)) return;
    ctx.beginPath();
    for (const [a, b] of list) {
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-9) continue;
      const o = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, tip = (bondEndPrefs.round * lw) / 2;
      endTip(ctx as unknown as Path2D, a, { x: -o.x, y: -o.y }, lw / 2, tip);
      endTip(ctx as unknown as Path2D, b, o, lw / 2, tip);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = bondEndPrefs.round * lw;
    ctx.stroke();
  };
  /** One open or closed path, stroked. */
  const outline = (trace: () => void) => {
    ctx.lineWidth = lw;
    ctx.lineCap = round ? 'round' : 'butt';
    ctx.lineJoin = round ? 'round' : 'miter';
    ctx.miterLimit = LINE_MITRE_LIMIT;
    ctx.beginPath();
    trace();
    ctx.stroke();
    ctx.lineJoin = 'round';
  };
  /** `count` waves from s as far as fraction `to`, `amp(i)` the reach of wave i's control point. */
  const waves = (count: number, to: number, amp: (i: number) => number) => outline(() => {
    ctx.moveTo(s.x, s.y);
    for (let i = 0; i < count; i++) {
      const c = at((to * (i + 1)) / count), m = at((to * (i + 0.5)) / count, (i % 2 ? -1 : 1) * amp(i));
      ctx.quadraticCurveTo(m.x, m.y, c.x, c.y);
    }
  });
  // the stretches left by the crossings, along the bond from s
  const spans = segs.map(([a, b]): [number, number] => {
    const f = (p: Vec) => ((p.x - s.x) * dir.x + (p.y - s.y) * dir.y) / L;
    const fa = f(a), fb = f(b);
    return fa < fb ? [fa, fb] : [fb, fa];
  });
  /** The parts of the line from fraction f0 to f1 that the crossings leave (a scrap would show as a dot). */
  const clear = (f0: number, f1: number): [Vec, Vec][] => spans.flatMap(([a, b]): [Vec, Vec][] => {
    const u = Math.max(a, f0), v = Math.min(b, f1);
    return v - u > (v - u < f1 - f0 - 1e-6 ? (2 * lw) / L : 1e-9) ? [[at(u), at(v)]] : [];
  });
  const bare = st.bare ?? [false, false], far = !!st.farLabel;
  // (as many hashes on a second line as fit in its length, ends included)
  const count = st.rungs || marksAlong(st.display, st.second ? L + lw : L, look, bare, far);
  switch (st.display) {
    case 'hashWedge':
    case 'hash': {
      // line-width hashes from end to end, a hash spacing short at a bare atom with other bonds
      const h0 = bare[0] ? Math.min(look.hash, L / 3) : 0, h1 = bare[1] ? Math.min(look.hash, L / 3) : 0;
      const run = Math.max(0, L - h0 - h1 - lw);
      const hashes: [Vec, Vec][] = [];
      for (let i = 0; i < count; i++) {
        const f = (h0 + lw / 2 + (run * i) / (count - 1)) / L;
        // (one that falls where another bond crosses in front is left out)
        if (!spans.some(([a, b]) => f >= a - 1e-6 && f <= b + 1e-6)) continue;
        const hw = st.display === 'hash' ? look.bold / 2 : lw / 2 + (wide - lw / 2) * f;
        hashes.push([at(f, hw), at(f, -hw)]);
      }
      lines(hashes);
      return;
    }
    case 'dash':
    case 'ionic': {
      // equal dashes and gaps, starting and ending with a dash
      const part = 1 / (2 * count - 1);
      const dashes: [Vec, Vec][] = [];
      for (let i = 0; i < count; i++) dashes.push(...clear(2 * i * part, (2 * i + 1) * part));
      lines(dashes);
      return;
    }
    case 'hydrogen':
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const c = at(i / (count - 1));
        ctx.moveTo(c.x + lw * 0.7, c.y);
        ctx.arc(c.x, c.y, lw * 0.7, 0, 2 * Math.PI);
      }
      ctx.fill();
      return;
    case 'hollowWedge':
      outline(() => {
        const c = [at(0, lw / 2), at(1, wide), at(1, -wide), at(0, -lw / 2)];
        c.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      });
      return;
    case 'wavyWedge': {
      // a wave that widens to a wedge's width, kept clear of the label at its end, and in a centred
      // pair narrow enough to stay off the other line
      const to = far ? 1 - Math.min(wide + lw, L * 0.3) / L : 1;
      const most = r.inner ? Math.min(wide * 2, Math.max(lw, 2 * (look.gap - lw * 1.5))) : wide * 2;
      waves(count, to, (i) => (most * (i + 1)) / count);
      return;
    }
    case 'wavy':
      waves(count, 1, () => look.len * 0.14);
      return;
    case 'dative': {
      // a line with a filled head at the far atom
      const hl = Math.min(L * 0.45, lw * 8), hw = lw * 2.2, back = 1 - hl / L;
      lines(clear(0, 1 - (hl * 0.7) / L));
      ctx.beginPath();
      [e, at(back, hw), at(back, -hw)].forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      return;
    }
  }
}

/** The box (document points) that every frame of a step fits in, labels included. */
export function framesBox(datas: FrameData[], pad: number): Rect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const take = (p: Vec) => { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); };
  for (const F of datas) {
    for (const l of F.lines) {
      // (a wedge's or a bold bond's corners lie off its line)
      const m = (l.stereo ? Math.max(l.look?.wedge ?? 0, l.look?.bold ?? 0, l.w) : l.w) / 2;
      for (const p of [l.p0, l.p1]) { take({ x: p.x - m, y: p.y - m }); take({ x: p.x + m, y: p.y + m }); }
    }
    for (const a of F.arcs) for (const s of a.stretches) for (const q of s.curves) { take(q.from); take(q.ctrl); take(q.to); }
    for (const m of F.marks) { take({ x: m.at.x - 7 * m.lw, y: m.at.y - 7 * m.lw }); take({ x: m.at.x + 7 * m.lw, y: m.at.y + 7 * m.lw }); }
    for (const b of F.boxes.values()) for (const r of b.rects) { take({ x: r.x1, y: r.y1 }); take({ x: r.x2, y: r.y2 }); }
    for (const tx of F.texts) { take({ x: tx.x, y: tx.y - tx.size }); take({ x: tx.x + tx.size * tx.text.length * (tx.bold ? 0.78 : 0.7), y: tx.y + tx.size * 0.3 }); }
  }
  return { x1: x1 - pad, y1: y1 - pad, x2: x2 + pad, y2: y2 + pad };
}
