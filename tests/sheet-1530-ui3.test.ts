// @vitest-environment jsdom
//
// The spreadsheet's grid and the boxes typed in over it: merged cells (pasting, links, notes,
// AutoFit), text boxes and notes saved while typing, Page Layout's headers, wrapped text's
// underline and line breaks, selecting with Ctrl and Shift, hidden rows, split panes and zoom,
// sheet tabs being renamed, and input methods.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { fieldKeyHandler } from '../src/editor/field-keys';
import { setReviewAuthor } from '../src/document/revisions';
import { newObjectId, type SheetObject } from '../src/sheet/sheet-objects';
import type { SheetModeHost } from '../src/ui/sheet-mode';

const SLOW = 30_000;

/** What the grid drew: each rectangle filled and each piece of text, in order. */
let drawn: { op: 'rect' | 'text'; text?: string; x: number; y: number; w?: number; h?: number }[] = [];

beforeEach(() => {
  stubBrowser();
  setReviewAuthor('Researcher');
  drawn = [];
  // a canvas that writes down the text and rectangles drawn; every character is 6 pixels wide
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => {
      if (k === 'measureText') return (text: string) => ({ width: 6 * String(text).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === 'canvas') return document.createElement('canvas');
      if (k === 'fillRect') return (x: number, y: number, w: number, h: number) => { drawn.push({ op: 'rect', x, y, w, h }); };
      if (k === 'fillText') return (text: string, x: number, y: number) => { drawn.push({ op: 'text', text, x, y }); };
      return k in t ? t[k as string] : () => undefined;
    },
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
});
afterEach(() => {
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
const put = (o: Open, cells: [number, number, string][]) => o.wb.edit('Typing', () => { for (const [r, c, t] of cells) o.s.setInput(r, c, t); });
const range = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const col = (c: number, c2 = c) => range(0, c, MAX_ROWS - 1, c2);
const rowRange = (r: number, r2 = r) => range(r, 0, r2, MAX_COLS - 1);

describe('merged cells', () => {
  /** B2:C3 merged, `what` copied from A1 (5) and pasted onto `sel`. */
  async function pasteOne(sel: { r1: number; c1: number; r2: number; c2: number }, what: 'all' | 'values' = 'all') {
    // a clipboard that gives back what was copied
    const clip: { own?: string; text?: string } = {};
    const o = open(undefined, {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }) as never,
    });
    put(o, [[0, 0, '5']]);
    o.wb.edit('Merge', () => o.s.merge(range(1, 1, 2, 2)));
    o.view.selectCell(0, 0);
    await o.priv.copy();
    o.view.select(sel, { r: sel.r1, c: sel.c1 });
    await o.priv.paste(null, what);
    return o;
  }

  it('one copied cell pasted onto a merged cell goes in once', async () => {
    for (const what of ['all', 'values'] as const) {
      const o = await pasteOne(range(1, 1, 2, 2), what);
      expect(o.s.value(1, 1)).toBe(5);
      expect([o.s.value(1, 2), o.s.value(2, 1), o.s.value(2, 2)].map((v) => v ?? null)).toEqual([null, null, null]);
      expect(o.view.sel.range).toEqual(range(1, 1, 2, 2));
      o.mode.undo();
      expect(o.s.value(1, 1) ?? null).toBeNull();
    }
  }, SLOW);

  it('one copied cell pasted over a block with a merged cell in it leaves the hidden cells empty', async () => {
    const o = await pasteOne(range(1, 1, 3, 3));
    // B2:D4 is nine cells, three of them hidden under B2:C3
    const values = [1, 2, 3].flatMap((r) => [1, 2, 3].map((c) => o.s.value(r, c) ?? null));
    expect(values).toEqual([5, null, 5, null, null, 5, 5, 5, 5]);
  }, SLOW);

  it('a link and a note on a merged cell work over the whole of it', () => {
    const o = open();
    put(o, [[0, 0, 'Aspirin']]);
    o.wb.edit('Merge', () => { o.s.merge(range(0, 0, 0, 3)); o.s.setLink(0, 0, 'https://example.org/'); });
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    o.mouse('pointermove', o.at(0, 2), { buttons: 0 });
    expect(o.sc.title).toContain('example.org');
    o.press(o.at(0, 2), { ctrlKey: true });
    expect(opened).toHaveBeenCalled();
    o.wb.edit('New Note', () => o.s.setNote(0, 0, { kind: 'note', author: 'Researcher', date: '', text: 'dry it first' }));
    o.mouse('pointermove', o.at(0, 2), { buttons: 0 });
    expect(document.querySelector('.sh-note-card')?.textContent).toContain('dry it first');
  }, SLOW);

  it('AutoFit leaves out a title merged over several columns', () => {
    const o = open();
    put(o, [[0, 0, 'A title that is much longer than column A'], [1, 0, 'Ethyl acetate']]);
    o.wb.edit('Merge', () => o.s.merge(range(0, 0, 0, 5)));
    o.view.autoFit('col', 0);
    // 13 characters of 6 pixels, and 10 pixels of room
    expect(o.s.colWidths.get(0)).toBe(13 * 6 + 10);
    // (merged down one column only, it counts)
    o.wb.edit('Merge', () => { o.s.unmerge(range(0, 0, 0, 5)); o.s.setInput(0, 0, 'Dimethyl sulfoxide'); o.s.setInput(1, 0, ''); o.s.merge(range(0, 0, 1, 0)); });
    o.view.autoFit('col', 0);
    expect(o.s.colWidths.get(0)).toBe(18 * 6 + 10);
  }, SLOW);

  it('AutoFit measures the values a formula spills down a column', () => {
    const o = open();
    put(o, [[0, 0, 'Tetrahydrofuran'], [1, 0, 'Acetone'], [0, 2, '=SORT(A1:A2)']]);
    expect(o.s.value(1, 2)).toBe('Tetrahydrofuran');
    o.view.autoFit('col', 2);
    expect(o.s.colWidths.get(2)).toBe(15 * 6 + 10);
  }, SLOW);
});

describe('a save while a box over the grid is typed in', () => {
  const textBox = (o: Open): SheetObject => {
    const t: SheetObject = { id: newObjectId(), kind: 'text', shape: 'rect', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 180, h: 60, text: 'old' };
    o.wb.edit('Insert Text Box', () => o.s.setObjects([t]));
    o.priv.objects.editText(t.id);
    return t;
  };

  it('Ctrl+S in a text box puts its text in before the file is saved', () => {
    const o = open();
    textBox(o);
    let saved: string | undefined;
    const keys = fieldKeyHandler({ lookup: (ctx) => (ctx === 'command' ? 'command save' : null), mode: () => 'sheet', flush: () => {}, run: () => { o.mode.commitTyping(); saved = o.s.objects[0].text; } });
    window.addEventListener('keydown', keys, true);
    try {
      const box = document.querySelector<HTMLTextAreaElement>('.sh-object-text')!;
      box.value = 'Table 1: yields';
      o.key('s', { ctrlKey: true, code: 'KeyS' }, box);
    } finally { window.removeEventListener('keydown', keys, true); }
    expect(saved).toBe('Table 1: yields');
    expect(document.querySelector('.sh-object-text')).toBeNull();
    o.mode.undo();
    expect(o.s.objects[0].text).toBe('old');
  }, SLOW);

  it('a tab left while a text box is typed in keeps the text', () => {
    const o = open();
    textBox(o);
    document.querySelector<HTMLTextAreaElement>('.sh-object-text')!.value = 'new words';
    o.mode.leave();
    expect(o.s.objects[0].text).toBe('new words');
  }, SLOW);

  it('a note and a comment being typed go into the cell when the file is saved', async () => {
    const o = open();
    await o.priv.notes.newNote();
    await Promise.resolve();
    const note = document.querySelector<HTMLElement>('.sh-note-input')!;
    note.textContent = 'dried over MgSO4';
    note.dispatchEvent(new Event('input'));
    o.mode.commitTyping();
    expect(o.s.noteAt(0, 0)?.text).toBe('dried over MgSO4');
    o.view.selectCell(2, 0);
    await o.priv.notes.newComment();
    await Promise.resolve();
    document.querySelector<HTMLTextAreaElement>('.cmt-input')!.value = 'check this yield';
    o.mode.commitTyping();
    expect(o.s.noteAt(2, 0)?.text).toBe('check this yield');
    // (nothing being typed: nothing changes)
    const edits = o.wb.edits;
    o.mode.commitTyping();
    expect(o.wb.edits).toBe(edits);
  }, SLOW);
});

describe('Page Layout view', () => {
  it('double-clicking a header opens Header and Footer rather than a cell', () => {
    const o = open();
    put(o, [[0, 0, 'x']]);
    o.wb.edit('Page Layout', () => o.s.setViewOpts({ layout: 'pageLayout' }));
    const opened = vi.spyOn(o.view.host, 'headerFooter').mockImplementation(() => {});
    o.view.layout();
    const x = o.view.HW + o.view.cols.pos(0) + 20;
    // (the first page's margin is in view when the sheet is scrolled to its top)
    const header = { x, y: o.view.HH + o.view.rows.pos(0) - 20 };
    expect(o.view.cellRect(0, 0).y).toBe(o.view.HH + o.view.rows.pos(0));
    expect(o.view.headerFooterAt(header.x, header.y)).toBe(true);
    // what a browser sends: a pointerdown's detail is always 0
    o.press(header); o.press(header); o.mouse('dblclick', header, { detail: 2 });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(o.view.editing).toBeNull();
    // a cell still opens for typing, and the column letters are no header
    const cell = { x, y: o.view.HH + o.view.rows.pos(1) + 5 };
    o.mouse('dblclick', cell, { detail: 2 });
    expect(o.view.editing).not.toBeNull();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(o.view.headerFooterAt(x, 5)).toBe(false);
    // the second page's header too, past the first page's last row
    const second = o.view.rows.pos(o.view.pageGrid.rowStarts[1]);
    o.sc.scrollTop = second - 200;
    expect(o.view.headerFooterAt(x, o.view.HH + 200 - 20)).toBe(true);
    expect(o.view.headerFooterAt(x, o.view.HH + 200 + 20)).toBe(false);
  }, SLOW);
});

describe('wrapped text', () => {
  /** The rectangles as thin as an underline that were drawn from `x` on, `w` wide. */
  const lines = () => drawn.filter((d) => d.op === 'rect' && d.h === 1);

  it('underline shows under each wrapped line', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      const o = open();
      o.wb.edit('Typing', () => { o.s.setInput(0, 0, 'Compound\nyield'); o.s.patchStyle(range(0, 0, 0, 0), { wrap: true, underline: true, align }); });
      settleFrames();
      drawn = [];
      o.view.draw();
      const words = drawn.filter((d) => d.op === 'text' && (d.text === 'Compound' || d.text === 'yield'));
      expect(words).toHaveLength(2);
      for (const t of words) expect(lines().some((l) => l.x === t.x && l.y === t.y + 2 && l.w === 6 * t.text!.length), `${align} ${t.text}`).toBe(true);
      o.wb.edit('Underline', () => o.s.patchStyle(range(0, 0, 0, 0), { underline: undefined }));
      drawn = [];
      o.view.draw();
      expect(lines().some((l) => words.some((t) => l.x === t.x && l.y === t.y + 2))).toBe(false);
    }
  }, SLOW);

  it('a line break typed with Alt+Enter turns on Wrap Text in the same step', () => {
    const o = open();
    o.type('Compound');
    o.key('Enter', { altKey: true }, o.view.input.el);
    o.view.input.setRangeText('yield (%)', 9, 9, 'end');
    o.key('Enter', {}, o.view.input.el);
    expect(o.s.cell(0, 0)?.input).toBe('Compound\nyield (%)');
    expect(o.s.styleAt(0, 0)?.wrap).toBe(true);
    // two lines are taller than the standard row
    expect(o.view.rowHeight(0)).toBeGreaterThan(o.view.rowHeight(5));
    // AutoFit fits the wider line, not both in a row
    o.view.autoFit('col', 0);
    expect(o.s.colWidths.get(0)).toBe(9 * 6 + 10);
    o.mode.undo(); o.mode.undo();
    expect(o.s.cell(0, 0)?.input).toBeUndefined();
    expect(o.s.styleAt(0, 0)?.wrap).toBeFalsy();
  }, SLOW);

  it('a line break typed into several cells wraps each, and one typed in a formula or already there wraps none', () => {
    const o = open();
    o.view.select(range(0, 0, 1, 0), { r: 0, c: 0 });
    o.type('a\nb');
    o.key('Enter', { ctrlKey: true }, o.view.input.el);
    expect([0, 1].map((r) => o.s.styleAt(r, 0)?.wrap)).toEqual([true, true]);
    o.view.selectCell(0, 1);
    o.type('=1+\n1');
    o.view.commitEdit();
    expect(o.s.value(0, 1)).toBe(2);
    expect(o.s.styleAt(0, 1)?.wrap).toBeFalsy();
    // Wrap Text taken off by hand stays off when the text is changed
    o.wb.edit('Wrap Text', () => o.s.patchStyle(range(0, 0, 0, 0), { wrap: undefined }));
    o.view.selectCell(0, 0);
    o.type('a\nc');
    o.view.input.setRangeText('', 0, 0);
    o.view.editing.original = 'a\nb';
    o.view.commitEdit();
    expect(o.s.cell(0, 0)?.input).toBe('a\nc');
    expect(o.s.styleAt(0, 0)?.wrap).toBeFalsy();
  }, SLOW);
});

describe('selecting', () => {
  it('Ctrl+Shift+Home and Ctrl+Shift+End extend the selection', () => {
    const o = open();
    put(o, [[9, 4, 'last']]);
    o.view.selectCell(4, 2);
    o.key('End', { ctrlKey: true, shiftKey: true });
    expect(o.view.sel.range).toEqual(range(4, 2, 9, 4));
    expect(o.view.sel.active).toEqual({ r: 4, c: 2 });
    o.key('Home', { ctrlKey: true, shiftKey: true });
    expect(o.view.sel.range).toEqual(range(0, 0, 4, 2));
    // without Shift they move, as before
    o.key('End', { ctrlKey: true });
    expect(o.view.sel.range).toEqual(range(9, 4, 9, 4));
  }, SLOW);

  it('Shift+Home keeps the rows selected', () => {
    const o = open();
    o.view.select(range(1, 1, 9, 2), { r: 1, c: 1 });
    o.key('Home', { shiftKey: true });
    expect(o.view.sel.range).toEqual(range(1, 0, 9, 1));
  }, SLOW);

  it('Ctrl+click on column letters and row numbers keeps what is selected', () => {
    const o = open();
    put(o, [[0, 0, 'a'], [0, 1, 'b'], [0, 2, 'c'], [4, 1, 'd']]);
    o.press(o.at(-1, 0));
    o.press(o.at(-1, 2), { ctrlKey: true });
    expect(o.view.areas()).toEqual([col(2), col(0)]);
    o.key('Delete');
    expect([0, 1, 2].map((c) => o.s.value(0, c) ?? null)).toEqual([null, 'b', null]);
    o.mode.undo();
    expect([0, 1, 2].map((c) => o.s.value(0, c))).toEqual(['a', 'b', 'c']);
    // dragging on over more letters keeps them too, and a plain click starts again
    o.press(o.at(-1, 0));
    o.mouse('pointerdown', o.at(-1, 2), { ctrlKey: true });
    o.mouse('pointermove', o.at(-1, 3), { ctrlKey: true });
    o.mouse('pointerup', o.at(-1, 3), { ctrlKey: true });
    expect(o.view.areas()).toEqual([col(2, 3), col(0)]);
    o.press(o.at(1, -1));
    expect(o.view.areas()).toEqual([rowRange(1)]);
    o.press(o.at(4, -1), { metaKey: true });
    expect(o.view.areas()).toEqual([rowRange(4), rowRange(1)]);
  }, SLOW);

  it('a right-click inside any selected block keeps the whole selection', () => {
    const o = open();
    const menu = vi.spyOn(o.view.host, 'contextMenu').mockImplementation(() => {});
    o.view.selectAreas([range(0, 2, 4, 2), range(0, 0, 4, 0)]);
    o.mouse('contextmenu', o.at(1, 0));
    expect(o.view.areas()).toEqual([range(0, 0, 4, 0), range(0, 2, 4, 2)]);
    expect(o.view.sel.active).toEqual({ r: 1, c: 0 });
    // whole columns too
    o.press(o.at(-1, 0));
    o.press(o.at(-1, 2), { ctrlKey: true });
    o.mouse('contextmenu', o.at(-1, 0));
    expect(o.view.areas()).toEqual([col(0), col(2)]);
    // outside them, the cell clicked is selected
    o.mouse('contextmenu', o.at(3, 4));
    expect(o.view.areas()).toEqual([range(3, 4, 3, 4)]);
    expect(menu).toHaveBeenCalledTimes(3);
  }, SLOW);

  it('double-clicking a border fits every whole column selected, in one step', () => {
    const o = open();
    put(o, [[0, 0, 'Ethanol'], [0, 1, 'Dichloromethane'], [0, 2, 'Diisopropylamine'], [0, 3, 'x']]);
    o.view.select(col(0, 1), { r: 0, c: 0 });
    o.press(o.at(-1, 2), { ctrlKey: true });
    const right = { x: o.view.HW + o.view.cols.pos(1), y: 5 };
    o.mouse('dblclick', right, { detail: 2 });
    expect([0, 1, 2, 3].map((c) => o.s.colWidths.get(c))).toEqual([7 * 6 + 10, 15 * 6 + 10, 16 * 6 + 10, undefined]);
    o.mode.undo();
    expect([0, 1, 2].map((c) => o.s.colWidths.get(c))).toEqual([undefined, undefined, undefined]);
    // a border outside the selection fits only its own column
    o.view.select(col(0), { r: 0, c: 0 });
    o.mouse('dblclick', { x: o.view.HW + o.view.cols.pos(2), y: 5 }, { detail: 2 });
    expect([0, 1, 2].map((c) => o.s.colWidths.get(c))).toEqual([undefined, 15 * 6 + 10, undefined]);
  }, SLOW);

  it('Ctrl+arrow passes over hidden rows and columns', () => {
    const o = open();
    put(o, Array.from({ length: 10 }, (_, r): [number, number, string] => [r, 0, String(r + 1)]));
    o.wb.edit('Filter', () => { for (const r of [4, 8, 9]) o.s.setRowHidden(r, true); });
    o.view.selectCell(0, 0);
    o.key('ArrowDown', { ctrlKey: true });
    expect(o.view.sel.active).toEqual({ r: 7, c: 0 });
    // from the last filled row shown: on past the data, never onto a hidden row
    o.key('ArrowDown', { ctrlKey: true });
    expect(o.s.hiddenRows.has(o.view.sel.active.r)).toBe(false);
    expect(o.view.sel.active.r).toBe(10);
    // up again, with the first row hidden
    o.wb.edit('Hide', () => o.s.setRowHidden(0, true));
    o.view.selectCell(7, 0);
    o.key('ArrowUp', { ctrlKey: true });
    expect(o.view.sel.active).toEqual({ r: 1, c: 0 });
    o.key('ArrowUp', { ctrlKey: true });
    expect(o.view.sel.active).toEqual({ r: 1, c: 0 });
    // across, past a hidden column that holds the only text there
    put(o, [[1, 3, 'x']]);
    o.wb.edit('Hide', () => o.s.setColHidden(3, true));
    o.key('ArrowRight', { ctrlKey: true });
    expect(o.view.sel.active).toEqual({ r: 1, c: 4 });
  }, SLOW);
});

describe('zoom and split panes', () => {
  it('the upper and left panes, and other sheets, keep their place when zoomed', () => {
    const o = open(['A', 'B']);
    put(o, [[300, 40, 'end']]);
    o.wb.edit('Split', () => o.s.setSplit({ rows: 5, cols: 2 }));
    o.view.layout();
    const p = o.view.panes();
    p.top = o.view.rows.pos(100);
    p.left = o.view.cols.pos(10);
    o.view.goSheet(1);
    o.sc.scrollTop = o.view.rows.pos(50);
    o.view.goSheet(0);
    o.view.setZoom(2);
    expect(o.view.rows.at(o.view.panes().top + 1)).toBe(100);
    expect(o.view.cols.at(o.view.panes().left + 1)).toBe(10);
    o.view.goSheet(1);
    expect(o.view.rows.at(o.sc.scrollTop + 1)).toBe(50);
  }, SLOW);
});

describe('renaming a sheet tab', () => {
  it('goes on while answers arrive, and the new name is taken when it is done', () => {
    const o = open(['Sheet1', 'Sheet2']);
    o.view.renameSheet(0);
    const box = document.querySelector<HTMLInputElement>('.sh-tab-name')!;
    box.value = 'Scre';
    o.view.refresh();
    expect(box.isConnected).toBe(true);
    expect(o.wb.sheets[0].name).toBe('Sheet1');
    box.value = 'Screen';
    o.key('Enter', { isComposing: true }, box);
    expect(box.isConnected).toBe(true);
    o.key('Enter', {}, box);
    expect(o.wb.sheets[0].name).toBe('Screen');
    expect([...document.querySelectorAll('.sh-tab')].map((x) => x.textContent)).toEqual(['Screen', 'Sheet2']);
    // the tabs follow changes again afterwards
    o.wb.edit('Rename Sheet', () => o.wb.sheets[1].rename('Data'));
    o.view.refresh();
    expect([...document.querySelectorAll('.sh-tab')].map((x) => x.textContent)).toEqual(['Screen', 'Data']);
  }, SLOW);

  it('a name still being typed is taken when the file is saved or another sheet shows', () => {
    const o = open(['Sheet1', 'Sheet2']);
    o.view.renameSheet(0);
    document.querySelector<HTMLInputElement>('.sh-tab-name')!.value = 'Scope';
    o.mode.commitTyping();
    expect(o.wb.sheets[0].name).toBe('Scope');
    o.view.renameSheet(0);
    document.querySelector<HTMLInputElement>('.sh-tab-name')!.value = 'Scope 2';
    o.view.goSheet(1);
    expect(o.wb.sheets[0].name).toBe('Scope 2');
    expect(document.querySelectorAll('.sh-tab-name')).toHaveLength(0);
  }, SLOW);
});

describe('input methods', () => {
  it('Enter and Escape for a word being composed leave the cell open', () => {
    const o = open();
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      for (const k of ['Enter', 'Escape', 'Tab']) {
        o.type('収率');
        const e = o.key(k, init, o.view.input.el);
        expect(e.defaultPrevented).toBe(false);
        expect(o.view.editing).not.toBeNull();
        expect(o.view.input.value).toBe('収率');
        o.view.cancelEdit();
      }
    }
    // the formula bar the same
    o.type('収率');
    o.key('Enter', { isComposing: true }, o.priv.bar);
    expect(o.view.editing).not.toBeNull();
    o.key('Enter', {}, o.view.input.el);
    expect(o.s.value(0, 0)).toBe('収率');
  }, SLOW);

  it('Enter and Escape for a word being composed leave a note, a comment and a text box open', async () => {
    const o = open();
    await o.priv.notes.newNote();
    o.key('Escape', { isComposing: true }, document.querySelector<HTMLElement>('.sh-note-input')!);
    expect(document.querySelector('.sh-note-input')).not.toBeNull();
    o.priv.notes.close();
    o.view.selectCell(1, 0);
    await o.priv.notes.newComment();
    const box = document.querySelector<HTMLTextAreaElement>('.cmt-input')!;
    box.value = '確認';
    o.key('Enter', { isComposing: true }, box);
    expect(o.s.noteAt(1, 0)).toBeUndefined();
    o.key('Enter', {}, box);
    expect(o.s.noteAt(1, 0)?.text).toBe('確認');
    o.priv.objects.insertTextBox();
    o.key('Escape', { isComposing: true }, document.querySelector<HTMLElement>('.sh-object-text')!);
    expect(document.querySelector('.sh-object-text')).not.toBeNull();
  }, SLOW);
});
