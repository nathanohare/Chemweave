// @vitest-environment jsdom
// Import SI: a heading "Compound 3A" (an ID with capital letters after its number) starts a compound of
// its own. The data are made-up placeholders: only which compound each line goes to is checked.
import { describe, expect, it } from 'vitest';
import { analyse, compoundHeading } from '../src/si/si-import';
import { newPara, R, type Para } from '../src/si/si-import-read';
import { findId } from '../src/si/si-import-spectra';

const line = (text: string, bold = false): Para => newPara([R(text, bold)]);
const nmr = (shift: string): string => `1H NMR (400 MHz, CDCl3) δ ${shift} (s, 3H).`;
const read = (paras: Para[]): [string, string][] => analyse(paras).compounds.map((c) => {
  expect(c.unrecognised, c.cid).toEqual([]);
  return [c.cid, c.original];
});

describe('a compound heading with a capital letter in its ID', () => {
  it('starts a compound of its own, with its own data', () => {
    for (const bold of [false, true]) {
      const got = read([line('Compound 2a', bold), line(nmr('2.11')), newPara([]), line('Compound 3A', bold), line(nmr('3.22'))]);
      expect(got.map(([cid]) => cid)).toEqual(['2a', '3A']);
      expect(got[0][1]).toContain('2.11');
      expect(got[0][1]).not.toContain('3.22');
      expect(got[1][1]).toContain('3.22');
    }
  });

  it('is read in bold at the start of its text too', () => {
    const got = read([line('Compound 2a'), line(nmr('2.11')), newPara([R('Compound 3A.', true), R(` ${nmr('3.22')}`)])]);
    expect(got.map(([cid]) => cid)).toEqual(['2a', '3A']);
    expect(got[1][1]).toContain('3.22');
  });

  it('is read however the word and the ID are written', () => {
    for (const [text, id] of [
      ['Compound 3A', '3A'], ['compound 3A.', '3A'], ['COMPOUND 3A', '3A'], ['Product 12AB:', '12AB'], ['Compound (S)-3A', '3A'], ['Compound 3A (rac)', '3A'],
      ['Compound s12', 's12'], ['Compound Int-4b', 'Int-4b'], ['COMPOUND INT-4B', 'INT-4B'], ['Compound 3a', '3a'], ['Compound 3a-DA', '3a-DA'],
    ]) expect(compoundHeading(text), text).toEqual(['', id]);
  });

  it('leaves what says the structure is racemic out of the ID, in either case', () => {
    for (const text of ['Compound 3A-rac', 'Compound 3A-Rac', 'COMPOUND 3A-RAC', 'Compound Rac-3A', 'COMPOUND RAC-3A', 'Product 3A-rel']) expect(compoundHeading(text), text).toEqual(['', '3A']);
  });

  it('does not take a sentence or a value for a heading', () => {
    for (const text of ['Compound 3A was dried.', 'Compound A', 'Compounds 3A and 3B', 'Compound 3A – NMR data match those reported.', 'δ 7.30 (2H)', '3A']) expect(compoundHeading(text), text).toBeNull();
  });

  it('keeps many of them apart', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `${Math.floor(i / 26) + 1}${String.fromCharCode(65 + (i % 26))}`);
    expect(read(ids.flatMap((id) => [line(`Compound ${id}`), line(nmr('2.11'))])).map(([cid]) => cid)).toEqual(ids);
  });
});

describe('a spectrum of compounds 1A to 1H', () => {
  it('does not go to compound 1H for the 1H of its "1H NMR"', () => {
    const ids = ['1A', '1H', '13C'];
    expect(findId('1H NMR of 1A', ids)).toBe('1A');
    expect(findId('13C{1H} NMR (101 MHz, CDCl3)', ids.slice(2))).toBe('');
    expect(findId('1H NMR (400 MHz, CDCl3)', ids)).toBe('');
    expect(findId('1H — 1H NMR (400 MHz, CDCl3)', ids)).toBe('1H');
    expect(findId('1H NMR of 1H', ids)).toBe('1H');
  });
});
