// A chart's data read for all its series together: a limit in proportion to the cells it is over.
import { describe, expect, it } from 'vitest';
import type { Series } from '../src/sheet/chart';
import { chartData } from '../src/sheet/chart';
import { BoxCache, ChartBox, boxBook, boxData, newChartBox } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { cachesOf } from '../src/io/office-chart';
import { JSDOM } from 'jsdom';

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

  it('is whole for a spreadsheet\'s arrays, whose values one formula gives', () => {
    const wb = new Workbook();
    wb.sheet.setInput(0, 0, '=SEQUENCE(100000,31)');
    const col = (c: number) => (c < 26 ? '' : 'A') + String.fromCharCode(65 + (c % 26));
    const first = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78']]).chart;
    const data = chartData(wb, wb.sheet, { ...first, series: Array.from({ length: 30 }, (_, i) => ({ ...first.series[0], name: undefined, x: '=Sheet1!$A$1:$A$100000', y: `=Sheet1!$${col(i + 1)}$1:$${col(i + 1)}$100000` })) });
    expect(new Set(data.map((s) => `${s.ys.length} ${s.cats.length}`))).toEqual(new Set(['100000 100000']));
    // (the last row's 31st number)
    expect(data[29].ys[99_999]).toBe(3_100_000);
    expect(data[29].cats[99_999]).toBe(String(3_100_000 - 30));
  }, 60_000);

  it('has long labels that many series share, on every one of them', () => {
    const long = 'Catalyst '.repeat(100);
    const b = box(Array.from({ length: 20_000 }, (_, r) => [long + (r % 2), '1']), (s) => Array.from({ length: 8 }, () => ({ ...s, name: undefined, x: '=Sheet1!$A$1:$A$20000', y: '=Sheet1!$B$1:$B$20000' })));
    expect(boxData(b).map((s) => [s.cats[0], s.cats[19_999]])).toEqual(Array.from({ length: 8 }, () => [long + 0, long + 1]));
  });

  it('has formulas that fill cells up to a limit for the chart', () => {
    const two = (n: number) => box([[`=SEQUENCE(${n})`, `=SEQUENCE(${n})`]], (s) => ['A', 'B'].map((c) => ({ ...s, ...plain, y: `=Sheet1!$${c}$1:$${c}$${n}` })));
    expect(boxData(two(1000)).map((s) => s.ys[999])).toEqual([1000, 1000]);
    const big = boxBook(two(600_000)).sheet;
    expect(big.values.size).toBeLessThan(700_000);
    expect(String(big.value(0, 1))).toContain('#SPILL!');
    // (an array worked out again counts once)
    const again = boxBook(box([['=SEQUENCE(600000,1,INDIRECT("B1"))', '1']], (s) => [s])).sheet;
    expect(again.value(599_999, 0)).toBe(600_000);
  }, 60_000);

  it('is kept for the last few large charts, and read again for the others', () => {
    let made = 0;
    const cache = new BoxCache((b) => ({ of: b, n: ++made }), () => 1_500_000);
    const boxes = [1, 2, 3].map(() => box([['', '1']], (s) => [s]));
    const [a, b, c] = boxes.map((x) => cache.get(x));
    expect(cache.get(boxes[1])).toBe(b);
    expect(cache.get(boxes[2])).toBe(c);
    expect(cache.get(boxes[0])).toMatchObject({ of: a.of, n: 4 });
  });

  it('takes the numbers cached in a file up to a limit for all its charts', () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const doc = new (new JSDOM('').window.DOMParser)().parseFromString(`<c:chartSpace xmlns:c="${C}"><c:numRef><c:f>Sheet1!$B$1:$B$100</c:f><c:numCache><c:ptCount val="100"/><c:pt idx="99"><c:v>5</c:v></c:pt></c:numCache></c:numRef></c:chartSpace>`, 'text/xml');
    const file = { left: 150 }, cut = { values: 0 };
    expect(cachesOf(doc, cut, file).map((x) => x.values.length)).toEqual([100]);
    expect(cut.values).toBe(0);
    expect(cachesOf(doc, cut, file)).toEqual([]);
    expect(cut.values).toBe(100);
  });
});
