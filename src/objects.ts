// Geometry of arrows and shapes: where they are (bounding boxes, hit testing), the handles a
// selected arrow or shape shows, and what dragging one of those handles does. Shared by the
// editor and the renderer.

import type { Arrow, Atom, Bond, Doc, Shape, Glue } from './model';
import { PICTURE_SHADOWS, turnsFreely } from './model';
import { Vec, Rect, add, sub, mul, perp, dist, dot, len, norm, angleOf, fromAngle, normAngle, snapAngle, distToSegment, arcCenter, DEG, turnAbout, turnedCorners } from './geom';
import { inkLine, lineNear } from './design/ink';
import { flatten, isInkId, moveSteps, shapeOutline, insideOutline, distToOutline, ports } from './design/geo';
import { cropFraction } from './render/crop';
import { pathPoints } from './arrow-path';

// ------------------------------------------------------------------ arrows

type Curve = Pick<Arrow, 'tail' | 'head' | 'sweep'> & Partial<Pick<Arrow, 'elbow' | 'from' | 'to' | 'bez' | 'equilibrium' | 'shaftSpacing'>>;

/**
 * Is this arrow drawn with square bends? One of two lines (equilibrium, retrosynthetic) is drawn straight,
 * whatever `elbow` says: a drawing saved before the Shafts list cleared it can have both.
 */
export const isElbow = (r: Partial<Pick<Arrow, 'elbow' | 'equilibrium' | 'shaftSpacing'>>): boolean => !!r.elbow && !r.equilibrium && !r.shaftSpacing;

/** Is this a curved arrow: an arc, or Bézier curves (an S-shaped arrow)? */
export const isCurved = (r: Pick<Arrow, 'sweep'> & Partial<Pick<Arrow, 'bez'>>): boolean => !!r.sweep || !!r.bez?.length;

/**
 * Which way a curved arrow turns as it comes into its head: +1 as an arc with a positive sweep
 * does, −1 the other way. A half head (fishhook) has its barb on the outside of that turn:
 * halfLeft for +1.
 */
export function headBend(r: Pick<Arrow, 'sweep'> & Partial<Pick<Arrow, 'bez'>>): number {
  if (r.bez?.length) return r.bez[r.bez.length - 1].y > 0 ? -1 : 1;
  return r.sweep < 0 ? -1 : 1;
}

/** A half head on the other side. */
export const swapHalf = (h: Arrow['headStyle']): Arrow['headStyle'] => (h === 'halfLeft' ? 'halfRight' : h === 'halfRight' ? 'halfLeft' : h);

/** A point given in the frame of the line from tail to head (as an arrow's `bez` points are), on the page. */
export function chordPoint(tail: Vec, head: Vec, q: Vec): Vec {
  const u = sub(head, tail);
  return add(tail, add(mul(u, q.x), mul(perp(u), q.y)));
}

/** A point on the page in the frame of the line from tail to head (the inverse of chordPoint). */
export function chordLocal(tail: Vec, head: Vec, p: Vec): Vec {
  const u = sub(head, tail);
  const l2 = dot(u, u) || 1;
  const d = sub(p, tail);
  return { x: dot(d, u) / l2, y: dot(d, perp(u)) / l2 };
}

/**
 * Axes this near the same length are a circle: only as much as ChemDraw's rounding of a small circle's numbers makes, so
 * an ellipse dragged past a circle keeps following the pointer.
 */
const ROUND = 0.004;

/**
 * ChemDraw's arc of an ellipse as Bézier pieces (the controls and joins between the ends, as an
 * arrow's `bez` has them, on the page): centre c, half-axes u (major) and v (minor) from it, going
 * |angularSize| degrees round from the tail, the way that ends nearer the head (half an ellipse ends
 * there both ways: then anticlockwise on the page for a positive angle, as a file has it), or the
 * way given (1: as u turns toward v). Null when it is a circle (an arc arrow draws that itself) or
 * not an ellipse at all.
 */
export function ellipseArcPoints(c: Vec, u: Vec, v: Vec, tail: Vec, head: Vec, angularSize: number, way?: 1 | -1): Vec[] | null {
  const ru = Math.hypot(u.x, u.y), rv = Math.hypot(v.x, v.y);
  if (!angularSize || !Number.isFinite(angularSize) || !ru || !rv || Math.abs(ru - rv) / Math.max(ru, rv) < ROUND) return null;
  const det = u.x * v.y - u.y * v.x;
  if (Math.abs(det) < 1e-9) return null;
  const E = (t: number) => ({ x: c.x + u.x * Math.cos(t) + v.x * Math.sin(t), y: c.y + u.y * Math.cos(t) + v.y * Math.sin(t) });
  const dE = (t: number) => ({ x: -u.x * Math.sin(t) + v.x * Math.cos(t), y: -u.y * Math.sin(t) + v.y * Math.cos(t) });
  // the tail's place on the ellipse, in its own angle
  const dx = tail.x - c.x, dy = tail.y - c.y;
  const t0 = Math.atan2((u.x * dy - u.y * dx) / det, (dx * v.y - dy * v.x) / det);
  // (no more than a whole turn: a file's huge or endless angle would otherwise make endless pieces)
  const span = Math.min(2 * Math.PI, (Math.abs(angularSize) * Math.PI) / 180);
  const off = (sg: number) => dist(E(t0 + sg * span), head);
  const nearer = off(-1) - off(1);
  // (as near as a file's two decimals can tell)
  const half = Math.abs(nearer) < Math.max(0.03, 1e-4 * Math.max(ru, rv));
  const sweep = (way ?? (half ? wayOf(angularSize, det) : nearer > 0 ? 1 : -1)) * span;
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const t1 = t0 + (sweep * i) / n, t2 = t0 + (sweep * (i + 1)) / n;
    const k = (4 / 3) * Math.tan((t2 - t1) / 4);
    const p1 = E(t1), p2 = E(t2), d1 = dE(t1), d2 = dE(t2);
    out.push({ x: p1.x + k * d1.x, y: p1.y + k * d1.y }, { x: p2.x - k * d2.x, y: p2.y - k * d2.y });
    if (i < n - 1) out.push(p2);
  }
  return out;
}

/** Which way round (1: as u turns toward v, with `det` their cross product) an AngularSize goes: positive is anticlockwise, on a page whose y runs down. */
const wayOf = (angularSize: number, det: number): 1 | -1 => (angularSize > 0) === (det < 0) ? 1 : -1;

/**
 * An arrow's ChemDraw ellipse on the page (its centre, the ends of its half-axes, its AngularSize
 * and the way it goes round, 1 as the major axis turns toward the minor), for writing it back as
 * ChemDraw's arc arrow; null once its curve is no longer that arc (reshaped, or flipped), when it
 * is drawn and saved as the curve it is.
 */
export function arrowEllipse(r: Pick<Arrow, 'tail' | 'head' | 'bez' | 'ellipse'>): { center: Vec; major: Vec; minor: Vec; angularSize: number; way: 1 | -1 } | null {
  const e = r.ellipse;
  // (one from a damaged file or clipboard may lack a point)
  if (!e?.center || !e.major || !e.minor || !r.bez?.length) return null;
  const P = (q: Vec) => chordPoint(r.tail, r.head, q);
  const center = P(e.center), major = P(e.major), minor = P(e.minor);
  const u = sub(major, center), v = sub(minor, center), bez = r.bez.map(P);
  // (a file's two decimals put the ends a little off the ellipse, so the arc from the other end, of an arrow turned round, is
  // up to 0.07 pt from the one it was read with)
  const tol = Math.max(0.08, 1e-3 * dist(r.tail, r.head));
  // the way its curve goes, not worked out again from its ends (for half an ellipse they don't say)
  for (const way of [1, -1] as const) {
    const pts = ellipseArcPoints(center, u, v, r.tail, r.head, e.angular, way);
    if (!pts || pts.length !== bez.length || pts.some((p, i) => dist(p, bez[i]) > tol)) continue;
    const size = Math.abs(e.angular);
    return { center, major, minor, way, angularSize: wayOf(size, u.x * v.y - u.y * v.x) === way ? size : -size };
  }
  return null;
}

/**
 * The ellipse a single-arc arrow runs along, on the page: its centre, two half-axes (u, then v),
 * the tail's angle in the frame of those axes and the turn to the head (radians, positive the way
 * u turns toward v). A circular arc (sweep) gives a circle with u along the tail-to-head line; a
 * ChemDraw arc arrow gives its ellipse. Null for a straight, S-shaped or reshaped arrow.
 */
export function arrowEllipseFrame(r: Pick<Arrow, 'tail' | 'head' | 'bez' | 'ellipse' | 'sweep'> & Partial<Pick<Arrow, 'equilibrium' | 'shaftSpacing' | 'elbow'>>): { c: Vec; u: Vec; v: Vec; t0: number; sweep: number } | null {
  if (r.equilibrium || r.shaftSpacing || r.elbow) return null;
  const local = (c: Vec, u: Vec, v: Vec, q: Vec) => {
    const det = u.x * v.y - u.y * v.x, dx = q.x - c.x, dy = q.y - c.y;
    return Math.atan2((u.x * dy - u.y * dx) / det, (dx * v.y - dy * v.x) / det);
  };
  const e = arrowEllipse(r);
  if (e) {
    const c = e.center, u = sub(e.major, c), v = sub(e.minor, c);
    // (no more than a whole turn, as its curve was made: an angle kept from a file past a turn)
    const span = Math.min(2 * Math.PI, (Math.abs(e.angularSize) * Math.PI) / 180);
    return { c, u, v, t0: local(c, u, v, r.tail), sweep: e.way * span };
  }
  if (!r.sweep || r.bez?.length) return null;
  const { center, radius } = arcCenter(r.tail, r.head, r.sweep);
  const d = sub(r.head, r.tail), l = len(d) || 1;
  const u = mul(d, radius / l), v = perp(u);
  return { c: center, u, v, t0: local(center, u, v, r.tail), sweep: r.sweep };
}

/**
 * A single-arc arrow along an ellipse (centre c, half-axes u and v) from angle t0 through
 * `sweep`: its ends and its curve, kept as ChemDraw's arc arrow. Axes the same length give a
 * plain circular arc.
 */
export function ellipseArrow(c: Vec, u: Vec, v: Vec, t0: number, sweep: number): Pick<Arrow, 'tail' | 'head' | 'sweep' | 'bez' | 'ellipse'> {
  const E = (t: number) => add(c, add(mul(u, Math.cos(t)), mul(v, Math.sin(t))));
  const tail = E(t0), head = E(t0 + sweep);
  // (as it is kept, so the curve made again from it has the same pieces)
  const deg = Math.round(((Math.abs(sweep) * 180) / Math.PI) * 1000) / 1000;
  // the longer half-axis is the major one, as ChemDraw keeps them
  const swap = len(u) < len(v), [a, b] = swap ? [v, u] : [u, v];
  const way = (sweep >= 0) === swap ? -1 : 1;
  const pts = ellipseArcPoints(c, a, b, tail, head, deg, way);
  if (!pts) {
    // a circle: an arc, turning the way u turns toward v
    const turn = u.x * v.y - u.y * v.x >= 0 ? 1 : -1;
    return { tail, head, sweep: sweep * turn, bez: undefined, ellipse: undefined };
  }
  const L = (q: Vec) => chordLocal(tail, head, q);
  return { tail, head, sweep: 0, bez: pts.map(L), ellipse: { center: L(c), major: L(add(c, a)), minor: L(add(c, b)), angular: wayOf(deg, a.x * b.y - a.y * b.x) === way ? deg : -deg } };
}

/**
 * An arc arrow (circular, or along an ellipse) as its width and height handles see it, with its ends fixed: the middle
 * of the line between the ends, half that line (to the head), the arc's top measured from that middle, and half the
 * angle the arc turns through. Null when it is no single arc, or is so nearly flat or closed that these mean nothing.
 */
export interface ArcSpan { mid: Vec; half: Vec; top: Vec; angle: number }

export function arcSpan(r: Parameters<typeof arrowEllipseFrame>[0]): ArcSpan | null {
  const f = arrowEllipseFrame(r);
  if (!f || dist(r.tail, r.head) < 1e-6) return null;
  const angle = Math.abs(f.sweep) / 2;
  if (!(angle > 0.25 * DEG && angle < 175 * DEG)) return null;
  const mid = mul(add(r.tail, r.head), 0.5);
  const t = f.t0 + f.sweep / 2;
  const top = sub(add(f.c, add(mul(f.u, Math.cos(t)), mul(f.v, Math.sin(t)))), mid);
  return { mid, half: sub(r.head, mid), top, angle };
}

/** The least and most an arc's width handle lets it turn (half its angle): from nearly flat sides to nearly a whole loop. */
const ARC_HALF_MIN = 5 * DEG, ARC_HALF_MAX = 165 * DEG;
/** An angle kept between those (or the arc's own, when it is already past them). */
const inArc = (a: ArcSpan, angle: number) => Math.max(Math.min(ARC_HALF_MIN, a.angle), Math.min(Math.max(ARC_HALF_MAX, a.angle), angle));

/** How far out the arc is half way up its height, for half the distance between its ends. */
const shoulderOf = (angle: number) => 0.5 * Math.sqrt((3 + Math.cos(angle)) / (1 + Math.cos(angle)));

/** Where an arc's width handle sits: on the curve, half way up, on the head's side. */
export const arcShoulder = (a: ArcSpan): Vec => add(a.mid, add(mul(a.top, 0.5), mul(a.half, shoulderOf(a.angle))));

/** An arc's width for its height: its whole ellipse's, along the line between its ends and square to it (1 for a circle). */
export function arcRatio(a: ArcSpan): number {
  const { u, v } = spanAxes(a);
  // (measured this way it changes smoothly as a leaning ellipse is reshaped)
  const along = norm(a.half), up = perp(along);
  const reach = (d: Vec) => Math.hypot(dot(u, d), dot(v, d));
  return reach(along) / Math.max(reach(up), 1e-9);
}

/** The top of an arc set straight up from the middle of its ends (an ellipse from a file may lean). */
export const upright = (a: ArcSpan): ArcSpan => { const up = perp(norm(a.half)); return { ...a, top: mul(up, dot(a.top, up)) }; };
const leans = (a: ArcSpan) => Math.abs(dot(a.top, norm(a.half))) > 1e-3 * len(a.top);

/** The centre and half-axes of an arc's ellipse, and where on it the tail is. */
function spanAxes(a: ArcSpan): { c: Vec; u: Vec; v: Vec; t0: number } {
  // two half-diameters of its ellipse (out to the side, and up to the top)...
  const cos = Math.cos(a.angle);
  const c = add(a.mid, mul(a.top, -cos / (1 - cos)));
  const U = mul(a.half, 1 / Math.sin(a.angle)), V = mul(a.top, 1 / (1 - cos));
  // ...turned to its axes, which are at right angles (as they already are unless the ellipse leans)
  const turn = Math.abs(dot(U, V)) < 1e-9 * len(U) * len(V) ? 0 : 0.5 * Math.atan2(2 * dot(U, V), dot(U, U) - dot(V, V));
  const u = add(mul(U, Math.cos(turn)), mul(V, Math.sin(turn))), v = add(mul(U, -Math.sin(turn)), mul(V, Math.cos(turn)));
  return { c, u, v, t0: Math.PI / 2 + a.angle - turn };
}

/** The half angle that makes an arc of this width-to-height ratio, with its ends and its top where they are. */
export const angleOfRatio = (a: ArcSpan, ratio: number): number =>
  inArc(a, 2 * Math.atan((ratio * len(a.top)) / Math.max(len(a.half), 1e-9)));

/** The arrow along an arc given as its span: its ends stay exactly where they are. */
export function spanArrow(r: Pick<Arrow, 'tail' | 'head'>, a: ArcSpan): Pick<Arrow, 'tail' | 'head' | 'sweep' | 'bez' | 'ellipse'> {
  const { c, u, v, t0 } = spanAxes(a);
  return { ...ellipseArrow(c, u, v, t0, -2 * a.angle), tail: { ...r.tail }, head: { ...r.head } };
}

/** A Bézier arrow's control points on the page: the tail, then two controls and an end for each curve (3n + 1 points). */
export function bezPoints(r: Pick<Arrow, 'tail' | 'head'> & Partial<Pick<Arrow, 'bez'>>): Vec[] | null {
  if (!r.bez?.length || (r.bez.length + 1) % 3) return null;
  return [r.tail, ...r.bez.map((q) => chordPoint(r.tail, r.head, q)), r.head];
}

/** The point at t (0 to 1) on one cubic Bézier curve. */
export function bezAt(p: Vec[], t: number, i = 0): Vec {
  const [a, b, c, d] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  };
}

/** One cubic curve (four points) cut at t: the part before and the part after. */
export function splitBez(p: Vec[], t: number): [Vec[], Vec[]] {
  const lerp = (a: Vec, b: Vec) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const ab = lerp(p[0], p[1]), bc = lerp(p[1], p[2]), cd = lerp(p[2], p[3]);
  const abc = lerp(ab, bc), bcd = lerp(bc, cd), m = lerp(abc, bcd);
  return [[p[0], ab, abc, m], [m, bcd, cd, p[3]]];
}

/**
 * Where along a run of curves (as bezPathAt counts) an arrow head `reach` long has its base:
 * the last point (or, from the tail, the first) that far from the end, but no further in than
 * half way.
 */
export function bezHeadBack(pts: Vec[], reach: number, atTail: boolean): number {
  const n = (pts.length - 1) / 3;
  const tip = atTail ? pts[0] : pts[pts.length - 1];
  const at = (k: number) => (atTail ? k : n - k);
  const steps = 48 * n;
  let lo = 0, hi = n / 2;
  for (let i = 1; i <= steps / 2; i++) {
    const k = (n * i) / steps;
    if (dist(bezPathAt(pts, at(k)), tip) >= reach) { hi = k; lo = (n * (i - 1)) / steps; break; }
  }
  for (let j = 0; j < 20 && hi - lo > 1e-5; j++) {
    const mid = (lo + hi) / 2;
    if (dist(bezPathAt(pts, at(mid)), tip) >= reach) hi = mid; else lo = mid;
  }
  return at(hi);
}

/** The part of a run of cubic curves from t0 to t1 (as bezPathAt counts), as a run of curves. */
export function bezSlice(pts: Vec[], t0: number, t1: number): Vec[] {
  const n = (pts.length - 1) / 3;
  const out: Vec[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, t0 - k), b = Math.min(1, t1 - k);
    if (b <= a) continue;
    let seg = pts.slice(3 * k, 3 * k + 4);
    if (b < 1) seg = splitBez(seg, b)[0];
    if (a > 0) seg = splitBez(seg, a / b)[1];
    out.push(...(out.length ? seg.slice(1) : seg));
  }
  return out;
}

/** The point at `t` along a run of cubic curves (0 at the start, the number of curves at the end). */
export function bezPathAt(pts: Vec[], t: number): Vec {
  const n = (pts.length - 1) / 3;
  const k = Math.min(n - 1, Math.max(0, Math.floor(t)));
  return bezAt(pts, Math.min(1, Math.max(0, t - k)), 3 * k);
}

/** A run of cubic curves (as bezPoints gives it) as a line of short straight pieces, `per` to a curve. */
export function sampleBez(pts: Vec[], per = 48): Vec[] {
  const n = (pts.length - 1) / 3;
  // (one of thousands of curves, each short, in fewer pieces: at most about 20,000, or 4 to a curve)
  if (n * per > 20_000) per = Math.max(Math.min(4, per), Math.floor(20_000 / n));
  const out: Vec[] = [];
  for (let i = 0; i <= n * per; i++) out.push(bezPathAt(pts, i / per));
  return out;
}

/** The length of a line through `pts`. */
export function polylineLength(pts: Vec[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

/** The point a fraction `t` (0 to 1) of the way along a line through `pts`, and the way the line runs there. */
export function polylineAt(pts: Vec[], t: number): { at: Vec; dir: Vec } {
  const want = polylineLength(pts) * Math.min(1, Math.max(0, t));
  let gone = 0;
  let dir: Vec = { x: 1, y: 0 };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = dist(a, b);
    if (l < 1e-9) continue;
    dir = mul(sub(b, a), 1 / l);
    if (gone + l >= want) return { at: add(a, mul(dir, want - gone)), dir };
    gone += l;
  }
  return { at: pts[pts.length - 1] ?? { x: 0, y: 0 }, dir };
}

// ------------------------------------------------------------------ connectors

/** Which way out of a shape each connection point faces (top, right, bottom, left). */
export const PORT_OUT: Vec[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];

/** A shape's connection points (the middles of its sides), or null for lines, brackets and ink. */
export function shapePorts(s: Shape): Vec[] | null {
  if (s.kind === 'line' || s.kind === 'bracket' || s.kind === 'symbol' || (s.kind === 'geo' && isInkId(s.geo))) return null;
  const rot = shapeTurn(s);
  // the shape's own sides (not its shadow or frame, which bounds and repainting count)
  const ps = ports(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2));
  // a turned shape's connection points turn with it
  return rot ? ps.map((p) => turnAbout(p, shapeMid(s), rot)) : ps;
}

export function gluePoint(s: Shape, port: number): Vec {
  const p = shapePorts(s);
  if (!p) return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  // (a damaged file's port may be no whole number)
  return p[Math.max(0, Math.min(p.length - 1, Math.floor(port) || 0))];
}

/** The connection point nearest `p` within `tol`, on any shape that has them (the top one first). */
export function portNear(shapes: Iterable<Shape>, p: Vec, tol: number, skip?: number): (Glue & { at: Vec }) | null {
  let best: (Glue & { at: Vec }) | null = null, bd = Infinity;
  for (const s of shapes) {
    if (s.id === skip) continue;
    const ps = shapePorts(s);
    if (!ps) continue;
    ps.forEach((q, i) => {
      const d = dist(q, p);
      // (as near but for rounding is as near: the top shape's point)
      if (d <= tol && d < bd - 1e-6) { bd = d; best = { shape: s.id, port: i, at: q }; }
    });
  }
  return best;
}

/** How far each shape (by its id) is turned, in degrees, for an elbow connector stuck to it (0 for one not there). */
export type TurnOf = (shape: number) => number;

/** The turns of a drawing's shapes, as its elbow connectors are routed by them. */
export const turnsIn = (shapes: ReadonlyMap<number, Shape>): TurnOf => (id) => { const s = shapes.get(id); return s ? shapeTurn(s) : 0; };

/** How far an elbow connector runs straight out of a shape before it bends. */
export const ELBOW_STUB = 12;

/** Which way an elbow leaves the connection point `g`: out of that side of its shape as turned, to the nearest of up, right, down and left. */
function portOut(g: Glue | undefined, turnOf?: TurnOf): Vec | null {
  const out = g ? PORT_OUT[g.port] : undefined;
  if (!g || !out) return null;
  const turn = turnOf?.(g.shape) ?? 0;
  if (!Number.isFinite(turn)) return out;
  // (whole quarter turns, half way going on to the next, so 45° is the same on every computer)
  const quarters = Math.floor(turn / 90 + 0.5 + 1e-9);
  return PORT_OUT[(((g.port + quarters) % 4) + 4) % 4];
}

/**
 * An elbow connector's corners, tail to head: out of each shape square to its side (a short
 * stub), then across and along. `turnOf` tells how far the
 * shapes are turned (turnsIn); without it they count as upright.
 */
export function elbowRoute(r: Curve, turnOf?: TurnOf): Vec[] {
  const stub = ELBOW_STUB;
  const outT = portOut(r.from, turnOf), outH = portOut(r.to, turnOf);
  const dx = r.head.x - r.tail.x, dy = r.head.y - r.tail.y;
  const horiz = (v: Vec | null, fallback: boolean) => (v ? v.x !== 0 : fallback);
  const across = Math.abs(dx) >= Math.abs(dy);
  const a = outT ? add(r.tail, mul(outT, stub)) : r.tail;
  const b = outH ? add(r.head, mul(outH, stub)) : r.head;
  const sh = horiz(outT, across), eh = horiz(outH, across);
  let mid: Vec[];
  if (sh && eh) { const mx = (a.x + b.x) / 2; mid = [{ x: mx, y: a.y }, { x: mx, y: b.y }]; }
  else if (!sh && !eh) { const my = (a.y + b.y) / 2; mid = [{ x: a.x, y: my }, { x: b.x, y: my }]; }
  else if (sh) mid = [{ x: b.x, y: a.y }];
  else mid = [{ x: a.x, y: b.y }];
  const pts = [r.tail, a, ...mid, b, r.head];
  // drop repeated points and the middle of three in a line
  const out: Vec[] = [];
  for (const p of pts) {
    if (out.length && dist(out[out.length - 1], p) < 0.01) continue;
    if (out.length >= 2) {
      const u = out[out.length - 2], v = out[out.length - 1];
      if (Math.abs((v.x - u.x) * (p.y - v.y) - (v.y - u.y) * (p.x - v.x)) < 0.01 && dot(sub(v, u), sub(p, v)) >= 0) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Point halfway along an arrow (on the arc, for curved arrows; on its route, for an elbow connector: elbowRoute, which `turnOf` is for). */
export function arrowMid(r: Curve, turnOf?: TurnOf): Vec {
  if (isElbow(r)) return polylineAt(elbowRoute(r, turnOf), 0.5).at;
  const bz = bezPoints(r);
  if (bz) return bezPathAt(bz, (bz.length - 1) / 6);
  if (!r.sweep) return mul(add(r.tail, r.head), 0.5);
  const { center, radius } = arcCenter(r.tail, r.head, r.sweep);
  return add(center, fromAngle(angleOf(sub(r.tail, center)) + r.sweep / 2, radius));
}

/**
 * Sweep (radians) of the arc from `tail` to `head` that passes through `p`: positive when it
 * bulges to the left of the tail→head direction as seen on screen, 0 for a point on the line.
 */
export function sweepThrough(tail: Vec, head: Vec, p: Vec): number {
  const c = sub(head, tail);
  const l = len(c);
  if (l < 1e-6) return 0;
  const n = perp(mul(c, 1 / l));
  // the arc's height above the middle of the chord (its sagitta) fixes the sweep
  const s = dot(sub(mul(add(tail, head), 0.5), p), n);
  return 4 * Math.atan((2 * s) / l);
}

/** Points along an arrow's line (two for a straight arrow), for highlighting and bounds. */
export function arrowPoints(r: Curve, steps = 24, turnOf?: TurnOf): Vec[] {
  if (isElbow(r)) return elbowRoute(r, turnOf);
  const bz = bezPoints(r);
  if (bz) {
    const n = (bz.length - 1) / 3;
    return Array.from({ length: steps + 1 }, (_, i) => bezPathAt(bz, (n * i) / steps));
  }
  if (!r.sweep) return [r.tail, r.head];
  const { center, radius } = arcCenter(r.tail, r.head, r.sweep);
  const a0 = angleOf(sub(r.tail, center));
  const out: Vec[] = [];
  for (let i = 0; i <= steps; i++) out.push(add(center, fromAngle(a0 + (r.sweep * i) / steps, radius)));
  return out;
}

/** Half the distance between the two shafts of an equilibrium or retrosynthetic arrow. */
export function shaftOffset(r: Pick<Arrow, 'equilibrium' | 'shaftSpacing'>): number {
  return r.equilibrium ? 1.5 : r.shaftSpacing ? r.shaftSpacing / 2 : 0;
}

/** How high the waves of an equilibrium arrow's two shafts may be, so that they stay a line's width apart, or with a thick line half as far as two straight ones; any height for another arrow. */
export const waveRoom = (r: Pick<Arrow, 'equilibrium' | 'shaftSpacing'>, lw: number): number => (r.equilibrium ? Math.max(0, shaftOffset(r) - lw, (shaftOffset(r) - lw / 2) / 2) : Infinity);

/** How far a wavy arrow's crests reach from its line (traceWave), its own width or else the drawing's (`lineWidth`); 0 for any other. */
const waveReach = (r: Pick<Arrow, 'line' | 'lineWidth' | 'equilibrium' | 'shaftSpacing'>, lineWidth: number): number => {
  const lw = r.lineWidth ?? lineWidth;
  return r.line === 'wavy' ? Math.min(2 * lw, waveRoom(r, lw)) : 0;
};

/** `lineWidth`: the drawing's own, for an arrow with none. */
export function arrowBox(r: Arrow, turnOf?: TurnOf, lineWidth = 2): Rect {
  // (a bent double arrow's outer shaft and its head stick out past the curve by both; a wavy line's waves by 2.5 line widths)
  const pad = (isCurved(r) ? r.headWidth + shaftOffset(r) : Math.max(r.headWidth, shaftOffset(r))) + 1 + 1.25 * waveReach(r, lineWidth);
  // (a retrosynthetic arrow's arms reach past its shafts by the head's width)
  return padRect(boxOf(arrowPoints(r, 24, turnOf)), r.shaftSpacing && !r.equilibrium && !isCurved(r) ? pad + Math.min(r.headWidth, shaftOffset(r)) : pad);
}

/** Whether `p` is on one of the two barbs of an equilibrium arrow, which stand out past its shafts: one at its head, one at its tail on the other side. */
function onBarbs(r: Arrow, p: Vec, tol: number): boolean {
  const pts = arrowPoints(r, 24);
  // (a short straight arrow's heads are shortened as its shaft is)
  const back = isCurved(r) ? r.headLength : Math.min(r.headLength, 0.6 * dist(r.head, r.tail));
  return [pts, [...pts].reverse()].some((l) => {
    const tip = l[l.length - 1], d = norm(sub(tip, l[l.length - 2])), out = perp(d);
    return distToSegment(p, sub(tip, mul(out, shaftOffset(r))), sub(sub(tip, mul(d, back)), mul(out, shaftOffset(r) + r.headWidth))) <= tol;
  });
}

/** Whether `p` is on one of the two arms of a retrosynthetic arrow's open head, which reach past its shafts by the head's width. */
function onArms(r: Arrow, p: Vec, tol: number): boolean {
  const l = dist(r.head, r.tail);
  if (l < 0.1) return false;
  const path = isCurved(r) ? pathPoints(r) : null, back = sub(r.head, path ? bezPathAt(path, bezHeadBack(path, r.headLength, false)) : r.tail);
  const d = norm(back), hl = Math.min(r.headLength, path ? len(back) : 0.6 * l), out = mul(perp(d), shaftOffset(r) + r.headWidth), base = sub(r.head, mul(d, hl));
  return [out, mul(out, -1)].some((x) => distToSegment(p, add(base, x), r.head) <= tol);
}

/** Whether a click at `p` is on the arrow. `lineWidth`: the drawing's own, for an arrow with none. */
export function arrowHit(r: Arrow, p: Vec, tol: number, turnOf?: TurnOf, lineWidth = 0): boolean {
  if (r.equilibrium && !isElbow(r) && onBarbs(r, p, tol)) return true;
  if (r.shaftSpacing && !r.equilibrium && onArms(r, p, tol)) return true;
  tol += waveReach(r, lineWidth);
  if (isElbow(r)) {
    const pts = elbowRoute(r, turnOf);
    for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
    return false;
  }
  if (r.bez?.length) {
    const pts = arrowPoints(r, 48);
    for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= tol + shaftOffset(r)) return true;
    return false;
  }
  if (!r.sweep) return distToSegment(p, r.tail, r.head) <= tol + shaftOffset(r);
  const { center, radius } = arcCenter(r.tail, r.head, r.sweep);
  if (Math.abs(dist(p, center) - radius) > tol + shaftOffset(r)) return false;
  const a0 = angleOf(sub(r.tail, center)), a = angleOf(sub(p, center));
  const along = r.sweep > 0 ? normAngle(a - a0) : normAngle(a0 - a);
  const slack = tol / Math.max(radius, 1e-6);
  return along <= Math.abs(r.sweep) + slack || along >= 2 * Math.PI - slack;
}

// ------------------------------------------------------------------ shapes

// Bracket proportions, measured from ChemDraw 25 drawing its own square, round and curly
// brackets at several heights: the lips (and the curly hooks) are 0.07 of the spine, a round
// bracket is a circular arc that bows out by 0.135 of it, and a curly bracket's point stands out by 0.08 of it.
const LIP = 0.07, BOW = 0.135, POINT = 0.08;

/** Length of a bracket's lips (the short ends), from the length of its spine. */
export function bracketLip(spine: number): number {
  return Math.max(1.5, spine * LIP);
}

/** How far a bracket reaches out sideways from its spine, on either side. */
export function bracketReach(s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2' | 'bracket'>): number {
  const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  if (s.bracket === 'round') return l * BOW;
  if (s.bracket === 'curly') return Math.max(bracketLip(l), Math.max(2, l * POINT));
  return bracketLip(l);
}

/** Path pieces: move, line, quadratic curve, and circular arc (centre, radius, start and end angle, anticlockwise). */
export type PathStep = ['M', Vec] | ['L', Vec] | ['Q', Vec, Vec] | ['A', Vec, number, number, number, boolean];

/**
 * Outline of one bracket from p to q, opening to the right of that direction (where a square
 * bracket's lips point). A round bracket is a shallow arc with its ends on the spine; a curly
 * one has rounded hooks, straight runs and a point in the middle.
 */
export function bracketPath(p: Vec, q: Vec, kind: Shape['bracket']): PathStep[] {
  const l = dist(p, q);
  const d = mul(sub(q, p), 1 / (l || 1)), n = perp(d);
  const at = (o: Vec, along: number, out: number): Vec => add(o, add(mul(d, along), mul(n, -out)));
  const m = mul(add(p, q), 0.5);
  if (kind === 'round') {
    // circular arc through both ends, its middle BOW × l out from the spine
    const sag = BOW * l, r = (l * l) / 4 / (2 * sag) + sag / 2;
    const c = at(m, 0, sag - r);
    const a0 = angleOf(sub(p, c)), a1 = angleOf(sub(q, c));
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    return [['M', p], ['A', c, r, a0, a1, turn < 0]];
  }
  const lip = bracketLip(l);
  if (kind === 'curly') {
    const r = Math.min(lip, l / 4), tip = Math.max(2, l * POINT), t = Math.min(0.8 * tip, l / 4);
    return [
      ['M', at(p, 0, -r)], ['Q', p, at(p, r, 0)], ['L', at(m, -t, 0)], ['Q', m, at(m, 0, tip)],
      ['Q', m, at(m, t, 0)], ['L', at(q, -r, 0)], ['Q', q, at(q, 0, -r)],
    ];
  }
  return [['M', at(p, 0, -lip)], ['L', p], ['L', q], ['L', at(q, 0, -lip)]];
}

/**
 * Points along a drawn bracket, close together, one list for each half of a pair: down its spine from end
 * to end, and along its outline (`drawn`), which bows out from the spine and has lips.
 */
export function bracketPoints(s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2' | 'bracket' | 'pair'>, drawn: boolean): Vec[][] {
  const p = { x: s.x1, y: s.y1 }, q = { x: s.x2, y: s.y2 }, l = dist(p, q);
  const n = Math.min(400, Math.max(24, Math.ceil(l / 5))), steps = Array.from({ length: n + 1 }, (_, k) => k / n);
  const between = (a: Vec, b: Vec): Vec[] => steps.map((t) => add(mul(a, 1 - t), mul(b, t)));
  const along = (a: Vec, b: Vec): Vec[] => {
    if (!drawn || l < 0.1) return between(a, b);
    let at = a;
    return bracketPath(a, b, s.bracket).flatMap((st) => {
      if (st[0] === 'A') {
        const [, c, r, from, to, back] = st, whole = 2 * Math.PI, turn = (((back ? from - to : to - from) % whole) + whole) % whole;
        return steps.map((t) => { const w = from + (back ? -turn : turn) * t; return { x: c.x + r * Math.cos(w), y: c.y + r * Math.sin(w) }; });
      }
      const was = at;
      at = st[0] === 'Q' ? st[2] : st[1];
      if (st[0] === 'M') return [at];
      if (st[0] === 'L') return between(was, at);
      const [, mid, end] = st;
      return steps.map((t) => add(add(mul(was, (1 - t) * (1 - t)), mul(mid, 2 * t * (1 - t))), mul(end, t * t)));
    });
  };
  if (!s.pair || l < 0.1) return [along(p, q)];
  // (the other half mirrors this one, 0.6 of its length to the right of it, as drawn)
  const o = mul(perp(mul(sub(q, p), 1 / l)), l * 0.6);
  return [along(p, q), along(add(q, o), add(p, o))];
}

/** Is this oval a circle? */
export const isCircle = (s: Shape): boolean => s.kind === 'oval' && Math.abs(Math.abs(s.x2 - s.x1) - Math.abs(s.y2 - s.y1)) < 0.01;

/**
 * The order shapes are drawn in, back to front: by their place in the order (set by Bring to
 * Front and Send to Back), and where that is the same, filled shapes behind outlines.
 */
export function shapeOrder(shapes: Shape[]): Shape[] {
  return shapes.slice().sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || (b.filled ? 1 : 0) - (a.filled ? 1 : 0) || a.id - b.id);
}

/** The middle of a shape's box: what a turned shape turns about. */
export const shapeMid = (s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });

/** How far a shape is turned (degrees clockwise), 0 for shapes that don't turn. */
export const shapeTurn = (s: Shape): number => (s.rot && turnsFreely(s) ? s.rot : 0);

/** The corners of a shape's box as it shows on the page (turned with it), top left first, clockwise. */
export function shapeCorners(s: Shape): Vec[] {
  const r = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
  return turnedCorners(r, shapeMid(s), shapeTurn(s));
}

/**
 * A shape's own box (its corners, without a bracket's lips, a shadow or a frame) as it shows on
 * the page: turned with it, so a turned picture or table takes the room it shows in. The same as
 * its corners for one not turned.
 */
export function shapeRect(s: Shape): Rect {
  return shapeTurn(s) ? boxOf(shapeCorners(s)) : { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
}

export function shapeBox(s: Shape): Rect {
  const rot = shapeTurn(s);
  const r = flatBox(s);
  return withPictureShadow(s, rot ? boxOf(turnedCorners(r, shapeMid(s), rot)) : r);
}

/** `r`, a picture's box as it shows, with its shadow, which falls down and to the right of the page however the picture is turned (renderer.ts). */
function withPictureShadow(s: Shape, r: Rect): Rect {
  const sh = s.kind === 'picture' && s.look?.shadow ? PICTURE_SHADOWS[s.look.shadow] : null;
  if (!sh) return r;
  // (counted from the picture's own edge, as its frame is: half the line sits outside it)
  const past = Math.max(0, sh.off + sh.blur - (s.look!.line ?? 0) / 2);
  return { ...r, x2: r.x2 + past, y2: r.y2 + past };
}

/**
 * Everything a shape paints, as it shows on the page: its box (a bracket's lips, and the other
 * half of a pair), its glow and shadow round it and its reflection below it (Shape Effects), all
 * turned with it. What is drawn where a tile or an edit reaches is found with this. `lineWidth`:
 * the drawing's (Doc.style), which a box's or oval's shadow goes by when it has no size of its own.
 */
export function paintedBox(s: Shape, lineWidth: number): Rect {
  let r = flatBox(s, lineWidth);
  if (s.kind === 'bracket' && s.pair) {
    // the other half mirrors this one, 0.6 of its length to the right of it (as drawn)
    const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1), reach = bracketReach(s);
    const n = l > 0 ? perp(mul(sub({ x: s.x2, y: s.y2 }, { x: s.x1, y: s.y1 }), 1 / l)) : { x: 0, y: 0 };
    const o = mul(n, l * 0.6);
    const far = [{ x: s.x1 + o.x, y: s.y1 + o.y }, { x: s.x2 + o.x, y: s.y2 + o.y }];
    r = { x1: Math.min(r.x1, ...far.map((v) => v.x - reach)), y1: Math.min(r.y1, ...far.map((v) => v.y - reach)), x2: Math.max(r.x2, ...far.map((v) => v.x + reach)), y2: Math.max(r.y2, ...far.map((v) => v.y + reach)) };
  }
  const w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
  const shadow = s.shadow && s.kind !== 'rect' && s.kind !== 'oval' ? (s.shadowSize ?? Math.max(4, 0.04 * Math.min(w, h))) + (s.shadowBlur ?? 0) : 0;
  const pad = Math.max(s.glow?.size ?? 0, shadow);
  const below = s.reflection ? h * s.reflection.size + (s.reflection.dist ?? 0) : 0;
  r = { x1: r.x1 - pad, y1: r.y1 - pad, x2: r.x2 + pad, y2: r.y2 + pad + below };
  const rot = shapeTurn(s);
  return withPictureShadow(s, rot ? boxOf(turnedCorners(r, shapeMid(s), rot)) : r);
}

/** How far a box's or an oval's shadow sticks out, as drawn: its own size, else four of the drawing's line widths (ChemDraw's). */
export const boxShadow = (s: Pick<Shape, 'shadowSize'>, lineWidth: number): number => Math.max(0, s.shadowSize ?? 4 * lineWidth);

/** A shape's box before it is turned (with its shadow and frame; not a picture's shadow, which doesn't turn with it: withPictureShadow). */
function flatBox(s: Shape, lineWidth = 0.6): Rect {
  const r = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
  if (s.kind === 'bracket') return padRect(r, bracketReach(s));
  if ((s.kind === 'rect' || s.kind === 'oval') && s.shadow) return { ...r, x2: r.x2 + boxShadow(s, lineWidth), y2: r.y2 + boxShadow(s, lineWidth) };
  if (s.kind === 'picture' && s.look) {
    // half the frame's line sits outside the picture
    return padRect(r, (s.look.line ?? 0) / 2);
  }
  return r;
}

/** Is p on the shape? Open shapes are picked up by their outline, filled ones anywhere inside. */
export function shapeHit(s: Shape, p: Vec, tol: number): boolean {
  const rot = shapeTurn(s);
  if (rot) p = turnAbout(p, shapeMid(s), -rot);
  const a = { x: s.x1, y: s.y1 }, b = { x: s.x2, y: s.y2 };
  const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  switch (s.kind) {
    case 'line':
      return distToSegment(p, a, b) <= tol;
    case 'bracket':
      return distToSegment(p, a, b) <= tol + bracketReach(s) / 2;
    case 'symbol':
    case 'picture':
    case 'table':
      return p.x >= x1 - tol && p.x <= x2 + tol && p.y >= y1 - tol && p.y <= y2 + tol;
    case 'rect': {
      const inside = p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
      if (s.filled || s.picture) return p.x >= x1 - tol && p.x <= x2 + tol && p.y >= y1 - tol && p.y <= y2 + tol;
      const edge = Math.min(Math.abs(p.x - x1), Math.abs(p.x - x2), Math.abs(p.y - y1), Math.abs(p.y - y2));
      const near = p.x >= x1 - tol && p.x <= x2 + tol && p.y >= y1 - tol && p.y <= y2 + tol;
      return near && (!inside || edge <= tol);
    }
    case 'geo': {
      // (a page of handwriting is hundreds of lines of ink: only those by the point are worked out)
      if (isInkId(s.geo)) {
        if (p.x < x1 - tol || p.x > x2 + tol || p.y < y1 - tol || p.y > y2 + tol) return false;
        const line = inkLine(s)!;
        return lineNear(line.pts, line.width, p, tol);
      }
      // the outline itself, and inside it when filled (or when it has text)
      const out = shapeOutline(s, x2 - x1, y2 - y1);
      const polys = flatten(moveSteps(out.body, x1, y1));
      if ((s.filled || s.text) && insideOutline(polys, p)) return true;
      return distToOutline(polys, p) <= tol || (!!out.lines && distToOutline(flatten(moveSteps(out.lines, x1, y1)), p) <= tol);
    }
    case 'ring':
      // a ring's fill is picked up anywhere inside the ring
      return !!s.poly && s.poly.length > 2 && insideOutline([s.poly], p);
    case 'oval': {
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = Math.max((x2 - x1) / 2, 1e-6), ry = Math.max((y2 - y1) / 2, 1e-6);
      const k = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
      if (s.filled) return k <= 1 + tol / Math.min(rx, ry);
      // distance from p to the outline, measured along the line from the centre
      const off = Math.hypot(p.x - cx, p.y - cy);
      return (k < 1e-9 ? Math.min(rx, ry) : off * Math.abs(1 - 1 / k)) <= tol;
    }
  }
}

// ------------------------------------------------------------------ handles

export type HandleId = 'tail' | 'head' | 'mid' | 'ea' | 'eb' | `b${number}` | 'p1' | 'p2' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface Handle {
  /** 'caption': a text box's corner or edge in Slides and Design (it resizes the box, as in PowerPoint). 'group': a whole group's (id: its number), which resizes every member. */
  kind: 'arrow' | 'shape' | 'caption' | 'group';
  id: number;
  which: HandleId;
  at: Vec;
  /** How far it is drawn off the point it stands for (an arrow's middle moved clear of its conditions). */
  off?: Vec;
}

export function arrowHandles(r: Arrow): Handle[] {
  const h = (which: HandleId, at: Vec): Handle => ({ kind: 'arrow', id: r.id, which, at });
  // an S-shaped (Bézier) arrow: a handle on each control point (and join) instead of the middle
  // an arc arrow along an ellipse: diamonds on the curve itself, one for its width and one (its top) for its height
  const ef = r.ellipse ? arcSpan(r) : null;
  if (ef) return [h('tail', r.tail), h('head', r.head), h('ea', arcShoulder(ef)), h('eb', add(ef.mid, ef.top))];
  const bz = bezPoints(r);
  if (bz) return [h('tail', r.tail), h('head', r.head), ...bz.slice(1, -1).map((p, i) => h(`b${i}`, p))];
  // an elbow connector's bends follow its ends, so it has no middle handle
  if (isElbow(r)) return [h('tail', r.tail), h('head', r.head)];
  // a curved arrow also gets the width diamond (its middle is already its height)
  const cf = r.sweep ? arcSpan(r) : null;
  return [h('tail', r.tail), h('head', r.head), h('mid', arrowMid(r)), ...(cf ? [h('ea', arcShoulder(cf))] : [])];
}

export function shapeHandles(s: Shape): Handle[] {
  const rot = shapeTurn(s), mid = shapeMid(s);
  const h = (which: HandleId, x: number, y: number): Handle => ({ kind: 'shape', id: s.id, which, at: turnAbout({ x, y }, mid, rot) });
  if (s.kind === 'line' || s.kind === 'bracket') return [h('p1', s.x1, s.y1), h('p2', s.x2, s.y2)];
  // (a ring's fill follows its ring: the ring is what is resized)
  if (s.kind === 'symbol' || s.kind === 'table' || s.picture || s.smart || (s.kind === 'ring' && s.ring)) return [];
  const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const corners = [h('nw', x1, y1), h('ne', x2, y1), h('se', x2, y2), h('sw', x1, y2)];
  // a circle stays a circle, so it only gets corners
  return isCircle(s) ? corners : [...corners, h('n', mx, y1), h('e', x2, my), h('s', mx, y2), h('w', x1, my)];
}

/** A text box's handles (Slides, Design): its four corners and the middles of its edges, on its frame. */
export function textBoxHandles(id: number, f: { x1: number; y1: number; x2: number; y2: number }): Handle[] {
  const h = (which: HandleId, x: number, y: number): Handle => ({ kind: 'caption', id, which, at: { x, y } });
  const mx = (f.x1 + f.x2) / 2, my = (f.y1 + f.y2) / 2;
  return [h('nw', f.x1, f.y1), h('n', mx, f.y1), h('ne', f.x2, f.y1), h('e', f.x2, my), h('se', f.x2, f.y2), h('s', mx, f.y2), h('sw', f.x1, f.y2), h('w', f.x1, my)];
}

const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };

/**
 * Cropping a picture by dragging a handle to `p`: the edge moves and the part of the picture
 * beyond it is cut off (or uncovered again), while the rest stays where it was.
 */
export function dragCropHandle(s: Shape, which: HandleId, p: Vec): Partial<Shape> {
  return turnedDrag(s, which, () => flatCrop(s, which, turnAbout(p, shapeMid(s), -shapeTurn(s))));
}

/**
 * A handle of a turned shape dragged: `f` works in the shape's own frame (the point turned back),
 * and the box then moves so the side or corner across from the handle stays where it is on the page.
 */
function turnedDrag(s: Shape, which: HandleId, f: () => Partial<Shape>): Partial<Shape> {
  const patch = f();
  const rot = shapeTurn(s);
  if (!rot || patch.x1 === undefined || patch.y1 === undefined || patch.x2 === undefined || patch.y2 === undefined) return patch;
  const c = shapeMid(s), nc = shapeMid(patch as Rect);
  if (dist(c, nc) < 1e-9) return patch;
  const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  const a = { x: which.includes('w') ? x2 : which.includes('e') ? x1 : c.x, y: which.includes('n') ? y2 : which.includes('s') ? y1 : c.y };
  const d = sub(turnAbout(a, c, rot), turnAbout(a, nc, rot));
  return { ...patch, x1: patch.x1 + d.x, y1: patch.y1 + d.y, x2: patch.x2 + d.x, y2: patch.y2 + d.y };
}

/**
 * A crop (fractions of the picture's own sides) as the sides show, or back: a picture flipped
 * across shows its left side on the right (Shape.flipH), flipped up and down its top at the bottom.
 */
function shownCrop(s: Shape, c: { l: number; t: number; r: number; b: number }): { l: number; t: number; r: number; b: number } {
  return { l: s.flipH ? c.r : c.l, r: s.flipH ? c.l : c.r, t: s.flipV ? c.b : c.t, b: s.flipV ? c.t : c.b };
}

function flatCrop(s: Shape, which: HandleId, p: Vec): Partial<Shape> {
  const c = shownCrop(s, s.crop ?? NO_CROP);
  let x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  // size of the whole picture, uncropped
  const W = (x2 - x1) / cropFraction(c.l, c.r), H = (y2 - y1) / cropFraction(c.t, c.b);
  const minW = Math.min(0.02, cropFraction(c.l, c.r)), minH = Math.min(0.02, cropFraction(c.t, c.b));
  if (which.includes('w')) { const l = clamp(c.l + (p.x - x1) / W, 0, 1 - c.r - minW); x1 += (l - c.l) * W; c.l = l; }
  if (which.includes('e')) { const r = clamp(c.r + (x2 - p.x) / W, 0, 1 - c.l - minW); x2 -= (r - c.r) * W; c.r = r; }
  if (which.includes('n')) { const t = clamp(c.t + (p.y - y1) / H, 0, 1 - c.b - minH); y1 += (t - c.t) * H; c.t = t; }
  if (which.includes('s')) { const b = clamp(c.b + (y2 - p.y) / H, 0, 1 - c.t - minH); y2 -= (b - c.b) * H; c.b = b; }
  return { x1, y1, x2, y2, crop: c.l || c.t || c.r || c.b ? shownCrop(s, c) : undefined };
}

/**
 * A picture with its edges cut to `crop` (fractions of the whole picture from each side): the
 * part still showing stays where it is, at the same scale. Crops that leave nothing are reduced.
 */
export function cropTo(s: Shape, crop: { l: number; t: number; r: number; b: number }): Partial<Shape> {
  // (a turned picture turns about its middle, which the cut moves: the corner named makes no difference here)
  return turnedDrag(s, 'se', () => flatCropTo(s, crop));
}

function flatCropTo(s: Shape, crop: { l: number; t: number; r: number; b: number }): Partial<Shape> {
  const c = s.crop ?? NO_CROP;
  let x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  const W = (x2 - x1) / cropFraction(c.l, c.r), H = (y2 - y1) / cropFraction(c.t, c.b);
  // An imported crop can already be narrower than the editing minimum.
  const minW = Math.min(0.02, cropFraction(c.l, c.r)), minH = Math.min(0.02, cropFraction(c.t, c.b));
  const l = clamp(crop.l, 0, 1 - minW), r = clamp(crop.r, 0, 1 - minW - l);
  const t = clamp(crop.t, 0, 1 - minH), b = clamp(crop.b, 0, 1 - minH - t);
  // (the sides as they show: flipped, the picture's left side is on the right)
  const was = shownCrop(s, c), to = shownCrop(s, { l, t, r, b });
  x1 += (to.l - was.l) * W;
  x2 -= (to.r - was.r) * W;
  y1 += (to.t - was.t) * H;
  y2 -= (to.b - was.b) * H;
  return { x1, y1, x2, y2, crop: l || t || r || b ? { l, t, r, b } : undefined };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A picture resized from a corner keeps its proportions (unless `free`); from an edge it stretches. */
function dragPictureHandle(s: Shape, which: HandleId, p: Vec, free: boolean, how: ResizeHow): Partial<Shape> {
  const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  // a picture keeps its proportions unless Alt is held (Shift keeps them even then)
  return resizeBox({ x1, y1, x2, y2 }, which, p, { keep: !free || !!how.keep, centre: how.centre });
}

/** How a resize handle drags: keeping the proportions (Shift), and about the middle (Ctrl). */
export interface ResizeHow {
  keep?: boolean;
  centre?: boolean;
}

/**
 * A box resized by dragging one of its handles to `p`. The opposite side stays put, or the
 * middle does with `centre`. With `keep`, a corner keeps the box's proportions (the larger
 * stretch decides the size). A side or corner dragged past the opposite one turns the box over.
 */
export function resizeBox(r: Rect, which: HandleId, p: Vec, how: ResizeHow = {}): Rect {
  const hx = which.includes('w') ? -1 : which.includes('e') ? 1 : 0;
  const hy = which.includes('n') ? -1 : which.includes('s') ? 1 : 0;
  const cx = (r.x1 + r.x2) / 2, cy = (r.y1 + r.y2) / 2;
  // where each moving side is measured from, and how much of the box that distance spans
  const ax = how.centre ? cx : hx < 0 ? r.x2 : r.x1, ay = how.centre ? cy : hy < 0 ? r.y2 : r.y1;
  const part = how.centre ? 0.5 : 1;
  let dx = p.x - ax, dy = p.y - ay;
  if (how.keep && hx && hy) {
    const w0 = Math.max(1e-6, (r.x2 - r.x1) * part), h0 = Math.max(1e-6, (r.y2 - r.y1) * part);
    const k = Math.max(0.01, Math.abs(dx) / w0, Math.abs(dy) / h0);
    dx = hx * w0 * k;
    dy = hy * h0 * k;
  }
  const span = (a: number, d: number, lo: number, hi: number, moving: number): [number, number] =>
    !moving ? [lo, hi] : how.centre ? [a - Math.abs(d), a + Math.abs(d)] : [Math.min(a, a + d), Math.max(a, a + d)];
  const [x1, x2] = span(ax, dx, r.x1, r.x2, hx);
  const [y1, y2] = span(ay, dy, r.y1, r.y2, hy);
  return { x1, y1, x2, y2 };
}

/** End point `p` seen from `from`, with the angle snapped to 15° unless `free`. */
function snapEnd(from: Vec, p: Vec, free: boolean): Vec {
  if (free) return p;
  return add(from, fromAngle(snapAngle(angleOf(sub(p, from))), dist(from, p)));
}

/** How near an arc's axes must be to the same length to snap to a circle while a handle is dragged. */
const ROUND_SNAP = 0.04;
/** The same for a width, whose handle moves less for each percent. */
const ROUND_SNAP_WIDE = 0.1;

/**
 * What dragging an arrow's handle to `p` changes. `free` (Alt) turns off snapping; `step` (Shift) bends in 15° steps.
 * A bend, width or height drag is worked out from the arrow as it was when the drag began (`r`), so it depends only on
 * where the pointer is.
 */
export function dragArrowHandle(r: Arrow, which: HandleId, p: Vec, free: boolean, step = false): Partial<Arrow> {
  if (which === 'tail' || which === 'head') {
    const other = which === 'tail' ? r.head : r.tail;
    let q = snapEnd(other, p, free);
    if (dist(q, other) < 2) q = add(other, mul(sub(which === 'tail' ? r.tail : r.head, other), 2 / Math.max(dist(r.tail, r.head), 1e-6)));
    return which === 'tail' ? { tail: q } : { head: q };
  }
  // the width or height diamond: only that changes, and the ends stay where they are
  if (which === 'ea' || which === 'eb') {
    const a = arcSpan(r);
    if (!a) return {};
    const w = len(a.half), along = mul(a.half, 1 / w), up = perp(along), h = dot(a.top, up);
    if (Math.abs(h) < 1e-6) return {};
    let { top, angle } = a;
    if (which === 'eb') {
      let want = dot(sub(p, a.mid), up);
      // (never quite flat: at least a point high, or as high as it was if that is less, on the side the pointer is)
      const least = Math.min(1, Math.abs(h));
      if (Math.abs(want) < least) want = (want || h) < 0 ? -least : least;
      const round = w * Math.tan(angle / 2);
      if (!free && !leans(a) && Math.abs(Math.abs(want) - round) < ROUND_SNAP * round) want = Math.sign(want) * round;
      top = mul(top, want / h);
    } else {
      const out = dot(sub(sub(p, a.mid), mul(a.top, 0.5)), along) / w;
      // the shoulder's place gives the angle: out² = (3 + cos) / 4(1 + cos)
      const k = 4 * out * out;
      const cos = out > 0 && k > 1 ? (3 - k) / (k - 1) : 1;
      angle = inArc(a, Math.acos(Math.max(-1, Math.min(1, cos))));
      const round = angleOfRatio(a, 1);
      // (by the width it makes: a shallow arc's handle hardly moves for a much wider ellipse)
      // (nor over a long way on a deep one, whose handle moves far)
      const off = w * Math.abs(Math.abs(out) - shoulderOf(round));
      if (!free && !leans(a) && off < 1.5 && Math.abs(Math.tan(angle / 2) / Math.tan(round / 2) - 1) < ROUND_SNAP_WIDE) angle = round;
    }
    const patch: Partial<Arrow> = spanArrow(r, { ...a, top, angle });
    // turned over: a half head keeps its barb on the outside of the curve
    if (dot(top, up) * h < 0) { patch.headStyle = swapHalf(r.headStyle); patch.tailStyle = swapHalf(r.tailStyle); }
    return patch;
  }
  // a control point of an S-shaped arrow goes where it is dragged
  if (which[0] === 'b' && r.bez) {
    const k = Number(which.slice(1));
    return { bez: r.bez.map((q, i) => (i === k ? chordLocal(r.tail, r.head, p) : q)) };
  }
  // dragging the middle bends the arrow into an arc as high as the pointer: a curved arrow smoothly (Shift: in 15° steps),
  // a straight one in 15° steps, so it stays straight until it is meant to bend
  let sweep = sweepThrough(r.tail, r.head, p);
  const max = 330 * DEG;
  sweep = Math.max(-max, Math.min(max, sweep));
  if (step || (!free && !r.sweep)) sweep = Math.round(sweep / (15 * DEG)) * 15 * DEG;
  else if (Math.abs(sweep) < (free ? 1 : 3) * DEG) sweep = 0;
  const patch: Partial<Arrow> = { sweep: sweep || 0 };
  // a half head (fishhook) keeps its barb on the outside of the curve (straight counts as bent
  // the positive way, as headBend has it, so a drag through straight still swaps it)
  const side = (x: number) => (x < 0 ? -1 : 1);
  if (side(sweep) !== side(r.sweep ?? 0)) {
    const swap = (h: Arrow['headStyle']) => (h === 'halfLeft' ? 'halfRight' : h === 'halfRight' ? 'halfLeft' : h);
    if (!r.equilibrium) { patch.headStyle = swap(r.headStyle); patch.tailStyle = swap(r.tailStyle); }
  }
  return patch;
}

/** What dragging a shape's handle to `p` changes. `free` (Alt) turns off angle snapping for lines. */
export function dragShapeHandle(s: Shape, which: HandleId, p: Vec, free: boolean, how: ResizeHow = {}): Partial<Shape> {
  if (!shapeTurn(s)) return flatDrag(s, which, p, free, how);
  return turnedDrag(s, which, () => flatDrag(s, which, turnAbout(p, shapeMid(s), -shapeTurn(s)), free, how));
}

function flatDrag(s: Shape, which: HandleId, p: Vec, free: boolean, how: ResizeHow): Partial<Shape> {
  if (which === 'p1') { const q = snapEnd({ x: s.x2, y: s.y2 }, p, free); return { x1: q.x, y1: q.y }; }
  if (which === 'p2') { const q = snapEnd({ x: s.x1, y: s.y1 }, p, free); return { x2: q.x, y2: q.y }; }
  if (s.kind === 'picture') return dragPictureHandle(s, which, p, free, how);
  const box = { x1: Math.min(s.x1, s.x2), x2: Math.max(s.x1, s.x2), y1: Math.min(s.y1, s.y2), y2: Math.max(s.y1, s.y2) };
  if (isCircle(s)) {
    // resize about the opposite corner (or the middle), keeping it round
    const ox = how.centre ? (box.x1 + box.x2) / 2 : which.includes('w') ? box.x2 : box.x1;
    const oy = how.centre ? (box.y1 + box.y2) / 2 : which.includes('n') ? box.y2 : box.y1;
    const d = Math.max(1, Math.max(Math.abs(p.x - ox), Math.abs(p.y - oy)));
    if (how.centre) return { x1: ox - d, x2: ox + d, y1: oy - d, y2: oy + d };
    const sx = p.x < ox ? -1 : 1, sy = p.y < oy ? -1 : 1;
    return { x1: Math.min(ox, ox + sx * d), x2: Math.max(ox, ox + sx * d), y1: Math.min(oy, oy + sy * d), y2: Math.max(oy, oy + sy * d) };
  }
  return resizeBox(box, which, p, how);
}

/** Two brackets, facing each other, on the left and right edges of a box. */
/** A bracket tool's shape: a pair (also for a transition state), or only the left or right half. */
export type BracketForm = 'ts' | 'left' | 'right';

/** The brackets a bracket tool puts round a box. */
export function bracketHalves(r: Rect, bracket: NonNullable<Shape['bracket']>, form?: BracketForm): Omit<Shape, 'id'>[] {
  const [left, right] = bracketsAround(r, bracket);
  return form === 'left' ? [left] : form === 'right' ? [right] : [left, right];
}

export function bracketsAround(r: Rect, bracket: NonNullable<Shape['bracket']>): Omit<Shape, 'id'>[] {
  // a bracket's lips point to the right of the direction from (x1,y1) to (x2,y2), as ChemDraw stores them
  return [
    { kind: 'bracket', bracket, x1: r.x1, y1: r.y2, x2: r.x1, y2: r.y1 },
    { kind: 'bracket', bracket, x1: r.x2, y1: r.y1, x2: r.x2, y2: r.y2 },
  ];
}

// ------------------------------------------------------------------ boxes

export function boxOf(pts: Vec[]): Rect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  return { x1, y1, x2, y2 };
}

export function padRect(r: Rect, d: number): Rect {
  return { x1: r.x1 - d, y1: r.y1 - d, x2: r.x2 + d, y2: r.y2 + d };
}

export function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a) return { ...b };
  return { x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) };
}

/** The lines a bond is drawn as, end to end: one, or a hapto bond's from the metal to each atom (renderer.ts bondOrSpokes). */
export function drawnLines(doc: Doc, b: Bond, p: Atom, q: Atom): [Atom, Atom][] {
  const c = b.spokes ? (q.multi ? q : p.multi ? p : null) : null;
  if (!c) return [[p, q]];
  const metal = c === q ? p : q;
  return c.multi!.flatMap((id): [Atom, Atom][] => { const m = doc.atoms.get(id); return m ? [[metal, m]] : []; });
}
