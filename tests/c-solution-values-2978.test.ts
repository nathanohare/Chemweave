// @vitest-environment node
// A value a source measured on a solution of the compound, and a density written with its thousands a space apart, as the
// Analysis panel reads them. Every text here is written to try the reading; its number is the one the reader must give back
// or leave out, so no value below is a chemistry value (no source needed: the reader is given the number it must return).
import { describe, expect, it } from 'vitest';
import { readDensity, readRefractiveIndex } from '../src/chem/bench';

describe('a refractive index a source measured on a solution', () => {
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['the strength after a semicolon', '1.3442; 10% aq.'],
    ['the solution named after a semicolon', '1.3442; 10 wt% solution'],
    ['the strength as a fraction of the mass', '1.3442; 10 mass % solution'],
    ['the solution before the value', 'solution 10%, 1.3442'],
    ['a fraction of the mass in brackets', '1.3442 (10% w/w)'],
    ['a fraction of the mass after a comma', '1.3442, 10 mass %'],
    ['a fraction of the mass after "for"', '1.3442 for 10 mass %'],
  ])('is not the compound\u2019s: %s', (_what, text) => {
    expect(readRefractiveIndex([text])).toBe(null);
  });
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['a plain value', '1.3330', 1.333],
    ['a value with its temperature', '1.3330 (20 \u00b0C)', 1.333],
    ['how pure the compound was', '1.4500 (99% purity)', 1.45],
    ['how pure it was as a fraction of the mass', '1.4500 (99% w/w)', 1.45],
    ['what it dissolves in', '1.4500 (aqueous solubility 5%)', 1.45],
    ['how much of it dissolves, after a semicolon', '1.4500; solubility 5% in water', 1.45],
    ['what a solution of it does', '1.4500; 5% aq. soln has pH 7', 1.45],
    ['the compound\u2019s value before a solution\u2019s', '1.4500 (pure), 1.3442 for 10% w/w', 1.45],
  ])('is still read: %s', (_what, text, value) => {
    expect(readRefractiveIndex([text])).toBe(value);
  });
});

describe('a density a source measured on a solution', () => {
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['a fraction of the mass', '1.23, 70 mass %'],
    ['a fraction of the mass in brackets', '1.23 (70% w/w)'],
    ['a fraction of the mass written as m/m', '1.23, 70% (m/m)'],
    ['a fraction of the mass with the temperature after it', '1.23, 70 mass % at 20 \u00b0C'],
    ['a fraction of the mass with the temperature before it', '1.23 at 20 \u00b0C, 70 mass %'],
    ['a fraction of the volume', '1.23, 70 vol %'],
    ['nine tenths by volume, which is no purity', '1.23, 90 vol %'],
  ])('is not the compound\u2019s: %s', (_what, text) => {
    expect(readDensity([text])).toBe(null);
  });
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['how pure the compound was', '1.84, 98% H\u2082SO\u2084', 1.84],
    ['a fraction of the mass of 98%, which is how pure it is', '1.23, 98 mass %', 1.23],
    ['a plain value', '1.23 g/mL at 20 \u00b0C', 1.23],
  ])('is still read: %s', (_what, text, value) => {
    expect(readDensity([text])).toBe(value);
  });
});

describe('a density written with its thousands a space apart', () => {
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['after the temperature it was measured at', 'Density (20 \u00b0C) 1 230 kg/m\u00b3', 1.23],
    ['at both ends of a range', 'Density 1 230 to 1 250 kg/m\u00b3', 1.23],
    ['with decimals', 'Density 1 230.5 kg/m\u00b3', 1.2305],
    ['before its temperature', '1 230 kg/m3 at 20 \u00b0C', 1.23],
  ])('is one number: %s', (_what, text, value) => {
    expect(readDensity([text])).toBe(value);
  });
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['a temperature beside a value', 'Density: 20 998 kg/m\u00b3', 0.998],
    ['a temperature a word stands before', 'Density cooled to 4 999.9 kg/m3', 0.9999],
  ])('is not read into the value: %s', (_what, text, value) => {
    expect(readDensity([text])).toBe(value);
  });
});
