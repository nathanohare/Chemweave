// A bitmap's size in pixels, read from its file's header (no decoding). Kept free of imports so
// the metafile readers can use it too (images.ts reads metafiles, so it can't be imported there).

/**
 * A packed DIB (a bitmap with its BITMAPINFOHEADER and no BITMAPFILEHEADER, as Windows holds one on
 * the clipboard and Office files save a .dib) as a BMP file: the 14-byte file header put in front, so a page
 * can show it (MS-WMF 2.2.2.3, 2.1.1.2 BitCount; the pixels start after the header, its color table and any masks).
 * Null for bytes that are not one.
 */
export function dibAsBmp(b: Uint8Array): Uint8Array | null {
  if (b.length < 16) return null;
  // (an OS/2 bitmap array, the same picture at several sizes: "BA" and 14 bytes, then the first as a BMP file of its own, but
  // for where its pixels start, which is counted from the start of the array. Browsers show none, so the first is taken out)
  if (b[0] === 0x42 && b[1] === 0x41) {
    if (b.length < 14 + 26 || b[14] !== 0x42 || b[15] !== 0x4d) return null;
    const first = b.slice(14), v = new DataView(first.buffer), at = v.getUint32(10, true);
    if (at >= 14 + 26) v.setUint32(10, at - 14, true);
    return first;
  }
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const size = dv.getUint32(0, true);
  // (the header's size says which kind it is: the 12 byte core header, or the info headers of 40 to 124 bytes)
  if (![12, 40, 52, 56, 64, 108, 124].includes(size) || size > b.length) return null;
  let colors = 0, bits: number, masks = 0;
  if (size === 12) {
    bits = dv.getUint16(10, true);
    colors = bits <= 8 ? 1 << bits : 0;
  } else {
    bits = dv.getUint16(14, true);
    const used = dv.getUint32(32, true), compression = dv.getUint32(16, true);
    colors = used || (bits <= 8 ? 1 << bits : 0);
    // (bit fields: three masks after a 40 byte header; larger headers hold them)
    if (size === 40 && compression === 3) masks = 12;
    else if (size === 40 && compression === 6) masks = 16;
  }
  const w = size === 12 ? dv.getUint16(4, true) : dv.getInt32(4, true);
  if (!(w > 0) || ![1, 4, 8, 16, 24, 32].includes(bits) || colors > 256) return null;
  const offset = 14 + size + masks + colors * (size === 12 ? 3 : 4);
  if (offset > b.length + 14) return null;
  const out = new Uint8Array(14 + b.length);
  out[0] = 0x42; out[1] = 0x4d;
  new DataView(out.buffer).setUint32(2, out.length, true);
  new DataView(out.buffer).setUint32(10, offset, true);
  out.set(b, 14);
  return out;
}

/**
 * The JPEG or PNG that a Windows bitmap holds in place of pixels (its header's compression is BI_JPEG or BI_PNG,
 * MS-WMF 2.1.1.7, with or without a file header in front), which no browser shows as a bitmap; null for any other.
 */
export function pictureInBitmap(b: Uint8Array): { bytes: Uint8Array; mime: string } | null {
  const from = b[0] === 0x42 && b[1] === 0x4d ? 14 : 0;
  if (b.length < from + 40) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), size = dv.getUint32(from, true);
  if (![40, 52, 56, 108, 124].includes(size) || ![4, 5].includes(dv.getUint32(from + 16, true))) return null;
  // (right after the header, or where the file header says its pixels start)
  for (const at of from ? [from + size, dv.getUint32(10, true)] : [size]) {
    if (b[at] === 0xff && b[at + 1] === 0xd8) return { bytes: b.slice(at), mime: 'image/jpeg' };
    if ([0x89, 0x50, 0x4e, 0x47].every((x, k) => b[at + k] === x)) return { bytes: b.slice(at), mime: 'image/png' };
  }
  return null;
}

/** A PNG, GIF, BMP, JPEG or WebP picture's size in pixels from its header; null when it can't be read. */
export function rasterSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  // (a packed DIB, which Office files hold as a .dib, has no file header: read as the BMP file it is the body of)
  if (mime === 'image/x-png') mime = 'image/png';   // (an older name for the same)
  const own = mime === 'image/bmp' ? pictureInBitmap(b) : null;
  if (own) ({ bytes: b, mime } = own);
  else if (mime === 'image/bmp' && !(b[0] === 0x42 && b[1] === 0x4d)) b = dibAsBmp(b) ?? b;
  const got = headerSize(b, mime);
  // (a size of nothing, from a damaged or unusual header, is no size)
  return got && got.w > 0 && got.h > 0 ? got : null;
}

function headerSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    // (each only with its signature: a TIFF or other file named .png is no PNG; PNG, section 5.2)
    if (mime === 'image/png' && b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: dv.getUint32(16), h: dv.getUint32(20) };
    // (GIF87a or GIF89a, GIF89a section 17; a Windows bitmap's file header starts "BM", Microsoft
    // BITMAPFILEHEADER; a JPEG with its start-of-image marker FF D8, ITU T.81 B.1.1.2; a WebP with
    // "RIFF" and "WEBP", RFC 9649)
    const sig = (at: number, s: string) => b.length >= at + s.length && [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
    if (mime === 'image/gif' && b.length > 10 && sig(0, 'GIF8')) return { w: dv.getUint16(6, true), h: dv.getUint16(8, true) };
    // (an OS/2 BMP's BITMAPCOREHEADER, 12 bytes, holds its size as two 16-bit words at 18 and 20;
    // the later headers, 40 bytes and up, as two 32-bit numbers at 18 and 22, the height negative
    // for a picture stored top down: Microsoft, BITMAPCOREHEADER and BITMAPINFOHEADER structures)
    if (mime === 'image/bmp' && b.length >= 22 && sig(0, 'BM') && dv.getUint32(14, true) === 12) return { w: dv.getUint16(18, true), h: dv.getUint16(20, true) };
    if (mime === 'image/bmp' && b.length > 26 && sig(0, 'BM')) return { w: Math.abs(dv.getInt32(18, true)), h: Math.abs(dv.getInt32(22, true)) };
    if (mime === 'image/jpeg' && b.length >= 2 && b[0] === 0xff && b[1] === 0xd8) {
      // segments to the first start-of-frame (ITU T.81, B.1.1.2: a marker may be preceded by any number of FF fill bytes)
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: dv.getUint16(i + 7), h: dv.getUint16(i + 5) };
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        i += 2 + dv.getUint16(i + 2);
      }
    }
    if (mime === 'image/webp' && b.length >= 25 && sig(0, 'RIFF') && sig(8, 'WEBP')) {
      // RIFF container, first chunk at 12 (RFC 9649): lossy VP8, lossless VP8L or extended VP8X
      const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (chunk === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { w: dv.getUint16(26, true) & 0x3fff, h: dv.getUint16(28, true) & 0x3fff };
      if (chunk === 'VP8L' && b[20] === 0x2f) {
        const bits = dv.getUint32(21, true);
        return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
      }
      if (chunk === 'VP8X' && b.length >= 30) return { w: (b[24] | (b[25] << 8) | (b[26] << 16)) + 1, h: (b[27] | (b[28] << 8) | (b[29] << 16)) + 1 };
    }
  } catch {
    return null;
  }
  return null;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** The checksum a PNG's chunks end with (PNG, 5.5; ISO 3309's CRC-32). */
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** How much of a JPEG's start is looked at for its orientation (the tag is in its first segments), so every reader finds the same one. */
export const TURN_WITHIN = 180000;

/**
 * Where a JPEG's Exif Orientation value is (CIPA DC-008, Exif 2.32, 4.5.2 and 4.6.4: the first APP1
 * segment that starts "Exif", a TIFF header, and tag 0x0112 in its first directory), and in which
 * byte order; null where there is none. Damaged data has none: nothing outside the segment is read.
 */
function orientationAt(file: Uint8Array): { at: number; little: boolean } | null {
  if (isPng(file)) {
    const c = pngTurns.on ? pngExif(file) : null;
    return c && orientationIn(file, c.at + 8, c.end);
  }
  const b = file.subarray(0, TURN_WITHIN);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  // bounded: every pass moves at least one byte on (a segment's length under 2 ends it), to the end of the file
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    // (the picture itself starts at the frame or scan header: no Exif after it)
    if (m === 0xda || (m >= 0xc0 && m <= 0xc3)) return null;
    const len = dv.getUint16(i + 2), end = Math.min(b.length, i + 2 + len);
    if (len < 2) return null;
    if (m === 0xe1 && end - i >= 24 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66 && !b[i + 8]) return orientationIn(b, i + 10, end);
    i += 2 + len;
  }
  return null;
}

/** The Orientation value in Exif data's first directory, `tiff` where its TIFF header starts and `end` just past it. */
function orientationIn(b: Uint8Array, tiff: number, end: number): { at: number; little: boolean } | null {
  if (end - tiff < 14) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), little = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
  if ((!little && !(b[tiff] === 0x4d && b[tiff + 1] === 0x4d)) || dv.getUint16(tiff + 2, little) !== 42) return null;
  const dir = tiff + dv.getUint32(tiff + 4, little);
  if (dir < tiff + 8 || dir + 2 > end) return null;
  for (let at = dir + 2, left = dv.getUint16(dir, little); left > 0 && at + 12 <= end; at += 12, left--) {
    // (one SHORT, in the entry itself)
    if (dv.getUint16(at, little) === 0x112) return dv.getUint16(at + 2, little) === 3 && dv.getUint32(at + 4, little) === 1 ? { at: at + 8, little } : null;
  }
  return null;
}

const isPng = (b: Uint8Array): boolean => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** Whether the browser shows a PNG turned as it says (images.ts askPngTurns looks at the start): one it shows as stored is as stored everywhere else too. */
export const pngTurns = { on: true };

/**
 * A chunk of a PNG that comes before the picture's own data: where it starts, and just past its data. Undefined when
 * these bytes end before that is known (the start of a longer file); null when there is none.
 */
export function pngChunk(b: Uint8Array, wanted: string): { at: number; end: number } | null | undefined {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // bounded: every pass moves on by a chunk, at least its 12 bytes of length, name and checksum
  for (let i = 8; i + 8 <= b.length;) {
    const len = dv.getUint32(i), name = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    if (name === 'IDAT') return null;
    if (name === wanted) return i + 12 + len <= b.length ? { at: i, end: i + 8 + len } : undefined;
    i += 12 + len;
  }
  return undefined;
}

/**
 * A PNG's Exif chunk (PNG, third edition, 11.3.4.5 eXIf: a TIFF header and what follows it), as browsers read it: only
 * one before the picture's data, and only with a right checksum.
 * (Browsers don't look at a WebP picture's orientation, so nor does anything here.)
 */
function pngExif(b: Uint8Array): { at: number; end: number } | null {
  const c = pngChunk(b, 'eXIf');
  return c && new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(c.end) === crc32(b.subarray(c.at + 4, c.end)) ? c : null;
}

/** How a JPEG's or PNG's pixels are turned or mirrored to be shown, as its Exif Orientation tag says (2 to 8); 1 when they are shown as stored, or it says nothing that can be read. */
export function pictureTurn(b: Uint8Array): number {
  const got = orientationAt(b);
  if (!got) return 1;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(got.at, got.little);
  return v >= 1 && v <= 8 ? v : 1;
}

/** The JPEG or PNG with its Orientation tag saying its pixels are shown as stored: for a file that turns them itself. */
export function withoutTurn(b: Uint8Array): Uint8Array {
  const got = orientationAt(b);
  if (!got) return b;
  const out = b.slice();
  new DataView(out.buffer).setUint16(got.at, 1, got.little);
  const chunk = isPng(out) ? pngChunk(out, 'eXIf') : null;
  // (the chunk's checksum is of its name and data)
  if (chunk) new DataView(out.buffer).setUint32(chunk.end, crc32(out.subarray(chunk.at + 4, chunk.end)));
  return out;
}

/**
 * For each Exif orientation, the matrix (a b c d e f, as SVG's and PostScript's) that takes the
 * stored picture, filling the unit square with its first row at the top (y down), to how it is
 * shown. Undefined for 1. The first row and column are shown at (Exif 2.32, 4.6.4 A): 2 the top and
 * right, 3 bottom and right, 4 bottom and left, 5 left and top, 6 right and top, 7 right and bottom,
 * 8 left and bottom.
 */
export const TURNED: ([number, number, number, number, number, number] | undefined)[] = [
  undefined, undefined, [-1, 0, 0, 1, 1, 0], [-1, 0, 0, -1, 1, 1], [1, 0, 0, -1, 0, 1],
  [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, 1, 0], [0, -1, -1, 0, 1, 1], [0, -1, 1, 0, 0, 1],
];

/** A JPEG's or PNG's size as it is shown: its width and height swapped when it is turned a quarter. */
export function shownPictureSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const s = rasterSize(b, mime);
  return s && pictureTurn(b) >= 5 ? { w: s.h, h: s.w } : s;
}
