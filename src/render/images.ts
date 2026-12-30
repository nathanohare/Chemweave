// Pictures on the page: each image is decoded once and kept, keyed by its data. Drawing asks
// for an image and gets it when it is ready; until then the picture shows as a grey box, and
// a redraw is asked for when it arrives. Windows metafiles (EMF, from MestReNova, Excel and
// Office) are kept as they are, and shown through an SVG copy so they stay sharp.

import { canvasPngUrl } from './canvas-url';
import { emfToSvg, emfSize } from './emf-read';
import { startsAsSvg } from '../io/cdxml-sniff';
import { crc32, dibAsBmp, pictureInBitmap, pictureTurn, pngChunk, pngTurns, shownPictureSize } from './image-header';

interface Entry { img: HTMLImageElement; ready: boolean; failed: boolean; /** The turn it was last asked for in (see `paintTurn`), and when. */ used?: number; at?: number }

let turn = 0, turnEnding = false;
/**
 * A count that goes up once the code running now has finished. A paint runs all at once, so
 * what was asked for in this turn is on the screen now and must not be forgotten for room: that
 * would load it again, redraw, and forget another, round and round.
 */
export function paintTurn(): number {
  if (!turnEnding) {
    turnEnding = true;
    void Promise.resolve().then(() => { turn++; turnEnding = false; });
  }
  return turn;
}

const cache = new Map<string, Entry>();
/** Pictures are forgotten, least recently drawn first, once their data passes `keepChars` characters (decoded again if needed; tests set it lower). */
export const imageCache = { keepChars: 150_000_000 };

/** How soon a picture forgotten for room and asked for again says that what is on the screen is more than is kept (milliseconds). */
const AGAIN = 10_000;
/** The pictures just forgotten, by a short key, and when; and until when those asked for lately all stay. */
const gone = new Map<string, number>();
let stayUntil = -Infinity;
const shortKey = (src: string): string => `${src.length}:${src.slice(0, 40)}:${src.slice(-80)}`;

/**
 * Pictures on the screen that are together more than is kept: a page is painted a piece at a time, and each picture that loads paints
 * it again, so one forgotten for another would be asked for, load and forget the next, without end. Those asked for lately stay then.
 */
function askedAgain(src: string): void {
  const t = performance.now(), key = shortKey(src), at = gone.get(key);
  if (at !== undefined && t - at < AGAIN) stayUntil = t + AGAIN;
  gone.delete(key);
}

function forgetOld(now: number): void {
  const t = performance.now(), stay = t < stayUntil;
  for (const [k, at] of gone) { if (t - at < AGAIN) break; gone.delete(k); }
  let total = 0;
  for (const k of cache.keys()) total += k.length;
  for (const [k, e] of cache) {
    if (total <= imageCache.keepChars || cache.size <= 1) break;
    // (one drawn in this paint stays, even past the limit)
    if (e.used === now || (stay && t - (e.at ?? -Infinity) < AGAIN)) continue;
    total -= k.length;
    cache.delete(k);
    shown.delete(k);
    gone.set(shortKey(k), t);
  }
}
const listeners: (() => void)[] = [];

/** How many are waiting for pictures to load (onImageReady), to check that a view closed lets go of its own. */
export const imageWaiters = (): number => listeners.length;

/** Call `fn` whenever a picture finishes loading (to redraw). */
export function onImageReady(fn: () => void): () => void {
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Tell every listener a picture is ready: a copy of the list, so one that stops listening (picturesDecoded) doesn't make the next one missed. */
function tellReady(): void {
  for (const f of [...listeners]) f();
}

/**
 * Paint a picture of a page again a moment after pictures stop arriving (one drawn before its
 * pictures had loaded shows them as grey boxes), while `alive` holds (an element: while it is on
 * the page); once it no longer does this stops by itself. A few times at most, so pictures more
 * than the picture store keeps can't go round forever (as Reuse Slides does). Returns what stops it sooner.
 */
export function repaintWhenPictures(alive: Element | (() => boolean), paint: () => void, wait = 150, passes = 8): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, n = 0;
  const live = typeof alive === 'function' ? alive : () => alive.isConnected;
  const off = onImageReady(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!live() || n >= passes) { stop(); return; }
      n++;
      try { paint(); } catch { /* left as it was */ }
    }, wait);
  });
  const stop = () => { clearTimeout(timer); off(); };
  return stop;
}

/**
 * Run paints a few at a time (`budget` milliseconds of them, then the rest after the page has had
 * its turn), while `alive` holds, so a long list of slide pictures doesn't hold up the page.
 */
export function paintFewAtATime(jobs: (() => void)[], alive: () => boolean, budget = 30): void {
  const todo = [...jobs];
  const some = () => {
    if (!alive()) return;
    const t0 = performance.now();
    while (todo.length && performance.now() - t0 < budget) {
      try { todo.shift()!(); } catch { /* left as it was */ }
    }
    if (todo.length) setTimeout(some, 0);
  };
  some();
}

let missed = 0;
/** A count of the times a picture was asked for and wasn't ready yet: one painted while it went up has grey boxes in it. */
export function picturesMissed(): number { return missed; }

const shown = new Map<string, string | null>();

/**
 * What a browser can show for a picture: EMF pictures become SVG (null when that can't be done). A
 * picture is its own data here (or a blob made from it), so any other text is no picture: null.
 */
export function showableSrc(src: string): string | null {
  if (!src.startsWith('data:image/x-emf')) return /^(?:data|blob):/i.test(src) ? src : null;
  let s = shown.get(src);
  if (s === undefined) {
    try {
      const svg = emfToSvg(fromDataUrl(src).bytes);
      s = svg ? dataUrl(new TextEncoder().encode(svg.svg), 'image/svg+xml') : null;
    } catch {
      s = null;
    }
    shown.set(src, s);
  }
  return s;
}

/** Whether a picture is still loading (starting it when it hasn't been asked for yet): false once it is ready or has failed. */
export function imageLoading(src: string): boolean {
  if (imageFor(src)) return false;
  const e = cache.get(src);
  return !!e && !e.failed && typeof Image !== 'undefined';
}

/** The decoded image, or null while it loads (or when it can't be shown). */
export function imageFor(src: string): HTMLImageElement | null {
  const now = paintTurn();
  let e = cache.get(src);
  if (e) {
    // used now: last to be forgotten
    cache.delete(src);
    cache.set(src, e);
    e.used = now;
    e.at = performance.now();
  } else {
    askedAgain(src);
    forgetOld(now);
    if (typeof Image === 'undefined') return null;
    const img = new Image();
    e = { img, ready: false, failed: false, used: now, at: performance.now() };
    cache.set(src, e);
    const entry = e;
    img.onload = () => { entry.ready = true; tellReady(); };
    img.onerror = () => { entry.failed = true; tellReady(); };
    const s = showableSrc(src);
    if (s) img.src = s; else entry.failed = true;
  }
  if (!e.ready && !e.failed) missed++;
  return e.ready ? e.img : null;
}

/**
 * Wait, up to `ms`, for pictures still loading to be ready (or to fail), so a save that hands
 * ChemDraw a PNG of each (rasterPng) has them: a picture added just before saving isn't left out.
 */
export function picturesDecoded(srcs: string[], ms = 5000): Promise<void> {
  // (every picture asked for at once, each starting to load: not one at a time as each before it finishes)
  const waiting = () => srcs.map((s) => imageLoading(s)).some(Boolean);
  if (!waiting()) return Promise.resolve();
  return new Promise((resolve) => {
    let stop = () => {};
    const timer = setTimeout(() => { stop(); resolve(); }, ms);
    stop = onImageReady(() => { if (!waiting()) { stop(); clearTimeout(timer); resolve(); } });
  });
}

const rasters = new Map<string, string | null>();

/**
 * A picture the browser has already decoded (an SVG equation, a WebP photo) as a PNG data URL,
 * about `w` by `h` pixels, for files that hold only some picture types (ChemDraw's). Null while
 * it is still loading, or when it can't be drawn. Made at once, so a save or copy needs no wait.
 */
export function rasterPng(src: string, w: number, h: number, background?: string): string | null {
  const key = `${Math.round(w)}x${Math.round(h)}:${background ?? ''}:${src}`;
  if (rasters.has(key)) return rasters.get(key)!;
  const img = imageFor(src);
  if (!img || typeof document === 'undefined') return null;
  let out: string | null = null;
  try {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext('2d');
    if (ctx) {
      if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      out = canvasPngUrl(c);
    }
  } catch {
    out = null;
  }
  // (only the last few are kept: they are big)
  if (rasters.size > 20) rasters.delete(rasters.keys().next().value!);
  rasters.set(key, out);
  return out;
}

/** True when a picture's data could not be read as an image. */
export function imageFailed(src: string): boolean {
  return cache.get(src)?.failed ?? false;
}

/** Load a picture and wait for it; it is kept for the page to draw, unless it was made only for now (`keep` false). */
export function loadImage(src: string, keep = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (keep && !cache.has(src)) {
        const now = paintTurn();
        cache.set(src, { img, ready: true, failed: false, used: now, at: performance.now() });
        forgetOld(now);
      }
      resolve(img);
    };
    img.onerror = () => reject(new Error('This picture could not be read'));
    const s = showableSrc(src);
    if (s) img.src = s; else reject(new Error('This picture could not be read'));
  });
}

/** Bytes as a data URL; a JPEG or PNG in a Windows bitmap, which no page shows, as that picture (pictureInBitmap). */
export function dataUrl(bytes: Uint8Array, mime: string): string {
  if (mime === 'image/bmp') ({ bytes, mime } = pictureInBitmap(bytes) ?? { bytes, mime });
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return `data:${mime};base64,${btoa(s)}`;
}

/**
 * The bytes and type of a data URL. Parameters between the type and the data (such as
 * `;charset=utf-8`, RFC 2397) are skipped; `;base64` is the last of them when the data is base64
 * (spaces around it allowed). The `data:` scheme is matched in any case, as URL schemes are, and
 * the type is given in lower case, as types are case-insensitive (RFC 2045, section 5.1), so
 * `data:IMAGE/PNG;base64,...` is the PNG picture every writer knows.
 */
export function fromDataUrl(src: string): { mime: string; bytes: Uint8Array; ext?: string } {
  const m = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/is.exec(src);
  if (!m) throw new Error('Not a data URL');
  const mime = m[1].trim().toLowerCase();
  if (!mime) throw new Error('Not a data URL');
  // (the extension a picture of an unusual kind had in the file it came from: pictureDataUrl)
  const e = /;\s*ext=([a-z0-9]{1,12})\s*(?=;|$)/i.exec(m[2])?.[1]?.toLowerCase();
  const ext = e ? { ext: e } : {};
  if (/;\s*base64\s*$/i.test(m[2])) {
    const bin = atob(m[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { mime, bytes, ...ext };
  }
  return { mime, bytes: new TextEncoder().encode(decodeURIComponent(m[3])), ...ext };
}

/**
 * A picture's data URL that also names the extension it had in the file it came from (a kind
 * Office's usual list lacks, such as HEIC or HD Photo), so it is saved back under that name. A packed
 * DIB (no file header, as Office files save a .dib) gets one, as a page shows no other, and a JPEG or PNG in a bitmap is
 * that picture (pictureInBitmap).
 */
export function pictureDataUrl(bytes: Uint8Array, mime: string, ext: string | undefined): string {
  const own = mime === 'image/bmp' ? pictureInBitmap(bytes) : null;
  if (own) return dataUrl(own.bytes, own.mime);
  const url = dataUrl(mime === 'image/bmp' && !(bytes[0] === 0x42 && bytes[1] === 0x4d) ? dibAsBmp(bytes) ?? bytes : bytes, mime);
  return ext && /^[a-z0-9]{1,12}$/i.test(ext) ? url.replace(';base64,', `;ext=${ext.toLowerCase()};base64,`) : url;
}

const BY_EXTENSION: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
  svg: 'image/svg+xml', emf: 'image/x-emf', tif: 'image/tiff', tiff: 'image/tiff',
};

/**
 * A WebP picture as PNG (Word and PowerPoint files can't hold WebP), drawn by the browser.
 * Null when it can't be read.
 */
export async function webpToPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  return bitmapToPng(bytes, 'image/webp');
}

/** A picture the browser can draw (WebP, GIF, BMP...) as PNG. Null when it can't be read. */
export async function bitmapToPng(bytes: Uint8Array, mime: string): Promise<Uint8Array | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
    // (a canvas element where there is no OffscreenCanvas)
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    (c.getContext('2d') as CanvasRenderingContext2D).drawImage(bmp, 0, 0);
    bmp.close();
    const blob = 'convertToBlob' in c ? await c.convertToBlob({ type: 'image/png' }) : await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * The part of a picture left by its cropping (fractions cut off each side), as PNG: for files
 * that can't crop a picture themselves, so what was cropped away isn't in them. Null when it can't be read.
 */
export async function cropToPng(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number },
  /** Turned and flipped as it is shown (a Document's Arrange > Rotate): the PNG is the turned picture's whole bounding box. */ turn?: { rot: number; flipH: boolean; flipV: boolean } | null,
  /** The size it is shown at (points): a picture shown stretched is turned as it is seen, not as its pixels are. */ shown?: { w: number; h: number }): Promise<Uint8Array | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
    // (inside the picture, at least one pixel a side: a near-total crop rounded past the edge gave an empty picture)
    const { x: sx, y: sy, w, h } = croppedPixels(bmp.width, bmp.height, crop);
    const rot = turn && Number.isFinite(turn.rot) ? turn.rot : 0, fh = !!turn?.flipH, fv = !!turn?.flipV;
    // (drawn at its own pixels, or stretched to the shape it is shown at when turned; kept to what a canvas can hold)
    const dh = (rot || fh || fv) && shown && shown.w > 0 && shown.h > 0 ? Math.min(16384, Math.max(1, Math.round((w * shown.h) / shown.w))) : h;
    // (a turned picture's box is larger than the picture: kept to what a canvas can hold, 16,384 a side and 16 million in all)
    const big = turnedPixels(w, dh, rot);
    const k = rot || fh || fv ? Math.min(1, 16384 / big.w, 16384 / big.h, Math.sqrt(16e6 / (big.w * big.h))) : 1;
    const dw = w * k, dhk = dh * k;
    const box = k < 1 ? turnedPixels(Math.max(1, Math.round(dw)), Math.max(1, Math.round(dhk)), rot) : big;
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(box.w, box.h) : Object.assign(document.createElement('canvas'), { width: box.w, height: box.h });
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    // (as the page draws it, turnAbout in doc-paint.ts: flipped about its middle, then turned clockwise)
    const { cs, sn } = turnTrig(rot);
    g.setTransform(cs * (fh ? -1 : 1), sn * (fh ? -1 : 1), -sn * (fv ? -1 : 1), cs * (fv ? -1 : 1), box.w / 2, box.h / 2);
    g.drawImage(bmp, sx, sy, w, h, -dw / 2, -dhk / 2, dw, dhk);
    bmp.close();
    const blob = 'convertToBlob' in c ? await c.convertToBlob({ type: 'image/png' }) : await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/** Whether bytes start as a BMP: "BM", then a header whose reserved fields (bytes 6 to 9) are zero. */
export function isBmp(b: Uint8Array): boolean {
  return b[0] === 0x42 && b[1] === 0x4d && !b[6] && !b[7] && !b[8] && !b[9];
}

/** Whether bytes are a molfile or SD file: its fourth line is the counts line, ending V2000 or V3000. */
export function looksLikeMolfile(b: Uint8Array): boolean {
  const lines = new TextDecoder('latin1').decode(b.subarray(0, 1024)).split(/\r\n|\r|\n/);
  return lines.length > 3 && /^\s*\d+\s+\d+.*V[23]000\s*$/.test(lines[3]);
}

/** A picture file's type, from its first bytes, or else from its name. Null when it isn't a picture. */
export function pictureMime(name: string, b: Uint8Array): string | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  // (the real header, GIF87a or GIF89a: a molfile's first line is a title that can start with GIF8)
  // (a molfile first: its title line can start with GIF8 or BM)
  const mol = (at(0, 0x47, 0x49, 0x46, 0x38) || at(0, 0x42, 0x4d)) && looksLikeMolfile(b);
  if (!mol && at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
  if (!mol && isBmp(b)) return 'image/bmp';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  // a Windows enhanced metafile: record type 1, then " EMF" 40 bytes in
  if (at(0, 1, 0, 0, 0) && at(40, 0x20, 0x45, 0x4d, 0x46)) return 'image/x-emf';
  const head = new TextDecoder().decode(b.subarray(0, 65536));
  // (<svg as its root: a web page or text with a drawing in it is no picture; a damaged .svg goes by its name)
  if (startsAsSvg(head)) return 'image/svg+xml';
  return BY_EXTENSION[name.toLowerCase().split('.').pop() ?? ''] ?? null;
}

/** A PNG one pixel across and two down, black, whose Exif orientation (6) shows it lying down: PNG, third edition, 11.3.4.5. */
const LYING = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAAAAAC86un7AAAAGmVYSWZNTQAqAAAACAABARIAAwAAAAEABgAAAAAAANZnS2kAAAAMSURBVHicY2BgYAAAAAQAAfYXOFUAAAAASUVORK5CYII=';

/** Sees whether this browser turns a PNG as its Exif orientation says (Chrome does), so what is saved looks as it does on the page. */
export async function askPngTurns(): Promise<void> {
  try {
    const img = new Image();
    img.src = LYING;
    await img.decode();
    pngTurns.on = img.naturalWidth > img.naturalHeight;
  } catch { /* as Chrome does */ }
}

/** The resolutions a picture's file is believed at, in dots per inch: from a coarse banner's to well above a film or drum scan's (6400, 9600, 12,000). */
const DPI_LEAST = 10, DPI_MOST = 30_000;
/**
 * A resolution a picture's file gives (a PNG's pHYs chunk, a JPEG's JFIF density), or null when it can't be one:
 * a density of 1 a meter, or billions, is a mistake of the program that wrote it, or the scale of what
 * is pictured (a microscope's), and would size the picture miles wide or too small to see.
 */
export function believableDpi(dpi: number): number | null {
  return dpi >= DPI_LEAST && dpi <= DPI_MOST ? dpi : null;
}

/**
 * The resolution a picture's file gives, in dots per inch across and down the picture as it is shown (a PNG's pHYs chunk in
 * pixels a meter, PNG 1.2 section 4.2.4.2; a JPEG's JFIF density in pixels an inch or a centimeter); null when it gives none, or
 * one no picture has. The file gives them for the pixels as stored: a picture shown turned a quarter has its rows across.
 */
export function shownDpi(b: Uint8Array, mime: string): { x: number; y: number } | null {
  return readOnce(b, `dpi ${mime}`, () => readDpi(b, mime));
}

/**
 * A picture to show on the screen with the proportions it is printed with: one whose resolution across and down differ, so its pixels aren't
 * square, is drawn again with square ones (no longer than 2000); any other, or one that can't be drawn, is given back as it is.
 */
export async function asPrinted(bytes: Uint8Array, mime: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const dpi = shownDpi(bytes, mime), px = dpi && Math.abs(dpi.x / dpi.y - 1) > 0.005 ? imageSize(bytes, mime) : null, as = { bytes, mime };
  if (!dpi || !px || !(px.w > 0 && px.h > 0)) return as;
  const least = Math.min(dpi.x, dpi.y), w = (px.w * least) / dpi.x, h = (px.h * least) / dpi.y, k = Math.min(1, 2000 / Math.max(w, h));
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }), { imageOrientation: 'from-image' }), canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => { canvas.toBlob(ok, 'image/png'); });
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' } : as;
  } catch { return as; }
}

/**
 * What a picture's header says, read once for each file: a document can show one picture in thousands of places, and finding
 * a PNG's chunks (or the size of an SVG past a long comment) goes through megabytes.
 */
function readOnce<T extends object>(b: Uint8Array, what: string, read: () => T | null): T | null {
  let got = HEADERS.get(b);
  if (!got) HEADERS.set(b, (got = new Map()));
  const key = `${what} ${pngTurns.on}`;
  let v = got.get(key) as T | null | undefined;
  if (v === undefined) got.set(key, (v = read()));
  return v && { ...v };
}
const HEADERS = new WeakMap<Uint8Array, Map<string, object | null>>();

function readDpi(b: Uint8Array, mime: string): { x: number; y: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let got: [number, number] | null = null;
  if (mime === 'image/png') {
    const c = pngChunk(b, 'pHYs');
    // (with a wrong checksum it is damaged, and left out as other programs leave it)
    if (c && c.end - c.at === 17 && b[c.at + 16] === 1 && c.end + 4 <= b.length && dv.getUint32(c.end) === crc32(b.subarray(c.at + 4, c.end))) got = [dv.getUint32(c.at + 8) * 0.0254, dv.getUint32(c.at + 12) * 0.0254];
  } else if (mime === 'image/jpeg' && b.length > 18 && b[2] === 0xff && b[3] === 0xe0 && String.fromCharCode(b[6], b[7], b[8], b[9]) === 'JFIF') {
    const k = b[13] === 1 ? 1 : b[13] === 2 ? 2.54 : 0;
    if (k) got = [dv.getUint16(14) * k, dv.getUint16(16) * k];
  }
  const [x, y] = (got ?? []).map(believableDpi);
  return !x || !y ? null : pictureTurn(b) >= 5 ? { x: y, y: x } : { x, y };
}

/** A picture's size in pixels as it is shown, from its header (a photo turned by its Exif orientation: its size upright). */
export function imageSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  return readOnce(b, `size ${mime}`, () => readSize(b, mime));
}

function readSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    const raster = shownPictureSize(b, mime);
    if (raster) return raster;
    if (mime === 'image/x-emf' && b.length > 40) {
      // its intended size (the frame, in hundredths of a millimetre), as pixels at 96 per inch
      const pt = emfSize(b);
      if (pt) return { w: Math.round(pt.w / 0.75), h: Math.round(pt.h / 0.75) };
      const w = dv.getInt32(16, true) - dv.getInt32(8, true), h = dv.getInt32(20, true) - dv.getInt32(12, true);
      if (w > 0 && h > 0) return { w, h };
    }
    if (mime === 'image/svg+xml') {
      // (the root of a file with a long comment or DOCTYPE before it is past the first 64 KB: read on only then)
      const size = svgSize(new TextDecoder().decode(b.subarray(0, 65536)));
      return size || b.length <= 65536 ? size : svgSize(new TextDecoder().decode(b.subarray(0, 8 * 1024 * 1024)));
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * The size in points a picture is placed at: `own`, the size it was copied at here, else 96 of its
 * pixels to the inch; made smaller to fit `room`, keeping its shape.
 */
export function placedSize(px: { w: number; h: number }, room: { w: number; h: number }, own?: { w: number; h: number }): { w: number; h: number } {
  const w = own?.w ?? px.w * 0.75, h = own?.h ?? px.h * 0.75;
  const k = Math.min(1, room.w / w, room.h / h);
  return { w: w * k, h: h * k };
}

/** CSS pixels in one of each unit an SVG's width and height may be given in (CSS Values and Units, 96 px to the inch). */
const PX_PER: Record<string, number> = { '': 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };

/**
 * An SVG's root start tag, or null when the text ends before it. What may stand before the root (XML
 * 1.0, section 2.8: the declaration, comments, processing instructions and the DOCTYPE) is stepped
 * over, so an `<svg` written in a comment there isn't taken for it.
 */
function svgRootTag(t: string): string | null {
  let at = 0;
  // bounded: each turn moves `at` past what it stepped over, up to the end of the text
  for (;;) {
    at = t.indexOf('<', at);
    if (at < 0) return null;
    let end: number;
    if (t.startsWith('<!--', at)) { end = t.indexOf('-->', at + 4); if (end < 0) return null; at = end + 3; }
    else if (t.startsWith('<?', at)) { end = t.indexOf('?>', at + 2); if (end < 0) return null; at = end + 2; }
    else if (t.startsWith('<!', at)) {
      // the DOCTYPE, with what its [ ] holds: quoted text and comments there may hold any character
      let deep = 0, i = at + 2;
      for (; i < t.length; i++) {
        const c = t[i];
        if (c === '"' || c === "'") { i = t.indexOf(c, i + 1); if (i < 0) return null; }
        else if (t.startsWith('<!--', i)) { i = t.indexOf('-->', i + 4); if (i < 0) return null; i += 2; }
        else if (c === '[') deep++;
        else if (c === ']') deep--;
        else if (c === '>' && deep <= 0) break;
      }
      if (i >= t.length) return null;
      at = i + 1;
    } else break;
  }
  // (from the first element on: a file whose root isn't svg has the first svg in it measured, as before)
  const rest = t.slice(at), start = rest.search(/<svg\b/i);
  if (start < 0) return null;
  // (an attribute's quoted text may hold a ">". Gone through once: a file of thousands of "<svg" with no ">" is not
  // looked through again from each of them)
  for (let i = start; i < rest.length; i++) {
    const c = rest[i];
    if (c === '>') return rest.slice(start, i + 1);
    if (c === '"' || c === "'") { i = rest.indexOf(c, i + 1); if (i < 0) return null; }
  }
  return null;
}

/**
 * An SVG's size in pixels, from its root's start tag: its width and height, in their units, as
 * browsers size it (SVG 2, the outermost svg element's width and height), with the viewBox giving
 * the shape where only one of them is given, and the size where neither is (or they are
 * percentages, which need a page to mean anything).
 */
export function svgSize(t: string): { w: number; h: number } | null {
  const tag = svgRootTag(t);
  if (!tag) return null;
  // (each attribute read once, and its value by itself: a damaged file can have a million spaces in it)
  const attrs = new Map<string, string>();
  for (const m of tag.matchAll(/\s([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const k = m[1].toLowerCase();
    if (!attrs.has(k)) attrs.set(k, (m[2] ?? m[3] ?? '').trim());
  }
  const length = (v: string | undefined): number | null => {
    const m = /^([\d.]+(?:e[-+]?\d+)?)\s*([a-z%]*)$/i.exec(v ?? '');
    if (!m) return null;
    const k = PX_PER[m[2].toLowerCase()];
    const px = Number(m[1]) * (k ?? NaN);
    return Number.isFinite(px) && px > 0 ? px : null;
  };
  const vb = /^[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(attrs.get('viewbox') ?? '');
  const vw = vb ? Number(vb[1]) : NaN, vh = vb ? Number(vb[2]) : NaN;
  const shape = vw > 0 && vh > 0 ? vh / vw : NaN;
  const w = length(attrs.get('width'));
  const h = length(attrs.get('height'));
  if (w && h) return { w, h };
  if (w && shape) return { w, h: w * shape };
  if (h && shape) return { w: h / shape, h };
  if (shape) return { w: vw, h: vh };
  return null;
}

/**
 * A picture's pixels read through the browser, at most 16 million of them (for a PDF, an EPS or an EMF);
 * null when it can't be read. `reduced`: it has more, so these are made from them. `part`: only what
 * a crop (fractions cut off each side) leaves, so a small part of a large photo keeps its own pixels
 * (`part` in what comes back).
 */
export async function imagePixels(src: string, part?: { l: number; t: number; r: number; b: number }): Promise<{ w: number; h: number; rgba: Uint8ClampedArray; reduced?: boolean; part?: boolean } | null> {
  const { mime } = fromDataUrl(src);
  if (mime === 'image/x-wmf' || mime === 'image/tiff') return null;
  let img: HTMLImageElement;
  try {
    // (a part is read after the whole picture was: from the image loaded then, not decoded again for each crop)
    const kept = part ? cache.get(src) : undefined;
    img = kept?.ready && !kept.failed ? kept.img : await loadImage(src);
  } catch {
    return null;
  }
  let w = img.naturalWidth || 300, h = img.naturalHeight || 150;
  // a drawing in SVG (or a Windows metafile, shown as SVG) has no pixels of its own: make plenty so it prints sharply
  const vector = mime === 'image/svg+xml' || mime === 'image/x-emf';
  if (vector) { const k = 3000 / Math.max(w, h); w *= k; h *= k; }
  // (a part only of a picture with pixels of its own, which the part is measured in: a vector one is read whole)
  const from = part && !vector ? croppedPixels(w, h, part) : null;
  if (from) ({ w, h } = from);
  const k = Math.min(1, Math.sqrt(16e6 / (w * h)));
  w = Math.max(1, Math.round(w * k));
  h = Math.max(1, Math.round(h * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (from) g.drawImage(img, from.x, from.y, from.w, from.h, 0, 0, w, h); else g.drawImage(img, 0, 0, w, h);
  const rgba = g.getImageData(0, 0, w, h).data;
  c.width = c.height = 0;   // (its memory freed now)
  return { w, h, rgba, ...(k < 1 ? { reduced: true } : {}), ...(from ? { part: true } : {}) };
}

/** The cosine and sine of a turn in degrees, exact at right angles (so a quarter turn's picture is not a pixel too big). */
export function turnTrig(rot: number): { cs: number; sn: number } {
  // (a turn that isn't a number, from a damaged file, is none)
  if (!Number.isFinite(rot)) rot = 0;
  const t = (rot * Math.PI) / 180;
  const quarter = Math.abs(rot % 90) < 1e-6 || Math.abs(rot % 90) > 90 - 1e-6;
  return quarter ? { cs: Math.round(Math.cos(t)), sn: Math.round(Math.sin(t)) } : { cs: Math.cos(t), sn: Math.sin(t) };
}

/** The size of a `w` × `h` box turned `rot` degrees: its whole bounding box, in the same units. */
export function turnedSize(w: number, h: number, rot: number): { w: number; h: number } {
  const { cs, sn } = turnTrig(rot);
  return { w: Math.abs(w * cs) + Math.abs(h * sn), h: Math.abs(w * sn) + Math.abs(h * cs) };
}

/** The size in pixels of a `w` × `h` pixel picture turned `rot` degrees: its whole bounding box (copyImage). */
export function turnedPixels(w: number, h: number, rot: number): { w: number; h: number } {
  const { cs, sn } = turnTrig(rot);
  return { w: Math.max(1, Math.ceil(Math.abs(w * cs) + Math.abs(h * sn) - 1e-6)), h: Math.max(1, Math.ceil(Math.abs(w * sn) + Math.abs(h * cs) - 1e-6)) };
}

/** The part of a W × H picture a crop (fractions cut off each side) leaves, in whole pixels (at least one). */
export function croppedPixels(W: number, H: number, crop?: { l: number; t: number; r: number; b: number }): { x: number; y: number; w: number; h: number } {
  const f = (v: number | undefined) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v!)) : 0);
  if (!crop) return { x: 0, y: 0, w: W, h: H };
  const x = Math.min(W - 1, Math.round(f(crop.l) * W)), y = Math.min(H - 1, Math.round(f(crop.t) * H));
  const x2 = Math.max(x + 1, Math.round((1 - f(crop.r)) * W)), y2 = Math.max(y + 1, Math.round((1 - f(crop.b)) * H));
  return { x, y, w: Math.min(W, x2) - x, h: Math.min(H, y2) - y };
}

/** Whether a PNG's file ends before its last chunk, IEND, does (PNG 1.2, 3.2 and 4.1.4), as one half copied does; false for any other file. */
export function pngCutShort(b: Uint8Array): boolean {
  if (b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return false;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 8;
  while (at + 12 <= b.length) {   // bounded: each round goes on by a chunk, 12 bytes or more
    const end = at + 12 + dv.getUint32(at);
    if (end > b.length) return true;
    if (dv.getUint32(at + 4) === 0x49454e44) return false;
    at = end;
  }
  return true;
}
