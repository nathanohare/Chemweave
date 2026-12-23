// @vitest-environment jsdom
//
// Defined names whose references have parts with no $: as in Excel, those count from the cell using the name. An .xlsx file
// has them as cell A1 reads them, going round the sheet's edges (=Sheet1!XFD1 is the cell to the left). Made-up numbers only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { isError } from '../src/sheet/values';
import { listItems, newValidation } from '../src/sheet/validation';
import { MAX_ROWS } from '../src/sheet/refs';
import { sourceRange } from '../src/sheet/pivot-sheet';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });

/** Numbers 1, 2, 3… down column A and 10, 20, 30… down column B. */
const book = (names: Record<string, string>, change?: (s: Sheet) => void): Workbook => {
  const wb = new Workbook();
  wb.edit('t', () => {
    for (let r = 0; r < 6; r++) { wb.sheet.setInput(r, 0, String(r + 1)); wb.sheet.setInput(r, 1, String((r + 1) * 10)); }
    wb.setNames(Object.entries(names).map(([name, formula]) => ({ name, formula })));
    change?.(wb.sheet);
  });
  return wb;
};
const shows = (s: Sheet, r: number, c: number) => { const v = s.value(r, c); return isError(v) ? v.code : v; };
const down = (s: Sheet, c: number, rows: number[]) => rows.map((r) => shows(s, r, c));
const put = (wb: Workbook, cells: [number, number, string][]) => wb.edit('t', () => { for (const [r, c, t] of cells) wb.sheet.setInput(r, c, t); });

describe('Names with relative references ▸ in formulas', () => {
  it('stand for the cells each formula counts to, round the sheet\'s edges', () => {
    const wb = book({ Same: '=Sheet1!$A1', Left: '=Sheet1!XFD1', Above: '=Sheet1!A1048576', Fixed: '=Sheet1!$A$1' });
    put(wb, [[1, 2, '=Same*100'], [4, 2, '=Same*100'], [2, 2, '=Left+1'], [3, 2, '=Above'], [5, 2, '=Fixed']]);
    expect(down(wb.sheet, 2, [1, 4, 2, 3, 5])).toEqual([200, 500, 31, 31, 1]);
  });

  it('work through other names, LAMBDA names, ROW and OFFSET, and SUMIF\'s sum range', () => {
    const wb = book({ Same: '=Sheet1!$A1', Twice: '=Same*2', Plus: '=LAMBDA(x,x+Sheet1!$A1)', SoFar: '=Sheet1!$A$1:$A1', Tens: '=Sheet1!$B$1' });
    put(wb, [[0, 3, '=Twice'], [3, 3, '=Twice'], [2, 3, '=Plus(100)'], [4, 3, '=ROW(Same)'], [5, 3, '=OFFSET(Same,-1,0)']]);
    put(wb, [[3, 4, '=SUM(SoFar)'], [2, 4, '=SUMIF(SoFar,">1",Tens)']]);
    expect(down(wb.sheet, 3, [0, 3, 2, 4, 5])).toEqual([2, 8, 103, 5, 5]);
    expect(down(wb.sheet, 4, [3, 2])).toEqual([10, 50]);
  });

  it('are worked out again when their own cells change, and after the formulas they read', () => {
    const wb = book({ Left: '=Sheet1!XFD1', Next: '=Twice', Twice: '=Sheet1!B1*2', SoFar: '=Sheet1!$A$1:$A1', Tens: '=Sheet1!$B$1' });
    // (D1 reads C1 through a name, and C1 a formula to its right in the order cells are typed)
    put(wb, [[0, 3, '=Left+1'], [0, 2, '=Next'], [2, 4, '=SUMIF(SoFar,">1",Tens)'], [3, 2, '=D4'], [3, 3, '=Left']]);
    expect([shows(wb.sheet, 0, 3), shows(wb.sheet, 3, 3)]).toEqual(['#CIRC!', '#CIRC!']);
    put(wb, [[0, 2, '=A1*7'], [2, 1, '1000'], [3, 3, '']]);
    expect([shows(wb.sheet, 0, 3), shows(wb.sheet, 2, 4)]).toEqual([8, 1020]);
    put(wb, [[0, 0, '5']]);
    expect(shows(wb.sheet, 0, 3)).toBe(36);
  });

  it('a list for data validation follows its cell', () => {
    const wb = book({ Pair: '=Sheet1!$A1:$B1' });
    const v = newValidation([{ r1: 0, c1: 3, r2: 5, c2: 3 }], { kind: 'list', value1: '=Pair' } as never);
    wb.edit('t', () => wb.sheet.setValidations([v]));
    const list = (r: number) => listItems(v, wb.sheet, wb.validationHost(wb.sheet), r, 3);
    expect([list(0), list(2)]).toEqual([['1', '10'], ['3', '30']]);
  });
});

describe('Names with relative references ▸ when cells move', () => {
  const formulas = (wb: Workbook) => Object.fromEntries(wb.names.map((n) => [n.name, n.formula]));

  it('only their parts with $ follow rows put in or taken out, as in Excel', () => {
    const names = { Row: '=Sheet1!$A3', Col: '=Sheet1!C$3', Both: '=Sheet1!$C$3', SoFar: '=Sheet1!$A$3:$A3' };
    const wb = book(names, (s) => s.setInput(3, 3, '=Row'));
    wb.edit('t', () => wb.sheet.insertRows(1, 1));
    expect(formulas(wb)).toEqual({ Row: '=Sheet1!$A3', Col: '=Sheet1!C$4', Both: '=Sheet1!$C$4', SoFar: '=Sheet1!$A$4:$A3' });
    // (the formula, now in row 5, still counts two rows down)
    expect(shows(wb.sheet, 4, 3)).toBe(6);
    wb.undo();
    expect(formulas(wb)).toEqual(names);
    wb.edit('t', () => wb.sheet.deleteRows(1, 3));
    expect(formulas(wb)).toEqual({ Row: '=Sheet1!$A3', Col: '=Sheet1!#REF!', Both: '=Sheet1!#REF!', SoFar: '=Sheet1!$A$2:$A3' });
    wb.undo();
    // (a block's fixed last row taken out: the block ends above it, and the next row isn't added)
    wb.edit('t', () => { wb.setNames([{ name: 'Down', formula: '=Sheet1!$A1:$A$5' }]); wb.sheet.setInput(0, 4, '=SUM(Down)'); });
    wb.edit('t', () => wb.sheet.deleteRows(4, 1));
    expect([formulas(wb).Down, shows(wb.sheet, 0, 4)]).toEqual(['=Sheet1!$A1:$A$4', 10]);
    wb.undo();
    wb.undo();
    wb.edit('t', () => wb.sheet.insertCols(0, 1));
    expect(formulas(wb)).toEqual({ Row: '=Sheet1!$B3', Col: '=Sheet1!C$3', Both: '=Sheet1!$D$3', SoFar: '=Sheet1!$B$3:$B3' });
  });

  it('cut and paste leaves them, and takes fixed ones along', () => {
    const wb = book({ Row: '=Sheet1!$A3', Both: '=Sheet1!$A$3' });
    wb.edit('t', () => wb.sheet.move({ r1: 2, c1: 0, r2: 2, c2: 0 }, { row: 8, col: 4 }));
    expect(formulas(wb)).toEqual({ Row: '=Sheet1!$A3', Both: '=Sheet1!$E$9' });
    // (a whole column takes along the names that mean it in every row)
    wb.undo();
    wb.edit('t', () => wb.sheet.move({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { row: 0, col: 6 }));
    expect(formulas(wb)).toEqual({ Row: '=Sheet1!$G3', Both: '=Sheet1!$G$3' });
  });

  it('a PivotTable refuses one as its source and says why; a fixed one is read as before', () => {
    const wb = book({ Runs: '=Sheet1!A1:B4', Fixed: '=Sheet1!$A$1:$B$4' });
    expect(sourceRange(wb, 'Runs', wb.sheet)).toBe('The name Runs has references without $, so it isn\'t one block of cells. Add the $ in Name Manager.');
    expect(sourceRange(wb, 'Fixed', wb.sheet)).toMatchObject({ range: { r1: 0, c1: 0, r2: 3, c2: 1 } });
  });

  it('a running total by name reads its column once, not once for each row', () => {
    const wb = book({ SoFar: '=Sheet1!$A$1:$A1' });
    wb.edit('t', () => { for (let r = 0; r < 300; r++) { wb.sheet.setInput(r, 0, '1'); wb.sheet.setInput(r, 2, '=SUM(SoFar)'); } });
    const read = vi.spyOn(wb as never as { formulaValue(): unknown }, 'formulaValue');
    wb.edit('t', () => wb.sheet.setInput(0, 0, '2'));
    expect(shows(wb.sheet, 299, 2)).toBe(301);
    expect(read.mock.calls.length).toBeLessThan(3000);
  });

  it('Solver\'s own names follow their cells whether or not they were typed with $', () => {
    const wb = book({ solver_adj: '=Sheet1!A3:A4', solver_rate: '=Sheet1!A3' });
    wb.edit('t', () => wb.sheet.insertRows(0, 1));
    expect(formulas(wb)).toEqual({ solver_adj: '=Sheet1!A4:A5', solver_rate: '=Sheet1!A3' });
  });
});

describe('Names with relative references ▸ in .xlsx files', () => {
  const part = 'xl/workbook.xml';
  /** A saved file, with its names written as another program would and without Chemweave's own part. */
  const file = async (wb: Workbook, names?: string, own = false) => {
    const f = unzipSync(await writeXlsx(wb, { box: () => ({ width: 1, height: 1 }), picture: async () => null } as never));
    if (names) f[part] = strToU8(strFromU8(f[part]).replace(/<definedNames>.*<\/definedNames>/, `<definedNames>${names}</definedNames>`));
    if (!own) for (const k of Object.keys(f)) if (k.startsWith('customXml/')) delete f[k];
    return zipSync(f);
  };

  it('are read as Excel means them and saved as they were', async () => {
    const wb = book({ Left: '=Sheet1!$A$1' }, (s) => { s.setInput(2, 2, '=Left*2'); s.setInput(4, 2, '=Left*2'); });
    const { book: got, warnings } = await readXlsx(await file(wb, '<definedName name="Left">Sheet1!XFD1</definedName>'));
    expect(down(got.sheet, 2, [2, 4])).toEqual([60, 100]);
    expect(warnings.join(' ')).not.toContain('without $');
    expect(strFromU8(unzipSync(await file(got))[part])).toContain('<definedName name="Left">Sheet1!XFD1</definedName>');
  });

  it('a workbook Chemweave saved when it read them as fixed cells says that they changed, once', async () => {
    const wb = book({ Rate: '=Sheet1!A1' }, (s) => s.setInput(2, 2, '=Rate'));
    const now = unzipSync(await file(wb, undefined, true));
    const model = Object.keys(now).find((k) => /customXml\/item1\.xml$/.test(k))!;
    expect((await readXlsx(zipSync(now))).warnings.join(' ')).not.toContain('without $');
    now[model] = strToU8(strFromU8(now[model]).replace(/,(?:"|&quot;)relativeNames(?:"|&quot;):true/, ''));
    expect((await readXlsx(zipSync(now))).warnings.join(' ')).toContain('Rate has references without $, which now depend on the cell using the name, as in Excel.');
  });
});

describe('Names with relative references ▸ Name Manager', () => {
  beforeEach(() => {
    stubBrowser();
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { settleFrames(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

  it('shows and takes them as the active cell reads them, and works their value out there', () => {
    const r = rig();
    r.wb.edit('t', () => { for (let i = 0; i < 6; i++) r.wb.sheet.setInput(i, 0, String(i + 1)); r.wb.setNames([{ name: 'Same', formula: '=Sheet1!$A1' }]); });
    r.priv.view.select({ r1: 3, c1: 2, r2: 3, c2: 2 }, { r: 3, c: 2 });
    r.priv.formulas.nameManager();
    const row = document.querySelector<HTMLElement>('.nm-wrap tbody tr')!;
    expect([...row.children].slice(0, 3).map((x) => x.textContent)).toEqual(['Same', '4', '=Sheet1!$A4']);
    row.dispatchEvent(new MouseEvent('dblclick'));
    const box = [...document.querySelectorAll<HTMLInputElement>('.nm-edit input')].at(-1)!;
    expect(box.value).toBe('=Sheet1!$A4');
    box.value = '=Sheet1!B3';
    document.querySelector<HTMLFormElement>('.nm-edit form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    // (one row up and one column left of C4)
    expect(r.wb.names[0].formula).toBe('=Sheet1!XFD1048576');
  });
});
