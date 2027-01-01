// Drawing a chart: on the sheet's canvas, or into a recording (VectorContext) that becomes an SVG
// or EMF picture for documents and slides. Everything is laid out in the chart's own pixels at
// 100%; the caller scales the canvas. Titles take simple sub- and superscripts: k_{obs}, s^{−1}.

import type { Chart, ChartAxis, CategoryPick, Series, SeriesData, MarkerShape } from '../sheet/chart';
import { niceTicks, logTicks, chartPalette, chartInk, CHART_TEXT, isXY, hasLevels, catTexts, pieShareFormat, sliceAngle, doughnutHole, comboAs, onSecondAxis, hasBubble, titleRunsOf, titleMarkup, textRuns, type MarkupRun, type TitleRun } from '../sheet/chart';
import type { Piece } from '../sheet/cell-text';
import { histogram, boxGroups } from '../sheet/chart-stats';
import { bandAt, drawDecomp, drawSankey, drawTreemap, type Pen } from './level-charts';
import { fitPoints, fitAt, polyTurns, fitEquation, fitResults, r2Text, Fit, FitKind } from '../sheet/fit';
import { fitEnergyUnit } from '../energy-unit';
import { cssFamily } from '../text/layout';
import { formatValue, generalNumber } from '../sheet/numfmt';
import { VectorContext, Item, Seg } from './vector';
import { itemsToSvg } from './svg';
import { pushAll } from '../io/min-max';

// smallest and largest of a series (Math.min(...xs) overflows the stack for very long ones)
const least = (xs: number[]) => xs.reduce((a, b) => (b < a ? b : a), Infinity);
const most = (xs: number[]) => xs.reduce((a, b) => (b > a ? b : a), -Infinity);

/** The most entries a pie chart's legend lists (one for each slice, up to this). */
export const PIE_LEGEND_MAX = 1000;

type Ctx = CanvasRenderingContext2D | VectorContext;
export interface Box { x: number; y: number; w: number; h: number }

/** What was drawn where, so the sheet can tell what a click lands on. */
export interface ChartHits {
  plot: Box;
  /** The boxes of fitted-line equations (dragged to move them). */
  fitLabels: { series: number; box: Box }[];
  /** The fitted lines worked out, one per series (null where none). */
  fits: (Fit | null)[];
  /** The parts a click can land on (on a dashboard, or a treemap or decomposition tree on a sheet). */
  parts?: ClickPart[];
}

export type { CategoryPick };

/**
 * A part of a chart that can be clicked, and the categories a click picks. `drill`, on a treemap or
 * a decomposition tree, is the chart's `path` once it is clicked: a treemap drilled into a box (or
 * back up to a step of its trail), a decomposition tree's node expanded (or closed up).
 */
export type ClickPart = { pick: CategoryPick; drill?: string[] } & (
  | { shape: 'rect'; x: number; y: number; w: number; h: number }
  | { shape: 'wedge'; cx: number; cy: number; r: number; /** The radius of a doughnut's hole, or of the ring inside this one. */ inner?: number; from: number; to: number }
  /** A Sankey band from x0 to x1, with its top and its bottom at each end (curving as level-charts.ts draws it). */
  | { shape: 'band'; x0: number; x1: number; top: [number, number]; bottom: [number, number] }
);

/** Is (x, y), in the chart's own pixels, on this part? */
function isOn(p: ClickPart, x: number, y: number): boolean {
  switch (p.shape) {
    case 'rect': return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
    case 'wedge': {
      const far = (x - p.cx) ** 2 + (y - p.cy) ** 2;
      if (far > p.r * p.r || far < (p.inner ?? 0) ** 2) return false;
      const turn = 2 * Math.PI;
      const a = (((Math.atan2(y - p.cy, x - p.cx) - p.from) % turn) + turn) % turn;
      return a <= p.to - p.from;
    }
    case 'band': {
      const edges = bandAt(p, x);
      return !!edges && y >= edges[0] && y <= edges[1];
    }
  }
}

/** The part of a chart a click at (x, y) lands on: the one drawn last, so nodes and bars win over bands. */
export function hitPart(hits: ChartHits, x: number, y: number): ClickPart | null {
  const parts = hits.parts ?? [];
  for (let i = parts.length - 1; i >= 0; i--) if (isOn(parts[i], x, y)) return parts[i];
  return null;
}

/** Do two picks name the same categories at the same levels? */
export function picksEqual(a: CategoryPick | undefined, b: CategoryPick | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((p, i) => p.level === b[i].level && p.value === b[i].value);
}
const TEXT = CHART_TEXT, AXIS = '#bfbfbf', GRID = '#e3e3e3';
export const CHART_FONT = 'Arial';

// ---------------------------------------------------------------- text with sub- and superscripts

type Run = MarkupRun;
export { textRuns };

/**
 * A fit's equation (y = 2e^0.5x, k = A·e^(−Ea/RT)) as markup: each power raised whole (e^{0.5x},
 * e^{−Ea/RT}), not only its first character, and any other _, ^ or \\ kept as it is.
 */
export function fitMarkup(eq: string): string {
  let out = '';
  for (let i = 0; i < eq.length; i++) {
    const ch = eq[i];
    if (ch === '\\' || ch === '_' || ch === '{' || ch === '}') { out += ch === '_' || ch === '\\' ? `\\${ch}` : ch; continue; }
    if (ch !== '^' || i + 1 >= eq.length) { out += ch === '^' ? '\\^' : ch; continue; }
    let end: number;
    let power: string;
    if (eq[i + 1] === '(') {
      // (a bracketed power: up to its closing bracket, the brackets left out once it is raised)
      let depth = 0;
      end = i + 1;
      // bounded: by the equation's length
      for (; end < eq.length; end++) { if (eq[end] === '(') depth++; else if (eq[end] === ')' && --depth === 0) break; }
      power = eq.slice(i + 2, Math.min(end, eq.length));
    } else {
      end = i + 1;
      // bounded: by the equation's length
      while (end < eq.length && !/[\s)·]/.test(eq[end])) end++;
      power = eq.slice(i + 1, end);
      end--;
    }
    if (!power || power.includes('}')) { out += '\\^'; continue; }
    out += `^{${power}}`;
    i = end;
  }
  return out;
}

interface TextOpts {
  size: number; bold?: boolean; color?: string; align?: 'left' | 'center' | 'right'; angle?: 0 | 90; family: string;
  /** A title's own runs, with bold and italic text (titleRunsOf): drawn in place of the markup's (lines joined by a space). */
  rich?: readonly TitleRun[] | null;
  /** Text as typed, with no markup (series names, categories and numbers from cells: only titles take k_{obs}). */
  plain?: boolean;
  /** Plain text that a cell shows with something lowered or raised, as the cell shows it (labelLook). */
  looks?: LabelLooks;
  /** The whole label a text cut short is of: it is drawn as that one is, not as another that starts the same. */
  of?: string;
  /** What is written after that label, its number: ' (42)'. */
  tail?: string;
}

/** How the cells show a drawing's labels, and what labels in brackets were found to be. */
interface LabelLooks { cells: Map<string, Piece[]>; inBrackets: Map<string, Piece[] | null> }

/** A title typed as markup (k_{obs}) as title runs. */
export function markupRuns(markup: string): TitleRun[] {
  return textRuns(markup).map((r) => ({ text: r.t, ...(r.pos === 'sub' ? { sub: true } : r.pos === 'sup' ? { sup: true } : {}) }));
}

/** A chart's titles in the same markup form used on Office import. */
export function chartTitles(c: Chart) {
  const title = (t?: string) => titleMarkup(markupRuns(t ?? ''));
  return { title: title(c.title), xTitle: title(c.x.title), yTitle: title(c.y.title), y2Title: title(c.y2?.title) };
}

/** A title's runs as its paragraphs (null for a title with no runs of its own). */
export function titleLines(runs: readonly TitleRun[] | null): TitleRun[][] | null {
  if (!runs) return null;
  const out: TitleRun[][] = [[]];
  for (const r of runs) if (r.text === '\n') out.push([]); else out[out.length - 1].push(r);
  const kept = out.filter((l) => l.some((r) => r.text));
  return kept.length ? kept : null;
}

const fontOf = (size: number, bold: boolean | undefined, family: string, italic?: boolean) => `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${family}`;

/** How a label's first letters are drawn, with the ellipsis they are cut short with; null for one drawn as it is. */
function cutLook(whole: Piece[] | null, letters: number): Piece[] | null {
  if (!whole) return null;
  let left = letters;
  const got = whole.flatMap((p) => { const t = p.text.slice(0, left); left -= t.length; return t ? [{ ...p, text: t }] : []; });
  return [...got, { text: '…', pos: 'base' }];
}

/**
 * How a label is drawn, as its cell shows it (KMnO₄): the label itself, or one in brackets after other words (a fitted line's in the legend); null for text as it is.
 */
function labelLook(s: string, { cells, inBrackets }: LabelLooks): Piece[] | null {
  const own = cells.get(s);
  if (own || !s.endsWith(')')) return own ?? null;
  const known = inBrackets.get(s);
  if (known !== undefined) return known;
  const at = s.indexOf(' ('), inner = at > 0 ? cells.get(s.slice(at + 2, -1)) : null;
  const got: Piece[] | null = inner ? [{ text: s.slice(0, at + 2), pos: 'base' }, ...inner, { text: ')', pos: 'base' }] : null;
  inBrackets.set(s, got);
  return got;
}

/** How plain text is drawn, as its cell shows it: a label, one cut short, or either with its number after it. */
function plainLook(text: string, { looks, of, tail = '' }: TextOpts): Piece[] | null {
  if (!looks?.cells.size) return null;
  const cut = text.endsWith('…'), after = tail !== '' && text.endsWith(tail);
  if (of === undefined || of === text || (!cut && !after)) return labelLook(text, looks);
  const whole = labelLook(of, looks);
  if (!whole) return null;
  const end: Piece = { text: tail, pos: 'base' };
  if (text === tail) return [end];
  if (!after) return cutLook(tail ? [...whole, end] : whole, text.length - 1);
  return [...(text === of + tail ? whole : cutLook(whole, text.length - tail.length - 1)!), end];
}

/** The pieces text is drawn in: its markup's, or a title's own runs with their looks. */
function pieces(text: string, o: TextOpts): (Run & { b?: boolean; i?: boolean; u?: boolean })[] {
  if (o.plain) {
    const look = plainLook(text, o);
    return look ? look.map((p) => ({ t: p.text, pos: p.pos, ...(p.italic ? { i: true } : {}) })) : [{ t: text, pos: 'base' }];
  }
  if (!o.rich) return textRuns(text);
  return o.rich.map((r) => (r.text === '\n' ? { t: ' ', pos: 'base' as const } : { t: r.text, pos: r.sub ? 'sub' as const : r.sup ? 'sup' as const : 'base' as const, b: r.bold, i: r.italic, u: r.underline }));
}

function measure(ctx: Ctx, text: string, o: TextOpts): number {
  let w = 0;
  for (const r of pieces(text, o)) {
    ctx.font = fontOf(r.pos === 'base' ? o.size : o.size * 0.7, r.b ?? o.bold, o.family, r.i);
    w += ctx.measureText(r.t).width;
  }
  return w;
}

/** The most labels measured to find the widest: of more, the widest by their letters' own widths. */
const MEASURED = 2000;
/** The width of the widest of some labels (at least `from`). */
function widestOf(ctx: Ctx, labels: string[], o: TextOpts, from = 0): number {
  let some = labels;
  if (labels.length > MEASURED) {
    const letters = new Map<string, number>();
    const about = (l: string): number => {
      let w = 0;
      for (const ch of l.slice(0, 1000)) {
        let one = letters.get(ch);
        if (one === undefined) letters.set(ch, (one = measure(ctx, ch, o)));
        w += one;
      }
      return w;
    };
    const wide = labels.map(about), widest = most(wide);
    some = [];
    // (letters set close together make a label a little narrower than they are apart)
    for (let i = 0; i < labels.length && some.length < MEASURED; i++) if (wide[i] >= widest * 0.98) some.push(labels[i]);
  }
  return some.reduce((m, l) => Math.max(m, measure(ctx, l, o)), from);
}

/** Text cut short with an ellipsis to fit `room` pixels ('' when not even one letter fits). */
function fitText(ctx: Ctx, s: string, room: number, o: TextOpts): string {
  if (measure(ctx, s, o) <= room) return s;
  let fits = 0, over = s.length;
  while (over - fits > 1) {
    const n = (fits + over) >> 1;
    if (measure(ctx, s.slice(0, n) + '…', { ...o, of: s }) <= room) fits = n; else over = n;
  }
  return fits ? s.slice(0, fits) + '…' : '';
}

/** Draw text with its baseline at y (for upward text, x is the baseline). Returns its width. */
function text(ctx: Ctx, s: string, x: number, y: number, o: TextOpts): number {
  if (!s) return 0;
  const w = measure(ctx, s, o);
  const start = o.align === 'center' ? -w / 2 : o.align === 'right' ? -w : 0;
  ctx.fillStyle = o.color ?? TEXT;
  let dx = start;
  for (const r of pieces(s, o)) {
    const size = r.pos === 'base' ? o.size : o.size * 0.7;
    const dy = r.pos === 'sub' ? o.size * 0.25 : r.pos === 'sup' ? -o.size * 0.38 : 0;
    ctx.font = fontOf(size, r.b ?? o.bold, o.family, r.i);
    if (o.angle === 90) {
      // the text frame turned a quarter anticlockwise: along the text is up the page
      if (ctx instanceof VectorContext) ctx.fillTextTurned(r.t, x + dy, y - dx, 90);
      else {
        ctx.save();
        ctx.translate(x + dy, y - dx);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(r.t, 0, 0);
        ctx.restore();
      }
    } else ctx.fillText(r.t, x + dx, y + dy);
    const rw = ctx.measureText(r.t).width;
    if (r.u && rw > 0) {
      // underlined (as Excel and PowerPoint draw a title's underline): a line under the baseline, in the text's color
      const off = o.size * 0.12, lw = Math.max(0.6, o.size * 0.06);
      ctx.save();
      ctx.setLineDash([]);
      ctx.strokeStyle = o.color ?? TEXT;
      ctx.lineWidth = lw;
      ctx.beginPath();
      if (o.angle === 90) { ctx.moveTo(x + off, y - dx); ctx.lineTo(x + off, y - dx - rw); } else { ctx.moveTo(x + dx, y + off); ctx.lineTo(x + dx + rw, y + off); }
      ctx.stroke();
      ctx.restore();
    }
    dx += rw;
  }
  return w;
}

// ---------------------------------------------------------------- axes

interface NumAxis {
  min: number; max: number; ticks: number[]; log: boolean; reverse: boolean; step: number;
  /** Where a value falls, 0 to 1 along the axis. */
  frac(v: number): number;
  label(v: number): string;
}

/** A number format that says something: not General. */
const saysHow = (f: string | undefined): string | undefined => (f && !/^general$/i.test(f) ? f : undefined);

/** Whether a number format's labels tell an axis's ticks apart, and show their even steps as even (dates and logarithmic axes have steps of their own). */
function labelsFit(ticks: readonly number[], format: string, log: boolean): boolean {
  const labels = ticks.map((v) => formatValue(v, format).text);
  if (new Set(labels).size !== labels.length) return false;
  if (log || /[dmyhs]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))) return true;
  const shown = labels.map((t) => {
    const number = /\d[\d,]*(?:\.\d+)?(?:E[+-]?\d+)?/i.exec(t);
    if (!number || /\d/.test(t.slice(number.index + number[0].length))) return NaN;
    return Number(number[0].replace(/,/g, '')) * (/[-−(]/.test(t.slice(0, number.index)) ? -1 : 1);
  });
  // (a label that is no plain number, a fraction's "2 1/2", says what it says)
  if (shown.some((v) => Number.isNaN(v))) return true;
  const step = (shown[shown.length - 1] - shown[0]) / (shown.length - 1);
  return shown.every((v, i) => Math.abs(v - shown[0] - i * step) <= Math.abs(step) * 1e-3);
}

/**
 * A value axis over the data's range. As in Excel, column, bar and area charts start at zero, and
 * other charts do too unless the numbers sit far from it. Set min, max or step win.
 */
export function numAxis(lo: number, hi: number, a: ChartAxis, zero: 'always' | 'auto', want = 5, /** The number format of the cells it shows, for an axis with none of its own. */ linked?: string): NumAxis {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  const log = !!a.log;
  let min: number, max: number, ticks: number[], step = 0;
  if (log) {
    const t = logTicks(a.min && a.min > 0 ? a.min : lo > 0 ? lo : 1, a.max && a.max > 0 ? a.max : hi > 0 ? hi : 10);
    min = a.min && a.min > 0 ? a.min : t.min;
    max = a.max && a.max > min ? a.max : t.max > min ? t.max : min * 10;
    ticks = t.ticks.filter((v) => v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9));
  } else {
    // (each end on its own: an automatic minimum still starts at zero when only the maximum is set, and the other way round)
    const dataLo = lo, dataHi = hi;
    if (a.min !== undefined) lo = a.min;
    else if (zero === 'always' || (dataLo > 0 && (dataHi - dataLo) / dataHi > 1 / 6)) lo = Math.min(dataLo, 0);
    if (a.max !== undefined) hi = a.max;
    else if (zero === 'always' || (dataHi < 0 && (dataHi - dataLo) / -dataLo > 1 / 6)) hi = Math.max(dataHi, 0);
    // (a set maximum at or below the minimum is no axis: up to the data's largest value instead, where that is above it)
    if (hi <= lo) hi = dataHi > lo ? dataHi : lo + (Math.abs(lo) || 1);
    const t = niceTicks(lo, hi, want, a.step);
    min = a.min ?? t.min;
    // a set maximum at or below the minimum can't make an axis: the range is widened as above
    max = a.max !== undefined && a.max > min ? a.max : t.max > min ? t.max : hi;
    step = t.step;
    ticks = t.ticks.filter((v) => v >= min - step * 1e-9 && v <= max + step * 1e-9);
  }
  const reverse = !!a.reverse;
  const frac = (v: number) => {
    const f = log ? (Math.log10(v) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))
      // (in halves where the axis runs over more than a number holds)
      : Number.isFinite(max - min) ? (v - min) / (max - min) : (v / 2 - min / 2) / (max / 2 - min / 2);
    return reverse ? 1 - f : f;
  };
  const decimals = step > 0 && step < 1 ? Math.ceil(-Math.log10(step) - 1e-9) : 0;
  // (the cells' format, where its labels tell the ticks apart and rounds none: not 0, 1, 1, 2 for steps of a half, or 0, 3, 5, 8, 10 for steps of 2.5)
  const ofCells = a.numFmt ? undefined : saysHow(linked);
  const fmt = saysHow(a.numFmt) ?? (ofCells && labelsFit(ticks, ofCells, log) ? ofCells : undefined);
  const label = (v: number) => {
    if (fmt) return formatValue(v, fmt).text;
    if (log || step >= 1 || step === 0) return generalNumber(v);
    const d = Math.max(decimals, decimalsIn(step));
    if (d <= 10) return v.toFixed(d);
    // a step this small is written by its size: ticks near zero in exponent form (1E-12, 2E-12), ticks far from it, where
    // the step is only the last digits (1.00000000001, 1.00000000002), in as many decimals as tell them apart (a double
    // holds about 15 digits)
    return Math.abs(v) < step * 1e3 ? generalNumber(v) : v.toFixed(Math.min(d, 15));
  };
  return { min, max, ticks, log, reverse, step, frac, label };
}

const decimalsIn = (v: number) => {
  // (a small step is written 1e-12 or 2.5e-7: the decimals are the mantissa's, moved by the exponent)
  const [m, e] = String(Number(v.toPrecision(10))).split('e');
  const i = m.indexOf('.');
  return Math.max(0, (i < 0 ? 0 : m.length - i - 1) - Number(e ?? 0));
};

// ---------------------------------------------------------------- shapes

/** Clip a segment to a box (Liang–Barsky); null when none of it is inside. */
export function clipSegment(x1: number, y1: number, x2: number, y2: number, b: Box): [number, number, number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy], q = [x1 - b.x, b.x + b.w - x1, y1 - b.y, b.y + b.h - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

/** The points of a line that are more than its picture can show: a line of fewer is drawn point by point. */
const THIN_FROM = 5000;
/** The steps to a pixel that a line in a vector picture is thinned to (about 1,000 to the inch, finer than any printer needs). */
const VECTOR_STEPS = 10;

/**
 * A line's points without those that make no difference: of a run of points in one column of the
 * screen's (or picture's) pixels, the first, the lowest, the highest and the last, in their order, cover what the
 * whole run covers. A gap (NaN) stays a gap. Only a canvas's own pixels count, so a line zoomed in on has more points.
 */
function thinned(ctx: Ctx, pts: [number, number][], dashed = false): [number, number][] {
  return byColumn(ctx, pts, 4, (i, end) => {
    // (a dashed line's dashes go by its length: only a run that goes one way throughout keeps that)
    if (dashed) for (const at of [0, 1]) {
      let up = false, down = false;
      for (let j = i + 1; j <= end; j++) { if (pts[j][at] > pts[j - 1][at]) up = true; else if (pts[j][at] < pts[j - 1][at]) down = true; }
      if (up && down) return null;
    }
    let low = i, high = i;
    for (let j = i + 1; j <= end; j++) { if (pts[j][1] < pts[low][1]) low = j; if (pts[j][1] > pts[high][1]) high = j; }
    const kept = [...new Set(low < high ? [i, low, high, end] : [i, high, low, end])].map((j) => pts[j]);
    // (nor a staircase, whose steps are longer than the straight way up them)
    if (dashed && lengthOf(pts, i, end) > 1.001 * lengthOf(kept, 0, kept.length - 1)) return null;
    return kept;
  });
}

/** The length of a line from one of its points to a later one. */
function lengthOf(pts: [number, number][], from: number, to: number): number {
  let sum = 0;
  for (let j = from + 1; j <= to; j++) sum += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
  return sum;
}

/** The points kept of a run under an area's edge. */
const EDGE_POINTS = 16;
/** The heights read along the line from one point to the next, for an edge that is cut off. */
const ALONG = 8;
/**
 * The same for the edge of an area: how much of a column of pixels it fills at each height is what shows, and that is told by
 * the run's heights in order of size, evenly spread over the column (a line's lowest and highest alone would fill it too far).
 * With the `plot` it is cut off at, by the heights along the line there, not only at its points: a high peak is over the edge for most of its width, a low one hardly.
 */
function thinnedEdge(ctx: Ctx, pts: [number, number][], plot?: Box): [number, number][] {
  return byColumn(ctx, pts, EDGE_POINTS, (i, end) => {
    let ys = pts.slice(i, end + 1).map((p) => p[1]);
    if (plot && ys.some((y) => y !== clampY(y, plot))) {
      const along: number[] = [];
      // budget: ALONG heights for each point of the run
      for (let j = 1; j < ys.length; j++) for (let k = 0; k < ALONG; k++) along.push(clampY(ys[j - 1] + ((ys[j] - ys[j - 1]) * (k + 0.5)) / ALONG, plot));
      ys = along;
    }
    ys.sort((a, b) => a - b);
    const x = pts[i][0], dx = (pts[end][0] - x) / (EDGE_POINTS - 1);
    return Array.from({ length: EDGE_POINTS }, (_, j) => [x + dx * j, ys[Math.round((j * (ys.length - 1)) / (EDGE_POINTS - 1))]] as [number, number]);
  });
}

/** Further off a plot than any slope can be told by: a value too large for its place to be a number is taken as there. */
const FAR = 1e9;

/** An area's edge cut off at the plot's top and bottom: it leaves the plot where it crosses them, not at its next point. */
function cutToPlot(pts: [number, number][], plot: Box): [number, number][] {
  const out: [number, number][] = [];
  pts.forEach(([x, y], j) => {
    const [x0, y0] = j ? pts[j - 1] : [x, y];
    if (Number.isFinite(y0) && Number.isFinite(y)) {
      const at = [plot.y, plot.y + plot.h].filter((edge) => (y0 - edge) * (y - edge) < 0).sort((a, b) => (y > y0 ? a - b : b - a));
      for (const edge of at) out.push([x0 + (x - x0) * ((edge - y0) / (y - y0)), edge]);
    }
    out.push([x, clampY(y, plot)]);
  });
  return out;
}

/** How many steps there are to one of the chart's pixels: the canvas's own, or those of a vector picture. */
function stepsOf(ctx: Ctx): number {
  const m = 'items' in ctx ? null : ctx.getTransform?.();
  // (turned, the columns would not be the screen's: thinned as finely as a vector picture)
  return m && !m.b && !m.c && m.a ? Math.abs(m.a) : Math.max(1, m ? Math.hypot(m.a, m.b) : 1) * VECTOR_STEPS;
}

/** Points with each run of more than `most` in one column of pixels put through `few` (its first and last places; null: kept as it is); a gap (NaN) stays one gap. */
function byColumn(ctx: Ctx, pts: [number, number][], most: number, few: (first: number, last: number) => [number, number][] | null): [number, number][] {
  if (pts.length < THIN_FROM) return pts;
  const k = stepsOf(ctx);
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length;) {
    const col = Math.floor(pts[i][0] * k);
    if (!Number.isFinite(col) || !Number.isFinite(pts[i][1])) {
      if (!out.length || Number.isFinite(out[out.length - 1][1])) out.push([NaN, NaN]);
      i++;
      continue;
    }
    let end = i;
    while (end + 1 < pts.length && Math.floor(pts[end + 1][0] * k) === col && Number.isFinite(pts[end + 1][1])) end++;
    const kept = end - i < most ? null : few(i, end);
    if (kept) for (const p of kept) out.push(p); else for (let j = i; j <= end; j++) out.push(pts[j]);
    i = end + 1;
  }
  return out;
}

/** A line through points (NaN points leave a gap), cut off at the edge of the box. */
function polyline(ctx: Ctx, all: [number, number][], box: Box, dashed = false): void {
  const pts = thinned(ctx, all, dashed);
  ctx.beginPath();
  let penX = NaN, penY = NaN;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    if (![ax, ay, bx, by].every(Number.isFinite)) continue;
    const c = clipSegment(ax, ay, bx, by, box);
    if (!c) continue;
    if (!(Math.abs(c[0] - penX) <= 0.01 && Math.abs(c[1] - penY) <= 0.01)) ctx.moveTo(c[0], c[1]);
    ctx.lineTo(c[2], c[3]);
    penX = c[2]; penY = c[3];
  }
  ctx.stroke();
}

/** Points along a smooth curve through points (Catmull–Rom), for smoothed lines. */
function smoothPoints(pts: [number, number][], from = 0, to = pts.length - 1): [number, number][] {
  const out: [number, number][] = [];
  for (let i = from; i < to; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    if (![p1, p2].every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) { out.push(p1, [NaN, NaN]); continue; }
    const q0 = Number.isFinite(p0[1]) ? p0 : p1, q3 = Number.isFinite(p3[1]) ? p3 : p2;
    for (let k = 0; k < 12; k++) {
      const t = k / 12, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(q0[0], p1[0], p2[0], q3[0]), f(q0[1], p1[1], p2[1], q3[1])]);
    }
  }
  if (pts.length) out.push(pts[to]);
  return out;
}

/** The points a smooth curve is made through at a time. */
const SMOOTHED_AT_ONCE = 5000;
/** A smooth curve through points as it is drawn: of a long one, a part at a time is made and thinned, so its twelve steps between points are never all held. */
function smoothLine(ctx: Ctx, pts: [number, number][], dashed: boolean): [number, number][] {
  if (pts.length <= SMOOTHED_AT_ONCE) return smoothPoints(pts);
  const out: [number, number][] = [];
  for (let from = 0; from < pts.length - 1; from += SMOOTHED_AT_ONCE) { // bounded: by the number of points, SMOOTHED_AT_ONCE at a time
    // (each part starts on the point the one before it ended on)
    if (from) out.pop();
    pushAll(out, thinned(ctx, smoothPoints(pts, from, Math.min(pts.length - 1, from + SMOOTHED_AT_ONCE)), dashed));
  }
  return out;
}

export function drawMarker(ctx: Ctx, shape: MarkerShape, x: number, y: number, size: number, color: string): void {
  if (shape === 'none' || !(size > 0)) return;
  const r = size / 2;
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (shape === 'square') ctx.rect(x - r, y - r, size, size);
  else if (shape === 'diamond') { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r * 1.25, y); ctx.lineTo(x, y + r * 1.25); ctx.lineTo(x - r * 1.25, y); ctx.closePath(); }
  else if (shape === 'triangle') { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.1, y + r * 0.8); ctx.lineTo(x - r * 1.1, y + r * 0.8); ctx.closePath(); }
  if (shape === 'cross') {
    ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash([]); ctx.stroke();
    return;
  }
  ctx.fillStyle = color;
  (ctx as CanvasRenderingContext2D).fill();
}

/**
 * Whether a series' next marker is to be drawn: all of a series of few points, and of a great many one for each half
 * pixel (or step of a vector picture), since one of the same color and size there hides the others (not of markers of a
 * pixel or two, which only together fill one).
 */
function markersApart(ctx: Ctx, points: number, size: number): (x: number, y: number) => boolean {
  if (points < THIN_FROM || size * stepsOf(ctx) < 3) return () => true;
  const k = stepsOf(ctx) * ('items' in ctx ? 1 : 2), had = new Set<number>();
  return (x, y) => {
    const at = Math.floor(x * k) * 1e7 + Math.floor(y * k);
    if (had.has(at)) return false;
    had.add(at);
    return true;
  };
}

/**
 * Upright and level strokes drawn together: as they are, or of a great many, those that lie over one another in one column
 * or row of pixels as one, which fills it as they do together (however thin each is).
 */
function strokes(ctx: Ctx, points: number): { up: (x: number, y0: number, y1: number) => void; along: (y: number, x0: number, x1: number) => void; done: () => void } {
  const up = (x: number, a: number, b: number) => { ctx.moveTo(x, a); ctx.lineTo(x, b); };
  const along = (y: number, a: number, b: number) => { ctx.moveTo(a, y); ctx.lineTo(b, y); };
  ctx.beginPath();
  if (points < THIN_FROM) return { up, along, done: () => ctx.stroke() };
  const k = stepsOf(ctx), width = ctx.lineWidth;
  type Lines = Map<number, { at: number; spans: [number, number][] }>;
  const ups: Lines = new Map(), alongs: Lines = new Map();
  const into = (lines: Lines) => (at: number, a: number, b: number) => {
    const n = Math.floor(at * k), had = lines.get(n);
    if (had) had.spans.push([a, b]); else lines.set(n, { at, spans: [[a, b]] });
  };
  const draw = (lines: Lines, line: typeof up, alone: boolean) => {
    for (const [n, { at, spans }] of lines) {
      if ((spans.length === 1) !== alone) continue;
      if (alone) { line(at, ...spans[0]); continue; }
      // (from the lower end of each to its upper, those that meet joined)
      const sorted = spans.map(([a, b]): [number, number] => (a < b ? [a, b] : [b, a])).sort((p, q) => p[0] - q[0]), mid = (n + 0.5) / k;
      let [a, b] = sorted[0];
      for (const [c, d] of sorted) {
        if (c > b + 1 / k) { line(mid, a, b); a = c; b = d; } else if (d > b) b = d;
      }
      line(mid, a, b);
    }
  };
  return {
    up: into(ups), along: into(alongs),
    done: () => {
      draw(ups, up, true); draw(alongs, along, true);
      ctx.stroke();
      ctx.lineWidth = Math.max(width, 1 / k);
      ctx.beginPath();
      draw(ups, up, false); draw(alongs, along, false);
      ctx.stroke();
      ctx.lineWidth = width;
    },
  };
}

const dashOf = (d: string | undefined): number[] => (d === 'dash' ? [6, 4] : d === 'dot' ? [1.5, 3] : []);

// ---------------------------------------------------------------- the chart

const SHORT_FIT: Record<FitKind, string> = {
  linear: 'Linear', poly2: 'Poly.', poly3: 'Poly.', poly4: 'Poly.', poly5: 'Poly.', poly6: 'Poly.', exp: 'Expon.', log: 'Log.', power: 'Power',
  order1: '1st order', order2: '2nd order', arrhenius: 'Arrhenius', eyring: 'Eyring', hammett: 'Hammett',
};

/** Charts that take fitted lines (as Excel gives trendlines to). */
const FITTED = new Set<Chart['kind']>(['scatter', 'line', 'column', 'bar', 'area', 'bubble']);

/** A histogram's one series as the counts in its bins, to be drawn as columns. */
export function histogramData(chart: Chart, data: SeriesData[]): SeriesData[] {
  const d = data[0];
  if (!d) return [];
  const h = histogram(d.ys, chart.bins);
  // (the bins are its categories now: the rows' outer category levels are not theirs)
  return [{ ...d, cats: h.labels, texts: undefined, catFmt: undefined, valueFmt: undefined, ys: h.counts, xs: h.counts.map((_, j) => j + 1), plus: undefined, minus: undefined, levels: undefined, fmts: undefined }];
}

/** An XY series' x values that have a y to go with them (where a fitted line starts and ends; a bubble with no size is not drawn, so it isn't reached for). */
function pairedXs(d: SeriesData): number[] {
  return d.xs.filter((x, j) => Number.isFinite(x) && Number.isFinite(d.ys[j]) && hasBubble(d, j));
}

/** The fitted line of each series (worked out once and shared by the drawing and the side panel). */
export function chartFits(chart: Chart, data: SeriesData[]): (Fit | null)[] {
  return chart.series.map((s, i) => {
    const d = data[i];
    // (x values that are words, digits typed as text too, stand at 1, 2, 3: a rate or a slope of those would be of no value in the cells)
    if (!s.fit || !d || d.words || !FITTED.has(chart.kind)) return null;
    const xs = isXY(chart.kind) ? d.xs : d.ys.map((_, j) => j + 1);
    // (a bubble that isn't drawn is no point of the line, so the line shown is that of the bubbles shown)
    const ys = d.sizes ? d.ys.map((y, j) => (hasBubble(d, j) ? y : NaN)) : d.ys;
    return fitPoints(s.fit.kind, xs, ys, s.fit.intercept, !!s.fit.celsius);
  });
}

interface LegendItem { name: string; color: string; kind: 'line' | 'box' | 'fit'; marker?: MarkerShape; dash?: number[]; line?: boolean }

/** Is the chart 100% stacked (columns, bars or areas, each category's stack as shares of its whole)? */
export const percentStacked = (chart: Chart): boolean => !!chart.stacked && !!chart.percent && (chart.kind === 'column' || chart.kind === 'bar' || chart.kind === 'area' || chart.kind === 'line');

/**
 * Where each point of a stacked column, bar or area chart ends on the value axis: the top of its piece of the
 * stack (on columns and bars positive and negative values stack apart, as the bars are drawn; an area's run on).
 */
function stackEnds(data: SeriesData[], ncat: number, kind: Chart['kind']): number[][] {
  const pos = new Array<number>(ncat).fill(0), neg = new Array<number>(ncat).fill(0);
  return data.map((d) => d.ys.map((v, j) => {
    if (kind === 'area') { pos[j] += Number.isFinite(v) ? v : 0; return pos[j]; }
    if (!Number.isFinite(v)) return v;
    if (v >= 0) { pos[j] += v; return pos[j]; }
    neg[j] += v; return neg[j];
  }));
}

/** Is the chart a stacked line chart (Excel's stacked and 100% stacked lines, each line over the ones before it)? */
export const stackedLines = (chart: Chart): boolean => !!chart.stacked && chart.kind === 'line';

/** Each series' values added to those of the series before it, category by category (a gap stays a gap): where stacked lines are drawn. */
export function stackLines(data: SeriesData[]): SeriesData[] {
  const run: number[] = [];
  return data.map((d) => ({ ...d, ys: d.ys.map((v, j) => (Number.isFinite(v) ? (run[j] = (run[j] ?? 0) + v) : v)) }));
}

/** What one series of a stacked line chart sits on: points along the categories (1 is the first), as logarithms where the axis is one and they all have one. */
interface StackBase { pts: [number, number][]; log: boolean }

/** How many stretches a long line is thinned to: more than a chart is pixels wide. */
const STRETCHES = 2000;

/**
 * The points of a line that show: all of them, or along a very long one the first, lowest, highest and last of each short
 * stretch, so its peaks stay. `value` gives a point's height and `point` the point listed.
 */
function peaksKept(n: number, value: (j: number) => number, point: (j: number) => [number, number]): [number, number][] {
  if (n <= 4 * STRETCHES) return Array.from({ length: n }, (_, j) => point(j));
  const out: [number, number][] = [];
  for (let k = 0; k < STRETCHES; k++) {
    const from = Math.floor((k * n) / STRETCHES), to = Math.floor(((k + 1) * n) / STRETCHES);
    let low = from, high = from;
    for (let j = from + 1; j < to; j++) { if (value(j) < value(low)) low = j; if (value(j) > value(high)) high = j; }
    for (const j of new Set([from, Math.min(low, high), Math.max(low, high), to - 1])) out.push(point(j));
  }
  return out;
}

/**
 * What each series with a fitted line sits on in a stacked line chart (null for the others): the values of the series
 * before it (what its own values are added to when it is drawn), as far as the longest series goes, joined as the line of
 * the series before it is, straight or smoothed (up to where that line ends), and on the axis it is drawn on. `reach`: how
 * far along the categories a series' fitted line goes; what is past it is not listed (one long series can have many short ones fitted beside it).
 * Along very many categories, only the points that show are listed (peaksKept).
 */
function stackBases(data: SeriesData[], wanted: (i: number) => boolean, reach: (i: number) => number, smooth: (i: number) => boolean, logAxis: boolean): (StackBase | null)[] {
  if (!data.some((_, i) => wanted(i))) return data.map(() => null);
  const run = new Array<number>(most([0, ...data.map((d) => d.ys.length)])).fill(0);
  return data.map((d, i) => {
    let base: StackBase | null = null;
    if (wanted(i)) {
      const log = logAxis && run.every((v) => v > 0);
      // (and three more points, which a smoothed line bends by)
      const far = Math.max(0, Math.min(run.length, Math.ceil(reach(i)) + 3));
      const end = i > 0 && smooth(i - 1) ? Math.min(far, data[i - 1].ys.length) : 0;
      const point = (j: number): [number, number] => [j + 1, log ? Math.log10(run[j]) : run[j]];
      const curve = end ? smoothPoints(Array.from({ length: end }, (_, j) => point(j))) : [];
      base = { pts: peaksKept(curve.length, (j) => curve[j][1], (j) => curve[j]).concat(peaksKept(far - end, (j) => run[end + j], (j) => point(end + j))), log };
    }
    d.ys.forEach((v, j) => { if (Number.isFinite(v)) run[j] += v; });
    return base;
  });
}

/** What a line's fitted curve sits on at the category x, between the points as the lines are drawn between them. */
function baseAt(on: StackBase | null, x: number): number {
  const base = on?.pts;
  if (!base?.length) return 0;
  const value = (v: number) => (on!.log ? 10 ** v : v);
  if (x <= base[0][0]) return value(base[0][1]);
  let lo = 0, hi = base.length - 1;
  if (x >= base[hi][0]) return value(base[hi][1]);
  // bounded: halves each time
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (base[m][0] <= x) lo = m; else hi = m; }
  const [a, b] = [base[lo], base[hi]];
  return value(a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
}

/**
 * Each value as its share of its category's whole, the sum of the category's values without their
 * signs (as Excel draws a 100% stacked chart); error amounts scaled with it. None of them when a series was left out
 * (SeriesData.cut): shares of a part of the whole would be wrong.
 */
export function percentData(data: SeriesData[]): SeriesData[] {
  if (data.some((d) => d.cut)) return data.map((d) => ({ ...d, ys: [] }));
  const n = Math.max(0, ...data.map((d) => d.ys.length));
  const whole = Array.from({ length: n }, (_, j) => data.reduce((t, d) => t + (Number.isFinite(d.ys[j]) ? Math.abs(d.ys[j]) : 0), 0));
  const share = (v: number, j: number) => (Number.isFinite(v) && whole[j] > 0 ? v / whole[j] : Number.isFinite(v) ? 0 : v);
  const scale = (xs: number[] | undefined) => xs?.map((v, j) => (whole[j] > 0 ? v / whole[j] : 0));
  return data.map((d) => ({ ...d, ys: d.ys.map(share), ...(d.plus ? { plus: scale(d.plus) } : {}), ...(d.minus ? { minus: scale(d.minus) } : {}) }));
}

/**
 * A 100% stacked chart's value axis: in percent unless given a format of its own, each of its
 * bounds and unit kept only where it is a share (0 to 1, as Excel keeps them): one set for the
 * values before the chart was made 100% would squash it. The same axis is drawn here and saved
 * (xlsx-chart.ts chartXml).
 */
export function percentAxis(a: ChartAxis): ChartAxis {
  const share = (v: number | undefined): v is number => v !== undefined && Math.abs(v) <= 1 + 1e-9;
  const { min, max, step, ...rest } = a;
  return { ...rest, numFmt: a.numFmt ?? '0%', ...(share(min) ? { min } : {}), ...(share(max) ? { max } : {}), ...(share(step) ? { step } : {}) };
}

/**
 * A log axis's range with room at its ends: a share of the decades the data spans, divided off and multiplied on, so
 * the bounds stay above zero (taken off linearly, a lower bound at or below zero sends the axis back to 1 and hides
 * points under 1). Bounds a log axis can't have (zero or less, not finite) are given back as they are, and so is an
 * end whose room would take it past the largest or smallest number: never infinite, zero or not-a-number ones.
 */
export function padLog(lo: number, hi: number, share: number): [number, number] {
  if (!(lo > 0) || !(hi > 0) || !Number.isFinite(lo) || !Number.isFinite(hi)) return [lo, hi];
  const f = Math.pow(10, (Math.log10(hi) - Math.log10(lo) || 1) * share);
  return [lo / f > 0 ? lo / f : lo, Number.isFinite(hi * f) ? hi * f : hi];
}

/**
 * Draw a chart, and say where its parts went. On a dashboard, `shown` is the same chart's data
 * with its own pick applied: the bars, slices, nodes and bands the pick leaves out are faded, the
 * rest drawn as usual, so the pick stands out as it does in PowerBI.
 */
export function drawChart(ctx: Ctx, chart: Chart, data0: SeriesData[], w: number, h: number, shown?: SeriesData[]): ChartHits {
  // a histogram is drawn as columns of the counts in its bins
  const raw = chart.kind === 'histogram' ? histogramData(chart, data0) : data0;
  // 100% stacked: each category's stack as shares of its whole (labels still say the values)
  const pct = percentStacked(chart);
  const missing = data0.some((d) => d.cut);
  const shares = pct ? percentData(raw) : raw;
  const data = stackedLines(chart) ? stackLines(shares) : shares;
  // (a stacked line chart's fitted lines are worked out from each series' own values, or its shares for 100%, as the chart
  // pane does; they are drawn on top of what the series before it add up to)
  const bases = stackedLines(chart) ? stackBases(shares, (i) => !!chart.series[i]?.fit, (i) => shares[i].ys.length + (chart.series[i].fit?.forward ?? 0), (i) => !!chart.series[i]?.smooth && chart.series[i].line !== false, !!chart.y?.log) : null;
  const lift = (i: number, x: number, y: number) => (bases ? y + baseAt(bases[i], x) : y);
  // (what a stacked line's fit sits on turns at each category, so the fit is worked out there as well as at its even steps)
  const turns = (i: number, a: number, b: number): number[] => (bases?.[i] ? bases[i].pts.map((p) => p[0]).filter((x) => x > a && x < b) : []);
  const family = chart.font ? `${cssFamily(chart.font)}, ${CHART_FONT}` : CHART_FONT;
  const fs = chart.fontSize ?? 12;
  const looks: LabelLooks = { cells: new Map(data0.flatMap((d) => [...(d.looks ?? [])])), inBrackets: new Map() };
  const ink = chartInk(chart);
  const opt = (size: number, more: Partial<TextOpts> = {}): TextOpts => ({ size, family, looks, color: ink, ...more });
  const kind = chart.kind;
  const fits = chartFits(chart, shares);

  // background and border
  ctx.setLineDash([]);
  if (chart.background !== 'none') { ctx.fillStyle = chart.background || '#ffffff'; ctx.fillRect(0, 0, w, h); }
  if (chart.border !== false) { ctx.strokeStyle = '#d9d9d9'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, w - 1, h - 1); }

  const pad = 10;
  let top = pad, bottom = h - pad, left = pad, right = w - pad;

  if (chart.title) {
    const ts = chart.titleSize ?? fs * 1.4;
    // each paragraph of the title on a line of its own, as Excel draws it
    const lines = titleLines(titleRunsOf(chart.title, chart.titleRuns));
    if (!lines) text(ctx, chart.title, w / 2, top + ts * 0.9, opt(ts, { align: 'center' }));
    else lines.forEach((line, k) => text(ctx, titleMarkup(line), w / 2, top + ts * 0.9 + k * ts * 1.2, opt(ts, { align: 'center', rich: line })));
    top += ts * 1.3 + 4 + ((lines?.length ?? 1) - 1) * ts * 1.2;
  }

  if (missing) {
    text(ctx, fitText(ctx, 'Some series have too much data to show.', w - 2 * pad, opt(fs * 0.85, { plain: true })), w / 2, bottom - fs * 0.15, opt(fs * 0.85, { align: 'center', plain: true }));
    bottom -= fs * 1.3;
  }

  // legend
  const legend: LegendItem[] = [];
  if (kind === 'pie') {
    const pal = chartPalette(chart);
    // (no more entries than could be seen: a pie of a few hundred thousand rows has as many categories)
    // (a doughnut's rings share their colors: the ring with the most slices names them all)
    const named = doughnutHole(chart) === undefined ? data[0] : data.reduce<SeriesData | undefined>((m, d) => (m && m.cats.length >= d.cats.length ? m : d), undefined);
    (named ? catTexts(named) : []).slice(0, PIE_LEGEND_MAX).forEach((c, i) => legend.push({ name: c || String(i + 1), color: pal[i % pal.length], kind: 'box' }));
  } else if (!hasLevels(kind)) {
    data.forEach((d, i) => {
      const s = chart.series[i];
      const lineLike = kind === 'scatter' || kind === 'line' || kind === 'bubble' || (kind === 'radar' && !chart.filled) || (kind === 'combo' && comboAs(s, i) === 'line');
      const sticks = kind === 'scatter' && !!s.sticks;
      const joined = kind === 'line' || kind === 'radar' || kind === 'combo';
      legend.push({ name: d.name, color: d.color, kind: lineLike ? 'line' : 'box', marker: lineLike ? kind === 'bubble' ? 'circle' : s.marker ?? (kind === 'scatter' && !sticks ? 'circle' : 'none') : undefined, dash: dashOf(s.dash), line: kind === 'bubble' ? false : joined ? s.line !== false : !!s.line || sticks });
    });
    chart.series.forEach((s, i) => {
      if (s.fit && fits[i] && s.fit.legend !== false) legend.push({ name: `${SHORT_FIT[s.fit.kind]} (${data[i].name})`, color: s.fit.color ?? s.fit.themeColor ?? data[i].color, kind: 'fit' });
    });
  }
  const sw = 22; // legend key width
  if (chart.legend !== 'none' && legend.length) {
    // (an entry takes no more than the room the legend has, its name cut short to fit: a long one ran off the chart)
    const entryRoom = chart.legend === 'right' ? w * 0.4 : Math.max(sw + 6, right - left);
    const names = legend.map((l) => fitText(ctx, l.name, entryRoom - sw - 6, opt(fs, { plain: true })));
    const widths = names.map((n, i) => measure(ctx, n, opt(fs, { plain: true, of: legend[i].name })) + sw + 6);
    const rowH = fs * 1.5;
    if (chart.legend === 'right') {
      const lw = most(widths);
      const lh = rowH * legend.length;
      const lx = right - lw;
      let ly = Math.max(top, top + (bottom - top - lh) / 2);
      legend.forEach((l, i) => { legendKey(ctx, l, lx, ly + rowH / 2, sw); text(ctx, names[i], lx + sw + 6, ly + rowH / 2 + fs * 0.35, opt(fs, { plain: true, of: l.name })); ly += rowH; });
      right = lx - 10;
    } else {
      // rows of entries, centred
      const rows: { items: number[]; w: number }[] = [{ items: [], w: 0 }];
      legend.forEach((_, i) => {
        const r = rows[rows.length - 1];
        if (r.items.length && r.w + widths[i] + 12 > right - left) rows.push({ items: [i], w: widths[i] });
        else { r.items.push(i); r.w += widths[i] + (r.items.length > 1 ? 12 : 0); }
      });
      const lh = rows.length * rowH;
      let ly = chart.legend === 'top' ? top : bottom - lh;
      for (const r of rows) {
        let lx = (left + right) / 2 - r.w / 2;
        for (const i of r.items) { legendKey(ctx, legend[i], lx, ly + rowH / 2, sw); text(ctx, names[i], lx + sw + 6, ly + rowH / 2 + fs * 0.35, opt(fs, { plain: true, of: legend[i].name })); lx += widths[i] + 12; }
        ly += rowH;
      }
      if (chart.legend === 'top') top += lh + 4; else bottom -= lh + 4;
    }
  }

  const space = { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };
  if (kind === 'pie') return drawPie(ctx, chart, data, space, fs, family, shown);
  if (hasLevels(kind)) {
    const pen: Pen = {
      // node and level names come from cells: drawn as typed, with no markup
      write: (s, x, y, size, style = {}) => text(ctx, s, x, y, opt(size, { ...style, plain: true })),
      width: (s, size, style = {}) => measure(ctx, s, opt(size, { ...style, plain: true })),
    };
    const draw = kind === 'sankey' ? drawSankey : kind === 'treemap' ? drawTreemap : drawDecomp;
    return { plot: space, fitLabels: [], fits: [], parts: draw(ctx, pen, chart, data, space, shown) };
  }
  if (kind === 'radar') return drawRadar(ctx, chart, data, { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) }, opt);

  // value ranges
  const horizontal = kind === 'bar';
  const xy = isXY(kind);
  const combo = kind === 'combo';
  const boxes = kind === 'box' ? boxGroups(data.map((d) => (d.levels?.length ? { cats: labelPaths(d.cats, d.levels).map(pathKey), ys: d.ys } : d)), chart.series.some((s) => !!s.x), chart.boxes) : null;
  /** Series drawn as columns (or bars), and which of them each is. */
  const isBar = (i: number) => kind === 'column' || kind === 'bar' || kind === 'histogram' || (combo && comboAs(chart.series[i], i) === 'column');
  const barNo = data.map((_, i) => data.slice(0, i).filter((__, k) => isBar(k)).length);
  const nBars = Math.max(1, data.filter((_, i) => isBar(i)).length);
  /** Series measured on the second value axis (combo charts). */
  const onRight = (i: number) => combo && onSecondAxis(chart.series[i], i);
  const anyRight = data.some((_, i) => onRight(i));
  const ncat = boxes ? boxes.cats.length : Math.max(0, ...data.map((d) => d.ys.length));
  const lim = { l: [Infinity, -Infinity], r: [Infinity, -Infinity] };
  let xlo = Infinity, xhi = -Infinity;
  // (a log axis has no place for zero or a negative value: they must not pull its range down to the 1 it falls back to)
  const logSide = { l: !!(horizontal ? chart.x : chart.y).log, r: !!chart.y2?.log };
  const grow = (v: number, side: 'l' | 'r' = 'l') => { const L = lim[side]; if (Number.isFinite(v) && (v > 0 || !logSide[side])) { if (v < L[0]) L[0] = v; if (v > L[1]) L[1] = v; } };
  const growY = (v: number) => grow(v);
  const growX = (v: number) => { if (Number.isFinite(v) && (v > 0 || !chart.x.log)) { if (v < xlo) xlo = v; if (v > xhi) xhi = v; } };
  // a bar whose end is an exact power of ten would sit on the log axis's lowest tick and have no height: when the axis
  // minimum is automatic (not set by hand) it starts a power of ten lower, as Excel's does, so the bar shows
  const startBelowPower = (side: 'l' | 'r' = 'l') => {
    const lowest = lim[side][0], set = side === 'r' ? chart.y2?.min : (horizontal ? chart.x : chart.y).min;
    if (logSide[side] && !(set && set > 0) && Number.isFinite(lowest) && lowest > 0 && Math.abs(Math.log10(lowest) - Math.round(Math.log10(lowest))) < 1e-9) grow(lowest / 10, side);
  };
  const stackable = chart.stacked && (kind === 'column' || kind === 'bar' || kind === 'area');
  // (an XY point with no x or y of its own, one a log axis has no place for, or a bubble with no size above 0, isn't drawn, so it stretches neither axis)
  const placed = (d: SeriesData, j: number): boolean => !xy || (Number.isFinite(d.xs[j]) && Number.isFinite(d.ys[j]) && (!chart.x.log || d.xs[j] > 0) && (!logSide.l || d.ys[j] > 0) && (kind !== 'bubble' || (!!d.sizes && hasBubble(d, j))));
  if (stackable) {
    for (let j = 0; j < ncat; j++) {
      let pos = 0, neg = 0;
      // (an area's edges run on from one another, a negative value taking the next edge down: stackEnds)
      if (kind === 'area') { growY(0); for (const d of data) { const v = d.ys[j]; pos += Number.isFinite(v) ? v : 0; growY(pos); } continue; }
      // (on a log axis each piece's end too: the axis can't start at 0, so it must reach down to the first piece's top)
      for (const d of data) { const v = d.ys[j]; if (Number.isFinite(v)) { if (v >= 0) pos += v; else neg += v; if (logSide.l) growY(pos); } }
      growY(pos); growY(neg);
    }
    // (an error bar stands on the end of its piece of the stack, as it is drawn (endOf): the axis reaches its ends too)
    const tops = stackEnds(data, ncat, kind);
    data.forEach((d, i) => d.ys.forEach((v, j) => {
      if (!Number.isFinite(v)) return;
      const e = tops[i][j];
      // (on a log axis a piece whose end is zero or less has no error bar drawn: its ends don't stretch the axis)
      if (logSide.l && !(e > 0)) return;
      if (d.plus) growY(e + (d.plus[j] || 0));
      if (d.minus) growY(e - (d.minus[j] || 0));
    }));
    // (a first piece that is an exact power of ten would sit on the axis's lowest tick and have no height: the axis
    // starts a power of ten lower, as Excel's does for a bar that starts at the minimum, so the piece shows)
    startBelowPower();
  } else if (boxes) {
    for (const row of boxes.stats) for (const b of row) if (b) { growY(b.lo); growY(b.hi); b.outliers.forEach(growY); growY(b.mean); }
  } else {
    data.forEach((d, i) => {
      const side = onRight(i) ? 'r' : 'l';
      d.ys.forEach((v, j) => { if (!placed(d, j)) return; grow(v, side); if (d.plus) grow(v + (d.plus[j] || 0), side); if (d.minus) grow(v - (d.minus[j] || 0), side); });
    });
    // (columns and bars side by side stand on the axis's lowest tick as well: the same rule, and so do a histogram's
    // bins and a combo chart's columns, on whichever value axis they are measured)
    if (kind === 'column' || kind === 'bar' || kind === 'histogram') startBelowPower();
    else if (combo) for (const side of ['l', 'r'] as const) if (data.some((_, i) => isBar(i) && (onRight(i) ? 'r' : 'l') === side)) startBelowPower(side);
  }
  if (xy) data.forEach((d) => d.xs.forEach((x, j) => { if (placed(d, j)) growX(x); }));
  // sticks stand on zero, and keep clear of the plot's sides
  const anySticks = kind === 'scatter' && chart.series.some((s) => s.sticks);
  if (anySticks) {
    growY(0);
    if (xlo !== Infinity) {
      if (chart.x.log) [xlo, xhi] = padLog(xlo, xhi, 0.05);
      else { const padX = Math.max(0.5, (xhi - xlo) * 0.05); xlo -= padX; xhi += padX; }
    }
  }
  // bubbles keep clear of the plot's edges
  if (kind === 'bubble') {
    if (xlo !== Infinity) {
      if (chart.x.log) [xlo, xhi] = padLog(xlo, xhi, 0.12);
      else { const p = (xhi - xlo || Math.abs(xlo) || 1) * 0.12; xlo -= p; xhi += p; }
    }
    if (lim.l[0] !== Infinity) {
      if (logSide.l) [lim.l[0], lim.l[1]] = padLog(lim.l[0], lim.l[1], 0.12);
      else { const p = (lim.l[1] - lim.l[0] || Math.abs(lim.l[0]) || 1) * 0.12; lim.l[0] -= p; lim.l[1] += p; }
    }
  }
  // fitted lines reach beyond the data when asked
  // (where no number has a place on a log axis, the curves are all there is)
  const none = { l: lim.l[0] === Infinity, r: lim.r[0] === Infinity };
  const spans = chart.series.map((s, i): [number, number] | null => {
    if (!fits[i] || !s.fit) return null;
    const xs = xy ? pairedXs(data[i]) : data[i].ys.map((_, j) => j + 1);
    return [least(xs) - (s.fit.backward ?? 0), most(xs) + (s.fit.forward ?? 0)];
  });
  if (xy) for (const e of spans) e?.forEach(growX);
  // (a log x axis has no place for a line at 0 or less: from its left end, the power of ten under all that is on it, or its minimum set by hand)
  const logLeft = Math.min(...(chart.x.min! > 0 ? [chart.x.min!] : []), Math.pow(10, Math.floor(Math.log10(xlo))));
  chart.series.forEach((_, i) => {
    const f = fits[i], e = spans[i];
    if (!f || !e) return;
    const [a, b] = e, from = xy && chart.x.log && !(a > 0) ? logLeft : a;
    if (!(from <= b)) return;
    const side = onRight(i) ? 'r' : 'l';
    // (a curve that only touches 0 is no more than rounding above it: no power of ten for a log axis to reach; an exponential or a power only comes near 0)
    const least0 = logSide[side] && (f.kind === 'linear' || f.kind === 'log' || f.kind.startsWith('poly')) ? (f.kind.startsWith('poly') ? 1e-9 : 1e-12) * data[i].ys.reduce((m, y, j) => (Number.isFinite(y) && placed(data[i], j) ? Math.max(m, Math.abs(y)) : m), 0) : 0;
    for (const x of [from, ...turns(i, from, b), b]) { const v = lift(i, x, fitAt(f, x)); if (!(v > 0 && v <= least0)) grow(v, side); }
    // (a polynomial can turn between two points, or where it is carried on past them: the axis reaches its peak, unless it runs far away from the rest there)
    // (on a log axis as far away as that on it; on a stacked chart what is under the curve moves its peak: found among points along it)
    const scale = (v: number) => (logSide[side] ? Math.log10(v) : v), low = scale(lim[side][0]), high = scale(lim[side][1]), span = high - low || Math.abs(high) || 1;
    let peak = 0;
    if (f.kind.startsWith('poly')) for (const x of [...polyTurns(f, from, b), ...(bases ? Array.from({ length: 79 }, (_, k) => from + ((b - from) * (k + 1)) / 80) : [])]) { const v = lift(i, x, fitAt(f, x)), at = scale(v); if (!none[side] && at >= low - span && at <= high + span) grow(v, side); else if (none[side] && v > peak && Number.isFinite(v)) peak = v; }
    if (peak > least0) grow(peak, side);
  });
  for (const L of [lim.l, lim.r]) if (L[0] === Infinity) { L[0] = 0; L[1] = 1; }
  if (xlo === Infinity) { xlo = 0; xhi = 1; }

  // (a 100% stacked chart's value axis in percent, unless given a format of its own)
  const valueAxisDef0 = horizontal ? chart.x : chart.y;
  const valueAxisDef = pct ? percentAxis(valueAxisDef0) : valueAxisDef0;
  const catAxisDef = horizontal ? chart.y : chart.x;
  const barsOn = (side: boolean) => data.some((_, i) => isBar(i) && onRight(i) === side);
  const zero = kind === 'column' || kind === 'bar' || kind === 'area' || kind === 'histogram' || (combo && barsOn(false)) ? 'always' : 'auto';
  const tickFs = fs * 0.92;
  /** What a point's data label says. */
  const labelText = (i: number, j: number): string => {
    const own = saysHow(onRight(i) ? chart.y2?.numFmt : valueAxisDef.numFmt), fmt = labelFormat(chart.series[i], data[i], j);
    if (kind === 'scatter' && chart.series[i].labelX) return formatValue(data[i].xs[j], fmt ?? chart.x.numFmt).text;
    // (100% stacked and stacked lines: the value itself, not its share or the running total it is drawn at)
    if (pct) return formatValue(raw[i].ys[j], fmt).text;
    return formatValue(stackedLines(chart) ? raw[i].ys[j] : data[i].ys[j], fmt ?? own).text;
  };
  /**
   * Whether a column's or bar's label goes under its end (left of it, for bars) rather than over it: a negative value's
   * does, or a positive one's on a reversed axis, so it is outside the bar and not on it.
   */
  const labelBack = (i: number, v: number) => isBar(i) && !stackable && (v < 0) !== !!(onRight(i) ? chart.y2 : valueAxisDef)?.reverse;
  // (such a label is on the side of the category names: an automatic end of the axis leaves room for it between them, as
  // Excel's automatic axes always go past the data, rather than writing one over the other)
  data.forEach((d, i) => {
    const side = onRight(i) ? 'r' : 'l', def = (onRight(i) ? chart.y2 : valueAxisDef) ?? {};
    if (!chart.series[i].labels || !isBar(i) || stackable || logSide[side] || (def.reverse ? def.max : def.min) !== undefined) return;
    const L = lim[side], span = Math.max(L[1], 0) - Math.min(L[0], 0);
    let far = 0, wide = 0;
    d.ys.forEach((v, j) => {
      if (!Number.isFinite(v) || !labelBack(i, v)) return;
      if (Math.abs(v) > Math.abs(far)) far = v;
      if (horizontal) wide = Math.max(wide, measure(ctx, labelText(i, j), opt(tickFs, { plain: true })));
    });
    if (far) grow(far + Math.sign(far) * span * Math.min(0.25, horizontal ? (wide + 8) / (w * 0.5) : (tickFs + 8) / (h * 0.5)), side);
  });
  // (an axis with no number format has that of the first value it shows, as in Excel)
  const cellsFmt = (right: boolean) => data.find((_, i) => onRight(i) === right)?.valueFmt;
  const vAxis = numAxis(lim.l[0], lim.l[1], valueAxisDef, zero, Math.max(3, Math.round((horizontal ? w / 80 : h / 40))), cellsFmt(false));
  const v2Axis = anyRight ? numAxis(lim.r[0], lim.r[1], chart.y2 ?? {}, barsOn(true) ? 'always' : 'auto', Math.max(3, Math.round(h / 40)), cellsFmt(true)) : null;
  const xAxis = xy ? numAxis(xlo, xhi, chart.x, 'auto', Math.max(3, Math.round(w / 80)), data[0]?.catFmt) : null;
  const axisOf = (i: number) => (onRight(i) ? v2Axis! : vAxis);

  // room for titles and tick labels
  const xTitle = chart.x.title, yTitle = chart.y.title, y2Title = v2Axis ? chart.y2?.title : undefined;
  const y2TitleX = right - fs * 0.3;
  if (xTitle) bottom -= fs * 1.5 + 2;
  if (yTitle) left += fs * 1.5 + 2;
  if (y2Title) right -= fs * 1.5 + 2;
  // (an axis set to show one level, Chart.oneLevel: each label is its outer groups' labels and its own on one line, "2019 Jan",
  // the outermost first, each group's label over every category it covers; the outer levels draw no groups of their own)
  // (as their cells or the axis's number format show them: a date, not its number)
  const own = data[0] ? catTexts(data[0]) : [];
  const cats = boxes ? boxTexts(boxes.cats, data, looks) : chart.oneLevel && !xy ? oneLineCats(own, data[0]?.levels, looks) : own;
  // (category labels in several levels: the outer levels' groups, beside the categories, the next level out first)
  // (a level with no labels, such as one left out past the budget, takes no room)
  const outer = boxes || xy || chart.oneLevel ? [] : (data[0]?.levels ?? []).map((l) => l.slice(0, ncat)).filter((l) => l.some(Boolean));
  const outerWide = horizontal ? outer.map((l) => Math.min(widestOf(ctx, l, opt(tickFs, { plain: true })), w * 0.2)) : [];
  // (all the levels together take no more than a quarter of the width, each label cut to its share: several
  // long levels' widths added up pushed the plot past the chart's right edge)
  const outerRoom = Math.max(0, w * 0.25 - outer.length * 8), outerSum = outerWide.reduce((t, x) => t + x, 0);
  const outerW = outerSum > outerRoom ? outerWide.map((x) => (x * outerRoom) / outerSum) : outerWide;
  const leftLabels = horizontal ? cats.slice(0, ncat) : vAxis.ticks.map(vAxis.label);
  const leftW = widestOf(ctx, leftLabels, opt(tickFs, { plain: true }));
  const leftRoom = Math.min(leftW, w * 0.35);
  left += leftRoom + 6;
  for (const ow of outerW) left += ow + 8;
  bottom -= tickFs * 1.4 + 2;
  if (!horizontal) bottom -= outer.length * (tickFs * 1.4 + 2);
  const bottomLabels = horizontal ? vAxis.ticks.map(vAxis.label) : xAxis ? xAxis.ticks.map(xAxis.label) : [];
  if (v2Axis) right -= Math.min(Math.max(0, ...v2Axis.ticks.map((t) => measure(ctx, v2Axis.label(t), opt(tickFs, { plain: true })))), w * 0.3) + 6;
  else if (bottomLabels.length) right -= Math.min(measure(ctx, bottomLabels[bottomLabels.length - 1], opt(tickFs, { plain: true })) / 2, 30);
  const plot: Box = { x: left, y: top + fs * 0.5, w: Math.max(10, right - left), h: Math.max(10, bottom - top - fs * 0.5) };

  // where things go
  const X = (f: number) => plot.x + f * plot.w;
  const Y = (f: number) => plot.y + plot.h - f * plot.h;
  const band = (horizontal ? plot.h : plot.w) / Math.max(1, ncat);
  // (categories run from the axis' start: left to right, and on a bar chart from the bottom up, as Excel draws an axis whose
  // c:orientation is minMax; the other way when it is reversed, maxMin: ECMA-376 Part 1, 21.2.2)
  const back = horizontal !== !!catAxisDef.reverse;
  const catAt = (j: number) => { const at = (back ? ncat - j - 0.5 : j + 0.5) * band; return horizontal ? plot.y + at : plot.x + at; };
  const valAt = (v: number, i = -1) => (horizontal ? X(vAxis.frac(v)) : Y((i >= 0 ? axisOf(i) : vAxis).frac(v)));
  const ptX = (d: SeriesData, j: number) => (xAxis ? X(xAxis.frac(d.xs[j])) : catAt(j));
  // columns side by side in each category (a histogram's touch)
  const groupW = kind === 'histogram' ? Math.max(1, band - 1) : band / 1.8;
  const each = stackable ? groupW : groupW / (boxes ? Math.max(1, data.length) : nBars);
  // (the series in each category run the same way as the categories do)
  const barMid = (i: number, j: number) => catAt(j) + (back ? -1 : 1) * ((stackable ? 0 : (boxes ? i : barNo[i]) * each) + each / 2 - groupW / 2);
  /**
   * Where a point's value ends on its axis: on a stacked chart the top of its piece of the stack
   * (positive and negative values stack apart on columns and bars, as the bars are drawn), so data
   * labels and error bars sit on the end of each piece, as in Excel.
   */
  const ends: number[][] | null = stackable ? stackEnds(data, ncat, kind) : null;
  const endOf = (i: number, j: number, v: number) => (ends ? ends[i][j] : v);
  /** Where an error bar's end falls: on a log axis an end at or below zero runs off the axis' lower edge (not to NaN, which drops the bar). */
  const errAt = (v: number, i = -1) => {
    const ax = horizontal ? vAxis : i >= 0 ? axisOf(i) : vAxis;
    if (ax.log && !(v > 0)) return horizontal ? X(ax.reverse ? 1 : 0) : Y(ax.reverse ? 1 : 0);
    return valAt(v, i);
  };
  const inside = (x: number, y: number) => x >= plot.x - 0.5 && x <= plot.x + plot.w + 0.5 && y >= plot.y - 0.5 && y <= plot.y + plot.h + 0.5;

  // grid lines
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeStyle = GRID;
  if (valueAxisDef.grid !== false) {
    ctx.beginPath();
    for (const t of vAxis.ticks) {
      const p = Math.round(valAt(t)) + 0.5;
      if (horizontal) { ctx.moveTo(p, plot.y); ctx.lineTo(p, plot.y + plot.h); } else { ctx.moveTo(plot.x, p); ctx.lineTo(plot.x + plot.w, p); }
    }
    ctx.stroke();
  }
  if (xAxis && chart.x.grid) {
    ctx.beginPath();
    for (const t of xAxis.ticks) { const p = Math.round(X(xAxis.frac(t))) + 0.5; ctx.moveTo(p, plot.y); ctx.lineTo(p, plot.y + plot.h); }
    ctx.stroke();
  }

  // columns, bars and areas
  const baseOf = (a: NumAxis) => (horizontal ? X : Y)(a.frac(a.log ? a.min : Math.min(Math.max(0, a.min), a.max)));
  const base = baseOf(vAxis);
  const clickable: ClickPart[] = [];
  /** On stacked columns and bars, the part of each value's piece that shows: its data label goes in the middle of it. */
  const pieceOf: (Box | null)[][] = data.map(() => []);
  if (data.some((_, i) => isBar(i))) {
    const pos = new Array<number>(ncat).fill(0), neg = new Array<number>(ncat).fill(0);
    data.forEach((d, i) => {
      if (!isBar(i)) return;
      // on a dashboard, how much of each category the pick leaves (the first bar of a repeated label)
      const left = new Map<string, number>();
      if (shown && kind !== 'histogram') shown[i]?.cats.forEach((c, j) => { if (!left.has(c)) left.set(c, shown[i].ys[j]); });
      d.ys.forEach((v, j) => {
        if (!Number.isFinite(v)) return;
        let a: number, b: number;
        if (stackable) {
          const from = v >= 0 ? pos[j] : neg[j];
          // (the first piece starts at the axis: on a log axis 0 is at minus infinity, coordinators #874)
          a = from === 0 && vAxis.log ? base : valAt(from);
          b = valAt(from + v); if (v >= 0) pos[j] += v; else neg[j] += v; }
        else { a = baseOf(axisOf(i)); b = valAt(v, i); }
        const c = barMid(i, j) - each / 2;
        const span = (p: number, q: number) => {
          const box = horizontal ? { x: Math.min(p, q), y: c, w: Math.abs(q - p), h: each } : { x: c, y: Math.min(p, q), w: each, h: Math.abs(q - p) };
          return clipBox(box, plot);
        };
        const r = span(a, b);
        if (stackable) pieceOf[i][j] = r;
        if (!r) return;
        const rest = shown ? left.get(d.cats[j]) : undefined;
        const kept = rest !== undefined && Number.isFinite(rest) && rest !== 0;
        const paint = (box: Box, color: string) => { ctx.fillStyle = color; ctx.fillRect(box.x, box.y, box.w, box.h); };
        paint(r, shown ? withAlpha(d.color, 0.3) : d.color);
        // over the faded bar, the part the pick leaves (all of a stacked bar, when it leaves any)
        const solid = kept ? (stackable ? r : span(a, valAt(rest, i))) : null;
        if (solid) paint(solid, d.color);
        if (kind !== 'histogram' && d.cats[j]) clickable.push({ shape: 'rect', ...r, pick: [{ level: 0, value: d.cats[j] }] });
      });
    });
  } else if (kind === 'area') {
    const lower = new Array<number>(ncat).fill(0);
    const fills = data.map((d) => {
      const up = d.ys.map((v, j) => (Number.isFinite(v) ? v : 0) + (stackable ? lower[j] : 0));
      const low = stackable ? lower.slice() : new Array<number>(ncat).fill(0);
      if (stackable) up.forEach((v, j) => (lower[j] = v));
      return { d, up, low };
    });
    // (on a log axis zero is at minus infinity: an edge there runs along the axis' lowest value, which is
    // the top of the plot when the axis is reversed, not always the bottom)
    const edgeY = (v: number) => (vAxis.log && !(v > 0) ? base : valAt(v));
    for (const f of fills) {
      ctx.beginPath();
      const edge = (vs: number[]) => cutToPlot(thinnedEdge(ctx, vs.map((v, j) => [catAt(j), Math.max(-FAR, Math.min(FAR, edgeY(v)))] as [number, number]), plot), plot);
      edge(f.up).forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      // (back along the bottom from the series' own last category: a shorter series ends where its values do)
      if (stackable) for (const [x, y] of edge(f.low.slice(0, f.up.length)).reverse()) ctx.lineTo(x, y);
      else for (const j of [f.up.length - 1, 0]) if (j >= 0) ctx.lineTo(catAt(j), clampY(base, plot));
      ctx.closePath();
      ctx.fillStyle = stackable ? f.d.color : withAlpha(f.d.color, 0.75);
      (ctx as CanvasRenderingContext2D).fill();
    }
  }

  // boxes and whiskers
  if (boxes) {
    const o = chart.boxes ?? {};
    const bw = each * 0.8;
    data.forEach((d, i) => {
      const means: [number, number][] = [];
      boxes.stats[i].forEach((b, j) => {
        if (!b) { means.push([NaN, NaN]); return; }
        const cx = barMid(i, j);
        const yq1 = valAt(b.q1), yq3 = valAt(b.q3);
        ctx.setLineDash([]);
        ctx.strokeStyle = d.color; ctx.lineWidth = 1.25; ctx.lineCap = 'butt';
        ctx.beginPath();
        // whiskers with their caps
        for (const [from, to] of [[b.q1, b.lo], [b.q3, b.hi]]) {
          const seg = clipSegment(cx, valAt(from), cx, valAt(to), plot);
          if (seg) { ctx.moveTo(seg[0], seg[1]); ctx.lineTo(seg[2], seg[3]); }
          const yy = valAt(to);
          if (yy >= plot.y && yy <= plot.y + plot.h) { ctx.moveTo(cx - bw / 4, yy); ctx.lineTo(cx + bw / 4, yy); }
        }
        ctx.stroke();
        const r = clipBox({ x: cx - bw / 2, y: Math.min(yq1, yq3), w: bw, h: Math.max(0.5, Math.abs(yq1 - yq3)) }, plot);
        if (r) {
          ctx.fillStyle = withAlpha(d.color, 0.3);
          ctx.fillRect(r.x, r.y, r.w, r.h);
          ctx.strokeRect(r.x, r.y, r.w, r.h);
        }
        const ym = valAt(b.median);
        if (ym >= plot.y && ym <= plot.y + plot.h) { ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - bw / 2, ym); ctx.lineTo(cx + bw / 2, ym); ctx.stroke(); }
        const dots = [...(o.points ? b.inside.map((v) => [v, 0] as const) : []), ...(o.outliers !== false ? b.outliers.map((v) => [v, 1] as const) : [])];
        for (const [v, out] of dots) {
          const y = valAt(v);
          if (!inside(cx, y)) continue;
          ctx.beginPath(); ctx.arc(cx, y, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = out ? '#ffffff' : d.color; (ctx as CanvasRenderingContext2D).fill();
          ctx.lineWidth = 1; ctx.stroke();
        }
        const ymean = valAt(b.mean);
        means.push([cx, ymean]);
        if (o.mean !== false && inside(cx, ymean)) drawMarker(ctx, 'cross', cx, ymean, 6, darker(d.color));
      });
      if (o.meanLine && means.length > 1) {
        ctx.strokeStyle = d.color; ctx.lineWidth = 1.25; ctx.setLineDash([]);
        polyline(ctx, means, plot);
      }
    });
  }

  // axis lines
  ctx.strokeStyle = AXIS;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  if (horizontal) { const x = Math.round(base) + 0.5; ctx.moveTo(x, plot.y); ctx.lineTo(x, plot.y + plot.h); }
  else {
    const y = Math.round(kind === 'scatter' || kind === 'line' || kind === 'bubble' || kind === 'box' ? plot.y + plot.h : base) + 0.5;
    ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.w, y);
    if (xy) { ctx.moveTo(Math.round(plot.x) + 0.5, plot.y); ctx.lineTo(Math.round(plot.x) + 0.5, plot.y + plot.h); }
  }
  ctx.stroke();

  // lines, error bars and markers
  const noLine = (i: number) => isBar(i) || kind === 'area' || kind === 'box' || kind === 'bubble';
  data.forEach((d, i) => {
    const s = chart.series[i];
    if (noLine(i)) return;
    const a = axisOf(i);
    const pts: [number, number][] = d.ys.map((v, j) => [ptX(d, j), Number.isFinite(v) && (!a.log || v > 0) ? Y(a.frac(v)) : NaN]);
    const showLine = kind === 'line' || combo ? s.line !== false : !!s.line;
    if (showLine) {
      ctx.strokeStyle = d.color;
      ctx.lineWidth = s.lineWidth ?? 2;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.setLineDash(dashOf(s.dash));
      let line = pts;
      // joined in the rows' order, as Excel's Scatter with Lines joins them (a loop stays a loop);
      // a point with no x leaves a gap
      if (kind === 'scatter') line = pts.map((p) => (Number.isFinite(p[0]) ? p : [NaN, NaN] as [number, number]));
      const dashed = dashOf(s.dash).length > 0;
      polyline(ctx, s.smooth ? smoothLine(ctx, line, dashed) : line, plot, dashed);
      ctx.setLineDash([]);
    }
  });
  // sticks (a mass spectrum's peaks), from zero to each point
  if (anySticks) {
    const zeroY = clampY(Y(vAxis.frac(vAxis.log ? vAxis.min : Math.min(Math.max(0, vAxis.min), vAxis.max))), plot);
    data.forEach((d, i) => {
      const s = chart.series[i];
      if (!s.sticks) return;
      ctx.strokeStyle = d.color;
      ctx.lineWidth = s.lineWidth ?? 1.5;
      ctx.lineCap = 'butt';
      ctx.setLineDash(dashOf(s.dash));
      // (of a great many, the longest each way in each column of pixels stands for them, as wide as the column: a stick starts at zero, and so do its dashes)
      const many = d.ys.length >= THIN_FROM, k = many ? stepsOf(ctx) : 0, longest = new Map<number, { x: number; y: number; more: boolean }>();
      ctx.beginPath();
      d.ys.forEach((v, j) => {
        const x = ptX(d, j);
        if (!Number.isFinite(v) || !Number.isFinite(x) || x < plot.x || x > plot.x + plot.w) return;
        const y = vAxis.log && !(v > 0) ? zeroY : clampY(Y(vAxis.frac(v)), plot);
        if (!many) { ctx.moveTo(x, zeroY); ctx.lineTo(x, y); return; }
        const col = Math.floor(x * k) * 2 + (y > zeroY ? 1 : 0), had = longest.get(col);
        if (!had) longest.set(col, { x, y, more: false });
        else { had.more = true; had.x = (Math.floor(x * k) + 0.5) / k; if (Math.abs(y - zeroY) > Math.abs(had.y - zeroY)) had.y = y; }
      });
      for (const { x, y, more } of longest.values()) if (!more) { ctx.moveTo(x, zeroY); ctx.lineTo(x, y); }
      ctx.stroke();
      if (many) {
        ctx.lineWidth = Math.max(ctx.lineWidth, 1 / k);
        ctx.beginPath();
        for (const { x, y, more } of longest.values()) if (more) { ctx.moveTo(x, zeroY); ctx.lineTo(x, y); }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
    // the zero line, when it isn't the bottom of the plot (calculated peaks drawn downwards)
    if (zeroY < plot.y + plot.h - 1) {
      ctx.strokeStyle = AXIS; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(plot.x, Math.round(zeroY) + 0.5); ctx.lineTo(plot.x + plot.w, Math.round(zeroY) + 0.5); ctx.stroke();
    }
  }
  // bubbles: each one's area goes with its size, the largest a quarter of the plot across (as Excel)
  if (kind === 'bubble') {
    // a loop, not Math.max(...sizes), which overflows the stack for a very long series
    let biggest = 0;
    for (const d of data) for (const v of d.sizes ?? []) if (Number.isFinite(v) && v > biggest) biggest = v;
    const rMax = Math.min(plot.w, plot.h) / 8;
    data.forEach((d) => {
      d.ys.forEach((v, j) => {
        const size = d.sizes?.[j] ?? NaN;
        const x = ptX(d, j), y = Number.isFinite(v) && (!vAxis.log || v > 0) ? Y(vAxis.frac(v)) : NaN;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !inside(x, y) || !(size > 0) || !biggest) return;
        const r = Math.max(1.5, rMax * Math.sqrt(size / biggest));
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(d.color, 0.75); (ctx as CanvasRenderingContext2D).fill();
        ctx.strokeStyle = d.color; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.stroke();
      });
    });
  }
  // error bars and markers go over every line
  data.forEach((d, i) => {
    const s = chart.series[i];
    const bars = isBar(i);
    if (d.plus && !boxes) {
      ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.setLineDash([]);
      // a cap at each end the bars run to (only the top or the bottom for bars one way)
      const dir = s.errors?.dir;
      const ends = dir === 'plus' ? [true] : dir === 'minus' ? [false] : [false, true];
      const lines = strokes(ctx, d.ys.length);
      d.ys.forEach((v, j) => {
        if (!Number.isFinite(v) || (kind === 'bubble' && !placed(d, j))) return;
        const c = bars ? barMid(i, j) : ptX(d, j);
        const e = endOf(i, j, v);
        const hi = e + (d.plus![j] || 0), lo = e - (d.minus![j] || 0);
        // on a log axis a point that is not plotted (zero or less) has no bars, and an end cut off at the axis' edge no cap
        const logAx = horizontal ? vAxis.log : axisOf(i).log;
        if (logAx && !(e > 0)) return;
        const capped = (t: boolean) => !logAx || (t ? hi : lo) > 0;
        if (horizontal) {
          const seg = clipSegment(errAt(lo), c, errAt(hi), c, plot);
          if (!seg) return;
          lines.along(c, seg[0], seg[2]);
          for (const x of ends.filter(capped).map((t) => errAt(t ? hi : lo))) if (x >= plot.x && x <= plot.x + plot.w) lines.up(x, c - 3, c + 3);
        } else {
          if (!Number.isFinite(c)) return;
          const seg = clipSegment(c, errAt(hi, i), c, errAt(lo, i), plot);
          if (!seg) return;
          lines.up(c, seg[1], seg[3]);
          for (const y of ends.filter(capped).map((t) => errAt(t ? hi : lo, i))) if (y >= plot.y && y <= plot.y + plot.h) lines.along(y, c - 3, c + 3);
        }
      });
      lines.done();
    }
    if (noLine(i)) return;
    const a = axisOf(i);
    const marker = s.marker ?? (kind === 'scatter' && !s.sticks ? 'circle' : 'none');
    const size = s.markerSize ?? 7, apart = markersApart(ctx, d.ys.length, size);
    if (marker !== 'none') d.ys.forEach((v, j) => {
      const x = ptX(d, j), y = Number.isFinite(v) && (!a.log || v > 0) ? Y(a.frac(v)) : NaN;
      if (Number.isFinite(x) && Number.isFinite(y) && inside(x, y) && apart(x, y)) drawMarker(ctx, marker, x, y, size, d.color);
    });
  });

  // fitted lines and their equations
  const fitLabels: ChartHits['fitLabels'] = [];
  const taken: [number, number][] = [];
  // (a horizontal bar chart runs its categories down the page and its values across: x and y swap)
  const at = (c: number, v: number, i = -1): [number, number] => (horizontal ? [valAt(v, i), c] : [c, valAt(v, i)]);
  data.forEach((d, i) => d.ys.forEach((v, j) => { const [x, y] = at(isBar(i) ? barMid(i, j) : ptX(d, j), v, i); if (Number.isFinite(x) && Number.isFinite(y)) taken.push([x, y]); }));
  chart.series.forEach((s, i) => {
    const f = fits[i], d = data[i];
    if (!f || !s.fit || !d) return;
    const xs = xy ? pairedXs(d) : d.ys.map((_, j) => j + 1);
    const a = least(xs), b = most(xs);
    for (const x of [...Array.from({ length: 41 }, (_, k) => a + ((b - a) * k) / 40), ...turns(i, a, b)]) {
      const y = lift(i, x, fitAt(f, x));
      const [px, py] = at(xAxis ? X(xAxis.frac(x)) : catAt(x - 1), y);
      if (Number.isFinite(px) && Number.isFinite(py)) taken.push([px, py]);
    }
  });
  chart.series.forEach((s, i) => {
    const f = fits[i], d = data[i];
    if (!f || !s.fit || !d) return;
    const xs = xy ? pairedXs(d) : d.ys.map((_, j) => j + 1);
    let a = least(xs) - (s.fit.backward ?? 0), b = most(xs) + (s.fit.forward ?? 0);
    if (f.kind === 'log' || f.kind === 'power') a = Math.max(a, least(xs.filter((x) => x > 0)) * 0.01);
    const toX = (x: number) => (xAxis ? X(xAxis.frac(x)) : catAt(x - 1));
    const pts: [number, number][] = [];
    // (a straight fit is two points, unless an axis bends it)
    const n = f.kind === 'linear' && !vAxis.log && !xAxis?.log ? 1 : 80;
    // (on a log x axis the samples are evenly spread along the axis, so the curve is as smooth at the left as at the right)
    const along = !!xAxis?.log && a > 0 && b > 0;
    const steps = Array.from({ length: n + 1 }, (_, k) => (along ? a * Math.pow(b / a, k / n) : a + ((b - a) * k) / n));
    const more = [...turns(i, a, b), ...polyTurns(f, a, b)];
    for (const x of more.length ? [...new Set([...steps, ...more])].sort((p, q) => p - q) : steps) {
      const y = lift(i, x, fitAt(f, x));
      pts.push(Number.isFinite(y) && (!vAxis.log || y > 0) ? at(toX(x), y) : [NaN, NaN]);
    }
    const color = s.fit.color ?? s.fit.themeColor ?? d.color;
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.lineCap = 'butt';
    ctx.setLineDash([5, 3]);
    polyline(ctx, pts, plot);
    ctx.setLineDash([]);
    // a chemistry fit's equation comes with what it works out (k, Ea, ΔH‡…)
    // (the equation's powers are raised whole, e^{0.5x}; what it works out and R² are plain text)
    const lines = [...(s.fit.showEq ? [fitMarkup(fitEquation(f)), ...fitResults(f, undefined, fitEnergyUnit(s.fit.energy))] : []), s.fit.showR2 ? r2Text(f) : ''].filter(Boolean);
    if (!lines.length) return;
    const lfs = fs * 0.95;
    const lineOpt = (k: number, more: Partial<TextOpts> = {}) => opt(lfs, { ...more, plain: !(s.fit!.showEq && k === 0) });
    const bw = most(lines.map((l, k) => measure(ctx, l, lineOpt(k)))), bh = lines.length * lfs * 1.3;
    let bx: number, by: number;
    if (s.fit.labelAt) { bx = plot.x + s.fit.labelAt.x * plot.w; by = plot.y + s.fit.labelAt.y * plot.h; }
    else {
      // the corner of the plot where it covers the fewest points, lines and other equations
      const busy = (x: number, y: number) => {
        let n2 = 0;
        for (const [px, py] of taken) if (px >= x - 4 && px <= x + bw + 4 && py >= y - 4 && py <= y + bh + 4) n2++;
        for (const l of fitLabels) if (x < l.box.x + l.box.w && l.box.x < x + bw && y < l.box.y + l.box.h && l.box.y < y + bh) n2 += 1000;
        return n2;
      };
      const xs2 = [plot.x + plot.w - bw - 6, plot.x + 6], best = { x: xs2[0], y: plot.y + 6, n: Infinity };
      for (let k = 0; k < 4; k++) {
        for (const x of xs2) {
          for (const y of [plot.y + 6 + k * (bh + 4), plot.y + plot.h - bh - 6 - k * (bh + 4)]) {
            const n2 = busy(x, y) + k * 0.5;
            if (n2 < best.n) Object.assign(best, { x, y, n: n2 });
          }
        }
      }
      bx = best.x; by = best.y;
    }
    lines.forEach((l, k) => text(ctx, l, bx, by + lfs * (1 + k * 1.3), lineOpt(k, { color })));
    fitLabels.push({ series: i, box: { x: bx - 2, y: by - 2, w: bw + 4, h: bh + 4 } });
  });

  // value labels
  data.forEach((d, i) => {
    if (!chart.series[i].labels || boxes) return;
    const bars = isBar(i);
    const showX = kind === 'scatter' && chart.series[i].labelX;
    d.ys.forEach((v, j) => {
      if (!Number.isFinite(v) || (kind === 'bubble' && !placed(d, j))) return;
      if (showX && !Number.isFinite(d.xs[j])) return;
      const t = labelText(i, j);
      const e = endOf(i, j, v);
      const back = labelBack(i, v);
      // (a value past the end of the axis has no label: its bar is cut at the plot's edge)
      if (stackable && bars) {
        // in the middle of its own piece, however small, where Excel puts it when a file gives no place of its own
        // (c:dLblPos, ECMA-376 Part 1, 21.2.2); a zero has no piece, only a place on the stack
        const [zx, zy] = horizontal ? [valAt(e), barMid(i, j)] : [barMid(i, j), valAt(e)];
        const at = pieceOf[i][j] ?? (v === 0 && inside(zx, zy) ? { x: zx, y: zy, w: 0, h: 0 } : null);
        if (at) text(ctx, t, at.x + at.w / 2, at.y + at.h / 2 + tickFs * 0.35, opt(tickFs, { align: 'center', plain: true }));
      } else if (horizontal) {
        const x = valAt(e), y = barMid(i, j);
        if (!inside(x, y)) return;
        // (no room left of the bar, with the axis ended there by hand: on the bar, not over the category names)
        const left = back && x - 4 - measure(ctx, t, opt(tickFs, { plain: true })) >= plot.x;
        text(ctx, t, left ? x - 4 : x + 4, y + tickFs * 0.35, opt(tickFs, { align: left ? 'right' : 'left', plain: true }));
      } else {
        const x = bars ? barMid(i, j) : ptX(d, j);
        const y = valAt(e, i);
        // under a peak drawn downwards, and under a column that hangs down where the plot has room
        const below = (chart.series[i].sticks && v < 0) || (back && y + tickFs + 4 <= plot.y + plot.h);
        if (inside(x, y)) text(ctx, t, x, below ? y + tickFs + 4 : y - 6, opt(tickFs, { align: 'center', plain: true }));
      }
    });
  });

  // tick labels
  const tick = opt(tickFs, { plain: true });
  if (horizontal) {
    for (const t of vAxis.ticks) text(ctx, vAxis.label(t), valAt(t), plot.y + plot.h + tickFs * 1.2, { ...tick, align: 'center' });
    labelCats(ctx, cats.slice(0, ncat), (j) => catAt(j), plot.h / Math.max(1, ncat), tickFs * 1.3, (l, p) => text(ctx, fitText(ctx, l, leftRoom, tick), plot.x - 6, p + tickFs * 0.35, { ...tick, align: 'right', of: l }));
    let at = plot.x - 6 - leftRoom;
    // (each in its own column, cut short to its width: a long label would run off the chart's left edge)
    outer.forEach((l, k) => { at -= 8; labelGroups(l, catAt, () => tickFs * 1.3, (t, p) => text(ctx, fitText(ctx, t, outerW[k], tick), at, p + tickFs * 0.35, { ...tick, align: 'right', of: t })); at -= outerW[k]; });
  } else {
    for (const t of vAxis.ticks) text(ctx, vAxis.label(t), plot.x - 6, valAt(t) + tickFs * 0.35, { ...tick, align: 'right' });
    if (v2Axis) for (const t of v2Axis.ticks) text(ctx, v2Axis.label(t), plot.x + plot.w + 6, Y(v2Axis.frac(t)) + tickFs * 0.35, tick);
    if (xAxis) for (const t of xAxis.ticks) text(ctx, xAxis.label(t), X(xAxis.frac(t)), plot.y + plot.h + tickFs * 1.2, { ...tick, align: 'center' });
    else {
      // (a label is centered on its category and cut short where it would run off the chart's side)
      const widest = widestOf(ctx, cats.slice(0, ncat), tick, 1);
      labelCats(ctx, cats.slice(0, ncat), catAt, band, widest + 8, (l, p) => text(ctx, fitText(ctx, l, Math.max(10, 2 * Math.min(p, w - p) - 4), tick), p, plot.y + plot.h + tickFs * 1.2, { ...tick, align: 'center', of: l }));
      // (each cut to the chart's width and kept inside its edges: a long group label centered over a category near the
      // side ran off it; the next label is thinned from the place this one is drawn at, not the one it was centered on)
      const fits = (t: string) => fitText(ctx, t, Math.max(10, w - 2 * pad), tick);
      const inside = (t: string, p: number) => { const half = measure(ctx, fits(t), { ...tick, of: t }) / 2; return Math.min(Math.max(p, pad + half), w - pad - half); };
      outer.forEach((l, k) => labelGroups(l, catAt, (t) => measure(ctx, fits(t), { ...tick, of: t }) + 8,
        (t, p) => text(ctx, fits(t), p, plot.y + plot.h + tickFs * 1.2 + (k + 1) * (tickFs * 1.4 + 2), { ...tick, align: 'center', of: t }), inside));
    }
  }

  // axis titles
  // (under the category labels, and their outer groups, when the legend is below them)
  const outerRows = horizontal ? 0 : outer.length * (tickFs * 1.4 + 2);
  if (xTitle) text(ctx, xTitle, plot.x + plot.w / 2, h - pad - (chart.legend === 'bottom' && legend.length ? h - pad - bottom - outerRows - tickFs * 1.4 - fs * 1.5 - 6 : 0) - fs * 0.3, opt(fs, { align: 'center', rich: titleRunsOf(xTitle, chart.x.titleRuns) }));
  if (yTitle) text(ctx, yTitle, pad + fs * 1.1, plot.y + plot.h / 2, opt(fs, { align: 'center', angle: 90, rich: titleRunsOf(yTitle, chart.y.titleRuns) }));
  if (y2Title) text(ctx, y2Title, y2TitleX, plot.y + plot.h / 2, opt(fs, { align: 'center', angle: 90, rich: titleRunsOf(y2Title, chart.y2?.titleRuns) }));

  return { plot, fitLabels, fits, parts: clickable };
}

/** Each category's outer groups' labels and its own, the outermost first. A group's label, given where the group starts, is carried over the categories it covers; a level with no label there has ''. */
function labelPaths(cats: string[], levels: string[][] | undefined): string[][] {
  const carried = (levels ?? []).map((l) => { let now = ''; return cats.map((_, j) => (now = l[j] || now)); });
  return cats.map((c, j) => [...carried.map((l) => l[j]).reverse(), c]);
}

/** What tells a box and whisker chart's group from the others: all its labels, each by itself ('Run', 'A 1' is not 'Run A', '1', nor is 'Run A', '' the '', 'Run A' that a series with one level has as 'Run A'). */
const pathKey = (path: string[]): string => path.slice(path.findIndex((t) => t)).join('\u0001');

/** Labels one after another on one line, drawn as their cells show them (a formula's numbers lowered) where one has something to lower or raise. */
function oneLine(labels: string[], looks: LabelLooks): string {
  const path = labels.filter(Boolean), line = path.join(' ');
  if (path.length < 2 || !looks.cells.size) return line;
  const pieces = path.flatMap((t, i): Piece[] => [...(i ? [{ text: ' ', pos: 'base' as const }] : []), ...(looks.cells.get(t) ?? [{ text: t, pos: 'base' as const }])]);
  // (labels that read the same but are drawn differently, 'Run A' 'H₂O' and 'Run' 'A H2O': the second is known by a mark that isn't drawn)
  const as = JSON.stringify(pieces);
  let key = line;
  while (looks.cells.has(key) && JSON.stringify(looks.cells.get(key)) !== as) key += '\u200b'; // bounded: one letter more for each look a line has
  looks.cells.set(key, pieces);
  return key;
}

/** Category labels with their outer levels' labels in front of them on one line (the labels of an axis set to show one level, c:noMultiLvlLbl). */
const oneLineCats = (cats: string[], levels: string[][] | undefined, looks: LabelLooks): string[] => (levels?.length ? labelPaths(cats, levels).map((p) => oneLine(p, looks)) : cats);

/** A box and whisker chart's groups (by pathKey) as they are drawn: each as the first series that has it shows it. */
function boxTexts(keys: string[], data: SeriesData[], looks: LabelLooks): string[] {
  const shown = new Map<string, string>();
  for (const d of data) {
    const texts = catTexts(d);
    if (!d.levels?.length) { d.cats.forEach((c, j) => { if (!shown.has(c)) shown.set(c, texts[j] ?? c); }); continue; }
    const paths = labelPaths(d.cats, d.levels), drawn = d.texts ? labelPaths(texts, d.levels) : paths;
    paths.forEach((p, j) => { const k = pathKey(p); if (!shown.has(k)) shown.set(k, oneLine(drawn[j], looks)); });
  }
  return keys.map((k) => shown.get(k) ?? k);
}

/**
 * Label the groups of an outer level of categories: each label in the middle of the categories it
 * covers, from where it is given to the next label given (as Excel's multi-level category axis);
 * one that would overlap the label before (`size`: its room along the axis) is left off, as labelCats does.
 */
function labelGroups(labels: string[], at: (j: number) => number, size: (label: string) => number, draw: (label: string, pos: number) => void, place?: (label: string, pos: number) => number): void {
  let last: { pos: number; size: number } | null = null;
  for (let j = 0; j < labels.length; j++) {
    if (!labels[j]) continue;
    let end = j;
    while (end + 1 < labels.length && !labels[end + 1]) end++;
    // (`place`: where the label can be drawn, kept inside the chart: the overlap is judged from that, not from the middle of its group)
    const mid = (at(j) + at(end)) / 2, pos = place ? place(labels[j], mid) : mid, room = size(labels[j]);
    if (!last || Math.abs(pos - last.pos) >= (room + last.size) / 2) { draw(labels[j], pos); last = { pos, size: room }; }
    j = end;
  }
}

/** Label categories, skipping some when they would overlap. */
function labelCats(_ctx: Ctx, cats: string[], at: (j: number) => number, band: number, need: number, draw: (label: string, pos: number) => void): void {
  const every = Math.max(1, Math.ceil(need / Math.max(1e-6, band)));
  cats.forEach((c, j) => { if (j % every === 0) draw(c, at(j)); });
}

function legendKey(ctx: Ctx, l: LegendItem, x: number, cy: number, w: number): void {
  ctx.setLineDash([]);
  if (l.kind === 'box') { ctx.fillStyle = l.color; ctx.fillRect(x + w / 2 - 5, cy - 5, 10, 10); return; }
  if (l.kind === 'fit' || l.line) {
    ctx.strokeStyle = l.color; ctx.lineWidth = l.kind === 'fit' ? 1.5 : 2;
    ctx.setLineDash(l.kind === 'fit' ? [5, 3] : l.dash ?? []);
    ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + w, cy); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (l.marker && l.marker !== 'none') drawMarker(ctx, l.marker, x + w / 2, cy, 7, l.color);
}

function clipBox(r: Box, b: Box): Box | null {
  const x1 = Math.max(r.x, b.x), y1 = Math.max(r.y, b.y), x2 = Math.min(r.x + r.w, b.x + b.w), y2 = Math.min(r.y + r.h, b.y + b.h);
  return x2 > x1 && y2 > y1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
}

const clampY = (y: number, b: Box) => Math.min(b.y + b.h, Math.max(b.y, Number.isNaN(y) ? b.y + b.h : y));

function withAlpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}


/** A darker shade of a colour (a box's mean marker, against its own fill). */
function darker(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const f = (c: number) => Math.round(c * 0.6).toString(16).padStart(2, '0');
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

/** A radar chart: a spoke for each category, the values out along them, each series a closed line (or filled shape). */
function drawRadar(ctx: Ctx, chart: Chart, data: SeriesData[], area: Box, opt: (size: number, more?: Partial<TextOpts>) => TextOpts): ChartHits {
  const fs = chart.fontSize ?? 12, tickFs = fs * 0.92;
  const plot = area;
  const n = Math.max(0, ...data.map((d) => d.ys.length));
  if (!n) return { plot, fitLabels: [], fits: [] };
  let lo = Infinity, hi = -Infinity;
  for (const d of data) for (const v of d.ys) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo === Infinity) { lo = 0; hi = 1; }
  const a = numAxis(lo, hi, { ...chart.y, log: false }, 'auto', 5, data[0]?.valueFmt);
  const cats = (data[0] ? catTexts(data[0]) : []).slice(0, n);
  const labelW = widestOf(ctx, cats, opt(tickFs, { plain: true }));
  const cx = area.x + area.w / 2, cy = area.y + area.h / 2;
  const R = Math.max(10, Math.min(area.w / 2 - Math.min(labelW, area.w * 0.25) - 8, area.h / 2 - tickFs * 1.6));
  const ang = (j: number) => -Math.PI / 2 + (2 * Math.PI * j) / n;
  const at = (j: number, v: number): [number, number] => {
    const f = Math.max(0, Math.min(1, a.frac(v)));
    return [cx + Math.cos(ang(j)) * R * f, cy + Math.sin(ang(j)) * R * f];
  };
  // the web: a ring at each tick, and the spokes (of a great many categories, no more than make the ring round, and none closer than two pixels)
  const ringStep = Math.max(1, Math.ceil(n / 720)), spokeStep = Math.max(1, Math.ceil(n / (Math.PI * R)));
  ctx.lineWidth = 1; ctx.setLineDash([]);
  if (chart.y.grid !== false) {
    ctx.strokeStyle = GRID;
    for (const t of a.ticks) {
      ctx.beginPath();
      for (let j = 0; j < n + ringStep; j += ringStep) { // bounded: a whole step of 1 or more, up to the number of categories
        const [x, y] = at(j < n ? j : 0, t); if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
    }
  }
  ctx.strokeStyle = AXIS;
  ctx.beginPath();
  // (to the outer ring whichever way the axis runs: with its order reversed, the maximum is at the middle)
  for (let j = 0; j < n; j += spokeStep) { // bounded: a whole step of 1 or more, up to the number of categories
    ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang(j)) * R, cy + Math.sin(ang(j)) * R); }
  ctx.stroke();
  // the series
  data.forEach((d, i) => {
    const s = chart.series[i];
    const pts = d.ys.map((v, j) => (Number.isFinite(v) ? at(j, v) : at(j, a.min)));
    if (!pts.length) return;
    // (a great many are thinned as a line's or an area's are, by their distance along the outer ring and out from the middle)
    let outline = pts;
    if (pts.length >= THIN_FROM) {
      const round = d.ys.map((v, j): [number, number] => [(2 * Math.PI * R * j) / n, R * Math.max(0, Math.min(1, a.frac(Number.isFinite(v) ? v : a.min)))]);
      outline = (chart.filled ? thinnedEdge(ctx, round) : thinned(ctx, round, dashOf(s.dash).length > 0)).map(([l, r]) => { const t = l / R - Math.PI / 2; return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; });
    }
    ctx.beginPath();
    outline.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    if (chart.filled) {
      ctx.fillStyle = withAlpha(d.color, 0.6);
      (ctx as CanvasRenderingContext2D).fill();
      ctx.strokeStyle = d.color; ctx.lineWidth = 1; ctx.stroke();
      return;
    }
    if (s.line !== false) {
      ctx.strokeStyle = d.color; ctx.lineWidth = s.lineWidth ?? 2; ctx.lineJoin = 'round';
      ctx.setLineDash(dashOf(s.dash)); ctx.stroke(); ctx.setLineDash([]);
    }
    const marker = s.marker ?? 'none', apart = markersApart(ctx, pts.length, s.markerSize ?? 7);
    if (marker !== 'none') for (const [x, y] of pts) if (apart(x, y)) drawMarker(ctx, marker, x, y, s.markerSize ?? 7, d.color);
  });
  // values shown
  data.forEach((d, i) => {
    if (!chart.series[i].labels) return;
    d.ys.forEach((v, j) => {
      if (!Number.isFinite(v)) return;
      const [x, y] = at(j, v);
      text(ctx, formatValue(v, labelFormat(chart.series[i], d, j) ?? chart.y.numFmt).text, x, y - 6, opt(tickFs, { align: 'center', plain: true }));
    });
  });
  // the scale up the first spoke, and the categories round the outside
  for (const t of a.ticks) { const [x, y] = at(0, t); text(ctx, a.label(t), x + 4, y + tickFs * 0.35, opt(tickFs * 0.9, { plain: true })); }
  // (one that would lie over much of the one before it, or of the first, is left off; of a great many, only one for each line of text round the ring is tried)
  const labelStep = Math.max(1, Math.floor((n * tickFs) / (2 * Math.PI * (R + 6)))), placed: Box[] = [];
  // (of a great many, with a space between them too: two numbers side by side read as one)
  const [side, above] = labelStep > 1 ? [-0.4, 0.15] : [0.3, 0.4];
  const over = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > tickFs * side && tickFs - Math.abs(a.y - b.y) > tickFs * above;
  cats.forEach((c, j) => {
    if (j % labelStep) return;
    const cos = Math.cos(ang(j)), sin = Math.sin(ang(j));
    const x = cx + cos * (R + 6), y = cy + sin * (R + 6) + tickFs * 0.35 + sin * tickFs * 0.5;
    // (cut short where it would run off its side of the chart)
    const align = Math.abs(cos) < 0.2 ? 'center' : cos > 0 ? 'left' : 'right', toRight = area.x + area.w - x, toLeft = x - area.x;
    const room = align === 'center' ? 2 * Math.min(toRight, toLeft) : align === 'left' ? toRight : toLeft;
    const name = fitText(ctx, c, room, opt(tickFs, { plain: true })), wide = measure(ctx, name, opt(tickFs, { plain: true, of: c }));
    if (!wide) return;
    const box = { x: align === 'center' ? x - wide / 2 : align === 'left' ? x : x - wide, y, w: wide, h: tickFs };
    if (placed.length && (over(box, placed[placed.length - 1]) || over(box, placed[0]))) return;
    placed.push(box);
    text(ctx, name, x, y, opt(tickFs, { plain: true, align, of: c }));
  });
  return { plot, fitLabels: [], fits: [] };
}

/** The number format of a data label: its own, else that of the cell it shows (Excel's Linked to Source); undefined where neither has one. */
function labelFormat(s: Series, d: SeriesData, j: number): string | undefined {
  const cell = d.fmts?.[j];
  return s.labelFmt ?? (cell && !/^general$/i.test(cell) ? cell : undefined);
}

/** What a pie's label says: its slice's percentage, its number, or both. */
function pieLabel(s: Series, d: SeriesData, j: number, share: number): string {
  const value = () => formatValue(d.ys[j], labelFormat(s, d, j)).text;
  if (s.pieLabels === 'value') return value();
  const shareFmt = !s.pieLabels ? pieShareFormat(s.labelFmt) : undefined;
  if (shareFmt) return formatValue(share, shareFmt).text;
  const pct = `${Math.round(share * 1000) / 10}%`;
  // (a number its format hides leaves nothing to set apart)
  return s.pieLabels === 'both' && value().trim() ? `${value()}; ${pct}` : pct;
}

function drawPie(ctx: Ctx, chart: Chart, data: SeriesData[], area: Box, fs: number, family: string, shown?: SeriesData[]): ChartHits {
  const plot = area;
  if (!data[0]) return { plot, fitLabels: [], fits: [] };
  const pal = chartPalette(chart);
  const cx = area.x + area.w / 2, cy = area.y + area.h / 2, r = Math.max(4, Math.min(area.w, area.h) / 2 - 4);
  // (a doughnut has a ring for each series, the first innermost; a pie shows its first series alone)
  const hole = doughnutHole(chart), rings = hole === undefined ? data.slice(0, 1) : data;
  const inner = hole === undefined ? 0 : (r * hole) / 100, thick = (r - inner) / rings.length;
  const wedges: ClickPart[] = [];
  rings.forEach((d, i) => {
    const r0 = inner + thick * i, r1 = r0 + thick;
    const vals = d.ys.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
    const total = vals.reduce((a, b) => a + b, 0);
    // on a dashboard, the categories the pick leaves any of (the rest are faded)
    const left = shown?.[i], leftIn = shown && new Set(left?.cats.filter((_, j) => left.ys[j] > 0));
    let a0 = (sliceAngle(chart.firstSlice) / 180 - 0.5) * Math.PI;
    vals.forEach((v, j) => {
      if (!total || !v) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      ctx.beginPath();
      if (r0 > 0) { ctx.arc(cx, cy, r1, a0, a1); ctx.lineTo(cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0); ctx.arc(cx, cy, r0, a1, a0, true); } else { ctx.moveTo(cx, cy); ctx.arc(cx, cy, r1, a0, a1); }
      ctx.closePath();
      const color = pal[j % pal.length], cat = d.cats[j];
      ctx.fillStyle = !leftIn || leftIn.has(cat) ? color : withAlpha(color, 0.3);
      (ctx as CanvasRenderingContext2D).fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.setLineDash([]); ctx.stroke();
      if (cat) wedges.push({ shape: 'wedge', cx, cy, r: r1, ...(r0 > 0 ? { inner: r0 } : {}), from: a0, to: a1, pick: [{ level: 0, value: cat }] });
      if (chart.series[i]?.labels) {
        const m = (a0 + a1) / 2, at = r0 > 0 ? (r0 + r1) / 2 : r1 * 0.65;
        const t = pieLabel(chart.series[i], d, j, v / total);
        text(ctx, t, cx + Math.cos(m) * at, cy + Math.sin(m) * at + fs * 0.35, { size: fs * 0.92, family, align: 'center', color: '#ffffff', bold: true });
      }
      a0 = a1;
    });
  });
  return { plot, fitLabels: [], fits: [], parts: wedges };
}

// ---------------------------------------------------------------- pictures

/** A chart as shapes and text in points (96 pixels to 72 points), for SVG and EMF pictures. */
export function chartItems(chart: Chart, data: SeriesData[]): Item[] {
  const v = new VectorContext();
  drawChart(v, chart, data, chart.w, chart.h);
  return scaleItems(v.items, 0.75);
}

/** A chart as an SVG picture (for documents, slides and Save as Picture). */
export function chartSvg(chart: Chart, data: SeriesData[]): string {
  return itemsToSvg(chartItems(chart, data), { x1: 0, y1: 0, x2: chart.w * 0.75, y2: chart.h * 0.75 });
}

function scaleItems(items: Item[], k: number): Item[] {
  const seg = (s: Seg): Seg => (s.k === 'Z' ? s : s.k === 'C' ? { k: 'C', x1: s.x1 * k, y1: s.y1 * k, x2: s.x2 * k, y2: s.y2 * k, x: s.x * k, y: s.y * k } : { k: s.k, x: s.x * k, y: s.y * k });
  return items.map((one) => {
    const c = one.clip;
    const it = c ? { ...one, clip: { x1: c.x1 * k, y1: c.y1 * k, x2: c.x2 * k, y2: c.y2 * k, ...(c.turned ? { turned: c.turned.map((p) => ({ x: p.x * k, y: p.y * k })) } : {}) } } : one;
    if (it.kind === 'path') return { ...it, segs: it.segs.map(seg), ...(it.stroke ? { stroke: { ...it.stroke, width: it.stroke.width * k } } : {}) };
    if (it.kind === 'text') return { ...it, x: it.x * k, y: it.y * k, size: it.size * k, widths: it.widths.map((w) => w * k), ...(it.stroke ? { stroke: it.stroke * k } : {}) };
    return { ...it, x: it.x * k, y: it.y * k, w: it.w * k, h: it.h * k };
  });
}

/** A chart drawn on a new canvas at a scale (PNG pictures). */
export function chartCanvas(chart: Chart, data: SeriesData[], scale = 2): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(chart.w * scale);
  c.height = Math.round(chart.h * scale);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  drawChart(ctx, chart, data, chart.w, chart.h);
  return c;
}
