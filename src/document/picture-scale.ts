// A picture's or drawing's scale as shown and as saved: its own when it is a number in a range a page can hold, else
// the nearest end of that range (a damaged file or a typed number can give 1e308, which no size can be made from).

/** The least and most a picture is scaled by (1% to 10,000%). */
export const SCALE_LEAST = 0.01, SCALE_MOST = 100;

/** A scale for sizes to be multiplied by: its own, kept from SCALE_LEAST to SCALE_MOST; 1 when it is no number above zero. */
export function pictureScale(scale: number | undefined): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale) || !(scale > 0)) return 1;
  return Math.min(SCALE_MOST, Math.max(SCALE_LEAST, scale));
}
