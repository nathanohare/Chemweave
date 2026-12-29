// @vitest-environment jsdom
// Spreadsheet and Excel file faults of coordinators #2656. The numbers are made up and worked by hand, not chemistry.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import type { Contents } from '../src/model';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readChartXml } from '../src/io/xlsx-chart';
import { chartFromRange, type Chart, type SeriesData } from '../src/sheet/chart';
import { advancedRows, applyAdvancedFilter, extractCovers, replaceCell, type FindOptions } from '../src/sheet/data-tools';
import { filterTest } from '../src/sheet/filter-value';
import { clearOutline, group, outlineGroups, setCollapsed } from '../src/sheet/outline';
import { paginate, type SheetSizes } from '../src/sheet/page-setup';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { readSource, writePivot } from '../src/sheet/pivot-sheet';
import type { Query } from '../src/sheet/query';
import { wouldCover, writeResult } from '../src/sheet/query-sheet';
import type { Range } from '../src/sheet/refs';
import { DEFAULT_THEME, WORKBOOK_THEMES } from '../src/sheet/themes';
import { newDataTableId } from '../src/sheet/what-if';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { holdsAnything } from '../src/ui/sheet-format-ui';
import { SheetLook } from '../src/ui/sheet-look-ui';
import { rig, stubBrowser } from './review-batch12-harness';

const pictures = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as XlsxPictures;
const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const drawing = (text: string): Contents => ({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text }] }] });

function book(rows: string[][] = []) {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('set', () => rows.forEach((r, i) => r.forEach((v, c) => { if (v) s.setInput(i, c, v); })));
  return { wb, s };
}
/** The book saved, its files changed as another program would, and opened again. */
async function reopened(wb: Workbook, change: (files: Record<string, Uint8Array>) => void = () => {}) {
  const files = unzipSync(await writeXlsx(wb, pictures));
  change(files);
  return (await readXlsx(zipSync(files))).book;
}
const swap = (files: Record<string, Uint8Array>, part: string, f: (xml: string) => string) => {
  const was = strFromU8(files[part]), now = f(was);
  expect(now).not.toBe(was);
  files[part] = strToU8(now);
};

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('spreadsheet faults (coordinators #2656)', () => {
  it('leaves a copy made while a structure is being drawn alone when the one drawn is deleted', () => {
    const { priv, wb } = rig(), s = wb.sheet;
    let done: (c: unknown) => void = () => {};
    priv.host.editStructure = (_c: unknown, _t: string, cb: (c: unknown) => void) => { done = cb; };
    const text = (r: number, c: number) => s.cell(r, c)?.structure?.contents.captions[0].runs[0].text;
    const start = () => { wb.edit('t', () => { s.clear(R(0, 0, 9, 9), 'all'); s.setCell(1, 0, { input: '', structure: { contents: drawing('N'), smiles: 'N' } } as never); }); priv.drawStructure(1, 0); };
    for (const copy of [() => s.paste({ row: 0, col: 2 }, s.copy(R(1, 0))), () => s.fill(R(1, 0), R(0, 0, 1, 0))]) {
      start();
      wb.edit('Copy', copy);
      wb.edit('Delete', () => s.deleteRows(1));
      done(drawing('O'));
      expect([text(0, 2) ?? text(0, 0), [...s.cells.values()].filter((c) => c.structure).length]).toEqual(['N', 2]);
    }
    // (one cut to another cell is still the one drawn)
    start();
    wb.edit('Cut', () => s.move(R(1, 0), { row: 4, col: 3 }));
    done(drawing('O'));
    expect([text(4, 3), [...s.cells.values()].filter((c) => c.structure).length]).toEqual(['O', 1]);
  });

  it('leaves a copy of a structure alone when the row of the one being drawn is deleted', () => {
    for (const blank of [false, true]) {
      const { priv, wb } = rig(), s = wb.sheet;
      let done: (c: unknown) => void = () => {};
      priv.host.editStructure = (_c: unknown, _t: string, cb: (c: unknown) => void) => { done = cb; };
      wb.edit('t', () => { s.setCell(1, 0, { input: '', structure: { contents: drawing('N'), smiles: 'N' } } as never); s.paste({ row: 0, col: 2 }, s.copy(R(1, 0))); });
      const text = (r: number, c: number) => s.cell(r, c)?.structure?.contents.captions[0].runs[0].text;
      expect(text(0, 2)).toBe('N');
      priv.drawStructure(1, 0);
      wb.edit('Delete', () => s.deleteRows(1));
      done(blank ? { ...drawing(''), captions: [] } : drawing('O'));
      expect(text(0, 2)).toBe('N');
      if (!blank) expect([...s.cells.values()].map((c) => c.structure?.contents.captions[0].runs[0].text)).toContain('O');
    }
  });

  it('says a PivotTable source of whole columns has empty headings before reading its rows', () => {
    const { wb, s } = book([['Code', 'Amount']]);
    wb.edit('far', () => { s.setInput(60, 40, 'x'); wb.names.push({ name: 'All', formula: '=Sheet1!$A:$XFD' }); });
    const read = vi.spyOn(s, 'value');
    const got = readSource(wb, { id: newPivotId(), name: 'P', source: 'All' } as PivotTable, s);
    expect(got).toMatch(/head/i);
    expect(read.mock.calls.length).toBeLessThan(500);
  });

  it('keeps Excel’s value of a SUMIF adding a name’s cells where another cell it reads has a function not known here', async () => {
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
    const file = zipSync(Object.fromEntries(Object.entries({
      '[Content_Types].xml': `<Types xmlns="${PKG}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
      '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="a" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets><definedNames><definedName name="Amounts">Data!$B$1:$B$2</definedName></definedNames></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="r1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>5</v></c><c r="E1"><f>SUMIF(A1:A2,"&gt;0",Amounts)</f><v>12</v></c></row><row r="2"><c r="A2"><f>CUBESETCOUNT(D1)</f><v>1</v></c><c r="B2"><v>7</v></c></row></sheetData></worksheet>`,
    }).map(([k, v]) => [k, strToU8(v)])));
    const again = strFromU8(unzipSync(await writeXlsx((await readXlsx(file)).book, pictures))['xl/worksheets/sheet1.xml']);
    expect(/<c r="E1"[^>]*>.*?<v>([^<]*)<\/v>/.exec(again)?.[1]).toBe('12');
  });

  it('saves a built-in currency format of a file as that one, in the currency of whoever opens it', async () => {
    const { wb, s } = book([['5']]);
    wb.edit('f', () => s.patchStyle(R(0, 0), { numFmt: '0.000' }));
    const back = await reopened(wb, (f) => swap(f, 'xl/styles.xml', (x) => x.replace(/<numFmts.*?<\/numFmts>/s, '').replace(/numFmtId="16\d"/g, 'numFmtId="7"')));
    const styles = strFromU8(unzipSync(await writeXlsx(back, pictures))['xl/styles.xml']);
    expect(styles).toMatch(/<xf [^>]*numFmtId="7"/);
    expect(styles).not.toMatch(/<numFmt /);
  });

  it('gathers a file’s number formats once, not for every value field of a PivotTable', async () => {
    const { wb, s } = book([['Kind', 'n'], ['a', '1'], ['b', '2']]);
    const values = Array.from({ length: 40 }, () => ({ field: 'n', fn: 'sum' as const }));
    wb.edit('p', () => { const pt: PivotTable = { id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$B$3', at: { row: 5, col: 0 }, rows: ['Kind'], cols: [], filters: [], values, hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true }; s.setPivots([pt]); expect(typeof writePivot(s, pt)).toBe('object'); });
    let listed = 0;
    const all = Map.prototype.values;
    const spy = vi.spyOn(Map.prototype, 'values').mockImplementation(function (this: Map<unknown, unknown>) { if (this.get(200) === '0.0000" mark"') listed++; return all.call(this); });
    try {
      await reopened(wb, (files) => {
        const table = Object.keys(files).find((n) => /pivotTable\d+\.xml$/.test(n))!;
        files[table] = strToU8(strFromU8(files[table]).replace(/<dataField ([^>]*?)(?: numFmtId="\d+")?(\/?)>/g, '<dataField $1 numFmtId="44"$2>'));
        const x = strFromU8(files['xl/styles.xml']);
        files['xl/styles.xml'] = strToU8(x.replace(/<numFmts[^>]*>.*?<\/numFmts>/, '').replace(/(<styleSheet[^>]*>)/, '$1<numFmts count="1"><numFmt numFmtId="200" formatCode="0.0000&quot; mark&quot;"/></numFmts>'));
      });
    } finally { spy.mockRestore(); }
    expect(listed).toBeGreaterThan(0);
    expect(listed).toBeLessThan(10);
  });

  it('asks before an Advanced Filter copy covers what was typed over an earlier copy', async () => {
    const { wb, s } = book([['n', '', '', 'n'], ['1', '', '', '>=2'], ['2'], ['3'], ['4']]);
    const f = { list: R(0, 0, 4, 0), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 6 } };
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, f); });
    const back = await reopened(wb, (files) => swap(files, 'xl/worksheets/sheet1.xml', (x) => x.replace(/(<c r="G4"[^>]*>)<v>4<\/v>/, '$1<v>777</v>')));
    const t = back.sheet;
    expect(t.value(3, 6)).toBe(777);
    expect(extractCovers(t, f, 3)).toBe(true);
    back.edit('t', () => t.setInput(1, 3, '>=4'));
    back.edit('Advanced Filter', () => { applyAdvancedFilter(t, f); });
    // (once agreed to, the whole earlier copy goes: what was left of it would read as more records)
    expect([1, 2, 3].map((r) => t.value(r, 6))).toEqual([4, null, null]);
  });

  it('replaces the whole of an earlier Advanced Filter copy, sorted, moved apart or from an older file', () => {
    const f = { list: R(0, 0, 4, 1), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 6 } };
    const after = (change: (s: Sheet) => void) => {
      const { wb, s } = book([['n', 'a', '', 'n'], ['1', '=""', '', '>=2'], ['2', '=""'], ['3', '=""'], ['4', '=""']]);
      wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, f); });
      wb.edit('change', () => { change(s); s.setInput(1, 3, '>=4'); });
      const asks = extractCovers(s, f, 1);
      wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, f); });
      return [asks, ...[0, 1, 2, 3, 4, 5].map((r) => s.value(r, 6))];
    };
    const left = ['n', 4, null, null, null, null];
    expect(after(() => {})).toEqual([false, ...left]);
    // (the same rows in another order are the copy's still; so are they with a column put in)
    expect(after((s) => { s.setInput(1, 6, '4'); s.setInput(3, 6, '2'); })).toEqual([false, ...left]);
    expect(after((s) => s.insertCols(7, 1))).toEqual([false, ...left]);
    // (a file saved before the rows were marked: it asks)
    expect(after((s) => s.setExtracts(s.extracts.map(({ rows: _rows, ...x }) => x)))).toEqual([true, ...left]);
    expect(after((s) => s.setInput(3, 6, '99'))).toEqual([true, ...left]);
  });

  it('asks before an Advanced Filter copy covers a Compound card put on an earlier copy', () => {
    const { wb, s } = book([['x', '', '', 'x', '', ''], ['a'], ['b'], ['c']]);
    const f = { list: R(0, 0, 3, 0), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 5 } };
    wb.edit('t', () => s.setInput(1, 3, '<>q'));
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, f); });
    expect(extractCovers(s, f, 3)).toBe(false);
    wb.edit('Compound', () => s.setCompound(3, 5, { cid: 1, name: 'c', fields: {} }));
    expect([extractCovers(s, f, 3), extractCovers(s, f, 1)]).toEqual([true, true]);
  });

  it('reads a criteria range of whole columns by the cells in use', () => {
    const { s } = book([['n', '', '', 'n'], ['1', '', '', '>=2'], ['2']]);
    const input = s.effectiveInput.bind(s);
    let read = 0;
    s.effectiveInput = (r, c) => { if (++read > 1000) throw new Error('every cell of the criteria is read'); return input(r, c); };
    // (the empty rows of the criteria match every record, as in Excel)
    expect(advancedRows(s, { list: R(0, 0, 2, 0), criteria: R(0, 3, 1_048_575, 40) })).toEqual([1, 2]);
  });

  it('draws stacked lines with trendlines by what lies under each, not by the longest series', () => {
    const N = 5_000, fits = 12;
    const c = { id: 1, kind: 'line', stacked: true, x: {}, y: { log: true }, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, series: Array.from({ length: fits + 1 }, (_, i) => ({ y: 'A1:A2', ...(i ? { fit: { kind: 'linear' } } : {}) })) } as unknown as Chart;
    const of = (n: number, index: number) => ({ name: 's', cats: Array.from({ length: n }, (_, i) => String(i)), xs: Array.from({ length: n }, (_, i) => i + 1), ys: Array.from({ length: n }, () => 1), color: '#4472c4', index }) as unknown as SeriesData;
    // (on a log axis each point listed under a trendline has its logarithm taken)
    const logs = vi.spyOn(Math, 'log10');
    const drawn = (n: number) => { logs.mockClear(); drawChart(new VectorContext(), c, [of(N, 0), ...Array.from({ length: n }, (_, i) => of(2, i + 1))], 480, 290); return logs.mock.calls.length; };
    expect(drawn(fits) - drawn(1)).toBeLessThan(2 * N);
  });

  it('draws trendlines carried far past their stacked lines without listing every category under each', () => {
    const N = 40_000, fits = 6;
    const c = { id: 1, kind: 'line', stacked: true, x: {}, y: { log: true }, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, series: Array.from({ length: fits + 1 }, (_, i) => ({ y: 'A1:A2', ...(i ? { fit: { kind: 'linear', forward: N } } : {}) })) } as unknown as Chart;
    const of = (n: number, index: number) => ({ name: 's', cats: Array.from({ length: n }, (_, i) => String(i)), xs: Array.from({ length: n }, (_, i) => i + 1), ys: Array.from({ length: n }, (_, j) => (j === 12_345 ? 1000 : 1)), color: '#4472c4', index }) as unknown as SeriesData;
    const logs = vi.spyOn(Math, 'log10');
    drawChart(new VectorContext(), c, [of(N, 0), ...Array.from({ length: fits }, (_, i) => of(2, i + 1))], 480, 290);
    expect(logs.mock.calls.length).toBeLessThan(fits * 2 * N);
    // (the peak of the long series is still under them)
    expect(logs.mock.calls.some(([v]) => v > 1000 && v < 1100)).toBe(true);
  });

  it('keeps the secondary axis of a combo chart whose second category axis is reversed', () => {
    const ser = (i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:val><c:numRef><c:f>Sheet1!$${'BC'[i]}$1:$${'BC'[i]}$3</c:f></c:numRef></c:val></c:ser>`;
    const read = (order: string, cross: string) => readChartXml(new DOMParser().parseFromString(`<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/>${ser(0)}<c:axId val="1"/><c:axId val="2"/></c:barChart><c:lineChart>${ser(1)}<c:axId val="3"/><c:axId val="4"/></c:lineChart>`
      + '<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:axPos val="l"/><c:crossAx val="1"/><c:crosses val="autoZero"/></c:valAx>'
      + `<c:catAx><c:axId val="3"/><c:scaling><c:orientation val="${order}"/></c:scaling><c:delete val="1"/><c:axPos val="b"/><c:crossAx val="4"/></c:catAx><c:valAx><c:axId val="4"/><c:axPos val="${cross}"/><c:crossAx val="3"/><c:crosses val="max"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`, 'application/xml'), { row: 0, col: 0, dx: 0, dy: 0 }, 300, 200, 1)!.chart;
    for (const c of [read('minMax', 'r'), read('maxMin', 'l')]) expect([c.series[1].secondary, !!c.y2]).toEqual([undefined, true]);
  });

  it('works out the row heights of many print areas once under Fit To', () => {
    let asked = 0;
    const sizes: SheetSizes = { rowH: () => { asked++; return 20; }, colW: () => 60 };
    const areas = Array.from({ length: 30 }, (_, i) => R(0, i, 9_999, i));
    paginate({ printArea: areas, fit: { wide: 1, tall: 1 } } as never, sizes, R(0, 0, 9_999, 29));
    expect(asked).toBeLessThan(10_000 * 12);
  });

  it('filters a column in several units by each cell’s own', async () => {
    for (const order of [['1 h', '20 min'], ['20 min', '1 h']]) {
      const { priv, wb } = rig(), s = wb.sheet;
      wb.edit('t', () => { ['Time', ...order.map((v) => v.split(' ')[0])].forEach((v, r) => s.setInput(r, 0, v)); order.forEach((v, i) => s.patchStyle(R(i + 1, 0), { numFmt: `0 "${v.split(' ')[1]}"` })); s.setFilter({ range: R(0, 0, 2, 0), conditions: {} }); });
      priv.view.select(R(0, 0));
      priv.filterMenu(0, { x: 0, y: 0 });
      const op = document.querySelector<HTMLSelectElement>('.fm-test select')!;
      const val = document.querySelector<HTMLInputElement>('input[aria-label="Value"]')!;
      op.value = '<';
      val.value = '30 min';
      val.parentElement!.querySelector('button')!.click();
      await vi.waitFor(() => { expect(s.hiddenRows.size).toBe(1); });
      expect(order.filter((_, i) => !s.hiddenRows.has(i + 1))).toEqual(['20 min']);
    }
  });

  it('filters a column whose row labels name several units by each row’s own', () => {
    const { wb, s } = book([['Stock', 'Amount'], ['Acid (M)', '1'], ['Base (mM)', '20']]);
    wb.edit('f', () => { s.setFilter({ range: R(0, 0, 2, 1), conditions: {} }); s.setCondition(1, filterTest(s, { r1: 1, r2: 2 }, 1, '<', '30 mM')); });
    expect([...s.hiddenRows.keys()]).toEqual([1]);
  });

  it('keeps the unit of a value merged into an empty cell of another unit’s column', () => {
    const { wb, s } = book([['', '500 µL']]);
    wb.edit('f', () => s.setColStyle(0, { numFmt: '0.0 "mL"' }));
    wb.edit('Merge', () => s.merge(R(0, 0, 0, 1)));
    expect(s.shownText(0, 0)).toMatch(/500.*µL/);
    // (a value with no format of its own takes the corner's)
    const plain = book([['', '500']]);
    plain.wb.edit('f', () => plain.s.setColStyle(0, { numFmt: '0.0 "mL"' }));
    plain.wb.edit('Merge', () => plain.s.merge(R(0, 0, 0, 1)));
    expect(plain.s.shownText(0, 0)).toBe('500.0 mL');
  });

  it('takes a % out of a conditional percent format without multiplying the value', () => {
    const { wb, s } = book([['0.5']]);
    wb.edit('f', () => s.patchStyle(R(0, 0), { numFmt: '[<=1]0%;0.00' }));
    wb.edit('Replace', () => { replaceCell(s, 0, 0, { find: '%', matchCase: false, whole: false, lookIn: 'formulas', text: '%' } as unknown as FindOptions, ''); });
    expect(s.value(0, 0)).toBeCloseTo(0.5, 12);
  });

  it('counts What-If data table results as cells in use when a table’s Header Row is turned on', () => {
    const { wb, s } = book([['1', '=A1*2'], ['1'], ['2'], ['3']]);
    wb.edit('t', () => s.setDataTables([{ id: newDataTableId(), ref: R(1, 1, 3, 1), colInput: '=$A$1' }]));
    expect(holdsAnything(s, R(3, 1, 3, 2), 0)).toBe(true);
    expect(holdsAnything(s, R(4, 1, 4, 2), 0)).toBe(false);
  });

  it('asks before a query’s refresh takes away a note under its table', () => {
    const { wb, s } = book();
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    const result = { cols: ['Code', 'Amount'], types: ['text', 'number'], rows: [['a', 18], ['b', 46]] } as Parameters<typeof writeResult>[2];
    const { table } = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, result, null, q))!;
    q.loaded = result.cols;
    wb.edit('Type', () => {
      ['Note', 'dry', 'wet'].forEach((v, r) => s.setInput(r, 2, v));
      s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 2, 2), columns: undefined })));
      s.setNote(3, 2, { text: 'below' });
    });
    wb.edit('Delete Rows', () => s.deleteRows(0, 1));
    const own = s.tables.find((t) => t.id === table.id)!;
    expect(s.noteAt(2, 2)?.text).toBe('below');
    const cover = wouldCover as unknown as (s: Sheet, R: Range, own: unknown, t: unknown, q: unknown) => boolean;
    expect(cover(s, R(0, 0, 2, 2), own, result, q)).toBe(true);
    wb.edit('Note', () => s.setNote(2, 2, undefined as never));
    expect(cover(s, R(0, 0, 2, 2), own, result, q)).toBe(false);
  });

  it('keeps rows a filter left out of a folded group hidden after reopening, when the outline is cleared', async () => {
    const { wb, s } = book([['n', 'm'], ['5', '1'], ['4', '2'], ['3', '3'], ['1', '4'], ['6', '5'], ['7', '6']]);
    wb.edit('f', () => { s.setFilter({ range: R(0, 0, 6, 1), conditions: {} }); s.setCondition(0, { kind: 'compare', op: '>=', value: 3 }); });
    expect(s.hiddenRows.get(4)).toBe('filter');
    wb.edit('g', () => { group(s, 'row', 2, 4); });
    wb.edit('h', () => { setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true); });
    const back = await reopened(wb), t = back.sheet;
    expect([t.hiddenRows.get(4), t.hiddenRows.has(2), t.hiddenRows.get(2) === 'filter']).toEqual(['filter', true, false]);
    back.edit('Clear Outline', () => clearOutline(t, 'row'));
    expect([...t.hiddenRows.keys()]).toEqual([4]);
    // (the filter changed in Excel: it leaves out others, by its own condition; taken off there, none)
    const sheet = (files: Record<string, Uint8Array>, change: (x: string) => string) => { const x = strFromU8(files['xl/worksheets/sheet1.xml']), y = change(x); expect(y).not.toBe(x); files['xl/worksheets/sheet1.xml'] = strToU8(y); };
    for (const [change, left] of [[(x: string) => x.replace('operator="greaterThanOrEqual" val="3"', 'operator="lessThan" val="4"'), [2]], [(x: string) => x.replace(/<autoFilter.*?<\/autoFilter>/, ''), []]] as const) {
      const other = await reopened(wb, (files) => sheet(files, change)), o = other.sheet;
      other.edit('Clear Outline', () => clearOutline(o, 'row'));
      expect([...o.hiddenRows.keys()].filter((r) => r >= 2 && r <= 4)).toEqual(left);
    }
  });
});

describe('charts of an Excel file in its theme’s colors (coordinators #2675)', () => {
  const other = WORKBOOK_THEMES.find((t) => t.colors[4] !== DEFAULT_THEME.colors[4] && t.colors[3] !== DEFAULT_THEME.colors[3])!;
  /** A chart whose background is the theme's light 2 and whose series are its accents, as another program saves them. */
  async function opened() {
    const { wb, s } = book([['x', 'y'], ['a', '1'], ['b', '2']]);
    wb.edit('chart', () => s.setCharts([{ ...chartFromRange(s, R(0, 0, 2, 1), 'column'), background: '#eeeeee' }]));
    const back = await reopened(wb, (f) => {
      swap(f, 'xl/charts/chart1.xml', (x) => x.replace(/<a:srgbClr val="eeeeee"\/>/gi, '<a:schemeClr val="bg2"/>'));
      for (const k of Object.keys(f)) if (k.startsWith('customXml/')) delete f[k];
    });
    return back;
  }
  const ground = async (wb: Workbook) => { const x = strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/charts/chart1.xml']); return x.slice(x.lastIndexOf('</c:chart>')); };

  it('keep a background in a color of the theme as that when saved', async () => {
    const back = await opened();
    expect(back.sheet.charts[0].background).toBe(DEFAULT_THEME.colors[3].toLowerCase());
    back.edit('t', () => back.sheet.setCharts(back.sheet.charts.map((c) => ({ ...c, w: c.w + 10 }))));
    expect(await ground(back)).toMatch(/schemeClr val="(bg2|lt2)"/);
    // (and one picked by hand is that color)
    back.edit('t', () => back.sheet.setCharts(back.sheet.charts.map((c) => ({ ...c, background: '#123456' }))));
    expect(await ground(back)).toMatch(/123456/i);
  });

  it('change with the theme picked here, in the same step', async () => {
    const back = await opened(), s = back.sheet, was = s.charts[0];
    const view = { wb: back, sheet: s, sel: { range: R(0, 0), active: { r: 0, c: 0 } }, areas: () => [R(0, 0)], commitEdit() {}, goSheet() {}, select() {}, refresh() {}, focus() {} };
    const look = new SheetLook({ view: view as never, edit: ((label: string, fn: (s: Sheet) => void) => back.edit(label, () => fn(s))) as never, flash: vi.fn() });
    (look as unknown as { setTheme(t: unknown): void }).setTheme(other);
    expect([s.charts[0].background, s.charts[0].themePalette?.[0].toLowerCase()]).toEqual([other.colors[3].toLowerCase(), other.colors[4].toLowerCase()]);
    back.undo();
    expect(s.charts[0]).toEqual(was);
  });
});
