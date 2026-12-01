// The Analysis panel's and Lab Calculator's reading of PubChem's written-out values (src/chem/bench.ts):
// thousands, tolerances and gas densities, which the Knowledge Base's reader already handled
// (coordinators #564 follow-up). The texts are in the shapes PubChem's sources write; they test
// the reading, not chemistry.

import { describe, expect, it } from 'vitest';
import { readDensity, readTemperature } from '../src/chem/bench';

describe('bench readings', () => {
  it('reads a temperature with thousands commas whole', () => {
    expect(readTemperature(['2,550 °C'])).toBe(2550);
    expect(readTemperature(['1,538 °C (NTP, 1992)'])).toBe(1538);
  });

  it('reads the value, not its tolerance', () => {
    expect(readTemperature(['326 +/- 4 °C'])).toBe(326);
    expect(readTemperature(['-192.7 + or - 2 °C'])).toBe(-192.7);
    expect(readDensity(['1.21 +/- 0.01 g/cu cm'])).toBe(1.21);
  });

  it('takes no gas or vapor density as a liquid\'s', () => {
    expect(readDensity(['1.45(relative gas density)'])).toBeNull();
    expect(readDensity(['1.0493 at 0 °C/4 °C (air = 1)'])).toBeNull();
    expect(readDensity(['0.637 (GAS); 1.434 g/mL at 20 °C (LIQ)'])).toBe(1.434);
  });
});
