// @vitest-environment jsdom
// Excel, ODS and XLS lows (batch 1443): a combo chart's stacked groups said on opening, stacked lines in a combo chart,
// a dashboard's own charts told from those Excel added by what they chart (not only their names), a block's relative
// ends in a formula a sort moved in Excel, a block with both its ends taken out, and a chart's data workbook too big to
// keep said on opening PowerPoint and Word files. Every file is built in the test (written by Chemweave, then changed
// the way Excel or PowerPoint changes it). No chemistry values: spreadsheet formula text and made-up numbers only.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures, type ModelSheet } from '../src/io/xlsx';
import { moveFormula, gridOf, type Mover } from '../src/io/xlsx-relocate';
import { readChartXml, chartXml } from '../src/io/xlsx-chart';
import { newDashboard } from '../src/sheet/dashboard';
import { type Chart } from '../src/sheet/chart';
import { newChartBox, type ChartBox } from '../src/sheet/chart-box';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { Doc, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const reopen = (f: Files) => readXlsx(zipSync(f));
const parse = (t: string) => new DOMParser().parseFromString(t, 'application/xml');

// ---------------------------------------------------------------- combo charts

describe('Excel lows 1443 ▸ a combo chart with a stacked group from Excel', () => {
  const combo = (): Chart => ({ id: 7, kind: 'combo', at: { row: 0, col: 3, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'right',
    series: [{ y: '=Sheet1!$B$2:$B$4' }, { y: '=Sheet1!$C$2:$C$4', as: 'line', secondary: false }, { y: '=Sheet1!$D$2:$D$4', as: 'line', secondary: false }] });
  const data = [1, 2, 3].map((k) => ({ name: `S${k}`, color: '#000000', cats: ['a', 'b', 'c'], xs: [1, 2, 3], ys: [k, k + 1, k + 2] }));

  it('says the stacking is not shown, rather than drawing it side by side without a word', () => {
    const xml = chartXml(combo(), data as never);
    expect(xml).toContain('<c:lineChart><c:grouping val="standard"/>');
    // (in Excel: the lines set to Stacked Line)
    const got = readChartXml(parse(xml.replace('<c:lineChart><c:grouping val="standard"/>', '<c:lineChart><c:grouping val="stacked"/>')), { row: 0, col: 3, dx: 0, dy: 0 }, 400, 300, 7)!;
    expect(got.chart.kind).toBe('combo');
    expect(got.lost?.join(' ')).toMatch(/stacking of columns or lines in combo charts/);
    // (and 100% stacked columns as well)
    const pct = readChartXml(parse(xml.replace('<c:grouping val="clustered"/>', '<c:grouping val="percentStacked"/>')), { row: 0, col: 3, dx: 0, dy: 0 }, 400, 300, 7)!;
    expect(pct.lost?.join(' ')).toMatch(/stacking of columns or lines in combo charts/);
    // (one written here, unstacked, says nothing)
    expect(readChartXml(parse(xml), { row: 0, col: 3, dx: 0, dy: 0 }, 400, 300, 7)!.lost ?? []).not.toContainEqual(expect.stringMatching(/stacking/));
  });
});

// ---------------------------------------------------------------- dashboards

describe('Excel lows 1443 ▸ a dashboard\'s own chart, told by what it charts', () => {
  const book = (id: number) => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('x', () => [['Catalyst', 'Runs', 'Hours'], ['Pd', '1', '4'], ['Ni', '3', '5']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    const chart = { id, kind: 'column', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ name: '=Data!$B$1', x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3' }] } as Chart;
    wb.edit('d', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: id - 1, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart }] }));
    return wb;
  };
  const drawingOf = (f: Files, name: string) => Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k) && text(f, k).includes(name))!;

  it('stays the dashboard\'s when renamed in Excel\'s Selection Pane (not copied to the sheet beside it)', async () => {
    const f = await saved(book(221));
    const d = drawingOf(f, 'name="Chart 221"');
    f[d] = strToU8(text(f, d).replace('name="Chart 221"', 'name="Runs by catalyst"'));
    const { book: back, warnings } = await reopen(f);
    expect(back.sheets.map((x) => x.name)).toEqual(['Data', 'Dash']);
    expect(back.sheets[1].dashboard?.tiles).toHaveLength(1);
    expect(warnings.join(' ')).not.toContain('chart added');
  });

  it('is not taken from a chart Excel added under its name that charts other cells, which goes to the sheet beside it', async () => {
    const f = await saved(book(231));
    // (in Excel: the stand-in's chart deleted, and one of other cells made and named as it was)
    const d = drawingOf(f, 'name="Chart 231"');
    const rels = text(f, d.replace('drawings/', 'drawings/_rels/') + '.rels');
    const part = 'xl/charts/' + /Target="\.\.\/charts\/([^"]+)"/.exec(rels)![1];
    const xml = text(f, part);
    const ref = /<c:val><c:numRef><c:f>([^<]+)<\/c:f>/.exec(xml)![1];
    const other = ref.replace(/\$([A-Z]+)\$/g, (_m, col: string) => `$${String.fromCharCode(col.charCodeAt(0) + 5)}$`);
    expect(other).not.toBe(ref);
    f[part] = strToU8(xml.split(`<c:f>${ref}</c:f>`).join(`<c:f>${other}</c:f>`));
    const { book: back, warnings } = await reopen(f);
    expect(back.sheets.map((x) => x.name)).toEqual(['Data', 'Dash', 'Dash (Excel)']);
    expect(back.sheets[2].charts).toHaveLength(1);
    expect(back.sheets[1].dashboard?.tiles).toHaveLength(1);
    expect(warnings.join(' ')).toContain('1 chart added');
  });

  it('still keeps its own chart in a file saved before the stand-in\'s charts were kept, by its name', async () => {
    const f = await saved(book(241));
    const item = text(f, 'customXml/item1.xml');
    const body = /<chemIllustrator[^>]*>([\s\S]*)<\/chemIllustrator>/.exec(item)!;
    const un = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    expect(un(body[1])).toContain('"tileCharts"');
    for (const swap of [undefined, 'damaged']) {
      const model = JSON.parse(un(body[1]), (k, v) => (k === 'tileCharts' ? (swap ? [{ id: 241, kind: 'column', series: [{ y: 5 }] }, 7] : undefined) : v));
      const g = { ...f, 'customXml/item1.xml': strToU8(item.replace(body[1], esc(JSON.stringify(model)))) };
      const { book: back } = await reopen(g);
      expect(back.sheets.map((x) => x.name), String(swap)).toEqual(['Data', 'Dash']);
    }
  });

  it('keeps the stand-in\'s charts in the saved model as they were written (reading the stand-in\'s cells)', async () => {
    const f = await saved(book(251));
    const item = text(f, 'customXml/item1.xml');
    const body = /<chemIllustrator[^>]*>([\s\S]*)<\/chemIllustrator>/.exec(item)!;
    const un = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const model = JSON.parse(un(body[1])) as { sheets: ModelSheet[] };
    const dash = model.sheets.find((x) => x.dashboard)!;
    expect(dash.tileCharts).toHaveLength(1);
    expect(dash.tileCharts![0].id).toBe(251);
    expect(dash.tileCharts![0].series[0].y).toMatch(/^=?'?Dash'?!/);
  });
});

// ---------------------------------------------------------------- formulas moved in Excel

describe('Excel lows 1443 ▸ a block with relative ends in a formula a sort moved in Excel', () => {
  // (the grid's name lists every row where it was: a sort moves cells, not rows, so nothing moved by the name)
  const sort: Mover = { row: (r) => r, col: (c) => c, rowGone: () => false, colGone: () => false, rowListed: (r) => r };

  it('goes with the formula\'s own cell, as Excel\'s sort takes relative rows with it', () => {
    // =SUM(A8:A10) in row 10 sorted to row 3: Excel gives =SUM(A1:A3) (the same three rows up to its own)
    expect(moveFormula('=SUM(A8:A10)', 'Calc', { row: 9, col: 1 }, { row: 2, col: 1 }, sort, true, false, true)).toBe('=SUM(A1:A3)');
    // (a fixed end stays where it is)
    expect(moveFormula('=SUM($A$1:A10)', 'Calc', { row: 9, col: 1 }, { row: 2, col: 1 }, sort, true, false, true)).toBe('=SUM($A$1:A3)');
    // (not sorted: the ends go where the name lists them, as before)
    expect(moveFormula('=SUM(A8:A10)', 'Calc', { row: 9, col: 1 }, { row: 2, col: 1 }, sort, true, true)).toBe('=SUM(A8:A10)');
  });

  it('lists the formula\'s own row with its blocks\' relative ends, so a sort can be told from a cell left in place', () => {
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 11, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW(A8:A10))' }] } as unknown as ModelSheet;
    const g = gridOf(ms, 'Calc')!;
    expect(g.rows).toEqual(expect.arrayContaining([7, 9, 11]));
    // (a fixed block lists no row of the formula's own)
    const fixed = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 11, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW($A$8:$A$10))' }] } as unknown as ModelSheet;
    expect(gridOf(fixed, 'Calc')!.rows).not.toContain(11);
  });
});

describe('Excel lows 1443 ▸ a relative block with both its ends taken out in Excel', () => {
  it('shrinks to the rows left between them, as Excel does', () => {
    // =SUM(A3:A10) in B1; Excel took out rows 3 and 10 (0-based 2 and 9): rows 4 to 9 are one up, and the block is A3:A8
    const took: Mover = {
      row: (r) => (r === 2 || r === 9 ? null : r > 2 ? r - 1 : r), col: (c) => c,
      rowGone: (r) => r === 2 || r === 9, colGone: () => false,
      rowListed: (r) => (r === 2 || r === 9 ? null : r > 2 && r < 9 ? r - 1 : r < 2 ? r : undefined),
    };
    expect(moveFormula('=SUM(A3:A10)', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, took)).toBe('=SUM(A3:A8)');
    // (every row of it taken out: #REF!)
    const all: Mover = { ...took, rowGone: (r) => r >= 2 && r <= 9, rowListed: (r) => (r >= 2 && r <= 9 ? null : r) };
    expect(moveFormula('=SUM(A3:A10)', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, all)).toBe('=SUM(#REF!)');
    // (the rows just inside not listed: not known, the formula keeps Excel's value)
    const unlisted: Mover = { ...took, rowListed: (r) => (r === 2 || r === 9 ? null : undefined) };
    expect(moveFormula('=SUM(A3:A10)', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, unlisted)).toBeNull();
  });
});

// ---------------------------------------------------------------- a chart's data workbook too big to keep

describe('Excel lows 1443 ▸ a chart whose data workbook is over 32 MB', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const BIG = 32 * 1024 * 1024 + 1;
  /** The file with each chart's data workbook made over 32 MB (a zip's first bytes, then zeros), and our own copy taken out. */
  const bloated = (bytes: Uint8Array, own: RegExp) => {
    const f = unzipSync(bytes);
    const books = Object.keys(f).filter((k) => /\/embeddings\/[^/]+\.xlsx$/.test(k));
    expect(books.length).toBeGreaterThan(0);
    for (const k of books) { const b = new Uint8Array(BIG); b[0] = 0x50; b[1] = 0x4b; f[k] = b; }
    for (const k of Object.keys(f)) if (own.test(k)) delete f[k];
    return zipSync(f, { level: 1 });
  };
  const words = 'Some charts have a data workbook over 32 MB';

  it('is said on opening a PowerPoint file', async () => {
    const box: ChartBox = newChartBox('column');
    const d = Deck.design(new Doc(), { w: 960, h: 540 });
    const doc = d.docOf(0);
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 100, y1: 80, x2: 460, y2: 296, src: PNG_URL, chart: box }));
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    expect(readPptx(bytes).warnings.join(' ')).not.toContain(words);
    const got = readPptx(bloated(bytes, /^customXml\//));
    expect(got.warnings.join(' ')).toContain(words);
    expect(got.slides[0].contents.shapes.some((s) => s.chart)).toBe(true);
  }, 60000);

  it('is said on opening a Word file', async () => {
    const box: ChartBox = newChartBox('column');
    const dd = newDocument();
    const n = runStyleOf(dd.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
    const N = paraFromStyle(dd.styles.Normal, {});
    const doc: DocText = { ...dd, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'picture', src: PNG_URL, w: 360, h: 216, chart: box } } };
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    const bytes = await writeDocx(doc, deps);
    const plainBack = await readDocx(zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).filter(([k]) => !k.startsWith('customXml/')))));
    expect(plainBack.warnings.join(' ')).not.toContain(words);
    const got = await readDocx(bloated(bytes, /^customXml\//));
    expect(got.warnings.join(' ')).toContain(words);
    expect(Object.values(got.doc.objects).some((o) => o.kind === 'picture' && !!o.chart)).toBe(true);
  }, 60000);
});
