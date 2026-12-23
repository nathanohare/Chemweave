// The Lab Calculator's density where the text of a record gives the temperature it was measured at before the value, or gives
// only a temperature after "relative density". The two real texts are in the compound table that comes with the program
// (src/kb/compounds-extra.json, PubChem records of HSDB); the other numbers only test how a text is read.

import { describe, it, expect } from 'vitest';
import main from '../src/kb/compounds-data.json';
import extra from '../src/kb/compounds-extra.json';
import { readDensity } from '../src/chem/bench';

type Row = { name: string; density?: { text: string } };
const rows = [...(main.compounds as Row[]), ...(extra.compounds as Row[])].filter((c) => c.density);

describe('a density written after its temperature', () => {
  it('is the density, not the temperature, for the compounds that come with the program', () => {
    const of = (name: string) => { const text = rows.find((c) => c.name === name)!.density!.text; return [text, readDensity([text], name)]; };
    // (phenylphosphine 1.001 and vanadium(V) oxide 3.654, as those records say)
    expect(of('Phenylphosphine')).toEqual(['Specific gravity @ 15 °C = 1.001', 1.001]);
    expect(of('Vanadium oxide (V2O5)')).toEqual(['3.654 at 21.7 °C, relative density to water at 4 °C', 3.654]);
  });
  it('is no temperature for any other compound that comes with the program', () => {
    expect(rows.length).toBeGreaterThan(2000);
    const wrong = rows.filter((c) => {
      const v = readDensity([c.density!.text], c.name);
      if (v === null) return false;
      // (the number, wherever the text has it, is a temperature each time)
      const said = [...c.density!.text.matchAll(/\d+(?:\.\d+)?/g)].filter((m) => Number(m[0]) === v);
      return said.length > 0 && said.every((m) => /^\s?(?:°|[CFK]\b)/.test(c.density!.text.slice(m.index + m[0].length)));
    });
    expect(wrong.map((c) => c.name)).toEqual([]);
  });
  it('is found past the other ways a temperature is written', () => {
    for (const t of ['Specific gravity at 20/4: 0.98', 'Specific gravity at 20/4 °C: 0.98', 'Specific gravity 20/4 0.98', 'Specific gravity 60°/60°F: 0.98', 'Specific gravity at 68 F 0.98',
      'Specific gravity at 20 = 0.98', 'Relative density at 20 °C (water = 1): 0.98', 'Relative density d 20/4: 0.98', 'Specific gravity at 20-25 °C: 0.98', 'Specific gravity at 293 K is about 0.98', 'Specific gravity at -20 °C: 0.98',
      'Specific gravity at 25 DEG C: 0.98', 'Specific gravity at 15℃: 0.98', 'Specific gravity at 15 oC: 0.98', 'Specific gravity at 20±5 °C: 0.98', 'Specific gravity between 20 and 25 °C: 0.98', 'Specific gravity at 20, 30 and 40 °C: 0.98, 0.97, 0.96',
      'Specific gravity 4/4: 0.98', 'Specific gravity at 20 is 0.98', 'Specific gravity at 20, 0.98', 'Specific gravity @ 20 - 0.98', 'Specific gravity d25 0.98', 'Specific gravity 15.6/15.6 °C: 0.98', 'Specific gravity at 15 °C relative to water at 4 °C: 0.98',
      'Specific gravity at 20 °C, 1 atm: 0.98', 'Specific gravity at 70 °F and 14.7 psia: 0.98', 'Specific gravity at 70 °F and 14.7 p.s.i.: 0.98', 'Specific gravity at 20 °C and 1.013 bars: 0.98', 'Specific gravity at 15.6/15.6: 0.98', 'Specific gravity at 20/3.98: 0.98', 'Specific gravity at 20 °C, 1 atmosphere: 0.98', 'Relative density at 20 °C referred to water at 3.98 C: 0.98', 'Specific gravity at 25 °C/4 °C: 0.98 /from table/', 'Specific gravity at 20 °C and 760 mm Hg: 0.98', 'Specific gravity [20 °C]: 0.98', 'Density: 20 deg C: 0.98', '20/4 0.98', 'Relative density (water at 4 °C = 1): 0.98']) {
      expect(readDensity([t]), t).toBe(0.98);
    }
  });
  it('is left out where the text has only a temperature or a strength', () => {
    for (const t of ['Specific gravity at 20 °C', 'Specific gravity at 20 °C, boiling point 118 °C', 'Relative density to water at 4 °C', 'Specific gravity @ 17.5 °C: 5% solution, 1.0407', 'Relative density at 20 °C (air = 1): 1.5', 'Density: 20 deg C', '20/4', '20-25',
      'Specific gravity at 68 °F: 8.34 lb/gal', 'Specific gravity at 20 °C: 10 g/100 mL solution 1.04', 'Specific gravity of gas at 20 °C: 1.5', 'Specific gravity at 20 °C (10% solution): 1.07', 'Specific gravity at 20 °C: 1.0 x 10^3 kg/m3', 'Specific gravity: -0.9']) {
      expect(readDensity([t]), t).toBeNull();
    }
  });
  it('is read as before where it comes first', () => {
    for (const t of ['Specific gravity 1.02 at 20 °C', 'Specific gravity: 1.02/20 °C', 'Specific gravity: 1.02 (20 °C)', 'Specific gravity (25 °C): 1.02', 'Specific gravity estimated at 1.02', '1.02 deg 15 C/deg 4 C', 'Specific gravity: 1.02 to 1.07', '1.02 at 20 °C/4 °C', 'Specific gravity: 1.02 - 20 °C', 'Specific gravity: 1.02 to 4 °C', 'Specific gravity 1.02 C.', 'Relative density (water = 1): 1.02 g/cc',
      'Specific gravity: 1.02 at 15 °C /Disodium phosphate dihydrate/', 'Specific gravity: 1.02 @ 20 °C/4 °C /liquid/', 'Specific gravity: 1.02 /Estimated/', 'Specific gravity: 1.02 /at 25 °C/', "Specific gravity: 1.02 at 20 °C/4 °C /3,3'-Dichlorobenzidine/", 'Specific gravity (water = 1) of liquid: 1.02', 'Specific gravity, H2O=1: 1.02', 'Specific gravity: 1.02 molten', 'Specific gravity: 1.02 at 20 °C/water at 4 °C', 'Specific gravity relative to air-free water: 1.02']) {
      expect(readDensity([t]), t).toBe(1.02);
    }
    // (dense ones, whose value could be a temperature)
    for (const t of ['Specific gravity 13.534/4', 'Specific gravity: 13.534/20 °C', 'Specific gravity 13.534']) expect(readDensity([t]), t).toBe(13.534);
    for (const t of ['Specific gravity: 8 /1-Octene/', 'Specific gravity at 20 °C: 8 /3,3-Dimethylbutane/', 'Specific gravity: 8 at 20 °C']) expect(readDensity([t]), t).toBe(8);
  });
  it('is read quickly in a long text', () => {
    const start = performance.now();
    for (const x of ['Specific gravity ' + '20 °C '.repeat(20000), 'Specific gravity at 20 °C' + ' : = ~'.repeat(20000), 'Specific gravity ' + '9'.repeat(50000), 'Specific gravity at 20' + ' '.repeat(50000) + 'x', 'Specific gravity '.repeat(30000), 'specific gravity ('.repeat(20000) + '1']) readDensity([x]);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
