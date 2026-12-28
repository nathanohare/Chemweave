import { describe, it, expect } from 'vitest';
import { annotateText, parseValues, quantities } from '../src/si/ms-parse';

describe('a decimal comma', () => {
  it('is read in yields, ee and ratios', () => {
    expect(parseValues('94,5% yield, 97,5% ee').yield).toBe('94.5');
    expect(parseValues('94,5% yield, 97,5% ee').ee).toBe('97.5');
    expect(parseValues('er 97,5:2,5').er).toBe('97.5:2.5');
    expect(annotateText('3a, 94,5%').yield).toBe('94.5');
  });
  it('is read in equivalents', () => {
    expect(quantities('NaH (1,2 equiv)').find((q) => q.kind === 'equiv')?.value).toBe(1.2);
  });
  it('leaves locants and thousands as they are', () => {
    expect(quantities('1,250 mmol').some((q) => q.value === 1.25)).toBe(false);
    expect(parseValues('1,2:5,6-di-O-isopropylidene, 85% yield').yield).toBe('85');
    expect(annotateText('1,2:5,6-di-O-isopropylidene, 85% yield').er).toBeUndefined();
  });
});
