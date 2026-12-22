// @vitest-environment jsdom
// File > Print, problems found after the Print screen was built: choices changed while a printout is made, parts of a document printed by themselves, and very
// large or damaged settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };

const { openPrintScreen, sheetsOf } = await import('../src/ui/print-screen');
import type { PrintSource } from '../src/ui/print-screen';
import { defaultOptions, placeOnSheet } from '../src/print-job';
import { graySvgUrl } from '../src/ui/print-pictures';
import * as notes from '../src/deck/notes-pages';
import * as outline from '../src/deck/outline';
import { printOptionsOf } from '../src/deck/print-settings';
import { Doc } from '../src/model';
import { fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { goneInView, revText } from '../src/document/revisions';
import { recordPages } from '../src/document/doc-paint';
import { DocFile } from '../src/document/doc-file';
import { documentMeasure } from '../src/text/font-measure';
import { emptyTable } from '../src/table';
import { Workbook } from '../src/sheet/workbook';
import { printSheet } from '../src/ui/sheet-print';
import { rig, stubBrowser } from './review-batch12-harness';

const page = (i: number, w = 612, h = 792) => ({ html: `<svg><text>Page ${i}</text></svg>`, w, h });
const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const row = (s: { el: HTMLElement }, name: string) => [...s.el.querySelectorAll('.ps-row')].find((r) => r.querySelector('.ps-name')?.textContent?.startsWith(name))!;
const choose = (s: { el: HTMLElement }, name: string, v: string) => { const f = row(s, name).querySelector('select')!; f.value = v; f.dispatchEvent(new Event('change')); };
const source = (more: Partial<PrintSource> = {}): PrintSource => ({ mode: 'document', title: 'Test', makeKey: (o) => String(o.markup), make: async () => ({ pages: [1, 2, 3, 4].map((i) => page(i)) }), ...more });

beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('Grayscale', () => {
  it('makes a bitmap inside an SVG picture gray too', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AAAA"/></svg>';
    const got = await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(svg)}`, async () => 'data:image/png;base64,BBBB');
    expect(decodeURIComponent(got)).toContain('href="data:image/png;base64,BBBB"');
  });
});

describe('the Print screen', () => {
  it('prints with the choices as they were when Print was pressed', async () => {
    let done!: () => void;
    const made = new Promise<void>((r) => { done = r; }), print = vi.fn();
    let asked = 0;
    const read: string[] = [];
    // (as every mode's does: the choices are read again once its pictures are ready)
    const make: PrintSource['make'] = async (o) => { if (++asked > 1) await made; read.push(o.range); return { pages: [1, 2, 3, 4].map((i) => page(i)) }; };
    const s = openPrintScreen(source({ make, makeKey: () => String(asked) }), { print, flash: vi.fn() });
    await wait();
    choose(s, 'Pages', 'custom');
    const range = s.el.querySelector<HTMLInputElement>('.ps-range')!;
    range.value = '2'; range.dispatchEvent(new Event('input'));
    s.el.querySelector<HTMLButtonElement>('.ps-print')!.click();
    range.value = '4'; range.dispatchEvent(new Event('input'));
    done();
    await wait();
    expect(read[1]).toBe('2');
    expect(print).toHaveBeenCalledTimes(1);
    expect(print.mock.calls[0][0].pages.join('')).toContain('Page 2');
    expect(print.mock.calls[0][0].pages).toHaveLength(1);
  });

  it('keeps several pages on one sheet apart, whatever the custom scale', () => {
    const at = placeOnSheet({ w: 612, h: 792 }, { paper: { w: 612, h: 792 }, orientation: 'portrait', margins: { top: 0, right: 0, bottom: 0, left: 0 }, scaling: 'custom', scale: 2, perSheet: 4 });
    const [a, b] = at.cells;
    expect(a.x + a.w).toBeLessThanOrEqual(b.x + 0.01);
  });

  it('refuses a workbook of too many pages before any is made, and still prints a few of them', () => {
    const html = vi.fn(() => '<table></table>');
    const pages = Array.from({ length: 30_000 }, () => ({ get html() { return html(); }, w: 612, h: 792 }));
    const src = source({ sheet: {} as PrintSource['sheet'] });
    const o = defaultOptions('sheet');
    expect(sheetsOf({ pages }, o, src)).toHaveProperty('error');
    expect(html).not.toHaveBeenCalled();
    expect(sheetsOf({ pages }, { ...o, which: 'custom', range: '1-2' }, src)).not.toHaveProperty('error');
    expect(html).toHaveBeenCalledTimes(2);
  });
});

describe('printed notes, handouts and outlines', () => {
  const wide = (t: string, size: number) => t.length * size * 0.5;
  it('breaks a word wider than the page, losing nothing', () => {
    const smiles = 'CC(=O)Oc1ccccc1C(=O)O'.repeat(6);
    const lines = notes.notesLines(`See ${smiles} here`, { x: 0, y: 0, w: 200, h: 4000 }, 12, wide);
    expect(Math.max(...lines.map((l) => wide(l.text.trimEnd(), 12)))).toBeLessThanOrEqual(200);
    expect(lines.map((l) => l.text).join('').replace(/ /g, '')).toBe(`See${smiles}here`);
  });
  it('reads a damaged Handout Master as one there is a layout for', () => {
    for (const bad of [0, -1, 5, NaN, '3', undefined]) expect(notes.handoutSetup({ perPage: bad }).perPage).toBe(3);
    expect(notes.handoutSetup({ perPage: 6, landscape: true, frame: false })).toEqual({ perPage: 6, landscape: true, frame: false });
  });
  it('keeps handouts of one slide as handouts', () => {
    expect(printOptionsOf({ what: 'handouts1' }, 1).slideLayout).toBe('master');
    expect(printOptionsOf({ what: 'slides' }, 1).slideLayout).not.toBe('master');
  });
  it('leaves text hidden in the Selection Pane out of the outline', () => {
    const doc = new Doc();
    const at = { x: 0, y: 0, justify: 'left' as const };
    doc.captions.set(1, { ...at, id: 1, ph: 'title', runs: [{ text: 'Esterification' }] } as never);
    doc.captions.set(2, { ...at, id: 2, ph: 'body', hidden: true, runs: [{ text: 'Not for the audience' }] } as never);
    expect(JSON.stringify(outline.printedOutline(doc))).toContain('Esterification');
    expect(JSON.stringify(outline.printedOutline(doc))).not.toContain('Not for the audience');
  });
});

describe('printing a part of a document', () => {
  const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
  /** "Figure 1 …" (with "old " deleted in it) and "See Figure 1", with a footnote in the second. */
  function report(): DocText {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const del = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    return { ...d,
      runs: [{ ...n, text: 'Figure ' }, { ...n, text: 'old ', rev: del }, objectRun(1, n), { ...n, text: '. Aspirin\n' }, { ...n, text: 'Note' }, objectRun(4, n), { ...n, text: '\nSee ' }, objectRun(2, n), { ...n, text: ' and' }, objectRun(3, n)],
      paras: [P, P, P],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'note', runs: [{ ...n, text: 'Second note' }], paras: [{}] }, 4: { kind: 'note', runs: [{ ...n, text: 'First note' }], paras: [{}] } } as never };
  }
  it('leaves text deleted in the caption out of a reference to it, with markup off', () => {
    const t = report();
    expect(fieldTexts(t, undefined, undefined, (r) => goneInView(r, { mode: 'none' })).get(2)).toBe('Figure 1');
    expect(fieldTexts(t).get(2)).toBe('Figure old 1');
  });
  it('numbers the footnotes and references of the selection as the whole document does, and prints its footnotes', () => {
    const f = new DocFile(report(), measure);
    const last = f.t.runs.slice(-4).map((r, i) => (i ? r : { ...r, text: 'See ' }));
    const part: DocText = { ...f.t, runs: last, paras: [f.t.paras[2]], track: undefined };
    const lay = f.layoutApart(part, { mode: 'none' });
    expect(lay.fields.get(2)).toBe('Figure 1');
    // the words drawn on its page: the second note's mark and text, not the first's
    const words = recordPages(part, lay, () => null).flatMap((p) => p.items).map((i) => (i.kind === 'text' ? i.text : ''));
    expect(words.join('')).toContain('Figure 1 and2');
    expect(words.join('')).toMatch(/Second\s*note/);
    expect(words.join('')).not.toContain('First');
  });
});

describe('Print Current Page in Draft view', () => {
  it('is the page the cursor is on, in the text or in a table on it', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const f = new DocFile({ ...d, runs: [{ ...n, text: 'line\n'.repeat(120) }, objectRun(1, n)], paras: Array.from({ length: 121 }, () => P),
      objects: { 1: { kind: 'table', table: emptyTable(2, 2, 11) } } as never });
    const lay = f.printLayout({ mode: 'none' });
    expect(lay.pages.length).toBeGreaterThan(1);
    expect(f.caretPage(lay)).toBeNull();
    f.view = { ...f.view, kind: 'draft' };
    f.ed.anchor = f.ed.focus = 0;
    expect(f.caretPage(lay)).toBe(0);
    f.ed.anchor = f.ed.focus = 119 * 5;
    expect(f.caretPage(lay)).toBe(lay.pages.length - 1);
    f.ed.anchor = f.ed.focus = 0;
    expect(f.editCell(1, 0, 0)).toBeTruthy();
    expect(f.caretPage(lay)).toBe(lay.pages.length - 1);
  });
});

describe('printing a spreadsheet', () => {
  const deps = { cellHtml: vi.fn(() => ({ attrs: '', body: '' })), rowHeight: () => 20 };
  beforeEach(() => deps.cellHtml.mockClear());
  it('makes only the pages asked for, however large the print area is', () => {
    const wb = new Workbook(['Sheet1']);
    wb.sheet.pageSetup = { printArea: [{ r1: 0, c1: 0, r2: 300_000, c2: 3 }], firstPage: 5 } as never;
    const got = printSheet(wb, wb.sheet, deps, { file: 'a.xlsx' })!;
    expect(got.count).toBeGreaterThan(2000);
    expect(deps.cellHtml).not.toHaveBeenCalled();
    got.page(1);
    expect(deps.cellHtml.mock.calls.length).toBeLessThan(2000);
    expect(got.next).toBe(5 + got.count);
  });
  it('says so rather than freeze when the titles to repeat are a page of a million cells', () => {
    const wb = new Workbook(['Sheet1']);
    wb.sheet.pageSetup = { printArea: [{ r1: 0, c1: 0, r2: 50_000, c2: 20 }], titleRows: [0, 400_000] } as never;
    const got = printSheet(wb, wb.sheet, deps, { file: 'a.xlsx' })!;
    const pages = Array.from({ length: got.count }, (_, i) => ({ get html() { return got.page(i); }, get cells() { return got.cells(i); }, w: got.w, h: got.h }));
    const said = sheetsOf({ pages }, { ...defaultOptions('sheet'), which: 'custom', range: '1' }, { sheet: {} as PrintSource['sheet'] });
    expect(said).toMatchObject({ error: expect.stringContaining('Print Titles') });
    expect(deps.cellHtml).not.toHaveBeenCalled();
  });
  it('refuses a print area of millions of pages without listing them', () => {
    const wb = new Workbook(['Sheet1']);
    wb.sheet.pageSetup = { printArea: [{ r1: 0, c1: 0, r2: 1_000_000, c2: 3000 }] } as never;
    expect(() => printSheet(wb, wb.sheet, deps, { file: 'a.xlsx' })).toThrow(/pages\. Set a smaller one/);
  });
  it('measures another sheet without touching the one showing', () => {
    stubBrowser();
    const { mode, wb } = rig(['One', 'Two']);
    const v = mode.view as unknown as { rows: unknown; metricsKey: string; asSheet<T>(i: number, fn: () => T): T; colWidth(c: number): number; sizesNow(): { col(c: number): number } };
    v.colWidth(0);
    const rows = v.rows, key = v.metricsKey;
    wb.sheets[1].colWidths.set(0, 300);
    const other = v.asSheet(1, () => v.sizesNow());
    expect(v.rows).toBe(rows);
    expect(v.metricsKey).toBe(key);
    // (sizes taken for a sheet stay that sheet's)
    expect(other.col(0)).not.toBe(v.sizesNow().col(0));
  });
  it('measures text that runs on over the cells beside it in its own sheet, however late its pages are made', () => {
    stubBrowser();
    const { mode, wb } = rig(['One', 'Two']);
    const deps = (mode as unknown as { view: { asSheet<T>(i: number, fn: () => T): T }; printDeps(): { textWidth(r: number, c: number): number } });
    vi.spyOn(mode.view, 'runningWidth').mockImplementation(() => wb.active);
    const one = deps.printDeps(), two = deps.view.asSheet(1, () => deps.printDeps());
    expect([one.textWidth(0, 0), two.textWidth(0, 0)]).toEqual([0, 1]);
    wb.active = 1;
    expect([one.textWidth(0, 0), two.textWidth(0, 0)]).toEqual([0, 1]);
  });
});
