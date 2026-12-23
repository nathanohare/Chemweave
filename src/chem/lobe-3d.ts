// An orbital's lobe seen in perspective. A lobe is a solid of revolution: the balloon of
// design/geo.ts ORBITAL_LOBE spun round its own axis. Pointing along the page it looks like that
// balloon. Turned toward or away from the reader it gets shorter but no narrower, until end-on it is
// a circle round its atom, as for the p orbitals of a ring seen from above.
//
// Directions are in the drawing's own frame (chem/perspective.ts): x to the right, y down the page,
// z toward the reader. Molecules in this program are seen from far off (no vanishing point), so
// the same goes for their orbitals.

import type { Shape } from '../model';
import type { Vec } from '../geom';
import { ORBITAL_LOBE, pathId } from '../design/geo';
import type { V3 } from './perspective';

/** A lobe's width as a share of its length. */
export const LOBE_WIDTH = 0.56;

/** How little (the sine of its angle to the page) a lobe may point out of the page and still be drawn as lying in it: 2°. */
const IN_PAGE = 0.035;

/** The balloon's half width and height along its axis from the point (both as shares of its length), in steps: its right side, a curve of two parts. */
export const PROFILE: { t: number; r: number }[] = (() => {
  // (the right side of ORBITAL_LOBE's curves, from the point at the bottom up)
  const parts = [[[0.5, 1], [0.64, 0.88], [1, 0.56], [1, 0.28]], [[1, 0.28], [1, 0.09], [0.83, 0], [0.5, 0]]];
  const out: { t: number; r: number }[] = [];
  for (const [p, a, b, q] of parts) for (let i = 0; i <= 20; i++) {
    const u = i / 20, v = 1 - u, at = (k: 0 | 1) => v ** 3 * p[k] + 3 * v * v * u * a[k] + 3 * v * u * u * b[k] + u ** 3 * q[k];
    out.push({ t: 1 - at(1), r: (at(0) - 0.5) * LOBE_WIDTH });
  }
  return out;
})();

/** The balloon's half width at a height. */
function halfWidth(t: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const p = PROFILE[i - 1], q = PROFILE[i];
    if (t >= p.t && t <= q.t && q.t > p.t) return p.r + ((q.r - p.r) * (t - p.t)) / (q.t - p.t);
  }
  return 0;
}

/** A lobe's outline, as half widths `w` at places `u` along its axis on the page (shares of its length), for the sine and cosine of its angle to the page. */
function outline(sin: number, cos: number): { u: number; w: number }[] {
  // each slice of the solid is a disc, seen as an ellipse; the outline goes round all of them
  let lo = Infinity, hi = -Infinity;
  for (const { t, r } of PROFILE) { lo = Math.min(lo, t * cos - r * sin); hi = Math.max(hi, t * cos + r * sin); }
  const N = 14, out: { u: number; w: number }[] = [];
  for (let i = 0; i <= N; i++) {
    // (closer together near the ends, where it curves most)
    const u = lo + ((hi - lo) * (1 - Math.cos((Math.PI * i) / N))) / 2;
    let w = 0;
    if (i > 0 && i < N) for (const { t, r } of PROFILE) {
      const a = r * sin, d = u - t * cos;
      if (a > 1e-9 && Math.abs(d) < a) w = Math.max(w, r * Math.sqrt(1 - (d / a) ** 2));
    }
    // (nearly along the page the discs are too thin to meet: the balloon's own width between them)
    if (i > 0 && i < N && cos > 0.5) w = Math.max(w, halfWidth(u / cos));
    out.push({ u, w });
  }
  // (the widest place falls between two steps: brought to the lobe's true width, so its length, read back from its width, stays the same however often it is redrawn)
  const k = LOBE_WIDTH / 2 / Math.max(...out.map((p) => p.w));
  return out.map((p) => ({ u: p.u, w: p.w * k }));
}

const shapes = new Map<number, { geo: string; lo: number; hi: number; half: number }>();

/** The outline as a freeform's id in its box, pointing up the page, with how far the box reaches along the axis and to each side. Kept by angle, to a quarter of a degree. */
function lobeShape(sin: number): { geo: string; lo: number; hi: number; half: number } {
  const key = Math.round((Math.asin(Math.min(1, sin)) * 180) / Math.PI * 4);
  let got = shapes.get(key);
  if (got) return got;
  const a = (key / 4) * (Math.PI / 180);
  const line = outline(Math.sin(a), Math.max(0, Math.cos(a)));
  const lo = line[0].u, hi = line[line.length - 1].u, half = Math.max(...line.map((p) => p.w));
  // round from the bottom end up the right side and down the left, as a smooth closed curve
  const ring: Vec[] = [...line.map((p) => ({ x: p.w, y: -p.u })), ...line.slice(1, -1).reverse().map((p) => ({ x: -p.w, y: -p.u }))];
  const n = ring.length, pts: Vec[] = [ring[0]];
  for (let i = 0; i < n; i++) {
    const p0 = ring[(i + n - 1) % n], p = ring[i], q = ring[(i + 1) % n], q1 = ring[(i + 2) % n];
    // (handles a third of the way along, level with the points either side: the box holds the whole curve)
    const tan = (l: Vec, m: Vec, r: Vec, s: number) => { const d = Math.hypot(r.x - l.x, r.y - l.y) || 1, h = Math.hypot(q.x - p.x, q.y - p.y) / 3; return { x: m.x + (s * h * (r.x - l.x)) / d, y: m.y + (s * h * (r.y - l.y)) / d }; };
    pts.push(tan(p0, p, q, 1), tan(p, q, q1, -1), q);
  }
  got = { geo: pathId(pts, { x1: -half, y1: -hi, x2: half, y2: -lo }), lo, hi, half };
  shapes.set(key, got);
  return got;
}

const turned = (axis: { x: number; y: number }): number => { const r = Math.round((((Math.atan2(axis.x, -axis.y) * 180) / Math.PI) + 360) * 1e6) / 1e6 % 360; return r; };

/** How far out a lobe pointing along `dir` (a unit vector) starts; one seen nearly end-on stays round its atom. */
export function lobeStart(dir: V3, gap: (dir: Vec) => number): number {
  const cos = Math.hypot(dir[0], dir[1]);
  return cos > 0.15 ? gap({ x: dir[0] / cos, y: dir[1] / cos }) * Math.min(1, (cos - 0.15) / 0.35) : 0;
}

/**
 * A lobe of length `len` with its point at `at`, pointing along `dir` (a unit vector). `gap`: how far from there it
 * starts, clear of its atom's label (lobeStart).
 */
export function lobeAlong(at: Vec, dir: V3, len: number, gap: (dir: Vec) => number = () => 0): Pick<Shape, 'kind' | 'geo' | 'x1' | 'y1' | 'x2' | 'y2' | 'rot'> {
  const cos = Math.hypot(dir[0], dir[1]), sin = Math.min(1, Math.abs(dir[2]));
  // (end-on it points no way on the page: drawn upright)
  const ax = cos > 1e-6 ? { x: dir[0] / cos, y: dir[1] / cos } : { x: 0, y: -1 };
  const flat = sin < IN_PAGE, s = flat ? null : lobeShape(sin);
  const lo = s ? s.lo * len : 0, hi = s ? s.hi * len : len, half = s ? s.half * len : (LOBE_WIDTH * len) / 2;
  const mid = (lo + hi) / 2 + lobeStart(dir, gap), h = (hi - lo) / 2;
  const cx = at.x + ax.x * mid, cy = at.y + ax.y * mid, rot = turned(ax);
  return { kind: 'geo', geo: s ? s.geo : ORBITAL_LOBE, x1: cx - half, y1: cy - h, x2: cx + half, y2: cy + h, ...(rot ? { rot } : {}) };
}

/** The length of a lobe drawn by lobeAlong, from its shape as it is now (resized since, perhaps): its width doesn't change as it turns. */
export const lobeLength = (s: Pick<Shape, 'x1' | 'x2'>): number => Math.abs(s.x2 - s.x1) / LOBE_WIDTH;
