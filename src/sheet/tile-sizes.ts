// The sizes a dashboard tile's settings (or a file) may give, kept where the tile can still be read.

/** A Structure Gallery's card width in pixels: 40 to 800, or 120 when none is given (or it isn't a number). */
export const cardWidth = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(800, Math.max(40, v!)) : 120);
/** A text tile's letter size in pixels: 4 to 400, or 16 when none is given (or it isn't a number). */
export const textSize = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(400, Math.max(4, v!)) : 16);
/** The most rows a table tile shows: a whole number of 1 or more, or 200 when none is given (or it isn't a number). */
export const tableRows = (v: number | undefined): number => (Number.isFinite(v) ? Math.max(1, Math.round(v!)) : 200);
/** The gap between a dashboard's tiles in pixels: 0 or more, or 10 (a new dashboard's) when none is given (or it isn't a number). */
export const tileGap = (v: number | undefined): number => (Number.isFinite(v) ? Math.max(0, v!) : 10);
/** A setting as its box shows it: the size used, or empty when none is given. */
export const shownSize = (v: number | undefined, size: (v: number) => number): number | undefined => (Number.isFinite(v) ? size(v!) : undefined);
