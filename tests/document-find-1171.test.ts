// Find in a document: raised and lowered letters, the dashes a charge or a hyphen is written with,
// whole words beside astral letters, half-raised charges, and a paragraph of thousands of formula runs.

import { describe, expect, it, vi } from 'vitest';
import type { TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { findAll, findIn, findToReplace, replaceable } from '../src/document/find';
import { findRows, type KbTable } from '../src/kb/tables';

const find = (runs: TextRun[], q: string, opts = {}) => findIn(runs, runs.map((r) => r.text).join(''), q, opts);

describe('Find: raised and lowered letters', () => {
  it('a plain letter finds the raised or lowered character, and capitals still count when asked', () => {
    expect(find([{ text: 'add ⁿBuLi, ⁱPrOH' }], 'nBuLi')).toEqual([[4, 9]]);
    expect(find([{ text: 'add ⁿBuLi, ⁱPrOH' }], 'iproh')).toEqual([[11, 16]]);
    expect(find([{ text: 'Cₙ and ᵗBu' }], 'Cn')).toEqual([[0, 2]]);
    expect(find([{ text: 'Cₙ and ᵗBu' }], 'TBu', { matchCase: true })).toEqual([]);
  });
  it('a capital finds them only while capitals don\'t count', () => {
    const runs = [{ text: 'ⁿBuLi and ⁱPrOH, Cₙ' }];
    expect(find(runs, 'NBuLi')).toEqual([[0, 5]]);
    expect(find(runs, 'IPrOH')).toEqual([[10, 15]]);
    expect(find(runs, 'CN')).toEqual([[17, 19]]);
    expect(find(runs, 'NBuLi', { matchCase: true })).toEqual([]);
    expect(find(runs, 'IPrOH', { matchCase: true })).toEqual([]);
    expect(find(runs, 'nBuLi', { matchCase: true })).toEqual([[0, 5]]);
  });
  it('Replace All leaves the matches a plain letter found in a raised or lowered one', () => {
    const left = (text: string, q: string) => replaceable([{ text }], text, q, find([{ text }], q)).map(([a, b]) => text.slice(a, b));
    expect(find([{ text: '98ᵃ a' }], 'a')).toEqual([[2, 3], [4, 5]]);
    expect(replaceable([{ text: '98ᵃ a' }], '98ᵃ a', 'a', [[2, 3], [4, 5]])).toEqual([[4, 5]]);
    expect(left('nBuLi ⁿBuLi', 'NBuLi')).toEqual(['nBuLi']);
    expect(left('nBuLi ⁿBuLi', 'ⁿBuLi')).toEqual(['ⁿBuLi']);
    expect(left('H₂O H2O', 'H2O')).toEqual(['H₂O', 'H2O']);
    // (an astral letter before it: places are code units, the search's letters whole ones)
    expect(replaceable([{ text: '\u{1D6FF}ᵃ' }], '\u{1D6FF}ᵃ', '\u{1D6FF}a', [[0, 3]])).toEqual([]);
  });
  it('Replace All of one letter leaves one set in superscript or subscript, and a word set so is replaced', () => {
    const all = (runs: TextRun[], q: string) => findToReplace(runs, runs.map((r) => r.text).join(''), q);
    expect(all([{ text: '98' }, { text: 'a', sup: true }, { text: ' and a' }], 'a')).toEqual([[4, 5], [8, 9]]);
    expect(all([{ text: 'λ' }, { text: 'max', sub: true }, { text: ' max' }], 'max')).toEqual([[1, 4], [5, 8]]);
    // (a match left as it is does not hide the one it overlaps)
    expect(all([{ text: 'ᵃaa' }], 'aa')).toEqual([[1, 3]]);
  });
  it('a letter or digit raised or lowered by some points counts as raised or lowered', () => {
    expect(find([{ text: 'n', raise: 4 }, { text: 'BuLi' }], 'ⁿBuLi')).toEqual([[0, 5]]);
    expect(find([{ text: 'O' }, { text: '2', raise: -3 }, { text: '-', raise: 4 }], 'O²⁻')).toEqual([]);
  });
  it('a charge raised by some points on one letter, with more characters than it, is raised', () => {
    const o: TextRun[] = [{ text: 'O' }, { text: '2-', raise: 4 }];
    expect(find(o, 'O²⁻')).toEqual([[0, 3]]);
    expect(find(o, 'O₂')).toEqual([]);
    expect(replaceable(o, 'O2-', 'O', find(o, 'O'))).toEqual([[0, 1]]);
  });
  it('a raised letter is found in each paragraph its run goes on into', () => {
    const runs: TextRun[] = [{ text: 'BuLi or ' }, { text: 'n\nn', raise: 4 }, { text: 'BuLi' }], text = runs.map((r) => r.text).join('');
    expect(find(runs, 'ⁿBuLi')).toEqual([[10, 15]]);
    expect(replaceable(runs, text, 'n', find(runs, 'n'))).toEqual([]);
  });
  it('a whole line raised or lowered is on its own line, and what is raised in it is raised', () => {
    const line: TextRun[] = [{ text: 'above\n' }, { text: 'CO2 and x', raise: 3 }, { text: '2', raise: 7 }];
    expect(find(line, 'CO₂')).toEqual([[6, 9]]);
    expect(find(line, 'x²')).toEqual([[14, 16]]);
    const text = rt.plainText(line);
    expect(findToReplace(line, text, 'x').map(([a]) => a)).toEqual([14]);
  });
  it('Replace All finds words across the anchor of ink on the page', () => {
    const runs: TextRun[] = [{ text: 'an a' }, { text: '\uFFFC', obj: 7 }, { text: 'cid' }, { text: 'a', sup: true }];
    const ink = (r: TextRun) => r.obj === 7;
    expect(findToReplace(runs, rt.plainText(runs), 'acid', {}, ink)).toEqual([[3, 8]]);
    expect(findToReplace(runs, rt.plainText(runs), 'a', {}, ink)).toEqual([[0, 1], [3, 4]]);
  });
  it('a raised k does not find the Kelvin sign', () => {
    expect(find([{ text: '5 \u212A' }], 'ᵏ')).toEqual([]);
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
  it('is searched in one reading of the paragraph, however many runs it has', () => {
    const read = vi.spyOn(rt, 'formulaParts'), readRun = vi.spyOn(rt, 'formulaRunParts');
    const readings = (n: number) => {
      const runs: TextRun[] = Array.from({ length: n }, (_, i) => ({ text: 'CO2', formula: true, bold: i % 2 === 0 }));
      read.mockClear();
      readRun.mockClear();
      expect(find(runs, 'O₂').length).toBe(n);
      expect(find(runs, 'O²').length).toBe(0);
      return read.mock.calls.length + readRun.mock.calls.length;
    };
    expect([readings(60), readings(1200)]).toEqual([2, 2]);
    vi.restoreAllMocks();
  });
  it('formula style still reads across runs, and each paragraph on its own', () => {
    const runs: TextRun[] = [{ text: 'NO', formula: true }, { text: '3-\nCl', formula: true }, { text: '-', formula: true }];
    expect(find(runs, 'NO₃⁻')).toEqual([[0, 4]]);
    expect(find(runs, 'Cl⁻')).toEqual([[5, 8]]);
    expect(find(runs, 'NO³⁻')).toEqual([]);
  });
});
