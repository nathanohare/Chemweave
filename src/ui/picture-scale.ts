// A picture drawn on a canvas can only be so big: browsers stop at about 16 000 pixels a side and a
// few hundred million in all, and past that the canvas gives no drawing surface. Scale a picture
// down to fit well inside what they allow, rather than fail.

/** The longest side (pixels) a picture is drawn at, and the most pixels in all. */
export const PICTURE_MAX_SIDE = 8192;
export const PICTURE_MAX_PIXELS = 40_000_000;

/** `wanted` times the size (w × h, in points), or less when that would be too big a canvas. */
export function cappedScale(w: number, h: number, wanted: number): number {
  const side = Math.max(w, h, 1);
  const area = Math.max(w * h, 1);
  return Math.min(wanted, PICTURE_MAX_SIDE / side, Math.sqrt(PICTURE_MAX_PIXELS / area));
}
