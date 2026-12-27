// @vitest-environment jsdom
//
// Small spreadsheet faults gathered from older lists: names of a table without a header row, Header Row turned off, text set to the
// right or centered that runs on, blocks selected with Ctrl, a sheet's own name used from another sheet, and Excel's values where
// a formula turns an error into a number. The numbers and words are made up, not chemistry.
// In the grid and print tests every letter is 6 px wide (the stubbed canvas) and a column 64 px.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileValues, keepFileValues, type FileValue } from '../src/io/xlsx-cached';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { cellNumbers } from '../src/kb/tables';
import { parseDelimited } from '../src/sheet/csv';
import { pasteSpecial } from '../src/sheet/data-tools';
import { DEFAULT_COL_W } from '../src/sheet/layout';
import { renameInFormula } from '../src/sheet/names';
import { group, outlineGroups, setCollapsed } from '../src/sheet/outline';
import { MAX_COLS, MAX_ROWS, keyOf, typedRange, type Range } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { runsAs, textSpan } from '../src/sheet/text-run';
import { isError } from '../src/sheet/values';
import { applyView, captureView } from '../src/sheet/views';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { sizeLines } from '../src/ui/sheet-lines';
import { sheetsRead } from '../src/ui/sheet-query-ui';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const row = (r: number): Range => R(r, 0, r, MAX_COLS - 1);
const col = (c: number): Range => R(0, c, MAX_ROWS - 1, c);
const fill = (s: Sheet, rows: string[][]) => rows.forEach((line, r) => line.forEach((t, c) => { if (t) s.setInput(r, c, t); }));
const column = (s: Sheet, c: number, n: number) => Array.from({ length: n }, (_, r) => s.shownText(r, c));

describe('A table without a header row', () => {
  const headless = () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['Column1', 'Column2', 'Mass'], ['1', '2', '3'], ['4', '5', '6']]); s.setTables([newTable(R(0, 0, 2, 2), [])]); });
    wb.edit('Delete', () => s.deleteRows(0, 1));
    return { wb, s, names: () => s.tables[0].columns!.map((x) => x.name) };
  };
  it('keeps its columns\' names when one is inserted, and the new one takes a free name', () => {
    const { wb, s, names } = headless();
    wb.edit('Insert', () => s.insertCols(1, 2));
    expect(names()).toEqual(['Column1', 'Column3', 'Column4', 'Column2', 'Mass']);
  });
});

describe('Header Row', () => {
  const made = () => {
    const r = rig(), s = r.wb.sheet, box = document.querySelector<HTMLInputElement>('[data-table-opt="header"]')!;
    r.wb.edit('t', () => { fill(s, [['5 g', 'Mass'], ['1', '2'], ['3', '4']]); s.setCell(0, 0, { input: "'5 g" }); s.setTables([newTable(R(0, 0, 2, 1), [])]); s.setFilter({ range: R(0, 0, 2, 1), conditions: { 0: { kind: 'values', allowed: ['3'] } } }); });
    r.priv.view.select(R(1, 0));
    const tick = (on: boolean) => { box.checked = on; box.dispatchEvent(new Event('change')); };
    return { ...r, s, box, tick };
  };
  it('can be turned off: its cells are cleared, the names kept, the filter gone, in one step', async () => {
    const { wb, s, box, tick, flashes } = made();
    expect(s.hiddenRows.has(1)).toBe(true);
    tick(false);
    expect([box.checked, flashes, s.shownText(0, 0), s.shownText(0, 1), s.filter, s.hiddenRows.size]).toEqual([false, [], '', '', null, 0]);
    expect(s.tables[0]).toMatchObject({ header: false, range: R(1, 0, 2, 1), columns: [{ name: '5 g' }, { name: 'Mass' }] });
    const back = (await readXlsx(await writeXlsx(wb, { structure: async () => null } as never))).book.sheet;
    expect(back.tables[0]).toMatchObject({ header: false, range: R(1, 0, 2, 1), columns: [{ name: '5 g' }, { name: 'Mass' }] });
    wb.undo();
    expect(s.tables[0]).toMatchObject({ header: true, range: R(0, 0, 2, 1) });
    expect([s.shownText(0, 0), s.hiddenRows.has(1)]).toEqual(['5 g', true]);
  });
  it('turned on again puts a name like 5 g back as text, in a column of masses too', () => {
    const { wb, s, tick, priv } = made();
    wb.edit('t', () => { s.setFilter(null); s.deleteRows(0, 1); s.setColStyle(0, { numFmt: '0.0 "mg"' }); });
    priv.view.select(R(0, 0));
    expect(s.tables[0]).toMatchObject({ header: false, range: R(0, 0, 1, 1) });
    tick(true);
    expect([s.value(0, 0), s.value(0, 1)]).toEqual(['5 g', 'Mass']);
    expect(s.tables[0]).toMatchObject({ header: true, range: R(0, 0, 2, 1) });
  });
  it('stays on where the table has no row of data', () => {
    const { wb, s, box, tick, flashes, priv } = made();
    wb.edit('t', () => { s.setFilter(null); s.setTables([newTable(R(0, 0, 0, 1), [])]); });
    priv.view.select(R(0, 0));
    tick(false);
    expect([box.checked, s.tables[0].header, flashes.length]).toEqual([true, true, 1]);
  });
});

describe('Text and formats that come in', () => {
  it('a line break in quotes is one line feed, whatever the text ends its lines with', () => {
    expect(parseDelimited('"a\r\nb"\tc\r\n"d\re"\tf\r\n', '\t')).toEqual([['a\nb', 'c'], ['d\ne', 'f']]);
  });
  it('Values & Number Formats of a whole row takes the number format of its empty cells too', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setRowStyle(0, { numFmt: '0.00' }); s.setColStyle(3, { bold: true }); });
    const from = row(0);
    wb.edit('Paste', () => pasteSpecial(s, { row: 4, col: 0 }, s.copy(from), { what: 'values-numfmt' }, { sheet: s, range: from }));
    wb.edit('t', () => s.setInput(4, 1, '2'));
    // (as far as the cells copied go; the look of its own column stays)
    expect([s.styleAt(4, 0)?.numFmt, s.shownText(4, 0)]).toEqual(['0.00', '1.00']);
    const small = R(0, 0, 0, 3);
    wb.edit('Paste', () => pasteSpecial(s, { row: 6, col: 0 }, { ...s.copy(from), cols: 4 }, { what: 'values-numfmt' }, { sheet: s, range: small }));
    expect([s.styleAt(6, 2)?.numFmt, s.styleAt(6, 3)?.numFmt, s.styleAt(6, 3)?.bold]).toEqual(['0.00', '0.00', true]);
  });
  it('a filter by more or less than TRUE keeps no text', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => fill(s, [['Pure'], ['TRUE'], ['FALSE'], ['abc'], ['xyz']]));
    const kept = (op: '<' | '>' | '<=' | '<>') => [1, 2, 3, 4].filter((r) => s.passes(r, 0, { kind: 'compare', op, value: 'TRUE' } as never));
    expect([kept('<'), kept('<='), kept('>'), kept('<>')]).toEqual([[2], [1, 2], [], [2, 3, 4]]);
  });
});

describe('Text longer than its cell', () => {
  const LONG = 'Yield of the second run'; // 23 letters: 138 px, 144 with the space at its sides
  const wide = () => LONG.length * 6 + 6, colW = () => DEFAULT_COL_W;
  it('runs to the left when set to the right, and both ways when centered, over empty cells only', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => {
      for (const [r, align] of (['left', 'center', 'right'] as const).entries()) s.setCell(r, 3, { input: LONG, style: { align } });
      s.setCell(3, 3, { input: LONG, style: { align: 'right' } }); s.setInput(3, 1, 'x');
      s.setCell(4, 3, { input: LONG, style: { align: 'center' } }); s.setInput(4, 2, 'x');
      s.setCell(5, 3, { input: '12345678901234567890', style: { align: 'right' } });
      s.setCell(6, 0, { input: LONG, style: { align: 'right' } });
    });
    const at = (r: number, c = 3) => { const { c1, c2 } = textSpan(s, r, c, colW, wide); return [c1, c2]; };
    expect([at(0), at(1), at(2), at(3), at(4), at(6, 0)]).toEqual([[3, 5], [2, 4], [1, 3], [2, 3], [3, 4], [0, 0]]);
    expect([runsAs(s, 5, 3), textSpan(s, 2, 3, colW, wide, 1)]).toEqual([null, { c1: 2, c2: 3 }]);
  });
  it('is drawn over them in the grid', () => {
    const clips: { x: number; w: number }[] = [];
    let last = { x: 0, w: 0 };
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: 6 * String(t).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'rect' ? (x: number, _y: number, w: number) => { last = { x, w }; } : k === 'fillText' ? (t: string) => { if (t === LONG) clips.push(last); } : () => ({ addColorStop() {} })), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    const { wb, priv } = rig(), s = wb.sheet;
    const width = (align: 'left' | 'center' | 'right') => {
      wb.edit('t', () => s.setCell(1, 3, { input: LONG, style: { align } }));
      clips.length = 0;
      priv.view.draw();
      settleFrames();
      return clips.map((c) => Math.round((c.w + 1) / DEFAULT_COL_W));
    };
    expect([width('left')[0], width('center')[0], width('right')[0]]).toEqual([3, 3, 3]);
    wb.edit('t', () => s.setInput(1, 2, 'x'));
    expect(width('right')[0]).toBe(1);
  });
  it('is printed over them', () => {
    const { mode, wb } = rig(), s = wb.sheet;
    wb.edit('t', () => { s.setCell(0, 2, { input: LONG, style: { align: 'right' } }); s.setCell(1, 2, { input: LONG, style: { align: 'center' } }); s.setInput(2, 5, 'z'); });
    const box = document.createElement('div');
    box.innerHTML = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[0];
    const runs = [...box.querySelectorAll<HTMLElement>('.sp-run')];
    expect(runs.map((d) => [d.style.marginLeft, d.style.width, d.textContent])).toEqual([
      [`-${2 * DEFAULT_COL_W}px`, `${3 * DEFAULT_COL_W - 4}px`, LONG], [`-${DEFAULT_COL_W}px`, `${3 * DEFAULT_COL_W - 4}px`, LONG]]);
  });
});

describe('Blocks selected with Ctrl', () => {
  const made = (more: Range[], on: Range) => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('t', () => { for (let i = 0; i < 8; i++) for (let c = 0; c < 6; c++) s.setInput(i, c, `${c ? String.fromCharCode(65 + c) : ''}${i + 1}`); });
    r.priv.view.select(on, { r: on.r1, c: on.c1 }, undefined, false, more);
    return { ...r, s };
  };
  // (a test each: most of their time is the building of the spreadsheet's screen)
  it('are all deleted in one step', () => {
    const a = made([row(1), R(3, 0, 4, MAX_COLS - 1)], row(6));
    a.priv.deleteCells();
    expect(column(a.s, 0, 5)).toEqual(['1', '3', '6', '8', '']);
    a.wb.undo();
    expect(column(a.s, 0, 8)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });
  it('have rows inserted before each', () => {
    const b = made([row(1)], R(3, 0, 4, MAX_COLS - 1));
    b.priv.insertCells();
    expect(column(b.s, 0, 11)).toEqual(['1', '', '2', '3', '', '', '4', '5', '6', '7', '8']);
  });
  it('are all deleted, whole columns too', () => {
    const c = made([col(1)], col(3));
    c.priv.deleteCells();
    expect([0, 1, 2, 3].map((x) => c.s.shownText(0, x))).toEqual(['1', 'C1', 'E1', 'F1']);
  });
  it('are each merged by themselves', () => {
    const { s, wb, priv, flashes } = made([R(0, 0, 0, 1), R(7, 5)], R(2, 0, 3, 0));
    priv.mergeCells();
    expect(s.merges).toEqual([R(2, 0, 3, 0), R(0, 0, 0, 1)]);
    expect([s.shownText(0, 0), s.shownText(0, 1), s.shownText(3, 0), flashes.length]).toEqual(['1', '', '', 1]);
    wb.undo();
    expect([s.merges, s.shownText(3, 0)]).toEqual([[], '4']);
    // (one laid over another would lose its cells and not be merged)
    priv.view.select(R(1, 1, 2, 2), undefined, undefined, false, [R(0, 0, 1, 1)]);
    priv.mergeCells();
    expect([s.merges, s.shownText(2, 2), flashes.length]).toEqual([[], 'C3', 2]);
    wb.edit('t', () => { s.merge(R(0, 0, 0, 1)); s.merge(R(2, 0, 3, 0)); });
    priv.view.select(R(2, 0, 3, 0), undefined, undefined, false, [R(0, 0, 0, 1)]);
    priv.mergeCells();
    expect(s.merges).toEqual([]);
  });
  it('are grouped, printed and cleared of their notes together', () => {
    const { s, wb, priv } = made([row(1)], row(4));
    priv.outline.group();
    expect([...s.rowLevels].sort()).toEqual([[1, 1], [4, 1]]);
    priv.outline.ungroup();
    expect(s.rowLevels.size).toBe(0);
    // (two cells of one row: a level, not two)
    priv.view.select(R(2, 3), undefined, undefined, false, [R(2, 1)]);
    priv.outline.pickAxis = (_R: Range, _what: string, run: (a: 'row') => void) => run('row');
    priv.outline.group();
    expect([...s.rowLevels]).toEqual([[2, 1]]);
    priv.outline.ungroup();
    priv.view.select(R(4, 0, 5, 1), undefined, undefined, false, [R(0, 0, 1, 1)]);
    priv.page.setPrintArea(false);
    expect(s.pageSetup?.printArea).toEqual([R(0, 0, 1, 1), R(4, 0, 5, 1)]);
    wb.edit('t', () => { s.setNote(0, 0, { kind: 'note', text: 'a' } as never); s.setNote(4, 0, { kind: 'note', text: 'b' } as never); });
    priv.notes.remove();
    expect(s.notes.size).toBe(0);
  });
  it('lose the cell, row or column clicked with Ctrl when it is selected already', () => {
    const { priv } = made([R(0, 0)], R(2, 1, 4, 3)), view = priv.view;
    const all = () => view.areas().map((a: Range) => [a.r1, a.c1, a.r2, a.c2]).sort();
    expect(view.takeOut({ where: 'cell', r: 3, c: 2 })).toBe(true);
    expect(all()).toEqual([[0, 0, 0, 0], [2, 1, 2, 3], [3, 1, 3, 1], [3, 3, 3, 3], [4, 1, 4, 3]]);
    expect(view.areas().some((a: Range) => view.sel.active.r >= a.r1 && view.sel.active.r <= a.r2 && view.sel.active.c >= a.c1 && view.sel.active.c <= a.c2)).toBe(true);
    // one not selected is added, and the only one selected stays
    expect(view.takeOut({ where: 'cell', r: 7, c: 7 })).toBe(false);
    view.select(R(5, 5), undefined, undefined, false);
    expect(view.takeOut({ where: 'cell', r: 5, c: 5 })).toBe(false);
    view.select(R(0, 1, MAX_ROWS - 1, 3), undefined, undefined, false);
    expect(view.takeOut({ where: 'col', r: 0, c: 2 })).toBe(true);
    expect(all()).toEqual([[0, 1, MAX_ROWS - 1, 1], [0, 3, MAX_ROWS - 1, 3]]);
  });
});

describe('A sheet\'s own name used from another sheet', () => {
  const book = () => {
    const wb = new Workbook(['Data', 'My runs', 'Out']), [data, runs, out] = wb.sheets;
    wb.edit('t', () => {
      data.setInput(0, 0, '7'); runs.setInput(0, 0, '30');
      wb.setNames([{ name: 'Mass', formula: '=Data!$A$1', sheet: data }, { name: 'Mass', formula: "='My runs'!$A$1", sheet: runs }, { name: 'Mass', formula: '=1000' }]);
      out.setInput(0, 0, "=Data!Mass+'My runs'!Mass"); out.setInput(1, 0, '=Mass'); out.setInput(2, 0, '=Out!Mass');
    });
    return { wb, data, runs, out };
  };
  it('is that sheet\'s, and follows its cells', () => {
    const { wb, data, out } = book();
    expect([out.value(0, 0), out.value(1, 0), out.value(2, 0)]).toEqual([37, 1000, 1000]); // (Out has no Mass of its own: the workbook's, as Excel reads it, #2255)
    wb.edit('t', () => data.setInput(0, 0, '8'));
    expect(out.value(0, 0)).toBe(38);
  });
  it('uses the names and cells of its own sheet, and follows them', async () => {
    const wb = new Workbook(['Data', 'Out']), [data, out] = wb.sheets;
    wb.edit('t', () => {
      data.setInput(0, 0, '10'); data.setInput(0, 1, '2'); data.setInput(0, 2, '4'); out.setInput(5, 0, '1000');
      // (All: the workbook's, so it uses the Rate of the sheet that asks)
      wb.setNames([{ name: 'Rate', formula: '=Data!$B$1', sheet: data }, { name: 'Rate', formula: '=Out!$A$6', sheet: out }, { name: 'Mass', formula: '=Data!$A$1*Rate*All', sheet: data },
        { name: 'All', formula: '=Rate' }, { name: 'Here', formula: '=$A$1', sheet: data }]);
      ['=Data!Mass', '=All+Data!Mass+All', '=Data!Here', '=SUMIF(Data!$A$1:$C$1,">0",Data!Here)'].forEach((f, r) => out.setInput(r, 1, f));
    });
    const all = () => [0, 1, 2, 3].map((r) => out.value(r, 1));
    expect(all()).toEqual([40, 2040, 10, 16]);
    wb.edit('t', () => data.setInput(0, 1, '3'));
    expect(all()).toEqual([90, 2090, 10, 17]);
    // (the other sheet's Rate changes only what asks for it there)
    wb.edit('t', () => out.setInput(5, 0, '1'));
    expect(all()).toEqual([90, 92, 10, 17]);
    wb.edit('t', () => data.setInput(0, 0, '1'));
    expect(all()).toEqual([9, 11, 1, 8]);
  });
  it('follows its sheet\'s new name, and is #REF! once the sheet is deleted', () => {
    const { wb, data, runs, out } = book();
    wb.edit('Rename', () => data.rename('Raw data'));
    expect([out.cell(0, 0)?.input, out.value(0, 0)]).toEqual(["='Raw data'!Mass+'My runs'!Mass", 37]);
    wb.edit('Delete', () => wb.removeSheet(runs));
    expect(out.cell(0, 0)?.input).toBe("='Raw data'!Mass+#REF!");
  });
  it('is found by a query that reads only the sheets it needs', () => {
    const { wb } = book();
    expect(sheetsRead(wb, 'sheet:Out')).toBeNull(); // (null: every sheet is read)
  });
  it('is renamed only where it is the name meant', () => {
    const on = (sheet: string | undefined) => sheet === 'Data';
    expect(renameInFormula("=Data!Mass+'My runs'!Mass+Mass", 'mass', 'Weight', false, on)).toBe("=Data!Weight+'My runs'!Mass+Mass");
    expect(renameInFormula('=Data!Mass+Mass', 'Mass', 'Weight')).toBe('=Data!Mass+Weight');
  });
  it('is kept in an Excel file', async () => {
    const { wb } = book(), back = (await readXlsx(await writeXlsx(wb, { structure: async () => null } as never))).book;
    expect([back.sheets[2].cell(0, 0)?.input, back.sheets[2].value(0, 0)]).toEqual(["=Data!Mass+'My runs'!Mass", 37]);
  });
});

describe('RANK of many numbers', () => {
  it('takes little time, and counts numbers equal to 15 digits as ties', () => {
    const wb = new Workbook(), s = wb.sheet, n = 5000;
    wb.edit('t', () => { for (let r = 0; r < n; r++) s.setInput(r, 0, String((r * 7919) % n)); });
    const t = performance.now();
    wb.edit('t', () => { for (let r = 0; r < 200; r++) s.setInput(r, 1, `=RANK(A${r + 1},$A$1:$A$${n})`); });
    // (about 1,400 ms when every number is rounded to compare it)
    expect(performance.now() - t).toBeLessThan(700);
    expect([s.value(0, 1), s.value(1, 1)]).toEqual([n, n - 7919 % n]);
    wb.edit('t', () => { s.setInput(0, 3, '=0.1+0.2'); s.setInput(1, 3, '0.3'); s.setInput(2, 3, '0.4'); s.setInput(0, 4, '=RANK(D1,D1:D3)'); s.setInput(1, 4, '=RANK.AVG(D2,D1:D3)'); });
    expect([s.value(0, 4), s.value(1, 4)]).toEqual([2, 2.5]);
  });
});

describe('Excel\'s values for formulas that turn an error into a number', () => {
  const opened = () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => fill(s, [['5', '=CUBEVALUE("x",A1)', '=IFERROR(B1,0)', '=C1*2', '=COUNT(A1:B1)', '=A1+1']]));
    wb.recalc();
    const file: [number, FileValue][] = [[1, { v: 40 }], [2, { v: 40 }], [3, { v: 80 }], [4, { v: 2 }], [5, { v: 6 }]];
    keepFileValues(wb, new Map([[s, new Map(file.map(([c, v]) => [keyOf(0, c), v]))]]));
    return { wb, s, saved: () => { const f = fileValues(wb); return [1, 2, 3, 4, 5].map((c) => f(s, keyOf(0, c))); } };
  };
  it('are saved while the cells they read are as they were', () => {
    const { wb, s, saved } = opened();
    expect([s.value(0, 2), s.value(0, 3), s.value(0, 4)]).toEqual([0, 0, 1]);
    expect(saved()).toEqual([40, 40, 80, 2, undefined]);
    wb.edit('t', () => s.setInput(0, 0, '6'));
    expect(saved()).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
  it('are kept down long columns and chains', () => {
    const wb = new Workbook(), s = wb.sheet, n = 6000, file = new Map<number, FileValue>();
    wb.build(() => { for (let r = 0; r < n; r++) {
      s.setInput(r, 1, `=CUBEVALUE("x",A${r + 1})`); s.setInput(r, 2, `=IFERROR(B${r + 1},0)`); if (r < 200) s.setInput(r, 3, r ? `=D${r}+1` : '=C1');
      file.set(keyOf(r, 1), { v: 40 }); file.set(keyOf(r, 2), { v: 40 }); if (r < 200) file.set(keyOf(r, 3), { v: 40 + r });
    } });
    wb.recalc();
    keepFileValues(wb, new Map([[s, file]]));
    const saved = fileValues(wb);
    expect([saved(s, keyOf(n - 1, 2)), saved(s, keyOf(199, 3))]).toEqual([40, 239]);
  });
  it('but not for a formula that is only worked out another way here', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => fill(s, [['5', '=A1*2']]));
    wb.recalc();
    keepFileValues(wb, new Map([[s, new Map([[keyOf(0, 1), { v: 11 }]])]]));
    expect(fileValues(wb)(s, keyOf(0, 1))).toBeUndefined();
  });
});

describe('Folded groups and rows a filter hid', () => {
  const folded = () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['N'], ['1'], ['2'], ['3'], ['4']]); group(s, 'row', 1, 2); setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true); });
    return { wb, s };
  };
  it('a row made taller shows, and its group is open', () => {
    const { wb, s } = folded();
    expect([s.hiddenRows.has(1), s.rowFolded.size]).toEqual([true, 1]);
    wb.edit('Row Height', () => sizeLines(s, 'row', [[1, 2]], 30));
    expect([s.hiddenRows.size, s.rowFolded.size]).toEqual([0, 0]);
  });
  it('a custom view without a filter hides its rows by itself', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['N'], ['1'], ['2']]); s.setRowHidden(1, true); });
    const view = captureView(wb, 'v', { printSettings: false, hiddenAndFilters: true });
    wb.edit('t', () => { s.setRowHidden(1, false); s.setFilter({ range: R(0, 0, 2, 0), conditions: { 0: { kind: 'values', allowed: ['2'] } } }); });
    expect(s.hiddenRows.get(1)).toBe('filter');
    wb.edit('View', () => applyView(wb, view));
    expect(s.hiddenRows.get(1)).toBe(true);
  });
});

describe('Blocks typed in a window', () => {
  it('have $ only before a column or a row', () => {
    expect(['1$2:3', 'A$B:C', 'A$:B', 'A1$'].map(typedRange)).toEqual([null, null, null, null]);
    expect(['$1:$3', '$A:$B', '$A$1:B$2'].map((t) => typedRange(t)?.r2)).toEqual([2, MAX_ROWS - 1, 1]);
  });
});

describe('Knowledge Base numbers', () => {
  it('a number after a unit and a power of ten isn\'t negative', () => {
    expect(cellNumbers('1.0 ×10⁻³ M–2.0 ×10⁻³')).toEqual([0.001, 0.002]);
    // (raised digits in a label are no number: these are minus signs)
    expect(['¹¹⁹Sn –20', 'Zn²⁺/Zn –0.76', '⁷Li –1.2', 'after 10³ cycles –5'].map((t) => cellNumbers(t).at(-1))).toEqual([-20, -0.76, -1.2, -5]);
    expect(cellNumbers('2 ×10³ M–5').at(-1)).toBe(5);
  });
});
