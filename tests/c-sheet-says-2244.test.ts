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

describe('cells changed in another program, with rows put in', () => {
  it('are not named by the place of another cell when rows were put in over them', async () => {
    const wb = await chemistry([[2, 0, '=MW("CCO")'], [3, 0, '=MW("CO")'], [4, 0, '=MW("O")']]);
    const bytes = rowsIn(changed(await save(wb), (p, xml) => (p === SHEET ? xml.replace(/(<c r="A4"[^>]*>)<v>[^<]*<\/v>/, '$1<v>7</v>') : xml)), 1, 2);
    const said = (await readXlsx(bytes)).warnings.join(' ');
    expect(said).toContain('1 structure or calculated cell was changed in another program');
    expect(said).not.toContain("'Lab data'!A4");
  });
});
