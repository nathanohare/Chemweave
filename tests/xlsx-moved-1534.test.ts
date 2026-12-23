// @vitest-environment jsdom
/**
 * Chemistry formulas whose cells a sort or a cut and paste moved in Excel, and three things Excel's own copy of a chart
 * or a formula says that were lost on opening or saving. Every file is made here: written by this program, then changed
 * as Excel changes one (a sort and a cut move the cells; the rows and the hidden names stay as they were).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { SheetChem } from '../src/sheet/sheet-chem';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps, substructureMatches } from '../src/chem/props';
import { newDashboard } from '../src/sheet/dashboard';
import { type Chart } from '../src/sheet/chart';
import { ACS_1996 } from '../src/style';

type Files = Record<string, Uint8Array>;
const plain: XlsxPictures = { async picture() { return null; } };
const text = (f: Files, k: string) => strFromU8(f[k]);
const saved = async (wb: Workbook): Promise<Files> => ({ ...unzipSync(await writeXlsx(wb, plain)) });
const reopen = (f: Files) => readXlsx(zipSync(f));
const SHEET = 'xl/worksheets/sheet1.xml';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** A sheet of these inputs, by cell name, with its chemistry worked out. */
const sheetOf = async (inputs: Record<string, string>) => {
  const wb = new Workbook(['Data']);
  const chem = new SheetChem({ ready: true, props: async (mols) => mols.map((m) => molProps(RDKit, m)), substructure: async (q, mols) => substructureMatches(RDKit, q, mols) }, (c) => structureMolfile(c, ACS_1996));
  wb.chem = chem;
  wb.build(() => { for (const [at, t] of Object.entries(inputs)) wb.sheet.setInput(Number(at.slice(1)) - 1, at.charCodeAt(0) - 65, t); });
  wb.recalc();
  await chem.settled();
  wb.recalc();
  return wb;
};
/** The file with each cell put where `to` says ("B3" to "B6"), as Excel's sort or cut and paste leaves them. */
const moved = (f: Files, to: (at: string) => string): Files => ({ ...f, [SHEET]: strToU8(text(f, SHEET).replace(/<sheetData>[\s\S]*<\/sheetData>/, (data) => {
  const rows = new Map<number, [string, string][]>();
  for (const m of data.matchAll(/<c r="([A-Z]+\d+)"(?:[^>]*\/>|[\s\S]*?<\/c>)/g)) {
    const at = to(m[1]), r = Number(at.replace(/\D/g, ''));
    rows.set(r, [...(rows.get(r) ?? []), [at, m[0].replace(`r="${m[1]}"`, `r="${at}"`)]]);
  }
  return `<sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([r, list]) => `<row r="${r}">${list.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]).join('')}</row>`).join('')}</sheetData>`;
})) });
const swapRows = (a: number, b: number) => (at: string) => at.replace(/\d+/, (r) => String(Number(r) === a ? b : Number(r) === b ? a : r));
const cut = (from: string, to: string) => (at: string) => (at === from ? to : at);
/** What a cell holds once opened, and whether the opening said a cell keeps what Excel saved. */
const opened = async (f: Files, r: number, c: number) => {
  const { book, warnings } = await reopen(f);
  return { input: book.sheet.cell(r, c)?.input, said: warnings.some((w) => w.includes('changed in another program')) };
};

/** The file as one saved before what each formula read was noted beside it. */
const older = (f: Files): Files => ({ ...f, ...Object.fromEntries(Object.keys(f).filter((k) => /^customXml\/item\d+\.xml$/.test(k)).map((k) => [k, strToU8(text(f, k).replace(/(?:"|&quot;)(?:reads|row)(?:"|&quot;):\d+,?/g, '').replace(/,\}/g, '}'))])) });

describe('A chemistry formula moved in Excel', () => {
  // (rows 2 and 4 change places by the key in column C; A3 stays; B3 and B4 are plain numbers, which the file's own part doesn't list)
  const table = () => sheetOf({ A2: '10', B2: '=SUM(A2:A3)/MW("CCO")', C2: '3', A3: '=MW("O")', B3: '7', C3: '2', A4: '5', B4: '8', C4: '1', A5: '20' });

  it('does not keep its old rows when a sort moved it with plain numbers and one chemistry cell in its block stayed', async () => {
    const wb = await table();
    // (10 + 18.015 over 46.069, from standard atomic weights: IUPAC 2021, H 1.008, C 12.011, O 15.999)
    const was = wb.sheet.value(1, 1) as number;
    expect(was).toBeCloseTo((10 + 18.015) / 46.069, 3);
    // (the rows it read are no longer together, so nothing says for sure how it moved: Excel's value, and it is said)
    const f = moved(await saved(wb), swapRows(2, 4));
    for (const file of [f, older(f)]) {
      const got = await opened(file, 3, 1);
      expect(Number(got.input)).toBeCloseTo(was, 6);
      expect(got.said).toBe(true);
    }
  });

  it('takes its row with it when a sort moved it among plain numbers', async () => {
    const wb = await sheetOf({ A2: '10', B2: '=A2*MW("CCO")', C2: '3', A3: '4', B3: '7', C3: '2', A4: '5', B4: '8', C4: '1' });
    expect(await opened(moved(await saved(wb), swapRows(2, 4)), 3, 1)).toEqual({ input: '=A4*MW("CCO")', said: false });
  });

  it('takes its row with it when a sort moved other chemistry formulas of its column too', async () => {
    const wb = await sheetOf({ A2: '10', B2: '=A2*MW("CCO")', A3: '4', B3: '=A3*MW("CCO")', A4: '5', B4: '=A4*MW("CCO")' });
    expect(await opened(moved(await saved(wb), swapRows(2, 4)), 3, 1)).toEqual({ input: '=A4*MW("CCO")', said: false });
  });

  it('keeps its single cells as well as its blocks when it was cut and pasted', async () => {
    const wb = await sheetOf({ A1: '1', A2: '2', A3: '3', B3: '=SUM(A1:A3)/MW(C3)', C3: '=IF(MW("CCO")>0,"CCO","")' });
    const f = moved(await saved(wb), cut('B3', 'B6'));
    for (const file of [f, older(f)]) expect(await opened(file, 5, 1)).toEqual({ input: '=SUM(A1:A3)/MW(C3)', said: false });
  });

  it('keeps the plain numbers it reads when it was cut and pasted', async () => {
    for (const formula of ['=SUM(A1:A3)*MW("CCO")', '=A3*MW("CCO")']) {
      const wb = await sheetOf({ A1: '1', A2: '2', A3: '3', A4: '4', A5: '5', A6: '6', B3: formula });
      const was = wb.sheet.value(2, 1) as number, f = moved(await saved(wb), cut('B3', 'B6'));
      expect(await opened(f, 5, 1), formula).toEqual({ input: formula, said: false });
      // (a file saved before that was noted: Excel's value, and it is said)
      const got = await opened(older(f), 5, 1);
      expect(Number(got.input), formula).toBeCloseTo(was, 6);
      expect(got.said, formula).toBe(true);
    }
  });

  it('keeps the value Excel shows, and says so, when its row may have been sorted away from a block above that stayed', async () => {
    // (rows 5 and 6 change places, B6 being empty: Excel's sort gives =SUM(A3:A5), a cut would leave =SUM(A2:A4))
    const wb = await sheetOf({ A2: '1', A3: '2', A4: '3', A5: 'Total', B5: '=SUM(A2:A4)*MW("CCO")', A6: 'Date' });
    const was = wb.sheet.value(4, 1) as number;
    const got = await opened(moved(await saved(wb), swapRows(5, 6)), 5, 1);
    expect(Number(got.input)).toBeCloseTo(was, 6);
    expect(got.said).toBe(true);
  });

  it('takes its row with it when a table row was put in above it and filled in Excel', async () => {
    const wb = await sheetOf({ A2: '10', B2: '=A2*MW("CCO")', A3: '4', B3: '=A3*MW("CCO")' });
    const f = moved(await saved(wb), (at) => at.replace(/3/, '4'));
    f[SHEET] = strToU8(text(f, SHEET).replace('<row r="4">', '<row r="3"><c r="A3"><v>77</v></c><c r="B3"><v>5</v></c></row><row r="4">'));
    expect(await opened(f, 3, 1)).toEqual({ input: '=A4*MW("CCO")', said: false });
  });

  it('keeps the value Excel shows, and says so, when a cell it reads was cut and pasted elsewhere', async () => {
    for (const [inputs, from, to, r] of [
      [{ A1: '5', B1: '=A1*MW("CCO")' }, 'A1', 'A5', 0],
      [{ A1: '5', B1: '=$A$1*MW("CCO")', D9: '5' }, 'A1', 'C7', 0],
      [{ A1: '5', A2: '6', B1: '=SUM(A1:A2)*MW("CCO")' }, 'A2', 'C5', 0],
      [{ A3: 'CCO', B4: '=MW(A3)' }, 'A3', 'A9', 3],
    ] as [Record<string, string>, string, string, number][]) {
      const wb = await sheetOf(inputs), was = wb.sheet.value(r, 1) as number;
      expect(was).toBeGreaterThan(40);
      const got = await opened(moved(await saved(wb), cut(from, to)), r, 1);
      expect(Number(got.input), JSON.stringify(inputs)).toBeCloseTo(was, 6);
      expect(got.said).toBe(true);
    }
  });

  it('reads the empty place of a cell cleared in Excel, or a number typed there', async () => {
    const wb = await sheetOf({ A1: '5', B1: '=A1*MW("CCO")', D9: '5' }), f = await saved(wb);
    const with1 = (cell: string) => ({ ...f, [SHEET]: strToU8(text(f, SHEET).replace(/<c r="A1"[^>]*><v>5<\/v><\/c>/, cell)) });
    expect(text(with1(''), SHEET)).not.toContain('r="A1"');
    for (const cell of ['', '<c r="A1"/>', '<c r="A1"><v>7</v></c>']) expect(await opened(with1(cell), 0, 1), cell).toEqual({ input: '=A1*MW("CCO")', said: false });
    expect(await opened(f, 0, 1)).toEqual({ input: '=A1*MW("CCO")', said: false });
  });

  it('keeps the value Excel shows when the cell it reads was cut from another sheet, or to another', async () => {
    const build = async () => {
      const wb = await sheetOf({ A1: '5', B1: '=A1*MW("CCO")', B2: '=Other!A1*MW("CCO")' });
      return wb;
    };
    const two = new Workbook(['Data', 'Other']);
    two.chem = (await build()).chem;
    two.build(() => { two.sheets[1].setInput(0, 0, '4'); two.sheets[1].setInput(5, 5, '1'); two.sheet.setInput(0, 0, '5'); two.sheet.setInput(0, 1, '=A1*MW("CCO")'); two.sheet.setInput(1, 1, '=Other!A1*MW("CCO")'); });
    two.recalc();
    await (two.chem as SheetChem).settled();
    two.recalc();
    const was = [0, 1].map((r) => two.sheet.value(r, 1) as number);
    expect(was[1]).toBeCloseTo(4 * 46.069, 1);
    const f = await saved(two), OTHER = 'xl/worksheets/sheet2.xml';
    const a1 = /<c r="A1"[^>]*><v>5<\/v><\/c>/, o1 = /<c r="A1"[^>]*><v>4<\/v><\/c>/;
    expect(text(f, SHEET)).toMatch(a1);
    expect(text(f, OTHER)).toMatch(o1);
    f[SHEET] = strToU8(text(f, SHEET).replace(a1, ''));
    f[OTHER] = strToU8(text(f, OTHER).replace(o1, '').replace(/(<c r="F6")/, '<c r="B6"><v>5</v></c><c r="C6"><v>4</v></c>$1'));
    for (const r of [0, 1]) {
      const got = await opened(f, r, 1);
      expect(Number(got.input)).toBeCloseTo(was[r], 6);
      expect(got.said).toBe(true);
    }
  });

  it('keeps the value Excel shows when only the cell it reads by a fixed row, or on another sheet, was cut', async () => {
    // (toluene less benzene is CH2: 14.027 from standard atomic weights, IUPAC 2021, H 1.008, C 12.011)
    const CH2 = 12.011 + 2 * 1.008;
    for (const [formula, from] of [['=MW(A2)-MW($A$1)', 'A1'], ['=MW(A2)-MW(A$1)', 'A1'], ['=MW(A2)-MW($A$1:$A$1)', 'A1'], ['=MW(A2)-SUM($E$1:$E$2)', 'E2']]) {
      const wb = await sheetOf({ A1: 'c1ccccc1', A2: 'Cc1ccccc1', E1: '40', E2: '38.114', B2: formula });
      const f = await saved(wb);
      expect(await opened(f, 1, 1), formula).toEqual({ input: formula, said: false });
      const got = await opened(moved(f, cut(from, 'D1')), 1, 1);
      expect(Number(got.input), formula).toBeCloseTo(CH2, 1);
      expect(got.said, formula).toBe(true);
      // (what it reads by its own row, cut as well: the same)
      expect((await opened(moved(f, (at) => (at === from ? 'D1' : at === 'A2' ? 'D2' : at)), 1, 1)).said, formula).toBe(true);
    }
  });

  it('stays a formula when a sort moved an empty cell within what it reads by fixed rows', async () => {
    // (C3 is empty: rows 3 and 4 change places, and the sum of the column is the same)
    const wb = await sheetOf({ A2: 'CCO', B2: '=MW(A2)*C2/SUM($C$2:$C$4)', C2: '3', A3: 'O', B3: '=MW(A3)*C3/SUM($C$2:$C$4)', A4: 'CO', B4: '=MW(A4)*C4/SUM($C$2:$C$4)', C4: '1' });
    const f = moved(await saved(wb), swapRows(3, 4));
    for (const r of [1, 2, 3]) expect(await opened(f, r, 1)).toEqual({ input: `=MW(A${r + 1})*C${r + 1}/SUM($C$2:$C$4)`, said: false });
    // (a constant beside the sorted rows, cut elsewhere as well: the value is kept, as the sort didn't take it)
    const both = await sheetOf({ A2: 'CCO', B2: '=MW(A2)*C2*$F$3', C2: '3', A3: 'O', B3: '=MW(A3)*C3*$F$3', C3: '4', A4: 'CO', B4: '=MW(A4)*C4*$F$3', C4: '1', F3: '7' });
    const h = moved(await saved(both), (at) => (at === 'F3' ? 'F10' : swapRows(3, 4)(at)));
    for (const r of [1, 2, 3]) expect((await opened(h, r, 1)).said).toBe(true);
    // (many formulas beside the sorted rows reading a long column of equal numbers with empty cells in it)
    const long: Record<string, string> = { D2: 'CCO' };
    for (let r = 2; r <= 301; r++) { if (r % 7) long[`C${r}`] = '1'; long[`E${r}`] = '=MW($D$2)*SUM($C$2:$C$301)'; }
    const l = await saved(await sheetOf(long)), back = await reopen(moved(l, (at) => (at[0] === 'C' ? `C${303 - Number(at.slice(1))}` : at)));
    for (const r of [1, 150, 300]) expect(back.book.sheet.cell(r, 4)?.input).toBe('=MW($D$2)*SUM($C$2:$C$301)');
    // (cut and pasted within the block it reads: still read; out of it: not)
    const sum = await saved(await sheetOf({ A1: 'CCO', E1: '1', E2: '2', B1: '=MW(A1)*SUM($E$1:$E$3)' }));
    expect((await opened(moved(sum, cut('E2', 'E3')), 0, 1)).said).toBe(false);
    expect((await opened(moved(sum, cut('E2', 'E9')), 0, 1)).said).toBe(true);
  });

  it('keeps the values Excel shows when the row of the fixed cell went elsewhere, a formula with it', async () => {
    // (molar masses from standard atomic weights, IUPAC 2021, H 1.008, C 12.011, O 15.999: ethanol, water, toluene; less 10)
    const was: Record<string, number> = { CCO: 36.069, O: 8.015, Cc1ccccc1: 82.141 };
    const at = ['CCO', 'O', 'Cc1ccccc1'];
    for (const [formula, base] of [['=MW(A2)-$C$2', '10'], ['=MW(A2)-MW($A$2)', '']] as [string, string][]) {
      const cells: Record<string, string> = base ? { C2: base } : {};
      at.forEach((smi, i) => { cells[`A${i + 2}`] = smi; cells[`B${i + 2}`] = formula.replace('(A2)', `(A${i + 2})`); });
      const wb = await sheetOf(cells), f = await saved(wb);
      // (row 2 cut and pasted to the empty row 5; and rows 2 and 3 in each other's places)
      for (const to of [swapRows(2, 5), ...(base ? [swapRows(2, 3)] : [])]) {
        const { book, warnings } = await reopen(moved(f, to));
        at.forEach((smi, i) => {
          const r = Number(to(`B${i + 2}`).slice(1)) - 1;
          expect(Number(book.sheet.cell(r, 1)?.input), `${formula} ${smi}`).toBeCloseTo(base ? was[smi] : was[smi] - was.CCO, 1);
        });
        expect(warnings.some((w) => w.includes('changed in another program'))).toBe(true);
      }
    }
    // (another cell holding the same number doesn't hide it: rows sorted, and D4 cut)
    const two = await saved(await sheetOf({ A2: 'CCO', B2: '=MW(A2)-$D$4', D2: '2', A3: 'O', B3: '=MW(A3)-$D$4', A4: 'CO', B4: '=MW(A4)-$D$4', D4: '2' }));
    for (const r of [1, 2, 3]) expect((await opened(moved(two, (c) => (c === 'D4' ? 'D9' : c[0] === 'D' ? c : swapRows(2, 4)(c))), r, 1)).said).toBe(true);
  });

  it('keeps the value Excel shows when what it reads on its own sheet stayed and the cell on the other sheet was cut', async () => {
    const one = await sheetOf({ A2: 'Cc1ccccc1' }), two = new Workbook(['Data', 'Ref']);
    two.chem = one.chem;
    two.build(() => { two.sheets[1].setInput(0, 0, 'c1ccccc1'); two.sheet.setInput(1, 0, 'Cc1ccccc1'); two.sheet.setInput(1, 1, '=MW(A2)-MW(Ref!A1)'); });
    two.recalc();
    await (two.chem as SheetChem).settled();
    two.recalc();
    const f = await saved(two), REF = 'xl/worksheets/sheet2.xml';
    expect(await opened(f, 1, 1)).toEqual({ input: '=MW(A2)-MW(Ref!A1)', said: false });
    expect(text(f, REF)).toContain('<c r="A1"');
    f[REF] = strToU8(text(f, REF).replace('<c r="A1"', '<c r="D1"'));
    const got = await opened(f, 1, 1);
    expect(Number(got.input)).toBeCloseTo(12.011 + 2 * 1.008, 1);
    expect(got.said).toBe(true);
  });

  it('stays a formula when a sort took what it reads along and its fixed cell stayed', async () => {
    const wb = await sheetOf({ A1: 'c1ccccc1', A2: 'Cc1ccccc1', B2: '=MW(A2)-MW($A$1)', A3: 'CCO', B3: '=MW(A3)-MW($A$1)', A4: 'O', B4: '=MW(A4)-MW($A$1)' });
    const f = moved(await saved(wb), swapRows(2, 4));
    expect(await opened(f, 3, 1)).toEqual({ input: '=MW(A4)-MW($A$1)', said: false });
    expect(await opened(f, 1, 1)).toEqual({ input: '=MW(A2)-MW($A$1)', said: false });
  });

  it('stays a formula when it reads no cell by a relative row', async () => {
    const wb = await sheetOf({ A1: '1', A2: '2', A3: '3', B3: '=SUM($A$1:$A$3)*MW("CCO")' });
    expect(await opened(moved(await saved(wb), cut('B3', 'B6')), 5, 1)).toEqual({ input: '=SUM($A$1:$A$3)*MW("CCO")', said: false });
  });
});

const chart = (id: number, kind: Chart['kind'], series: Chart['series']): Chart => ({ id, kind, at: { row: 0, col: 4, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none', series });
const DATA = { A1: 'Catalyst', B1: 'Yield', C1: 'Error', D1: 'Other', A2: 'Pd', B2: '1', C2: '0.1', D2: '0.3', A3: 'Ni', B3: '3', C3: '0.2', D3: '0.4' };

describe('What Excel\'s own copy says of a chart or an array', () => {
  it('error bars changed in Excel on a dashboard\'s chart are kept, on the sheet beside it', async () => {
    const wb = await sheetOf(DATA);
    wb.edit('d', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 600, kind: 'chart', x: 0, y: 0, w: 6, h: 5,
      chart: chart(601, 'column', [{ name: '=Data!$B$1', x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3', errors: { kind: 'cells', plus: '=Data!$C$2:$C$3' } }]) }] }));
    const f = await saved(wb);
    // (unchanged: the dashboard's own chart still)
    expect((await reopen(f)).book.sheets.map((x) => x.name)).toEqual(['Data', 'Dash']);
    const part = Object.keys(f).find((k) => /^xl\/charts\/chart\d+\.xml$/.test(k))!;
    const xml = text(f, part).replace(/(<c:(?:plus|minus)>.*?<c:f>)[^<]*(<\/c:f>)/gs, '$1Data!$$D$$2:$$D$$3$2');
    expect(xml).toContain('Data!$D$2:$D$3');
    const { book, warnings } = await reopen({ ...f, [part]: strToU8(xml) });
    expect(book.sheets.map((x) => x.name)).toEqual(['Data', 'Dash', 'Dash (Excel)']);
    expect(book.sheets[2].charts[0].series[0].errors?.plus).toBe('=Data!$D$2:$D$3');
    expect(warnings.join(' ')).toContain('1 chart added');
  });

  it('a box chart whose cells Excel saved as its hidden chart names keeps its labels and numbers', async () => {
    const wb = await sheetOf(DATA);
    wb.edit('c', () => wb.sheet.setCharts([chart(611, 'box', [{ name: '=Data!$B$1', x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3' }])]));
    const f = await saved(wb);
    const part = Object.keys(f).find((k) => /^xl\/charts\/chartEx\d+\.xml$/.test(k))!;
    const names: string[] = [];
    f[part] = strToU8(text(f, part).replace(/(<cx:f[^>]*>)([^<]+)<\/cx:f>/g, (_m, open: string, ref: string) => { names.push(`<definedName name="_xlchart.v1.${names.length}" hidden="1">${ref}</definedName>`); return `${open}_xlchart.v1.${names.length - 1}</cx:f>`; }));
    expect(names.length).toBeGreaterThan(1);
    // (a file Excel made itself: no part of this program's)
    for (const k of Object.keys(f)) if (k.startsWith('customXml/')) delete f[k];
    const wbx = text(f, 'xl/workbook.xml');
    f['xl/workbook.xml'] = strToU8(wbx.includes('<definedNames>') ? wbx.replace('<definedNames>', `<definedNames>${names.join('')}`) : wbx.replace('</sheets>', `</sheets><definedNames>${names.join('')}</definedNames>`));
    const { book } = await reopen(f);
    expect(book.sheet.charts[0].series[0]).toMatchObject({ x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3' });
    const again = await saved(book);
    const out = text(again, Object.keys(again).find((k) => /^xl\/charts\/chartEx\d+\.xml$/.test(k))!);
    expect(out).toContain('>Pd<');
    expect(out).not.toContain('ptCount="0"');
  });

  it('an array formula this program can\'t work out keeps its block and values on the first save', async () => {
    const f = await saved(await sheetOf({ A1: '1', C1: '1', E1: '1' }));
    // LENB is a function this program lacks: A1 fills A1:A3 in Excel
    const cells = '<row r="1"><c r="A1" cm="1"><f t="array" ref="A1:A3">LENB(C1:C3)</f><v>1</v></c><c r="C1"><v>1</v></c></row>'
      + '<row r="2"><c r="A2"><v>2</v></c><c r="C2"><v>22</v></c></row><row r="3"><c r="A3"><v>3</v></c><c r="C3"><v>333</v></c></row>';
    f[SHEET] = strToU8(text(f, SHEET).replace(/<sheetData>[\s\S]*<\/sheetData>/, `<sheetData>${cells}</sheetData>`));
    const { book } = await reopen(f);
    const again = await saved(book), out = text(again, SHEET);
    expect(out).toMatch(/<c r="A1"[^>]* cm="1"[^>]*><f t="array" ref="A1:A3">LENB\(C1:C3\)<\/f><v>1<\/v>/);
    expect(out).toMatch(/<c r="A2"[^>]*><v>2<\/v>/);
    expect(out).toMatch(/<c r="A3"[^>]*><v>3<\/v>/);
    // (and once more, opened from that)
    expect(text(await saved((await reopen(again)).book), SHEET)).toMatch(/ref="A1:A3"[\s\S]*<c r="A3"[^>]*><v>3<\/v>/);
    // (a value typed in the block here is kept, and the formula goes back in its own cell alone)
    book.edit('type', () => book.sheet.setInput(1, 0, '99'));
    const typed = text(await saved(book), SHEET);
    expect(typed).toMatch(/<c r="A2"[^>]*><v>99<\/v>/);
    expect(typed).not.toContain('A1:A3');
  });
});
