// The sizes a dashboard tile's settings (or a file) may give, kept where the tile can still be read.

/** A Structure Gallery's card width in pixels: 40 to 800, or 120 when none is given (or it isn't a number). */
export const cardWidth = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(800, Math.max(40, v!)) : 120);
/** A text tile's letter size in pixels: 4 to 400, or 16 when none is given (or it isn't a number). */
export const textSize = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(400, Math.max(4, v!)) : 16);
/** The gap between a dashboard's tiles in pixels: 0 to 500, or 10 (a new dashboard's) when none is given (or it isn't a number). */
export const tileGap = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(500, Math.max(0, v!)) : 10);
/** The height of a dashboard's rows in pixels: 2,000 at most, or 60 (a new dashboard's) when none is given (or it isn't a number). */
export const tileRow = (v: number | undefined): number => (Number.isFinite(v) && v! > 0 ? Math.min(2000, v!) : 60);
/** A setting as its box shows it: the size used, or empty when none is given. */
export const shownSize = (v: number | undefined, size: (v: number) => number): number | undefined => (Number.isFinite(v) ? size(v!) : undefined);
