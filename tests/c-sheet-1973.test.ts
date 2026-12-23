// @vitest-environment jsdom
//
// Spreadsheet: commands run while a cell's rule refuses the typing, the Totals Row with rules beside it, a pending
// Cut and sorts elsewhere, and Clear Formats on whole columns of a filtered list (coordinators #1973). One describe
// per line of changes/c-lows-2041.md on the Spreadsheet. Every workbook is built here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { MAX_ROWS, type Range } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { newValidation } from '../src/sheet/validation';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import type { Tab } from '../src/workspace';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

beforeEach(stubBrowser);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

/** The spreadsheet window with a clipboard. */
function window2(whileRead = () => {}) {
  let held: Record<string, string> = {};
  const got = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; }, readCells: async () => { whileRead(); return held; } });
  const { mode, wb } = got;
  const at = (x: Range) => mode.view.select(x, { r: x.r1, c: x.c1 });
  return { ...got, s: wb.sheet, at, paste: async (x: Range) => { at(x); await mode.paste(null); }, cut: async (x: Range) => { at(x); await mode.copy(true); } };
}

describe('a command while a cell\'s rule refuses the typing', () => {
  /** A 7 typed in A1, where only 1 to 5 may be. */
  const refuse = (t: ReturnType<typeof window2>, s: Sheet) => {
    s.wb.edit('rule', () => s.setValidations([newValidation([R(0, 0)], { kind: 'whole', op: 'between', value1: '1', value2: '5' } as never)]));
    t.at(R(0, 0));
    t.mode.view.editCell('7');
  };
  it('doesn\'t say it was done', () => {
    const t = window2();
    t.wb.edit('data', () => [['a', 'b'], ['1', '2'], ['3', '4']].forEach((row, r) => row.forEach((v, c) => t.s.setInput(r + 2, c, v))));
    refuse(t, t.s);
    const commands: (() => void)[] = [
      () => t.priv.toggleFilter(),
      () => t.priv.outline.group(),
      () => t.priv.mergeCells(),
    ];
    for (const run of commands) run();
    t.priv.view.sel.range = R(2, 0, 4, 1);
    for (const run of commands) run();
    expect(t.flashes.filter((m) => /Filter on|grouped|seven levels|Merging/.test(m))).toEqual([]);
    expect(t.s.filter).toBeNull();
    expect(t.s.rowLevels.size).toBe(0);
    expect(t.mode.view.editing).toBeTruthy();
  });
  it('leaves a pending Cut pending when it was a Clear', async () => {
    const t = window2();
    t.wb.edit('data', () => t.s.setInput(2, 0, 'kept'));
    await t.cut(R(2, 0));
    refuse(t, t.s);
    t.priv.run('clear-all');
    t.priv.run('clear-formats');
    expect(t.priv.clip?.cut).toBe(true);
  });
  it('leaves cells cut from another workbook where they are', async () => {
    // (typed while the clipboard was read)
    const other = new Workbook(), t = window2(() => refuse(t, other.sheet));
    t.wb.edit('data', () => t.s.setInput(2, 0, 'kept'));
    await t.cut(R(2, 0));
    t.mode.show({ book: other } as unknown as Tab);
    settleFrames();
    t.at(R(4, 4));
    await t.mode.paste(null);
    expect(t.s.cell(2, 0)?.input).toBe('kept');
    expect(t.flashes.filter((m) => m.includes('Pasted here'))).toEqual([]);
  });
});

describe('Totals Row off, with a rule or formatting added inside an area that had one', () => {
  const table = (before: (s: Sheet) => void) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('data', () => {
      [['A', 'Dose'], ['x', '1'], ['y', '2'], ['under', '9']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
      s.setTables([newTable(R(0, 0, 2, 1), [], 'TableStyleLight1')]);
      before(s);
    });
    const ui = new SheetFormatting({ view: { sheet: s }, edit: (l: string, fn: (s: Sheet) => void) => wb.edit(l, () => fn(s)), flash: () => {} } as never);
    return { wb, s, toggle: () => ui.toggleTotals(s.tables[0]) };
  };
  it('leaves it on its cells', () => {
    const wide = newValidation([R(0, 4, 21, 5)], { kind: 'whole' });
    const t = table((s) => s.setValidations([wide]));
    t.toggle();
    t.wb.edit('rule', () => t.s.setValidations([newValidation([R(4, 4, 9, 5)], { kind: 'list', value1: 'a,b' } as never), ...t.s.validations]));
    t.toggle();
    expect(t.s.validations[0].ranges).toEqual([R(4, 4, 9, 5)]);
    // and a look laid over part of a block of cells that has another
    const u = table((s) => s.patchStyle(R(0, 4, 2000, 25), { fill: '#ffff00' }));
    u.toggle();
    u.wb.edit('fill', () => u.s.patchStyle(R(10, 4, 1500, 25), { fill: '#00ff00' }));
    u.toggle();
    expect([9, 10].map((r) => u.s.shownStyleAt(r, 5)?.fill)).toEqual(['#ffff00', '#00ff00']);
  });
  it('shifts back what was there when it was turned on', () => {
    const t = table((s) => { s.setValidations([newValidation([R(0, 4, 21, 5)], { kind: 'whole' })]); s.patchStyle(R(0, 8, 2000, 30), { fill: '#ffff00' }); });
    t.toggle();
    t.toggle();
    expect(t.s.validations[0].ranges).toEqual([R(0, 4, 21, 5)]);
    expect(t.s.cell(3, 0)?.input).toBe('under');
  });
});

describe('Cut after a sort of its rows, then a sort of others', () => {
  it('still moves the cells, and an Undo of the first sort still ends the cut', async () => {
    for (const undo of [false, true]) {
      const t = window2();
      t.wb.edit('type', () => { ['b', 'a', 'c'].forEach((v, r) => t.s.setInput(r, 0, v)); ['z', 'y'].forEach((v, r) => t.s.setInput(r, 5, v)); });
      t.at(R(0, 0, 2, 0));
      await t.priv.sort(false);
      await t.cut(R(0, 0));
      t.at(R(0, 5, 1, 5));
      await t.priv.sort(false);
      if (undo) { t.wb.undo(); t.wb.undo(); }
      await t.paste(R(0, 2));
      expect([t.s.cell(0, 0)?.input, t.s.cell(0, 2)?.input], String(undo)).toEqual(undo ? ['b', 'a'] : [undefined, 'a']);
    }
  });
});

describe('Clear Formats on whole columns of a filtered list', () => {
  it('keeps the hidden rows\' look as one block for each run of rows, however many columns', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('data', () => {
      s.setInput(0, 0, 'Solvent');
      for (let r = 1; r <= 400; r++) s.setInput(r, 0, r % 2 ? 'THF' : 'DMF');
      s.patchStyle(R(0, 0, MAX_ROWS - 1, 19), { fill: '#00ff00' });
      s.setFilter({ range: R(0, 0, 400, 19), conditions: {} });
    });
    wb.edit('filter', () => s.setCondition(0, { kind: 'values', allowed: ['THF'] }));
    for (let i = 0; i < 2; i++) {
      wb.edit('Clear Formats', () => s.clearShown(R(0, 0, MAX_ROWS - 1, 19), 'formats'));
      expect(s.rangeStyles.length).toBeLessThanOrEqual(200);
      expect([1, 2, 3, 4, 500].map((r) => s.shownStyleAt(r, 12)?.fill)).toEqual([undefined, '#00ff00', undefined, '#00ff00', undefined]);
    }
  });
});
