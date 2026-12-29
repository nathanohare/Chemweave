// Two versions of a very wide table without IDs, one put below the other: the columns are added in one pass.
import { describe, expect, it } from 'vitest';
import { mergeTables } from '../src/si/table-merge';
import { colCount, insertColumn, padColumns, rowsOf } from '../src/si/tables';

const row = (n: number, text: string) => Array.from({ length: n }, (_, c) => ({ text: `${text}${c}` }));

describe('a very wide table put below the editor\'s', () => {
  it('adds its columns quickly', () => {
    const base = { rows: [row(2, 'a')], columns: ['left', 'left'] };
    const mine = { rows: [row(2, 'b')], columns: ['left', 'left'] };
    const theirs = { rows: [row(15000, 'c')], columns: [] };
    const t0 = performance.now();
    const got = mergeTables(base, mine, theirs, 40_000);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(colCount(got.table)).toBe(15000);
  }, 120_000);

  it('adds the same columns as one at a time', () => {
    const make = () => ({ rows: [row(2, 'a'), row(1, 'b')], columns: ['left'], widths: [10] }) as never;
    const a = make(), b = make();
    padColumns(a, 5);
    for (let c = 2; c < 5; c++) insertColumn(b, c);
    const bare = (t: Record<string, unknown>) => ({ rows: rowsOf(t as never), columns: t.columns, widths: t.widths });
    expect(bare(a)).toEqual(bare(b));
  });
});
