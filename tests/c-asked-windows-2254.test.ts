// @vitest-environment jsdom
//
// Windows answered after another sheet, drawing or selection came up (coordinators #2254): what they were asked for is
// done where they were asked. No chemistry values.

import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { MAX_COLS } from '../src/sheet/refs';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import type { Sheet } from '../src/sheet/workbook';
import type { PivotTable } from '../src/sheet/pivot';
import { readSource, writePivot } from '../src/sheet/pivot-sheet';
import type { SparklineGroup } from '../src/sheet/sparklines';
import type { Chart } from '../src/sheet/chart';

const asked = vi.hoisted(() => ({ answer: {} as Record<string, string>, during: (): void => {} }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => { asked.during(); return asked.answer; } }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); asked.answer = {}; asked.during = () => {}; });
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

describe('a window of the Spreadsheet answered with another sheet showing', () => {
  it('Row Height sizes the rows of the sheet it was asked for', async () => {
    const { mode, wb, first, second } = two();
    mode.view.select({ r1: 2, c1: 0, r2: 4, c2: MAX_COLS - 1 }, { r: 2, c: 0 });
    asked.answer = { px: '44' };
    await priv(mode).askSize('row');
    expect(wb.active).toBe(1);
    expect([2, 3, 4].map((r) => first.rowHeights.get(r))).toEqual([44, 44, 44]);
    expect(second.rowHeights.size).toBe(0);
    wb.undo();
    expect(first.rowHeights.size).toBe(0);
  });

  it.each([
    ['Scale', { scale: '70' }, 'scaleWindow', { scale: 70 }],
    ['Print Titles', { rows: '$1:$2', cols: '' }, 'printTitles', { titleRows: [0, 1] }],
    ['Header and Footer', { 'h-center': 'Runs' }, 'headerFooter', { header: { center: 'Runs' } }],
    ['Page Setup', { orientation: 'landscape', area: '', rows: '', cols: '', firstPage: '', scale: '100', scaling: 'scale', paper: 'letter' }, 'pageSetupWindow', { orientation: 'landscape' }],
  ])('%s changes the page setup of the sheet it was asked for', async (_name, answer, method, want) => {
    const { mode, wb, first, second } = two();
    asked.answer = new Proxy(answer as Record<string, string>, { get: (t, k) => t[k as string] ?? '' });
    mode.view.select({ r1: 3, c1: 1, r2: 3, c2: 2 }, { r: 3, c: 1 });
    await priv(mode).page[method]();
    expect(first.pageSetup).toMatchObject(want);
    expect(second.pageSetup).toBeFalsy();
    // Undo goes to the sheet that was changed
    priv(mode).undo();
    expect([first.pageSetup ?? null, wb.active, mode.view.sel.range]).toEqual([null, 0, { r1: 3, c1: 1, r2: 3, c2: 2 }]);
  });

  it('says so when that sheet was deleted meanwhile, and changes no other', async () => {
    const { mode, wb, first, second } = two(), said: string[] = [];
    priv(mode).host.flash = (m: string) => said.push(m);
    asked.during = () => { wb.edit('Delete Sheet', () => wb.removeSheet(first)); mode.view.goSheet(0); };
    asked.answer = { scale: '70' };
    await priv(mode).page.scaleWindow();
    expect(second.pageSetup).toBeFalsy();
    expect(said.at(-1)).toMatch(/Scale was not done: its sheet was deleted/);
  });
});

/** Writes a PivotTable on a sheet, in the place of the one with its number. */
const put = (s: Sheet, pt: PivotTable): void => {
  const kept = writePivot(s, pt);
  if (typeof kept === 'string') throw new Error(kept);
  s.pivots = [...s.pivots.filter((p) => p.id !== pt.id), kept];
};

describe('the other windows of the Spreadsheet answered with another sheet showing', () => {
  it.each([['true', 'x'], ['false', 'Column1']])('Format as Table makes the table where it was asked for (headers: %s)', async (header, a1) => {
    const { mode, wb, first, second } = two();
    wb.edit('fill', () => { first.setInput(1, 0, '1'); second.setInput(0, 0, 'stays'); });
    mode.view.select({ r1: 0, c1: 0, r2: 1, c2: 0 }, { r: 0, c: 0 });
    asked.answer = { range: 'A1:A2', header };
    await priv(mode).formatting.formatAsTable('TableStyleMedium2');
    expect([first.tables.length, second.tables.length, first.cell(0, 0)?.input, second.cell(0, 0)?.input]).toEqual([1, 0, a1, 'stays']);
  });

  it.each([
    ['Greater Than', 'highlight', ['gt'], { a: '5', look: '0', range: 'A1:A3' }],
    ['Top 10 Items', 'topBottom', [false, false], { n: '10', look: '0', range: 'A1:A3' }],
    ['Above Average', 'average', [false], { look: '0', range: 'A1:A3' }],
    ['New Rule', 'ruleDialog', [{ kind: 'duplicates', look: {} }], { which: 'dup', fill: '#ffc7ce', color: '#9c0006', range: 'A1:A3' }],
  ])('%s puts its rule on the sheet it was asked for', async (_name, method, args, answer) => {
    const { mode, first, second } = two();
    asked.answer = answer as Record<string, string>;
    await priv(mode).formatting[method](...args);
    expect([first.condFormats.length, second.condFormats.length]).toEqual([1, 0]);
  });

  it('Text Orientation turns the cells that were selected', async () => {
    const { mode, first, second } = two();
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    asked.answer = { deg: '30', stack: 'false' };
    await priv(mode).look.angleWindow(undefined);
    expect([first.styleAt(0, 0)?.rotate, second.styleAt(0, 0)?.rotate]).toEqual([30, undefined]);
  });

  it('a custom limit goes on the sparklines it was asked for', async () => {
    const { mode, wb, first, second } = two();
    wb.edit('sparklines', () => { for (const [k, s] of [first, second].entries()) s.setSparklines([{ id: k + 1, kind: 'line', items: [{ row: 0, col: 0, data: 'A2:C2' }] } as unknown as SparklineGroup]); });
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    asked.answer = { v: '5' };
    await priv(mode).sparks.customLimit('minAxis', 'Minimum');
    expect([first.sparklines[0].minAxis, second.sparklines[0].minAxis]).toEqual([5, undefined]);
  });

  it('Chart Titles changes nothing, and says so, when another sheet than the one of its chart is showing', async () => {
    const { mode, wb, first } = two(), said: string[] = [];
    wb.edit('chart', () => first.setCharts([{ id: 7, kind: 'column', x: {}, y: {}, series: [], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } } as unknown as Chart]));
    mode.view.pickChart(7);
    const charts = priv(mode).charts;
    charts.host.flash = (m: string) => said.push(m);
    asked.answer = { title: 'Yields', titleBold: 'false', titleItalic: 'false', x: '', y: '' };
    await charts.titles();
    expect(first.charts[0].title).toBeUndefined();
    expect(said).toEqual(['Chart Titles was not done: another sheet is showing now.']);
  });
});

describe('a PivotTable question answered with something else showing', () => {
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

  it('Value Field Settings changes the PivotTable it was opened for, not another the Fields window is on by then', async () => {
    const { ui, wb, first, second, pt } = pivoted();
    wb.edit('another', () => put(second, { ...pt, id: 2, name: 'PivotTable2', last: undefined, at: { row: 0, col: 0 } }));
    ui.fieldsOf = { sheet: first, id: 1 };
    asked.during = () => { ui.fieldsOf = { sheet: second, id: 2 }; };
    asked.answer = { name: 'Mean', fn: 'average', show: 'normal', fmt: '' };
    await ui.valueSettings(0);
    await Promise.resolve();
    expect(first.pivots[0].values[0].fn).toBe('average');
    expect(second.pivots[0].values[0].fn).toBe('sum');
  });

  it.each([['Value Field Settings', 'valueSettings'], ['Filter Items', 'filterItems']])('%s changes nothing, and says so, when the PivotTable was changed under it', async (_name, method) => {
    const { ui, wb, first, pt, said } = pivoted();
    ui.fieldsOf = { sheet: first, id: 1 };
    // (its one value field gives way to another, which is not the one the window is about)
    asked.during = () => wb.edit('changed', () => put(first, { ...first.pivots[0], values: [{ field: 'Base', fn: 'count' }] }));
    asked.answer = { name: 'Mean', fn: 'average', show: 'normal', fmt: '', i0: 'true', i1: 'false' };
    await (method === 'valueSettings' ? ui.valueSettings(0) : ui.filterItems('Catalyst', readSource(wb, pt, first)));
    await Promise.resolve();
    expect([first.pivots[0].values, first.pivots[0].hidden]).toEqual([[{ field: 'Base', fn: 'count' }], {}]);
    expect(said.at(-1)).toMatch(/was not done: the PivotTable was changed or closed meanwhile/);
  });

  it('Replace the cells? covers no more cells than it asked about', async () => {
    const { ui, wb, first, pt, said } = pivoted();
    wb.edit('in the way', () => { first.setInput(4, 5, 'asked'); first.setInput(6, 5, 'not asked'); });
    wb.edit('longer source', () => { first.setInput(3, 0, 'Pd'); first.setInput(3, 1, 'KOtBu'); first.setInput(3, 2, '10'); });
    const longer = { ...pt, rows: ['Catalyst', 'Base'], source: pt.source.replace('$C$3', '$C$4') };
    // (one more base in the source while the question is open: the report is a row longer)
    asked.during = () => wb.edit('source', () => first.setInput(3, 1, 'Cs2CO3'));
    expect(await ui.apply(first, longer, 'Add Field')).toBe(false);
    expect([first.cell(4, 5)?.input, first.cell(6, 5)?.input]).toEqual(['asked', 'not asked']);
    expect(said.at(-1)).toMatch(/the report now takes other cells/);
  });

  it('Replace the cells? writes nothing over a PivotTable changed in the meantime', async () => {
    const { ui, wb, first, pt, said } = pivoted();
    wb.edit('in the way', () => first.setInput(4, 5, 'kept'));
    asked.during = () => wb.edit('changed', () => put(first, { ...first.pivots[0], grandRows: false }));
    expect(await ui.apply(first, { ...pt, rows: ['Catalyst', 'Base'] }, 'Add Field')).toBe(false);
    expect(first.pivots[0].grandRows).toBe(false);
    expect(first.cell(4, 5)?.input).toBe('kept');
    expect(said.at(-1)).toMatch(/Add Field was not done: the PivotTable was changed meanwhile/);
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

describe('a window of the Canvas answered with something else selected or showing', () => {
  it('Highlight Style goes on what was selected when it was asked for', async () => {
    const doc = new Doc(), [a, b] = doc.edit('b', () => [doc.addAtom(100, 100).id, doc.addAtom(200, 100).id]);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    document.body.append(host); host.append(scene, overlay);
    const editor = new Editor(doc, new Renderer(scene, overlay), host);
    editor.paused = true;
    editor.sel.atoms.add(a);
    const look = { name: 'Fill', colour: '#ffee00', style: {} };
    const deps: Record<string, unknown> = { doc, editor, flash: () => {}, tidyStyle: (x: unknown) => x, highlightColour: '#00ff00', highlightStyle: null, anyHighlight: () => false };
    const apply = body<(...x: unknown[]) => void>('function applyHighlightLook(', deps);
    await body<() => Promise<void>>('async function chooseHighlightLook(', {
      ...deps, applyHighlightLook: apply, allLooks: () => [look], BUILT_IN_LOOKS: [look], highlightSample: () => null, sameDrawing: () => ({ left: () => false }),
      ask: async () => { editor.sel.atoms.clear(); editor.sel.atoms.add(b); return { look: '0' }; },
    })();
    expect(doc.atoms.get(a)!.highlight).toBe('#ffee00');
    expect(doc.atoms.get(b)!.highlight).toBeUndefined();
  });

  it.each([[true], [false]])('the methyl style chosen in Settings leaves the methyls alone when told no atoms (%s)', (none) => {
    const doc = new Doc(), ends = doc.edit('chain', () => { const [a, b, c] = [100, 120, 140].map((x, i) => doc.addAtom(x, 100 + 8 * (i % 2)).id); doc.addBond(a, b); doc.addBond(b, c); return [a, c]; });
    doc.edit('Me', () => ends.forEach((id) => { doc.atoms.get(id)!.label = 'Me'; }));
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    document.body.append(host); host.append(scene, overlay);
    const editor = new Editor(doc, new Renderer(scene, overlay), host);
    editor.paused = true;
    body<(s: string, on?: number[]) => void>('function chooseMethylStyle(', { editor, tickMethylStyle: () => {}, storeSettings: () => {}, flash: () => {} })('CH3', none ? [] : undefined);
    expect(ends.map((id) => doc.atoms.get(id)!.label === 'Me')).toEqual([none, none]);
    expect(editor.options.methylStyle).toBe('CH3');
  });

  it.each([['rotateDialog', { angle: '30', dir: 'cw' }], ['scaleDialog', { pct: '200' }]])('%s does nothing to what was selected meanwhile, and says so', async (name, answer) => {
    const sel = { atoms: new Set([1]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }, did = vi.fn(), said: string[] = [], flash = (m: string) => said.push(m);
    const editor = { sel, hasSelection: () => true, selectionBondLength: () => 0, rotateBy: did, scaleSelection: did };
    const sameSelection = body<(what?: string) => object>('function sameSelection(', { editor, flash });
    const run = (change: () => void) => body<() => Promise<void>>(`async function ${name}(`, { editor, flash, sameSelection, sameDrawing: () => ({ left: () => false }), lastTurn: {}, scaleFactor: () => 2, WHY: {}, ask: async () => { change(); return answer; } })();
    await run(() => {});
    expect([did.mock.calls.length, said]).toEqual([1, []]);
    await run(() => { sel.atoms = new Set([2]); });
    expect(did).toHaveBeenCalledTimes(1);
    expect(said).toEqual([expect.stringMatching(/was not done: the selection changed in the meantime/)]);
  });

  it('Batch Convert draws in the style of the drawing it was asked in', async () => {
    const doc = { style: { bondLength: 14.4 } }, seen: unknown[] = [];
    await body<() => Promise<void>>('async function batchConvert(', {
      doc, isTauri: () => false, iPadApp: false, chem: { ready: true }, batchChoices: {}, BATCH_FORMATS: [], BATCH_INPUTS: [], flash: () => {}, sdProgress: () => {}, endSdProgress: () => {}, showError: async () => {}, engineDownText: () => '',
      openManyBytesDialog: async () => [{ name: 'a.mol', bytes: new Uint8Array([1]) }], ask: async () => { doc.style = { bondLength: 30 }; return { format: 'cdxml', dpi: '300' }; },
      readBatchFile: async (_n: string, _b: unknown, deps: { style: unknown }) => { seen.push(deps.style); throw new Error('stop'); },
      saveCopy: async (_n: string, _t: unknown, write: (t: unknown) => unknown) => write({ ref: {}, name: 'a.zip' }), withExtension: (n: string) => n, batchSummary: () => ({ text: '' }), addQueryCounts: () => {}, queryNotes: () => [],
    })();
    expect(seen).toEqual([{ bondLength: 14.4 }]);
  });
});
