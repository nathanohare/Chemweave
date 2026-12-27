// @vitest-environment jsdom
// File > Print, problems found after the Print screen was built: choices changed while a printout is made, parts of a document printed by themselves, and very
// large or damaged settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: vi.fn(() => false), invoke: vi.fn() }));
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };

const { isTauri, invoke } = await import('@tauri-apps/api/core');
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
import { blankRef } from '../src/document/references';
import { recordPages } from '../src/document/doc-paint';
import { DocFile } from '../src/document/doc-file';
import { documentMeasure } from '../src/text/font-measure';
import { emptyTable } from '../src/table';
import { Workbook } from '../src/sheet/workbook';
import { printSheet, workbookNumbers } from '../src/ui/sheet-print';
import { SheetPage } from '../src/ui/sheet-page-ui';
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
  it('reads the address of a picture inside an SVG that is written over several lines', async () => {
    const asked: string[] = [];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AA&#10;A&#xA;A"/><image href="data:image/png;base64,A&amp;#10;A"/></svg>';
    await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(svg)}`, async (u) => { asked.push(u); return u; });
    expect(asked).toEqual(['data:image/png;base64,AA\nA\nA', 'data:image/png;base64,A&#10;A']);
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

  it('prints with the scale typed just before Ctrl+P, and takes no dragged margin meanwhile', async () => {
    let done!: () => void;
    const made = new Promise<void>((r) => { done = r; }), print = vi.fn();
    let asked = 0;
    const s = openPrintScreen(source({ make: async () => { if (asked++) await made; return { pages: [page(1)] }; }, makeKey: () => String(asked) }), { print, flash: vi.fn() });
    await wait();
    choose(s, 'Scaling', 'custom');
    await wait();
    const scale = [...s.el.querySelectorAll('.ps-row')].find((r) => r.querySelector('.ps-name')?.textContent === 'Scale')!.querySelector('input')!;
    scale.value = '50'; scale.dispatchEvent(new Event('input', { bubbles: true }));
    scale.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true }));
    expect(s.el.querySelector<HTMLElement>('.ps-stage')!.inert).toBe(true);
    done();
    await wait();
    expect(print).toHaveBeenCalledTimes(1);
    expect(print.mock.calls[0][0].pages[0]).toContain('scale(0.5)');
  });

  it('keeps the scale it had when Ctrl+P is pressed with the box empty, or typed back as it was', async () => {
    const print = vi.fn();
    for (const typed of ['', '80']) {
      print.mockClear();
      const s = openPrintScreen(source({ make: async () => ({ pages: [page(1)] }) }), { print, flash: vi.fn() });
      await wait();
      choose(s, 'Scaling', 'custom');
      const box = () => [...s.el.querySelectorAll('.ps-row')].find((r) => r.querySelector('.ps-name')?.textContent === 'Scale')!.querySelector('input')!;
      box().value = '80'; box().dispatchEvent(new Event('change'));
      box().value = typed; box().dispatchEvent(new Event('input'));
      box().dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true }));
      await wait();
      expect(print.mock.calls[0][0].pages[0]).toContain('scale(0.8)');
    }
  });

  it('prints as many copies as the box goes back to when it is emptied', async () => {
    vi.mocked(isTauri).mockReturnValue(true);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Windows NT 10.0');
    vi.mocked(invoke).mockResolvedValue({ names: ['Printer'], default: 'Printer' });
    const print = vi.fn();
    const s = openPrintScreen(source({ make: async () => ({ pages: [page(1)] }) }), { print, flash: vi.fn() });
    await wait();
    const copies = row(s, 'Copies').querySelector('input')!;
    for (const typed of ['5', '']) { copies.value = typed; copies.dispatchEvent(new Event('input')); }
    copies.dispatchEvent(new Event('change'));
    expect(copies.value).toBe('1');
    s.el.querySelector<HTMLButtonElement>('.ps-print')!.click();
    await wait();
    expect(JSON.stringify(print.mock.calls[0])).toContain('"copies":1');
    vi.mocked(isTauri).mockReturnValue(false);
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
  it('wraps a long author name in printed comments', () => {
    const [svg] = notes.commentPagesSvg({ w: 300, h: 400 }, 1, [{ author: 'Researcher '.repeat(12).trim(), date: '', text: 'Note' }], wide);
    const lines = [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1]).filter((t) => t.includes('Researcher'));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ').match(/Researcher/g)).toHaveLength(12);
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

describe('the bibliography of a part of a document', () => {
  it('has the numbers its citations have, those of the whole document', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const ref = (id: string) => ({ ...blankRef(), id, authors: ['Researcher, A.'], title: `Paper ${id}`, year: '2020' });
    const f = new DocFile({ ...d, runs: [{ ...n, text: 'One' }, objectRun(1, n), { ...n, text: '\nTwo' }, objectRun(2, n), objectRun(3, n), { ...n, text: '\n' }, objectRun(4, n)], paras: [P, P, P],
      references: [ref('a'), ref('b'), ref('c')], objects: { 1: { kind: 'cite', refs: ['a'] }, 2: { kind: 'cite', refs: ['b'] }, 3: { kind: 'cite', refs: ['c'] }, 4: { kind: 'bib' } } } as never, documentMeasure((t: string, size: number) => t.length * size * 0.5));
    const part: DocText = { ...f.t, runs: [{ ...n, text: 'Two' }, ...f.t.runs.filter((r) => r.obj !== undefined && r.obj > 1).flatMap((r) => (r.obj === 4 ? [{ ...n, text: '\n' }, r] : [r]))], paras: [P, P], track: undefined };
    const lay = f.layoutApart(part, { mode: 'none' });
    expect([lay.fields.get(2), lay.fields.get(3)].map((x) => x!.replace(/\D/g, ''))).toEqual(['2', '3']);
    const words = recordPages(part, lay, () => null).flatMap((p) => p.items).map((i) => (i.kind === 'text' ? i.text : '')).join('').replace(/\s/g, '');
    expect(words).toMatch(/\(1\).*\(2\).*\(3\)/);
  });
});

describe('Print Current Page in Draft view', () => {
  it('is the page a table in a table, or an endnote, is on', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const outer = emptyTable(1, 1, 11);
    outer.rows[0][0].runs = [objectRun(2, n)];
    const f = new DocFile({ ...d, runs: [{ ...n, text: 'line' }, objectRun(3, n), { ...n, text: '\nline'.repeat(119) + '\n' }, objectRun(1, n)], paras: Array.from({ length: 121 }, () => P),
      objects: { 1: { kind: 'table', table: outer }, 2: { kind: 'table', table: emptyTable(1, 1, 11) }, 3: { kind: 'note', end: true, runs: [{ ...n, text: 'Endnote' }], paras: [{}] } } } as never, documentMeasure((t: string, size: number) => t.length * size * 0.5));
    const lay = f.printLayout({ mode: 'none' });
    f.view = { ...f.view, kind: 'draft' };
    f.ed.anchor = f.ed.focus = 0;
    expect(f.editCell(2, 0, 0)).toBeTruthy();
    expect(f.caretPage(lay)).toBe(lay.pages.length - 1);
    expect(f.editNote(3)).toBeTruthy();
    expect(f.caretPage(lay)).toBe(lay.notes.get(3)!.page);
    expect(f.caretPage(lay)).toBeGreaterThan(0);
  });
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
  });
  it('numbers a whole workbook with no page above the last, whichever sheet has a First Page Number', () => {
    expect(workbookNumbers([{ count: 3 }, { count: 2 }])).toEqual([{ from: 1, total: 5 }, { from: 4, total: 5 }]);
    // (goes on from the first sheet's own number)
    expect(workbookNumbers([{ count: 3, first: 5 }, { count: 3 }])).toEqual([{ from: 5, total: 10 }, { from: 8, total: 10 }]);
    // (starts again at the third sheet; the second has nothing to print, and its number is not used)
    expect(workbookNumbers([{ count: 2 }, { count: 0, first: 9 }, { count: 2, first: 1 }, { count: 1 }]).filter((_n, i) => i !== 1)).toEqual([{ from: 1, total: 2 }, { from: 1, total: 3 }, { from: 3, total: 3 }]);
    const wb = new Workbook(['One']);
    wb.sheet.pageSetup = { printArea: [{ r1: 0, c1: 0, r2: 1, c2: 1 }], firstPage: 5, footer: { center: 'Page &P of &N' } } as never;
    expect(printSheet(wb, wb.sheet, deps, { file: 'a.xlsx', numbers: { from: 5, total: 9 } })!.page(0)).toContain('Page 5 of 9');
  });
  it('keeps a sheet that starts at page 1 again when Page Setup is applied, and lets it go on when the box is emptied', async () => {
    const wb = new Workbook(['One', 'Two']);
    wb.sheet.pageSetup = { firstPage: 1 };
    const ui = new SheetPage({ view: { wb, place: () => undefined, sheet: wb.sheet }, edit: (label: string, fn: (s: typeof wb.sheet) => void) => wb.edit(label, () => fn(wb.sheet)), flash: vi.fn() } as never);
    const apply = async (typed?: string) => {
      const done = ui.pageSetupWindow(), d = document.querySelector('dialog.ask')!;
      if (typed !== undefined) d.querySelector<HTMLInputElement>('[data-field="firstPage"] input')!.value = typed;
      d.querySelector<HTMLButtonElement>('button.primary')!.click();
      await done;
      return wb.sheet.pageSetup?.firstPage;
    };
    expect(await apply()).toBe(1);
    expect(await apply('')).toBeUndefined();
    expect(await apply('1')).toBe(1);
  });

  it('says pages are scaled to the first one’s paper only when some of those picked are', () => {
    const pages = [page(1), page(2), page(3, 595, 842)], src = { sheet: {} as PrintSource['sheet'] };
    expect(sheetsOf({ pages }, defaultOptions('sheet'), src)).toMatchObject({ note: expect.stringMatching(/scaled to fit the first page’s paper$/) });
    expect(sheetsOf({ pages }, { ...defaultOptions('sheet'), which: 'custom', range: '1-2' }, src)).toMatchObject({ note: '' });
    expect(sheetsOf({ pages: [page(1), page(2, 792, 612)] }, defaultOptions('sheet'), src)).toMatchObject({ note: '' });
  });
  it('says so rather than freeze when the titles to repeat are a page of a million cells', () => {
    const wb = new Workbook(['Sheet1']);
    wb.sheet.pageSetup = { printArea: [{ r1: 0, c1: 0, r2: 450_000, c2: 9 }], titleRows: [0, 400_000] } as never;
    const got = printSheet(wb, wb.sheet, deps, { file: 'a.xlsx' })!;
    const pages = Array.from({ length: got.count }, (_, i) => ({ get html() { return got.page(i); }, get cells() { return got.cells(i); }, w: got.w, h: got.h }));
    const said = sheetsOf({ pages }, { ...defaultOptions('sheet'), which: 'custom', range: String(got.count) }, { sheet: {} as PrintSource['sheet'] });
    // (the last page repeats them; the first, which they are on, doesn't, and prints)
    expect(said).toMatchObject({ error: expect.stringContaining('Print Titles') });
    expect(got.cells(0)).toBeLessThan(1000);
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
