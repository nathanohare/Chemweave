// A chart's data read for all its series together: a limit in proportion to the cells it is over.
import { describe, expect, it } from 'vitest';
import type { Series } from '../src/sheet/chart';
import { chartData } from '../src/sheet/chart';
import { chartBoxData, valuesIn } from '../src/render/chart-box-paint';
import { BoxCache, ChartBox, boxBook, boxData, newChartBox } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { chartSvg, percentData } from '../src/render/chart-draw';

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
    const cells = sparse(50_000);
    cells[49_999] = ['', '85', '1'];
    const b = box(cells, (s) => [{ ...s, ...plain, y: `=(${blocks},Sheet1!$B$1:$B$1)` }]);
    const { wb, sheet } = boxBook(b);
    sheet.hiddenCols.set(2, true);
    sheet.lastCol = 2;
    // (150 × 50,000 hidden cells are past the limit, so the series is left out)
    expect(chartData(wb, sheet, b.chart)[0].ys).toEqual([]);
  }, 60_000);

  it('leaves nothing out of a few long columns with few numbers in them', () => {
    // six series of 175,000 rows with about 120 numbers each
    const rows = 175_000, cells = Array.from({ length: rows }, (_, r): string[] => (r % 1500 === 0 || r === rows - 1 ? Array.from({ length: 7 }, (_x, c) => String(r + c)) : []));
    const b = box(cells, (s) => Array.from({ length: 6 }, (_, i) => ({ ...s, name: undefined, x: `=Sheet1!$A$1:$A$${rows}`, y: `=Sheet1!$${'BCDEFG'[i]}$1:$${'BCDEFG'[i]}$${rows}` })));
    b.chart.kind = 'scatter';
    expect(boxData(b).map((d) => [d.ys.length, d.ys[rows - 1], d.xs[rows - 1], d.cut])).toEqual(Array.from({ length: 6 }, (_, i) => [rows, rows + i, rows - 1, undefined]));
  });

  it('reads whole columns only as far as they are filled when one other column is long', () => {
    // thirty series over whole columns of three numbers, beside one of a million
    const wb = new Workbook();
    wb.sheet.setInput(0, 40, '=SEQUENCE(1000000)');
    for (let c = 0; c < 30; c++) for (let r = 0; r < 3; r++) wb.sheet.setInput(r, c, String(r + c));
    const first = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78']]).chart, col = (c: number) => (c < 26 ? '' : 'A') + String.fromCharCode(65 + (c % 26));
    const data = chartData(wb, wb.sheet, { ...first, series: Array.from({ length: 30 }, (_, i) => ({ ...first.series[0], ...plain, y: `=Sheet1!$${col(i)}:$${col(i)}` })) });
    expect(data.map((d) => d.ys.slice(0, 3))).toEqual(Array.from({ length: 30 }, (_, i) => [i, i + 1, i + 2]));
    expect(data.some((d) => d.cut)).toBe(false);
  }, 60_000);

  it('says in the chart when a series is left out, and draws no shares of a part of the whole', () => {
    const b = box(sparse(100_000), (s) => Array.from({ length: 60 }, () => ({ ...s, ...plain, y: '=Sheet1!$B$1:$B$100000' })));
    const data = boxData(b), svg = (percent: boolean) => chartSvg({ ...b.chart, stacked: true, percent, w: 600, h: 400, legend: 'none' }, data);
    expect(data[0].cut).toBeUndefined();
    expect(data[59]).toMatchObject({ cut: true, ys: [], cats: [] });
    expect(svg(false)).toContain('too much data');
    const bars = (x: string) => x.split(data[0].color).length - 1;
    expect(bars(svg(false))).toBeGreaterThan(0);
    expect(bars(svg(true))).toBe(0);
    expect(chartSvg(b.chart, data.slice(0, 1))).not.toContain('too much data');
  }, 60_000);

  it('leaves out a whole series when its bubble sizes or error amounts are past the limit, not only those', () => {
    const y = '=Sheet1!$B$1:$B$100000';
    for (const kind of ['bubble', 'scatter'] as const) {
      const b = box(sparse(100_000), (s) => Array.from({ length: 40 }, () => ({ ...s, ...plain, y, ...(kind === 'bubble' ? { size: y } : { errors: { kind: 'cells' as const, plus: y } }) })));
      b.chart.kind = kind;
      const data = boxData(b);
      expect(data.some((d) => d.cut)).toBe(true);
      for (const d of data) {
        const more = kind === 'bubble' ? d.sizes! : d.plus!;
        expect(more).toHaveLength(d.ys.length);
        if (!d.cut) expect([d.ys[99_999], more[99_999]]).toEqual([85, 85]);
      }
    }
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
    // (only that array: what comes after it is worked out as usual)
    const after = box([['=SEQUENCE(600000)', '=SEQUENCE(600000)'], ['', '', '=39*2'], ['', '', '=C2+7']], (x) => [{ ...x, ...plain, y: '=Sheet1!$C$2:$C$3' }]);
    expect(boxData(after)[0].ys).toEqual([78, 85]);
    // (an array worked out again counts once)
    const again = boxBook(box([['=SEQUENCE(600000,1,INDIRECT("B1"))', '1']], (s) => [s])).sheet;
    expect(again.value(599_999, 0)).toBe(600_000);
  }, 60_000);

  it('keeps each value on its category in a union after columns read only as far as they are filled', () => {
    const wb = new Workbook(), s = wb.sheet;
    s.setInput(1_048_575, 25, '1');
    s.setInput(0, 0, '3');
    s.setInput(0, 1, '10');
    const first = newChartBox('line').chart;
    const data = chartData(wb, s, { ...first, series: [...Array.from({ length: 17 }, () => '=Sheet1!$H:$H'), '=(Sheet1!$A$1:$A$500,Sheet1!$B$1:$B$5)'].map((y) => ({ ...first.series[0], ...plain, y })) });
    const { ys } = data[17];
    expect([ys[0], ys[500]]).toEqual([3, 10]);
  });

  it('is kept for the last few large charts, and read again for the others', () => {
    let made = 0;
    const cache = new BoxCache((b) => ({ of: b, n: ++made }), () => 1_500_000);
    const boxes = [1, 2, 3].map(() => box([['', '1']], (s) => [s]));
    const [a, b, c] = boxes.map((x) => cache.get(x));
    expect(cache.get(boxes[1])).toBe(b);
    expect(cache.get(boxes[2])).toBe(c);
    expect(cache.get(boxes[0])).toMatchObject({ of: a.of, n: 4 });
  });

  it('is kept for a page of the same large chart many times, its shared labels counted once', () => {
    const rows = 200, series = 500, cells = Array.from({ length: rows }, (_, r) => [`p${r}`, ...Array.from({ length: series }, (_, k) => String(r + k))]);
    const col = (n: number): string => (n < 26 ? '' : col(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
    const one = box(cells, (s) => Array.from({ length: series }, (_, k) => ({ ...s, x: `=Sheet1!$A$1:$A$${rows}`, y: `=Sheet1!$${col(k + 1)}$1:$${col(k + 1)}$${rows}` })));
    const first = chartBoxData(one);
    expect(valuesIn(first)).toBe(rows * series + rows);
    // (as are twenty more like it on the slide)
    for (let i = 0; i < 21; i++) chartBoxData({ ...one, chart: { ...one.chart } });
    expect(chartBoxData(one)).toBe(first);
  }, 60_000);

  it('reads the labels of different categories no further than the categories themselves', () => {
    // sixty series, each over a tall column of categories of its own, with a year at the top of each and one far down the first
    const rows = 100_000, n = 60, col = (c: number) => (c < 26 ? '' : String.fromCharCode(64 + Math.floor(c / 26))) + String.fromCharCode(65 + (c % 26));
    const cells = Array.from({ length: rows }, (_, r): string[] => (r === 0 ? Array.from({ length: n }, (_x, k) => String(2000 + k)) : r === rows - 1 ? ['1'] : []));
    const b = box(cells, (s) => Array.from({ length: n }, (_, k) => ({ ...s, ...plain, x: `=Sheet1!$${col(k)}$1:$${col(k)}$${rows}`, y: '=Sheet1!$A$1:$A$1' })));
    b.chart.x = { ...b.chart.x, numFmt: '0.0' };
    const data = boxData(b);
    expect(data.map((d) => d.texts?.[0])).toEqual(Array.from({ length: n }, (_, k) => `${2000 + k}.0`));
    expect(data.filter((d) => d.texts!.length !== d.cats.length)).toEqual([]);
    expect(data.reduce((sum, d) => sum + d.texts!.length, 0)).toBeLessThan(5_000_000);
    expect(data.some((d) => d.cut)).toBe(false);
  }, 60_000);

  it('has no shares of a 100% stacked chart to fit lines to when a series is left out', () => {
    const part = { name: 'a', xs: [1], cats: ['A'], ys: [1], color: '#000000', index: 0 };
    expect(percentData([part, { ...part, ys: [3] }]).map((d) => d.ys)).toEqual([[0.25], [0.75]]);
    expect(percentData([part, { ...part, ys: [], cut: true }]).map((d) => d.ys)).toEqual([[], []]);
  });
});
