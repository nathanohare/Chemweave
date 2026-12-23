// @vitest-environment jsdom
//
// Spreadsheet: what the outline's commands show again on a filtered list, and structures typed, pasted or
// drawn below the rows a property column works out. Numbers and plain words only, no chemistry values.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { type Range } from '../src/sheet/refs';
import { autoOutline, clearOutline, group, outlineGroups, removeSubtotals, setCollapsed, showLevel, ungroup } from '../src/sheet/outline';
import { smilesPrefs } from '../src/sheet/smiles-cells';
import { ToolWindow } from '../src/ui/tool-window';
import { Doc } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const drawing = () => { const d = new Doc(); d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 10); d.addBond(a.id, b.id); }); return d.contents(); };

const draws = smilesPrefs.draw;
beforeEach(() => { stubBrowser(); smilesPrefs.draw = true; });
afterEach(() => { ToolWindow.open?.close(); smilesPrefs.draw = draws; document.body.replaceChildren(); vi.unstubAllGlobals(); });

/** Rows 1 to 6 hold 1 to 6 under a heading; rows 2 to 4 are a group; a filter keeps 3 and more, so it hides rows 1 and 2. */
function list(filter = true): { wb: Workbook; s: Sheet; hidden: () => number[]; fold: () => void } {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('fill', () => ['mL', '1', '2', '3', '4', '5', '6'].forEach((t, r) => s.setInput(r, 0, t)));
  wb.edit('Group', () => { group(s, 'row', 2, 4); });
  if (filter) wb.edit('Filter', () => { s.setFilter({ range: R(0, 0, 6, 0), conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } }); s.applyFilter(); });
  return {
    wb, s, hidden: () => [...s.hiddenRows.keys()].sort((a, b) => a - b),
    fold: () => wb.edit('Hide Detail', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true)),
  };
}

describe('Outline commands on a filtered list', () => {
  const ways: Record<string, (s: Sheet) => unknown> = {
    'Clear Outline': (s) => clearOutline(s, 'row'),
    Ungroup: (s) => ungroup(s, 'row', 2, 4),
    'Show Detail': (s) => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], false),
    'the level buttons': (s) => showLevel(s, 'row', 2),
  };

  it('leave the rows the filter hides hidden, and show the ones they folded away', () => {
    for (const [name, way] of Object.entries(ways)) {
      const l = list();
      expect(l.hidden()).toEqual([1, 2]);
      l.fold();
      expect(l.hidden()).toEqual([1, 2, 3, 4]);
      l.wb.edit(name, () => { way(l.s); });
      expect(l.hidden(), name).toEqual([1, 2]);
      l.wb.undo();
      expect(l.hidden(), name).toEqual([1, 2, 3, 4]);
    }
  });

  it('show every row they folded away where there is no filter', () => {
    for (const [name, way] of Object.entries(ways)) {
      const l = list(false);
      l.fold();
      l.wb.edit(name, () => { way(l.s); });
      expect(l.hidden(), name).toEqual([]);
    }
  });

  it('Auto Outline too, for the rows that come out of a group', () => {
    const l = list();
    l.wb.edit('Sum', () => l.s.setInput(7, 0, '=SUM(A6:A7)'));
    l.fold();
    // (only rows 5 and 6 are added up, so rows 2 to 4 are in no group any more)
    l.wb.edit('Auto Outline', () => { autoOutline(l.s, R(0, 0, 7, 0)); });
    expect([...l.s.rowLevels.keys()].sort()).toEqual([5, 6]);
    expect(l.hidden()).toEqual([1, 2]);
  });
});

describe('Rows hidden by hand in an open group', () => {
  const byHand = () => { const l = list(false); l.wb.edit('Hide Rows', () => { for (const r of [2, 3, 4]) l.s.setRowHidden(r, true); }); return l; };

  it('stay hidden with Remove All when they are the whole group', () => {
    const l = byHand();
    l.wb.edit('Remove All', () => { removeSubtotals(l.s, R(0, 0, 6, 0)); });
    expect(l.hidden()).toEqual([2, 3, 4]);
  });

  it('stay hidden with Clear Outline and Ungroup', () => {
    for (const way of [(s: Sheet) => clearOutline(s, 'row'), (s: Sheet) => ungroup(s, 'row', 2, 4)]) {
      const l = byHand();
      l.wb.edit('out', () => { way(l.s); });
      expect(l.hidden()).toEqual([2, 3, 4]);
      expect(l.s.rowLevels.size).toBe(0);
    }
  });
});

describe('Below the last row a property column works out', () => {
  /** Names in column A down to row 3, and column B working out their lengths. */
  const table = (host: object = {}) => {
    const r = rig(['Sheet1'], { toStructure: async () => ({ contents: drawing(), notes: [] }), ...host } as never), s = r.wb.sheet;
    r.wb.edit('set up', () => { s.setInput(0, 0, 'Name'); s.setInput(1, 0, 'x'); s.setInput(2, 0, 'y'); s.setColDef(1, { formula: '=LEN(A2)', firstRow: 1 } as never); });
    return { ...r, s };
  };

  it('SMILES typed there is drawn, and SMILES typed over a row it works out stays text', async () => {
    const r = table();
    for (const [row, drawn] of [[6, true], [2, false]] as const) {
      r.wb.edit('type', () => r.s.setInput(row, 1, 'c1ccccc1'));
      await r.priv.typedStructure(row, 1, 'c1ccccc1');
      expect(!!r.s.cell(row, 1)?.structure, `row ${row}`).toBe(drawn);
    }
  });

  it('SMILES pasted there is drawn, but not in the rows it works out', async () => {
    const r = table();
    r.wb.edit('Paste', () => { for (let row = 2; row <= 5; row++) r.s.setInput(row, 1, 'c1ccccc1'); });
    await r.priv.pastedSmiles(r.s, R(2, 1, 5, 1));
    expect([2, 3, 4, 5].map((row) => !!r.s.cell(row, 1)?.structure)).toEqual([false, true, true, true]);
  });

  it('Draw Structure on text there says that Delete makes room', () => {
    const r = table({ editStructure: () => { throw new Error('opened'); } });
    r.wb.edit('type', () => r.s.setInput(6, 1, 'note'));
    r.mode.drawStructure(6, 1);
    expect(r.flashes.at(-1)).toMatch(/B7 holds text or a number: press Delete first/);
    // over a row the column works out, Delete would bring the worked out value back
    r.wb.edit('type', () => r.s.setInput(2, 1, 'note'));
    r.mode.drawStructure(2, 1);
    expect(r.flashes.at(-1)).toMatch(/its column calculates a property/);
  });
});

it('a drawing says so when it replaces what was typed in its cell while the drawing window was open', () => {
  let ok: (c: unknown) => void = () => {};
  const r = rig(['Sheet1'], { editStructure: (_c: unknown, _t: string, done: (c: unknown) => void) => { ok = done; } } as never), s = r.wb.sheet;
  r.mode.drawStructure(1, 0);
  r.wb.edit('type', () => s.setInput(1, 0, '42'));
  ok(drawing());
  expect(s.cell(1, 0)?.structure).toBeTruthy();
  expect(r.flashes.join(' ')).toMatch(/replaced what was typed in A2 .*Undo brings it back/);
  r.wb.undo();
  expect(s.value(1, 0)).toBe(42);
  // and nothing is said where nothing was typed
  r.flashes.length = 0;
  r.mode.drawStructure(4, 0);
  ok(drawing());
  expect(r.flashes.join(' ')).not.toMatch(/replaced/);
});
