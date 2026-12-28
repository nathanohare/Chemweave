// @vitest-environment jsdom
//
// Excel files and spreadsheet formulas: values cut out of whole columns and named ranges that chemistry formulas read, manual
// subscripts with Formula Style off, PivotTables whose source changed, σ of an S–O chain, charts with very small x values, whole rows
// with one far cell, and files another program damaged or filled past what Excel holds. Every file is built here; the numbers are made up.
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Package, PackageReader, REL } from '../src/io/ooxml';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { BlockCache } from '../src/sheet/block-cache';
import { boxData, newChartBox, sameBoxData } from '../src/sheet/chart-box';
import { hammettSigma } from '../src/sheet/fn-chem';
import { sourcePrint } from '../src/io/xlsx-pivot-kept';
import { Workbook } from '../src/sheet/workbook';

const pictures: XlsxPictures = { picture: async () => null };
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SHEET = 'xl/worksheets/sheet1.xml';
/** A saved file with some of its parts changed, as another program changes them. */
const changed = (bytes: Uint8Array, change: (xml: string, name: string) => string): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, /\.(?:xml|rels)$/.test(name) ? strToU8(change(strFromU8(data), name)) : new Uint8Array(data)])));
/** A file with one sheet, Data, as Excel writes one. */
function excelFile(sheet: string, book = '', more: (pkg: Package) => void = () => {}): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets>${book}</workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add(SHEET, `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`);
  more(pkg);
  return pkg.build();
}
const filled = (inputs: Record<string, string>): Workbook => {
  const wb = new Workbook(['Data']);
  wb.build(() => { for (const [at, t] of Object.entries(inputs)) wb.sheet.setInput(Number(at.slice(1)) - 1, at.charCodeAt(0) - 65, t); });
  return wb;
};
const colName = (c: number): string => (c < 26 ? '' : colName(Math.floor(c / 26) - 1)) + String.fromCharCode(65 + (c % 26));
const took = async (f: () => unknown): Promise<number> => { const t = performance.now(); await f(); return performance.now() - t; };

describe('a chemistry formula that reads a whole column in Excel', () => {
  const opened = async (bytes: Uint8Array) => { const { book, warnings } = await readXlsx(bytes); return { input: book.sheet.cell(0, 2)?.input, said: warnings.some((w) => w.includes('changed in another program')) }; };
  const without = (xml: string, at: string) => { const a = xml.indexOf(`<c r="${at}"`); return a < 0 ? xml : xml.slice(0, a) + xml.slice(xml.indexOf('</c>', a) + 4); };
  it('keeps the value Excel shows where one of two cells with the same value was cut out of it and the other cleared', async () => {
    const out = await writeXlsx(filled({ A1: '5', A2: '5', C1: '=SUM(A:A)+SIGMA("Cl","meta")*0' }), pictures);
    // (A1 cut to E9, and A2 cleared)
    const got = await opened(changed(out, (xml, name) => (name === SHEET ? without(without(xml, 'A1'), 'A2').replace('</sheetData>', '<row r="9"><c r="E9"><v>5</v></c></row></sheetData>') : xml)));
    expect(got.input).not.toMatch(/^=/);
    expect(got.said).toBe(true);
    // (both cleared, and nothing cut: the formula, which reads the empty column)
    expect((await opened(changed(out, (xml, name) => (name === SHEET ? without(without(xml, 'A1'), 'A2') : xml)))).input).toBe('=SUM(A:A)+SIGMA("Cl","meta")*0');
  });
});

describe('chemistry formulas over long named ranges in a file from Excel', () => {
  it('all come back where a cell they read was only cleared', async () => {
    const N = 150, wb = new Workbook(['Data']);
    wb.build(() => {
      // (more cells than are gone through for all of the names)
      for (let r = 0; r < 20000; r++) wb.sheet.setInput(r, 0, String(r + 1));
      for (let i = 0; i < N; i++) { wb.sheet.setInput(i, 2, `=SUM(Run_${i})+SIGMA("Cl","meta")*0`); }
      wb.names = Array.from({ length: N }, (_, i) => ({ name: `Run_${i}`, formula: `=Data!$A$${i + 1}:$A$${20000 - i}` }));
    });
    const out = changed(await writeXlsx(wb, pictures), (xml, name) => (name === SHEET ? xml.replace(/<c r="A5"[^>]*>.*?<\/c>/, '') : xml));
    const { book } = await readXlsx(out);
    expect(Array.from({ length: N }, (_, i) => book.sheet.cell(i, 2)?.input?.startsWith('=')).filter(Boolean)).toHaveLength(N);
  }, 60000);
});

describe('thousands of chemistry formulas on a name of hundreds of blocks', () => {
  it('open in a moment, and still tell a value cut out of one of them', async () => {
    const N = 2500, wb = new Workbook(['Data']);
    wb.build(() => {
      for (let i = 0; i < 600; i++) wb.sheet.setInput(i, 0, String(i + 1));
      wb.names = [{ name: 'Runs', formula: `=${Array.from({ length: 600 }, (_, i) => `Data!$A$${i + 1}`).join('+')}` }];
      for (let i = 0; i < N; i++) wb.sheet.setInput(i, 2, `=Runs+SIGMA("Cl","meta")*${i}`);
    });
    const out = await writeXlsx(wb, pictures);
    let got = await readXlsx(out);
    const ms = await took(async () => { got = await readXlsx(out); });
    expect(got.book.sheet.cell(N - 1, 2)?.input).toBe(`=Runs+SIGMA("Cl","meta")*${N - 1}`);
    // budget: each formula's blocks made and named for itself took several seconds
    expect(ms).toBeLessThan(3000);
    const cut = await readXlsx(changed(out, (xml, name) => (name === SHEET ? xml.replace(/<c r="A7"([^>]*)>(.*?)<\/c>/, '<c r="E7"$1>$2</c>') : xml)));
    expect(cut.book.sheet.cell(N - 1, 2)?.input).not.toMatch(/^=/);
  }, 60000);
});

describe('subscripts put in by hand with Formula Style off', () => {
  const H2O = [{ text: 'H' }, { text: '2', pos: 'sub' as const }, { text: 'O' }];
  const lowered = (wb: Workbook, r: number, c: number) => wb.sheet.cell(r, c)?.runs?.filter((x) => x.pos === 'sub').map((x) => x.text);
  it('stay in an Excel file, with it off for the cell or for its column', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      wb.sheet.setCell(0, 0, { input: 'H2O', style: { chem: false }, runs: H2O });
      wb.sheet.patchColumn(2, { chem: false });
      wb.sheet.setCell(1, 2, { input: 'H2O', runs: H2O });
      // (and one that is on has none of its own)
      wb.sheet.setCell(2, 0, { input: 'H2O', style: { chem: true } });
    });
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    expect(lowered(book, 0, 0)).toEqual(['2']);
    expect(book.sheet.cell(0, 0)?.style?.chem).toBe(false);
    expect(lowered(book, 1, 2)).toEqual(['2']);
    expect(book.sheet.styleAt(1, 2)?.chem).toBe(false);
    expect(book.sheet.cell(2, 0)).toMatchObject({ input: 'H2O', style: { chem: true } });
    expect(book.sheet.cell(2, 0)?.runs).toBeUndefined();
  });
});

describe('the source of a PivotTable', () => {
  it('is told apart where two rows changed by as much', () => {
    const print = (b: string[]) => {
      const wb = filled(Object.fromEntries([['A1', 'Run'], ['B1', 'Yield'], ...b.flatMap((v, i) => [[`A${i + 2}`, `Run ${i + 1}`], [`B${i + 2}`, v]])]));
      return sourcePrint(wb, wb.sheet, { source: 'Data!A1:B9' } as Parameters<typeof sourcePrint>[2], new Map(), () => undefined);
    };
    const before = Array.from({ length: 8 }, () => '2'), was = print(before);
    expect(was).not.toBeNull();
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) expect(print(before.map((v, k) => (k === i || k === j ? '3' : v)))).not.toBe(was);
    expect(print(before)).toBe(was);
  });
});

describe('SIGMA of a group on an S–O chain', () => {
  // σp of SOCH3, the sulfoxide, is 0.49 and of SOC6H5 0.44; the sulfenate S-OCH3 is another group (C. Hansch, A. Leo, R. W. Taft,
  // Chem. Rev. 1991, 91, 165)
  it('is not the sulfoxide\'s with a line before the S', () => {
    expect(hammettSigma('-S-OMe')).toBe(hammettSigma('S-OMe'));
    expect(hammettSigma('–S–OPh')).toBeNull();
    expect(hammettSigma('-SOMe')).toBe(0.49);
  });
});

describe('a scatter chart\'s very small x values', () => {
  it('are compared as they are', () => {
    const box = (x: string) => newChartBox('scatter', 360, 216, [['x', 'y'], [x, '1'], ['2E-10', '2']]);
    expect(boxData(box('9E-10'))[0].xs[0]).toBe(9e-10);
    expect(sameBoxData(box('1E-10'), box('9E-10'))).toBe(false);
    expect(sameBoxData(box('1E-10'), box('1.0000000000001E-10'))).toBe(true);
    // (zero but for rounding is zero)
    const near = (y: string) => newChartBox('scatter', 360, 216, [['x', 'y'], ['1', y], ['2', '0.3']]);
    expect(sameBoxData(near('5.55E-17'), near('0'))).toBe(true);
  });
});

describe('whole rows with a cell far to the right', () => {
  it('are added up from their filled cells', async () => {
    const wb = new Workbook(['Sheet', 'Data']), data = wb.sheets[1];
    wb.build(() => {
      for (let r = 0; r < 3000; r += 7) data.setInput(r, r % 5, '2');
      data.setInput(2999, 16383, '4');
      data.setInput(10, 3, 'x');
    });
    const n = Math.ceil(3000 / 7), formulas = ['SUM(Data!1:3000)', 'COUNT(Data!1:3000)', 'COUNTA(Data!1:3000)', 'COUNTBLANK(Data!1:3000)', 'MAX(Data!1:3000)', 'SUM(Data!A1:XFD3000)', 'INDEX(Data!1:3000,3000,16384)', 'INDEX(Data!1:3000,8,3)', 'COLUMNS(Data!1:3000)'];
    const ms = await took(() => wb.build(() => formulas.forEach((f, i) => wb.sheets[0].setInput(i, 0, `=${f}`))));
    expect(formulas.map((_, i) => wb.sheets[0].value(i, 0))).toEqual([2 * n + 4, n + 1, n + 2, 3000 * 16384 - n - 2, 4, 2 * n + 4, 4, 2, 16384]);
    // budget: 9 formulas over 49 million places took a minute
    expect(ms).toBeLessThan(8000);
  }, 120000);
  it('are as wide taken one at a time as together', () => {
    const wb = new Workbook(['Sheet', 'Data']);
    wb.build(() => { wb.sheets[1].setInput(0, 16383, '1'); wb.sheets[1].setInput(1, 0, '7'); wb.sheets[1].setInput(2, 0, '5'); wb.sheets[1].setInput(199, 0, '2'); });
    // (row 2 is empty in its last column, and two columns are taken of row 3 though it holds one)
    const formulas = ['SUM(TAKE(INDEX(Data!1:200,2,0),1,-1))', 'COLUMNS(TAKE(INDEX(Data!1:200,3,0),,2))', 'SUM(TAKE(INDEX(Data!1:200,2,0),1,1))'];
    wb.build(() => formulas.forEach((f, i) => wb.sheets[0].setInput(i, 0, `=${f}`)));
    expect(formulas.map((_, i) => wb.sheets[0].value(i, 0))).toEqual([0, 2, 7]);
  });
  it('are kept only as far as the places they take allow', () => {
    const wb = new Workbook(['Sheet', 'Data']), data = wb.sheets[1];
    wb.build(() => { for (let r = 0; r < 300; r++) data.setInput(r, 16383, '1'); });
    const kept = vi.spyOn(BlockCache.prototype, 'worthKeeping');
    try {
      wb.build(() => wb.sheets[0].setInput(0, 0, '=SUM(Data!1:300)'));
      // (300 rows filled up to the last column, not the 300 cells in it)
      expect(kept.mock.calls.length).toBeGreaterThan(0);
      for (const [, , size] of kept.mock.calls) expect(size).toBeGreaterThanOrEqual(300 * 16384);
    } finally { kept.mockRestore(); }
  });
  it('count their empty cells and the ones with a value alike, asked twice', () => {
    const wb = new Workbook(['Sheet', 'Data']);
    wb.build(() => { wb.sheets[1].setInput(0, 0, 'Pd'); wb.sheets[1].setInput(39, 16383, 'Pd'); wb.sheets[1].setInput(20, 1, 'Ni'); });
    wb.build(() => ['""', '"Pd"', '"<>Pd"', '""', '"Pd"', '"<>Pd"'].forEach((c, i) => wb.sheets[0].setInput(i, 0, `=COUNTIF(Data!1:40,${c})`)));
    const all = 40 * 16384;
    expect([0, 1, 2, 3, 4, 5].map((i) => wb.sheets[0].value(i, 0))).toEqual([all - 3, 2, all - 2, all - 3, 2, all - 2]);
  }, 60000);
});

describe('a damaged or crowded Excel file', () => {
  it('has a link\'s damaged relationships read once, however often it is listed', () => {
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
    pkg.add('xl/workbook.xml', '<workbook/>', 'application/xml');
    pkg.add('xl/_rels/workbook.xml.rels', '<Relationships><Relationship</Relationships>');
    const r = new PackageReader(pkg.build()), whole = r.xml.bind(r);
    let read = 0;
    r.xml = (path) => { read++; return whole(path); };
    for (let i = 0; i < 5; i++) expect(() => r.rels('xl/workbook.xml')).toThrow();
    expect(read).toBe(1);
  });
  it('with thousands of data tables too big to calculate, one over another, opens', async () => {
    const cells = Array.from({ length: 6000 }, (_, i) => { const at = `${colName(i % 100)}${Math.floor(i / 100) + 1}`; return { row: Math.floor(i / 100) + 1, x: `<c r="${at}"><f t="dataTable" ref="${at}:${colName(1000)}2000" dt2D="1" dtr="1" r1="ZZ1" r2="ZZ2"/><v>${i}</v></c>` }; });
    const rows = Array.from({ length: 60 }, (_, r) => `<row r="${r + 1}">${cells.filter((c) => c.row === r + 1).map((c) => c.x).join('')}</row>`).join('');
    let looked = 0;
    const set = Map.prototype.set;
    const file = excelFile(`<sheetData>${rows}</sheetData>`);
    Map.prototype.set = function (this: Map<unknown, unknown>, k: unknown, v: unknown) { looked++; return set.call(this, k, v); };
    try { await readXlsx(file); } finally { Map.prototype.set = set; }
    // (each cell's value kept once, not in every table begun before it: 18 million)
    expect(looked).toBeLessThan(2_000_000);
  }, 120000);
  it('keeps thousands of arrays side by side as the formulas\' results', async () => {
    const N = 1500, H = 16;
    const rows = Array.from({ length: H }, (_, r) => `<row r="${r + 1}">${Array.from({ length: N }, (_, c) => `<c r="${colName(c)}${r + 1}">${r ? '' : `<f t="array" ref="${colName(c)}1:${colName(c)}${H}">{${Array.from({ length: H }, (_x, i) => i + 1).join(';')}}+0</f>`}<v>${r + 1}</v></c>`).join('')}</row>`).join('');
    const { book } = await readXlsx(excelFile(`<sheetData>${rows}</sheetData>`));
    expect(book.sheet.cell(5, N - 1)?.input).toBeUndefined();
    expect(book.sheet.value(5, N - 1)).toBe(6);
  }, 60000);
  it('can be saved where thousands of rules share a gradient of thousands of colors, and says what was left out', async () => {
    const stops = Array.from({ length: 4000 }, (_, i) => `<stop position="${i / 3999}"><color rgb="FF${(i * 13).toString(16).toUpperCase().padStart(6, '0')}"/></stop>`).join('');
    const rules = Array.from({ length: 300 }, (_, i) => `<conditionalFormatting sqref="A${i + 1}"><cfRule type="cellIs" dxfId="0" priority="${i + 1}" operator="greaterThan"><formula>${i}</formula></cfRule></conditionalFormatting>`).join('');
    const { book, warnings } = await readXlsx(excelFile(`<sheetData/>${rules}`, '', (pkg) => {
      pkg.relate('xl/workbook.xml', `${RNS}/styles`, 'styles.xml');
      pkg.add('xl/styles.xml', `<styleSheet xmlns="${MAIN}"><dxfs count="1"><dxf><font><b/></font><fill><gradientFill degree="90">${stops}</gradientFill></fill></dxf></dxfs></styleSheet>`);
    }));
    expect(book.sheet.condFormats).toHaveLength(300);
    expect(JSON.stringify(book.sheet.condFormats).length).toBeLessThan(45_000_000);
    expect(JSON.stringify(book.sheet.condFormats[0])).toContain('gradientFill');
    expect(warnings.join()).toContain('gradients');
  }, 60000);
});

describe('many formulas over a long range with few cells filled', () => {
  it('read its cells once', async () => {
    const wb = new Workbook(['Sheet', 'Data']);
    wb.build(() => { for (let r = 0; r < 2000; r++) wb.sheets[1].setInput(r, 0, String(r % 50)); wb.sheets[1].setInput(999999, 1, 'note'); });
    const ms = await took(() => wb.build(() => { for (let i = 0; i < 1000; i++) wb.sheets[0].setInput(i, 0, `=COUNTIF(Data!A1:B1000000,${i % 50})`); }));
    expect([0, 999].map((i) => wb.sheets[0].value(i, 0))).toEqual([40, 40]);
    // budget: each reading the million rows for itself took minutes
    expect(ms).toBeLessThan(6000);
  }, 60000);
});

describe('rows fitted to their text in an Excel file', () => {
  it('keep their height where the text is shown in Formula Style', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => ['H2O', 'plain', 'CO2'].forEach((t, r) => { wb.sheet.setCell(r, 0, { input: t, style: { wrap: true, ...(r === 2 ? { chem: true } : {}) } }); wb.sheet.setFittedRow(r, 60); }));
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    expect([0, 1, 2].map((r) => book.sheet.fittedRows.get(r))).toEqual([60, 60, 60]);
  });
});
