// The helpers for long runs of spaces (src/text/space-runs.ts): end trims in one pass, and runs
// of white space made one, which the readers use where a pattern would retry from each space.

import { describe, it, expect } from 'vitest';
import { cutTo, oneSpace, trimEndNewlines, trimEndSpaces, trimEndWhere } from '../src/text/space-runs';

const timed = (f: () => unknown): number => { const t = performance.now(); f(); return performance.now() - t; };
const run = (n: number) => ' '.repeat(n);
const BUDGET = 1000;

describe('the helpers', () => {
  it('take off what an end-anchored pattern would', () => {
    expect(trimEndWhere('ab.. ', (c) => c === '.' || c === ' ')).toBe('ab');
    expect(trimEndNewlines('a\nb\n\n')).toBe('a\nb');
    expect(trimEndNewlines('a\n \n')).toBe('a\n ');
    expect(trimEndSpaces('a \t  ')).toBe('a \t');
    expect(trimEndSpaces('')).toBe('');
  });

  it('make each run of white space one: a line break when it holds one', () => {
    expect(oneSpace('a   b\t\tc d')).toBe('a b c d');
    expect(oneSpace('a  \n  b\r\n\r\nc')).toBe('a\nb\nc');
    expect(oneSpace('a\tb')).toBe('a\tb');
  });

  it('read a run of 200,000 spaces at once', () => {
    const s = 'a' + run(200_000) + 'b' + run(200_000);
    expect(timed(() => { expect(trimEndSpaces(s)).toHaveLength(200_002); expect(oneSpace(s)).toBe('a b '); })).toBeLessThan(BUDGET);
  });

  it('cuts a label without splitting a character in two', () => {
    expect(cutTo('ab\u{1F600}', 3)).toBe('ab');
    expect(cutTo('ab\u{1F600}', 4)).toBe('ab\u{1F600}');
    expect(cutTo('abc', 5)).toBe('abc');
  });
});
