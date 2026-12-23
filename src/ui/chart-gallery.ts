// Insert > All Charts: every kind of chart in a pane, as the Styles pane shows the styles, each
// drawn from the cells selected (or from example numbers when nothing chartable is selected),
// so the right one can be picked by looking. Click one to insert it; the pane stays open to
// try another, and redraws when the selection changes.

import { FloatBox } from './float-box';
import { addInfo, setInfo } from './info-tip';
import type { SheetView } from './sheet-view';
import type { Sheet } from '../sheet/workbook';
import { CHART_NAMES, chartData, chartFromRange, hasLevels, type ChartKind } from '../sheet/chart';
import { newChartBox, boxData, CHART_PRESETS, type ChartPreset } from '../sheet/chart-box';
import { chartCanvas } from '../render/chart-draw';
import { colOf, inRange, rowOf, type Range } from '../sheet/refs';
import { pickedCells } from './picked-cells';

/** The kinds in groups, as Excel's Insert Chart window has them. */
const GROUPS: [string, ChartKind[]][] = [
  ['Common', ['scatter', 'line', 'column', 'bar']],
  ['Parts of a whole', ['pie', 'area', 'treemap']],
  ['Spread of values', ['histogram', 'box']],
  ['Several measures', ['combo', 'bubble', 'radar']],
  ['Flows and breakdowns', ['sankey', 'decomp']],
];

const W = 300, H = 186;

/**
 * The most rows and columns a picture in the pane is drawn from: a picture this small shows no
 * more, and a large sparse selection (A1 and ZZ100000, say) would otherwise build every point of
 * it at once. Insert still charts the whole selection.
 */
export const PREVIEW_ROWS = 2000, PREVIEW_COLS = 40;

/** The part of a range a picture in the pane is drawn from: its first rows and columns. */
export function previewRange(r: Range): Range {
  return { r1: r.r1, c1: r.c1, r2: Math.min(r.r2, r.r1 + PREVIEW_ROWS - 1), c2: Math.min(r.c2, r.c1 + PREVIEW_COLS - 1) };
}

/** A chart button's tooltip: no article to get wrong (an area chart), and the name keeps its capitals. */
export function chartTip(k: ChartKind): string {
  return `Insert Chart: ${CHART_NAMES[k]}`;
}

/** What the "i" by the pane's title says; `example`: nothing selected can be charted, so the pictures show example numbers; `words`: only the charts of names can be drawn from it. */
function galleryTip(example: boolean, words = false): string {
  const from = words
    ? 'The pictures are drawn from cells with no numbers: the charts that count names show those cells, and the others use example numbers.'
    : example
    ? 'These charts use example numbers: select cells with numbers, with their header row, to chart those.'
    : 'These charts are drawn from the cells selected, with their header row.';
  return `${from} Click one to insert it. A template puts its own example data in the sheet at the selected cell, with its chart beside it.`;
}

/** A number for each workbook the gallery has drawn from, so another one is told apart by more than its sheet's name. */
const bookIds = new WeakMap<object, number>();
let lastBookId = 0;
const bookId = (wb: object | null | undefined): number => {
  if (!wb) return 0;
  if (!bookIds.has(wb)) bookIds.set(wb, ++lastBookId);
  return bookIds.get(wb)!;
};

/**
 * Does a block of cells hold a value of a type? Goes through the cells with a value where they are
 * fewer than the block's: two cells far apart (A1 and Z1000000) span millions of empty ones, and
 * this is asked at each change of the selection.
 */
export function holds(s: Sheet, R: Range, type: 'number' | 'string'): boolean {
  if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) > s.values.size) {
    for (const [k, v] of s.values) if (typeof v === type && v !== '' && inRange(R, rowOf(k), colOf(k))) return true;
    return false;
  }
  for (let c = R.c1; c <= R.c2; c++) for (let r = R.r1; r <= R.r2; r++) { const v = s.value(r, c); if (typeof v === type && v !== '') return true; }
  return false;
}

export class ChartGallery {
  private box: FloatBox;
  private list: HTMLDivElement;
  /** The "i" by the title: how the pane works, and what its charts are drawn from now. */
  private info: HTMLElement | null;

  constructor(private view: () => SheetView, private insert: (k: ChartKind) => void, private insertPreset?: (p: ChartPreset) => void) {
    this.box = new FloatBox('Charts', () => {});
    this.box.el.classList.add('chart-gallery');
    this.box.el.querySelector<HTMLElement>('.fb-pin')?.setAttribute('hidden', '');
    this.info = addInfo(this.box.el.querySelector('.fb-title'), galleryTip(false));
    this.list = document.createElement('div');
    this.list.className = 'cg-list';
    this.box.body.append(this.list);
  }

  get open(): boolean { return this.box.open; }

  /** Closed when another tab shows: its charts are for the sheet's cells. */
  close(): void { if (this.box.open) this.box.close(); }

  toggle(near?: HTMLElement | null): void {
    if (this.box.open) { this.box.close(); return; }
    this.box.show(near);
    this.drawnFor = '\0';
    this.refresh();
  }

  /**
   * The cells a chart would be made from, as Insert takes them (null: nothing to chart). `words`: the
   * cells its picture is drawn from hold no number, which only a chart of levels can show (a treemap counts the rows of each name).
   */
  private source(): { sheet: Sheet; range: Range; words: boolean } | null {
    const v = this.view();
    const s = v.sheet;
    if (!s || s.dashboard) return null;
    let R = pickedCells(s, v.sel.range);
    if (R.r1 === R.r2 && R.c1 === R.c2) {
      // (an empty cell beside numbers charts those, as Insert does)
      const t = s.tableAt(R.r1, R.c1);
      R = t ? t.range : s.currentRegion(R.r1, R.c1);
    } else {
      // (nothing in the selection, a blank sheet with everything selected say: example numbers,
      // never a chart of every row and column)
      const used = s.chartableIn(R);
      if (!used) return null;
      R = used;
    }
    if (R.r1 === R.r2 && R.c1 === R.c2) return null;
    const seen = previewRange(R), words = !holds(s, seen, 'number');
    // (one column of nothing but text, or cells with no text either, have nothing to chart: example numbers)
    return words && (R.c1 === R.c2 || !holds(s, seen, 'string')) ? null : { sheet: s, range: R, words };
  }

  private drawnFor = '';
  /** The wait (ms) after the selection stops changing before the charts are drawn again. */
  private static readonly SETTLE_MS = 200;
  private settle = 0;
  /** Which drawing of the charts is current (an older one stops when a newer begins). */
  private round = 0;

  /**
   * Draw every kind again (from the selection as it is now); `ifMoved`: only when the selection
   * has changed, and then once it has stopped changing for a moment (dragging over thousands of
   * rows would draw them all at every step).
   */
  refresh(ifMoved = false): void {
    if (!this.box.open) return;
    const src = this.source();
    // (with the workbook itself and its count of changes: a value typed in the cells charted draws the pictures again
    // too, and so does another workbook whose sheet, cells and count happen to be the same; and its count of
    // recalculations, so a chemistry answer arriving later draws them again, not left at #BUSY!; outside review of #1304)
    const wb = this.view().wb;
    const key = src ? `${bookId(wb)}:${src.sheet.name}!${src.range.r1},${src.range.c1}:${src.range.r2},${src.range.c2}#${wb?.edits ?? 0}.${wb?.recalcs ?? 0}` : '';
    if (ifMoved && key === this.drawnFor) return;
    this.drawnFor = key;
    clearTimeout(this.settle);
    if (ifMoved) this.settle = window.setTimeout(() => this.draw(), ChartGallery.SETTLE_MS);
    else this.draw();
  }

  private draw(): void {
    if (!this.box.open) return;
    const src = this.source();
    const v = this.view();
    const round = ++this.round;
    if (this.info) setInfo(this.info, galleryTip(!src, src?.words));
    this.list.replaceChildren();
    // (the buttons come up at once, empty; each chart is drawn into its own a moment after the one before)
    const todo: (() => void)[] = [];
    for (const [name, kinds] of GROUPS) {
      const h = document.createElement('h3');
      h.textContent = name;
      const row = document.createElement('div');
      row.className = 'cg-row';
      for (const k of kinds) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cg-item';
        b.title = chartTip(k);
        const blank = document.createElement('canvas');
        blank.className = 'cg-pic';
        const label = document.createElement('span');
        label.textContent = CHART_NAMES[k];
        b.append(blank, label);
        b.addEventListener('click', () => { this.insert(k); });
        row.append(b);
        todo.push(() => {
          let pic: HTMLCanvasElement | null = null;
          try {
            if (src && v.wb && (!src.words || hasLevels(k))) {
              const c = { ...chartFromRange(src.sheet, previewRange(src.range), k), w: W, h: H };
              pic = chartCanvas(c, chartData(v.wb, src.sheet, c), 1);
            }
          } catch { pic = null; }
          if (!pic) {
            // (one kind that can't be drawn from the cells the others are drawn from)
            if (src) b.title = `${chartTip(k)} (the picture is of example numbers: the cells selected can't be drawn this way)`;
            const ex = newChartBox(k, W * 0.75, H * 0.75);
            pic = chartCanvas({ ...ex.chart, w: W, h: H }, boxData(ex), 1);
          }
          pic.className = 'cg-pic';
          blank.replaceWith(pic);
        });
      }
      this.list.append(h, row);
    }
    // ready-made charts with their own example data (the same templates as the chart pane in the other modes)
    if (this.insertPreset && CHART_PRESETS.length) {
      const h = document.createElement('h3');
      h.textContent = 'Templates';
      addInfo(h, CHART_PRESETS.map((p) => `${p.name}: ${p.about}`).join(' '));
      const row = document.createElement('div');
      row.className = 'cg-row';
      for (const p of CHART_PRESETS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cg-item';
        b.title = `Insert ${p.name}`;
        const blank = document.createElement('canvas');
        blank.className = 'cg-pic';
        const label = document.createElement('span');
        label.textContent = p.name;
        b.append(blank, label);
        b.addEventListener('click', () => this.insertPreset?.(p));
        row.append(b);
        todo.push(() => {
          const ex = p.make(W * 0.75, H * 0.75);
          const pic = chartCanvas({ ...ex.chart, w: W, h: H }, boxData(ex), 1);
          pic.className = 'cg-pic';
          blank.replaceWith(pic);
        });
      }
      this.list.append(h, row);
    }
    const some = () => {
      if (round !== this.round || !this.box.open) return;
      const t0 = performance.now();
      do todo.shift()!(); while (todo.length && performance.now() - t0 < 30);
      if (todo.length) setTimeout(some, 0);
    };
    some();
  }
}
