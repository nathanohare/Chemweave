// Make Editable on a picture of a scheme: the rest of it made editable too, once the structures
// are read and rubbed out (leftover.ts). Arrows are found from their shape (a long thin stroke
// with a head at one end or both, or two half-headed ones side by side for an equilibrium);
// the text (reagents, conditions, compound numbers) is read by the text reader (text-reader.ts)
// and made captions, with formulas' digits as subscripts and bold kept. What is left after that
// stays as picture.

import { elementNumber } from '../chem/elements';
import type { Pixels } from './picture';
import { pushAll } from '../io/min-max';

/** How dark pixel `i` is, 0 (paper) to 1 (ink). */
function dark(p: Pixels, i: number): number {
  const d = p.data, a = d[i * 4 + 3] / 255;
  return a * (1 - (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255);
}

const INK = 0.2;

/** A mark on the picture: its pixels (indices) and box. */
export interface Mark { pixels: number[]; x1: number; y1: number; x2: number; y2: number }

/** The marks of ink in a picture (joined 8 ways). */
export function marksOf(p: Pixels, min = 1): Mark[] {
  const W = p.width, H = p.height, n = W * H;
  const seen = new Uint8Array(n);
  const out: Mark[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || dark(p, s) <= INK) continue;
    const m: Mark = { pixels: [], x1: W, y1: H, x2: -1, y2: -1 };
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      m.pixels.push(k);
      const x = k % W, y = (k - x) / W;
      if (x < m.x1) m.x1 = x;
      if (x > m.x2) m.x2 = x;
      if (y < m.y1) m.y1 = y;
      if (y > m.y2) m.y2 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!seen[j] && dark(p, j) > INK) { seen[j] = 1; stack.push(j); }
      }
    }
    if (m.pixels.length >= min) out.push(m);
  }
  return out;
}

/**
 * What color the picture is just round a mark: white, or the pale color of the panel it is drawn
 * on (a gray card on a white page).
 */
export function paperRound(p: Pixels, m: Pick<Mark, 'pixels'>, /** Whether a pixel is ink: not a gray card's own. */ inked: (k: number) => boolean = (k) => dark(p, k) > INK): [number, number, number, number] {
  const W = p.width, H = p.height, sum = [0, 0, 0];
  let near = 0, pale = 0;
  for (const k of m.pixels) {
    const x = k % W, y = (k - x) / W;
    for (const [nx, ny] of [[x - 3, y], [x + 3, y], [x, y - 3], [x, y + 3]]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx, d = dark(p, j);
      if (inked(j)) continue;
      near++;
      if (d <= 0.04) continue;
      pale++;
      const a = p.data[j * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) sum[c] += p.data[j * 4 + c] * a + 255 * (1 - a);
    }
  }
  return pale > 0.8 * near ? [sum[0] / pale, sum[1] / pale, sum[2] / pale, 255] : [255, 255, 255, 255];
}

/** The picture with these marks made paper (and the soft edges round them). */
export function rubOut(p: Pixels, marks: Mark[]): Pixels {
  const out = new Uint8ClampedArray(p.data);
  const W = p.width, H = p.height;
  for (const m of marks) {
    const paper = paperRound(p, m);
    for (const k of m.pixels) {
      const x = k % W, y = (k - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H) out.set(paper, (ny * W + nx) * 4);
      }
    }
  }
  return { width: W, height: H, data: out };
}

/** An arrow found in the picture, in its pixels. */
export interface FoundArrow {
  tail: { x: number; y: number };
  head: { x: number; y: number };
  headStyle: 'none' | 'full' | 'halfLeft' | 'halfRight';
  tailStyle: 'none' | 'full' | 'halfLeft' | 'halfRight';
  headType: 'solid' | 'angle';
  /** The head's length and half its width, and the shaft's width. */
  headLength: number;
  headWidth: number;
  lineWidth: number;
  equilibrium: boolean;
  marks: Mark[];
}

interface Shape { m: Mark; cx: number; cy: number; d: { x: number; y: number }; n: { x: number; y: number }; t0: number; t1: number; w: number; span: number; mid: number }

/** A mark's long axis and how thick it is along it; null when it isn't a long straight stroke. */
function stroke(p: Pixels, m: Mark, least: number): Shape | null {
  const W = p.width, N = m.pixels.length;
  if (Math.max(m.x2 - m.x1, m.y2 - m.y1) + 1 < least) return null;
  let sx = 0, sy = 0;
  for (const k of m.pixels) { sx += k % W; sy += Math.floor(k / W); }
  const cx = sx / N, cy = sy / N;
  let xx = 0, yy = 0, xy = 0;
  for (const k of m.pixels) { const x = (k % W) - cx, y = Math.floor(k / W) - cy; xx += x * x; yy += y * y; xy += x * y; }
  const ang = 0.5 * Math.atan2(2 * xy, xx - yy);
  const d = { x: Math.cos(ang), y: Math.sin(ang) }, n = { x: -d.y, y: d.x };
  let t0 = Infinity, t1 = -Infinity;
  const ts = new Float64Array(N), ss = new Float64Array(N), ks = new Float64Array(N);
  m.pixels.forEach((k, i) => {
    const x = (k % W) - cx, y = Math.floor(k / W) - cy;
    ts[i] = x * d.x + y * d.y; ss[i] = x * n.x + y * n.y; ks[i] = dark(p, k);
    if (ts[i] < t0) t0 = ts[i];
    if (ts[i] > t1) t1 = ts[i];
  });
  const L = t1 - t0 + 1;
  if (L < least) return null;
  // across it, in bins along it: how far the ink spreads, how much ink (the line's width), and its middle
  const B = Math.max(8, Math.min(60, Math.round(L / 3)));
  const lo = new Float64Array(B).fill(Infinity), hi = new Float64Array(B).fill(-Infinity), ink = new Float64Array(B), at = new Float64Array(B);
  for (let i = 0; i < N; i++) {
    const b = Math.min(B - 1, Math.floor(((ts[i] - t0) / L) * B));
    if (ss[i] < lo[b]) lo[b] = ss[i];
    if (ss[i] > hi[b]) hi[b] = ss[i];
    ink[b] += ks[i];
    at[b] += ks[i] * ss[i];
  }
  const step = L / B;
  const bins: { span: number; width: number; mid: number }[] = [];
  for (let b = 0; b < B; b++) if (hi[b] >= lo[b] && ink[b] > 0) bins.push({ span: hi[b] - lo[b] + 1, width: ink[b] / step, mid: at[b] / ink[b] });
  const med = (v: number[]) => { const q = [...v].sort((x, y) => x - y); return q[Math.floor(q.length / 2)]; };
  const span = med(bins.map((x) => x.span)), w = med(bins.map((x) => x.width)), mid = med(bins.map((x) => x.mid));
  // mostly thin, straight, and much longer than it is thick
  const thin = bins.filter((x) => x.span <= 2 * span + 1).length;
  if (thin < bins.length * 0.6 || L < 8 * span) return null;
  const straight = bins.filter((x) => x.span > 2 * span + 1 || Math.abs(x.mid - mid) <= span / 2 + 1).length;
  if (straight < bins.length * 0.9) return null;
  return { m, cx, cy, d, n, t0, t1, w, span, mid };
}

/** The head at one end of a stroke (`end` +1 the far end, -1 the near): how far its barbs reach each side, how long it is, and how filled. */
function headAt(p: Pixels, s: Shape, end: 1 | -1): { left: number; right: number; length: number; back: number; fill: number } | null {
  const W = p.width, L = s.t1 - s.t0 + 1;
  const tipT = end > 0 ? s.t1 : s.t0;
  const edge = s.span / 2 + 0.75;
  const reach = Math.min(L * 0.45, 40 * s.span + 20);
  let left = 0, right = 0, length = 0, count = 0;
  for (const k of s.m.pixels) {
    if (dark(p, k) < 0.4) continue;
    const x = (k % W) - s.cx, y = Math.floor(k / W) - s.cy;
    const t = x * s.d.x + y * s.d.y, off = x * s.n.x + y * s.n.y - s.mid;
    const back = (tipT - t) * end;
    if (back < 0 || back > reach) continue;
    // a barb: past the line's edge
    if (Math.abs(off) > edge) {
      if (off < 0) left = Math.max(left, -off); else right = Math.max(right, off);
      length = Math.max(length, back);
      count++;
    }
  }
  const big = s.span / 2 + 1.2;
  if ((left < big && right < big) || count < 3) return null;
  const hw = Math.max(left, right);
  // both sides when each reaches over half as far as the other
  const both = Math.min(left, right) >= 0.5 * hw;
  // how filled: points inside the head's triangle, between the line and a barb, are ink in a solid head and paper in an open one
  let inside = 0, tried = 0;
  for (const f of [0.5, 0.65, 0.8]) {
    const back = length * f, reachSide = hw * f;
    for (const side of [-1, 1]) {
      if ((side < 0 ? left : right) < big) continue;
      const off = side * Math.max(s.span / 2 + 1, reachSide * 0.5);
      if (Math.abs(off) >= reachSide - 0.5) continue;
      const t = tipT - back * end;
      const x = s.cx + s.d.x * t + s.n.x * (s.mid + off), y = s.cy + s.d.y * t + s.n.y * (s.mid + off);
      const xi = Math.round(x), yi = Math.round(y);
      tried++;
      if (xi >= 0 && yi >= 0 && xi < W && yi < p.height && dark(p, yi * W + xi) > 0.4) inside++;
    }
  }
  const fill = tried ? inside / tried : 1;
  return { left: both || left >= right ? left : 0, right: both || right > left ? right : 0, length: Math.max(length, hw), back: length, fill };
}

/**
 * The straight arrows in a picture (the structures already rubbed out): `least` is the shortest
 * an arrow can be (pixels). Curved, dashed and other arrows aren't found, and stay as picture.
 */
export function findArrows(p: Pixels, least: number): FoundArrow[] {
  const found: FoundArrow[] = [];
  for (const m of marksOf(p, Math.max(8, least))) {
    const s = stroke(p, m, least);
    if (!s) continue;
    const a = headAt(p, s, 1), b = headAt(p, s, -1);
    // a bracket's end: a short bar straight across (an arrowhead's barbs sweep back along the line)
    const serif = (h: typeof a) => !!h && h.back < 0.6 * Math.max(h.left, h.right) && !(h.left && h.right && Math.min(h.left, h.right) >= 0.5 * Math.max(h.left, h.right));
    if (serif(a) || serif(b)) continue;
    const end = (t: number) => ({ x: s.cx + s.d.x * t + s.n.x * s.mid, y: s.cy + s.d.y * t + s.n.y * s.mid });
    // the head is at the far end (+1) unless only the near end has one
    const flip = !a && !!b;
    const head = flip ? b : a, tail = flip ? null : b;
    // a barb on the left of the way it points (the picture's y goes down: left is -n going +d)
    const style = (h: NonNullable<typeof a>, dir: 1 | -1) => (h.left && h.right ? 'full' : (h.left ? 1 : -1) * dir > 0 ? 'halfLeft' : 'halfRight') as FoundArrow['headStyle'];
    const dir: 1 | -1 = flip ? -1 : 1;
    found.push({
      tail: end(flip ? s.t1 : s.t0), head: end(flip ? s.t0 : s.t1),
      headStyle: head ? style(head, dir) : 'none',
      tailStyle: tail ? style(tail, (-dir) as 1 | -1) : 'none',
      headType: head && head.fill < 0.6 ? 'angle' : 'solid',
      headLength: head ? head.length : 0,
      headWidth: head ? Math.max(head.left, head.right) : 0,
      lineWidth: s.w,
      equilibrium: false,
      marks: [m],
    });
  }
  // two half-headed arrows side by side, pointing opposite ways: one equilibrium arrow
  const out: FoundArrow[] = [];
  const used = new Set<FoundArrow>();
  for (const a of found) {
    if (used.has(a)) continue;
    const half = (x: FoundArrow) => x.headStyle === 'halfLeft' || x.headStyle === 'halfRight';
    const pair = half(a) ? found.find((b) => b !== a && !used.has(b) && half(b) && isPair(a, b)) : undefined;
    if (pair) {
      used.add(a); used.add(pair);
      // the one pointing right (or down) leads
      const lead = a.head.x - a.tail.x + (a.head.y - a.tail.y) * 0.01 >= 0 ? a : pair, other = lead === a ? pair : a;
      out.push({ ...lead, tail: mean(lead.tail, other.head), head: mean(lead.head, other.tail), equilibrium: true, marks: [...lead.marks, ...other.marks] });
    } else out.push(a);
  }
  return out;
}

const mean = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function isPair(a: FoundArrow, b: FoundArrow): boolean {
  const da = { x: a.head.x - a.tail.x, y: a.head.y - a.tail.y }, db = { x: b.head.x - b.tail.x, y: b.head.y - b.tail.y };
  const la = Math.hypot(da.x, da.y), lb = Math.hypot(db.x, db.y);
  if (!la || !lb || Math.abs(la - lb) > 0.35 * Math.max(la, lb)) return false;
  const cos = (da.x * db.x + da.y * db.y) / (la * lb);
  if (cos > -0.97) return false;
  // close beside each other
  const ma = mean(a.tail, a.head), mb = mean(b.tail, b.head);
  const nx = -da.y / la, ny = da.x / la;
  const apart = Math.abs((mb.x - ma.x) * nx + (mb.y - ma.y) * ny), along = Math.abs((mb.x - ma.x) * da.x / la + (mb.y - ma.y) * da.y / la);
  return apart < Math.max(6 * a.lineWidth + 6, 0.25 * la) && along < 0.3 * la;
}

/** A line of text the text reader read, in the picture's pixels: its words, and the line's baseline. */
export interface ReadLine { words: { t: string; box: [number, number, number, number]; c: number }[]; base: number }

/** A caption made from text read: where (its box's left, first baseline), its lines, how big, and bold. */
export interface FoundText { x: number; y: number; w: number; lines: string[]; size: number; bold: boolean; center: boolean; marks: Mark[] }

/** Least confidence (0 to 100) the text reader's word needs to be taken. */
const SURE_WORD = 50;
/** Signs that belong to the word after them (a minus, ±, an open bracket) and to the word before (%, °, a closed one). */
const LEAD = /^[-−–—+±~≈<>≤≥=([]+$/, TRAIL = /^[%‰°)\]*†‡+'′".,;:?!]+$/, DASH = /^[-−–—]$/;
/** What goes between a sign and what is beside it, from `x1` to `x2` apart, by letters `h` high: a space, or nothing when they are written together (-78). */
const between = (x1: number, x2: number, h: number) => (x2 - x1 - 1 < 0.3 * h ? '' : ' ');
/** Whether a mark is a short level line. */
const isDash = (m: Mark) => m.x2 - m.x1 + 1 >= 2 * (m.y2 - m.y1 + 1);

/** Whether a mark is a small plus sign: about as wide as high, all of it in two bars through its middle. */
function isPlus(m: Mark, width: number): boolean {
  const w = m.x2 - m.x1 + 1, h = m.y2 - m.y1 + 1;
  if (w < 3 || h < 3 || Math.abs(w - h) > 0.35 * Math.max(w, h)) return false;
  const mx = (m.x1 + m.x2) / 2, my = (m.y1 + m.y2) / 2, by = Math.max(0.5, 0.2 * Math.max(w, h));
  let across = 0, down = 0;
  for (const k of m.pixels) {
    const x = k % width, y = (k - x) / width, a = Math.abs(y - my) <= by, d = Math.abs(x - mx) <= by;
    if (!a && !d) return false;
    if (a && !d) across++;
    if (d && !a) down++;
  }
  return across > 0 && down > 0;
}
/** Groups written in formulas like elements, and the halide, metal or group left open (X⁻, M⁺, R⁺). */
const GROUPS = new Set(['Me', 'Et', 'Pr', 'Bu', 'Ph', 'Bn', 'Bz', 'Ac', 'Ar', 'Cp', 'Ts', 'Tf', 'Ms', 'X', 'M', 'R']);
/** Whether a word is a formula of elements and groups with no charge read: Cl, OH, BF4, PPh3, (NH4); not THF or DMF. */
const uncharged = (w: string): boolean => /^(?:[A-Z][a-z]?\d*|[()[\]]\d*)+$/.test(w)
  && (w.match(/[A-Z][a-z]?/g) ?? []).every((s) => GROUPS.has(s) || (!/^[DT]$/.test(s) && !!elementNumber(s))) && /[A-Z]/.test(w);

/**
 * The charge after a formula, which the reader gives no word for or reads as another sign (Cl⁻ as cl, Cl~ or Cl"): a small
 * raised minus or plus of its own, right after the last letter. The word with its charge as a raised sign (a - or + the reader itself gave may be a hyphen, or a plus between two reagents), and the charge's mark.
 */
function chargeAfter(w: { t: string; box: [number, number, number, number] }, others: { box: [number, number, number, number] }[], marks: Mark[], width: number): { t: string; mark: Mark } | null {
  const said = chemWord(w.t.replace(/[-−–—~'"`´’”^°*¯_+]{1,2}$/, '')).replace(/^(?:cl|br)$/, (x) => x[0].toUpperCase() + x[1]);
  if (!uncharged(said)) return null;
  const [x1, y1, x2, y2] = w.box, h = y2 - y1 + 1;
  const mid = (m: Mark): [number, number] => [(m.x1 + m.x2) / 2, (m.y1 + m.y2) / 2];
  const within = (b: [number, number, number, number], [x, y]: [number, number]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  // (raised: a dash at half the letters' height is one between two words)
  const raised = marks.filter((m) => {
    const [, y] = mid(m), wide = m.x2 - m.x1 + 1;
    return m.x1 > x1 && m.x1 - x2 <= 0.5 * h && wide >= 0.15 * h && wide <= 0.8 * h && y >= y1 - 0.5 * h && y <= y1 + 0.35 * h && (isDash(m) || isPlus(m, width)) && !others.some((o) => within(o.box, mid(m)));
  });
  if (raised.length !== 1) return null;
  const [mark] = raised;
  // the last of the word: after all its letters
  const letters = marks.filter((m) => m !== mark && within(w.box, mid(m)));
  if (!letters.length || letters.some((m) => m.x2 >= mark.x1)) return null;
  // (a number raised before the sign, SO₄²⁻, or another small mark there: not a single charge. The dot of an i has its stem below it)
  if (marks.some((m) => {
    const [x, y] = mid(m);
    return m !== mark && x > x1 && x < mark.x1 && y < y1 + 0.4 * h && y > y1 - 0.6 * h && m.y2 < y1 + 0.7 * h && !marks.some((o) => o !== m && o.y1 > m.y2 && o.y1 <= y2 && o.x1 <= m.x2 && o.x2 >= m.x1 && within(w.box, mid(o)));
  })) return null;
  return { t: said + (isDash(mark) ? '⁻' : '⁺'), mark };
}

/**
 * Captions from the lines read: words far apart on a line are captions of their own (compound
 * numbers under two structures); lines just under one another, overlapping, are one caption
 * (conditions in two lines). Sizes are in pixels (the height of a capital, over CAP_HEIGHT).
 * A sign on its own (a dash, a colon) is kept between two words, and close before the first (a
 * minus) or after the last (%). A word the reader is unsure of ends the caption there, and its
 * marks, like any the reader gave no word for, are not the caption's: they stay in the picture, and
 * the text on that line stays where it was read (never centered with other lines, over them).
 */
export function captionsFrom(lines: ReadLine[], p: Pixels, marks: Mark[]): FoundText[] {
  type WordBox = [number, number, number, number];
  interface Piece { x1: number; y1: number; x2: number; y2: number; base: number; words: string[]; h: number; boxes: WordBox[]; cut?: boolean; /** The charges after its words. */ charges?: Mark[] }
  const pieces: Piece[] = [];
  const unread: WordBox[] = [];
  /** Whether a mark's middle is in a word's box, or within `by` of it. */
  const holds = (b: WordBox, m: Mark, by = 0) => {
    const x = (m.x1 + m.x2) / 2, y = (m.y1 + m.y2) / 2;
    return x >= b[0] - by && x <= b[2] + by && y >= b[1] - by && y <= b[3] + by;
  };
  for (const l of lines) {
    // a word the reader is less sure of is taken beside one it is sure of (a formula in a line of
    // conditions); an A on its own after a comma is heat (Δ), which it has no letter for
    const sureLine = l.words.some((w) => w.c >= 80 && /[A-Za-z0-9]{2}/.test(w.t));
    // (a dash that looks like one is one, however unsure: 78 °C is not -78 °C)
    const sure = (w: { t: string; box: WordBox; c: number }) => w.c >= SURE_WORD || (sureLine && (w.c >= 30 || (DASH.test(w.t) && marks.some((m) => holds(w.box, m) && isDash(m)))));
    // (a word given for bare paper is nothing)
    const words = l.words.filter((w) => w.t.trim() && (sure(w) || marks.some((m) => holds(w.box, m))));
    // a temperature's minus, or the equals sign before it, the reader gave no word for
    for (let i = words.length - 1; i >= 0; i--) {
      const [x1, y1, , y2] = words[i].box, h = y2 - y1 + 1;
      if (!/^\d+(\.\d+)?($|°)/.test(words[i].t) || !/^\d[\d.]*°/.test(words[i].t + (words[i + 1]?.t ?? ''))) continue;
      const m = marks.find((k) => isDash(k) && k.x2 < x1 && x1 - k.x2 <= 0.6 * h && k.x2 - k.x1 < h && k.y1 > y1 + 0.25 * h && k.y2 < y2 - 0.15 * h);
      if (!m || words.some((w) => holds(w.box, m))) continue;
      // (one of two level strokes, one over the other, is an equals sign's: T = 25 °C is not T -25 °C)
      const off = 0.3 * (m.x2 - m.x1 + 1);
      const twin = marks.find((k) => k !== m && isDash(k) && Math.abs(k.x1 - m.x1) <= off && Math.abs(k.x2 - m.x2) <= off && k.y2 >= y1 && k.y1 <= y2);
      if (!twin) words.splice(i, 0, { t: '-', box: [m.x1, m.y1, m.x2, m.y2], c: 100 });
      else if (!words.some((w) => holds(w.box, twin))) words.splice(i, 0, { t: '=', box: [Math.min(m.x1, twin.x1), Math.min(m.y1, twin.y1), Math.max(m.x2, twin.x2), Math.max(m.y2, twin.y2)], c: 100 });
    }
    const charge = new Map<object, Mark>();
    words.forEach((w, i) => {
      const got = /[A-Za-z]/.test(w.t) && sure(w) ? chargeAfter(w, words.filter((o) => o !== w), marks, p.width) : null;
      if (!got) return;
      words[i] = { ...w, t: got.t, box: [w.box[0], w.box[1], Math.max(w.box[2], got.mark.x2), w.box[3]] };
      charge.set(words[i], got.mark);
    });
    let cur: Piece | null = null;
    // signs read since the last word: the caption's when another word follows them, or they belong to a word beside them
    let signs: typeof words = [];
    let unsure = false;
    /** The signs not between two words: those closing the caption before are its own, and those left (but the ones close before the word at `x`, h high, given back) stay in the picture. */
    const signsLeft = (x = Infinity, h = 0): typeof words => {
      const lead: typeof words = [];
      for (let s = signs.pop(); s; s = signs.pop()) {
        if (!LEAD.test(s.t) || x - s.box[2] > 0.8 * h) { signs.push(s); break; }
        lead.unshift(s);
        x = s.box[0];
      }
      const c = cur;
      while (c && signs.length && TRAIL.test(signs[0].t) && signs[0].box[0] - c.x2 <= 0.8 * c.h) {
        const s = signs.shift()!;
        c.words.push(between(c.x2, s.box[0], c.h) + s.t);
        c.boxes.push(s.box);
        c.x2 = Math.max(c.x2, s.box[2]);
      }
      if (signs.length) { unsure = true; if (c) c.cut = true; }
      signs = [];
      return lead;
    };
    words.forEach((w, i) => {
      if (!sure(w)) { signsLeft(); unread.push(w.box); if (cur) cur.cut = true; cur = null; unsure = true; return; }
      if (!/[A-Za-z0-9]/.test(w.t)) { signs.push(w); return; }
      const t = /^A[,;]?$/.test(w.t) && /[,;]$/.test(words[i - 1]?.t ?? '') ? 'Δ' + w.t.slice(1) : chemWord(w.t);
      const [x1, y1, x2, y2] = w.box, h = y2 - y1 + 1;
      const room = 1.6 * Math.max(cur?.h ?? 0, h);
      // (each gap on the way over the signs)
      let from = cur?.x2 ?? 0, near = !!cur;
      for (const s of [...signs, w]) { if (s.box[0] - from > room) near = false; from = Math.max(from, s.box[2]); }
      if (cur && near) {
        let at = cur.x2;
        for (const s of signs) { cur.words.push(between(at, s.box[0], h) + s.t); at = Math.max(at, s.box[2]); }
        cur.words.push((signs.length ? between(at, x1, h) : ' ') + t);
        cur.x2 = Math.max(cur.x2, x2); cur.y1 = Math.min(cur.y1, y1); cur.y2 = Math.max(cur.y2, y2); cur.h = Math.max(cur.h, h);
        pushAll(cur.boxes, signs.map((s) => s.box)); cur.boxes.push(w.box);
        signs = [];
      } else {
        const lead = signsLeft(x1, h);
        const said = lead.map((s, k) => s.t + between(s.box[2], lead[k + 1]?.box[0] ?? x1, h));
        cur = { x1: lead[0]?.box[0] ?? x1, y1, x2, y2, base: l.base, words: [...said, t], h, boxes: [...lead.map((s) => s.box), w.box], ...(unsure ? { cut: true } : {}) };
        unsure = false;
        pieces.push(cur);
      }
      const raised = charge.get(w);
      if (raised) (cur.charges ??= []).push(raised);
    });
    signsLeft();
  }
  // lines of one caption: under one another, close, overlapping across
  pieces.sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const groups: Piece[][] = [];
  for (const pc of pieces) {
    const g = groups.find((gr) => {
      const last = gr[gr.length - 1];
      return !pc.cut && !last.cut && pc.y1 - last.y2 <= 0.6 * last.h && pc.y1 > last.y1 && Math.min(pc.x2, last.x2) - Math.max(pc.x1, last.x1) > 0.3 * Math.min(pc.x2 - pc.x1, last.x2 - last.x1);
    });
    if (g) g.push(pc); else groups.push([pc]);
  }
  const W = p.width;
  return groups.map((g) => {
    const x1 = Math.min(...g.map((q) => q.x1)), x2 = Math.max(...g.map((q) => q.x2)), y1 = Math.min(...g.map((q) => q.y1)), y2 = Math.max(...g.map((q) => q.y2));
    const boxes = g.flatMap((q) => q.boxes);
    const charges = new Set(g.flatMap((q) => q.charges ?? []));
    const inside = marks.filter((m) => charges.has(m) || (m.x1 >= x1 - 2 && m.x2 <= x2 + 2 && m.y1 >= y1 - 2 && m.y2 <= y2 + 2
      && (boxes.some((b) => holds(b, m)) || (boxes.some((b) => holds(b, m, 2)) && !unread.some((b) => holds(b, m))))));
    // how big: from the capitals and digits (the line from the top of the tallest to the baseline)
    const first = g[0];
    const cap = Math.max(1, first.base - first.y1 + 1);
    // bold: thick strokes for the size (Arial's are about a tenth of the size, bold's a seventh)
    let area = 0, edge = 0;
    for (const m of inside) for (const k of m.pixels) {
      area++;
      const x = k % W, y = (k - x) / W;
      const ink = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < W && yy < p.height && dark(p, yy * W + xx) > INK;
      if (!ink(x - 1, y) || !ink(x + 1, y) || !ink(x, y - 1) || !ink(x, y + 1)) edge++;
    }
    const strokeW = edge ? (2 * area) / edge : 0;
    const size = cap / 0.72;
    return { x: x1, y: first.base, w: x2 - x1, lines: g.map((q) => q.words.join('')), size, bold: strokeW > 0.125 * size, center: g.length > 1, marks: inside };
  });
}

/** A formula read up to its last subscript, always a 3 (chromium trioxide, a carbonate, triphenylphosphine). */
const NEEDS_3 = /(^|[^A-Za-z0-9)])(CrO|PPh|(Li|Na|K|Rb|Cs|Ag|Tl|\(NH4\))2CO|(Li|Na|K|Rb|Cs|NH4)HCO)$/;

/** A silanol or silyl ether whose Si has its three groups, "Me3SiOH", "Ph2tBuSiOH", "MeEtPhSiOH", "MeH2SiOMe", and no more; not CH3SiOEt, whose 3 is of its CH3. */
const THREE_ON_SI = /(?:(?:^|[^H]|(?:^|[^C])H)3|2(?:Me|Et|Ph|[in]?Pr|[istn]?Bu|Bn|Vi|Cy|H)|(?:Me|Et|Ph|[in]?Pr|[istn]?Bu|Bn|Vi|Cy|H)(?:(?:Me|Et|Ph|[in]?Pr|[istn]?Bu|Bn|Vi|Cy|H)2|(?:Me|Et|Ph|[in]?Pr|[istn]?Bu|Bn|Vi|Cy|H){2}))SiO[inst]?[A-Z][a-z]?$/;
/** What goes on after two alkoxides on P or Si: a halogen, an H at the end or an amine (POiPr2Cl, POtBu2NiPr2), not a reagent of its own (Ph2POiPr,CuI and Ph2POiPr,THF). */
const ON_P = /^(?:(?:Cl|Br|I|F)(?![A-Za-z\d+\-−–⁻])|H$|N(?:H2|Me2|Et2|iPr2)(?![A-Za-z\d]))/;
/** A silyl halide, a silane or a stannane whose Si or Sn has its three groups: Me3SiCl, tBuMe2SiCl, Et3SiH, Bu3SnH. */
const SILYL_HALIDE = /(?:[a-z]3|[a-z]2(?:Me|Et|Ph|[ist]?Bu|i?Pr)|(?:Me|Et|Ph|[ist]?Bu|i?Pr)(?:Me|Et|Ph|i?Pr)2|\(CH3\)3)(?:Si(?:Cl|Br|I|H)|SnH)$|(?:TMS|TES|TBS|TIPS|TBDPS)(?:Cl|Br|I)$/;
/** A solvent, a halide ion or a copper salt after an alkoxide on P or Si: the next reagent, Ph2POEt,THF and Ph2POMe,Cl−, not one more group on it. */
const NEXT_REAGENT = /^(?:(?:Cl|Br|I|F)[-−–⁻](?![A-Za-z])|(?:THF|DMF|DMSO|DMA|DME|DCM|DCE|NMP|MeCN|MeOH|EtOH|H2O|CH2Cl2|CHCl3|Et2O|EtOAc|PhMe|Et3N|NEt3|DIPEA|DMAP|K2CO3|MeI|EtI|BnBr|AcOH|TFA|HCl|HBr|NaH|KH|LDA|LiHMDS|NaHMDS|KHMDS|BuLi|DBU|TBAF|TMEDA|Py|Mg|Zn|NaI|KI|LiI|NaN3|NaCN|KCN|NaOH|KOH|LiOH|NaOMe|NaOEt|KOtBu|NaHCO3|Na2CO3|Cs2CO3|Ac2O|Tf2O|TfOH|TsOH|MsOH|TsCl|MsCl|AIBN|NBS|NCS|NIS|DCC|EDC|Pd\(OAc\)2|Cu(?:Cl2?|Br2?|I|CN))(?![A-Za-z\d])|Pd(?:$|\/C|Cl2|2?\((?:OAc|dba|PPh3|dppf|PtBu3|TFA)\)))/;
/** Whether what comes after a group's lost count is a silane, stannane or silyl halide with one H or halogen, SiH or SnH, at the end or before the next reagent: it has three of the group. */
const oneOnSi = (after: string): boolean => { const m = /^S[in](?:H|Cl|Br)(?=$|,)/.exec(after); return !!m && (m[0].length === after.length || NEXT_REAGENT.test(after.slice(m[0].length + 1))); };
/** The longest word that chemWord looks at. */
const MOST_LETTERS = 400;
/** Whether a text is one of those reagents and no more. */
const isReagent = (text: string): boolean => NEXT_REAGENT.exec(text)?.[0].length === text.length;
/**
 * A word read as a chemist wrote it. The text reader knows English, not formulas: it reads a
 * subscript as a comma (CO,Me, Et,O), chlorine's l as I (HCI, CICO,Et) and O beside a subscript as
 * a nought (H,0), and sometimes a subscript 3 as a semicolon (Ph;P, CrO;). A comma inside a word, or ending a formula's group, is its subscript: 4 after BH
 * and AlH, 3 for NaBH3CN, Ph3P, Et3N and CrO3, else 2 (the commonest; any of them can be typed over).
 */
export function chemWord(w: string): string {
  // (no formula is that long)
  if (w.length > MOST_LETTERS || !/[A-Za-z]/.test(w)) return w;
  const sub = (before: string, after: string) => {
    // (a cyanoborohydride has three H: NaBH3CN)
    if (/BH$/.test(before) && /^CN(?![a-z])/.test(after)) return '3';
    if (/(BH|AlH)$/.test(before)) return '4';
    if ((/Ph$/.test(before) && /^P/.test(after)) || (/Et$/.test(before) && /^N/.test(after)) || (/(?:^|[^A-Za-z0-9)])(?:Me|Et|Ph|[in]?-?(?:Pr|Bu))$/.test(before) && oneOnSi(after)) || /CrO$/.test(before) || /\((OMe|OEt)\)$/.test(before)) return '3';
    return '2';
  };
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i], before = out, after = w.slice(i + 1);
    // a comma between a letter (or bracket) and a capital, digit or bracket, with no space: a subscript
    // (not after a hydroxide's, an alkoxide's or an acetate's own group, or the metal after one, which take none: NaOEt;NH4Cl, KOH,MeOH and
    // tBuOK,THF are two reagents. On P or Si there can be more than one: POPh,Cl is Ph2P(O)Cl; not on the Si of three groups, Me3SiOH,THF and PhMe2SiOH,THF)
    // (nor between two known reagents: Ph2POEt,MeI,THF and THF,MeOH, but Et2Zn after BnOH)
    const inner = /[A-Za-z)\]]$/.test(before) && /^[A-Z0-9(]/.test(after) && !(NEXT_REAGENT.test(after) && isReagent(before.slice(before.lastIndexOf(',') + 1))) && !(SILYL_HALIDE.test(before) && NEXT_REAGENT.test(after)) && (!/[A-Za-z0-9)]O(?:H|Me|Et|[in]?Pr|[istn]?Bu|Ph|Bn|Bz|Ac|Piv|Tf|Ts|Ms|Li|Na|K|Cs)$/.test(before) || ((/(?:P|Si)O[A-Z][a-z]?$/.test(before) && !NEXT_REAGENT.test(after) || (/(?:P|Si)O[inst][A-Z][a-z]?$/.test(before) && ON_P.test(after))) && !THREE_ON_SI.test(before)));
    // ...or ending a formula's group (LiBH, CH,Cl, (OMe), Cs,CO, but not THF, or 23,)
    // (a real comma may follow it: CH,Cl,, rt and Br,, Ph3P). CH2Cl, CD2Cl, CH3CHCl and a carbonate only as the
    // whole word (the first two in brackets or before a slash too: (CH2Cl2), CH2Cl2/MeOH): a formula read right that ends so keeps its comma (ClCH2CH2Cl, PhCH2Cl, Me2CO, (CD3)2CO,)
    const carbonate = /^(Li|Na|K|Rb|Cs|Ag|Tl|\(NH4\))2CO$/.test(before);
    // (a solvent's opening bracket with no closing one: a list goes on after a real comma, (CH2Cl, CH2Br); two commas are the subscript and a real one)
    const listed = /^\(/.test(before) && !after;
    // a solvent's methyl groups, as whole words: CD3OD, CD3CN, (CD3)2SO, (CD3)2CO
    const methyl = (/^\(?CD$/.test(before) && /^(?:OD|CN)(?![A-Za-z0-9])/.test(after)) || (/^\(C[HD]$/.test(before) && /^\)[,2]?[SC][O0](?![A-Za-z0-9])/.test(after));
    // chloroform, whose formula CHCl alone is no molecule: CDCl3, CHCl3
    const chloroform = /^\(?C[HD]Cl$/.test(before) && (!after ? !listed : /^[,)/]/.test(after));
    const last = (!after || after === ',' || (/^\(?C[HD]2Cl$/.test(before) && /^[)/]/.test(after))) && (carbonate || /(BH|AlH|^\(?C[HD]2Cl|^CH3CHCl|\((OMe|OEt)\)|^Br|^I)$/.test(before)) && /[A-Z]/.test(before);
    // (dichloromethane's or chloroform's last count, whose own comma is lost before the next reagent: CH2Cl,THF is CH2Cl2,THF)
    const parted = c === ',' && NEXT_REAGENT.test(after) ? /(?:^|[,(])C[HD](2?)Cl$/.exec(before) : null;
    if (parted) out += parted[1] ? '2,' : '3,';
    else if (c === ',' && (methyl || chloroform)) out += '3';
    else if (c === ',' && (inner || (last && !listed))) out += /\dCO$/.test(before) ? '3' : sub(before, after);
    // a semicolon ending a formula is mostly the caption's own (H2O; then HCl, DMSO;): it is a subscript
    // 3 only where the formula is nothing without one (CrO;, K2CO;, NaHCO;, PPh;, also in Pd(PPh;)4)
    else if (c === ';' && NEEDS_3.test(before) && !/^[a-z0-9]/.test(after)) out += '3';
    // (inside a word too: only the 3 of Ph;P, Et;N and the like is one, as THF;H2O is two solvents)
    else if (c === ';' && inner && sub(before, after) === '3') out += '3';
    else out += c;
  }
  // l read as I: Cl (HCI, CICO2Et, TBDPSCI, NaCI, AcCI), before the end, a subscript, a bracket
  // or a formula going on (ClCO2Et, NaClO4, ClSO3H, ClPPh2, ClSiMe3); not the words CIP, CIS and
  // the like. After a small letter only in a word that starts as a formula does (Na, Ac, Ms)
  out = out.replace(/(^|[A-Za-z0-9(])CI(?=$|[0-9,)(/;]|[CO](?![a-z])|(?:S|P|Si)[A-Z0-9])/g, (all, pre: string) =>
    (/[a-z]/.test(pre) && !/^[A-Z]/.test(out) ? all : `${pre}Cl`));
  // O read as a nought after a subscript 2 or 3 of an element or group that takes an O (H20 is
  // H2O, Et20, (Boc)20, Boc20, Ag20, Cu20, Na20, N20, CH30H); never in a compound's label (S10,
  // S20) or a formula's count of hydrogens after its carbons (C10H20, C9H20O)
  out = out.replace(/([A-Za-z)]+)([23])0(?=$|[^0-9])/g, (all, pre: string, d: string, at: number) => {
    if (/^H$/.test(pre) && /C\d+$/.test(out.slice(0, at))) return all;
    return /(?:H|D|N|Et|Ac|Bz|Tf|Ms|Ts|Piv|Me|Boc|Ph|Bn|Ag|Cu|Cs|Na|Li|K|Rb|Hg|Tl|Cl|\))$/.test(pre) ? `${pre}${d}O` : all;
  });
  return out;
}

/**
 * A caption's text as runs: formulas (CH2Cl2, Et3N, H2O, Pd(PPh3)4) with their digits as
 * subscripts and a charge read by its raised sign as - or + (the caption's formula style), the rest as it is.
 */
export function textRuns(text: string): { text: string; formula?: boolean }[] {
  const out: { text: string; formula?: boolean }[] = [];
  const push = (t: string, formula: boolean) => {
    const last = out[out.length - 1];
    if (last && !!last.formula === formula) last.text += t;
    else out.push(formula ? { text: t, formula: true } : { text: t });
  };
  for (const part of text.split(/(\s+|,|;)/)) {
    if (!part) continue;
    push(part.replace(/[⁻⁺]$/, (x) => (x === '⁻' ? '-' : '+')), isFormula(part));
  }
  return out;
}

/** A word that is a formula: starts with an element or group, and has a digit after a letter or bracket (not 23, 1a, 4.0), or a charge at its end. */
export function isFormula(w: string): boolean {
  // (an ion: Cl⁻, OH⁻, Na⁺; not Ph- or the NaOH+ of NaOH + HCl)
  if (/[⁻⁺]$/.test(w) && uncharged(w.slice(0, -1))) return true;
  return /^\(?[A-Z][A-Za-z()[\]]*\d/.test(w) && /[A-Za-z)\]]\d/.test(w) && !/^\d/.test(w) && !/[°%]/.test(w);
}

export interface Box { x: number; y: number; w: number; h: number }

/**
 * Where the lines of text are (the structures and arrows already rubbed out): marks of letter
 * size, side by side on a line, a letter or so apart. Each is read on its own (a reader asked
 * for a whole page passes over lone compound numbers).
 */
export function textLineBoxes(p: Pixels, marks = marksOf(p, 2)): Box[] {
  if (!marks.length) return [];
  const hs = marks.map((m) => m.y2 - m.y1 + 1).sort((a, b) => a - b);
  const typical = hs[Math.floor(hs.length * 0.75)];
  // not letters: much bigger than the text (a curved arrow, a box) stays out
  const small = marks.filter((m) => m.y2 - m.y1 + 1 <= typical * 2.5 && m.x2 - m.x1 + 1 <= typical * 6);
  const lines: Box[] = [];
  const used = new Uint8Array(small.length);
  const order = small.map((_, i) => i).sort((a, b) => small[a].x1 - small[b].x1);
  // (by where they start down the picture, each row from left to right, so a line is only compared with the marks beside it:
  // a speckled or halftone picture has tens of thousands)
  const deep = Math.max(1, typical), rows = new Map<number, number[]>();
  for (const i of order) { const k = Math.floor(small[i].y1 / deep), row = rows.get(k); if (row) row.push(i); else rows.set(k, [i]); }
  const widest = small.reduce((w, m) => Math.max(w, m.x2 - m.x1 + 1), 0);
  for (const i of order) {
    if (used[i]) continue;
    used[i] = 1;
    let b = { x1: small[i].x1, y1: small[i].y1, x2: small[i].x2, y2: small[i].y2 };
    // (a mark beside the line stays so as the line grows, so the order they are taken in changes nothing)
    for (let grew = true; grew;) {
      grew = false;
      const tall = Math.max(b.y2 - b.y1 + 1, typical);
      for (let k = Math.floor((b.y1 - 0.45 * tall) / deep), to = Math.floor((b.y2 + 0.1 * tall) / deep); k <= to; k++) {
        const row = rows.get(k);
        if (!row) continue;
        const from = b.x1 - 0.8 * tall - widest - 1;
        let lo = 0, hi = row.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (small[row[m]].x1 < from) lo = m + 1; else hi = m; }
        for (; lo < row.length; lo++) {
          const j = row[lo], m = small[j], h = Math.max(b.y2 - b.y1 + 1, typical);
          if (m.x1 - b.x2 - 1 > 0.8 * h) break;
          if (used[j]) continue;
          const gap = Math.max(0, m.x1 - b.x2 - 1, b.x1 - m.x2 - 1);
          // on the line: within its height (and a little more, for dots, degree signs and subscripts)
          const within = m.y1 >= b.y1 - 0.45 * h && m.y2 <= b.y2 + 0.45 * h && Math.min(m.y2, b.y2) - Math.max(m.y1, b.y1) >= -0.1 * h;
          if (within && gap <= 0.8 * h) {
            b = { x1: Math.min(b.x1, m.x1), y1: Math.min(b.y1, m.y1), x2: Math.max(b.x2, m.x2), y2: Math.max(b.y2, m.y2) };
            used[j] = 1;
            grew = true;
          }
        }
      }
    }
    lines.push({ x: b.x1, y: b.y1, w: b.x2 - b.x1 + 1, h: b.y2 - b.y1 + 1 });
  }
  return lines.sort((a, c) => a.y - c.y || a.x - c.x);
}

/** A line's pixels to read: with a white margin, made bigger when small (the reader likes letters about 30 pixels tall). */
export function lineCrop(p: Pixels, b: Box): { pixels: Pixels; scale: number; x: number; y: number } {
  const scale = Math.max(1, Math.min(4, Math.ceil(32 / Math.max(1, b.h))));
  const pad = Math.round(b.h * 0.5) + 4;
  const x = b.x - pad, y = b.y - pad, w = (b.w + 2 * pad) * scale, h = (b.h + 2 * pad) * scale;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let yy = 0; yy < h; yy++) {
    const sy = Math.min(p.height - 1, Math.max(0, y + (yy + 0.5) / scale - 0.5));
    for (let xx = 0; xx < w; xx++) {
      const sx = Math.min(p.width - 1, Math.max(0, x + (xx + 0.5) / scale - 0.5));
      // only the line's own box: whatever is round it stays white
      const inX = x + xx / scale, inY = y + yy / scale;
      if (inX < b.x - 1 || inX > b.x + b.w || inY < b.y - 1 || inY > b.y + b.h) continue;
      // bilinear, over white
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, p.width - 1), y1 = Math.min(y0 + 1, p.height - 1), fx = sx - x0, fy = sy - y0;
      const t = (yy * w + xx) * 4;
      for (let c = 0; c < 3; c++) {
        const v = (q: number, r: number) => { const i = (r * p.width + q) * 4, a = p.data[i + 3] / 255; return p.data[i + c] * a + 255 * (1 - a); };
        data[t + c] = (v(x0, y0) * (1 - fx) + v(x1, y0) * fx) * (1 - fy) + (v(x0, y1) * (1 - fx) + v(x1, y1) * fx) * fy;
      }
    }
  }
  return { pixels: { width: w, height: h, data }, scale, x, y };
}
