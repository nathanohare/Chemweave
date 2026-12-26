// The pressure that goes with a boiling point: what coordinators issue 2534 has left. Every text here is made up for the test.
// Outside facts used:
// - water boils at 100 °C (212 °F, 373 K) at 760 mmHg (CRC Handbook of Chemistry and Physics, 97th edition, section 6).
import { describe, expect, it } from 'vitest';
import { inOneUnit, readBoilingPoint } from '../src/chem/boiling-point';

/** The temperature and pressure an estimate is from, the plain boiling point, or null. */
const read = (t: string): string | number | null => { const b = readBoilingPoint([t]); return b?.from ? `${b.from.c} at ${b.from.pressure}` : b ? Math.round(b.c) : null; };

describe('the pressure of a boiling point (coordinators issue 2534)', () => {
  it('a pressure with a colon after a size is the next temperature\'s', () => {
    expect(read('100 °C (2 mm × 5 mm), 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C, capillary 3 mm, 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C (212 °F), 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C, 1 x 102 mm: 50 °C')).toBe(100);
    // (with no colon it is this one's)
    expect(read('100 °C (2 mm × 5 mm), 10 mm Hg')).toBe('100 at 10 mm Hg');
  });
  it('a value with its own pressure before it is not joined to the next in another unit', () => {
    expect(read('760 mm Hg: 100 °C (212 °F); 373 K at 10 mm Hg')).toBe(100);
    expect(read('760 mm Hg; 100 °C; 212 °F at 10 mm Hg')).toBe(100);
    expect(read('100 °C (212 °F); 373 K at 10 mm Hg')).toBe('100 at 10 mm Hg');
  });
  it('what it does at another temperature does not keep the two units apart', () => {
    expect(inOneUnit('100 °C (212 °F) at 10 mm Hg, decomposes at 150 °C')).toBe('100 °C at 10 mm Hg, decomposes at 150 °C');
    expect(inOneUnit('100 °C (212 °F) at 10 mm Hg [melts at 20 °C]')).toBe('100 °C at 10 mm Hg [melts at 20 °C]');
    expect(inOneUnit('100 °C (212 °F), 10 mm Hg, 150 °C / 302 °F at 50 mm Hg')).toBe('100 °C, 10 mm Hg, 150 °C at 50 mm Hg');
    // (a vapor pressure's temperature still does)
    expect(inOneUnit('100 °C (212 °F), 10 mm Hg at 25 °C')).toBe('100 °C (212 °F), 10 mm Hg at 25 °C');
  });
  it('the temperature a vapor pressure is given at is no boiling point', () => {
    expect(read('100 °C, 10 mm Hg (approx. 25 °C)')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C')).toBe(100);
    // (with "at" the pressure is the boiling point's)
    expect(read('100 °C at 10 mm Hg (approx. 25 °C)')).toBe('100 at 10 mm Hg');
  });
  it('a power of ten that lost its raised digits is not read', () => {
    expect(read('50 °C at 1 x 102 mm')).toBeNull();
    expect(read('50 °C (122 °F) at 1 x 102 mm')).toBeNull();
    expect(read('50 °C at 1 x 10^2 mm')).toBe('50 at 1e2 mm');
    expect(read('50 °C at 1X10+2 mm')).toBe('50 at 1e2 mm');
  });
});
