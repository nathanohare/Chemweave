// The sizes a dashboard tile's settings (or a file) may give, kept where the tile can still be read.

/** A Structure Gallery's card width in pixels: 40 to 800, or 120 when none is given (or it isn't a number). */
export const cardWidth = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(800, Math.max(40, v!)) : 120);
/** A text tile's letter size in pixels: 4 to 400, or 16 when none is given (or it isn't a number). */
export const textSize = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(400, Math.max(4, v!)) : 16);
