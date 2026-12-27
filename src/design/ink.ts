// Ink: lines drawn with the Pen or the Highlighter, in the drawing and in the slide show. A line of
// ink is kept as a shape whose id holds its points (geo.ts, inkId), so it moves, resizes, copies,
// prints and saves as any shape does. It is ink only: never read as chemistry.

import type { Rect, Vec } from '../geom';
import type { Shape } from '../model';
import { INK_WIDEST, inkId, inkIdParts, isInkId, type GeoStep } from './geo';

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
export const INK_WIDTH_MIN = 0.25, INK_WIDTH_MAX = INK_WIDEST;
/** The transparency highlighter ink has unless set. */
export const HIGHLIGHT_CLEAR = 0.5;

export const SNAP_TIP = 'Snap to Text: the Highlighter colors the text, cells, or atoms and bonds in a drawing it is drawn over, as if you had selected and highlighted them. Anywhere else it draws freehand';

export const CONVERT_TIP = 'Convert Ink with AI: the AI model you linked reads the selected ink as structures, arrows and text. You see each one before it replaces the ink';

export const defaultInkLooks = (): InkLooks => ({
  pen: { color: '#111111', width: 1.5, transparency: 0 },
  highlighter: { color: HIGHLIGHT_COLORS[0], width: 12, transparency: HIGHLIGHT_CLEAR },
});

/** Ink kept on a document's pages or a sheet: the pen it was drawn with, where that isn't what its transparency (`clear`) says. */
export interface PageInkPen { clear?: number; pen?: InkPen }
const penByLook = (clear: number | undefined): InkPen => (Math.round((clear ?? 0) * 100) ? 'highlighter' : 'pen');
/** The pen such ink was drawn with: see-through ink is the Highlighter's unless it says otherwise. */
export const pagePenOf = (o: PageInkPen): InkPen => o.pen ?? penByLook(o.clear);
/** What such ink is given to say its pen: nothing where its transparency says it already. */
export const pagePenField = (pen: InkPen, clear: number | undefined): Pick<PageInkPen, 'pen'> => (pen === penByLook(clear) ? {} : { pen });
/** Its transparency changed, its pen as it was. */
export function pageInkClear<T extends PageInkPen>(o: T, clear: number): T {
  const { clear: _c, pen: _p, ...rest } = o;
  return { ...rest, ...(clear ? { clear } : {}), ...pagePenField(pagePenOf(o), clear) } as T;
}
/** The name such ink has in a file, which tells it from a line drawn in Office ("Ink 4", or "Highlighter ink 4" where its look doesn't say its pen). */
export const inkFileName = (o: PageInkPen, n: number): string => (o.pen ? `${o.pen === 'pen' ? 'Pen' : 'Highlighter'} ink ${n}` : `Ink ${n}`);
/** The pen a line of ink's name in a file says (undefined: its look says it); null for a name ink is never given. */
export function penOfFileName(name: string): InkPen | null | undefined {
  const m = /^(?:Ink|(Pen|Highlighter) ink) \d+$/.exec(name);
  return m ? (m[1] === 'Pen' ? 'pen' : m[1] ? 'highlighter' : undefined) : null;
}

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

/** Whether a line of ink was drawn with the Highlighter (by its name; renamed, by the pen kept then, or in an older file by being see-through). */
export const isHighlighterInk = (s: Shape): boolean => isInk(s) && (s.pen ? s.pen === 'highlighter' : s.name === 'Highlighter ink' || (s.name !== 'Ink' && !!s.transparency));

/** Whether a line of ink was drawn by hand (a crystal structure's or a diagram's own lines are ink too, under other names). */
export const isPenInk = (s: Shape | undefined): boolean => isInk(s) && (!!s!.pen || s!.name === 'Ink' || s!.name === 'Highlighter ink');

/** The names a crystal structure's own lines have (xray.ts): kept when it is ungrouped. */
const DRAWN_NAMES: ReadonlySet<string> = new Set(['Bond', 'Bond outline', 'Principal ellipse']);
/** Whether a shape is handwriting: pen ink drawn here or read from an Office file, whatever it was renamed to since. (The lines a diagram holds are left out where it is known: Editor.handwriting.) */
export const isHandwriting = (s: Shape): boolean => isInk(s) && !isHighlighterInk(s) && (!!s.pen || !DRAWN_NAMES.has(s.name ?? ''));

/**
 * Where new ink goes in the drawing order (Shape.stack, editor/stacking.ts, whose addInk places it
 * in a drawing with an order of its own). Pen ink goes over everything. A highlighter goes over the
 * pictures and shapes there and under the structures and text, which stay sharp, and which show in
 * programs that can't draw see-through colors. (Under a million: what a pasted drawing may hold.)
 */
export const INK_STACK: Record<InkPen, number> = { pen: 9e5, highlighter: 4e5 };

/** The box a line of ink takes, with room for its width. */
function inkBox(pts: Vec[], width: number): Rect {
  const r = width / 2 + 0.5;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  return { x1: x1 - r, y1: y1 - r, x2: x2 + r, y2: y2 + r };
}

/** The most points one line of ink is given (a file's ink is read with a few more: io/ink-xml.ts). */
const INK_POINTS = 40_000;

/** A stroke as a shape to keep on the page (null for one with no points). */
export function inkShape(s: Stroke): Omit<Shape, 'id'> | null {
  if (!s.pts.length) return null;
  // (a line drawn on and on keeps every second of its points, or third, so a file's ink always reads back)
  if (s.pts.length > INK_POINTS) { const n = Math.ceil(s.pts.length / (INK_POINTS - 1)), end = s.pts.length - 1; s = { ...s, pts: s.pts.filter((_, i) => i % n === 0 || i === end) }; }
  const box = inkBox(s.pts, s.width);
  const clear = s.transparency ?? (s.tool === 'highlighter' ? HIGHLIGHT_CLEAR : 0);
  return {
    kind: 'geo', geo: inkId(s.width, s.pts, box), ...box, filled: true, fillColor: s.color, color: s.color, lineWidth: 0,
    ...(clear ? { transparency: clear } : {}), name: s.tool === 'highlighter' ? 'Highlighter ink' : 'Ink',
    stack: INK_STACK[s.tool], z: INK_STACK[s.tool],
  };
}

/** A color a file gives ink, as the pens name it (a damaged file can hold anything there: black). */
export const inkColor = (c: unknown): string => (typeof c === 'string' && c ? c.toLowerCase() : '#000000');

/** The width and points of a line of ink kept as a shape, where it lies on the page (before any turn); null for any other shape. */
export function inkLine(s: Pick<Shape, 'kind' | 'geo' | 'x1' | 'y1' | 'x2' | 'y2' | 'flipH' | 'flipV'>): { width: number; pts: Vec[] } | null {
  if (!isInk(s)) return null;
  const key = `${s.x1},${s.y1},${s.x2},${s.y2},${s.flipH ? 1 : 0}${s.flipV ? 1 : 0}`;
  const had = lines.get(s);
  if (had && had.geo === s.geo && had.key === key) return had.line;
  const { width, rel } = inkIdParts(s.geo!);
  const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2), dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
  const line = { width, pts: rel.map((p) => ({ x: x + (s.flipH ? 1 - p.x : p.x) * dx, y: y + (s.flipV ? 1 - p.y : p.y) * dy })) };
  lines.set(s, { geo: s.geo!, key, line });
  return line;
}
/** The lines worked out (a page of handwriting is thousands, looked at again for every tile drawn and every move of the eraser). */
const lines = new WeakMap<object, { geo: string; key: string; line: { width: number; pts: Vec[] } }>();

/**
 * Whether a line of ink is drawn as just that, a round-ended line in one color, rather than as its
 * outline filled (one given a pattern, a gradient or an effect in another program or an older version).
 */
export const plainInk = (s: Shape): boolean => isInk(s) && !!s.filled && !INK_NOT.some((k) => s[k]);

/** The Office ink object a line of ink was read from, and which of its lines it is (from an id that ends in them: `ink:<width>:<points>:<object>/<line>`; io/inkml.ts). */
export function inkTag(geo: string): { key: string; k: number } | null {
  const at = geo.lastIndexOf(':'), cut = geo.lastIndexOf('/');
  return cut > at && at > 0 ? { key: geo.slice(at + 1, cut), k: Number(geo.slice(cut + 1)) } : null;
}

/** A line of ink's path (a dot as the shortest of lines, which its round ends make a dot). */
export function inkSteps(pts: Vec[]): GeoStep[] {
  if (!pts.length) return [];
  const still = pts.every((p) => Math.hypot(p.x - pts[0].x, p.y - pts[0].y) < 0.01);
  return still ? [['M', pts[0].x, pts[0].y], ['L', pts[0].x + 0.01, pts[0].y]] : pts.map((p, i): GeoStep => [i ? 'L' : 'M', p.x, p.y]);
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

/** What a line of ink never takes: the looks of a shape's fill and outline, and its effects. */
// duplicate-ok: the Format Painter's list also has what ink does take (color, transparency), and model.ts, which it imports, imports this file
const INK_NOT = ['fill', 'fill2', 'gradAngle', 'gradRadial', 'shadeSteps', 'pattern', 'patternColor', 'patternSize', 'patternTransparency', 'picFill', 'lineTransparency', 'dashed', 'dotted', 'bold',
  'shadow', 'shadowSize', 'shadowColor', 'shadowOpacity', 'shadowAngle', 'shadowBlur', 'shadowBetween', 'glow', 'softEdge', 'bevel', 'reflection'] as const satisfies readonly (keyof Shape)[];

/**
 * A change to a shape, as ink takes it: ink has one color and no outline, so its line color and its
 * fill color are the same one (Color, Fill and Outline all recolor it), its line width is the ink's,
 * and No Fill leaves it as it is, rather than there but unseen.
 */
export function inkPatch(s: Shape, patch: Partial<Shape>): Partial<Shape> {
  if (!isInk(s) || ('geo' in patch && patch.geo !== s.geo)) return patch;
  const out = { ...patch };
  // (its name says its pen until it is renamed: kept beside the new name then)
  if ('name' in patch && !s.pen && isPenInk(s) && patch.name !== s.name) out.pen = isHighlighterInk(s) ? 'highlighter' : 'pen';
  const color = 'fillColor' in patch && patch.fillColor !== s.fillColor ? patch.fillColor : 'color' in patch ? patch.color ?? '#000000' : undefined;
  if (color) { out.color = color; out.fillColor = color; } else { delete out.color; delete out.fillColor; }
  if (patch.filled === false) delete out.filled;
  for (const k of INK_NOT) if (out[k]) delete out[k];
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
