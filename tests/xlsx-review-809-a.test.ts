// @vitest-environment jsdom
//
// Fixes from the review of batch #809's spreadsheet changes: what a file saved here says comes back
// as it was, and what was changed in Excel is taken. Files are built here; placeholder data.

import { describe, it, expect, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Sheet, Workbook } from '../src/sheet/workbook';
import { chartFromRange } from '../src/sheet/chart';
import { makeStructure } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newCondFormat } from '../src/sheet/conditional';
import type { Query } from '../src/sheet/query';
import { readSdf, decodeCsvText } from '../src/io/sheet-files';
import { makeSparklines, type SparklineGroup } from '../src/sheet/sparklines';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name); const now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, pictures));
const reopen = (f: Files) => readXlsx(zipSync(f));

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

describe('a histogram\'s title size', () => {
  it('keeps the size given here when the file is opened again', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 1, r2: 4, c2: 1 }, 'histogram');
      c.title = 'Spread';
      c.titleSize = 30;
      wb.sheet.setCharts([c]);
    });
    const c = (await reopen(await saved(wb))).book.sheets[0].charts[0];
    expect(c.kind).toBe('histogram');
    expect(c.titleSize).toBe(30);
  });
  it('on a chart with its own text size, gets no size of its own on opening', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 1, r2: 4, c2: 1 }, 'box');
      c.title = 'Spread';
      c.fontSize = 16;
      wb.sheet.setCharts([c]);
    });
    const c = (await reopen(await saved(wb))).book.sheets[0].charts[0];
    expect(c.fontSize).toBe(16);
    expect(c.titleSize).toBeUndefined();
  });
});

describe('a chart title set lower in Excel', () => {
  it('is taken from Excel', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'scatter');
      c.title = 'kobs';
      wb.sheet.setCharts([c]);
    });
    const f = await saved(wb);
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/(<a:r><a:rPr lang="en-US" sz="\d+" b="0")\/><a:t>kobs<\/a:t><\/a:r>/, '$1/><a:t>k</a:t></a:r>$1 baseline="-25000"/><a:t>obs</a:t></a:r>'));
    const c = (await reopen(f)).book.sheets[0].charts[0];
    expect(c.title).toBe('k_{obs}');
  });
});

// ethanol, a textbook structure
const ETHANOL = ['', '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.5980    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');

describe('a substructure filter given to Excel as a mark', () => {
  /** Structures in A, x or y in B, filtered on both columns; in a table when asked. */
  const book = (table: boolean) => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const mol = readSdf(`${ETHANOL}\n$$$$\n`, 'x').book.sheet.cell(1, 0)!.structure!.contents;
    wb.build(() => {
      s.setInput(0, 0, 'Structure'); s.setInput(0, 1, 'Group');
      for (const r of [1, 2, 3]) { s.setCell(r, 0, { structure: makeStructure(mol) }); s.setInput(r, 1, r === 2 ? 'y' : 'x'); }
      if (table) s.setTables([newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, [])]);
    });
    wb.edit('filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 0: { kind: 'substructure', query: mol }, 1: { kind: 'values', allowed: ['x'] } } }));
    return wb;
  };
  const toY = (t: string) => t.replace('<filter val="x"/>', '<filter val="y"/>');
  it('keeps the substructure test when another column\'s filter was changed in Excel', async () => {
    const f = await saved(book(false));
    edit(f, 'xl/worksheets/sheet1.xml', toY);
    const back = (await reopen(f)).book.sheet;
    expect(back.filter?.conditions[0]?.kind).toBe('substructure');
    expect(back.filter?.conditions[1]).toEqual({ kind: 'values', allowed: ['y'] });
  });
  it('keeps it on a table\'s filter too', async () => {
    const f = await saved(book(true));
    const part = Object.keys(f).find((n) => /^xl\/tables\/table\d+\.xml$/.test(n))!;
    edit(f, part, toY);
    const back = (await reopen(f)).book.sheet;
    expect(back.filter?.conditions[0]?.kind).toBe('substructure');
    expect(back.filter?.conditions[1]).toEqual({ kind: 'values', allowed: ['y'] });
  });
  it('is no filter of Excel\'s own when this program\'s copy is gone', async () => {
    const f = await saved(book(false));
    delete f['customXml/item1.xml'];
    const back = (await reopen(f)).book.sheet;
    expect(back.filter?.conditions[0]).toBeUndefined();
    expect(back.filter?.conditions[1]).toEqual({ kind: 'values', allowed: ['x'] });
  });
  it('comes back whole when nothing was changed in Excel', async () => {
    const back = (await reopen(await saved(book(true)))).book.sheet;
    expect(back.filter?.conditions[0]?.kind).toBe('substructure');
  });
});

describe('a data bar with Solid Fill', () => {
  const book = (sparks: boolean) => {
    const wb = squares();
    wb.edit('cf', () => {
      wb.sheet.setCondFormats([newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'bar', color: '#638ec6', gradient: false, min: { type: 'num', value: 2 } })]);
      if (sparks) wb.sheet.setSparklines([makeSparklines('line', { r1: 1, c1: 0, r2: 1, c2: 1 }, { r1: 1, c1: 2, r2: 1, c2: 2 }) as SparklineGroup]);
    });
    return wb;
  };
  it('is given to Excel as Excel saves one ([MS-XLSX] x14:dataBar gradient="0"), and Excel\'s copy reads back solid', async () => {
    const f = await saved(book(false));
    const ws = text(f, 'xl/worksheets/sheet1.xml');
    const id = /<x14:id>([^<]+)<\/x14:id>/.exec(ws)?.[1];
    expect(id).toBeTruthy();
    expect(ws).toContain(`<x14:cfRule type="dataBar" id="${id}"><x14:dataBar minLength="0" maxLength="100" gradient="0"><x14:cfvo type="num"><xm:f>2</xm:f></x14:cfvo><x14:cfvo type="autoMax"/>`);
    expect(ws).toContain('<xm:sqref>B2:B5</xm:sqref>');
    // (as Excel's file says it: this program's own copy gone)
    delete f['customXml/item1.xml'];
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'bar', gradient: false });
  });
  it('comes back from this program\'s copy, and a gradient bar stays one', async () => {
    expect((await reopen(await saved(book(false)))).book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'bar', gradient: false, min: { type: 'num', value: 2 } });
    const wb = squares();
    wb.edit('cf', () => wb.sheet.setCondFormats([newCondFormat([{ r1: 1, c1: 1, r2: 4, c2: 1 }], { kind: 'bar', color: '#638ec6' })]));
    const f = await saved(wb);
    expect(text(f, 'xl/worksheets/sheet1.xml')).not.toContain('gradient="0"');
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).not.toMatchObject({ gradient: false });
  });
  it('goes in the sheet\'s extLst before its sparklines, as Excel writes them', async () => {
    const ws = text(await saved(book(true)), 'xl/worksheets/sheet1.xml');
    expect(ws.match(/<extLst>/g)?.length).toBe(2);
    expect(ws.indexOf('x14:conditionalFormattings')).toBeLessThan(ws.indexOf('x14:sparklineGroups'));
    expect(ws.indexOf('x14:conditionalFormattings')).toBeGreaterThan(ws.indexOf('</conditionalFormatting>'));
  });
  it('reads gradient="false" as solid as well as gradient="0"', async () => {
    const f = await saved(book(false));
    delete f['customXml/item1.xml'];
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace('gradient="0"', 'gradient="false"'));
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ gradient: false });
  });
});

describe('a chemistry formula\'s spilled block in this program\'s copy of the workbook', () => {
  /** The file with this program's own copy of the workbook changed by `fn`. */
  const withModel = (f: Files, fn: (m: { sheets: { cells: { spill?: unknown }[] }[] }) => void) => edit(f, 'customXml/item1.xml', (t) => {
    const m = /^([^]*?<chemIllustrator[^>]*>)([^]*)(<\/chemIllustrator>[^]*)$/.exec(t)!;
    const unxml = (x: string) => x.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const model = JSON.parse(unxml(m[2]));
    fn(model);
    return m[1] + JSON.stringify(model).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + m[3];
  });
  it('reaching to the sheet\'s last cell (a damaged file) opens without going through every place', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { wb.sheet.setInput(0, 0, '=IF(TRUE,SEQUENCE(3),SIGMA("NO2"))'); wb.sheet.setInput(5, 3, 'kept'); });
    wb.recalc();
    const f = await saved(wb);
    withModel(f, (m) => { for (const c of m.sheets[0].cells) if (c.spill) c.spill = [1048575, 16383]; });
    // (going through every place of the block, as the code before the fix did, takes hours: stop it after
    // five million looks, so the test fails at once there)
    let looks = 0;
    const cell = Sheet.prototype.cell;
    const spy = vi.spyOn(Sheet.prototype, 'cell').mockImplementation(function (this: Sheet, r: number, c: number) {
      if (++looks > 5_000_000) throw new Error('went through every place of the block');
      return cell.call(this, r, c);
    });
    const t0 = Date.now();
    const back = await reopen(f).then((x) => x.book.sheet).finally(() => spy.mockRestore());
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(back.cell(0, 0)?.input).toBe('=IF(TRUE,SEQUENCE(3),SIGMA("NO2"))');
    expect(back.cell(5, 3)?.input).toBe('kept');
  }, 20000);
});

describe('a query\'s File Origin', () => {
  it('keeps a query\'s File Origin when the workbook is saved and opened again, and reads its file with it', async () => {
    const wb = new Workbook(['Data']);
    const q: Query = { id: 1, name: 'Water', source: { kind: 'text', file: 'water.csv', delimiter: ',', encoding: 'windows-1251' }, steps: [], table: null };
    wb.edit('query', () => wb.setQueries([q]));
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    const src = book.queries[0].source;
    expect(src).toMatchObject({ kind: 'text', encoding: 'windows-1251' });
    // "В,18" in windows-1251 (C2 is В: the WHATWG Encoding Standard's index-windows-1251), one
    // letter, too few to take for Cyrillic unasked (C2 is Â in windows-1252)
    const bytes = new Uint8Array([0xc2, 0x2c, 0x31, 0x38]);
    expect(decodeCsvText(bytes, src.kind === 'text' ? src.encoding : undefined)).toBe('В,18');
    expect(decodeCsvText(bytes)).toBe('Â,18');
  });

});
