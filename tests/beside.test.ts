// Where a card goes beside a diagram, clear of the toolboxes floating over the drawing.
import { describe, expect, it } from 'vitest';
import { besideSpot } from '../src/ui/beside';

describe('the place beside a diagram', () => {
  const area = { x1: 0, y1: 0, x2: 1389, y2: 700 };
  const style = { x1: 1080, y1: 65, x2: 1380, y2: 290 };
  const clear = (p: { x: number; y: number }, w: number, h: number, t: typeof area) => p.x + w <= t.x1 || p.x >= t.x2 || p.y + h <= t.y1 || p.y >= t.y2;

  it('is the free side, past what is in the way, or the usual one when there is none', () => {
    // with both sides taken it goes past what is in the way, and with nothing there it stays at the right
    const r = { x1: 888, y1: 210, x2: 1072, y2: 450 }, left = { x1: 0, y1: 0, x2: 880, y2: 330 };
    const both = besideSpot(r, 222, 120, area, [style, left], 10, 4);
    expect(clear(both, 222, 120, style) && clear(both, 222, 120, left)).toBe(true);
    expect(besideSpot(r, 222, 120, area, [], 10, 4)).toEqual({ x: 1082, y: 210 });
    // a drawing area full of toolboxes, or smaller than the card, still gives a place inside it
    expect(besideSpot(r, 222, 120, area, [area], 10, 4)).toEqual({ x: 1082, y: 210 });
    expect(besideSpot(r, 222, 120, { x1: 0, y1: 0, x2: 100, y2: 80 }, [], 10, 4)).toEqual({ x: 4, y: 4 });
  });
});
