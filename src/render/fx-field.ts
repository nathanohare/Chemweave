// Shape Effects and shadows of outlines too heavy to clip as polygons: a long pen stroke, a tangle that crosses itself hundreds of
// times, a sheet of a thousand fused rings. Joining and offsetting those as polygons takes minutes, whatever they look like. Here the
// distance to the outline is worked out once on a fine grid, and every step of a glow, soft edge, bevel or shadow is a contour line of
// it, so the time goes by the size of the grid and no longer by the outline.

import type { Vec } from '../geom';
import type { Region } from './highlight-fx';

/** The most points of the grid, and the least distance between two (points): finer than any eye or printer can tell. */
const GRID = 500_000, FINEST = 0.05;
/** A drawing too wide for that at this step gets up to so many points, so a thin line in it doesn't break up. */
const COARSE = 0.7, LARGE_GRID = 1_500_000;
/** The most steps along the outlines' edges, all together: a tangle of a hundred thousand long lines gets a coarser grid. */
const STEPS = 1_500_000;
/** How far a contour's points may be from the line through those kept (points). */
const SMOOTH = 0.03;
/** The most points of one contour before it is drawn more coarsely, up to half a grid step: a tangle's has a wiggle at every crossing. */
const CONTOUR_POINTS = 12_000;
/**
 * An outline is worked out on a grid when its points, its crossings and its corners, each as much work as so many points, come to more
 * than this: about a second's work as polygons. Corners count because the outline moved over by a glow or a soft edge crosses itself
 * there, most at a spike (a turn of more than 100 degrees): a star of 30 thin spikes took over half a minute.
 */
export const HEAVY = 1200, CROSSING = 8, CORNER = 12, SPIKE = 30;

/** How many points' work the corners of outlines are (those that turn by more than 30 degrees). */
export function cornerWork(polys: readonly Vec[][]): number {
  let n = 0;
  for (const all of polys) {
    const p = all.filter((v, i) => { const u = all[(i + all.length - 1) % all.length]; return u.x !== v.x || u.y !== v.y; });
    p.forEach((v, i) => {
      const u = p[(i + p.length - 1) % p.length], w = p[(i + 1) % p.length], ax = v.x - u.x, ay = v.y - u.y, bx = w.x - v.x, by = w.y - v.y;
      const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
      n += cos < -0.174 ? SPIKE : cos < 0.866 ? CORNER : 0;
    });
  }
  return n;
}

/** How many times outlines cross themselves and each other, counted no further than `most`. */
export function crossings(polys: readonly Vec[][], most: number): number {
  const e = polys.flatMap((p) => p.map((a, i): [Vec, Vec] => [a, p[(i + 1) % p.length]])).filter(([a, b]) => a.x !== b.x || a.y !== b.y);
  const side = (a: Vec, b: Vec, c: Vec) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  let n = 0;
  // (from left to right, those still open: an edge meets only the ones that begin before it ends)
  const byX = e.map(([a, b]) => ({ a, b, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x), y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) })).sort((p, q) => p.x1 - q.x1);
  for (let i = 0; i < byX.length; i++) {
    const p = byX[i];
    for (let j = i + 1; j < byX.length && byX[j].x1 <= p.x2; j++) {
      const q = byX[j];
      if (q.y1 > p.y2 || q.y2 < p.y1) continue;
      if (side(p.a, p.b, q.a) * side(p.a, p.b, q.b) < 0 && side(q.a, q.b, p.a) * side(q.a, q.b, p.b) < 0 && ++n > most) return n;
    }
  }
  return n;
}

/** Whether a shape's outlines are too heavy to work its effects out as polygons. */
export function heavyOutlines(polys: readonly Vec[][]): boolean {
  let n = 0;
  for (const p of polys) n += p.length;
  const left = HEAVY - n - (n > HEAVY ? 0 : cornerWork(polys)), most = Math.floor(left / CROSSING);
  return left < 0 || crossings(polys, most) > most;
}

/** The distance to a shape's edge on a grid round it: less than 0 inside. */
export class EdgeField {
  private readonly x0: number;
  private readonly y0: number;
  private readonly h: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly d: Float32Array;
  private readonly kept = new Map<string, Region>();

  /** `reach`: how far past the outlines the grid goes. `separate`: outlines of shapes of their own, joined, not one shape's parts and holes. */
  constructor(polys: readonly Vec[][], reach: number, separate = false) {
    let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
    for (const p of polys) for (const v of p) { x1 = Math.min(x1, v.x); x2 = Math.max(x2, v.x); y1 = Math.min(y1, v.y); y2 = Math.max(y2, v.y); }
    const past = Number.isFinite(reach) ? Math.max(0, reach) : 0, w = x2 - x1 + 2 * past, t = y2 - y1 + 2 * past;
    // (a long thin shape: no more points along it than the grid may have in all)
    let h = Math.max(FINEST, Math.min(Math.sqrt((w * t) / GRID), Math.max(COARSE, Math.sqrt((w * t) / LARGE_GRID))), Math.max(w, t) / (GRID / 50));
    let steps = 0;
    for (const p of polys) p.forEach((a, i) => { const b = p[(i + 1) % p.length]; steps += Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / h; });
    h *= Math.max(1, steps / STEPS);
    // (a damaged shape, at no place or an endless one, has no effects)
    if (!(h < 1e12)) { this.x0 = this.y0 = this.nx = this.ny = 0; this.h = 1; this.d = new Float32Array(0); return; }
    // (off the round numbers most outlines are on, so no grid point lies right on an edge)
    const x0 = this.x0 = x1 - past - 2.37 * h, y0 = this.y0 = y1 - past - 2.41 * h;
    this.h = h;
    const nx = this.nx = Math.ceil(w / h) + 6, ny = this.ny = Math.ceil(t / h) + 6;

    // which points are inside, row by row: where the ways round add up to something, as the shape's own fill has it
    const inside = new Uint8Array(nx * ny);
    const scan = (list: readonly Vec[][]): void => {
      const rows = new Map<number, { x: number; way: number }[]>();
      for (const pts of list) pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length], [lo, hi] = a.y < b.y ? [a, b] : [b, a];
        for (let j = Math.max(0, Math.ceil((lo.y - y0) / h)); j < ny && y0 + j * h < hi.y; j++) {
          const at = { x: lo.x + ((y0 + j * h - lo.y) * (hi.x - lo.x)) / (hi.y - lo.y), way: a === lo ? 1 : -1 }, row = rows.get(j);
          if (row) row.push(at); else rows.set(j, [at]);
        }
      });
      for (const [j, xs] of rows) {
        let way = 0;
        xs.sort((p, q) => p.x - q.x).forEach((c, k) => {
          way += c.way;
          if (way && k + 1 < xs.length) inside.fill(1, j * nx + Math.max(0, Math.ceil((c.x - x0) / h)), j * nx + Math.max(0, Math.ceil((xs[k + 1].x - x0) / h)));
        });
      }
    };
    if (separate) for (const p of polys) scan([p]); else scan(polys);

    // the outlines in pieces of a grid step, each looked at first by the grid points beside it, then handed on from point to point. Not a
    // piece with the shape on both sides, where a line crosses itself or two parts overlap: it is no edge of the shape
    const d2 = new Float32Array(nx * ny).fill(Infinity), near = new Int32Array(nx * ny).fill(-1), e: number[] = [];
    const look = (i: number, j: number, k: number): void => {
      if (i < 0 || j < 0 || i >= nx || j >= ny || k < 0) return;
      const at = j * nx + i;
      if (near[at] === k) return;
      const ax = e[k], ay = e[k + 1], dx = e[k + 2] - ax, dy = e[k + 3] - ay, len = dx * dx + dy * dy;
      const u = len ? Math.max(0, Math.min(1, ((i - ax) * dx + (j - ay) * dy) / len)) : 0, px = i - ax - u * dx, py = j - ay - u * dy, v = px * px + py * py;
      if (v < d2[at]) { d2[at] = v; near[at] = k; }
    };
    for (const p of polys) p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], ax = (a.x - x0) / h, ay = (a.y - y0) / h, dx = (b.x - x0) / h - ax, dy = (b.y - y0) / h - ay, m = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))) || 1;
      for (let s = 0; s < m; s++) {
        const px = ax + (dx * s) / m, py = ay + (dy * s) / m, ci = Math.floor(px + dx / m / 2), cj = Math.floor(py + dy / m / 2);
        let all = true;
        for (let j = cj; j <= cj + 1 && all; j++) for (let i = ci; i <= ci + 1 && all; i++) all = !!inside[j * nx + i];
        if (all) continue;
        const k = e.push(px, py, px + dx / m, py + dy / m) - 4;
        for (let j = cj - 1; j <= cj + 2; j++) for (let i = ci - 1; i <= ci + 2; i++) look(i, j, k);
      }
    });
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) { const at = j * nx + i; look(i, j, i ? near[at - 1] : -1); if (j) { look(i, j, near[at - nx]); if (i) look(i, j, near[at - nx - 1]); if (i < nx - 1) look(i, j, near[at - nx + 1]); } }
        for (let i = nx - 2; i >= 0; i--) look(i, j, near[j * nx + i + 1]);
      }
      for (let j = ny - 1; j >= 0; j--) {
        for (let i = nx - 1; i >= 0; i--) { const at = j * nx + i; look(i, j, i < nx - 1 ? near[at + 1] : -1); if (j < ny - 1) { look(i, j, near[at + nx]); if (i) look(i, j, near[at + nx - 1]); if (i < nx - 1) look(i, j, near[at + nx + 1]); } }
        for (let i = 1; i < nx; i++) look(i, j, near[j * nx + i - 1]);
      }
    }
    this.d = d2.map((v, i) => (inside[i] ? -h : h) * Math.sqrt(v));
  }

  /** The distance at a grid point, moved by `by` (between points, in proportion). */
  private moved(by: Vec): Float32Array {
    if (!by.x && !by.y) return this.d;
    const { nx, ny, d } = this, out = new Float32Array(nx * ny).fill(1e9), fx = -by.x / this.h, fy = -by.y / this.h, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    for (let j = Math.max(0, -iy); j < ny && j + iy + 1 < ny; j++) for (let i = Math.max(0, -ix); i < nx && i + ix + 1 < nx; i++) {
      const at = (j + iy) * nx + i + ix;
      out[j * nx + i] = (1 - v) * ((1 - u) * d[at] + u * d[at + 1]) + v * ((1 - u) * d[at + nx] + u * d[at + nx + 1]);
    }
    return out;
  }

  /**
   * All within `g` of the shape (less than 0: that far inside its edge) as outlines, outer edges one way round and holes the other.
   * `move`: moved by so much, without what the shape itself covers when `cut`.
   */
  at(g: number, o: { move?: Vec; cut?: boolean } = {}): Region {
    const key = JSON.stringify([g, o]), had = this.kept.get(key);
    if (had) return had;
    if (!this.nx) return [];
    const { nx, ny, h, x0, y0, d } = this, m = o.move ? this.moved(o.move) : d, f = new Float32Array(nx * ny);
    for (let j = 0, at = 0; j < ny; j++) for (let i = 0; i < nx; i++, at++) {
      let v = m[at] - g;
      if (o.cut && -d[at] > v) v = -d[at];
      // (nothing at the grid's edge, so every outline closes; and never quite 0, so none runs through a point)
      f[at] = i && j && i < nx - 1 && j < ny - 1 ? v || 1e-9 : Math.max(v, h);
    }
    let tol = Math.max(SMOOTH, 0.05 * h), out = contours(f, nx, ny).map((r) => fewer(r.map((p) => ({ x: x0 + p.x * h, y: y0 + p.y * h })), tol));
    for (; tol < h / 2 && out.reduce((t, r) => t + r.length, 0) > CONTOUR_POINTS; ) { // bounded: the tolerance doubles
      tol = Math.min(h / 2, tol * 2);
      out = out.map((r) => fewer(r, tol));
    }
    out = out.filter((r) => r.length > 2);
    this.kept.set(key, out);
    return out;
  }

  /** What lies between two such areas, the second inside the first. */
  band(outer: number, inner: number, o: Parameters<EdgeField['at']>[1] = {}): Region {
    return [...this.at(outer, o), ...this.at(inner, o).map((r) => [...r].reverse())];
  }
}

/**
 * The part of an area on the side of a line that `n` points away from (n·v up to `k`), its outer edges and holes cut together: the pieces
 * left of its outlines are joined along the line where the area itself meets it, so none of them runs along the line outside the area.
 */
export function halfOf(region: Region, n: Vec, k: number): Region {
  const out: Region = [], runs: { pts: Vec[]; from: number; to: number }[] = [];
  // (how far past the line a point is, never quite 0, and how far along it)
  const past = (v: Vec) => v.x * n.x + v.y * n.y - k || 1e-12, along = (v: Vec) => v.x * n.y - v.y * n.x;
  for (const r of region) {
    const off = r.map(past), first = off.findIndex((v, i) => v > 0 && off[(i + 1) % r.length] < 0);
    if (first < 0) { if (off[0] < 0) out.push(r); continue; }
    let run: Vec[] = [];
    for (let s = 0; s < r.length; s++) {
      const i = (first + s) % r.length, j = (i + 1) % r.length;
      if (off[i] < 0) run.push(r[i]);
      if (off[i] < 0 === off[j] < 0) continue;
      const t = off[i] / (off[i] - off[j]), x = { x: r[i].x + t * (r[j].x - r[i].x), y: r[i].y + t * (r[j].y - r[i].y) };
      run.push(x);
      if (off[i] < 0) { runs.push({ pts: run, from: along(run[0]), to: along(x) }); run = []; }
    }
  }
  // the area meets the line between the first and second place its outline crosses it, the third and fourth, and so on
  const ends = runs.flatMap((r, i) => [{ i, at: r.from, start: true }, { i, at: r.to, start: false }]).sort((a, b) => a.at - b.at), then = new Map<number, number>();
  for (let i = 0; i + 1 < ends.length; i += 2) {
    const [a, b] = [ends[i], ends[i + 1]], [end, start] = a.start ? [b, a] : [a, b];
    if (!end.start && start.start) then.set(end.i, start.i);
  }
  const used = new Set<number>();
  runs.forEach((_, i) => {
    const ring: Vec[] = [];
    for (let at: number | undefined = i; at !== undefined && !used.has(at); at = then.get(at)) { used.add(at); for (const v of runs[at].pts) ring.push(v); }
    if (ring.length > 2) out.push(ring);
  });
  return out;
}

/** The outlines of where a grid's numbers are less than 0, in grid steps, the inside always on the same hand. */
function contours(f: Float32Array, nx: number, ny: number): Vec[][] {
  // each edge between two grid points that the outline crosses leads to the next: edge 2k runs right from point k, 2k + 1 down from it
  const next = new Int32Array(2 * nx * ny).fill(-1), all: number[] = [];
  const link = (from: number, to: number): void => { next[from] = to; all.push(from); };
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const k = j * nx + i, a = f[k] < 0, b = f[k + 1] < 0, c = f[k + nx + 1] < 0, e = f[k + nx] < 0;
    if (a === b && b === c && c === e) continue;
    const top = 2 * k, right = 2 * (k + 1) + 1, bottom = 2 * (k + nx), left = 2 * k + 1;
    // (round the square: the outline goes in where the points turn from inside to outside, and out where they turn back)
    const goes: number[] = [], comes: number[] = [];
    for (const [p, q, edge] of [[a, b, top], [b, c, right], [c, e, bottom], [e, a, left]] as const) if (p !== q) (p ? goes : comes).push(edge);
    if (goes.length === 1) { link(goes[0], comes[0]); continue; }
    // (two corners across from each other: joined where the middle is inside)
    const joined = f[k] + f[k + 1] + f[k + nx + 1] + f[k + nx] < 0;
    // corners a and c inside: goes = top, bottom and comes = right, left; b and e inside: goes = right, left and comes = top, bottom
    if (a) { link(top, joined ? right : left); link(bottom, joined ? left : right); }
    else { link(right, joined ? bottom : top); link(left, joined ? top : bottom); }
  }
  const at = (edge: number): Vec => {
    const k = edge >> 1, down = edge & 1, a = f[k], b = f[down ? k + nx : k + 1], t = a / (a - b), i = k % nx, j = (k - i) / nx;
    return down ? { x: i, y: j + t } : { x: i + t, y: j };
  };
  const out: Vec[][] = [];
  for (const start of all) {
    const ring: Vec[] = [];
    for (let e = start, to = next[e]; to >= 0; e = to, to = next[e]) { next[e] = -1; ring.push(at(e)); }
    if (ring.length) out.push(ring);
  }
  return out;
}

/** A closed outline without the points nearer than `tol` to the line through those kept: each run as long as it can be, at most 64 points. */
function fewer(p: Vec[], tol: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < p.length;) {
    out.push(p[i]);
    let j = i + 1;
    for (; j < p.length && j - i < 64; j++) {
      const a = p[i], b = p[(j + 1) % p.length], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      let far = false;
      for (let k = i + 1; k <= j && !far; k++) far = Math.abs((p[k].x - a.x) * dy - (p[k].y - a.y) * dx) / len > tol;
      if (far) break;
    }
    i = j;
  }
  return out;
}
