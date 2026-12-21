// A bitmap's size in pixels, read from its file's header (no decoding). Kept free of imports so
// the metafile readers can use it too (images.ts reads metafiles, so it can't be imported there).

/** Packed DIB ([MS-WMF] 2.2.2.9), including core palettes and BITMAPINFOHEADER masks. */
export function bmpOfDib(dib: Uint8Array): { bytes: Uint8Array; type: string } | null {
  if (dib.length < 12) return null;
  const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const head = v.getUint32(0, true), core = head === 12;
  if (head > dib.length || ![12, 40, 52, 56, 64, 108, 124].includes(head)) return null;
  const bits = v.getUint16(core ? 10 : 14, true), compression = core ? 0 : v.getUint32(16, true);
  if (head !== 64 && (compression === 4 || compression === 5)) {
    const bytes = dib.subarray(head);
    if (compression === 4 && bytes[0] === 255 && bytes[1] === 216) return { bytes, type: 'image/jpeg' };
    if (compression === 5 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return { bytes, type: 'image/png' };
    return null;
  }
  if (!bits) return null;
  const masks = head === 40 ? (compression === 3 ? 12 : compression === 6 ? 16 : 0) : 0;
  const colors = (!core && v.getUint32(32, true)) || (bits <= 8 ? 1 << bits : 0);
  const pixels = head + masks + colors * (core ? 3 : 4);
  if (pixels >= dib.length) return null;
  const w = core ? v.getUint16(4, true) : v.getInt32(4, true);
  const h = core ? v.getUint16(6, true) : Math.abs(v.getInt32(8, true));
  if (w <= 0 || !h || v.getUint16(core ? 8 : 12, true) !== 1) return null;
  if ([0, 3, 6].includes(compression) && Math.ceil(w * bits / 32) * 4 * h > dib.length - pixels) return null;
  const bytes = new Uint8Array(14 + dib.length), file = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d]);
  file.setUint32(2, bytes.length, true);
  file.setUint32(10, 14 + pixels, true);
  bytes.set(dib, 14);
  return { bytes, type: 'image/bmp' };
}

/** Resolution of a JPEG in pixels per inch, JFIF first, then Exif IFD0 (TIFF 6.0). */
export function jpegDensity(b: Uint8Array): { x: number; y: number } | null {
  if (b[0] !== 255 || b[1] !== 216) return null;
  let exif: { x: number; y: number } | null = null;
  for (let i = 2; i + 4 <= b.length && b[i] === 255;) {
    while (i < b.length && b[i] === 255) i++;
    const marker = b[i++];
    if (marker === 218 || marker === 217) break;
    if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
    const length = b[i] * 256 + b[i + 1], end = i + length;
    if (!(length >= 2 && end <= b.length)) break;
    const data = b.subarray(i + 2, end);
    i = end;
    if (marker === 224 && data.length >= 12 && String.fromCharCode(...data.subarray(0, 5)) === 'JFIF\0') {
      const k = data[7] === 1 ? 1 : data[7] === 2 ? 2.54 : 0;
      const x = data[8] * 256 + data[9], y = data[10] * 256 + data[11];
      // A 1 by 1 placeholder is also used with centimeter units. Try Exif before falling back.
      if (k && x > 1 && y > 1) return { x: x * k, y: y * k };
    }
    if (marker !== 225 || data.length < 14 || String.fromCharCode(...data.subarray(0, 6)) !== 'Exif\0\0') continue;
    // All offsets are relative to the TIFF header and confined to this APP1 segment.
    const v = new DataView(data.buffer, data.byteOffset + 6, data.length - 6);
    const le = v.getUint16(0) === 0x4949;
    const short = (p: number) => v.getUint16(p, le), long = (p: number) => v.getUint32(p, le);
    if ((!le && short(0) !== 0x4d4d) || short(2) !== 42) continue;
    const dir = long(4);
    if (dir < 8 || dir + 2 > v.byteLength) continue;
    const n = short(dir);
    if (dir + 2 + n * 12 > v.byteLength) continue;
    let unit = 2, x = 0, y = 0;
    for (let j = 0; j < n; j++) {
      const p = dir + 2 + j * 12, tag = short(p);
      if (long(p + 4) !== 1) continue;
      if (tag === 0x128 && short(p + 2) === 3) unit = short(p + 8);
      if ((tag !== 0x11a && tag !== 0x11b) || short(p + 2) !== 5) continue;
      const a = long(p + 8);
      if (a < 8 || a + 8 > v.byteLength || !long(a + 4)) continue;
      const dpi = long(a) / long(a + 4);
      if (tag === 0x11a) x = dpi; else y = dpi;
    }
    const k = unit === 2 ? 1 : unit === 3 ? 2.54 : 0;
    if (k && x > 1 && (y || x) > 1) exif = { x: x * k, y: (y || x) * k };
  }
  return exif;
}

/** A PNG, GIF, BMP, JPEG or WebP picture's size in pixels from its header; null when it can't be read. */
export function rasterSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  if (mime === 'image/bmp' && (b[0] !== 66 || b[1] !== 77)) {
    const bmp = bmpOfDib(b);
    return bmp ? rasterSize(bmp.bytes, bmp.type) : null;
  }
  const got = headerSize(b, mime);
  // (a size of nothing, from a damaged or unusual header, is no size)
  return got && got.w > 0 && got.h > 0 ? got : null;
}

function headerSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (mime === 'image/png' && b.length >= 24) return { w: dv.getUint32(16), h: dv.getUint32(20) };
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
