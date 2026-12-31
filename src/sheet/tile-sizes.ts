// The sizes a dashboard tile's settings (or a file) may give, kept where the tile can still be read.

/** A Structure Gallery's card width in pixels: 40 to 800, or 120 when none is given (or it isn't a number). */
export const cardWidth = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(800, Math.max(40, v!)) : 120);
/** A text tile's letter size in pixels: 4 to 400, or 16 when none is given (or it isn't a number). */
export const textSize = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(400, Math.max(4, v!)) : 16);
/** The gap between a dashboard's tiles in pixels: 0 to 500, or 10 (a new dashboard's) when none is given (or it isn't a number). */
export const tileGap = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(500, Math.max(0, v!)) : 10);
/** The height of a dashboard's rows in pixels: 20 to 2,000, or 60 (a new dashboard's) when none is given (or it isn't a number). */
export const tileRow = (v: number | undefined): number => (Number.isFinite(v) && v! > 0 ? Math.min(2000, Math.max(20, v!)) : 60);
/**
 * A dashboard's columns, rows and gap in pixels on a page `width` wide, everything `zoom` times its size. The gap is held to
 * what leaves its columns some width: tiles would be drawn with none otherwise.
 */
export function tileGrid(d: { cols: number; rowH: number; gap?: number }, width: number, zoom = 1): { colW: number; rowH: number; gap: number } {
  const gap = Math.min(tileGap(d.gap) * zoom, Math.max(0, (width - 8 * d.cols) / (d.cols + 1)));
  return { colW: (width - gap * (d.cols + 1)) / d.cols, rowH: tileRow(d.rowH) * zoom, gap };
}
/** A setting as its box shows it: the size used, or empty when none is given. */
export const shownSize = (v: number | undefined, size: (v: number) => number): number | undefined => (Number.isFinite(v) ? size(v!) : undefined);
/** The most grid squares down a dashboard that a tile may be placed or be high: far more than anyone scrolls (a file's past it are taken for damage). */
export const MAX_TILE_ROWS = 10_000;
/** A tile's place or height in grid squares, from `least` (0 or 1) to the most there is. */
export const tileRows = (v: number, least: 0 | 1): number => Math.min(MAX_TILE_ROWS, Math.max(least, Math.round(v)));
