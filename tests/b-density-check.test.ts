// Densities in free text (coordination issue 2082): the Knowledge Base's number is checked against the Lab
// Calculator's reading over all of them, and what a density was measured at is not shown as the density.
// (no source needed: the texts are made up, and each expected number is the one written in its text)

import { describe, it, expect } from 'vitest';
import { COMPOUND_RECORDS, densityCell } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
import { readDensity } from '../src/chem/bench';

const kb = (text: string) => densityCell(text)?.value ?? null;
const both = (text: string) => [kb(text), readDensity([text])];

describe('a density after what it was measured at', () => {
  it('is what the Knowledge Base shows, not the temperature', () => {
    for (const text of ['Specific gravity 20.5 to 21.5 °C = 0.98', 'Specific gravity (20/4 °C) 0.98', 'Specific gravity: 15/4 °C 0.98', 'Specific gravity between 20 and 25 °C: 0.98', 'Specific gravity 15.6-16.6: 0.98', '15.6-16.6: 0.98', '20.5 ± 0.5 °C: 0.98', 'Density 20.5 to 21.5 °C = 0.98', 'Sp. gr. 20/4 °C = 0.98', '20.5 ± 0.5 °C 0.98', '15.6-16.6 0.98'])
      expect([text, kb(text)]).toEqual([text, 0.98]);
  });
  it('is read in kg/m³, after a range with a minus sign, and after "liquid"', () => {
    expect(['Density 20 °C: 1050 kg/m³', 'Density 20/4 °C = 998 kg/m³', 'Specific gravity 15.6−16.6 = 0.98', 'Liquid density (20/4 °C) 0.98'].map(kb)).toEqual([1.05, 0.998, 0.98, 0.98]);
  });
  it('keeps its range and its sign', () => {
    expect(['Specific gravity (20/4 °C) 0.98-0.99', '(20/4 °C) about 0.98', 'Specific gravity (20/4 °C): <1.1'].map(kb)).toEqual(['0.98–0.99', '~0.98', '<1.1']);
  });
  it('is not another form’s or another temperature’s further on, nor taken for a temperature itself', () => {
    expect(['1.59 anhydrous; 1.2 g/mL monohydrate', '~0.98 at 20 °C; 0.9 at 50 °C', '0.98 at 4 °C, 0.5 g/cu cm at 80 °C', '998.2 (kg/m3)', '0.98: 20 °C', '13.6: 20 °C', '(0.98) 20 °C'].map(kb)).toEqual([1.59, '~0.98', 0.98, 0.9982, 0.98, 13.6, 0.98]);
  });
  it('is found quickly in a long text', () => {
    const t0 = performance.now();
    for (const text of ['20: '.repeat(20000), '1: 2%; '.repeat(4000), '20.5 to 21.5 °C '.repeat(5000)]) densityCell(text);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('is found with every label, temperature and order the readers know, or is not given', () => {
    const wrong: string[] = [];
    for (const label of ['', 'Density', 'Specific gravity', 'Relative density', 'Sp. gr.']) for (const at of ['20 °C', '20/4 °C', '20 °C/4 °C', '20.5 to 21.5 °C', '15.6-16.6 °C', '20.5 ± 0.5 °C', '68 °F', '25'])
      for (const v of ['0.98', '1.263', '13.6']) for (const text of [`${label} at ${at}: ${v}`, `${label} (${at}): ${v}`, `${label} (${at}) ${v}`, `${label}: ${v} at ${at}`, `${label}: ${v} (${at})`, `${label} @ ${at} = ${v}`, `${label} ${at}: ${v}`, `${label} ${at} = ${v}`, `${label} ${at} ${v}`, `${label} ${at}, ${v}`, `${label}: ${v} g/mL at ${at}`]) {
        const [a, b] = both(text.trim());
        if ((a !== null && a !== Number(v)) || (b !== null && b !== Number(v))) wrong.push(`${text}: ${a}, ${b}`);
      }
    expect(wrong).toEqual([]);
  });
});

describe('a number that is no density of the compound', () => {
  it('is not given: the strength of a solution, or what the solution weighs', () => {
    for (const text of ['1.02 M', '1.02 N HCl', '(1.5 M) 0.98', '(10 percent solution): 1.07', 'Density (10 wt% solution): 1.07', 'Density (1 M solution): 1.07', 'Density (saturated solution): 1.07', 'Density (1 Molar solution): 1.07', 'Density (1 mol/L): 1.04', 'Density (1M aq NaOH): 1.04', 'Density (saturated aqueous): 1.2', '(2 M aqueous) 1.07', 'Density (Saturated solution): 1.07', 'Density (1 MOLAR solution): 1.07', 'Density (1.0 MOL/L): 1.04'])
      expect([text, ...both(text)]).toEqual([text, null, null]);
  });
  it('is not given: a gas’s against air, after its density in another unit or before the word gas', () => {
    for (const text of ['1.25 kg/m³; 1.5', '1.25 g/dm³; 1.5', '1.25 g L-1; 1.5', '1.25 g dm-3; 1.5', '1.25 g·L−1; 1.5', '1.25 kg m-3; 1.5', '1.25 g dm^-3; 1.5', '1.25 kg/cu. m; 1.5', '1.25 kg/m³; gas; (NTP, 1992); 1.5', '1.25 kg/m³; Relative density: 1.5', '1.25; gas; (NTP, 1992)', '1.25; vapor; (USCG, 1999)'])
      expect([text, ...both(text)]).toEqual([text, null, null]);
    // (the vapor's own, after the liquid's)
    expect(both('0.637 at 20 °C; vapor; about 3.4')).toEqual([0.637, 0.637]);
    // (a liquid's in g/dm³, and one with its unit whatever its state)
    expect(both('1050 g/dm³; 1.05')).toEqual([1.05, 1.05]);
    expect(both('1.434 g/mL; gas; (NTP, 1992)')).toEqual([1.434, 1.434]);
  });
});

it('no density in the Knowledge Base differs from the one the Lab Calculator uses', () => {
  const differ = [...COMPOUND_RECORDS, ...EXTRA_RECORDS].flatMap((r) => {
    const a = densityCell(r.density?.text, r.name)?.value ?? null, b = r.density ? readDensity([r.density.text], r.name) : null;
    return a === null || b === null || Number(/\d[\d.]*/.exec(String(a))![0]) === b ? [] : [`${r.name}: ${a}, ${b}`];
  });
  expect(differ).toEqual([]);
});
