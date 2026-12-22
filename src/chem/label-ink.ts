// Where the letters of an atom label are, and where a bond stops at them.
//
// A bond ends where a line drawn across its end clears the ink of the label by the margin (Drawing
// Style ▸ Margin width). Measured to the letters themselves, a bond to an O is cut by the same amount
// whichever way it points; measured to a box around the letter it would lose more at 45°, where the box's
// corner sticks out past the round O, and its visible length would swing as the structure is rotated.

import type { Vec } from '../geom';
import { arialWidth } from '../text-metrics';
import { INK_TABLE } from '../text/font-ink';
import { CAP, type GlyphRun, type LabelLayout } from './labels';

/** The outline of a piece of label: a convex polygon of `SIDES` corners, as x, y, x, y… */
export type Ink = readonly number[];

const SIDES = 16;
const COS = Array.from({ length: SIDES }, (_, i) => Math.cos((2 * Math.PI * i) / SIDES));
const SIN = Array.from({ length: SIDES }, (_, i) => Math.sin((2 * Math.PI * i) / SIDES));
/** cos and sin of half a step, to place the corner between two neighboring sides. */
const HALF_COS = Math.cos(Math.PI / SIDES), HALF_SIN = Math.sin(Math.PI / SIDES);
/** How far italic letters lean, as x per y. */
const SLANT = 0.21;

/** The polygon whose side i lies `reach[i]` out in direction i. */
function polygon(reach: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < SIDES; i++) {
    const a = reach[i], b = reach[(i + 1) % SIDES];
    // in the frame turned to halfway between the two directions
    const along = (a + b) / (2 * HALF_COS), across = (b - a) / (2 * HALF_SIN);
    const c = COS[i] * HALF_COS - SIN[i] * HALF_SIN, s = SIN[i] * HALF_COS + COS[i] * HALF_SIN;
    out.push(along * c - across * s, along * s + across * c);
  }
  return out;
}

/** One polygon round all of these points (x, y, x, y…). */
function around(points: Ink): Ink {
  const reach: number[] = new Array<number>(SIDES).fill(-Infinity);
  for (let k = 0; k < points.length; k += 2) {
    for (let i = 0; i < SIDES; i++) reach[i] = Math.max(reach[i], points[k] * COS[i] + points[k + 1] * SIN[i]);
  }
  return polygon(reach);
}

let chars: Map<string, Ink> | null = null;
/** A character's ink, for a font size of 1, from its left end on the baseline, y down. */
function charInk(ch: string): Ink {
  if (!chars) {
    chars = new Map();
    for (const part of INK_TABLE.split(';')) {
      const [code, reach] = part.split(':');
      const p = polygon(reach.split(',').map((v) => Number(v) / 1000));
      chars.set(String.fromCodePoint(parseInt(code, 16)), p.map((v, i) => (i % 2 ? -v : v)));
    }
  }
  let ink = chars.get(ch);
  // (a character not measured: its whole box)
  if (!ink) { const w = arialWidth(ch, 1); ink = [0, 0, w, 0, w, -CAP, 0, -CAP]; }
  return ink;
}

const runs = new Map<string, { ink: Ink; width: number } | null>();
/** A piece of text's ink for a font size of 1, and its width; null when it has none (spaces). */
function textInk(text: string, italic: boolean): { ink: Ink; width: number } | null {
  const key = (italic ? 'i' : 'r') + text;
  let r = runs.get(key);
  if (r !== undefined) return r;
  const points: number[] = [];
  let x = 0;
  for (const ch of text) {
    if (ch.trim()) charInk(ch).forEach((v, i, all) => { points.push(i % 2 ? v : x + v - (italic ? SLANT * all[i + 1] : 0)); });
    x += arialWidth(ch, 1);
  }
  r = points.length ? { ink: around(points), width: x } : null;
  if (runs.size > 5000) runs.clear();
  runs.set(key, r);
  return r;
}

/** The ink of one run of a label `width` wide (its own font's width), placed relative to the atom. */
function runInk(run: GlyphRun, width: number): Ink | null {
  const t = textInk(run.text, !!run.italic);
  if (!t) return null;
  const kx = t.width > 0 ? width / t.width : run.size;
  return t.ink.map((v, i) => (i % 2 ? run.dy + v * run.size : run.dx + v * kx));
}

/** The ink of each run of a label, relative to its atom, in the order of its runs (null for a run with none). */
export function labelInk(layout: Pick<LabelLayout, 'runs' | 'boxes'>): (Ink | null)[] {
  return layout.runs.map((r, i) => runInk(r, layout.boxes[i].x2 - layout.boxes[i].x1));
}

/**
 * The ink a bond from the atom stops at: the piece of the label on the atom, and any other full-size
 * letters within `margin` of the atom (the A and the B of a centered "A B"). The rest of the label is laid out clear of the
 * bonds where it can be; where it can't (the 13 of a ¹³C with a bond from the left, a CO2 between two
 * bonds) a bond cut past all of it would all but disappear. With the atom in a gap between two pieces,
 * the ones on either side of it.
 */
export function ownInk(layout: LabelLayout, margin: number): Ink[] {
  const inks = labelInk(layout), { runs, boxes } = layout;
  const on = (i: number, m: number) => { const b = boxes[i]; return !!inks[i] && i !== layout.charge && b.x1 <= m && b.x2 >= -m && b.y1 <= m && b.y2 >= -m; };
  const all = runs.map((_, i) => i), full = Math.max(0, ...runs.map((r) => r.size));
  const own = all.filter((i) => on(i, runs[i].size > 0.99 * full ? Math.max(margin, 1e-6) : 1e-6));
  if (!own.length) {
    const line = all.filter((i) => inks[i] && i !== layout.charge && boxes[i].y1 <= margin && boxes[i].y2 >= -margin);
    const left = line.filter((i) => boxes[i].x2 < 0).sort((a, b) => boxes[b].x2 - boxes[a].x2)[0];
    const right = line.filter((i) => boxes[i].x1 > 0).sort((a, b) => boxes[a].x1 - boxes[b].x1)[0];
    for (const i of [left, right]) if (i !== undefined) own.push(i);
  }
  return own.map((i) => inks[i]!);
}

/** A round mark of this radius on the atom (a star point of attachment). */
export function roundInk(r: number): Ink {
  return polygon(new Array<number>(SIDES).fill(r));
}

/** One outline round several. */
export const unionInk = (inks: readonly Ink[]): Ink => around(inks.flat());

/** An outline `k` times its size about the atom, moved to `at`. */
export const placeInk = (ink: Ink, at: Vec, k = 1): Ink => ink.map((v, i) => (i % 2 ? at.y : at.x) + v * k);

/** Between two outlines, `t` of the way from a to b. */
export const lerpInk = (a: Ink, b: Ink, t: number): Ink => a.map((v, i) => v + (b[i] - v) * t);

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

/** The outlines of a drawn label's letters, its charge too, where they are on the page (a mark with no letters, as the renderer drew it). */
export const labelLetters = (drawn: { layout: LabelLayout | null; allInk: Ink[] }, a: Vec): Ink[] =>
  (drawn.layout ? labelInk(drawn.layout).flatMap((r) => (r ? [placeInk(r, a)] : [])) : drawn.allInk);

/** The point of an outline nearest p (p itself inside it). */
export function inkNearest(p: Vec, ink: Ink): Vec {
  let inside = true, best = Infinity, x = p.x, y = p.y;
  for (let i = 0, n = ink.length, j = n - 2; i < n; j = i, i += 2) {
    const ax = ink[j], ay = ink[j + 1], dx = ink[i] - ax, dy = ink[i + 1] - ay, l2 = dx * dx + dy * dy;
    // (two corners all but on one another have no side to be on)
    if (l2 < 1e-12) continue;
    if (dx * (p.y - ay) - dy * (p.x - ax) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)), off = Math.hypot(ax + t * dx - p.x, ay + t * dy - p.y);
    if (off < best) { best = off; x = ax + t * dx; y = ay + t * dy; }
  }
  return inside ? { x: p.x, y: p.y } : { x, y };
}

/** How far a point is from an outline (0 inside it). */
export function inkDistance(p: Vec, ink: Ink): number {
  const q = inkNearest(p, ink);
  return Math.hypot(q.x - p.x, q.y - p.y);
}

/** How far out from c along d (a unit vector) a point is last within `gap` of any of these outlines: 0 when it never is. */
export function inkReach(c: Vec, d: Vec, inks: readonly Ink[], gap: number): number {
  let reach = 0;
  for (const ink of inks) {
    const off = (t: number) => inkDistance({ x: c.x + d.x * t, y: c.y + d.y * t }, ink);
    let from = Infinity, to = -Infinity;
    for (let i = 0; i < ink.length; i += 2) { const t = (ink[i] - c.x) * d.x + (ink[i + 1] - c.y) * d.y; from = Math.min(from, t); to = Math.max(to, t); }
    if (to + gap <= reach) continue;
    // (the outline bulges out only: the way to it falls to its least somewhere beside it, then grows)
    let lo = Math.max(0, from), hi = Math.max(0, to);
    for (let k = 0; k < 20; k++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (off(a) <= off(b)) hi = b; else lo = a; }
    if (off(lo) > gap) continue;
    hi = Math.max(lo, to + gap);
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (off(mid) <= gap) lo = mid; else hi = mid; }
    reach = Math.max(reach, hi);
  }
  return reach;
}
