// @vitest-environment jsdom
//
// Outside review of #1147 (charts): a Word or PowerPoint chart's caches closed up without moving a
// reference that has no cache onto the data, values counted as they fill their cells, a sheet with
// no room counted as cut, a cache cut at its most points counted, outer category levels kept to the
// cache's and to a number of labels in all, groups worked out before hidden rows are taken away,
// Excel's one-level setting read, multi-level caches brought up to date on saving, a dashboard's
// Excel copy without the source's levels, long outer labels on a bar chart cut to their column, and
// the note on a cut chart given whatever size it is shown at.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { boxData, boxFromCaches, newChartBox, sameBoxData, type ChartBox } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { chartData, outerLevelRefs, sameChartData, MAX_LEVEL_CHARS, MAX_OUTER_LEVELS, type Chart } from '../src/sheet/chart';
import { readChartXml, refreshChartCaches } from '../src/io/xlsx-chart';
import { PackageReader } from '../src/io/ooxml';
import { readChart } from '../src/io/office-chart';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');
const AT = { row: 0, col: 0, dx: 0, dy: 0 };

/** A column chart part with one series whose categories are the multi-level reference `f` with the cache's levels `lvls`. */
function levelChart(f: string, lvls: string[], axis = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
    `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Runs</c:v></c:tx>` +
    `<c:cat><c:multiLvlStrRef><c:f>${f}</c:f><c:multiLvlStrCache><c:ptCount val="2"/>${lvls.join('')}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat>` +
    `<c:val><c:numRef><c:f>Sheet1!$C$2:$C$3</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>` +
    `<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/>${axis}</c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
}

describe('a Word or PowerPoint chart\'s data put back from its caches (#1147 review)', () => {
  it('gives a reference with no cache before all the data no cells, rather than the first data column\'s', () => {
    const b = newChartBox('line');
    // (x in B and y in XFD, ten rows: kept where it is, every row padded out to XFD, is too much, so they are closed up)
    const chart = { ...b.chart, series: [{ ...b.chart.series[0], name: '=Sheet1!$A$1', x: '=Sheet1!$B$1:$B$10', y: '=Sheet1!$XFD$1:$XFD$10' }] };
    const xs = Array.from({ length: 10 }, (_, i) => `run ${i}`), ys = Array.from({ length: 10 }, (_, i) => String(i));
    const back = boxFromCaches(chart, [{ ref: 'Sheet1!$B$1:$B$10', values: xs }, { ref: 'Sheet1!$XFD$1:$XFD$10', values: ys }]);
    expect(back.chart.series[0].x).toBe('=Sheet1!$A$1:$A$10');
    // (the name's cell had nothing cached: not the first category's cell now)
    expect(back.chart.series[0].name).toContain('#REF!');
    expect(boxData(back)[0].name).not.toBe('run 0');
    expect(boxData(back)[0].ys).toEqual(ys.map(Number));
  });

  it('counts a value as it fills an empty cell, so a column written after the one right of it pads nothing', () => {
    const b = newChartBox('line');
    const n = 60_000;
    const ref = (c: string) => `Sheet1!$${c}$2:$${c}$${n + 1}`;
    const chart = { ...b.chart, series: [{ ...b.chart.series[0], name: undefined, x: `=${ref('A')}`, y: `=${ref('B')}` }, { ...b.chart.series[0], name: undefined, x: `=${ref('A')}`, y: `=${ref('D')}` }] };
    const nums = Array.from({ length: n }, (_, i) => String(i));
    // (the numbers first, as cachesOf reads them, then the categories to their left; then a column past an empty one)
    const back = boxFromCaches(chart, [{ ref: ref('B'), values: nums }, { ref: ref('A'), values: nums.map((v) => `c${v}`) }, { ref: ref('D'), values: nums }]);
    // (60,000 empty cells in C and the empty first row: well under a tenth of the most padding, so kept where it is)
    expect(back.chart.series[0].y).toBe(`=${ref('B')}`);
    expect(back.cells[1]).toEqual(['c0', '0', '', '0']);
  });

  it('counts the values of a sheet with no room left as left out, so the reader says so', () => {
    const b = newChartBox('line');
    const chart = { ...b.chart, series: [{ ...b.chart.series[0], name: undefined, x: undefined, y: '=Sheet1!$A$1:$XFD$1' }, { ...b.chart.series[0], name: undefined, x: undefined, y: '=Sheet2!$A$1:$A$3' }] };
    const cut = { values: 0 };
    // (Sheet1 spans every column, with values only in A and XFD: no clear columns for Sheet2 as they are)
    const wide = Array(16384).fill('');
    wide[0] = '5'; wide[16383] = '6';
    const back = boxFromCaches(chart, [{ ref: 'Sheet1!$A$1:$XFD$1', values: wide }, { ref: 'Sheet2!$A$1:$A$3', values: ['1', '2', '3'] }], cut);
    // (closed up, Sheet1's block still spans every column: Sheet2's three values are left out, and counted)
    expect(cut.values).toBe(3);
    expect(boxData(back)[0].ys.filter(Number.isFinite)).toEqual([5, 6]);
  });

  it('counts the points of a cache past the most kept as cut', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:lineChart><c:grouping val="standard"/>` +
      `<c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Sheet1!$B$2:$B$200001</c:f><c:numCache><c:ptCount val="200000"/>${pt(0, '1')}</c:numCache></c:numRef></c:val></c:ser>` +
      `<c:axId val="1"/><c:axId val="2"/></c:lineChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
    const got = readChart(new PackageReader(zipSync({ 'word/charts/chart1.xml': strToU8(xml) })), 'word/charts/chart1.xml', 400, 300);
    expect(got!.cut).toBe(true);
  });

  it('says a Word chart was cut however small it is shown', async () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    const box: ChartBox = newChartBox('line');
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
    const N = paraFromStyle(d.styles.Normal, {});
    // (shown 20 points wide: under the narrowest chart a chart part is read at)
    const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 20, h: 20, chart: box } } };
    const f = unzipSync(await writeDocx(t, deps));
    for (const k of Object.keys(f)) if (k.startsWith('customXml/')) delete f[k];
    // eleven series of 100,000 points each, 1,100,000 in all: more than are kept
    const ser = (i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:val><c:numRef><c:f>Sheet1!$${String.fromCharCode(66 + i)}$2:$${String.fromCharCode(66 + i)}$100001</c:f><c:numCache><c:ptCount val="100000"/>${pt(0, '1')}</c:numCache></c:numRef></c:val></c:ser>`;
    f['word/charts/chart1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:lineChart><c:grouping val="standard"/>${Array.from({ length: 11 }, (_, i) => ser(i)).join('')}<c:axId val="1"/><c:axId val="2"/></c:lineChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`);
    const { warnings } = await readDocx(zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)]))));
    expect(warnings).toContain('Some charts have more data than can be kept here, so some of their numbers were left out.');
  });
});

describe('outer category levels (#1147 review)', () => {
  it('keeps no more levels than the chart\'s cache has, not every column of a reference as wide as the sheet', () => {
    const lvls = [`<c:lvl>${pt(0, 'THF')}${pt(1, 'Toluene')}</c:lvl>`, `<c:lvl>${pt(0, 'Pd')}</c:lvl>`];
    const got = readChartXml(parse(levelChart('Sheet1!$A$2:$XFD$3', lvls)), AT, 400, 300, 1)!;
    expect(got.chart.series[0].x).toBe('=Sheet1!$XFD$2:$XFD$3');
    expect(got.chart.series[0].xLevels).toBe('=Sheet1!$XFC$2:$XFD$3');
  });

  it('keeps no more than a million outer labels in all (MAX_LEVEL_LABELS)', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const rows = 1000, inner = 1500;
    wb.edit('x', () => { for (let r = 0; r < rows; r++) { s.setInput(r, inner, `c${r}`); s.setInput(r, inner + 1, String(r)); } });
    const col = (c: number) => { let t = ''; for (let k = c + 1; k > 0; k = Math.floor((k - 1) / 26)) t = String.fromCharCode(65 + ((k - 1) % 26)) + t; return t; };
    const c = { id: 1, kind: 'column', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ x: `=Sheet1!$${col(inner)}$1:$${col(inner)}$${rows}`, xLevels: `=Sheet1!$A$1:$${col(inner)}$${rows}`, y: `=Sheet1!$${col(inner + 1)}$1:$${col(inner + 1)}$${rows}` }] } as Chart;
    const d = chartData(wb, s, c);
    expect(d[0].cats).toHaveLength(rows);
    // (1,499 outer columns of 1,000 categories would be 1,499,000 labels)
    expect(d[0].levels!.length * rows).toBeLessThanOrEqual(1_000_000);
  });

  it('counts every row each outer level reads against MAX_LEVEL_LABELS, hidden ones too, over all the series (#1147 outside review)', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const rows = 1000, inner = 1500;
    wb.edit('x', () => {
      for (let r = 0; r < rows; r++) { s.setInput(r, inner, `c${r}`); s.setInput(r, inner + 1, String(r)); }
      // (all rows but the first hidden: one category shown, a thousand rows read for each level)
      for (let r = 1; r < rows; r++) s.hiddenRows.set(r, true);
    });
    const col = (c: number) => { let t = ''; for (let k = c + 1; k > 0; k = Math.floor((k - 1) / 26)) t = String.fromCharCode(65 + ((k - 1) % 26)) + t; return t; };
    const one = { x: `=Sheet1!$${col(inner)}$1:$${col(inner)}$${rows}`, xLevels: `=Sheet1!$A$1:$${col(inner)}$${rows}`, y: `=Sheet1!$${col(inner + 1)}$1:$${col(inner + 1)}$${rows}` };
    const c = { id: 1, kind: 'column', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [one, one] } as Chart;
    const d = chartData(wb, s, c);
    expect(d[0].cats).toHaveLength(1);
    // (1,499 outer columns of 1,000 rows each, for two series, would be 2,998,000 cells read)
    expect(((d[0].levels?.length ?? 0) + (d[1].levels?.length ?? 0)) * rows).toBeLessThanOrEqual(1_000_000);
    expect(d[0].levels!.length).toBeGreaterThan(0);
  });

  it('builds no more outer levels than MAX_OUTER_LEVELS, however many rows a crafted block has (#1147 outside review, round 3)', () => {
    const wb = new Workbook(['Sheet1']);
    // (a two-column block down to the sheet's last row, its categories its last row: a level for every other row)
    const got = outerLevelRefs(wb, { xLevels: '=Sheet1!$A$1:$B$1048576', x: '=Sheet1!$A$1048576:$B$1048576', y: '=Sheet1!$C$1:$C$2' }, wb.sheet);
    expect(got).not.toBeNull();
    expect(got!.length).toBeLessThanOrEqual(MAX_OUTER_LEVELS);
    expect(got![0]).toBe('=Sheet1!$A$1048575:$B$1048575');
  });

  it('works out each row\'s group before hidden rows are taken away', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('x', () => {
      // (Pd, then Ni over two rows, its second blank: the group goes on)
      [['Pd', 'THF', '1'], ['Ni', 'THF', '2'], ['', 'Toluene', '3']].forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); }));
      s.hiddenRows.set(1, true);
    });
    const c = { id: 1, kind: 'column', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ x: '=Data!$B$1:$B$3', xLevels: '=Data!$A$1:$B$3', y: '=Data!$C$1:$C$3' }] } as Chart;
    const d = chartData(wb, s, c);
    expect(d[0].cats).toEqual(['THF', 'Toluene']);
    // (the row shown after the hidden Ni row is still Ni's)
    expect(d[0].levels).toEqual([['Pd', 'Ni']]);
  });

  it('leaves levels out of the comparison for a chart kind that shows none', () => {
    const c = { id: 1, kind: 'scatter', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ x: '=Data!$B$2:$B$5', xLevels: '=Data!$A$2:$B$5', y: '=Data!$C$2:$C$5' }] } as Chart;
    expect(sameChartData(c, { ...c, series: [{ ...c.series[0], xLevels: undefined }] })).toBe(true);
  });

  it('takes a box and whisker chart whose file has no levels (as older ones were saved) for the same as ours with them (#1147 outside review, round 3)', () => {
    const series = [{ x: '=Sheet1!$B$1:$B$3', xLevels: '=Sheet1!$A$1:$B$3', y: '=Sheet1!$C$1:$C$3' }];
    const c = { id: 1, kind: 'box', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none', series } as Chart;
    const plain = { ...c, series: [{ ...series[0], xLevels: undefined }] };
    expect(sameChartData(c, plain, undefined, true)).toBe(true);
    // (in a file saved with them, their being gone is an edit made in Office)
    expect(sameChartData(c, plain)).toBe(false);
    const cells = [['Pd', 'THF', '1'], ['', 'Toluene', '2'], ['Ni', 'THF', '3']];
    const box: ChartBox = { chart: c, cells };
    // (changed on purpose: levels were left out of the chart's data while its files had none; they are saved and drawn now)
    expect(boxData(box)[0].levels).toEqual([['Pd', '', 'Ni']]);
    expect(sameBoxData(box, { chart: plain, cells }, true)).toBe(true);
    expect(sameBoxData(box, { chart: plain, cells })).toBe(false);
    // (levels the file has and ours lacks are an edit made in Office)
    expect(sameChartData(plain, c)).toBe(false);
    expect(sameBoxData({ chart: plain, cells }, box)).toBe(false);
  });

  it('reads Excel\'s setting to show the labels in one level (noMultiLvlLbl) as levels kept but not drawn', () => {
    const lvls = [`<c:lvl>${pt(0, 'THF')}${pt(1, 'Toluene')}</c:lvl>`, `<c:lvl>${pt(0, 'Pd')}</c:lvl>`];
    // (ECMA-376 part 1, 21.2.2.118 noMultiLvlLbl)
    const got = readChartXml(parse(levelChart('Sheet1!$A$2:$B$3', lvls, '<c:noMultiLvlLbl val="1"/>')), AT, 400, 300, 1)!;
    expect(got.chart.series[0].x).toBe('=Sheet1!$B$2:$B$3');
    // (changed on purpose: this pin first had the outer levels dropped on reading, so a save lost them and the setting. They now stay
    // with the series, to be saved back, and the chart is set to draw one level: Chart.oneLevel. The batch test for one-level labels
    // pins the same, and that they are kept on a save)
    expect(got.chart.series[0].xLevels).toBe('=Sheet1!$A$2:$B$3');
    expect(got.chart.oneLevel).toBe(true);
  });

  it('brings a kept Excel chart\'s multi-level cache up to date on saving', () => {
    const lvls = [`<c:lvl>${pt(0, 'THF')}${pt(1, 'Toluene')}</c:lvl>`, `<c:lvl>${pt(0, 'Pd')}</c:lvl>`];
    const xml = levelChart('Sheet1!$A$2:$B$3', lvls);
    const now: Record<string, (string | number | null)[]> = { 'Sheet1!$B$2:$B$3': ['THF', 'Toluene'], 'Sheet1!$A$2:$A$3': ['Ni', null], 'Sheet1!$C$2:$C$3': [1, 2] };
    const out = refreshChartCaches(xml, (ref) => now[ref.replace(/^=/, '')] ?? null);
    expect(out).toMatch(/<c:lvl><c:pt idx="0"><c:v>Ni<\/c:v><\/c:pt><\/c:lvl>/);
    expect(out).not.toContain('<c:v>Pd</c:v>');
    // (unchanged: the part as it was)
    expect(refreshChartCaches(xml, (ref) => ({ ...now, 'Sheet1!$A$2:$A$3': ['Pd', null] })[ref.replace(/^=/, '')] ?? null)).toBe(xml);
  });

  it('reads no more than a chart\'s labels in all when bringing a crafted multi-level cache up to date (#1147 outside review)', () => {
    // (30 levels over 100,000 rows: 3 million labels, more than MAX_LEVEL_LABELS (1,000,000) a chart here shows)
    const lvls = Array.from({ length: 30 }, () => `<c:lvl>${pt(0, 'x')}</c:lvl>`);
    const xml = levelChart('Sheet1!$A$2:$AD$100001', lvls);
    let read = 0;
    const out = refreshChartCaches(xml, (ref, text) => {
      if (!text || !/\$100001$/.test(ref)) return null;
      read += 100000;
      // (stopped here when the budget is passed by more than a level)
      if (read > 1_000_000 + 100000) throw new Error('read past the label budget');
      return new Array<string | null>(100000).fill('y');
    });
    // (left as it was)
    expect(out).toBe(xml);
  });

  it('leaves a crafted multi-level cache as it was rather than write labels longer than MAX_LEVEL_CHARS in all (#1147 outside review, round 3)', () => {
    // (two levels over 600 rows, every outer label one 30,000-character text: 18 million characters to write)
    const lvls = [`<c:lvl>${pt(0, 'x')}</c:lvl>`, `<c:lvl>${pt(0, 'y')}</c:lvl>`];
    const xml = levelChart('Sheet1!$A$2:$B$601', lvls);
    const long = 'L'.repeat(30000);
    const out = refreshChartCaches(xml, (_ref, text) => (text ? new Array<string | null>(600).fill(long) : null));
    expect(out.length).toBeLessThanOrEqual(xml.length + MAX_LEVEL_CHARS);
    expect(out).toBe(xml);
  });

  it('counts as cut a cached point placed past the most kept when the count is missing (#1147 outside review)', async () => {
    const { cachesOf } = await import('../src/io/office-chart');
    // (ECMA-376 part 1, 21.2.2.150 pt: idx is the point's place; 21.2.2.120 ptCount left out)
    const read = (at: number) => {
      const cut = { values: 0 }, doc = parse(`<c:chartSpace xmlns:c="${C}"><c:numRef><c:f>Sheet1!$B$1:$B$1048576</c:f><c:numCache>${pt(0, '1')}${pt(at, '2')}</c:numCache></c:numRef></c:chartSpace>`);
      return { cut: cut.values, last: cachesOf(doc, cut)[0]?.values[at], lost: cut.values };
    };
    // (one past the last row of a sheet, or past the million a chart keeps, is left out; any other is kept)
    expect(read(1_200_000)).toMatchObject({ last: undefined, lost: expect.any(Number) });
    expect(read(1_200_000).lost).toBeGreaterThan(0);
    expect(read(1_040_000).lost).toBeGreaterThan(0);
    expect(read(120_000)).toMatchObject({ last: '2', lost: 0 });
  });

  it('turns away a pasted chart whose outer category levels are not a reference (#1147 outside review)', async () => {
    const { soundChart } = await import('../src/io/clip-check');
    const box = newChartBox('column');
    const withLevels = (xLevels: unknown) => ({ ...box, chart: { ...box.chart, series: [{ ...box.chart.series[0], xLevels }] } });
    expect(soundChart(withLevels('=Sheet1!$A$1:$B$4'))).toBe(true);
    expect(soundChart(withLevels(5))).toBe(false);
  });

  it('does not give a dashboard\'s Excel copy the source\'s levels with the shown numbers', async () => {
    const { dashboardStandIn } = await import('../src/io/xlsx-dashboard');
    const { newDashboard } = await import('../src/sheet/dashboard');
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('x', () => [['Metal', 'Solvent', 'Runs'], ['Pd', 'THF', '1'], ['', 'Toluene', '2'], ['Ni', 'THF', '3']].forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })));
    const chart = { id: 121, kind: 'column', at: AT, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ name: '=Data!$C$1', x: '=Data!$B$2:$B$4', xLevels: '=Data!$A$2:$B$4', y: '=Data!$C$2:$C$4' }] } as Chart;
    const dsh = wb.edit('d', () => { const x = wb.addSheet('Dash'); x.setDashboard({ ...newDashboard(), tiles: [{ id: 120, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart }] }); return x; });
    const { sheet } = dashboardStandIn(wb, dsh);
    expect(sheet.charts[0].series[0].x).toMatch(/^=Dash!/);
    expect(sheet.charts[0].series[0].xLevels).toBeUndefined();
  });

  it('cuts a long outer label on a bar chart to its column, not past the chart\'s left edge', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const texts: { s: string; x: number }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 })
        : k === 'fillText' ? (s: string, x: number) => { texts.push({ s, x }); }
        : k in o ? o[k as string] : () => undefined),
      set: (o, k, v) => { o[k as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const long = 'A group label much too long for its column';
    const c = { id: 1, kind: 'bar', at: AT, w: 300, h: 200, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$2' }] } as Chart;
    drawChart(ctx, c, [{ name: 'Runs', xs: [1, 2], cats: ['THF', 'Toluene'], levels: [[long, '']], ys: [1, 2], color: '#000000', index: 0 }], 300, 200);
    const label = texts.find((t) => t.s.startsWith('A group'))!;
    expect(label.s).not.toBe(long);
    expect(label.s.endsWith('…')).toBe(true);
    expect(label.x).toBeGreaterThanOrEqual(0);
  });
});
