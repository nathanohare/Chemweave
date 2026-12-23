// @vitest-environment jsdom
//
// A chart's data read for all its series together: a limit in proportion to the cells it is over.
import { describe, expect, it } from 'vitest';
import type { Series } from '../src/sheet/chart';
import { chartData } from '../src/sheet/chart';
import { BoxCache, ChartBox, boxBook, boxData, newChartBox } from '../src/sheet/chart-box';
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Workbook } from '../src/sheet/workbook';
import { chartSvg } from '../src/render/chart-draw';
import { cachesOf, keptBookBytes, newRoom, type FileRoom } from '../src/io/office-chart';
import { JSDOM } from 'jsdom';

/** A column chart of `cells`, with the series `of` makes from the first. */
function box(cells: string[][], of: (first: Series) => Series[]): ChartBox {
  const b = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78'], ['B', '85']]);
  b.chart.series = of(b.chart.series[0]);
  return { ...b, cells };
}
/** A sheet with a number at the top of column B and one far down it. */
const sparse = (rows: number): string[][] => [['', '78'], ...Array.from({ length: rows - 2 }, (): string[] => []), ['', '85']];
const plain = { name: undefined, x: undefined };

describe('the data of a chart with many series', () => {
  it('is read up to a limit for all of them together, the first series whole', () => {
    const b = box(sparse(100_000), (s) => Array.from({ length: 150 }, () => ({ ...s, ...plain, y: '=Sheet1!$B$1:$B$100000' })));
    const data = boxData(b);
    expect(data).toHaveLength(150);
    expect(data[0].ys).toHaveLength(100_000);
    expect(data[0].ys[99_999]).toBe(85);
    expect(data.reduce((n, s) => n + s.ys.length, 0)).toBeLessThan(5_000_000);
    // (what the series are over stays as it was)
    expect(b.chart.series[149].y).toBe('=Sheet1!$B$1:$B$100000');
  }, 60_000);

  it('counts hidden columns in each block of a union', () => {
    const blocks = Array.from({ length: 150 }, () => 'Sheet1!$C$1:$C$50000').join(',');
    const cells = sparse(50_000);
    cells[49_999] = ['', '85', '1'];
    const b = box(cells, (s) => [{ ...s, ...plain, y: `=(${blocks},Sheet1!$B$1:$B$1)` }]);
    const { wb, sheet } = boxBook(b);
    sheet.hiddenCols.set(2, true);
    sheet.lastCol = 2;
    // (150 × 50,000 hidden cells are past the limit, so the series is left out)
    expect(chartData(wb, sheet, b.chart)[0].ys).toEqual([]);
  }, 60_000);

  it('leaves nothing out of a few long columns with few numbers in them', () => {
    // six series of 175,000 rows with about 120 numbers each
    const rows = 175_000, cells = Array.from({ length: rows }, (_, r): string[] => (r % 1500 === 0 || r === rows - 1 ? Array.from({ length: 7 }, (_x, c) => String(r + c)) : []));
    const b = box(cells, (s) => Array.from({ length: 6 }, (_, i) => ({ ...s, name: undefined, x: `=Sheet1!$A$1:$A$${rows}`, y: `=Sheet1!$${'BCDEFG'[i]}$1:$${'BCDEFG'[i]}$${rows}` })));
    b.chart.kind = 'scatter';
    expect(boxData(b).map((d) => [d.ys.length, d.ys[rows - 1], d.xs[rows - 1], d.cut])).toEqual(Array.from({ length: 6 }, (_, i) => [rows, rows + i, rows - 1, undefined]));
  });

  it('reads whole columns only as far as they are filled when one other column is long', () => {
    // thirty series over whole columns of three numbers, beside one of a million
    const wb = new Workbook();
    wb.sheet.setInput(0, 40, '=SEQUENCE(1000000)');
    for (let c = 0; c < 30; c++) for (let r = 0; r < 3; r++) wb.sheet.setInput(r, c, String(r + c));
    const first = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78']]).chart, col = (c: number) => (c < 26 ? '' : 'A') + String.fromCharCode(65 + (c % 26));
    const data = chartData(wb, wb.sheet, { ...first, series: Array.from({ length: 30 }, (_, i) => ({ ...first.series[0], ...plain, y: `=Sheet1!$${col(i)}:$${col(i)}` })) });
    expect(data.map((d) => d.ys.slice(0, 3))).toEqual(Array.from({ length: 30 }, (_, i) => [i, i + 1, i + 2]));
    expect(data.some((d) => d.cut)).toBe(false);
  }, 60_000);

  it('says in the chart when a series is left out, and draws no shares of a part of the whole', () => {
    const b = box(sparse(100_000), (s) => Array.from({ length: 60 }, () => ({ ...s, ...plain, y: '=Sheet1!$B$1:$B$100000' })));
    const data = boxData(b), svg = (percent: boolean) => chartSvg({ ...b.chart, stacked: true, percent, w: 600, h: 400, legend: 'none' }, data);
    expect(data[0].cut).toBeUndefined();
    expect(data[59]).toMatchObject({ cut: true, ys: [], cats: [] });
    expect(svg(false)).toContain('too much data');
    const bars = (x: string) => x.split(data[0].color).length - 1;
    expect(bars(svg(false))).toBeGreaterThan(0);
    expect(bars(svg(true))).toBe(0);
    expect(chartSvg(b.chart, data.slice(0, 1))).not.toContain('too much data');
  }, 60_000);

  it('leaves out a whole series when its bubble sizes or error amounts are past the limit, not only those', () => {
    const y = '=Sheet1!$B$1:$B$100000';
    for (const kind of ['bubble', 'scatter'] as const) {
      const b = box(sparse(100_000), (s) => Array.from({ length: 40 }, () => ({ ...s, ...plain, y, ...(kind === 'bubble' ? { size: y } : { errors: { kind: 'cells' as const, plus: y } }) })));
      b.chart.kind = kind;
      const data = boxData(b);
      expect(data.some((d) => d.cut)).toBe(true);
      for (const d of data) {
        const more = kind === 'bubble' ? d.sizes! : d.plus!;
        expect(more).toHaveLength(d.ys.length);
        if (!d.cut) expect([d.ys[99_999], more[99_999]]).toEqual([85, 85]);
      }
    }
  }, 60_000);

  it('is whole for every series of a full block of cells', () => {
    const cells = Array.from({ length: 2000 }, (_, r) => Array.from({ length: 21 }, (_x, c) => String(r + c)));
    const col = (c: number) => String.fromCharCode(65 + c);
    const b = box(cells, (s) => Array.from({ length: 20 }, (_, i) => ({ ...s, name: undefined, x: '=Sheet1!$A$1:$A$2000', y: `=Sheet1!$${col(i + 1)}$1:$${col(i + 1)}$2000` })));
    const data = boxData(b);
    expect(data.map((s) => [s.ys.length, s.cats.length])).toEqual(Array.from({ length: 20 }, () => [2000, 2000]));
    expect(data[19].ys[1999]).toBe(1999 + 20);
  });

  it('is whole for a spreadsheet\'s arrays, whose values one formula gives', () => {
    const wb = new Workbook();
    wb.sheet.setInput(0, 0, '=SEQUENCE(100000,31)');
    const col = (c: number) => (c < 26 ? '' : 'A') + String.fromCharCode(65 + (c % 26));
    const first = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78']]).chart;
    const data = chartData(wb, wb.sheet, { ...first, series: Array.from({ length: 30 }, (_, i) => ({ ...first.series[0], name: undefined, x: '=Sheet1!$A$1:$A$100000', y: `=Sheet1!$${col(i + 1)}$1:$${col(i + 1)}$100000` })) });
    expect(new Set(data.map((s) => `${s.ys.length} ${s.cats.length}`))).toEqual(new Set(['100000 100000']));
    // (the last row's 31st number)
    expect(data[29].ys[99_999]).toBe(3_100_000);
    expect(data[29].cats[99_999]).toBe(String(3_100_000 - 30));
  }, 60_000);

  it('has long labels that many series share, on every one of them', () => {
    const long = 'Catalyst '.repeat(100);
    const b = box(Array.from({ length: 20_000 }, (_, r) => [long + (r % 2), '1']), (s) => Array.from({ length: 8 }, () => ({ ...s, name: undefined, x: '=Sheet1!$A$1:$A$20000', y: '=Sheet1!$B$1:$B$20000' })));
    expect(boxData(b).map((s) => [s.cats[0], s.cats[19_999]])).toEqual(Array.from({ length: 8 }, () => [long + 0, long + 1]));
  });

  it('has formulas that fill cells up to a limit for the chart', () => {
    const two = (n: number) => box([[`=SEQUENCE(${n})`, `=SEQUENCE(${n})`]], (s) => ['A', 'B'].map((c) => ({ ...s, ...plain, y: `=Sheet1!$${c}$1:$${c}$${n}` })));
    expect(boxData(two(1000)).map((s) => s.ys[999])).toEqual([1000, 1000]);
    const big = boxBook(two(600_000)).sheet;
    expect(big.values.size).toBeLessThan(700_000);
    expect(String(big.value(0, 1))).toContain('#SPILL!');
    // (only that array: what comes after it is worked out as usual)
    const after = box([['=SEQUENCE(600000)', '=SEQUENCE(600000)'], ['', '', '=39*2'], ['', '', '=C2+7']], (x) => [{ ...x, ...plain, y: '=Sheet1!$C$2:$C$3' }]);
    expect(boxData(after)[0].ys).toEqual([78, 85]);
    // (an array worked out again counts once)
    const again = boxBook(box([['=SEQUENCE(600000,1,INDIRECT("B1"))', '1']], (s) => [s])).sheet;
    expect(again.value(599_999, 0)).toBe(600_000);
  }, 60_000);

  it('keeps each value on its category in a union after columns read only as far as they are filled', () => {
    const wb = new Workbook(), s = wb.sheet;
    s.setInput(1_048_575, 25, '1');
    s.setInput(0, 0, '3');
    s.setInput(0, 1, '10');
    const first = newChartBox('line').chart;
    const data = chartData(wb, s, { ...first, series: [...Array.from({ length: 17 }, () => '=Sheet1!$H:$H'), '=(Sheet1!$A$1:$A$500,Sheet1!$B$1:$B$5)'].map((y) => ({ ...first.series[0], ...plain, y })) });
    const { ys } = data[17];
    expect([ys[0], ys[500]]).toEqual([3, 10]);
  });

  it('is kept for the last few large charts, and read again for the others', () => {
    let made = 0;
    const cache = new BoxCache((b) => ({ of: b, n: ++made }), () => 1_500_000);
    const boxes = [1, 2, 3].map(() => box([['', '1']], (s) => [s]));
    const [a, b, c] = boxes.map((x) => cache.get(x));
    expect(cache.get(boxes[1])).toBe(b);
    expect(cache.get(boxes[2])).toBe(c);
    expect(cache.get(boxes[0])).toMatchObject({ of: a.of, n: 4 });
  });

  const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const points = (n: number, step = 1) => Array.from({ length: Math.ceil(n / step) }, (_, i) => `<c:pt idx="${i * step}"><c:v>5</c:v></c:pt>`).join('');
  const ref = (n: number, pts: string, col = 'B') => `<c:numRef><c:f>Sheet1!$${col}$1:$${col}$${n}</c:f><c:numCache><c:ptCount val="${n}"/>${pts}</c:numCache></c:numRef>`;

  it('takes the numbers cached in a file, the blanks between them up to a limit for all its charts', () => {
    const read = (xml: string, file: FileRoom) => {
      const cut = { values: 0 }, doc = new (new JSDOM('').window.DOMParser)().parseFromString(`<c:chartSpace xmlns:c="${C}">${xml}</c:chartSpace>`, 'text/xml');
      return [cachesOf(doc, cut, file).map((x) => x.values.length), cut.values];
    };
    const file: FileRoom = { ...newRoom(), left: 3000, small: 1000 };
    // (12,000 cells with 6,000 of them filled: 6,000 blanks; 2,000 with 10 filled: 1,990)
    expect(read(ref(2000, points(2000, 200)), file)).toEqual([[2000], 0]);
    expect(read(ref(12000, points(12000, 2)), file)).toEqual([[], 12000]);
    // a chart whose numbers are in the file is whole after that, and so is a small one, beside a cache that has no room
    expect(read(ref(1500, points(1500)), file)).toEqual([[1500], 0]);
    file.left = 0;
    expect(read(ref(12000, points(12000, 2)) + ref(100, points(1), 'C'), file)).toEqual([[100], 12000]);
    // (the small ones' own room runs out too)
    expect(read(ref(2000, points(2000, 200)), file)).toEqual([[], 2000]);
  });

  describe('of one chart part that several frames of a slide show', () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
    const opts = { async picture() { return null; }, async svgToPng() { return PNG; } };
    /** A deck of one chart with `series` series of `n` points, its frame `frames` times on the slide (as PowerPoint may leave it: no tag of ours). */
    const deckWith = (charts: ChartBox[]): Promise<Uint8Array> => {
      const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
      doc.edit('chart', () => { charts.forEach((chart, i) => doc.addShape({ kind: 'picture', x1: 100 + i, y1: 80, x2: 460 + i, y2: 296, src: 'data:image/png;base64,AA==', chart })); });
      return writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    };
    const deckOf = async (series: number, n: number, frames: number): Promise<Uint8Array> => {
      const f = unzipSync(await deckWith([newChartBox('line')]));
      const slide = 'ppt/slides/slide1.xml', part = 'ppt/charts/chart1.xml', xml = strFromU8(f[part]);
      const col = (i: number) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));
      const ser = Array.from({ length: series }, (_, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:val>${ref(n, points(n), col(i))}</c:val></c:ser>`).join('');
      f[part] = strToU8(xml.slice(0, xml.indexOf('<c:ser>')) + ser + xml.slice(xml.lastIndexOf('</c:ser>') + 8));
      f[slide] = strToU8(strFromU8(f[slide]).replace(/<p:custDataLst>.*?<\/p:custDataLst>/g, '').replace(/<p:graphicFrame>.*?<\/p:graphicFrame>/s, (x) => x.repeat(frames)));
      return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)])));
    };
    const read = (bytes: Uint8Array) => {
      const got = readPptx(bytes);
      return { said: got.warnings.join(' '), boxes: got.slides[0].contents.shapes.flatMap((x) => (x.chart ? [x.chart] : [])) };
    };

    it('is whole in each when there are a few', async () => {
      const { said, boxes } = read(await deckOf(3, 200, 12));
      expect(boxes).toHaveLength(12);
      for (const b of boxes) expect(boxData(b).map((s) => s.ys.length)).toEqual([200, 200, 200]);
      expect(said).not.toMatch(/more data/);
      expect(new Set(boxes.map((b) => b.chart.id)).size).toBe(12);
    });

    it('is kept once for all of them, whole in each, however many there are', async () => {
      const { said, boxes } = read(await deckOf(45, 1000, 60));
      expect(boxes).toHaveLength(60);
      expect(new Set(boxes.map((b) => b.cells)).size).toBe(1);
      for (const b of boxes) expect([boxData(b).length, boxData(b)[44].ys.length, !!keptBookBytes(b)]).toEqual([45, 1000, true]);
      expect(said).not.toMatch(/more data/);
    }, 60_000);

    /** The numbers each frame's chart part has in a saved deck, by frame. */
    const savedPoints = (bytes: Uint8Array): number[] => {
      const f = unzipSync(bytes), rels = strFromU8(f['ppt/slides/_rels/slide1.xml.rels']);
      const at = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([r]) => [/\bId="([^"]+)"/.exec(r)![1], /\bTarget="([^"]+)"/.exec(r)![1]]));
      return [...strFromU8(f['ppt/slides/slide1.xml']).matchAll(/<c:chart\b[^>]*r:id="([^"]+)"/g)]
        .map(([, id]) => (strFromU8(f[`ppt/${at.get(id)!.replace('../', '')}`]).match(/<c:v>/g) ?? []).length);
    };

    it('is saved once for all of them that are not changed, with its workbook, again and again', async () => {
      let boxes = read(await deckOf(45, 1000, 60)).boxes;
      for (let k = 0; k < 2; k++) {
        const saved = await deckWith(boxes);
        expect(savedPoints(saved).map((n) => n >= 45_000)).toEqual(Array(60).fill(true));
        expect(Object.keys(unzipSync(saved)).filter((x) => /^ppt\/charts\/chart\d+\.xml$/.test(x))).toHaveLength(1);
        boxes = read(saved).boxes;
        expect(boxes.map((b) => boxData(b).length)).toEqual(Array(60).fill(45));
        expect(boxes.every((b) => !!keptBookBytes(b))).toBe(true);
      }
    }, 60_000);

    it('is saved once however long its labels are', async () => {
      const f = unzipSync(await deckOf(1, 5, 40)), part = 'ppt/charts/chart1.xml';
      f[part] = strToU8(strFromU8(f[part]).replace('<c:val>', `<c:cat><c:strRef><c:f>Sheet1!$Z$2:$Z$6</c:f><c:strCache><c:ptCount val="5"/><c:pt idx="0"><c:v>${'x'.repeat(200_000)}</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val>`));
      const { boxes } = read(zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)]))));
      const saved = unzipSync(await deckWith(boxes));
      const all = Object.values(saved).reduce((n, b) => n + b.length, 0);
      expect(all).toBeLessThan(3_000_000);
    }, 60_000);

    it('has all its series, however many frames show it', async () => {
      const { boxes } = read(await deckOf(200, 1, 150));
      expect(boxes.map((b) => b.chart.series.length)).toEqual(Array(150).fill(200));
    }, 60_000);

    it('is changed only in the frame that is edited, also after saving', async () => {
      const { boxes } = read(await deckOf(2, 5, 3)), before = JSON.stringify(boxes);
      const typed = { ...boxes[1], cells: boxes[1].cells.map((r, i) => (i ? r : ['99', ...r.slice(1)])) };
      expect(JSON.stringify(boxes)).toBe(before);
      const back = read(await deckWith([boxes[0], typed, boxes[2]]));
      expect(back.boxes.map((b) => boxData(b).map((x) => x.ys[0]))).toEqual([[5, 5], [99, 5], [5, 5]]);
    });
  });
});
