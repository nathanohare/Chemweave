// "bp10-3" is 10⁻³ mmHg with its raised digits lost, not 10 mmHg: no boiling point at 1 atm is
// estimated from it. The temperatures are input text only; no compound's value is asserted.
import { describe, expect, it } from 'vitest';
import { normalBoilingText, readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';

const panel = (s: string) => readBoilingPoint([s])?.c ?? null;
const table = (s: string) => tempCell(s, 'bp')?.value ?? null;
const both = (s: string) => [s, panel(s), table(s)];

describe('A power of ten written against "bp"', () => {
  it('is not read as a pressure or a normal boiling point when its raised digits were lost', () => {
    for (const s of ['bp10-3 120 °C', 'b.p.10-3 120 °C', 'b.p.10-3: 120 °C', 'bp10–3 120 °C', 'bp10−3 120 °C', 'bp10 -3 120 °C', 'bp10-4 120 °C', 'bp10-3 120-122 °C', 'bp10-3 248 °F (120 °C)']) {
      expect(both(s)).toEqual([s, null, null]);
    }
  });

  it('is not read as a normal boiling point when the power is written out', () => {
    for (const s of ['bp10⁻³ 120 °C', 'bp 10⁻³ 120 °C', 'bp₁₀₋₃ 120 °C', 'bp10^-3 120 °C', 'bp1x10-3 120 °C', 'bp 1 × 10⁻³ 120 °C', 'bp1.0x10-3 120 °C', 'bp2x10+1 120 °C', 'bp10⁻³ mm Hg 120 °C', 'bp10⁻³ Torr: 120 °C']) {
      expect(both(s)).toEqual([s, null, null]);
    }
  });

  it('leaves a subscript pressure or range, and another value in the same text, as they were', () => {
    for (const s of ['bp10 120 °C', 'bp10-12 120 °C', 'b.p.10–12: 120 °C', 'bp₁₀ 120 °C']) {
      expect([s, panel(s)]).toEqual([s, panel('120 °C at 10 mm Hg')]);
      expect([s, table(s)]).toEqual([s, table('120 °C at 10 mm Hg')]);
    }
    for (const s of ['bp760 100 °C; bp10-3 20 °C', 'bp10-3 20 °C; bp760 100 °C']) expect(both(s)).toEqual([s, 100, 100]);
    expect(normalBoilingText(['bp10-3 20 °C', '100 °C'])).toBe('100 °C');
  });

  it('is not read when its minus and digits are of different kinds, or a space follows "bp"', () => {
    for (const s of ['bp10-³ 120 °C', 'bp10−³ 120 °C', 'bp10⁻3 120 °C', 'bp10¯³ 120 °C', 'bp10—3 120 °C', 'bp 10-3 120 °C', 'b.p. 10-3 120 °C', 'bp 10—3: 120 °C', 'bp1x10-³ 120 °C', 'bp1x10—3 120 °C']) {
      expect(both(s)).toEqual([s, null, null]);
    }
  });

  it('is told only by a 10 and a small whole number: other falling ranges are read by their first pressure', () => {
    for (const [s, at] of [['bp15-12 120 °C', '15'], ['bp12-10 120 °C', '12'], ['bp20-1 120 °C', '20'], ['bp100-50 120 °C', '100'], ['bp760-3 100 °C', '760']]) {
      const same = `${s.slice(-6)} at ${at} mm Hg`;
      expect([s, panel(s), table(s)]).toEqual([s, panel(same), table(same)]);
      expect(panel(s)).not.toBeNull();
    }
  });
});
