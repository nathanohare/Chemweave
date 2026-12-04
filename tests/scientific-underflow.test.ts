import { describe, expect, it } from 'vitest';
import { cellNumbers, sortRows } from '../src/kb/tables';

describe('Scientific notation at the smallest positive number', () => {
  it('sorts signed Knowledge Base values on either side of zero', () => {
    const positive = '4.9 × 10⁻³²⁴';
    const negative = '−4.9 × 10⁻³²⁴';
    expect(cellNumbers(`${positive}, ${negative}`)).toEqual([Number.MIN_VALUE, -Number.MIN_VALUE]);
    const rows = [positive, '0', negative].map((value) => ({ row: { value } }));
    expect(sortRows(rows, { key: 'value', label: 'Value', numeric: true }, false).map(({ row }) => row.value))
      .toEqual([negative, '0', positive]);
  });
});
