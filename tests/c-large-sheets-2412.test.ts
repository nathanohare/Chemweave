// @vitest-environment jsdom
//
// Coordinators #2412: very large sheets. Texts measured again at every edit in a property column with a look of its own,
// many merged blocks, a short column beside a very long one, and turned text with Wrap Text on.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser, type Rig } from './review-batch12-harness';
import type { Range } from '../src/sheet/refs';
import { Workbook, type CellStyle, type Sheet } from '../src/sheet/workbook';

vi.setConfig({ testTimeout: 120000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

type View = { textWidth: (t: string, f: string) => number };
const heights = (r: Rig, s: Sheet): Map<number, number> => r.mode.view.autoHeights(s);
const measuring = (r: Rig) => vi.spyOn(r.mode.view as unknown as View, 'textWidth');

describe('a property column with a look of its own', () => {
  it('has its cells measured once, not again at each edit elsewhere', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      s.colDefs.set(0, { name: 'Note', firstRow: 1, formula: '=1', style: { bold: true } } as never);
      s.setColStyle(0, { wrap: true, rotate: 45 });
      for (let i = 1; i <= 300; i++) s.setInput(i, 0, `note ${i} on a sample`);
    });
    expect(s.styleAt(5, 0)).toMatchObject({ bold: true, wrap: true });
    expect(s.styleAt(5, 0)).toBe(s.styleAt(6, 0));
    const h = heights(r, s), measured = measuring(r);
    r.wb.edit('elsewhere', () => s.setInput(3, 3, '1'));
    expect(heights(r, s)).toEqual(h);
    expect(measured.mock.calls.length).toBeLessThan(10);
  });
});

describe('a sheet with thousands of merged blocks', () => {
  it('finds a cell\'s block without going through them all', () => {
    const s = new Workbook().sheet;
    const list: Range[] = Array.from({ length: 5000 }, (_, i) => ({ r1: 2 * i, c1: 1, r2: 2 * i + 1, c2: 2 }));
    list.push({ r1: 0, c1: 5, r2: 9999, c2: 6 });
    s.setMerges(list);
    let read = 0;
    const seen = s.merges.map((m) => new Proxy(m, { get: (t, k) => { read++; return t[k as keyof Range]; } }));
    s.setMerges(seen);
    s.mergeAt(0, 0);
    read = 0;
    for (const [row, col, want] of [[9001, 2, 4500], [3, 1, 1], [7000, 6, 5000], [7000, 4, null], [20000, 1, null]] as const) {
      const m = s.mergeAt(row, col);
      expect(m && seen.indexOf(m), `${row},${col}`).toBe(want);
    }
    expect(read).toBeLessThan(500);
    s.setMerges(list.slice(0, 40));
    expect([s.mergeAt(9001, 2), s.mergeAt(3, 1)]).toEqual([null, list[1]]);
  });
});

describe('a short column beside a very long one', () => {
  it('is measured exactly', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => {
      for (const c of [0, 1]) s.setColStyle(c, { rotate: 90 });
      for (let i = 0; i < 21000; i++) s.setInput(i, 0, 'ab');
      s.setInput(3, 1, 'AVAVAVAVAV');
      // (cells with borders only hold no text to measure)
      for (let i = 10; i < 21000; i++) s.setCell(i, 1, { style: { bold: true } });
    });
    // (a letter by itself is 9 wide, in a whole text 6)
    measuring(r).mockImplementation((t) => (t.length === 1 ? 9 : 6 * t.length));
    expect(heights(r, s).get(3)).toBe(6 * 10 + 6);
  });
});

describe('turned text in a cell with Wrap Text on', () => {
  it('has a row as tall as it is drawn, on one line', () => {
    const one = (text: string, style: CellStyle) => { const r = rig(), s = r.wb.sheet; r.wb.edit('fill', () => { s.setColStyle(0, style); s.setInput(0, 0, text); }); return heights(r, s).get(0); };
    for (const rotate of [90, 45, 255]) for (const text of ['Yield of the second step', '1234567', 'two\nlines']) {
      expect(one(text, { wrap: true, rotate }), `${text} ${rotate}`).toBe(one(text.replace('\n', ' '), { rotate }));
    }
  });
});
