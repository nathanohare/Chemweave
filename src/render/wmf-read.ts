// Windows Metafiles (WMF), as ChemDraw keeps pictures pasted into it. Windows writes the picture's
// enhanced metafile inside the WMF too, cut into comment records, so the picture can be read from
// there at full quality ([MS-WMF] META_ESCAPE_ENHANCED_METAFILE). One without those comments that
// only copies bitmaps to one place on the page is read as the bitmap they make (dibInWmf); any other isn't read here (null).

import { decodeDib, dibPixels } from './emf-read';
import { combineAt, noBrush, rasterOp, shownPixels, type Ground } from './raster-op';

const META_ESCAPE = 0x0626;
const MFCOMMENT = 0x000f;
/** "WMFC" */
const COMMENT_ID = 0x43464d57;
/** A placeable header's key, in front of some files. */
const PLACEABLE = 0x9ac6cdd7;

/** The enhanced metafile held in a WMF's comments, or null when it holds none (or the file is damaged: never throws). */
export function emfInWmf(wmf: Uint8Array): Uint8Array | null {
  try { return emfIn(wmf); } catch { return null; }
}

function emfIn(wmf: Uint8Array): Uint8Array | null {
  const v = new DataView(wmf.buffer, wmf.byteOffset, wmf.byteLength);
  if (wmf.length < 18) return null;
  let at = v.getUint32(0, true) === PLACEABLE ? 22 : 0;
  if (at + 18 > wmf.length) return null;
  at += v.getUint16(at + 2, true) * 2;
  let out: Uint8Array | null = null, filled = 0;
  while (at + 6 <= wmf.length) {
    const size = v.getUint32(at, true) * 2;
    if (size < 6 || at + size > wmf.length) break;
    if (v.getUint16(at + 4, true) === META_ESCAPE && size >= 44 && v.getUint16(at + 6, true) === MFCOMMENT && v.getUint32(at + 10, true) === COMMENT_ID) {
      const piece = v.getUint32(at + 32, true), total = v.getUint32(at + 40, true);
      // (a piece runs past its own record, or an EMF bigger than the WMF holding it: damaged)
      if (44 + piece > size || total === 0 || total > wmf.length) return null;
      out ??= new Uint8Array(total);
      if (filled + piece > out.length) return null;
      out.set(wmf.subarray(at + 44, at + 44 + piece), filled);
      filled += piece;
    }
    at += size;
  }
  return out && filled === out.length ? out : null;
}

/** Records that draw nothing: the map mode, window and viewport, background, stretch mode, and saving, restoring and comments ([MS-WMF] 2.1.1.1 RecordType). */
const SETUP = new Set([0x0103, 0x020b, 0x020c, 0x020d, 0x020e, 0x0102, 0x0201, 0x0209, 0x0104, 0x0106, 0x0107, 0x001e, 0x0127, META_ESCAPE]);
const SRCCOPY = 0x00cc0020;
/** Those that say where on the page a place is: the map mode, and the window's and the viewport's corner and size. */
const MAPPING = new Set([0x0103, 0x020b, 0x020c, 0x020d, 0x020e]);
const SAVE_DC = 0x001e, RESTORE_DC = 0x0127;

/**
 * The packed DIB of a WMF that holds a picture: a bitmap copied whole to the page (META_STRETCHDIB, [MS-WMF] 2.3.1.6, or
 * META_DIBSTRETCHBLT, 2.3.1.3) and nothing else drawn, or several of one size put on one place, or one put there with
 * another raster operation, worked out on the white page. Null for any other, so no drawing is shown with a part missing, and for one of more than `most` pixels in all
 * (or MOST_MERGED, for one worked out from several). `spend` is told the pixels about to be read, whether or not they come to a picture,
 * and `tooLarge` of a picture refused for its size.
 */
export function dibInWmf(wmf: Uint8Array, most = 50e6, spend?: (pixels: number) => void, tooLarge?: () => void): Uint8Array | null {
  const v = new DataView(wmf.buffer, wmf.byteOffset, wmf.byteLength);
  if (wmf.length < 18) return null;
  let at = v.getUint32(0, true) === PLACEABLE ? 22 : 0;
  if (at + 18 > wmf.length || v.getUint16(at + 2, true) !== 9) return null;
  at += 18;
  const drawn: Drawn[] = [], refused = () => { tooLarge?.(); return null; };
  const made = () => {
    if (drawn.length !== 1 || drawn[0].op !== SRCCOPY >>> 16) return together(drawn, Math.min(most, MOST_MERGED), spend, refused);
    const { w, h, dib } = drawn[0];
    if (w * h > most) return refused();
    // (what the one picture takes counts against the budget too, as the pixels of merged ones do)
    spend?.(w * h);
    return dib;
  };
  // (the mapping as it is now, and each one saved: the same numbers under another mapping are another place)
  let mapping: Record<number, string> = {};
  const saved: Record<number, string>[] = [];
  // bounded: every record is at least 6 bytes (checked), and the loop ends at the file's end
  while (at + 6 <= wmf.length) {
    const size = v.getUint32(at, true) * 2, fn = v.getUint16(at + 4, true);
    if (size < 6 || at + size > wmf.length) return null;
    if (fn === 0) return made();
    if (fn === 0x0f43 || fn === 0x0b41) {
      // (the size and place copied from, and the size drawn at, come after the raster operation and META_STRETCHDIB's color usage)
      const from = at + (fn === 0x0f43 ? 12 : 10), data = from + 16;
      // (asked before anything in the record is read: a record cut short (a 6-byte one at the end
      // of the file) holds none of these, and reading past it would throw)
      if (data + 16 > at + size) return null;
      const op = v.getUint8(at + 8);
      // (one that takes the brush, or leaves the page as it is, isn't a picture's)
      if (!noBrush(op) || op === 0xaa || (fn === 0x0f43 && v.getUint16(at + 10, true) !== 0)) return null;
      const core = v.getUint32(data, true) === 12;
      const w = core ? v.getUint16(data + 4, true) : v.getInt32(data + 4, true), h = core ? v.getUint16(data + 6, true) : Math.abs(v.getInt32(data + 8, true));
      // (a size below one is no bitmap's, and would give pixels back to the budget)
      if (w <= 0 || h <= 0) return null;
      // (all of it, and neither mirrored nor upside down)
      if (v.getInt16(from, true) !== h || v.getInt16(from + 2, true) !== w || v.getUint32(from + 4, true) !== 0 || v.getInt16(from + 8, true) <= 0 || v.getInt16(from + 10, true) <= 0) return null;
      drawn.push({ op, w, h, dib: wmf.subarray(data, at + size), place: JSON.stringify([[8, 10, 12, 14].map((k) => v.getInt16(from + k, true)), mapping]) });
    } else if (!SETUP.has(fn)) return null;
    // (a window or viewport measured the other way turns the picture over)
    else if ((fn === 0x020c || fn === 0x020e) && size >= 10 && (v.getInt16(at + 6, true) < 0 || v.getInt16(at + 8, true) < 0)) return null;
    else if (MAPPING.has(fn)) mapping = { ...mapping, [fn]: wmf.subarray(at + 6, Math.min(at + size, at + 10)).join() };
    else if (fn === SAVE_DC) saved.push(mapping);
    else if (fn === RESTORE_DC && size >= 8) {
      // (counted back from the last one saved, or from the first; [MS-WMF] 2.3.5.10)
      const n = v.getInt16(at + 6, true), to = n < 0 ? saved.length + n : n - 1;
      if (to >= 0 && to < saved.length) { mapping = saved[to]; saved.length = to; }
    }
    at += size;
  }
  // (a file without its last record)
  return made();
}

/** The most pixels read in all for a picture worked out from several bitmaps: a mask and a picture of a whole page at 300 dots an inch. Each is worked out one by one while the window waits, so twice as many would hold it for seconds. */
const MOST_MERGED = 20e6;

/** A bitmap a record draws: its raster operation, its size, and where it goes. */
interface Drawn { op: number; w: number; h: number; dib: Uint8Array; place: string }

/** Bitmaps of one size drawn on one place of the white page, one after another, as one packed DIB (24 bits a pixel); null when they aren't, or one can't be read. */
function together(drawn: readonly Drawn[], most: number, spend: ((pixels: number) => void) | undefined, refused: () => null): Uint8Array | null {
  // (all their sizes and places before any is read, which takes a while for a large one)
  if (drawn.some((d) => d.w !== drawn[0].w || d.h !== drawn[0].h || d.place !== drawn[0].place)) return null;
  if (drawn.length && drawn.length * drawn[0].w * drawn[0].h > most) return refused();
  let on: Ground | null = null, w = 0, h = 0, pixels = 0;
  for (const { op, dib } of drawn) {
    const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength), head = v.getUint32(0, true), core = head === 12;
    if (!core && (head < 40 || dib.length < 40)) return null;
    // (the header, its masks and its colors, then the pixels)
    const bpp = v.getUint16(core ? 10 : 14, true), used = core ? 0 : v.getUint32(32, true);
    const at = head + (head === 40 && v.getUint32(16, true) === 3 ? 12 : 0) + (core ? 3 : 4) * (used || (bpp <= 8 ? 1 << bpp : 0));
    if (at > dib.length) return null;
    const bmi = dib.subarray(0, at), bits = dib.subarray(at), n = dibPixels(bmi, bits);
    if (n === null) return null;
    if ((pixels += n) > most) return refused();
    spend?.(n);
    const got = decodeDib(bmi, bits);
    if (got?.kind !== 'rgba') return null;
    if (!on) { ({ w, h } = got); on = { rgba: new Uint8Array(w * h * 4), blank: true }; }
    if (got.w !== w || got.h !== h) return null;
    const r = rasterOp(op, null);
    for (let i = 0; i < got.rgba.length; i += 4) combineAt(on, i, r, got.rgba);
  }
  if (!on) return null;
  const rgba = shownPixels(on), row = (w * 3 + 3) & ~3, out = new Uint8Array(40 + row * h), dv = new DataView(out.buffer);
  dv.setUint32(0, 40, true); dv.setInt32(4, w, true); dv.setInt32(8, h, true); dv.setUint16(12, 1, true); dv.setUint16(14, 24, true); dv.setUint32(20, row * h, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = 40 + (h - 1 - y) * row + x * 3, white = !rgba[i + 3];
    for (let k = 0; k < 3; k++) out[o + k] = white ? 255 : rgba[i + 2 - k];
  }
  return out;
}

/**
 * A BMP file of a packed device-independent bitmap (a BITMAPINFO, its colors and its pixels, as RTF's
 * \dibitmap holds it): the file header ([MS-WMF] 2.2.2.9 DeviceIndependentBitmap; the BMP file's
 * BITMAPFILEHEADER, "BM", its size and where its pixels start) put before it. A DIB whose pixels are a
 * JPEG or PNG file (BI_JPEG, 4, or BI_PNG, 5: [MS-WMF] 2.1.1.7 Compression) is that file. Null when its
 * header isn't one of a DIB's sizes, it gives 0 bits a pixel with other pixels, or its colors run past its end.
 */
export function bmpOfDib(dib: Uint8Array): { bytes: Uint8Array; type: string } | null {
  if (dib.length < 12) return null;
  const u32 = (at: number) => (dib[at] | (dib[at + 1] << 8) | (dib[at + 2] << 16) | (dib[at + 3] << 24)) >>> 0;
  const u16 = (at: number) => dib[at] | (dib[at + 1] << 8);
  const head = u32(0);
  let colors: number;
  if (head === 12) {
    // BITMAPCOREHEADER: three bytes a color, as many as the bits a pixel allow up to 8
    const bits = u16(10);
    if (bits === 0) return null;
    colors = bits <= 8 ? 3 * (1 << bits) : 0;
  } else if (head === 40 || head === 52 || head === 56 || head === 64 || head === 108 || head === 124) {
    if (dib.length < 40) return null;
    const bits = u16(14), compression = u32(16), used = u32(32);
    // (the JPEG or PNG file after the header, when it is one; an OS/2 header's 4 is another thing, RLE24)
    if ((compression === 4 || compression === 5) && head !== 64) {
      const img = dib.subarray(head);
      const jpeg = img[0] === 0xff && img[1] === 0xd8, png = img[0] === 0x89 && img[1] === 0x50 && img[2] === 0x4e && img[3] === 0x47;
      return compression === 4 && jpeg ? { bytes: img, type: 'image/jpeg' } : compression === 5 && png ? { bytes: img, type: 'image/png' } : null;
    }
    // (0 bits a pixel is only for a JPEG or PNG's)
    if (bits === 0) return null;
    // (BI_BITFIELDS and BI_ALPHABITFIELDS after the 40-byte header: three or four masks)
    const masks = head === 40 ? (compression === 3 ? 12 : compression === 6 ? 16 : 0) : 0;
    colors = masks + 4 * (used || (bits <= 8 ? 1 << bits : 0));
  } else return null;
  const offset = 14 + head + colors;
  if (offset - 14 > dib.length) return null;
  const out = new Uint8Array(14 + dib.length);
  const size = out.length;
  out.set([0x42, 0x4d, size & 255, (size >>> 8) & 255, (size >>> 16) & 255, (size >>> 24) & 255, 0, 0, 0, 0, offset & 255, (offset >>> 8) & 255, (offset >>> 16) & 255, (offset >>> 24) & 255]);
  out.set(dib, 14);
  return { bytes: out, type: 'image/bmp' };
}
