// @vitest-environment jsdom
//
// Spreadsheet fixes from a review of stability: one describe for each. Expected values are counts and row numbers that
// follow from what is typed here, and Excel's rules for them as documented (ROW, IF, SUMIF, 32,767 characters in a cell).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';

vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  pathExists: async () => true,
  writeFile: async () => undefined,
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import type { Chart } from '../src/sheet/chart';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { parseRange } from '../src/sheet/refs';
import { isError, type Value } from '../src/sheet/values';
import type { Shown } from '../src/ui/next-shown';

function book(cells: Record<string, string> = {}): { wb: Workbook; s: Sheet; put: (c: Record<string, string>) => void; get: (a: string) => Value } {
  const wb = new Workbook(), s = wb.sheets[0];
  const at = (a: string) => parseRange(a)!;
  const put = (c: Record<string, string>) => wb.edit('Type', () => { for (const [a, v] of Object.entries(c)) s.setInput(at(a).r1, at(a).c1, v); });
  put(cells);
  return { wb, s, put, get: (a) => s.value(at(a).r1, at(a).c1) };
}
const code = (v: Value) => (isError(v) ? v.code : v);
const took = (f: () => void): number => { const t = performance.now(); f(); return performance.now() - t; };

describe('a LAMBDA that calls itself more than once at each step', () => {
  const twice = (n: number, name = 'Twice') => `=${name}(${n})`;
  const named = () => {
    const b = book();
    b.wb.edit('Names', () => b.wb.setNames([{ name: 'Twice', formula: 'LAMBDA(n,IF(n<1,1,Twice(n-1)+Twice(n-1)))' }]));
    return b;
  };
  // (one that never ends is in sheet-lambda-limit.test.ts: this one takes two million calls)
  it('ends in #NUM! past a million and a half calls', () => {
    const b = named();
    b.put({ A1: twice(20) });
    expect(code(b.get('A1'))).toBe('#NUM!');
  }, 90_000);
  it('gives its answer where it stops by itself, in many formulas', () => {
    const b = named();
    b.put(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`B${i + 1}`, twice(10)])));
    expect(b.get('B1')).toBe(1024);
    expect(b.get('B200')).toBe(1024);
    b.put(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`C${i + 1}`, twice(16)])));
    expect([b.get('C1'), b.get('C12')]).toEqual([65536, 65536]);
  }, 60_000);
});

describe('ROW of a whole column', () => {
  const cells = { A2: 'x', A7: 'y', A5: 'z', B1: '=MAX(IF(A:A<>"",ROW(A:A)))', B2: '=MAX((A:A<>"")*ROW(A:A))', B3: '=MAX(ROW(A:A))', B4: '=MIN(IF(A:A="",ROW(A:A)))', B5: '=MAX(IF(A:A="",ROW(A:A)))', B6: '=SUMPRODUCT((A:A="z")*ROW(A:A))', B7: '=MAX(IF(ROW(A:A)<9,ROW(A:A)))', B8: '=COUNT(IF(A:A<>"",ROW(A:A)))', B9: '=ROWS(IF(A:A<>"",ROW(A:A)))' };
  it('gives the same answers as over every row', () => {
    const { get } = book(cells);
    // (the sheet has 1,048,576 rows; those with something are 2, 5 and 7)
    expect(['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9'].map(get)).toEqual([7, 7, 1048576, 1, 1048576, 5, 8, 3, 1048576]);
  }, 60_000);
  it('reaches FILTER, TAKE, UNIQUE, TOCOL, SCAN and TEXTJOIN with every row', () => {
    const { get } = book({
      A1: 'x', A2: 'y', A3: 'z',
      C1: '=ROWS(FILTER((A:A<>"")*ROW(A:A),(A:A<>"")*ROW(A:A)=0))', C2: '=TAKE(IF(A:A<>"",ROW(A:A),"-"),-1)', C3: '=ROWS(UNIQUE((A:A<>"")*ROW(A:A)))',
      C4: '=ROWS(TOCOL((A:A<>"")*ROW(A:A)))', C5: '=MAX(SCAN(0,(A:A<>"")*ROW(A:A),LAMBDA(a,b,a+1)))', C6: '=TEXTJOIN(",",TRUE,TAKE((A:A<>"")*ROW(A:A),5))',
      C7: '=MAX(LAMBDA(x,ROWS(UNIQUE(x)))((A:A<>"")*ROW(A:A)))', C8: '=AVERAGE((A:A<>"")*ROW(A:A))', C9: '=MIN((A:A<>"")*ROW(A:A))',
    });
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => get(`C${i}`))).toEqual([1048573, '-', 4, 1048576, 1048576, '1,2,3,0,0', 4, 6 / 1048576, 0]);
  }, 90_000);
  it('in a test for the rows in use is quick, twenty times over', () => {
    const { put, get } = book({ A2: 'x', A7: 'y' });
    const t = took(() => put(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`C${i + 1}`, i % 2 ? '=MAX(IF(A:A<>"",ROW(A:A)))' : '=MAX((A:A<>"")*ROW(A:A))']))));
    expect(get('C40')).toBe(7);
    expect(t).toBeLessThan(4000);
  }, 60_000);
});

describe('a formula that nests or reaches very far', () => {
  it('with thousands of terms in a SUMIF leaves the other formulas their values', () => {
    const { put, get } = book({ A1: '5', B1: '=A1*2' });
    put({ C1: `=SUMIF(A1:A3,">0",A1:A3)+SUM(${Array.from({ length: 4000 }, () => '1').join('+')})` });
    expect(get('B1')).toBe(10);
    put({ A1: '6' });
    expect(get('B1')).toBe(12);
  });
  it('that sums whole rows a thousand times is read once for each, and follows a change in any column', () => {
    const { wb, put, get } = book({ XFD2000: '3' });
    put(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`A${i + 1}`, `=SUM(B${2000 + i}:XFD${2000 + i})`])));
    expect(get('A1')).toBe(3);
    const g = (wb as unknown as { graph: { readers: { cols: Map<number, number[]> } } }).graph;
    expect(g.readers.cols.size).toBeLessThan(1000);
    put({ ZZ2000: '4' });
    expect(get('A1')).toBe(7);
    put({ C2999: '9' });
    expect(get('A1000')).toBe(9);
  }, 60_000);
  it('that reads many columns in each of thousands of rows follows a change to all of them soon', () => {
    const { put, get } = book({ CZ1: '0' });
    put(Object.fromEntries(Array.from({ length: 6000 }, (_, i) => [`A${i + 1}`, `=SUM(B${i + 1}:CZ${i + 1})`])));
    const t = took(() => put(Object.fromEntries(Array.from({ length: 6000 }, (_, i) => [`D${i + 1}`, '2']))));
    expect([get('A1'), get('A6000')]).toEqual([2, 2]);
    expect(t).toBeLessThan(5000);
  }, 60_000);
  it('that can’t spill is told so before its cells are filled out', () => {
    const { put, get } = book({ B1: '1', CV30001: '1' });
    put({ B2: '5' });
    const t = took(() => put({ A1: '=B1:CV30001' }));
    expect(code(get('A1'))).toBe('#SPILL!');
    expect(t).toBeLessThan(1500);
  }, 30_000);
});

describe('the steps Undo keeps', () => {
  it('are fewer when each holds very many changes, and the last five are always kept', () => {
    const { wb, put } = book();
    const list = (wb as unknown as { undoList: { label: string; changes: unknown[] }[] }).undoList;
    for (let i = 0; i < 9; i++) list.push({ label: `Sort ${i}`, changes: new Array(900_000) });
    put({ A1: '1' });
    expect(list.map((e) => e.label)).toEqual(['Sort 5', 'Sort 6', 'Sort 7', 'Sort 8', 'Type']);
    // (one very large step can still be undone after a few cells are typed)
    list.splice(0, list.length, { label: 'Huge', changes: new Array(3_000_000) });
    for (const v of ['2', '3', '4', '5']) put({ A1: v });
    expect(list[0].label).toBe('Huge');
  });
});

describe('formatting a large block over rows and columns with their own formatting', () => {
  it('goes by the parts that differ', () => {
    const { wb, s } = book();
    wb.edit('Color', () => {
      for (let i = 0; i < 3000; i++) { s.setRowStyle(i, { bold: true }); s.setColStyle(i, { italic: true }); }
    });
    const t = took(() => wb.edit('Fill', () => s.patchStyle({ r1: 0, c1: 0, r2: 5000, c2: 5000 }, { fill: '#ffff00' })));
    expect(t).toBeLessThan(3000);
    expect(s.styleAt(10, 10)).toMatchObject({ bold: true, fill: '#ffff00' });
    expect(s.styleAt(4000, 10)).toMatchObject({ italic: true, fill: '#ffff00' });
    expect(s.styleAt(4000, 4000)?.italic).toBeUndefined();
  }, 60_000);
});

describe('Enter and Tab in a selected block with cells that don’t show', () => {
  const sheet = (rows: (r: number) => boolean, cols: (c: number) => boolean, merges: { r1: number; c1: number; r2: number; c2: number }[] = []): Shown & { asked: number } => {
    const s = { asked: 0, rowShut: (r: number) => (s.asked++, rows(r)), colShut: (c: number) => (s.asked++, cols(c)), mergeAt: (r: number, c: number) => merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) };
    return s;
  };
  /** Going cell by cell, as the plain rule says it. */
  const plain = (s: Shown, box: { r1: number; c1: number; r2: number; c2: number }, down: boolean, i: number, dir: 1 | -1): number => {
    const h = box.r2 - box.r1 + 1, w = box.c2 - box.c1 + 1, size = h * w;
    for (; i >= 0 && i < size; i += dir) {
      const r = box.r1 + (down ? i % h : Math.floor(i / w)), c = box.c1 + (down ? Math.floor(i / h) : i % w), m = s.mergeAt(r, c);
      if (!s.rowShut(r) && !s.colShut(c) && (!m || (m.r1 === r && m.c1 === c))) return i;
    }
    return i;
  };
  const module = () => import('../src/ui/next-shown');
  it('go to the same cell as one by one', async () => {
    const { nextShown, waySize } = await module();
    const s = sheet((r) => r === 2 || r === 3 || r === 9, (c) => c === 1 || c === 5, [{ r1: 4, c1: 2, r2: 6, c2: 4 }, { r1: 0, c1: 0, r2: 1, c2: 0 }, { r1: 7, c1: 6, r2: 12, c2: 9 }]);
    for (const box of [{ r1: 0, c1: 0, r2: 9, c2: 7 }, { r1: 5, c1: 3, r2: 8, c2: 7 }, { r1: 2, c1: 0, r2: 3, c2: 7 }, { r1: 0, c1: 5, r2: 9, c2: 5 }]) for (const down of [true, false]) for (const dir of [1, -1] as const) {
      const size = waySize({ box, down });
      for (let i = 0; i < size; i++) expect([box, down, dir, i, nextShown(s, { box, down }, i, dir)]).toEqual([box, down, dir, i, plain(s, box, down, i, dir)]);
    }
  });
  it('do not go through every hidden cell of a sheet', async () => {
    const { nextShown, waySize } = await module();
    const all = { r1: 0, c1: 0, r2: 1048575, c2: 16383 };
    const rows = sheet((r) => r > 0, () => false), cols = sheet(() => false, (c) => c > 0);
    expect(nextShown(rows, { box: all, down: false }, 16384, 1)).toBe(waySize({ box: all, down: false }));
    expect(nextShown(cols, { box: all, down: true }, 1048576, 1)).toBe(waySize({ box: all, down: true }));
    const none = sheet(() => false, () => true);
    expect(nextShown(none, { box: all, down: false }, 5, 1)).toBe(waySize({ box: all, down: false }));
    const merged = sheet(() => false, () => false, [all]);
    expect(nextShown(merged, { box: all, down: false }, 1, 1)).toBe(waySize({ box: all, down: false }));
    expect(Math.max(rows.asked, cols.asked, none.asked, merged.asked)).toBeLessThan(5_000_000);
  });
});

describe('AutoSave of a workbook with text longer than an Excel cell holds', () => {
  it('says once that the file has it cut, and again after a save without', async () => {
    const { wb, put } = book({ A1: 'x'.repeat(40_000) });
    const said: string[] = [];
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => said.push(m),
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => ({ book: wb, warnings: [] }) as never, write: async () => new Uint8Array([1]) as never },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
    };
    const ws = new Workspace(new Doc(), hooks);
    expect(await ws.openBytes(zipSync({ 'xl/workbook.xml': strToU8('<workbook/>') }), 'Data.xlsx', { kind: 'path', path: '/data/Data.xlsx' })).toBe(true);
    const cut = () => said.filter((m) => m.includes('32,767'));
    const save = async (text: string) => { put({ A1: text }); expect(await ws.save(ws.active, 'autosaved')).toBe(true); };
    await save('y'.repeat(40_000));
    expect(cut()).toEqual(['Data.xlsx was saved. One cell holds more than Excel\'s 32,767 characters: cut to that in the file.']);
    await save('z'.repeat(40_000));
    expect(cut()).toHaveLength(1);
    await save('short');
    await save('y'.repeat(40_000));
    expect(cut()).toHaveLength(2);
  });
});

describe('the pictures of charts', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k === 'measureText' ? (x: string) => ({ width: 6 * x.length }) : k in t ? t[k as string] : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });
  it('are never larger than a canvas can be, nor kept without end', () => {
    const { wb } = book({ A1: '1', A2: '2' });
    const root = document.createElement('div');
    document.body.append(root);
    const v = new SheetView(root, new Proxy({} as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => false) }) as unknown as SheetViewHost);
    v.show(wb);
    const inside = v as unknown as { chartPicture(c: Chart): { canvas: HTMLCanvasElement }; chartCache: Map<number, { canvas: HTMLCanvasElement }> };
    const chart = (id: number, w: number, h: number): Chart => ({ id, kind: 'column', series: [], x: {}, y: {}, legend: 'none', at: { r: 0, c: 0, dx: 0, dy: 0 }, w, h }) as unknown as Chart;
    const { canvas } = inside.chartPicture(chart(1, 100_000, 50_000));
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(8192);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(32_100_000);
    expect(canvas.width / canvas.height).toBeCloseTo(2, 2);
    // (one of ordinary size is drawn at the screen's own resolution)
    expect(inside.chartPicture(chart(2, 480, 288)).canvas).toMatchObject({ width: 480, height: 288 });
    for (let id = 3; id < 53; id++) inside.chartPicture(chart(id, 3000, 2000));
    const held = [...inside.chartCache.values()].reduce((n, x) => n + x.canvas.width * x.canvas.height, 0);
    expect(held).toBeLessThanOrEqual(128_000_000);
    expect(inside.chartCache.has(52)).toBe(true);
  });
});
