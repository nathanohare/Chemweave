// The Physical Constants build takes the compound's own value from a PubChem record before a solution's.
//
// no source needed: the temperatures, densities and pressures are made up for the reader, which copies what is written.
import { describe, expect, it } from 'vitest';
import { constantsRow } from '../src/kb/compounds';
import { compoundRecordFrom } from '../src/kb/pubchem-record';

const HSDB = 'Hazardous Substances Data Bank (HSDB)', CAMEO = 'CAMEO Chemicals';
const SOLUTION = '88% solution: 110 °C at 760 mm Hg';

/** The record made from these texts under one heading, by source. */
const recordOf = (heading: string, texts: string[], cameo: string[] = []) => compoundRecordFrom({
  name: 'Testane', cid: 9, smiles: 'C',
  view: {
    Reference: [{ ReferenceNumber: 1, SourceName: HSDB }, { ReferenceNumber: 2, SourceName: CAMEO }],
    Section: [{ TOCHeading: heading, Information: [...texts.map((String) => ({ ReferenceNumber: 1, Value: { StringWithMarkup: [{ String }] } })), ...cameo.map((String) => ({ ReferenceNumber: 2, Value: { StringWithMarkup: [{ String }] } }))] }],
  },
});
const boiling = (texts: string[], cameo?: string[]) => {
  const r = recordOf('Boiling Point', texts, cameo);
  return { text: r.bp?.text, source: r.bp?.source, value: constantsRow(r).bp };
};

describe('a solution among a PubChem record’s values', () => {
  it('does not take the place of the compound’s own boiling point, in either order', () => {
    const own = { text: '200 °C', source: 'HSDB', value: 200 };
    expect(boiling([SOLUTION, '200 °C'])).toEqual(own);
    expect(boiling(['200 °C', SOLUTION])).toEqual(own);
    expect(boiling(['110 °C /30% aqueous solution/', '110 °C in solution', '200 °C'])).toEqual(own);
  });
  it('nor when only a later source gives the compound’s own', () => {
    expect(boiling([SOLUTION], ['392 °F'])).toEqual({ text: '392 °F', source: 'CAMEO', value: 200 });
  });
  it('a text with both is kept whole and read by the compound’s own part', () => {
    const both = `200 °C; ${SOLUTION}`;
    expect(boiling([SOLUTION, both])).toEqual({ text: both, source: 'HSDB', value: 200 });
  });
  it('only a citation’s year beside the solution’s is no value of the compound’s', () => {
    expect(boiling([`${SOLUTION}; (NTP, 1992)`, '200 °C']).text).toBe('200 °C');
  });
  it('is told by a remark past the length kept, and a value past it doesn’t count', () => {
    expect(boiling([`110 °C /30% ${'very '.repeat(32)}dilute aqueous solution/`, '200 °C']).text).toBe('200 °C');
    expect(boiling([`88% solution: 110 °C${' at normal pressure'.repeat(8)}; 201 °C`, '200 °C']).text).toBe('200 °C');
  });
  it('is still kept, for the note, when no source gives another', () => {
    expect(boiling([SOLUTION])).toEqual({ text: SOLUTION, source: 'HSDB', value: null });
    expect(boiling([])).toEqual({ text: undefined, source: undefined, value: null });
  });
  it('without one, the choice is as before: the first in °C, from the first source', () => {
    expect(boiling(['392 °F', '200 °C', '201 °C'], ['202 °C']).text).toBe('200 °C');
    expect(boiling(['Decomposes'], ['202 °C']).text).toBe('Decomposes');
  });
  it('the other constants are chosen the same way', () => {
    expect(recordOf('Melting Point', ['88% solution: 42 °C', '35 °C']).mp?.text).toBe('35 °C');
    expect(recordOf('Density', ['1.07 g/mL /30% aqueous solution/', '0.98 at 20 °C']).density?.text).toBe('0.98 at 20 °C');
    expect(recordOf('Flash Point', ['Solution: 60 °C', '104 °F']).flash?.text).toBe('104 °F');
    expect(recordOf('Vapor Pressure', ['3 mm Hg at 25 °C /30% aqueous solution/', '5 mm Hg at 20 °C']).vp?.text).toBe('5 mm Hg at 20 °C');
  });
});
