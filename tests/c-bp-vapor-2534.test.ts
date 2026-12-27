// Vapor pressures written beside a boiling point: what coordinators issue 2534 has left. Every text here is made up for the test.
// Outside facts used:
// - water boils at 100 °C (212 °F, 373 K) at 760 mmHg (CRC Handbook of Chemistry and Physics, 97th edition, section 6).
import { describe, expect, it } from 'vitest';
import { inOneUnit, readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';

/** The temperature and pressure an estimate is from, the plain boiling point, or null: as the Analysis panel reads it. */
const read = (t: string): string | number | null => { const b = readBoilingPoint([t]); return b?.from ? `${b.from.c} at ${b.from.pressure}` : b ? Math.round(b.c) : null; };
/** The value of the Physical Constants table. */
const cell = (t: string): unknown => tempCell(t, 'bp')?.value;

describe('a vapor pressure beside a boiling point (coordinators issue 2534)', () => {
  it('is told in any unit, as a range and with a power of ten', () => {
    for (const p of ['10 mTorr', '1 cm Hg', '0.4 in. Hg', '100 microns', '10-12 mm Hg', '1.5 x 10-3 mm Hg', '1.5 × 10⁻³ mm Hg', '10⁻³ Torr', '1,000 Pa', '.5 mm Hg', '10 mm']) {
      expect(read(`100 °C, ${p} at 25 °C`), p).toBe(100);
      expect(read(`100 °C, ${p} (approx. 25 °C)`), p).toBe(100);
      expect(read(`100 °C (${p} at 25 °C)`), p).toBe(100);
    }
    expect(read('100 °C, 10 mm Hg at 20-25 °C')).toBe(100);
    expect(read('100 °C, 10 mm Hg (25 °C)')).toBe(100);
    expect(read('100 °C, 1 cm Hg vapor pressure')).toBe(100);
    expect(read('100 °C, 10 mm vapor pressure')).toBe(100);
    // (with no temperature it is the pressure it boiled at)
    expect(read('100 °C, 1 cm Hg')).toBe('100 at 1 cm Hg');
  });
  it('is told with another number after it', () => {
    expect(read('100 °C, 10 mm Hg at 25 °C, 20 mm Hg at 30 °C')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C (1999)')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C / 77 °F')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C, decomposes at 150 °C')).toBe(100);
    expect(read('100 °C, 10 mm Hg at 25 °C (1999), density 0.9')).toBe(100);
    expect(read('100 °C, 10 mm Hg (vapor pressure), flash point 20 °C')).toBe(100);
    // (another property of the vapor does not make the pressure the vapor's)
    expect(read('100 °C, 10 cm Hg, vapor density 3.2')).toBe('100 at 10 cm Hg');
    expect(read('100 °C, 10 cm Hg, vapor pressure 1 mm Hg at 25 °C')).toBe('100 at 10 cm Hg');
    expect(read('45 °C, 10 mm Hg (25 °C / 1 mm Hg)')).toBe('45 at 10 mm Hg');
    // (one with a pressure of its own is another boiling point)
    expect(read('80 °C, 100 mm Hg (approx. 25 °C) at 5 mm Hg')).not.toBe(80);
  });
  it('is no boiling point\'s pressure in the Physical Constants table either', () => {
    expect(cell('100 °C, 10 mm Hg at 25 °C')).toBe(100);
    expect(cell('100 °C, 10 mTorr (approx. 25 °C)')).toBe(100);
    expect(cell('100 °C, 10 mm Hg at 25 °C; 50 °C at 20 mm Hg')).toBe(100);
    // (what was left out is still in the note)
    expect(tempCell('100 °C, 10 mm Hg at 25 °C', 'bp')?.note).toBe('100 °C, 10 mm Hg at 25 °C');
    // (a colon gives the pressure to the next temperature)
    expect(cell('100 °C, 10 mm Hg: 50 °C')).toBe(100);
    expect(cell('100 °C, 10 mm Hg')).toBeGreaterThan(200);
  });
  it('does not take the second unit off the boiling point, nor does an amount', () => {
    expect(inOneUnit('100 °C; 212 °F, 10 mm Hg, 25 °C / 77 °F')).toBe('100 °C; 212 °F, 10 mm Hg, 25 °C / 77 °F');
    expect(inOneUnit('100 °C (212 °F), 2 x 100 mL')).toBe('100 °C (212 °F), 2 x 100 mL');
    // (another boiling point with its own pressure, and a power of ten that lost its raised digits, still do)
    expect(inOneUnit('100 °C (212 °F), 10 mm Hg, 150 °C / 302 °F at 50 mm Hg')).toBe('100 °C, 10 mm Hg, 150 °C at 50 mm Hg');
    expect(inOneUnit('100 °C (212 °F), 1.5 x 102 Pa')).toBe('100 °C, 1.5 x 102 Pa');
  });
  it('is not made of the boiling point\'s own pressure where another one can be the vapor\'s', () => {
    for (const t of ['100 °C, 10 cm Hg, vapor pressure <1 mm Hg at 25 °C', '100 °C, 10 cm Hg, vapor pressure ~1 mm Hg at 25 °C', '100 °C, 10 cm Hg, vapor pressure at 25 °C: 1 mm Hg', '100 °C, 10 cm Hg, vapor pressure .1 mm Hg', '100 °C, 10 cm Hg, vapor pressure not known', '100 °C, 10 cm Hg (25 °C: 0.1 mm Hg)', '100 °C, 10 cm Hg (25 °C): 0.1 mm Hg', '100 °C, 10 cm Hg (25 °C in high vacuum)', '100 °C, 10 cm Hg (25 °C under reduced pressure)', '100 °C, 10 cm Hg, 1 mm Hg at 25 °C',
      '100 °C, 10 cm Hg, vapor pressure, at 25 °C: 1 mm Hg', '100 °C, 10 cm Hg (vapor pressure at -10 °C: 1 mm Hg)', '100 °C, 10 cm Hg (25 °C) approx.0.1 mm Hg', '100 °C, 10 cm Hg (25 °C),0.1 mm Hg', '100 °C, 10 cm Hg (vapor pressure not known)', '100 °C, 10 cm Hg (vapor pressure), 5 mm Hg: 40 °C', '100 °C, 10 cm Hg at 25 °C, 100 mm Hg at 60 °C']) {
      expect(read(t), t).toBe('100 at 10 cm Hg');
      expect(cell(t), t).not.toBe(100);
    }
    expect(read('100 °C at 10 mm Hg, 1 mm Hg (vapor pressure, 25 °C)')).toBe('100 at 10 mm Hg');
    for (const t of ['100 °C, 10 mm Hg (vapor pressure measured at 25 °C)', '100 °C, 10 mm Hg (vapor pressure estimated at 25 °C)', '100 °C, 10 mm Hg (vapor pressure, approx. 25 °C)', '100 °C, 2 x 10-3 millibar at 25 °C', '100 °C, 10 mm Hg at 25 °c', '100 °C, 1.5 × 10⁻³ [mm Hg] at 25 °C', '100 °C,10 mm Hg: 50 °C', '100 °C, .5 mm Hg: 50 °C']) expect([read(t), cell(t)], t).toEqual([100, 100]);
    expect(cell('100 °C; 212 °F at 1 x 102 µm Hg')).not.toBe(100);
    expect(cell('80 °C at 100 mm Hg, 5 mm Hg at 25 °C / 302 °F')).toBe(150);
  });
});
