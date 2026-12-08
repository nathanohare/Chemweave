import { describe, expect, it } from 'vitest';
import { shortName } from '../src/ui/key-board';

describe('keyboard action labels', () => {
  it('uses compact labels for the ring and abbreviation actions, each keeping a word', () => {
    expect(shortName('atom ring-bond')).toBe('Bond ⟲');
    expect(shortName('atom cyclohexyl')).toBe('C₆ ring');
    expect(shortName('atom cyclopentyl')).toBe('C₅ ring');
    expect(shortName('atom cyclobutyl')).toBe('C₄ ring');
    expect(shortName('atom cyclopropyl')).toBe('C₃ ring');
    expect(shortName('atom nickname')).toBe('Abbr.');
  });
});
