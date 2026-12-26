// Insert > Sparklines and the Sparkline tab in Sheet mode: make line, column or win/loss sparklines
// from a block of numbers, then change the group's type, the points marked, colours, axis, how
// empty cells show, its data, or clear it.

import { popupMenu } from './sheet-view';
import type { SheetPlace, SheetView } from './sheet-view';
import { ToolWindow, absText } from './tool-window';
import { ask } from './ask';
import { galleryMenu, themeColourGrid } from './sheet-look-ui';
import type { Sheet, Workbook } from '../sheet/workbook';
import { readRef } from '../sheet/chart';
import { MAX_COLS, quoteSheet } from '../sheet/refs';
import { makeSparklines, sparklineAt, SPARK_STYLES, type SparkKind, type SparklineGroup, type SparkAxisLimit } from '../sheet/sparklines';
import { themeOf } from '../sheet/themes';
import { maxOf, minOf } from '../sheet/values';

export interface SparkHost {
  readonly view: SheetView;
  /** `on`: where a window was opened (SheetView.place), for its answer: that sheet may no longer be the one showing. */
  edit(label: string, fn: (s: Sheet) => void, on?: SheetPlace): boolean | void;
  flash(msg: string, ms?: number): void;
  /** Whether a workbook is still open, showing or not. */
  isOpen?(book: Workbook): boolean;
}

const KIND_NAMES: Record<SparkKind, string> = { line: 'Line', column: 'Column', winloss: 'Win/Loss' };

/** A small menu of colours: the theme's, then a few standard ones and any colour. */
export function colourPopup(x: number, y: number, wb: Workbook | null, pick: (c: string) => void): void {
  galleryMenu(x, y, 'colour-menu', (m, close) => {
    const done = (c: string) => { close(); pick(c); };
    m.append(themeColourGrid(themeOf(wb?.theme), done));
    const grid = document.createElement('div');
    grid.className = 'colour-grid theme-grid';
    for (const c of ['#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.title = c;
      b.setAttribute('aria-label', c);
      b.addEventListener('click', () => done(c));
      grid.append(b);
    }
    const more = document.createElement('label');
    more.className = 'colour-more';
    const input = document.createElement('input');
    input.type = 'color';
    input.dataset.systemPicker = '';
    input.addEventListener('change', () => done(input.value));
    more.append('More Colors… ', input);
    m.append(grid, more);
  });
}

export class SheetSparklines {
  constructor(private host: SparkHost) {}

  private get view(): SheetView { return this.host.view; }

  /** The sparkline at the active cell, and its group. */
  here(): { group: SparklineGroup; row: number; col: number } | null {
    const s = this.view.sheet;
    if (!s || !s.sparklines.length) return null;
    const { r, c } = this.view.sel.active;
    const at = sparklineAt(s.sparklines, r, c);
    return at ? { group: at.group, row: r, col: c } : null;
  }

  /** Change the group at the active cell. */
  private setGroup(label: string, patch: Partial<SparklineGroup>, h = this.here(), on?: SheetPlace): void {
    if (!h) return;
    this.host.edit(label, (s) => s.setSparklines(s.sparklines.map((g) => (g.id === h.group.id ? { ...g, ...patch } : g))), on);
  }

  /** Insert > Sparklines: the Create Sparklines window. */
  insert(kind: SparkKind): void {
    const s = this.view.sheet, wb = this.view.wb;
    if (!s || !wb || s.dashboard) return;
    const R = this.view.sel.range;
    // (a selection running past the cells in use as far as its last filled cell; nothing on a blank sheet)
    const block = R.r1 === R.r2 && R.c1 === R.c2 ? null : s.chartableIn(R);
    const w = new ToolWindow(`Create ${KIND_NAMES[kind]} Sparklines`);
    w.home = s;
    w.bind(() => this.view.wb, wb, s);
    w.info('Choose the data range, then the location range: one cell per row (or column) of data.');
    const data = w.ref('Data Range', block ? absText(block, null) : '');
    // a column of cells just right of the data is the usual place (none is there past the last column)
    const place = w.ref('Location Range', block && block.c2 + 1 < MAX_COLS ? absText({ r1: block.r1, c1: block.c2 + 1, r2: block.r2, c2: block.c2 + 1 }, null) : '');
    if (block) setTimeout(() => place.focus());
    w.actions('Create', () => {
      const home = wb.sheetNamed(w.home ?? '') ?? s;
      const d = readRef(wb, data.value, home);
      if (!d) return 'The data range isn\'t a block of cells.';
      const p = readRef(wb, place.value, home);
      if (!p) return 'The location range isn\'t a block of cells.';
      if (p.sheet !== home) return 'Put the sparklines on this sheet.';
      const g = makeSparklines(kind, d.range, p.range, d.sheet !== home ? d.sheet.name : undefined, { row: d.sheet.lastRow, col: d.sheet.lastCol });
      if (typeof g === 'string') return g;
      // on the sheet the window was opened on, whichever sheet is showing now (cells can be picked on another)
      this.view.commitEdit();
      wb.edit('Insert Sparklines', () => {
        const taken = new Set(g.items.map((it) => `${it.row},${it.col}`));
        // a cell holds one sparkline: the new one replaces any there
        const kept = home.sparklines.map((x) => ({ ...x, items: x.items.filter((it) => !taken.has(`${it.row},${it.col}`)) })).filter((x) => x.items.length);
        home.setSparklines([...kept, g]);
      }, { sheet: home, sel: p.range });
      const at = wb.sheets.indexOf(home);
      if (at >= 0 && at !== wb.active) this.view.goSheet(at);
      this.view.refresh();
      this.view.select(p.range);
      return undefined;
    });
    w.show();
  }

  setKind(kind: SparkKind): void { this.setGroup('Sparkline Type', { kind }); }

  /** The Show checkboxes (High Point, Markers…). */
  setOption(opt: 'high' | 'low' | 'negative' | 'first' | 'last' | 'markers', on: boolean): void {
    this.setGroup('Sparkline Points', { [opt]: on || undefined });
  }

  styleMenu(x: number, y: number): void {
    const h = this.here();
    if (!h) return;
    galleryMenu(x, y, 'spark-style-menu', (m, close) => {
      for (const st of SPARK_STYLES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.className = 'theme-item';
        const sw = document.createElement('span');
        sw.className = 'theme-swatches';
        for (const c of [st.color, st.mark, st.neg]) { const s = document.createElement('span'); s.style.background = c; sw.append(s); }
        b.append(sw, st.name);
        b.addEventListener('click', () => {
          close();
          this.setGroup('Sparkline Style', { color: st.color, markerColor: st.mark, highColor: st.mark, lowColor: st.mark, firstColor: st.mark, lastColor: st.mark, negColor: st.neg });
        });
        m.append(b);
      }
    });
  }

  colourMenu(x: number, y: number): void {
    const h = this.here();
    if (!h) return;
    const w = h.group.weight ?? 0.75;
    popupMenu(x, y, [
      ['Color…', () => colourPopup(x, y, this.view.wb, (c) => this.setGroup('Sparkline Color', { color: c }))],
      null,
      ...[0.25, 0.5, 0.75, 1, 1.5, 2.25, 3].map((pt) => [`${pt === w ? '✓ ' : ''}Weight ${pt} pt`, () => this.setGroup('Sparkline Weight', { weight: pt === 0.75 ? undefined : pt })] as [string, () => void]),
    ]);
  }

  markerColourMenu(x: number, y: number): void {
    const h = this.here();
    if (!h) return;
    const one = (label: string, key: 'negColor' | 'markerColor' | 'highColor' | 'lowColor' | 'firstColor' | 'lastColor'): [string, () => void] =>
      [`${label}…`, () => colourPopup(x, y, this.view.wb, (c) => this.setGroup(`${label} Color`, { [key]: c }))];
    popupMenu(x, y, [
      one('Negative Points', 'negColor'),
      one('Markers', 'markerColor'),
      one('High Point', 'highColor'),
      one('Low Point', 'lowColor'),
      one('First Point', 'firstColor'),
      one('Last Point', 'lastColor'),
    ]);
  }

  axisMenu(x: number, y: number): void {
    const h = this.here();
    if (!h) return;
    const g = h.group;
    const tick = (on: boolean) => (on ? '✓ ' : '');
    const limit = (which: 'minAxis' | 'maxAxis', label: string): [string, () => void][] => {
      const cur: SparkAxisLimit = g[which] ?? 'each';
      return [
        [`${tick(cur === 'each')}${label}: Automatic for Each Sparkline`, () => this.setGroup('Sparkline Axis', { [which]: undefined })],
        [`${tick(cur === 'group')}${label}: Same for All Sparklines`, () => this.setGroup('Sparkline Axis', { [which]: 'group' })],
        [`${tick(typeof cur === 'number')}${label}: Custom Value…${typeof cur === 'number' ? ` (${cur})` : ''}`, () => void this.customLimit(which, label)],
      ];
    };
    popupMenu(x, y, [
      [`${tick(!!g.axis)}Show Axis`, () => this.setGroup('Sparkline Axis', { axis: !g.axis || undefined })],
      [`${tick(!!g.rtl)}Plot Data Right-to-Left`, () => this.setGroup('Sparkline Axis', { rtl: !g.rtl || undefined })],
      null,
      ...limit('minAxis', 'Minimum'),
      null,
      ...limit('maxAxis', 'Maximum'),
    ]);
  }

  private async customLimit(which: 'minAxis' | 'maxAxis', label: string): Promise<void> {
    const h = this.here(), on = this.view.place(), cur = h?.group[which];
    const got = await ask(`Sparkline Vertical Axis Setting`, [{ name: 'v', label: `${label} value`, value: typeof cur === 'number' ? String(cur) : which === 'minAxis' ? '0' : '', type: 'number' }]);
    this.view.focus();
    if (!got) return;
    // (a workbook closed or a sheet deleted meanwhile is said before anything about the number)
    const there = !on || ((this.host.isOpen?.(on.sheet.wb) ?? true) && on.sheet.wb.sheets.includes(on.sheet)), n = Number(got.v);
    if (there && (!got.v.trim() || !Number.isFinite(n))) { this.host.flash('Give a number.'); return; }
    // (deleted, or its cells cleared, while the window was open: nothing to change, so no step of Undo)
    if (on && there && !on.sheet.sparklines.some((g) => g.id === h?.group.id)) { this.host.flash('Sparkline Axis was not done: the sparklines were deleted meanwhile.', 6000); return; }
    this.setGroup('Sparkline Axis', { [which]: n }, h, on);
  }

  emptyMenu(x: number, y: number): void {
    const h = this.here();
    if (!h) return;
    const g = h.group, tick = (on: boolean) => (on ? '✓ ' : '');
    popupMenu(x, y, [
      [`${tick(!g.empty)}Show Empty Cells as Gaps`, () => this.setGroup('Empty Cells', { empty: undefined })],
      [`${tick(g.empty === 'zero')}Show Empty Cells as Zero`, () => this.setGroup('Empty Cells', { empty: 'zero' })],
      [`${tick(g.empty === 'span')}Connect Data Points with Line`, () => this.setGroup('Empty Cells', { empty: 'span' }), g.kind === 'line'],
      null,
      [`${tick(!!g.hidden)}Show Data in Hidden Rows and Columns`, () => this.setGroup('Hidden Cells', { hidden: !g.hidden || undefined })],
    ]);
  }

  clearMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Clear Selected Sparklines', () => this.clear(false)],
      ['Clear Selected Sparkline Groups', () => this.clear(true)],
    ]);
  }

  clear(whole: boolean): void {
    const s = this.view.sheet;
    if (!s) return;
    const areas = this.view.areas();
    const inSel = (r: number, c: number) => areas.some((a) => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2);
    const hit = s.sparklines.filter((g) => g.items.some((it) => inSel(it.row, it.col)));
    if (!hit.length) { this.host.flash('No sparklines in the selected cells.'); return; }
    this.host.edit(whole ? 'Clear Sparkline Groups' : 'Clear Sparklines', (sh) => {
      sh.setSparklines(sh.sparklines.flatMap((g) => {
        if (!hit.includes(g)) return [g];
        if (whole) return [];
        const items = g.items.filter((it) => !inSel(it.row, it.col));
        return items.length ? [{ ...g, items }] : [];
      }));
    });
  }

  editMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Edit Group Location & Data…', () => this.editGroup()],
      ['Edit Single Sparkline\'s Data…', () => void this.editOne()],
    ]);
  }

  /** The group's data and place, as one block each (made again with its look kept). */
  private editGroup(): void {
    const h = this.here(), s = this.view.sheet, wb = this.view.wb;
    if (!h || !s || !wb) return;
    const g = h.group;
    const blocks = g.items.map((it) => readRef(wb, it.data, s)).filter((b): b is NonNullable<typeof b> => !!b);
    if (!blocks.length) return;
    const src = blocks[0].sheet;
    const all = blocks.reduce((a, b) => ({ r1: Math.min(a.r1, b.range.r1), c1: Math.min(a.c1, b.range.c1), r2: Math.max(a.r2, b.range.r2), c2: Math.max(a.c2, b.range.c2) }), blocks[0].range);
    const rs = g.items.map((it) => it.row), cs = g.items.map((it) => it.col);
    const where = { r1: minOf(rs), c1: minOf(cs), r2: maxOf(rs), c2: maxOf(cs) };
    const w = new ToolWindow('Edit Sparklines');
    w.home = s;
    w.bind(() => this.view.wb, wb, s);
    const dataWas = absText(all, src !== s ? src.name : null), placeWas = absText(where, null);
    const data = w.ref('Data Range', dataWas);
    const place = w.ref('Location Range', placeWas);
    w.actions('Apply', () => {
      // (the group as it is now, its look may have changed while this window was open)
      const now = s.sparklines.find((x) => x.id === g.id);
      if (!now) return 'These sparklines are no longer on the sheet. Close this window.';
      if (data.value.trim() === dataWas && place.value.trim() === placeWas) return undefined;
      const d = readRef(wb, data.value, s);
      const p = readRef(wb, place.value, s);
      if (!d || !p) return 'Give the data and the location as blocks of cells.';
      if (p.sheet !== s) return 'Put the sparklines on this sheet.';
      const made = makeSparklines(g.kind, d.range, p.range, d.sheet !== s ? d.sheet.name : undefined, { row: d.sheet.lastRow, col: d.sheet.lastCol });
      if (typeof made === 'string') return made;
      // cells of the group's block without a sparkline (cleared one by one) stay without: the same ones
      // counted along the block when it keeps its length, else those still in it
      const has = new Set(now.items.map((it) => `${it.row},${it.col}`));
      // (its cells are counted, never listed: a file can give a group one sparkline at each corner of the sheet. A group spread
      // over several rows and columns that fills no more than half of them wasn't made as one block: the cells between its own aren't cleared ones)
      const across = where.c2 - where.c1 + 1, down = where.r2 - where.r1 + 1, block = across === 1 || down === 1 || has.size * 2 > across * down;
      const same = made.items.length === across * down;
      const gap = (row: number, col: number) => row >= where.r1 && row <= where.r2 && col >= where.c1 && col <= where.c2 && !has.has(`${row},${col}`);
      const items = made.items.filter((it, i) => !(block && (same ? gap(where.r1 + Math.floor(i / across), where.c1 + (i % across)) : gap(it.row, it.col))));
      if (!items.length) return 'None of these cells has a sparkline of this group: choose others.';
      if (!wb.sheets.includes(s)) return 'The sheet this window was opened on is gone.';
      this.view.commitEdit();
      // on the sheet the group is on, whichever sheet is showing now
      wb.edit('Edit Sparklines', () => {
        // a cell holds one sparkline: the cells the group now has are taken from any other group
        const taken = new Set(items.map((it) => `${it.row},${it.col}`));
        s.setSparklines(s.sparklines
          .map((x) => (x.id === g.id ? { ...x, items } : { ...x, items: x.items.filter((it) => !taken.has(`${it.row},${it.col}`)) }))
          .filter((x) => x.items.length));
      }, { sheet: s, sel: p.range });
      this.view.refresh();
      return undefined;
    });
    w.show();
  }

  private async editOne(): Promise<void> {
    const h = this.here(), s = this.view.sheet, wb = this.view.wb, on = this.view.place();
    if (!h || !s || !wb) return;
    const it = h.group.items.find((x) => x.row === h.row && x.col === h.col)!;
    const got = await ask('Edit Sparkline Data', [{ name: 'd', label: 'Data range', value: it.data, type: 'text' }]);
    this.view.focus();
    if (!got) return;
    const there = (this.host.isOpen?.(wb) ?? true) && wb.sheets.includes(s), d = readRef(wb, got.d, s);
    if (there && !d) { this.host.flash('That isn\'t a block of cells.'); return; }
    // (rows or columns put in before it, or an Undo, make it another one)
    if (there && !s.sparklines.some((g) => g.id === h.group.id && g.items.includes(it))) { this.host.flash('Edit Sparkline Data was not done: the sparkline was moved or changed meanwhile.', 6000); return; }
    const text = !d ? '' : (d.sheet !== s ? `${quoteSheet(d.sheet.name)}!` : '') + absText(d.range, null).replace(/\$/g, '');
    this.host.edit('Edit Sparkline Data', (sh) => sh.setSparklines(sh.sparklines.map((g) => (g.id === h.group.id ? { ...g, items: g.items.map((x) => (x === it ? { ...x, data: text } : x)) } : g))), on);
  }
}
