// @vitest-environment jsdom
//
// Printing a sheet's cells as the grid (and Excel) shows them: text too long for its column runs on
// over the empty cells beside it, and a merged block with its first rows or columns hidden keeps
// its contents. In these tests every letter is 6 px wide (the stubbed canvas) and a column 64 px
// unless set.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import type { Workbook } from '../src/sheet/workbook';
import { DEFAULT_COL_W } from '../src/sheet/layout';

beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const LONG = 'Screening of palladium catalysts for the coupling of bromobenzene';

function printed(fill: (wb: Workbook) => void, selection?: { r1: number; c1: number; r2: number; c2: number }) {
  const { mode, wb } = rig();
  wb.edit('fill', () => fill(wb));
  if (selection) mode.view.select(selection, { r: selection.r1, c: selection.c1 });
  const got = mode.printedSheet({ selection: !!selection, ignoreArea: false, file: 'f' })!;
  return got.pages.map((html) => {
    const box = document.createElement('div');
    box.innerHTML = html;
    const rows = [...box.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td')]);
    return { box, rows };
  });
}
const runOf = (td: HTMLElement) => td.querySelector<HTMLElement>('.sp-run');

describe('long text on printed pages', () => {
  it('runs on over the empty cells beside it, up to the next filled one', () => {
    const [p] = printed((wb) => {
      const s = wb.sheet;
      s.setInput(0, 0, LONG);
      s.setInput(0, 3, 'x');
      s.setInput(1, 5, 'y');
    });
    const td = p.rows[0][0];
    expect(td.style.overflow).toBe('visible');
    // three columns of room (A to C), less the 3 px in from the left and the 1 px the grid leaves at the right
    expect(runOf(td)!.style.width).toBe(`${3 * DEFAULT_COL_W - 4}px`);
    expect(runOf(td)!.textContent).toBe(LONG);
    expect(p.rows[0][3].textContent).toBe('x');
  });

  it('stays in its cell when it fits, is wrapped, turned, centered, merged or a number, or its neighbor is filled', () => {
    const [p] = printed((wb) => {
      const s = wb.sheet;
      const put = (r: number, input: string, style?: object) => s.setCell(r, 0, { input, ...(style ? { style } : {}) });
      put(0, 'short');
      put(1, LONG, { wrap: true });
      put(2, LONG, { align: 'center' });
      put(3, LONG); s.setInput(3, 1, 'next');
      put(4, '1234567890123456789');
      put(5, LONG, { rotate: 45 });
      put(6, LONG); s.setMerges([{ r1: 6, c1: 0, r2: 6, c2: 1 }]);
      s.setInput(7, 4, 'z');
    });
    expect(p.box.querySelectorAll('.sp-run')).toHaveLength(0);
  });

  it('prints whole when nothing else is in use to its right, as Excel does', () => {
    const [p] = printed((wb) => wb.sheet.setInput(0, 0, LONG));
    // 65 letters of 6 px and 3 px at each side
    const cols = Math.ceil((LONG.length * 6 + 6) / DEFAULT_COL_W);
    expect(p.box.querySelectorAll('col')).toHaveLength(cols);
    expect(parseFloat(runOf(p.rows[0][0])!.style.width)).toBeGreaterThanOrEqual(LONG.length * 6);
  });

  it('is cut at the edge of the cells chosen to print', () => {
    const [p] = printed((wb) => wb.sheet.setInput(0, 0, LONG), { r1: 0, c1: 0, r2: 0, c2: 1 });
    expect(p.box.querySelectorAll('col')).toHaveLength(2);
    expect(runOf(p.rows[0][0])!.style.width).toBe(`${2 * DEFAULT_COL_W - 4}px`);
  });

  it('goes on on the next page across, in its own look', () => {
    const pages = printed((wb) => {
      const s = wb.sheet;
      s.setCell(0, 0, { input: LONG, style: { bold: true, fill: '#ffee00' } });
      s.setInput(1, 3, 'x');
      s.setPageSetup({ colBreaks: [2] });
    });
    expect(pages.length).toBeGreaterThan(1);
    const td = pages[1].rows[0][0], run = runOf(td)!;
    expect(run.textContent).toBe(LONG);
    // the first two columns are on the page before; the text starts 3 px into its cell
    expect((run.firstElementChild as HTMLElement).style.marginLeft).toBe(`${3 - 2 * DEFAULT_COL_W}px`);
    expect(td.style.fontWeight).toBe('700');
    expect(td.getAttribute('style')).not.toContain('background');
  });

  it('has no gridlines through it, but keeps a border given to a cell it crosses', () => {
    const [p] = printed((wb) => {
      const s = wb.sheet;
      s.setInput(0, 0, 'x'.repeat(28)); // 28 letters: 174 px, into the third column
      s.setInput(1, 5, 'y');
      s.setInput(2, 0, 'x'.repeat(28));
      s.patchStyle({ r1: 2, c1: 1, r2: 2, c2: 1 }, { borders: { left: { style: 'thin' } } });
      s.setPageSetup({ gridlines: true });
    });
    const hidden = (r: number) => p.rows[r].map((td) => /border-right:\s*hidden/.test(td.getAttribute('style') ?? ''));
    const reach = Math.ceil(174 / DEFAULT_COL_W) - 1;
    expect(hidden(0)).toEqual(p.rows[0].map((_, c) => c < reach));
    expect(hidden(2)[0]).toBe(false);
  });
});

describe('a merged block with hidden rows or columns, printed', () => {
  it('keeps its text and fill when its first row or column is hidden', () => {
    for (const hide of ['row', 'col'] as const) {
      const [p] = printed((wb) => {
        const s = wb.sheet;
        s.setCell(0, 0, { input: 'Catalyst', style: { fill: '#ffee00' } });
        s.setMerges([{ r1: 0, c1: 0, r2: 3, c2: 1 }]);
        s.setInput(4, 3, 'x');
        if (hide === 'row') s.setRowHidden(0, true); else s.setColHidden(0, true);
      });
      const td = p.rows[0][0];
      expect(td.textContent, hide).toBe('Catalyst');
      expect(td.getAttribute('style'), hide).toContain('background:#ffee00');
      expect([td.rowSpan, td.colSpan], hide).toEqual(hide === 'row' ? [3, 2] : [4, 1]);
    }
  });

  it('split by a page break has its text once, on its first page', () => {
    const pages = printed((wb) => {
      const s = wb.sheet;
      s.setInput(0, 0, 'Catalyst');
      s.setMerges([{ r1: 0, c1: 0, r2: 3, c2: 0 }]);
      s.setInput(4, 3, 'x');
      s.setPageSetup({ rowBreaks: [2] });
    });
    expect(pages.map((p) => p.rows[0][0].textContent)).toEqual(['Catalyst', '']);
  });
});
