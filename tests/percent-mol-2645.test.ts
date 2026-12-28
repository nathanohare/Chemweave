// "5 mol%" typed into a cell formatted as a percentage was kept as the number 5, and showed as 500%.
import { describe, expect, it } from 'vitest';
import { unitEntry } from '../src/sheet/units';

describe('a unit typed into a percentage cell', () => {
  it('keeps mol% and % ee as hundredths', () => {
    expect(unitEntry('5 mol%', '0.00%').input).toBe('0.05');
    expect(unitEntry('5e-2 mol%', '0.00%').input).toBe('0.0005');
    expect(unitEntry('99 % ee', '0%').input).toBe('0.99');
  });

  it('leaves a percentage as typed, and keeps another unit as text', () => {
    expect(unitEntry('5%', '0.00%').input).toBe('5%');
    expect(unitEntry('5e1 %', '0%').input).toBe('5e1 %');
    expect(unitEntry('5 M', '0%').input).toBe("'5 M");
    expect(unitEntry('abc', '0%').input).toBe('abc');
    expect(unitEntry('5 mol%', 'yyyy-mm-dd').input).toBe('5 mol%');
  });

  it('judges the part of the format that shows the number', () => {
    expect(unitEntry('5 mol%', '[<0]0%;0.00" mol%"').input).toBe('5 mol%');
    expect(unitEntry('-5 mol%', '0%;General').input).toBe('-5 mol%');
    expect(unitEntry('5 mol%', '[=0]0;0.0%').input).toBe('0.05');
  });

  it('judges a two-section format by the sign of the number', () => {
    expect(unitEntry('5 mol%', '0%;0').input).toBe('0.05');
    expect(unitEntry('5 mol%', '0.00%;0.00').input).toBe('0.05');
    expect(unitEntry('5 mol%', '[<1]0%;0').input).toBe('0.05');
  });

  it('leaves very long text alone', () => {
    const long = `${'1'.repeat(100_000)}\nx`;
    const t = performance.now();
    expect(unitEntry(long, '0%').input).toBe(long);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
