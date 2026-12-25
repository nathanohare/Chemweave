// @vitest-environment jsdom
//
// Excel files with many large array formulas over the same cells (in a file of its own, as the code before it runs for very long on this one).
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Package, REL } from '../src/io/ooxml';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { blockFinder, keptBlockCells } from '../src/io/xlsx-cached';
import { colName, keyOf } from '../src/sheet/refs';
import { CellError } from '../src/sheet/values';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** A file with one sheet, Data, as Excel writes one. */
function excelFile(sheet: string, more?: (pkg: Package) => void): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`);
  more?.(pkg);
  return pkg.build();
}

describe('array formulas in a file', () => {
  it('dozens of large array formulas over the same cells are read without a long wait', async () => {
    // (each starts inside the one before it: none has room for its two million cells)
    const over = Array.from({ length: 60 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><f t="array" ref="A${i + 1}:B${i + 1_000_000}">1+1</f><v>2</v></c></row>`).join('');
    const start = performance.now();
    const first = (await readXlsx(excelFile(`<sheetData>${over}</sheetData>`))).book;
    expect(performance.now() - start).toBeLessThan(15000);
    expect(first.sheet.spillOwner.size).toBeLessThan(4_000_000);
  }, 60000);
  it('thousands of array formulas, each with something in the way of its last cell, stop being looked through at a limit', async () => {
    const rows = Array.from({ length: 5000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><f t="array" ref="A${i + 1}:ALL${i + 1}">1+1</f><v>2</v></c><c r="ALL${i + 1}"><f>1</f><v>1</v></c></row>`).join('');
    const { sheet } = (await readXlsx(excelFile(`<sheetData>${rows}</sheetData>`))).book;
    sheet.wb.recalc();
    const said = Array.from({ length: 5000 }, (_, i) => { const v = sheet.value(i, 0); return v instanceof CellError ? `${v.code} ${v.detail}` : String(v); });
    expect(said.every((x) => x.startsWith('#SPILL!'))).toBe(true);
    expect(said.filter((x) => x.includes('in the way')).length).toBeLessThan(4500);
    expect(said.filter((x) => x.includes('fills too many cells')).length).toBeGreaterThan(500);
    expect(sheet.spillOwner.size).toBe(0);
  }, 60000);
  it('thousands of array formulas that can\'t be worked out here stop being looked through at a limit when the file is saved', async () => {
    // (each with something in the way of its last cell: 5,000 blocks of 8,000 cells)
    const end = colName(7999);
    const rows = Array.from({ length: 5000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="str"><f t="array" ref="A${i + 1}:${end}${i + 1}">NOTHERE(1)</f><v>x</v></c><c r="${end}${i + 1}"><f>1</f><v>1</v></c></row>`).join('');
    const { sheet } = (await readXlsx(excelFile(`<sheetData>${rows}</sheetData>`))).book;
    const find = blockFinder(), get = sheet.cells.get.bind(sheet.cells);
    let looked = 0;
    sheet.cells.get = (k) => { looked++; return get(k); };
    const found = Array.from({ length: 5000 }, (_, i) => find(sheet, keyOf(i, 0)));
    expect(found.every((R) => R === null)).toBe(true);
    expect(looked).toBeLessThan(25_000_000);
  }, 60000);
  it('and the values kept for blocks over one another stop at a limit when the file is read', async () => {
    // (each formula's block holds the values of all the rows below it)
    const rows = Array.from({ length: 6000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="str"><f t="array" ref="A${i + 1}:B6000">NOTHERE(1)</f><v>x</v></c><c r="B${i + 1}"><v>${i}</v></c></row>`).join('');
    const { sheet } = (await readXlsx(excelFile(`<sheetData>${rows}</sheetData>`))).book;
    let kept = 0;
    for (let i = 0; i < 6000; i++) kept += keptBlockCells(sheet, keyOf(i, 0)).length;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(3_000_000);
  }, 60000);
  it('large arrays on many sheets are counted together, those past the limit by their columns', async () => {
    // (80 sheets whose 1 array covers the whole column: 65,536 bands of 16 rows each, 5.2 million in all; the last ones are listed by their columns instead, so none is missed)
    const sheet = '<sheetData><row r="1"><c r="A1"><f t="array" ref="A1:A1048576">NOTHERE(1)</f><v>1</v></c></row><row r="2"><c r="A2"><v>7</v></c></row></sheetData>';
    const { book } = await readXlsx(excelFile(sheet, (pkg) => {
      const more = Array.from({ length: 79 }, (_, i) => i + 2);
      for (const n of more) { pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, `worksheets/sheet${n}.xml`); pkg.add(`xl/worksheets/sheet${n}.xml`, `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`); }
      pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/>${more.map((n) => `<sheet name="S${n}" sheetId="${n}" r:id="rId${n}"/>`).join('')}</sheets></workbook>`);
    }));
    // (a cell in a block looked for holds what the formula put there, not a typed 7)
    const typed = book.sheets.map((s) => !!s.cells.get(keyOf(1, 0))?.input);
    expect([typed[0], typed[79]]).toEqual([false, false]);
  }, 60000);
  it('an array formula that can\'t be worked out here still goes back over its block with its values', async () => {
    const file = excelFile('<sheetData><row r="1"><c r="A1"><f t="array" ref="A1:A2">NOTHERE(1)</f><v>3</v></c></row><row r="2"><c r="A2"><v>4</v></c></row></sheetData>');
    const saved = await writeXlsx((await readXlsx(file)).book, { box: () => ({ w: 60, h: 40 }), picture: async () => null });
    const xml = strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml']);
    expect(xml).toMatch(/ref="A1:A2"/);
    expect(xml).toMatch(/<c r="A2"[^>]*><v>4<\/v>/);
  });
});
