// The Highlighter's Snap to Text (Draw tab): what a stroke was drawn over, so its color goes on the
// text itself, as if the text had been selected and highlighted, or on the atoms and bonds of a
// structure. A stroke mostly over nothing stays a freehand line.

import type { Vec } from '../geom';
import type { Doc } from '../model';
import { offsetInLine, type LaidLine, type TextLayout } from '../text/layout';
import { lineNear } from './ink';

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

/** Text a stroke is over: from `start` up to `end`, and how much of the stroke is on it (0 to 1). */
export interface InkText { start: number; end: number; share: number }

/**
 * The text under a stroke whose points are measured as the layout's are; null where less than half
 * of it is on text. Along one line, that is the text from its left end to its right end, however
 * unsteady the hand; over several lines, all the text from where it began to where it ended, as a
 * selection dragged the same way. In a table's `cell`, beside the text counts as on it: a line along a
 * row crosses the empty parts of its cells.
 */
export function textUnder(lay: TextLayout, stroke: Vec[], cell = false): InkText | null {
  let y1 = Infinity, y2 = -Infinity;
  for (const p of stroke) { y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y); }
  const lines: { l: LaidLine; i: number; n: number; from: number; to: number }[] = [];
  lay.lines.forEach((l, i) => { if (l.end > l.start && l.width > 0 && l.y + l.descent + 4 >= y1 && l.y - l.ascent - 4 <= y2) lines.push({ l, i, n: 0, from: Infinity, to: -Infinity }); });
  if (!lines.length) return null;
  let on = 0;
  const seen: { at: number; x: number }[] = [];
  for (const p of stroke) {
    // (the nearest line's middle, where the lines' heights overlap)
    let best = -1, far = Infinity;
    lines.forEach(({ l }, k) => {
      const m = Math.min(4, (l.ascent + l.descent) / 4);
      if ((!cell && (p.x < l.x - m || p.x > l.x + l.width + m)) || p.y < l.y - l.ascent - m || p.y > l.y + l.descent + m) return;
      const d = Math.abs(p.y - (l.y + (l.descent - l.ascent) / 2));
      if (d < far) { far = d; best = k; }
    });
    if (best < 0) continue;
    const L = lines[best];
    on++; L.n++; L.from = Math.min(L.from, p.x); L.to = Math.max(L.to, p.x);
    seen.push({ at: best, x: p.x });
  }
  if (on * 2 < stroke.length || !on) return null;
  const main = lines.reduce((a, b) => (b.n > a.n ? b : a));
  let start: number, end: number;
  if (main.n >= on * 0.7) { start = offsetInLine(lay, main.i, main.from); end = offsetInLine(lay, main.i, main.to); }
  else {
    const place = (s: { at: number; x: number }) => offsetInLine(lay, lines[s.at].i, s.x);
    const a = place(seen[0]), b = place(seen[seen.length - 1]);
    start = Math.min(a, b); end = Math.max(a, b);
  }
  return end > start ? { start, end, share: on / stroke.length } : null;
}

/** A cell of a table (or its title or notes): its text, and where that is laid out from. */
export interface InkCell { lay: TextLayout; x: number; y: number }
/** The text of a table's cells under a stroke; null where less than half of it is along any. `at` gives the cell a point is in, the same one each time. */
export function cellsUnder<C extends InkCell>(stroke: Vec[], at: (p: Vec) => C | null): { cell: C; t: InkText }[] | null {
  const by = new Map<C, Vec[]>();
  for (const p of stroke) {
    const c = at(p);
    if (!c) continue;
    const q = { x: p.x - c.x, y: p.y - c.y }, had = by.get(c);
    if (had) had.push(q); else by.set(c, [q]);
  }
  let on = 0;
  const out: { cell: C; t: InkText }[] = [];
  for (const [cell, pts] of by) { const t = textUnder(cell.lay, pts, true); if (t) { out.push({ cell, t }); on += t.share * pts.length; } }
  return out.length && on * 2 >= stroke.length ? out : null;
}

/**
 * The atoms and bonds a stroke is over (`ok` leaves out hidden and locked ones): an atom it passes
 * over, and a bond it follows for more than half its length. null where less than half of the
 * stroke is by any of them.
 */
export function structureUnder(doc: Doc, stroke: Vec[], width: number, bondLength: number, ok: (atom: number) => boolean): { atoms: number[]; bonds: number[] } | null {
  const near = bondLength * 0.12, r = near + width / 2;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of stroke) { x1 = Math.min(x1, p.x - r); y1 = Math.min(y1, p.y - r); x2 = Math.max(x2, p.x + r); y2 = Math.max(y2, p.y + r); }
  const over = (p: Vec) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2 && lineNear(stroke, width, p, near);
  const atoms: number[] = [], bonds: number[] = [], ends: [Vec, Vec][] = [];
  for (const a of doc.atoms.values()) if (over(a) && ok(a.id)) { atoms.push(a.id); ends.push([a, a]); }
  for (const b of doc.bonds.values()) {
    const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    if (!p || !q || Math.max(p.x, q.x) < x1 || Math.min(p.x, q.x) > x2 || Math.max(p.y, q.y) < y1 || Math.min(p.y, q.y) > y2) continue;
    let n = 0;
    for (let k = 1; k < 10; k++) if (over({ x: p.x + ((q.x - p.x) * k) / 10, y: p.y + ((q.y - p.y) * k) / 10 })) n++;
    if (n > 5 && ok(b.a1) && ok(b.a2)) { bonds.push(b.id); ends.push([p, q]); }
  }
  if (!ends.length) return null;
  const by = stroke.filter((p) => ends.some((e) => lineNear(e, width, p, near))).length;
  return by * 2 >= stroke.length ? { atoms, bonds } : null;
}
