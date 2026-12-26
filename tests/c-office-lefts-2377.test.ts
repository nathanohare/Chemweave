// @vitest-environment jsdom
//
// Small things left from Office files (coordinators #2377): theme colors of a chart's trendlines, sticks and
// background, slides kept in other files, shape effects given as a container, and the room formulas take that read
// the same cells. (no source needed: what files hold and say; element names from ECMA-376 part 1, 20.1 and 21.2)
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { applyColorMods } from '../src/io/dml-color';
import * as officeChart from '../src/io/office-chart';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { heldCells, type WrittenSheet } from '../src/io/xlsx-relocate';
import { Doc } from '../src/model';
import { chartData, chartFromRange, chartInk, type Chart } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { keyOf } from '../src/sheet/refs';

const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const THEME = { dk1: '000000', lt1: 'FFFFFF', accent1: '1B7F79', accent2: 'C8553D', accent3: '3A86FF', accent4: '8AB17D', accent5: '6A4C93', accent6: 'F2A541' };
const DARK = '<a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr>';
const darkAccent = applyColorMods('C8553D', [{ localName: 'lumMod', getAttribute: () => '75000' }]).toLowerCase();

/** A scatter chart, `more` of it set, saved, its XML changed by `edit`, and read back; with what writes it again. */
function charted(more: (c: Chart) => Chart, edit: (xml: string) => string) {
  const wb = new Workbook();
  wb.edit('fill', () => [['x', 'y'], [1, 2], [2, 4], [3, 7]].forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
  const made = more(chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'scatter'));
  const was = chartXml(made, chartData(wb, wb.sheet, made)), xml = edit(was);
  expect(xml).not.toBe(was);
  const chart = readChartXml(parse(xml), made.at, made.w, made.h, 1)!.chart;
  return { chart, again: () => chartXml(chart, chartData(wb, wb.sheet, chart)) };
}
const first = (c: Chart, more: object): Chart => ({ ...c, series: c.series.map((s, i) => (i ? s : { ...s, ...more })) });
/** The part of a chart's XML from one tag to its end. */
const part = (xml: string, tag: string): string => { const at = xml.indexOf(`<c:${tag}>`), end = xml.indexOf(`</c:${tag}>`, at); return at < 0 || end < 0 ? '' : xml.slice(at, end); };

describe('a color of the file\'s theme in a chart', () => {
  it('stays the theme\'s on a trendline, and is shown', () => {
    const { chart, again } = charted((c) => first(c, { fit: { kind: 'linear', color: '#123456' } }), (x) => x.replace(/<a:srgbClr val="123456"\/>/i, DARK));
    officeChart.themeLook(chart, THEME);
    expect(part(again(), 'trendline')).toContain(DARK);
    expect(chart.series[0].fit).toMatchObject({ kind: 'linear', themeColor: darkAccent });
    // (another theme, another look; and none of it saved as a color of its own)
    officeChart.rethemed(chart, { ...THEME, accent2: '204060' });
    expect(chart.series[0].fit!.themeColor).not.toBe(darkAccent);
    expect(chart.series[0].fit!.color).toBeUndefined();
  });
  it('stays the theme\'s on peaks drawn as sticks, and is shown', () => {
    const { chart, again } = charted((c) => first(c, { sticks: true, color: '#123456' }), (x) => x.replace(/<a:srgbClr val="123456"\/>/gi, DARK));
    officeChart.themeLook(chart, THEME);
    expect(chart.series[0]).toMatchObject({ sticks: true, themeColor: darkAccent });
    expect(part(again(), 'errBars')).toContain(DARK);
  });
  it('stays the theme\'s on a trendline that has its series\' own', () => {
    const { chart, again } = charted((c) => first(c, { color: '#123456', fit: { kind: 'linear' } }), (x) => x.replace(/<a:srgbClr val="123456"\/>/gi, DARK));
    officeChart.themeLook(chart, THEME);
    expect(part(again(), 'trendline')).toContain(DARK);
  });
  it('is shown on the background, whose text shows on it, wherever the chart goes', () => {
    const { chart, again } = charted((c) => ({ ...c, background: '#123456' }), (x) => x.replace(/<a:srgbClr val="123456"\/>/i, '<a:schemeClr val="tx1"/>'));
    officeChart.themeLook(chart, THEME);
    expect(chart.background).toBe('#000000');
    expect(chartInk(chart)).toBe('#ffffff');
    expect(again()).toContain('<c:spPr><a:solidFill><a:srgbClr val="000000"/></a:solidFill>');
    // (white is what a chart without a color has)
    const plain = charted((c) => ({ ...c, background: '#123456' }), (x) => x.replace(/<a:srgbClr val="123456"\/>/i, '<a:schemeClr val="bg1"/>')).chart;
    officeChart.themeLook(plain, THEME);
    expect(plain.background).toBeUndefined();
  });
  it('is worked out again for a trendline without touching a palette picked here', () => {
    const chart = { kind: 'scatter', palette: 'safe', series: [{ y: '', fit: { kind: 'linear', scheme: DARK, themeColor: '#111111' } }] } as unknown as Chart;
    officeChart.rethemed(chart, THEME);
    expect(chart).toEqual({ kind: 'scatter', palette: 'safe', series: [{ y: '', fit: { kind: 'linear', scheme: DARK, themeColor: darkAccent } }] });
  });
});

const deck = async (more: object = {}) => {
  const d = Deck.blank(new Doc());
  d.docOf(0).bulk(() => { d.docOf(0).addShape({ kind: 'geo', geo: 'diamond', x1: 100, y1: 100, x2: 180, y2: 140, ...more }); });
  return unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc: d.docOf(0), notes: '' }] } as unknown as Parameters<typeof writePptx>[0], { async picture() { return null; } } as unknown as Parameters<typeof writePptx>[1]));
};
const change = (f: Record<string, Uint8Array>, name: string, to: (x: string) => string) => {
  const was = strFromU8(f[name]), now = to(was);
  expect(now).not.toBe(was);
  return { ...f, [name]: strToU8(now) };
};

describe('a slide whose entry leads out of the file', () => {
  it('is said to be kept in another file, not missing', async () => {
    const away = '<Relationship Id="far1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="https://example.com/slide9.xml" TargetMode="External"/>';
    const f = change(change(await deck(), 'ppt/_rels/presentation.xml.rels', (x) => x.replace('</Relationships>', `${away}</Relationships>`)),
      'ppt/presentation.xml', (x) => x.replace('</p:sldIdLst>', '<p:sldId id="900" r:id="far1"/></p:sldIdLst>'));
    const got = readPptx(zipSync(f));
    expect(got.warnings).toEqual(['A slide is kept in another file and was left out.']);
    expect(got.slides).toHaveLength(1);
  });
});

describe('a shape\'s effects given as a container (a:effectDag)', () => {
  it('are shown as those in a plain list are', async () => {
    const f = await deck({ glow: { color: '#ff0000', size: 8, transparency: 0 }, softEdge: 5, shadow: true });
    const looks = (files: Record<string, Uint8Array>) => { const s = readPptx(zipSync(files)).slides[0].contents.shapes[0]; return { glow: s?.glow, soft: s?.softEdge, shadow: s?.shadow }; };
    const plain = looks(f);
    expect(plain).toMatchObject({ glow: { size: 8 }, soft: 5, shadow: true });
    const name = 'ppt/slides/slide1.xml';
    expect(looks(change(f, name, (x) => x.replace('<a:effectLst>', '<a:effectDag>').replace('</a:effectLst>', '</a:effectDag>')))).toEqual(plain);
    expect(looks(change(f, name, (x) => x.replace('<a:effectLst>', '<a:effectDag><a:cont>').replace('</a:effectLst>', '</a:cont></a:effectDag>')))).toEqual(plain);
  });
});

describe('many chemistry formulas that read the same wide block', () => {
  it('take its room once, so its cells are still looked after', () => {
    // (100 formulas over all 16,384 columns: 1.6 million in all, past the limit of a million)
    const ms = { cells: Array.from({ length: 100 }, (_, r) => ({ r: r + 5, c: 0, formula: '=SUM(A1:XFD2)' })) } as unknown as WrittenSheet['ms'];
    heldCells([{ ms, name: 'Data', keys: [keyOf(0, 0), keyOf(1, 3)], at: (k) => k + 1 }]);
    expect(ms.held?.map(([r, c]) => [r, c])).toEqual([[0, 0], [1, 3]]);
  });
});
