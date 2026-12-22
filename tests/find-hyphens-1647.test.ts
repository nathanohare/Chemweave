// Find: a hyphen typed on the keyboard finds the other characters that read as one, and they find it.
import { describe, expect, it } from 'vitest';
import { findIn } from '../src/document/find';
import { findMatcher } from '../src/sheet/data-tools';

// (Unicode 16, chapter 6.2, "Dashes and Hyphens": U+2010 is the hyphen, U+2011 the same one where a line may not break)
const NAMES = ['tert-butanol', 'tert\u2010butanol', 'tert\u2011butanol'];

describe('Find: the Unicode hyphen (U+2010)', () => {
  it('counts as a typed hyphen in Document mode, both ways', () => {
    for (const text of NAMES) for (const query of NAMES) expect(findIn([{ text }], text, query)).toEqual([[0, 12]]);
  });
  it('counts as a typed hyphen in Spreadsheet mode, both ways', () => {
    for (const text of NAMES) for (const query of NAMES) expect(findMatcher({ text: query } as never).test(text)).toBe(true);
  });
  it('raised or lowered with formatting, tells a charge from a count as a hyphen does', () => {
    // (superoxide, O2 with one raised minus, is not O with a raised 2-)
    const hits = (sign: string, look: object, query: string) => findIn([{ text: 'O2' }, { text: sign, ...look }], `O2${sign}`, query);
    for (const [look, query] of [[{ sup: true }, 'O²⁻'], [{ sub: true }, 'O₂⁻']] as const) {
      expect(hits('-', look, query)).toEqual([]);
      expect(hits('\u2010', look, query)).toEqual([]);
    }
  });
  it('an en dash is still not a hyphen', () => {
    expect(findIn([{ text: '2\u20133' }], '2\u20133', '2-3')).toEqual([]);
    expect(findMatcher({ text: '2-3' } as never).test('2\u20133')).toBe(false);
  });
});
