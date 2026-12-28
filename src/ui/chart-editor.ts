// The chart's data and settings beside the page (Insert > Chart, and double-clicking a chart in
// Canvas, Presentation, Design and Document modes): a pane on the right with the chart's data in a
// grid (a real sheet: type, paste from Excel, use formulas) and every setting Spreadsheet mode's
// chart panel has. There is one chart everywhere: the same chart, settings and saving as
// Spreadsheet mode, with its data kept with it as Word and PowerPoint keep a chart's. The chart on
// the page follows each change (each change is one step of Undo there, and Ctrl+Z in the pane is
// the page's Undo: there is one list of steps). The ▸ folds the pane to a strip along the right;
// × closes it.

import { radioGroup } from './radio-keys';
import { SheetView, MAX_BLOCK_CELLS } from './sheet-view';
import { SheetCharts } from './sheet-chart-ui';
import { addInfo } from './info-tip';
import { setChartPaneHandle } from './chart-pane-hub';
import { Workbook, copyRange, type Sheet } from '../sheet/workbook';
import { Chart, ChartKind, CHART_NAMES, boundedChartFromRange, sameChartData, nameIsRef, mapChartRefs, hasLevels } from '../sheet/chart';
import { ChartBox, boxSheetName, sheetCells, trimmedCells, PX_PER_PT, CHART_PRESETS, sizedBox } from '../sheet/chart-box';
import { inRaisedLetters, pastedBlock } from '../sheet/raised-text';
import { MAX_COLS, MAX_ROWS, parseRange, type Range } from '../sheet/refs';
import { adjustFormula } from '../sheet/formula';
import { paneEdge } from './pane-edge';
import { copyWasRefused, nativeText, NO_TEXT_IN_DRAWING, pasteLacksText } from '../io/clipboard';

const KINDS = Object.keys(CHART_NAMES) as ChartKind[];
const KIND_ICONS: Record<ChartKind, string> = {
  scatter: '⁘', line: '⟋', column: '▥', bar: '☰', area: '◭', pie: '◔', combo: '◧', histogram: '▇', box: '⊟', bubble: '◯', radar: '✳',
  sankey: '⫘', treemap: '▦', decomp: '⊢',
};

/** A chart on a page that the pane is editing. */
export interface ChartBinding {
  /** The chart as it is on the page now, at the size it is shown (null: it is gone, or another drawing or file is showing). */
  current(): ChartBox | null;
  /**
   * Put the changed chart on the page (one step of Undo). `final`: the pane is letting go of it
   * or the file is being saved, so its picture for other programs is made at full quality (while
   * typing, a quicker one; the page itself draws the chart from its data). `pictureOnly`: nothing
   * but that picture changes, so it joins the last step rather than making one of its own.
   */
  commit(b: ChartBox, final: boolean, pictureOnly?: boolean): void;
  /** Delete the chart from the page. */
  remove(): void;
  /** The page's Undo and Redo (Ctrl+Z and Ctrl+Y in the pane: one list of steps). */
  undo(): void;
  redo(): void;
  /** Called once the pane has let go of the chart: `byUser` when closed with × or Esc. */
  closed?(byUser: boolean): void;
}

/** The block of the sheet with data in it (from A1). */
function usedBlock(s: Sheet): Range {
  return { r1: 0, c1: 0, r2: Math.max(0, s.lastRow), c2: Math.max(0, s.lastCol) };
}

/** A series without its note that its name is text: the name is taken afresh from the cells. */
const withoutNameText = (s: Chart['series'][number] | undefined): Partial<Chart['series'][number]> => { if (!s) return {}; const { nameText: _t, ...rest } = s; return rest; };

/** A name typed in (text, not a cell reference): it stays when the chart takes in more cells. */
const typedName = (s: Chart['series'][number] | undefined): Pick<Chart['series'][number], 'name' | 'nameText'> | null =>
  s && s.name !== undefined && !nameIsRef(s) ? { name: s.name, ...(s.nameText ? { nameText: true } : {}) } : null;

/** The block a series' values reference ("=Sheet1!$B$2:$B$9" → B2:B9), or null. */
const refBlock = (ref: string | undefined): Range | null => (ref ? parseRange(ref.replace(/^=/, '').replace(/^.*!/, '')) : null);

/**
 * The first of these series whose values (`own`) come from the same column as a block (or, charted by rows, the same
 * row). A name typed in goes with its data: a row added below changes the range, not its column, but a column inserted
 * or deleted to the left puts another series at the same place in the list.
 */
function byLine<T>(series: T[], own: (o: T) => string | undefined): (ref: string | undefined) => T | undefined {
  // (a single cell is in a column and in a row: by its column with another in one column, else by its row)
  const columns = new Map<number, number>(), rows = new Map<number, number>(), rowsOnly = new Map<number, number>();
  const first = (m: Map<number, number>, line: number, i: number) => { if (!m.has(line)) m.set(line, i); };
  series.forEach((o, i) => {
    const b = refBlock(own(o));
    if (!b) return;
    if (b.c1 === b.c2) first(columns, b.c1, i);
    if (b.r1 === b.r2) { first(rows, b.r1, i); if (b.c1 !== b.c2) first(rowsOnly, b.r1, i); }
  });
  return (ref) => {
    const b = refBlock(ref);
    if (!b) return undefined;
    const row = b.r1 === b.r2 ? (b.c1 === b.c2 ? rowsOnly : rows).get(b.r1) : undefined, column = b.c1 === b.c2 ? columns.get(b.c1) : undefined;
    const at = row === undefined ? column : column === undefined ? row : Math.min(row, column);
    return at === undefined ? undefined : series[at];
  };
}

/**
 * The chart charting a block again, keeping its look and each series' own settings, and a name
 * typed in on the series whose values come from the same column as before (the pane's chart
 * follows rows and columns inserted or deleted, ChartPane.load, so that column is where it is now).
 * `was`: the kind it was when its series were made, for a chart just made another kind.
 * A block too large to chart gives back the chart it was given, the same object.
 */
export function rechart(c: Chart, s: Sheet, r: Range, was: ChartKind = c.kind): Chart {
  // (bounded as Insert's chart is: one far-off cell, ZZ100000 say, would otherwise make a series of every empty
  // column; a block still too large keeps the chart as it was; outside review of #1304)
  const fresh = boundedChartFromRange(s, r, c.kind);
  if (!fresh) return c;
  // (each series' own settings, error bars and fitted lines, go with the column its values come from, as a typed
  // name does: by place in the list, a bubble chart's columns taken in pairs would give them to another measurement;
  // a chart whose values aren't each one column keeps them by place)
  // (in a chart of levels every series has the same values, the weights: its column is its level's, the categories)
  // (its series, as they are, still go by the kind they were made for: made a chart of levels, they all share their categories)
  const own = (o: Chart['series'][number]) => (hasLevels(was) ? o.x : o.y);
  const newOwn = (o: Chart['series'][number]) => (hasLevels(c.kind) ? o.x : o.y);
  // (a series whose column was deleted has none, and the others still go by theirs)
  const byColumn = c.series.every((o) => { const b = refBlock(own(o)); return b ? b.c1 === b.c2 : !!own(o)?.includes('#REF!'); });
  // (each looked up by its line, not looked for among all of them: a table can have thousands of columns)
  const namedOn = byLine(c.series.filter((o) => typedName(o)), own), on = byColumn ? byLine(c.series, own) : null;
  return {
    ...c,
    series: fresh.series.map((f, i) => {
      const named = namedOn(newOwn(f));
      const mine = on ? on(newOwn(f)) : c.series[i];
      // (a bubble size the block no longer gives goes: kept, the bubbles would stay on the old cells, not follow the table)
      const { size: _size, ...kept } = withoutNameText(mine);
      return { ...kept, ...(typedName(named) ?? { name: f.name }), x: f.x, y: f.y, ...(f.size ? { size: f.size } : {}) };
    }),
    legend: c.legend === 'none' && fresh.series.length > 1 && c.series.length <= 1 ? 'right' : c.legend,
  };
}

/** What the pane says when rechart refuses: Chart All the Data, another chart type, and data that grew. */
const TOO_LARGE = 'The data is too large to chart all of it, so the chart was kept as it was.';
const TOO_LARGE_TYPE = 'The data is too large to chart all of it as this type, so the chart kept the cells it had.';
const TOO_LARGE_GROWN = 'The data is now too large to chart all of it, so the chart keeps the cells it had.';

/** Does the chart chart the whole block (so rows and columns typed beside it should join it)? */
function chartsWhole(c: Chart, s: Sheet): boolean {
  // (a fitted line is a setting of the series, not which cells it charts: a chart with one still
  // takes new rows; chartFromRange makes none)
  // (bounded as rechart is: a block too large to chart is not charted whole)
  const all = boundedChartFromRange(s, usedBlock(s), c.kind);
  return !!all && sameChartData(c, all, () => '');
}

/** What a box charts and how, leaving out its size (which the page owns: dragging the chart's corners). */
export function boxPrint(b: ChartBox): string {
  const { w: _w, h: _h, ...rest } = b.chart;
  // (cells as a sheet keeps them: trailing blanks off; Sheet1 named or not is the same)
  return JSON.stringify([rest, trimmedCells(b.cells), b.sheet && b.sheet !== 'Sheet1' ? b.sheet : '']);
}

/** The window width the pane goes under the page at (src/app.css, the pane's narrow-window rules). */
const NARROW = '(max-width: 760px)';

/** How long after the last change the page's chart is brought up to date (ms). */
const COMMIT_MS = 350;

/** The pane opened, closed, folded or changed width: toolboxes kept at the drawing's corner move clear of it. */
const moved = (): void => { requestAnimationFrame(() => document.dispatchEvent(new Event('chrome-moved'))); };

/** The same, for a width being dragged: asked on every move, told once a frame. */
const movedPerFrame = (): (() => void) => {
  let asked = false;
  return () => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => { asked = false; document.dispatchEvent(new Event('chrome-moved')); });
  };
};

/** The pane's width for a wanted one: at least 300 px, at most 70% of the window. */
function paneWidth(px: number): number { return Math.round(Math.max(300, Math.min(window.innerWidth * 0.7, px))); }

const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* (not kept) */ } },
};

/** Does this control of the settings take typed text (so that drawing the settings again would take its caret)? */
function takesText(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !['checkbox', 'radio', 'color', 'range', 'button', 'submit', 'reset', 'file', 'image'].includes(el.type);
}

/** The lists and tick boxes of the settings with a name: the kind of control and its row's name. */
function controlsNamed(root: HTMLElement, id: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('select, input')].filter((c) => controlId(c) === id);
}

const controlId = (c: HTMLElement): string => `${c.tagName}:${(c as HTMLInputElement).type}:${c.closest('.cp-row')?.firstElementChild?.textContent ?? ''}`;

/** A list or tick box of the settings, named so it can be found again once they are drawn again: its row's name, and which one of that name it is. */
function controlKey(root: HTMLElement, el: HTMLElement): { id: string; nth: number } | null {
  if (!(el instanceof HTMLSelectElement || el instanceof HTMLInputElement)) return null;
  const id = controlId(el);
  return { id, nth: controlsNamed(root, id).indexOf(el) };
}

const cellCount = (cells: string[][]): number => cells.reduce((n, r) => n + r.length, 0);

class ChartPane {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private kinds: HTMLElement;
  private gridEl: HTMLElement;
  private settings: HTMLElement;
  private presetMenu: HTMLElement;
  private bind: ChartBinding | null = null;
  private wb: Workbook | null = null;
  /** The chart's kept workbook, from the box the pane was given (ChartBox.book). */
  private book: ChartBox['book'];
  /** Where some of the numbers its file had were too many to keep (ChartBox.cut), how many cells were; null where none were left out. */
  private cut: number | null = null;
  private sheet: Sheet | null = null;
  private view: SheetView | null = null;
  private charts: SheetCharts | null = null;
  private chart: Chart | null = null;
  private whole = false;
  /** Whether the data of a chart of all of it has grown too large to chart (said once, until it fits again). */
  private outgrown = false;
  private lastBlock: Range = { r1: 0, c1: 0, r2: 0, c2: 0 };
  /** The print of what the page has (to tell a change made there, such as Undo, from ours). */
  private committed = '';
  private timer = 0;
  private queued = false;
  /** A button is held down in the settings: a redraw waits for its release, so the click lands on the control pressed. */
  private pressing = false;
  private paintAfterPress = false;
  /** The last change on the page was a quick one (its picture to be made again at full quality on letting go). */
  private rough = false;
  folded = false;
  /** The width the pane is set to (px; null: the usual one), as saved; what shows is held to what the window has room for. */
  private wanted: number | null = null;

  constructor(private flash: (msg: string, ms?: number) => void) {
    // (a section, not an aside: the app's own keys, such as Save, are not taken in side panels)
    const el = document.createElement('section');
    el.id = 'chart-pane';
    el.className = 'cpane';
    el.hidden = true;
    el.setAttribute('role', 'complementary');
    el.setAttribute('aria-label', 'Chart Data');
    el.innerHTML = `
      <button type="button" class="cpane-strip" title="Show the chart's data and settings">Chart Data</button>
      <div class="cpane-grip"></div>
      <div class="cpane-body">
        <div class="cpane-head">
          <b class="cpane-title">Chart Data</b>
          <span class="cpane-gap"></span>
          <button type="button" class="cpane-btn cpane-presets-btn" aria-haspopup="menu" title="Start from a ready-made chart">Templates ▾</button>
          <button type="button" class="cpane-btn" data-act="fold" title="Fold the pane to a strip along the right" aria-label="Fold the chart pane">▸</button>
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
    radioGroup(this.kinds);
    this.gridEl = q('.cpane-grid');
    this.settings = q('.cpane-settings');
    this.presetMenu = q('.cpane-menu');
    // the fold button says where the strip goes: along the right beside the page, along the bottom in a narrow window
    const fold = q<HTMLButtonElement>('[data-act=fold]');
    const wording = (): void => {
      const under = typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches;
      fold.textContent = under ? '▾' : '▸';
      fold.title = `Fold the pane to a strip along the ${under ? 'bottom' : 'right'}`;
    };
    wording();
    if (typeof window.matchMedia === 'function') window.matchMedia(NARROW).addEventListener?.('change', wording);
    addInfo(q('.cpane-title'), 'The chart’s own data and every chart setting, as in Spreadsheet mode. The chart on the page changes as you type; each change is one step of Undo, and Ctrl+Z here undoes on the page. A template replaces the chart’s data and look (Undo brings them back). Its data is saved with it (in Word and PowerPoint files as the chart’s embedded workbook, for their Edit Data).');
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
      const row = document.createElement('div');
      row.className = 'cpane-menu-row';
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: p.name, title: `Start from the ${p.name} template` });
      b.setAttribute('role', 'menuitem');
      b.addEventListener('click', () => { this.presetMenu.hidden = true; this.usePreset(p.id); });
      row.append(b);
      addInfo(row, p.about);
      this.presetMenu.append(row);
    }
    q('.cpane-presets-btn').addEventListener('click', () => { this.presetMenu.hidden = !this.presetMenu.hidden; });
    q('.cpane-strip').addEventListener('click', () => this.setFolded(false));
    q('[data-act=fold]').addEventListener('click', () => this.setFolded(true));
    q('[data-act=close]').addEventListener('click', () => this.close(true));
    q('[data-act=whole]').addEventListener('click', () => {
      if (!this.sheet || !this.chart) return;
      // (a block still too large to chart once its empty columns are left out keeps the chart as it was, and says so:
      // nor does the chart follow the data from then on, as one of all of it would)
      const all = usedBlock(this.sheet);
      const next = rechart(this.chart, this.sheet, all);
      if (next === this.chart) { this.flash(TOO_LARGE, 6000); return; }
      this.chart = next;
      this.whole = true;
      this.outgrown = false;
      this.lastBlock = all;
      this.changed();
    });

    // the width: dragged on the grip, remembered on this computer (held to what the window has room for, when it is
    // used and as the window changes: a width saved on a big screen would squeeze the page to nothing on a small one)
    const grip = q<HTMLElement>('.cpane-grip');
    const set = (): void => { if (this.wanted === null) el.style.removeProperty('--cpane-w'); else el.style.setProperty('--cpane-w', `${paneWidth(this.wanted)}px`); };
    const saved = parseFloat(store.get('chart.paneWidth') ?? '');
    this.wanted = Number.isFinite(saved) && saved > 0 ? saved : null;
    set();
    window.addEventListener('resize', () => {
      const before = el.style.getPropertyValue('--cpane-w');
      set();
      // (the window holds the pane to another width now, so its edge says another one too)
      edge?.refresh();
      if (el.style.getPropertyValue('--cpane-w') !== before) { this.view?.refresh(); moved(); }
    });
    // (a toolbox at a corner of the drawing follows the pane's edge as it is dragged, and where it ends)
    const tell = movedPerFrame();
    const edge = paneEdge({
      grip, pane: el, name: 'Chart Data pane',
      width: () => this.wanted,
      shown: () => el.getBoundingClientRect().width || paneWidth(0),
      held: (px) => paneWidth(px),
      set: (px, how) => { this.wanted = px; set(); if (how === 'ended') store.set('chart.paneWidth', el.style.getPropertyValue('--cpane-w')); if (how !== 'moving') this.view?.refresh(); tell(); },
      isFixed: () => this.folded,
    });

    // a change made on the page (Undo there, or the chart deleted) is picked up on coming back to the pane
    el.addEventListener('pointerenter', () => this.checkPage());
    el.addEventListener('focusin', (e) => { if (!this.body.contains(e.relatedTarget as Node | null)) this.checkPage(); });
    this.settings.addEventListener('focusout', () => setTimeout(() => { if (!this.settings.contains(document.activeElement)) this.paint(); }, 0));
    // (a box typed in commits as the next control is pressed: the redraw that follows waits for the
    // release, or the control under the pointer would be replaced and the click lost)
    let held = 0;
    const release = () => {
      if (!this.pressing) return;
      this.pressing = false;
      clearTimeout(held);
      // (after the click itself: its change asks for its own redraw, which this one joins)
      if (this.paintAfterPress) setTimeout(() => { this.paintAfterPress = false; this.paint(); }, 0);
    };
    this.settings.addEventListener('pointerdown', () => {
      this.pressing = true;
      // (a list's own pop-up may take the release: never wait past a moment)
      clearTimeout(held);
      held = window.setTimeout(release, 600);
    });
    this.settings.addEventListener('click', release, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    el.addEventListener('keydown', (e) => this.keydown(e));
    this.gridEl.addEventListener('paste', (e) => {
      if (!this.view || this.view.editing) return;
      if (copyWasRefused()) { e.preventDefault(); e.stopPropagation(); this.flash(NO_TEXT_IN_DRAWING); return; }
      const text = (e as ClipboardEvent).clipboardData?.getData('text/plain');
      if (!text) { if (pasteLacksText((e as ClipboardEvent).clipboardData)) this.pasteNative(e); return; }
      e.preventDefault();
      e.stopPropagation();
      this.pasteText(text, (e as ClipboardEvent).clipboardData?.getData('text/html'));
    }, true);
    document.addEventListener('pointerdown', (e) => { if (!this.presetMenu.hidden && !(e.target as Element).closest?.('.cpane-menu, .cpane-presets-btn')) this.presetMenu.hidden = true; }, true);
  }

  get open(): boolean { return !!this.bind; }
  get binding(): ChartBinding | null { return this.bind; }

  /** Show the pane on a chart (unfolded: a chart was just inserted or double-clicked). */
  show(b: ChartBinding): void {
    // the chart it had keeps its last change, the cell being typed in too
    if (this.bind && this.bind !== b) { this.flush(true); this.release(false); }
    const start = b.current();
    if (!start) { if (!this.bind) { this.el.hidden = true; moved(); } return; }
    this.bind = b;
    this.load(start);
    this.el.hidden = false;
    this.setFolded(false);
    requestAnimationFrame(() => { this.view?.refresh(); this.view?.focus(); });
  }

  /** Close the pane (the last change, the cell being typed in too, goes onto the page first). */
  close(byUser = false): void {
    if (!this.bind) return;
    this.flush(true);
    this.release(byUser);
    this.el.hidden = true;
    moved();
  }

  /** The page changed: when the chart is gone from it, the pane lets go of it at once (nothing is written to it). */
  checkGone(): void {
    if (this.bind && !this.bind.current()) this.hide();
  }

  /** Undo or Redo on the page (a button, or the page's own keys): its type, data and settings are shown again as they are there. */
  reload(): void {
    const b = this.bind;
    if (!b) return;
    const now = b.current();
    if (!now) { this.hide(); return; }
    if (boxPrint(now) === this.committed) return;
    // (nor is there a picture of the pane's own to make again: making one after an Undo would clear Redo)
    this.rough = false;
    this.checkPage();
  }

  private hide(): void {
    this.release(false);
    this.el.hidden = true;
    moved();
  }

  /** Let go of the chart (after its last change was put on the page, or when it is gone). */
  private release(byUser: boolean): void {
    const b = this.bind;
    clearTimeout(this.timer);
    this.timer = 0;
    this.view?.cancelEdit();
    if (this.wb) this.wb.onChange = () => {};
    this.bind = null;
    this.wb = null; this.sheet = null; this.charts = null; this.chart = null;
    // (and the kept workbook, up to 32 MB as text: the pane stays open for the next chart)
    this.book = undefined;
    this.rough = false;
    this.settings.replaceChildren();
    b?.closed?.(byUser);
  }

  setFolded(on: boolean): void {
    this.folded = on;
    this.el.classList.toggle('folded', on);
    moved();
    if (!on) requestAnimationFrame(() => { this.view?.refresh(); this.paint(); });
  }

  /** The pane's data and chart from a box. */
  private load(start: ChartBox): void {
    if (this.wb) this.wb.onChange = () => {};
    const wb = new Workbook([boxSheetName(start)]);
    if (start.autoChem === false) wb.autoChem = false;
    wb.forChart = true;
    const sheet = wb.sheet;
    // (the pane's chart isn't on its sheet, so the sheet doesn't move its references: it follows
    // rows and columns inserted or deleted here as a chart on a sheet does, so a name typed in stays
    // with its column, rechart)
    const adjust = wb.adjustAllFormulas.bind(wb);
    wb.adjustAllFormulas = (ch) => {
      adjust(ch);
      if (this.wb === wb && this.chart) this.chart = mapChartRefs(this.chart, (f) => adjustFormula(f, sheet.name, ch));
    };
    wb.build(() => start.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') sheet.setInput(r, c, t); })));
    this.wb = wb;
    this.sheet = sheet;
    this.chart = { ...start.chart };
    // (the workbook a Word or PowerPoint chart came with goes back with it: saved as it was while
    // the data and references are unchanged, ChartBox.book; a change to the look keeps it)
    this.book = start.book;
    this.cut = start.cut ? cellCount(start.cells) : null;
    this.whole = chartsWhole(this.chart, sheet);
    this.outgrown = false;
    this.lastBlock = usedBlock(sheet);
    const view = this.grid();
    this.view = view;
    view.wheelBySettings = false;
    const charts = new SheetCharts({ view, edit: (label, fn) => wb.edit(label, () => fn(sheet)), flash: this.flash });
    charts.ownData = true;
    charts.kindHook = (_k, apply) => this.kindChange(apply);
    charts.target = {
      get: () => this.chart,
      set: (c) => { this.chart = c; this.whole = chartsWhole(c, sheet); this.changed(); },
      remove: () => this.removeChart(),
    };
    wb.onChange = () => {
      view.refresh();
      const now = usedBlock(sheet);
      // the data grew or shrank: a chart of all of it follows (grown too large, it keeps its cells and says so once, and
      // follows again when the data fits)
      if (this.whole && this.chart && (now.r2 !== this.lastBlock.r2 || now.c2 !== this.lastBlock.c2)) {
        const next = rechart(this.chart, sheet, now);
        const refused = next === this.chart;
        if (refused && !this.outgrown) this.flash(TOO_LARGE_GROWN, 6000);
        this.outgrown = refused;
        this.chart = next;
      }
      this.lastBlock = now;
      this.changed();
    };
    view.show(wb);
    this.charts = charts;
    // (what the page has, as the pane keeps it: opening and closing with no change changes nothing)
    this.committed = boxPrint(this.box()!);
    // (nor is there a picture of the pane's own to make again: making one after an Undo here would clear Redo)
    this.rough = false;
    this.paint(true);
  }

  /** The grid, made once (each chart's data is shown in it in turn). */
  private grid(): SheetView {
    if (this.view) return this.view;
    const holder = document.createElement('div');
    holder.className = 'cpane-grid-host';
    this.gridEl.replaceChildren(holder);
    return new SheetView(holder, {
      structureBox: () => ({ w: 0, h: 0 }),
      structureBitmap: () => null,
      editStructure: () => this.flash('Charts take numbers and labels: structures go in Spreadsheet mode.'),
      key: (e) => this.gridKey(e),
      changed: () => {},
      contextMenu: () => {},
      filterMenu: () => {},
      flash: (m, ms) => this.flash(m, ms),
      typing: () => {},
    });
  }

  /** The pane's chart as a box (with most of its cells gone, its data was replaced: no numbers of its file are missing from that). */
  private box(): ChartBox | null {
    if (!this.chart || !this.sheet) return null;
    const cells = sheetCells(this.sheet);
    return { chart: this.chart, cells, ...(this.sheet.name !== 'Sheet1' ? { sheet: this.sheet.name } : {}), ...(this.sheet.wb.autoChem ? {} : { autoChem: false as const }), ...(this.cut !== null && (this.cut ? cellCount(cells) * 2 > this.cut : !cellCount(cells)) ? { cut: true as const } : {}), ...(this.book ? { book: this.book } : {}) };
  }

  /** Something changed here: the panel is drawn again, and the page's chart follows a moment later. */
  private changed(): void {
    this.paint();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(this.tick, COMMIT_MS);
  }

  /**
   * The moment after a change: the page's chart follows, even while a cell is being typed in now
   * (the next one, say): that cell's typing is not ended for it, and goes on the page with the next
   * change. A change made on the page since (Undo there) wins: the pane takes it in instead.
   */
  private tick = (): void => {
    this.timer = 0;
    const now = this.bind?.current();
    if (now && boxPrint(now) !== this.committed) { this.checkPage(); return; }
    this.flush(false, true);
  };

  /**
   * Put the pane's chart on the page now (if it changed), the cell being typed in too (unless
   * `typingStays`). `final`: the pane is letting go of it or the file is being saved (its picture
   * is made at full quality).
   */
  flush(final = false, typingStays = false): void {
    // (a cell still being typed in counts: Enter was not needed)
    if (this.view?.editing && this.bind && !typingStays) this.view.commitEdit();
    clearTimeout(this.timer);
    this.timer = 0;
    const b = this.bind, box = this.box();
    if (!b || !box) return;
    const print = boxPrint(box);
    const same = print === this.committed;
    if (same && !(final && this.rough)) return;
    const now = b.current();
    if (!now) { this.flash('The chart is no longer there: the change was not made.', 5000); this.hide(); return; }
    // only the picture to make again, but the page's chart changed since (Undo on the ribbon): the
    // pane's copy is out of date, and putting it back would bring back what was undone
    if (same && boxPrint(now) !== this.committed) { this.rough = false; return; }
    this.committed = print;
    this.rough = !final;
    b.commit(box, final, same);
  }

  /** Coming back to the pane: a change made on the page since (Undo, a paste over it) is taken in. */
  private checkPage(): void {
    const b = this.bind;
    if (!b) return;
    const now = b.current();
    if (!now) { if (!this.timer) this.hide(); return; }
    if (boxPrint(now) === this.committed) return;
    // (the page changed since the pane's last change went on it: the page wins, and a change of the
    // pane's still waiting is not put back over it later; the user is told it was not made)
    const mine = this.box();
    const dropped = !!mine && boxPrint(mine) !== this.committed;
    clearTimeout(this.timer);
    this.timer = 0;
    // a cell being typed in keeps what is typed in it: it is opened again on the page's data, at
    // the same cell, and goes in when its typing ends
    const ed = this.view?.editing;
    const typing = ed ? { r: ed.r, c: ed.c, mode: ed.mode, text: this.view!.input.value } : null;
    const had = this.el.contains(document.activeElement);
    this.load(now);
    const view = this.view;
    if (typing && view?.sheet) {
      view.select({ r1: typing.r, c1: typing.c, r2: typing.r, c2: typing.c });
      if (typing.mode === 'enter') view.editCell(typing.text);
      else {
        view.editCell();
        if (view.editing) { view.input.setText(typing.text); view.input.setSelectionRange(typing.text.length, typing.text.length); }
      }
    }
    // (the reload took away what had the keys: the grid has them, not the app underneath)
    if (had && !this.el.contains(document.activeElement)) this.view?.focus();
    if (dropped) this.flash('The chart was changed on the page (by Undo, say), so the pane shows it as it is there now; its own last change was not made.', 6000);
  }

  /** The pane's type buttons, and the settings' Type list and menu (SheetCharts.kindHook): one way, so both chart the same. */
  private setKind(k: ChartKind): void {
    this.charts?.setKind(k);
  }

  private kindChange(apply: () => void): void {
    if (!this.sheet) return;
    const was = this.whole, kind = this.chart?.kind;
    apply();
    // a chart of all the data takes it as the new kind takes a table (a bubble chart's columns in pairs, a histogram's one column)
    // (one the new kind can't take whole, a Sankey chart's levels over a block too large, keeps its data, and says so)
    if (was && this.chart) {
      const next = rechart(this.chart, this.sheet, usedBlock(this.sheet), kind);
      this.whole = next !== this.chart;
      if (!this.whole) this.flash(TOO_LARGE_TYPE, 6000);
      this.outgrown = false;
      this.chart = next;
      this.changed();
    }
  }

  private usePreset(id: string): void {
    const p = CHART_PRESETS.find((x) => x.id === id);
    const b = this.bind;
    if (!p || !b) return;
    // (a change still on its way to the page goes there first, so Undo has it; not over one made on the page since)
    const shown = b.current();
    if (shown && boxPrint(shown) === this.committed) this.flush();
    const now = b.current();
    if (!now) return;
    const made = p.make(now.chart.w / PX_PER_PT, now.chart.h / PX_PER_PT);
    // (the new chart is the page's chart: same id and size, and its text size on a slide)
    const box = sizedBox({ ...made, chart: { ...made.chart, id: now.chart.id, ...(now.chart.fontSize ? { fontSize: now.chart.fontSize } : {}) } }, now.chart.w / PX_PER_PT, now.chart.h / PX_PER_PT);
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
      if (this.pressing) { this.paintAfterPress = true; return; }
      for (const b of this.kinds.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-checked', String(b.dataset.kind === c.kind));
      const held = document.activeElement;
      const inside = held instanceof HTMLElement && held !== this.settings && this.settings.contains(held) ? held : null;
      // (a box being typed in is never rebuilt: its caret would go; a list, tick box or button is, so what depends on it follows at once)
      if (inside && takesText(inside)) return;
      const key = inside ? controlKey(this.settings, inside) : null;
      const top = this.settings.scrollTop;
      this.settings.replaceChildren(...charts.panel(c));
      this.settings.scrollTop = top;
      // the list or tick box that was changed keeps the keys (found again by its row's name and place)
      if (key) controlsNamed(this.settings, key.id)[key.nth]?.focus({ preventScroll: true });
      // (a button that redrew the settings, or a control gone with it: the keys stay in the pane's grid,
      // not on the page underneath)
      if (inside && !this.settings.contains(document.activeElement)) this.view?.focus();
    });
  }

  private keydown(e: KeyboardEvent): void {
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (!this.presetMenu.hidden) { this.presetMenu.hidden = true; e.stopPropagation(); return; }
      if (this.view?.editing) return;
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
      return;
    }
    // Undo and Redo are the page's (one list of steps), unless a box of the settings is being typed in
    const typing = this.view?.editing || (e.target instanceof HTMLElement && e.target.closest('.cpane-settings') && /^(INPUT|TEXTAREA)$/.test(e.target.tagName));
    if (ctrl && !e.altKey && !typing && (k === 'z' || k === 'y')) {
      e.preventDefault();
      e.stopPropagation();
      this.flush();
      const b = this.bind;
      if (!b) return;
      if (k === 'y' || e.shiftKey) b.redo(); else b.undo();
      this.checkPage();
      return;
    }
    // Save, Open, New, Print, closing the window, moving between tabs and the function keys still
    // reach the app (Save with the last change in); every other key stays in the pane
    if (ctrl && ['s', 'o', 'n', 'p', 'w'].includes(k)) { this.flush(true); return; }
    if ((ctrl && e.key === 'Tab') || /^F\d+$/.test(e.key)) return;
    e.stopPropagation();
  }

  /** The grid's own keys: Copy and Cut (Undo and Redo are the page's: keydown). */
  private gridKey(e: KeyboardEvent): boolean {
    const wb = this.wb, sheet = this.sheet, view = this.view;
    if (!wb || !sheet || !view) return false;
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl) return false;
    const k = e.key.toLowerCase();
    if (k === 'c' || k === 'x') {
      const R = paneCopyRange(sheet, view.sel.range);
      // (a selection that is mostly empty can still span millions of cells: as the sheet's own Copy, too many is said, not looped over)
      if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) > MAX_BLOCK_CELLS) { this.flash(`That is too many cells to ${k === 'x' ? 'cut' : 'copy'} at once.`); return true; }
      const rows: string[] = [];
      for (let r = R.r1; r <= R.r2; r++) {
        const out: string[] = [];
        for (let c = R.c1; c <= R.c2; c++) out.push(paneCopyText(sheet.cell(r, c)?.input ?? ''));
        rows.push(out.join('\t'));
      }
      // (each row ends in a line break, as Excel's copy does, so blank cells at the foot of one column paste back too)
      const text = rows.length ? rows.join('\n') + '\n' : '';
      const written = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));
      // (Cut empties the cells only once their text is on the clipboard: if it can't be put there, nothing is lost;
      // nor if the cells were changed meanwhile, a paste or a typed value that was never copied)
      const edits = wb.edits;
      written.then(() => {
        if (k !== 'x' || this.wb !== wb || this.sheet !== sheet) return;
        if (wb.edits !== edits) { this.flash('The cells were changed while they were put on the clipboard, so they were not cut.', 5000); return; }
        wb.edit('Cut', () => { for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) sheet.setInput(r, c, ''); });
      }, () => this.flash(k === 'x' ? 'The cells could not be put on the clipboard, so they were not cut.' : 'The cells could not be put on the clipboard.', 5000));
      return true;
    }
    // (Paste: the paste event brings the text; reading the clipboard straight may be refused)
    return false;
  }

  /**
   * In the Windows app, a paste with no plain text: a drawing copied here as an object for Word has
   * its SMILES only as "SMILES", read from the clipboard for the cell. With no text there either (a
   * picture), the paste goes on to the page behind, as one the grid doesn't take does.
   */
  private pasteNative(e: Event): void {
    e.preventDefault();
    e.stopPropagation();
    const { view, sheet, bind } = this;
    void nativeText().catch(() => '').then((text) => {
      // (the pane closed, or showing another chart by now)
      if (this.view !== view || this.sheet !== sheet || this.bind !== bind) return;
      if (text) { if (!view?.editing) this.pasteText(text); return; }
      document.body.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
    });
  }

  private pasteText(text: string, html?: string): void {
    const wb = this.wb, sheet = this.sheet, view = this.view;
    if (!wb || !sheet || !view) return;
    // (split at tabs only, as Excel's Paste does: a cell with a comma pastes as one)
    const block = pastedBlock(text, html);
    if (!block.rows) return;
    // (a chart keeps the letters of its data and not their looks: a raised part goes in as raised letters)
    for (const row of block.cells) row.forEach((x, j) => { if (x?.runs) row[j] = { input: inRaisedLetters(x) }; });
    const { r, c } = view.sel.active;
    // (as in a sheet, cells that would run off it aren't pasted at all, rather than only the part that fits)
    if (r + block.rows > MAX_ROWS || c + block.cols > MAX_COLS) { this.flash('The copied cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000); return; }
    wb.edit('Paste', () => sheet.paste({ row: r, col: c }, block, 'all'));
    view.select({ r1: r, c1: c, r2: r + block.rows - 1, c2: c + block.cols - 1 }, { r, c }, { r, c });
  }
}

let pane: ChartPane | null = null;

/** The pane, made on first use beside the page (in the work area, right of everything else). */
function thePane(flash: (msg: string, ms?: number) => void): ChartPane {
  if (!pane) {
    const made = new ChartPane(flash);
    pane = made;
    setChartPaneHandle({ flush: () => made.flush(true), close: () => made.close(), check: () => made.checkGone(), reload: () => made.reload() });
  }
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

/** Put any change still waiting in the pane onto the page now, at full quality (before saving, for one). */
export function flushChartPane(): void {
  pane?.flush(true);
}

/** What the chart pane is editing (null: it is closed). */
export function chartPaneBinding(): ChartBinding | null {
  return pane?.binding ?? null;
}

/** The chart's size in points (its pixels at 96 to the inch). */
export const chartPoints = (c: Chart): { w: number; h: number } => ({ w: c.w / PX_PER_PT, h: c.h / PX_PER_PT });

/**
 * A cell's text as the Chart Pane's Copy writes it: in double quotes (its own doubled) when it holds
 * a tab or a line break or starts with a quote, as Excel's copy does, so it pastes back as one cell.
 */
export function paneCopyText(t: string): string {
  return /[\t\n\r]/.test(t) || t.startsWith('"') ? `"${t.replace(/"/g, '""')}"` : t;
}

/** The cells the Chart Pane's Copy and Cut take: as the sheet's own Copy (copyRange). */
export const paneCopyRange = copyRange;
