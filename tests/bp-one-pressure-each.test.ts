// Each boiling point read with the pressure it was measured at and no other, the same in the Analysis panel
// (readBoilingPoint) as in the Physical Constants table (tempCell).
import { describe, expect, it } from 'vitest';
import { onePressureEach, readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';

// (no source needed: every number is the example text's own, read back, its °C from K or °F, or the program's estimate of it at 1 atm)
/** What the panel and the table give: rounded, "est" when it is carried to 1 atm. */
const both = (t: string): string[] => {
  const b = readBoilingPoint([t]), c = tempCell(t, 'bp');
  return [b ? `${b.estimate ? 'est ' : ''}${Math.round(b.c)}` : 'none', c && c.value !== null ? `${c.estimate ? 'est ' : ''}${String(c.value).replace('~', '')}` : 'none'];
};
const twice = (s: string) => [s, s];
// (by hand from Clausius and Clapeyron with Trouton's rule, 88 J/(mol·K), Atkins, Physical Chemistry: Tb = T(1 + L/(10.58 + 0.61 L)), L = ln(760/10) = 4.331)
const AT_10: Record<number, number> = { 65: 176, 80: 196, 100: 222, 118: 246, 120: 249, 200: 355 };
const at10 = (c: number) => twice(`est ${AT_10[c]}`);

describe('A boiling point and its pressure', () => {
  it('written "bp 10-3" after it or before "ca." is not one at normal pressure', () => {
    for (const t of ['65 °C (bp 10-3)', '65 °C [bp10-3]', '65 °C (bp 10^-3)', '65 °C (bp 1x10-3)', '65 °C, bp 10-3', 'bp10-3 ca. 120 °C', 'bp10-3 ~120 °C', 'bp10-3 about 120 °C', 'bp 10-3 mm Hg ca. 65 °C']) expect(both(t), t).toEqual(twice('none'));
    expect(both('65 °C (bp10)')).toEqual(at10(65));
    expect(both('bp10 ca. 120 °C')).toEqual(at10(120));
    // (a range of pressures is one, and a boiling point in brackets is no pressure)
    expect(both('65 °C (bp 100 °C)')[0]).toBe('65');
  });

  it('is not another temperature’s, after the size of the apparatus or without it', () => {
    for (const t of ['100 °C (2 mm × 5 mm), 10 mm Hg: 50 °C', '100 °C, 10 mm Hg: 50 °C', '100 °C (212 °F), 10 mm Hg: 50 °C', '100 °C, capillary 3 mm, 10 mm Hg: 50 °C', '100 °C, 10 mm of mercury: 50 °C', '100 °C, at 10 mm Hg: 50 °C', '100 °C, 10 mm Hg pressure: 50 °C', '50 °C at 10 mm Hg, 1,013 hPa: 100 °C']) expect(both(t), t).toEqual(twice('100'));
    expect(both('100 °C (2 mm × 5 mm) at 10 mm Hg')).toEqual(at10(100));
    // (a pressure in brackets or after a period with no temperature after it is still the boiling point's)
    for (const t of ['100 °C (10 mm Hg)', '100 °C/10 mm Hg at 25 °C']) expect(both(t), t).toEqual(at10(100));
    expect(both('100 °C at ca. 10 mm Hg at 20 °C')[0]).toBe('est 222');
    expect(both('150 °C/0.5 mm Hg (rt)')).toEqual(twice('none'));
    for (const t of ['118 °C, 10 mm Hg, VP 0.1 mm Hg', '118 °C at 10 mm Hg (VP 0.1 mm Hg)', '118 °C at 10 mm Hg, VP 0.1 mm Hg at 20 °C']) expect(both(t)[0], t).toBe('est 246');
    // (a comma for thousands is no decimal one: 1,112 °F is 600 °C)
    expect(both('600 °C, 10 mm Hg (1,112 °F)')[0]).toMatch(/^est /);
    expect(both('118 °C (10 mm Hg), 1 mm Hg at 20 °C')).toEqual(at10(118));
  });

  it('is not one after a semicolon where the first has its own', () => {
    for (const t of ['50 °C at 10 mm Hg; 760 mm Hg; 100 °C; 210 °F at 695 mm Hg', '760 mm Hg: 100 °C (212 °F); 373 K at 10 mm Hg', '760 mm Hg; 100 °C (212 °F); 373 K at 10 mm Hg', 'BP: 760 mm Hg; 100 °C (212 °F); 373 K at 10 mm Hg']) expect(both(t), t).toEqual(twice('100'));
    // (a pressure in powers of ten: 10⁵ Pa is 750 mmHg, NIST SP 811)
    for (const p of ['10⁵ Pa', '1.0×10⁵ Pa', '10^5 Pa']) for (const s of [':', ';']) expect(both(`${p}${s} 100 °C; 212 °F at 10 mm Hg`)[0], p + s).toBe('100');
    for (const p of ['Pressure: 760 mm Hg', 'at 760 mm Hg', '@ 760 mm Hg', 'BP at 760 mm Hg', 'Atmospheric pressure: 760 mm Hg', 'b.p. (760 mm Hg)']) expect(both(`${p}; 100 °C; 212 °F at 10 mm Hg`)[0], p).toBe('100');
    // (still the same temperature again, and a semicolon in a bracket)
    for (const t of ['100 °C; 212 °F at 10 mm Hg', '100 °C (212 °F); 373 K at 10 mm Hg']) expect(both(t), t).toEqual(at10(100));
    expect(both('353.2 K (176 °F; 80 °C) at 10 mm Hg')).toEqual(at10(80));
  });

  it('is not a vapor pressure, in any unit or form', () => {
    for (const p of ['10 mTorr', '1 cm Hg', '0.4 in. Hg', '10 microns', '1.5X10-3 mm Hg', '1.5×10⁻³ mm Hg', '10-12 mm Hg', '10 to 12 Torr', '0.01 atmospheres', '<10 mm Hg', 'ca. 10 mm Hg']) {
      expect(both(`100 °C, ${p} at 25 °C`), p).toEqual(twice('100'));
      expect(both(`100 °C, ${p} (approx. 25 °C)`), p).toEqual(twice('100'));
    }
    // (after another number, and below room temperature)
    for (const t of ['100 °C, sample 2, 10 mm Hg at 25 °C', '100 °C at 760, 10 mm Hg at 25 °C', '100 °C, 40 mm Hg @ 5 °C', '100 °C, 40 mm Hg at -20 °C', '100 °C, 4 mm Hg (−20 °C)', '100 °C, 10 mm Hg at –20 °C', '100 °C, 10 mm Hg at minus 20 °C', '100 °C, 10 mm Hg at - 20 °C', '100 °C, 10 mm Hg at 25,0 °C', '100 °C. 40 mm Hg at -20 °C', '100 °C (40 mm Hg at -20 °C)', '100 °C (VP 40 mm Hg at -20 °C)', '100 °C, VP 40 mm Hg at -20 °C', '100 °C, v.p. 40 mm Hg at 20 °C', '100 °C, VP < 40 mm Hg at -20 °C', '100 °C, 1 333 Pa at 25 °C']) expect(both(t), t).toEqual(twice('100'));
    // (the source's text stays behind the "i")
    expect(tempCell('100 °C, 10 mTorr at 25 °C', 'bp')?.note).toContain('10 mTorr');
  });

  it('is not a vapor pressure with other numbers after it', () => {
    for (const t of ['100 °C, 10 mm Hg at 25 °C, 20 mm Hg at 30 °C', '100 °C, 10 mm Hg at 25 °C (1999)', '100 °C, 10 mm Hg at 25 °C (77 °F), 20 mm Hg at 30 °C', '100 °C, 10 mm Hg at room temperature']) expect(both(t), t).toEqual(twice('100'));
    // (a lower boiling point with its own pressure is one)
    expect(both('118 °C at 10 mm Hg, 1 mm Hg at 20 °C')).toEqual(at10(118));
    // (nor is a second pressure at a temperature above the boiling point a vapor's)
    expect(onePressureEach('100 °C, 10 mm Hg at 25 °C, 5 mm Hg at 120 °C')).toContain('5 mm Hg at 120 °C');
  });

  it('in K or °F is kept where a later one in °C has a pressure of its own', () => {
    for (const t of ['473.15 K; 205 °C at 10 mm Hg', '473.15 K, 205 °C at 10 mm Hg', '392 °F; 205 °C at 10 mm Hg', '392 °F, 195 °C, 1X10-3 mm Hg', '473.15 K at 760 mm Hg; 205 °C, 5 mm pressure']) expect(both(t), t).toEqual(twice('200'));
    expect(both('473.15 K at 10 mm Hg (200 °C)')).toEqual(at10(200));
  });
});

describe('a pressure that isn\'t the boiling point\'s', () => {
  it('is left out where it is said to be a vapor pressure, whatever its unit', () => {
    // (no source needed: made-up texts, read or not)
    for (const t of ['100 °C (10 mm Hg vapor pressure)', '100 °C, 10 cm Hg (vapor pressure)']) expect(tempCell(t, 'bp')?.value, t).toBe(100);
    // (a vapor density is none, and a vapor pressure with a value of its own leaves the boiling point's)
    for (const t of ['vapor density 3.5', 'vapor pressure 0.1 mm Hg', 'vapor pressure: 0.1 mm Hg at 25 °C', 'vapor pressure is <0.1 mm Hg']) for (const both of [`100 °C, 10 mm Hg, ${t}`, `100 °C (10 mm Hg, ${t})`]) {
      const want = readBoilingPoint(['100 °C at 10 mm Hg'])!;
      expect(readBoilingPoint([both]), both).toMatchObject({ estimate: true });
      expect(readBoilingPoint([both])!.c, both).toBeCloseTo(want.c, 5);
      expect(tempCell(both, 'bp')?.value, both).toBe(Math.round(want.c));
    }
    for (const p of ['10 mm Hg', '10 cm Hg', '10 mTorr', '0.4 in. Hg', '10 microns', '10 to 12 mm Hg', '1.2x10^-3 mm Hg']) expect(readBoilingPoint([`100 °C, ${p} (vapor pressure)`]), p).toEqual({ c: 100, estimate: false });
    expect(readBoilingPoint(['100 °C at 10 cm Hg'])?.estimate).toBe(true);
  });
});
