// The Analysis panel's and Lab Calculator's reading of PubChem's written-out values (src/chem/bench.ts):
// thousands, tolerances and gas densities, which the Knowledge Base's reader already handled
// (follow-up to the Physical Constants value notes). The texts are in the shapes PubChem's sources
// write; they test the reading, not chemistry.

import { describe, expect, it } from 'vitest';
import { readDensity, readPressure, readTemperature } from '../src/chem/bench';

describe('bench readings', () => {
  it('reads a temperature with thousands commas whole', () => {
    expect(readTemperature(['2,550 °C'])).toBe(2550);
    expect(readTemperature(['1,538 °C (NTP, 1992)'])).toBe(1538);
    // a range or a tolerance: the first number, with its thousands
    expect(readTemperature(['1,000-1,100 °C'])).toBe(1000);
    expect(readTemperature(['2,550 to 2,600 °C'])).toBe(2550);
    expect(readTemperature(['2,550 +/- 1,000 °C'])).toBe(2550);
    // a number after a word's comma is still read; a decimal comma is not read at all
    expect(readTemperature(['Decomp,250 °C'])).toBe(250);
    expect(readTemperature(['78,5 °C'])).toBeNull();
  });

  it('reads the value, not its tolerance', () => {
    expect(readTemperature(['326 +/- 4 °C'])).toBe(326);
    expect(readTemperature(['326 +- 4 °C'])).toBe(326);
    expect(readTemperature(['326 +-4 °C'])).toBe(326);
    expect(readDensity(['1.21 +- 0.01 g/mL'])).toBe(1.21);
    expect(readTemperature(['326 plus or minus 4 °C'])).toBe(326);
    expect(readTemperature(['-192.7 + or - 2 °C'])).toBe(-192.7);
    expect(readDensity(['1.21 +/- 0.01 g/cu cm'])).toBe(1.21);
    expect(readPressure(['101.3 +/- 1 kPa'])).toBeCloseTo(101.3, 6);
  });

  it('reads a vapor pressure or a density with thousands commas whole', () => {
    expect(readPressure(['1,520 mm Hg'])).toBeCloseTo(1520 * 0.133322, 6);
    expect(readPressure(['1,013 hPa'])).toBeCloseTo(101.3, 6);
    expect(readDensity(['1,050 kg/m3'])).toBeCloseTo(1.05, 6);
  });

  it('reads millipascals apart from megapascals', () => {
    expect(readPressure(['VP: 4.5 mPa at 25 °C'])).toBeCloseTo(4.5e-6, 12);
    expect(readPressure(['Vapor pressure = 48,000 mPa (0.36 mm Hg) at 25 °C'])).toBeCloseTo(0.048, 9);
    expect(readPressure(['1.2 MPa'])).toBeCloseTo(1200, 6);
  });

  it('reads a density written as a number with its temperature, a range, or in kg/L or g/cu-cm', () => {
    expect(readDensity(['0.8098 at 20 °C/4 °C'])).toBe(0.8098);
    expect(readDensity(['0.885 to 0.9108 (USCG, 1999)'])).toBe(0.885);
    expect(readDensity(['0.96 kg/l'])).toBe(0.96);
    expect(readDensity(['3.15 g/cu-cm'])).toBe(3.15);
    expect(readDensity(['1.447 gm/cu cm'])).toBe(1.447);
  });

  it('takes no gas or vapor density as a liquid\'s', () => {
    expect(readDensity(['1.45(relative gas density)'])).toBeNull();
    expect(readDensity(['1.0493 at 0 °C/4 °C (air = 1)'])).toBeNull();
    expect(readDensity(['2.898 g/L'])).toBeNull();
    expect(readDensity(['1.2 kg/m3'])).toBeNull();
    expect(readDensity(['3.2 (VAPOR)'])).toBeNull();
    expect(readDensity(['1.2 (cold gas)'])).toBeNull();
    expect(readDensity(['3.4 (vs air)'])).toBeNull();
    expect(readDensity(['Specific gravity (vapor) 2.5'])).toBeNull();
    expect(readDensity(['Vapor density: 2.5'])).toBeNull();
    expect(readDensity(['0.5 g/cm3 (vapor)'])).toBeNull();
    expect(readDensity(['0.5 g/mL (gaseous)'])).toBeNull();
  });

  it('finds a liquid\'s density written beside a gas\'s', () => {
    expect(readDensity(['0.637 (GAS); 1.434 @ 20 °C (LIQ)'])).toBe(1.434);
    expect(readDensity(['Liquid density (174 K): 1.274 g/cu cm. Vapor density (25 °C, 1 atm): 2.849 g/L'])).toBe(1.274);
    expect(readDensity(['Liquid: 0.79 g/mL, vapor density 2.0 (air = 1)'])).toBe(0.79);
    expect(readDensity(['Density of liquefied gas: 0.61 g/cm3'])).toBe(0.61);
    expect(readDensity(['1.2 g/cm3 (Gas Chromatography grade)'])).toBe(1.2);
    expect(readDensity(['1.05 g/mL at 25 °C (vapor density 3.2, air = 1)'])).toBe(1.05);
  });

  it('reads no percentage or other quantity as a bare density', () => {
    expect(readDensity(['Density @ 17.5 °C: 5% solution, 1.0407; 10% solution, 1.0834'])).not.toBe(10);
    expect(readDensity(['Colorless liquid; 5 mL ampules'])).toBeNull();
    expect(readDensity(['Decomposes; 2.5 % w/v'])).toBeNull();
    expect(readDensity(['1.2 mg/mL'])).toBeNull();
    expect(readDensity(['0.98'])).toBe(0.98);
    expect(readDensity(['0.98 at 20 °C/4 °C'])).toBe(0.98);
  });
});
