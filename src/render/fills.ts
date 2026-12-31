// Patterned and gradient fills: hatching and stippling (as in bar and pie charts printed in
// black and white), and gradients. Everything is worked out as plain lines, dots and bands
// inside the shape's outline, so pictures, SVG, the Word/PowerPoint copy and PDFs all show the
// same as the screen without needing patterns or clipping of their own.

import type { Pattern, Shape } from '../model';
import type { Vec } from '../geom';
import { FADE, SHADE, tint } from '../colours';
import { flatten, isPathId, moveSteps, ORBITAL_LOBE, shapeOutline } from '../design/geo';

export const PATTERNS: [Pattern, string][] = [
  ['hatch', 'Diagonal lines ////'], ['backhatch', 'Diagonal lines \\\\\\\\'], ['crosshatch', 'Cross-hatch'],
  ['horizontal', 'Horizontal lines'], ['vertical', 'Vertical lines'], ['grid', 'Grid'],
  ['dots', 'Dots'], ['dense-dots', 'Dense dots'],
];

/** The patterns offered to pick from: one Dots (how dense is its own setting; older files' Dense dots show as Dots, dense). */
export const PATTERN_CHOICES: [Pattern, string][] = PATTERNS.filter(([p]) => p !== 'dense-dots');

/** How dense the dots are, as their spacing in points (a ring's own, being small, are finer). */
export const DOT_DENSITY: { name: string; gap: number; ring: number }[] = [
  { name: 'Sparse', gap: 3.6, ring: 2.2 }, { name: 'Medium', gap: 2.6, ring: 1.6 }, { name: 'Dense', gap: 1.6, ring: 1.1 },
];

/** A small square picture of a pattern (24 × 24, in the current text colour), for the pickers. */
export function patternSwatch(p: string): string {
  const lines: string[] = [];
  const clip = (x1: number, y1: number, x2: number, y2: number) => lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  const step = 4;
  for (const a of patternAngles(p as Pattern)) {
    for (let k = -24; k <= 48; k += step) {
      if (a === 0) clip(2, k, 22, k);
      else if (a === 90) clip(k, 2, k, 22);
      else if (a === -45) clip(k, 2, k - 20, 22);
      else clip(k - 20, 2, k, 22);
    }
  }
  if (p === 'dots' || p === 'dense-dots') {
    const g = p === 'dense-dots' ? 3 : 4;
    for (let y = 3, row = 0; y < 22; y += g, row++) for (let x = 3 + (row % 2 ? g / 2 : 0); x < 22; x += g) lines.push(`<circle cx="${x}" cy="${y}" r="0.8" fill="currentColor" stroke="none"/>`);
  }
  return `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><defs><clipPath id="psw"><rect x="2" y="2" width="20" height="20" rx="1.5"/></clipPath></defs><g clip-path="url(#psw)" stroke="currentColor" stroke-width="1">${lines.join('')}</g><rect x="2" y="2" width="20" height="20" rx="1.5" fill="none" stroke="currentColor" stroke-opacity=".45"/>${p === 'none' ? '<path d="M5 19L19 5" stroke="var(--danger, #c62828)" stroke-width="1.3"/>' : ''}</svg>`;
}

/** The pattern's line angles in degrees (0 across, 90 down the page; y points down). */
export function patternAngles(p: Pattern): number[] {
  switch (p) {
    case 'hatch': return [-45];
    case 'backhatch': return [45];
    case 'crosshatch': return [45, -45];
    case 'horizontal': return [0];
    case 'vertical': return [90];
    case 'grid': return [0, 90];
    default: return [];
  }
}

/** Line spacing (or dot spacing) in points, when the shape doesn't give its own. */
export function patternSpacing(s: Pick<Shape, 'pattern' | 'patternSize'> & { kind?: Shape['kind'] }): number {
  if (s.patternSize && s.patternSize > 0) return s.patternSize;
  // a ring is small: its pattern is finer, so it reads as a tone rather than as lines
  if (s.kind === 'ring') return s.pattern === 'dense-dots' ? 1.1 : s.pattern === 'dots' ? 1.6 : 1.8;
  return s.pattern === 'dense-dots' ? 1.6 : s.pattern === 'dots' ? 2.6 : 3;
}

/**
 * The polygon with the marked corners cut off, `t` of the way along each side, so a pattern keeps
 * clear of the atom labels on those corners.
 */
export function cutCorners(pts: Vec[], cut: boolean[], t: number): Vec[] {
  const out: Vec[] = [];
  pts.forEach((p, i) => {
    if (!cut[i]) { out.push(p); return; }
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
    out.push({ x: p.x + (a.x - p.x) * t, y: p.y + (a.y - p.y) * t }, { x: p.x + (b.x - p.x) * t, y: p.y + (b.y - p.y) * t });
  });
  return out;
}

/** A ring fill's pattern is a light grey unless chosen: it shades the ring without competing with the bonds. */
export const RING_PATTERN_COLOUR = '#a0a0a0';

/** A soft blue that shows the ring without hiding the bonds: a ring fill's colour unless chosen. */
export const RING_FILL_COLOUR = '#cfe0ff';

/**
 * The colour a shape is filled with: its own, else the outline's. A ring fill has no outline: its
 * colour is its own, else (as older files kept it) its line colour, else the soft blue.
 */
export function fillInk(s: Pick<Shape, 'fillColor' | 'color' | 'kind'>): string {
  return s.fillColor ?? s.color ?? (s.kind === 'ring' ? RING_FILL_COLOUR : '#000000');
}

/** A ring fill's shadow: as dark as a highlight's shadow, and as far out unless its size is set. */
export const RING_SHADOW_ALPHA = 0.22;
export const ringShadowSize = (s: Pick<Shape, 'shadowSize'>, bondLength: number) => s.shadowSize ?? 0.07 * bondLength;

/** A ring fill's or design shape's shadow as set (dark grey down and to the right, unless chosen). */
export function shadowLook(s: Pick<Shape, 'kind' | 'shadowSize' | 'shadowColor' | 'shadowOpacity' | 'shadowAngle' | 'shadowBlur'>, distance: number): { colour: string; opacity: number; angle: number; distance: number; blur: number } {
  return { colour: s.shadowColor ?? '#000000', opacity: s.shadowOpacity ?? (s.kind === 'ring' ? RING_SHADOW_ALPHA : 0.25), angle: s.shadowAngle ?? 45, distance, blur: s.shadowBlur ?? 0 };
}

/**
 * Ring fills that cast one shadow between them: fused rings (sharing an atom) whose shadows look
 * the same cast one round their outer edge, so no ring's shadow falls on its neighbour's fill. A
 * ring set to keep its shadow between fused rings (shadowBetween) casts its own. Each ring in a
 * group of two or more maps to the group, in the order given (the first paints the shadow).
 */
export function ringShadowGroups(shapes: Iterable<Shape>, bondLength: number): Map<number, Shape[]> {
  const rings = [...shapes].filter((s) => s.kind === 'ring' && s.shadow && !s.shadowBetween && (s.ring?.length ?? 0) > 2);
  const up = rings.map((_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  const looks = rings.map((s) => JSON.stringify(shadowLook(s, ringShadowSize(s, bondLength))));
  const byAtom = new Map<number, number[]>();
  rings.forEach((s, i) => {
    for (const a of s.ring!) {
      const here = byAtom.get(a) ?? [];
      for (const j of here) if (looks[j] === looks[i]) up[root(i)] = root(j);
      byAtom.set(a, [...here, i]);
    }
  });
  const groups = new Map<number, Shape[]>();
  rings.forEach((s, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), s]); });
  const out = new Map<number, Shape[]>();
  for (const g of groups.values()) if (g.length > 1) for (const s of g) out.set(s.id, g);
  return out;
}

/**
 * The polygon's drop shadow, `dx`, `dy` away, where it sticks out past the polygon (so a see-through
 * fill or a pattern on its own shows nothing under it): pieces of the moved polygon outside each
 * edge in turn. A ring that is not convex gets the whole moved polygon.
 */
export function shadowPieces(pts: Vec[], dx: number, dy: number): Vec[][] {
  const n = pts.length;
  if (n < 3 || (!dx && !dy)) return [];
  const moved = pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  const sgn = signedArea(pts) > 0 ? 1 : -1;
  // inward normals of each edge
  const edges = pts.map((u, i) => {
    const v = pts[(i + 1) % n];
    const nn = { x: -(v.y - u.y) * sgn, y: (v.x - u.x) * sgn };
    return { n: nn, k: nn.x * u.x + nn.y * u.y };
  });
  let convex = true;
  for (let i = 0; i < n && convex; i++) {
    const e = edges[i];
    for (const p of pts) if (p.x * e.n.x + p.y * e.n.y - e.k < -1e-6) { convex = false; break; }
  }
  if (!convex) return [moved];
  // A minus B, B convex: the parts of A outside edge i and inside every edge before it
  const out: Vec[][] = [];
  let rest = moved;
  for (const e of edges) {
    if (rest.length < 3) break;
    const outside = clipHalf(rest, { x: -e.n.x, y: -e.n.y }, -e.k);
    if (outside.length > 2) out.push(outside);
    rest = clipHalf(rest, e.n, e.k);
  }
  return out;
}

/** The colour of a shape's pattern: its own, else the outline's (a ring's light grey), else black. */
export function patternInk(s: Pick<Shape, 'patternColor' | 'color' | 'kind'>): string {
  return s.patternColor ?? (s.kind === 'ring' ? RING_PATTERN_COLOUR : s.color ?? '#000000');
}

/** Whether a shape is drawn with an outline: a filled box or oval only when its fill has a color of its own. */
export const hasOutline = (s: Shape): boolean => s.kind === 'line'
  || (s.kind === 'geo' && s.lineWidth !== 0)
  || ((s.kind === 'rect' || s.kind === 'oval') && !s.picture && (!s.filled || (!!s.fillColor && s.fillColor.toLowerCase() !== (s.color ?? '#000000').toLowerCase())));

/** How see-through a shape's outline is, 0 (solid) to 1 (clear). */
export const lineClear = (s: Pick<Shape, 'lineTransparency'>): number => Math.max(0, Math.min(1, s.lineTransparency ?? 0));

/** How see-through a shape's pattern is, 0 (solid) to 1 (clear). */
export const patternClear = (s: Pick<Shape, 'patternTransparency'>) => Math.max(0, Math.min(1, s.patternTransparency ?? 0));

/** A shape's outline as closed polygons, for patterns and gradients (rings use their atoms' places). */
export function shapePolygons(s: Shape, ringPts?: Vec[]): Vec[][] {
  const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2), w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
  switch (s.kind) {
    case 'ring': {
      const pts = ringPts ?? s.poly ?? [];
      return pts.length > 2 ? [pts] : [];
    }
    case 'oval': {
      const n = 64;
      return [Array.from({ length: n }, (_, i) => ({ x: x + w / 2 + (w / 2) * Math.cos((2 * Math.PI * i) / n), y: y + h / 2 + (h / 2) * Math.sin((2 * Math.PI * i) / n) }))];
    }
    case 'geo':
      return flatten(moveSteps(shapeOutline(s, w, h).body, x, y)).filter((p) => p.length > 2);
    case 'rect': {
      const r = s.rounded ? Math.max(0, Math.min(s.radius ?? 3, w / 2, h / 2)) : 0;
      if (!r) return [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]];
      const pts: Vec[] = [];
      const corner = (cx: number, cy: number, a0: number) => { for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); } };
      corner(x + w - r, y + r, -Math.PI / 2);
      corner(x + w - r, y + h - r, 0);
      corner(x + r, y + h - r, Math.PI / 2);
      corner(x + r, y + r, Math.PI);
      return [pts];
    }
    default:
      return [];
  }
}

function bounds(polys: Vec[][]): { x1: number; y1: number; x2: number; y2: number } {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of polys) for (const v of p) { x1 = Math.min(x1, v.x); y1 = Math.min(y1, v.y); x2 = Math.max(x2, v.x); y2 = Math.max(y2, v.y); }
  return { x1, y1, x2, y2 };
}

/**
 * Parallel lines at `angle` degrees, `gap` apart, cut to the inside of the polygons (even-odd,
 * so holes stay clear). The lines are lined up on the page, not on the shape, so neighbouring
 * shapes with the same pattern match.
 */
export function hatchLines(polys: Vec[][], angle: number, gap: number): [Vec, Vec][] {
  if (!polys.length || gap <= 0) return [];
  const a = (angle * Math.PI) / 180;
  // d runs along the lines, n across them
  const d = { x: Math.cos(a), y: Math.sin(a) }, n = { x: -Math.sin(a), y: Math.cos(a) };
  let lo = Infinity, hi = -Infinity;
  for (const p of polys) for (const v of p) { const k = v.x * n.x + v.y * n.y; lo = Math.min(lo, k); hi = Math.max(hi, k); }
  const out: [Vec, Vec][] = [];
  // at most 4,000 lines: on a very big shape (or with a very small spacing) the lines spread out to that, rather than none being drawn
  if (hi - lo > gap * 4000) gap = (hi - lo) / 4000;
  if (![lo, hi, gap].every(Number.isFinite)) return [];
  gap = lessCrossed(polys, (v) => v.x * n.x + v.y * n.y, gap);
  // (counted by whole steps, not by adding the gap: far out, k + gap is k again and the walk would
  // never end; review of PR #1085)
  const k0 = Math.ceil(lo / gap), steps = Math.min(Math.floor(hi / gap) - k0, 4001);
  // where each line n·p = k crosses the edges, as distances along d
  const across: number[][] = Array.from({ length: Math.max(0, steps + 1) }, () => []);
  eachEdge(polys, (u, v) => {
    const uk = u.x * n.x + u.y * n.y, vk = v.x * n.x + v.y * n.y;
    // (only the lines this edge can reach, one more each way for rounding)
    const j0 = Math.max(0, Math.floor(Math.min(uk, vk) / gap) - k0 - 1), j1 = Math.min(steps, Math.ceil(Math.max(uk, vk) / gap) - k0 + 1);
    for (let j = j0; j <= j1; j++) {
      const k = (k0 + j) * gap, ku = uk - k, kv = vk - k;
      if ((ku > 0) === (kv > 0)) continue;
      const t = ku / (ku - kv);
      const q = { x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t };
      across[j].push(q.x * d.x + q.y * d.y);
    }
  });
  across.forEach((ts, j) => {
    const k = (k0 + j) * gap;
    ts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < ts.length; i += 2) {
      if (ts[i + 1] - ts[i] < 1e-6) continue;
      const at = (t: number) => ({ x: n.x * k + d.x * t, y: n.y * k + d.y * t });
      out.push([at(ts[i]), at(ts[i + 1])]);
    }
  });
  return out;
}

function eachEdge(polys: Vec[][], f: (u: Vec, v: Vec) => void): void {
  for (const p of polys) for (let i = 0; i < p.length; i++) f(p[i], p[(i + 1) % p.length]);
}

/** The most times a pattern's lines, or its rows of dots, cross a shape's edges. */
const MOST_CROSSED = 400_000;

/** The spacing `gap`, made wider where lines so far apart (`at`: how far across them a point is) would cross the outline's edges more than MOST_CROSSED times: an outline of very many long edges. */
function lessCrossed(polys: Vec[][], at: (v: Vec) => number, gap: number): number {
  let far = 0;
  eachEdge(polys, (u, v) => { far += Math.abs(at(u) - at(v)); });
  return Number.isFinite(far) ? Math.max(gap, far / MOST_CROSSED) : gap;
}

/** Dots on a staggered grid `gap` apart, inside the polygons (stippling). */
export function dotCentres(polys: Vec[][], gap: number): Vec[] {
  if (!polys.length || gap <= 0) return [];
  const b = bounds(polys);
  const out: Vec[] = [];
  // at most about 200,000 dots: on a very big shape they spread out to that, rather than none being drawn
  // (the dots counted by rows and columns, a box of no width or height, a line, included: a damaged
  // gap of 1e-13 would otherwise walk 1e13 dots along it)
  // (and never nearer than any eye or printer can tell: a damaged gap of 5e-324 stays that when made wider by a twentieth)
  gap = Math.max(gap, 1e-3);
  const count = (g: number) => ((b.x2 - b.x1) / g + 1) * ((b.y2 - b.y1) / (g * 0.866) + 1);
  if (count(gap) > 200000) gap *= Math.sqrt(count(gap) / 200000);
  while (count(gap) > 200000) gap *= 1.05;
  gap = lessCrossed(polys, (v) => v.y, gap);
  if (![b.x1, b.x2, b.y1, b.y2, gap].every(Number.isFinite)) return [];
  const rowGap = gap * 0.866;
  // (counted by whole steps, not by adding the gap: far out, past 2⁵³, x + gap is x again and the walk
  // would never end; review of PR #1085)
  const r0 = Math.ceil(b.y1 / rowGap), rows = Math.floor(b.y2 / rowGap) - r0;
  // where each row crosses the edges: a dot is inside where the crossings to its right are an odd number
  const across: number[][] = Array.from({ length: Math.max(0, rows + 1) }, () => []);
  eachEdge(polys, (v, a) => {
    const i0 = Math.max(0, Math.floor(Math.min(a.y, v.y) / rowGap) - r0 - 1), i1 = Math.min(rows, Math.ceil(Math.max(a.y, v.y) / rowGap) - r0 + 1);
    for (let i = i0; i <= i1; i++) {
      const y = (r0 + i) * rowGap;
      if ((a.y > y) !== (v.y > y)) across[i].push(((v.x - a.x) * (y - a.y)) / (v.y - a.y) + a.x);
    }
  });
  across.forEach((xs, i) => {
    const row = r0 + i, y = row * rowGap;
    const shift = (row & 1) * gap / 2;
    const c0 = Math.ceil((b.x1 - shift) / gap), cols = Math.floor((b.x2 - shift) / gap) - c0;
    xs.sort((p, q) => p - q);
    let left = 0;
    for (let j = 0; j <= cols; j++) {
      const x = (c0 + j) * gap + shift;
      while (left < xs.length && xs[left] <= x) left++;
      if ((xs.length - left) % 2) out.push({ x, y });
    }
  });
  return out;
}

/** Cut a polygon to the side of a line where n·p ≥ k (Sutherland–Hodgman, one edge). */
export function clipHalf(poly: Vec[], n: Vec, k: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i], v = poly[(i + 1) % poly.length];
    const ku = u.x * n.x + u.y * n.y - k, kv = v.x * n.x + v.y * n.y - k;
    if (ku >= 0) out.push(u);
    if ((ku >= 0) !== (kv >= 0)) { const t = ku / (ku - kv); out.push({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t }); }
  }
  return out;
}

/** A colour part of the way from a to b (#rrggbb). */
export function mix(a: string, b: string, t: number): string {
  const p = (c: string) => { const v = parseInt(c.replace('#', ''), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const x = p(a), y = p(b);
  return '#' + x.map((c, i) => Math.round(c + (y[i] - c) * t).toString(16).padStart(2, '0')).join('');
}

/** A box a gradient runs across, as the canvas's gradients are given (paintFill). */
export interface GradientBox { x: number; y: number; w: number; h: number }

/** The ends of a linear gradient at `angle` degrees across a box, from edge to edge. */
export function linearSpan(b: GradientBox, angle: number): { x0: number; y0: number; x1: number; y1: number } {
  const a = (angle * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
  const half = (Math.abs(dx) * b.w + Math.abs(dy) * b.h) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return { x0: cx - dx * half, y0: cy - dy * half, x1: cx + dx * half, y1: cy + dy * half };
}

/**
 * A gradient out from a point: from (fx, fy) to the circle of radius `r` about (cx, cy). A shaded oval's
 * light falls on its upper left; any other runs from the middle of the box to its corners.
 */
export function radialSpan(b: GradientBox, shaded = false, light?: Vec): { fx: number; fy: number; cx: number; cy: number; r: number } {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  // (a lobe's: about where it is widest, dark by the time it narrows to its point)
  if (light) { const y = b.y + b.h * 0.4, r = 0.36 * b.w + 0.17 * b.h; return { fx: cx + light.x * 0.24 * b.w, fy: y + light.y * 0.24 * b.w, cx, cy: y, r }; }
  return shaded ? { fx: b.x + b.w * 0.35, fy: b.y + b.h * 0.3, cx, cy, r: Math.max(b.w, b.h) * 0.6 } : { fx: cx, fy: cy, cx, cy, r: Math.hypot(b.w, b.h) / 2 };
}

const boxAround = (polys: Vec[][]): GradientBox => { const b = bounds(polys); return { x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 }; };

/**
 * A linear gradient as `steps` bands across the polygons, each band a polygon with its colour
 * (for pictures and copies that can't hold a gradient of their own). It runs across `box` (the
 * polygons' own when left out), as the screen's does; what lies past its ends has the end colours. `step`: which
 * band a piece belongs to (a shape of several outlines has a piece from each).
 */
export function gradientBands(polys: Vec[][], angle: number, from: string, to: string, steps = 48, box: GradientBox = boxAround(polys)): { poly: Vec[]; color: string; step: number }[] {
  if (!polys.length) return [];
  const a = (angle * Math.PI) / 180;
  const d = { x: Math.cos(a), y: Math.sin(a) };
  const ends = linearSpan(box, angle);
  const lo = ends.x0 * d.x + ends.y0 * d.y, hi = ends.x1 * d.x + ends.y1 * d.y;
  const out: { poly: Vec[]; color: string; step: number }[] = [];
  const span = hi - lo;
  if (!(span > 0)) return out;
  for (let i = 0; i < steps; i++) {
    const k1 = lo + (span * i) / steps, k2 = lo + (span * (i + 1)) / steps;
    // each band overlaps the next a little, so no hairline shows between them
    const over = i < steps - 1 ? span * 0.002 : 0;
    const color = mix(from, to, steps > 1 ? i / (steps - 1) : 0);
    for (const p of polys) {
      const past = i > 0 ? clipHalf(p, d, k1) : p;
      const band = i < steps - 1 ? clipHalf(past, { x: -d.x, y: -d.y }, -(k2 + over)) : past;
      if (band.length > 2) out.push({ poly: band, color, step: i });
    }
  }
  return out;
}

/** A fill that shades from one colour to another. */
export interface FillShade {
  shaded: boolean;
  from: string;
  to: string;
  radial: boolean;
  angle: number;
  /** A colour on the way, and how far along it is. */
  via?: { at: number; color: string };
  /** An orbital's lobe: which way its light comes from in its own box (it is turned about, the light isn't). */
  light?: Vec;
  /** Flat tones, this many, rather than an even change (Shape.shadeSteps). */
  steps?: number;
}

/**
 * How a shape's fill goes from one colour to another: evenly along `angle`, or out from the middle
 * (`radial`; `shaded`: the light of the Shaded look). Null for a fill of one colour, or none.
 */
export function fillShade(s: Shape): FillShade | null {
  if (!s.filled || (s.fill !== 'shaded' && s.fill !== 'gradient')) return null;
  const c = fillInk(s), shaded = s.fill === 'shaded';
  if (shaded && isLobe(s)) {
    // (a damaged file's number of tones is brought to one that can be drawn)
    const n = Math.min(32, Math.round(s.shadeSteps ?? 0)), steps = n >= 2 ? n : undefined;
    return { shaded, radial: true, angle: 0, light: lobeLight(s), ...lobeTones(s, c, !!steps), ...(steps ? { steps } : {}) };
  }
  return {
    shaded, from: shaded ? tint(c, SHADE) : c, to: shaded ? c : s.fill2 ?? '#ffffff',
    radial: shaded ? s.kind === 'oval' : !!s.gradRadial, angle: shaded ? 45 : s.gradAngle ?? 90,
  };
}

/** Whether a shape is part of an orbital, whichever way it is seen (chem/lobe-3d.ts); one that is no orbital's any more (dragged off its atom, or in a molecular orbital diagram's pictures) is marked by `gradRadial`. */
const isLobe = (s: Pick<Shape, 'kind' | 'geo' | 'orb' | 'gradRadial'>): boolean => (s.kind === 'geo' && s.geo === ORBITAL_LOBE) || ((!!s.orb || !!s.gradRadial) && (s.kind === 'oval' || (s.kind === 'geo' && isPathId(s.geo))));

/** The upper left of the page, as a lobe turned with `rot` (and mirrored) has it in its own box. */
function lobeLight(s: Pick<Shape, 'rot' | 'flipH' | 'flipV'>): Vec {
  const r = (-(s.rot ?? 0) * Math.PI) / 180, x = -0.6, y = -0.8;
  return { x: (x * Math.cos(r) - y * Math.sin(r)) * (s.flipH ? -1 : 1), y: (x * Math.sin(r) + y * Math.cos(r)) * (s.flipV ? -1 : 1) };
}

/**
 * The tones of a shaded lobe, from its light spot to its rim. With a second colour (white, usually) that is
 * most of the lobe and the rim darkens, as in a line drawing; without, it is a solid of its colour with the light on it.
 */
function lobeTones(s: Pick<Shape, 'fill2'>, c: string, matte: boolean): Pick<FillShade, 'from' | 'to' | 'via'> {
  // (matte: tints of its color alone, with no bright spot and no dark rim)
  // (the light falls off slowly, then faster toward the rim, as on a blended surface)
  if (matte && !s.fill2) return { from: mix(c, '#ffffff', 0.55), via: { at: 0.55, color: mix(c, '#ffffff', 0.3) }, to: mix(c, '#ffffff', 0.03) };
  if (s.fill2) return { from: s.fill2, via: { at: 0.45, color: mix(s.fill2, c, 0.14) }, to: c };
  return { from: tint(c, 0.8), via: { at: 0.5, color: c }, to: mix(c, '#000000', 0.42) };
}

/** The colour a share of the way along. */
export function shadeAt({ from, to, via }: Pick<FillShade, 'from' | 'to' | 'via'>, t: number): string {
  if (!via) return mix(from, to, t);
  return t < via.at ? mix(from, via.color, t / via.at) : mix(via.color, to, (t - via.at) / (1 - via.at));
}

/** The colors along a fill, for a gradient that can only hold colors at places: two at each edge between flat tones, a hair apart so the edge isn't jagged. */
export function shadeStops(shade: Pick<FillShade, 'from' | 'to' | 'via' | 'steps'>): { at: number; color: string }[] {
  const { from, to, via, steps: n } = shade;
  if (!n) return [{ at: 0, color: from }, ...(via ? [via] : []), { at: 1, color: to }];
  return Array.from({ length: n }, (_, i) => i).flatMap((i) => {
    const color = shadeAt(shade, i / (n - 1));
    return [{ at: i ? i / n + 0.006 : 0, color }, { at: i < n - 1 ? (i + 1) / n - 0.006 : 1, color }];
  });
}

/** The colour of a shape's fill that is all one colour (a faded one's light tint). */
export const flatInk = (s: Shape): string => (s.fill === 'faded' ? tint(fillInk(s), FADE) : fillInk(s));

/**
 * Part of a shape's fill that shades from one colour to another (`region`: outlines, holes running the other
 * way round) as pieces of one colour each, side by side, so they can be see-through; `solid` ones reach a
 * hair's breadth over each other, which leaves no pale line between them. The colours run across the shape's
 * `box`, whichever part of it this is, as the screen's do; what lies past their ends has the end colours.
 */
export function shadedPieces(region: Vec[][], box: GradientBox, shade: FillShade, solid = false, steps = shade.steps ?? 32): { region: Vec[][]; color: string }[] {
  const out: { region: Vec[][]; color: string }[] = [];
  const lap = solid ? 0.002 : 0;
  const add = (r: Vec[][], i: number) => { const kept = r.filter((p) => p.length > 2); if (kept.length) out.push({ region: kept, color: shadeAt(shade, i / (steps - 1)) }); };
  if (shade.radial) {
    // (each ring: what is in its outer circle, and what is in its inner one the other way round, which leaves that empty)
    const span = radialSpan(box, shade.shaded, shade.light);
    if (!(span.r > 0)) return [{ region, color: shade.from }];
    for (let i = 0; i < steps; i++) {
      const hole = i ? region.map((p) => clipConvex(p, gradientCircle(span, i / steps - lap)).reverse()) : [];
      add([...(i < steps - 1 ? region.map((p) => clipConvex(p, gradientCircle(span, (i + 1) / steps))) : region), ...hole], i);
    }
    return out;
  }
  const a = (shade.angle * Math.PI) / 180, d = { x: Math.cos(a), y: Math.sin(a) };
  const ends = linearSpan(box, shade.angle);
  const lo = ends.x0 * d.x + ends.y0 * d.y, span = ends.x1 * d.x + ends.y1 * d.y - lo;
  if (!(span > 0)) return [{ region, color: shade.from }];
  for (let i = 0; i < steps; i++) {
    const k1 = lo + (span * i) / steps, k2 = lo + (span * (i + 1)) / steps + span * lap;
    add(region.map((p) => {
      const past = i > 0 ? clipHalf(p, d, k1) : p;
      return i < steps - 1 ? clipHalf(past, { x: -d.x, y: -d.y }, -k2) : past;
    }), i);
  }
  return out;
}

/** The circle a radial gradient has reached `f` of the way out: its middle moves from the point to the end circle's as it grows, as a canvas's radial gradient between two circles. */
const gradientCircle = ({ fx, fy, cx, cy, r }: ReturnType<typeof radialSpan>, f: number): Vec[] =>
  Array.from({ length: 48 }, (_, j) => ({ x: fx + (cx - fx) * f + r * f * Math.cos((2 * Math.PI * j) / 48), y: fy + (cy - fy) * f + r * f * Math.sin((2 * Math.PI * j) / 48) }));

/** Cut a polygon to the inside of a convex polygon (each edge in turn). */
export function clipConvex(poly: Vec[], convex: Vec[]): Vec[] {
  // which way round the convex polygon goes decides which side of each edge is inside
  const sgn = signedArea(convex) > 0 ? 1 : -1;
  let out = poly;
  for (let i = 0; i < convex.length && out.length > 2; i++) {
    const u = convex[i], v = convex[(i + 1) % convex.length];
    const n = { x: -(v.y - u.y) * sgn, y: (v.x - u.x) * sgn };
    out = clipHalf(out, n, n.x * u.x + n.y * u.y);
  }
  return out;
}

/**
 * A gradient out from a point as rings of colour, the fill colour at the point (`steps` of them, largest first), where
 * `span` says, as the screen's runs (radialSpan of the polygons' own box when left out). Each band is the whole of the
 * circle out to its edge, drawn over the one before it (the first is the whole shape: past the gradient's circle it keeps
 * the end colour); with `rings` it is only its own ring, a
 * `hole` cut where the next smaller one is (a translucent fill drawn the other way shows each band through every band
 * under it, and the middle comes out nearly solid).
 */
export function radialBands(polys: Vec[][], from: string, to: string, steps = 32, rings = false, span = radialSpan(boxAround(polys)), via?: FillShade['via']): { poly: Vec[]; color: string; step: number; hole?: Vec[] }[] {
  if (!polys.length) return [];
  if (!(span.r > 0)) return [];
  const out: { poly: Vec[]; color: string; step: number; hole?: Vec[] }[] = [];
  const circle = (f: number) => gradientCircle(span, f);
  const area = signedArea;
  for (let i = steps - 1; i >= 0; i--) {
    const outer = i < steps - 1 ? circle((i + 1) / steps) : null, inner = rings && i > 0 ? circle(i / steps) : null;
    const color = shadeAt({ from, to, via }, i / Math.max(1, steps - 1));
    for (const p of polys) {
      const piece = outer ? clipConvex(p, outer) : p;
      if (piece.length <= 2) continue;
      let hole = inner ? clipConvex(p, inner) : null;
      if (hole && hole.length <= 2) hole = null;
      // (the hole runs the other way round, so a fill that counts turns leaves it empty)
      if (hole && area(hole) * area(piece) > 0) hole = [...hole].reverse();
      out.push(hole ? { poly: piece, color, step: i, hole } : { poly: piece, color, step: i });
    }
  }
  return out;
}

/**
 * A ring's corners drawn in towards its middle so its edges move in by about `d` (the space a
 * ring's pattern keeps from its bonds). A ring too small for that shrinks to a point.
 */
export function insetPolygon(pts: Vec[], d: number): Vec[] {
  const n = pts.length;
  if (n < 3) return pts;
  const c = { x: pts.reduce((t, p) => t + p.x, 0) / n, y: pts.reduce((t, p) => t + p.y, 0) / n };
  // how far the edges are from the middle, on average
  let r = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; r += Math.hypot((a.x + b.x) / 2 - c.x, (a.y + b.y) / 2 - c.y); }
  r /= n;
  const k = r > d ? (r - d) / r : 0;
  return pts.map((p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k }));
}

/** Is this fill one of the patterns drawn as dots? */
export const isDotPattern = (p: Pattern | undefined) => p === 'dots' || p === 'dense-dots';

/** Twice a polygon's signed area (positive going clockwise on the page, y down), taken from its first point so a polygon far from the page's origin keeps it. */
export function signedArea(pts: readonly Vec[]): number {
  let a = 0;
  const o = pts[0];
  for (let i = 1; i + 1 < pts.length; i++) a += (pts[i].x - o.x) * (pts[i + 1].y - o.y) - (pts[i + 1].x - o.x) * (pts[i].y - o.y);
  return a;
}
