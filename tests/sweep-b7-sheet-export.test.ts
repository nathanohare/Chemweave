// @vitest-environment jsdom
//
// Bug sweep, batch 7: spreadsheet details (quoted sheet names in formulas from a file, LINEST with
// a large offset, Solver's limit, the weekday series, the Fitted Line in Cells note, the Theme
// menu, Compound look-ups, the pictures kept by the grid) and the vector pictures (EMF+ bitmaps
// used twice, see-through text in SVG, a damaged EMF polyline). Each test failed before its fix.
// No chemistry values: the numbers are made up, or built from a known line or calendar.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Workbook, Sheet } from '../src/sheet/workbook';
import { readFileFormula } from '../src/sheet/array-formulas';
import { excelFunctionNames } from '../src/io/xlsx';
import { leastSquares } from '../src/sheet/stats';
import { buildProblem } from '../src/sheet/solver-sheet';
import type { SolverModel } from '../src/sheet/solver';
import { addDate } from '../src/sheet/data-tools';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';
import { SheetLook } from '../src/ui/sheet-look-ui';
import { chartFromRange } from '../src/sheet/chart';
import { cellStylePatch, cellStyleBorders } from '../src/sheet/cell-styles';
import { WORKBOOK_THEMES, DEFAULT_THEME } from '../src/sheet/themes';
import { playEmfPlus } from '../src/render/emf-plus';
import { emfToSvg } from '../src/render/emf-read';
import { VectorContext } from '../src/render/vector';
import { itemsToSvg } from '../src/render/svg';
import { layoutText } from '../src/text/layout';
import { drawLayout } from '../src/text/draw';
import type { TextRun } from '../src/model';

const A = (s: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(s)!;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  return [Number(m[2]) - 1, col - 1] as const;
};
const range = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
const lastDialog = () => [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;
const buttonOf = (d: HTMLElement, text: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

/** A view of a workbook, for the windows that don't need a grid. */
function fakeView(wb: Workbook, sel = range(0, 0, 0, 0)) {
  return {
    wb,
    get sheet() { return wb.sheets[wb.active]; },
    get sel() { return { range: sel, active: { r: sel.r1, c: sel.c1 } }; },
    editing: null, commitEdit() {}, select() {}, selectCell() {}, refresh() {}, focus() {}, pickChart() {},
    place: () => undefined, clearOfCharts: (c: unknown) => c, areas: () => [sel],
  };
}

afterEach(() => { document.body.replaceChildren(); });

describe('Quoted sheet names in formulas from a file (1)', () => {
  it('keeps _xlfn. inside a quoted sheet name, and takes it off the function', () => {
    // a sheet called "_xlfn.Data" is allowed; only the prefix on IFS is Excel's
    expect(readFileFormula("'_xlfn.Data'!A1+_xlfn.IFS(A1>0,1,TRUE,2)")).toBe("='_xlfn.Data'!A1+IFS(A1>0,1,TRUE,2)");
    // a quote mark inside text, and text holding a quote that looks like a sheet name
    expect(readFileFormula(`"it's _xlfn.x"&'_xlws.Raw'!B2`)).toBe(`="it's _xlfn.x"&'_xlws.Raw'!B2`);
  });

  it('writes no prefix inside a quoted sheet name that looks like a newer function', () => {
    // a sheet called IFS(1): its name is not a call
    expect(excelFunctionNames("'IFS(1)'!A1+IFS(A1>0,1,TRUE,2)")).toBe("'IFS(1)'!A1+_xlfn.IFS(A1>0,1,TRUE,2)");
  });
});

describe('LINEST with a large offset (2)', () => {
  it('keeps a predictor whose values are 1E13 plus a small spread', () => {
    // y = 3 + 2 i at x = 1E13 + i, i = 0..9 (exact in binary64, below 2^53): slope 2, and the line
    // meets x = 1E13 at y = 3, so the intercept is 3 - 2E13
    const xs = Array.from({ length: 10 }, (_, i) => [1e13 + i]);
    const y = Array.from({ length: 10 }, (_, i) => 3 + 2 * i);
    const fit = leastSquares(y, xs, true)!;
    expect(fit.coef[0]).toBeCloseTo(2, 9);
    expect(fit.intercept).toBeCloseTo(3 - 2e13, 0);
    expect(fit.df).toBe(8);
  });

  it('LINEST on a sheet gives that slope', () => {
    const wb = new Workbook();
    wb.edit('fill', () => {
      for (let i = 0; i < 10; i++) { wb.sheet.setInput(i, 0, String(3 + 2 * i)); wb.sheet.setInput(i, 1, String(1e13 + i)); }
      wb.sheet.setInput(0, 4, '=INDEX(LINEST(A1:A10,B1:B10),1,1)');
    });
    expect(wb.sheet.value(...A('E1'))).toBeCloseTo(2, 9);
  });

  it('still drops a column that does not vary', () => {
    // every x the same (0.1, with rounding noise of the kind 0.3 - 0.2 leaves): not a predictor
    const xs = [[0.1], [0.3 - 0.2], [0.1], [0.3 - 0.2], [0.1]];
    const fit = leastSquares([1, 2, 3, 4, 6], xs, true)!;
    expect(fit.coef[0]).toBe(0);
  });
});

describe('Solver variable cells (3)', () => {
  it('refuses a huge block of variable cells at once, without listing its cells', () => {
    const wb = new Workbook();
    wb.edit('model', () => wb.sheet.setInput(0, 25, '=A1*2'));
    const model: SolverModel = { objective: '$Z$1', goal: 'max', vars: '$A$1:$H$1048576', constraints: [], nonNegative: true, engine: 'simplex' } as SolverModel;
    const t0 = performance.now();
    const got = buildProblem(wb, wb.sheet, model);
    expect(got).toBe('Solver takes at most 200 variable cells.');
    // (listing 8 million cells took seconds, and a whole sheet of them ran out of memory)
    expect(performance.now() - t0).toBeLessThan(100);
  });

  it('counts cells in overlapping blocks once', () => {
    const wb = new Workbook();
    wb.edit('model', () => wb.sheet.setInput(0, 25, '=A1*2'));
    const model = { objective: '$Z$1', goal: 'max', vars: '$A$1:$A$150,$A$100:$A$200', constraints: [], nonNegative: true, engine: 'simplex' } as SolverModel;
    const got = buildProblem(wb, wb.sheet, model);
    // 200 different cells: the most there can be
    expect(typeof got).toBe('object');
    expect((got as { vars: number[] }).vars).toHaveLength(200);
  });
});

describe('Weekday series (4)', () => {
  // 1 January 2024 is a Monday (the calendar); Excel's serial for it is 45292
  const MON = 45292;

  it('counts weekdays forward from a Monday, a Friday and a weekend day', () => {
    expect(addDate(MON, 1, 'weekday')).toBe(MON + 1);       // Tuesday
    expect(addDate(MON, 5, 'weekday')).toBe(MON + 7);       // the Monday after
    expect(addDate(MON, 7, 'weekday')).toBe(MON + 9);       // Wednesday of the week after
    expect(addDate(MON, 10, 'weekday')).toBe(MON + 14);
    expect(addDate(MON + 4, 1, 'weekday')).toBe(MON + 7);   // Friday + 1: Monday
    expect(addDate(MON + 5, 1, 'weekday')).toBe(MON + 7);   // Saturday + 1: Monday
    expect(addDate(MON + 6, 1, 'weekday')).toBe(MON + 7);   // Sunday + 1: Monday
    expect(addDate(MON + 5, 0, 'weekday')).toBe(MON + 5);   // no steps, no move
    expect(addDate(MON + 5, 6, 'weekday')).toBe(MON + 14);  // Saturday + 6: the Monday after next
  });

  it('counts weekdays back', () => {
    expect(addDate(MON, -1, 'weekday')).toBe(MON - 3);      // the Friday before
    expect(addDate(MON, -5, 'weekday')).toBe(MON - 7);
    expect(addDate(MON + 5, -1, 'weekday')).toBe(MON + 4);  // Saturday - 1: Friday
    expect(addDate(MON + 6, -1, 'weekday')).toBe(MON + 4);  // Sunday - 1: Friday
    expect(addDate(MON + 5, -5, 'weekday')).toBe(MON);      // Saturday - 5: Monday
    expect(addDate(MON + 5, -6, 'weekday')).toBe(MON - 3);
  });

  it('keeps the time of day', () => {
    expect(addDate(MON + 0.75, 2, 'weekday')).toBe(MON + 2.75);
  });

  it('agrees with counting day by day, over every start and a run of steps', () => {
    const day = (serial: number) => new Date(Date.UTC(1899, 11, 30) + serial * 86400000).getUTCDay(); // 2024 is after 1900: JS's own calendar
    for (let start = MON; start < MON + 14; start++) {
      for (let n = -30; n <= 30; n++) {
        let want = start;
        for (let left = Math.abs(n); left > 0;) { want += Math.sign(n); const d = day(want); if (d !== 0 && d !== 6) left--; }
        expect(addDate(start, n, 'weekday')).toBe(want);
      }
    }
  });

  it('takes no longer for a million weekdays than for ten', () => {
    // (the series asked for every item from the first, day by day: its total time grew with the square of the length)
    const t0 = performance.now();
    // 3 000 000 weekdays is 600 000 whole weeks
    expect(addDate(MON, 3_000_000, 'weekday')).toBe(MON + 600_000 * 7);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('Fitted Line in Cells and hidden rows (5)', () => {
  const noteOf = async (hide: boolean) => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => {
      for (let r = 0; r < 5; r++) { wb.sheets[0].setInput(r, 0, String(r)); wb.sheets[0].setInput(r, 1, String(r * 3)); }
      if (hide) wb.sheets[0].setRowHidden(2, true);
    });
    const scatter = chartFromRange(wb.sheets[0], range(0, 0, 4, 1), 'scatter');
    const charts = new SheetCharts({ view: fakeView(wb) as never, flash: vi.fn(), edit: () => {} });
    charts.target = { get: () => scatter, set: () => {}, remove: () => {} };
    const done = charts.fitToCells(0);
    await wait(5);
    const d = lastDialog();
    // (the note sits behind the "i" beside the title)
    const note = d.textContent + [...d.querySelectorAll<HTMLElement>('[data-tip]')].map((i) => i.dataset.tip).join(' ');
    buttonOf(d, 'Cancel').click();
    await done;
    return note;
  };

  it('says that hidden rows are counted by the formulas though the chart leaves them out', async () => {
    const note = await noteOf(true);
    expect(note).toContain('hidden');
    expect(note).toContain('STEYX');
  });

  it('says nothing about it when no row is hidden', async () => {
    expect(await noteOf(false)).not.toContain('hidden');
  });
});

describe('Changing the theme keeps what was set by hand (7)', () => {
  it('leaves Italic and a size typed over a Heading 1 cell, and moves its colours', () => {
    const wb = new Workbook();
    const lab = WORKBOOK_THEMES.find((t) => t.name === 'Lab Notebook')!;
    wb.edit('style', () => {
      wb.sheet.setInput(0, 0, 'Plain heading');
      wb.sheet.setInput(1, 0, 'Edited heading');
      wb.sheet.patchStyle(range(0, 0, 1, 0), cellStylePatch('Heading 1', null));
      wb.sheet.patchStyle(range(0, 0, 1, 0), { borders: cellStyleBorders('Heading 1', null) });
      wb.sheet.patchStyle(range(1, 0, 1, 0), { italic: true, size: 20 });
    });
    const look = new SheetLook({ view: fakeView(wb) as never, edit: (label, fn) => wb.edit(label, () => fn(wb.sheet)), flash: vi.fn() });
    look.setTheme(lab, 'Theme');
    const plain = wb.sheet.styleAt(0, 0)!, edited = wb.sheet.styleAt(1, 0)!;
    // (Heading 1's text is the theme's Text 2 colour, its line the theme's Accent 1)
    expect(plain.color).toBe(lab.colors[2]);
    expect(plain.color).not.toBe(DEFAULT_THEME.colors[2]);
    expect(plain.borders?.bottom?.color).toBe(lab.colors[4]);
    expect(edited.color).toBe(lab.colors[2]);
    expect(edited.italic).toBe(true);
    expect(edited.size).toBe(20);
    expect(edited.bold).toBe(true);
    // the heading nobody changed has no Italic and keeps its own size and Bold
    expect(plain.italic).toBeFalsy();
    expect(plain.size).toBe(15);
    expect(plain.bold).toBe(true);
    // one step back
    wb.undo();
    expect(wb.sheet.styleAt(1, 0)!.color).toBe(DEFAULT_THEME.colors[2]);
  });

  it('leaves borders put on by hand', () => {
    const wb = new Workbook();
    const lab = WORKBOOK_THEMES.find((t) => t.name === 'Lab Notebook')!;
    wb.edit('style', () => {
      wb.sheet.setInput(0, 0, 'Heading');
      wb.sheet.patchStyle(range(0, 0, 0, 0), cellStylePatch('Heading 4', null));
      wb.sheet.patchStyle(range(0, 0, 0, 0), { borders: { top: { style: 'thin', color: '#ff0000' } } });
    });
    const look = new SheetLook({ view: fakeView(wb) as never, edit: (label, fn) => wb.edit(label, () => fn(wb.sheet)), flash: vi.fn() });
    look.setTheme(lab, 'Theme');
    expect(wb.sheet.styleAt(0, 0)!.borders?.top?.color).toBe('#ff0000');
    expect(wb.sheet.styleAt(0, 0)!.color).toBe(lab.colors[2]);
  });
});

describe('Compound conversion over a big selection (8)', () => {
  // counts the cells asked for, one by one
  const asked = { n: 0 };
  const original = Sheet.prototype.cell;
  beforeEach(() => { Sheet.prototype.cell = function (this: Sheet, r: number, c: number) { asked.n++; return original.call(this, r, c); }; });
  afterEach(() => { Sheet.prototype.cell = original; });

  it('reads only the cells in use, in row order, not every cell of the rectangle', () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => {
      wb.sheets[0].setInput(0, 0, 'Aspirin');
      wb.sheets[0].setInput(19999, 25, 'Caffeine');
      wb.sheets[0].setInput(19999, 0, 'Ethanol');
    });
    const ui = new SheetCompounds({ view: fakeView(wb, range(0, 0, 19999, 25)) as never, flash: vi.fn(), edit: () => {}, editSheet: () => true });
    asked.n = 0;
    const list = (ui as unknown as { targets(only: boolean): { r: number; c: number; shown: string }[] }).targets(false);
    expect(list.map((t) => [t.r, t.c, t.shown])).toEqual([[0, 0, 'Aspirin'], [19999, 0, 'Ethanol'], [19999, 25, 'Caffeine']]);
    // (20 000 rows by 26 columns of an empty rectangle were asked one by one)
    expect(asked.n).toBeLessThan(100);
  });

  it('still reads a small block cell by cell, row by row', () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => { wb.sheets[0].setInput(0, 1, 'B'); wb.sheets[0].setInput(1, 0, 'C'); wb.sheets[0].setInput(0, 0, 'A'); });
    const ui = new SheetCompounds({ view: fakeView(wb, range(0, 0, 1, 1)) as never, flash: vi.fn(), edit: () => {}, editSheet: () => true });
    const list = (ui as unknown as { targets(only: boolean): { shown: string }[] }).targets(false);
    expect(list.map((t) => t.shown)).toEqual(['A', 'B', 'C']);
  });
});

describe('Pictures of closed workbooks (9)', () => {
  let frames: FrameRequestCallback[] = [];
  const made = { images: 0 };
  beforeEach(() => {
    frames = [];
    made.images = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('Image', class { complete = true; naturalWidth = 1; onload: (() => void) | null = null; src = ''; constructor() { made.images++; } });
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'canvas' ? document.createElement('canvas') : () => undefined), set: () => true });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps each workbook\'s decoded pictures with that workbook, so a closed one\'s can go', () => {
    const host = new Proxy({ structureBox: () => ({ w: 100, h: 75 }), structureBitmap: () => null } as Partial<SheetViewHost>, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => false) }) as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, host);
    const one = new Workbook(['A']), two = new Workbook(['B']);
    const picture = (view as unknown as { objectImage(src: string): unknown });
    const src = 'data:image/png;base64,iVBORw0KGgo=';
    view.show(one);
    picture.objectImage(src); picture.objectImage(src);
    expect(made.images).toBe(1);
    view.show(two);
    picture.objectImage(src);
    // (the picture of the first workbook is not kept for the second: a single table of every picture ever shown never let one go)
    expect(made.images).toBe(2);
    view.show(one);
    picture.objectImage(src);
    expect(made.images).toBe(2);
  });
});

// ---------------------------------------------------------------- vector pictures

/** One EMF+ record: type, flags, size, data size, data. */
function record(type: number, flags: number, data: number[]): number[] {
  const size = 12 + data.length;
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  return [type & 255, type >> 8, flags & 255, flags >> 8, ...u32(size), ...u32(data.length), ...data];
}
const u32le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const f32le = (v: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); return [...new Uint8Array(b.buffer)]; };

describe('An EMF+ bitmap drawn twice (10)', () => {
  it('writes its data once, however many times it is placed', () => {
    // a compressed bitmap (PNG signature, then 3000 bytes of stand-in data), object 0, type Image (5)
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 3000 }, (_, i) => (i * 7) & 255)];
    const image = [...u32le(0xdbc01002), ...u32le(1), ...u32le(10), ...u32le(10), ...u32le(0), ...u32le(0), ...u32le(1), ...png];
    const draw = (x: number) => record(0x401a, 0, [...u32le(0), ...u32le(2), ...f32le(0), ...f32le(0), ...f32le(10), ...f32le(10), ...f32le(x), ...f32le(0), ...f32le(10), ...f32le(10)]);
    const stream = new Uint8Array([...record(0x4008, (5 << 8) | 0, image), ...draw(0), ...draw(20), ...draw(40)]);
    const help = {
      png: () => new Uint8Array(),
      base64: (b: Uint8Array) => btoa(String.fromCharCode(...b)),
      metafile: () => null,
    };
    const got = playEmfPlus([stream], [0, 0, 100, 100], help);
    expect(got.images).toBe(3);
    const all = got.defs.join('') + got.body.join('');
    const data = btoa(String.fromCharCode(...png));
    expect(all.split(data).length - 1).toBe(1);
    // each placement refers to it
    const ids = [...all.matchAll(/<image id="(emfimg\d+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(1);
    expect(got.body.join('').split(`href="#${ids[0]}"`).length - 1).toBe(3);
  });
});

describe('Fully see-through text in SVG (11)', () => {
  const measure = (t: string, size: number) => [...t].length * size * 0.5;
  function svgOf(runs: TextRun[]): string {
    const lay = layoutText({ runs, justify: 'left' }, 10, measure);
    const v = new VectorContext();
    drawLayout(v as unknown as CanvasRenderingContext2D, lay, 0, 20);
    return itemsToSvg(v.items, { x1: 0, y1: 0, x2: 100, y2: 40 });
  }

  it('draws text with transparency 100 % at no opacity', () => {
    const svg = svgOf([{ text: 'Ghost', size: 10, color: '#112233', transparency: 1 }]);
    expect(svg).toContain('fill="#112233" fill-opacity="0"');
  });

  it('draws half see-through text at half opacity, and the next run as it was', () => {
    const svg = svgOf([{ text: 'Half', size: 10, color: '#112233', transparency: 0.5 }, { text: 'Solid', size: 10, color: '#112233' }]);
    expect(svg).toContain('fill="#112233" fill-opacity="0.5"');
    // (the second text, with no effect, carries no opacity)
    expect(svg).toMatch(/fill="#112233"[^>]*>Solid</);
    expect(svg).not.toMatch(/fill-opacity="[^"]*"[^>]*>Solid</);
  });

  it('records globalAlpha in the colours of a path, and gives it back after restore', () => {
    const v = new VectorContext();
    v.save();
    v.globalAlpha = 0.25;
    v.fillStyle = '#ff0000';
    v.fillRect(0, 0, 10, 10);
    v.restore();
    v.fillRect(0, 0, 10, 10);
    expect(v.globalAlpha).toBe(1);
    const fills = v.items.map((i) => (i.kind === 'path' ? i.fill : ''));
    expect(fills).toEqual(['rgba(255, 0, 0, 0.25)', '#000']);
  });
});

describe('A damaged EMF polyline (12)', () => {
  /** An EMF of 1000 x 500 pixels with one record (type, then its 32-bit fields), and an end record. */
  function emf(type: number, ...ints: number[]): Uint8Array {
    const header = new DataView(new ArrayBuffer(108));
    const h = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    h.forEach((v, i) => header.setInt32(i * 4, v | 0, true));
    const words = [type, 8 + ints.length * 4, ...ints, 14, 20, 0, 16, 20];
    const out = new Uint8Array(108 + words.length * 4);
    out.set(new Uint8Array(header.buffer));
    const dv = new DataView(out.buffer);
    words.forEach((v, i) => dv.setInt32(108 + i * 4, v | 0, true));
    return out;
  }

  it('reads only the points the record holds, not the next record\'s numbers', () => {
    // Polyline: bounds, a count of 3, but room for 2 points (100,100) and (600,100). The end
    // record that follows begins 14, 20: read as a third point it draws a line to (14, 20)
    const svg = emfToSvg(emf(4, 0, 0, 1000, 500, 3, 100, 100, 600, 100))?.svg ?? '';
    expect(svg).toContain('M100 100L600 100');
    expect(svg).not.toMatch(/L14 20/);
  });

  it('a PolyPolyline claiming more lines than it has room for does not read on', () => {
    // (a count of four billion lines took four billion steps)
    const t0 = performance.now();
    const svg = emfToSvg(emf(7, 0, 0, 1000, 500, 0xffffffff, 2, 2, 100, 100, 600, 100));
    expect(svg === null || typeof svg.svg === 'string').toBe(true);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
