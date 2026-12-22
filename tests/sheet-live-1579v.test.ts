// @vitest-environment jsdom
// The spreadsheet grid, its cells and the clipboard: problems found by using the app in a browser (#1579).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showTemplateWindow } from '../src/ui/template-window';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { findCells, replaceCell } from '../src/sheet/data-tools';
import { shortHelp } from '../src/ui/property-dialog';
import { PROPERTIES } from '../src/sheet/properties';
import { chartFromRange } from '../src/sheet/chart';
import { CellError } from '../src/sheet/values';
import { Workbook } from '../src/sheet/workbook';
import { Doc, type Contents, type Entity, type TableData, type TextRun } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { layoutTable } from '../src/table';
import { refitTableFigures, tableContents } from '../src/editor/table-figs';
import { arialWidth } from '../src/text-metrics';
import type { Tab } from '../src/workspace';
import { rig, settleFrames, stubBrowser, type Rig } from './review-batch12-harness';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

type Box = { x: number; y: number; w: number; h: number };
interface Drawn { text: string; x: number; y: number; font: string; clip: Box | null }
/** What the grid drew: each piece of text and each picture, with the box it was clipped to. */
let texts: Drawn[] = [], images: { x: number; y: number; w: number; h: number; clip: Box | null }[] = [];

/** A canvas that notes what is drawn on it (every letter 6 px wide; text runs from its left). */
function recordDrawing(): void {
  let clip: Box | null = null, path: Box | null = null, at = { x: 0, y: 0 };
  const stack: { clip: Box | null; at: { x: number; y: number } }[] = [];
  const state: Record<string, unknown> = {
    save: () => { stack.push({ clip, at: { ...at } }); },
    restore: () => { const s = stack.pop(); if (s) { clip = s.clip; at = s.at; } },
    beginPath: () => { path = null; },
    rect: (x: number, y: number, w: number, h: number) => { path = { x: x + at.x, y: y + at.y, w, h }; },
    clip: () => {
      if (!path) return;
      const a = clip, b: Box = path;
      if (!a) { clip = b; return; }
      const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
      clip = { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
    },
    translate: (x: number, y: number) => { at = { x: at.x + x, y: at.y + y }; },
    fillText: (text: string, x: number, y: number) => { texts.push({ text, x: x + at.x, y: y + at.y, font: String(state.font), clip }); },
    drawImage: (_: unknown, x: number, y: number, w: number, h: number) => { images.push({ x: x + at.x, y: y + at.y, w, h, clip }); },
    measureText: (t: string) => ({ width: 6 * String(t).length }),
  };
  const ctx = new Proxy(state, { get: (t, k) => (k in t ? t[k as string] : k === 'canvas' ? document.createElement('canvas') : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
}

/** Draw the grid now, and keep only what this drawing drew. */
function drawNow(r: Rig): void {
  r.mode.view.refresh();
  texts = []; images = [];
  r.mode.view.draw();
}

beforeEach(() => { stubBrowser(); vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} ellipse() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} }); recordDrawing(); });
afterEach(() => { settleFrames(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('1579 ▸ the window with templates over a new file', () => {
  const ways: [string, (root: HTMLElement) => void][] = [
    ['Esc', (root) => root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['its x', (root) => root.querySelector<HTMLElement>('.tw-close')!.click()],
    ['the blank file\'s card', (root) => root.querySelector<HTMLElement>('.tw-card')!.click()],
  ];
  it.each(ways)('gives the new file the keyboard when it is closed with %s', async (_, close) => {
    const grid = document.createElement('div');
    grid.tabIndex = 0;
    document.body.append(grid);
    showTemplateWindow({
      mode: 'sheet', title: 'New Spreadsheet', initialCard: 'b', focusFile: () => grid.focus(),
      categories: [{ id: 'a', name: 'A', cards: () => [{ id: 'b', name: 'Blank spreadsheet', preview: () => {}, pick: () => {} }] }],
    });
    await tick(5);
    const root = document.querySelector<HTMLElement>('.template-window')!;
    expect(root.contains(document.activeElement)).toBe(true);
    close(root);
    await tick();
    expect(document.querySelector('.template-window')).toBeNull();
    expect(document.activeElement).toBe(grid);
  });

  it('leaves the keyboard in a box clicked outside it', async () => {
    const grid = document.createElement('div'), box = document.createElement('input');
    grid.tabIndex = 0;
    document.body.append(grid, box);
    const w = showTemplateWindow({ mode: 'sheet', title: 'New Spreadsheet', focusFile: () => grid.focus(), categories: [{ id: 'a', name: 'A', cards: () => [] }] });
    await tick(5);
    box.focus();
    w.close();
    expect(document.activeElement).toBe(box);
  });
});

describe('1579 ▸ the bottom of a cell\'s text', () => {
  /** The size of a CSS font in pixels. */
  const px = (font: string) => Number(/([\d.]+)px/.exec(font)![1]);

  it.each([1, 0.5, 2])('is drawn whole for a formula\'s lowered numbers at %f times', (zoom) => {
    const r = rig();
    r.wb.edit('Type', () => { r.wb.sheet.setInput(0, 0, 'PdCl2'); r.wb.sheet.setInput(0, 1, 'yield'); });
    r.mode.view.setZoom(zoom);
    drawNow(r);
    const two = texts.find((t) => t.text === '2' && t.clip)!, pd = texts.find((t) => t.text === 'PdCl')!;
    expect(two.y).toBeGreaterThan(pd.y);
    // (a digit stands on its baseline)
    expect(two.y).toBeLessThanOrEqual(two.clip!.y + two.clip!.h);
    // plain text beside it stays on the same line
    expect(texts.find((t) => t.text === 'yield')!.y).toBe(pd.y);
  });

  it.each([11, 20, 36, 72])('leaves room for g and p at %i pt, in the grid and while it is edited', (size) => {
    const r = rig();
    r.wb.edit('Type', () => { r.wb.sheet.setInput(0, 0, 'Typical yield (g)'); r.wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { size }); });
    drawNow(r);
    const t = texts.find((x) => x.text === 'Typical yield (g)')!;
    // (Calibri and Carlito: descent 512 of 2048 units, the hhea table's; a quarter of the size)
    expect(t.y + px(t.font) * 0.25).toBeLessThanOrEqual(t.clip!.y + t.clip!.h);
    expect(t.y - px(t.font) * 0.75).toBeGreaterThanOrEqual(t.clip!.y);
    r.mode.view.editCell();
    const box = document.querySelector<HTMLElement>('.sh-input')!;
    // (the box's border is 2 px, and its font's ascent 0.95 of the size where the browser gives none)
    expect(parseFloat(box.style.top) + 2 + parseFloat(box.style.paddingTop) + px(t.font) * 0.95).toBeCloseTo(t.y, 0);
  });

  it('grows the row for a larger part of the text', () => {
    const r = rig();
    r.wb.edit('Type', () => r.wb.sheet.setCell(0, 0, { input: 'a big word', runs: [{ text: 'a ' }, { text: 'big', size: 28 }, { text: ' word' }] }));
    drawNow(r);
    const big = texts.find((x) => x.text === 'big')!;
    expect(big.y - px(big.font) * 0.75).toBeGreaterThanOrEqual(big.clip!.y);
    expect(big.y + px(big.font) * 0.25).toBeLessThanOrEqual(big.clip!.y + big.clip!.h);
  });
});

describe('1579 ▸ dates in an opened Excel file', () => {
  // (day numbers by the 1900 date system, ECMA-376 Part 1 §18.17.4.1: 1 January 2025 is 45658)
  const AT = 45662 + (14 * 3600 + 30 * 60 + 15.25) / 86400;
  const CELLS: [number, string, string][] = [
    [45662, 'yyyy-mm-dd', '2025-01-05'],
    [45662, 'd-mmm-yy', '1/5/2025'],
    [45662, 'dd/mm/yyyy', '1/5/2025'],
    [AT, 'm/d/yyyy h:mm', '1/5/2025 2:30:15 PM'],
    [AT, 'yyyy-mm-dd hh:mm', '2025-01-05 14:30:15'],
    [0.25, 'h:mm', '6:00:00 AM'],
    [1.0625, '[h]:mm', '1/1/1900 1:30:00 AM'],
    [45662, '0.00', '45662'],
    [45662, '"day "0', '45662'],
    [-3, 'yyyy-mm-dd', '-3'],
    [9e9, 'yyyy-mm-dd', '9000000000'],
  ];
  async function opened(date1904 = false): Promise<Workbook> {
    const wb = new Workbook();
    wb.date1904 = date1904;
    wb.edit('Type', () => CELLS.forEach(([v, numFmt], r) => { wb.sheet.setInput(r, 0, String(v)); wb.sheet.patchStyle({ r1: r, c1: 0, r2: r, c2: 0 }, { numFmt }); }));
    return (await readXlsx(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }))).book;
  }

  it.each([['1900', false], ['1904', true]])('are edited as dates, and keep their value when nothing is changed (%s)', async (_, date1904) => {
    const book = await opened(date1904);
    const r = rig();
    r.mode.show({ book } as unknown as Tab);
    const v = r.mode.view, bar = r.priv.bar as HTMLTextAreaElement;
    CELLS.forEach(([value, , text], row) => {
      const edits = book.edits;
      v.select({ r1: row, c1: 0, r2: row, c2: 0 }, { r: row, c: 0 });
      expect(bar.value).toBe(text);
      v.editCell();
      expect(v.commitEdit(1)).toBe(true);
      expect(book.edits).toBe(edits);
      expect(book.sheet.value(row, 0)).toBe(value);
      // typed again, it is the same date
      book.edit('Type', () => book.sheet.typeInput(row, 0, text));
      expect(Math.abs(Number(book.sheet.value(row, 0)) - value)).toBeLessThan(1 / 86400);
    });
  });

  it('go into every selected cell with Ctrl+Enter, whole', async () => {
    const book = await opened();
    const r = rig();
    r.mode.show({ book } as unknown as Tab);
    const v = r.mode.view;
    v.select({ r1: 3, c1: 0, r2: 3, c2: 2 }, { r: 3, c: 0 });
    v.editCell();
    v.commitEdit(0, 0, true);
    expect([0, 1, 2].map((c) => book.sheet.value(3, c))).toEqual([AT, AT, AT]);
    expect(book.sheet.shownText(3, 2)).toBe('1/5/2025 14:30');
  });

  it('are found and replaced by date', async () => {
    const book = await opened(), s = book.sheet;
    expect(findCells(s, { text: '2025-01-05' }).map((h) => h.r)).toEqual([0, 4]);
    expect(findCells(s, { text: '1/5/2025' }).map((h) => h.r)).toEqual([1, 2, 3]);
    book.edit('Replace', () => expect(replaceCell(s, 1, 0, { text: '2025' }, '2026')).toBe(true));
    expect(s.shownText(1, 0)).toBe('5-Jan-26');
  });
});

describe('1579 ▸ a chart or a picture that starts in a frozen row', () => {
  /** Rows 1 and 2 and column A frozen, a chart from B1 and a text box from B2, scrolled down by 200 pixels. */
  function frozenRig(scroll = 200) {
    const r = rig(), s = r.wb.sheet, v = r.mode.view;
    r.wb.edit('Set up', () => {
      [['t', 'y'], ['1', '2'], ['2', '4']].forEach((row, i) => row.forEach((t, c) => s.setInput(i, c, t)));
      s.setCharts([{ ...chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'scatter')!, id: 7, at: { row: 0, col: 1, dx: 0, dy: 0 }, w: 200, h: 300 }]);
      s.setObjects([{ id: 9, kind: 'text', at: { row: 1, col: 5, dx: 0, dy: 0 }, w: 100, h: 300, text: 'note' }]);
      s.setFrozen(2, 1);
    });
    v.refresh();
    v.scroller.scrollTop = scroll;
    drawNow(r);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const priv = v as any;
    const top = v.cellRect(0, 1)!, freeze = top.y + 2 * top.h;
    return { r, s, v, priv, top, freeze };
  }

  it('keeps only its part in the frozen rows there, and scrolls the rest under the freeze line', () => {
    const { top, freeze } = frozenRig();
    const chart = images.filter((i) => i.w === 200 && i.h === 300);
    const still = chart.filter((i) => i.y === top.y), moved = chart.filter((i) => i.y === top.y - 200);
    expect(still.length).toBeGreaterThan(0);
    expect(moved.length).toBeGreaterThan(0);
    expect(still.length + moved.length).toBe(chart.length);
    for (const i of still) expect(i.clip!.y + i.clip!.h).toBe(freeze);
    for (const i of moved) expect(i.clip!.y).toBe(freeze);
    // the text box's words are in its top: scrolled out of sight, they aren't on the cells below
    for (const t of texts.filter((x) => x.text === 'note')) expect(t.y >= t.clip!.y && t.y <= t.clip!.y + t.clip!.h && t.clip!.y >= freeze).toBe(false);
  });

  it('is clicked where it shows', () => {
    const { priv, top, freeze } = frozenRig();
    const x = top.x + 20;
    expect(priv.chartAt(x, freeze - 5)?.chart.id).toBe(7);
    // 300 px tall, scrolled up by 200: it ends 100 px below the column letters
    expect(priv.chartAt(x, top.y + 95)?.chart.id).toBe(7);
    expect(priv.chartAt(x, top.y + 105)).toBeNull();
    const at = priv.boxIn(priv.regions()[0], priv.sheet.objects[0]);
    expect(priv.objectAt(at.x + 5, at.y + 295)?.o.id).toBe(9);
    expect(priv.objectAt(at.x + 5, at.y + 305)).toBeNull();
  });

  it('moves by as much as it is dragged, from either part', () => {
    const { priv, s, top, freeze } = frozenRig();
    for (const y of [freeze - 5, freeze + 20]) {
      const orig = s.charts[0];
      priv.dragChart({ kind: 'chart', pointer: 1, id: 7, how: 'move', x0: top.x + 20, y0: y, orig, moved: false }, top.x + 20, y + top.h);
      expect(priv.chartPreview.at).toEqual({ row: 1, col: 1, dx: 0, dy: 0 });
      priv.chartPreview = null;
    }
  });
});

describe('1579 ▸ Page Layout view', () => {
  it('scrolls up and left to page 1\'s own margins', () => {
    const r = rig(), v = r.mode.view, s = r.wb.sheet;
    const normal = v.cellRect(0, 0)!;
    r.wb.edit('Page Layout', () => { s.viewOpts = { ...s.viewOpts, layout: 'pageLayout' }; });
    v.refresh();
    v.scroller.scrollTop = 0;
    v.scroller.scrollLeft = 0;
    // (Excel's Normal margins: 0.75 in at the top and 0.7 in at the left, at 96 px to the inch)
    const at = v.cellRect(0, 0)!;
    expect(at.y - normal.y).toBeGreaterThanOrEqual(0.75 * 96);
    expect(at.x - normal.x).toBeGreaterThanOrEqual(0.7 * 96);
    // going to A1 from further down shows them too
    v.scroller.scrollTop = 900;
    v.scroller.scrollLeft = 400;
    v.reveal(0, 0);
    expect([v.scroller.scrollTop, v.scroller.scrollLeft]).toEqual([0, 0]);
  });
});

describe('1579 ▸ Insert Property Columns', () => {
  const contents = () => ({ atoms: [{ id: 1, x: 0, y: 0, element: 'O' }], bonds: [], captions: [], arrows: [], shapes: [] }) as never;

  it('puts its headings in the header row when the first compounds have no structure', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('Type', () => {
      ['Compound', 'Structure'].forEach((t, c) => s.setInput(0, c, t));
      ['1', '2', '3', '4'].forEach((t, i) => s.setInput(i + 1, 0, t));
      s.setStructure(3, 1, contents());
      s.setStructure(4, 1, contents());
    });
    r.priv.insertPropertyColumns(s, 1, [{ name: 'FORMULA' }, { name: 'MW' }], s.currentRegion(3, 1));
    expect([2, 3].map((c) => s.cell(0, c)?.input)).toEqual(['Formula', 'MW']);
    expect([1, 2].map((row) => s.cell(row, 2)?.input)).toEqual([undefined, undefined]);
    // a structure put in the first compound's row later is worked out too
    expect(s.defAt(1, 2)).not.toBeNull();
    expect(s.shownText(1, 3)).toBe('');
  });

  it('keeps to the heading right above the structures under a title', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('Type', () => {
      s.setInput(0, 0, 'Table 1. Products');
      ['Compound', 'Structure'].forEach((t, c) => s.setInput(1, c, t));
      s.setInput(2, 0, '1');
      s.setStructure(2, 1, contents());
    });
    r.priv.insertPropertyColumns(s, 1, [{ name: 'MW' }], { r1: 1, c1: 0, r2: 2, c2: 1 });
    expect(s.cell(1, 2)?.input).toBe('MW');
  });

  it('describes each property in whole words', () => {
    expect(shortHelp(PROPERTIES.CLOGP.help)).toBe('Calculated logP (atomic contributions)');
    for (const p of Object.values(PROPERTIES)) {
      const t = shortHelp(p.help);
      expect(t.split('(').length).toBe(t.split(')').length);
    }
  });
});

describe('1579 ▸ wrapped text', () => {
  const lines = (r: Rig) => { drawNow(r); return texts.filter((t) => t.clip && !/^\d+$|^[A-Z]$/.test(t.text)).map((t) => t.text); };

  it('breaks a word longer than its column onto more lines, and the row grows for them', () => {
    const r = rig(), s = r.wb.sheet;
    // (columns are 64 px wide with 3 px left at each side, letters 6 px: 9 to a line)
    r.wb.edit('Type', () => { s.setInput(0, 0, 'After recrystallization now'); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { wrap: true }); });
    expect(lines(r)).toEqual(['After', 'recrystal', 'lization', 'now']);
    for (const t of texts.filter((x) => x.text === 'now' || x.text === 'After')) {
      expect(t.y - 11).toBeGreaterThanOrEqual(t.clip!.y);
      expect(t.y + 4).toBeLessThanOrEqual(t.clip!.y + t.clip!.h);
    }
  });

  it('keeps characters whole, and copes with a very long word in a very narrow column', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('Type', () => { s.setInput(0, 0, '\u{1F9EA}'.repeat(20)); s.setInput(1, 1, 'x'.repeat(32000)); s.setColWidth(1, 5); for (const c of [0, 1]) s.patchStyle({ r1: c, c1: c, r2: c, c2: c }, { wrap: true }); });
    const t0 = performance.now();
    const got = lines(r);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(got.filter((t) => /[\uD800-\uDFFF]/.test(t)).every((t) => t.isWellFormed())).toBe(true);
  });
});

describe('1579 ▸ the Totals Row box', () => {
  it('is cleared when there is no room for the row', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('Type', () => {
      [['Solvent', 'Major'], ['THF', '70'], ['Mean', '70']].forEach((row, i) => row.forEach((t, c) => s.setInput(i, c, t)));
      s.setInput(3, 5, 'note');
      s.setTables([{ id: 1, name: 'Table1', range: { r1: 0, c1: 0, r2: 1, c2: 1 }, style: 'blue', header: true } as never]);
    });
    r.mode.view.select({ r1: 1, c1: 0, r2: 1, c2: 0 }, { r: 1, c: 0 });
    const box = document.querySelector<HTMLInputElement>('[data-table-opt=totals]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(r.flashes.join()).toContain('no room');
    expect(box.checked).toBe(false);
    // with room, it stays checked
    r.wb.edit('Clear', () => s.clear({ r1: 2, c1: 0, r2: 2, c2: 1 }, 'all'));
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(s.tables[0].totals).toBe(true);
    expect(box.checked).toBe(true);
  });
});

describe('1579 ▸ the formula bar beside a drawn structure', () => {
  it('shows its SMILES when it arrives, and leaves typing alone', () => {
    const r = rig(), s = r.wb.sheet;
    let answer: unknown = null;
    r.priv.chem.structure = () => answer ?? new CellError('#BUSY!');
    r.wb.edit('Paste', () => s.setStructure(0, 0, { atoms: [{ id: 1, x: 0, y: 0, element: 'O' }], bonds: [], captions: [], arrows: [], shapes: [] } as never));
    expect(r.priv.bar.value).toBe('');
    // (no source needed: the answer the test itself gives the grid)
    answer = { smiles: 'Cc1ccccc1' };
    r.priv.chem.onAnswers();
    expect(r.priv.bar.value).toBe('Cc1ccccc1');
    r.priv.nameBox.focus();
    r.priv.nameBox.value = 'B1';
    r.priv.chem.onAnswers();
    expect(r.priv.nameBox.value).toBe('B1');
    // (the side panel, drawn after this, needs every property: back to waiting for them)
    answer = null;
  });
});

describe('1579 ▸ cells with a structure copied into a document or onto a slide', () => {
  /** Ethanol drawn with a compound number under it. */
  const ethanol = () => {
    const d = new Doc();
    d.edit('Draw', () => {
      const L = d.style.bondLength;
      const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 6), o = d.addAtom(1.5 * L, 0.8 * L, 8);
      d.addBond(a.id, b.id, 1); d.addBond(b.id, o.id, 1);
      d.addCaption({ x: L, y: 2.5 * L, runs: [{ text: '1a', bold: true }], justify: 'left' });
    });
    return d.contents();
  };
  const SMILES = 'CCO';

  /** A1:B2 copied, with ethanol in A1 (`hide`: under a hidden row, which the copy leaves out): what went on the clipboard. */
  async function copied(hide = false): Promise<{ own: string; text: string; html: string; r: Rig }> {
    let put = { own: '', text: '', html: '' };
    const r = rig(['Sheet1'], { writeCells: async (own, text, html) => { put = { own, text, html }; } }), s = r.wb.sheet;
    r.priv.chem.structure = () => ({ smiles: SMILES });
    r.wb.edit('Type', () => {
      const at = hide ? 1 : 0;
      if (hide) { s.setInput(0, 0, 'hidden'); s.setRowHidden(0, true); }
      s.setStructure(at, 0, ethanol());
      s.setInput(at, 1, 'Ethanol'); s.setInput(at + 1, 0, 'Water'); s.setInput(at + 1, 1, '18');
    });
    const R = { r1: 0, c1: 0, r2: hide ? 2 : 1, c2: 1 };
    r.mode.view.select(R, { r: 0, c: 0 });
    await r.mode.copy();
    r.priv.chem.structure = () => new CellError('#BUSY!');
    return { ...put, r };
  }
  const words = (runs: { text: string }[]) => runs.map((x) => x.text).join('');

  async function pasteInDocument(got: { text: string; html?: string }) {
    const { docMode } = await import('./doc-mode-harness');
    const { dm, f } = await docMode({ runs: [], paras: [{}] });
    const d = dm as unknown as { host: object };
    const was = d.host as Record<string | symbol, unknown>;
    d.host = new Proxy({}, { get: (_t, k) => (k === 'readPaste' ? async () => got : was[k]) });
    await dm.paste(null);
    const table = Object.values(f.t.objects).find((o) => o.kind === 'table') as { table: TableData } | undefined;
    return { f, table: table?.table };
  }

  it('gives other programs the SMILES as before', async () => {
    const c = await copied();
    expect(c.text).toBe('CCO\tEthanol\r\nWater\t18\r\n');
    expect(c.html).toContain('>CCO</td>');
    expect(c.html).not.toContain('<img');
  });

  it('puts the drawing in the cell of a document\'s table, in one step', async () => {
    const { text, html } = await copied();
    const { f, table } = await pasteInDocument({ text, html });
    const run = table!.rows[0][0].runs;
    expect(run).toHaveLength(1);
    const o = f.t.objects[run[0].obj!];
    expect(o?.kind === 'drawing' && o.contents.atoms.length).toBe(3);
    expect(words(table!.rows[0][1].runs)).toBe('Ethanol');
    expect(words(table!.rows[1][0].runs)).toBe('Water');
    f.ed.undo();
    expect(Object.keys(f.t.objects)).toHaveLength(0);
  }, 60000);

  it('finds the cell when a hidden row was left out of the copy', async () => {
    const { text, html } = await copied(true);
    const { f, table } = await pasteInDocument({ text, html });
    expect(table!.rows).toHaveLength(2);
    expect(f.t.objects[table!.rows[0][0].runs[0].obj!]?.kind).toBe('drawing');
  }, 60000);

  it('keeps the words of a table that is not that copy, or was changed since', async () => {
    const { text, html } = await copied();
    const none = await pasteInDocument({ text, html: html.replace(/ data-cw-copy="[^"]*"/, '') });
    expect(words(none.table!.rows[0][0].runs)).toBe(SMILES);
    const changed = await pasteInDocument({ text, html: html.replace('>CCO<', '>CCN<') });
    expect(words(changed.table!.rows[0][0].runs)).toBe('CCN');
    expect(Object.values(changed.f.t.objects).some((o) => o.kind === 'drawing')).toBe(false);
  }, 60000);

  it('draws the structure in the cell of a slide\'s table, its number under it', async () => {
    const { text, html } = await copied();
    const { pastedTable } = await import('../src/io/table-clip');
    const { tableWithStructures } = await import('../src/ui/pasted-cell-drawings');
    const rows = pastedTable(html, text)!;
    const doc = new Doc();
    const width = (t: string, size: number) => arialWidth(t, size);
    const layoutOf = (t: TableData) => layoutTable(t, doc.style.captionSize, width);
    const o = { text: width, measure: plainMeasure, layoutOf };
    const { table, place } = tableWithStructures(rows, doc.style, o);
    expect(words(table.rows[0][0].runs)).toBe('1a');
    let id = 0;
    doc.edit('Paste Table', () => {
      const lay = layoutOf(table);
      id = doc.addShape({ kind: 'table', x1: 50, y1: 80, x2: 50 + lay.width, y2: 80 + lay.height, table }).id;
      place(doc, { x: 50, y: 80 });
      const before = new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before);
      refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
    });
    const s = doc.shapes.get(id)!;
    expect(doc.atoms.size).toBe(3);
    expect(tableContents(doc, s, layoutOf)).toHaveLength(3);
    expect(s.table!.rows[0][0].fig).toEqual(table.rows[0][0].fig);
    doc.undo();
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
    // a table too tall for the slide has its structures drawn smaller
    const small = tableWithStructures(rows, doc.style, { ...o, area: { x1: 0, y1: 0, x2: 400, y2: layoutOf(table).height - 4 } });
    expect(layoutOf(small.table).height).toBeLessThan(layoutOf(table).height - 4);
  }, 60000);
});

describe('1579 ▸ a text box from a slide pasted into a cell', () => {
  const box = (runs: TextRun[], y = 0) => ({ id: y + 1, x: 0, y, runs, justify: 'left' as const });
  const drawing = (over: Partial<Contents>): Contents => ({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [], ...over });
  const put = async (d: Contents, what: 'all' | 'values' = 'all') => {
    const r = rig(['Sheet1'], { readCells: async () => ({ drawing: d, foreign: true }) });
    await r.mode.paste(null, what);
    return r;
  };

  it('puts the words in as text', async () => {
    const r = await put(drawing({ captions: [box([{ text: 'Total yield 72', size: 20, formula: true }])] }));
    const cell = r.wb.sheet.cell(0, 0)!;
    expect(cell.input).toBe('Total yield 72');
    expect(cell.structure).toBeUndefined();
    expect(r.flashes.join()).not.toContain('structure');
    r.wb.undo();
    expect(r.wb.sheet.cell(0, 0)?.input).toBeUndefined();
    // (Paste Values too: they are values)
    expect((await put(drawing({ captions: [box([{ text: '72' }])] }), 'values')).wb.sheet.values.get(0)).toBe(72);
  });

  it('gives each paragraph a row, and keeps bold and lowered text', async () => {
    const r = await put(drawing({ captions: [box([{ text: 'second' }], 50), box([{ text: 'K', italic: true }, { text: 'd', sub: true }, { text: ' (nM)\nlast', bold: true }])] }));
    const s = r.wb.sheet;
    expect([0, 1, 2].map((i) => s.cell(i, 0)?.input)).toEqual(['Kd (nM)', 'last', 'second']);
    expect(s.cell(0, 0)!.runs).toEqual([{ text: 'K', italic: true }, { text: 'd', pos: 'sub' }, { text: ' (nM)', bold: true }]);
  });

  it('goes in as text from Split view too', () => {
    const r = rig();
    r.mode.putStructure(drawing({ captions: [box([{ text: 'Total yield 72' }])] }));
    expect(r.wb.sheet.cell(0, 0)?.input).toBe('Total yield 72');
    expect(r.wb.sheet.cell(0, 0)?.structure).toBeUndefined();
  });

  it('is still a drawing when there is more than text', async () => {
    const outline = { id: 9, kind: 'rect' as const, x1: 0, y1: 0, x2: 40, y2: 20 };
    const r = await put(drawing({ captions: [box([{ text: 'heat' }])], shapes: [outline] }));
    expect(r.wb.sheet.cell(0, 0)?.structure).toBeDefined();
  });
});
