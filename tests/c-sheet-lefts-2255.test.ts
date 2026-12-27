// @vitest-environment jsdom
//
// Issues #2255, #2239 and #2373: printed cells with an indent, merged cells a page break splits, rules that read round the sheet's
// edge, and text from other programs pasted from a menu. One describe for each line of changes/c-sheet-lefts-2255.md, in its order.
// The numbers and words are made up. Every letter is 6 px wide here (the stubbed canvas) and a column 64 px.

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { movedCondFormats } from '../src/io/xlsx';
import type { Mover } from '../src/io/xlsx-relocate';
import { newCondFormat } from '../src/sheet/conditional';
import * as raised from '../src/sheet/raised-text';
import type { Range } from '../src/sheet/refs';
import { runsOf } from '../src/sheet/rich-text';
import type { Sheet } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const LONG = 'abcdefghijklmnopqrst';
/** The cells of each printed page. */
const pages = (put: (s: Sheet) => void, setup: object = {}): HTMLTableCellElement[][] => {
  const { mode, wb } = rig(), s = wb.sheet;
  wb.edit('t', () => { put(s); s.setPageSetup({ ...(s.pageSetup ?? {}), ...setup } as never); });
  return mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages.map((html) => { const box = document.createElement('div'); box.innerHTML = html; return [...box.querySelectorAll('td')]; });
};

describe('text with an indent, printed', () => {
  it('is moved in from its side, as in the grid', () => {
    const [cells] = pages((s) => {
      s.setCell(0, 0, { input: 'one', style: { indent: 2 } }); s.setCell(1, 0, { input: 'two', style: { indent: 1, align: 'right' } });
      s.setCell(2, 0, { input: 'mid', style: { indent: 2, align: 'center' } }); s.setCell(3, 0, { input: 'some words', style: { indent: 1, wrap: true } }); s.setCell(4, 0, { input: '5', style: { indent: 1 } });
    });
    const room = (text: string): string[] => { const { style } = cells.find((x) => x.textContent === text)!; return [style.paddingLeft, style.paddingRight]; };
    expect([room('one'), room('two'), room('mid'), room('some words'), room('5')]).toEqual([['21px', ''], ['', '12px'], ['', ''], ['12px', '12px'], ['', '12px']]);
  });
  it('begins, or ends, as far in where it runs on over the cells beside it, on the next page too', () => {
    const run = (style: object, breaks: number[] = []): HTMLElement[] => pages((s) => { s.setInput(5, 0, 'x'); s.setInput(5, 5, 'x'); s.setCell(0, 2, { input: LONG, style }); }, { colBreaks: breaks }).flat().flatMap((x) => [...x.querySelectorAll<HTMLElement>('.sp-run')]);
    const [left] = run({ indent: 2 }), [plain] = run({});
    // (what the indent takes comes off its box, which ends where it did: the text may run on over the four columns to the next filled cell either way)
    expect([plain, left].map((x) => parseFloat(x.style.width))).toEqual([4 * 64 - 4, 4 * 64 - 4 - 18]);
    const end = (d: HTMLElement): number => { const inner = d.firstElementChild as HTMLElement; return parseFloat(inner.style.marginLeft) + parseFloat(inner.style.width); };
    const [moved] = run({ indent: 2, align: 'right' }), [set] = run({ align: 'right' });
    expect(end(set) + parseFloat(set.style.marginLeft) - end(moved) - parseFloat(moved.style.marginLeft)).toBe(18);
    // (what is on the page after goes on where that one was cut)
    const next = (style: object): number => parseFloat((run(style, [3])[1].firstElementChild as HTMLElement).style.marginLeft);
    expect(next({ indent: 2 }) - next({})).toBe(18);
  });
});

describe('a merged block that a page break splits', () => {
  it('has its fill on both pages, its text on the first, and no border where it is cut', () => {
    const line = { style: 'thin' }, borders = { top: line, right: line, bottom: line, left: line };
    const [one, two] = pages((s) => { s.setCell(1, 0, { input: 'Notes', style: { fill: '#ffff00', borders } as never }); s.setMerges([R(1, 0, 4, 1)]); s.setInput(6, 0, 'x'); }, { rowBreaks: [3] });
    const block = (cells: HTMLTableCellElement[]): HTMLTableCellElement => cells.find((x) => x.colSpan === 2)!;
    const look = (x: HTMLTableCellElement): unknown[] => [x.textContent, x.rowSpan, /background:#ffff00/.test(x.getAttribute('style')!), [...x.getAttribute('style')!.matchAll(/border-(\w+):/g)].map((m) => m[1])];
    expect([look(block(one)), look(block(two))]).toEqual([['Notes', 2, true, ['top', 'right', 'left']], ['', 2, true, ['right', 'bottom', 'left']]]);
  });
});

describe('a rule for several blocks that reads past the sheet’s edge from the first', () => {
  it('moves with its cells, as a row goes in above them', () => {
    const m: Mover = { row: (r) => r + 1, col: (c) => c };
    // (A3 and B1: from the corner of both, A1, the cell to the left is round the edge)
    const cf = newCondFormat([R(0, 1), R(2, 0)], { kind: 'formula', formula: '=XFD1>5', look: { fill: '#ffff00' } });
    const got = movedCondFormats(cf, 'Data', m);
    expect(got.map((x) => [x.ranges, x.rule.kind === 'formula' && x.rule.formula])).toEqual([[[R(1, 1)], '=A2>5'], [[R(3, 0)], '=XFD4>5']]);
  });
});

describe('text from another program pasted into a document from a menu', () => {
  it('keeps the raised 5 of 10⁵', async () => {
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n'), at = main.indexOf('async function readDocPaste('), js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 3), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const read = async (text: string, html: string): Promise<{ text?: string; html?: string }> => {
      const deps = { ...raised, refusedCopyDrawing: () => null, nativeClipboard: false, readPasteEvent: async () => null, copiedCellsHtml: () => null, looksLikeCdxml: () => false, mayHoldOwnDrawing: () => false, readWebClipboard: async () => null, readMenuClipboard: async () => ({ text, html: async () => html, items: [] }) };
      return (new Function(...Object.keys(deps), `${js}\nreturn readDocPaste;`)(...Object.values(deps)) as (e: null) => Promise<{ text?: string; html?: string }>)(null);
    };
    const html = '<p>10<sup>5</sup> cells</p>';
    expect(await read('105 cells', html)).toEqual({ text: '105 cells', html });
    // (nothing raised: its text alone, as before)
    expect(await read('105 cells', '<p><b>105</b> cells</p>')).toEqual({ text: '105 cells' });
  });
});

/** A1 after text with this HTML is pasted: its value, and its runs with where each is. */
const pasted = async (text: string, html: string): Promise<unknown[]> => {
  const w = rig(['Sheet1'], { readCells: async () => ({ text, html, foreign: true }) } as never);
  await w.mode.paste(null);
  return [w.wb.sheet.value(0, 0), runsOf(w.wb.sheet.cell(0, 0))?.map((r) => `${r.text}${r.pos ? `:${r.pos}` : ''}`)];
};
describe('a formula pasted into a cell from another program', () => {
  it('keeps its subscripts, and a number with a raised part in its unit stays a number', async () => {
    expect(raised.mayBeRaised('H2O')).toBe(true);
    expect(await pasted('H2O', 'H<sub>2</sub>O')).toEqual(['H2O', ['H', '2:sub', 'O']]);
    expect((await pasted('1.05 g/cm3', '1.05 g/cm<sup>3</sup>'))[0]).toBe(1.05);
  });
});

describe('Paste Special with Add over a cell of text', () => {
  it('says how many cells it left as they were', async () => {
    const said: string[] = [], w = rig(['Sheet1'], { readCells: async () => ({ text: '1\n1\n1', foreign: true }), flash: (t: string) => { said.push(t); } } as never), s = w.wb.sheet;
    w.wb.edit('t', () => { s.setInput(0, 0, '5'); s.setInput(1, 0, 'n.d.'); });
    const add = (): Promise<void> => (w.mode as never as { pasteWith(o: object): Promise<void> }).pasteWith({ what: 'all', op: 'add' });
    await add();
    expect([s.value(0, 0), s.value(1, 0), s.value(2, 0), said.filter((t) => t.includes('left as')).join()]).toEqual([6, 'n.d.', 1, expect.stringMatching(/^1 cell was left as it was/)]);
    w.wb.edit('t', () => { s.setInput(1, 0, '7'); });
    said.length = 0;
    await add();
    expect([s.value(1, 0), said.filter((t) => t.includes('left as'))]).toEqual([8, []]);
  });
});
