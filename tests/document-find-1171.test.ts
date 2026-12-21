// Find in a document: raised and lowered letters, the dashes a charge or a hyphen is written with,
// whole words beside astral letters, half-raised charges, and a paragraph of thousands of formula runs.

import { describe, expect, it } from 'vitest';
import type { TextRun } from '../src/model';
import { findAll, findIn } from '../src/document/find';
import { findRows, type KbTable } from '../src/kb/tables';

const find = (runs: TextRun[], q: string, opts = {}) => findIn(runs, runs.map((r) => r.text).join(''), q, opts);

describe('Find: raised and lowered letters', () => {
  it('a plain letter finds the raised or lowered character, and capitals still count when asked', () => {
    expect(find([{ text: 'add ⁿBuLi, ⁱPrOH' }], 'nBuLi')).toEqual([[4, 9]]);
    expect(find([{ text: 'add ⁿBuLi, ⁱPrOH' }], 'iproh')).toEqual([[11, 16]]);
    expect(find([{ text: 'Cₙ and ᵗBu' }], 'Cn')).toEqual([[0, 2]]);
    expect(find([{ text: 'Cₙ and ᵗBu' }], 'TBu', { matchCase: true })).toEqual([]);
  });
  it('a raised letter finds a letter set in superscript, not one on the line or lowered', () => {
    const runs: TextRun[] = [{ text: 'n', sup: true }, { text: 'BuLi, nBuLi, ' }, { text: 'n', sub: true }, { text: 'BuLi, ⁿBuLi' }];
    expect(find(runs, 'ⁿBuLi')).toEqual([[0, 5], [21, 26]]);
    expect(find([{ text: 'sun and moon' }], 'ⁿ')).toEqual([]);
  });
  it('a Knowledge Base search reads them as plain letters', () => {
    const t = { columns: [{ key: 'name', label: 'Name' }], rows: [{ name: 'ⁿBuLi' }, { name: 'PhLi' }] } as unknown as KbTable;
    expect(findRows(t, 'nbuli').length).toBe(1);
    expect(findRows(t, 'ⁿBuLi').length).toBe(1);
  });
});

describe('Find: hyphens, minus signs and dashes', () => {
  it('a hyphen, a minus sign and a raised minus find a non-breaking hyphen', () => {
    expect(find([{ text: 'N\u2011H, N-H, N−H' }], 'N-H')).toEqual([[0, 3], [5, 8], [10, 13]]);
    expect(find([{ text: 'N-H' }], 'N\u2011H')).toEqual([[0, 3]]);
    expect(find([{ text: 'Cl' }, { text: '\u2011', sup: true }], 'Cl⁻')).toEqual([[0, 3]]);
  });
  it('a raised minus finds an en dash only where it is raised', () => {
    const runs: TextRun[] = [{ text: 'O' }, { text: '2–', sup: true }, { text: ' in 2–5 h' }];
    expect(find(runs, 'O²⁻')).toEqual([[0, 3]]);
    expect(find(runs, '⁻')).toEqual([[2, 3]]);
    expect(find(runs, '2-5')).toEqual([]);
  });
  it('10⁻³ finds 10−3 typed with a minus sign', () => {
    expect(find([{ text: '10−3 and 10' }, { text: '−3', sup: true }], '10⁻³')).toEqual([[0, 4], [9, 13]]);
  });
});

describe('Find: whole words', () => {
  it('an astral letter beside a match makes it part of a word, an emoji does not', () => {
    // U+1D6FF MATHEMATICAL ITALIC SMALL DELTA
    expect(findAll('\u{1D6FF}Me Me\u{1D6FF} \u{1F600}Me\u{1F600} Me', 'Me', { wholeWord: true })).toEqual([[12, 14], [17, 19]]);
  });
  it('half of an astral character on its own does not throw', () => {
    expect(findAll('\udfffMe\ud835', 'Me', { wholeWord: true })).toEqual([[1, 3]]);
  });
});

describe('Find: a charge only half raised', () => {
  it('O²⁻ does not find O2⁻ (superoxide with its count on the line)', () => {
    expect(find([{ text: 'O2⁻, O2- and O²⁻' }], 'O²⁻')).toEqual([[5, 8], [13, 16]]);
    expect(find([{ text: 'O2' }, { text: '−', sup: true }], 'O²⁻')).toEqual([]);
    // the count of sulfate may be on the line: only the charge has to agree with itself
    expect(find([{ text: 'SO4' }, { text: '2-', sup: true }], 'SO₄²⁻')).toEqual([[0, 5]]);
    expect(find([{ text: 'O²-' }], 'O²⁻')).toEqual([[0, 3]]);
  });
});

describe('Find: a paragraph of thousands of formula runs', () => {
  it('is searched in one reading of the paragraph', () => {
    const runs: TextRun[] = [];
    for (let i = 0; i < 6000; i++) runs.push({ text: 'CO2', formula: true, bold: i % 2 === 0 });
    const t0 = performance.now();
    expect(find(runs, 'O₂').length).toBe(6000);
    expect(find(runs, 'O²').length).toBe(0);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('formula style still reads across runs, and each paragraph on its own', () => {
    const runs: TextRun[] = [{ text: 'NO', formula: true }, { text: '3-\nCl', formula: true }, { text: '-', formula: true }];
    expect(find(runs, 'NO₃⁻')).toEqual([[0, 4]]);
    expect(find(runs, 'Cl⁻')).toEqual([[5, 8]]);
    expect(find(runs, 'NO³⁻')).toEqual([]);
  });
});
