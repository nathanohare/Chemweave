// The shared byte-order-mark and on/off helpers that the one-way-in check (tests/single-entry-point.test.ts) asks readers to use.
import { describe, expect, it } from 'vitest';
import { withoutBom } from '../src/text/bom';
import { onOff } from '../src/io/ooxml';

describe('withoutBom', () => {
  it('drops a byte order mark at the start only', () => {
    expect(withoutBom('\ufeffa,b')).toBe('a,b');
    expect(withoutBom('a\ufeffb')).toBe('a\ufeffb');
    expect(withoutBom('\ufeff\ufeffa')).toBe('\ufeffa');
    expect(withoutBom('')).toBe('');
  });
});

describe('onOff', () => {
  // ECMA-376 Part 1, 22.9.2.7 ST_OnOff: on is "1", "true" or "on"; off is "0", "false" or "off"
  it('reads every spelling of on and off, and the default otherwise', () => {
    for (const v of ['1', 'true', 'on']) expect(onOff(v)).toBe(true);
    for (const v of ['0', 'false', 'off']) expect(onOff(v, true)).toBe(false);
    expect(onOff(null)).toBe(false);
    expect(onOff(undefined, true)).toBe(true);
    expect(onOff('yes', true)).toBe(true);
    expect(onOff('TRUE')).toBe(false);
  });
});
