// Import SI: an ID with capital letters after its number ("Compound 3A", "Acetone (3A)", "3A" under a drawing) is a
// compound's own, and what only looks like one (a count of atoms, a concentration, a nucleus) is not.
// The shifts are those of acetone (2.17) and ethyl acetate (2.05, CH3CO) in CDCl3: G. R. Fulmer et al.,
// Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 1. Only which compound each line goes to is checked.
import { describe, expect, it } from 'vitest';
import { analyse, bareId, capitalSeries, compoundHeading, isIdLabel } from '../src/si/si-import';
import { newPara, R, type Para } from '../src/si/si-import-read';
import { addPictures, type Box, type PdfPages } from '../src/si/si-import-pdf';
import { findId } from '../src/si/si-import-spectra';

const line = (text: string, bold = false): Para => newPara([R(text, bold)]);
const nmr = (shift: string): string => `1H NMR (400 MHz, CDCl3) δ ${shift} (s, 3H).`;
const ACETATE = nmr('2.05'), ACETONE = nmr('2.17');
const read = (paras: Para[]): [string, string][] => analyse(paras).compounds.map((c) => {
  expect(c.unrecognised, c.cid).toEqual([]);
  return [c.cid, c.original];
});
const ids = (paras: Para[]): string[] => analyse(paras).compounds.map((c) => c.cid);

describe('a compound heading with a capital letter in its ID', () => {
  it('starts a compound of its own, with its own data', () => {
    for (const [first, second] of [['Compound 2a', 'Compound 3A'], ['Ethyl acetate (2a)', 'Acetone (3A)'], ['Ethyl acetate (3A).', 'Acetone (3B).']]) for (const bold of [false, true]) {
      const got = read([line(first, bold), line(ACETATE), newPara([]), line(second, bold), line(ACETONE)]);
      expect(got.map(([cid]) => cid)).toEqual([first, second].map((t) => /\d\w/.exec(t)![0]));
      expect(got[0][1]).toContain('2.05');
      expect(got[0][1]).not.toContain('2.17');
      expect(got[1][1]).toContain('2.17');
    }
  });

  it('is read at the start of its text too: in bold, as only the ID, or as a name and the ID', () => {
    for (const p of [newPara([R('Compound 3A.', true), R(` ${ACETONE}`)]), newPara([R('3A.', true), R(` ${ACETONE}`)]), line(`Acetone (3A). Colorless liquid. ${ACETONE}`)]) {
      const got = read([line('Compound 2a'), line(ACETATE), p]);
      expect(got.map(([cid]) => cid)).toEqual(['2a', '3A']);
      expect(got[1][1]).toContain('2.17');
    }
  });

  it('is read however the word and the ID are written', () => {
    for (const [text, id] of [
      ['Compound 3A', '3A'], ['compound 3A.', '3A'], ['COMPOUND 3A', '3A'], ['Product 12AB:', '12AB'], ['Compound (S)-3A', '3A'], ['Compound 3A (rac)', '3A'],
      ['Compound s12', 's12'], ['Compound Int-4b', 'Int-4b'], ['COMPOUND INT-4B', 'INT-4B'], ['Compound 3a', '3a'], ['Compound 3a-DA', '3a-DA'], ['Compound 3A-DA', '3A-DA'],
      ['Compound 3A′', '3A′'], ['Compound 1H', '1H'], ['Compound 2M', '2M'],
    ]) expect(compoundHeading(text), text).toEqual(['', id]);
    for (const [text, id] of [['Acetone (3A)', '3A'], ['Acetone ((S)-3A).', '3A'], ['Acetone (12AB)', '12AB'], ['Acetone (S4C)', 'S4C'], ['Acetone (3a)', '3a']]) expect(compoundHeading(text), text).toEqual(['Acetone', id]);
  });

  it('leaves what says the structure is racemic out of the ID, in either case', () => {
    for (const text of ['Compound 3A-rac', 'Compound 3A-Rac', 'COMPOUND 3A-RAC', 'Compound Rac-3A', 'COMPOUND RAC-3A', 'Product 3A-rel', 'Compound ent-3A']) expect(compoundHeading(text), text).toEqual(['', '3A']);
  });

  it('does not take a sentence, a value, a range or a word for a heading', () => {
    for (const text of [
      'Compound 3A was dried.', 'Compound A', 'Compounds 3A and 3B', 'Compound 3A – NMR data match those reported.', '3A',
      'Compound no3', 'Compound ab12', 'Compound 3-ol', 'Compound 3-one', 'Compound 3-oh', 'Compound 3a-c', 'Compound 3A-C', 'Compound 3-racX', 'Compound 3ſ', 'Compound 3-ent', 'Compound 3a-ent',
      'Product 10mL', 'Product 50MG', 'Product 10ML',
    ]) expect(compoundHeading(text), text).toBeNull();
  });

  it('does not take a value in parentheses for an ID, also in an SI with such IDs', () => {
    for (const text of ['Hydrochloric acid (1M)', 'Aromatic (2H)', 'Carbon spectrum (13C)', 'Boron (11B)', 'Water (H2O)', 'Deuterium oxide (D2O)']) expect(compoundHeading(text), text).toBeNull();
    const series = capitalSeries(['2A', '4A', '3a']);
    for (const text of ['δ 7.30 (2H)', '13C NMR (101 MHz, CDCl3) δ 128.5 (2C)', 'aromatic, 128.5 (2C)', 'Ar (2H)', 'Molecular sieves (4A)', 'Acetone (3C)']) expect(compoundHeading(text, series), text).toBeNull();
    expect(compoundHeading('Acetone (2H)', series)).toEqual(['Acetone', '2H']);
  });

  it('reads the other letters of a series once it has begun, and leaves a bold nucleus as data', () => {
    const series = [...'ABCDEFGHIJKLMN'].map((l) => `1${l}`);
    expect(ids(series.flatMap((id) => [line(`Acetone (${id})`, true), line(ACETONE)]))).toEqual(series);
    expect(ids([line('Acetone (1A)'), newPara([R('1H:', true), R(' 2.17 (s, 6H)')]), newPara([R('13C:', true), R(' 30.9')])])).toEqual(['1A']);
  });

  it('keeps many of them apart', () => {
    const many = Array.from({ length: 1000 }, (_, i) => `${Math.floor(i / 26) + 1}${String.fromCharCode(65 + (i % 26))}`);
    for (const head of [(id: string) => `Compound ${id}`, (id: string) => `Acetone (${id})`]) expect(read(many.flatMap((id) => [line(head(id)), line(ACETONE)])).map(([cid]) => cid)).toEqual(many);
  });
});

describe('a structure’s label with a capital letter', () => {
  it('is an ID as the headings give it', () => {
    expect(isIdLabel('3A')).toBe(true);
    expect(isIdLabel('(S)-3A')).toBe(true);
    expect(bareId('(S)-3A')).toBe('3A');
    expect(bareId('(S)-3a')).toBe('3a');
  });

  it('is a value or a formula unless the SI has such IDs', () => {
    for (const text of ['2M', '12H', '3C']) {
      expect(isIdLabel(text), text).toBe(false);
      expect(isIdLabel(text, capitalSeries(['2A', '3A', '12A'])), text).toBe(true);
    }
    for (const text of ['H2O', 'D2O', 'CO2H']) expect(isIdLabel(text, capitalSeries(['2A'])), text).toBe(false);
  });
});

describe('a PDF’s picture above a label with a capital letter', () => {
  it('is cut out for its compound', async () => {
    const plan = analyse(['3A', '3C'].flatMap((id) => [line(`Compound ${id}`), line(ACETONE)]));
    for (const c of plan.compounds) c.geometry = [1, 700, 0, 0];
    const span = (text: string, x: number, y = 300): object => ({ text, x0: x, x1: x + 14, y0: y, y1: y + 10 });
    const cuts: Box[] = [];
    const pdf = { count: 1, size: async () => [612, 792], spans: async () => [span('S5', 280, 50), span('S6', 520, 50), span('S7', 540, 50), span('3A', 150), span('3C', 400)], cut: async (_: number, box: Box) => { cuts.push(box); return { data: new Uint8Array(1), ext: '.png', w: 1, h: 1 }; } };
    expect(await addPictures(pdf as unknown as PdfPages, plan)).toBe(2);
    expect(cuts[0][2]).toBe(cuts[1][0]);      // (each its own half: both are labels)
  });
});

describe('a spectrum in an SI with compounds 1H and 13C', () => {
  const all = ['1A', '1H', '13C', '3A'];
  it('does not go to them for the nuclei its header names', () => {
    for (const [text, id] of [
      ['1H NMR of 1A', '1A'], ['1H NMR (400 MHz, CDCl3)', ''], ['13C{1H} NMR (101 MHz, CDCl3)', ''], ['19F{1H} NMR of 3A', '3A'], ['1H–13C HSQC of 1A', '1A'], ['1H-13C HMBC', ''],
      ['1H COSY of 1A', '1A'], ['1H-1H COSY of 1A', '1A'], ['1H – 13C HSQC of 1A', '1A'], ['1H NOESY of 1A', '1A'], ['1H spectrum of 1A', '1A'], ['1H, 13C HMBC (1A)', '1A'],
      ['HSQC (1H, 13C) of 1A', '1A'], ['1H and 13C NMR of 1A', '1A'], ['1H/13C NMR of 1A', '1A'], ['13C DEPT-135 of 3A', '3A'], ['13C DEPT135 of 3A', '3A'], ['13C{1H} DEPT of 3A', '3A'], ['13C APT of 3A', '3A'],
    ]) expect(findId(text, all), text).toBe(id);
  });

  it('still goes to them when its header names them', () => {
    for (const [text, id] of [
      ['1H — 1H NMR (400 MHz, CDCl3)', '1H'], ['1H — 13C NMR', '1H'], ['1H – 1H–13C HSQC', '1H'], ['1H NMR of 1H', '1H'], ['1H, 1H NMR', '1H'], ['COSY of 1H', '1H'],
      ['1H–13C HSQC of 13C', '13C'], ['13C — COSY', '13C'], ['13C{1H} NMR of 1H', '1H'], ['1H', '1H'],
    ]) expect(findId(text, all), text).toBe(id);
    expect(findId('2H COSY', ['2A', '2H'])).toBe('2H');
  });
});

it('takes no method, scheme or current for a compound, nor an ID the SI has with a small letter', () => {
  for (const name of ['Method', 'General Procedure', 'Current density', 'Zeolite', 'Scheme']) expect(compoundHeading(`${name} (5A)`), name).toBeNull();
  expect(compoundHeading('Acetone (2A)', capitalSeries(['2a', '2b']))).toBeNull();
  expect(compoundHeading('Acetone (3A)', capitalSeries(['2a', '2b']))).toEqual(['Acetone', '3A']);
});

it('reads "2D NMR of 3A" as two-dimensional, also beside a compound 2D', () => {
  const both = ['2D', '3A'];
  for (const t of ['2D NMR of 3A', '2D-NMR of 3A', '2D NOESY of 3A', '2D 1H–13C HSQC of 3A']) expect(findId(t, both), t).toBe('3A');
  for (const t of ['1H NMR of 2D', '2D 1H NMR (400 MHz)', '2D — 1H NMR']) expect(findId(t, both), t).toBe('2D');
});
it('takes a drawing’s label written as no other is, Int-4b or s12, for an ID only where the SI has it', () => {
  const series = capitalSeries(['Int-4b', 's12', '3a']);
  expect(['Int-4b', 's12', '3a', 'Int-4c', 's13'].map((t) => isIdLabel(t, series))).toEqual([true, true, true, false, false]);
  expect(isIdLabel('Int-4b')).toBe(false);
});
