// @vitest-environment jsdom
// Spreadsheet: SORTBY over whole columns of two sheets, a formula with @ before IFERROR after a save, and typing a data
// validation alert still asks about when another workbook comes to the front (coordinators #2855, #2760).
// (made-up numbers; the workbooks are made here)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { newValidation } from '../src/sheet/validation';
import { Workbook } from '../src/sheet/workbook';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import type { SheetModeHost } from '../src/ui/sheet-mode';
import type { Tab } from '../src/workspace';
import { rig, settleFrames, stubBrowser, type Rig } from './review-batch12-harness';

const pictures: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };

describe('SORTBY over whole columns of two sheets', () => {
  const book = () => {
    const wb = new Workbook(['Data', 'Keys']);
    const [data, keys] = wb.sheets;
    ['a', 'b', 'c', 'd'].forEach((v, i) => data.typeInput(i, 0, v));
    [3, 1].forEach((v, i) => keys.typeInput(i, 0, String(v)));
    return { wb, data, keys };
  };
  it('takes no longer for each key with a value at the foot of the sheet', () => {
    const { wb, data } = book();
    data.typeInput(1_048_575, 0, 'foot');
    const s = wb.sheets[1];
    const time = (keys: number) => { const t = performance.now(); expect(wb.formulaAt(s, `=ROWS(SORTBY(Data!A:A,${Array.from({ length: keys }, () => 'Keys!A:A,1').join(',')}))`, { row: 5, col: 5 }, 5, 5)).toBe(1_048_576); return performance.now() - t; };
    time(1);
    // (each took over a second and a half, 64 of them more than a minute and a half)
    expect(time(64)).toBeLessThan(6000);
  }, 60_000);
  it('keeps the rows past every key in their order, after the ones sorted', () => {
    const { wb, keys } = book();
    const at = (f: string) => wb.formulaAt(keys, f, { row: 5, col: 5 }, 5, 5);
    const sorted = (by: string) => at(`=TEXTJOIN(",",TRUE,SORTBY(Data!A:A,${by}))`);
    expect(sorted('Keys!A:A,1')).toBe('b,a,c,d');
    expect(sorted('Keys!A:A,-1')).toBe('a,b,c,d');
    // (a key with a value for every empty row too: 0 goes before 1 and 3, after them the other way round)
    expect(sorted('Keys!A:A*1,1')).toBe('c,d,b,a');
    expect(sorted('Keys!A:A*1,-1')).toBe('a,b,c,d');
    expect(at('=TEXTJOIN(",",TRUE,SORTBY(Data!A1:A4,{2;1;2;1},-1,{1;2;3;4},-1))')).toBe('c,a,d,b');
    expect(at('=TEXTJOIN(",",TRUE,SORTBY({"p","q","r"},{3,1,2}))')).toBe('q,r,p');
    expect(String((at('=SORTBY(Data!A1:A4,{1;2;3})') as { code?: string }).code)).toBe('#VALUE!');
  });
});

describe('@ before a function that can give a block, saved in an Excel file and opened again', () => {
  it('gives the same answer', async () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.setNames([{ name: 'data', formula: '=S!$A$1:$A$3' }]);
    [1, 2, 4].forEach((v, i) => s.typeInput(i, 0, String(v)));
    const all = ['@IFERROR(A1:A3,0)', '@IFNA(A1:A3,0)', '@IF(TRUE,IFERROR(A1:A3,0))', '@IFERROR(IF(TRUE,A1:A3),0)', '@(IFERROR(A1:A3,0))', '@IFERROR(data,0)', '@IFERROR(IFNA(A1:A3,0),0)', '@INDEX(A1:A3,0)', '@OFFSET(A1,0,0,3)', '@INDIRECT("A1:A3")', '@IF(TRUE,A1:A3)', 'IFERROR(@A1:A3,0)', '@{5,6;7,8}', '@LINEST(A1:A3)', '@XLOOKUP(2,A1:A3,A1:B3)', 'SUM(IFERROR(A1:A3,0))'];
    // (each in row 2, where @ on cells takes the 2 and @ on an array its first value, 1)
    all.forEach((f, i) => s.typeInput(1, i + 1, `=${f}`));
    wb.recalc();
    const was = all.map((_, i) => s.value(1, i + 1));
    expect(was[0]).toBe(1);
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    book.recalc();
    expect(all.map((f, i) => `${f} ${String(book.sheets[0].value(1, i + 1))}`)).toEqual(all.map((f, i) => `${f} ${String(was[i])}`));
  });
});

describe('typing a data validation alert asks about when another workbook comes to the front', () => {
  // (jsdom's dialogs don't open)
  beforeEach(() => { stubBrowser(); Object.assign(HTMLDialogElement.prototype, { showModal(this: HTMLDialogElement) { this.open = true; }, close(this: HTMLDialogElement) { this.open = false; } }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  /** Two workbooks in tabs, 50 typed in A1 of the first (which takes 1 to 10), and the second then shown. */
  const setUp = (open = true, window = false) => {
    let other = new Workbook(['Other']);
    let g!: Rig, showing!: Tab, first!: Tab;
    const show = (t: Tab) => { showing = t; g.mode.show(t); settleFrames(); };
    const host: Partial<SheetModeHost> = { showTab: (t) => { if (!open) return null; const was = showing; show(t); return () => show(was); } };
    g = rig(['Sheet1', 'Sheet2'], host);
    // (or another window of the same workbook)
    if (window) other = g.wb;
    const second = { book: other } as unknown as Tab;
    first = g.mode.tab!;
    showing = first;
    g.wb.edit('rules', () => g.wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 0, c2: 0 }], { kind: 'whole', op: 'between', value1: '1', value2: '10', alertStyle: 'warning' })]));
    g.mode.view.selectCell(0, 0);
    if (window) { show(second); g.mode.view.selectCell(4, 2); show(first); }
    g.mode.view.editCell('50');
    show(second);
    const answer = async (label: string) => {
      const b = [...document.querySelectorAll<HTMLButtonElement>('dialog.sh-alert button')].find((x) => x.textContent === label)!;
      b.click();
      await new Promise((r) => setTimeout(r, 0));
      settleFrames();
    };
    return { g, other, answer, showing: () => showing, first, second };
  };
  it('goes into its own cell with Keep Value, and the other workbook shows still', async () => {
    const t = setUp();
    expect(t.g.mode.typingHeld()).toBe(true);
    await t.answer('Keep Value');
    expect(t.g.wb.sheets[0].value(0, 0)).toBe(50);
    expect(t.other.sheet.value(0, 0)).toBeNull();
    expect(t.showing()).toBe(t.second);
    expect(t.g.mode.typingHeld()).toBe(false);
    t.g.wb.undo();
    expect(t.g.wb.sheets[0].value(0, 0)).toBeNull();
  }, 60_000);
  it('is typed on in its own cell with Retry', async () => {
    const t = setUp();
    await t.answer('Retry');
    expect(t.showing()).toBe(t.first);
    expect(t.g.mode.view.editing).toMatchObject({ r: 0, c: 0 });
    expect(t.g.mode.view.input.value).toBe('50');
  }, 60_000);
  it('goes into the cell of the window it was typed in, with another window of the workbook showing', async () => {
    const t = setUp(true, true);
    await t.answer('Keep Value');
    expect([t.g.wb.sheet.value(0, 0), t.g.wb.sheet.value(4, 2)]).toEqual([50, null]);
    expect(t.showing()).toBe(t.second);
    expect(t.g.mode.view.sel.active).toMatchObject({ r: 4, c: 2 });
  }, 60_000);
  it('is said to be lost once its sheet is deleted, the tab showing left as it is', async () => {
    const t = setUp();
    t.g.wb.edit('Delete Sheet', () => t.g.wb.removeSheet(t.g.wb.sheets[0]));
    await t.answer('Keep Value');
    expect(t.g.flashes.join()).toContain('sheet was deleted');
    expect(t.showing()).toBe(t.second);
  }, 60_000);
  it('is dropped with Cancel, the other workbook showing', async () => {
    const t = setUp();
    await t.answer('Cancel');
    expect(t.showing()).toBe(t.second);
    expect(t.g.wb.sheets[0].value(0, 0)).toBeNull();
    expect(t.g.flashes).toEqual([]);
  }, 60_000);
  it('is said to be lost once its workbook is closed', async () => {
    const t = setUp(false);
    await t.answer('Keep Value');
    expect(t.g.flashes.join()).toContain('not kept');
  }, 60_000);
  it('holds the tab where it is when another tab is clicked', () => {
    const src = readFileSync('src/main.ts', 'utf8'), from = src.indexOf('function showTab(t: Tab): void {');
    const body = src.slice(src.indexOf('{', from) + 1, src.indexOf('\n}\n', from)).replace(' as SheetMode | undefined', '');
    const run = (waits: boolean) => {
      const done: string[] = [], a = { mode: 'sheet' }, b = { mode: 'document' };
      new Function('t', 'splitState', 'setSplitSide', 'ws', 'sheetMode', body)(b, () => null, () => {}, { active: a, typingWaits: waits, activate: () => done.push('shown') }, { commitTyping: () => done.push('put in') });
      return done;
    };
    expect(run(true)).toEqual(['put in']);
    expect(run(false)).toEqual(['put in', 'shown']);
  });
});
