// A justified paragraph of Chinese text with a very long run of combining marks took many seconds to lay out.
import { describe, expect, it } from 'vitest';
import { layoutText, stretchesAt } from '../src/text/layout';

// (a combining mark has no width of its own)
const measure = (t: string) => t.replace(/\p{M}/gu, '').length * 5;

describe('justified Chinese text with a long run of combining marks', () => {
  it('lays out quickly', () => {
    const text = '中' + '\u0301'.repeat(30_000) + '中'.repeat(100);
    const t = performance.now();
    layoutText({ runs: [{ text, font: 'Arial', size: 10 }], paras: [{ align: 'justify' } as never], justify: 'justify', wrap: 103 } as never, 10, measure);
    expect(performance.now() - t).toBeLessThan(6000);
  }, 120_000);

  it('still stretches between two characters, marks or not', () => {
    expect([stretchesAt('中\u0301中', 2), stretchesAt('中中', 1), stretchesAt('中\u0301', 1), stretchesAt('中。', 1), stretchesAt('（中', 1), stretchesAt('a中', 1)]).toEqual([true, true, false, false, false, false]);
  });
});
