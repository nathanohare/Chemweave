// @vitest-environment jsdom
// Excel, ODS and XLS lows (batch 1443): a combo chart's stacked groups said on opening,
// a dashboard's own charts told from those Excel added by what they chart (not only their names), a block's relative
// ends in a formula moved in Excel by a sort or by cutting it, a block with both its ends taken out, and a chart's data workbook
// too big to keep and a combo chart's stacking said on opening PowerPoint and Word files.
// Every file is built in the test (written by Chemweave, then changed the way Excel or PowerPoint changes it). No chemistry values: spreadsheet formula text and made-up numbers only.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures, type ModelSheet } from '../src/io/xlsx';
import { moveFormula, gridOf, readGridName, restoreSheet, STILL, type Mover } from '../src/io/xlsx-relocate';
import { readChartXml, chartXml } from '../src/io/xlsx-chart';
import { newDashboard } from '../src/sheet/dashboard';
import { type Chart, type ChartKind } from '../src/sheet/chart';
import { keyOf } from '../src/sheet/refs';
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
    // (and not taken for the chart's own stacking, from its first group)
    expect(pct.chart.stacked).toBeUndefined();
    expect(pct.chart.percent).toBeUndefined();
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
  const un = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /** The file with each chart's kept copy (tileCharts) changed; undefined takes the list out. */
  const withTileCharts = (f: Files, fn: (c: Chart[]) => unknown): Files => {
    const item = text(f, 'customXml/item1.xml');
    const body = /<chemIllustrator[^>]*>([\s\S]*)<\/chemIllustrator>/.exec(item)![1];
    expect(un(body)).toContain('"tileCharts"');
    return { ...f, 'customXml/item1.xml': strToU8(item.replace(body, () => esc(JSON.stringify(JSON.parse(un(body), (k, v) => (k === 'tileCharts' ? fn(v) : v)))))) };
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
    const swaps: [string, (c: Chart[]) => unknown][] = [
      ['none', () => undefined],
      ['not charts', () => [{ id: 241, kind: 'column', series: [{ y: 5 }] }, 7]],
      ['no series', ([c]) => [{ ...c, series: [] }]],
      ['a reference that is none', ([c]) => [{ ...c, series: [{ ...c.series[0], x: '=nothing here' }] }]],
      ['a fit of no kind', ([c]) => [{ ...c, series: [{ ...c.series[0], fit: { kind: {} } }] }]],
      ['another kind', ([c]) => [{ ...c, kind: 'pie' }]],
      ['levels that are none', ([c]) => [{ ...c, series: [{ ...c.series[0], xLevels: 'nothing' }] }]],
      ['no axis', ([c]) => [{ ...c, x: null }]],
    ];
    for (const [what, swap] of swaps) {
      const { book: back, warnings } = await reopen(withTileCharts(f, swap));
      expect(back.sheets.map((x) => x.name), what).toEqual(['Data', 'Dash']);
      expect(warnings.join(' '), what).not.toContain('changed in Excel');
    }
  });

  // (every kind of chart, and combo charts of columns or lines alone, which read back as those)
  const kinds: Record<ChartKind, true> = { scatter: true, line: true, column: true, bar: true, area: true, pie: true, combo: true, histogram: true, box: true, bubble: true, radar: true, sankey: true, treemap: true, decomp: true };
  const chartOf = (id: number, kind: ChartKind, as?: 'column' | 'line'): Chart => ({ id, kind, at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
    series: [1, 2].map((c) => ({ name: `=Data!$${'ABC'[c]}$1`, x: `=Data!$${kind === 'scatter' || kind === 'bubble' ? 'B' : 'A'}$2:$A$3`.replace('$B$2:$A$3', '$B$2:$B$3'), y: `=Data!$${'ABC'[c]}$2:$${'ABC'[c]}$3`, ...(kind === 'bubble' ? { size: '=Data!$C$2:$C$3' } : {}), ...(as ? { as, secondary: false } : {}),
      ...(kind === 'scatter' ? { fit: { kind: 'arrhenius' as const }, errors: { kind: 'fixed' as const, value: 1 } } : {}) })) });
  const bookOf = (chart: Chart) => {
    const wb = book(chart.id);
    wb.edit('kind', () => wb.sheets[1].setDashboard({ ...newDashboard(), tiles: [{ id: chart.id - 1, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart }] }));
    return wb;
  };

  it.each([...Object.keys(kinds).map((k) => [k, k, undefined]), ['combo of columns alone', 'combo', 'column'], ['combo of lines alone', 'combo', 'line']] as [string, ChartKind, 'column' | 'line' | undefined][])(
    'stays the dashboard\'s when nothing was changed: %s', async (_name, kind, as) => {
      const f = await saved(bookOf(chartOf(311, kind, as)));
      const { book: back, warnings } = await reopen(f);
      expect(back.sheets.map((x) => x.name)).toEqual(['Data', 'Dash']);
      expect(back.sheets[1].dashboard?.tiles).toHaveLength(1);
      expect(warnings.join(' ')).not.toContain('changed in Excel');
      // (nor when renamed in the Selection Pane)
      const d = drawingOf(f, 'name="Chart 311"');
      f[d] = strToU8(text(f, d).split('name="Chart 311"').join('name="Runs"'));
      expect((await reopen(f)).book.sheets.map((x) => x.name)).toEqual(['Data', 'Dash']);
    });

  it('stays the dashboard\'s when Excel saved a histogram\'s references as its hidden chart names', async () => {
    const f = await saved(bookOf(chartOf(321, 'histogram')));
    const part = Object.keys(f).find((k) => /^xl\/charts\/chartEx\d+\.xml$/.test(k))!;
    const names: string[] = [];
    f[part] = strToU8(text(f, part).replace(/<cx:f>([^<]+)<\/cx:f>/g, (_m, ref: string) => { names.push(`<definedName name="_xlchart.v1.${names.length}" hidden="1">${ref}</definedName>`); return `<cx:f>_xlchart.v1.${names.length - 1}</cx:f>`; }));
    expect(names.length).toBeGreaterThan(1);
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace('<definedNames>', `<definedNames>${names.join('')}`));
    expect(text(f, 'xl/workbook.xml')).toContain('_xlchart.v1.0');
    expect((await reopen(f)).book.sheets.map((x) => x.name)).toEqual(['Data', 'Dash']);
  });

  /** The file with the stand-in's references (its charts' and the grid's name) changed, as Excel changes them. */
  const refsChanged = (f: Files, fn: (ref: string) => string) => {
    for (const k of Object.keys(f)) if (/^xl\/charts\/chart\d+\.xml$/.test(k)) f[k] = strToU8(text(f, k).replace(/<c:f>([^<]+)<\/c:f>/g, (_m, ref: string) => `<c:f>${fn(ref)}</c:f>`));
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace(/(<definedName name="_ChemIllustrator_Grid" localSheetId="1"[^>]*>)([^<]*)/, (_m, open: string, g: string) => open + fn(g)));
  };

  it('stays the dashboard\'s when its sheet is renamed in Excel', async () => {
    const f = await saved(book(331));
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace('<sheet name="Dash"', '<sheet name="My runs"'));
    refsChanged(f, (t) => t.split('Dash!').join("'My runs'!"));
    const { book: back, warnings } = await reopen(f);
    expect(back.sheets.map((x) => x.name)).toEqual(['Data', 'My runs']);
    expect(back.sheets[1].dashboard?.tiles).toHaveLength(1);
    expect(warnings.join(' ')).not.toContain('chart added');
  });

  it('stays the dashboard\'s when rows are put in above its numbers in Excel', async () => {
    const f = await saved(book(341));
    const sheet = 'xl/worksheets/sheet2.xml';
    f[sheet] = strToU8(text(f, sheet).replace(/<row r="(\d+)"/g, (_m, r: string) => `<row r="${Number(r) + 1}"`).replace(/ r="([A-Z]+)(\d+)"/g, (_m, c: string, r: string) => ` r="${c}${Number(r) + 1}"`));
    refsChanged(f, (t) => t.replace(/\$(\d+)/g, (_m, r: string) => `$${Number(r) + 1}`));
    const { book: back, warnings } = await reopen(f);
    expect(back.sheets[1].dashboard?.tiles).toHaveLength(1);
    expect(warnings.join(' ')).not.toContain('chart added');
    // (the cells are on the sheet beside it, as they were moved; the chart isn't)
    expect(back.sheets[2]?.charts ?? []).toHaveLength(0);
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
    expect(moveFormula('=SUM(A8:A10)', 'Calc', { row: 9, col: 1 }, { row: 2, col: 1 }, sort, true, false, 'with')).toBe('=SUM(A1:A3)');
    // (a fixed end stays where it is)
    expect(moveFormula('=SUM($A$1:A10)', 'Calc', { row: 9, col: 1 }, { row: 2, col: 1 }, sort, true, false, 'with')).toBe('=SUM($A$1:A3)');
    // (not sorted: the ends go where the name lists them, as before)
    expect(moveFormula('=SUM(A8:A10)', 'Calc', { row: 9, col: 1 }, { row: 2, col: 1 }, sort, true, true)).toBe('=SUM(A8:A10)');
  });

  it('lists the formula\'s own row with its blocks\' relative ends, so a sort can be told from a cell left in place', () => {
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 11, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW(A8:A10))' }] } as unknown as ModelSheet;
    const g = gridOf(ms, 'Calc')!;
    expect(g.rows).toEqual(expect.arrayContaining([7, 9, 11]));
    // (and in what the room there is, the single cells' pairs go first: 900 blocks don't push out the one single cell below them)
    const many = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [
      ...Array.from({ length: 900 }, (_x, i) => ({ r: 10 + i, c: 1, wrote: i, formula: '=SUMPRODUCT(MW(A1000:A1002))' })),
      { r: 9000, c: 1, wrote: 1, formula: '=MW(A9100)' }] } as unknown as ModelSheet;
    const lots = gridOf(many, 'Calc')!;
    expect(lots.rows).toEqual(expect.arrayContaining([9000, 9099]));
    // (a fixed block lists no row of the formula's own)
    const fixed = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 11, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW($A$8:$A$10))' }] } as unknown as ModelSheet;
    expect(gridOf(fixed, 'Calc')!.rows).not.toContain(11);
  });
});

describe('Excel lows 1443 ▸ a formula over a block found elsewhere on its sheet, from the file\'s cells', () => {
  /**
   * Calc with what is in rows 8 to 10 of column A (structures), one formula in B10 over them, put back once Excel moved
   * each cell where `to` says (0-based rows, by column), with `down` rows put in above them all.
   */
  const restore = (to: (r: number, c: number) => number, opts: { down?: number; structures?: boolean; row?: number } = {}) => {
    const wb = new Workbook(['Calc']);
    const s = wb.sheet, down = opts.down ?? 0, row = opts.row ?? 9;
    const cells = [
      ...(opts.structures === false ? [] : [7, 8, 9].map((r) => ({ r, c: 0, wrote: ['CCO', 'CCC', 'CCN'][r - 7], structure: new Doc().contents }))),
      { r: row, c: 1, wrote: 123.4, formula: '=SUMPRODUCT(MW(A8:A10))' },
    ];
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], filter: null, cells } as unknown as ModelSheet;
    ms.grid = gridOf(ms, 'Calc')!;
    const name = [...ms.grid.cols.map((c) => `Calc!$${'AB'[c]}:$${'AB'[c]}`), ...ms.grid.rows.map((r) => `Calc!$${r + 1 + down}:$${r + 1 + down}`)].join(',');
    const m = readGridName(name, ms.grid);
    expect(m === STILL).toBe(down === 0);
    const raw = new Map(cells.map((x) => [keyOf(to(x.r, x.c) + down, x.c), x.wrote] as const));
    let changed = 0;
    wb.build(() => {
      // (a structure's SMILES is in the format that hides it, as it is saved)
      for (const x of cells) s.setCell(to(x.r, x.c) + down, x.c, { input: String(x.wrote), ...('structure' in x ? { style: { numFmt: ';;;' } } : {}) });
      changed = restoreSheet(s, ms, raw, m, new Map(), Object.is, ';;;').changed;
    });
    return { changed, input: s.cell(to(row, 1) + down, 1)?.input };
  };
  // (rows 8 and 10 change places)
  const swapped = (r: number) => (r === 7 ? 9 : r === 9 ? 7 : r);

  it('takes its block with it after a sort, with a row put in above as well', () => {
    expect(restore(swapped, { down: 1 })).toEqual({ changed: 0, input: '=SUMPRODUCT(MW(A7:A9))' });
    expect(restore(swapped)).toEqual({ changed: 0, input: '=SUMPRODUCT(MW(A6:A8))' });
  });

  it('keeps the rows it reads when it was cut and pasted or dragged to another cell', () => {
    const cut = (r: number, c: number) => (c === 1 ? r + 10 : r);
    expect(restore(cut)).toEqual({ changed: 0, input: '=SUMPRODUCT(MW(A8:A10))' });
    expect(restore(cut, { down: 1 })).toEqual({ changed: 0, input: '=SUMPRODUCT(MW(A9:A11))' });
  });

  it('goes with its block when cells put in above moved both', () => {
    expect(restore((r) => r + 3, { down: 1 })).toEqual({ changed: 0, input: '=SUMPRODUCT(MW(A12:A14))' });
  });

  it('keeps Excel\'s value, and is counted as changed, when nothing says how it got there', () => {
    const got = restore((r) => r + 10, { down: 1, structures: false });
    expect(got).toEqual({ changed: 1, input: '123.4' });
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

describe('Excel lows 1443 ▸ what a chart in a PowerPoint or Word file loses', () => {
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

  // (in PowerPoint or Word: a combo chart's lines set to Stacked Line, or its columns to 100% Stacked Column)
  const stackedIn = (bytes: Uint8Array, own?: RegExp) => {
    const f = unzipSync(bytes);
    let n = 0;
    for (const k of Object.keys(f)) {
      if (own?.test(k)) { delete f[k]; continue; }
      if (/\/charts\/chart[^/]*\.xml$/.test(k)) f[k] = strToU8(strFromU8(f[k]).replace('<c:grouping val="standard"/>', () => { n++; return '<c:grouping val="stacked"/>'; }));
    }
    expect(n).toBeGreaterThan(0);
    return zipSync(f);
  };
  const stacking = 'stacking of columns or lines in combo charts';

  it('says a combo chart\'s stacking is not shown on opening a PowerPoint file', async () => {
    const d = Deck.design(new Doc(), { w: 960, h: 540 });
    const doc = d.docOf(0);
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 100, y1: 80, x2: 460, y2: 296, src: PNG_URL, chart: newChartBox('combo') }));
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return PNG; } });
    expect(readPptx(bytes).warnings.join(' ')).not.toContain(stacking);
    expect(readPptx(stackedIn(bytes)).warnings.join(' ')).toContain(stacking);
  }, 60000);

  it('says a combo chart\'s stacking is not shown on opening a Word file', async () => {
    const dd = newDocument();
    const n = runStyleOf(dd.styles.Normal);
    const N = paraFromStyle(dd.styles.Normal, {});
    const doc: DocText = { ...dd, runs: rt.normalizeRuns([{ ...n, text: 'Before\n' }, objectRun(1, n)]), paras: [N, N], objects: { 1: { kind: 'picture', src: PNG_URL, w: 360, h: 216, chart: newChartBox('combo') } } };
    const bytes = await writeDocx(doc, { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } });
    expect((await readDocx(bytes)).warnings.join(' ')).not.toContain(stacking);
    expect((await readDocx(stackedIn(bytes))).warnings.join(' ')).toContain(stacking);
    expect((await readDocx(stackedIn(bytes, /^customXml\//))).warnings.join(' ')).toContain(stacking);
  }, 60000);
});
