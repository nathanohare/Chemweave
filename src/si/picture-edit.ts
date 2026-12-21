// Picture Format ▸ Crop and Rotate on an SI project's figure. The figure keeps its picture file
// as it is, and its entry says how the picture is shown, under a key of Chemweave's own:
//
//   "chemweave_picture": {"original": "images/photo.jpg" (the picture the edit is for),
//                          "rotate": 0-3 (quarter turns to the right),
//                          "flip": true (flipped left to right before turning),
//                          "crop": {"l", "t", "r", "b"} (fractions cut off each side of the turned picture)}
//
// The SI page and the compiled SI draw the picture cropped and turned from that record, so no
// second file is written; Reset Picture takes the record away. The record holds only while the
// figure shows that picture: a figure given another picture starts from scratch.
//
// Older projects saved the edited picture as a file of its own beside the original
// ("<name> (edited).png") and pointed the figure at it, with the copy named in the record
// ("copy"). Such a figure still shows its copy as it is (it is already cropped and turned); its
// next Crop, Rotate or Reset Picture points it back at the original and takes the copy away. A
// picture drawn as SVG stays SVG (its drawing turned in a group, the crop as its view box); a
// photo is drawn at the original's resolution, so it prints the same size.

export const EDIT_KEY = 'chemweave_picture';

export type Quarter = 0 | 1 | 2 | 3;
/** The fractions of the turned picture cut off each side. */
export interface Crop { l: number; t: number; r: number; b: number }
export interface PictureEdit {
  original: string; rotate: Quarter; flip: boolean; crop: Crop;
  /** An older project's edited copy of the picture (see above): only read, never written now. */
  copy?: string;
}
export type Turn = 'right' | 'left' | 'flipH' | 'flipV';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const frac = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(0.99, Math.max(0, n)) : 0; };

export const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 };

/** A crop that leaves something: each side's cut no less than 0, and at least 1% of each direction left. */
export function cleanCrop(c: Crop): Crop {
  let { l, t, r, b } = { l: frac(c.l), t: frac(c.t), r: frac(c.r), b: frac(c.b) };
  if (l + r > 0.99) { const k = 0.99 / (l + r); l *= k; r *= k; }
  if (t + b > 0.99) { const k = 0.99 / (t + b); t *= k; b *= k; }
  const round = (x: number): number => Math.round(x * 1e5) / 1e5;
  return { l: round(l), t: round(t), r: round(r), b: round(b) };
}

/**
 * How a figure's picture was edited (null: it wasn't, or the record can't be read). The record
 * holds only while the figure shows its original (or an older project's edited copy): a picture
 * changed elsewhere, or by hand, leaves it behind, and the new picture is edited from scratch.
 */
export function pictureEditOf(entry: unknown): PictureEdit | null {
  const e = isObj(entry) ? entry[EDIT_KEY] : null;
  if (!isObj(e) || typeof e.original !== 'string' || !e.original) return null;
  const copy = typeof e.copy === 'string' && e.copy && e.copy !== e.original ? e.copy : undefined;
  const file = isObj(entry) && typeof entry.file === 'string' ? entry.file : '';
  if (file !== e.original && file !== copy) return null;
  // (an older project after Reset Picture: the original shown, nothing applied, whatever the record says)
  if (copy && file === e.original) return { original: e.original, rotate: 0, flip: false, crop: { ...NO_CROP }, copy };
  const q = Math.round(Number(e.rotate) || 0);
  const c = isObj(e.crop) ? e.crop : {};
  return { original: e.original, rotate: (((q % 4) + 4) % 4) as Quarter, flip: e.flip === true, crop: cleanCrop({ l: frac(c.l), t: frac(c.t), r: frac(c.r), b: frac(c.b) }), ...(copy ? { copy } : {}) };
}

/** The figure shows an older project's edited copy (already cropped and turned), not its original. */
export function showsCopy(entry: unknown): boolean {
  const e = pictureEditOf(entry);
  return !!e?.copy && isObj(entry) && entry.file === e.copy;
}

/**
 * The crop and turn to draw a figure's picture with: null when it is shown as its file is (not
 * edited, or an older project's copy that is edited already).
 */
export function shownEdit(entry: unknown): PictureEdit | null {
  const e = pictureEditOf(entry);
  if (!e || isPlain(e) || showsCopy(entry)) return null;
  const { copy: _copy, ...rest } = e;
  return rest;
}

/** The record kept in the figure's entry (only what differs from the original; never a copy). */
export function editRecord(e: PictureEdit): Json {
  const c = cleanCrop(e.crop);
  return { original: e.original, ...(e.rotate ? { rotate: e.rotate } : {}), ...(e.flip ? { flip: true } : {}), ...(c.l || c.t || c.r || c.b ? { crop: c } : {}) };
}

/** Nothing changed from the original. */
export const isPlain = (e: PictureEdit): boolean => !e.rotate && !e.flip && !e.crop.l && !e.crop.t && !e.crop.r && !e.crop.b;

/**
 * Rotate Right or Left 90°, or Flip Horizontal or Vertical, of the picture as it shows: the crop
 * turns with it, so the same part stays.
 */
export function turned(e: PictureEdit, how: Turn): PictureEdit {
  const { l, t, r, b } = e.crop;
  const q = e.rotate;
  if (how === 'right') return { ...e, rotate: ((q + 1) % 4) as Quarter, crop: { l: b, t: l, r: t, b: r } };
  if (how === 'left') return { ...e, rotate: ((q + 3) % 4) as Quarter, crop: { l: t, t: r, r: b, b: l } };
  // (a flip of what shows: the original flipped and turned the other way)
  if (how === 'flipH') return { ...e, rotate: ((4 - q) % 4) as Quarter, flip: !e.flip, crop: { l: r, t, r: l, b } };
  return { ...e, rotate: ((6 - q) % 4) as Quarter, flip: !e.flip, crop: { l, t: b, r, b: t } };
}

/**
 * The turned picture: where a point (x, y) of a picture w × h goes (x' = a·x + c·y + e,
 * y' = b·x + d·y + f, as SVG's and a canvas's matrix), and the size it then has.
 */
export function orientation(w: number, h: number, rotate: Quarter, flip: boolean): { m: [number, number, number, number, number, number]; w: number; h: number } {
  const map = (x: number, y: number): [number, number] => {
    let px = flip ? w - x : x, py = y, cw = w, ch = h;
    for (let i = 0; i < rotate; i++) { [px, py] = [ch - py, px]; [cw, ch] = [ch, cw]; }
    return [px, py];
  };
  const [e, f] = map(0, 0);
  const [x1, y1] = map(1, 0);
  const [x2, y2] = map(0, 1);
  const m: [number, number, number, number, number, number] = [x1 - e, y1 - f, x2 - e, y2 - f, e, f].map((v) => (Object.is(v, -0) ? 0 : v)) as [number, number, number, number, number, number];
  return { m, w: rotate % 2 ? h : w, h: rotate % 2 ? w : h };
}

/** The part of a picture w × h a crop keeps. */
export function cropRect(w: number, h: number, c: Crop): { x: number; y: number; w: number; h: number } {
  return { x: c.l * w, y: c.t * h, w: Math.max(1e-6, (1 - c.l - c.r) * w), h: Math.max(1e-6, (1 - c.t - c.b) * h) };
}

const num = (s: string): number => Number.parseFloat(s);
/** CSS's pixels in an SVG length (its user units when it has no view box); NaN for a percentage. */
const PX: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };
function px(v: string): number {
  const m = /^\s*([-+]?[\d.]+(?:[eE][-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(v);
  const k = m ? PX[m[2].toLowerCase()] : undefined;
  return m && k ? Number(m[1]) * k : NaN;
}
const fmt = (n: number): string => String(Math.round(n * 1e6) / 1e6);

/**
 * The text with its comments, CDATA sections, processing instructions and DOCTYPE written over with
 * spaces (each the same length), so a tag found in it is a tag; null when one of them is left unclosed.
 * A scan by hand, each character looked at a bounded number of times: a regular expression for these
 * went over the rest of the text from every unclosed one, so a crafted picture froze the app.
 */
function blanked(text: string): string | null {
  const out: string[] = [];
  let from = 0, at = 0;
  const blank = (a: number, b: number) => { out.push(text.slice(from, a), ' '.repeat(b - a)); from = at = b; };
  for (let lt = text.indexOf('<', at); lt >= 0; lt = text.indexOf('<', at)) {
    let e: number;
    if (text.startsWith('<?', lt)) { e = text.indexOf('?>', lt + 2); if (e < 0) return null; blank(lt, e + 2); continue; }
    if (text.startsWith('<!--', lt)) { e = text.indexOf('-->', lt + 4); if (e < 0) return null; blank(lt, e + 3); continue; }
    if (text.startsWith('<![CDATA[', lt)) { e = text.indexOf(']]>', lt + 9); if (e < 0) return null; blank(lt, e + 3); continue; }
    if (/^<!doctype/i.test(text.slice(lt, lt + 9))) {
      // (to its ">", an internal subset in [ ] stepped over whole)
      let i = lt + 9;
      for (; i < text.length && text[i] !== '>'; i++) if (text[i] === '[') { i = text.indexOf(']', i + 1); if (i < 0) return null; }
      if (i >= text.length) return null;
      blank(lt, i + 1);
      continue;
    }
    at = lt + 1;
  }
  out.push(text.slice(from));
  return out.join('');
}

/** Where a tag that starts before `i` ends (its ">"), quoted values stepped over whole; -1 when it doesn't. */
function tagEnd(text: string, i: number): number {
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === '>') return i;
    if (c === '"' || c === "'") { i = text.indexOf(c, i + 1); if (i < 0) return -1; }
  }
  return -1;
}

/** An SVG's root tag (its place in the text) and its size in pixels as drawn; null when it has none. */
function svgRoot(text: string): { at: number; tag: string; close: number; attr: (n: string) => string | null; box: { w: number; h: number }; sized: boolean; hasVb: boolean } | null {
  // (the root tag: past the prolog, comments, a DOCTYPE and CDATA; a ">" inside a quoted value is part of it)
  const blank = blanked(text);
  if (blank === null) return null;
  const start = blank.search(/<svg\b/i);
  const end = start < 0 ? -1 : tagEnd(blank, start + 4);
  const close = blank.lastIndexOf('</svg>');
  if (start < 0 || end < 0 || close < start || blank[end - 1] === '/') return null;
  const open = { index: start };
  const tag = text.slice(start, end + 1);
  // (the root's attributes read once; a name is matched as written, case aside)
  const attrs = new Map<string, string>();
  for (const m of tag.matchAll(/\s([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const k = m[1].toLowerCase();
    if (!attrs.has(k)) attrs.set(k, m[2] ?? m[3] ?? '');
  }
  const attr = (name: string): string | null => attrs.get(name.toLowerCase()) ?? null;
  const vb = (attr('viewBox') ?? '').trim().split(/[\s,]+/).map(num);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  const wAttr = attr('width'), hAttr = attr('height');
  // (the picture's size in pixels, as it is drawn: its width and height, else its view box's)
  const sized = !!wAttr && !!hAttr && px(wAttr) > 0 && px(hAttr) > 0;
  const box = sized ? { w: px(wAttr!), h: px(hAttr!) } : hasVb ? { w: vb[2], h: vb[3] } : null;
  return box ? { at: open.index, tag, close, attr, box, sized, hasVb } : null;
}

/** An SVG picture's size in pixels as drawn (null when it can't be read). */
export const svgSize = (text: string): { w: number; h: number } | null => svgRoot(text)?.box ?? null;

/** How wide the part shown is, over the original's width (the original w × h): a figure's printed width follows it. */
export function shownWidth(w: number, h: number, e: PictureEdit): number {
  const o = orientation(w, h, e.rotate, e.flip);
  return cropRect(o.w, o.h, cleanCrop(e.crop)).w / w;
}

/** An SVG file's text, read in the encoding it says it is in, its declaration saying UTF-8 (as it is written back). */
export function svgText(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const declared = /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1];
  // (by its byte order mark: TextDecoder's 'utf-16' is little-endian whatever the mark says)
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : '';
  let text: string;
  try { text = new TextDecoder(utf16 || declared || 'utf-8').decode(bytes); } catch { text = new TextDecoder().decode(bytes); }
  return text.replace(/^(\uFEFF?<\?xml[^>]*encoding\s*=\s*)(["'])[^"']*\2/i, '$1$2UTF-8$2');
}

/**
 * An SVG picture turned and cropped: its drawing in a group that turns it, the crop as the view
 * box, the printed size following. Null when it isn't an SVG whose size can be read.
 */
export function editSvg(text: string, e: PictureEdit): string | null {
  const r = svgRoot(text);
  if (!r) return null;
  const { tag, attr, box, sized, hasVb, close } = r;
  const open = { index: r.at };
  const vbAttr = attr('viewBox');
  const wAttr = attr('width'), hAttr = attr('height');
  const o = orientation(box.w, box.h, e.rotate, e.flip);
  const cut = cropRect(o.w, o.h, cleanCrop(e.crop));
  // (the printed size: the original's, rotated, times the part kept; in each side's own unit)
  const size = (v: string | null, along: number, kept: number): string | null => {
    if (!v || !sized) return null;
    return fmt((num(v) * kept) / along) + v.replace(/^\s*[-+]?[\d.]+(?:[eE][-+]?\d+)?\s*/, '');
  };
  const [sw, sh] = e.rotate % 2 ? [hAttr, wAttr] : [wAttr, hAttr];
  const nw = size(sw, o.w, cut.w), nh = size(sh, o.h, cut.h);
  // (the root keeps everything but its size; the original drawing, with its own view box and
  // preserveAspectRatio, goes in an <svg> of the original's size inside the rotated group, so
  // percentages and stretching inside it work as before)
  const pAR = attr('preserveAspectRatio');
  let root = tag.replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*(["']).*?\2/gi, '');
  root = root.replace(/\s*\/?>$/, '') + `${nw ? ` width="${nw}"` : ''}${nh ? ` height="${nh}"` : ''} viewBox="${fmt(cut.x)} ${fmt(cut.y)} ${fmt(cut.w)} ${fmt(cut.h)}">`;
  const inner = `<svg x="0" y="0" width="${fmt(box.w)}" height="${fmt(box.h)}"${hasVb ? ` viewBox="${vbAttr}"` : ''}${pAR ? ` preserveAspectRatio="${pAR}"` : ''} overflow="visible">`;
  const g = `<g transform="matrix(${o.m.map(fmt).join(' ')})">`;
  return text.slice(0, open.index) + root + g + inner + text.slice(open.index + tag.length, close) + '</svg></g>' + text.slice(close);
}
