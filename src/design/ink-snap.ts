// The Highlighter's Snap to Text (Draw tab): what a stroke was drawn over, so its color goes on the
// text itself, as if the text had been selected and highlighted, or on the atoms and bonds of a
// structure. A stroke mostly over nothing stays a freehand line.

import type { Rect, Vec } from '../geom';
import type { Atom, Bond, Doc } from '../model';
import { ASCENT, DESCENT, offsetInLine, type LaidLine, type TextLayout } from '../text/layout';
import { lineNear, thinLine } from './ink';

/** More points than this along a stroke tell nothing more. */
const MOST_POINTS = 2000;

/** Points along a stroke, evenly apart, so each stands for the same length of it. */
export function alongStroke(pts: Vec[], step = 1): Vec[] {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (!(len > 0) || !Number.isFinite(len)) return pts.slice(0, 1);
  const n = Math.max(1, Math.min(MOST_POINTS, Math.ceil(len / step))), out = [pts[0]];
  let i = 1, before = 0;
  for (let k = 1; k <= n; k++) {
    const want = (len * k) / n;
    for (; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (before + d >= want) break;
      before += d;
    }
    const a = pts[i - 1], b = pts[i], d = Math.hypot(b.x - a.x, b.y - a.y), t = d ? Math.min(1, (want - before) / d) : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Text a stroke is over: each stretch from its first character up to its end (more than one only where it runs across columns), and how much of the stroke is on it (0 to 1). */
export interface InkText { spans: [number, number][]; share: number }

/** How far a line reaches above and below its baseline at `x`: a picture's or an equation's height there, only the text's own beside one. */
function reachAt(l: LaidLine, x: number): { ascent: number; descent: number } {
  const ascent = Math.min(l.ascent, ASCENT * l.size), descent = Math.min(l.descent, DESCENT * l.size);
  const tall = ascent < l.ascent || descent < l.descent;
  return tall && l.pieces.some((g) => g.obj !== undefined && x >= g.x && x <= g.x + g.w) ? l : { ascent, descent };
}

/** The line of a text each of a stroke's points is on (-1: none), measured as the layout is; the nearest one's middle, where the lines' heights overlap. */
function linesUnder(lay: TextLayout, stroke: Vec[], cell: boolean): (p: Vec) => number {
  let y1 = Infinity, y2 = -Infinity;
  for (const p of stroke) { y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); }
  const lines: { l: LaidLine; i: number }[] = [];
  lay.lines.forEach((l, i) => { if (l.end > l.start && l.width > 0 && l.y + l.descent + 4 >= y1 && l.y - l.ascent - 4 <= y2) lines.push({ l, i }); });
  return (p) => {
    let best = -1, far = Infinity;
    for (const { l, i } of lines) {
      const { ascent, descent } = reachAt(l, p.x), m = Math.min(4, (ascent + descent) / 4);
      if ((!cell && (p.x < l.x - m || p.x > l.x + l.width + m)) || p.y < l.y - ascent - m || p.y > l.y + descent + m) continue;
      const d = Math.abs(p.y - (l.y + (descent - ascent) / 2));
      if (d < far) { far = d; best = i; }
    }
    return best;
  };
}

/**
 * The text under a stroke whose points are measured as the layout's are; null where less than half
 * of it is on text. Along one line, that is the text from its left end to its right end, however
 * unsteady the hand; over several lines, all the text from where it began to where it ended, as a
 * selection dragged the same way. In a table's `cell`, beside the text counts as on it: a line along a
 * row crosses the empty parts of its cells.
 */
export function textUnder(lay: TextLayout, stroke: Vec[], cell = false): InkText | null {
  const lineAt = linesUnder(lay, stroke, cell);
  const by = new Map<number, { n: number; from: number; to: number }>(), seen: { i: number; x: number }[] = [];
  let y1 = Infinity, y2 = -Infinity;
  for (const p of stroke) {
    y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y);
    const i = lineAt(p);
    if (i < 0) continue;
    const had = by.get(i);
    if (had) { had.n++; had.from = Math.min(had.from, p.x); had.to = Math.max(had.to, p.x); } else by.set(i, { n: 1, from: p.x, to: p.x });
    seen.push({ i, x: p.x });
  }
  const on = seen.length;
  if (on * 2 < stroke.length || !on) return null;
  // lines that follow one another go together; one the stroke never came near parts them (the rest of the column, between two columns)
  const parts: number[][] = [];
  let last = -1;
  for (const i of [...by.keys()].sort((a, b) => a - b)) {
    const apart = last >= 0 && lay.lines.slice(last + 1, i).some((l) => l.end > l.start && l.width > 0 && (l.y - l.ascent > y2 || l.y + l.descent < y1));
    if (last < 0 || apart) parts.push([i]); else parts[parts.length - 1].push(i);
    last = i;
  }
  const spans: [number, number][] = [];
  for (const part of parts) {
    const main = part.reduce((a, b) => (by.get(b)!.n > by.get(a)!.n ? b : a)), L = by.get(main)!;
    const all = part.reduce((n, i) => n + by.get(i)!.n, 0);
    // (the lesser first: a line of Arabic or Hebrew begins at its right)
    const [a, b] = [offsetInLine(lay, main, L.from), offsetInLine(lay, main, L.to)];
    let start = Math.min(a, b), end = Math.max(a, b);
    if (L.n < all * 0.7) {
      const mine = seen.filter((q) => part.includes(q.i)), at = [mine[0], mine[mine.length - 1]].map((q) => offsetInLine(lay, q.i, q.x));
      start = Math.min(...at); end = Math.max(...at);
    }
    if (end > start) spans.push([start, end]);
  }
  return spans.length ? { spans, share: on / stroke.length } : null;
}

/** A text on the page: laid out, and a point of the page measured as its layout is. */
export interface InkPlace { lay: TextLayout; to: (p: Vec) => Vec; /** A table's cell (or its title or notes): beside its text counts as on it. */ cell?: boolean }

/** Whether a point is on a text's own lines, for `at` below: the stroke is that point's. */
export function onText(place: InkPlace, stroke: Vec[]): (p: Vec) => boolean {
  const lineAt = linesUnder(place.lay, stroke.map(place.to), !!place.cell);
  return (p) => lineAt(place.to(p)) >= 0;
}

/**
 * The texts under a stroke, each with what of it is; null where less than half of the stroke is along
 * any. `at` gives the text a point is on, the front one where they overlap, and the same one each time.
 */
export function textsUnder<C extends InkPlace>(stroke: Vec[], at: (p: Vec) => C | null): { place: C; t: InkText }[] | null {
  const by = new Map<C, { pts: Vec[]; x1: number; x2: number }>();
  let on = 0;
  for (const p of stroke) {
    const c = at(p);
    if (!c) continue;
    on++;
    const had = by.get(c);
    if (had) { had.pts.push(c.to(p)); had.x1 = Math.min(had.x1, p.x); had.x2 = Math.max(had.x2, p.x); } else by.set(c, { pts: [c.to(p)], x1: p.x, x2: p.x });
  }
  if (!on || on * 2 < stroke.length) return null;
  const main = [...by.values()].reduce((a, b) => (b.pts.length > a.pts.length ? b : a));
  const out: { place: C; t: InkText }[] = [];
  let along = 0;
  for (const [place, got] of by) {
    const t = textUnder(place.lay, got.pts, place.cell);
    if (!t) continue;
    along += t.share * got.pts.length;
    // (a text above or below, that an unsteady hand only brushed, is not one it was drawn along)
    const mid = (got.x1 + got.x2) / 2;
    if (!place.cell && got !== main && got.pts.length < on * 0.2 && mid > main.x1 && mid < main.x2) continue;
    out.push({ place, t });
  }
  return out.length && along * 2 >= stroke.length ? out : null;
}

const inRect = (b: Rect, p: Vec) => p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2;

/** How much of a bond's length (0 to 1) the part of a stroke by it goes along. */
function alongBond(stroke: Vec[], p: Vec, q: Vec, r: number): number {
  const dx = q.x - p.x, dy = q.y - p.y, L = dx * dx + dy * dy || 1;
  let from = 1, to = 0;
  for (const s of stroke) {
    const t = Math.max(0, Math.min(1, ((s.x - p.x) * dx + (s.y - p.y) * dy) / L));
    if (Math.hypot(p.x + dx * t - s.x, p.y + dy * t - s.y) > r) continue;
    from = Math.min(from, t);
    to = Math.max(to, t);
  }
  return to - from;
}

/** The lines a bond is drawn as, end to end: one, or a hapto bond's from the metal to each atom (renderer.ts bondOrSpokes). */
function drawnLines(doc: Doc, b: Bond, p: Atom, q: Atom): [Vec, Vec][] {
  const c = b.spokes ? (q.multi ? q : p.multi ? p : null) : null;
  if (!c) return [[p, q]];
  const metal = c === q ? p : q;
  return c.multi!.flatMap((id): [Vec, Vec][] => { const m = doc.atoms.get(id); return m ? [[metal, m]] : []; });
}

/**
 * The atoms and bonds a stroke is over (`ok` leaves out hidden, locked and covered ones): an atom it
 * passes over or whose label (`boxes`) it is on, and a bond it follows for more than half its length.
 * null where less than half of the stroke is by any of them.
 */
export function structureUnder(doc: Doc, stroke: Vec[], width: number, bondLength: number, ok: (atom: number) => boolean, boxes: (atom: Atom) => Rect[] = () => []): { atoms: number[]; bonds: number[] } | null {
  // (how near is by the line's own breadth, or a little more for a thin one)
  const near = Math.max(0, bondLength * 0.12 - width / 2), r = near + width / 2;
  // (its corners are enough for how near it comes, and some of its points for how much of it is by a structure: a long scribble over a large drawing is still quick)
  const path = thinLine(stroke, bondLength * 0.06), some = stroke.filter((_, i) => i % Math.ceil(stroke.length / 200) === 0);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of stroke) { x1 = Math.min(x1, p.x - r); y1 = Math.min(y1, p.y - r); x2 = Math.max(x2, p.x + r); y2 = Math.max(y2, p.y + r); }
  const over = (p: Vec) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2 && lineNear(path, width, p, near);
  const atoms: number[] = [], bonds: number[] = [], ends: [Vec, Vec][] = [], labels: Rect[] = [];
  for (const a of doc.atoms.values()) {
    // (a long label, such as OCH2CH2CH3, reaches far from its atom)
    if (a.x < x1 - 20 * bondLength || a.x > x2 + 20 * bondLength || a.y < y1 - 3 * bondLength || a.y > y2 + 3 * bondLength) continue;
    const on = a.label || a.z !== 6 ? boxes(a).filter((b) => some.some((p) => inRect(b, p))) : [];
    if ((!on.length && !over(a)) || !ok(a.id)) continue;
    atoms.push(a.id);
    ends.push([a, a]);
    labels.push(...on);
  }
  for (const b of doc.bonds.values()) {
    const a1 = doc.atoms.get(b.a1), a2 = doc.atoms.get(b.a2);
    if (!a1 || !a2) continue;
    // (a hapto bond drawn as a line to each atom is on the page where those lines are, not at the ring's middle)
    const on = drawnLines(doc, b, a1, a2).filter(([p, q]) => {
      if (Math.max(p.x, q.x) < x1 || Math.min(p.x, q.x) > x2 || Math.max(p.y, q.y) < y1 || Math.min(p.y, q.y) > y2) return false;
      let n = 0;
      for (let k = 1; k < 10; k++) if (over({ x: p.x + ((q.x - p.x) * k) / 10, y: p.y + ((q.y - p.y) * k) / 10 })) n++;
      // (along it, not only across it)
      return n > 5 && alongBond(stroke, p, q, r) > 0.5;
    });
    if (on.length && ok(b.a1) && ok(b.a2)) { bonds.push(b.id); ends.push(...on); }
  }
  if (!ends.length) return null;
  const by = some.filter((p) => ends.some((e) => lineNear(e, width, p, near)) || labels.some((b) => inRect(b, p))).length;
  return by * 2 >= some.length ? { atoms, bonds } : null;
}
