// Compound IDs and an ee, er or dr with a note in brackets, as Import SI and Manuscript Check read them (coordinators issues 2706 and 2534).
// Every text here is made up for the test; no chemistry value is checked but as it was typed.
import { describe, expect, it } from 'vitest';
import { annotateText, findIds, mentionedIds, namesWithIds, sentenceRecords, tableRecords, type Table } from '../src/si/ms-parse';
import { bareId, capitalSeries, eeDiffer, isIdLabel, itemSpans, newCompound, parseData, parseDr, parseEe } from '../src/si/si-import';

const read = (t: string) => { const c = newCompound('1a', 'x'); parseData(t, c); return { ee: c.values.ee?.value, dr: c.values.dr?.value, how: c.values.ee?.method ?? c.values.dr?.method, left: c.unrecognised }; };

describe('Manuscript Check, a compound ID with a capital letter', () => {
  it('is read in a sentence, a list, a label and a table', () => {
    expect(sentenceRecords('Compound 3A was isolated in 92% yield.')).toMatchObject([{ ids: ['3A'], yield: '92' }]);
    expect(findIds('Products 3A, 3B and 3C were obtained.')).toEqual(['3A', '3B', '3C']);
    for (const [t, id] of [['3A, 92%', '3A'], ['3C, 92%', '3C'], ['(S)-3D, 92%', '(S)-3D'], ['S4B, 92%', 'S4B']]) expect([t, annotateText(t)]).toMatchObject([t, { ids: [id] }]);
    expect(tableRecords({ rows: [{ fields: { product_id: '3C', yield: '92' } }] } as unknown as Table)).toMatchObject([{ ids: ['3C'], yield: '92' }]);
    expect(namesWithIds('4-phenylbutan-2-one (3A)')).toEqual([['4-phenylbutan-2-one', '3A']]);
    expect([...mentionedIds('compound 3A and (3B)')]).toEqual(['3A', '3B']);
  });
  it('is not taken from atoms, nuclei, amounts, sieves or figures', () => {
    for (const t of ['7.35 (m, 2H), 1.2 (d, 3H)', '1M HCl and 2N NaOH', '4A MS', '5A mol. sieves', 'Figures 2A and 2B', 'Table 2A', '13C NMR and 11B NMR', 'electrolysis at 5A', 'product 50MG', 'the 3D structure', 'a 100A column']) expect([t, findIds(t)]).toEqual([t, []]);
    expect(sentenceRecords('Method 2B gave 3a in 90% yield.')).toMatchObject([{ ids: ['3a'], yield: '90' }]);
  });
});

describe('Import SI, a drawing’s label with a prefix or a prime', () => {
  it('is read where the SI has its ID', () => {
    const series = capitalSeries(['Int-4b', 's12', '3a']);
    for (const [t, id] of [['(S)-Int-4b', 'Int-4b'], ['(±)-s12', 's12'], ['rac-Int-4b', 'Int-4b'], ['Int-4b (rac)', 'Int-4b'], ['Int-4b′', 'Int-4b′'], ['Int-4b', 'Int-4b'], ['(S)-3a', '3a']]) expect([t, isIdLabel(t, series), (bareId as (t: string, s: Set<string>) => string)(t, series)]).toEqual([t, true, id]);
    for (const t of ['(S)-Int-5b', 'Int-5b′', 'NaCl', 'C6H5']) expect([t, isIdLabel(t, series)]).toEqual([t, false]);
  });
});

describe('Import SI, an ee, er or dr with a note in brackets before its value', () => {
  it('takes the value after another material’s, not that one, and keeps the other as text', () => {
    for (const t of ['ee (starting material 95% ee) => 99% ee', 'ee (starting material 95% ee) → 99% ee', 'ee (starting material 95% ee) => 99%', 'ee (from 95% ee alcohol): 99%', 'White solid (45 mg, 90%). ee (starting material 95% ee) => 99% ee']) {
      const got = read(`${t}.`);
      expect([t, got.ee]).toEqual([t, '99% ee']);
      expect(got.left.join(' '), t).toContain('95% ee');
    }
    expect(parseEe('ee (starting material 95% ee) => 99% ee').value).toBe('99% ee');
    expect(read('er (starting material 90:10 er) => 97:3 er.')).toMatchObject({ ee: '97:3 er', left: ['starting material 90:10 er'] });
    expect(read('dr (starting material 10:1) => 20:1.')).toMatchObject({ dr: '20:1', left: ['(starting material 10:1).'] });
  });
  it('is read after how it was measured, by every reader alike', () => {
    for (const [t, ee] of [['ee (HPLC) =>99%', '>99% ee'], ['ee (HPLC) = 99%', '99% ee'], ['ee (HPLC) 99%', '99% ee'], ['ee (HPLC: 99%)', '99% ee'], ['er (HPLC: 97:3)', '97:3 er'], ['er (HPLC) =>97:3', '>97:3 er']]) expect([t, read(`${t}.`)]).toEqual([t, { ee, dr: undefined, how: 'HPLC', left: [] }]);
    for (const [t, dr, how] of [['dr (from crude NMR) =>20:1', '>20:1', 'from crude NMR'], ['dr (crude NMR) = 20:1', '20:1', 'crude NMR'], ['dr (NMR) 20:1', '20:1', 'NMR']]) {
      expect([t, read(`${t}.`)]).toEqual([t, { ee: undefined, dr, how, left: [] }]);
      expect([t, parseDr(t).value]).toEqual([t, dr]);
    }
    expect([parseEe('ee (HPLC) =>99%').value, itemSpans('ee (HPLC) =>99%').map(([k]) => k), eeDiffer('ee (HPLC) = 99%, ee (HPLC) = 80%')]).toEqual(['>99% ee', ['ee'], true]);
  });
  it('is not taken from what is another value or an eluent', () => {
    for (const t of ['ee (HPLC) 90% yield', 'ee (starting material) = 95%', 'ee (HPLC) 10% iPrOH/hexanes', 'er (HPLC: 90:10 hexanes/iPrOH)', 'ee (HPLC) 99% de']) expect([t, read(`${t}.`).ee]).toEqual([t, undefined]);
    expect(read('94% ee (HPLC) 10% iPrOH/hexanes.').ee).toBe('94% ee');
    expect(read('ee (HPLC) 10:1 dr.').ee).toBeUndefined();
    expect(read('97:3 er (HPLC) 10:1 dr.').ee).toBe('97:3 er');
  });
});
