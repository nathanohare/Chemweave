// A color with many numbers that turns out not to be one is refused at once (CSS Color 4 §4:
// rgb() and hsl() take numbers; the check reads each number one way only).
import { describe, expect, it } from 'vitest';
import { safeColor } from '../src/render/css-string';
import { quickestMs } from './matrix';

describe('colors: many numbers before a bad ending', () => {
  it('refuses rgb() with sixteen numbers and a bad ending without trying every split', () => {
    expect(quickestMs(() => {
      expect(safeColor('rgb(' + '123 '.repeat(16) + 'x)')).toBeNull();
      expect(safeColor('hsl(' + '1.5 '.repeat(16) + 'x)')).toBeNull();
    }, 1000)).toBeLessThan(1000);
  });

  it('refuses the longest such text under the length cap at once', () => {
    expect(quickestMs(() => {
      expect(safeColor('rgb(' + '123 '.repeat(48) + 'x)')).toBeNull();
      expect(safeColor('rgba(' + '1.5e2, '.repeat(27) + 'x)')).toBeNull();
    }, 1000)).toBeLessThan(1000);
  });

  it('still reads colors with decimals, a leading point and exponents', () => {
    for (const c of ['rgb(1.5 2 .3 / 50%)', 'rgba(1e2, 2, 3, 0.5)', 'hsl(0.5turn, 50%, 50%)', 'rgb(255 0 0)']) expect(safeColor(c)).toBe(c);
    expect(safeColor('rgb(1.2.3)')).toBeNull();
    // (a point with no digit after it ends no number in CSS: "2." is the number 2 and a stray point,
    // CSS Syntax Module Level 3, "consume a number", so rgb() with it is no color)
    expect(safeColor('rgb(1.5 2. .3 / 50%)')).toBeNull();
  });
});
