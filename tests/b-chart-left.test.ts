// @vitest-environment jsdom
//
// Charts of a great many points drawn quickly in every kind, chart colors given as a gradient, a pattern or one of
// the theme's, and photos shown again and again in an RTF file. The files are made here, and the numbers in them are made up.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { strFromU8 } from 'fflate';
import type { Chart, Series, SeriesData } from '../src/sheet/chart';
import { newChartBox, type ChartBox } from '../src/sheet/chart-box';
import { chartItems } from '../src/render/chart-draw';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { writeRtf } from '../src/io/rtf';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { closeChartPane, openChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { imageCache, imageFor, loadImage } from '../src/render/images';

const COLOR = '#2060c0';
type Path = Extract<ReturnType<typeof chartItems>[number], { kind: 'path' }>;
function drawnOf(kind: Chart['kind'], ys: number[], more: { chart?: Partial<Chart>; series?: Partial<Series>; data?: Partial<SeriesData> } = {}) {
  const data: SeriesData = { name: 'Signal', color: COLOR, ys, xs: ys.map((_, j) => j + 1), cats: ys.map((_, j) => String(j + 1)), ...more.data };
  const chart: Chart = { id: 1, kind, series: [{ y: '=A1:A9', ...more.series }], x: {}, y: { min: 0, max: 100 }, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 600, h: 400, ...more.chart };
  const items = chartItems(chart, [data]), paths = items.filter((i): i is Path => i.kind === 'path');
  return { items, texts: items.filter((i) => i.kind === 'text').length, lines: paths.filter((p) => p.stroke), fills: paths.filter((p) => p.fill) };
}
const points = (p: Path) => p.segs.flatMap((s) => (s.k === 'Z' ? [] : [[s.x, s.y] as const]));
const spread = (p: Path) => { const at = points(p), xs = at.map((q) => q[0]), ys = at.map((q) => q[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; };
const longest = (ps: Path[]) => [...ps].sort((a, b) => b.segs.length - a.segs.length)[0];
const N = 40_000;
/** Between 40 and 60, but for one peak and one dip. */
const wave = Array.from({ length: N }, (_, i) => (i === 31_234 ? 95 : i === 12_345 ? 5 : 40 + (i * 7919) % 21));

describe('a chart of a great many points', () => {
  it('is a radar chart with a line of no more points than show, reaching as far in and out as the values do', () => {
    for (const filled of [false, true]) {
      const got = drawnOf('radar', [...wave, ...wave, ...wave], { chart: { filled, w: 240, h: 200 } }), line = longest(got.lines.filter((p) => p.stroke!.color === COLOR));
      expect(line.segs.length).toBeLessThan(N * 2);
      // (the outer ring, the grid line at the top of the axis, has the plot's middle and size)
      const ring = longest(got.lines.filter((p) => p.stroke!.color === '#e3e3e3')), [x1, x2, y1, y2] = spread(got.lines.filter((p) => p.stroke!.color === '#e3e3e3').reduce((a, b) => (spread(b)[1] > spread(a)[1] ? b : a)));
      expect(ring.segs.length).toBeLessThan(1000);
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, R = (x2 - x1) / 2, out = points(line).map(([x, y]) => Math.hypot(x - cx, y - cy) / R);
      expect(Math.max(...out)).toBeCloseTo(0.95, 2);
      expect(Math.min(...out)).toBeCloseTo(0.05, 2);
    }
  });

  it('is a radar chart with only as many names and spokes as there is room for', () => {
    const got = drawnOf('radar', wave);
    expect(got.texts).toBeLessThan(200);
    expect(longest(got.lines.filter((p) => p.stroke!.color === '#bfbfbf')).segs.length).toBeLessThan(2500);
    // (nor does one lie over much of the next, however long they are)
    for (const n of [150, 500, 40_000]) {
      const names = drawnOf('radar', wave.slice(0, n), { data: { cats: wave.slice(0, n).map((_, i) => `Sample ${i}`) } }).items.flatMap((i) => (i.kind === 'text' && i.text.startsWith('Sample') ? [i] : []));
      expect(names.length).toBeGreaterThan(20);
      const box = (t: (typeof names)[number]) => { const w = t.text.length * t.size * 0.5; return { x: t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x, y: t.y, w }; };
      names.map(box).forEach((b, i, all) => { const a = all[(i || all.length) - 1]; expect(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 6 && Math.abs(a.y - b.y) < 4).toBe(false); });
    }
    // (all of them on an ordinary one)
    expect(drawnOf('radar', wave.slice(0, 40)).texts).toBeGreaterThanOrEqual(40);
  });

  it('has a dashed line of no more points than show', () => {
    // (nearly level, so that its dashes add few pieces)
    expect(longest(drawnOf('line', wave.map((_, i) => 50 + i / N), { series: { dash: 'dash' } }).lines).segs.length).toBeLessThan(25_000);
    // (one that goes up and down has the dashes it had: they go by its whole length)
    expect(longest(drawnOf('line', wave, { series: { dash: 'dash' } }).lines).segs.length).toBeGreaterThan(N);
  });

  it('has one marker where many would hide one another, and all of them when they are few', () => {
    const flat = wave.map((v) => (v > 90 || v < 10 ? v : 50));
    const got = drawnOf('scatter', flat).fills.filter((p) => p.fill === COLOR);
    expect(got.length).toBeLessThan(8000);
    expect(got.length).toBeGreaterThan(3000);
    const [, , top, bottom] = got.map(spread).reduce((a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])]);
    const few = drawnOf('scatter', [95, 5]).fills.filter((p) => p.fill === COLOR).map(spread);
    expect(top).toBeCloseTo(Math.min(...few.map((s) => s[2])), 1);
    expect(bottom).toBeCloseTo(Math.max(...few.map((s) => s[3])), 1);
    expect(drawnOf('scatter', flat.slice(0, 4000)).fills.filter((p) => p.fill === COLOR)).toHaveLength(4000);
  });

  it('has the longest of the sticks that stand in one place, each way', () => {
    const ys = wave.map((v, i) => (i % 2 ? -v : v)), chart = { y: { min: -100, max: 100 } }, series = { sticks: true };
    const sticks = drawnOf('scatter', ys, { chart, series: { ...series, lineWidth: 0.01 } }).lines.filter((p) => p.stroke!.color === COLOR), line = longest(sticks);
    // (as wide as the place they fill together: a tenth of a pixel, 0.075 points)
    expect(line.stroke!.width).toBeCloseTo(0.075, 3);
    expect(line.segs.length).toBeLessThan(25_000);
    const few = longest(drawnOf('scatter', [95, -5, 5, -60], { chart, series }).lines.filter((p) => p.stroke!.color === COLOR));
    expect(spread(line)[2]).toBeCloseTo(spread(few)[2], 1);
    expect(spread(line)[3]).toBeCloseTo(spread(few)[3], 1);
  });

  it('has error bars that cover what all of them do, as one where they lie over one another', () => {
    const bars = (ys: number[], n: number) => longest(drawnOf('line', ys, { series: { line: false, errors: { kind: 'fixed', value: 2 } }, data: { plus: ys.map(() => 2), minus: ys.map(() => 2) } }).lines.filter((p) => p.stroke!.color === '#404040' && p.segs.length >= n));
    const all = bars(wave, 100), few = bars([95, 5, 50], 6);
    expect(all.segs.length).toBeLessThan(N * 6 * 0.75);
    expect(spread(all).slice(2)).toEqual([expect.closeTo(spread(few)[2], 1), expect.closeTo(spread(few)[3], 1)]);
    // (nothing between the peak and the rest)
    const upright = all.segs.flatMap((s, i) => (i % 2 && s.k === 'L' && all.segs[i - 1].k === 'M' && (all.segs[i - 1] as { x: number }).x === s.x ? [[(all.segs[i - 1] as { y: number }).y, s.y]] : []));
    const [top, , bottom] = [spread(few)[2], 0, spread(few)[3]], at = (v: number) => bottom + ((top - bottom) * (v - 3)) / 94;
    expect(upright.some(([a, b]) => Math.min(a, b) < at(80) && Math.max(a, b) > at(80))).toBe(false);
  });

  it('has only as many category names as there is room for', () => {
    expect(drawnOf('line', wave).texts).toBeLessThan(100);
  });
});

const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const AT = { row: 0, col: 0, dx: 0, dy: 0 };
/** A chart with one series, its fill or line, what else it has, its group's own settings and the chart's own look. */
function read(kind: string, spPr: string, more = '', group = '', look = ''): Chart {
  const x = `<c:chartSpace ${C}><c:chart><c:plotArea><c:${kind}Chart>${group}<c:ser><c:idx val="0"/><c:order val="0"/><c:spPr>${spPr}</c:spPr>${more}<c:val><c:numRef><c:f>Sheet1!$B$1:$B$3</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:${kind}Chart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart>${look ? `<c:spPr>${look}</c:spPr>` : ''}</c:chartSpace>`;
  return readChartXml(new DOMParser().parseFromString(x, 'application/xml'), AT, 300, 200, 1)!.chart;
}
const rgb = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const accent2 = '<a:schemeClr val="accent2"/>';
const gradient = '<a:gradFill><a:gsLst><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs><a:gs pos="0"><a:srgbClr val="CC0000"/></a:gs></a:gsLst></a:gradFill>';
const pattern = '<a:pattFill prst="pct50"><a:fgClr><a:prstClr val="red"/></a:fgClr><a:bgClr><a:srgbClr val="00FF00"/></a:bgClr></a:pattFill>';

describe('a radar chart\'s series filled', () => {
  const FILLED = '<c:radarStyle val="filled"/>', border = `<a:ln>${rgb('00FF00')}</a:ln>`;
  it('with one of the theme\'s colors, a gradient or a pattern has that color, not its border\'s', () => {
    expect(read('radar', `<a:solidFill>${accent2}</a:solidFill>${border}`, '', FILLED).series[0]).toMatchObject({ scheme: accent2 });
    expect(read('radar', `<a:solidFill>${accent2}</a:solidFill>${border}`, '', FILLED).series[0].color).toBeUndefined();
    expect(read('radar', gradient + border, '', FILLED).series[0].color).toBe('#cc0000');
    expect(read('radar', pattern + border, '', FILLED).series[0].color).toBe('#ff0000');
  });
  it('has its line\'s color in a chart that is not filled', () => {
    expect(read('radar', gradient + `<a:ln w="38100">${rgb('00FF00')}<a:prstDash val="dash"/></a:ln>`, '', '<c:radarStyle val="marker"/>').series[0]).toMatchObject({ color: '#00ff00', lineWidth: 4, dash: 'dash' });
    expect(read('radar', border, '', '<c:radarStyle val="marker"/>').series[0].color).toBe('#00ff00');
    expect(read('radar', `<a:solidFill>${accent2}</a:solidFill>${border}`, '', '<c:radarStyle val="marker"/>').series[0].color).toBe('#00ff00');
  });
});

describe('a gradient or a pattern on another part of a chart', () => {
  it('gives a trendline its color', () => {
    const fit = (f: string) => read('line', '', `<c:trendline><c:spPr><a:ln w="19050">${f}</a:ln></c:spPr><c:trendlineType val="linear"/></c:trendline>`).series[0].fit?.color;
    expect([gradient, pattern, rgb('123456')].map(fit)).toEqual(['#cc0000', '#ff0000', '#123456']);
  });
  it('gives the chart a background of its colors mixed, which its text shows on', () => {
    const back = (f: string) => read('line', '', '', '', f).background;
    expect([gradient, pattern, rgb('123456'), rgb('FFFFFF'), '<a:noFill/>'].map(back)).toEqual(['#660080', '#808000', '#123456', undefined, 'none']);
    // (black dots on white, one in twenty)
    expect(back('<a:pattFill prst="pct5"><a:fgClr><a:srgbClr val="000000"/></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"/></a:bgClr></a:pattFill>')).toBe('#f2f2f2');
    // (a share there is not, as a damaged file can say)
    expect(back(pattern.replace('pct50', 'pct150'))).toBe('#ff0000');
  });
  it('has white text on a dark one, when drawn and when saved, and dark text on a light one', () => {
    const inks = (background: string | undefined, kind: Chart['kind'] = 'line') => {
      const { items } = drawnOf(kind, [20, 60, 40], { chart: { title: 'Yield', background, w: 600, h: 400 }, data: { plus: [5, 5, 5], minus: [5, 5, 5] } });
      return [...new Set(items.flatMap((i) => (i.kind === 'text' ? [i.color] : [])))];
    };
    expect(inks(read('line', '', '', '', gradient).background)).toEqual(['#ffffff']);
    expect(['#123456', '#000', '#808000'].map((c) => inks(c))).toEqual([['#ffffff'], ['#ffffff'], ['#ffffff']]);
    expect([undefined, 'none', '#ffffff', '#f2f2f2', '#ffc000'].map((c) => inks(c))).toEqual(Array(5).fill(['#404040']));
    expect(inks('#123456', 'decomp')).toEqual(['#ffffff']);
    const saved = (background?: string) => { const c = read('line', ''); return chartXml({ ...c, background }, []).split('<c:txPr>').pop()!; };
    expect(saved('#123456')).toContain('<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>');
    expect(saved()).toContain('<a:solidFill><a:srgbClr val="404040"/></a:solidFill>');
  });
});

describe('a photo shown in many places of an RTF file', () => {
  const JPEG = new Uint8Array(3000).map((_, i) => (i < 4 ? [0xff, 0xd8, 0xff, 0xe0][i] : (i * 7) & 0x7f)), SMALL = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), PNG = new Uint8Array(2000).fill(1);
  const src = `data:image/jpeg;base64,${btoa(String.fromCharCode(...JPEG))}`;
  const doc = { ...newDocument(), runs: [1, 2, 3].map((i) => objectRun(i, {})), paras: [{}], objects: Object.fromEntries([1, 2, 3].map((i) => [i, { kind: 'picture', src, w: 72, h: 36 }])) } as DocText;
  const kinds = async (svgToJpeg?: () => Promise<Uint8Array | null>) => {
    const rtf = strFromU8(await writeRtf(doc, { svgToPng: async () => PNG, ...(svgToJpeg ? { svgToJpeg } : {}), room: { again: 0, all: 1e6 } }), true);
    return [...rtf.matchAll(/\\pict\\(png|jpeg)blip\\picw\d+\\pich\d+[^\n]*\n([0-9a-f\n]*)\}/g)].map((m) => [m[1], m[2].replace(/\n/g, '').length / 2]);
  };
  it('has smaller copies that are JPEGs too', async () => {
    expect(await kinds(async () => SMALL)).toEqual([['jpeg', 3000], ['jpeg', 4], ['jpeg', 4]]);
  });
  it('has PNG ones where no JPEG can be made', async () => {
    for (const none of [undefined, async () => null]) expect(await kinds(none)).toEqual([['jpeg', 3000], ['png', 2000], ['png', 2000]]);
  });
});

describe('a picture loaded', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('takes no room in the store when it is only for now, and makes others give way when it is kept', async () => {
    const made: string[] = [];
    vi.stubGlobal('Image', class { onload?: () => void; set src(s: string) { made.push(s); setTimeout(() => this.onload?.(), 0); } });
    const url = (c: string) => `data:image/png;base64,${c.repeat(60)}`, keep = imageCache.keepChars, wait = () => new Promise((r) => setTimeout(r, 5));
    try {
      imageCache.keepChars = 150;
      imageFor(url('A'));
      await wait();
      await loadImage(url('B'), false);
      made.length = 0;
      expect(imageFor(url('A'))).not.toBeNull();
      imageFor(url('B'));
      expect(made).toEqual([url('B')]);
      await wait();
      await loadImage(url('C'));
      await wait();
      made.length = 0;
      imageFor(url('A'));
      expect(made).toEqual([url('A')]);
    } finally { imageCache.keepChars = keep; }
  });
});

describe('a chart whose numbers were all left out, changed in the Chart Pane', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('still says that they were', () => {
    let now: ChartBox = { ...newChartBox('column'), cells: [], cut: true };
    openChartPane({ current: () => now, commit: (b) => { now = b; }, remove: () => {}, undo: () => {}, redo: () => {}, closed: () => {} } satisfies ChartBinding, () => {});
    document.querySelector<HTMLButtonElement>('.cpane-kinds [data-kind="line"]')!.click();
    vi.advanceTimersByTime(1000);
    expect(now).toMatchObject({ cut: true, chart: { kind: 'line' } });
  });
});
