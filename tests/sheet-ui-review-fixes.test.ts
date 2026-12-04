// @vitest-environment jsdom
//
// Regression tests for spreadsheet UI and workbook review fixes (items 1–20):
// Series dialog, formula bar pointing, sheet edge bounds, validation drop-down quoting,
// Get Data lazy Navigator & Change Source staging, wildcard structure panel, delayed & multi-cell
// paste, Ctrl+Enter unchanged fill, Copy as SMILES ordering/hidden rows, print preview Positions
// caching, sanitized colour swatches, merged cell navigation, negative marker sizes, PivotTable
// Grand Totals convention, conditional-format preview isolation, split-pane cellRect bounds,
// post-await filter sheet check, and quote escaping in property column formulas.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Contents } from '../src/model';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { MAX_ROWS, MAX_COLS, SHIFT_OFF_SHEET, fitsOnSheet } from '../src/sheet/refs';
import { DEFAULT_ROW_H } from '../src/sheet/layout';
import { CellError, readTyped } from '../src/sheet/values';
import { dateSerial } from '../src/sheet/dates';
import { fillSeries, textToColumnsRange } from '../src/sheet/data-tools';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { placeProblem, writePivot } from '../src/sheet/pivot-sheet';
import { sizeProblem } from '../src/sheet/query-sheet';
import { propertyValue, type MolProps } from '../src/sheet/properties';
import { chartFromRange } from '../src/sheet/chart';
import { drawMarker } from '../src/render/chart-draw';
import { asInput } from '../src/ui/sheet-validation-ui';
import { SheetQueries, bookTable, runQuery } from '../src/ui/sheet-query-ui';
import { SheetPivots } from '../src/ui/sheet-pivot-ui';
import { printSheet } from '../src/ui/sheet-print';
import { ToolWindow } from '../src/ui/tool-window';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { rig, stubBrowser } from './review-batch12-harness';

const files = vi.hoisted(() => ({ next: [] as { name: string; bytes: Uint8Array }[] }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  openBytesDialog: async () => {
    const f = files.next.shift();
    return f ? { name: f.name, bytes: f.bytes, ref: { kind: 'none' } } : null;
  },
}));

const asked = vi.hoisted(() => ({ next: [] as (Record<string, string> | null)[] }));
vi.mock('../src/ui/ask', async (orig) => {
  const m = await orig<typeof import('../src/ui/ask')>();
  return {
    ...m,
    ask: async (...a: Parameters<typeof m.ask>) => (asked.next.length ? asked.next.shift()! : m.ask(...a)),
  };
});

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const bytesOf = (text: string) => new TextEncoder().encode(text);
const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const sampleDrawing = (text = 'C'): Contents => ({
  atoms: [], bonds: [], arrows: [], shapes: [],
  captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text }] }],
});

beforeEach(() => {
  stubBrowser();
  files.next = [];
  asked.next = [];
});
afterEach(() => {
  ToolWindow.open?.close();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('1. Series dialog: empty step and date stop values', () => {
  it('rejects an empty step instead of filling 10,000 identical cells', () => {
    const { mode, wb, priv } = rig();
    wb.edit('t', () => wb.sheet.setInput(0, 0, '1'));
    mode.view.selectCell(0, 0);
    priv.data.series();
    const dlg = document.querySelector('dialog.sd-series') as HTMLDialogElement;
    const field = (label: string) => [...dlg.querySelectorAll('label.ask-row')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('input')!;
    field('Step value').value = '';
    field('Stop value').value = '10';
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const problem = dlg.querySelector<HTMLElement>('.dv-problem')!;
    expect(problem.hidden).toBe(false);
    expect(problem.textContent).toMatch(/step value/i);
    expect(wb.sheet.lastRow).toBe(0);
    dlg.close();
    // open-ended fillSeries with step 0 also stops without filling 10,000 cells
    expect(fillSeries(wb.sheet, { r1: 0, c1: 0, r2: 0, c2: 0 }, { by: 'cols', type: 'linear', step: 0, stop: 10 })).toBe(0);
  });

  it('accepts a date string as the stop value', () => {
    const { mode, wb, priv } = rig();
    wb.edit('t', () => wb.sheet.setInput(0, 0, '2026-01-29'));
    mode.view.selectCell(0, 0);
    priv.data.series();
    const dlg = document.querySelector('dialog.sd-series') as HTMLDialogElement;
    const dateRadio = dlg.querySelector<HTMLInputElement>('input[name="sd-type"][value="date"]')!;
    dateRadio.checked = true;
    dateRadio.dispatchEvent(new Event('change'));
    const field = (label: string) => [...dlg.querySelectorAll('label.ask-row')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('input')!;
    field('Step value').value = '1';
    field('Stop value').value = '2026-01-31';
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(wb.sheet.value(0, 0)).toBe(dateSerial(2026, 1, 29));
    expect(wb.sheet.value(1, 0)).toBe(dateSerial(2026, 1, 30));
    expect(wb.sheet.value(2, 0)).toBe(dateSerial(2026, 1, 31));
    expect(wb.sheet.lastRow).toBe(2);
  });
});

describe('2. Formula bar typing syncs RichInput caret for cell pointing', () => {
  it('reports pointing() true after typing =SUM( in the formula bar', () => {
    const { mode, priv } = rig();
    mode.view.selectCell(0, 1);
    const bar = priv.bar as HTMLTextAreaElement;
    bar.dispatchEvent(new Event('focus'));
    bar.value = '=SUM(';
    bar.setSelectionRange(5, 5);
    bar.dispatchEvent(new Event('input'));
    expect(mode.view.input.selectionStart).toBe(5);
    expect((mode.view as unknown as { pointing(): boolean }).pointing()).toBe(true);
  });
});

describe('3. Commands refuse writes past the sheet edge instead of wrapping', () => {
  it('bounds-checks Sheet.setCell/cell/value and fitsOnSheet', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => {
      s.setInput(1, 0, 'keep');
      s.setCell(0, MAX_COLS, { input: 'wrapped' });
      s.setCell(MAX_ROWS, 0, { input: 'below' });
    });
    expect(s.value(1, 0)).toBe('keep');
    expect(s.cell(0, MAX_COLS)).toBeUndefined();
    expect(s.value(0, MAX_COLS)).toBeNull();
    expect(fitsOnSheet({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 })).toBe(true);
    expect(fitsOnSheet({ r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS })).toBe(false);
    expect(fitsOnSheet({ r1: MAX_ROWS - 1, c1: 0, r2: MAX_ROWS, c2: 0 })).toBe(false);
  });

  it('refuses Analysis, Pivot, Text to Columns, fitToCells, Insert Data, Structure from Name, Property columns, and Query load past the edge', async () => {
    const { mode, wb, flashes, priv } = rig(['Sheet1'], { toStructure: async () => ({ contents: sampleDrawing() }) });
    const s = wb.sheet;
    wb.edit('seed', () => { s.setInput(1, 0, 'keep'); });

    // Analysis write
    const analysisErr = priv.analysis.write({ cells: [['A', 'B']], styles: [] }, { sheet: s, at: { row: 0, col: MAX_COLS - 1 } }, 'Test');
    expect(typeof analysisErr).toBe('string');
    expect(s.value(1, 0)).toBe('keep');

    // Pivot placeProblem
    const pt: PivotTable = {
      id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$2', at: { row: 0, col: MAX_COLS - 1 },
      rows: [], cols: [], values: [], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    expect(placeProblem(s, pt, { r1: 0, c1: MAX_COLS - 1, r2: 2, c2: MAX_COLS })).toMatch(/does not fit/i);

    // Text to Columns range
    wb.edit('ttc', () => s.setInput(0, MAX_COLS - 1, 'a,b'));
    const ttcRange = textToColumnsRange(s, { r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 }, { mode: 'delimited', delimiters: ',' }, { row: 0, col: MAX_COLS - 1 });
    expect(ttcRange && fitsOnSheet(ttcRange)).toBe(false);

    // fitToCells
    wb.edit('chart', () => {
      s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); s.setInput(0, 1, '2'); s.setInput(1, 1, '4');
      s.setCharts([chartFromRange(s, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'scatter')]);
    });
    mode.view.pickChart(s.charts[0].id);
    asked.next.push({ at: 'XFD1' });
    await priv.charts.fitToCells(0);
    expect(flashes.at(-1)).toMatch(/do not fit/i);
    expect(s.value(1, 0)).toBe(2);

    // Insert Data (compound at last column)
    wb.edit('cmp', () => s.setCompound(0, MAX_COLS - 1, { cid: 702, name: 'Ethanol', fields: { Name: 'Ethanol', Formula: 'C2H6O' } }));
    mode.view.selectCell(0, MAX_COLS - 1);
    flashes.length = 0;
    priv.compounds.insertData('Formula');
    expect(flashes.at(-1)).toBe(SHIFT_OFF_SHEET);

    // Structure from Name at last column
    wb.edit('nm', () => { s.setCompound(0, MAX_COLS - 1, undefined); s.setInput(0, MAX_COLS - 1, 'ethanol'); });
    mode.view.selectCell(0, MAX_COLS - 1);
    flashes.length = 0;
    await priv.structureFromName();
    expect(flashes.at(-1)).toBe(SHIFT_OFF_SHEET);

    // Property columns at last column
    wb.edit('st', () => s.setStructure(0, MAX_COLS - 1, sampleDrawing()));
    flashes.length = 0;
    priv.insertPropertyColumns(s, MAX_COLS - 1, [{ name: 'MW' }], { r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 });
    expect(flashes.at(-1)).toBe(SHIFT_OFF_SHEET);

    // Query load on new-sheet branch
    expect(sizeProblem({ r1: 0, c1: 0, r2: 1, c2: MAX_COLS })).toMatch(/more columns/i);
    const wideCols = Array.from({ length: MAX_COLS + 1 }, (_, i) => `C${i}`);
    const loadErr = await priv.queries.load({ id: 1, name: 'Wide', source: { kind: 'text', file: 'w.csv', delimiter: ',' }, steps: [], table: null }, { cols: wideCols, types: wideCols.map(() => 'any'), rows: [] }, true, 'default');
    expect(loadErr).toMatch(/more columns/i);
  });
});

describe('4. Validation drop-down asInput quotes error codes and leading apostrophes', () => {
  it('preserves #N/A and leading apostrophe text', () => {
    expect(asInput('#N/A')).toBe("'#N/A");
    expect(readTyped(asInput('#N/A')).value).toBe('#N/A');
    expect(asInput('#DIV/0!')).toBe("'#DIV/0!");
    expect(asInput("'note")).toBe("''note");
    expect(readTyped(asInput("'note")).value).toBe("'note");
    expect(asInput('42')).toBe('42');
  });
});

describe('5. Get Data Navigator builds tables lazily and caps previews to 20 rows', () => {
  it('caps sparse sheet preview in bookTable and does not materialize unviewed Navigator items', () => {
    const wb = new Workbook(['Sparse']);
    wb.build(() => {
      wb.sheet.setInput(0, 0, 'head');
      wb.sheet.setInput(50000, 500, 'far');
    });
    const preview = bookTable(wb, 'sheet:Sparse', 20, 100);
    expect(preview.table.rows.length).toBeLessThanOrEqual(20);
    expect(preview.table.cols.length).toBeLessThanOrEqual(100);

    const { priv } = rig();
    let secondBuilt = 0;
    const nav = priv.queries.navigator('Navigator', [
      { id: '1', label: 'First', table: () => ({ cols: ['A'], types: ['any'], rows: [[1]] }) },
      { id: '2', label: 'Second', table: () => { secondBuilt++; return { cols: ['B'], types: ['any'], rows: [[2]] }; } },
    ]);
    expect(secondBuilt).toBe(0);
    const secondBtn = [...ToolWindow.open!.d.querySelectorAll<HTMLButtonElement>('.qn-list button')][1];
    secondBtn.click();
    expect(secondBuilt).toBe(1);
    ToolWindow.open!.close();
    return nav;
  });
});

describe('6. Structure side panel omits formula and mass rows for wildcard (*) structures', () => {
  // Ethanol: PubChem CID 702 — formula C2H6O, molecular weight 46.07 g/mol, monoisotopic mass 46.0419 u.
  const ethanol: MolProps = {
    formula: 'C2H6O', mw: 46.07, exact: 46.0419, charge: 0, smiles: 'CCO',
    inchikey: 'LFQSCWFLJHTTHZ-UHFFFAOYSA-N', clogp: -0.0, tpsa: 20.2, hbd: 1, hba: 1, rotb: 0,
  };
  const wildcard: MolProps = { ...ethanol, smiles: '*CC', unknownAtoms: true };

  it('skips Formula, MW, Exact mass and HRMS rows for unknownAtoms and still shows them for ethanol', () => {
    const { priv } = rig();
    const st = makeStructure(sampleDrawing());
    vi.spyOn(priv.chem, 'structure').mockReturnValue(wildcard);
    const box = priv.structureTable(st, 0) as HTMLElement;
    const labels = [...box.querySelectorAll('th')].map((th) => th.textContent);
    expect(labels).not.toContain('Formula');
    expect(labels).not.toContain('MW');
    expect(labels).not.toContain('Exact mass');
    expect(labels).not.toContain('[M+H]+ m/z');
    expect(labels).toContain('SMILES');
    expect(box.textContent).toMatch(/wildcard/i);
    expect(propertyValue('MW', wildcard)).toBeInstanceOf(CellError);
    expect(propertyValue('FORMULA', wildcard)).toBeInstanceOf(CellError);
    expect(propertyValue('EXACTMASS', wildcard)).toBeInstanceOf(CellError);
    expect(propertyValue('HRMS', wildcard, ['[M+H]+'])).toBeInstanceOf(CellError);

    vi.spyOn(priv.chem, 'structure').mockReturnValue(ethanol);
    const okBox = priv.structureTable(st, 0) as HTMLElement;
    const okLabels = [...okBox.querySelectorAll('th')].map((th) => th.textContent);
    expect(okLabels).toContain('Formula');
    expect(okLabels).toContain('MW');
    expect(okLabels).toContain('Exact mass');
    expect(okLabels).toContain('[M+H]+ m/z');
  });
});

describe('7. Change Source stages file bytes until OK', () => {
  it('keeps the original cached file bytes when the Query Editor is canceled', async () => {
    const { wb, priv } = rig();
    const queries = priv.queries as SheetQueries;
    files.next.push({ name: 'data.csv', bytes: bytesOf('Entry,Yield\n1,10\n') });
    await queries.fromText();
    ToolWindow.open!.d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await wait(20);
    const q = wb.queries[0];
    expect(q).toBeDefined();

    // Reopen editor, Change Source to a same-named file with different contents, then Cancel
    queries.editor(q, null, false);
    await wait(20);
    files.next.push({ name: 'data.csv', bytes: bytesOf('Entry,Yield\n1,99\n') });
    const changeBtn = [...ToolWindow.open!.d.querySelectorAll('button')].find((b) => b.textContent === 'Change Source…')!;
    changeBtn.click();
    await wait(20);
    ToolWindow.open!.close();

    // Refreshing must still read the original 10, not the canceled 99
    const afterCancel = await runQuery(q, wb);
    expect(afterCancel.rows[0][1]).toBe(10);
  });
});

describe('8. Delayed paste writes to the captured sheet and cell', () => {
  it('writes to Sheet1!B2 even after switching to Sheet2!E5 during clipboard await', async () => {
    let resolveClip!: (v: { text: string }) => void;
    const clip = new Promise<{ text: string }>((r) => { resolveClip = r; });
    const { mode, wb } = rig(['Sheet1', 'Sheet2'], { readCells: () => clip });
    mode.view.selectCell(1, 1);
    const pasting = mode.paste(null);
    mode.view.goSheet(1);
    mode.view.selectCell(4, 4);
    resolveClip({ text: 'hello' });
    await pasting;
    expect(wb.sheets[0].value(1, 1)).toBe('hello');
    expect(wb.sheets[1].value(4, 4)).toBeNull();
  });
});

describe('9. Paste of a block equal to the selection anchors at top-left', () => {
  it('pastes 2x2 into C4:D5 when active cell is bottom-right D5', async () => {
    const { mode, wb } = rig(['Sheet1'], { readCells: async () => ({ text: '1\t2\n3\t4' }) });
    mode.view.select({ r1: 3, c1: 2, r2: 4, c2: 3 }, { r: 4, c: 3 }, { r: 4, c: 3 });
    await mode.paste(null);
    expect(wb.sheet.value(3, 2)).toBe(1);
    expect(wb.sheet.value(3, 3)).toBe(2);
    expect(wb.sheet.value(4, 2)).toBe(3);
    expect(wb.sheet.value(4, 3)).toBe(4);
    expect(wb.sheet.value(4, 4)).toBeNull();
    expect(wb.sheet.value(5, 3)).toBeNull();
  });
});

describe('10. Ctrl+Enter fills multi-cell selection when active cell text is unchanged', () => {
  it('fills A1:A3 after F2 then Ctrl+Enter with no edit', () => {
    const { mode, wb } = rig();
    wb.edit('t', () => wb.sheet.setInput(0, 0, '42'));
    mode.view.select({ r1: 0, c1: 0, r2: 2, c2: 0 }, { r: 0, c: 0 });
    mode.view.editCell();
    mode.view.commitEdit(0, 0, true);
    expect([0, 1, 2].map((r) => wb.sheet.value(r, 0))).toEqual([42, 42, 42]);
  });
});

describe('11. Copy as SMILES sorts sparse ranges in row-major order and skips hidden rows', () => {
  it('orders structures by row/col and omits hidden rows', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('s', () => {
      // insert out of row order on a sparse range (span 40 > 3*2)
      s.setStructure(10, 0, sampleDrawing('CCC'));
      s.setStructure(5, 0, sampleDrawing('CC'));
      s.setStructure(0, 0, sampleDrawing('C'));
      s.setRowHidden(5, true);
    });
    vi.spyOn(priv.chem, 'structure').mockImplementation((st: unknown) => ({
      smiles: (st as { contents: { captions: { runs: { text: string }[] }[] } }).contents.captions[0].runs[0].text,
    }));
    mode.view.select({ r1: 0, c1: 0, r2: 19, c2: 1 }, { r: 0, c: 0 });
    expect(await mode.copySmiles()).toBe('C\nCCC');
  });
});

describe('12. Print preview shares Positions cache across pages', () => {
  it('does not rescan row 0 once per page', () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { for (let r = 0; r < 600; r++) wb.sheet.setInput(r, 0, String(r)); });
    const calls = new Map<number, number>();
    const printed = printSheet(wb, wb.sheet, {
      cellHtml: () => ({ attrs: '', body: '' }),
      rowHeight: (r) => { calls.set(r, (calls.get(r) ?? 0) + 1); return 20; },
    }, { file: 'test.xlsx' });
    expect(printed).not.toBeNull();
    expect(printed!.pages.length).toBeGreaterThanOrEqual(10);
    expect(calls.get(0)!).toBeLessThan(printed!.pages.length);
  });
});

describe('13. Ribbon swatches sanitize colours with safeColor', () => {
  it('rejects CSS url() values from cell styles', () => {
    const { wb, priv } = rig();
    wb.edit('s', () => wb.sheet.setCell(0, 0, { input: 'x', style: { fill: 'url(https://example.org/a.png)', color: 'url(https://example.org/b.png)' } }));
    priv.showRibbonState();
    const fillSw = priv.ribbon.querySelector('[data-sh=fill-colour] .sw') as HTMLElement;
    const textSw = priv.ribbon.querySelector('[data-sh=text-colour] .sw') as HTMLElement;
    expect(fillSw.style.background).not.toContain('url(');
    expect(textSw.style.background).not.toContain('url(');
  });
});

describe('14. moveWithin and moveAcrossAreas skip merge interiors', () => {
  it('skips interior cells of a merged block on Enter and Tab', () => {
    const { mode, wb } = rig();
    const s = wb.sheet;
    wb.edit('m', () => s.merge({ r1: 0, c1: 0, r2: 1, c2: 1 }));
    mode.view.select({ r1: 0, c1: 0, r2: 2, c2: 2 }, { r: 0, c: 0 });
    const mv = (dr: number, dc: number) => (mode.view as unknown as { moveWithin(a: number, b: number): void }).moveWithin(dr, dc);
    mv(1, 0);
    expect(mode.view.sel.active).toEqual({ r: 2, c: 0 });
    mv(1, 0);
    expect(mode.view.sel.active).toEqual({ r: 2, c: 1 });
    mode.view.select({ r1: 0, c1: 0, r2: 2, c2: 2 }, { r: 0, c: 0 });
    mv(0, 1);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 2 });
    // multi-area selection with a merged block
    mode.view.selectAreas([{ r1: 0, c1: 0, r2: 1, c2: 1 }, { r1: 0, c1: 2, r2: 1, c2: 2 }], { r: 0, c: 0 });
    mv(1, 0);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 2 });
  });
});

describe('15. Negative marker size is clamped in UI and ignored in drawMarker', () => {
  it('does not call ctx.arc with a negative radius and clamps marker size in panel', () => {
    const ctx = {
      beginPath: vi.fn(),
      arc: vi.fn((_x: number, _y: number, r: number) => { if (r < 0) throw new DOMException('negative radius', 'IndexSizeError'); }),
      fill: vi.fn(),
      fillStyle: '',
    };
    expect(() => drawMarker(ctx as never, 'circle', 10, 10, -5, '#000')).not.toThrow();
    expect(ctx.arc).not.toHaveBeenCalled();

    const { mode, wb, priv } = rig();
    wb.edit('c', () => {
      wb.sheet.setInput(0, 0, '1'); wb.sheet.setInput(1, 0, '2');
      wb.sheet.setInput(0, 1, '3'); wb.sheet.setInput(1, 1, '4');
      wb.sheet.setCharts([chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'scatter')]);
    });
    mode.view.pickChart(wb.sheet.charts[0].id);
    const els = priv.charts.panel(wb.sheet.charts[0]) as HTMLElement[];
    const markerRow = els.find((e) => e.textContent?.includes('Markers'))!;
    const sizeInput = markerRow.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(sizeInput.min).toBe('0');
    sizeInput.value = '-4';
    sizeInput.dispatchEvent(new Event('change'));
    expect(wb.sheet.charts[0].series[0].markerSize).toBe(0);
  });
});

describe('16. PivotTable Grand Totals match Excel convention in both Fields pane and menu', () => {
  it('keeps Grand Totals for Rows checked after choosing On for Rows Only in the menu', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    const data = [['Catalyst', 'Solvent', 'Yield'], ['Pd', 'THF', '80'], ['Ni', 'DMF', '60']];
    wb.edit('d', () => data.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const pt0: PivotTable = {
      id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$C$3', at: { row: 0, col: 5 },
      rows: ['Catalyst'], cols: ['Solvent'], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {},
      layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    wb.edit('p', () => writePivot(s, pt0));
    mode.view.selectCell(0, 5);
    const pivots = priv.pivots as SheetPivots;
    pivots.fieldsWindow(s, pt0.id);
    pivots.grandMenu(0, 0);
    const menuBtn = [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent === 'On for Rows Only')!;
    menuBtn.click();
    await wait(20);
    expect(s.pivots[0].grandCols).toBe(true);
    expect(s.pivots[0].grandRows).toBe(false);
    const checkOf = (label: string) => [...ToolWindow.open!.d.querySelectorAll('label.ask-check')].find((l) => l.querySelector('span')?.textContent?.startsWith(label))!.querySelector('input')!;
    expect(checkOf('Grand Totals for Rows').checked).toBe(true);
    expect(checkOf('Grand Totals for Columns').checked).toBe(false);
  });
});

describe('17. Live conditional-format preview does not mutate condFormats', () => {
  it('shows the preview look without adding {id:-1} to condFormats or saved xlsx', async () => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '10'); });
    priv.formatting.tryOut({ kind: 'cell', op: 'gt', a: 5, look: { fill: '#ff0000' } }, [{ r1: 0, c1: 0, r2: 1, c2: 0 }]);
    expect(s.condLook(1, 0)?.fill).toBe('#ff0000');
    expect(s.condFormats).toEqual([]);
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    expect(book.sheets[0].condFormats).toEqual([]);
    priv.formatting.tryOut(null);
    expect(s.condLook(1, 0)).toBeUndefined();
  });
});

describe('18. cellRect checks right and bottom bounds in split panes', () => {
  it('returns the upper-pane rect when a row is visible there and below the lower pane', () => {
    const { mode, wb } = rig();
    const s = wb.sheet;
    wb.edit('sp', () => s.setSplit({ rows: 5, cols: 0 }));
    (mode.view as unknown as { paneScroll: WeakMap<object, { top: number; left: number }> }).paneScroll.set(s, { top: 100 * DEFAULT_ROW_H, left: 0 });
    const rect = mode.view.cellRect(100, 0);
    expect(rect).not.toBeNull();
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    expect(rect!.y).toBeLessThan(200);
    expect(mode.view.cellRect(500, 0)).toBeNull();
  });
});

describe('19. setCondition checks sheet is still shown after awaiting chem.settled()', () => {
  it('returns cleanly without throwing when switched to a non-sheet tab during await', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('f', () => {
      s.setInput(0, 0, 'Val'); s.setInput(1, 0, '10');
      s.setFilter({ range: { r1: 0, c1: 0, r2: 1, c2: 0 }, conditions: {} });
    });
    let done!: () => void;
    vi.spyOn(priv.chem, 'settled').mockImplementation(() => new Promise<void>((r) => { done = r; }));
    const p = priv.setCondition(0, { kind: 'compare', op: '>', value: 5 });
    mode.show(null);
    done();
    await expect(p).resolves.toBeUndefined();
  });
});

describe('20. Insert Property Columns escapes quotes in the typed adduct', () => {
  it('doubles quotes in the HRMS adduct so the generated formula is valid', () => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('s', () => s.setStructure(0, 0, sampleDrawing()));
    priv.insertPropertyColumns(s, 0, [{ name: 'HRMS', adduct: '[M+"Na"]+' }], { r1: 0, c1: 0, r2: 0, c2: 0 });
    const f = s.colDefs.get(1)?.formula;
    expect(f).toBe('=HRMS(A1,"[M+""Na""]+")');
    expect(wb.formulaProblem(f!)).toBeNull();
  });
});
