// What stands in the way of results on a sheet, and the limits of a dashboard's sizes (batch 887).

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { inTheWay } from '../src/sheet/placement';
import { shownSize, tableRows, textSize, tileGap } from '../src/sheet/tile-sizes';

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });

describe('what is in the way of results', () => {
  it('merged cells reaching out of the last report are in the way once the report grows over the rest of them', () => {
    const s = new Workbook(['Sheet1']).sheet, last = R(0, 0, 3, 1);
    s.wb.edit('merge', () => { s.merge(R(3, 1, 3, 2)); s.merge(R(0, 0, 0, 1)); });
    expect(inTheWay(s, last, { last })).toBeNull();
    expect(inTheWay(s, R(0, 0, 5, 1), { last })).toBeNull();
    expect(inTheWay(s, R(0, 0, 3, 2), { last })).toMatchObject({ what: 'merge', at: R(3, 1, 3, 2) });
  });
});

describe('dashboard sizes', () => {
  it('a value that is no number is as if none were given', () => {
    expect([tableRows(Number.NaN), tableRows(undefined), tableRows(-5), tableRows(12)]).toEqual([200, 200, 1, 12]);
    expect([tileGap(Number.NaN), tileGap(-5), tileGap(0)]).toEqual([10, 0, 0]);
    expect([shownSize(Number.NaN, textSize), shownSize(undefined, textSize), shownSize(-20, textSize)]).toEqual([undefined, undefined, 4]);
  });
});
