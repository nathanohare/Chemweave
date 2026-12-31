// SORTBY by many whole columns, one value at the foot of the sheet that holds them: each empty row of each column took
// memory of its own, 0.2 GB a column.
import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';

describe('SORTBY by whole columns of a sheet with a value in its last row', () => {
  it('holds only the filled cells of each column', () => {
    const wb = new Workbook(['Data', 'Keys']), s = wb.sheet, keys = wb.sheets[1];
    ['b', 'a', 'c'].forEach((v, i) => s.typeInput(i, 0, v));
    [2, 1, 1].forEach((v, i) => keys.typeInput(i, 0, String(v)));
    keys.typeInput(2, 1, '1'); keys.typeInput(1048575, 1, '5');
    s.typeInput(0, 3, '=INDEX(SORTBY(A:A,Keys!A:A,1,Keys!B:B,1),1)&INDEX(SORTBY(A:A,Keys!A:A,1,Keys!B:B,1),2)&INDEX(SORTBY(A:A,Keys!A:A,1,Keys!B:B,1),3)');
    wb.recalc();
    // (c before a: both have 1 in the first column, and an empty cell comes last in the second)
    expect(s.value(0, 3)).toBe('cab');
    // (what the 26 columns of a sheet are read as)
    const host = (wb as unknown as { hostFor(home: unknown): { block(sheet: string, r: object): unknown[][] } }).hostFor(s);
    const rows = new Set(Array.from({ length: 26 }, (_, c) => host.block('Keys', { r1: 0, c1: c, r2: 1048575, c2: c })).flatMap((b) => [...new Set(b)]));
    expect(rows.size).toBeLessThan(200);
  }, 60_000);
});
