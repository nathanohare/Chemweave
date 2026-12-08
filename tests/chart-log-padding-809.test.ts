// @vitest-environment jsdom
//
// Bubble charts and scatter charts with sticks keep clear of the plot's edges. On a log axis that padding is
// divided off and multiplied on (a share of the decades the data spans), so the lower bound stays above zero and
// points under 1 still show. The numbers are made-up data for the drawing, not chemistry.
import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, chartData, type Chart, type ChartKind } from '../src/sheet/chart';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';

type TextItem = Extract<Item, { kind: 'text' }>;

function draw(kind: ChartKind, rows: number[][], tweak: (c: Chart) => void) {
  const wb = new Workbook();
  wb.edit('fill', () => {
    ['x', 'y', 'size'].slice(0, rows[0].length).forEach((h, c) => wb.sheet.setInput(0, c, h));
    rows.forEach((r, i) => r.forEach((v, c) => wb.sheet.setInput(i + 1, c, String(v))));
  });
  const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: rows.length, c2: rows[0].length - 1 }, kind);
  c.legend = 'none';
  tweak(c);
  const v = new VectorContext();
  drawChart(v, c, chartData(wb, wb.sheet, c), 400, 300);
  return v.items.filter((i): i is TextItem => i.kind === 'text').map((t) => t.text);
}

describe('log-axis padding for bubbles and sticks', () => {
  it('a bubble chart on a log x axis keeps its points under 1 (the axis reaches below 0.1)', () => {
    const labels = draw('bubble', [[0.1, 2, 1], [1, 3, 2], [100, 4, 3]], (c) => { c.x.log = true; });
    // (log ticks are powers of ten: the axis starts at 0.01 or 0.1, never back at 1)
    expect(labels.some((t) => t === '0.1' || t === '0.01')).toBe(true);
  });
  it('a bubble chart on a log y axis keeps its points under 1', () => {
    const labels = draw('bubble', [[1, 0.1, 1], [2, 1, 2], [3, 100, 3]], (c) => { c.y.log = true; });
    expect(labels.some((t) => t === '0.1' || t === '0.01')).toBe(true);
  });
  it('a scatter chart with sticks on a log x axis keeps its points under 1', () => {
    const labels = draw('scatter', [[0.1, 2], [1, 3], [100, 4]], (c) => { c.x.log = true; c.series[0].sticks = true; });
    expect(labels.some((t) => t === '0.1' || t === '0.01')).toBe(true);
  });
});
