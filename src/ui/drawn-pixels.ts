// A drawn picture (SVG, or a Windows metafile shown as SVG) as pixels, for reading structures from:
// Import Structures from Picture, Paste Picture as Structure and Make Editable all use this. The
// browser's createImageBitmap can't decode either, and a drawing has no pixels of its own, so it is
// drawn here at 300 dpi of its size on the page. EMF is turned into SVG by Chemweave's own reader,
// so this works in the browser as well as in the desktop app.

import type { Pixels } from '../recognise/picture';
import { dataUrl, showableSrc } from '../render/images';

/** Whether a picture is a drawing (SVG or EMF) rather than one made of pixels. */
export function isDrawnPicture(mime: string): boolean {
  return /^image\/(svg|x-emf)/.test(mime);
}

/**
 * A drawn picture as pixels, at 300 dpi of its size on the page, the longer side at most `most`.
 * `wholePt` gives the size in points of the whole picture (before any cropping) from its own size in
 * CSS pixels; without it the picture's own size is used. Null when it can't be drawn (an EMF this
 * can't turn into SVG, or a damaged SVG).
 */
export async function drawnPixels(bytes: Uint8Array, mime: string, most: number, wholePt?: (own: { w: number; h: number }) => { w: number; h: number }): Promise<Pixels | null> {
  const src = showableSrc(dataUrl(bytes, mime));
  if (!src) return null;
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    // (an SVG with no size of its own is drawn at the browser's default size for one)
    const own = { w: img.naturalWidth || 300, h: img.naturalHeight || 150 };
    const { w: w0, h: h0 } = wholePt ? wholePt(own) : { w: own.w * 0.75, h: own.h * 0.75 };
    const k = Math.min(300 / 72, most / Math.max(1, w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height);
    return { width: d.width, height: d.height, data: d.data };
  } catch {
    return null;
  }
}
