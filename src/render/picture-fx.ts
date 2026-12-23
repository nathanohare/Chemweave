// Picture Format: brightness and contrast, sharpening, recolouring, see-through, Remove
// Background and cutting a picture to a shape, as PowerPoint and Word do them. The picture's
// own data stays as it was; what is shown is worked out from it and kept, keyed by the settings,
// so a picture is only worked out again when a setting changes. The pixel work is plain
// functions on RGBA pixels (top row first), so it can be tested without a browser.

import type { BackgroundRemoval, PictureFx, Recolor } from '../model';
import { geoDef, GEO_BY_PRST, moveSteps, traceSteps, flipSteps } from '../design/geo';
import { canvasPictureUrl } from './canvas-url';
import { dataUrl, imageFor, loadImage, paintTurn, picturesDecoded } from './images';

type Px = Uint8ClampedArray | Uint8Array;

/** PowerPoint's sepia: black in the shadows to a warm light brown in the highlights. */
export const SEPIA_LIGHT = '#efdcbc';
/** Washout (PowerPoint's): much brighter, much less contrast. */
export const WASHOUT = { bright: 0.7, contrast: -0.7 };
/** How near a colour counts for Remove Background unless chosen. */
export const BG_TOL = 0.12;

/** Adjust values as they are kept (a:gd with a plain name and a `val` number): nothing else is written into a file. */
const ADJUST_GD = /^(<a:gd name="[A-Za-z0-9]{1,24}" fmla="val -?\d{1,10}"\/>){1,12}$/;

/** Is this text adjust values as `readAdjustGd` keeps them (safe to write)? */
export const isAdjustGd = (gd: unknown): gd is string => typeof gd === 'string' && ADJUST_GD.test(gd);

/** Settings worth showing: none of them left at their resting value. */
export function tidyFx(fx: PictureFx | undefined): PictureFx | undefined {
  if (!fx) return undefined;
  const out: PictureFx = {};
  const num = (v: number | undefined) => (v !== undefined && Number.isFinite(v) && Math.abs(v) > 1e-4 ? Math.max(-1, Math.min(1, v)) : undefined);
  const b = num(fx.bright), c = num(fx.contrast), s = num(fx.sharpen);
  if (b !== undefined) out.bright = b;
  if (c !== undefined) out.contrast = c;
  if (s !== undefined) out.sharpen = s;
  // (settings read from a file or a paste may be anything: each is kept only as the type it must be, a color as #rrggbb text)
  const recolor = soundRecolor(fx.recolor);
  if (recolor) out.recolor = recolor;
  if (typeof fx.alpha === 'number' && Number.isFinite(fx.alpha) && fx.alpha > 1e-4) out.alpha = Math.min(1, fx.alpha);
  if (isHex(fx.clear)) out.clear = fx.clear;
  const bg = soundBg(fx.bg);
  if (bg) out.bg = bg;
  if (typeof fx.shape === 'string' && fx.shape && fx.shape !== 'rect') out.shape = fx.shape;
  // (its adjust values, only for the shape they were read for, and only as plain `val` guides: they are written into a file)
  const adj = fx.shapeAdj;
  if (out.shape && adj && typeof adj === 'object' && adj.prst === out.shape && isAdjustGd(adj.gd)) out.shapeAdj = { prst: adj.prst, gd: adj.gd };
  return Object.keys(out).length ? out : undefined;
}

/** Whether a value is a color as the settings keep one: #rrggbb (or rrggbb). */
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v.trim());

/** A recolor that can be drawn and saved, or undefined: a known kind, with its level a number and its colors #rrggbb text. */
function soundRecolor(r: unknown): Recolor | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const o = r as Record<string, unknown>;
  if (o.kind === 'grey' || o.kind === 'sepia' || o.kind === 'washout') return { kind: o.kind };
  if (o.kind === 'bw') return typeof o.level === 'number' && Number.isFinite(o.level) ? { kind: 'bw', level: Math.max(0, Math.min(1, o.level)) } : { kind: 'bw' };
  if (o.kind === 'tint' && isHex(o.dark) && isHex(o.light)) return { kind: 'tint', dark: o.dark, light: o.light };
  return undefined;
}

/** A background removal that can be drawn, or undefined: its tolerance a number, its marks pairs of numbers. */
function soundBg(b: unknown): BackgroundRemoval | undefined {
  if (!b || typeof b !== 'object') return undefined;
  const o = b as Record<string, unknown>;
  const points = (v: unknown): [number, number][] | undefined => Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n))) ? v as [number, number][] : undefined;
  const out: BackgroundRemoval = {};
  if (typeof o.tol === 'number' && Number.isFinite(o.tol)) out.tol = o.tol;
  const keep = points(o.keep), drop = points(o.drop);
  if (keep) out.keep = keep;
  if (drop) out.drop = drop;
  return out;
}

/** Whether a picture's settings hide part of it (cut to a shape, background removed, a color made see-through). */
export function hidesPart(fx: PictureFx | undefined): boolean {
  // (a shape by a name this program doesn't know, from a newer version's file, counts: what it cuts away can't be told)
  const t = shownFx(fx);
  return !!(t?.shape || t?.bg || t?.clear);
}

/**
 * The settings that change how the picture looks: `tidyFx` without a shape that is the plain box itself
 * (a flowchart process, an action button), which cuts nothing off. The shape stays in the settings, to
 * be written back; the picture is shown and exported as the file it is, not made again for no change.
 */
export function shownFx(fx: PictureFx | undefined): PictureFx | undefined {
  const t = tidyFx(fx);
  if (!t?.shape || !plainBox(t.shape)) return t;
  const { shape: _shape, shapeAdj: _adj, ...rest } = t;
  return Object.keys(rest).length ? rest : undefined;
}

/** True when the picture is shown changed. */
export const hasFx = (fx: PictureFx | undefined): fx is PictureFx => !!shownFx(fx);

/**
 * Whether a picture is shown with its settings worked in. A chart never is, nor an equation: both are
 * drawn whole from what they hold, on screen, on a page and in every file, whatever settings (or crop)
 * are on them. The one test for it, so a chart is not cropped or changed in one place and not another.
 */
export const showsFx = (o: { fx?: PictureFx; chart?: unknown; math?: unknown }): boolean => !o.chart && !o.math && hasFx(o.fx);

/** The settings PowerPoint and Word keep worked into the picture itself (they can't redo them on the fly). */
export function bakedPart(fx: PictureFx | undefined): PictureFx | undefined {
  return tidyFx(fx && { sharpen: fx.sharpen, bg: fx.bg });
}

// ---------------------------------------------------------------- colours

/** #rrggbb as [r, g, b] (black when it can't be read). */
export function rgbOf(hex: string): [number, number, number] {
  const m = typeof hex === 'string' ? /^#?([0-9a-f]{6})$/i.exec(hex.trim()) : null;
  if (!m) return [0, 0, 0];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Lightness as Office's greyscale works it out. */
const luma = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

// ---------------------------------------------------------------- pixel work

/**
 * Brightness and contrast, in place, as Office draws a:lum (office sampler F-V-06): contrast
 * stretches round the middle grey by 128 / (128 - 127c) for more (c > 0) and (128 + 127c) / 128 for
 * less, with half the brightness added before it and half after, as Office does; LibreOffice's
 * way of showing Office's pictures as Office does (vcl, Bitmap::Adjust, its Office brightness),
 * where a steeper curve made pictures too strong (and Washout blank white).
 */
export function brightContrast(d: Px, bright = 0, contrast = 0): void {
  if (!bright && !contrast) return;
  const c = Math.max(-1, Math.min(1, contrast));
  const k = c >= 0 ? 128 / (128 - 127 * c) : (128 + 127 * c) / 128;
  const add = bright * 255;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = clamp255((v + add / 2 - 128) * k + 128 + add / 2);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
}

/** The colours changed as chosen, in place. */
export function recolor(d: Px, rc: Recolor): void {
  if (rc.kind === 'washout') { brightContrast(d, WASHOUT.bright, WASHOUT.contrast); return; }
  const tint = rc.kind === 'sepia' ? { dark: [0, 0, 0], light: rgbOf(SEPIA_LIGHT) } : rc.kind === 'tint' ? { dark: rgbOf(rc.dark), light: rgbOf(rc.light) } : null;
  const cut = rc.kind === 'bw' ? 255 * (rc.level ?? 0.5) : 0;
  for (let i = 0; i < d.length; i += 4) {
    const y = luma(d[i], d[i + 1], d[i + 2]);
    if (rc.kind === 'grey') {
      d[i] = d[i + 1] = d[i + 2] = y;
    } else if (rc.kind === 'bw') {
      d[i] = d[i + 1] = d[i + 2] = y >= cut ? 255 : 0;
    } else if (tint) {
      const t = y / 255;
      d[i] = tint.dark[0] + (tint.light[0] - tint.dark[0]) * t;
      d[i + 1] = tint.dark[1] + (tint.light[1] - tint.dark[1]) * t;
      d[i + 2] = tint.dark[2] + (tint.light[2] - tint.dark[2]) * t;
    }
  }
}

/** The whole picture made see-through by `amount` (0 to 1), in place. */
export function fade(d: Px, amount: number): void {
  if (amount <= 0) return;
  const k = 1 - Math.min(1, amount);
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] * k;
}

/** One colour (and colours within a few steps of it) made see-through, in place. Returns how many pixels. */
export function clearColour(d: Px, hex: string, tol = 10): number {
  const [r, g, b] = rgbOf(hex);
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(d[i] - r) <= tol && Math.abs(d[i + 1] - g) <= tol && Math.abs(d[i + 2] - b) <= tol && d[i + 3]) { d[i + 3] = 0; n++; }
  }
  return n;
}

/**
 * Each colour channel averaged over a 3 × 3 square (edges repeat), handed over a row at a time
 * (`each(y, row)`, the row's RGBA with the blurred colours) so only three rows are held, not two
 * copies of the whole picture. `each` may change rows of `d` up to and including `y`: the rows
 * still to be read are below it.
 */
function blurRows(d: Px, w: number, h: number, each: (y: number, row: Float32Array) => void): void {
  const stride = w * 4;
  const across = (y: number, into: Float32Array) => {
    const o = y * stride;
    for (let x = 0; x < w; x++) {
      const i = o + x * 4, l = o + Math.max(0, x - 1) * 4, r = o + Math.min(w - 1, x + 1) * 4;
      for (let k = 0; k < 3; k++) into[x * 4 + k] = (d[l + k] + d[i + k] + d[r + k]) / 3;
    }
  };
  // the rows above, at and below the one being worked out, blurred across
  let up = new Float32Array(stride), mid = new Float32Array(stride), down = new Float32Array(stride);
  const out = new Float32Array(stride);
  across(0, mid);
  up.set(mid);
  for (let y = 0; y < h; y++) {
    if (y + 1 < h) across(y + 1, down); else down.set(mid);
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) { const i = x * 4 + k; out[i] = (up[i] + mid[i] + down[i]) / 3; }
    each(y, out);
    const t = up; up = mid; mid = down; down = t;
  }
}

/** Sharper (amount up to 1, an unsharp mask) or softer (down to -1, blurred), in place. */
export function sharpen(d: Px, w: number, h: number, amount: number): void {
  if (!amount || w < 2 || h < 2) return;
  const k = amount > 0 ? amount * 2 : amount;
  const apply = (y: number, b: Float32Array) => {
    const o = y * w * 4;
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) { const i = o + x * 4 + c; d[i] = clamp255(d[i] + k * (d[i] - b[x * 4 + c])); }
    }
  };
  if (amount > 0) { blurRows(d, w, h, apply); return; }
  // softening goes further than one pass of the small blur: blurred once (in whole steps), then again
  const once = new Uint8ClampedArray(d.length);
  blurRows(d, w, h, (y, row) => once.set(row, y * w * 4));
  blurRows(once, w, h, apply);
}

/** A part of the picture in pixels: x0, y0 inclusive, x1, y1 exclusive. */
export interface PxRect { x0: number; y0: number; x1: number; y1: number }

/**
 * Remove Background, in place: the colours most common round the edge of `area` (the part of the
 * picture shown) are the background, and every pixel joined to them through colours near them
 * goes; so do those joined to a `drop` mark. Pixels joined to a `keep` mark stay. The edge
 * between what stays and what goes is softened by a pixel. Returns how many pixels went.
 */
export function removeBackground(d: Px, w: number, h: number, bg: BackgroundRemoval, area: PxRect = { x0: 0, y0: 0, x1: w, y1: h }): number {
  const tol = Math.max(0.005, Math.min(1, bg.tol ?? BG_TOL)) * 441.7;
  const x0 = Math.max(0, Math.floor(area.x0)), y0 = Math.max(0, Math.floor(area.y0));
  const x1 = Math.min(w, Math.ceil(area.x1)), y1 = Math.min(h, Math.ceil(area.y1));
  if (x1 - x0 < 1 || y1 - y0 < 1) return 0;
  const near = (i: number, r: number, g: number, b: number) => {
    const dr = d[i * 4] - r, dg = d[i * 4 + 1] - g, db = d[i * 4 + 2] - b;
    return dr * dr + dg * dg + db * db <= tol * tol;
  };
  // marks are fractions of the whole picture (as Office keeps them), kept inside the part shown
  const at = (fx: number, fy: number) => {
    const x = Math.max(x0, Math.min(x1 - 1, Math.floor(fx * w))), y = Math.max(y0, Math.min(y1 - 1, Math.floor(fy * h)));
    return y * w + x;
  };
  const n = w * h;
  // flood from seeds through pixels near each seed's own colour; `mark` says which flood got a pixel.
  // `ref` is the seed each pixel was reached from, or CLEAR for a see-through seed: that flood
  // only goes through see-through pixels, never into the picture's own colours (a transparent
  // pixel's colour is usually black, which would eat black ink next to it). One buffer serves
  // both floods: a flood only reads what it wrote itself.
  const CLEAR = -2;
  const ref = new Int32Array(n);
  const stack: number[] = [];
  const flood = (mark: Uint8Array, seeds: number[], stop: Uint8Array | null) => {
    for (const s of seeds) if (!mark[s] && !(stop && stop[s])) { mark[s] = 1; ref[s] = d[s * 4 + 3] < 8 ? CLEAR : s; stack.push(s); }
    while (stack.length) {
      const i = stack.pop()!;
      const from = ref[i], clear = from === CLEAR;
      const o = clear ? 0 : from * 4, r = d[o], g = d[o + 1], b = d[o + 2];
      const x = i % w, y = (i - x) / w;
      for (let t = 0; t < 4; t++) {
        let j: number;
        if (t === 0) { if (x <= x0) continue; j = i - 1; }
        else if (t === 1) { if (x >= x1 - 1) continue; j = i + 1; }
        else if (t === 2) { if (y <= y0) continue; j = i - w; }
        else { if (y >= y1 - 1) continue; j = i + w; }
        if (mark[j] || (stop && stop[j])) continue;
        if (d[j * 4 + 3] === 0 || (!clear && near(j, r, g, b))) { mark[j] = 1; ref[j] = from; stack.push(j); }
      }
    }
  };
  const keep = new Uint8Array(n);
  if (bg.keep?.length) flood(keep, bg.keep.map(([fx, fy]) => at(fx, fy)), null);
  // the background's colours: those that cover a good share of the edge
  const edge: number[] = [];
  for (let x = x0; x < x1; x++) { edge.push(y0 * w + x); if (y1 - 1 > y0) edge.push((y1 - 1) * w + x); }
  for (let y = y0 + 1; y < y1 - 1; y++) { edge.push(y * w + x0); if (x1 - 1 > x0) edge.push(y * w + x1 - 1); }
  const bins = new Map<number, number>();
  const bin = (i: number) => (d[i * 4 + 3] < 8 ? -1 : ((d[i * 4] >> 4) << 8) | ((d[i * 4 + 1] >> 4) << 4) | (d[i * 4 + 2] >> 4));
  for (const i of edge) bins.set(bin(i), (bins.get(bin(i)) ?? 0) + 1);
  const commonBins = [...bins].filter(([k, c]) => k >= 0 && c >= edge.length * 0.1).map(([k]) => k);
  const common = commonBins.map((k) => [((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8]);
  // and the mean color of the edge pixels in each of those bins: at a low tolerance pure white or
  // black, 7 or 8 levels from their bin's middle on each channel, are near no middle but near their
  // mean; an edge pixel that is near neither is not a seed, however low the tolerance
  const sums = new Map(commonBins.map((k) => [k, [0, 0, 0, 0]]));
  for (const i of edge) { const t = sums.get(bin(i)); if (t) { t[0] += d[i * 4]; t[1] += d[i * 4 + 1]; t[2] += d[i * 4 + 2]; t[3]++; } }
  for (const [r, g, b, c] of sums.values()) common.push([r / c, g / c, b / c]);
  const seeds = edge.filter((i) => d[i * 4 + 3] < 8 || common.some(([r, g, b]) => near(i, r, g, b)));
  for (const [fx, fy] of bg.drop ?? []) seeds.push(at(fx, fy));
  const gone = new Uint8Array(n);
  flood(gone, seeds, keep);
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (gone[i]) {
        if (d[i * 4 + 3]) count++;
        d[i * 4 + 3] = 0;
      }
    }
  }
  // a soft edge: what stays beside what went is half see-through
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (gone[i]) continue;
      const by = (x > x0 && gone[i - 1]) || (x < x1 - 1 && gone[i + 1]) || (y > y0 && gone[i - w]) || (y < y1 - 1 && gone[i + w]);
      if (by) d[i * 4 + 3] = Math.round(d[i * 4 + 3] * 0.6);
    }
  }
  return count;
}

/**
 * Every setting but the shape worked into the pixels, in place, in the order PowerPoint works
 * them: Remove Background and sharpening (kept in the picture), then the see-through colour,
 * brightness and contrast, the new colours and the see-through amount.
 */
export function applyFx(d: Px, w: number, h: number, fx: PictureFx, area?: PxRect, only?: 'baked' | 'live'): void {
  if (only !== 'live') {
    if (fx.bg) removeBackground(d, w, h, fx.bg, area);
    if (fx.sharpen) sharpen(d, w, h, fx.sharpen);
  }
  if (only === 'baked') return;
  if (fx.clear) clearColour(d, fx.clear);
  brightContrast(d, fx.bright ?? 0, fx.contrast ?? 0);
  if (fx.recolor) recolor(d, fx.recolor);
  if (fx.alpha) fade(d, fx.alpha);
}

// ---------------------------------------------------------------- the shapes

/** The shapes a picture can be cut to (Crop to Shape), by PowerPoint's names, with ours for them. */
export const PICTURE_SHAPES: { prst: string; name: string }[] = [
  { prst: 'rect', name: 'Rectangle' },
  { prst: 'roundRect', name: 'Rounded rectangle' },
  { prst: 'ellipse', name: 'Oval' },
  { prst: 'triangle', name: 'Triangle' },
  { prst: 'rtTriangle', name: 'Right triangle' },
  { prst: 'diamond', name: 'Diamond' },
  { prst: 'parallelogram', name: 'Parallelogram' },
  { prst: 'trapezoid', name: 'Trapezoid' },
  { prst: 'pentagon', name: 'Pentagon' },
  { prst: 'hexagon', name: 'Hexagon' },
  { prst: 'octagon', name: 'Octagon' },
  { prst: 'star5', name: 'Star' },
  { prst: 'plus', name: 'Cross' },
  { prst: 'heart', name: 'Heart' },
  { prst: 'cloud', name: 'Cloud' },
  { prst: 'chevron', name: 'Chevron' },
  { prst: 'homePlate', name: 'Pentagon arrow' },
  { prst: 'rightArrow', name: 'Right arrow' },
];

/** The library's shape for one of PowerPoint's preset names (null for a rectangle, or one we don't draw). */
export function shapeDef(prst: string | undefined): ReturnType<typeof geoDef> | null {
  if (!prst || prst === 'rect') return null;
  // (by the preset name, which for flowchart shapes and action buttons isn't the library's id: coordinators #874)
  const def = GEO_BY_PRST.get(prst);
  return def && def.prst === prst ? def : null;
}

/** Whether a preset shape's outline is its whole box, corner to corner, so a picture cut to it is the same picture. */
function plainBox(prst: string): boolean {
  let plain = plainBoxes.get(prst);
  if (plain === undefined) {
    const steps = shapeDef(prst)?.draw(100, 60).body.filter((s) => s[0] !== 'Z') ?? [];
    const corners = new Set(steps.map((s) => (s[0] === 'C' ? 'curve' : `${s[1]},${s[2]}`)));
    plain = steps.length <= 5 && corners.size === 4 && ['0,0', '100,0', '100,60', '0,60'].every((c) => corners.has(c))
      && steps.every((s, i) => i === 0 || s[1] === steps[i - 1][1] || s[2] === steps[i - 1][2]);
    plainBoxes.set(prst, plain);
  }
  return plain;
}
const plainBoxes = new Map<string, boolean>();

/**
 * The shapes to list for a picture (Crop to Shape): the usual ones, and the one it is cut to now when
 * that is another of the library's (a flowchart shape or an action button from a PowerPoint file), so
 * the list shows the shape it has.
 */
export function pictureShapesWith(now: string | undefined): { prst: string; name: string }[] {
  const def = now && !PICTURE_SHAPES.some((p) => p.prst === now) ? shapeDef(now) : null;
  // (named as Office names them: "Flowchart: Process", "Action Button: Home")
  const kind = def?.group === 'Flowchart' ? 'Flowchart: ' : def?.group === 'Action buttons' ? 'Action Button: ' : '';
  return def ? [...PICTURE_SHAPES, { prst: now!, name: kind + def.name }] : PICTURE_SHAPES;
}

/** True when a picture can be cut to PowerPoint's preset shape of this name. */
export const knownShape = (prst: string): boolean => prst === 'rect' || !!shapeDef(prst);

/** The outline of the shape a picture is cut to, on a canvas (or anything drawn like one), filling x, y, w, h (`flip`: the outline turned over in that box). */
export function traceShape(ctx: Parameters<typeof traceSteps>[0], prst: string, x: number, y: number, w: number, h: number, flip?: FxPicture['cutFlip']): boolean {
  const def = shapeDef(prst);
  if (!def) return false;
  traceSteps(ctx, moveSteps(flipSteps(def.draw(w, h).body, w, h, !!flip?.h, !!flip?.v), x, y));
  return true;
}

// ---------------------------------------------------------------- shown pictures

/** What a picture's showing depends on. */
export interface FxPicture {
  src?: string; fx?: PictureFx; crop?: { l: number; t: number; r: number; b: number }; px?: { w: number; h: number };
  /** Where it is shown, in points: a drawing's picture has corners, a Document's a size (`scale` percent of it). The shape it is cut to is drawn at these proportions. */
  x1?: number; y1?: number; x2?: number; y2?: number; w?: number; h?: number; scale?: number;
  /** Only the outline it is cut to is flipped, not the picture (the picture fill of a flipped design shape). */
  cutFlip?: { h?: boolean; v?: boolean };
}

/** The settings a design shape's picture fill is recorded with in a picture, PDF or copy: cut to PowerPoint's shape of that name (a rectangle, or a shape with no such name, isn't cut). */
export function picFillFx(geo: string | undefined, transparency = 0): PictureFx | undefined {
  const prst = geoDef(geo).prst, cut = prst && prst !== 'rect' ? prst : undefined, clear = Math.max(0, Math.min(1, transparency));
  return cut || clear ? { ...(cut ? { shape: cut } : {}), ...(clear ? { alpha: clear } : {}) } : undefined;
}

const byRatio = new Map<string, boolean>();
/**
 * Whether a shape's outline depends on the proportions it is drawn at (round corners, an arrow's head) rather
 * than stretching with its box (an ellipse, a triangle): drawn at two sizes and compared as parts of the box.
 */
function outlineByRatio(prst: string): boolean {
  let is = byRatio.get(prst);
  if (is === undefined) {
    const def = shapeDef(prst);
    const parts = (w: number, h: number) => (def?.draw(w, h).body ?? []).map((s) => s.map((v, i) => (i ? (v as number) / (i % 2 ? w : h) : v)));
    const a = parts(100, 100), b = parts(300, 100);
    is = a.length !== b.length || a.some((s, i) => s.length !== b[i].length || s.some((v, j) => (typeof v === 'number' ? Math.abs(v - (b[i][j] as number)) > 1e-6 : v !== b[i][j])));
    byRatio.set(prst, is);
  }
  return is;
}

/** The proportions (width over height) a picture is shown at, or null when they aren't known. */
function shownRatio(p: FxPicture): number | null {
  const w = p.x1 !== undefined && p.x2 !== undefined ? Math.abs(p.x2 - p.x1) : p.w;
  const h = p.y1 !== undefined && p.y2 !== undefined ? Math.abs(p.y2 - p.y1) : p.h;
  const k = w && h ? w / h : NaN;
  return Number.isFinite(k) && k > 0.001 && k < 1000 ? Number(k.toPrecision(3)) : null;
}

interface Made { canvas: HTMLCanvasElement; url?: string; /** The paint it was last used in (see `paintTurn`). */ used: number }
/**
 * Pictures worked out, by their data, then by their settings: both most recently used last, so
 * the oldest go first. What they hold together is kept under a number of pixels, not a number of
 * canvases (one large photo takes as much as many small pictures), and nothing used in the paint
 * going on now is let go, so a page or slide strip with many pictures doesn't redo them all on
 * every repaint.
 */
const made = new Map<string, Map<string, Made>>();
let held = 0;
/** About 256 MB of canvases. */
const KEEP_PIXELS = 64 * 1024 * 1024;
/** Versions kept of one picture (a slider makes one per step). */
const VERSIONS = 5;

const pixelsOf = (m: Made) => m.canvas.width * m.canvas.height;

/** A version's key: the size it is worked at (not the size asked for: a small picture is the same for any), its settings and crop, and the proportions it is shown at where its shape depends on them. */
function keyOf(p: FxPicture, fx: PictureFx, size: { w: number; h: number }): string {
  const c = p.crop;
  return `${size.w}x${size.h}|${JSON.stringify(fx)}|${c ? [c.l, c.t, c.r, c.b].join() : ''}${fx.shape && outlineByRatio(fx.shape) ? `|${shownRatio(p) ?? ''}` : ''}${p.cutFlip ? `|${p.cutFlip.h ? 'h' : ''}${p.cutFlip.v ? 'v' : ''}` : ''}`;
}

/** Biggest side a picture is worked on at (larger ones are shrunk first). */
const MAX_SIDE = 4096;
/**
 * The most a picture is worked at when it goes into an RTF or OpenDocument file (fxPng's `large`): a larger
 * photo keeps its resolution there, within what a canvas can hold (the same limits as ui/picture-scale.ts).
 */
export const EXPORT_FX_SIDE = 8192;
export const EXPORT_FX_PIXELS = 40_000_000;
/** The pixels a side a vector picture is worked at when nothing says how large it is shown: what imagePixels (images.ts) gives one for a PDF. */
const VECTOR_SIDE = 3000;
/** A vector picture is worked at this many dots per inch of the size it is shown at in a file, up to VECTOR_SIDE (twice what an EMF's pictures are kept to). */
const VECTOR_DPI = 600;
const isVector = (p: FxPicture) => /^data:image\/(svg|x-emf)/.test(p.src ?? '');
/** How a photo changed by its settings is saved: as a JPEG again, at this quality, when it was one. */
const JPEG_QUALITY = 0.92;

/**
 * The kind of file a picture with its settings worked in is saved as: JPEG for a JPEG whose settings
 * only change its colors or sharpness (a PNG of a photo is many times its size), else PNG, which can
 * hold what is see-through.
 */
function fxMime(p: FxPicture, fx: PictureFx): 'image/jpeg' | 'image/png' {
  return /^data:image\/jpe?g[;,]/i.test(p.src ?? '') && !hidesPart(fx) && !fx.alpha ? 'image/jpeg' : 'image/png';
}
/** The sides a picture is worked at for what it is drawn at, so a zoom works it out again only now and then. */
const SIDES = [512, 1024, 2048, MAX_SIDE];

/**
 * How many pixels a side of a picture's whole image must have where it is drawn `w` × `h` (the
 * part its crop leaves) at `scale` pixels to the unit: the larger of its width and height there.
 */
export function fxSideFor(w: number, h: number, scale: number, crop?: { l: number; t: number; r: number; b: number }): number {
  const c = crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const fw = Math.max(1e-3, 1 - c.l - c.r), fh = Math.max(1e-3, 1 - c.t - c.b);
  return Math.max((Math.abs(w) * scale) / fw, (Math.abs(h) * scale) / fh);
}

/** The longer side of the pixel size a picture was saved with (0 when it has none). */
const savedSide = (p: FxPicture) => { const n = Math.max(p.px?.w ?? 0, p.px?.h ?? 0); return Number.isFinite(n) ? n : 0; };

/**
 * The most pixels a side a picture is worked at for a file, of the `side` there may be: all of them for
 * a photo (its own pixels are the most it gets), and for a vector one those the size it is shown at needs
 * at VECTOR_DPI, so a small icon isn't worked (and saved) as nine million pixels.
 */
function fileSide(p: FxPicture, side: number): number {
  if (!isVector(p)) return side;
  const k = p.scale !== undefined && p.scale > 0 ? p.scale / 100 : 1;
  const w = p.x1 !== undefined && p.x2 !== undefined ? Math.abs(p.x2 - p.x1) : (p.w ?? 0) * k;
  const h = p.y1 !== undefined && p.y2 !== undefined ? Math.abs(p.y2 - p.y1) : (p.h ?? 0) * k;
  const need = w > 0 && h > 0 ? Math.min(VECTOR_SIDE, Math.ceil(fxSideFor(w, h, VECTOR_DPI / 72, p.crop))) : VECTOR_SIDE;
  return Math.min(side, Math.max(need, savedSide(p)));
}

/** The size a picture is worked on at, in pixels. */
function workSize(img: HTMLImageElement | HTMLCanvasElement | ImageBitmap, p: FxPicture, side: number, maxPixels = Infinity): { w: number; h: number } {
  let iw = (img as HTMLImageElement).naturalWidth || img.width || p.px?.w || 1;
  let ih = (img as HTMLImageElement).naturalHeight || img.height || p.px?.h || 1;
  // a vector picture (SVG, or a Windows metafile shown as one) has no pixels of its own: it is drawn at as
  // many as are asked for, up to what an export gives such a picture (imagePixels), or the pixels it was
  // saved with where those are more, so it stays sharp
  if (isVector(p)) {
    const k = Math.min(side, Math.max(VECTOR_SIDE, savedSide(p))) / Math.max(iw, ih);
    iw *= k; ih *= k;
  }
  const k = Math.min(1, side / Math.max(iw, ih), Math.sqrt(maxPixels / Math.max(1, iw * ih)));
  const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
  // (rounding up must not push a canvas past the most pixels it was limited to)
  return w * h > maxPixels ? { w: Math.max(1, Math.floor(iw * k)), h: Math.max(1, Math.floor(ih * k)) } : { w, h };
}

/** The picture worked out on a new canvas from its loaded image (at most `side` pixels a side). */
export function makeFxCanvas(img: HTMLImageElement | HTMLCanvasElement | ImageBitmap, p: FxPicture, fx: PictureFx, only?: 'baked' | 'live', side = MAX_SIDE, maxPixels = Infinity): HTMLCanvasElement {
  const { w, h } = workSize(img, p, side, maxPixels);
  return workOn(img, w, h, p, fx, only);
}

/** `img` drawn at w × h on a new canvas with the settings `only` says worked in. */
function workOn(img: CanvasImageSource, w: number, h: number, p: FxPicture, fx: PictureFx, only?: 'baked' | 'live'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  const cr = p.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const area = { x0: cr.l * w, y0: cr.t * h, x1: (1 - cr.r) * w, y1: (1 - cr.b) * h };
  const live = only === 'live' || (only === undefined && !bakedPart(fx));
  if (only === 'baked' || !live || fx.clear || fx.bright || fx.contrast || fx.recolor || fx.alpha) {
    const data = g.getImageData(0, 0, w, h);
    applyFx(data.data, w, h, fx, area, only);
    g.putImageData(data, 0, 0);
  }
  if (only !== 'baked' && fx.shape && shapeDef(fx.shape)) {
    // cut to the shape: only what is inside its outline (filling the part shown) stays
    g.globalCompositeOperation = 'destination-in';
    const aw = area.x1 - area.x0, ah = area.y1 - area.y0;
    // (a picture shown stretched is cut to the shape as it is shown, as its outline is: the shape is
    // drawn at the shown proportions and squeezed onto the pixels, so round corners stay round)
    const ratio = shownRatio(p), th = ratio ? aw / ratio : ah;
    const squeezed = ah > 0 && Math.abs(th / ah - 1) > 0.01;
    g.save();
    if (squeezed) { g.translate(area.x0, area.y0); g.scale(1, ah / th); }
    g.beginPath();
    if (squeezed) traceShape(g, fx.shape, 0, 0, aw, th, p.cutFlip); else traceShape(g, fx.shape, area.x0, area.y0, aw, ah, p.cutFlip);
    g.restore();
    g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}

/** Keep `m` as the newest version of `key` of the picture `mine` holds. */
function remember(mine: Map<string, Made>, key: string, m: Made): void {
  const old = mine.get(key);
  if (old) { held -= pixelsOf(old); mine.delete(key); }
  mine.set(key, m);
  held += pixelsOf(m);
}

/** Let the oldest versions go: past VERSIONS of one picture, then past KEEP_PIXELS in all (never one used in this paint). */
function forget(mine: Map<string, Made>, now: number): void {
  for (const [key, m] of mine) {
    if (mine.size <= VERSIONS) break;
    if (m.used === now) continue;
    mine.delete(key);
    held -= pixelsOf(m);
  }
  for (const [src, list] of made) {
    if (held <= KEEP_PIXELS) break;
    for (const [key, m] of list) {
      if (held <= KEEP_PIXELS) break;
      if (m.used === now) continue;
      list.delete(key);
      held -= pixelsOf(m);
    }
    if (!list.size) made.delete(src);
  }
}

/** A version of the picture, kept or worked out now; `make` works it out. */
function version(mine: Map<string, Made>, key: string, now: number, make: () => HTMLCanvasElement): Made {
  const got = mine.get(key);
  if (got) {
    // used now: last to be forgotten
    mine.delete(key);
    mine.set(key, got);
    got.used = now;
    return got;
  }
  const m: Made = { canvas: make(), used: now };
  remember(mine, key, m);
  return m;
}

function find(p: FxPicture, fx: PictureFx, side: number, maxPixels = Infinity): Made | null {
  if (typeof document === 'undefined' || !p.src) return null;
  const now = paintTurn();
  const img = imageFor(p.src);
  if (!img) return null;
  let mine = made.get(p.src);
  // used now, hit or miss: this picture is the last to be forgotten
  if (mine) made.delete(p.src);
  made.set(p.src, (mine ??= new Map()));
  const size = workSize(img, p, side, maxPixels);
  const key = keyOf(p, fx, size);
  if (mine.has(key)) return version(mine, key, now, () => mine.get(key)!.canvas);
  let m: Made;
  try {
    const baked = bakedPart(fx);
    if (baked) {
      // Remove Background and sharpening, worked out once and kept, with the quick settings
      // (brightness, contrast, colours, see-through, the shape) worked on a copy of it each time
      const b = version(mine, `baked|${keyOf(p, baked, size)}`, now, () => makeFxCanvas(img, p, baked, 'baked', side, maxPixels));
      // (with nothing else set, the kept one is the picture as shown)
      const more = Object.keys(fx).some((k) => k !== 'sharpen' && k !== 'bg');
      m = more ? version(mine, key, now, () => workOn(b.canvas, b.canvas.width, b.canvas.height, p, fx, 'live')) : b;
    } else m = version(mine, key, now, () => makeFxCanvas(img, p, fx, undefined, side, maxPixels));
  } catch {
    if (!mine.size) made.delete(p.src);
    return null;
  }
  forget(mine, now);
  return m;
}

/**
 * The picture as shown (a canvas the size it is worked at), or null when it is shown as it is or
 * hasn't loaded. `need` is how many pixels a side of the whole image is drawn at (see fxSideFor):
 * it is worked at the next of 512, 1024, 2048 or 4096 pixels a side, no larger than its own
 * image, so a picture shown small is quick and one shown large, exported or presented is sharp.
 * Left out, the largest.
 */
export function fxCanvas(p: FxPicture, need?: number): HTMLCanvasElement | null {
  const fx = shownFx(p.fx);
  if (!fx) return null;
  const side = need && Number.isFinite(need) ? SIDES.find((s) => s >= need) ?? MAX_SIDE : MAX_SIDE;
  return find(p, fx, side)?.canvas ?? null;
}

/**
 * Wait (up to `ms`) for the pictures among `pics` to load, so a PDF, print or exported picture
 * recorded right after shows them: with their effects (crop to shape, background removed) rather
 * than the plain image, or none, that fxSrc gives while one is still loading, and a plain picture not yet shown
 * on screen (another slide, a file Batch Convert opened) rather than the gray box drawn for one
 * still loading.
 */
export function fxPicturesReady(pics: Iterable<FxPicture | undefined>, ms?: number): Promise<void> {
  const srcs: string[] = [];
  for (const p of pics) if (p?.src) { imageFor(p.src); srcs.push(p.src); }
  return picturesDecoded(srcs, ms);
}

/**
 * The picture as shown, as a PNG data URL, or JPEG for a photo that was one (its own data when unchanged).
 * When its settings can't be worked in (its image not loaded yet, or a canvas the browser refuses to make or
 * write), it is its own data if they only change its look (recolored, brighter), and nothing if they hide
 * part of it, which would show whole.
 */
export function fxSrc(p: FxPicture): string | undefined {
  const fx = shownFx(p.fx);
  if (!fx || !p.src) return p.src;
  // for pictures in files and copies: at full size, or the screen's largest when a canvas that big can't be made or saved
  for (const [side, pixels] of [[EXPORT_FX_SIDE, EXPORT_FX_PIXELS], [MAX_SIDE, Infinity]]) {
    const m = find(p, fx, fileSide(p, side), pixels);
    if (m) m.url ??= canvasPictureUrl(m.canvas, fxMime(p, fx), JPEG_QUALITY) ?? undefined;
    if (m?.url) return m.url;
  }
  return hidesPart(fx) ? undefined : p.src;
}

/**
 * fxSrc for a picture given to someone (a file, a copy, a printout): nothing, rather than the whole
 * original, when its settings hide part of it (cut to a shape, background removed, a color made
 * see-through) and they can't be worked in now (its image timed out or failed to decode, or there is
 * no browser, as on the command line). The part hidden must never reach the file.
 */
export function fxSrcToShare(p: FxPicture): string | undefined {
  return fxSrc(p);
}

/**
 * The picture with only the settings `only` says worked in, as PNG bytes, once its image has loaded
 * (null with nothing to do). `large`: for the picture an RTF or OpenDocument file keeps (and no other
 * caller), a photo is worked at up to EXPORT_FX_SIDE pixels a side, not the screen's 4096; when a
 * canvas that big can't be made or saved, it is made again once at the usual size. A photo that was a
 * JPEG comes back as JPEG bytes then (see fxMime), which those files keep as they are.
 */
export async function fxPng(p: FxPicture, only?: 'baked' | 'live', opts: { large?: boolean } = {}): Promise<Uint8Array | null> {
  const fx = only === 'baked' ? bakedPart(p.fx) : shownFx(p.fx);
  if (!fx || !p.src || typeof document === 'undefined') return null;
  const img = await loadImage(p.src);
  const save = async (large: boolean): Promise<Uint8Array | null> => {
    const c = large ? makeFxCanvas(img, p, fx, only, fileSide(p, EXPORT_FX_SIDE), EXPORT_FX_PIXELS) : makeFxCanvas(img, p, fx, only, fileSide(p, MAX_SIDE));
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, opts.large ? fxMime(p, fx) : 'image/png', JPEG_QUALITY));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  };
  if (!opts.large) return save(false);
  try {
    const big = await save(true);
    if (big) return big;
  } catch { /* the large canvas could not be made: the usual size below */ }
  return save(false);
}

/**
 * The picture as shown, as a data URL, once loaded (for exports, which can wait). When its settings
 * can't be worked in it is its own image, unless `strict`: then it refuses, for a copy that must
 * never hold what a shape cut or a removed background hides (a picture copied on its own).
 */
export async function fxSrcAsync(p: FxPicture, strict = false): Promise<string | undefined> {
  if (!hasFx(p.fx) || !p.src) return p.src;
  const png = await fxPng(p).catch(() => null);
  if (png) return dataUrl(png, 'image/png');
  if (strict) throw new Error('its Picture Format settings could not be worked in, so it was not copied');
  return p.src;
}
