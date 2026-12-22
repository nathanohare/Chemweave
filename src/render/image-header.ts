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

/** A PNG, GIF, BMP, JPEG or WebP picture's size in pixels from its header; null when it can't be read. */
export function rasterSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  // (a packed DIB, which Office files hold as a .dib, has no file header: read as the BMP file it is the body of)
  if (mime === 'image/bmp' && !(b[0] === 0x42 && b[1] === 0x4d)) b = dibAsBmp(b) ?? b;
  const got = headerSize(b, mime);
  // (a size of nothing, from a damaged or unusual header, is no size)
  return got && got.w > 0 && got.h > 0 ? got : null;
}

function headerSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    // (each only with its signature: a TIFF or other file named .png is no PNG; PNG, section 5.2)
    if (mime === 'image/png' && b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: dv.getUint32(16), h: dv.getUint32(20) };
    if (mime === 'image/gif' && b.length > 10) return { w: dv.getUint16(6, true), h: dv.getUint16(8, true) };
    // (an OS/2 BMP's BITMAPCOREHEADER, 12 bytes, holds its size as two 16-bit words at 18 and 20;
    // the later headers, 40 bytes and up, as two 32-bit numbers at 18 and 22, the height negative
    // for a picture stored top down: Microsoft, BITMAPCOREHEADER and BITMAPINFOHEADER structures)
    if (mime === 'image/bmp' && b.length >= 22 && dv.getUint32(14, true) === 12) return { w: dv.getUint16(18, true), h: dv.getUint16(20, true) };
    if (mime === 'image/bmp' && b.length > 26) return { w: Math.abs(dv.getInt32(18, true)), h: Math.abs(dv.getInt32(22, true)) };
    if (mime === 'image/jpeg') {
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
    if (mime === 'image/webp' && b.length >= 25) {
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
