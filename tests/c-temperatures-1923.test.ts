// Issue #1923: what a compound does at a temperature its source gives (decomposes, sublimes, explodes), a minus sign
// written apart from its number, and the condition a value was measured at. The texts of the compounds named are those of
// their PubChem records, as bundled in src/kb/compounds-data.json and compounds-extra.json; the others are in their wording.
import { describe, expect, it } from 'vitest';
import { readFlashPoint, readMeltingPoint, readRefractiveIndex, readTemperature } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { densityCell, tempCell } from '../src/kb/compounds';
import { ribbonRow } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('what happens at a temperature', () => {
  it('takes the temperature a compound melts at before one it only decomposes at', () => {
    // lithium amide
    expect(readMeltingPoint(['Starts to decompose at 320 °C and melts at 375 °C'])).toEqual({ c: 375 });
    expect(readMeltingPoint(['Decomposes at 250 °C', '240 °C'])).toEqual({ c: 240 });
    expect(readMeltingPoint(['Sublimes at 210 °C giving a stable form with melting point 258 to 265 °C (dec)'])).toEqual({ c: 258, how: 'decomposes' });
  });
  it('says so where a melting point is a decomposition or sublimation temperature', () => {
    expect(readMeltingPoint(['Decomposes at 250 °C'])).toEqual({ c: 250, how: 'decomposes' });
    expect(readMeltingPoint(['250 °C (482 °F) (decomposes)'])).toEqual({ c: 250, how: 'decomposes' });
    expect(readMeltingPoint(['Sublimes at about 260 °C without melting and with partial decomposition'])).toEqual({ c: 260, how: 'sublimes' });
    expect(readMeltingPoint(['188 °C, decomposes. The specific rotation is +6.7 deg at 25 °C'])).toEqual({ c: 188, how: 'decomposes' });
    expect(readMeltingPoint(['100 °C; decomposes'])).toEqual({ c: 100, how: 'decomposes' });
    // (a temperature of its own for the decomposition, none, or another property's)
    for (const t of ['60 °C; decomposes at 100-200 °C', '60 °C (sublimes at 35 °C/0.15 mm Hg)', '60 °C, decomposes above 200 °C', '60 °C without decomposition', '60 °C']) expect(readMeltingPoint([t]), t).toEqual({ c: 60 });
    expect(readMeltingPoint(['Decomposes at 200 °C; density 1.2 at 20 °C'])).toEqual({ c: 200, how: 'decomposes' });
    expect(readMeltingPoint(['Decomposes at 392 °F (200 °C)'])!.c).toBeCloseTo(200, 1);
    expect(readMeltingPoint(['Decomposes'])).toBeNull();
    // (the melting point of what it turns into is not its own)
    expect(readMeltingPoint(['Decomposes at 250 °C to the oxide, which melts at 2000 °C'])).toEqual({ c: 250, how: 'decomposes' });
    expect(readMeltingPoint(['100 °C (sublimes)', 'Melts at 200 °C'])).toEqual({ c: 200 });
    expect(readMeltingPoint(['160-161 °C; decomposes slowly at melting point'])).toEqual({ c: 160, how: 'decomposes' });
  });
  it('makes no mark of a change that is denied, has its own temperature or names a hazard', () => {
    // (it is not said to melt or boil there either)
    expect([readMeltingPoint(['Does not decompose below 300 °C']), readBoilingPoint(['Does not decompose below 300 °C'])]).toEqual([null, null]);
    for (const t of ['Melts without appreciable decomposition at 300 °C', '300 °C, decomposes when heated above 350 °C', '300 °C (decomposes at 200-250 °C)',
      '300 °C (decomposition temperature 350 °C)', '300 °C, sublimes readily at room temperature', '300 °C (sublimes in vacuo)', '300 °C (explosive)', '300 °C, decomposes at higher temperatures']) {
      expect(readMeltingPoint([t]), t).toEqual({ c: 300 });
      if (/^Melts|vacuo/.test(t)) continue; // (not said to boil there, or under vacuum)
      expect(readBoilingPoint([t]), t).toMatchObject({ c: 300, estimate: false });
      expect(readBoilingPoint([t]), t).not.toHaveProperty('how');
    }
  });
  it('says so where a boiling point is a decomposition, explosion or sublimation temperature', () => {
    expect(readBoilingPoint(['Decomposes at 250 °C'])).toEqual({ c: 250, estimate: false, how: 'decomposes' });
    expect(readBoilingPoint(['Explodes at 120 °C'])).toEqual({ c: 120, estimate: false, how: 'explodes' });
    expect(readBoilingPoint(['Sublimes at 100 °C'])).toEqual({ c: 100, estimate: false, how: 'sublimes' });
    expect(readBoilingPoint(['-78.464 °C (sublimes)'])).toEqual({ c: -78.464, estimate: false, how: 'sublimes' });
    expect(readBoilingPoint(['599 °F at 760 mmHg (sublimes)'])).toMatchObject({ estimate: false, how: 'sublimes' });
    expect(readBoilingPoint(['Sublimes at 100 °C', '250 °C'])).toEqual({ c: 250, estimate: false });
    expect(readBoilingPoint(['245.5 °C at 760 mm Hg; sublimes'])).toEqual({ c: 245.5, estimate: false });
    expect(readBoilingPoint(['100 °C (sublimes)', '250 °C'])).toEqual({ c: 250, estimate: false });
    expect(readBoilingPoint(['DECOMP @ 120 °C'])).toEqual({ c: 120, estimate: false, how: 'decomposes' });
    // malic acid: a range it decomposes in
    expect(readBoilingPoint(['Decomposes at >225 °C and <235 °C (BP not determinable)'])).toEqual({ c: 225, estimate: false, how: 'decomposes' });
    // carbon: the triple point is no boiling point
    expect(readBoilingPoint(['Sublimes at 3642 °C; triple point (graphite-liquid-gas), 4492 °C at a pressure of 101.325 kPa'])).toEqual({ c: 3642, estimate: false, how: 'sublimes' });
    // phenylhydrazine boils at 243.5 °C with decomposition
    expect(readBoilingPoint(['243.5 °C, decomp (760 mm Hg); 173.5 °C at 100 mm Hg'])).toEqual({ c: 243.5, estimate: false, how: 'decomposes' });
  });
  it('works out no boiling point from a sublimation temperature under vacuum', () => {
    expect(readBoilingPoint(['Sublimes at 100 °C at 10 mm Hg'])).toBeNull();
    expect(tempCell('Sublimes at 100 °C at 10 mm Hg', 'bp')?.value).toBeNull();
    // (it doesn't keep one from being worked out from where it boils)
    expect(readBoilingPoint(['Sublimes at 100 °C', '118 °C at 10 mm Hg'])).toMatchObject({ estimate: true, from: { c: 118 } });
    expect(tempCell('100 °C at 10 mm Hg', 'bp')?.estimate).toBe(true);
  });
  it('is written after the value', () => {
    const r = { mw: 100 } as FragmentResult;
    const row = (k: 'mp' | 'bp', how?: 'decomposes' | 'sublimes') => ribbonRow(k, r, '[M+H]+', DEFAULT_ANALYSIS, { [k]: { v: 250, measured: true, how } })!.value;
    expect(row('mp', 'decomposes')).toBe(`${row('mp')} (dec.)`);
    expect(row('bp', 'sublimes')).toBe(`${row('bp')} (sublimes)`);
  });
});

describe('Physical Constants and the Analysis panel', () => {
  it('take the same temperature', () => {
    // gallic acid, lithium amide, phenylhydrazine
    for (const t of ['Sublimes at 210 °C giving a stable form with melting point 258 °C (dec)', 'Starts to decompose at 320 °C and melts at 375 °C', '250 °C (decomposes)']) expect(tempCell(t)?.value, t).toBe(readMeltingPoint([t])!.c);
    for (const t of ['243.5 °C, decomp (760 mm Hg); 173.5 °C at 100 mm Hg', 'Decomp at 1800 °C']) expect(tempCell(t, 'bp')?.value, t).toBe(readBoilingPoint([t])!.c);
  });
});

describe('a minus sign with a space after it', () => {
  it('is kept', () => {
    expect(readTemperature(['min, - 2 °C'])).toBe(-2);
    expect(readMeltingPoint(['min, - 2 °C'])).toEqual({ c: -2 });
    expect(readMeltingPoint(['- 2 °C'])).toEqual({ c: -2 });
    expect(readBoilingPoint(['BP: - 33 °C'])).toEqual({ c: -33, estimate: false });
    expect(readFlashPoint(['- 4 °C (closed cup)'])).toBe(-4);
  });
  it('is not made of a dash', () => {
    expect(readTemperature(['Melting point - 25 °C'])).toBe(25);
    expect(readTemperature(['40 - 42 °C'])).toBe(40);
    expect(readFlashPoint(['30 °C (open cup) - 25 °C (closed cup)'])).toBe(25);
  });
});

describe('a value and the condition it is for', () => {
  it('takes a relative density, not the 1 of the water it is compared with', () => {
    expect(densityCell('Relative density (water at 4 °C = 1): 1.2')?.value).toBe(1.2);
    expect(densityCell('Relative density (water at 277 K = 1): 1.2')?.value).toBe(1.2);
    expect(densityCell('Relative density (water = 1): 1.2')?.value).toBe(1.2);
    expect(densityCell('1.5 (air at 20 °C = 1)')?.value).toBeNull();
  });
  it('takes a refractive index, not the pressure or density before it', () => {
    // water, 20 °C, 589 nm
    expect(readRefractiveIndex(['Index of refraction at 1.01 atm: 1.3330'])).toBe(1.333);
    expect(readRefractiveIndex(['Index of refraction at 1.013 bar: 1.3330'])).toBe(1.333);
    expect(readRefractiveIndex(['INDEX OF REFRACTION AT 1.01 ATM: 1.3330'])).toBe(1.333);
    expect(readRefractiveIndex(['1.3330 at 20 °C/D'])).toBe(1.333);
  });
});
