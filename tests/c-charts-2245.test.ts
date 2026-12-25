// @vitest-environment jsdom
//
// Coordinators #2245: charts here and in Office files. One describe for each line of changes/c-charts-2245.md, in its order.

import { describe, expect, it } from 'vitest';
import { cachesOf } from '../src/io/office-chart';
import { chartXml } from '../src/io/xlsx-chart';
import { chartItems } from '../src/render/chart-draw';
import { chartData, chartFromRange, type Chart, type SeriesData } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { withStacking } from '../src/ui/sheet-chart-ui';

const base = (more: Partial<Chart>): Chart => ({ id: 1, kind: 'column', series: [{ y: 'A1:A2' }], x: {}, y: {}, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, ...more });
const one = (more: Partial<SeriesData>): SeriesData => ({ name: 's', cats: [], xs: [], ys: [], color: '#4472c4', index: 0, ...more }) as SeriesData;
/** The texts drawn, each with where it is and how large. */
const texts = (c: Chart, d: SeriesData[]) => chartItems(c, d).flatMap((i) => (i.kind === 'text' ? [{ t: i.text, x: i.x, y: i.y, size: i.size }] : []));
/** Whether something is drawn lowered: smaller, right after `before`. */
const lowered = (c: Chart, d: SeriesData[], before: string, t: string) => { const all = texts(c, d); return all.some((x, k) => x.t === t && all[k - 1]?.t === before && x.size < all[k - 1].size); };

describe('a 100% stacked chart with a percent format of its own', () => {
  it('goes back to plain numbers when 100% is turned off', () => {
    const c = base({ stacked: true, percent: true, y: { numFmt: '0.0%', min: 0 } });
    expect(withStacking(c, true, false).y.numFmt).toBeUndefined();
    expect(withStacking({ ...c, y: { numFmt: '0.0"%"' } }, true, false).y.numFmt).toBe('0.0"%"');
    expect(withStacking(base({ stacked: true, y: { numFmt: '0.0%' } }), true, true).y.numFmt).toBe('0.0%');
  });
});

describe('a fitted curve that peaks between two points', () => {
  it('stays inside the value axis', () => {
    // no source needed: the parabola y = 100 − 16(x − 2.5)² is 96 at 2 and 3, and 100 between them
    const xs = [1, 2, 3, 4], ys = [64, 96, 96, 64];
    const top = (color: string) => Math.max(...texts(base({ kind: 'scatter', series: [{ x: 'A1:A4', y: 'B1:B4', fit: { kind: 'poly2', color } }] }), [one({ xs, cats: xs.map(String), ys: ys.map((y) => y * 1.03) })]).map((x) => Number(x.t)).filter(Number.isFinite));
    expect(top('#000000')).toBeGreaterThanOrEqual(103);
  });
});

describe('groups of a box and whisker chart in two levels', () => {
  const box = base({ kind: 'box', series: [{ x: 'B1:B2', y: 'C1:C2' }], boxes: {} });
  it('are one box each, also where their labels read the same together', () => {
    const got = texts(box, [one({ cats: ['1', 'A 1'], xs: [1, 2], ys: [5, 9], levels: [['Run A', 'Run']] })]).map((x) => x.t);
    expect(got.filter((t) => t === 'Run A 1')).toHaveLength(2);
  });
});

describe('the inner labels of a box and whisker chart in two levels', () => {
  it('show as their cells do, in percent', () => {
    const got = texts(base({ kind: 'box', series: [{ x: 'B1:B2', y: 'C1:C2' }], boxes: {} }), [one({ cats: ['0.05', '0.1'], texts: ['5%', '10%'], xs: [0.05, 0.1], ys: [5, 9], levels: [['Run A', '']] })]).map((x) => x.t);
    expect(got).toEqual(expect.arrayContaining(['Run A 5%', 'Run A 10%']));
  });
});

describe('a box and whisker chart of a PowerPoint file with numbers as labels in two levels', () => {
  it('keeps the outer level', () => {
    const CX = 'http://schemas.microsoft.com/office/drawing/2014/chartex';
    const lvl = (...v: number[]) => `<cx:lvl ptCount="${v.length}">${v.map((x, i) => `<cx:pt idx="${i}">${x}</cx:pt>`).join('')}</cx:lvl>`;
    const doc = new DOMParser().parseFromString(`<cx:chartSpace xmlns:cx="${CX}"><cx:chartData><cx:data id="0"><cx:numDim type="cat"><cx:f>Sheet1!$A$2:$B$4</cx:f>${lvl(1, 2, 3)}${lvl(25, 25, 40)}</cx:numDim><cx:numDim type="val"><cx:f>Sheet1!$C$2:$C$4</cx:f>${lvl(5, 6, 7)}</cx:numDim></cx:data></cx:chartData></cx:chartSpace>`, 'application/xml');
    expect(cachesOf(doc).map((c) => [c.ref.replace(/\$/g, ''), c.values.map(Number)])).toEqual([['Sheet1!B2:B4', [1, 2, 3]], ['Sheet1!A2:A4', [25, 25, 40]], ['Sheet1!C2:C4', [5, 6, 7]]]);
  });
});

describe('Label Number Format of a pie that shows percentages', () => {
  it('sets their decimals, here and in Excel', () => {
    const c = base({ kind: 'pie', series: [{ x: 'A1:A2', y: 'B1:B2', labels: true, labelFmt: '0.00' }] }), d = [one({ cats: ['a', 'b'], xs: [1, 2], ys: [1, 2] })];
    expect(texts(c, d).map((x) => x.t)).toEqual(expect.arrayContaining(['33.33%', '66.67%']));
    expect(chartXml(c, d)).toContain('formatCode="0.00%"');
    expect(chartXml({ ...c, series: [{ ...c.series[0], pieLabels: 'value' }] }, d)).toContain('formatCode="0.00"');
  });
});

describe('a chart title taken from a column heading', () => {
  it('keeps the lowered numbers of a formula', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('fill', () => [['run', 'H2O (mL)'], ['a', '1'], ['b', '2']].forEach((row, i) => row.forEach((v, j) => s.setInput(i, j, v))));
    s.setCell(0, 1, { input: 'H2O (mL)', runs: [{ text: 'H' }, { text: '2', pos: 'sub' }, { text: 'O (mL)' }] } as never);
    const c = chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column');
    expect(c.title).toBe('H_{2}O (mL)');
    expect(lowered(c, chartData(wb, s, c), 'H', '2')).toBe(true);
    wb.edit('plain', () => s.setCell(0, 1, { input: 'k_obs' }));
    expect(chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column').title).toBe('k_obs');
  });
});

describe('category names of a chart', () => {
  const water = [{ text: 'H', pos: 'base' as const }, { text: '2', pos: 'sub' as const }, { text: 'O', pos: 'base' as const }];
  it('keep their lowered numbers beside their groups on one line', () => {
    const d = [one({ cats: ['H2O', 'EtOH'], xs: [1, 2], ys: [5, 9], levels: [['Run A', '']], looks: new Map([['H2O', water]]) })];
    expect(lowered(base({ oneLevel: true }), d, 'Run A H', '2') || lowered(base({ oneLevel: true }), d, 'H', '2')).toBe(true);
  });
  it('are not drawn as another that starts the same when cut short', () => {
    const long = 'H2O2 by weight of the whole mixture after a day', other = 'H2O and nothing else at all in this very long name';
    const d = [one({ cats: [long, other], xs: [1, 2], ys: [5, 9], looks: new Map([[other, [{ text: 'H', pos: 'base' as const }, { text: '2', pos: 'sub' as const }, { text: other.slice(2), pos: 'base' as const }]]]) })];
    const c = base({ kind: 'bar', w: 120, h: 120, series: [{ x: 'A1:A2', y: 'B1:B2' }] });
    const cut = texts(c, d).filter((x) => x.t.startsWith('H'));
    expect(cut.some((x) => /^H2.*…$/.test(x.t)), JSON.stringify(cut)).toBe(true);
  });
});
