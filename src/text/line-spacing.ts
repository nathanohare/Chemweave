// Line spacing read from a file, held to what a paragraph can have (Word's Paragraph box: up to
// 132 lines or 1584 points). A damaged or hostile file's zero, negative or endless one is none.

/** Times single spacing; undefined for one that is no spacing. */
export const lineTimes = (v: number): number | undefined => (Number.isFinite(v) && v > 0 ? Math.max(0.06, Math.min(132, v)) : undefined);

/** Points, for Exactly and At least; undefined for one that is no spacing. */
export const linePoints = (v: number): number | undefined => (Number.isFinite(v) && v > 0 ? Math.min(1584, v) : undefined);
