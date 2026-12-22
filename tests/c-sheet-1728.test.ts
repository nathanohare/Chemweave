// @vitest-environment jsdom
//
// Spreadsheet: names through names, SIGMA's σp⁻, PRODUCT with a 0, a pending Cut, the Total Row, comments, Group and
// the commands run while a cell's rule refuses the typing. Every workbook is built here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { MAX_ROWS, MAX_COLS, type Range } from '../src/sheet/refs';
import { hammettSigma } from '../src/sheet/fn-chem';
import { kpiName, type KpiTile } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { newValidation } from '../src/sheet/validation';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetOutline } from '../src/ui/sheet-outline-ui';
import { setReviewAuthor } from '../src/document/revisions';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

beforeEach(stubBrowser);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('a name that uses a name holding INDIRECT', () => {
  it('is worked out after the cells it reads, and again when they change', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('names', () => wb.setNames([
      { name: 'Twice', formula: '=Factor*2' }, { name: 'Factor', formula: '=Rate' }, { name: 'Rate', formula: '=INDIRECT("G1")' },
    ]));
    wb.edit('type', () => {
      s.setInput(0, 0, '=Factor+1');
      s.setInput(1, 0, '=Twice+1');
      s.setInput(0, 6, '=H1*2');
      s.setInput(0, 7, '10');
    });
    expect([s.value(0, 0), s.value(1, 0)]).toEqual([21, 41]);
    wb.edit('type', () => s.setInput(0, 7, '30'));
    expect([s.value(0, 0), s.value(1, 0)]).toEqual([61, 121]);
    // and after the names change
    wb.edit('names', () => wb.setNames([{ name: 'Factor', formula: '=INDIRECT("G1")' }, { name: 'Twice', formula: '=Factor*2' }]));
    wb.edit('type', () => s.setInput(0, 7, '5'));
    expect([s.value(0, 0), s.value(1, 0)]).toEqual([11, 21]);
  });
  it('follows a filter through a name holding SUBTOTAL', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('names', () => wb.setNames([{ name: 'Shown', formula: '=SUBTOTAL(109,Sheet1!$A$1:$A$3)' }]));
    wb.edit('type', () => { ['1', '2', '3'].forEach((v, r) => s.setInput(r, 0, v)); s.setInput(4, 1, '=Shown'); });
    expect(s.value(4, 1)).toBe(6);
    wb.edit('hide', () => s.setRowHidden(1, true));
    expect(s.value(4, 1)).toBe(4);
  });
  it('ends for names that use each other', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('names', () => wb.setNames([{ name: 'One', formula: '=Two+INDIRECT("B1")' }, { name: 'Two', formula: '=One' }]));
    wb.edit('type', () => s.setInput(0, 0, '=Two'));
    expect(s.value(0, 0)).toMatchObject({ code: expect.stringMatching(/^#/) });
  });
});

describe('SIGMA with para- for a group whose short table has no such value', () => {
  // Hansch, Leo, Taft, Chem. Rev. 1991, 91, 165, Table I: σp NH2 −0.66;
  // Table V: σp⁻ NH2 −0.15, NO2 1.27, N(CH3)2 −0.12, NHCOCH3 −0.46, OC6H5 −0.10, C2H5 −0.19
  it('gives the measured one of the Knowledge Base', () => {
    expect(hammettSigma('NH2', 'para-')).toBe(-0.15);
    expect(hammettSigma('NH2', 'para')).toBe(-0.66);
    expect(hammettSigma('NO2', 'para-')).toBe(1.27);
  });
  it('gives it for each way of writing the group', () => {
    const same = { '-0.12': ['NMe2', 'N(CH3)2'], '-0.46': ['NHAc', 'NHCOMe', 'NHCOCH3'], '-0.1': ['OPh', 'OC6H5'], '-0.19': ['Et', 'C2H5'] };
    for (const [v, groups] of Object.entries(same)) expect(groups.map((g) => hammettSigma(g, 'para-'))).toEqual(groups.map(() => Number(v)));
  });
});

describe('PRODUCT with a 0 after a number past the largest there is', () => {
  it('is 0, as with the 0 first', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('type', () => { s.setInput(0, 2, '=PRODUCT(2+--(A:A=""),0)'); s.setInput(1, 2, '=PRODUCT(0,2+--(A:A=""))'); s.setInput(2, 2, '=PRODUCT(4,5)'); });
    expect([0, 1, 2].map((r) => s.value(r, 2))).toEqual([0, 0, 20]);
  });
});

describe('a KPI tile with a statistic this version doesn\'t have', () => {
  it('says so in its name', () => {
    const t = { id: 1, kind: 'kpi', x: 0, y: 0, w: 3, h: 2, source: { table: 'T' }, column: 'Score', agg: 'mode' } as unknown as KpiTile;
    expect(kpiName(t)).toBe('Unknown statistic of Score');
    expect(kpiName({ ...t, agg: 'average' })).toBe('Average of Score');
  });
});

describe('Clear Formats in a filtered list', () => {
  it('leaves the look of empty cells in the rows the filter hides', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('data', () => {
      ['Solvent', 'THF', 'DMF', 'THF', 'DMF'].forEach((v, r) => s.setInput(r, 0, v));
      // (a block large enough to be kept as one look for its empty cells)
      s.patchStyle(R(1, 1, 2000, 40), { fill: '#ffff00' });
      s.setFilter({ range: R(0, 0, 4, 40), conditions: {} });
    });
    wb.edit('filter', () => s.setCondition(0, { kind: 'values', allowed: ['THF'] }));
    expect([1, 2, 3, 4].map((r) => s.hiddenRows.has(r))).toEqual([false, true, false, true]);
    const fills = () => [1, 2, 3, 4, 10].map((r) => s.shownStyleAt(r, 20)?.fill);
    expect(new Set(fills())).toEqual(new Set(['#ffff00']));
    wb.edit('Clear Formats', () => s.clearShown(R(1, 1, 10, 40), 'formats'));
    expect(fills()).toEqual([undefined, '#ffff00', undefined, '#ffff00', undefined]);
    wb.undo();
    expect(new Set(fills())).toEqual(new Set(['#ffff00']));
    // a whole column with a look of its own
    wb.edit('column', () => s.patchStyle(R(0, 50, MAX_ROWS - 1, 50), { fill: '#00ff00' }));
    wb.edit('Clear Formats', () => s.clearShown(R(0, 50, MAX_ROWS - 1, 50), 'formats'));
    expect([1, 2, 3, 4, 10].map((r) => s.shownStyleAt(r, 50)?.fill)).toEqual([undefined, '#00ff00', undefined, '#00ff00', undefined]);
  });
});

/** The spreadsheet window with a clipboard: `textOnly` for a browser whose clipboard keeps only a table and its text. */
function withClipboard(textOnly = false) {
  let held: Record<string, string> = {};
  const got = rig(['Sheet1'], {
    writeCells: async (own: string, text: string, html: string) => { held = textOnly ? { text, copyId: /="([a-z0-9]+)" /.exec(html)![1] } : { own, text }; },
    readCells: async () => held,
  });
  const { mode, wb } = got;
  const at = (R0: Range) => mode.view.select(R0, { r: R0.r1, c: R0.c1 });
  return { ...got, s: wb.sheet, at, paste: async (R0: Range) => { at(R0); await mode.paste(null); }, cut: async (R0: Range) => { at(R0); await mode.copy(true); } };
}

describe('Undo after Cut, then Paste, where the clipboard keeps only text', () => {
  it('pastes the formula, not the rounded number it showed, and says it copied', async () => {
    const t = withClipboard(true);
    t.wb.edit('type', () => { t.s.patchStyle(R(0, 0), { format: '0.00' }); t.s.setInput(0, 0, '25'); });
    t.wb.edit('type', () => t.s.setInput(0, 0, '=12.3456*2'));
    await t.cut(R(0, 0));
    t.wb.undo();
    await t.paste(R(1, 0));
    expect([t.s.cell(0, 0)?.input, t.s.cell(1, 0)?.input]).toEqual(['25', '=12.3456*2']);
    expect(t.flashes.at(-1)).toContain('copied here, not moved');
  });
});

describe('Cut, then Sort, where equal values change places', () => {
  it('ends the cut, so no other row\'s cell is moved', async () => {
    const t = withClipboard();
    t.wb.edit('type', () => [['b', '50'], ['a', '50']].forEach((row, r) => row.forEach((v, c) => t.s.setInput(r, c, v))));
    await t.cut(R(0, 1));
    t.at(R(0, 0, 1, 1));
    await t.priv.sort(false);
    expect([0, 1].map((r) => t.s.cell(r, 0)?.input)).toEqual(['a', 'b']);
    await t.paste(R(0, 3));
    expect([0, 1].map((r) => t.s.cell(r, 1)?.input)).toEqual(['50', '50']);
    expect(t.s.cell(0, 3)?.input).toBe('50');
  });
  it('ends it with the Undo and the Redo of the sort too', async () => {
    for (const redo of [false, true]) {
      const t = withClipboard();
      t.wb.edit('type', () => [['b', '50'], ['a', '50']].forEach((row, r) => row.forEach((v, c) => t.s.setInput(r, c, v))));
      t.at(R(0, 0, 1, 1));
      await t.priv.sort(false);
      if (redo) t.wb.undo();
      await t.cut(R(0, 1));
      if (redo) t.wb.redo(); else t.wb.undo();
      await t.paste(R(0, 3));
      expect([0, 1].map((r) => t.s.cell(r, 1)?.input)).toEqual(['50', '50']);
    }
  });
  it('stays pending through a sort of other rows', async () => {
    const t = withClipboard();
    t.wb.edit('type', () => { t.s.setInput(0, 1, '50'); ['b', 'a'].forEach((v, r) => t.s.setInput(r + 5, 0, v)); });
    await t.cut(R(0, 1));
    t.at(R(5, 0, 6, 0));
    await t.priv.sort(false);
    await t.paste(R(0, 3));
    expect([t.s.cell(0, 1)?.input, t.s.cell(0, 3)?.input]).toEqual([undefined, '50']);
  });
});

describe('Cut, the note changed, then Paste into another workbook', () => {
  it('takes the note as it is now', async () => {
    const t = withClipboard();
    const note = (text: string) => ({ kind: 'note' as const, author: 'Researcher', date: '2026-01-05T00:00:00Z', text });
    t.wb.edit('type', () => { t.s.setInput(0, 0, '5'); t.s.setNote(0, 0, note('first')); });
    await t.cut(R(0, 0));
    t.wb.edit('note', () => t.s.setNote(0, 0, note('second')));
    const other = new Workbook();
    t.mode.show({ book: other } as never);
    await t.paste(R(2, 2));
    expect(other.sheet.cell(2, 2)?.input).toBe('5');
    expect(other.sheet.noteAt(2, 2)?.text).toBe('second');
    expect([t.s.cell(0, 0)?.input, t.s.noteAt(0, 0)]).toEqual([undefined, undefined]);
  });
});

describe('Cut cells pasted over part of a merged cell', () => {
  it('unmerges it, so no value is hidden under it, in one step', async () => {
    const t = withClipboard();
    // (C5:D5 merged: D5 is under it)
    t.wb.edit('type', () => { ['1', '2'].forEach((v, r) => t.s.setInput(r, 0, v)); t.s.setInput(4, 2, 'x'); t.s.setMerges([R(4, 2, 4, 3)]); });
    await t.cut(R(0, 0, 1, 0));
    await t.paste(R(3, 3));
    const now = () => [t.s.cell(0, 0)?.input, t.s.cell(3, 3)?.input, t.s.cell(4, 3)?.input, t.s.cell(4, 2)?.input, t.s.merges.length];
    expect(now()).toEqual([undefined, '1', '2', 'x', 0]);
    t.wb.undo();
    expect(now()).toEqual(['1', undefined, undefined, 'x', 1]);
  });
  it('keeps a merged cell that moves with the cells', async () => {
    const t = withClipboard();
    t.wb.edit('type', () => { t.s.setMerges([R(0, 0, 1, 0)]); t.s.setInput(0, 0, 'a'); t.s.setInput(2, 0, 'b'); });
    await t.cut(R(0, 0, 2, 0));
    await t.paste(R(1, 0));
    expect(t.s.merges).toEqual([R(1, 0, 2, 0)]);
    expect([1, 3].map((r) => t.s.cell(r, 0)?.input)).toEqual(['a', 'b']);
  });
});

describe('Totals Row off, with formatting beside it', () => {
  function table() {
    const wb = new Workbook(), s = wb.sheet, flashes: string[] = [];
    wb.edit('data', () => {
      [['A', 'Dose'], ['x', '1'], ['y', '2'], ['under', '9']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
      s.setTables([newTable(R(0, 0, 2, 1), [], 'TableStyleLight1')]);
    });
    const ui = new SheetFormatting({ view: { sheet: s }, edit: (l: string, fn: (s: Sheet) => void) => wb.edit(l, () => fn(s)), flash: (m: string) => { flashes.push(m); } } as never);
    return { wb, s, flashes, toggle: () => ui.toggleTotals(s.tables[0]) };
  }
  const fill = { fill: '#ffff00' };

  it('leaves a rule and formatting added beside the row since it was turned on', () => {
    const t = table();
    t.toggle();
    expect(t.s.cell(4, 0)?.input).toBe('under');
    t.wb.edit('rule', () => { t.s.setValidations([newValidation([R(3, 4)], { kind: 'whole' })]); t.s.patchStyle(R(3, 4), fill); t.s.patchStyle(R(4, 4), fill); });
    t.toggle();
    expect(t.s.tables[0].totals).toBeFalsy();
    expect(t.s.validations.map((v) => v.ranges)).toEqual([[R(3, 4)]]);
    expect([3, 4].map((r) => t.s.cell(r, 4)?.style?.fill)).toEqual(['#ffff00', '#ffff00']);
    expect(t.flashes.at(-1)).toContain('were not shifted up');
  });
  it('shifts everything back after On, Off, Undo and Off again', () => {
    const t = table();
    t.wb.edit('fill', () => t.s.patchStyle(R(3, 4), fill));
    const now = () => [t.s.cell(3, 0)?.input, t.s.cell(3, 4)?.style?.fill, t.s.cell(4, 4)?.style?.fill];
    const before = now();
    t.toggle();
    t.toggle();
    expect(now()).toEqual(before);
    t.wb.undo();
    t.toggle();
    expect(now()).toEqual(before);
    expect(t.flashes).toEqual([]);
  });
});

describe('Totals Row off, after the table changed while it was on', () => {
  const rows = (change: (s: Sheet) => void, look: (s: Sheet) => void) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('data', () => {
      [['A', 'Dose'], ['x', '1'], ['y', '2'], ['under', '9']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
      s.setTables([newTable(R(0, 0, 2, 1), [], 'TableStyleLight1')]);
      look(s);
    });
    const ui = new SheetFormatting({ view: { sheet: s }, edit: (l: string, fn: (s: Sheet) => void) => wb.edit(l, () => fn(s)), flash: () => {} } as never);
    ui.toggleTotals(s.tables[0]);
    wb.edit('change', () => change(s));
    ui.toggleTotals(s.tables[0]);
    return s.cell(s.tables[0].range.r2 + 1, 0)?.input;
  };
  const rule = (s: Sheet) => s.setValidations([newValidation([R(1, 4, 99, 4)], { kind: 'whole' })]);
  it('still shifts the rows below back up', () => {
    expect(rows((s) => s.insertRows(1, 1), rule)).toBe('under');
    expect(rows((s) => s.deleteRows(1, 1), rule)).toBe('under');
    // (one look over the table and beside it, cut into pieces)
    expect(rows((s) => s.clear(R(1, 0), 'formats'), (s) => s.patchStyle(R(0, 0, 2000, 25), { fill: '#ffff00' }))).toBe('under');
  });
});

describe('Group on rows past the last in use, to the end of the sheet', () => {
  it('groups as many as it can and says how many', () => {
    const wb = new Workbook(), s = wb.sheet, flashes: string[] = [];
    wb.edit('data', () => s.setInput(0, 0, 'a'));
    const ui = (R0: Range) => new SheetOutline({ view: { sheet: s, sel: { range: R0 } }, edit: (l: string, fn: (s: Sheet) => void) => wb.edit(l, () => fn(s)), flash: (m: string) => { flashes.push(m); } } as never);
    ui(R(50, 0, MAX_ROWS - 1, MAX_COLS - 1)).group();
    expect(s.rowLevels.size).toBe(10000);
    expect(flashes).toEqual(['Only the first 10,000 rows selected are grouped. Select the rest again to group those too.']);
  });
});

describe('a reply given a name after another sheet was shown', () => {
  it('still goes on its comment', async () => {
    setReviewAuthor('');
    let named: (ok: boolean) => void = () => {};
    const t = rig(['Sheet1', 'Sheet2'], { askName: () => new Promise((r) => { named = r; }) });
    const s = t.wb.sheets[0];
    t.wb.edit('comment', () => s.setNote(0, 0, { kind: 'comment', author: 'Researcher', date: '2026-01-05T00:00:00Z', text: 'Repeat this run?' }));
    t.priv.notes.actions(s, 0, 0).reply('Yes, at 0 °C');
    t.wb.active = 1;
    t.mode.view.refresh();
    expect(t.mode.view.sheet).toBe(t.wb.sheets[1]);
    setReviewAuthor('Researcher');
    named(true);
    await new Promise((r) => setTimeout(r, 5));
    setReviewAuthor('');
    expect(s.noteAt(0, 0)?.replies?.map((x) => x.text)).toEqual(['Yes, at 0 °C']);
    t.wb.undo();
    expect(s.noteAt(0, 0)?.replies ?? []).toEqual([]);
  });
});

describe('what is still being typed in a cell', () => {
  const typing = (rule: boolean) => {
    const t = rig();
    const s = t.wb.sheet;
    t.wb.edit('data', () => { s.setInput(0, 0, '1'); if (rule) s.setValidations([newValidation([R(0, 0)], { kind: 'whole', op: 'between', value1: '1', value2: '5' } as never)]); });
    t.mode.view.select(R(0, 0), { r: 0, c: 0 });
    t.mode.view.editCell('7');
    return { ...t, s };
  };
  it('is in the text the Assistant is given, and typing goes on', () => {
    const t = typing(false);
    expect(t.mode.selectedCellsText()).toEqual({ at: 'A1', text: '7' });
    expect(t.mode.view.editing).toBeTruthy();
    expect(t.s.cell(0, 0)?.input).toBe('1');
  });
  it('holds a command back while the cell\'s rule refuses it', () => {
    const t = typing(true);
    const sheets = t.wb.sheets.length;
    t.priv.reagentTable();
    t.priv.data.sortDialog();
    t.priv.data.flashFill();
    t.priv.deleteCells('row');
    t.priv.run('clear-all');
    expect(t.wb.sheets.length).toBe(sheets);
    expect(t.flashes).toEqual([]);
    expect(t.mode.view.editing).toBeTruthy();
    expect(t.s.cell(0, 0)?.input).toBe('1');
  });
});
