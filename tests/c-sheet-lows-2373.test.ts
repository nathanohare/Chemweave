// @vitest-environment jsdom
//
// Small spreadsheet faults (coordinators #2373): rows an Advanced Filter left out, a cut given up while a paste's question is open,
// and a mouse wheel that counts in pages. The numbers are made up, not chemistry.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Contents } from '../src/model';
import { Editor } from '../src/editor/editor';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { applyAdvancedFilter } from '../src/sheet/data-tools';
import type { Range } from '../src/sheet/refs';
import { applyView, captureView } from '../src/sheet/views';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const marks = (s: Sheet) => [...s.hiddenRows].sort(([a], [b]) => a - b);
/** A list of 1 to 5 under a heading in column A, its criteria (3 or more) in column C, and a SUBTOTAL(9) in E1. */
function list(filter = true): { wb: Workbook; s: Sheet } {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('fill', () => { ['mL', '1', '2', '3', '4', '5'].forEach((t, r) => s.setInput(r, 0, t)); s.setInput(0, 2, 'mL'); s.setInput(1, 2, '>=3'); s.setInput(0, 4, '=SUBTOTAL(9,A2:A6)'); });
  if (filter) wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 0), criteria: R(0, 2, 1, 2) } as never); });
  return { wb, s };
}
/** The file with its text changed, as another program writes it. */
function foreign(bytes: Uint8Array, change: (path: string, xml: string) => string): Uint8Array {
  const files = unzipSync(bytes);
  for (const p of Object.keys(files)) {
    if (/\.(?:xml|rels)$/.test(p)) files[p] = strToU8(change(p, strFromU8(files[p])));
  }
  return zipSync(files);
}

describe('rows an Advanced Filter left out', () => {
  it('open as filtered from a file of Excel, so SUBTOTAL passes over them, and are saved so', async () => {
    const { wb, s } = list(false);
    wb.edit('Hide', () => { s.setRowHidden(1, true); s.setRowHidden(2, true); s.setRowHidden(8, true); });
    const saved = foreign(await writeXlsx(wb, {} as never), (p, xml) => (p === 'xl/worksheets/sheet1.xml' ? xml.replace(/(<worksheet[^>]*>)(?:<sheetPr[^>]*\/>)?/, '$1<sheetPr filterMode="1"/>')
      : p === 'xl/workbook.xml' ? xml.replace(/<definedNames>.*<\/definedNames>/s, '').replace('</sheets>', '</sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Sheet1!$A$1:$A$6</definedName></definedNames>') : xml));
    const { book } = await readXlsx(saved);
    expect(marks(book.sheet)).toEqual([[1, 'filter'], [2, 'filter'], [8, true]]);
    expect(book.sheet.value(0, 4)).toBe(12);
    const again = unzipSync(await writeXlsx(book, {} as never));
    expect(strFromU8(again['xl/worksheets/sheet1.xml'])).toContain('filterMode="1"');
  });
  it('are Excel\'s newest ones in a file saved here with others', async () => {
    const { wb } = list();
    const saved = foreign(await writeXlsx(wb, {} as never), (p, xml) => (p === 'xl/worksheets/sheet1.xml' ? xml.replace(/<row [^>]*>/g, (t) => {
      const shown = t.replace(/ hidden="1"/, '');
      return / r="[56]"/.test(t) ? shown.replace('<row', '<row hidden="1"') : shown;
    }) : p === 'xl/workbook.xml' ? xml.replace(/<definedNames>.*<\/definedNames>/s, '').replace('</sheets>', '</sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Sheet1!$A:$A</definedName></definedNames>') : xml));
    const { book } = await readXlsx(saved);
    expect(marks(book.sheet)).toEqual([[4, 'filter'], [5, 'filter']]);
    // (1 + 2 + 3 + 4 + 5 without the last two)
    expect(book.sheet.value(0, 4)).toBe(6);
  });
  it('stay filtered when a custom view hides them again', () => {
    const { wb, s } = list();
    wb.edit('Hide', () => s.setRowHidden(8, true));
    const view = captureView(wb, 'three or more', { printSettings: false, hiddenAndFilters: true });
    wb.edit('Show', () => { for (const r of [1, 2, 8]) s.setRowHidden(r, false); });
    expect(s.value(0, 4)).toBe(15);
    wb.edit('View', () => { applyView(wb, view); });
    expect(marks(s)).toEqual([[1, 'filter'], [2, 'filter'], [8, true]]);
    expect(s.value(0, 4)).toBe(12);
  });
});

describe('a custom view of rows hidden by hand', () => {
  it('has them so again after an AutoFilter left some out', () => {
    const { wb, s } = list(false), filter = { range: R(0, 0, 5, 0), conditions: {} };
    wb.edit('Filter', () => s.setFilter(filter));
    wb.edit('Hide', () => s.setRowHidden(2, true));
    const view = captureView(wb, 'one hidden', { printSettings: false, hiddenAndFilters: true });
    wb.edit('Filter', () => { s.setFilter({ ...filter, conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } } as never); s.applyFilter(); });
    expect(marks(s)).toEqual([[1, 'filter'], [2, 'filter']]);
    wb.edit('View', () => { applyView(wb, view); });
    expect(marks(s)).toEqual([[2, true]]);
    // (SUBTOTAL(9) counts a row hidden by hand)
    expect(s.value(0, 4)).toBe(15);
  });
});

describe('a cut whose paste asks a question', () => {
  const drawing = (): Contents => { const d = new Doc(); d.edit('draw', () => { const a = d.addAtom(-6, 0), b = d.addAtom(6, 0); d.addBond(a.id, b.id); }); return d.contents(); };
  /** A1 and A2 (a structure and x) cut, and pasted on `at` while `asking` happens with the question open. */
  const cut = async (at: Range, asking: (w: ReturnType<typeof rig>) => void | Promise<void>, into?: Workbook, reading: (w: ReturnType<typeof rig>) => void = () => {}) => {
    let held: { own?: string } = {};
    const w: ReturnType<typeof rig> = rig(['Sheet1'], { writeCells: async (own: string) => { held = { own }; }, readCells: async () => { reading(w); return held; }, labelsAllow: async () => { await asking(w); return true; } } as never);
    w.wb.edit('data', () => { w.wb.sheet.setStructure(0, 0, drawing()); w.wb.sheet.setInput(1, 0, 'x'); });
    w.mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await w.mode.copy(true);
    if (into) w.mode.show({ book: into } as never);
    w.mode.view.select(at, { r: at.r1, c: at.c1 });
    await w.mode.paste(null);
    return { from: w.wb.sheet, to: (into ?? w.wb).sheet };
  };
  it('goes in once, where it was asked about, when it came to be a copy meanwhile', async () => {
    const { from, to } = await cut(R(2, 2, 5, 2), (w) => { w.wb.edit('other', () => w.wb.sheet.setInput(1, 0, 'new')); }, rig(['Sheet1']).wb);
    expect([!!from.cell(0, 0)?.structure, from.cell(1, 0)?.input]).toEqual([true, 'new']);
    expect([2, 4].map((r) => !!to.cell(r, 2)?.structure)).toEqual([true, false]);
  });
  it('is still moved when typing went in with the paste', async () => {
    const w = rig(['Sheet1']).wb;
    const { from, to } = await cut(R(2, 2), () => {}, w, (x) => { x.mode.view.selectCell(7, 7); x.mode.view.editCell('hi'); });
    expect([!!to.cell(2, 2)?.structure || !!to.cell(7, 7)?.structure, !!from.cell(0, 0)?.structure]).toEqual([true, false]);
  });
  it('is not emptied when it was given up meanwhile', async () => {
    const other = rig(['Sheet1']).wb;
    const { from, to } = await cut(R(2, 2), (w) => { (w.mode as unknown as { endCut(): void; clip: unknown }).endCut(); (w.mode as unknown as { clip: unknown }).clip = null; }, other);
    expect(!!to.cell(2, 2)?.structure).toBe(true);
    expect(!!from.cell(0, 0)?.structure).toBe(true);
  });
});

describe('a mouse wheel that counts its turns in pages', () => {
  it('zooms the drawing by a page, not by a pixel', () => {
    const zoomAt = vi.fn();
    const self = { r: { overlay: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } }, wheelDoes: () => 'zoom', zoomAt, requestScene: () => {} };
    const turn = (deltaY: number, deltaMode: number): number => {
      (Editor.prototype as unknown as { onWheel(e: unknown): void }).onWheel.call(self, { preventDefault() {}, clientX: 0, clientY: 0, deltaX: 0, deltaY, deltaMode });
      return zoomAt.mock.calls.at(-1)![2] as number;
    };
    expect(turn(1, 2)).toBeCloseTo(turn(400, 0), 10);
  });
});
