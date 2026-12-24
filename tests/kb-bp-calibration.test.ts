// The boiling point estimate's fitted constant (src/kb/compounds.ts, BP_ENTROPY_SLOPE) is the one
// scripts/kb/calibrate-bp-estimate.mjs fits on the shipped data: if the data are rebuilt, the two
// can't drift apart unnoticed.

import { describe, expect, it } from 'vitest';
import { BP_ENTROPY_SLOPE } from '../src/kb/compounds';
// @ts-expect-error: a plain script, without types
import { extract, fitSlope } from '../scripts/kb/calibrate-bp-estimate.mjs';

describe('boiling point estimate calibration', () => {
  it('uses the slope the calibration script fits', () => {
    const { compounds } = extract();
    expect(compounds.length).toBeGreaterThanOrEqual(10);
    expect(Math.abs(fitSlope(compounds) - BP_ENTROPY_SLOPE)).toBeLessThan(0.02);
  });
});

describe('a boiling point its source says it decomposes at', () => {
  it('is left out of the estimate\'s calibration, "dec." too', () => {
    // (phenylhydrazine's record in the shipped data: "243.5 °C, decomp (760 mm Hg); 173.5 °C at 100 mm Hg; …")
    expect(extract().dropped.join(' ')).toContain('Phenylhydrazine');
    expect(extract().compounds.map((c: { name: string }) => c.name)).not.toContain('Phenylhydrazine');
    expect(Math.abs(fitSlope(extract().compounds) - BP_ENTROPY_SLOPE)).toBeLessThan(0.02);
  });
});

