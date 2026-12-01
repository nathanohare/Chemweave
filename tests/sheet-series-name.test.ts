// Add Series: a series name that reads both as a cell and as a formula (C10, CO2, B2).

import { describe, expect, it } from 'vitest';
import { seriesNameIsCell } from '../src/sheet/chart';

describe('Add Series: a name that could be a cell', () => {
  const empty = (): boolean => false;
  const filledAt = (row: number, col: number) => (r: number, c: number): boolean => r === row && c === col;

  it('is the name as typed when it reads as a formula and that cell is empty', () => {
    expect(seriesNameIsCell('C10', empty)).toBe(false);
    expect(seriesNameIsCell('CO2', empty)).toBe(false);
    expect(seriesNameIsCell('B2', empty)).toBe(false);
    expect(seriesNameIsCell(' C10 ', empty)).toBe(false);
  });

  it('is the cell when that cell has something in it', () => {
    // C10: column C (index 2), row 10 (index 9)
    expect(seriesNameIsCell('C10', filledAt(9, 2))).toBe(true);
    expect(seriesNameIsCell('CO2', filledAt(1, 92))).toBe(true); // CO = column 93, index 92
    expect(seriesNameIsCell('C10', filledAt(9, 3))).toBe(false);
  });

  it('is the cell when written with = or $, or when it is no formula', () => {
    expect(seriesNameIsCell('=C10', empty)).toBe(true);
    expect(seriesNameIsCell('$C$10', empty)).toBe(true);
    expect(seriesNameIsCell('C$10', empty)).toBe(true);
    expect(seriesNameIsCell('A1', empty)).toBe(true); // (no element A)
    expect(seriesNameIsCell('XY12', empty)).toBe(true);
  });

  it('is never a cell when it is no cell address', () => {
    expect(seriesNameIsCell('Yield', () => true)).toBe(false);
    expect(seriesNameIsCell('Run 2', () => true)).toBe(false);
    expect(seriesNameIsCell('', () => true)).toBe(false);
  });
});
