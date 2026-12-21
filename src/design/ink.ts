// Ink: lines drawn with the Pen or the Highlighter, in the drawing and in the slide show. A line of
// ink is kept as a shape whose id holds its points (geo.ts, inkId), so it moves, resizes, copies,
// prints and saves as any shape does. It is ink only: never read as chemistry.

import type { Rect, Vec } from '../geom';
import type { Shape } from '../model';
import { inkId, isInkId } from './geo';

/** A line of ink: drawn with the pen or highlighter, in its color and width (points), through points on the page. */
export interface Stroke { tool: 'pen' | 'highlighter'; color: string; width: number; pts: Vec[]; /** 0 to 1; left out, the tool's usual. */ transparency?: number }

export type InkPen = Stroke['tool'];
/** How a pen draws: its color, width in points and transparency (0 to 1). */
export interface InkLook { color: string; width: number; transparency: number }
export type InkLooks = Record<InkPen, InkLook>;

export const PEN_COLORS = ['#e53935', '#1e5bd8', '#2e8b57', '#111111', '#ffffff'];
export const HIGHLIGHT_COLORS = ['#ffeb3b', '#7cf27c', '#5ee0ff', '#ff8ad8'];
/** The thicknesses offered, in points: Office's pens and highlighters. */
export const INK_WIDTHS: Record<InkPen, number[]> = { pen: [0.75, 1, 1.5, 2.25, 3.5, 5], highlighter: [4, 6, 8, 12, 16, 24] };
export const INK_WIDTH_MIN = 0.25, INK_WIDTH_MAX = 100;
/** The transparency highlighter ink has unless set. */
export const HIGHLIGHT_CLEAR = 0.5;

export const defaultInkLooks = (): InkLooks => ({
  pen: { color: '#111111', width: 1.5, transparency: 0 },
  highlighter: { color: HIGHLIGHT_COLORS[0], width: 12, transparency: HIGHLIGHT_CLEAR },
});

const HEX = /^#[0-9a-f]{6}$/i;
/** Saved pens read back: anything missing or out of range is the usual. */
export function parseInkLooks(raw: unknown): InkLooks {
  const out = defaultInkLooks();
  if (!raw || typeof raw !== 'object') return out;
  for (const pen of ['pen', 'highlighter'] as const) {
    const v = (raw as Record<string, unknown>)[pen];
    if (!v || typeof v !== 'object') continue;
    const { color, width, transparency } = v as Record<string, unknown>;
    if (typeof color === 'string' && HEX.test(color)) out[pen].color = color.toLowerCase();
    if (typeof width === 'number' && width >= INK_WIDTH_MIN && width <= INK_WIDTH_MAX) out[pen].width = width;
    if (typeof transparency === 'number' && transparency >= 0 && transparency <= 0.95) out[pen].transparency = transparency;
  }
  return out;
}

/** Whether a shape is a line of ink. */
export const isInk = (s: Pick<Shape, 'kind' | 'geo'> | undefined): boolean => !!s && s.kind === 'geo' && isInkId(s.geo);

/** The box a line of ink takes, with room for its width. */
function inkBox(pts: Vec[], width: number): Rect {
  const r = width / 2 + 0.5;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  return { x1: x1 - r, y1: y1 - r, x2: x2 + r, y2: y2 + r };
}

/** A stroke as a shape to keep on the page (null for one with no points). */
export function inkShape(s: Stroke): Omit<Shape, 'id'> | null {
  if (!s.pts.length) return null;
  const box = inkBox(s.pts, s.width);
  const clear = s.transparency ?? (s.tool === 'highlighter' ? HIGHLIGHT_CLEAR : 0);
  return {
    kind: 'geo', geo: inkId(s.width, s.pts, box), ...box, filled: true, fillColor: s.color, color: s.color, lineWidth: 0,
    ...(clear ? { transparency: clear } : {}), name: s.tool === 'highlighter' ? 'Highlighter ink' : 'Ink',
  };
}

/** The width and points of a line of ink kept as a shape, where it lies on the page (before any turn); null for any other shape. */
export function inkLine(s: Pick<Shape, 'kind' | 'geo' | 'x1' | 'y1' | 'x2' | 'y2' | 'flipH' | 'flipV'>): { width: number; pts: Vec[] } | null {
  if (!isInk(s)) return null;
  const [, w = '', list = ''] = s.geo!.split(':');
  const n = list.split(',').map(Number);
  const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2), dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
  const pts: Vec[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) if (Number.isFinite(n[i]) && Number.isFinite(n[i + 1])) {
    const fx = n[i] / 10000, fy = n[i + 1] / 10000;
    pts.push({ x: x + (s.flipH ? 1 - fx : fx) * dx, y: y + (s.flipV ? 1 - fy : fy) * dy });
  }
  return { width: Math.max(0.1, Number(w) || 2), pts };
}

/** What gives a line of ink another width: the same points, in a box with room for it. */
export function inkWidthPatch(s: Shape, width: number): Partial<Shape> {
  // (as written, not mirrored: a flipped line keeps its flip)
  const was = inkLine({ ...s, flipH: false, flipV: false });
  if (!was?.pts.length || !(width > 0)) return {};
  const w = Math.max(INK_WIDTH_MIN, Math.min(INK_WIDTH_MAX, width));
  const box = inkBox(was.pts, w);
  return { geo: inkId(w, was.pts, box), ...box };
}

/**
 * A change to a shape, as ink takes it: ink has one color and no outline, so its line color and its
 * fill color are the same one (Color, Fill and Outline all recolor it), its line width is the ink's,
 * and No Fill leaves it as it is, rather than there but unseen.
 */
export function inkPatch(s: Shape, patch: Partial<Shape>): Partial<Shape> {
  if (!isInk(s) || ('geo' in patch && patch.geo !== s.geo)) return patch;
  const out = { ...patch };
  const color = 'fillColor' in patch && patch.fillColor !== s.fillColor ? patch.fillColor : 'color' in patch ? patch.color ?? '#000000' : undefined;
  if (color) { out.color = color; out.fillColor = color; } else { delete out.color; delete out.fillColor; }
  if (patch.filled === false) delete out.filled;
  if ('lineWidth' in patch) {
    delete out.lineWidth;
    if (patch.lineWidth) Object.assign(out, inkWidthPatch({ ...s, ...out }, patch.lineWidth));
  }
  return out;
}

/** Whether a line through points, `width` wide, passes within `tol` of a point. */
export function lineNear(pts: Vec[], width: number, p: Vec, tol: number): boolean {
  const d = tol + width / 2;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    if (Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) <= d) return true;
  }
  return false;
}

/** Whether a stroke passes within `tol` points of a point (for the eraser). */
export const strokeNear = (s: Stroke, p: Vec, tol: number): boolean => lineNear(s.pts, s.width, p, tol);

/**
 * The points a line needs to look the same to within `tol` (Ramer, Douglas and Peucker's way of
 * thinning a line: Computer Graphics and Image Processing 1972, 1, 244; Cartographica 1973, 10, 112).
 * A pen gives hundreds of points a second, most of them on the line between their neighbors.
 */
export function thinLine(pts: Vec[], tol: number): Vec[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo: [number, number][] = [[0, pts.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    const a = pts[i], dx = pts[j].x - a.x, dy = pts[j].y - a.y, L = dx * dx + dy * dy;
    let far = tol, at = -1;
    for (let k = i + 1; k < j; k++) {
      const t = L ? Math.max(0, Math.min(1, ((pts[k].x - a.x) * dx + (pts[k].y - a.y) * dy) / L)) : 0;
      const d = Math.hypot(a.x + dx * t - pts[k].x, a.y + dy * t - pts[k].y);
      if (d > far) { far = d; at = k; }
    }
    if (at > 0) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return pts.filter((_, i) => keep[i]);
}
