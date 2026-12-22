/**
 * The outline of one of Word's shapes (wps:wsp) that the shape library has no shape for: a line or
 * connector (prstGeom line, straightConnector1, bentConnector2 to 5, curvedConnector2 to 5) or a
 * shape of its own geometry (custGeom), as Bézier paths in points. A diagram changed in Word, or
 * one of Word's own, is read with these as arrows and freeforms instead of leaving them out.
 */
import type { Vec } from '../geom';
import { kid, kids, MAX_COORD } from './ooxml';

/** One path: its Bézier points (the start, then two handles and a point for each segment), whether it is closed, whether it may be filled, and which a:path it is part of (its place among them). */
export interface WordPath { pts: Vec[]; closed: boolean; filled: boolean; of?: number }

/** A shape's paths; `cut`: it had more paths or points than are read, so a path was thinned (less detail) or the first ones are kept and the rest left out; `thinnedOnly`: thinned, with nothing left out. */
export type WordPaths = WordPath[] & { cut?: boolean; thinnedOnly?: boolean };

/** The paths as the figures they are: the closed ones of one a:path are filled together (a ring's outer edge and its hole), so they are one figure; any other path is one of its own. */
export function wordOutlines(paths: WordPaths): (WordPath & { all: Vec[][] })[] {
  const out: (WordPath & { all: Vec[][] })[] = [];
  const together = new Map<number, Vec[][]>();
  for (const p of paths) {
    const key = p.closed && p.filled ? p.of : undefined;
    const had = key === undefined ? undefined : together.get(key);
    if (had) { had.push(p.pts); continue; }
    const all = [p.pts];
    if (key !== undefined) together.set(key, all);
    out.push({ ...p, all });
  }
  return out;
}

/** The lines and connectors Word draws with no fill (ECMA-376 Part 1, 20.1.10.56 ST_ShapeType). */
export const WORD_LINE_PRST = /^(?:line|lineInv|straightConnector1|bentConnector[2-5]|curvedConnector[2-5])$/;

/** A straight segment as a Bézier one (its handles a third of the way along). */
function lineTo(pts: Vec[], to: Vec): void {
  const a = pts[pts.length - 1];
  pts.push({ x: a.x + (to.x - a.x) / 3, y: a.y + (to.y - a.y) / 3 }, { x: a.x + (2 * (to.x - a.x)) / 3, y: a.y + (2 * (to.y - a.y)) / 3 }, to);
}

/** A preset's adjust value (a:avLst's a:gd "val n", in 100000ths), or its default. */
function adjust(geom: Element | null, name: string, dflt: number): number {
  const gd = kids(kid(geom, 'avLst'), 'gd').find((g) => g.getAttribute('name') === name);
  const m = /^val\s+([+-]?\d+)$/.exec(gd?.getAttribute('fmla')?.trim() ?? '');
  // (a number too big to be one, in a damaged or hostile file, is the default; a bend far off its box (Word writes
  // them for a thin one) is kept, and a shape whose points land too far off is not read, in wordShapePaths)
  const v = m ? Number(m[1]) / 100000 : dflt;
  return Number.isFinite(v) ? v : dflt;
}

/**
 * A line or connector preset in its box `w` × `h` (before it is flipped or turned), as the preset
 * shape definitions of ECMA-376 Part 1 (presetShapeDefinitions.xml) draw them: bentConnector3's
 * corner at adj1 of the width, curvedConnector3's two curves meeting at adj1 of the width halfway
 * down. bentConnector4 and 5 turn at adj1, adj2 (and adj3); curvedConnector4 and 5 are drawn as
 * curvedConnector3, between the same ends (the box's opposite corners).
 */
function presetPath(geom: Element, prst: string, w: number, h: number): WordPath | null {
  const pts: Vec[] = [];
  const at = (x: number, y: number) => ({ x, y });
  const line = (...to: Vec[]) => { for (const p of to) lineTo(pts, p); };
  const a1 = adjust(geom, 'adj1', 0.5), a2 = adjust(geom, 'adj2', 0.5), a3 = adjust(geom, 'adj3', 0.5);
  switch (prst) {
    case 'line': case 'straightConnector1': pts.push(at(0, 0)); line(at(w, h)); break;
    case 'lineInv': pts.push(at(0, h)); line(at(w, 0)); break;
    case 'bentConnector2': pts.push(at(0, 0)); line(at(w, 0), at(w, h)); break;
    case 'bentConnector3': pts.push(at(0, 0)); line(at(w * a1, 0), at(w * a1, h), at(w, h)); break;
    case 'bentConnector4': pts.push(at(0, 0)); line(at(w * a1, 0), at(w * a1, h * a2), at(w, h * a2), at(w, h)); break;
    case 'bentConnector5': pts.push(at(0, 0)); line(at(w * a1, 0), at(w * a1, h * a2), at(w * a3, h * a2), at(w * a3, h), at(w, h)); break;
    case 'curvedConnector2': pts.push(at(0, 0), at(w / 2, 0), at(w, h / 2), at(w, h)); break;
    case 'curvedConnector3': case 'curvedConnector4': case 'curvedConnector5': {
      // (4 and 5 bend through more adjust values: drawn here as 3, between the same ends)
      const x2 = w * a1;
      pts.push(at(0, 0), at(x2 / 2, 0), at(x2, h / 4), at(x2, h / 2), at(x2, (3 * h) / 4), at((w + x2) / 2, h), at(w, h));
      break;
    }
    default: return null;
  }
  return { pts, closed: false, filled: false };
}

/** A number of a custom geometry's point (a guide's name, not worked out here, is null). */
function num(v: string | null): number | null {
  if (v === null || !/^[+-]?\d+(\.\d+)?$/.test(v.trim())) return null;
  // (a number too big to be a number, hundreds of digits in a damaged or hostile file, is not read either)
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= MAX_COORD ? n : null;
}

/** The most Bézier points one shape's paths are read to, so a hostile file can't fill memory: a path past it is thinned while there is room, and once there is little, the paths that fit are kept and the rest left out (`cut` either way). */
export const MAX_PATH_POINTS = 100000;

/** The most paths one shape is read to (each becomes a figure of its own): past it the first ones are kept. */
export const MAX_PATHS = 5000;

/** The farthest from its box, in points, a shape's point may be: past it the shape is not read. */
const MAX_REACH = 1e6;

/**
 * A custom geometry's paths (a:custGeom's a:pathLst, ECMA-376 Part 1, 20.1.9.15) in its box
 * `w` × `h` points; `emu` is the box in the shape's own units, which a path without its own w and
 * h is drawn in. Null when a point is given by a guide (a formula, not worked out here) or a path
 * has nothing to draw.
 */
function customPaths(geom: Element, w: number, h: number, emu: { w: number; h: number }): WordPaths | null {
  const out: WordPaths = [];
  // (set once a path or point past the limits is met: what was read before it is kept, with the rest left out)
  let cutOff = false;
  // (set once a path past the limit is thinned: its whole outline kept with less detail, said as a cut is)
  let thinned = false;
  // (the points of the paths done, for MAX_PATH_POINTS)
  let total = 0;
  for (const [of, path] of kids(kid(geom, 'pathLst'), 'path').entries()) {
    // (a size given that can't be read, too big to be a number, or less than none: the shape isn't read (none is the shape's own size, as the default), rather than drawn at the wrong scale)
    const wIn = path.getAttribute('w'), hIn = path.getAttribute('h');
    if ((wIn !== null && !((num(wIn) ?? -1) >= 0)) || (hIn !== null && !((num(hIn) ?? -1) >= 0))) return null;
    const pw = num(wIn) || emu.w, ph = num(hIn) || emu.h;
    const sx = pw > 0 ? w / pw : 0, sy = ph > 0 ? h / ph : 0;
    const filled = path.getAttribute('fill') !== 'none';
    let cur: WordPath | null = null;
    // (a path thinned as it is read: only each `stride`th segment's end is kept, joined by a straight edge, so its points stay evenly spread
    // however long it is; `seen`, the segments read since the last end kept; `held`, the end of the last one read and not kept, kept at its end)
    let stride = 1, seen = 0;
    let held: Vec | null = null;
    const keepHeld = () => { if (cur && held) lineTo(cur.pts, held); held = null; };
    const steps = kids(path);
    let at = 0;
    // (whether the sub-path being read goes on to a close step before the next one begins)
    const closesLater = (): boolean => {
      for (let i = at; i < steps.length; i++) { if (steps[i].localName === 'close') return true; if (i > at && steps[i].localName === 'moveTo') return false; }
      return false;
    };
    const pt = (el: Element | undefined): Vec | null => {
      const x = num(el?.getAttribute('x') ?? null), y = num(el?.getAttribute('y') ?? null);
      return x === null || y === null ? null : { x: x * sx, y: y * sy };
    };
    // (a path past the limit is cut at the end of the last whole segment that fits, closed if it was to be closed, rather than left out)
    const done = (mid = false) => {
      keepHeld();
      stride = 1; seen = 0;
      if (cur && cur.pts.length >= 4) {
        if (out.length >= MAX_PATHS) cutOff = true;
        else {
          const room = MAX_PATH_POINTS - total;
          if (cur.pts.length > room) {
            cutOff = true;
            // (a start and three points to each segment)
            cur.pts.length = room >= 4 ? 1 + 3 * Math.floor((room - 1) / 3) : 0;
            // (one that was to be closed stays closed, the end of what is kept joined to its start by a straight edge, so a fill-only shape still shows; the cut can come before its close step is read)
            cur.closed = cur.closed || (mid && closesLater());
          }
          if (cur.pts.length >= 4) { out.push(cur); total += cur.pts.length; }
        }
      }
      cur = null;
    };
    for (const [i, step] of steps.entries()) {
      at = i;
      if (cutOff) break;
      const ps = kids(step, 'pt').map(pt);
      if (ps.some((p) => !p)) return null;
      const p = ps as Vec[];
      const n = step.localName;
      if (n === 'moveTo' && p[0]) { done(); cur = { pts: [p[0]], closed: false, filled, of }; continue; }
      if (!cur) continue;
      const c: WordPath = cur;
      // (the end of a segment read and not kept goes in before the path is closed: a close joins the outline's true last point to its start)
      if (n === 'close') keepHeld();
      // (where the path is: a thinned path's last end read and not kept, if any, not the last end kept)
      const last = held ?? c.pts[c.pts.length - 1];
      const before = c.pts.length;
      if (n === 'lnTo' && p[0]) lineTo(c.pts, p[0]);
      else if (n === 'cubicBezTo' && p.length === 3) c.pts.push(p[0], p[1], p[2]);
      else if (n === 'quadBezTo' && p.length === 2) {
        // (a quadratic curve as the cubic one it is: its handle two thirds of the way from each end)
        c.pts.push({ x: last.x + (2 * (p[0].x - last.x)) / 3, y: last.y + (2 * (p[0].y - last.y)) / 3 }, { x: p[1].x + (2 * (p[0].x - p[1].x)) / 3, y: p[1].y + (2 * (p[0].y - p[1].y)) / 3 }, p[1]);
      } else if (n === 'arcTo') {
        // an arc of an ellipse wR × hR from where the path is, its angles in 60000ths of a degree (20.1.9.3)
        const wr = num(step.getAttribute('wR')), hr = num(step.getAttribute('hR')), st = num(step.getAttribute('stAng')), sw = num(step.getAttribute('swAng'));
        if (wr === null || hr === null || st === null || sw === null) return null;
        const rx = wr * sx, ry = hr * sy;
        // (a sweep of more than a whole turn draws the same ellipse: one turn and what is left over, so the
        // parts below stay few and the arc still ends where the file has it)
        const turns = Math.abs(sw) > 21600000 ? Math.sign(sw) * (21600000 + (Math.abs(sw) % 21600000)) : sw;
        const v0 = (st / 60000) * (Math.PI / 180), v1 = v0 + (turns / 60000) * (Math.PI / 180);
        // the angles are visual ones, as the preset definitions use them (ECMA-376 Part 1, presetShapeDefinitions.xml, arc:
        // dx = wd2 * cos(cat2(wd2, ht1, wt1)), the point at the angle's own direction), so on an ellipse of unequal radii
        // each is turned into the angle that point has on the ellipse (tan t = rx/ry * tan v), keeping whole turns
        // (the radii of the path's own space: the stretch to the shape's size keeps the parametric angle)
        const par = (a: number): number => {
          if (!(wr > 0 && hr > 0)) return a;
          const t = Math.atan2(wr * Math.sin(a), hr * Math.cos(a));
          return t + 2 * Math.PI * Math.round((a - t) / (2 * Math.PI));
        };
        const a0 = par(v0), da = par(v1) - a0;
        const cx = last.x - rx * Math.cos(a0), cy = last.y - ry * Math.sin(a0);
        const parts = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2)));
        const d = da / parts, k = (4 / 3) * Math.tan(d / 4);
        // budget: the sweep is two turns at most (turns, above), so a few quarter turns
        for (let i = 0; i < parts; i++) {
          const t0 = a0 + i * d, t1 = t0 + d;
          c.pts.push(
            { x: cx + rx * (Math.cos(t0) - k * Math.sin(t0)), y: cy + ry * (Math.sin(t0) + k * Math.cos(t0)) },
            { x: cx + rx * (Math.cos(t1) + k * Math.sin(t1)), y: cy + ry * (Math.sin(t1) - k * Math.cos(t1)) },
            { x: cx + rx * Math.cos(t1), y: cy + ry * Math.sin(t1) },
          );
        }
      } else if (n === 'close') {
        const first = c.pts[0], end = c.pts[c.pts.length - 1];
        if (Math.hypot(first.x - end.x, first.y - end.y) > 1e-6) lineTo(c.pts, { ...first });
        c.closed = true;
        done();
        continue;
      }
      // (a path being thinned: of the segments just read, only each stride-th's end is kept, the others' ends held till then)
      if (stride > 1 && c.pts.length > before) {
        const added = c.pts.splice(before);
        for (let k = 2; k < added.length; k += 3) {
          if (++seen >= stride) { lineTo(c.pts, added[k]); seen = 0; held = null; } else held = added[k];
        }
      }
      // (a path that is itself past the limit: thinned, each other segment's end kept and joined by straight edges, and what is read of it
      // after kept as sparsely, so its whole outline, and a fill's true shape, are kept with less detail, said as a cut is; thinned as often
      // as it takes to fit the room left, with room kept for the held end and a close's edge, so it is never cut short at its end. With no
      // room for two segments, it is left out and no more is read: a path of one segment is no outline, and a closed one would be a chord)
      const room = MAX_PATH_POINTS - total - 6;
      if (c.pts.length > room) {
        if (room < 7) { cur = null; held = null; cutOff = true; continue; }
        while (c.pts.length > room) { thin(c.pts); stride *= 2; }
        seen = 0;
        thinned = true;
      }
    }
    done();
    if (cutOff) break;
  }
  if (cutOff || thinned) out.cut = true;
  if (thinned && !cutOff) out.thinnedOnly = true;
  // (nothing left after a cut is no shape to draw, and said so by the caller, rather than not read)
  return out.length || cutOff ? out : null;
}

/**
 * A path's points (a start, then three to each segment) with every other segment's end kept, the last always, each joined to the one
 * before by a straight edge: about half as many points, the outline's whole run kept. In place.
 */
function thin(pts: Vec[]): void {
  const segs = Math.floor((pts.length - 1) / 3);
  const ends: Vec[] = [];
  for (let j = 1; j < segs; j += 2) ends.push(pts[3 * j + 3]);
  if (segs > 0 && segs % 2 === 1) ends.push(pts[3 * segs]);
  const start = pts[0];
  pts.length = 1;
  pts[0] = start;
  for (const e of ends) lineTo(pts, e);
}

/**
 * The paths of a Word shape's outline (its spPr) `w` × `h` points big, flipped and turned as its
 * a:xfrm says (about its middle, ECMA-376 Part 1, 20.1.7.6): a line's or connector's, or a custom
 * geometry's. Null for any other shape, or one not read here. `group`: the turn and flips of the
 * Word group it is in, done after its own, about its middle (where the group puts it is the caller's).
 */
export function wordShapePaths(spPr: Element | null, w: number, h: number, emu: { w: number; h: number }, group?: { rot?: number; flipH?: boolean; flipV?: boolean }): WordPaths | null {
  const prst = kid(spPr, 'prstGeom');
  const cust = kid(spPr, 'custGeom');
  let paths: WordPaths | null = null;
  if (prst && WORD_LINE_PRST.test(prst.getAttribute('prst') ?? '')) {
    const one = presetPath(prst, prst.getAttribute('prst')!, w, h);
    paths = one ? [one] : null;
  } else if (cust) paths = customPaths(cust, w, h, emu);
  if (!paths) return null;
  const xf = kid(spPr, 'xfrm');
  const flipH = xf?.getAttribute('flipH') === '1' || xf?.getAttribute('flipH') === 'true';
  const flipV = xf?.getAttribute('flipV') === '1' || xf?.getAttribute('flipV') === 'true';
  const rotIn = Number(xf?.getAttribute('rot'));
  const rot = ((Number.isFinite(rotIn) ? rotIn % 21600000 : 0) / 60000) * (Math.PI / 180);
  const cx = w / 2, cy = h / 2, cos = Math.cos(rot), sin = Math.sin(rot);
  const place = (p: Vec): Vec => {
    const x = (flipH ? w - p.x : p.x) - cx, y = (flipV ? h - p.y : p.y) - cy;
    return { x: cx + x * cos - y * sin, y: cy + x * sin + y * cos };
  };
  // (the group's turn about the shape's own middle: with the middle moved where the group turns it, the same as turning the group)
  const ga = ((group?.rot ?? 0) * Math.PI) / 180, gcos = Math.cos(ga), gsin = Math.sin(ga);
  const inGroup = (p: Vec): Vec => {
    const x = (group?.flipH ? -1 : 1) * (p.x - cx), y = (group?.flipV ? -1 : 1) * (p.y - cy);
    return { x: cx + x * gcos - y * gsin, y: cy + x * gsin + y * gcos };
  };
  const all = group && (group.rot || group.flipH || group.flipV) ? (p: Vec) => inGroup(place(p)) : place;
  const out: WordPaths = paths.map((p) => ({ ...p, pts: p.pts.map(all) }));
  if (paths.cut) out.cut = true;
  if (paths.thinnedOnly) out.thinnedOnly = true;
  // (points far off the shape, from a path whose own size is tiny or whose numbers are huge, leave it unread)
  const reach = MAX_REACH + Math.abs(w) + Math.abs(h);
  return out.every((p) => p.pts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y) && Math.abs(q.x) <= reach && Math.abs(q.y) <= reach)) ? out : null;
}
