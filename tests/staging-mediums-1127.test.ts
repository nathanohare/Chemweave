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
  });
});
