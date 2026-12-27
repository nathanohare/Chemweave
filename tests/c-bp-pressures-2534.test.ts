// The pressure that goes with a boiling point: what coordinators issue 2534 has left. Every text here is made up for the test.
// Outside facts used:
// - water boils at 100 °C (212 °F, 373 K) at 760 mmHg (CRC Handbook of Chemistry and Physics, 97th edition, section 6).
import { describe, expect, it } from 'vitest';
import { inOneUnit, readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';

/** The temperature and pressure an estimate is from, the plain boiling point, or null. */
const read = (t: string): string | number | null => { const b = readBoilingPoint([t]); return b?.from ? `${b.from.c} at ${b.from.pressure}` : b ? Math.round(b.c) : null; };

describe('the pressure of a boiling point (coordinators issue 2534)', () => {
  it('a pressure with a colon after a size is the next temperature\'s', () => {
    expect(read('100 °C (2 mm × 5 mm), 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C, capillary 3 mm, 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C (212 °F), 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C, (2 mm × 5 mm), 10 mm Hg: 50 °C')).toBe(100);
    expect(read('100 °C (2 mm × 5 mm) (capillary 3 mm), 10 mm Hg: 50 °C')).toBe(100);
    // (with no colon it is this one's)
    expect(read('100 °C (2 mm × 5 mm), 10 mm Hg')).toBe('100 at 10 mm Hg');
  });
  it('a value with its own pressure before it is not joined to the next in another unit', () => {
    expect(read('760 mm Hg: 100 °C (212 °F); 373 K at 10 mm Hg')).toBe(100);
    expect(read('760 mm Hg; 100 °C; 212 °F at 10 mm Hg')).toBe(100);
    expect(read('100 °C (212 °F); 373 K at 10 mm Hg')).toBe('100 at 10 mm Hg');
    // (a pressure before the first is not that of the two after the ";")
    expect(inOneUnit('10 mm Hg: 100 °C; 212 °F; 373 K at 50 mm Hg')).toBe('10 mm Hg: 100 °C; 212 °F at 50 mm Hg');
  });
  it('what it does at another temperature does not keep the two units apart', () => {
    expect(inOneUnit('100 °C (212 °F) at 10 mm Hg, decomposes at 150 °C')).toBe('100 °C at 10 mm Hg, decomposes at 150 °C');
    expect(inOneUnit('100 °C (212 °F) at 10 mm Hg [melts at 20 °C]')).toBe('100 °C at 10 mm Hg [melts at 20 °C]');
    expect(inOneUnit('100 °C (212 °F), 10 mm Hg, 150 °C / 302 °F at 50 mm Hg')).toBe('100 °C, 10 mm Hg, 150 °C at 50 mm Hg');
    expect(inOneUnit('100 °C; 212 °F at 10 mm Hg, and decomposes at 150 °C')).toBe('100 °C at 10 mm Hg, and decomposes at 150 °C');
    // (nor is what it melts at its boiling point)
    const cell = tempCell('100 °C or 212 °F at 10 mm Hg [melts at 20 °C]', 'bp');
    expect(cell?.value).toBeGreaterThan(150);
    expect(tempCell('Melts at 20 °C', 'mp')?.value).toBe(20);
    // (a vapor pressure's temperature still does)
    expect(inOneUnit('100 °C (212 °F), 10 mm Hg at 25 °C')).toBe('100 °C (212 °F), 10 mm Hg at 25 °C');
  });
  it('the temperature a vapor pressure is given at is no boiling point', () => {
    expect(read('100 °C, 10 mm Hg (approx. 25 °C)')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C (77 °F)')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C, colorless liquid')).toBe(100);
    // (one with a pressure of its own is another boiling point, also after a bracket or another clause)
    expect(read('80 °C, 100 mm Hg (approx. 25 °C) at 5 mm Hg')).not.toBe(80);
    expect(read('Stable to 150 °C; boiling point, 760 mm Hg (approx. 25 °C)')).toBe(25);
    // (the boiling point again, or another one, is not where a vapor pressure was measured)
    expect(read('50 °C, 10 mm Hg (approx. 122 °F)')).not.toBe(50);
    expect(read('118 °C, 10 mm Hg (approx. 245 °C)')).toBe(245);
  });
  it('the pressure of the value before a ";" is not the next one\'s', () => {
    // (these read so before, and still do)
    expect(read('100 °C at 10 mm Hg; 150 °C; 302 °F at 50 mm Hg')).toBe('150 at 50 mm Hg');
    expect(read('118 °C at 10 mm Hg (244 °F), 5 mm Hg: 100 °C')).toBe('118 at 10 mm Hg');
    expect(read('101 °C at 1 x 105 Pa')).toBe(101);
  });
});
