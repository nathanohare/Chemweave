// A π orbital as one blended surface: where the p orbitals of neighboring atoms have the same sign they run
// together, and where the sign changes there is a node, as in the pictures of computed orbitals. The
// wave function is the sum of the atoms' p orbitals, each its Hückel coefficient times (height over the atom's
// plane) × exp(−a r²): one Gaussian p function an atom, the simplest that has the shape (Szabo and Ostlund,
// Modern Quantum Chemistry, 1989, section 3.6). It is a picture of the orbital's signs and nodes, not a computed density.
//
// What is returned is flat outlines, seen from the reader's side with no vanishing point: for each side of
// the molecule and each phase the surface's silhouette, and inside it the edges of ever brighter light, so that
// it is drawn with ordinary see-through shapes and looks round in every file format.

import type { Vec } from '../geom';
import type { V3 } from './perspective';

export interface SurfaceAtom { at: V3; up: V3; c: number }
/** One phase on one side of the molecule: `end` 0 is the side its lobes point up to. */
export interface Sheet { end: 0 | 1; phase: 0 | 1; /** The silhouette, then the edges of the light (closed Bézier curves; none where there is none that bright). */ edges: Vec[][][] }

/** How bright the light is at each edge inside the silhouette, from 0 (turned away) to 1 (facing it). */
const BRIGHT = [0.3, 0.45, 0.57, 0.67, 0.76, 0.84, 0.9, 0.95, 0.98];
/** The outlines of one sheet: the silhouette and the edges of the light. */
export const SHEET_EDGES = BRIGHT.length + 1;
/** The most parts a surface has: two phases on two sides. */
export const MOST_SHEETS = 4 * SHEET_EDGES;
/** Light from the upper left, before the page. */
const LIGHT: V3 = [-0.4, -0.52, 0.755];
/** The surface goes through the points where the wave function is this share of the largest lobe's greatest value. */
const LEVEL = 0.36;
/** Grid points along the length of a lobe, across the page and into it. */
const FINE = 11, DEEP = 7;
/** The most grid points across, and in all. */
const MOST = 6000, MOST_POINTS = 2.5e6;

/** The surface for lobes of length `size`. `ends`: the sides of the molecule wanted. */
export function piSurface(atoms: SurfaceAtom[], size: number, ends: readonly (0 | 1)[] = [0, 1]): Sheet[] {
  const top = Math.max(...atoms.map((a) => Math.abs(a.c)));
  if (!(top > 1e-6) || !(size > 0)) return [];
  // (greatest half a lobe's length from the atom)
  const a = 2 / size ** 2, reach = 1.55 * size, iso = LEVEL * top * (size / 2) * Math.exp(-0.5);
  const lo = [0, 1, 2].map((i) => Math.min(...atoms.map((p) => p.at[i])) - reach), hi = [0, 1, 2].map((i) => Math.max(...atoms.map((p) => p.at[i])) + reach);
  let h = Math.max(size / FINE, Math.max(hi[0] - lo[0], hi[1] - lo[1]) / MOST), hz = Math.max(size / DEEP, (hi[2] - lo[2]) / MOST);
  const coarser = Math.cbrt(((hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])) / (h * h * hz) / MOST_POINTS);
  if (coarser > 1) { h *= coarser; hz *= coarser; }
  // (too coarse for the lobes to be seen at all)
  if (h > size / 3) return [];
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / hz) + 1;
  const out: Sheet[] = [];
  for (const end of ends) {
    const f = new Float32Array(nx * ny * nz), s = end ? -1 : 1;
    for (const { at, up, c } of atoms) {
      if (Math.abs(c) < 1e-6) continue;
      const span = (i: number, step: number, n: number) => [Math.max(0, Math.ceil((at[i] - reach - lo[i]) / step)), Math.min(n - 1, Math.floor((at[i] + reach - lo[i]) / step))];
      const [x0, x1] = span(0, h, nx), [y0, y1] = span(1, h, ny), [z0, z1] = span(2, hz, nz);
      for (let z = z0; z <= z1; z++) {
        const dz = lo[2] + z * hz - at[2], gz = Math.exp(-a * dz * dz) * c;
        for (let y = y0; y <= y1; y++) {
          const dy = lo[1] + y * h - at[1], gy = gz * Math.exp(-a * dy * dy), u0 = s * (up[1] * dy + up[2] * dz), row = (z * ny + y) * nx;
          for (let x = x0; x <= x1; x++) {
            const dx = lo[0] + x * h - at[0], u = u0 + s * up[0] * dx;
            if (u > 0) f[row + x] += u * gy * Math.exp(-a * dx * dx);
          }
        }
      }
    }
    // (the sign on the other side of the plane is the other one)
    for (const phase of [0, 1] as const) {
      const edges = sheetEdges(f, nx, ny, nz, h, hz, iso, (phase ? -1 : 1) * s);
      if (edges[0].length) out.push({ end, phase, edges: edges.map((l) => l.map((loop) => loop.map((p) => ({ x: lo[0] + p.x * h, y: lo[1] + p.y * h })))) });
    }
  }
  return out;
}

/** Whether the surface is over each atom, on either side, in the phase of its own coefficient: looked for along the way its p orbital points. */
export function surfaceCovers(atoms: SurfaceAtom[], size: number): boolean[] {
  const top = Math.max(...atoms.map((a) => Math.abs(a.c))), a = 2 / size ** 2, iso = LEVEL * top * (size / 2) * Math.exp(-0.5);
  return atoms.map((p) => {
    if (Math.abs(p.c) < 1e-6) return false;
    for (const s of [1, -1]) for (let i = 1; i <= 30; i++) {
      const u = (s * i * size) / 20, at = p.at.map((v, k) => v + p.up[k] * u);
      let f = 0;
      for (const q of atoms) { const d = [0, 1, 2].map((k) => at[k] - q.at[k]), h = d[0] * q.up[0] + d[1] * q.up[1] + d[2] * q.up[2]; if (s * h > 0) f += q.c * h * Math.exp(-a * (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)); }
      // (as piSurface adds them up: of each atom's lobes, the one on this side)
      if (s * f * Math.sign(p.c) >= iso) return true;
    }
    return false;
  });
}

function sheetEdges(f: Float32Array, nx: number, ny: number, nz: number, h: number, hz: number, iso: number, sign: number): Vec[][][] {
  const n = nx * ny, most = new Float32Array(n), lit = new Float32Array(n), layer = n;
  const val = (i: number) => sign * f[i];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * nx + x;
    let m = 0, front = -1;
    for (let z = nz - 1; z >= 0; z--) { const v = val(z * layer + i); if (v > m) m = v; if (front < 0 && v >= iso) front = z; }
    most[i] = m / iso - 1;
    if (front < 0 || front >= nz - 1 || x < 1 || y < 1 || x > nx - 2 || y > ny - 2) continue;
    const v = val(front * layer + i), o = val((front + 1) * layer + i), t = v > o ? (v - iso) / (v - o) : 0;
    const slope = (d: number, step: number, z: number) => (val(z * layer + i + d) - val(z * layer + i - d)) / (2 * step);
    const both = (d: number, step: number) => slope(d, step, front) * (1 - t) + slope(d, step, front + 1) * t;
    const gx = both(1, h), gy = both(nx, h), gz = (o - v) / hz, l = Math.hypot(gx, gy, gz) || 1;
    // (the surface faces down the slope of the wave function)
    lit[i] = Math.max(0, -(gx * LIGHT[0] + gy * LIGHT[1] + gz * LIGHT[2]) / l);
  }
  const soft = smooth(lit, most, nx, ny);
  const edges = [loops((i) => most[i], nx, ny)];
  for (const b of BRIGHT) edges.push(loops((i) => (most[i] < 0 ? Math.max(-1, most[i]) : Math.min(soft[i] - b, most[i] + 0.02)), nx, ny));
  return edges.map((l) => l.map(curve).filter((c) => c.length > 6));
}

/** The light averaged with the points round it that are on the surface too, twice. */
function smooth(lit: Float32Array, most: Float32Array, nx: number, ny: number): Float32Array {
  let from = lit;
  for (let pass = 0; pass < 2; pass++) {
    const to = new Float32Array(from.length);
    for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const i = y * nx + x;
      if (most[i] < 0) continue;
      let sum = 0, w = 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const j = i + v * nx + u; if (most[j] < 0) continue; const k = (2 - Math.abs(u)) * (2 - Math.abs(v)); sum += k * from[j]; w += k; }
      to[i] = sum / w;
    }
    from = to;
  }
  return from;
}

/** The closed lines round where a function on the grid is above zero (marching squares), in grid steps. */
function loops(at: (i: number) => number, nx: number, ny: number): Vec[][] {
  const val = (x: number, y: number) => (x < 1 || y < 1 || x > nx - 2 || y > ny - 2 ? -1 : at(y * nx + x));
  // each crossing is on a grid edge, named by its lower point and direction; each cell joins them two and two, the inside on the same hand
  const next = new Map<number, number>(), key = (x: number, y: number, down: 0 | 1) => (y * nx + x) * 2 + down;
  for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const a = val(x, y) > 0, b = val(x + 1, y) > 0, c = val(x + 1, y + 1) > 0, d = val(x, y + 1) > 0;
    if (a === b && b === c && c === d) continue;
    const N = key(x, y, 0), E = key(x + 1, y, 1), S = key(x, y + 1, 0), W = key(x, y, 1);
    // (walked clockwise round the cell: a line comes in where the corners go from outside to inside, and leaves at the next change)
    const cross: [number, boolean][] = [];
    if (a !== b) cross.push([N, b]);
    if (b !== c) cross.push([E, c]);
    if (c !== d) cross.push([S, d]);
    if (d !== a) cross.push([W, a]);
    cross.forEach(([k, into], i) => { if (into) next.set(k, cross[(i + 1) % cross.length][0]); });
  }
  const point = (k: number): Vec => {
    const down = k % 2, i = (k - down) / 2, x = i % nx, y = (i - x) / nx, p = val(x, y), q = down ? val(x, y + 1) : val(x + 1, y), t = p / (p - q);
    return down ? { x, y: y + t } : { x: x + t, y };
  };
  const out: Vec[][] = [];
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const loop: Vec[] = [];
    for (let k: number | undefined = start; k !== undefined;) { const to = next.get(k); if (to === undefined) break; loop.push(point(k)); next.delete(k); k = to; }
    out.push(loop);
  }
  return out;
}

/** A closed Bézier curve (3n + 1 points) along a loop of points close together. */
function curve(loop: Vec[]): Vec[] {
  let long = 0;
  const along = loop.map((p, i) => { const q = loop[(i + 1) % loop.length], at = long; long += Math.hypot(q.x - p.x, q.y - p.y); return at; });
  // (specks of light)
  if (long < 5) return [];
  const n = Math.max(8, Math.min(120, Math.round(long / 2.6))), pts: Vec[] = [];
  for (let i = 0, k = 0; i < n; i++) {
    const s = (long * i) / n;
    while (k < loop.length - 1 && along[k + 1] <= s) k++;
    const p = loop[k], q = loop[(k + 1) % loop.length], d = (k < loop.length - 1 ? along[k + 1] : long) - along[k], t = d > 1e-9 ? (s - along[k]) / d : 0;
    pts.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  }
  const out = [pts[0]];
  for (let i = 0; i < n; i++) {
    const o = pts[(i + n - 1) % n], p = pts[i], q = pts[(i + 1) % n], r = pts[(i + 2) % n];
    out.push({ x: p.x + (q.x - o.x) / 6, y: p.y + (q.y - o.y) / 6 }, { x: q.x - (r.x - p.x) / 6, y: q.y - (r.y - p.y) / 6 }, q);
  }
  return out;
}
