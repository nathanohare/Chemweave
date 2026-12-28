// Changing a character style keeps what was set by hand on text in it, also where the style had no such setting.
import { describe, expect, it } from 'vitest';
import { changeCharStyle, newDocument, type CharStyle, type DocText } from '../src/document/document';

describe('a character style given a color', () => {
  it('does not recolor words colored by hand, in it or in a style based on it', () => {
    const A: CharStyle = { id: 'A', name: 'A' }, B: CharStyle = { id: 'B', name: 'B', basedOn: 'A' };
    const d = { ...newDocument(), charStyles: { A, B }, runs: [{ text: 'one', cstyle: 'A', color: '#ff0000' }, { text: 'two', cstyle: 'B', color: '#ff0000' }, { text: 'three', cstyle: 'B' }] } as DocText;
    expect(changeCharStyle(d, { ...A, color: '#0000ff' }).runs.map((r) => [r.text, r.color])).toEqual([['one', '#ff0000'], ['two', '#ff0000'], ['three', '#0000ff']]);
  });
});
