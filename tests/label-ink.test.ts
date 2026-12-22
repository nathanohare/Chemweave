// The outline of an atom label's letters, and where a line stops at it (src/chem/label-ink.ts).

import { describe, it, expect } from 'vitest';
import { arialWidth } from '../src/text-metrics';
import { inkCut, labelInk, lerpInk, placeInk, roundInk, unionInk } from '../src/chem/label-ink';
import { layoutLabel, labelSpec } from '../src/chem/labels';

const measure = (t: string, s: number) => arialWidth(t, s);
const ANGLES = Array.from({ length: 72 }, (_, i) => i * 5);
const at = (deg: number, l: number) => ({ x: l * Math.cos((deg * Math.PI) / 180), y: l * Math.sin((deg * Math.PI) / 180) });

describe('inkCut', () => {
  const lay = (el: number, size = 10) => labelInk(layoutLabel(labelSpec(el, null, 0, 0, 1, 1)!, [{ x: -1, y: 0 }], size, measure)).filter((i) => i !== null);

  it('stops short of a round mark by its radius and the margin in every direction', () => {
    for (const d of ANGLES) expect(inkCut({ x: 0, y: 0 }, at(d, 10), [roundInk(2)], 1) * 10).toBeCloseTo(3, 0);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [roundInk(2)], 1) * 10).toBeCloseTo(3, 9);
  });

  it('is 0 with nothing in the way, and stays finite for a bond of no length or a label longer than the bond', () => {
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [placeInk(roundInk(2), { x: -5, y: 0 })], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [placeInk(roundInk(2), { x: 5, y: 9 })], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 0, y: 0 }, [roundInk(2)], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 1, y: 0 }, lay(8), 1.6)).toBe(1);
    expect(inkCut({ x: NaN, y: 0 }, { x: 1, y: 0 }, lay(8), 1.6)).toBe(0);
  });

  it('clears the rest of the label too when the bond runs across it', () => {
    const ink = lay(8); // OH, its H to the right
    expect(inkCut({ x: 0, y: 0 }, { x: 40, y: 0 }, ink, 1.6) * 40).toBeGreaterThan(measure('O', 10) / 2 + measure('H', 10) * 0.9);
  });

  it('joins, moves and blends outlines corner by corner', () => {
    const two = unionInk([roundInk(1), placeInk(roundInk(1), { x: 4, y: 0 })]);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [two], 1) * 10).toBeCloseTo(6, 9);
    expect(lerpInk(roundInk(1), roundInk(3), 0.5)).toEqual(roundInk(2).map((v) => expect.closeTo(v, 9)));
  });

  it('gives a character it has not measured its whole box', () => {
    const spec = labelSpec(6, '漢', 0, 0, 1, 1)!;
    const l = layoutLabel(spec, [{ x: -1, y: 0 }], 10, () => 10);
    const cut = inkCut({ x: 0, y: 0 }, { x: 40, y: 0 }, labelInk(l).filter((i) => i !== null), 1) * 40;
    expect(cut).toBeGreaterThan(5);
    expect(cut).toBeLessThan(12);
  });
});
