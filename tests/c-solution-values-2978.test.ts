// @vitest-environment node
// A value a source measured on a solution of the compound, and a density written with its thousands a space apart, as the
// Analysis panel reads them. Every text here is written to try the reading; its number is the one the reader must give back
// or leave out, so no value below is a chemistry value (no source needed: the reader is given the number it must return).
import { describe, expect, it } from 'vitest';
import { readDensity, readRefractiveIndex } from '../src/chem/bench';
import { pubchemCompound, type Fetch } from '../src/chem/pubchem';

describe('a refractive index a source measured on a solution', () => {
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['the strength after a semicolon', '1.3442; 10% aq.'],
    ['the solution named after a semicolon', '1.3442; 10 wt% solution'],
    ['the strength as a fraction of the mass', '1.3442; 10 mass % solution'],
    ['the solution before the value', 'solution 10%, 1.3442'],
    ['a fraction of the mass in brackets', '1.3442 (10% w/w)'],
    // (no source needed: the number is the one written in the text)
    ['a fraction of the mass after a comma', '1.3442, 10 mass %'],
    ['a fraction of the mass after "for"', '1.3442 for 10 mass %'],
    ['the strength with the temperature in the same brackets', '1.3442 (10% w/w, 20 \u00b0C)'],
    ['the strength after the temperature and the line', '1.3442 at 20 \u00b0C/D, 10% w/w'],
    ['the strength before the source', '1.3442; 10% aq. (NTP, 1992)'],
    ['more than nine tenths, said to be a solution', '1.4600; 95% aqueous solution'],
    // (no source needed: the number is the one written in the text)
    ['the solution named first by its volume', '70 vol % ethanol, 1.3630'],
    ['its molarity after a semicolon', '1.3442; 1 M aq.'],
  ])('is not the compound\u2019s: %s', (_what, text) => {
    expect(readRefractiveIndex([text])).toBe(null);
  });
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['a plain value', '1.3330', 1.333],
    ['a value with its temperature', '1.3330 (20 \u00b0C)', 1.333],
    ['how pure the compound was', '1.4500 (99% purity)', 1.45],
    ['how pure it was as a fraction of the mass', '1.4500 (99% w/w)', 1.45],
    ['how pure it was after a semicolon', '1.4500; 99% pure', 1.45],
    // (no source needed: the number is the one written in the text)
    ['which isomer', '1.4500, 85% cis', 1.45],
    ['which isomer, by its letter', '1.4500 (85% E)', 1.45],
    ['what it is stabilized with', '1.4459, stabilized with 1% ethanol', 1.4459],
    // (no source needed: the number is the one written in the text)
    ['the water in it', '1.4459 (water 0.01%)', 1.4459],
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
    // (no source needed: the number is the one written in the text)
    ['a fraction of the volume', '1.23, 70 vol %'],
    ['nine tenths by volume, which is no purity', '1.23, 90 vol %'],
    ['the strength with the temperature in the same brackets', '1.23 g/mL (70% w/w, 20 \u00b0C)'],
    ['the strength after the temperature in them', '1.23 g/mL (20 \u00b0C, 70% w/w)'],
    ['the strength after two temperatures', '1.23 at 20 \u00b0C/4 \u00b0C, 70% w/w'],
    ['the strength before the source', '1.23 g/mL, 70 mass % (NTP, 1992)'],
    // (no source needed: the number is the one written in the text)
    ['the strength after a semicolon', '0.860 g/mL; 70% v/v'],
    ['the solution before the value', '70 mass % ethanol solution, 0.868 g/mL'],
    ['an acid in brackets', '1.19 g/mL (37% HCl)'],
    ['a fraction written wt/wt', '0.86 (70% wt/wt)'],
    ['a fraction written m/m', '0.86 (70% m/m)'],
    ['a fraction written w/v', '1.05 g/mL, 5% w/v'],
    ['a fraction written vol.-%', '0.86, 70 vol.-%'],
    // (no source needed: the number is the one written in the text)
    ['more than nine tenths, said to be a solution', '0.79 g/mL; 95% aqueous solution'],
  ])('is not the compound\u2019s: %s', (_what, text) => {
    expect(readDensity([text])).toBe(null);
  });
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['how pure the compound was', '1.84, 98% H\u2082SO\u2084', 1.84],
    ['a fraction of the mass of 98%, which is how pure it is', '1.23, 98 mass %', 1.23],
    ['a plain value', '1.23 g/mL at 20 \u00b0C', 1.23],
    // (no source needed: the number is the one written in the text)
    ['the water in it', '1.022 g/mL at 25 \u00b0C (water <0.005%)', 1.022],
    ['the water in it, with no bracket', '0.944 at 25 \u00b0C, water content 0.03%', 0.944],
    ['what it is stabilized with', '1.489 g/mL (stabilized with 0.75% ethanol)', 1.489],
    // (no source needed: the number is the one written in the text)
    ['an inhibitor', '0.889 g/mL, containing 0.025% BHT as inhibitor', 0.889],
    ['a comparison with water', '1.03 g/mL; 3% heavier than water', 1.03],
    ['what burns in air', '1.47 g/mL (TLV 50 ppm; LEL 12%)', 1.47],
    // (no source needed: the number is the one written in the text)
    ['a grade', '1.02 g/mL, technical grade 85%', 1.02],
    ['how much of it dissolves', '0.79 g/mL; solubility in water 5%', 0.79],
    // (no source needed: the number is the one written in the text)
    ['the limits it burns between', '0.791 g/mL, lower explosive limit 6%', 0.791],
    ['the value after a solution\u2019s', '1.07 g/mL (10%); 0.98 g/mL (pure)', 0.98],
    ['the value before a solution\u2019s', '0.98 g/mL, 10% solution: 1.03 g/mL', 0.98],
  ])('is still read: %s', (_what, text, value) => {
    expect(readDensity([text])).toBe(value);
  });
});

describe('what a PubChem page gives for a compound, where a source measured a solution', () => {
  it('puts the compound\u2019s own density first and says which are a solution\u2019s', async () => {
    // (no source needed: the page is made here in PubChem's format, and the value kept is the one written in it)
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const texts = ['1.23 g/mL, 70 mass %', '1.11 g/mL; 30% w/w (20 \u00b0C)', '0.98 g/mL at 20 \u00b0C'];
    const fetchFn = (async (url: string) => {
      if (/property/.test(url)) return json({ PropertyTable: { Properties: [{ Title: 'Compound', IUPACName: 'compound' }] } });
      if (/synonyms/.test(url)) return json({ InformationList: { Information: [{ Synonym: [] }] } });
      return json({ Record: { RecordType: 'CID', RecordNumber: 1, RecordTitle: 'Compound', Section: [{ TOCHeading: 'Density', Information: (/heading=Density/.test(url) ? texts : []).map((t) => ({ Value: { StringWithMarkup: [{ String: t }] } })) }] } });
    }) as unknown as Fetch;
    const got = await pubchemCompound(1, fetchFn);
    expect(got.density).toEqual([texts[2], texts[0], texts[1]]);
    expect(got.ofSolution?.density).toEqual([texts[0], texts[1]]);
  });
});

describe('a density written with its thousands a space apart', () => {
  // (no source needed: each text below is given to the reader, which must hand back the number written in it or none)
  it.each([
    ['after the temperature it was measured at', 'Density (20 \u00b0C) 1 230 kg/m\u00b3', 1.23],
    ['at both ends of a range', 'Density 1 230 to 1 250 kg/m\u00b3', 1.23],
    ['after its temperature with no brackets', 'Density at 20 \u00b0C 1 260 kg/m3', 1.26],
    ['after "is"', 'Density is 1 840 kg/m3', 1.84],
    ['after a temperature in kelvins', 'Density at 293 K 1 260 kg/m3', 1.26],
    ['at one end of a range', '1 250\u20131270 kg/m3', 1.25],
    ['with decimals', 'Density 1 230.5 kg/m\u00b3', 1.2305],
    // (no source needed: the number is the one written in the text)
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
