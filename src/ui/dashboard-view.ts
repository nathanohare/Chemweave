// A dashboard sheet on screen: its tiles on a grid, each drawn from the workbook's tables with
// the slicers applied. Tiles are moved by dragging and resized by their corner, snapping to the
// grid. Slicer buttons filter every tile fed by the same table, and so does a click on a chart's
// bar, slice, Sankey node or band, or treemap box (the chart clicked keeps it lit, the rest faded).

import { paleColor } from '../text/html';
import type { Sheet, Workbook, Structure } from '../sheet/workbook';
import {
  Dashboard, Tile, KpiTile, TableTile, SlicerTile, GalleryTile, TextTile, ChartTile,
  resolveSource, tileMask, unionMasks, chartPickMask, pickCanFilter, shownRows, kpiValue, kpiName, slicerButtons, columnOf, slicerText, GALLERY_CARDS, TABLE_ROWS, tableRowLimit, sourceName, tileChartData,
} from '../sheet/dashboard';
import type { RowMask } from '../sheet/chart';
import { drawChart, hitPart, picksEqual, type ChartHits, type ClickPart } from '../render/chart-draw';
import { formatValue } from '../sheet/numfmt';
import { isError } from '../sheet/values';
import { safeColor } from '../render/css-string';
import { cardWidth, textSize, tileGrid, tileRows } from '../sheet/tile-sizes';
import { dragPress } from './drag-press';

/** Shown when a bar or slice of a chart with no label column is clicked. */
export const NO_LABELS_MESSAGE = "This chart can't filter the other tiles: it has no label column (its horizontal axis is 1, 2, 3…). Add it again with a column chosen for Horizontal axis, or set its Labels in the tile's settings.";

export interface DashHost {
  readonly wb: Workbook | null;
  readonly zoom: number;
  structureBox(s: Structure): { w: number; h: number };
  /** A structure's picture: null when not made yet (a negative scale makes it now). */
  structureBitmap(s: Structure, scale: number): CanvasImageSource | null;
  /** One undoable change to the dashboard sheet. */
  setDashboard(d: Dashboard, label: string): void;
  /** The tile picked changed. */
  picked(): void;
  /** A tile was double-clicked (its settings). */
  open(tile: Tile): void;
  contextMenu(x: number, y: number): void;
  flash(msg: string, ms?: number): void;
  /** Keys the dashboard doesn't use (undo, save, switching tabs…): true when the app used it. */
  key(e: KeyboardEvent): boolean;
}

interface Drag {
  id: number; how: 'move' | 'size'; x0: number; y0: number; orig: Tile; pointer: number; moved: boolean; el: HTMLElement;
  /** What the press began on (a chart's canvas, for a click on it). */
  downOn: EventTarget | null;
  /** The tile picked before the press. */
  was: number | null;
}

/** New structure pictures made in one frame at most. */
const PICTURES_PER_FRAME = 12;
/** Text sorted the way people read it (item 2 before item 10), one comparer for the whole sort. */
const NUMERIC_TEXT = new Intl.Collator(undefined, { numeric: true });

export class DashboardView {
  readonly el: HTMLDivElement;
  private page: HTMLDivElement;
  /** The tile picked (by id). */
  picked: number | null = null;
  private drag: Drag | null = null;
  private queued = false;
  private sheet: Sheet | null = null;

  constructor(root: HTMLElement, private host: DashHost) {
    this.el = document.createElement('div');
    this.el.className = 'dash';
    this.el.tabIndex = 0;
    this.el.hidden = true;
    this.el.setAttribute('aria-label', 'Dashboard');
    this.page = document.createElement('div');
    this.page.className = 'dash-page';
    this.el.append(this.page);
    root.prepend(this.el);
    this.el.addEventListener('pointerdown', (e) => {
      if (e.target === this.el || e.target === this.page) { this.pick(null); this.el.focus({ preventScroll: true }); }
    });
    this.el.addEventListener('pointermove', (e) => this.onMove(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', (e) => this.onCancel(e));
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    this.el.addEventListener('contextmenu', (e) => {
      if (e.target === this.el || e.target === this.page) { e.preventDefault(); this.pick(null); this.host.contextMenu(e.clientX, e.clientY); }
    });
    new ResizeObserver(() => { if (!this.el.hidden) this.render(); }).observe(this.el);
  }

  get dashboard(): Dashboard | null {
    return this.sheet?.dashboard ?? null;
  }

  get pickedTile(): Tile | null {
    return this.dashboard?.tiles.find((t) => t.id === this.picked) ?? null;
  }

  /** Show a dashboard sheet (null: hide). */
  show(sheet: Sheet | null): void {
    if (sheet !== this.sheet) this.picked = null;
    this.sheet = sheet;
    this.el.hidden = !sheet;
    if (sheet) this.render();
  }

  pick(id: number | null): void {
    if (id === this.picked) return;
    this.picked = id;
    for (const t of this.page.querySelectorAll<HTMLElement>('.dash-tile')) t.classList.toggle('picked', Number(t.dataset.id) === id);
    this.host.picked();
  }

  render(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }

  /** The grid's measures at the width showing. */
  private grid(d: Dashboard): { colW: number; rowH: number; gap: number } {
    return tileGrid(d, Math.max(320, this.el.clientWidth - 2), this.host.zoom);
  }

  private place(el: HTMLElement, t: Tile, g: ReturnType<DashboardView['grid']>): void {
    el.style.left = `${g.gap + t.x * (g.colW + g.gap)}px`;
    el.style.top = `${g.gap + t.y * (g.rowH + g.gap)}px`;
    el.style.width = `${t.w * g.colW + (t.w - 1) * g.gap}px`;
    el.style.height = `${t.h * g.rowH + (t.h - 1) * g.gap}px`;
  }

  /** New structure pictures still to be made in this frame. */
  private budget = 0;
  /**
   * Canvases on the page waiting for a structure picture not made yet: a few are made each frame
   * and drawn into their canvas where it is. The dashboard isn't drawn again for them, so a gallery
   * needing more pictures than the cache keeps (or a picture that can't be made) can't keep
   * redrawing it every frame.
   */
  private waiting: { st: Structure; scale: number; paint(bmp: CanvasImageSource): void }[] = [];
  private fillQueued = false;

  draw(): void {
    this.budget = PICTURES_PER_FRAME;
    // the canvases waiting are thrown away with the old tiles
    this.waiting = [];
    const d = this.dashboard, wb = this.host.wb;
    if (!d || !wb || this.el.hidden) return;
    const g = this.grid(d);
    const bg = safeColor(d.background) ?? '';
    this.page.style.background = bg;
    this.el.style.background = bg;
    const bottom = Math.max(4, ...d.tiles.map((t) => t.y + t.h));
    this.page.style.height = `${g.gap + bottom * (g.rowH + g.gap) + 40}px`;
    const els = d.tiles.map((t) => {
      // the slicers filter each tile, and so does every chart's pick but the tile's own
      const mask = tileMask(wb, d, t.id);
      const el = document.createElement('div');
      el.className = `dash-tile dash-tile-${t.kind}${t.id === this.picked ? ' picked' : ''}`;
      el.dataset.id = String(t.id);
      const fill = safeColor(t.fill);
      if (fill) el.style.background = fill;
      this.place(el, t, g);
      const head = document.createElement('div');
      head.className = 'dash-head';
      head.textContent = t.title ?? '';
      const body = document.createElement('div');
      body.className = 'dash-body';
      const size = document.createElement('div');
      size.className = 'dash-size';
      size.title = 'Drag to resize';
      el.append(head, body, size);
      el.addEventListener('pointerdown', (e) => this.onDown(e, t, el, (e.target as HTMLElement) === size ? 'size' : 'move'));
      el.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('button')) this.host.open(t); });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.pick(t.id); this.host.contextMenu(e.clientX, e.clientY); });
      try {
        this.fill(t, head, body, mask, g);
      } catch (err) {
        body.textContent = `This tile could not be drawn: ${String(err)}`;
      }
      return el;
    });
    if (!d.tiles.length) {
      const hint = document.createElement('div');
      hint.className = 'dash-empty';
      hint.textContent = 'Empty dashboard. Add charts, KPIs, tables, slicers and structure galleries from the Dashboard tab.';
      els.push(hint);
    }
    const back = this.keepPlace();
    this.page.replaceChildren(...els);
    back();
  }

  /** The sheet whose tiles are on the page. */
  private onPage: Sheet | null = null;

  /**
   * Remember how far each tile's contents are scrolled, and the tile's button with the keyboard
   * focus, before the tiles are made again; the function returned puts them back.
   */
  private keepPlace(): () => void {
    const same = this.onPage === this.sheet;
    this.onPage = this.sheet;
    if (!same) return () => {};
    const tileOf = (id: string | undefined) => [...this.page.querySelectorAll<HTMLElement>('.dash-tile')].find((t) => t.dataset.id === id);
    const at = [...this.page.querySelectorAll<HTMLElement>('.dash-tile')].flatMap((t) => {
      const b = t.querySelector('.dash-body')!;
      return b.scrollTop || b.scrollLeft ? [{ id: t.dataset.id, top: b.scrollTop, left: b.scrollLeft }] : [];
    });
    const on = document.activeElement?.closest('button');
    const focus = on && this.page.contains(on) ? { id: on.closest<HTMLElement>('.dash-tile')?.dataset.id, text: on.textContent } : null;
    return () => {
      for (const p of at) {
        const b = tileOf(p.id)?.querySelector('.dash-body');
        if (b) { b.scrollTop = p.top; b.scrollLeft = p.left; }
      }
      // (a button that has gone, a slicer's Clear once pressed: the dashboard keeps the keys)
      if (focus) ([...(tileOf(focus.id)?.querySelectorAll('button') ?? [])].find((b) => b.textContent === focus.text) ?? this.el).focus({ preventScroll: true });
    };
  }

  // ---------------------------------------------------------------- tiles

  private fill(t: Tile, head: HTMLElement, body: HTMLElement, mask: RowMask, g: ReturnType<DashboardView['grid']>): void {
    const wb = this.host.wb!;
    switch (t.kind) {
      case 'chart': return this.chartTile(t, body, mask, g);
      case 'kpi': return this.kpiTile(t, head, body, mask);
      case 'table': return this.tableTile(t, body, mask);
      case 'slicer': return this.slicerTile(t, head, body, wb);
      case 'gallery': return this.galleryTile(t, body, mask);
      case 'text': return this.textTile(t, body);
    }
  }

  private missing(body: HTMLElement, what: string): void {
    body.append(Object.assign(document.createElement('p'), { className: 'dash-missing', textContent: what }));
  }

  private chartTile(t: ChartTile, body: HTMLElement, mask: RowMask, g: ReturnType<DashboardView['grid']>): void {
    const wb = this.host.wb!;
    const z = this.host.zoom;
    const w = Math.max(60, t.w * g.colW + (t.w - 1) * g.gap - 2), h = Math.max(60, t.h * g.rowH + (t.h - 1) * g.gap - (t.title ? 26 * z : 2));
    const chart = { ...t.chart, w: w / z, h: h / z, border: false, background: 'none' };
    const c = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    c.className = 'dash-pickable';
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, 0, 0);
    const dataOf = (rowsOut: RowMask) => tileChartData(wb, chart, t.group, rowsOut);
    // the tile's own pick isn't a filter on it: it is drawn lit over the rest of what it shows
    const shown = t.pick?.length ? dataOf(unionMasks(mask, chartPickMask(wb, this.dashboard!, undefined, t.id))) : undefined;
    this.drawn.set(c, { tile: t.id, hits: drawChart(ctx, chart, dataOf(mask), chart.w, chart.h, shown) });
    body.append(c);
  }

  /** Where each chart tile's canvas drew its parts, for clicks on them. */
  private drawn = new WeakMap<HTMLCanvasElement, { tile: number; hits: ChartHits }>();

  /**
   * A click on a chart tile's canvas. A treemap box or decomposition tree node that leads somewhere
   * opens the chart up to it, or back up, and filters the other tiles by it. Any other part filters
   * them by what it stands for, and clicking it again, or clicking no part, takes the filter off.
   */
  private clickChart(canvas: HTMLCanvasElement, e: PointerEvent): void {
    const got = this.drawn.get(canvas);
    const t = got && this.dashboard?.tiles.find((x): x is ChartTile => x.id === got.tile && x.kind === 'chart');
    if (!got || !t) return;
    const r = canvas.getBoundingClientRect(), z = this.host.zoom;
    const part: ClickPart | null = hitPart(got.hits, (e.clientX - r.left) / z, (e.clientY - r.top) / z);
    if (part?.drill) {
      const to = part.drill;
      const { path: _from, ...closed } = t.chart;
      const label = t.chart.kind === 'decomp' ? (to.length ? 'Expand Tree' : 'Collapse Tree') : to.length > (t.chart.path?.length ?? 0) ? 'Drill Down' : 'Drill Up';
      const pick = to.length ? to.map((value, level) => ({ level, value })) : undefined;
      this.update(t.id, { chart: to.length ? { ...closed, path: to } : closed, pick } as Partial<ChartTile>, label);
      return;
    }
    // a chart over 1, 2, 3… has no labels to match rows by: say so rather than filter nothing (a
    // pick it still has, from before its labels went, comes off)
    if (part?.pick.length && !pickCanFilter(t, part.pick)) {
      if (t.pick?.length) this.update(t.id, { pick: undefined } as Partial<ChartTile>, 'Clear Chart Filter');
      else this.host.flash(NO_LABELS_MESSAGE, 8000);
      return;
    }
    const pick = part?.pick.length && !picksEqual(part.pick, t.pick) ? part.pick : undefined;
    if (pick || t.pick) this.update(t.id, { pick } as Partial<ChartTile>, pick ? 'Filter by Chart' : 'Clear Chart Filter');
  }
  private kpiTile(t: KpiTile, head: HTMLElement, body: HTMLElement, mask: RowMask): void {
    const wb = this.host.wb!;
    const v = kpiValue(wb, t, mask);
    if (!t.title) head.textContent = t.formula ? t.formula : kpiName(t);
    const big = document.createElement('div');
    big.className = 'dash-kpi';
    const shown = v === null ? null : isError(v) ? formatValue(v) : formatValue(v, t.numFmt ?? (typeof v === 'number' && !Number.isInteger(v) ? '0.0' : undefined));
    const text = shown?.text ?? '–';
    big.textContent = `${text}${v !== null && t.suffix ? t.suffix : ''}`;
    if (typeof v === 'number' && t.target !== undefined) {
      const good = t.higherIsBetter === false ? v <= t.target : v >= t.target;
      big.classList.add(good ? 'good' : 'bad');
    } else if (shown?.color) big.style.color = safeColor(shown.color) ?? '';
    body.append(big);
    if (!t.formula) {
      const res = resolveSource(wb, t.source);
      if (!res) { this.missing(body, `The table ${sourceName(t.source)} is no longer in this workbook.`); return; }
      const shown = shownRows(res, mask).length;
      const sub = document.createElement('div');
      sub.className = 'dash-sub';
      sub.textContent = `${shown === res.rows.length ? (shown === 1 ? '1' : `All ${shown}`) : `${shown} of ${res.rows.length}`} row${res.rows.length === 1 ? '' : 's'} of ${sourceName(t.source)}${t.target !== undefined ? ` · target ${t.higherIsBetter === false ? '≤' : '≥'} ${t.target}` : ''}`;
      body.append(sub);
    }
  }

  private tableTile(t: TableTile, body: HTMLElement, mask: RowMask): void {
    const wb = this.host.wb!;
    const res = resolveSource(wb, t.source);
    if (!res) { this.missing(body, `The table ${sourceName(t.source)} is no longer in this workbook.`); return; }
    const cols = (t.columns?.length ? t.columns : res.names).map((n) => ({ n, c: columnOf(res, n) })).filter((x): x is { n: string; c: number } => x.c !== null);
    let rows = shownRows(res, mask);
    const sc = columnOf(res, t.sortBy);
    if (sc !== null) {
      // each row's value (and its text, when needed) is read once, not again at every comparison of the sort
      const keyed = rows.map((r) => ({ r, v: res.sheet.value(r, sc), s: undefined as string | undefined }));
      const text = (x: (typeof keyed)[number]) => (x.s ??= slicerText(x.v));
      keyed.sort((a, b) => {
        const k = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : NUMERIC_TEXT.compare(text(a), text(b));
        return t.descending ? -k : k;
      });
      rows = keyed.map((x) => x.r);
    }
    const max = tableRowLimit(t) ?? TABLE_ROWS;
    const table = document.createElement('table');
    table.className = 'dash-table';
    const thead = table.createTHead().insertRow();
    for (const { n, c } of cols) {
      const th = document.createElement('th');
      th.textContent = n;
      th.title = sc === c ? `Sorted by ${n}` : `Sort by ${n}`;
      th.addEventListener('click', () => this.update(t.id, { sortBy: n, descending: sc === c ? !t.descending : false } as Partial<TableTile>, 'Sort Table'));
      if (sc === c) th.textContent += t.descending ? ' ▾' : ' ▴';
      thead.append(th);
    }
    const tb = table.createTBody();
    for (const r of rows.slice(0, max)) {
      const tr = tb.insertRow();
      for (const { c } of cols) {
        const td = tr.insertCell();
        const st = res.sheet.cell(r, c)?.structure;
        if (st) td.append(this.structureCanvas(st, 90, 60));
        else {
          td.textContent = res.sheet.shownText(r, c);
          const v = res.sheet.value(r, c);
          if (typeof v === 'number') td.className = 'num';
          // (a color its number format gives, [Red] for a negative number, before the cell's own font color, as on the sheet)
          const look = res.sheet.shownStyleAt(r, c), own = formatValue(v, look?.numFmt).color, color = safeColor(own ?? look?.color), fill = safeColor(look?.fill);
          // (white words with the dark fill they were chosen for. White on none is left to the tile's own color, as nothing would show)
          if (color && (own || fill || !paleColor(color))) { td.style.color = color; if (fill && paleColor(color)) td.style.background = fill; }
        }
      }
    }
    body.append(table);
    if (rows.length > max) this.missing(body, `${rows.length - max} more row${rows.length - max === 1 ? '' : 's'} not shown (the tile's settings set how many).`);
  }

  private slicerTile(t: SlicerTile, head: HTMLElement, body: HTMLElement, wb: Workbook): void {
    if (!t.title) head.textContent = t.column;
    const buttons = slicerButtons(wb, t.source, t.column);
    if (!buttons.length) { this.missing(body, `No column ${t.column} in ${sourceName(t.source)}.`); return; }
    const sel = new Set(t.selected ?? []);
    if (sel.size) {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'dash-clear';
      clear.textContent = '✕';
      clear.title = 'Show everything again';
      clear.addEventListener('click', (e) => { e.stopPropagation(); this.update(t.id, { selected: undefined }, 'Clear Slicer'); });
      head.append(clear);
    }
    const box = document.createElement('div');
    box.className = 'dash-slicer';
    for (const { text, values } of buttons) {
      const on = values.some((v) => sel.has(v));
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.setAttribute('aria-pressed', String(on));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = new Set(sel);
        if (e.ctrlKey || e.metaKey || e.shiftKey || sel.size) { for (const v of values) if (on) next.delete(v); else next.add(v); }
        else for (const v of values) next.add(v);
        this.update(t.id, { selected: next.size ? [...next] : undefined }, 'Slicer');
      });
      box.append(b);
    }
    body.append(box);
  }

  private galleryTile(t: GalleryTile, body: HTMLElement, mask: RowMask): void {
    const wb = this.host.wb!;
    const res = resolveSource(wb, t.source);
    const sc = res ? columnOf(res, t.structure) : null;
    if (!res || sc === null) { this.missing(body, `No column ${t.structure} in ${sourceName(t.source)}.`); return; }
    const z = this.host.zoom;
    const size = cardWidth(t.size) * z;
    const box = document.createElement('div');
    box.className = 'dash-gallery';
    box.style.gridTemplateColumns = `repeat(auto-fill, minmax(${size}px, 1fr))`;
    const labels = (t.labels ?? []).map((n) => ({ n, c: columnOf(res, n) })).filter((x): x is { n: string; c: number } => x.c !== null);
    // (a card and a picture each: no more than the tile's settings say, as a table tile shows no more than its rows)
    // (a limit read from a file that isn't a whole number of 1 or more is not used)
    const rows = shownRows(res, mask), max = Number.isFinite(t.maxCards) && t.maxCards! >= 1 ? Math.floor(t.maxCards!) : GALLERY_CARDS;
    for (const r of rows.slice(0, max)) {
      const st = res.sheet.cell(r, sc)?.structure;
      const card = document.createElement('div');
      card.className = 'dash-card';
      if (st) card.append(this.structureCanvas(st, size, size * 0.75));
      else card.append(Object.assign(document.createElement('div'), { className: 'dash-nostruct', textContent: res.sheet.shownText(r, sc) || '—' }));
      for (const { n, c } of labels) {
        const l = document.createElement('div');
        l.className = 'dash-label';
        const txt = res.sheet.shownText(r, c);
        l.textContent = labels.length > 1 && labels.indexOf(labels.find((x) => x.c === c)!) > 0 ? `${n}: ${txt}` : txt;
        card.append(l);
      }
      box.append(card);
    }
    body.append(box);
    if (rows.length > max) this.missing(body, `${rows.length - max} more ${rows.length - max === 1 ? 'structure' : 'structures'} not shown (the tile's settings set how many).`);
  }

  private textTile(t: TextTile, body: HTMLElement): void {
    const p = document.createElement('div');
    p.className = 'dash-text';
    p.textContent = t.text;
    p.style.fontSize = `${textSize(t.size) * this.host.zoom}px`;
    p.style.fontWeight = t.bold ? '700' : '400';
    p.style.textAlign = t.align ?? 'left';
    const color = safeColor(t.color);
    if (color) p.style.color = color;
    body.append(p);
  }

  /** A structure drawn to fit a box (filled in when its picture is ready). */
  private structureCanvas(st: Structure, w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    const box = this.host.structureBox(st);
    const k = Math.min(w / Math.max(1, box.w), h / Math.max(1, box.h), 1.6);
    const bw = box.w * k * dpr, bh = box.h * k * dpr;
    const paint = (bmp: CanvasImageSource) => c.getContext('2d')?.drawImage(bmp, (c.width - bw) / 2, (c.height - bh) / 2, bw, bh);
    // pictures already made are drawn at once; a few new ones are made each time, the rest are filled in later
    let bmp = this.host.structureBitmap(st, k * dpr);
    if (!bmp && this.budget > 0) {
      this.budget--;
      bmp = this.host.structureBitmap(st, -k * dpr);
      if (!bmp) return c; // it can't be made (draws nothing): left blank
    }
    if (bmp) paint(bmp);
    else { this.waiting.push({ st, scale: k * dpr, paint }); this.fillLater(); }
    return c;
  }

  private fillLater(): void {
    if (this.fillQueued) return;
    this.fillQueued = true;
    requestAnimationFrame(() => {
      this.fillQueued = false;
      this.fillWaiting();
    });
  }

  /** Make a few of the pictures waiting and draw each into its canvas (no new draw of the dashboard). */
  private fillWaiting(): void {
    // a hidden dashboard's canvases are off the page: nothing to make for them
    if (this.el.hidden) { this.waiting = []; return; }
    let budget = PICTURES_PER_FRAME;
    while (this.waiting.length && budget > 0) {
      const w = this.waiting.shift()!;
      let bmp = this.host.structureBitmap(w.st, w.scale);
      if (!bmp) { budget--; bmp = this.host.structureBitmap(w.st, -w.scale); }
      if (bmp) w.paint(bmp); // one that can't be made is dropped, not tried again
    }
    if (this.waiting.length) this.fillLater();
  }

  // ---------------------------------------------------------------- changing tiles

  update(id: number, patch: Partial<Tile>, label: string): void {
    const d = this.dashboard;
    if (!d) return;
    this.host.setDashboard({ ...d, tiles: d.tiles.map((t) => (t.id === id ? ({ ...t, ...patch } as Tile) : t)) }, label);
  }

  remove(id = this.picked): void {
    const d = this.dashboard;
    if (!d || id === null) return;
    this.host.setDashboard({ ...d, tiles: d.tiles.filter((t) => t.id !== id) }, 'Delete tile');
    if (this.picked === id) this.pick(null);
  }

  private onDown(e: PointerEvent, t: Tile, el: HTMLElement, how: 'move' | 'size'): void {
    if (!dragPress(e)) return;
    if ((e.target as HTMLElement).closest('button, th, input, select')) { this.pick(t.id); return; }
    e.preventDefault();
    this.el.focus({ preventScroll: true });
    const was = this.picked;
    this.pick(t.id);
    el.setPointerCapture(e.pointerId);
    this.drag = { id: t.id, how, x0: e.clientX, y0: e.clientY, orig: t, pointer: e.pointerId, moved: false, el, downOn: e.target, was };
  }

  /** Where a dragged tile would land, in grid squares. */
  private dropped(d: Drag, e: PointerEvent): Tile {
    const dash = this.dashboard!;
    const g = this.grid(dash);
    const dx = Math.round((e.clientX - d.x0) / (g.colW + g.gap)), dy = Math.round((e.clientY - d.y0) / (g.rowH + g.gap));
    const o = d.orig;
    if (d.how === 'move') return { ...o, x: Math.max(0, Math.min(dash.cols - o.w, o.x + dx)), y: tileRows(o.y + dy, 0) };
    return { ...o, w: Math.max(1, Math.min(dash.cols - o.x, o.w + dx)), h: tileRows(o.h + dy, 1) };
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    if (!d.moved && Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) < 4) return;
    d.moved = true;
    const t = this.dropped(d, e);
    this.place(d.el, t, this.grid(this.dashboard!));
    d.el.classList.add('dragging');
    if (d.how === 'size') this.host.flash(`${t.w} × ${t.h} grid squares`, 700);
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    if (!d.moved) {
      // a click, not a drag: on a chart, it picks the part under it
      if (d.downOn instanceof HTMLCanvasElement && d.downOn.classList.contains('dash-pickable')) this.clickChart(d.downOn, e);
      return;
    }
    const t = this.dropped(d, e);
    if (t.x !== d.orig.x || t.y !== d.orig.y || t.w !== d.orig.w || t.h !== d.orig.h) this.update(d.id, { x: t.x, y: t.y, w: t.w, h: t.h }, d.how === 'move' ? 'Move Tile' : 'Resize Tile');
    else this.render();
  }

  /** The system took the pointer (a touch became a scroll): the drag is off, and the tile goes back. */
  private onCancel(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    // (only this tile, and no other pick: drawn anew, the list being scrolled would be gone from under the finger,
    // and a tile picked by scrolling would move with the next scroll)
    if (d.moved) { this.place(d.el, d.orig, this.grid(this.dashboard!)); d.el.classList.remove('dragging'); }
    if (this.picked === d.id) this.pick(d.was);
  }

  private onKey(e: KeyboardEvent): void {
    const t = this.pickedTile;
    if (!t || e.ctrlKey || e.metaKey || e.altKey) { if (this.host.key(e)) e.preventDefault(); return; }
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); this.remove(); return; }
    if (k === 'Escape') { e.preventDefault(); this.pick(null); return; }
    // (on a slicer's button, Enter presses it, and the arrows don't move the tile around it)
    if ((k === 'Enter' || k.startsWith('Arrow')) && (e.target as Element).closest('button')) return;
    if (k === 'Enter') { e.preventDefault(); this.host.open(t); return; }
    const arrows: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (arrows[k]) {
      e.preventDefault();
      const [dx, dy] = arrows[k];
      const dash = this.dashboard!;
      if (e.shiftKey) this.update(t.id, { w: Math.max(1, Math.min(dash.cols - t.x, t.w + dx)), h: tileRows(t.h + dy, 1) }, 'Resize Tile');
      else this.update(t.id, { x: Math.max(0, Math.min(dash.cols - t.w, t.x + dx)), y: tileRows(t.y + dy, 0) }, 'Move Tile');
    }
  }
}
