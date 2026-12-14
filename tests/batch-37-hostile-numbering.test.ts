// Damaged or hostile input, coordinators #1213 ([C] batch 37): Number Compounds with a start of 0 in
// letters or roman numerals, and the next number after a caption numbered far past what roman
// numerals can write.
import { describe, expect, it } from 'vitest';
import * as cn from '../src/chem/compound-numbers';

describe('Number Compounds refuses a start of 0 in letters or roman numerals and never counts out a huge roman numeral', () => {
  it('reads "0" as no place to start in a, b, c or i, ii, iii (it would give a or i twice)', () => {
    for (const style of ['roman', 'ROMAN', 'lower', 'upper'] as const) expect(cn.parseIdStart('0', style)).toBeNull();
    // (numbers count 0, 1, 2 and 1a, 1b take any number: unchanged)
    expect(cn.parseIdStart('0', 'numbers')).toBe(0);
    expect(cn.parseIdStart('0', 'letters')).toBe(0);
    expect(cn.parseIdStart('1', 'roman')).toBe(1);
  });

  it('writes a number past MMMCMXCIX in digits at once, not as a trillion m\'s', () => {
    expect(cn.romanId(1e12 + 1)).toBe('1000000000001');
    expect(cn.idText('ROMAN', 1e15, 0)).toBe('1000000000000000');
    expect(cn.romanId(3999)).toBe('mmmcmxcix');
    expect(cn.fromRoman('mmmm')).toBeNull();
  });

  // (the next number is one past the largest under a structure: a caption of 1 and 40 zeros, or of
  // 310 digits, is no number to count on from, and the letter and number IDs after it never end)
  it('reads a caption numbered past a billion as no compound number', () => {
    expect(cn.labelNumber('1' + '0'.repeat(40))).toBeNull();
    expect(cn.labelNumber('9'.repeat(310))).toBeNull();
    expect(cn.letterId(Infinity)).toBe('');
    expect(cn.labelNumber('12a')).toBe(12);
    expect(cn.labelNumber(String(cn.ID_START_MOST))).toBe(cn.ID_START_MOST);
  });
});
