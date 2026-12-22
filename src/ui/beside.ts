// Where a small card goes beside the diagram it belongs to (the quick card of a diagram, a Smart
// Scheme's list): clear of the toolboxes floating over the drawing.
import type { Rect } from '../geom';

/**
 * The top left corner of a card of size w × h beside `r` (all on the screen), inside `area` by `edge`
 * and clear of the boxes `taken`: at its right level with its top, else at its left, else beside it above or
 * below what is in the way, else over or under it. With no such place, where it would go with nothing there.
 */
export function besideSpot(r: Rect, w: number, h: number, area: Rect, taken: readonly Rect[], gap: number, edge: number): { x: number; y: number } {
  const left = area.x1 + edge, right = area.x2 - w - edge, top = area.y1 + edge, foot = area.y2 - h - edge;
  const inX = (x: number) => Math.max(left, Math.min(x, right)), inY = (y: number) => Math.max(top, Math.min(y, foot));
  const beside = r.x2 + gap, before = r.x1 - w - gap, level = inY(r.y1);
  const free = (x: number, y: number) => x >= left && x <= right && y >= top && y <= foot
    && taken.every((t) => x + w <= t.x1 || x >= t.x2 || y + h <= t.y1 || y >= t.y2);
  const sides = [beside, before];
  const tries = sides.map((x) => ({ x, y: level }));
  // (further along the same side, past whatever is there, the nearest first)
  const ys = taken.flatMap((t) => [t.y1 - h - gap, t.y2 + gap]).sort((a, b) => Math.abs(a - level) - Math.abs(b - level));
  for (const y of ys) for (const x of sides) if (y + h > r.y1 && y < r.y2) tries.push({ x, y });
  for (const y of [r.y2 + gap, r.y1 - h - gap]) tries.push({ x: inX(r.x1), y });
  return tries.find((p) => free(p.x, p.y)) ?? { x: inX(beside <= right ? beside : before), y: level };
}

/** The toolboxes floating over the drawing (the Style panel, the Drawing Tools), where they are on the screen. */
export function floatingToolboxes(): Rect[] {
  return [...document.querySelectorAll<HTMLElement>('.toolbox.floating')].map((f) => f.getBoundingClientRect())
    .filter((b) => b.width > 0 && b.height > 0).map((b) => ({ x1: b.left, y1: b.top, x2: b.right, y2: b.bottom }));
}
