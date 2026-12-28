// @vitest-environment jsdom
//
// What was left of Office files and spreadsheets (coordinators #2377). One describe for each line of the change file.
// (no source needed: what files hold and say; element names from ECMA-376 part 1, 20.1 and 21.2)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { Deck } from '../src/deck/deck';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { Doc } from '../src/model';
import { chartData, chartFromRange, chartPalette, type Chart, type Series } from '../src/sheet/chart';
import type { Range } from '../src/sheet/refs';
import { fillsOnSpill } from '../src/sheet/spill-guard';
import { DEFAULT_THEME } from '../src/sheet/themes';
import { Workbook } from '../src/sheet/workbook';

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const PICTURES = { box: () => ({ w: 10, h: 10 }), async picture() { return null; } };
const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
type Files = Record<string, Uint8Array>;
const change = (f: Files, name: string, to: (x: string) => string): Files => {
  const was = strFromU8(f[name]), now = to(was);
  expect(now, name).not.toBe(was);
  return { ...f, [name]: strToU8(now) };
};
const book = (): Workbook => {
  const wb = new Workbook();
  wb.edit('fill', () => [['x', 'y'], [1, 2], [2, 4], [3, 7]].forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
  return wb;
};
/** A chart, `more` of it set, saved, its XML changed by `edit`, and read back. */
function charted(kind: Chart['kind'], more: Partial<Chart>, series: Partial<Series>, edit: (xml: string) => string): Chart {
  const wb = book(), made = chartFromRange(wb.sheet, R(0, 0, 3, 1), kind);
  const c = { ...made, ...more, series: made.series.map((s) => ({ ...s, ...series })) }, was = chartXml(c, chartData(wb, wb.sheet, c)), xml = edit(was);
  expect(xml).not.toBe(was);
  return readChartXml(parse(xml), c.at, c.w, c.h, 1)!.chart;
}
const INK = /<a:srgbClr val="123456"\/>/gi;

describe('a chart from an Excel file with colors of the workbook\'s theme', () => {
  /** A chart whose series is accent 2 (ED7D31 in Office's theme) and whose background is `ground`, as Excel has it. */
  const fromExcel = async (ground: string) => {
    const wb = book(), made = chartFromRange(wb.sheet, R(0, 0, 3, 1), 'scatter');
    wb.edit('chart', () => wb.sheet.setCharts([{ ...made, background: '#123456', series: made.series.map((s) => ({ ...s, color: '#654321' })) }]));
    let f: Files = unzipSync(await writeXlsx(wb, PICTURES));
    f = change(f, 'xl/charts/chart1.xml', (x) => x.replace(/<a:srgbClr val="654321"\/>/gi, '<a:schemeClr val="accent2"/>').replace(INK, ground));
    // (made in Excel: a name of its own)
    f = change(f, 'xl/drawings/drawing1.xml', (x) => x.replace(/name="Chart [^"]*"/, 'name="Made in Excel"'));
    return (await readXlsx(zipSync(f))).book;
  };
  it('shows them, and is saved with them', async () => {
    const wb = await fromExcel('<a:schemeClr val="tx2"/>'), c = wb.sheet.charts[0];
    expect(chartData(wb, wb.sheet, c)[0].color).toBe('#ed7d31');
    // tx2 is dark 2, 44546A in Office's theme
    expect(c.background).toBe('#44546a');
    const again = strFromU8(unzipSync(await writeXlsx(wb, PICTURES))['xl/charts/chart1.xml']);
    expect(again).toContain('<a:schemeClr val="accent2"/>');
    expect(again).toContain('<a:schemeClr val="tx2"/>');
  });
});

describe('a chart from an Excel file with automatic colors', () => {
  it('has the accents of the workbook\'s theme, a pie\'s slices too', async () => {
    for (const kind of ['column', 'pie'] as const) {
      const wb = book(), made = chartFromRange(wb.sheet, R(0, 0, 3, 1), kind);
      wb.edit('chart', () => wb.sheet.setCharts([made]));
      wb.setTheme({ ...DEFAULT_THEME, name: 'Lab', colors: DEFAULT_THEME.colors.map((c, i) => (i === 4 ? '#aa0000' : i === 5 ? '#00aa00' : c)) });
      let f: Files = unzipSync(await writeXlsx(wb, PICTURES));
      // (no color of its own on any series or slice, as openpyxl writes them)
      f['xl/charts/chart1.xml'] = strToU8(strFromU8(f['xl/charts/chart1.xml']).replace(/<c:ser>.*?<\/c:ser>/gs, (ser) => ser.replace(/<c:dPt>.*?<\/c:dPt>/gs, '').replace(/<c:spPr>.*?<\/c:spPr>/gs, '')));
      f = change(f, 'xl/drawings/drawing1.xml', (x) => x.replace(/name="Chart [^"]*"/, 'name="Made in Excel"'));
      const got = (await readXlsx(zipSync(f))).book, c = got.sheet.charts[0];
      expect(chartPalette(c).slice(0, 2), kind).toEqual(['#aa0000', '#00aa00']);
      // (the seventh is the first accent again, darker, as Office has it: 60% of its brightness)
      expect([chartPalette(c)[6], new Set(chartPalette(c).slice(0, 12)).size], kind).toEqual(['#660000', 12]);
      if (kind === 'column') expect(chartData(got, got.sheet, c)[0].color).toBe('#aa0000');
    }
  });
});

describe('a histogram from Excel with a background color', () => {
  it('has it', () => {
    expect(charted('histogram', { background: '#123456' }, {}, (x) => `${x} `).background).toBe('#123456');
  });
});

describe('a chart background that is all see-through', () => {
  it('is none', () => {
    for (const c of ['<a:schemeClr val="tx1"><a:alpha val="0"/></a:schemeClr>', '<a:srgbClr val="FFFFFF"><a:alpha val="0%"/></a:srgbClr>']) {
      const got = charted('scatter', { background: '#123456' }, {}, (x) => x.replace(INK, c));
      expect([got.background, got.backgroundScheme], c).toEqual(['none', undefined]);
    }
    expect(charted('scatter', { background: '#123456' }, {}, (x) => x.replace(INK, '<a:srgbClr val="ABCDEF"><a:alpha val="40000"/></a:srgbClr>')).background).toBe('#abcdef');
  });
});

describe('a trendline on a spectrum drawn as sticks', () => {
  it('keeps a color that is not the sticks\'', () => {
    const fit = { kind: 'linear' as const, color: '#112233' };
    // (the series' own line in the trendline's color: the sticks, which are its error bars, have another)
    const got = charted('scatter', {}, { sticks: true, color: '#123456', fit, line: true }, (x) => x.replace(INK, (m, at: number) => (x.lastIndexOf('<c:errBars>', at) > x.lastIndexOf('</c:errBars>', at) ? m : '<a:srgbClr val="112233"/>')));
    expect(got.series[0]).toMatchObject({ sticks: true, color: '#123456', fit: { color: '#112233' } });
  });
});

describe('effects of a shape in containers', () => {
  const slide = 'ppt/slides/slide1.xml';
  it('are shown, however many and however deep', async () => {
    const d = Deck.blank(new Doc());
    d.docOf(0).bulk(() => { d.docOf(0).addShape({ kind: 'geo', geo: 'diamond', x1: 100, y1: 100, x2: 180, y2: 140, glow: { color: '#ff0000', size: 8, transparency: 0 }, softEdge: 5, shadow: true }); });
    const f = unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc: d.docOf(0), notes: '' }] } as unknown as Parameters<typeof writePptx>[0], { async picture() { return null; } } as unknown as Parameters<typeof writePptx>[1]));
    const looks = (files: Files) => { const s = readPptx(zipSync(files)).slides[0].contents.shapes[0]; return { glow: s?.glow, soft: s?.softEdge, shadow: s?.shadow }; };
    const plain = looks(f);
    expect(plain).toMatchObject({ glow: { size: 8 }, soft: 5, shadow: true });
    // (each effect in a container of its own, the glow's two deep)
    const got = looks(change(f, slide, (x) => x.replace(/<a:effectLst>(<a:glow.*?<\/a:glow>)(<a:outerShdw.*?<\/a:outerShdw>)(<a:softEdge[^>]*\/>)<\/a:effectLst>/, '<a:effectDag><a:cont><a:cont type="tree">$1</a:cont></a:cont><a:cont>$2</a:cont>$3</a:effectDag>')));
    expect(got).toEqual(plain);
  });
});

describe('the Name Box, given a sheet and a name that isn\'t there', () => {
  it('says so and stays on its sheet', () => {
    const { wb, priv } = rig(['Data', 'Other']);
    const go = (text: string) => { wb.active = 1; (priv as never as { goTo(t: string): void }).goTo(text); return wb.active; };
    expect(go('Data!Bogus')).toBe(1);
    expect(go('Data!B7')).toBe(0);
  });
});

describe('text set to the right at the start of a printed page', () => {
  it('keeps its room at the left where only a hidden column is before it', () => {
    const { mode, wb } = rig(), s = wb.sheet;
    const before = (hidden: boolean) => {
      wb.edit('t', () => {
        s.setInput(0, 0, 'x'); s.setCell(0, 2, { input: 'abcdefghijklmnopqrst', style: { align: 'right' } }); s.setInput(0, 1, hidden ? '' : 'y');
        s.setColHidden(1, hidden);
        s.setPageSetup({ ...(s.pageSetup ?? {}), colBreaks: [2] } as never);
      });
      const box = document.createElement('div');
      box.innerHTML = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[1];
      return parseFloat(box.querySelector<HTMLElement>('.sp-run')?.style.marginLeft || '0');
    };
    expect(before(true)).toBe(before(false));
  }, 30_000);
});

describe('Fill Down of a column\'s formula over an array, with structures beside', () => {
  it('is still refused, as another array can be there', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { s.setColDef(0, { formula: '=SEQUENCE(1,1)', firstRow: 0 }); s.setCell(0, 1, { input: '', structure: { kind: 'test' } } as never); s.setInput(2, 0, '=SEQUENCE(1,2)'); });
    expect(s.spills.size).toBeGreaterThan(0);
    expect(fillsOnSpill(s, [{ src: R(0, 0), dst: R(0, 0, 2, 0) }, { src: R(0, 1), dst: R(0, 1, 2, 1) }], true).some((h) => h)).toBe(true);
  });
});
