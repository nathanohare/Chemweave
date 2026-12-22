// @vitest-environment jsdom
// Seven chart problems found by using the app in a browser (issue 1579): each test failed before its fix.
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { chartData, chartFromRange, type Chart, type ChartKind, type Series } from '../src/sheet/chart';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { chartSvg, drawChart, hitPart, type ChartHits } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Package, PackageReader } from '../src/io/ooxml';
import { addChart, readChart } from '../src/io/office-chart';
import { soundChart } from '../src/io/clip-check';
import { boxData, newChartBox, withoutBook } from '../src/sheet/chart-box';
import { withKind } from '../src/ui/sheet-chart-ui';
import { placedSize } from '../src/render/images';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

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

describe('L5-05 ▸ settings opened while the side panel is closed', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  /** A sheet with a chart picked, and a side panel that is closed until it is asked to open. */
  function closed() {
    const panel = { open: false };
    const r = rig(['Sheet1'], { openPanel: () => { panel.open = true; } });
    const { chart } = charted(SOLVENTS, 'column');
    r.wb.edit('x', () => { SOLVENTS.forEach((row, i) => row.forEach((t, j) => r.wb.sheet.setInput(i, j, t))); r.wb.sheet.setCharts([chart]); });
    r.mode.view.pickChart(chart.id);
    settleFrames();
    return { ...r, panel };
  }
  const inPanel = () => !!document.activeElement?.closest('#cell-body');

  it('All Settings opens the panel and goes to its first box', () => {
    const { mode, panel } = closed();
    mode.run('chart-edit');
    expect(panel.open).toBe(true);
    expect(inPanel()).toBe(true);
  });
  it('double-clicking a chart opens the panel', () => {
    const { mode, panel } = closed();
    (mode.view as unknown as { host: { editChart(): void } }).host.editChart();
    expect(panel.open).toBe(true);
    expect(inPanel()).toBe(true);
  });
  it('Format Cells opens the panel at the number format', () => {
    const { mode, panel } = closed();
    mode.view.pickChart(null);
    mode.run('format-cells');
    expect(panel.open).toBe(true);
    expect(inPanel()).toBe(true);
  });
  it('a dashboard tile\'s settings open the panel', () => {
    const { priv, panel } = closed();
    priv.dashUi.focusPanel();
    expect(panel.open).toBe(true);
  });
});

/** A chart picked on a sheet, and its settings in the side panel: a checkbox by its words, read or set. */
function panelOf(chart: Chart) {
  stubBrowser();
  const r = rig(['Sheet1'], {});
  r.wb.edit('x', () => r.wb.sheet.setCharts([chart]));
  r.mode.view.pickChart(chart.id);
  const now = () => r.wb.sheet.charts[0];
  const rows = () => (r.mode as unknown as { charts: { panel(c: Chart): HTMLElement[] } }).charts.panel(now());
  const input = (words: string) => rows().flatMap((el) => [el, ...el.querySelectorAll('*')]).filter((el) => el.textContent?.trim() === words)
    .map((el) => (el.closest('label') ?? el.parentElement)?.querySelector('input')).find((x) => !!x)!;
  const tick = (words: string, on?: boolean) => { const b = input(words); if (on !== undefined) { b.checked = on; b.dispatchEvent(new Event('change')); } return b.checked; };
  const type = (words: string, t: string) => { const b = input(words); b.value = t; b.dispatchEvent(new Event('change')); };
  return { r, chart: now, tick, type, words: () => rows().map((x) => x.textContent ?? '') };
}

const AT = { row: 0, col: 0, dx: 0, dy: 0 };
const NO_PICTURES: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };
/** A saved file with one of its parts changed, as another program would change it. */
const editedZip = (file: Uint8Array, part: RegExp, edit: (x: string) => string): Uint8Array => {
  const files = unzipSync(file);
  const name = Object.keys(files).find((f) => part.test(f))!;
  return zipSync({ ...files, [name]: strToU8(edit(strFromU8(files[name]))) });
};
const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');
/** The chart as an Excel, Word or PowerPoint file's chart part holds it, read back. */
const reread = (c: ReturnType<typeof charted>, edit = (x: string) => x) => readChartXml(parse(edit(chartXml(c.chart, chartData(c.wb, c.sheet, c.chart)))), AT, c.chart.w, c.chart.h, 1)!;

describe('L5-06 ▸ the order of a bar chart\'s categories', () => {
  /** The labels asked for, from the top of the chart down. */
  const down = (d: ReturnType<typeof drawn>, names: string[]) => d.texts.filter((t) => names.includes(t.t)).sort((a, b) => a.y - b.y).map((t) => t.t);
  const names = ['THF', 'MeOH', 'DMF'];
  const flip = (c: Chart): Chart => ({ ...c, y: { ...c.y, reverse: true } });

  it('runs up from the bottom, as Excel draws an axis with orientation minMax, its bars, series and clicks with it', () => {
    const d = drawn(charted(SOLVENTS, 'bar'));
    expect(down(d, names)).toEqual(['DMF', 'MeOH', 'THF']);
    // (each bar beside its own label: THF's 70 is the longest blue one)
    const thf = d.texts.find((t) => t.t === 'THF')!;
    const blue = d.fills.filter((f) => f.color === BLUE && f.w > 12), longest = blue.reduce((a, b) => (b.w > a.w ? b : a));
    expect(Math.abs(longest.y + longest.h - thf.y)).toBeLessThan(longest.h * 1.5);
    // (and the first series under the second within a category)
    const orange = d.fills.filter((f) => f.color === ORANGE && f.w > 12).reduce((a, b) => (Math.abs(a.y - longest.y) < Math.abs(b.y - longest.y) ? a : b));
    expect(longest.y).toBeGreaterThan(orange.y);
    expect(hitPart(d.hits, longest.x + 5, longest.y + longest.h / 2)?.pick).toEqual([{ level: 0, value: 'THF' }]);
  });
  it('runs down from the top when the axis says reversed (orientation maxMin), in a file too', () => {
    const c = charted(SOLVENTS, 'bar', flip);
    expect(down(drawn(c), names)).toEqual(names);
    const xml = chartXml(c.chart, chartData(c.wb, c.sheet, c.chart));
    expect(/<c:catAx>.*?<\/c:catAx>/.exec(xml)![0]).toContain('<c:orientation val="maxMin"/>');
    expect(reread(c).chart.y.reverse).toBe(true);
    // (a chart that isn't reversed is saved as before: it is the drawing that changed)
    expect(chartXml(charted(SOLVENTS, 'bar').chart, chartData(c.wb, c.sheet, c.chart))).not.toContain('maxMin');
  });
  it('mirrors the series in each category of a reversed column chart too, as Excel does', () => {
    const d = drawn(charted(SOLVENTS, 'column', (c) => ({ ...c, x: { ...c.x, reverse: true } })));
    const thf = d.texts.find((t) => t.t === 'THF')!;
    const near = (color: string) => d.fills.filter((f) => f.color === color && f.w > 12).reduce((a, b) => (b.x > a.x ? b : a));
    expect(near(BLUE).x).toBeGreaterThan(near(ORANGE).x);
    expect(thf.x).toBeGreaterThan(d.texts.find((t) => t.t === 'DMF')!.x);
  });
  it('leaves a histogram and a decomposition tree as they were', () => {
    const h = drawn(charted([['Yield'], ['1'], ['2'], ['2'], ['3'], ['9']], 'histogram', (c) => ({ ...c, bins: { width: 4 } })));
    const bins = h.fills.filter((f) => f.color === BLUE && f.h > 12).sort((a, b) => a.x - b.x);
    expect(bins[0].h).toBeGreaterThan(bins[bins.length - 1].h);
    const tree = drawn(charted([['Solvent', 'Liters'], ['Ether', '9'], ['Ester', '5'], ['Alcohol', '2']], 'decomp'));
    expect(down(tree, ['Ether', 'Ester', 'Alcohol'])).toEqual(['Ether', 'Ester', 'Alcohol']);
  });
});

describe('L5-09 ▸ data labels and the cells\' number format', () => {
  const RATES = [['Run', 'k'], ['A', '0.594495075'], ['B', '0.271828183'], ['C', '0.133676742']];
  const formatted = (kind: ChartKind, look: (c: Chart) => Chart = (c) => c, numFmt = '0.00') => {
    const got = charted(RATES, kind, (c) => look(labeled(c)));
    got.wb.edit('f', () => got.sheet.patchStyle({ r1: 1, c1: 1, r2: 3, c2: 1 }, { numFmt }));
    return got;
  };
  const words = (c: Parameters<typeof drawn>[0]) => drawn(c).texts.map((t) => t.t);

  const again = (...a: Parameters<typeof reread>): Chart => reread(...a).chart;

  for (const kind of ['column', 'bar', 'line', 'area', 'radar'] as const) {
    it(`are shown as the cells are: ${kind}`, () => {
      expect(words(formatted(kind))).toEqual(expect.arrayContaining(['0.59', '0.27', '0.13']));
    });
  }

  it('each follow their own cell, and a format of the labels\' own wins', () => {
    const c = formatted('column');
    c.wb.edit('f', () => c.sheet.patchStyle({ r1: 2, c1: 1, r2: 2, c2: 1 }, { numFmt: '0.0%' }));
    expect(words(c)).toEqual(expect.arrayContaining(['0.59', '27.2%', '0.13']));
    expect(words(formatted('column', (x) => ({ ...x, series: x.series.map((s) => ({ ...s, labelFmt: '0.0000' })) })))).toContain('0.5945');
  });

  it('of 100% stacked columns too, and of the x values of a scatter chart', () => {
    expect(words(formatted('column', (c) => ({ ...c, stacked: true, percent: true })))).toContain('0.59');
    // (no source needed: numbers typed to be rounded, not checked as masses)
    const c = charted([['m/z', 'I'], ['78.04695', '100'], ['51.02347', '37']], 'scatter', (x) => ({ ...x, series: x.series.map((s) => ({ ...s, labels: true, labelX: true })) }));
    c.wb.edit('f', () => c.sheet.patchStyle({ r1: 1, c1: 0, r2: 2, c2: 0 }, { numFmt: '0.000' }));
    expect(words(c)).toContain('78.047');
  });

  it('of a histogram count its cells, not show them in the cells\' format', () => {
    const c = charted([['k'], ['1'], ['2'], ['2.5'], ['3']], 'histogram', labeled);
    c.wb.edit('f', () => c.sheet.patchStyle({ r1: 1, c1: 0, r2: 4, c2: 0 }, { numFmt: '0.00%' }));
    expect(words(c).some((t) => /%/.test(t))).toBe(false);
  });

  it('set to General in the file, not linked to the source, stay General', () => {
    const c = formatted('column');
    const back = again(c, (x) => x.replace('<c:dLbls>', '<c:dLbls><c:numFmt formatCode="General" sourceLinked="0"/>'));
    expect(words({ ...c, chart: back })).toContain('0.594495075');
    expect(chartXml(back, chartData(c.wb, c.sheet, back))).toContain('<c:dLbls><c:numFmt formatCode="General" sourceLinked="0"/>');
    // (linked to the source, whatever code stands beside it: the cells')
    const linked = again(c, (x) => x.replace('<c:dLbls>', '<c:dLbls><c:numFmt formatCode="0.0000" sourceLinked="1"/>'));
    expect(words({ ...c, chart: linked })).toContain('0.59');
  });

  it('give Excel the cells\' format beside their values', () => {
    const c = formatted('column');
    expect(chartXml(c.chart, chartData(c.wb, c.sheet, c.chart))).toContain('<c:formatCode>0.00</c:formatCode>');
  });

  const YIELDS = [['Product', 'mmol'], ['Major', '7.2'], ['Minor', '1.8'], ['Recovered', '1']];
  const pie = (look: Partial<Series> = {}) => charted(YIELDS, 'pie', (c) => ({ ...c, series: c.series.map((s) => ({ ...s, labels: true, ...look })) }));

  it('of a pie are the share, the value, or both, as the file says', () => {
    const c = pie();
    expect(words(c)).toContain('72%');
    const value = again(c, (x) => x.replace('<c:showVal val="0"/>', '<c:showVal val="1"/>').replace('<c:showPercent val="1"/>', '<c:showPercent val="0"/>'));
    expect(value.series[0].pieLabels).toBe('value');
    expect(words({ ...c, chart: value })).toEqual(expect.arrayContaining(['7.2', '1.8', '1']));
    const both = again(c, (x) => x.replace('<c:showVal val="0"/>', '<c:showVal val="1"/>'));
    expect(both.series[0].pieLabels).toBe('both');
    expect(words({ ...c, chart: both })).toContain('7.2; 72%');
    // (and saved and read again as they were)
    for (const chart of [value, both, again(c)]) expect(again({ ...c, chart }).series[0].pieLabels).toBe(chart.series[0].pieLabels);
  });

  it('of a pie take the cells\' format for the value, and a percent format for the share', () => {
    const c = pie({ pieLabels: 'both' });
    c.wb.edit('f', () => c.sheet.patchStyle({ r1: 1, c1: 1, r2: 3, c2: 1 }, { numFmt: '0.00' }));
    expect(words(c)).toContain('7.20; 72%');
    expect(words(pie({ labelFmt: '0.00%' }))).toContain('72.00%');
  });

  it('of a pie are set in the panel as Excel\'s Label Contains has them, each change undone in one step', () => {
    const { chart, tick, r } = panelOf(pie().chart);
    expect(tick('Value')).toBe(false);
    tick('Value', true);
    expect(chart().series[0]).toMatchObject({ labels: true, pieLabels: 'both' });
    tick('Percentage', false);
    expect(chart().series[0]).toMatchObject({ labels: true, pieLabels: 'value' });
    tick('Value', false);
    expect(chart().series[0].labels).toBeUndefined();
    r.wb.undo();
    expect(chart().series[0]).toMatchObject({ labels: true, pieLabels: 'value' });
  });

  it('of a pie keep the share where the format only writes a percent sign beside a typed number', () => {
    for (const labelFmt of ['0"%"', '0\\%']) expect(words(pie({ labelFmt }))).toContain('72%');
    expect(words(pie({ labelFmt: '0.00%' }))).toContain('72.00%');
  });

  it('changed in Excel are taken from Excel, not from the copy kept here', async () => {
    const c = pie();
    c.sheet.setCharts([c.chart]);
    const back = await readXlsx(editedZip(await writeXlsx(c.wb, NO_PICTURES), /charts\/chart\d+\.xml$/, (x) => x.replace('<c:showVal val="0"/>', '<c:showVal val="1"/>').replace('<c:showPercent val="1"/>', '<c:showPercent val="0"/>')));
    expect(back.book.sheet.charts[0].series[0].pieLabels).toBe('value');
  });

  it('in Word and PowerPoint, linked to the source, take the format the file keeps beside the numbers', async () => {
    const box = newChartBox('column');
    const chart = { ...box.chart, series: box.chart.series.map((s) => ({ ...s, labels: true })) };
    const pkg = new Package();
    await addChart(pkg, 'word/document.xml', 'word', 1, { ...box, chart }, 300, 200);
    const file = editedZip(pkg.build(), /word\/charts\/chart1\.xml$/, (x) => x.replace(/(<c:val>.*?<c:formatCode>)General/g, '$10.000'));
    const got = readChart(new PackageReader(file), 'word/charts/chart1.xml', 300, 200)!;
    // (still linked: a format of its own would be saved as the labels' own)
    expect(got.box.chart.series[0]).toMatchObject({ labels: true, sourceFmt: '0.000' });
    expect(got.box.chart.series[0].labelFmt).toBeUndefined();
    expect(boxData(got.box)[0].fmts?.[0]).toBe('0.000');
    const again = new Package();
    await addChart(again, 'word/document.xml', 'word', 1, got.box, 300, 200);
    const part = strFromU8(unzipSync(again.build())['word/charts/chart1.xml']);
    expect(part).not.toMatch(/<c:dLbls><c:numFmt/);
    expect(part).toContain('<c:formatCode>0.000</c:formatCode>');
  });
});

describe('L6-03 ▸ doughnut charts', () => {
  const YIELDS = [['Product', 'mmol'], ['Major', '7.2'], ['Minor', '1.8'], ['Recovered', '1']];
  const ring = (hole: number | null = 60, rows = YIELDS) => charted(rows, 'pie', (c) => ({ ...labeled(c), ...(hole !== null ? { hole } : {}) }));
  /** The two rings of a file with two series. */
  const two = (): ReturnType<typeof charted> => {
    const c = charted([['Product', 'Run 1', 'Run 2'], ['Major', '3', '1'], ['Minor', '1', '3']], 'column', labeled);
    return { ...c, chart: { ...c.chart, kind: 'pie', hole: 50 } };
  };
  /** The slices drawn: the distance from the middle to the nearest and farthest places of each one's outline. */
  const slices = (c: ReturnType<typeof charted>) => {
    const d = drawn(c), parts = d.hits.parts!.flatMap((p) => (p.shape === 'wedge' ? [p] : []));
    const { cx, cy } = parts[0];
    const out = d.items.flatMap((it) => (it.kind === 'path' && it.fill && it.segs.some((s) => s.k === 'C') ? [it.segs.flatMap((s) => (s.k === 'Z' ? [] : [Math.hypot(s.x - cx, s.y - cy)]))] : []));
    return { d, parts, cx, cy, r: out.map((a) => ({ in: Math.min(...a), out: Math.max(...a) })) };
  };

  it('are drawn with their hole, the labels in the middle of the ring, and a click in the hole picks nothing', () => {
    const { d, parts, cx, cy, r } = slices(ring());
    expect(r).toHaveLength(3);
    for (const x of r) expect(x.in / x.out).toBeCloseTo(0.6, 2);
    const l = d.texts.find((t) => t.t === '72%')!;
    expect(Math.hypot(l.x + l.w / 2 - cx, l.y - l.size * 0.35 - cy) / r[0].out).toBeCloseTo(0.8, 1);
    expect(hitPart(d.hits, cx + r[0].out * 0.3, cy)).toBeFalsy();
    expect(hitPart(d.hits, cx + r[0].out * 0.8, cy)).toBeTruthy();
    expect(parts).toHaveLength(3);
    // (a pie still runs to its middle)
    expect(slices(ring(null)).r[0].in).toBeCloseTo(0, 5);
  });

  it('with several rings show them all, the first series innermost', () => {
    const { r, d } = slices(two());
    expect(r).toHaveLength(4);
    expect(r[0].in / r[2].out).toBeCloseTo(0.5, 2);
    expect(r[0].out).toBeCloseTo(r[2].in, 5);
    expect(d.texts.filter((t) => t.t === '75%')).toHaveLength(2);
    const back = reread(two());
    expect(back.partial).toBe(false);
    expect(back.chart.series.map((s) => s.y)).toEqual(two().chart.series.map((s) => s.y));
  });

  it('are read and written as Excel, Word and PowerPoint keep them', () => {
    const c = ring();
    const text = chartXml(c.chart, chartData(c.wb, c.sheet, c.chart));
    expect(text).toMatch(/<c:doughnutChart>.*<c:firstSliceAng val="0"\/><c:holeSize val="60"\/><\/c:doughnutChart>/);
    expect(text).not.toContain('pieChart');
    expect(reread(c).chart).toMatchObject({ kind: 'pie', hole: 60 });
    expect(reread(ring(null)).chart.hole).toBeUndefined();
  });

  it('of damaged or missing hole sizes still open as doughnuts', () => {
    const hole = (to: string) => reread(ring(), (x) => x.replace('<c:holeSize val="60"/>', to)).chart.hole;
    expect(hole('')).toBe(50);
    expect(hole('<c:holeSize/>')).toBe(10);
    expect(hole('<c:holeSize val="x"/>')).toBe(10);
    expect(hole('<c:holeSize val="35%"/>')).toBe(35);
    expect(hole('<c:holeSize val="500"/>')).toBe(90);
    expect(hole('<c:holeSize val="-5"/>')).toBe(1);
    for (const bad of [NaN, Infinity, -4, 1e9, '60' as unknown as number]) expect(() => drawn(ring(bad))).not.toThrow();
  });

  it('come back from an Excel file, their hole changed there taken', async () => {
    const c = ring();
    c.sheet.setCharts([c.chart]);
    const file = await writeXlsx(c.wb, NO_PICTURES);
    expect((await readXlsx(file)).book.sheet.charts[0].hole).toBe(60);
    const part = /charts\/chart\d+\.xml$/;
    expect((await readXlsx(editedZip(file, part, (x) => x.replace('holeSize val="60"', 'holeSize val="30"')))).book.sheet.charts[0].hole).toBe(30);
    expect((await readXlsx(editedZip(file, part, (x) => x.replace(/doughnutChart/g, 'pieChart').replace('<c:holeSize val="60"/>', '')))).book.sheet.charts[0].hole).toBeUndefined();
  });

  it('come back from a Word or PowerPoint chart part, and through the clipboard', async () => {
    const box = newChartBox('pie');
    const pkg = new Package();
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 1, { ...box, chart: { ...box.chart, hole: 65 } }, 300, 200);
    expect(readChart(new PackageReader(pkg.build()), 'ppt/charts/chart1.xml', 300, 200)!.box.chart.hole).toBe(65);
    expect(soundChart({ ...box, chart: { ...box.chart, hole: 65 } })).toBe(true);
    expect(soundChart({ ...box, chart: { ...box.chart, hole: 'wide' } })).toBe(false);
  });

  it('are made in the panel with Doughnut and Doughnut Hole Size', () => {
    const { chart, tick, type, words } = panelOf(ring(null).chart);
    expect(words().some((w) => w.startsWith('Doughnut Hole Size'))).toBe(false);
    tick('Doughnut', true);
    expect(chart().hole).toBe(75);
    type('Doughnut Hole Size', '40');
    expect(chart().hole).toBe(40);
    type('Doughnut Hole Size', '400');
    expect(chart().hole).toBe(90);
    tick('Doughnut', false);
    expect(chart().hole).toBeUndefined();
  });

  it('turned into another kind of chart have no hole left', () => {
    expect(withKind(ring().chart, 'column').hole).toBeUndefined();
    expect(withKind(ring().chart, 'pie').hole).toBeUndefined();
  });
});

describe('L5-17 ▸ formulas in the labels of a chart', () => {
  const ROWS = [['Oxidant', 'H2O2', 'NaIO4'], ['KMnO4', '70', '12'], ['MnO2', '55', '30'], ['Q1', '20', '65']];
  /** Each lowered or raised piece drawn, with what stands before it. */
  const lowered = (d: ReturnType<typeof drawn>) => {
    return d.texts.flatMap((t, i) => {
      const was = d.texts[i - 1];
      return was && t.size < was.size * 0.8 && t.y > was.y && t.y < was.y + was.size * 0.5 ? [`${was.t}_${t.t}`] : [];
    });
  };

  for (const kind of ['column', 'bar', 'line', 'radar', 'pie'] as const) {
    it(`are drawn as the cells show them: ${kind}`, () => {
      const got = lowered(drawn(charted(ROWS, kind)));
      expect(got).toEqual(expect.arrayContaining(['KMnO_4', 'MnO_2']));
      if (kind !== 'pie') expect(got).toEqual(expect.arrayContaining(['O_2', 'NaIO_4']));
      // (a label the cells show as typed)
      expect(drawn(charted(ROWS, kind)).texts.some((t) => t.t === 'Q1')).toBe(true);
    });
  }

  it('are drawn so for every series of a chart with many rows', () => {
    const names = Array.from({ length: 12 }, (_, k) => `C${k + 2}H${2 * k + 6}O`);
    const c = charted([['Run', ...names], ...Array.from({ length: 600 }, (_, r) => [`Run ${r}`, ...names.map(() => '1')])], 'line');
    expect(chartData(c.wb, c.sheet, c.chart).map((d) => !!d.looks?.get(d.name))).toEqual(names.map(() => true));
  });

  it('stay as typed where the cells do: AutoFormat off, or off for the cell', () => {
    const c = charted(ROWS, 'column');
    c.wb.edit('x', () => c.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { chem: false }));
    expect(lowered(drawn(c))).not.toContain('KMnO_4');
    expect(lowered(drawn(c))).toContain('MnO_2');
    c.wb.edit('x', () => c.wb.setAutoChem(false));
    expect(lowered(drawn(c))).toEqual([]);
  });

  it('follow text lowered by hand in the cell', () => {
    const c = charted([['Term', 'v'], ['kobs', '3'], ['b', '4']], 'column');
    c.wb.edit('x', () => c.sheet.setCell(1, 0, { ...c.sheet.cell(1, 0)!, runs: [{ text: 'k', pos: 'base' }, { text: 'obs', pos: 'sub' }] as never }));
    expect(lowered(drawn(c))).toEqual(['k_obs']);
  });

  it('are in SVG pictures, treemaps and a label cut short to fit too', () => {
    const c = charted(ROWS, 'column');
    expect(chartSvg(c.chart, chartData(c.wb, c.sheet, c.chart))).not.toContain('KMnO4');
    expect(lowered(drawn(charted([['Class', 'Salt', 'g'], ['Oxidant', 'KMnO4', '8'], ['Acid', 'H2SO4', '5']], 'treemap')))).toContain('KMnO_4');
    const long = charted([['Oxidant', 'Yield'], ['KMnO4 with a phase-transfer catalyst in refluxing benzene and water overnight', '8'], ['MnO2', '5']], 'column');
    const all = (long.chart.series[0].x = '=Sheet1!$A$2:$A$3', drawn({ ...long, chart: { ...long.chart, kind: 'treemap' as const, w: 200, h: 140 } }));
    expect(all.texts.some((t) => t.t.endsWith('…'))).toBe(true);
    expect(lowered(all)).toContain('KMnO_4');
  });

  it('of a chart from someone else\'s Word or PowerPoint file stay as that file has them', async () => {
    const box = newChartBox('column');
    const own = { ...box, cells: [['', 'Yield'], ['KMnO4', '70'], ['MnO2', '55']], chart: { ...box.chart, series: [{ x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$B$2:$B$3' }] } };
    const boxed = (b: typeof box) => { const ctx = new VectorContext(); drawChart(ctx, b.chart, boxData(b), 400, 300); return ctx.items.flatMap((it) => (it.kind === 'text' ? [it.text] : [])); };
    expect(boxed(own)).not.toContain('KMnO4');
    const pkg = new Package();
    await addChart(pkg, 'word/document.xml', 'word', 1, own, 300, 200);
    const read = readChart(new PackageReader(pkg.build()), 'word/charts/chart1.xml', 300, 200)!.box;
    expect(boxed(read)).toContain('KMnO4');
    expect(soundChart(withoutBook(read))).toBe(true);
  });
});

describe('L9-15 ▸ a chart copied as a picture', () => {
  /** A PNG's signature and header: all a picture's size is read from. */
  const png = (w: number, h: number) => { const b = new Uint8Array(33); b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };
  let shade = 200;
  beforeEach(() => {
    shade = 200;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4).fill(shade) }) })) as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'], { type: 'image/png' })));
    vi.stubGlobal('ClipboardItem', class { constructor(public formats: unknown) {} });
    vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  /** Copies a 480 by 290 pixel chart at 300 dpi, then pastes a picture the browser gives. */
  const pasted = async (w = 1500, h = 906, between: (clip: typeof import('../src/io/clipboard')) => void = () => {}) => {
    const clip = await import('../src/io/clipboard');
    const blob = { arrayBuffer: async () => png(w, h).buffer };
    vi.stubGlobal('navigator', { clipboard: { write: async () => {}, readText: async () => '', read: async () => [{ types: ['image/png'], getType: async () => blob }] } });
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 906;
    await clip.copyPictureItems([], { x1: 0, y1: 0, x2: 360, y2: 217.5 }, canvas, 300, null);
    between(clip);
    return clip.readWebClipboard();
  };

  it('is pasted at the size it has on its sheet', async () => {
    expect(await pasted()).toMatchObject({ kind: 'picture', size: { w: 360, h: 217.5 } });
    expect(placedSize({ w: 1500, h: 906 }, { w: 2000, h: 2000 }, { w: 360, h: 217.5 })).toEqual({ w: 360, h: 217.5 });
    // (still made smaller where there is no room, keeping its shape)
    expect(placedSize({ w: 1500, h: 906 }, { w: 180, h: 2000 }, { w: 360, h: 217.5 })).toEqual({ w: 180, h: 108.75 });
  });

  it('does not lend its size to another picture', async () => {
    expect(await pasted(1500, 900)).not.toHaveProperty('size');
    expect(await pasted(1500, 906, () => { shade = 20; })).not.toHaveProperty('size');
    expect(await pasted(1500, 906, (clip) => clip.forgetCopy())).not.toHaveProperty('size');
    expect(placedSize({ w: 400, h: 200 }, { w: 1000, h: 1000 })).toEqual({ w: 300, h: 150 });
  });
});

it('data labels set for a whole chart group in the file show on a series with none of its own', () => {
  const c = charted([['Acid', 'Yield'], ['A', '10'], ['B', '30']], 'pie', labeled);
  expect(reread(c).chart.series[0].labels).toBe(true);
  const moved = reread(c, (x) => {
    const own = /<c:dLbls>.*?<\/c:dLbls>/s.exec(x)![0];
    return x.replace(own, '').replace('</c:ser>', `</c:ser>${own}`);
  });
  expect(moved.chart.series[0].labels).toBe(true);
});
