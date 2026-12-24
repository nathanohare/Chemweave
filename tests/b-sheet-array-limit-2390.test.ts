// @vitest-environment jsdom
//
// Excel files with many large array formulas over the same cells (in a file of its own, as the code before it runs for very long on this one).
import { describe, expect, it } from 'vitest';
import { Package, REL } from '../src/io/ooxml';
import { readXlsx } from '../src/io/xlsx';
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
});
