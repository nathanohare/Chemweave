// @vitest-environment jsdom
//
// What is said of cells changed in another program, by name (coordinators #2244), and the list an Advanced Filter
// left rows out of, named in an Excel file as Excel names it (#2373). The numbers are made up, not chemistry.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { molProps, substructureMatches } from '../src/chem/props';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { applyAdvancedFilter } from '../src/sheet/data-tools';
import { SheetChem } from '../src/sheet/sheet-chem';
import { structureMolfile } from '../src/sheet/structure-doc';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const SHEET = 'xl/worksheets/sheet1.xml';
const save = (wb: Workbook) => writeXlsx(wb, { async picture() { return null; } });
/** The file with its parts changed, as another program writes it. */
const changed = (bytes: Uint8Array, change: (path: string, xml: string) => string | null): Uint8Array => zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).flatMap(([p, b]) => {
  if (!/\.(?:xml|rels)$/.test(p)) return [[p, b]];
  const xml = change(p, strFromU8(b));
  return xml === null ? [] : [[p, strToU8(xml)]];
})));
/** A workbook of these inputs on a sheet called Lab data, with its chemistry worked out. */
async function chemistry(inputs: [number, number, string][]): Promise<Workbook> {
  const wb = new Workbook(['Lab data']);
  const chem = new SheetChem({ ready: true, props: async (mols) => mols.map((m) => molProps(RDKit, m)), substructure: async (q, mols) => substructureMatches(RDKit, q, mols) }, (c) => structureMolfile(c, ACS_1996));
  wb.chem = chem;
  wb.build(() => { for (const [r, c, t] of inputs) wb.sheet.setInput(r, c, t); });
  wb.recalc();
  await chem.settled();
  wb.recalc();
  return wb;
}

describe('cells changed in another program', () => {
  it('are named where a chemistry formula\'s value was typed over', async () => {
    const wb = await chemistry([[0, 0, '=MW("CCO")'], [1, 0, '=MW("CO")'], [2, 0, '=MW("O")']]);
    const typed = changed(await save(wb), (p, xml) => (p === SHEET ? xml.replace(/(<c r="A[13]"[^>]*>)<v>[^<]*<\/v>/g, '$1<v>7</v>') : xml));
    expect((await readXlsx(typed)).warnings).toEqual(['2 structure or calculated cells were changed in another program: they show what that program saved. Cells: \'Lab data\'!A1, \'Lab data\'!A3.']);
  });
  it('are named up to five, with how many more there are', async () => {
    const wb = await chemistry(Array.from({ length: 8 }, (_, r): [number, number, string] => [r, 0, '=MW("CCO")']));
    const typed = changed(await save(wb), (p, xml) => (p === SHEET ? xml.replace(/(<c r="A\d"[^>]*>)<v>[^<]*<\/v>/g, '$1<v>7</v>') : xml));
    expect((await readXlsx(typed)).warnings.join(' ')).toContain("Cells: 'Lab data'!A1, 'Lab data'!A2, 'Lab data'!A3, 'Lab data'!A4, 'Lab data'!A5 and 3 more.");
  });
  it('are not named by a place that another saved cell is in now', async () => {
    const wb = await chemistry([[0, 0, '=MW("CCO")'], [1, 0, '=MW("CO")'], [2, 0, '=MW("O")'], [3, 0, '=MW("CCCO")']]);
    // (the order turned round, and the value then in A4 typed over)
    const sorted = changed(await save(wb), (p, xml) => { if (p !== SHEET) return xml; const v = [...xml.matchAll(/<c r="A(\d)"[^>]*><v>([^<]*)</g)].map((m) => m[2]); return xml.replace(/(<c r="A(\d)"[^>]*><v>)[^<]*/g, (_t, a, n) => a + (n === '4' ? '7' : v[4 - Number(n)])); });
    const { book, warnings } = await readXlsx(sorted);
    expect(book.sheet.cell(0, 0)?.input).toBe('=MW("CCCO")');
    expect(warnings.join(' ')).toContain('1 structure or calculated cell was changed in another program: it shows what that program saved.');
    expect(warnings.join(' ')).not.toContain('Cell:');
  });
  it('are named with the formula where one it reads was cut and pasted elsewhere', async () => {
    const wb = await chemistry([[0, 0, '5'], [0, 1, '=A1*MW("CCO")'], [2, 1, '=MW("CO")']]);
    const cut = changed(await save(wb), (p, xml) => (p === SHEET ? xml.replace(/<c r="A1"([^>]*)>(.*?)<\/c>/, '').replace('</sheetData>', '<row r="9"><c r="A9"><v>5</v></c></row></sheetData>') : xml));
    const { book, warnings } = await readXlsx(cut);
    expect(book.sheet.cell(0, 1)?.input).not.toContain('MW');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^1 chemistry formula reads a cell that was moved or changed in another program: its cell shows the value that program saved/);
    expect(warnings[0]).toMatch(/'Lab data'!B1 \(=A1\*MW\("CCO"\)\)\.$/);
  });
});

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const marks = (s: Sheet) => [...s.hiddenRows].sort(([a], [b]) => a - b);
/** A list of 1 to 5 under a heading in column A with 3 or more left in it, its criteria in column C, and a SUBTOTAL(9) in E1. */
function list(): Workbook {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('fill', () => {
    ['mL', '1', '2', '3', '4', '5'].forEach((t, r) => s.setInput(r, 0, t));
    s.setInput(0, 2, 'mL'); s.setInput(1, 2, '>=3'); s.setInput(0, 4, '=SUBTOTAL(9,A2:A6)');
  });
  wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 0), criteria: R(0, 2, 1, 2) } as never); });
  return wb;
}
const namesOf = (bytes: Uint8Array) => [...strFromU8(unzipSync(bytes)['xl/workbook.xml']).matchAll(/<definedName name="_xlnm\._FilterDatabase"([^>]*)>([^<]*)</g)].map((m) => [m[1].trim(), m[2]]);

/** The file as Excel writes it with `n` rows put in at a row (counted from 1). */
const rowsIn = (bytes: Uint8Array, at: number, n: number, attrs = '') => {
  const down = (r: number) => (r >= at ? r + n : r);
  const added = attrs ? Array.from({ length: n }, (_, i) => `<row r="${at + i}" ${attrs}/>`).join('') : '';
  return changed(bytes, (p, xml) => (p === SHEET ? xml.replace(/<row r="(\d+)"/g, (_t, r) => `${+r === at ? added : ''}<row r="${down(+r)}"`).replace(/<c r="([A-Z]+)(\d+)"/g, (_t, c, r) => `<c r="${c}${down(+r)}"`)
    : p === 'xl/workbook.xml' ? xml.replace(/<definedName [^>]*>[^<]*</g, (t) => t.replace(/\$(\d+)/g, (_x, r) => `$${down(+r)}`)) : xml));
};

describe('the list an Advanced Filter left rows out of', () => {
  it('has Excel\'s name in the file, which tells its rows in a file without this program\'s own part', async () => {
    const wb = list();
    const bytes = await save(wb);
    expect(namesOf(bytes)).toEqual([['localSheetId="0" hidden="1"', 'Sheet1!$A$1:$A$6']]);
    const { book } = await readXlsx(changed(bytes, (p, xml) => (p.startsWith('customXml/') ? null : p === 'xl/_rels/workbook.xml.rels' ? xml.replace(/<Relationship [^>]*customXml[^>]*\/>/g, '') : xml)));
    expect(marks(book.sheet)).toEqual([[1, 'filter'], [2, 'filter']]);
    expect(book.sheet.value(0, 4)).toBe(12);
    // (and a name of Excel's own is not a name of the workbook's here)
    expect(book.names).toEqual([]);
    expect(namesOf(await save(book))).toHaveLength(1);
  });
  it('leaves the rows hidden by hand in it as they are when the file is opened here again', async () => {
    const wb = list();
    wb.edit('Hide', () => { wb.sheet.setRowHidden(4, true); wb.sheet.setRowHidden(8, true); });
    const bytes = await save(wb), was = marks(wb.sheet);
    expect(was).toEqual([[1, 'filter'], [2, 'filter'], [4, true], [8, true]]);
    expect(marks((await readXlsx(bytes)).book.sheet)).toEqual(was);
  });
  it('has the one name of the AutoFilter where the sheet has one', async () => {
    const wb = list(), s = wb.sheet;
    wb.edit('Filter', () => s.setFilter({ range: R(0, 0, 5, 0), conditions: {} }));
    wb.edit('Hide', () => s.setRowHidden(1, true, 'filter'));
    expect(namesOf(await save(wb))).toHaveLength(1);
  });
  it('is that list, whatever stands beside it and in whatever order it was typed', async () => {
    const wb = new Workbook(), s = wb.sheet;
    // (criteria typed first, in the columns before the list, and a title right over the list)
    wb.edit('fill', () => {
      s.setInput(0, 0, 'mL'); s.setInput(1, 0, '>=3'); s.setInput(2, 0, 'note');
      ['Volumes', 'mL', '1', '2', '3', '4'].forEach((t, r) => { s.setInput(r, 2, t); s.setInput(r, 3, t); });
    });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(1, 2, 5, 3), criteria: R(0, 0, 1, 0) } as never); });
    expect(namesOf(await save(wb))[0][1]).toBe('Sheet1!$C$2:$D$6');
    // (it moves with its cells, and Undo takes it back)
    wb.edit('Insert Rows', () => s.insertRows(0, 1));
    expect(namesOf(await save(wb))[0][1]).toBe('Sheet1!$C$3:$D$7');
    wb.undo(); wb.undo();
    expect(s.advancedList).toBeNull();
    expect(namesOf(await save(wb))).toEqual([]);
  });
  it('and its rows hidden by hand stay so when a row was put in or taken out in Excel', async () => {
    const wb = list();
    wb.edit('Hide', () => { wb.sheet.setRowHidden(4, true); wb.sheet.setRowHidden(5, true); });
    const bytes = await save(wb);
    // (rows from the fifth on, one further down, in the sheet and in every name)
    const down = (n: number) => (n >= 5 ? n + 1 : n);
    const put = changed(bytes, (p, xml) => (p === SHEET ? xml.replace(/<row r="(\d+)"/g, (_t, n) => `<row r="${down(+n)}"`).replace(/<c r="([A-Z]+)(\d+)"/g, (_t, c, n) => `<c r="${c}${down(+n)}"`)
      : p === 'xl/workbook.xml' ? xml.replace(/<definedName [^>]*>[^<]*</g, (t) => t.replace(/\$(\d+)/g, (_x, n) => `$${down(+n)}`)) : xml));
    expect(marks((await readXlsx(put)).book.sheet)).toEqual([[1, 'filter'], [2, 'filter'], [5, true], [6, true]]);
  });
  it('has its name beside a table with filter buttons', async () => {
    const wb = list(), s = wb.sheet;
    wb.edit('Table', () => {
      ['g', '1', '2'].forEach((t, r) => s.setInput(r, 6, t));
      s.setTables([{ id: 1, name: 'Table1', range: R(0, 6, 2, 6), style: 'light', headerRow: true, totals: {}, totalsRow: false } as never]);
      s.setFilter({ range: R(0, 6, 2, 6), conditions: {} });
    });
    const bytes = await save(wb);
    expect(namesOf(bytes).map((x) => x[1])).toEqual(['Sheet1!$A$1:$A$6']);
    expect(marks((await readXlsx(bytes)).book.sheet)).toEqual([[1, 'filter'], [2, 'filter']]);
  });
  it('and all rows hidden in it are another filter\'s where one was put on it in Excel meanwhile', async () => {
    const wb = list();
    wb.edit('Hide', () => wb.sheet.setRowHidden(4, true));
    // (a filter for 2 and 5: the rows of 1, 3 and 4 are left out)
    const other = changed(await save(wb), (p, xml) => (p === SHEET ? xml.replace(/<row r="(\d+)"([^>]*)>/g, (_t, r, a) => `<row r="${r}"${a.replace(' hidden="1"', '')}${['2', '4', '5'].includes(r) ? ' hidden="1"' : ''}>`) : xml));
    expect(marks((await readXlsx(other)).book.sheet)).toEqual([[1, 'filter'], [3, 'filter'], [4, 'filter']]);
  });
  it('and a long run of its rows hidden by hand stays so with rows put in within it', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('fill', () => { s.setInput(0, 0, 'mL'); for (let r = 1; r <= 100; r++) s.setInput(r, 0, String(r)); s.setInput(0, 2, 'mL'); s.setInput(1, 2, '>=3'); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 100, 0), criteria: R(0, 2, 1, 2) } as never); });
    wb.edit('Hide', () => { for (let r = 10; r < 80; r++) s.setRowHidden(r, true); });
    const got = marks((await readXlsx(rowsIn(await save(wb), 41, 3, 'hidden="1"'))).book.sheet);
    expect([got.length, got.filter(([, by]) => by === 'filter').map(([r]) => r)]).toEqual([75, [1, 2]]);
  });
  it('is read quickly from a file that names every row of a sheet', async () => {
    const { runNow } = await import('../src/io/xlsx-relocate');
    let asked = 0;
    expect(runNow([0, 1048575], [1, 2, 4], { row: (r) => { asked++; return r; }, col: (c) => c }, true)).toEqual([1, 2, 4]);
    expect(asked).toBeLessThan(5);
  });
});

describe('chemistry formulas in a sheet with rows hidden by hand in an Advanced Filter\'s list', () => {
  it('are not looked for where only the listed hidden rows went', async () => {
    const { gridOf, gridNameXml, readGridName } = await import('../src/io/xlsx-relocate');
    const grid = gridOf({ name: 'S', id: 1, defs: [], chemCols: [], cells: [], leftOut: [[1, 2]], handHidden: [[4, 4]], advanced: R(0, 0, 5, 0) } as never, 'S')!;
    expect([grid.rows, grid.aside]).toEqual([[0, 1, 2, 4, 5], [0, 4, 5]]);
    const text = />([^<]*)</.exec(gridNameXml(grid, 'S', 0))![1];
    // (two rows put in over row 5: the row hidden by hand is known, and nothing is guessed from it)
    const m = readGridName(text.replace('$5:$5', '$7:$7').replace('$6:$6', '$8:$8'), grid);
    expect([m.rowKept!(4), m.row(4), m.row(9)]).toEqual([6, 4, 9]);
    // (a row 0 is no place)
    expect(readGridName(text.replace('$5:$5', '$0:$0'), grid).rowKept!(4)).toBe(4);
  });
  it('are not named by the place of another cell when rows were put in over them', async () => {
    const wb = await chemistry([[2, 0, '=MW("CCO")'], [3, 0, '=MW("CO")'], [4, 0, '=MW("O")']]);
    const bytes = rowsIn(changed(await save(wb), (p, xml) => (p === SHEET ? xml.replace(/(<c r="A4"[^>]*>)<v>[^<]*<\/v>/, '$1<v>7</v>') : xml)), 1, 2);
    const said = (await readXlsx(bytes)).warnings.join(' ');
    expect(said).toContain('1 structure or calculated cell was changed in another program');
    expect(said).not.toContain("'Lab data'!A4");
  });
});
