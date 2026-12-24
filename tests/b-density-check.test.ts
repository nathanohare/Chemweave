// Densities in free text (coordination issue 2082): the Knowledge Base's number is checked against the Lab
// Calculator's reading of the same text, so what a density was measured at is not shown as the density.
// The texts and numbers are made up.

import { describe, it, expect } from 'vitest';
import { COMPOUND_RECORDS, densityCell } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
import { readDensity } from '../src/chem/bench';

const kb = (text: string) => densityCell(text)?.value ?? null;
const both = (text: string) => [kb(text), readDensity([text])];

describe('a density after what it was measured at', () => {
  it('is what the Knowledge Base shows, not the temperature', () => {
    for (const text of ['Specific gravity 20.5 to 21.5 °C = 0.98', 'Specific gravity (20/4 °C) 0.98', 'Specific gravity: 15/4 °C 0.98', 'Specific gravity between 20 and 25 °C: 0.98', 'Specific gravity 15.6-16.6: 0.98', '15.6-16.6: 0.98', '20.5 ± 0.5 °C: 0.98'])
      expect([text, kb(text)]).toEqual([text, 0.98]);
  });
  it('is found with every label, temperature and order the readers know, or is not given', () => {
    const wrong: string[] = [];
    for (const label of ['', 'Density', 'Specific gravity', 'Relative density', 'Sp. gr.']) for (const at of ['20 °C', '20/4 °C', '20 °C/4 °C', '20.5 to 21.5 °C', '15.6-16.6 °C', '20.5 ± 0.5 °C', '68 °F', '25'])
      for (const v of ['0.98', '1.263', '13.6']) for (const text of [`${label} at ${at}: ${v}`, `${label} (${at}): ${v}`, `${label} (${at}) ${v}`, `${label}: ${v} at ${at}`, `${label}: ${v} (${at})`, `${label} @ ${at} = ${v}`, `${label} ${at}: ${v}`, `${label}: ${v} g/mL at ${at}`]) {
        const [a, b] = both(text.trim());
        if ((a !== null && a !== Number(v)) || (b !== null && b !== Number(v))) wrong.push(`${text}: ${a}, ${b}`);
      }
    expect(wrong).toEqual([]);
  });
});

describe('a number that is no density of the compound', () => {
  it('is not given: the strength of a solution, or what the solution weighs', () => {
    for (const text of ['1.02 M', '1.02 N HCl', '(1.5 M) 0.98', '(10 percent solution): 1.07', 'Density (10 wt% solution): 1.07', 'Density (1 M solution): 1.07', 'Density (saturated solution): 1.07'])
      expect([text, ...both(text)]).toEqual([text, null, null]);
  });
  it('is not given: a gas’s against air, after its density in another unit or before the word gas', () => {
    for (const text of ['1.25 kg/m³; 1.5', '1.25 g/dm³; 1.5', '1.25 g L-1; 1.5', '1.25; gas; (NTP, 1992)', '1.25; vapor; (USCG, 1999)'])
      expect([text, ...both(text)]).toEqual([text, null, null]);
    // (the vapor's own, after the liquid's)
    expect(both('0.637 at 20 °C; vapor; about 3.4')).toEqual([0.637, 0.637]);
  });
});

it('no density in the Knowledge Base differs from the one the Lab Calculator uses', () => {
  const differ = [...COMPOUND_RECORDS, ...EXTRA_RECORDS].flatMap((r) => {
    const a = densityCell(r.density?.text, r.name)?.value ?? null, b = r.density ? readDensity([r.density.text], r.name) : null;
    return a === null || b === null || Number(/\d[\d.]*/.exec(String(a))![0]) === b ? [] : [`${r.name}: ${a}, ${b}`];
  });
  expect(differ).toEqual([]);
});
