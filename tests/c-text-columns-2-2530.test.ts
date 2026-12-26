// @vitest-environment jsdom
//
// Text to Columns under merged cells, and other windows of the Spreadsheet answered after something changed (coordinators #2530).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { textToColumnsMerge } from '../src/sheet/data-tools';
import type { Chart } from '../src/sheet/chart';
import type { SparklineGroup } from '../src/sheet/sparklines';

const asked = vi.hoisted(() => ({ answer: {} as Record<string, string>, during: [] as (() => void)[], titles: [] as string[], notes: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async (title: string) => { asked.titles.push(title); asked.during.shift()?.(); return asked.answer; }, askChoice: async (title: string, note: string) => { asked.titles.push(title); asked.notes.push(note); asked.during.shift()?.(); return 'ok'; } }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => {
  stubBrowser();
  Object.assign(asked, { answer: {}, during: [], titles: [], notes: [] });
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const setup = () => {
  const r = rig(), sheet = r.wb.sheets[0], said: string[] = [];
  /** One of the mode's parts, with what it says kept. */
  const part = (name: string) => { const p = priv(r.mode)[name]; p.host.flash = (m: string) => said.push(m); return p; };
  /** The workbook closed, with this one (or none) coming up. */
  const close = (next: unknown = null) => { priv(r.mode).host.isOpen = (x: unknown) => x !== r.wb; r.mode.show(next as never); };
  return { ...r, sheet, said, part, close };
};
const last = () => [...document.querySelectorAll('dialog')].at(-1)!;

describe('Text to Columns', () => {
  /** "a,b" of A1 split at its comma into the cell here and the filled one beside it, with this happening while the question is open. */
  const split = (meanwhile: (s: ReturnType<typeof setup>) => void, first: (s: ReturnType<typeof setup>) => void = () => {}, to = '$A$1') => {
    const s = setup();
    s.wb.edit('fill', () => { s.sheet.setInput(0, 0, 'a,b'); s.sheet.setInput(0, 1, 'old'); first(s); });
    const rows = s.sheet.cell(2, 0) ? 2 : 0;
    s.mode.view.select({ r1: 0, c1: 0, r2: rows, c2: 0 }, { r: 0, c: 0 });
    asked.during = [() => meanwhile(s)];
    s.part('data').textToColumns();
    const d = last();
    [...d.querySelectorAll('input')].find((x) => x.value === '$A$1')!.value = to;
    const comma = [...d.querySelectorAll('label')].find((x) => x.textContent?.trim() === 'Comma')!.querySelector('input')!;
    comma.checked = true;
    comma.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return s;
  };
  it('puts no piece under a merged cell, and says which', async () => {
    const merge = (s: ReturnType<typeof setup>): void => s.sheet.setMerges([{ r1: 0, c1: 0, r2: 0, c2: 1 }]);
    const s = split(() => {}, (x) => { x.sheet.setInput(0, 1, ''); merge(x); });
    expect(last().querySelector('.dv-problem')?.textContent).toMatch(/^A1:B1 is merged/);
    expect([s.sheet.cell(0, 0)?.input, s.sheet.cell(0, 1)?.input || '']).toEqual(['a,b', '']);
    // (merged while it asked)
    const later = split((x) => x.wb.edit('Merge', () => merge(x)));
    await vi.waitFor(() => expect(later.said).toEqual([expect.stringMatching(/^A1:B1 is merged/)]));
    expect(later.sheet.cell(0, 0)?.input).toBe('a,b');
    // (nor is one hidden under a merged cell split: only "a,b" and what shows)
    const hidden = split(() => {}, (x) => { x.sheet.setInput(1, 0, 'c,d'); x.sheet.setInput(2, 0, 'hidden'); x.sheet.setMerges([{ r1: 1, c1: 0, r2: 2, c2: 0 }]); });
    await vi.waitFor(() => expect(hidden.sheet.cell(1, 1)?.input).toBe('d'));
    // (a merged cell elsewhere, or one whose top-left cell takes the piece, is in no one's way)
    const down = split(() => {}, (x) => x.sheet.setMerges([{ r1: 0, c1: 1, r2: 2, c2: 1 }]));
    await vi.waitFor(() => expect(down.sheet.cell(0, 1)?.input).toBe('b'));
  });
  it('asks again when what an array shows in the cells was changed meanwhile', async () => {
    split((s) => s.wb.edit('typed meanwhile', () => { s.sheet.setInput(0, 3, '=SEQUENCE(1,3,5)'); }), (s) => { s.sheet.setInput(0, 3, '=SEQUENCE(1,3)'); }, '$E$1');
    await vi.waitFor(() => expect(asked.titles).toEqual(['Text to Columns', 'Text to Columns']));
    expect(asked.notes[1]).toMatch(/^There's already data here/);
  });
  it('says that the cells to split were changed when it asks again', async () => {
    const { sheet } = split((s) => s.wb.edit('typed meanwhile', () => { s.sheet.setInput(0, 0, 'p,q'); }));
    await vi.waitFor(() => expect(sheet.cell(0, 1)?.input).toBe('q'));
    expect(asked.notes[1]).toMatch(/^The cells to split were changed meanwhile/);
  });
  it('splits no number whose format was changed meanwhile', async () => {
    const { sheet, said } = split((s) => s.wb.edit('Number Format', () => { s.sheet.setInput(0, 1, ''); s.sheet.setCell(0, 0, { input: '1234', style: { numFmt: '0' } }); }), (s) => s.sheet.setCell(0, 0, { input: '1234', style: { numFmt: '#,##0' } }));
    await vi.waitFor(() => expect(said).toEqual(['Text to Columns was not done: the cells to split were changed meanwhile.']));
    expect(sheet.cell(0, 0)?.input).toBe('1234');
  });
  it('nor one whose value was changed where it shows the same', async () => {
    const number = (input: string) => ({ input, style: { numFmt: '#,##0' } });
    const { sheet, said } = split((s) => s.wb.edit('typed meanwhile', () => { s.sheet.setInput(0, 1, ''); s.sheet.setCell(0, 0, number('1234.2')); }), (s) => s.sheet.setCell(0, 0, number('1234.1')));
    await vi.waitFor(() => expect(said).toEqual(['Text to Columns was not done: the cells to split were changed meanwhile.']));
    expect(sheet.cell(0, 0)?.input).toBe('1234.2');
  });
  it('looks at the lines there are only, where they and a merged block are far apart', () => {
    const { sheet } = setup(), o = { mode: 'delimited' as const, delimiters: ',' }, R = { r1: 0, c1: 0, r2: 1048575, c2: 0 };
    sheet.setInput(0, 0, 'a,b'); sheet.setInput(1048575, 0, 'c,d');
    sheet.setMerges([{ r1: 1, c1: 1, r2: 1048574, c2: 16000 }]);
    const looked = vi.spyOn(sheet, 'cell');
    expect(textToColumnsMerge(sheet, R, o, { row: 0, col: 0 }, [{ r: 0, parts: ['a', 'b'] }, { r: 1048575, parts: ['c', 'd'] }])).toBeNull();
    expect(looked).not.toHaveBeenCalled();
    // (one that would hide a piece, or only its empty ones)
    sheet.setMerges([{ r1: 5, c1: 1, r2: 9, c2: 3 }]);
    const at = (parts: string[], r = 7) => textToColumnsMerge(sheet, R, o, { row: 0, col: 0 }, [{ r: 0, parts: ['a', 'b'] }, { r, parts }]);
    expect([at(['a', 'b']), at(['a', '', '']), at(['a', 'b'], 5), at(['a', 'b', 'c'], 5), at(['a', 'b'], 10)]).toEqual([sheet.merges[0], null, null, sheet.merges[0], null]);
  });
});

it('Axes of a combination chart are changed after its series were put in another order, each on the axis it had', async () => {
  const s = setup(), charts = s.part('charts'), one = (col: string, axis2: boolean) => ({ y: `${col}1:${col}3`, secondary: axis2 }), [b, c, d] = [one('B', false), one('C', false), one('D', true)];
  s.wb.edit('chart', () => s.sheet.setCharts([{ id: 7, kind: 'combo', x: {}, y: {}, series: [b, c, d], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart]));
  s.mode.view.pickChart(7);
  asked.answer = { ymin: '1', ymax: '', ystep: '', yfmt: '', ylog: 'false', ygrid: 'true', yrev: 'false', y2min: '2', y2max: '', y2step: '', y2fmt: '', y2log: 'false', y2grid: 'false', y2rev: 'false' };
  asked.during = [() => s.wb.edit('order', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series: [d, b, c] } as unknown as Chart]))];
  await charts.axes();
  expect([s.said, s.sheet.charts[0].y.min]).toEqual([[], 1]);
  // (a column put in before the data moves every series' cells, and none of them to the other axis)
  asked.answer = { ...asked.answer, ymin: '3' };
  asked.during = [() => s.wb.edit('Insert Column', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series: [one('E', true), one('C', false), one('D', false)] } as unknown as Chart]))];
  await charts.axes();
  expect([s.said, s.sheet.charts[0].y.min]).toEqual([[], 3]);
  // (the same values as columns and as a line on the second axis)
  s.wb.edit('same', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series: [b, { ...b, secondary: true }] } as unknown as Chart]));
  await charts.axes();
  expect([s.said, s.sheet.charts[0].y2?.min]).toEqual([[], 2]);
  // (one taken out, or two that changed places and axes, is a chart that changed)
  for (const series of [[b], [{ ...d, secondary: false }, { ...b, secondary: true }]]) {
    s.wb.edit('two', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series: [b, d] } as unknown as Chart]));
    asked.during = [() => s.wb.edit('other', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series } as unknown as Chart]))];
    s.said.length = 0;
    await charts.axes();
    expect(s.said).toEqual([expect.stringMatching(/the chart was changed meanwhile/)]);
  }
});

it('Custom Value and Edit Sparkline Data say that the workbook was closed before anything about what was typed', async () => {
  for (const name of ['customLimit', 'editOne']) {
    const s = setup();
    s.wb.edit('sparklines', () => s.sheet.setSparklines([{ id: 1, kind: 'line', items: [{ row: 0, col: 0, data: 'A2:C2' }] } as unknown as SparklineGroup]));
    s.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    asked.answer = { v: '', d: 'no cells' };
    asked.during = [() => s.close({ book: rig().wb })];
    const sparks = s.part('sparks');
    priv(s.mode).host.flash = (m: string) => s.said.push(m);
    await sparks[name]('minAxis', 'Minimum');
    expect(s.said, name).toEqual([expect.stringMatching(/was not done: its workbook was closed\.$/)]);
  }
});

it('Go To goes nowhere on another sheet that came up while its window was open', () => {
  const s = setup(), goTo = vi.fn(), data = s.part('data');
  data.host.goTo = goTo;
  s.wb.edit('New Sheet', () => { s.wb.addSheet('Second'); });
  data.goTo();
  const d = last();
  d.querySelector('input')!.value = 'B5';
  s.mode.view.goSheet(1);
  d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  expect(d.querySelector('.dv-problem')?.textContent).toBe('Go To was not done: another sheet is showing now.');
  expect(goTo).not.toHaveBeenCalled();
  [...d.querySelectorAll('button')].find((x) => x.textContent === 'Special…')!.click();
  expect(last()).toBe(d);
});

describe('Advanced Filter', () => {
  /** Its window for the list in A1:B3, to copy it to F1. */
  const filter = (fill: (s: ReturnType<typeof setup>) => void) => {
    const s = setup();
    s.wb.edit('fill', () => { ['Name', 'one', 'two'].forEach((x, r) => { s.sheet.setInput(r, 0, x); s.sheet.setInput(r, 1, r ? String(r) : 'No.'); }); fill(s); });
    s.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    s.part('data').advancedFilter();
    const d = last(), box = (hint: string) => d.querySelector<HTMLInputElement>(`input[placeholder="e.g. ${hint}"]`)!, copy = d.querySelector<HTMLInputElement>('input[value="copy"]')!;
    copy.checked = true;
    copy.dispatchEvent(new Event('change', { bubbles: true }));
    box('$A$1:$D$40').value = '$A$1:$B$3';
    return { ...s, problem: d.querySelector<HTMLElement>('.dv-problem')!, to: (v: string) => { box('$K$1').value = v; d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); } };
  };
  it('shows no old problem while it asks whether to replace cells', () => {
    const { problem, to } = filter((s) => s.sheet.setInput(1, 5, 'mine'));
    to('');
    expect([problem.hidden, problem.textContent]).toEqual([false, expect.stringMatching(/^Enter a cell to copy/)]);
    asked.answer = null as never;
    to('$F$1');
    expect(asked.titles).toEqual(['Replace the cells?']);
    expect(problem.hidden).toBe(true);
  });
  it('copies nothing under a merged cell, and says which', () => {
    const { problem, to, sheet } = filter((s) => s.sheet.setMerges([{ r1: 1, c1: 5, r2: 2, c2: 6 }]));
    to('$F$1');
    expect(problem.textContent).toMatch(/^F2:G3 is merged/);
    expect(sheet.cell(1, 6)?.input || '').toBe('');
    to('$J$1');
    expect(sheet.cell(2, 9)?.input).toBe('two');
  });
});

it('Paste Special puts no value under cells merged while it asked about compound labels', async () => {
  const s = setup(), mode = priv(s.mode);
  mode.host.flash = (m: string) => s.said.push(m);
  mode.readBlock = async () => ({ got: {}, fromClip: false, block: { rows: 1, cols: 2, origin: null, cells: [[{ structure: { id: 1, contents: { atoms: [], bonds: [] } } }, { input: '2' }]] } });
  mode.blockLabelsFree = async () => { s.wb.edit('Merge', () => s.sheet.setMerges([{ r1: 0, c1: 0, r2: 0, c2: 1 }])); return true; };
  s.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
  await mode.pasteWith({ what: 'values' });
  expect(s.said).toEqual([expect.stringMatching(/^A1:B1 is merged/)]);
  expect(s.sheet.cell(0, 1)?.input || '').toBe('');
});
