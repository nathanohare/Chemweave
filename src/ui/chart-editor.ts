// The chart's data and settings beside the page (Insert > Chart, and double-clicking a chart in
// Canvas, Presentation, Design and Document modes): a pane on the right with the chart's data in a
// grid (a real sheet: type, paste from Excel, use formulas) and every setting Spreadsheet mode's
// chart panel has. There is one chart everywhere: the same chart, settings and saving as
// Spreadsheet mode, with its data kept with it as Word and PowerPoint keep a chart's. The chart on
// the page follows each change (each change is one step of Undo there). The ▸ folds the pane to a
// strip along the right; × closes it.

import { SheetView } from './sheet-view';
import { SheetCharts } from './sheet-chart-ui';
import { addInfo } from './info-tip';
import { Workbook, type Sheet, type CellBlock, type Cell } from '../sheet/workbook';
import { Chart, ChartKind, CHART_NAMES, chartFromRange, sameChartData } from '../sheet/chart';
import { ChartBox, boxSheetName, sheetCells, PX_PER_PT, CHART_PRESETS, sizedBox } from '../sheet/chart-box';
import { parseDelimited } from '../sheet/csv';
import type { Range } from '../sheet/refs';

const KINDS = Object.keys(CHART_NAMES) as ChartKind[];
const KIND_ICONS: Record<ChartKind, string> = {
  scatter: '⁘', line: '⟋', column: '▥', bar: '☰', area: '◭', pie: '◔', combo: '◧', histogram: '▇', box: '⊟', bubble: '◯', radar: '✳',
  sankey: '⫘', treemap: '▦', decomp: '⊢',
};

/** A chart on a page that the pane is editing. */
export interface ChartBinding {
  /** The chart as it is on the page now, at the size it is shown (null: it is gone, or another drawing or file is showing). */
  current(): ChartBox | null;
  /** Put the changed chart on the page (one step of Undo). */
  commit(b: ChartBox): void;
  /** Delete the chart from the page. */
  remove(): void;
  /** Called once the pane has let go of the chart (closed, or opened on another). */
  closed?(): void;
}

/** The block of the sheet with data in it (from A1). */
function usedBlock(s: Sheet): Range {
  return { r1: 0, c1: 0, r2: Math.max(0, s.lastRow), c2: Math.max(0, s.lastCol) };
}

/** The chart charting a block again, keeping its look and each series' own settings. */
export function rechart(c: Chart, s: Sheet, r: Range): Chart {
  const fresh = chartFromRange(s, r, c.kind);
  return {
    ...c,
    series: fresh.series.map((f, i) => ({ ...(c.series[i] ?? {}), name: f.name, x: f.x, y: f.y, ...(f.size ? { size: f.size } : {}) })),
    legend: c.legend === 'none' && fresh.series.length > 1 && c.series.length <= 1 ? 'right' : c.legend,
  };
}

/** Does the chart chart the whole block (so rows and columns typed beside it should join it)? */
function chartsWhole(c: Chart, s: Sheet): boolean {
  return sameChartData(c, chartFromRange(s, usedBlock(s), c.kind));
}

/** What a box charts and how, leaving out its size (which the page owns: dragging the chart's corners). */
export function boxPrint(b: ChartBox): string {
  const { w: _w, h: _h, ...rest } = b.chart;
  return JSON.stringify([rest, b.cells, b.sheet ?? '']);
}

/** How long after the last change the page's chart is brought up to date (ms). */
const COMMIT_MS = 350;

/** The pane opened, closed or folded: toolboxes kept at the drawing's corner move clear of it. */
const moved = (): void => { requestAnimationFrame(() => document.dispatchEvent(new Event('chrome-moved'))); };

const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* (not kept) */ } },
};

class ChartPane {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private kinds: HTMLElement;
  private gridEl: HTMLElement;
  private settings: HTMLElement;
  private presetMenu: HTMLElement;
  private bind: ChartBinding | null = null;
  private wb: Workbook | null = null;
  private sheet: Sheet | null = null;
  private view: SheetView | null = null;
  private charts: SheetCharts | null = null;
  private chart: Chart | null = null;
  private whole = false;
  private lastBlock: Range = { r1: 0, c1: 0, r2: 0, c2: 0 };
  /** The print of what the page has (to tell a change made there, such as Undo, from ours). */
  private committed = '';
  private timer = 0;
  private queued = false;
  folded = false;

  constructor(private flash: (msg: string, ms?: number) => void) {
    const el = document.createElement('aside');
    el.id = 'chart-pane';
    el.className = 'cpane';
    el.hidden = true;
    el.setAttribute('aria-label', 'Chart Data');
    el.innerHTML = `
      <button type="button" class="cpane-strip" title="Show the chart's data and settings">Chart Data</button>
      <div class="cpane-grip" role="separator" aria-orientation="vertical" aria-label="Width of the chart pane" title="Drag to change the pane's width (double-click: the usual width)"></div>
      <div class="cpane-body">
        <div class="cpane-head">
          <b class="cpane-title">Chart Data</b>
          <span class="cpane-gap"></span>
          <button type="button" class="cpane-btn cpane-presets-btn" aria-haspopup="menu" title="Start from a ready-made chart (its data and look replace this chart's; Undo brings them back)">Templates ▾</button>
          <button type="button" class="cpane-btn" data-act="fold" title="Fold the pane to a strip along the right (the chart stays selected for editing)" aria-label="Fold the chart pane">▸</button>
          <button type="button" class="cpane-btn" data-act="close" title="Close the chart pane (Esc)" aria-label="Close the chart pane">×</button>
        </div>
        <div class="cpane-menu" role="menu" hidden></div>
        <div class="cpane-kinds" role="radiogroup" aria-label="Chart type"></div>
        <div class="cpane-data-head"><b>Data</b><button type="button" class="cpane-btn" data-act="whole" title="Chart every row and column of the data again (the series follow the table's columns)">Chart All the Data</button></div>
        <div class="cpane-grid"></div>
        <div class="cpane-settings" aria-label="Chart settings"></div>
      </div>`;
    const q = <T extends Element>(s: string) => el.querySelector<T>(s)!;
    this.el = el;
    this.body = q('.cpane-body');
    this.kinds = q('.cpane-kinds');
    this.gridEl = q('.cpane-grid');
    this.settings = q('.cpane-settings');
    this.presetMenu = q('.cpane-menu');
    addInfo(q('.cpane-title'), 'The chart’s own data and every chart setting, as in Spreadsheet mode. The chart on the page changes as you type; each change is one step of Undo. Its data is saved with it (in Word and PowerPoint files as the chart’s embedded workbook, for their Edit Data).');
    addInfo(q('.cpane-data-head > b'), 'Type over it, or paste from Excel or a sheet. Formulas work. Rows and columns added beside it join the chart.');

    for (const k of KINDS) {
      const b = Object.assign(document.createElement('button'), { type: 'button', title: CHART_NAMES[k] });
      b.dataset.kind = k;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', CHART_NAMES[k]);
      b.textContent = KIND_ICONS[k];
      b.addEventListener('click', () => this.setKind(k));
      this.kinds.append(b);
    }
    for (const p of CHART_PRESETS) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: p.name, title: p.about });
      b.setAttribute('role', 'menuitem');
      b.addEventListener('click', () => { this.presetMenu.hidden = true; this.usePreset(p.id); });
      this.presetMenu.append(b);
    }
    q('.cpane-presets-btn').addEventListener('click', () => { this.presetMenu.hidden = !this.presetMenu.hidden; });
    q('.cpane-strip').addEventListener('click', () => this.setFolded(false));
    q('[data-act=fold]').addEventListener('click', () => this.setFolded(true));
    q('[data-act=close]').addEventListener('click', () => this.close());
    q('[data-act=whole]').addEventListener('click', () => {
      if (!this.sheet || !this.chart) return;
      this.chart = rechart(this.chart, this.sheet, usedBlock(this.sheet));
      this.whole = true;
      this.lastBlock = usedBlock(this.sheet);
      this.changed();
    });

    // the width: dragged on the grip, remembered on this computer
    const grip = q<HTMLElement>('.cpane-grip');
    const w = store.get('chart.paneWidth');
    if (w) el.style.setProperty('--cpane-w', w);
    grip.addEventListener('pointerdown', (e) => {
      if (this.folded) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const right = el.getBoundingClientRect().right;
      const move = (ev: PointerEvent) => el.style.setProperty('--cpane-w', `${Math.round(Math.max(300, Math.min(window.innerWidth * 0.7, right - ev.clientX)))}px`);
      const up = () => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        store.set('chart.paneWidth', el.style.getPropertyValue('--cpane-w'));
        this.view?.refresh();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('dblclick', () => { el.style.removeProperty('--cpane-w'); store.set('chart.paneWidth', ''); this.view?.refresh(); });

    // a change made on the page (Undo there, or the chart deleted) is picked up on coming back to the pane
    el.addEventListener('pointerenter', () => this.checkPage());
    el.addEventListener('focusin', (e) => { if (!this.body.contains(e.relatedTarget as Node | null)) this.checkPage(); });
    this.settings.addEventListener('focusout', () => setTimeout(() => { if (!this.settings.contains(document.activeElement)) this.paint(); }, 0));
    el.addEventListener('keydown', (e) => this.keydown(e));
    this.gridEl.addEventListener('paste', (e) => {
      if (!this.view || this.view.editing) return;
      const text = (e as ClipboardEvent).clipboardData?.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      e.stopPropagation();
      this.pasteText(text);
    }, true);
    document.addEventListener('pointerdown', (e) => { if (!this.presetMenu.hidden && !(e.target as Element).closest?.('.cpane-menu, .cpane-presets-btn')) this.presetMenu.hidden = true; }, true);
    this.folded = store.get('chart.paneFolded') === 'on';
  }

  get open(): boolean { return !!this.bind; }
  get binding(): ChartBinding | null { return this.bind; }

  /** Show the pane on a chart (folded open again: a chart was just inserted or double-clicked). */
  show(b: ChartBinding): void {
    if (this.bind && this.bind !== b) this.release();
    const start = b.current();
    if (!start) return;
    this.bind = b;
    this.load(start);
    this.el.hidden = false;
    this.setFolded(false, false);
    requestAnimationFrame(() => { this.view?.refresh(); this.view?.focus(); });
  }

  /** Close the pane (the last change goes onto the page first). */
  close(): void {
    if (!this.bind) return;
    this.flush();
    this.release();
    this.el.hidden = true;
    moved();
  }

  private hide(): void {
    this.release();
    this.el.hidden = true;
    moved();
  }

  private release(): void {
    const b = this.bind;
    clearTimeout(this.timer);
    this.timer = 0;
    this.view?.commitEdit();
    if (this.wb) this.wb.onChange = () => {};
    this.bind = null;
    this.wb = null; this.sheet = null; this.view = null; this.charts = null; this.chart = null;
    this.gridEl.replaceChildren();
    this.settings.replaceChildren();
    b?.closed?.();
  }

  setFolded(on: boolean, persist = true): void {
    this.folded = on;
    this.el.classList.toggle('folded', on);
    moved();
    if (persist) store.set('chart.paneFolded', on ? 'on' : 'off');
    if (!on) requestAnimationFrame(() => { this.view?.refresh(); this.paint(); });
  }

  /** The pane's data and chart from a box. */
  private load(start: ChartBox): void {
    if (this.wb) this.wb.onChange = () => {};
    const wb = new Workbook([boxSheetName(start)]);
    const sheet = wb.sheet;
    wb.build(() => start.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') sheet.setInput(r, c, t); })));
    this.wb = wb;
    this.sheet = sheet;
    this.chart = { ...start.chart };
    this.whole = chartsWhole(this.chart, sheet);
    this.lastBlock = usedBlock(sheet);
    this.committed = boxPrint(start);
    // (a fresh grid each time: the view keeps no hold on the window)
    const holder = document.createElement('div');
    holder.className = 'cpane-grid-host';
    this.gridEl.replaceChildren(holder);
    const view = new SheetView(holder, {
      structureBox: () => ({ w: 0, h: 0 }),
      structureBitmap: () => null,
      editStructure: () => this.flash('Charts take numbers and labels: structures go in Spreadsheet mode.'),
      key: (e) => this.gridKey(e),
      changed: () => {},
      contextMenu: () => {},
      filterMenu: () => {},
      flash: this.flash,
      typing: () => {},
    });
    const charts = new SheetCharts({ view, edit: (label, fn) => wb.edit(label, () => fn(sheet)), flash: this.flash });
    charts.ownData = true;
    charts.target = {
      get: () => this.chart,
      set: (c) => { this.chart = c; this.whole = chartsWhole(c, sheet); this.changed(); },
      remove: () => this.removeChart(),
    };
    wb.onChange = () => {
      view.refresh();
      const now = usedBlock(sheet);
      // the data grew or shrank: a chart of all of it follows
      if (this.whole && this.chart && (now.r2 !== this.lastBlock.r2 || now.c2 !== this.lastBlock.c2)) this.chart = rechart(this.chart, sheet, now);
      this.lastBlock = now;
      this.changed();
    };
    view.show(wb);
    this.view = view;
    this.charts = charts;
    this.paint(true);
  }

  /** The pane's chart as a box. */
  private box(): ChartBox | null {
    if (!this.chart || !this.sheet) return null;
    const cells = sheetCells(this.sheet);
    return { chart: this.chart, cells, ...(this.sheet.name !== 'Sheet1' ? { sheet: this.sheet.name } : {}) };
  }

  /** Something changed here: the panel is drawn again, and the page's chart follows a moment later. */
  private changed(): void {
    this.paint();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), COMMIT_MS);
  }

  /** Put the pane's chart on the page now (if it changed). */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    const b = this.bind, box = this.box();
    if (!b || !box) return;
    const print = boxPrint(box);
    if (print === this.committed) return;
    if (!b.current()) { this.flash('The chart is no longer there: the change was not made.', 5000); this.hide(); return; }
    this.committed = print;
    b.commit(box);
  }

  /** Coming back to the pane: a change made on the page since (Undo, a paste over it) is taken in. */
  private checkPage(): void {
    const b = this.bind;
    if (!b || this.timer) return;
    const now = b.current();
    if (!now) { this.hide(); return; }
    if (boxPrint(now) !== this.committed) this.load(now);
  }

  private setKind(k: ChartKind): void {
    if (!this.charts || !this.sheet) return;
    const was = this.whole;
    this.charts.setKind(k);
    // a chart of all the data takes it as the new kind takes a table (a bubble chart's columns in pairs, a histogram's one column)
    if (was && this.chart) { this.chart = rechart(this.chart, this.sheet, usedBlock(this.sheet)); this.whole = chartsWhole(this.chart, this.sheet); this.changed(); }
  }

  private usePreset(id: string): void {
    const p = CHART_PRESETS.find((x) => x.id === id);
    const b = this.bind;
    const now = b?.current();
    if (!p || !b || !now) return;
    const made = p.make(now.chart.w / PX_PER_PT, now.chart.h / PX_PER_PT);
    // (the new chart is the page's chart: same id and size)
    const box = sizedBox({ ...made, chart: { ...made.chart, id: now.chart.id } }, now.chart.w / PX_PER_PT, now.chart.h / PX_PER_PT);
    this.load(box);
    this.committed = '';
    this.flush();
    this.flash(`${p.name}: the data and look were replaced (Undo brings back the chart as it was).`, 4000);
  }

  private removeChart(): void {
    const b = this.bind;
    if (!b) return;
    clearTimeout(this.timer);
    this.timer = 0;
    this.hide();
    b.remove();
  }

  /** The kind buttons and the settings, drawn again (the box being typed in keeps its place). */
  private paint(force = false): void {
    if (this.queued && !force) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      const c = this.chart, charts = this.charts;
      if (!c || !charts) return;
      for (const b of this.kinds.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-checked', String(b.dataset.kind === c.kind));
      if (this.settings.contains(document.activeElement) && document.activeElement !== this.settings) return;
      const top = this.settings.scrollTop;
      this.settings.replaceChildren(...charts.panel(c));
      this.settings.scrollTop = top;
    });
  }

  private keydown(e: KeyboardEvent): void {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (!this.presetMenu.hidden) { this.presetMenu.hidden = true; e.stopPropagation(); return; }
      if (this.view?.editing) return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    // Save, Open, New, Print and closing the window still reach the app; every other key stays in the pane
    if (ctrl && ['s', 'o', 'n', 'p', 'w'].includes(e.key.toLowerCase())) { this.flush(); return; }
    e.stopPropagation();
  }

  /** The grid's own keys: Undo and Redo of the data, Copy and Cut. */
  private gridKey(e: KeyboardEvent): boolean {
    const wb = this.wb, sheet = this.sheet, view = this.view;
    if (!wb || !sheet || !view) return false;
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl) return false;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { wb.undo(); return true; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { wb.redo(); return true; }
    if (k === 'c' || k === 'x') {
      const R = view.sel.range;
      const rows: string[] = [];
      for (let r = R.r1; r <= R.r2; r++) {
        const out: string[] = [];
        for (let c = R.c1; c <= R.c2; c++) out.push(sheet.cell(r, c)?.input ?? '');
        rows.push(out.join('\t'));
      }
      void navigator.clipboard?.writeText(rows.join('\n')).catch(() => {});
      if (k === 'x') wb.edit('Cut', () => { for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) sheet.setInput(r, c, ''); });
      return true;
    }
    // (Paste: the paste event brings the text; reading the clipboard straight may be refused)
    return false;
  }

  private pasteText(text: string): void {
    const wb = this.wb, sheet = this.sheet, view = this.view;
    if (!wb || !sheet || !view) return;
    const rows = parseDelimited(text, text.includes('\t') ? '\t' : 'auto');
    if (!rows.length) return;
    const width = Math.max(...rows.map((x) => x.length));
    const block: CellBlock = { rows: rows.length, cols: width, cells: rows.map((x) => x.map((t) => (t === '' ? undefined : { input: t } as Cell))), origin: null };
    const { r, c } = view.sel.active;
    wb.edit('Paste', () => sheet.paste({ row: r, col: c }, block, 'all'));
    view.select({ r1: r, c1: c, r2: r + block.rows - 1, c2: c + block.cols - 1 }, { r, c }, { r, c });
  }
}

let pane: ChartPane | null = null;

/** The pane, made on first use beside the page (in the work area, right of everything else). */
function thePane(flash: (msg: string, ms?: number) => void): ChartPane {
  pane ??= new ChartPane(flash);
  if (!pane.el.isConnected) (document.getElementById('work') ?? document.body).append(pane.el);
  return pane;
}

/** Open the chart pane on a chart on the page. */
export function openChartPane(b: ChartBinding, flash: (msg: string, ms?: number) => void): void {
  thePane(flash).show(b);
}

/** Close the chart pane (its last change goes onto the page first). */
export function closeChartPane(): void {
  pane?.close();
}

/** Put any change still waiting in the pane onto the page now (before saving, for one). */
export function flushChartPane(): void {
  pane?.flush();
}

/** What the chart pane is editing (null: it is closed). */
export function chartPaneBinding(): ChartBinding | null {
  return pane?.binding ?? null;
}

/** The chart's size in points (its pixels at 96 to the inch). */
export const chartPoints = (c: Chart): { w: number; h: number } => ({ w: c.w / PX_PER_PT, h: c.h / PX_PER_PT });
