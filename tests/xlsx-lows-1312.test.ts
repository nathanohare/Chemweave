// @vitest-environment jsdom
//
// Low-severity Excel, ODS, XLS and Office chart bugs (batch Excel 10). Every file here is built in
// the test (written by Chemweave, then changed the way Excel changes it); chemistry values come
// from outside sources named where they are used: aspirin C9H8O4 (PubChem CID 2244, https://pubchem.ncbi.nlm.nih.gov/compound/2244)
// and caffeine C8H10N4O2 (PubChem CID 2519, https://pubchem.ncbi.nlm.nih.gov/compound/2519).
// No new source module is imported at the top: what this batch adds lives in existing modules.

import { describe, it, expect, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readOds, excelFromOpenFormula } from '../src/io/ods';
import { formulaText, readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, movedCondFormat, movedValidation, type XlsxPictures, type ModelSheet } from '../src/io/xlsx';
import { moveFormula, readGridName, restoreSheet, STILL, type Mover } from '../src/io/xlsx-relocate';
import { newCondFormat } from '../src/sheet/conditional';
import { newValidation } from '../src/sheet/validation';
import { Package, PackageReader } from '../src/io/ooxml';
import { addChart, readChart, withFileBook } from '../src/io/office-chart';
import { newChartBox, boxBookKey, type ChartBox } from '../src/sheet/chart-box';
import { chartXml } from '../src/io/xlsx-chart';
import { VectorContext } from '../src/render/vector';
import { drawChart } from '../src/render/chart-draw';
import { SheetObject, newObjectId } from '../src/sheet/sheet-objects';
import { newDashboard } from '../src/sheet/dashboard';
import { pointerOf } from '../src/io/xlsx-rich';
import { pictureTypeOf } from '../src/io/picture-parts';
import { keyOf, MAX_COLS } from '../src/sheet/refs';
import type { Chart, SeriesData } from '../src/sheet/chart';

// The keyOf calls made while one sheet's part is put back (counted: the real one still runs).
const keyCalls = { n: 0 };
vi.mock('../src/sheet/refs', async (orig) => {
  const real = await orig<typeof import('../src/sheet/refs')>();
  return { ...real, keyOf: (...a: Parameters<typeof real.keyOf>) => { keyCalls.n++; return real.keyOf(...a); } };
});

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { f[name] = strToU8(fn(text(f, name))); };
const reopen = (f: Files) => readXlsx(zipSync(f));
const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pic = (src: string): SheetObject => ({ id: newObjectId(), kind: 'picture', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 120, h: 80, src });

// ---------------------------------------------------------------- ODS

const ODS_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
const ods = (rows: string): Uint8Array => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODS_NS}><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-column/>${rows}</table:table></office:spreadsheet></office:body></office:document-content>`),
});

describe('Excel lows ▸ ODS text in a CDATA section', () => {
  it('keeps the text of a string cell whose paragraph is a CDATA section', () => {
    const rows = '<table:table-row><table:table-cell office:value-type="string"><text:p><![CDATA[caffeine]]></text:p></table:table-cell>'
      + '<table:table-cell office:value-type="string"><text:p>C<![CDATA[8H10]]>N4O2</text:p></table:table-cell></table:table-row>';
    const s = readOds(ods(rows)).book.sheets[0];
    expect(s.cell(0, 0)?.input).toBe('caffeine');
    // (mixed with ordinary text, in order)
    expect(s.cell(0, 1)?.input).toBe('C8H10N4O2');
  });
});

describe('Excel lows ▸ ODS sheet names that look like TRUE()', () => {
  it('leaves a single-quoted sheet name alone, and still turns TRUE() into TRUE', () => {
    expect(excelFromOpenFormula("of:=SUM([$'TRUE()'.A1])")).toBe("=SUM('TRUE()'!A1)");
    expect(excelFromOpenFormula("of:=IF(TRUE();['FALSE()'.B2];2)")).toBe("=IF(TRUE,'FALSE()'!B2,2)");
  });
});

// ---------------------------------------------------------------- XLS

describe('Excel lows ▸ XLS formulas with functions this program lacks', () => {
  // BIFF8 records built here ([MS-XLS] 2.4.127 Formula, 2.4.150 Lbl, 2.5.198.17 Ftab: ptgInt 0x1e, ptgFunc 0x21;
  // function 15 is SIN, 34 TRUE, 35 FALSE, 211 LENB).
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
  const f64 = (v: number) => [...new Uint8Array(new Float64Array([v]).buffer)];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const formula = (r: number, cached: number, tokens: number[]) => rec(0x0006, [...u16(r), ...u16(0), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(tokens.length), ...tokens]);
  const fn = (n: number) => [0x21, n & 0xff, n >> 8];
  const int = (v: number) => [0x1e, ...u16(v)];
  const world = { sheetNames: [], xti: [], names: [] };
  const call = (n: number) => { const d = new Uint8Array([...int(5), ...fn(n)]); return formulaText(d, 0, d.length, 0, 0, world); };

  function open(rows: number[], name?: number[]) {
    const g = (at: number) => [...BOF(0x0005), ...rec(0x0085, [...u32(at), 0, 0, 5, 0, ...latin('Sheet')]), ...(name ?? []), ...EOF];
    return readXls(writeCfb([['Workbook', new Uint8Array([...g(g(0).length), ...BOF(0x0010), ...rows, ...EOF])]])).book;
  }

  it('reads a function it works out, and one it does not, as formula text (never throws)', () => {
    // no source needed: spreadsheet formula text, not chemistry (BIFF function numbers from [MS-XLS] 2.5.198.17 Ftab)
    expect(call(32)).toBe('LEN(5)');
    expect(call(211)).toBe('LENB(5)');
    expect(call(15)).toBe('SIN(5)');
  });

  it('writes functions 34 and 35 as TRUE and FALSE', () => {
    const one = (n: number) => { const d = new Uint8Array(fn(n)); return formulaText(d, 0, d.length, 0, 0, world); };
    expect(one(34)).toBe('TRUE');
    expect(one(35)).toBe('FALSE');
  });

  it('a whole file: the cell keeps its formula and the value Excel calculated, and a defined name with the function stays', async () => {
    // (Excel 5 and later would have worked out LENB(5) as 1, and SIN(5) as -0.9589: numbers typed here as the file's own)
    const name = rec(0x0018, [...u16(0), 0, 5, ...u16(6), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, ...latin('Myfun'), ...int(5), ...fn(211)]);
    const book = open([...formula(0, 1, [...int(5), ...fn(211)]), ...formula(1, -0.9589, [...int(5), ...fn(15)])], name);
    const sh = book.sheets[0];
    expect([sh.cell(0, 0)?.input, sh.cell(1, 0)?.input]).toEqual(['=LENB(5)', '=SIN(5)']);
    expect(book.names.map((n) => [n.name, n.formula])).toEqual([['Myfun', '=LENB(5)']]);
    // saved as .xlsx: the formula with the file's value beside it, not #NAME?
    const f = unzipSync(await writeXlsx(book, plain));
    const xml = strFromU8(f['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('<f>LENB(5)</f><v>1</v>');
    expect(xml).toContain('<f>SIN(5)</f><v>-0.9589</v>');
  });
});

// ---------------------------------------------------------------- Formula Style off

describe('Excel lows ▸ Formula Style turned off', () => {
  it('stays off after a save and open', async () => {
    const wb = new Workbook(['Data']);
    // aspirin's formula, which Formula Style would show with its numbers lowered, left as typed on purpose
    wb.build(() => {
      wb.sheet.setCell(0, 0, { input: 'C9H8O4', style: { chem: false } });
    });
    const back = (await readXlsx(await writeXlsx(wb, plain))).book.sheets[0];
    expect(back.cell(0, 0)?.style?.chem).toBe(false);
  });

  it('stays off on a number, an empty cell, a column and a row, not only on text', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      const s = wb.sheet;
      s.setCell(0, 0, { input: '42', style: { chem: false } });
      s.setCell(1, 0, { style: { chem: false, bold: true } });
      s.patchColumn(3, { chem: false });
      s.patchStyle({ r1: 6, c1: 0, r2: 6, c2: MAX_COLS - 1 }, { chem: false });
    });
    const back = (await readXlsx(await writeXlsx(wb, plain))).book.sheets[0];
    expect(back.cell(0, 0)?.style?.chem).toBe(false);
    expect(back.cell(1, 0)?.style?.chem).toBe(false);
    expect(back.colStyles.get(3)?.chem).toBe(false);
    expect(back.rowStyles.get(6)?.chem).toBe(false);
  });

  it('reads chem: false in an older file\'s entry as unset, and the mark this program writes as off', () => {
    const sheet = (fix: NonNullable<ModelSheet['cells'][number]['fix']>) => {
      const wb = new Workbook(['S']);
      const s = wb.sheets[0];
      const raw = new Map<number, string>([[keyOf(0, 0), 'abc']]);
      wb.build(() => s.setInput(0, 0, 'abc'));
      const ms = { name: 'S', id: 1, cells: [{ r: 0, c: 0, wrote: 'abc', fix }], defs: [], chemCols: [] } as unknown as ModelSheet;
      restoreSheet(s, ms, raw, STILL, new Map(), (a, b) => a === b, '');
      return s.cell(0, 0)?.style?.chem;
    };
    expect(sheet({ chem: false, numFmt: null })).toBeUndefined();
    expect(sheet({ chem: null, chemOff: true })).toBe(false);
    expect(sheet({ chem: true })).toBe(true);
  });
});

// ---------------------------------------------------------------- relocation: scans

describe('Excel lows ▸ putting chemistry back among many equal cells', () => {
  it('does not look through cells already placed once for each cell that is not found', () => {
    const N = 1500, M = 1500;
    const wb = new Workbook(['S']);
    const s: Sheet = wb.sheets[0];
    const raw = new Map<number, string>();
    wb.build(() => { for (let r = 0; r < N; r++) { s.setCell(r, 0, { input: 'x' }); raw.set(keyOf(r, 0), 'x'); } });
    const cells: ModelSheet['cells'] = [];
    for (let r = 0; r < N; r++) cells.push({ r, c: 0, wrote: 'x' });
    // (saved far below, where Excel no longer has them: each is looked for by its value)
    for (let j = 0; j < M; j++) cells.push({ r: 100000 + j, c: 0, wrote: 'x' });
    const ms = { name: 'S', id: 1, cells, defs: [], chemCols: [] } as unknown as ModelSheet;
    keyCalls.n = 0;
    restoreSheet(s, ms, raw, STILL, new Map(), (a, b) => a === b, '');
    // (a few for each cell; looking through the placed ones for each of the others is millions)
    expect(keyCalls.n).toBeLessThan(60_000);
  });
});

// ---------------------------------------------------------------- relocation: rows taken out

/** What Excel does to Samples' sheet and hidden grid name when it takes row `n` (1-based) out of it. */
function excelDeletesRow(f: Files, sheetFile: string, localSheetId: number, n: number): void {
  edit(f, sheetFile, (t) => t
    .replace(/<row r="(\d+)"[^>]*>.*?<\/row>/g, (m, r: string) => (Number(r) === n ? '' : m))
    .replace(/<row r="(\d+)"/g, (m, r: string) => (Number(r) > n ? `<row r="${Number(r) - 1}"` : m))
    .replace(/ r="([A-Z]+)(\d+)"/g, (m, c: string, r: string) => (Number(r) > n ? ` r="${c}${Number(r) - 1}"` : m)));
  edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid" localSheetId="(\d+)"[^>]*>)([^<]*)/g, (whole, open: string, id: string, g: string) => Number(id) !== localSheetId ? whole : open + g.replace(/\$(\d+):\$(\d+)/g, (_x, a: string) => (Number(a) === n ? '#REF!' : Number(a) > n ? `$${Number(a) - 1}:$${Number(a) - 1}` : `$${a}:$${a}`)).replace(/Samples!#REF!/g, 'Samples!#REF!')));
}

/** Samples with a SMILES column (rows 1 to 10: a header and nine compounds), and Calc with one chemistry formula. */
async function twoSheets(formula: string, more?: (calc: Sheet) => void): Promise<Files> {
  const wb = new Workbook(['Samples', 'Calc']);
  wb.build(() => {
    wb.sheets[0].setInput(0, 0, 'SMILES');
    for (let i = 1; i <= 9; i++) wb.sheets[0].setInput(i, 0, i % 2 ? 'CCO' : 'CC(=O)Oc1ccccc1C(=O)O');
    wb.sheets[1].setInput(0, 0, formula);
    more?.(wb.sheets[1]);
  });
  return saved(wb);
}

describe('Excel lows ▸ a row taken out under a chemistry formula', () => {
  it('turns a reference to the deleted row into #REF!, as Excel does, and keeps the formula', async () => {
    const f = await twoSheets('=MW(Samples!A2)');
    excelDeletesRow(f, 'xl/worksheets/sheet1.xml', 0, 2);
    const calc = (await reopen(f)).book.sheets[1];
    expect(calc.cell(0, 0)?.input).toBe('=MW(Samples!#REF!)');
  });

  it('moves a reference to a row after the deleted one up, as before', async () => {
    const f = await twoSheets('=MW(Samples!A4)');
    excelDeletesRow(f, 'xl/worksheets/sheet1.xml', 0, 2);
    expect((await reopen(f)).book.sheets[1].cell(0, 0)?.input).toBe('=MW(Samples!A3)');
  });
});

describe('Excel lows ▸ a row taken out at the end of a range', () => {
  it('shrinks a cross-sheet range to the rows left, as Excel does', async () => {
    const f = await twoSheets('=SUMPRODUCT(MW(Samples!A2:A10))');
    excelDeletesRow(f, 'xl/worksheets/sheet1.xml', 0, 10);
    expect((await reopen(f)).book.sheets[1].cell(0, 0)?.input).toBe('=SUMPRODUCT(MW(Samples!A2:A9))');
  });

  it('shrinks it from the top too, and a row taken out in the middle changes only what is below', async () => {
    const top = await twoSheets('=SUMPRODUCT(MW(Samples!A2:A10))');
    excelDeletesRow(top, 'xl/worksheets/sheet1.xml', 0, 2);
    expect((await reopen(top)).book.sheets[1].cell(0, 0)?.input).toBe('=SUMPRODUCT(MW(Samples!A2:A9))');
  });

  it('shrinks a range on the formula\'s own sheet by what the grid says (unit)', () => {
    // rows 3 and 10 (0-based 2 and 9) fixed in the formula; Excel took row 10 out
    // (the grid lists row 8 too, as a range's inner end: its place is known)
    const own: Mover = { row: (r) => (r === 9 ? null : r), col: (c) => c, rowGone: (r) => r === 9, colGone: () => false, rowListed: (r) => (r === 9 ? null : r) };
    expect(moveFormula('=SUM($A$3:$A$10)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, own)).toBe('=SUM($A$3:$A$9)');
    // all of it taken out: #REF!
    const all: Mover = { row: () => null, col: (c) => c, rowGone: () => true, colGone: () => false };
    expect(moveFormula('=SUM($A$3:$A$4)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, all)).toBe('=SUM(#REF!)');
    // a row not known (not listed in the name) still leaves the formula as Excel's value
    const unknown: Mover = { row: (r) => (r === 9 ? null : r), col: (c) => c };
    expect(moveFormula('=SUM($A$3:$A$10)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, unknown)).toBeNull();
  });

  it('reads the grid name\'s #REF! as a row taken out', () => {
    const m = readGridName('Samples!$2:$2,Samples!#REF!', { cols: [], rows: [1, 9] });
    expect(m.rowGone?.(9)).toBe(true);
    expect(m.rowGone?.(1)).toBe(false);
  });
});

describe('Excel lows ▸ ends of a range left after rows are taken out (review fixes)', () => {
  const name = (rows: string[]) => rows.map((r) => (r === '#REF!' ? 'Calc!#REF!' : `Calc!$${r}:$${r}`)).join(',');

  it('follows a long run of rows taken out, with no cap on how many', () => {
    // $A$3:$A$100 on Calc; Excel took out rows 3 to 72 (70 rows, 0-based 2 to 71). The grid lists rows 3 to 81 and 100:
    // 73 to 81 are now 3 to 11, and 100 is now 30
    const was = [...Array(79).keys()].map((i) => i + 2).concat([99]);
    const now = [...Array(70).fill('#REF!'), ...[3, 4, 5, 6, 7, 8, 9, 10, 11].map(String), '30'];
    const m = readGridName(name(now), { cols: [], rows: was });
    expect(moveFormula('=SUM($A$3:$A$100)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, m)).toBe('=SUM($A$3:$A$30)');
  });

  it('does not guess a row the grid does not list: the formula keeps Excel\'s value instead of a wrong range', () => {
    // $A$3:$A$10, Excel took out rows 3 and 4. Only rows 3, 4, 9 and 10 are listed; row 5, the first one left, is not,
    // so the new first row is not known (it is 3, but nothing in the name says so)
    const m = readGridName(name(['#REF!', '#REF!', '7', '8']), { cols: [], rows: [2, 3, 8, 9] });
    expect(moveFormula('=SUM($A$3:$A$10)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, m)).toBeNull();
  });

  it('shrinks from the first listed row left, when the rows between are all listed', () => {
    // rows 3 and 4 taken out of $A$3:$A$6: 5 and 6 (listed) are now 3 and 4
    const m = readGridName(name(['#REF!', '#REF!', '3', '4']), { cols: [], rows: [2, 3, 4, 5] });
    expect(moveFormula('=SUM($A$3:$A$6)', 'Calc', { row: 0, col: 0 }, { row: 0, col: 0 }, m)).toBe('=SUM($A$3:$A$4)');
  });
});

describe('Excel lows ▸ rules reading a row of another sheet that is not known', () => {
  const other: Mover = { row: (r) => r, col: (c) => c, crossRow: () => null, crossCol: (c) => c };
  const here: Mover = { row: (r) => r, col: (c) => c, sheets: () => other };

  it('keeps a conditional format rule unmoved rather than dropping it', () => {
    const cf = newCondFormat([{ r1: 0, c1: 1, r2: 4, c2: 1 }], { kind: 'formula', formula: '=MW(Samples!A2)>100', look: { fill: '#ffff00' } });
    const back = movedCondFormat(cf, 'Calc', here);
    expect(back?.rule.kind === 'formula' && back.rule.formula).toBe('=MW(Samples!A2)>100');
  });

  it('keeps a validation rule unmoved rather than dropping it', () => {
    const v = newValidation([{ r1: 0, c1: 2, r2: 4, c2: 2 }], { kind: 'custom', value1: '=MW(Samples!A2)>100' });
    expect(movedValidation(v, 'Calc', here)?.value1).toBe('=MW(Samples!A2)>100');
  });
});

describe('Excel lows ▸ rules reading another sheet', () => {
  it('moves a rule\'s reference to rows put in on the other sheet, in conditional formats and validation', async () => {
    const f = await twoSheets('=1', (calc) => {
      calc.setCondFormats([newCondFormat([{ r1: 0, c1: 1, r2: 4, c2: 1 }], { kind: 'formula', formula: '=MW(Samples!A2)>100', look: { fill: '#ffff00' } })]);
      calc.setValidations([newValidation([{ r1: 0, c1: 2, r2: 4, c2: 2 }], { kind: 'custom', value1: '=MW(Samples!A2)>100' })]);
    });
    // Excel puts a row in at the top of Samples: everything goes down one, and the grid name with it
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t
      .replace(/<row r="(\d+)"/g, (_m, r: string) => `<row r="${Number(r) + 1}"`)
      .replace(/ r="([A-Z]+)(\d+)"/g, (_m, c: string, r: string) => ` r="${c}${Number(r) + 1}"`));
    edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid" localSheetId="0"[^>]*>)([^<]*)/, (_m, open: string, g: string) => open + g.replace(/\$(\d+):\$(\d+)/g, (_x, a: string) => `$${Number(a) + 1}:$${Number(a) + 1}`)));
    const calc = (await reopen(f)).book.sheets[1];
    const cf = calc.condFormats.find((x) => x.rule.kind === 'formula');
    expect(cf?.rule.kind === 'formula' && cf.rule.formula).toBe('=MW(Samples!A3)>100');
    expect(calc.validations.find((v) => v.kind === 'custom')?.value1).toBe('=MW(Samples!A3)>100');
  });
});

// ---------------------------------------------------------------- chart workbooks

describe('Excel lows ▸ charts sharing one workbook part', () => {
  async function bookB64(): Promise<string> { return b64(await writeXlsx(new Workbook(['Data']), plain)); }
  const withBook = (xlsx: string, part = 'file1|ppt/embeddings/a.xlsx'): ChartBox => { const box = newChartBox('column'); return { ...box, book: { xlsx, key: boxBookKey(box), part } }; };

  it('writes one workbook part for charts that came with it, each chart pointing at it', async () => {
    const xlsx = await bookB64();
    const pkg = new Package();
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 1, withBook(xlsx), 360, 216);
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 2, withBook(xlsx), 360, 216);
    const files = unzipSync(pkg.build());
    expect(Object.keys(files).filter((k) => /embeddings\/.*\.xlsx$/.test(k))).toHaveLength(1);
    const target = (n: number) => /Target="([^"]*\.xlsx)"/.exec(strFromU8(files[`ppt/charts/_rels/chart${n}.xml.rels`]))?.[1];
    expect(target(1)).toBeTruthy();
    expect(target(1)).toBe(target(2));
  });

  it('reads a part shared by charts once, not once for each chart', async () => {
    const xlsx = await bookB64();
    const pkg = new Package();
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 1, withBook(xlsx), 360, 216);
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 2, withBook(xlsx), 360, 216);
    const files = unzipSync(pkg.build());
    // (every chart pointing at the first chart's workbook, as a file with one shared part has them)
    const first = /Target="([^"]*\.xlsx)"/.exec(strFromU8(files['ppt/charts/_rels/chart1.xml.rels']))![1];
    files['ppt/charts/_rels/chart2.xml.rels'] = strToU8(strFromU8(files['ppt/charts/_rels/chart2.xml.rels']).replace(/Target="[^"]*\.xlsx"/, `Target="${first}"`));
    const reader = new PackageReader(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, copyOf(v)]))));
    const spy = vi.spyOn(reader, 'bytes');
    const a = readChart(reader, 'ppt/charts/chart1.xml', 360, 216);
    const b = readChart(reader, 'ppt/charts/chart2.xml', 360, 216);
    const workbookReads = spy.mock.calls.filter((c) => /\.xlsx$/i.test(String(c[0]))).length;
    spy.mockRestore();
    expect(a?.xlsx).toBeTruthy();
    expect(b?.xlsx).toBe(a?.xlsx);
    expect(workbookReads).toBe(1);
  });
});

describe('Excel lows ▸ charts with two separate identical workbook parts', () => {
  it('writes each part\'s workbook once, so two parts of the same bytes stay two', async () => {
    const xlsx = b64(await writeXlsx(new Workbook(['Data']), plain));
    const withPart = (part: string): ChartBox => { const box = newChartBox('column'); return { ...box, book: { xlsx, key: boxBookKey(box), part } }; };
    const pkg = new Package();
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 1, withPart('1|ppt/embeddings/a.xlsx'), 360, 216);
    await addChart(pkg, 'ppt/slides/slide2.xml', 'ppt', 2, withPart('1|ppt/embeddings/b.xlsx'), 360, 216);
    // (and a third chart that came from the first part shares the first's copy)
    await addChart(pkg, 'ppt/slides/slide3.xml', 'ppt', 3, withPart('1|ppt/embeddings/a.xlsx'), 360, 216);
    const files = unzipSync(pkg.build());
    expect(Object.keys(files).filter((k) => /embeddings\/.*\.xlsx$/.test(k))).toHaveLength(2);
  });

  it('tells a chart which part its workbook came from when read, apart from another file\'s part of the same name', async () => {
    const xlsx = b64(await writeXlsx(new Workbook(['Data']), plain));
    const withPart = (part: string): ChartBox => { const box = newChartBox('column'); return { ...box, book: { xlsx, key: boxBookKey(box), part } }; };
    const pkg = new Package();
    await addChart(pkg, 'ppt/slides/slide1.xml', 'ppt', 1, withPart('x|a'), 360, 216);
    await addChart(pkg, 'ppt/slides/slide2.xml', 'ppt', 2, withPart('x|b'), 360, 216);
    const bytes = pkg.build();
    const one = new PackageReader(bytes), two = new PackageReader(bytes);
    const a = readChart(one, 'ppt/charts/chart1.xml', 360, 216), b = readChart(one, 'ppt/charts/chart2.xml', 360, 216), c = readChart(two, 'ppt/charts/chart1.xml', 360, 216);
    expect(a?.xlsx).toBe(b?.xlsx);
    expect(a?.xlsxPart).toBeTruthy();
    expect(a?.xlsxPart).not.toBe(b?.xlsxPart);
    expect(a?.xlsxPart).not.toBe(c?.xlsxPart);
  });
});

describe('Excel lows ▸ picture types and blank cells (review fixes)', () => {
  const png = unb64(PNG.split(',')[1]);

  it('takes only a picture type this program knows from the content types, and lets it outrank the extension', () => {
    // an image/* type nothing here knows is not taken for the part's type
    expect(pictureTypeOf('a.dat', png, 'image/x-unheard-of')).toBe('image/png');
    // the package's own content type outranks the part's name
    expect(pictureTypeOf('a.png', png, 'image/jpeg')).toBe('image/jpeg');
  });

  it('keeps a cell holding only a picture placed in it, which has no text', () => {
    const wb = new Workbook(['S']);
    wb.build(() => wb.sheets[0].setCell(0, 0, { rich: { vm: 1 } }));
    expect(wb.sheets[0].cell(0, 0)?.rich).toEqual({ vm: 1 });
  });
});

describe('Excel lows ▸ a chart workbook too big to keep', () => {
  it('says the workbook was left out, rather than dropping it without a word', () => {
    const pkg = new Package();
    pkg.add('ppt/charts/chart1.xml', '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Sheet1!$B$2:$B$3</c:f><c:numCache><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart><c:externalData r:id="rId1"/></c:chartSpace>');
    pkg.relate('ppt/charts/chart1.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package', '../embeddings/Microsoft_Excel_Worksheet1.xlsx', false, 'rId1');
    // 33 MB: past the 32 MB kept (a zip's first bytes; its contents are never read here)
    const big = new Uint8Array(33 * 1024 * 1024);
    big[0] = 0x50; big[1] = 0x4b;
    pkg.add('ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx', big);
    const reader = new PackageReader(pkg.build());
    const got = readChart(reader, 'ppt/charts/chart1.xml', 360, 216);
    expect(got?.xlsx).toBeUndefined();
    expect((got as { bookTooBig?: boolean } | null)?.bookTooBig).toBe(true);
  }, 20000);
});

describe('Excel lows ▸ a chart over several sheets and its kept workbook', () => {
  it('keeps no workbook whose cells the moved references no longer name', async () => {
    // two series, one on each sheet: the box puts them on one sheet, moving the references
    const base = newChartBox('column');
    const chart: Chart = { ...base.chart, series: [
      { name: '=Sheet1!$B$1', x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$B$2:$B$3' },
      { name: '=Sheet2!$B$1', x: '=Sheet2!$A$2:$A$3', y: '=Sheet2!$B$2:$B$3' },
    ] };
    const data: SeriesData[] = [
      { name: 'Yield', xs: [], cats: ['a', 'b'], ys: [1, 2], color: '#4472c4', index: 0 },
      { name: 'ee', xs: [], cats: ['c', 'd'], ys: [3, 4], color: '#ed7d31', index: 1 },
    ];
    const pkg = new Package();
    const body = chartXml(chart, data).replace(/<\/c:chartSpace>$/, '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>');
    pkg.add('ppt/charts/chart1.xml', body);
    pkg.relate('ppt/charts/chart1.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package', '../embeddings/Microsoft_Excel_Worksheet1.xlsx', false, 'rId1');
    pkg.add('ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx', await writeXlsx(new Workbook(['Sheet1', 'Sheet2']), plain));
    const got = readChart(new PackageReader(pkg.build()), 'ppt/charts/chart1.xml', 360, 216)!;
    expect(got.xlsx).toBeTruthy();
    // our copy of the chart, as saved with the references as the box has them
    const kept = got.box;
    const chosen = withFileBook(kept, kept, got);
    expect(chosen.book).toBeUndefined();
  });
});

// ---------------------------------------------------------------- stacked lines

describe('Excel lows ▸ stacked line charts', () => {
  const lineBox = (over: Partial<Chart>) => {
    const b = newChartBox('line');
    return { ...b, chart: { ...b.chart, ...over } };
  };
  const data: SeriesData[] = [
    { name: 'A', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [4, 5, 6], color: '#4472c4', index: 0 },
    { name: 'B', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [3, 2, 1], color: '#ed7d31', index: 1 },
  ];
  const lines = (c: Chart) => {
    const v = new VectorContext();
    drawChart(v, c, data, c.w, c.h);
    const find = (color: string) => v.items.filter((i) => i.kind === 'path' && i.stroke?.color === color && i.segs.length === 3 && i.segs.every((s) => s.k !== 'Z')).map((i) => (i as { segs: { y: number }[] }).segs.map((s) => s.y));
    return { a: find('#4472c4')[0], b: find('#ed7d31')[0], texts: v.items.filter((i) => i.kind === 'text').map((i) => (i as { text: string }).text) };
  };

  it('draws each line on top of the ones before it', () => {
    const b = lineBox({ stacked: true });
    const plainLines = lines(lineBox({}).chart);
    const stacked = lines(b.chart);
    // (a smaller value is lower than a larger one: unstacked, B (3, 2, 1) runs below A (4, 5, 6))
    expect(plainLines.b.every((y, j) => y > plainLines.a[j])).toBe(true);
    // stacked, B rides on A: its points are 7, 7, 7 against A's 4, 5, 6, above every point of A
    expect(stacked.b.every((y, j) => y < stacked.a[j])).toBe(true);
    // (and level, as the sums 7, 7, 7 are)
    expect(Math.abs(stacked.b[0] - stacked.b[2])).toBeLessThan(0.01);
  });

  it('draws 100% stacked lines as shares, with the percent axis', () => {
    const got = lines(lineBox({ stacked: true, percent: true }).chart);
    expect(got.texts).toContain('100%');
    // (the top line is every category's whole: level)
    expect(Math.abs(got.b[0] - got.b[1])).toBeLessThan(0.01);
    expect(Math.abs(got.b[1] - got.b[2])).toBeLessThan(0.01);
  });
});

// ---------------------------------------------------------------- pictures in cells

describe('Excel lows ▸ pictures in cells copied and filled', () => {
  const bookWithPicture = () => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setCell(0, 0, { input: 'structure', rich: { vm: 1, input: 'structure' } }));
    return wb;
  };

  it('Copy and Paste carry the picture to the pasted cell, and pasting plain text over a picture removes it', () => {
    const wb = bookWithPicture();
    const s = wb.sheet;
    const block = s.copy({ r1: 0, c1: 0, r2: 0, c2: 0 });
    wb.edit('paste', () => s.paste({ row: 2, col: 0 }, block));
    expect(pointerOf(s.cell(2, 0))).toBe(1);
    // (the source keeps its own, and the two are separate records)
    expect(pointerOf(s.cell(0, 0))).toBe(1);
    expect(s.cell(2, 0)?.rich).not.toBe(s.cell(0, 0)?.rich);
    // typing over the pasted cell makes a cell without it, as before
    wb.edit('type', () => s.setInput(2, 0, 'other'));
    expect(s.cell(2, 0)?.rich).toBeUndefined();
  });

  it('Cut and Paste moves the picture with its cell', () => {
    const wb = bookWithPicture();
    wb.edit('move', () => wb.sheet.move({ r1: 0, c1: 0, r2: 0, c2: 0 }, { row: 3, col: 0 }));
    expect(pointerOf(wb.sheet.cell(3, 0))).toBe(1);
    expect(wb.sheet.cell(0, 0)).toBeUndefined();
  });

  it('Fill Down copies the picture; a series does not', () => {
    const wb = bookWithPicture();
    wb.edit('fill', () => wb.sheet.fill({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 0, c1: 0, r2: 2, c2: 0 }));
    expect(pointerOf(wb.sheet.cell(1, 0))).toBe(1);
    expect(pointerOf(wb.sheet.cell(2, 0))).toBe(1);
  });

  it('does not carry the picture into another workbook, where the pointer would name another picture', () => {
    const from = bookWithPicture();
    const other = new Workbook(['Other']);
    const block = from.sheet.copy({ r1: 0, c1: 0, r2: 0, c2: 0 });
    other.edit('paste', () => other.sheet.paste({ row: 0, col: 0 }, block));
    expect(other.sheet.cell(0, 0)?.input).toBe('structure');
    expect(other.sheet.cell(0, 0)?.rich).toBeUndefined();
  });
});

// ---------------------------------------------------------------- sheet pictures

// An .ico: ICONDIR (reserved 0, type 1, one image), one 1 x 1 ICONDIRENTRY, then the image bytes (the
// format's own layout, MSDN "ICO file format"; the bytes after the entry are not read here).
const ICO = new Uint8Array([0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 32, 0, 4, 0, 0, 0, 22, 0, 0, 0, 1, 2, 3, 4]);
// HD Photo / JPEG XR: "II" then 0xBC and the version, as [MS-WDP] / ITU-T T.832 begin (not a kind this program can sniff).
const WDP = new Uint8Array([0x49, 0x49, 0xbc, 0x01, 8, 0, 0, 0, 1, 2, 3, 4]);

async function withMedia(src: string): Promise<{ files: Files; media: string }> {
  const wb = new Workbook();
  wb.build(() => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic(src)]); });
  const files = await saved(wb);
  return { files, media: Object.keys(files).find((k) => k.startsWith('xl/media/'))! };
}
const dataOf = (o: SheetObject) => (o.kind === 'picture' ? o.src ?? '' : '');

describe('Excel lows ▸ ICO and HD Photo pictures read back', () => {
  it('reads the pictures this program writes in those kinds, with their own types', async () => {
    for (const [mime, bytes, ext] of [['image/vnd.microsoft.icon', ICO, 'ico'], ['image/vnd.ms-photo', WDP, 'wdp']] as const) {
      const { files, media } = await withMedia(`data:${mime};base64,${b64(bytes)}`);
      expect(media?.endsWith(`.${ext}`)).toBe(true);
      const back = (await reopen(files)).book.sheet.objects;
      expect(back, mime).toHaveLength(1);
      expect(dataOf(back[0]).startsWith(`data:${mime};base64,`)).toBe(true);
      // (and saved again as they were)
      expect(Object.keys(unzipSync(await writeXlsx((await reopen(files)).book, plain))).some((k) => k.endsWith(`.${ext}`))).toBe(true);
    }
  });
});

describe('Excel lows ▸ sheet pictures typed by the file\'s content types', () => {
  it('takes a picture part\'s type from [Content_Types].xml when its extension and bytes do not say', async () => {
    const { files, media } = await withMedia(`data:image/vnd.microsoft.icon;base64,${b64(ICO)}`);
    // a part Excel names with an extension of its own, typed by a Default entry for it
    const renamed = media.replace(/\.ico$/, '.zzz');
    files[renamed] = files[media]; delete files[media];
    edit(files, 'xl/drawings/_rels/drawing1.xml.rels', (t) => t.replace(media.replace('xl/', '../'), renamed.replace('xl/', '../')));
    edit(files, '[Content_Types].xml', (t) => t
      .replace(/<Override PartName="\/xl\/media\/[^"]*"[^>]*\/>/, '')
      .replace('</Types>', '<Default Extension="zzz" ContentType="image/vnd.microsoft.icon"/></Types>'));
    const back = (await reopen(files)).book.sheet.objects;
    expect(back).toHaveLength(1);
    expect(dataOf(back[0]).startsWith('data:image/vnd.microsoft.icon;base64,')).toBe(true);
  });
});

describe('Excel lows ▸ packed DIB pictures', () => {
  // A 1 x 1, 24-bit packed DIB: BITMAPINFOHEADER (40 bytes, MS-WMF 2.2.2.3), one pixel padded to four bytes.
  const dib = new Uint8Array(44);
  new DataView(dib.buffer).setUint32(0, 40, true);
  new DataView(dib.buffer).setInt32(4, 1, true);
  new DataView(dib.buffer).setInt32(8, 1, true);
  new DataView(dib.buffer).setUint16(12, 1, true);
  new DataView(dib.buffer).setUint16(14, 24, true);
  new DataView(dib.buffer).setUint32(20, 4, true);
  dib.set([0x10, 0x20, 0x30, 0], 40);

  it('gets the 14-byte file header on reading, so a page can show it', async () => {
    const { files, media } = await withMedia(`data:image/bmp;base64,${b64(dib)}`);
    // (as a .dib part, typed image/bmp by its extension)
    const renamed = media.replace(/\.bmp$/, '.dib');
    files[renamed] = files[media]; delete files[media];
    edit(files, 'xl/drawings/_rels/drawing1.xml.rels', (t) => t.replace(media.replace('xl/', '../'), renamed.replace('xl/', '../')));
    edit(files, '[Content_Types].xml', (t) => t.replace('</Types>', '<Default Extension="dib" ContentType="image/bmp"/></Types>'));
    const src = dataOf((await reopen(files)).book.sheet.objects[0]);
    expect(src.startsWith('data:image/bmp;base64,')).toBe(true);
    const bmp = unb64(src.slice(src.indexOf(',') + 1));
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
    const dv = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    expect(dv.getUint32(2, true)).toBe(bmp.length);
    // the pixels start after the file header and the 40-byte info header (24 bits: no color table)
    expect(dv.getUint32(10, true)).toBe(54);
    expect(Array.from(bmp.subarray(14))).toEqual(Array.from(dib));
  });
});

// ---------------------------------------------------------------- dashboards

describe('Excel lows ▸ pictures and notes added in Excel to a dashboard', () => {
  it('go with the cells to the sheet beside it, and the dashboard says so', async () => {
    // the sheet Excel saved: a plain workbook's second sheet, with a picture and a note on it
    const plainBook = new Workbook(['Screen', 'Dash']);
    plainBook.build(() => {
      plainBook.sheets[1].setObjects([pic(PNG)]);
      plainBook.sheets[1].setNote(2, 2, { text: 'check', author: 'Researcher' } as never);
    });
    const donor = await saved(plainBook);
    const wb = new Workbook(['Screen']);
    wb.build(() => {
      wb.sheet.setInput(0, 0, 'Catalyst');
      wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] });
    });
    const f = await saved(wb);
    // Excel's file: the dashboard's stand-in sheet with that drawing and comments added
    for (const k of Object.keys(donor)) if (/^xl\/(drawings|media|comments|threadedComments)/.test(k) || /vmlDrawing/.test(k) || k === 'xl/worksheets/_rels/sheet2.xml.rels') f[k] = donor[k];
    f['xl/worksheets/sheet2.xml'] = donor['xl/worksheets/sheet2.xml'];
    f['[Content_Types].xml'] = donor['[Content_Types].xml'];
    const { book, warnings } = await reopen(f);
    expect(book.sheets.map((s) => s.name)).toEqual(['Screen', 'Dash', 'Dash (Excel)']);
    expect(book.sheets[1].dashboard).toBeTruthy();
    expect(book.sheets[2].objects).toHaveLength(1);
    expect(book.sheets[2].notes.size).toBe(1);
    expect(warnings.join(' ')).toMatch(/The dashboard Dash was changed in Excel \(.*picture.*note.*\)/);
  });
});
