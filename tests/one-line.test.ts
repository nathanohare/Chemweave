// Text put on one line, as a paste into a box or a table's cell has it.

import { describe, expect, it } from 'vitest';
import { onOneLine } from '../src/text/one-line';

describe('text on one line', () => {
  it('has a space for each line break and the spaces round it', () => {
    for (const t of ['', 'a', ' a ', 'a\nb', 'a \n b', 'a\r\n\r\n\tb', '\na\n', '  \n  ', 'a  b', 'a \u00a0\n\u2003b  c', '\n\n', 'a\n b \n c '])
      expect(JSON.stringify(onOneLine(t)), JSON.stringify(t)).toBe(JSON.stringify(t.replace(/\s*\n\s*/g, ' ')));
  });
  it('is made in one pass, however many spaces it has', () => {
    const start = performance.now();
    expect(onOneLine(`a${' '.repeat(400_000)}b`)).toHaveLength(400_002);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
