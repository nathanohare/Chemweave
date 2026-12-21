// A bitmap's size in pixels, read from its file's header (no decoding). Kept free of imports so
// the metafile readers can use it too (images.ts reads metafiles, so it can't be imported there).

/** A PNG, GIF, BMP, JPEG or WebP picture's size in pixels from its header; null when it can't be read. */
export function rasterSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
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
