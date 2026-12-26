// @vitest-environment jsdom
//
// One chart everywhere: a chart in Canvas, Presentation, Design and Document modes is edited in
// the chart pane beside the page (its data in a grid, every setting Spreadsheet mode's chart has),
// and the page's chart follows each change. Also the Sensitivity Screen template, in the pane and
// in Spreadsheet mode, saved and read back in every format a chart goes to.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { ChartBox, boxData, newChartBox, sizedBox, CHART_PRESETS, sensitivityScreenBox, SENSITIVITY_CONDITIONS, placeBoxChart, presetSpot } from '../src/sheet/chart-box';
import { chartData } from '../src/sheet/chart';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, keyOf } from '../src/sheet/refs';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import type { Contents } from '../src/model';
import { openChartPane, closeChartPane, flushChartPane, chartPaneBinding, boxPrint, type ChartBinding } from '../src/ui/chart-editor';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { Doc, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { writeXlsx, readXlsx } from '../src/io/xlsx';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

describe('the Sensitivity Screen template', () => {
  // The condition-based sensitivity screen: L. Pitzer, F. Schäfers, F. Glorius, Angew. Chem. Int.
  // Ed. 2019, 58, 8572–8576 (doi:10.1002/anie.201901935). The ten parameters and the radar diagram:
  // p. 8573 and Supporting Information Table S1 (p. S12); the deviation relative to the standard
  // yield, with the axis from +50% at the center to −100% at the rim every 25%: SI p. S14 and the
  // radar template of its SI (p. S38). Listed again in F. R. Schäfer, L. Lückemeier, F. Glorius,
  // Chem. Sci. 2024, 15, 14548–14555 (doi:10.1039/d4sc03017f). The numbers in the template are
  // examples, not data from either paper.
  it('is a radar chart of each condition against the standard conditions', () => {
    const b = sensitivityScreenBox();
    expect(b.chart.kind).toBe('radar');
    expect(CHART_PRESETS.map((p) => p.id)).toContain('sensitivity');
    const [change, standard] = boxData(b);
    expect(change.cats).toEqual([...SENSITIVITY_CONDITIONS]);
    // one condition changed at a time, clockwise from the top as in the method's diagram
    expect(SENSITIVITY_CONDITIONS).toEqual(['High C', 'Low C', 'H₂O', 'Low O₂', 'High O₂', 'Low T', 'High T', 'Low I', 'High I', 'Big Scale']);
    expect(change.ys).toHaveLength(10);
    // the standard conditions are the 0% ring; +50% at the center, −100% (no product) at the rim
    expect(standard.ys.every((v) => v === 0)).toBe(true);
    expect(b.chart.y).toMatchObject({ min: -100, max: 50, step: 25, reverse: true });
    expect(b.chart.series[1].dash).toBe('dash');
  });

  it('can be retyped like any chart: its data are cells', () => {
    const b = sensitivityScreenBox();
    expect(b.cells[0]).toEqual(['Condition', 'Deviation (%)', 'Standard conditions']);
    const cells = b.cells.map((r) => [...r]);
    cells[4][1] = '-50';
    expect(boxData({ ...b, cells })[0].ys[3]).toBe(-50);
  });

  it('goes into a sheet where it is put, its chart charting the cells there', () => {
    const b = sensitivityScreenBox();
    const wb = new Workbook(['Results']);
    const s = wb.sheet;
    wb.build(() => b.cells.forEach((row, r) => row.forEach((t, c) => s.setInput(5 + r, 3 + c, t))));
    const chart = placeBoxChart(b, 'Results', 5, 3);
    expect(chart.series[0].y).toBe('=Results!$E$7:$E$16');
    expect(chart.series[0].x).toBe('=Results!$D$7:$D$16');
    expect(chart.series[0].name).toBe('=Results!$E$6');
    const d = chartData(wb, s, chart);
    expect(d[0].ys).toEqual(boxData(b)[0].ys);
    expect(d[0].cats).toEqual([...SENSITIVITY_CONDITIONS]);
    // a sheet name that needs quotes
    expect(placeBoxChart(b, "Day's runs", 0, 0).series[0].y).toBe("='Day''s runs'!$B$2:$B$11");
  });

  describe('put in Spreadsheet mode over cells that hold something', () => {
    const empty: Contents = { atoms: [], bonds: [], arrows: [], shapes: [], captions: [] };
    const sens = CHART_PRESETS.find((p) => p.id === 'sensitivity')!;
    /** A sheet with a structure in B2 (the cell's only content), and a stand-in view and host that record what the template does. */
    function sheetWith(fill: (s: Workbook['sheet']) => void) {
      const wb = new Workbook(['Sheet1']);
      const s = wb.sheet;
      wb.build(() => fill(s));
      const flashed: string[] = [];
      let at = { r: 1, c: 1 };
      const view = { sheet: s, sel: { get active() { return at; } }, clearOfCharts: (c: unknown) => c, pickChart: () => {}, focus: () => {} };
      const charts = new SheetCharts({ view: view as never, edit: (label, fn) => wb.edit(label, () => fn(s)), flash: (m) => { flashed.push(m); } });
      return { wb, s, charts, flashed, select: (r: number, c: number) => { at = { r, c }; } };
    }

    it('finds a place clear of cells with a structure or a link', () => {
      const rows = sensitivityScreenBox().cells.length, cols = sensitivityScreenBox().cells[0].length;
      const { s } = sheetWith((x) => {
        x.setCell(1, 1, { structure: makeStructure(empty) });
        x.setCell(5, 4, { link: 'https://example.org' });
      });
      // the template does not fit on the structure's cell, nor on a range that holds the link
      expect(presetSpot(s, 1, 1, rows, cols)).toEqual({ row: s.lastRow + 2, col: 0 });
      expect(presetSpot(s, 0, 3, rows, cols)).toEqual({ row: s.lastRow + 2, col: 0 });
      // and it goes where the selected cell is when everything there is empty
      expect(presetSpot(s, 20, 5, rows, cols)).toEqual({ row: 20, col: 5 });
    });

    it('keeps off the rest of a spill: A1 =SEQUENCE(20) fills A2:A20 with cells that hold nothing of their own', () => {
      const rows = sensitivityScreenBox().cells.length, cols = sensitivityScreenBox().cells[0].length;
      const { s } = sheetWith((x) => x.setInput(0, 0, '=SEQUENCE(20)'));
      // (the spilled cells are not cells of the sheet: they have a value and no content)
      expect(s.cell(5, 0)).toBeUndefined();
      expect(s.value(5, 0)).toBe(6);
      // the selection at A6 is inside the spill: the template goes below it, not over it
      expect(presetSpot(s, 5, 0, rows, cols)).toEqual({ row: s.lastRow + 2, col: 0 });
      // a spot that only touches the spill's end is taken as well, one clear of it is not
      expect(presetSpot(s, 19, 0, rows, cols)).toEqual({ row: s.lastRow + 2, col: 0 });
      expect(presetSpot(s, 20, 0, rows, cols)).toEqual({ row: 20, col: 0 });
    });

    it('keeps off a legacy array formula\'s block, the selection inside it', () => {
      const rows = sensitivityScreenBox().cells.length, cols = sensitivityScreenBox().cells[0].length;
      // (as Ctrl+Shift+Enter in Excel made one: the formula is in the block's first cell, the rest show its answers)
      const { s } = sheetWith((x) => x.setCell(3, 3, { input: '={1,2;3,4}', array: { rows: 2, cols: 2 } }));
      expect(s.cell(4, 4)).toBeUndefined();
      expect(s.value(4, 4)).toBe(4);
      expect(presetSpot(s, 4, 4, rows, cols)).toEqual({ row: s.lastRow + 2, col: 0 });
      expect(presetSpot(s, 4, 3, rows, cols)).toEqual({ row: s.lastRow + 2, col: 0 });
      expect(presetSpot(s, 5, 3, rows, cols)).toEqual({ row: 5, col: 3 });
    });

    it('Templates with the selection in a spill leaves the formula working', () => {
      const { s, charts, select } = sheetWith((x) => x.setInput(0, 0, '=SEQUENCE(20)'));
      select(5, 0);
      charts.insertPreset(sens);
      expect(s.cell(0, 0)?.input).toBe('=SEQUENCE(20)');
      expect(s.value(19, 0)).toBe(20);
      expect(s.value(0, 0)).toBe(1);
      expect(s.cell(21, 0)?.input).toBe('Condition');
    });

    it('refuses a spot that would pass the last row or the last column (XFD)', () => {
      const wb = new Workbook(['Sheet1']);
      const s = wb.sheet;
      // an empty sheet: a column too far right falls back to the start of the sheet (below its empty top, as before), never wraps past XFD
      expect(presetSpot(s, 0, MAX_COLS - 3, 11, 3)).toEqual({ row: 1, col: 0 });
      expect(presetSpot(s, MAX_ROWS - 5, 0, 11, 3)).toEqual({ row: 1, col: 0 });
      // a table that is wider or taller than the sheet fits nowhere
      expect(presetSpot(s, 0, 0, 11, MAX_COLS)).toBeNull();
      expect(presetSpot(s, 0, 0, MAX_ROWS + 1, 3)).toBeNull();
      // and the free place under the data being past the last row is refused too
      // (data in the third row from the end; a template's spot is below the last row with content)
      const full = new Workbook(['Sheet1']).sheet;
      full.values.set(keyOf(MAX_ROWS - 3, 0), 1);
      expect(presetSpot(full, MAX_ROWS - 3, 0, 11, 3)).toBeNull();
    });

    it('leaves the structure where it is: the template goes below, in one step of Undo', () => {
      const st = makeStructure(empty);
      const { wb, s, charts, select } = sheetWith((x) => x.setCell(1, 1, { structure: st }));
      select(1, 1);
      charts.insertPreset(sens);
      expect(s.cell(1, 1)?.structure).toBe(st);
      expect(s.cell(1, 1)?.input).toBeUndefined();
      // the table's header is typed below the structure, from column A
      expect(s.cell(3, 0)?.input).toBe('Condition');
      expect(s.charts).toHaveLength(1);
      wb.undo();
      expect(s.cell(3, 0)?.input).toBeUndefined();
      expect(s.charts).toHaveLength(0);
      expect(s.cell(1, 1)?.structure).toBe(st);
    });

    it('says so, and changes nothing, when there is no room on the sheet', () => {
      const { wb, s, charts, flashed, select } = sheetWith((x) => x.setCell(1, 1, { structure: makeStructure(empty) }));
      wb.build(() => s.setInput(MAX_ROWS - 2, 0, 'last'));
      select(1, 1);
      charts.insertPreset(sens);
      expect(flashed.join(' ')).toMatch(/no room/i);
      expect(s.charts).toHaveLength(0);
    });
  });

  it('is saved in Word, PowerPoint and CDXML files and comes back the same', async () => {
    const box = sensitivityScreenBox(300, 300);
    // Word
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
    const N = paraFromStyle(d.styles.Normal, {});
    const text: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 300, h: 300, chart: box } } };
    const docx = await writeDocx(text, deps);
    expect(strFromU8(unzipSync(docx)['word/charts/chart1.xml'])).toContain('<c:radarChart>');
    const o = Object.values((await readDocx(docx)).doc.objects).find((x) => x.kind === 'picture');
    if (o?.kind !== 'picture' || !o.chart) throw new Error('no chart in the Word file');
    expect(o.chart.cells).toEqual(box.cells);
    expect(o.chart.chart.y).toMatchObject({ min: -100, max: 50, reverse: true });
    expect(o.chart.chart.series[1].dash).toBe('dash');
    // PowerPoint
    const deck = Deck.design(new Doc(), { w: 960, h: 540 });
    const sd = deck.docOf(0);
    sd.edit('chart', () => sd.addShape({ kind: 'picture', x1: 100, y1: 80, x2: 400, y2: 380, src: 'data:image/png;base64,AA==', chart: box }));
    const pptx = await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: sd, notes: '' }] }, opts);
    const shape = readPptx(pptx).slides[0].contents.shapes.find((s) => s.chart);
    expect(shape?.chart?.chart.kind).toBe('radar');
    expect(shape?.chart?.cells).toEqual(box.cells);
    expect(shape?.chart?.chart.title).toBe('Sensitivity Screen');
    // CDXML
    const doc = new Doc();
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 300, src: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`, chart: box }));
    const back = [...readCdxml(writeCdxml(doc, { name: 'x.cdxml' })).doc.shapes.values()].find((x) => x.chart);
    expect(back?.chart?.chart.kind).toBe('radar');
    expect(back?.chart?.cells).toEqual(box.cells);
  });

  it('is saved in an Excel file as Spreadsheet mode puts it in a sheet', async () => {
    const b = sensitivityScreenBox();
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const chart = { ...placeBoxChart(b, 'Sheet1', 0, 0), at: { row: 0, col: 4, dx: 0, dy: 0 } };
    wb.build(() => { b.cells.forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))); s.setCharts([chart]); });
    const { book } = await readXlsx(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }));
    const got = book.sheet.charts[0];
    expect(got.kind).toBe('radar');
    expect(got.y).toMatchObject({ min: -100, max: 50, reverse: true });
    expect(chartData(book, book.sheet, got)[0].ys).toEqual(boxData(b)[0].ys);
  });
});

describe('the chart pane', () => {
  let frames: FrameRequestCallback[] = [];
  const run = () => { for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    // (the grid draws on a canvas jsdom does not have)
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  /** A chart "on a page" the pane edits, with every change it is given. */
  function page(start: ChartBox) {
    let now: ChartBox | null = start;
    const commits: ChartBox[] = [];
    const finals: boolean[] = [];
    // the page's own list of steps: Undo goes back to the chart before the last change
    const steps: ChartBox[] = [];
    let removed = 0, closed = 0, undos = 0;
    const b: ChartBinding = {
      current: () => now,
      commit: (x, final, pictureOnly) => { commits.push(x); finals.push(final); if (!pictureOnly) steps.push(now!); now = sizedBox(x, now!.chart.w * 0.75, now!.chart.h * 0.75); },
      remove: () => { removed++; now = null; },
      undo: () => { undos++; const was = steps.pop(); if (was) now = was; },
      redo: () => {},
      closed: () => { closed++; },
    };
    return { b, commits, finals, set: (x: ChartBox | null) => { now = x; }, get now() { return now; }, get removed() { return removed; }, get closed() { return closed; }, get undos() { return undos; } };
  }
  const pane = () => document.getElementById('chart-pane')!;
  const kind = (k: string) => pane().querySelector<HTMLButtonElement>(`.cpane-kinds [data-kind="${k}"]`)!;
  /** Type into the selected cell of the pane's grid, as keys do, without pressing Enter. */
  const typeCell = (text: string) => {
    const scroller = pane().querySelector<HTMLElement>('.sh-scroll')!;
    scroller.dispatchEvent(new KeyboardEvent('keydown', { key: text[0], bubbles: true }));
    const ed = pane().querySelector<HTMLElement>('.sh-input')!;
    ed.textContent = text;
    ed.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('opens beside the page on the chart, with every chart setting', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    expect(pane().hidden).toBe(false);
    expect(pane().parentElement?.id).toBe('work');
    expect(chartPaneBinding()).toBe(p.b);
    expect(kind('column').getAttribute('aria-checked')).toBe('true');
    // Spreadsheet mode's chart panel: axes, series and the rest
    expect(pane().querySelector('.cpane-settings')!.textContent).toMatch(/Legend/);
    expect(pane().querySelectorAll('.cpane-kinds button')).toHaveLength(14);
  });

  it('puts each change on the page a moment later, as one step', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    kind('line').click();
    run();
    expect(p.commits).toHaveLength(0);
    vi.advanceTimersByTime(400);
    expect(p.commits).toHaveLength(1);
    expect(p.commits[0].chart.kind).toBe('line');
    // before saving, its picture is made again at full quality; after that, nothing changed: nothing more
    flushChartPane();
    expect(p.finals).toEqual([false, true]);
    flushChartPane();
    expect(p.commits).toHaveLength(2);
  });

  it('puts a change still waiting on the page when it closes', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    kind('bar').click();
    closeChartPane();
    expect(p.commits.map((c) => c.chart.kind)).toEqual(['bar']);
    expect(pane().hidden).toBe(true);
    expect(p.closed).toBe(1);
    expect(chartPaneBinding()).toBeNull();
  });

  it('takes in a change made on the page (Undo there) on coming back to it', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    const other = newChartBox('pie');
    p.set(other);
    pane().dispatchEvent(new Event('pointerenter'));
    run();
    expect(kind('pie').getAttribute('aria-checked')).toBe('true');
    // and the next change is made to that chart, not to the one the pane had
    kind('area').click();
    vi.advanceTimersByTime(400);
    expect(p.commits.at(-1)!.cells).toEqual(other.cells);
  });

  it('closes when its chart is gone from the page', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    p.set(null);
    pane().dispatchEvent(new Event('pointerenter'));
    expect(pane().hidden).toBe(true);
    expect(chartPaneBinding()).toBeNull();
  });

  it('starts from the Sensitivity Screen template, keeping the chart and its size', () => {
    const start = newChartBox('column', 360, 216);
    const p = page(start);
    openChartPane(p.b, () => {});
    run();
    pane().querySelector<HTMLButtonElement>('.cpane-menu [role=menuitem]')!.click();
    expect(p.commits).toHaveLength(1);
    const got = p.commits[0];
    expect(got.chart.kind).toBe('radar');
    expect(got.chart.id).toBe(start.chart.id);
    expect([got.chart.w, got.chart.h]).toEqual([start.chart.w, start.chart.h]);
    expect(boxPrint(got)).toBe(boxPrint({ ...sensitivityScreenBox(), chart: { ...sensitivityScreenBox().chart, id: start.chart.id } }));
  });

  it('folds to a strip along the right, and Escape closes it', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    pane().querySelector<HTMLButtonElement>('[data-act=fold]')!.click();
    expect(pane().classList.contains('folded')).toBe(true);
    pane().querySelector<HTMLButtonElement>('.cpane-strip')!.click();
    expect(pane().classList.contains('folded')).toBe(false);
    pane().querySelector('.cpane-head')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(pane().hidden).toBe(true);
  });

  it('keeps the app\'s hotkeys from firing while typing in it, but lets Save through', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    const seen: string[] = [];
    document.addEventListener('keydown', (e) => seen.push(e.key));
    const head = pane().querySelector('.cpane-head')!;
    head.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    head.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    expect(seen).toEqual(['s']);
  });

  it('keeps a value still being typed in a cell when it closes (no Enter needed), at full quality', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    typeCell('987');
    closeChartPane();
    expect(p.commits).toHaveLength(1);
    expect(p.commits[0].cells.flat()).toContain('987');
    expect(p.finals).toEqual([true]);
  });

  // (batch #809: the moment-later update waited as long as a cell was in edit mode, and a change made on the page
  // meanwhile was not taken in, the pane's waiting change landing over it later)
  it('puts a change on the page a moment later while a cell is being typed in, leaving the typing open', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    kind('line').click();
    run();
    typeCell('987');
    vi.advanceTimersByTime(400);
    expect(p.commits.map((c) => c.chart.kind)).toEqual(['line']);
    expect(p.commits[0].cells.flat()).not.toContain('987');
    // (the typing is still open, and goes on the page when it ends)
    expect(pane().querySelector<HTMLElement>('.sh-input')!.hidden).toBe(false);
    closeChartPane();
    expect(p.commits.at(-1)!.cells.flat()).toContain('987');
  });

  it('takes in a change made on the page while its own change waits, and does not put its own back over it', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    kind('line').click();
    run();
    typeCell('987');
    const other = newChartBox('pie');
    p.set(other);
    pane().dispatchEvent(new Event('pointerenter'));
    run();
    expect(kind('pie').getAttribute('aria-checked')).toBe('true');
    vi.advanceTimersByTime(2000);
    expect(p.commits).toHaveLength(0);
    expect(p.now!.chart.kind).toBe('pie');
  });

  it('keeps what is being typed in a cell when the page\'s chart changes (Undo there), and puts it on the page\'s chart', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    typeCell('987');
    // (Undo on the page, say: the page's chart is another one now)
    p.set(newChartBox('pie'));
    pane().dispatchEvent(new Event('pointerenter'));
    run();
    expect(kind('pie').getAttribute('aria-checked')).toBe('true');
    const ed = pane().querySelector<HTMLElement>('.sh-input')!;
    expect(ed.hidden).toBe(false);
    expect(ed.textContent).toBe('987');
    closeChartPane();
    expect(p.commits.at(-1)!.chart.kind).toBe('pie');
    expect(p.commits.at(-1)!.cells.flat()).toContain('987');
  });

  it('puts a waiting change on the chart it belongs to when opened on another chart', () => {
    const a = page(newChartBox('column'));
    const b = page(newChartBox('pie'));
    openChartPane(a.b, () => {});
    run();
    kind('line').click();
    openChartPane(b.b, () => {});
    run();
    expect(a.commits.map((c) => c.chart.kind)).toEqual(['line']);
    expect(b.commits).toHaveLength(0);
    expect(kind('pie').getAttribute('aria-checked')).toBe('true');
  });

  it('makes a quick picture while typing and a full one on letting go', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    kind('line').click();
    vi.advanceTimersByTime(400);
    expect(p.finals).toEqual([false]);
    // nothing changed since, but the page's picture is the quick one: made again on closing, as part of the last step
    let only: boolean | undefined;
    const commit = p.b.commit;
    p.b.commit = (x, final, pictureOnly) => { only = pictureOnly; commit(x, final, pictureOnly); };
    closeChartPane();
    expect(p.finals).toEqual([false, true]);
    expect(only).toBe(true);
  });

  it('changes nothing on the page when opened and closed without a change, even for a chart read from a file', () => {
    const b = newChartBox('column');
    // (as a chart read from Word may come: blanks Word cached at the row ends, and Sheet1 named)
    const p = page({ ...b, cells: b.cells.map((r) => [...r, '']), sheet: 'Sheet1' });
    openChartPane(p.b, () => {});
    run();
    closeChartPane();
    expect(p.commits).toHaveLength(0);
  });

  describe('the settings are drawn again after a control inside them changes the panel\'s shape', () => {
    const settings = () => pane().querySelector<HTMLElement>('.cpane-settings')!;
    const labelled = (t: string) => [...settings().querySelectorAll<HTMLElement>('.cp-chart-row')].filter((r) => r.firstElementChild?.textContent === t);
    /** Pick a value in a drop-down list of the settings as a person does: focus it, change it. */
    const pick = (sel: HTMLSelectElement, v: string) => { sel.focus(); sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); };

    it('Type from Column to Scatter shows the scatter settings at once, with the list still focused', () => {
      const p = page(newChartBox('column'));
      openChartPane(p.b, () => {});
      run();
      expect(labelled('Sticks')).toHaveLength(0);
      const type = labelled('Type')[0].querySelector('select')!;
      pick(type, 'scatter');
      run();
      expect(labelled('Sticks').length).toBeGreaterThan(0);
      // (the list was rebuilt, and the new one has the keys)
      const now = labelled('Type')[0].querySelector('select')!;
      expect(now.value).toBe('scatter');
      expect(document.activeElement).toBe(now);
    });

    it('Fitted line from None to Linear shows its equation and R² boxes', () => {
      const p = page(newChartBox('scatter'));
      openChartPane(p.b, () => {});
      run();
      const fit = () => labelled('Fitted line')[0].querySelector('select')!;
      expect(settings().textContent).not.toMatch(/Equation/);
      pick(fit(), 'linear');
      run();
      expect(settings().textContent).toMatch(/Equation/);
    });

    it('Remove Series takes the removed series\' controls away at once, so none of them can be clicked', () => {
      const p = page(newChartBox('column'));
      openChartPane(p.b, () => {});
      run();
      const before = settings().querySelectorAll('.cp-chart-row').length;
      const removes = () => [...settings().querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === 'Remove Series');
      const n = removes().length;
      expect(n).toBe(2);
      expect(settings().textContent).toMatch(/Series 2/);
      const first = removes()[0];
      first.focus();
      first.click();
      run();
      // (one series is left: its Remove Series is gone, and so is the other series' block of controls)
      expect(removes()).toHaveLength(0);
      expect(settings().textContent).not.toMatch(/Series 2/);
      expect(first.isConnected).toBe(false);
      expect(settings().querySelectorAll('.cp-chart-row').length).toBeLessThan(before);
    });

    it('never rebuilds while a text box has the keys (typing keeps its caret)', () => {
      const p = page(newChartBox('column'));
      openChartPane(p.b, () => {});
      run();
      const title = labelled('Title')[0].querySelector('input')!;
      title.focus();
      title.value = 'Yie';
      kind('line').click();
      run();
      expect(title.isConnected).toBe(true);
      expect(document.activeElement).toBe(title);
      expect(title.value).toBe('Yie');
    });
  });

  it('has one list of steps: Ctrl+Z in the pane is the page\'s Undo, and the pane follows it', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    kind('line').click();
    const btn = kind('line');
    btn.focus();
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    // the waiting change went onto the page first, then the page undid it
    expect(p.commits.map((c) => c.chart.kind)).toEqual(['line']);
    expect(p.undos).toBe(1);
    expect(p.now?.chart.kind).toBe('column');
    run();
    expect(kind('column').getAttribute('aria-checked')).toBe('true');
    // from the grid too (not an undo of the grid's own)
    pane().querySelector<HTMLElement>('.sh-scroll')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    expect(p.undos).toBe(2);
    expect(p.commits).toHaveLength(1);
  });

  describe('its width grip tells the toolboxes at the corners to move clear', () => {
    // (toolboxes.ts listens for 'chrome-moved' and places a corner toolbox left of the pane's edge)
    let moves = 0;
    const count = () => { moves++; };
    beforeEach(() => {
      moves = 0;
      document.addEventListener('chrome-moved', count);
      // (jsdom has no pointer capture; the pane is 400 px wide, ending at x = 1000)
      (HTMLElement.prototype as unknown as { setPointerCapture: () => void }).setPointerCapture = () => {};
    });
    afterEach(() => { document.removeEventListener('chrome-moved', count); });
    const grip = () => pane().querySelector<HTMLElement>('.cpane-grip')!;
    const drag = (x: number, type = 'pointermove') => grip().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x }), { pointerId: 1 }));

    it('and the arrow keys move the edge as well, with Home for the usual width', () => {
      const p = page(newChartBox('column'));
      openChartPane(p.b, () => {});
      run();
      const g = grip();
      expect([g.tabIndex, g.getAttribute('role'), g.getAttribute('aria-valuemin')]).toEqual([0, 'separator', '300']);
      pane().getBoundingClientRect = () => new DOMRect(600, 0, 400, 500);
      const press = (key: string): void => { g.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
      press('ArrowLeft');
      expect(pane().style.getPropertyValue('--cpane-w')).toBe('416px');
      press('PageDown');
      expect(pane().style.getPropertyValue('--cpane-w')).toBe('352px');
      press('Home');
      expect([pane().style.getPropertyValue('--cpane-w'), localStorage.getItem('chart.paneWidth')]).toEqual(['', '']);
      // (a key that moves nothing, such as Tab onto the edge, keeps nothing: it would write the width
      // this window holds the pane to over the wider one this computer remembers)
      localStorage.setItem('chart.paneWidth', '520px');
      g.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
      expect(localStorage.getItem('chart.paneWidth')).toBe('520px');
      press('ArrowLeft');
      g.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
      expect(localStorage.getItem('chart.paneWidth')).toBe('416px');
      // (what the keys told the toolboxes is let out before the next test counts)
      run();
    });

    it('during the drag (a frame at a time) and when it lets go', () => {
      const p = page(newChartBox('column'));
      openChartPane(p.b, () => {});
      run();
      const opened = moves;
      expect(opened).toBeGreaterThan(0);
      pane().getBoundingClientRect = () => new DOMRect(600, 0, 400, 500);
      grip().dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }), { pointerId: 1 }));
      drag(500);
      expect(pane().style.getPropertyValue('--cpane-w')).toBe('500px');
      run();
      expect(moves).toBe(opened + 1);
      // many moves in one frame make one call
      drag(450); drag(420); drag(400);
      run();
      expect(moves).toBe(opened + 2);
      expect(pane().style.getPropertyValue('--cpane-w')).toBe('600px');
      // letting go: the last width is told too, even with no move since the last frame
      drag(380);
      drag(380, 'pointerup');
      run();
      expect(moves).toBe(opened + 3);
      // and a move after letting go changes nothing
      drag(300);
      expect(pane().style.getPropertyValue('--cpane-w')).toBe('620px');
    });

    it('when the width is reset to the usual one (double-click)', () => {
      const p = page(newChartBox('column'));
      openChartPane(p.b, () => {});
      run();
      const before = moves;
      grip().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      run();
      expect(moves).toBe(before + 1);
    });

    // (a fresh copy of the pane, as at start-up; whatever a test does, the width saved and the page are put back)
    const fresh = async () => { vi.resetModules(); document.body.innerHTML = '<main id="work"></main>'; return import('../src/ui/chart-editor'); };
    afterEach(() => {
      try { localStorage.removeItem('chart.paneWidth'); } catch { /* (no storage) */ }
      document.body.innerHTML = '<main id="work"></main>';
    });

    it('when the pane opens at the width it was left at', async () => {
      closeChartPane();
      localStorage.setItem('chart.paneWidth', '520px');
      const m = await fresh();
      try {
        moves = 0;
        m.openChartPane(page(newChartBox('column')).b, () => {});
        run();
        expect(pane().style.getPropertyValue('--cpane-w')).toBe('520px');
        expect(moves).toBeGreaterThan(0);
      } finally { m.closeChartPane(); }
    });

    describe('a width saved on a bigger screen', () => {
      const width = () => pane().style.getPropertyValue('--cpane-w');
      const wide = (w: number) => { (window as unknown as { innerWidth: number }).innerWidth = w; };
      const was = window.innerWidth;
      afterEach(() => wide(was));

      it('is held to 70% of the window on opening, not left to squeeze the page to nothing', async () => {
        closeChartPane();
        wide(1000);
        localStorage.setItem('chart.paneWidth', '2400px');
        const m = await fresh();
        try {
          m.openChartPane(page(newChartBox('column')).b, () => {});
          run();
          expect(width()).toBe('700px');
        } finally { m.closeChartPane(); }
        // (and what is saved is a number of pixels: anything else is the usual width)
        localStorage.setItem('chart.paneWidth', 'wide');
        const again = await fresh();
        try {
          again.openChartPane(page(newChartBox('column')).b, () => {});
          run();
          expect(width()).toBe('');
        } finally { again.closeChartPane(); }
      });

      it('follows the window as it is made smaller, and goes back to the saved width when it grows again', async () => {
        closeChartPane();
        wide(1400);
        localStorage.setItem('chart.paneWidth', '800px');
        const m = await fresh();
        try {
          moves = 0;
          m.openChartPane(page(newChartBox('column')).b, () => {});
          run();
          expect(width()).toBe('800px');
          wide(900);
          window.dispatchEvent(new Event('resize'));
          run();
          expect(width()).toBe('630px');
          expect(moves).toBeGreaterThan(0);
          wide(1400);
          window.dispatchEvent(new Event('resize'));
          expect(width()).toBe('800px');
          // the saved width itself was not changed by the smaller window
          expect(localStorage.getItem('chart.paneWidth')).toBe('800px');
        } finally { m.closeChartPane(); }
      });
    });

    for (const [narrow, arrow, where] of [[false, '▸', 'right'], [true, '▾', 'bottom']] as const) {
      it(`the fold button says the strip goes along the ${where} ${narrow ? 'in a narrow window' : 'beside the page'}`, async () => {
        closeChartPane();
        vi.stubGlobal('matchMedia', (q: string) => ({ matches: narrow && q === '(max-width: 760px)', media: q, addEventListener() {}, removeEventListener() {} }));
        const m = await fresh();
        try {
          m.openChartPane(page(newChartBox('column')).b, () => {});
          run();
          const fold = pane().querySelector<HTMLElement>('[data-act=fold]')!;
          expect(fold.textContent).toBe(arrow);
          expect(fold.title).toBe(`Fold the pane to a strip along the ${where}`);
        } finally { m.closeChartPane(); }
      });
    }
  });
});
