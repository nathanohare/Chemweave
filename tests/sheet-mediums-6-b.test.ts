// @vitest-environment jsdom
//
// Medium-severity spreadsheet bugs found by the Claude reviews of earlier fix batches (coordinators
// #562 and #571): what is changed in Excel must win over this program's saved copy (a data
// table's input cell, a PivotTable's value names, a conditional formatting limit, a chart's title
// and error bars); rules whose formulas use chemistry stay out of Excel's copy and come back; and
// Paste Special and Copy of whole rows or a whole sheet with a far cell visit only cells in use.
// Files are built here.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newCondFormat } from '../src/sheet/conditional';
import { newDataTableId } from '../src/sheet/what-if';
import { newValidation } from '../src/sheet/validation';
import { chartFromRange } from '../src/sheet/chart';
import { pasteSpecial } from '../src/sheet/data-tools';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name); const now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, pictures));
const reopen = (f: Files) => readXlsx(zipSync(f));
const SHEET = 'xl/worksheets/sheet1.xml';

afterEach(() => { vi.restoreAllMocks(); });

/** x in A2:A5, x² in B2:B5, headers in row 1. */
function squares(): Workbook {
  const wb = new Workbook(['Data']);
  const s = wb.sheet;
  wb.edit('x', () => {
    s.setInput(0, 0, 'x'); s.setInput(0, 1, 'y');
    for (let i = 1; i <= 4; i++) { s.setInput(i, 0, String(i)); s.setInput(i, 1, String(i * i)); }
  });
  return wb;
}

describe('what was changed in Excel wins over the saved copy (coordinators #562)', () => {
  it('a data table whose input cell was changed in Excel', async () => {
    const wb = squares();
    const s = wb.sheet;
    wb.edit('t', () => {
      s.setInput(0, 4, '1'); s.setInput(0, 6, '5'); s.setInput(2, 5, '=E1*2');
      for (const r of [3, 4]) s.setInput(r, 4, String(r));
      s.setDataTables([{ id: 77, ref: { r1: 3, c1: 5, r2: 4, c2: 5 }, colInput: '=$E$1' }]);
    });
    const f = await saved(wb);
    // Excel: the column input cell changed from E1 to G1
    edit(f, SHEET, (t) => t.replace('dtr="0" r1="E1"', 'dtr="0" r1="G1"'));
    const { book } = await reopen(f);
    const t = book.sheets[0].dataTables[0];
    expect(t.colInput?.replace(/\$/g, '')).toBe('=G1');
    // (still the table charts point at)
    expect(t.id).toBe(77);
  });

  it('a PivotTable whose value field was renamed in Excel, and one left alone', async () => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    wb.edit('d', () => {
      s.setInput(0, 0, 'Catalyst'); s.setInput(0, 1, 'Yield');
      ['Pd', 'Cu', 'Pd', 'Ni'].forEach((c, i) => { s.setInput(i + 1, 0, c); s.setInput(i + 1, 1, String(50 + i)); });
      s.setPivots([{ id: 51, name: 'PivotTable1', source: '=Runs!$A$1:$B$5', at: { row: 0, col: 4 }, rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [],
        hidden: {}, layout: 'tabular', subtotals: true, grandRows: true, grandCols: true }]);
    });
    const f = await saved(wb);
    const left = await reopen(f);
    expect(left.book.sheets[0].pivots[0]).toMatchObject({ id: 51, layout: 'tabular' });
    const part = Object.keys(f).find((n) => /^xl\/pivotTables\/pivotTable\d+\.xml$/.test(n))!;
    edit(f, part, (t) => t.replace('<dataField name="Sum of Yield"', '<dataField name="Total yield"'));
    const { book } = await reopen(f);
    expect(book.sheets[0].pivots[0].values[0].name).toBe('Total yield');
  });

  it('a conditional formatting limit changed in Excel, and a rule left alone keeping what only our copy says', async () => {
    const wb = squares();
    // a solid data bar from 0 (Excel's file can't say solid: our copy can)
    wb.edit('cf', () => wb.sheet.setCondFormats([newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'bar', color: '#638ec6', gradient: false, min: { type: 'num', value: 0 } })]));
    const f = await saved(wb);
    const left = await reopen(f);
    expect(left.book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'bar', gradient: false });
    // Excel: the bar's minimum changed to 5
    edit(f, SHEET, (t) => t.replace('<cfvo type="num" val="0"/>', '<cfvo type="num" val="5"/>'));
    const { book } = await reopen(f);
    expect(book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'bar', min: { type: 'num', value: 5 } });
  });

  it('a chart\'s title and error bars changed in Excel, and a chart left alone', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'scatter');
      c.title = 'Squares';
      c.series[0].errors = { kind: 'fixed', value: 2 };
      wb.sheet.setCharts([c]);
    });
    const f = await saved(wb);
    const left = (await reopen(f)).book.sheets[0].charts[0];
    expect(left.title).toBe('Squares');
    expect(left.series[0].errors).toEqual({ kind: 'fixed', value: 2 });
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace('<a:t>Squares</a:t>', '<a:t>Squares of x</a:t>').replace('<c:val val="2"/>', '<c:val val="3"/>'));
    const c = (await reopen(f)).book.sheets[0].charts[0];
    expect(c.title).toBe('Squares of x');
    expect(c.series[0].errors).toMatchObject({ kind: 'fixed', value: 3 });
  });
});

describe('rules whose formulas use chemistry (coordinators #562)', () => {
  it('stay out of Excel\'s copy, where Excel would turn every entry away, and come back on opening', async () => {
    const wb = squares();
    wb.edit('r', () => {
      wb.sheet.setCondFormats([
        newCondFormat([{ r1: 1, c1: 0, r2: 4, c2: 0 }], { kind: 'formula', formula: '=MW("CCO")>A2', look: { bold: true } }),
        newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'cells', op: 'gt', value: 5, look: { italic: true } }),
      ]);
      wb.sheet.setValidations([newValidation([{ r1: 1, c1: 2, r2: 4, c2: 2 }], { kind: 'decimal', op: 'lessThan', value1: '=MW("CCO")' })]);
    });
    const f = await saved(wb);
    const sheet = text(f, SHEET);
    expect(sheet).not.toContain('MW(');
    expect(sheet).toContain('<conditionalFormatting sqref="B2:B5">');
    const { book } = await reopen(f);
    const s = book.sheets[0];
    expect(s.condFormats.map((x) => x.rule.kind)).toEqual(['formula', 'cells']);
    expect(s.condFormats[0].rule).toMatchObject({ formula: '=MW("CCO")>A2' });
    expect(s.validations.map((v) => v.value1)).toEqual(['=MW("CCO")']);
  });
});

describe('Paste Special and Copy over huge ranges (coordinators #571)', () => {
  const capped = (s: Workbook['sheet'], fn: 'setCell' | 'cell', cap = 100_000) => {
    const real = s[fn].bind(s) as (...a: unknown[]) => unknown;
    let n = 0;
    vi.spyOn(s, fn).mockImplementation(((...a: unknown[]) => { if (++n > cap) throw new Error(`${fn} called for every empty cell`); return real(...a); }) as never);
  };

  it('Paste Special ▸ Formats of many whole rows visits only the cells in use', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, 'a'); s.setInput(4000, 2, 'b'); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
    const block = s.copy({ r1: 0, c1: 0, r2: 1999, c2: MAX_COLS - 1 });
    capped(s, 'setCell');
    pasteSpecial(s, { row: 3000, col: 0 }, block, { what: 'formats' });
    expect(s.styleAt(3000, 0)?.bold).toBe(true);
    expect(s.cell(4000, 2)?.input).toBe('b');
  });

  it('Copy of the whole sheet with one cell far away reads only the cells in use, and pastes the same', () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 0, 'a'); s.setInput(1, 1, '=A1&"!"'); s.setInput(2999, 2999, 'far'); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
    s.setRangeStyle({ r1: 10, c1: 10, r2: 20, c2: 20 }, { fill: '#ffff00' });
    capped(s, 'cell');
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 });
    vi.restoreAllMocks();
    const t = wb.sheets[1];
    wb.build(() => t.paste({ row: 0, col: 0 }, block));
    expect(t.cell(0, 0)?.input).toBe('a');
    expect(t.styleAt(0, 0)?.bold).toBe(true);
    expect(t.cell(1, 1)?.input).toBe('=A1&"!"');
    expect(t.cell(2999, 2999)?.input).toBe('far');
    expect(t.styleAt(15, 15)?.fill).toBe('#ffff00');
    expect(t.styleAt(15, 25)?.fill).toBeUndefined();
  });
});
