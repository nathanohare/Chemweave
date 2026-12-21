// Photos that say how they are turned (a JPEG's Exif Orientation tag, as phones write it). The
// browser shows them upright; PDF, EPS, SVG and Office files hold the picture's own pixels, so what
// those files get is turned here to look as it does on the screen.

import { jpegTurn, shownJpegSize, TURNED, withoutTurn } from './image-header';
import { dataUrl, fromDataUrl } from './images';

const JPEG = /^image\/jpe?g$/;

/** The Exif orientation (2 to 8) of a picture given as a data URL; 1 for one shown as it is stored, or anything else. */
export function srcTurn(src: string): number {
  // (only the start is decoded: the tag is in the first segments, a segment being at most 64 KB)
  const at = /^data:image\/jpe?g[;,]/i.test(src) ? src.indexOf(';base64,') : -1;
  if (at < 0) return 1;
  try {
    const bin = atob(src.slice(at + 8, at + 8 + 240000));
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return jpegTurn(b);
  } catch { return 1; }
}

const round = (v: number) => String(Math.round(v * 1000) / 1000);

/** A turned photo as an SVG image filling a box, with its pixels as they are and the turn written out, so every program shows it alike; null for any other picture. */
export function turnedSvgImage(src: string, x: number, y: number, w: number, h: number, attrs = ''): string | null {
  const m = TURNED[srcTurn(src)];
  if (!m) return null;
  const { mime, bytes } = fromDataUrl(src);
  // (the image one unit across and down, then turned within that square and stretched to the box)
  const at = [m[0] * w, m[1] * h, m[2] * w, m[3] * h, m[4] * w + x, m[5] * h + y].map(round).join(' ');
  return `<g${attrs}><image width="1" height="1" preserveAspectRatio="none" transform="matrix(${at})" href="${dataUrl(withoutTurn(bytes), mime)}"/></g>`;
}

/**
 * A picture as an Office file gets it: a turned photo made upright (a JPEG again in the app; a PNG
 * through `svgToPng` on the command line), any other as it is, and so one that can't be read.
 */
export async function uprightPicture<P extends { mime: string; bytes: Uint8Array }>(p: P, svgToPng?: (svg: string, w: number, h: number) => Promise<Uint8Array | null>): Promise<{ mime: string; bytes: Uint8Array } | P> {
  if (!JPEG.test(p.mime) || jpegTurn(p.bytes) === 1) return p;
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(new Blob([p.bytes as BlobPart], { type: p.mime }), { imageOrientation: 'from-image' });
      const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.95));
      c.width = c.height = 0;   // (its memory freed now)
      if (blob?.type === 'image/jpeg') return { mime: 'image/jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
    }
  } catch { /* the other way */ }
  try {
    const size = shownJpegSize(p.bytes);
    if (!svgToPng || !size) return p;
    const k = Math.min(1, Math.sqrt(16e6 / (size.w * size.h)));
    const w = Math.max(1, Math.round(size.w * k)), h = Math.max(1, Math.round(size.h * k));
    const png = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${turnedSvgImage(dataUrl(p.bytes, p.mime), 0, 0, w, h)}</svg>`, w, h);
    return png?.length ? { mime: 'image/png', bytes: png } : p;
  } catch { return p; }
}

/**
 * A photo read from an Office file that is itself turned there (`rot`, clockwise degrees) just as its
 * Exif orientation says: the file's turn is the one, as Office shows the stored pixels, so the
 * tag is set to none and the photo isn't turned twice. Null for any other picture, left as it is.
 */
export function placedSrc(src: string, rot: number | undefined): string | null {
  const by = { 3: 180, 6: 90, 8: 270 }[srcTurn(src)];
  if (by === undefined || !rot || Math.abs(((rot % 360) + 360) % 360 - by) > 0.01) return null;
  const { mime, bytes } = fromDataUrl(src);
  return dataUrl(withoutTurn(bytes), mime);
}
