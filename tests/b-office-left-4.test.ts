// @vitest-environment jsdom
//
// Lows of the PowerPoint and chart readers (coordinators #2054): a marker's color and its line's, a narrowed text box at the bottom
// of its frame, kept text settings out of range, and a group whose reading was cut short. Every file here is built in the test
// itself (simulated, not made by PowerPoint). The markup follows ECMA-376 Part 1 (DrawingML, PresentationML).
import { describe, expect, it, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Caption, type Shape } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { soundLevels } from '../src/io/pptx-keep';
import { readChartXml } from '../src/io/xlsx-chart';
import { Deck } from '../src/deck/deck';

// (no damaged file is known that the reader can't read, so the fault is made here: a text that says "Faulty text" throws)
const fault = { reading: false };
vi.mock('../src/io/native-print', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/native-print')>();
  return {
    ...real,
    textPrint: (el: Element | null, ...rest: unknown[]) => {
      if (fault.reading && (el?.textContent ?? '').includes('Faulty text')) throw new TypeError('a fault in the reader');
      return (real.textPrint as (...a: unknown[]) => string)(el, ...rest);
    },
  };
});

const S1 = 'ppt/slides/slide1.xml', E = 12700;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
};
const docOf = (got: PptxRead): Doc => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(got.slides[0].contents); return d; };
async function saved(make: (d: Doc) => void, from?: PptxRead): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc()), d = from ? docOf(from) : new Doc();
  d.bulk(() => make(d));
  return writePptx({ size: deck.size, master: from?.master ?? deck.master, ...(from ? { settings: from.settings, oleKept: from.oleKept } : {}), slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as unknown as DeckData, opts);
}
function edited(bytes: Uint8Array, change: (x: string) => string): Uint8Array {
  const files = unzipSync(bytes), was = strFromU8(files[S1]), now = change(was);
  expect(now).not.toBe(was);
  return zipSync({ ...files, [S1]: strToU8(now) });
}

const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const fill = (color: string) => `<a:solidFill><a:${color}/></a:solidFill>`;
const series = (line: string, marker: string, kind = 'line') => {
  const x = `<c:chartSpace ${C}><c:chart><c:plotArea><c:${kind}Chart><c:ser><c:idx val="0"/><c:order val="0"/>${!line ? '' : `<c:spPr>${kind === 'line' ? `<a:ln w="19050">${line}</a:ln>` : line}</c:spPr>`}<c:marker><c:spPr>${marker}</c:spPr></c:marker><c:val><c:numRef><c:f>Sheet1!$B$1:$B$3</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:${kind}Chart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
  const s = readChartXml(new DOMParser().parseFromString(x, 'application/xml'), { row: 0, col: 0, dx: 0, dy: 0 }, 300, 200, 1)!.chart.series[0];
  return s.color ?? s.scheme;
};
const accent2 = '<a:schemeClr val="accent2"/>';

describe('a chart line and its marker in different colors', () => {
  it('is in the line\'s color, also when that is one of the theme\'s', () => {
    for (const c of ['srgbClr val="CC0000"', 'hslClr hue="0" sat="100000" lum="50000"', 'prstClr val="red"']) expect(series(fill('schemeClr val="accent2"'), fill(c)), c).toBe(accent2);
    expect(series(fill('srgbClr val="00FF00"'), fill('srgbClr val="CC0000"'))).toBe('#00ff00');
    expect(series('', fill('srgbClr val="CC0000"'))).toBe('#cc0000');
    expect(series('<a:noFill/>', fill('srgbClr val="CC0000"'))).toBe('#cc0000');
  });
  it('is in the color of the marker\'s gradient or pattern, not of the marker\'s border', () => {
    const border = `<a:ln>${fill('srgbClr val="FFFFFF"')}</a:ln>`;
    const gradient = (...stops: string[]) => `<a:gradFill><a:gsLst>${stops.map((c, k) => `<a:gs pos="${k * 100000}"><a:${c}/></a:gs>`).join('')}</a:gsLst></a:gradFill>${border}`;
    expect(series('', gradient('schemeClr val="accent2"', 'schemeClr val="accent3"'))).toBe(accent2);
    expect(series('', gradient('hslClr hue="0" sat="100000" lum="50000"', 'srgbClr val="FFCCCC"'))).toBe('#ff0000');
    expect(series('', `<a:pattFill prst="pct50"><a:fgClr><a:prstClr val="red"/></a:fgClr><a:bgClr><a:srgbClr val="00FF00"/></a:bgClr></a:pattFill>${border}`)).toBe('#ff0000');
    // (the stop at the start of it, wherever it is written)
    expect(series('', `<a:gradFill><a:gsLst><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs><a:gs pos="0"><a:srgbClr val="CC0000"/></a:gs></a:gsLst></a:gradFill>`)).toBe('#cc0000');
    // (nor the border's or the background's when the fill has no color to give)
    for (const f of ['<a:gradFill/>', '<a:gradFill><a:gsLst/></a:gradFill>', '<a:pattFill prst="pct50"/>', '<a:pattFill prst="pct50"><a:bgClr><a:srgbClr val="00FF00"/></a:bgClr></a:pattFill>', '<a:blipFill/>']) expect(series('', f + border), f).toBeUndefined();
    // (a hollow one has its border's)
    expect(series('', `<a:noFill/><a:ln>${fill('srgbClr val="CC0000"')}</a:ln>`)).toBe('#cc0000');
    expect(series('', `<a:noFill/><a:ln>${fill('schemeClr val="accent2"')}</a:ln>`)).toBe(accent2);
  });
});

describe('a chart line or bar with a gradient or a pattern', () => {
  it('has its first color, whatever color its markers have', () => {
    const red = '<a:solidFill><a:srgbClr val="CC0000"/></a:solidFill>';
    const gradient = '<a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="accent2"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst></a:gradFill>';
    const pattern = '<a:pattFill prst="pct50"><a:fgClr><a:srgbClr val="00FF00"/></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"/></a:bgClr></a:pattFill>';
    for (const kind of ['line', 'bar', 'area']) {
      expect(series(gradient, red, kind), kind).toBe(accent2);
      expect(series(pattern, red, kind), kind).toBe('#00ff00');
    }
  });
});

describe('a text box fitted to its text, with the text at the bottom or middle of its frame, made narrower', () => {
  it.each(['b', 'ctr', 't'])('keeps its text where it was (%s)', async (anchor) => {
    const b = await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Some words that take a line and a bit more' }], justify: 'left', wrap: 300 } as Omit<Caption, 'id'>); });
    // (a frame 200 pt high, taller than the text, as PowerPoint leaves it until the text is typed in)
    const got = readPptx(edited(b, (x) => x.replace(/<a:ext cx="(\d+)" cy="\d+"\/>(?=<\/a:xfrm><a:prstGeom prst="rect">)/, `<a:ext cx="$1" cy="${200 * E}"/>`).replace(/ anchor="t"([^>]*?)(\/>|>.*?<\/a:bodyPr>)/, ` anchor="${anchor}"$1><a:spAutoFit/></a:bodyPr>`)));
    const c = [...docOf(got).captions.values()][0];
    const again = await saved((d) => { d.updateCaption(c.id, { wrap: 120 }); }, got);
    // (the frame PowerPoint is given starts just above the text's first baseline, wherever in the old frame that was)
    const top = Number(/<a:off x="\d+" y="(\d+)"\/>/.exec(/<p:sp>.*?<\/p:sp>/s.exec(strFromU8(unzipSync(again)[S1]))![0])![1]) / E;
    expect(c.y - top).toBeGreaterThan(5);
    expect(c.y - top).toBeLessThan(20);
    const now = [...docOf(readPptx(again)).captions.values()][0];
    expect(now.wrap).toBeCloseTo(120, 0);
    expect(now.y).toBeCloseTo(c.y, 0);
  });
});

describe('kept text settings with a unit or out of range', () => {
  // (letter spacing is at most 4,000 pt either way, 20.1.10.74 ST_TextPoint; a blur or a distance is a whole number of EMU from 0 up, 20.1.10.42 ST_PositiveCoordinate)
  const level = (attrs: string, inside = '') => soundLevels(`<a:lvl1pPr lvl="0"><a:defRPr ${attrs}>${inside}</a:defRPr></a:lvl1pPr>`);
  const shadow = (attrs: string) => level('', `<a:effectLst><a:outerShdw ${attrs}><a:srgbClr val="000000"/></a:outerShdw></a:effectLst>`);
  it('are kept only when they can be', () => {
    for (const v of ['40pt', '-40pt', '4000pt', '-300', '400000']) expect(level(`spc="${v}"`), v).toBe(true);
    for (const v of ['5000pt', '-5000pt', '100in', '400001', '40%', '40.5']) expect(level(`spc="${v}"`), v).toBe(false);
    for (const v of ['blurRad="50800" dist="38100"', 'blurRad="0"', 'dist="27273042316900"']) expect(shadow(v), v).toBe(true);
    for (const v of ['blurRad="-50800"', 'dist="-1"', 'blurRad="99999999999999"', 'dist="4pt"', 'dir="-1"', 'dir="21600000"', 'kx="5pt"']) expect(shadow(v), v).toBe(false);
    for (const [w, ok] of [['19050', true], ['-19050', false], ['5pt', false]] as const) expect(level('', `<a:ln w="${w}"><a:noFill/></a:ln>`), w).toBe(ok);
  });
});

describe('a group whose reading was cut short', () => {
  it('keeps what was read of it together', async () => {
    const box = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160, ...more });
    const g = { grp: 1, grpName: 'Mine' };
    const make = (boxes: number, inGroup = true) => saved((d) => {
      for (let k = 1; k <= boxes; k++) d.addShape(box(100 * k, g));
      d.addCaption({ x: 400, y: 130, runs: [{ text: 'Faulty text' }], justify: 'left', ...(inGroup ? g : {}) } as Omit<Caption, 'id'>);
    });
    const read = (b: Uint8Array) => {
      fault.reading = true;
      let got: PptxRead;
      try { got = readPptx(b); } finally { fault.reading = false; }
      expect(got.warnings).toContain('Part of slide 1 could not be read; what was read of it came in.');
      return [...docOf(got).shapes.values()].map((s) => s.grp);
    };
    expect(read(await make(2))).toEqual([1, 1]);
    // (one thing is no group)
    expect(read(await make(1))).toEqual([undefined]);
    // (one undone in PowerPoint, its wrapper gone, stays undone when something else can't be read)
    const undone = edited(await make(2, false), (x) => x.replace(/<p:grpSp>.*?<\/p:grpSpPr>/s, '').replace('</p:grpSp>', ''));
    expect(read(undone)).toEqual([undefined, undefined]);
  });
});
