// @vitest-environment jsdom
//
// Regression fix tests for the Settings overhaul (loaded without font ?url assets so fix-tests can
// run this suite directly against the pre-fix base commit in an isolated temp folder):
// 1. Numeric range fields step by fine domain intervals on ArrowUp/ArrowDown instead of ±1.0.
// 2. Scaling a Drawing Style rounds font sizes to 1 decimal place instead of 3 decimal places.
import { describe, expect, it } from 'vitest';
import { scaleStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { keepInRange } from '../src/ui/num-range';

describe('Settings numeric step precision and 1-decimal font sizes', () => {
  it('steps ranged numeric inputs by their fine interval on ArrowUp/ArrowDown instead of ±1.0', () => {
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.value = '1.6';
    keepInRange(inp, 0.2, 10, 'pt', 0.1);

    expect(inp.step).toBe('0.1');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(inp.value).toBe('1.7');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));
    expect(inp.value).toBe('1.2');
  });

  it('rounds scaled Drawing Style font sizes to at most 1 digit past the decimal', () => {
    const scaled = scaleStyle({ ...ACS_1996, arrowTextSize: 10, resultsTextSize: 9 }, 1.0139);
    expect(scaled.labelSize).toBe(10.1);
    expect(scaled.captionSize).toBe(10.1);
    expect(scaled.arrowTextSize).toBe(10.1);
    expect(scaled.resultsTextSize).toBe(9.1);
  });
});
