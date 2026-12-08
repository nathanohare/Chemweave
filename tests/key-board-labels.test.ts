import { describe, expect, it } from 'vitest';
import { shortName } from '../src/ui/key-board';

describe('keyboard action labels', () => {
  it('uses compact labels for the ring and abbreviation actions', () => {
    expect(shortName('atom ring-bond')).toBe('⟲');
    expect(shortName('atom cyclohexyl')).toBe('C₆');
    expect(shortName('atom cyclopentyl')).toBe('C₅');
    expect(shortName('atom cyclobutyl')).toBe('C₄');
    expect(shortName('atom cyclopropyl')).toBe('C₃');
    expect(shortName('atom nickname')).toBe('Abbr.');
  });
});
