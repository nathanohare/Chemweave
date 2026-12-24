// @vitest-environment jsdom
//
// Large blocks in the spreadsheet: rows fitted to an array that fills many cells (a column with Wrap Text on,
// a large font or turned text), and Edit Group Location & Data for sparklines far from each other.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser, type Rig } from './review-batch12-harness';
import { MAX_COLS, MAX_ROWS, parseRange } from '../src/sheet/refs';
import { makeSparklines, type SparklineGroup } from '../src/sheet/sparklines';
import type { CellStyle, Sheet } from '../src/sheet/workbook';
import { ToolWindow } from '../src/ui/tool-window';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => stubBrowser());
afterEach(() => { ToolWindow.open?.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const heights = (r: Rig, s: Sheet): Map<number, number> => r.mode.view.autoHeights(s);

/** A sheet with a formula in A1 and a look for column A. */
function spill(formula: string, style: CellStyle): { r: Rig; s: Sheet } {
  const r = rig(), s = r.wb.sheet;
  r.wb.edit('fill', () => { s.setColStyle(0, style); s.setInput(0, 0, formula); });
  return { r, s };
}

describe('rows fitted to an array that fills many cells', () => {
  it('measures only so many of its cells at each layout', () => {
    const { r, s } = spill('="some words to be wrapped "&SEQUENCE(60000)', { wrap: true });
    const shown = vi.spyOn(s, 'shownText');
    const h = heights(r, s);
    expect(shown.mock.calls.length).toBeLessThan(25000);
    // (the rows past the measured ones still fit their text)
    expect(h.get(100)).toBeGreaterThan(24);
    // (one line more at most: 18 pixels)
    expect(h.get(59999)).toBeGreaterThanOrEqual(h.get(100)!);
    expect(h.get(59999)).toBeLessThanOrEqual(h.get(100)! + 18);
    expect(h.has(60000)).toBe(false);
  });

  it('gives a wrapped number, a large font and turned text the height one filled-in cell has', () => {
    for (const style of [{ wrap: true }, { size: 24 }, { rotate: 90 }, { wrap: true, numFmt: 'yyyy-mm-dd hh:mm:ss' }, { wrap: true, size: 20, numFmt: '0"\n"' }] as CellStyle[]) {
      const { r, s } = spill('=SEQUENCE(4,1,40000,0)', style);
      const typed = spill('40000', style);
      const one = heights(typed.r, typed.s).get(0);
      expect(one, JSON.stringify(style)).toBeGreaterThan(20);
      const h = heights(r, s);
      expect([0, 1, 2, 3].map((row) => h.get(row)), JSON.stringify(style)).toEqual([one, one, one, one]);
    }
  });

  it('fits the rows a row or block format covers, and no others', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      s.setInput(0, 0, '=SEQUENCE(10,2)');
      s.patchStyle(parseRange('A3:B4')!, { size: 24 });
      s.patchStyle(parseRange('A7:XFD7')!, { size: 30 });
    });
    const h = heights(r, s);
    expect([...h.keys()].sort((a, b) => a - b)).toEqual([2, 3, 6]);
    expect(h.get(6)).toBeGreaterThan(h.get(2)!);
  });
});

describe('Edit Group Location & Data for sparklines far apart', () => {
  const boxes = () => [...ToolWindow.open!.d.querySelectorAll<HTMLInputElement>('input.ref-box')];
  const submit = async () => {
    ToolWindow.open!.d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((f) => setTimeout(f, 10));
  };
  /** A group with sparklines at D1 and one far cell, its Edit window open, the data now A1:C2 and the place D1:D2. */
  async function moved(row: number, col: number): Promise<{ s: Sheet; longest: number }> {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      const g = makeSparklines('line', parseRange('A1:C2')!, parseRange('D1:D2')!) as SparklineGroup;
      s.setSparklines([{ ...g, items: [g.items[0], { ...g.items[1], row, col }] }]);
    });
    r.mode.view.select(parseRange('D1')!, { r: 0, c: 3 });
    r.priv.sparks.editGroup();
    const [data, place] = boxes();
    data.value = 'A1:C1'; place.value = 'D1';
    let longest = 0;
    const real = Array.prototype.includes;
    Array.prototype.includes = function (this: unknown[], ...a: [unknown, number?]) { longest = Math.max(longest, this.length); return real.apply(this, a); };
    try { await submit(); } finally { Array.prototype.includes = real; }
    return { s, longest };
  }

  it('lists none of the cells between them', async () => {
    const { s, longest } = await moved(39, MAX_COLS - 1);
    expect(longest).toBeLessThan(100000);
    expect(s.sparklines[0].items).toEqual([{ row: 0, col: 3, data: 'A1:C1' }]);
    // (the opposite corner of the sheet: 17 billion cells between, which no list can hold)
    if (longest < 100000) expect((await moved(MAX_ROWS - 1, MAX_COLS - 1)).s.sparklines[0].items).toHaveLength(1);
  });
});
