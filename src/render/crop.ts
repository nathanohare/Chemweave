/**
 * The least of a picture's width or height a crop can keep: 0.1%, the floor the canvas drawing
 * uses too (renderer, doc-view, trace). A crop that keeps less, as srcRect l="99999" in a file, is
 * not one: readers drop it, and exporters draw no more than this, so it can't make a picture a
 * hundred thousand times its size.
 */
export const MIN_CROP_KEPT = 1e-3;

/** Fraction of an axis kept by a crop, at least MIN_CROP_KEPT (0.01 for an invalid saved crop). */
export function cropFraction(first: number, last: number): number {
  const kept = 1 - (first + last);
  return Number.isFinite(kept) && kept > 0 ? Math.max(MIN_CROP_KEPT, kept) : 0.01;
}

/** Whether a crop read from a file keeps enough of an axis to be used (at least MIN_CROP_KEPT, with a little slack for rounding). */
export function cropKeeps(first: number, last: number): boolean {
  return 1 - (first + last) >= MIN_CROP_KEPT - 1e-9;
}
