// @vitest-environment jsdom
//
// Excel files, charts and the grid: rules whose references go round the sheet's edge, a cell followed through Undo, NO as a compound,
// Fit Width on a very long column, labels that read alike, axes of fitted lines, a cut after a sort, damaged .xls files, and small things
// of pasting, comments and the outline. Every file is built here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { setReviewAuthor } from '../src/document/revisions';
import { writeCfb } from '../src/io/cfb';
import { readXls } from '../src/io/xls';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { chartItems } from '../src/render/chart-draw';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { newCondFormat } from '../src/sheet/conditional';
import { lineCell } from '../src/sheet/drawing-text';
import { transposeFormula } from '../src/sheet/formula';
import { group, outlineGroups, setCollapsed } from '../src/sheet/outline';
import { breakLines } from '../src/sheet/page-setup';
import type { Query, QTable } from '../src/sheet/query';
import { writeResult } from '../src/sheet/query-sheet';
import { MAX_COLS } from '../src/sheet/refs';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { graySvgUrl } from '../src/ui/print-pictures';
import type { Tab } from '../src/workspace';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); setReviewAuthor(''); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const fill = (s: Sheet, rows: (string | number)[][], r0 = 0, c0 = 0) => s.wb.edit('Fill', () => rows.forEach((row, r) => row.forEach((x, c) => { if (x !== '') s.setInput(r0 + r, c0 + c, String(x)); })));
const base = (more: Partial<Chart>): Chart => ({ id: 1, kind: 'column', series: [{ y: 'A1:A2' }], x: {}, y: {}, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, ...more });
const one = (more: Partial<SeriesData>): SeriesData => ({ name: 's', cats: [], xs: [], ys: [], color: '#4472c4', index: 0, ...more }) as SeriesData;
const texts = (c: Chart, d: SeriesData[]) => chartItems(c, d).flatMap((i) => (i.kind === 'text' ? [{ t: i.text, x: i.x, y: i.y, size: i.size }] : []));

describe('a rule whose reference goes round the sheet’s edge', () => {
  it('follows its cell when that is cut', () => {
    const wb = new Workbook(), s = wb.sheet;
    fill(s, [['', ''], [5, '']]);
    // (=XFD2 for A1: B1 reads A2)
    wb.edit('Rule', () => s.setCondFormats([newCondFormat([R(0, 0, 0, 1)], { kind: 'formula', formula: '=XFD2>0' } as never)]));
    wb.edit('Move', () => s.moveTo(R(1, 0), s, { row: 1, col: 3 }));
    const reads = s.condFormats.flatMap((f) => f.ranges.filter((x) => x.c1 <= 1 && x.c2 >= 1).map((x) => [x.c1, (f.rule as unknown as { formula: string }).formula]));
    // (B1's own part, which reads D2 now)
    expect(reads).toEqual([[1, '=D2>0']]);
  });
  it('is turned to the near cell when pasted transposed', () => {
    // (the cell to the left becomes the cell above)
    expect(transposeFormula('=XFD1>0', { row: 0, col: 0 }, { row: 2, col: 2 }, true)).toBe('=C2>0');
    expect(transposeFormula('=A1>0', { row: 0, col: 0 }, { row: 2, col: 2 }, true)).toBe('=C3>0');
    // (one far to the right that goes round no edge stays the one it is: MGE is 8,974 columns after A)
    expect(transposeFormula('=MGE1>0', { row: 0, col: 0 }, { row: 2, col: 2 }, true)).toBe('=C8977>0');
    expect(MAX_COLS).toBe(16384);
  });
});

describe('a cell followed while rows go in and out', () => {
  it('is known by the last place it had, also after Undo', () => {
    const wb = new Workbook(), s = wb.sheet;
    fill(s, [['a'], ['b'], ['c']]);
    wb.edit('In', () => s.insertRows(0));
    wb.edit('In', () => s.insertRows(0));
    const p = s.follow(4, 1);
    wb.undo();
    expect(p.at).toEqual({ row: 3, col: 1 });
    expect(p.last).toEqual({ row: 4, col: 1 });
    wb.undo();
    expect(p.at).toEqual({ row: 2, col: 1 });
    expect(p.last).toEqual({ row: 3, col: 1 });
  });
});

describe('NO over more SMILES', () => {
  it('is the first compound, hydroxylamine, where property columns go in', () => {
    const o = rig(), s = o.wb.sheet;
    fill(s, [['NO'], ['CCO'], ['CCCC']]);
    o.priv.insertPropertyColumns(s, 0, [{ id: 'MW', name: 'MW', formula: 'MW' }], R(0, 0, 2, 0));
    expect(s.cell(0, 1)?.input ?? '').not.toBe('MW');
    expect(s.defAt(0, 1)).toBeTruthy();
  });
});

describe('Fit Width on a very long column', () => {
  it('measures a formula and a number that read the same each by themselves', () => {
    const width = (more: number) => {
      const o = rig(), s = o.wb.sheet, view = o.priv.view;
      vi.spyOn(view, 'piecesWidth').mockReturnValue(60);
      vi.spyOn(view, 'textWidth').mockImplementation((t) => (String(t).length > 3 ? 90 : 10));
      o.wb.edit('Fill', () => {
        s.setInput(0, 0, 'C24H48O24');
        s.setInput(1, 0, '24');
        s.patchStyle(R(1, 0), { numFmt: '"C24H48O"0' });
        for (let r = 0; r < more; r++) s.setInput(r + 2, 0, '1');
      });
      view.autoFit('col', 0);
      return s.colWidths.get(0);
    };
    // (both drawn as they are: the number's plain digits are the wider ones, 90 and not 60)
    expect(width(100)).toBeGreaterThan(90);
    expect(width(20_100)).toBe(width(100));
  });
});

describe('two groups of a box chart that read the same on one line', () => {
  const water = [{ text: 'H', pos: 'base' as const }, { text: '2', pos: 'sub' as const }, { text: 'O', pos: 'base' as const }];
  it('are each drawn as their own cells show them', () => {
    for (const [cats, level] of [[['H2O', 'A H2O'], ['Run A', 'Run']], [['A H2O', 'H2O'], ['Run', 'Run A']]]) {
      const d = [one({ cats, xs: [1, 2], ys: [5, 9], levels: [level], looks: new Map([['H2O', water]]) })];
      const all = texts(base({ kind: 'box', series: [{ x: 'B1:B2', y: 'C1:C2' }], boxes: {} }), d);
      expect(all.filter((x, i) => x.t === '2' && x.size < (all[i - 1]?.size ?? 0))).toHaveLength(1);
      expect(all.map((x) => x.t).join('').split('Run A H2O')).toHaveLength(3);
    }
  });
});

describe('page breaks of very many print areas', () => {
  it('are found without comparing each with every other', () => {
    const whole = { rows: Array.from({ length: 6000 }, (_, i) => [i * 50, i * 50 + 49]), cols: Array.from({ length: 40 }, (_, i) => [i * 10, i * 10 + 9]) };
    const blocks = (n: number) => [whole, ...Array.from({ length: n }, (_, i) => ({ rows: [[i, i]], cols: [[500, 500]] }))] as never;
    const time = (n: number) => { const b = blocks(n), t = performance.now(); breakLines({ blocks: b }); return performance.now() - t; };
    time(200);
    expect(time(12_000)).toBeLessThan(3000);
    const { innerRows } = breakLines({ blocks: blocks(3) });
    expect([innerRows.has(50), innerRows.has(1), innerRows.has(2), innerRows.has(3)]).toEqual([true, true, true, false]);
  });
});

describe('the axis of a fitted line', () => {
  const nums = (c: Chart, d: SeriesData[]) => { const all = texts(c, d), under = Math.max(...all.map((x) => x.y)); return all.filter((x) => x.y < under).map((x) => Number(x.t.replace('−', '-').replace(/,/g, ''))).filter(Number.isFinite); };
  const c = (fit: object, more: Partial<Chart>) => base({ kind: 'scatter', series: [{ x: 'A1:A3', y: 'B1:B3', fit: fit as never }], ...more });
  it('leaves out the part of it that a log x axis has no place for', () => {
    // no source needed: y = x² + 6x + 1 is 8, 17 and 28 at 1, 2 and 3, and −8 at x = −3, which is not on the axis
    const d = [one({ xs: [1, 2, 3], cats: ['1', '2', '3'], ys: [8, 17, 28] })];
    expect(Math.min(...nums(c({ kind: 'poly2', backward: 10 }, { x: { log: true } }), d))).toBe(0);
  });
  it('reaches the line where it starts, left of its points where another series does', () => {
    // no source needed: y = 20 − x, which is 19 at x = 1, the left end of the axis; the points on the axis are at 10 and 0
    const d = [one({ xs: [0, 10, 20], cats: ['0', '10', '20'], ys: [20, 10, 0] }), one({ xs: [1, 2], cats: ['1', '2'], ys: [3, 4] })];
    const chart = c({ kind: 'linear' }, { x: { log: true } });
    chart.series.push({ ...chart.series[0], fit: undefined });
    expect(Math.max(...nums(chart, d))).toBe(20);
  });
  it('reaches a small value of it on a log axis', () => {
    // no source needed: a line through (0, 1) and (1, 1E10)
    const d = [one({ xs: [1, 2], cats: ['1', '2'], ys: [1e10, 2e10] })];
    const all = texts(c({ kind: 'linear', intercept: 1, backward: 1 }, { y: { log: true } }), d).filter((x) => x.x < 90);
    expect(all.length).toBeGreaterThan(3);
  });
});

describe('sorting', () => {
  it('leaves a pending Cut of a cell that stays where it is', async () => {
    let board = { own: '', text: '' };
    const o = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { board = { own, text }; }, readCells: async () => board });
    const s = o.wb.sheet;
    fill(s, [[1, 'x'], [3, 'z'], [2, 'y']]);
    o.mode.view.select(R(0, 1), { r: 0, c: 1 });
    await o.mode.copy(true);
    o.wb.edit('Sort', () => s.sort(R(0, 0, 2, 1), [{ col: 0 }]));
    o.mode.view.select(R(0, 3), { r: 0, c: 3 });
    await o.mode.paste(null);
    expect([s.cell(0, 1)?.input, s.cell(0, 3)?.input]).toEqual([undefined, 'x']);
  });
  it('leaves one between two rows that change places, and ends one that moves', async () => {
    for (const [row, left] of [[1, undefined], [0, 'c']] as const) {
      let board = { own: '', text: '' };
      const o = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { board = { own, text }; }, readCells: async () => board });
      const s = o.wb.sheet;
      fill(s, [[3, 'a'], [2, 'b'], [1, 'c']]);
      o.mode.view.select(R(row, 1), { r: row, c: 1 });
      await o.mode.copy(true);
      o.wb.edit('Sort', () => s.sort(R(0, 0, 2, 1), [{ col: 0 }]));
      o.mode.view.select(R(0, 3), { r: 0, c: 3 });
      await o.mode.paste(null);
      expect(s.cell(row, 1)?.input).toBe(left);
    }
  });
  it('very often keeps nothing of the sorts before the last but one', () => {
    const wb = new Workbook(), s = wb.sheet;
    fill(s, [[1], [2]]);
    for (let i = 0; i < 50; i++) wb.edit('Sort', () => s.sort(R(0, 0, 1, 0), [{ col: 0, descending: i % 2 === 0 }]));
    expect(JSON.stringify(s.lastSort).length).toBeLessThan(200);
  });
});

describe('a cut pasted into another workbook', () => {
  it('leaves cells that changed while the labels were asked about, also where typing ended the cut', async () => {
    let board = { own: '', text: '' }, during = (): void => {}, asked = (): void => {};
    const o = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { board = { own, text }; }, readCells: async () => { during(); return board; } });
    const s = o.wb.sheet;
    o.wb.edit('Fill', () => { s.setStructure(0, 0, { atoms: [{ id: 1, x: 0, y: 0, z: 6 }], bonds: [], captions: [], arrows: [], shapes: [] } as never); s.setInput(0, 1, 'before'); });
    vi.spyOn(o.priv, 'blockLabelsFree').mockImplementation(async () => { asked(); return true; });
    o.mode.view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    await o.mode.copy(true);
    const other = new Workbook(['Other']);
    o.mode.show({ book: other } as unknown as Tab);
    during = () => o.mode.view.editCell();
    asked = () => o.wb.edit('Change', () => s.setInput(0, 1, 'after'));
    await o.mode.paste(null);
    expect([s.cell(0, 1)?.input, !!s.cell(0, 0)?.structure]).toEqual(['after', true]);
    expect(other.sheet.cell(0, 1)?.input).toBe('before');
  });
});

describe('formulas', () => {
  const calc = (f: string) => { const wb = new Workbook(); fill(wb.sheet, [[f]]); return wb.sheet.value(0, 0); };
  it('FORECAST keeps a value far smaller than the known ones', () => {
    // (no source needed: the line y = x)
    expect(calc('=FORECAST(1,{1E20,0},{1E20,0})')).toBe(1);
    // (a value that no known point is near, and one whose nearest point is off the line: 2.5 = 5/2 from the exact sums, below)
    expect(calc('=FORECAST(1,{1E20,3E20},{1E20,3E20})')).toBe(1);
    expect(calc('=FORECAST(1,{1E20,3,0},{1E20,0,0})')).toBeCloseTo(2.5, 12);
    expect(calc('=FORECAST(30,{6,7,9,15,21},{20,28,31,38,40})')).toBeCloseTo(10.607253, 6); // Microsoft Support, FORECAST function, its example
  });
  it('@ gives a value, which SUM adds as one typed in it', () => {
    // no source needed: SUM("5") is 5
    expect([calc('=SUM(@IF(SEQUENCE(1),"5","0"))'), calc('=SUM(@IF(SEQUENCE(2),"5","0"))')]).toEqual([5, 5]);
  });
});

describe('a text box with a space before a measurement', () => {
  it('is the measurement', () => {
    const run = (text: string, pos?: 'sup') => ({ text, ...(pos ? { pos } : {}) });
    expect(lineCell([run(' 1.05 g/cm'), run('3', 'sup')] as never)?.input).toBe('1.05 g/cm3');
  });
  it('keeps what is raised', () => {
    for (const [a, b] of [[' ', ''], ['', ' '], [' ', ' ']]) {
      const { input, runs } = lineCell([{ text: `${a}10` }, { text: '5', sup: true }, { text: ` mg${b}` }] as never)!;
      expect([input, runs]).toEqual(["'105 mg", [{ text: '10' }, { text: '5', pos: 'sup' }, { text: ' mg' }]]);
    }
  });
});

describe('Ctrl+Enter from a time left as it was', () => {
  it('keeps its parts of a second in a percent cell', () => {
    const o = rig(['S']), s = o.wb.sheet, view = o.priv.view;
    o.wb.edit('Fill', () => { s.setInput(0, 0, '0.500001'); s.patchStyle(R(0, 0), { numFmt: 'hh:mm:ss' }); s.patchStyle(R(0, 1), { numFmt: '0.0000%' }); });
    view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    view.editCell();
    view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(s.value(0, 1)).toBe(0.500001);
    o.wb.edit('Fill', () => s.setInput(0, 0, '0.000000001'));
    view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    view.editCell();
    view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(s.value(0, 1)).toBe(1e-9);
  });
});

describe('a comment’s reply that waits for a name', () => {
  it('goes to its comment, moved by a sort meanwhile', async () => {
    let answer = (_: boolean): void => {};
    const o = rig(['Sheet1'], { askName: () => new Promise<boolean>((done) => { answer = done; }) }), s = o.wb.sheet;
    const note = (text: string) => ({ kind: 'comment', author: 'Researcher', date: '2026-01-01T00:00:00Z', text }) as never;
    fill(s, [['b', 2], ['a', 1]]);
    o.wb.edit('Notes', () => { s.setNote(0, 0, note('on b')); s.setNote(1, 0, note('on a')); });
    const sent = o.priv.notes.actions(s, 0, 0).reply('Yes');
    o.wb.edit('Sort', () => s.sort(R(0, 0, 1, 1), [{ col: 1 }]));
    setReviewAuthor('Researcher');
    answer(true);
    await sent;
    expect([s.noteAt(0, 0), s.noteAt(1, 0)].map((n) => [n?.text, n?.replies?.map((x) => x.text) ?? []])).toEqual([['on a', []], ['on b', ['Yes']]]);
  });
});

describe('grayscale printing', () => {
  it('finds a picture after a text with a bracket in it', async () => {
    const svg = (label: string) => `<svg xmlns="http://www.w3.org/2000/svg"><style>rect { --caption: "${label}"; background: url("data:image/png;base64,AAAA") }</style><rect/></svg>`;
    const gray = async (label: string) => decodeURIComponent(await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(svg(label))}`, async (u) => `${u}GRAY`));
    expect((await gray('x')).split('GRAY')).toHaveLength(2);
    expect((await gray('image(')).split('GRAY')).toHaveLength(2);
  });
});

describe('a refreshed query', () => {
  it('keeps the heading of a column added by hand as words in a column with a unit', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    const t = { cols: ['Run', 'Yield'], types: ['number', 'number'], rows: [[1, 90], [2, 80]] } as unknown as QTable;
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, q));
    q.loaded = t.cols;
    wb.edit('Added', () => { s.setTables(s.tables.map((x) => ({ ...x, range: R(0, 0, 2, 2) }))); s.setInput(0, 2, '5 g'); s.patchStyle(R(0, 2, 1_048_575, 2), { numFmt: '0.0" mg"' }); });
    wb.edit('Headings', () => s.deleteRows(0));
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, t, s.tables[0], q));
    expect(s.value(0, 2)).toBe('5 g');
  });
});

describe('a group beside a filter', () => {
  it('opened, shows a row changed since it was filtered', () => {
    const wb = new Workbook(), s = wb.sheet;
    fill(s, [['x'], [3], [4], [5]]);
    wb.edit('Filter', () => s.setFilter({ range: R(0, 0, 3, 0), conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } }));
    wb.edit('Type', () => s.setInput(2, 0, '1'));
    wb.edit('Group', () => group(s, 'row', 1, 3));
    const g = outlineGroups(s, 'row')[0];
    wb.edit('Hide', () => setCollapsed(s, 'row', g, true));
    expect(s.hiddenRows.size).toBe(3);
    wb.edit('Show', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], false));
    expect([...s.hiddenRows.keys()]).toEqual([]);
  });
});

describe('a folded group beside a filter of values from the chemistry engine', () => {
  it('shows the rows that pass when the file is opened and the group too', async () => {
    const wb = new Workbook(), s = wb.sheet;
    // (water: the molar mass from the IUPAC standard atomic weights 2021, H 1.008 and O 15.999; the workbook that is opened has no engine yet)
    wb.chem = { structure: () => null, smiles: () => ({ mw: 18.015 }) as never };
    fill(s, [['x'], ['=MW("O")'], ['=MW("O")'], [1]]);
    wb.edit('Filter', () => s.setFilter({ range: R(0, 0, 3, 0), conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } }));
    wb.edit('Filter', () => s.applyFilter());
    expect([s.value(1, 0), [...s.hiddenRows.keys()]]).toEqual([18.015, [3]]);
    wb.edit('Group', () => group(s, 'row', 1, 3));
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    const back = (await readXlsx(await writeXlsx(wb, {} as never))).book, t = back.sheet;
    back.edit('Show', () => setCollapsed(t, 'row', outlineGroups(t, 'row')[0], false));
    expect([...t.hiddenRows.keys()]).toEqual([3]);
  });
});

describe('text pasted into a merged block', () => {
  it('leaves the SMILES unseen under it as text', async () => {
    const asked: string[] = [];
    const o = rig(['Sheet1'], { readCells: async () => ({ text: 'note' }) as never, toStructure: async (t: string) => { asked.push(t); return { error: 'none' }; } }), s = o.wb.sheet;
    o.wb.edit('Fill', () => { s.setMerges([R(5, 1, 6, 1)]); s.setInput(6, 1, 'c1ccccc1'); });
    await o.priv.pastedSmiles(s, R(5, 1, 6, 1));
    expect(asked).toEqual([]);
  });
});

describe('a damaged .xls file', () => {
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16((v >>> 16) & 0xffff)];
  const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
  const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]), EOF = rec(0x000a, []);
  const NUMBER = (v: number) => rec(0x0203, [...u16(0), ...u16(0), ...u16(0), ...f64(v)]);
  const SHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...[...name].map((x) => x.charCodeAt(0))]);
  const FORMULA = (cached: number, rgce: number[]) => rec(0x0006, [...u16(0), ...u16(0), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);
  it('reads the right sheet where a list of sheets ends before its count', () => {
    // ([MS-XLS] 2.4.105, ExternSheet: a count, then entries of six bytes; the first list here says two and holds one)
    const list = (n: number, sheets: number[]) => rec(0x0017, [...u16(n), ...sheets.flatMap((x) => [...u16(0), ...u16(x), ...u16(x)])]);
    const globals = (at: number[]) => [...BOF(5), ...SHEET(at[0], 'Data'), ...SHEET(at[1], 'Other'), ...SHEET(at[2], 'Sum'), ...rec(0x01ae, [...u16(3), ...u16(0x0401)]), ...list(2, [1]), ...list(2, [0, 1]), ...EOF];
    const sheets = [[...BOF(0x10), ...NUMBER(10), ...EOF], [...BOF(0x10), ...NUMBER(20), ...EOF], [...BOF(0x10), ...FORMULA(10, [0x3a, ...u16(2), ...u16(0), ...u16(0)]), ...EOF]];
    let n = globals([0, 0, 0]).length;
    const at = sheets.map((x) => { const k = n; n += x.length; return k; });
    const { book } = readXls(writeCfb([['Workbook', Uint8Array.from([globals(at), ...sheets].flat())]]));
    expect(book.sheets[2].cell(0, 0)?.input).toBe('=Data!$A$1');
  });
});
