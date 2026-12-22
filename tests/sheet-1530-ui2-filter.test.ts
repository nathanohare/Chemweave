// The value typed into a filter's test on a column (src/sheet/filter-value.ts). Every sheet is built here.

import { describe, it, expect } from 'vitest';
import { filterText, filterValue } from '../src/sheet/filter-value';
import { Workbook, type Sheet } from '../src/sheet/workbook';

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const put = (s: Sheet, c: number, values: (string | number)[]) => values.forEach((v, r) => s.setInput(r, c, String(v)));

describe('the value typed into a filter', () => {
  it('stays text in a column of text, and when it is no number', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => { s.patchStyle(R(0, 0, 3, 0), { numFmt: '@' }); put(s, 0, ['Code', '1-2', '1-3']); put(s, 1, ['MW', 100, 'n/a']); });
    const rows = { r1: 1, r2: 2 };
    expect(filterValue(s, rows, 0, '1-2')).toBe('1-2');
    expect(filterValue(s, rows, 0, '5')).toBe(5);
    expect(filterValue(s, rows, 1, '1,000')).toBe(1000);
    expect(filterValue(s, rows, 1, 'n/a')).toBe('n/a');
    expect(filterText(s, rows, 1, 1000)).toBe('1000');
    expect(filterText(s, rows, 1, 'n/a')).toBe('n/a');
  });
});
