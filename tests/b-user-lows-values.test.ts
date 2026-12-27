// What the Analysis panel and Physical Constants read of the texts PubChem's sources write: denials that hold only for some
// conditions, a change in a range of four digits, and values after a sign or a bracket. The texts are made up to test the reading.
import { describe, it, expect } from 'vitest';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { readDensity, readMeltingPoint } from '../src/chem/bench';
import { changeAt, saysItBreaksDown, waterBoils } from '../src/chem/source-values';
import { densityCell, tempCell } from '../src/kb/compounds';

describe('a boiling point measured under vacuum', () => {
  it.each([
    '100 °C at 10 mm Hg; does not decompose at 100 °C',
    '100 °C at 10 mm Hg; no decomposition below 150 °C',
    '100 °C at 10 mm Hg without decomposition in vacuo',
    '100 °C at 10 mm Hg; does not decompose at room temperature',
    '100 °C at 10 mm Hg; fails to distill without decomposition at normal pressure',
    '100 °C at 10 mm Hg; failed to boil without decomposition',
    '100 °C at 10 mm Hg; failure to distill without decomposition',
    '100 °C at 10 mm Hg; distills without decomposition at 10 mm Hg',
  ])('is not carried to 1 atm where a compound is only said to last under some conditions: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(true);
    expect(readBoilingPoint([t])).toBeNull();
    expect(tempCell(t, 'bp')?.value).toBeNull();
  });
  it.each(['100 °C at 10 mm Hg; does not decompose', '100 °C at 10 mm Hg; distills without decomposition', '100 °C at 10 mm Hg; distills at normal pressure without decomposition'])('is where it is said to last: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(false);
    expect(readBoilingPoint([t])?.estimate).toBe(true);
    expect(tempCell(t, 'bp')?.estimate).toBe(true);
  });
});

describe('a temperature a compound is said not to decompose at', () => {
  it('is not its boiling point', () => {
    for (const t of ['100 °C at 0.1 mm Hg, no decomposition below 150 °C', '100 °C at 0.1 mm Hg; does not decompose at 200 °C']) {
      expect(readBoilingPoint([t])).toBeNull();
      expect(tempCell(t, 'bp')?.value).toBeNull();
    }
  });
  it('is not in two units, or as a range, and is no melting point either', () => {
    for (const t of ['no decomposition below 150 °C (302 °F)', 'no decomposition below 302 °F (150 °C)', 'does not decompose between 100 °C and 150 °C', 'Does not decompose when heated to 150 °C', 'no sign of decomposition up to about 150 °C']) {
      expect(readBoilingPoint([t]), t).toBeNull();
      expect(readMeltingPoint([t]), t).toBeNull();
      expect([tempCell(t)?.value, tempCell(t, 'bp')?.value], t).toEqual([null, null]);
      expect(readBoilingPoint([`${t}; 250 °C`])?.c, t).toBe(250);
      expect(readMeltingPoint([`${t}; 250 °C`])?.c, t).toBe(250);
      expect(String(tempCell(`${t}; 250 °C`)?.value), t).toBe('250');
    }
  });
  it('takes no other temperature with it', () => {
    for (const t of ['Not hygroscopic, decomposes at 250 °C', 'Does not sublime, decomposes at 250 °C', 'Does not decompose, sublimes at 250 °C', 'Not flammable. Decomposes at 250 °C', 'No data, dec. 250 °C',
      'Not determined (decomposes at 250 °C)', 'Does not decompose, 250 °C', 'Sublimes without decomposition, 250 °C', 'Sublimes without decomposition at 250 °C', 'No explosion hazard. 250 °C', 'Not explosive, 250 °C']) {
      expect(readBoilingPoint([t])?.c, t).toBe(250);
      expect(readMeltingPoint([t])?.c, t).toBe(250);
      expect([tempCell(t)?.value, tempCell(t, 'bp')?.value].map((v) => String(v).replace(/^\D+/, '')), t).toEqual(['250', '250']);
    }
    expect(tempCell('no explosion, flash 100 °C', 'flash')?.value).toBe(100);
  });
  it('is, where it boils there', () => {
    expect(readBoilingPoint(['Distills without decomposition at 120 °C'])?.c).toBe(120);
    expect(tempCell('Boils without decomposition at 120 °C', 'bp')?.value).toBe(120);
  });
});

describe('a change said with a number of four digits', () => {
  it('is a change before a range of temperatures, and a month before a year', () => {
    expect(changeAt('dec. 1000–1200 °C', '')?.how).toBe('decomposes');
    expect(changeAt('dec. 1000 to 1200 °C', '')?.how).toBe('decomposes');
    expect(changeAt('Dec. 1992', '')).toBeNull();
  });
});

describe('the boiling point near water\'s of a salt', () => {
  const salt = '[Na+].[Cl-]';
  it('is water\'s, with a date or a denial beside it too', () => {
    for (const t of ['101 °C', '101 °C (Dec. 1992)', '101 °C; does not decompose', '101 °C, no sublimation']) expect(waterBoils(101, t, salt)).toBe(true);
  });
  it('is its own where it decomposes or sublimes there', () => {
    for (const t of ['101 °C (dec.)', '101 °C (decomposes)', 'sublimes at 101 °C']) expect(waterBoils(101, t, salt)).toBe(false);
  });
});

describe('a melting point after the temperature a compound sublimes at', () => {
  it.each(['100 °C (sublimes); ~200 °C', '100 °C (sublimes); > 200 °C', '100 °C (sublimes); (200 °C)', '100 °C (sublimes); 200 °C'])('is read with a sign or a bracket before it: %s', (t) => {
    expect(readMeltingPoint([t])?.c).toBe(200);
    expect(String(tempCell(t)?.value)).toMatch(/200$/);
  });
});

describe('a density after the water it is measured against', () => {
  it.each(['(H₂O, 4 °C = 1): 1.2', '(H2O 4 °C = 1): 1.2', '(water, at 4 °C = 1): 1.2', 'Relative density (water, 4 °C = 1): 1.2'])('is not the water\'s 1: %s', (t) => {
    expect(densityCell(t)?.value).toBe(1.2);
    expect(readDensity([t])).not.toBe(1);
  });
  it('is none against air', () => { expect(densityCell('(air, 0 °C = 1): 2.5')?.value ?? null).toBeNull(); });
});
