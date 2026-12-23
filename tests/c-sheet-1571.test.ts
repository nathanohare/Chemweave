// @vitest-environment jsdom
//
// The spreadsheet's grid and windows (coordinators batch 1571): references clicked into a formula,
// Enter after Tab in a filtered list, columns and rows dragged shut, picking from a list of dates,
// PivotTable and query windows, and work the grid did again for nothing.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { chartFromRange } from '../src/sheet/chart';
import { newValidation } from '../src/sheet/validation';
import { writePivot } from '../src/sheet/pivot-sheet';
import type { SheetModeHost } from '../src/ui/sheet-mode';
import { ToolWindow } from '../src/ui/tool-window';
import type { PivotTable } from '../src/sheet/pivot';
import type { Query } from '../src/sheet/query';

const asked = vi.hoisted(() => ({ next: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => asked.next }));

const SLOW = 30_000;
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); this.querySelector('button')?.focus(); }; // (a browser focuses its first control)
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

/** The text the grid drew, how many rings it drew, and how many texts it measured. */
let texts: string[] = [], rings = 0, measured = 0;

beforeEach(() => {
  stubBrowser();
  texts = []; rings = 0; measured = 0; asked.next = null;
  // every character is 6 pixels wide
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => {
      if (k === 'measureText') return (text: string) => { measured++; return { width: 6 * String(text).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }; };
      if (k === 'canvas') return document.createElement('canvas');
      if (k === 'fillText') return (text: string) => { texts.push(text); };
      if (k === 'ellipse') return () => { rings++; };
      return k in t ? t[k as string] : () => undefined;
    },
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
});
afterEach(() => {
  ToolWindow.open?.close();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(sheets?: string[], host: Partial<SheetModeHost> = {}) {
  const r = rig(sheets, host);
  const view = r.priv.view, s = r.wb.sheet, sc: HTMLElement = view.scroller;
  // jsdom doesn't scroll or capture pointers: these remember what is set
  let top = 0, left = 0;
  Object.defineProperty(sc, 'scrollTop', { get: () => top, set: (v: number) => { top = v; }, configurable: true });
  Object.defineProperty(sc, 'scrollLeft', { get: () => left, set: (v: number) => { left = v; }, configurable: true });
  sc.setPointerCapture = () => {};
  sc.hasPointerCapture = () => false;
  sc.releasePointerCapture = () => {};
  /** The middle of a cell (or, with r or c below 0, of a column's letter or a row's number). */
  const at = (row: number, c: number) => {
    view.layout();
    return { x: c < 0 ? 5 : view.HW + view.cols.pos(c) - left + view.cols.size(c) / 2, y: row < 0 ? 5 : view.HH + view.rows.pos(row) - top + view.rows.size(row) / 2 };
  };
  const mouse = (type: string, p: { x: number; y: number }, init: MouseEventInit = {}) => {
    // (jsdom has no pointer capture or PointerEvent of its own everywhere: a mouse event with the pointer's parts)
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...init });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
    sc.dispatchEvent(e);
  };
  const press = (p: { x: number; y: number }, init: MouseEventInit = {}) => { mouse('pointerdown', p, init); mouse('pointerup', p, init); };
  const key = (k: string, init: KeyboardEventInit = {}, el: HTMLElement = sc) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }); el.dispatchEvent(e); return e; };
  const type = (text: string) => { view.editCell(''); view.input.setRangeText(text, 0, 0, 'end'); view.input.el.dispatchEvent(new Event('input')); };
  return { ...r, view, s, sc, at, mouse, press, key, type };
}
type Open = ReturnType<typeof open>;
const fill = (o: Open, rows: string[][], sheet = o.s) => o.wb.edit('Typing', () => rows.forEach((row, r) => row.forEach((t, c) => { if (t) sheet.setInput(r, c, t); })));
const block = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('clicking cells into a formula', () => {
  // (found by the outside review of #1535, coordinators issue 1747)
  it('Undo after Ctrl+click takes the comma back with the reference', () => {
    const o = open();
    fill(o, [['1', '2'], ['3', '4']]);
    o.view.select(block(5, 0));
    o.type('=AVERAGE(');
    o.press(o.at(0, 0));
    o.press(o.at(1, 0), { ctrlKey: true });
    expect(o.view.input.value).toBe('=AVERAGE(A1,A2');
    o.key('z', { ctrlKey: true }, o.view.input.el);
    expect(o.view.input.value).toBe('=AVERAGE(A1');
    o.key('y', { ctrlKey: true }, o.view.input.el);
    expect(o.view.input.value).toBe('=AVERAGE(A1,A2');
  }, SLOW);

  it('Shift+click extends the reference from the cell clicked first', () => {
    const o = open();
    o.view.select(block(0, 4));
    o.type('=SUM(');
    o.press(o.at(0, 0));
    expect(o.view.input.value).toBe('=SUM(A1');
    // (a browser sends Shift's own key before the click)
    o.key('Shift', { shiftKey: true }, o.view.input.el);
    o.press(o.at(9, 0), { shiftKey: true });
    expect(o.view.editing).not.toBeNull();
    expect(o.view.input.value).toBe('=SUM(A1:A10');
    // again, from the same first cell
    o.press(o.at(4, 1), { shiftKey: true });
    expect(o.view.input.value).toBe('=SUM(A1:B5');
    // Ctrl+click adds another, which Shift+click then extends
    o.key('Control', { ctrlKey: true }, o.view.input.el);
    o.press(o.at(2, 2), { ctrlKey: true });
    expect(o.view.input.value).toBe('=SUM(A1:B5,C3');
    o.press(o.at(3, 2), { shiftKey: true });
    expect(o.view.input.value).toBe('=SUM(A1:B5,C3:C4');
    // a new line in the formula ends it: a click after that leaves what is there
    o.key('Enter', { altKey: true }, o.view.input.el);
    expect(o.view.pointRef).toBeNull();
    o.view.cancelEdit();
    o.type('=SUM(');
    o.press(o.at(0, 0));
    // a plain click starts again, and a letter typed ends it
    o.press(o.at(2, 2));
    expect(o.view.input.value).toBe('=SUM(C3');
    o.key('Shift', { shiftKey: true }, o.view.input.el);
    o.key('A', { shiftKey: true }, o.view.input.el);
    expect(o.view.pointRef).toBeNull();
  }, SLOW);

  it('a merged cell goes in as its first cell, and a block dragged over one takes in all of it', () => {
    const o = open();
    fill(o, [['5']]);
    o.wb.edit('Merge', () => o.s.merge(block(0, 0, 0, 2)));
    o.view.select(block(4, 0));
    o.type('=');
    const inside = { x: o.view.HW + o.view.cols.pos(1) + 10, y: o.at(0, 0).y };
    o.press(inside);
    expect(o.view.input.value).toBe('=A1');
    o.mouse('pointerdown', o.at(1, 1)); o.mouse('pointermove', inside); o.mouse('pointerup', inside);
    expect(o.view.input.value).toBe('=A1:C2');
    // within the merged cell it stays the one cell
    o.mouse('pointerdown', inside); o.mouse('pointermove', { x: inside.x + 60, y: inside.y }); o.mouse('pointerup', inside);
    expect(o.view.input.value).toBe('=A1');
  }, SLOW);
});

describe('hidden rows and columns', () => {
  it('Enter after typing across with Tab goes to the next row that shows', () => {
    const o = open();
    fill(o, [['Batch', 'Yield'], ['A', '1'], ['B', '2'], ['C', '3'], ['D', '4']]);
    o.wb.edit('Hide', () => o.s.setRowHidden(3, true));
    o.view.select(block(2, 0));
    o.type('X'); o.key('Tab', {}, o.view.input.el);
    o.type('9'); o.key('Enter', {}, o.view.input.el);
    expect(o.view.sel.active).toEqual({ r: 4, c: 0 });
    expect(o.s.value(3, 0)).toBe('C');
    // from a cell merged down several rows too, the next row is the one after the first
    o.wb.edit('Merge', () => o.s.merge(block(6, 1, 9, 1)));
    o.view.select(block(6, 0));
    o.type('X'); o.key('Tab', {}, o.view.input.el);
    o.type('9'); o.key('Enter', {}, o.view.input.el);
    expect(o.view.sel.active).toEqual({ r: 7, c: 0 });
  }, SLOW);

  // (found by the outside review of #1535, coordinators issue 1747)
  it('Enter after Tab passes over a row of height 0 that its file didn’t mark as hidden', () => {
    const o = open();
    fill(o, [['1', '2'], ['kept', '3'], ['4', '5']]);
    o.wb.edit('Size', () => { o.s.rowHeights.set(1, 0); o.s.colWidths.set(1, 0); });
    o.view.select(block(0, 0));
    o.type('X'); o.key('Tab', {}, o.view.input.el);
    expect(o.view.sel.active).toEqual({ r: 0, c: 2 });
    o.type('9'); o.key('Enter', {}, o.view.input.el);
    expect(o.view.sel.active).toEqual({ r: 2, c: 0 });
    // (with a block selected, and with Ctrl+Down, too)
    o.view.select(block(0, 0, 2, 0));
    o.key('Enter');
    expect(o.view.sel.active).toEqual({ r: 2, c: 0 });
    o.view.select(block(0, 0));
    o.key('ArrowDown', { ctrlKey: true });
    expect(o.view.sel.active.r).toBe(2);
  }, SLOW);

  it('a column or row dragged shut, or given a size of 0, is hidden and comes back with its size', async () => {
    const o = open();
    fill(o, [['1', '2', '3'], ['4', '5', '6']]);
    o.wb.edit('Size', () => { o.s.setColWidth(1, 90); o.s.setRowHeight(1, 40); });
    const border = { x: o.view.HW + o.view.cols.pos(2) - 1, y: 5 }, far = { x: o.view.HW + o.view.cols.pos(1) - 30, y: 5 };
    o.mouse('pointerdown', border); o.mouse('pointermove', far); o.mouse('pointerup', far);
    expect(o.s.hiddenCols.has(1)).toBe(true);
    const under = { x: 5, y: o.view.HH + o.view.rows.pos(2) - 1 }, up = { x: 5, y: o.view.HH + o.view.rows.pos(1) - 15 };
    o.mouse('pointerdown', under); o.mouse('pointermove', up); o.mouse('pointerup', up);
    expect(o.s.hiddenRows.has(1)).toBe(true);
    o.view.select(block(0, 0, 3, 2));
    o.priv.hide('col', false); o.priv.hide('row', false);
    expect([o.view.colWidth(1), o.view.rowHeight(1)]).toEqual([90, 40]);
    // typed in the Column Width window
    o.view.select(block(0, 1)); asked.next = { px: '0' };
    await o.priv.askSize('col');
    expect(o.s.hiddenCols.has(1)).toBe(true);
    expect(o.wb.undoLabel).toBe('Hide Columns');
    // a new size shows it, as in Excel
    o.view.select(block(0, 0, 0, 2)); asked.next = { px: '70' };
    await o.priv.askSize('col');
    expect(o.view.colWidth(1)).toBe(70);
    o.priv.undo();
    o.view.select(block(0, 0, 0, 2)); o.priv.hide('col', false);
    expect(o.view.colWidth(1)).toBe(90);
    // one a file or an earlier version left 0 pixels wide shows again too
    o.wb.edit('Size', () => { o.s.setColWidth(1, 0); o.s.setRowHeight(1, 0); });
    o.view.select(block(0, 0, 3, 2)); o.priv.hide('col', false); o.priv.hide('row', false);
    expect(o.view.colWidth(1)).toBeGreaterThan(0);
    expect(o.view.rowHeight(1)).toBeGreaterThan(0);
  }, SLOW);

  it('a new row height leaves the rows a filter hides hidden', async () => {
    const o = open();
    fill(o, [['Yield'], ['1'], ['2'], ['3']]);
    o.wb.edit('Filter', () => { o.s.setFilter({ range: block(0, 0, 3, 0), conditions: {} }); o.s.setCondition(0, { kind: 'values', allowed: ['1', '3'] }); });
    expect(o.s.hiddenRows.has(2)).toBe(true);
    o.view.select(block(0, 0, 3, 0)); asked.next = { px: '30' };
    await o.priv.askSize('row');
    expect([o.s.hiddenRows.has(2), o.view.rowHeight(1)]).toEqual([true, 30]);
  }, SLOW);

  it('the names Undo shows for these commands are in Title Case', () => {
    const o = open();
    const names: string[] = [];
    const edit = o.wb.edit.bind(o.wb);
    vi.spyOn(o.wb, 'edit').mockImplementation(((label: string, ...rest: [() => void]) => { names.push(label); return edit(label, ...rest); }) as never);
    o.view.select(block(1, 1));
    o.priv.hide('row', true); o.priv.hide('col', true);
    o.view.select(block(0, 0, 3, 3));
    o.priv.hide('row', false); o.priv.hide('col', false);
    for (const what of ['gridlines', 'headings'] as const) { o.priv.views.toggle(what); o.priv.views.toggle(what); }
    expect(names).toEqual(['Hide Rows', 'Hide Columns', 'Show Hidden Rows', 'Show Hidden Columns', 'Hide Gridlines', 'Show Gridlines', 'Hide Headings', 'Show Headings']);
  }, SLOW);
});

describe('a list of dates or percentages', () => {
  it('an item picked keeps the format its cell shows it in, unless the cell has a format of its own', () => {
    const o = open();
    fill(o, [['', '', '', '2024-01-01'], ['', '', '', '5%'], ['', '', '', '12']]);
    const v = o.priv.validation;
    const rule = newValidation([block(0, 0, 3, 0)], { kind: 'list', value1: '=$D$1:$D$3' });
    o.wb.edit('Rule', () => { o.s.setValidations([rule]); o.s.patchStyle(block(2, 0), { numFmt: '0.000' }); });
    const pick = (r: number, i: number) => { v.dropDown(r, 0, { x: 0, y: 0 }); document.querySelectorAll<HTMLButtonElement>('.sh-drop button')[i].click(); return o.s.shownText(r, 0); };
    expect(pick(0, 0)).toBe('2024-01-01');
    expect(pick(1, 1)).toBe('5%');
    expect(pick(2, 1)).toBe('0.050');
    expect(pick(3, 2)).toBe('12');
    // the format of an earlier pick goes with it: 12 after 5% is not 1200%
    expect([pick(1, 0), pick(1, 2), pick(1, 1)]).toEqual(['2024-01-01', '12', '5%']);
    o.priv.undo(); o.priv.undo(); o.priv.undo();
    // one step to undo
    o.priv.undo(); o.priv.undo(); o.priv.undo();
    expect([o.s.value(1, 0), o.s.styleAt(1, 0)?.numFmt]).toEqual([null, undefined]);
  }, SLOW);
});

// (found by the outside review of #1535, coordinators issue 1747)
describe('picking from a list, after the first version', () => {
  /** A list in A1:A3 of what D1:D3 hold, and the pick of its item `i` in a row: what the cell then shows. */
  function list(source: string[], formats: (string | undefined)[] = []) {
    const o = open();
    fill(o, source.map((t) => ['', '', '', t]));
    o.wb.edit('Rule', () => {
      o.s.setValidations([newValidation([block(0, 0, 3, 0)], { kind: 'list', value1: '=$D$1:$D$3' })]);
      formats.forEach((f, r) => { if (f) o.s.patchStyle(block(r, 3), { numFmt: f }); });
    });
    const pick = (r: number, i: number) => { o.priv.validation.dropDown(r, 0, { x: 0, y: 0 }); [...document.querySelectorAll<HTMLElement>('.sh-drop')].at(-1)!.querySelectorAll<HTMLButtonElement>('button')[i].click(); return o.s.shownText(r, 0); };
    return { ...o, pick };
  }
  it('the unit of the cell gives way to the unit of the item picked, with nothing known of an earlier pick', () => {
    // (as in a file opened again: the 1.0 mL chosen once is no longer in the list)
    const o = list(['2', '500', '0.5'], [undefined, '0" µL"', '0%']);
    o.wb.edit('As opened', () => { o.s.setInput(0, 0, '1'); o.s.patchStyle(block(0, 0), { numFmt: '0.0" mL"' }); });
    expect(o.pick(0, 1)).toBe('500 µL');
    // (a format of the cell's own with the same unit stays)
    o.wb.edit('Own', () => { o.s.patchStyle(block(1, 0), { numFmt: '0.00" µL"' }); });
    expect(o.pick(1, 1)).toBe('500.00 µL');
    // (a unit of the whole column goes too, and one before a percentage of a list typed in the rule)
    const all = list(['2', '500', '0.5'], [undefined, '0" µL"', '0%']);
    all.wb.edit('As opened', () => { all.s.colStyles.set(0, { numFmt: '0.0" mL"' }); });
    expect(all.pick(0, 1)).toBe('500 µL');
    const short = list(['2', '500', '0.5']);
    short.wb.edit('As opened', () => { short.s.patchStyle(block(0, 0), { numFmt: '0.0" mL"' }); short.s.setValidations([newValidation([block(0, 0, 3, 0)], { kind: 'list', value1: '5%,2 mL' })]); });
    expect(short.pick(0, 0)).toBe('5%');
  }, SLOW);
  it('the unit of an earlier pick goes, even once its item is changed in the list', () => {
    const o = list(['1', '500', '0.5'], ['0.0" mL"', '0" µL"', '0%']);
    expect(o.pick(0, 0)).toBe('1.0 mL');
    // (the item is taken out of the list, and another chosen)
    o.wb.edit('Clear', () => { o.s.setInput(0, 3, '2'); o.s.patchStyle(block(0, 3), { numFmt: undefined }); });
    expect(o.pick(0, 1)).toBe('500 µL');
    expect(o.pick(0, 0)).toBe('2');
    // (undone back to an earlier pick, and in a cell moved by a row put in above, too)
    o.priv.undo(); o.priv.undo();
    expect(o.s.shownText(0, 0)).toBe('1.0 mL');
    expect(o.pick(0, 1)).toBe('500 µL');
    o.priv.undo();
    o.wb.edit('Insert Rows', () => o.s.insertRows(0, 1));
    expect(o.s.shownText(1, 0)).toBe('1.0 mL');
    expect(o.pick(1, 1)).toBe('500 µL');
    o.priv.undo(); o.priv.undo();
    // (and in one emptied since, which keeps the format of what was in it)
    expect(o.pick(2, 1)).toBe('500 µL');
    o.wb.edit('Clear Contents', () => o.s.setInput(2, 0, ''));
    expect(o.pick(2, 2)).toBe('50%');
    // (its own format stays there too)
    o.wb.edit('Grams', () => { o.s.setInput(2, 0, ''); o.s.patchStyle(block(2, 0), { numFmt: '0.0" g"' }); });
    expect(o.pick(2, 1)).toBe('500.0 g');
    // a cell's own format stays; one the list has too can't be told from what an earlier pick left there, so the
    // item is shown as the list shows it (12 as 1200% would be another amount)
    o.wb.edit('Own', () => { o.s.patchStyle(block(1, 0), { numFmt: '0.000' }); o.s.setInput(0, 3, '0.12'); });
    expect(o.pick(1, 0)).toBe('0.120');
    o.wb.edit('Percent', () => o.s.patchStyle(block(1, 0), { numFmt: '0%' }));
    expect(o.pick(1, 0)).toBe('0.12');
    // (a list typed in the rule, too: 12 after 5% is not 1200%)
    o.wb.edit('Rule', () => o.s.setValidations([newValidation([block(0, 0, 3, 0)], { kind: 'list', value1: '5%,12,2024-01-01' })]));
    expect([o.pick(3, 0), o.pick(3, 1), o.pick(3, 2), o.pick(3, 1)]).toEqual(['5%', '12', '2024-01-01', '12']);
  }, SLOW);
  it('the unit goes in a cell emptied or typed over, also after Undo and in a file opened again', () => {
    const o = list(['1', '500', '12'], ['0.0" mL"', '0" µL"']);
    const clear = () => o.wb.edit('Clear Contents', () => o.s.setInput(0, 0, ''));
    // (mL, Delete, µL, Undo, µL)
    expect(o.pick(0, 0)).toBe('1.0 mL');
    clear();
    expect(o.pick(0, 1)).toBe('500 µL');
    o.priv.undo();
    expect(o.s.value(0, 0)).toBeNull();
    expect(o.pick(0, 1)).toBe('500 µL');
    // (µL, Delete, mL, Undo, mL)
    clear();
    expect(o.pick(0, 0)).toBe('1.0 mL');
    o.priv.undo();
    expect(o.pick(0, 0)).toBe('1.0 mL');
    // (typed over with another amount)
    o.wb.edit('Type', () => o.s.setInput(0, 0, '3'));
    expect(o.pick(0, 1)).toBe('500 µL');
    // (as a file opened again has them: the format is there, and nothing is remembered of what was chosen)
    const again = list(['1', '500', '12'], ['0.0" mL"', '0" µL"']);
    again.wb.edit('As saved', () => { again.s.patchStyle(block(0, 0, 1, 0), { numFmt: '0.0" mL"' }); });
    expect([again.pick(0, 1), again.pick(1, 2)]).toEqual(['500 µL', '12']);
    again.wb.edit('Rule', () => { again.s.setValidations([newValidation([block(0, 0, 3, 0)], { kind: 'list', value1: '5%,12' })]); again.s.patchStyle(block(2, 0), { numFmt: '0%' }); });
    expect(again.pick(2, 1)).toBe('12');
  }, SLOW);
  it('a date chosen widens its column as a typed one does', () => {
    const o = list(['2024-01-01', '2', '3']), typed = open();
    // (a font wide enough that the date doesn't fit the first width)
    for (const x of [o, typed]) x.wb.edit('Font', () => x.s.patchStyle(block(0, 0), { numFmt: undefined }));
    for (const x of [o, typed]) vi.spyOn(x.view, 'textWidth').mockImplementation((t: unknown) => 9 * String(t).length);
    typed.view.select(block(0, 0));
    typed.type('2024-01-01');
    typed.key('Enter', {}, typed.view.input.el);
    expect(typed.s.colWidths.get(0)).toBeGreaterThan(64);
    o.pick(0, 0);
    expect(o.s.colWidths.get(0)).toBe(typed.s.colWidths.get(0));
    // (one step to undo, the width with it)
    o.priv.undo();
    expect([o.s.value(0, 0), o.s.colWidths.has(0)]).toEqual([null, false]);
  }, SLOW);
});

describe('PivotTables', () => {
  const RUNS = [['Metal', 'Solvent', 'Yield'], ['Cu', 'THF', '10'], ['Pd', 'DMF', '20'], ['Cu', 'DMF', '30']];
  function pivoted(over: Partial<PivotTable> = {}, rows = RUNS) {
    const o = open(['Report', 'Runs']);
    const src = o.wb.sheets[1];
    fill(o, rows, src);
    const pt: PivotTable = {
      id: 1, name: 'PivotTable1', source: `=Runs!$A$1:$${String.fromCharCode(64 + rows[0].length)}$9`, at: { row: 0, col: 0 }, rows: ['Metal'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {},
      layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
    };
    o.wb.edit('PivotTable', () => { expect(typeof writePivot(o.s, pt)).not.toBe('string'); });
    o.view.select(block(1, 1));
    return { ...o, src, pivots: o.priv.pivots };
  }

  it('checking a field leaves the field list where it was scrolled, with the focus on the field', async () => {
    const o = pivoted({}, RUNS.map((r, i) => [...r, ...Array.from({ length: 12 }, (_, k) => (i ? `n${k}` : `Note ${k}`))]));
    o.pivots.fieldsWindow();
    const list = () => document.querySelector<HTMLElement>('.pivot-field-list')!;
    const box = () => [...list().querySelectorAll('label')].find((l) => l.textContent === 'Note 9')!.querySelector('input')!;
    list().scrollTop = 140;
    const before = list();
    box().focus();
    box().click();
    await tick();
    expect(list()).not.toBe(before);
    expect(box().checked).toBe(true);
    expect(list().scrollTop).toBe(140);
    expect(document.activeElement).toBe(box());
  }, SLOW);

  it('Show Details asks for a refresh when the source has changed, rather than listing other records', () => {
    const o = pivoted();
    expect(o.s.shownText(1, 0)).toBe('Cu');
    fill(o, [[], [], [], [], ['Ag', 'THF', '7']], o.src);
    o.view.select(block(1, 1));
    o.pivots.showDetails();
    expect(o.wb.sheets).toHaveLength(2);
    expect(o.flashes.at(-1)).toMatch(/Refresh/);
    o.pivots.refresh();
    o.wb.active = 0;
    expect(o.s.shownText(2, 0)).toBe('Cu');
    o.view.select(block(2, 1));
    o.pivots.showDetails();
    expect(o.wb.sheets).toHaveLength(3);
    const made = o.wb.sheets.find((x) => x !== o.s && x !== o.src)!;
    expect([made.value(1, 0), made.value(2, 0), made.value(3, 0)]).toEqual(['Cu', 'Cu', null]);
  }, SLOW);

  it('Show Details asks for one too when only the numbers would differ, or lines are gone', () => {
    const more = pivoted();
    fill(more, [[], [], [], [], ['Cu', 'THF', '7']], more.src);
    more.view.select(block(1, 1));
    more.pivots.showDetails();
    expect(more.wb.sheets).toHaveLength(2);
    expect(more.flashes.at(-1)).toMatch(/Refresh/);
    const fewer = pivoted();
    fewer.wb.edit('Type', () => { for (const r of [1, 2, 3]) fewer.src.setInput(r, 0, 'Pd'); });
    fewer.view.select(block(3, 1));
    fewer.pivots.showDetails();
    expect(fewer.flashes.at(-1)).toMatch(/Refresh/);
    // a column label still sorts its own field
    const o = pivoted({ cols: ['Solvent'] });
    fill(o, [[], [], [], [], ['Ag', 'THF', '7']], o.src);
    o.view.select(block(2, 0));
    expect(o.pivots.labelFieldHere(o.s, o.s.pivots[0])).toBeUndefined();
    o.view.select(block(1, 2));
    expect(o.pivots.labelFieldHere(o.s, o.s.pivots[0])).toBe('Solvent');
  }, SLOW);

  it('Summarize Values By keeps a name typed for the value field, and renames one with the automatic name', async () => {
    for (const [name, then] of [['Total Yield', 'Total Yield'], [undefined, 'Average of Yield'], ['Sum of Yield', 'Average of Yield']] as const) {
      const o = pivoted({ values: [{ field: 'Yield', fn: 'sum', ...(name ? { name } : {}) }] });
      const item = o.pivots.contextItems(0, 0).find((x: [string, () => void] | null) => x?.[0].startsWith('Summarize Values By'))!;
      item[1]();
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Average')!.click();
      await tick();
      expect(o.s.shownText(0, 1)).toBe(then);
      expect(o.s.value(1, 1)).toBe(20);
    }
  }, SLOW);
});

describe('the Queries & Connections window', () => {
  it('shows a deleted query again after Undo, and leaves the keys in the grid', () => {
    const o = open();
    const q = (id: number, name: string): Query => ({ id, name, source: { kind: 'csv', file: `${name}.csv` } as never, steps: [], table: null });
    o.wb.edit('Queries', () => o.wb.setQueries([q(1, 'Runs'), q(2, 'Masses')]));
    o.priv.queries.queriesPane();
    const names = () => [...document.querySelectorAll('.qp-item strong')].map((x) => x.textContent);
    o.wb.edit('Delete Query', () => o.wb.setQueries(o.wb.queries.filter((x) => x.id !== 2)), o.view.place());
    o.priv.queries.queriesPane();
    expect(names()).toEqual(['Runs']);
    o.sc.focus();
    o.priv.undo();
    expect(names()).toEqual(['Runs', 'Masses']);
    expect(document.activeElement).toBe(o.sc);
    o.priv.redo();
    expect(names()).toEqual(['Runs']);
  }, SLOW);

  // (found by the outside review of #1535, coordinators issue 1747)
  it('follows a column put in before a query’s table, and keeps the keys on the button they were on', () => {
    const o = open();
    fill(o, [['Run', 'Yield'], ['1', '80']]);
    const q: Query = { id: 1, name: 'Runs', source: { kind: 'csv', file: 'Runs.csv' } as never, steps: [], table: null };
    o.wb.edit('Table', () => o.s.setTables([{ id: 7, name: 'Runs', range: block(0, 0, 1, 1), header: true } as never]));
    o.wb.edit('Queries', () => o.wb.setQueries([{ ...q, table: 'Runs' }]));
    o.priv.queries.queriesPane();
    const before = document.querySelector('.qp-list');
    const button = () => [...[...document.querySelectorAll<HTMLElement>('.qp-item')].find((x) => x.querySelector('strong')!.textContent === 'Runs')!.querySelectorAll<HTMLButtonElement>('button')].at(-1)!;
    const name = button().textContent;
    button().focus();
    o.wb.edit('Insert Columns', () => o.s.insertCols(0, 1), o.view.place());
    o.priv.queries.workbookChanged();
    expect(document.querySelector('.qp-list')).not.toBe(before);
    expect(document.activeElement).toBe(button());
    expect(button().textContent).toBe(name);
    // (the same query's, when another comes before it)
    o.wb.edit('Queries', () => o.wb.setQueries([{ ...q, id: 2, name: 'Masses' }, ...o.wb.queries]));
    o.priv.queries.workbookChanged();
    expect(document.querySelectorAll('.qp-item')).toHaveLength(2);
    expect(document.activeElement).toBe(button());
  }, SLOW);
});

describe('drawing the grid', () => {
  it('wrapped texts are measured once, not at every edit and zoom step', () => {
    const o = open();
    fill(o, Array.from({ length: 200 }, (_, r) => [`Stirred overnight at room temperature, then filtered and washed, run ${r}`]));
    o.wb.edit('Wrap', () => o.s.patchStyle(block(0, 0, 199, 0), { wrap: true }));
    const height = o.view.rowHeight(5);
    expect(height).toBeGreaterThan(40);
    measured = 0;
    o.view.zoom = 1.5;
    expect(o.view.rowHeight(5)).toBeCloseTo(height, 6);
    fill(o, [['short']]);
    expect(o.view.rowHeight(0)).toBeLessThan(height);
    expect(measured).toBeLessThan(50);
    // a narrower column is measured again
    o.wb.edit('Width', () => o.s.setColWidth(0, 40));
    expect(o.view.rowHeight(5)).toBeGreaterThan(height);
  }, SLOW);

  it('a chart dragged to another place keeps its picture; a change to it draws a new one', () => {
    const o = open();
    fill(o, [['x', 'y'], ['1', '2'], ['2', '5'], ['3', '4']]);
    o.wb.edit('Chart', () => o.s.setCharts([chartFromRange(o.s, block(0, 0, 3, 1), 'scatter')]));
    const c = o.s.charts[0];
    const first = o.view.chartPicture(c).hits;
    expect(o.view.chartPicture({ ...c, at: { ...c.at, dx: 30 } }).hits).toBe(first);
    expect(o.view.chartPicture({ ...c, title: 'Rate' }).hits).not.toBe(first);
  }, SLOW);

  it('the picture of a deleted chart is let go', () => {
    const o = open();
    fill(o, [['x', 'y'], ['1', '2'], ['2', '5']]);
    o.wb.edit('Chart', () => o.s.setCharts([chartFromRange(o.s, block(0, 0, 2, 1), 'scatter')]));
    o.view.chartPicture(o.s.charts[0]);
    o.view.draw();
    expect(o.view.chartCache.size).toBe(1);
    o.wb.edit('Delete', () => o.s.setCharts([]));
    o.view.draw();
    expect(o.view.chartCache.size).toBe(0);
  }, SLOW);

  it('Page Layout view shows the file\'s name for &[File]', () => {
    const o = open();
    o.priv.tab.name = 'Kinetics.xlsx';
    fill(o, [['1']]);
    o.wb.edit('Header', () => { o.s.setPageSetup({ ...o.s.pageSetup, header: { center: '&F' } } as never); o.s.setViewOpts({ layout: 'pageLayout' }); });
    texts = [];
    o.view.draw();
    expect(texts).toContain('Kinetics.xlsx');
  }, SLOW);

  it('AutoFit leaves room for the indent, so an indented number shows whole', () => {
    const o = open();
    fill(o, [['123456.789']]);
    o.wb.edit('Indent', () => o.s.patchStyle(block(0, 0), { indent: 3 }));
    o.view.autoFit('col', 0);
    texts = [];
    o.view.draw();
    expect(texts).toContain('123456.789');
    // no wider than before without one
    o.wb.edit('Indent', () => o.s.patchStyle(block(0, 0), { indent: undefined }));
    o.view.autoFit('col', 0);
    expect(o.view.colWidth(0)).toBe(70);
  }, SLOW);

  it('AutoFit adds no room for the indent of a TRUE or FALSE in the middle of its cell', () => {
    const o = open();
    fill(o, [['TRUE']]);
    o.wb.edit('Size', () => o.s.setColWidth(0, 200));
    o.view.autoFit('col', 0);
    const width = o.view.colWidth(0);
    o.wb.edit('Indent', () => o.s.patchStyle(block(0, 0), { indent: 3 }));
    o.view.autoFit('col', 0);
    expect(o.view.colWidth(0)).toBe(width);
  }, SLOW);

  it('Circle Invalid Data looks only at the cells in view, and rings those', () => {
    const o = open();
    fill(o, Array.from({ length: 3000 }, () => ['200']));
    o.wb.edit('Rule', () => { o.s.setValidations([newValidation([block(0, 0, 2999, 0)], { kind: 'whole', op: 'between', value1: '0', value2: '100' })]); o.s.merge(block(4, 0, 6, 0)); });
    o.view.circleInvalid = true;
    const looked = vi.spyOn(o.view, 'cellRect');
    o.view.draw();
    expect(rings).toBeGreaterThan(20);
    expect(looked.mock.calls.length).toBeLessThan(100);
    // a merged cell whose first row is scrolled out of view keeps its ring
    o.sc.scrollTop = o.view.rows.pos(5) + 2;
    looked.mockClear();
    o.view.draw();
    expect(looked.mock.calls.some(([r]) => r === 4)).toBe(true);
    expect(looked.mock.calls.some(([r]) => r === 3)).toBe(false);
  }, SLOW);
});
