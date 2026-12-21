// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// Everything drawn at one moment of a step: where each atom is, every stroke with its opacity,
// and the label glyphs. Paired atoms travel to their partners; unpaired ones ride along with
// their neighbours; bonds and labels with no partner dissolve. Only continuous things (places,
// sizes, colours, opacity) are interpolated; anything discrete (a wedge, a Kekulé form, which
// side a double bond's line is on) changes in a single frame where it can't be seen.

import type { BondDisplay } from '../model';
import type { GlyphRun } from '../chem/labels';
import type { Rect, Vec } from '../geom';
import { doubleSide, doubleRing, alternating, lookOf, type BondLook, type Face, type MBond, type MLabel, type MScene, type RGB, type MNode, type MCharge, type Glyph, type SecondLook } from './scene';
import { turnAt, type TurnPlan } from './turn';
import type { Mapping } from './mapping';
import type { NodeMap } from './match';
import type { Placement } from './rotate';

export interface Inner {
  /** Offset from the bond, along its left normal, in points. */
  off: number;
  /** Positions of the other bonds at each end, which the line stops short of. */
  nbrs: [Vec[], Vec[]] | null;
  /** Runs the whole length (a pair centred on the bond, a triple's lines); with `nbrs`, on to meet the bonds beside it at a bare atom. */
  full?: boolean;
  /** Its offset at the bond's second end, where that isn't `off` (one of an either double bond's crossed lines). */
  off1?: number;
  /** Fraction of the usual shortening (a line that is a triple's flank at one end and a double's inner line at the other). */
  trim?: number;
}

export interface Stereo {
  display: BondDisplay;
  begin: Vec;
  /** Hashes, dashes, dots or waves along it (0: as many as fit). */
  rungs: number;
  /** Whether its beginning and its end are at a bare atom with other bonds (the hashes stop short there). */
  bare?: [boolean, boolean];
  /** Whether its end has a label (a wavy wedge keeps clear of it). */
  farLabel?: boolean;
  /** Hashes across a double bond's second line, which run its whole length. */
  second?: boolean;
}

export interface Stroke {
  p0: Vec;
  p1: Vec;
  color: RGB;
  z: number;
  alpha: number;
  w: number;
  /** Keys of the atoms it runs between (and a 1,2-shift's destination): bonds meeting there don't gap it. */
  ends: string[];
  /** The bond it belongs to: lines of one bond never gap each other. */
  grp: string;
  stereo?: Stereo | null;
  /** The bond itself, for an offset line: trimmed at the labels, then offset. */
  base?: [Vec, Vec];
  inner?: Inner;
  dashed?: boolean;
  /** The bond's widths, where they aren't the drawing's. */
  look?: BondLook;
  /**
   * A bond appearing or going (in only one of the two drawings): it fades in or out at its own
   * final shape, stopping at its atoms' labels as they will be (or were), rather than reaching
   * into a label that is still faint.
   */
  whole?: boolean;
}

export interface TextPiece { text: string; x: number; y: number; size: number; color: RGB; alpha: number; italic?: boolean; bold?: boolean; underline?: boolean; /** Its font, where it isn't the drawing's label font. */ font?: string }
export interface LabelBox {
  rects: Rect[]; alpha: number; at: Vec;
  /** Its charge's sign: a bond that touches it (`hit`) stops short of it (`cut`), as far as it shows (`alpha`). */
  sign?: { hit: Rect[]; cut: Rect[]; alpha: number };
}
export interface RingPiece {
  pts: Vec[]; color: RGB; alpha: number; w: number;
  /** The color and width of the stretch facing each bond (from atom i to the next), where they aren't all the same. */
  edges?: { color: RGB; w: number }[];
}
/** A ring-fusion H (H-Dot or H-Dash) on its atom. */
export interface HMark { kind: 'dot' | 'dash'; at: Vec; lw: number; over: boolean; color: RGB; alpha: number }

export interface FrameData {
  lines: Stroke[];
  texts: TextPiece[];
  boxes: Map<string, LabelBox>;
  rings: RingPiece[];
  marks: HMark[];
}

export interface FrameOptions {
  /** A group turning about a bond, found by turnPlan. */
  turn?: TurnPlan | null;
  /** Ring bonds that only change Kekulé form, and when they switch. */
  kekule?: [Set<string>, number] | null;
  /** Turn the whole structure over about this axis (point, direction). */
  flip?: [Vec, Vec] | null;
  /** How much of the step a bond takes to dissolve (1 = the whole step). */
  dissolve?: number;
  /**
   * A 3-D turn: where every atom of the start is at time t, and its depth. Bonds stack by depth
   * while turning and by the drawings' own order at the two ends; wedges cross-dissolve.
   */
  place?: ((t: number) => Placement) | null;
  /** Ring double bonds whose inner line closes up as the ring turns edge-on (rotate.ts ringOpenness). */
  openness?: Map<string, [string[], number, number]> | null;
}

const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t;

/**
 * Which of `b`'s radical dots each of `a`'s goes to: the pairing that moves them least (a radical
 * has one, two or three dots, so every pairing is tried; past that, by their order).
 */
export function nearestDots(a: readonly { dx: number; dy: number }[], b: readonly { dx: number; dy: number }[]): number[] {
  const n = Math.min(a.length, b.length);
  const plain = a.map((_, i) => i);
  if (a.length !== b.length || n > 4) return plain;
  let best = plain, bestCost = Infinity;
  const pick = (done: number[], left: number[]) => {
    if (!left.length) {
      const cost = done.reduce((c, j, i) => c + Math.hypot(a[i].dx - b[j].dx, a[i].dy - b[j].dy), 0);
      if (cost < bestCost - 1e-9) { bestCost = cost; best = done; }
      return;
    }
    for (const j of left) pick([...done, j], left.filter((x) => x !== j));
  };
  pick([], plain);
  return best;
}

/**
 * Whether two spots of a radical dot are on the same side of their atom (no more than a right
 * angle apart, seen from the atom): from the atom to each dot's middle (`spot`) where it is kept,
 * not to the glyph's own place, which is off it by half the dot's width and its baseline.
 */
export function sameSide(a: { dx: number; dy: number; spot?: { x: number; y: number } }, b: { dx: number; dy: number; spot?: { x: number; y: number } }): boolean {
  const u = a.spot ?? { x: a.dx, y: a.dy }, v = b.spot ?? { x: b.dx, y: b.dy };
  return u.x * v.x + u.y * v.y >= 0;
}
const lerpV = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x * (1 - t) + b.x * t, y: a.y * (1 - t) + b.y * t });
const lerpC = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** 0 below lo, 1 above hi, eased (smoothstep) so a fade starts and ends without a corner. */
export function ramp(t: number, lo: number, hi: number, smooth = true): number {
  const u = Math.max(0, Math.min(1, (t - lo) / (hi - lo)));
  return smooth ? u * u * (3 - 2 * u) : u;
}

/** Depth of every atom and bond as a rank from 0 (back) to 1 (front). */
function znorm(sc: MScene): Map<number, number> {
  const zs = [...new Set([...sc.bonds.values()].map((b) => b.z))].sort((a, b) => a - b);
  return new Map(zs.map((z, i) => [z, i / Math.max(zs.length - 1, 1)]));
}

function turnEnd(p: Vec, o: Vec, u: Vec): Vec {
  const d = { x: p.x - o.x, y: p.y - o.y };
  const k = d.x * u.x + d.y * u.y;
  const par = { x: k * u.x, y: k * u.y };
  return { x: o.x + par.x - (d.x - par.x), y: o.y + par.y - (d.y - par.y) };
}

/**
 * Atom positions of `sc` at time t: paired atoms move towards their partners, unpaired ones ride
 * along with their paired neighbours. `pinned` holds atoms a turn places.
 */
export function flow(sc: MScene, other: MScene, nmap: NodeMap, t: number, flip: [Vec, Vec] | null = null, pinned: Map<string, Vec> | null = null): Map<string, Vec> {
  const P = new Map<string, Vec>(), disp = new Map<string, Vec>();
  const c = Math.cos(Math.PI * t);
  const turn = (p: Vec) => {
    const [o, u] = flip!;
    const d = { x: p.x - o.x, y: p.y - o.y };
    const k = d.x * u.x + d.y * u.y;
    return { x: o.x + k * u.x + c * (d.x - k * u.x), y: o.y + k * u.y + c * (d.y - k * u.y) };
  };
  for (const [a, n] of sc.nodes) {
    const pa = n.p;
    const partner = nmap.get(a);
    if (partner === undefined) continue;
    const pb = other.nodes.get(partner)!.p;
    let q: Vec;
    if (pinned?.has(a)) q = pinned.get(a)!;
    else if (!flip) q = lerpV(pa, pb, t);
    else {
      const tp = turn(pa), te = turnEnd(pa, flip[0], flip[1]);
      q = { x: tp.x + t * (pb.x - te.x), y: tp.y + t * (pb.y - te.y) };
    }
    P.set(a, q);
    disp.set(a, { x: q.x - pa.x, y: q.y - pa.y });
  }
  const nbr = sc.nbr;
  for (let it = 0; it < 8; it++) {
    for (const a of sc.nodes.keys()) {
      if (disp.has(a)) continue;
      const d = nbr.get(a)!.filter((n) => disp.has(n)).map((n) => disp.get(n)!);
      if (d.length) disp.set(a, { x: d.reduce((s, v) => s + v.x, 0) / d.length, y: d.reduce((s, v) => s + v.y, 0) / d.length });
    }
  }
  for (const [a, n] of sc.nodes) {
    if (P.has(a)) continue;
    if (pinned?.has(a)) { P.set(a, pinned.get(a)!); continue; }
    const d = disp.get(a) ?? { x: 0, y: 0 };
    P.set(a, { x: n.p.x + d.x, y: n.p.y + d.y });
  }
  return P;
}

/** Positions of the other bonds at each end of a bond. */
function neighbours(sc: MScene, bid: string, P: Map<string, Vec>): [Vec[], Vec[]] {
  const b = sc.bonds.get(bid)!;
  const nb = sc.nbr;
  return [nb.get(b.b)!.filter((m) => m !== b.e).map((m) => P.get(m)!), nb.get(b.e)!.filter((m) => m !== b.b).map((m) => P.get(m)!)];
}

/** How a bond's main line is drawn: a line of its own kind, evenly dashed, or crossed with its second. */
interface Main { stereo: Stereo | null; dashed: boolean; cross: boolean }

/** `begin`: the atom (in P) its first atom stands at, where that isn't the bond's own. */
function mainOf(sc: MScene, bid: string, P: Map<string, Vec>, begin?: Vec): Main {
  const b = sc.bonds.get(bid)!;
  const m = b.main ?? (b.order === 1 ? b.display : 'solid');
  if (m === 'solid') return { stereo: null, dashed: false, cross: false };
  if (m === 'dashed') return { stereo: null, dashed: true, cross: false };
  if (m === 'cross') return { stereo: null, dashed: false, cross: true };
  return { stereo: { display: m, begin: begin ?? P.get(b.b)!, rungs: b.rungs, bare: b.bare, farLabel: b.farLabel }, dashed: false, cross: false };
}
const pairKind = (m: Main) => m.stereo?.display ?? (m.cross ? 'cross' : m.dashed ? 'dashed' : 'solid');
const secondOf = (b: MBond): SecondLook | undefined => b.second ?? (b.aromatic ? 'dashed' : undefined);

function lerpLook(a: BondLook, b: BondLook, t: number): BondLook {
  return { line: lerp(a.line, b.line, t), bold: lerp(a.bold, b.bold, t), hash: lerp(a.hash, b.hash, t), gap: lerp(a.gap, b.gap, t), wedge: lerp(a.wedge, b.wedge, t), len: lerp(a.len, b.len, t) };
}

/** `doubleSide` of a product bond, put in terms of the start bond's direction. */
function sideFor(B: MScene, bidB: string, PB: Map<string, Vec>, aBegin: string, nmap: NodeMap): number {
  const s = doubleSide(B, bidB, PB);
  return nmap.get(aBegin) !== B.bonds.get(bidB)!.b ? -s : s;
}

/** One line of a changing bond: its offset (in units of the line spacing), opacity and inner-line details, and whether it is the bond's main line or a double's second. */
type Track = [number, number, Inner | null, ('main' | 'second')?];

/** Where a double bond's two lines run, each at the bond's two ends, in units of the line spacing: `side` as doubleSide, `to` the side its second line is on or goes to. */
function pairAt(order: number, side: number, cross: boolean, to: number): { main: [number, number]; second: [number, number] } {
  if (order < 2) return { main: [0, 0], second: [0, 0] };
  if (side) return { main: [0, 0], second: [side, side] };
  const h = to / 2, k = cross ? -h : h;
  return { main: [-h, -k], second: [h, k] };
}

/**
 * The parallel lines of a bond whose ORDER changes through a triple (centre, near flank, far
 * flank), so the lines both drawings share stay put and only the others fade. Each track is
 * (offset in units of the line spacing, opacity, inner-line details).
 */
function orderTracks(oa: number, ob: number, t: number, sideA: number, sideB: number, gap: number, nbrs: [Vec[], Vec[]] | null): Track[] {
  const ref = sideB || sideA || 1;
  if (oa === 4 || ob === 4) return fourTracks(oa, ob, t, sideA * ref, sideB * ref, gap, nbrs, ref);
  const sideOf = (order: number, s: number): [number, number][] => {
    if (order >= 3) return [[0, 1], [1, 1], [-1, 1]];
    if (order === 2) {
      if (s) { const near = s * ref > 0 ? 1 : -1; return [[0, 1], [near, 1], [-near, 0]]; }
      return [[0, 0], [0.5, 1], [-0.5, 1]];
    }
    return [[0, 1], [1, 0], [-1, 0]];
  };
  const fa = sideOf(oa, sideA), fb = sideOf(ob, sideB);
  let innerAt = -1, trim = 1;
  if (ob === 2 && sideB) { innerAt = 1; trim = t; } else if (oa === 2 && sideA) { innerAt = 1; trim = 1 - t; }
  return fa.map(([ma, aa], i) => {
    const [mb, ab] = fb[i];
    const m = lerp(ma, mb, t), al = lerp(aa, ab, t);
    const inner = i === innerAt && nbrs ? { off: m * ref * gap, trim, nbrs } : null;
    return [m * ref, al, inner, i === 0 ? 'main' : i === innerAt ? 'second' : undefined];
  });
}

/**
 * orderTracks for a bond that is quadruple at one end: its two inner lines, then its two outer
 * ones, which close onto the lines that stay as it becomes a bond of a lower order.
 */
function fourTracks(oa: number, ob: number, t: number, sideA: number, sideB: number, gap: number, nbrs: [Vec[], Vec[]] | null, ref: number): Track[] {
  const of = (order: number, s: number): [number, number][] => {
    if (order >= 4) return [[0.5, 1], [-0.5, 1], [1.5, 1], [-1.5, 1]];
    if (order === 3) return [[0, 1], [0, 0], [1, 1], [-1, 1]];
    if (order === 2 && s > 0) return [[1, 1], [0, 1], [1, 0], [0, 0]];
    if (order === 2 && s < 0) return [[0, 1], [-1, 1], [0, 0], [-1, 0]];
    if (order === 2) return [[0.5, 1], [-0.5, 1], [0.5, 0], [-0.5, 0]];
    return [[0, 1], [0, 0], [0, 0], [0, 0]];
  };
  const fa = of(oa, sideA), fb = of(ob, sideB);
  const s = ob === 2 ? sideB : oa === 2 ? sideA : 0, trim = ob === 2 ? t : 1 - t;
  const innerAt = s > 0 ? 0 : s < 0 ? 1 : -1;
  return fa.map(([ma, aa], i) => {
    const m = lerp(ma, fb[i][0], t) * ref;
    return [m, lerp(aa, fb[i][1], t), i === innerAt && nbrs ? { off: m * gap, trim, nbrs } : null, i === (s > 0 ? 1 : 0) ? 'main' : i === innerAt ? 'second' : undefined];
  });
}

interface EmitArgs {
  p0: Vec; p1: Vec; side: number; color: RGB; z: number; alpha: number; w: number; ends: string[]; grp: string;
  second: number; nbrs: [Vec[], Vec[]] | null; main: Main; look: BondLook; order: number;
  flanks: Track[] | null; secondLook?: SecondLook; whole?: boolean;
  /** The main line of a double bond whose second line is travelling: how far it still is from the bond, as one of a centred pair. */
  nudge?: number;
  /** The two lines of a double bond changing how it is drawn (a centred, crossed or one-sided pair): each one's offsets at the bond's two ends, and how far its second line stops short of a full one. */
  pair?: { main: [number, number]; second: [number, number]; trim: number };
}

/** The strokes of one bond: one line, a double's two, a triple's three or a quadruple's four. */
function emit(lines: Stroke[], a: EmitArgs): void {
  const from = lines.length;
  emitLines(lines, a);
  for (let i = from; i < lines.length; i++) { lines[i].look = a.look; if (a.whole) lines[i].whole = true; }
}

function emitLines(lines: Stroke[], a: EmitArgs): void {
  const { p0, p1, side, color, z, alpha, w, ends, grp, second, nbrs, look } = a;
  const { stereo, dashed, cross } = a.main;
  const gap = look.gap;
  // a second line of its own kind: even dashes, a bold band, or hashes across it
  const sl = a.secondLook;
  const own = { w: sl === 'bold' ? look.bold : look.line, dashed: sl === 'dashed', stereo: sl === 'bold' || sl === 'hash' ? { display: sl, begin: p0, rungs: 0, second: true } as Stereo : null };
  const d = { x: p1.x - p0.x, y: p1.y - p0.y };
  const L = Math.hypot(d.x, d.y) || 1;
  const n = { x: -d.y / L, y: d.x / L };
  const at = (k: number): [Vec, Vec] => [{ x: p0.x + k * n.x, y: p0.y + k * n.y }, { x: p1.x + k * n.x, y: p1.y + k * n.y }];
  // how "double" the bond is now: the spacing grows with it, so a forming line opens out of the bond
  const frac = alpha > 1e-6 ? Math.min(1, second / alpha) : 1;
  if (a.order >= 3) {
    const tracks = a.flanks ?? (a.order >= 4 ? [0.5, -0.5, 1.5, -1.5].map((k): Track => [k, alpha, null]) : [[0, alpha, null, 'main'], [1, second, null], [-1, second, null]] as Track[]);
    for (const [sgn, al, inner, part] of tracks) {
      if (al <= 0.004) continue;
      const off = sgn * frac * gap;
      const [q0, q1] = at(off);
      // (only the middle line of a bold triple is bold)
      const row: Stroke = { p0: q0, p1: q1, color, z, alpha: al, ends, grp, ...(part === 'main' ? { w, stereo } : part === 'second' ? own : { w: look.line }) };
      if (sgn !== 0) { row.base = [p0, p1]; row.inner = inner ?? { off, nbrs: null, full: true }; }
      lines.push(row);
    }
    return;
  }
  if (second <= 0.01) {
    const row: Stroke = { p0, p1, color, z, alpha, w, ends, grp, stereo, dashed };
    if (a.nudge) { [row.p0, row.p1] = at(a.nudge); row.base = [p0, p1]; row.inner = { off: a.nudge, nbrs, full: true }; }
    lines.push(row);
    return;
  }
  if (a.pair) {
    const line = ([o0, o1]: [number, number], trim?: number): Pick<Stroke, 'p0' | 'p1' | 'base' | 'inner'> => {
      const off = o0 * gap, off1 = o1 * gap;
      return { p0: at(off)[0], p1: at(off1)[1], base: [p0, p1], inner: { off, off1, nbrs, ...(trim === undefined ? { full: true } : { trim }) } };
    };
    lines.push({ ...line(a.pair.main), color, z, alpha, w, ends, grp, stereo, dashed });
    lines.push({ ...line(a.pair.second, a.pair.trim), color, z, alpha: second, ends, grp, ...own });
    return;
  }
  if (Math.abs(side) < 1e-9) {
    // a pair centred on the bond (C=O): both lines run the whole length, and on to meet the bonds beside them
    for (const sgn of [1, -1]) {
      const off = (sgn * frac * gap) / 2;
      const [q0] = at(off), [, q1] = at(cross ? -off : off);
      const inner: Inner = { off, nbrs, full: true, ...(cross ? { off1: -off } : {}) };
      lines.push({ p0: q0, p1: q1, color, z, alpha: sgn > 0 ? alpha : second, ends, grp, base: [p0, p1], inner, ...(sgn > 0 || cross ? { w: cross ? look.line : w, stereo: cross ? null : stereo, dashed } : own) });
    }
    return;
  }
  lines.push({ p0, p1, color, z, alpha, w, ends, grp, stereo, dashed });
  const off = side * frac * gap;
  const [q0, q1] = at(off);
  // the inner line is rebuilt once the main line has been trimmed at its labels
  lines.push({ p0: q0, p1: q1, color, z, alpha: second, ends, grp, base: [p0, p1], inner: { off, nbrs }, ...own });
}

/** How far the second line of a double bond stops short at `at`, in gaps: as far as the bond beside it there (the still drawing's rule). */
export function insetAt(at: Vec, other: Vec, side: number, nbrs: Vec[]): number {
  const dx = other.x - at.x, dy = other.y - at.y;
  const L = Math.hypot(dx, dy) || 1;
  const dir = { x: dx / L, y: dy / L };
  const nrm = { x: -dir.y * side, y: dir.x * side };
  let best = 0;
  for (const n of nbrs) {
    const ex = n.x - at.x, ey = n.y - at.y;
    const el = Math.hypot(ex, ey);
    if (el < 1e-9) continue;
    const d = { x: ex / el, y: ey / el };
    if (d.x * nrm.x + d.y * nrm.y <= 0) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, d.x * dir.x + d.y * dir.y)));
    const t = 1 / Math.tan(ang / 2);
    if (t > best) best = t;
  }
  return best;
}

/** A run's own look: its label's font and bold, and what it is set in by hand. */
const styleOfRun = (g: GlyphRun, face: Face) => ({
  ...(g.italic ? { italic: true } : {}), ...(face.bold || g.bold ? { bold: true } : {}), ...(g.underline ? { underline: true } : {}), ...(face.font ? { font: face.font } : {}),
});
/** Two runs that look the same, so one can travel to the other's place (a label going bold dissolves). */
const alike = (g: GlyphRun, fg: Face, h: GlyphRun, fh: Face) => g.text === h.text && !g.italic === !h.italic && !(fg.bold || g.bold) === !(fh.bold || h.bold) && !g.underline === !h.underline && fg.font === fh.font;

/** The glyphs of a label, placed at an atom now at `at` with offsets interpolated towards `to`. */
function placeGlyphs(texts: TextPiece[], gs: Glyph[], face: Face, at: Vec, color: RGB, alpha: number, to?: Glyph[], t = 0): void {
  if (alpha <= 0.01) return;
  gs.forEach((g, i) => {
    const h = to?.[i];
    texts.push({
      text: g.text,
      x: at.x + (h ? lerp(g.dx, h.dx, t) : g.dx),
      y: at.y + (h ? lerp(g.dy, h.dy, t) : g.dy),
      size: h ? lerp(g.size, h.size, t) : g.size,
      color, alpha,
      ...styleOfRun(g, face),
    });
  });
}

function unionRel(rs: Rect[]): Rect {
  return rs.reduce((u, r) => ({ x1: Math.min(u.x1, r.x1), y1: Math.min(u.y1, r.y1), x2: Math.max(u.x2, r.x2), y2: Math.max(u.y2, r.y2) }), { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
}

const lerpR = (a: Rect, b: Rect, t: number): Rect => ({ x1: lerp(a.x1, b.x1, t), y1: lerp(a.y1, b.y1, t), x2: lerp(a.x2, b.x2, t), y2: lerp(a.y2, b.y2, t) });
const shiftR = (r: Rect, p: Vec): Rect => ({ x1: r.x1 + p.x, y1: r.y1 + p.y, x2: r.x2 + p.x, y2: r.y2 + p.y });

/** One bond as its own drawing has it, its atoms at P. */
function drawBond(lines: Stroke[], sc: MScene, bid: string, P: Map<string, Vec>, key: (k: string) => string, grp: string, z: number, alpha: number, whole?: boolean): void {
  const b = sc.bonds.get(bid)!, look = lookOf(sc, b);
  if (b.spokes) {
    // (a ligand bonded face on: a line from the metal to each of its atoms)
    const { from, to } = b.spokes, p0 = P.get(from);
    to.forEach((k, i) => {
      const p1 = P.get(k);
      if (!p0 || !p1) return;
      const main: Main = { stereo: b.display === 'solid' ? null : { display: b.display, begin: p0, rungs: 0 }, dashed: false, cross: false };
      emit(lines, { p0, p1, side: 0, color: b.color, z, alpha, w: b.display === 'bold' ? look.bold : look.line, ends: [key(from), key(k)], grp: grp + '/' + i, second: 0, nbrs: null, main, look, order: 1, flanks: null, whole });
    });
    return;
  }
  emit(lines, {
    p0: P.get(b.b)!, p1: P.get(b.e)!, side: b.order === 2 ? doubleSide(sc, bid, P) : 0, color: b.color, z, alpha, w: b.w, ends: [key(b.b), key(b.e)], grp,
    second: b.order >= 2 ? alpha : 0, nbrs: neighbours(sc, bid, P), main: mainOf(sc, bid, P), look, order: b.order, flanks: null, secondLook: secondOf(b), whole,
  });
}

function drawCharge(texts: TextPiece[], n: MNode, at: Vec, alpha: number): void {
  const c = n.charge;
  if (c && alpha > 0.01) texts.push({ text: c.glyph.text, x: at.x + c.glyph.dx, y: at.y + c.glyph.dy, size: c.glyph.size, color: c.color, alpha, ...styleOfRun(c.glyph, c) });
}
/** A charge's sign put on its label's box, for the bonds to stop at. */
function putSign(box: LabelBox | undefined, n: MNode, at: Vec, alpha: number): void {
  const g = n.charge?.sign;
  if (box && g && alpha > (box.sign?.alpha ?? 0.01)) box.sign = { hit: g.hit.map((r) => shiftR(r, at)), cut: g.cut.map((r) => shiftR(r, at)), alpha };
}
function drawDots(texts: TextPiece[], n: MNode, at: Vec, alpha: number): void {
  if (n.dots && alpha > 0.01) for (const d of n.dots) texts.push({ text: d.text, x: at.x + d.dx, y: at.y + d.dy, size: d.size, color: n.color, alpha });
}
function drawHMark(marks: HMark[], n: MNode, at: Vec, alpha: number): void {
  if (n.hDot && alpha > 0.01) marks.push({ ...n.hDot, at, color: n.color, alpha });
}

/** A ring's circle, each stretch in the color of the bond it faces (mixed towards its partner's, `to`, when it carries over). */
function circleOf(sc: MScene, ring: string[], P: Map<string, Vec>, alpha: number, to?: { sc: MScene; ring: string[]; t: number }): RingPiece {
  const at = (s: MScene, ks: string[], i: number) => { const id = s.bondBetween(ks[i], ks[(i + 1) % ks.length]); return id === undefined ? undefined : s.bonds.get(id); };
  const edges = ring.map((_, i): { color: RGB; w: number } => {
    const a = at(sc, ring, i), b = to && at(to.sc, to.ring, i);
    const color: RGB = a?.color ?? [0, 0, 0], w = a ? lookOf(sc, a).line : sc.style.lineWidth;
    return b ? { color: lerpC(color, b.color, to!.t), w: lerp(w, lookOf(to!.sc, b).line, to!.t) } : { color, w };
  });
  const [e0] = edges;
  const alikeAll = edges.every((e) => e.w === e0.w && e.color.every((c, i) => c === e0.color[i]));
  return { pts: ring.map((k) => P.get(k)!), color: e0.color, alpha, w: e0.w, ...(alikeAll ? {} : { edges }) };
}

/** One drawing by itself, as its atoms stand in it: the first or last frame of a step. */
function still(sc: MScene, key: (k: string) => string, grp: (bid: string) => string): FrameData {
  const out: FrameData = { lines: [], texts: [], boxes: new Map(), rings: [], marks: [] };
  const P = sc.positions(), z = znorm(sc);
  for (const [id, b] of sc.bonds) drawBond(out.lines, sc, id, P, key, grp(id), z.get(b.z)!, 1);
  for (const n of sc.nodes.values()) {
    const L = n.label;
    if (L) {
      placeGlyphs(out.texts, L.glyphs, L, n.p, L.color, 1);
      out.boxes.set(key(n.key), { rects: L.boxes.map((r) => shiftR(r, n.p)), alpha: 1, at: n.p });
    }
  }
  for (const n of sc.nodes.values()) putSign(out.boxes.get(key(n.key)), n, n.p, 1);
  for (const n of sc.nodes.values()) { drawCharge(out.texts, n, n.p, 1); drawDots(out.texts, n, n.p, 1); drawHMark(out.marks, n, n.p, 1); }
  for (const ring of sc.circles) out.rings.push(circleOf(sc, ring, P, 1));
  return out;
}

/** Everything drawn at time t of a step from A to B. */
export function frame(A: MScene, B: MScene, M: Mapping, t: number, opt: FrameOptions = {}): FrameData {
  const { nmap, bmap, shifts, slides } = M;
  const dissolve = opt.dissolve ?? 1;
  const inv: NodeMap = new Map([...nmap].map(([k, v]) => [v, k]));
  const binv = new Map<string, string>([...bmap].map(([k, v]) => [v, k]));
  for (const [k, s] of shifts) binv.set(s.tgt, k);
  const ka = (a: string) => (nmap.has(a) ? 'M:' + a : 'A:' + a);
  const kb = (b: string) => (inv.has(b) ? 'M:' + inv.get(b)! : 'B:' + b);
  // the first and last frames are the two drawings themselves
  const END = 1e-3;
  if (t <= END) return still(A, ka, (id) => 'A' + id);
  if (t >= 1 - END) return still(B, kb, (id) => (binv.has(id) ? 'A' + binv.get(id)! : 'B' + id));
  const turn = opt.turn ?? null;
  let pinA: Map<string, Vec> | null = null, pinB: Map<string, Vec> | null = null;
  if (turn) {
    pinA = new Map([...turnAt(turn, t)].map(([k, v]) => [k, v[0]]));
    pinB = new Map([...pinA].filter(([k]) => nmap.has(k)).map(([k, v]) => [nmap.get(k)!, v]));
  }
  let depth: Map<string, number> | null = null;
  if (opt.place) {
    const pl = opt.place(t);
    pinA = pl.pos;
    pinB = new Map([...pinA].filter(([k]) => nmap.has(k)).map(([k, v]) => [nmap.get(k)!, v]));
    depth = pl.depth;
  }
  const flip = opt.flip ?? null;
  const PA = flow(A, B, nmap, t, flip, pinA);
  const PB = flow(B, A, inv, 1 - t, flip, pinB);
  const zA = znorm(A), zB = znorm(B);
  // (a turn stacks bonds by depth)
  let depthB: Map<string, number> | null = null;
  if (depth) {
    depthB = new Map();
    for (const k of B.nodes.keys()) { const a = inv.get(k); if (a !== undefined && depth.has(a)) depthB.set(k, depth.get(a)!); }
    for (const k of B.nodes.keys()) {
      if (depthB.has(k)) continue;
      const d = B.nbr.get(k)!.filter((n) => depthB!.has(n)).map((n) => depthB!.get(n)!);
      depthB.set(k, d.length ? d.reduce((s, x) => s + x, 0) / d.length : 0);
    }
  }
  const zTurnA = (aid: string): number => {
    const a = A.bonds.get(aid)!;
    return (depth!.get(a.b)! + depth!.get(a.e)!) / 2;
  };
  const area = (ks: string[]) => Math.abs(ks.reduce((s, k, i) => { const p = PA.get(k)!, q = PA.get(ks[(i + 1) % ks.length])!; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
  const fadeOut = 1 - ramp(t, 0, dissolve);
  const fadeIn = ramp(t, 1 - dissolve, 1);

  // a line that slides is drawn once, travelling; the bonds it leaves and joins don't also fade one
  const hushSecond = new Set<string>();
  const hushArrive = new Set<string>();
  for (const s of slides) { hushSecond.add(s.src); if (s.tgtA !== null) hushSecond.add(s.tgtA); else hushArrive.add(s.tgtB); }

  const lines: Stroke[] = [], texts: TextPiece[] = [], rings: RingPiece[] = [], marks: HMark[] = [];
  const boxes = new Map<string, LabelBox>();

  for (const [aid, a] of A.bonds) {
    const sh = shifts.get(aid);
    const tgt = bmap.get(aid) ?? sh?.tgt;
    if (tgt === undefined) {
      if (fadeOut > 0.01) drawBond(lines, A, aid, PA, ka, 'A' + aid, depth ? zTurnA(aid) : zA.get(a.z)!, fadeOut, true);
      continue;
    }
    const bb = B.bonds.get(tgt)!;
    const z = depth && !sh ? zTurnA(aid) : lerp(zA.get(a.z)!, zB.get(bb.z)!, t);
    if (a.spokes || bb.spokes) {
      // (lines to each of a ligand's atoms on both sides travel; to one drawn as a single bond, they dissolve)
      if (a.spokes && bb.spokes) drawBond(lines, A, aid, PA, ka, 'A' + aid, z, 1);
      else {
        if (fadeOut > 0.01) drawBond(lines, A, aid, PA, ka, 'A' + aid, z, fadeOut);
        if (fadeIn > 0.01) drawBond(lines, B, tgt, PB, kb, 'A' + aid, z, fadeIn);
      }
      continue;
    }
    let p0 = PA.get(a.b)!, p1 = PA.get(a.e)!;
    let ends = [ka(a.b), ka(a.e)];
    // the atom the product bond's start stands for at this bond's first end
    let first = a.b;
    if (sh) {
      // the moving end rides the line between the two atoms' own paths
      const walk = lerpV(PA.get(sh.mover)!, PA.get(sh.dest)!, t);
      if (a.b === sh.mover) { p0 = walk; first = sh.dest; } else p1 = walk;
      ends = [ka(a.b), ka(a.e), ka(sh.dest)];
    }
    // (the product may store the bond the other way round)
    const along = nmap.get(first) === bb.b;
    const col = lerpC(a.color, bb.color, t), wid = lerp(a.w, bb.w, t), look = lerpLook(lookOf(A, a), lookOf(B, bb), t);
    let order = Math.max(a.order, bb.order);
    let second = a.order >= 2 ? 1 : 0;
    let side = a.order === 2 ? doubleSide(A, aid, PA) : 0;
    const [near, other] = t < 0.5 ? [a, bb] : [bb, a];
    let secondLook = near.order === 2 ? secondOf(near) : order < 3 ? secondOf(other) : undefined;
    let flanks: Track[] | null = null;
    const sideB = bb.order === 2 ? sideFor(B, tgt, PB, first, nmap) : 0;
    const kek = !sh && !!opt.kekule?.[0].has(aid);
    const crossA = a.main === 'cross', crossB = bb.main === 'cross';
    let pair: EmitArgs['pair'];
    if (kek) {
      // the ring's double bonds hold where drawn and change in one frame
      const useB = t >= opt.kekule![1];
      const src = useB ? bb : a;
      order = src.order;
      second = src.order >= 2 ? 1 : 0;
      side = src.order === 2 ? (useB ? sideB : side) : 0;
      secondLook = secondOf(src);
    } else if (order >= 3) {
      if (a.order !== bb.order) {
        flanks = orderTracks(a.order, bb.order, t, side, sideB, look.gap, neighbours(A, aid, PA));
        second = 1;
      }
    } else if (a.order + bb.order > 2 && (crossA !== crossB || (a.order === 2 && bb.order === 2 && !side !== !sideB))) {
      // a pair drawn another way (centred on the bond, crossed, or on one side of it): each line
      // travels from its place in the one to its place in the other
      const to = side || sideB || -1;
      const pa = pairAt(a.order, side, crossA, to), pb = pairAt(bb.order, sideB, crossB, to);
      const mix = (u: [number, number], v: [number, number]): [number, number] => [lerp(u[0], v[0], t), lerp(u[1], v[1], t)];
      pair = { main: mix(pa.main, pb.main), second: mix(pa.second, pb.second), trim: lerp(side ? 1 : 0, sideB ? 1 : 0, t) };
      second = lerp(a.order >= 2 ? 1 : 0, bb.order >= 2 ? 1 : 0, t);
    } else if (bb.order >= 2 && a.order < 2) {
      second = t;
      side = sideB;
    } else if (a.order >= 2 && bb.order < 2) {
      second = 1 - t;
    } else if (a.order === 2 && bb.order === 2 && side !== sideB) {
      // which side the line is on is a choice, not a quantity: in a ring both drawings have it
      // inside, whatever this frame's geometry says of each; elsewhere it closes onto the bond and
      // opens on the other side around the midpoint
      const ring = doubleRing(A, aid);
      const sameAtRest = a.side === undefined || bb.side === undefined || a.side === (along ? bb.side : -bb.side);
      if (!(ring && sameAtRest && alternating(A, ring))) {
        const w = Math.min(Math.max((t - 0.35) / 0.3, 0), 1);
        side = side * (1 - w) + sideB * w;
        if (Math.abs(side) < 0.02) side = 0.02 * (sideB > 0 ? 1 : -1);
      }
    }
    if (opt.openness?.has(aid) && a.order === 2 && bb.order === 2) {
      // the inner line closes onto its bond as the ring turns edge-on, and opens on the other side
      const [ring, a0, a1] = opt.openness.get(aid)!;
      const want = lerp(a0, a1, t);
      const f = want > 1e-6 ? Math.min(1, area(ring) / want) : 1;
      side = (side < 0 ? -1 : 1) * Math.max(f, 0.02);
    }
    let nudge = 0;
    if (hushSecond.has(aid)) {
      second = 0;
      pair = undefined;
      // (the line it keeps moves between its place in a centred pair and the bond itself)
      if (Math.abs(side) < 1e-9) nudge = (look.gap / 2) * Math.max(a.order === 2 ? 1 - ramp(t, 0, 0.3) : 0, bb.order === 2 ? ramp(t, 0.7, 1) : 0);
    }
    const mainA = mainOf(A, aid, PA, p0), mainB = mainOf(B, tgt, PB, along ? p0 : p1);
    const args = { p0, p1, side, color: col, z, w: wid, look, order, ends, grp: 'A' + aid, nbrs: neighbours(A, aid, PA), secondLook, nudge, pair };
    const differs = pairKind(mainA) !== pairKind(mainB) || (!!mainA.stereo && !!mainB.stereo && !along);
    if (differs && depth) {
      // turning, a wedge becomes a plain line (or the reverse) by cross-dissolving: both shapes,
      // one fading as the other comes
      const f = ramp(t, 0, 1);
      for (const [main, al] of [[mainA, 1 - f], [mainB, f]] as const) if (al > 0.004) emit(lines, { ...args, alpha: al, second: second * al, main, flanks: flanks && flanks.map(([m, x, ...rest]): Track => [m, x * al, ...rest]) });
      continue;
    }
    // a wedge has no halfway shape: change it in one frame, at the midpoint, or where its group
    // passes edge-on if it turns
    let tSw = 0.5;
    if (differs && turn && Math.abs(turn.theta) > 1e-6 && turn.group.includes(a.b) && turn.group.includes(a.e)) tSw = Math.min(1, Math.max(0, (Math.PI / 2) / Math.abs(turn.theta)));
    emit(lines, { ...args, alpha: 1, second, main: t >= tSw ? mainB : mainA, flanks });
  }

  for (const [bid, b] of B.bonds) {
    if (binv.has(bid) || fadeIn <= 0.01 || hushArrive.has(bid)) continue;
    drawBond(lines, B, bid, PB, kb, 'B' + bid, depthB ? (depthB.get(b.b)! + depthB.get(b.e)!) / 2 : zB.get(b.z)!, fadeIn, true);
  }

  // ---- lines that travel from one bond to another (a drawing choice; nothing models electrons)
  const offsetLine = (sc: MScene, bid: string, P: Map<string, Vec>, sSide: number): [Vec, Vec] => {
    const bd = sc.bonds.get(bid)!;
    const q0 = P.get(bd.b)!, q1 = P.get(bd.e)!;
    const L = Math.hypot(q1.x - q0.x, q1.y - q0.y) || 1e-9;
    const n = { x: -(q1.y - q0.y) / L, y: (q1.x - q0.x) / L };
    // (of a centred pair, the line that travels is the one on its other side, full length)
    const s = (sSide || -0.5) * lookOf(sc, bd).gap;
    const r0 = { x: q0.x + s * n.x, y: q0.y + s * n.y }, r1 = { x: q1.x + s * n.x, y: q1.y + s * n.y };
    if (!sSide) return [r0, r1];
    // (from where the drawing's own inner line starts and stops)
    const nb = neighbours(sc, bid, P), g = Math.abs(s), sg = Math.sign(s);
    const cut = (k: string, at: Vec, far: Vec, sd: number, ns: Vec[]) => (sc.nodes.get(k)!.label ? 0 : Math.min((g * insetAt(at, far, sd, ns)) / L, 0.3));
    return [lerpV(r0, r1, cut(bd.b, q0, q1, sg, nb[0])), lerpV(r1, r0, cut(bd.e, q1, q0, -sg, nb[1]))];
  };
  for (const s of slides) {
    let [a0, a1] = offsetLine(A, s.src, PA, doubleSide(A, s.src, PA));
    let b0: Vec, b1: Vec;
    if (s.tgtA !== null) [b0, b1] = offsetLine(A, s.tgtA, PA, sideFor(B, s.tgtB, PB, A.bonds.get(s.tgtA)!.b, nmap));
    else {
      b0 = PA.get(s.tu)!; b1 = PA.get(s.tv)!;
      if (Math.hypot(b0.x - a0.x, b0.y - a0.y) > Math.hypot(b1.x - a0.x, b1.y - a0.y)) [b0, b1] = [b1, b0];
    }
    let piv: Vec | null = null;
    if (s.tgtA !== null) {
      const sa = A.bonds.get(s.src)!, ta = A.bonds.get(s.tgtA)!;
      const shared = [sa.b, sa.e].filter((k) => k === ta.b || k === ta.e);
      if (shared.length === 1) piv = PA.get(shared[0])!;
    }
    let q0: Vec, q1: Vec;
    if (piv) {
      // pivot about the shared atom, keeping the line's length, rather than cutting the chord
      const p = piv;
      const near = (u: Vec, v: Vec): [Vec, Vec] => (Math.hypot(u.x - p.x, u.y - p.y) <= Math.hypot(v.x - p.x, v.y - p.y) ? [u, v] : [v, u]);
      [a0, a1] = near(a0, a1);
      [b0, b1] = near(b0, b1);
      const swing = (pa: Vec, pb: Vec): Vec => {
        const da = { x: pa.x - p.x, y: pa.y - p.y }, db = { x: pb.x - p.x, y: pb.y - p.y };
        const tha = Math.atan2(da.y, da.x), thb = Math.atan2(db.y, db.x);
        const dth = ((thb - tha + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
        const th = tha + dth * t;
        const r = lerp(Math.hypot(da.x, da.y), Math.hypot(db.x, db.y), t);
        return { x: p.x + r * Math.cos(th), y: p.y + r * Math.sin(th) };
      };
      q0 = swing(a0, b0); q1 = swing(a1, b1);
    } else { q0 = lerpV(a0, b0, t); q1 = lerpV(a1, b1, t); }
    const sa = A.bonds.get(s.src)!, tb = B.bonds.get(s.tgtB)!;
    lines.push({
      p0: q0, p1: q1, color: lerpC(sa.color, tb.color, t), z: lerp(zA.get(sa.z)!, zB.get(tb.z)!, t), alpha: 1, w: lerp(lookOf(A, sa).line, lookOf(B, tb).line, t),
      ends: s.tgtA === null ? [ka(s.tu), ka(s.tv)] : [ka(A.bonds.get(s.tgtA)!.b), ka(A.bonds.get(s.tgtA)!.e)], grp: 'S' + s.src, stereo: null,
    });
  }

  // ---- labels
  const box = (key: string, rects: Rect[], alpha: number, at: Vec) => {
    const prev = boxes.get(key);
    if (!prev || alpha > prev.alpha) boxes.set(key, { rects, alpha, at });
  };
  const pushWhole = (n: MNode, P: Map<string, Vec>, key: string, alpha: number) => {
    const L = n.label;
    if (!L || alpha <= 0.01) return;
    const at = P.get(n.key)!;
    placeGlyphs(texts, L.glyphs, L, at, L.color, alpha);
    box(key, L.boxes.map((r) => shiftR(r, at)), alpha, at);
  };
  /**
   * The two labels' glyphs the bonds meet read the same, so that glyph can stay solid and travel.
   * (The same head element is not enough: in a hyphenated or right-to-left label the glyph on the
   * atom is not the head element's, and BnO going to HO would keep "Bn" and never show "H".)
   */
  const sameAttach = (la: MLabel, lb: MLabel) => {
    if (!la.attach || la.attach !== lb.attach) return false;
    const ta = la.glyphs.filter((g) => g.attach), tb = lb.glyphs.filter((g) => g.attach);
    return ta.length === tb.length && ta.every((x, i) => alike(x, la, tb[i], lb));
  };
  /** The same label set the same way, so all of it can travel. */
  const sameLabel = (la: MLabel, lb: MLabel) => la.shown === lb.shown && la.glyphs.length === lb.glyphs.length && la.glyphs.every((g, i) => alike(g, la, lb.glyphs[i], lb));
  for (const [a, na] of A.nodes) {
    const la = na.label;
    if (!la) continue;
    const b = nmap.get(a);
    if (b === undefined) { pushWhole(na, PA, ka(a), fadeOut); continue; }
    const nb = B.nodes.get(b)!, lb = nb.label;
    const at = PA.get(a)!;
    if (lb && sameLabel(la, lb)) {
      placeGlyphs(texts, la.glyphs, la, at, lerpC(la.color, lb.color, t), 1, lb.glyphs, t);
      const rects = la.boxes.length === lb.boxes.length ? la.boxes.map((r, i) => lerpR(r, lb.boxes[i], t)) : la.boxes;
      box(ka(a), rects.map((r) => shiftR(r, at)), 1, at);
    } else if (lb && sameAttach(la, lb)) {
      // the atom keeps its place while what hangs off it changes: the glyph the bonds meet stays
      // solid and travels; only the rest dissolves (or travels, when it is the same)
      const ga = la.glyphs.filter((g) => g.attach), gb = lb.glyphs.filter((g) => g.attach);
      const ra = la.glyphs.filter((g) => !g.attach), rb = lb.glyphs.filter((g) => !g.attach);
      const col = lerpC(la.color, lb.color, t);
      placeGlyphs(texts, ga, la, at, col, 1, gb.length === ga.length ? gb : undefined, t);
      if (ra.length === rb.length && ra.every((g, i) => alike(g, la, rb[i], lb))) placeGlyphs(texts, ra, la, at, col, 1, rb, t);
      else { placeGlyphs(texts, ra, la, at, la.color, fadeOut); placeGlyphs(texts, rb, lb, at, lb.color, fadeIn); }
      const ia = la.glyphs.findIndex((g) => g.attach), ib = lb.glyphs.findIndex((g) => g.attach);
      const rA = la.boxes[ia] ?? unionRel(la.boxes), rB = lb.boxes[ib] ?? rA;
      box(ka(a), [shiftR(lerpR(rA, rB, t), at)], 1, at);
    } else if (lb) {
      pushWhole(na, PA, ka(a), fadeOut);
      // the bond end travels between the two labels' boxes instead of popping
      const rA = unionRel(la.boxes), rB = unionRel(lb.boxes);
      boxes.set(ka(a), { rects: [shiftR(lerpR(rA, rB, t), at)], alpha: 1, at });
    } else pushWhole(na, PA, ka(a), fadeOut);
  }
  for (const [b, nb] of B.nodes) {
    const lb = nb.label;
    if (!lb) continue;
    const a = inv.get(b);
    if (a !== undefined) {
      const la = A.nodes.get(a)!.label;
      if (la && sameLabel(la, lb)) continue;
      if (la && sameAttach(la, lb)) continue; // drawn with the start's label
      if (la) {
        // dissolving in on the start atom's track
        placeGlyphs(texts, lb.glyphs, lb, PB.get(b)!, lb.color, fadeIn);
        continue;
      }
    }
    pushWhole(nb, PB, kb(b), fadeIn);
  }

  const sameCharge = (x: MCharge, y: MCharge) => x.value === y.value && alike(x.glyph, x, y.glyph, y);
  // ---- charges: they follow their atom, travelling from one drawing's placement to the other's
  const pushCharge = (n: MNode, P: Map<string, Vec>, alpha: number, other?: MNode) => {
    const c = n.charge, d = other?.charge;
    const at = P.get(n.key)!;
    if (!c || !d) { drawCharge(texts, n, at, alpha); return; }
    texts.push({ text: c.glyph.text, x: at.x + lerp(c.glyph.dx, d.glyph.dx, t), y: at.y + lerp(c.glyph.dy, d.glyph.dy, t), size: lerp(c.glyph.size, d.glyph.size, t), color: lerpC(c.color, d.color, t), alpha, ...styleOfRun(c.glyph, c) });
  };
  for (const [a, na] of A.nodes) {
    if (!na.charge) continue;
    const b = nmap.get(a);
    const nb = b !== undefined ? B.nodes.get(b)! : undefined;
    // (the same charge written the same way: a radical-ion sign •+ that becomes a plain + crossfades)
    const same = !!nb?.charge && sameCharge(na.charge, nb.charge);
    pushCharge(na, PA, same ? 1 : fadeOut, same ? nb : undefined);
    putSign(boxes.get(ka(a)), na, PA.get(a)!, same ? 1 : fadeOut);
  }
  for (const [b, nb] of B.nodes) {
    if (!nb.charge) continue;
    const a = inv.get(b);
    const ca = a !== undefined ? A.nodes.get(a)!.charge : null;
    if (ca && sameCharge(ca, nb.charge)) continue;
    pushCharge(nb, PB, fadeIn);
    putSign(boxes.get(kb(b)), nb, PB.get(b)!, fadeIn);
  }

  // ---- radical dots: as the charges, travelling with their atom, or fading where the radical comes or goes
  const pushDots = (n: MNode, P: Map<string, Vec>, alpha: number, other?: MNode) => {
    if (!n.dots || alpha <= 0.01) return;
    const at = P.get(n.key)!;
    if (!other?.dots) { drawDots(texts, n, at, alpha); return; }
    // (each dot goes to the nearest of the other's spots, not the one in the same place in the list; a
    // dot whose spot is on another side of the atom fades out there and in at its new spot, rather than
    // travelling straight across the atom and its label)
    const pairs = other?.dots ? nearestDots(n.dots, other.dots) : null;
    n.dots.forEach((d, i) => {
      const g = pairs && other?.dots ? other.dots[pairs[i]] : undefined;
      if (g && sameSide(d, g)) {
        texts.push({ text: d.text, x: at.x + lerp(d.dx, g.dx, t), y: at.y + lerp(d.dy, g.dy, t), size: d.size, color: lerpC(n.color, other!.color, t), alpha });
        return;
      }
      if (!g) { texts.push({ text: d.text, x: at.x + d.dx, y: at.y + d.dy, size: d.size, color: n.color, alpha }); return; }
      const atB = PB.get(other!.key) ?? at;
      if (fadeOut > 0.01) texts.push({ text: d.text, x: at.x + d.dx, y: at.y + d.dy, size: d.size, color: n.color, alpha: alpha * fadeOut });
      if (fadeIn > 0.01) texts.push({ text: g.text, x: atB.x + g.dx, y: atB.y + g.dy, size: g.size, color: other!.color, alpha: alpha * fadeIn });
    });
  };
  for (const [a, na] of A.nodes) {
    if (!na.dots) continue;
    const b = nmap.get(a);
    const nb = b !== undefined ? B.nodes.get(b)! : undefined;
    const same = nb?.dots?.length === na.dots.length;
    pushDots(na, PA, same ? 1 : fadeOut, same ? nb : undefined);
  }
  for (const [b, nb] of B.nodes) {
    if (!nb.dots) continue;
    const a = inv.get(b);
    if (a !== undefined && A.nodes.get(a)!.dots?.length === nb.dots.length) continue;
    pushDots(nb, PB, fadeIn);
  }

  // ---- ring-fusion Hs: on their atom, travelling with it when both drawings have the same one
  for (const [a, na] of A.nodes) {
    const h = na.hDot;
    if (!h) continue;
    const b = nmap.get(a), nb = b !== undefined ? B.nodes.get(b)! : undefined, g = nb?.hDot;
    if (g && g.kind === h.kind && g.over === h.over) marks.push({ ...h, lw: lerp(h.lw, g.lw, t), at: PA.get(a)!, color: lerpC(na.color, nb!.color, t), alpha: 1 });
    else drawHMark(marks, na, PA.get(a)!, fadeOut);
  }
  for (const [b, nb] of B.nodes) {
    const h = nb.hDot;
    if (!h) continue;
    const a = inv.get(b), g = a !== undefined ? A.nodes.get(a)!.hDot : undefined;
    if (g && g.kind === h.kind && g.over === h.over) continue;
    drawHMark(marks, nb, PB.get(b)!, fadeIn);
  }

  // ---- aromatic circles
  const circleKey = (keys: string[]) => [...keys].sort().join(',');
  const bCircles = new Set(B.circles.map(circleKey));
  const carried = new Set<string>();
  for (const ring of A.circles) {
    const mapped = ring.map((k) => nmap.get(k));
    const kept = mapped.every((k) => k !== undefined) && bCircles.has(circleKey(mapped as string[]));
    if (kept) carried.add(circleKey(mapped as string[]));
    const alpha = kept ? 1 : fadeOut;
    if (alpha > 0.01) rings.push(circleOf(A, ring, PA, alpha, kept ? { sc: B, ring: mapped as string[], t } : undefined));
  }
  for (const ring of B.circles) {
    if (carried.has(circleKey(ring)) || fadeIn <= 0.01) continue;
    rings.push(circleOf(B, ring, PB, fadeIn));
  }

  return { lines, texts, boxes, rings, marks };
}

/** What Save PNG Frames says it saved: the frames it could make, and how many it could not. */
export function framesSavedText(saved: number, total: number, file: string): string {
  if (saved >= total) return `Saved ${total} frames in ${file}.`;
  const missed = total - saved;
  return `Saved ${saved} of ${total} frames in ${file}; ${missed} ${missed === 1 ? 'frame' : 'frames'} could not be made.`;
}
