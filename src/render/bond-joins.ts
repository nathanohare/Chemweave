import { Vec, sub, add, mul, perp, len, angleOf } from '../geom';

/**
 * The wide end of a bond drawn as a filled band (a bold bond, or a wedge's wide end) at an
 * atom. `u` points from the atom along the bond; the band's "plus" edge is on the perp(u) side.
 * Each edge runs from at ± perp(u)·h to its far point (the other end's corner on that side).
 */
export interface WideEnd {
  id: number;
  at: Vec;
  u: Vec;
  h: number;
  farPlus: Vec;
  farMinus: Vec;
  /**
   * A stroked line (a plain or dashed bond) rather than a band: the bands beside it are mitred
   * into its edges, but its own end is left as it is, so any filler the join needs goes to the band.
   */
  line?: boolean;
}

/** Where a joined end's two corners go, and any filler triangles it owns. */
export interface EndJoin { plus: Vec; minus: Vec; fill: Vec[][] }

/** A mitre may reach this many half widths from the atom before the join falls back to a bevel. */
const MITRE_LIMIT = 4;

function meet(p1: Vec, d1: Vec, p2: Vec, d2: Vec): { at: Vec; t1: number; t2: number } | null {
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-9 * (len(d1) * len(d2) || 1)) return null;
  const w = sub(p2, p1);
  const t1 = (w.x * d2.y - w.y * d2.x) / den;
  const t2 = (w.x * d1.y - w.y * d1.x) / den;
  return { at: add(p1, mul(d1, t1)), t1, t2 };
}

/**
 * Joins the bold bands that meet at one atom, the way a stroked polyline is mitred: each pair of
 * neighbouring bands (going round the atom) has its facing edges carried to where they cross,
 * so the outline has no notch on the outside of the turn and no step on the inside (where a
 * wedge's wide end is wider than the bold bond it meets). Where the edges cross too far away
 * (a very sharp turn) the band keeps its square end and a bevel fills the gap instead. Plain and
 * dashed lines at the atom (`line` ends) take part too, so a bold bond or a wedge's wide end
 * meeting a plain bond is mitred into it rather than leaving its square corner sticking out.
 * Joins between two lines are left to lineMitres.
 */
export function joinWideEnds(ends: WideEnd[]): Map<number, EndJoin> {
  const out = new Map<number, EndJoin>();
  if (ends.length < 2) return out;
  const sorted = [...ends].sort((a, b) => angleOf(a.u) - angleOf(b.u));
  for (const e of sorted) {
    const n = perp(e.u);
    out.set(e.id, { plus: add(e.at, mul(n, e.h)), minus: sub(e.at, mul(n, e.h)), fill: [] });
  }
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i], b = sorted[(i + 1) % sorted.length];
    // the turn from a round to b (perp(u) of a faces b, -perp(u) of b faces a)
    let turn = angleOf(b.u) - angleOf(a.u);
    if (turn <= 1e-6) turn += 2 * Math.PI;
    const ja = out.get(a.id)!, jb = out.get(b.id)!;
    const pa = add(a.at, mul(perp(a.u), a.h)), pb = sub(b.at, mul(perp(b.u), b.h));
    const da = sub(a.farPlus, pa), db = sub(b.farMinus, pb);
    const m = Math.abs(turn - Math.PI) > 1e-3 ? meet(pa, da, pb, db) : null;
    const reflex = turn > Math.PI;
    // (inside a turn the edges cross ahead of the atom, outside it behind; where a wide wedge
    // meets a narrower bold bond one edge is cut short and the other carried on, either side)
    if (a.line && b.line) continue;
    const ok = m && len(sub(m.at, a.at)) <= MITRE_LIMIT * Math.max(a.h, b.h) && m.t1 < 1 && m.t2 < 1;
    if (ok) {
      ja.plus = m!.at; jb.minus = m!.at;
      // a line's square end stops at the atom: the band fills the corner out to the mitre point
      if (a.line) jb.fill.push([b.at, pa, m!.at]);
      if (b.line) ja.fill.push([a.at, pb, m!.at]);
      continue;
    }
    if (reflex) (a.line ? jb : ja).fill.push([a.at, pa, pb]);
  }
  return out;
}

/** A line's end at an atom where other lines meet it: `u` points from the atom along the line, `h` is its half width. */
export interface LineEnd { id: number; u: Vec; h: number }

/**
 * Where square-ended (butt) lines meet at an atom, the turns that leave a notch: each turn wider
 * than a straight line going round from one line to the next, as the pair of directions, keyed
 * by the line that owns it. Each is drawn as a tiny two-segment polyline through the atom, so the
 * stroke's own mitre join (or bevel, past the mitre limit) fills the notch.
 */
export function lineMitres(ends: LineEnd[]): Map<number, [Vec, Vec][]> {
  const out = new Map<number, [Vec, Vec][]>();
  if (ends.length < 2) return out;
  const sorted = [...ends].sort((a, b) => angleOf(a.u) - angleOf(b.u));
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i], b = sorted[(i + 1) % sorted.length];
    let turn = angleOf(b.u) - angleOf(a.u);
    if (turn <= 1e-6) turn += 2 * Math.PI;
    if (turn <= Math.PI + 1e-3) continue;
    const list = out.get(a.id) ?? [];
    list.push([a.u, b.u]);
    out.set(a.id, list);
  }
  return out;
}

/** The miter limit, in half line widths as a canvas measures it, that matches the bands' joins. */
export const LINE_MITRE_LIMIT = MITRE_LIMIT;

/**
 * The tip of a butt-ended line at `end` (with `out` pointing away from the line), rounded part
 * way: a short line across the end, from h − r one side to h − r the other, which stroked
 * r·2 wide with round caps reaches `r` past the end with its corners rounded to radius `r`.
 */
export function endTip(path: Path2D, end: Vec, out: Vec, h: number, r: number): void {
  if (r <= 0) return;
  const n = mul(perp(out), Math.max(0, h - Math.min(r, h)));
  path.moveTo(end.x + n.x, end.y + n.y);
  path.lineTo(end.x - n.x, end.y - n.y);
}

/**
 * Where a line running through `pt` along `u` (away from the atom at `at`) meets the nearest of the
 * bonds from that atom to `beside` on its own side, carried back from `pt`; null when it meets none.
 */
export function meetBeside(at: Vec, pt: Vec, u: Vec, beside: readonly Vec[]): Vec | null {
  const off = sub(pt, at);
  if (len(off) < 1e-9) return null;
  let best: Vec | null = null, bestT = -Infinity;
  for (const n of beside) {
    const nl = len(sub(n, at));
    if (nl < 1e-9) continue;
    const dn = mul(sub(n, at), 1 / nl);
    if (dn.x * off.x + dn.y * off.y <= 1e-9) continue;
    // pt + t·u = at + w·dn
    const den = u.x * dn.y - u.y * dn.x;
    if (Math.abs(den) < 1e-6) continue;
    const w0 = sub(at, pt);
    const t = (w0.x * dn.y - w0.y * dn.x) / den;
    const w = (w0.x * u.y - w0.y * u.x) / den;
    // (back toward the atom, not too far: a bond almost along the line would be met a long way off)
    if (t > 1e-9 || w <= 0 || w > nl / 2 || -t > len(off) * 3) continue;
    if (t > bestT) { bestT = t; best = add(pt, mul(u, t)); }
  }
  return best;
}
