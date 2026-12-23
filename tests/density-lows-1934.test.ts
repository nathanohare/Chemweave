// How a relative density is read by the Lab Calculator (readDensity) and the Knowledge Base (densityCell).
// The densities are made up to test how a text is read, not data: each is a number with the words round it.
import { describe, expect, it } from 'vitest';
import { readDensity } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';

const lab = (texts: string[], v: number | null) => { for (const t of texts) expect({ t, v: readDensity([t]) }).toEqual({ t, v }); };
const kb = (texts: string[], v: number | null) => { for (const t of texts) expect({ t, v: densityCell(t)?.value ?? null }).toEqual({ t, v }); };

describe('a relative density', () => {
  it('of a solution named in its label is not the compound\'s', () => {
    const of = ['Specific gravity (10% solution) at 20 °C: 1.07', 'Specific gravity (10% aqueous solution): 1.07', 'Relative density (30% aq.): 1.11', 'Specific gravity (10% solution): 1.07, n = 1.42', 'Specific gravity (50% soln.) 1.07', 'Specific gravity (10% solution) at 20 °C/4 °C: 1.07'];
    lab(of, null); kb(of, null);
    for (const read of [lab, kb]) read(['Specific gravity (100% solution): 1.07', 'Specific gravity (100.0% solution): 1.07', 'Specific gravity (99% purity): 1.07'], 1.07);
  });
  it('with a decimal comma, or after a name with numbers, is not read as the last digits', () => {
    lab(['Relative density at 20 °C, 1,05', 'Specific gravity at 20 °C, 0,985', 'Specific gravity at 20 °C, 2,2-dimethylbutane: 0.92'], null);
    lab(['Specific gravity at 20 °C, 2-propanol: 0.785', 'Specific gravity at 20 °C of 2-propanol: 0.785', 'Specific gravity at 20 °C, pure 1-octanol: 0.827', 'Specific gravity at 20 °C of 3 samples: 0.98', 'Specific gravity at 20 °C of the 1:1 mixture: 0.9', 'Specific gravity at 20 °C of 1.5 m NaCl: 1.06'], null);
    lab(['Specific gravity at 20 °C: 1.05 colorless', 'Specific gravity at 20 °C, 1.05', 'Specific gravity at 20, 25 and 30 °C: 1.05'], 1.05);
  });
  it('is not the temperature of a list or of a range written with decimals', () => {
    lab(['Specific gravity at 20/0.98, 24.5/0.97', 'Specific gravity 20.5-21.5 °C: 0.98', 'Specific gravity 15.6-16.6: 0.98', 'Specific gravity 20  °C 0.98', 'Specific gravity at 15.6/15.6, 0.98'], 0.98);
    lab(['Specific gravity at 20.0/4.0: 0.98 /Technical grade/', 'Specific gravity at 20.0/4.0 = 0.98 /Liquid/', 'Relative density at 20.0/4.0: 0.98/water'], 0.98);
    lab(['Specific gravity 20.5-21.5 °C'], null);
    // (a heavy liquid's value with a temperature after it)
    lab(['Specific gravity 13.6 - 20 °C', 'Specific gravity 13.6 at 20 °C'], 13.6);
    lab(['Specific gravity: 7-9', 'Relative density: 7 to 9 at 20 °C'], 7);
  });
  it('is not an amount per 100 mL', () => {
    lab(['Specific gravity: 1.02/100 mL', 'Relative density at 20 °C: 1.02/100 mL', 'Specific gravity: 1.02 M', 'Specific gravity: 1.02 N', 'Specific gravity: 1.02 m'], null);
  });
  it('is found in the ways sources word it', () => {
    lab(['Specific gravity at 20 °C of liquid: 0.98', 'Specific gravity at 20 °C, pure: 0.98', 'Specific gravity at 700 °C, molten: 0.98', 'Specific gravity at 20 °C, estimated: 0.98', 'Specific gravity at 20  °C: 0.98', 'Density: 20 °C: 0.98',
      'Specific gravity: 0.98 n=1.42', 'Specific gravity 0.98 m.p. 20 °C', 'Specific gravity: 0.98 M.W. 100', 'Specific gravity at 20 °C (100% pure): 0.98', 'Specific gravity at 20 °C (99% purity): 0.98', 'Specific gravity at 20 °C and 760 mm of Hg: 0.98',
      'Specific gravity at 293 degK: 0.98', 'Relative density (relative to air-free water): 0.98', 'Relative density, water = 0.98', 'Specific gravity relative to water = 0.98'], 0.98);
    // (water's own density before the value)
    lab(['Relative density, water = 0.998: 0.79', 'Specific gravity, water at 4 °C = 1: 0.79', 'Relative density (water = 0.998): 0.79'], 0.79);
    lab(['Specific gravity at 20 °C of the gas: 1.5', 'Relative density (relative to air): 1.5', 'Specific gravity at 20 °C (10% solution): 1.07', 'Specific gravity at 20 °C (5% solution in 100% ethanol): 0.81'], null);
    lab(['Density: 20 °C: 1.5 cP', 'Density: 20 °C: 1.5 (air = 1)', '20 °C: 1.2 kg/m3', 'Density: 20 °C: 1.2 kg/cu m'], null);
    // (water's own density, with a temperature before the value or no value at all)
    lab(['Specific gravity relative to water = 0.9982 at 20 °C: 1.26', 'Relative density, water = 0.99823 (20 °C): 1.26'], 1.26);
    lab(['Specific gravity, water = 0.998 at 20 °C', 'Specific gravity, water = 0.9982 (20 °C)'], null);
  });
});

describe('a gas\'s density', () => {
  it('in g/L makes the number after it the gas\'s too', () => {
    const texts = ['1.25 (g/L); 1.5', '1.25 g/L; 1.5'];
    lab(texts, null); kb(texts, null);
    for (const read of [lab, kb]) read(['1.25 g/L; 0.79 (liquid)', '1.25 (g/L); 0.79 (water = 1)', '0.79 at 20 °C, solubility 5 g/L in water', '0.79; 1.25 g/L'], 0.79);
    lab(['Solubility: 5 g/L; 0.79', '5 g/L in water; 0.79', '1.25 g/L; 0.79 at 20 °C/4 °C', '1.25 g/L; density: 0.79', '1.25 g/L; 0.79 (liquefied)', '1.25 g/L at 0 °C; 0.79 at -33 °C'], 0.79);
  });
  it('is told by air = 1 where its label names both states', () => {
    const texts = ['Liquid/gas density: 1.5 (air = 1)', 'Density, vapor or liquid: 1.5 (air = 1)'];
    kb(texts, null); lab(texts, null);
    kb(['Liquid/gas density (air = 1): 1.5'], null);
    for (const read of [lab, kb]) read(['Liquid/gas density: 1.05 g/mL (air = 1)', 'Liquid/gas density: 1.05 g/mL (air = 1: 3.2)'], 1.05);
    kb(['Liquid/gas density: 1.05', 'Liquid density: 1.05 (vapor 3.2, air = 1)'], 1.05);
  });
});
