// Windows Metafiles (WMF), as ChemDraw keeps pictures pasted into it. Windows writes the picture's
// enhanced metafile inside the WMF too, cut into comment records, so the picture can be read from
// there at full quality ([MS-WMF] META_ESCAPE_ENHANCED_METAFILE). One without those comments that
// only copies one bitmap to the page is read as that bitmap (dibInWmf); any other isn't read here (null).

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

/**
 * The packed DIB of a WMF that holds a picture: one bitmap copied whole to the page (META_STRETCHDIB, [MS-WMF] 2.3.1.6, or
 * META_DIBSTRETCHBLT, 2.3.1.3) and nothing else drawn. Null for any other, so no drawing is shown with a part missing.
 */
export function dibInWmf(wmf: Uint8Array): Uint8Array | null {
  const v = new DataView(wmf.buffer, wmf.byteOffset, wmf.byteLength);
  if (wmf.length < 18) return null;
  let at = v.getUint32(0, true) === PLACEABLE ? 22 : 0;
  if (at + 18 > wmf.length || v.getUint16(at + 2, true) !== 9) return null;
  at += 18;
  let dib: Uint8Array | null = null;
  // bounded: every record is at least 6 bytes (checked), and the loop ends at the file's end
  while (at + 6 <= wmf.length) {
    const size = v.getUint32(at, true) * 2, fn = v.getUint16(at + 4, true);
    if (size < 6 || at + size > wmf.length) return null;
    if (fn === 0) return dib;
    if (fn === 0x0f43 || fn === 0x0b41) {
      // (the size and place copied from, and the size drawn at, come after the raster operation and META_STRETCHDIB's color usage)
      const from = at + (fn === 0x0f43 ? 12 : 10), data = from + 16;
      if (dib || data + 16 > at + size || v.getUint8(at + 8) !== (SRCCOPY >>> 16) || (fn === 0x0f43 && v.getUint16(at + 10, true) !== 0)) return null;
      const core = v.getUint32(data, true) === 12;
      const w = core ? v.getUint16(data + 4, true) : v.getInt32(data + 4, true), h = core ? v.getUint16(data + 6, true) : Math.abs(v.getInt32(data + 8, true));
      // (all of it, and neither mirrored nor upside down)
      if (v.getInt16(from, true) !== h || v.getInt16(from + 2, true) !== w || v.getUint32(from + 4, true) !== 0 || v.getInt16(from + 8, true) <= 0 || v.getInt16(from + 10, true) <= 0) return null;
      dib = wmf.subarray(data, at + size);
    } else if (!SETUP.has(fn)) return null;
    // (a window or viewport measured the other way turns the picture over)
    else if ((fn === 0x020c || fn === 0x020e) && size >= 10 && (v.getInt16(at + 6, true) < 0 || v.getInt16(at + 8, true) < 0)) return null;
    at += size;
  }
  return dib;
}
