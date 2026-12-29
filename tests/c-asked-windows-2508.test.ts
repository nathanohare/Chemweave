// @vitest-environment jsdom
//
// Windows whose sheet, chart, cells or drawing changed while they were open (coordinators #2508). No chemistry values.

import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import type { Sheet } from '../src/sheet/workbook';
import type { SheetObject } from '../src/sheet/sheet-objects';
import type { PivotTable } from '../src/sheet/pivot';
import { readSource, writePivot } from '../src/sheet/pivot-sheet';
import type { SparklineGroup } from '../src/sheet/sparklines';
import type { Chart } from '../src/sheet/chart';

const asked = vi.hoisted(() => ({ answer: {} as Record<string, string>, during: (): void => {}, titles: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async (title: string) => { asked.titles.push(title); asked.during(); return asked.answer; } }));

const saved = vi.hoisted(() => ({ during: (): void => {}, data: '' as unknown }));
vi.mock('../src/io/save-copy', async (orig) => ({ ...(await orig<object>()), saveCopy: async (name: string, _type: unknown, write: (where: { ref: unknown; name: string }) => Promise<void>) => { saved.during(); await write({ ref: null, name }); } }));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<object>()), writeFile: async (_ref: unknown, _name: string, data: unknown) => { saved.data = data; } }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); asked.answer = {}; asked.during = () => {}; asked.titles = []; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;

/** A workbook of two sheets, the first showing; the second comes up while a window waits. */
function two() {
  const r = rig();
  r.wb.edit('second', () => { r.wb.addSheet('Second'); r.wb.sheets[0].setInput(0, 0, 'x'); });
  r.mode.view.goSheet(0);
  asked.during = () => r.mode.view.goSheet(1);
  return { ...r, first: r.wb.sheets[0], second: r.wb.sheets[1] };
}

/** Writes a PivotTable on a sheet, in the place of the one with its number. */
const put = (s: Sheet, pt: PivotTable): void => {
  const kept = writePivot(s, pt);
  if (typeof kept === 'string') throw new Error(kept);
  s.pivots = [...s.pivots.filter((p) => p.id !== pt.id), kept];
};

describe('a PivotTable question', () => {
  /** A report of Yield by Catalyst on the first sheet, and one of its rows about to grow over a filled cell. */
  function pivoted() {
    const t = two(), rows = [['Catalyst', 'Base', 'Yield'], ['Pd', 'KOtBu', '80'], ['Ni', 'K2CO3', '60']];
    const pt = { id: 1, name: 'PivotTable1', source: '=Sheet1!$A$1:$C$3', at: { row: 0, col: 5 }, rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true } as PivotTable;
    t.wb.edit('fill', () => { rows.forEach((row, r) => row.forEach((v, c) => t.first.setInput(r, c, v))); });
    t.wb.edit('report', () => { put(t.first, { ...pt, source: `='${t.first.name}'!$A$1:$C$3` }); });
    const ui = priv(t.mode).pivots, said: string[] = [];
    ui.host.flash = (m: string) => said.push(m);
    return { ...t, ui, said, pt: t.first.pivots[0] };
  }

  it('Replace the cells? replaces nothing typed into one of them while it was open', async () => {
    const { ui, wb, first, pt, said } = pivoted();
    wb.edit('in the way', () => first.setInput(4, 5, 'asked'));
    asked.during = () => wb.edit('typed', () => first.setInput(4, 5, 'typed since'));
    expect(await ui.apply(first, { ...pt, rows: ['Catalyst', 'Base'] }, 'Add Field')).toBe(false);
    expect(first.cell(4, 5)?.input).toBe('typed since');
    expect(said.at(-1)).toMatch(/Add Field was not done: the cells it would replace were changed meanwhile/);
  });

  it('what is still being typed goes in before the report is made', async () => {
    const { ui, mode, pt, first } = pivoted(), commit = vi.spyOn(mode.view, 'commitEdit');
    await ui.apply(first, pt, 'Refresh');
    expect(commit).toHaveBeenCalled();
  });

  it('Value Field Settings says so when no workbook is showing any more', async () => {
    const { mode, ui, first, said } = pivoted();
    ui.fieldsOf = { sheet: first, id: 1 };
    asked.during = () => mode.show(null as never);
    asked.answer = { name: 'Mean', fn: 'average', show: 'normal', fmt: '' };
    await ui.valueSettings(0);
    expect(said.at(-1)).toMatch(/Value Field Settings was not done/);
  });

  it('Value Field Settings is done though the Fields window is on a sheet that is gone', async () => {
    const { ui, first, second } = pivoted();
    ui.fieldsOf = { sheet: first, id: 1 };
    asked.during = () => { ui.fieldsOf = { sheet: second, id: 2 }; ui.fieldsWin = { guard: () => 'That sheet is gone.', error: () => {} }; };
    asked.answer = { name: 'Mean', fn: 'average', show: 'normal', fmt: '' };
    await ui.valueSettings(0);
    await Promise.resolve();
    ui.fieldsWin = null;
    expect(first.pivots[0].values[0].fn).toBe('average');
  });
});

describe('a window on a chart or an object of a sheet', () => {
  const chart = { id: 7, kind: 'column', x: {}, y: {}, series: [{ values: '=Sheet1!$A$1:$A$2' }], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart;
  const box = { id: 3, kind: 'text', w: 50, h: 20, text: 'Note', at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as SheetObject;

  it('Axes changes nothing, and says so, when its chart was changed meanwhile', async () => {
    const { mode, wb, first } = two(), said: string[] = [];
    wb.edit('chart', () => first.setCharts([chart]));
    mode.view.pickChart(7);
    const charts = priv(mode).charts;
    charts.host.flash = (m: string) => said.push(m);
    asked.during = () => wb.edit('kind', () => first.setCharts([{ ...first.charts[0], kind: 'bar' }]));
    asked.answer = { ymin: '1' };
    await charts.axes();
    expect(first.charts[0].y.min).toBeUndefined();
    expect(said).toEqual(['Axes was not done: the chart was changed meanwhile.']);
  });

  it('Alt Text goes on no chart or object of another sheet with the same number', async () => {
    const { mode, wb, first, second } = two(), said: string[] = [];
    wb.edit('same', () => { for (const s of [first, second]) { s.setCharts([chart]); s.setObjects([box]); } });
    asked.answer = { alt: 'A chart', descr: 'A note' };
    asked.during = () => { mode.view.goSheet(1); mode.view.pickChart(7); };
    mode.view.pickChart(7);
    priv(mode).charts.host.flash = priv(mode).objects.host.flash = (m: string) => said.push(m);
    await priv(mode).charts.altText();
    expect(second.charts[0].alt).toBeUndefined();
    mode.view.goSheet(0);
    await priv(mode).objects.altText(first.objects[0]);
    mode.view.goSheet(0);
    await priv(mode).objects.format(first.objects[0]);
    expect(second.objects[0]).toEqual(box);
    expect(said).toEqual([expect.stringMatching(/^Alt Text was not done/), 'Alt Text was not done: another sheet is showing now.', 'Format Text Box was not done: another sheet is showing now.']);
  });
});

describe('the parallel windows of a chart', () => {
  const chart = { id: 7, kind: 'scatter', x: {}, y: {}, series: [{ x: '=Sheet1!$A$1:$A$2', y: '=Sheet1!$B$1:$B$2' }], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart;
  const charted = () => {
    const t = two(), said: string[] = [];
    t.wb.edit('chart', () => { [['1', '2'], ['3', '5']].forEach((row, r) => row.forEach((v, c) => t.first.setInput(r, c, v))); t.first.setCharts([chart]); });
    t.mode.view.pickChart(7);
    priv(t.mode).charts.host.flash = (m: string) => said.push(m);
    return { ...t, said, charts: priv(t.mode).charts };
  };

  it("the Chart tab's Alt Text goes on no chart or text box of another sheet with the same number", async () => {
    const { mode, wb, first, second } = charted(), box = { id: 3, kind: 'text', w: 50, h: 20, text: 'Note', at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as SheetObject;
    wb.edit('same', () => { second.setCharts([chart]); first.setObjects([box]); second.setObjects([box]); });
    asked.answer = { alt: 'A chart', descr: 'A note' };
    expect(await priv(mode).altText()).toBe(false);
    expect(second.charts[0].alt).toBeUndefined();
    mode.view.goSheet(0);
    mode.view.pickObject(3);
    expect(await priv(mode).altText()).toBe(false);
    expect(second.objects[0].descr).toBeUndefined();
  });

  it('Alt Text, Axes and Chart Titles are done though the chart was made again meanwhile, as refreshing a PivotTable does', async () => {
    const { charts, wb, first } = charted();
    asked.during = () => wb.edit('refresh', () => first.setCharts([{ ...first.charts[0], series: [{ ...first.charts[0].series[0], y: '=Sheet1!$B$1:$B$3' }] }]));
    asked.answer = { alt: 'A chart', title: 'Yields', x: '', y: '', ymin: '1', ymax: '', ystep: '', yfmt: '' };
    await charts.altText();
    await charts.titles();
    await charts.axes();
    expect(first.charts[0]).toMatchObject({ alt: 'A chart', title: 'Yields', y: { min: 1 } });
  });

  it('Save Chart as Picture draws the numbers the chart had when it was chosen', async () => {
    const { charts, mode } = charted(), other = rig();
    asked.during = () => {};
    asked.answer = { format: 'svg', dpi: '300' };
    saved.during = () => {};
    await charts.savePicture();
    const right = saved.data;
    other.wb.edit('others', () => { [['900', '5'], ['7', '300']].forEach((row, r) => row.forEach((v, c) => other.wb.sheets[0].setInput(r, c, v))); });
    saved.during = () => mode.show({ book: other.wb } as never);
    await charts.savePicture();
    saved.during = () => {};
    expect(String(right)).toContain('<svg');
    expect(saved.data).toEqual(right);
  });

  it('Fitted Line in Cells writes no formulas for data the series no longer shows, and says so', async () => {
    const { charts, wb, first, said } = charted();
    asked.during = () => wb.edit('other data', () => first.setCharts([{ ...first.charts[0], series: [{ x: '=Sheet1!$A$1:$A$2', y: '=Sheet1!$C$1:$C$2' }] }]));
    asked.answer = { at: 'E1' };
    await charts.fitToCells(0);
    expect(first.cell(0, 4)?.input).toBeUndefined();
    expect(said).toEqual(['Fitted Line in Cells was not done: the chart was changed meanwhile.']);
  });
});

describe('the other windows of the Spreadsheet', () => {
  it.each(['highlight', 'topBottom', 'average'])('Custom Format is not asked for a sheet deleted during the first question (%s)', async (which) => {
    const { mode, wb, first } = two(), said: string[] = [], f = priv(mode).formatting;
    f.host.flash = (m: string) => said.push(m);
    asked.during = () => { if (wb.sheets.includes(first)) wb.edit('delete', () => wb.removeSheet(first)); };
    asked.answer = { a: '1', n: '10', look: 'custom', range: 'A1:A3' };
    await f[which](which === 'highlight' ? 'gt' : false, false);
    expect(asked.titles).toHaveLength(1);
    expect(said).toEqual([expect.stringMatching(/^(?:Highlight Cells|Top Values|Above Average) was not done/)]);
  });

  it("New Name, Name Manager's Delete and Create from Selection change no names of another workbook that came up", async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const names = (r: ReturnType<typeof rig>): string[] => r.wb.names.map((n) => n.name);
    const a = two(), other = rig(), f = priv(a.mode).formulas;
    f.host.flash = () => {};
    a.wb.edit('fill', () => { a.first.setInput(0, 0, 'Yield'); a.first.setInput(1, 0, '80'); a.wb.setNames([{ name: 'Old', formula: '=Sheet1!$C$1' }]); });
    other.wb.edit('names', () => other.wb.setNames([{ name: 'Mass', formula: '=Sheet1!$A$1' }]));
    const last = (): HTMLDialogElement => [...document.querySelectorAll('dialog')].at(-1)!;
    const submit = (): void => { last().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); };
    const under = (open: () => void, answer: () => void): void => {
      a.mode.show({ book: a.wb } as never);
      a.mode.view.select({ r1: 0, c1: 0, r2: 1, c2: 0 }, { r: 0, c: 0 });
      open();
      a.mode.show({ book: other.wb } as never);
      answer();
      expect(names(other)).toEqual(['Mass']);
      expect(names(a)).toEqual(['Old']);
      last()?.remove();
    };
    under(() => void f.editName(null, { name: 'Conc', formula: '=Sheet1!$A$2' }), submit);
    under(() => f.createFromSelection(), submit);
    under(() => { f.nameManager(); (last().querySelector('tbody tr') as HTMLElement).click(); }, () => [...last().querySelectorAll('button')].find((b) => b.textContent === 'Delete')!.click());
  });

  it('Edit Sparkline Data says so when a row was put in before its sparkline', async () => {
    const { mode, wb, first } = two(), said: string[] = [];
    wb.edit('sparkline', () => first.setSparklines([{ id: 1, kind: 'line', items: [{ row: 2, col: 0, data: 'A5:C5' }] } as unknown as SparklineGroup]));
    mode.view.select({ r1: 2, c1: 0, r2: 2, c2: 0 }, { r: 2, c: 0 });
    priv(mode).sparks.host.flash = (m: string) => said.push(m);
    asked.during = () => wb.edit('row', () => first.setSparklines([{ ...first.sparklines[0], items: [{ row: 3, col: 0, data: 'A6:C6' }] }]));
    asked.answer = { d: 'A7:C7' };
    await priv(mode).sparks.editOne();
    expect(first.sparklines[0].items[0].data).toBe('A6:C6');
    expect(said).toEqual([expect.stringMatching(/Edit Sparkline Data was not done/)]);
  });

  it('New Rule asks no second question for a sheet deleted during the first', async () => {
    const { mode, wb, first } = two(), said: string[] = [];
    priv(mode).formatting.host.flash = (m: string) => said.push(m);
    asked.during = () => wb.edit('delete', () => wb.removeSheet(first));
    asked.answer = { kind: 'duplicates' };
    await priv(mode).formatting.ruleDialog(null);
    expect(asked.titles).toHaveLength(1);
    expect(said).toEqual([expect.stringMatching(/New Rule was not done/)]);
  });

  it('Manage Rules comes back only on the sheet it was opened on', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { mode } = two(), f = priv(mode).formatting;
    for (const away of [false, true]) {
      mode.view.goSheet(0);
      document.querySelectorAll('dialog.cf-manage').forEach((d) => d.remove());
      f.manage();
      const first = document.querySelector('dialog.cf-manage')!;
      f.ruleDialog = async () => { if (away) mode.view.goSheet(1); };
      const manage = vi.spyOn(f, 'manage').mockImplementation(() => {});
      [...first.querySelectorAll('button')].find((b) => b.textContent === 'New Rule…')!.click();
      await new Promise((r) => { setTimeout(r, 0); });
      expect(manage).toHaveBeenCalledTimes(away ? 0 : 1);
      manage.mockRestore();
    }
  });

  it('Create Names replaces no names of another workbook', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { mode, wb, first } = two(), other = rig(), said: string[] = [];
    wb.edit('fill', () => { first.setInput(0, 0, 'Yield'); first.setInput(1, 0, '80'); wb.setNames([{ name: 'Yield', formula: '=Sheet1!$C$1' }]); });
    other.wb.edit('names', () => other.wb.setNames([{ name: 'Mass', formula: '=Sheet1!$A$1' }]));
    mode.view.select({ r1: 0, c1: 0, r2: 1, c2: 0 }, { r: 0, c: 0 });
    const f = priv(mode).formulas;
    f.host.flash = (m: string) => said.push(m);
    asked.during = () => mode.show({ book: other.wb } as never);
    f.createFromSelection();
    [...document.querySelectorAll('dialog')].at(-1)!.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((r) => { setTimeout(r, 0); });
    expect(asked.titles).toEqual(['Replace Names?']);
    expect(other.wb.names.map((n) => n.name)).toEqual(['Mass']);
    expect(said).toEqual([expect.stringMatching(/Create Names was not done/)]);
  });
});

const main = readFileSync('src/main.ts', 'utf8');
/** A function of main.ts made runnable, what it uses passed in. */
const body = <T>(start: string, deps: Record<string, unknown>): T => {
  const i = main.indexOf(start);
  expect(i, start).toBeGreaterThan(-1);
  const js = ts.transpileModule(main.slice(i, main.indexOf('\n}', i) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.replace(/^"use strict";\n/, '').trim();
  return new Function(...Object.keys(deps), `return (${js.replace(/;$/, '')});`)(...Object.values(deps)) as T;
};

const onPage = (doc: Doc): Editor => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host); host.append(scene, overlay);
  const editor = new Editor(doc, new Renderer(scene, overlay), host);
  editor.paused = true;
  return editor;
};

describe('a window of the Canvas whose atoms were deleted meanwhile', () => {
  it('the methyl style rewrites no other methyls', () => {
    const doc = new Doc(), ends = doc.edit('chain', () => { const [a, b, c] = [100, 120, 140].map((x, i) => doc.addAtom(x, 100 + 8 * (i % 2)).id); doc.addBond(a, b); doc.addBond(b, c); return [a, c]; });
    const gone = doc.edit('Me', () => { ends.forEach((id) => { doc.atoms.get(id)!.label = 'Me'; }); return doc.addAtom(300, 100).id; });
    doc.edit('delete', () => doc.removeAtom(gone));
    expect(onPage(doc).setMethylStyle('CH3', [gone])).toBe(0);
    expect(ends.map((id) => doc.atoms.get(id)!.label)).toEqual(['Me', 'Me']);
  });

  it('Highlight Style highlights nothing that was not, once the highlighted atom is gone', async () => {
    const doc = new Doc(), [a, b] = doc.edit('b', () => [doc.addAtom(100, 100, 6, { highlight: '#ff0000' }).id, doc.addAtom(200, 100).id]);
    const editor = onPage(doc), look = { name: 'Outline', style: { outline: true } };
    editor.sel.atoms = new Set([a, b]);
    const deps: Record<string, unknown> = { doc, editor, flash: () => {}, tidyStyle: (x: unknown) => x, highlightColour: '#00ff00', highlightStyle: null };
    const at = main.indexOf('const anyHighlight = ');
    if (at > 0) deps.anyHighlight = new Function('doc', `${ts.transpileModule(main.slice(at, main.indexOf(';\n', at) + 1), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText} return anyHighlight;`)(doc);
    await body<() => Promise<void>>('async function chooseHighlightLook(', {
      ...deps, applyHighlightLook: body<unknown>('function applyHighlightLook(', deps), allLooks: () => [look], BUILT_IN_LOOKS: [look], highlightSample: () => null, sameDrawing: () => ({ left: () => false }),
      ask: async () => { doc.edit('delete', () => doc.removeAtom(a)); return { look: '0' }; },
    })();
    expect(doc.atoms.get(b)!.highlight).toBeUndefined();
  });
});
