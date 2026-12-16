// A link typed or found in text after a long run of spaces, points or other punctuation is read at
// once: each end is counted back by hand, not found with a regular expression that tries every start.
import { describe, expect, it } from 'vitest';
import { normalizeLink, typedLink, typedLinkLength } from '../src/links';

const quick = (f: () => void): void => {
  const t0 = performance.now();
  f();
  expect(performance.now() - t0).toBeLessThan(1000);
};

describe('links after a long run of the same character', () => {
  it('keeps the spaces right before a file name, after a long run of spaces that ends in a tab', () => {
    quick(() => expect(normalizeLink(`${' '.repeat(100_000)}\tname.pdf`, 'file')).toBe('name.pdf'));
    expect(normalizeLink(`\t${' '.repeat(5)}name.pdf`, 'file')).toBe(`${' '.repeat(5)}name.pdf`);
    expect(normalizeLink('  \t  name.pdf', 'file')).toBe('  name.pdf');
  });

  it('takes the punctuation off a typed link at once, however many points are in the word', () => {
    const word = `x${'.'.repeat(100_000)}x`;
    quick(() => { expect(typedLink(word)).toBeNull(); expect(typedLinkLength(word)).toBe(word.length); });
    expect(typedLink('www.example.com.')).toBe('https://www.example.com');
    expect(typedLinkLength('https://example.com/a).')).toBe('https://example.com/a'.length);
  });

  it('reads an e-mail address as before, and a long run of points with two @ at once', () => {
    quick(() => expect(normalizeLink(`a@${'.'.repeat(100_000)}@`)).not.toMatch(/^mailto:/));
    expect(normalizeLink('jdoe@example.org')).toBe('mailto:jdoe@example.org');
    expect(normalizeLink('a@b.c')).toBe('mailto:a@b.c');
    expect(normalizeLink('a@.bc')).not.toBe('mailto:a@.bc');
    expect(normalizeLink('a@bc.')).not.toBe('mailto:a@bc.');
  });
});
