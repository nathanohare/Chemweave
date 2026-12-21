// The shared color reader (render/css-color.ts) gives no channels it can't have: a hue past what a
// number holds (1e999 is Infinity in JavaScript, and Infinity % 360 is NaN) is no hue.
import { describe, expect, it } from 'vitest';
import { colorChannels } from '../src/render/css-color';

describe('colorChannels reads no channels from a hue too large for a number', () => {
  it('gives null for hsl(1e999 100% 50%), and still reads hsl(0 100% 50%) as red (CSS Color 4, §7.1)', () => {
    expect(colorChannels('hsl(1e999 100% 50%)')).toBeNull();
    expect(colorChannels('hsl(-1e999, 100%, 50%)')).toBeNull();
    expect(colorChannels('hsl(0 100% 50%)')).toEqual([255, 0, 0, 1]);
  });
});
