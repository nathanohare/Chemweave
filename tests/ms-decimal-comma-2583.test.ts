import { describe, it, expect } from 'vitest';
import { annotateText, parseValues, quantities } from '../src/si/ms-parse';

describe('a decimal comma', () => {
  it('is read in yields, ee and ratios', () => {
    expect(parseValues('94,5% yield, 97,5% ee').yield).toBe('94.5');
    expect(parseValues('94,5% yield, 97,5% ee').ee).toBe('97.5');
    expect(parseValues('er 97,5:2,5').er).toBe('97.5:2.5');
    expect(annotateText('3a, 94,5%').yield).toBe('94.5');
    expect(annotateText('3a, 94,5%').ids).toEqual(['3a']);
    expect(parseValues('98,5:1,5:0,5 dr').dr).toBe('98.5:1.5:0.5');
  });
  it('is read in equivalents', () => {
    const at = (s: string, kind: string) => quantities(s).find((q) => q.kind === kind)?.value;
    expect(at('NaH (1,2 Equiv)', 'equiv')).toBe(1.2);
    expect(at('0,125 equiv', 'equiv')).toBe(0.125);
    expect(at('Pd(OAc)2 (1,5 mol%)', 'loading')).toBe(1.5);
    expect(at('2,5 h', 'time')).toBe(150);
    expect(at('-78,5 °C', 'temperature')).toBe(-78.5);
  });
  it('leaves locants and thousands as they are', () => {
    expect(quantities('1,250 mmol').find((q) => q.kind === 'scale')?.value).toBe(250);
    expect(parseValues('85,95% ee').ee).toBe('95');
    expect(parseValues('1,2:5,6-di-O-isopropylidene, 85% yield').yield).toBe('85');
    expect(annotateText('1,2:5,6-di-O-isopropylidene, 85% yield').er).toBeUndefined();
  });
});

describe('a comma after a formula or a compound number', () => {
  it('is left, and two decimals before a unit are read', () => {
    const value = (s: string, kind: string) => quantities(s).find((q) => q.kind === kind)?.value;
    expect(value('Pd(OAc)2,5 mol%', 'loading')).toBe(5);
    expect(annotateText('S1,5% yield').ids).toEqual(['S1']);
    expect(value('1,25 mol%', 'loading')).toBe(1.25);
    expect(value('1,25 mmol', 'scale')).toBe(1.25);
    expect(value('2,5 hours', 'time')).toBe(150);
    expect(value('1,5 µmol', 'scale')).toBe(0.0015);
  });
});
