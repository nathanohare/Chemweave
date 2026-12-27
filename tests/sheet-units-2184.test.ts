// @vitest-environment jsdom
//
// Small spreadsheet and Knowledge Base faults: ranges with a unit, merged cells beside a new column, arrays of one value and
// sheets found by name. The old Excel files are built here record by record as [MS-XLS] lays them out (BOF 2.4.21,
// BOUNDSHEET8 2.4.28, NUMBER 2.4.180). The numbers are made-up data, not chemistry.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { cellNumbers, parseUserTable, searchedShift, sortRows } from '../src/kb/tables';
import type { Range } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { newTable } from '../src/sheet/table-styles';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { DocView } from '../src/ui/doc-view';
import type { Contents } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';

beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const shows = (s: Sheet, r: number, c: number) => { const v = s.value(r, c); return isError(v) ? v.code : v; };

const sampleDrawing = (text = 'C'): Contents => ({
  atoms: [], bonds: [], arrows: [], shapes: [],
  captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text }] }],
});

describe('Knowledge Base numbers', () => {
  it('reads a dash after a unit as a range, and as a minus where a number starts', () => {
    expect(['7.2 ppm–7.3', '7.2 ppm – 7.3 ppm', '10 °C–20 °C', 'Table–1', 'Auto–5'].map(cellNumbers)).toEqual([[7.2, 7.3], [7.2, 7.3], [10, 20], [1], [5]]);
    expect(['–78 to –70', 'δ: –0.5', '–1.2 – –0.5', 'ca. –5', '(–3, –4)', '–1 and –2'].map(cellNumbers)).toEqual([[-78, -70], [-0.5], [-1.2, -0.5], [-5], [-3, -4], [-1, -2]]);
  });

  it('keeps the minus of a dash after a word that is no unit', () => {
    expect(['mp –5', 'δ–0.5', 'ΔH –50 kJ', 'from –78 to –70', '7.2 at –78 °C', 'ca.–5', '1H –0.5', '1.2 (t), Me –0.2'].map((t) => cellNumbers(t).filter((n) => n < 0))).toEqual([[-5], [-0.5], [-50], [-78, -70], [-78], [-5], [-0.5], [-0.2]]);
    expect(searchedShift('δ –0.5')).toBe(-0.5);
    expect(['5 °C –10 °C', '1.2 kJ/mol–1.5'].map(cellNumbers)).toEqual([[5, 10], [1.2, 1.5]]);
  });

  it('takes a column of numbers and limits in a table of one\'s own for numbers', () => {
    const t = parseUserTable('Name,Value,Note\na,<10,x\nb,9,<3\nc,≤ –0.5,4\nd,,5', 'Mine', 'mine')!;
    expect(t.columns.map((c) => !!c.numeric)).toEqual([false, true, false]);
    expect(sortRows(t.rows.map((row) => ({ row })) as never, t.columns[1], false).map((r) => r.row[t.columns[0].key])).toEqual(['c', 'b', 'a', 'd']);
  });
});

describe('A chart that the list of sheets of an old Excel file names', () => {
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
  const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
  const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
  const LISTED = (at: number, name: string, type: number) => rec(0x0085, [...u32(at), 0, type, name.length, 0, ...[...name].map((c) => c.charCodeAt(0))]);
  const first = [...BOF(0x10), ...NUMBER(0, 0, 1), ...NUMBER(1, 0, 2)], chart = [...BOF(0x20), ...EOF];
  /** How many cells each sheet has, with a chart listed where the first sheet's `first` ends. */
  const cells = (rest: number[], more: (at: number) => number[] = () => []) => {
    const globals = (at: number) => [...BOF(5), ...LISTED(at, 'Good', 0), ...LISTED(at + first.length, 'Chart', 2), ...more(at), ...EOF];
    return readXls(writeCfb([['Workbook', Uint8Array.from([...globals(globals(0).length), ...first, ...rest])]])).book.sheets.map((s) => s.cells.size);
  };
  it('cuts no sheet short that goes on after it', () => {
    expect(cells([...chart, ...NUMBER(2, 0, 3), ...EOF])[0]).toBe(3);
    // (nor when there are two in the sheet)
    expect(cells([...chart, ...chart, ...NUMBER(2, 0, 3), ...EOF])[0]).toBe(3);
  });
  it('is not looked past from every sheet of a damaged file', () => {
    // (each "sheet" begins at a number just before a listed chart with no end, so each would go through the rest of the file)
    const n = 2000, one = [...NUMBER(0, 0, 1), ...BOF(0x20)], step = one.length;
    const globals = (at: number) => [...BOF(5), ...Array.from({ length: n }, (_, i) => [...LISTED(at + i * step, `S${i}`, 0), ...LISTED(at + i * step + NUMBER(0, 0, 1).length, `C${i}`, 2)]).flat(), ...EOF];
    const head = globals(globals(0).length), stream = new Uint8Array(head.length + n * step + 2_000_000);
    stream.set(head);
    for (let i = 0; i < n; i++) stream.set(one, head.length + i * step);
    for (let at = head.length + n * step; at < stream.length; at += 4) stream.set([0x03, 0x02], at);
    const file = writeCfb([['Workbook', stream]]), t = performance.now();
    readXls(file);
    const ms = performance.now() - t;
    expect(ms).toBeLessThan(3000);
  }, 60_000);
  it('ends a sheet that lacks its end when it is a sheet of its own', () => {
    expect(cells(chart)[0]).toBe(2);
    expect(cells([...chart, ...BOF(0x10), ...NUMBER(5, 5, 5), ...EOF], (at) => LISTED(at + first.length + chart.length, 'Two', 0))).toEqual(expect.arrayContaining([2, 1]));
  });
});

describe('A new column beside a merged cell', () => {
  const properties = (setUp: (s: Sheet) => void) => {
    const { wb, priv, flashes } = rig(), s = wb.sheet;
    wb.edit('t', () => { s.setInput(1, 0, 'Compound'); s.setStructure(2, 0, sampleDrawing()); s.setStructure(3, 0, sampleDrawing()); setUp(s); });
    priv.insertPropertyColumns(s, 0, [{ name: 'MW' }], R(1, 0, 3, 0));
    return { s, flashes, wb };
  };
  it('is refused by Insert Property Column when the merged cell is over its rows', () => {
    const { s, flashes } = properties((x) => { x.setMerges([R(3, 0, 3, 1)]); });
    expect(flashes.at(-1)).toMatch(/merged cell/);
    expect([s.colDefs.size, s.merges]).toEqual([0, [R(3, 0, 3, 1)]]);
  });
  it('gets no heading from Insert Property Column under a merged title, whose block then spans it too', () => {
    const { s } = properties((x) => { x.setMerges([R(1, 0, 1, 1)]); });
    expect(s.colDefs.get(1)?.formula).toMatch(/^=MW\(/);
    expect([s.cell(1, 1)?.input, s.merges]).toEqual([undefined, [R(1, 0, 1, 2)]]);
  });
  it('is refused over the heading of a table', () => {
    const { s, flashes } = properties((x) => { x.setTables([newTable(R(1, 0, 3, 0), [])]); x.setMerges([R(1, 0, 1, 1)]); });
    expect(flashes.at(-1)).toMatch(/merged cell/);
    expect(s.colDefs.size).toBe(0);
  });

  const names = async (merge: Range) => {
    const { mode, wb, priv, flashes } = rig(['Sheet1'], { toStructure: async () => ({ contents: sampleDrawing(), notes: [] }) } as never), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, 'Name'); s.setInput(1, 0, 'ethanol'); s.setInput(2, 0, 'methanol'); s.setMerges([merge]); });
    mode.view.select(R(1, 0, 2, 0), { r: 1, c: 0 });
    await priv.structureFromName();
    return { s, flashes };
  };
  it('is refused by Structure from Name when the merged cell is over its rows, and gets no heading under a title', async () => {
    const over = await names(R(2, 0, 2, 1));
    expect(over.flashes.at(-1)).toMatch(/merged cell/);
    expect([!!over.s.cell(1, 1)?.structure, over.s.merges]).toEqual([false, [R(2, 0, 2, 1)]]);
    const title = await names(R(0, 0, 0, 1));
    expect([!!title.s.cell(1, 1)?.structure, title.s.cell(0, 1)?.input]).toEqual([true, undefined]);
  });
});

describe('A sheet found by its name', () => {
  it('is found, or missed, without going through every sheet each time', () => {
    const wb = new Workbook(Array.from({ length: 300 }, (_, i) => `S${i}`));
    let looks = 0;
    const name = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(wb.sheet), 'name');
    const low = String.prototype.toLowerCase;
    const spy = vi.spyOn(String.prototype, 'toLowerCase').mockImplementation(function (this: string) { looks++; return low.call(this); });
    try { for (let k = 0; k < 100; k++) { wb.sheetNamed('none'); wb.sheetNamed(`s${k}`); } } finally { spy.mockRestore(); }
    expect(name?.get).toBeTruthy();
    expect(looks).toBeLessThan(1000);
    expect([wb.sheetNamed('none'), wb.sheetNamed('s299')]).toEqual([undefined, wb.sheets[299]]);
  });
  it('is right after a rename, a move and an undo, in formulas too', () => {
    const wb = new Workbook(['A', 'B']), [a, b] = wb.sheets;
    wb.edit('t', () => { b.setInput(0, 0, '7'); a.setInput(0, 0, '=B!A1'); a.setInput(1, 0, '=SUM(A:B!B1)'); });
    expect([wb.sheetNamed('b'), wb.sheetNamed('C')]).toEqual([b, undefined]);
    wb.edit('r', () => b.rename('C'));
    expect([wb.sheetNamed('b'), wb.sheetNamed('c'), a.value(0, 0)]).toEqual([undefined, b, 7]);
    wb.undo();
    expect([wb.sheetNamed('b'), wb.sheetNamed('c')]).toEqual([b, undefined]);
    wb.edit('add', () => { wb.addSheet('C'); });
    expect(wb.sheetNamed('c')).toBe(wb.sheets.find((s) => s.name === 'C'));
  });
});

describe('An array of one value', () => {
  /** What each formula shows in C1, with A6:A8 holding 7, a word and nothing, and `D1` asking for the # range of C1. */
  const both = (f: string) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { s.setInput(5, 0, '7'); s.setInput(6, 0, "'5"); s.setInput(0, 0, '=SEQUENCE(1)'); s.setInput(0, 2, f); s.setInput(0, 3, '=ROWS(C1#)'); });
    return [shows(s, 0, 2), shows(s, 0, 3)];
  };
  it('stays one through A1#', () => {
    expect([both('=A1#'), both('=A1#*2'), both('=IFERROR(A1#,0)')]).toEqual([[1, 1], [2, 1], [1, 1]]);
    // (a sum of it is no array)
    expect(both('=SUM(A1#)')).toEqual([1, '#REF!']);
  });
  it('as a test gives an array from IF, IFS, SWITCH and CHOOSE', () => {
    for (const f of ['=IF(SEQUENCE(1)=1,"a","b")', '=IFS(SEQUENCE(1)=1,"a")', '=SWITCH(SEQUENCE(1),1,"a","b")', '=SWITCH(SEQUENCE(1),2,"b","a")', '=CHOOSE(SEQUENCE(1),"a","b")']) expect(both(f), f).toEqual(['a', 1]);
    for (const f of ['=IF(TRUE,"a","b")', '=IFS(TRUE,"a")', '=SWITCH(1,1,"a")', '=CHOOSE(1,"a")']) expect(both(f), f).toEqual(['a', '#REF!']);
    // (the cells themselves, where the test is no array)
    expect(both('=SUM(IF(TRUE,A6:A7))')[0]).toBe(7);
  });
  it('as a test leaves a cell that is picked a cell', () => {
    for (const f of ['=ROW(IF(SEQUENCE(1)=1,A6))', '=ROW(CHOOSE(SEQUENCE(1),A6))', '=ROW(IFS(SEQUENCE(1)=1,A6))', '=ROW(SWITCH(SEQUENCE(1),1,A6))', '=ROW(OFFSET(IF(A1#,A6),0,0))']) expect(both(f)[0], f).toBe(6);
    expect([both('=COUNTIF(IF(SEQUENCE(1)=1,A6),">3")')[0], both('=IF(SEQUENCE(1)=1,A6)')]).toEqual([1, [7, 1]]);
  });
  it('that is text counts for nothing in SUM, as text in any array does', () => {
    // (SUM: "If an argument is an array or reference, only numbers in that array or reference are counted.")
    expect(both('=SUM({"5"})')[0]).toBe(0);
    expect(both('=SUM(IF(SEQUENCE(1)=1,"5"))')[0]).toBe(0);
    expect(both('=COUNT(FILTER(A6:A7,A6:A7="5"))')[0]).toBe(0);
    expect([both('=SUM("5")')[0], both('=SUM({5})')[0], both('=MAX(SEQUENCE(1)*3)')[0]]).toEqual([5, 5, 3]);
  });
});

describe('The mouse wheel counted in lines', () => {
  const turned = (init: WheelEventInit, setUp: (v: DocView) => void) => {
    const view = new DocView(document.body.appendChild(document.createElement('div'))), { scroller } = view as unknown as { scroller: HTMLElement };
    setUp(view);
    scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }));
    return scroller.scrollLeft;
  };
  it('moves pages side by side as far as one counted in pixels, and turns a page', () => {
    const side = (v: DocView) => { v.sideways = true; };
    expect(turned({ deltaY: 3, deltaMode: 1 }, side)).toBe(48);
    expect(turned({ deltaY: 48 }, side)).toBe(48);
    const turn = vi.fn();
    turned({ deltaY: 4, deltaMode: 1 }, (v) => { v.turnPages = turn; });
    expect(turn).toHaveBeenCalledWith(1);
  });
});
