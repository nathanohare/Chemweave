// @vitest-environment jsdom
//
// Charts on a log axis: error bars that reach zero or below run to the axis' lower edge (not NaN, which drops the
// bar), a straight fit is drawn as the curve it is on a log axis, and a zero or negative value does not pull the
// axis range down to 1 (hiding every point below 1). The numbers are made-up data for the drawing, not chemistry.
import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, chartData, type Chart } from '../src/sheet/chart';
import { drawChart, numAxis } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';

type PathItem = Extract<Item, { kind: 'path' }>;
const paths = (items: Item[]) => items.filter((i): i is PathItem => i.kind === 'path');
const points = (p: PathItem) => p.segs.filter((s) => s.k !== 'Z').map((s) => s as { x: number; y: number });

function scatter(xs: number[], ys: number[], tweak: (c: Chart) => void) {
  const wb = new Workbook();
  wb.edit('fill', () => {
    wb.sheet.setInput(0, 0, 'x'); wb.sheet.setInput(0, 1, 'y');
    xs.forEach((x, i) => { wb.sheet.setInput(i + 1, 0, String(x)); wb.sheet.setInput(i + 1, 1, String(ys[i])); });
  });
  const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: xs.length, c2: 1 }, 'scatter');
  c.legend = 'none';
  tweak(c);
  const data = chartData(wb, wb.sheet, c);
  const v = new VectorContext();
  drawChart(v, c, data, 360, 240);
  return { items: v.items, data };
}

describe('error bars on a log axis', () => {
  it('draw to the lower edge when they reach zero, not to NaN', () => {
    // 1 ± 1 reaches 0, which a log axis (from 0.1 here) cannot show: the bar runs to the axis' lower edge
    const { items } = scatter([1, 2], [1, 10], (c) => { c.y.log = true; c.y.min = 0.1; c.series[0].errors = { kind: 'fixed', value: 1 }; });
    const bars = paths(items).filter((p) => p.stroke?.color === '#404040' && p.segs.length);
    expect(bars.length).toBeGreaterThan(0);
    const all = bars.flatMap(points);
    expect(all.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    // (the plot's lower edge: the bottom of the axis lines, the grey path from the plot's corner)
    const axis = paths(items).find((p) => p.stroke?.color === '#bfbfbf')!;
    const bottom = Math.max(...points(axis).map((p) => p.y));
    const first = points(bars[0]).filter((p) => p.x === points(bars[0])[0].x);
    expect(Math.abs(Math.max(...first.map((p) => p.y)) - bottom)).toBeLessThan(2); // (the axis line is drawn on a half pixel)
  });
});

describe('a fitted line on a log x axis', () => {
  it('follows its curve closely (the samples are spread along the axis, not along the values)', () => {
    // y = x exactly; on x from 1 to 1000 (log) and y from 0 to 10 (the line is cut off above), the line is the curve y = 10^(3 f) at a fraction f across
    const { items } = scatter([1, 10, 100, 1000], [1, 10, 100, 1000], (c) => { c.x.log = true; c.y.min = 0; c.y.max = 10; c.series[0].fit = { kind: 'linear', color: '#123456' }; });
    const axis = points(paths(items).find((p) => p.stroke?.color === '#bfbfbf')!);
    const left = Math.min(...axis.map((p) => p.x)), right = Math.max(...axis.map((p) => p.x));
    const top = Math.min(...axis.map((p) => p.y)), bottom = Math.max(...axis.map((p) => p.y));
    const fit = paths(items).filter((p) => p.stroke?.color === '#123456').flatMap(points);
    expect(fit.length).toBeGreaterThan(10);
    const worst = Math.max(...fit.map((p) => Math.abs(p.y - (bottom - (Math.pow(10, 3 * ((p.x - left) / (right - left))) / 10) * (bottom - top)))));
    expect(worst).toBeLessThan(3);
  });
});

describe('error bar caps on a log axis', () => {
  const lines = (ys: number[]) => {
    const { items } = scatter([1, 2], ys, (c) => { c.y.log = true; c.y.min = 0.1; c.series[0].errors = { kind: 'fixed', value: 1 }; });
    // each line of the bars and each cap starts with a move
    return paths(items).filter((p) => p.stroke?.color === '#404040').reduce((n, p) => n + p.segs.filter((g) => g.k === 'M').length, 0);
  };
  it('has no cap at an end cut off at the axis edge, only at the real ends', () => {
    // 1 ± 1 is a bar and one cap (its top); 10 ± 1 a bar and two caps
    expect(lines([1, 10])).toBe(5);
  });
  it('draws nothing for a point that is not plotted (zero on a log axis)', () => {
    expect(lines([0, 10])).toBe(3);
  });
});

describe('a fitted line on a log axis', () => {
  it('bends with the axis: many points, not a straight two-point line', () => {
    // y = 10 + 10x exactly (a straight line on a linear axis), on a log value axis it is a curve
    const { items } = scatter([1, 2, 3, 4, 5], [20, 30, 40, 50, 60], (c) => { c.y.log = true; c.series[0].fit = { kind: 'linear', color: '#123456' }; });
    const fit = paths(items).filter((p) => p.stroke?.color === '#123456').flatMap(points);
    expect(fit.length).toBeGreaterThan(10);
    const a = fit[0], b = fit[fit.length - 1];
    const off = Math.max(...fit.map((p) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y)));
    expect(off).toBeGreaterThan(1);
  });

  it('is still a straight line on linear axes', () => {
    const { items } = scatter([1, 2, 3, 4, 5], [20, 30, 40, 50, 60], (c) => { c.series[0].fit = { kind: 'linear', color: '#123456' }; });
    const fit = paths(items).filter((p) => p.stroke?.color === '#123456').flatMap(points);
    const a = fit[0], b = fit[fit.length - 1];
    const off = Math.max(...fit.map((p) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y)));
    expect(off).toBeLessThan(0.01);
  });
});

describe('a log axis ignores values it cannot show when it picks its range', () => {
  it('keeps points below 1 on the axis when another point is zero', () => {
    const { items, data } = scatter([1, 2, 3], [0.01, 0, 100], (c) => { c.y.log = true; });
    expect(data[0].ys).toEqual([0.01, 0, 100]);
    // the axis starts at 0.01 (a power of ten at or below the smallest positive value), not at 1: its labels say so
    const labels = items.filter((i): i is Extract<Item, { kind: 'text' }> => i.kind === 'text').map((t) => t.text);
    expect(labels).toContain('0.01');
  });

  it('numAxis with a lower bound of zero or less falls back to the powers of ten covering the data', () => {
    const a = numAxis(0.01, 100, { log: true, min: 0 }, 'auto');
    expect(a.min).toBeCloseTo(0.01, 12);
    expect(a.max).toBe(100);
  });
});

describe('a fitted line on a horizontal bar chart', () => {
  it('runs along the categories (down the page) with the values across, not transposed', () => {
    const wb = new Workbook();
    wb.edit('fill', () => {
      wb.sheet.setInput(0, 1, 'y');
      ['a', 'b', 'c', 'd'].forEach((name, i) => { wb.sheet.setInput(i + 1, 0, name); wb.sheet.setInput(i + 1, 1, String(20 + 10 * i)); });
    });
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'bar');
    c.legend = 'none';
    c.series[0].color = '#445566';
    c.series[0].fit = { kind: 'linear', color: '#123456' };
    const data = chartData(wb, wb.sheet, c);
    const v = new VectorContext();
    drawChart(v, c, data, 360, 240);
    const fit = paths(v.items).filter((p) => p.stroke?.color === '#123456').flatMap(points);
    const bars = paths(v.items).filter((p) => p.fill === '#445566').map((p) => points(p));
    expect(bars).toHaveLength(4);
    const centreY = bars.map((b) => (Math.min(...b.map((q) => q.y)) + Math.max(...b.map((q) => q.y))) / 2);
    // the line goes from the first bar's row to the last one's
    // (the dashes may leave a gap at an end: a few pixels of room)
    expect(Math.abs(Math.min(...fit.map((p) => p.y)) - Math.min(...centreY))).toBeLessThan(4);
    expect(Math.abs(Math.max(...fit.map((p) => p.y)) - Math.max(...centreY))).toBeLessThan(4);
    // and at the first bar's row it stands where that bar ends (the fit is exact here)
    // (a bar chart's first category is at the foot of the plot: its axis runs from the bottom up, ECMA-376 Part 1, 21.2.2)
    const first = fit.reduce((m, p) => (Math.abs(p.y - centreY[0]) < Math.abs(m.y - centreY[0]) ? p : m));
    expect(Math.abs(first.x - Math.max(...bars[0].map((q) => q.x)))).toBeLessThan(4);
  });
});

describe('axis tick labels for very small steps', () => {
  // (the labels of ticks 1e-12 apart were all 0.0000000000)
  it('tell the ticks apart', () => {
    const a = numAxis(0, 5e-12, {}, 'auto');
    const labels = a.ticks.map((t) => a.label(t));
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.every((l) => !/^0\.0+$/.test(l) || l === '0')).toBe(true);
    expect(labels).toContain('1E-12');
  });
  it('keep their decimals for steps that fit', () => {
    const a = numAxis(0, 0.5, {}, 'auto');
    expect(a.ticks.map((t) => a.label(t))).toEqual(['0.0', '0.1', '0.2', '0.3', '0.4', '0.5']);
    const b = numAxis(0, 2.5e-7, {}, 'auto');
    expect(b.label(5e-8)).toBe('0.00000005');
  });
});

describe('axis tick labels for a tiny step far from zero', () => {
  it('tell neighbouring ticks apart', () => {
    const a = numAxis(1.00000000001, 1.00000000005, {}, 'auto');
    const labels = a.ticks.map((t) => a.label(t));
    expect(labels.length).toBeGreaterThan(2);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
