// Values read from text: what the outside review of the readers left (coordinators issue 2534). Every text here is made up for the test.
// Outside facts used:
// - TMS is at 0.00 ppm (G. R. Fulmer et al., Organometallics 2010, 29, 2176, Table 2).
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
  it('a short path or thin film still named after its pressure is no length', () => {
    for (const t of ['100 °C (10 mm, short path)', '100 °C (10 mm, thin film)', '100 °C (short path, 10 mm)', '100 °C (short-path still, 10 mm)']) expect([t, Math.round(readBoilingPoint([t])?.c ?? 0)]).toEqual([t, bp('100 °C (10 mm)')]);
    expect(readBoilingPoint(['100 °C (10 mm tube)'])?.c).toBe(100);
  });
  it('"no dec., sublimation or explosion" denies all three', () => {
    // (no source needed: what the sentence says)
    expect(deniedAt('no dec., sublimation or explosion below ')).toBe(true);
    expect(bp('no dec., sublimation or explosion below 150 °C')).toBeNull();
    expect(bp('dec., sublimation or explosion above 150 °C')).not.toBeNull();
    expect(deniedAt('no dec. or subl. below ')).toBe(true);
  });
});

describe('densities (coordinators issue 2534)', () => {
  // (hydrogen sulfide, hydrogen chloride and sulfur hexafluoride are gases at 0 °C and 1 atm: CRC Handbook of Chemistry and Physics, 97th edition, section 4)
  it('a density against another gas is a gas\'s', () => {
    for (const t of ['1.5, 20 °C (H2, 0 °C = 1)', '1.5 (H2S = 1)', '1.5 (HCl = 1)', '1.5 (HCl gas = 1)', '1.5 (SF6 = 1)', '1.5 (hydrogen chloride = 1)', '1.5, N2 = 1.', '1.5, HCl = 1 at 0 °C', '1.5, 20 °C [N2 = 1]', '1.5 (HCl (g) = 1)']) expect([t, readDensity([t]), densityCell(t)?.value ?? null]).toEqual([t, null, null]);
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
  it('TMS with its 0.00 in brackets is no shift of the list', () => {
    for (const t of [', referenced to TMS (0.00) 170.5, 21.0', ', referenced to DSS (0.000) 170.5, 21.0']) expect([t, carbons(t)]).toEqual([t, BOTH]);
  });
  it('a delay written before its word is no shift', () => {
    for (const t of [' δ 170.5, 21.0, 2.0 s delay', ' δ 170.5, 21.0, 2.0 sec. delay', ' δ 170.5, 21.0; 100 ms relaxation delay']) expect([t, carbons(t)]).toEqual([t, BOTH]);
  });
});
