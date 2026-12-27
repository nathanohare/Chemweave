// @vitest-environment jsdom
//
// Large blocks in the spreadsheet: rows fitted to an array that fills many cells (a column with Wrap Text on,
// a large font or turned text), and Edit Group Location & Data for sparklines far from each other.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser, type Rig } from './review-batch12-harness';
import { keyOf, MAX_COLS, MAX_ROWS, parseRange } from '../src/sheet/refs';
import { makeSparklines, type SparklineGroup } from '../src/sheet/sparklines';
import type { CellStyle, Sheet } from '../src/sheet/workbook';
import { ToolWindow } from '../src/ui/tool-window';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

vi.setConfig({ testTimeout: 120000 });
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
  it('measures few of its texts, and none again after an edit elsewhere', () => {
    const { r, s } = spill('="some words to be wrapped "&SEQUENCE(60000)', { wrap: true });
    const measured = vi.spyOn(r.mode.view as unknown as { textWidth: (t: string, f: string) => number }, 'textWidth');
    const h = heights(r, s);
    expect(measured.mock.calls.length).toBeLessThan(200);
    expect(h.get(59999)).toBe(h.get(20000));
    expect(h.has(60000)).toBe(false);
    r.wb.edit('elsewhere', () => s.setInput(3, 3, '1'));
    measured.mockClear();
    expect(heights(r, s)).toEqual(h);
    expect(measured.mock.calls.length).toBeLessThan(10);
  });

  it.each([{ wrap: true }, { rotate: 90 }, { wrap: true, numFmt: '@" (as given)"' }] as CellStyle[])('gives each row of a large array the height its own text needs: %j', (style) => {
    const long = 'A much longer text, with several words, than the others';
    const { r, s } = spill(`=IF(SEQUENCE(11000,2)>20000,"${long}",IF(SEQUENCE(11000,2)=3,FALSE,"ab"))`, style);
    r.wb.edit('column B', () => s.setColStyle(1, style));
    const one = (text: string) => { const t = spill(text, style); return heights(t.r, t.s).get(0); };
    const h = heights(r, s);
    expect(h.get(10500)).toBe(one(long));
    expect(h.get(9000)).toBe(one('ab'));
    expect(h.get(1)).toBe(Math.max(one('ab') ?? 0, one('FALSE') ?? 0) || undefined);
    // (the same while a column's border is dragged, and after its width changed and changed back)
    const view = r.mode.view as unknown as { startAutoDrag: (s: Sheet, col: number) => void; autoDrag: unknown };
    view.startAutoDrag(s, 0);
    expect(heights(r, s)).toEqual(h);
    s.colWidths.set(0, 300);
    heights(r, s);
    s.colWidths.delete(0);
    expect(heights(r, s)).toEqual(h);
    view.autoDrag = null;
    expect(heights(r, s)).toEqual(h);
  });

  it('finds a row\'s height again when its value, look or column width changes', () => {
    const { r, s } = spill('=IF(SEQUENCE(25000)=D1,"some words to be wrapped in three or four lines","ab")', { wrap: true });
    const base = heights(r, s).get(24998);
    r.wb.edit('value', () => s.setInput(0, 3, '24999'));
    const tall = heights(r, s).get(24998)!;
    expect(tall).toBeGreaterThan(base ?? 0);
    r.wb.edit('look', () => s.setColStyle(0, { wrap: true, size: 20 }));
    expect(heights(r, s).get(24998)).toBeGreaterThan(tall);
    r.wb.edit('width', () => s.colWidths.set(0, 900));
    expect(heights(r, s).get(24998)).toBeLessThan(tall);
  });

  it('keeps the heights of cells with formatting of their own too, as a sheet read from an Excel file has it', () => {
    const { r, s } = spill('="some words to be wrapped "&SEQUENCE(30000)', { wrap: true });
    const h = heights(r, s), style: CellStyle = { wrap: true };
    r.wb.edit('own formatting', () => { s.setColStyle(0, undefined); for (let row = 1; row < 30000; row++) s.cells.set(keyOf(row, 0), { style } as never); });
    s.cells.get(keyOf(0, 0))!.style = style;
    expect(heights(r, s)).toEqual(h);
    r.wb.edit('elsewhere', () => s.setInput(3, 3, '1'));
    const measured = vi.spyOn(r.mode.view as unknown as { textWidth: (t: string, f: string) => number }, 'textWidth');
    expect(heights(r, s)).toEqual(h);
    expect(measured.mock.calls.length).toBeLessThan(10);
  });

  it('measures joined-up scripts and widths close to the edge whole', () => {
    const view = rig().mode.view as unknown as { textWidth: (t: string, f: string) => number; autoHeights: (s: Sheet) => Map<number, number> };
    // (each letter by itself is 9 wide; in a whole text a Hindi one is 3 and any other 6)
    vi.spyOn(view, 'textWidth').mockImplementation((t) => ([...t].length === 1 ? 9 : /[\u0900-\u097f]/.test(t) ? 3 * t.length : 6 * t.length));
    const hindi = spill('="\u0939\u093f\u0928\u094d\u0926\u0940 \u0939\u093f\u0928\u094d\u0926\u0940"&SEQUENCE(21000,1,10000)', { rotate: 90 }).s;
    const h = view.autoHeights(hindi);
    expect(h.get(20500)).toBe(3 * 18 + 6);
  });

  it('gives a wrapped date the lines it is drawn in, when its letters by themselves are a little wider', () => {
    const date: CellStyle = { wrap: true, numFmt: 'yyyy-mm-dd hh:mm:ss' };
    // (a letter by itself is 6.1 wide, in a whole text 6: a line of ten is 60 wide, not 61)
    const heightIn = (rows: number, at: number) => {
      const { r, s } = spill(`=SEQUENCE(${rows},1,40000,0)`, date);
      vi.spyOn(r.mode.view as unknown as { textWidth: (t: string) => number }, 'textWidth').mockImplementation((t) => (t.length === 1 ? 6.1 : 6 * t.length));
      s.colWidths.set(0, 60.5 + 2 * 3);
      while (s.colWidths.get(0)! < 90 && (heights(r, s).get(1) ?? 0) < 40) s.colWidths.set(0, s.colWidths.get(0)! + 0.5);
      return [s.colWidths.get(0), heights(r, s).get(at)];
    };
    expect(heightIn(21000, 20500)).toEqual(heightIn(5, 3));
  });

  it('gives a wrapped number, a large font and turned text the height one filled-in cell has', () => {
    for (const style of [{ wrap: true }, { size: 24 }, { rotate: 90 }, { wrap: true, numFmt: 'yyyy-mm-dd hh:mm:ss' }, { wrap: true, size: 20, numFmt: '0"\n"' }, { wrap: true, numFmt: '0"\r"0' }] as CellStyle[]) {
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
    expect((await moved(MAX_ROWS - 1, MAX_COLS - 1)).s.sparklines[0].items).toHaveLength(1);
  });

  it('moves a group that is in no one row or column to cells that are new to it', async () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      const g = makeSparklines('line', parseRange('A1:C2')!, parseRange('D1:D2')!) as SparklineGroup;
      s.setSparklines([{ ...g, items: [g.items[0], { ...g.items[1], row: MAX_ROWS - 1, col: MAX_COLS - 1 }] }]);
    });
    r.mode.view.select(parseRange('D1')!, { r: 0, c: 3 });
    r.priv.sparks.editGroup();
    const [data, place] = boxes();
    data.value = 'A1:C1'; place.value = 'F1';
    await submit();
    expect(s.sparklines[0].items).toEqual([{ row: 0, col: 5, data: 'A1:C1' }]);
  });

  it('gives each cell of a new place a sparkline when the group filled only the corners of its block, and keeps cleared cells of a full one', async () => {
    const moved = async (items: [number, number][], place: string, data: string) => {
      const r = rig(), s = r.wb.sheet;
      r.wb.edit('fill', () => {
        const g = makeSparklines('line', parseRange('A1:C1')!, parseRange('D1')!) as SparklineGroup;
        s.setSparklines([{ ...g, items: items.map(([row, col]) => ({ ...g.items[0], row, col })) }]);
      });
      r.mode.view.select(parseRange('D1')!, { r: 0, c: 3 });
      r.priv.sparks.editGroup();
      const [d, p] = boxes();
      d.value = data; p.value = place;
      await submit();
      const out = s.sparklines[0].items.map((it) => it.row);
      ToolWindow.open?.close();
      return out;
    };
    expect(await moved([[0, 3], [1, 4]], 'H1:H4', 'A1:C4')).toEqual([0, 1, 2, 3]);
    expect(await moved([[0, 3], [0, 4], [1, 3]], 'H1:H4', 'A1:C4')).toEqual([0, 1, 2]);
  });
});

describe('typed cells with Wrap Text, and Fit Width to Contents, in very large columns', () => {
  type View = { textWidth: (t: string, f: string) => number; startAutoDrag: (s: Sheet, col: number) => void; autoDrag: unknown; chemLook: () => unknown; fittedWidth: (s: Sheet, col: number) => number };
  const N = 21000;
  /** Column A filled with typed texts, a long one far down. */
  function typed(): { r: Rig; s: Sheet; view: View } {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      s.setColStyle(0, { wrap: true });
      for (let row = 0; row < N; row++) s.setInput(row, 0, row === 20500 ? 'one much longer text than any of the others' : `text number ${row}`);
    });
    return { r, s, view: r.mode.view as unknown as View };
  }

  it('measures none of the typed texts again after an edit elsewhere', () => {
    const { r, s, view } = typed(), h = heights(r, s);
    expect(h.get(20500)).toBeGreaterThan(h.get(20499)!);
    r.wb.edit('elsewhere', () => s.setInput(3, 3, '1'));
    const measured = vi.spyOn(view, 'textWidth');
    expect(heights(r, s)).toEqual(h);
    expect(measured.mock.calls.length).toBeLessThan(10);
    // (and rotated text, which has no lines to count)
    r.wb.edit('rotate', () => s.patchStyle({ r1: 0, c1: 0, r2: N - 1, c2: 0 }, { wrap: undefined, rotate: 60 }));
    const rotated = heights(r, s);
    expect(rotated.get(20500)).toBeGreaterThan(rotated.get(20499)!);
    r.wb.edit('elsewhere', () => s.setInput(3, 3, '2'));
    measured.mockClear();
    expect(heights(r, s)).toEqual(rotated);
    expect(measured.mock.calls.length).toBeLessThan(10);
    r.wb.edit('there', () => { s.patchStyle({ r1: 0, c1: 0, r2: N - 1, c2: 0 }, { wrap: true, rotate: undefined }); s.setInput(20500, 0, 'ab'); });
    expect(heights(r, s).get(20500) ?? 0).toBeLessThan(h.get(20500)!);
  });

  it('Fit Width to Contents measures only the widest', () => {
    const { s, view } = typed();
    const measured = vi.spyOn(view, 'textWidth');
    const w = view.fittedWidth(s, 0);
    expect(w).toBeGreaterThanOrEqual(6 * 'one much longer text than any of the others'.length);
    expect(measured.mock.calls.length).toBeLessThan(5000);
  });

  it('Fit Width to Contents finds a text that is wider than many formulas', () => {
    const { r, s, view } = typed();
    // (subscripts are measured at their smaller size)
    vi.spyOn(view, 'textWidth').mockImplementation((t, f) => t.length * 0.4 * Number(/([\d.]+)px/.exec(f)![1]));
    r.wb.edit('formulas', () => { for (let row = 1; row < N; row++) s.setInput(row, 0, row < 3000 ? 'C55H12O6C6H12O6' : 'ab'); s.setInput(0, 0, 'Formula of it a'); });
    const w = view.fittedWidth(s, 0);
    r.wb.edit('no formulas', () => { for (let row = 1; row < N; row++) s.setInput(row, 0, 'ab'); });
    expect(w).toBe(view.fittedWidth(s, 0));
  });

  it('Fit Width to Contents reads only the widest of very many different formulas', () => {
    const { r, s, view } = typed();
    r.wb.edit('formulas', () => { for (let row = 0; row < N; row++) s.setInput(row, 0, `C${10000 + row}H${20000 + row}`); });
    const look = vi.spyOn(view, 'chemLook');
    const wide = view.fittedWidth(s, 0);
    expect(look.mock.calls.length).toBeLessThan(11000);
    r.wb.edit('one', () => { for (let row = 1; row < N; row++) s.setInput(row, 0, ''); });
    expect(wide).toBeGreaterThanOrEqual(view.fittedWidth(s, 0));
  });
  it('dragging a border goes through the cells of its column only', () => {
    const { s, view } = typed();
    view.startAutoDrag(s, 1);
    const styled = vi.spyOn(s, 'styleAt');
    (view as unknown as { autoHeights: (s: Sheet) => void }).autoHeights(s);
    expect(styled.mock.calls.length).toBe(0);
  });

  it('dragging the border of the column wraps no text until it is let go', () => {
    const { r, s, view } = typed(), h = heights(r, s);
    view.startAutoDrag(s, 0);
    s.colWidths.set(0, 400);
    const measured = vi.spyOn(view, 'textWidth');
    expect(heights(r, s)).toEqual(h);
    expect(measured.mock.calls.length).toBe(0);
    view.autoDrag = null;
    expect(heights(r, s).get(20500)).toBeLessThan(h.get(20500)!);
  });
});
