// @vitest-environment jsdom
// File > Print and Page Break Preview: structures in cells in Pure Black and White, contents in Print Selection, the current page in a long table, huge print
// areas, pictures in HTML in an SVG, and an orbital's light phase. No chemistry values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: vi.fn(() => false), invoke: vi.fn() }));
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} addPath() {} arc() {} rect() {} bezierCurveTo() {} quadraticCurveTo() {} ellipse() {} });
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
import { rig, stubBrowser } from './review-batch12-harness';
import { Doc } from '../src/model';
import { recolorMarkup } from '../src/print-color';
import { cleanOptions, defaultOptions } from '../src/print-job';
import { recordPicture } from '../src/render/picture';
import { itemsToSvg } from '../src/render/svg';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { documentMeasure } from '../src/text/font-measure';
import { emptyTable } from '../src/table';
import { revText } from '../src/document/revisions';
import { breakLines, paginate, pagesWithin } from '../src/sheet/page-setup';
import { graySvgUrl } from '../src/ui/print-pictures';
import { openPrintScreen, type PrintSource } from '../src/ui/print-screen';

const drawing = (f: (d: Doc) => void): string => {
  const d = new Doc();
  d.bulk(() => f(d));
  const pic = recordPicture(d)!;
  return itemsToSvg(pic.items, pic.box, true);
};

describe('Structures in Black and White', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.restoreAllMocks(); });
  const wedge = () => { const d = new Doc(); d.bulk(() => { const a = d.addAtom(20, 20), b = d.addAtom(50, 20); Object.assign(d.addBond(a.id, b.id, 1), { display: 'wedge', color: '#ffff00' }); }); return d.contents(); };
  it('prints a light wedge of a structure in a cell black', () => {
    const { mode, wb } = rig(), s = wb.sheets[0];
    wb.edit('t', () => { s.setStructure(0, 0, wedge()); });
    const page = (lines?: boolean) => mode.printedSheet({ selection: false, ignoreArea: false, file: 'f', ...(lines ? { lines } : {}) })!.pages[0];
    expect(page(true)).toMatch(/<svg style="width:[\d.]+pt;height:[\d.]+pt;/);
    expect(recolorMarkup(page(true), 'bw')).toMatch(/fill="#000000"[^>]*data-ink="1"/);
    // (its labels stay as drawn in a bold cell)
    wb.edit('t', () => s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true, italic: true }));
    expect(page(true)).toMatch(/font-weight:700[^>]*><svg style="[^"]*font-weight:400;font-style:normal/);
    // (a gray picture unless asked for)
    expect(page()).not.toContain('<svg');
  });
  it('is offered only with Pure Black and White in a spreadsheet, off at first, and kept', () => {
    localStorage.clear();
    const src = { mode: 'sheet', title: 'f', make: async () => ({ pages: [] }), makeKey: () => '', sheet: { setup: () => null, set() {}, marginPreset: () => null, margins() {}, customMargins: async () => {}, scalingNow: () => null, scaling() {}, customScaling: async () => {}, titles: async () => {}, hasArea: false, sheets: 1 } } as unknown as PrintSource;
    const screen = openPrintScreen(src, { print() {}, flash() {} });
    const box = () => [...screen.el.querySelectorAll('label')].find((l) => l.textContent!.includes('Structures in Black and White'))?.querySelector('input');
    expect(box()).toBeUndefined();
    const color = [...screen.el.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'bw'))!;
    color.value = 'bw';
    color.dispatchEvent(new Event('change'));
    expect(box()!.checked).toBe(false);
    box()!.click();
    expect(JSON.parse(localStorage.getItem('ci-print-sheet')!).structuresBw).toBe(true);
    screen.close();
    expect(cleanOptions('sheet', { structuresBw: 'yes' }).structuresBw).toBe(false);
    expect(defaultOptions('sheet').structuresBw).toBe(false);
  });
});

describe('a part of a document printed by itself', () => {
  const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
  const words = (f: DocFile, part: DocText) => f.layoutApart(part, { mode: 'none' }).text.lines.map((l) => l.pieces.map((p) => p.text).join(''));
  it('has the contents and the index of the whole document, with its page numbers', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {}), H = paraFromStyle(d.styles.Heading1, { style: 'Heading1' });
    const long = 'line\n'.repeat(120), paras = Array.from({ length: 125 }, () => P);
    paras[3] = H; paras[124] = { ...H, xe: [{ main: 'Alkene' }] };
    const f = new DocFile({ ...d, runs: [objectRun(1, n), { ...n, text: '\n' }, objectRun(2, n), { ...n, text: `\n\nFirst\n${long}Second` }], paras, objects: { 1: { kind: 'toc', levels: 3 }, 2: { kind: 'index' } } } as never, measure);
    const whole = f.printLayout({ mode: 'none' }), last = whole.pages[whole.paraTops[124].page].number;
    expect(Number(last)).toBeGreaterThan(1);
    const part: DocText = { ...f.t, runs: f.t.runs.slice(0, 3), paras: [P, P], track: undefined };
    const got = words(f, part);
    expect(got.some((x) => x.includes('First') && x.endsWith('1'))).toBe(true);
    expect(got.some((x) => x.includes('Second') && x.endsWith(last))).toBe(true);
    expect(got.some((x) => x.includes('Alkene') && x.includes(last))).toBe(true);
  });
  it("shows a bookmark's page and words in a header as in the whole document", () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const paras = Array.from({ length: 121 }, (_x, i) => (i === 120 ? { ...P, marks: ['Last'] } : P));
    const f = new DocFile({ ...d, runs: [{ ...n, text: `${'line\n'.repeat(120)}Results` }], paras, hf: { ...d.hf, bodies: { header: { runs: [{ ...n, text: 'See ' }, objectRun(1, n), { ...n, text: ' on ' }, objectRun(2, n)] } } },
      objects: { 1: { kind: 'field', code: 'ref', target: 'Last' }, 2: { kind: 'field', code: 'pageref', target: 'Last' } } } as never, measure);
    const header = (lay: ReturnType<DocFile['printLayout']>) => /See (\w+) on (\d+)/.exec(JSON.stringify(lay.hfs, (k, v) => (k === 'pieces' ? (v as { text: string; shown?: string }[]).map((p) => p.shown ?? p.text).join('') : v)))?.[0];
    const whole = header(f.printLayout({ mode: 'none' }));
    expect(whole).toMatch(/See Results on [2-9]/);
    expect(header(f.layoutApart({ ...f.t, runs: [{ ...n, text: 'line\nline' }], paras: [P, P], track: undefined }, { mode: 'none' }))).toBe(whole);
  });
  it("leaves a header's bookmark without the deleted words of the whole document, though the part has no changes", () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const f = new DocFile({ ...d, runs: [{ ...n, text: 'line\nKetone' }, { ...n, text: ' acid', rev: revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' }) }], paras: [P, { ...P, marks: ['Last'] }],
      hf: { ...d.hf, bodies: { header: { runs: [{ ...n, text: 'See ' }, objectRun(1, n)] } } }, objects: { 1: { kind: 'field', code: 'ref', target: 'Last' } } } as never, measure);
    const part = f.layoutApart({ ...f.t, runs: [{ ...n, text: 'line' }], paras: [P], track: undefined }, { mode: 'none' });
    const shown = JSON.stringify(part.hfs, (k, v) => (k === 'pieces' ? (v as { text: string; shown?: string }[]).map((p) => p.shown ?? p.text).join('') : v));
    expect(shown).toContain('See Ketone');
    expect(shown).not.toContain('acid');
  });
  it('prints as the current page the one with the row the cursor is in, in Draft view', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), P = paraFromStyle(d.styles.Normal, {});
    const long = emptyTable(150, 1, 11);
    long.rows[140][0].runs = [objectRun(2, n)];
    const f = new DocFile({ ...d, runs: [objectRun(1, n)], paras: [P], objects: { 1: { kind: 'table', table: long }, 2: { kind: 'table', table: emptyTable(1, 1, 11) } } } as never, measure);
    const lay = f.printLayout({ mode: 'none' }), rows = lay.tables.get(1)!.rows;
    f.view = { ...f.view, kind: 'draft' };
    for (const r of [0, 70, 149]) { expect(f.editCell(1, r, 0)).toBeTruthy(); expect(f.caretPage(lay)).toBe(rows[r].page); }
    // (a table in a cell: its row's page)
    expect(f.editCell(2, 0, 0)).toBeTruthy();
    expect(f.caretPage(lay)).toBe(rows[140].page);
    expect(rows[140].page).toBeGreaterThan(1);
  });
});

describe('Page Layout view', () => {
  it('counts the first page number in the number of pages, as the printed pages do', () => {
    stubBrowser();
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k === 'measureText' ? (x: string) => ({ width: 6 * x.length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'fillText' ? (x: string) => { texts.push(x); }
        : k === 'canvas' ? document.createElement('canvas') : k in t ? t[k as string] : () => undefined),
      set: (t, k, v) => { t[k as string] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    const { mode, wb, priv } = rig(), s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(60, 0, '2'); s.setPageSetup({ ...s.pageSetup, firstPage: 5, header: { center: 'Page &P of &N' } } as never); });
    const sheets = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages;
    expect(sheets.map((x) => /Page \d+ of \d+/.exec(x)![0])).toEqual(['Page 5 of 6', 'Page 6 of 6']);
    wb.edit('t', () => { s.setViewOpts({ layout: 'pageLayout' }); });
    priv.view.draw();
    expect(texts).toContain('Page 5 of 6');
    vi.restoreAllMocks();
  });
});

describe('a huge print area', () => {
  const sizes = { colW: () => 64, rowH: () => 20 } as never;
  it('is cut into pages without listing each of them', () => {
    // (first a small one, as listing the pages of the huge one takes all the memory there is)
    const small = { r1: 0, c1: 0, r2: 100, c2: 5 };
    expect(paginate({ printArea: [small] } as never, sizes, small).blocks).toHaveLength(1);
    const area = { r1: 0, c1: 0, r2: 1_000_000, c2: 16_000 };
    const t0 = performance.now(), p = paginate({ printArea: [area] } as never, sizes, area), lines = breakLines(p);
    const b = p.blocks[0], [perRow, perCol] = [b.cols.length, b.rows.length];
    expect(perRow * perCol).toBeGreaterThan(10_000_000);
    expect(lines.innerRows.size).toBe(perCol - 1);
    // the pages in view, with the numbers they print with
    const shown = [...pagesWithin(b, [100, 130], [0, 5])];
    expect(shown.length).toBeLessThan(5);
    for (const x of shown) expect(x.index).toBe(b.rows.findIndex(([r]) => r === x.rows[0]) + 1);
    expect(performance.now() - t0).toBeLessThan(10_000);
  });
  it('has the same breaks whether its pages are gone through one by one or not, in many areas too', () => {
    const blocks = [{ rows: [[0, 9], [10, 19]], cols: [[0, 4], [5, 9]], first: 1, over: false }, { rows: [[20, 29]], cols: [[5, 9]], first: 5, over: false }, { rows: [[0, 9]], cols: [[12, 14]], first: 6, over: false }] as never as Parameters<typeof breakLines>[0]['blocks'];
    const far = { rows: Array.from({ length: 1000 }, (_x, i) => [1000 + i, 1000 + i]), cols: Array.from({ length: 300 }, (_x, i) => [1000 + i, 1000 + i]), first: 7, over: false } as never as (typeof blocks)[0];
    const few = breakLines({ blocks }), many = breakLines({ blocks: [...blocks, far] });
    expect([...few.innerRows].sort()).toEqual([10, 20]);
    expect([...few.innerCols]).toEqual([5]);
    expect([[...many.innerRows].filter((r) => r < 1000).sort(), [...many.innerCols].filter((c) => c < 1000)]).toEqual([[10, 20], [5]]);
  });
  it('has the same pages in both orders as when each was listed', () => {
    const area = { r1: 0, c1: 0, r2: 120, c2: 25 };
    for (const order of ['over', undefined]) {
      const p = paginate({ order, printArea: [area, { r1: 200, c1: 0, r2: 210, c2: 3 }] } as never, sizes, area);
      expect(p.pages.map((x) => x.index)).toEqual(p.pages.map((_x, i) => i + 1));
      expect(p.pages).toHaveLength(p.blocks.reduce((k, b) => k + b.rows.length * b.cols.length, 0));
      expect(p.pages[1].rows[0] === 0).toBe(order === 'over');
      const some = p.blocks.flatMap((b) => [...pagesWithin(b, [60, 205], [10, 25])]);
      expect(some).toEqual(p.pages.filter((x) => x.rows[0] <= 205 && x.rows[1] >= 60 && x.cols[0] <= 25 && x.cols[1] >= 10));
    }
  });
});

it('Grayscale makes a picture in HTML inside an SVG gray', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const got = await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="${png}"/></foreignObject></svg>`)}`, async (s) => `${s}GRAY`);
  expect(decodeURIComponent(got)).toContain(`src="${png}GRAY"`);
});

describe('orbitals in Pure Black and White', () => {
  const lobe = (more: object) => drawing((d) => { d.addShape({ kind: 'geo', geo: 'orbLobe', x1: 30, y1: 10, x2: 60, y2: 60, filled: true, ...more } as never); });
  it('outline a light lobe that has no outline of its own', () => {
    expect(recolorMarkup(lobe({ fillColor: '#ffcc66', color: '#ffcc66', lineWidth: 0 }), 'bw')).toMatch(/stroke="#000000" stroke-width="0.75"[^>]* fill="#ffffff"/);
    expect(recolorMarkup(lobe({ fillColor: '#ffffcc', color: '#ffffcc', lineWidth: 0 }), 'bw')).toMatch(/stroke="#000000"[^>]* fill="#ffffff"/);
    // (its shadow, bevel and glow are not outlined: one line)
    for (const more of [{ shadow: true }, { glow: { size: 4, color: '#ffcc66' } }, { bevel: { size: 3 } }]) expect(recolorMarkup(lobe({ fillColor: '#ffcc66', color: '#ffcc66', lineWidth: 0, ...more }), 'bw').match(/stroke="#000000"/g)).toHaveLength(1);
    // (a dark one is black, one with an outline keeps that, and a background stays white)
    expect(recolorMarkup(lobe({ fillColor: '#303030', color: '#303030', lineWidth: 0 }), 'bw')).not.toContain('stroke');
    expect(recolorMarkup(lobe({ fillColor: '#ffcc66', color: '#ffcc66' }), 'bw').match(/stroke="/g)).toHaveLength(1);
    expect(recolorMarkup(drawing((d) => { d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 60, y2: 60, filled: true, fillColor: '#ffcc66', color: '#ffcc66', lineWidth: 0 } as never); }), 'bw')).not.toContain('stroke');
  });
});

it('pages printed in Color and Grayscale have none of the marks for Pure Black and White', () => {
  const svg = drawing((d) => { const a = d.addAtom(20, 20), b = d.addAtom(50, 20); d.addBond(a.id, b.id, 1); }), words = '<text> data-ink="1"</text>';
  expect(svg).toContain('data-ink');
  for (const mode of ['color', 'gray'] as const) expect(recolorMarkup(svg + words, mode).split(words)[0]).not.toContain('data-');
  expect(recolorMarkup(words, 'color')).toBe(words);
});
