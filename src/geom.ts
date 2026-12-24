// Small 2D vector helpers. Coordinates are in points (1/72 inch), y pointing down,
// the same convention as ChemDraw's CDXML files.

export interface Vec { x: number; y: number }

export const v = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: Vec): Vec => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
export const perp = (a: Vec): Vec => ({ x: -a.y, y: a.x });
export const angleOf = (a: Vec): number => Math.atan2(a.y, a.x);
export const fromAngle = (ang: number, l = 1): Vec => ({ x: Math.cos(ang) * l, y: Math.sin(ang) * l });
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export const DEG = Math.PI / 180;

/** Angle normalised to [0, 2π). */
export function normAngle(a: number): number {
  const t = a % (2 * Math.PI);
  return t < 0 ? t + 2 * Math.PI : t;
}

/** Snap an angle to the nearest multiple of `step` radians. */
export function snapAngle(a: number, step = 15 * DEG): number {
  return Math.round(a / step) * step;
}

/** A move kept straight across or straight up and down, whichever it is closer to. */
export function lockAxis(v: Vec): Vec {
  return Math.abs(v.x) >= Math.abs(v.y) ? { x: v.x, y: 0 } : { x: 0, y: v.y };
}

/** A point turned `deg` degrees clockwise (on the page, y down) about `c`. */
export function turnAbout(p: Vec, c: Vec, deg: number): Vec {
  if (!deg) return p;
  const a = deg * DEG, cos = Math.cos(a), sin = Math.sin(a);
  const x = p.x - c.x, y = p.y - c.y;
  return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
}

/** The corners of a box turned `deg` degrees clockwise about `c` (top left, top right, bottom right, bottom left). */
export function turnedCorners(r: Rect, c: Vec, deg: number): Vec[] {
  return [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y1 }, { x: r.x2, y: r.y2 }, { x: r.x1, y: r.y2 }].map((p) => turnAbout(p, c, deg));
}

/** An angle in degrees brought into (-180, 180]; 0 stays 0. */
export function normDegrees(d: number): number {
  const r = ((d % 360) + 360) % 360;
  return r > 180 ? r - 360 : r;
}

/** Distance from point p to segment ab. */
export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, { x: a.x + ab.x * t, y: a.y + ab.y * t });
}

/**
 * A bond shorter than this part of the bond length a drawing is drawn at has its atoms (all but)
 * on top of each other: it says nothing of the size the drawing is drawn at.
 */
export const TINY_BOND = 1e-3;

/**
 * The usual length among these bond lengths (the median), leaving out those of `floor` or less
 * (bonds whose atoms are drawn on top of each other); null when none is left.
 */
export function typicalLength(ls: readonly number[], floor: number): number | null {
  const kept = ls.filter((l) => l > floor).sort((a, b) => a - b);
  return kept.length ? kept[kept.length >> 1] : null;
}

export interface Rect { x1: number; y1: number; x2: number; y2: number }

export function rectContains(r: Rect, p: Vec): boolean {
  return p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;
}

/**
 * Parameter t in [0,1] at which the segment a→b leaves rectangle r, when a is inside r.
 * Used to stop a bond at the edge of an atom label. Returns 0 if a is outside r.
 */
export function exitParam(a: Vec, b: Vec, r: Rect): number {
  if (!rectContains(r, a)) return 0;
  const d = sub(b, a);
  let t = 1;
  if (d.x > 0) t = Math.min(t, (r.x2 - a.x) / d.x);
  else if (d.x < 0) t = Math.min(t, (r.x1 - a.x) / d.x);
  if (d.y > 0) t = Math.min(t, (r.y2 - a.y) / d.y);
  else if (d.y < 0) t = Math.min(t, (r.y1 - a.y) / d.y);
  return Math.max(0, t);
}

/**
 * Parameter t in [0,1] at which the segment a→b has passed right through rectangle r, whether
 * or not a is inside it (a charge sitting beside a label, over the bond). 0 when it misses r.
 */
export function passParam(a: Vec, b: Vec, r: Rect): number {
  const d = sub(b, a);
  let t0 = 0, t1 = 1;
  const edge = (p: number, q: number): boolean => {
    // p·t ≤ q must hold for points inside
    if (Math.abs(p) < 1e-12) return q >= 0;
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    return t0 <= t1;
  };
  if (!edge(-d.x, a.x - r.x1) || !edge(d.x, r.x2 - a.x) || !edge(-d.y, a.y - r.y1) || !edge(d.y, r.y2 - a.y)) return 0;
  return t1;
}

/** Centre and radius of the circular arc from `tail` to `head` that turns through `sweep` radians. */
/**
 * An arc's angle, in degrees, as one between two points can be: less than a whole turn either way.
 * A file's or a pasted drawing's angle of more than a turn is what is left past its whole turns (a
 * turn or a hair more, nothing left: just under a turn); one that is no number is none (straight).
 */
export function boundArcDegrees(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const a = Math.abs(deg);
  if (a <= 359.9) return deg;
  const left = a % 360;
  return Math.sign(deg) * (left < 1 ? 359.9 : Math.min(left, 359.9));
}

/** boundArcDegrees for a sweep in radians (an arrow's `sweep`). */
export function boundSweep(sweep: number): number {
  // (one in bounds comes back as it was, not through degrees and back, which could change its last digit)
  if (Number.isFinite(sweep) && Math.abs(sweep) <= (359.9 * Math.PI) / 180) return sweep;
  return (boundArcDegrees((sweep * 180) / Math.PI) * Math.PI) / 180;
}

export function arcCenter(tail: Vec, head: Vec, sweep: number): { center: Vec; radius: number } {
  const chord = sub(head, tail);
  const c = len(chord);
  const radius = c / (2 * Math.sin(Math.abs(sweep) / 2));
  const mid = mul(add(tail, head), 0.5);
  const h = Math.sqrt(Math.max(0, radius * radius - (c / 2) * (c / 2)));
  const n = norm(perp(chord));
  const center = add(mid, mul(n, (sweep > 0 ? 1 : -1) * (Math.abs(sweep) > Math.PI ? -h : h)));
  return { center, radius };
}

/** Do two straight pieces, a to b and c to d, cross? */
export function crosses(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const cr = (o: Vec, p: Vec, q: Vec) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  return cr(c, d, a) * cr(c, d, b) < 0 && cr(a, b, c) * cr(a, b, d) < 0;
}

/** Is a point inside a polygon? */
// duplicate-ok: moved here from chem/untangle.ts; insideOutline (design/geo.ts) takes several outlines at once, holes included
export function inPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The outline of a piece of label or a sign: a convex polygon, as x, y, x, y… */
export type Ink = readonly number[];

/** A box as such an outline. */
export const boxInk = (r: Rect): Ink => [r.x1, r.y1, r.x2, r.y1, r.x2, r.y2, r.x1, r.y2];

/**
 * How much of a line is left out at its two ends (0 to 1 of it, as inkCut gives) so that some of it still shows: a
 * short bond between two labels is let into their letters, by degrees as they come to take all of it, up to 0.45 at each end.
 */
export function keepSome(t1: number, t2: number): [number, number] {
  const over = Math.min(1, (t1 + t2 - 0.9) / 0.2);
  if (!(over > 0)) return [t1, t2];
  const less = (t: number) => t - over * Math.max(0, t - 0.45), a = less(t1), b = less(t2);
  // (and never less than a tenth of it)
  const k = Math.min(1, 0.9 / (a + b));
  return [a * k, b * k];
}

/**
 * How far along s→e (0 to 1) a bond from s starts so that it clears the ink by `margin`: none of the ink
 * is within `margin` past its end, in a band `half` wide on either side of it (as wide as the margin,
 * unless said otherwise). 0 when there is no ink in its way.
 */
export function inkCut(s: Vec, e: Vec, inks: readonly Ink[], margin: number, half = margin): number {
  half = Math.max(half, 0);
  const l = Math.hypot(e.x - s.x, e.y - s.y);
  if (!inks.length || !(l > 1e-9)) return 0;
  const ux = (e.x - s.x) / l, uy = (e.y - s.y) / l;
  let cut = 0;
  for (const ink of inks) {
    let lo = Infinity, hi = -Infinity;
    const take = (a: number) => { if (a < lo) lo = a; if (a > hi) hi = a; };
    const n = ink.length;
    let px = ink[n - 2] - s.x, py = ink[n - 1] - s.y;
    let pa = px * ux + py * uy, pc = py * ux - px * uy;
    for (let i = 0; i < n; i += 2) {
      px = ink[i] - s.x; py = ink[i + 1] - s.y;
      const a = px * ux + py * uy, c = py * ux - px * uy;
      if (Math.abs(c) <= half) take(a);
      // where this side crosses the edges of the band
      if ((pc < half) !== (c < half)) take(pa + ((a - pa) * (half - pc)) / (c - pc));
      if ((pc < -half) !== (c < -half)) take(pa + ((a - pa) * (-half - pc)) / (c - pc));
      pa = a; pc = c;
    }
    if (hi > 0 && lo < l) cut = Math.max(cut, hi + margin);
  }
  return Math.min(1, cut / l);
}
