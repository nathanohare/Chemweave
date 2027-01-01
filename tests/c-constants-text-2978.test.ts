// no source needed: made-up numbers, to see how a text is read.
// Boiling points and densities as sources write them (coordinators #2978). The numbers are made up: each test is of how a text is read, not of a compound.
import { describe, expect, it } from 'vitest';
import { readDensity } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { densityCell } from '../src/kb/compounds';

describe('a boiling point with a vapor pressure after it', () => {
  it('keeps its own pressure when the vapor pressure starts with its temperature', () => {
    for (const t of ['118 °C, 10 mm Hg, vapor pressure at 25 °C: 0.1 mm Hg', '118 °C, 10 mm Hg, vapor pressure (25 °C): 0.1 mm Hg', '118 °C, 10 mm Hg and vapour pressure at 77 °F is 0.1 mm Hg']) {
      expect(readBoilingPoint([t]), t).toMatchObject({ estimate: true, from: { c: 118, pressure: '10 mm Hg' } });
    }
    // (a pressure that is called the vapor's stays that)
    expect(readBoilingPoint(['245 °C, 10 mm Hg vapor pressure at 25 °C (1.3 kPa)'])).toEqual({ c: 245, estimate: false });
    // (with none of its own it is at normal pressure)
    expect(readBoilingPoint(['118 °C, vapor pressure at 25 °C: 0.1 mm Hg'])).toEqual({ c: 118, estimate: false });
  });
});

describe('a density', () => {
  const both = (t: string): unknown[] => [readDensity([t]), densityCell(t)?.value];
  it('with a space between its thousands is read whole', () => {
    for (const t of ['1 230 kg/m3', '1 230 kg/m³ at 20 °C', 'Density: 1 230 kg/m3']) expect(both(t), t).toEqual([1.23, 1.23]);
    expect(both('ca. 1 230 kg/m3')).toEqual([1.23, '~1.23']);
    for (const space of ['\u00a0', '\u2009', '\u202f']) expect(both(`1${space}230 kg/m3`)).toEqual([1.23, 1.23]);
    // (the temperature with no unit before one)
    for (const t of ['Density at 20 998 kg/m3', 'Density: 20 998 kg/m3', 'Density 20 998 kg/m3']) expect(readDensity([t]), t).toBe(0.998);
  });
  it('in kilograms per “cubic meters” is read', () => {
    for (const t of ['980 kg/cubic meters', '980 kg per cubic metres', '0.98 g/cubic centimeters']) expect(both(t), t).toEqual([0.98, 0.98]);
  });
});
