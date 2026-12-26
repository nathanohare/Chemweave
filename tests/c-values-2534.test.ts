// Values read from text: what the outside review of the readers left (coordinators issue 2534). Every text here is made up for the test.
// Outside facts used:
// - Water boils at 100 °C, 212 °F or 373.15 K, at 760 mmHg (NIST Chemistry WebBook, water). At 10 mmHg a liquid that boils at 100 °C boils
//   far higher at 760 mmHg (Clausius–Clapeyron), so 100 °C is never its normal boiling point.
// - A vapor pressure is a property of its own, not the pressure a boiling point was measured at (IUPAC Gold Book, "saturation vapour pressure").
// - CDCl3 is at 77.16 ppm in 13C, TMS at 0.00 ppm (G. R. Fulmer et al., Organometallics 2010, 29, 2176, Table 2).
import { describe, expect, it } from 'vitest';
import { readDensity } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { parsePeakReport } from '../src/chem/nmr/check';
import { deniedAt } from '../src/chem/source-values';
import { densityCell, tempCell } from '../src/kb/compounds';
import { parseEe } from '../src/si/si-import';
import { peaks } from '../src/si/nmr';

const bp = (t: string): unknown => tempCell(t, 'bp')?.value;
/** The 13C shifts Check NMR Data and the SI Project read after a header. */
const carbons = (t: string): number[][] => [parsePeakReport(`13C NMR (101 MHz, CDCl3)${t}`).lists.flatMap((l) => l.peaks.map((p) => p.value)), peaks(`13C NMR (101 MHz, CDCl3)${t}`).map((p) => p.shift)];
const BOTH = [[170.5, 21], [170.5, 21]];

describe('boiling points (coordinators issue 2534)', () => {
  it('a pressure after the same temperature in two units is of both, however they are parted', () => {
    const same = bp('100 °C (212 °F) at 10 mm Hg');
    expect(same).toBeGreaterThan(200);
    for (const t of ['100 °C (212 °F), (10 mm Hg)', '100 °C, 212 °F, (10 mm Hg)', '100 °C or 212 °F (10 mm Hg)', '100 °C or 212 °F, 10 mm Hg', '100 °C; 212 °F (10 mm Hg)', '212 °F; 100 °C at 10 mm Hg']) {
      expect([t, bp(t)]).toEqual([t, same]);
      expect([t, Math.round(readBoilingPoint([t])!.c)]).toEqual([t, same]);
    }
    // (a gauge pressure is not the one it boiled at, so no value is given)
    expect(bp('100 °C or 212 °F (5 psig)')).toBeNull();
    // (two readings stay two: the first is at normal pressure)
    expect(bp('100 °C; 50 °C (10 mm Hg)')).toBe(100);
    expect(bp('100 °C or 212 °F')).toBe(100);
    // (a range and one temperature are two readings: 211 °F is 99.4 °C)
    expect(bp('99–100 °C; 211 °F (690 mm Hg)')).toBe(bp('99–100 °C'));
  });
  it('a short path or thin film still named after its pressure is no length', () => {
    for (const t of ['100 °C (10 mm, short path)', '100 °C (10 mm, thin film)', '100 °C (short path, 10 mm)']) expect([t, Math.round(readBoilingPoint([t])?.c ?? 0)]).toEqual([t, bp('100 °C (10 mm)')]);
    expect(readBoilingPoint(['100 °C (10 mm tube)'])?.c).toBe(100);
  });
  it('a vapor pressure in cm Hg or in. Hg beside a boiling point is not its pressure', () => {
    for (const t of ['100 °C, 2 cm Hg vapor pressure', '100 °C, 0.8 in. Hg vapor pressure', '100 °C, 20 mm Hg vapor pressure', '100 °C, (20 mm Hg) (vapor pressure)', '100 °C, (20 mm Hg vapor pressure)']) expect([t, bp(t), readBoilingPoint([t])?.c]).toEqual([t, 100, 100]);
    expect(bp('100 °C, 2 cm Hg')).toBeGreaterThan(150);
  });
  it('"no dec., sublimation or explosion" denies all three', () => {
    // (no source needed: what the sentence says)
    expect(deniedAt('no dec., sublimation or explosion below ')).toBe(true);
    expect(bp('no dec., sublimation or explosion below 150 °C')).toBeNull();
    expect(bp('dec., sublimation or explosion above 150 °C')).not.toBeNull();
  });
});

describe('densities (coordinators issue 2534)', () => {
  // (hydrogen sulfide, hydrogen chloride and sulfur hexafluoride are gases at 0 °C and 1 atm: CRC Handbook of Chemistry and Physics, 97th edition, section 4)
  it('a density against another gas is a gas\'s', () => {
    for (const t of ['1.5, 20 °C (H2, 0 °C = 1)', '1.5 (H2S = 1)', '1.5 (HCl = 1)', '1.5 (HCl gas = 1)', '1.5 (SF6 = 1)', '1.5 (hydrogen chloride = 1)', '1.5, N2 = 1.', '1.5, HCl = 1 at 0 °C']) expect([t, readDensity([t]), densityCell(t)?.value ?? null]).toEqual([t, null, null]);
    // (a pressure is no density of a gas)
    expect(densityCell('0.98 (HCl = 1 atm)')?.value).toBe(0.98);
    expect([readDensity(['0.98 (water = 1)']), densityCell('0.98 (water = 1)')?.value]).toEqual([0.98, 0.98]);
  });
  it('the Lab Calculator reads the density of a liquid below zero or against water at 15.56 °C', () => {
    // (specific gravity 60/60 °F is 15.56/15.56 °C: ASTM D1298)
    for (const t of ['Density (liquid, -20/4): 0.98', 'Density (liquid, 20/15.56): 0.98']) expect([t, readDensity([t])]).toEqual([t, 0.98]);
  });
});

describe('ee (coordinators issue 2534)', () => {
  it('the ee before or after a recrystallization is no eluent', () => {
    const read = parseEe('ee = 90% before recrystallization, 97% after; 99% ee.');
    expect([read.value, read.eluent]).toEqual(['99% ee', undefined]);
    expect(parseEe('ee = 90% prior to recrystallization, 97% after; 99% ee.').eluent).toBeUndefined();
    expect(parseEe('99% ee (HPLC, Chiralpak IA, 5% iPrOH in hexane)').eluent).toBe('5% iPrOH in hexane');
  });
});

describe('NMR reports (coordinators issue 2534)', () => {
  it('a reference\'s shift after its own δ is no shift of the list', () => {
    for (const t of [' ref. δ 77.16; δ 170.5, 21.0', ' reference: δ 77.16, δ 170.5, 21.0', ', ref. CDCl3 δ 77.16; 170.5, 21.0', ' δ 170.5, 21.0, ref. δ 77.16']) expect([t, carbons(t)]).toEqual([t, BOTH]);
    // (a δ after "reference" that starts the list stays)
    for (const t of [' reference δ 170.5, 21.0', ', TMS as reference: δ 170.5, 21.0', ', TMS ref. δ 170.5, 21.0']) expect([t, carbons(t)]).toEqual([t, BOTH]);
    for (const t of [' TMS as internal reference: δ 170.5; 128.4; 21.0', ' referenced to CDCl3, δ 170.5; 128.4; 21.0', ' TMS reference, δ 170.5; δ 128.4; δ 21.0']) expect([t, carbons(t)[0]?.[0], carbons(t)[1]?.[0]]).toEqual([t, 170.5, 170.5]);
  });
  it('a shift that only starts like the reference, or is another nucleus\'s, stays', () => {
    // (no source needed: each number is written in the report; 7.26 is CHCl3's in 1H, not in 13C: Fulmer 2010, Table 1)
    const silane = '1H NMR (400 MHz, CDCl3), referenced to TMS: δ 0.08 (s, 9H), 7.30 (m, 5H)';
    expect([parsePeakReport(silane).lists.flatMap((l) => l.peaks.map((p) => p.value)), peaks(silane).map((p) => p.shift)]).toEqual([[0.08, 7.3], [0.08, 7.3]]);
    expect(carbons(', referenced to CDCl3, δ 7.26, 4.10').map((l) => l[0])).toEqual([7.26, 7.26]);
  });
  it('TMS with its 0.00 in brackets is no shift of the list', () => {
    for (const t of [', referenced to TMS (0.00) 170.5, 21.0', ', referenced to DSS (0.000) 170.5, 21.0']) expect([t, carbons(t)]).toEqual([t, BOTH]);
  });
  it('a delay written before its word is no shift', () => {
    for (const t of [' δ 170.5, 21.0, 2.0 s delay', ' δ 170.5, 21.0; 100 ms relaxation delay']) expect([t, carbons(t)]).toEqual([t, BOTH]);
  });
  it('a list after "product" in small letters is read whole', () => {
    // (no source needed: made-up shifts, the same list as after "Product")
    expect(carbons(' δ product 28, 21, 14.5')).toEqual(carbons(' δ Product 28, 21, 14.5'));
    expect(carbons(': product 28, 21, 14.5')[0]).toEqual([28, 21, 14.5]);
    // (a compound's number later in the text is no shift)
    for (const t of [' δ 170.5, 21.0; from compound 3, 25 mg', ' δ 170.5, 21.0. Spectra of compound 12, 13 and 14 are in the SI.']) expect([t, carbons(t)[0]]).toEqual([t, BOTH[0]]);
  });
});
