// SVG pictures of a drawing, from the same recorded shapes and text as the EMF pictures.

import { xmlChars } from '../io/xml';
import { Item, Seg, ImageItem, itemBounds, parseColor } from './vector';
import { EmfBox, keepLastPart, ownPixels, placed, type EmfPixels, type ReadPixels } from './emf';
import { rgbaToPng } from './emf-read';
import { showableSrc } from './images';
import { CSS_COLOR_NAMES, colorChannels, cssLower, isCssColor } from './css-color';
import { cssString } from './css-string';
import { turnedSvgImage } from './upright';
import { cropFraction } from './crop';
import { visualText } from '../text/bidi';
import { LeftOutPictures, type LeftOutPicture } from './left-out';

const n = (v: number): string => String(Math.round(v * 100) / 100);

function pathData(segs: Seg[]): string {
  return segs.map((s) => (s.k === 'Z' ? 'Z' : s.k === 'C' ? `C${n(s.x1)} ${n(s.y1)} ${n(s.x2)} ${n(s.y2)} ${n(s.x)} ${n(s.y)}` : `${s.k}${n(s.x)} ${n(s.y)}`)).join('');
}

const esc = (t: string): string => xmlChars(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A fill or stroke colour as attributes. See-through colours become a plain colour and an
 * opacity, which every SVG reader takes (PowerPoint's and Word's don't all read rgba()). A colour
 * SVG 1.1 has (#rgb, #rrggbb, a name) goes in as written, as does a word that is a colour only
 * where it is shown (currentcolor); any other text is black, as in the EMF, EPS and PDF writers.
 */
function paint(attr: 'fill' | 'stroke', colour: string): string {
  const c = cssLower(colour.trim());
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(c) || CSS_COLOR_NAMES.has(c) || (isCssColor(c) && !colorChannels(c))) return `${attr}="${esc(colour)}"`;
  const { r, g, b, a } = parseColor(colour);
  const hex = '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  return `${attr}="${hex}"${a < 1 ? ` ${attr}-opacity="${n(Math.max(0, a))}"` : ''}`;
}

/**
 * A clip's name from its own outline (a hash of it): the same outline always has the same name, so a drawing's SVG is the
 * same each time it is made, and two pictures put on one page never share a name for different outlines.
 */
export function clipName(prefix: string, outline: string): string {
  // (two hashes, 64 bits together: with one, some two of a few thousand outlines printed together could share a name)
  let h = 0x811c9dc5, k = 0x9e3779b9;
  for (let i = 0; i < outline.length; i++) {
    const c = outline.charCodeAt(i);
    h = Math.imul(h ^ c, 0x01000193);
    k = Math.imul(k ^ c, 0x5bd1e995);
    k ^= k >>> 15;
  }
  return `${prefix}${(h >>> 0).toString(36)}-${(k >>> 0).toString(36)}`;
}

/** The kinds of picture no viewer shows in an SVG: a Windows metafile, which goes in only as the copy `showableSrc` makes of it. (A TIFF stays: WebKit draws one.) */
const NOT_IN_SVG = /^data:image\/(?:x-ms-|x-)?(?:emf|wmf)[;,]/i;

/** A picture, cropped by drawing it larger inside a clip (SVG's way of showing part of an image); `defined` holds the clips already written. `left`, where the caller keeps it, counts the pictures left out, which it tells the person about. */
function svgImage(item: ImageItem, defined: Set<string>, left?: { count: number }): string {
  // a Windows metafile goes in as its SVG copy (an SVG viewer can't show EMF)
  // (and one whose data isn't here has nothing to draw)
  const src = showableSrc(item.src) ?? (item.src.startsWith('data:') ? item.src : null);
  // (a metafile with no copy is left out rather than written in as it is: put there, it shows as
  // nothing in every viewer and makes the file many times larger)
  if (src && NOT_IN_SVG.test(src)) { if (left) left.count++; return ''; }
  if (!src) { if (left) left.count++; return ''; }
  const it = { ...item, src };
  const c = it.crop;
  const rx = it.radius ? ` rx="${n(it.radius)}"` : '';
  if ((!c || !(c.l || c.t || c.r || c.b)) && !rx) {
    return turnedSvgImage(it.src, it.x, it.y, it.w, it.h) ?? `<image x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" preserveAspectRatio="none" href="${esc(it.src)}"/>`;
  }
  const k = c ?? { l: 0, t: 0, r: 0, b: 0 };
  const W = it.w / cropFraction(k.l, k.r), H = it.h / cropFraction(k.t, k.b);
  const rect = `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}"${rx}/>`;
  const id = clipName('crop', rect);
  // (a clip is written once, however many pictures use it)
  const clip = defined.has(id) ? '' : `<clipPath id="${id}">${rect}</clipPath>`;
  defined.add(id);
  return clip + (turnedSvgImage(it.src, it.x - k.l * W, it.y - k.t * H, W, H, ` clip-path="url(#${id})"`) ??
    `<image clip-path="url(#${id})" x="${n(it.x - k.l * W)}" y="${n(it.y - k.t * H)}" width="${n(W)}" height="${n(H)}" preserveAspectRatio="none" href="${esc(it.src)}"/>`);
}

/** Pixels as a JPEG data URL, or null when some are see-through or there is no browser to make one. */
function jpegOf(px: EmfPixels): string | null {
  if (typeof document === 'undefined') return null;
  for (let i = 3; i < px.rgba.length; i += 4) if (px.rgba[i] < 255) return null;
  try {
    const c = document.createElement('canvas');
    c.width = px.w;
    c.height = px.h;
    const g = c.getContext('2d');
    if (!g) return null;
    const data = g.createImageData(px.w, px.h);
    data.data.set(px.rgba);
    g.putImageData(data, 0, 0);
    const url = c.toDataURL('image/jpeg', 0.92);
    c.width = c.height = 0;   // (its memory freed now)
    return url.startsWith('data:image/jpeg') ? url : null;
  } catch {
    return null;
  }
}

/** The most cut pictures CutPictures keeps, and the most characters of them (and of the pictures they were cut from). */
const MOST_CUT = 128, MOST_CUT_CHARS = 64 * 1024 * 1024;
/** How long (ms) cut pictures are kept after the last save that used them. */
const CUT_KEPT_FOR = 5 * 60_000;

/**
 * Cut pictures (cropPicturesForSvg) kept from one save to the next, so that AutoSave doesn't read, cut and pack the same
 * photo each time. Found by the whole picture, its crop, its size and the resolution: another of any of these is cut
 * anew. The ones not used for longest go first, past MOST_CUT of them or MOST_CUT_CHARS; and all of them
 * CUT_KEPT_FOR after the last use, so that a document closed leaves none behind.
 */
export class CutPictures {
  private list: { key: string; src: string; cut: string }[] = [];
  private chars = 0;
  private letGo: ReturnType<typeof setTimeout> | undefined;
  constructor(private most = MOST_CUT, private mostChars = MOST_CUT_CHARS) {}

  /** Starts the wait to let them go again. */
  private used(): void {
    clearTimeout(this.letGo);
    const wait = setTimeout(() => { this.list = []; this.chars = 0; }, CUT_KEPT_FOR);
    // (the command line does not stay open for it)
    if (typeof wait === 'object') (wait as { unref?: () => void }).unref?.();
    this.letGo = wait;
  }

  get(key: string, src: string): string | null {
    const i = this.list.findIndex((e) => e.key === key && e.src === src);
    if (i < 0) return null;
    this.used();
    const [e] = this.list.splice(i, 1);
    this.list.push(e);
    return e.cut;
  }

  put(key: string, src: string, cut: string): void {
    if (src.length + cut.length > this.mostChars) return;
    this.used();
    this.list.push({ key, src, cut });
    this.chars += src.length + cut.length;
    while (this.list.length > this.most || this.chars > this.mostChars) { const e = this.list.shift()!; this.chars -= e.src.length + e.cut.length; }
  }
}

/** How cropPicturesForSvg cuts, when not as for a file to share. */
export interface CutHow {
  /** The most dots to the inch a cut picture keeps where it is placed (its own resolution when left out). */
  dpi?: number;
  /** A picture that can't be read or cut stays whole, under its crop, rather than left out (still counted in `missed`). */
  keepMissed?: boolean;
  /** Where cut pictures are kept from one time to the next. */
  kept?: CutPictures;
}

/**
 * The items with each cropped picture cut down to the part shown, for an SVG file someone else
 * gets: SVG crops with a clip, which leaves the whole picture in the file for anyone to uncrop.
 * A cropped picture whose pixels can't be read, or that is too big to cut, is left out (`missed`), rather
 * than written whole.
 */
export async function cropPicturesForSvg(items: Item[], pixels: ReadPixels, /** Told before each cropped picture is cut. */ each?: () => void, how: CutHow = {}): Promise<{ items: Item[]; missed: number; missedAt: LeftOutPicture[] }> {
  const missedAt: LeftOutPicture[] = [];
  const out: Item[] = [];
  for (const it of items) {
    const c = it.kind === 'image' ? it.crop : undefined;
    if (it.kind !== 'image' || !c || !(c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0)) { out.push(it); continue; }
    each?.();
    const dpi = how.dpi ?? Infinity;
    const key = JSON.stringify([it.w, it.h, c.l, c.t, c.r, c.b, String(dpi)]);
    let src = how.kept?.get(key, it.src) ?? null;
    const px = src ? null : await pixels(it.src).catch(() => null);
    const own = px && await ownPixels(it, px, pixels);
    // (one too big to cut or to write as a PNG, past what the browser can hold, is left out too, never
    // the whole printout or file lost for it)
    try {
      // (cut to the part shown, unturned and unflipped: the picture keeps its own turn, flip and corners)
      // (at the picture's own resolution, not the 300 dpi a metafile's pictures are kept to: a 600 dpi figure stays 600 dpi, unless the caller asks for less)
      const got = own ? placed({ ...own.it, rot: 0, flipH: false, flipV: false, radius: 0 }, own.px, dpi) : null;
      // (a photo stays a JPEG: as a PNG its cut would be many times the size)
      if (got) src = /^data:image\/jpe?g[;,]/i.test(it.src) ? jpegOf(got.pixels) : null;
      if (got && !src) {
        const png = rgbaToPng(got.pixels.rgba instanceof Uint8Array ? got.pixels.rgba : new Uint8Array(got.pixels.rgba.buffer, got.pixels.rgba.byteOffset, got.pixels.rgba.length), got.pixels.w, got.pixels.h);
        let bin = '';
        for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
        src = `data:image/png;base64,${btoa(bin)}`;
      }
      if (got && src) how.kept?.put(key, it.src, src);
    } catch { src = null; }
    if (!src) { missedAt.push({ src: it.src, x: it.x, y: it.y, w: it.w, h: it.h }); if (how.keepMissed) out.push(it); continue; }
    const rest: ImageItem = { ...it, src };
    delete rest.crop;
    delete rest.px;
    out.push(rest);
  }
  return { items: out, missed: missedAt.length, missedAt };
}

/**
 * Each page's cropped pictures cut down to the part shown (cropPicturesForSvg), in place, for a PDF
 * or a printout someone else gets; how many cropped pictures couldn't be read and were left out (one that
 * several pages show in the same place, a slide layout's or a header's, counted once).
 * Each picture is read once, however many pages it is on, and let go after its last cropped copy: a
 * deck of different large photos never holds all their pixels at once.
 */
export async function cropPagesForSvg(pages: { items: Item[]; origin?: { x: number; y: number } }[], pixels: ReadPixels, /** Told how many of the cropped pictures are done, before each one is cut and at the end. */ progress?: (done: number, total: number) => void): Promise<number> {
  const cropped = (it: Item) => it.kind === 'image' && !!it.crop && (it.crop.l > 0 || it.crop.t > 0 || it.crop.r > 0 || it.crop.b > 0);
  const uses = new Map<string, number>();
  for (const p of pages) for (const it of p.items) if (it.kind === 'image' && cropped(it)) uses.set(it.src, (uses.get(it.src) ?? 0) + 1);
  const read = new Map<string, Promise<EmfPixels | null>>();
  // (and the part last read of one too large to read whole: a photo cropped alike on every slide is read once)
  const partOnce = keepLastPart(pixels);
  const pixelsOnce: ReadPixels = (src, part) => {
    if (part) return partOnce(src, part);
    let got = read.get(src);
    if (!got) got = pixels(src);
    const left = (uses.get(src) ?? 1) - 1;
    uses.set(src, left);
    if (left > 0) read.set(src, got); else read.delete(src);
    // (and no more than a few at once: a picture used again much later is read again then)
    while (read.size > 3) read.delete(read.keys().next().value!);
    return got;
  };
  const missed = new LeftOutPictures();
  // (counted in cropped pictures, as the note says, told before each one is cut: a page of many moves on within the page)
  const count = (p: { items: Item[] }) => p.items.reduce((n, it) => n + (cropped(it) ? 1 : 0), 0);
  const total = progress ? pages.reduce((n, p) => n + count(p), 0) : 0;
  let done = 0;
  const each = progress ? () => progress(done++, total) : undefined;
  for (const p of pages) {
    if (!count(p)) continue;
    const cut = await cropPicturesForSvg(p.items, pixelsOnce, each);
    p.items = cut.items;
    missed.page(cut.missedAt, p.origin);
  }
  if (total) progress?.(total, total);
  return missed.count;
}

/** The boxes that a list's items take up, with room for what the bounds leave out (four numbers each), and those of the pieces of each path looked into. */
interface Places { count: number; at: Float64Array; pieces: Map<number, { segs: Seg[]; at: Float64Array }[]> }
const PLACES = new WeakMap<readonly Item[], Places>();
/** (One whose place isn't known, a damaged file's, is on every page.) */
const EVERYWHERE = [-Infinity, -Infinity, Infinity, Infinity];
function placeOf(it: Item): number[] {
  const b = itemBounds([it]);
  if (!b) return EVERYWHERE;
  // (a miter's point, and letters lower or higher than most)
  const past = 1 + (it.kind === 'text' ? it.size : it.kind === 'path' ? (it.stroke?.width ?? 0) * (it.stroke?.join === 'miter' ? Math.max(2, (it.stroke.miter ?? 10) / 2) : 2) : 0);
  return [b.x1 - past, b.y1 - past, b.x2 + past, b.y2 + past];
}
/** The places of a list's items, worked out once for all the pages that it is printed on. */
function placesOf(items: readonly Item[]): Places {
  const had = PLACES.get(items);
  if (had?.count === items.length) return had;
  const at = new Float64Array(items.length * 4);
  items.forEach((it, i) => at.set(placeOf(it), i * 4));
  const made: Places = { count: items.length, at, pieces: new Map() };
  PLACES.set(items, made);
  return made;
}

/**
 * The items a page shows, for printing: what lies outside its box is left out, so a drawing over many pages isn't written whole
 * on each. All the bonds of one color are recorded as one path: of a path, only the pieces on the page.
 */
function onPage(items: readonly Item[], box: EmfBox): Item[] {
  const out: Item[] = [], places = placesOf(items);
  const shows = (at: Float64Array, i: number): boolean => !(at[i] > box.x2 || at[i + 2] < box.x1 || at[i + 1] > box.y2 || at[i + 3] < box.y1);
  for (let i = 0; i < items.length; i++) {
    if (!shows(places.at, i * 4)) continue;
    const it = items[i];
    if (it.kind !== 'path') { out.push(it); continue; }
    let pieces = places.pieces.get(i);
    if (!pieces) {
      const parts: Seg[][] = [];
      for (const s of it.segs) { if (s.k === 'M' || !parts.length) parts.push([]); parts[parts.length - 1].push(s); }
      places.pieces.set(i, pieces = parts.map((segs) => ({ segs, at: Float64Array.from(placeOf({ ...it, segs })) })));
    }
    const kept = pieces.filter((x) => shows(x.at, 0));
    out.push(kept.length === pieces.length ? it : { ...it, segs: kept.flatMap((x) => x.segs) });
  }
  return out;
}

/** An SVG file showing the items, one point to one SVG unit, sized in points. */
export function itemsToSvg(items: Item[], box: EmfBox, /** For printing: bonds, arrows and symbols are marked (data-ink), so Pure Black and White never takes a wedge for a background (print-color.ts), and so are the pieces of a gradient (data-band), which are one background together, and an orbital's phase without an outline (data-edge), which gets one there when it prints white; and only what is on the page is written. */ markInk = false, /** Where the caller keeps it: counts the pictures left out because nothing could show them. */ left?: { count: number }): string {
  const W = box.x2 - box.x1, H = box.y2 - box.y1;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${n(W)}pt" height="${n(H)}pt" viewBox="${n(box.x1)} ${n(box.y1)} ${n(W)} ${n(H)}">`];
  // an item cut off by a rectangle (a table row of exact height) goes in a group cut to it, one clipPath for each rectangle
  const clips = new Map<string, string>();
  const clipsDone = new Set<string>();
  const shown = markInk ? onPage(items, box) : items;
  for (const [k, it] of shown.entries()) {
    const at = out.length;
    if (it.kind === 'path') {
      const ink = markInk ? `${it.ink ? ' data-ink="1"' : ''}${it.band ? ' data-band="1"' : ''}` : '';
      if (!it.segs.some((s) => s.k !== 'M')) continue;
      if (it.fill) {
        const d = pathData(it.segs), next = shown[k + 1];
        // (an orbital's phase with no outline of its own)
        const edge = markInk && it.edge && !it.band && !(next?.kind === 'path' && next.stroke && pathData(next.segs) === d);
        out.push(`<path d="${d}" ${paint('fill', it.fill)}${ink}${edge ? ' data-edge="1"' : ''}/>`);
        // (and one filled with a gradient: round all of it, after its last piece)
        const around = markInk && it.whole ? pathData(it.whole.segs) : '', more = next?.kind === 'path' ? next : undefined;
        if (around && !(more?.whole && (more.whole === it.whole || pathData(more.whole.segs) === around)) && !(more?.stroke && pathData(more.segs) === around)) out.push(`<path d="${around}" fill="none" data-edge="${esc(it.whole!.colors)}"/>`);
      }
      else if (it.stroke) {
        const st = it.stroke;
        out.push(`<path d="${pathData(it.segs)}" fill="none" ${paint('stroke', st.color)} stroke-width="${n(st.width)}" stroke-linecap="${st.cap}" stroke-linejoin="${st.join}"${st.join === 'miter' ? ` stroke-miterlimit="${n(Math.max(1, st.miter ?? 10))}"` : ''}${ink}/>`);
      }
    } else if (it.kind === 'image') {
      // turned about its middle, and flipped about it (Arrange ▸ Flip) before turning, as the PDF has it
      const cx = n(it.x + it.w / 2), cy = n(it.y + it.h / 2);
      const turn = [it.rot ? `rotate(${n(it.rot)} ${cx} ${cy})` : '', it.flipH || it.flipV ? `translate(${cx} ${cy}) scale(${it.flipH ? -1 : 1} ${it.flipV ? -1 : 1}) translate(${n(-(it.x + it.w / 2))} ${n(-(it.y + it.h / 2))})` : ''].filter(Boolean).join(' ');
      const one = svgImage(it, clipsDone, left);
      out.push(turn && one ? `<g transform="${turn}">${one}</g>` : one);
    } else {
      const family = /^(sans-serif|system-ui|helvetica)$/i.test(it.family) ? 'Arial' : it.family;
      // right-to-left text (a right-to-left piece of a document's line): its letters in the order they
      // are seen, as the PDF has them, from its left end (x), kept in that order by the reader (#962):
      // by the attributes below, and for a reader that leaves them out, between a left-to-right
      // override (U+202D) and its end (U+202C), as UAX #9 (explicit overrides) has it
      const shown = it.rtl ? `\u202D${visualText(it.text, it.widths, true).text}\u202C` : it.text;
      out.push(
        `<text x="${n(it.x)}" y="${n(it.y)}" font-family="'${esc(cssString(family))}', Arial, Helvetica, sans-serif" font-size="${n(it.size)}"` +
          `${it.bold ? ' font-weight="bold"' : ''}${it.italic ? ' font-style="italic"' : ''} ${it.stroke ? `fill="none" ${paint('stroke', it.color)} stroke-width="${n(it.stroke)}" stroke-linejoin="round"` : paint('fill', it.color)}${it.angle ? ` transform="rotate(${n(-it.angle)} ${n(it.x)} ${n(it.y)})"` : ''}${it.rtl ? ' direction="ltr" unicode-bidi="bidi-override"' : ''} xml:space="preserve">${esc(shown)}</text>`,
      );
    }
    const c = it.clip;
    if (c && out.length > at) {
      const rect = `x="${n(c.x1)}" y="${n(c.y1)}" width="${n(c.x2 - c.x1)}" height="${n(c.y2 - c.y1)}"`;
      const shape = c.turned ? `<path d="${c.turned.map((p, i) => `${i ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).join('')}Z"/>` : `<rect ${rect}/>`, key = c.turned ? shape : rect;
      const drawn = out.splice(at);
      let id = clips.get(key);
      if (!id) {
        id = clipName('cut', key);
        clips.set(key, id);
        if (!clipsDone.has(id)) out.push(`<clipPath id="${id}">${shape}</clipPath>`);
        clipsDone.add(id);
      }
      out.push(`<g clip-path="url(#${id})">`, ...drawn, '</g>');
    }
  }
  out.push('</svg>');
  return out.join('\n');
}
