// @vitest-environment jsdom
//
// Review 5.6, sheets and files (lows): a LET name that stands for another name in SUMIF, subtotal
// rows labeled in another language, the Query Editor's Item list while a file is read, and Copy as
// SVG of an SVG picture with a border. The numbers are made-up data, not chemistry.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { documentPictureSvgToShare, drawingSvg } from '../src/io/clipboard';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { addSubtotals, removeSubtotals } from '../src/sheet/outline';
import { parseRange } from '../src/sheet/refs';
import { CellError } from '../src/sheet/values';
import { Workbook, type ChemHost } from '../src/sheet/workbook';
import { type SheetQueries, rememberFile } from '../src/ui/sheet-query-ui';
import { ToolWindow } from '../src/ui/tool-window';
import type { Query } from '../src/sheet/query';
import { rig, stubBrowser } from './review-batch12-harness';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const SLOW = 30_000;
const R = (a: string) => parseRange(a)!;
const fill = (wb: Workbook, rows: (string | null)[][]) => wb.edit('data', () => rows.forEach((row, r) => row.forEach((v, c) => { if (v !== null) wb.sheet.setInput(r, c, v); })));
const inputs = (wb: Workbook, rows: number, cols: number) => Array.from({ length: rows }, (_x, r) => Array.from({ length: cols }, (_y, c) => wb.sheet.cell(r, c)?.input ?? ''));

describe('SUMIF with a LET name that stands for another name', () => {
  // A1:A3 are 1, so the sum of B1:B3 is 10 + 20 + 40 = 70 (one cell alone would be 10), and the average 70/3
  const book = (formula: string) => {
    const wb = new Workbook();
    wb.edit('names', () => wb.setNames([{ name: 'Amt', formula: 'Sheet1!$B$1' }, { name: 'Pay', formula: 'Amt' }]));
    fill(wb, [['1', '10', formula], ['1', '20'], ['1', '40']]);
    return wb;
  };
  it.each([
    ['a defined name', '=LET(x,Amt,SUMIF(A1:A3,1,x))', 70],
    ['a defined name for a defined name', '=LET(x,Pay,SUMIF(A1:A3,1,x))', 70],
    ['an earlier LET name', '=LET(x,B1,y,x,SUMIF(A1:A3,1,y))', 70],
    ['an outer LET name', '=LET(x,Amt,LET(y,x,SUMIF(A1:A3,1,y)))', 70],
    ['a LET name that hides a defined one', '=LET(Amt,B2,y,Amt,SUMIF(A1:A2,1,y))', 60],
    ['a LAMBDA called with a cell', '=LAMBDA(x,SUMIF(A1:A3,1,x))(B1)', 70],
    ['a LAMBDA called with a name', '=LAMBDA(n,x,SUMIF(A1:A3,n,x))(1,Amt)', 70],
    ['a LAMBDA inside LET, called with its name', '=LET(y,B1,LAMBDA(x,SUMIF(A1:A3,1,x))(y))', 70],
    ['AVERAGEIF', '=LET(x,Amt,AVERAGEIF(A1:A3,1,x))', 70 / 3],
  ])('adds the whole range from %s', (_what, formula, sum) => {
    expect(book(formula).sheet.value(0, 2)).toBeCloseTo(sum, 10);
  });

  it.each(['=LET(x,Amt,SUMIF(A1:A3,1,x))', '=LAMBDA(x,SUMIF(A1:A3,1,x))(B1)', '=LAMBDA(n,x,SUMIF(A1:A3,n,x))(1,Amt)', '=LET(y,B1,LAMBDA(x,SUMIF(A1:A3,1,x))(y))'])('is worked out again when a cell further down the range changes: %s', (formula) => {
    const wb = book(formula);
    wb.edit('type', () => wb.sheet.setInput(2, 1, '50'));
    expect(wb.sheet.value(0, 2)).toBe(80);
  });

  it('still takes a LET name for a worked-out value as that one value', () => {
    // (a name hidden by a plain value stands for no cell: only the first cell is matched)
    expect(book('=LET(Amt,5,x,Amt,SUMIF(A1:A3,1,x))').sheet.value(0, 2)).not.toBe(70);
  });
});

describe('subtotal rows labeled in another language', () => {
  // as German Excel writes them: the Grand Total's block leaves out the last group's total row
  const german = [
    ['Solvent', 'Volume'],
    ['Water', '1'], ['Water', '2'], ['Water Ergebnis', '=SUBTOTAL(9,B2:B3)'],
    ['Toluene', '4'], ['Toluene Ergebnis', '=SUBTOTAL(9,B5:B5)'],
    ['Gesamtergebnis', '=SUBTOTAL(9,B2:B5)'],
  ];
  /** The outline Excel makes with them: the data two levels deep, the groups' totals one, the Grand Total none. */
  const outline = (wb: Workbook, levels: number[]) => wb.edit('outline', () => levels.forEach((l, i) => wb.sheet.setRowLevel(i + 1, l)));
  const LEVELS = [2, 2, 1, 2, 1, 0];
  const plain = [['Solvent', 'Volume'], ['Water', '1'], ['Water', '2'], ['Toluene', '4']];

  it('go with Remove All', () => {
    const wb = new Workbook();
    fill(wb, german);
    outline(wb, LEVELS);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:B7')));
    expect(inputs(wb, 5, 2)).toEqual([...plain, ['', '']]);
  });

  it('go with Remove All when they are above their rows', () => {
    const wb = new Workbook();
    fill(wb, [['Solvent', 'Volume'], ['Gesamtergebnis', '=SUBTOTAL(9,B4:B7)'], ['Water Ergebnis', '=SUBTOTAL(9,B4:B5)'], ['Water', '1'], ['Water', '2'], ['Toluene Ergebnis', '=SUBTOTAL(9,B7)'], ['Toluene', '4']]);
    outline(wb, [0, 1, 2, 2, 1, 2]);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:B7')));
    expect(inputs(wb, 5, 2)).toEqual([...plain, ['', '']]);
  });

  it('are replaced by Subtotal, not joined by a second set', () => {
    const wb = new Workbook();
    fill(wb, german);
    outline(wb, LEVELS);
    wb.edit('Subtotal', () => { expect(typeof addSubtotals(wb.sheet, R('A1:B7'), { by: 0, fn: 9, cols: [1], replace: true })).toBe('object'); });
    expect(inputs(wb, 8, 1).flat()).toEqual(['Solvent', 'Water', 'Water', 'Water Total', 'Toluene', 'Toluene Total', 'Grand Total', '']);
    expect(wb.sheet.value(6, 1)).toBe(7);
  });

  it.each([
    ['a number beside it', ['Water', '3', '=SUBTOTAL(9,C2:C3)']],
    ['a second text', ['Water', 'pure', '=SUBTOTAL(9,C2:C3)']],
    ['another column added up', ['Water', null, '=SUBTOTAL(9,B2:B3)']],
    ['rows further up', ['Water', null, '=SUBTOTAL(9,C2:C2)']],
    ['more in the formula', ['Water', null, '=SUBTOTAL(9,C2:C3)/2']],
    ['the header added up too', ['Water', null, '=SUBTOTAL(9,C1:C3)']],
    ['no label', [null, null, '=SUBTOTAL(9,C2:C3)']],
    ['a number for a label', ['12', null, '=SUBTOTAL(9,C2:C3)']],
  ])('are not taken for a row of data with a SUBTOTAL in it: %s', (_what, row) => {
    const wb = new Workbook();
    fill(wb, [['Solvent', 'Volume', 'Mass'], ['Water', '1', '1'], ['Water', '2', '2'], row]);
    outline(wb, [1, 1, 0]);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:C4')));
    expect(inputs(wb, 4, 3)[3]).toEqual(row.map((v) => v ?? ''));
  });

  it.each([
    ['its rows are not grouped under it', [0, 0, 0], null],
    ['something stands beside the table in its row', [1, 1, 0], 'Keep this row'],
  ])('are not taken for a total typed by hand: %s', (_what, levels, beside) => {
    const wb = new Workbook();
    fill(wb, [['Solvent', 'Volume'], ['Water', '1'], ['Water', '2'], ['Sum so far', '=SUBTOTAL(9,B2:B3)', null, null, beside]]);
    outline(wb, levels);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:B4')));
    expect(inputs(wb, 4, 2)[3]).toEqual(['Sum so far', '=SUBTOTAL(9,B2:B3)']);
  });

  it('go though a note stands beside the table in their rows', () => {
    const wb = new Workbook();
    fill(wb, german);
    wb.edit('notes', () => { wb.sheet.setInput(3, 4, 'checked'); wb.sheet.setInput(6, 4, 'checked too'); });
    outline(wb, LEVELS);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:B7')));
    expect(inputs(wb, 5, 2)).toEqual([...plain, ['', '']]);
  });

  it('are not taken for two totals typed by hand with notes beside them and no Grand Total', () => {
    const wb = new Workbook();
    const rows = [['Solvent', 'Volume'], ['Water', '1'], ['Sum one', '=SUBTOTAL(9,B2:B2)'], ['Toluene', '4'], ['Sum two', '=SUBTOTAL(9,B4:B4)']];
    fill(wb, rows);
    wb.edit('notes', () => { wb.sheet.setInput(2, 4, 'keep'); wb.sheet.setInput(4, 4, 'keep'); });
    outline(wb, [1, 0, 1, 0]);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:B5')));
    expect(inputs(wb, 5, 2)).toEqual(rows);
  });

  it.each([
    ['its own sheet', 'Sheet1!', true], ['its own sheet in quotes', "'Sheet1'!", true], ['another sheet', 'Other!', false],
  ])('are known when the formula names %s', (_what, sheet, goes) => {
    const wb = new Workbook(['Sheet1', 'Other']);
    fill(wb, german.map((row) => row.map((v) => v.replace('(9,', `(9,${sheet}`))));
    outline(wb, LEVELS);
    wb.edit('Remove All', () => removeSubtotals(wb.sheet, R('A1:B7')));
    expect(inputs(wb, 7, 2)[3][0]).toBe(goes ? 'Toluene' : 'Water Ergebnis');
  });

  it('go with Remove All after the book is saved as .xlsx and opened again', async () => {
    const wb = new Workbook();
    fill(wb, german);
    outline(wb, LEVELS);
    const again = (await readXlsx(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }))).book;
    again.edit('Remove All', () => removeSubtotals(again.sheet, R('A1:B7')));
    expect(inputs(again, 5, 2)).toEqual([...plain, ['', '']]);
  });
});

describe('the Query Editor while another item is read', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => {
    ToolWindow.open?.close();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
  const grid = () => ToolWindow.open!.d.querySelector('.qe-grid')!.textContent!;
  const until = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); expect(ok()).toBe(true); };

  /** The editor open on the first of three sheets, reading a file held up at `gate` when it is set. */
  const open = async () => {
    const { wb, priv } = rig();
    const file = new Workbook(['First', 'Second', 'Third']);
    file.build(() => file.sheets.forEach((s, i) => { s.setInput(0, 0, ['apple', 'pear', 'plum'][i]); }));
    const gate: { wait: Promise<void> | null } = { wait: null };
    // (the engine's answers are waited for while a file is read: held up, or failing, there)
    wb.chem = { structure: () => new CellError('#N/A'), smiles: () => new CellError('#N/A'), settled: async () => { await gate.wait; } } as unknown as ChemHost;
    rememberFile(wb, 1, 'Data.xlsx', await writeXlsx(file, pictures));
    const q: Query = { id: 1, name: 'Data', source: { kind: 'workbook', file: 'Data.xlsx', item: 'sheet:First' }, steps: [], table: null };
    wb.edit('query', () => wb.setQueries([q]));
    (priv.queries as SheetQueries).editor(q, null, false);
    await until(() => grid().includes('apple'));
    const item = () => ToolWindow.open!.d.querySelector<HTMLSelectElement>('select[aria-label="Item"]')!;
    const choose = (v: string) => { item().value = v; item().dispatchEvent(new Event('change')); };
    const load = () => ToolWindow.open!.d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    return { wb, gate, choose, load };
  };

  it('does not load the rows of the item before', async () => {
    const { wb, gate, choose, load } = await open();
    const sheets = wb.sheets.length;
    let go!: () => void;
    gate.wait = new Promise((r) => { go = r; });
    choose('sheet:Second');
    expect(grid()).not.toContain('apple');
    load();
    await new Promise((r) => setTimeout(r, 30));
    expect(ToolWindow.open).toBeTruthy();
    expect(ToolWindow.open!.d.textContent).toContain('still being read');
    expect(wb.sheets.length).toBe(sheets);
    expect((wb.queries[0].source as { item: string }).item).toBe('sheet:First');
    go();
    await until(() => grid().includes('pear'));
  }, SLOW);

  it('keeps no rows when the item cannot be read', async () => {
    const { gate, choose } = await open();
    gate.wait = Promise.reject(new Error('The file stopped answering.'));
    gate.wait.catch(() => {});
    choose('sheet:Second');
    await until(() => grid().includes('The file stopped answering.'));
    expect(grid()).not.toContain('apple');
  }, SLOW);

  it('reads each item chosen, one after another', async () => {
    const { choose } = await open();
    choose('sheet:Second');
    await until(() => grid().includes('pear'));
    choose('sheet:Third');
    await until(() => grid().includes('plum'));
    choose('sheet:First');
    await until(() => grid().includes('apple'));
  }, SLOW);
});

describe('Copy as SVG of one SVG picture', () => {
  const src = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><circle cx="9" cy="9" r="5" fill="#123456"/></svg>')}`;
  const svgOf = (look?: Shape['look']) => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src, px: { w: 40, h: 20 }, ...(look ? { look } : {}) }));
    return drawingSvg(d, null)!;
  };
  it('has its border', () => {
    const svg = svgOf({ line: 3, lineColor: '#ff0000' });
    expect(svg).toMatch(/#ff0000/i);
    expect(svg).toContain('<image');
  });
  it('has its shadow', () => { expect(svgOf({ shadow: 'hard' })).toMatch(/#8c8c8c/i); });
  it('has its rounded corners', () => { expect(svgOf({ round: 0.25 })).toContain('clip'); });
  it('is still its own shapes when it has none of them', () => {
    const svg = svgOf();
    expect(svg).toContain('<circle');
    expect(svg).not.toContain('<image');
  });
  describe('in a Document', () => {
    const o = { kind: 'picture' as const, src, w: 40, h: 20 };
    it('has its frame and shadow, with room for them', async () => {
      const { svg } = (await documentPictureSvgToShare({ ...o, look: { frame: 4, frameColor: '#ff0000', shadow: 'hard' } }))!;
      expect(svg).toMatch(/stroke="#ff0000" stroke-width="4"/);
      expect(svg).toMatch(/fill="#8c8c8c"/);
      // (2 pt of the frame outside on the left and top, 3 pt of shadow on the right and bottom)
      expect(svg).toContain('viewBox="-2 -2 45 25"');
    });
    it('has its frame with effects or flipped too', async () => {
      expect((await documentPictureSvgToShare({ ...o, flipH: true, look: { frame: 3, frameColor: '#ff0000' } }))!.svg).toMatch(/#ff0000/i);
      expect((await documentPictureSvgToShare({ ...o, flipH: true }))!.svg).toMatch(/scale\(-1|matrix\(-1/);
    });
    it('is still its own shapes with neither', async () => {
      expect((await documentPictureSvgToShare({ ...o, look: {} }))!.svg).toContain('<circle');
    });
  });
});
