// @vitest-environment jsdom
//
// Windows that float beside the sheet (Edit Sparklines, Outline Settings, Change PivotTable Data
// Source) act on what they were opened for as it is now, and a favorite saved from a Faded shape
// gives cells the pale color the shape shows.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rig, stubBrowser, type Rig } from './review-batch12-harness';
import { makeSparklines, type SparklineGroup } from '../src/sheet/sparklines';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { parseRange, rangeName } from '../src/sheet/refs';
import { ToolWindow } from '../src/ui/tool-window';
import { favoriteCellLook, type FavoriteLook } from '../src/favorites';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => stubBrowser());
afterEach(() => { ToolWindow.open?.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const submit = async () => { const d = ToolWindow.open!.d; d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await wait(); return d.querySelector('.tool-error')!.textContent; };
const boxes = () => [...ToolWindow.open!.d.querySelectorAll<HTMLInputElement>('input.ref-box')];
const at = (t: string) => { const R = parseRange(t)!; return { r: R.r1, c: R.c1 }; };
const go = (r: Rig, t: string) => { const R = parseRange(t)!; r.mode.view.select(R, at(t)); };

describe('Edit Group Location & Data', () => {
  function sparks(): Rig & { cells: () => string[] } {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('fill', () => {
      for (let row = 0; row < 8; row++) for (let c = 0; c < 4; c++) s.setInput(row, c, String(row + c));
      s.setSparklines([makeSparklines('line', parseRange('A1:D3')!, parseRange('F1:F3')!) as SparklineGroup]);
    });
    go(r, 'F2');
    r.priv.sparks.clear(false);
    go(r, 'F1');
    r.priv.sparks.editGroup();
    return { ...r, cells: () => s.sparklines.flatMap((g) => g.items.map((it) => `${rangeName({ r1: it.row, c1: it.col, r2: it.row, c2: it.col })} ${it.data}`)) };
  }

  it('Apply without a change leaves a cleared sparkline cleared', async () => {
    const r = sparks();
    expect(r.cells()).toEqual(['F1 A1:D1', 'F3 A3:D3']);
    expect(boxes().map((b) => b.value)).toEqual(['$A$1:$D$3', '$F$1:$F$3']);
    await submit();
    expect(r.cells()).toEqual(['F1 A1:D1', 'F3 A3:D3']);
  });

  it('keeps the gap when the data or the place changes', async () => {
    const r = sparks();
    boxes()[0].value = 'A4:D6';
    boxes()[1].value = 'G1:G3';
    await submit();
    expect(r.cells()).toEqual(['G1 A4:D4', 'G3 A6:D6']);
    r.wb.undo();
    expect(r.cells()).toEqual(['F1 A1:D1', 'F3 A3:D3']);
  });

  it('a longer place gets sparklines in its new cells, not in the gap', async () => {
    const r = sparks();
    boxes()[0].value = 'A1:D5';
    boxes()[1].value = 'F1:F5';
    await submit();
    expect(r.cells()).toEqual(['F1 A1:D1', 'F3 A3:D3', 'F4 A4:D4', 'F5 A5:D5']);
  });

  it('keeps a look given to the group while the window was open', async () => {
    const r = sparks();
    const s = r.wb.sheet;
    r.wb.edit('type', () => s.setSparklines(s.sparklines.map((g) => ({ ...g, kind: 'column' as const }))));
    boxes()[0].value = 'A4:D6';
    await submit();
    expect(s.sparklines[0].kind).toBe('column');
    expect(r.cells()).toEqual(['F1 A4:D4', 'F3 A6:D6']);
  });
});

describe('Outline Settings', () => {
  it('does not change another sheet that is showing when Apply is pressed', async () => {
    const r = rig(['Sheet1', 'Sheet2']);
    r.priv.outline.settings();
    const first = ToolWindow.open!.d.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    first.checked = false;
    r.mode.view.goSheet(1);
    expect(await submit()).toContain('Switch back to Sheet1');
    expect(r.wb.sheets[1].outline?.summaryAbove).toBeFalsy();
    r.mode.view.goSheet(0);
    await submit();
    expect(r.wb.sheets[0].outline?.summaryAbove).toBe(true);
    expect(ToolWindow.open).toBeNull();
  });
});

describe('Change PivotTable Data Source', () => {
  function pivots(): Rig {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('fill', () => {
      [['Catalyst', 'Yield'], ['Pd', '80'], ['Ni', '60'], ['Cu', '50']].forEach((row, i) => row.forEach((v, c) => s.setInput(i, c, v)));
    });
    r.wb.edit('pivot', () => {
      const pt: PivotTable = { id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$3', at: { row: 0, col: 6 }, rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true };
      writePivot(s, pt);
    });
    go(r, 'G2');
    r.priv.pivots.changeSource();
    boxes()[0].value = 'Sheet1!$A$1:$B$4';
    return r;
  }

  it('keeps a report layout chosen while the window was open', async () => {
    const r = pivots(), s = r.wb.sheet;
    r.wb.edit('layout', () => { writePivot(s, { ...s.pivots[0], layout: 'tabular' }); });
    await submit();
    expect(s.pivots[0].layout).toBe('tabular');
    expect(s.pivots[0].source).toContain('$B$4');
    // 80 + 60 + 50
    expect(s.value(s.pivots[0].last!.r2, 7)).toBe(190);
  });

  it('says so, and brings nothing back, when the PivotTable was cleared', async () => {
    const r = pivots(), s = r.wb.sheet;
    r.wb.edit('clear', () => s.setPivots([]));
    expect(await submit()).toContain('no longer on Sheet1');
    expect(s.pivots).toHaveLength(0);
  });
});

describe('a favorite saved from a Faded shape', () => {
  // Faded is the color mixed with 70% white (renderer.ts): 0x1f = 31 → 31 + 224 × 0.7 = 187.8 = bc,
  // 0x5f = 95 → 95 + 160 × 0.7 = 207 = cf, 0xbf = 191 → 191 + 64 × 0.7 = 235.8 = ec
  const PALE = '#bccfec';
  const shape = { filled: true, fill: 'faded', fillColor: '#1f5fbf', color: '#1f5fbf' };

  it('fills cells with the pale color it shows, with a color of its own or its outline\'s', () => {
    expect(favoriteCellLook({ shape } as FavoriteLook)!.patch.fill).toBe(PALE);
    expect(favoriteCellLook({ shape: { ...shape, fillColor: undefined } } as FavoriteLook)!.patch.fill).toBe(PALE);
    expect(favoriteCellLook({ shape: { ...shape, fill: undefined } } as FavoriteLook)!.patch.fill).toBe('#1f5fbf');
    expect(favoriteCellLook({ shape: { ...shape, filled: false } } as FavoriteLook)!.patch.fill).toBeUndefined();
  });

  it('fills a shape on the sheet with it too', () => {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('box', () => s.setObjects([{ id: 1, kind: 'shape', shape: 'rect', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 80, h: 40 } as never]));
    r.mode.view.pickObject(1);
    expect(r.mode.paintFavorite({ shape } as FavoriteLook, 'Pale')).toBe(true);
    expect(s.objects[0].fill).toBe(PALE);
  });
});
