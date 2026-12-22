// A chart's data read for all its series together: a limit in proportion to the cells it is over.
import { describe, expect, it } from 'vitest';
import type { Series } from '../src/sheet/chart';
import { chartData } from '../src/sheet/chart';
import { ChartBox, boxBook, boxData, newChartBox } from '../src/sheet/chart-box';

/** A column chart of `cells`, with the series `of` makes from the first. */
function box(cells: string[][], of: (first: Series) => Series[]): ChartBox {
  const b = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78'], ['B', '85']]);
  b.chart.series = of(b.chart.series[0]);
  return { ...b, cells };
}
/** A sheet with a number at the top of column B and one far down it. */
const sparse = (rows: number): string[][] => [['', '78'], ...Array.from({ length: rows - 2 }, (): string[] => []), ['', '85']];
const plain = { name: undefined, x: undefined };

describe('the data of a chart with many series', () => {
  it('is read up to a limit for all of them together, the first series whole', () => {
    const b = box(sparse(100_000), (s) => Array.from({ length: 150 }, () => ({ ...s, ...plain, y: '=Sheet1!$B$1:$B$100000' })));
    const data = boxData(b);
    expect(data).toHaveLength(150);
    expect(data[0].ys).toHaveLength(100_000);
    expect(data[0].ys[99_999]).toBe(85);
    expect(data.reduce((n, s) => n + s.ys.length, 0)).toBeLessThan(5_000_000);
    // (what the series are over stays as it was)
    expect(b.chart.series[149].y).toBe('=Sheet1!$B$1:$B$100000');
  }, 60_000);

  it('counts hidden columns in each block of a union', () => {
    const blocks = Array.from({ length: 150 }, () => 'Sheet1!$C$1:$C$50000').join(',');
    const b = box(sparse(50_000), (s) => [{ ...s, ...plain, y: `=(${blocks},Sheet1!$B$1:$B$1)` }]);
    const { wb, sheet } = boxBook(b);
    sheet.hiddenCols.set(2, true);
    sheet.lastCol = 2;
    // (150 × 50,000 hidden cells are past the limit, so the block after them isn't read)
    expect(chartData(wb, sheet, b.chart)[0].ys).toEqual([]);
  }, 60_000);

  it('is whole for every series of a full block of cells', () => {
    const cells = Array.from({ length: 2000 }, (_, r) => Array.from({ length: 21 }, (_x, c) => String(r + c)));
    const col = (c: number) => String.fromCharCode(65 + c);
    const b = box(cells, (s) => Array.from({ length: 20 }, (_, i) => ({ ...s, name: undefined, x: '=Sheet1!$A$1:$A$2000', y: `=Sheet1!$${col(i + 1)}$1:$${col(i + 1)}$2000` })));
    const data = boxData(b);
    expect(data.map((s) => [s.ys.length, s.cats.length])).toEqual(Array.from({ length: 20 }, () => [2000, 2000]));
    expect(data[19].ys[1999]).toBe(1999 + 20);
  });

  it('has formulas that fill cells up to a limit for the chart', () => {
    const two = (n: number) => box([[`=SEQUENCE(${n})`, `=SEQUENCE(${n})`]], (s) => ['A', 'B'].map((c) => ({ ...s, ...plain, y: `=Sheet1!$${c}$1:$${c}$${n}` })));
    expect(boxData(two(1000)).map((s) => s.ys[999])).toEqual([1000, 1000]);
    const big = boxBook(two(600_000)).sheet;
    expect(big.values.size).toBeLessThan(700_000);
    expect(String(big.value(0, 1))).toContain('#SPILL!');
  }, 60_000);
});
