// @vitest-environment jsdom
//
// Coordinators #2527 and part of #2255: Fill Down with several blocks beside an array, text set to the right at the start of a printed
// page, and names with a sheet before them in the Name Box. (no source needed: made-up words; every letter is 6 px wide on the
// stubbed canvas and a column 64 px)

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Range } from '../src/sheet/refs';
import { fillsOnSpill } from '../src/sheet/spill-guard';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const structure = { input: '', structure: { kind: 'test' } } as never;

describe('Fill Down with several blocks selected, beside an array', () => {
  const sheet = (put: (s: Sheet) => void) => { const wb = new Workbook(); wb.edit('t', () => put(wb.sheet)); return wb.sheet; };
  const refused = (s: Sheet, fills: { src: Range; dst: Range }[]) => fillsOnSpill(s, fills, true).some((h) => h);
  it('isn\'t refused for a structure or an array that an earlier block takes away', () => {
    // (B2 has a structure and A4's array covers B4: B1:B2 is filled with B1's text, then B2:B4 from B2, now text)
    const text = (s: Sheet) => { s.setInput(0, 1, 'x'); s.setCell(1, 1, structure); s.setInput(3, 0, '=SEQUENCE(1,2)'); };
    const fills = [{ src: R(0, 1), dst: R(0, 1, 1, 1) }, { src: R(1, 1), dst: R(1, 1, 3, 1) }];
    expect(refused(sheet(text), fills)).toBe(false);
    expect(refused(sheet(text), fills.slice(1))).toBe(true);
    // (A3's array, over B3 too, is gone once A1:A3 is filled)
    const array = (s: Sheet) => { s.setInput(0, 0, 'x'); s.setCell(0, 1, structure); s.setInput(2, 0, '=SEQUENCE(1,2)'); };
    expect(refused(sheet(array), [{ src: R(0, 0), dst: R(0, 0, 2, 0) }, { src: R(0, 1), dst: R(0, 1, 2, 1) }])).toBe(false);
    expect(refused(sheet(array), [{ src: R(0, 1), dst: R(0, 1, 2, 1) }])).toBe(true);
    // (not where the fill puts another array there, nor where a filter hides its row, which a fill passes over)
    const both = [{ src: R(0, 0), dst: R(0, 0, 2, 0) }, { src: R(0, 1), dst: R(0, 1, 2, 1) }];
    expect(refused(sheet((s) => { array(s); s.setInput(0, 0, '=SEQUENCE(1,1)'); }), both)).toBe(true);
    const s = sheet((x) => { array(x); x.setInput(1, 0, '=SEQUENCE(2,2)'); x.setInput(2, 0, ''); });
    vi.spyOn(s, 'filteredOut').mockReturnValue((r) => r === 1);
    expect(refused(s, both)).toBe(true);
  });
});

describe('text set to the right that starts a printed page', () => {
  it('keeps its room at the left where the page before has text up to it', () => {
    const { mode, wb } = rig(), s = wb.sheet, long = 'abcdefghijklmnopqrst';
    /** How far the box of page 2's first cell begins before it. */
    const before = (text: string) => {
      wb.edit('t', () => { s.setInput(0, 0, text); s.setCell(0, 2, { input: long, style: { align: 'right' } }); s.setPageSetup({ ...(s.pageSetup ?? {}), colBreaks: [2] } as never); });
      const box = document.createElement('div');
      box.innerHTML = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[1];
      return 0 - parseFloat(box.querySelector<HTMLElement>('.sp-run')!.style.marginLeft);
    };
    expect(before('x')).toBe(3);
    expect(before(long)).toBe(0);
  }, 30_000);
});

describe('a name with its sheet before it, typed in the Name Box', () => {
  it('goes to its cells', () => {
    const { wb, priv } = rig(['Data', 'Other']), [data, other] = wb.sheets;
    wb.edit('t', () => { wb.setNames([{ name: 'Runs', formula: '=Data!$B$2:$B$4', sheet: data }, { name: 'Runs', formula: '=Other!$A$1', sheet: other }, { name: 'All', formula: '=Data!$C$3' }]); });
    const go = (text: string) => { wb.active = 1; (priv as never as { goTo(t: string): void }).goTo(text); return [wb.active, priv.view.sel.range]; };
    expect(go('Data!Runs')).toEqual([0, R(1, 1, 3, 1)]);
    expect(go('Other!Runs')).toEqual([1, R(0, 0)]);
    expect(go('\'Data\'!All')).toEqual([0, R(2, 2)]);
    // (a sheet's name that needs quotes, typed without them; and a name spelled like a sheet is the name)
    wb.edit('t', () => { data.rename('My data'); wb.setNames([...wb.names, { name: 'Other', formula: "='My data'!$D$5" }]); });
    expect(go('My data!Runs')).toEqual([0, R(1, 1, 3, 1)]);
    expect(go('Other')).toEqual([0, R(4, 3)]);
    wb.edit('t', () => data.rename('Data'));
    expect(go('Data!B7')).toEqual([0, R(6, 1)]);
  });
});
