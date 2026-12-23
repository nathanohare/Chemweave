// Recording what the renderer draws as plain shapes and text, so a drawing can be turned into
// a vector picture (EMF for Word and PowerPoint, SVG). It behaves like the parts of a canvas
// that the renderer uses; curves are kept as Bézier segments and dashes are cut into pieces,
// so every output format can draw the result with only lines, curves and text.

import { arialWidth } from '../text-metrics';
import { turnedCorners } from '../geom';
import { colorChannels } from './css-color';
import type { LeftOutPicture } from './left-out';
import { pushAll } from '../io/min-max';

export type Seg =
  | { k: 'M'; x: number; y: number }
  | { k: 'L'; x: number; y: number }
  | { k: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { k: 'Z' };

export interface StrokeStyle { color: string; width: number; cap: CanvasLineCap; join: CanvasLineJoin; /** How far a mitered corner's point may reach before it is cut off flat, in half line widths (a canvas's miterLimit; 10 when left out). */ miter?: number }

/**
 * A rectangle that cuts off what is drawn outside it (what a canvas's clip() to a rectangle does,
 * as a table row of exact height cuts off its text), in the recorded coordinates.
 */
export interface ClipBox { x1: number; y1: number; x2: number; y2: number }

/** A picture: its image data, where it shows (x, y, w, h), and the part of it cut off on each side. */
export interface ImageItem {
  kind: 'image';
  clip?: ClipBox;
  src: string;
  x: number; y: number; w: number; h: number;
  crop?: { l: number; t: number; r: number; b: number };
  px?: { w: number; h: number };
  /** Rounded corners: their radius, in points. */
  radius?: number;
  /** Turned this many degrees clockwise about its middle (a turned picture on a slide). */
  rot?: number;
  /** Flipped across (left for right) or up and down, about its middle, after turning. */
  flipH?: boolean;
  flipV?: boolean;
}

export type Item =
  | { kind: 'path'; segs: Seg[]; fill?: string; stroke?: StrokeStyle; clip?: ClipBox; /** Drawn as a line of the drawing (a bond, an arrow, a charge's sign), whether stroked or filled: a wedge is a fill, but never a background. */ ink?: boolean; /** One of the pieces a gradient or a soft edge is painted as: thin, and one shape with the others. */ band?: boolean }
  | { kind: 'text'; clip?: ClipBox; /** Drawn right to left (the canvas's direction): a PDF puts its letters in the order they are seen. */ rtl?: boolean; /** Outlined letters, not filled (strokeText): the outline's width; `color` its colour. */ stroke?: number; text: string; x: number; y: number; size: number; family: string; bold: boolean; italic: boolean; color: string; widths: number[]; /** Turned anticlockwise, in degrees (90: reads upwards). */ angle?: number }
  | ImageItem;

/** A path that remembers its segments (stands in for the browser's Path2D). */
export class VecPath {
  segs: Seg[] = [];
  private sx = 0;
  private sy = 0;
  private cx = 0;
  private cy = 0;
  private open = false;

  moveTo(x: number, y: number): void {
    this.segs.push({ k: 'M', x, y });
    this.sx = this.cx = x; this.sy = this.cy = y; this.open = true;
  }

  lineTo(x: number, y: number): void {
    if (!this.open) { this.moveTo(x, y); return; }
    this.segs.push({ k: 'L', x, y });
    this.cx = x; this.cy = y;
  }

  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
    if (!this.open) this.moveTo(x1, y1);
    this.segs.push({ k: 'C', x1, y1, x2, y2, x, y });
    this.cx = x; this.cy = y;
  }

  quadraticCurveTo(qx: number, qy: number, x: number, y: number): void {
    if (!this.open) this.moveTo(qx, qy);
    const x0 = this.cx, y0 = this.cy;
    this.bezierCurveTo(x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
  }

  closePath(): void {
    if (!this.open) return;
    this.segs.push({ k: 'Z' });
    this.cx = this.sx; this.cy = this.sy;
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath();
  }

  roundRect(x: number, y: number, w: number, h: number, radii: number | number[] = 0): void {
    const r = Math.max(0, Math.min(typeof radii === 'number' ? radii : radii[0] ?? 0, Math.abs(w) / 2, Math.abs(h) / 2));
    if (!r) { this.rect(x, y, w, h); return; }
    this.moveTo(x + r, y);
    this.lineTo(x + w - r, y);
    this.ellipseArc(x + w - r, y + r, r, r, -Math.PI / 2, 0, false, false);
    this.lineTo(x + w, y + h - r);
    this.ellipseArc(x + w - r, y + h - r, r, r, 0, Math.PI / 2, false, false);
    this.lineTo(x + r, y + h);
    this.ellipseArc(x + r, y + h - r, r, r, Math.PI / 2, Math.PI, false, false);
    this.lineTo(x, y + r);
    this.ellipseArc(x + r, y + r, r, r, Math.PI, (3 * Math.PI) / 2, false, false);
    this.closePath();
  }

  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false): void {
    this.ellipseArc(x, y, r, r, a0, a1, ccw, true);
  }

  /** A corner rounded with radius r, from the current point towards (x1, y1) and on towards (x2, y2), as the canvas's arcTo draws it. */
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void {
    if (!this.open) { this.moveTo(x1, y1); return; }
    const ax = this.cx - x1, ay = this.cy - y1, bx = x2 - x1, by = y2 - y1;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const cross = ax * by - ay * bx;
    if (r <= 0 || la < 1e-9 || lb < 1e-9 || Math.abs(cross) < 1e-9 * la * lb) { this.lineTo(x1, y1); return; }
    const ux = ax / la, uy = ay / la, vx = bx / lb, vy = by / lb;
    const half = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))) / 2;
    const d = r / Math.tan(half), c = r / Math.sin(half);
    const mx = ux + vx, my = uy + vy, ml = Math.hypot(mx, my);
    const ox = x1 + (mx / ml) * c, oy = y1 + (my / ml) * c;
    const t1 = { x: x1 + ux * d, y: y1 + uy * d }, t2 = { x: x1 + vx * d, y: y1 + vy * d };
    const a0 = Math.atan2(t1.y - oy, t1.x - ox), a1 = Math.atan2(t2.y - oy, t2.x - ox);
    // (the short way round, which is anticlockwise on the screen when the corner turns that way)
    this.ellipseArc(ox, oy, r, r, a0, a1, cross > 0, true);
  }

  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, a0: number, a1: number, ccw = false): void {
    // (a radius below zero or not a number draws nothing, where a canvas would throw)
    if (!(rx >= 0 && ry >= 0 && Number.isFinite(rx) && Number.isFinite(ry))) return;
    // (turned by rotation about its centre, as a canvas does: a thermal ellipsoid's tilt, for one)
    this.ellipseArc(x, y, rx, ry, a0, a1, ccw, true, Number.isFinite(rotation) ? rotation : 0);
  }

  /**
   * An elliptical arc as cubic Béziers (at most 90° each), joined to the current point, its axes
   * turned by `rot` radians about (x, y). (Turning the Bézier points turns the curve exactly.)
   */
  private ellipseArc(x: number, y: number, rx: number, ry: number, a0: number, a1: number, ccw: boolean, join: boolean, rot = 0): void {
    const TAU = Math.PI * 2;
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = (sweep % TAU) + TAU;
    if (ccw && sweep > 0) sweep = (sweep % TAU) - TAU;
    if (Math.abs(a1 - a0) >= TAU - 1e-9) sweep = ccw ? -TAU : TAU;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    // a point at (u, v) from the centre along the ellipse's own axes
    const at = (u: number, v: number) => ({ x: x + u * cr - v * sr, y: y + u * sr + v * cr });
    const start = at(rx * Math.cos(a0), ry * Math.sin(a0));
    if (!this.open) this.moveTo(start.x, start.y);
    else if (join || Math.hypot(start.x - this.cx, start.y - this.cy) > 1e-9) this.lineTo(start.x, start.y);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const step = sweep / n;
    const k = (4 / 3) * Math.tan(step / 4);
    for (let i = 0; i < n; i++) {
      const t0 = a0 + step * i, t1 = t0 + step;
      const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      const p1 = at(rx * (c0 - k * s0), ry * (s0 + k * c0));
      const p2 = at(rx * (c1 + k * s1), ry * (s1 - k * c1));
      const p3 = at(rx * c1, ry * s1);
      this.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    }
  }
}

interface State {
  /** Kerning off ('none', a text effect): letters placed with their own widths. */
  kerning?: 'auto' | 'none';
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  font: string;
  dash: number[];
  /** How opaque what is drawn is (globalAlpha), 1 to 0; folded into the colours as they are recorded. */
  alpha: number;
  /** Turned, moved and scaled: [a, b, c, d, e, f] as a canvas has it. */
  m: number[] | null;
  /** What is drawn is cut off outside this rectangle (clip()). */
  clip?: ClipBox;
}

/**
 * Stands in for a canvas's 2D context and records the drawing. Only what the renderer uses is
 * provided; anything else would be a mistake in the renderer and throws.
 */
/** The width of one character in a font (Arial's widths when not given). */
export type CharWidth = (ch: string, size: number, family: string, bold: boolean, italic: boolean) => number;

export class VectorContext {
  items: Item[] = [];
  /** The direction text is drawn in, as a canvas's ('rtl': a right-to-left piece of a document's line). */
  direction: 'ltr' | 'rtl' | 'inherit' = 'inherit';
  /**
   * Text is placed with these widths (a document's fonts), else Arial's; `advances`, when it
   * knows the font, gives each letter's share of a whole text with kerning (null when it doesn't).
   */
  constructor(private charWidth: CharWidth | null = null, private advances: ((text: string, size: number, family: string, bold: boolean, italic: boolean) => number[] | null) | null = null) {}
  /** What is drawn now is ink (see Item): set by the renderer round bonds, arrows and symbols. */
  ink = false;
  /** What is drawn now is a piece of a gradient or a soft edge (see Item). */
  band = false;
  private path = new VecPath();
  private st: State = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, font: '10px Arial', dash: [], alpha: 1, m: null };
  private stack: State[] = [];
  textBaseline: CanvasTextBaseline = 'alphabetic';
  imageSmoothingEnabled = true;

  get fillStyle(): string { return this.st.fillStyle; }
  set fillStyle(v: string) { this.st.fillStyle = v; }
  get strokeStyle(): string { return this.st.strokeStyle; }
  set strokeStyle(v: string) { this.st.strokeStyle = v; }
  get lineWidth(): number { return this.st.lineWidth; }
  set lineWidth(v: number) { this.st.lineWidth = v; }
  get lineCap(): CanvasLineCap { return this.st.lineCap; }
  set lineCap(v: CanvasLineCap) { this.st.lineCap = v; }
  get lineJoin(): CanvasLineJoin { return this.st.lineJoin; }
  set lineJoin(v: CanvasLineJoin) { this.st.lineJoin = v; }
  get miterLimit(): number { return this.st.miterLimit; }
  // (a canvas keeps the limit it has when given one that is no number above 0)
  set miterLimit(v: number) { if (Number.isFinite(v) && v > 0) this.st.miterLimit = v; }
  get globalAlpha(): number { return this.st.alpha; }
  set globalAlpha(v: number) { if (Number.isFinite(v) && v >= 0 && v <= 1) this.st.alpha = v; }
  get font(): string { return this.st.font; }
  set font(v: string) { this.st.font = v; }
  get fontKerning(): 'auto' | 'none' { return this.st.kerning ?? 'auto'; }
  set fontKerning(v: 'auto' | 'none') { this.st.kerning = v; }

  save(): void { this.stack.push({ ...this.st, dash: [...this.st.dash] }); }
  restore(): void { const s = this.stack.pop(); if (s) this.st = s; }
  setLineDash(d: number[]): void { this.st.dash = d.length % 2 ? [...d, ...d] : [...d]; }
  getLineDash(): number[] { return [...this.st.dash]; }
  setTransform(): void { /* drawings are recorded in document coordinates */ }

  // What follows is moved, turned and scaled as it is recorded (a canvas slide's view, a template's
  // art drawn at a changed slide size): lines get wider and text bigger with the scale
  translate(x: number, y: number): void { this.mul([1, 0, 0, 1, x, y]); }
  rotate(a: number): void { const c = Math.cos(a), s = Math.sin(a); this.mul([c, s, -s, c, 0, 0]); }
  scale(x: number, y: number): void { this.mul([x, 0, 0, y, 0, 0]); }
  /** How much the transform stretches across and down (1 and 1 when it doesn't). */
  private stretch(): { x: number; y: number; both: number } {
    const m = this.st.m;
    if (!m) return { x: 1, y: 1, both: 1 };
    const x = Math.hypot(m[0], m[1]), y = Math.hypot(m[2], m[3]);
    return { x, y, both: Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) };
  }
  private mul(n: number[]): void {
    const m = this.st.m ?? [1, 0, 0, 1, 0, 0];
    this.st.m = [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  }
  private pt(x: number, y: number): { x: number; y: number } {
    const m = this.st.m;
    return m ? { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] } : { x, y };
  }
  private moved(segs: Seg[]): Seg[] {
    if (!this.st.m) return [...segs];
    return segs.map((g) => {
      if (g.k === 'Z') return g;
      if (g.k === 'C') { const a = this.pt(g.x1, g.y1), b = this.pt(g.x2, g.y2), e = this.pt(g.x, g.y); return { k: 'C', x1: a.x, y1: a.y, x2: b.x, y2: b.y, x: e.x, y: e.y }; }
      const p = this.pt(g.x, g.y);
      return { k: g.k, x: p.x, y: p.y };
    });
  }

  /**
   * Cuts off what is drawn after it outside the current path, until restore(), as a canvas does.
   * Only a rectangle (a table row of exact height): every vector format can say that, and the
   * renderer draws other shapes cut another way; any other path throws.
   */
  clip(): void {
    const box = rectOf(this.moved(this.path.segs));
    if (!box) throw new Error('A vector picture clips only to a rectangle');
    const c = this.st.clip;
    if (!c) { this.st.clip = box; return; }
    const x1 = Math.max(c.x1, box.x1), y1 = Math.max(c.y1, box.y1);
    this.st.clip = { x1, y1, x2: Math.max(x1, Math.min(c.x2, box.x2)), y2: Math.max(y1, Math.min(c.y2, box.y2)) };
  }

  /**
   * Cuts what was drawn from item `from` on down to the current path, a rounded rectangle (a chart
   * with rounded corners), its shapes and lines cut themselves, as clip() has no round corners. False,
   * with those items taken back out, when a letter or picture among them reaches past it, which can't
   * be cut (or when it is drawn mirrored).
   */
  cutRound(from: number): boolean {
    const m = this.st.m;
    const edge = flatten(this.moved(this.path.segs))[0]?.pts;
    const cut = edge && !(m && m[0] * m[3] - m[1] * m[2] < 0) ? cutToRound(this.items.slice(from), edge) : null;
    this.items.length = from;
    if (cut) for (const it of cut) this.items.push(it);
    return !!cut;
  }

  /** An item drawn now, cut off by the clip rectangle there is. */
  private put(it: Item): void {
    const a = this.st.alpha;
    // (see-through, as globalAlpha makes it: a colour's own opacity times it; every format takes a
    // colour with opacity, and none at all draws nothing. A picture is not made see-through yet.)
    const see = (c: string): string => {
      if (a >= 1) return c;
      // (a colour written in a way that isn't read here is left as it was)
      const k = readColor(c);
      return k ? `rgba(${k.r}, ${k.g}, ${k.b}, ${k.a * a})` : c;
    };
    if (a < 1) {
      if (it.kind === 'path') it = { ...it, ...(it.fill !== undefined ? { fill: see(it.fill) } : {}), ...(it.stroke ? { stroke: { ...it.stroke, color: see(it.stroke.color) } } : {}) };
      else if (it.kind === 'text') it = { ...it, color: see(it.color) };
    }
    if (this.ink && it.kind === 'path') it = { ...it, ink: true };
    if (this.band && it.kind === 'path') it = { ...it, band: true };
    this.items.push(this.st.clip ? { ...it, clip: this.st.clip } : it);
  }

  beginPath(): void { this.path = new VecPath(); }
  moveTo(x: number, y: number): void { this.path.moveTo(x, y); }
  lineTo(x: number, y: number): void { this.path.lineTo(x, y); }
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void { this.path.bezierCurveTo(a, b, c, d, e, f); }
  quadraticCurveTo(a: number, b: number, c: number, d: number): void { this.path.quadraticCurveTo(a, b, c, d); }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean): void { this.path.arc(x, y, r, a0, a1, ccw); }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void { this.path.arcTo(x1, y1, x2, y2, r); }
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw?: boolean): void { this.path.ellipse(x, y, rx, ry, rot, a0, a1, ccw); }
  rect(x: number, y: number, w: number, h: number): void { this.path.rect(x, y, w, h); }
  roundRect(x: number, y: number, w: number, h: number, r?: number | number[]): void { this.path.roundRect(x, y, w, h, r); }
  closePath(): void { this.path.closePath(); }

  fill(p?: VecPath | Path2D): void {
    const segs = ((p as VecPath | undefined) ?? this.path).segs;
    if (segs.length) this.put({ kind: 'path', segs: this.moved(segs), fill: this.st.fillStyle });
  }

  stroke(p?: VecPath | Path2D): void {
    const segs = ((p as VecPath | undefined) ?? this.path).segs;
    if (!segs.length) return;
    const stroke: StrokeStyle = { color: this.st.strokeStyle, width: this.st.lineWidth * this.stretch().both, cap: this.st.lineCap, join: this.st.lineJoin, ...(this.st.miterLimit !== 10 ? { miter: this.st.miterLimit } : {}) };
    this.put({ kind: 'path', segs: this.moved(this.st.dash.length ? dashed(segs, this.st.dash) : segs), stroke });
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const p = new VecPath();
    p.rect(x, y, w, h);
    this.put({ kind: 'path', segs: this.moved(p.segs), fill: this.st.fillStyle });
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    const p = new VecPath();
    p.rect(x, y, w, h);
    this.stroke(p);
  }

  clearRect(): void { /* a picture starts empty */ }

  fillText(text: string, x: number, y: number): void {
    const f = parseFont(this.st.font);
    const cw = this.charWidth;
    const k = this.stretch();
    // (laid out at the font's own size, then stretched as the transform stretches it)
    const widths = ((this.st.kerning !== 'none' ? this.advances?.(text, f.size, f.family, f.bold, f.italic) : null) ?? [...text].map((ch) => (cw ? cw(ch, f.size, f.family, f.bold, f.italic) : arialWidth(ch, f.size, f.bold)))).map((w) => w * k.x);
    const m = this.st.m;
    const at = this.pt(x, y);
    // (a turn clockwise on the page is an angle anticlockwise taken away)
    const turned = m ? -Math.atan2(m[1], m[0]) / (Math.PI / 180) : 0;
    this.put({ kind: 'text', text, x: at.x, y: at.y, size: f.size * k.y, family: f.family, bold: f.bold, italic: f.italic, color: this.st.fillStyle, widths, ...(Math.abs(turned) > 1e-9 ? { angle: turned } : {}), ...(this.direction === 'rtl' ? { rtl: true } : {}) });
  }

  /** Letters outlined (Word's outline and hollow text): as fillText, with the outline's colour and width. */
  strokeText(text: string, x: number, y: number): void {
    const n = this.items.length;
    const fill = this.st.fillStyle;
    this.st.fillStyle = this.st.strokeStyle;
    try { this.fillText(text, x, y); } finally { this.st.fillStyle = fill; }
    const it = this.items[n];
    if (it?.kind === 'text') it.stroke = this.st.lineWidth * this.stretch().both;
  }

  /** Text turned about its starting point (degrees anticlockwise), which a canvas does with rotate(). */
  fillTextTurned(text: string, x: number, y: number, angle: number): void {
    this.fillText(text, x, y);
    const it = this.items[this.items.length - 1];
    if (angle && it.kind === 'text') it.angle = (it.angle ?? 0) + angle;
  }

  measureText(text: string): TextMetrics {
    const f = parseFont(this.st.font);
    const cw = this.charWidth;
    return { width: cw ? [...text].reduce((n, ch) => n + cw(ch, f.size, f.family, f.bold, f.italic), 0) : arialWidth(text, f.size, f.bold) } as TextMetrics;
  }

  drawImage(): void { throw new Error('The renderer records pictures with picture()'); }

  /** Pictures left out because their effects hide part of them and couldn't be worked in (Renderer.drawPicture). */
  missed = 0;
  /** Which those are, and where on the page (LeftOutPictures). */
  missedAt: LeftOutPicture[] = [];

  /** A picture on the drawing (see Renderer.drawPicture). */
  picture(s: { src?: string; x1: number; y1: number; x2: number; y2: number; crop?: ImageItem['crop']; px?: ImageItem['px'] }, radius = 0): void {
    if (!s.src) return;
    const k = this.stretch();
    const w = Math.abs(s.x2 - s.x1) * k.x, h = Math.abs(s.y2 - s.y1) * k.y;
    // drawn turned: the picture keeps its size, its middle goes where the turn takes it
    const m = this.st.m;
    const mid = this.pt((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2);
    // drawn mirrored (a flipped picture): flipped across, then turned (flipped up and down is that, turned half round)
    const mirrored = !!m && m[0] * m[3] - m[1] * m[2] < 0;
    const rot = m ? Math.atan2(mirrored ? -m[1] : m[1], mirrored ? -m[0] : m[0]) / (Math.PI / 180) : 0;
    this.put({ kind: 'image', src: s.src, x: mid.x - w / 2, y: mid.y - h / 2, w, h, crop: s.crop, px: s.px, ...(radius > 0 ? { radius: radius * k.both } : {}), ...(Math.abs(rot) > 1e-9 ? { rot } : {}), ...(mirrored ? { flipH: true } : {}) });
  }
}

/**
 * Items cut to what is inside `edge`, a convex outline (its last point may repeat the first): fills
 * cut as areas, lines where they cross it. Null when a letter or a picture reaches outside it.
 */
export function cutToRound(items: Item[], edge: { x: number; y: number }[]): Item[] | null {
  type P = { x: number; y: number };
  // each side of the outline, with how far inside it a point is (positive inside, whichever way round the outline goes)
  let area = 0;
  for (let i = 0; i < edge.length; i++) { const p = edge[i], q = edge[(i + 1) % edge.length]; area += p.x * q.y - q.x * p.y; }
  const turn = Math.sign(area);
  if (!turn) return null;
  const sides: ((p: P) => number)[] = [];
  edge.forEach((p, i) => {
    const q = edge[(i + 1) % edge.length], l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l > 1e-9) sides.push((v) => (turn * ((q.x - p.x) * (v.y - p.y) - (q.y - p.y) * (v.x - p.x))) / l);
  });
  const mid = (p: P, q: P, a: number, b: number): P => { const t = a / (a - b); return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }; };
  const inside = (ps: P[]) => ps.every((p) => sides.every((far) => far(p) >= -1e-6));
  const out: Item[] = [];
  for (const it of items) {
    if (it.kind !== 'path') {
      const b = itemBounds([it]);
      if (b && !inside([{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }])) return null;
      out.push(it);
      continue;
    }
    // (nothing to cut: kept as it is, curves and all; a curve lies within its control points)
    if (inside(it.segs.flatMap((s): P[] => (s.k === 'Z' ? [] : s.k === 'C' ? [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s] : [s])))) { out.push(it); continue; }
    const segs: Seg[] = [];
    for (const { pts } of flatten(it.segs)) {
      if (it.stroke) {
        let last: P | null = null;
        for (let i = 1; i < pts.length; i++) {
          let p = pts[i - 1], q = pts[i], gone = false;
          for (const far of sides) {
            const a = far(p), b = far(q);
            if (a < 0 && b < 0) { gone = true; break; }
            if (a < 0) p = mid(p, q, a, b); else if (b < 0) q = mid(p, q, a, b);
          }
          if (gone) { last = null; continue; }
          if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1e-6) segs.push({ k: 'M', x: p.x, y: p.y });
          segs.push({ k: 'L', x: q.x, y: q.y });
          last = q;
        }
      } else {
        let poly: P[] = pts;
        for (const far of sides) {
          const next: P[] = [];
          poly.forEach((q, i) => {
            const p = poly[(i || poly.length) - 1], a = far(p), b = far(q);
            if ((a < 0) !== (b < 0)) next.push(mid(p, q, a, b));
            if (b >= 0) next.push(q);
          });
          poly = next;
        }
        if (poly.length > 2) pushAll(segs, [...poly.map((p, i): Seg => ({ k: i ? 'L' : 'M', x: p.x, y: p.y })), { k: 'Z' }]);
      }
    }
    if (segs.length) out.push({ ...it, segs });
  }
  return out;
}

/** The rectangle a path traces (one shape of straight lines along the axes), or null when it traces anything else. */
export function rectOf(segs: Seg[]): ClipBox | null {
  const pts: { x: number; y: number }[] = [];
  for (const [i, s] of segs.entries()) {
    if (s.k === 'Z') continue;
    if (s.k === 'C' || (s.k === 'M' && i > 0 && segs.slice(0, i).some((g) => g.k !== 'M'))) return null;
    pts.push({ x: s.x, y: s.y });
  }
  if (pts.length < 2) return null;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const xs: number[] = [], ys: number[] = [];
  for (const p of pts) {
    if (!xs.some((x) => near(x, p.x))) xs.push(p.x);
    if (!ys.some((y) => near(y, p.y))) ys.push(p.y);
  }
  if (xs.length > 2 || ys.length > 2) return null;
  // each step goes along an axis, back to the start too (a diagonal across the box isn't the box),
  // and it goes round every corner (two sides and a diagonal home make a triangle)
  const step = (a: { x: number; y: number }, b: { x: number; y: number }) => near(a.x, b.x) || near(a.y, b.y);
  for (let i = 1; i < pts.length; i++) if (!step(pts[i - 1], pts[i])) return null;
  if (!step(pts[pts.length - 1], pts[0])) return null;
  if (xs.length === 2 && ys.length === 2 && !xs.every((x) => ys.every((y) => pts.some((p) => near(p.x, x) && near(p.y, y))))) return null;
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

/** "italic bold 7.5px Arial, 'Liberation Sans', sans-serif" → its parts. */
export function parseFont(font: string): { size: number; family: string; bold: boolean; italic: boolean } {
  const m = /([\d.]+)px\s+(.*)/.exec(font);
  const size = m ? Number(m[1]) : 10;
  const family = (m?.[2] ?? 'Arial').split(',')[0].trim().replace(/^['"]|['"]$/g, '') || 'Arial';
  return { size, family, bold: /\bbold\b|\b[6-9]00\b/.test(font), italic: /\bitalic\b|\boblique\b/.test(font) };
}

/**
 * Colour as red, green, blue (0–255) and opacity (0–1), read as CSS Color 4 writes one
 * (css-color.ts colorChannels: #rgb to #rrggbbaa, CSS's color names, transparent, rgb() and
 * hsl()); null for anything else, such as an rgb() with its parts written in a way CSS doesn't
 * take, or a color that depends on where it is (currentcolor).
 */
export function readColor(c: string): { r: number; g: number; b: number; a: number } | null {
  const k = typeof c === 'string' ? colorChannels(c) : null;
  return k ? { r: k[0], g: k[1], b: k[2], a: k[3] } : null;
}

/** Colour as red, green, blue (0–255) and opacity (0–1). Unknown colours are black. */
export function parseColor(c: string): { r: number; g: number; b: number; a: number } {
  return readColor(c) ?? { r: 0, g: 0, b: 0, a: 1 };
}

/** Flatten a path to polylines (one per subpath), for dashing and for size. */
export function flatten(segs: Seg[], tol = 0.05): { pts: { x: number; y: number }[]; closed: boolean }[] {
  const out: { pts: { x: number; y: number }[]; closed: boolean }[] = [];
  let cur: { pts: { x: number; y: number }[]; closed: boolean } | null = null;
  for (const s of segs) {
    if (s.k === 'M') { cur = { pts: [{ x: s.x, y: s.y }], closed: false }; out.push(cur); continue; }
    if (!cur) continue;
    const last = cur.pts[cur.pts.length - 1];
    if (s.k === 'L') cur.pts.push({ x: s.x, y: s.y });
    else if (s.k === 'C') {
      const l = Math.hypot(s.x1 - last.x, s.y1 - last.y) + Math.hypot(s.x2 - s.x1, s.y2 - s.y1) + Math.hypot(s.x - s.x2, s.y - s.y2);
      const n = Math.max(2, Math.min(64, Math.ceil(Math.sqrt(l / tol))));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        cur.pts.push({
          x: u * u * u * last.x + 3 * u * u * t * s.x1 + 3 * u * t * t * s.x2 + t * t * t * s.x,
          y: u * u * u * last.y + 3 * u * u * t * s.y1 + 3 * u * t * t * s.y2 + t * t * t * s.y,
        });
      }
    } else if (s.k === 'Z') {
      cur.closed = true;
      cur.pts.push({ ...cur.pts[0] });
      cur = { pts: [{ ...cur.pts[0] }], closed: false };
      out.push(cur);
    }
  }
  return out.filter((p) => p.pts.length > 1);
}

/** Cut a path into dashes, as separate line pieces. */
export function dashed(segs: Seg[], pattern: number[]): Seg[] {
  let total = pattern.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return [...segs];
  const paths = flatten(segs);
  // (at most about 100,000 dashes: a damaged spacing of 1e-13 would cut a line into 1e13 of them,
  // so a very fine pattern is drawn coarser, as the dots of a fill are)
  let length = 0;
  for (const { pts } of paths) for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (length / total > 100000) {
    const k = length / total / 100000;
    pattern = pattern.map((x) => x * k);
    total *= k;
  }
  const out: Seg[] = [];
  for (const { pts } of paths) {
    let idx = 0, left = pattern[0], on = true, penDown = false;
    for (let i = 1; i < pts.length; i++) {
      let a = pts[i - 1];
      const b = pts[i];
      let segLen = Math.hypot(b.x - a.x, b.y - a.y);
      while (segLen > 1e-9) {
        const step = Math.min(left, segLen);
        const t = step / segLen;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (on) {
          if (!penDown) { out.push({ k: 'M', x: a.x, y: a.y }); penDown = true; }
          out.push({ k: 'L', x: p.x, y: p.y });
        }
        a = p;
        segLen -= step;
        left -= step;
        if (left <= 1e-9) {
          idx = (idx + 1) % pattern.length;
          left = pattern[idx];
          on = !on;
          penDown = false;
        }
      }
    }
  }
  return out;
}

/** Smallest box holding everything drawn (text boxes estimated from their font size). */
export function itemBounds(items: Item[]): { x1: number; y1: number; x2: number; y2: number } | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  let cut: ClipBox | undefined;
  // (a point of something cut off counts where the clip rectangle ends)
  const grow = (px: number, py: number) => {
    const x = cut ? Math.min(cut.x2, Math.max(cut.x1, px)) : px, y = cut ? Math.min(cut.y2, Math.max(cut.y1, py)) : py;
    if (x < x1) x1 = x; if (y < y1) y1 = y; if (x > x2) x2 = x; if (y > y2) y2 = y;
  };
  for (const it of items) {
    cut = it.clip;
    if (it.kind === 'text') {
      const w = it.widths.reduce((a, b) => a + b, 0);
      if (it.angle) {
        // turned text: its box turned about where it starts (an axis title reading upwards
        // reaches left of that point by its height, and a superscript in it further still)
        for (const p of turnedCorners({ x1: it.x, y1: it.y - it.size * 0.8, x2: it.x + w, y2: it.y + it.size * 0.25 }, { x: it.x, y: it.y }, -it.angle)) grow(p.x, p.y);
        continue;
      }
      grow(it.x, it.y - it.size * 0.8);
      grow(it.x + w, it.y + it.size * 0.25);
    } else if (it.kind === 'image') {
      if (it.rot) for (const p of turnedCorners({ x1: it.x, y1: it.y, x2: it.x + it.w, y2: it.y + it.h }, { x: it.x + it.w / 2, y: it.y + it.h / 2 }, it.rot)) grow(p.x, p.y);
      else { grow(it.x, it.y); grow(it.x + it.w, it.y + it.h); }
    } else {
      const pad = it.stroke ? it.stroke.width / 2 : 0;
      for (const s of it.segs) {
        if (s.k === 'Z') continue;
        grow(s.x - pad, s.y - pad); grow(s.x + pad, s.y + pad);
        if (s.k === 'C') { grow(s.x1, s.y1); grow(s.x2, s.y2); }
      }
    }
  }
  return x1 === Infinity ? null : { x1, y1, x2, y2 };
}

/**
 * `box` (what a picture shows) made bigger where a mitered corner's point, or the corner of a square line end, reaches past it: itemBounds counts a line half
 * its width around its points, and a sharp corner's point goes up to its limit times as far. The point is
 * (width / 2) / sin(angle / 2) from the corner, or cut off flat when that is past the limit (SVG 1.1, 11.4). The box
 * is given back as it was when every point is inside it already, as it is in an ordinary drawing.
 */
export function mitersInside<B extends { x1: number; y1: number; x2: number; y2: number }>(items: readonly Item[], box: B): B {
  let { x1, y1, x2, y2 } = box;
  for (const it of items) {
    if (it.kind !== 'path' || !it.stroke) continue;
    if (it.stroke.cap === 'square') squareEnds(it.segs, it.stroke.width / 2, it.clip, (px, py) => { if (px < x1) x1 = px; if (py < y1) y1 = py; if (px > x2) x2 = px; if (py > y2) y2 = py; });
    if (it.stroke.join !== 'miter') continue;
    const half = it.stroke.width / 2, limit = Math.max(1, it.stroke.miter ?? 10), cut = it.clip;
    /** The corner at (x, y) of a line arriving in direction `a` and leaving in direction `b`. */
    const corner = (x: number, y: number, a: Way | null, b: Way | null) => {
      if (!a || !b) return;
      // (the angle between the sides: the first turned round, and the second; its half's sine from their cosine)
      const sin = Math.sqrt(Math.max(0, (1 + a.x * b.x + a.y * b.y) / 2));
      const ox = a.x - b.x, oy = a.y - b.y, l = Math.hypot(ox, oy);
      if (!(sin * limit >= 1) || l < 1e-9) return;
      let px = x + (ox / l) * (half / sin), py = y + (oy / l) * (half / sin);
      if (cut) { px = Math.min(cut.x2, Math.max(cut.x1, px)); py = Math.min(cut.y2, Math.max(cut.y1, py)); }
      if (px < x1) x1 = px; if (py < y1) y1 = py; if (px > x2) x2 = px; if (py > y2) y2 = py;
    };
    // (where the line stands, how it arrived there, and how the line it is part of set out from its start)
    let x = 0, y = 0, sx = 0, sy = 0, came: Way | null = null, first: Way | null = null;
    for (const s of it.segs) {
      if (s.k === 'M') { x = sx = s.x; y = sy = s.y; came = first = null; continue; }
      const to = s.k === 'Z' ? { x: sx, y: sy } : s;
      // (a curve leaves towards its first control point and arrives from its last, or the next one along where they are the same)
      const leaves = s.k === 'C' ? way(x, y, s.x1, s.y1) ?? way(x, y, s.x2, s.y2) ?? way(x, y, s.x, s.y) : way(x, y, to.x, to.y);
      const arrives = s.k === 'C' ? way(s.x2, s.y2, s.x, s.y) ?? way(s.x1, s.y1, s.x, s.y) ?? way(x, y, s.x, s.y) : leaves;
      // (a piece of no length is no side: the one before it still leads here)
      if (leaves) { corner(x, y, came, leaves); first ??= leaves; came = arrives; }
      x = to.x; y = to.y;
      if (s.k === 'Z') { corner(x, y, came, first); came = first = null; }
    }
  }
  return x1 === box.x1 && y1 === box.y1 && x2 === box.x2 && y2 === box.y2 ? box : { ...box, x1, y1, x2, y2 };
}
type Way = { x: number; y: number };
/** The corners of a line's square ends (SVG 1.1, 11.4: each goes half the width past the end, and half to each side), told to `at`. */
function squareEnds(segs: readonly Seg[], half: number, cut: ClipBox | undefined, at: (x: number, y: number) => void): void {
  const end = (x: number, y: number, out: Way) => {
    for (const side of [-1, 1]) {
      const px = x + (out.x - side * out.y) * half, py = y + (out.y + side * out.x) * half;
      at(cut ? Math.min(cut.x2, Math.max(cut.x1, px)) : px, cut ? Math.min(cut.y2, Math.max(cut.y1, py)) : py);
    }
  };
  let x = 0, y = 0, sx = 0, sy = 0, first: Way | null = null, last: Way | null = null;
  const done = () => { if (first && last) { end(sx, sy, { x: -first.x, y: -first.y }); end(x, y, last); } first = last = null; };
  for (const s of segs) {
    if (s.k === 'M') { done(); x = sx = s.x; y = sy = s.y; continue; }
    // (a closed line has no ends)
    if (s.k === 'Z') { first = last = null; x = sx; y = sy; continue; }
    const c = s.k === 'C';
    first ??= (c ? way(x, y, s.x1, s.y1) ?? way(x, y, s.x2, s.y2) : null) ?? way(x, y, s.x, s.y);
    last = (c ? way(s.x2, s.y2, s.x, s.y) ?? way(s.x1, s.y1, s.x, s.y) : null) ?? way(x, y, s.x, s.y) ?? last;
    x = s.x; y = s.y;
  }
  done();
}
/** The direction from one point to another, 1 long; null when they are the same. */
function way(x: number, y: number, tx: number, ty: number): Way | null {
  const l = Math.hypot(tx - x, ty - y);
  return l > 1e-9 ? { x: (tx - x) / l, y: (ty - y) / l } : null;
}

/** A text item drawn by its outline (strokeText) over the same text just filled: left out where outlines can't be drawn. */
export function outlineOfPrevious(items: readonly Item[], i: number): boolean {
  const it = items[i], prev = items[i - 1];
  return it.kind === 'text' && !!it.stroke && prev?.kind === 'text' && !prev.stroke && prev.text === it.text && Math.abs(prev.x - it.x) < 1e-6 && Math.abs(prev.y - it.y) < 1e-6;
}
