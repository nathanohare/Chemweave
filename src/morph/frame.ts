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
import { chainArc } from '../chem/hapto';
import { meetBeside } from '../render/bond-joins';
import { doubleSide, doubleRing, alternating, lookOf, type BondLook, type Face, type MBond, type MLabel, type MScene, type RGB, type MNode, type MCharge, type Glyph, type SecondLook } from './scene';
import { inkCut, lerpInk, placeInk, unionInk, type Ink } from '../chem/label-ink';
import { turnAt, type TurnPlan } from './turn';
import type { Mapping } from './mapping';
import type { NodeMap } from './match';
import type { Placement } from './rotate';

export interface Inner {
  /** Offset from the bond, along its left normal, in points. */
  off: number;
  /** Positions of the other bonds at each end, which the line stops short of. */
  nbrs: [Vec[], Vec[]] | null;
  /** Its offset at the bond's second end, where that isn't `off` (one of an either double bond's crossed lines). */
  off1?: number;
  /** Fraction of the usual shortening (1 when left out; 0 for a line that runs the whole length, such as a triple's). */
  trim?: number;
  /** How far it is carried on to meet the bonds beside it at a bare atom (1 for one of a pair centred on the bond, 0 when left out). */
  meet?: number;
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
  /** Its dashes are laid from its second end (a bond the product stores the other way round). */
  dashFromEnd?: boolean;
  /** The bond's widths, where they aren't the drawing's. */
  look?: BondLook;
  /**
   * A bond appearing or going (in only one of the two drawings): it fades in or out at its own
   * final shape, stopping at its atoms' labels as they will be (or were), rather than reaching
   * into a label that is still faint.
   */
  whole?: boolean;
  /** Already where it is drawn (a line travelling between bonds): not cut back at the labels again. */
  placed?: boolean;
}

export interface TextPiece { text: string; x: number; y: number; size: number; color: RGB; alpha: number; italic?: boolean; bold?: boolean; underline?: boolean; /** Its font, where it isn't the drawing's label font. */ font?: string }
export interface LabelBox {
  rects: Rect[];
  /** The letters, where bonds stop `margin` short of them. */
  ink: Ink[]; margin: number; alpha: number; at: Vec;
  /** Its charge's sign: a bond that touches it (`hit`) stops short of it (`cut`), as far as it shows (`alpha`). */
  sign?: { hit: Rect[]; cut: Rect[]; alpha: number };
}
export interface RingPiece {
  pts: Vec[]; color: RGB; alpha: number; w: number;
  /** The color and width of the stretch facing each bond (from atom i to the next), where they aren't all the same. */
  edges?: { color: RGB; w: number }[];
}
/** The arc along an allyl or a longer open chain bonded face on: each bond's stretch of it, in the bond's color and width. */
export interface ArcPiece { stretches: { curves: { from: Vec; ctrl: Vec; to: Vec }[]; color: RGB; w: number }[]; alpha: number }
/** A ring-fusion H (H-Dot or H-Dash) on its atom. */
export interface HMark { kind: 'dot' | 'dash'; at: Vec; lw: number; over: boolean; color: RGB; alpha: number }

export interface FrameData {
  lines: Stroke[];
  texts: TextPiece[];
  boxes: Map<string, LabelBox>;
  rings: RingPiece[];
  arcs: ArcPiece[];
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
interface Main { stereo: Stereo | null; dashed: boolean; cross: boolean; fromEnd?: boolean }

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

/** `along`: both bonds are stored starting at the same atom. */
function lerpLook(a: BondLook, b: BondLook, t: number, along = true): BondLook {
  const from = a.ownMargin ?? [0, 0], to = b.ownMargin ?? [0, 0];
  return { line: lerp(a.line, b.line, t), bold: lerp(a.bold, b.bold, t), hash: lerp(a.hash, b.hash, t), gap: lerp(a.gap, b.gap, t), wedge: lerp(a.wedge, b.wedge, t), len: lerp(a.len, b.len, t), ...(a.ownMargin || b.ownMargin ? { margin: lerp(a.margin ?? b.margin!, b.margin ?? a.margin!, t), ownMargin: [lerp(from[0], to[along ? 0 : 1], t), lerp(from[1], to[along ? 1 : 0], t)] } : {}) };
}

/** The side a double bond's second line is on, or a triple bond's dashed one (0: neither). */
function sideOf(sc: MScene, bid: string, P: Map<string, Vec>): number {
  const b = sc.bonds.get(bid)!;
  return b.order === 2 ? doubleSide(sc, bid, P) : b.order === 3 && b.second ? b.side || -1 : 0;
}

/** `sideOf` a product bond, put in terms of the start bond's direction. */
function sideFor(B: MScene, bidB: string, PB: Map<string, Vec>, aBegin: string, nmap: NodeMap): number {
  const s = sideOf(B, bidB, PB);
  return nmap.get(aBegin) !== B.bonds.get(bidB)!.b ? -s : s;
}

/** What a line of a multiple bond is drawn as: the bond's main line, a double's second, or a plain one. */
type Role = 'main' | 'second' | 'plain';
/**
 * One line of a bond in one drawing: its offsets at the bond's two ends (in units of the line
 * spacing), its opacity, its role (none: a line only the other drawing has, here where it opens
 * from or closes to), and how far it stops short as a double's inner line does (`trim`) or is
 * carried on to meet the bonds beside it as one of a centred pair (`meet`).
 */
interface Lane { o: [number, number]; alpha: number; role?: Role; trim: number; meet: number }

const lane = (o: number, role?: Role, trim = 0): Lane => ({ o: [o, o], alpha: role ? 1 : 0, role, trim, meet: 0 });

/**
 * A bond's lines in one drawing, in the slots that take them to the other drawing's: two for bonds
 * up to double (`most` 2), three up to triple (middle, then either side), four up to quadruple
 * (inner two, then outer two). The lines both drawings share so stay put and only the others fade.
 * `side` as doubleSide, in the start bond's direction; `flip`: the bond is stored the other way
 * round (its main line is then the other one of a centred pair).
 */
function lanesOf(order: number, side: number, cross: boolean, flip: boolean, most: number): Lane[] {
  if (order === 2 && !side) {
    const pair = (o: [number, number], role: Role): Lane => ({ o, alpha: 1, role, trim: 0, meet: 1 });
    const main = pair(cross ? [0.5, -0.5] : flip ? [-0.5, -0.5] : [0.5, 0.5], 'main'), second = pair(cross ? [-0.5, 0.5] : flip ? [0.5, 0.5] : [-0.5, -0.5], 'second');
    if (most <= 2) return [main, second];
    const two = flip && !cross ? [second, main] : [main, second];
    return most === 3 ? [lane(0), ...two] : [...two, lane(0.5), lane(-0.5)];
  }
  const s = Math.sign(side);
  if (most <= 2) return [lane(0, 'main'), order === 2 ? lane(s, 'second', 1) : lane(0)];
  if (most === 3) {
    if (order === 3) return [lane(0, 'main'), lane(1, s > 0 ? 'second' : 'plain'), lane(-1, s < 0 ? 'second' : 'plain')];
    return [lane(0, 'main'), order === 2 && s > 0 ? lane(1, 'second', 1) : lane(1), order === 2 && s < 0 ? lane(-1, 'second', 1) : lane(-1)];
  }
  if (order >= 4) return [lane(0.5, 'plain'), lane(-0.5, 'plain'), lane(1.5, 'plain'), lane(-1.5, 'plain')];
  if (order === 3) return [lane(0, 'main'), lane(0), lane(1, s > 0 ? 'second' : 'plain'), lane(-1, s < 0 ? 'second' : 'plain')];
  if (order === 2) return s > 0 ? [lane(1, 'second', 1), lane(0, 'main'), lane(1), lane(0)] : [lane(0, 'main'), lane(-1, 'second', 1), lane(0), lane(-1)];
  return [lane(0, 'main'), lane(0), lane(0), lane(0)];
}

/** How the lines of a bond are drawn in one drawing, by their role. */
type LaneLook = Pick<Stroke, 'w' | 'stereo' | 'dashed' | 'dashFromEnd'>;
type LaneLooks = Record<Role, LaneLook>;
/** One line of a bond at a moment: where it is, and how it is drawn. */
interface LaneRow { o: [number, number]; alpha: number; trim: number; meet: number; look: LaneLook }

/** The lines of a bond on their way from one drawing's to the other's, each drawn as in the drawing `useB` says. */
function laneRows(la: Lane[], lb: Lane[], t: number, looksA: LaneLooks, looksB: LaneLooks, useB: boolean): LaneRow[] {
  const off = (x: Lane, y: Lane) => Math.abs(x.o[0] - y.o[0]) + Math.abs(x.o[1] - y.o[1]);
  // (of a pair, each line goes to the nearer of the other pair's two)
  if (la.length === 2 && off(la[0], lb[1]) + off(la[1], lb[0]) < off(la[0], lb[0]) + off(la[1], lb[1]) - 1e-9) lb = [lb[1], lb[0]];
  return la.map((a, i) => {
    const b = lb[i], ka = a.role && looksA[a.role], kb = b.role && looksB[b.role];
    const look = (useB ? kb ?? ka : ka ?? kb) ?? looksA.plain;
    return { o: [lerp(a.o[0], b.o[0], t), lerp(a.o[1], b.o[1], t)], alpha: lerp(a.alpha, b.alpha, t), trim: lerp(a.trim, b.trim, t), meet: lerp(a.meet, b.meet, t), look: { ...look, w: lerp((ka ?? look).w, (kb ?? look).w, t) } };
  });
}

/** A double bond's second line of its own kind: even dashes, a bold band, or hashes across it. */
function secondLane(sl: SecondLook | undefined, look: BondLook, begin: Vec, fromEnd?: boolean): LaneLook {
  return { w: sl === 'bold' ? look.bold : look.line, dashed: sl === 'dashed', dashFromEnd: fromEnd, stereo: sl === 'bold' || sl === 'hash' ? { display: sl, begin, rungs: 0, second: true } : null };
}
const looksOf = (main: Main, w: number, sl: SecondLook | undefined, look: BondLook, begin: Vec): LaneLooks => ({
  main: { w, stereo: main.stereo, dashed: main.dashed, dashFromEnd: main.fromEnd }, second: secondLane(sl, look, begin, main.fromEnd), plain: { w: look.line },
});

interface EmitArgs {
  p0: Vec; p1: Vec; side: number; color: RGB; z: number; alpha: number; w: number; ends: string[]; grp: string;
  second: number; nbrs: [Vec[], Vec[]] | null; main: Main; look: BondLook;
  secondLook?: SecondLook; secondFromEnd?: boolean; whole?: boolean;
  /** Every line of the bond, where it is more than a line and a double's second one on one side of it. */
  lanes?: LaneRow[] | null;
  /** The main line of a double bond whose second line is travelling: how far it still is from the bond, as one of a centred pair. */
  nudge?: number;
}

/** The strokes of one bond: one line, a double's two, a triple's three or a quadruple's four. */
function emit(lines: Stroke[], a: EmitArgs): void {
  const from = lines.length;
  emitLines(lines, a);
  for (let i = from; i < lines.length; i++) { lines[i].look = a.look; if (a.whole) lines[i].whole = true; }
}

function emitLines(lines: Stroke[], a: EmitArgs): void {
  const { p0, p1, side, color, z, alpha, w, ends, grp, second, nbrs, look } = a;
  const { stereo, dashed, fromEnd } = a.main;
  const gap = look.gap;
  const d = { x: p1.x - p0.x, y: p1.y - p0.y };
  const L = Math.hypot(d.x, d.y) || 1;
  const n = { x: -d.y / L, y: d.x / L };
  const at = (p: Vec, k: number): Vec => ({ x: p.x + k * n.x, y: p.y + k * n.y });
  if (a.lanes) {
    for (const r of a.lanes) {
      if (r.alpha * alpha <= 0.004) continue;
      const off = r.o[0] * gap, off1 = r.o[1] * gap;
      const row: Stroke = { p0: at(p0, off), p1: at(p1, off1), color, z, alpha: r.alpha * alpha, ends, grp, ...r.look };
      if (off || off1 || r.trim || r.meet) { row.base = [p0, p1]; row.inner = { off, ...(off1 !== off ? { off1 } : {}), nbrs, trim: r.trim, meet: r.meet }; }
      lines.push(row);
    }
    return;
  }
  const row: Stroke = { p0, p1, color, z, alpha, w, ends, grp, stereo, dashed, dashFromEnd: fromEnd };
  lines.push(row);
  if (second <= 0.01) {
    if (a.nudge) { row.p0 = at(p0, a.nudge); row.p1 = at(p1, a.nudge); row.base = [p0, p1]; row.inner = { off: a.nudge, nbrs, trim: 0, meet: 1 }; }
    return;
  }
  // how "double" the bond is now: the spacing grows with it, so a forming line opens out of the bond
  const frac = alpha > 1e-6 ? Math.min(1, second / alpha) : 1;
  const off = side * frac * gap;
  // the inner line is rebuilt once the main line has been trimmed at its labels
  lines.push({ p0: at(p0, off), p1: at(p1, off), color, z, alpha: second, ends, grp, base: [p0, p1], inner: { off, nbrs }, ...secondLane(a.secondLook, look, p0, a.secondFromEnd) });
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

/** Two labels' outlines part way from one to the other (`t` 0 to 1), so a bond's end travels between them. */
function blendInk(a: Ink[], b: Ink[], t: number): Ink[] {
  if (!a.length || !b.length) return a.length ? a : b;
  return [lerpInk(unionInk(a), unionInk(b), t)];
}

function unionRel(rs: Rect[]): Rect {
  return rs.reduce((u, r) => ({ x1: Math.min(u.x1, r.x1), y1: Math.min(u.y1, r.y1), x2: Math.max(u.x2, r.x2), y2: Math.max(u.y2, r.y2) }), { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
}

const lerpR = (a: Rect, b: Rect, t: number): Rect => ({ x1: lerp(a.x1, b.x1, t), y1: lerp(a.y1, b.y1, t), x2: lerp(a.x2, b.x2, t), y2: lerp(a.y2, b.y2, t) });
const shiftR = (r: Rect, p: Vec): Rect => ({ x1: r.x1 + p.x, y1: r.y1 + p.y, x2: r.x2 + p.x, y2: r.y2 + p.y });

/** How each line from a metal to a ligand's atoms is drawn. */
const spokeMain = (b: MBond, begin: Vec): Main => ({ stereo: b.display === 'solid' ? null : { display: b.display, begin, rungs: 0 }, dashed: false, cross: false });

/** One bond as its own drawing has it, its atoms at P. */
function drawBond(lines: Stroke[], sc: MScene, bid: string, P: Map<string, Vec>, key: (k: string) => string, grp: string, z: number, alpha: number, whole?: boolean): void {
  const b = sc.bonds.get(bid)!, look = lookOf(sc, b);
  if (b.spokes) {
    // (a ligand bonded face on: a line from the metal to each of its atoms)
    const { from, to } = b.spokes, p0 = P.get(from);
    to.forEach((k, i) => {
      const p1 = P.get(k);
      if (!p0 || !p1) return;
      const main = spokeMain(b, b.spokes!.narrowAtRing ? p1 : p0);
      emit(lines, { p0, p1, side: 0, color: b.color, z, alpha, w: b.display === 'bold' ? look.bold : look.line, ends: [key(from), key(k)], grp: grp + '/' + i, second: 0, nbrs: null, main, look, whole });
    });
    return;
  }
  const side = sideOf(sc, bid, P), main = mainOf(sc, bid, P), p0 = P.get(b.b)!;
  const own = b.order > 2 || (b.order === 2 && !side) ? lanesOf(b.order, side, main.cross, false, b.order) : null, looks = own && looksOf(main, b.w, secondOf(b), look, p0);
  emit(lines, {
    p0, p1: P.get(b.e)!, side, color: b.color, z, alpha, w: b.w, ends: [key(b.b), key(b.e)], grp,
    second: b.order >= 2 ? alpha : 0, nbrs: neighbours(sc, bid, P), main, look, secondLook: secondOf(b), whole,
    lanes: own && laneRows(own, own, 0, looks!, looks!, false),
  });
}

function drawCharge(texts: TextPiece[], n: MNode, at: Vec, alpha: number): void {
  const c = n.charge;
  if (c && alpha > 0.01) texts.push({ text: c.glyph.text, x: at.x + c.glyph.dx, y: at.y + c.glyph.dy, size: c.glyph.size, color: c.color, alpha, ...styleOfRun(c.glyph, c) });
}
/** A charge's sign put on its label's box, for the bonds to stop at. */
function putSign(box: LabelBox | undefined, g: MCharge['sign'], at: Vec, alpha: number): void {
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

/** An open chain's arc, each stretch in the color of the bond it lies along (mixed towards its partner's, `to`, when it carries over). */
function arcOf(sc: MScene, chain: string[], P: Map<string, Vec>, alpha: number, to?: { sc: MScene; chain: string[]; t: number }): ArcPiece {
  const pts = chain.map((k) => P.get(k)!);
  const at = (s: MScene, ks: string[], i: number) => { const id = s.bondBetween(ks[i], ks[i + 1]); return id === undefined ? undefined : s.bonds.get(id); };
  const stretches = chain.slice(1).map((_, i) => {
    const a = at(sc, chain, i)!, b = to && at(to.sc, to.chain, i);
    const la = lookOf(sc, a), look = b ? lerpLook(la, lookOf(to!.sc, b), to!.t) : la;
    return { curves: chainArc(pts, look.gap)?.[i] ?? [], color: b ? lerpC(a.color, b.color, to!.t) : a.color, w: look.line };
  });
  return { stretches, alpha };
}

/** One drawing by itself, as its atoms stand in it: the first or last frame of a step. */
function still(sc: MScene, key: (k: string) => string, grp: (bid: string) => string): FrameData {
  const out: FrameData = { lines: [], texts: [], boxes: new Map(), rings: [], arcs: [], marks: [] };
  const P = sc.positions(), z = znorm(sc);
  for (const [id, b] of sc.bonds) drawBond(out.lines, sc, id, P, key, grp(id), z.get(b.z)!, 1);
  for (const n of sc.nodes.values()) {
    const L = n.label;
    if (L) {
      placeGlyphs(out.texts, L.glyphs, L, n.p, L.color, 1);
      out.boxes.set(key(n.key), { rects: L.boxes.map((r) => shiftR(r, n.p)), ink: L.ink.map((k) => placeInk(k, n.p)), margin: L.margin, alpha: 1, at: n.p });
    }
  }
  for (const n of sc.nodes.values()) putSign(out.boxes.get(key(n.key)), n.charge?.sign ?? n.label?.sign, n.p, 1);
  for (const n of sc.nodes.values()) { drawCharge(out.texts, n, n.p, 1); drawDots(out.texts, n, n.p, 1); drawHMark(out.marks, n, n.p, 1); }
  for (const ring of sc.circles) out.rings.push(circleOf(sc, ring, P, 1));
  for (const chain of sc.arcs) out.arcs.push(arcOf(sc, chain, P, 1));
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
    // (a by-product that stands beside what turns has no depth of its own)
    return ((depth!.get(a.b) ?? 0) + (depth!.get(a.e) ?? 0)) / 2;
  };
  const area = (ks: string[]) => Math.abs(ks.reduce((s, k, i) => { const p = PA.get(k)!, q = PA.get(ks[(i + 1) % ks.length])!; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
  const fadeOut = 1 - ramp(t, 0, dissolve);
  const fadeIn = ramp(t, 1 - dissolve, 1);

  // a line that slides is drawn once, travelling; the bonds it leaves and joins don't also fade one
  const hushSecond = new Set<string>();
  const hushArrive = new Set<string>();
  for (const s of slides) { hushSecond.add(s.src); if (s.tgtA !== null) hushSecond.add(s.tgtA); else hushArrive.add(s.tgtB); }

  const lines: Stroke[] = [], texts: TextPiece[] = [], rings: RingPiece[] = [], arcs: ArcPiece[] = [], marks: HMark[] = [];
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
      if (a.spokes && bb.spokes) {
        const sa = a.spokes, sb = bb.spokes, look = lerpLook(lookOf(A, a), lookOf(B, bb), t), to = new Set(sb.to);
        const p0 = PA.get(sa.from)!, near = t < 0.5 ? a : bb;
        const wOf = (sc: MScene, b: MBond) => (b.display === 'bold' ? lookOf(sc, b).bold : lookOf(sc, b).line);
        const spoke = (p1: Vec, k: string, i: string, alpha: number) => { if (alpha > 0.01) emit(lines, { p0, p1, side: 0, color: lerpC(a.color, bb.color, t), z, alpha, w: lerp(wOf(A, a), wOf(B, bb), t), ends: [ka(sa.from), k], grp: 'A' + aid + '/' + i, second: 0, nbrs: null, main: spokeMain(near, near.spokes!.narrowAtRing ? p1 : p0), look }); };
        // (one to an atom that is held in one of the drawings only comes or goes)
        sa.to.forEach((k, i) => { const p = PA.get(k), kept = to.delete(nmap.get(k) ?? ''); if (p) spoke(p, ka(k), String(i), kept ? 1 : fadeOut); });
        [...to].forEach((k, i) => { const p = PB.get(k); if (p) spoke(p, kb(k), 'b' + i, fadeIn); });
      }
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
    const col = lerpC(a.color, bb.color, t), wid = lerp(a.w, bb.w, t), look = lerpLook(lookOf(A, a), lookOf(B, bb), t, along);
    const most = Math.max(a.order, bb.order);
    let second = a.order >= 2 ? 1 : 0;
    let side = sideOf(A, aid, PA);
    const [near, other] = t < 0.5 ? [a, bb] : [bb, a];
    let from = near.order === 2 ? near : other;
    const sideA = side, sideB = sideFor(B, tgt, PB, first, nmap);
    const kek = !sh && !!opt.kekule?.[0].has(aid);
    const mainA = mainOf(A, aid, PA, p0), mainB = { ...mainOf(B, tgt, PB, along ? p0 : p1), fromEnd: !along };
    // the lines of a bond of three or four, or of a pair centred on it (crossed or not), each go
    // from their place in the one drawing to their place in the other
    const centred = (a.order === 2 && !sideA) || (bb.order === 2 && !sideB);
    let lanes = most > 2 && (a.order !== bb.order || a.order > 2) || centred ? { a: lanesOf(a.order, sideA, mainA.cross, false, most), b: lanesOf(bb.order, sideB, mainB.cross, !along, most) } : null;
    if (kek) {
      // the ring's double bonds hold where drawn and change in one frame
      const useB = t >= opt.kekule![1];
      from = useB ? bb : a;
      second = from.order >= 2 ? 1 : 0;
      side = useB ? sideB : side;
      if (lanes) { const l = useB ? lanes.b : lanes.a; lanes = { a: l, b: l }; }
    } else if (lanes) {
      // (nothing else to work out)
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
      lanes = null;
      // (the line it keeps moves between its place in a centred pair and the bond itself)
      nudge = (look.gap / 2) * ((a.order === 2 && !sideA ? 1 - ramp(t, 0, 0.3) : 0) + (bb.order === 2 && !sideB ? (along ? 1 : -1) * ramp(t, 0.7, 1) : 0));
    }
    const args = { p0, p1, side, color: col, z, w: wid, look, ends, grp: 'A' + aid, nbrs: neighbours(A, aid, PA), secondLook: from.order === 2 ? secondOf(from) : undefined, secondFromEnd: from === bb && !along, nudge };
    const looksA = looksOf(mainA, a.w, secondOf(a), lookOf(A, a), p0), looksB = looksOf(mainB, bb.w, secondOf(bb), lookOf(B, bb), along ? p0 : p1);
    const rows = (useB: boolean) => lanes && laneRows(lanes.a, lanes.b, t, looksA, looksB, useB);
    const differs = pairKind(mainA) !== pairKind(mainB) || (!!mainA.stereo && !!mainB.stereo && !along);
    if (differs && depth) {
      // turning, a wedge becomes a plain line (or the reverse) by cross-dissolving: both shapes,
      // one fading as the other comes
      const f = ramp(t, 0, 1);
      for (const [main, al] of [[mainA, 1 - f], [mainB, f]] as const) if (al > 0.004) emit(lines, { ...args, alpha: al, second: second * al, main, lanes: rows(main === mainB) });
      continue;
    }
    // a wedge has no halfway shape: change it in one frame, at the midpoint, or where its group
    // passes edge-on if it turns
    let tSw = 0.5;
    if (differs && turn && Math.abs(turn.theta) > 1e-6 && turn.group.includes(a.b) && turn.group.includes(a.e)) tSw = Math.min(1, Math.max(0, (Math.PI / 2) / Math.abs(turn.theta)));
    emit(lines, { ...args, alpha: 1, second, main: t >= tSw ? mainB : mainA, lanes: rows(t >= tSw) });
  }

  for (const [bid, b] of B.bonds) {
    if (binv.has(bid) || fadeIn <= 0.01 || hushArrive.has(bid)) continue;
    drawBond(lines, B, bid, PB, kb, 'B' + bid, depthB ? (depthB.get(b.b)! + depthB.get(b.e)!) / 2 : zB.get(b.z)!, fadeIn, true);
  }

  // ---- lines that travel from one bond to another (a drawing choice; nothing models electrons)
  // (each end of the way is where the drawing has the line: `side` the side it is on, 0 for the bond itself)
  const placed = (sc: MScene, bid: string, P: Map<string, Vec>, side: number, centred: boolean, label: (k: string) => MLabel | null | undefined): [Vec, Vec] => {
    const bd = sc.bonds.get(bid)!;
    const at0 = P.get(bd.b)!, at1 = P.get(bd.e)!, l0 = label(bd.b), l1 = label(bd.e);
    const out = (l: MLabel | null | undefined, at: Vec, far: Vec) => (l ? Math.min(0.45, inkCut(at, far, l.ink.map((k) => placeInk(k, at)), l.margin)) : 0);
    const q0 = lerpV(at0, at1, out(l0, at0, at1)), q1 = lerpV(at1, at0, out(l1, at1, at0));
    const L = Math.hypot(q1.x - q0.x, q1.y - q0.y) || 1e-9;
    const u = { x: (q1.x - q0.x) / L, y: (q1.y - q0.y) / L };
    const s = side * lookOf(sc, bd).gap;
    const r0 = { x: q0.x - s * u.y, y: q0.y + s * u.x }, r1 = { x: q1.x - s * u.y, y: q1.y + s * u.x };
    if (!side) return [r0, r1];
    const nb = neighbours(sc, bid, P);
    // (one of a centred pair runs on to meet the bonds beside it; an inner line stops short of them)
    if (centred) return [(l0 ? null : meetBeside(at0, r0, u, nb[0])) ?? r0, (l1 ? null : meetBeside(at1, r1, { x: -u.x, y: -u.y }, nb[1])) ?? r1];
    const g = Math.abs(s), sg = Math.sign(s);
    const cut = (l: MLabel | null | undefined, at: Vec, far: Vec, sd: number, ns: Vec[]) => (l ? 0 : Math.min((g * insetAt(at, far, sd, ns)) / L, 0.3));
    return [lerpV(r0, r1, cut(l0, at0, at1, sg, nb[0])), lerpV(r1, r0, cut(l1, at1, at0, -sg, nb[1]))];
  };
  const labelA = (k: string) => A.nodes.get(k)!.label, labelB = (k: string) => { const b = nmap.get(k); return b === undefined ? null : B.nodes.get(b)!.label; };
  for (const s of slides) {
    const sa = A.bonds.get(s.src)!, tb = B.bonds.get(s.tgtB)!, ta = s.tgtA !== null ? A.bonds.get(s.tgtA)! : null;
    const sideA = doubleSide(A, s.src, PA);
    // (of a centred pair, the line that travels is its second one)
    let [a0, a1] = placed(A, s.src, PA, sideA || -0.5, !sideA, labelA);
    let b0: Vec, b1: Vec, ends: string[];
    // whether the way starts, and ends, at the first atom of the bond as each drawing stores it
    let fromA = true, fromB: boolean;
    if (ta) {
      const sideB = sideFor(B, s.tgtB, PB, ta.b, nmap);
      fromB = nmap.get(ta.b) === tb.b;
      [b0, b1] = placed(A, s.tgtA!, PA, sideB || (fromB ? -0.5 : 0.5), !sideB, labelB);
      ends = [ka(ta.b), ka(ta.e)];
    } else {
      const inB = (k: string) => PA.get(inv.get(k)!)!;
      [b0, b1] = placed(B, s.tgtB, new Map([[tb.b, inB(tb.b)], [tb.e, inB(tb.e)]]), 0, false, (k) => B.nodes.get(k)!.label);
      fromB = true;
      ends = [ka(inv.get(tb.b)!), ka(inv.get(tb.e)!)];
      if (Math.hypot(b0.x - a0.x, b0.y - a0.y) > Math.hypot(b1.x - a0.x, b1.y - a0.y)) { [b0, b1] = [b1, b0]; ends.reverse(); fromB = false; }
    }
    let piv: Vec | null = null;
    if (ta) {
      const shared = [sa.b, sa.e].filter((k) => k === ta.b || k === ta.e);
      if (shared.length === 1) piv = PA.get(shared[0])!;
    }
    let q0: Vec, q1: Vec;
    if (piv) {
      // pivot about the shared atom, keeping the line's length, rather than cutting the chord
      const p = piv;
      const near = (u: Vec, v: Vec): [Vec, Vec] => (Math.hypot(u.x - p.x, u.y - p.y) <= Math.hypot(v.x - p.x, v.y - p.y) ? [u, v] : [v, u]);
      const wasA = a0, wasB = b0;
      [a0, a1] = near(a0, a1);
      [b0, b1] = near(b0, b1);
      if (a0 !== wasA) fromA = !fromA;
      if (b0 !== wasB) { fromB = !fromB; ends.reverse(); }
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
    // (drawn as the second line it was, then as the one it becomes)
    const wasSecond = secondLane(secondOf(sa), lookOf(A, sa), q0, !fromA), isSecond = secondLane(ta ? secondOf(tb) : undefined, lookOf(B, tb), q0, !fromB);
    lines.push({
      p0: q0, p1: q1, color: lerpC(sa.color, tb.color, t), z: lerp(zA.get(sa.z)!, zB.get(tb.z)!, t), alpha: 1, ends, grp: 'S' + s.src, placed: true,
      ...(t < 0.5 ? wasSecond : isSecond), w: lerp(wasSecond.w, isSecond.w, t), look: lerpLook(lookOf(A, sa), lookOf(B, tb), t),
    });
  }

  // ---- labels
  const box = (key: string, rects: Rect[], ink: Ink[], margin: number, alpha: number, at: Vec) => {
    const prev = boxes.get(key);
    if (!prev || alpha > prev.alpha) boxes.set(key, { rects, ink: ink.map((k) => placeInk(k, at)), margin, alpha, at });
  };
  const pushWhole = (n: MNode, P: Map<string, Vec>, key: string, alpha: number) => {
    const L = n.label;
    if (!L || alpha <= 0.01) return;
    const at = P.get(n.key)!;
    placeGlyphs(texts, L.glyphs, L, at, L.color, alpha);
    box(key, L.boxes.map((r) => shiftR(r, at)), L.ink, L.margin, alpha, at);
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
      const ink = blendInk(la.ink, lb.ink, t);
      box(ka(a), rects.map((r) => shiftR(r, at)), ink, lerp(la.margin, lb.margin, t), 1, at);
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
      box(ka(a), [shiftR(lerpR(rA, rB, t), at)], blendInk(la.ink, lb.ink, t), lerp(la.margin, lb.margin, t), 1, at);
    } else if (lb) {
      pushWhole(na, PA, ka(a), fadeOut);
      // the bond end travels between the two labels' boxes instead of popping
      const rA = unionRel(la.boxes), rB = unionRel(lb.boxes);
      const ink = blendInk(la.ink, lb.ink, t);
      boxes.set(ka(a), { rects: [shiftR(lerpR(rA, rB, t), at)], ink: ink.map((k) => placeInk(k, at)), margin: lerp(la.margin, lb.margin, t), alpha: 1, at });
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
    // (the place bonds stop at travels with the sign, or comes and goes with the label it is beside)
    const g = na.charge.sign, h = same ? nb!.charge!.sign : undefined;
    const moved = (x: Rect[], y: Rect[]) => (x.length === y.length ? x.map((r, i) => lerpR(r, y[i], t)) : t < 0.5 ? x : y);
    if (g && h) putSign(boxes.get(ka(a)), { hit: moved(g.hit, h.hit), cut: moved(g.cut, h.cut) }, PA.get(a)!, 1);
    else putSign(boxes.get(ka(a)), g, PA.get(a)!, fadeOut);
  }
  for (const [b, nb] of B.nodes) {
    if (!nb.charge) continue;
    const a = inv.get(b);
    const ca = a !== undefined ? A.nodes.get(a)!.charge : null;
    const same = !!ca && sameCharge(ca, nb.charge);
    if (!same) pushCharge(nb, PB, fadeIn);
    if (!same || !ca.sign) putSign(boxes.get(kb(b)), nb.charge.sign, PB.get(b)!, fadeIn);
  }

  // (a charge typed in a label comes and goes with the label, and stays with one that is in both)
  for (const [a, na] of A.nodes) {
    const b = nmap.get(a), other = b !== undefined ? B.nodes.get(b)!.label : null;
    putSign(boxes.get(ka(a)), na.label?.sign, PA.get(a)!, other?.sign && other.canon === na.label?.canon ? 1 : fadeOut);
  }
  for (const [b, nb] of B.nodes) putSign(boxes.get(kb(b)), nb.label?.sign, PB.get(b)!, fadeIn);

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

  // ---- aromatic circles, and the arcs along open ligands
  const keyOf = (keys: string[]) => [...keys].sort().join(',');
  const carry = <T>(as: string[][], bs: string[][], out: T[], draw: (sc: MScene, ks: string[], P: Map<string, Vec>, alpha: number, mapped?: string[]) => T) => {
    const inB = new Set(bs.map(keyOf)), carried = new Set<string>();
    for (const ks of as) {
      const mapped = ks.map((k) => nmap.get(k));
      const kept = mapped.every((k) => k !== undefined) && inB.has(keyOf(mapped as string[]));
      if (kept) carried.add(keyOf(mapped as string[]));
      const alpha = kept ? 1 : fadeOut;
      if (alpha > 0.01) out.push(draw(A, ks, PA, alpha, kept ? (mapped as string[]) : undefined));
    }
    for (const ks of bs) if (!carried.has(keyOf(ks)) && fadeIn > 0.01) out.push(draw(B, ks, PB, fadeIn));
  };
  carry(A.circles, B.circles, rings, (sc, ring, P, alpha, mapped) => circleOf(sc, ring, P, alpha, mapped && { sc: B, ring: mapped, t }));
  carry(A.arcs, B.arcs, arcs, (sc, chain, P, alpha, mapped) => arcOf(sc, chain, P, alpha, mapped && { sc: B, chain: mapped, t }));

  return { lines, texts, boxes, rings, arcs, marks };
}

/** What Save PNG Frames says it saved: the frames it could make, and how many it could not. */
export function framesSavedText(saved: number, total: number, file: string): string {
  if (saved >= total) return `Saved ${total} frames in ${file}.`;
  const missed = total - saved;
  return `Saved ${saved} of ${total} frames in ${file}; ${missed} ${missed === 1 ? 'frame' : 'frames'} could not be made.`;
}
