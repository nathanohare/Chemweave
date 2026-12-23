// @vitest-environment jsdom
//
// The spreadsheet's formula editor and Show Details (coordinators #1748): the caret moved while a reference is clicked in,
// the formula bar while a cell is clicked, and a PivotTable whose filter no longer shows what its cell says.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { ToolWindow } from '../src/ui/tool-window';
import { writePivot } from '../src/sheet/pivot-sheet';
import type { PivotTable } from '../src/sheet/pivot';

const SLOW = 30_000;
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
beforeEach(() => {
  stubBrowser();
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k === 'measureText' ? (text: string) => ({ width: 6 * String(text).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'canvas' ? document.createElement('canvas') : k in t ? t[k as string] : () => undefined),
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
});
afterEach(() => { ToolWindow.open?.close(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function open(sheets?: string[]) {
  const r = rig(sheets);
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

describe('cells clicked into a formula', () => {
  it('a click that moves the caret ends pointing: the next cell goes in there', () => {
    const o = open();
    o.type('=A1+');
    o.press(o.at(1, 1));
    expect(o.view.input.value).toBe('=A1+B2');
    // (clicked again with nothing between: the reference is replaced)
    o.press(o.at(2, 1));
    expect(o.view.input.value).toBe('=A1+B3');
    o.view.input.el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    o.view.input.setSelectionRange(1, 1);
    o.press(o.at(3, 2));
    expect(o.view.input.value).toBe('=C4A1+B3');
  }, SLOW);

  it('the formula bar shows the address of a cell clicked while the bar has the focus', () => {
    const o = open(), bar = o.priv.bar as HTMLTextAreaElement;
    o.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 });
    bar.focus();
    bar.value = '=SUM(';
    bar.setSelectionRange(5, 5);
    bar.dispatchEvent(new Event('input'));
    o.press(o.at(1, 1));
    expect(document.activeElement).toBe(bar);
    expect(bar.value).toBe('=SUM(B2');
  }, SLOW);
});

describe('Show Details of a PivotTable with a filter', () => {
  it('asks to refresh first when the filter now shows other items, though the number is the same', () => {
    const run = (added: (string | number)[] | null) => {
      const o = open(['Report', 'Runs']), src = o.wb.sheets[1];
      const put = (rows: (string | number)[][], from: number) => o.wb.edit('Fill', () => rows.forEach((x, r) => x.forEach((v, c) => src.setInput(from + r, c, String(v)))));
      put([['Metal', 'Solvent', 'Yield'], ['Cu', 'THF', 10], ['Pd', 'DMF', 20]], 0);
      const pt: PivotTable = {
        id: 1, name: 'PivotTable1', source: '=Runs!$A$1:$C$9', at: { row: 0, col: 0 }, rows: ['Metal'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: ['Solvent'], hidden: { Solvent: ['DMF'] },
        layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
      };
      o.wb.edit('PivotTable', () => { expect(typeof writePivot(o.s, pt)).not.toBe('string'); });
      expect(o.s.value(0, 1)).toBe('THF');
      if (added) put([added], 3);
      let row = 0;
      while (o.s.value(row, 0) !== 'Cu') row++;
      o.view.select({ r1: row, c1: 1, r2: row, c2: 1 });
      // (the menus' field of a label goes by the headings only)
      o.view.select({ r1: row, c1: 0, r2: row, c2: 0 });
      expect(o.priv.pivots.labelFieldHere(o.s, pt)).toBe('Metal');
      o.view.select({ r1: row, c1: 1, r2: row, c2: 1 });
      o.priv.pivots.showDetails();
      return o.wb.sheets.length;
    };
    expect(run(null)).toBe(3);
    expect(run(['Cu', 'MeCN', 0])).toBe(2);
  }, SLOW);
});
