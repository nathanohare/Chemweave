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

  it('a PivotTable\'s value field renamed in Excel, kept as ours until then', async () => {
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

  it('a conditional formatting limit changed in Excel, the rule kept as ours (a solid bar) until then', async () => {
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

  // (batch #809: Excel's own solid fill, in its x14 copy of the rule, was not read)
  it('a data bar changed to Solid Fill in Excel reads as solid (MS-XLSX 2.6.21 x14:dataBar gradient="0")', async () => {
    const wb = squares();
    wb.edit('cf', () => wb.sheet.setCondFormats([newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'bar', color: '#638ec6' })]));
    const f = await saved(wb);
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).not.toMatchObject({ gradient: false });
    // Excel: Data Bars > Solid Fill writes the rule's x14 copy, named by an id in the rule's own extLst
    const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main';
    const id = '{00000000-0000-0000-0000-000000000001}';
    edit(f, SHEET, (t) => t
      .replace(/(<cfRule type="dataBar"[^>]*>[^]*?<\/dataBar>)/, `$1<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="${X14}"><x14:id>${id}</x14:id></ext></extLst>`)
      .replace('</worksheet>', `<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="${X14}"><x14:conditionalFormattings><x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="${id}"><x14:dataBar minLength="0" maxLength="100" gradient="0"><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B5</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst></worksheet>`));
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'bar', gradient: false });
  });

  it('a chart\'s title and error bars changed in Excel, kept as ours until then', async () => {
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

// (batch #809: only the title's words were compared, so its looks, its size and the axes' titles
// changed in Excel went back to ours on opening)
describe('a chart\'s title looks and axis titles changed in Excel', () => {
  const chartBook = () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'scatter');
      c.title = 'Squares';
      c.x = { ...c.x, title: 'Side' };
      c.y = { ...c.y, title: 'Area' };
      wb.sheet.setCharts([c]);
    });
    return wb;
  };
  it('left alone, come back as ours', async () => {
    const c = (await reopen(await saved(chartBook()))).book.sheets[0].charts[0];
    expect(c.title).toBe('Squares');
    expect(c.titleRuns).toBeUndefined();
    expect(c.titleSize).toBeUndefined();
    expect(c.x.title).toBe('Side');
    expect(c.y.title).toBe('Area');
  });
  it('the title made bold and larger, and an axis title retyped, are taken from Excel', async () => {
    const f = await saved(chartBook());
    const chart = 'xl/charts/chart1.xml';
    // (Excel: the title bold at 20 pt, the value axis's title retyped)
    edit(f, chart, (t) => t.replace(/<a:rPr lang="en-US" sz="\d+" b="0"\/><a:t>Squares<\/a:t>/, '<a:rPr lang="en-US" sz="2000" b="1"/><a:t>Squares</a:t>').replace('<a:t>Area</a:t>', '<a:t>Area (cm²)</a:t>'));
    const c = (await reopen(f)).book.sheets[0].charts[0];
    expect(c.title).toBe('Squares');
    expect(c.titleRuns?.[0]).toMatchObject({ text: 'Squares', bold: true });
    // (20 pt is 26.67 of the chart's units, 0.75 pt each)
    expect(c.titleSize).toBeCloseTo(20 / 0.75, 1);
    expect(c.y.title).toBe('Area (cm²)');
    expect(c.x.title).toBe('Side');
  });
  it('an axis title deleted in Excel stays deleted', async () => {
    const f = await saved(chartBook());
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/<c:title><c:tx><c:rich>(?:(?!<\/c:title>)[^])*?<a:t>Side<\/a:t>[^]*?<\/c:title>/, ''));
    const c = (await reopen(f)).book.sheets[0].charts[0];
    expect(c.x.title).toBeUndefined();
    expect(c.y.title).toBe('Area');
  });
  // (histogram and box and whisker axes go to Excel's newer chart part, radar's to the older one:
  // their axis titles are written and read there too, so an edit made in Excel is Excel's)
  for (const kind of ['histogram', 'box', 'radar'] as const) {
    it(`an axis title retyped in Excel is taken from Excel on a ${kind} chart`, async () => {
      const wb = squares();
      wb.edit('c', () => {
        const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, kind);
        c.x = { ...c.x, title: 'Side' };
        c.y = { ...c.y, title: 'Area' };
        wb.sheet.setCharts([c]);
      });
      const f = await saved(wb);
      const part = Object.keys(f).find((k) => /^xl\/charts\/chart(Ex)?\d+\.xml$/.test(k) && text(f, k).includes('<a:t>Area</a:t>'))!;
      expect(part).toBeDefined();
      edit(f, part, (t) => t.replace('<a:t>Area</a:t>', '<a:t>Area (cm²)</a:t>'));
      const c = (await reopen(f)).book.sheets[0].charts[0];
      expect(c.kind).toBe(kind);
      expect(c.y.title).toBe('Area (cm²)');
      expect(c.x.title).toBe('Side');
    });
  }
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

// ---------------------------------------------------------------- from the Claude reviews of the fixes above

describe('the fixes above, as the reviews of them tried them', () => {
  const grid = (f: Files) => /<definedName name="_ChemIllustrator_Grid"[^>]*>([^<]*)</.exec(text(f, 'xl/workbook.xml'))?.[1] ?? '';
  /** Excel: a row put in above the grid's rows (each of its rows one down). */
  const rowPutIn = (g: string) => g.replace(/\$(\d+):\$(\d+)/g, (_x, p: string, q: string) => '$' + (Number(p) + 1) + ':$' + (Number(q) + 1));

  it('a chemistry rule on a sheet with nothing else of ours moves with a row put in above it in Excel, a whole-column one stays whole', async () => {
    const wb = squares();
    wb.edit('r', () => {
      wb.sheet.setCondFormats([newCondFormat([{ r1: 1, c1: 0, r2: 4, c2: 0 }], { kind: 'formula', formula: '=MW("CCO")>A2', look: { bold: true } })]);
      wb.sheet.setValidations([newValidation([{ r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 }], { kind: 'decimal', op: 'lessThan', value1: '=MW("CCO")' })]);
    });
    const f = await saved(wb);
    expect(grid(f)).toContain('$2:$2');
    const was = grid(f);
    edit(f, 'xl/workbook.xml', (t) => t.replace(was, rowPutIn(was)));
    const s = (await reopen(f)).book.sheets[0];
    expect(s.condFormats[0].ranges[0]).toEqual({ r1: 2, c1: 0, r2: 5, c2: 0 });
    expect(s.condFormats[0].rule).toMatchObject({ formula: '=MW("CCO")>A3' });
    expect(s.validations[0].ranges[0]).toEqual({ r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 });
  });

  it('a chemistry rule keeps its place among the rules when Excel changed another, and every rule keeps an id of its own', async () => {
    const wb = squares();
    const chem = newCondFormat([{ r1: 1, c1: 0, r2: 4, c2: 0 }], { kind: 'formula', formula: '=MW("CCO")>A2', look: { bold: true } }, true);
    const plain = newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'cells', op: 'gt', value: 5, look: { italic: true } });
    wb.edit('r', () => {
      // (ids a new session gives first: the rules Excel's copy is read into are given the same)
      wb.sheet.setCondFormats([{ ...chem, id: 1 }, { ...plain, id: 2 }]);
      wb.sheet.setValidations([
        { ...newValidation([{ r1: 1, c1: 2, r2: 4, c2: 2 }], { kind: 'decimal', op: 'lessThan', value1: '=MW("CCO")' }), id: 1 },
        { ...newValidation([{ r1: 1, c1: 3, r2: 4, c2: 3 }], { kind: 'whole', op: 'lessThan', value1: '5' }), id: 2 },
      ]);
    });
    const f = await saved(wb);
    edit(f, SHEET, (t) => t.replace('<formula>5</formula></cfRule>', '<formula>6</formula></cfRule>'));
    vi.resetModules();
    const fresh = await import('../src/io/xlsx');
    const s = (await fresh.readXlsx(zipSync(f))).book.sheets[0];
    expect(s.condFormats.map((x) => x.rule.kind)).toEqual(['formula', 'cells']);
    expect(s.condFormats[1].rule).toMatchObject({ value: 6 });
    expect(new Set(s.condFormats.map((x) => x.id)).size).toBe(2);
    expect(new Set(s.validations.map((x) => x.id)).size).toBe(2);
  });

  it('a rule Excel saved again unchanged, its formula in capitals, keeps what only our copy says', async () => {
    const wb = squares();
    wb.edit('cf', () => wb.sheet.setCondFormats([
      newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'bar', color: '#638ec6', gradient: false }),
      newCondFormat([{ r1: 1, c1: 0, r2: 4, c2: 0 }], { kind: 'formula', formula: '=b2>5', look: { bold: true } }),
    ]));
    const f = await saved(wb);
    // (Excel's copy has the formula in capitals: written so here too, as Excel saves it, while our
    // own copy keeps it as typed)
    expect(text(f, SHEET)).toContain('<formula>B2&gt;5</formula>');
    const s = (await reopen(f)).book.sheets[0];
    expect(s.condFormats[0].rule).toMatchObject({ kind: 'bar', gradient: false });
  });

  it('a PivotTable with only a value field, laid out as a table, is still ours', async () => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    wb.edit('d', () => {
      s.setInput(0, 0, 'Catalyst'); s.setInput(0, 1, 'Yield');
      ['Pd', 'Cu'].forEach((c, i) => { s.setInput(i + 1, 0, c); s.setInput(i + 1, 1, String(50 + i)); });
      s.setPivots([{ id: 52, name: 'PivotTable1', source: '=Runs!$A$1:$B$3', at: { row: 0, col: 4 }, rows: [], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [],
        hidden: {}, layout: 'tabular', subtotals: false, grandRows: true, grandCols: true }]);
    });
    const p = (await reopen(await saved(wb))).book.sheets[0].pivots[0];
    expect(p).toMatchObject({ id: 52, layout: 'tabular', subtotals: false });
  });

  it('a title typed in Excel over the automatic one is taken; a pie chart\'s error bars, which Excel is not given, are kept', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const line = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'scatter');
      line.autoTitle = 'title';
      const pie = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'pie');
      pie.series[0].errors = { kind: 'percent' };
      wb.sheet.setCharts([line, pie]);
    });
    const f = await saved(wb);
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace('<c:title><c:overlay val="0"/></c:title>', '<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Squares</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>'));
    const [line, pie] = (await reopen(f)).book.sheets[0].charts;
    expect(line.title).toBe('Squares');
    expect(line.autoTitle).toBeUndefined();
    expect(pie.series[0].errors).toEqual({ kind: 'percent' });
  });

  it('Paste Special ▸ Add gives the same over a large block as over a small one', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => s.setInput(0, 0, '5'));
    const small = s.copy({ r1: 0, c1: 0, r2: 1, c2: 0 });
    wb.build(() => pasteSpecial(s, { row: 10, col: 0 }, small, { what: 'all', op: 'add' }));
    const big = s.copy({ r1: 0, c1: 0, r2: 50_000, c2: 0 });
    wb.build(() => pasteSpecial(s, { row: 0, col: 2 }, big, { what: 'all', op: 'add' }));
    expect(s.cell(11, 0)?.input ?? null).toBe(s.cell(1, 2)?.input ?? null);
  });

  it('Copy of the whole sheet with a far cell keeps a note on an empty cell, and a cell cleared of a block\'s formatting stays plain', () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 0, 'a'); s.setInput(2999, 2999, 'far'); s.setNote(5, 5, { text: 'check' } as never); });
    s.setRangeStyle({ r1: 10, c1: 10, r2: 20, c2: 20 }, { fill: '#ffff00' });
    wb.build(() => s.setCell(13, 13, { style: {} }));
    expect(s.styleAt(13, 13)?.fill).toBeUndefined();
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 });
    const t = wb.sheets[1];
    wb.build(() => t.paste({ row: 0, col: 0 }, block));
    expect(t.noteAt(5, 5)).toBeTruthy();
    expect(t.styleAt(13, 13)?.fill).toBeUndefined();
    expect(t.styleAt(12, 12)?.fill).toBe('#ffff00');
  });
});
