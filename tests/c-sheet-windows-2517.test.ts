// @vitest-environment jsdom
//
// Windows of the Spreadsheet answered after their workbook, chart or cells changed (coordinators #2517). The catalysts and yields are made up.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import type { Chart } from '../src/sheet/chart';
import type { PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import type { SheetObject } from '../src/sheet/sheet-objects';
import type { Query } from '../src/sheet/query';
import type { SparklineGroup } from '../src/sheet/sparklines';
import { rememberFile, runQuery } from '../src/ui/sheet-query-ui';
import type { Cell, Sheet } from '../src/sheet/workbook';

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
const press = (d: Element, text: string) => [...d.querySelectorAll('button')].find((x) => x.textContent === text)!.click();

describe('the windows of names', () => {
  const named = () => {
    const s = setup(), f = s.part('formulas');
    s.wb.edit('names', () => s.wb.setNames([{ name: 'Yields', formula: `=${s.sheet.name}!$A$1` }]));
    return { ...s, f };
  };
  it('Name Manager closes when another workbook comes up, and lists none of its names', () => {
    for (const act of ['New…', 'Edit…', 'filter']) {
      const { mode, f, said } = named(), other = rig();
      other.wb.edit('names', () => other.wb.setNames([{ name: 'Mass', formula: '=Sheet1!$A$1' }]));
      f.nameManager();
      const d = last();
      (d.querySelector('tbody tr') as HTMLElement).click();
      mode.show({ book: other.wb } as never);
      if (act === 'filter') d.querySelector('input')!.dispatchEvent(new Event('input')); else press(d, act);
      expect(d.textContent, act).not.toContain('Mass');
      expect(document.querySelector('dialog.nm-dialog, dialog.nm-edit'), act).toBeNull();
      expect(said, act).toEqual(['Another workbook is showing now, so the names were not changed.']);
    }
  });
  it('say that the workbook was closed when it was, whatever is showing', () => {
    const after = (act: (s: ReturnType<typeof named>) => void) => {
      const s = named();
      void s.f.editName(null, { name: 'Conc', formula: '=0.5' });
      const d = last();
      act(s);
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      return d.querySelector('.dv-problem')!.textContent;
    };
    expect(after((s) => s.close())).toBe('The workbook was closed, so the names were not changed.');
    expect(after((s) => s.close({ book: rig().wb }))).toBe('The workbook was closed, so the names were not changed.');
    // (a document's tab in front, the workbook still open)
    expect(after((s) => s.mode.show(null as never))).toBe('The workbook is not showing now, so the names were not changed.');
  });
});

describe('a window on a chart', () => {
  const charted = (more: object = {}) => {
    const s = setup(), ref = (c: string) => `=${s.sheet.name}!$${c}$1:$${c}$3`;
    const chart = { id: 7, kind: 'scatter', x: {}, y: {}, series: [{ name: 'a', x: ref('A'), y: ref('B') }, { name: 'b', x: ref('A'), y: ref('C') }], w: 200, h: 100, at: { r: 9, c: 9, dx: 0, dy: 0 }, ...more } as unknown as Chart;
    s.wb.edit('fill', () => { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) s.sheet.setInput(r, c, String(r * (c + 1) + 1)); s.sheet.setCharts([chart]); });
    s.mode.view.pickChart(7);
    const change = (p: object) => () => { s.wb.edit('change', () => s.sheet.setCharts([{ ...s.sheet.charts[0], ...p }])); };
    return { ...s, charts: s.part('charts'), change, chart };
  };
  it('Fitted Line in Cells replaces nothing once the series shows other data', async () => {
    const { wb, sheet, charts, change, chart, said } = charted();
    wb.edit('in the way', () => sheet.setInput(4, 4, 'mine'));
    asked.answer = { at: 'E5' };
    asked.during = [() => {}, change({ series: [{ ...chart.series[0], y: chart.series[1].y }, chart.series[1]] })];
    await charts.fitToCells(0);
    expect(asked.titles).toEqual(['Fitted Line in Cells', 'Replace the cells?']);
    expect(sheet.cell(4, 4)?.input).toBe('mine');
    expect(said).toEqual([expect.stringMatching(/Fitted Line in Cells was not done: the chart was changed/)]);
  });
  it('Chart Titles leaves a title made bold meanwhile', async () => {
    const { sheet, charts, change, said } = charted({ title: 'Rate' }), titleRuns = [{ text: 'Rate', bold: true }];
    asked.answer = { title: 'Rate', titleBold: 'false', titleItalic: 'false', x: 'Time', y: '' };
    asked.during = [change({ titleRuns })];
    await charts.titles();
    expect(sheet.charts[0].titleRuns).toEqual(titleRuns);
    expect(said).toEqual([expect.stringMatching(/Chart Titles was not done/)]);
  });
  it('Axes changes nothing once a series is on the other axis', async () => {
    const { sheet, charts, change, chart, said } = charted({ kind: 'combo' });
    const all = (secondary: boolean) => chart.series.map((x) => ({ ...x, secondary, axis2: secondary }));
    change({ series: all(true) })();
    asked.answer = { ymin: '1', ymax: '', ystep: '', yfmt: '', ylog: 'false', ygrid: 'true', yrev: 'false', y2min: '2', y2max: '', y2step: '', y2fmt: '', y2log: 'false', y2grid: 'false', y2rev: 'false' };
    asked.during = [change({ series: all(false) })];
    await charts.axes();
    expect(sheet.charts[0].y.min).toBeUndefined();
    expect(said).toEqual([expect.stringMatching(/Axes was not done/)]);
  });
});

describe('a PivotTable that grows over cells', () => {
  /** Whether the report is written when a cell it takes is changed so while the question is open. */
  const grown = async (change: (s: Sheet) => void) => {
    const s = setup(), rows = [['Catalyst', 'Base', 'Yield'], ['Pd', 'KOtBu', '80'], ['Ni', 'K2CO3', '60']];
    s.wb.edit('fill', () => { rows.forEach((row, r) => row.forEach((v, c) => s.sheet.setInput(r, c, v))); });
    const pt = { id: 1, name: 'PivotTable1', source: `='${s.sheet.name}'!$A$1:$C$3`, at: { row: 0, col: 5 }, rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true } as unknown as PivotTable;
    s.wb.edit('report', () => { const kept = writePivot(s.sheet, pt); if (typeof kept === 'string') throw new Error(kept); s.sheet.pivots = [kept]; });
    s.wb.edit('in the way', () => s.sheet.setInput(4, 5, 'note'));
    asked.during = [() => s.wb.edit('meanwhile', () => change(s.sheet))];
    return await s.part('pivots').apply(s.sheet, { ...s.sheet.pivots[0], rows: ['Catalyst', 'Base'] }, 'Add Field') as boolean;
  };
  it('asks again after a change of any content, not of formatting alone', async () => {
    const put = (p: Partial<Cell>) => (s: Sheet) => { Object.assign(s.cell(4, 5)!, p); };
    expect(await grown((s) => s.setRichInput(4, 5, 'note', [{ text: 'no', bold: true }, { text: 'te' }]))).toBe(false);
    expect(await grown(put({ rich: { vm: 1 } }))).toBe(false);
    expect(await grown(put({ array: { r1: 4, c1: 5, r2: 4, c2: 5 } } as never))).toBe(false);
    expect(await grown(put({ compound: { name: 'Example' } } as never))).toBe(false);
    expect(await grown((s) => s.patchStyle({ r1: 5, c1: 5, r2: 5, c2: 5 }, { bold: true }))).toBe(true);
  });
});

describe('a rule for a sheet', () => {
  it('goes on to its next window while another open workbook is showing', async () => {
    const { mode, sheet, part } = setup(), other = rig(), f = part('formatting');
    asked.during = [() => mode.show({ book: other.wb } as never)];
    asked.answer = { kind: 'duplicates', range: 'A1:A3', look: '0', stop: 'false' };
    await f.ruleDialog(null);
    expect(asked.titles).toHaveLength(2);
    expect(f.gone(sheet, 'New Rule')).toBe(false);
  });
  it('says so when its workbook was closed', async () => {
    const { said, part, close } = setup(), f = part('formatting');
    asked.during = [() => close()];
    asked.answer = { kind: 'duplicates' };
    await f.ruleDialog(null);
    expect(said).toEqual(['New Rule was not done: its workbook was closed.']);
  });
  it('is never deleted, moved or listed in place of another’s that came up', () => {
    const rules = (n: number) => [1, 2].map((id) => ({ id, ranges: [{ r1: 0, c1: 0, r2: n, c2: 0 }], rule: { kind: 'duplicates', look: {} } }));
    for (const act of ['Delete', '▼', 'New Rule…', 'Edit Rule…', 'list']) {
      const { mode, wb, sheet, said, part } = setup(), other = rig(), f = part('formatting');
      wb.edit('rules', () => sheet.setCondFormats(rules(3) as never));
      other.wb.edit('rules', () => other.wb.sheets[0].setCondFormats(rules(5) as never));
      f.manage();
      const d = last();
      (d.querySelector('.cf-row') as HTMLElement).click();
      mode.show({ book: other.wb } as never);
      if (act === 'list') d.querySelector('select')!.dispatchEvent(new Event('change')); else press(d, act);
      expect(other.wb.sheets[0].condFormats.map((x) => x.id), act).toEqual([1, 2]);
      expect(d.textContent, act).not.toContain('A1:A6');
      expect(d.isConnected, act).toBe(false);
      expect(asked.titles, act).toEqual([]);
      expect(said, act).toEqual(['Manage Rules was closed: another workbook is showing now.']);
    }
  });
  it('names the command when its sheet was deleted', async () => {
    const { wb, sheet, said, part } = setup(), f = part('formatting');
    wb.edit('second', () => { wb.addSheet('Second'); });
    asked.answer = { look: 'custom', range: 'A1:A3', n: '3' };
    asked.during = [() => wb.edit('delete', () => wb.removeSheet(sheet))];
    await f.topBottom(false, false);
    expect(asked.titles).toHaveLength(1);
    expect(said).toEqual(['Top Values was not done: its sheet was deleted.']);
  });
});

describe('Format Text Box', () => {
  it('is named in its messages, and says when its workbook was closed', async () => {
    const { wb, sheet, said, part, close, mode } = setup(), objects = part('objects');
    const box = { id: 3, kind: 'text', w: 50, h: 20, text: 'Note', at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as SheetObject;
    wb.edit('box', () => sheet.setObjects([box]));
    mode.view.pickObject(3);
    asked.during = [() => close()];
    asked.answer = { w: '60', h: '20' };
    await objects.format();
    expect(asked.titles).toEqual(['Format Text Box']);
    expect(said).toEqual(['Format Text Box was not done: its workbook was closed.']);
  });
});

describe('a question about cells to write over', () => {
  /** Two cells typed in, and what is typed in one while the question is open (once). */
  const inTheWay = () => {
    const s = setup();
    s.wb.edit('fill', () => { s.sheet.setInput(1, 1, 'old'); });
    asked.answer = { yes: '1' };
    asked.during = [() => s.wb.edit('typed meanwhile', () => s.sheet.setInput(2, 1, 'mine')), () => { expect(s.sheet.cell(2, 1)?.input).toBe('mine'); }];
    return s;
  };
  it('What-If results ask again when the cells were changed while it was open', async () => {
    const s = inTheWay(), done = vi.fn();
    expect(await s.part('analysis').overwrite(s.sheet, { r1: 0, c1: 1, r2: 3, c2: 1 }, 'The results', 'Kept.', () => null, done)).toBeNull();
    expect(asked.titles).toEqual(['Overwrite?', 'Overwrite?']);
    expect(done).toHaveBeenCalledTimes(1);
    // (unchanged: one question)
    asked.titles = [];
    await s.part('analysis').overwrite(s.sheet, { r1: 0, c1: 1, r2: 3, c2: 1 }, 'The results', 'Kept.', () => null, done);
    expect(asked.titles).toEqual(['Overwrite?']);
  });
  it('Get Data asks again when the cells were changed while it was open, loading and refreshing', async () => {
    for (const how of ['load', 'refresh']) {
      const s = setup(), q = s.part('queries');
      const csv = (n: number) => new TextEncoder().encode(['Entry,Yield', ...Array.from({ length: n }, (_, i) => `${i + 1},${10 * i}`)].join('\n'));
      const query: Query = { id: 1, name: 'Data', source: { kind: 'text', file: 'a.csv', delimiter: ',' }, steps: [], table: null };
      rememberFile(s.wb, 1, 'a.csv', csv(1));
      await q.load(query, await runQuery(query, s.wb), true, 'default');
      const at = s.wb.sheets.find((x) => x.tables.length)!, below = at.tables[0].range.r2 + 1;
      s.wb.edit('below', () => at.setInput(below, 0, 'old'));
      rememberFile(s.wb, 1, 'a.csv', csv(4));
      asked.titles = [];
      asked.answer = { yes: '1' };
      asked.during = [() => s.wb.edit('typed meanwhile', () => at.setInput(below + 1, 0, 'mine'))];
      const kept = s.wb.queries[0];
      if (how === 'load') await q.load(kept, await runQuery(kept, s.wb), false, 'default'); else await q.refresh(kept);
      expect(asked.titles, how).toEqual(['Replace the cells?', 'Replace the cells?']);
    }
  });
  it('Data Analysis asks about what is still being typed in the cells it writes on', async () => {
    const s = setup(), done = vi.fn(), a = s.part('analysis');
    asked.answer = { yes: '1' };
    vi.spyOn(s.mode.view, 'commitEdit').mockImplementation((() => { s.wb.edit('typed', () => s.sheet.setInput(1, 1, 'typed')); return true; }) as never);
    await a.overwrite(s.sheet, { r1: 0, c1: 1, r2: 3, c2: 1 }, 'Output range', 'Kept.', () => null, done);
    expect(asked.titles).toEqual(['Overwrite?']);
  });
  it('Advanced Filter asks again when the cells were changed while it was open', async () => {
    const { wb, sheet, part, mode } = setup();
    wb.edit('fill', () => { [['Base', 'Yield'], ['KOtBu', '80'], ['K2CO3', '60']].forEach((row, r) => row.forEach((v, c) => sheet.setInput(r, c, v))); sheet.setInput(1, 5, 'old'); });
    mode.view.select({ r1: 0, c1: 0, r2: 2, c2: 1 }, { r: 0, c: 0 });
    asked.answer = { yes: '1' };
    asked.during = [() => wb.edit('typed meanwhile', () => sheet.setInput(2, 5, 'mine'))];
    part('data').advancedFilter();
    const d = last(), copy = d.querySelector<HTMLInputElement>('input[value="copy"]')!;
    copy.checked = true;
    copy.dispatchEvent(new Event('change', { bubbles: true }));
    const box = (label: string) => [...d.querySelectorAll('label.ask-row')].find((x) => x.querySelector('span')?.textContent === label)!.querySelector('input')!;
    box('Copy to').value = '$F$1';
    d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(asked.titles).toHaveLength(2));
    await vi.waitFor(() => expect(sheet.cell(2, 5)?.input).toBe('K2CO3'));
    // (copied two rows lower, over part of that copy, which goes whole: what is typed in it meanwhile too)
    asked.titles = [];
    asked.during = [() => wb.edit('typed meanwhile', () => sheet.setInput(0, 5, 'mine'))];
    mode.view.select({ r1: 0, c1: 0, r2: 2, c2: 1 }, { r: 0, c: 0 });
    part('data').advancedFilter();
    const d2 = last(), copy2 = d2.querySelector<HTMLInputElement>('input[value="copy"]')!;
    copy2.checked = true;
    copy2.dispatchEvent(new Event('change', { bubbles: true }));
    [...d2.querySelectorAll('label.ask-row')].find((x) => x.querySelector('span')?.textContent === 'Copy to')!.querySelector('input')!.value = '$F$3';
    d2.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(asked.titles).toHaveLength(2));
  });
  it('Text to Columns asks again when the cells were changed while it was open', async () => {
    const { wb, sheet, part, mode } = setup();
    wb.edit('fill', () => { sheet.setInput(0, 0, 'a,b'); sheet.setInput(0, 1, 'old'); });
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    asked.during = [() => wb.edit('typed meanwhile', () => sheet.setInput(0, 1, 'mine'))];
    part('data').textToColumns();
    const d = last(), comma = [...d.querySelectorAll('label')].find((x) => x.textContent?.trim() === 'Comma')!.querySelector('input')!;
    comma.checked = true;
    comma.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(sheet.cell(0, 1)?.input).toBe('b'));
    expect(asked.titles).toEqual(['Text to Columns', 'Text to Columns']);
  });
});

describe('the Custom Value of a sparkline axis', () => {
  it('makes no step of Undo when the sparklines were deleted while its window was open', async () => {
    const { wb, sheet, mode, said, part } = setup();
    wb.edit('sparklines', () => sheet.setSparklines([{ id: 1, kind: 'line', items: [{ row: 0, col: 0, data: 'A2:C2' }] } as unknown as SparklineGroup]));
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    asked.answer = { v: '5' };
    asked.during = [() => wb.edit('Clear Sparklines', () => sheet.setSparklines([]))];
    await part('sparks').customLimit('minAxis', 'Minimum');
    expect(wb.undoLabel).toBe('Clear Sparklines');
    expect(said).toEqual(['Sparkline Axis was not done: the sparklines were deleted meanwhile.']);
  });
});

describe('a chart or a query whose workbook was closed', () => {
  it('is told of as that, not as another workbook or chart', async () => {
    const s = setup(), charts = s.part('charts');
    s.wb.edit('chart', () => s.sheet.setCharts([{ id: 7, kind: 'column', x: {}, y: {}, series: [], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart]));
    s.mode.view.pickChart(7);
    asked.answer = { title: 'Yields', titleBold: 'false', titleItalic: 'false', x: '', y: '' };
    asked.during = [() => s.close({ book: rig().wb })];
    await charts.titles();
    expect(s.said).toEqual(['Chart Titles was not done: its workbook was closed.']);
    const t = setup(), query: Query = { id: 1, name: 'Data', source: { kind: 'text', file: 'a.csv', delimiter: ',' }, steps: [], table: null };
    t.wb.edit('query', () => t.wb.setQueries([query]));
    rememberFile(t.wb, 1, 'a.csv', new TextEncoder().encode('Entry\n1'));
    const got = t.part('queries').refresh(query);
    t.close({ book: rig().wb });
    expect(await got).toBe('Data was not refreshed: its workbook was closed.');
  });
});
