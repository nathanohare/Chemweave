// @vitest-environment jsdom
//
// Coordinators #2480 and #2477: small faults in charts and in very large sheets. One describe for each line of changes/c-chart-lows-2480.md, in its order.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser, type Rig } from './review-batch12-harness';
import { chartXml } from '../src/io/xlsx-chart';
import { chartItems } from '../src/render/chart-draw';
import { cellsPicture } from '../src/render/object-picture';
import { plainTitle, type Chart, type SeriesData } from '../src/sheet/chart';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { withStacking } from '../src/ui/sheet-chart-ui';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const base = (more: Partial<Chart>): Chart => ({ id: 1, kind: 'column', series: [{ y: 'A1:A2' }], x: {}, y: {}, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, ...more });
const one = (more: Partial<SeriesData>): SeriesData => ({ name: 's', cats: [], xs: [], ys: [], color: '#4472c4', index: 0, ...more }) as SeriesData;
const texts = (c: Chart, d: SeriesData[]) => chartItems(c, d).flatMap((i) => (i.kind === 'text' ? [{ t: i.text, x: i.x, y: i.y, size: i.size }] : []));
/** The largest number written on the value axis. */
const top = (c: Chart, d: SeriesData[]) => { const all = texts(c, d), under = Math.max(...all.map((x) => x.y)); return Math.max(...all.filter((x) => x.y < under).map((x) => Number(x.t.replace('−', '-'))).filter(Number.isFinite)); };

const water = [{ text: 'H', pos: 'base' as const }, { text: '2', pos: 'sub' as const }, { text: 'O', pos: 'base' as const }];

describe('names with their number in a treemap or Sankey chart', () => {
  /** What is drawn from the lowered 2 of H₂O on, or null where none is. */
  const after = (c: Chart, d: SeriesData[]) => { const all = texts(c, d), k = all.findIndex((x, i) => x.t === '2' && all[i - 1]?.t === 'H' && x.size < all[i - 1].size); return k < 0 ? null : all.slice(k + 1, k + 4).map((x) => x.t).join(''); };
  const levels = () => { const long = 'H2O and then a name that is far too long to be written whole here'; return { long, looks: new Map([['H2O', water], [long, [...water.slice(0, 2), { text: long.slice(2), pos: 'base' as const }]]]) }; };
  it('keep their subscripts', () => {
    const { long, looks } = levels();
    const d = (name: string) => [one({ cats: [name, name], ys: [600, 634], looks }), one({ cats: ['a', 'b'], ys: [600, 634], index: 1 })];
    const two = [{ x: 'A1:A2', y: 'C1:C2' }, { x: 'B1:B2', y: 'C1:C2' }];
    expect(after(base({ kind: 'treemap', series: two }), d('H2O'))).toMatch(/^O \(1234\)/);
    expect(after(base({ kind: 'treemap', w: 220, series: two }), d(long))).toMatch(/^O and.*…/);
    // (cut inside its number: the bracket is still there)
    const cut = [...Array(60)].map((_, k) => after(base({ kind: 'treemap', w: 70 + k, series: two }), d('H2O'))).filter((t) => t?.startsWith('O (') && t.includes('…'));
    expect(cut.length).toBeGreaterThan(0);
    expect(after(base({ kind: 'sankey', series: two }), d('H2O'))).toMatch(/^O \(1234\)/);
    expect(after(base({ kind: 'sankey', w: 300, series: two }), d(long))).toMatch(/^O.*… \(1234\)/);
  });
});

describe('a chart title as plain text', () => {
  it('has neither its markup nor its backslashes', () => {
    expect(['H_2O', 'H_{2}O', 'a\\_{b}', 'a\\_b^2', 'c\\\\d', ' x '].map(plainTitle)).toEqual(['H2O', 'H2O', 'a_{b}', 'a_b2', 'c\\d', 'x']);
  });
});

describe('the peak of a fitted polynomial', () => {
  const scatter = (xs: number[], ys: number[], fit: object, more: Partial<Chart> = {}) => top(base({ kind: 'scatter', series: [{ x: 'A1:A9', y: 'B1:B9', fit: fit as never }], ...more }), [one({ xs, cats: xs.map(String), ys })]);
  it('is inside the value axis', () => {
    // no source needed: y = 100 − (x − 6)² at 1 to 4 is 75 to 96, and 100 at 6, where the line is carried on to 9
    expect(scatter([1, 2, 3, 4], [75, 84, 91, 96].map((y) => y * 1.03), { kind: 'poly2', forward: 5 })).toBeGreaterThanOrEqual(103);
    // no source needed: four points at 10 through (0, 0), least squares y = 8.95x − 1.7x², 11.8 at its top
    expect(scatter([1, 2, 3, 4], [10, 10, 10, 10], { kind: 'poly2', intercept: 0 })).toBeGreaterThanOrEqual(11.7);
  });
  it('is found between points far closer together than the rest', () => {
    // no source needed: the parabola 100 − 16(x − 2.5)² is 64, 96 and 96 at 1, 2 and 3, and 100 between them; a cubic through those and a point at 1000 hardly differs there
    expect(scatter([1, 2, 3, 1000], [...[64, 96, 96].map((y) => y * 1.03), 50], { kind: 'poly3' })).toBeGreaterThanOrEqual(103);
  });
});

describe('the peak of a fitted polynomial on other axes', () => {
  it('is inside the value axis of stacked lines and of a log scale', () => {
    // no source needed: y = 180(x − 1) − 90(x − 1)² through 0, 90 and 0 is 67.5 at 2.5, over the 55 of the line under it there: 122.5
    const lines = base({ kind: 'line', stacked: true, series: [{ x: 'A1:A3', y: 'B1:B3' }, { x: 'A1:A3', y: 'C1:C3', fit: { kind: 'poly2' } as never }] });
    expect(top(lines, [one({ cats: ['1', '2', '3'], xs: [1, 2, 3], ys: [0, 10, 100] }), one({ cats: ['1', '2', '3'], xs: [1, 2, 3], ys: [0, 90, 0], index: 1 })])).toBeGreaterThanOrEqual(122);
    // no source needed: 103 − 1.03(x − 6)² at 1 to 4, and 103 at 6: past the 100 that a log axis of those points ends at
    const curve = base({ kind: 'scatter', y: { log: true }, series: [{ x: 'A1:A4', y: 'B1:B4', fit: { kind: 'poly2', forward: 5 } as never }] });
    expect(top(curve, [one({ xs: [1, 2, 3, 4], cats: ['1', '2', '3', '4'], ys: [77.25, 86.52, 93.73, 98.88] })])).toBeGreaterThan(100);
  });
});

describe('a value axis format with a space as wide as a percent sign', () => {
  it('stays when 100% is turned off', () => {
    const c = base({ stacked: true, percent: true, y: { numFmt: '0.0_%' } });
    expect(withStacking(c, true, false).y.numFmt).toBe('0.0_%');
    expect(withStacking({ ...c, y: { numFmt: '0.0%' } }, true, false).y.numFmt).toBeUndefined();
  });
});

describe('Label Number Format of a pie with optional decimals', () => {
  it('sets the decimals of its percentages, and one of another kind is not written for them', () => {
    const c = (labelFmt: string) => base({ kind: 'pie', series: [{ x: 'A1:A2', y: 'B1:B2', labels: true, labelFmt }] }), d = [one({ cats: ['a', 'b'], xs: [1, 2], ys: [1, 2] })];
    expect(texts(c('0.##'), d).map((x) => x.t)).toEqual(expect.arrayContaining(['33.33%', '66.67%']));
    expect(chartXml(c('0.0#'), d)).toContain('formatCode="0.0#%"');
    expect(chartXml(c('0.0" mg"'), d)).not.toContain(' mg');
    // (formats that hide small slices or all of them, and one with another part for negative numbers, are used and written as they are)
    const e = [one({ cats: ['a', 'b', 'c'], xs: [1, 2, 3], ys: [1, 49, 50] })], drawn = (f: string) => texts(c(f), e).map((x) => x.t).filter((t) => t.includes('%'));
    expect(drawn('[<0.05]"";0%')).toEqual(['49%', '50%']);
    expect(drawn('0.0%;-0.0;0.0')).toEqual(['1.0%', '49.0%', '50.0%']);
    expect(drawn(';;;')).toEqual([]);
    for (const f of ['[&lt;0.05]&quot;&quot;;0%', '0.0%;-0.0;0.0', ';;;']) expect(chartXml(c(f.replace('&lt;', '<').replace(/&quot;/g, '"')), e)).toContain(`formatCode="${f}"`);
    expect(chartXml({ ...c('0.0" mg"'), series: [{ ...c('0.0" mg"').series[0], pieLabels: 'value' }] }, d)).toContain(' mg');
  });
});

describe('groups of a box and whisker chart with an empty label in one of two levels', () => {
  it('are a box each', () => {
    const d = [one({ cats: ['Run A', '', 'x'], xs: [1, 2, 3], ys: [5, 9, 7], levels: [['', 'Run A', 'Run B']] })];
    const got = texts(base({ kind: 'box', series: [{ x: 'B1:B3', y: 'C1:C3' }], boxes: {} }), d).map((x) => x.t);
    expect(got.filter((t) => t === 'Run A')).toHaveLength(2);
    expect(got).toContain('Run B x');
  });
});

const heights = (r: Rig, s: Sheet): Map<number, number> => r.mode.view.autoHeights(s);
const measuring = (r: Rig) => vi.spyOn(r.mode.view as unknown as { textWidth: (t: string, f: string) => number }, 'textWidth');

describe('row heights in a sheet with very many cells', () => {
  it('are found without counting its cells again until an edit', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => { s.setColStyle(0, { rotate: 90 }); for (let i = 0; i < 21000; i++) s.setInput(i, 0, 'ab'); });
    heights(r, s);
    const asked = vi.spyOn(s, 'mergeAt');
    const count = () => { asked.mockClear(); heights(r, s); return asked.mock.calls.length; };
    const again = count();
    r.wb.edit('one', () => s.setInput(0, 3, '1'));
    expect(count()).toBeGreaterThanOrEqual(again + 21000);
    expect(count()).toBeLessThan(again + 21000);
  });
});

describe('a column of turned text beside long columns of plain text', () => {
  it('is measured exactly', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      s.setColStyle(1, { rotate: 90 });
      for (let i = 0; i < 3000; i++) s.setInput(i, 1, 'AVAV');
      for (const c of [0, 2, 3, 4, 5, 6, 7, 8]) for (let i = 0; i < 2900; i++) s.setInput(i, c, 'ab');
    });
    // (a letter by itself is 9 wide, in a whole text 6)
    measuring(r).mockImplementation((t) => (t.length === 1 ? 9 : 6 * t.length));
    expect(heights(r, s).get(3)).toBe(6 * 4 + 6);
  });
});

describe('turned text with the line breaks of Windows', () => {
  it('has no empty line for them', () => {
    const tall = (text: string) => { const r = rig(), s = r.wb.sheet; r.wb.edit('fill', () => { s.setColStyle(0, { rotate: 255 }); s.setCell(0, 0, { input: text }); }); return heights(r, s).get(0); };
    expect(tall('two\r\nlines')).toBe(tall('two lines'));
    expect(tall('two\rlines')).toBe(tall('two lines'));
    // (and in the picture of a workbook)
    const drawn = (text: string) => { const wb = new Workbook(), s = wb.sheet; wb.build(() => s.setCell(0, 0, { input: text, style: { rotate: 45 } })); return cellsPicture(wb); };
    expect(drawn('two lines and more')).not.toBeNull();
    expect(drawn('two\r\nlines and more')).toEqual(drawn('two lines and more'));
  });
});
