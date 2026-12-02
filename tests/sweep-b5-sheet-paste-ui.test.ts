// @vitest-environment jsdom
//
// Bug sweep, batch 5: Paste near the edge of the sheet, through the spreadsheet screen. As in
// Excel, cells that would run past the last row or column aren't pasted at all (the maintainer,
// 2026-12-01: "Chemweave should match Excel"). Each test failed before its fix.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { MAX_COLS } from '../src/sheet/refs';
import { Workbook } from '../src/sheet/workbook';

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function clipRig(sheets = ['Sheet1']) {
  const clip: { own?: string; text?: string } = {};
  return rig(sheets, {
    writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
    readCells: async () => ({ own: clip.own, text: clip.text }),
  });
}

describe('Paste past the edge of the sheet (#372)', () => {
  it('refuses copied cells that would run past the last column, and pastes none of them', async () => {
    const { mode, wb, flashes } = clipRig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'a'); s.setInput(0, 1, 'b'); });
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 1 }, { r: 0, c: 0 });
    await mode.copy();
    mode.view.select({ r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 }, { r: 0, c: MAX_COLS - 1 });
    await mode.paste(null);
    expect(s.cell(0, MAX_COLS - 1)).toBeUndefined();
    expect(flashes.some((f) => /don't fit there/.test(f))).toBe(true);
  });

  it('refuses Paste Special that would run past the last column', async () => {
    const { mode, wb, flashes } = clipRig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(0, 1, '2'); });
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 1 }, { r: 0, c: 0 });
    await mode.copy();
    mode.view.select({ r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 }, { r: 0, c: MAX_COLS - 1 });
    await mode.pasteWith({ what: 'values' });
    expect(s.cell(0, MAX_COLS - 1)).toBeUndefined();
    expect(flashes.some((f) => /don't fit there/.test(f))).toBe(true);
  });

  it('keeps cells cut in another workbook when they would run past the edge here', async () => {
    const { mode, wb } = clipRig();
    const a = wb.sheets[0];
    wb.edit('t', () => { a.setInput(0, 0, '1'); a.setInput(0, 1, '2'); });
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 1 }, { r: 0, c: 0 });
    await mode.copy(true);
    // the cells were cut in another workbook (as in the cross-workbook Cut test of batch 12)
    const from = new Workbook(['Other']);
    from.edit('t', () => { from.sheets[0].setInput(0, 0, '1'); from.sheets[0].setInput(0, 1, '2'); });
    (mode as unknown as { clip: { sheet: unknown } }).clip.sheet = from.sheets[0];
    mode.view.select({ r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 }, { r: 0, c: MAX_COLS - 1 });
    await mode.paste(null);
    expect(from.sheets[0].cell(0, 1)?.input).toBe('2');
  });
});
