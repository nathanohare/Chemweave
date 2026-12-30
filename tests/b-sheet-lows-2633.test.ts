// @vitest-environment jsdom
//
// Small spreadsheet and Excel file fixes (coordinators #2633, #2221, and the lows of #2748 and #2747): rules kept beside
// Excel's copy of a workbook, cells cut and moved, names, copying, printing, Go To Special and Solver.
// The numbers are made up, or worked out in the comments.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { makeStructure, Workbook, type Sheet } from '../src/sheet/workbook';
import { keyOf, type Range } from '../src/sheet/refs';
import { newCondFormat, seenCondFormatId } from '../src/sheet/conditional';
import { newValidation, seenValidationId } from '../src/sheet/validation';
import { newObjectId, seenObjectId } from '../src/sheet/sheet-objects';
import { lambdaFinder, type DefinedName } from '../src/sheet/names';
import { readFileFormula } from '../src/sheet/array-formulas';
import { fillsOnSpill } from '../src/sheet/spill-guard';
import { goToSpecial } from '../src/sheet/data-tools';
import { buildProblem } from '../src/sheet/solver-sheet';
import { defaultModel } from '../src/sheet/solver';
import { CellError } from '../src/sheet/values';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const R = (r1: number, c1: number, r2: number, c2: number): Range => ({ r1, c1, r2, c2 });
const code = (v: unknown) => (v instanceof CellError ? v.code : v);
const PICTURES: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const put = (s: Sheet, cells: Record<string, string>) => { for (const [at, v] of Object.entries(cells)) s.setInput(Number(at.slice(1)) - 1, at.charCodeAt(0) - 65, v); };
/** Ethane, drawn. */
const ethane = () => { const d = new Doc(); d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 10); d.addBond(a.id, b.id); }); return d.contents(); };
const drawing = () => makeStructure(ethane());
/** A file with the texts of some of its parts changed. */
const changed = (bytes: Uint8Array, f: (path: string, text: string) => string): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([p, b]) => [p, /\.(?:xml|rels)$/.test(p) ? strToU8(f(p, strFromU8(b))) : b])));

describe('a damaged rule in the part Chemweave keeps', () => {
  const q = '&quot;';
  it('conditional formatting: the rules after it stay in their order', async () => {
    const wb = new Workbook(), s = wb.sheet, look = { bold: true };
    wb.build(() => {
      s.setInput(0, 0, '5');
      s.setCondFormats([{ kind: 'cells', op: 'gt', value: 1, look }, { kind: 'duplicates', look }, { kind: 'cells', op: 'lt', value: 9, look }].map((rule, i) => ({ id: i + 1, ranges: [R(0, 0, 3, 0)], rule })) as never);
    });
    // (the second is in Chemweave's part alone, as one that reads a structure is, and the first is damaged there)
    const file = changed(await writeXlsx(wb, PICTURES), (p, xml) => (p.startsWith('customXml/')
      ? xml.replace(`${q}condFormats${q}:[`, `${q}cfLeftOut${q}:[2],${q}condFormats${q}:[`).replace(`${q}op${q}:${q}gt${q}`, `${q}op${q}:${q}made up${q}`)
      : xml.replace(/<cfRule type="duplicateValues"[^>]*?(?:\/>|>.*?<\/cfRule>)/s, '')));
    expect((await readXlsx(file)).book.sheet.condFormats.map((x) => x.rule.kind)).toEqual(['cells', 'duplicates', 'cells']);
  });
  it('Data Validation: the rules after it stay in their order', async () => {
    const wb = new Workbook(), s = wb.sheet;
    const rule = (id: number, value1: string) => ({ id, ranges: [R(0, 0, 3, 0)], kind: 'whole', op: 'greaterThan', value1 });
    wb.build(() => { s.setInput(0, 0, '5'); s.setValidations([rule(3, '100')] as never); });
    // (two kept in Chemweave's part alone, before the one Excel has: the first is damaged)
    const kept = JSON.stringify([{ ...rule(1, '1'), kind: 'made up' }, rule(2, '10')]).replace(/"/g, q);
    const file = changed(await writeXlsx(wb, PICTURES), (p, xml) => (p.startsWith('customXml/') ? xml.replace(`${q}cells${q}:[`, `${q}validationsLeftOut${q}:${kept},${q}validationsLeftOutAt${q}:[0,1],${q}cells${q}:[`) : xml));
    expect((await readXlsx(file)).book.sheet.validations.map((v) => v.value1)).toEqual(['10', '100']);
  });
  it('ids at the end of the whole numbers do not give two new rules one id', () => {
    seenCondFormatId(2 ** 53 - 2); seenValidationId(2 ** 53 - 2); seenObjectId(1e308);
    expect(newObjectId()).not.toBe(newObjectId());
    const cf = [1, 2, 3].map(() => newCondFormat([R(0, 0, 0, 0)], { kind: 'duplicates', look: {} } as never).id);
    const dv = [1, 2, 3].map(() => newValidation([R(0, 0, 0, 0)], { kind: 'whole', op: 'greaterThan', value1: '1' } as never).id);
    expect([new Set(cf).size, new Set(dv).size]).toEqual([3, 3]);
  });
});

describe('Excel files', () => {
  it('a sheet whose name is changed for Excel keeps the fitted height of a row with a structure', async () => {
    const heights = async (name: string) => {
      const wb = new Workbook([name]), s = wb.sheet;
      wb.build(() => { s.setStructure(1, 0, ethane()); s.setInput(1, 1, `='${name}'!C5`); s.setFittedRow(1, 300); });
      const xml = strFromU8(unzipSync(await writeXlsx(wb, PICTURES))['xl/worksheets/sheet1.xml']);
      return /<row r="2"[^>]* ht="([\d.]+)"/.exec(xml)?.[1];
    };
    // 300 pixels at 96 to the inch are 225 points
    expect([await heights('Good'), await heights('bad/name')]).toEqual(['225', '225']);
  });
  it('a sheet\'s own function named as one of Excel\'s keeps its call', () => {
    expect(readFileFormula('Data!ANCHORARRAY(A1)+Data!SINGLE(A1)+\'My data\'!SINGLE(A1)')).toBe('=Data!ANCHORARRAY(A1)+Data!SINGLE(A1)+\'My data\'!SINGLE(A1)');
    expect(readFileFormula('SINGLE(A1)+ANCHORARRAY(A1)')).toBe('=SINGLE(A1)+ANCHORARRAY(A1)');
    expect(readFileFormula('SUM(_xlfn.ANCHORARRAY(Data!A1))+_xlfn.SINGLE(A1:A3)')).toBe('=SUM(Data!A1#)+@(A1:A3)');
  });
  it('a sheet\'s own function named ANCHORARRAY stays one however often the file is saved, beside a formula with A1#', async () => {
    let wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.build(() => { wb.setNames([{ name: 'ANCHORARRAY', formula: '=LAMBDA(x,x+1)', sheet: s }]); put(s, { A1: '4', B1: '=SEQUENCE(2)', D1: '=SUM(B1#)', E1: '=ANCHORARRAY(A1)', F1: '=SUM(ANCHORARRAY(INDEX(A1:A2,1)))' }); });
    for (let i = 0; i < 3; i++) {
      wb = (await readXlsx(changed(await writeXlsx(wb, PICTURES), (p, xml) => (/customXml|chemweave/i.test(p) ? '' : xml)))).book;
      expect([3, 4, 5].map((c) => wb.sheet.cell(0, c)?.input), `save ${i + 1}`).toEqual(['=SUM(B1#)', '=ANCHORARRAY(A1)', '=SUM(ANCHORARRAY(INDEX(A1:A2,1)))']);
    }
  });
  it('sheets numbered again in a file whose properties are damaged are told by their names', async () => {
    const wb = new Workbook(['Data', 'More']);
    wb.build(() => { wb.sheets[0].setColDef(1, { formula: '=A1*2', firstRow: 0 }); wb.sheets.forEach((s, i) => s.setInput(0, 0, String(i + 1))); });
    const file = changed(await writeXlsx(wb, PICTURES), (p, xml) => (p === 'docProps/app.xml' ? '<Properties' : p === 'xl/workbook.xml'
      ? xml.replace(/<definedNames>.*<\/definedNames>/s, '').replace(/sheetId="(\d+)"/g, (_, n: string) => `sheetId="${3 - Number(n)}"`) : xml));
    const got = (await readXlsx(file)).book;
    expect(got.sheets.map((s) => [s.name, s.colDefs.size])).toEqual([['Data', 1], ['More', 0]]);
  });
});

/** The spreadsheet window with a clipboard. */
const clipboard = () => { let held: Record<string, string> = {}; return rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; }, readCells: async () => held }); };

describe('cells cut and put somewhere else', () => {
  const cutTo = async (setup: (s: Sheet) => void, from: Range, at: { r: number; c: number }) => {
    const { mode, wb, flashes } = clipboard(), s = wb.sheet;
    wb.edit('t', () => setup(s));
    mode.view.select(from, { r: from.r1, c: from.c1 });
    await mode.copy(true);
    mode.view.select(R(at.r, at.c, at.r, at.c), at);
    await mode.paste(null);
    return { s, flashes };
  };
  it('a data table is not put over its own input cell', async () => {
    const { s, flashes } = await cutTo((x) => {
      put(x, { E3: '1', B1: '=E3*2', A2: '1', A3: '2', A4: '3' });
      x.setDataTables([{ ref: R(1, 1, 3, 1), colInput: '=$E$3' }]);
    }, R(0, 0, 3, 1), { r: 0, c: 3 });
    expect(flashes.at(-1)).toMatch(/data table tries its values in E3/);
    expect([s.dataTables[0].ref, s.cell(2, 4)?.input]).toEqual([R(1, 1, 3, 1), '1']);
  });
  it('a table put on the first cell of a merged block unmerges it', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { put(s, { A1: 'x', B1: 'y', A2: '1', B2: '2', A3: '3', B3: '4' }); s.setTables([{ id: 1, name: 'T', range: R(0, 0, 2, 1), header: true, totals: false, columns: [] }] as never); s.setMerges([R(5, 3, 6, 4)]); });
    wb.edit('move', () => { s.move(R(0, 0, 2, 1), { row: 3, col: 2 }); });
    expect([s.tables[0].range, s.merges]).toEqual([R(3, 2, 5, 3), []]);
  });
});

describe('names', () => {
  it('a function named after another one keeps its calls when it is renamed', () => {
    const { mode, wb } = rig(), s = wb.sheet;
    wb.edit('t', () => { wb.setNames([{ name: 'Fn', formula: '=LAMBDA(x,x+1)' }, { name: 'Alias', formula: '=Fn' }]); s.setInput(0, 0, '=Alias(2)'); });
    const was = wb.names[1], formulas = priv(priv(mode).formulas);
    formulas.saveNames(wb, 'Rename', [wb.names[0], { ...was, name: 'Other' }], [{ from: 'Alias', to: 'Other', was }]);
    expect([s.cell(0, 0)?.input, s.values.get(keyOf(0, 0))]).toEqual(['=Other(2)', 3]);
  });
  it('one spelled like a built-in function leaves the built-in one\'s calls alone', () => {
    const { mode, wb } = rig(), s = wb.sheet;
    wb.edit('t', () => { wb.setNames([{ name: 'Twice', formula: '=LAMBDA(x,x*2)' }, { name: 'SUM', formula: '=Twice', sheet: s }]); put(s, { A1: '=SUM(10)', A2: `=${s.name}!SUM(10)`, A3: '=SUM(SUM)' }); });
    const was = wb.names[1], formulas = priv(priv(mode).formulas);
    formulas.saveNames(wb, 'Rename', [wb.names[0], { ...was, name: 'MyTotal' }], [{ from: 'SUM', to: 'MyTotal', was }]);
    expect([0, 1, 2].map((r) => s.cell(r, 0)?.input)).toEqual(['=SUM(10)', `=${s.name}!MyTotal(10)`, '=SUM(MyTotal)']);
  });
  it('named after one another in a long chain are told from functions quickly', () => {
    const chain = (end: string): DefinedName[] => Array.from({ length: 3000 }, (_, i) => ({ name: `N_${i}`, formula: i < 2999 ? `=N_${i + 1}` : end }));
    const from = performance.now();
    for (const [end, all] of [['=LAMBDA(x,x+1)', true], ['=5', false], ['=N_0', false], ['=Gone', false]] as const) {
      const list = chain(end), isLambda = lambdaFinder(list);
      expect(list.map(isLambda).every((x) => x === all), end).toBe(true);
    }
    expect(performance.now() - from).toBeLessThan(4000);
  });
  it('many formulas moved to another sheet of a workbook of many names keep them, quickly', () => {
    const wb = new Workbook(['A', 'B']), [a, b] = wb.sheets, N = 7000;
    wb.edit('t', () => {
      wb.setNames([...Array.from({ length: N }, (_, i) => ({ name: `Name_${i}`, formula: `=${i}` })), { name: 'Name_7', formula: '=70', sheet: b }]);
      for (let r = 0; r < N; r++) a.setInput(r, 0, `=Name_${r}+Name_${N - 1 - r}+Name_${(r + 9) % N}+Name_${(r + 99) % N}`);
    });
    const from = performance.now();
    wb.edit('move', () => { a.moveTo(R(0, 0, N - 1, 0), b, { row: 0, col: 0 }); });
    expect(b.cell(7, 0)?.input).toBe(`=A!Name_7+Name_${N - 8}+Name_16+Name_106`);
    expect(b.cell(8, 0)?.input).toBe(`=Name_8+Name_${N - 9}+Name_17+Name_107`);
    expect(performance.now() - from).toBeLessThan(6000);
  });
});

describe('copying, printing and the panel', () => {
  it('whole columns take their only merged block with them', async () => {
    const { mode, wb } = clipboard(), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, 'x'); s.setMerges([R(0, 0, 0, 1)]); });
    mode.view.select(R(0, 0, 1048575, 1), { r: 0, c: 0 });
    await mode.copy(false);
    mode.view.select(R(0, 6, 0, 6), { r: 0, c: 6 });
    await mode.paste(null);
    expect([s.cell(0, 6)?.input, s.merges]).toEqual(['x', [R(0, 0, 0, 1), R(0, 6, 0, 7)]]);
    // (and on as many whole columns, where they go in once)
    mode.view.select(R(0, 9, 1048575, 10), { r: 0, c: 9 });
    await mode.paste(null);
    expect([s.cell(0, 9)?.input, s.cell(0, 10)?.input, s.merges.at(-1)]).toEqual(['x', undefined, R(0, 9, 0, 10)]);
  });
  it('text that goes on over the next page keeps its own formatting there', () => {
    const { mode, wb } = rig(), s = wb.sheet;
    wb.edit('t', () => {
      s.setInput(0, 0, 'a long text that runs on over the cells beside it and over the end of the page '.repeat(3));
      s.setCell(0, 4, { style: { bold: true, italic: true, color: '#ff0000', fill: '#ffff00' } });
      s.setInput(5, 8, 'end');
      s.setPageSetup({ ...(s.pageSetup ?? {}), colBreaks: [4] } as never);
    });
    const page = document.createElement('div');
    page.innerHTML = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[1];
    const cell = page.querySelector<HTMLElement>('.sp-run')!.closest('td')!;
    // (the fill of the cell stays, as in the grid)
    expect([cell.style.fontWeight, cell.style.fontStyle, cell.style.color, !!cell.style.background]).toEqual(['', '', '', true]);
  });
  it('the Format box keeps the focus when a structure\'s properties come in', () => {
    const { mode, wb } = rig(), s = wb.sheet, chem = priv(mode).chem;
    vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} addPath() {} arc() {} rect() {} });
    wb.edit('t', () => { s.setCell(0, 0, { structure: drawing() }); });
    mode.view.select(R(0, 0, 0, 0), { r: 0, c: 0 });
    chem.structure = () => new CellError('#BUSY!', 'busy');
    mode.renderPanel(); settleFrames();
    const box = () => priv(mode).panel.querySelector('.cp-format') as HTMLElement;
    box().focus();
    // (typed, and not put in yet)
    const typed = box() as HTMLInputElement;
    typed.value = '0.000'; typed.setSelectionRange(1, 1);
    chem.structure = () => ({ formula: 'X', mw: 1, exact: 1, charge: 0, smiles: 'CC', inchikey: '', clogp: 1, tpsa: 0, hbd: 0, hba: 0, rotb: 0, logs: 0, tb: 0, tm: 0, pka: null, pkah: null }); // made-up answer: no value is checked
    mode.renderPanel();
    expect(priv(mode).panel.querySelectorAll('.cp-add').length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(box());
    const now = box() as HTMLInputElement;
    expect([now.value, now.selectionStart]).toEqual(['0.000', 1]);
    now.blur();
    expect(s.styleAt(0, 0)?.numFmt).toBe('0.000');
  });
});

describe('structures filled beside arrays', () => {
  it('thousands of blocks beside thousands of arrays are checked quickly', () => {
    const wb = new Workbook(), s = wb.sheet, FILLS = 20000, ARRAYS = 5000;
    wb.edit('t', () => { s.setInput(0, 0, 'x'); s.setStructure(4, 19, ethane()); });
    for (let i = 0; i < ARRAYS; i++) { const r = i * 3; s.spills.set(keyOf(r, 20), R(r, 20, r + 1, 20)); s.spillOwner.set(keyOf(r + 1, 20), keyOf(r, 20)); }
    const fills = Array.from({ length: FILLS }, (_, i) => ({ src: R(i, 19, i, 19), dst: R(i, 19, i, 20) })).filter((_, i) => i !== 3); // (not over the array's own formula)
    const from = performance.now(), hits = fillsOnSpill(s, fills, false);
    // row 5 is the second row of the array from U4
    expect(hits.flatMap((h, i) => (h ? [[i, h.from.row]] : []))).toEqual([[3, 3]]);
    expect(performance.now() - from).toBeLessThan(5000);
  });
});

describe('formulas, Go To Special and Solver', () => {
  const names = (s: Sheet, kind: 'precedents' | 'dependents', at: Range) => goToSpecial(s, at, { r: at.r1, c: at.c1 }, { kind });
  it('Precedents and Dependents follow a named range in SUMIF', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => {
      wb.setNames([{ name: 'Tested', formula: '=Sheet1!$A$1:$A$5' }, { name: 'Start', formula: '=Sheet1!$C$1' }]);
      put(s, { A1: '1', B1: '1', C1: '1', C5: '1', E1: '=SUMIF(Tested,">0",B1)', E2: '=SUMIF(A1:A5,">0",IF(A1,Start,Start))' });
    });
    expect(names(s, 'precedents', R(0, 4, 0, 4))).toContainEqual(R(0, 0, 4, 1));
    // B5 is added by the first formula, C5 by the second
    expect([names(s, 'dependents', R(4, 1, 4, 1)), names(s, 'dependents', R(4, 2, 4, 2))]).toEqual([[R(0, 4, 0, 4)], [R(1, 4, 1, 4)]]);
  });
  it('Precedents of a large selection with few cells in it are found', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { put(s, { A1: '=C5' }); s.setInput(799999, 25, '1'); });
    expect(names(s, 'precedents', R(0, 0, 799999, 25))).toEqual([R(4, 2, 4, 2)]);
  });
  it('INDEX gives the column past the last cell in use of whole rows worked out', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { put(s, { A1: '5', A2: '6', A5: '=SUM(INDEX(1:2+1,0,100))', A6: '=SUM(INDEX(1:2+1,0,1))' }); });
    // each empty cell and 1 is 1, twice; 5 + 1 and 6 + 1 are 13
    expect([s.values.get(keyOf(4, 0)), s.values.get(keyOf(5, 0))]).toEqual([2, 13]);
  });
  it('MEDIAN of tens of millions of numbers is an error, not a stall, and of five million is not', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { put(s, { A1: `=LET(s,SEQUENCE(1000000),MEDIAN(${Array.from({ length: 40 }, () => 's').join()}))`, A2: '=LET(s,SEQUENCE(1000000),MEDIAN(s,s,s,s,s))' }); });
    // (five million, as five whole columns can hold, are still put in order: the middle of 1 to 1,000,000)
    expect([code(s.values.get(keyOf(0, 0))), s.values.get(keyOf(1, 0))]).toEqual(['#NUM!', 500000.5]);
  });
  it('Solver takes no result of a data table, and no structure, as a variable cell', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => {
      put(s, { E3: '1', B1: '=E3*2', A2: '1', A3: '2', C1: '=B2+D1' });
      s.setDataTables([{ ref: R(1, 1, 2, 1), colInput: '=$E$3' }]);
      s.setCell(0, 3, { structure: drawing() });
    });
    const said = (vars: string) => buildProblem(wb, s, { ...defaultModel(), objective: '=$C$1', vars });
    expect([said('=$B$2'), said('=$D$1')]).toEqual([
      'Variable cell B2 is a result of a data table: variable cells must hold numbers (or be empty).',
      'Variable cell D1 holds a structure: variable cells must hold numbers (or be empty).',
    ]);
  });
});

