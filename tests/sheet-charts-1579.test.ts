// @vitest-environment jsdom
// Seven chart problems found by using the app in a browser (issue 1579): each test failed before its fix.
import { describe, it, expect } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { chartData, chartFromRange, type Chart, type ChartKind } from '../src/sheet/chart';
import { drawChart, hitPart, type ChartHits } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';

/** A sheet of typed cells and a chart of all of them. */
function charted(rows: string[][], kind: ChartKind, look: (c: Chart) => Chart = (c) => c): { wb: Workbook; sheet: Sheet; chart: Chart } {
  const wb = new Workbook(['Sheet1']);
  const sheet = wb.sheet;
  wb.edit('x', () => rows.forEach((r, i) => r.forEach((t, j) => { if (t !== '') sheet.setInput(i, j, t); })));
  const chart = look(chartFromRange(sheet, { r1: 0, c1: 0, r2: rows.length - 1, c2: rows[0].length - 1 }, kind));
  return { wb, sheet, chart };
}

const labeled = (c: Chart): Chart => ({ ...c, series: c.series.map((s) => ({ ...s, labels: true })) });

interface Text { t: string; x: number; y: number; w: number; size: number }
interface Fill { color: string; x: number; y: number; w: number; h: number }

/** What a chart draws: its words (each run's own place) and its filled boxes. */
function drawn({ wb, sheet, chart }: { wb: Workbook; sheet: Sheet; chart: Chart }): { items: Item[]; texts: Text[]; fills: Fill[]; hits: ChartHits } {
  const ctx = new VectorContext();
  const hits = drawChart(ctx, chart, chartData(wb, sheet, chart), chart.w, chart.h);
  const texts: Text[] = [], fills: Fill[] = [];
  for (const it of ctx.items) {
    if (it.kind === 'text') texts.push({ t: it.text, x: it.x, y: it.y, w: it.widths.reduce((a, b) => a + b, 0), size: it.size });
    if (it.kind === 'path' && it.fill) {
      const xs: number[] = [], ys: number[] = [];
      for (const s of it.segs) if (s.k !== 'Z') { xs.push(s.x); ys.push(s.y); }
      const x = Math.min(...xs), y = Math.min(...ys);
      fills.push({ color: it.fill, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
    }
  }
  return { items: ctx.items, texts, fills, hits };
}
const BLUE = '#4472c4', ORANGE = '#ed7d31';
const SOLVENTS = [['Solvent', 'Major', 'Minor'], ['THF', '70', '12'], ['MeOH', '55', '30'], ['DMF', '20', '65']];

describe('L5-02 ▸ data labels of stacked columns and bars', () => {
  /** Is the label in the middle of the piece? */
  const centered = (l: Text, r: Fill) => {
    expect(Math.abs(l.x + l.w / 2 - (r.x + r.w / 2))).toBeLessThan(1.5);
    // (its digits' middle: the baseline less a third or so of the text's size)
    expect(Math.abs(l.y - l.size * 0.35 - (r.y + r.h / 2))).toBeLessThan(1.5);
  };
  const pieces = (d: ReturnType<typeof drawn>, color: string) => d.fills.filter((f) => f.color === color && f.w > 12 && f.h > 0);
  for (const kind of ['column', 'bar'] as const) {
    for (const percent of [false, true]) {
      it(`sit in the middle of their own piece: ${percent ? '100% ' : ''}stacked ${kind}`, () => {
        const d = drawn(charted(SOLVENTS, kind, (c) => ({ ...labeled(c), stacked: true, ...(percent ? { percent } : {}) })));
        const major = pieces(d, BLUE), minor = pieces(d, ORANGE);
        ['70', '55', '20'].forEach((t, i) => centered(d.texts.filter((x) => x.t === t).sort((a, b) => a.size - b.size).find((x) => major[i] && x.x > major[i].x && x.x < major[i].x + major[i].w && x.y > major[i].y && x.y < major[i].y + major[i].h + 5)!, major[i]));
        ['12', '30', '65'].forEach((t, i) => centered(d.texts.find((x) => x.t === t)!, minor[i]));
      });
    }
  }

  it('of negative values sit in the piece below zero', () => {
    const d = drawn(charted([['Run', 'Gain', 'Loss'], ['A', '37', '-23'], ['B', '41', '-17']], 'column', (c) => ({ ...labeled(c), stacked: true })));
    centered(d.texts.find((x) => x.t === '-23')!, pieces(d, ORANGE)[0]);
    centered(d.texts.find((x) => x.t === '37')!, pieces(d, BLUE)[0]);
  });

  it('of a piece too small for its label are still at its middle, as Excel draws them, and one off the axis has none', () => {
    const d = drawn(charted([['Run', 'X', 'Y'], ['A', '71', '1'], ['B', '44', '33']], 'column', (c) => ({ ...labeled(c), stacked: true })));
    const small = d.fills.filter((f) => f.color === ORANGE).sort((a, b) => a.h - b.h)[0];
    centered(d.texts.find((x) => x.t === '1')!, small);
    const cut = drawn(charted([['Run', 'X', 'Y'], ['A', '71', '13'], ['B', '44', '33']], 'column', (c) => ({ ...labeled(c), stacked: true, y: { ...c.y, max: 50 } })));
    expect(cut.texts.some((x) => x.t === '13')).toBe(false);
    // (a piece cut off by the axis: its label in the middle of what shows)
    centered(cut.texts.find((x) => x.t === '71')!, cut.fills.filter((f) => f.color === BLUE && f.w > 12)[0]);
  });
});
