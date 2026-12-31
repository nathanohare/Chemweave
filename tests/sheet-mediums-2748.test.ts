// @vitest-environment jsdom
//
// Spreadsheet findings of coordinators #2748 and #2747: keys, sorting, formulas saved for Excel, functions over whole columns, charts,
// queries, and files made to hold the window up. The workbooks are made here, and the values are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const followed = vi.hoisted(() => [] as string[]);
vi.mock('../src/ui/links-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/links-ui')>()), followLink: async (url: string) => { followed.push(url); } }));

import { fileFormula, needsDynamic } from '../src/sheet/array-formulas';
import { newChartBox, sameBoxData } from '../src/sheet/chart-box';
import type { SeriesData } from '../src/sheet/chart';
import { formulaParts } from '../src/sheet/formula-parts';
import { levelRows, levelTree } from '../src/sheet/levels';
import { MAX_COLS, MAX_ROWS, type Range } from '../src/sheet/refs';
import { SheetChem } from '../src/sheet/sheet-chem';
import { newTable } from '../src/sheet/table-styles';
import { newGuid } from '../src/sheet/views';
import { makeStructure, Workbook, type Sheet } from '../src/sheet/workbook';
import { pivotParts } from '../src/io/xlsx-pivot';
import { restoreSheet } from '../src/io/xlsx-relocate';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Doc } from '../src/model';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { sheetsRead } from '../src/ui/sheet-query-ui';
import { rig, stubBrowser } from './review-batch12-harness';

const pictures: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };
const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const fill = (s: Sheet, rows: string[][]) => rows.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); }));

beforeEach(() => { stubBrowser(); followed.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('in the grid', () => {
  it('Page Up on the first row and Page Down on the last stay there in a hidden column', () => {
    const { wb, priv } = rig();
    const s = wb.sheet, view = priv.view;
    wb.edit('hide', () => s.setColHidden(0, true));
    // (a way out of a loop with no end: asked about the column more often than there are columns)
    let asked = 0;
    const has = s.hiddenCols.has.bind(s.hiddenCols);
    s.hiddenCols.has = (c: number) => { if (++asked > 100_000) throw new Error('no end'); return has(c); };
    for (const [row, dir] of [[0, -1], [MAX_ROWS - 1, 1]]) {
      view.selectCell(row, 0);
      view.pageMove(dir, false);
      expect(view.sel.active).toEqual({ r: row, c: 0 });
    }
  });

  it('a sort that would move a value under a merged cell is refused, and says so', async () => {
    const { wb, priv, flashes } = rig();
    const s = wb.sheet;
    wb.edit('fill', () => { fill(s, [['Run', 'Yield', 'Note'], ['3', '30', 'c'], ['1', '10', ''], ['2', '20', 'b']]); s.setMerges([R(2, 1, 2, 2)]); });
    priv.view.selectCell(1, 0);
    await priv.sort(false);
    expect([1, 2, 3].map((r) => s.value(r, 0))).toEqual([3, 1, 2]);
    expect(flashes.at(-1)).toContain('merged');
    // (cells merged the same way in every row go along)
    wb.edit('merge', () => { s.setMerges([1, 2, 3].map((r) => R(r, 1, r, 2))); });
    wb.edit('sort', () => s.sort(R(1, 0, 3, 2), [{ col: 0 }]));
    expect([1, 2, 3].map((r) => [s.value(r, 0), s.value(r, 1)])).toEqual([[1, 10], [2, 20], [3, 30]]);
  });

  it('Convert to Range on whole columns gives a look only to the first rows and the cells in use', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet, last = 500_000;
    wb.edit('table', () => { fill(s, [['Run', 'Yield'], ['1', '10']]); s.setInput(last, 0, '2'); s.setTables([newTable(R(0, 0, MAX_ROWS - 1, 1), [], 'TableStyleMedium2')]); });
    const look = s.shownStyleAt(last, 0)?.fill, styled = vi.spyOn(s, 'patchStyle');
    const flash = vi.fn();
    // (stopped where the old way would go on for millions of cells)
    styled.mockImplementation(function (this: Sheet, r, patch) { if (styled.mock.calls.length > 150_000) throw new Error('too many'); this.setCell(r.r1, r.c1, { ...this.cell(r.r1, r.c1), style: { ...this.cell(r.r1, r.c1)?.style, ...patch } as never }); });
    new SheetFormatting({ edit: (l: string, fn: (x: Sheet) => void) => wb.edit(l, () => fn(s)), flash } as never).convertToRange(s.tables[0]);
    expect(s.tables).toEqual([]);
    expect(s.styleAt(last, 0)?.fill).toBe(look);
    expect(s.styleAt(1, 1)?.borders).toBeDefined();
    expect(flash).toHaveBeenCalled();
  }, 60_000);

  it('Open on PubChem opens the page of the card\'s compound, whatever address the file has', () => {
    const cards = new SheetCompounds({ flash: () => {} } as never);
    // (CID 2244: aspirin, https://pubchem.ncbi.nlm.nih.gov/compound/2244)
    document.body.append(...cards.card({ cid: 2244, name: 'Aspirin', fields: { 'PubChem page': 'https://example.com/other' } } as never, 0, 0));
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open on PubChem')!.click();
    expect(followed).toEqual(['https://pubchem.ncbi.nlm.nih.gov/compound/2244']);
  });
});

describe('a formula saved for Excel', () => {
  it('has a comma between its arguments where a semicolon was typed, and keeps those of an array and a text', async () => {
    expect(fileFormula('=SUM(A1;B1;{1,2;3,4})', false)).toBe('SUM(A1,B1,{1,2;3,4})');
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { wb.sheet.setInput(0, 0, '=IF(TRUE;"a;b";2)'); });
    const xml = strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/worksheets/sheet1.xml']);
    expect(xml).toMatch(/<f[^>]*>IF\(TRUE,(?:"|&quot;)a;b(?:"|&quot;),2\)<\/f>/);
  });

  it('is a dynamic array formula where @ stands before a calculation with blocks', () => {
    expect(needsDynamic('=@SUM(A1:A5*B1:B5)')).toBe(true);
    expect(needsDynamic('=@(A1:A5*B1:B5)')).toBe(true);
    // (one cell of a block, and a plain sum, as before)
    expect(needsDynamic('=@A1:A5')).toBe(false);
    expect(needsDynamic('=SUM(@A1:A5*2)')).toBe(false);
    expect(needsDynamic('=@SUM(A1:A5)')).toBe(false);
  });
});

describe('FILTER and SORTBY', () => {
  it('take whole columns of two sheets in use to different rows', () => {
    const wb = new Workbook(['Data', 'Keys', 'Out']);
    const [data, keys, out] = wb.sheets;
    wb.build(() => {
      fill(data, [['a'], ['b'], ['c'], ['d'], ['e']]);
      fill(keys, [['0'], ['2'], ['1']]);
      out.setInput(0, 0, '=FILTER(Data!A:A,Keys!A:A>0)');
      out.setInput(0, 2, '=SORTBY(Data!A:A,Keys!A:A)');
      out.setInput(0, 4, '=FILTER(Keys!A:A,Data!A:A="e")');
    });
    wb.recalc();
    expect([0, 1].map((r) => out.value(r, 0))).toEqual(['b', 'c']);
    expect([0, 1, 2, 3, 4].map((r) => out.value(r, 2))).toEqual(['a', 'c', 'b', 'd', 'e']);
    expect(out.value(0, 4)).toBe(0);
  });
  it('refuse two whole blocks with more cells between them than an array holds', () => {
    const wb = new Workbook(['Data', 'Keys', 'Out']), [data, keys, out] = wb.sheets;
    wb.build(() => { data.setInput(0, 200, 'x'); keys.setInput(49_999, 0, '1'); out.setInput(0, 0, '=ROWS(FILTER(Data!A:GS,Keys!A:A>0))'); });
    wb.recalc();
    expect(out.value(0, 0)).toMatchObject({ code: '#VALUE!' });
  });
});

describe('charts', () => {
  it('a series name typed in Word or PowerPoint is not taken for the one saved here', () => {
    const b = newChartBox('column');
    const named = (name: string) => ({ ...b, chart: { ...b.chart, series: b.chart.series.map((s, i) => (i ? s : { ...s, name, nameText: true })) } });
    expect(sameBoxData(named('Yield'), named('Yield'))).toBe(true);
    expect(sameBoxData(named('Yield'), named('Isolated yield'))).toBe(false);
  });

  it('a row with no category at the first level is not in a tree\'s total', () => {
    const level = (cats: string[], ys: number[]) => ({ cats, ys }) as unknown as SeriesData;
    const tree = levelTree(levelRows([level(['Alpha', ''], [10, 90]), level(['x', 'y'], [])]));
    expect(tree.total).toBe(10);
    expect(tree.kids.map((k) => k.label)).toEqual(['Alpha']);
  });
});

describe('From Workbook', () => {
  it('reads the sheets a 3-D reference goes over', () => {
    const wb = new Workbook(['Summary', 'Jan', 'Feb', 'Mar', 'Other']);
    wb.build(() => wb.sheets[0].setInput(0, 0, '=SUM(Jan:Mar!B1)'));
    expect(sheetsRead(wb, 'sheet:Summary')?.map((s) => s.name)).toEqual(['Summary', 'Jan', 'Feb', 'Mar']);
  });
});

describe('a damaged structure', () => {
  const broken = { atoms: [{ id: 1 }], bonds: [{ id: 1, a: 7, b: 9 }], captions: null, arrows: null, shapes: null };
  it('leaves the others in the sheet worked out', async () => {
    const chem = new SheetChem({ ready: true, props: async (m: string[]) => m.map(() => ({ mw: 1 })), substructure: async (_q: string, m: string[]) => ({ results: m.map(() => true) }) } as never,
      ((c: unknown) => { if (c === broken) throw new TypeError('no captions'); return { molblock: 'm' }; }) as never);
    const good = makeStructure(new Doc().contents());
    chem.substructure(good, broken as never);
    chem.structure(good);
    const done = await Promise.race([chem.settled().then(() => 'done'), new Promise((r) => { setTimeout(() => r('stuck'), 2000); })]);
    expect(done).toBe('done');
    expect(chem.structure(good)).toMatchObject({ mw: 1 });
    expect(chem.substructureError(broken as never)).toBeTruthy();
  });

  it('in a saved filter is said, and the filter can be cleared', async () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    const query = new Doc().contents();
    wb.build(() => {
      fill(s, [['Name'], ['a'], ['b']]);
      s.restoreFilter({ range: R(0, 0, 2, 0), conditions: { 0: { kind: 'substructure', query } } } as never);
      s.setRowHidden(1, true, 'filter');
      wb.setCustomViews([{ name: 'V', guid: newGuid(), activeSheet: 'Sheet1', printSettings: false, hiddenAndFilters: true, sheets: [{ sheet: 'Sheet1', hiddenRows: [], hiddenCols: [], filter: { range: R(0, 0, 2, 0), conditions: { 0: { kind: 'substructure', query } } } }] } as never]);
    });
    const files = unzipSync(await writeXlsx(wb, pictures)), part = 'customXml/item1.xml';
    const text = strFromU8(files[part]), at = '"query":' + JSON.stringify(query).replace(/"/g, '"');
    const was = text.includes(at) ? at : at.replace(/"/g, '&quot;');
    expect(text).toContain(was);
    const bad = '"query":' + JSON.stringify({ atoms: [{ id: 1 }], bonds: [{}] });
    const back = await readXlsx(zipSync({ ...files, [part]: strToU8(text.split(was).join(was === at ? bad : bad.replace(/"/g, '&quot;'))) }));
    expect(back.book.customViews.map((v) => v.name)).toEqual(['V']);
    expect(back.book.customViews[0].sheets[0].filter?.conditions[0]).toMatchObject({ kind: 'substructure', query: { atoms: [], bonds: [] } });
    expect(back.warnings.join(' ')).toContain('The structure of 2 saved filters is damaged');
    const sheet = back.book.sheet;
    expect([...sheet.hiddenRows.keys()]).toEqual([1]);
    back.book.edit('clear', () => sheet.setFilter({ ...sheet.filter!, conditions: {} }));
    expect(sheet.hiddenRows.size).toBe(0);
  });
});

describe('a file made to hold the window up', () => {
  it('with a long run of apostrophes in a formula is read at once, its parts as before', () => {
    const n = 200_000, from = performance.now();
    expect(formulaParts("A1+'".padEnd(n, "'")).join('')).toHaveLength(n);
    expect(performance.now() - from).toBeLessThan(2000);
    expect(formulaParts("'It''s'!A1+'x")).toEqual(['', "'It''s'", "!A1+'x"]);
    expect(formulaParts("''''!A1")).toEqual(['', "''''", '!A1']);
    expect(formulaParts("'a'+''b'!A1")).toEqual(["'a", "'+''b'", '!A1']);
  }, 120_000);

  it('with array formulas said to fill the sheet does not go through all of its rows for each', () => {
    const N = 20, wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.build(() => { for (let r = 0; r < N; r++) s.setInput(r, 0, String(r)); });
    const cells = Array.from({ length: N }, (_, r) => ({ r, c: 0, formula: '=ROW(A1)', wrote: r, array: [MAX_ROWS - r, 1] }));
    const ms = { name: 'Sheet1', cells, defs: [], chemCols: [], filter: null } as never;
    let asked = 0;
    const m = { row: (r: number) => { if (++asked > 6_000_000) throw new Error('too many rows'); return r < N ? r : null; }, col: (c: number) => c, rowListed: (r: number) => r };
    wb.build(() => { restoreSheet(s, ms, new Map(cells.map((x) => [x.r * MAX_COLS, x.wrote])), m, new Map(), (a, b) => a === b, ''); });
    // (one no longer on the sheet but for its first row fills that)
    expect(s.cell(N - 1, 0)?.array).toEqual({ rows: 1, cols: 1 });
  });

  it('with a PivotTable over whole rows and columns is not read whole to be saved', () => {
    const wb = new Workbook(['Data', 'Report']), [data, report] = wb.sheets;
    wb.build(() => { fill(data, [['Run', 'Yield'], ['1', '10']]); data.setInput(2000, 0, '2'); });
    let read = 0;
    vi.spyOn(data, 'value').mockImplementation(() => { if (++read > 1_000_000) throw new Error('read whole'); return 1; });
    const pt = { id: 1, name: 'P', source: `=Data!$A$1:$XFD$${MAX_ROWS}`, at: { row: 0, col: 0 }, rows: ['Run'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true };
    expect(pivotParts(wb, report, pt as never, 1, () => 0)).toBeNull();
  });
});
