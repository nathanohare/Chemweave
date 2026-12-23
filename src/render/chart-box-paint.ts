// Drawing a chart of Document and Slides modes (a chart with its own data) into a box on the
// page or slide. The chart is laid out at the box's size, so resizing it reflows the chart (its
// text stays the same size) as in Word and PowerPoint, rather than stretching a picture.

import { fitEnergyUnit } from '../energy-unit';
import type { SeriesData } from '../sheet/chart';
import { BoxCache, ChartBox, boxData, sharedLook, type SharedLook, PX_PER_PT } from '../sheet/chart-box';
import { drawChart, chartCanvas } from './chart-draw';

/** The most numbers and labels kept of the large charts' series, so that a page of them is not worked out again each time it is drawn. */
const KEPT_VALUES = 20_000_000;
/** The numbers and labels held by a chart's series: labels that several of them share count once. */
export const valuesIn = (d: SeriesData[]): number => d.reduce((n, s) => n + s.ys.length, 0) + [...new Set(d.map((s) => s.cats))].reduce((n, c) => n + c.length, 0);
const data = new BoxCache<SeriesData[]>(boxData, valuesIn, KEPT_VALUES, (b) => sharedLook(b) ?? b);

/** The box's series. */
export const chartBoxData = (b: ChartBox): SeriesData[] => data.get(b);

/** Draw the chart into the box x, y, w × h (in the context's units, points). */
export function paintChartBox(ctx: CanvasRenderingContext2D, b: ChartBox, x: number, y: number, w: number, h: number): void {
  const cw = Math.max(1, Math.abs(w) * PX_PER_PT), ch = Math.max(1, Math.abs(h) * PX_PER_PT);
  ctx.save();
  ctx.translate(Math.min(x, x + w), Math.min(y, y + h));
  ctx.scale(1 / PX_PER_PT, 1 / PX_PER_PT);
  try {
    drawChart(ctx, { ...b.chart, w: cw, h: ch }, chartBoxData(b), cw, ch);
  } finally {
    ctx.restore();
  }
}

/** A 1 × 1 picture, where there is no canvas to draw on (tests, and readers run without a page). */
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';

/** Can a 2D canvas be made here at all? */
function canvasAvailable(): boolean {
  try {
    return typeof document !== 'undefined' && !!document.createElement('canvas').getContext('2d');
  } catch {
    return false;
  }
}

/**
 * The chart as a PNG data URL `w` × `h` points, at `scale` pixels per pixel (for the picture other
 * programs see). A canvas too big for the browser (it gives an empty picture, "data:,") or a drawing
 * that fails is tried again at 1 pixel per pixel. If both fail, the picture is a grey box saying so (the
 * chart itself is still saved with its data); only where there is no canvas at all is it a blank pixel.
 */
export function chartBoxPng(b: ChartBox, w: number, h: number, scale = 3): string {
  // (a chart its file shows in many places: one picture for all of the same size, and past MAX_PICTURES sizes one of those
  // it has, since every place draws the chart itself and this only stands in for it)
  const shared = sharedLook(b, 1), many = !!shared && shared.chart.places > 1, key = `${Math.round(w * 100)}x${Math.round(h * 100)}x${scale} ${fitEnergyUnit()}`;
  const had = many && madeAlready(shared, key);
  if (had) return had;
  const url = chartPngOrNull(b, w, h, scale);
  if (shared && url && (many || !shared.pictures.size)) noteMade(shared, key, url);
  return url ?? warningPng(Math.max(1, Math.round(w * PX_PER_PT)), Math.max(1, Math.round(h * PX_PER_PT))) ?? BLANK_PNG;
}

/** The most pictures drawn of a chart shown in several places. */
const MAX_PICTURES = 20;
/** The picture drawn of such a chart at this size, or one of another size when it has its most. */
const madeAlready = (shared: SharedLook, key: string): string | undefined =>
  shared.pictures.get(key) ?? (shared.chart.pictures.length < MAX_PICTURES ? undefined : shared.pictures.values().next().value ?? shared.chart.pictures[0]);
const noteMade = (shared: SharedLook, key: string, url: string): void => { shared.chart.pictures.push(url); shared.pictures.set(key, url); };

/** chartBoxPng, or null where the chart could not be drawn (or there is no canvas). */
function chartPngOrNull(b: ChartBox, w: number, h: number, scale = 3): string | null {
  if (!canvasAvailable()) return null;
  const cw = Math.max(1, Math.round(w * PX_PER_PT)), ch = Math.max(1, Math.round(h * PX_PER_PT));
  let failure: unknown = null;
  for (const k of scale > 1 ? [scale, 1] : [scale]) {
    try {
      const url = chartCanvas({ ...b.chart, w: cw, h: ch }, chartBoxData(b), k).toDataURL('image/png');
      if (url.startsWith('data:image/png')) return url;
      failure = new Error(`The chart's ${Math.round(cw * k)} × ${Math.round(ch * k)} pixel picture was refused`);
    } catch (e) {
      failure = e;
    }
  }
  console.error('Chart picture not drawn:', failure);
  return null;
}

/**
 * The picture of a chart to write into a file for other programs: drawn from the chart's data now, at `w` × `h`
 * points, since the picture kept with the chart is only made again in its dialog and is old after the chart's data
 * or look was changed another way. Where nothing can be drawn (no canvas), `stored` is what there is. `standIn`: it is
 * only for programs that can't draw the chart, so one its file shows at a great many sizes needs no picture for each.
 */
export function chartPictureNow(b: ChartBox, w: number, h: number, stored: string, standIn = false): string {
  // (`energy`: the unit its fits' energies are in, a setting, so a picture drawn before it changed is not taken)
  const energy = fitEnergyUnit();
  const shared = standIn ? sharedLook(b) : undefined, size = `${Math.round(w * 100)}x${Math.round(h * 100)}x3 ${energy}`;
  const made = shared && madeAlready(shared, size);
  if (made) return made;
  // (boxes are never changed in place, so a picture drawn once at a size is kept: a painted page asks again at every repaint)
  const key = `${Math.round(w * 100)}x${Math.round(h * 100)} ${energy}`;
  const of = sharedLook(b) ?? b;
  let per = drawn.get(of);
  const hit = per?.get(key);
  if (hit) return hit;
  const url = chartPngOrNull(b, w, h);
  // (a chart that can't be drawn keeps the picture stored with it, a better stand-in than a grey box; that is not
  // kept here, so the next ask tries drawing again, and each picture of the chart gets its own stored one)
  if (!url) return stored;
  if (shared) noteMade(shared, size, url);
  if (!per) drawn.set(of, per = new Map());
  if (per.size > 8) per.clear();
  per.set(key, url);
  return url;
}

const drawn = new WeakMap<object, Map<string, string>>();

/**
 * What chartPictureNow gives, as the fields of the picture it stands in for: the whole chart is drawn
 * into the box it has now, so what the page doesn't use on a chart either (a crop, Picture Format settings)
 * and the pixel size of the picture kept with it don't go along: the new picture is not cropped again.
 */
export function chartPictureAs(b: ChartBox, w: number, h: number, stored: string): { src: string; crop: undefined; fx: undefined; px?: { w: number; h: number } } {
  const src = chartPictureNow(b, w, h, stored);
  return { src, crop: undefined, fx: undefined, px: pngDataUrlPixels(src) ?? undefined };
}

/** A PNG data URL's size in pixels, from its header (null when it is not a PNG). */
export function pngDataUrlPixels(url: string): { w: number; h: number } | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]{32})/.exec(url);
  if (!m) return null;
  try {
    const t = atob(m[1]);
    const u = (at: number) => ((t.charCodeAt(at) << 24) | (t.charCodeAt(at + 1) << 16) | (t.charCodeAt(at + 2) << 8) | t.charCodeAt(at + 3)) >>> 0;
    return t.slice(1, 4) === 'PNG' ? { w: u(16), h: u(20) } : null;
  } catch {
    return null;
  }
}

/** A plain grey box saying the chart's picture couldn't be made, shaped as the chart, for other programs to show in its place. */
function warningPng(cw: number, ch: number): string | null {
  try {
    const k = Math.min(1, 800 / Math.max(cw, ch));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(cw * k));
    c.height = Math.max(1, Math.round(ch * k));
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#f2f2f2';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#bfbfbf';
    g.strokeRect(0.5, 0.5, c.width - 1, c.height - 1);
    g.fillStyle = '#595959';
    g.font = `${Math.max(8, Math.min(14, c.height / 6))}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.fillText(CHART_PICTURE_FAILED, c.width / 2, c.height / 2);
    const url = c.toDataURL('image/png');
    return url.startsWith('data:image/png') ? url : null;
  } catch {
    return null;
  }
}

/** What the picture other programs show says when the chart couldn't be drawn into it. */
export const CHART_PICTURE_FAILED = 'The chart could not be drawn here. Open it in Chemweave to see it.';
