// @vitest-environment jsdom
//
// Format Favorites in a spreadsheet: a favorite saved from a cell with borders gives other cells
// the same borders (with the bold and fill), in one undo step.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { parseSettings } from '../src/settings';
import { withFavorite, type FormatFavorite } from '../src/ui/format-favorites';
import type { Sheet } from '../src/sheet/workbook';
import type { SheetMode } from '../src/ui/sheet-mode';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Save Format as Favorite from the cell at (r, c), as the app saves it: added to the list, kept in the settings as text, read back. */
function saveFrom(mode: SheetMode, r: number, c: number, name: string): FormatFavorite {
  mode.view.select({ r1: r, c1: c, r2: r, c2: c }, { r, c });
  const look = mode.favoriteLook()!;
  const kept = parseSettings(JSON.stringify({ formatFavorites: withFavorite([], { name, look }) })).formatFavorites;
  return kept[0];
}
const paintOn = (mode: SheetMode, r: number, c: number, f: FormatFavorite) => {
  mode.view.select({ r1: r, c1: c, r2: r, c2: c }, { r, c });
  return mode.paintFavorite(f.look, f.name);
};
const bordersAt = (s: Sheet, r: number, c: number) => s.styleAt(r, c)?.borders;

describe('Save Format as Favorite from a bordered cell, then apply it to another cell', () => {
  it('gives the borders back, and Undo takes the whole favorite off in one step', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    const all = { top: { style: 'thin' as const }, right: { style: 'thin' as const }, bottom: { style: 'thin' as const }, left: { style: 'thin' as const } };
    wb.edit('t', () => { s.setInput(1, 1, 'Yield'); s.setInput(1, 3, '82'); s.patchStyle({ r1: 1, c1: 1, r2: 1, c2: 1 }, { bold: true, borders: all }); });
    const f = saveFrom(mode, 1, 1, 'Boxed');
    expect(f.look.cellBorders).toEqual(all);
    expect(paintOn(mode, 1, 3, f)).toBe(true);
    expect(s.styleAt(1, 3)).toMatchObject({ bold: true, borders: all });
    expect(wb.undoLabel).toBe('Format Favorite “Boxed”');
    wb.undo();
    expect(s.styleAt(1, 3)?.bold).toBeFalsy();
    expect(s.styleAt(1, 3)?.borders).toBeUndefined();
  });

  it('is an exact copy: sides the saved cell had no border on lose theirs', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    const red = { style: 'medium' as const, color: '#c00000' };
    wb.edit('t', () => {
      s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { borders: { bottom: { style: 'double' } } });
      s.patchStyle({ r1: 0, c1: 2, r2: 0, c2: 2 }, { borders: { top: red, right: red, bottom: red, left: red } });
      s.patchStyle({ r1: 0, c1: 4, r2: 0, c2: 4 }, { borders: { top: red, left: red } });
    });
    const f = saveFrom(mode, 0, 0, 'Underline');
    expect(paintOn(mode, 0, 2, f)).toBe(true);
    expect(bordersAt(s, 0, 2)).toStrictEqual({ bottom: { style: 'double' } });
    // a favorite saved from a cell with no borders leaves the cells' own
    wb.edit('t', () => s.patchStyle({ r1: 0, c1: 6, r2: 0, c2: 6 }, { bold: true }));
    expect(paintOn(mode, 0, 4, saveFrom(mode, 0, 6, 'Bold'))).toBe(true);
    expect(bordersAt(s, 0, 4)).toStrictEqual({ top: red, left: red });
    expect(s.styleAt(0, 4)?.bold).toBe(true);
  });
});
