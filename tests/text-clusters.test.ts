// Whole characters of a text (src/text/clusters.ts), with Intl.Segmenter and without it.

import { describe, expect, it } from 'vitest';
import { charCount, charStarts } from '../src/text/clusters';

describe('whole characters of a text', () => {
  // a mathematical alpha, an e with a combining accent, a family emoji put together with joiners, a flag
  const TEXT = 'a\u{1D6FC}e\u0301\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u{1F1EF}\u{1F1F5}b';
  it('are found the same way with and without Intl.Segmenter', () => {
    for (const by of [undefined, null]) expect(charStarts(TEXT, by)).toEqual([0, 1, 3, 5, 13, 17]);
    expect(charCount(TEXT)).toBe(6);
  });
  it('are its units in plain text, Greek, and half a character on its own', () => {
    for (const t of ['', 'plain \u00e9 text', '\u0394G', 'a\ud835b']) for (const by of [undefined, null]) expect(charStarts(t, by)).toBeNull();
    expect(charCount('\u0394G')).toBe(2);
  });
});
