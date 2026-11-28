// @vitest-environment jsdom
//
// Format Favorites in a spreadsheet: a favorite saved from a cell with borders gives other cells
// the same borders (with the bold and fill), in one undo step.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Save Format as Favorite from a bordered cell, then apply it to another cell', () => {
  it('gives the borders back, and Undo takes the whole favorite off in one step', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    const all = { top: { style: 'thin' as const }, right: { style: 'thin' as const }, bottom: { style: 'thin' as const }, left: { style: 'thin' as const } };
    wb.edit('t', () => { s.setInput(1, 1, 'Yield'); s.setInput(1, 3, '82'); s.patchStyle({ r1: 1, c1: 1, r2: 1, c2: 1 }, { bold: true, borders: all }); });
    mode.view.select({ r1: 1, c1: 1, r2: 1, c2: 1 }, { r: 1, c: 1 });
    // (kept in the settings as text, as the app keeps it)
    const look = JSON.parse(JSON.stringify(mode.favoriteLook()));
    mode.view.select({ r1: 1, c1: 3, r2: 1, c2: 3 }, { r: 1, c: 3 });
    expect(mode.paintFavorite(look, 'Boxed')).toBe(true);
    expect(s.styleAt(1, 3)).toMatchObject({ bold: true, borders: all });
    expect(wb.undoLabel).toBe('Format Favorite “Boxed”');
    wb.undo();
    expect(s.styleAt(1, 3)?.bold).toBeFalsy();
    expect(s.styleAt(1, 3)?.borders).toBeUndefined();
  });
});
