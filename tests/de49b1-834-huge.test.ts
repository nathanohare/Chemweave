// A huge formula's main isotope peak (batch 834, review round): in a file of its own, as the code
// before the fix never finishes it (a counter past 2^53 stops going up) and would stop the other tests.

import { describe, it, expect } from 'vitest';
import { infoFromCounts, monoisotopicPeak } from '../src/si/chem';

describe('a formula past 2^53 atoms', () => {
  it('the main isotope peak of a formula with 10^16 atoms is worked out at once too', () => {
    const t0 = performance.now();
    for (const n of [1e16, 2 ** 53 + 2, 1e18, 1e300]) {
      const p = monoisotopicPeak(infoFromCounts(new Map([['C', n]])), '[M]+');
      expect(Number.isNaN(p.abundance)).toBe(false);
    }
    expect(performance.now() - t0).toBeLessThan(500);
  }, 20000);

});
