// @vitest-environment jsdom
//
// Windows of the Spreadsheet answered after their workbook, chart or cells changed (coordinators #2530).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import type { Chart } from '../src/sheet/chart';
import type { SparklineGroup } from '../src/sheet/sparklines';

const asked = vi.hoisted(() => ({ answer: {} as Record<string, string>, during: [] as (() => void)[], titles: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async (title: string) => { asked.titles.push(title); asked.during.shift()?.(); return asked.answer; }, askChoice: async (title: string) => { asked.titles.push(title); asked.during.shift()?.(); return 'ok'; } }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => {
  stubBrowser();
  Object.assign(asked, { answer: {}, during: [], titles: [] });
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

describe('Text to Columns, asked whether to write over cells', () => {
  /** "a,b" of A1 split at its comma into the cell here and the filled one beside it, with this happening while the question is open. */
  const split = (meanwhile: (s: ReturnType<typeof setup>) => void, to = '$A$1', filled = 1) => {
    const s = setup();
    s.wb.edit('fill', () => { s.sheet.setInput(0, 0, 'a,b'); s.sheet.setInput(0, filled, 'old'); });
    s.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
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
  it('writes to no other sheet that came up meanwhile, and says why', async () => {
    const { wb, sheet, said } = split((s) => {
      s.wb.edit('New Sheet', () => { s.wb.addSheet('Second'); });
      s.wb.sheets[1].setInput(0, 0, 'x,y');
      s.mode.view.goSheet(1);
    });
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(said).toEqual(['Text to Columns was not done: another sheet is showing now.']);
    expect(wb.sheets[1].cell(0, 0)?.input).toBe('x,y');
    expect(sheet.cell(0, 0)?.input).toBe('a,b');
  });
  it('asks again when longer text now reaches another filled cell', async () => {
    const { sheet } = split((s) => s.wb.edit('typed meanwhile', () => { s.sheet.setInput(0, 0, 'a,b,c'); s.sheet.setInput(0, 5, 'mine'); }), '$D$1', 4);
    await vi.waitFor(() => expect(sheet.cell(0, 5)?.input).toBe('c'));
    expect(asked.titles).toEqual(['Text to Columns', 'Text to Columns']);
  });
  it('does not ask again when the cells in its way were cleared', async () => {
    const { sheet } = split((s) => s.wb.edit('Clear', () => s.sheet.setInput(0, 1, '')));
    await vi.waitFor(() => expect(sheet.cell(0, 1)?.input).toBe('b'));
    expect(asked.titles).toEqual(['Text to Columns']);
  });
  it('splits no other text that took the place of the cell meanwhile', async () => {
    const { sheet, said } = split((s) => s.wb.edit('Insert Rows', () => { s.sheet.setInput(0, 1, ''); s.sheet.setInput(0, 0, 'p,q'); }));
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(said).toEqual(['Text to Columns was not done: the cells to split were changed meanwhile.']);
    expect(sheet.cell(0, 0)?.input).toBe('p,q');
  });
  it('asks again when an array spilled into the cells meanwhile', async () => {
    split((s) => s.wb.edit('typed meanwhile', () => { s.sheet.setInput(0, 4, ''); s.sheet.setInput(0, 3, '=SEQUENCE(1,2)'); }), '$E$1', 5);
    await vi.waitFor(() => expect(asked.titles).toEqual(['Text to Columns', 'Text to Columns']));
  });
});

describe('a window of the Data tab whose sheet is not the one showing any more', () => {
  it('changes nothing on the sheet that is, and says why', () => {
    for (const [name, title] of [['series', 'Series'], ['textToColumns', 'Text to Columns'], ['removeDuplicates', 'Remove Duplicates'], ['sortDialog', 'Sort'], ['advancedFilter', 'Advanced Filter'], ['pasteSpecial', 'Paste Special']]) {
      const s = setup();
      s.wb.edit('fill', () => { s.wb.addSheet('Second'); for (const sheet of s.wb.sheets) for (const r of [0, 1, 2]) sheet.setInput(r, 0, String(3 - r)); });
      s.mode.view.select({ r1: 0, c1: 0, r2: 2, c2: 0 }, { r: 0, c: 0 });
      s.part('data')[name]();
      const d = last();
      s.mode.view.goSheet(1);
      d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect(d.querySelector('.dv-problem')?.textContent, name).toBe(`${title} was not done: another sheet is showing now.`);
      expect(s.wb.undoLabel, name).toBe('fill');
      document.body.replaceChildren();
    }
  });
});

describe('Axes of a combination chart', () => {
  it('changes nothing when a series was moved between the axes, though another stays on the second', async () => {
    const s = setup(), charts = s.part('charts'), on = (second: boolean[]) => second.map((axis2, i) => ({ y: `${'BCD'[i]}1:${'BCD'[i]}3`, secondary: axis2, axis2 }));
    const chart = { id: 7, kind: 'combo', x: {}, y: {}, series: on([false, false, true]), w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart;
    s.wb.edit('chart', () => s.sheet.setCharts([chart]));
    s.mode.view.pickChart(7);
    asked.answer = { ymin: '1', ymax: '', ystep: '', yfmt: '', ylog: 'false', ygrid: 'true', yrev: 'false', y2min: '2', y2max: '', y2step: '', y2fmt: '', y2log: 'false', y2grid: 'false', y2rev: 'false' };
    asked.during = [() => s.wb.edit('moved', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series: on([false, true, true]) } as unknown as Chart]))];
    await charts.axes();
    expect(s.sheet.charts[0].y.min).toBeUndefined();
    expect(s.said).toEqual([expect.stringMatching(/Axes was not done/)]);
    // (a series added after them moves none)
    asked.during = [() => s.wb.edit('Add Series', () => s.sheet.setCharts([{ ...s.sheet.charts[0], series: [...s.sheet.charts[0].series, ...on([false])] } as unknown as Chart]))];
    await charts.axes();
    expect(s.sheet.charts[0].y.min).toBe(1);
  });
});

describe('the Custom Value of a sparkline axis', () => {
  it('says that the workbook was closed when it was, though its sparklines were deleted before', async () => {
    const s = setup();
    s.wb.edit('sparklines', () => s.sheet.setSparklines([{ id: 1, kind: 'line', items: [{ row: 0, col: 0, data: 'A2:C2' }] } as unknown as SparklineGroup]));
    s.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    asked.answer = { v: '5' };
    asked.during = [() => { s.wb.edit('Clear Sparklines', () => s.sheet.setSparklines([])); s.close({ book: rig().wb }); }];
    const sparks = s.part('sparks');
    priv(s.mode).host.flash = (m: string) => s.said.push(m);
    await sparks.customLimit('minAxis', 'Minimum');
    expect(s.said).toEqual(['Sparkline Axis was not done: its workbook was closed.']);
  });
});
