// Find in a document with a superscript in the search (coordinators #1127 outside review).
import { describe, expect, it } from 'vitest';
import { findAll } from '../src/document/find';

describe('Find in a document', () => {
  it('a superscript search does not find the subscript species', () => {
    // O²⁻ (oxide) and O₂⁻ (superoxide) are different species; Replace All must change only the first
    const text = 'O₂⁻ and O²⁻ and O2- and O2';
    expect(findAll(text, 'O²⁻')).toEqual([[8, 11], [16, 19]]);
    expect(findAll(text, 'O₂⁻')).toEqual([[0, 3], [16, 19]]);
    expect(findAll(text, 'O₂')).toEqual([[0, 2], [16, 18], [24, 26]]);
    expect(findAll('SO₄²⁻ and SO₄₂', 'SO₄²⁻')).toEqual([[0, 5]]);
    expect(findAll('m² and m₂ and m2', 'm²')).toEqual([[0, 2], [14, 16]]);
    expect(findAll('m² and m2', '2')).toEqual([[8, 9]]);
    expect(findAll('Fe³⁺ (Fe3+)', 'fe³⁺')).toEqual([[0, 4], [6, 10]]);
    expect(findAll('a-b a₋b a⁻b', 'a-b')).toEqual([[0, 3], [4, 7]]);
    expect(findAll('x.y [z]', '.y [z]')).toEqual([[1, 7]]);
    // a minus sign (−) reads as a hyphen; a search too long for a pattern finds nothing
    expect(findAll('O²− O₂−', 'O²⁻')).toEqual([[0, 3]]);
    expect(findAll('a', 'O²⁻'.repeat(30000))).toEqual([]);
  });
});

describe('Find in a document, by how the text looks', () => {
  it('a superscript search does not find a 2 set in subscript or formula style', async () => {
    const { findAll, matchingScripts, withoutDeleted } = await import('../src/document/find');
    const find = (runs: { text: string; sub?: boolean; sup?: boolean; formula?: boolean }[], q: string) => {
      const text = runs.map((r) => r.text).join('');
      return matchingScripts(runs, q, withoutDeleted(runs, findAll(text, q)));
    };
    // superoxide set with a subscript 2, oxide with a superscript 2
    const runs = [{ text: 'O' }, { text: '2', sub: true }, { text: '- and O' }, { text: '2-', sup: true }];
    expect(find(runs, 'O²⁻')).toEqual([[8, 11]]);
    expect(find(runs, 'O₂⁻')).toEqual([[0, 3]]);
    // a plain search finds both, however they look
    expect(find(runs, 'O2-')).toEqual([[0, 3], [8, 11]]);
    // formula style lowers the 2 of O2- (a count), so O²⁻ does not find it; plain text is still found
    expect(find([{ text: 'O2-', formula: true }], 'O²⁻')).toEqual([]);
    expect(find([{ text: 'x ' }, { text: 'O2-', formula: true }], 'O₂')).toEqual([[2, 4]]);
    expect(find([{ text: 'O2- plain' }], 'O²⁻')).toEqual([[0, 3]]);
    // a minus sign (−) set in subscript is not a superscript minus
    expect(find([{ text: 'O' }, { text: '2', sup: true }, { text: '−', sub: true }], 'O²⁻')).toEqual([]);
  });
});

describe('Knowledge Base search', () => {
  it('a superscript search does not find the subscript species', async () => {
    const { findRows } = await import('../src/kb/tables');
    const { HSAB_TABLE } = await import('../src/kb/inorganic');
    const names = (q: string) => findRows(HSAB_TABLE, q).map((m) => Object.values(m.row).join(' '));
    // HSAB bases (Pearson, J. Am. Chem. Soc. 1963, 85, 3533): oxide O²⁻ is hard, nitrite NO₂⁻ borderline
    expect(names('O²⁻').some((s) => s.includes('NO₂⁻'))).toBe(false);
    expect(names('O²⁻').some((s) => s.includes('O²⁻'))).toBe(true);
    expect(names('NO₂⁻').some((s) => s.includes('NO₂⁻'))).toBe(true);
    // typed without scripts, both are still found
    expect(names('no2-').some((s) => s.includes('NO₂⁻'))).toBe(true);
    expect(names('o2-').some((s) => s.includes('O²⁻'))).toBe(true);
    // a word with some scripts and some plain characters still finds what it reads as
    expect(names('SO₄2-').some((s) => s.includes('SO₄²⁻'))).toBe(true);
    expect(names('SO4²⁻').some((s) => s.includes('SO₄²⁻'))).toBe(true);
  });

  it('looks at the cells as they are shown, with their subscripts', async () => {
    const { findRows } = await import('../src/kb/tables');
    const { HAMMETT_TABLE } = await import('../src/kb/hammett-table');
    // the sulfonato substituent is kept as SO3⁻ and shown SO₃⁻ (Hansch, Leo, Taft, Chem. Rev. 1991, 91, 165)
    const hits = (q: string) => findRows(HAMMETT_TABLE, q).filter((m) => Object.values(m.row).includes('SO3⁻')).length;
    expect(hits('O³⁻')).toBe(0);
    expect(hits('SO₃⁻')).toBe(1);
    expect(hits('so3-')).toBe(1);
    expect(hits('so3−')).toBe(1);
    // a search too long for a pattern finds nothing rather than failing
    expect(() => findRows(HAMMETT_TABLE, 'O²⁻'.repeat(30000))).not.toThrow();
  });
});
