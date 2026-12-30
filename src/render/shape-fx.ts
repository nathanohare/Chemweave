// A design shape's Shape Effects as PowerPoint draws them: a glow round the outside, soft
// edges (the fill fading out toward the edge), a bevel (a light edge at the top left and a dark
// one at the bottom right) and a reflection below. Each is worked out as plain filled areas,
// so the screen, pictures, PDFs and the Word and PowerPoint copies all show the same thing.

import polygonClipping from 'polygon-clipping';
import type { Vec } from '../geom';
import type { BevelKind, Shape } from '../model';
import { flatten, inkOutline, isPenId } from '../design/geo';
import { maxOf } from '../io/min-max';
import { clipHalf, fillShade, signedArea, lineClear } from './fills';
import { EdgeField, halfOf, heavyOutlines } from './fx-field';
import { minus, moveMP, outlineArea, polysMP, regionOf, rgba, type FxPaint, type MP, type Region } from './highlight-fx';

/** Eight ways round, for growing and shrinking an outline, from `turn` (radians). */
const around = (turn: number): Vec[] => Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4 + turn), y: Math.sin((i * Math.PI) / 4 + turn) }));

/**
 * The area grown by `g` all round with round corners, or, for `g` less than 0, taken in by that much:
 * moved eight ways and overlapped, which follows any outline, not only round ones.
 */
export function offsetArea(area: MP, g: number): MP {
  if (!area.length || Math.abs(g) < 1e-6) return area;
  // (now and then the clipping can't put a round outline's pieces together: the same a little further round works)
  const quick = g < 0 && takenIn(area, -g);
  if (quick) return quick;
  if (g > 0) try { return grownArea(area, g); } catch { /* moved eight ways instead */ }
  for (const turn of [0, 0.1, 0.23]) {
    const moved = around(turn).map((d) => moveMP(area, { x: d.x * Math.abs(g), y: d.y * Math.abs(g) }));
    try {
      return g > 0 ? polygonClipping.union(area, ...moved) : polygonClipping.intersection(area, ...moved);
    } catch { /* tried again */ }
  }
  return area;
}

/**
 * A plain outline that turns one way all round (an ellipse, a rounded rectangle) taken in by `g`, the same as moved eight
 * ways and overlapped: each edge goes in as far as the move that takes it furthest, so it is cut along each edge once,
 * many times faster. Null for any other area.
 */
function takenIn(area: MP, g: number): MP | null {
  if (area.length !== 1 || area[0].length !== 1) return null;
  const { p, out } = edgesOut(area[0][0], false);
  // (each cut goes over all that is left: an outline of very many points is quicker overlapped)
  if (!p.length || p.length > 1000 || out.some((e, i) => { const n = out[(i + 1) % out.length]; return (e.x * n.y - e.y * n.x) * (signedArea(p) > 0 ? 1 : -1) < -1e-9 || e.x * n.x + e.y * n.y < 0; })) return null;
  const ways = around(0);
  let left = p;
  for (const [i, e] of out.entries()) {
    const n = { x: -e.x, y: -e.y }, by = g * maxOf(ways.map((d) => d.x * n.x + d.y * n.y));
    left = clipHalf(left, n, p[i].x * n.x + p[i].y * n.y + by);
    if (left.length < 3) return [];
  }
  // (corners a hair apart that should be level make the cutter fail: each to a millionth of a point, once)
  const r = left.map((v): Vec => ({ x: Math.round(v.x * 1e6) / 1e6, y: Math.round(v.y * 1e6) / 1e6 })).filter((v, i, all) => { const u = all[(i + all.length - 1) % all.length]; return u.x !== v.x || u.y !== v.y; });
  return r.length < 3 ? [] : polysMP([r]);
}

/** An outline's points, each once, with the way out of the area (a unit vector) from the edge that starts at each. */
function edgesOut(r: [number, number][], hole: boolean): { p: Vec[]; out: Vec[] } {
  const p: Vec[] = [];
  for (const [x, y] of r) { const q = p[p.length - 1]; if (!q || Math.hypot(x - q.x, y - q.y) > 1e-6) p.push({ x, y }); }
  while (p.length > 1 && Math.hypot(p[0].x - p[p.length - 1].x, p[0].y - p[p.length - 1].y) <= 1e-6) p.pop();
  if (p.length < 3) return { p: [], out: [] };
  // (which side is out goes by which way round the outline runs; out of the area is into a hole)
  const side = signedArea(p) > 0 === !hole ? 1 : -1;
  const out = p.map((u, i) => { const v = p[(i + 1) % p.length], len = Math.hypot(v.x - u.x, v.y - u.y); return { x: (side * (v.y - u.y)) / len, y: (-side * (v.x - u.x)) / len }; });
  return { p, out };
}

/**
 * The area grown by `g`, whatever its size beside `g` (a small dot's wide glow): with a band `g` wide along
 * its edges, round where they turn outward.
 */
function grownArea(area: MP, g: number): MP {
  // (points on an arc near enough together to be round to a twentieth of a point)
  const step = Math.max(Math.PI / 32, Math.min(Math.PI / 6, 2 * Math.acos(1 - Math.min(0.5, 0.05 / g))));
  const pt = (v: Vec): [number, number] => [v.x, v.y];
  const off = (v: Vec, d: Vec): [number, number] => [v.x + d.x * g, v.y + d.y * g];
  const solid: polygonClipping.Polygon[] = [], pieces: polygonClipping.Polygon[] = [];
  for (const poly of area) {
    poly.forEach((r, k) => {
      const { p, out } = edgesOut(r, k > 0), n = p.length;
      if (!n) return;
      // how far the outline turns outward at the start of each edge (less than 0: inward), in radians
      const side = signedArea(p) > 0 === !k ? 1 : -1;
      const turn = out.map((d, i) => { const e = out[(i + n - 1) % n]; return side * Math.atan2(e.x * d.y - e.y * d.x, e.x * d.x + e.y * d.y); });
      // the round of the corner before edge i, at distance `g`
      const corner = (i: number): [number, number][] => {
        const e = out[(i + n - 1) % n], a0 = Math.atan2(e.y, e.x), a = side * turn[i], m = Math.max(1, Math.ceil(Math.abs(a) / step));
        return Array.from({ length: m + 1 }, (_, j) => off(p[i], { x: Math.cos(a0 + (a * j) / m), y: Math.sin(a0 + (a * j) / m) }));
      };
      const least = turn.reduce((a, b) => Math.min(a, b), 0);
      // an outline that turns only outward (a dot, a box) grows into one outline, with nothing to join
      if (!k && poly.length === 1 && least > -1e-6) {
        const ring = p.flatMap((_, i) => corner(i));
        solid.push([[...ring, ring[0]]]);
        return;
      }
      // else a band along each run of edges that turns outward, up to half way round
      for (let i = 0; i < n;) {
        const inner = [pt(p[i])], outer = turn[i] > 0 ? corner(i) : [off(p[i], out[i])];
        let round = Math.max(0, turn[i]), j = i++;
        inner.push(pt(p[i % n]));
        while (i < n && turn[i] >= 0 && round + turn[i] < Math.PI * 0.9) { // bounded: every pass moves i on, to the outline's last corner
          round += turn[i];
          outer.push(...corner(i));
          j = i++;
          inner.push(pt(p[i % n]));
        }
        outer.push(off(p[i % n], out[j]));
        pieces.push([[...inner, ...outer.reverse(), inner[0]]]);
      }
    });
  }
  return polygonClipping.union(area, ...solid, ...pieces);
}

/**
 * The part of a bevel's band on one side of the slanted line through `mid`: `way` 1 below and to the right of it, -1
 * above and to the left. `far` is past the shape's edges. Cut as an area, not its inner and outer outlines one by one:
 * those would share an edge right across the flat face, which shows there as a thin line.
 */
function sideOfBand(band: MP, mid: Vec, far: number, way: 1 | -1): Region {
  if (!band.length) return [];
  const d = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
  // (the cutter can fail where the line all but meets a corner of the outline: then a hair to one side, too little to see)
  for (const by of [0, 1e-3, -1e-3, 3.7e-3, -3.7e-3]) {
    const m = { x: mid.x + by, y: mid.y + by };
    const a = { x: m.x + d.y * far, y: m.y - d.x * far }, b = { x: m.x - d.y * far, y: m.y + d.x * far }, out = { x: d.x * way * far, y: d.y * way * far };
    const ring = [a, b, { x: b.x + out.x, y: b.y + out.y }, { x: a.x + out.x, y: a.y + out.y }];
    try { return regionOf(polygonClipping.intersection(band, polysMP([way > 0 ? ring : ring.reverse()]))); } catch { /* the next one */ }
  }
  // (still not: outline by outline, thin line and all, rather than no bevel)
  const n = { x: d.x * way, y: d.y * way }, k = mid.x * n.x + mid.y * n.y;
  return regionOf(band).map((r) => clipHalf(r, n, k)).filter((r) => r.length > 2);
}

/** How a bevel of each kind lights up: the light and dark edges' strength, and how gently they fade inward (steps). */
const BEVEL_LOOK: Record<BevelKind, { light: number; dark: number; steps: number; inset?: boolean }> = {
  circle: { light: 0.5, dark: 0.3, steps: 6 },
  relaxedInset: { light: 0.35, dark: 0.22, steps: 6, inset: true },
  cross: { light: 0.45, dark: 0.35, steps: 2 },
  coolSlant: { light: 0.55, dark: 0.4, steps: 1 },
  angle: { light: 0.5, dark: 0.35, steps: 1 },
  softRound: { light: 0.4, dark: 0.25, steps: 8 },
  convex: { light: 0.55, dark: 0.35, steps: 4 },
  slope: { light: 0.45, dark: 0.3, steps: 1, inset: true },
  divot: { light: 0.35, dark: 0.35, steps: 3, inset: true },
  riblet: { light: 0.4, dark: 0.3, steps: 2 },
  hardEdge: { light: 0.6, dark: 0.45, steps: 1 },
  artDeco: { light: 0.45, dark: 0.35, steps: 3 },
};

export const BEVELS: { id: BevelKind; name: string }[] = [
  { id: 'circle', name: 'Circle' }, { id: 'relaxedInset', name: 'Relaxed Inset' }, { id: 'cross', name: 'Cross' }, { id: 'coolSlant', name: 'Cool Slant' },
  { id: 'angle', name: 'Angle' }, { id: 'softRound', name: 'Soft Round' }, { id: 'convex', name: 'Convex' }, { id: 'slope', name: 'Slope' },
  { id: 'divot', name: 'Divot' }, { id: 'riblet', name: 'Riblet' }, { id: 'hardEdge', name: 'Hard Edge' }, { id: 'artDeco', name: 'Art Deco' },
];

/** Does the shape have any effect worked out here? */
export const hasShapeFx = (s: Shape): boolean => !!(s.glow || s.softEdge || s.bevel || s.reflection);

/**
 * The effects drawn under a shape's fill (its reflection and glow), and its fill when it has soft edges, and the bevel drawn over the fill.
 * `mirror`: the reflection of a fill that is more than one colour (a gradient, a picture), to be drawn as the shape's own
 * fill is, upside down: areas of the shape as it stands, each with its `share` of the fill, a point at height y of it showing at `y` - y.
 */
export interface ShapeFxPaints { under: FxPaint[]; fill: FxPaint[] | null; over: FxPaint[]; mirror?: { y: number; paints: FxPaint[] } }

/** What a shape with no fill shows of itself: its outline, a line `width` wide. */
function strokeArea(s: Shape, polys: Vec[][], area: MP, width: number): MP {
  if (width <= 0) return [];
  // (a curve that isn't closed: along it only, not back from its end to its start)
  if (isPenId(s.geo)) return polysMP(polys.flatMap((p) => flatten(inkOutline(p, width))));
  return minus(offsetArea(area, width / 2), offsetArea(area, -width / 2));
}

/** The same of an outline too heavy to clip as polygons (`field`: the distance to it). */
function heavyStroke(s: Shape, polys: Vec[][], field: EdgeField, width: number): Region {
  if (width <= 0) return [];
  return isPenId(s.geo) ? new EdgeField(polys.flatMap((p) => flatten(inkOutline(p, width))), 1, true).at(0) : field.band(width / 2, -width / 2);
}

/**
 * A shape's effects as filled areas. `polys` is its outline (unturned), `colour` its fill
 * colour (a soft edge fades it out, the reflection is drawn in it), `width` its line's width
 * (the reflection of a shape with no fill is its outline's).
 */
export function shapeFx(s: Shape, polys: Vec[][], colour: string, width = s.lineWidth ?? 1): ShapeFxPaints {
  const out: ShapeFxPaints = { under: [], fill: null, over: [] };
  // (outlines too heavy to clip as polygons: each area below is a contour of the distance to them instead)
  const field = polys.length && heavyOutlines(polys) ? new EdgeField(polys, (s.glow?.size ?? 0) + width + 1) : null;
  const area = field ? [] : outlineArea(polys);
  if (!field && !area.length) return out;
  const solid = 1 - Math.max(0, Math.min(1, s.transparency ?? 0));

  if (s.reflection && s.reflection.opacity > 0 && s.reflection.size > 0) {
    const r = s.reflection;
    let y1 = Infinity, y2 = -Infinity;
    for (const p of polys) for (const v of p) { y1 = Math.min(y1, v.y); y2 = Math.max(y2, v.y); }
    // the shape upside down below its bottom edge, fading out over `size` of its height (cut into
    // strips as it stands, from its bottom edge up; a point at height y shows at `turn` - y)
    const h = y2 - y1, turn = 2 * y2 + (r.dist ?? 0);
    const filled = !!s.filled || !!s.picFill, ink = filled ? colour : s.color ?? '#000000';
    const whole = field ? (filled ? field.at(0) : heavyStroke(s, polys, field, width)) : regionOf(filled ? area : strokeArea(s, polys, area, width));
    const many = !!s.picFill || !!fillShade(s), paints: FxPaint[] = [];
    const n = 16, reach = h * Math.min(1, r.size);
    for (let i = 0; i < n; i++) {
      const a = y2 - (reach * i) / n, b = y2 - (reach * (i + 1)) / n - (i < n - 1 ? reach * 0.002 : 0);
      const region = whole.map((ring) => clipHalf(clipHalf(ring, { x: 0, y: -1 }, -a), { x: 0, y: 1 }, b)).filter((ring) => ring.length > 2);
      const share = r.opacity * (1 - (i + 0.5) / n), alpha = share * (filled ? solid : 1 - lineClear(s));
      if (region.length && alpha > 0.002) paints.push({ region, colour: rgba(ink, alpha), share });
    }
    if (many) out.mirror = { y: turn, paints };
    else out.under.push(...paints.map((p) => ({ region: p.region.map((ring) => ring.map((v) => ({ x: v.x, y: turn - v.y }))), colour: p.colour })));
  }

  if (s.glow && s.glow.size > 0 && s.glow.transparency < 1) {
    const g = s.glow, n = 10;
    let inner = area;
    const rings: { area: Region; alpha: number }[] = [];
    for (let i = 1; i <= n; i++) {
      const outer = field ? [] : offsetArea(area, (g.size * i) / n);
      rings.push({ area: field ? field.band((g.size * i) / n, (g.size * (i - 1)) / n) : regionOf(minus(outer, inner)), alpha: (1 - g.transparency) * (1 - (i - 0.5) / n) ** 1.6 });
      inner = outer;
    }
    for (const r of rings.reverse()) {
      const region = r.area;
      if (region.length && r.alpha > 0.002) out.under.push({ region, colour: rgba(g.color, r.alpha) });
    }
  }

  if (s.softEdge && s.softEdge > 0 && (s.filled || s.picFill)) {
    const n = 10, R = s.softEdge;
    out.fill = [];
    let outer = area;
    for (let i = 1; i <= n; i++) {
      const inner = field ? [] : offsetArea(area, -(R * i) / n);
      const region = field ? field.band((-R * (i - 1)) / n, (-R * i) / n) : regionOf(minus(outer, inner));
      const alpha = solid * ((i - 0.5) / n);
      if (region.length) out.fill.push({ region, colour: rgba(colour, alpha), share: (i - 0.5) / n });
      outer = inner;
    }
    const core = field ? field.at(-R) : regionOf(outer);
    if (core.length) out.fill.push({ region: core, colour: rgba(colour, solid), share: 1 });
  }

  if (s.bevel && s.bevel.w > 0) {
    const look = BEVEL_LOOK[s.bevel.kind] ?? BEVEL_LOOK.circle;
    let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
    for (const p of polys) for (const v of p) { x1 = Math.min(x1, v.x); x2 = Math.max(x2, v.x); y1 = Math.min(y1, v.y); y2 = Math.max(y2, v.y); }
    const w = Math.min(s.bevel.w, (x2 - x1) / 2, (y2 - y1) / 2);
    // the edge splits at the line from bottom left to top right through the middle: light above it, dark below
    const mid = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, far = 2 * (x2 - x1 + y2 - y1 + 1);
    let outer = area;
    for (let i = 1; i <= look.steps; i++) {
      const inner = field ? [] : offsetArea(area, -(w * i) / look.steps);
      const band = minus(outer, inner);
      const side = (way: 1 | -1): Region => {
        if (!field) return sideOfBand(band, mid, far, way);
        const n = { x: -way * Math.SQRT1_2, y: -way * Math.SQRT1_2 };
        return halfOf(field.band((-w * (i - 1)) / look.steps, (-w * i) / look.steps), n, mid.x * n.x + mid.y * n.y);
      };
      // strongest at the edge (or, set in, at the inside of the edge), fading across the bevel
      const t = look.steps === 1 ? 1 : look.inset ? i / look.steps : 1 - (i - 1) / look.steps;
      const top = side(-1), bottom = side(1);
      const light = look.inset ? bottom : top, dark = look.inset ? top : bottom;
      if (light.length) out.over.push({ region: light, colour: rgba('#ffffff', look.light * t * solid) });
      if (dark.length) out.over.push({ region: dark, colour: rgba('#000000', look.dark * t * solid) });
      outer = inner;
    }
  }
  return out;
}

/** Ready-made glows (PowerPoint's Glow Variations): sizes in points and how see-through. */
export const GLOW_SIZES = [5, 8, 11, 18];
// (PowerPoint writes its Glow Variations into its files as an a:glow whose colour carries
// <a:alpha val="40000"/>, 40% opaque, which its Format Shape pane shows as 60% Transparency; a:glow
// and a:alpha are ECMA-376 Part 1, 20.1.8.32 and 20.1.2.3.1)
export const GLOW_TRANSPARENCY = 0.6;
export const SOFT_EDGES = [1, 2.5, 5, 10, 25, 50];

/** Ready-made reflections (PowerPoint's Reflection Variations). */
export const REFLECTIONS: { name: string; size: number; opacity: number; dist: number }[] = [
  { name: 'Tight Reflection: Touching', size: 0.35, opacity: 0.5, dist: 0 },
  { name: 'Half Reflection: Touching', size: 0.55, opacity: 0.5, dist: 0 },
  { name: 'Full Reflection: Touching', size: 0.9, opacity: 0.5, dist: 0 },
  { name: 'Tight Reflection: 4 pt offset', size: 0.35, opacity: 0.5, dist: 4 },
  { name: 'Half Reflection: 4 pt offset', size: 0.55, opacity: 0.5, dist: 4 },
  { name: 'Full Reflection: 4 pt offset', size: 0.9, opacity: 0.5, dist: 4 },
];
