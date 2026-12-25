// @vitest-environment jsdom
//
// Issue #2255: names with a sheet before them, Fill Down and Fill Right with several blocks, and long text set to the right or
// centered in print and in the grid. One describe for each line of changes/c-sheet-names-2255.md, in its order. The numbers and words
// are made up, not chemistry. In the grid and print tests every letter is 6 px wide (the stubbed canvas) and a column 64 px.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COL_W } from '../src/sheet/layout';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { type Range } from '../src/sheet/refs';
import { fillOnSpill, fillsOnSpill } from '../src/sheet/spill-guard';
import { listItems, passes } from '../src/sheet/validation';
import { isError } from '../src/sheet/values';
import { sheetsRead } from '../src/ui/sheet-query-ui';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const LONG = 'abcdefghijklmnopqrst';
const two = () => {
  const wb = new Workbook(), a = wb.sheet;
  wb.edit('t', () => { a.name = 'Data'; a.setInput(0, 0, '7'); a.setInput(1, 0, '8'); });
  const b = wb.edit('t', () => wb.addSheet('Other'));
  return { wb, a, b };
};
const shown = (s: Sheet, r: number, c: number) => { const v = s.value(r, c); return isError(v) ? v.code : v; };

describe('a workbook name written with a sheet before it', () => {
  it('is that name, unless the sheet has its own', () => {
    const { wb, a, b } = two();
    wb.edit('t', () => { wb.setNames([{ name: 'G', formula: '=Data!$A$1' }]); b.setInput(0, 1, '=Data!G+1'); b.setInput(1, 1, '=Gone!G'); });
    expect([shown(b, 0, 1), shown(b, 1, 1)]).toEqual([8, '#NAME?']);
    wb.edit('t', () => { wb.setNames([...wb.names, { name: 'G', formula: '=Data!$A$2', sheet: a }]); });
    wb.recalc();
    expect(shown(b, 0, 1)).toBe(9);
  });
});

describe('a formula cut to another sheet', () => {
  it('goes on using the names of the sheet it was on', () => {
    const { wb, a, b } = two();
    wb.edit('t', () => {
      wb.setNames([{ name: 'Loc', formula: '=Data!$A$1', sheet: a }, { name: 'G', formula: '=Data!$A$2' }]);
      a.setInput(3, 0, '=Loc+G'); a.setInput(4, 0, '=LET(Loc,2,Loc*G)');
    });
    wb.edit('cut', () => a.moveTo(R(3, 0, 4, 0), b, { row: 0, col: 0 }));
    expect([b.effectiveInput(0, 0), b.effectiveInput(1, 0)]).toEqual(['=Data!Loc+G', '=LET(Loc,2,Loc*G)']);
    expect([shown(b, 0, 0), shown(b, 1, 0)]).toEqual([15, 16]);
    wb.undo();
    expect(a.effectiveInput(3, 0)).toBe('=Loc+G');
  });

  it('goes on calling its LAMBDA names, in rules and in a file too', async () => {
    const { wb, a, b } = two();
    wb.edit('t', () => {
      wb.setNames([{ name: 'Dbl', formula: '=LAMBDA(x,x*2)', sheet: a }, { name: 'Dbl', formula: '=LAMBDA(x,x*100)', sheet: b }, { name: 'Choices', formula: '=Data!$A$1:$A$2', sheet: a }]);
      a.setInput(3, 0, '=Dbl(3)+SUM(1,LET(Dbl,LAMBDA(x,x),Dbl(1)))');
      a.setValidations([{ id: 1, ranges: [R(3, 0)], kind: 'list', value1: '=Choices' }]);
    });
    expect(shown(a, 3, 0)).toBe(8);
    wb.edit('cut', () => a.moveTo(R(3, 0), b, { row: 0, col: 0 }));
    expect([b.effectiveInput(0, 0), shown(b, 0, 0)]).toEqual(['=Data!Dbl(3)+SUM(1,LET(Dbl,LAMBDA(x,x),Dbl(1)))', 8]);
    expect(JSON.stringify(b.validations)).toContain('=Data!Choices');
    const back = (await readXlsx(await writeXlsx(wb, { structurePng: async () => null } as never))).book.sheets[1];
    expect([back.effectiveInput(0, 0), shown(back, 0, 0)]).toEqual(['=Data!Dbl(3)+SUM(1,LET(Dbl,LAMBDA(x,x),Dbl(1)))', 8]);
    wb.edit('t', () => { a.rename('My data'); });
    expect([b.effectiveInput(0, 0).slice(0, 17), shown(b, 0, 0)]).toEqual(["='My data'!Dbl(3)", 8]);
  });
});

describe('Fill Down and Fill Right with several blocks selected', () => {
  it('fill each block from its own first cells, in one step', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('t', () => { s.setInput(0, 0, 'a'); s.setInput(0, 2, 'b'); s.setInput(5, 4, 'c'); });
    r.priv.view.select(R(0, 0, 2, 0), { r: 0, c: 0 }, undefined, false, [R(0, 2, 1, 2), R(6, 4)]);
    (r.priv as never as { fillDown(): void }).fillDown();
    expect([[1, 0], [2, 0], [1, 2], [2, 2], [6, 4]].map(([row, c]) => s.shownText(row, c))).toEqual(['a', 'a', 'b', '', 'c']);
    // (blocks that touch go on from each other, whichever was selected first)
    r.wb.undo();
    r.wb.edit('t', () => { s.setInput(1, 0, 'x'); s.setInput(2, 0, 'y'); });
    r.priv.view.select(R(1, 0), { r: 1, c: 0 }, undefined, false, [R(2, 0)]);
    (r.priv as never as { fillDown(): void }).fillDown();
    expect([1, 2].map((row) => s.shownText(row, 0))).toEqual(['a', 'a']);
    r.wb.undo(); r.wb.undo();
    r.priv.view.select(R(0, 0, 2, 0), { r: 0, c: 0 }, undefined, false, [R(0, 2, 1, 2), R(6, 4)]);
    (r.priv as never as { fillDown(): void }).fillDown();
    r.wb.undo();
    expect([[1, 0], [1, 2], [6, 4]].map(([row, c]) => s.shownText(row, c))).toEqual(['', '', '']);
    r.priv.view.select(R(0, 0, 0, 1), { r: 0, c: 0 }, undefined, false, [R(0, 2, 0, 3)]);
    (r.priv as never as { fillRight(): void }).fillRight();
    expect([1, 3].map((c) => s.shownText(0, c))).toEqual(['a', 'b']);
  });
});

/** The texts that run on, on each printed page: how far their box begins before the cell, its width, and where the text is set in it. */
const printed = (put: (s: Sheet) => void, breaks: number[] = []) => {
  const { mode, wb } = rig(), s = wb.sheet;
  wb.edit('t', () => { put(s); if (breaks.length) s.setPageSetup({ ...(s.pageSetup ?? {}), colBreaks: breaks } as never); });
  return mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages.map((html) => {
    const box = document.createElement('div');
    box.innerHTML = html;
    return [...box.querySelectorAll<HTMLElement>('.sp-run')].map((d) => {
      const inner = (d.firstElementChild ?? d) as HTMLElement, at = parseFloat(inner.style.marginLeft), wide = parseFloat(inner.style.width);
      return { before: 0 - parseFloat(d.style.marginLeft), w: parseFloat(d.style.width) + 4, set: inner.style.textAlign, at: inner.style.textAlign === 'right' ? at + wide : at + wide / 2, text: d.textContent, ...(wide > 10_000 ? { wide } : {}) };
    });
  });
};
const W = DEFAULT_COL_W;

describe('printed text set to the right with no empty cell beside it', () => {
  it('shows its end, as on the sheet', () => {
    const [page] = printed((s) => { s.setInput(0, 0, 'x'); s.setCell(0, 1, { input: LONG, style: { align: 'right' } }); s.setCell(1, 1, { input: 'ab', style: { align: 'right' } }); });
    expect(page).toEqual([{ before: 0, w: W, set: 'right', at: W - 6, text: LONG }]);
  });
});

describe('printed text set to the right or centered across a page break', () => {
  it('goes on over the empty cells of the other page', () => {
    // set to the right in the first column of page 2: 126 px of text in 64 px run over one column of page 1
    const right = printed((s) => { s.setInput(0, 0, 'x'); s.setCell(0, 3, { input: LONG, style: { align: 'right' } }); }, [3]);
    // (up to the page's edge, a pixel past where a text that ends there is cut)
    expect(right[0]).toEqual([{ before: 0, w: W + 1, set: 'right', at: 2 * W - 6, text: LONG }]);
    // centered in the last column of page 1: half of what is left over runs on to page 2
    const center = printed((s) => { s.setInput(0, 0, 'x'); s.setCell(0, 2, { input: LONG, style: { align: 'center' } }); s.setInput(0, 5, 'y'); }, [3]);
    // (from the page's edge: the 3 pixels a cell keeps free are not left there)
    expect(center[1]).toEqual([{ before: 3, w: W + 3, set: 'center', at: -W + W / 2, text: LONG }]);
  }, 30_000);

  it('stays off a page with no room, and off every page when it is outside the print area', () => {
    expect(printed((s) => { s.setInput(0, 0, 'x'); s.setInput(0, 4, 'z'); s.setCell(0, 6, { input: LONG + LONG, style: { align: 'right' } }); s.setPageSetup({ ...(s.pageSetup ?? {}), printArea: [R(0, 0, 1, 4)], colBreaks: [3] } as never); })).toEqual([[], []]);
    // (a filled cell there keeps it out)
    expect(printed((s) => { s.setInput(0, 2, 'x'); s.setCell(0, 3, { input: LONG, style: { align: 'right' } }); }, [3])[0]).toEqual([]);
  }, 30_000);
});

describe('text set to the right beside one that runs in from the left of the window', () => {
  it('stops where that one ends', () => {
    const clips = new Map<string, number>();
    let w = 0;
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: 6 * String(t).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'rect' ? (_x: number, _y: number, width: number) => { w = width; } : k === 'fillText' ? (t: string) => { clips.set(t, Math.round((w + 1) / W)); } : () => ({ addColorStop() {} })), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    const { wb, priv } = rig(), s = wb.sheet, sc = (priv.view as never as { scroller: HTMLElement }).scroller;
    let left = 0;
    Object.defineProperty(sc, 'scrollLeft', { get: () => left, set: (v: number) => { left = v; }, configurable: true });
    const end = LONG.toUpperCase();
    wb.edit('t', () => { s.setInput(1, 1, LONG); s.setCell(1, 4, { input: end, style: { align: 'right' } }); });
    const cells = () => { clips.clear(); priv.view.draw(); settleFrames(); return clips.get(end); };
    // 120 px of text and its margins: over one empty cell of 64 px beside its own, which the text from column B covers
    expect(cells()).toBe(2);
    wb.edit('t', () => s.setInput(1, 1, LONG + LONG));
    expect(cells()).toBe(1);
    left = 2 * W + 4;
    expect(cells()).toBe(1);
  });
});

describe('a LAMBDA of another sheet\'s own names', () => {
  const book = (formulas: string[]) => {
    const { wb, a, b } = two();
    wb.edit('t', () => {
      wb.setNames([
        { name: 'Total', formula: '=LAMBDA(x,SUM(x))', sheet: a }, { name: 'Row', formula: '=LAMBDA(x,ROW()+ROW(x))', sheet: a }, { name: 'Mine', formula: '=LAMBDA(x,SUM(x)+SUM($A$1:$A$2))', sheet: a },
        { name: 'Own', formula: '=LAMBDA(x,$A$1:$A$2)', sheet: a }, { name: 'Both', formula: '=$A$1:$A$2', sheet: a }, { name: 'Off', formula: '=LAMBDA(x,SUM(OFFSET(x,1,0)))', sheet: a },
        { name: 'Here', formula: '=ROW()', sheet: a }, { name: 'Named', formula: '=LAMBDA(x,x+Here)', sheet: a }, { name: 'Inner', formula: '=LAMBDA(x,LET(f,LAMBDA(y,y+ROW()),f(x)))', sheet: a }, { name: 'Beside', formula: '=LAMBDA(x,x+@$A$1:$A$2)', sheet: a },
      ]);
      ['100', '200', '300', '400'].forEach((v, r) => b.setInput(r, 0, v));
      b.setInput(0, 3, '1'); b.setInput(1, 3, '2');
      formulas.forEach((f, r) => b.setInput(r, 5, f));
    });
    return formulas.map((_, r) => shown(b, r, 5));
  };
  it('reads the cells it is given where they are, on the sheet that calls it', () => {
    // (Data has 7 and 8 in A1:A2, and nothing in A3 or D1)
    expect(book(['=Data!Total(A1:A1)', '=Data!Total(A1:A3)', '=Data!Mine(A1:A2)', '=Data!Off(A1)', '=Data!Total(A:A)'])).toEqual([100, 600, 315, 200, 1000]);
    expect(book(['=SUM(BYCOL(A1:A3,Data!Total))', '=SUM(MAP(A1:A2,Data!Total))', '=REDUCE(0,A1:A2,LAMBDA(t,v,t+Data!Total(v)))'])).toEqual([600, 300, 300]);
  });
  it('gives back cells of its own sheet, as a name of that sheet does, and is worked out for the cell that calls it', () => {
    expect(book(['=SUM(Data!Own(1))', '=SUM(Data!Both)', '=SUMIF(Data!Both,">7")', '=Data!Row(A3)'])).toEqual([15, 15, 8, 7]);
    // (the names and the LAMBDAs inside it too; rows 1 to 6, and Data's own cells beside rows 1 and 2)
    expect(book(['=Data!Named(100)', '=Data!Beside(100)', '=Data!Inner(100)', '=Data!Named(100)', '=SUM(MAP(D1:D2,Data!Inner))', '=LET(f,LAMBDA(x,Data!Named(x)+ROW()),f(100))'])).toEqual([101, 108, 103, 104, 13, 112]);
  });
  it('is #REF! with nothing after it once its sheet is deleted', () => {
    const { wb, a, b } = two();
    wb.edit('t', () => { wb.setNames([{ name: 'Dbl', formula: '=LAMBDA(x,x*2)', sheet: a }]); b.setInput(0, 0, '=1+Data!Dbl(SUM(3,(4)))*2'); });
    wb.edit('t', () => wb.removeSheet(a));
    expect([b.effectiveInput(0, 0), shown(b, 0, 0)]).toEqual(['=1+#REF!*2', '#REF!']);
    // (with a space before what it is given, and called again)
    const more = two();
    more.wb.edit('t', () => { more.wb.setNames([{ name: 'Add', formula: '=LAMBDA(x,LAMBDA(y,x+y))', sheet: more.a }]); more.b.setInput(0, 0, '=1+Data!Add (1)(2)*2'); });
    expect(shown(more.b, 0, 0)).toBe(7);
    more.wb.edit('t', () => more.wb.removeSheet(more.a));
    expect([more.b.effectiveInput(0, 0), shown(more.b, 0, 0)]).toEqual(['=1+#REF!*2', '#REF!']);
  });
  it('is found by a query that reads only the sheets it needs', () => {
    const { wb, a, b } = two();
    wb.edit('t', () => { wb.setNames([{ name: 'Dbl', formula: '=LAMBDA(x,x*2)', sheet: a }]); b.setInput(0, 0, '=Data!Dbl(3)'); });
    expect(sheetsRead(wb, 'sheet:Other')).toBeNull();
  });
});

describe('a name that uses another sheet\'s own name', () => {
  it('follows the cells an OFFSET in that one reads', () => {
    const { wb, a, b } = two();
    wb.edit('t', () => {
      wb.setNames([{ name: 'Off', formula: '=OFFSET(Data!$A$1,1,0)', sheet: a }, { name: 'Wrap', formula: '=Data!Off*10' }]);
      b.setInput(0, 0, '=Wrap');
    });
    expect(shown(b, 0, 0)).toBe(80);
    wb.edit('t', () => a.setInput(1, 0, '9'));
    expect(shown(b, 0, 0)).toBe(90);
  });
  it('gives each row its own list where the name depends on the row', () => {
    const { wb, a, b } = two();
    wb.edit('t', () => {
      wb.setNames([{ name: 'Step', formula: '=ROW()-1', sheet: a }, { name: 'Choices', formula: '=OFFSET(Data!$A$1,Step,0,1,1)', sheet: a }]);
      b.setValidations([{ id: 1, ranges: [R(0, 0, 1, 0)], kind: 'list', value1: '=Data!Choices' }]);
    });
    const host = wb.validationHost(b), v = b.validations[0];
    expect([0, 1].map((r) => listItems(v, b, host, r, 0))).toEqual([['7'], ['8']]);
    // (checked one after another with the lists already read, as Circle Invalid Data does)
    const lists = new Map();
    expect([0, 1].map((r) => passes(v, 7 + r, String(7 + r), b, host, r, 0, lists))).toEqual([true, true]);
  });
});

describe('Fill Right with blocks that touch', () => {
  it('goes from the left one on', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('t', () => { s.setInput(1, 0, 'a'); s.setInput(0, 2, 'q'); s.setInput(1, 2, 'old'); });
    r.priv.view.select(R(0, 2, 1, 4), { r: 0, c: 2 }, undefined, false, [R(1, 0, 2, 2)]);
    (r.priv as never as { fillRight(): void }).fillRight();
    expect([1, 2, 3, 4].map((c) => s.shownText(1, c))).toEqual(['a', 'a', 'a', 'a']);
  });
  it('and puts no structure an earlier block hands on over an array\'s cells', () => {
    const wb = new Workbook(), s = wb.sheet;
    // (A3's array covers B3; B1 has the structure, B1:B2 is filled from it, then B2:B4 from B2)
    wb.edit('t', () => { s.setCell(0, 1, { input: '', structure: { kind: 'test' } } as never); s.setInput(2, 0, '=SEQUENCE(1,2)'); });
    const fills = [{ src: R(0, 1), dst: R(0, 1, 1, 1) }, { src: R(1, 1), dst: R(1, 1, 3, 1) }];
    expect(fills.map((f) => fillOnSpill(s, f.src, f.dst))).toEqual([null, null]);
    expect(fillsOnSpill(s, fills, true).some((h) => h)).toBe(true);
  });
});

describe('long text printed beside a page break', () => {
  const text = (align?: 'center') => (s: Sheet) => { s.setCell(0, 0, { input: LONG + LONG + LONG, ...(align ? { style: { align } } : {}) }); s.setInput(3, 5, 'x'); };
  it('doesn\'t come in from outside the print area', () => {
    for (const align of [undefined, 'center'] as const) {
      expect(printed((s) => { text(align)(s); s.setPageSetup({ ...(s.pageSetup ?? {}), printArea: [R(0, 1, 3, 5)], colBreaks: [2] } as never); })).toEqual([[], []]);
    }
  }, 30_000);
  it('nor from the columns repeated at the left of the page', () => {
    const pages = printed((s) => { text()(s); s.setPageSetup({ ...(s.pageSetup ?? {}), titleCols: [0, 0], colBreaks: [2] } as never); });
    expect(pages[1].filter((x) => x.before > 0)).toEqual([]);
  }, 30_000);
  it('of any length is set to the right at its place', () => {
    const long = 'abcdefghij'.repeat(400), [page] = printed((s) => { s.setInput(0, 0, 'x'); s.setCell(0, 1, { input: long, style: { align: 'right' } }); });
    expect(page[0].at).toBe(W - 6);
    expect(page[0].wide).toBeGreaterThan(20_000);
  }, 30_000);
});
