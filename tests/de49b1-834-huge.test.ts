// A huge formula's main isotope peak (batch 834, review round): in a file of its own, as the code
// before the fix never finishes it (a counter past 2^53 stops going up) and would stop the other tests.

import { describe, it, expect } from 'vitest';
import { infoFromCounts, monoisotopicPeak, ChemError } from '../src/si/chem';
import { hrmsCalc } from '../src/si/checks';

describe('a formula past 2^53 atoms', () => {
  it('the main isotope peak of a formula with 10^16 atoms is worked out at once too', () => {
    const t0 = performance.now();
    for (const n of [1e16, 2 ** 53 + 2, 1e18, 1e300]) {
      const p = monoisotopicPeak(infoFromCounts(new Map([['C', n]])), '[M]+');
      expect(Number.isNaN(p.abundance)).toBe(false);
    }
    expect(performance.now() - t0).toBeLessThan(500);
  }, 20000);

  it('a formula with a count past what its peak can be worked out for says so, not NaN (outside review of #1304)', () => {
    // (no source needed: ln n! of 1e306 is past the largest double, about 1.8e308, IEEE 754)
    for (const n of [1e306, 1e308, Infinity]) {
      const info = infoFromCounts(new Map([['C', n]]));
      expect(() => monoisotopicPeak(info, '[M]+')).toThrow(ChemError);
      expect(() => hrmsCalc(info, '[M+H]+', '500.0', 5)).toThrow(/too many atoms/);
    }
  }, 20000);

});
