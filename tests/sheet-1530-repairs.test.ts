// @vitest-environment jsdom
//
// Spreadsheet screens: typing, deleting and pasting in a filtered list, pasting over merged cells, a
// reply left unfinished, Find & Select in a merged cell, property columns lower on a sheet, validation
// rules cleared from their first cell, list items shown alike, a dashboard scrolled by touch, and
// web addresses in Queries & Connections.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { setReviewAuthor } from '../src/document/revisions';
import { newValidation } from '../src/sheet/validation';
import { newDashboard, type SlicerTile } from '../src/sheet/dashboard';
import { SheetValidation } from '../src/ui/sheet-validation-ui';
import { withKind } from '../src/ui/sheet-chart-ui';
import { chartFromRange } from '../src/sheet/chart';
import { sourceText } from '../src/sheet/query';
import { MAX_COLS, MAX_ROWS, parseRange } from '../src/sheet/refs';
import type { Sheet } from '../src/sheet/workbook';
import type { SheetModeHost } from '../src/ui/sheet-mode';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => {
  stubBrowser();
  setReviewAuthor('Researcher');
  Element.prototype.setPointerCapture ??= () => {};
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const R = (t: string) => parseRange(t)!;
const column = (s: Sheet, block: string) => { const { r1, r2, c1 } = R(block); return Array.from({ length: r2 - r1 + 1 }, (_, i) => s.cell(r1 + i, c1)?.input ?? ''); };

function open(rows: (string | number)[][], at = 'A1') {
  // (a clipboard that gives back what was copied)
  const clip: { own?: string; text?: string } = {};
  const o = rig(['Data', 'Other'], {
    writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
    readCells: async () => ({ own: clip.own, text: clip.text }),
  } as unknown as Partial<SheetModeHost>);
  const s = o.wb.sheet, view = o.priv.view, from = R(at);
  const put = (cells: (string | number)[][], to = from) => o.wb.edit('type', () => cells.forEach((row, i) => row.forEach((v, j) => { if (v !== '') s.setInput(to.r1 + i, to.c1 + j, String(v)); })));
  put(rows);
  const select = (block: string) => { const r = R(block); view.select(r, { r: r.r1, c: r.c1 }); };
  return { ...o, s, view, put, select };
}
/** A list with the rows of key b hidden: rows 3 and 5. */
function filtered() {
  const o = open([['Key', 'n'], ['a', 1], ['b', 20], ['a', 30], ['b', 40], ['a', 50]]);
  o.wb.edit('filter', () => o.s.setFilter({ range: R('A1:B6'), conditions: { 0: { kind: 'values', allowed: ['a'] } } }));
  expect([...o.s.hiddenRows.keys()]).toEqual([2, 4]);
  return o;
}

describe('a filtered list keeps its hidden records', () => {
  it('when Delete clears the cells selected', () => {
    const o = filtered();
    o.select('B2:B6');
    o.view.clearSelection();
    expect(column(o.s, 'B2:B6')).toEqual(['', '20', '', '40', '']);
  });

  it('when Ctrl+Enter types into the cells selected', () => {
    const o = filtered();
    o.select('B2:B6');
    o.view.editCell('');
    o.view.input.setRangeText('9', 0, 0, 'end');
    o.view.input.el.dispatchEvent(new Event('input'));
    o.view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(column(o.s, 'B2:B6')).toEqual(['9', '20', '9', '40', '9']);
  });

  it('when one copied cell is pasted over the cells selected', async () => {
    const o = filtered();
    o.put([[7]], R('D1'));
    o.select('D1');
    await o.priv.copy();
    o.select('B2:B6');
    await o.priv.paste(null);
    expect(column(o.s, 'B2:B6')).toEqual(['7', '20', '7', '40', '7']);
  });
});

describe('a filtered list keeps its hidden records, of what Home clears', () => {
  it('Clear All, and Clear Formats of whole columns', () => {
    const o = filtered();
    o.wb.edit('look', () => o.s.patchStyle({ r1: 0, c1: 1, r2: MAX_ROWS - 1, c2: 1 }, { bold: true }));
    const priv = o.priv as unknown as { run(name: string): boolean };
    o.select('B1:B1048576');
    priv.run('clear-formats');
    expect([1, 2, 3, 4, 5].map((r) => !!o.s.styleAt(r, 1)?.bold)).toEqual([false, true, false, true, false]);
    o.select('B2:B6');
    priv.run('clear-all');
    expect(column(o.s, 'B1:B6')).toEqual(['n', '', '20', '', '40', '']);
  });

  it('Delete on whole rows of a long list is quick', () => {
    const o = open([['Key', 'n'], ...Array.from({ length: 12000 }, (_, i) => [i % 2 ? 'b' : 'a', i])]);
    o.wb.edit('filter', () => o.s.setFilter({ range: R('A1:B12001'), conditions: { 0: { kind: 'values', allowed: ['a'] } } }));
    o.view.select({ r1: 1, c1: 0, r2: 12000, c2: MAX_COLS - 1 }, { r: 1, c: 0 });
    o.view.clearSelection();
    expect(column(o.s, 'B2:B5')).toEqual(['', '1', '', '3']);
  }, 5000);
});

describe('several cells pasted over a merged block', () => {
  const pasted = async (what: 'all' | 'values') => {
    const o = open([[1, 2], [3, 4]]);
    o.wb.edit('merge', () => o.s.merge(R('D1:E2')));
    o.select('A1:B2');
    await o.priv.copy();
    o.select('D1:E2');
    await o.priv.paste(null, what);
    return o;
  };

  it('are all seen: the block is unmerged, in the same step', async () => {
    const o = await pasted('all');
    expect([column(o.s, 'D1:D2'), column(o.s, 'E1:E2')]).toEqual([['1', '3'], ['2', '4']]);
    expect(o.s.merges).toEqual([]);
    o.wb.undo();
    expect(o.s.merges).toEqual([R('D1:E2')]);
  });

  it('are refused by Paste Values, which says why', async () => {
    const o = await pasted('values');
    expect([column(o.s, 'D1:D2'), column(o.s, 'E1:E2')]).toEqual([['', ''], ['', '']]);
    expect(o.s.merges).toEqual([R('D1:E2')]);
    expect(o.flashes.at(-1)).toMatch(/D1:E2 is merged/);
  });

  it('are refused by Paste Special ▸ Values too, and shown by its All', async () => {
    const o = await pasted('values');
    o.select('A1:B2');
    await o.priv.copy();
    o.select('D1:E2');
    const priv = o.priv as unknown as { pasteWith(x: object): Promise<void> };
    await priv.pasteWith({ what: 'values' });
    expect(column(o.s, 'E1:E2')).toEqual(['', '']);
    expect(o.flashes.at(-1)).toMatch(/D1:E2 is merged/);
    await priv.pasteWith({ what: 'all' });
    expect([o.s.merges, column(o.s, 'E1:E2')]).toEqual([[], ['2', '4']]);
  });

  it('are refused when they are what one formula spilled', async () => {
    const o = open([['=SEQUENCE(1,2)']]);
    o.wb.edit('merge', () => o.s.merge(R('A3:B3')));
    o.select('A1:B1');
    await o.priv.copy();
    o.select('A3:B3');
    await o.priv.paste(null, 'values');
    expect(column(o.s, 'B3:B3')).toEqual(['']);
    expect(o.flashes.at(-1)).toMatch(/A3:B3 is merged/);
  });
});

describe('a reply being typed', () => {
  it('goes into the comment when the tab is left', async () => {
    const o = open([['Pd']]);
    o.wb.edit('note', () => o.s.setNote(0, 0, { text: 'check this yield', kind: 'comment', author: 'Researcher' } as never));
    o.select('A1');
    o.priv.notes.open(o.s, 0, 0, true);
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Reply')!.click();
    const box = [...document.querySelectorAll<HTMLTextAreaElement>('.cmt-input')].at(-1)!;
    box.focus();
    box.value = 'checked';
    box.dispatchEvent(new Event('input'));
    o.mode.leave();
    expect(o.s.noteAt(0, 0)?.replies?.map((r) => r.text)).toEqual(['checked']);
  });
});

describe('Find & Select, with a merged cell selected', () => {
  it('looks over the whole sheet, as with any one cell selected', () => {
    const o = open([['title', ''], [1, '=A2*2'], [2, '=A3*2']]);
    o.wb.edit('merge', () => o.s.merge(R('A1:B1')));
    o.select('A1:B1');
    o.priv.findSelectMenu(10, 10);
    [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Formulas').at(-1)!.click();
    expect(o.view.areas()).toEqual([R('B2:B3')]);
  });
});

describe('Insert Property Columns beside SMILES lower on the sheet', () => {
  it('writes no title over the row above them', () => {
    const o = open([['CCO'], ['CC(=O)O']], 'A4');
    o.put([['Notes on these two']], R('B3'));
    o.priv.insertPropertyColumns(o.s, 0, [{ name: 'MW' }], R('A4:A5'));
    expect(o.s.colDefs.get(1)).toMatchObject({ firstRow: 3, formula: '=MW(A4)' });
    expect(o.s.cell(2, 1)?.input).toBeUndefined();
  });
});

describe('a validation formula cleared from its first cell', () => {
  it('still compares each other cell with its own row', () => {
    const o = open([['', '']]);
    o.wb.edit('rule', () => o.s.setValidations([newValidation([R('B2:B20')], { kind: 'custom', value1: '=B2>A2' })]));
    o.select('B2');
    o.priv.validation.dialog();
    settleFrames();
    [...document.querySelectorAll('dialog.dv-dialog button')].find((b) => b.textContent === 'Clear All')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(o.s.validationAt(1, 1)).toBeFalsy();
    expect(o.s.validations.map((v) => v.value1)).toEqual(['=B3>A3']);
  });
});

describe('list items that show the same', () => {
  it('each put in their own cell\'s value', () => {
    const o = open([]);
    o.wb.edit('fill', () => {
      ['121.93', '121.94'].forEach((v, i) => o.s.setCell(i, 0, { input: v, style: { numFmt: '0.0' } }));
      o.s.setValidations([newValidation([R('C1')], { kind: 'list', value1: '=$A$1:$A$2' })]);
    });
    new SheetValidation({ view: o.view, edit: (label: string, fn: (s: Sheet) => void) => o.wb.edit(label, () => fn(o.s)), flash: vi.fn() } as never).dropDown(0, 2, { x: 0, y: 0 });
    const items = [...document.querySelectorAll<HTMLButtonElement>('.sh-drop button')].filter((b) => b.textContent === '121.9');
    expect(items).toHaveLength(2);
    items[1].click();
    expect(o.s.value(0, 2)).toBe(121.94);
  });
});

describe('a bar chart made a column chart', () => {
  it('has its gridlines across the values, also one saved with them the wrong way round', () => {
    const o = open([['Metal', 'Yield'], ['Pd', 80], ['Ni', 60]]);
    const bar = chartFromRange(o.s, R('A1:B3'), 'bar');
    for (const c of [bar, { ...bar, x: { ...bar.x, grid: false }, y: { ...bar.y, grid: true } }]) {
      const got = withKind(c, 'column', o.wb);
      expect([!!got.x.grid, !!got.y.grid]).toEqual([false, true]);
    }
  });
});

describe('a dashboard scrolled by touch', () => {
  it('keeps the tile under the finger as it is, and no tile picked', () => {
    const o = open([['Metal', 'Yield'], ['Pd', 80], ['Ni', 60]]);
    const tile: SlicerTile = { id: 1, kind: 'slicer', x: 0, y: 0, w: 3, h: 4, source: { range: 'Data!A1:B3' }, column: 'Metal' };
    o.wb.edit('dash', () => o.wb.sheets[1].setDashboard({ ...newDashboard(), tiles: [tile] }));
    o.view.goSheet(1);
    settleFrames();
    const board = o.view.dash;
    const el = board.el.querySelector('.dash-tile') as HTMLElement, left = el.style.left;
    const send = (type: string, x: number) => el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10, button: 0, buttons: 1 }), { pointerId: 7, pointerType: 'touch', isPrimary: true }));
    send('pointerdown', 10);
    send('pointermove', 400);
    send('pointercancel', 400);
    settleFrames();
    // (the same element: drawn anew, a list being scrolled would be gone from under the finger)
    expect(board.el.querySelector('.dash-tile')).toBe(el);
    expect(el.style.left).toBe(left);
    expect(board.picked).toBeNull();
  });
});

describe('a query\'s source as listed', () => {
  it('shows a web address without its password or key', () => {
    const key = 'https://user:secret@example.org/runs.csv?key=abc123';
    for (const src of [{ kind: 'text', file: key, delimiter: 'auto' }, { kind: 'json', url: key, path: '' }, { kind: 'web', url: key, table: 0 }] as const) {
      const text = sourceText(src as never);
      expect(text).toContain('example.org/runs.csv');
      expect(text).not.toMatch(/secret|abc123/);
    }
    for (const pass of ['s@cret', 's/cret', 's?cret', 's#cret']) expect(sourceText({ kind: 'web', url: `https://user:${pass}@example.org/runs.csv`, table: 0 } as never)).toBe('Web: https://example.org/runs.csv (table 1)');
    expect(sourceText({ kind: 'web', url: 'https://example.org/@list/runs.csv', table: 0 } as never)).toContain('example.org/@list/runs.csv');
  });
});
