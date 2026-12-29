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
    for (const [t, ids] of [
      ['A solution of compound 3 and 2M HCl was stirred', ['3']], ['Compound 7, 6M HCl, reflux', ['7']], ['product 3a and 2N NaOH', ['3a']], ['catalyst 5, 10W LED', ['5']], ['compound 12, 2D NOESY', ['12']],
      ['Compound 4A: 1H NMR 7.35 (m, 4H), 2.10 (s, 3H).', ['4A']], ['compound 1A in 1M HCl', ['1A']], ['Compound 3A; see the 3D structure', ['3A']], ['Using 4A powdered sieves, 3a was isolated in 92% yield.', ['3a']],
      ['With 4A activated molecular sieves', []], ['a current of 5A was applied', []], ['60A silica', []], ['5A, overnight', []], ['M.S. 4A', []], ['Group 3A elements', []], ['phase 2A trial', []], ['toluene, 5A', []],
      ['compounds 13A, 13B and 13C', ['13A', '13B', '13C']], ['compounds 3G and 3H', ['3G', '3H']], ['Ketone 3C was obtained in 92% yield.', ['3C']], ['We obtained 3C in 92% yield.', ['3C']],
    ] as [string, string[]][]) expect([t, findIds(t)]).toEqual([t, ids]);
    for (const t of ['7.35 (m, 2H), 1.2 (d, 3H)', '1M HCl and 2N NaOH', '4A MS', '5A mol. sieves', 'Figures 2A and 2B', 'Table 2A', '13C NMR and 11B NMR', 'electrolysis at 5A', 'product 50MG', 'the 3D structure', 'a 100A column']) expect([t, findIds(t)]).toEqual([t, []]);
    for (const t of ['After addition of acid (2M HCl), 3a was isolated in 90% yield.', 'After addition of acid (2M in THF), 3a was isolated in 90% yield.', 'Treatment with acid 2N HCl gave 3a in 90% yield.', 'After addition of acid 2M and water, 3a was isolated in 90% yield.']) expect([t, sentenceRecords(t)]).toMatchObject([t, [{ ids: ['3a'], yield: '90' }]]);
    expect(findIds('Compound 2M was isolated in 90% yield.')).toEqual(['2M']);
    // (whose a value is, is not known where two compounds may be named)
    for (const t of ['Compound 3A was converted into 3B (90% yield).', 'Compound 3A was converted into 3H (90% yield).']) expect([t, sentenceRecords(t).filter((x) => x.ids[0] === '3A')]).toEqual([t, []]);
    // (none where another word can be an ID; one with a small letter counts before it, as ever)
    for (const t of ['Compound 3A was converted into compound 4 (90% yield).', 'Compound 3A was converted to give alcohol 4 in 90% yield.', 'Compound 3A was converted into 2M (90% yield).', 'The product 3Aa gave ketone 4A in 90% yield.', 'Compound 2A was isolated in 80% yield, using 2N HCl.']) expect([t, sentenceRecords(t)]).toEqual([t, []]);
    for (const t of ['Compound 3a was isolated in 90% yield using ligand 5L.', 'Compound 3a was isolated in 90% yield from ketone 2A.', '3A was converted into 3a in 90% yield.']) expect([t, sentenceRecords(t)]).toMatchObject([t, [{ ids: ['3a'], yield: '90' }]]);
    expect([...mentionedIds('(2R,3S)-butane-2,3-diol (3a), (4E)-hex-4-enal and (3R)')]).toEqual(['3a', '3R']);
    expect(tableRecords({ rows: [{ fields: { product_id: '50MG', yield: '92' } }] } as unknown as Table)).toEqual([]);
    expect(sentenceRecords('Method 2B gave 3a in 90% yield.')).toMatchObject([{ ids: ['3a'], yield: '90' }]);
  });
  it('is found quickly after each of thousands of names', () => {
    const t = '4-phenylbutan-2-one (3A), '.repeat(16_000), at = performance.now();
    expect(namesWithIds(t)).toHaveLength(16_000);
    expect(performance.now() - at).toBeLessThan(3000);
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
    for (const t of ['ee (starting material 95% ee) => 99% ee', 'ee (starting material 95% ee) → 99% ee', 'ee (starting material 95% ee) => 99%', 'ee (from 95% ee alcohol): 99%', 'ee (HPLC) 99% (starting material: 95% ee)', 'ee (HPLC: 99%) (starting material: 95% ee) => 99% ee', 'ee (SM 95% ee) => 99% ee', 'ee: (starting material 95% ee) => 99% ee', 'White solid (45 mg, 90%). ee (starting material 95% ee) => 99% ee']) {
      const got = read(`${t}.`);
      expect([t, got.ee]).toEqual([t, '99% ee']);
      expect(got.left.join(' '), t).toContain('95% ee');
    }
    expect(parseEe('ee (starting material 95% ee) => 99% ee').value).toBe('99% ee');
    for (const t of ['ee (HPLC) = 99% (starting material 95% ee)', 'ee (SM 95% ee) => 99% ee', 'Enantiomeric excess (starting material 95% ee) => 99% ee']) expect([t, parseEe(t).value]).toEqual([t, '99% ee']);
    for (const t of ['ee = 80% (99% ee after recrystallization)', 'ee 90% (HPLC; 99% ee after one recrystallization)']) expect([t, parseEe(t).value]).toEqual([t, '99% ee']);
    // (a bracket with another quantity is left: read, or kept as text)
    expect(read('ee = 94% (dr 20:1 from crude NMR).')).toMatchObject({ ee: '94% ee', left: ['ee = 94% (dr 20:1 from crude NMR)'] });
    expect(read('dr (from crude NMR) 20:1, 90% yield.').dr).toBe('20:1');
    expect(read('e.e. (HPLC) > 99%.').ee).toBe('>99% ee');
    expect(read('er (from 90:10 er alcohol) − 97:3 er.').ee).toBe('97:3 er');
    expect(annotateText('3a, 90% yield, ee = 94% (dr 20:1 from crude NMR)')).toMatchObject({ ee: '94', dr: '20:1' });
    expect(annotateText('3a, 90% yield, dr = 20:1 (94% ee from chiral HPLC)')).toMatchObject({ ee: '94', dr: '20:1' });
    expect(parseEe('ee = 80% (99% ee after recrystallization from hexanes)').value).toBe('99% ee');
    // (a sign before the value stays)
    for (const [t, v] of [['ee (starting material 95% ee) >99% ee', '>99% ee'], ['ee (starting material 95% ee) ≥99% ee', '≥99% ee'], ['er (starting material 90:10 er) >99:1 er', '>99:1 er']]) expect([t, read(`${t}.`).ee]).toEqual([t, v]);
    expect(read('dr (from 5:1 dr alcohol) >20:1.').dr).toBe('>20:1');
    // (a value with no label there has no other place: all of it is kept as text)
    for (const t of ['ee (before recrystallization, 95%) 99%', 'ee (starting material, 80%) => 99%', 'er (starting material 90:10) => 97:3', 'dr (starting material 10:1) => 20:1', 'ee (HPLC) = 90% (crude), 99% (after recrystallization)', 'ee (HPLC) 80%-99%']) expect([t, read(`${t}.`).left.join(' ')]).toEqual([t, `${t}.`]);
    // (nor is a purified starting material a way of measuring)
    expect(read('94% ee (from HPLC purified 2a, 5:1 dr).')).toMatchObject({ ee: '94% ee', dr: undefined });
    expect(read('94% ee (from HPLC-purified 2a, 5:1 dr).').dr).toBeUndefined();
    expect(read('er (starting material 90:10 er) => 97:3 er.')).toMatchObject({ ee: '97:3 er', left: ['starting material 90:10 er'] });
  });
  it('is read after how it was measured, by every reader alike', () => {
    for (const [t, ee] of [['ee (HPLC) =>99%', '>99% ee'], ['ee (HPLC) = 99%', '99% ee'], ['ee (HPLC) 99%', '99% ee'], ['ee (HPLC: 99%)', '99% ee'], ['er (HPLC: 97:3)', '97:3 er'], ['er (HPLC) =>97:3', '>97:3 er']]) expect([t, read(`${t}.`)]).toEqual([t, { ee, dr: undefined, how: 'HPLC', left: [] }]);
    for (const [t, dr, how] of [['dr (from crude NMR) =>20:1', '>20:1', 'from crude NMR'], ['dr (crude NMR) = 20:1', '20:1', 'crude NMR'], ['dr (NMR) 20:1', '20:1', 'NMR'], ['dr (using 1H NMR) 20:1', '20:1', 'using 1H NMR']]) {
      expect([t, read(`${t}.`)]).toEqual([t, { ee: undefined, dr, how, left: [] }]);
      expect([t, parseDr(t).value]).toEqual([t, dr]);
    }
    // (a dash there can be a minus or not: kept as text)
    for (const t of ['ee (HPLC) – 99%', 'ee (HPLC) - 99%', 'ee (HPLC)-99%']) expect([t, read(`${t}.`).left]).toEqual([t, [`${t}.`]]);
    expect(read('ee (HPLC) = -99%.').ee).toBe('−99% ee');
    // (Manuscript Check too)
    for (const [t, ee] of [['3a, 90% yield, ee (starting material 95% ee) => 99% ee', '99'], ['3a, 90% yield, ee (HPLC) =>99%', '>99'], ['3a, 90% yield, ee (HPLC: 99%)', '99']]) expect([t, annotateText(t)]).toMatchObject([t, { ee, yield: '90' }]);
    for (const [t, ee] of [['ee (by HPLC) of −94%', '−94'], ['ee (HPLC) was −94%', '−94'], ['ee: (HPLC) −94%', '−94'], ['ee (HPLC) −94%', '−94'], ['ee = 80% (99% ee after recrystallization from hexanes)', '99'], ['ee = 99% (starting material 95% ee) (HPLC)', '99'], ['ee (HPLC)−94%', '−94'], ['ee (HPLC) = −94%', '−94'], ['ee (HPLC) - 94%', undefined], ['ee (HPLC) 99% ee (starting material 95% ee)', '99'], ['ee = 99% (starting material 95% ee)', '99']]) expect([t, annotateText(`3a, 90% yield, ${t}`).ee]).toEqual([t, ee]);
    expect(annotateText('3a, 90% yield, dr (from crude NMR) =>20:1')).toMatchObject({ dr: '>20:1' });
    expect([parseEe('ee (HPLC) =>99%').value, itemSpans('ee (HPLC) =>99%').map(([k]) => k), eeDiffer('ee (HPLC) = 99%, ee (HPLC) = 80%')]).toEqual(['>99% ee', ['ee'], true]);
  });
  it('is no yield, with a minus', () => {
    for (const t of ['White solid (45 mg, ee (HPLC) = −94% ee).', 'White solid (45 mg, ee = −94%).']) { const c = newCompound('1a', 'x'); parseData(t, c); expect([t, c.values.yield?.percent, c.values.ee?.value]).toEqual([t, undefined, '−94% ee']); }
  });
  it('is not taken from what is another value or an eluent', () => {
    for (const t of ['ee (HPLC) 90% yield', 'ee (HPLC) 45% overall', 'ee (HPLC) 90% mass recovery', 'ee (HPLC) 90% over 2 steps', 'ee (HPLC) 30% of 2a was recovered', 'ee (starting material) = 95%', 'ee (HPLC) 10% iPrOH/hexanes', 'er (HPLC: 90:10 hexanes/iPrOH)', 'ee (HPLC) 99% de']) expect([t, read(`${t}.`).ee]).toEqual([t, undefined]);
    expect(read('94% ee (HPLC) 10% iPrOH/hexanes.').ee).toBe('94% ee');
    expect(read('ee (HPLC) 10:1 dr.').ee).toBeUndefined();
    expect(read('97:3 er (HPLC) 10:1 dr.').ee).toBe('97:3 er');
  });
});
