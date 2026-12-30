// Photos that say how they are turned (a JPEG's Exif Orientation tag, as phones write it, or a PNG's). The
// browser shows them upright; PDF, EPS, SVG and Office files hold the picture's own pixels, so what
// those files get is turned here to look as it does on the screen.

import { crc32, pictureTurn, pngChunk, pngTurns, shownPictureSize, TURN_WITHIN, TURNED, withoutTurn } from './image-header';
import { uprightApng } from './apng-turn';
import { pngWithDpi } from './emf-read';
import { dataUrl, fromDataUrl } from './images';

// (image/pjpeg: an older name for the same)
const JPEG = /^image\/p?jpe?g$/;
// (image/x-png: the same for a PNG)
const PNG = /^image\/(?:x-)?png$/;
/** The kinds of picture that can say how they are turned. */
const TURNS = /^image\/(?:p?jpe?g|(?:x-)?png)$/;

/** The Exif orientation (2 to 8) of a picture given as a data URL; 1 for one shown as it is stored, or anything else. */
export function srcTurn(src: string): number {
  // (only the start is decoded, as much as pictureTurn looks at: base64 has 4 characters for 3 bytes)
  const kind = /^data:image\/(?:p?jpe?g|((?:x-)?png))[;,]/i.exec(src), at = kind ? src.indexOf(';base64,') : -1;
  // (a PNG where the browser shows every one as stored is not looked at)
  if (at < 0 || (kind![1] && !pngTurns.on)) return 1;
  try {
    const start = (code: string) => { const bin = atob(code), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; };
    const end = at + 8 + TURN_WITHIN / 3 * 4, b = start(src.slice(at + 8, end));
    // (a PNG with a lot written before its pixels: all of it)
    return pictureTurn(end < src.length && kind![1] && pngChunk(b, 'eXIf') === undefined ? start(src.slice(at + 8)) : b);
  } catch { return 1; }
}

const round = (v: number) => String(Math.round(v * 1000) / 1000);

/** A turned photo as an SVG image filling a box, with its pixels as they are and the turn written out, so every program shows it alike; null for any other picture. */
export function turnedSvgImage(src: string, x: number, y: number, w: number, h: number, attrs = ''): string | null {
  const m = TURNED[srcTurn(src)];
  if (!m) return null;
  let got: ReturnType<typeof fromDataUrl>;
  // (one whose data is damaged past its start is shown as any other picture that can't be read)
  try { got = fromDataUrl(src); } catch { return null; }
  const { mime, bytes } = got;
  // (the image one unit across and down, then turned within that square and stretched to the box)
  const at = [m[0] * w, m[1] * h, m[2] * w, m[3] * h, m[4] * w + x, m[5] * h + y].map(round).join(' ');
  return `<g${attrs}><image width="1" height="1" preserveAspectRatio="none" transform="matrix(${at})" href="${dataUrl(withoutTurn(bytes), mime)}"/></g>`;
}

/** Photos made upright lately, oldest first, so a save does not decode and pack the same ones again. */
const made: { from: Uint8Array; to: { mime: string; bytes: Uint8Array } }[] = [];
/** The most bytes kept there, the photos and their upright copies together. */
const MADE_MAX = 64e6;

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

function keepMade(from: Uint8Array, to: { mime: string; bytes: Uint8Array }): { mime: string; bytes: Uint8Array } {
  made.push({ from, to });
  let size = made.reduce((n, x) => n + x.from.length + x.to.bytes.length, 0);
  // (every pass takes one out, and none are left at the latest when the size is 0)
  for (let left = made.length; left > 0 && size > MADE_MAX; left--) { const old = made.shift()!; size -= old.from.length + old.to.bytes.length; }
  return to;
}

/**
 * A PNG made upright of another, marked with the resolution that one gives across and down (pHYs, 11.3.4.3: pixels a
 * meter; a chunk with a wrong checksum gives none), `k` times as many pixels.
 */
function sameDpi(made: Uint8Array, from: { mime: string; bytes: Uint8Array }, k = 1): Uint8Array {
  const b = from.bytes, c = PNG.test(from.mime) ? pngChunk(b, 'pHYs') : null, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (!c || c.end - c.at !== 17 || b[c.at + 16] !== 1 || dv.getUint32(c.end) !== crc32(b.subarray(c.at + 4, c.end))) return made;
  // (one turned a quarter has its own rows across)
  const [x, y] = (pictureTurn(b) >= 5 ? [12, 8] : [8, 12]).map((o) => dv.getUint32(c.at + o) * k);
  return x >= 0.5 && y >= 0.5 ? pngWithDpi(made, x * 0.0254, y * 0.0254) : made;
}

/**
 * A picture as an Office file gets it: a turned photo made upright (of its own kind in the app; a PNG
 * through `svgToPng` on the command line), any other as it is, and so one that can't be read.
 */
export async function uprightPicture<P extends { mime: string; bytes: Uint8Array }>(p: P, svgToPng?: (svg: string, w: number, h: number) => Promise<Uint8Array | null>): Promise<{ mime: string; bytes: Uint8Array } | P> {
  if (!TURNS.test(p.mime) || pictureTurn(p.bytes) === 1) return p;
  const i = made.findIndex((x) => sameBytes(x.from, p.bytes));
  if (i >= 0) { const [got] = made.splice(i, 1); made.push(got); return got.to; }
  // (an animated PNG keeps all its frames, which a canvas would not)
  const moving = PNG.test(p.mime) ? uprightApng(p.bytes) : null;
  if (moving) return keepMade(p.bytes, { mime: 'image/png', bytes: moving });
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(new Blob([p.bytes as BlobPart], { type: p.mime }), { imageOrientation: 'from-image' });
      const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      // (a PNG stays one, for what is see-through in it)
      const kind = JPEG.test(p.mime) ? 'image/jpeg' : 'image/png';
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, kind, 0.95));
      c.width = c.height = 0;   // (its memory freed now)
      if (blob?.type === kind) return keepMade(p.bytes, { mime: kind, bytes: sameDpi(new Uint8Array(await blob.arrayBuffer()), p) });
    }
  } catch { /* the other way */ }
  try {
    const size = shownPictureSize(p.bytes, JPEG.test(p.mime) ? 'image/jpeg' : p.mime);
    if (!svgToPng || !size) return p;
    const k = Math.min(1, Math.sqrt(16e6 / (size.w * size.h)));
    const w = Math.max(1, Math.round(size.w * k)), h = Math.max(1, Math.round(size.h * k));
    const png = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${turnedSvgImage(dataUrl(p.bytes, p.mime), 0, 0, w, h)}</svg>`, w, h);
    return png?.length ? keepMade(p.bytes, { mime: 'image/png', bytes: sameDpi(png, p, k) }) : p;
  } catch { return p; }
}

/** The clockwise degrees a photo's Exif orientation turns it by (0 for none, and for a mirrored one). */
export const turnedBy = (src: string): number => ({ 3: 180, 6: 90, 8: 270 })[srcTurn(src)] ?? 0;
/** Whether a turn of `rot` degrees is one of `by` (90 and 450 degrees are the same turn). */
export const turnsBy = (rot: number, by: number): boolean => Math.abs(((rot % 360) + 360) % 360 - by) <= 0.01;

/**
 * A photo read from an Office file that is itself turned there (`rot`, clockwise degrees) just as its
 * Exif orientation says: the file's turn is the one, as Office shows the stored pixels, so the
 * tag is set to none and the photo isn't turned twice. Null for any other picture, left as it is.
 */
export function placedSrc(src: string, rot: number | undefined): string | null {
  const by = turnedBy(src);
  if (!by || !rot || !turnsBy(rot, by)) return null;
  try {
    const { mime, bytes } = fromDataUrl(src);
    return dataUrl(withoutTurn(bytes), mime);
  } catch { return null; }
}
