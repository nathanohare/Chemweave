// Numbers whose power of ten has an en dash for its minus (1.2E–5, as Word's AutoFormat or a PDF gives it). The values are
// made up: only how a number is written is tested.

import { describe, expect, it } from 'vitest';
import { firstNumber, sortParagraphs } from '../src/document/sort';
import { cellNumbers, cellShiftRanges, parseUserTable, sortRows, tableTsv } from '../src/kb/tables';

const imported = (values: string[]) => parseUserTable(`Name,Value\n${values.map((v, i) => `Example ${i + 1},${v}`).join('\n')}`, 'Example', 'example')!;
const sorted = (values: string[], down = false) => {
  const t = imported(values);
  return sortRows(t.rows.map((row) => ({ row })), t.columns[1], down).map((m) => m.row.value);
};

describe('a power of ten with an en dash in the Knowledge Base', () => {
  it('is one number, in every form a power is written', () => {
    for (const t of ['1.2E–5', '1.2e–5', '1.2 E–5', '1.2 × 10–5', '1.2 x 10^–5', '1.2 × 10 ^ –5', '<1.2E–5', '~ 1.2E–5']) expect(cellNumbers(t), t).toEqual([1.2e-5]);
    expect(cellNumbers('–1.2E–5')).toEqual([-1.2e-5]);
    expect(cellNumbers('.5E–5')).toEqual([0.5e-5]);
    expect(cellNumbers('1.2E–5, 3E–4 (approx.)')).toEqual([1.2e-5, 3e-4]);
  });

  it('leaves a range its dash', () => {
    expect(cellNumbers('1E–5–2E–5')).toEqual([1e-5, 2e-5]);
    expect(cellNumbers('1E-5 – 2E-5')).toEqual([1e-5, 2e-5]);
    expect(cellNumbers('1E5–2E5')).toEqual([1e5, 2e5]);
    expect(['10–5', '3–4', '1 – 2E–5'].map(cellNumbers)).toEqual([[10, 5], [3, 4], [1, 2e-5]]);
    expect(cellNumbers('2 ×10³ M–5')).toEqual([2000, 5]);
    expect(cellShiftRanges('3.69–3.46')).toEqual([[3.46, 3.69]]);
    expect(cellNumbers('')).toEqual([]);
  });

  it('leaves a range of compound labels, and of portions, its dash', () => {
    expect(['3e–3g', '3e–4b', '12e–12h, 14', '(3e–3g)'].map(cellNumbers)).toEqual([[3, 3], [3, 4], [12, 12, 14], [3, 3]]);
    expect(['3e–5', '3e–3 g', '1.2e–3g', '3E–3g', '3e–3mg', '1e–3g/mL'].map((t) => cellNumbers(t)[0])).toEqual([3e-5, 3e-3, 1.2e-3, 3e-3, 3e-3, 1e-3]);
    expect(['3 × 10–15 mL', '3 x 10–20 mg', '2 × 10–15 min'].map(cellNumbers)).toEqual([[3, 10, 15], [3, 10, 20], [2, 10, 15]]);
    expect(['3 × 10–15', '3 × 10–5 mL', '3 × 10–15 M', '3 × 10–24 g'].map(cellNumbers)).toEqual([[3e-15], [3e-5], [3e-15], [3e-24]]);
  });

  it('makes an imported column sort as numbers and copy as numbers', () => {
    const t = imported(['1.2E–5', '0.001', '2E–7', '']);
    expect(t.columns[1].numeric).toBe(true);
    expect(sorted(['1.2E–5', '0.001', '2E–7', ''])).toEqual(['2E–7', '1.2E–5', 0.001, null]);
    expect(sorted(['1.2E–5', '0.001', '2E–7', ''], true)).toEqual([0.001, '1.2E–5', '2E–7', null]);
    expect(sorted(['1.2E–5'])).toEqual(['1.2E–5']);
    const copied = tableTsv(t, t.rows.map((row) => ({ row }))).split('\n').map((l) => l.split('\t')[1]);
    expect(copied).toEqual(['Value', '1.2E-5', '0.001', '2E-7', '']);
    expect(imported(['1.2E–5', 'about right']).columns[1].numeric).toBeFalsy();
  });

  it('sorts thousands of them', () => {
    const values = Array.from({ length: 3000 }, (_, i) => `${1 + (i % 9)}E–${1 + (i % 11)}`);
    const got = sorted(values).map((v) => Number(String(v).replace('–', '-')));
    expect(got).toEqual(values.map((v) => Number(v.replace('–', '-'))).sort((a, b) => a - b));
  });
});

describe('Sort by Number in a document', () => {
  it('reads a power with a minus sign or an en dash', () => {
    expect(['1.2E-5', '1.2E−5', '1.2E–5', '−1.2e–5 M', '.5E–5'].map(firstNumber)).toEqual([1.2e-5, 1.2e-5, 1.2e-5, -1.2e-5, 0.5e-5]);
    expect(['3–4', '1E5–2E5', '2e', ''].map(firstNumber)).toEqual([3, 1e5, 2, null]);
    expect(['3e–3g', 'Compounds 3e–4b', '3e–5', '1.2e–3g', '3e–3 g'].map(firstNumber)).toEqual([3, 3, 3e-5, 1.2e-3, 3e-3]);
    const doc = { runs: [{ text: '1.2E–5\n0.001\n2E−7' }] };
    expect(sortParagraphs(doc as never, 0, 2, { keys: [{ type: 'number' }] })?.runs.map((r) => r.text).join('')).toBe('2E−7\n1.2E–5\n0.001');
  });
});
